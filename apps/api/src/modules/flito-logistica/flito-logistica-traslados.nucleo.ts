// Épica #15021 (pieza N1; ADR-0062 (b), (d) y (e); diseño §3.9–§3.11, §13.5 y §13.6) — núcleo de tramo.
//
// Todo tramo, manual o de un evento, nace en `crearTramo`, dentro de la transacción del llamador y en este orden:
//   1. congela el precio (§3.9) y aplica el cobro una vez por trámite (§3.10);
//   2. estampa el proveedor: el que pasa el llamador (`proveedorLogisticaId`, el de la OT en el cierre) o, sin él,
//      el vigente de la compañía, validando que los documentos sean suyos (ADR-0039 §6.3);
//   3. crea el traslado, sus líneas, el acta (punto = destino) y las líneas del acta; con `direccionEntrega` (B4), el
//      acta copia la dirección elegida y su contacto;
//   4. mueve los documentos;
//   5. escribe la bitácora.
//
// Contrato con el llamador (hoy `registrarTraslado`; mañana los eventos de N2 y el cierre de OT de B2):
//   - usa SU `tx` y bloquea ANTES, en su orden (§3.12; el cierre de OT: OT, ítems, documentos y compañías
//     `FOR SHARE`). El núcleo no toma candados de pool ni de OT, no bloquea compañías por su cuenta ni sube un
//     bloqueo a `FOR UPDATE`. Los únicos bloqueos que toma son implícitos: los UPDATE de documentos, en orden de
//     id; y, solo con `estadoInicial: 'entregado'`, el `FOR SHARE` de compañías de `pasarAlProveedorVigente`
//     (la misma fuerza que ya tiene el llamador);
//   - valida lo propio de su evento: estado admisible, compañía única, documentos vivos, líneas vivas y motivos;
//   - R14 (`exigirMensajeroAsignable`) lo corre el camino que ELIGE mensajero (el manual; en N2, programar
//     entrega), no el núcleo: el cierre de OT, con el mensajero validado en el envío, no puede fallar por eso;
//   - sin tarifa vigente, el camino `manual` responde 422 (`PrecioTrasladoNoConfiguradoError`) y cualquier otro
//     evento deja la línea que cobra en `sin_tarifa` (ADR-0062 (d): el evento no falla por la configuración comercial);
//   - con `evento.ref`, reintentar el mismo evento devuelve el tramo que ya existe (`creado: false`), por
//     `uq_flito_log_traslados_evento`;
//   - genera el PDF del acta DESPUÉS del commit, best-effort, como hoy.
//
// También vive aquí el traslado del cobro (§3.10): el ciclo solo lo llama.
//
// PII: nada de placa, nombre ni cédula en logs ni en payloads de bitácora (solo ids).

import { randomUUID } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import {
  EstadoActaLogistica, EstadoDocumentoLogistica, EventoDocumentoLogisticaTipo, MEDIOS_TRAMO_EXTERNOS, TipoDocumentoLogistica,
  medioAdmitidoEnRuta,
  type ConceptoLineaTramo, type DireccionResuelta, type EventoOrigenTramo, type MedioTramo,
} from '@operaciones/shared-types';
import {
  clients, flitoLogisticaActaFirmas, flitoLogisticaActaLineas, flitoLogisticaActas, flitoLogisticaDocumentos,
  flitoLogisticaTrasladoLts, flitoLogisticaTraslados, flitoTramites,
} from '../../db/schema.js';
import { insertarEvento, log, pasarAlProveedorVigente, transicionar, type DbOrTx, type LogisticaCtx, type Tx } from './flito-logistica.base.js';
import { tramiteGestionadoSql } from './flito-logistica.gestion.js';
import { conceptoTarifaDeRuta, precioTramoDe, type PrecioTramo } from './flito-logistica-precios.js';
import {
  DatosMedioTramoIncompletosError, LogisticaAutogestionadaTrasladoError, LtDeOtroProveedorError, MedioTramoNoAdmitidoError, MotivoLlegadaRequeridoError,
  PrecioTrasladoNoConfiguradoError, ProveedorLogisticaRequeridoError, TrasladoActaNoEncontradaError,
} from './flito-logistica-traslados.errors.js';

