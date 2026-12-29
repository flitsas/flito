// FLITO — SOAT (HTTP). Portado de packages/server/src/soat/soat.controlador.ts. Opera sobre
// flito_soat; coexiste con el módulo legacy /api/soat (soat_requests). Montado en /api/flito/soat.
// Bug #14815: `POST /:id/reversar` responde 409 `periodo_cerrado` `{ bolsaId, bolsaNombre, periodo }` si lo cobrado
// de la bolsa por ese SOAT cayó en un periodo cerrado (nada se escribe).
//
// Fase 3: carga de factura (POST /:id/factura, POST /facturas) — única vía a Pagado (RN-03),
// sobre el motor OCR Anthropic (modules/flito-ocr) y storage S3.
// Excepción a RN-03 (Bug #15126): la carga MANUAL de contingencia desde un trámite (`POST /api/flito/tramites/:id/soat-manual`,
// `flito-tramites.registro-manual.ts`) también deja el SOAT en `pagado`, pero por el mismo embudo (`pagarEnTx`: bolsa, historial,
// auditoría) y sin pasar por `solicitado` ni exigir veredicto OCR; solo en Asignado/Entregado/Aprobado y con función propia.

import { Router, type Request, type Response } from 'express';
import multer from 'multer';
import { multerUtf8 } from '../../shared/archivos/multer-utf8.js';
import { z } from 'zod';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion, tieneFuncion } from '../../shared/middleware/exigir-funcion.js';
import { audit } from '../../shared/middleware/audit.js';
import { soportesDeSoat } from '../../shared/soportes/soportes-consulta.js';
import { textoConMotivo } from '../../shared/soportes/soporte-retiro.js';
import { conCambioSoportes } from '../flito-soportes-cambio/flito-soportes-cambio.service.js';
import { sendExcel } from '../../shared/utils/excel.js';
import {
  CAMPOS_COLA_EXPORT_PAGO_SOAT, columnasColaExport, ExportColaDemasiadoGrandeError, exportColaLimiter,
  RESULTADO_EXPORT_AMPLIADO,
} from '../../shared/export/cola-flito-excel.js';
import {
  CAMPOS_PII_SOAT, CAMPOS_PII_SOAT_DETALLE_CANAL, CAMPOS_PII_SOAT_EXPORT,
  CAMPOS_PII_SOAT_SIN_PROPIETARIO, registrarAccesoSoat,
} from './flito-soat.pii.js';
import {
  CAMPOS_PII_ZIP_SOPORTES, comprobarTopeRegistrosZip, emitirZipSoportes, resolverEntradasZip,
  ZipError, zipSoportesLimiter,
} from '../../shared/soportes/soportes-zip.js';
import {
  CARGA_MASIVA_ARCHIVOS_POR_PETICION, CARGA_MASIVA_MAX_BYTES_ARCHIVO, esFiltroVigenciaCola,
  EstadoSoat, FILTROS_VIGENCIA_COLA, MOTIVO_CAMBIO_SOPORTE_MAX, TipoSoporteZip,
  type ResultadoGestion, type TarjetaSoatGestion,
} from '@operaciones/shared-types';
import {
  asumirEnOperaciones, cambiarProveedor, cargarFactura, cargarFacturasMasivo, cola, contextoSoat,
  devolverAlGestor, facetasCola, detalle, enviarAlGestor, historialConAcceso,
  reactivar, rechazar, registrosZipSoat, reversar, SoatError, type SoatColaItemSalida,
} from './flito-soat.service.js';
import { drFlitGestionLimiter, soatPdfContrasenaLimiter, soatPdfNombreClaveLimiter } from '../../shared/middleware/rateLimiter.js';
import { FiltroConcesionInvalidoError, parseFiltroConcesion } from '../flito-jerarquia/flito-jerarquia.concesion-sql.js';
import type { ArchivoConClave } from './flito-soat-factura-cifrada.js';
import { busquedaGestionSchema, PAGINA_GESTION } from '../../shared/dr-flit-gestion.js';
import { exigirConsultaGestionDrFlit } from '../flito-dr-flit/dr-flit.funciones.js';
import {
  construirFilasExportSoat, nombreArchivoExportSoat,
} from './flito-soat.export.service.js';
import { OcrNoDisponibleError } from '../flito-ocr/flito-ocr.service.js';
import { ProveedorSoatNoUsableError } from '../flito-parametrizacion/flito-proveedores-estado.service.js';
import { cuerpoPeriodoCerrado, PeriodoCerradoError } from '../flito-bolsas/flito-bolsas.descuento-pago.js';

const router = Router();
router.use(authMiddleware);

const MIMES_FACTURA = ['application/pdf', 'image/jpeg', 'image/png', 'application/zip', 'application/x-zip-compressed'];
const upload = multerUtf8({
  storage: multer.memoryStorage(),
  limits: { fileSize: CARGA_MASIVA_MAX_BYTES_ARCHIVO, files: CARGA_MASIVA_ARCHIVOS_POR_PETICION },
  fileFilter: (_req, file, cb) => {
    // Un ZIP puede venir con mimetype genérico; se acepta por extensión y se valida su contenido al expandir.
    const ok = MIMES_FACTURA.includes(file.mimetype) || file.originalname.toLowerCase().endsWith('.zip');
    if (ok) cb(null, true);
    else cb(new Error(`Tipo de archivo no permitido: ${file.mimetype}`));
  },
});

const aArchivo = (f: Express.Multer.File, contrasena: string | undefined, porNombre: boolean): ArchivoConClave => ({
  originalname: f.originalname, mimetype: f.mimetype, buffer: f.buffer, size: f.size,
  ...(contrasena ? { contrasena } : {}),
  ...(porNombre ? { usarNombreComoClave: true } : {}),
});

/** `usarNombreComoClave` (multipart, Bug #14569 punto 10): solo `'true'` lo activa; ausente = no. */
const flagNombre = (bruto: unknown): boolean | null =>
  bruto === undefined || bruto === 'false' ? false : bruto === 'true' ? true : null;

const nombresSchema = z.array(z.boolean()).max(CARGA_MASIVA_ARCHIVOS_POR_PETICION);

/** `nombresComoClave` de la masiva: arreglo JSON de booleanos por posición, del largo de `archivos`. */
function nombresComoClaveDe(bruto: unknown, n: number): boolean[] | null {
  if (bruto === undefined || bruto === '') return Array.from({ length: n }, () => false);
  if (typeof bruto !== 'string') return null;
  let valor: unknown;
  try { valor = JSON.parse(bruto); } catch { return null; }
  const r = nombresSchema.safeParse(valor);
  return r.success && r.data.length === n ? r.data : null;
}

// Bug #14569: clave de apertura de un PDF cifrado. Es PII (suele ser la cédula o el NIT): solo se
// valida y se pasa al servicio; nunca se audita, se loguea ni se repite en un mensaje de error.
const contrasenaSchema = z.string().min(1).max(128);
const contrasenasSchema = z.array(z.string().max(128)).max(CARGA_MASIVA_ARCHIVOS_POR_PETICION);

