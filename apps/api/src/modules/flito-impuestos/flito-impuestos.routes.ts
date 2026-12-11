// FLITO Impuestos (HTTP). Porta packages/server/src/impuestos/impuestos.controlador.ts. Montado en
// /api/flito/impuestos; coexiste con /api/tramites del grande.
//
// Fase 4 P1: factura de venta (precondición del envío). Cola/envío (P2) y recibos (P3) llegan después.
// Bug #14815: `POST /:id/reversar` responde 409 `periodo_cerrado` `{ bolsaId, bolsaNombre, periodo }` si lo cobrado
// de la bolsa por ese impuesto cayó en un periodo cerrado (nada se escribe).

import { Router, type Request, type Response } from 'express';
import multer from 'multer';
import { multerUtf8 } from '../../shared/archivos/multer-utf8.js';
import { z } from 'zod';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion, tieneFuncion } from '../../shared/middleware/exigir-funcion.js';
import { audit } from '../../shared/middleware/audit.js';
import { historialDe } from '../../shared/historial/estado-historial.js';
import { sendExcel } from '../../shared/utils/excel.js';
import {
  CAMPOS_COLA_EXPORT_PAGO_IMPUESTOS, columnasColaExport, ExportColaDemasiadoGrandeError, exportColaLimiter,
  RESULTADO_EXPORT_AMPLIADO,
} from '../../shared/export/cola-flito-excel.js';
import {
  CAMPOS_PII_CERTIFICADO, CAMPOS_PII_IMPUESTO, CAMPOS_PII_IMPUESTO_EXPORT, CAMPOS_PII_IMPUESTO_SIN_PROPIETARIO,
  registrarAccesoImpuesto,
} from './flito-impuestos.pii.js';
import {
  CAMPOS_PII_ZIP_SOPORTES, comprobarTopeRegistrosZip, nombrePorPlaca,
  resolverEntradasZip, tipoPorBytes, ZipError, zipSoportesLimiter,
} from '../../shared/soportes/soportes-zip.js';
import {
  CARPETAS_ZIP_IMPUESTOS, consolidarPorRegistro, emitirZipConsolidado,
} from '../../shared/soportes/soportes-zip-consolidar.js';
import {
  construirFilasExportImpuestos, nombreArchivoExportImpuestos,
} from './flito-impuestos.export.service.js';
import { resolverPermisos } from '../../shared/permisos-efectivos.js';
import { alcanceDeUsuario, soloSinEnlace } from '../../shared/middleware/frontera-enlace.js';
import { esProyeccionCliente } from '../../shared/alcance-filas.js';
import {
  CARGA_MASIVA_ARCHIVOS_POR_PETICION, CARGA_MASIVA_MAX_BYTES_ARCHIVO, CodigoErrorReciboCaja, EstadoImpuesto, FASES_RECIBO,
  FaseRecibo, ResultadoCertificacion, TipoSoporteZip, CABECERA_DIRECCIONES_SIN_CONFIRMAR, SEMAFOROS_IMPUESTO,
  MOTIVO_CAMBIO_SOPORTE_MAX,
} from '@operaciones/shared-types';
import { ImpuestoError, type ArchivoSubido, type ImpuestoCtx } from './flito-factura-venta.service.js';
import { certificacionVigenteConAcceso, certificarImpuesto, certificarLote } from './certificacion.service.js';
import { construirCertificadoPdf } from './certificado-pdf.js';
import {
  asumirEnOperaciones, colaImpuestos, devolverAlGestor, facetasColaImpuestos, detalleImpuesto, enviarAlGestor,
  facturaVentaFlitConAcceso, reactivar, rechazar, registrosZipImpuestos, reversar, type ImpuestoColaItem,
} from './flito-impuestos.service.js';
import { drFlitGestionLimiter } from '../../shared/middleware/rateLimiter.js';
import { FiltroConcesionInvalidoError, parseFiltroConcesion } from '../flito-jerarquia/flito-jerarquia.concesion-sql.js';
import { busquedaGestionSchema, PAGINA_GESTION } from '../../shared/dr-flit-gestion.js';
import { exigirConsultaGestionDrFlit } from '../flito-dr-flit/dr-flit.funciones.js';
import type { ResultadoGestion, TarjetaImpuestoGestion } from '@operaciones/shared-types';
import { soportesDeImpuesto } from '../../shared/soportes/soportes-consulta.js';
import { cargarReciboCaja, cargarRecibos, normalizarRutas, ReciboCajaError } from './flito-recibos.service.js';
import { OcrNoDisponibleError } from '../flito-ocr/flito-ocr.service.js';
import { getFlitAdapter } from '../flito-sync/flit.adapter.js';
import { descargarFacturaVentaFlit2, FacturaNoDisponibleError } from './flito-impuestos.extraccion.js';
import analisisRouter from './flito-impuestos.analisis.routes.js';
import direccionRouter from './flito-impuestos.direccion.routes.js';
import documentoFacturaRouter from './flito-impuestos.documento-factura.routes.js';
import certificadosRouter from './flito-impuestos.certificados.routes.js';
import certificacionDirectaRouter from './flito-impuestos.certificacion-directa.routes.js';
import reciboFaseRouter from './flito-impuestos.recibo-fase.routes.js';
import reciboReemplazoRouter from './flito-impuestos.recibo-reemplazo.routes.js';
import soportePdfRouter from './flito-impuestos.soporte-pdf.routes.js';
import { contarDireccionesSinConfirmar } from './flito-impuestos.export-pago.js';
import { cuerpoPeriodoCerrado, PeriodoCerradoError } from '../flito-bolsas/flito-bolsas.descuento-pago.js';
import { conCambioSoportes } from '../flito-soportes-cambio/flito-soportes-cambio.service.js';
import { CambioSoporteError } from '../flito-soportes-cambio/flito-soportes-cambio.adaptadores.js';
import { textoConMotivo } from '../../shared/soportes/soporte-retiro.js';

const router = Router();
router.use(authMiddleware);
router.use(analisisRouter(contextoImpuesto)); // HU #12825: hereda authMiddleware
router.use(direccionRouter(contextoImpuesto)); // HU #12833: PATCH /:id/direccion
router.use(documentoFacturaRouter(contextoImpuesto)); // HU #14664: corregir/reintentar número, fecha y avalúo
router.use(certificadosRouter(contextoImpuesto)); // HU #13205: POST /certificados/zip
router.use(certificacionDirectaRouter(contextoImpuesto));
router.use(reciboFaseRouter(contextoImpuesto)); // HU #13208: POST /:id/recibos (carga por fase)
router.use(reciboReemplazoRouter(contextoImpuesto)); // HU #13269: POST /:id/recibos/reemplazar-pago
router.use(soportePdfRouter(contextoImpuesto)); // Bug #14532: POST /:id/soportes/pdf (un PDF por tipo)

const ESTADOS = ['pendiente', 'solicitado', 'con_novedad', 'pagado'] as const;

const MIMES = ['application/pdf', 'image/jpeg', 'image/png', 'application/zip', 'application/x-zip-compressed'];
const upload = multerUtf8({
  storage: multer.memoryStorage(),
  limits: { fileSize: CARGA_MASIVA_MAX_BYTES_ARCHIVO, files: CARGA_MASIVA_ARCHIVOS_POR_PETICION },
  fileFilter: (_req, file, cb) => {
    const ok = MIMES.includes(file.mimetype) || file.originalname.toLowerCase().endsWith('.zip');
    if (ok) cb(null, true); else cb(new Error(`Tipo de archivo no permitido: ${file.mimetype}`));
  },
});

