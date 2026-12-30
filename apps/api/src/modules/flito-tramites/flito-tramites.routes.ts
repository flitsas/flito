// FLITO Trámites unificado (HTTP). Porta packages/server/src/tramites/tramites.controlador.ts. Montado
// en /api/flito/tramites (coexiste con /api/tramites del grande). Los gestores NO entran: cada uno sigue
// en su propia cola (/soat, /impuestos); esta es la vista de quien despacha. Lectura Operaciones/Auditoría.

import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  TipoSoporteZip,
  type ResultadoGestion, type TarjetaTramiteGestion,
} from '@operaciones/shared-types';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion } from '../../shared/middleware/exigir-funcion.js';
import { alcanceDe, soloSinEnlace } from '../../shared/middleware/frontera-enlace.js';
import { esProyeccionCliente } from '../../shared/alcance-filas.js';
import { exigirTramitesPropios, tramiteEnAlcance } from './flito-tramites.alcance.js';
import { audit } from '../../shared/middleware/audit.js';
import { soportesDeTramite } from '../../shared/soportes/soportes-consulta.js';
import { conCambioSoportes } from '../flito-soportes-cambio/flito-soportes-cambio.service.js';
import {
  comprobarTopeRegistrosZip, nombrePorPlaca, registrarAccesoZipTramites, resolverEntradasZip,
  ZipError, zipSoportesLimiter,
} from '../../shared/soportes/soportes-zip.js';
import { consolidarPorRegistro, emitirZipConsolidado } from '../../shared/soportes/soportes-zip-consolidar.js';
import {
  desbloquear, revocar, ExcepcionError, MOTIVO_MINIMO,
} from '../flito-excepciones/flito-excepciones.service.js';
import { ClienteNoOperableError } from '../clients/cliente-operable.js';
import { ProveedorSoatNoUsableError } from '../flito-parametrizacion/flito-proveedores-estado.service.js';
import {
  crearEmpresaDesdeTramite, crearTramiteDemo, facetas, historial, listar,
  registrosZipTramites, solicitarAmbos, solicitarImpuestos, solicitarSoat,
  type TramiteFila, type TramitesCtx,
} from './flito-tramites.service.js';
import { concesionValida, filtrosDesdeQuery } from './flito-tramites.filtros.js';
import { MAX_VISIBLES_NOVEDADES, novedades } from './flito-tramites-novedades.service.js';
import { CAMPOS_PII_DETALLE_TRAMITE, detalleTramite, nombreZipDeTramite } from './flito-tramites-detalle.service.js';
import {
  drFlitGestionLimiter, novedadesTramitesLimiter, registroManualTramiteLimiter, soatPdfContrasenaLimiter, soatPdfNombreClaveLimiter,
} from '../../shared/middleware/rateLimiter.js';
import {
  recibirArchivoManual, registrarImpuestoManual, registrarSoatManual, responderErrorRegistroManual,
} from './flito-tramites.registro-manual.js';
import { busquedaGestionSchema, motivoGestion, PAGINA_GESTION } from '../../shared/dr-flit-gestion.js';
import { exigirConsultaGestionDrFlit } from '../flito-dr-flit/dr-flit.funciones.js';
import { logPiiAccess } from '../../shared/pii-audit.js';
import { facturaVentaDeTramite } from './flito-tramites-factura-venta.service.js';
import {
  CAMPOS_PII_EXPORT_TRAMITES, COLUMNAS_EXPORT_TRAMITES, construirFilasExportTramites, nombreArchivoExportTramites,
} from './flito-tramites.export.service.js';
import { ExportColaDemasiadoGrandeError, exportColaLimiter } from '../../shared/export/cola-flito-excel.js';
import { sendExcel } from '../../shared/utils/excel.js';

const router = Router();
router.use(authMiddleware);


/** HU #13426: el ctx lleva el ALCANCE del enlace (`alcanceDe`, de la base), que viaja a SOAT/Impuestos. */
async function ctxDe(req: Request): Promise<TramitesCtx> {
  const user = req.user!;
  return { userId: user.sub, username: user.username, role: user.role, alcance: await alcanceDe(req) };
}