const T = flitoLogisticaTraslados;
const L = flitoLogisticaTrasladoLts;
const D = flitoLogisticaDocumentos;

/**
 * Tipos de documento que viajan en un tramo, en el ORDEN DEL COBRO (§3.10 y §13.6): la LT antes que la placa.
 * Un tipo fuera de la lista va al final. Ningún camino del tramo filtra por tipo: trabajan por `documentoIds`.
 */
export const TIPOS_DOCUMENTO_TRAMO = [TipoDocumentoLogistica.LICENCIA_TRANSITO, TipoDocumentoLogistica.PLACA] as const;

/**
 * ADR-0064: en un tramo solo viajan documentos de trámites que FLITO gestiona. Con la compañía encendida, todos; con la
 * compañía apagada, solo si TODOS son de trámites agregados a la cuenta (409 `LOGISTICA_AUTOGESTIONADA` si alguno no). Se
 * llama con la compañía ya bloqueada.
 */
export async function exigirDocumentosGestionados(exec: DbOrTx, c: { autogestionable: boolean }, documentoIds: readonly string[]): Promise<void> {
  if (!c.autogestionable) return;
  const [ajeno] = await exec.select({ id: D.id }).from(D)
    .leftJoin(flitoTramites, eq(flitoTramites.id, D.tramiteId)).leftJoin(clients, eq(clients.id, D.companiaId))
    .where(and(inArray(D.id, [...documentoIds]), sql`${tramiteGestionadoSql()} IS NOT TRUE`)).limit(1);
  if (ajeno) throw new LogisticaAutogestionadaTrasladoError();
}

const ESTADOS_LINEA_VIVOS = ['registrado', 'en_ruta', 'entregado'] as const;

export type EstadoInicialTramo = 'registrado' | 'en_ruta' | 'entregado';

/** Un documento del tramo, ya bloqueado y validado por el llamador. */
export interface DocumentoDeTramo {
  id: string;
  /** Estado actual: de él parte la bitácora. */
  estado: string;
  /** `flito_logistica_documentos.tipo`: decide el orden del cobro. */
  tipo: string | null;
  /** El cobro va una vez por trámite. Null = el documento es su propio grupo. */
  tramiteId: string | null;
  /**
   * Dueño del documento (ADR-0039 §6.3). Sin `proveedorLogisticaId` en la entrada, debe ser el proveedor vigente de
   * la compañía (409 `LT_DE_OTRO_PROVEEDOR`); con él, no se mira.
   */
  proveedorId?: string | null;
}

export interface MotivoDeLinea { id: string; nota: string | null }

export interface CrearTramoInput {
  companiaId: number;
  /** Leída por el llamador con `FOR SHARE` (§3.12). `proveedorId`: el vigente, si no llega `proveedorLogisticaId`. */
  compania: { nombre: string | null; documento: string | null; proveedorId?: string | null };
  /**
   * B2 (cierre de OT): el proveedor que tiene el papel (el de la OT). Si viene, se estampa ESE y no se valida contra el
   * vigente de la compañía (pudo cambiar entre el envío y el cierre). Sin él: el vigente, como hoy.
   */
  proveedorLogisticaId?: string | null;
  origen: 'organismo' | 'flit';
  destino: 'cliente' | 'flit';
  medio: MedioTramo;
  documentos: ReadonlyArray<DocumentoDeTramo>;
  /** Mensajero del tramo (traslado y acta). El núcleo NO corre R14: lo corre el camino que lo elige. */
  mensajeroId: number | null;
  /** HU #14347: sin mensajero, el tramo queda a nombre de este usuario. */
  aNombreDeId?: number | null;
  evento: { origen: EventoOrigenTramo; ref: string | null };
  /** Destino FLIT: motivo de llegada por documento (el CHECK lo exige). */
  motivos?: ReadonlyMap<string, MotivoDeLinea>;
  /** Dirección de entrega del acta (N1). Si llega `direccionEntrega`, manda esa. */
  direccion: string | null;
  /**
   * B4 (Épica #15021, UX §13): la dirección resuelta (`resolverDireccionEntrega` o `direccionPredeterminadaDe`). Con ella
   * el acta COPIA dirección, municipio, indicaciones y `direccion_id` (informativa), y el contacto: el de la dirección
   * si lo tiene; si no, el nombre de la compañía, como en N1. El teléfono, el de la dirección o `null`. Sin ella, el acta
   * queda exactamente como en N1 (`direccion` y el nombre de la compañía). `contacto_documento` no cambia.
   */
  direccionEntrega?: DireccionResuelta;
  /** Correo y paquetería: costo digitado (`costo_externo`). */
  costo?: number | null;
  transportadora?: string | null;
  guia?: string | null;
  /**
   * `registrado`: documentos `en_acta` (manual, entrega programada). `en_ruta`: además `despachado` (cierre de OT,
   * paquetería). `entregado`: el acta nace cerrada; documentos `en_flit` (destino FLIT) o `entregado` (cliente).
   * Las firmas del cierre las pone el llamador (`insertarFirmaSesion` o la dibujada) con el `actaId` devuelto.
   */
  estadoInicial: EstadoInicialTramo;
  ahora?: Date;
}

