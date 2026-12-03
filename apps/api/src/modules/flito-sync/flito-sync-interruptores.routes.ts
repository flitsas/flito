// FLITO sync — interruptor por fuente de la sincronización FLIT (HU #13237, Feature #13236). Se monta
// desde `flito-sync.routes.ts` (`router.use`), así que responde en `/api/flito/sync/interruptores`.
//
//   PUT /interruptores/:fuente  `tramites.sincronizacion.configurar` → 200 InterruptorFuente · 400 datos_invalidos
//                               · 401 sin sesión · 403 sin la función
//   PUT /flit1/parametros-lectura  `tramites.sincronizacion.configurar` → 200 ParametrosLecturaFlit1
//                               · 400 datos_invalidos (con `campos`) · 401 · 403   (HU #13628)
//   PUT /detector-adquirido/interruptor  `tramites.sincronizacion.configurar` → 200 EstadoDetectorAdquirido
//                               · 400 datos_invalidos · 401 · 403   (Épica #14596, bloque 3)
//   PUT /detector-adquirido/hora `tramites.sincronizacion.configurar` → 200 EstadoDetectorAdquirido
//                               · 400 datos_invalidos (formato HH:MM 24 h, rango 00:00–19:00) · 401 · 403
//   POST /detector-adquirido/reintento `tramites.sincronizacion.configurar` + `detectorReintentoLimiter` (4/h por
//                               usuario, solo 2xx) → 200 EstadoDetectorAdquirido · 409 { error, codigo, estado }
//                               · 400 datos_invalidos (body `{}` estricto) · 401 · 403 · 429   (Épica #14596, bloque 5)
//   PUT /vigencia-soat/interruptor `tramites.sincronizacion.configurar` → 200 EstadoVigenciaSoatSync
//                               · 400 datos_invalidos · 401 · 403   (Épica #14596, bloque 6)
//   PUT /vigencia-soat/hora     `tramites.sincronizacion.configurar` → 200 EstadoVigenciaSoatSync
//                               · 400 datos_invalidos (mismo formato y rango que la del detector) · 401 · 403
//   GET /interruptores, GET /flit1/parametros-lectura, GET /flit1/estado-lectura, GET /detector-adquirido y
//                               GET /vigencia-soat:
//                               montados desde
//                               `flito-sync-interruptores-lectura.routes.ts`
//
// Fichero propio en la lista del inventario de guardas (`inventario-guardas.ts`), con SIETE guardas de la
// misma función: los seis PUT y el POST del reintento. Los GET reutilizan el código en un fichero fuera de la lista (como
// `flit2-probar.routes.ts`).
// `flito-sync.routes.ts` conserva sus dos guardas. Nada de credenciales de FLIT 2 en la respuesta.
// Cada PUT se audita, también al mismo valor, con fuente y par anterior → nuevo, sin PII (AC10).
// Los parámetros de FLIT 1 (HU #13628) se auditan con los cuatro pares anterior → nuevo, sin PII (AC7);
// un 400 no llama al servicio ni escribe nada (AC3-AC5).
// El interruptor del detector de adquirido (Épica #14596, bloque 3) se audita siempre, también al mismo
// valor, con el par anterior → nuevo y sin PII. Responde el estado completo (interruptor + última corrida).
// La hora del detector, igual: audit siempre con «hh:mm → hh:mm».
// El reintento manual del detector se audita SOLO en 200 (día, intento y cuántos sin respuesta; sin PII).
// El interruptor y la hora de la verificación de vigencia SOAT (bloque 6) se auditan como los del detector:
// siempre, también al mismo valor, con el par anterior → nuevo y sin PII.