const loteSchema = z.object({ tramiteIds: z.array(z.string().guid()).min(1) });
const soatSchema = loteSchema.extend({ proveedorSoatId: z.string().guid() });

function bad(res: Response): void { res.status(400).json({ error: 'Datos inválidos' }); }

// GET / — tabla unificada, PAGINADA y filtrada en servidor. El parseo de la query vive en `flito-tramites.filtros.ts`
// (Épica #14782: lo comparte la selección «todo el filtro» del lote para FLIT 2).
router.get('/', exigirFuncion('tramites.cola.ver'), async (req: Request, res: Response) => {
  if (!concesionValida(req.query as Record<string, unknown>, res)) return;
  const resultado = await listar(filtrosDesdeQuery(req.query), await alcanceDe(req));
  // Regla 16: el listado proyecta datos del titular y del gestor. Nombres de campos, nunca valores; falla abierto.
  if (resultado.items.length > 0) {
    await logPiiAccess(req, {
      resourceTipo: 'flito_tramites', accion: 'read',
      camposAccedidos: ['nombre_completo', 'correo', 'nombre_gestor', 'correo_gestor'], motivo: 'Lectura del listado de trámites',
    });
  }
  res.json(resultado);
});

// POST /novedades/buscar (HU #13684; lectura por POST: los filtros pueden llevar PII, AGENTS.md §14) — ¿hay trámites nuevos o visibles actualizados desde `marca` (la del GET)?
// Mismo permiso y alcance que el listado. `filtros` va en el BODY (puede traer placa/NIT en `buscar`,
// regla 14). Responde solo dos contadores, sin ids ni PII; no se loguea el body.
const novedadesSchema = z.object({
  filtros: z.record(z.string(), z.string().max(200)).default({}),
  marca: z.string().datetime({ offset: true }),
  visibles: z.array(z.string().guid()).max(MAX_VISIBLES_NOVEDADES).default([]),
}).strict();

router.post('/novedades/buscar', exigirFuncion('tramites.cola.ver'), novedadesTramitesLimiter, async (req: Request, res: Response) => {
  const parsed = novedadesSchema.safeParse(req.body);
  if (!parsed.success) { bad(res); return; }
  const { filtros, marca, visibles } = parsed.data;
  if (!concesionValida(filtros, res)) return;
  const { nuevos, actualizados } = await novedades(filtrosDesdeQuery(filtros), marca, visibles, await alcanceDe(req));
  res.set('Cache-Control', 'no-store');
  res.json({ nuevos, actualizados });
});

/**
 * POST /exportar — Excel de la información BASE de los trámites (Bug #15272): sin SOAT, impuestos, derechos, logística
 * ni valores. Mismos filtros que el listado (en el BODY: `buscar` puede llevar placa o nombre, AGENTS.md §14), mismo
 * alcance y mismo `orden`, todas las páginas. Función propia `tramites.excel.exportar` (solo `admin` de partida).
 * El limiter es la bolsa compartida de los exports (el presupuesto es el heap del proceso). Orden: validar → consultar
 * (con tope) → rastro PII y `audit` → archivo. El 422 también deja rastro (`search`, filas=0): la consulta ya corrió.
 */
const exportarSchema = z.object({
  filtros: z.record(z.string(), z.string().max(4000)).default({}),
}).strict();

router.post('/exportar', exigirFuncion('tramites.excel.exportar'), exportColaLimiter, async (req: Request, res: Response) => {
  const parsed = exportarSchema.safeParse(req.body ?? {});
  if (!parsed.success) { bad(res); return; }
  const { filtros } = parsed.data;
  if (!concesionValida(filtros, res)) return;
  const rastro = (accion: 'export' | 'search', detalle: string) => logPiiAccess(req, {
    resourceTipo: 'flito_tramite', resourceId: null, accion,
    camposAccedidos: [...CAMPOS_PII_EXPORT_TRAMITES], motivo: `Export de trámites a Excel — ${detalle}`,
  });

  try {
    const filas = await construirFilasExportTramites(filtrosDesdeQuery(filtros), await alcanceDe(req));
    await rastro('export', `filas=${filas.length}`);
    await audit(req, { action: 'export', resource: 'flito_tramite', detail: `Export a Excel de trámites: ${filas.length} fila(s)` });
    res.set('Cache-Control', 'no-store');
    await sendExcel(res, nombreArchivoExportTramites(), COLUMNAS_EXPORT_TRAMITES, filas, {
      nombreHoja: 'Trámites', autofiltro: true, fijarCabecera: true,
    });
  } catch (e) {
    if (res.headersSent) throw e;
    if (e instanceof ExportColaDemasiadoGrandeError) {
      await rastro('search', 'filas=0 · resultado=excede_tope');
      res.status(e.status).json({ error: e.message, codigo: e.codigo });
      return;
    }
    throw e;
  }
});

