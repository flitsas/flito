// FLITO — rutas de los viajes adicionales de logística de un trámite (HU #12619, Feature #12617).
//
// Montado bajo `/api/flito/logistica` (app.ts) junto al router legado de logística, en fichero
// PROPIO: aquel está contra su techo de líneas y su `GET /:id` no choca con `/tramites/:id/viajes`.
// Tres funciones, sembradas por la 0199 SOLO a admin (el administrador reparte desde el panel):
//   · logistica.viajes.ver       → GET    /tramites/:tramiteId/viajes
//   · logistica.viajes.registrar → POST   /tramites/:tramiteId/viajes, POST /viajes/masivo y GET /viajes/opciones
//   · logistica.viajes.quitar    → DELETE /tramites/:tramiteId/viajes/:viajeId
// Épica #15055 B3 PR 2: POST /viajes/mes/buscar reutiliza `finanzas.reporte_costos.ver` (sin función nueva).
// Sin PUT/PATCH: un viaje se quita y se vuelve a registrar. Todo id que no sea uuid es 404 (el id es
// opaco), nunca 400 ni 22P02. Las mutaciones auditan con `resource: 'flito_tramite_viaje_logistica'`
// y un `detail` sin PII (idFlit, número, modo y valor).
// HU #14351 (D3, ADR-0039 §6.5): cerradas al proveedor, aunque tenga la función: llevan un valor que se cobra a la compañía.
//
// Épica #15055, B3 (ADR-0065): el cuerpo lleva la causal del catálogo y quién hace el viaje; los 400 dicen `codigo`. Los dos
// POST aceptan `Idempotency-Key`. Un usuario de compañía no recibe quién hizo el viaje ni lo que se sugiere o se avisa.

import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { mensajesDeTipo } from '../../shared/utils/zod-mensajes.js';
import {
  CODIGO_VIAJE_LOGISTICA, type CodigoViajeLogistica, type MesProveedorDto, type OpcionesViajeDto,
  type ViajeLogistica,
} from '@operaciones/shared-types';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion } from '../../shared/middleware/exigir-funcion.js';
import { audit } from '../../shared/middleware/audit.js';
import {
  MAX_LT_POR_OPERACION, TramiteNoEncontradoError, ViajeLogisticaError, ViajeNoEncontradoError, listar, quitar,
  registrar, registrarMasivo, type ItemMasivo, type RechazoMasivo,
} from './flito-logistica-viajes.service.js';
import { normPlaca } from './flito-logistica.aprobado.js';
import { buscarIdempotencia, guardarIdempotencia } from './flito-logistica.idempotencia.js';
import { viajesMasivoLimiter } from '../../shared/middleware/rateLimiter.js';
import { alcanceDe, cerradaAlProveedor, soloSinEnlace, type AlcanceResuelto } from '../../shared/middleware/frontera-enlace.js';
import { esProyeccionCliente } from '../../shared/alcance-filas.js';
import { selectorProveedores } from '../flito-parametrizacion/flito-proveedores.service.js';
import { enAlcanceLogistica, exigirPropioLogistica } from './flito-logistica.alcance.js';
import { listarCausalesViaje } from './flito-logistica-motivos.service.js';

const router = Router();
router.use(authMiddleware);

const uuidSchema = z.string().guid();
/** Un id que no es uuid es «no existe» (404): el id es opaco para el cliente. */
const idUuid = (raw: string): string | null => (uuidSchema.safeParse(raw).success ? raw : null);

/** Tope de numeric(14,2): por encima la base respondería 22003 y aquí sería un 500 sin explicación. */
const VALOR_MAXIMO = 999_999_999_999.99;

