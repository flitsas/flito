// Épica #15021, N2 (delta `docs/diseno/epica-15021-n2-b3u-delta.md` §2 y §3; diseño §3.9–§3.11 y §7.3) — la API de FLIT,
// `/api/flito/logistica/flit`: «En camino», las recepciones (con sesión y por correo), «En FLIT», los mensajeros para
// programar, programar entrega, salida externa, aplicar tarifa y «La transportadora entregó». «Anular programación» no
// tiene ruta nueva: es `POST /api/flito/logistica/traslados/:id/anular` (G13).
//
// La ruta valida (Zod `.strict()`) y traduce a HTTP; la lógica vive en los servicios de N2
// (`flito-logistica-flit.service.ts` y `flito-logistica-tramos-auto.service.ts`). Tipos del contrato:
// `@operaciones/shared-types` (`flito-logistica-tramos.ts`). Guardas y Zod son los de F0 (contract-first).
//
// Montaje (app.ts): `conAlcance('logistica', …)`, ANTES del router principal de logística (su `GET /:id` capturaría
// `/flit`).
// Guardas (§3). La función va EN LA MISMA LÍNEA del `router.<verbo>`: así la lee el inventario de permisos.
//   · `soloSinEnlaceOProveedor()`: «En camino», «En FLIT», los mensajeros y programar. El proveedor, solo lo suyo (en
//     el servicio); la compañía, fuera.
//   · `soloSinEnlace()`: las recepciones, la salida externa, aplicar tarifa y «La transportadora entregó» (personal de
//     FLIT).
//   · Funciones: `logistica.consola.ver` (lecturas), `logistica.flit.recibir` (recepciones; 0368, solo `admin`),
//     `logistica.traslado.registrar` (mensajeros, programar, salida externa y aplicar tarifa) y
//     `logistica.actas.entregar` («La transportadora entregó»).
// Escrituras: su limitador y `Idempotency-Key` (`conIdempotencia`: la clave se prefija con el usuario y la ruta,
// ADR-0030 §10; un error no se guarda y el reintento vuelve a validar). Las lecturas responden `Cache-Control: no-store`.
// PII (reglas 14 y 16): en la URL solo uuid o el id entero interno de la compañía; las llaves y los ids van en el body. La
// firma del tercero es biométrica: nunca va a logs ni a `audit()`. «En FLIT» proyecta la dirección de la ficha de la
// compañía (personal en `clients.pii.ts`): su lectura queda en `pii_access_log` (R7).
// `guardar: true` en la dirección (programar, paquetería) agrega a la libreta: exige `logistica.direcciones.gestionar`,
// que se pregunta en el handler (`tieneFuncion`, con su bitácora de denegados), no como guarda de ruta.
// Errores: `{ error, codigo?, detalle? }` (`ErrorFlitDto`); validación → 400 `DATOS_INVALIDOS` con `campo`.
import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  CODIGOS_ERROR_FLIT, LIMITES_TRAMOS_FLIT as L, RE_CLAVE_DOCUMENTO,
  type AplicarTarifaCuerpo, type DireccionEntregaCuerpo, type ProgramarEntregaCuerpo, type RecepcionCorreoCuerpo,
  type RecibirEnFlitCuerpo, type SalidaExternaCuerpo,
} from '@operaciones/shared-types';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion, tieneFuncion } from '../../shared/middleware/exigir-funcion.js';
import { alcanceDe, soloSinEnlace, soloSinEnlaceOProveedor } from '../../shared/middleware/frontera-enlace.js';
import { LogisticaError, type LogisticaCtx } from './flito-logistica.base.js';
import { buscarIdempotencia, guardarIdempotencia } from './flito-logistica.idempotencia.js';
import { FIRMA_MAX_BYTES } from './flito-logistica.imagen.js';
import { trasladoCicloLimiter, trasladoRegistrarLimiter } from './flito-logistica.limitadores.js';
import { direccionEntregaCuerpoSchema } from './flito-logistica-direcciones.validacion.js';
import {
  aplicarTarifa, enCamino, enFlit, entregadoPorTransportadora, mensajerosParaProgramar, recibirDeMensajero,
  registrarLecturaEnCamino, registrarLecturaEnFlit,
} from './flito-logistica-flit.service.js';
import { programarEntrega, recibirPorCorreo, registrarSalidaExterna } from './flito-logistica-tramos-auto.service.js';
import { CompaniaNoEncontradaTrasladoError, TrasladoNoEncontradoError } from './flito-logistica-traslados.errors.js';

