// Épica #14712 (ADR-0060 + delta D1/D2/D5/D7) — motor pull: encolar (al asociar y por slot), drenar, enviar, cerrar.
//
// · Q2: el latido encola de inmediato lo que pasó a «listo» o cambió de firma desde la pasada anterior
//   (`encolarIncremental`); el slot horario es el barrido completo de recuperación (`encolarSlot`).
// · Falla cerrado sin remitente guardado (ajuste del sistema) o sin SMTP: NO toma filas ni gasta intentos (aviso global derivado).
// · Al enviar se re-resuelve todo (config abierta, soportes vigentes, correos): el outbox solo guarda referencias.
// · Modo por la config abierta, para el automático Y el manual (Q6): `en_prueba` → solo al usuario de prueba, asunto
//   «[PRUEBA]», registro `modo='prueba'` (no cuenta como enviado al cliente ni bloquea el envío real posterior);
//   `activa` → destinatarios reales.
// · Tras el SMTP OK, una transacción: outbox `enviado` + registro + historial del trámite.
// · Concurrencia 1 por proceso (adjuntos por stream de hasta 25 MB): un drenaje a la vez.
import { sql } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { flitoEnvioSoportesOutbox } from '../../db/schema.js';
import { isSmtpConfigured, sendEmail } from '../../services/email.js';
import { motorEnvioHabilitado, remitenteEnvioSoportes } from './flito-envio-soportes.ajustes.js';
import { loggerFor } from '../../shared/logger.js';
import {
  encolarEnvioSoportes, hayPendienteEnvioSoportes, liberarEnvioSoportes, tomarLoteEnvioSoportes, type FilaOutboxTomada,
} from './flito-envio-soportes.cola.js';
import {
  configAbierta, configAbiertaPorId, horasDeConfig, tiposDeConfig, type ConfigEnvioSoportes,
} from './flito-envio-soportes.config.js';
import { ASUNTO_MANUAL_SIN_CONFIG_ENVIO_SOPORTES, type EmpaquetadoEnvioSoportes } from '@operaciones/shared-types';
import {
  abrirAdjuntos, FormatoAdjuntoInvalidoError, nombreAdjunto, renderAsunto, renderCuerpo, renderCuerpoVariosTramites,
} from './flito-envio-soportes.correo.js';
import { enviarAgrupado, type ResultadoMandar } from './flito-envio-soportes.agrupado.js';
import { destinatarioUsuarioPrueba, type DestinatariosResueltos } from './flito-envio-soportes.destinatarios.js';
import { correoUsuario, resolutorDestinatarios } from './flito-envio-soportes.resolucion.js';
import {
  filasDe, listarCandidatos, soportesDeTramite, type CandidatoEnvio, type SoporteParaEnviar, type TramiteParaEnviar,
} from './flito-envio-soportes.elegibilidad.js';
import { FlitoEnvioSoportesError } from './flito-envio-soportes.errors.js';
import { proximoSlotBogota } from './flito-envio-soportes.horas.js';
import {
  escribirHistorialTramite, escribirRegistro, soportesDelRegistro, type BaseRegistro, type EntradaRegistro,
} from './flito-envio-soportes.registro.js';
import {
  desenlaceTrasIntento,
  evaluarSoportes,
  firmaSoportes,
  LOTE_ENCOLADO_ENVIO_SOPORTES,
  MAX_BYTES_ADJUNTOS_ENVIO_SOPORTES,
  esTipoSoporteEnvio,
  formatoAdjunto,
  type CodigoResultadoEnvioSoportes,
  type TipoSoporteEnvio,
} from './flito-envio-soportes.tipos.js';

const log = loggerFor('flito-envio-soportes.motor');

/** Gate de envío (D5): qué impide enviar AHORA. Sin remitente guardado no hay fallback a SMTP_USER. */
export async function gateEnvio(): Promise<{ codigo: 'smtp_off' | 'sin_from' } | { codigo: null; from: string }> {
  if (!isSmtpConfigured()) return { codigo: 'smtp_off' };
  const from = await remitenteEnvioSoportes();
  return from ? { codigo: null, from } : { codigo: 'sin_from' };
}

