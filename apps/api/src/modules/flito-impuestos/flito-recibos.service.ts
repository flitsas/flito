// FLITO Impuestos — carga de recibos por fase (Fase 4 P3 + HU #12590). Porta procesarRecibo/
// conciliar/evaluarExtraccion de impuestos.servicio.ts sobre drizzle + OCR Anthropic
// (extraerReciboImpuesto).
//
// Dos fases, y la declara quien carga (o la carpeta del ZIP). La marca de agua del documento NO la
// decide: la VIGILA (HU #12614, reglas puras en `flito-recibos.fase.ts`): el sello PAGADO que lee el
// OCR rechaza un pago sin sello o una liquidación con sello ANTES de escribir nada; ante la duda se
// respeta lo declarado. Y si dos archivos de la misma placa vienen en el lote con la misma fase, el
// sello dice cuál es la liquidación y cuál el pago (AC5).
//   · **Liquidación del impuesto** (`FaseRecibo.LIQUIDACION`): el documento de la hacienda sin marca.
//     Deja el impuesto `solicitado` con la marca `liquidado_en` y, si el OCR lo leyó con confianza,
//     el `valorLiquidado`. No cambia el estado y NUNCA abre revisión. No es la «Liquidación» de FLITO
//     (`flito_liquidaciones`, el total a cobrar).
//   · **Pago con marca** (`FaseRecibo.PAGO`): el mismo documento con el sello PAGADO. Es la ÚNICA vía
//     a `pagado`: validado por OCR concilia; con lectura dudosa va a revisión.
// Dedup CA-08 en dos frentes y para las dos fases: por hash (mismo archivo) y por número de recibo
// (mismo pago, PDF reexportado). El cruce es SOLO contra EN_GESTION de los organismos del gestor
// (CA-07/CA-10). Sobre un impuesto ya PAGADO cualquiera de las dos copias se adjunta como complemento.
//
// ── Recibo de caja (HU #12591) ───────────────────────────────────────────────────────────────────
// La segunda vía a `pagado`: el comprobante de la ventanilla, cargado UNO A UNO desde el detalle del
// impuesto (`cargarReciboCaja`). No cruza por placa —el impuesto ya viene identificado por id, con la
// frontera de `buscarConAcceso`— y solo se admite sobre un `solicitado` con liquidación registrada
// (`liquidado_en`). Reutiliza `conciliar`/`aRevision`/`insertarSoporte`/`archivar` tal cual; lo que
// cambia es el veredicto (`evaluarReciboCaja`: solo el valor, no hay placa) y `pagadoEn`, que sale de
// la fecha leída del recibo cuando es confiable. El dedup por número de recibo de la masiva NO aplica:
// el consecutivo de caja es otro espacio y ningún AC lo pide. El hash sí cruza contra los TRES tipos.
//
// ── Carga por fase desde el impuesto (HU #13208) ─────────────────────────────────────────────────
// `cargarReciboPorFase`: un archivo, por id y con la fase elegida. Reutiliza la masiva extraída en
// piezas (`numeroReciboEnOtro`, `escribirPorFase`, `adjuntarAPagado`) sin cambiar su comportamiento.
// Diferencias con la masiva: manda el id (la placa solo rechaza si se lee CON confianza y es otra),
// la fase ya cargada en ese impuesto es duplicado (no se reemplaza) y el pago exige el sello PAGADO
// leído con confianza (P-1: con el sello dudoso va a revisión). Diseño: docs/diseno/hu-13208-*.md.
//
// ── Compresión al guardar (HU #13207) ────────────────────────────────────────────────────────────
// `archivar` pasa el comprobante por `comprimirComprobante` (flito-recibos.compresion.ts) y guarda el
// resultado; `tamanoBytes` es el de lo guardado. Hash y OCR siguen sobre el original.
//
// ── Bolsa (Bug #14815, ADR-0053) ─────────────────────────────────────────────────────────────────
// `conciliar` descuenta la bolsa de la compañía y la de tránsito al dejar el impuesto `pagado`, por la vía que
// sea (masiva, caja, por fase): `cobrarPagoImpuesto` de `flito-bolsas.descuento-pago.ts`, misma tx, antes del UPDATE.
//
// ── Qué cambió en la HU #12053 ───────────────────────────────────────────────────────────────────
// El gestor está atado a VARIOS organismos (`flito_gestor_organismos`), así que `ctx.organismos` es
// una lista y hace falta separar las dos cosas que antes decidía un único código:
//
//   · **El filtro de candidatos**: `inArray(organismo_codigo, ctx.organismos)`. Y con la lista VACÍA
//     el gestor no cruza con NADA. Antes, «sin código» significaba «sin acotar» —el agujero por el
//     que un gestor sin organismo conciliaba contra impuestos de cualquier organismo, incluidos los
//     asumidos por Operaciones (la cola le salía vacía; la conciliación, no).
//   · **El umbral de OCR**: es propiedad del organismo que EMITE el documento, así que sale del
//     organismo del impuesto candidato y no de quién sube el archivo. El mapa código→umbral se carga
//     UNA vez por lote. Para `admin` NO cambia nada: sigue el umbral por defecto, como hoy (el
//     Feature deja «rediseñar las colas» fuera de alcance y ningún AC pide tocárselo).
//
// El umbral se conoce DESPUÉS de extraer (hace falta el candidato para saber su organismo), y eso no
// es un problema: el umbral no cambia lo que el OCR lee, solo marca `confiable`. Por eso la
// extracción se hace con el umbral por defecto y `confiable` se RE-MARCA antes de persistir — sin
// esa remarca, `FlitoRevisiones.tsx` pintaría «confiable» sobre el mismo campo que mandó el recibo a
// revisión. Cero llamadas de OCR adicionales.

import { createHash } from 'crypto';
import JSZip from 'jszip';
import { and, desc, eq, inArray, ne, sql, type SQL } from 'drizzle-orm';
import { db } from '../../db/client.js';
import {
  auditLogs, clients, flitoImpuestos, flitoRevisiones, flitoSoportes, flitoTramites,
  organismosTransitoConfig, vehicles,
} from '../../db/schema.js';
import { registrarCambio } from '../../shared/historial/estado-historial.js';
import {
  CampoImpuesto, CARGA_MASIVA_ARCHIVOS_POR_PETICION, CodigoErrorCargaPorFase, CodigoErrorReciboCaja, EstadoImpuesto, ESTADO_IMPUESTO_LABEL,
  FaseRecibo, FlujoRevision, ModalidadOrganismo, MotivoRevision, TipoSoporte, type ExtraccionImpuesto, type ResultadoReciboCaja,
  type RespuestaCargaPorFase,
} from '@operaciones/shared-types';
import {
  extraerReciboCaja, extraerReciboImpuesto, placaDesdeNombre, type DocumentoAAnalizar,
} from '../flito-ocr/flito-ocr.service.js';
import { buscarConAcceso } from './flito-impuestos.service.js';
import { exigirCompaniaPropia } from './flito-impuestos.alcance.js';
import {
  carpetaRaiz, faseDeCarpeta, leerSello, liquidacionPrimero, resolverPlacaRepetida, vigilarFase, type EntradaPlaca,
} from './flito-recibos.fase.js';
import { carpetaDe, umbralPara } from '../flito-parametrizacion/flito-parametrizacion.service.js';
import { uploadEntityDocument } from '../../services/storage.js';
import { comprimirComprobante } from './flito-recibos.compresion.js';
import { difiereMasQueTolerancia, rechazoPorValorDelPago } from './flito-impuestos.valor-comparacion.js';
import { conConcurrencia } from '../../shared/utils/con-concurrencia.js';
import { completarComprobanteFlit2, programarEnvioComprobante } from './flito-impuestos.envio-flit2.service.js';
import { esGestorDeOrganismo, type ArchivoSubido, type ImpuestoCtx } from './flito-factura-venta.service.js';
import { condicionPorCompania } from '../../shared/alcance-filas.js';
import { exigirImpuestoVigente, TRAMITE_VIVO } from '../../shared/tramite-vigente.js';
import { cobrarPagoImpuesto } from '../flito-bolsas/flito-bolsas.descuento-pago.js';
import { soporteVigente } from '../../shared/soportes/soporte-vigente.js';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Los dos tipos de soporte, uno por fase, y SIEMPRE desde el catálogo compartido: hasta la HU #12590
 * aquí vivía el literal `'recibo_impuesto_sin_marca'` mientras `soportes-zip.ts` buscaba
 * `recibo_impuesto_sin_marca_agua`, y el ZIP no encontraba la copia limpia (la 0196 renombró lo ya
 * escrito). El hash se evalúa contra los DOS, antes de bifurcar por fase (AC7).
 */
const TIPO_POR_FASE: Record<FaseRecibo, TipoSoporte> = {
  [FaseRecibo.LIQUIDACION]: TipoSoporte.RECIBO_IMPUESTO_SIN_MARCA_AGUA,
  [FaseRecibo.PAGO]: TipoSoporte.RECIBO_IMPUESTO,
};
/** Los tipos contra los que cruza el hash (AC7 de la #12590 y AC6 de la #12591): las dos fases y la caja. */
const TIPOS_RECIBO: readonly TipoSoporte[] = [
  TipoSoporte.RECIBO_IMPUESTO, TipoSoporte.RECIBO_IMPUESTO_SIN_MARCA_AGUA, TipoSoporte.RECIBO_CAJA_IMPUESTO,
];
/** Concurrencia del OCR en la carga masiva. Detalle de ejecución: no vive en shared-types. */
const OCR_CONCURRENCIA_CARGA_MASIVA = 5;

