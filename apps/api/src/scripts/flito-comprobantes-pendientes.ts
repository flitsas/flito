// Bug #15217 — comprobantes pendientes ANTERIORES al bug (`auto_estado` NULL): el reintento no los ve. Este script los relee
// y dice cuáles se aplicarían, para que una persona decida; con su visto bueno, los aplica o los mete en el reintento.
// Runbook: docs/arquitectura/runbook-bug-15217-pendientes.md.
//
//   RN-P1 Informe por defecto: no escribe en `flito_comprobantes`. Solo gasta OCR (y registra ese consumo).
//   RN-P2 Aplicar exige la lista del informe, su huella, los grupos y quién lo autoriza. Cada fila se RELEE y solo se toca si
//         el resultado es idéntico (grupo, trámite, concepto y valor); si cambió, queda intacta y se cuenta.
//   RN-P3 Dos pendientes de la misma placa (o trámite, ID FLIT o VIN) y concepto no se aplican ni se habilitan: los decide una
//         persona. La misma regla del reintento (`flito-comprobantes.otro-recibo.ts`).
//   RN-P4 Repetir el comando no duplica: lo aplicado, descartado o con `auto_estado` se omite.
//   RN-P5 Ley 1581: la salida, el archivo y los logs llevan ids, concepto, valor y códigos. Nunca placa, nombre de archivo ni emisor.
//
//   npx tsx src/scripts/flito-comprobantes-pendientes.ts --salida=<archivo> [--limite=<n>]
//   npx tsx src/scripts/flito-comprobantes-pendientes.ts --aplicar --lista=<archivo> --huella=<sha256> --grupos=aplicar[,espera] --usuario=<id>

import { createHash } from 'node:crypto';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import {
  CampoComprobante, CodigoErrorComprobante, CONCEPTOS_COSTO, EstadoComprobante, MotivoPendienteComprobante,
  type CandidatoTramiteDto, type ConceptoCosto,
} from '@operaciones/shared-types';
import { db } from '../db/client.js';
import { flitoComprobantes, users } from '../db/schema.js';
import { conContextoIa } from '../shared/ia-consumo/index.js';
import { loggerFor } from '../shared/logger.js';
import { conConcurrencia } from '../shared/utils/con-concurrencia.js';
import { aplicar, type AplicarBody } from '../modules/flito-comprobantes/flito-comprobantes.aplicar.js';
import { autoAplicarEncendida, decidirAutoAplicar, resumenFallo } from '../modules/flito-comprobantes/flito-comprobantes.auto.js';
import { MOTIVOS_REINTENTO, VENTANA_REINTENTO_DIAS } from '../modules/flito-comprobantes/flito-comprobantes.expr.js';
import { hayOtroRecibo, llavesDeRecibo, RAZON_OTRO_RECIBO, type LlavesRecibo } from '../modules/flito-comprobantes/flito-comprobantes.otro-recibo.js';
import { admiteAutomatico, guardarRelectura, leerDeNuevo, type Relectura } from '../modules/flito-comprobantes/flito-comprobantes.relectura.js';
import { auditarSistema } from '../modules/flito-comprobantes/flito-comprobantes.reintento.js';
import { columnasDeLectura, ComprobanteError, type ComprobanteCtx } from '../modules/flito-comprobantes/flito-comprobantes.service.js';
import { umbralPara } from '../modules/flito-parametrizacion/flito-parametrizacion.service.js';

const log = loggerFor('flito-comprobantes-pendientes');
const C = flitoComprobantes;

/** Documentos en lectura a la vez durante el informe: el OCR espera a la red y el PDF pesa en memoria. */
const CONCURRENCIA_INFORME = 3;
const DIA_MS = 86_400_000;

/** `aplicar`: se aplicaría ya. `espera`: se aplicaría cuando su trámite lo admita. `no_procede`: lo decide una persona. */
export const GRUPOS = ['aplicar', 'espera', 'no_procede'] as const;
export type Grupo = (typeof GRUPOS)[number];
/** Como lo lee la persona que aprueba. */
const ETIQUETA: Record<Grupo, string> = { aplicar: 'se_aplicaria', espera: 'en_espera', no_procede: 'no_procede' };

export class ErrorDeUso extends Error {}