// POST /buscar — consulta de gestión de Dr. Flit (HU #13836, Feature #13834). El valor (placa, VIN o id
// FLIT) va en el BODY (AGENTS.md §14). Mismo permiso, servicio y alcance que el listado GET; primera página
// de `TARJETAS_POR_MODULO` filas + total real. Rastro PII con 200 (también con 0 filas); con 400/403 no. El
// valor no entra en el motivo, ni en logs ni en `audit`. La tarjeta es el subconjunto de UX F6.6: sin
// comprador, documento, correo, VIN, soportes ni sub-estados.
function aTarjetaTramite(f: TramiteFila): TarjetaTramiteGestion {
  return {
    id: f.tramiteId, placa: f.vehiculo.placa, idFlit: f.idFlit, estado: f.estado, asignado: f.asignado,
    tipoTramite: f.tipoTramite, empresa: f.companiaNombre, creado: f.fechaCreacion,
  };
}

// HU #13941 (AC4/AC6): la función «Consultar la gestión» de Dr. Flit PRIMERO; la frontera sigue siendo `conAlcance`.
router.post('/buscar', exigirConsultaGestionDrFlit, exigirFuncion('tramites.cola.ver'), drFlitGestionLimiter, async (req: Request, res: Response) => {
  const parsed = busquedaGestionSchema.safeParse(req.body);
  if (!parsed.success) { bad(res); return; }
  const { items, total } = await listar({ buscar: parsed.data.valor, ...PAGINA_GESTION }, await alcanceDe(req));
  await logPiiAccess(req, {
    resourceTipo: 'flito_tramites', accion: 'search',
    camposAccedidos: ['placa', 'id_flit'], motivo: motivoGestion(items.length),
  });
  const cuerpo: ResultadoGestion<TarjetaTramiteGestion> = { total, items: items.map(aTarjetaTramite) };
  res.set('Cache-Control', 'no-store');
  res.json(cuerpo);
});

// GET /facetas — valores distintos para los dropdowns de filtro.
router.get('/facetas', exigirFuncion('tramites.cola.filtrar'), async (req: Request, res: Response) => {
  res.json(await facetas(await alcanceDe(req)));
});

// GET /:id/historial — auditoría de cambios del trámite (campo por campo). Operaciones/Auditoría.
router.get('/:id/historial', exigirFuncion('tramites.tramite.ver_historial'), async (req: Request, res: Response) => {
  // HU #13426 (AC2): un trámite fuera del alcance responde 404, igual que uno inexistente.
  const alcance = await alcanceDe(req);
  if (!await tramiteEnAlcance(req.params.id, alcance)) { res.status(404).json({ error: 'El trámite no existe' }); return; }
  // Habeas Data (HU #13426): la compañía no recibe el nombre de quien de FLIT hizo cada cambio.
  const filas = await historial(req.params.id);
  res.json(esProyeccionCliente(alcance) ? filas.map((f) => ({ ...f, usuarioNombre: null })) : filas);
});