/** Línea creada, con lo que se congeló. `precio` null solo en `sin_tarifa`. */
export interface LineaDeTramo {
  id: string;
  documentoId: string;
  concepto: ConceptoLineaTramo;
  precio: number | null;
  tarifaVigenciaId: string | null;
  cobraEnLineaId: string | null;
}

export interface TramoCreado {
  trasladoId: string;
  actaId: string;
  /** false = el evento ya había creado este tramo; no se escribió nada. */
  creado: boolean;
  mensajeroId: number | null;
  lineas: LineaDeTramo[];
}

/** B4: la copia de la dirección y del contacto en el acta. Sin `direccionEntrega`, las mismas dos columnas de N1. */
function direccionDelActa(i: CrearTramoInput) {
  const d = i.direccionEntrega;
  if (!d) return { direccionEntrega: i.direccion, contactoNombre: i.compania.nombre };
  return {
    direccionEntrega: d.direccion, direccionMunicipio: d.municipio, direccionIndicaciones: d.indicaciones,
    direccionId: d.direccionId, contactoNombre: d.contactoNombre ?? i.compania.nombre, contactoTelefono: d.contactoTelefono,
  };
}

function aNumeric(n: number): string {
  return (Math.round(n * 100) / 100).toFixed(2);
}

function numeroONulo(v: string | number | null | undefined): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function rangoCobro(tipo: string | null | undefined): number {
  const i = (TIPOS_DOCUMENTO_TRAMO as readonly string[]).indexOf(tipo ?? '');
  return i === -1 ? TIPOS_DOCUMENTO_TRAMO.length : i;
}

/** Orden del cobro dentro de un trámite (§3.10): LT antes que placa, luego `documento_id`. */
export function compararParaCobro(
  a: { tipo?: string | null; documentoId: string }, b: { tipo?: string | null; documentoId: string },
): number {
  return rangoCobro(a.tipo) - rangoCobro(b.tipo) || (a.documentoId < b.documentoId ? -1 : a.documentoId > b.documentoId ? 1 : 0);
}

/**
 * C3 = A (Épica #15021, N2; delta §0.1): el costo de un envío por correo o paquetería es del ENVÍO, no de cada trámite.
 * Se reparte entre `partes` trámites en COP enteros y el residuo (con los centavos, si el costo los trae) va a la
 * PRIMERA parte, así la suma da exacta. Trabaja en centavos: sin errores de coma flotante.
 */
export function repartirCostoEnvio(total: number, partes: number): number[] {
  if (!Number.isInteger(partes) || partes <= 0) return [];
  const centavos = Math.round(total * 100);
  const parte = Math.floor(centavos / (partes * 100)) * 100;
  return [centavos - parte * (partes - 1), ...Array<number>(partes - 1).fill(parte)].map((c) => c / 100);
}

