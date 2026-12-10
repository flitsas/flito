// FLITO torre de control por cliente — EXCEL (bloque B3). Épica #14682, ADR-0058.
// Diseño: docs/diseno/epica-14682-torre-cliente-enlace.md §5.4 y §7.
//
//   RN-9      El libro completo sale de la MISMA respuesta que pinta `/consultar` (`consultarTableroCliente`: mismos
//             bloques, mismo alcance `publico_companias`, mismo rango y misma caché): ninguna cifra se recalcula aquí.
//   RN-TC-X1  Hojas en el orden de `HOJAS_LIBRO_TORRE_CLIENTE`; «Por compañía» solo si el cliente es cabeza de concesión.
//   RN-TC-X2  Si un bloque salió con error, el libro NO se entrega a medias: `TorreClienteNoDisponibleError` (503).
//   RN-TC-X3  «Detalle de trámites» = el fragmento `creados` del rango con las columnas públicas de trámite
//             (`exportacionDetalleCliente`); con más de `FILAS_DETALLE_EXPORTAR_MAX` filas → 422 (acorte el periodo).
//   RN-TC-X4  Toda celda de texto pasa por `textoSeguro` (anti-inyección de fórmulas). Sin dinero, correo ni cédula: los
//             DTO públicos no tienen esos campos.
//   RN-TC-X5  Nombre `torre-cliente-<desde>_<hasta>.xlsx`, SIN el nombre de la compañía (enlace público). La descarga del
//             Administrador (decisión de David 2026-12-09) lleva la razón social en slug ASCII (`nombreArchivoAdmin`):
//             `torre-cliente-<slug>-<desde>_<hasta>.xlsx`, seguro para `Content-Disposition` (solo [a-z0-9-]).
//   RN-TC-X7  Un periodo sin registros (o un cliente sin ningún dato, `sin_datos`) entrega el libro con todas sus hojas,
//             vacías pero con encabezados: nunca un error.
//   RN-TC-X6  El Excel del corte (`/detalle/exportar`) reusa `exportarDetalle` de la Torre interna con `dineroVisible:false`
//             y solo las columnas públicas; su nombre de archivo lleva el origen público, nunca una placa ni compañía.
//   El registro de `pii_access_log` (`accion: 'export'`) lo devuelve el servicio y la RUTA lo escribe antes del archivo.
import {
  CATALOGO_ORIGENES_TORRE_CLIENTE, COLUMNAS_DETALLE, DEFINICIONES_CIFRAS_TORRE_CLIENTE, ORIGENES_TORRE_CLIENTE, conjuntoTorre,
  nombreArchivoTorreCliente,
  type BloquesTorreCliente, type CifraDerivadaTorreCliente, type FilaTablaTorreCliente, type HojaLibroTorreCliente,
  type RangoFechasTorreCliente, type TablaTorreCliente,
} from '@operaciones/shared-types';
import type { PiiAuditOpts } from '../../shared/pii-audit.js';
import type { RangoResuelto } from '../flito-torre/flito-torre.filtro.js';
import type { DatosExportacionDetalle } from '../flito-torre/flito-torre.detalle.service.js';
import { celdaExcel } from '../flito-torre/flito-torre.detalle-export.js';
import { textoSeguro } from '../flito-torre/flito-torre.export.js';
import type { ColumnaHoja, HojaTablero } from '../flito-torre/flito-torre.tablero-export.js';
import type { AlcancePublico } from './flito-torre-cliente.bloques.js';
import { exportacionDetalleCliente, type ExportacionClienteResuelta } from './flito-torre-cliente.detalle.service.js';
import { segmentosDe } from './flito-torre-cliente.origenes.js';
import { TorreClienteNoDisponibleError, consultarTableroCliente } from './flito-torre-cliente.tablero.service.js';

const col = (header: string, key: string, width = 18): ColumnaHoja => ({ header, key, width });
const txt = (v: string | null | undefined): string | null => (v == null ? null : textoSeguro(v));
const hoja = (nombre: HojaLibroTorreCliente, columnas: ColumnaHoja[], filas: Record<string, unknown>[]): HojaTablero =>
  ({ nombre, columnas, filas });
const CONCEPTO_VALOR = [col('Concepto', 'concepto', 44), col('Valor', 'valor')];
const SEVERIDAD = { ok: 'Al día', atencion: 'Atención', critico: 'Crítico' } as const;
const PASOS = { creado: 'Creados', radicado: 'Radicados', aprobado: 'Aprobados' } as const;

type Datos<K extends keyof BloquesTorreCliente> = Extract<NonNullable<BloquesTorreCliente[K]>, { estado: 'ok' }>['datos'];
/** RN-TC-X2: datos de un bloque o `null` si no existe (`sin_datos`, «Por compañía» sin ser cabeza). */
type BloquesOk = { [K in keyof BloquesTorreCliente]: Datos<K> | null };

