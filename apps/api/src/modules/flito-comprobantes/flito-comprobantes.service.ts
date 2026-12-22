// Comprobantes universales (Épica #12245, Feature #12605, ADR-0018) — HU #12611: consultas, detalle,
// y archivo. La carga en lotes vive en `flito-comprobantes.carga.ts` y la relectura en
// `flito-comprobantes.relectura.ts` (otros archivos por el techo de max-lines); comparten de aquí `columnasDeLectura` y
// `motivoPendienteDe`, que son la única traducción «lectura → fila» del módulo.
//
// F2 (#12606, HU #12629): la traducción recibe además el resultado del CRUCE (`flito-comprobantes.cruce.ts`)
// y deja `tramite_id`/`cruce` SUGERIDOS en el pendiente; el detalle trae `candidatos[]`; y el listado
// filtra por estado de asociación. Aplicar y descartar viven en `flito-comprobantes.aplicar.ts`.
// `extraccion` y `extraccion_destino` NUNCA salen en el listado ni en los candidatos (ADR-0008 §1.2):
// el detalle las traduce a `campos[]` con el nivel calculado aquí (`nivelDe`), para que el front no
// derive nada. Y ningún log lleva contenido leído (Habeas Data).

import { and, asc, desc, eq, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  CAMPOS_COMPROBANTE, CampoComprobante, CodigoErrorComprobante, ConceptoCosto, EstadoComprobante,
  MotivoPendienteComprobante, TipoDocumentoComprobante, type AsociacionComprobante, type CampoComprobanteDto,
  type CampoExtraido, type ComprobanteDetalleDto, type ComprobanteListaDto, type ErrorComprobanteDto,
  type ExtraccionComprobante, type FuentesPlacaDto, type ListaComprobantesDto, type NivelConfianza, type OrigenCargaComprobante,
  type ResolucionComprobanteDto,
} from '@operaciones/shared-types';
import { env } from '../../config/env.js';
import { db } from '../../db/client.js';
import { flitoBolsasUnicasMovimientos, flitoComprobantes, flitoSoportes, flitoTramites, users, vehicles } from '../../db/schema.js';
import { presignedGetEntityDocument } from '../../services/storage.js';
import { umbralPara } from '../flito-parametrizacion/flito-parametrizacion.service.js';
import type { LecturaSubDocumento } from './flito-comprobantes.ocr.js';
import { candidatosPorLlave, type ResultadoCruce } from './flito-comprobantes.cruce.js';
import { exigeDosFuentes, veredictoPlaca, type EvidenciaLectura } from './flito-comprobantes.evidencia.js';
import { CONDICION_ESPERA, EXPR_ESPERA, EXPR_REINTENTO_AUTOMATICO } from './flito-comprobantes.expr.js';
import { conOtroRecibo } from './flito-comprobantes.otro-recibo.js';
import { resolucionesDe } from './flito-comprobantes.resolucion.js';
import type { AlcanceResuelto } from '../../shared/middleware/frontera-enlace.js';
import { actorVisible, companiaDeAlcance } from '../../shared/alcance-filas.js';

/** Vida de la URL prefirmada del archivo (calco de flito-revisiones). */
export const ARCHIVO_URL_TTL_S = 300;

/** Los campos extra del cuerpo de error (`detalle`, `puedeAdjuntar`, `comprobanteAnteriorId`), según el código. */
export type ExtraError = Omit<ErrorComprobanteDto, 'error' | 'codigo'>;

export class ComprobanteError extends Error {
  constructor(public status: number, public codigo: CodigoErrorComprobante, message: string, public extra: ExtraError = {}) { super(message); }
  /** El cuerpo HTTP: `{ error, codigo }` y, si los hay, los extras del código. */
  cuerpo(): ErrorComprobanteDto { return { error: this.message, codigo: this.codigo, ...this.extra }; }
}

/** HU #12630: `role` porque los dueños (SoatCtx / ImpuestoCtx / DerechoCtx / RevisionCtx) lo exigen. */
export interface ComprobanteCtx { userId: number; username: string; role: string }

// ─────────────────────────── Nivel de confianza (R2) ─────────────────────────

/**
 * Nivel que la pantalla pinta para un campo. Los cortes son los de `CONFIANZA_NUMERICA` del OCR
 * (0.95 / 0.6 / 0.3) plegados a tres niveles: `alta` ⇔ `confiable` con el umbral vigente; `media`
 * desde 0.6; `baja` mientras haya algo; `null` cuando la confianza es 0 (el OCR no leyó el campo —
 * un «baja» ahí diría que leyó algo, y no leyó nada).
 */
export function nivelDe(confianza: number, umbral: number): NivelConfianza {
  if (confianza >= umbral) return 'alta';
  if (confianza >= 0.6) return 'media';
  if (confianza > 0) return 'baja';
  return null;
}

// ─────────────────────────── Lectura → fila ──────────────────────────────────