/** Solo el valor total bloquea (la placa se valida aparte, es la llave). Nº recibo/fecha/año no. */
const CAMPOS_REQUERIDOS_RECIBO: readonly CampoImpuesto[] = [CampoImpuesto.VALOR_TOTAL];

export const normalizarLlave = (v: string | null | undefined): string => (v ?? '').toUpperCase().replace(/[\s-]/g, '');
export const docDe = (a: ArchivoSubido, umbral: number): DocumentoAAnalizar => ({ nombreArchivo: a.originalname, contentType: a.mimetype, contenido: a.buffer, umbral });

interface Veredicto { aprobada: boolean; motivo?: MotivoRevision; detalle?: string }

/**
 * Decide si el recibo cruza y se lee bien para pagar solo: placa sobre umbral (llave) + valorTotal
 * sobre umbral. El año gravable/nº recibo/fecha se extraen pero NO bloquean (a pedido del negocio).
 */
export function evaluarReciboImpuesto(extraccion: ExtraccionImpuesto, umbral: number): Veredicto {
  const placa = extraccion[CampoImpuesto.PLACA];
  if (!placa || placa.confianza < umbral) {
    return { aprobada: false, motivo: MotivoRevision.CONFIANZA_INSUFICIENTE,
      detalle: `La placa se leyó con confianza ${placa?.confianza ?? 0}, bajo el umbral de ${umbral}.` };
  }
  const dudosos = CAMPOS_REQUERIDOS_RECIBO.filter((c) => { const e = extraccion[c]; return !e || e.valor === null || e.confianza < umbral; });
  if (dudosos.length > 0) {
    return { aprobada: false, motivo: MotivoRevision.CONFIANZA_INSUFICIENTE, detalle: `La lectura no superó el umbral de ${umbral} en: ${dudosos.join(', ')}.` };
  }
  return { aprobada: true };
}

/**
 * Veredicto del recibo de caja (HU #12591): SOLO el valor total, presente, no nulo y sobre el umbral.
 * No se reutiliza `evaluarReciboImpuesto` porque exige la placa como llave y el recibo de caja no la
 * trae (el impuesto ya está identificado por id). Devuelve el mismo `Veredicto`: `aRevision` no cambia.
 */
export function evaluarReciboCaja(extraccion: ExtraccionImpuesto, umbral: number): Veredicto {
  const total = extraccion[CampoImpuesto.VALOR_TOTAL];
  if (!total || total.valor === null || total.confianza < umbral) {
    return { aprobada: false, motivo: MotivoRevision.CONFIANZA_INSUFICIENTE, detalle: `La lectura no superó el umbral de ${umbral} en: ${CampoImpuesto.VALOR_TOTAL}.` };
  }
  return { aprobada: true };
}

/**
 * Error de negocio de la carga puntual del recibo de caja: lleva `codigo` porque la pantalla decide
 * por él (`ImpuestoError` solo lleva status + message y `handleError` responde `{ error }`).
 */
export class ReciboCajaError extends Error {
  constructor(public status: number, public codigo: CodigoErrorReciboCaja, message: string) { super(message); }
}

/** Escribe en `audit_logs` con la tx abierta o, para un rechazo que no abre ninguna, con `db` directo. */
export async function auditEnTx(escritor: Pick<typeof db, 'insert'>, ctx: ImpuestoCtx, resourceId: string, detail: string): Promise<void> {
  await escritor.insert(auditLogs).values({ userId: ctx.userId, userEmail: ctx.username, action: 'update', resource: 'flito_impuesto', resourceId, detail });
}

const aNumero = (v: string | null | undefined): string | null => (v == null || v === '' ? null : v);

export interface ItemRecibo { archivo: string; placa: string | null; idFlit: string | null; registroId: string | null; detalle: string }
export interface ResultadoRecibos {
  conciliados: ItemRecibo[]; enRevision: ItemRecibo[]; duplicados: ItemRecibo[]; complementos: ItemRecibo[]; noAsociados: ItemRecibo[];
  /** HU #12590: liquidaciones del impuesto registradas sobre un `solicitado` (marca, no transición). */
  liquidados: ItemRecibo[];
  /** HU #12614: rechazados porque el sello PAGADO contradice la fase declarada (nada escrito). */
  faseNoCoincide: ItemRecibo[];
  /** HU #12614 (AC6): primer segmento de las carpetas sin palabra de fase (sin repetidos, por tanda). */
  carpetasSinFase: string[];
}

// Datos de un impuesto candidato para conciliar/archivar.
export interface Candidato {
  impuestoId: string; estado: string; organismoCodigo: string; tramiteIdFlit: string; tramiteId: string;
  // `document` NO se trae (HU #11770): la carpeta se nombra con el id de la compañía, no con su NIT.
  placa: string | null; companiaId: number; carpeta: string | null; valorLiquidado: string | null;
  // D-5 (Fase 7): activación de diferencia de valor por organismo + tolerancia de la compañía.
  diferenciaActiva: boolean; tolerancia: string;
  /** HU #12590: cuándo se cargó la liquidación del impuesto; null = todavía no. */
  liquidadoEn: Date | null;
}
const SELECT_CAND = {
  impuestoId: flitoImpuestos.id, estado: flitoImpuestos.estado, organismoCodigo: flitoImpuestos.organismoCodigo,
  tramiteIdFlit: flitoTramites.idFlit, tramiteId: flitoTramites.id, placa: vehicles.plate, companiaId: clients.id,
  carpeta: clients.flitoCarpetaStorage, valorLiquidado: flitoImpuestos.valorLiquidado,
  liquidadoEn: flitoImpuestos.liquidadoEn,
  diferenciaActiva: organismosTransitoConfig.flitoDiferenciaValorActiva,
  tolerancia: clients.flitoToleranciaValorImpuesto,
} as const;
function fromCandidatos() {
  return db.select(SELECT_CAND).from(flitoImpuestos)
    .innerJoin(flitoTramites, eq(flitoImpuestos.tramiteId, flitoTramites.id))
    .innerJoin(vehicles, eq(flitoTramites.vehiculoId, vehicles.id))
    .innerJoin(clients, eq(flitoImpuestos.companiaId, clients.id))
    .innerJoin(organismosTransitoConfig, eq(flitoImpuestos.organismoCodigo, organismosTransitoConfig.codigo));
}

/**
 * Carga masiva de recibos. `fase` (HU #12590) es la fase por defecto para archivos sueltos; en un
 * ZIP la fase se deduce de la carpeta. Las liquidaciones del impuesto se procesan primero: así, si el
 * pago con marca del mismo impuesto viene en el mismo lote, ya encuentra `valorLiquidado` escrito y
 * la diferencia de valor (AC5) se evalúa contra él. Un archivo que falla no tumba el lote.
 *
 * `rutas` (HU #12056) es la ruta relativa DENTRO del ZIP de cada archivo, para las tandas que el
 * navegador arma abriendo el ZIP él mismo. Sin ella, la deducción por carpeta moriría en silencio y
 * todo caería a la fase por defecto. Es opcional y solo informativa: quien decide la fase sigue
 * siendo `faseDeCarpeta`, una sola vez, dentro de `expandir`.
 */
export async function cargarRecibos(archivos: ArchivoSubido[], fase: FaseRecibo, ctx: ImpuestoCtx, rutas?: readonly string[]): Promise<ResultadoRecibos> {
  const res: ResultadoRecibos = {
    conciliados: [], enRevision: [], duplicados: [], complementos: [], noAsociados: [], liquidados: [], faseNoCoincide: [], carpetasSinFase: [],
  };
  const { archivos: expandidos, carpetasSinFase } = await expandir(archivos, fase, rutas);
  res.carpetasSinFase = carpetasSinFase;
  // La liquidación primero: escribe `valorLiquidado` y el pago del mismo lote lo relee del candidato.
  liquidacionPrimero(expandidos, (a) => a.fase);

  const lote = await abrirLote(ctx);

  const pendientes: { archivo: Expandido; hash: string }[] = [];
  const hashesVistos = new Set<string>();
  for (const archivo of expandidos) {
    try {
      const hash = createHash('sha256').update(archivo.buffer).digest('hex');
      const dupId = hashesVistos.has(hash) ? 'lote' : await hashReciboYaCargado(hash);
      if (dupId) {
        res.duplicados.push({ archivo: archivo.originalname, placa: null, idFlit: null, registroId: dupId === 'lote' ? null : dupId, detalle: 'Ese pago ya está registrado: el archivo es idéntico a uno cargado antes.' });
        continue;
      }
      hashesVistos.add(hash);
      pendientes.push({ archivo, hash });
    } catch (e) {
      res.noAsociados.push({ archivo: archivo.originalname, placa: null, idFlit: null, registroId: null, detalle: (e as Error).message });
    }
  }

  // Se extrae con el umbral por defecto: el que de verdad aplica sale del organismo del candidato,
  // que todavía no se conoce. No cambia NADA de lo que el OCR lee —solo el flag `confiable`, que se
  // re-marca dentro de `procesarRecibo`, ya con el candidato en la mano (HU #12053)—.
  const extraidos = await conConcurrencia(pendientes, OCR_CONCURRENCIA_CARGA_MASIVA, async (item) => {
    try {
      return { ...item, extraccion: await extraerReciboImpuesto(docDe(item.archivo, lote.porDefecto)) };
    } catch (error) {
      return { ...item, error };
    }
  });

  // AC5 (HU #12614): la misma placa dos veces en el lote con la misma fase declarada → el sello
  // reparte liquidación/pago (o rechaza si no se distingue). Se decide ANTES de cruzar y sin
  // consultas: la llave es la misma que usará `procesarRecibo` (placa del OCR, o del nombre a falta
  // de ella), y el `confiable` del sello es el del umbral por defecto del lote (ver `flito-recibos.fase.ts`).
  const aProcesar = await repartirPorSello(extraidos, ctx, res);

  for (const item of aProcesar) {
    try {
      if ('error' in item && item.error) throw item.error;
      const extraido = 'extraccion' in item ? item.extraccion : undefined;
      if (!extraido) throw new Error('Error procesando el archivo.');
      await procesarRecibo(item.archivo, lote, ctx, res, extraido, item.hash);
    } catch (e) {
      res.noAsociados.push({ archivo: item.archivo.originalname, placa: null, idFlit: null, registroId: null, detalle: (e as Error).message });
    }
  }
  consolidarMismoLote(res);
  return res;
}

