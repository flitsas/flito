// Épica #14712 (ADR-0060 + delta D2) + Bug #15200 — resolución Para/CC por fila de config. Orígenes combinables:
// comprador, compañía, libre y organismo (correos OT del catálogo). Función pura (tests P1); la carga desde BD vive
// en el motor.
import { isValidEmail } from '../../services/email.js';
import type {
  DestinatarioEnvioSoportes, OrigenDestinatarioEnvioSoportes,
} from '../../db/schema/flito-envio-soportes.js';

export interface ConfigDestinatariosEnvio {
  paraOrigenes: readonly OrigenDestinatarioEnvioSoportes[];
  ccOrigenes: readonly OrigenDestinatarioEnvioSoportes[];
  paraLibres: readonly string[];
  ccLibres: readonly string[];
}

export interface FuentesDestinatariosEnvio {
  /** `compradorPrincipal.correo` (orden 0) — NO `correo_gestor`. */
  correoComprador: string | null;
  correosCompania: readonly string[];
  /**
   * Correos de organismos de tránsito (`organismos_transito_config.correo_envio_soportes`) ya filtrados:
   * null/inválidos omitidos en la carga. Bug #15200.
   */
  correosOrganismos?: readonly string[];
}

export interface DestinatariosResueltos {
  para: string[];
  cc: string[];
  destinatarios: DestinatarioEnvioSoportes[];
}

const normalizar = (email: string): string => email.trim().toLowerCase();

/**
 * Para primero y luego CC; un correo repetido se queda con el primer rol que lo pidió, así que si choca gana Para.
 * Correos inválidos se omiten (no fallan aquí: el motor mira `para.length`). OT sin correo no aporta (no bloquea).
 */
export function resolverDestinatarios(
  config: ConfigDestinatariosEnvio,
  fuentes: FuentesDestinatariosEnvio,
): DestinatariosResueltos {
  const porCorreo = new Map<string, DestinatarioEnvioSoportes>();
  const poner = (raw: string | null | undefined, origen: OrigenDestinatarioEnvioSoportes, rol: 'para' | 'cc') => {
    if (!raw) return;
    const correo = normalizar(raw);
    if (!isValidEmail(correo) || porCorreo.has(correo)) return;
    porCorreo.set(correo, { correo, origen, rol });
  };
  const volcar = (origenes: readonly OrigenDestinatarioEnvioSoportes[], libres: readonly string[], rol: 'para' | 'cc') => {
    for (const origen of origenes) {
      if (origen === 'comprador') poner(fuentes.correoComprador, 'comprador', rol);
      else if (origen === 'compania') for (const c of fuentes.correosCompania) poner(c, 'compania', rol);
      else if (origen === 'libre') for (const c of libres) poner(c, 'libre', rol);
      else if (origen === 'organismo') for (const c of fuentes.correosOrganismos ?? []) poner(c, 'organismo', rol);
    }
  };
  volcar(config.paraOrigenes, config.paraLibres, 'para');
  volcar(config.ccOrigenes, config.ccLibres, 'cc');

  const destinatarios = [...porCorreo.values()];
  return {
    para: destinatarios.filter((d) => d.rol === 'para').map((d) => d.correo),
    cc: destinatarios.filter((d) => d.rol === 'cc').map((d) => d.correo),
    destinatarios,
  };
}

const armar = (destinatarios: DestinatarioEnvioSoportes[]): DestinatariosResueltos => ({
  para: destinatarios.filter((d) => d.rol === 'para').map((d) => d.correo),
  cc: destinatarios.filter((d) => d.rol === 'cc').map((d) => d.correo),
  destinatarios,
});

/** Sin nadie en Para (el filtro de organismo lo vació), la copia pasa a Para: el correo necesita un `to`. */
export function promoverCcSiSinPara(d: DestinatariosResueltos): DestinatariosResueltos {
  if (d.para.length > 0 || d.cc.length === 0) return d;
  return armar(d.destinatarios.map((x) => ({ ...x, rol: 'para' as const })));
}

