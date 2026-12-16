// HU #14114 (Feature C2 #14092, Épica #13758, ADR-0030 C3a) — registrar traslado.
// HU #14122: destino `flit` (motivo activo + precio `logistica_flit`) y salida de FLIT
// (`destino: cliente` + `origen: flit`). El ciclo vive en `flito-logistica-traslados-ciclo.service.ts`.
// Épica #15021 (N1): el tramo nace en `crearTramo` (núcleo); FLIT → cliente cobra `logistica_flit_cliente`
// (ya no $0 en los viajes nuevos) y el cobro va una vez por trámite.
//
// En una transacción: bloquea el cliente (`FOR SHARE`) y las LT (`ORDER BY id FOR UPDATE`), exige trámite
// resuelto (C1.8) y valida lo propio del registro manual; el núcleo congela el precio, estampa el proveedor,
// crea traslado + líneas + acta y mueve las LT a `en_acta` con evento `destino_registrado`.

import { and, eq, inArray, sql } from 'drizzle-orm';
import { EstadoDocumentoLogistica, type MedioTramo } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { clients, flitoLogisticaDocumentos, flitoLogisticaEventos, flitoLogisticaTrasladoLts, flitoTramites } from '../../db/schema.js';
import { exigirTramiteResuelto, log, type DbOrTx, type LogisticaCtx } from './flito-logistica.base.js';
import { listarMotivosElegibles } from './flito-logistica-motivos.service.js';
import type { DestinoTraslado } from './flito-logistica-precios.js';
import { generarActaPdf } from './flito-logistica.acta-pdf.js';
import { direccionPredeterminadaDe } from './flito-logistica.direccion-entrega.js';
import { exigirMensajeroAsignable } from './flito-logistica.mensajeros.js';
import { crearTramo, exigirDocumentosGestionados } from './flito-logistica-traslados.nucleo.js';
import { companiaConLogisticaSql, tramiteGestionadoSql } from './flito-logistica.gestion.js';
import {
  CompaniaNoEncontradaTrasladoError, DatosInvalidosTrasladoError, LogisticaAutogestionadaTrasladoError,
  LtAjenaTrasladoError, LtEstadoNoAdmisibleError, LtNoEnFlitError, LtNoEncontradaTrasladoError, LtYaEnTrasladoError,
  MotivoLlegadaRequeridoError, TrasladoCompaniaMixtaError, TrasladoOrigenMixtoError,
} from './flito-logistica-traslados.errors.js';
import { COLUMNAS_TRAMITE_DE_DOCUMENTO, exigirDocumentosVivos } from '../../shared/tramite-vigente.js';

export interface LtEntradaTraslado { documentoId: string; motivoLlegadaId?: string; nota?: string }

export interface RegistrarTrasladoInput {
  companiaId: number;
  destino: DestinoTraslado;
  /** Solo se honra si `destino = 'cliente'`. Omitido = `origenDe` del estado de las LT. */
  origen?: 'organismo' | 'flit';
  lts: LtEntradaTraslado[];
  /** Fallback de cada LT cuando el destino es FLIT. En un viaje a cliente se ignora. */
  motivoLlegadaId?: string;
  mensajeroId?: number;
  /** Épica #15021 (§5.3). Omitido = `mensajero`. Correo y paquetería exigen transportadora y costo (y guía). */
  medio?: MedioTramo;
  transportadora?: string | null;
  guia?: string | null;
  costo?: number | null;
}

export interface TrasladoLtDto {
  documentoId: string;
  precio: number;
  tarifaVigenciaId: string | null;
  actaOrganismoPendiente: boolean;
  /** Null en un viaje a cliente: el motivo no se persiste. */
  motivoLlegadaId: string | null;
  motivoPorId: number | null;
  motivoEn: Date | null;
}

/** DTO de lectura: sin cédula (completa ni enmascarada). */
export interface TrasladoDetalle {
  id: string;
  companiaId: number;
  destino: DestinoTraslado;
  origen: 'organismo' | 'flit';
  estado: string;
  mensajeroId: number | null;
  actaId: string;
  documentos: number;
  lts: TrasladoLtDto[];
}

const ESTADOS_VIVOS = ['registrado', 'en_ruta', 'entregado'] as const;

