// Humo + capturas de la maqueta «En camino y En FLIT» (Épica #15021, B3U). DESCARTABLE.
// Requiere la maqueta servida en :5192 (ver vite.config.mts). Uso, desde la raíz del repo y bajo el candado de procesos
// pesados:  flock -w 540 /tmp/flito-proceso-pesado.lock node docs/ux/maquetas/epica-15021-tramos-en-flit/capturar.mjs [prefijo]
// Cada vista: carga, espera su texto clave, junta errores de consola y guarda la captura en capturas/.
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const BASE = 'http://localhost:5192/';
const DIR = join(dirname(fileURLToPath(import.meta.url)), 'capturas');
const ALTO_MODAL = 1120;

/** [vista, texto que debe verse, opciones] · `modal`: viewport alto · `completo`: además, página completa. */
const OPERACIONES = [
  ['en-camino', 'Recibí todo lo de Ana Prueba (7)', { completo: true }],
  ['en-camino-cargando', null, { rol: 'Cargando lo que viene en camino' }],
  ['en-camino-error', 'No pudimos cargar lo que viene en camino.'],
  ['en-camino-vacio', 'Nada en camino a FLIT.'],
  ['en-camino-no-llego', 'Marcar «No llegó»', { modal: true }],
  ['en-camino-excepcion', 'Recibí 6 de Ana Prueba', { bajarA: 'Recibí 6 de Ana Prueba' }],
  ['en-camino-recibido', 'Recibidos en FLIT: 7 documentos de Ana Prueba.'],
  ['correo-seleccion', 'Recibir por correo (3 de 4)', { bajarA: 'Llegan por correo' }],
  ['correo', 'Recibir 3 documentos', { modal: true }],
  ['correo-validacion', 'Escriba la transportadora que trajo el envío.', { modal: true }],
  ['correo-error-ot', 'No se recibió nada.', { modal: true }],
  ['en-flit', 'Marque los que salen.', { completo: true }],
  ['en-flit-seleccion', 'Programar entrega (3)'],
  ['en-flit-cargando', null, { rol: 'Cargando lo que está en FLIT' }],
  ['en-flit-error', 'No pudimos cargar lo que está en FLIT.'],
  ['en-flit-vacio', 'No hay documentos en FLIT.'],
  ['programar', 'Dirección de entrega', { modal: true }],
  ['programar-sin-direccion', 'La entrega sale sin dirección', { modal: true }],
  ['programar-error-docs', 'No se programó nada.', { modal: true }],
  ['programar-error-mensajero', 'ya no está disponible para entregas', { modal: true }],
  ['salida-paqueteria', 'Registrar salida por paquetería', { modal: true }],
  ['salida-validacion', 'Escriba el número de guía', { modal: true }],
  ['salida-tercero', 'Firma de quien recoge', { modal: true, firmar: 'Entregar a Marta Ejemplo' }],
  ['despachar', 'Despachar a Ana Prueba', { modal: true }],
  ['actas', 'Recibir en «En camino»'],
  ['motivos', 'Del sistema', { completo: true }],
  ['tarifas', 'Entrega de FLIT a cliente'],
  ['tarifas-lleno', 'Entrega de FLIT a cliente'],
  ['finanzas', 'Aplicar tarifa', { modal: true }],
  ['finanzas-externo', 'costo del envío', { modal: true }],
  ['finanzas-correo-tercero', 'Lo recogió un tercero en FLIT', { modal: true }],
  ['finanzas-sin-vigencia', 'No se aplicó la tarifa.', { modal: true }],
  ['fila-viaje', 'Viajes adicionales'],
];
const OSCURO = [
  ['en-camino', 'Recibí todo lo de Ana Prueba (7)'],
  ['en-flit-seleccion', 'Programar entrega (3)'],
  ['programar', 'Dirección de entrega', { modal: true }],
  ['salida-paqueteria', 'Registrar salida por paquetería', { modal: true }],
  ['finanzas', 'Aplicar tarifa', { modal: true }],
  ['tarifas', 'Entrega de FLIT a cliente'],
];
const PROVEEDOR = [
  ['en-camino', 'En camino a FLIT', { completo: true }],
  ['en-flit', 'Marque los que salen.', { completo: true }],
  ['programar', 'Dirección de entrega', { modal: true }],
  ['actas', 'Operaciones de FLITO la despacha'],
];
/** Operaciones en celular: lo que puede hacerse de pie en la recepción de FLIT. */
const OPERACIONES_375 = [
  ['en-camino', 'Recibí todo lo de Ana Prueba (7)', { completo: true }],
  ['en-flit-seleccion', 'Programar entrega (3)', { completo: true }],
  ['programar', 'Dirección de entrega'],
  ['salida-tercero', 'Firma de quien recoge', { firmar: 'Entregar a Marta Ejemplo' }],
  ['correo', 'Recibir 3 documentos'],
];
const MENSAJERO = [
  ['ruta-entregas', 'Esperando confirmación de FLIT', { completo: true }],
  ['ruta-paso-entrega', 'Licencias de este viaje', { completo: true, firmar: 'Confirmar entrega' }],
  ['ruta-paso-entrega-error', 'Escriba el nombre completo de quien recibe.', { bajarA: 'Escriba el nombre completo de quien recibe.' }],
];

const resultados = [];
const SOLO = process.argv[2] ?? '';
const toca = (vista) => vista.startsWith(SOLO);

async function firmar(page, despues) {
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
  await page.getByText(despues, { exact: false }).last().waitFor({ state: 'visible' });
}

async function capturar(browser, vista, texto, opts, { ancho, alto, tema, rol, sufijo }) {
  if (!toca(vista)) return;
  const h = opts?.modal && ancho > 500 ? ALTO_MODAL : alto;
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
    if (opts?.firmar) await firmar(page, opts.firmar);
    if (opts?.bajarA) await page.getByText(opts.bajarA, { exact: false }).first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(DIR, `${vista}-${sufijo}.png`) });
    if (opts?.completo && sufijo.endsWith('claro')) {
      // Página completa: lo pegajoso vuelve al flujo y lo fijo (dock del shell, toasts) se oculta para no tapar el contenido.
      await page.evaluate(() => {
        window.scrollTo(0, 0);
        for (const el of document.querySelectorAll('body *')) {
          const pos = getComputedStyle(el).position;
          if (pos === 'fixed') el.style.display = 'none';
          else if (pos === 'sticky') el.style.position = 'static';
        }
      });
      await page.screenshot({ path: join(DIR, `${vista}-${sufijo}-completo.png`), fullPage: true });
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
  for (const [v, t, o] of OPERACIONES) await capturar(browser, v, t, o, { ancho: 1366, alto: 768, tema: 'claro', sufijo: '1366-claro' });
  for (const [v, t, o] of OSCURO) await capturar(browser, v, t, o, { ancho: 1366, alto: 768, tema: 'oscuro', sufijo: '1366-oscuro' });
  for (const [v, t, o] of PROVEEDOR) {
    await capturar(browser, v, t, o, { ancho: 1366, alto: 768, tema: 'claro', rol: 'proveedor', sufijo: '1366-proveedor-claro' });
  }
  for (const [v, t, o] of OPERACIONES_375) await capturar(browser, v, t, o, { ancho: 375, alto: 812, tema: 'claro', sufijo: '375-claro' });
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
