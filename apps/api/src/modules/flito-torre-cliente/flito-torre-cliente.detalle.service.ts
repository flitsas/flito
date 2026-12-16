// FLITO torre de control por cliente — DETALLE PÚBLICO de una cifra (`POST /api/public/torre-cliente/detalle`).
// Épica #14682, ADR-0058. Diseño: docs/diseno/epica-14682-torre-cliente-enlace.md §5.3, §7 y §11.
//
//   RN-TC-D1  Lista blanca: el origen es una clave de `ORIGENES_TORRE_CLIENTE`; el corte, una de las dimensiones que ese
//             origen admite (`compania` solo si el cliente es cabeza); `hoy` solo en orígenes con rango. Lo demás → 400.
//   RN-TC-D2  El `total` sale del MISMO fragmento que la cifra del tablero (`fragmentoConjunto` + `totalFragmento`, ADR-0047)
//             con el alcance `publico_companias` que pone el servidor. Un `valor` de corte manipulado no sale de la
//             concesión: solo da 0 filas.
//   RN-TC-D3  Solo se proyectan las columnas públicas de la entidad (`COLUMNAS_PUBLICAS_TORRE_CLIENTE`), y el fragmento se
//             recorta a ellas (más la del orden) ANTES de consultar: ni se suma ni se lee dinero, correo ni cédula.
//   RN-TC-D4  No llama a `consultarDetalle` de la Torre interna (exige funciones de usuario, §11.3). El orden es fijo por
//             origen (`ORIGENES_INTERNOS`); el body no trae `orden`.
//   RN-TC-D5  El servicio devuelve también el registro de `pii_access_log` (placa y gestor): la ruta lo escribe con
//             `logPiiAccessOrThrow` ANTES de responder y, si falla, no entrega las filas (falla cerrado, §7).
//   RN-TC-D6  Exportación (B3, `/detalle/exportar` y la hoja «Detalle de trámites» del libro): el mismo fragmento y las
//             mismas columnas, sin paginar; con más de `FILAS_DETALLE_EXPORTAR_MAX` filas → 422 (acorte el periodo), nunca
//             un archivo recortado en silencio. El registro de `pii_access_log` va con `accion: 'export'`.
//   Logs      Ninguno aquí; nunca el token ni la placa buscada.
import {
  CATALOGO_ORIGENES_TORRE_CLIENTE, COLUMNAS_META_TORRE_CLIENTE, COLUMNAS_PUBLICAS_TORRE_CLIENTE, TOPES_TORRE,
  type ColumnaTorreCliente, type CorteTorreCliente, type FilaTorreCliente, type OrigenTorreCliente,
  type RangoFechasTorreCliente, type ResultadoDetalleTorreCliente, type TamanoPaginaTorreCliente, type ValorCeldaTorreCliente,
} from '@operaciones/shared-types';
import type { PiiAuditOpts } from '../../shared/pii-audit.js';
import {
  fragmentoConjunto, listarFragmento, totalFragmento, type ColsSql, type FragmentoDetalle,
} from '../flito-torre/flito-torre.conjuntos.js';
import type { RangoResuelto } from '../flito-torre/flito-torre.filtro.js';
import { enTorre, nombreOrganismo, nombresCompania, type Ejecutor } from '../flito-torre/flito-torre.metricas.service.js';
import { valoresUmbrales } from '../flito-torre/flito-torre.umbrales.service.js';
import type { AlcancePublico } from './flito-torre-cliente.bloques.js';
import { ORIGENES_INTERNOS, definicionDe, opcionesDe, segmentosDe } from './flito-torre-cliente.origenes.js';
import { contextoPublico } from './flito-torre-cliente.tablero.service.js';

/** 400: el pedido sale de la lista blanca (origen, corte, `hoy` o página). Mensaje fijo, sin valores del body. */
export class DetalleClienteInvalidoError extends Error {
  readonly status = 400;
  constructor(readonly detalle: string) {
    super(`Datos no válidos: ${detalle}`);
    this.name = 'DetalleClienteInvalidoError';
  }
}

