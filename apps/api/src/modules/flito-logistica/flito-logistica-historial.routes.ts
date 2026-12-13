// FLITO Logística — historial por placa (Épica #15021, bloque 5; delta §5.2): `/api/flito/logistica/historial`.
//
// La ruta valida (Zod `.strict()`) y traduce a HTTP; la búsqueda vive en `flito-logistica-historial.service.ts`. Tipos
// del contrato: `@operaciones/shared-types` (`flito-logistica-historial.ts`). [§5.1 permisos] Las capacidades del
// usuario (`logistica.actas.listar` → `actas`; `logistica.consola.ver` → `viajes`) las resuelve la ruta con el motor de
// permisos (`funcionesConcedidas`, sin registrar intento denegado) y el servicio deja en `null` lo que no puede ver.
//
//   POST /buscar → body `{ placa }` → 200 `HistorialPlacaRespuesta`. 400 `{ error, codigo: 'PLACA_INVALIDA' }`.
//
// Montaje (app.ts): `conAlcance('logistica', …)`, ANTES del router principal de logística (su `GET /:id` y sus demás
// rutas no deben ver `/historial`).
// Guardas (la función va EN LA MISMA LÍNEA del `router.<verbo>`: así la lee el inventario de permisos):
//   · [P-B5-5] `soloSinEnlaceOProveedor()`: el enlace de compañía recibe 403 sin que se mire el cuerpo. Su tabla de
//     «Historial» ya le muestra sus trámites, y buscar por placa cruzaría los de otra compañía (traspaso).
//   · `exigirFuncion('logistica.consola.ver')`: la de la CONSOLA, no la del documento. `logistica.documento.ver` la
//     tiene también el mensajero (el `apoyo` de `accion.mi_ruta.ver`), y un mensajero interno sin enlace buscaría
//     cualquier placa de todas las compañías. La consola la dan `accion.logistica.ver_consola` (`admin`, `auditor` y
//     `proveedor`) y la fila directa de `admin`: quien busca es quien ya ve la tabla. Sin función nueva ni migración.
//   · [P-B5-2] `historialPlacaLimiter`: 10 búsquedas por minuto por usuario → 429.
// PII (reglas 14 y 16): la placa (cuasi-PII) va en el BODY, nunca en la URL. No va en logs, ni en el motivo de
// `pii_access_log`, ni en los errores: el 400 no repite lo que llegó. Toda búsqueda que responde, también con 0
// trámites, deja UNA fila en `pii_access_log` (`search`): el rastro de un barrido es lo que interesa. Falla abierto.
// Todas las respuestas del router van con `Cache-Control: no-store`.
import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  RE_PLACA_LOGISTICA, normalizarPlacaLogistica, type ErrorHistorialDto, type HistorialPlacaRespuesta,
} from '@operaciones/shared-types';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion, funcionesConcedidas } from '../../shared/middleware/exigir-funcion.js';
import { alcanceDe, soloSinEnlaceOProveedor } from '../../shared/middleware/frontera-enlace.js';
import { loggerFor } from '../../shared/logger.js';
import { logPiiAccess } from '../../shared/pii-audit.js';
import { LogisticaError } from './flito-logistica.base.js';
import { RECURSO_HISTORIAL_PLACA, buscarHistorialPlaca } from './flito-logistica-historial.service.js';
import { historialPlacaLimiter } from './flito-logistica.limitadores.js';

const router = Router();
router.use(authMiddleware);
// También el 400, el 403 y el 429: ninguna respuesta de la búsqueda se guarda en una caché intermedia.
router.use((_req: Request, res: Response, next: NextFunction) => { res.set('Cache-Control', 'no-store'); next(); });

const log = loggerFor('flito-logistica-historial');
const FUNCION_ACTAS = 'logistica.actas.listar';
const FUNCION_VIAJES = 'logistica.consola.ver';
const nombreDeError = (e: unknown): string => (e instanceof Error && e.name ? e.name : 'error');

/** [P-B5-2] El servidor normaliza (mayúsculas, sin espacios ni guion) y valida: de 5 a 7 letras y números. */
const buscarSchema = z.object({
  placa: z.string().max(20).transform(normalizarPlacaLogistica).pipe(z.string().regex(RE_PLACA_LOGISTICA)),
}).strict();

/** Vacía, corta, larga, con signos, de otro tipo o con un campo de más: la misma respuesta, sin eco de lo recibido. */
const PLACA_INVALIDA: ErrorHistorialDto = { error: 'Placa inválida', codigo: 'PLACA_INVALIDA' };

/** Regla 16: una fila por búsqueda que responde, también con 0 trámites. Falla abierto; la placa no va en el motivo. */
async function registrarBusqueda(req: Request, n: number): Promise<void> {
  try {
    await logPiiAccess(req, {
      resourceTipo: RECURSO_HISTORIAL_PLACA, accion: 'search', camposAccedidos: ['placa', 'compania_nombre'],
      motivo: `Historial por placa: ${n} trámites`,
    });
  } catch (e) {
    log.error({ err: nombreDeError(e) }, 'historial por placa: no se pudo registrar la búsqueda en pii_access_log');
  }
}

router.post('/buscar', soloSinEnlaceOProveedor(), exigirFuncion('logistica.consola.ver'), historialPlacaLimiter, async (req: Request, res: Response, next: NextFunction) => {
  const parsed = buscarSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json(PLACA_INVALIDA);
    return;
  }
  try {
    const concedidas = await funcionesConcedidas(req, [FUNCION_ACTAS, FUNCION_VIAJES]);
    const puede = { actas: concedidas.has(FUNCION_ACTAS), viajes: concedidas.has(FUNCION_VIAJES) };
    const cuerpo: HistorialPlacaRespuesta = await buscarHistorialPlaca(parsed.data.placa, await alcanceDe(req), puede);
    await registrarBusqueda(req, cuerpo.tramites.length);
    res.json(cuerpo);
  } catch (e) {
    if (e instanceof LogisticaError) {
      res.status(e.status).json({ error: e.message });
      return;
    }
    next(e);
  }
});

export default router;