/** `contrasenas` de la masiva: arreglo JSON por posición, del largo de `archivos`; `""` = sin clave. */
function contrasenasDe(bruto: unknown, n: number): (string | undefined)[] | null {
  if (bruto === undefined || bruto === '') return Array.from({ length: n }, () => undefined);
  if (typeof bruto !== 'string') return null;
  let valor: unknown;
  try { valor = JSON.parse(bruto); } catch { return null; }
  const r = contrasenasSchema.safeParse(valor);
  if (!r.success || r.data.length !== n) return null;
  return r.data.map((c) => c || undefined);
}

// `cliente` tiene de partida SOLO las cinco funciones de lectura (`soat.cola.ver`, `soat.cola.filtrar`,
// `soat.solicitud.ver`, `.ver_historial`, `.ver_soportes`; Feature #11912): ve la cola, el detalle,
// el historial y los soportes —siempre acotados a su compañía por `contextoSoat()` →
// `condicionesCola()` / `buscarConAcceso()`— y no puede mover nada. Quién puede qué lo decide el
// motor (`exigirFuncion`, HU #12083) con el reparto sembrado; el ámbito lo sigue decidiendo el
// servicio. Las acciones de su canal (radicar) son rutas propias en `flito-soat-cliente.routes.ts`.

// Los estados que el filtro de la cola acepta.
//
// **Podar los dos del canal Cliente (HU #12080) es obligatorio, no cosmético.** Un estado
// desconocido se IGNORA —no da 400, por la filosofía de «un filtro roto no tumba la pantalla de
// quien trabaja»— y ese es justo el comportamiento que hace falta aquí: un enlace guardado con
// `?estado=pendiente_revision` cae en un filtro que se descarta y la cola devuelve todo, que es el
// modo de fallo ya documentado y aceptado. Si el valor SIGUIERA en esta lista, en cambio, Drizzle lo
// mandaría como literal contra una columna cuyo tipo ya no lo tiene (migración 0176) y PostgreSQL
// respondería `22P02 invalid input value for enum`: la cola entera en 500 por un parámetro de
// consulta viejo.
const ESTADOS = [
  EstadoSoat.PENDIENTE, EstadoSoat.SOLICITADO, EstadoSoat.PAGADO, EstadoSoat.CON_NOVEDAD,
] as const;

function handleError(res: Response, e: unknown): void {
  if (e instanceof SoatError) {
    // `codigo` (Bug #14569, p. ej. PDF_CIFRADO) solo cuando lo hay: el resto responde igual que antes.
    const cuerpo: { error: string; codigo?: string } = { error: e.message };
    if (e.codigo) cuerpo.codigo = e.codigo;
    res.status(e.status).json(cuerpo); return;
  }
  if (e instanceof OcrNoDisponibleError) { res.status(e.status).json({ error: e.message }); return; }
  // RN-PROV-5 (HU #13959): el gestor elegido está inactivo o eliminado → 409 (AC1/AC2).
  if (e instanceof ProveedorSoatNoUsableError) { res.status(409).json({ error: e.message }); return; }
  throw e;
}

// Tras una mutación devolvemos el detalle; si el actor ya no puede verlo (p.ej. el gestor tras
// rechazar: el registro sale de su bandeja), devolvemos una confirmación mínima en vez de null.
async function responderDetalle(res: Response, ctx: Awaited<ReturnType<typeof contextoSoat>>, soat: { id: string; estado: string; motivoRechazo: string | null }): Promise<void> {
  const d = await detalle(soat.id, ctx);
  res.json(d ?? { id: soat.id, estado: soat.estado, motivoRechazo: soat.motivoRechazo });
}

// Helpers de parseo. Filosofía: un valor desconocido se IGNORA, no devuelve 400 — un filtro roto
// no debe tumbar la pantalla de quien está trabajando.
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined);
const lista = (v: unknown): string[] | undefined => {
  const s = str(v);
  return s ? s.split(',').map((x) => x.trim()).filter(Boolean) : undefined;
};
const numeros = (v: unknown): number[] | undefined => {
  const l = lista(v)?.map(Number).filter((n) => Number.isFinite(n));
  return l?.length ? l : undefined;
};
/** Solo yyyy-mm-dd: el valor entra en un cast a `date` y no puede ser texto libre. */
const FORMATO_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const fecha = (v: unknown): string | undefined => {
  const s = str(v);
  return s && FORMATO_FECHA.test(s) ? s : undefined;
};

/**
 * La misma regla que `fecha()`, para los esquemas `zod` del export.
 *
 * Comparten el regex y no una copia: el motivo por el que la cadena está acotada —entra en un cast a
 * `date`— es el mismo en los dos sitios, y dos expresiones separadas se relajarían por su cuenta.
 * Lo que cambia es qué se hace con un valor malo: el listado lo IGNORA (un filtro roto no tumba la
 * pantalla de quien trabaja) y el export lo rechaza con 400, porque un rango silenciosamente
 * descartado produciría un archivo mucho mayor del que el usuario cree estar pidiendo.
 */
const fechaSchema = z.string().regex(FORMATO_FECHA, 'La fecha debe ser yyyy-mm-dd');

/**
 * Épica #14821: el filtro «Concesión» de la query (`concesiones=1,2`, `sinConcesion=1`). Los ids van tal cual
 * (`Number`) para que un valor fuera de forma llegue al parser y responda 400, no se descarte en silencio.
 */
function concesionDeQuery(q: Request['query']) {
  return parseFiltroConcesion({
    concesiones: lista(q.concesiones)?.map(Number),
    sinConcesion: q.sinConcesion === '1' || q.sinConcesion === 'si',
  });
}

