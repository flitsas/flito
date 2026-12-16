// Épica #14911 (ADR-0061, PR c1) — programaciones de informes (diseño §4.2, D-c6, D-c7, D-c12, N-c2).
//
// RN-INF-P1 · Crear: cliente existente (404) con documento y nombre (422 `CLIENTE_SIN_DATOS_FISCALES`, D-c7); modelo
//   existente (404) vigente y con `permiteProgramacion` (422 `MODELO_NO_PROGRAMABLE`). Sin duplicados vivos de cliente +
//   modelo + frecuencia (409 `PROGRAMACION_DUPLICADA`, índice único parcial de la 0356, D-c6).
// RN-INF-P2 · No retroactiva (D-c12): `vigente_desde = ahora` al crear, al cambiar frecuencia, día u hora y al
//   reactivarla. Reasignar el modelo es la salida de «Sin modelo válido»; el modelo se valida si cambia o si la
//   programación queda activa (pausar una sin modelo válido se permite).
// RN-INF-P3 · Borrado lógico (`eliminado_en`); los informes ya generados conservan su `programacion_id`.
// RN-INF-P4 · `buscar` no devuelve direcciones (solo cuántas); `obtener` sí (la ruta registra `logPiiAccess`).
//   `requierenAtencion` (N-c2, UX §18.3): activas cuyo modelo no es válido o cuyo último resultado pide acción
//   (`sin_modelo`, `cliente_sin_datos_fiscales`, `cliente_no_disponible`, `cortes_omitidos`), SIN filtros.
// RN-INF-P5 · `audit()` en cada mutación, sin direcciones ni textos.
import type {
  ActualizarProgramacionInformeBody, BuscarProgramacionesBody, CuerpoProgramacionInforme, PaginaProgramaciones,
  ProgramacionInforme, ProgramacionInformeResumen, ResultadoCorteInforme,
} from '@operaciones/shared-types';
import { and, asc, count, eq, isNull, sql, type SQL } from 'drizzle-orm';
import type { Request } from 'express';
import { db } from '../../db/client.js';
import { clients, flitoInformeModelos, flitoInformeProgramaciones as P } from '../../db/schema.js';
import { audit } from '../../shared/middleware/audit.js';
import { isoBogota, proximoCorte } from './flito-informes.cortes.js';
import {
  ClienteNoEncontradoError, ClienteSinDatosFiscalesError, esUnicidad, ModeloNoEncontradoError, ModeloNoProgramableError,
  ProgramacionDuplicadaError, ProgramacionNoEncontradaError,
} from './flito-informes.errors.js';
import { repoGenerar } from './flito-informes.generar.service.js';

/** Resultados del último corte que piden que alguien corrija algo (UX §18.3, N-c2). */
export const RESULTADOS_QUE_PIDEN_ACCION: readonly ResultadoCorteInforme[] = [
  'sin_modelo', 'cliente_sin_datos_fiscales', 'cliente_no_disponible', 'cortes_omitidos',
];

const modeloValidoSql = sql<boolean>`(${flitoInformeModelos.eliminadoEn} IS NULL AND ${flitoInformeModelos.permiteProgramacion})`;

/** N-c2: activas y vivas cuyo modelo no es válido o cuyo último resultado pide acción (sin filtros de la búsqueda). */
export const condicionAtencion = (): SQL | undefined => and(isNull(P.eliminadoEn), eq(P.activa, true),
  sql`(NOT ${modeloValidoSql} OR ${P.ultimoResultado} IN (${sql.join(RESULTADOS_QUE_PIDEN_ACCION.map((r) => sql`${r}`), sql`, `)}))`);

const columnas = {
  id: P.id, companiaId: P.companiaId, companiaNombre: clients.name, modeloId: P.modeloId, modeloNombre: flitoInformeModelos.nombre,
  modeloValido: modeloValidoSql, frecuencia: P.frecuencia, diaDelMes: P.diaDelMes, hora: P.hora, activa: P.activa,
  para: P.para, cc: P.cc, asunto: P.asuntoPlantilla, cuerpo: P.cuerpoPlantilla, ultimoCorteEn: P.ultimoCorteEn,
  ultimoResultado: P.ultimoResultado, vigenteDesde: P.vigenteDesde, creadoEn: P.creadoEn, actualizadoEn: P.actualizadoEn,
  ultimoInformeId: sql<string | null>`(SELECT i.id FROM flito_informes i WHERE i.origen = 'programado' AND i.programacion_id = ${P.id}
    ORDER BY i.generado_en DESC LIMIT 1)`,
};

export interface FilaProgramacion {
  id: string; companiaId: number; companiaNombre: string; modeloId: string; modeloNombre: string; modeloValido: boolean;
  frecuencia: ProgramacionInforme['frecuencia']; diaDelMes: number | null; hora: number; activa: boolean; para: string[];
  cc: string[]; asunto: string | null; cuerpo: string | null; ultimoCorteEn: Date | null; ultimoResultado: string | null;
  vigenteDesde: Date; creadoEn: Date; actualizadoEn: Date; ultimoInformeId: string | null;
}

