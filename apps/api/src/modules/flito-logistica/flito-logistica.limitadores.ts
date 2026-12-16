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

/**
 * Épica #15021 (bloque 2, delta G1): «La recogí» / «No estaba» del mensajero, una petición por documento (no hay lote,
 * D-UX-1). Cada una toca un ítem y bloquea su OT: es barata. El tope tiene que dejar pasar la ráfaga de un reenvío de la
 * cola offline sin tocar la red: una OT trae como máximo 500 documentos (tope del envío), y quien marcó una parada
 * grande sin señal la manda entera al recuperarla, con alguna corrección `recogido ↔ no_estaba` [P2] encima. 600 / 15 min
 * / usuario cubre esa ráfaga y aun así frena un bucle del cliente (40 / min sostenidas). Cuenta propia: no se comparte
 * con el escaneo ni con el cierre.
 */
export const recogidaRutaLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 600, standardHeaders: true, legacyHeaders: false,
  keyGenerator: userOrIpKey('log-recogida-ruta:'),
  message: { error: 'Demasiadas marcas en la ruta. Espere unos minutos y vuelva a intentarlo.' }, // [P9] Mi ruta, en usted
  store: makeStore('rl:log-recogida-ruta:'),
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

// Épica #15021, bloque 5
/**
 * [P-B5-2] Historial por placa (delta §5.2): cada búsqueda lee por placa los trámites del alcance y deja una fila en
 * `pii_access_log`. 10 / minuto / usuario, con prefijo propio en Redis; la ventana de 1 minuto sostiene el copy
 * aprobado de la web («Espere un minuto»), que reconoce el 429 por el status.
 */
export const historialPlacaLimiter = rateLimit({
  windowMs: 60_000, max: 10, standardHeaders: true, legacyHeaders: false,
  keyGenerator: userOrIpKey('log-historial-placa:'),
  message: { error: 'Demasiadas búsquedas por placa. Espera un minuto.' },
  store: makeStore('rl:log-historial-placa:'),
});