/**
 * ¿Ya hay un envío REAL con esta firma en esta programación? (Bug #15200: idempotencia por config_id).
 * Sin configId (manual) no aplica el re-chequeo de automático.
 */
async function yaEnviadoReal(tramiteId: string, configId: string | null, firma: string): Promise<boolean> {
  if (!configId) return false;
  const [f] = filasDe(await db.execute(sql`
    SELECT 1 AS si FROM flito_envio_soportes_registro
     WHERE tramite_id = ${tramiteId}::uuid AND config_id = ${configId}::uuid AND firma_soportes = ${firma}
       AND resultado = 'enviado' AND modo = 'real'
     LIMIT 1`));
  return Boolean(f);
}

interface Intento {
  codigo: CodigoResultadoEnvioSoportes;
  registro?: BaseRegistro;
  messageId?: string;
  motivo?: string;
}

/** Cierra la fila tras un intento según su desenlace. Con registro: misma transacción (+ historial si es real). */
async function aplicarDesenlace(fila: FilaOutboxTomada, intento: Intento, horas: number[], ahora: Date): Promise<void> {
  const d = desenlaceTrasIntento({ codigo: intento.codigo, intentosActuales: fila.intentos });
  const cond = sql`${flitoEnvioSoportesOutbox.id} = ${fila.id} AND ${flitoEnvioSoportesOutbox.version} = ${fila.version}`;
  const base = { tomadoPor: null, tomadoEn: null, ultimoResultado: intento.codigo, updatedAt: ahora };

  if (d.accion === 'pendiente_sin_intento') {
    await db.update(flitoEnvioSoportesOutbox).set(base).where(cond);
    return;
  }
  if (d.accion === 'reintentar') {
    await db.update(flitoEnvioSoportesOutbox).set({
      ...base, intentos: d.intentos, ultimoIntentoEn: ahora, proximoIntentoEn: proximoSlotBogota(horas, ahora),
    }).where(cond);
    return;
  }
  const estado = d.accion === 'enviado' ? 'enviado' : d.accion === 'error' ? 'error' : 'omitido';
  const intentos = d.accion === 'enviado' ? Math.min(fila.intentos + 1, 5) : d.accion === 'error' ? d.intentos : fila.intentos;
  // `ya_enviado` es una carrera resuelta, no un problema: nace reconocida y no sale como aviso.
  const reconocido = intento.codigo === 'ya_enviado' ? { reconocidoEn: ahora } : {};
  await db.transaction(async (tx) => {
    const cerradas = await tx.update(flitoEnvioSoportesOutbox)
      .set({ ...base, ...reconocido, estado, intentos, ultimoIntentoEn: ahora })
      .where(cond).returning({ id: flitoEnvioSoportesOutbox.id });
    // Otro tomador (arrendamiento vencido) ya cerró la fila: no se duplica el acta.
    if (cerradas.length === 0 || !intento.registro) return;
    const reg: EntradaRegistro = {
      ...intento.registro, resultado: estado, codigo: intento.codigo,
      messageId: intento.messageId ?? null, motivo: intento.motivo ?? null,
    };
    await escribirRegistro(tx, reg);
    await escribirHistorialTramite(tx, reg);
  });
}

/** Clasifica un fallo del envío: formato/tope/S3 detectados en los streams mandan sobre el código del SMTP. */
export function codigoDeFalloEnvio(
  envio: { code?: string },
  adjuntos: { excedeTope: boolean; errorS3: boolean; formatoInvalido?: boolean },
): CodigoResultadoEnvioSoportes {
  if (adjuntos.formatoInvalido) return 'formato_invalido';
  if (adjuntos.excedeTope) return 'excede_tope';
  if (adjuntos.errorS3) return 's3_error';
  if (envio.code === 'smtp_rechazo_tamano') return 'smtp_rechazo_tamano';
  if (envio.code === 'smtp_no_config') return 'smtp_off';
  if (envio.code === 'sin_from') return 'sin_from';
  if (envio.code === 'sin_destinatarios') return 'sin_destinatarios';
  return 'smtp_error';
}