type Extraido = { archivo: Expandido; hash: string } & ({ extraccion: ExtraccionImpuesto } | { error: unknown });

/**
 * AC5: aplica `resolverPlacaRepetida` al lote ya leído. Devuelve los que siguen a `procesarRecibo`
 * —con la fase que dictó el sello y otra vez liquidaciones primero— y empuja al resumen los
 * rechazados (`faseNoCoincide`, auditados con la placa como recurso: no hubo cruce) y los
 * `duplicados` (mismo sello repetido; nada que auditar, no se escribió nada).
 */
async function repartirPorSello(extraidos: Extraido[], ctx: ImpuestoCtx, res: ResultadoRecibos): Promise<Extraido[]> {
  const entradas: EntradaPlaca[] = extraidos.map((item) => {
    const ex = 'extraccion' in item ? item.extraccion : undefined;
    const llave = ex ? normalizarLlave(ex[CampoImpuesto.PLACA]?.valor ?? placaDesdeNombre(item.archivo.originalname)) : '';
    return { archivo: item.archivo.originalname, llave: llave || null, fase: item.archivo.fase, sello: ex ? leerSello(ex) : null };
  });
  const decisiones = resolverPlacaRepetida(entradas);
  const siguen: Extraido[] = [];
  for (const [i, item] of extraidos.entries()) {
    const decision = decisiones[i]!;
    const placa = entradas[i]!.llave;
    if (decision.accion === 'procesar') { siguen.push({ ...item, archivo: { ...item.archivo, fase: decision.fase } }); continue; }
    const renglon: ItemRecibo = { archivo: item.archivo.originalname, placa, idFlit: null, registroId: null, detalle: decision.detalle };
    if (decision.accion === 'duplicado') { res.duplicados.push(renglon); continue; }
    res.faseNoCoincide.push(renglon);
    await auditEnTx(db, ctx, placa ?? '—',
      `Recibo rechazado por fase (declarada ${item.archivo.fase}; placa ${placa ?? '—'} repetida en el lote). ${decision.detalle} Archivo ${item.archivo.originalname}.`);
  }
  return liquidacionPrimero(siguen, (item) => item.archivo.fase);
}

/**
 * AC4: si la liquidación y el pago con marca del MISMO impuesto vinieron en el mismo lote, el
 * resumen cuenta ese impuesto una sola vez, en `conciliados`. La liquidación ya quedó escrita en BD
 * (se procesó primero); solo se pliega el renglón del resumen y se deja constancia en el detalle.
 */
function consolidarMismoLote(res: ResultadoRecibos): void {
  const pagados = new Map(res.conciliados.map((c) => [c.registroId, c]));
  res.liquidados = res.liquidados.filter((l) => {
    const c = l.registroId ? pagados.get(l.registroId) : undefined;
    if (!c) return true;
    c.detalle += ` Incluye la liquidación del mismo lote (${l.archivo}).`;
    return false;
  });
}

/**
 * Lo que vale para TODO el lote: la frontera del actor y los umbrales de sus organismos. El mapa se
 * carga con UNA consulta, no una por archivo.
 */
export interface LoteRecibos {
  esGestor: boolean;
  organismos: string[];
  /** HU #13426: compañía → solo sus impuestos; otro enlace no gestor → `false`. `undefined` = sin acotar. */
  porAlcance: SQL | undefined;
  /** El umbral con el que se EXTRAE siempre (y el que aplica a Operaciones, sin cambios). */
  porDefecto: number;
  /** código de organismo → su umbral. Solo se consulta para el gestor. */
  umbrales: Map<string, number>;
}

export async function abrirLote(ctx: ImpuestoCtx): Promise<LoteRecibos> {
  // HU #13426 (AC9): «gestor» lo decide el ENLACE `organismos_transito`, no el nombre del rol.
  const esGestor = esGestorDeOrganismo(ctx);
  const organismos = esGestor ? ctx.organismos : [];
  const umbrales = new Map<string, number>();
  if (organismos.length > 0) {
    const filas = await db.select({ codigo: organismosTransitoConfig.codigo, u: organismosTransitoConfig.flitoUmbralOcr })
      .from(organismosTransitoConfig).where(inArray(organismosTransitoConfig.codigo, organismos));
    for (const f of filas) umbrales.set(f.codigo, umbralPara(f.u));
  }
  const porAlcance = esGestor ? undefined : condicionPorCompania(flitoImpuestos.companiaId, ctx.alcance);
  return { esGestor, organismos, porAlcance, porDefecto: umbralPara(null), umbrales };
}

/**
 * El umbral que aplica a ESTE impuesto: el de su organismo cuando quien carga es el gestor. Para
 * Operaciones, el de siempre.
 */
export function umbralDelCandidato(lote: LoteRecibos, organismoCodigo: string): number {
  if (!lote.esGestor) return lote.porDefecto;
  return lote.umbrales.get(organismoCodigo) ?? lote.porDefecto;
}

/**
 * Vuelve a marcar `confiable` con el umbral que de verdad aplica. Es recorrer campos ya extraídos
 * recalculando un booleano: no vuelve a llamar al OCR ni cambia ningún valor ni ninguna confianza.
 */
/** Reevalúa `confiable` de cada campo contra el umbral del organismo. Exportada para comprobantes (HU #12630). */
export function remarcarConfiable(extraccion: ExtraccionImpuesto, umbral: number): ExtraccionImpuesto {
  const salida: ExtraccionImpuesto = {};
  for (const [campo, dato] of Object.entries(extraccion) as [CampoImpuesto, ExtraccionImpuesto[CampoImpuesto]][]) {
    salida[campo] = dato ? { ...dato, confiable: dato.confianza >= umbral } : dato;
  }
  return salida;
}

/** CA-08 (1): el mismo archivo, byte por byte, ya está cargado. */
export async function hashReciboYaCargado(hash: string): Promise<string | null> {
  const [dup] = await db.select({ impuestoId: flitoSoportes.impuestoId }).from(flitoSoportes)
    .where(and(eq(flitoSoportes.hash, hash), inArray(flitoSoportes.tipo, TIPOS_RECIBO), soporteVigente())).limit(1);
  return dup?.impuestoId ?? null;
}

/**
 * Recibe la extracción YA hecha (el OCR corre en tandas, fuera) y el `lote`, que trae la frontera del
 * actor y sus umbrales. `extraido` viene marcado con el umbral por defecto: se re-marca abajo, con el
 * organismo del candidato ya conocido.
 *
 * Lo común a las dos fases va primero (placa, candidato, remarca, dedup por número de recibo); la
 * bifurcación por `archivo.fase` es lo último, y cada fase escribe en su propia transacción.
 */