const filaListaSchema = z.object({
  id: z.string().uuid(), grupo: z.enum(GRUPOS), tramiteId: z.string().uuid().nullable(),
  concepto: z.enum(CONCEPTOS_COSTO as readonly [ConceptoCosto, ...ConceptoCosto[]]).nullable(), valor: z.string().nullable(),
}).strict();
const listaSchema = z.object({ huella: z.string(), filas: z.array(filaListaSchema) }).strict();
export type FilaLista = z.infer<typeof filaListaSchema>;

export interface FilaInforme extends FilaLista {
  /** El motivo con que la fila estaba pendiente antes de releerla. */
  motivoActual: string;
  /** Por qué va a su grupo (código, sin contenido leído). */
  razon: string;
  dias: number;
}

/** sha256 de las filas en orden: cualquier cambio a la lista aprobada la invalida. */
export function huellaDe(filas: readonly FilaLista[]): string {
  const canonicas = filas.map(({ id, grupo, tramiteId, concepto, valor }) => [id, grupo, tramiteId, concepto, valor]);
  return createHash('sha256').update(JSON.stringify(canonicas)).digest('hex');
}

// ─────────────────────────── Clasificar una relectura ────────────────────────

interface Clasificada { grupo: Grupo; razon: string; tramiteId: string | null; concepto: ConceptoCosto | null; valor: string | null; body: AplicarBody | null; llaves: LlavesRecibo; esPago: boolean | null }

/**
 * ¿Se aplicaría si el trámite ya admitiera el pago? La misma regla de siempre contra un trámite que lo admite: sin esto,
 * «en espera» incluiría recibos que nunca se aplicarán solos (sin sello, con una sola fuente de placa…).
 */
function trabaAunqueAdmita(r: Relectura, concepto: ConceptoCosto): string | null {
  const e = r.lectura.extraccion;
  const base: Partial<CandidatoTramiteDto> = r.cruce?.candidatos[0] ?? { placa: e[CampoComprobante.PLACA]?.valor ?? null, vin: e[CampoComprobante.VIN]?.valor ?? null };
  const candidato = { ...base, tramiteId: 'supuesto', admite: { [concepto]: 'admite' } } as CandidatoTramiteDto;
  const d = decidirAutoAplicar(r.lectura, { tramiteId: 'supuesto', cruce: r.cruce?.cruce ?? null, motivo: null, candidatos: [candidato] }, umbralPara(null));
  return 'razon' in d ? d.razon : null;
}

export function clasificar(r: Relectura, ahora: Date = new Date()): Clasificada {
  const cols = columnasDeLectura(r.lectura, r.cruce);
  const concepto = cols.concepto as ConceptoCosto | null;
  const datos = { tramiteId: cols.tramiteId, concepto, valor: cols.valor, body: null, llaves: llavesDeRecibo(r.fila.id, cols, r.cruce), esPago: cols.esPago };
  if (!admiteAutomatico(r.fila)) return { ...datos, grupo: 'no_procede', razon: 'decidido_a_mano' };
  const d = decidirAutoAplicar(r.lectura, r.cruce, umbralPara(null));
  if ('body' in d) return { ...datos, grupo: 'aplicar', razon: 'cumple', body: d.body };
  const motivo = cols.motivoPendiente as MotivoPendienteComprobante;
  if (!MOTIVOS_REINTENTO.includes(motivo) || !concepto) return { ...datos, grupo: 'no_procede', razon: d.razon === 'sin_cruce_unico' ? motivo : d.razon };
  const traba = trabaAunqueAdmita(r, concepto);
  if (traba) return { ...datos, grupo: 'no_procede', razon: traba };
  if (ahora.getTime() - r.fila.createdAt.getTime() > VENTANA_REINTENTO_DIAS * DIA_MS) return { ...datos, grupo: 'no_procede', razon: 'fuera_de_ventana' };
  return { ...datos, grupo: 'espera', razon: motivo };
}

const releerParaScript = (id: string): Promise<Relectura> => conContextoIa({ origen: 'sistema', entidadTipo: 'flito_comprobante', entidadId: id }, () => leerDeNuevo(id));

// ─────────────────────────── Informe ─────────────────────────────────────────

