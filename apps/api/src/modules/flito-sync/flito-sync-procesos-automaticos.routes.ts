// FLITO sync — los procesos automáticos de la página Administración › «Procesos automáticos» (Épica #14596,
// bloque 6/D7): el detector nocturno de adquirido (bloques 3 y 5) y la verificación diaria de vigencia SOAT
// (bloque 6). Se monta desde `flito-sync-interruptores.routes.ts` (`router.use`), así que los paths siguen bajo
// `/api/flito/sync` (D7.3: la web es el único consumidor y el detector ya está desplegado con ellos).
//
//   PUT /detector-adquirido/interruptor  → 200 EstadoDetectorAdquirido · 400 datos_invalidos · 401 · 403
//   PUT /detector-adquirido/hora         → 200 EstadoDetectorAdquirido · 400 datos_invalidos (HH:MM 24 h,
//                                          00:00–19:00) · 401 · 403
//   POST /detector-adquirido/reintento   + `detectorReintentoLimiter` (4/h por usuario, solo 2xx)
//                                          → 200 EstadoDetectorAdquirido · 409 { error, codigo, estado }
//                                          · 400 datos_invalidos (body `{}` estricto) · 401 · 403 · 429
//   PUT /vigencia-soat/interruptor       → 200 EstadoVigenciaSoatSync · 400 datos_invalidos · 401 · 403
//   PUT /vigencia-soat/hora              → 200 EstadoVigenciaSoatSync · 400 (mismo formato y rango) · 401 · 403
//   GET /detector-adquirido y GET /vigencia-soat: en `flito-sync-interruptores-lectura.routes.ts`.
//
// Las cinco exigen `procesos_automaticos.corridas.configurar` (sembrada en la 0335). Fichero propio en la lista
// del inventario de guardas con módulo `procesos_automaticos`: el catálogo exige que el código empiece por el
// módulo de su fichero, y el de FLIT 1/2 es `tramites`. El literal va en la línea de la ruta porque el lector
// de guardas solo lee literales; es el valor de `FUNCION_PROCESOS_AUTOMATICOS_CONFIGURAR` (shared-types), y
// `flito-sync.interruptores.test.ts` lo amarra.
// Auditoría sin PII: cada PUT siempre, también al mismo valor, con el par anterior → nuevo (la hora como
// «hh:mm → hh:mm»); el reintento manual SOLO en 200 (día, intento y cuántos sin respuesta).
// Deuda de nombre (D7.3, no es HU): los paths dicen `sync` aunque la página sea de Administración.

import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { mensajesDeTipo } from '../../shared/utils/zod-mensajes.js';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion } from '../../shared/middleware/exigir-funcion.js';
import { audit } from '../../shared/middleware/audit.js';
import { detectorReintentoLimiter } from '../../shared/middleware/rateLimiter.js';
import {
  HORA_DETECTOR_ADQUIRIDO, type EstadoDetectorAdquirido, type EstadoVigenciaSoatSync,
} from '@operaciones/shared-types';
import {
  detalleAuditoriaDetector, detalleAuditoriaHoraDetector, guardarHoraDetector, guardarInterruptorDetector,
} from '../flito-adquirido-detector/flito-adquirido-detector.interruptor.service.js';
import { leerUltimaCorridaDetector } from '../flito-adquirido-detector/flito-adquirido-detector.estado.js';
import {
  ReintentoDetectorNoDisponibleError, reintentarPendientesDetector,
} from '../flito-adquirido-detector/flito-adquirido-detector.reintento.service.js';
import {
  detalleAuditoriaHoraVigencia, detalleAuditoriaVigencia, guardarHoraVigencia, guardarInterruptorVigencia,
} from '../flito-soat/flito-soat-vigencia.interruptor.service.js';
import { leerUltimaCorridaVigencia } from '../flito-soat/flito-soat-vigencia.estado.js';
import { datosInvalidos, interruptorSchema, mensajesDe } from './flito-sync-interruptores.comun.js';

const router = Router();
// Explícito aunque el padre ya lo aplica: este router no debe quedar abierto si alguien lo monta solo.
router.use(authMiddleware);

/** Épica #14596, bloque 3: encender o apagar el detector nocturno de adquirido. Mismo schema que el de las fuentes. */
router.put('/detector-adquirido/interruptor', exigirFuncion('procesos_automaticos.corridas.configurar'), async (req: Request, res: Response, next: NextFunction) => {
  const parsed = interruptorSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    datosInvalidos(res, mensajesDe(parsed.error));
    return;
  }

  try {
    const { anterior, actual } = await guardarInterruptorDetector(parsed.data.encendido, req.user?.sub ?? null);
    await audit(req, {
      action: 'update',
      resource: 'flito_adquirido_detector_interruptor',
      resourceId: 'detector',
      detail: detalleAuditoriaDetector(anterior, parsed.data.encendido),
    });
    const estado: EstadoDetectorAdquirido = { ...actual, ultimaCorrida: await leerUltimaCorridaDetector(actual.encendido) };
    res.json(estado);
  } catch (e) {
    next(e);
  }
});

