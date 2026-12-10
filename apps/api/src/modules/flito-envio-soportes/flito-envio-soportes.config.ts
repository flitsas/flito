// Épica #14712 (ADR-0060 + delta D2) — config por compañía con historial (molde `flito_tarifas_vigencias`): una fila
// abierta (`vigente_hasta IS NULL`) por compañía; guardar = cerrar la abierta y abrir otra en UNA transacción. Las
// rutas de lectura/escritura de la config son del bloque 3; aquí vive la regla de dominio que usan motor y rutas.
//
// Decisiones de David (bloque 2): A2 — toda config nueva arranca `en_prueba`; A + P-2 — la referencia del histórico
// (`elegible_desde`) se fija al estrenar config y se MUEVE al pasar de prueba a `activa`; el resto de versiones la
// heredan (ver `resolverVersionConfig`).
import { and, desc, eq, isNull, ne } from 'drizzle-orm';
import { ESTADO_INICIAL_CONFIG_ENVIO_SOPORTES } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoEnvioSoportesConfig } from '../../db/schema.js';
import { FlitoEnvioSoportesError } from './flito-envio-soportes.errors.js';
import { esTipoSoporteEnvio, type TipoSoporteEnvio } from './flito-envio-soportes.tipos.js';

export type ConfigEnvioSoportes = typeof flitoEnvioSoportesConfig.$inferSelect;
export type DatosConfigEnvioSoportes = Omit<typeof flitoEnvioSoportesConfig.$inferInsert,
  'id' | 'companiaId' | 'elegibleDesde' | 'vigenteDesde' | 'vigenteHasta' | 'fijadoPorId' | 'fijadoEn' | 'cerradoPorId'
  | 'cerradoEn'>;

export function tiposDeConfig(c: Pick<ConfigEnvioSoportes, 'tiposSoporte'>): TipoSoporteEnvio[] {
  return (c.tiposSoporte ?? []).filter(esTipoSoporteEnvio);
}

export function horasDeConfig(c: Pick<ConfigEnvioSoportes, 'horas'>): number[] {
  return (c.horas ?? []).map(Number);
}

/** La config abierta de la compañía, o `null`. */
export async function configAbierta(companiaId: number): Promise<ConfigEnvioSoportes | null> {
  const [c] = await db.select().from(flitoEnvioSoportesConfig)
    .where(and(eq(flitoEnvioSoportesConfig.companiaId, companiaId), isNull(flitoEnvioSoportesConfig.vigenteHasta)))
    .limit(1);
  return c ?? null;
}

/** Configs abiertas que el cron mira (activa | en_prueba). Una por compañía por el índice único parcial. */
export async function configsAbiertasEnMarcha(): Promise<ConfigEnvioSoportes[]> {
  const filas = await db.select().from(flitoEnvioSoportesConfig).where(isNull(flitoEnvioSoportesConfig.vigenteHasta));
  return filas.filter((c) => c.estado === 'activa' || c.estado === 'en_prueba');
}

/**
 * Reglas de una versión nueva (pura, sin I/O):
 * · A2 — sin config abierta (compañía que estrena config, o que se quedó sin ella) la versión arranca `en_prueba`;
 *   pedir otro estado es 422 `config_nueva_en_prueba`. Con abierta, el estado omitido se conserva.
 * · A — sin abierta, `elegibleDesde` es `ahora`: lo que ya estaba listo antes no entra al envío automático.
 * · P-2 — la PRIMERA transición a `activa` tras la prueba MUEVE `elegibleDesde` a `ahora`: al cliente solo le llega
 *   lo que quede listo después de activar; lo que quedó listo durante la prueba no sale por el automático (el manual
 *   sí). «Primera» = la versión previa no pausada más reciente es `en_prueba` (cubre prueba → activa y también
 *   prueba → pausada → activa). Volver a `en_prueba` y activar otra vez la mueve de nuevo.
 * · Todo lo demás la HEREDA de la abierta: editar Para/CC/horas/asunto, pausar o reanudar (activa ↔ pausada) y pasar
 *   de activa a `en_prueba`.
 * · `en_prueba` exige usuario de prueba (422 `sin_usuario_prueba`; también lo exige el CHECK).
 */