/** Con qué se comparan entre sí los releídos: la fila guardada aún no tiene lo que esta lectura descubrió. */
const clavesDe = (c: Clasificada): string[] => (c.concepto === null || c.esPago === false ? [] : [
  ...(c.llaves.tramiteId ? [`tramite|${c.llaves.tramiteId}`] : []),
  ...c.llaves.placas.map((v) => `placa|${v}`), ...c.llaves.idFlits.map((v) => `idflit|${v}`), ...c.llaves.vins.map((v) => `vin|${v}`),
].map((k) => `${c.concepto}|${k}`));

/** RN-P1: relee, cruza y decide sin escribir en `flito_comprobantes`. */
export async function informar(o: { limite?: number; avisar?: (documentos: number) => void } = {}): Promise<FilaInforme[]> {
  const consulta = db.select({ id: C.id, motivoPendiente: C.motivoPendiente, createdAt: C.createdAt }).from(C)
    .where(and(eq(C.estado, EstadoComprobante.PENDIENTE), isNull(C.autoEstado))).orderBy(asc(C.createdAt), asc(C.id));
  const pendientes = await (o.limite ? consulta.limit(o.limite) : consulta);
  o.avisar?.(pendientes.length);
  const ahora = new Date();
  let hechas = 0;
  const clavesPorId = new Map<string, string[]>();
  const filas = await conConcurrencia(pendientes, CONCURRENCIA_INFORME, async (p): Promise<FilaInforme> => {
    const base = { id: p.id, motivoActual: p.motivoPendiente ?? '—', dias: Math.floor((ahora.getTime() - p.createdAt.getTime()) / DIA_MS) };
    try {
      const c = clasificar(await releerParaScript(p.id), ahora);
      clavesPorId.set(p.id, clavesDe(c));
      // Sin `llaves`: llevan la placa y esto es lo que se imprime y se guarda (RN-P5).
      const fila = { ...base, grupo: c.grupo, razon: c.razon, tramiteId: c.tramiteId, concepto: c.concepto, valor: c.valor };
      return c.grupo !== 'no_procede' && await hayOtroRecibo(c.llaves) ? { ...fila, grupo: 'no_procede', razon: RAZON_OTRO_RECIBO } : fila;
    } catch (e) {
      log.warn({ comprobanteId: p.id, ...resumenFallo(e) }, 'Pendiente no releído');
      return { ...base, grupo: 'no_procede', tramiteId: null, concepto: null, valor: null, razon: e instanceof ComprobanteError ? e.codigo : 'error_de_lectura' };
    } finally {
      hechas += 1;
      if (hechas % 25 === 0) log.info({ hechas, total: pendientes.length }, 'Relectura de pendientes');
    }
  });
  const veces = new Map<string, number>();
  for (const k of [...clavesPorId.values()].flat()) veces.set(k, (veces.get(k) ?? 0) + 1);
  const repetida = (id: string): boolean => (clavesPorId.get(id) ?? []).some((k) => veces.get(k)! > 1);
  return filas.map((f) => (f.grupo !== 'no_procede' && repetida(f.id) ? { ...f, grupo: 'no_procede', razon: RAZON_OTRO_RECIBO } : f));
}

const pesos = (n: number): string => n.toLocaleString('es-CO', { maximumFractionDigits: 0 });
const RANGOS = ['≤30 días', '31-90 días', '>90 días'] as const;
const rangoDe = (dias: number): string => (dias <= 30 ? RANGOS[0] : dias <= 90 ? RANGOS[1] : RANGOS[2]);

/** El texto del informe (RN-P5). */
export function formatearInforme(filas: readonly FilaInforme[]): string[] {
  const tabla = (titulo: string, llave: (f: FilaInforme) => string): string[] => {
    const grupos = new Map<string, { n: number; suma: number }>();
    for (const f of filas) {
      const g = grupos.get(llave(f)) ?? { n: 0, suma: 0 };
      grupos.set(llave(f), { n: g.n + 1, suma: g.suma + Number(f.valor ?? 0) });
    }
    return ['', titulo, ...[...grupos].sort(([a], [b]) => a.localeCompare(b)).map(([k, g]) => `  ${k}: ${g.n} por $ ${pesos(g.suma)}`)];
  };
  const conOtro = filas.filter((f) => f.razon === RAZON_OTRO_RECIBO).length;
  return [
    `Pendientes anteriores al Bug #15217: ${filas.length}`,
    ...tabla('Resultado', (f) => ETIQUETA[f.grupo]),
    ...tabla('Motivo actual → resultado (razón)', (f) => `${f.motivoActual} → ${ETIQUETA[f.grupo]} (${f.razon})`),
    ...tabla('Por concepto', (f) => `${f.concepto ?? 'sin concepto'} · ${ETIQUETA[f.grupo]}`),
    ...tabla('Por antigüedad', (f) => `${rangoDe(f.dias)} · ${ETIQUETA[f.grupo]}`),
    '', `Se aplicarían o esperarían, pero hay otro recibo de la misma placa y concepto: ${conOtro}.`,
  ];
}