// GET / — cola con las 3 fronteras, filtrada y paginada.
//
// Épica #14821 (R3): el propietario (nombre y cédula) ya NO sale en cada fila. Solo viaja si la vista lo pide
// con `propietario=1`; en ese caso la lectura queda en `pii_access_log` (Ley 1581 art. 17, AGENTS.md §16).
// Sin `propietario` la respuesta no trae datos del titular y no se registra lectura PII. El registro va DESPUÉS
// de la consulta y con `await`: `filas` no se sabe antes.
router.get('/', exigirFuncion('soat.cola.ver'), async (req: Request, res: Response) => {
  const ctx = await contextoSoat(req.user!);
  const estados = lista(req.query.estado)
    ?.filter((s): s is EstadoSoat => (ESTADOS as readonly string[]).includes(s));
  let concesion: ReturnType<typeof concesionDeQuery>;
  try { concesion = concesionDeQuery(req.query); }
  catch (e) {
    if (e instanceof FiltroConcesionInvalidoError) { res.status(400).json({ error: e.message }); return; }
    throw e;
  }
  const propietario = req.query.propietario === '1' || req.query.propietario === 'si';
  const pagina = await cola(ctx, {
    estados, buscar: str(req.query.buscar),
    ...concesion, propietario,
    companias: numeros(req.query.companias),
    organismos: lista(req.query.organismos),
    proveedores: lista(req.query.proveedores),
    // Un valor desconocido se ignora, como el resto de filtros: un filtro roto no tumba la pantalla.
    gestion: req.query.gestion === 'operaciones' || req.query.gestion === 'proveedor' ? req.query.gestion : undefined,
    solicitadoDesde: fecha(req.query.solicitadoDesde), solicitadoHasta: fecha(req.query.solicitadoHasta),
    pagadoDesde: fecha(req.query.pagadoDesde), pagadoHasta: fecha(req.query.pagadoHasta),
    // El rango nuevo de la HU #11909, con el MISMO helper `fecha()` que los otros dos: el valor
    // entra en un cast a `date` y no puede ser texto libre. Va también aquí y no solo en el export
    // porque el archivo tiene que ser «lo que estoy viendo»: si la pantalla no supiera filtrar por
    // creación, el usuario no podría estar viendo lo que se descarga.
    creadoDesde: fecha(req.query.creadoDesde), creadoHasta: fecha(req.query.creadoHasta),
    // Vigencia frente al RUNT (Feature #12075). Viaja el valor MÁQUINA —`vencido`, `sin_registro`,
    // `no_verificado`— y nunca la etiqueta visible, y un valor desconocido se ignora como el resto:
    // un filtro roto no tumba la pantalla de quien trabaja. La querystring de este endpoint no gana
    // placa, VIN ni documento con esta HU: los tres buckets se nombran solos (AGENTS.md §14).
    vigencia: esFiltroVigenciaCola(req.query.vigencia) ? req.query.vigencia : undefined,
    prenda: req.query.prenda === 'si' || req.query.prenda === 'no' ? req.query.prenda : undefined,
    estancado: req.query.estancado === 'si',
    page: Number(req.query.page) || 1,
    pageSize: Number(req.query.pageSize) || 50,
  });
  // Épica #14821 (B1): la cola registra SIEMPRE que devuelve filas (AGENTS §16; fallo abierto). Los campos son los
  // que salen: con `propietario` los del titular y el vehículo; sin él, solo los de vehículo (placa y VIN).
  if (pagina.items.length > 0) {
    await registrarAccesoSoat(req, {
      accion: 'search', filas: pagina.items.length,
      campos: propietario ? [...CAMPOS_PII_SOAT] : [...CAMPOS_PII_SOAT_SIN_PROPIETARIO],
    });
  }
  res.json(pagina);
});

// POST /buscar — consulta de gestión de Dr. Flit (HU #13837, Feature #13834). El valor (placa, VIN o id
// FLIT) va en el BODY (AGENTS.md §14). Mismo permiso, servicio y alcance (`contextoSoat`: compañía /
// proveedor) que el GET /; primera página de `TARJETAS_POR_MODULO` filas + total real. Rastro PII con 200
// (también con 0 filas) por `registrarAccesoSoat`, cuyo motivo lleva solo `filas=N`; con 400/403 no hay
// rastro. El valor no entra en el motivo, ni en logs ni en `audit`.
//
// La tarjeta (UX F6.6) usa solo campos presentes en las DOS ramas de `SoatColaItemSalida` (interna y del
// canal Cliente): nada de proveedor, gestión, valor ni vigencia. La compañía viaja solo si la cola se la
// muestra al usuario (sin proyección del canal Cliente) y el VIN solo cuando no hay placa (es el título).
const CAMPOS_PII_TARJETA_SOAT = ['placa', 'vin'] as const;

function aTarjetaSoat(f: SoatColaItemSalida, conCompania: boolean): TarjetaSoatGestion {
  return {
    id: f.id, placa: f.placa,
    ...(f.placa ? {} : { vin: f.vin }),
    estado: f.estado,
    ...(conCompania ? { compania: f.companiaNombre } : {}),
    solicitado: f.enviadoEn, pagado: f.pagadoEn,
  };
}

// HU #13941 (AC4/AC6): la función «Consultar la gestión» de Dr. Flit PRIMERO; la frontera sigue siendo `conAlcance`.
router.post('/buscar', exigirConsultaGestionDrFlit, exigirFuncion('soat.cola.ver'), drFlitGestionLimiter, async (req: Request, res: Response) => {
  const parsed = busquedaGestionSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Datos inválidos' }); return; }
  const ctx = await contextoSoat(req.user!);
  const { items, total } = await cola(ctx, { buscar: parsed.data.valor, ...PAGINA_GESTION });
  await registrarAccesoSoat(req, { accion: 'search', filas: items.length, campos: CAMPOS_PII_TARJETA_SOAT });
  const cuerpo: ResultadoGestion<TarjetaSoatGestion> = {
    total, items: items.map((f) => aTarjetaSoat(f, !ctx.proyeccionCliente)),
  };
  res.set('Cache-Control', 'no-store');
  res.json(cuerpo);
});

/**
 * La cuota del export vive en `shared/export/cola-flito-excel.ts` y es **la MISMA que la de la cola
 * de Impuestos**: 5 por minuto y usuario para las dos juntas.
 *
 * No es una bolsa por pantalla y eso es deliberado (corrección del gate de seguridad de esta HU):
 * el recurso que se raciona no es la pantalla, es el heap de un único proceso —`sendExcel` construye
 * el workbook entero en memoria y `FLITO_COLA_EXPORT_MAX_FILAS` ya es una sola perilla por ese mismo
 * motivo—. Dos bolsas dejarían a una sesión con el doble de exports simultáneos posibles sobre el
 * presupuesto que ADR-0004 midió para cinco, y doblarían el techo de extracción de datos personales.
 * El razonamiento entero, con las cifras, está en el docstring de `exportColaLimiter`.
 *
 * Sigue siendo una bolsa APARTE de la del listado: gastar los exports no puede dejar sin paginar a
 * quien está trabajando, ni al revés. Lo que se unificó son las dos bolsas NUEVAS entre sí.
 */

/**
 * Campos del filtro de la cola, en un esquema único del que se DERIVA el del export.
 *
 * `page`, `pageSize` y `cursor` están aquí para poder RESTARLOS abajo: el `.omit()` es lo que
 * convierte `{"page": 2}` en un 400 en vez de en un parámetro ignorado en silencio, y aceptarlo
 * callando dejaría creer que se descargó «la página 2» de algo. Es el mismo mecanismo que usa el
 * export de comparendos con su `registrosQueryCampos`.
 *
 * `cursor` no lo usa esta cola —pagina por offset— y se declara igualmente: si mañana migra a
 * cursor, el export tiene que seguir rechazándolo, y el sitio donde eso se decide es este.
 */
