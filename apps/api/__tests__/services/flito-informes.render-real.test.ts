// Épica #14911 (ADR-0061, PR b) — render REAL con Chromium (§3.11). Solo corre si está la revisión de
// `chromium-headless-shell` que pide `playwright-core` (local: `~/.cache/ms-playwright`, por los E2E); en CI los shards
// de `test-api` no tienen navegador y se salta (`max` lo ejecuta en local y lo declara).
// Prueba: el molde produce un PDF legible (pdftotext) con el cliente y sin gestores; el JS del HTML NO se ejecuta y
// ninguna petición de red sale (un servidor local cuenta las que le llegan: 0).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
// El render no usa Redis, pero el import transitivo abre el cliente: sin mock, los reintentos ensucian la corrida.
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn().mockResolvedValue(undefined), redisHealthy: vi.fn().mockResolvedValue(false),
}));
import { armarDatosInforme } from '../../src/modules/flito-informes/flito-informes.datos.js';
import { __reiniciarRenderParaTests, renderizarPdf } from '../../src/modules/flito-informes/flito-informes.render.js';
import { moldeInformeCliente } from '../../src/modules/flito-informes/moldes/informe-cliente.molde.js';
import {
  CLIENTE_FIXTURE, GESTORES_FIXTURE, MODELO_COMPLETO, PERIODO_FIXTURE, PORTADA_FIXTURE, bloquesFixture,
} from '../helpers/flito-informes-fixtures.js';

function navegadorDisponible(): boolean {
  try {
    const dir = dirname(createRequire(import.meta.url).resolve('playwright-core'));
    const browsers = JSON.parse(readFileSync(join(dir, 'browsers.json'), 'utf8')) as { browsers: { name: string; revision: string }[] };
    const rev = browsers.browsers.find((b) => b.name === 'chromium-headless-shell')?.revision;
    const base = process.env.PLAYWRIGHT_BROWSERS_PATH || join(homedir(), '.cache', 'ms-playwright');
    return !!rev && existsSync(join(base, `chromium_headless_shell-${rev}`));
  } catch {
    return false;
  }
}

const hayPdftotext = (): boolean => { try { execFileSync('pdftotext', ['-v'], { stdio: 'ignore' }); return true; } catch { return false; } };

function texto(pdf: Buffer): string {
  const dir = mkdtempSync(join(tmpdir(), 'informe-'));
  try {
    writeFileSync(join(dir, 'i.pdf'), pdf);
    return execFileSync('pdftotext', ['-layout', join(dir, 'i.pdf'), '-'], { encoding: 'utf8' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe.skipIf(!navegadorDisponible() || !hayPdftotext())('render real con Chromium', () => {
  let servidor: Server;
  let puerto = 0;
  let peticiones = 0;

  beforeAll(async () => {
    await __reiniciarRenderParaTests();
    servidor = createServer((_req, res) => { peticiones++; res.end('x'); });
    await new Promise<void>((r) => servidor.listen(0, '127.0.0.1', r));
    puerto = (servidor.address() as { port: number }).port;
  });
  afterAll(async () => {
    await __reiniciarRenderParaTests();
    await new Promise<void>((r) => servidor.close(() => r()));
  });

  it('el molde sale como PDF A4 legible, con el cliente y las cifras, sin gestores', async () => {
    const datos = armarDatosInforme({
      bloques: bloquesFixture(), modelo: MODELO_COMPLETO, portada: PORTADA_FIXTURE, periodo: PERIODO_FIXTURE, armadoEn: '2026-12-01T00:00:00.000Z',
    });
    const html = moldeInformeCliente({ modelo: MODELO_COMPLETO, datos, hallazgos: '- Hallazgo de prueba.', generadoEn: '2026-12-01T00:00:00.000Z' });
    const pdf = await renderizarPdf(html, { timeoutMs: 20_000 });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    const t = texto(pdf);
    expect(t).toContain(CLIENTE_FIXTURE);
    expect(t).toContain('Hallazgos y recomendaciones');
    expect(t).toContain('Hallazgo de prueba.');
    for (const g of GESTORES_FIXTURE) expect(t).not.toContain(g);
  }, 60_000);

  it('JS apagado y red abortada: el script no corre y ninguna petición llega al servidor', async () => {
    const html = `<!DOCTYPE html><html><body><p>Contenido estático</p>
<img src="http://127.0.0.1:${puerto}/imagen.png">
<link rel="stylesheet" href="http://127.0.0.1:${puerto}/estilo.css">
<script>document.body.innerHTML = '<p>JS-EJECUTADO</p>';</script></body></html>`;
    const pdf = await renderizarPdf(html, { timeoutMs: 20_000 });
    const t = texto(pdf);
    expect(t).toContain('Contenido estático');
    expect(t).not.toContain('JS-EJECUTADO');
    expect(peticiones).toBe(0);
  }, 60_000);
});