type ConfigCorreo = Pick<ConfigEnvioSoportes,
  'asuntoPlantilla' | 'companiaId' | 'estado' | 'usuarioPruebaId' | 'paraOrigenes' | 'ccOrigenes' | 'paraLibres' | 'ccLibres' | 'id'>;

function configParaCorreo(config: ConfigEnvioSoportes | null, companiaId: number): ConfigCorreo {
  if (config) return config;
  return {
    id: '00000000-0000-0000-0000-000000000000',
    companiaId,
    estado: 'activa',
    asuntoPlantilla: ASUNTO_MANUAL_SIN_CONFIG_ENVIO_SOPORTES,
    usuarioPruebaId: null,
    paraOrigenes: [], ccOrigenes: [], paraLibres: [], ccLibres: [],
  };
}

function tiposParaEnvio(pedidos: readonly string[] | null | undefined, config: ConfigEnvioSoportes | null): TipoSoporteEnvio[] {
  const fuente = pedidos?.length ? pedidos : (config ? tiposDeConfig(config) : []);
  return [...new Set(fuente.filter(esTipoSoporteEnvio))];
}

function overrideDestinatarios(entrada: { para?: readonly string[]; cc?: readonly string[] }): { para: string[]; cc: string[] } | null {
  if (entrada.para == null && entrada.cc == null) return null;
  return { para: [...(entrada.para ?? [])], cc: [...(entrada.cc ?? [])] };
}

/** Arma y manda el correo; no escribe nada. */
async function mandar(entrada: {
  from: string;
  config: ConfigCorreo;
  tramite: TramiteParaEnviar;
  soportes: SoporteParaEnviar[];
  dest: DestinatariosResueltos;
  prueba: boolean;
  ahora?: Date;
  /** Varios trámites en un solo correo (manual agrupado). */
  bloques?: ReadonlyArray<{ tramite: TramiteParaEnviar; soportes: SoporteParaEnviar[] }>;
}): Promise<ResultadoMandar> {
  const bloques = entrada.bloques ?? [{ tramite: entrada.tramite, soportes: entrada.soportes }];
  let abiertos: Awaited<ReturnType<typeof abrirAdjuntos>>;
  try {
    const todos: SoporteParaEnviar[] = [];
    const placas: string[] = [];
    for (const b of bloques) {
      // Cada adjunto se nombra con la placa de SU trámite.
      todos.push(...b.soportes.map((x) => ({ ...x, placa: b.tramite.placa })));
      placas.push(b.tramite.placa ?? '');
    }
    abiertos = await abrirAdjuntos(todos, placas[0] ?? entrada.tramite.placa);
  } catch (e) {
    if (e instanceof FormatoAdjuntoInvalidoError) {
      return { ok: false, codigo: 'formato_invalido', motivo: 'formato_invalido' };
    }
    return { ok: false, codigo: 's3_error', motivo: (e as Error)?.name ?? 'error_s3' };
  }
  try {
    const lineas = bloques.map((b) => ({
      placa: b.tramite.placa,
      adjuntos: b.soportes.map((s) => ({
        tipo: s.tipo, nombre: nombreAdjunto(s.tipo, formatoAdjunto(s.contentType) ?? 'application/pdf', b.tramite.placa),
      })),
    }));
    const refTramite = bloques[0].tramite;
    const envio = await sendEmail({
      from: entrada.from,
      to: entrada.dest.para,
      cc: entrada.dest.cc.length > 0 ? entrada.dest.cc : undefined,
      subject: renderAsunto(entrada.config.asuntoPlantilla, {
        placa: refTramite.placa, tramite: refTramite.idFlit,
        compania: refTramite.compania, tipoTramite: refTramite.tipoTramite,
      }, entrada.prueba, entrada.ahora),
      html: bloques.length > 1
        ? renderCuerpoVariosTramites(lineas, entrada.prueba)
        : renderCuerpo(refTramite.placa, lineas[0].adjuntos, entrada.prueba),
      attachments: abiertos.adjuntos,
    });
    if (envio.ok) return { ok: true, messageId: envio.messageId };
    // El texto del servidor SMTP puede traer direcciones: al registro va solo el código.
    return { ok: false, codigo: codigoDeFalloEnvio(envio, abiertos.estado), motivo: envio.code ?? 'error_smtp' };
  } finally {
    abiertos.cerrar();
  }
}

