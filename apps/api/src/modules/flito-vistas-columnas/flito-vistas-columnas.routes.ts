// Vistas de columnas persistidas (ADR-0045). Montado en /api/flito/vistas-columnas.
//
// Guardas (ADR-0025, ADR-0045 §Guardas):
//   · authMiddleware en todo el router.
//   · Frontera por enlace POR TABLA (bug del 2026-12-14): el montaje (`vistasColumnasConFrontera`, `app.ts`) envuelve
//     el router con el `conAlcance` del módulo de la tabla (`moduloFrontera` del catálogo), así que un usuario con
//     enlace alcanza las vistas de una tabla si y solo si alcanza su módulo. Tablas sin módulo (lotes): cerradas a
//     todo enlace. Lo que es configuración GLOBAL (compartidas y predeterminada general) sigue siendo de quien tiene
//     la función de administrar y, además, solo sin enlace: un enlace no fija lo que ven los demás usuarios.
//   · Acceso a la tabla: la función que dice el catálogo (`tramites.cola.ver` para flito-tramites),
//     aplicada por `guardaTabla` con `exigirFuncion`. Un tablaId desconocido responde 404.
//   · Columnas: `funcionesConcedidas` decide qué claves puede ver/guardar el usuario (RN-VC2, RN-VC3).
//   · Vistas compartidas y predeterminada general: la función `tramites.vistas_columnas.administrar`
//     («Administrar vistas de columnas», ADR-0045; nace en el árbol y solo `admin` la recibe). En la general
//     la exige `exigirFuncion` en la ruta; en las compartidas la consulta `tieneFuncion` en línea y decide el
//     servicio (`puedeAdministrar`), porque el alcance viene en el cuerpo y la ruta es la misma. Nunca el
//     nombre del rol (HU #13425 AC6).
//
// Auditoría: POST, PUT, DELETE y los dos PUT de predeterminada van por `audit()`. Solo CLAVES de columna
// y ids; nunca el nombre de la vista ni valores de datos del titular (RN-VC10).
import { Router, type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion, funcionesConcedidas, tieneFuncion } from '../../shared/middleware/exigir-funcion.js';
import { audit } from '../../shared/middleware/audit.js';
import { soloSinEnlace } from '../../shared/middleware/frontera-enlace.js';
import {
  obtenerTablaVistas, funcionesDeColumnas, type TablaVistas,
} from './flito-vistas-columnas.catalogo.js';
import {
  actualizarVista, borrarVista, crearVista, fijarPredeterminadaGeneral, fijarPredeterminadaPersonal,
  listarVistas, VistasColumnasError, type ActorVistas,
} from './flito-vistas-columnas.service.js';
import {
  actualizarVistaSchema, crearVistaSchema, predeterminadaSchema, vistaIdParamSchema,
} from './flito-vistas-columnas.schemas.js';

const router = Router();
router.use(authMiddleware);

const RECURSO = 'flito_vistas_columnas';
const RECURSO_PREF = 'flito_vistas_columnas_preferencias';

/** Resuelve la tabla de la ruta y aplica su permiso de acceso. Sin tabla → 404; sin permiso → lo dice exigirFuncion. */
function guardaTabla(req: Request, res: Response, next: NextFunction): void {
  const tabla = obtenerTablaVistas(String(req.params.tablaId ?? ''));
  if (!tabla) {
    res.status(404).json({ error: 'Tabla no encontrada', codigo: 'TABLA_NO_ENCONTRADA' });
    return;
  }
  res.locals.tabla = tabla;
  const guarda: RequestHandler = exigirFuncion(tabla.funcionAcceso);
  guarda(req, res, next);
}

const tablaDe = (res: Response): TablaVistas => res.locals.tabla as TablaVistas;

async function actorDe(req: Request): Promise<ActorVistas> {
  const user = req.user!;
  // Un usuario con enlace nunca administra (vistas compartidas): son configuración de todos los usuarios.
  const sinEnlace = req.frontera?.enlace === 'ninguno';
  return { userId: Number(user.sub), puedeAdministrar: sinEnlace && await tieneFuncion(req, 'tramites.vistas_columnas.administrar') };
}

/** Claves que el usuario puede ver en esta tabla (una sola consulta de permisos). */
async function permitidasDe(req: Request, tabla: TablaVistas): Promise<ReadonlySet<string>> {
  return funcionesConcedidas(req, funcionesDeColumnas(tabla));
}

/** Envoltorio: errores de dominio → su HTTP; cualquier otro sigue al manejador global. */
function envolver(
  fn: (req: Request, res: Response) => Promise<void>,
): RequestHandler {
  return (req, res, next) => {
    fn(req, res).catch((e: unknown) => {
      if (e instanceof VistasColumnasError) {
        res.status(e.status).json({ error: e.message, codigo: e.codigo });
        return;
      }
      next(e);
    });
  };
}