const router = Router();
router.use(authMiddleware);

// ── Respuestas ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** El contexto de los servicios (el mismo que arma el router general): sin operar ajenas, con el alcance resuelto. */
async function ctxDe(req: Request): Promise<LogisticaCtx> {
  const { sub, username, role } = req.user!;
  return { userId: sub, username, role, operaAjenas: false, alcance: await alcanceDe(req), req };
}

/**
 * Agregar a la libreta al programar o en la paquetería (B4, P1): sin `logistica.direcciones.gestionar`, 403 antes de
 * crear nada. Sin `codigo` (no hay uno de FLIT para esto; la UI usa su copy de permiso): el cuerpo es el `{ error }`
 * del 403 de hoy.
 */
class GuardarDireccionNoPermitidoError extends LogisticaError {
  constructor() { super('No tienes permiso para guardar direcciones en la libreta de la compañía', 403); }
}

// La función la pide cada ruta EN LÍNEA (`puedeGuardar`): el inventario de guardas mide un `tieneFuncion` por ruta
// (`[guardarDireccion]` en programar y en la paquetería). Solo se consulta con `guardar: true`.
async function exigirGuardarDireccion(direccion: DireccionEntregaCuerpo, puedeGuardar: () => Promise<boolean>): Promise<void> {
  if (!direccion || !('libre' in direccion) || !direccion.guardar) return;
  if (!(await puedeGuardar())) throw new GuardarDireccionNoPermitidoError();
}

/** `LogisticaError` → su estado con `{ error, codigo?, detalle? }` (la forma de hoy del módulo). */
function responderError(res: Response, e: LogisticaError): void {
  res.status(e.status).json({ error: e.message, ...(e.codigo ? { codigo: e.codigo } : {}), ...(e.extra ? { detalle: e.extra } : {}) });
}

/** Lecturas: `LogisticaError` a su estado; lo demás sigue al errorHandler (500 sin traza). */
async function ejecutar<T>(res: Response, next: NextFunction, fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof LogisticaError) responderError(res, e);
    else next(e);
    return undefined;
  }
}

/**
 * Escrituras con `Idempotency-Key` (`flito_logistica_idempotencia`, mismo patrón que la recogida): con la cabecera, la
 * réplica devuelve la respuesta guardada sin re-ejecutar. La clave se prefija con el usuario y la ruta (ADR-0030 §10).
 * Un error no se guarda. Si el servicio encola un aviso con push, patea el despacho DENTRO de `run` y tras su commit: la
 * réplica no patea (el barrido de 60 s lo cubre).
 */
async function conIdempotencia(
  req: Request, res: Response, next: NextFunction, ruta: string,
  run: () => Promise<{ status: number; body: unknown }>,
): Promise<void> {
  try {
    const cabecera = req.header('Idempotency-Key') || undefined;
    const key = cabecera ? `${req.user!.sub}:${ruta}:${cabecera}` : undefined;
    if (key) {
      const prev = await buscarIdempotencia(key);
      if (prev) { res.status(prev.status).json(prev.body); return; }
    }
    const r = await run();
    if (key) await guardarIdempotencia(key, r.status, r.body);
    res.status(r.status).json(r.body);
  } catch (e) {
    if (e instanceof LogisticaError) responderError(res, e);
    else next(e);
  }
}

/**
 * 400 de forma: el primer problema, en una frase, y el campo (`porCompania.0.costo`). Un campo que el contrato no
 * admite (`.strict()`) se nombra en español y `campo` apunta a él; un cuerpo que no es un objeto JSON, `campo: ''`.
 */
