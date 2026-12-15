// Épica #15021 (bloque 4; diseño §7.4 y §8; UX `docs/ux/logistica-direcciones-15021.md` §13, cerradas) — la libreta de
// direcciones de entrega por compañía: `/api/flito/logistica/direcciones`.
//
// La ruta valida (Zod `.strict()`, `flito-logistica-direcciones.validacion.ts`) y traduce a HTTP; la lógica vive en
// `flito-logistica-direcciones.service.ts`. Tipos del contrato: `@operaciones/shared-types` (`flito-logistica-direcciones.ts`).
//
// Montaje (app.ts): `conAlcance('logistica', …)`, ANTES del router principal de logística (su `GET /:id` capturaría
// `/direcciones`).
// Guardas (§8). La función va EN LA MISMA LÍNEA del `router.<verbo>`: así la lee el inventario de permisos.
//   · Todas: `soloSinEnlaceOProveedor()`: el enlace compañía no entra.
//   · Lectura: `logistica.direcciones.ver`. Escritura: `logistica.direcciones.gestionar`. Las dos son de `admin` y del
//     rol `proveedor` (0366, decisión 19).
//   · El proveedor alcanza solo las compañías gestionadas cuya logística presta (`condicionCompaniasLogistica`): fuera de
//     alcance, 404 en lectura y 403 en escritura, antes de validar el negocio.
//   · Con la logística de la compañía apagada, el proveedor solo la lee (`soloLectura`): sus escrituras responden 403
//     `LIBRETA_SOLO_LECTURA` (ADR-0065, R41). Una compañía ajena sigue en 403 «Sin permisos».
// PII (reglas 14 y 16): ningún dato personal en la URL (solo ids) ni filtro por nombre en la query; la lectura se
// registra en `pii_access_log` y responde `Cache-Control: no-store`. Cada escritura deja UN `audit()` con ids y el alias:
// ni dirección, ni contacto, ni teléfono.
// Errores: la forma del módulo, `{ error, codigo? }`; validación → 400 `DATOS_INVALIDOS` con `campo`.
import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { audit } from '../../shared/middleware/audit.js';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion } from '../../shared/middleware/exigir-funcion.js';
import { alcanceDe, soloSinEnlaceOProveedor } from '../../shared/middleware/frontera-enlace.js';
import { AlcanceAjenoError } from '../../shared/alcance-filas.js';
import { exigirPropioLogistica } from './flito-logistica.alcance.js';
import { LogisticaError } from './flito-logistica.base.js';
import {
  CompaniaDireccionesNoEncontradaError, RECURSO_DIRECCIONES, actualizarDireccion, companiasDeLaLibreta, crearDireccion,
  desactivarDireccion, direccionDto, direccionesDeCompania, registrarLecturaCompanias, registrarLecturaLibreta,
  type AutorLibreta, type FilaDireccion,
} from './flito-logistica-direcciones.service.js';
import {
  cambiosDe, datosDe, direccionClienteCambiosSchema, direccionClienteCuerpoSchema,
} from './flito-logistica-direcciones.validacion.js';

const router = Router();
router.use(authMiddleware);

/** `clients.id` es `integer`: un id fuera de rango o mal formado no es una compañía (404), no un 500 de Postgres. */
const companiaIdSchema = z.coerce.number().int().positive().max(2_147_483_647);

function responder400(res: Response, error: z.ZodError): void {
  const f = error.issues[0];
  res.status(400).json({ error: f?.message ?? 'Datos no válidos', codigo: 'DATOS_INVALIDOS', campo: f ? f.path.join('.') : '' });
}

/** `LogisticaError` → su estado con `{ error, codigo? }`; ajeno → 403 de la frontera. Lo demás, al errorHandler (500). */
async function ejecutar<T>(res: Response, next: NextFunction, fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof LogisticaError) {
      res.status(e.status).json({ error: e.message, ...(e.codigo ? { codigo: e.codigo } : {}) });
    } else if (e instanceof AlcanceAjenoError) {
      res.status(403).json({ error: 'Sin permisos' });
    } else {
      next(e);
    }
    return undefined;
  }
}

/** El `:companiaId` de la ruta, o `null` tras responder 404. */
function companiaIdDe(req: Request, res: Response): number | null {
  const id = companiaIdSchema.safeParse(req.params.companiaId);
  if (id.success) return id.data;
  const e = new CompaniaDireccionesNoEncontradaError();
  res.status(e.status).json({ error: e.message, codigo: e.codigo });
  return null;
}