const colaFiltrosCampos = z.object({
  estados: z.array(z.enum(ESTADOS)).optional(),
  buscar: z.string().trim().min(1).optional(),
  companias: z.array(z.number().int().positive()).optional(),
  // Épica #14821: «Concesión». Ids de cabeza y «sin concesión»; el export aplica el mismo predicado que la cola.
  concesiones: z.array(z.number().int().positive()).max(50).optional(),
  sinConcesion: z.boolean().optional(),
  organismos: z.array(z.string().trim().min(1)).optional(),
  proveedores: z.array(z.string().guid()).optional(),
  gestion: z.enum(['operaciones', 'proveedor']).optional(),
  // El mismo `yyyy-mm-dd` que exige el helper `fecha()` del listado: el valor entra en un cast a
  // `date` y no puede ser texto libre.
  solicitadoDesde: fechaSchema.optional(), solicitadoHasta: fechaSchema.optional(),
  pagadoDesde: fechaSchema.optional(), pagadoHasta: fechaSchema.optional(),
  creadoDesde: fechaSchema.optional(), creadoHasta: fechaSchema.optional(),
  estancado: z.boolean().optional(),
  // Feature #12075. **Declararlo aquí no es opcional aunque el `.xlsx` no gane columnas**: el
  // esquema del `POST /export` se DERIVA de este con `.strict()`, así que un `vigencia` no declarado
  // no sería un filtro ignorado en silencio — sería un 400 en el export en cuanto el front mande el
  // filtro que la pantalla acaba de aplicar, y el archivo dejaría de ser «lo que estoy viendo».
  vigencia: z.enum(FILTROS_VIGENCIA_COLA).optional(),
  prenda: z.enum(['si', 'no']).optional(),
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
     * Bug #12642: `true` = archivo AMPLIADO con las 13 columnas de pago y trazabilidad. Exige además
     * `soat.excel.exportar_pago` (se comprueba EN LÍNEA, abajo). Ausente o `false` = el archivo de
     * siempre, byte a byte. Solo booleano: `'sí'` es 400 por el `.strict()` del tipo, no un `true`.
     */
    incluirPago: z.boolean().optional(),
    /**
     * IGNORADO (2026-12-14, revierte la R3 de la Épica #14821): las columnas visibles deciden solo qué se ve en la
     * tabla; el archivo lleva SIEMPRE las columnas del titular y la lectura queda en `pii_access_log`. Se acepta
     * (opcional, sin efecto) para que el SPA anterior, que aún lo manda durante el despliegue, no reciba 400 por
     * el `.strict()`. Retirarlo cuando ningún cliente lo envíe.
     */
    propietario: z.boolean().optional(),
  })
  .strict();

/** Los campos que el export registra: siempre los del titular (2026-12-14), más los de pago si van. */
function camposExportSoat(incluirPago: boolean): string[] {
  return incluirPago ? [...CAMPOS_PII_SOAT_EXPORT, ...CAMPOS_COLA_EXPORT_PAGO_SOAT] : [...CAMPOS_PII_SOAT_EXPORT];
}

/** El texto del 403 cuando se pide el archivo ampliado sin la función. La pantalla lo muestra tal cual. */
const ERROR_SIN_FUNCION_PAGO = 'Tu usuario no puede exportar datos de pago y trazabilidad';

/**
 * POST /export — la cola filtrada, en un `.xlsx` (Feature #11908, HU #11909; Bug #12642: variante
 * ampliada con `incluirPago`).
 *
 * ── Por qué POST y por qué TODO el filtro va en el cuerpo ────────────────────────────────────────
 *
 * `buscar` casa contra placa, VIN, nombre y cédula del propietario (`condicionesCola`), así que el
 * filtro genérico de esta cola ES un dato personal y no puede viajar en la URL: AGENTS.md §14 lo
 * prohíbe porque una query string acaba en los logs de nginx, en el historial del navegador y en el
 * `Referer`. Y van TODOS en el cuerpo, no repartidos como en comparendos: repartir obliga a decidir
 * caso a caso qué campo es identificativo, y esa decisión se equivoca una vez y ya está publicada.
 * **No existe variante GET de este endpoint** — un `router.get` aquí devolvería la cédula a la URL
 * sin romper ningún otro test.
 *
 * ── La función: `soat.excel.exportar` (admin + proveedor de partida), no la de ver la cola ──────
 *
 * `soat.cola.ver` la tienen `auditor` y `cliente`. Un archivo con la cédula, el correo y la dirección de los
 * titulares no se le entrega a una empresa tercera (el `cliente`, Feature #11912) por el hecho de
 * que pueda ver la cola de sus propios trámites en pantalla: ver una fila con su propietario y
 * descargar el padrón entero en un fichero reenviable son dos gestos distintos. `auditor` queda
 * fuera por lo mismo, y ninguno de los dos lo pide la HU. Los dos reciben 403.
 *
 * ── Orden de la respuesta ───────────────────────────────────────────────────────────────────────
 *
 * Validar → consultar (con el tope dentro) → `await` del rastro PII → cabeceras → archivo. El rastro
 * va ANTES del primer byte (Ley 1581 art. 17): esta petición vale hasta
 * `FLITO_COLA_EXPORT_MAX_FILAS` cédulas, correos y direcciones, y perder su constancia por un fallo
 * a mitad del archivo no es aceptable. `Cache-Control: no-store` antes de `sendExcel` porque lo que
 * sale no se guarda en ningún intermedio.
 *
 * ── `incluirPago` (Bug #12642): una segunda función, comprobada EN LÍNEA ─────────────────────────
 *
 * El archivo ampliado lleva lo que FLITO paga y a quién, y eso no se le entrega a un proveedor por el
 * hecho de poder bajar la cola. La guarda va DENTRO del handler —como `[_forzarContinuar]` en
 * trámites— porque solo aplica a una rama del cuerpo; `exigirFuncion` a nivel de ruta obligaría a
 * todos a tener la función nueva para bajar el archivo de siempre. Se decide ANTES de tocar la base y
 * antes del rastro: quien no puede no deja `accion: 'export'` en el `pii_access_log` (no se llevó
 * nada) — el intento denegado lo registra `tieneFuncion` en la bitácora de permisos, que es la suya.
 */