/**
 * Cobro una vez por trámite (§3.10, ADR-0062 C1): por cada trámite, la primera línea (en `compararParaCobro`) lleva
 * el precio; las demás van `incluido`, precio 0 y `cobra_en_linea_id` a la que cobra. Sin precio (`null`), la que
 * cobra queda `sin_tarifa`. Devuelve el plan por documento; los ids de línea se fijan aquí para el puntero.
 *
 * `costo_externo` (correo y paquetería, C3 = A): el costo del envío se reparte entre los trámites con
 * `repartirCostoEnvio`, en el orden de las líneas: el de los documentos que llegan (`crearTramo` los ordena por id),
 * así que el residuo va al trámite del primer documento. Una tarifa (`logistica_*`) sigue cobrándose entera por trámite.
 */
export function planDeCobro(
  documentos: ReadonlyArray<Pick<DocumentoDeTramo, 'id' | 'tipo' | 'tramiteId'>>,
  precio: PrecioTramo | null,
  nuevoId: () => string = randomUUID,
): Map<string, LineaDeTramo> {
  const porTramite = new Map<string, Array<Pick<DocumentoDeTramo, 'id' | 'tipo' | 'tramiteId'>>>();
  for (const d of documentos) {
    const llave = d.tramiteId ?? `documento:${d.id}`;
    porTramite.set(llave, [...(porTramite.get(llave) ?? []), d]);
  }
  const grupos = [...porTramite.values()];
  const reparto = precio?.concepto === 'costo_externo' ? repartirCostoEnvio(precio.valor, grupos.length) : null;
  const plan = new Map<string, LineaDeTramo>();
  for (const [k, grupo] of grupos.entries()) {
    const [primero, ...resto] = [...grupo].sort((a, b) =>
      compararParaCobro({ tipo: a.tipo, documentoId: a.id }, { tipo: b.tipo, documentoId: b.id }));
    if (!primero) continue;
    const cobraId = nuevoId();
    plan.set(primero.id, {
      id: cobraId, documentoId: primero.id, concepto: precio?.concepto ?? 'sin_tarifa',
      precio: reparto ? reparto[k] : (precio?.valor ?? null), tarifaVigenciaId: precio?.vigenciaId ?? null, cobraEnLineaId: null,
    });
    for (const d of resto) {
      plan.set(d.id, { id: nuevoId(), documentoId: d.id, concepto: 'incluido', precio: 0, tarifaVigenciaId: null, cobraEnLineaId: cobraId });
    }
  }
  return plan;
}

/** Ruta y datos del medio: el mismo predicado que los CHECK de la 0363, antes de cualquier INSERT. */
function exigirMedio(i: CrearTramoInput): void {
  if (!medioAdmitidoEnRuta(i.origen, i.destino, i.medio)) throw new MedioTramoNoAdmitidoError(i.medio, i.origen, i.destino);
  if (!(MEDIOS_TRAMO_EXTERNOS as readonly string[]).includes(i.medio)) return;
  const faltan: string[] = [];
  if (!i.transportadora?.trim()) faltan.push('transportadora');
  if (i.medio === 'paqueteria' && !i.guia?.trim()) faltan.push('guia');
  if (i.costo == null || !(i.costo >= 0)) faltan.push('costo');
  if (faltan.length) throw new DatosMedioTramoIncompletosError(faltan);
}

/** El tramo que este evento ya creó (idempotencia por `uq_flito_log_traslados_evento`), o null. */
async function tramoDelEvento(tx: DbOrTx, i: CrearTramoInput): Promise<TramoCreado | null> {
  if (!i.evento.ref) return null;
  const [t] = await tx.select({ id: T.id, mensajeroId: T.mensajeroId }).from(T).where(and(
    eq(T.eventoOrigen, i.evento.origen), eq(T.eventoRef, i.evento.ref), eq(T.companiaId, i.companiaId), eq(T.destino, i.destino),
  )).limit(1);
  if (!t) return null;
  const [acta] = await tx.select({ id: flitoLogisticaActas.id }).from(flitoLogisticaActas)
    .where(eq(flitoLogisticaActas.trasladoId, t.id)).limit(1);
  if (!acta) throw new TrasladoActaNoEncontradaError();
  const lineas = await tx.select({
    id: L.id, documentoId: L.documentoId, concepto: L.conceptoPrecio, precio: L.precio,
    tarifaVigenciaId: L.tarifaVigenciaId, cobraEnLineaId: L.cobraEnLineaId,
  }).from(L).where(eq(L.trasladoId, t.id)).orderBy(L.documentoId);
  return {
    trasladoId: t.id, actaId: acta.id, creado: false, mensajeroId: t.mensajeroId,
    lineas: lineas.map((l) => ({ ...l, concepto: (l.concepto ?? 'legado') as ConceptoLineaTramo, precio: numeroONulo(l.precio) })),
  };
}