function hojaAlertas(a: BloquesOk['alertas']): HojaTablero {
  return hoja('Alertas', [col('Alerta', 'alerta', 36), col('Situación', 'frase', 70), col('Cantidad', 'cantidad'), col('Estado', 'severidad'), col('Umbral', 'umbral')],
    (a ?? []).map((x) => ({
      alerta: txt(x.etiqueta), frase: txt(x.frase), cantidad: x.valor, severidad: SEVERIDAD[x.severidad],
      umbral: x.umbral ? `${x.umbral.valor} ${x.umbral.unidad === 'dias' ? 'días' : 'horas'}` : null,
    })));
}

function hojaIndicadores(i: BloquesOk['indicadores']): HojaTablero {
  const columnas = [col('Indicador', 'concepto', 44), col('Periodo', 'valor'), col('Periodo anterior', 'anterior'), col('Variación %', 'variacion')];
  if (!i) return hoja('Indicadores', columnas, []);
  return hoja('Indicadores', columnas, [
    { concepto: 'Trámites creados', valor: i.creados.valor, anterior: i.creados.anterior, variacion: i.creados.variacionPct },
    { concepto: 'Trámites aprobados', valor: i.aprobados.valor, anterior: i.aprobados.anterior, variacion: i.aprobados.variacionPct },
    { concepto: 'Tasa de aprobación %', valor: i.tasaAprobacion.pct, anterior: i.tasaAprobacion.anteriorPct, variacion: null },
    { concepto: 'Creados en el periodo ya aprobados', valor: i.tasaAprobacion.numerador.valor, anterior: null, variacion: null },
    { concepto: 'Creados en el periodo ya radicados', valor: i.tasaAprobacion.radicados.valor, anterior: null, variacion: null },
    { concepto: 'Días a la aprobación (mediana)', valor: i.tiempoAprobacion.medianaDias, anterior: i.tiempoAprobacion.anteriorMedianaDias, variacion: null },
    { concepto: 'Días a la aprobación (p90)', valor: i.tiempoAprobacion.p90Dias, anterior: null, variacion: null },
    { concepto: 'Trámites en curso hoy', valor: i.enCurso.total.valor, anterior: null, variacion: null },
    ...i.enCurso.porEstado.map((e) => ({ concepto: txt(`En curso hoy · ${e.etiqueta}`), valor: e.n.valor, anterior: null, variacion: null })),
  ]);
}

/** Tablas «Rango + Hoy»: filas del top, «Los demás» y «Total» (RN-TC-B5). */
function hojaTabla<F extends FilaTablaTorreCliente>(
  nombre: HojaLibroTorreCliente, etiqueta: string, t: TablaTorreCliente<F> | null,
  extra: { columnas: ColumnaHoja[]; valores: (f: F) => Record<string, unknown> } = { columnas: [], valores: () => ({}) },
): HojaTablero {
  const filas = t ? [...t.filas, ...(t.otros ? [t.otros] : []), t.total] : [];
  return hoja(nombre, [col(etiqueta, 'etiqueta', 40), col('Creados', 'creados'), col('Creados hoy', 'hoy'), col('Aprobados', 'aprobados'), ...extra.columnas],
    filas.map((f) => ({ etiqueta: txt(f.etiqueta), creados: f.creados.valor, hoy: f.hoy.valor, aprobados: f.aprobados.valor, ...extra.valores(f) })));
}

function hojaTendencia(t: BloquesOk['tendencia']): HojaTablero {
  return hoja('Tendencia', [col('Periodo', 'etiqueta', 24), col('Creados', 'creados'), col('Aprobados', 'aprobados'), col('En curso (parcial)', 'parcial')],
    (t?.puntos ?? []).map((p) => ({ etiqueta: txt(p.etiqueta), creados: p.creados.valor, aprobados: p.aprobados.valor, parcial: p.parcial ? 'Sí' : 'No' })));
}

function hojaAvance(a: BloquesOk['avance']): HojaTablero {
  return hoja('Avance de los trámites', [col('Paso', 'paso', 24), col('Trámites', 'n'), col('% sobre los creados', 'pct')],
    (a?.pasos ?? []).map((p) => ({ paso: PASOS[p.paso], n: p.n.valor, pct: p.pct })));
}

function hojaAntiguedad(a: BloquesOk['antiguedad']): HojaTablero {
  const filas = a ? [...a.tramos.map((t) => ({ tramo: txt(t.etiqueta), n: t.n.valor, pct: t.pct })), { tramo: 'Total en curso', n: a.total.valor, pct: 100 }] : [];
  return hoja('Antigüedad', [col('Días en el estado actual', 'tramo', 28), col('Trámites', 'n'), col('%', 'pct')], filas);
}