/** Procesa una fila ya tomada. No relanza por desenlaces de dominio: todo queda en outbox/registro. */
export async function procesarFilaEnvioSoportes(
  fila: FilaOutboxTomada,
  from: string,
  ahora: Date = new Date(),
): Promise<{ codigo: CodigoResultadoEnvioSoportes }> {
  const manual = fila.origenCola === 'manual' || fila.origenCola === 'reenvio';
  // Automático: anclado a la programación del outbox. Manual sin config_id: puede ir sin abierta (#15151).
  const configAbiertaDb = fila.configId
    ? await configAbiertaPorId(fila.configId)
    : (manual ? null : await configAbierta(fila.companiaId));
  if (!configAbiertaDb && !manual) {
    await aplicarDesenlace(fila, { codigo: 'config_inexistente' }, [], ahora);
    return { codigo: 'config_inexistente' };
  }
  // Manual libre con override: pausada no bloquea (Bug #15200). Automático / sin override sí.
  if (configAbiertaDb?.estado === 'pausada' && !(manual && fila.destinatariosOverride?.para?.length)) {
    await aplicarDesenlace(fila, { codigo: 'config_pausada' }, horasDeConfig(configAbiertaDb), ahora);
    return { codigo: 'config_pausada' };
  }
  const configIdReg = configAbiertaDb?.id ?? fila.configId ?? null;
  const configCorreo = configParaCorreo(configAbiertaDb, fila.companiaId);
  const horas = configAbiertaDb ? horasDeConfig(configAbiertaDb) : [];
  const tipos = tiposParaEnvio(fila.tiposSoporte, configAbiertaDb);
  const prueba = configAbiertaDb?.estado === 'en_prueba';
  const idsTramite = fila.tramitesAgrupados?.length
    ? [...new Set(fila.tramitesAgrupados.map(String))] : [fila.tramiteId];

  const bloques: Array<{ tramiteId: string; tramite: TramiteParaEnviar; soportes: SoporteParaEnviar[] }> = [];
  for (const tid of idsTramite) {
    const tramite = await soportesDeTramite(tid, tipos);
    if (!tramite || tramite.companiaId !== fila.companiaId) {
      await aplicarDesenlace(fila, { codigo: 'config_inexistente', motivo: 'tramite_fuera_de_compania' }, horas, ahora);
      return { codigo: 'config_inexistente' };
    }
    const ev = evaluarSoportes(tipos, tramite.porTipo);
    if (!ev.listo) {
      const motivo = [
        ...ev.faltan.map((t) => `falta ${t}`), ...ev.formatoNoAdmitido.map((t) => `${t} no es PDF ni imagen JPEG/PNG`),
      ].join(', ');
      const parcial = tipos.map((t) => tramite.porTipo.get(t)).filter((s): s is SoporteParaEnviar => Boolean(s));
      const registro: BaseRegistro = {
        tramiteId: tid, companiaId: fila.companiaId, configId: configIdReg, outboxId: fila.id,
        origen: fila.origenCola, modo: prueba ? 'prueba' : 'real', destinatarios: [],
        soportes: soportesDelRegistro(parcial), firmaSoportes: parcial.length ? firmaSoportes(parcial) : null,
        tamanoTotalBytes: parcial.reduce((a, s) => a + s.tamanoBytes, 0), solicitadoPor: fila.solicitadoPorId,
      };
      await aplicarDesenlace(fila, { codigo: 'soportes_incompletos', registro, motivo }, horas, ahora);
      return { codigo: 'soportes_incompletos' };
    }
    bloques.push({
      tramiteId: tid,
      tramite,
      soportes: tipos.map((t) => tramite.porTipo.get(t)!),
    });
  }

  const soportesTodos = bloques.flatMap((b) => b.soportes);
  const firma = soportesTodos.length > 0 ? firmaSoportes(soportesTodos) : null;
  const tamano = soportesTodos.reduce((a, s) => a + s.tamanoBytes, 0);
  const principal = bloques[0];

  if (!prueba && fila.origenCola === 'automatico' && firma
    && await yaEnviadoReal(principal.tramiteId, configIdReg, firma)) {
    await aplicarDesenlace(fila, { codigo: 'ya_enviado' }, horas, ahora);
    return { codigo: 'ya_enviado' };
  }
  if (tamano > MAX_BYTES_ADJUNTOS_ENVIO_SOPORTES) {
    const registro: BaseRegistro = {
      tramiteId: principal.tramiteId, companiaId: fila.companiaId, configId: configIdReg, outboxId: fila.id,
      origen: fila.origenCola, modo: prueba ? 'prueba' : 'real', destinatarios: [],
      soportes: soportesDelRegistro(soportesTodos), firmaSoportes: firma, tamanoTotalBytes: tamano,
      solicitadoPor: fila.solicitadoPorId,
    };
    await aplicarDesenlace(fila, { codigo: 'excede_tope', registro, motivo: `${tamano} bytes` }, horas, ahora);
    return { codigo: 'excede_tope' };
  }

  if (bloques.length > 1) {
    const codigo = await enviarAgrupado({
      fila, config: configAbiertaDb, configId: configIdReg, prueba, bloques, horas, ahora,
      mandar: (suyos, dest) => mandar({
        from, config: configCorreo, tramite: suyos[0].tramite, soportes: suyos[0].soportes, dest, prueba, ahora,
        bloques: suyos.map((b) => ({ tramite: b.tramite, soportes: b.soportes })),
      }),
    });
    return { codigo };
  }

  const resolver = await resolutorDestinatarios(fila, configAbiertaDb, prueba);
  const dest = await resolver(principal.tramiteId);
  const registro: BaseRegistro = {
    tramiteId: principal.tramiteId, companiaId: fila.companiaId, configId: configIdReg, outboxId: fila.id,
    origen: fila.origenCola, modo: prueba ? 'prueba' : 'real', destinatarios: dest.destinatarios,
    soportes: soportesDelRegistro(soportesTodos), firmaSoportes: firma, tamanoTotalBytes: tamano,
    solicitadoPor: fila.solicitadoPorId,
  };
  if (dest.para.length === 0) {
    const codigo = prueba ? 'sin_usuario_prueba' : 'sin_destinatarios';
    await aplicarDesenlace(fila, { codigo, registro }, horas, ahora);
    return { codigo };
  }

  const r = await mandar({
    from, config: configCorreo, tramite: principal.tramite, soportes: principal.soportes, dest, prueba, ahora,
  });
  if (r.ok) {
    await aplicarDesenlace(fila, { codigo: 'enviado', registro, messageId: r.messageId }, horas, ahora);
    return { codigo: 'enviado' };
  }
  await aplicarDesenlace(fila, { codigo: r.codigo, registro, motivo: r.motivo }, horas, ahora);
  return { codigo: r.codigo };
}