const campoDe = (e: ExtraccionComprobante, c: CampoComprobante): CampoExtraido | undefined => e[c];
const valorConfiable = (e: ExtraccionComprobante, c: CampoComprobante): string | null => {
  const campo = campoDe(e, c);
  return campo?.confiable && campo.valor ? campo.valor : null;
};
const valorLeido = (e: ExtraccionComprobante, c: CampoComprobante): string | null => campoDe(e, c)?.valor ?? null;
const cotar = (v: string | null, largo: number): string | null => (v ? v.slice(0, largo) : null);

const TIPOS: readonly string[] = Object.values(TipoDocumentoComprobante);
const CONCEPTOS: readonly string[] = Object.values(ConceptoCosto);

/**
 * Por qué queda pendiente, en ESTE orden de precedencia (HU #12611 AC5, extendida por la HU #12629
 * AC4): sin lectura → sin tipo → sin concepto → sin llave → la llave no cruza → cruce ambiguo → el
 * destino no admite → pago sin valor confiable → leído. Cada escalón supone el anterior resuelto: un
 * comprobante sin tipo tampoco tiene concepto, y decirle «concepto desconocido» sería señalar el
 * síntoma y no la causa.
 *
 * `null` de lectura = OCR caído. El tipo y el concepto cuentan solo si son CONFIABLES (son los que se
 * persisten en columna); las llaves cuentan con cualquier confianza (se persisten como leídas y la
 * persona las ve en el detalle con su nivel). `cruce` es el resultado de `cruzarLectura`; sin él
 * (F1, o un llamador que no cruza) los tres escalones del cruce no existen.
 */
export function motivoPendienteDe(lectura: ExtraccionComprobante | null, cruce: ResultadoCruce | null = null): MotivoPendienteComprobante {
  if (lectura === null) return MotivoPendienteComprobante.OCR_NO_DISPONIBLE;
  if (!valorConfiable(lectura, CampoComprobante.TIPO_DOCUMENTO)) return MotivoPendienteComprobante.TIPO_NO_IDENTIFICADO;
  if (!valorConfiable(lectura, CampoComprobante.CONCEPTO)) return MotivoPendienteComprobante.CONCEPTO_DESCONOCIDO;
  const hayLlave = [CampoComprobante.PLACA, CampoComprobante.VIN, CampoComprobante.ID_FLIT].some((c) => valorLeido(lectura, c));
  if (!hayLlave) return MotivoPendienteComprobante.SIN_LLAVE_DE_CRUCE;
  if (cruce?.motivo) return cruce.motivo;
  const esPago = valorConfiable(lectura, CampoComprobante.ES_COMPROBANTE_PAGO) === 'true';
  if (esPago && !valorConfiable(lectura, CampoComprobante.VALOR_TOTAL)) return MotivoPendienteComprobante.CONFIANZA_INSUFICIENTE;
  return MotivoPendienteComprobante.LEIDO;
}

/** Lo que `numeric(14,2)` acepta: el normalizador de pesos ya deja un entero, pero se comprueba igual. */
const esNumero = (v: string | null): v is string => v !== null && /^\d{1,12}(\.\d{1,2})?$/.test(v);
const esFechaIso = (v: string | null): v is string => v !== null && /^\d{4}-\d{2}-\d{2}$/.test(v);

/**
 * Las columnas de `flito_comprobantes` que salen de una lectura (o de su ausencia). Las planas
 * (`placa_leida`, `valor`, …) llevan lo LEÍDO con cualquier confianza —la persona las verá con su
 * nivel—; `tipo_documento`, `es_pago` y `concepto` solo si el campo es confiable, porque son las que
 * F2 usa para decidir y una adivinanza ahí se convertiría en un cruce equivocado. Con OCR caído,
 * `extraccion = {}` (nunca NULL: la columna es NOT NULL y «vacío» es la verdad).
 *
 * Con `cruce` (HU #12629 AC4), `tramite_id` y `cruce` quedan SUGERIDOS solo cuando el cruce es único
 * o desempatado; en `cruce_ambiguo` los dos van NULL (no se adivina el primero de la lista).
 *
 * La `evidencia` no sale de aquí: también la usa `aplicar`, que no la tiene y la borraría; la escriben la carga y la relectura.
 */