import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { mensajesDeTipo } from '../../shared/utils/zod-mensajes.js';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion } from '../../shared/middleware/exigir-funcion.js';
import { audit } from '../../shared/middleware/audit.js';
import {
  detalleAuditoriaInterruptor, esFuenteSincronizacion, guardarInterruptor,
} from './flito-sync-interruptor.service.js';
import {
  HORA_DETECTOR_ADQUIRIDO, LIMITES_PARAMETROS_LECTURA_FLIT1, type EstadoDetectorAdquirido, type EstadoVigenciaSoatSync,
  type ParametrosLecturaFlit1Input,
} from '@operaciones/shared-types';
import {
  detalleAuditoriaParametrosFlit1, guardarParametrosLecturaFlit1, mensajeRango, problemasParametrosFlit1,
} from './flito-sync-flit1-parametros.service.js';
import { hoyColombia } from '../../shared/utils/fecha-rango.js';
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
import { detectorReintentoLimiter } from '../../shared/middleware/rateLimiter.js';
import lecturaRouter from './flito-sync-interruptores-lectura.routes.js';

const router = Router();
// Explícito aunque el padre ya lo aplica: este router no debe quedar abierto si alguien lo monta solo.
router.use(authMiddleware);

const FUENTE_INVALIDA = 'La fuente debe ser flit1 o flit2.';
const ENCENDIDO_INVALIDO = 'El campo encendido debe ser true o false.';

/** `.strict()`: una clave de más es un error de dedo, no un campo que se ignora en silencio. */
const interruptorSchema = z.object({
  encendido: z.boolean({ error: mensajesDeTipo({ requerido: ENCENDIDO_INVALIDO, tipo: ENCENDIDO_INVALIDO }) }),
}).strict();

/** 400 con los mensajes de las reglas, nunca con lo recibido (calco de `flit2.routes.ts`). */
function datosInvalidos(res: Response, faltantes: string[]): void {
  res.status(400).json({ error: 'Datos inválidos', codigo: 'datos_invalidos', faltantes: [...new Set(faltantes)] });
}

router.put('/interruptores/:fuente', exigirFuncion('tramites.sincronizacion.configurar'), async (req: Request, res: Response, next: NextFunction) => {
  const faltantes: string[] = [];
  const fuente = req.params.fuente;
  if (!esFuenteSincronizacion(fuente)) faltantes.push(FUENTE_INVALIDA);
  const parsed = interruptorSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    for (const i of parsed.error.issues) {
      faltantes.push(i.code === 'unrecognized_keys' ? `Campo no admitido: ${i.keys.join(', ')}.` : i.message);
    }
  }
  if (!esFuenteSincronizacion(fuente) || !parsed.success) { datosInvalidos(res, faltantes); return; }

  try {
    const { anterior, actual } = await guardarInterruptor(fuente, parsed.data.encendido, req.user?.sub ?? null);
    await audit(req, {
      action: 'update',
      resource: 'flito_sync_interruptor',
      resourceId: fuente,
      detail: detalleAuditoriaInterruptor(fuente, anterior, parsed.data.encendido),
    });
    res.json(actual);
  } catch (e) {
    next(e);
  }
});

type CampoParametro = keyof ParametrosLecturaFlit1Input;
const CAMPOS_PARAMETROS: readonly CampoParametro[] = ['frecuenciaMinutos', 'ventanaDias', 'ventanaNocturnaDias', 'arranque'];
const ARRANQUE_INVALIDO = 'arranque debe ser una fecha real con formato AAAA-MM-DD.';

const entero = (campo: keyof typeof LIMITES_PARAMETROS_LECTURA_FLIT1) => {
  const msg = mensajeRango(campo);
  const { min, max } = LIMITES_PARAMETROS_LECTURA_FLIT1[campo];
  return z.number({ error: mensajesDeTipo({ requerido: msg, tipo: msg }) }).int(msg).min(min, msg).max(max, msg);
};

/** HU #13628: los cuatro obligatorios; `arranque` no admite null (decisión del hilo, AC1 es solo lectura). */
const parametrosSchema = z.object({
  frecuenciaMinutos: entero('frecuenciaMinutos'),
  ventanaDias: entero('ventanaDias'),
  ventanaNocturnaDias: entero('ventanaNocturnaDias'),
  arranque: z.string({ error: mensajesDeTipo({ requerido: ARRANQUE_INVALIDO, tipo: ARRANQUE_INVALIDO }) }),
}).strict();