/** Fila → resumen sin direcciones (pura). `proximoCorte` = null si está pausada o sin modelo válido. */
export function aResumenProgramacion(f: FilaProgramacion, ahora: Date): ProgramacionInformeResumen {
  const desde = new Date(Math.max(ahora.getTime(), f.vigenteDesde.getTime(), f.ultimoCorteEn?.getTime() ?? 0));
  const prox = f.activa && f.modeloValido ? proximoCorte({ frecuencia: f.frecuencia, diaDelMes: f.diaDelMes, hora: f.hora }, desde) : null;
  return {
    id: f.id, compania: { id: f.companiaId, nombre: f.companiaNombre },
    modelo: { id: f.modeloId, nombre: f.modeloNombre, valido: Boolean(f.modeloValido) },
    frecuencia: f.frecuencia, diaDelMes: f.diaDelMes, hora: f.hora, activa: f.activa, destinatarios: f.para.length + f.cc.length,
    proximoCorte: prox ? { disparo: isoBogota(prox.disparo), desde: prox.desde, hasta: prox.hasta } : null,
    ultimoCorteEn: f.ultimoCorteEn ? f.ultimoCorteEn.toISOString() : null,
    ultimoResultado: (f.ultimoResultado as ResultadoCorteInforme | null) ?? null,
    ultimoInformeId: f.ultimoInformeId ?? null,
    vigenteDesde: f.vigenteDesde.toISOString(), creadoEn: f.creadoEn.toISOString(), actualizadoEn: f.actualizadoEn.toISOString(),
  };
}

const aProgramacion = (f: FilaProgramacion, ahora: Date): ProgramacionInforme => ({
  ...aResumenProgramacion(f, ahora), para: f.para, cc: f.cc, asunto: f.asunto ?? '', cuerpo: f.cuerpo ?? '',
});

/** ¿Cambia el horario (D-c12) o se reactiva? Entonces `vigente_desde = ahora`. Pura. */
export function reiniciaVigencia(
  antes: Pick<FilaProgramacion, 'frecuencia' | 'diaDelMes' | 'hora' | 'activa'>,
  despues: Pick<ActualizarProgramacionInformeBody, 'frecuencia' | 'diaDelMes' | 'hora' | 'activa'>,
): boolean {
  return antes.frecuencia !== despues.frecuencia || antes.diaDelMes !== despues.diaDelMes || antes.hora !== despues.hora
    || (!antes.activa && despues.activa);
}

/** Acceso a datos propio. Objeto para que los tests lo sustituyan con `vi.spyOn`. */
export const repoProgramaciones = {
  async buscar(b: BuscarProgramacionesBody): Promise<{ filas: FilaProgramacion[]; total: number; requierenAtencion: number }> {
    const c: SQL[] = [isNull(P.eliminadoEn)];
    if (b.companiaId !== undefined) c.push(eq(P.companiaId, b.companiaId));
    if (b.modeloId !== undefined) c.push(eq(P.modeloId, b.modeloId));
    if (b.activa !== undefined) c.push(eq(P.activa, b.activa));
    const donde = and(...c);
    const [filas, [{ total }], [{ requierenAtencion }]] = await Promise.all([
      db.select(columnas).from(P)
        .innerJoin(clients, eq(clients.id, P.companiaId))
        .innerJoin(flitoInformeModelos, eq(flitoInformeModelos.id, P.modeloId))
        .where(donde).orderBy(asc(clients.name), asc(P.id))
        .limit(b.tamano).offset((b.pagina - 1) * b.tamano),
      db.select({ total: count() }).from(P).where(donde),
      db.select({ requierenAtencion: count() }).from(P)
        .innerJoin(flitoInformeModelos, eq(flitoInformeModelos.id, P.modeloId)).where(condicionAtencion()),
    ]);
    return { filas: filas as FilaProgramacion[], total: Number(total), requierenAtencion: Number(requierenAtencion) };
  },
  async obtener(id: string): Promise<FilaProgramacion | null> {
    const [f] = await db.select(columnas).from(P)
      .innerJoin(clients, eq(clients.id, P.companiaId))
      .innerJoin(flitoInformeModelos, eq(flitoInformeModelos.id, P.modeloId))
      .where(and(eq(P.id, id), isNull(P.eliminadoEn))).limit(1);
    return (f as FilaProgramacion | undefined) ?? null;
  },
  async modelo(id: string): Promise<{ eliminado: boolean; permiteProgramacion: boolean } | null> {
    const [m] = await db.select({ eliminadoEn: flitoInformeModelos.eliminadoEn, permite: flitoInformeModelos.permiteProgramacion })
      .from(flitoInformeModelos).where(eq(flitoInformeModelos.id, id)).limit(1);
    return m ? { eliminado: m.eliminadoEn != null, permiteProgramacion: m.permite } : null;
  },
  async insertar(v: typeof P.$inferInsert): Promise<string> {
    const [f] = await db.insert(P).values(v).returning({ id: P.id });
    return f.id;
  },
  async actualizar(id: string, v: Partial<typeof P.$inferInsert>): Promise<boolean> {
    const [f] = await db.update(P).set(v).where(and(eq(P.id, id), isNull(P.eliminadoEn))).returning({ id: P.id });
    return Boolean(f);
  },
};