export function columnasDeLectura(lectura: Omit<LecturaSubDocumento, 'evidencia' | 'claudeFallo'> | null, cruce: ResultadoCruce | null = null) {
  const e = lectura?.extraccion ?? null;
  const motivoPendiente = motivoPendienteDe(e, cruce);
  if (!e) {
    return {
      extraccion: {} as ExtraccionComprobante, extraccionDestino: null, motivoPendiente,
      tipoDocumento: null, esPago: null, concepto: null, tramiteId: null, cruce: null,
      placaLeida: null, vinLeido: null, idFlitLeido: null, valor: null, fechaDocumento: null, numeroDocumento: null, emisor: null,
    };
  }
  const tipo = valorConfiable(e, CampoComprobante.TIPO_DOCUMENTO);
  const concepto = valorConfiable(e, CampoComprobante.CONCEPTO);
  const esPago = valorConfiable(e, CampoComprobante.ES_COMPROBANTE_PAGO);
  const valor = valorLeido(e, CampoComprobante.VALOR_TOTAL);
  const fecha = valorLeido(e, CampoComprobante.FECHA_PAGO);
  return {
    extraccion: e,
    extraccionDestino: lectura?.extraccionDestino ?? null,
    motivoPendiente,
    tipoDocumento: tipo && TIPOS.includes(tipo) ? tipo : null,
    esPago: esPago === 'true' ? true : esPago === 'false' ? false : null,
    concepto: concepto && CONCEPTOS.includes(concepto) ? concepto : null,
    tramiteId: cruce?.tramiteId ?? null,
    cruce: cruce?.tramiteId ? cruce.cruce : null,
    placaLeida: cotar(valorLeido(e, CampoComprobante.PLACA), 10),
    vinLeido: cotar(valorLeido(e, CampoComprobante.VIN), 30),
    idFlitLeido: cotar(valorLeido(e, CampoComprobante.ID_FLIT), 60),
    valor: esNumero(valor) ? valor : null,
    fechaDocumento: esFechaIso(fecha) ? fecha : null,
    numeroDocumento: cotar(valorLeido(e, CampoComprobante.NUMERO_DOCUMENTO), 60),
    emisor: cotar(valorLeido(e, CampoComprobante.EMISOR), 150),
  };
}

// ─────────────────────────── Listado ─────────────────────────────────────────

export interface FiltrosListado {
  estado?: EstadoComprobante;
  concepto?: ConceptoCosto;
  motivo?: MotivoPendienteComprobante;
  loteId?: string;
  tramiteId?: string;
  /** HU #12629 AC8: estado de asociación, un vocabulario de pantalla que se traduce a columnas. */
  asociacion?: AsociacionComprobante;
  /** Bug #15068: id FLIT del trámite, ya normalizado (mayúsculas, sin espacios): exacto o prefijo. */
  idFlit?: string;
  /** Bug #15068: placa del trámite, ya normalizada (mayúsculas, solo A-Z0-9): exacta o prefijo ≥ 3. */
  placa?: string;
  /** Bug #15068: aplicados con pago y valor > 0 sin movimiento de bolsa vivo. */
  sinDescuentoBolsa?: boolean;
  /** Épica #15147: 'correo' = ingesta de Outlook; 'manual' = carga manual (incluye `origen_carga` NULL, las filas históricas). */
  origenCarga?: OrigenCargaComprobante;
  page: number;
  pageSize: number;
}

/**
 * La traducción del filtro `asociacion` (AC8). Cada literal se liga UNA vez como parámetro: Drizzle no
 * deduplica literales (Bug #12058), así que `estado = 'aplicado'` no se repite dentro de una misma rama.
 */
export function condicionAsociacion(a: AsociacionComprobante): SQL {
  switch (a) {
    case 'pendiente': return eq(flitoComprobantes.estado, EstadoComprobante.PENDIENTE);
    case 'aplicado_automatico':
      return and(eq(flitoComprobantes.estado, EstadoComprobante.APLICADO), eq(flitoComprobantes.esPago, true), eq(flitoComprobantes.aplicadoAutomaticamente, true))!;
    case 'aplicado_manual':
      return and(eq(flitoComprobantes.estado, EstadoComprobante.APLICADO), eq(flitoComprobantes.esPago, true), eq(flitoComprobantes.aplicadoAutomaticamente, false))!;
    case 'adjuntado': return and(eq(flitoComprobantes.estado, EstadoComprobante.APLICADO), eq(flitoComprobantes.esPago, false))!;
    case 'rechazado_pago':
      return and(eq(flitoComprobantes.estado, EstadoComprobante.PENDIENTE), eq(flitoComprobantes.motivoPendiente, MotivoPendienteComprobante.DESTINO_NO_ADMITE))!;
    case 'descartado': return eq(flitoComprobantes.estado, EstadoComprobante.DESCARTADO);
    default: { const nunca: never = a; throw new Error(`Asociación desconocida: ${String(nunca)}`); }
  }
}

const aplicadoPor = alias(users, 'aplicado_por');
const descartadoPor = alias(users, 'descartado_por');
/** F3 (HU #12654): quién aceptó la diferencia; solo lo pide el detalle. */
const diferenciaAceptadaPor = alias(users, 'diferencia_aceptada_por');

/**
 * El WHERE del listado, exportado para que el test lo renderice (el mock ignora `where`). Los
 * literales de `estado` y `concepto` vienen de un enum de Zod (catálogo cerrado) y van UNA vez cada
 * uno como parámetro: nada aquí repite un literal (Bug #12058).
 */