export interface ResultadoDrenaje {
  tomadas: number;
  enviados: number;
  reintentos: number;
  cerradas: number;
  bloqueado: 'smtp_off' | 'sin_from' | 'en_vuelo' | null;
}

let drenando = false;

/** Solo tests. */
export function reiniciarEstadoMotorEnvioSoportes(): void {
  drenando = false;
}

/** Drena la cola. Sin From/SMTP no toma nada (no gasta intentos). Un drenaje a la vez por proceso. */
export async function drenarColaEnvioSoportes(opts: {
  tomadoPor: string; limite?: number; ahora?: Date;
}): Promise<ResultadoDrenaje> {
  const vacio = { tomadas: 0, enviados: 0, reintentos: 0, cerradas: 0 };
  const gate = await gateEnvio();
  if (gate.codigo) return { ...vacio, bloqueado: gate.codigo };
  if (drenando) return { ...vacio, bloqueado: 'en_vuelo' };
  drenando = true;
  try {
    const ahora = opts.ahora ?? new Date();
    // Apagado: no sale nada automático (ni siquiera lo ya encolado) aunque lo dispare un envío manual; lo manual y los
    // reenvíos sí. Resuelto aquí para que ningún llamador lo olvide. Encendido de nuevo, se drena todo.
    const incluirAutomaticos = await motorEnvioHabilitado();
    const lote = await tomarLoteEnvioSoportes({ tomadoPor: opts.tomadoPor, limite: opts.limite, ahora, incluirAutomaticos });
    const r: ResultadoDrenaje = { ...vacio, tomadas: lote.length, bloqueado: null };
    for (const fila of lote) {
      try {
        const { codigo } = await procesarFilaEnvioSoportes(fila, gate.from, ahora);
        if (codigo === 'enviado') r.enviados += 1;
        else if (codigo === 'smtp_error' || codigo === 's3_error') r.reintentos += 1;
        else r.cerradas += 1;
      } catch (e) {
        log.error({ err: (e as Error)?.name, outboxId: fila.id, tramiteId: fila.tramiteId },
          'falla inesperada al procesar envío de soportes');
        await liberarEnvioSoportes(fila).catch(() => {});
      }
    }
    return r;
  } finally {
    drenando = false;
  }
}

