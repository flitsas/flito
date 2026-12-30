import {
  INTERVALO_OUTLOOK_MAX, INTERVALO_OUTLOOK_MIN, PATRON_REMITENTE_OUTLOOK_MAX, REMITENTES_OUTLOOK_MAX, TENANT_OUTLOOK_MAX,
  TENANTS_COMODIN_OUTLOOK, type EstadoConexionOutlook, type ErrorCallbackOutlook,
} from '@operaciones/shared-types';
import { ApiError } from './api';
import type { ChipTone } from '../components/flit/StatusChip';

// Épica #15147 — helpers puros de la página «Comprobantes desde Outlook» (copy, validación espejo del servidor).

export const RUTA_OUTLOOK = '/flito/comprobantes/outlook';

export const ETIQUETA_ESTADO: Record<EstadoConexionOutlook, string> = {
  activa: 'Activa', pausada_auth: 'Pausada', desconectada: 'Sin conectar',
};
export const TONO_ESTADO: Record<EstadoConexionOutlook, ChipTone> = {
  activa: 'success', pausada_auth: 'warning', desconectada: 'draft',
};

/** Espejo del Zod del servidor: un correo (`ana@ejemplo.com`) o un dominio (`@ejemplo.com`), en minúsculas. */
const RE_CORREO = /^[^\s@]+@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const RE_DOMINIO = /^@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

export function normalizarPatron(texto: string): string {
  return texto.trim().toLowerCase();
}

/** `null` si es válido; si no, el copy del error en línea (nunca incluye el valor tecleado). */
export function errorDePatron(crudo: string, actuales: readonly string[]): string | null {
  const p = normalizarPatron(crudo);
  if (p === '') return 'Escribe un correo o un dominio.';
  if (p.length > PATRON_REMITENTE_OUTLOOK_MAX || !(RE_CORREO.test(p) || RE_DOMINIO.test(p))) {
    return 'Usa un correo (ana@ejemplo.com) o un dominio (@ejemplo.com).';
  }
  if (actuales.includes(p)) return 'Ese remitente ya está en la lista.';
  if (actuales.length >= REMITENTES_OUTLOOK_MAX) return `Puedes autorizar hasta ${REMITENTES_OUTLOOK_MAX} remitentes.`;
  return null;
}

/** Intervalo entero entre el mínimo y el máximo del servidor. */
export function errorDeIntervalo(valor: string): string | null {
  if (valor.trim() === '') return `Indica al menos ${INTERVALO_OUTLOOK_MIN} minutos.`;
  const n = Number(valor);
  if (!Number.isInteger(n) || n < INTERVALO_OUTLOOK_MIN) return `Indica al menos ${INTERVALO_OUTLOOK_MIN} minutos.`;
  if (n > INTERVALO_OUTLOOK_MAX) return `Indica como máximo ${INTERVALO_OUTLOOK_MAX} minutos (un día).`;
  return null;
}

export const COPY_ERROR_CALLBACK: Record<ErrorCallbackOutlook, { titulo: string; cuerpo: string; reintentar: boolean }> = {
  acceso_denegado: { titulo: 'No se completó la conexión con Microsoft.', cuerpo: 'Cancelaste o no aceptaste el permiso. Puedes intentarlo de nuevo.', reintentar: true },
  state_invalido: { titulo: 'La conexión con Microsoft expiró.', cuerpo: 'Por seguridad el intento ya no es válido. Vuelve a conectar.', reintentar: true },
  intercambio_fallido: { titulo: 'No se completó la conexión con Microsoft.', cuerpo: 'Microsoft no confirmó el acceso. Puedes intentarlo de nuevo.', reintentar: true },
  sin_refresh: { titulo: 'Microsoft no dejó el acceso continuo.', cuerpo: 'Sin ese permiso no podemos leer tu buzón por ti. Vuelve a conectar y acepta todos los permisos.', reintentar: true },
  buzon_ilegible: { titulo: 'No pudimos identificar tu buzón.', cuerpo: 'Vuelve a conectar con la cuenta de Microsoft donde te llegan los comprobantes.', reintentar: true },
  no_configurado: { titulo: 'Outlook no está disponible en este ambiente.', cuerpo: 'Avisa a quien administra FLITO.', reintentar: false },
};
export const COPY_ERROR_CALLBACK_GENERICO = COPY_ERROR_CALLBACK.intercambio_fallido;

