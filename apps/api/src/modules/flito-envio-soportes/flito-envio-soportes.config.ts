// Épica #14712 (ADR-0060 + delta D2) + Bug #15200 / ADR-0066 — config por compañía con historial (molde
// `flito_tarifas_vigencias`): N programaciones abiertas (`vigente_hasta IS NULL`) por compañía, una abierta por
// `linea_id`. Editar una línea cierra solo su abierta y abre sucesora; no toca hermanas. Alta = `linea_id` nuevo + A2.
//
// Decisiones de David (bloque 2): A2 — toda programación nueva arranca `en_prueba`; A + P-2 — la referencia del
// histórico (`elegible_desde`) se fija al estrenar y se MUEVE al pasar de prueba a `activa`; el resto la hereda.
import { and, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import {
  CODIGO_CANCELADO_PROGRAMACION_ELIMINADA, ESTADO_INICIAL_CONFIG_ENVIO_SOPORTES, LIMITES_ENVIO_SOPORTES,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoEnvioSoportesConfig, flitoEnvioSoportesOutbox } from '../../db/schema.js';
import { FlitoEnvioSoportesError } from './flito-envio-soportes.errors.js';
import { esTipoSoporteEnvio, type TipoSoporteEnvio } from './flito-envio-soportes.tipos.js';

export type ConfigEnvioSoportes = typeof flitoEnvioSoportesConfig.$inferSelect;
export type DatosConfigEnvioSoportes = Omit<typeof flitoEnvioSoportesConfig.$inferInsert,
  'id' | 'companiaId' | 'lineaId' | 'elegibleDesde' | 'vigenteDesde' | 'vigenteHasta' | 'fijadoPorId' | 'fijadoEn'
  | 'cerradoPorId' | 'cerradoEn' | 'motivoCierre'> & {
  organismosCodigos?: string[];
  nombre?: string | null;
};

export function tiposDeConfig(c: Pick<ConfigEnvioSoportes, 'tiposSoporte'>): TipoSoporteEnvio[] {
  return (c.tiposSoporte ?? []).filter(esTipoSoporteEnvio);
}

export function horasDeConfig(c: Pick<ConfigEnvioSoportes, 'horas'>): number[] {
  return (c.horas ?? []).map(Number);
}

/** Todas las programaciones abiertas de la compañía (cualquier estado). */
export async function configsAbiertas(companiaId: number): Promise<ConfigEnvioSoportes[]> {
  return db.select().from(flitoEnvioSoportesConfig)
    .where(and(eq(flitoEnvioSoportesConfig.companiaId, companiaId), isNull(flitoEnvioSoportesConfig.vigenteHasta)))
    .orderBy(desc(flitoEnvioSoportesConfig.vigenteDesde));
}

/**
 * Compat / detalle / manual sin `configId`: primera abierta de la compañía (o `null`).
 * Preferir `configsAbiertas` o `configPorId` en paths multi-línea.
 */
export async function configAbierta(companiaId: number): Promise<ConfigEnvioSoportes | null> {
  const [c] = await configsAbiertas(companiaId);
  return c ?? null;
}

/** Config abierta por id (versión vigente de una línea), o `null` si no existe / ya cerrada. */
export async function configAbiertaPorId(configId: string): Promise<ConfigEnvioSoportes | null> {
  const [c] = await db.select().from(flitoEnvioSoportesConfig)
    .where(and(eq(flitoEnvioSoportesConfig.id, configId), isNull(flitoEnvioSoportesConfig.vigenteHasta)))
    .limit(1);
  return c ?? null;
}

/** Configs abiertas que el cron mira (activa | en_prueba). N por compañía. */
export async function configsAbiertasEnMarcha(): Promise<ConfigEnvioSoportes[]> {
  const filas = await db.select().from(flitoEnvioSoportesConfig).where(isNull(flitoEnvioSoportesConfig.vigenteHasta));
  return filas.filter((c) => c.estado === 'activa' || c.estado === 'en_prueba');
}

/**
 * Reglas de una versión nueva (pura, sin I/O):
 * · A2 — sin abierta de esa línea la versión arranca `en_prueba`; pedir otro estado es 422 `config_nueva_en_prueba`.
 * · A — sin abierta, `elegibleDesde` es `ahora`.
 * · P-2 — la PRIMERA transición a `activa` tras la prueba MUEVE `elegibleDesde` a `ahora`.
 * · Todo lo demás la HEREDA de la abierta de la línea.
 * · `en_prueba` exige usuario de prueba (422 `sin_usuario_prueba`; también lo exige el CHECK).
 */
export function resolverVersionConfig(entrada: {
  abierta: Pick<ConfigEnvioSoportes, 'estado' | 'elegibleDesde'> | null;
  ultimoEstadoNoPausado?: ConfigEnvioSoportes['estado'] | null;
  estadoPedido: ConfigEnvioSoportes['estado'] | undefined;
  usuarioPruebaId: number | null | undefined;
  ahora: Date;
}): { estado: ConfigEnvioSoportes['estado']; elegibleDesde: Date } {
  const { abierta, estadoPedido, ahora } = entrada;
  if (!abierta && estadoPedido && estadoPedido !== ESTADO_INICIAL_CONFIG_ENVIO_SOPORTES) {
    throw new FlitoEnvioSoportesError('Una configuración nueva arranca en prueba', 'config_nueva_en_prueba', 422);
  }
  const estado = estadoPedido ?? abierta?.estado ?? ESTADO_INICIAL_CONFIG_ENVIO_SOPORTES;
  if (estado === 'en_prueba' && !entrada.usuarioPruebaId) {
    throw new FlitoEnvioSoportesError('En prueba hace falta el usuario de prueba', 'sin_usuario_prueba', 422);
  }
  if (!abierta) return { estado, elegibleDesde: ahora };
  const veniaDePrueba = abierta.estado === 'en_prueba'
    || (abierta.estado === 'pausada' && entrada.ultimoEstadoNoPausado === 'en_prueba');
  const primeraActivacion = estado === 'activa' && veniaDePrueba;
  return { estado, elegibleDesde: primeraActivacion ? ahora : abierta.elegibleDesde };
}

/**
 * Guardar una versión de una **línea**: cierra solo la abierta de esa línea (si hay) y abre otra.
 * · Con `configId` / `lineaId`: edita esa programación (hermanas intactas).
 * · Sin ancla y sin abierta: alta de la primera línea de la compañía (compat PUT compañía).
 * · Sin ancla con ≥1 abierta: 422 — hay que editar por `programaciones/:configId` o crear con POST.
 */
export async function fijarConfigEnvioSoportes(entrada: {
  companiaId: number;
  datos: DatosConfigEnvioSoportes;
  userId: number;
  ahora?: Date;
  /** Id de la versión abierta de la línea (`null` = alta de línea / primera). */
  versionBaseId?: string | null;
  /** Ancla explícita a la línea (alta sucesora o editar). */
  lineaId?: string;
  /** Id de la abierta a editar (resuelve `lineaId` si no viene). */
  configId?: string;
  /** Si true, exige A2 `en_prueba` y crea `linea_id` nuevo (POST programaciones). */
  altaLinea?: boolean;
}): Promise<ConfigEnvioSoportes> {
  const ahora = entrada.ahora ?? new Date();
  try {
    return await db.transaction(async (tx) => {
      let lineaId = entrada.lineaId ?? null;
      let abierta: {
        id: string;
        lineaId: string;
        nombre: string | null;
        organismosCodigos: string[] | null;
        estado: ConfigEnvioSoportes['estado'];
        elegibleDesde: Date;
      } | undefined;

      if (entrada.altaLinea) {
        const [conteo] = await tx.select({ n: sql<number>`count(*)::int` }).from(flitoEnvioSoportesConfig)
          .where(and(
            eq(flitoEnvioSoportesConfig.companiaId, entrada.companiaId),
            isNull(flitoEnvioSoportesConfig.vigenteHasta),
          ));
        if (Number(conteo?.n ?? 0) >= LIMITES_ENVIO_SOPORTES.maxProgramacionesAbiertas) {
          throw new FlitoEnvioSoportesError(
            `Como máximo ${LIMITES_ENVIO_SOPORTES.maxProgramacionesAbiertas} programaciones abiertas por compañía`,
            'DATOS_INVALIDOS', 422,
          );
        }
        lineaId = crypto.randomUUID();
        abierta = undefined;
      } else if (entrada.configId || entrada.versionBaseId) {
        const idAncla = entrada.configId ?? entrada.versionBaseId!;
        const [fila] = await tx.select({
          id: flitoEnvioSoportesConfig.id,
          lineaId: flitoEnvioSoportesConfig.lineaId,
          nombre: flitoEnvioSoportesConfig.nombre,
          organismosCodigos: flitoEnvioSoportesConfig.organismosCodigos,
          estado: flitoEnvioSoportesConfig.estado,
          elegibleDesde: flitoEnvioSoportesConfig.elegibleDesde,
          companiaId: flitoEnvioSoportesConfig.companiaId,
          vigenteHasta: flitoEnvioSoportesConfig.vigenteHasta,
        }).from(flitoEnvioSoportesConfig)
          .where(eq(flitoEnvioSoportesConfig.id, idAncla))
          .for('update');
        if (!fila || fila.companiaId !== entrada.companiaId || fila.vigenteHasta != null) {
          throw new FlitoEnvioSoportesError('Programación no encontrada o ya cerrada', 'no_encontrado', 404);
        }
        if (entrada.versionBaseId !== undefined && entrada.versionBaseId !== null
          && fila.id !== entrada.versionBaseId) {
          throw new FlitoEnvioSoportesError('Alguien guardó otra versión de esta configuración mientras editabas',
            'conflicto', 409);
        }
        lineaId = fila.lineaId;
        abierta = fila;
      } else if (entrada.lineaId) {
        const [fila] = await tx.select({
          id: flitoEnvioSoportesConfig.id,
          lineaId: flitoEnvioSoportesConfig.lineaId,
          nombre: flitoEnvioSoportesConfig.nombre,
          organismosCodigos: flitoEnvioSoportesConfig.organismosCodigos,
          estado: flitoEnvioSoportesConfig.estado,
          elegibleDesde: flitoEnvioSoportesConfig.elegibleDesde,
        }).from(flitoEnvioSoportesConfig)
          .where(and(
            eq(flitoEnvioSoportesConfig.companiaId, entrada.companiaId),
            eq(flitoEnvioSoportesConfig.lineaId, entrada.lineaId),
            isNull(flitoEnvioSoportesConfig.vigenteHasta),
          ))
          .for('update');
        abierta = fila;
        if (entrada.versionBaseId !== undefined && (abierta?.id ?? null) !== entrada.versionBaseId) {
          throw new FlitoEnvioSoportesError('Alguien guardó otra versión de esta configuración mientras editabas',
            'conflicto', 409);
        }
      } else {
        // Compat PUT /config/:companiaId sin ancla: solo si hay 0|1 abierta.
        const abiertas = await tx.select({
          id: flitoEnvioSoportesConfig.id,
          lineaId: flitoEnvioSoportesConfig.lineaId,
          nombre: flitoEnvioSoportesConfig.nombre,
          organismosCodigos: flitoEnvioSoportesConfig.organismosCodigos,
          estado: flitoEnvioSoportesConfig.estado,
          elegibleDesde: flitoEnvioSoportesConfig.elegibleDesde,
        }).from(flitoEnvioSoportesConfig)
          .where(and(eq(flitoEnvioSoportesConfig.companiaId, entrada.companiaId),
            isNull(flitoEnvioSoportesConfig.vigenteHasta)))
          .for('update');
        if (abiertas.length > 1) {
          throw new FlitoEnvioSoportesError(
            'Hay varias programaciones: edita cada una en /programaciones/:configId o crea una nueva',
            'DATOS_INVALIDOS', 422,
          );
        }
        abierta = abiertas[0];
        if (entrada.versionBaseId !== undefined && (abierta?.id ?? null) !== entrada.versionBaseId) {
          throw new FlitoEnvioSoportesError('Alguien guardó otra versión de esta configuración mientras editabas',
            'conflicto', 409);
        }
        lineaId = abierta?.lineaId ?? crypto.randomUUID();
      }

      let ultimoEstadoNoPausado: ConfigEnvioSoportes['estado'] | null = null;
      if (abierta?.estado === 'pausada' && lineaId) {
        const [previa] = await tx.select({ estado: flitoEnvioSoportesConfig.estado }).from(flitoEnvioSoportesConfig)
          .where(and(
            eq(flitoEnvioSoportesConfig.companiaId, entrada.companiaId),
            eq(flitoEnvioSoportesConfig.lineaId, lineaId),
            ne(flitoEnvioSoportesConfig.estado, 'pausada'),
          ))
          .orderBy(desc(flitoEnvioSoportesConfig.vigenteDesde))
          .limit(1);
        ultimoEstadoNoPausado = previa?.estado ?? null;
      }

      const version = resolverVersionConfig({
        abierta: abierta ?? null,
        ultimoEstadoNoPausado,
        estadoPedido: entrada.altaLinea ? ESTADO_INICIAL_CONFIG_ENVIO_SOPORTES : entrada.datos.estado,
        usuarioPruebaId: entrada.datos.usuarioPruebaId,
        ahora,
      });

      if (abierta) {
        await tx.update(flitoEnvioSoportesConfig)
          .set({ vigenteHasta: ahora, cerradoEn: ahora, cerradoPorId: entrada.userId })
          .where(eq(flitoEnvioSoportesConfig.id, abierta.id));
      }

      const [nueva] = await tx.insert(flitoEnvioSoportesConfig).values({
        ...entrada.datos,
        lineaId: lineaId!,
        nombre: entrada.datos.nombre !== undefined ? entrada.datos.nombre : (abierta?.nombre ?? null),
        organismosCodigos: entrada.datos.organismosCodigos
          ?? abierta?.organismosCodigos
          ?? [],
        estado: version.estado,
        elegibleDesde: version.elegibleDesde,
        companiaId: entrada.companiaId,
        vigenteDesde: ahora,
        fijadoPorId: entrada.userId,
        fijadoEn: ahora,
      }).returning();
      return nueva;
    });
  } catch (e) {
    if ((e as { code?: string })?.code === '23505') {
      throw new FlitoEnvioSoportesError('Otra persona guardó la configuración a la vez; recarga e intenta de nuevo',
        'conflicto', 409);
    }
    throw e;
  }
}

/**
 * «Eliminar programación» (Bug #15200): cierra la versión abierta de la línea SIN sucesora (`motivo_cierre =
 * 'eliminada'`) y cancela los correos pendientes de esa línea. No borra nada: versiones, outbox y registro quedan.
 * · `configId` = cualquier versión de la línea (la que ve la pantalla); `versionBaseId` = la abierta sobre la que se
 *   decidió. Línea inexistente / de otra compañía / ya sin abierta → 404 `no_encontrado`; otra abierta → 409 `conflicto`.
 * · Cancelar = el outbox `pendiente` de CUALQUIER versión de la línea pasa a `omitido` con `ultimo_resultado =
 *   programacion_eliminada`, reconocido por quien elimina (no sale como aviso) y con `version + 1` (un drenaje que la
 *   tuviera tomada ya no puede cerrarla: su UPDATE va anclado a la versión). Las de otras líneas y las manuales libres
 *   (`config_id NULL`) no se tocan. No se escribe acta en el registro: el trámite no se intentó enviar.
 * · Libera cupo de `maxProgramacionesAbiertas` (el tope cuenta abiertas en cualquier estado, pausadas incluidas).
 * Todo en una transacción, con la abierta bloqueada (`FOR UPDATE`) frente a un editar/pausar concurrente.
 */
export async function eliminarProgramacionEnvioSoportes(entrada: {
  companiaId: number; configId: string; versionBaseId: string; userId: number; ahora?: Date;
}): Promise<{ cerradaId: string; lineaId: string; correosCancelados: number }> {
  const ahora = entrada.ahora ?? new Date();
  return db.transaction(async (tx) => {
    const [ancla] = await tx.select({
      lineaId: flitoEnvioSoportesConfig.lineaId, companiaId: flitoEnvioSoportesConfig.companiaId,
    }).from(flitoEnvioSoportesConfig).where(eq(flitoEnvioSoportesConfig.id, entrada.configId)).limit(1);
    if (!ancla || ancla.companiaId !== entrada.companiaId) {
      throw new FlitoEnvioSoportesError('Programación no encontrada', 'no_encontrado', 404);
    }
    const [abierta] = await tx.select({ id: flitoEnvioSoportesConfig.id }).from(flitoEnvioSoportesConfig)
      .where(and(eq(flitoEnvioSoportesConfig.lineaId, ancla.lineaId), isNull(flitoEnvioSoportesConfig.vigenteHasta)))
      .for('update');
    if (!abierta) {
      throw new FlitoEnvioSoportesError('Esa programación ya no estaba abierta', 'no_encontrado', 404);
    }
    if (abierta.id !== entrada.versionBaseId) {
      throw new FlitoEnvioSoportesError('Alguien cambió esta programación mientras tanto', 'conflicto', 409);
    }
    await tx.update(flitoEnvioSoportesConfig)
      .set({ vigenteHasta: ahora, cerradoEn: ahora, cerradoPorId: entrada.userId, motivoCierre: 'eliminada' })
      .where(eq(flitoEnvioSoportesConfig.id, abierta.id));

    const versionesLinea = tx.select({ id: flitoEnvioSoportesConfig.id }).from(flitoEnvioSoportesConfig)
      .where(eq(flitoEnvioSoportesConfig.lineaId, ancla.lineaId));
    const canceladas = await tx.update(flitoEnvioSoportesOutbox)
      .set({
        estado: 'omitido', ultimoResultado: CODIGO_CANCELADO_PROGRAMACION_ELIMINADA,
        tomadoPor: null, tomadoEn: null, version: sql`${flitoEnvioSoportesOutbox.version} + 1`,
        reconocidoEn: ahora, reconocidoPorId: entrada.userId, updatedAt: ahora,
      })
      .where(and(
        eq(flitoEnvioSoportesOutbox.estado, 'pendiente'),
        eq(flitoEnvioSoportesOutbox.companiaId, entrada.companiaId),
        inArray(flitoEnvioSoportesOutbox.configId, versionesLinea),
      ))
      .returning({ id: flitoEnvioSoportesOutbox.id });
    return { cerradaId: abierta.id, lineaId: ancla.lineaId, correosCancelados: canceladas.length };
  });
}

/** Historial de versiones; opcionalmente filtrado por línea. */
export async function historialConfig(
  companiaId: number,
  limite = 50,
  lineaId?: string,
): Promise<ConfigEnvioSoportes[]> {
  const where = lineaId
    ? and(eq(flitoEnvioSoportesConfig.companiaId, companiaId), eq(flitoEnvioSoportesConfig.lineaId, lineaId))
    : eq(flitoEnvioSoportesConfig.companiaId, companiaId);
  return db.select().from(flitoEnvioSoportesConfig)
    .where(where)
    .orderBy(desc(flitoEnvioSoportesConfig.vigenteDesde))
    .limit(Math.min(Math.max(limite, 1), 100));
}
