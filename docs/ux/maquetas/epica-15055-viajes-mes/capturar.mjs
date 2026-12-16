// Humo + capturas de la maqueta de B3 (Épica #15055). DESCARTABLE. Requiere la maqueta servida en :5197 (ver
// vite.config.mts). Uso, desde la raíz del repo: node docs/ux/maquetas/epica-15055-viajes-mes/capturar.mjs [prefijo]
// Cada vista: carga, espera su texto, junta errores de consola, comprueba que la página no se desborde a lo ancho, mide el
// contraste del texto (4.5:1; 3:1 en grande), busca controles sin nombre y guarda la captura en capturas/.
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const BASE = 'http://localhost:5197/';
const DIR = join(dirname(fileURLToPath(import.meta.url)), 'capturas');
const SOLO = process.argv[2] ?? '';

/** [vista, texto que debe verse, opciones]. `tres`: también a 375 claro, a 1366 oscuro y a 375 oscuro. `completa`: página
 *  entera. `menu`: abre ese ⋮ antes de capturar. `rol`: &rol=…. `estado`: espera un role=status con ese nombre. */
const VISTAS = [
  ['modal', 'Quién hizo el viaje', { tres: true }],
  ['modal-aviso', 'Este trámite ya tiene un envío cobrado', { tres: true }],
  ['modal-validacion', 'Escriba un valor mayor que'],
  ['modal-sin-tarifa', 'no se puede copiar'],
  ['modal-conexion', 'no quedará repetido'],
  ['modal-cargando', null, { estado: 'Cargando los datos del viaje…' }],
  ['modal-error-carga', 'No pudimos cargar los datos del viaje'],
  ['lista', 'Sin registrar', { movil: true }],
  ['lista-quitar', 'Un viaje no se edita'],
  ['lista-liquidado', 'El trámite está liquidado'],
  ['lista-facturado', 'El trámite está facturado'],
  ['lista-vacia', 'no tiene viajes adicionales'],
  ['masivo', 'El proveedor de cada compañía', { completa: true, movil: true }],
  ['masivo-tercero', 'Transportadora (obligatorio)', { completa: true }],
  ['masivo-resultado', 'Resultado del registro', { completa: true, movil: true }],
  ['motivos', 'Al pasar por FLIT', { completa: true, movil: true }],
  ['motivos-editar', 'Dónde se usa'],
  ['motivos-validacion', 'Marque al menos un lugar.'],
  ['muro', 'Viajes adicionales', { completa: true, tres: true }],
  ['muro-menu', 'Viajes adicionales', { menu: 'Acciones de ZZD 505', hasta: 'ZZD 505' }],
  ['muro-bloqueado', 'Viajes adicionales', { menu: 'Acciones de ZZB 202', hasta: 'ZZB 202' }],
  ['mes', 'Hechos por terceros', { completa: true, tres: true }],
  ['mes', 'Hechos por terceros', { completa: true, rol: 'financiera' }],
  ['mes-vacio', 'Elija otro mes u otro proveedor.', { completa: true }],
  ['mes-cargando', null, { estado: 'Cargando el mes…', completa: true }],
  ['mes-error', 'No pudimos cargar el mes', { completa: true }],
];

