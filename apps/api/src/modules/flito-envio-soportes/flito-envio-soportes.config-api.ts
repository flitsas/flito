// Épica #14712 (bloque 3) — lectura y edición de la configuración por compañía para la pantalla «Configuración de
// envíos» (UX §3). La regla de versiones vive en `.config.ts` (`fijarConfigEnvioSoportes` / `resolverVersionConfig`);
// aquí se arma el DTO, se valida lo que necesita BD (usuario de prueba, correos de la compañía) y se calcula «qué
// cambió» entre versiones del historial.
import { and, asc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type {
  CampoConfigEnvioSoportes, CompaniasConfigEnvioSoportesRespuesta, ConfigCompaniaEnvioSoportesRespuesta,
  ConfigEnvioSoportesDto, EliminarProgramacionEnvioSoportesRespuesta, EstadoConfigEnvioSoportes,
  HistorialConfigEnvioSoportesRespuesta, PersonaRefEnvioSoportes,
  UsuarioPruebaEnvioSoportes, UsuariosPruebaEnvioSoportesRespuesta,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { clients, organismosTransitoConfig, users } from '../../db/schema.js';
import {
  configAbiertaPorId, configsAbiertas, eliminarProgramacionEnvioSoportes, fijarConfigEnvioSoportes, historialConfig,
  horasDeConfig, tiposDeConfig,
  type ConfigEnvioSoportes, type DatosConfigEnvioSoportes,
} from './flito-envio-soportes.config.js';
import { filasDe } from './flito-envio-soportes.elegibilidad.js';
import { FlitoEnvioSoportesError } from './flito-envio-soportes.errors.js';
import { proximoSlotBogota } from './flito-envio-soportes.horas.js';
import type { BodyCrearProgramacion, BodyGuardarConfig } from './flito-envio-soportes.esquemas.js';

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
    lineaId: c.lineaId,
    companiaId: c.companiaId,
    nombre: c.nombre ?? null,
    estado: c.estado,
    tiposSoporte: tiposDeConfig(c),
    horas: [...horasDeConfig(c)].sort((a, b) => a - b),
    paraOrigenes: [...(c.paraOrigenes ?? [])],
    ccOrigenes: [...(c.ccOrigenes ?? [])],
    paraLibres: [...(c.paraLibres ?? [])],
    ccLibres: [...(c.ccLibres ?? [])],
    organismosCodigos: [...(c.organismosCodigos ?? [])],
    asuntoPlantilla: c.asuntoPlantilla,
    empaquetadoManualDefecto: c.empaquetadoManualDefecto ?? 'un_correo_por_tramite',
    usuarioPrueba,
    elegibleDesde: iso(c.elegibleDesde)!,
    vigenteDesde: iso(c.vigenteDesde)!,
    vigenteHasta: iso(c.vigenteHasta),
    fijadoPor: ref(c.fijadoPorId != null ? gente.get(c.fijadoPorId) : undefined),
    cerradoPor: ref(c.cerradoPorId != null ? gente.get(c.cerradoPorId) : undefined),
    motivoCierre: c.motivoCierre ?? null,
  };
}

async function compania(companiaId: number): Promise<{
  id: number; nombre: string; correos: string[]; autogestionaImpuestos: boolean;
}> {
  const [c] = await db.select({
    id: clients.id, nombre: clients.name, correos: clients.correosEnvioSoportes,
    autogestionaImpuestos: clients.impuestosAutogestionable,
  }).from(clients).where(and(eq(clients.id, companiaId), isNull(clients.deletedAt))).limit(1);
  if (!c) throw new FlitoEnvioSoportesError('Compañía no encontrada', 'no_encontrado', 404);
  return {
    id: c.id, nombre: c.nombre, correos: c.correos ?? [], autogestionaImpuestos: c.autogestionaImpuestos === true,
  };
}

/** Próximo slot entre programaciones en marcha (activa | en_prueba); el más cercano. */
export function proximoEnvio(
  configs: readonly Pick<ConfigEnvioSoportes, 'estado' | 'horas'>[],
  ahora: Date,
): string | null {
  let mejor: Date | null = null;
  for (const c of configs) {
    if (c.estado === 'pausada') continue;
    const p = proximoSlotBogota(horasDeConfig(c), ahora);
    if (!mejor || p < mejor) mejor = p;
  }
  return mejor ? mejor.toISOString() : null;
}