const aArchivo = (f: Express.Multer.File): ArchivoSubido => ({ originalname: f.originalname, mimetype: f.mimetype, buffer: f.buffer, size: f.size });

// ── Recibo de caja (HU #12591): un archivo, PDF o imagen, sin ZIP ────────────────────────────────
// Multer propio y no `upload`: el compartido acepta ZIP (la masiva lo expande) y aquí un ZIP es 400.
const MIMES_RECIBO_CAJA: readonly string[] = ['application/pdf', 'image/jpeg', 'image/png'];
const uploadReciboCaja = multerUtf8({
  storage: multer.memoryStorage(),
  limits: { fileSize: CARGA_MASIVA_MAX_BYTES_ARCHIVO, files: 1 },
  // Sin este filtro, el content-type que declara el cliente viaja hasta `flito_soportes` y quien
  // luego descargue el archivo lo recibiría con ese tipo (XSS almacenado con un .html).
  fileFilter: (_req, file, cb) => {
    if (MIMES_RECIBO_CAJA.includes(file.mimetype)) cb(null, true);
    else cb(new Error('Tipo de archivo no permitido: solo PDF, JPEG o PNG'));
  },
});
/** Motivos de multer traducidos, sin eco del nombre ni del MIME que mandó el cliente. */
const MOTIVO_MULTER_RECIBO_CAJA: Record<string, string> = {
  LIMIT_FILE_SIZE: 'El archivo supera el tamaño máximo permitido',
  LIMIT_FILE_COUNT: 'Solo se admite un archivo',
  LIMIT_UNEXPECTED_FILE: 'Solo se admite un archivo, en el campo "archivo"',
};
/**
 * Envuelve a multer para que sus rechazos —más de un archivo, tipo no permitido, tamaño— salgan como
 * 400 con `codigo`, y no como el 500 genérico del error handler (que no traduce `MulterError`).
 */
function recibirReciboCaja(req: Request, res: Response, next: (e?: unknown) => void): void {
  uploadReciboCaja.single('archivo')(req, res, (err: unknown) => {
    if (err) {
      const motivo = err instanceof multer.MulterError ? MOTIVO_MULTER_RECIBO_CAJA[err.code] : err instanceof Error ? err.message : undefined;
      res.status(400).json({ error: motivo ?? 'Archivo inválido', codigo: CodigoErrorReciboCaja.ARCHIVO_INVALIDO });
      return;
    }
    next();
  });
}

/**
 * Contexto del actor en Impuestos. HU #13426 (AC8/AC9): el alcance sale del ENLACE del usuario
 * (`alcanceDeUsuario`, leído de BD en cada petición — un cambio de ámbito surte efecto sin re-emitir
 * el token), nunca del nombre del rol. Con enlace `organismos_transito` la lista son sus secretarías
 * (`flito_gestor_organismos`, HU #12053); vacía significa **no ve nada**. Sin enlace no se consulta.
 */
export async function contextoImpuesto(user: { sub: number; username: string; role: string }): Promise<ImpuestoCtx> {
  const p = await resolverPermisos(user.sub);
  const alcance = await alcanceDeUsuario(user.sub, p.ok ? p.tipoEnlace : null);
  const organismos = alcance.enlace === 'organismos_transito' ? alcance.organismos : [];
  return { userId: user.sub, username: user.username, role: user.role, organismos, alcance };
}

function handleError(res: Response, e: unknown): void {
  if (e instanceof ImpuestoError) { res.status(e.status).json({ error: e.message }); return; }
  if (e instanceof OcrNoDisponibleError) { res.status(e.status).json({ error: e.message }); return; }
  throw e;
}

/**
 * GET /:id/factura-venta — ver/descargar la factura de venta (viene de FLIT, S3).
 *
 * La API sirve el fichero en vez de redirigir a la URL prefirmada, y esa es la diferencia entre un
 * PDF y un archivo sin extensión. S3 entrega el objeto como `binary/octet-stream` y con el id de
 * S3 por nombre: el navegador guardaba «a3f9c1…» sin extensión, que no abre con doble clic y hay
 * que renombrar a mano. Al pasar por aquí ponemos las dos cosas que faltaban —`application/pdf` y
 * un nombre con `.pdf`— y el archivo se descarga como lo que es.
 *
 * El tipo se decide por los bytes, no por lo que diga el origen: si el fichero empieza por `%PDF`
 * es un PDF aunque venga rotulado como octet-stream, y si resulta ser una imagen se sirve como
 * imagen en vez de mentir con un `.pdf` que ningún visor podría abrir.
 *
 * **El NOMBRE es `PLACA.<ext>`** (HU #12817, AC7; antes `PLACA-ORGANISMO`, HU #11910), no `factura-venta-<idFlit>.pdf`.
 * El AC5 pide ese nombre «también en la descarga individual», y el motivo es de conciliación: quien
 * baja un ZIP y luego una factura suelta acaba con dos convenciones en la misma carpeta y no puede
 * emparejarlas. El id de FLIT sale del nombre —no es lo que la operación usa para cuadrar— y con él
 * se va el único texto libre del origen que llegaba a una cabecera HTTP; lo que entra ahora está
 * normalizado a `[A-Z0-9-]` por `nombrePorPlaca`. La individual NO consolida: conserva su extensión.
 *
 * Operaciones o gestor de impuestos (respeta la frontera del gestor). Integración FLIT.
 */
router.get('/:id/factura-venta', exigirFuncion('impuestos.factura.ver'), async (req: Request, res: Response) => {
  const ctx = await contextoImpuesto(req.user!);
  const factura = await facturaVentaFlitConAcceso(req.params.id, ctx);
  if (!factura) { res.status(404).json({ error: 'El trámite no tiene factura de venta en FLIT' }); return; }
  const cuerpo = factura.fuente === 'flit2'
    ? await facturaFlit2(req.params.id, factura.idFlit2, factura.facturaId, res)
    : await facturaFlit1(factura.facturaId, res);
  if (!cuerpo) return;

  const { contentType, extension } = tipoPorBytes(cuerpo);
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Length', String(cuerpo.length));
  // `inline` para que el visor de la aplicación lo pinte; el nombre es el que usa el navegador al
  // guardarlo, así que lleva extensión pase lo que pase.
  const base = nombrePorPlaca(factura.placa);
  res.setHeader('Content-Disposition', `inline; filename="${base}.${extension}"`);
  res.send(cuerpo);
});

/** FLIT 1: sin cambios (Bug #13230). `null` = la respuesta de error ya se envió. */
async function facturaFlit1(facturaId: string, res: Response): Promise<Buffer | null> {
  const url = await getFlitAdapter().obtenerUrlFactura(facturaId);
  if (!url) { res.status(404).json({ error: 'La factura de venta no está disponible en FLIT' }); return null; }
  const upstream = await fetch(url).catch(() => null);
  if (!upstream || !upstream.ok) { res.status(502).json({ error: 'No se pudo descargar la factura de venta desde FLIT' }); return null; }
  return Buffer.from(await upstream.arrayBuffer());
}

/**
 * Bug #13230. FLIT 2 por la MISMA vía que la extracción (allowlist de hosts, sin `Authorization`,
 * `redirect: 'error'`, tope y un reintento). Sin URL (404 del puerto, sin `idFlit2`) → 404; cualquier
 * otro desenlace (host no permitido, descarga, tope, pase) → 502. Nunca el error crudo ni la URL.
 */
async function facturaFlit2(
  impuestoId: string, idFlit2: string | null, facturaId: string, res: Response,
): Promise<Buffer | null> {
  try {
    return (await descargarFacturaVentaFlit2(impuestoId, idFlit2, facturaId)).bytes;
  } catch (e) {
    if (e instanceof FacturaNoDisponibleError && e.motivo === 'url_nula') {
      res.status(404).json({ error: 'La factura de venta no está disponible en FLIT' });
    } else {
      res.status(502).json({ error: 'No se pudo descargar la factura de venta desde FLIT' });
    }
    return null;
  }
}

