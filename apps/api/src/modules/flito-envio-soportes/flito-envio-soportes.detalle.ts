// Épica #14712 (bloque 5) — sección «Envíos» del detalle del trámite (UX §4) y reenvío manual.
//
// · `enviosDelTramite`: el registro append-only del trámite (más reciente primero, ≤ 100) con sus destinatarios (PII:
//   la ruta registra la lectura en `pii_access_log`), la config abierta de su compañía, los soportes según esa config y
//   a quién saldría un reenvío AHORA (misma resolución que el motor, `destinatariosPara`).
// · `reenviarSoportes`: encola `origen_cola = 'reenvio'`. Los destinatarios NO se fijan aquí: el motor los re-resuelve
//   al enviar desde la config abierta, así que siempre son los ACTUALES; el reenvío no mira la idempotencia por firma
//   (solo el automático lo hace) y pasa por el mismo camino de registro + historial.
import { desc, eq, sql } from 'drizzle-orm';
import type {
  EnviosTramiteEnvioSoportesRespuesta, EstadoSoporteBandeja, ReenviarSoportesRespuesta,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { clients, flitoEnvioSoportesRegistro, flitoTramites, users } from '../../db/schema.js';
import { encolarEnvioSoportes } from './flito-envio-soportes.cola.js';
import { configAbierta, tiposDeConfig, type ConfigEnvioSoportes } from './flito-envio-soportes.config.js';
import { filasDe, reemplazoSoportesSql, soportesDeTramite } from './flito-envio-soportes.elegibilidad.js';
import { FlitoEnvioSoportesError } from './flito-envio-soportes.errors.js';
import { destinatariosPara } from './flito-envio-soportes.resolucion.js';
import { evaluarSoportes, esTipoSoporteEnvio, firmaSoportes, type TipoSoporteEnvio } from './flito-envio-soportes.tipos.js';

export const MAX_ENVIOS_DETALLE_TRAMITE = 100;

async function tramite(tramiteId: string): Promise<{ id: string; placa: string | null; companiaId: number | null }> {
  const [t] = await db.select({ id: flitoTramites.id, placa: flitoTramites.plateComplete, companiaId: flitoTramites.companiaId })
    .from(flitoTramites).where(eq(flitoTramites.id, tramiteId)).limit(1);
  if (!t) throw new FlitoEnvioSoportesError('Trámite no encontrado', 'no_encontrado', 404);
  return t;
}

async function hayPendiente(tramiteId: string, companiaId: number): Promise<boolean> {
  const [f] = filasDe(await db.execute(sql`
    SELECT 1 AS si FROM flito_envio_soportes_outbox
     WHERE tramite_id = ${tramiteId}::uuid AND compania_id = ${companiaId} AND estado = 'pendiente' LIMIT 1`));
  return Boolean(f);
}

/** Estado de cada tipo pedido por la config, con la misma regla que el motor (`evaluarSoportes`). */
async function soportesSegunConfig(tramiteId: string, config: ConfigEnvioSoportes) {
  const tipos = tiposDeConfig(config);
  const t = await soportesDeTramite(tramiteId, tipos);
  const porTipo = t?.porTipo ?? new Map();
  const ev = evaluarSoportes(tipos, porTipo);
  const estado = (tipo: TipoSoporteEnvio): EstadoSoporteBandeja => (ev.faltan.includes(tipo) ? 'falta'
    : ev.formatoNoAdmitido.includes(tipo) ? 'formato_no_admitido' : 'tiene');
  return { soportes: tipos.map((tipo) => ({ tipo, estado: estado(tipo) })), listo: ev.listo, tramite: t };
}

export async function enviosDelTramite(tramiteId: string): Promise<EnviosTramiteEnvioSoportesRespuesta> {
  const t = await tramite(tramiteId);
  const [cia] = t.companiaId == null ? [] : await db.select({ id: clients.id, nombre: clients.name }).from(clients)
    .where(eq(clients.id, t.companiaId)).limit(1);
  const config = t.companiaId == null ? null : await configAbierta(t.companiaId);

  const filas = await db.select({
    r: flitoEnvioSoportesRegistro, porNombre: users.name,
    // La tabla va sin alias en este SELECT: el EXISTS se ancla a su nombre.
    reemplazo: sql<boolean>`${reemplazoSoportesSql('flito_envio_soportes_registro')}`,
  }).from(flitoEnvioSoportesRegistro)
    .leftJoin(users, eq(users.id, flitoEnvioSoportesRegistro.solicitadoPor))
    .where(eq(flitoEnvioSoportesRegistro.tramiteId, tramiteId))
    .orderBy(desc(flitoEnvioSoportesRegistro.createdAt), desc(flitoEnvioSoportesRegistro.id))
    .limit(MAX_ENVIOS_DETALLE_TRAMITE + 1);

  let soportes: EnviosTramiteEnvioSoportesRespuesta['soportes'] = [];
  let listo = false;
  let destinatariosActuales: EnviosTramiteEnvioSoportesRespuesta['destinatariosActuales'] = null;
  let enCola = false;
  if (config && t.companiaId != null) {
    ({ soportes, listo } = await soportesSegunConfig(tramiteId, config));
    enCola = await hayPendiente(tramiteId, t.companiaId);
    if (config.estado !== 'pausada') {
      const prueba = config.estado === 'en_prueba';
      const d = await destinatariosPara(config, tramiteId, prueba);
      destinatariosActuales = { para: d.para, cc: d.cc, soloPrueba: prueba };
    }
  }

  return {
    tramiteId: t.id,
    placa: t.placa,
    compania: cia ? { id: cia.id, nombre: cia.nombre } : null,
    config: config ? {
      id: config.id, estado: config.estado, tiposSoporte: tiposDeConfig(config),
      paraOrigenes: [...(config.paraOrigenes ?? [])], ccOrigenes: [...(config.ccOrigenes ?? [])],
    } : null,
    soportes,
    listo,
    enCola,
    destinatariosActuales,
    envios: filas.slice(0, MAX_ENVIOS_DETALLE_TRAMITE).map(({ r, porNombre, reemplazo }) => ({
      id: r.id,
      fecha: new Date(r.createdAt).toISOString(),
      resultado: r.resultado,
      origen: r.origen,
      modo: r.modo,
      codigo: r.codigo ?? null,
      motivo: r.motivo ?? null,
      destinatarios: (r.destinatarios ?? []).map((d) => ({ correo: d.correo, origen: d.origen, rol: d.rol })),
      destinatariosPurgados: r.destinatariosPurgadosEn != null,
      tiposSoporte: (r.soportes ?? []).map((s) => s.tipo),
      reemplazoSoportes: reemplazo === true,
      solicitadoPor: r.solicitadoPor == null ? null : { id: r.solicitadoPor, nombre: porNombre ?? '' },
    })),
    hayMas: filas.length > MAX_ENVIOS_DETALLE_TRAMITE,
  };
}

/**
 * Reenvío manual de UN trámite (vuelve a pasar por el motor). Tipos y Para/CC pueden venir del body
 * (mismo contrato libre que `/enviar`); si no hay override, usa la config abierta. Config pausada → 422
 * `config_pausada`; sin tipos resolubles → 422 `soportes_incompletos`; sin config y sin Para → 422
 * `sin_destinatarios`; fila ya pendiente → 409 `ya_en_cola`.
 */
export async function reenviarSoportes(entrada: {
  tramiteId: string; userId: number; tiposSoporte?: TipoSoporteEnvio[]; para?: string[]; cc?: string[];
}): Promise<ReenviarSoportesRespuesta> {
  const t = await tramite(entrada.tramiteId);
  if (t.companiaId == null) throw new FlitoEnvioSoportesError('El trámite no tiene compañía', 'no_encontrado', 404);
  const config = await configAbierta(t.companiaId);
  const tipos = entrada.tiposSoporte?.length
    ? [...new Set(entrada.tiposSoporte.filter(esTipoSoporteEnvio))]
    : (config ? tiposDeConfig(config) : []);
  if (tipos.length === 0) {
    throw new FlitoEnvioSoportesError('Indica al menos un tipo de soporte para reenviar', 'soportes_incompletos', 422);
  }
  const enPrueba = config?.estado === 'en_prueba';
  const destOverride = !enPrueba && (entrada.para != null || entrada.cc != null)
    ? { para: entrada.para ?? [], cc: entrada.cc ?? [] } : null;
  // Pausada no bloquea reenvío libre con Para (#15200).
  if (config?.estado === 'pausada' && !(destOverride && destOverride.para.length > 0)) {
    throw new FlitoEnvioSoportesError('La configuración está pausada: no se puede reenviar', 'config_pausada', 422);
  }
  if (!config && (!destOverride || destOverride.para.length === 0)) {
    throw new FlitoEnvioSoportesError(
      'Sin configuración de envío: indica al menos un destinatario en Para', 'sin_destinatarios', 422,
    );
  }
  const conSoportes = await soportesDeTramite(entrada.tramiteId, tipos);
  if (!conSoportes || !evaluarSoportes(tipos, conSoportes.porTipo).listo) {
    throw new FlitoEnvioSoportesError('El trámite no tiene todos los soportes pedidos',
      'soportes_incompletos', 422);
  }
  const soportes = tipos.map((tp) => conSoportes.porTipo.get(tp)!);
  const configId = destOverride ? null : (config?.id ?? null);
  const r = await encolarEnvioSoportes({
    tramiteId: entrada.tramiteId, companiaId: t.companiaId, configId,
    firmaSoportes: firmaSoportes(soportes), origenCola: 'reenvio', solicitadoPorId: entrada.userId,
    tiposSoporte: tipos, destinatariosOverride: destOverride,
  });
  if (!r.insertado || !r.id) {
    throw new FlitoEnvioSoportesError('El trámite ya tiene un envío en cola', 'ya_en_cola', 409);
  }
  return { encolado: true, outboxId: r.id, companiaId: t.companiaId };
}
