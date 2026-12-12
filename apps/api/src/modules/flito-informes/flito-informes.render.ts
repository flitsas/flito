// Épica #14911 (ADR-0061, PR b) — HTML del molde → PDF con Playwright + Chromium en el proceso del API (diseño §3.6).
//
// Endurecimiento (lo revisan `william` y `tarhos`):
// · UN navegador por pod, lanzado bajo demanda (`--disable-dev-shm-usage`: no depende del `/dev/shm` de 64 MB del
//   pod), relanzado si se desconecta y cerrado tras 5 min sin uso.
// · Contexto NUEVO por render con `javaScriptEnabled: false`, y TODA petición de red abortada (`route('**/*')`): el
//   HTML es propio, escapado y autocontenido (el logo va en `data:`); no necesita la red.
// · `setContent` + `page.pdf()` con tope (`INFORMES_RENDER_TIMEOUT_MS`, 20 s por defecto); el contexto se cierra SIEMPRE
//   (`finally`), también si el render falla.
// · Un render a la vez por pod (semáforo de 1, 150–300 MB por render); quien espera más de `ESPERA_MAX_MS` recibe
//   `RenderOcupadoError` (503) en vez de encolarse sin fin.
// El HTML nunca se loguea (lleva el nombre del cliente).
import type { Browser } from 'playwright-core';
import { env } from '../../config/env.js';
import { loggerFor } from '../../shared/logger.js';
import { RenderFallidoError, RenderOcupadoError } from './flito-informes.errors.js';

const log = loggerFor('flito-informes.render');

/** Espera máxima por el turno de render. */
export const ESPERA_MAX_MS = 15_000;
/** Inactividad tras la que se cierra el navegador. */
export const INACTIVIDAD_MS = 5 * 60_000;

export type Lanzador = () => Promise<Browser>;

const lanzadorReal: Lanzador = async () => {
  const { chromium } = await import('playwright-core');
  return chromium.launch({ args: ['--disable-dev-shm-usage'] });
};

let lanzador: Lanzador = lanzadorReal;
let navegador: Promise<Browser> | null = null;
let cierre: NodeJS.Timeout | null = null;

// ── Semáforo de 1 con espera acotada ────────────────────────────────────────────────────────────────────────────
let ocupado = false;
const cola: (() => void)[] = [];

function adquirir(esperaMs: number): Promise<void> {
  if (!ocupado) { ocupado = true; return Promise.resolve(); }
  return new Promise<void>((resolve, reject) => {
    const turno = () => { clearTimeout(t); resolve(); };
    const t = setTimeout(() => {
      const i = cola.indexOf(turno);
      if (i >= 0) cola.splice(i, 1);
      reject(new RenderOcupadoError());
    }, esperaMs);
    cola.push(turno);
  });
}

function liberar(): void {
  const siguiente = cola.shift();
  if (siguiente) siguiente(); else ocupado = false;
}

// ── Navegador ───────────────────────────────────────────────────────────────────────────────────────────────────
function obtenerNavegador(): Promise<Browser> {
  if (!navegador) {
    const p = lanzador().then((b) => {
      b.on('disconnected', () => { if (navegador === p) navegador = null; });
      return b;
    });
    p.catch(() => { if (navegador === p) navegador = null; });
    navegador = p;
  }
  return navegador;
}

function programarCierre(): void {
  if (cierre) clearTimeout(cierre);
  cierre = setTimeout(() => { void cerrarNavegadorInformes(); }, INACTIVIDAD_MS);
  cierre.unref();
}

/** Cierra el navegador si está abierto. Lo llama el cierre ordenado del servidor y la inactividad. */
export async function cerrarNavegadorInformes(): Promise<void> {
  if (cierre) { clearTimeout(cierre); cierre = null; }
  const p = navegador;
  navegador = null;
  if (!p) return;
  try { await (await p).close(); } catch { /* ya estaba cerrado o nunca arrancó */ }
}

function conTope<T>(p: Promise<T>, ms: number): Promise<T> {
  let t: NodeJS.Timeout | undefined;
  const tope = new Promise<never>((_, rej) => { t = setTimeout(() => rej(new Error('tiempo_agotado')), ms); });
  return Promise.race([p, tope]).finally(() => clearTimeout(t));
}

/** HTML → PDF (A4). Lanza `RenderOcupadoError` si no hay turno y `RenderFallidoError` si Chromium no lo produce. */
export async function renderizarPdf(html: string, opciones: { timeoutMs?: number; esperaMs?: number } = {}): Promise<Buffer> {
  await adquirir(opciones.esperaMs ?? ESPERA_MAX_MS);
  const timeoutMs = opciones.timeoutMs ?? env.INFORMES_RENDER_TIMEOUT_MS;
  const t0 = Date.now();
  try {
    const b = await obtenerNavegador();
    const ctx = await b.newContext({ javaScriptEnabled: false });
    try {
      await ctx.route('**/*', (r) => r.abort());
      const page = await ctx.newPage();
      const pdf = await conTope((async () => {
        await page.setContent(html, { timeout: timeoutMs, waitUntil: 'load' });
        return page.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true });
      })(), timeoutMs);
      log.info({ ms: Date.now() - t0, bytes: pdf.length }, 'informe renderizado');
      return pdf;
    } finally {
      await ctx.close().catch(() => undefined);
    }
  } catch (err) {
    log.warn({ ms: Date.now() - t0, motivo: (err as Error)?.message === 'tiempo_agotado' ? 'tiempo_agotado' : (err as Error)?.name },
      'render de informe fallido');
    throw new RenderFallidoError({ cause: err });
  } finally {
    liberar();
    programarCierre();
  }
}

/** Solo tests: sustituye el lanzador de Chromium y reinicia el estado del módulo. */
export async function __reiniciarRenderParaTests(nuevo?: Lanzador): Promise<void> {
  await cerrarNavegadorInformes();
  lanzador = nuevo ?? lanzadorReal;
  ocupado = false;
  cola.length = 0;
}
