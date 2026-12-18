// Épica #14712 (bloque 3) — lectura y edición de la configuración por compañía para la pantalla «Configuración de
// envíos» (UX §3). La regla de versiones vive en `.config.ts` (`fijarConfigEnvioSoportes` / `resolverVersionConfig`);
// aquí se arma el DTO, se valida lo que necesita BD (usuario de prueba, correos de la compañía) y se calcula «qué
// cambió» entre versiones del historial.
import { and, asc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type {
  CampoConfigEnvioSoportes, CompaniasConfigEnvioSoportesRespuesta, ConfigCompaniaEnvioSoportesRespuesta,
  ConfigEnvioSoportesDto, EstadoConfigEnvioSoportes, HistorialConfigEnvioSoportesRespuesta, PersonaRefEnvioSoportes,
  UsuarioPruebaEnvioSoportes, UsuariosPruebaEnvioSoportesRespuesta,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { clients, flitoEnvioSoportesConfig, users } from '../../db/schema.js';
import {
  configAbierta, fijarConfigEnvioSoportes, historialConfig, horasDeConfig, tiposDeConfig,
  type ConfigEnvioSoportes, type DatosConfigEnvioSoportes,
} from './flito-envio-soportes.config.js';
import { FlitoEnvioSoportesError } from './flito-envio-soportes.errors.js';
import { proximoSlotBogota } from './flito-envio-soportes.horas.js';
import type { BodyGuardarConfig } from './flito-envio-soportes.esquemas.js';

/** Tope del selector de compañías (UX §3.2: la lista filtra en el cliente). Clientes vigentes y activos. */
export const MAX_COMPANIAS_SELECTOR_ENVIO_SOPORTES = 500;
export const MAX_USUARIOS_PRUEBA_ENVIO_SOPORTES = 500;

interface PersonaConCorreo { id: number; nombre: string; correo: string | null }

async function personas(ids: Array<number | null | undefined>): Promise<Map<number, PersonaConCorreo>> {
  const unicos = [...new Set(ids.filter((x): x is number => typeof x === 'number'))];
  if (unicos.length === 0) return new Map();
  const filas = await db.select({ id: users.id, nombre: users.name, correo: users.email }).from(users)
    .where(inArray(users.id, unicos));
  return new Map(filas.map((f) => [f.id, f]));
}

const ref = (p: PersonaConCorreo | undefined): PersonaRefEnvioSoportes | null => (p ? { id: p.id, nombre: p.nombre } : null);
const iso = (d: Date | string | null | undefined): string | null => (d == null ? null : new Date(d).toISOString());

/** Fila de BD → DTO del contrato (horas ascendentes; orígenes y libres tal cual). */
export function aConfigDto(c: ConfigEnvioSoportes, gente: Map<number, PersonaConCorreo>): ConfigEnvioSoportesDto {
  const prueba = c.usuarioPruebaId != null ? gente.get(c.usuarioPruebaId) : undefined;
  const usuarioPrueba: UsuarioPruebaEnvioSoportes | null = prueba
    ? { id: prueba.id, nombre: prueba.nombre, correo: prueba.correo ?? '' } : null;
  return {
    id: c.id,
    companiaId: c.companiaId,
    estado: c.estado,
    tiposSoporte: tiposDeConfig(c),
    horas: [...horasDeConfig(c)].sort((a, b) => a - b),
    paraOrigenes: [...(c.paraOrigenes ?? [])],
    ccOrigenes: [...(c.ccOrigenes ?? [])],
    paraLibres: [...(c.paraLibres ?? [])],
    ccLibres: [...(c.ccLibres ?? [])],
    asuntoPlantilla: c.asuntoPlantilla,
    empaquetadoManualDefecto: c.empaquetadoManualDefecto ?? 'un_correo_por_tramite',
    usuarioPrueba,
    elegibleDesde: iso(c.elegibleDesde)!,
    vigenteDesde: iso(c.vigenteDesde)!,
    vigenteHasta: iso(c.vigenteHasta),
    fijadoPor: ref(c.fijadoPorId != null ? gente.get(c.fijadoPorId) : undefined),
    cerradoPor: ref(c.cerradoPorId != null ? gente.get(c.cerradoPorId) : undefined),
  };
}

async function compania(companiaId: number): Promise<{ id: number; nombre: string; correos: string[] }> {
  const [c] = await db.select({ id: clients.id, nombre: clients.name, correos: clients.correosEnvioSoportes })
    .from(clients).where(and(eq(clients.id, companiaId), isNull(clients.deletedAt))).limit(1);
  if (!c) throw new FlitoEnvioSoportesError('Compañía no encontrada', 'no_encontrado', 404);
  return { id: c.id, nombre: c.nombre, correos: c.correos ?? [] };
}

/** Próximo envío automático: solo con la config en marcha (activa | en_prueba). */
export function proximoEnvio(c: Pick<ConfigEnvioSoportes, 'estado' | 'horas'> | null, ahora: Date): string | null {
  if (!c || c.estado === 'pausada') return null;
  return proximoSlotBogota(horasDeConfig(c), ahora).toISOString();
}

export async function leerConfigCompania(companiaId: number, ahora: Date = new Date()): Promise<ConfigCompaniaEnvioSoportesRespuesta> {
  const cia = await compania(companiaId);
  const vigente = await configAbierta(companiaId);
  const gente = vigente ? await personas([vigente.usuarioPruebaId, vigente.fijadoPorId, vigente.cerradoPorId]) : new Map();
  return {
    compania: { id: cia.id, nombre: cia.nombre },
    correosCompania: cia.correos,
    vigente: vigente ? aConfigDto(vigente, gente) : null,
    proximoEnvio: proximoEnvio(vigente, ahora),
  };
}

/** Usuario de prueba: existe, activo, no borrado, interno (sin compañía ni proveedor) y con correo. */
async function validarUsuarioPrueba(id: number | null): Promise<void> {
  if (id == null) return;
  const [u] = await db.select({ id: users.id }).from(users).where(and(
    eq(users.id, id), eq(users.active, true), isNull(users.deletedAt), isNull(users.companiaId),
    isNull(users.flitoProveedorId), isNotNull(users.email),
  )).limit(1);
  if (!u) {
    throw new FlitoEnvioSoportesError('El usuario de prueba no existe, está inactivo o no tiene correo',
      'usuario_prueba_invalido', 422);
  }
}

/** Datos de la versión a partir del body (sin `versionBaseId`): horas ascendentes, el resto tal cual. */
export function datosDesdeBody(b: BodyGuardarConfig): DatosConfigEnvioSoportes {
  return {
    estado: b.estado,
    tiposSoporte: [...b.tiposSoporte],
    horas: [...b.horas].sort((x, y) => x - y),
    paraOrigenes: [...b.paraOrigenes],
    ccOrigenes: [...b.ccOrigenes],
    paraLibres: [...b.paraLibres],
    ccLibres: [...b.ccLibres],
    asuntoPlantilla: b.asuntoPlantilla,
    empaquetadoManualDefecto: b.empaquetadoManualDefecto ?? 'un_correo_por_tramite',
    usuarioPruebaId: b.usuarioPruebaId,
  };
}

/** Elegir «correos de la compañía» como origen exige que la compañía tenga al menos uno (UX §3.4). */
export function validarOrigenCompania(datos: Pick<DatosConfigEnvioSoportes, 'paraOrigenes' | 'ccOrigenes'>, correos: readonly string[]): void {
  const usa = [...(datos.paraOrigenes ?? []), ...(datos.ccOrigenes ?? [])].includes('compania');
  if (usa && correos.length === 0) {
    throw new FlitoEnvioSoportesError(
      'Elegiste los correos de la compañía, pero no tiene ninguno. Escríbelos en la ficha del cliente o cambia el origen.',
      'compania_sin_correos', 422);
  }
}

/** PUT — guarda una versión NUEVA (cierra la vigente). Nueva = `en_prueba` (A2). 409 si otro guardó antes. */
export async function guardarConfigCompania(entrada: {
  companiaId: number; body: BodyGuardarConfig; userId: number; ahora?: Date;
}): Promise<ConfigCompaniaEnvioSoportesRespuesta> {
  const cia = await compania(entrada.companiaId);
  const datos = datosDesdeBody(entrada.body);
  validarOrigenCompania(datos, cia.correos);
  await validarUsuarioPrueba(entrada.body.usuarioPruebaId);
  await fijarConfigEnvioSoportes({
    companiaId: entrada.companiaId, datos, userId: entrada.userId, ahora: entrada.ahora,
    versionBaseId: entrada.body.versionBaseId,
  });
  return leerConfigCompania(entrada.companiaId, entrada.ahora);
}

/**
 * POST /estado — pausar, poner en prueba o activar: versión nueva con el resto igual a la vigente. `elegible_desde`
 * lo decide `resolverVersionConfig` (solo se mueve en la primera activación tras la prueba). Pedir el estado que ya
 * tiene no escribe (idempotente).
 */
export async function cambiarEstadoConfig(entrada: {
  companiaId: number; versionBaseId: string; estado: EstadoConfigEnvioSoportes; userId: number; ahora?: Date;
}): Promise<ConfigCompaniaEnvioSoportesRespuesta> {
  const abierta = await configAbierta(entrada.companiaId);
  if (!abierta) throw new FlitoEnvioSoportesError('La compañía no tiene configuración de envío', 'no_encontrado', 404);
  if (abierta.id !== entrada.versionBaseId) {
    throw new FlitoEnvioSoportesError('Alguien guardó otra versión de esta configuración mientras editabas', 'conflicto', 409);
  }
  if (abierta.estado !== entrada.estado) {
    await fijarConfigEnvioSoportes({
      companiaId: entrada.companiaId, userId: entrada.userId, ahora: entrada.ahora, versionBaseId: entrada.versionBaseId,
      datos: {
        estado: entrada.estado,
        tiposSoporte: abierta.tiposSoporte,
        horas: abierta.horas,
        paraOrigenes: abierta.paraOrigenes,
        ccOrigenes: abierta.ccOrigenes,
        paraLibres: abierta.paraLibres,
        ccLibres: abierta.ccLibres,
        asuntoPlantilla: abierta.asuntoPlantilla,
        empaquetadoManualDefecto: abierta.empaquetadoManualDefecto,
        usuarioPruebaId: abierta.usuarioPruebaId,
      },
    });
  }
  return leerConfigCompania(entrada.companiaId, entrada.ahora);
}

const mismoConjunto = (a: readonly unknown[] | null | undefined, b: readonly unknown[] | null | undefined): boolean => {
  const x = [...(a ?? [])].map(String).sort();
  const y = [...(b ?? [])].map(String).sort();
  return x.length === y.length && x.every((v, i) => v === y[i]);
};

/** Qué cambió de `previa` a `actual` (UX §3.5, columna «Qué cambió»). La UI arma el texto con las dos versiones. */
export function camposCambiados(previa: ConfigEnvioSoportes, actual: ConfigEnvioSoportes): CampoConfigEnvioSoportes[] {
  const cambios: CampoConfigEnvioSoportes[] = [];
  if (previa.estado !== actual.estado) cambios.push('estado');
  if (!mismoConjunto(previa.tiposSoporte, actual.tiposSoporte)) cambios.push('tiposSoporte');
  if (!mismoConjunto(previa.horas, actual.horas)) cambios.push('horas');
  if (!mismoConjunto(previa.paraOrigenes, actual.paraOrigenes) || !mismoConjunto(previa.paraLibres, actual.paraLibres)) cambios.push('para');
  if (!mismoConjunto(previa.ccOrigenes, actual.ccOrigenes) || !mismoConjunto(previa.ccLibres, actual.ccLibres)) cambios.push('cc');
  if (previa.asuntoPlantilla !== actual.asuntoPlantilla) cambios.push('asuntoPlantilla');
  if ((previa.empaquetadoManualDefecto ?? 'un_correo_por_tramite') !== (actual.empaquetadoManualDefecto ?? 'un_correo_por_tramite')) {
    cambios.push('empaquetadoManualDefecto');
  }
  if ((previa.usuarioPruebaId ?? null) !== (actual.usuarioPruebaId ?? null)) cambios.push('usuarioPrueba');
  return cambios;
}

/** Historial: de la más reciente a la más vieja; pide una de más para el «qué cambió» de la última devuelta. */
export async function historialConfigCompania(companiaId: number, limite = 50): Promise<HistorialConfigEnvioSoportesRespuesta> {
  await compania(companiaId);
  const tope = Math.min(Math.max(limite, 1), 100);
  const filas = await historialConfig(companiaId, tope + 1);
  const gente = await personas(filas.flatMap((f) => [f.usuarioPruebaId, f.fijadoPorId, f.cerradoPorId]));
  return {
    versiones: filas.slice(0, tope).map((f, i) => {
      const previa = filas[i + 1];
      return { version: aConfigDto(f, gente), creada: !previa, cambios: previa ? camposCambiados(previa, f) : [] };
    }),
  };
}

/** Selector de compañías (UX §3.2): clientes vigentes y activos + estado de su config abierta. Sin PII. */
export async function listarCompaniasConfig(): Promise<CompaniasConfigEnvioSoportesRespuesta> {
  const filas = await db.select({ id: clients.id, nombre: clients.name, estado: flitoEnvioSoportesConfig.estado })
    .from(clients)
    .leftJoin(flitoEnvioSoportesConfig, and(
      eq(flitoEnvioSoportesConfig.companiaId, clients.id), isNull(flitoEnvioSoportesConfig.vigenteHasta)))
    .where(and(isNull(clients.deletedAt), eq(clients.active, true)))
    .orderBy(asc(clients.name), asc(clients.id))
    .limit(MAX_COMPANIAS_SELECTOR_ENVIO_SOPORTES);
  const companias = filas.map((f) => ({ id: f.id, nombre: f.nombre, estado: f.estado ?? null }));
  const configuradas = companias.filter((c) => c.estado !== null).length;
  return {
    companias,
    conteos: { todas: companias.length, configuradas, sinConfigurar: companias.length - configuradas },
  };
}

/** Opciones del combobox «Usuario de prueba»: internos activos con correo (mismo filtro que `validarUsuarioPrueba`). */
export async function listarUsuariosPrueba(): Promise<UsuariosPruebaEnvioSoportesRespuesta> {
  const filas = await db.select({ id: users.id, nombre: users.name, correo: users.email }).from(users)
    .where(and(eq(users.active, true), isNull(users.deletedAt), isNull(users.companiaId), isNull(users.flitoProveedorId),
      isNotNull(users.email), sql`${users.email} <> ''`))
    .orderBy(asc(users.name), asc(users.id))
    .limit(MAX_USUARIOS_PRUEBA_ENVIO_SOPORTES);
  return { usuarios: filas.map((f) => ({ id: f.id, nombre: f.nombre, correo: f.correo ?? '' })) };
}

/** GET de los correos de la compañía (ficha del cliente). 404 si no existe. */
export async function leerCorreosCompania(companiaId: number): Promise<{ companiaId: number; correos: string[] }> {
  const cia = await compania(companiaId);
  return { companiaId: cia.id, correos: cia.correos };
}