router.post('/export', exigirFuncion('soat.excel.exportar'), exportColaLimiter, async (req: Request, res: Response) => {
  const parsed = exportSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Filtro inválido', details: parsed.error.flatten() });
    return;
  }
  // `propietario` se descarta: el archivo lleva siempre el titular (ver el comentario del schema).
  const { incluirPago = false, propietario: _ignorado, ...filtros } = parsed.data;
  if (incluirPago && !(await tieneFuncion(req, 'soat.excel.exportar_pago'))) {
    res.status(403).json({ error: ERROR_SIN_FUNCION_PAGO });
    return;
  }
  const ctx = await contextoSoat(req.user!);

  try {
    // Aquí se decide el 422: si el filtro se pasa del tope, esto lanza y no hay filas que escribir.
    const filas = await construirFilasExportSoat(ctx, filtros, { incluirPago, propietario: true });

    // `filas` = las REALMENTE entregadas. No el tope, no lo pedido: el registro tiene que decir qué
    // se llevó alguien, y un número inflado ensucia el dato con el que se recalibra el tope.
    // Ampliado (Bug #12642): los campos de pago se suman a la lista y `resultado=ampliado` marca la
    // línea, de modo que un lector del registro sepa qué versión salió sin contar campos.
    await registrarAccesoSoat(req, {
      accion: 'export',
      campos: camposExportSoat(incluirPago),
      filas: filas.length,
      ...(incluirPago ? { resultado: RESULTADO_EXPORT_AMPLIADO } : {}),
    });

    res.set('Cache-Control', 'no-store');
    await sendExcel(res, nombreArchivoExportSoat(), columnasColaExport('soat', incluirPago, true), filas);
  } catch (e) {
    // Si el fallo llega con la respuesta ya empezada —el archivo se estaba escribiendo—, responder
    // reventaría con ERR_HTTP_HEADERS_SENT y taparía la causa real. Se relanza al manejador global,
    // que sabe cerrar una respuesta a medias.
    if (res.headersSent) throw e;

    if (e instanceof ExportColaDemasiadoGrandeError) {
      // **El export que choca con el tope también deja rastro**, y no por simetría: la consulta ya
      // CORRIÓ —`tope + 1` filas con su cédula entraron en el proceso— y lo único que no ocurrió es
      // la entrega. Sin esta línea, el `pii_access_log` quedaría amputado justo en la cola que
      // ADR-0004 promete mirar para recalibrar el tope: concluiría que casi nadie se le acerca
      // precisamente porque los que lo pasan son invisibles.
      //
      // `accion: 'search'` y no `'export'`: no se exportó nada, y contarlo como export estropearía
      // los agregados de `/api/privacy/pii-access/stats`. `filas: 0` es literal, y el conteo real ni
      // se sabe ni se sabrá —el `tope + 1` existe para no calcularlo—, así que esta fila tampoco
      // revela cuántos SOAT tiene el filtro.
      await registrarAccesoSoat(req, {
        accion: 'search',
        campos: camposExportSoat(false),
        filas: 0,
        resultado: e.codigo,
      });
      // El 422 se emite AQUÍ y no en `handleError`: `SoatError` solo lleva `status` + `message` y su
      // manejador responde `{ error }` sin `codigo`. La pantalla decide por `codigo` —«acota el
      // filtro» frente a «revisa lo que escribiste»— y colgarlo de `SoatError` obligaría a cambiar
      // el sobre de error de todos los demás endpoints del módulo para servir a este.
      res.status(e.status).json({ error: e.message, codigo: e.codigo });
      return;
    }

    handleError(res, e);
  }
});

/**
 * POST /soportes/zip — los comprobantes de los SOAT marcados, en un ZIP (HU #11910, AC2).
 *
 * ── Sin `tipos` en el cuerpo, y es una decisión ──────────────────────────────────────────────────
 *
 * Esta superficie tiene UN solo tipo: el comprobante que sube el gestor (`factura_soat`). Un campo
 * `tipos` con un único valor posible sería una perilla que solo puede estar en una posición, y
 * mañana alguien la usaría para pedir otra cosa. Las otras dos rutas sí lo llevan porque allí el
 * usuario elige.
 *
 * ── El PSE de conciliación NO puede salir por aquí, y no hace falta un filtro que lo diga ────────
 *
 * El comprobante del pago PSE cuelga de `conciliacion_boleta_id`, y el CHECK
 * `flito_soportes_factura_excluyente_chk` obliga a que entonces `soat_id` sea NULL. Una consulta
 * `where soat_id IN (…) AND tipo = 'factura_soat'` no puede devolverlo ni por el ancla ni por el
 * tipo. Añadir un `NOT tipo = 'comprobante_pse'` defensivo sugeriría que el ancla no basta —y quien
 * lo leyera podría quitar el otro—; lo que sí hay es un test que fija las dos garantías.
 *
 * ── La función: `soat.soportes.descargar`, no la de ver ──────────────────────────────────────────
 *
 * `soat.solicitud.ver_soportes` la tienen `auditor` y `cliente`; ver no es descargar en lote. El
 * AC7 (HU #11910) dice expresamente que auditoría no descarga: recibe 403 porque no tiene esta
 * función. Desde la HU #12815 (Épica #12810) el canal Cliente SÍ alcanza esta ruta —el montaje
 * de SOAT está abierto al enlace `compania` (HU #12875)— pero solo con la función marcada a su rol; sin ella, 403 aquí. Lo que
 * le llega está acotado dos veces en el servicio: su compañía (`condicionesCola`, rama
 * `acotadoACompania`: todo rol de enlace `compania`, no el literal `cliente`) y solo SOAT `pagado`
 * (`registrosZipSoat`), la misma regla de la póliza que aplica `TIPOS_SOPORTE_VISIBLES_CLIENTE`.
 *
 * ── El orden de la respuesta ─────────────────────────────────────────────────────────────────────
 *
 * Validar → tope de registros → frontera por LOTE → resolver entradas (409/422 aquí) → rastro PII y
 * bitácora → cabeceras y archivo. El 409 del AC6 depende entero de que las cabeceras no se hayan
 * escrito todavía; el molde del que sale esta ruta hacía `pipe` antes del bucle y por eso entregaba
 * un ZIP vacío de 22 bytes. Y es el mismo orden el que permite que las cifras del aviso parcial
 * (`X-Soportes-*`) quepan en la cabecera: `entradas` ya está resuelto antes del primer byte.
 *
 * Va declarada antes de `/:id` por costumbre del router.
 */
const zipSoportesSchema = z.object({
  // Sin `.max()`: el tope se comprueba con `comprobarTopeRegistrosZip`, que responde con
  // `codigo` propio. Un `.max()` aquí daría un 400 de Zod indistinguible de un cuerpo roto.
  ids: z.array(z.string().guid()).min(1),
}).strict();

router.post('/soportes/zip', exigirFuncion('soat.soportes.descargar'), zipSoportesLimiter, async (req: Request, res: Response) => {
  const parsed = zipSoportesSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Datos inválidos', details: parsed.error.flatten() });
    return;
  }
  const ctx = await contextoSoat(req.user!);

  try {
    comprobarTopeRegistrosZip(parsed.data.ids);
    const registros = await registrosZipSoat(parsed.data.ids, ctx);
    const entradas = await resolverEntradasZip(registros, [TipoSoporteZip.FACTURA_SOAT]);

    // El rastro va ANTES del primer byte: la placa de cada registro sale en el nombre de su entrada
    // y los documentos llevan dentro el nombre y el documento del titular. Una vez empezado el
    // archivo ya no hay forma de anotar nada con la certeza de que se llegó a anotar.
    //
    // `filas` = las entradas RESUELTAS, no los ids pedidos. Los ids que la frontera dejó fuera no se
    // cuentan aquí ni en ninguna parte: ese número es un oráculo de pertenencia.
    await registrarAccesoSoat(req, {
      accion: 'export',
      archivo: 'zip_soportes',
      campos: CAMPOS_PII_ZIP_SOPORTES,
      filas: entradas.length,
    });
    await audit(req, {
      action: 'export', resource: 'flito_soat',
      detail: `Descarga zip de comprobantes SOAT: ${entradas.length} documento(s)`,
    });

    await emitirZipSoportes(res, entradas);
  } catch (e) {
    // Con la respuesta ya empezada, responder reventaría con ERR_HTTP_HEADERS_SENT y taparía la
    // causa real: se relanza al manejador global, que sabe cerrar una respuesta a medias.
    if (res.headersSent) throw e;
    // UN solo `instanceof` para los tres desenlaces del ZIP: con uno por clase, añadir un código
    // nuevo y olvidarse en una de las tres rutas lo devuelve a la rama genérica —sin `codigo`— y la
    // pantalla enseña «avisa a soporte». Ya pasó con el tope de registros.
    if (e instanceof ZipError) {
      res.status(e.status).json({ error: e.message, codigo: e.codigo });
      return;
    }
    handleError(res, e);
  }
});

