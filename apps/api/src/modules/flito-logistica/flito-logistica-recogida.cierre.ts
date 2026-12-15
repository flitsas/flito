// Épica #15021 (ADR-0062, bloque 2, B2a; delta docs/diseno/epica-15021-bloque2-ruta-delta.md §2 G4, §5 y G10) — El cierre
// de la parada: firma en el organismo, lotes por compañía con el destino VIGENTE y el tramo de cada lote (N1).
//
// Una sola transacción, sin el candado del pool (§7.2), con el candado de su `Idempotency-Key` (`enTransaccionDeRuta`):
//   1. La OT `FOR UPDATE`, con los 403/409 de G1 (R9); si estaba `enviada`, pasa a `iniciada`.
//   2. Sus ítems vivos `ORDER BY id FOR UPDATE`. Con `pendientesComoNoEstaba`, los `esperado` pasan a `no_estaba`; sin
//      él, 409 `ITEMS_SIN_MARCAR`.
//   3. Las compañías de los recogidos `FOR SHARE` y DESPUÉS los documentos `ORDER BY id FOR UPDATE`: «cliente antes que
//      licencias» (ADR-0039 §6.3, la regla de `confirmarRecogida`), no el orden 3↔4 del §5 del delta (declarado en B2a).
//   4. Lotes (G4) con `clients.logistica_destino` VIGENTE: el cierre en cola no falla por el destino. El motivo de un
//      cambio a FLIT se valida por existencia y `clave IS NULL`, no por `activo` (422 `MOTIVO_LLEGADA_INVALIDO`).
//   5. Los documentos recogidos pasan a `recogido` (evento `recogida`, `payload.otId`) y cada «No estaba» deja su evento
//      `no_estaba_en_ot` (`payload.otId`), sin cambio de estado, y pasa al proveedor vigente de su compañía (Épica #15055:
//      en la OT viva no cambiaba de dueño). [P3] Firma sin cédula (400 `FIRMA_REQUERIDA`),
//      obligatoria solo si hay algo QUE FIRMAR: `registrarFirmanteYActasOrganismo` (un firmante y un acta de organismo
//      por compañía; la LT pendiente de trámite de un extra lleva la firma, no acta). [N1] Se cuenta después de apartar
//      los `fuera`: sin nada que firmar no se exige firma y la que llegue no se guarda (un nombre y una imagen sin
//      documento). [B3] El documento que ya tiene su acta de organismo (o su firmante), p. ej. tras una reversa a
//      `generado`, va a su lote y a su tramo como los demás, sin otra acta, otra línea ni otro firmante: la firma nueva
//      cubre solo el resto (el resguardo de `confirmarRecogida`). Sin nada recogido, sin firma ni lotes (S5).
//   6. Por lote, `crearTramo` (N1, núcleo: solo se llama) con el evento `cierre_ot`, el proveedor y el mensajero de la OT
//      y `estadoInicial: 'en_ruta'`: el acta nace `despachada` y el lote aparece en «Entregas» de «Mi ruta» (G10).
//   7. La OT pasa a `cerrada` y se encola el aviso `ot_cerrada:<otId>` (bloque 5); el push, después del commit.
// Los eventos usan la hora del servidor (`creado_en DEFAULT now()`), nunca una del cliente. Sin PII en logs ni payloads.
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { CierreOtDto, DestinoLogistica, LoteCerradoDto } from '@operaciones/shared-types';
import {
  clients, flitoLogisticaActaLineas, flitoLogisticaDocumentos, flitoLogisticaEventos, flitoLogisticaMotivosLlegada,
  flitoLogisticaRecogidaItems, flitoLogisticaRecogidaLotes, flitoLogisticaRecogidaNovedades, flitoLogisticaRecogidaOts,
} from '../../db/schema.js';
import { encolarAvisoLogistica } from '../flito-avisos/flito-avisos.escritura.js';
import { log, pasarAlProveedorVigente, type LogisticaCtx, type Tx } from './flito-logistica.base.js';
import { imagenDesdeDataUrl } from './flito-logistica.imagen.js';
import { registrarFirmanteYActasOrganismo, type DocumentoAFirmar } from './flito-logistica.recogida.js';
import { idMotivoLlegadaDelSistema } from './flito-logistica-motivos.service.js';
import { crearTramo, type MotivoDeLinea } from './flito-logistica-traslados.nucleo.js';
import { direccionPredeterminadaDe } from './flito-logistica.direccion-entrega.js';
import { ESTADOS_EN_POOL } from './flito-logistica-recogida.comun.js';
import { FirmaRequeridaError, ItemsSinMarcarError, MotivoLlegadaInvalidoError } from './flito-logistica-recogida.errors.js';
import { ESTADOS_ITEM_VIVOS, bloquearOtsDeRuta, enTransaccionDeRuta, type OtDeRuta, type ResultadoRuta } from './flito-logistica-recogida.ruta.js';