/** Valor de un viaje manual (R2, R19): mayor que cero y hasta 2 decimales, sin tope de negocio (solo el de la columna). */
const valorManualSchema = z.number({ error: mensajesDeTipo({ requerido: 'es obligatorio', tipo: 'debe ser un número' }) })
  .positive('debe ser mayor que 0').max(VALOR_MAXIMO, 'supera el máximo')
  .refine((n) => Number(n.toFixed(2)) === n, 'admite máximo 2 decimales');

const idSchema = z.string({ error: mensajesDeTipo({ requerido: 'es obligatorio', tipo: 'debe ser texto' }) }).guid('no es un id válido');

const causal = {
  motivoId: idSchema,
  motivoDetalle: z.string({ error: mensajesDeTipo({ tipo: 'debe ser texto' }) }).trim()
    .min(1, 'no puede estar en blanco').max(300, 'no puede superar 300 caracteres').optional(),
};
const delProveedor = { gestor: z.literal('proveedor'), proveedorId: idSchema };
const deUnTercero = {
  gestor: z.literal('tercero'),
  transportadora: z.string({ error: mensajesDeTipo({ requerido: 'es obligatoria', tipo: 'debe ser texto' }) }).trim()
    .min(1, 'es obligatoria').max(120, 'no puede superar 120 caracteres'),
};
const unaDe = (...valores: string[]) => ({ error: `debe ser uno de: ${valores.join(', ')}` });
const GESTOR = unaDe('proveedor', 'tercero');

/** `inicial` no admite `valor` (strict: copia la tarifa); `manual` lo exige. Cada gestor trae lo suyo y no lo del otro (R8). */
const inicial = { modo: z.literal('inicial'), ...causal };
const manual = { modo: z.literal('manual'), valor: valorManualSchema, ...causal };
const registrarSchema = z.discriminatedUnion('modo', [
  z.discriminatedUnion('gestor', [z.object({ ...inicial, ...delProveedor }).strict(), z.object({ ...inicial, ...deUnTercero }).strict()], GESTOR),
  z.discriminatedUnion('gestor', [z.object({ ...manual, ...delProveedor }).strict(), z.object({ ...manual, ...deUnTercero }).strict()], GESTOR),
], unaDe('inicial', 'manual'));

/** «campo: regla» por cada problema, para que el 400 diga QUÉ campo y QUÉ regla. */
function mensajeDe(e: z.ZodError): string {
  return `Datos inválidos: ${e.issues.map((i) => (i.path.length ? `${i.path.join('.')} ${i.message}` : i.message)).join('; ')}`;
}

/** El campo que quedó por llenar, con el mensaje que ve quien lo escribe (R2, R8). */
const POR_LLENAR: Record<string, { error: string; codigo: CodigoViajeLogistica }> = {
  valor: { error: 'Escriba el valor', codigo: CODIGO_VIAJE_LOGISTICA.VALOR_REQUERIDO },
  transportadora: { error: 'Escriba el nombre de la transportadora', codigo: CODIGO_VIAJE_LOGISTICA.TRANSPORTADORA_REQUERIDA },
};

/**
 * El cuerpo del 400. Si lo único malo es que falta el valor (o es cero) o la transportadora, lo dice con su código: es lo que
 * la pantalla muestra junto al campo. Con cualquier otro problema el cuerpo está mal formado (R1).
 */
function cuerpoInvalido(e: z.ZodError): { error: string; codigo: CodigoViajeLogistica } {
  const porLlenar = e.issues.map((i) => (i.path.length === 1 && (i.code === 'invalid_type' || i.code === 'too_small')
    ? POR_LLENAR[String(i.path[0])] : undefined));
  return porLlenar.every((p) => p !== undefined)
    ? porLlenar[0]! : { error: mensajeDe(e), codigo: CODIGO_VIAJE_LOGISTICA.DATOS_INVALIDOS };
}

/** La `Idempotency-Key` recortada, o undefined si no vino. */
const claveDe = (req: Request): string | undefined => req.header('Idempotency-Key')?.trim().slice(0, 120) || undefined;
const usuarioDe = (req: Request): number | 'anon' => req.user?.sub ?? 'anon';

