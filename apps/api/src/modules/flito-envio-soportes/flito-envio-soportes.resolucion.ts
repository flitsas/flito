// Épica #14712 + Bug #15243 — a quién sale cada trámite: lee comprador, compañía y organismo y aplica las reglas puras
// de `.destinatarios.ts`. La usan el motor (un correo o agrupado) y el detalle del trámite.
import { and, asc, eq, inArray, isNotNull } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { clients, flitoCompradores, flitoTramites, organismosTransitoConfig, users } from '../../db/schema.js';
import type { FilaOutboxTomada } from './flito-envio-soportes.cola.js';
import { configAbierta, type ConfigEnvioSoportes } from './flito-envio-soportes.config.js';
import {
  destinatarioUsuarioPrueba, destinatariosDesdeManual, promoverCcSiSinPara, resolverDestinatarios,
  type DestinatariosResueltos,
} from './flito-envio-soportes.destinatarios.js';

/** Tope de la lectura del catálogo de organismos (tiene unos cientos de filas). */
const MAX_ORGANISMOS = 5000;

async function correoCompradorPrincipal(tramiteId: string): Promise<string | null> {
  const [c] = await db.select({ correo: flitoCompradores.correo }).from(flitoCompradores)
    .where(eq(flitoCompradores.tramiteId, tramiteId)).orderBy(asc(flitoCompradores.orden)).limit(1);
  return c?.correo ?? null;
}

async function correosCompania(companiaId: number): Promise<string[]> {
  const [cl] = await db.select({ correos: clients.correosEnvioSoportes }).from(clients)
    .where(eq(clients.id, companiaId)).limit(1);
  return cl?.correos ?? [];
}

export async function correoUsuario(userId: number | null): Promise<string | null> {
  if (!userId) return null;
  const [u] = await db.select({ email: users.email }).from(users).where(eq(users.id, userId)).limit(1);
  return u?.email ?? null;
}

async function organismoDeTramite(tramiteId: string): Promise<string | null> {
  const [t] = await db.select({ codigo: flitoTramites.organismoCodigo }).from(flitoTramites)
    .where(eq(flitoTramites.id, tramiteId)).limit(1);
  return t?.codigo ?? null;
}

/** Correos OT del catálogo para los códigos fijados; null/vacíos se omiten (no fallan). */
export async function correosOrganismos(codigos: readonly string[]): Promise<string[]> {
  const unicos = [...new Set(codigos.map((c) => c.trim()).filter(Boolean))];
  if (unicos.length === 0) return [];
  const filas = await db.select({ correo: organismosTransitoConfig.correoEnvioSoportes })
    .from(organismosTransitoConfig)
    .where(and(inArray(organismosTransitoConfig.codigo, unicos), isNotNull(organismosTransitoConfig.correoEnvioSoportes)))
    .limit(MAX_ORGANISMOS);
  return filas.map((f) => f.correo!).filter((c) => c.trim() !== '');
}

/** Correo (en minúsculas) → códigos de los organismos del catálogo que lo usan. */
async function organismosPorCorreo(): Promise<Map<string, Set<string>>> {
  const filas = await db.select({
    codigo: organismosTransitoConfig.codigo, correo: organismosTransitoConfig.correoEnvioSoportes,
  }).from(organismosTransitoConfig).where(isNotNull(organismosTransitoConfig.correoEnvioSoportes)).limit(MAX_ORGANISMOS);
  const mapa = new Map<string, Set<string>>();
  for (const f of filas) {
    const correo = (f.correo ?? '').trim().toLowerCase();
    if (correo) mapa.set(correo, (mapa.get(correo) ?? new Set()).add(f.codigo));
  }
  return mapa;
}

/**
 * Destinatarios de UN trámite según la config: prueba → solo el usuario de prueba guardado; real → orígenes, y de los
 * organismos solo el del trámite (si la programación lo incluye). También es el «a quién saldría» del detalle.
 */
export async function destinatariosPara(
  config: ConfigEnvioSoportes,
  tramiteId: string,
  prueba: boolean,
): Promise<DestinatariosResueltos> {
  if (prueba) return destinatarioUsuarioPrueba(await correoUsuario(config.usuarioPruebaId));
  const paraOrigenes = config.paraOrigenes ?? [];
  const origenes = [...paraOrigenes, ...(config.ccOrigenes ?? [])];
  const comprador = origenes.includes('comprador') ? await correoCompradorPrincipal(tramiteId) : null;
  const compania = origenes.includes('compania') ? await correosCompania(config.companiaId) : [];
  const organismo = origenes.includes('organismo') ? await organismoDeTramite(tramiteId) : null;
  const delTramite = organismo && (config.organismosCodigos ?? []).includes(organismo) ? [organismo] : [];
  const r = resolverDestinatarios({
    paraOrigenes, ccOrigenes: config.ccOrigenes ?? [],
    paraLibres: config.paraLibres ?? [], ccLibres: config.ccLibres ?? [],
  }, {
    correoComprador: comprador, correosCompania: compania, correosOrganismos: await correosOrganismos(delTramite),
  });
  // Sin organismo para este trámite (fuera de la programación o sin correo): los de CC siguen recibiendo.
  return paraOrigenes.includes('organismo') ? promoverCcSiSinPara(r) : r;
}

/**
 * Prepara la resolución de una fila de la cola (lo común se lee una vez) y devuelve la de cada trámite. El correo de un
 * organismo solo recibe lo suyo. El comprador se suma al Para/CC escrito solo en el envío manual con la programación
 * activa: el reenvío ya lo trae precargado, y si el operador lo quitó se respeta.
 */
export async function resolutorDestinatarios(
  fila: FilaOutboxTomada,
  config: ConfigEnvioSoportes | null,
  prueba: boolean,
): Promise<(tramiteId: string) => Promise<DestinatariosResueltos>> {
  if (prueba) {
    const usuario = destinatarioUsuarioPrueba(await correoUsuario(config?.usuarioPruebaId ?? null));
    return async () => usuario;
  }
  const override = fila.destinatariosOverride;
  if (!override) {
    return async (tramiteId) => (config ? destinatariosPara(config, tramiteId, false) : { para: [], cc: [], destinatarios: [] });
  }
  // La fila con override no ancla programación: rige la misma que se usó al encolar (la abierta más reciente).
  const programacion = config ?? await configAbierta(fila.companiaId);
  const origenComprador = fila.origenCola === 'manual' && programacion?.estado === 'activa'
    ? (programacion.paraOrigenes?.includes('comprador') ? 'para' as const
      : programacion.ccOrigenes?.includes('comprador') ? 'cc' as const : null)
    : null;
  const catalogo = await organismosPorCorreo();
  const escritos = [...override.para, ...override.cc].map((c) => c.trim().toLowerCase()).filter((c) => catalogo.has(c));
  return async (tramiteId) => {
    const organismo = escritos.length > 0 ? await organismoDeTramite(tramiteId) : null;
    return destinatariosDesdeManual(override, {
      comprador: origenComprador ? { correo: await correoCompradorPrincipal(tramiteId), rol: origenComprador } : null,
      organismos: new Map(escritos.map((c) => [c, organismo != null && catalogo.get(c)!.has(organismo)])),
    });
  };
}