function responder400(res: Response, error: z.ZodError): void {
  const f = error.issues[0];
  const codigo = CODIGOS_ERROR_FLIT.DATOS_INVALIDOS;
  if (f?.code === 'unrecognized_keys') {
    res.status(400).json({ error: `Campo no admitido: ${f.keys.join(', ')}`, codigo, campo: [...f.path, f.keys[0]].join('.') });
    return;
  }
  if (f?.code === 'invalid_type' && f.path.length === 0) {
    res.status(400).json({ error: 'El cuerpo de la solicitud debe ser un objeto JSON', codigo, campo: '' });
    return;
  }
  res.status(400).json({ error: f?.message ?? 'Datos no válidos', codigo, campo: f ? f.path.join('.') : '' });
}

// ── Esquemas (Zod) ──────────────────────────────────────────────────────────────────────────────────────────────────

/** `integer` de Postgres: un id fuera de rango no es un id (400 en el body, 404 en la ruta). */
const INT_MAX = 2_147_483_647;
const idEntero = (mensaje: string) => z.number({ error: mensaje }).int(mensaje).positive(mensaje).max(INT_MAX, mensaje);
const uuid = (mensaje: string) => z.string({ error: mensaje }).uuid(mensaje);
/** Ids sin repetir; un uuid en mayúsculas es el mismo que en minúsculas. */
const sinRepetidos = (xs: readonly (string | number)[]): boolean =>
  new Set(xs.map((x) => (typeof x === 'string' ? x.toLowerCase() : x))).size === xs.length;

const companiaId = idEntero('La compañía no es válida');
const mensajeroId = idEntero('El mensajero no es válido');

const documentoIds = z.array(uuid('Cada documento debe ser un identificador válido'), { error: 'documentoIds es obligatorio' })
  .min(1, 'Seleccione al menos un documento')
  .max(L.documentosPorTramo, `Máximo ${L.documentosPorTramo} documentos por envío`)
  .refine(sinRepetidos, 'Hay documentos repetidos');

const transportadora = z.string({ error: 'La transportadora es obligatoria' }).trim()
  .min(L.transportadora.min, `La transportadora debe tener al menos ${L.transportadora.min} caracteres`)
  .max(L.transportadora.max, `La transportadora admite máximo ${L.transportadora.max} caracteres`);

const guia = (falta: string) => z.string({ error: falta }).trim()
  .min(L.guia.min, falta)
  .max(L.guia.max, `La guía admite máximo ${L.guia.max} caracteres`);

/** `numeric(14,2)` (`flito_logistica_traslados.costo`): pesos, ≥ 0, hasta 2 decimales. */
const COSTO_MAXIMO = 999_999_999_999.99;
const costo = z.number({ error: 'El costo debe ser un número' })
  .min(0, 'El costo no puede ser negativo')
  .max(COSTO_MAXIMO, 'El costo supera el máximo admitido')
  .refine((n) => /^\d+(\.\d{1,2})?$/.test(String(n)), 'El costo admite máximo 2 decimales');

/** Misma llave que la recogida (1a): `(tramiteId, tipoDocumento)`. */
const llaveDocumento = z.object({
  tramiteId: uuid('tramiteId debe ser un identificador válido'),
  tipoDocumento: z.string({ error: 'tipoDocumento es obligatorio' }).regex(RE_CLAVE_DOCUMENTO, 'tipoDocumento debe ser la clave de un documento del catálogo'),
}).strict();

/** Una firma dibujada (data URL) de hasta `FIRMA_MAX_BYTES`. El servicio comprueba el MIME real y el tamaño. */
const FIRMA_MAX_CARACTERES = Math.ceil(FIRMA_MAX_BYTES / 3) * 4 + 64;