function esUnicaViolada(e: unknown): boolean {
  const err = e as { code?: string; cause?: { code?: string } };
  return err?.code === '23505' || err?.cause?.code === '23505';
}

function origenDe(estado: string): 'organismo' | 'flit' {
  return estado === 'en_flit' ? 'flit' : 'organismo';
}

function admiteDestinoCliente(estado: string): boolean {
  return estado === EstadoDocumentoLogistica.CLASIFICADO || estado === 'en_flit';
}

/**
 * Viaje a cliente. `origen` omitido = el de hoy (`origenDe`). `origen: 'flit'` solo arma la salida
 * de FLIT: una LT que no está `en_flit` es 409, y no se come el viaje directo.
 */
function origenClienteDe(
  docs: Array<{ id: string; estado: string }>,
  pedido: 'organismo' | 'flit' | undefined,
): 'organismo' | 'flit' {
  if (pedido === 'flit') {
    const fuera = docs.filter((d) => d.estado !== 'en_flit').map((d) => d.id);
    if (fuera.length) throw new LtNoEnFlitError(fuera);
    return 'flit';
  }
  if (pedido === 'organismo') {
    const fuera = docs.filter((d) => d.estado !== EstadoDocumentoLogistica.CLASIFICADO).map((d) => d.id);
    if (fuera.length) throw new LtEstadoNoAdmisibleError(fuera);
    return 'organismo';
  }
  const fuera = docs.filter((d) => !admiteDestinoCliente(d.estado)).map((d) => d.id);
  if (fuera.length) throw new LtEstadoNoAdmisibleError(fuera);
  const origenes = new Set(docs.map((d) => origenDe(d.estado)));
  if (origenes.size !== 1) throw new TrasladoOrigenMixtoError();
  return [...origenes][0]!;
}

async function lineasVivas(tx: DbOrTx, ids: string[], destino: DestinoTraslado): Promise<string[]> {
  const vivos = await tx.select({ documentoId: flitoLogisticaTrasladoLts.documentoId })
    .from(flitoLogisticaTrasladoLts)
    .where(and(
      inArray(flitoLogisticaTrasladoLts.documentoId, ids),
      eq(flitoLogisticaTrasladoLts.destino, destino),
      inArray(flitoLogisticaTrasladoLts.estado, [...ESTADOS_VIVOS]),
    ));
  return vivos.map((v) => v.documentoId);
}

