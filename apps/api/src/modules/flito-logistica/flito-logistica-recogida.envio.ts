// Épica #15021 (ADR-0062 a.5; diseño §3.6 y §7.1) — «Mandar a recoger»: el envío de lo seleccionado en «Hoy».
//
// Una recogida ES un envío: crea su fila (con su hora y su número del día), sus OT (una por organismo × proveedor de lo
// seleccionado) y un ítem por documento. A una OT ya enviada no se le agrega nada (P-A): lo aprobado después espera al
// siguiente envío, que puede ser el mismo día. Lo no seleccionado no viaja y sigue `por_enviar` («descartar es no
// seleccionar»: sin ruta, estado ni auditoría propios).
//
// TODO O NADA, en una transacción y en este orden (§3.6), con los errores en el orden del contrato
// (400 → 422 `MENSAJERO_NO_ASIGNABLE` → 409 `DOCUMENTOS_NO_ENVIABLES` → 422 `MENSAJERO_DE_OTRO_PROVEEDOR`):
//   1. forma (Zod de la ruta) y duplicados fuera;
//   2. R14 de cada mensajero, ANTES de bloquear nada (solo lee usuarios);
//   3. candado del pool y clasificación con el pool: todo debe estar `por_enviar`; las llaves pedidas van como
//      «solicitadas» (ADR-0063 §Reglas 2): una clave activa sin fila es un virtual más; inactiva o desconocida sin fila,
//      `no_pendiente` (409 `DOCUMENTOS_NO_ENVIABLES` en este paso);
//   4. materialización (compañías `FOR SHARE` antes que documentos) y bloqueo de documentos, con nueva verificación;
//   5. proveedor vigente de cada documento, bajo bloqueo; cada documento va a su par organismo × proveedor vigente;
//   6. validación de proveedor (`conflictosDeProveedor`, pura): ninguna OT sale con un mensajero de otro proveedor;
//   7. alineación del proveedor estampado (`pasarAlProveedorVigente`, ADR-0039);
//   8. recogida con su número del día y `enviada_en` = UN `clock_timestamp()`, bajo el candado; una OT por par;
//   9. un ítem por documento (`origen = 'envio'`); 10. un evento `enviado_a_ot` por documento (el `audit()`, en la ruta).
// Nunca se confía en la validación del cliente: el servidor revalida cada documento contra el proveedor vigente.
//
// Épica #15021, bloque 5 (delta §3.1 y §3.2): tras el paso 9, un aviso `ot_asignada` por OT para su mensajero, en esta
// misma transacción (`encolarAvisoLogistica`); la patada al despacho del push va DESPUÉS del commit y solo si quedó
// algún push `pendiente`. Sin logs propios: el aviso guarda solo ids y la cantidad (RN-AL5).
import { inArray, sql } from 'drizzle-orm';
import type {
  AsignacionOtCuerpo, DocumentoConflictoProveedor, DocumentoNoEnviable, EnvioCuerpo, EnvioRecogidaDto, LlaveDocumento,
  MotivoNoEnviable, TipoDocumentoRecogida,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoLogisticaRecogidaItems, flitoLogisticaRecogidaOts } from '../../db/schema.js';
import { encolarAvisoLogistica } from '../flito-avisos/flito-avisos.escritura.js';
import { patearDespachoPush } from '../flito-avisos/flito-avisos-push.despacho.js';
import { bloquearCompaniasDeDocumentos, pasarAlProveedorVigente, type LogisticaCtx } from './flito-logistica.base.js';
import { asegurarDocumentos, claveDocumento, llavesUnicas } from './flito-logistica.elegibilidad.js';
import { MensajeroDeOtroProveedorError, proveedoresDeMensajeros } from './flito-logistica.mensajeros.js';
import { bloquearDocumentos, estadoRecogidaDe, insertarEventosRecogida, tomarCandadoPool } from './flito-logistica-recogida.comun.js';
import { DocumentosNoEnviablesError } from './flito-logistica-recogida.errors.js';
import { otsDto } from './flito-logistica-recogida.ots.js';
import { clasificarLlaves, type DocumentoPool } from './flito-logistica-recogida.pool.js';