/**
 * POST /soportes/zip — factura de venta y/o recibo de impuesto de los marcados, en UN ZIP (AC3).
 *
 * ── Formato (Bug #14532): una carpeta por tipo ───────────────────────────────────────────────────
 *
 * `facturas de venta/`, `liquidaciones/` y `liquidaciones pagadas/`, y dentro un PDF por placa con
 * las piezas de ESE tipo (`liquidaciones pagadas/ABC123.pdf`; cifrado aparte como `ABC123-2.pdf`,
 * desempate por carpeta). Solo existen las carpetas de los tipos marcados que aportaron algo:
 * nunca una vacía. Trámites sigue con un PDF por registro en la raíz.
 *
 * ── Sustituye a `POST /facturas-venta/zip`, que se RETIRA ────────────────────────────────────────
 *
 * Aquella ruta se queda sin llamadores con esta HU y no se conserva «por si acaso»: exportaba
 * facturas con datos personales sin cuota, sin rastro en `pii_access_log` y con un `catch {}` mudo
 * que hacía desaparecer documentos sin dejar constancia. Dejarla viva sería mantener abierta la
 * puerta que esta HU cierra. Un cliente que la llame recibe 404.
 *
 * ── `tipos` es del usuario, y `.strict()` importa ────────────────────────────────────────────────
 *
 * El AC3 dice «factura de venta / comprobante de pago / ambos → UN ZIP», así que el vocabulario es
 * de dos valores y el cuerpo los lleva. `.strict()` porque un campo mal escrito —`tipo` en
 * singular— se ignoraría en silencio y el usuario recibiría un archivo con otra cosa dentro
 * creyendo que pidió lo que marcó.
 *
 * **Ni `liquidacion_impuesto` ni `pago_impuesto` son literales de la columna `tipo`** (Bug #14532):
 * el primero resuelve SOLO a `recibo_impuesto_sin_marca_agua` (la liquidación, sin marca) y el
 * segundo SOLO a `recibo_impuesto` (el pago con sello PAGADO), sin caída cruzada; ver
 * `soportes-zip.ts`. El documento individual de un tipo sale por `POST /:id/soportes/pdf`
 * (`flito-impuestos.soporte-pdf.routes.ts`).
 *
 * ── La función: `impuestos.soportes.descargar` (admin + gestor de partida), no la de ver ─────────
 *
 * `impuestos.tramite.ver_soportes` la tiene `auditor`, y el AC7 dice que auditoría no descarga. 403.
 */
const zipSoportesSchema = z.object({
  // Sin `.max()`: el tope se comprueba con `comprobarTopeRegistrosZip`, que responde con
  // `codigo` propio. Un `.max()` aquí daría un 400 de Zod indistinguible de un cuerpo roto.
  ids: z.array(z.string().guid()).min(1),
  tipos: z.array(z.enum([
    TipoSoporteZip.FACTURA_VENTA, TipoSoporteZip.LIQUIDACION_IMPUESTO, TipoSoporteZip.PAGO_IMPUESTO,
  ])).min(1).max(3),
}).strict();

router.post('/soportes/zip', exigirFuncion('impuestos.soportes.descargar'), zipSoportesLimiter, async (req: Request, res: Response) => {
  const parsed = zipSoportesSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Datos inválidos', details: parsed.error.flatten() });
    return;
  }
  const ctx = await contextoImpuesto(req.user!);

  try {
    comprobarTopeRegistrosZip(parsed.data.ids);
    const registros = await registrosZipImpuestos(parsed.data.ids, ctx);
    const entradas = await resolverEntradasZip(registros, parsed.data.tipos);
    // HU #12817 + Bug #14532: un PDF por (impuesto, tipo) en la carpeta de su tipo, consolidado en
    // disco ANTES del primer byte (el nombre y el aviso de ilegibles salen igual pase lo que pase).
    const zc = await consolidarPorRegistro(entradas, { carpetas: CARPETAS_ZIP_IMPUESTOS });
    try {
      // ANTES del primer byte, y esto es la deuda que la HU #11909 dejó abierta en este endpoint: el
      // zip de facturas auditaba con `audit()` pero NO llamaba a `registrarAccesoImpuesto`, así que un
      // lote de cien facturas con los datos del titular dentro no dejaba una sola línea del artículo 17.
      await registrarAccesoImpuesto(req, {
        accion: 'export',
        archivo: 'zip_soportes',
        campos: CAMPOS_PII_ZIP_SOPORTES,
        filas: zc.entradas.length,
      });
      await audit(req, {
        action: 'export', resource: 'flito_impuesto',
        detail: `Descarga zip de soportes (${parsed.data.tipos.join(', ')}): ${zc.incluidos} documento(s)`
          + ` en ${zc.entradas.length} PDF, ${zc.omitidos} omitido(s)`,
      });
      await emitirZipConsolidado(res, zc);
    } finally {
      await zc.limpiar();
    }
  } catch (e) {
    if (res.headersSent) throw e;
    if (e instanceof ZipError) {
      res.status(e.status).json({ error: e.message, codigo: e.codigo });
      return;
    }
    handleError(res, e);
  }
});

// Tras una mutación devolvemos el detalle; si el actor ya no puede verlo, confirmación mínima.
async function responderDetalle(res: Response, ctx: ImpuestoCtx, imp: { id: string; estado: string; motivoRechazo: string | null }): Promise<void> {
  const d = await detalleImpuesto(imp.id, ctx);
  res.json(d ?? { id: imp.id, estado: imp.estado, motivoRechazo: imp.motivoRechazo });
}

// Helpers de parseo. Un valor desconocido se IGNORA, no devuelve 400: un filtro roto no debe
// tumbar la pantalla de quien está trabajando.
const texto = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined);
const lista = (v: unknown): string[] | undefined => {
  const s = texto(v);
  return s ? s.split(',').map((x) => x.trim()).filter(Boolean) : undefined;
};
const numeros = (v: unknown): number[] | undefined => {
  const l = lista(v)?.map(Number).filter((n) => Number.isFinite(n));
  return l?.length ? l : undefined;
};
/** Solo yyyy-mm-dd: el valor entra en un cast a `date` y no puede ser texto libre. */
const FORMATO_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const fecha = (v: unknown): string | undefined => {
  const s = texto(v);
  return s && FORMATO_FECHA.test(s) ? s : undefined;
};

/**
 * La misma regla que `fecha()`, para los esquemas `zod` del export (HU #11909).
 *
 * Comparten el regex y no una copia. Lo que cambia es qué se hace con un valor malo: el listado lo
 * IGNORA (un filtro roto no tumba la pantalla de quien trabaja) y el export lo rechaza con 400,
 * porque un rango silenciosamente descartado produciría un archivo mucho mayor del que el usuario
 * cree estar pidiendo.
 */
const fechaSchema = z.string().regex(FORMATO_FECHA, 'La fecha debe ser yyyy-mm-dd');

/**
 * HU #12830: filtro por semáforo (preset «Con alertas» = `naranja,rojo`). A diferencia de los demás
 * filtros del listado, un valor fuera del vocabulario es 400 y no se ignora: descartarlo en silencio
 * dejaría el filtro vacío y la pantalla diría «con alertas» mostrando la cola entera.
 */
const semaforosSchema = z.array(z.enum(SEMAFOROS_IMPUESTO)).min(1);