/** G2. */
const recibirSchema = z.object({
  mensajeroId,
  trasladoIds: z.array(uuid('Cada viaje debe ser un identificador válido'), { error: 'trasladoIds es obligatorio' })
    .min(1, 'Seleccione al menos un viaje')
    .max(L.trasladosPorRecepcion, `Máximo ${L.trasladosPorRecepcion} viajes por recepción`)
    .refine(sinRepetidos, 'Hay viajes repetidos'),
  excepciones: z.array(z.object({
    documentoId: uuid('Cada documento debe ser un identificador válido'),
    motivo: z.string({ error: 'El motivo de «No llegó» es obligatorio' }).trim()
      .min(L.motivoNoLlego.min, `El motivo de «No llegó» debe tener al menos ${L.motivoNoLlego.min} caracteres`)
      .max(L.motivoNoLlego.max, `El motivo de «No llegó» admite máximo ${L.motivoNoLlego.max} caracteres`),
  }).strict(), { error: 'excepciones es obligatorio (lista vacía si todo llegó)' })
    .max(L.excepcionesPorRecepcion, `Máximo ${L.excepcionesPorRecepcion} documentos en «No llegó»`)
    .refine((xs) => sinRepetidos(xs.map((x) => x.documentoId)), 'Hay documentos repetidos en «No llegó»'),
}).strict() satisfies z.ZodType<RecibirEnFlitCuerpo>;

/** G3. */
const recepcionCorreoSchema = z.object({
  transportadora,
  guia: guia('La guía no puede quedar vacía').optional(),
  porCompania: z.array(z.object({
    companiaId,
    costo,
    documentos: z.array(llaveDocumento, { error: 'documentos es obligatorio' })
      .min(1, 'Cada compañía necesita al menos un documento')
      .max(L.documentosPorTramo, `Máximo ${L.documentosPorTramo} documentos por compañía`),
  }).strict(), { error: 'porCompania es obligatorio' })
    .min(1, 'Seleccione al menos una compañía')
    .max(L.companiasPorCorreo, `Máximo ${L.companiasPorCorreo} compañías por recepción`),
}).strict().superRefine((c, ctx) => {
  if (!sinRepetidos(c.porCompania.map((p) => p.companiaId))) {
    ctx.addIssue({ code: 'custom', message: 'Hay compañías repetidas', path: ['porCompania'] });
  }
  const llaves = c.porCompania.flatMap((p) => p.documentos.map((d) => `${d.tramiteId}:${d.tipoDocumento}`));
  if (llaves.length > L.llavesPorCorreo) {
    ctx.addIssue({ code: 'custom', message: `Máximo ${L.llavesPorCorreo} documentos por recepción`, path: ['porCompania'] });
  } else if (!sinRepetidos(llaves)) {
    ctx.addIssue({ code: 'custom', message: 'Hay documentos repetidos', path: ['porCompania'] });
  }
}) satisfies z.ZodType<RecepcionCorreoCuerpo>;

/**
 * La `DireccionEntregaCuerpo` de la libreta (bloque 4) como clave OBLIGATORIA: `null` = sin dirección. El esquema de B4
 * es `.nullable()`: ante la clave ausente solo diría «Invalid input»; este 400 dice qué falta.
 */
const direccionObligatoria = z.custom<unknown>((v) => v !== undefined, {
  error: 'La dirección de entrega es obligatoria (null si va sin dirección)',
}).pipe(direccionEntregaCuerpoSchema);

/** G6. `despacharAhora` opcional: omitido/false → `registrado`; true → nace `en_ruta`. */
const programarSchema = z.object({
  companiaId,
  documentoIds,
  mensajeroId,
  direccion: direccionObligatoria,
  despacharAhora: z.boolean().optional(),
}).strict() satisfies z.ZodType<ProgramarEntregaCuerpo>;

/** G7: unión por `medio`. El tercero no lleva dirección ni cédula `[DECIDIDO-EQUIPO D8]`. */
const salidaExternaSchema = z.discriminatedUnion('medio', [
  z.object({
    medio: z.literal('paqueteria'),
    companiaId,
    documentoIds,
    transportadora,
    guia: guia('La guía es obligatoria'),
    costo,
    direccion: direccionObligatoria,
  }).strict(),
  z.object({
    medio: z.literal('tercero'),
    companiaId,
    documentoIds,
    receptor: z.object({
      nombre: z.string({ error: 'El nombre de quien recoge es obligatorio' }).trim()
        .min(L.receptorNombre.min, `El nombre de quien recoge debe tener al menos ${L.receptorNombre.min} caracteres`)
        .max(L.receptorNombre.max, `El nombre de quien recoge admite máximo ${L.receptorNombre.max} caracteres`),
      firma: z.string({ error: 'La firma de quien recoge es obligatoria' })
        .min(1, 'La firma de quien recoge es obligatoria')
        .max(FIRMA_MAX_CARACTERES, 'La firma supera el tamaño admitido'),
    }, { error: 'receptor es obligatorio' }).strict(),
  }).strict(),
], { error: 'El medio debe ser paqueteria o tercero' }) satisfies z.ZodType<SalidaExternaCuerpo>;