/** `indices` de los patrones que el servidor rechazó (400 `REMITENTE_INVALIDO`); `null` si el error es otro. */
export function indicesInvalidos(e: unknown): number[] | null {
  if (!(e instanceof ApiError) || e.status !== 400) return null;
  const d = e.rawDetails as { indices?: unknown } | null | undefined;
  return Array.isArray(d?.indices) ? d.indices.filter((i): i is number => Number.isInteger(i)) : null;
}

/** 503 `no_disponible`: el ambiente no tiene Entra configurado (o falta Redis). */
export function esNoDisponible(e: unknown): boolean {
  return e instanceof ApiError && e.status === 503;
}

/** «hace 12 min», «hace 3 h», «hace 2 d» (sin Intl.RelativeTimeFormat para no depender del locale del navegador). */
export function hace(iso: string | null, ahora = Date.now()): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  const min = Math.max(0, Math.round((ahora - t) / 60_000));
  if (min < 1) return 'hace un momento';
  if (min < 60) return `hace ${min} min`;
  if (min < 60 * 24) return `hace ${Math.round(min / 60)} h`;
  return `hace ${Math.round(min / (60 * 24))} d`;
}

// ── Configuración global (espejo del Zod del servidor; el servidor sigue siendo la autoridad) ──────────────────────
const RE_GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const RE_DOMINIO_TENANT = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

/** Recorta y pasa a minúsculas (el servidor hace lo mismo con el client id). */
export const normalizarIdEntra = (texto: string): string => texto.trim().toLowerCase();

/** `null` si es válido; si no, el copy del error en línea (nunca incluye el valor tecleado). */
export function errorDeClientId(crudo: string): string | null {
  const v = normalizarIdEntra(crudo);
  if (v === '') return 'Escribe el ID de aplicación (Client ID).';
  return RE_GUID.test(v) ? null : 'El ID de aplicación debe ser un identificador con formato 00000000-0000-0000-0000-000000000000.';
}

export function errorDeTenantId(crudo: string): string | null {
  const v = normalizarIdEntra(crudo);
  if (v === '') return 'Escribe el ID de directorio (Tenant ID).';
  if (v.length > TENANT_OUTLOOK_MAX) return `El tenant admite hasta ${TENANT_OUTLOOK_MAX} caracteres.`;
  if (RE_GUID.test(v) || RE_DOMINIO_TENANT.test(v) || (TENANTS_COMODIN_OUTLOOK as readonly string[]).includes(v)) return null;
  return 'Usa el ID de directorio (un identificador), el dominio del tenant (contoso.onmicrosoft.com) o common, organizations o consumers.';
}

/**
 * Lleva el navegador al salto del API (`…/oauth/arrancar`) con un formulario `POST`: es el host que recibe el callback y
 * el que debe poner la cookie que ata la autorización a este navegador. Solo https (http únicamente en localhost).
 */
export function irAAutorizar({ url, boleto }: { url: string; boleto: string }): void {
  const destino = new URL(url);
  const local = destino.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(destino.hostname);
  if (destino.protocol !== 'https:' && !local) throw new Error('url');
  const formulario = document.createElement('form');
  formulario.method = 'post';
  formulario.action = destino.toString();
  const campo = document.createElement('input');
  campo.type = 'hidden';
  campo.name = 'boleto';
  campo.value = boleto;
  formulario.append(campo);
  document.body.append(formulario);
  formulario.submit();
}