const I = flitoLogisticaRecogidaItems;
const D = flitoLogisticaDocumentos;
const O = flitoLogisticaRecogidaOts;
const N = flitoLogisticaRecogidaNovedades;
const M = flitoLogisticaMotivosLlegada;

export interface CerrarOtCuerpoValidado {
  firmante?: { nombre: string; firma: string };
  cambiosAFlit: ReadonlyArray<{ companiaId: number; motivoLlegadaId: string; motivoNota?: string }>;
  pendientesComoNoEstaba: boolean;
  lat?: number; lng?: number;
}

interface CompaniaDelCierre {
  id: number; nombre: string; documento: string | null; direccion: string | null; proveedorId: string | null; destino: DestinoLogistica;
}
interface DocumentoBloqueado extends DocumentoAFirmar { tipo: string; firmanteId: string | null }
interface DocumentoDelCierre extends DocumentoBloqueado { itemId: string | null }
interface Lote { id: string; compania: CompaniaDelCierre; destino: DestinoLogistica; motivo: MotivoDeLinea | null; documentos: DocumentoDelCierre[] }

/** Paso 3: compañías `FOR SHARE` (por id) y luego documentos `FOR UPDATE` (por id). `compania_id` no cambia en una LT con trámite. */
async function bloquearCompaniasYDocumentos(tx: Tx, ids: readonly string[]): Promise<{ companias: Map<number, CompaniaDelCierre>; docs: Map<string, DocumentoBloqueado> }> {
  if (!ids.length) return { companias: new Map(), docs: new Map() };
  const filas = await tx.select({ companiaId: D.companiaId }).from(D).where(inArray(D.id, [...ids]));
  const companiaIds = [...new Set(filas.flatMap((f) => (f.companiaId === null ? [] : [f.companiaId])))];
  const companias = companiaIds.length ? await tx.select({
    id: clients.id, nombre: clients.name, documento: clients.document, direccion: clients.address,
    proveedorId: clients.flitoProveedorLogisticaId, destino: clients.logisticaDestino,
  }).from(clients).where(inArray(clients.id, companiaIds)).orderBy(clients.id).for('share') : [];
  const docs = await tx.select({
    id: D.id, estado: D.estado, companiaId: D.companiaId, tramiteId: D.tramiteId, proveedorId: D.proveedorLogisticaId, tipo: D.tipo,
    firmanteId: D.recogidaFirmanteId,
  }).from(D).where(inArray(D.id, [...ids])).orderBy(D.id).for('update');
  return {
    companias: new Map(companias.map((c) => [c.id, { ...c, destino: c.destino as DestinoLogistica }])),
    docs: new Map(docs.map((d) => [d.id, d])),
  };
}

/**
 * [B3] Los que ya tienen su línea de acta de organismo (`uq_flito_log_acta_linea_organismo`: una por documento) o su
 * firmante: no se vuelven a firmar. Es el resguardo de `confirmarRecogida` (`LT_YA_EN_ACTA_ORGANISMO`); aquí no es un
 * error, porque la reversa (RN-08) deja la línea y el firmante y el documento puede volver a una OT.
 */
