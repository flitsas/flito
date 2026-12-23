// Bug #15243 — una fila agrupada (varios trámites) sale como un correo por destinatario, no como uno solo al comprador
// del primero. Cada correo que sale deja su acta por trámite EN EL ACTO; un reintento lee esas actas y manda solo lo que
// faltó (sin columna nueva: `outbox_id` + trámite + firma + correo).
import { and, eq, sql } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { flitoEnvioSoportesOutbox, flitoEnvioSoportesRegistro } from '../../db/schema.js';
import type { FilaOutboxTomada } from './flito-envio-soportes.cola.js';
import type { ConfigEnvioSoportes } from './flito-envio-soportes.config.js';
import { agruparPorDestinatario, type DestinatariosResueltos } from './flito-envio-soportes.destinatarios.js';
import type { SoporteParaEnviar, TramiteParaEnviar } from './flito-envio-soportes.elegibilidad.js';
import { proximoSlotBogota } from './flito-envio-soportes.horas.js';
import {
  escribirHistorialTramite, escribirRegistro, soportesDelRegistro, type BaseRegistro, type EntradaRegistro,
} from './flito-envio-soportes.registro.js';
import { resolutorDestinatarios } from './flito-envio-soportes.resolucion.js';
import {
  CODIGOS_ERROR_TERMINAL, CODIGOS_TRANSITORIOS, desenlaceTrasIntento, firmaSoportes,
  type CodigoResultadoEnvioSoportes,
} from './flito-envio-soportes.tipos.js';

export type ResultadoMandar =
  | { ok: true; messageId?: string }
  | { ok: false; codigo: CodigoResultadoEnvioSoportes; motivo: string };

export interface BloqueEnvio {
  tramiteId: string;
  tramite: TramiteParaEnviar;
  soportes: SoporteParaEnviar[];
}

/** Tope de actas de una fila: trámites del envío manual por correos distintos. */
const MAX_ACTAS_FILA = 5000;

interface ActaPendiente {
  base: BaseRegistro;
  codigo: CodigoResultadoEnvioSoportes;
  motivo?: string | null;
}

const clave = (tramiteId: string, firma: string, correo: string): string => `${tramiteId}|${firma}|${correo}`;

/** Lo que esta fila ya entregó en intentos anteriores. */
async function yaEntregado(outboxId: string, modo: 'real' | 'prueba') {
  const actas = await db.select({
    tramiteId: flitoEnvioSoportesRegistro.tramiteId,
    firmaSoportes: flitoEnvioSoportesRegistro.firmaSoportes,
    destinatarios: flitoEnvioSoportesRegistro.destinatarios,
  }).from(flitoEnvioSoportesRegistro).where(and(
    eq(flitoEnvioSoportesRegistro.outboxId, outboxId),
    eq(flitoEnvioSoportesRegistro.resultado, 'enviado'),
    eq(flitoEnvioSoportesRegistro.modo, modo),
  )).limit(MAX_ACTAS_FILA);
  return {
    tramites: new Set(actas.map((a) => a.tramiteId)),
    correos: new Set(actas.flatMap((a) => (a.destinatarios ?? [])
      .map((d) => clave(a.tramiteId, a.firmaSoportes ?? '', d.correo)))),
  };
}

