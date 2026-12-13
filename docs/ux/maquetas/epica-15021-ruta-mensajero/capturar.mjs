// Humo + capturas de la maqueta «Ruta del mensajero» (Épica #15021, bloque 2). DESCARTABLE.
// Requiere la maqueta servida en :5194 (ver vite.config.mts). Uso, desde la raíz del repo:
//   node docs/ux/maquetas/epica-15021-ruta-mensajero/capturar.mjs [prefijo]   (sin prefijo: todas las vistas)
// Cada vista: carga, espera su texto clave, junta errores de consola y guarda la captura en capturas/.
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const BASE = 'http://localhost:5194/';
const DIR = join(dirname(fileURLToPath(import.meta.url)), 'capturas');

/** [vista, texto que debe verse, opciones] */
const MENSAJERO = [
  ['ruta', 'Para recoger'],
  ['parada', 'Continuar al cierre', { completo: true }],
  ['extra', 'Agregar a esta parada', { completo: true }],
  ['extra-resultados', 'Agregados en esta parada', { completo: true, bajarA: 'Agregados en esta parada' }],
  ['faltan', '¿No estaban los'],
  ['cierre', 'A dónde va cada compañía', { completo: true }],
  ['cierre-flit', 'Esta compañía recibe sus documentos directo'],
  ['cierre-listo', 'Firma de quien entrega', { firmar: true }],
  ['cerrada', 'Parada cerrada'],
  ['offline', 'Sin señal'],
  ['conflictos', 'Cambios que no se guardaron'],
];
const ESTADOS = [
  ['cargando', null, { rol: 'Cargando su ruta…' }],
  ['error', 'No pudimos cargar su ruta.'],
  ['vacio', 'No tiene paradas por recoger.'],
  ['parada-lista', 'Todos marcados.'],
  ['nada-recogido', '¿No estaba ninguno?'],
  ['cierre-error', 'Falta la firma de quien entrega.', { bajarA: 'Falta la firma de quien entrega.' }],
  ['cerrada-offline', 'Cierre guardado en el celular'],
];
const OPERACIONES = [
  ['ops-novedades', 'Novedades de la ruta', { completo: true }],
  ['ops-resolver', 'Resolver la novedad'],
  ['ops-destino', 'Destino al cerrar la OT', { bajarA: 'Destino al cerrar la OT' }],
  ['ops-motivos', 'Del sistema', { completo: true }],
];

const resultados = [];
const SOLO = process.argv[2] ?? '';
const toca = (vista) => vista.startsWith(SOLO);

async function capturar(browser, vista, texto, opts, { ancho, alto, tema, sufijo }) {
  if (!toca(vista)) return;
  const ctx = await browser.newContext({ viewport: { width: ancho, height: alto }, deviceScaleFactor: 1, locale: 'es-CO' });
  const page = await ctx.newPage();
  const errores = [];
  page.on('console', (m) => { if (m.type() === 'error') errores.push(m.text()); });
  page.on('pageerror', (e) => errores.push(String(e)));
  let ok = true;
  try {
    await page.goto(`${BASE}?vista=${vista}&tema=${tema}`, { waitUntil: 'networkidle' });
    if (texto) await page.getByText(texto, { exact: false }).first().waitFor({ state: 'visible', timeout: 15000 });
    if (opts?.rol) await page.getByRole('status', { name: opts.rol }).waitFor({ state: 'visible', timeout: 15000 });
    await page.evaluate(() => document.fonts.ready);
    if (opts?.firmar) {
      const lienzo = page.locator('canvas').first();
      await lienzo.scrollIntoViewIfNeeded();
      const c = await lienzo.boundingBox();
      if (!c) throw new Error('sin lienzo de firma');
      const y0 = c.y + c.height * 0.6;
      await page.mouse.move(c.x + c.width * 0.15, y0);
      await page.mouse.down();
      for (let i = 0; i <= 24; i += 1) {
        const x = c.x + c.width * (0.15 + i * 0.028);
        const y = y0 - Math.sin(i / 2.2) * c.height * 0.22 - (i % 6 === 0 ? c.height * 0.08 : 0);
        await page.mouse.move(x, y, { steps: 2 });
      }
      await page.mouse.up();
      await page.getByText('Cerrar la parada', { exact: true }).last().waitFor({ state: 'visible' });
    }
    if (opts?.bajarA) await page.getByText(opts.bajarA, { exact: false }).first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    const archivo = join(DIR, `${vista}-${sufijo}.png`);
    await page.screenshot({ path: archivo });
    if (opts?.completo && sufijo.endsWith('claro')) {
      // Página completa: lo pegajoso (pie de acción, barra) vuelve al flujo y lo fijo (dock del shell) se oculta, para no tapar el contenido.
      await page.evaluate(() => {
        window.scrollTo(0, 0);
        for (const el of document.querySelectorAll('body *')) {
          const pos = getComputedStyle(el).position;
          if (pos === 'fixed') el.style.display = 'none';
          else if (pos === 'sticky') el.style.position = 'static';
        }
      });
      await page.screenshot({ path: join(DIR, `${vista}-${ancho}-completo.png`), fullPage: true });
    }
  } catch (e) {
    ok = false;
    errores.push(`FALLO: ${e.message.split('\n')[0]}`);
  }
  const reales = errores.filter((t) => !/Download the React DevTools/.test(t));
  resultados.push({ vista: `${vista}-${sufijo}`, ok: ok && reales.length === 0, errores: reales });
  await ctx.close();
}

const browser = await chromium.launch({ headless: true });
try {
  for (const [vista, texto, opts] of MENSAJERO) {
    await capturar(browser, vista, texto, opts, { ancho: 375, alto: 812, tema: 'claro', sufijo: '375-claro' });
    await capturar(browser, vista, texto, opts, { ancho: 375, alto: 812, tema: 'oscuro', sufijo: '375-oscuro' });
  }
  for (const [vista, texto, opts] of ESTADOS) {
    await capturar(browser, vista, texto, opts, { ancho: 375, alto: 812, tema: 'claro', sufijo: '375-claro' });
  }
  for (const [vista, texto, opts] of OPERACIONES) {
    await capturar(browser, vista, texto, opts, { ancho: 1366, alto: 768, tema: 'claro', sufijo: '1366-claro' });
  }
  await capturar(browser, 'ops-novedades', 'Novedades de la ruta', null, { ancho: 1366, alto: 768, tema: 'oscuro', sufijo: '1366-oscuro' });
  await capturar(browser, 'ops-novedades', 'Novedades de la ruta', { bajarA: 'Novedades de la ruta' }, { ancho: 375, alto: 812, tema: 'claro', sufijo: '375-claro' });
} finally {
  await browser.close();
}

for (const r of resultados) console.log(`${r.ok ? 'OK   ' : 'FALLO'} ${r.vista}${r.errores.length ? `  ← ${r.errores.join(' | ')}` : ''}`);
const fallos = resultados.filter((r) => !r.ok).length;
console.log(`\n${resultados.length} vistas · ${fallos} con fallo`);
process.exit(fallos ? 1 : 0);