const ESTADO_ACTA_INICIAL = {
  registrado: EstadoActaLogistica.GENERADA,
  en_ruta: EstadoActaLogistica.DESPACHADA,
  entregado: EstadoActaLogistica.ENTREGADA,
} as const;

/** Mueve los documentos y escribe la bitácora (paso 5). Payloads solo con ids. */
async function moverDocumentos(
  tx: Tx, i: CrearTramoInput, ids: { trasladoId: string; actaId: string }, ctx: LogisticaCtx,
): Promise<void> {
  const { trasladoId, actaId } = ids;
  const destino = i.destino;
  const tipoActa = destino === 'flit' ? 'acta_flit' : 'acta_cliente';
  const payloadRegistro = { trasladoId, actaId, destino };
  // El acta de cliente conserva el payload de #14114. FLIT usa el mismo literal en los dos eventos.
  const payloadActa = destino === 'flit' ? payloadRegistro : { actaId, trasladoId, destino };
  const enActa = EstadoDocumentoLogistica.EN_ACTA;
  for (const d of i.documentos) {
    await transicionar(tx, d, enActa, ctx, { tipo: 'destino_registrado', trasladoId, actaId, destino, payload: payloadRegistro });
    // Evento sin cambio de estado (calco de acta_organismo); mismo tx que destino_registrado.
    await insertarEvento(tx, { id: d.id, estado: enActa }, enActa, ctx, { tipo: tipoActa, trasladoId, actaId, destino, payload: payloadActa });
    if (i.estadoInicial === 'en_ruta') {
      await transicionar(tx, { id: d.id, estado: enActa }, EstadoDocumentoLogistica.DESPACHADO, ctx, {
        tipo: 'salida', trasladoId, actaId, destino, payload: { trasladoId, actaId },
      });
    } else if (i.estadoInicial === 'entregado') {
      const motivoLlegadaId = i.motivos?.get(d.id)?.id ?? null;
      await transicionar(tx, { id: d.id, estado: enActa },
        destino === 'flit' ? EstadoDocumentoLogistica.EN_FLIT : EstadoDocumentoLogistica.ENTREGADO, ctx, {
          tipo: destino === 'flit' ? 'llegada' : 'entrega', trasladoId, actaId, destino,
          payload: destino === 'flit' ? { trasladoId, actaId, motivoLlegadaId } : { trasladoId, actaId },
        });
    }
  }
}

/**
 * Crea un tramo (§3.11). Errores: 422 `MEDIO_TRAMO_NO_ADMITIDO` / `DATOS_MEDIO_TRAMO_INCOMPLETOS` /
 * `PRECIO_TRASLADO_NO_CONFIGURADO` (solo manual) / `PROVEEDOR_LOGISTICA_REQUERIDO` / `MENSAJERO_NO_ASIGNABLE`;
 * 409 `LT_DE_OTRO_PROVEEDOR`. Un documento con una línea viva al mismo destino choca con `uq_flito_log_traslado_lt_vivo`
 * (23505): el llamador lo traduce.
 */