export async function registrarTraslado(input: RegistrarTrasladoInput, ctx: LogisticaCtx): Promise<TrasladoDetalle> {
  // El CHECK de ruta haría 500. El servicio lo rechaza antes de cualquier INSERT.
  if (input.destino === 'flit' && input.origen === 'flit') throw new DatosInvalidosTrasladoError();
  const ids = [...new Set(input.lts.map((l) => l.documentoId))].sort();
  const destino = input.destino;
  const ahora = new Date();
  const porEntrada = new Map(input.lts.map((l) => [l.documentoId, l]));

  try {
    const res = await db.transaction(async (tx) => {
      // HU #14346: cliente antes que licencias, `FOR SHARE` (ADR-0039 §6.3). El dueño y el proveedor vigente se comparan con este bloqueo.
      const [compania] = await tx.select({
        id: clients.id,
        nombre: clients.name,
        autogestionable: clients.logisticaAutogestionable,
        direccion: clients.address, // solo para el acta hacia FLIT
        contactoDoc: clients.document,
        proveedorId: clients.flitoProveedorLogisticaId,
      }).from(clients).where(eq(clients.id, input.companiaId)).limit(1).for('share');

      const docs = await tx.select({
        id: flitoLogisticaDocumentos.id,
        estado: flitoLogisticaDocumentos.estado,
        companiaId: flitoLogisticaDocumentos.companiaId,
        actaOrganismoPendiente: flitoLogisticaDocumentos.actaOrganismoPendiente,
        proveedorId: flitoLogisticaDocumentos.proveedorLogisticaId,
        tipo: flitoLogisticaDocumentos.tipo, // Épica #15021: orden del cobro (LT antes que placa)
        tramiteId: flitoLogisticaDocumentos.tramiteId, // Épica #15021: cobro una vez por trámite
        ...COLUMNAS_TRAMITE_DE_DOCUMENTO, // Épica #14707
      }).from(flitoLogisticaDocumentos)
        .where(inArray(flitoLogisticaDocumentos.id, ids))
        .orderBy(flitoLogisticaDocumentos.id)
        .for('update');

      const hallados = new Set(docs.map((d) => d.id));
      const faltan = ids.filter((i) => !hallados.has(i));
      if (faltan.length) throw new LtNoEncontradaTrasladoError(faltan);
      exigirDocumentosVivos(docs); // Épica #14707 (T): ninguna LT de un trámite muerto (409).

      await exigirTramiteResuelto(tx, ids);

      const ajenasCompania = docs.filter((d) => d.companiaId !== input.companiaId).map((d) => d.id);
      if (ajenasCompania.length) throw new TrasladoCompaniaMixtaError(ajenasCompania);

      // FLIT: el vivo corre ANTES que el estado, para que la LT ya llegada responda
      // LT_YA_EN_TRASLADO y no LT_ESTADO_NO_ADMISIBLE. Cliente: el orden de hoy (estado, luego vivo).
      let origen: 'organismo' | 'flit';
      if (destino === 'flit') {
        const vivos = await lineasVivas(tx, ids, destino);
        if (vivos.length) throw new LtYaEnTrasladoError(vivos);
        const fuera = docs.filter((d) => d.estado !== EstadoDocumentoLogistica.CLASIFICADO).map((d) => d.id);
        if (fuera.length) throw new LtEstadoNoAdmisibleError(fuera);
        origen = 'organismo';
      } else {
        origen = origenClienteDe(docs, input.origen);
      }

      if (!ctx.operaAjenas) {
        const propias = await tx.select({ id: flitoLogisticaEventos.documentoId }).from(flitoLogisticaEventos)
          .where(and(
            inArray(flitoLogisticaEventos.documentoId, ids),
            eq(flitoLogisticaEventos.actorId, ctx.userId),
            sql`${flitoLogisticaEventos.estadoAnterior} IS NULL`,
          ));
        const mias = new Set(propias.map((p) => p.id));
        if (ids.some((i) => !mias.has(i))) throw new LtAjenaTrasladoError();
      }

      if (!compania) throw new CompaniaNoEncontradaTrasladoError();
      await exigirDocumentosGestionados(tx, compania, ids); // ADR-0064: por trámite, no por compañía

      if (destino === 'cliente') {
        const vivos = await lineasVivas(tx, ids, destino);
        if (vivos.length) throw new LtYaEnTrasladoError(vivos);
      }

      const motivos = new Map<string, { id: string; nota: string | null }>();
      if (destino === 'flit') {
        // [P7] Épica #15021 (G3): el motivo del sistema no se elige a mano.
        const activos = new Set((await listarMotivosElegibles()).map((m) => m.id));
        for (const id of ids) {
          const entrada = porEntrada.get(id);
          const motivoId = entrada?.motivoLlegadaId ?? input.motivoLlegadaId;
          if (!motivoId || !activos.has(motivoId)) throw new MotivoLlegadaRequeridoError();
          const nota = entrada?.nota?.trim();
          motivos.set(id, { id: motivoId, nota: nota ? nota : null });
        }
      }

      // HU #14347 (R14): solo el elegido es asignación, y la valida el camino que ELIGE mensajero, no el núcleo.
      // Sin proveedor vigente no se mira: el núcleo responde PROVEEDOR_LOGISTICA_REQUERIDO.
      if (input.mensajeroId !== undefined && compania.proveedorId != null) {
        await exigirMensajeroAsignable(tx, input.mensajeroId, ctx.alcance, compania.proveedorId);
      }
      // ADR-0065 (R40): hacia el cliente, el acta copia la predeterminada activa de la libreta, como el cierre de la ruta; si no
      // hay, sale sin dirección y nunca cae a la de la ficha. Hacia FLIT sigue la de la ficha.
      const direccionEntrega = destino === 'cliente' ? await direccionPredeterminadaDe(tx, input.companiaId) : null;
      // Épica #15021: el núcleo congela el precio (FLIT → cliente cobra `logistica_flit_cliente`; sin vigencia,
      // 422 en el manual), estampa el proveedor vigente (validando el dueño de cada LT) y crea el tramo.
      const tramo = await crearTramo(tx, {
        companiaId: input.companiaId,
        compania: { nombre: compania.nombre, documento: compania.contactoDoc, proveedorId: compania.proveedorId },
        origen, destino, medio: input.medio ?? 'mensajero',
        documentos: docs.map((d) => ({ id: d.id, estado: d.estado, tipo: d.tipo, tramiteId: d.tramiteId, proveedorId: d.proveedorId })),
        // Sin elegir, el viaje queda a nombre de quien lo registra (se asigna al despachar).
        mensajeroId: input.mensajeroId ?? null, aNombreDeId: ctx.userId,
        evento: { origen: 'manual', ref: null },
        motivos, direccion: destino === 'cliente' ? null : compania.direccion,
        ...(direccionEntrega ? { direccionEntrega } : {}),
        costo: input.costo ?? null, transportadora: input.transportadora ?? null, guia: input.guia ?? null,
        estadoInicial: 'registrado', ahora,
      }, ctx);

      const lineaDe = new Map(tramo.lineas.map((l) => [l.documentoId, l]));
      return {
        id: tramo.trasladoId, companiaId: input.companiaId, destino, origen, estado: 'registrado',
        mensajeroId: tramo.mensajeroId, actaId: tramo.actaId, documentos: docs.length,
        lts: docs.map((d) => {
          const motivo = motivos.get(d.id);
          const linea = lineaDe.get(d.id);
          return {
            documentoId: d.id, precio: linea?.precio ?? 0, tarifaVigenciaId: linea?.tarifaVigenciaId ?? null,
            actaOrganismoPendiente: d.actaOrganismoPendiente,
            motivoLlegadaId: motivo?.id ?? null,
            motivoPorId: motivo ? ctx.userId : null,
            motivoEn: motivo ? ahora : null,
          };
        }),
      };
    });
    try { await generarActaPdf(res.actaId, ctx.req); }
    catch (e) { log.warn({ actaId: res.actaId, err: (e as Error).message }, 'no se pudo generar el PDF base del acta'); }
    return res;
  } catch (e) {
    if (esUnicaViolada(e)) throw new LtYaEnTrasladoError();
    throw e;
  }
}

