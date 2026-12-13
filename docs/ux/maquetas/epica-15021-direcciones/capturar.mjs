// Humo + capturas de la maqueta «Direcciones de entrega» (Épica #15021, B4). DESCARTABLE. Calco del de B3U.
// Requiere la maqueta servida en :5193 (ver vite.config.mts). Uso, desde la raíz del repo y bajo el candado de procesos
// pesados:  flock -w 540 /tmp/flito-proceso-pesado.lock node docs/ux/maquetas/epica-15021-direcciones/capturar.mjs [prefijo]
// Cada vista: carga, espera su texto clave, junta errores de consola y guarda la captura en capturas/.
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const BASE = 'http://localhost:5193/';
const DIR = join(dirname(fileURLToPath(import.meta.url)), 'capturas');
const ALTO_MODAL = 1120;

/**
 * [vista, texto que debe verse, opciones] · `modal`: viewport alto · `completo`: además, página completa ·
 * `rol`: espera un role=status con ese nombre · `menu`: abre el ⋮ con ese nombre accesible antes de capturar ·
 * `clic`: pulsa el botón con ese nombre antes de capturar · `bajarA`: desplaza hasta ese texto.
 */
const OPERACIONES = [
  ['direcciones', 'Sucursal Puerto Arena', { completo: true }],
  ['direcciones-menu', 'Sucursal Puerto Arena', { vista: 'direcciones', menu: 'Acciones de Bodega Norte', esperar: 'Marcar como predeterminada' }],
  ['direcciones-elegir', 'Elija una compañía para ver sus direcciones de entrega.'],
  ['direcciones-cargando', null, { rol: 'Cargando las direcciones de Leasing Prueba S.A.' }],
  ['direcciones-error', 'No pudimos cargar las direcciones de entrega.'],
  ['direcciones-vacia', 'todavía no tiene direcciones de entrega', { altoVentana: ALTO_MODAL }],
  ['direcciones-editar', 'Editar «Bodega Norte»', { altoVentana: ALTO_MODAL }],
  ['direcciones-alias-409', 'Ya existe una dirección con el alias «Sede principal»', { altoVentana: ALTO_MODAL }],
  ['direcciones-tope', 'tiene 50 direcciones guardadas, el máximo', { altoVentana: ALTO_MODAL }],
  ['direcciones-desactivar', 'Es la predeterminada.', { altoVentana: ALTO_MODAL }],
  ['ficha-direcciones', 'Editar · Leasing Prueba S.A.', { modal: true }],
  ['programar', 'Dirección guardada', { modal: true }],
  ['programar-otra', 'Guardar para la próxima', { modal: true }],
  ['programar-alias-409', 'Ya existe una dirección guardada con el alias «Bodega Norte»', { modal: true }],
  ['programar-sin-libreta', 'Tomada de la ficha de la compañía.', { modal: true }],
  ['programar-sin-direccion', 'La entrega sale sin dirección', { modal: true }],
  ['programar-elegir', 'Elija una dirección guardada, o cambie a', { modal: true }],
  ['programar-tope', 'Esta vale solo para esta entrega', { modal: true }],
  ['programar-cargando', null, { modal: true, rol: 'Cargando las direcciones guardadas de Leasing Prueba S.A.' }],
  ['programar-error', 'No pudimos cargar las direcciones guardadas.', { modal: true }],
  ['salida', 'Registrar salida por paquetería', { modal: true }],
];
const OSCURO = [
  ['direcciones', 'Sucursal Puerto Arena'],
  ['programar', 'Dirección guardada', { modal: true }],
  ['programar-otra', 'Guardar para la próxima', { modal: true }],
];
const PROVEEDOR = [
  ['direcciones', 'Sucursal Puerto Arena'],
  ['programar', 'Dirección guardada', { modal: true }],
];
/** Celular: el selector dentro del modal y la libreta (comprobación de responsive). */
const OPERACIONES_375 = [
  ['programar', 'Dirección guardada', { modal: true, completo: true }],
  ['programar-otra', 'Guardar para la próxima', { modal: true, completo: true }],
  ['direcciones', 'Sucursal Puerto Arena', { completo: true }],
];
const MENSAJERO = [
  ['ruta-entregas', 'Recoger en FLIT y entregar', { completo: true }],
  ['ruta-paso-entrega', 'Dónde entregar', { completo: true }],
];

const resultados = [];
const SOLO = process.argv[2] ?? '';
const toca = (nombre) => nombre.startsWith(SOLO);

