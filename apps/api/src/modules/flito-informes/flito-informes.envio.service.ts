// Épica #14911 (ADR-0061, PR c1) — envío de un informe por correo (diseño §4.2–§4.3, D-c1, D-c3, D-c5).
//
// RN-INF-E1 · `enviarInforme`: solo desde `generado`, `enviado` (reenvío) o `error_envio` (reintento). `por_revisar`
//   → 409 `ESTADO_INVALIDO` (nada sale sin revisar, D-c1). Versión distinta → 409 `VERSION_DESACTUALIZADA`. Sin PDF →
//   404 `PDF_NO_DISPONIBLE`. Envío pendiente → 409 `ENVIO_EN_CURSO`. Sin SMTP → 503 `CORREO_NO_DISPONIBLE`;
//   sin remitente guardado → 503 `CORREO_SIN_REMITENTE` (ambos ANTES de abrir la transacción).
//   Todo lo demás dentro de una transacción con `SELECT … FOR UPDATE` del informe (serializa dos clics); el único
//   parcial de la 0356 es el cinturón. El asunto y el cuerpo se encolan LITERALES, tal como llegan (decisión del hilo:
//   el panel ya muestra el texto final; no se re-aplica la plantilla).
// RN-INF-E2 · Propuesta (`leerEnvio`): programación → último envío del informe → último envío al cliente (D-c3) →
//   plantilla; asunto y cuerpo con las variables ya sustituidas. Las direcciones solo salen de aquí (la ruta registra
//   `logPiiAccess`).
// RN-INF-E3 · `resumenEnvio`: la última fila del outbox, SIN direcciones (va en `InformeDetalle.envio`).
// RN-INF-E4 · Nunca se loguean direcciones, asunto ni cuerpo; `audit()` sin direcciones.
import type {
  CodigoErrorEnvioInforme, EnviarInformeBody, EnvioInformeDetalle, EnvioInformeResumen, EstadoInforme,
  PropuestaEnvioInforme, UltimoEnvioInforme,
} from '@operaciones/shared-types';
import { and, desc, eq, isNull, ne, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Request } from 'express';
import { db } from '../../db/client.js';
import { clients, flitoInformeOutbox, flitoInformeProgramaciones, flitoInformes, users } from '../../db/schema.js';
import { loggerFor } from '../../shared/logger.js';
import { audit } from '../../shared/middleware/audit.js';
import { correoDisponible, textosDePlantilla } from './flito-informes.correo.js';
import {
  ConflictoInformeError, CorreoNoDisponibleError, CorreoSinRemitenteError, EnvioEnCursoError, esUnicidad, InformeNoEncontradoError,
  PdfNoDisponibleError,
} from './flito-informes.errors.js';
import { drenarColaInformes } from './flito-informes.outbox.js';

const log = loggerFor('flito-informes.envio');

/** Estados desde los que se puede enviar (RN-INF-E1). */
export const ESTADOS_ENVIABLES: readonly EstadoInforme[] = ['generado', 'enviado', 'error_envio'];

const actualizador = alias(users, 'env_actualizador');

export interface FilaParaEnviar {
  id: string; estado: EstadoInforme; version: number; pdfStorageKey: string | null; actualizadoPorId: number | null;
  actualizadoPorNombre: string | null; actualizadoEn: Date;
}

/** Comprueba que el informe se puede encolar (pura). Lanza el error de dominio que toque. */
export function validarEnvio(f: FilaParaEnviar, body: Pick<EnviarInformeBody, 'version'>, hayPendiente: boolean): void {
  const cuerpo = (error: 'ESTADO_INVALIDO' | 'VERSION_DESACTUALIZADA') => new ConflictoInformeError({
    error, version: f.version, estado: f.estado,
    actualizadoPor: f.actualizadoPorId == null ? null : { id: f.actualizadoPorId, nombre: f.actualizadoPorNombre ?? '' },
    actualizadoEn: f.actualizadoEn.toISOString(),
  });
  if (!ESTADOS_ENVIABLES.includes(f.estado)) throw cuerpo('ESTADO_INVALIDO');
  if (f.version !== body.version) throw cuerpo('VERSION_DESACTUALIZADA');
  if (!f.pdfStorageKey) throw new PdfNoDisponibleError();
  if (hayPendiente) throw new EnvioEnCursoError();
}

type FilaOutbox = typeof flitoInformeOutbox.$inferSelect;