// GET /facetas — valores disponibles para los filtros, acotados a lo que el usuario puede ver.
// Va antes de `/:id` para que «facetas» no se interprete como un identificador.
router.get('/facetas', exigirFuncion('soat.cola.filtrar'), async (req: Request, res: Response) => {
  res.json(await facetasCola(await contextoSoat(req.user!)));
});

/**
 * Un `:id` que ni siquiera tiene forma de uuid es un 404, y se decide ANTES de consultar.
 *
 * ── Por qué lo trae la HU #12080, que va de otra cosa ───────────────────────────────────────────
 *
 * `GET /:id` casa cualquier segmento, incluido uno que no sea un identificador. Mientras existió
 * `GET /causales-rechazo` en el router del canal —montado ANTES que este en `app.ts`— aquella ruta
 * ganaba y la cuestión no se planteaba. Al retirarla, esa URL cae aquí con
 * `id = 'causales-rechazo'`, y sin esta guarda el `WHERE id = 'causales-rechazo'` contra una columna
 * `uuid` muere con `22P02 invalid input syntax` → **500**. Un cliente viejo que siga pidiendo el
 * catálogo recibiría un error del servidor en vez de «eso ya no está».
 *
 * Se comprueba la FORMA y no se intenta nada más: no es una validación de negocio ni una
 * autorización —esas siguen donde estaban, en `buscarConAcceso`—, es la traducción del único caso en
 * que la base no puede ni empezar a buscar. Y no dice «formato inválido»: dice 404, el mismo cuerpo
 * que un uuid que no existe, porque distinguirlos le contaría a quien sondea qué forma tienen los
 * identificadores de este sistema.
 *
 * ── QUÉ forma, exactamente: es más ESTRECHA que el parser de PostgreSQL ─────────────────────────
 *
 * Acepta la forma CANÓNICA y solo esa: 32 dígitos hexadecimales en cinco grupos separados por
 * guiones (`8-4-4-4-12`), indistinta a mayúsculas. PostgreSQL admite además otras escrituras del
 * MISMO valor —medido: `7c000000000040008000000000012a01` sin guiones, y el mismo entre llaves, los
 * lee sin quejarse—, y esas dos aquí pasan de ser una lectura real a un 404.
 *
 * Es una desviación consciente, no un descuido, y se deja así a propósito: **todo id que un llamador
 * puede tener salió antes de este mismo API**, que los emite siempre canónicos (`uuid()` de Drizzle y
 * los uuid del propio Postgres), así que no hay consumidor conocido de las otras dos formas —solo
 * llegarían escritas a mano—. Si algún día apareciera uno legítimo, la corrección es NORMALIZAR antes
 * de comparar, no relajar la comprobación; este párrafo existe para que esa diferencia conste como
 * conocida y no se descubra como sorpresa.
 *
 * Vale también para el resto de rutas con `:id`, que hoy siguen dando 500 con un segmento no-uuid.
 * NO se les añade aquí: es deuda PREEXISTENTE que esta HU no introduce, y ampliarla sería tocar diez
 * rutas fuera de su alcance. Queda dicho para que se corrija con dueño.
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// GET /:id — detalle (404-no-403 para el gestor ajeno)
router.get('/:id', exigirFuncion('soat.solicitud.ver'), async (req: Request, res: Response) => {
  if (!UUID_RE.test(req.params.id)) { res.status(404).json({ error: 'El SOAT no existe' }); return; }
  const ctx = await contextoSoat(req.user!);
  const d = await detalle(req.params.id, ctx);
  // El 404 NO se registra, y la diferencia importa: un id que no existe —o que está fuera de la
  // frontera— no entregó datos de nadie. Anotarlo llenaría el registro de accesos que no ocurrieron.
  if (!d) { res.status(404).json({ error: 'El SOAT no existe' }); return; }
  // La declaración sigue a lo que la respuesta LLEVA, no al tipo de la ruta (HU #11966): una fila del
  // canal Cliente entrega además el titular partido, su contacto y su domicilio (`propietarioCanal`),
  // y una de trámite no gana ni una clave. Mirar `d.propietarioCanal` y no `origen` ata las dos
  // cosas: si mañana esa clave dejara de emitirse, el registro dejaría de declararla solo.
  await registrarAccesoSoat(req, {
    accion: 'read', soatId: req.params.id, filas: 1,
    ...(d.propietarioCanal ? { campos: CAMPOS_PII_SOAT_DETALLE_CANAL } : {}),
  });
  res.json(d);
});

// GET /:id/historial — cambios de estado, del más reciente al más antiguo.
//
// La frontera y la proyección se resuelven juntas, en `historialConAcceso()`, y no aquí: la
// respuesta se recorta según el ORIGEN del SOAT —un dato que el DTO del detalle no emite— así que
// partir la decisión entre la ruta y el servicio obligaba a publicarlo. `null` es el 404-no-403 de
// siempre: sin ese paso, un proveedor podría leer la historia de un SOAT de otro consultando su id.
//
// Al `cliente` se le sirve la línea de tiempo SIN el empleado que la movió (dato personal de un
// trabajador) y SIN el motivo (texto libre escrito para lectores internos, que además arrastraba el
// importe pagado y el uuid del proveedor); al GESTOR de una solicitud del canal, sin el empleado de
// la compañía que la radicó. El porqué de cada recorte, en `OpcionesHistorial`.
router.get('/:id/historial', exigirFuncion('soat.solicitud.ver_historial'), async (req: Request, res: Response) => {
  const items = await historialConAcceso(req.params.id, await contextoSoat(req.user!));
  if (!items) { res.status(404).json({ error: 'El SOAT no existe' }); return; }
  res.json(items);
});

/**
 * GET /:id/soportes — los comprobantes cargados de este SOAT, con su enlace firmado.
 *
 * Quien mira un SOAT pagado quiere ver la factura que lo pagó sin salir del detalle: hasta ahora
 * el archivo se cargaba desde aquí y solo se podía consultar desde el reporte de costos, al que
 * el gestor del proveedor ni siquiera entra.
 *
 * Pasa por `detalle()` antes de leer los soportes, por lo mismo que el historial: es ese paso el
 * que aplica la frontera del gestor, y sin él un proveedor podría leer los documentos de un SOAT
 * ajeno consultando su id.
 *
 * **El rol viaja a la consulta, y no es decoración (HU #11678, AC5).** `detalle()` resuelve la
 * PERTENENCIA —de quién es este SOAT— pero solo para el gestor: `buscarConAcceso` no filtra nada
 * cuando el rol es `auditor`. Desde que esta lista incluye el comprobante del pago PSE de la boleta,
 * eso son dos preguntas distintas: «¿es tuyo este SOAT?» la responde `detalle()`, y «¿tienes derecho
 * a ESTE bloque?» la responde `soportesDeSoat` con el rol. Auditoría sigue viendo todo lo demás.
 *
 * **Y desde la HU #11916 viaja también el ESTADO, que es la tercera pregunta** («¿ya hay algo que
 * enseñar?»): para el `cliente`, la póliza solo sale con el SOAT en `pagado` (AC2/AC3). El estado
 * sale del detalle que acaba de autorizar el acceso y no de una segunda lectura: son el mismo hecho,
 * y dos lecturas podrían discrepar entre sí. Esta ruta sirve al canal Cliente porque el montaje de
 * SOAT está declarado con `conAlcance('soat', …)` (HU #12875), y el archivo se descarga por `GET /api/files?…`, que es público y va firmado.
 */