async function procesarRecibo(
  archivo: Expandido,
  lote: LoteRecibos,
  ctx: ImpuestoCtx,
  res: ResultadoRecibos,
  extraido: ExtraccionImpuesto,
  hash: string,
): Promise<void> {
  const placa = extraido[CampoImpuesto.PLACA]?.valor ?? placaDesdeNombre(archivo.originalname);
  if (!placa) {
    // Sin placa no hay llave de cruce. Se descarta con el aviso: el fichero original sigue en manos
    // de quien lo cargó, así que se puede reintentar con una copia legible.
    res.noAsociados.push({ archivo: archivo.originalname, placa: null, idFlit: null, registroId: null,
      detalle: 'El recibo no permitió leer la placa, así que no se pudo asociar. Se descarta: vuelve a cargarlo con una copia legible.' });
    return;
  }

  // Cruce SOLO contra EN_GESTION de los organismos del gestor (CA-07/CA-10).
  const candidato = await buscarCandidato(placa, EstadoImpuesto.SOLICITADO, lote);
  if (!candidato) {
    // ¿Es la otra fase (o una copia) de un pago ya conciliado? Se adjunta, no se rechaza (AC6).
    if (await adjuntarComplemento(archivo, placa, archivo.fase, lote, hash, ctx, res)) return;
    // Se descarta con el aviso. La bandeja de pendientes que antes lo guardaba se retiró: acumulaba
    // recibos que no llegaban a cruzar, y el fichero original sigue en manos de quien lo cargó.
    res.noAsociados.push({ archivo: archivo.originalname, placa, idFlit: null, registroId: null,
      detalle: `El recibo dice placa ${placa}, pero no hay ningún impuesto en gestión con esa placa en este organismo. Se descarta: vuelve a cargarlo cuando el impuesto esté en gestión.` });
    return;
  }

  // Ya se conoce el organismo del impuesto: el umbral es el SUYO, y `confiable` se re-marca con él
  // ANTES de persistir. Sin esta línea, la pantalla de revisión puede decir «confiable» sobre el
  // mismo campo que mandó el recibo a revisión.
  const umbral = umbralDelCandidato(lote, candidato.organismoCodigo);
  const extraccion = remarcarConfiable(extraido, umbral);

  // HU #12614 (AC2/AC3): el sello PAGADO, ya `confiable` con el umbral del organismo, vigila la fase
  // declarada. El rechazo sale ANTES de archivar y de abrir transacción: nada en storage ni en BD
  // salvo la auditoría. Ante la duda (sello ilegible o bajo el umbral) se respeta lo declarado (AC4).
  const rechazo = vigilarFase(archivo.fase, leerSello(extraccion));
  if (rechazo) {
    const lectura = extraccion[CampoImpuesto.SELLO_PAGADO];
    await auditEnTx(db, ctx, candidato.impuestoId,
      `Recibo rechazado por fase (declarada ${archivo.fase}; sello PAGADO leído ${lectura?.valor ?? '—'} con confianza ${lectura?.confianza ?? 0}, umbral ${umbral}). ` +
      `${rechazo.detalle} Archivo ${archivo.originalname}. Trámite ${candidato.tramiteIdFlit}.`);
    res.faseNoCoincide.push({ archivo: archivo.originalname, placa, idFlit: candidato.tramiteIdFlit, registroId: candidato.impuestoId, detalle: rechazo.detalle });
    return;
  }

  // CA-08 (2): mismo número de recibo en otro impuesto (PDF reexportado, bytes distintos).
  const numeroRecibo = extraccion[CampoImpuesto.NUMERO_RECIBO]?.valor ?? null;
  const mismoNumero = await numeroReciboEnOtro(numeroRecibo, candidato.impuestoId);
  if (mismoNumero) {
    res.duplicados.push({ archivo: archivo.originalname, placa, idFlit: candidato.tramiteIdFlit, registroId: mismoNumero, detalle: `El recibo número ${numeroRecibo} ya está registrado en otro impuesto.` });
    return;
  }

  // Liquidación (AC2/AC3): sin veredicto. Pago con marca (AC4): validado por OCR concilia; dudoso, a revisión.
  const veredicto = archivo.fase === FaseRecibo.PAGO ? evaluarReciboImpuesto(extraccion, umbral) : null;
  const escrito = await escribirPorFase(candidato, archivo, archivo.fase, extraccion, veredicto, placa, hash, ctx);
  const item: ItemRecibo = { archivo: archivo.originalname, placa, idFlit: candidato.tramiteIdFlit, registroId: candidato.impuestoId, detalle: '' };
  if (escrito.tipo === 'liquidado') {
    item.detalle = escrito.valorLiquidado !== undefined
      ? `Liquidación del impuesto registrada. Valor liquidado ${escrito.valorLiquidado}; el impuesto sigue en gestión hasta el pago con marca.`
      : 'Liquidación del impuesto registrada; el valor no se leyó con confianza y no se escribió. El impuesto sigue en gestión hasta el pago con marca.';
    res.liquidados.push(item);
    return;
  }
  item.detalle = escrito.tipo === 'pagado' ? 'Conciliado y pagado sin intervención.' : (veredicto?.detalle ?? 'En revisión.');
  (escrito.tipo === 'pagado' ? res.conciliados : res.enRevision).push(item);
}

/**
 * CA-08 (2): el id de OTRO impuesto que ya registra ese número de recibo (PDF reexportado, bytes
 * distintos), o null. Sin número leído no hay cruce. La usan la masiva y la carga por fase (HU #13208).
 */
async function numeroReciboEnOtro(numeroRecibo: string | null, impuestoId: string): Promise<string | null> {
  if (!numeroRecibo) return null;
  const [mismoNumero] = await db.select({ id: flitoImpuestos.id }).from(flitoImpuestos)
    .where(and(sql`${flitoImpuestos.extraccion} -> 'numeroRecibo' ->> 'valor' = ${numeroRecibo}`, ne(flitoImpuestos.id, impuestoId))).limit(1);
  return mismoNumero?.id ?? null;
}

/** Lo que escribió `escribirPorFase`: cada camino lo traduce a su forma (renglón de la masiva o respuesta por id). */
type Escrito =
  | { tipo: 'liquidado'; soporteId: string; valorLiquidado: string | undefined }
  | { tipo: 'pagado'; soporteId: string; valorPagado: string | null; marcadoPorDiferencia: boolean }
  | { tipo: 'en_revision'; soporteId: string; revisionId: string };

/** Corre DENTRO de la transacción, antes de escribir; si lanza, la transacción no escribe nada (HU #13208, R-1). */
type Recomprobar = (tx: Tx) => Promise<void>;

/**
 * La escritura de un recibo sobre un `solicitado`, por fase. No decide nada: recibe el veredicto ya
 * calculado (la masiva usa `evaluarReciboImpuesto`; la carga por id, `evaluarPagoPorFase`).
 *   · Liquidación: `marcarLiquidado` (sin veredicto, sin revisión; un valor dudoso no se escribe).
 *   · Pago: `conciliar` si el veredicto aprueba; `aRevision` con `placaSugerida` si no.
 * Archiva (con la compresión de la HU #13207) ANTES de abrir la transacción, como siempre.
 */
async function escribirPorFase(
  cand: Candidato, archivo: ArchivoSubido, fase: FaseRecibo, extraccion: ExtraccionImpuesto, veredicto: Veredicto | null,
  placaSugerida: string | null, hash: string, ctx: ImpuestoCtx, recomprobar?: Recomprobar,
): Promise<Escrito> {
  const tipo = TIPO_POR_FASE[fase];
  const guardado = await archivar(cand, archivo);
  return db.transaction(async (tx): Promise<Escrito> => {
    if (recomprobar) await recomprobar(tx);
    const soporteId = await insertarSoporte(tx, cand.impuestoId, archivo, tipo, ctx, guardado, hash);
    if (fase === FaseRecibo.LIQUIDACION) {
      return { tipo: 'liquidado', soporteId, valorLiquidado: await marcarLiquidado(tx, cand, extraccion, soporteId, ctx) };
    }
    if (veredicto?.aprobada) {
      const r = await conciliar(tx, cand, extraccion, soporteId, ctx);
      return { tipo: 'pagado', soporteId, ...r };
    }
    const revisionId = await aRevision(tx, soporteId, extraccion, veredicto ?? { aprobada: false }, cand.impuestoId, placaSugerida, ctx);
    return { tipo: 'en_revision', soporteId, revisionId };
  });
}

/** Exportada para el test (Épica #14707, D10: la carrera con un trámite muerto cuyo impuesto aún no se descartó). */
export async function buscarCandidato(placa: string, estado: EstadoImpuesto, lote: LoteRecibos): Promise<Candidato | null> {
  const conds = [
    eq(flitoImpuestos.estado, estado),
    // Misma frontera que la cola: la autogestión deja fuera, salvo el desbloqueo excepcional
    // (HU #10980). Si no, un recibo de un trámite desbloqueado no cruzaría con su impuesto.
    sql`(NOT COALESCE(${clients.impuestosAutogestionable}, false) OR ${flitoImpuestos.excepcionAutogestion})`,
    sql`UPPER(REPLACE(${vehicles.plate}, '-', '')) = ${normalizarLlave(placa)}`,
    // Épica #14707 (D10): un trámite muerto no cruza por placa (su impuesto ya es `descartado`; esto cubre la carrera).
    TRAMITE_VIVO(),
  ];
  // La frontera solo la tiene el gestor; para Operaciones no se acota nada, igual que hoy. Añadir
  // aquí la bandera cubre de una vez los dos usos de esta función: la conciliación de un recibo
  // limpio y el complemento con marca de agua sobre un pagado.
  //
  // Y con la lista VACÍA el gestor no cruza con NADA (HU #12053). Es el cambio que cierra el
  // agujero: antes «sin código» era «sin acotar», así que un gestor sin organismo —el que producía
  // la pantalla, porque la API le prohibía tener `transito_codigo`— conciliaba contra impuestos de
  // cualquier organismo, incluidos los asumidos por Operaciones. Dinero real, dos veces.
  if (lote.porAlcance) conds.push(lote.porAlcance);
  if (lote.esGestor) {
    if (lote.organismos.length === 0) return null;
    conds.push(inArray(flitoImpuestos.organismoCodigo, lote.organismos));
    conds.push(eq(flitoImpuestos.gestionOperaciones, false));
  }
  const [r] = await fromCandidatos().where(and(...conds))
    .orderBy(desc(flitoImpuestos.pagadoEn), desc(flitoImpuestos.createdAt), desc(flitoImpuestos.id)).limit(1); // determinista
  return r ?? null;
}