/** Quién cambia esta dirección, tras exigir que sea de su alcance (403 si no). */
async function autorDe(req: Request, direccionId: string): Promise<AutorLibreta> {
  const alcance = await alcanceDe(req);
  await exigirPropioLogistica('direccion', direccionId, alcance);
  return { usuarioId: req.user!.sub, alcance };
}

/** Audit sin PII: el id, la compañía y el alias (los toasts también lo nombran, UX §3). */
async function auditar(req: Request, action: 'create' | 'update', f: FilaDireccion, que: string): Promise<void> {
  await audit(req, {
    action, resource: RECURSO_DIRECCIONES, resourceId: f.id,
    detail: `Dirección de entrega «${f.alias}» de la compañía ${f.companiaId}: ${que}${f.predeterminada ? ' (predeterminada)' : ''}`,
  });
}

// ── Lectura ──────────────────────────────────────────────────────────────────────────────────────────────────────────

// P4: la consola no tenía un listado de compañías filtrado al proveedor.
router.get('/companias', soloSinEnlaceOProveedor(), exigirFuncion('logistica.direcciones.ver'), async (req: Request, res: Response) => {
  const filas = await companiasDeLaLibreta(await alcanceDe(req));
  await registrarLecturaCompanias(req, filas.length);
  res.set('Cache-Control', 'no-store').json(filas);
});

router.get('/companias/:companiaId', soloSinEnlaceOProveedor(), exigirFuncion('logistica.direcciones.ver'), async (req: Request, res: Response, next: NextFunction) => {
  const companiaId = companiaIdDe(req, res);
  if (companiaId === null) return;
  const r = await ejecutar(res, next, async () => direccionesDeCompania(companiaId, await alcanceDe(req)));
  if (!r) return;
  await registrarLecturaLibreta(req, companiaId, r);
  res.set('Cache-Control', 'no-store').json(r);
});

// ── Escritura ────────────────────────────────────────────────────────────────────────────────────────────────────────

router.post('/companias/:companiaId', soloSinEnlaceOProveedor(), exigirFuncion('logistica.direcciones.gestionar'), async (req: Request, res: Response, next: NextFunction) => {
  const companiaId = companiaIdDe(req, res);
  if (companiaId === null) return;
  const parsed = direccionClienteCuerpoSchema.safeParse(req.body);
  if (!parsed.success) { responder400(res, parsed.error); return; }
  const fila = await ejecutar(res, next, async () => crearDireccion(
    companiaId, { datos: datosDe(parsed.data), predeterminada: parsed.data.predeterminada },
    { usuarioId: req.user!.sub, alcance: await alcanceDe(req) },
  ));
  if (!fila) return;
  await auditar(req, 'create', fila, 'agregada');
  res.status(201).json(direccionDto(fila));
});

router.patch('/:id', soloSinEnlaceOProveedor(), exigirFuncion('logistica.direcciones.gestionar'), async (req: Request, res: Response, next: NextFunction) => {
  const parsed = direccionClienteCambiosSchema.safeParse(req.body);
  if (!parsed.success) { responder400(res, parsed.error); return; }
  const id = req.params.id!;
  const fila = await ejecutar(res, next, async () => actualizarDireccion(id, cambiosDe(parsed.data), await autorDe(req, id)));
  if (!fila) return;
  await auditar(req, 'update', fila, 'editada');
  res.json(direccionDto(fila));
});

router.post('/:id/predeterminada', soloSinEnlaceOProveedor(), exigirFuncion('logistica.direcciones.gestionar'), async (req: Request, res: Response, next: NextFunction) => {
  const id = req.params.id!;
  const fila = await ejecutar(res, next, async () => actualizarDireccion(id, { predeterminada: true }, await autorDe(req, id)));
  if (!fila) return;
  await auditar(req, 'update', fila, 'marcada como predeterminada');
  res.json(direccionDto(fila));
});

router.post('/:id/desactivar', soloSinEnlaceOProveedor(), exigirFuncion('logistica.direcciones.gestionar'), async (req: Request, res: Response, next: NextFunction) => {
  const id = req.params.id!;
  const fila = await ejecutar(res, next, async () => desactivarDireccion(id, await autorDe(req, id)));
  if (!fila) return;
  await auditar(req, 'update', fila, 'desactivada');
  res.json(direccionDto(fila));
});

export default router;
