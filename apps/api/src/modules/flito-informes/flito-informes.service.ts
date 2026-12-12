// Épica #14911 (ADR-0061, PR b) — lecturas y cambios de un informe ya generado (diseño §3.4 y §3.9).
//
// RN-INF-S1 · `buscar` filtra en el body (compañía, estado, modelo y fechas) con paginación. Las fechas van por el
//   PERIODO del informe (D-b7): entra si [periodo_desde, periodo_hasta] se solapa con [desde, hasta]. Devuelve
//   además `porRevisar` (N4): los `por_revisar` en total, sin filtros.
// RN-INF-S2 · `confirmar`: solo `por_revisar → generado` (`UPDATE … WHERE estado = 'por_revisar'`); si no, 409
//   `ESTADO_INVALIDO` con el estado vigente (N5). Se puede confirmar con los hallazgos vacíos (D-b3).
// RN-INF-S3 · `editarHallazgos`: control optimista por `version` (`UPDATE … WHERE version = :v`); si no coincide, 409
//   `VERSION_DESACTUALIZADA` con la versión actual, quién y cuándo (N5). Re-renderiza el PDF, `version + 1`,
//   `hallazgos_origen = 'editado'` y el estado NO cambia (D-b4: un `generado` sigue `generado`).
// RN-INF-S4 · Ni el texto de los hallazgos ni el body se loguean; `audit()` en confirmar y editar.
// RN-INF-S5 · (c) `editarHallazgos` con un envío pendiente → 409 `ENVIO_EN_CURSO` (y el `UPDATE` final lleva
//   `NOT EXISTS` del pendiente: no hay carrera con `enviar`). Editar un `enviado` o `error_envio` lo devuelve a
//   `generado` (versión nueva sin enviar, D-c4); `por_revisar` y `generado` no cambian. `obtenerInforme` suma `envio`
//   (la última fila del outbox, sin direcciones).
import type { Readable } from 'node:stream';
import {
  type BuscarInformesBody, type ClienteInforme, type CuerpoModeloInforme, type DatosInforme,
  type EstadoInforme, type InformeDetalle, type InformeResumen, type ListaClientesInforme, type OrigenHallazgosInforme,
  type OrigenInforme, type PaginaInformes, type UsuarioRefInforme,
} from '@operaciones/shared-types';
import { and, asc, count, desc, eq, gte, isNull, lte, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Request } from 'express';
import { db } from '../../db/client.js';
import { clients, flitoInformeOutbox, flitoInformes, users } from '../../db/schema.js';
import { audit } from '../../shared/middleware/audit.js';
import { listarClientesBase } from '../flito-clientes-360/flito-clientes-360.resumen.service.js';
import { borrarPdfHuerfano, leerPdf, subirPdf, type PdfSubido } from './flito-informes.almacenamiento.js';
import { repoEnvio, resumenEnvio } from './flito-informes.envio.service.js';
import {
  ConflictoInformeError, EnvioEnCursoError, InformeNoEncontradoError, PdfNoDisponibleError, type ConflictoInforme,
} from './flito-informes.errors.js';
import { renderizarPdf } from './flito-informes.render.js';
import { moldeInformeCliente, type EntradaMolde } from './moldes/informe-cliente.molde.js';

const generador = alias(users, 'inf_generador');
const confirmador = alias(users, 'inf_confirmador');
const actualizador = alias(users, 'inf_actualizador');

const refUsuario = (id: number | null, nombre: string | null): UsuarioRefInforme | null =>
  (id == null ? null : { id, nombre: nombre ?? '' });

const fecha = (d: Date | null): string | null => (d ? d.toISOString() : null);

// ── Clientes (paso «Cliente» y filtro de la lista) ──────────────────────────────────────────────────────────────

