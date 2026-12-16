// Épica #15021 (ADR-0062 L1; diseño §3.7) — Acciones en lote sobre lo seleccionado en «Hoy»: «Lo gestiona el cliente»
// (`in_house`), «Llega por correo» (`por_correo`) y «Volver a pendientes» (`volver_a_pendientes`). «Quitar de hoy» ya
// no existe.
//
// Se aplica lo que se puede y lo demás vuelve como omitido, con su motivo (ADR-0062 L1). El envío NO sigue esta regla
// (es todo o nada, §3.6). El lote no toca OT ni ítems: sacar un documento de una OT es la devolución.
//
// Transacción (§3.7, orden de §3.12): candado del pool → clasificación con el pool (SIN la ventana de 30 días: «Lo
// gestiona el cliente» se deshace mientras el documento siga pendiente) → materialización de las aplicables
// (`asegurarDocumentos`: compañías `FOR SHARE` antes que documentos) → documentos `ORDER BY id FOR UPDATE` → nueva
// verificación bajo bloqueo (el escaneo no toma el candado: lo que movió pasa a `no_pendiente`) → aplicar → un evento
// por documento. El `audit()` (acción, conteos e ids, sin placas) lo deja la ruta.
import { and, inArray, isNull } from 'drizzle-orm';
import {
  CODIGO_MOTIVO_REQUERIDO,
  type AccionDocumentosCuerpo, type AccionDocumentosRecogida, type AccionDocumentosRespuesta, type DocumentoOmitido,
  type LlaveDocumento, type MotivoOmision,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoLogisticaDocumentos, flitoLogisticaRecogidaExclusiones } from '../../db/schema.js';
import { LogisticaError, type LogisticaCtx } from './flito-logistica.base.js';
import { asegurarDocumentos, claveDocumento, llavesUnicas } from './flito-logistica.elegibilidad.js';
import {
  bloquearDocumentos, estadoRecogidaDe, insertarEventosRecogida, tomarCandadoPool, type EventoRecogida,
} from './flito-logistica-recogida.comun.js';
import { clasificarLlaves, type DocumentoPool } from './flito-logistica-recogida.pool.js';

const E = flitoLogisticaRecogidaExclusiones;
const D = flitoLogisticaDocumentos;

/**
 * La matriz de §3.7 (pura): por qué la acción NO aplica a un documento del pool (`null` = sí aplica). Lo que no está en
 * el pool (recogido, trámite no vigente o desconocido) es `no_pendiente`.
 */
export function omisionDeAccion(accion: AccionDocumentosRecogida, d: DocumentoPool | undefined): MotivoOmision | null {
  if (!d) return 'no_pendiente';
  const volver = accion === 'volver_a_pendientes';
  switch (d.situacion) {
    case 'por_enviar': return volver ? 'sin_exclusion' : null;
    case 'en_ot': return 'en_ot';
    case 'in_house': return volver ? null : 'ya_excluido';
    case 'por_correo':
      // Con exclusión: se deshace con «Volver a pendientes». Derivada (organismo fuera de ruta): no hay qué revertir, y
      // pasarla a in-house sí aplica.
      if (d.exclusion) return volver ? null : 'ya_excluido';
      return accion === 'in_house' ? null : volver ? 'organismo_fuera_de_ruta' : 'ya_excluido';
    case 'bloqueado':
      if (volver) return 'sin_exclusion';
      return d.bloqueo === 'sin_organismo' ? 'sin_datos' : null;
  }
}