export async function crearTramo(tx: Tx, entrada: CrearTramoInput, ctx: LogisticaCtx): Promise<TramoCreado> {
  // Orden de id en todo lo que sigue: los UPDATE de documentos (bloqueos implícitos) van en el orden del llamador.
  const i: CrearTramoInput = { ...entrada, documentos: [...entrada.documentos].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) };
  exigirMedio(i);
  // `ck_flito_log_traslado_lts_motivo`: a FLIT, cada línea con su motivo. Error de dominio, no un 23514.
  if (i.destino === 'flit' && i.documentos.some((d) => !i.motivos?.get(d.id)?.id)) throw new MotivoLlegadaRequeridoError();
  const yaCreado = await tramoDelEvento(tx, i);
  if (yaCreado) return yaCreado;
  const ahora = i.ahora ?? new Date();
  const externo = (MEDIOS_TRAMO_EXTERNOS as readonly string[]).includes(i.medio);

  // 1. Precio congelado (§3.9). Sin vigencia: el manual responde 422; un evento marca `sin_tarifa`.
  const precio = await precioTramoDe(i.companiaId, { origen: i.origen, destino: i.destino, medio: i.medio, costo: i.costo ?? null }, ahora);
  if (precio == null && i.evento.origen === 'manual') {
    throw new PrecioTrasladoNoConfiguradoError(i.destino, ctx.alcance?.enlace === 'proveedor', conceptoTarifaDeRuta(i.origen, i.destino));
  }

  // 2. Proveedor: el del llamador (la OT, que tiene el papel) sin validar contra el vigente; si no, el vigente de la
  // compañía y los documentos deben ser suyos (ADR-0039 §6.3). R14 no corre aquí (ver cabecera).
  const proveedorId = i.proveedorLogisticaId ?? i.compania.proveedorId ?? null;
  if (proveedorId == null) throw new ProveedorLogisticaRequeridoError();
  if (!i.proveedorLogisticaId) {
    const deOtro = i.documentos.filter((d) => d.proveedorId !== proveedorId).map((d) => d.id);
    if (deOtro.length) throw new LtDeOtroProveedorError(deOtro);
  }
  const mensajeroId = i.mensajeroId ?? i.aNombreDeId ?? null;

  // 3. Traslado (idempotente por evento), líneas con el cobro por trámite, acta y líneas del acta.
  const valores = {
    companiaId: i.companiaId, destino: i.destino, origen: i.origen, estado: i.estadoInicial,
    mensajeroId, registradoPorId: ctx.userId, registradoEn: ahora,
    medio: i.medio, transportadora: i.transportadora?.trim() || null, guia: i.guia?.trim() || null,
    costo: externo && i.costo != null ? aNumeric(i.costo) : null,
    eventoOrigen: i.evento.origen, eventoRef: i.evento.ref,
  };
  const [traslado] = i.evento.ref
    ? await tx.insert(T).values(valores)
      .onConflictDoNothing({ target: [T.eventoOrigen, T.eventoRef, T.companiaId, T.destino], where: sql`evento_ref IS NOT NULL` })
      .returning({ id: T.id })
    : await tx.insert(T).values(valores).returning({ id: T.id });
  if (!traslado) {
    // Otra transacción creó el tramo de este evento mientras esperábamos el índice: se devuelve ese.
    const otro = await tramoDelEvento(tx, i);
    if (otro) return otro;
    throw new TrasladoActaNoEncontradaError();
  }

  const plan = planDeCobro(i.documentos, precio);
  const filasLinea = await tx.insert(L).values(i.documentos.map((d) => {
    const p = plan.get(d.id)!;
    const motivo = i.motivos?.get(d.id);
    return {
      id: p.id, trasladoId: traslado.id, destino: i.destino, documentoId: d.id, estado: i.estadoInicial,
      conceptoPrecio: p.concepto, precio: p.precio == null ? null : aNumeric(p.precio), tarifaVigenciaId: p.tarifaVigenciaId,
      cobraEnLineaId: p.cobraEnLineaId,
      ...(motivo ? { motivoLlegadaId: motivo.id, motivoPorId: ctx.userId, motivoEn: ahora, motivoNota: motivo.nota } : {}),
    };
  })).returning({ id: L.id, documentoId: L.documentoId });

  const punto = i.destino === 'flit' ? 'flit' : 'cliente';
  const [acta] = await tx.insert(flitoLogisticaActas).values({
    companiaId: i.companiaId, punto, estado: ESTADO_ACTA_INICIAL[i.estadoInicial],
    permiteParcial: true, proveedorLogisticaId: proveedorId, trasladoId: traslado.id,
    mensajeroId, ...direccionDelActa(i),
    contactoDocumento: i.compania.documento,
    ...(i.estadoInicial === 'entregado' ? { entregadoEn: ahora } : {}),
  }).returning({ id: flitoLogisticaActas.id });

  await tx.insert(flitoLogisticaActaLineas).values(filasLinea.map((l) => ({
    actaId: acta.id, documentoId: l.documentoId, punto, trasladoLtId: l.id, companiaId: i.companiaId,
  })));

  // 4 y 5. Documentos y bitácora; al nacer cerrada, el acta pasa lo no entregado al proveedor vigente (ADR-0039).
  await moverDocumentos(tx, i, { trasladoId: traslado.id, actaId: acta.id }, ctx);
  if (i.estadoInicial === 'entregado') await pasarAlProveedorVigente(tx, i.documentos.map((d) => d.id));

  log.info({
    trasladoId: traslado.id, actaId: acta.id, documentos: i.documentos.length, destino: i.destino, medio: i.medio,
    evento: i.evento.origen, sinTarifa: precio == null,
  }, 'tramo creado');
  const idPorDocumento = new Map(filasLinea.map((l) => [l.documentoId, l.id]));
  return {
    trasladoId: traslado.id, actaId: acta.id, creado: true, mensajeroId,
    lineas: i.documentos.map((d) => {
      const p = plan.get(d.id)!;
      return { ...p, id: idPorDocumento.get(d.id) ?? p.id };
    }),
  };
}