// GET /:id/detalle — la modal del trámite (ADR-0046): resumen, vehículo, propietarios, gestora y costos.
// Mismo permiso y alcance que el listado. Un id que no es uuid, inexistente o fuera de alcance → el
// mismo 404 (sin enumeración; el ADR descarta el 400 porque no hay cuerpo). Proyecta datos del titular:
// rastro `read` en `pii_access_log` con NOMBRES de campos y sin valores (§16). El uuid no cabe en la
// columna integer `resource_id`: va en el motivo, como en `flito-soat.pii.ts`.
const idTramiteSchema = z.string().guid();
router.get('/:id/detalle', exigirFuncion('tramites.cola.ver'), async (req: Request, res: Response) => {
  const id = idTramiteSchema.safeParse(req.params.id);
  const detalle = id.success ? await detalleTramite(id.data, await alcanceDe(req)) : null;
  if (!detalle) { res.status(404).json({ error: 'El trámite no existe' }); return; }
  await logPiiAccess(req, {
    resourceTipo: 'flito_tramite', resourceId: null, accion: 'read',
    camposAccedidos: [...CAMPOS_PII_DETALLE_TRAMITE], motivo: `Lectura de detalle de trámite — tramite=${detalle.id}`,
  });
  res.set('Cache-Control', 'no-store');
  res.json(detalle);
});

/**
 * GET /:id/soportes — los documentos del trámite: SOAT, impuesto, derecho de tránsito y logística.
 *
 * Quien despacha desde esta pantalla es quien tiene que comprobar que el papel existe antes de
 * entregar, y hasta ahora la única forma de verlo era irse al reporte de costos —que solo alcanza
 * el rol financiera— o a la tabla de derechos. Es la misma lista que sirve finanzas; lo único
 * propio de aquí es el rol que entra.
 */
router.get('/:id/soportes', exigirFuncion('tramites.tramite.ver_soportes'), async (req: Request, res: Response) => {
  if (!await tramiteEnAlcance(req.params.id, await alcanceDe(req))) { res.status(404).json({ error: 'El trámite no existe' }); return; }
  // Épica #14783: sin enlace (Gestión de trámites) la lista trae los impuestos compartidos con `heredadoDe` (D5) y el
  // bloque `cambio` de cada soporte; un enlace ve lo de siempre.
  const sinEnlace = req.frontera?.enlace === 'ninguno';
  const soportes = await soportesDeTramite(req.params.id, { conHermanos: sinEnlace });
  if (!soportes) { res.status(404).json({ error: 'El trámite no existe' }); return; }
  // Sin caché: un soporte cargado hace un minuto tiene que salir sin recargar la pantalla.
  res.set('Cache-Control', 'no-store');
  res.json(sinEnlace ? await conCambioSoportes(soportes) : soportes);
});

/**
 * GET /:id/factura-venta — la factura de venta de FLIT del trámite, con o sin impuesto (Épica #14713).
 *
 * Misma función y misma frontera que `GET /:id/soportes`: es uno más de los documentos del trámite.
 * La referencia se lee en cada petición (RN-21) y la descarga es la de la ruta del impuesto
 * (`descargarFacturaVenta`), con el mismo nombre `PLACA.<ext>` y las mismas cabeceras.
 *
 * Desenlaces: sin referencia → 404; FLIT ya no la sirve → 404 con otro texto (la pantalla los
 * distingue); fallo de descarga → 502. Nunca el error crudo ni la URL firmada.
 *
 * La factura lleva los datos del comprador: la lectura deja fila en `pii_access_log` (AGENTS.md
 * regla 16). Es un documento: el registro falla ABIERTO (`logPiiAccess`), con el fallo en el log.
 */
router.get('/:id/factura-venta', exigirFuncion('tramites.tramite.ver_soportes'), async (req: Request, res: Response) => {
  const id = idTramiteSchema.safeParse(req.params.id);
  // Un id que no es uuid no es de nadie: el mismo 404 que el inexistente (como `/:id/detalle`, ADR-0046).
  if (!id.success) { res.status(404).json({ error: 'El trámite no existe' }); return; }
  if (!await tramiteEnAlcance(id.data, await alcanceDe(req))) { res.status(404).json({ error: 'El trámite no existe' }); return; }
  const factura = await facturaVentaDeTramite(id.data);
  if (!factura.encontrada) { res.status(404).json({ error: 'El trámite no tiene factura de venta' }); return; }
  const d = factura.descarga;
  if (!d.ok) {
    if (d.motivo === 'no_disponible') res.status(404).json({ error: 'La factura ya no está disponible en FLIT' });
    else res.status(502).json({ error: 'No se pudo descargar la factura de venta desde FLIT' });
    return;
  }
  await logPiiAccess(req, {
    resourceTipo: 'flito_tramite', resourceId: null, accion: 'read',
    camposAccedidos: ['factura_venta'], motivo: `Factura de venta del trámite — tramite=${id.data}`,
  });
  res.set('Cache-Control', 'no-store');
  res.setHeader('Content-Type', d.contentType);
  res.setHeader('Content-Length', String(d.bytes.length));
  res.setHeader('Content-Disposition', `inline; filename="${nombrePorPlaca(factura.placa)}.${d.extension}"`);
  res.send(d.bytes);
});

