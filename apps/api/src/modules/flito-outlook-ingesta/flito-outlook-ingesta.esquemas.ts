// Épica #15147 (ADR-0066) — Validación Zod de `/api/flito/outlook`. Todo lo que entra se valida aquí, en el servidor.
import { z } from 'zod';
import {
  ADMIN_CONEXIONES_OUTLOOK_LIMITE_DEFECTO, ADMIN_CONEXIONES_OUTLOOK_LIMITE_MAX,
  HISTORIAL_OUTLOOK_LIMITE_DEFECTO, HISTORIAL_OUTLOOK_LIMITE_MAX,
  INTERVALO_OUTLOOK_MAX, INTERVALO_OUTLOOK_MIN,
  PATRON_REMITENTE_OUTLOOK_MAX, REMITENTES_OUTLOOK_MAX, TENANT_OUTLOOK_MAX, TENANTS_COMODIN_OUTLOOK,
} from '@operaciones/shared-types';
import { OutlookRemitenteInvalidoError } from './flito-outlook-ingesta.errors.js';

/** Una etiqueta DNS (sin guiones en los extremos, ≤63) y un TLD alfabético de 2 a 63. */
const DOMINIO = String.raw`(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}`;
/** Parte local: sin puntos en los extremos ni dobles, ≤64. Subconjunto prudente de lo que admite RFC 5322. */
const LOCAL = String.raw`[a-z0-9_%+'-]+(?:\.[a-z0-9_%+'-]+)*`;
const RE_CORREO = new RegExp(`^${LOCAL}@${DOMINIO}$`);
const RE_DOMINIO = new RegExp(`^@${DOMINIO}$`);

/** Normaliza (recorta y pasa a minúsculas) un patrón de remitente. */
export const normalizarPatron = (valor: string): string => valor.trim().toLowerCase();

/** `true` si es un correo exacto (`ana@empresa.com`) o un dominio (`@empresa.com`) bien formado. */
export function esPatronValido(valor: string): boolean {
  if (valor.length === 0 || valor.length > PATRON_REMITENTE_OUTLOOK_MAX) return false;
  if (valor.startsWith('@')) return RE_DOMINIO.test(valor);
  const [local] = valor.split('@');
  return local.length <= 64 && RE_CORREO.test(valor);
}

/** Normaliza, valida y deduplica (sin distinguir mayúsculas). 400 con los ÍNDICES inválidos, sin repetir su valor. */
export function validarPatrones(crudos: string[]): string[] {
  const normalizados = crudos.map(normalizarPatron);
  const invalidos = normalizados.flatMap((p, i) => (esPatronValido(p) ? [] : [i]));
  if (invalidos.length > 0) throw new OutlookRemitenteInvalidoError(invalidos);
  const unicos = [...new Set(normalizados)];
  if (unicos.length > REMITENTES_OUTLOOK_MAX) throw new OutlookRemitenteInvalidoError([]);
  return unicos;
}

/** `PUT /remitentes` y `PUT /admin/conexiones/:id/remitentes`. La validez de cada patrón la juzga el servicio (400 con índices). */
export const guardarRemitentesBodySchema = z.object({
  patrones: z.array(z.string().max(PATRON_REMITENTE_OUTLOOK_MAX * 2)).max(REMITENTES_OUTLOOK_MAX),
}).strict();

/** `PATCH /conexion`: solo la frecuencia, en minutos enteros dentro de [5, 1440]. */
export const editarConexionBodySchema = z.object({
  intervaloMinutos: z.number().int().min(INTERVALO_OUTLOOK_MIN).max(INTERVALO_OUTLOOK_MAX).optional(),
}).strict();

export const paramsConexionSchema = z.object({ id: z.uuid() });

export const queryAdminConexionesSchema = z.object({
  limite: z.coerce.number().int().min(1).max(ADMIN_CONEXIONES_OUTLOOK_LIMITE_MAX).default(ADMIN_CONEXIONES_OUTLOOK_LIMITE_DEFECTO),
  desde: z.coerce.number().int().min(0).default(0),
});

/** `GET /historial?limite=&desde=` — paginación; sin filtros PII en query. */
export const queryHistorialSchema = z.object({
  limite: z.coerce.number().int().min(1).max(HISTORIAL_OUTLOOK_LIMITE_MAX).default(HISTORIAL_OUTLOOK_LIMITE_DEFECTO),
  desde: z.coerce.number().int().min(0).default(0),
});

/** `POST /oauth/arrancar` (formulario): solo el boleto. */
export const cuerpoArrancarSchema = z.object({ boleto: z.string().max(200) }).strict();

/** `GET /oauth/callback`: `code` y `state` en el query, o el `error` de Entra. Nada se loguea. */
export const queryCallbackSchema = z.object({
  state: z.string().max(200).optional(),
  code: z.string().max(4096).optional(),
  error: z.string().max(200).optional(),
});

// ── Configuración global (`PUT /config`) ──────────────────────────────────────────────────────────────────────────
const RE_GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const RE_TENANT_DOMINIO = new RegExp(`^${DOMINIO}$`);

/** Id de aplicación de Entra: un GUID. Se recorta y se pasa a minúsculas. */
const clientIdSchema = z.string().trim().toLowerCase().refine((v) => RE_GUID.test(v), 'El id de aplicación debe ser un GUID.');

/** Tenant: GUID, dominio del tenant (`contoso.onmicrosoft.com`) o `common` / `organizations` / `consumers`. */
const tenantIdSchema = z.string().trim().toLowerCase().max(TENANT_OUTLOOK_MAX).refine(
  (v) => RE_GUID.test(v) || (TENANTS_COMODIN_OUTLOOK as readonly string[]).includes(v) || RE_TENANT_DOMINIO.test(v),
  'El tenant debe ser un GUID, un dominio (contoso.onmicrosoft.com) o common / organizations / consumers.',
);

/**
 * `PUT /config`. `.strict()`: cualquier otra clave (`clientSecret`, `encKey`, `redirectUri`…) es un 400; esos valores solo viven
 * en el ambiente. Los tres campos son obligatorios: el PUT reemplaza la configuración.
 */
export const guardarConfigBodySchema = z.object({
  clientId: clientIdSchema,
  tenantId: tenantIdSchema,
  ingestaActiva: z.boolean(),
}).strict();
