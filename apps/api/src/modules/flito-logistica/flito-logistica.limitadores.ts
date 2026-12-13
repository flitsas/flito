// FLITO Logística — frenos propios de los endpoints con firma y con PII (HU #14110, ADR-0030 §5).

import rateLimit from 'express-rate-limit';
import { makeStore, userOrIpKey } from '../../shared/middleware/rateLimiter.js';

/** Confirmar recogida: sube una imagen y escribe en cinco tablas. 60 / 15 min / usuario. */
export const recogidaConfirmarLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false,
  keyGenerator: userOrIpKey('log-recogida:'),
  message: { error: 'Demasiadas confirmaciones de recogida. Espera unos minutos.' },
  store: makeStore('rl:log-recogida:'),
});

/**
 * Épica #15021 (ADR-0062, §7.1): envío, acciones en lote, devolución y «Liberar OT» de la recogida del día. Cada
 * petición mueve hasta 500 documentos bajo el candado del pool. Cuenta compartida entre las cuatro. 60 / 15 min / usuario.
 */
export const recogidaLoteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false,
  keyGenerator: userOrIpKey('log-recogida-lote:'),
  message: { error: 'Demasiadas operaciones sobre la recogida del día. Espera unos minutos.' },
  store: makeStore('rl:log-recogida-lote:'),
});

/** Registrar un traslado (viaje): escribe cabecera, líneas y acta. 60 / 15 min / usuario. */
export const trasladoRegistrarLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false,
  keyGenerator: userOrIpKey('log-traslado:'),
  message: { error: 'Demasiados registros de viaje. Espera unos minutos.' },
  store: makeStore('rl:log-traslado:'),
});

/** Ciclo del viaje (despachar/entregar/devolver/anular). 60 / 15 min / usuario. */
export const trasladoCicloLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false,
  keyGenerator: userOrIpKey('log-traslado-ciclo:'),
  message: { error: 'Demasiadas operaciones sobre el viaje. Espera unos minutos.' },
  store: makeStore('rl:log-traslado-ciclo:'),
});

/** Revelar la cédula de un firmante: PII; 20 / 15 min / usuario. */
export const revelarDocumentoLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false,
  keyGenerator: userOrIpKey('log-revelar-doc:'),
  message: { error: 'Demasiadas consultas de documento. Espera unos minutos.' },
  store: makeStore('rl:log-revelar-doc:'),
});

/** Validar una LT (HU #14348, §8.5): lee por placa y número. Holgado, porque el mensajero escanea en lote: 300 / 15 min / usuario. */
export const validarLtLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 300, standardHeaders: true, legacyHeaders: false,
  keyGenerator: userOrIpKey('log-validar-lt:'),
  message: { error: 'Demasiadas validaciones de licencias. Espera unos minutos.' },
  store: makeStore('rl:log-validar-lt:'),
});

/** Escanear una LT (HU #14352, ADR-0039 §8): lee por placa y número, y es la lectura global de licencias. Mismo tope que validar: 300 / 15 min / usuario. */
export const escanearLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 300, standardHeaders: true, legacyHeaders: false,
  keyGenerator: userOrIpKey('log-escanear:'),
  message: { error: 'Demasiados escaneos de licencias. Espera unos minutos.' },
  store: makeStore('rl:log-escanear:'),
});