/**
 * El recibo ya no cruza con un EN_GESTION: puede ser la otra fase (o una copia) de un pago ya
 * conciliado. Se adjunta al PAGADO si ese impuesto no tiene ya esa misma copia. Devuelve true si se
 * adjuntó.
 *
 * AC6: una liquidación del impuesto que llega DESPUÉS del pago deja `liquidado_en` si estaba vacío
 * (el impuesto sí tiene su liquidación, aunque llegara tarde), pero NO toca el estado, el pago ni
 * `valorLiquidado`: el impuesto ya está pagado y la diferencia de valor ya se evaluó.
 * Bug #14908 (9-dic-2026): por la carga POR ID (`cargarReciboPorFase`) un PAGO que llega aquí ya pasó la comparación
 * con `valor_liquidado` en `validarComprobantePorId` (rechazo `valor_no_coincide`/`valor_no_legible` si no cuadra). La
 * masiva por placa conserva la marca blanda (fuera del alcance del Bug).
 */
async function adjuntarComplemento(archivo: ArchivoSubido, placa: string, fase: FaseRecibo, lote: LoteRecibos, hash: string, ctx: ImpuestoCtx, res: ResultadoRecibos): Promise<boolean> {
  const pagado = await buscarCandidato(placa, EstadoImpuesto.PAGADO, lote);
  if (!pagado) return false;
  const adjunto = await adjuntarAPagado(pagado, archivo, fase, hash, ctx);
  if (!adjunto) return false; // ya tiene esa copia: es duplicado, no complemento
  res.complementos.push({ archivo: archivo.originalname, placa, idFlit: pagado.tramiteIdFlit, registroId: pagado.impuestoId, detalle: `Comprobante de ${adjunto.cual} adjuntado al pago de ${pagado.tramiteIdFlit}.` });
  return true;
}

/** ¿El impuesto ya tiene un soporte vigente (no descartado) de ese tipo? Una revisión rechazada lo descarta. */
async function faseYaCargada(escritor: Pick<typeof db, 'select'>, impuestoId: string, tipo: TipoSoporte): Promise<boolean> {
  const [fila] = await escritor.select({ n: sql<number>`count(*)` }).from(flitoSoportes)
    .where(and(eq(flitoSoportes.impuestoId, impuestoId), eq(flitoSoportes.tipo, tipo), soporteVigente()));
  return Number(fila?.n ?? 0) > 0;
}

/**
 * El núcleo del complemento (AC6 de la #12590), ya con el `pagado` en la mano: si ese impuesto no
 * tiene esa fase, la archiva y la adjunta; la liquidación tardía deja `liquidado_en` si estaba vacío.
 * Devuelve null si la fase ya estaba. La masiva lo llama tras buscar por placa; la carga por id (HU
 * #13208), con el candidato del id.
 */
async function adjuntarAPagado(
  pagado: Candidato, archivo: ArchivoSubido, fase: FaseRecibo, hash: string, ctx: ImpuestoCtx, recomprobar?: Recomprobar,
): Promise<{ soporteId: string; cual: string } | null> {
  const tipo = TIPO_POR_FASE[fase];
  if (await faseYaCargada(db, pagado.impuestoId, tipo)) return null;
  const cual = fase === FaseRecibo.LIQUIDACION ? 'la liquidación del impuesto (sin marca)' : 'el pago con marca';
  const marcaLiquidado = fase === FaseRecibo.LIQUIDACION && pagado.liquidadoEn === null;
  const guardado = await archivar(pagado, archivo);
  const soporteId = await db.transaction(async (tx) => {
    if (recomprobar) await recomprobar(tx);
    const id = await insertarSoporte(tx, pagado.impuestoId, archivo, tipo, ctx, guardado, hash);
    if (marcaLiquidado) await tx.update(flitoImpuestos).set({ liquidadoEn: new Date(), updatedAt: new Date() }).where(eq(flitoImpuestos.id, pagado.impuestoId));
    await auditEnTx(tx, ctx, pagado.impuestoId, `Comprobante complementario (${cual}) adjuntado al pago de ${pagado.tramiteIdFlit}.${marcaLiquidado ? ' Queda marcado como liquidado.' : ''} Soporte ${id}.`);
    // HU #13268 (AC4, RN-02): el recibo que llega después saca de `sin_comprobante`; nunca crea fila.
    await completarComprobanteFlit2(tx, pagado.impuestoId);
    return id;
  });
  return { soporteId, cual };
}

/**
 * Liquidación del impuesto (HU #12590, AC2/AC3): la marca `liquidado_en` sobre un `solicitado`.
 * Escribe `valorLiquidado` SOLO si el OCR lo leyó con confianza (`confiable` ya re-marcado con el
 * umbral del organismo); si no, la clave no entra en el `set` y se conserva el anterior. No toca
 * `estado`, `pagadoEn`, `valorPagado`, `marcadoPorDiferencia`, `motivoRechazo` ni `extraccion` (esa
 * columna es la lectura del pago). El historial registra el hecho sin transición
 * (`estadoAnterior === estadoNuevo`), como `asumirEnOperaciones`. Devuelve el valor escrito, o
 * `undefined` si no se escribió.
 */
async function marcarLiquidado(tx: Tx, cand: Candidato, extraccion: ExtraccionImpuesto, soporteId: string, ctx: ImpuestoCtx): Promise<string | undefined> {
  const total = extraccion[CampoImpuesto.VALOR_TOTAL];
  const valorLiquidado = total?.confiable ? aNumero(total.valor) ?? undefined : undefined;
  await tx.update(flitoImpuestos).set({
    liquidadoEn: new Date(), ...(valorLiquidado !== undefined ? { valorLiquidado } : {}), updatedAt: new Date(),
  }).where(eq(flitoImpuestos.id, cand.impuestoId));
  const valorTexto = valorLiquidado ?? '— (OCR no confiable; se conserva el anterior)';
  await auditEnTx(tx, ctx, cand.impuestoId,
    `Liquidación del impuesto cargada (fase liquidacion). Valor liquidado ${valorTexto}, ` +
    `recibo ${extraccion[CampoImpuesto.NUMERO_RECIBO]?.valor ?? '—'}. Soporte ${soporteId}. Trámite ${cand.tramiteIdFlit}.`);
  await registrarCambio(tx, {
    concepto: 'impuesto', registroId: cand.impuestoId,
    estadoAnterior: cand.estado, estadoNuevo: cand.estado,
    motivo: `Liquidación del impuesto cargada. Valor ${valorLiquidado ?? '—'}.`,
    usuarioId: ctx.userId, usuarioEmail: ctx.username,
  });
  return valorLiquidado;
}

/**
 * Conciliación → PAGADO. La diferencia de valor (CA-09) está APAGADA por defecto (D-5): el
 * valorLiquidado de FLIT no siempre es fiable y el total pagado incluye el servicio de FLITO. Se
 * ACTIVA por organismo (`flitoDiferenciaValorActiva`, Fase 7) donde la fuente sí lo es: si el
 * |pagado - liquidado| supera la tolerancia de la compañía, se MARCA para revisión (marcadoPorDiferencia)
 * pero NO bloquea el pago. El valor se guarda siempre (lo consume Liquidaciones).
 */
/**
 * Bug #15068 residual: alta de `flito_impuestos` en la misma tx del apply cuando no había fila
 * (FLITO no gestiona: organismo autogestionado y/o compañía; Épica #14713). Vive en el módulo dueño
 * para que comprobantes no escriba destinos (AC6 HU #12630). No habilita solicitud ni registro manual.
 */
export async function altaImpuestoAlAplicar(
  tx: Tx,
  cand: Pick<Candidato, 'impuestoId' | 'tramiteId' | 'organismoCodigo' | 'companiaId'>,
  modalidad: ModalidadOrganismo,
  ctx: Pick<ImpuestoCtx, 'userId' | 'username'>,
): Promise<void> {
  await tx.insert(flitoImpuestos).values({
    id: cand.impuestoId,
    tramiteId: cand.tramiteId,
    estado: EstadoImpuesto.SOLICITADO,
    organismoCodigo: cand.organismoCodigo,
    companiaId: cand.companiaId,
    modalidadAplicada: modalidad,
  });
  await registrarCambio(tx, {
    concepto: 'impuesto',
    registroId: cand.impuestoId,
    estadoAnterior: null,
    estadoNuevo: EstadoImpuesto.SOLICITADO,
    motivo: 'Alta al aplicar comprobante (sin gestión FLITO; Bug #15068).',
    usuarioId: ctx.userId,
    usuarioEmail: ctx.username,
  });
}

/**
 * La ÚNICA vía a `pagado` de un impuesto por documento (ADR-0018 §4, D1 de la Épica #12245): carga
 * masiva, recibo de caja y comprobantes universales (HU #12630) pasan por aquí. Escribe estado,
 * `valor_pagado`, `marcado_por_diferencia` (D-5), la auditoría y la fila de `flito_estado_historial`.
 * Bug #14815: ANTES de escribir, bloquea el trámite y descuenta la bolsa (`cobrarPagoImpuesto`, RN-P4). El
 * comprobante universal pasa `bolsa = 'universal'`: él mismo descuenta justo después en su tx, atado al comprobante.
 */
