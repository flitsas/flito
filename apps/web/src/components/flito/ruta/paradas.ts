// FLITO Logística — Mi ruta · paradas (Épica #15021, bloque 2). Lógica PURA de las paradas del mensajero: sin React ni
// efectos. Una parada es una OT `enviada` o `iniciada` (S1). Lo que manda es el servidor (`MiRutaDto`); encima va lo que
// la cola del celular aún no entrega (marcas, extras y cierres sin enviar), así la pantalla dice lo mismo tras recargar.
//
// Reglas que viven aquí: el estado y el orden de las tarjetas (§4.1, S2), el orden fijo por placa (S3), el resumen del
// cierre con sus lotes por compañía (§4.5, S5, R6) y el agrupado de «Cambios que no se guardaron» (§4.9).

import {
  MIN_NOMBRE_FIRMANTE_CIERRE,
  type CodigoErrorModuloRecogida, type CodigoErrorOtEnRuta, type CodigoErrorRuta,
  type CompaniaParadaDto, type ExtraParadaDto, type ItemParadaDto, type MarcarItemCuerpo, type ParadaRutaDto, type PrevioExtra,
  type ResultadoExtra, type TipoDocumentoRecogida,
} from '@operaciones/shared-types';
import type { ConflictoCampo, ContextoCampo, PendingOp } from '../../../lib/offlineQueue';

export type Marca = MarcarItemCuerpo['resultado'];

/** Los códigos de error que la ruta compara, tipados contra los catálogos del contrato (N7): uno mal escrito no compila. */
export type CodigoRuta = CodigoErrorRuta | CodigoErrorOtEnRuta | CodigoErrorModuloRecogida;
export const esCodigo = (codigo: string | null | undefined, ...esperados: readonly CodigoRuta[]): boolean =>
  !!codigo && (esperados as readonly string[]).includes(codigo);

/** Rutas del API de la ruta del mensajero (todas con `Idempotency-Key`, vía la cola de campo). */
export const RUTA_RECOGIDA = '/flito/logistica/recogida';
export const pathMarcar = (itemId: string) => `${RUTA_RECOGIDA}/items/${encodeURIComponent(itemId)}/marcar`;
export const pathExtra = (otId: string) => `${RUTA_RECOGIDA}/ots/${encodeURIComponent(otId)}/extras`;
export const pathCerrar = (otId: string) => `${RUTA_RECOGIDA}/ots/${encodeURIComponent(otId)}/cerrar`;

/** Umbrales de conexión lenta (S16): pasado esto la escritura se guarda en el celular con la misma clave. */
export const ESPERA_MARCA_MS = 10_000;
export const ESPERA_CIERRE_MS = 20_000;
/** La búsqueda de placa aparece desde 9 documentos (S3). */
export const DOCUMENTOS_PARA_BUSCAR = 9;

// El nombre de cada documento viaja en el DTO (`nombreDocumento`, Épica #15055 B1a): la PWA trabaja sin conexión y no
// lee el catálogo. Ver `lib/documentosRecogida.ts`.

/** El contexto que la cola guarda con cada escritura: el copy de un conflicto no depende de que la pantalla siga abierta. */
export const contextoDe = (p: ParadaRutaDto, extra: Omit<ContextoCampo, 'otId' | 'organismoNombre' | 'recogidaNumero'>): ContextoCampo => ({
  ...extra, otId: p.otId, organismoNombre: p.organismo.nombre, recogidaNumero: p.recogida.numero,
});

// ── Lo que la cola del celular dice de cada parada ──────────────────────────────────────────────────────────────────

export interface ExtraEnCola { clave: string; placa: string }
export interface ColaParadas {
  /** itemId → la última marca en cola. */
  marcas: Map<string, Marca>;
  /** otId → extras sin enviar («Por revisar»). */
  extras: Map<string, ExtraEnCola[]>;
  /** otId con un cierre sin enviar. */
  cierres: Set<string>;
}

export function colaDeParadas(ops: readonly PendingOp[]): ColaParadas {
  const cola: ColaParadas = { marcas: new Map(), extras: new Map(), cierres: new Set() };
  for (const op of ops) {
    const c = op.contexto;
    if (!c?.otId) continue;
    if (c.accion === 'marcar' && c.itemId && c.resultado) cola.marcas.set(c.itemId, c.resultado);
    else if (c.accion === 'extra') cola.extras.set(c.otId, [...(cola.extras.get(c.otId) ?? []), { clave: op.key, placa: c.placa ?? '' }]);
    else if (c.accion === 'cerrar') cola.cierres.add(c.otId);
  }
  return cola;
}

// ── La parada como la ve el mensajero ───────────────────────────────────────────────────────────────────────────────

export interface DocumentoVista extends ItemParadaDto { sinEnviar: boolean }

export type ResultadoExtraVista = ResultadoExtra | 'por_revisar';
export interface ExtraVista {
  clave: string;
  placa: string;
  resultado: ResultadoExtraVista;
  previo: PrevioExtra | null;
  tipoDocumento: TipoDocumentoRecogida;
  /** Del ítem enlazado; sin ítem, el de la licencia de la parada (un extra es una licencia). Null: se ve la clave. */
  nombreDocumento: string | null;
  compania: string | null;
}