/**
 * POST /soportes/zip — el ZIP MIXTO de los trámites marcados (HU #11910, AC4).
 *
 * Los cuatro tipos a la vez y en un solo archivo: la factura de venta de FLIT, la liquidación y el
 * pago del organismo (Bug #14532: dos tipos, sin caída cruzada) y el comprobante del SOAT. Desde la
 * HU #12817 los documentos de cada trámite salen JUNTOS en un solo `PLACA.pdf` (factura → liquidación → pago → comprobante), así que el `-2` ya no separa
 * documentos del mismo trámite: separa trámites distintos con la misma placa.
 *
 * ── La función es `tramites.soportes.descargar` (solo `admin` de partida), **no una de lectura** ─
 *
 * Las funciones de lectura de este router (`tramites.cola.ver`, `.ver_soportes`…) las tiene
 * `auditor`, y el AC7 dice que auditoría **no descarga**. Concederle esta en el panel le abriría una
 * descarga masiva de documentos con datos del titular; por eso el reparto de partida se la da solo a
 * `admin`, y `permisos.auditor-observa.test.ts` fija que ninguna función no-GET sea del auditor.
 *
 * ── Por qué esta ruta existe aparte y no es la de SOAT parametrizada ────────────────────────────
 *
 * Los ids son de OTRO espacio (`flito_tramites.id`, no `flito_soat.id`), el predicado de frontera es
 * otro (aquí no hay ninguno: quien despacha ve el parque entero, y lo que acota es el rol) y el
 * catálogo de tipos es otro. Un endpoint único obligaría a una guarda con la unión de las tres
 * funciones y a mover la comprobación al cuerpo del handler, que es donde se olvida.
 */
const zipSoportesSchema = z.object({
  // Sin `.max()`: el tope se comprueba con `comprobarTopeRegistrosZip`, que responde con
  // `codigo` propio. Un `.max()` aquí daría un 400 de Zod indistinguible de un cuerpo roto.
  ids: z.array(z.string().guid()).min(1),
  tipos: z.array(z.enum([
    TipoSoporteZip.FACTURA_VENTA, TipoSoporteZip.LIQUIDACION_IMPUESTO, TipoSoporteZip.PAGO_IMPUESTO,
    TipoSoporteZip.FACTURA_SOAT,
  ])).min(1).max(4),
}).strict();

router.post('/soportes/zip', exigirFuncion('tramites.soportes.descargar'), zipSoportesLimiter, async (req: Request, res: Response) => {
  const parsed = zipSoportesSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Datos inválidos', details: parsed.error.flatten() });
    return;
  }

  try {
    comprobarTopeRegistrosZip(parsed.data.ids);
    const alcance = await alcanceDe(req);
    const registros = await registrosZipTramites(parsed.data.ids, alcance);
    const entradas = await resolverEntradasZip(registros, parsed.data.tipos);
    // HU #12817: un PDF por trámite, consolidado en disco ANTES del primer byte (409 si nada es
    // legible, 422 si los bytes reales se pasan). `filas` del rastro = PDFs que salen.
    const zc = await consolidarPorRegistro(entradas);
    try {
      // Antes del primer byte. Este router no tenía módulo de PII propio; ver la nota de
      // `registrarAccesoZipTramites` sobre por qué no se le hace pasar por los de las otras dos colas.
      await registrarAccesoZipTramites(req, zc.entradas.length);
      await audit(req, {
        action: 'export', resource: 'flito_tramite',
        detail: `Descarga zip de soportes (${parsed.data.tipos.join(', ')}): ${zc.incluidos} documento(s)`
          + ` en ${zc.entradas.length} PDF, ${zc.omitidos} omitido(s)`,
      });
      // ADR-0046: con UN trámite, `[ID del trámite]-DOCS.zip`; con varios, el nombre de siempre.
      await emitirZipConsolidado(res, zc, await nombreZipDeTramite(parsed.data.ids, alcance));
    } finally {
      await zc.limpiar();
    }
  } catch (e) {
    // Con la respuesta ya empezada no se puede responder: se relanza al manejador global.
    if (res.headersSent) throw e;
    // UN solo `instanceof` para los tres desenlaces del ZIP: con uno por clase, añadir un código
    // nuevo y olvidarse en una de las tres rutas lo devuelve a la rama genérica —sin `codigo`— y
    // la pantalla enseña «avisa a soporte». Ya pasó con el tope de registros.
    if (e instanceof ZipError) {
      res.status(e.status).json({ error: e.message, codigo: e.codigo });
      return;
    }
    throw e;
  }
});