/** Acceso a datos propio. Objeto para que los tests lo sustituyan con `vi.spyOn`. */
export const repoInformes = {
  /** Ids de clientes activos no borrados con documento y nombre no vacíos (Q-4). El documento NO sale de aquí. */
  async idsConDatosFiscales(): Promise<Set<number>> {
    const filas = await db.select({ id: clients.id }).from(clients).where(and(
      isNull(clients.deletedAt), eq(clients.active, true),
      sql`btrim(coalesce(${clients.document}, '')) <> ''`, sql`btrim(${clients.name}) <> ''`,
    ));
    return new Set(filas.map((f) => f.id));
  },
};

/** `GET /clientes` (D-b5): clientes activos no borrados, con `datosFiscalesCompletos` y sin exponer el documento. */
export async function listarClientesInforme(): Promise<ListaClientesInforme> {
  const [base, completos] = await Promise.all([listarClientesBase(), repoInformes.idsConDatosFiscales()]);
  const clientes: ClienteInforme[] = base.map((c) => ({ id: c.id, nombre: c.nombre, datosFiscalesCompletos: completos.has(c.id) }));
  return { clientes };
}

// ── Lecturas ────────────────────────────────────────────────────────────────────────────────────────────────────

const columnasResumen = {
  id: flitoInformes.id, companiaId: flitoInformes.companiaId, companiaNombre: clients.name, modeloId: flitoInformes.modeloId,
  modeloSnapshot: flitoInformes.modeloSnapshot, periodoDesde: flitoInformes.periodoDesde, periodoHasta: flitoInformes.periodoHasta,
  origen: flitoInformes.origen, estado: flitoInformes.estado, version: flitoInformes.version, generadoEn: flitoInformes.generadoEn,
  generadoPorId: flitoInformes.generadoPorId, generadoPorNombre: generador.name, enviadoEn: flitoInformes.enviadoEn,
};

type FilaResumen = {
  id: string; companiaId: number; companiaNombre: string; modeloId: string | null; modeloSnapshot: CuerpoModeloInforme;
  periodoDesde: string; periodoHasta: string; origen: OrigenInforme; estado: EstadoInforme; version: number; generadoEn: Date;
  generadoPorId: number | null; generadoPorNombre: string | null; enviadoEn: Date | null;
};

const aResumen = (f: FilaResumen): InformeResumen => ({
  id: f.id,
  compania: { id: f.companiaId, nombre: f.companiaNombre },
  modelo: { id: f.modeloId, nombre: f.modeloSnapshot.nombre },
  periodo: { desde: f.periodoDesde, hasta: f.periodoHasta },
  origen: f.origen, estado: f.estado, version: f.version, generadoEn: f.generadoEn.toISOString(),
  generadoPor: refUsuario(f.generadoPorId, f.generadoPorNombre),
  enviadoEn: fecha(f.enviadoEn),
});

/** Condiciones del body (D-b7: solapamiento con el periodo del informe). */
export function filtrosBuscar(b: BuscarInformesBody): SQL | undefined {
  const c: SQL[] = [];
  if (b.companiaId !== undefined) c.push(eq(flitoInformes.companiaId, b.companiaId));
  if (b.estado !== undefined) c.push(eq(flitoInformes.estado, b.estado));
  if (b.modeloId !== undefined) c.push(eq(flitoInformes.modeloId, b.modeloId));
  if (b.desde !== undefined) c.push(gte(flitoInformes.periodoHasta, b.desde));
  if (b.hasta !== undefined) c.push(lte(flitoInformes.periodoDesde, b.hasta));
  return c.length ? and(...c) : undefined;
}