export function condicionesListado(f: FiltrosListado): SQL | undefined {
  const c: SQL[] = [];
  if (f.estado) c.push(eq(flitoComprobantes.estado, f.estado));
  if (f.concepto) c.push(eq(flitoComprobantes.concepto, f.concepto));
  if (f.motivo) c.push(eq(flitoComprobantes.motivoPendiente, f.motivo));
  if (f.loteId) c.push(eq(flitoComprobantes.loteId, f.loteId));
  if (f.tramiteId) c.push(eq(flitoComprobantes.tramiteId, f.tramiteId));
  if (f.asociacion) c.push(condicionAsociacion(f.asociacion));
  if (f.idFlit) c.push(sql`upper(replace(${flitoTramites.idFlit}, ' ', '')) like ${`${escaparLike(f.idFlit)}%`}`);
  if (f.placa) c.push(sql`upper(regexp_replace(${vehicles.plate}, '[^A-Za-z0-9]', '', 'g')) like ${`${escaparLike(f.placa)}%`}`);
  if (f.sinDescuentoBolsa) c.push(condicionSinDescuentoBolsa());
  if (f.origenCarga) c.push(condicionOrigenCarga(f.origenCarga));
  return c.length ? and(...c) : undefined;
}

/** Épica #15147: 'manual' incluye las filas históricas con `origen_carga` NULL; 'correo' solo las de la ingesta. */
export function condicionOrigenCarga(o: OrigenCargaComprobante): SQL {
  return o === 'correo'
    ? eq(flitoComprobantes.origenCarga, o)
    : sql`(${flitoComprobantes.origenCarga} is null or ${flitoComprobantes.origenCarga} = ${o})`;
}

const escaparLike = (v: string): string => v.replace(/[\\%_]/g, (m) => `\\${m}`);

/**
 * Bug #15068: «aplicados sin descuento en bolsa». Pago aplicado con trámite y valor > 0 sin NINGUNA salida viva
 * (`salida:%` de compañía o `consumo:%` de tránsito; las reversadas llevan `rev:`) ni del propio comprobante ni
 * del trámite × concepto (cubre la llave por ítem, `salida:soat:<id>`, y los cobros del módulo dueño).
 */
export function condicionSinDescuentoBolsa(): SQL {
  const M = flitoBolsasUnicasMovimientos;
  return and(
    eq(flitoComprobantes.estado, EstadoComprobante.APLICADO),
    eq(flitoComprobantes.esPago, true),
    sql`${flitoComprobantes.tramiteId} is not null`,
    sql`coalesce(${flitoComprobantes.valor}, 0) > 0`,
    sql`not exists (select 1 from ${M} where ${M.tipo} = 'salida'
      and (${M.llaveIdempotencia} like 'salida:%' or ${M.llaveIdempotencia} like 'consumo:%')
      and (${M.comprobanteId} = ${flitoComprobantes.id}
        or (${M.tramiteId} = ${flitoComprobantes.tramiteId} and ${M.concepto} = ${flitoComprobantes.concepto})))`,
  )!;
}

/** Normaliza el texto de un filtro (mayúsculas, solo A-Z0-9): lo que la columna se normaliza en SQL. */
export const normalizarLlave = (v: string): string => v.toUpperCase().replace(/[^A-Z0-9]/g, '');

/**
 * Bug #15068: el concepto que indica el DOCUMENTO. Primero el `tipoDocumento` (hecho duro); si no concluye
 * (cuenta de cobro, factura de servicio, transferencia, otro pago), el concepto que leyó el OCR con confianza.
 */
const CONCEPTO_DE_TIPO: Partial<Record<string, ConceptoCosto>> = {
  [TipoDocumentoComprobante.FACTURA_SOAT]: ConceptoCosto.SOAT,
  [TipoDocumentoComprobante.RECIBO_IMPUESTO]: ConceptoCosto.IMPUESTO,
  [TipoDocumentoComprobante.RECIBO_CAJA_IMPUESTO]: ConceptoCosto.IMPUESTO,
  [TipoDocumentoComprobante.RECIBO_DERECHO]: ConceptoCosto.DERECHO,
};
export function sugerenciaDe(r: { estado: string | null; esPago: boolean | null; concepto: string | null; tipoDocumento: string | null; ocrConcepto?: string | null }): ConceptoCosto | null {
  if (r.estado === EstadoComprobante.DESCARTADO || r.esPago === false) return null;
  const porTipo = r.tipoDocumento ? CONCEPTO_DE_TIPO[r.tipoDocumento] : undefined;
  const leido = r.ocrConcepto && CONCEPTOS.includes(r.ocrConcepto) ? (r.ocrConcepto as ConceptoCosto) : null;
  const candidato = porTipo ?? leido;
  return candidato && candidato !== r.concepto ? candidato : null;
}