// POST /crear-empresa — crea la empresa (cliente) de un trámite con empresa inexistente y re-vincula
// por NIT los trámites pendientes. Solo Operaciones.
const crearEmpresaSchema = z.object({
  nombre: z.string().trim().min(1), nit: z.string().trim().min(1),
  soatAutogestionable: z.boolean().optional(), impuestosAutogestionable: z.boolean().optional(),
  logisticaAutogestionable: z.boolean().optional(),
});
// HU #13426: crear una compañía es catálogo → cerrado a todo enlace.
router.post('/crear-empresa', soloSinEnlace(), exigirFuncion('tramites.empresa.crear'), async (req: Request, res: Response) => {
  const parsed = crearEmpresaSchema.safeParse(req.body);
  if (!parsed.success) { bad(res); return; }
  const d = parsed.data;
  const r = await crearEmpresaDesdeTramite(d.nombre, d.nit, {
    // HU #13937: lo no enviado nace autogestionable (sin servicios FLITO), igual que el DEFAULT de la BD.
    soat: d.soatAutogestionable ?? true, impuestos: d.impuestosAutogestionable ?? true, logistica: d.logisticaAutogestionable ?? true,
  }, await ctxDe(req));
  await audit(req, { action: 'create', resource: 'flito_tramite', detail: `Empresa ${parsed.data.nit} ${r.yaExistia ? 'reutilizada' : 'creada'}; ${r.revinculados} trámites re-vinculados` });
  res.json(r);
});