/** Un documento del envío con su par: su organismo × el proveedor VIGENTE de su compañía. */
export interface DocumentoConPar extends LlaveDocumento {
  organismoCodigo: string;
  proveedorLogisticaId: string;
}

/**
 * §3.6, paso 6 (pura): un documento está en conflicto si su par no tiene asignación, o si el mensajero asignado no es de
 * ese proveedor (otro, o `null` porque es de FLITO). La lista lleva el proveedor que NECESITA el documento.
 */
export function conflictosDeProveedor(
  documentos: readonly DocumentoConPar[], asignaciones: readonly AsignacionOtCuerpo[], proveedorDeMensajero: ReadonlyMap<number, string | null>,
): DocumentoConflictoProveedor[] {
  const mensajeroDePar = new Map(asignaciones.map((a) => [`${a.organismoCodigo}|${a.proveedorLogisticaId}`, a.mensajeroId]));
  return documentos.flatMap((d) => {
    const mensajeroId = mensajeroDePar.get(`${d.organismoCodigo}|${d.proveedorLogisticaId}`);
    const ok = mensajeroId !== undefined && proveedorDeMensajero.get(mensajeroId) === d.proveedorLogisticaId;
    return ok ? [] : [{ tramiteId: d.tramiteId, tipoDocumento: d.tipoDocumento, proveedorLogisticaId: d.proveedorLogisticaId }];
  });
}

/** Por qué un documento del pool no se puede enviar (`null` = sí se puede: está `por_enviar`). */
export function motivoNoEnviable(d: DocumentoPool | undefined): MotivoNoEnviable | null {
  if (!d) return 'no_pendiente';
  switch (d.situacion) {
    case 'por_enviar': return null;
    case 'en_ot': return 'en_ot';
    case 'in_house': return 'ya_excluido';
    case 'por_correo': return d.exclusion ? 'ya_excluido' : 'organismo_fuera_de_ruta';
    case 'bloqueado': return d.bloqueo === 'sin_organismo' ? 'sin_datos' : 'bloqueado';
  }
}

interface FilaRecogidaNueva { id: string; numero: number; enviada_en: string | Date }

