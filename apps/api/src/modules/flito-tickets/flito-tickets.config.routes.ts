// Configuración de los tickets: catálogos, módulos, reglas de área, directorio y correo (Épica #15202, §8). La monta
// `flito-tickets.routes.ts` antes de `/:id`. Todo exige `tickets.configuracion.administrar` y toda mutación deja `audit()`.
//
// Errores: 400 · 403 · 404 `no_encontrado` · 409 `duplicado`, `en_uso`, `fusion_no_permitida`, `cuenta_ya_vinculada`,
// `datos_de_la_cuenta`.
import { Router, type Request } from 'express';
import { audit } from '../../shared/middleware/audit.js';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion } from '../../shared/middleware/exigir-funcion.js';
import { logPiiAccess } from '../../shared/pii-audit.js';
import {
  crearEnCatalogo, editarCatalogo, editarPrioridad, fijarReglaArea, leerCatalogos, listarReglasArea, quitarReglaArea,
} from './flito-tickets.catalogos.js';
import { editarAjustesCorreo, leerAjustesCorreo } from './flito-tickets.correos.js';
import { buscarAsignables, buscarCuentas, crearAsignable, editarAsignable, vincularAsignable } from './flito-tickets.directorio.js';
import {
  buscarAsignablesSchema, buscarCuentasSchema, correoAjustesSchema, crearAsignableSchema, crearCatalogoSchema, editarAsignableSchema, editarCatalogoSchema,
  editarModuloSchema, editarPrioridadSchema, fusionarModuloSchema, paramsId, paramsPrioridad, queryModulos, reglaAreaSchema,
  vincularAsignableSchema,
} from './flito-tickets.esquemas.js';
import { ruta, usuarioDe, validar } from './flito-tickets.http.js';
import { editarModulo, fusionarModulo, listarModulos } from './flito-tickets.modulos.js';

const router = Router();
router.use(authMiddleware);

/** `campos`: nombres de lo que cambió, nunca valores (el directorio lleva nombres y correos). */
const auditar = (req: Request, action: 'create' | 'update' | 'delete', que: string, id: string, campos?: object) =>
  audit(req, { action, resource: `flito_ticket_${que}`, resourceId: id, detail: campos ? `campos: ${Object.keys(campos).join(', ')}` : undefined });

const registrarDirectorio = (req: Request, motivo: string, filas: number) => logPiiAccess(req, {
  resourceTipo: 'flito_ticket_asignable', resourceId: null, accion: 'read', motivo: `${motivo} · ${filas} filas`,
  camposAccedidos: ['nombre', 'correo'],
});

// ── Catálogos ────────────────────────────────────────────────────────────────────────────────────────────────────────
/** `TicketOpcionesDto` con los inactivos. */
router.get('/catalogos', exigirFuncion('tickets.configuracion.administrar'), ruta(async (_req, res) => {
  res.json(await leerCatalogos());
}));

router.post('/catalogos/tipos', exigirFuncion('tickets.configuracion.administrar'), ruta(async (req, res) => {
  const fila = await crearEnCatalogo('tipos', validar(crearCatalogoSchema, req.body));
  await auditar(req, 'create', 'tipo', fila.id);
  res.status(201).json(fila);
}));

router.patch('/catalogos/tipos/:id', exigirFuncion('tickets.configuracion.administrar'), ruta(async (req, res) => {
  const cambios = validar(editarCatalogoSchema, req.body);
  const fila = await editarCatalogo('tipos', validar(paramsId, req.params).id, cambios);
  await auditar(req, 'update', 'tipo', fila.id, cambios);
  res.json(fila);
}));

router.post('/catalogos/areas', exigirFuncion('tickets.configuracion.administrar'), ruta(async (req, res) => {
  const fila = await crearEnCatalogo('areas', validar(crearCatalogoSchema, req.body));
  await auditar(req, 'create', 'area', fila.id);
  res.status(201).json(fila);
}));

router.patch('/catalogos/areas/:id', exigirFuncion('tickets.configuracion.administrar'), ruta(async (req, res) => {
  const cambios = validar(editarCatalogoSchema, req.body);
  const fila = await editarCatalogo('areas', validar(paramsId, req.params).id, cambios);
  await auditar(req, 'update', 'area', fila.id, cambios);
  res.json(fila);
}));

/** Las prioridades son fijas: se cambian su nombre, sus horas, cuál es la de por defecto y si se usan. */
router.patch('/catalogos/prioridades/:codigo', exigirFuncion('tickets.configuracion.administrar'), ruta(async (req, res) => {
  const cambios = validar(editarPrioridadSchema, req.body);
  const fila = await editarPrioridad(validar(paramsPrioridad, req.params).codigo, cambios);
  await auditar(req, 'update', 'prioridad', fila.codigo, cambios);
  res.json(fila);
}));