// GET / — cola con las 2 fronteras, filtrada y paginada.
//
// Deja rastro en `pii_access_log` desde la HU #11909 (Ley 1581 art. 17, AGENTS.md §16): cada fila
// trae el nombre y la CÉDULA del propietario, y este módulo no registraba NINGUNA lectura —`grep -c
// logPiiAccess` sobre sus ocho archivos daba 0—. Se cierra aquí y no solo en el export para no dejar
// la ruta interactiva sin rastro mientras la de al lado lo escribe todo. Va DESPUÉS de la consulta y
// con `await`, como en SOAT: `filas` no se sabe antes.
/** Épica #14821: el filtro «Concesión» de la query (`concesiones=1,2`, `sinConcesion=1`). Fuera de forma → 400. */
function concesionDeQuery(q: Request['query']) {
  return parseFiltroConcesion({
    concesiones: lista(q.concesiones)?.map(Number),
    sinConcesion: q.sinConcesion === '1' || q.sinConcesion === 'si',
  });
}

router.get('/', exigirFuncion('impuestos.cola.ver'), async (req: Request, res: Response) => {
  const semaforoRaw = lista(req.query.semaforo);
  const semaforo = semaforoRaw ? semaforosSchema.safeParse(semaforoRaw) : undefined;
  if (semaforo && !semaforo.success) {
    res.status(400).json({ error: `semaforo admite solo: ${SEMAFOROS_IMPUESTO.join(', ')}` });
    return;
  }
  const ctx = await contextoImpuesto(req.user!);
  const estadoRaw = typeof req.query.estado === 'string' ? req.query.estado : undefined;
  const estados = estadoRaw
    ? estadoRaw.split(',').map((s) => s.trim()).filter((s): s is EstadoImpuesto => (ESTADOS as readonly string[]).includes(s))
    : undefined;
  const buscar = typeof req.query.buscar === 'string' ? req.query.buscar : undefined;
  let concesion: ReturnType<typeof concesionDeQuery>;
  try { concesion = concesionDeQuery(req.query); }
  catch (e) {
    if (e instanceof FiltroConcesionInvalidoError) { res.status(400).json({ error: e.message }); return; }
    throw e;
  }
  // Épica #14821 (R3): los compradores (propietario) solo viajan si la vista los pide con `propietario=1`.
  const propietario = req.query.propietario === '1' || req.query.propietario === 'si';
  const pagina = await colaImpuestos(ctx, {
    estados, buscar,
    ...concesion,
    propietario,
    companias: numeros(req.query.companias),
    organismos: lista(req.query.organismos),
    // Un valor desconocido se ignora, como el resto de filtros: uno roto no tumba la pantalla.
    gestion: req.query.gestion === 'operaciones' || req.query.gestion === 'organismo' ? req.query.gestion : undefined,
    solicitadoDesde: fecha(req.query.solicitadoDesde), solicitadoHasta: fecha(req.query.solicitadoHasta),
    pagadoDesde: fecha(req.query.pagadoDesde), pagadoHasta: fecha(req.query.pagadoHasta),
    // El rango nuevo de la HU #11909, con el MISMO helper que los otros dos. Va también aquí y no
    // solo en el export porque el archivo tiene que ser «lo que estoy viendo»: sin este filtro en la
    // pantalla, el usuario no podría estar viendo lo que se descarga.
    creadoDesde: fecha(req.query.creadoDesde), creadoHasta: fecha(req.query.creadoHasta),
    estancado: req.query.estancado === 'si',
    // HU #12590: liquidado y pendiente de pago con marca. Booleano en texto, como el resto.
    liquidadoPendientePago: req.query.liquidadoPendientePago === 'true',
    semaforo: semaforo?.data,
    page: Number(req.query.page) || 1,
    pageSize: Number(req.query.pageSize) || 50,
  });
  // Épica #14821 (B1): la cola registra SIEMPRE que devuelve filas (AGENTS §16; fallo abierto). Los campos son los
  // que salen: con `propietario` los del titular y el vehículo; sin él, solo placa y VIN.
  if (pagina.items.length > 0) {
    await registrarAccesoImpuesto(req, {
      accion: 'search', filas: pagina.items.length,
      campos: propietario ? [...CAMPOS_PII_IMPUESTO] : [...CAMPOS_PII_IMPUESTO_SIN_PROPIETARIO],
    });
  }
  res.json(pagina);
});

// POST /buscar — consulta de gestión de Dr. Flit (HU #13838, Feature #13834). El valor (placa, VIN o id
// FLIT) va en el BODY (AGENTS.md §14). Mismo permiso, servicio y alcance (`contextoImpuesto`) que el GET /;
// primera página de `TARJETAS_POR_MODULO` filas + total real. Rastro PII con 200 (también con 0 filas) por
// `registrarAccesoImpuesto`, con los campos de la tarjeta y `filas=N`; el valor no entra en el motivo, ni en
// logs ni en `audit`. Con 400/403 no hay rastro. Tarjeta (UX F6.6): sin comprador, documento ni VIN.
const CAMPOS_PII_TARJETA_IMPUESTO = ['placa'] as const;

const aTarjetaImpuesto = (f: ImpuestoColaItem): TarjetaImpuestoGestion => ({
  id: f.id, placa: f.placa, idFlit: f.idFlit, estado: f.estado,
  organismo: f.organismoNombre ?? f.organismoCodigo, liquidado: f.valorLiquidado, pagado: f.pagadoEn,
});

// HU #13941 (AC4/AC6): la función «Consultar la gestión» de Dr. Flit PRIMERO; la frontera sigue siendo `conAlcance`.
router.post('/buscar', exigirConsultaGestionDrFlit, exigirFuncion('impuestos.cola.ver'), drFlitGestionLimiter, async (req: Request, res: Response) => {
  const parsed = busquedaGestionSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Datos inválidos' }); return; }
  const ctx = await contextoImpuesto(req.user!);
  const { items, total } = await colaImpuestos(ctx, { buscar: parsed.data.valor, ...PAGINA_GESTION });
  await registrarAccesoImpuesto(req, { accion: 'search', filas: items.length, campos: CAMPOS_PII_TARJETA_IMPUESTO });
  const cuerpo: ResultadoGestion<TarjetaImpuestoGestion> = { total, items: items.map(aTarjetaImpuesto) };
  res.set('Cache-Control', 'no-store');
  res.json(cuerpo);
});

/**
 * La cuota del export vive en `shared/export/cola-flito-excel.ts` y es **la MISMA que la de la cola
 * de SOAT**: 5 por minuto y usuario para las dos juntas.
 *
 * **Aquí decía lo contrario** —«separada también de la del export de SOAT: son dos colas y dos
 * pantallas»— y era el error que encontró el gate de seguridad de esta HU: ese argumento choca de
 * frente con el que sostiene `FLITO_COLA_EXPORT_MAX_FILAS`, que es UNA sola perilla para las dos
 * colas porque «el presupuesto que se reparte es el del PROCESO, y el proceso es uno». Un
 * presupuesto de heap y dos bolsas de peticiones que lo llenan no puede ser correcto a la vez.
 *
 * ADR-0004 midió que cinco exports simultáneos al tope suman +239 MB de los 262 que hay hasta el
 * `max_memory_restart` de PM2, y el limitador cuenta por MINUTO y no en vuelo: una sola sesión puede
 * tener los cinco construyéndose a la vez. Con dos bolsas serían diez. Además, cuota × tope ES el
 * techo de extracción de datos personales del módulo (10 000 filas/min/usuario con una bolsa, 20 000
 * con dos), y cada fila de esta hoja lleva cédula, correo, teléfono y dirección del titular.
 *
 * Lo que se paga: quien acaba de bajar cinco archivos de SOAT espera al minuto para el sexto de
 * Impuestos. Es el intercambio correcto — el recurso racionado es el heap, no la pantalla.
 *
 * Sigue siendo una bolsa APARTE de la del listado: gastar los exports no puede dejar sin paginar a
 * quien está trabajando, ni al revés. Lo que se unificó son las dos bolsas NUEVAS entre sí.
 */