// POST /demo — crea un trámite DEMO aprobado (vehículo + trámite + comprador) para probar Logística
// sin depender del sync de FLIT. Solo Operaciones.
const demoSchema = z.object({
  placa: z.string().trim().min(4), vin: z.string().trim().min(11),
  propietarioNombre: z.string().trim().min(2), propietarioDocumento: z.string().trim().optional(),
  marca: z.string().trim().optional(), linea: z.string().trim().optional(), modelo: z.number().int().optional(),
  companiaId: z.number().int().positive(), organismoCodigo: z.string().trim().min(3),
  transitoNombre: z.string().trim().optional(), idFlit: z.string().trim().optional(),
  flitEstado: z.string().trim().optional(),
});
router.post('/demo', soloSinEnlace(), exigirFuncion('tramites.demo.sembrar'), async (req: Request, res: Response) => {
  const parsed = demoSchema.safeParse(req.body);
  if (!parsed.success) { bad(res); return; }
  try {
    const r = await crearTramiteDemo(parsed.data, await ctxDe(req));
    await audit(req, { action: 'create', resource: 'flito_tramite', detail: `Trámite DEMO ${r.idFlit} (placa ${r.placa}) creado` });
    res.status(201).json(r);
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});

// POST /solicitar-soat — envío al gestor SOAT del lote, fijando proveedor. Solo Operaciones.
router.post('/solicitar-soat', exigirFuncion('tramites.solicitud.pedir_soat'), async (req: Request, res: Response) => {
  const parsed = soatSchema.safeParse(req.body);
  if (!parsed.success) { bad(res); return; }
  const ctx = await ctxDe(req);
  await exigirTramitesPropios(parsed.data.tramiteIds, ctx.alcance); // HU #13426 (AC3)
  try {
    const r = await solicitarSoat(parsed.data.tramiteIds, parsed.data.proveedorSoatId, ctx);
    await audit(req, { action: 'update', resource: 'flito_tramite', detail: `Solicitud SOAT: ${r.enviados} enviados, ${r.yaEnviados} ya enviados, ${r.autogestionados} autogestionados, ${r.sinRegistro} sin registro` });
    res.json(r);
  } catch (err) {
    // RN-PROV-5: proveedor inactivo, eliminado o sin servicio SOAT → 409, como `/flito/soat/enviar`.
    if (err instanceof ProveedorSoatNoUsableError) { res.status(409).json({ error: err.message }); return; }
    throw err;
  }
});

// POST /solicitar-impuestos — envío al gestor de impuestos (solo los que tienen factura de venta).
router.post('/solicitar-impuestos', exigirFuncion('tramites.solicitud.pedir_impuestos'), async (req: Request, res: Response) => {
  const parsed = loteSchema.safeParse(req.body);
  if (!parsed.success) { bad(res); return; }
  const ctx = await ctxDe(req);
  await exigirTramitesPropios(parsed.data.tramiteIds, ctx.alcance);
  const r = await solicitarImpuestos(parsed.data.tramiteIds, ctx);
  await audit(req, { action: 'update', resource: 'flito_tramite', detail: `Solicitud impuestos: ${r.enviados} enviados, ${r.yaEnviados} ya enviados, ${r.noEnviables} no enviables` });
  res.json(r);
});

// POST /solicitar-ambos — SOAT y luego impuestos, secuencial.
router.post('/solicitar-ambos', exigirFuncion('tramites.solicitud.pedir_ambos'), async (req: Request, res: Response) => {
  const parsed = soatSchema.safeParse(req.body);
  if (!parsed.success) { bad(res); return; }
  const ctx = await ctxDe(req);
  await exigirTramitesPropios(parsed.data.tramiteIds, ctx.alcance);
  try {
    const r = await solicitarAmbos(parsed.data.tramiteIds, parsed.data.proveedorSoatId, ctx);
    await audit(req, { action: 'update', resource: 'flito_tramite', detail: `Solicitud SOAT+impuestos sobre ${parsed.data.tramiteIds.length} trámites` });
    res.json(r);
  } catch (err) {
    // RN-PROV-5: el SOAT va primero; si su proveedor no sirve, no se llega a pedir impuestos.
    if (err instanceof ProveedorSoatNoUsableError) { res.status(409).json({ error: err.message }); return; }
    throw err;
  }
});

// Épica #14782 (ADR-0057): el «Entregar» de FLITO se retiró. FLITO arma el lote y FLIT 2 lo aplica
// (`/api/flito/lotes`).

// ─────────────────── Desbloqueo excepcional de autogestión ──────────────────
//
// Solo Operaciones: decidir qué gestiona FLITO no es una decisión financiera ni del gestor.

const excepcionSchema = z.object({
  concepto: z.enum(['soat', 'impuesto', 'logistica']),
  motivo: z.string().min(MOTIVO_MINIMO, `El motivo es obligatorio (mínimo ${MOTIVO_MINIMO} caracteres)`),
});

router.post('/:id/desbloquear-autogestion', exigirFuncion('tramites.autogestion.desbloquear'), async (req: Request, res: Response) => {
  const parsed = excepcionSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Datos inválidos' }); return; }
  try {
    const ctx = await ctxDe(req);
    await exigirTramitesPropios([req.params.id], ctx.alcance); // HU #13426 (AC3)
    const e = await desbloquear(req.params.id, parsed.data.concepto, parsed.data.motivo, ctx);
    await audit(req, {
      action: 'update', resource: 'flito_tramite', resourceId: req.params.id,
      detail: `Desbloqueo excepcional de ${parsed.data.concepto}: ${parsed.data.motivo.trim()}`,
    });
    res.status(201).json(e);
  } catch (err) {
    // HU #13947: cliente inactivo → 409 con el mensaje del AC.
    if (err instanceof ExcepcionError || err instanceof ClienteNoOperableError) {
      res.status(err.status).json({ error: err.message }); return;
    }
    throw err;
  }
});

router.post('/:id/revocar-autogestion', exigirFuncion('tramites.autogestion.revocar'), async (req: Request, res: Response) => {
  const parsed = excepcionSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Datos inválidos' }); return; }
  try {
    const ctx = await ctxDe(req);
    await exigirTramitesPropios([req.params.id], ctx.alcance);
    await revocar(req.params.id, parsed.data.concepto, parsed.data.motivo, ctx);
    await audit(req, {
      action: 'update', resource: 'flito_tramite', resourceId: req.params.id,
      detail: `Revocado el desbloqueo de ${parsed.data.concepto}: ${parsed.data.motivo.trim()}`,
    });
    res.status(204).end();
  } catch (err) {
    // ADR-0065 (R22): con viajes adicionales el 409 lleva `codigo`; los demás errores siguen sin él.
    if (err instanceof ExcepcionError) { res.status(err.status).json({ error: err.message, ...(err.codigo ? { codigo: err.codigo } : {}) }); return; }
    throw err;
  }
});

// Bug #15126 — Carga MANUAL de contingencia de SOAT / impuesto pagado desde el trámite (Asignado, Entregado o Aprobado).
// Contrato: packages/shared-types/src/flito-registro-manual.ts. Función `tramites.soportes.registrar_manual` (acción
// `accion.tramites.registrar_soportes_manual`, solo `admin`). Lógica y orden de decisión: `flito-tramites.registro-manual.ts`
// (excepción documentada a RN-03). Multipart, campo `archivo`; respuesta sin columnas personales (no corresponde `logPiiAccess`).
const idManualSchema = z.string().uuid();
const claveManualSchema = z.string().min(1).max(128);

/** Manejador común: valida el id y el archivo, ejecuta el registro, audita SIN PII y traduce los errores por `codigo`. */
function registroManual(concepto: 'soat' | 'impuesto') {
  return async (req: Request, res: Response): Promise<void> => {
    const id = idManualSchema.safeParse(req.params.id);
    if (!id.success) { res.status(404).json({ error: 'El trámite no existe', codigo: 'no_encontrado' }); return; }
    const f = req.file;
    if (!f) { res.status(400).json({ error: 'No se adjuntó ningún archivo', codigo: 'archivo_invalido' }); return; }
    // Solo el SOAT admite PDF cifrado (clave escrita o el nombre del archivo): es PII, no se audita ni se repite en errores.
    const bruta: unknown = concepto === 'soat' ? req.body?.contrasena : undefined;
    const clave = bruta === undefined || bruta === '' ? undefined : claveManualSchema.safeParse(bruta);
    const porNombre = concepto === 'soat' && req.body?.usarNombreComoClave === 'true';
    if (clave && !clave.success) { res.status(400).json({ error: 'Contraseña inválida', codigo: 'archivo_invalido' }); return; }
    try {
      const archivo = {
        originalname: f.originalname, mimetype: f.mimetype, buffer: f.buffer, size: f.size,
        ...(clave?.success ? { contrasena: clave.data } : {}), ...(porNombre ? { usarNombreComoClave: true } : {}),
      };
      const ctx = await ctxDe(req);
      const r = concepto === 'soat' ? await registrarSoatManual(id.data, archivo, ctx) : await registrarImpuestoManual(id.data, archivo, ctx);
      await audit(req, {
        action: 'upload', resource: concepto === 'soat' ? 'flito_soat' : 'flito_impuesto', resourceId: r.registroId,
        detail: `Registro manual de contingencia de ${concepto === 'soat' ? 'SOAT' : 'impuesto'} (trámite ${r.tramiteId}). Soporte ${r.soporteId}.`,
      });
      res.json(r);
    } catch (e) {
      if (!responderErrorRegistroManual(res, e)) throw e;
    }
  };
}
router.post('/:id/soat-manual', exigirFuncion('tramites.soportes.registrar_manual'), registroManualTramiteLimiter, recibirArchivoManual, soatPdfContrasenaLimiter, soatPdfNombreClaveLimiter, registroManual('soat'));
router.post('/:id/impuesto-manual', exigirFuncion('tramites.soportes.registrar_manual'), registroManualTramiteLimiter, recibirArchivoManual, registroManual('impuesto'));

export default router;