/**
 * HU #13426 (AC2): con enlace `compania`, solo los comprobantes ASOCIADOS a un trámite de su compañía
 * (la misma asociación `tramite_id` → `flito_tramites.compania_id` del cruce). Uno sin dueño todavía
 * queda invisible para la compañía. `undefined` = sin acotar; enlace sin compañía → cero filas.
 */
export function condicionAlcanceComprobantes(a: AlcanceResuelto): SQL | undefined {
  const c = companiaDeAlcance(a);
  if (c === undefined) return undefined;
  if (c === null) return sql`false`;
  return sql`${flitoComprobantes.tramiteId} in (select ${flitoTramites.id} from ${flitoTramites} where ${flitoTramites.companiaId} = ${c})`;
}

/** created_at DESC, luego nombre de archivo, luego la primera página (los de un consolidado, en orden). */
export function ordenListado(): SQL[] {
  return [
    desc(flitoComprobantes.createdAt),
    asc(flitoSoportes.nombreArchivo),
    sql`(${flitoComprobantes.paginas}->>0)::int ASC NULLS FIRST`,
  ];
}

/** La proyección del listado: SIN `extraccion` ni `extraccion_destino` (mutante (7) del diseño). */
export const PROYECCION_LISTA = {
  id: flitoComprobantes.id,
  loteId: flitoComprobantes.loteId,
  estado: flitoComprobantes.estado,
  motivoPendiente: flitoComprobantes.motivoPendiente,
  detallePendiente: flitoComprobantes.detallePendiente,
  tipoDocumento: flitoComprobantes.tipoDocumento,
  esPago: flitoComprobantes.esPago,
  concepto: flitoComprobantes.concepto,
  tramiteId: flitoComprobantes.tramiteId,
  tramiteIdFlit: flitoTramites.idFlit,
  tramitePlaca: vehicles.plate,
  cruce: flitoComprobantes.cruce,
  placaLeida: flitoComprobantes.placaLeida,
  vinLeido: flitoComprobantes.vinLeido,
  idFlitLeido: flitoComprobantes.idFlitLeido,
  valor: flitoComprobantes.valor,
  fechaDocumento: flitoComprobantes.fechaDocumento,
  numeroDocumento: flitoComprobantes.numeroDocumento,
  emisor: flitoComprobantes.emisor,
  marcadoPorDiferencia: flitoComprobantes.marcadoPorDiferencia,
  diferenciaTarifa: flitoComprobantes.diferenciaTarifa,
  diferenciaAceptadaEn: flitoComprobantes.diferenciaAceptadaEn,
  paginas: flitoComprobantes.paginas,
  archivoNombre: flitoSoportes.nombreArchivo,
  archivoContentType: flitoSoportes.contentType,
  createdAt: flitoComprobantes.createdAt,
  aplicadoEn: flitoComprobantes.aplicadoEn,
  aplicadoAutomaticamente: flitoComprobantes.aplicadoAutomaticamente,
  descartadoEn: flitoComprobantes.descartadoEn,
  subidoPorNombre: flitoComprobantes.subidoPorNombre,
  aplicadoPorNombre: aplicadoPor.username,
  descartadoPorNombre: descartadoPor.username,
  origenCarga: flitoComprobantes.origenCarga,
  correoRemitente: flitoComprobantes.correoRemitente,
  correoAsunto: flitoComprobantes.correoAsunto,
} as const;

type FilaLista = { [K in keyof typeof PROYECCION_LISTA]: (typeof PROYECCION_LISTA)[K]['_']['data'] | null };

const iso = (d: Date | string | null | undefined): string | null => (d ? new Date(d).toISOString() : null);
const num = (v: string | number | null | undefined): number | null => (v === null || v === undefined ? null : Number(v));

/** Lo que `consultaLista` calcula además de las columnas. */
type FilaCalculada = FilaLista & { ocrConcepto: string | null; reintentoAutomatico: boolean; esperaTramite: boolean };

/** Lo mismo que mira el cron: apagado, prometer un reintento sería falso. */
const reintentoEncendido = (): boolean => env.COMPROBANTES_REINTENTO_CRON_ENABLED && env.COMPROBANTES_AUTO_APLICAR !== '0';

const seReintenta = (r: FilaCalculada, repetido: boolean): boolean => reintentoEncendido() && r.reintentoAutomatico === true && !repetido;

/**
 * `alcance` decide la proyección (HU #13426, Habeas Data): la compañía no recibe quién de FLIT subió,
 * aplicó o descartó (`actorVisible`). `subidoPorNombre` es `string` en el contrato: va `''`, su vacío.
 */