/** 404 si no existe; 422 si está eliminado o no permite programación. */
async function validarModelo(id: string): Promise<void> {
  const m = await repoProgramaciones.modelo(id);
  if (!m) throw new ModeloNoEncontradoError();
  if (m.eliminado || !m.permiteProgramacion) throw new ModeloNoProgramableError();
}

const conDuplicado = async <T>(fn: () => Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (err) {
    if (esUnicidad(err, 'uq_flito_informe_programaciones_unica')) throw new ProgramacionDuplicadaError();
    throw err;
  }
};

export async function buscarProgramaciones(b: BuscarProgramacionesBody, ahora = new Date()): Promise<PaginaProgramaciones> {
  const r = await repoProgramaciones.buscar(b);
  return {
    items: r.filas.map((f) => aResumenProgramacion(f, ahora)), total: r.total, pagina: b.pagina, tamano: b.tamano,
    requierenAtencion: r.requierenAtencion,
  };
}

/** `GET /programaciones/:id` → la programación (con direcciones) + la compañía (para `logPiiAccess`). */
export async function obtenerProgramacion(id: string): Promise<{ programacion: ProgramacionInforme; companiaId: number }> {
  const f = await repoProgramaciones.obtener(id);
  if (!f) throw new ProgramacionNoEncontradaError();
  return { programacion: aProgramacion(f, new Date()), companiaId: f.companiaId };
}

export async function crearProgramacion(b: CuerpoProgramacionInforme, req: Request): Promise<ProgramacionInforme> {
  const cliente = await repoGenerar.cliente(b.companiaId);
  if (!cliente) throw new ClienteNoEncontradoError();
  if (!cliente.conDocumento || cliente.nombre.trim() === '') throw new ClienteSinDatosFiscalesError();
  await validarModelo(b.modeloId);
  const ahora = new Date();
  const usuarioId = req.user!.sub;
  const id = await conDuplicado(() => repoProgramaciones.insertar({
    companiaId: b.companiaId, modeloId: b.modeloId, frecuencia: b.frecuencia, diaDelMes: b.diaDelMes, hora: b.hora,
    activa: b.activa, para: b.para, cc: b.cc, asuntoPlantilla: b.asunto, cuerpoPlantilla: b.cuerpo, vigenteDesde: ahora,
    creadoPorId: usuarioId, creadoEn: ahora, actualizadoPorId: usuarioId, actualizadoEn: ahora,
  }));
  await audit(req, {
    action: 'create', resource: 'flito_informe_programacion', resourceId: id,
    detail: `programación creada: ${b.frecuencia}, compañía ${b.companiaId}`,
  });
  return (await obtenerProgramacion(id)).programacion;
}

export async function actualizarProgramacion(id: string, b: ActualizarProgramacionInformeBody, req: Request): Promise<ProgramacionInforme> {
  const antes = await repoProgramaciones.obtener(id);
  if (!antes) throw new ProgramacionNoEncontradaError();
  if (b.modeloId !== antes.modeloId || b.activa) await validarModelo(b.modeloId);
  const ahora = new Date();
  const reinicia = reiniciaVigencia(antes, b);
  const hecho = await conDuplicado(() => repoProgramaciones.actualizar(id, {
    modeloId: b.modeloId, frecuencia: b.frecuencia, diaDelMes: b.diaDelMes, hora: b.hora, activa: b.activa, para: b.para,
    cc: b.cc, asuntoPlantilla: b.asunto, cuerpoPlantilla: b.cuerpo, actualizadoPorId: req.user!.sub, actualizadoEn: ahora,
    ...(reinicia ? { vigenteDesde: ahora } : {}),
  }));
  if (!hecho) throw new ProgramacionNoEncontradaError();
  await audit(req, {
    action: 'update', resource: 'flito_informe_programacion', resourceId: id,
    detail: `programación actualizada${reinicia ? ' (vigencia reiniciada)' : ''}`,
  });
  return (await obtenerProgramacion(id)).programacion;
}

export async function borrarProgramacion(id: string, req: Request): Promise<void> {
  const ahora = new Date();
  const hecho = await repoProgramaciones.actualizar(id, { eliminadoEn: ahora, eliminadoPorId: req.user!.sub, actualizadoEn: ahora });
  if (!hecho) throw new ProgramacionNoEncontradaError();
  await audit(req, { action: 'delete', resource: 'flito_informe_programacion', resourceId: id, detail: 'programación eliminada' });
}