/**
 * Campos del filtro de la cola, en un esquema único del que se DERIVA el del export.
 *
 * `page`, `pageSize` y `cursor` están aquí para poder RESTARLOS abajo: el `.omit()` es lo que
 * convierte `{"page": 2}` en un 400 en vez de en un parámetro ignorado en silencio, y aceptarlo
 * callando dejaría creer que se descargó «la página 2» de algo.
 *
 * Sin `proveedores`: en Impuestos el equivalente al proveedor es el organismo, y ese filtro ya está.
 * `gestion` es `operaciones | organismo`, no `operaciones | proveedor`.
 */
const colaFiltrosCampos = z.object({
  estados: z.array(z.enum(ESTADOS)).optional(),
  buscar: z.string().trim().min(1).optional(),
  companias: z.array(z.number().int().positive()).optional(),
  // Épica #14821: «Concesión». El export aplica el mismo predicado que la cola.
  concesiones: z.array(z.number().int().positive()).max(50).optional(),
  sinConcesion: z.boolean().optional(),
  organismos: z.array(z.string().trim().min(1)).optional(),
  gestion: z.enum(['operaciones', 'organismo']).optional(),
  solicitadoDesde: fechaSchema.optional(), solicitadoHasta: fechaSchema.optional(),
  pagadoDesde: fechaSchema.optional(), pagadoHasta: fechaSchema.optional(),
  creadoDesde: fechaSchema.optional(), creadoHasta: fechaSchema.optional(),
  estancado: z.boolean().optional(),
  liquidadoPendientePago: z.boolean().optional(),
  semaforo: semaforosSchema.optional(), // HU #12830
  page: z.number().int().positive().optional(),
  pageSize: z.number().int().positive().optional(),
  cursor: z.string().optional(),
});

/**
 * Cuerpo de `POST /export`: el filtro de la cola menos la paginación, y `.strict()`.
 *
 * `.strict()` con más motivo que en una query cualquiera: `{"organismo": "05001"}` —en singular— se
 * ignoraría en silencio y devolvería la cola ENTERA a quien pidió la de un organismo. En un archivo
 * de datos personales, un filtro mal escrito tiene que ser un 400 y no un export de más.
 */
const exportSchema = colaFiltrosCampos
  .omit({ page: true, pageSize: true, cursor: true })
  .extend({
    /**
     * Bug #12642: `true` = archivo AMPLIADO con las 11 columnas de pago y trazabilidad. Exige además
     * `impuestos.excel.exportar_pago` (se comprueba EN LÍNEA, abajo). Ausente o `false` = el archivo
     * de siempre, byte a byte. Solo booleano: `'sí'` es 400, no un `true`.
     */
    incluirPago: z.boolean().optional(),
  })
  .strict();

/** El texto del 403 cuando se pide el archivo ampliado sin la función. La pantalla lo muestra tal cual. */
const ERROR_SIN_FUNCION_PAGO = 'Tu usuario no puede exportar datos de pago y trazabilidad';

/**
 * POST /export — la cola filtrada, en un `.xlsx` (Feature #11908, HU #11909; Bug #12642: variante
 * ampliada con `incluirPago`).
 *
 * ── Por qué POST y por qué TODO el filtro va en el cuerpo ────────────────────────────────────────
 *
 * `buscar` casa contra placa, VIN, id de FLIT, nombre y cédula del propietario
 * (`condicionesColaImpuestos`), así que el filtro genérico de esta cola ES un dato personal y no
 * puede viajar en la URL: AGENTS.md §14 lo prohíbe porque una query string acaba en los logs de
 * nginx, en el historial del navegador y en el `Referer`. **No existe variante GET de este
 * endpoint** — un `router.get` aquí devolvería la cédula a la URL sin romper ningún otro test.
 *
 * ── La función: `impuestos.excel.exportar` (admin + gestor de partida), no la de ver la cola ─────
 *
 * `impuestos.cola.ver` la tiene `auditor`. Un archivo con la cédula, el correo y la dirección de los titulares
 * es otra cosa que una pantalla de consulta, y la HU nombra a admin y gestor. `auditor` recibe 403.
 *
 * ── Orden de la respuesta ───────────────────────────────────────────────────────────────────────
 *
 * Validar → consultar (con el tope dentro) → `await` del rastro PII → cabeceras → archivo. El rastro
 * va ANTES del primer byte: la petición vale hasta `FLITO_COLA_EXPORT_MAX_FILAS` cédulas, correos y
 * direcciones, y perder su constancia por un fallo a mitad del archivo no es aceptable.
 *
 * Va declarada antes que `GET /:id` por costumbre del router; no hay ambigüedad de todas formas —es
 * un POST y no existe `POST /:id` a secas—.
 *
 * ── `incluirPago` (Bug #12642): una segunda función, comprobada EN LÍNEA ─────────────────────────
 *
 * El archivo ampliado lleva lo que FLITO liquida y paga; no se le entrega al gestor de un organismo
 * por el hecho de poder bajar la cola. La guarda va DENTRO del handler —como `[_forzarContinuar]` en
 * trámites— porque solo aplica a una rama del cuerpo. Se decide ANTES de tocar la base y antes del
 * rastro: quien no puede no deja `accion: 'export'` en el `pii_access_log`; el intento denegado lo
 * registra `tieneFuncion` en la bitácora de permisos.
 */
router.post('/export', exigirFuncion('impuestos.excel.exportar'), exportColaLimiter, async (req: Request, res: Response) => {
  const parsed = exportSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Filtro inválido', details: parsed.error.flatten() });
    return;
  }
  const { incluirPago = false, ...filtros } = parsed.data;
  if (incluirPago && !(await tieneFuncion(req, 'impuestos.excel.exportar_pago'))) {
    res.status(403).json({ error: ERROR_SIN_FUNCION_PAGO });
    return;
  }
  const ctx = await contextoImpuesto(req.user!);

  try {
    // Aquí se decide el 422: si el filtro se pasa del tope, esto lanza y no hay filas que escribir.
    const filas = await construirFilasExportImpuestos(ctx, filtros, { incluirPago });

    // `filas` = las REALMENTE entregadas. No el tope, no lo pedido. Ampliado (Bug #12642): los campos
    // de pago se suman a la lista y `resultado=ampliado` marca la línea.
    await registrarAccesoImpuesto(req, {
      accion: 'export',
      campos: incluirPago ? [...CAMPOS_PII_IMPUESTO_EXPORT, ...CAMPOS_COLA_EXPORT_PAGO_IMPUESTOS] : CAMPOS_PII_IMPUESTO_EXPORT,
      filas: filas.length,
      ...(incluirPago ? { resultado: RESULTADO_EXPORT_AMPLIADO } : {}),
    });

    res.set('Cache-Control', 'no-store');
    if (incluirPago) res.set(CABECERA_DIRECCIONES_SIN_CONFIRMAR, String(contarDireccionesSinConfirmar(filas))); // HU #12833 AC4
    await sendExcel(res, nombreArchivoExportImpuestos(), columnasColaExport('impuestos', incluirPago), filas);
  } catch (e) {
    // Con la respuesta ya empezada, responder reventaría con ERR_HTTP_HEADERS_SENT y taparía la
    // causa real: se relanza al manejador global, que sabe cerrar una respuesta a medias.
    if (res.headersSent) throw e;

    if (e instanceof ExportColaDemasiadoGrandeError) {
      // El export que choca con el tope también deja rastro: la consulta CORRIÓ —`tope + 1` filas
      // con su cédula entraron en el proceso— y lo único que no ocurrió es la entrega. `search` y no
      // `export` porque no se exportó nada; `filas: 0` es literal y no revela cuántas hay.
      await registrarAccesoImpuesto(req, {
        accion: 'search',
        campos: CAMPOS_PII_IMPUESTO_EXPORT,
        filas: 0,
        resultado: e.codigo,
      });
      // El 422 se emite AQUÍ y no en `handleError`: `ImpuestoError` solo lleva `status` + `message`
      // y su manejador responde `{ error }` sin `codigo`. La pantalla decide por `codigo`, y
      // colgarlo de `ImpuestoError` obligaría a cambiar el sobre de error de todos los demás
      // endpoints del módulo para servir a este.
      res.status(e.status).json({ error: e.message, codigo: e.codigo });
      return;
    }

    handleError(res, e);
  }
});