/** `POST /recogida/documentos/acciones`. 200 con `{ aplicados, omitidos }`. */
export async function aplicarAccionDocumentos(cuerpo: AccionDocumentosCuerpo, ctx: LogisticaCtx): Promise<AccionDocumentosRespuesta> {
  const { accion } = cuerpo;
  const llaves = llavesUnicas(cuerpo.documentos);
  const motivo = cuerpo.motivo?.trim() || null;
  const volver = accion === 'volver_a_pendientes';
  // La ruta ya respondió 400 `MOTIVO_REQUERIDO`; esto protege a cualquier otro llamador.
  if (!volver && !motivo) throw new LogisticaError('El motivo es obligatorio', 400, undefined, CODIGO_MOTIVO_REQUERIDO);

  return db.transaction(async (tx) => {
    await tomarCandadoPool(tx);
    const pool = await clasificarLlaves(tx, llaves);
    const omitidos = new Map<string, DocumentoOmitido>();
    const omitir = (l: LlaveDocumento, m: MotivoOmision) => omitidos.set(claveDocumento(l), { ...l, motivo: m });
    for (const l of llaves) {
      const m = omisionDeAccion(accion, pool.get(claveDocumento(l)));
      if (m) omitir(l, m);
    }
    const aplicables = llaves.filter((l) => !omitidos.has(claveDocumento(l)));

    // Materialización: in-house y por correo pueden caer sobre un documento aún no materializado. «Volver» solo aplica
    // a una exclusión o a `gestion_cliente`, que ya tienen documento.
    const docDe = new Map<string, string>();
    if (volver) {
      for (const l of aplicables) {
        const id = pool.get(claveDocumento(l))?.documentoId;
        if (id) docDe.set(claveDocumento(l), id); else omitir(l, 'sin_exclusion');
      }
    } else if (aplicables.length) {
      const { ids, sinDatos } = await asegurarDocumentos(tx, aplicables);
      for (const l of sinDatos) omitir(l, 'sin_datos');
      for (const l of aplicables) {
        const id = ids.get(claveDocumento(l));
        if (id) docDe.set(claveDocumento(l), id);
      }
    }

    // Bloqueo y nueva verificación bajo bloqueo.
    const bloqueados = await bloquearDocumentos(tx, [...docDe.values()]);
    const estado = await estadoRecogidaDe(tx, [...bloqueados.keys()]);
    const finales: Array<{ llave: LlaveDocumento; documentoId: string; estadoAnterior: string }> = [];
    for (const l of aplicables) {
      const k = claveDocumento(l);
      if (omitidos.has(k)) continue;
      const id = docDe.get(k);
      const d = id ? bloqueados.get(id) : undefined;
      if (!id || !d) { omitir(l, 'no_pendiente'); continue; }
      if (estado.enOt.has(id)) { omitir(l, 'en_ot'); continue; }
      const viva = estado.exclusionViva.get(id);
      if (volver) {
        if (d.estado !== 'generado' && d.estado !== 'gestion_cliente') { omitir(l, 'no_pendiente'); continue; }
        if (!viva && d.estado !== 'gestion_cliente') { omitir(l, 'sin_exclusion'); continue; }
      } else {
        if (viva || d.estado === 'gestion_cliente') { omitir(l, 'ya_excluido'); continue; }
        if (d.estado !== 'generado') { omitir(l, 'no_pendiente'); continue; }
      }
      finales.push({ llave: l, documentoId: id, estadoAnterior: d.estado });
    }

    const ids = finales.map((f) => f.documentoId);
    const eventos: EventoRecogida[] = [];
    if (ids.length && !volver) {
      const tipo = accion as 'in_house' | 'por_correo';
      const creadas = await tx.insert(E).values(ids.map((documentoId) => ({ documentoId, tipo, motivo: motivo!, creadoPorId: ctx.userId })))
        .returning({ id: E.id, documentoId: E.documentoId });
      const exclusionDe = new Map(creadas.map((c) => [c.documentoId, c.id]));
      // «Lo gestiona el cliente»: el documento pasa a `gestion_cliente` y apaga `acta_organismo_pendiente` (no se hará acta
      // al organismo). «Por correo» solo deja la exclusión: el documento sigue `generado`.
      if (tipo === 'in_house') {
        await tx.update(D).set({ estado: 'gestion_cliente', actaOrganismoPendiente: false, motivo, updatedAt: new Date() }).where(inArray(D.id, ids));
      }
      for (const f of finales) {
        eventos.push({
          documentoId: f.documentoId, estadoAnterior: f.estadoAnterior, estadoNuevo: tipo === 'in_house' ? 'gestion_cliente' : f.estadoAnterior,
          tipo: 'exclusion_creada', motivo, payload: { exclusionId: exclusionDe.get(f.documentoId) ?? null, tipo },
        });
      }
    } else if (ids.length) {
      const vivas = ids.flatMap((id) => { const v = estado.exclusionViva.get(id); return v ? [v.id] : []; });
      if (vivas.length) {
        await tx.update(E).set({ revertidaEn: new Date(), revertidaPorId: ctx.userId, motivoReversion: motivo })
          .where(and(inArray(E.id, vivas), isNull(E.revertidaEn)));
      }
      // Desde `gestion_cliente`: vuelve a `generado` y a esperar el acta al organismo.
      const desdeCliente = finales.filter((f) => f.estadoAnterior === 'gestion_cliente').map((f) => f.documentoId);
      if (desdeCliente.length) {
        await tx.update(D).set({ estado: 'generado', actaOrganismoPendiente: true, motivo, updatedAt: new Date() }).where(inArray(D.id, desdeCliente));
      }
      for (const f of finales) {
        const v = estado.exclusionViva.get(f.documentoId);
        eventos.push({
          documentoId: f.documentoId, estadoAnterior: f.estadoAnterior, estadoNuevo: 'generado', tipo: 'exclusion_revertida', motivo,
          payload: { exclusionId: v?.id ?? null, tipo: v?.tipo ?? 'in_house' },
        });
      }
    }
    await insertarEventosRecogida(tx, eventos, ctx);

    // Omitidos en el orden en que llegaron.
    return { aplicados: finales.length, omitidos: llaves.flatMap((l) => omitidos.get(claveDocumento(l)) ?? []) };
  });
}