router.get('/:id/soportes', exigirFuncion('soat.solicitud.ver_soportes'), async (req: Request, res: Response) => {
  const ctx = await contextoSoat(req.user!);
  const d = await detalle(req.params.id, ctx);
  if (!d) { res.status(404).json({ error: 'El SOAT no existe' }); return; }
  // Sin caché: una factura cargada hace un minuto tiene que salir sin recargar la pantalla.
  res.set('Cache-Control', 'no-store');
  const soportes = await soportesDeSoat(req.params.id, { rol: ctx.role, proyeccionCliente: ctx.proyeccionCliente, estadoSoat: d.estado });
  // Épica #14783: sin enlace, cada soporte trae su bloque `cambio` (Reemplazar/Eliminar); un enlace ve lo de siempre.
  res.json(req.frontera?.enlace === 'ninguno' ? await conCambioSoportes(soportes) : soportes);
});

// POST /enviar — Pendiente → En adquisición, atómico (CA-04). Solo Operaciones.
//
// Hay que nombrar un destino, y solo uno: un proveedor, o Operaciones. El proveedor se volvió
// obligatorio en la HU #10979 porque omitirlo dejaba el SOAT en la cola de nadie y sin ANS con el
// que medirlo. Ese riesgo sigue vigente, así que la contingencia (HU #11152) no relaja la regla:
// añade el otro destino, también explícito. Marcar los dos —o ninguno— es un 400, porque un envío
// sin dueño claro es justo lo que ninguna de las dos HU quiere.
const enviarSchema = z.object({
  ids: z.array(z.string().guid()).min(1),
  proveedorSoatId: z.string().guid().optional(),
  gestionOperaciones: z.boolean().optional(),
}).refine(
  (d) => Boolean(d.proveedorSoatId) !== Boolean(d.gestionOperaciones),
  { message: 'Elige el proveedor al que se envía, o marca que lo gestiona Operaciones. Una de las dos, no ambas.' },
);
router.post('/enviar', exigirFuncion('soat.solicitud.enviar'), async (req: Request, res: Response) => {
  const parsed = enviarSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Datos inválidos', details: parsed.error.flatten() }); return; }
  const { ids, proveedorSoatId, gestionOperaciones } = parsed.data;
  const ctx = await contextoSoat(req.user!);
  let resultado;
  try { resultado = await enviarAlGestor(ids, ctx, { proveedorSoatId, gestionOperaciones }); } catch (e) { handleError(res, e); return; }
  if (resultado.enviados.length > 0) {
    const destino = gestionOperaciones ? 'gestión de Operaciones' : `proveedor ${proveedorSoatId}`;
    await audit(req, { action: 'update', resource: 'flito_soat', resourceId: resultado.enviados.join(','), detail: `Enviados a ${destino}: ${resultado.enviados.length} (pendiente→en_adquisicion)` });
  }
  res.json(resultado);
});

const motivoSchema = z.object({ motivo: z.string().min(1, 'El motivo es obligatorio') });

// POST /:id/rechazar — rechazo del proveedor (CA-08). Operaciones o gestor.
router.post('/:id/rechazar', exigirFuncion('soat.solicitud.rechazar'), async (req: Request, res: Response) => {
  const parsed = motivoSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'El motivo es obligatorio' }); return; }
  try {
    const ctx = await contextoSoat(req.user!);
    const soat = await rechazar(req.params.id, parsed.data.motivo, ctx);
    await audit(req, { action: 'update', resource: 'flito_soat', resourceId: soat.id, detail: `Rechazo: ${parsed.data.motivo.trim()}` });
    await responderDetalle(res, ctx, soat);
  } catch (e) { handleError(res, e); }
});

// POST /:id/reactivar — Rechazado → Pendiente (CA-08). Solo Operaciones.
router.post('/:id/reactivar', exigirFuncion('soat.solicitud.reactivar'), async (req: Request, res: Response) => {
  const parsed = motivoSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'El motivo es obligatorio' }); return; }
  try {
    const ctx = await contextoSoat(req.user!);
    const soat = await reactivar(req.params.id, parsed.data.motivo, ctx);
    await audit(req, { action: 'update', resource: 'flito_soat', resourceId: soat.id, detail: `Reactivación (rechazado→pendiente): ${parsed.data.motivo.trim()}` });
    await responderDetalle(res, ctx, soat);
  } catch (e) { handleError(res, e); }
});

// POST /:id/reversar — reversa manual (RN-06). Solo Operaciones. Épica #14783 (ADR-0052, decisión 2): motivo opcional;
// desde `pagado` retira las facturas a evidencia. Sin `confirmarIrreversible`: el SOAT no se envía a FLIT (`strict`).
//
// Este `z.enum` y la lista `ESTADOS` de arriba responden dos preguntas distintas —«a qué estados se
// puede REVERSAR» y «por qué estados se puede FILTRAR»— y por eso siguen escritos por separado
// aunque hoy enumeren lo mismo. Coincidían ya antes de la HU #12080: aquella lista tenía los dos
// estados del canal Cliente y esta no, porque el ADR-0008 §8 prohibía `pendiente_revision` como
// destino. Al retirarse esos estados la diferencia se evapora, pero fundirlos en una constante
// compartida ataría las dos reglas: el día que un estado nuevo sea filtrable y no reversable —que es
// exactamente el caso que acabamos de vivir—, sería otra vez un destino abierto sin que nadie lo
// decidiera.
const reversarSchema = z.object({
  estadoDestino: z.enum([EstadoSoat.PENDIENTE, EstadoSoat.SOLICITADO, EstadoSoat.PAGADO, EstadoSoat.CON_NOVEDAD]),
  motivo: z.string().trim().max(MOTIVO_CAMBIO_SOPORTE_MAX).optional(),
}).strict();
router.post('/:id/reversar', exigirFuncion('soat.solicitud.reversar'), async (req: Request, res: Response) => {
  const parsed = reversarSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Datos inválidos', details: parsed.error.flatten() }); return; }
  try {
    const ctx = await contextoSoat(req.user!);
    const { estadoDestino, motivo } = parsed.data;
    const soat = await reversar(req.params.id, estadoDestino, motivo || null, ctx);
    await audit(req, { action: 'update', resource: 'flito_soat', resourceId: soat.id, detail: textoConMotivo(`Reversa → ${estadoDestino}`, motivo) });
    await responderDetalle(res, ctx, soat);
  } catch (e) {
    // Bug #14815: lo cobrado de la bolsa cayó en un periodo cerrado → no se reversa (nada se escribió).
    if (e instanceof PeriodoCerradoError) { res.status(409).json(cuerpoPeriodoCerrado(e)); return; }
    handleError(res, e);
  }
});