/** Habeas Data (HU #13426) y ADR-0065 «Quién ve qué»: la compañía no recibe quién de FLITO lo registró ni quién hizo el viaje. */
function viajePara(alcance: AlcanceResuelto, v: ViajeLogistica): ViajeLogistica {
  if (!esProyeccionCliente(alcance)) return v;
  return { ...v, registradoPorNombre: null, gestor: null, proveedorId: null, proveedorNombre: null, transportadora: null };
}

const detalleCreado = (v: ViajeLogistica, idFlit: string, sufijo = ''): string =>
  `Viaje adicional #${v.numero} (${v.modo}, ${v.valor}) registrado en el trámite ${idFlit}${sufijo}`;

const NO_EXISTE_TRAMITE = { error: 'El trámite no existe' };

/** La clase del error decide el código y el `codigo` del cuerpo. */
function fallo(res: Response, e: unknown): void {
  if (e instanceof TramiteNoEncontradoError) { res.status(404).json(NO_EXISTE_TRAMITE); return; }
  if (e instanceof ViajeLogisticaError) { res.status(e.status).json({ error: e.message, codigo: e.codigo }); return; }
  throw e;
}

router.get('/tramites/:tramiteId/viajes', cerradaAlProveedor(), exigirFuncion('logistica.viajes.ver'), async (req: Request, res: Response) => {
  const tramiteId = idUuid(req.params.tramiteId);
  if (tramiteId === null) { res.status(404).json(NO_EXISTE_TRAMITE); return; }
  // HU #13426 (AC2): trámite de otra compañía → 404, igual que uno inexistente.
  const alcance = await alcanceDe(req);
  if (!await enAlcanceLogistica('tramite', tramiteId, alcance)) { res.status(404).json(NO_EXISTE_TRAMITE); return; }
  try {
    const lista = await listar(tramiteId);
    const cuerpo = esProyeccionCliente(alcance)
      ? { ...lista, items: lista.items.map((v) => viajePara(alcance, v)), proveedorSugerido: null, envioExterno: null } : lista;
    // Sin caché: un viaje registrado hace un segundo tiene que salir sin recargar la pantalla.
    res.set('Cache-Control', 'no-store');
    res.json(cuerpo);
  } catch (e) { fallo(res, e); }
});

router.post('/tramites/:tramiteId/viajes', cerradaAlProveedor(), exigirFuncion('logistica.viajes.registrar'), async (req: Request, res: Response) => {
  const parsed = registrarSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json(cuerpoInvalido(parsed.error)); return; }
  const tramiteId = idUuid(req.params.tramiteId);
  if (tramiteId === null) { res.status(404).json(NO_EXISTE_TRAMITE); return; }
  const alcance = await alcanceDe(req);
  await exigirPropioLogistica('tramite', tramiteId, alcance); // HU #13426 (AC3): 403
  const claveBruta = claveDe(req);
  const clave = claveBruta && `viaje:${usuarioDe(req)}:${tramiteId}:${claveBruta}`;
  try {
    const { viaje, idFlit, replica } = await registrar(tramiteId, parsed.data, req.user?.sub ?? null, clave);
    if (!replica) {
      await audit(req, {
        action: 'create', resource: 'flito_tramite_viaje_logistica', resourceId: viaje.id, detail: detalleCreado(viaje, idFlit),
      });
    }
    res.set('Cache-Control', 'no-store');
    res.status(201).json(viajePara(alcance, viaje));
  } catch (e) { fallo(res, e); }
});

/**
 * ADR-0065 (Épica #15055, B3): lo que se elige al registrar — las causales de viaje adicional y los proveedores de logística
 * activos. Solo personal de FLITO: la lista de proveedores no sale a ningún enlace, tampoco al de una compañía. Sin PII.
 */
