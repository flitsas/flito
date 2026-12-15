// Humo + capturas de la maqueta «Consola por etapas y avisos» (Épica #15021, B5U). DESCARTABLE.
// Requiere la maqueta servida en :5195 (ver vite.config.mts). Uso, desde la raíz del repo:
//   node docs/ux/maquetas/epica-15021-consola-avisos/capturar.mjs [prefijo]   (sin prefijo: todas las vistas)
// Cada vista: carga, espera su texto clave, junta errores de consola y guarda la captura en capturas/.
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const BASE = 'http://localhost:5195/';
const DIR = join(dirname(fileURLToPath(import.meta.url)), 'capturas');

/** [vista, texto que debe verse, opciones]. `principal`: también a 375 claro y a 1366 oscuro. `rol`: ?rol=… */
const CONSOLA = [
  ['hoy', 'Licencias pendientes de trámite', { principal: true, completo: true }],
  ['hoy-lt', 'Volver a Hoy'],
  ['en-camino', 'Recogido, sin viaje', { principal: true, completo: true }],
  ['en-flit', 'Llegó a FLIT'],
  ['entregas', 'Por despachar', { principal: true, completo: true }],
  ['entregas-cerradas', 'Para algo más antiguo'],
  ['historial', 'Todos los trámites aprobados', { principal: true }],
  ['historial-resultado', 'trámites en la logística', { principal: true, completo: true, bajarA: 'trámites en la logística' }],
  ['historial-tramites', 'Buscar en la tabla', { completo: true }],
  ['config-menu', 'Motivos de llegada'],
  ['config-parametros', 'Organismos en ruta', { completo: true }],
  ['perdida', 'Ya no tiene acceso'],
  ['campana', 'Ver todos los avisos', { principal: true }],
  ['bitacora', 'Últimos 90 días', { principal: true }],
];
const ESTADOS = [
  ['entregas-cargando', null, { estado: 'Cargando las entregas…' }],
  ['entregas-error', 'No pudimos cargar las entregas.'],
  ['entregas-vacio', 'No hay entregas en curso.'],
  ['historial-cargando', null, { estado: 'Buscando la placa…' }],
  ['historial-error', 'No pudimos buscar la placa.'],
  ['historial-vacio', 'No encontramos trámites de'],
  ['historial-invalida', 'Escriba la placa del vehículo.'],
  ['campana-cargando', null, { estado: 'Cargando avisos…' }],
  ['campana-error', 'No pudimos cargar sus avisos.'],
  ['campana-vacia', 'No tiene avisos sin ver.'],
  ['bitacora-cargando', null, { estado: 'Cargando sus avisos…' }],
  ['bitacora-error', 'No pudimos cargar sus avisos.'],
  ['bitacora-vacia', 'No tiene avisos de los últimos 90 días.'],
  ['bitacora-fin', 'No hay más avisos de los últimos 90 días.', { bajarA: 'No hay más avisos de los últimos 90 días.' }],
];
const ROLES = [
  ['hoy', 'Recogidas del', { rol: 'coordinador' }],
  ['config-menu', 'Direcciones de entrega', { rol: 'coordinador' }],
  ['campana', 'Ver todos los avisos', { rol: 'coordinador' }],
  ['historial-resultado', 'trámites en la logística', { rol: 'coordinador' }],
  ['entregas', 'Por despachar', { rol: 'compania' }],
  ['historial', 'Trámites aprobados', { rol: 'compania' }],
];
const MENSAJERO = [
  ['ruta-activar', 'Reciba sus paradas en el celular', { oscuro: true }],
  ['ruta-activando', 'Acepte el permiso que le pide el celular.'],
  ['ruta-iphone', 'Agregar a pantalla de inicio'],
  ['ruta-ios-viejo', 'Su iPhone necesita una actualización'],
  ['ruta-no-soportado', 'Este navegador no puede mostrar avisos'],
  ['ruta-denegado', 'Los avisos están bloqueados en este celular', { oscuro: true }],
  ['ruta-error', 'No pudimos activar los avisos'],
  ['ruta-sin-senal', 'Necesita señal para activar los avisos.'],
  ['ruta-activo', 'Avisos activos en este celular', { bajarA: 'Avisos activos en este celular' }],
  ['ruta-pospuesto', 'Avisos apagados en este celular', { bajarA: 'Avisos apagados en este celular' }],
  ['ruta-campana', 'Ver todos los avisos', { oscuro: true }],
  ['ruta-push', 'Nueva parada en su ruta'],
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
  const rol = opts?.rol ? `&rol=${opts.rol}` : '';
  const nombre = `${vista}${opts?.rol ? `-${opts.rol}` : ''}-${sufijo}`;
  try {
    await page.goto(`${BASE}?vista=${vista}${rol}&tema=${tema}`, { waitUntil: 'networkidle' });
    if (texto) await page.getByText(texto, { exact: false }).first().waitFor({ state: 'visible', timeout: 15000 });
    if (opts?.estado) await page.getByRole('status', { name: opts.estado }).first().waitFor({ state: 'visible', timeout: 15000 });
    await page.evaluate(() => document.fonts.ready);
    if (opts?.bajarA) await page.getByText(opts.bajarA, { exact: false }).first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(DIR, `${nombre}.png`) });
    if (opts?.completo && sufijo === '1366-claro') {
      // Página completa: lo pegajoso vuelve al flujo y lo fijo (dock del shell) se oculta, para no tapar el contenido.
      await page.evaluate(() => {
        window.scrollTo(0, 0);
        for (const el of document.querySelectorAll('body *')) {
          const pos = getComputedStyle(el).position;
          if (pos === 'fixed') el.style.display = 'none';
          else if (pos === 'sticky') el.style.position = 'static';
        }
      });
      await page.screenshot({ path: join(DIR, `${vista}${opts?.rol ? `-${opts.rol}` : ''}-1366-completo.png`), fullPage: true });
    }
  } catch (e) {
    ok = false;
    errores.push(`FALLO: ${e.message.split('\n')[0]}`);
  }
  const reales = errores.filter((t) => !/Download the React DevTools/.test(t));
  resultados.push({ vista: nombre, ok: ok && reales.length === 0, errores: reales });
  await ctx.close();
}