const invalido = (res: Response): void => { res.status(400).json({ error: 'Datos inválidos' }); };

// GET /:tablaId — columnas disponibles, vista activa, sistema, vistas visibles.
router.get('/:tablaId', guardaTabla, envolver(async (req, res) => {
  const tabla = tablaDe(res);
  const respuesta = await listarVistas(tabla, await actorDe(req), await permitidasDe(req, tabla));
  res.json(respuesta);
}));

// POST /:tablaId/vistas — crea vista personal (cualquiera con acceso) o compartida (admin).
router.post('/:tablaId/vistas', guardaTabla, envolver(async (req, res) => {
  const tabla = tablaDe(res);
  const cuerpo = crearVistaSchema.safeParse(req.body);
  if (!cuerpo.success) return invalido(res);
  const actor = await actorDe(req);
  const creada = await crearVista(tabla, actor, await permitidasDe(req, tabla), cuerpo.data);
  audit(req, {
    action: 'create', resource: RECURSO, resourceId: String(creada.id),
    detail: `tabla=${tabla.tablaId}; alcance=${cuerpo.data.alcance}; columnas=${cuerpo.data.columnas.join(',')}`,
  });
  res.status(201).json(creada);
}));

// PUT /:tablaId/vistas/:vistaId — nombre y/o columnas, con control de versión.
router.put('/:tablaId/vistas/:vistaId', guardaTabla, envolver(async (req, res) => {
  const tabla = tablaDe(res);
  const vistaId = vistaIdParamSchema.safeParse(req.params.vistaId);
  const cuerpo = actualizarVistaSchema.safeParse(req.body);
  if (!vistaId.success || !cuerpo.success) return invalido(res);
  const actualizada = await actualizarVista(
    tabla, await actorDe(req), await permitidasDe(req, tabla), vistaId.data, cuerpo.data,
  );
  audit(req, {
    action: 'update', resource: RECURSO, resourceId: String(vistaId.data),
    detail: `tabla=${tabla.tablaId}${cuerpo.data.columnas ? `; columnas=${cuerpo.data.columnas.join(',')}` : ''}`,
  });
  res.json(actualizada);
}));

// DELETE /:tablaId/vistas/:vistaId — los punteros que la usaban caen a su siguiente nivel (RN-VC7).
router.delete('/:tablaId/vistas/:vistaId', guardaTabla, envolver(async (req, res) => {
  const tabla = tablaDe(res);
  const vistaId = vistaIdParamSchema.safeParse(req.params.vistaId);
  if (!vistaId.success) return invalido(res);
  await borrarVista(tabla, await actorDe(req), vistaId.data);
  audit(req, { action: 'delete', resource: RECURSO, resourceId: String(vistaId.data), detail: `tabla=${tabla.tablaId}` });
  res.status(204).end();
}));

// PUT /:tablaId/predeterminada/personal — `null` = restablecer (vista del sistema).
router.put('/:tablaId/predeterminada/personal', guardaTabla, envolver(async (req, res) => {
  const tabla = tablaDe(res);
  const cuerpo = predeterminadaSchema.safeParse(req.body);
  if (!cuerpo.success) return invalido(res);
  await fijarPredeterminadaPersonal(tabla, await actorDe(req), cuerpo.data.vistaId);
  audit(req, {
    action: 'update', resource: RECURSO_PREF,
    detail: `tabla=${tabla.tablaId}; ambito=personal; ${cuerpo.data.vistaId === null ? 'restablecer' : 'vista'}`,
  });
  res.json({ vistaId: cuerpo.data.vistaId });
}));

// PUT /:tablaId/predeterminada/general — `tramites.vistas_columnas.administrar`, solo sin enlace. `null` = quitar la general.
router.put('/:tablaId/predeterminada/general', soloSinEnlace(), guardaTabla, exigirFuncion('tramites.vistas_columnas.administrar'), envolver(async (req, res) => {
  const tabla = tablaDe(res);
  const cuerpo = predeterminadaSchema.safeParse(req.body);
  if (!cuerpo.success) return invalido(res);
  await fijarPredeterminadaGeneral(tabla, await actorDe(req), cuerpo.data.vistaId);
  audit(req, {
    action: 'update', resource: RECURSO_PREF,
    detail: `tabla=${tabla.tablaId}; ambito=general; ${cuerpo.data.vistaId === null ? 'quitar' : 'vista'}`,
  });
  res.json({ vistaId: cuerpo.data.vistaId });
}));

export default router;