export async function buscarInformes(b: BuscarInformesBody): Promise<PaginaInformes> {
  const donde = filtrosBuscar(b);
  const [filas, [{ total }], [{ porRevisar }]] = await Promise.all([
    db.select(columnasResumen).from(flitoInformes)
      .innerJoin(clients, eq(clients.id, flitoInformes.companiaId))
      .leftJoin(generador, eq(generador.id, flitoInformes.generadoPorId))
      .where(donde)
      .orderBy(desc(flitoInformes.generadoEn), asc(flitoInformes.id))
      .limit(b.tamano).offset((b.pagina - 1) * b.tamano),
    db.select({ total: count() }).from(flitoInformes).where(donde),
    db.select({ porRevisar: count() }).from(flitoInformes).where(eq(flitoInformes.estado, 'por_revisar')),
  ]);
  return {
    items: (filas as FilaResumen[]).map(aResumen), total: Number(total), pagina: b.pagina, tamano: b.tamano,
    porRevisar: Number(porRevisar),
  };
}

interface FilaInforme extends FilaResumen {
  datos: DatosInforme; hallazgos: string; hallazgosOrigen: OrigenHallazgosInforme; confirmadoPorId: number | null;
  confirmadoPorNombre: string | null; confirmadoEn: Date | null; pdfStorageKey: string | null;
  actualizadoPorId: number | null; actualizadoPorNombre: string | null; actualizadoEn: Date; programacionId: string | null;
}

async function filaInforme(id: string): Promise<FilaInforme | null> {
  const [f] = await db.select({
    ...columnasResumen, datos: flitoInformes.datos, hallazgos: flitoInformes.hallazgos, hallazgosOrigen: flitoInformes.hallazgosOrigen,
    confirmadoPorId: flitoInformes.confirmadoPorId, confirmadoPorNombre: confirmador.name, confirmadoEn: flitoInformes.confirmadoEn,
    pdfStorageKey: flitoInformes.pdfStorageKey, actualizadoPorId: flitoInformes.actualizadoPorId,
    actualizadoPorNombre: actualizador.name, actualizadoEn: flitoInformes.actualizadoEn,
    programacionId: flitoInformes.programacionId,
  }).from(flitoInformes)
    .innerJoin(clients, eq(clients.id, flitoInformes.companiaId))
    .leftJoin(generador, eq(generador.id, flitoInformes.generadoPorId))
    .leftJoin(confirmador, eq(confirmador.id, flitoInformes.confirmadoPorId))
    .leftJoin(actualizador, eq(actualizador.id, flitoInformes.actualizadoPorId))
    .where(eq(flitoInformes.id, id)).limit(1);
  return (f as FilaInforme | undefined) ?? null;
}

/** D-c4: tras editar los hallazgos, un `enviado`/`error_envio` vuelve a `generado`; el resto no cambia (pura). */
export function estadoTrasEditar(estado: EstadoInforme): EstadoInforme {
  return estado === 'enviado' || estado === 'error_envio' ? 'generado' : estado;
}

const aDetalle = (f: FilaInforme, envio: InformeDetalle['envio'] = null): InformeDetalle => ({
  ...aResumen(f),
  modeloSnapshot: f.modeloSnapshot, datos: f.datos, hallazgos: f.hallazgos, hallazgosOrigen: f.hallazgosOrigen,
  confirmadoPor: refUsuario(f.confirmadoPorId, f.confirmadoPorNombre), confirmadoEn: fecha(f.confirmadoEn),
  pdfDisponible: f.pdfStorageKey != null,
  programacion: f.programacionId ? { id: f.programacionId } : null,
  envio,
});

const conflicto = (error: ConflictoInforme['error'], f: FilaInforme): ConflictoInformeError => new ConflictoInformeError({
  error, version: f.version, estado: f.estado, actualizadoPor: refUsuario(f.actualizadoPorId, f.actualizadoPorNombre),
  actualizadoEn: f.actualizadoEn.toISOString(),
});

export async function obtenerInforme(id: string): Promise<InformeDetalle> {
  const f = await filaInforme(id);
  if (!f) throw new InformeNoEncontradoError();
  return aDetalle(f, await resumenEnvio(id));
}

