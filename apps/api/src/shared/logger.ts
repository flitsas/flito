import pino from 'pino';
import { env } from '../config/env.js';

/**
 * Campos que jamás deben aparecer en logs (ISO 27001 A.8.11). Exportado para que un test pueda
 * comprobar la redacción real con un pino propio (el de aquí usa pino-pretty en un worker).
 *
 * `*.x` en fast-redact solo cubre UN nivel de anidamiento: `log.info({ clientSecret })` lo dejaba en
 * claro. Las claves del acceso a FLIT 2 (HU #13061) van por eso también en la raíz.
 */
export const REDACT_PATHS: readonly string[] = [
  '*.password', '*.passwordHash', '*.claveQR', '*.token', '*.jwt', '*.secret', '*.apiKey',
  // Acceso a FLIT 2 (HU #13061): la contraseña del usuario de servicio, el bearer y la cabecera.
  'clientSecret', 'secret', 'accessToken', 'authorization',
  '*.clientSecret', '*.accessToken', '*.authorization', '*.headers.authorization',
  // Doble factor (Épica #14706, ADR-0059 D9): código, clave Base32, desafío, URI/QR y códigos de respaldo.
  'codigo', 'clave', 'desafio', 'otpauthUri', 'qrDataUrl', 'codigosRespaldo',
  '*.codigo', '*.clave', '*.desafio', '*.otpauthUri', '*.qrDataUrl', '*.codigosRespaldo',
  // Tickets de soporte (Épica #15202): segunda barrera. `*.x` cubre un solo nivel.
  'secreto', 'correo', 'detalle', 'mensajePublico', 'notaInterna',
  '*.secreto', '*.correo', '*.detalle', '*.mensajePublico', '*.notaInterna',
  // Su enlace para el asignado (§9.4): el token en el cuerpo y en su cabecera, y lo que responde.
  'token', 'mensaje', '*.mensaje', '["x-ticket-token"]', '*["x-ticket-token"]', '*.headers["x-ticket-token"]',
];

// Logger estructurado centralizado (ISO 27001 A.8.15 — registro de eventos).
// JSON en producción para ingestión por agregadores (fluent-bit, vector, datadog).
// pino-pretty solo en desarrollo para legibilidad en terminal.
export const logger = pino({
  level: process.env.LOG_LEVEL ?? (env.NODE_ENV === 'production' ? 'info' : 'debug'),
  base: { service: 'operaciones-api' },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: {
    // Campos que jamás deben aparecer en logs (ISO 27001 A.8.11 — protección PII).
    paths: [...REDACT_PATHS],
    censor: '[REDACTED]',
  },
  ...(env.NODE_ENV !== 'production'
    ? {
        transport: {
          target: 'pino-pretty',
          options: { colorize: true, translateTime: 'HH:MM:ss', ignore: 'pid,hostname,service' },
        },
      }
    : {}),
});

// Namespaced child loggers para componentes — facilita filtrado por módulo en agregadores.
export function loggerFor(component: string) {
  return logger.child({ component });
}