function hojaSoat(s: BloquesOk['soat']): HojaTablero {
  return hoja('SOAT', CONCEPTO_VALOR, s ? [
    { concepto: 'SOAT pagados en el periodo', valor: s.pagados.valor },
    { concepto: 'Vigentes en el RUNT (hoy)', valor: s.vigencia.vigente.valor },
    { concepto: 'Sin registro en el RUNT (hoy)', valor: s.vigencia.sinRegistro.valor },
    { concepto: 'Sin verificar en el RUNT (hoy)', valor: s.vigencia.noVerificado.valor },
    { concepto: 'Por vencer (hoy)', valor: s.porVencer.valor },
    ...s.porVencerPorSemana.map((w) => ({ concepto: `Por vencer · semana del ${w.semana}`, valor: w.n.valor })),
  ] : []);
}

function hojaImpuestos(i: BloquesOk['impuestos']): HojaTablero {
  return hoja('Impuestos', CONCEPTO_VALOR, i ? [
    ...i.porEstado.map((e) => ({ concepto: txt(`Creados en el periodo · ${e.etiqueta}`), valor: e.n.valor })),
    { concepto: 'Con diferencia en el valor', valor: i.novedades.diferenciaValor.valor },
    { concepto: 'Con dirección por confirmar (hoy)', valor: i.novedades.direccion.valor },
  ] : []);
}

function hojaDerechos(d: BloquesOk['derechos']): HojaTablero {
  return hoja('Derechos de tránsito', CONCEPTO_VALOR, d ? [
    { concepto: 'Pagados en el periodo', valor: d.pagados.valor },
    { concepto: 'Con soporte de pago', valor: d.conSoporte.valor },
    { concepto: 'Sin soporte de pago', valor: d.sinSoporte.valor },
  ] : []);
}

function hojaDetalleTramites(d: ExportacionClienteResuelta['resultado']): HojaTablero {
  return hoja('Detalle de trámites', d.columnas.map((c) => col(textoSeguro(c.etiqueta), c.id, 20)),
    d.filas.map((f) => Object.fromEntries(d.columnas.map((c) => [c.id, celdaExcel(f[c.id])]))));
}

const CIFRAS_DERIVADAS: Readonly<Record<CifraDerivadaTorreCliente, string>> = {
  tasaAprobacion: 'Tasa de aprobación', tiempoAprobacion: 'Días a la aprobación', avance: 'Avance de los trámites',
  antiguedad: 'Antigüedad', diasRespuesta: 'Días de respuesta del organismo', gestor: 'Gestor',
};

/** «Definiciones»: las alertas (umbral resuelto), las cifras derivadas y los orígenes con rango o foto sin umbral. */
function hojaDefiniciones(alertas: BloquesOk['alertas'], rango: RangoFechasTorreCliente): HojaTablero {
  const filas = [
    { cifra: 'Periodo', definicion: `Del ${rango.desde} al ${rango.hasta}. «Hoy» es la situación del día de la descarga.` },
    ...(alertas ?? []).map((a) => ({ cifra: txt(a.etiqueta), definicion: txt(a.definicion) })),
    ...(Object.entries(DEFINICIONES_CIFRAS_TORRE_CLIENTE) as [CifraDerivadaTorreCliente, string][])
      .map(([k, d]) => ({ cifra: CIFRAS_DERIVADAS[k], definicion: txt(d) })),
    ...ORIGENES_TORRE_CLIENTE.filter((o) => !o.startsWith('alerta_'))
      .map((o) => ({ cifra: txt(CATALOGO_ORIGENES_TORRE_CLIENTE[o].etiqueta), definicion: txt(CATALOGO_ORIGENES_TORRE_CLIENTE[o].definicion) })),
  ];
  return hoja('Definiciones', [col('Cifra', 'cifra', 40), col('Cómo se calcula', 'definicion', 100)], filas);
}

export interface LibroTorreCliente {
  nombreArchivo: string;
  rango: RangoFechasTorreCliente;
  hojas: HojaTablero[];
  /** Lo que la ruta escribe en `pii_access_log` ANTES de escribir el archivo (el detalle proyecta placas). */
  registroPii: PiiAuditOpts;
}

export interface PedidoLibroCliente {
  /** Nombre del cliente (de `clients`); NO va al archivo (RN-TC-X5). */
  nombre: string;
  alc: AlcancePublico;
  rango: RangoResuelto;
  hoy: string;
}

