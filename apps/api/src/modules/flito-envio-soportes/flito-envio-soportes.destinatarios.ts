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

/** Para/CC escritos en el modal de envío manual o reenvío (origen `libre` en el acta). */
export function destinatariosDesdeManual(entrada: { para: readonly string[]; cc: readonly string[] }): DestinatariosResueltos {
  const porCorreo = new Map<string, DestinatarioEnvioSoportes>();
  const poner = (raw: string, rol: 'para' | 'cc') => {
    const correo = normalizar(raw);
    if (!isValidEmail(correo) || porCorreo.has(correo)) return;
    porCorreo.set(correo, { correo, origen: 'libre', rol });
  };
  for (const c of entrada.para) poner(c, 'para');
  for (const c of entrada.cc) poner(c, 'cc');
  const destinatarios = [...porCorreo.values()];
  return {
    para: destinatarios.filter((d) => d.rol === 'para').map((d) => d.correo),
    cc: destinatarios.filter((d) => d.rol === 'cc').map((d) => d.correo),
    destinatarios,
  };
}

/** Único destinatario en `en_prueba` y en «Probar envío»: el usuario de prueba GUARDADO en la config (anti-relé). */
export function destinatarioUsuarioPrueba(email: string | null | undefined): DestinatariosResueltos {
  const correo = normalizar(email ?? '');
  if (!isValidEmail(correo)) return { para: [], cc: [], destinatarios: [] };
  return { para: [correo], cc: [], destinatarios: [{ correo, origen: 'usuario_prueba', rol: 'para' }] };
}