export interface PedidoDetalleCliente {
  origen: OrigenTorreCliente;
  corte?: CorteTorreCliente;
  hoy?: boolean;
  pagina: number;
  tamano: TamanoPaginaTorreCliente;
  /** Prefijo de placa ya validado ([A-Z0-9]{3,7}, en mayúsculas). */
  placa?: string;
  /** Rango del body ya resuelto (mes en curso por defecto, `hasta` ≤ hoy, ≤ 24 meses). */
  rango: RangoResuelto;
  /** Hoy en Bogotá. */
  hoyDia: string;
}

/** 422 (RN-TC-D6): el corte tiene más filas de las que se exportan. Mensaje fijo, sin valores del body. */
export class DetalleClienteExcedeTopeError extends Error {
  readonly status = 422;
  constructor() {
    super(`Hay más de ${TOPES_TORRE.FILAS_DETALLE_EXPORTAR_MAX.toLocaleString('es-CO')} registros. Acorte el periodo para descargar el Excel.`);
    this.name = 'DetalleClienteExcedeTopeError';
  }
}

/** Pedido de exportación: el del detalle sin paginar. */
export type PedidoExportacionCliente = Omit<PedidoDetalleCliente, 'pagina' | 'tamano'>;

export interface ExportacionClienteResuelta {
  resultado: Omit<ResultadoDetalleTorreCliente, 'pagina' | 'tamano'>;
  /** Origen interno de la Torre (para la hoja «Definición» del Excel del corte). */
  conjunto: (typeof ORIGENES_INTERNOS)[OrigenTorreCliente]['conjunto'];
  /** RN-TC-D6: `accion: 'export'`; la ruta lo escribe con `logPiiAccessOrThrow` ANTES de escribir el archivo. */
  registroPii: PiiAuditOpts;
}

export interface DetalleClienteResuelto {
  resultado: ResultadoDetalleTorreCliente;
  /** RN-TC-D5: lo que la ruta registra en `pii_access_log` antes de responder. */
  registroPii: PiiAuditOpts;
}

/** RN-TC-D1. */
function exigirListaBlanca(p: PedidoExportacionCliente, alc: AlcancePublico): void {
  const def = CATALOGO_ORIGENES_TORRE_CLIENTE[p.origen];
  if (p.corte && !def.cortes.includes(p.corte.dimension)) throw new DetalleClienteInvalidoError('ese corte no aplica a esta cifra');
  if (p.corte?.dimension === 'compania' && !alc.esCabeza) throw new DetalleClienteInvalidoError('ese corte no aplica a esta cifra');
  if (p.hoy && !def.admiteHoy) throw new DetalleClienteInvalidoError('«hoy» no aplica a esta cifra');
}

function exigirPagina(p: PedidoDetalleCliente): void {
  if (p.pagina * p.tamano > TOPES_TORRE.FILAS_DETALLE_PAGINABLE_MAX) {
    throw new DetalleClienteInvalidoError(`solo se pueden paginar los primeros ${TOPES_TORRE.FILAS_DETALLE_PAGINABLE_MAX.toLocaleString('es-CO')} registros`);
  }
}

/** RN-TC-D3: el fragmento con SOLO las columnas públicas (y la del orden): sin `valor`, `totalFragmento` no suma dinero. */
function recortar(f: FragmentoDetalle, columnas: readonly ColumnaTorreCliente[], orden: string): FragmentoDetalle {
  const cols: ColsSql = {};
  for (const [id, expr] of Object.entries(f.cols) as [keyof ColsSql, ColsSql[keyof ColsSql]][]) {
    if ((columnas as readonly string[]).includes(id) || id === orden) cols[id] = expr;
  }
  return { ...f, cols };
}

const aTexto = (v: unknown): string | null => (v == null ? null : v instanceof Date ? v.toISOString() : String(v));

async function aFilasPublicas(q: Ejecutor, crudas: Record<string, unknown>[], columnas: readonly ColumnaTorreCliente[]): Promise<FilaTorreCliente[]> {
  const ids = columnas.includes('compania') ? crudas.map((c) => c.compania).filter((v) => v != null).map(Number) : [];
  const nombres = await nombresCompania(q, ids);
  return crudas.map((c) => {
    const fila: FilaTorreCliente = {};
    for (const col of columnas) {
      const v = c[col];
      let celda: ValorCeldaTorreCliente;
      switch (col) {
        case 'compania': celda = v == null ? 'Sin compañía' : nombres.get(Number(v)) ?? null; break;
        case 'organismo': celda = v == null ? 'Sin organismo' : nombreOrganismo(String(v)); break;
        case 'con_soporte': celda = v == null ? null : v === true || v === 't'; break;
        case 'dias_en_estado': celda = v == null ? null : Math.round(Number(v)); break;
        default: celda = aTexto(v);
      }
      fila[col] = celda;
    }
    return fila;
  });
}