export function contenidoLista(filas: readonly FilaInforme[]): { huella: string; texto: string } {
  const minimas: FilaLista[] = filas.map(({ id, grupo, tramiteId, concepto, valor }) => ({ id, grupo, tramiteId, concepto, valor }));
  const huella = huellaDe(minimas);
  return { huella, texto: `${JSON.stringify({ huella, filas: minimas }, null, 1)}\n` };
}

// ─────────────────────────── Aplicar ─────────────────────────────────────────

/** Valida la lista contra la huella que la persona aprobó. */
export function leerLista(texto: string, huella: string): FilaLista[] {
  let crudo: unknown;
  try { crudo = JSON.parse(texto); } catch { throw new ErrorDeUso('La lista no es un JSON válido'); }
  const parsed = listaSchema.safeParse(crudo);
  if (!parsed.success) throw new ErrorDeUso('La lista no tiene la forma que genera el informe');
  if (huellaDe(parsed.data.filas) !== huella) throw new ErrorDeUso('La huella no corresponde a la lista: no se tocó nada');
  return parsed.data.filas;
}

export type ResultadoAplicar = 'aplicado' | 'habilitado' | 'cambio_el_resultado' | 'omitido' | 'fallido';
export type ResumenAplicar = Record<ResultadoAplicar, number>;

async function autorDe(usuarioId: number): Promise<ComprobanteCtx> {
  const [u] = Number.isInteger(usuarioId) && usuarioId > 0
    ? await db.select({ id: users.id, username: users.username, role: users.role, active: users.active }).from(users).where(eq(users.id, usuarioId)).limit(1)
    : [];
  if (!u || !u.active) throw new ErrorDeUso('Falta --usuario=<id> con un usuario activo: es quien autoriza y queda en la auditoría');
  return { userId: u.id, username: u.username, role: u.role };
}

async function procesar(f: FilaLista, ctx: ComprobanteCtx): Promise<ResultadoAplicar> {
  // Antes de gastar OCR: lo ya resuelto o ya habilitado no se repite (RN-P4).
  const [vigente] = await db.select({ id: C.id }).from(C)
    .where(and(eq(C.id, f.id), eq(C.estado, EstadoComprobante.PENDIENTE), isNull(C.autoEstado))).limit(1);
  if (!vigente) return 'omitido';

  const relectura = await releerParaScript(f.id);
  const c = clasificar(relectura);
  if (c.grupo !== f.grupo || c.tramiteId !== f.tramiteId || c.concepto !== f.concepto || c.valor !== f.valor) return 'cambio_el_resultado';
  if (await hayOtroRecibo(c.llaves)) return 'cambio_el_resultado';

  await guardarRelectura(relectura, { habilitar: f.grupo === 'espera' });
  if (!c.body) {
    await auditarSistema(f.id, `Pendiente anterior al Bug #15217 habilitado para el reintento automático; autorizó el usuario ${ctx.userId}.`, ctx);
    return 'habilitado';
  }
  await aplicar(f.id, c.body, ctx, { automatico: true });
  await auditarSistema(f.id, `Pendiente anterior al Bug #15217 aplicado: ${c.body.concepto}, trámite ${c.body.tramiteId}; autorizó el usuario ${ctx.userId}.`, ctx);
  return 'aplicado';
}