/** Lo que el servidor sabe de UN trámite para completar o recortar el Para/CC escrito (Bug #15243). */
export interface ContextoManualTramite {
  /** Comprador del trámite cuando la programación incluye el origen `comprador`: se suma en ese rol. */
  comprador?: { correo: string | null; rol: 'para' | 'cc' } | null;
  /** Correos de organismos de tránsito (en minúsculas) → si es el organismo de ESTE trámite. */
  organismos?: ReadonlyMap<string, boolean>;
}

/**
 * Para/CC escritos en el modal de envío manual o reenvío (origen `libre` en el acta). El modal precarga correos de
 * organismos, así que el correo de un organismo solo recibe los trámites de ese organismo. El comprador se suma en su
 * rol; un correo repetido queda una vez y gana Para.
 */
export function destinatariosDesdeManual(
  entrada: { para: readonly string[]; cc: readonly string[] },
  contexto: ContextoManualTramite = {},
): DestinatariosResueltos {
  const porCorreo = new Map<string, DestinatarioEnvioSoportes>();
  let vetadoEnPara = false;
  const poner = (raw: string | null | undefined, rol: 'para' | 'cc', esComprador = false) => {
    const correo = normalizar(raw ?? '');
    if (!isValidEmail(correo) || porCorreo.has(correo)) return;
    const suyo = esComprador ? undefined : contexto.organismos?.get(correo);
    if (suyo === false) {
      vetadoEnPara ||= rol === 'para';
      return;
    }
    const esDelTramite = correo === normalizar(contexto.comprador?.correo ?? '');
    porCorreo.set(correo, { correo, origen: esDelTramite ? 'comprador' : suyo ? 'organismo' : 'libre', rol });
  };
  const comprador = contexto.comprador;
  for (const c of entrada.para) poner(c, 'para');
  if (comprador?.rol === 'para') poner(comprador.correo, 'para', true);
  for (const c of entrada.cc) poner(c, 'cc');
  if (comprador?.rol === 'cc') poner(comprador.correo, 'cc', true);
  const r = armar([...porCorreo.values()]);
  return vetadoEnPara ? promoverCcSiSinPara(r) : r;
}

export interface GrupoEnvio {
  tramiteIds: string[];
  dest: DestinatariosResueltos;
}

/**
 * Envío agrupado (Bug #15243): un correo por cada CONJUNTO de trámites que le toca a alguien. Comparten correo solo
 * quienes reciben exactamente los mismos trámites, así que nadie ve adjuntos (ni Para/CC) de un trámite ajeno.
 */
export function agruparPorDestinatario(
  porTramite: ReadonlyArray<{ tramiteId: string; destinatarios: readonly DestinatarioEnvioSoportes[] }>,
): GrupoEnvio[] {
  const porCorreo = new Map<string, { destinatario: DestinatarioEnvioSoportes; tramiteIds: string[] }>();
  for (const { tramiteId, destinatarios } of porTramite) {
    for (const d of destinatarios) {
      const previo = porCorreo.get(d.correo);
      if (!previo) porCorreo.set(d.correo, { destinatario: d, tramiteIds: [tramiteId] });
      else {
        previo.tramiteIds.push(tramiteId);
        if (d.rol === 'para') previo.destinatario = { ...previo.destinatario, rol: 'para' };
      }
    }
  }
  const grupos = new Map<string, { tramiteIds: string[]; destinatarios: DestinatarioEnvioSoportes[] }>();
  for (const { destinatario, tramiteIds } of porCorreo.values()) {
    const clave = tramiteIds.join('|');
    const g = grupos.get(clave) ?? { tramiteIds, destinatarios: [] };
    g.destinatarios.push(destinatario);
    grupos.set(clave, g);
  }
  return [...grupos.values()].map((g) => ({
    tramiteIds: g.tramiteIds, dest: promoverCcSiSinPara(armar(g.destinatarios)),
  }));
}

/** Único destinatario en `en_prueba` y en «Probar envío»: el usuario de prueba GUARDADO en la config (anti-relé). */
export function destinatarioUsuarioPrueba(email: string | null | undefined): DestinatariosResueltos {
  const correo = normalizar(email ?? '');
  if (!isValidEmail(correo)) return { para: [], cc: [], destinatarios: [] };
  return { para: [correo], cc: [], destinatarios: [{ correo, origen: 'usuario_prueba', rol: 'para' }] };
}