/**
 * Adaptador de `POST /cerrar-lote` (ADR-0030 §3): equivale a registrar un viaje a cliente con
 * todas las LT `clasificado` de la compañía (si autogestiona, solo las de trámites agregados a la cuenta, ADR-0064: el
 * lote omite las demás). Se deprecia: la web nueva usa `POST /traslados`.
 */
export async function idsClasificadosDe(companiaId: number): Promise<string[]> {
  const filas = await db.select({ id: flitoLogisticaDocumentos.id }).from(flitoLogisticaDocumentos)
    .leftJoin(flitoTramites, eq(flitoTramites.id, flitoLogisticaDocumentos.tramiteId))
    .leftJoin(clients, eq(clients.id, flitoLogisticaDocumentos.companiaId))
    .where(and(
      eq(flitoLogisticaDocumentos.companiaId, companiaId),
      eq(flitoLogisticaDocumentos.estado, EstadoDocumentoLogistica.CLASIFICADO),
      tramiteGestionadoSql(),
      // Épica #14707 (TL): el lote omite las LT de un trámite muerto, sin 409.
      sql`NOT EXISTS (SELECT 1 FROM flito_tramites t WHERE t.id = ${flitoLogisticaDocumentos.tramiteId} AND t.estado = 'anulado')`,
    ));
  return filas.map((f) => f.id);
}

/** La compañía existe y tiene logística que gestionar: encendida, o con trámites agregados a la cuenta y logística pendiente (ADR-0064). */
export async function exigirCompaniaRegistrable(companiaId: number): Promise<void> {
  const [c] = await db.select({
    id: clients.id, autogestionable: clients.logisticaAutogestionable,
  }).from(clients).where(eq(clients.id, companiaId)).limit(1);
  if (!c) throw new CompaniaNoEncontradaTrasladoError();
  if (!c.autogestionable) return;
  const [conAgregados] = await db.select({ id: clients.id }).from(clients).where(and(eq(clients.id, companiaId), companiaConLogisticaSql())).limit(1);
  if (!conAgregados) throw new LogisticaAutogestionadaTrasladoError();
}