/** Lista blanca + fragmento recortado a las columnas públicas (común al detalle y a la exportación). */
async function preparar(alc: AlcancePublico, p: PedidoExportacionCliente) {
  exigirListaBlanca(p, alc);
  const def = CATALOGO_ORIGENES_TORRE_CLIENTE[p.origen];
  const interno = ORIGENES_INTERNOS[p.origen];
  const rango: RangoResuelto = p.hoy ? { desde: p.hoyDia, hasta: p.hoyDia } : p.rango;
  const ctx = contextoPublico(alc, rango, p.hoyDia);
  const u = await valoresUmbrales();
  const completo = fragmentoConjunto(interno.conjunto, ctx, u, segmentosDe(p.corte), p.placa ? { placa: p.placa } : undefined, opcionesDe(p.origen));
  const columnas = COLUMNAS_PUBLICAS_TORRE_CLIENTE[def.entidad]
    .filter((c) => (c !== 'compania' || alc.esCabeza) && completo.cols[c] != null);
  const f = recortar(completo, columnas, interno.orden.columna);
  const rangoDto: RangoFechasTorreCliente | null = def.modo === 'foto' ? null : { desde: rango.desde, hasta: rango.hasta };
  const base = {
    origen: p.origen, corte: p.corte ?? null, hoy: !!p.hoy, etiqueta: def.etiqueta, definicion: definicionDe(p.origen, u),
    columnas: columnas.map((id) => ({ id, ...COLUMNAS_META_TORRE_CLIENTE[id] })), rango: rangoDto,
  };
  const registro = (accion: 'read' | 'export', filas: number, total: number): PiiAuditOpts => ({
    resourceTipo: f.tabla, resourceId: alc.clienteId, accion, camposAccedidos: [...columnas],
    motivo: `Enlace público torre cliente · ${p.origen}${p.corte ? ` · ${p.corte.dimension}` : ''} · filas=${filas}/${total}`,
  });
  return { interno, columnas, f, base, registro };
}

/** `POST /detalle` ya con el enlace resuelto y activo (la ruta da antes el 404). */
export async function consultarDetalleCliente(alc: AlcancePublico, p: PedidoDetalleCliente): Promise<DetalleClienteResuelto> {
  exigirPagina(p);
  const { interno, columnas, f, base, registro } = await preparar(alc, p);
  return enTorre(async (q) => {
    const { total } = await totalFragmento(q, f);
    const crudas = await listarFragmento(q, f, columnas, interno.orden, p.tamano, (p.pagina - 1) * p.tamano);
    const filas = await aFilasPublicas(q, crudas, columnas);
    const resultado: ResultadoDetalleTorreCliente = {
      ...base, total, filas, pagina: p.pagina, tamano: p.tamano, truncado: total > TOPES_TORRE.FILAS_DETALLE_PAGINABLE_MAX,
      generadoEn: new Date().toISOString(),
    };
    return { resultado, registroPii: registro('read', filas.length, total) };
  });
}

/** RN-TC-D6: todas las filas del corte (≤ `FILAS_DETALLE_EXPORTAR_MAX`, si no 422), para el Excel. */
export async function exportacionDetalleCliente(alc: AlcancePublico, p: PedidoExportacionCliente): Promise<ExportacionClienteResuelta> {
  const { interno, columnas, f, base, registro } = await preparar(alc, p);
  return enTorre(async (q) => {
    const { total } = await totalFragmento(q, f);
    if (total > TOPES_TORRE.FILAS_DETALLE_EXPORTAR_MAX) throw new DetalleClienteExcedeTopeError();
    const crudas = await listarFragmento(q, f, columnas, interno.orden, TOPES_TORRE.FILAS_DETALLE_EXPORTAR_MAX, 0);
    const filas = await aFilasPublicas(q, crudas, columnas);
    return {
      resultado: { ...base, total, filas, truncado: false, generadoEn: new Date().toISOString() },
      conjunto: interno.conjunto,
      registroPii: registro('export', filas.length, total),
    };
  });
}