/** G9. */
const aplicarTarifaSchema = z.object({
  lineaIds: z.array(uuid('Cada línea debe ser un identificador válido'), { error: 'lineaIds es obligatorio' })
    .min(1, 'Seleccione al menos una línea')
    .max(L.lineasPorAplicarTarifa, `Máximo ${L.lineasPorAplicarTarifa} líneas por vez`)
    .refine(sinRepetidos, 'Hay líneas repetidas'),
}).strict() satisfies z.ZodType<AplicarTarifaCuerpo>;

/** G8: cuerpo vacío. */
const entregadoTransportadoraSchema = z.object({}).strict();

const uuidParam = z.string().uuid();
const companiaIdParam = z.coerce.number().int().positive().max(INT_MAX);

// ── Lecturas ────────────────────────────────────────────────────────────────────────────────────────────────────────

// G1: lo que viene en camino a FLIT, por mensajero, y lo que llega por correo. Al proveedor, solo lo suyo.
router.get('/en-camino', soloSinEnlaceOProveedor(), exigirFuncion('logistica.consola.ver'), async (req: Request, res: Response, next: NextFunction) => {
  res.set('Cache-Control', 'no-store');
  const dto = await ejecutar(res, next, async () => enCamino(await alcanceDe(req)));
  if (!dto) return;
  await registrarLecturaEnCamino(req, dto); // Como R7: el nombre de cada compañía; falla abierto, con el fallo en el log.
  res.json(dto);
});

// G4: los documentos en FLIT por compañía. Al proveedor, sin `tarifaFlitCliente` (la clave no viaja).
router.get('/en-flit', soloSinEnlaceOProveedor(), exigirFuncion('logistica.consola.ver'), async (req: Request, res: Response, next: NextFunction) => {
  res.set('Cache-Control', 'no-store');
  const dto = await ejecutar(res, next, async () => enFlit(await alcanceDe(req)));
  if (!dto) return;
  await registrarLecturaEnFlit(req, dto); // R7: falla abierto, con el fallo en el log.
  res.json(dto);
});

// G5: los mensajeros a los que se puede programar una entrega de esa compañía. `companiaId` es el id entero interno.
router.get('/companias/:companiaId/mensajeros', soloSinEnlaceOProveedor(), exigirFuncion('logistica.traslado.registrar'), async (req: Request, res: Response, next: NextFunction) => {
  res.set('Cache-Control', 'no-store');
  const id = companiaIdParam.safeParse(req.params.companiaId);
  if (!id.success) { responderError(res, new CompaniaNoEncontradaTrasladoError()); return; }
  // 404 `COMPANIA_NO_ENCONTRADA` fuera del alcance del proveedor.
  const dto = await ejecutar(res, next, async () => mensajerosParaProgramar(id.data, await alcanceDe(req)));
  if (dto) res.json(dto);
});

// ── Escrituras ──────────────────────────────────────────────────────────────────────────────────────────────────────

// G2: recibir en FLIT lo que trae un mensajero, con «No llegó» por documento.
router.post('/recepciones', soloSinEnlace(), exigirFuncion('logistica.flit.recibir'), trasladoCicloLimiter, async (req: Request, res: Response, next: NextFunction) => {
  const cuerpo = recibirSchema.safeParse(req.body);
  if (!cuerpo.success) { responder400(res, cuerpo.error); return; }
  // Aviso `llegada_flit` en su transacción y `audit()` con ids y conteos, sin los motivos.
  await conIdempotencia(req, res, next, 'flit-recepciones', async () => ({
    status: 200, body: await recibirDeMensajero(cuerpo.data, await ctxDe(req)),
  }));
});