/** Encola candidatos automáticos para ya (`proximo_intento_en = ahora`): el drenaje del mismo latido los toma. */
async function encolarCandidatos(config: ConfigEnvioSoportes, candidatos: CandidatoEnvio[], ahora: Date): Promise<number> {
  let n = 0;
  for (const c of candidatos) {
    const r = await encolarEnvioSoportes({
      tramiteId: c.tramiteId, companiaId: config.companiaId, configId: config.id,
      firmaSoportes: c.firma, origenCola: 'automatico', ahora,
    });
    if (r.insertado) n += 1;
  }
  return n;
}

const modoDeConfig = (config: ConfigEnvioSoportes): 'real' | 'prueba' =>
  (config.estado === 'en_prueba' ? 'prueba' : 'real');

/**
 * Si la programación solo envía a organismos, el automático ni siquiera toma los trámites de otros organismos: no
 * tendrían destinatario (Bug #15243).
 */
function organismosExclusivos(config: ConfigEnvioSoportes): string[] | undefined {
  const origenes = [...(config.paraOrigenes ?? []), ...(config.ccOrigenes ?? [])];
  return origenes.length > 0 && origenes.every((o) => o === 'organismo') ? [...(config.organismosCodigos ?? [])] : undefined;
}

/**
 * Q2 — disparo al asociar: encola los trámites de la config tocados desde `desde` (soporte alta/asociado/descartado/
 * retirado) que hoy están listos y no tienen ya envío, pendiente o desenlace con esa firma. Misma idempotencia que el
 * slot. `completo = false` si el lote se llenó (el cron no avanza su marca: la siguiente pasada vuelve a mirar).
 * Si la config llega a elegir «al asociar» vs «a horas», es el cron quien deja de llamar esto para esa fila.
 */
export async function encolarIncremental(
  config: ConfigEnvioSoportes,
  desde: Date,
  ahora: Date,
): Promise<{ encolados: number; completo: boolean }> {
  const candidatos = await listarCandidatos({
    companiaId: config.companiaId, configId: config.id, tipos: tiposDeConfig(config), modo: modoDeConfig(config),
    elegibleDesde: config.elegibleDesde, desde, organismosExclusivos: organismosExclusivos(config),
  });
  const encolados = await encolarCandidatos(config, candidatos, ahora);
  return { encolados, completo: candidatos.length < LOTE_ENCOLADO_ENVIO_SOPORTES };
}

/**
 * Barrido completo de una programación en el slot en curso (D1/D7 + Bug #15200). La corrida
 * UNIQUE `(config_id, día, hora)` se reclama con `INSERT … ON CONFLICT DO NOTHING RETURNING`.
 */
export async function encolarSlot(
  config: ConfigEnvioSoportes,
  slot: { dia: string; hora: number },
  ahora: Date,
): Promise<number | null> {
  const [corrida] = filasDe(await db.execute(sql`
    INSERT INTO flito_envio_soportes_corridas (compania_id, config_id, dia, hora)
    VALUES (${config.companiaId}, ${config.id}::uuid, ${slot.dia}::date, ${slot.hora})
    ON CONFLICT (config_id, dia, hora) DO NOTHING
    RETURNING id`));
  if (!corrida) return null;
  const candidatos = await listarCandidatos({
    companiaId: config.companiaId, configId: config.id, tipos: tiposDeConfig(config), modo: modoDeConfig(config),
    elegibleDesde: config.elegibleDesde, organismosExclusivos: organismosExclusivos(config),
  });
  const n = await encolarCandidatos(config, candidatos, ahora);
  await db.execute(sql`UPDATE flito_envio_soportes_corridas SET encolados = ${n} WHERE id = ${String(corrida.id)}::uuid`);
  return n;
}