/** RN-P2: de una en una; un fallo no detiene a las demás. */
export async function aplicarLista(o: { lista: string; huella: string; grupos: readonly Grupo[]; usuarioId: number }): Promise<ResumenAplicar> {
  const filas = leerLista(o.lista, o.huella).filter((f) => o.grupos.includes(f.grupo));
  const ctx = await autorDe(o.usuarioId);
  const resumen: ResumenAplicar = { aplicado: 0, habilitado: 0, cambio_el_resultado: 0, omitido: 0, fallido: 0 };
  for (const f of filas) {
    let r: ResultadoAplicar;
    try {
      r = await procesar(f, ctx);
    } catch (e) {
      r = e instanceof ComprobanteError && e.codigo === CodigoErrorComprobante.YA_RESUELTO ? 'omitido' : 'fallido';
      log.warn({ comprobanteId: f.id, ...resumenFallo(e) }, 'Pendiente no aplicado');
    }
    resumen[r] += 1;
    log.info({ comprobanteId: f.id, grupo: f.grupo, resultado: r }, 'Pendiente procesado');
  }
  return resumen;
}

// ─────────────────────────── CLI ─────────────────────────────────────────────

export type Orden =
  | { modo: 'informe'; salida: string; limite?: number }
  | { modo: 'aplicar'; lista: string; huella: string; grupos: Grupo[]; usuarioId: number };

export function leerArgumentos(argv: readonly string[]): Orden {
  const arg = (n: string): string | undefined => argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) || undefined;
  if (!argv.includes('--aplicar')) {
    const salida = arg('salida');
    if (!salida) throw new ErrorDeUso('Falta --salida=<archivo> para la lista del informe');
    const limite = arg('limite');
    if (limite !== undefined && !/^[1-9]\d*$/.test(limite)) throw new ErrorDeUso('--limite debe ser un entero positivo');
    return { modo: 'informe', salida, ...(limite ? { limite: Number(limite) } : {}) };
  }
  const [lista, huella, grupos, usuario] = [arg('lista'), arg('huella'), arg('grupos')?.split(','), arg('usuario')];
  if (!lista || !huella || !grupos || !usuario) throw new ErrorDeUso('--aplicar exige --lista, --huella, --grupos y --usuario');
  if (!grupos.every((g) => g === 'aplicar' || g === 'espera')) throw new ErrorDeUso('--grupos admite aplicar y espera');
  return { modo: 'aplicar', lista, huella, grupos: grupos as Grupo[], usuarioId: Number(usuario) };
}

async function main(): Promise<void> {
  const orden = leerArgumentos(process.argv.slice(2));
  // Con la flag apagada nada procede: el informe saldría vacío después de gastar el OCR.
  if (!autoAplicarEncendida()) throw new ErrorDeUso('COMPROBANTES_AUTO_APLICAR=0: enciéndala antes de ejecutar este script');
  if (orden.modo === 'aplicar') {
    const lista = await readFile(orden.lista, 'utf8').catch(() => { throw new ErrorDeUso('No se pudo leer el archivo de --lista'); });
    const r = await aplicarLista({ ...orden, lista });
    console.log(Object.entries(r).map(([k, n]) => `${k}: ${n}`).join('\n'));
    return;
  }
  // Se reserva antes de gastar OCR: un destino que ya existe o no admite escritura se descubre aquí.
  await writeFile(orden.salida, '', { flag: 'wx', mode: 0o600 }).catch(() => { throw new ErrorDeUso('No se pudo crear el archivo de --salida: ya existe o no hay permiso'); });
  let filas: FilaInforme[];
  try {
    filas = await informar({ limite: orden.limite, avisar: (n) => console.log(`Se releerán ${n} documentos con OCR de pago. No se escribe en los comprobantes.`) });
  } catch (e) {
    await rm(orden.salida, { force: true });
    throw e;
  }
  const { huella, texto } = contenidoLista(filas);
  await writeFile(orden.salida, texto);
  for (const linea of formatearInforme(filas)) console.log(linea);
  console.log(`\nLista: ${orden.salida}\nHuella: ${huella}`);
}

// Solo como script: importarlo desde un test no debe ejecutarlo.
if (process.argv[1]?.includes('flito-comprobantes-pendientes')) {
  main()
    .then(() => process.exit(0))
    .catch((e: unknown) => {
      console.error(e instanceof ErrorDeUso ? e.message : `Falló: ${resumenFallo(e).nombre}`);
      process.exit(1);
    });
}