export async function conciliar(
  tx: Tx, cand: Candidato, extraccion: ExtraccionImpuesto, soporteId: string, ctx: ImpuestoCtx,
  // HU #12591: la carga masiva sigue pagando «hoy»; el recibo de caja pasa la fecha leída del recibo.
  pagadoEn: Date = new Date(), bolsa: 'modulo' | 'universal' = 'modulo',
): Promise<{ valorPagado: string | null; marcadoPorDiferencia: boolean }> {
  const valorPagado = aNumero(extraccion[CampoImpuesto.VALOR_TOTAL]?.valor);
  if (bolsa === 'modulo') await cobrarPagoImpuesto(tx, cand.impuestoId, valorPagado, ctx);
  const marcadoPorDiferencia = evaluarDiferencia(cand, valorPagado);
  await tx.update(flitoImpuestos).set({
    estado: EstadoImpuesto.PAGADO, extraccion, valorPagado, marcadoPorDiferencia,
    pagadoEn, motivoRechazo: null, updatedAt: new Date(),
  }).where(eq(flitoImpuestos.id, cand.impuestoId));
  const notaDiferencia = marcadoPorDiferencia
    ? ` MARCADO por diferencia de valor: pagado ${valorPagado ?? '—'} vs liquidado ${cand.valorLiquidado ?? '—'} supera la tolerancia ${cand.tolerancia}.`
    : '';
  await auditEnTx(tx, ctx, cand.impuestoId,
    `Pago conciliado (solicitado→pagado). Valor pagado ${valorPagado ?? '—'}, liquidado ${cand.valorLiquidado ?? '—'}, ` +
    `recibo ${extraccion[CampoImpuesto.NUMERO_RECIBO]?.valor ?? '—'}. Soporte ${soporteId}. Trámite ${cand.tramiteIdFlit}.${notaDiferencia}`);

  // El estado de partida sale del candidato, no se asume `solicitado`: la conciliación también
  // alcanza a los que estaban `con_novedad`, y el historial debe decir de dónde vino de verdad.
  await registrarCambio(tx, {
    concepto: 'impuesto', registroId: cand.impuestoId,
    estadoAnterior: cand.estado, estadoNuevo: EstadoImpuesto.PAGADO,
    motivo: `Pago conciliado. Valor ${valorPagado ?? '—'}.${notaDiferencia}`,
    usuarioId: ctx.userId, usuarioEmail: ctx.username,
  });
  // HU #13268 (AC1): solo programa la fila del outbox; el envío lo hace el cron, fuera de la tx.
  await programarEnvioComprobante(tx, cand.impuestoId);
  return { valorPagado, marcadoPorDiferencia };
}

/**
 * D-5: ¿hay que marcar diferencia de valor? Solo si el organismo la tiene activa, hay valor
 * liquidado (fuente fiable) y pagado, y su diferencia absoluta excede la tolerancia de la compañía.
 * No bloquea el pago; solo levanta la marca para que Operaciones la revise.
 */
export function evaluarDiferencia(cand: Pick<Candidato, 'diferenciaActiva' | 'valorLiquidado' | 'tolerancia'>, valorPagado: string | null): boolean {
  if (!cand.diferenciaActiva) return false;
  return difiereMasQueTolerancia(valorPagado, cand.valorLiquidado, cand.tolerancia); // Bug #14908: aritmética compartida
}

/** Devuelve el id de la revisión abierta (la carga masiva lo ignora; el recibo de caja lo responde). */
async function aRevision(tx: Tx, soporteId: string, extraccion: ExtraccionImpuesto, veredicto: Veredicto, impuestoId: string, placa: string | null, ctx: ImpuestoCtx): Promise<string> {
  const [r] = await tx.insert(flitoRevisiones).values({
    modulo: FlujoRevision.IMPUESTOS, motivo: veredicto.motivo!, detalle: veredicto.detalle!,
    registroId: impuestoId, soporteId, placaSugerida: placa, extraccion, resuelto: false,
  }).returning({ id: flitoRevisiones.id });
  await auditEnTx(tx, ctx, impuestoId, `Recibo a revisión (${veredicto.motivo}): ${veredicto.detalle} Soporte ${soporteId}.`);
  return r.id;
}

export async function insertarSoporte(tx: Tx, impuestoId: string, archivo: ArchivoSubido, tipo: string, ctx: ImpuestoCtx, guardado: Guardado, hash: string): Promise<string> {
  const [s] = await tx.insert(flitoSoportes).values({
    tipo, nombreArchivo: archivo.originalname, contentType: archivo.mimetype, storageKey: guardado.storageKey, hash, tamanoBytes: guardado.tamanoBytes,
    impuestoId, subidoPorId: ctx.userId, subidoPorNombre: ctx.username,
  }).returning({ id: flitoSoportes.id });
  return s.id;
}

/** Lo que quedó en storage: la clave y el tamaño de lo GUARDADO (puede ser el comprimido, HU #13207). */
export interface Guardado { storageKey: string; tamanoBytes: number }

// HU #13207: se comprime aquí, después del hash, del OCR y del dedupe (todos sobre el original). `archivo`
// no se muta: el hash que llega a `insertarSoporte` sigue siendo el sha256 de lo subido.
export async function archivar(cand: Candidato, archivo: ArchivoSubido): Promise<Guardado> {
  const carpeta = carpetaDe({ id: cand.companiaId, flitoCarpetaStorage: cand.carpeta }, 'impuestos/recibos');
  const c = await comprimirComprobante({ buffer: archivo.buffer, mimetype: archivo.mimetype });
  const storageKey = await uploadEntityDocument(carpeta, cand.impuestoId, archivo.originalname, c.buffer, archivo.mimetype);
  return { storageKey, tamanoBytes: c.buffer.length };
}

/** Tope defensivo de la ruta declarada por el cliente. Un valor más largo no es una ruta de ZIP. */
const RUTA_MAX_LONGITUD = 1024;

/**
 * Normaliza el campo `rutas` del multipart (HU #12056). multer entrega un `string` cuando viaja un
 * solo valor y un `string[]` cuando viajan varios, así que las dos formas valen.
 *
 * Cualquier otra cosa —objeto, número, un elemento que no sea texto, una ruta absurdamente larga, o
 * más rutas de las que caben archivos en una petición— descarta la lista ENTERA: emparejar a medias
 * es peor que caer al defecto del checkbox, y un cliente viejo o un proxy que reordene es un caso
 * real, no una hipótesis. El emparejamiento por cardinalidad se comprueba después, en `expandir`.
 */
export function normalizarRutas(valor: unknown): string[] | undefined {
  const lista = typeof valor === 'string' ? [valor] : Array.isArray(valor) ? valor : undefined;
  if (!lista || lista.length === 0 || lista.length > CARGA_MASIVA_ARCHIVOS_POR_PETICION) return undefined;
  if (!lista.every((v) => typeof v === 'string' && v.length <= RUTA_MAX_LONGITUD)) return undefined;
  return lista as string[];
}

/** Un archivo del lote con su fase ya decidida (HU #12590). */
type Expandido = ArchivoSubido & { fase: FaseRecibo };

/**
 * Expande ZIP marcando cada recibo con su fase por la carpeta; sueltos usan la ruta declarada por el
 * cliente (tandas de ZIP abierto en el navegador) y, a falta de ella, la fase por defecto.
 *
 * La ruta declarada es TEXTO DEL CLIENTE y casi no sale de aquí: alimenta `faseDeCarpeta` (la regla
 * de carpetas: «sin marca»/«original»/«liquidac…» = liquidación; «con marca»/«pagad…» = pago, y el
 * pago manda si la carpeta dice las dos cosas) y, cuando la carpeta no nombra ninguna fase, su
 * PRIMER segmento se devuelve en `carpetasSinFase` para que quien cargó sepa que ahí aplicó la fase
 * por defecto (AC6). El nombre con el que se archiva y se persiste sigue siendo el `originalname`.
 */
async function expandir(archivos: ArchivoSubido[], faseDefecto: FaseRecibo, rutasCrudas?: readonly string[]): Promise<{ archivos: Expandido[]; carpetasSinFase: string[] }> {
  // Cardinalidad que no cuadra → como si no hubieran llegado rutas. Sin excepción y sin a medias.
  const rutas = rutasCrudas && rutasCrudas.length === archivos.length ? rutasCrudas : undefined;
  const sinFase = new Set<string>();
  const faseDe = (ruta: string): FaseRecibo => {
    const declarada = faseDeCarpeta(ruta);
    if (declarada) return declarada;
    const raiz = carpetaRaiz(ruta);
    if (raiz !== null) sinFase.add(raiz);
    return faseDefecto;
  };
  const salida: Expandido[] = [];
  for (const [i, archivo] of archivos.entries()) {
    const esZip = archivo.mimetype.includes('zip') || archivo.originalname.toLowerCase().endsWith('.zip');
    // El ZIP subido al API se sigue expandiendo aquí (AC7): sus entradas traen su propia ruta y
    // cualquier `rutas` que viniera para él se ignora.
    if (!esZip) { salida.push({ ...archivo, fase: faseDe(rutas?.[i] ?? '') }); continue; }
    const zip = await JSZip.loadAsync(archivo.buffer);
    for (const entrada of Object.values(zip.files)) {
      if (entrada.dir) continue;
      if (entrada.name.startsWith('__MACOSX/')) continue;
      const base = entrada.name.split('/').pop() || entrada.name;
      if (base.startsWith('.')) continue;
      const buffer = Buffer.from(await entrada.async('nodebuffer'));
      const lower = base.toLowerCase();
      const mimetype = lower.endsWith('.pdf') ? 'application/pdf' : /\.(jpg|jpeg)$/.test(lower) ? 'image/jpeg' : lower.endsWith('.png') ? 'image/png' : 'application/octet-stream';
      salida.push({ originalname: base, mimetype, buffer, size: buffer.length, fase: faseDe(entrada.name) });
    }
  }
  return { archivos: salida, carpetasSinFase: [...sinFase] };
}