// G3: recibir en FLIT lo que llegó por correo o transportadora, por compañía. Todo o nada.
router.post('/recepciones/correo', soloSinEnlace(), exigirFuncion('logistica.flit.recibir'), trasladoRegistrarLimiter, async (req: Request, res: Response, next: NextFunction) => {
  const cuerpo = recepcionCorreoSchema.safeParse(req.body);
  if (!cuerpo.success) { responder400(res, cuerpo.error); return; }
  await conIdempotencia(req, res, next, 'flit-recepciones-correo', async () => ({
    status: 200, body: await recibirPorCorreo(cuerpo.data, await ctxDe(req)),
  }));
});

// G6: programar la entrega de FLIT al cliente con un mensajero (P12: sin tarifa, `sin_tarifa` y 201).
router.post('/entregas-programadas', soloSinEnlaceOProveedor(), exigirFuncion('logistica.traslado.registrar'), trasladoRegistrarLimiter, async (req: Request, res: Response, next: NextFunction) => {
  const cuerpo = programarSchema.safeParse(req.body);
  if (!cuerpo.success) { responder400(res, cuerpo.error); return; }
  // `sinTarifa` solo sin enlace; aviso `entrega_programada` con push y la patada tras el commit (en el servicio).
  await conIdempotencia(req, res, next, 'flit-entregas-programadas', async () => {
    await exigirGuardarDireccion(cuerpo.data.direccion, () => tieneFuncion(req, 'logistica.direcciones.gestionar'));
    return { status: 201, body: await programarEntrega(cuerpo.data, await ctxDe(req)) };
  });
});

// G7: salida externa de FLIT: paquetería (en tránsito hasta G8) o lo recoge un tercero (entregado, con firma).
router.post('/salidas-externas', soloSinEnlace(), exigirFuncion('logistica.traslado.registrar'), trasladoRegistrarLimiter, async (req: Request, res: Response, next: NextFunction) => {
  const cuerpo = salidaExternaSchema.safeParse(req.body);
  if (!cuerpo.success) { responder400(res, cuerpo.error); return; }
  // La firma del tercero nunca va a logs ni a `audit()`.
  await conIdempotencia(req, res, next, 'flit-salidas-externas', async () => {
    if (cuerpo.data.medio === 'paqueteria') {
      await exigirGuardarDireccion(cuerpo.data.direccion, () => tieneFuncion(req, 'logistica.direcciones.gestionar'));
    }
    return { status: 201, body: await registrarSalidaExterna(cuerpo.data, await ctxDe(req)) };
  });
});

// G9: aplicar la tarifa vigente HOY a líneas `sin_tarifa` de trámites sin liquidar (C2).
router.post('/lineas/aplicar-tarifa', soloSinEnlace(), exigirFuncion('logistica.traslado.registrar'), trasladoRegistrarLimiter, async (req: Request, res: Response, next: NextFunction) => {
  const cuerpo = aplicarTarifaSchema.safeParse(req.body);
  if (!cuerpo.success) { responder400(res, cuerpo.error); return; }
  await conIdempotencia(req, res, next, 'flit-aplicar-tarifa', async () => ({
    status: 200, body: await aplicarTarifa(cuerpo.data, await ctxDe(req)),
  }));
});

// G8: la transportadora entregó el envío de paquetería (P7). Cierra el tramo con la sesión de quien confirma.
router.post('/traslados/:id/entregado-transportadora', soloSinEnlace(), exigirFuncion('logistica.actas.entregar'), trasladoCicloLimiter, async (req: Request, res: Response, next: NextFunction) => {
  const id = uuidParam.safeParse(req.params.id);
  if (!id.success) { responderError(res, new TrasladoNoEncontradoError()); return; }
  const cuerpo = entregadoTransportadoraSchema.safeParse(req.body ?? {});
  if (!cuerpo.success) { responder400(res, cuerpo.error); return; }
  // 404 `TRASLADO_NO_ENCONTRADO` y 409 `TRASLADO_NO_EN_TRANSITO`.
  await conIdempotencia(req, res, next, 'flit-entregado-transportadora', async () => ({
    status: 200, body: await entregadoPorTransportadora(id.data, await ctxDe(req)),
  }));
});

export default router;