// GET /facetas — valores disponibles para los filtros, acotados a lo que el gestor puede ver.
// Antes de `/:id` para que «facetas» no se interprete como un identificador.
router.get('/facetas', exigirFuncion('impuestos.cola.filtrar'), async (req: Request, res: Response) => {
  res.json(await facetasColaImpuestos(await contextoImpuesto(req.user!)));
});

// GET /:id — detalle (404-no-403 para el gestor ajeno)
router.get('/:id', exigirFuncion('impuestos.tramite.ver'), async (req: Request, res: Response) => {
  const ctx = await contextoImpuesto(req.user!);
  const d = await detalleImpuesto(req.params.id, ctx);
  if (!d) { res.status(404).json({ error: 'El impuesto no existe' }); return; }
  res.json(d);
});

// GET /:id/historial — cambios de estado, del más reciente al más antiguo.
//
// Pasa por `detalleImpuesto()` antes de leer el historial: es lo que aplica la frontera del gestor
// (CA-10). Ir directo a la tabla dejaría que un gestor leyera la historia de otro organismo.
router.get('/:id/historial', exigirFuncion('impuestos.tramite.ver_historial'), async (req: Request, res: Response) => {
  const ctx = await contextoImpuesto(req.user!);
  const d = await detalleImpuesto(req.params.id, ctx);
  if (!d) { res.status(404).json({ error: 'El impuesto no existe' }); return; }
  // HU #13426 (Habeas Data): la compañía no recibe quién de FLIT movió el impuesto (`usuario` → null;
  // `historialDe` ya resuelve nombre-o-correo en ese único campo). `organismos_transito` sigue igual.
  const filas = await historialDe('impuesto', req.params.id);
  res.json(esProyeccionCliente(ctx.alcance) ? filas.map((f) => ({ ...f, usuario: null })) : filas);
});

/**
 * GET /:id/soportes — los recibos cargados de este impuesto, con su enlace firmado.
 *
 * El detalle ya decía CUÁNTOS soportes hay y cómo se llaman, pero no daba forma de abrirlos: para
 * ver el recibo que respalda un impuesto pagado había que salir al reporte de costos, al que el
 * gestor del organismo no entra. Misma frontera que el historial —vía `detalleImpuesto()`, CA-10.
 */
router.get('/:id/soportes', exigirFuncion('impuestos.tramite.ver_soportes'), async (req: Request, res: Response) => {
  const ctx = await contextoImpuesto(req.user!);
  const d = await detalleImpuesto(req.params.id, ctx);
  if (!d) { res.status(404).json({ error: 'El impuesto no existe' }); return; }
  // Sin caché: un recibo cargado hace un minuto tiene que salir sin recargar la pantalla.
  res.set('Cache-Control', 'no-store');
  // Épica #14783: sin enlace, cada soporte trae su bloque `cambio` (Reemplazar/Eliminar); un enlace ve lo de siempre.
  const soportes = await soportesDeImpuesto(req.params.id);
  res.json(req.frontera?.enlace === 'ninguno' ? await conCambioSoportes(soportes) : soportes);
});

/**
 * POST /:id/certificar — contrasta el vehículo contra el RUNT y, si cuadra, deja el impuesto
 * certificado (HU #11165). Operaciones o gestor.
 *
 * Cinco desenlaces con código propio en el cuerpo, porque el gestor actúa distinto ante cada uno:
 *
 *   200 certificado                       → verificado, ya puede descargar el certificado
 *   409 con_diferencias                   → hay un dato malo; corregir y reintentar
 *   409 no_elegible                       → no aplica (estado, o falta placa/documento)
 *   409 traspaso_en_sincronizacion        → el RUNT aún no reconoce al propietario; esperar
 *   502 error_servicio                    → el RUNT no respondió; reintentar más tarde
 *
 * Los tres 409 comparten código HTTP porque todos son «el registro no está como para certificar
 * ahora», pero el campo `code` los separa sin ambigüedad: la interfaz NO debe distinguirlos por el
 * texto del mensaje.
 */
router.post('/:id/certificar', exigirFuncion('impuestos.tramite.certificar'), async (req: Request, res: Response) => {
  try {
    const ctx = await contextoImpuesto(req.user!);
    const r = await certificarImpuesto(req.params.id, ctx);

    switch (r.resultado) {
      case ResultadoCertificacion.CERTIFICADO:
        await audit(req, {
          action: 'update', resource: 'flito_impuesto', resourceId: req.params.id,
          detail: `Certificado contra RUNT (placa ${r.certificacion.placaConsultada})`,
        });
        res.json({ code: r.resultado, certificacion: r.certificacion });
        return;

      case ResultadoCertificacion.CON_DIFERENCIAS:
        res.status(409).json({
          code: r.resultado,
          error: 'Los datos del registro no coinciden con lo que reporta el RUNT.',
          campos: r.campos,
          diferenciasBloqueantes: r.diferenciasBloqueantes,
        });
        return;

      case ResultadoCertificacion.NO_ELEGIBLE:
        res.status(409).json({ code: r.resultado, error: r.mensaje, motivo: r.motivo });
        return;

      case ResultadoCertificacion.TRASPASO_EN_SINCRONIZACION:
        res.status(409).json({ code: r.resultado, error: r.mensaje });
        return;

      case ResultadoCertificacion.ERROR_SERVICIO:
        res.status(502).json({ code: r.resultado, error: r.mensaje });
        return;
    }
  } catch (e) { handleError(res, e); }
});

/**
 * POST /certificar — certificación MASIVA de los registros seleccionados (HU #11166).
 *
 * Siempre 200 cuando el lote es admisible: el desenlace vive POR REGISTRO, no en el código HTTP. Un
 * lote donde nueve certifican y uno falla no es «un error», y devolver 4xx por el que falló
 * escondería los nueve que sí quedaron.
 *
 * El tope se valida en el borde con el mismo número que conoce la interfaz
 * (`TOPE_LOTE_CERTIFICACION` en shared-types), y ahí sí es 400: pedir 40 registros no es un lote que
 * salió regular, es una petición que no se debe intentar.
 *
 * Ojo con el orden de las rutas: `/certificar` se registra DESPUÉS de `/:id/certificar`, pero no
 * colisionan porque tienen distinto número de segmentos.
 */