/**
 * Encolado manual: ignora la firma (decisión explícita de quien envía) y respeta «una pendiente viva». El modo lo
 * decide la config al enviar (Q6): con `en_prueba` el manual también va solo al usuario de prueba.
 */
export async function encolarManual(entrada: {
  companiaId: number;
  tramiteIds: string[];
  tiposSoporte: TipoSoporteEnvio[];
  para?: string[];
  cc?: string[];
  empaquetado?: EmpaquetadoEnvioSoportes;
  userId: number;
}): Promise<{ encolados: number; omitidos: Array<{ tramiteId: string; motivo: string }> }> {
  const config = await configAbierta(entrada.companiaId);
  const tipos = [...new Set(entrada.tiposSoporte.filter(esTipoSoporteEnvio))];
  if (tipos.length === 0) {
    throw new FlitoEnvioSoportesError('Indica al menos un tipo de soporte para enviar', 'soportes_incompletos', 422);
  }
  const enPrueba = config?.estado === 'en_prueba';
  const destOverride = !enPrueba ? overrideDestinatarios(entrada) : null;
  // Pausada no bloquea manual libre con Para (#15200); sin override y pausada → 422.
  if (config?.estado === 'pausada' && !(destOverride && destOverride.para.length > 0)) {
    throw new FlitoEnvioSoportesError('La configuración está pausada: no se puede enviar', 'config_pausada', 422);
  }
  if (!config && (!destOverride || destOverride.para.length === 0)) {
    throw new FlitoEnvioSoportesError(
      'Sin configuración de envío: indica al menos un destinatario en Para', 'sin_destinatarios', 422,
    );
  }
  const empaquetado: EmpaquetadoEnvioSoportes = entrada.empaquetado
    ?? (config?.empaquetadoManualDefecto as EmpaquetadoEnvioSoportes | undefined)
    ?? 'un_correo_por_tramite';
  // Manual libre: config_id NULL (unique por compañía). Si usa defaults de una sola abierta sin override, ancla.
  const configIdManual = destOverride ? null : (config?.id ?? null);
  const ids = [...new Set(entrada.tramiteIds)];
  const omitidos: Array<{ tramiteId: string; motivo: string }> = [];
  const listos: Array<{ tramiteId: string; firma: string }> = [];

  for (const tramiteId of ids) {
    const t = await soportesDeTramite(tramiteId, tipos);
    if (!t || t.companiaId !== entrada.companiaId) {
      omitidos.push({ tramiteId, motivo: 'no_encontrado' });
      continue;
    }
    if (!evaluarSoportes(tipos, t.porTipo).listo) {
      omitidos.push({ tramiteId, motivo: 'soportes_incompletos' });
      continue;
    }
    if (await hayPendienteEnvioSoportes(tramiteId, entrada.companiaId, configIdManual)) {
      omitidos.push({ tramiteId, motivo: 'ya_en_cola' });
      continue;
    }
    const soportes = tipos.map((tp) => t.porTipo.get(tp)!);
    listos.push({ tramiteId, firma: firmaSoportes(soportes) });
  }

  if (listos.length === 0) return { encolados: 0, omitidos };

  if (empaquetado === 'un_correo_varios_tramites' && listos.length > 1) {
    const agrupados = listos.map((l) => l.tramiteId);
    const r = await encolarEnvioSoportes({
      tramiteId: listos[0].tramiteId, companiaId: entrada.companiaId, configId: configIdManual,
      firmaSoportes: listos[0].firma, origenCola: 'manual', solicitadoPorId: entrada.userId, tiposSoporte: tipos,
      destinatariosOverride: destOverride, tramitesAgrupados: agrupados,
    });
    if (!r.insertado) {
      for (const l of listos) omitidos.push({ tramiteId: l.tramiteId, motivo: 'ya_en_cola' });
      return { encolados: 0, omitidos };
    }
    return { encolados: listos.length, omitidos };
  }

  let encolados = 0;
  for (const l of listos) {
    const r = await encolarEnvioSoportes({
      tramiteId: l.tramiteId, companiaId: entrada.companiaId, configId: configIdManual,
      firmaSoportes: l.firma, origenCola: 'manual', solicitadoPorId: entrada.userId, tiposSoporte: tipos,
      destinatariosOverride: destOverride,
    });
    if (r.insertado) encolados += 1;
    else omitidos.push({ tramiteId: l.tramiteId, motivo: 'ya_en_cola' });
  }
  return { encolados, omitidos };
}