const HORA_INVALIDA =
  `La hora debe tener el formato HH:MM de 24 horas y estar entre ${HORA_DETECTOR_ADQUIRIDO.min} y ${HORA_DETECTOR_ADQUIRIDO.max}.`;

/** `HH:MM` de 24 h; el tope 19:00 deja la ventana y los tres reintentos horarios en el mismo día (CHECK de la 0332). */
const horaSchema = z.object({
  hora: z.string({ error: mensajesDeTipo({ requerido: HORA_INVALIDA, tipo: HORA_INVALIDA }) })
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, HORA_INVALIDA)
    .refine((h) => h >= HORA_DETECTOR_ADQUIRIDO.min && h <= HORA_DETECTOR_ADQUIRIDO.max, HORA_INVALIDA),
}).strict();

/** Épica #14596, bloque 3: la hora de arranque de la corrida diaria del detector. Aplica desde el siguiente latido. */
router.put('/detector-adquirido/hora', exigirFuncion('procesos_automaticos.corridas.configurar'), async (req: Request, res: Response, next: NextFunction) => {
  const parsed = horaSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    datosInvalidos(res, mensajesDe(parsed.error));
    return;
  }

  try {
    const { anterior, actual } = await guardarHoraDetector(parsed.data.hora, req.user?.sub ?? null);
    await audit(req, {
      action: 'update',
      resource: 'flito_adquirido_detector_interruptor',
      resourceId: 'detector',
      detail: detalleAuditoriaHoraDetector(anterior, parsed.data.hora),
    });
    const estado: EstadoDetectorAdquirido = { ...actual, ultimaCorrida: await leerUltimaCorridaDetector(actual.encendido) };
    res.json(estado);
  } catch (e) {
    next(e);
  }
});

/** Body vacío y estricto: el día es hoy (Bogotá), no se recibe nada. */
const reintentoSchema = z.object({}).strict();

/** Épica #14596, bloque 5 (D7): reintento manual de los pendientes del día del detector. */
router.post('/detector-adquirido/reintento', exigirFuncion('procesos_automaticos.corridas.configurar'), detectorReintentoLimiter, async (req: Request, res: Response, next: NextFunction) => {
  const parsed = reintentoSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    datosInvalidos(res, mensajesDe(parsed.error));
    return;
  }

  try {
    const { estado, dia, intento, pendientes } = await reintentarPendientesDetector(req.user?.sub ?? null);
    await audit(req, {
      action: 'create',
      resource: 'flito_soat_verificacion_corridas',
      resourceId: `${dia}#${intento}`,
      detail: `Reintento manual del detector de adquirido (día ${dia}, intento ${intento}): `
        + `${pendientes} vehículos sin respuesta del RUNT.`,
    });
    res.json(estado);
  } catch (e) {
    if (e instanceof ReintentoDetectorNoDisponibleError) {
      res.status(409).json({ error: 'Reintento no disponible', codigo: e.codigo, estado: e.estado });
      return;
    }
    next(e);
  }
});

/** Épica #14596, bloque 6: encender o apagar la verificación diaria de vigencia SOAT. Mismo schema que el detector. */
router.put('/vigencia-soat/interruptor', exigirFuncion('procesos_automaticos.corridas.configurar'), async (req: Request, res: Response, next: NextFunction) => {
  const parsed = interruptorSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    datosInvalidos(res, mensajesDe(parsed.error));
    return;
  }

  try {
    const { anterior, actual } = await guardarInterruptorVigencia(parsed.data.encendido, req.user?.sub ?? null);
    await audit(req, {
      action: 'update',
      resource: 'flito_soat_vigencia_interruptor',
      resourceId: 'vigencia',
      detail: detalleAuditoriaVigencia(anterior, parsed.data.encendido),
    });
    const estado: EstadoVigenciaSoatSync = { ...actual, ultimaCorrida: await leerUltimaCorridaVigencia(actual.encendido) };
    res.json(estado);
  } catch (e) {
    next(e);
  }
});

/** Épica #14596, bloque 6: la hora de arranque de la vigencia. Mismo schema y rango que la del detector. */
router.put('/vigencia-soat/hora', exigirFuncion('procesos_automaticos.corridas.configurar'), async (req: Request, res: Response, next: NextFunction) => {
  const parsed = horaSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    datosInvalidos(res, mensajesDe(parsed.error));
    return;
  }

  try {
    const { anterior, actual } = await guardarHoraVigencia(parsed.data.hora, req.user?.sub ?? null);
    await audit(req, {
      action: 'update',
      resource: 'flito_soat_vigencia_interruptor',
      resourceId: 'vigencia',
      detail: detalleAuditoriaHoraVigencia(anterior, parsed.data.hora),
    });
    const estado: EstadoVigenciaSoatSync = { ...actual, ultimaCorrida: await leerUltimaCorridaVigencia(actual.encendido) };
    res.json(estado);
  } catch (e) {
    next(e);
  }
});

export default router;