/** Fila del outbox → resumen sin direcciones. */
export function aResumenEnvio(o: FilaOutbox): EnvioInformeResumen {
  return {
    estado: o.estado, destinatarios: o.para.length + o.cc.length, version: o.informeVersion, intentos: o.intentos,
    proximoIntentoEn: o.estado === 'pendiente' ? o.proximoIntentoEn.toISOString() : null,
    errorCodigo: (o.errorCodigo as CodigoErrorEnvioInforme | null) ?? null,
    actualizadoEn: (o.enviadoEn ?? o.creadoEn).toISOString(),
  };
}

/** Acceso a datos propio. Objeto para que los tests lo sustituyan con `vi.spyOn`. */
export const repoEnvio = {
  /** Transacción de encolado: `FOR UPDATE` del informe → `decidir` (valida) → INSERT. */
  async encolar(
    id: string, decidir: (f: FilaParaEnviar, hayPendiente: boolean) => void,
    valores: { para: string[]; cc: string[]; asunto: string; cuerpo: string; usuarioId: number },
  ): Promise<FilaOutbox> {
    return db.transaction(async (tx) => {
      const [f] = await tx.select({
        id: flitoInformes.id, estado: flitoInformes.estado, version: flitoInformes.version,
        pdfStorageKey: flitoInformes.pdfStorageKey, actualizadoPorId: flitoInformes.actualizadoPorId,
        actualizadoPorNombre: actualizador.name, actualizadoEn: flitoInformes.actualizadoEn,
      }).from(flitoInformes)
        .leftJoin(actualizador, eq(actualizador.id, flitoInformes.actualizadoPorId))
        .where(eq(flitoInformes.id, id)).limit(1)
        .for('update', { of: flitoInformes });
      if (!f) throw new InformeNoEncontradoError();
      const [p] = await tx.select({ id: flitoInformeOutbox.id }).from(flitoInformeOutbox)
        .where(and(eq(flitoInformeOutbox.informeId, id), eq(flitoInformeOutbox.estado, 'pendiente'))).limit(1);
      decidir(f as FilaParaEnviar, Boolean(p));
      const [fila] = await tx.insert(flitoInformeOutbox).values({
        informeId: id, informeVersion: f.version, para: valores.para, cc: valores.cc, asunto: valores.asunto,
        cuerpo: valores.cuerpo, creadoPorId: valores.usuarioId,
      }).returning();
      return fila;
    });
  },
  async ultimaFila(informeId: string, soloTerminal = false): Promise<FilaOutbox | null> {
    const [f] = await db.select().from(flitoInformeOutbox)
      .where(soloTerminal
        ? and(eq(flitoInformeOutbox.informeId, informeId), ne(flitoInformeOutbox.estado, 'pendiente'))
        : eq(flitoInformeOutbox.informeId, informeId))
      .orderBy(desc(flitoInformeOutbox.creadoEn), desc(flitoInformeOutbox.id)).limit(1);
    return f ?? null;
  },
  async hayPendiente(informeId: string): Promise<boolean> {
    const [f] = await db.select({ id: flitoInformeOutbox.id }).from(flitoInformeOutbox)
      .where(and(eq(flitoInformeOutbox.informeId, informeId), eq(flitoInformeOutbox.estado, 'pendiente'))).limit(1);
    return Boolean(f);
  },
  async informe(id: string): Promise<{
    companiaId: number; cliente: string; periodoDesde: string; periodoHasta: string; programacionId: string | null;
  } | null> {
    const [f] = await db.select({
      companiaId: flitoInformes.companiaId, cliente: clients.name, periodoDesde: flitoInformes.periodoDesde,
      periodoHasta: flitoInformes.periodoHasta, programacionId: flitoInformes.programacionId,
    }).from(flitoInformes).innerJoin(clients, eq(clients.id, flitoInformes.companiaId))
      .where(eq(flitoInformes.id, id)).limit(1);
    return f ?? null;
  },
  async programacion(id: string): Promise<{ para: string[]; cc: string[]; asunto: string | null; cuerpo: string | null } | null> {
    const [f] = await db.select({
      para: flitoInformeProgramaciones.para, cc: flitoInformeProgramaciones.cc,
      asunto: flitoInformeProgramaciones.asuntoPlantilla, cuerpo: flitoInformeProgramaciones.cuerpoPlantilla,
    }).from(flitoInformeProgramaciones)
      .where(and(eq(flitoInformeProgramaciones.id, id), isNull(flitoInformeProgramaciones.eliminadoEn))).limit(1);
    return f ?? null;
  },
  /** D-c3: destinatarios del último envío bueno a la compañía (otro informe). */
  async ultimoEnvioCliente(companiaId: number, excepto: string): Promise<{ para: string[]; cc: string[] } | null> {
    const [f] = await db.select({ para: flitoInformes.ultimoPara, cc: flitoInformes.ultimoCc }).from(flitoInformes)
      .where(and(eq(flitoInformes.companiaId, companiaId), ne(flitoInformes.id, excepto),
        sql`cardinality(${flitoInformes.ultimoPara}) > 0`))
      .orderBy(sql`${flitoInformes.enviadoEn} DESC NULLS LAST`).limit(1);
    return f ?? null;
  },
};