router.get('/viajes/opciones', soloSinEnlace(), exigirFuncion('logistica.viajes.registrar'), async (_req: Request, res: Response) => {
  const [causales, proveedores] = await Promise.all([listarCausalesViaje(), selectorProveedores('logistica')]);
  const cuerpo: OpcionesViajeDto = { causales, proveedores };
  // Sin caché: una causal o un proveedor recién desactivado no se puede seguir ofreciendo.
  res.set('Cache-Control', 'no-store');
  res.json(cuerpo);
});

/**
 * ADR-0065 PR 2 (Épica #15055): mes del proveedor — solo lectura, cobrado a clientes. Guarda del reporte de costos;
 * cerrada a todo enlace. Stub contract-first: Zod + vacío tipado hasta `flito-logistica-mes-proveedor.service.ts`.
 */
const mesAnio = z.string({ error: mensajesDeTipo({ tipo: 'debe ser texto' }) })
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'debe ser un mes YYYY-MM');
const paginaMes = z.number({ error: mensajesDeTipo({ tipo: 'debe ser un número' }) })
  .int('debe ser un entero').min(1, 'empieza en 1');
const buscarMesSchema = z.discriminatedUnion('gestor', [
  z.object({ gestor: z.literal('proveedor'), proveedorId: idSchema, mes: mesAnio.optional(), pagina: paginaMes.optional() }).strict(),
  z.object({ gestor: z.literal('tercero'), mes: mesAnio.optional(), pagina: paginaMes.optional() }).strict(),
], GESTOR);

router.post('/viajes/mes/buscar', soloSinEnlace(), exigirFuncion('finanzas.reporte_costos.ver'), async (req: Request, res: Response) => {
  const parsed = buscarMesSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: mensajeDe(parsed.error), codigo: CODIGO_VIAJE_LOGISTICA.DATOS_INVALIDOS });
    return;
  }
  // Stub: mes vacío tipado (R35). El servicio real calcula mes por defecto en Bogotá y pagina.
  const mes = parsed.data.mes ?? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit' }).format(new Date());
  const cuerpo: MesProveedorDto = {
    generadoEn: new Date().toISOString(),
    mes,
    gestor: parsed.data.gestor,
    proveedor: null,
    totalCobrado: 0,
    cantidad: 0,
    lineas: [],
    pagina: parsed.data.pagina ?? 1,
    porPagina: 50,
    proveedores: [],
  };
  res.set('Cache-Control', 'no-store');
  res.json(cuerpo);
});

/**
 * HU #14127 — registro masivo: N LT identificadas por la PLACA del vehículo (la LT es del vehículo, ADR-0030
 * §17.2; la placa es PII y va en el body), cada una con su valor. El valor de cada item se valida
 * APARTE (vacío, cero o negativo rechaza solo esa LT, AC3 y R19); lo estructural (tope, uuid) y lo común (la causal y quién
 * hace los viajes) falla toda la petición.
 * Idempotencia opcional por `Idempotency-Key` (AC5): repetirla devuelve la respuesta guardada. Si la tanda se cortó a la
 * mitad no hay respuesta guardada: el reintento registra lo que faltaba y devuelve también lo que ya estaba (R20).
 */
const tanda = {
  items: z.array(z.object({ placa: z.string(), valor: z.unknown().optional() }).strict(), {
    error: 'debe ser una lista de LT',
  }).min(1, 'debe traer al menos una LT')
    .max(MAX_LT_POR_OPERACION, `no puede superar ${MAX_LT_POR_OPERACION} LT por operación`),
  ...causal,
};
const masivoSchema = z.discriminatedUnion('gestor', [
  z.object({ ...tanda, gestor: z.literal('proveedor_de_la_compania') }).strict(),
  z.object({ ...tanda, ...delProveedor }).strict(),
  z.object({ ...tanda, ...deUnTercero }).strict(),
], unaDe('proveedor_de_la_compania', 'proveedor', 'tercero'));