async function capturar(browser, nombre, texto, opts, { ancho, alto, tema, rol, sufijo }) {
  if (!toca(nombre)) return;
  const vista = opts?.vista ?? nombre;
  const h = opts?.altoVentana ?? (opts?.modal && ancho > 500 ? ALTO_MODAL : alto);
  const ctx = await browser.newContext({ viewport: { width: ancho, height: h }, deviceScaleFactor: 1, locale: 'es-CO' });
  const page = await ctx.newPage();
  const errores = [];
  page.on('console', (m) => { if (m.type() === 'error') errores.push(m.text()); });
  page.on('pageerror', (e) => errores.push(String(e)));
  let ok = true;
  try {
    await page.goto(`${BASE}?vista=${vista}&tema=${tema}${rol ? `&rol=${rol}` : ''}`, { waitUntil: 'networkidle' });
    if (texto) await page.getByText(texto, { exact: false }).first().waitFor({ state: 'visible', timeout: 15000 });
    if (opts?.rol) await page.getByRole('status', { name: opts.rol }).waitFor({ state: 'visible', timeout: 15000 });
    await page.evaluate(() => document.fonts.ready);
    if (opts?.menu) {
      await page.getByRole('button', { name: opts.menu }).click();
      await page.getByText(opts.esperar, { exact: false }).first().waitFor({ state: 'visible', timeout: 5000 });
    }
    if (opts?.bajarA) await page.getByText(opts.bajarA, { exact: false }).first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(DIR, `${nombre}-${sufijo}.png`) });
    if (opts?.completo && sufijo.endsWith('claro')) {
      if (opts?.modal) {
        // Modal en celular: el diálogo se desplaza por dentro, así que se alarga la ventana para verlo entero.
        await page.setViewportSize({ width: ancho, height: 2000 });
        await page.waitForTimeout(400);
        await page.screenshot({ path: join(DIR, `${nombre}-${sufijo}-completo.png`) });
      } else {
        // Página completa: lo pegajoso vuelve al flujo y lo fijo (dock del shell, toasts) se oculta para no tapar el contenido.
        await page.evaluate(() => {
          window.scrollTo(0, 0);
          for (const el of document.querySelectorAll('body *')) {
            const pos = getComputedStyle(el).position;
            if (pos === 'fixed') el.style.display = 'none';
            else if (pos === 'sticky') el.style.position = 'static';
          }
        });
        await page.screenshot({ path: join(DIR, `${nombre}-${sufijo}-completo.png`), fullPage: true });
      }
    }
  } catch (e) {
    ok = false;
    errores.push(`FALLO: ${e.message.split('\n')[0]}`);
  }
  const reales = errores.filter((t) => !/Download the React DevTools/.test(t));
  resultados.push({ vista: `${nombre}-${sufijo}`, ok: ok && reales.length === 0, errores: reales });
  await ctx.close();
}

const browser = await chromium.launch({ headless: true });
try {
  for (const [v, t, o] of OPERACIONES) await capturar(browser, v, t, o, { ancho: 1366, alto: 768, tema: 'claro', sufijo: '1366-claro' });
  for (const [v, t, o] of OSCURO) await capturar(browser, v, t, o, { ancho: 1366, alto: 768, tema: 'oscuro', sufijo: '1366-oscuro' });
  for (const [v, t, o] of PROVEEDOR) {
    await capturar(browser, v, t, o, { ancho: 1366, alto: 768, tema: 'claro', rol: 'proveedor', sufijo: '1366-proveedor-claro' });
  }
  for (const [v, t, o] of OPERACIONES_375) await capturar(browser, v, t, o, { ancho: 375, alto: 812, tema: 'claro', sufijo: '375-claro' });
  // «Mi ruta» también a 1366 (el mensajero puede abrirla en un computador): solo el paso de entrega.
  await capturar(browser, 'ruta-paso-entrega', 'Dónde entregar', {}, { ancho: 1366, alto: 768, tema: 'claro', sufijo: '1366-claro' });
  for (const [v, t, o] of MENSAJERO) {
    await capturar(browser, v, t, o, { ancho: 375, alto: 812, tema: 'claro', sufijo: '375-claro' });
    await capturar(browser, v, t, o, { ancho: 375, alto: 812, tema: 'oscuro', sufijo: '375-oscuro' });
  }
} finally {
  await browser.close();
}

for (const r of resultados) console.log(`${r.ok ? 'OK   ' : 'FALLO'} ${r.vista}${r.errores.length ? `  ← ${r.errores.join(' | ')}` : ''}`);
const fallos = resultados.filter((r) => !r.ok).length;
console.log(`\n${resultados.length} vistas · ${fallos} con fallo`);
process.exit(fallos ? 1 : 0);