export async function enviarAgrupado(entrada: {
  fila: FilaOutboxTomada;
  config: ConfigEnvioSoportes | null;
  configId: string | null;
  prueba: boolean;
  bloques: BloqueEnvio[];
  horas: number[];
  ahora: Date;
  mandar: (bloques: BloqueEnvio[], dest: DestinatariosResueltos) => Promise<ResultadoMandar>;
}): Promise<CodigoResultadoEnvioSoportes> {
  const { fila, config, configId, prueba, bloques, horas, ahora } = entrada;
  const modo = prueba ? 'prueba' as const : 'real' as const;
  const cond = sql`${flitoEnvioSoportesOutbox.id} = ${fila.id} AND ${flitoEnvioSoportesOutbox.version} = ${fila.version}`;
  const porId = new Map(bloques.map((b) => [b.tramiteId, b]));
  const baseDe = (b: BloqueEnvio, destinatarios: BaseRegistro['destinatarios']): BaseRegistro => ({
    tramiteId: b.tramiteId, companiaId: fila.companiaId, configId, outboxId: fila.id, origen: fila.origenCola, modo,
    destinatarios, soportes: soportesDelRegistro(b.soportes), firmaSoportes: firmaSoportes(b.soportes),
    tamanoTotalBytes: b.soportes.reduce((a, s) => a + s.tamanoBytes, 0), solicitadoPor: fila.solicitadoPorId,
  });

  const previo = await yaEntregado(fila.id, modo);
  const resolver = await resolutorDestinatarios(fila, config, prueba);
  const sinDestinatarios: BloqueEnvio[] = [];
  const porEnviar: Array<{ tramiteId: string; destinatarios: DestinatariosResueltos['destinatarios'] }> = [];
  for (const b of bloques) {
    const dest = await resolver(b.tramiteId);
    if (dest.para.length === 0) {
      sinDestinatarios.push(b);
      continue;
    }
    const firma = firmaSoportes(b.soportes);
    porEnviar.push({
      tramiteId: b.tramiteId,
      destinatarios: dest.destinatarios.filter((d) => !previo.correos.has(clave(b.tramiteId, firma, d.correo))),
    });
  }

  const fallos: ActaPendiente[] = [];
  const conHistorial = new Set(previo.tramites);
  let enviados = previo.tramites.size;
  for (const grupo of agruparPorDestinatario(porEnviar)) {
    const suyos = grupo.tramiteIds.map((id) => porId.get(id)!);
    // Muchos correos pueden pasar del arrendamiento: se renueva para que otro drenaje no tome la fila.
    await db.update(flitoEnvioSoportesOutbox).set({ tomadoEn: new Date() }).where(cond);
    const r = await entrada.mandar(suyos, grupo.dest);
    if (!r.ok) {
      fallos.push(...suyos.map((b) => ({ base: baseDe(b, grupo.dest.destinatarios), codigo: r.codigo, motivo: r.motivo })));
      continue;
    }
    enviados += 1;
    await db.transaction(async (tx) => {
      for (const b of suyos) {
        const reg: EntradaRegistro = {
          ...baseDe(b, grupo.dest.destinatarios), resultado: 'enviado', codigo: 'enviado', messageId: r.messageId ?? null,
        };
        await escribirRegistro(tx, reg);
        if (!conHistorial.has(b.tramiteId)) await escribirHistorialTramite(tx, reg);
        conHistorial.add(b.tramiteId);
      }
    });
  }

  // Manda el fallo que se puede reintentar; si no hay, el terminal.
  const codigos = fallos.map((f) => f.codigo);
  const codigo: CodigoResultadoEnvioSoportes = codigos.find((c) => CODIGOS_TRANSITORIOS.has(c))
    ?? codigos.find((c) => CODIGOS_ERROR_TERMINAL.has(c))
    ?? codigos[0]
    ?? (enviados > 0 ? 'enviado' : prueba ? 'sin_usuario_prueba' : 'sin_destinatarios');

  const d = desenlaceTrasIntento({ codigo, intentosActuales: fila.intentos });
  const base = { tomadoPor: null, tomadoEn: null, ultimoResultado: codigo, updatedAt: ahora };
  if (d.accion === 'pendiente_sin_intento') {
    await db.update(flitoEnvioSoportesOutbox).set(base).where(cond);
    return codigo;
  }
  const escribirActas = async (tx: Parameters<typeof escribirRegistro>[0], actas: ActaPendiente[], resultado: 'error' | 'omitido') => {
    for (const a of actas) {
      await escribirRegistro(tx, { ...a.base, resultado, codigo: a.codigo, messageId: null, motivo: a.motivo ?? null });
    }
  };
  if (d.accion === 'reintentar') {
    await db.update(flitoEnvioSoportesOutbox).set({
      ...base, intentos: d.intentos, ultimoIntentoEn: ahora, proximoIntentoEn: proximoSlotBogota(horas, ahora),
    }).where(cond);
    await db.transaction((tx) => escribirActas(tx, fallos, 'error'));
    return codigo;
  }
  const estado = d.accion;
  const intentos = d.accion === 'enviado' ? Math.min(fila.intentos + 1, 5) : d.accion === 'error' ? d.intentos : fila.intentos;
  await db.transaction(async (tx) => {
    const cerradas = await tx.update(flitoEnvioSoportesOutbox)
      .set({ ...base, estado, intentos, ultimoIntentoEn: ahora })
      .where(cond).returning({ id: flitoEnvioSoportesOutbox.id });
    if (cerradas.length === 0) return;
    await escribirActas(tx, fallos, estado === 'error' ? 'error' : 'omitido');
    await escribirActas(tx, sinDestinatarios.map((b) => ({
      base: baseDe(b, []), codigo: prueba ? 'sin_usuario_prueba' as const : 'sin_destinatarios' as const,
    })), 'omitido');
  });
  return codigo;
}