/** El PDF de la versión vigente, con un nombre de archivo opaco. */
export async function streamPdf(id: string): Promise<{ stream: Readable; nombreArchivo: string }> {
  const [f] = await db.select({ key: flitoInformes.pdfStorageKey }).from(flitoInformes).where(eq(flitoInformes.id, id)).limit(1);
  if (!f) throw new InformeNoEncontradoError();
  if (!f.key) throw new PdfNoDisponibleError();
  return { stream: await leerPdf(f.key), nombreArchivo: `informe-${id}.pdf` };
}

// ── Cambios ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** Molde → PDF → S3. Lo usan generar y editar hallazgos. */
export async function renderizarYSubir(informeId: string, entrada: EntradaMolde): Promise<PdfSubido> {
  const pdf = await renderizarPdf(moldeInformeCliente(entrada));
  return subirPdf(informeId, pdf);
}

export async function confirmarInforme(id: string, req: Request): Promise<InformeDetalle> {
  const ahora = new Date();
  const usuarioId = req.user!.sub;
  const [hecho] = await db.update(flitoInformes)
    .set({ estado: 'generado', confirmadoPorId: usuarioId, confirmadoEn: ahora, actualizadoPorId: usuarioId, actualizadoEn: ahora })
    .where(and(eq(flitoInformes.id, id), eq(flitoInformes.estado, 'por_revisar')))
    .returning({ id: flitoInformes.id });
  const f = await filaInforme(id);
  if (!f) throw new InformeNoEncontradoError();
  if (!hecho) throw conflicto('ESTADO_INVALIDO', f);
  await audit(req, { action: 'update', resource: 'flito_informe', resourceId: id, detail: 'confirmar: por_revisar → generado' });
  return aDetalle(f, await resumenEnvio(id));
}

export async function editarHallazgos(id: string, body: { version: number; hallazgos: string }, req: Request): Promise<InformeDetalle> {
  const actual = await filaInforme(id);
  if (!actual) throw new InformeNoEncontradoError();
  if (actual.version !== body.version) throw conflicto('VERSION_DESACTUALIZADA', actual);
  if (await repoEnvio.hayPendiente(id)) throw new EnvioEnCursoError();

  const hallazgos = body.hallazgos.trim();
  const pdf = await renderizarYSubir(id, {
    modelo: actual.modeloSnapshot, datos: actual.datos, hallazgos, generadoEn: actual.generadoEn.toISOString(),
  });
  const ahora = new Date();
  const usuarioId = req.user!.sub;
  const [hecho] = await db.update(flitoInformes)
    .set({
      hallazgos, hallazgosOrigen: 'editado', version: sql`${flitoInformes.version} + 1`, pdfStorageKey: pdf.key,
      pdfSha256: pdf.sha256, actualizadoPorId: usuarioId, actualizadoEn: ahora,
      // D-c4: `enviado`/`error_envio` → `generado` (espejo SQL de `estadoTrasEditar`).
      estado: sql`CASE WHEN ${flitoInformes.estado} IN ('enviado','error_envio') THEN 'generado' ELSE ${flitoInformes.estado} END`,
    })
    .where(and(eq(flitoInformes.id, id), eq(flitoInformes.version, body.version), sql`NOT EXISTS (
      SELECT 1 FROM ${flitoInformeOutbox} o WHERE o.informe_id = ${flitoInformes.id} AND o.estado = 'pendiente')`))
    .returning({ version: flitoInformes.version });
  if (!hecho) {
    // Otra persona guardó (o encoló un envío) mientras se renderizaba: el PDF recién subido no es de nadie.
    await borrarPdfHuerfano(pdf.key);
    if (await repoEnvio.hayPendiente(id)) throw new EnvioEnCursoError();
    const f = await filaInforme(id);
    if (!f) throw new InformeNoEncontradoError();
    throw conflicto('VERSION_DESACTUALIZADA', f);
  }
  await audit(req, { action: 'update', resource: 'flito_informe', resourceId: id, detail: `hallazgos editados: v${hecho.version}` });
  return obtenerInforme(id);
}