function aListaDto(r: FilaCalculada, alcance: AlcanceResuelto, repetido: boolean, resolucion: ResolucionComprobanteDto | null): ComprobanteListaDto {
  const sinEnlace = alcance.enlace === 'ninguno';
  const actor = <T>(v: T): T | null => actorVisible(alcance, v);
  const esCorreo = r.origenCarga === 'correo';
  return {
    id: r.id!,
    loteId: r.loteId!,
    estado: r.estado as EstadoComprobante,
    motivoPendiente: (r.motivoPendiente as MotivoPendienteComprobante | null) ?? null,
    detallePendiente: r.detallePendiente ?? null,
    tipoDocumento: (r.tipoDocumento as TipoDocumentoComprobante | null) ?? null,
    esPago: r.esPago ?? null,
    concepto: (r.concepto as ConceptoCosto | null) ?? null,
    sugerenciaConcepto: sugerenciaDe(r),
    tramite: r.tramiteId && r.tramiteIdFlit ? { id: r.tramiteId, idFlit: r.tramiteIdFlit, placa: r.tramitePlaca ?? null } : null,
    cruce: (r.cruce as ComprobanteListaDto['cruce']) ?? null,
    placaLeida: r.placaLeida ?? null,
    vinLeido: r.vinLeido ?? null,
    idFlitLeido: r.idFlitLeido ?? null,
    valor: num(r.valor),
    fechaDocumento: r.fechaDocumento ?? null,
    numeroDocumento: r.numeroDocumento ?? null,
    emisor: r.emisor ?? null,
    marcadoPorDiferencia: r.marcadoPorDiferencia ?? false,
    diferenciaTarifa: num(r.diferenciaTarifa),
    diferenciaAceptada: r.diferenciaAceptadaEn !== null && r.diferenciaAceptadaEn !== undefined,
    paginas: r.paginas ?? null,
    archivo: { nombre: r.archivoNombre ?? '', contentType: r.archivoContentType ?? '' },
    createdAt: iso(r.createdAt)!,
    aplicadoEn: iso(r.aplicadoEn),
    aplicadoAutomaticamente: r.aplicadoAutomaticamente ?? false,
    descartadoEn: iso(r.descartadoEn),
    subidoPorNombre: actor(r.subidoPorNombre) ?? '',
    aplicadoPorNombre: actor(r.aplicadoPorNombre) ?? null,
    descartadoPorNombre: actor(r.descartadoPorNombre) ?? null,
    // Épica #15147: remitente y asunto (PII) solo con origen 'correo' (el CHECK 0378 ya lo garantiza; aquí se refuerza).
    origenCarga: esCorreo ? 'correo' : 'manual',
    correoRemitente: esCorreo ? r.correoRemitente ?? null : null,
    correoAsunto: esCorreo ? r.correoAsunto ?? null : null,
    // A quien tiene enlace no se le dice ninguno de los dos: el otro recibo puede no ser de su compañía, y el primero lo delataría.
    reintentoAutomatico: sinEnlace && seReintenta(r, repetido),
    otroReciboIgual: sinEnlace && repetido,
    resolucion,
  };
}

function consultaLista() {
  // `ocrConcepto`: solo el concepto leído y confiable (no la extracción entera, que nunca sale en el listado).
  const ocrConcepto = sql<string | null>`case when ${flitoComprobantes.extraccion}->'concepto'->>'confiable' = 'true' then ${flitoComprobantes.extraccion}->'concepto'->>'valor' end`.as('ocr_concepto');
  const reintentoAutomatico = sql<boolean>`${EXPR_REINTENTO_AUTOMATICO}`.as('reintento_automatico');
  const esperaTramite = sql<boolean>`${EXPR_ESPERA}`.as('espera_tramite');
  return db.select({ ...PROYECCION_LISTA, ocrConcepto, reintentoAutomatico, esperaTramite }).from(flitoComprobantes)
    .innerJoin(flitoSoportes, eq(flitoSoportes.id, flitoComprobantes.soporteId))
    .leftJoin(flitoTramites, eq(flitoTramites.id, flitoComprobantes.tramiteId))
    .leftJoin(vehicles, eq(vehicles.id, flitoTramites.vehiculoId))
    .leftJoin(aplicadoPor, eq(aplicadoPor.id, flitoComprobantes.aplicadoPorId))
    .leftJoin(descartadoPor, eq(descartadoPor.id, flitoComprobantes.descartadoPorId));
}

const pendientesDe = (filas: FilaCalculada[]): FilaCalculada[] => filas.filter((r) => r.estado === EstadoComprobante.PENDIENTE);

/**
 * Las filas de `consultaLista` como DTO. `conResolucion` (Bug #15217): solo para quien puede aplicar y no tiene enlace; a
 * los demás no se les calcula, ni cuesta una consulta.
 */
async function aDtos(filas: FilaCalculada[], alcance: AlcanceResuelto, repetidos: ReadonlySet<string>, conResolucion: boolean): Promise<ComprobanteListaDto[]> {
  const resoluciones = await resolucionesDe(!conResolucion ? [] : pendientesDe(filas).map((r) => ({
    id: r.id!, estado: r.estado, tipoDocumento: r.tipoDocumento, concepto: r.concepto as ConceptoCosto | null, esPago: r.esPago,
    placaLeida: r.placaLeida, vinLeido: r.vinLeido, idFlitLeido: r.idFlitLeido, detallePendiente: r.detallePendiente, createdAt: r.createdAt!,
    otroRecibo: repetidos.has(r.id!), seReintenta: seReintenta(r, repetidos.has(r.id!)), esperaTramite: r.esperaTramite === true,
  })));
  return filas.map((r) => aListaDto(r, alcance, repetidos.has(r.id!), resoluciones.get(r.id!) ?? null));
}