export interface ParadaVista {
  dto: ParadaRutaDto;
  /** Los de la lista (origen `envio`), en orden fijo de placa (S3). */
  documentos: DocumentoVista[];
  /** Todos los vivos (lista y extras enlazados), con las marcas en cola: base de los lotes del cierre. */
  todos: DocumentoVista[];
  extras: ExtraVista[];
  marcados: number;
  total: number;
  cierreSinEnviar: boolean;
}

const porPlaca = (a: { placa: string }, b: { placa: string }) => a.placa.localeCompare(b.placa, 'es');

/** El nombre de la licencia en esta parada (los extras sin ítem son licencias). */
const nombreLicencia = (items: readonly ItemParadaDto[]) =>
  items.find((i) => i.tipoDocumento === 'licencia_transito')?.nombreDocumento ?? null;

function extraVista(x: ExtraParadaDto, items: readonly ItemParadaDto[]): ExtraVista {
  const item = x.itemId ? items.find((i) => i.itemId === x.itemId) : undefined;
  return {
    clave: x.itemId ?? x.novedadId ?? `${x.placa}-${x.creadoEn}`,
    placa: x.placa, resultado: x.resultado, previo: x.previo,
    tipoDocumento: item?.tipoDocumento ?? 'licencia_transito',
    nombreDocumento: item ? item.nombreDocumento : nombreLicencia(items), compania: item?.compania.nombre ?? null,
  };
}

export function paradaVista(dto: ParadaRutaDto, cola: ColaParadas): ParadaVista {
  const todos: DocumentoVista[] = dto.documentos.map((d) => {
    const enCola = cola.marcas.get(d.itemId);
    return enCola && enCola !== d.estado ? { ...d, estado: enCola, sinEnviar: true } : { ...d, sinEnviar: !!enCola };
  });
  const documentos = todos.filter((d) => d.origen === 'envio').sort(porPlaca);
  const extras: ExtraVista[] = [
    ...dto.extras.map((x) => extraVista(x, dto.documentos)),
    ...(cola.extras.get(dto.otId) ?? []).map((x) => ({
      clave: x.clave, placa: x.placa, resultado: 'por_revisar' as const, previo: null, tipoDocumento: 'licencia_transito',
      nombreDocumento: nombreLicencia(dto.documentos), compania: null,
    })),
  ];
  const marcados = documentos.filter((d) => d.estado !== 'esperado').length;
  return { dto, documentos, todos, extras, marcados, total: documentos.length, cierreSinEnviar: cola.cierres.has(dto.otId) };
}

export type EstadoParada = 'falta_cerrar' | 'en_curso' | 'por_empezar' | 'cierre_sin_enviar';

export function estadoParada(p: ParadaVista): EstadoParada {
  if (p.cierreSinEnviar) return 'cierre_sin_enviar';
  if (p.marcados === 0) return 'por_empezar';
  return p.marcados < p.total ? 'en_curso' : 'falta_cerrar';
}

const ORDEN_ESTADO: Record<EstadoParada, number> = { falta_cerrar: 0, en_curso: 1, por_empezar: 2, cierre_sin_enviar: 3 };

/** S2: «Falta cerrarla», «En curso», «Por empezar» y «Cierre sin enviar»; dentro, por número de recogida y organismo. */
export function ordenarParadas(ps: readonly ParadaVista[]): ParadaVista[] {
  return [...ps].sort((a, b) => ORDEN_ESTADO[estadoParada(a)] - ORDEN_ESTADO[estadoParada(b)]
    || a.dto.recogida.numero - b.dto.recogida.numero
    || a.dto.organismo.nombre.localeCompare(b.dto.organismo.nombre, 'es'));
}

/** La búsqueda de la parada: lo escrito, en mayúsculas y sin espacios ni guiones. */
export const placaLimpia = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, '');

// ── Cierre ──────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface LoteVista { compania: CompaniaParadaDto; documentos: number }

export interface ResumenCierre {
  recogidos: number;
  /** Los de la lista que no quedaron «La recogí»: los «No estaba» y los que se cierran como tal. */
  noEstaban: number;
  faltan: DocumentoVista[];
  sinTramite: number;
  porRevisar: number;
  lotes: LoteVista[];
  /**
   * La regla de la API (N1/N10): firma si hay algún `recogido` o algún extra `pendiente_tramite`. Más R6 (§3.9): un extra
   * «por revisar» en cola puede resultar recogido o sin trámite, y el cierre en cola sin firma caería en 400. Si la API pide
   * la firma igual (400 `FIRMA_REQUERIDA`), el cierre la muestra (B1).
   */
  firmaRequerida: boolean;
}