// ─────────────────────────── Recibo de caja (HU #12591) ─────────────────────

/** Desplazamiento fijo de Bogotá (sin horario de verano): la fecha del recibo es un día civil colombiano. */
const OFFSET_BOGOTA = '-05:00';

/**
 * La fecha legal del pago: la que dice el recibo, anclada a medianoche de Bogotá, SOLO si el OCR la
 * leyó con confianza (`normalizarFecha` ya deja `yyyy-mm-dd`). Una fecha dudosa no se convierte en
 * fecha legal: se cae a la fecha de carga (AC4).
 */
function fechaDelRecibo(extraccion: ExtraccionImpuesto): Date | null {
  const fecha = extraccion[CampoImpuesto.FECHA_PAGO];
  if (!fecha || fecha.valor === null || !fecha.confiable) return null;
  const d = new Date(`${fecha.valor}T00:00:00${OFFSET_BOGOTA}`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** El `Candidato` (datos para archivar y conciliar) de un impuesto concreto, por id. Exportado para comprobantes (HU #12630). */
export async function candidatoPorImpuestoId(id: string): Promise<Candidato | null> {
  const [cand] = await fromCandidatos().where(eq(flitoImpuestos.id, id)).limit(1);
  return cand ?? null;
}

/**
 * Carga puntual del recibo de caja desde el detalle del impuesto (HU #12591). Orden de decisión —
 * cada paso corta y hasta el OCR inclusive NO se escribe nada, ni en storage ni en base—:
 *
 *   404 no_encontrado        → id inexistente o fuera de la frontera del actor (`buscarConAcceso`)
 *   409 sin_liquidacion      → `liquidado_en` vacío: el recibo de caja se carga sobre una liquidación
 *   409 estado_no_permitido  → el impuesto no está en gestión (`solicitado`)
 *   409 duplicado            → el archivo es idéntico a un recibo ya cargado (de este impuesto o de otro)
 *   503 (OcrNoDisponibleError) → el OCR no respondió; reintentable, nada archivado
 *   200 pagado               → valor leído con confianza: `conciliar` con la fecha del recibo (o la de carga)
 *   200 en_revision          → lectura dudosa: soporte guardado y fila en `flito_revisiones`; el impuesto no se toca
 *
 * El umbral es el del organismo del impuesto cuando quien carga es el gestor (si el reparto le da la
 * función algún día) y el de Operaciones para el resto: `abrirLote` + `umbralDelCandidato`, sin código nuevo.
 */
export async function cargarReciboCaja(impuestoId: string, archivo: ArchivoSubido, ctx: ImpuestoCtx): Promise<ResultadoReciboCaja> {
  await exigirCompaniaPropia([impuestoId], ctx); // HU #13426 (AC3)
  const imp = await buscarConAcceso(impuestoId, ctx);
  if (!imp) throw new ReciboCajaError(404, CodigoErrorReciboCaja.NO_ENCONTRADO, 'El impuesto no existe');
  exigirImpuestoVigente(imp); // Épica #14707 (I): un impuesto `descartado` no admite acciones de avance (409).
  if (imp.liquidadoEn === null) {
    throw new ReciboCajaError(409, CodigoErrorReciboCaja.SIN_LIQUIDACION, 'Este impuesto no tiene liquidación cargada; el recibo de caja se carga sobre una liquidación');
  }
  if (imp.estado !== EstadoImpuesto.SOLICITADO) {
    throw new ReciboCajaError(409, CodigoErrorReciboCaja.ESTADO_NO_PERMITIDO,
      `El recibo de caja solo se carga sobre un impuesto en gestión. Este está en "${ESTADO_IMPUESTO_LABEL[imp.estado as EstadoImpuesto] ?? imp.estado}".`);
  }
  const hash = createHash('sha256').update(archivo.buffer).digest('hex');
  if (await hashReciboYaCargado(hash)) {
    throw new ReciboCajaError(409, CodigoErrorReciboCaja.DUPLICADO, 'Ese recibo ya está registrado: el archivo es idéntico a uno cargado antes.');
  }
  const cand = await candidatoPorImpuestoId(impuestoId);
  if (!cand) throw new ReciboCajaError(404, CodigoErrorReciboCaja.NO_ENCONTRADO, 'El impuesto no existe');

  const lote = await abrirLote(ctx);
  // El OCR va ANTES de archivar y de abrir la transacción: si no responde, el 503 sale limpio.
  const extraido = await extraerReciboCaja(docDe(archivo, lote.porDefecto));
  const umbral = umbralDelCandidato(lote, cand.organismoCodigo);
  const extraccion = remarcarConfiable(extraido, umbral);
  const veredicto = evaluarReciboCaja(extraccion, umbral);

  const guardado = await archivar(cand, archivo);
  return db.transaction(async (tx): Promise<ResultadoReciboCaja> => {
    const soporteId = await insertarSoporte(tx, cand.impuestoId, archivo, TipoSoporte.RECIBO_CAJA_IMPUESTO, ctx, guardado, hash);
    if (veredicto.aprobada) {
      const pagadoEn = fechaDelRecibo(extraccion) ?? new Date();
      const r = await conciliar(tx, cand, extraccion, soporteId, ctx, pagadoEn);
      return { resultado: 'pagado', valorPagado: r.valorPagado, pagadoEn: pagadoEn.toISOString(), marcadoPorDiferencia: r.marcadoPorDiferencia, soporteId };
    }
    const revisionId = await aRevision(tx, soporteId, extraccion, veredicto, cand.impuestoId, cand.placa, ctx);
    return { resultado: 'en_revision', soporteId, revisionId };
  });
}

// ─────────────────────────── Carga por fase desde el impuesto (HU #13208) ───────────

/** Error de negocio de la carga por fase: lleva `codigo` porque la pantalla decide por él. */
export class CargaPorFaseError extends Error {
  constructor(public status: number, public codigo: CodigoErrorCargaPorFase, message: string) { super(message); }
}

/** La fase se ocupó (o el estado cambió) entre la comprobación y la escritura: carrera de dos cargas (R-1). */
class FaseOcupadaError extends Error {}

/** Copy de negocio de los resultados sin escritura: sin eco de la placa leída ni del nombre del archivo. */
export const DETALLE_CARGA_POR_FASE = {
  ARCHIVO_REPETIDO: 'Ese comprobante ya está registrado: el archivo es idéntico a uno cargado antes.',
  NUMERO_REPETIDO: 'Ese número de recibo ya está registrado en otro impuesto.',
  PLACA_DISTINTA: 'El comprobante es de otra placa: no corresponde a este impuesto. No se guardó nada.',
  SELLO_DUDOSO: 'El sello PAGADO no se leyó con confianza; el pago queda en revisión.',
} as const;
const detalleFaseOcupada = (fase: FaseRecibo): string => (fase === FaseRecibo.LIQUIDACION
  ? 'Este impuesto ya tiene su liquidación cargada; no se reemplaza.'
  : 'Este impuesto ya tiene su pago con marca cargado; no se reemplaza.');

/**
 * Veredicto del pago cargado por id (D-3 y P-1 del diseño, decidida por David el 2026-09-30): la placa
 * no es la llave (manda el id), así que la base es `evaluarReciboCaja` —solo el valor total con
 * confianza—, y ADEMÁS el sello PAGADO tiene que leerse con confianza (`leerSello === true`). Con el
 * sello dudoso el pago va a `en_revision`, no a `pagado`: sin placa que confirme el documento, un solo
 * campo confiable no basta. (La masiva, con la placa como segunda evidencia, sí respeta lo declarado.)
 */
export function evaluarPagoPorFase(extraccion: ExtraccionImpuesto, umbral: number): Veredicto {
  const base = evaluarReciboCaja(extraccion, umbral);
  if (!base.aprobada) return base;
  if (leerSello(extraccion) !== true) {
    return { aprobada: false, motivo: MotivoRevision.CONFIANZA_INSUFICIENTE, detalle: DETALLE_CARGA_POR_FASE.SELLO_DUDOSO };
  }
  return base;
}

/**
 * R-1: dentro de la transacción, con el impuesto bloqueado (`FOR UPDATE`), vuelve a mirar el estado y
 * si la fase sigue libre. Dos cargas simultáneas de la misma fase: la segunda espera al bloqueo, ve el
 * soporte de la primera y no escribe. (Lo ya archivado en storage queda huérfano, como en la masiva.)
 */
function recomprobarDentro(impuestoId: string, estado: EstadoImpuesto, tipo: TipoSoporte): Recomprobar {
  return async (tx) => {
    const [fila] = await tx.select({ estado: flitoImpuestos.estado }).from(flitoImpuestos)
      .where(eq(flitoImpuestos.id, impuestoId)).for('update');
    if (!fila || fila.estado !== estado || await faseYaCargada(tx, impuestoId, tipo)) throw new FaseOcupadaError();
  };
}

/**
 * Carga de un comprobante de liquidación o de pago desde el impuesto, eligiendo la fase (HU #13208).
 * Calco de `cargarReciboCaja`. Orden de decisión —cada paso corta y, hasta la escritura, solo se
 * escribe la auditoría de un rechazo—:
 *
 *   404 no_encontrado        → id inexistente o fuera de la frontera (`buscarConAcceso`) (AC6)
 *   409 estado_no_permitido  → ni `solicitado` ni `pagado` (AC8)
 *   duplicado                → archivo idéntico (hash del original), o la fase ya tiene comprobante en
 *                              este impuesto (ANTES del OCR: no gasta lectura) (AC4)
 *   503 (OcrNoDisponibleError) → el OCR no respondió; nada archivado
 *   placa_no_coincide        → placa leída CON confianza y distinta; dudosa o no leída, manda el id (AC5)
 *   valor_no_coincide        → PAGO con valor fuera de la tolerancia del liquidado; `valor_no_legible` si hay
 *                              liquidado y el valor del pago no se leyó con confianza (Bug #14908)
 *   fase_no_coincide        → el sello PAGADO contradice la fase (`vigilarFase`) (AC3)
 *   duplicado                → el número de recibo ya está en otro impuesto (AC4)
 *   complemento              → `pagado` sin esa fase: se adjunta (`adjuntarAPagado`) (AC8)
 *   liquidado | pagado | en_revision → `escribirPorFase` sobre el `solicitado` (AC1/AC2)
 *
 * Todo lo que se guarda pasa por `archivar` → misma compresión que la masiva (AC9).
 */
export async function cargarReciboPorFase(impuestoId: string, fase: FaseRecibo, archivo: ArchivoSubido, ctx: ImpuestoCtx): Promise<RespuestaCargaPorFase> {
  await exigirCompaniaPropia([impuestoId], ctx); // HU #13426 (AC3)
  const imp = await buscarConAcceso(impuestoId, ctx);
  if (!imp) throw new CargaPorFaseError(404, CodigoErrorCargaPorFase.NO_ENCONTRADO, 'El impuesto no existe');
  exigirImpuestoVigente(imp); // Épica #14707 (I): un impuesto `descartado` no admite acciones de avance (409).
  const estado = imp.estado as EstadoImpuesto;
  if (estado !== EstadoImpuesto.SOLICITADO && estado !== EstadoImpuesto.PAGADO) {
    throw new CargaPorFaseError(409, CodigoErrorCargaPorFase.ESTADO_NO_PERMITIDO,
      `El comprobante solo se carga sobre un impuesto en gestión o pagado. Este está en "${ESTADO_IMPUESTO_LABEL[estado] ?? imp.estado}".`);
  }
  const hash = createHash('sha256').update(archivo.buffer).digest('hex');
  if (await hashReciboYaCargado(hash)) return { resultado: 'duplicado', detalle: DETALLE_CARGA_POR_FASE.ARCHIVO_REPETIDO };
  const tipo = TIPO_POR_FASE[fase];
  if (await faseYaCargada(db, impuestoId, tipo)) return { resultado: 'duplicado', detalle: detalleFaseOcupada(fase) };
  const cand = await candidatoPorImpuestoId(impuestoId);
  if (!cand) throw new CargaPorFaseError(404, CodigoErrorCargaPorFase.NO_ENCONTRADO, 'El impuesto no existe');

  const validado = await validarComprobantePorId(cand, fase, archivo, ctx);
  if (validado.rechazo) return validado.rechazo;
  const { extraccion, umbral } = validado;

  const recomprobar = recomprobarDentro(cand.impuestoId, estado, tipo);
  try {
    if (estado === EstadoImpuesto.PAGADO) {
      const adjunto = await adjuntarAPagado(cand, archivo, fase, hash, ctx, recomprobar);
      if (!adjunto) return { resultado: 'duplicado', detalle: detalleFaseOcupada(fase) };
      return { resultado: 'complemento', soporteId: adjunto.soporteId };
    }
    const veredicto = fase === FaseRecibo.PAGO ? evaluarPagoPorFase(extraccion, umbral) : null;
    const e = await escribirPorFase(cand, archivo, fase, extraccion, veredicto, cand.placa, hash, ctx, recomprobar);
    if (e.tipo === 'liquidado') return { resultado: 'liquidado', soporteId: e.soporteId, valorLiquidado: e.valorLiquidado ?? null };
    if (e.tipo === 'pagado') return { resultado: 'pagado', soporteId: e.soporteId, valorPagado: e.valorPagado, marcadoPorDiferencia: e.marcadoPorDiferencia };
    return { resultado: 'en_revision', soporteId: e.soporteId, revisionId: e.revisionId };
  } catch (err) {
    if (err instanceof FaseOcupadaError) return { resultado: 'duplicado', detalle: detalleFaseOcupada(fase) };
    throw err;
  }
}

/** Un rechazo sin escritura (salvo la auditoría): la misma forma en la carga por fase y en el reemplazo. */
export type RechazoComprobante = Extract<RespuestaCargaPorFase, { detalle: string }>;

/**
 * Las validaciones de un comprobante cargado por id, DESPUÉS del hash y ANTES de archivar: OCR (503 si
 * no responde), placa leída con confianza y distinta (AC5), sello que contradice la fase (AC3), valor del
 * PAGO que no cuadra con la liquidación (Bug #14908, `flito-impuestos.valor-comparacion.ts`) y
 * número de recibo ya en otro impuesto (AC4). La comparten la carga por fase (HU #13208) y el
 * reemplazo del comprobante de pago (HU #13269): los rechazos son los mismos, con los mismos textos.
 */
export async function validarComprobantePorId(
  cand: Candidato, fase: FaseRecibo, archivo: ArchivoSubido, ctx: ImpuestoCtx,
): Promise<{ rechazo: RechazoComprobante } | { rechazo: null; extraccion: ExtraccionImpuesto; umbral: number }> {
  const lote = await abrirLote(ctx);
  // El OCR va ANTES de archivar y de abrir la transacción: si no responde, el 503 sale limpio.
  const extraido = await extraerReciboImpuesto(docDe(archivo, lote.porDefecto));
  const umbral = umbralDelCandidato(lote, cand.organismoCodigo);
  const extraccion = remarcarConfiable(extraido, umbral);

  const placa = extraccion[CampoImpuesto.PLACA];
  if (placa?.confiable && placa.valor && cand.placa && normalizarLlave(placa.valor) !== normalizarLlave(cand.placa)) {
    await auditEnTx(db, ctx, cand.impuestoId,
      `Comprobante rechazado por placa (fase ${fase}; leída ${placa.valor} con confianza ${placa.confianza}, umbral ${umbral}; el impuesto es de ${cand.placa}). Trámite ${cand.tramiteIdFlit}.`);
    return { rechazo: { resultado: 'placa_no_coincide', detalle: DETALLE_CARGA_POR_FASE.PLACA_DISTINTA } };
  }
  const rechazo = vigilarFase(fase, leerSello(extraccion));
  if (rechazo) {
    const lectura = extraccion[CampoImpuesto.SELLO_PAGADO];
    await auditEnTx(db, ctx, cand.impuestoId,
      `Comprobante rechazado por fase (declarada ${fase}; sello PAGADO leído ${lectura?.valor ?? '—'} con confianza ${lectura?.confianza ?? 0}, umbral ${umbral}). ${rechazo.detalle} Trámite ${cand.tramiteIdFlit}.`);
    return { rechazo: { resultado: 'fase_no_coincide', detalle: rechazo.detalle } };
  }
  // Bug #14908: el PAGO tiene que cuadrar con la liquidación (tolerancia de la compañía, sin el flag del organismo).
  const porValor = fase === FaseRecibo.PAGO ? rechazoPorValorDelPago(extraccion, cand.valorLiquidado, cand.tolerancia) : null;
  if (porValor) {
    await auditEnTx(db, ctx, cand.impuestoId,
      `Comprobante de pago rechazado por valor (${porValor.resultado}; pago ${porValor.valorPago ?? '— (no legible)'}, liquidado ${cand.valorLiquidado}, tolerancia ${cand.tolerancia}). Trámite ${cand.tramiteIdFlit}.`);
    return { rechazo: { resultado: porValor.resultado, detalle: porValor.detalle } };
  }
  if (await numeroReciboEnOtro(extraccion[CampoImpuesto.NUMERO_RECIBO]?.valor ?? null, cand.impuestoId)) {
    return { rechazo: { resultado: 'duplicado', detalle: DETALLE_CARGA_POR_FASE.NUMERO_REPETIDO } };
  }
  return { rechazo: null, extraccion, umbral };
}

// ─────────────────────────── Reintento de pendientes ─────────────────────────