router.post('/viajes/masivo', cerradaAlProveedor(), exigirFuncion('logistica.viajes.registrar'), viajesMasivoLimiter, async (req: Request, res: Response) => {
  const parsed = masivoSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json(cuerpoInvalido(parsed.error)); return; }
  res.set('Cache-Control', 'no-store');
  const claveBruta = claveDe(req);
  const clave = claveBruta && `viajes-masivo:${usuarioDe(req)}:${claveBruta}`;
  if (clave) {
    const previa = await buscarIdempotencia(clave);
    if (previa) { res.status(previa.status).json(previa.body); return; }
  }
  const alcance = await alcanceDe(req);
  const { items, ...comun } = parsed.data;
  const rechazadosDeEntrada: RechazoMasivo[] = [];
  const validos: ItemMasivo[] = [];
  const vistas = new Set<string>();
  for (const it of items) {
    const placa = normPlaca(it.placa);
    const valor = valorManualSchema.safeParse(it.valor);
    const rechazo = (motivo: string, codigo: string) => rechazadosDeEntrada.push({ placa, motivo, codigo });
    if (placa === '') rechazo('La placa es obligatoria', 'PLACA_INVALIDA');
    else if (vistas.has(placa)) rechazo('Placa repetida en la operación', 'PLACA_REPETIDA');
    else if (!valor.success) rechazo(`Valor inválido: ${valor.error.issues.map((i) => i.message).join('; ')}`, 'VALOR_INVALIDO');
    else { vistas.add(placa); validos.push({ placa, valor: valor.data }); }
  }
  try {
    const r = await registrarMasivo(validos, comun, req.user?.sub ?? null, {
      permitido: (id) => enAlcanceLogistica('tramite', id, alcance),
      clave,
      // Sin PII en el rastro: el `detail` lleva idFlit, número, modo y valor; la placa no se registra.
      alCrear: ({ viaje, idFlit }) => audit(req, {
        action: 'create', resource: 'flito_tramite_viaje_logistica', resourceId: viaje.id, detail: detalleCreado(viaje, idFlit, ' (masivo)'),
      }),
    });
    const cuerpo = {
      solicitadas: items.length,
      creados: r.creados.map(({ placa, tramiteId, idFlit, viaje, envioExterno }) => ({
        placa, tramiteId, idFlit, viaje: viajePara(alcance, viaje), envioExterno: esProyeccionCliente(alcance) ? null : envioExterno,
      })),
      rechazados: [...rechazadosDeEntrada, ...r.rechazados],
    };
    const status = r.creados.length > 0 ? 201 : 200;
    if (clave) await guardarIdempotencia(clave, status, cuerpo);
    res.status(status).json(cuerpo);
  } catch (e) { fallo(res, e); }
});

router.delete('/tramites/:tramiteId/viajes/:viajeId', cerradaAlProveedor(), exigirFuncion('logistica.viajes.quitar'), async (req: Request, res: Response) => {
  const tramiteId = idUuid(req.params.tramiteId);
  if (tramiteId === null) { res.status(404).json(NO_EXISTE_TRAMITE); return; }
  const viajeId = idUuid(req.params.viajeId);
  if (viajeId === null) { fallo(res, new ViajeNoEncontradoError()); return; }
  await exigirPropioLogistica('tramite', tramiteId, await alcanceDe(req));
  try {
    const quitado = await quitar(tramiteId, viajeId);
    // El `detail` lleva número, modo y valor porque la fila ya no existe.
    await audit(req, {
      action: 'delete', resource: 'flito_tramite_viaje_logistica', resourceId: viajeId,
      detail: `Viaje adicional #${quitado.numero} (${quitado.modo}, ${quitado.valor}) quitado del trámite ${quitado.idFlit}`,
    });
    res.status(204).end();
  } catch (e) { fallo(res, e); }
});

export default router;
