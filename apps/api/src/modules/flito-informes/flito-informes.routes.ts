// FLITO «Informes» — informes a clientes con modelos configurables (Épica #14911, ADR-0061, PR b). Montado en
// `/api/flito/informes` SIN `conAlcance`: cerrado a todo enlace. Diseño: docs/diseno/epica-14911-clientes-360-informes.md
// §3.2–§3.8. Rutas relativas al montaje (p. ej. `POST /api/flito/informes/informes/buscar`).
//
// RN-INF-1 · Toda ruta exige sesión (`authMiddleware`) y su operación (`exigirFuncion`): `informes.informe.ver` /
//   `informes.informe.generar` (ítem `pagina.flito_informes`) e `informes.modelos.ver` / `informes.modelos.gestionar`
//   (ítem `pagina.flito_informes_modelos`), de la 0354, solo `admin` por defecto.
// RN-INF-2 · Estados (§3.3): manual sin `requiere_revision` → `generado`; manual con revisión o programado →
//   `por_revisar` (solo `confirmar` lo pasa a `generado`; sin cuatro ojos). SMTP aceptado → `enviado`; fallo →
//   `error_envio`, nunca `enviado`.
// RN-INF-3 · Ley 1581: el informe y su PDF llevan SOLO agregados — sin gestores (`porGestor` no se usa), documentos,
//   correos ni placas (`DatosInforme` no tiene esos campos). Filtros en el body; en el path, solo uuids.
// RN-INF-4 · La IA no bloquea: si Anthropic falla o se agota el tiempo, los hallazgos quedan vacíos y editables
//   (`hallazgos_origen = 'sin_ia'`), el PDF se genera igual y el prompt nunca se loguea.
// RN-INF-5 · Manda la instantánea (`modelo_snapshot`): editar o eliminar el modelo no cambia informes ya generados.
//   El borrado de modelos es lógico y responde cuántas programaciones quedan sin modelo válido.
// RN-INF-6 · `PUT …/hallazgos` usa control optimista (`version`): 409 `VERSION_DESACTUALIZADA` si no coincide; al
//   guardar se re-renderiza el PDF y `version++`. Respuestas `Cache-Control: no-store`; el body no se loguea.
//
// Errores: 400 (params o body) · 403 (sin la operación) · 404 `*_NO_ENCONTRADO` · 409 `MODELO_NOMBRE_DUPLICADO` /
// `VERSION_DESACTUALIZADA` / `ESTADO_INVALIDO` · 422 `CLIENTE_SIN_DATOS_FISCALES` · 503 `no_disponible`.
// Bloque B0 (contract-first): los handlers validan y responden 501 hasta B1 (servicios).
import { Router, type Request, type Response } from 'express';
import type { z } from 'zod';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion } from '../../shared/middleware/exigir-funcion.js';
import {
  buscarInformesBodySchema, cuerpoModeloInformeSchema, editarHallazgosBodySchema, generarInformeBodySchema,
  paramsIdSchema,
} from './flito-informes.esquemas.js';

const router = Router();
router.use(authMiddleware);
router.use((_req: Request, res: Response, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

/** Valida params (si `conId`) y body (si se da); responde 400 y devuelve false si algo no cuadra. */
function validar(req: Request, res: Response, opciones: { conId?: boolean; body?: z.ZodTypeAny }): boolean {
  if (opciones.conId && !paramsIdSchema.safeParse(req.params).success) {
    res.status(400).json({ error: 'Identificador inválido.' });
    return false;
  }
  if (opciones.body && !opciones.body.safeParse(req.body ?? {}).success) {
    res.status(400).json({ error: 'Datos inválidos.' });
    return false;
  }
  return true;
}

/** B0: el contrato existe, el servicio llega en B1. */
const noImplementado = (res: Response): void => { res.status(501).json({ error: 'NO_IMPLEMENTADO' }); };

/** `ListaClientesInforme`: clientes activos no borrados (sin alertas ni motor). */
router.get('/clientes', exigirFuncion('informes.informe.ver'), (_req: Request, res: Response) => {
  noImplementado(res);
});

/** `ListaModelosInforme`: los no eliminados. */
router.get('/modelos', exigirFuncion('informes.modelos.ver'), (_req: Request, res: Response) => {
  noImplementado(res);
});

/** `CuerpoModeloInforme` → 201 `ModeloInforme`. `audit()`. */
router.post('/modelos', exigirFuncion('informes.modelos.gestionar'), (req: Request, res: Response) => {
  if (!validar(req, res, { body: cuerpoModeloInformeSchema })) return;
  noImplementado(res);
});

/** `CuerpoModeloInforme` → `ModeloInforme`. `audit()`. */
router.put('/modelos/:id', exigirFuncion('informes.modelos.gestionar'), (req: Request, res: Response) => {
  if (!validar(req, res, { conId: true, body: cuerpoModeloInformeSchema })) return;
  noImplementado(res);
});

/** Borrado lógico → `RespuestaBorrarModelo`. `audit()`. */
router.delete('/modelos/:id', exigirFuncion('informes.modelos.gestionar'), (req: Request, res: Response) => {
  if (!validar(req, res, { conId: true })) return;
  noImplementado(res);
});

/** `BuscarInformesBody` → `PaginaInformes`. */
router.post('/informes/buscar', exigirFuncion('informes.informe.ver'), (req: Request, res: Response) => {
  if (!validar(req, res, { body: buscarInformesBodySchema })) return;
  noImplementado(res);
});

/** `GenerarInformeBody` → 201 `InformeDetalle` (datos del motor, hallazgos IA, PDF a S3, estado §3.3). Con limitador. */
router.post('/informes', exigirFuncion('informes.informe.generar'), (req: Request, res: Response) => {
  if (!validar(req, res, { body: generarInformeBodySchema })) return;
  noImplementado(res);
});

/** `InformeDetalle`. */
router.get('/informes/:id', exigirFuncion('informes.informe.ver'), (req: Request, res: Response) => {
  if (!validar(req, res, { conId: true })) return;
  noImplementado(res);
});

/** PDF de la versión vigente desde S3 (`application/pdf`, `inline`). */
router.get('/informes/:id/pdf', exigirFuncion('informes.informe.ver'), (req: Request, res: Response) => {
  if (!validar(req, res, { conId: true })) return;
  noImplementado(res);
});

/** `EditarHallazgosBody` → `InformeDetalle` (re-render del PDF y `version++`). */
router.put('/informes/:id/hallazgos', exigirFuncion('informes.informe.generar'), (req: Request, res: Response) => {
  if (!validar(req, res, { conId: true, body: editarHallazgosBodySchema })) return;
  noImplementado(res);
});

/** `por_revisar → generado` → `InformeDetalle`. `audit()`. */
router.post('/informes/:id/confirmar', exigirFuncion('informes.informe.generar'), (req: Request, res: Response) => {
  if (!validar(req, res, { conId: true })) return;
  noImplementado(res);
});

export default router;
