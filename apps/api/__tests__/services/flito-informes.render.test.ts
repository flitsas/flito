// Épica #14911 (ADR-0061, PR b) — endurecimiento del render (§3.6) con el navegador SUSTITUIDO: contexto con JS apagado,
// toda petición de red abortada, contexto cerrado también en error y en tiempo agotado, un render a la vez
// (semáforo con espera acotada → `RenderOcupadoError`), navegador reutilizado y relanzado si se desconecta.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  __reiniciarRenderParaTests, cerrarNavegadorInformes, renderizarPdf,
} from '../../src/modules/flito-informes/flito-informes.render.js';
import { RenderFallidoError, RenderOcupadoError } from '../../src/modules/flito-informes/flito-informes.errors.js';
// Sin Redis real: CI no lo tiene y sus reintentos quedaban como rechazos sin capturar que tumbaban el shard.
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));

type Handler = (r: { abort: () => Promise<void> }) => unknown;

function falso() {
  const estado = { enCurso: 0, maxEnCurso: 0, contextos: [] as { cerrado: boolean; opciones: unknown; rutas: [string, Handler][] }[] };
  const eventos = new Map<string, () => void>();
  const page = {
    setContent: vi.fn(async (_h: string, _o?: unknown) => undefined),
    pdf: vi.fn(async (_o?: unknown) => Buffer.from('%PDF-1.7 falso')),
  };
  const browser = {
    on: vi.fn((ev: string, fn: () => void) => { eventos.set(ev, fn); }),
    close: vi.fn(async () => undefined),
    newContext: vi.fn(async (opciones: unknown) => {
      const ctx = { cerrado: false, opciones, rutas: [] as [string, Handler][] };
      estado.contextos.push(ctx);
      return {
        route: vi.fn(async (patron: string, h: Handler) => { ctx.rutas.push([patron, h]); }),
        newPage: vi.fn(async () => {
          estado.enCurso++;
          estado.maxEnCurso = Math.max(estado.maxEnCurso, estado.enCurso);
          return page;
        }),
        close: vi.fn(async () => { ctx.cerrado = true; estado.enCurso--; }),
      };
    }),
  };
  const lanzador = vi.fn(async () => browser as never);
  return { estado, page, browser, lanzador, desconectar: () => eventos.get('disconnected')?.() };
}

let f: ReturnType<typeof falso>;
beforeEach(async () => { f = falso(); await __reiniciarRenderParaTests(f.lanzador); });
afterEach(async () => { await __reiniciarRenderParaTests(); });

describe('contexto endurecido', () => {
  it('JS apagado y toda petición de red abortada', async () => {
    await renderizarPdf('<p>hola</p>', { timeoutMs: 1000 });
    const ctx = f.estado.contextos[0]!;
    expect(ctx.opciones).toEqual({ javaScriptEnabled: false });
    expect(ctx.rutas.map(([p]) => p)).toEqual(['**/*']);
    const abort = vi.fn(async () => undefined);
    await ctx.rutas[0]![1]({ abort });
    expect(abort).toHaveBeenCalledOnce();
  });
  it('A4 con fondos, y el contexto se cierra al terminar', async () => {
    const pdf = await renderizarPdf('<p>hola</p>', { timeoutMs: 1000 });
    expect(pdf.toString()).toContain('%PDF');
    expect(f.page.pdf).toHaveBeenCalledWith(expect.objectContaining({ format: 'A4', printBackground: true }));
    expect(f.estado.contextos[0]!.cerrado).toBe(true);
  });
});

describe('fallos', () => {
  it('si Chromium falla al imprimir → `RenderFallidoError` y el contexto se cierra igual', async () => {
    f.page.pdf.mockRejectedValueOnce(new Error('Target closed'));
    await expect(renderizarPdf('<p>x</p>', { timeoutMs: 1000 })).rejects.toBeInstanceOf(RenderFallidoError);
    expect(f.estado.contextos[0]!.cerrado).toBe(true);
  });
  it('tiempo agotado en `setContent` → `RenderFallidoError` y contexto cerrado', async () => {
    f.page.setContent.mockImplementationOnce(() => new Promise(() => undefined));
    await expect(renderizarPdf('<p>x</p>', { timeoutMs: 30 })).rejects.toBeInstanceOf(RenderFallidoError);
    expect(f.estado.contextos[0]!.cerrado).toBe(true);
  });
  it('si Chromium no arranca → `RenderFallidoError`, y el siguiente render lo vuelve a intentar', async () => {
    f.lanzador.mockRejectedValueOnce(new Error('no executable'));
    await expect(renderizarPdf('<p>x</p>', { timeoutMs: 1000 })).rejects.toBeInstanceOf(RenderFallidoError);
    await expect(renderizarPdf('<p>x</p>', { timeoutMs: 1000 })).resolves.toBeInstanceOf(Buffer);
    expect(f.lanzador).toHaveBeenCalledTimes(2);
  });
});

describe('un render a la vez (semáforo)', () => {
  it('el segundo espera su turno; si la espera se agota → `RenderOcupadoError`', async () => {
    let soltar!: () => void;
    f.page.setContent.mockImplementationOnce(() => new Promise<undefined>((r) => { soltar = () => r(undefined); }));
    const primero = renderizarPdf('<p>1</p>', { timeoutMs: 2000 });
    await vi.waitFor(() => expect(f.page.setContent).toHaveBeenCalledTimes(1));
    await expect(renderizarPdf('<p>2</p>', { timeoutMs: 2000, esperaMs: 20 })).rejects.toBeInstanceOf(RenderOcupadoError);
    const tercero = renderizarPdf('<p>3</p>', { timeoutMs: 2000, esperaMs: 2000 });
    soltar();
    await expect(primero).resolves.toBeInstanceOf(Buffer);
    await expect(tercero).resolves.toBeInstanceOf(Buffer);
    expect(f.estado.maxEnCurso).toBe(1);
  });
  it('un fallo libera el turno', async () => {
    f.page.pdf.mockRejectedValueOnce(new Error('boom'));
    await expect(renderizarPdf('<p>x</p>', { timeoutMs: 1000 })).rejects.toBeInstanceOf(RenderFallidoError);
    await expect(renderizarPdf('<p>y</p>', { timeoutMs: 1000, esperaMs: 10 })).resolves.toBeInstanceOf(Buffer);
  });
});

describe('navegador por pod', () => {
  it('se reutiliza entre renders y se relanza si se desconecta', async () => {
    await renderizarPdf('<p>1</p>', { timeoutMs: 1000 });
    await renderizarPdf('<p>2</p>', { timeoutMs: 1000 });
    expect(f.lanzador).toHaveBeenCalledTimes(1);
    f.desconectar();
    await renderizarPdf('<p>3</p>', { timeoutMs: 1000 });
    expect(f.lanzador).toHaveBeenCalledTimes(2);
  });
  it('`cerrarNavegadorInformes` lo cierra (cierre ordenado del servidor)', async () => {
    await renderizarPdf('<p>1</p>', { timeoutMs: 1000 });
    await cerrarNavegadorInformes();
    expect(f.browser.close).toHaveBeenCalledOnce();
  });
});