/**
 * ADR-0062 (e), AC8: firma confirmada con la sesión, sin imagen (`modo = 'sesion'`, `usuario_id` obligatorio por
 * CHECK). La IP no va aquí: queda en `audit()`, que la toma de la petición.
 */
export async function insertarFirmaSesion(
  tx: DbOrTx, d: { actaId: string; rol: 'entrega' | 'recibe'; ctx: LogisticaCtx; lat?: string | null; lng?: string | null },
): Promise<string> {
  const id = randomUUID();
  await tx.insert(flitoLogisticaActaFirmas).values({
    id, actaId: d.actaId, rol: d.rol, nombre: d.ctx.username, modo: 'sesion',
    documentoCifrado: null, documentoUltimos: null, firmaStorageKey: null, usuarioId: d.ctx.userId,
    lat: d.lat ?? null, lng: d.lng ?? null,
  });
  return id;
}

/** Línea vista por el ciclo, con lo que el traslado del cobro necesita. */
export interface LineaCobro {
  id: string;
  documentoId: string;
  conceptoPrecio?: string | null;
  precio?: string | number | null;
  tarifaVigenciaId?: string | null;
  cobraEnLineaId?: string | null;
}

/** Tipo (orden del cobro) y estado ACTUAL (tras el movimiento del ciclo) de un documento del tramo. */
export interface DocumentoCobro { tipo: string | null | undefined; estado: string }

export interface CobroTrasladado {
  de: { lineaId: string; documentoId: string };
  a: { lineaId: string; documentoId: string };
  concepto: string | null;
  precio: number | null;
}

/**
 * §3.10 — Traslado del cobro (no es un recálculo). `salen`: las líneas que el ciclo acaba de anular o devolver.
 * `vivas`: las que siguen vivas en el MISMO tramo. Si sale la línea que cobra y queda viva una `incluido` suya, la
 * primera de ellas (LT antes que placa, luego documento) recibe el mismo precio, concepto y vigencia y deja de ser
 * `incluido`; las demás `incluido` vivas pasan a colgar de ella. Las que salen conservan su precio (historial).
 * Cada traslado deja un `cobro_trasladado` en la bitácora de los dos documentos. Sin `incluido` vivas no escribe nada.
 * `documentos` trae el tipo y el estado actual de los dos documentos de cada traslado.
 */
