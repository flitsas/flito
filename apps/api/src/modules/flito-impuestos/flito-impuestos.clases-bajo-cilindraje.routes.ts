// FLITO Impuestos — lista blanca de clases de bajo cilindraje (Épica #14713, bloque 1; ADR-0056 §4–§5).
// Las clases de vehículo a las que aplica la regla de cilindraje (≤125 cc → «No aplica»; sin cilindraje válido →
// «Verificar»). Tabla `flito_impuesto_clases_bajo_cilindraje` (0329); hoy solo `MOTOCICLETA`.
//
// Servicio: `flito-impuestos.clases-bajo-cilindraje.service.ts` (normaliza en SQL, misma expresión que el EXISTS).
//
// Montaje: `router.use('/clases-bajo-cilindraje', …)` en flito-impuestos.routes.ts, ANTES de `GET /:id` (si no,
// «clases-bajo-cilindraje» se leería como id). Sub-router en archivo APARTE para que el inventario de guardas
// (`FICHEROS_EN_ALCANCE`) vea solo estas tres rutas.
//
// AUTENTICACIÓN PROPIA: cada fichero del inventario exige su propio `router.use(authMiddleware)`. El router padre ya
// autentica antes de montarlo, así que autentica dos veces (inocuo, igual que direccionRouter).
//
// Permisos: la lectura reutiliza la función de la cola (`impuestos.cola.ver`: catálogo sin datos personales); la
// escritura exige `impuestos.clases_bajo_cilindraje.editar` (nace en el árbol, solo `admin`, 0330) y sin enlace
// (`soloSinEnlace`: un usuario enlazado a cliente/proveedor no edita una regla global). Sin PII: no hay `logPiiAccess`;
// las mutaciones irán por `audit()`.

import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion } from '../../shared/middleware/exigir-funcion.js';
import { soloSinEnlace } from '../../shared/middleware/frontera-enlace.js';
import { audit } from '../../shared/middleware/audit.js';
import {
  ClaseDuplicadaError, ClaseNoEncontradaError, ClaseVaciaError, agregarClase, eliminarClase, listarClases,
} from './flito-impuestos.clases-bajo-cilindraje.service.js';

/** Body del alta: la clase cruda; el servicio la normaliza en SQL (mayúsculas, sin tildes, espacios colapsados). */
export const altaClaseSchema = z.object({ clase: z.string().trim().min(1).max(50) });
const idSchema = z.string().uuid();

const RECURSO = 'flito_impuesto_clase_bajo_cilindraje';

const router = Router();
router.use(authMiddleware);

// GET / — la lista blanca (`ClaseBajoCilindraje[]`).
router.get('/', exigirFuncion('impuestos.cola.ver'), async (_req: Request, res: Response) => {
  res.json({ items: await listarClases() });
});

// POST / — alta de una clase. 201; 409 si ya está; 400 si queda vacía al normalizar. `audit()`.
router.post('/', soloSinEnlace(), exigirFuncion('impuestos.clases_bajo_cilindraje.editar'), async (req: Request, res: Response) => {
  const cuerpo = altaClaseSchema.safeParse(req.body);
  if (!cuerpo.success) { res.status(400).json({ error: 'La clase es obligatoria y tiene como máximo 50 caracteres.' }); return; }
  try {
    const creada = await agregarClase(cuerpo.data.clase, req.user?.sub ?? null);
    await audit(req, { action: 'create', resource: RECURSO, resourceId: creada.id, detail: `Clase añadida a la lista blanca de bajo cilindraje: ${creada.clase}` });
    res.status(201).json(creada);
  } catch (e) {
    if (e instanceof ClaseDuplicadaError) { res.status(409).json({ error: 'La clase ya está en la lista' }); return; }
    if (e instanceof ClaseVaciaError) { res.status(400).json({ error: 'La clase es obligatoria y tiene como máximo 50 caracteres.' }); return; }
    throw e;
  }
});

// DELETE /:id — baja de una clase. 204 o 404. `audit()`.
router.delete('/:id', soloSinEnlace(), exigirFuncion('impuestos.clases_bajo_cilindraje.editar'), async (req: Request, res: Response) => {
  if (!idSchema.safeParse(req.params.id).success) { res.status(400).json({ error: 'Identificador inválido.' }); return; }
  try {
    const borrada = await eliminarClase(req.params.id);
    await audit(req, { action: 'delete', resource: RECURSO, resourceId: borrada.id, detail: `Clase retirada de la lista blanca de bajo cilindraje: ${borrada.clase}` });
    res.status(204).end();
  } catch (e) {
    if (e instanceof ClaseNoEncontradaError) { res.status(404).json({ error: 'La clase no existe' }); return; }
    throw e;
  }
});

export default router;
