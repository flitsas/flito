// FLITO avisos — frenos propios (Épica #15021, ADR-0062 §Cumplimiento, regla 18: suscripción push).

import rateLimit from 'express-rate-limit';
import { makeStore, userOrIpKey } from '../../shared/middleware/rateLimiter.js';

/**
 * Alta de suscripción de web push: escribe y amplía a qué dispositivos notifica el servidor. 20 / 15 min / usuario
 * (un navegador se suscribe una vez por sesión; reintentos de la PWA caben holgados).
 */
export const pushLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false,
  keyGenerator: userOrIpKey('flito-avisos-push:'),
  message: { error: 'Demasiadas suscripciones de notificaciones seguidas. Espera unos minutos.' },
  store: makeStore('rl:flito-avisos-push:'),
});