// ── Módulos ──────────────────────────────────────────────────────────────────────────────────────────────────────────
/** `?sistemaId=&estado=&pagina=&tamano=` → `TicketModulosPaginaDto`. Sin los fusionados. */
router.get('/catalogos/modulos', exigirFuncion('tickets.configuracion.administrar'), ruta(async (req, res) => {
  res.json(await listarModulos(validar(queryModulos, req.query)));
}));

router.patch('/catalogos/modulos/:id', exigirFuncion('tickets.configuracion.administrar'), ruta(async (req, res) => {
  const cambios = validar(editarModuloSchema, req.body);
  const fila = await editarModulo(validar(paramsId, req.params).id, cambios);
  await auditar(req, 'update', 'modulo', fila.id, cambios);
  res.json(fila);
}));

/** Une este módulo dentro de `destinoId` y devuelve el destino. No tiene vuelta. */
router.post('/catalogos/modulos/:id/fusionar', exigirFuncion('tickets.configuracion.administrar'), ruta(async (req, res) => {
  const { id } = validar(paramsId, req.params);
  const destino = await fusionarModulo(id, validar(fusionarModuloSchema, req.body).destinoId);
  await audit(req, { action: 'update', resource: 'flito_ticket_modulo', resourceId: id, detail: `fusionado en ${destino.id}` });
  res.json(destino);
}));

// ── Reglas de área ───────────────────────────────────────────────────────────────────────────────────────────────────
router.get('/reglas/areas', exigirFuncion('tickets.configuracion.administrar'), ruta(async (_req, res) => {
  res.json(await listarReglasArea());
}));

/** Crea o cambia la regla de ese sistema y módulo (`moduloId: null` = todo el sistema). */
router.put('/reglas/areas', exigirFuncion('tickets.configuracion.administrar'), ruta(async (req, res) => {
  const regla = await fijarReglaArea(validar(reglaAreaSchema, req.body));
  await audit(req, { action: 'update', resource: 'flito_ticket_regla_area', resourceId: regla.id, detail: `área ${regla.area.id}` });
  res.json(regla);
}));

router.delete('/reglas/areas/:id', exigirFuncion('tickets.configuracion.administrar'), ruta(async (req, res) => {
  const { id } = validar(paramsId, req.params);
  await quitarReglaArea(id);
  await auditar(req, 'delete', 'regla_area', id);
  res.status(204).end();
}));

// ── Correo ───────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Desde qué buzón salen los correos y qué le falta al ambiente para enviarlos. */
router.get('/correo', exigirFuncion('tickets.configuracion.administrar'), ruta(async (_req, res) => {
  res.json(await leerAjustesCorreo());
}));

router.put('/correo', exigirFuncion('tickets.configuracion.administrar'), ruta(async (req, res) => {
  const ajustes = await editarAjustesCorreo(validar(correoAjustesSchema, req.body));
  await auditar(req, 'update', 'ajustes', 'correo', { remitente: true });
  res.json(ajustes);
}));

// ── Directorio de asignables ─────────────────────────────────────────────────────────────────────────────────────────
/** `BuscarAsignablesBody` → `TicketAsignablesPaginaDto`. */
router.post('/directorio/buscar', exigirFuncion('tickets.configuracion.administrar'), ruta(async (req, res) => {
  const pagina = await buscarAsignables(validar(buscarAsignablesSchema, req.body ?? {}));
  await registrarDirectorio(req, 'Directorio', pagina.filas.length);
  res.json(pagina);
}));

/** Cuentas activas que aún no están en el directorio. */
router.post('/directorio/cuentas/buscar', exigirFuncion('tickets.configuracion.administrar'), ruta(async (req, res) => {
  const cuentas = await buscarCuentas(validar(buscarCuentasSchema, req.body).texto);
  await registrarDirectorio(req, 'Cuentas para vincular', cuentas.length);
  res.json(cuentas);
}));

router.post('/directorio', exigirFuncion('tickets.configuracion.administrar'), ruta(async (req, res) => {
  const persona = await crearAsignable(validar(crearAsignableSchema, req.body), usuarioDe(req));
  await auditar(req, 'create', 'asignable', persona.id);
  res.status(201).json(persona);
}));

router.patch('/directorio/:id', exigirFuncion('tickets.configuracion.administrar'), ruta(async (req, res) => {
  const cambios = validar(editarAsignableSchema, req.body);
  const persona = await editarAsignable(validar(paramsId, req.params).id, cambios);
  await auditar(req, 'update', 'asignable', persona.id, cambios);
  res.json(persona);
}));

/** Vincular la cuenta de FLITO de esa persona: conserva su historial. */
router.post('/directorio/:id/vincular', exigirFuncion('tickets.configuracion.administrar'), ruta(async (req, res) => {
  const { usuarioId } = validar(vincularAsignableSchema, req.body);
  const persona = await vincularAsignable(validar(paramsId, req.params).id, usuarioId, usuarioDe(req));
  await audit(req, { action: 'update', resource: 'flito_ticket_asignable', resourceId: persona.id, detail: `vinculado al usuario ${usuarioId}` });
  res.json(persona);
}));

export default router;