export async function trasladarCobro(
  tx: DbOrTx,
  d: {
    trasladoId: string;
    salen: ReadonlyArray<LineaCobro>;
    vivas: ReadonlyArray<LineaCobro>;
    documentos: ReadonlyMap<string, DocumentoCobro>;
    /** Actor de la bitácora `cobro_trasladado`. */
    ctx: LogisticaCtx;
  },
): Promise<CobroTrasladado[]> {
  const hechos: CobroTrasladado[] = [];
  const tipoDe = (id: string) => d.documentos.get(id)?.tipo;
  const estadoActual = (id: string): string => {
    const estado = d.documentos.get(id)?.estado;
    if (estado === undefined) {
      throw new Error(`Invariante rota: el traslado del cobro del tramo ${d.trasladoId} no trae el estado del documento ${id}`);
    }
    return estado;
  };
  for (const s of d.salen) {
    if (s.conceptoPrecio === 'incluido') continue;
    const [nueva, ...resto] = d.vivas
      .filter((v) => v.cobraEnLineaId === s.id && v.conceptoPrecio === 'incluido')
      .sort((a, b) => compararParaCobro(
        { tipo: tipoDe(a.documentoId), documentoId: a.documentoId }, { tipo: tipoDe(b.documentoId), documentoId: b.documentoId },
      ));
    if (!nueva) continue;
    // El que deja de cobrar y el que pasa a cobrar, con su estado actual: se resuelve antes de escribir nada.
    const bitacora = [s.documentoId, nueva.documentoId].map((id) => ({ id, estado: estadoActual(id) }));
    const precio = numeroONulo(s.precio);
    await tx.update(L).set({
      conceptoPrecio: s.conceptoPrecio ?? null, precio: precio == null ? null : aNumeric(precio),
      tarifaVigenciaId: s.tarifaVigenciaId ?? null, cobraEnLineaId: null,
    }).where(eq(L.id, nueva.id));
    if (resto.length) await tx.update(L).set({ cobraEnLineaId: nueva.id }).where(inArray(L.id, resto.map((r) => r.id)));
    const hecho: CobroTrasladado = {
      de: { lineaId: s.id, documentoId: s.documentoId }, a: { lineaId: nueva.id, documentoId: nueva.documentoId },
      concepto: s.conceptoPrecio ?? null, precio,
    };
    hechos.push(hecho);
    // §3.10 — punto único de la bitácora del traslado del cobro: un `cobro_trasladado` en cada uno de los dos
    // documentos. No cambia el estado (anterior = nuevo = el actual) y el payload lleva solo ids.
    const payload = { trasladoId: d.trasladoId, de: hecho.de, a: hecho.a };
    for (const doc of bitacora) {
      await insertarEvento(tx, doc, doc.estado, d.ctx, {
        tipo: EventoDocumentoLogisticaTipo.COBRO_TRASLADADO, trasladoId: d.trasladoId, payload,
      });
    }
  }
  if (hechos.length) log.info({ trasladoId: d.trasladoId, trasladados: hechos.length }, 'cobro trasladado');
  return hechos;
}

/**
 * Las `incluido` vivas que cuelgan de esta línea (para `anularLineaEntregadaSiHay`, que solo bloquea su línea).
 * Bloquea solo esas líneas (`FOR UPDATE OF`): una reversa concurrente del otro documento se ve ya aplicada.
 */
export async function incluidasVivasDe(
  exec: DbOrTx, lineaId: string,
): Promise<Array<LineaCobro & { tipo: string | null; estadoDocumento: string }>> {
  return exec.select({
    id: L.id, documentoId: L.documentoId, conceptoPrecio: L.conceptoPrecio, cobraEnLineaId: L.cobraEnLineaId,
    tipo: D.tipo, estadoDocumento: D.estado,
  }).from(L).innerJoin(D, eq(D.id, L.documentoId))
    .where(and(eq(L.cobraEnLineaId, lineaId), inArray(L.estado, [...ESTADOS_LINEA_VIVOS])))
    .for('update', { of: L });
}

/**
 * `EXISTS` de `incluido` vivas que cuelgan de la línea de la consulta (columna del SELECT del ciclo, que lee
 * `flito_logistica_traslado_lts` SIN alias). La referencia externa va calificada a mano: en un SELECT de una sola
 * tabla drizzle escribe `${L.id}` como `"id"` a secas, y dentro de la subconsulta eso sería `i.id`.
 */
export const TIENE_INCLUIDAS_VIVAS = sql<boolean>`EXISTS (SELECT 1 FROM flito_logistica_traslado_lts i
  WHERE i.cobra_en_linea_id = flito_logistica_traslado_lts.id AND i.estado IN ('registrado','en_ruta','entregado'))`;