/** RN-9 + RN-TC-X1..X5. Lo usan `/api/public/torre-cliente/exportar` y la descarga del Administrador. */
export async function libroTorreCliente(p: PedidoLibroCliente): Promise<LibroTorreCliente> {
  const r = await consultarTableroCliente(p);
  const rango: RangoFechasTorreCliente = r.estado === 'inactiva' ? { desde: p.rango.desde, hasta: p.rango.hasta } : r.rango;
  let b: BloquesOk = {
    alertas: null, indicadores: null, tendencia: null, avance: null, antiguedad: null, porOrganismo: null, porGestor: null,
    porEstado: null, porTipo: null, porCompania: null, soat: null, impuestos: null, derechos: null,
  };
  if (r.estado === 'activa') {
    const entradas = Object.entries(r.bloques) as [keyof BloquesTorreCliente, BloquesTorreCliente[keyof BloquesTorreCliente]][];
    // RN-TC-X2: un bloque con error no deja un libro a medias.
    if (entradas.some(([, v]) => v != null && v.estado === 'error')) throw new TorreClienteNoDisponibleError();
    b = Object.fromEntries(entradas.map(([k, v]) => [k, v && v.estado === 'ok' ? v.datos : null])) as BloquesOk;
  }
  const detalle = await exportacionDetalleCliente(p.alc, { origen: 'creados', rango: p.rango, hoyDia: p.hoy });

  const hojas: HojaTablero[] = [
    hojaAlertas(b.alertas),
    hojaIndicadores(b.indicadores),
    hojaTabla('Por organismo', 'Organismo de tránsito', b.porOrganismo, {
      columnas: [col('Rechazados', 'rechazados'), col('% de rechazo', 'pctRechazo'), col('Días de respuesta (mediana)', 'mediana', 26)],
      valores: (f) => ({ rechazados: f.rechazados.valor, pctRechazo: f.pctRechazo, mediana: f.medianaDiasRespuesta }),
    }),
    hojaTabla('Por gestor', 'Gestor', b.porGestor),
    hojaTabla('Por estado', 'Estado', b.porEstado),
    hojaTabla('Por tipo', 'Tipo de trámite', b.porTipo),
    ...(p.alc.esCabeza ? [hojaTabla('Por compañía', 'Compañía', b.porCompania)] : []),
    hojaTendencia(b.tendencia),
    hojaAvance(b.avance),
    hojaAntiguedad(b.antiguedad),
    hojaSoat(b.soat),
    hojaImpuestos(b.impuestos),
    hojaDerechos(b.derechos),
    hojaDetalleTramites(detalle.resultado),
    hojaDefiniciones(b.alertas, rango),
  ];
  return { nombreArchivo: nombreArchivoTorreCliente(rango), rango, hojas, registroPii: detalle.registroPii };
}

/** Razón social → slug ASCII (sin acentos ni signos, `-` como separador, ≤ 60). `''` si no queda nada. */
export function slugRazonSocial(nombre: string): string {
  // Puntos y apóstrofos se quitan sin separador («S.A.S.» → «sas»); el resto de signos y espacios, `-`.
  return nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[.'’]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/g, '');
}

/** RN-TC-X5 (solo Administrador): `torre-cliente-<slug>-<desde>_<hasta>.xlsx`; sin slug, el nombre público. */
export function nombreArchivoAdmin(nombre: string, rango: RangoFechasTorreCliente): string {
  const slug = slugRazonSocial(nombre);
  return slug ? `torre-cliente-${slug}-${rango.desde}_${rango.hasta}.xlsx` : nombreArchivoTorreCliente(rango);
}

/** RN-TC-X6: adapta el corte público al contrato de `exportarDetalle` (sin dinero, solo columnas públicas). */
export function datosExportacionPublica(e: ExportacionClienteResuelta): DatosExportacionDetalle {
  const r = e.resultado;
  return {
    nombreOrigen: r.origen,
    resultado: {
      origen: { tipo: 'conjunto', conjunto: e.conjunto },
      segmentos: segmentosDe(r.corte ?? undefined),
      definicion: {
        etiqueta: r.etiqueta, definicion: r.definicion,
        fechaBase: CATALOGO_ORIGENES_TORRE_CLIENTE[r.origen].modo === 'foto' ? null : conjuntoTorre(e.conjunto).fechaBase, campoFecha: '',
      },
      total: r.total, valorTotal: null,
      columnas: r.columnas.map((c) => ({ ...COLUMNAS_DETALLE[c.id], etiqueta: c.etiqueta, tipo: c.tipo, dinero: false, ordenable: false })),
      filas: r.filas.map((f, i) => ({ id: String(i + 1), tramiteId: null, celdas: f })),
      truncado: false, frase: '', fraseVacio: '', filtrosIgnorados: [], rango: r.rango, dineroVisible: false, generadoEn: r.generadoEn,
    },
  };
}
