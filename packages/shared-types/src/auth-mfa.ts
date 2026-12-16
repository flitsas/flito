/**
 * Épica #14706 (ADR-0059) — doble factor TOTP opt-in y correo obligatorio. Contrato entre `apps/api` y `apps/web`.
 *
 * El login responde ramificado: `estado: 'sesion'` (token de sesión, como hasta ahora) o `estado: 'desafio'` (token de
 * desafío de un solo uso y los pasos que faltan, en orden). El desafío NO es una sesión: no pasa `authMiddleware` y no
 * se guarda en `localStorage`.
 */

/** Pasos pendientes del desafío de login, en el orden en que se resuelven. */
export type PendienteDesafio = 'mfa' | 'mfa_vincular' | 'correo';

/** Estado MFA derivado de un usuario: `activo` si tiene secreto vigente; `pendiente` si hay una vinculación sin confirmar. */
export type EstadoMfa = 'inactivo' | 'pendiente' | 'activo';

/** Login (o paso del desafío) que termina en sesión. `avisoMfa` solo viene si se entró con un código de respaldo. */
export interface RespuestaSesion<U = unknown> {
  estado: 'sesion';
  token: string;
  user: U;
  avisoMfa?: { codigosRespaldoRestantes: number };
}

/** Login que exige uno o más pasos más. `expiraEn` es ISO 8601. */
export interface RespuestaDesafio {
  estado: 'desafio';
  desafio: string;
  pendiente: PendienteDesafio[];
  expiraEn: string;
}

/** Respuesta de `POST /api/auth/login` y de los pasos `POST /api/auth/desafio/*`. */
export type RespuestaLogin<U = unknown> = RespuestaSesion<U> | RespuestaDesafio;

/** Datos para vincular la app autenticadora. Se muestran una sola vez; nunca se loguean. */
export interface VinculacionMfa {
  otpauthUri: string;
  qrDataUrl: string;
  /** Secreto en Base32, para teclearlo a mano si no se puede escanear el QR. */
  clave: string;
}

/** Códigos de respaldo de un solo uso, en claro solo en esta respuesta (formato `XXXXX-XXXXX`). */
export interface CodigosRespaldoMfa {
  codigosRespaldo: string[];
}

/** `GET /api/auth/mfa`: estado del doble factor del propio usuario. `activadoEn` es ISO 8601. */
export interface EstadoMfaPropio {
  estado: EstadoMfa;
  exigido: boolean;
  activadoEn: string | null;
  codigosRespaldoRestantes: number;
}

/** Resumen MFA por fila en `GET /api/users`. */
export interface MfaResumenUsuario {
  estado: EstadoMfa;
  exigido: boolean;
}

// ── Payloads de las rutas nuevas ─────────────────────────────────────────────────────────────────
// `codigo` = 6 dígitos (TOTP) o 10 caracteres Base32 (respaldo; se acepta con guion y espacios, el API normaliza).

/** `POST /api/auth/desafio/verificar`. */
export interface VerificarDesafioPayload { desafio: string; codigo: string }
/** `POST /api/auth/desafio/vincular`. */
export interface VincularDesafioPayload { desafio: string }
/** `POST /api/auth/desafio/vincular/confirmar`. Responde `RespuestaSesion & CodigosRespaldoMfa`. */
export interface ConfirmarVinculacionDesafioPayload { desafio: string; codigo: string }
/** `POST /api/auth/desafio/correo`. */
export interface CorreoDesafioPayload { desafio: string; email: string }

/** `POST /api/auth/mfa/vincular`. */
export interface VincularMfaPayload { password: string }
/** `POST /api/auth/mfa/vincular/confirmar` (6 dígitos del secreto pendiente). */
export interface ConfirmarVinculacionMfaPayload { codigo: string }
/** `POST /api/auth/mfa/rotar` y `POST /api/auth/mfa/desactivar`. */
export interface ReautenticacionMfaPayload { password: string; codigo: string }

/** `PUT /api/users/:id/mfa/exigencia`. */
export interface ExigenciaMfaPayload { exigido: boolean }
/** Respuesta de `PUT /api/users/:id/mfa/exigencia`. */
export interface ExigenciaMfaRespuesta { ok: true; exigido: boolean }

/** Códigos de respaldo que se emiten por vinculación. */
export const MFA_CODIGOS_RESPALDO = 10;