export function resumenCierre(p: ParadaVista): ResumenCierre {
  const recogidos = p.todos.filter((d) => d.estado === 'recogido');
  const lotes = new Map<number, LoteVista>();
  for (const d of recogidos) {
    const l = lotes.get(d.compania.id);
    lotes.set(d.compania.id, { compania: d.compania, documentos: (l?.documentos ?? 0) + 1 });
  }
  const sinTramite = p.extras.filter((x) => x.resultado === 'pendiente_tramite').length;
  const porRevisar = p.extras.filter((x) => x.resultado === 'por_revisar').length;
  return {
    recogidos: recogidos.length,
    noEstaban: p.documentos.filter((d) => d.estado !== 'recogido').length,
    faltan: p.documentos.filter((d) => d.estado === 'esperado'),
    sinTramite, porRevisar,
    lotes: [...lotes.values()].sort((a, b) => a.compania.nombre.localeCompare(b.compania.nombre, 'es')),
    firmaRequerida: recogidos.length + sinTramite + porRevisar > 0,
  };
}

/** Nombre completo de quien entrega: 3 caracteres o más y sin dígitos, para que nadie escriba ahí una cédula. */
export const nombreFirmanteValido = (nombre: string) =>
  nombre.trim().length >= MIN_NOMBRE_FIRMANTE_CIERRE && !/\d/.test(nombre);

// ── Cambios que no se guardaron (§4.9) ──────────────────────────────────────────────────────────────────────────────

export type TipoTarjetaConflicto =
  | 'reasignada' | 'liberada' | 'cerrada' | 'devuelto' | 'reubicado' | 'ya_recogido' | 'version' | 'cierre_motivo' | 'otro';

export interface TarjetaConflicto {
  id: string;
  tipo: TipoTarjetaConflicto;
  otId: string | null;
  organismo: string;
  recogida: number | null;
  /** La placa de las tarjetas de un documento (devuelto, reubicado, ya recogido). */
  placa: string | null;
  recogidas: string[];
  noEstaban: string[];
  conCierre: boolean;
  /** Las claves de la cola que atiende la tarjeta («Entendido» las descarta todas). */
  claves: string[];
}

const POR_OT: Partial<Record<CodigoRuta, TipoTarjetaConflicto>> = { OT_REASIGNADA: 'reasignada', OT_LIBERADA: 'liberada', OT_CERRADA: 'cerrada' };
/** `VERSION_OT` (en cola): la licencia cambió de parada dos veces mientras llegaba la marca o el extra. Una por placa. */
const POR_DOCUMENTO: Partial<Record<CodigoRuta, TipoTarjetaConflicto>> = {
  ITEM_DEVUELTO: 'devuelto', ITEM_REUBICADO: 'reubicado', DOCUMENTO_YA_RECOGIDO: 'ya_recogido', VERSION_OT: 'version',
};

function tipoDe(c: ConflictoCampo): TipoTarjetaConflicto {
  const porOt = c.codigo ? POR_OT[c.codigo as CodigoRuta] : undefined;
  if (porOt) return porOt;
  const porDoc = c.codigo ? POR_DOCUMENTO[c.codigo as CodigoRuta] : undefined;
  if (porDoc) return porDoc;
  if (c.status === 422 && c.contexto?.accion === 'cerrar') return 'cierre_motivo';
  return 'otro';
}

/** Una tarjeta por OT y tipo (con sus placas), salvo las de un documento, que van una por placa. */
export function tarjetasDeConflictos(conflictos: readonly ConflictoCampo[]): TarjetaConflicto[] {
  const tarjetas = new Map<string, TarjetaConflicto>();
  for (const c of conflictos) {
    const tipo = tipoDe(c);
    const ctx = c.contexto;
    const otId = ctx?.otId ?? null;
    const porDocumento = tipo === 'devuelto' || tipo === 'reubicado' || tipo === 'ya_recogido' || tipo === 'version';
    const id = porDocumento ? c.key : `${tipo}:${otId ?? c.key}`;
    const t = tarjetas.get(id) ?? {
      id, tipo, otId, organismo: ctx?.organismoNombre ?? 'esta parada', recogida: ctx?.recogidaNumero ?? null,
      placa: porDocumento ? ctx?.placa ?? null : null, recogidas: [], noEstaban: [], conCierre: false, claves: [],
    };
    t.claves.push(c.key);
    if (ctx?.accion === 'cerrar') t.conCierre = true;
    else if (ctx?.placa && !porDocumento) (ctx.resultado === 'no_estaba' ? t.noEstaban : t.recogidas).push(ctx.placa);
    tarjetas.set(id, t);
  }
  return [...tarjetas.values()];
}

/**
 * Un rechazo con señal que la pantalla también deja en «Cambios que no se guardaron». No pasan: el ítem que otro se llevó
 * y aquí se marcó «No estaba» (coherente) ni `VERSION_OT`, que con señal recarga la ruta con un aviso.
 */
export const esConflictoDeMarca = (marca: Marca) => (_status: number, codigo: string | null) =>
  !esCodigo(codigo, 'VERSION_OT') && !(esCodigo(codigo, 'ITEM_REUBICADO') && marca === 'no_estaba');
/** Al cerrar con señal solo pasan a tarjeta los que sacan la parada de la ruta; el resto se dice en la pantalla (§7). */
export const esConflictoDeCierre = (_status: number, codigo: string | null) =>
  esCodigo(codigo, 'OT_REASIGNADA', 'OT_LIBERADA', 'OT_CERRADA');