/** Los que esperan a su trámite en TODO el filtro (las tablas unidas son las que miran los filtros por ID FLIT y placa). */
async function idsEnEspera(where: SQL | undefined): Promise<string[]> {
  const filas = await db.select({ id: flitoComprobantes.id }).from(flitoComprobantes)
    .leftJoin(flitoTramites, eq(flitoTramites.id, flitoComprobantes.tramiteId)).leftJoin(vehicles, eq(vehicles.id, flitoTramites.vehiculoId))
    .where(and(where, CONDICION_ESPERA));
  return filas.map((r) => r.id);
}

/**
 * `puedeAplicar`: el usuario tiene `comprobantes.comprobante.aplicar`. El resumen cuenta TODO el filtro, no la página, y sale
 * de la misma condición que `resolucion.espera`.
 */
export async function listar(f: FiltrosListado, alcance: AlcanceResuelto = { enlace: 'ninguno' }, puedeAplicar = false): Promise<ListaComprobantesDto> {
  const conResolucion = puedeAplicar && alcance.enlace === 'ninguno';
  const conResumen = conResolucion && (f.estado === EstadoComprobante.PENDIENTE || f.asociacion === 'pendiente');
  const where = and(condicionesListado(f), condicionAlcanceComprobantes(alcance)); // página, COUNT y resumen
  const [conteo] = await db.select({ total: sql<number>`count(*)::int` }).from(flitoComprobantes)
    .leftJoin(flitoTramites, eq(flitoTramites.id, flitoComprobantes.tramiteId)).leftJoin(vehicles, eq(vehicles.id, flitoTramites.vehiculoId))
    .where(where);
  const filas = await consultaLista().where(where).orderBy(...ordenListado())
    .limit(f.pageSize).offset((f.page - 1) * f.pageSize) as FilaCalculada[];
  const esperan = conResumen && reintentoEncendido() ? await idsEnEspera(where) : [];
  const repetidos = await conOtroRecibo([...new Set([...pendientesDe(filas).map((r) => r.id!), ...esperan])]);
  const total = conteo?.total ?? 0;
  const enEspera = esperan.filter((id) => !repetidos.has(id)).length;
  return {
    items: await aDtos(filas, alcance, repetidos, conResolucion), total, page: f.page, pageSize: f.pageSize,
    resumen: conResumen ? { ayuda: Math.max(0, total - enEspera), esperan: enEspera } : null,
  };
}

// ─────────────────────────── Detalle ─────────────────────────────────────────

const campoVacio: CampoExtraido = { valor: null, confianza: 0, confiable: false };

/**
 * `campos[]` del detalle: los diez universales SIEMPRE (aunque el OCR no los haya leído: ahí van con
 * confianza 0 y nivel `null`) y, si hubo extracción especializada, los suyos con el prefijo
 * `destino.` para que `valorTotal` del SOAT no pise a `valorTotal` universal.
 */
export function camposDe(extraccion: ExtraccionComprobante, extraccionDestino: Record<string, CampoExtraido> | null, umbral: number): CampoComprobanteDto[] {
  const aDto = (campo: string, c: CampoExtraido): CampoComprobanteDto => ({
    campo, valor: c.valor ?? null, confianza: c.confianza ?? 0, confiable: c.confiable ?? false,
    nivel: nivelDe(c.confianza ?? 0, umbral), confirmadoPor: c.confirmadoPor ?? null,
  });
  const universales = CAMPOS_COMPROBANTE.map((c) => aDto(c, extraccion[c] ?? campoVacio));
  const destino = extraccionDestino ? Object.entries(extraccionDestino).map(([k, c]) => aDto(`destino.${k}`, c ?? campoVacio)) : [];
  return [...universales, ...destino];
}

/** Bug #15217: qué dijo cada fuente de la placa; solo donde se exige y si la lectura dejó evidencia. */
function fuentesDePlaca(evidencia: EvidenciaLectura | null, base: ComprobanteListaDto): FuentesPlacaDto | null {
  if (!evidencia || !exigeDosFuentes(base.concepto)) return null;
  return { ...evidencia.placas, resultado: veredictoPlaca(evidencia, base.tramite ? base.tramite.placa : undefined) };
}

