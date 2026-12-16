// Épica #14911 (ADR-0061, PR b) — limitador de las rutas caras de Informes (IA + render con Chromium, AGENTS §18):
// `POST /informes` y `PUT /informes/:id/hallazgos`. Por usuario (no por IP), con store de Redis si está disponible, y
// con rastro del 429 (`frenoConRastro`). El límite es compartido entre las dos rutas: las dos renderizan un PDF.
import rateLimit from 'express-rate-limit';
import { frenoConRastro, makeStore, userOrIpKey } from '../../shared/middleware/rateLimiter.js';

/** Renders por usuario cada 10 min (generar + editar hallazgos). */
export const RENDERS_POR_VENTANA = 20;

export const informesRenderLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: RENDERS_POR_VENTANA,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('informes-generar:'),
  handler: frenoConRastro('informes-generar'),
  message: { error: 'Demasiados informes generados en poco tiempo. Espere unos minutos e intente de nuevo.' },
  store: makeStore('rl:informes-generar:'),
});

/** (c) Envíos por usuario cada 10 min (`POST /informes/:id/enviar`, RN-INF-8, AGENTS §18): correo hacia terceros. */
export const ENVIOS_POR_VENTANA = 20;

export const informesEnvioLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: ENVIOS_POR_VENTANA,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('informes-enviar:'),
  handler: frenoConRastro('informes-enviar'),
  message: { error: 'Demasiados envíos en poco tiempo. Espere unos minutos e intente de nuevo.' },
  store: makeStore('rl:informes-enviar:'),
});