const orden = (c: string) => { const i = (CAMPOS_PARAMETROS as readonly string[]).indexOf(c); return i < 0 ? CAMPOS_PARAMETROS.length : i; };

/** 400 que además nombra los campos inválidos, en el orden fijo del contrato. Nunca repite lo recibido. */
function parametrosInvalidos(res: Response, problemas: { campo: string; mensaje: string }[]): void {
  const campos = [...new Set(problemas.map((p) => p.campo))].sort((a, b) => orden(a) - orden(b));
  res.status(400).json({
    error: 'Datos inválidos', codigo: 'datos_invalidos', campos, faltantes: [...new Set(problemas.map((p) => p.mensaje))],
  });
}

router.put('/flit1/parametros-lectura', exigirFuncion('tramites.sincronizacion.configurar'), async (req: Request, res: Response, next: NextFunction) => {
  const parsed = parametrosSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    parametrosInvalidos(res, parsed.error.issues.flatMap((i) => (i.code === 'unrecognized_keys'
      ? i.keys.map((k) => ({ campo: k, mensaje: `Campo no admitido: ${i.keys.join(', ')}.` }))
      : [{ campo: String(i.path[0] ?? 'body'), mensaje: i.message }])));
    return;
  }
  const problemas = problemasParametrosFlit1(parsed.data, hoyColombia());
  if (problemas.length > 0) { parametrosInvalidos(res, problemas); return; }

  try {
    const { anterior, actual } = await guardarParametrosLecturaFlit1(parsed.data, req.user?.sub ?? null);
    await audit(req, {
      action: 'update',
      resource: 'flito_sync_flit1_lectura',
      resourceId: 'flit1',
      detail: detalleAuditoriaParametrosFlit1(anterior, parsed.data),
    });
    res.json(actual);
  } catch (e) {
    next(e);
  }
});

/** Épica #14596, bloque 3: encender o apagar el detector nocturno de adquirido. Mismo schema que el de las fuentes. */
router.put('/detector-adquirido/interruptor', exigirFuncion('tramites.sincronizacion.configurar'), async (req: Request, res: Response, next: NextFunction) => {
  const parsed = interruptorSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    datosInvalidos(res, parsed.error.issues.map((i) => (
      i.code === 'unrecognized_keys' ? `Campo no admitido: ${i.keys.join(', ')}.` : i.message)));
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
router.put('/detector-adquirido/hora', exigirFuncion('tramites.sincronizacion.configurar'), async (req: Request, res: Response, next: NextFunction) => {
  const parsed = horaSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    datosInvalidos(res, parsed.error.issues.map((i) => (
      i.code === 'unrecognized_keys' ? `Campo no admitido: ${i.keys.join(', ')}.` : i.message)));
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
router.post('/detector-adquirido/reintento', exigirFuncion('tramites.sincronizacion.configurar'), detectorReintentoLimiter, async (req: Request, res: Response, next: NextFunction) => {
  const parsed = reintentoSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    datosInvalidos(res, parsed.error.issues.map((i) => (
      i.code === 'unrecognized_keys' ? `Campo no admitido: ${i.keys.join(', ')}.` : i.message)));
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
router.put('/vigencia-soat/interruptor', exigirFuncion('tramites.sincronizacion.configurar'), async (req: Request, res: Response, next: NextFunction) => {
  const parsed = interruptorSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    datosInvalidos(res, parsed.error.issues.map((i) => (
      i.code === 'unrecognized_keys' ? `Campo no admitido: ${i.keys.join(', ')}.` : i.message)));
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
router.put('/vigencia-soat/hora', exigirFuncion('tramites.sincronizacion.configurar'), async (req: Request, res: Response, next: NextFunction) => {
  const parsed = horaSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    datosInvalidos(res, parsed.error.issues.map((i) => (
      i.code === 'unrecognized_keys' ? `Campo no admitido: ${i.keys.join(', ')}.` : i.message)));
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

// GET /interruptores, los GET de FLIT 1, el del detector y el de la vigencia — ver la cabecera de
// `flito-sync-interruptores-lectura.routes.ts`.
router.use(lecturaRouter);

export default router;
