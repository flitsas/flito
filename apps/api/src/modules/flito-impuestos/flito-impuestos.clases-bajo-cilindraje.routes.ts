// FLITO Impuestos — lista blanca de clases de bajo cilindraje (Épica #14713, bloque 1; ADR-0055 §4–§5).
// Las clases de vehículo a las que aplica la regla de cilindraje (≤125 cc → «No aplica»; sin cilindraje válido →
// «Verificar»). Tabla `flito_impuesto_clases_bajo_cilindraje` (0328); hoy solo `MOTOCICLETA`.
//
// CONTRACT-FIRST (F0): las tres rutas responden 501 hasta que el servicio entre en el paso siguiente; guardas, Zod y
// montaje ya son los definitivos (el inventario de permisos las mide desde ahora).
//
// Montaje: `router.use('/clases-bajo-cilindraje', …)` en flito-impuestos.routes.ts, ANTES de `GET /:id` (si no,
// «clases-bajo-cilindraje» se leería como id). Sub-router en archivo APARTE para que el inventario de guardas
// (`FICHEROS_EN_ALCANCE`) vea solo estas tres rutas.
//
// AUTENTICACIÓN PROPIA: cada fichero del inventario exige su propio `router.use(authMiddleware)`. El router padre ya
// autentica antes de montarlo, así que autentica dos veces (inocuo, igual que direccionRouter).
//
// Permisos: la lectura reutiliza la función de la cola (`impuestos.cola.ver`: catálogo sin datos personales); la
// escritura exige `impuestos.clases_bajo_cilindraje.editar` (nace en el árbol, solo `admin`, 0329) y sin enlace
// (`soloSinEnlace`: un usuario enlazado a cliente/proveedor no edita una regla global). Sin PII: no hay `logPiiAccess`;
// las mutaciones irán por `audit()`.

import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion } from '../../shared/middleware/exigir-funcion.js';
import { soloSinEnlace } from '../../shared/middleware/frontera-enlace.js';

/** Body del alta: la clase cruda; el servicio la normaliza en SQL (mayúsculas, sin tildes, espacios colapsados). */
export const altaClaseSchema = z.object({ clase: z.string().trim().min(1).max(50) });
const idSchema = z.string().uuid();

const NO_IMPLEMENTADO = { error: 'No implementado' } as const;

const router = Router();
router.use(authMiddleware);

// GET / — la lista blanca (`ClaseBajoCilindraje[]`).
router.get('/', exigirFuncion('impuestos.cola.ver'), (_req: Request, res: Response) => {
  res.status(501).json(NO_IMPLEMENTADO);
});

// POST / — alta de una clase. 201; 409 si ya está; 400 si queda vacía al normalizar. `audit()`.
router.post('/', soloSinEnlace(), exigirFuncion('impuestos.clases_bajo_cilindraje.editar'), (req: Request, res: Response) => {
  const cuerpo = altaClaseSchema.safeParse(req.body);
  if (!cuerpo.success) { res.status(400).json({ error: 'La clase es obligatoria y tiene como máximo 50 caracteres.' }); return; }
  res.status(501).json(NO_IMPLEMENTADO);
});

// DELETE /:id — baja de una clase. 204 o 404. `audit()`.
router.delete('/:id', soloSinEnlace(), exigirFuncion('impuestos.clases_bajo_cilindraje.editar'), (req: Request, res: Response) => {
  if (!idSchema.safeParse(req.params.id).success) { res.status(400).json({ error: 'Identificador inválido.' }); return; }
  res.status(501).json(NO_IMPLEMENTADO);
});

export default router;