const ESCRITORIO = { ancho: 1366, alto: 768 };
const CELULAR = { ancho: 375, alto: 812 };

const browser = await chromium.launch({ headless: true });
try {
  for (const [vista, texto, opts] of CONSOLA) {
    await capturar(browser, vista, texto, opts, { ...ESCRITORIO, tema: 'claro', sufijo: '1366-claro' });
    if (opts?.principal) {
      await capturar(browser, vista, texto, opts, { ...CELULAR, tema: 'claro', sufijo: '375-claro' });
      await capturar(browser, vista, texto, opts, { ...ESCRITORIO, tema: 'oscuro', sufijo: '1366-oscuro' });
    }
  }
  for (const [vista, texto, opts] of ESTADOS) {
    await capturar(browser, vista, texto, opts, { ...ESCRITORIO, tema: 'claro', sufijo: '1366-claro' });
  }
  for (const [vista, texto, opts] of ROLES) {
    await capturar(browser, vista, texto, opts, { ...ESCRITORIO, tema: 'claro', sufijo: '1366-claro' });
  }
  await capturar(browser, 'hoy', 'Recogidas del', { rol: 'coordinador' }, { ...CELULAR, tema: 'claro', sufijo: '375-claro' });
  for (const [vista, texto, opts] of MENSAJERO) {
    await capturar(browser, vista, texto, opts, { ...CELULAR, tema: 'claro', sufijo: '375-claro' });
    if (opts?.oscuro) await capturar(browser, vista, texto, opts, { ...CELULAR, tema: 'oscuro', sufijo: '375-oscuro' });
  }
} finally {
  await browser.close();
}

for (const r of resultados) console.log(`${r.ok ? 'OK   ' : 'FALLO'} ${r.vista}${r.errores.length ? `  ← ${r.errores.join(' | ')}` : ''}`);
const fallos = resultados.filter((r) => !r.ok).length;
console.log(`\n${resultados.length} vistas · ${fallos} con fallo`);
process.exit(fallos ? 1 : 0);