export function resolverVersionConfig(entrada: {
  abierta: Pick<ConfigEnvioSoportes, 'estado' | 'elegibleDesde'> | null;
  /**
   * Estado de la versión más reciente de la compañía que NO está `pausada` (abierta o cerrada). Solo hace falta si la
   * abierta está `pausada`: decide si reanudar es la primera activación tras la prueba. Omitido = no lo es.
   */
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
 * Guardar = cerrar la abierta (si hay) y abrir otra con los datos nuevos, en una transacción. `FOR UPDATE` sobre la
 * abierta serializa dos guardados simultáneos; si aun así chocan, el índice único parcial lo impide (409). El estado y
 * la referencia del histórico salen de `resolverVersionConfig` leyendo la abierta DENTRO de la transacción.
 */
export async function fijarConfigEnvioSoportes(entrada: {
  companiaId: number;
  datos: DatosConfigEnvioSoportes;
  userId: number;
  ahora?: Date;
  /**
   * Bloque 3 — concurrencia optimista: id de la versión abierta sobre la que se editó (`null` = no había). Si la
   * abierta ya es otra, 409 `conflicto` («Alguien guardó otra versión mientras editabas»). Omitido = no se compara.
   */
  versionBaseId?: string | null;
}): Promise<ConfigEnvioSoportes> {
  const ahora = entrada.ahora ?? new Date();
  try {
    return await db.transaction(async (tx) => {
      const [abierta] = await tx.select({
        id: flitoEnvioSoportesConfig.id,
        estado: flitoEnvioSoportesConfig.estado,
        elegibleDesde: flitoEnvioSoportesConfig.elegibleDesde,
      }).from(flitoEnvioSoportesConfig)
        .where(and(eq(flitoEnvioSoportesConfig.companiaId, entrada.companiaId),
          isNull(flitoEnvioSoportesConfig.vigenteHasta)))
        .for('update');
      if (entrada.versionBaseId !== undefined && (abierta?.id ?? null) !== entrada.versionBaseId) {
        throw new FlitoEnvioSoportesError('Alguien guardó otra versión de esta configuración mientras editabas',
          'conflicto', 409);
      }
      // P-2: con la abierta pausada, ¿la última versión en marcha fue la prueba? (reanudar sería la 1.ª activación).
      let ultimoEstadoNoPausado: ConfigEnvioSoportes['estado'] | null = null;
      if (abierta?.estado === 'pausada') {
        const [previa] = await tx.select({ estado: flitoEnvioSoportesConfig.estado }).from(flitoEnvioSoportesConfig)
          .where(and(eq(flitoEnvioSoportesConfig.companiaId, entrada.companiaId),
            ne(flitoEnvioSoportesConfig.estado, 'pausada')))
          .orderBy(desc(flitoEnvioSoportesConfig.vigenteDesde))
          .limit(1);
        ultimoEstadoNoPausado = previa?.estado ?? null;
      }
      const version = resolverVersionConfig({
        abierta: abierta ?? null,
        ultimoEstadoNoPausado,
        estadoPedido: entrada.datos.estado,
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

/** Historial de versiones de la compañía, de la más reciente a la más vieja (paginado por límite). */
export async function historialConfig(companiaId: number, limite = 50): Promise<ConfigEnvioSoportes[]> {
  return db.select().from(flitoEnvioSoportesConfig)
    .where(eq(flitoEnvioSoportesConfig.companiaId, companiaId))
    .orderBy(desc(flitoEnvioSoportesConfig.vigenteDesde))
    .limit(Math.min(Math.max(limite, 1), 100));
}