const certificarLoteSchema = z.object({ ids: z.array(z.string().guid()).min(1) });
router.post('/certificar', exigirFuncion('impuestos.tramite.certificar_lote'), async (req: Request, res: Response) => {
  const parsed = certificarLoteSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'No se seleccionó ningún impuesto.' }); return; }
  try {
    const ctx = await contextoImpuesto(req.user!);
    const resultados = await certificarLote(parsed.data.ids, ctx);

    const certificados = resultados.filter((r) => r.resultado === ResultadoCertificacion.CERTIFICADO);
    if (certificados.length > 0) {
      await audit(req, {
        action: 'update', resource: 'flito_impuesto',
        resourceId: certificados.map((r) => r.id).join(','),
        detail: `Certificación masiva contra RUNT: ${certificados.length}/${resultados.length}`,
      });
    }
    res.json({ total: resultados.length, certificados: certificados.length, resultados });
  } catch (e) { handleError(res, e); }
});

/**
 * GET /:id/certificado — certificado PDF de la verificación contra el RUNT (HU #11167).
 *
 * Se genera EN CALIENTE y no se almacena (RN-11): ni fila en `flito_soportes` ni objeto en S3. Los
 * bytes salen de la certificación persistida, así que descargarlo NO vuelve a consultar el RUNT —que
 * se cobra por consulta en modo directo— y dos descargas del mismo certificado dicen exactamente lo
 * mismo, salvo la hora de generación.
 *
 * 409 y no 404 cuando el impuesto existe pero no está certificado: el registro está ahí, lo que falta
 * es el paso previo. El 404 queda para lo que de verdad no es accesible.
 */