async function yaFirmadosEnOrganismo(tx: Tx, docs: readonly DocumentoBloqueado[]): Promise<Set<string>> {
  if (!docs.length) return new Set();
  const L = flitoLogisticaActaLineas;
  const conLinea = await tx.select({ id: L.documentoId }).from(L)
    .where(and(inArray(L.documentoId, docs.map((d) => d.id)), eq(L.punto, 'organismo')));
  return new Set([...conLinea.map((l) => l.id), ...docs.filter((d) => d.firmanteId !== null).map((d) => d.id)]);
}

/** G4: el motivo de cada cambio a FLIT que aplica debe existir y no ser del sistema (no se mira `activo`). */
async function exigirMotivosElegibles(tx: Tx, ot: OtDeRuta, ids: readonly string[]): Promise<void> {
  const unicos = [...new Set(ids)];
  if (!unicos.length) return;
  const validos = await tx.select({ id: M.id }).from(M).where(and(inArray(M.id, unicos), isNull(M.clave)));
  if (validos.length !== unicos.length) throw new MotivoLlegadaInvalidoError(ot.id);
}

/** Cierra la parada. Respuesta `CierreOtDto`. */
export async function cerrarOt(otId: string, c: CerrarOtCuerpoValidado, ctx: LogisticaCtx, clave: string | null): Promise<ResultadoRuta<CierreOtDto>> {
  // La imagen de la firma se valida (422) antes de abrir la transacción, como en «Recoger licencias».
  const imagen = c.firmante ? imagenDesdeDataUrl(c.firmante.firma) : null;
  const lat = c.lat !== undefined ? String(c.lat) : null;
  const lng = c.lng !== undefined ? String(c.lng) : null;
  return enTransaccionDeRuta(clave, async (tx) => {
    const ahora = new Date();
    // 1. La OT.
    const { ot } = await bloquearOtsDeRuta(tx, otId, [], ctx);
    // 2. Sus ítems vivos.
    const items = await tx.select({ id: I.id, documentoId: I.documentoId, estado: I.estado }).from(I)
      .where(and(eq(I.recogidaOtId, ot.id), inArray(I.estado, [...ESTADOS_ITEM_VIVOS]))).orderBy(I.id).for('update');
    const esperados = items.filter((x) => x.estado === 'esperado');
    if (esperados.length && !c.pendientesComoNoEstaba) throw new ItemsSinMarcarError(ot.id);
    if (esperados.length) {
      await tx.update(I).set({ estado: 'no_estaba', marcadoPorId: ctx.userId, marcadoEn: ahora, updatedAt: ahora })
        .where(inArray(I.id, esperados.map((x) => x.id)));
    }
    const recogidos = items.filter((x) => x.estado === 'recogido');
    const noEstaba = items.filter((x) => x.estado !== 'recogido');
    // Las LT pendientes de trámite que dejaron los extras de esta OT y aún no tienen firma.
    const pendientes = await tx.select({ id: D.id }).from(N).innerJoin(D, eq(D.id, N.documentoId))
      .where(and(eq(N.recogidaOtId, ot.id), sql`${N.tipo} = 'extra_sin_tramite'`, isNull(D.recogidaFirmanteId)));

    // 3. Compañías y documentos.
    const { companias, docs } = await bloquearCompaniasYDocumentos(
      tx, [...recogidos.map((x) => x.documentoId), ...pendientes.map((p) => p.id), ...noEstaba.map((x) => x.documentoId)],
    );
    const delCierre: DocumentoDelCierre[] = [];
    const fuera: string[] = [];
    for (const r of recogidos) {
      const d = docs.get(r.documentoId);
      if (d && ESTADOS_EN_POOL.includes(d.estado) && d.companiaId !== null && companias.has(d.companiaId)) delCierre.push({ ...d, itemId: r.id });
      else fuera.push(r.documentoId);
    }
    // Otro flujo movió el documento mientras estaba en la parada: queda fuera del lote (el ítem sigue `recogido`).
    if (fuera.length) log.warn({ otId: ot.id, documentoIds: fuera }, 'cierre de OT: documentos recogidos que ya no estaban en el pool');
    // [P3] [N1] [B3] Lo que firma el organismo: los del cierre y las LT pendientes, sin los que ya tienen su acta de
    // organismo. La firma se exige (y se guarda) solo si queda algo.
    const delPendiente = pendientes.flatMap((p) => { const d = docs.get(p.id); return d ? [d] : []; });
    const yaFirmados = await yaFirmadosEnOrganismo(tx, [...delCierre, ...delPendiente]);
    const aFirmar: DocumentoAFirmar[] = [
      ...delCierre.filter((d) => !yaFirmados.has(d.id)).map((d) => ({ ...d, estado: 'recogido' })),
      ...delPendiente.filter((d) => !yaFirmados.has(d.id)),
    ];
    if (aFirmar.length && (!c.firmante || !imagen)) throw new FirmaRequeridaError(ot.id);

    // 4. Lotes (G4).
    const porCompania = new Map<number, DocumentoDelCierre[]>();
    for (const d of delCierre) porCompania.set(d.companiaId!, [...(porCompania.get(d.companiaId!) ?? []), d]);
    const cambioDe = new Map(c.cambiosAFlit.map((x) => [x.companiaId, x]));
    // Un cambio de una compañía sin recogidos se ignora (puede ser un extra «por revisar» que resultó duplicado).
    await exigirMotivosElegibles(tx, ot, [...porCompania.keys()].flatMap((id) => (cambioDe.has(id) ? [cambioDe.get(id)!.motivoLlegadaId] : [])));
    let motivoSistema: string | null = null;
    const lotes: Lote[] = [];
    for (const companiaId of [...porCompania.keys()].sort((a, b) => a - b)) {
      const compania = companias.get(companiaId)!;
      const cambio = cambioDe.get(companiaId);
      const destino: DestinoLogistica = cambio ? 'flit' : compania.destino;
      let motivo: MotivoDeLinea | null = null;
      if (cambio) motivo = { id: cambio.motivoLlegadaId, nota: cambio.motivoNota ?? null };
      else if (destino === 'flit') motivo = { id: (motivoSistema ??= await idMotivoLlegadaDelSistema(tx, 'ruta_por_flit')), nota: null };
      const [lote] = await tx.insert(flitoLogisticaRecogidaLotes).values({
        recogidaOtId: ot.id, companiaId, destino, destinoDefecto: compania.destino, motivoLlegadaId: motivo?.id ?? null, motivoNota: motivo?.nota ?? null,
      }).returning({ id: flitoLogisticaRecogidaLotes.id });
      lotes.push({ id: lote.id, compania, destino, motivo, documentos: porCompania.get(companiaId)! });
    }

    // 5. Estado y bitácora de los documentos, y la firma.
    const base = { otId: ot.id, recogidaId: ot.recogidaId, origen: 'ruta' };
    if (delCierre.length) {
      await tx.update(D).set({ estado: 'recogido', motivo: null, updatedAt: ahora }).where(inArray(D.id, delCierre.map((d) => d.id)));
      await tx.insert(flitoLogisticaEventos).values(delCierre.map((d) => ({
        documentoId: d.id, estadoAnterior: d.estado, estadoNuevo: 'recogido', actorId: ctx.userId, lat, lng, origen: 'usuario',
        tipo: 'recogida', payload: { ...base, itemId: d.itemId },
      })));
    }
    if (noEstaba.length) {
      // Sus compañías y documentos ya están bloqueados (paso 3). El que volvió a salir en otra OT no cambia (`sinOtViva`).
      await pasarAlProveedorVigente(tx, noEstaba.map((x) => x.documentoId));
      const estados = await tx.select({ id: D.id, estado: D.estado }).from(D).where(inArray(D.id, noEstaba.map((x) => x.documentoId)));
      const estadoDe = new Map(estados.map((e) => [e.id, e.estado]));
      await tx.insert(flitoLogisticaEventos).values(noEstaba.map((x) => ({
        documentoId: x.documentoId, estadoAnterior: estadoDe.get(x.documentoId) ?? null, estadoNuevo: estadoDe.get(x.documentoId) ?? 'generado',
        actorId: ctx.userId, lat, lng, origen: 'usuario', tipo: 'no_estaba_en_ot', payload: { ...base, itemId: x.id },
      })));
    }
    let firmanteId: string | null = null;
    if (aFirmar.length && c.firmante && imagen) {
      const firma = await registrarFirmanteYActasOrganismo(tx, {
        organismoCodigo: ot.organismoCodigo, documentos: aFirmar, nombre: c.firmante.nombre, documento: null, imagen,
        lat, lng, mensajeroId: ot.mensajeroId, proveedorLogisticaId: ot.proveedorLogisticaId, ahora,
      }, ctx);
      firmanteId = firma.firmanteId;
    }

    // 6. Un tramo por lote (N1, evento `cierre_ot`).
    const dto: LoteCerradoDto[] = [];
    for (const lote of lotes) {
      // B4 (UX §13, opción A): el lote «directo al cliente» lleva la dirección predeterminada ACTIVA de la libreta de su
      // compañía y el acta la copia; sin ella no cae a la ficha (Épica #15055): el acta queda sin dirección y el cierre no
      // se bloquea. El lote hacia FLIT copia la dirección de la ficha, como en N1.
      // El `companiaId` sale del lote de ESTA OT, nunca del body, y el alcance ya lo exigió el cierre: la OT pasó
      // `bloquearOtsDeRuta` y sus compañías son las de sus documentos. `flito-logistica.direccion-entrega.ts` no valida alcance.
      const direccionEntrega = lote.destino === 'cliente' ? await direccionPredeterminadaDe(tx, lote.compania.id) : null;
      const tramo = await crearTramo(tx, {
        companiaId: lote.compania.id,
        compania: { nombre: lote.compania.nombre, documento: lote.compania.documento, proveedorId: lote.compania.proveedorId },
        proveedorLogisticaId: ot.proveedorLogisticaId,
        origen: 'organismo', destino: lote.destino, medio: 'mensajero',
        documentos: lote.documentos.map((d) => ({ id: d.id, estado: 'recogido', tipo: d.tipo, tramiteId: d.tramiteId, proveedorId: d.proveedorId })),
        mensajeroId: ot.mensajeroId,
        evento: { origen: 'cierre_ot', ref: ot.id },
        motivos: lote.motivo ? new Map(lote.documentos.map((d) => [d.id, lote.motivo!])) : undefined,
        direccion: lote.destino === 'cliente' ? null : lote.compania.direccion,
        ...(direccionEntrega ? { direccionEntrega } : {}),
        estadoInicial: 'en_ruta', ahora,
      }, ctx);
      await tx.update(flitoLogisticaRecogidaLotes).set({ trasladoId: tramo.trasladoId }).where(eq(flitoLogisticaRecogidaLotes.id, lote.id));
      dto.push({
        companiaId: lote.compania.id, companiaNombre: lote.compania.nombre, destino: lote.destino, destinoDefecto: lote.compania.destino,
        documentos: lote.documentos.length, trasladoId: tramo.trasladoId,
      });
    }

    // 7. La OT, cerrada; el aviso del bloque 5.
    await tx.update(O).set({
      estado: 'cerrada', cerradaEn: ahora, cerradaPorId: ctx.userId, firmanteId, version: sql`${O.version} + 1`, updatedAt: ahora,
    }).where(eq(O.id, ot.id));
    const aviso = await encolarAvisoLogistica(tx, {
      tipo: 'ot_cerrada', clave: `ot_cerrada:${ot.id}`, proveedorLogisticaId: ot.proveedorLogisticaId,
      ref: { tipo: 'recogida_ot', id: ot.id }, organismoCodigo: ot.organismoCodigo, cantidad: recogidos.length,
    });
    log.info({
      otId: ot.id, recogidos: recogidos.length, noEstaba: noEstaba.length, lotes: dto.length, pendientes: pendientes.length,
      fuera: fuera.length, yaFirmados: yaFirmados.size,
    }, 'OT de recogida cerrada');
    return {
      status: 200,
      body: { otId: ot.id, cerradaEn: ahora.toISOString(), recogidos: recogidos.length, noEstaba: noEstaba.length, lotes: dto },
      push: aviso.pushPendientes > 0,
    };
  });
}