/** `POST /recogida/envios`. 201 con la recogida y sus OT; cualquier error deja la transacción sin efecto. */
export async function enviarRecogida(cuerpo: EnvioCuerpo, ctx: LogisticaCtx): Promise<EnvioRecogidaDto> {
  const llaves = llavesUnicas(cuerpo.documentos);
  // 2. R14 antes del candado: un mensajero inexistente, inactivo o ajeno responde el 422 genérico de siempre.
  const proveedorDeMensajero = await proveedoresDeMensajeros(db, cuerpo.asignaciones.map((a) => a.mensajeroId), ctx.alcance);

  const { dto, pushPendientes } = await db.transaction(async (tx) => {
    // 3. Candado del pool y clasificación: todo lo pedido debe estar `por_enviar`.
    await tomarCandadoPool(tx);
    // ADR-0063 §Reglas 2: las llaves pedidas son «solicitadas»: una clave activa sin fila que el operador sumó en el
    // modal es un virtual `por_enviar` más. Inactiva o desconocida sin fila → `no_pendiente` aquí, antes de materializar
    // (por eso el 409 de este paso, no el `DOCUMENTO_CATALOGO_INACTIVO` de `asegurarDocumentos`, que queda de respaldo).
    const pool = await clasificarLlaves(tx, llaves, { solicitadas: true });
    const noEnviables: DocumentoNoEnviable[] = llaves.flatMap((l) => {
      const motivo = motivoNoEnviable(pool.get(claveDocumento(l)));
      return motivo ? [{ ...l, motivo }] : [];
    });
    if (noEnviables.length) throw new DocumentosNoEnviablesError(noEnviables);

    // 4. Materialización y bloqueo de documentos, con nueva verificación bajo bloqueo.
    const { ids, sinDatos } = await asegurarDocumentos(tx, llaves);
    if (sinDatos.length) throw new DocumentosNoEnviablesError(sinDatos.map((l) => ({ ...l, motivo: 'sin_datos' as const })));
    const docId = (l: LlaveDocumento) => ids.get(claveDocumento(l))!;
    const bloqueados = await bloquearDocumentos(tx, llaves.map(docId));
    const estado = await estadoRecogidaDe(tx, [...bloqueados.keys()]);
    const cambiaron: DocumentoNoEnviable[] = llaves.flatMap((l) => {
      const id = docId(l);
      const d = bloqueados.get(id);
      const motivo: MotivoNoEnviable | null = !d ? 'no_pendiente'
        : estado.enOt.has(id) ? 'en_ot'
          : estado.exclusionViva.has(id) ? 'ya_excluido'
            : d.estado !== 'generado' ? 'no_pendiente' : null;
      return motivo ? [{ ...l, motivo }] : [];
    });
    if (cambiaron.length) throw new DocumentosNoEnviablesError(cambiaron);

    // 5. Proveedor vigente, bajo bloqueo (las compañías ya las tomó `asegurarDocumentos`: aquí solo se releen).
    const docIds = llaves.map(docId);
    const proveedorDeDocumento = new Map((await bloquearCompaniasDeDocumentos(tx, docIds))
      .flatMap((c) => c.gestionados.map((id) => [id, c.proveedorId] as const)));
    const sinProveedor: DocumentoNoEnviable[] = [];
    const conPar: Array<DocumentoConPar & { documentoId: string }> = [];
    for (const l of llaves) {
      const d = bloqueados.get(docId(l))!;
      const proveedor = proveedorDeDocumento.get(d.id) ?? null;
      if (proveedor === null) sinProveedor.push({ ...l, motivo: 'bloqueado' });
      else conPar.push({ ...l, documentoId: d.id, organismoCodigo: d.organismoCodigo, proveedorLogisticaId: proveedor });
    }
    if (sinProveedor.length) throw new DocumentosNoEnviablesError(sinProveedor);

    // 6. Regla de las 17:40: cada documento, con un mensajero de SU proveedor. Un conflicto rechaza el envío entero.
    const conflictos = conflictosDeProveedor(conPar, cuerpo.asignaciones, proveedorDeMensajero);
    if (conflictos.length) throw new MensajeroDeOtroProveedorError(conflictos);

    // 7. El proveedor estampado pasa al vigente (el cierre de la OT no chocará con LT_DE_OTRO_PROVEEDOR).
    await pasarAlProveedorVigente(tx, docIds);

    // 8. La recogida: UN clock_timestamp() para `enviada_en` y para el número del día (1 + el mayor del día, contando
    //    las anuladas), con la expresión del único `uq_flito_log_recogidas_dia_numero`. Bajo el candado del pool.
    const filas = await tx.execute(sql`
      WITH ahora AS (SELECT clock_timestamp() AS t)
      INSERT INTO flito_logistica_recogidas (enviada_en, enviada_por_id, numero, estado, documentos)
      SELECT a.t, ${ctx.userId},
             COALESCE((SELECT max(r.numero) FROM flito_logistica_recogidas r
                        WHERE (r.enviada_en AT TIME ZONE 'America/Bogota')::date = (a.t AT TIME ZONE 'America/Bogota')::date), 0) + 1,
             'enviada', ${conPar.length}
        FROM ahora a
      RETURNING id, numero, enviada_en`);
    const recogida = (filas as unknown as FilaRecogidaNueva[])[0]!;
    const enviadaEn = new Date(recogida.enviada_en);

    const pares = new Map<string, { organismoCodigo: string; proveedorLogisticaId: string; mensajeroId: number }>();
    const mensajeroDePar = new Map(cuerpo.asignaciones.map((a) => [`${a.organismoCodigo}|${a.proveedorLogisticaId}`, a.mensajeroId]));
    for (const d of conPar) {
      const k = `${d.organismoCodigo}|${d.proveedorLogisticaId}`;
      // Las asignaciones de pares sin documentos en el envío se ignoran (su mensajero igual pasó R14).
      if (!pares.has(k)) pares.set(k, { organismoCodigo: d.organismoCodigo, proveedorLogisticaId: d.proveedorLogisticaId, mensajeroId: mensajeroDePar.get(k)! });
    }
    const ots = await tx.insert(flitoLogisticaRecogidaOts).values([...pares.values()].map((p) => ({
      recogidaId: recogida.id, organismoCodigo: p.organismoCodigo, proveedorLogisticaId: p.proveedorLogisticaId,
      mensajeroId: p.mensajeroId, asignadoPorId: ctx.userId, asignadoEn: enviadaEn, estado: 'enviada',
    }))).returning({
      id: flitoLogisticaRecogidaOts.id, organismoCodigo: flitoLogisticaRecogidaOts.organismoCodigo,
      proveedorLogisticaId: flitoLogisticaRecogidaOts.proveedorLogisticaId, mensajeroId: flitoLogisticaRecogidaOts.mensajeroId,
    });
    const otDePar = new Map(ots.map((o) => [`${o.organismoCodigo}|${o.proveedorLogisticaId}`, o.id]));

    // 9. Un ítem por documento. `tramite_id` y `tipo_documento` se copian del documento YA bloqueado (N5).
    await tx.insert(flitoLogisticaRecogidaItems).values(conPar.map((d) => {
      const doc = bloqueados.get(d.documentoId)!;
      return {
        recogidaOtId: otDePar.get(`${d.organismoCodigo}|${d.proveedorLogisticaId}`)!, documentoId: doc.id, tramiteId: doc.tramiteId!,
        tipoDocumento: doc.tipo as TipoDocumentoRecogida, origen: 'envio', estado: 'esperado', agregadoPorId: ctx.userId,
      };
    }));

    // 9b. [§3.2] `ot_asignada` al mensajero de cada OT (RN-AL1, AV1: campana + push). `cantidad` = los documentos vivos
    //     de la OT, que son todos sus ítems: recién creados en `esperado`. Clave `ot_asignada:<otId>:<mensajeroId>`
    //     (RN-AL4): una réplica idempotente del envío no vuelve a correr esta transacción, y la clave cubre el resto.
    const documentosDeOt = new Map<string, number>();
    for (const d of conPar) {
      const ot = otDePar.get(`${d.organismoCodigo}|${d.proveedorLogisticaId}`)!;
      documentosDeOt.set(ot, (documentosDeOt.get(ot) ?? 0) + 1);
    }
    let pushPendientes = 0;
    for (const o of ots) {
      const r = await encolarAvisoLogistica(tx, {
        tipo: 'ot_asignada', clave: `ot_asignada:${o.id}:${o.mensajeroId}`, proveedorLogisticaId: o.proveedorLogisticaId,
        ref: { tipo: 'recogida_ot', id: o.id }, organismoCodigo: o.organismoCodigo, cantidad: documentosDeOt.get(o.id) ?? 0,
        usuarioIds: [o.mensajeroId],
      });
      pushPendientes += r.pushPendientes;
    }

    // 10. Traza: un evento por documento (sin cambio de estado: sigue `generado`).
    await insertarEventosRecogida(tx, conPar.map((d) => ({
      documentoId: d.documentoId, estadoAnterior: 'generado', estadoNuevo: 'generado', tipo: 'enviado_a_ot' as const,
      payload: { recogidaId: recogida.id, otId: otDePar.get(`${d.organismoCodigo}|${d.proveedorLogisticaId}`)! },
    })), ctx);

    const respuesta: EnvioRecogidaDto = {
      recogidaId: recogida.id, numero: Number(recogida.numero), enviadaEn: enviadaEn.toISOString(), enviados: conPar.length,
      ots: await otsDto(tx, inArray(flitoLogisticaRecogidaOts.id, ots.map((o) => o.id)), ctx.alcance, enviadaEn),
    };
    return { dto: respuesta, pushPendientes };
  });
  // RN-PD5: la patada, DESPUÉS del commit (el despacho no ve lo que aún no se confirmó). Nunca lanza.
  if (pushPendientes > 0) patearDespachoPush();
  return dto;
}