router.get('/:id/certificado', exigirFuncion('impuestos.certificado.descargar'), async (req: Request, res: Response) => {
  try {
    const ctx = await contextoImpuesto(req.user!);
    const cert = await certificacionVigenteConAcceso(req.params.id, ctx);
    if (!cert) {
      res.status(409).json({ error: 'El impuesto no tiene una certificación vigente.', code: 'sin_certificacion' });
      return;
    }

    const pdf = await construirCertificadoPdf({
      placaConsultada: cert.placaConsultada,
      documentoConsultado: cert.documentoConsultado,
      vinConsultado: cert.vinConsultado,
      tipoDocPropietario: cert.tipoDocPropietario,
      propietarioNombre: cert.propietarioNombre,
      campos: cert.campos,
      certificadoPorNombre: cert.certificadoPorNombre,
      certificadoEn: new Date(cert.createdAt),
      registroRunt: cert.registroRunt,
      generadoPor: ctx.username,
      generadoEn: new Date(),
    });

    // Registro PII antes del primer byte (HU #13204): el PDF entrega documento, placa, VIN, motor,
    // chasis y serie. Si `construirCertificadoPdf` hubiera lanzado, no se entregó nada que registrar.
    await registrarAccesoImpuesto(req, {
      accion: 'export', archivo: 'certificado_runt', impuestoId: req.params.id, filas: 1, campos: CAMPOS_PII_CERTIFICADO,
    });

    // Auditar ANTES de escribir la respuesta: `audit` se traga sus errores, pero si algo se cayera
    // después de mandar los bytes ya no habría forma de dejar rastro de una descarga que sí ocurrió.
    await audit(req, {
      action: 'export', resource: 'flito_impuesto', resourceId: req.params.id,
      detail: `Descarga del certificado RUNT (placa ${cert.placaConsultada}, certificación ${cert.id})`,
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="certificado-runt-${cert.placaConsultada}.pdf"`);
    res.setHeader('Content-Length', pdf.length);
    res.send(pdf);
  } catch (e) { handleError(res, e); }
});

// POST /enviar — Pendiente → En gestión, atómico (CA-04). Solo Operaciones.
const enviarSchema = z.object({
  ids: z.array(z.string().guid()).min(1),
  // Sin XOR, a diferencia de SOAT: aquí no hay proveedor con el que competir, el destinatario
  // sale del organismo. La contingencia es solo una marca más sobre el mismo envío.
  gestionOperaciones: z.boolean().optional(),
});
router.post('/enviar', exigirFuncion('impuestos.tramite.enviar'), async (req: Request, res: Response) => {
  const parsed = enviarSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Datos inválidos', details: parsed.error.flatten() }); return; }
  const ctx = await contextoImpuesto(req.user!);
  const { ids, gestionOperaciones } = parsed.data;
  // HU #13426 (P-3): enviar directo a la gestión de Operaciones es la misma contingencia interna que
  // `asumir-operaciones` → cerrada a todo enlace.
  if (gestionOperaciones && ctx.alcance.enlace !== 'ninguno') { res.status(403).json({ error: 'Sin permisos' }); return; }
  const resultado = await enviarAlGestor(ids, ctx, gestionOperaciones);
  if (resultado.enviados.length > 0) {
    const destino = gestionOperaciones ? 'gestión de Operaciones' : 'gestor del organismo';
    await audit(req, { action: 'update', resource: 'flito_impuesto', resourceId: resultado.enviados.join(','), detail: `Enviados a ${destino}: ${resultado.enviados.length} (pendiente→en_gestion)` });
  }
  res.json(resultado);
});

// POST /:id/asumir-operaciones y POST /:id/devolver-gestor — traspaso por contingencia (HU #11155).
// Solo Operaciones, motivo ≥5 como la reversa. El de devolver NO recibe destinatario: el organismo
// nunca cambió, así que quitar la marca ya lo devuelve a quien le corresponde.
//
// Dos `router.post` explícitos y no un `for` con template literal (HU #12083): la guarda va con su
// código literal en la línea de la ruta, que es lo que el lector del catálogo y `rutaDe` de la
// bitácora necesitan ver; el `for` era justamente lo que dejó estas dos rutas fuera de la foto.
const traspasoSchema = z.object({
  motivo: z.string().min(5, 'El traspaso de gestión exige un motivo que explique el porqué'),
});
const traspaso = (
  accion: typeof asumirEnOperaciones,
  etiqueta: string,
) => async (req: Request, res: Response) => {
  const parsed = traspasoSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Datos inválidos', details: parsed.error.flatten() }); return; }
  try {
    const ctx = await contextoImpuesto(req.user!);
    const imp = await accion(req.params.id, parsed.data.motivo, ctx);
    await audit(req, { action: 'update', resource: 'flito_impuesto', resourceId: imp.id, detail: `${etiqueta}: ${parsed.data.motivo.trim()}` });
    await responderDetalle(res, ctx, imp);
  } catch (e) { handleError(res, e); }
};
// HU #13426 (P-3): la contingencia de Operaciones es interna de FLIT → cerrada a todo enlace.
router.post('/:id/asumir-operaciones', soloSinEnlace(), exigirFuncion('impuestos.tramite.asumir'), traspaso(asumirEnOperaciones, 'Gestión asumida por Operaciones'));
router.post('/:id/devolver-gestor', soloSinEnlace(), exigirFuncion('impuestos.tramite.devolver'), traspaso(devolverAlGestor, 'Gestión devuelta al gestor del organismo'));

const motivoSchema = z.object({ motivo: z.string().min(1, 'El motivo es obligatorio') });

// POST /:id/rechazar — rechazo del gestor. Operaciones o gestor.
router.post('/:id/rechazar', exigirFuncion('impuestos.tramite.rechazar'), async (req: Request, res: Response) => {
  const parsed = motivoSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'El motivo es obligatorio' }); return; }
  try {
    const ctx = await contextoImpuesto(req.user!);
    const imp = await rechazar(req.params.id, parsed.data.motivo, ctx);
    await audit(req, { action: 'update', resource: 'flito_impuesto', resourceId: imp.id, detail: `Rechazo: ${parsed.data.motivo.trim()}` });
    await responderDetalle(res, ctx, imp);
  } catch (e) { handleError(res, e); }
});

// POST /:id/reactivar — Rechazado → Pendiente. Solo Operaciones.
router.post('/:id/reactivar', exigirFuncion('impuestos.tramite.reactivar'), async (req: Request, res: Response) => {
  const parsed = motivoSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'El motivo es obligatorio' }); return; }
  try {
    const ctx = await contextoImpuesto(req.user!);
    const imp = await reactivar(req.params.id, parsed.data.motivo, ctx);
    await audit(req, { action: 'update', resource: 'flito_impuesto', resourceId: imp.id, detail: `Reactivación (rechazado→pendiente): ${parsed.data.motivo.trim()}` });
    await responderDetalle(res, ctx, imp);
  } catch (e) { handleError(res, e); }
});

// POST /:id/reversar — reversa manual. Solo Operaciones. Épica #14783 (decisión 2): motivo opcional; retira a evidencia
// el comprobante que deja de sostener el estado; 409 `envio_en_curso` / `confirmacion_requerida` (`{ error, codigo,
// advertencias? }`) si el pago ya está en FLIT o saliendo, y `confirmarIrreversible: true` para seguir.
const reversarSchema = z.object({
  estadoDestino: z.enum([EstadoImpuesto.PENDIENTE, EstadoImpuesto.SOLICITADO, EstadoImpuesto.CON_NOVEDAD, EstadoImpuesto.PAGADO]),
  motivo: z.string().trim().max(MOTIVO_CAMBIO_SOPORTE_MAX).optional(),
  confirmarIrreversible: z.boolean().optional(),
});
router.post('/:id/reversar', exigirFuncion('impuestos.tramite.reversar'), async (req: Request, res: Response) => {
  const parsed = reversarSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Datos inválidos', details: parsed.error.flatten() }); return; }
  try {
    const ctx = await contextoImpuesto(req.user!);
    const { estadoDestino, motivo, confirmarIrreversible } = parsed.data;
    const imp = await reversar(req.params.id, estadoDestino, motivo, ctx, { confirmarIrreversible });
    await audit(req, { action: 'update', resource: 'flito_impuesto', resourceId: imp.id, detail: textoConMotivo(`Reversa → ${estadoDestino}`, motivo) });
    await responderDetalle(res, ctx, imp);
  } catch (e) {
    // Bug #14815: lo cobrado de la bolsa cayó en un periodo cerrado → no se reversa (nada se escribió).
    if (e instanceof PeriodoCerradoError) { res.status(409).json(cuerpoPeriodoCerrado(e)); return; }
    if (e instanceof CambioSoporteError) { res.status(e.status).json({ error: e.message, codigo: e.codigo, ...e.extra }); return; }
    handleError(res, e);
  }
});

// POST /recibos — carga MASIVA de recibos por fase (HU #12590). Operaciones o gestor. `fase` (campo
// del form: 'liquidacion' | 'pago') es la fase por defecto para archivos sueltos; en ZIP se deduce
// de la carpeta. La liquidación del impuesto deja `liquidado_en` sobre el `solicitado`; el pago con
// marca es la única vía a Pagado. `sinMarcaDeAgua` ('true' = liquidación) se sigue aceptando por
// compatibilidad con el navegador de hoy; si viene `fase`, manda `fase`. Un valor de `fase` fuera
// del catálogo es 400 ANTES de resolver el contexto o de llamar al OCR.
//
// `rutas` (HU #12056) es OPCIONAL: cuando el navegador abre el ZIP y manda las entradas por tandas,
// viaja un valor de texto por archivo, en el mismo orden, con la ruta relativa dentro del ZIP
// (`SIN MARCA/ABC123.pdf`). Sin ese dato la deducción por carpeta moriría en silencio —todo al
// defecto del checkbox—. El ZIP subido como archivo se sigue expandiendo en el API (AC7).
router.post('/recibos', exigirFuncion('impuestos.recibos.cargar'), upload.array('archivos', CARGA_MASIVA_ARCHIVOS_POR_PETICION), async (req: Request, res: Response) => {
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (files.length === 0) { res.status(400).json({ error: 'No se adjuntó ningún archivo' }); return; }
  const faseCruda = typeof req.body?.fase === 'string' && req.body.fase !== '' ? req.body.fase : undefined;
  const fase: string = faseCruda
    ?? (req.body?.sinMarcaDeAgua === 'true' || req.body?.sinMarcaDeAgua === true ? FaseRecibo.LIQUIDACION : FaseRecibo.PAGO);
  if (!(FASES_RECIBO as readonly string[]).includes(fase)) { res.status(400).json({ error: "fase inválida: 'liquidacion' | 'pago'" }); return; }
  // Texto del cliente: solo decide la fase. No nombra el archivo ni la llave de storage.
  const rutas = normalizarRutas(req.body?.rutas);
  try {
    const ctx = await contextoImpuesto(req.user!);
    const resultado = await cargarRecibos(files.map(aArchivo), fase as FaseRecibo, ctx, rutas);
    await audit(req, { action: 'upload', resource: 'flito_impuesto', detail: `Carga masiva recibos (fase ${fase}): ${resultado.liquidados.length} liquidados, ${resultado.conciliados.length} conciliados, ${resultado.enRevision.length} en revisión, ${resultado.complementos.length} complementos, ${resultado.duplicados.length} duplicados, ${resultado.noAsociados.length} sin asociar, ${resultado.faseNoCoincide.length} fase no coincide` });
    res.json(resultado);
  } catch (e) { handleError(res, e); }
});

/**
 * POST /:id/recibo-caja — el recibo de caja del pago en ventanilla, uno a uno desde el detalle del
 * impuesto (HU #12591). Solo Operaciones de partida (`impuestos.recibos.cargar_caja`; el gestor NO la
 * tiene aunque cargue recibos en masa). Multipart con UN archivo en el campo `archivo` (PDF/JPEG/PNG).
 *
 * Ocho desenlaces, con `codigo` propio en los que la pantalla distingue:
 *
 *   403                          → sin la función (cuerpo de `exigirFuncion`)
 *   400 archivo_invalido         → sin archivo, más de uno, tipo fuera de la lista o tamaño
 *   404 no_encontrado            → no existe o fuera de la frontera del actor
 *   409 sin_liquidacion          → falta la liquidación (`liquidado_en`); cargarla primero
 *   409 estado_no_permitido      → el impuesto no está en gestión
 *   409 duplicado                → el mismo archivo ya está cargado (en este impuesto o en otro)
 *   503                          → el OCR no respondió; nada escrito, reintentar
 *   200 pagado | en_revision     → `ResultadoReciboCaja`
 *
 * El valor pagado va a `audit_logs` (Habeas Data), nunca al log de aplicación.
 */
router.post('/:id/recibo-caja', exigirFuncion('impuestos.recibos.cargar_caja'), recibirReciboCaja, async (req: Request, res: Response) => {
  const file = req.file;
  if (!file) { res.status(400).json({ error: 'No se adjuntó ningún archivo', codigo: CodigoErrorReciboCaja.ARCHIVO_INVALIDO }); return; }
  try {
    const ctx = await contextoImpuesto(req.user!);
    const resultado = await cargarReciboCaja(req.params.id, aArchivo(file), ctx);
    const valor = resultado.resultado === 'pagado' ? resultado.valorPagado ?? '—' : '—';
    await audit(req, { action: 'upload', resource: 'flito_impuesto', resourceId: req.params.id,
      detail: `Recibo de caja (recibo_caja_impuesto): ${resultado.resultado}, valor ${valor}. Soporte ${resultado.soporteId}.` });
    res.json(resultado);
  } catch (e) {
    // `codigo` se emite AQUÍ: `handleError` responde `{ error }` sin él (mismo trato que /export).
    if (e instanceof ReciboCajaError) { res.status(e.status).json({ error: e.message, codigo: e.codigo }); return; }
    handleError(res, e);
  }
});

export default router;