/**
 * «Probar envío» (D2): plantilla + adjuntos de UN trámite al usuario de prueba GUARDADO en la config abierta — nunca a
 * una dirección del body ni al usuario de la sesión (anti-relé). No pasa por el outbox; deja registro `probar/prueba`.
 */
export async function probarEnvioSoportes(entrada: {
  companiaId: number;
  tramiteId: string;
  tiposSoporte?: TipoSoporteEnvio[];
  userId: number;
}): Promise<{ ok: boolean; codigo: CodigoResultadoEnvioSoportes; messageId?: string }> {
  const gate = await gateEnvio();
  if (gate.codigo) {
    throw new FlitoEnvioSoportesError('El correo saliente no está configurado: no se puede probar el envío', gate.codigo, 503);
  }
  const config = await configAbierta(entrada.companiaId);
  if (!config) throw new FlitoEnvioSoportesError('La compañía no tiene configuración de envío', 'no_encontrado', 404);
  const dest = destinatarioUsuarioPrueba(await correoUsuario(config.usuarioPruebaId));
  if (dest.para.length === 0) {
    throw new FlitoEnvioSoportesError('La configuración no tiene un usuario de prueba con correo válido',
      'sin_usuario_prueba', 422);
  }
  const tipos = entrada.tiposSoporte?.length
    ? [...new Set(entrada.tiposSoporte.filter(esTipoSoporteEnvio))]
    : tiposDeConfig(config);
  if (tipos.length === 0) {
    throw new FlitoEnvioSoportesError('Indica al menos un tipo de soporte para probar', 'soportes_incompletos', 422);
  }
  const tramite = await soportesDeTramite(entrada.tramiteId, tipos);
  if (!tramite || tramite.companiaId !== entrada.companiaId) {
    throw new FlitoEnvioSoportesError('Trámite no encontrado en esta compañía', 'no_encontrado', 404);
  }
  if (!evaluarSoportes(tipos, tramite.porTipo).listo) {
    throw new FlitoEnvioSoportesError('El trámite no tiene todos los soportes vigentes (PDF o imagen) pedidos',
      'soportes_incompletos', 422);
  }
  const soportes = tipos.map((t) => tramite.porTipo.get(t)!);
  const tamano = soportes.reduce((a, s) => a + s.tamanoBytes, 0);
  if (tamano > MAX_BYTES_ADJUNTOS_ENVIO_SOPORTES) {
    throw new FlitoEnvioSoportesError('Los adjuntos superan 25 MB', 'excede_tope', 422);
  }
  const r = await mandar({ from: gate.from, config, tramite, soportes, dest, prueba: true });
  const codigo: CodigoResultadoEnvioSoportes = r.ok ? 'enviado' : r.codigo;
  await db.transaction(async (tx) => {
    await escribirRegistro(tx, {
      tramiteId: entrada.tramiteId, companiaId: entrada.companiaId, configId: config.id, outboxId: null,
      origen: 'probar', modo: 'prueba', resultado: r.ok ? 'enviado' : 'error', destinatarios: dest.destinatarios,
      soportes: soportesDelRegistro(soportes), firmaSoportes: firmaSoportes(soportes), tamanoTotalBytes: tamano,
      messageId: r.ok ? r.messageId ?? null : null, codigo, motivo: r.ok ? null : r.motivo, solicitadoPor: entrada.userId,
    });
  });
  return r.ok ? { ok: true, codigo, messageId: r.messageId } : { ok: false, codigo };
}