export async function leerConfigCompania(companiaId: number, ahora: Date = new Date()): Promise<ConfigCompaniaEnvioSoportesRespuesta> {
  const cia = await compania(companiaId);
  const abiertas = await configsAbiertas(companiaId);
  const gente = await personas(abiertas.flatMap((c) => [c.usuarioPruebaId, c.fijadoPorId, c.cerradoPorId]));
  const programaciones = abiertas.map((c) => aConfigDto(c, gente));
  return {
    compania: { id: cia.id, nombre: cia.nombre, autogestionaImpuestos: cia.autogestionaImpuestos },
    correosCompania: cia.correos,
    vigente: programaciones[0] ?? null,
    programaciones,
    proximoEnvio: proximoEnvio(abiertas, ahora),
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
export function datosDesdeBody(b: BodyGuardarConfig | BodyCrearProgramacion): DatosConfigEnvioSoportes {
  return {
    estado: b.estado,
    tiposSoporte: [...b.tiposSoporte],
    horas: [...b.horas].sort((x, y) => x - y),
    paraOrigenes: [...b.paraOrigenes],
    ccOrigenes: [...b.ccOrigenes],
    paraLibres: [...b.paraLibres],
    ccLibres: [...b.ccLibres],
    organismosCodigos: b.organismosCodigos ? [...b.organismosCodigos] : undefined,
    nombre: b.nombre !== undefined ? b.nombre : undefined,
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

/** Los códigos OT de la programación deben existir en el catálogo (correo opcional: OT sin correo no bloquea). */
export async function validarOrganismosCodigos(codigos: readonly string[] | undefined): Promise<void> {
  if (!codigos || codigos.length === 0) return;
  const filas = await db.select({ codigo: organismosTransitoConfig.codigo })
    .from(organismosTransitoConfig).where(inArray(organismosTransitoConfig.codigo, [...codigos]));
  const ok = new Set(filas.map((f) => f.codigo));
  const faltan = codigos.filter((c) => !ok.has(c));
  if (faltan.length > 0) {
    throw new FlitoEnvioSoportesError(
      `Organismo(s) de tránsito no encontrado(s): ${faltan.join(', ')}`,
      'DATOS_INVALIDOS', 422,
    );
  }
}

async function prepararYValidar(
  companiaId: number,
  body: BodyGuardarConfig | BodyCrearProgramacion,
): Promise<{ cia: { id: number; nombre: string; correos: string[] }; datos: DatosConfigEnvioSoportes }> {
  const cia = await compania(companiaId);
  const datos = datosDesdeBody(body);
  validarOrigenCompania(datos, cia.correos);
  await validarUsuarioPrueba(body.usuarioPruebaId);
  await validarOrganismosCodigos(datos.organismosCodigos ?? body.organismosCodigos);
  return { cia, datos };
}

/** PUT /config/:companiaId — compat: edita la única abierta (o alta si no hay). Con N abiertas → 422. */
export async function guardarConfigCompania(entrada: {
  companiaId: number; body: BodyGuardarConfig; userId: number; ahora?: Date;
}): Promise<ConfigCompaniaEnvioSoportesRespuesta> {
  const { datos } = await prepararYValidar(entrada.companiaId, entrada.body);
  await fijarConfigEnvioSoportes({
    companiaId: entrada.companiaId, datos, userId: entrada.userId, ahora: entrada.ahora,
    versionBaseId: entrada.body.versionBaseId,
  });
  return leerConfigCompania(entrada.companiaId, entrada.ahora);
}

/** POST /config/:companiaId/programaciones — alta de línea (A2 `en_prueba`). */
export async function crearProgramacionCompania(entrada: {
  companiaId: number; body: BodyCrearProgramacion; userId: number; ahora?: Date;
}): Promise<ConfigCompaniaEnvioSoportesRespuesta> {
  const { datos } = await prepararYValidar(entrada.companiaId, entrada.body);
  await fijarConfigEnvioSoportes({
    companiaId: entrada.companiaId, datos, userId: entrada.userId, ahora: entrada.ahora, altaLinea: true,
  });
  return leerConfigCompania(entrada.companiaId, entrada.ahora);
}

/** PUT /config/:companiaId/programaciones/:configId — edita esa línea (hermanas intactas). */
export async function guardarProgramacionCompania(entrada: {
  companiaId: number; configId: string; body: BodyGuardarConfig; userId: number; ahora?: Date;
}): Promise<ConfigCompaniaEnvioSoportesRespuesta> {
  const { datos } = await prepararYValidar(entrada.companiaId, entrada.body);
  await fijarConfigEnvioSoportes({
    companiaId: entrada.companiaId, datos, userId: entrada.userId, ahora: entrada.ahora,
    configId: entrada.configId,
    versionBaseId: entrada.body.versionBaseId ?? entrada.configId,
  });
  return leerConfigCompania(entrada.companiaId, entrada.ahora);
}

/**
 * POST /estado — pausar / prueba / activar anclado a `versionBaseId` (abierta de la línea).
 * Idempotente si ya tiene ese estado.
 */
export async function cambiarEstadoConfig(entrada: {
  companiaId: number; versionBaseId: string; estado: EstadoConfigEnvioSoportes; userId: number; ahora?: Date;
}): Promise<ConfigCompaniaEnvioSoportesRespuesta> {
  const abierta = await configAbiertaPorId(entrada.versionBaseId);
  if (!abierta || abierta.companiaId !== entrada.companiaId) {
    throw new FlitoEnvioSoportesError('Programación no encontrada', 'no_encontrado', 404);
  }
  if (abierta.estado !== entrada.estado) {
    await fijarConfigEnvioSoportes({
      companiaId: entrada.companiaId, userId: entrada.userId, ahora: entrada.ahora,
      configId: abierta.id, versionBaseId: entrada.versionBaseId,
      datos: {
        estado: entrada.estado,
        tiposSoporte: abierta.tiposSoporte,
        horas: abierta.horas,
        paraOrigenes: abierta.paraOrigenes,
        ccOrigenes: abierta.ccOrigenes,
        paraLibres: abierta.paraLibres,
        ccLibres: abierta.ccLibres,
        organismosCodigos: abierta.organismosCodigos,
        nombre: abierta.nombre,
        asuntoPlantilla: abierta.asuntoPlantilla,
        empaquetadoManualDefecto: abierta.empaquetadoManualDefecto,
        usuarioPruebaId: abierta.usuarioPruebaId,
      },
    });
  }
  return leerConfigCompania(entrada.companiaId, entrada.ahora);
}

/**
 * POST /config/:companiaId/programaciones/:configId/eliminar — cierra la línea sin sucesora y cancela su cola.
 * Devuelve la config de la compañía ya sin ella + cuántos correos en cola se cancelaron.
 */
export async function eliminarProgramacionCompania(entrada: {
  companiaId: number; configId: string; versionBaseId: string; userId: number; ahora?: Date;
}): Promise<EliminarProgramacionEnvioSoportesRespuesta & { lineaId: string; cerradaId: string }> {
  await compania(entrada.companiaId);
  const r = await eliminarProgramacionEnvioSoportes(entrada);
  const config = await leerConfigCompania(entrada.companiaId, entrada.ahora);
  return { ...config, correosCancelados: r.correosCancelados, lineaId: r.lineaId, cerradaId: r.cerradaId };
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
  if ((previa.nombre ?? null) !== (actual.nombre ?? null)) cambios.push('nombre');
  if (!mismoConjunto(previa.organismosCodigos ?? [], actual.organismosCodigos ?? [])) cambios.push('organismos');
  return cambios;
}

/** Historial: de la más reciente a la más vieja; opcional `lineaId`. */
export async function historialConfigCompania(
  companiaId: number,
  limite = 50,
  lineaId?: string,
): Promise<HistorialConfigEnvioSoportesRespuesta> {
  await compania(companiaId);
  const tope = Math.min(Math.max(limite, 1), 100);
  const filas = await historialConfig(companiaId, tope + 1, lineaId);
  const gente = await personas(filas.flatMap((f) => [f.usuarioPruebaId, f.fijadoPorId, f.cerradoPorId]));
  return {
    versiones: filas.slice(0, tope).map((f, i) => {
      const previa = filas[i + 1];
      return { version: aConfigDto(f, gente), creada: !previa, cambios: previa ? camposCambiados(previa, f) : [] };
    }),
  };
}

/**
 * Selector de compañías (UX §3.2): una fila por cliente. Con N programaciones abiertas, el `estado` es el de la
 * abierta más reciente (DISTINCT ON). Sin PII.
 */
export async function listarCompaniasConfig(): Promise<CompaniasConfigEnvioSoportesRespuesta> {
  const filas = filasDe(await db.execute(sql`
    SELECT c.id, c.name AS nombre,
           (SELECT cfg.estado FROM flito_envio_soportes_config cfg
             WHERE cfg.compania_id = c.id AND cfg.vigente_hasta IS NULL
             ORDER BY cfg.vigente_desde DESC LIMIT 1) AS estado
      FROM clients c
     WHERE c.deleted_at IS NULL AND c.active = true
     ORDER BY c.name ASC, c.id ASC
     LIMIT ${MAX_COMPANIAS_SELECTOR_ENVIO_SOPORTES}`));
  const companias = filas.map((f) => ({
    id: Number(f.id), nombre: String(f.nombre), estado: (f.estado as EstadoConfigEnvioSoportes | null) ?? null,
  }));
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