/** Corre en la página: contraste de cada texto visible contra su fondo opaco, y controles sin nombre accesible. */
function revisar() {
  const lienzo = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgba = (c) => { lienzo.clearRect(0, 0, 1, 1); lienzo.fillStyle = c; lienzo.fillRect(0, 0, 1, 1); const d = lienzo.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const sobre = (f, b) => [0, 1, 2].map((i) => f[i] * f[3] + b[i] * (1 - f[3])).concat(1);
  const lum = (c) => { const [r, g, b] = c.map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const fondo = (el) => { const capas = []; for (let e = el; e; e = e.parentElement) { const c = rgba(getComputedStyle(e).backgroundColor); if (c[3] > 0) capas.push(c); if (c[3] >= 0.99) break; } return capas.reverse().reduce((b, f) => sobre(f, b), [255, 255, 255, 1]); };
  const dialogos = [...document.querySelectorAll('[role="dialog"], [role="menu"]')];
  const raiz = dialogos.at(-1) ?? document.querySelector('main') ?? document.body;
  const malos = new Map();
  const textos = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT);
  while (textos.nextNode()) {
    const el = textos.currentNode.parentElement; const t = textos.currentNode.textContent.trim();
    if (!t || !el || el.closest('.sr-only, [aria-hidden="true"], :disabled, [aria-disabled="true"], option') || !el.checkVisibility()) continue;
    const st = getComputedStyle(el); const b = fondo(el); const f = sobre(rgba(st.color), b);
    const [x, y] = [lum(f), lum(b)].sort((m, n) => n - m); const r = (x + 0.05) / (y + 0.05);
    const px = parseFloat(st.fontSize); const grande = px >= 24 || (px >= 18.66 && Number(st.fontWeight) >= 700);
    if (r < (grande ? 3 : 4.5)) malos.set(`${st.color}/${b.slice(0, 3).map(Math.round)}`, `CONTRASTE ${r.toFixed(2)} «${t.slice(0, 40)}» ${st.color} sobre rgb(${b.slice(0, 3).map(Math.round)})`);
  }
  for (const c of raiz.querySelectorAll('button, input, select, textarea, a[href]')) {
    if (!c.checkVisibility()) continue;
    const nombre = c.getAttribute('aria-label') || c.getAttribute('aria-labelledby') || [...(c.labels ?? [])].map((l) => l.textContent).join('') || (/^(BUTTON|A)$/.test(c.tagName) ? c.textContent : '');
    if (!nombre?.trim()) malos.set(c.outerHTML.slice(0, 80), `SIN NOMBRE ${c.outerHTML.slice(0, 120)}`);
  }
  return [...malos.values()];
}

const resultados = [];
async function capturar(browser, [vista, texto, o = {}], { ancho, alto, tema }) {
  const ctx = await browser.newContext({ viewport: { width: ancho, height: alto }, deviceScaleFactor: 1, locale: 'es-CO', reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  const errores = [];
  page.on('console', (m) => { if (m.type() === 'error') errores.push(m.text()); });
  page.on('pageerror', (e) => errores.push(String(e)));
  const nombre = `${vista}${o.rol ? `-${o.rol}` : ''}-${ancho}-${tema}`;
  try {
    await page.goto(`${BASE}?vista=${vista}&tema=${tema}${o.rol ? `&rol=${o.rol}` : ''}`, { waitUntil: 'networkidle' });
    if (texto) await page.getByText(texto, { exact: false }).first().waitFor({ state: 'visible', timeout: 20000 });
    if (o.estado) await page.getByRole('status', { name: o.estado }).first().waitFor({ state: 'visible', timeout: 20000 });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(250);
    if (o.menu) {
      const boton = page.getByRole('button', { name: o.menu });
      await boton.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await boton.click();
      await page.waitForTimeout(200);
    }
    const sobra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (sobra > 1) errores.push(`DESBORDE a lo ancho: ${sobra}px`);
    for (const x of await page.evaluate(revisar)) errores.push(x);
    if (o.completa) {
      // Página completa: lo pegajoso vuelve al flujo y lo fijo del shell (dock) se oculta, para no tapar el contenido.
      await page.evaluate(() => {
        window.scrollTo(0, 0);
        for (const el of document.querySelectorAll('body *')) {
          const pos = getComputedStyle(el).position;
          if (pos === 'fixed') el.style.display = 'none'; else if (pos === 'sticky') el.style.position = 'static';
        }
      });
    }
    await page.screenshot({ path: join(DIR, `${nombre}.png`), fullPage: !!o.completa });
    // Diálogo más alto que la ventana: se guarda también entero.
    if (ancho < 600 && (await page.getByRole('dialog').count()) > 0) {
      await page.setViewportSize({ width: ancho, height: 1500 });
      await page.waitForTimeout(200);
      await page.getByRole('dialog').last().screenshot({ path: join(DIR, `${nombre}-entero.png`) });
    }
  } catch (e) {
    errores.push(`FALLO: ${e.message.split('\n')[0]}`);
  }
  resultados.push({ nombre, errores: errores.filter((t) => !/React DevTools/.test(t)) });
  await ctx.close();
}

const browser = await chromium.launch({ headless: true });
try {
  for (const v of VISTAS) {
    if (!v[0].startsWith(SOLO)) continue;
    await capturar(browser, v, { ancho: 1366, alto: 768, tema: 'claro' });
    if (v[2]?.tres || v[2]?.movil) await capturar(browser, v, { ancho: 375, alto: 812, tema: 'claro' });
    if (v[2]?.tres) {
      await capturar(browser, v, { ancho: 1366, alto: 768, tema: 'oscuro' });
      await capturar(browser, v, { ancho: 375, alto: 812, tema: 'oscuro' });
    }
  }
} finally {
  await browser.close();
}
for (const r of resultados) console.log(`${r.errores.length ? 'REVISAR' : 'OK     '} ${r.nombre}${r.errores.map((x) => `\n        ${x}`).join('')}`);
console.log(`\n${resultados.length} capturas · ${resultados.filter((r) => r.errores.length).length} por revisar`);