// POST /:id/proveedor — cambio de proveedor (RN-05). Solo Operaciones.
const cambiarProveedorSchema = z.object({ proveedorSoatId: z.string().guid(), motivo: z.string().min(1) });
router.post('/:id/proveedor', exigirFuncion('soat.proveedor.cambiar'), async (req: Request, res: Response) => {
  const parsed = cambiarProveedorSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Datos inválidos', details: parsed.error.flatten() }); return; }
  try {
    const ctx = await contextoSoat(req.user!);
    const { soat, anterior } = await cambiarProveedor(req.params.id, parsed.data.proveedorSoatId, parsed.data.motivo, ctx);
    await audit(req, { action: 'update', resource: 'flito_soat', resourceId: soat.id, detail: `Cambio de proveedor ${anterior ?? '—'} → ${parsed.data.proveedorSoatId}: ${parsed.data.motivo.trim()}` });
    await responderDetalle(res, ctx, soat);
  } catch (e) { handleError(res, e); }
});

// POST /:id/asumir-operaciones y POST /:id/devolver-gestor — traspaso de gestión por contingencia
// (HU #11153). Solo Operaciones, motivo ≥5 como en la reversa: es la misma clase de decisión, una
// excepción que alguien tendrá que poder explicar después.
//
// Son el ÚNICO camino sancionado para la contingencia sobre un SOAT ya enviado. `/:id/proveedor`
// sigue prohibiendo el salto de proveedor a proveedor En adquisición (RN-05) y no se toca: aquello
// reasigna entre terceros, esto retira el caso de los terceros.
const traspasoSchema = z.object({
  motivo: z.string().min(5, 'El traspaso de gestión exige un motivo que explique el porqué'),
});
router.post('/:id/asumir-operaciones', exigirFuncion('soat.solicitud.asumir'), async (req: Request, res: Response) => {
  const parsed = traspasoSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Datos inválidos', details: parsed.error.flatten() }); return; }
  try {
    const ctx = await contextoSoat(req.user!);
    const soat = await asumirEnOperaciones(req.params.id, parsed.data.motivo, ctx);
    await audit(req, { action: 'update', resource: 'flito_soat', resourceId: soat.id, detail: `Gestión asumida por Operaciones (proveedor de origen ${soat.proveedorSoatId ?? '—'}): ${parsed.data.motivo.trim()}` });
    await responderDetalle(res, ctx, soat);
  } catch (e) { handleError(res, e); }
});

const devolverSchema = traspasoSchema.extend({ proveedorSoatId: z.string().guid() });
router.post('/:id/devolver-gestor', exigirFuncion('soat.solicitud.devolver'), async (req: Request, res: Response) => {
  const parsed = devolverSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Datos inválidos', details: parsed.error.flatten() }); return; }
  try {
    const ctx = await contextoSoat(req.user!);
    const soat = await devolverAlGestor(req.params.id, parsed.data.proveedorSoatId, parsed.data.motivo, ctx);
    await audit(req, { action: 'update', resource: 'flito_soat', resourceId: soat.id, detail: `Gestión devuelta al proveedor ${parsed.data.proveedorSoatId}: ${parsed.data.motivo.trim()}` });
    await responderDetalle(res, ctx, soat);
  } catch (e) { handleError(res, e); }
});

// POST /:id/factura — carga de UNA factura de un SOAT puntual. Única vía a Pagado (RN-03).
// Operaciones o el gestor del proveedor. Campo de archivo: "archivo". Campos opcionales del PDF
// cifrado (Bug #14569): "contrasena", y "usarNombreComoClave" true o false, que sin clave escrita
// prueba el nombre del archivo como contraseña. Cada uno con su limitador, puesto tras multer
// porque solo cuentan las peticiones que los traen y esos campos vienen en el body.
router.post('/:id/factura', exigirFuncion('soat.comprobante.cargar'), upload.single('archivo'), soatPdfContrasenaLimiter, soatPdfNombreClaveLimiter, async (req: Request, res: Response) => {
  if (!req.file) { res.status(400).json({ error: 'Falta el archivo de la factura' }); return; }
  const porNombre = flagNombre(req.body?.usarNombreComoClave);
  if (porNombre === null) { res.status(400).json({ error: 'usarNombreComoClave inválido' }); return; }
  const bruta: unknown = req.body?.contrasena;
  const clave = bruta === undefined || bruta === '' ? undefined : contrasenaSchema.safeParse(bruta);
  if (clave && !clave.success) { res.status(400).json({ error: 'Contraseña inválida' }); return; }
  try {
    const ctx = await contextoSoat(req.user!);
    const d = await cargarFactura(req.params.id, aArchivo(req.file, clave?.data, porNombre), ctx);
    await audit(req, { action: 'upload', resource: 'flito_soat', resourceId: req.params.id, detail: `Carga de factura SOAT: ${req.file.originalname}` });
    res.json(d ?? { id: req.params.id });
  } catch (e) { handleError(res, e); }
});

// POST /facturas — carga MASIVA (varios archivos o un ZIP). El OCR enruta cada comprobante a un SOAT
// en adquisición; los que cruzan y superan el umbral se pagan, el resto va a revisión (CA-06).
// Campo opcional "contrasenas" (Bug #14569): arreglo JSON por posición, mismo largo que "archivos".
// Limitador después de multer por la misma razón que en `POST /:id/factura`.
// Campo opcional "nombresComoClave" (punto 10): arreglo JSON de booleanos por posición, mismo largo
// que "archivos" (como "contrasenas"). En la posición i: clave escrita no vacía → esa (prioridad);
// si no y `true` → se prueba el nombre del archivo; si no → hoy. Un ZIP no pasa la marca a sus
// entradas (las cifradas van a `protegidos`) y la petición tiene un tope de variantes probadas.
router.post('/facturas', exigirFuncion('soat.masiva.cargar'), upload.array('archivos', CARGA_MASIVA_ARCHIVOS_POR_PETICION), soatPdfContrasenaLimiter, soatPdfNombreClaveLimiter, async (req: Request, res: Response) => {
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (files.length === 0) { res.status(400).json({ error: 'No se adjuntó ningún archivo' }); return; }
  const claves = contrasenasDe(req.body?.contrasenas, files.length);
  if (!claves) { res.status(400).json({ error: 'Contraseñas inválidas' }); return; }
  const porNombre = nombresComoClaveDe(req.body?.nombresComoClave, files.length);
  if (!porNombre) { res.status(400).json({ error: 'nombresComoClave inválido' }); return; }
  try {
    const ctx = await contextoSoat(req.user!);
    const resultado = await cargarFacturasMasivo(files.map((f, i) => aArchivo(f, claves[i], porNombre[i])), ctx);
    await audit(req, { action: 'upload', resource: 'flito_soat', detail: `Carga masiva SOAT: ${resultado.pagados.length} pagados, ${resultado.enRevision.length} en revisión, ${resultado.duplicados.length} duplicados, ${resultado.noAsociados.length} sin asociar, ${resultado.protegidos.length} protegidos` });
    res.json(resultado);
  } catch (e) { handleError(res, e); }
});

export default router;