/** `InformeDetalle.envio`: la última fila del outbox, sin direcciones. */
export async function resumenEnvio(informeId: string): Promise<EnvioInformeResumen | null> {
  const f = await repoEnvio.ultimaFila(informeId);
  return f ? aResumenEnvio(f) : null;
}

/** `GET /informes/:id/envio` → detalle + la compañía (para `logPiiAccess`). */
export async function leerEnvio(id: string): Promise<{ detalle: EnvioInformeDetalle; companiaId: number }> {
  const inf = await repoEnvio.informe(id);
  if (!inf) throw new InformeNoEncontradoError();
  const [enCurso, ult] = await Promise.all([repoEnvio.hayPendiente(id), repoEnvio.ultimaFila(id, true)]);
  const ultimo: UltimoEnvioInforme | null = ult ? {
    version: ult.informeVersion, para: ult.para, cc: ult.cc, estado: ult.estado === 'enviado' ? 'enviado' : 'error',
    enviadoEn: ult.enviadoEn ? ult.enviadoEn.toISOString() : null,
    errorCodigo: (ult.errorCodigo as CodigoErrorEnvioInforme | null) ?? null,
  } : null;
  const vars = { cliente: inf.cliente, desde: inf.periodoDesde, hasta: inf.periodoHasta };
  const porDefecto = textosDePlantilla({ asunto: null, cuerpo: null }, vars);

  let propuesta: PropuestaEnvioInforme | null = null;
  if (inf.programacionId) {
    const p = await repoEnvio.programacion(inf.programacionId);
    if (p && p.para.length) {
      propuesta = { para: p.para, cc: p.cc, ...textosDePlantilla({ asunto: p.asunto, cuerpo: p.cuerpo }, vars), fuente: 'programacion' };
    }
  }
  if (!propuesta && ult && ult.para.length) {
    // Reintento/reenvío: los mismos destinatarios y el mismo texto (si la retención no lo vació).
    propuesta = {
      para: ult.para, cc: ult.cc, asunto: ult.asunto || porDefecto.asunto, cuerpo: ult.cuerpo || porDefecto.cuerpo,
      fuente: 'ultimo_envio_informe',
    };
  }
  if (!propuesta) {
    const c = await repoEnvio.ultimoEnvioCliente(inf.companiaId, id);
    if (c) propuesta = { para: c.para, cc: c.cc, ...porDefecto, fuente: 'ultimo_envio_cliente' };
  }
  return {
    detalle: { enCurso, ultimo, propuesta: propuesta ?? { para: [], cc: [], ...porDefecto, fuente: 'plantilla' } },
    companiaId: inf.companiaId,
  };
}

/** `POST /informes/:id/enviar` → resumen del envío encolado. Lanza un drenaje inmediato sin esperarlo. */
export async function enviarInforme(id: string, body: EnviarInformeBody, req: Request): Promise<EnvioInformeResumen> {
  const correo = await correoDisponible();
  if (correo.codigo === 'sin_smtp') throw new CorreoNoDisponibleError();
  if (correo.codigo === 'sin_remitente') throw new CorreoSinRemitenteError();
  const usuarioId = req.user!.sub;
  let fila: FilaOutbox;
  try {
    fila = await repoEnvio.encolar(id, (f, pendiente) => validarEnvio(f, body, pendiente), {
      para: body.para, cc: body.cc, asunto: body.asunto, cuerpo: body.cuerpo, usuarioId,
    });
  } catch (err) {
    // Dos pods a la vez: el único parcial de la 0356 hace de cinturón.
    if (esUnicidad(err, 'uq_flito_informe_outbox_pendiente')) throw new EnvioEnCursoError();
    throw err;
  }
  const n = body.para.length + body.cc.length;
  await audit(req, {
    action: 'create', resource: 'flito_informe', resourceId: id,
    detail: `envío encolado: ${n} destinatarios, v${fila.informeVersion}`,
  });
  void drenarColaInformes().catch((e) => {
    log.error({ informeId: id, err: (e as Error)?.name }, 'drenaje tras envío manual falló');
  });
  return aResumenEnvio(fila);
}
