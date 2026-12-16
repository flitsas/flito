// Épica #14911 (ADR-0061, PR b) — generación de un informe (diseño §3.9). La firma ya sirve al cron de (c).
//
//   cliente (documento y nombre, Q-4) → modelo vivo → alcance de la concesión → rango (tope del motor: 24 meses)
//   → `consultarTableroCliente` → sin operación? (D-b2, 422) → `armarDatosInforme` (lista blanca, sin `porGestor`)
//   → hallazgos IA (solo si el modelo lleva la sección; nunca bloquea) → `estadoAlGenerar` → molde → PDF → S3
//   → INSERT con la instantánea del modelo.
//
// El id (`uuid`) se genera ANTES de subir el PDF; si el INSERT falla, el objeto se borra con mejor esfuerzo. El
// documento del cliente solo se usa para comprobar que existe: no viaja ni al informe, ni al PDF, ni a la IA, ni al log.
import { randomUUID } from 'node:crypto';
import type { CuerpoModeloInforme, InformeDetalle, OrigenInforme } from '@operaciones/shared-types';
import { and, eq, isNull } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { clients, flitoInformes } from '../../db/schema.js';
import { loggerFor } from '../../shared/logger.js';
import { companiasDeConcesion } from '../flito-jerarquia/flito-jerarquia.concesion-sql.js';
import { consultarTableroCliente, resolverRangoCliente } from '../flito-torre-cliente/flito-torre-cliente.tablero.service.js';
import { borrarPdfHuerfano } from './flito-informes.almacenamiento.js';
import { armarDatosInforme, sinOperacion } from './flito-informes.datos.js';
import {
  ClienteNoEncontradoError, ClienteSinDatosFiscalesError, InformeSinDatosError, TorreClienteNoDisponibleError,
} from './flito-informes.errors.js';
import { estadoAlGenerar } from './flito-informes.estado.js';
import { redactarHallazgos, type ResultadoHallazgos } from './flito-informes.hallazgos-ia.js';
import { modeloVigente } from './flito-informes.modelos.service.js';
import { obtenerInforme, renderizarYSubir } from './flito-informes.service.js';

const log = loggerFor('flito-informes');

export interface PedidoGenerarInforme {
  companiaId: number;
  modeloId: string;
  desde: string;
  hasta: string;
  origen: OrigenInforme;
  /** Solo `programado` (lo exige el CHECK `ck_flito_informes_programado`). */
  programacionId?: string | null;
  /** null = el cron. */
  usuarioId: number | null;
  /** Día de hoy en Bogotá (`YYYY-MM-DD`). */
  hoy: string;
}

/** Acceso a datos propio de la generación. Objeto para que los tests lo sustituyan con `vi.spyOn`. */
export const repoGenerar = {
  /** El cliente no borrado, con su nombre y si tiene documento (el documento NO sale de aquí). */
  async cliente(id: number): Promise<{ id: number; nombre: string; conDocumento: boolean } | null> {
    const [f] = await db.select({ id: clients.id, nombre: clients.name, documento: clients.document })
      .from(clients).where(and(eq(clients.id, id), isNull(clients.deletedAt))).limit(1);
    if (!f) return null;
    return { id: f.id, nombre: f.nombre, conDocumento: (f.documento ?? '').trim() !== '' };
  },
};

/** La instantánea que guarda el informe: solo el cuerpo del modelo (sin ids ni fechas). */
const snapshotDe = (m: CuerpoModeloInforme): CuerpoModeloInforme => ({
  nombre: m.nombre, secciones: [...m.secciones], indicadores: [...m.indicadores], requiereRevision: m.requiereRevision,
  permiteProgramacion: m.permiteProgramacion,
});

export async function generarInforme(p: PedidoGenerarInforme): Promise<InformeDetalle> {
  // El rango se valida ANTES de leer la base (400 sin consultas), como la ficha 360.
  const rango = resolverRangoCliente({ desde: p.desde, hasta: p.hasta }, p.hoy);
  const cliente = await repoGenerar.cliente(p.companiaId);
  if (!cliente) throw new ClienteNoEncontradoError();
  if (!cliente.conDocumento || cliente.nombre.trim() === '') throw new ClienteSinDatosFiscalesError();
  const modelo = snapshotDe(await modeloVigente(p.modeloId));

  const concesion = await companiasDeConcesion(p.companiaId);
  if (!concesion.companias.length) throw new ClienteNoEncontradoError();
  const alc = { clienteId: p.companiaId, esCabeza: concesion.esCabeza, companias: concesion.companias };
  const tablero = await consultarTableroCliente({ nombre: cliente.nombre, alc, rango, hoy: p.hoy });
  if (tablero.estado === 'sin_datos') throw new InformeSinDatosError();
  if (tablero.estado !== 'activa') throw new TorreClienteNoDisponibleError();
  if (sinOperacion(tablero.bloques)) throw new InformeSinDatosError();

  const generadoEn = new Date();
  const periodo = { desde: rango.desde, hasta: rango.hasta };
  const datos = armarDatosInforme({
    bloques: tablero.bloques,
    modelo,
    portada: { cliente: cliente.nombre, companias: concesion.companias.map((c) => c.nombre), periodo },
    periodo,
    armadoEn: generadoEn.toISOString(),
  });
  const hallazgos: ResultadoHallazgos = modelo.secciones.includes('hallazgos')
    ? await redactarHallazgos(datos)
    : { texto: '', origen: 'sin_ia' };
  const estado = estadoAlGenerar({ origen: p.origen, requiereRevision: modelo.requiereRevision });

  const id = randomUUID();
  const pdf = await renderizarYSubir(id, { modelo, datos, hallazgos: hallazgos.texto, generadoEn: generadoEn.toISOString() });
  try {
    await db.insert(flitoInformes).values({
      id, companiaId: p.companiaId, modeloId: p.modeloId, modeloSnapshot: modelo, periodoDesde: periodo.desde,
      periodoHasta: periodo.hasta, origen: p.origen, programacionId: p.origen === 'programado' ? (p.programacionId ?? null) : null,
      estado, datos, hallazgos: hallazgos.texto, hallazgosOrigen: hallazgos.origen, version: 1, pdfStorageKey: pdf.key,
      pdfSha256: pdf.sha256, generadoPorId: p.usuarioId, generadoEn, actualizadoPorId: p.usuarioId, actualizadoEn: generadoEn,
    });
  } catch (err) {
    const borrado = await borrarPdfHuerfano(pdf.key);
    log.error({ informeId: id, companiaId: p.companiaId, borrado, err: (err as Error)?.name }, 'informe: falló el INSERT tras subir el PDF');
    throw err;
  }
  log.info({ informeId: id, companiaId: p.companiaId, origen: p.origen, estado, hallazgos: hallazgos.origen }, 'informe generado');
  return obtenerInforme(id);
}