export async function detalle(id: string, alcance: AlcanceResuelto = { enlace: 'ninguno' }, puedeAplicar = false): Promise<ComprobanteDetalleDto> {
  // HU #13426 (AC2): el alcance va EN EL WHERE: lo ajeno responde igual que lo inexistente (404).
  const filas = await consultaLista().where(and(eq(flitoComprobantes.id, id), condicionAlcanceComprobantes(alcance))).limit(1) as FilaCalculada[];
  const repetidos = await conOtroRecibo(pendientesDe(filas).map((r) => r.id!));
  const [base] = await aDtos(filas, alcance, repetidos, puedeAplicar && alcance.enlace === 'ninguno');
  if (!base) throw new ComprobanteError(404, CodigoErrorComprobante.NO_ENCONTRADO, 'El comprobante no existe');
  // Lo que SOLO el detalle expone: la lectura cruda y, para la ficha (HU #12634 AC6), los motivos y el
  // soporte hijo aplicado; y la constancia de la diferencia aceptada (F3, HU #12654: quién, cuándo y
  // por qué; `diferenciaAceptada` ya viene de la lista por `diferencia_aceptada_en`). Fuera de
  // `PROYECCION_LISTA` a propósito: la cola no los trae.
  const [lectura] = await db.select({
    extraccion: flitoComprobantes.extraccion, extraccionDestino: flitoComprobantes.extraccionDestino, evidencia: flitoComprobantes.evidencia,
    aplicadoMotivo: flitoComprobantes.aplicadoMotivo, descartadoMotivo: flitoComprobantes.descartadoMotivo,
    soporteAplicadoId: flitoComprobantes.soporteAplicadoId,
    diferenciaAceptadaEn: flitoComprobantes.diferenciaAceptadaEn, diferenciaAceptadaMotivo: flitoComprobantes.diferenciaAceptadaMotivo,
    diferenciaAceptadaPorNombre: diferenciaAceptadaPor.username,
  }).from(flitoComprobantes)
    .leftJoin(diferenciaAceptadaPor, eq(diferenciaAceptadaPor.id, flitoComprobantes.diferenciaAceptadaPorId))
    .where(eq(flitoComprobantes.id, id)).limit(1);
  // Candidatos solo en pendientes (AC5): en aplicados y descartados ya no hay nada que elegir.
  // HU #13426: los candidatos se buscan entre TODOS los trámites (por placa/VIN): a quien tiene enlace no
  // se le ofrecen (aplicar es `soloSinEnlace`, P-2), así no hacen de oráculo de trámites ajenos.
  const candidatos = base.estado === EstadoComprobante.PENDIENTE && alcance.enlace === 'ninguno'
    ? (await candidatosPorLlave({ idFlit: base.idFlitLeido, vin: base.vinLeido, placa: base.placaLeida })).candidatos
    : [];
  return {
    ...base,
    campos: camposDe(lectura?.extraccion ?? {}, (lectura?.extraccionDestino as Record<string, CampoExtraido> | null) ?? null, umbralPara(null)),
    fuentesPlaca: fuentesDePlaca(lectura?.evidencia ?? null, base),
    candidatos,
    aplicadoMotivo: lectura?.aplicadoMotivo ?? null,
    descartadoMotivo: lectura?.descartadoMotivo ?? null,
    soporteAplicadoId: lectura?.soporteAplicadoId ?? null,
    diferenciaAceptadaEn: iso(lectura?.diferenciaAceptadaEn),
    diferenciaAceptadaMotivo: lectura?.diferenciaAceptadaMotivo ?? null,
    diferenciaAceptadaPorNombre: actorVisible(alcance, lectura?.diferenciaAceptadaPorNombre ?? null),
  };
}

// ─────────────────────────── Archivo ─────────────────────────────────────────

/**
 * URL prefirmada (300 s) del archivo del comprobante: el original (`soporte_id`) o, con `aplicado`,
 * el hijo recortado que vio el destino (`soporte_aplicado_id`, F2) — 404 si no lo hay.
 */
export async function urlArchivo(id: string, aplicado: boolean, alcance: AlcanceResuelto = { enlace: 'ninguno' }): Promise<string> {
  const [c] = await db.select({ soporteId: flitoComprobantes.soporteId, soporteAplicadoId: flitoComprobantes.soporteAplicadoId })
    .from(flitoComprobantes).where(and(eq(flitoComprobantes.id, id), condicionAlcanceComprobantes(alcance))).limit(1);
  if (!c) throw new ComprobanteError(404, CodigoErrorComprobante.NO_ENCONTRADO, 'El comprobante no existe');
  const soporteId = aplicado ? c.soporteAplicadoId : c.soporteId;
  if (!soporteId) throw new ComprobanteError(404, CodigoErrorComprobante.NO_ENCONTRADO, 'El comprobante no tiene archivo aplicado');
  const [s] = await db.select({ storageKey: flitoSoportes.storageKey }).from(flitoSoportes).where(eq(flitoSoportes.id, soporteId)).limit(1);
  if (!s) throw new ComprobanteError(404, CodigoErrorComprobante.NO_ENCONTRADO, 'El archivo del comprobante no existe');
  return presignedGetEntityDocument(s.storageKey, ARCHIVO_URL_TTL_S);
}
