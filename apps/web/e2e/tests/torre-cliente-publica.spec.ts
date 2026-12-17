// FLITO — Torre de control del cliente por enlace sin login (Épica #14682, B2: vista pública).
//
// Mock total: `/api/public/torre-cliente/*` se sirve con `page.route` (el catch-all de `fixtures` tapa el resto),
// ninguna llamada llega a un backend real. Datos ficticios: placas serie `ZZ`, compañías y gestores de
// `helpers/datos-demo.ts`.
//
// Lo que se cubre (diseño §8, UX aprobada): token SOLO en el fragmento y en el body (el fragmento se queda en la
// barra para que recargar funcione; nunca va en la URL de un request), 404 / hash mal formado = «enlace no válido» sin request, inactiva sin cifras, sin datos, tablero lleno,
// un bloque con error no tumba los demás y su reintento funciona, cargando con `aria-busy`, clic en cifra → panel
// con el mismo total, cifra 0 no clicable, tema propio (oscuro por defecto, no toca `flit-tema`) y 375 px sin
// desborde horizontal.
//
// B3 (Excel, UX §4.7, §5.4 y §9.2): «Descargar Excel» de la página (libro del rango vigente) y del panel (el corte,
// con la placa), con el nombre del `Content-Disposition`, el token solo en el body, los errores 422/429/503 con copy
// pulido, sin botón en «inactiva» ni «sin datos» y el del panel deshabilitado con el conjunto vacío.
import type { Page, Request } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { EMPRESAS_DEMO, NOMBRES_DEMO } from '../helpers/datos-demo';

const TOKEN = `${'Z'.repeat(20)}_-${'a'.repeat(21)}`;
const CLIENTE = EMPRESAS_DEMO[0];
const HIJAS = [EMPRESAS_DEMO[1], EMPRESAS_DEMO[2]];
const RUTA_CONSULTAR = '**/api/public/torre-cliente/consultar';
const RUTA_DETALLE = '**/api/public/torre-cliente/detalle';
const RUTA_EXPORTAR = '**/api/public/torre-cliente/exportar';
const RUTA_EXPORTAR_DETALLE = '**/api/public/torre-cliente/detalle/exportar';
const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const libro = (nombre: string) => ({
  status: 200, contentType: MIME_XLSX, headers: { 'Content-Disposition': `attachment; filename="${nombre}"` }, body: Buffer.from('PK-libro-de-prueba'),
});

type Json = Record<string, unknown>;
const c = (valor: number, origen: string, corte?: { dimension: string; valor: string | null }, hoy?: boolean): Json => ({
  valor, detalle: valor === 0 ? null : { origen, ...(corte ? { corte } : {}), ...(hoy ? { hoy } : {}) },
});
const ok = (datos: unknown) => ({ estado: 'ok', datos });
const serie = (vals: number[]) => vals.map((v, i) => ({ clave: `2026-12-0${i + 1}`, etiqueta: String(i + 1), valor: v, parcial: i === vals.length - 1 }));

const ALERTAS: [string, string, number, string, string][] = [
  ['borrador_abandonado', 'Borradores abandonados', 12, 'atencion', 'alerta_borrador_abandonado'],
  ['sin_respuesta_organismo', 'Radicados sin respuesta', 9, 'atencion', 'alerta_sin_respuesta_organismo'],
  ['soat_por_vencer', 'SOAT por vencer', 7, 'atencion', 'alerta_soat_por_vencer'],
  ['soat_sin_gestion', 'SOAT sin soporte', 14, 'critico', 'alerta_soat_sin_gestion'],
  ['impuesto_sin_gestion', 'Impuestos sin soporte', 0, 'ok', 'alerta_impuesto_sin_gestion'],
  ['aprobado_sin_soporte', 'Aprobados sin soporte de pago', 0, 'ok', 'alerta_aprobado_sin_soporte'],
  ['retenido', 'Trámites retenidos', 0, 'ok', 'alerta_retenido'],
];

const fila = (clave: string | null, etiqueta: string, creados: number, hoy: number, aprobados: number, dim: string) => ({
  clave, etiqueta,
  creados: c(creados, 'creados', { dimension: dim, valor: clave }),
  hoy: c(hoy, 'creados', { dimension: dim, valor: clave }, true),
  aprobados: c(aprobados, 'aprobados', { dimension: dim, valor: clave }),
});
const filaOrg = (clave: string | null, etiqueta: string, cr: number, hoy: number, ap: number, rech: number, dias: number | null) => ({
  ...fila(clave, etiqueta, cr, hoy, ap, 'organismo'),
  pctRechazo: cr ? (rech / cr) * 100 : null,
  rechazados: c(rech, 'rechazados_de_creados', { dimension: 'organismo', valor: clave }),
  medianaDiasRespuesta: dias,
});
const tabla = (filas: Json[], total: Json) => ({ filas, otros: null, total });

function bloques(): Json {
  return {
    alertas: ok(ALERTAS.map(([clave, etiqueta, n, severidad, origen]) => ({
      ...c(n, origen), clave, etiqueta, severidad, umbral: null,
      frase: n === 0 ? 'Al día: ninguno pasa su límite.' : `${n} pasan su límite hoy.`,
      definicion: `Definición de prueba de ${etiqueta.toLowerCase()}.`,
    }))),
    indicadores: ok({
      agrupacion: 'dia',
      creados: { ...c(420, 'creados'), anterior: 375, variacionPct: 12, serie: serie([52, 51, 44, 56, 50, 46, 58, 54, 9]) },
      aprobados: { ...c(180, 'aprobados'), anterior: 188, variacionPct: -4.3, serie: serie([20, 31, 0, 24, 22, 18, 26, 30, 9]) },
      tasaAprobacion: { pct: 42.9, anteriorPct: 46, numerador: c(180, 'aprobados_de_creados'), denominador: c(420, 'creados'), radicados: c(310, 'radicados_de_creados'), serie: serie([38, 45, 40, 48, 42, 45, 40, 42, 42]) },
      tiempoAprobacion: { medianaDias: 6, p90Dias: 14, anteriorMedianaDias: 7, base: c(180, 'aprobados'), serie: serie([7, 6, 7, 6, 6, 5, 6, 6, 6]) },
      enCurso: {
        total: c(312, 'en_curso'),
        porEstado: [
          { clave: 'enviado', etiqueta: 'Enviado al organismo', n: c(98, 'en_curso', { dimension: 'flit_estado', valor: 'enviado' }) },
          { clave: 'radicado', etiqueta: 'Radicado', n: c(87, 'en_curso', { dimension: 'flit_estado', valor: 'radicado' }) },
          { clave: 'revision', etiqueta: 'En revisión', n: c(127, 'en_curso', { dimension: 'flit_estado', valor: 'revision' }) },
        ],
      },
    }),
    tendencia: ok({
      agrupacion: 'dia',
      puntos: [52, 51, 44, 56, 50, 46, 58, 54, 9].map((v, i) => ({
        clave: `2026-12-0${i + 1}`, etiqueta: `${i + 1} dic`, parcial: i === 8,
        creados: c(v, 'creados', { dimension: 'dia', valor: `2026-12-0${i + 1}` }),
        aprobados: c([20, 31, 0, 24, 22, 18, 26, 30, 9][i], 'aprobados', { dimension: 'dia', valor: `2026-12-0${i + 1}` }),
      })),
    }),
    avance: ok({ pasos: [
      { paso: 'creado', n: c(420, 'creados'), pct: 100 },
      { paso: 'radicado', n: c(310, 'radicados_de_creados'), pct: 73.8 },
      { paso: 'aprobado', n: c(180, 'aprobados_de_creados'), pct: 42.9 },
    ] }),
    antiguedad: ok({
      total: c(312, 'en_curso'),
      tramos: [['0_2', '0–2 días', 101], ['3_7', '3–7 días', 104], ['8_15', '8–15 días', 65], ['16_30', '16–30 días', 24], ['mas_30', 'Más de 30', 18]]
        .map(([tramo, etiqueta, n]) => ({ tramo, etiqueta, n: c(n as number, 'en_curso', { dimension: 'tramo_antiguedad', valor: tramo as string }), pct: ((n as number) / 312) * 100 })),
    }),
    porOrganismo: ok({
      filas: [filaOrg('05001', 'Medellín', 210, 6, 88, 8, 5), filaOrg('05266', 'Envigado', 132, 3, 61, 3, 4), filaOrg('05088', 'Bello', 66, 0, 31, 0, 9), filaOrg(null, 'Sin organismo', 12, 0, 0, 0, null)],
      otros: null,
      total: filaOrg('__total__', 'Total', 420, 9, 180, 11, 6),
    }),
    porGestor: ok(tabla([fila(NOMBRES_DEMO[2], NOMBRES_DEMO[2], 140, 4, 62, 'gestor'), fila(NOMBRES_DEMO[3], NOMBRES_DEMO[3], 118, 2, 51, 'gestor'), fila(null, 'Sin gestor', 16, 0, 6, 'gestor')], fila('__total__', 'Total', 420, 9, 180, 'gestor'))),
    porEstado: ok(tabla([fila('aprobado', 'Aprobado', 180, 0, 180, 'flit_estado'), fila('borrador', 'Borrador', 41, 4, 0, 'flit_estado')], fila('__total__', 'Total', 420, 9, 180, 'flit_estado'))),
    porTipo: ok(tabla([fila('traspaso', 'Traspaso', 168, 4, 70, 'tipo_tramite'), fila('matricula', 'Matrícula inicial', 104, 3, 40, 'tipo_tramite')], fila('__total__', 'Total', 420, 9, 180, 'tipo_tramite'))),
    porCompania: ok(tabla([fila('1', CLIENTE, 230, 5, 100, 'compania'), fila('2', HIJAS[0], 120, 3, 50, 'compania'), fila('3', HIJAS[1], 70, 1, 30, 'compania')], fila('__total__', 'Total', 420, 9, 180, 'compania'))),
    soat: ok({
      pagados: c(64, 'soat_pagados'),
      vigencia: { vigente: c(301, 'soat_vigencia', { dimension: 'vigencia', valor: 'vigente' }), sinRegistro: c(6, 'soat_vigencia', { dimension: 'vigencia', valor: 'sin_registro' }), noVerificado: c(12, 'soat_vigencia', { dimension: 'vigencia', valor: 'no_verificado' }) },
      porVencer: c(7, 'soat_por_vencer'),
      porVencerPorSemana: [['2026-12-14', 3], ['2026-12-21', 2], ['2026-12-28', 2]].map(([semana, n]) => ({ semana, n: c(n as number, 'soat_por_vencer', { dimension: 'semana', valor: semana as string }) })),
    }),
    impuestos: ok({
      porEstado: [['pendiente', 'Pendiente de pago', 22], ['pagado', 'Pagado', 140], ['novedad', 'Con novedad', 9]]
        .map(([estado, etiqueta, n]) => ({ estado, etiqueta, n: c(n as number, 'impuestos_por_estado', { dimension: 'estado', valor: estado as string }) })),
      novedades: { diferenciaValor: c(5, 'impuestos_con_diferencia'), direccion: c(4, 'impuestos_direccion_pendiente') },
    }),
    derechos: ok({ pagados: c(120, 'derechos_pagados'), conSoporte: c(100, 'derechos_con_soporte'), sinSoporte: c(20, 'derechos_sin_soporte') }),
  };
}

const CLIENTE_DTO = { nombre: CLIENTE, esCabeza: true, companias: [CLIENTE, ...HIJAS] };
const RANGO = { desde: '2026-12-01', hasta: '2026-12-09' };
function activa(cambios: Json = {}): Json {
  return {
    estado: 'activa', cliente: CLIENTE_DTO, rango: RANGO, periodoAnterior: { desde: '2026-11-01', hasta: '2026-11-09' },
    hoy: '2026-12-09', generadoEn: '2026-12-09T15:42:00.000Z', bloques: { ...bloques(), ...cambios },
  };
}

function detalle(body: Json): Json {
  const tamano = Number(body.tamano ?? 25);
  const placa = typeof body.placa === 'string' ? body.placa : '';
  const todas = Array.from({ length: 210 }, (_, i) => `ZZ${String.fromCharCode(65 + (i % 26))}${String(100 + i).slice(-3)}`);
  const filtradas = todas.filter((p) => p.startsWith(placa));
  return {
    origen: body.origen, corte: body.corte ?? null, hoy: false, etiqueta: 'Trámites creados', definicion: 'Trámites creados en el periodo elegido.',
    total: 210,
    columnas: [
      { id: 'placa', etiqueta: 'Placa', tipo: 'texto' }, { id: 'tipo_tramite', etiqueta: 'Tipo de trámite', tipo: 'texto' },
      { id: 'estado', etiqueta: 'Estado', tipo: 'texto' }, { id: 'creado_en', etiqueta: 'Creado', tipo: 'fecha' }, { id: 'gestor', etiqueta: 'Gestor', tipo: 'texto' },
    ],
    filas: filtradas.slice(0, tamano).map((p, i) => ({ placa: p, tipo_tramite: 'Traspaso', estado: 'Radicado', creado_en: '2026-12-0' + ((i % 9) + 1), gestor: NOMBRES_DEMO[2] })),
    pagina: Number(body.pagina ?? 1), tamano, truncado: false, rango: RANGO, generadoEn: '2026-12-09T15:42:00.000Z',
  };
}

const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

async function abrir(page: Page, respuesta: Json | ((n: number) => { status?: number; body: unknown }), hash = TOKEN) {
  const pedidos: Request[] = [];
  let n = 0;
  await page.route(RUTA_CONSULTAR, async (route) => {
    pedidos.push(route.request());
    n += 1;
    const r = typeof respuesta === 'function' ? respuesta(n) : { body: respuesta };
    await route.fulfill(json(r.body, r.status ?? 200));
  });
  await page.goto(`/torre-cliente#${hash}`);
  return pedidos;
}

test.describe('Torre de control del cliente por enlace (/torre-cliente)', () => {
  test('sin fragmento o con fragmento mal formado: «Enlace no válido» sin llamar al API', async ({ page }) => {
    let llamadas = 0;
    await page.route('**/api/public/torre-cliente/**', (route) => { llamadas += 1; return route.fulfill(json({ error: 'Enlace no válido' }, 404)); });
    await page.goto('/torre-cliente');
    await expect(page.getByText('Este enlace no es válido.')).toBeVisible();
    await page.goto('/torre-cliente#corto');
    await expect(page.getByText('Este enlace no es válido.')).toBeVisible();
    await page.goto(`/torre-cliente#${TOKEN}!`);
    await expect(page.getByText('Este enlace no es válido.')).toBeVisible();
    expect(llamadas).toBe(0);
  });

  test('404 del API: misma pantalla de enlace no válido, como aviso de página', async ({ page }) => {
    await abrir(page, () => ({ status: 404, body: { error: 'Enlace no válido' } }));
    await expect(page.getByText('Este enlace no es válido.')).toBeVisible();
    await expect(page.getByText(/Pida el enlace vigente/)).toBeVisible();
  });

  test('429: copy pulido y Reintentar (nunca el error crudo)', async ({ page }) => {
    // La respuesta depende de una fase que cambia el test (no del número de pedido: en dev, StrictMode lanza y aborta
    // un primer pedido al montar).
    let limitado = true;
    const pedidos = await abrir(page, () => (limitado ? { status: 429, body: { error: 'Too many requests' } } : { body: activa() }));
    await expect(page.getByText(/Demasiadas consultas seguidas/)).toBeVisible();
    await expect(page.getByText('Too many requests')).toHaveCount(0);
    const antes = pedidos.length;
    limitado = false;
    await page.getByRole('button', { name: 'Reintentar' }).click();
    await expect(page.getByRole('heading', { level: 1, name: CLIENTE })).toBeVisible();
    expect(pedidos.length).toBe(antes + 1);
  });

  test('503: copy pulido y Reintentar (nunca el error crudo)', async ({ page }) => {
    let caido = true;
    const pedidos = await abrir(page, () => (caido ? { status: 503, body: { error: 'CRUDO-503', motivo: 'no_disponible' } } : { body: activa() }));
    await expect(page.getByText('No pudimos cargar la torre de control.')).toBeVisible();
    await expect(page.getByText('La torre no está disponible en este momento. Intente más tarde.')).toBeVisible();
    await expect(page.getByText('CRUDO-503')).toHaveCount(0);
    const antes = pedidos.length;
    caido = false;
    await page.getByRole('button', { name: 'Reintentar' }).click();
    await expect(page.getByRole('heading', { level: 1, name: CLIENTE })).toBeVisible();
    expect(pedidos.length).toBe(antes + 1);
  });

  test('inactiva: aviso sin cifras', async ({ page }) => {
    await abrir(page, { estado: 'inactiva', cliente: { nombre: CLIENTE } });
    await expect(page.getByRole('heading', { level: 1, name: CLIENTE })).toBeVisible();
    await expect(page.getByText('La torre de control de este cliente está inactiva.')).toBeVisible();
    await expect(page.getByText('Torre inactiva')).toBeVisible();
    await expect(page.getByText('Trámites creados')).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Periodo' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Descargar Excel' })).toHaveCount(0);
  });

  test('sin datos: aviso de página', async ({ page }) => {
    await abrir(page, { estado: 'sin_datos', cliente: CLIENTE_DTO, rango: RANGO, hoy: '2026-12-09' });
    await expect(page.getByText('Sin datos para este cliente.')).toBeVisible();
    await expect(page.getByText('Alertas de hoy')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Descargar Excel' })).toHaveCount(0);
  });

  test('lleno: alertas, KPI, gráficas, tablas y servicios; token solo en el body', async ({ page }) => {
    const pedidos = await abrir(page, activa());
    await expect(page.getByRole('heading', { level: 1, name: CLIENTE })).toBeVisible();
    // Las 7 alertas, también las que están en 0, cada una con su frase y su definición.
    await expect(page.locator('[data-alerta]')).toHaveCount(7);
    await expect(page.getByText('SOAT sin soporte', { exact: true })).toBeVisible();
    await expect(page.getByText('14 pasan su límite hoy.')).toBeVisible();
    await page.locator('[data-alerta="soat_sin_gestion"]').getByRole('button', { name: /¿Cómo se calcula\?/ }).click();
    await expect(page.getByText('Definición de prueba de soat sin soporte.')).toBeVisible();
    // KPI
    await expect(page.getByText('Trámites creados', { exact: true })).toBeVisible();
    await expect(page.getByText('▲ 12 % frente al periodo anterior (375)')).toBeVisible();
    await expect(page.getByText('Tasa de aprobación')).toBeVisible();
    // Gráficas y tablas
    await expect(page.getByRole('heading', { name: 'Creados vs. aprobados por día' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Avance de los trámites creados' })).toBeVisible();
    await expect(page.getByText('Bello tiene la respuesta más lenta (9 días); Medellín, el mayor rechazo (4 %).')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Por compañía de la concesión' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'SOAT', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Derechos de tránsito', exact: true })).toBeVisible();
    // Token: en el body; en la página solo como fragmento (no se envía al servidor), que se queda para poder recargar.
    expect(new URL(page.url()).hash).toBe(`#${TOKEN}`);
    expect(pedidos[0].method()).toBe('POST');
    expect(pedidos[0].postDataJSON()).toEqual({ token: TOKEN });
    expect(pedidos[0].url()).not.toContain(TOKEN);
    expect(await page.evaluate(() => JSON.stringify(window.localStorage) + JSON.stringify(window.sessionStorage))).not.toContain(TOKEN);
    await expect(page.locator('meta[name="referrer"]')).toHaveAttribute('content', 'no-referrer');
  });

  test('recargar (F5) conserva la torre: el fragmento sigue en la barra y se vuelve a consultar', async ({ page }) => {
    const pedidos = await abrir(page, activa());
    await expect(page.getByRole('heading', { level: 1, name: CLIENTE })).toBeVisible();
    const antes = pedidos.length;
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: CLIENTE })).toBeVisible();
    expect(new URL(page.url()).hash).toBe(`#${TOKEN}`);
    expect(pedidos.length).toBeGreaterThan(antes);
    expect(pedidos.at(-1)?.postDataJSON()).toEqual({ token: TOKEN });
  });

  test('un bloque con error no tumba los demás y su reintento funciona', async ({ page }) => {
    let conError = true;
    await abrir(page, () => ({ body: conError ? activa({ antiguedad: { estado: 'error', motivo: 'tiempo_agotado' } }) : activa() }));
    const ant = page.getByRole('region', { name: 'Antigüedad de lo en curso' });
    await expect(ant.getByText('Este bloque tardó demasiado en cargar. Intente de nuevo.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Por organismo de tránsito' })).toBeVisible();
    await expect(page.locator('[data-alerta]')).toHaveCount(7);
    conError = false;
    await ant.getByRole('button', { name: 'Reintentar' }).click();
    await expect(ant.getByText('0–2 días')).toBeVisible();
    await expect(ant.getByText('Este bloque tardó demasiado en cargar. Intente de nuevo.')).toHaveCount(0);
  });

  test('cargando: la página anuncia aria-busy mientras consulta', async ({ page }) => {
    let liberar: () => void = () => undefined;
    const espera = new Promise<void>((r) => { liberar = r; });
    await page.route(RUTA_CONSULTAR, async (route) => { await espera; await route.fulfill(json(activa())); });
    await page.goto(`/torre-cliente#${TOKEN}`);
    await expect(page.locator('[aria-busy="true"]').first()).toBeVisible();
    await expect(page.getByRole('status', { name: 'Cargando la torre de control' })).toBeVisible();
    liberar();
    await expect(page.getByRole('heading', { level: 1, name: CLIENTE })).toBeVisible();
    await expect(page.getByRole('status', { name: 'Cargando la torre de control' })).toHaveCount(0);
  });

  test('clic en cifra → panel con el mismo total; token y origen en el body; placa en el body', async ({ page }) => {
    const detalles: Json[] = [];
    await page.route(RUTA_DETALLE, async (route) => {
      const body = route.request().postDataJSON() as Json;
      detalles.push(body);
      expect(route.request().url()).not.toContain(TOKEN);
      await route.fulfill(json(detalle(body)));
    });
    await abrir(page, activa());
    const cifra = page.getByRole('button', { name: 'Ver los 210 trámites de Creados · Medellín' });
    await expect(cifra).toHaveText('210');
    await cifra.click();
    const panel = page.getByRole('dialog', { name: 'Trámites creados' });
    await expect(panel.getByTestId('detalle-total')).toHaveText('210 trámites');
    await expect(panel.getByRole('cell', { name: 'ZZA100' })).toBeVisible();
    expect(detalles[0]).toMatchObject({ token: TOKEN, origen: 'creados', corte: { dimension: 'organismo', valor: '05001' }, pagina: 1, tamano: 25, ...RANGO });
    // Búsqueda por placa: viaja en el body; la URL de la página no cambia.
    await panel.getByLabel('Placa').fill('zzb');
    await panel.getByRole('button', { name: 'Buscar' }).click();
    await expect.poll(() => detalles.at(-1)?.placa).toBe('ZZB');
    expect(page.url()).not.toMatch(/ZZB|placa/i);
    expect(new URL(page.url()).hash).toBe(`#${TOKEN}`);
    // Tamaño de página
    await panel.getByLabel('Filas por página').selectOption('50');
    await expect.poll(() => detalles.at(-1)?.tamano).toBe(50);
    await panel.getByRole('button', { name: 'Cerrar' }).click();
    await expect(panel).toHaveCount(0);
  });

  test('cifra 0 no es clicable', async ({ page }) => {
    await abrir(page, activa());
    await expect(page.getByRole('heading', { name: 'Por organismo de tránsito' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Creados hoy · Bello/ })).toHaveCount(0);
    const bello = page.getByRole('row', { name: /Bello/ });
    await expect(bello.locator('[data-cifra-cero]')).toHaveCount(2); // «Hoy» y «% rechazo» en 0: sin botón
    await expect(bello.getByRole('button')).toHaveCount(2); // solo «Creados» y «Aprobados»
    // Alerta en 0: sin «Ver cuáles».
    await expect(page.locator('[data-alerta="retenido"]').getByRole('button', { name: /^Ver / })).toHaveCount(0);
    await expect(page.locator('[data-alerta="soat_sin_gestion"]').getByRole('button', { name: /^Ver / })).toHaveCount(1);
  });

  test('rango: «Desde» posterior a «Hasta» es error de campo y no consulta', async ({ page }) => {
    const pedidos = await abrir(page, activa());
    await expect(page.getByRole('heading', { level: 1, name: CLIENTE })).toBeVisible();
    const base = pedidos.length;
    await page.getByLabel('Desde').fill('2026-12-08');
    await page.getByLabel('Hasta').fill('2026-12-02');
    await expect(page.getByText('La fecha «Desde» es posterior a «Hasta». Corrija una de las dos.')).toBeVisible();
    await expect(page.getByLabel('Hasta')).toHaveAttribute('aria-invalid', 'true');
    await expect.poll(() => pedidos.length).toBe(base + 1); // solo el cambio válido de «Desde»
    await page.getByRole('button', { name: 'Mes anterior' }).click();
    await expect.poll(() => pedidos.at(-1)?.postDataJSON()).toEqual({ token: TOKEN, desde: '2026-11-01', hasta: '2026-11-30' });
  });

  test('tema: arranca oscuro, alterna y no toca flit-tema', async ({ page }) => {
    await page.addInitScript(() => { if (!sessionStorage.getItem('sembrado')) { localStorage.setItem('flit-tema', 'light'); sessionStorage.setItem('sembrado', '1'); } });
    await abrir(page, activa());
    await expect(page.getByRole('heading', { level: 1, name: CLIENTE })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const boton = page.getByRole('button', { name: 'Tema oscuro' });
    await expect(boton).toHaveAttribute('aria-pressed', 'true');
    await boton.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(boton).toHaveAttribute('aria-pressed', 'false');
    expect(await page.evaluate(() => [localStorage.getItem('flit-tema'), localStorage.getItem('flito-torre-cliente-tema')])).toEqual(['light', 'light']);
  });

  test('375 px: sin desborde horizontal', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await abrir(page, activa());
    await expect(page.getByRole('heading', { name: 'Derechos de tránsito', exact: true })).toBeVisible();
    const desborde = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(desborde).toBeLessThanOrEqual(0);
  });

  test.describe('Excel (B3)', () => {
    test('página: libro del rango vigente, nombre del servidor, token solo en el body, «Preparando Excel…»', async ({ page }) => {
      const pedidos: Request[] = [];
      let soltar: () => void = () => undefined;
      const espera = new Promise<void>((r) => { soltar = r; });
      await page.route(RUTA_EXPORTAR, async (route) => {
        pedidos.push(route.request());
        await espera;
        await route.fulfill(libro('torre-cliente-2026-12-01_2026-12-09.xlsx'));
      });
      await abrir(page, activa());
      const boton = page.getByTestId('torre-excel');
      await expect(boton).toHaveText('Descargar Excel');
      const descarga = page.waitForEvent('download');
      await boton.click();
      await expect(boton).toHaveText('Preparando Excel…');
      await expect(boton).toHaveAttribute('aria-busy', 'true');
      await expect(boton).toBeDisabled();
      soltar();
      expect((await descarga).suggestedFilename()).toBe('torre-cliente-2026-12-01_2026-12-09.xlsx');
      await expect(page.getByText('Listo: se descargó el Excel del 1 al 9 de diciembre de 2026.')).toBeVisible();
      await expect(boton).toBeEnabled();
      expect(pedidos).toHaveLength(1);
      expect(pedidos[0].method()).toBe('POST');
      expect(pedidos[0].url()).not.toContain(TOKEN);
      expect(pedidos[0].postDataJSON()).toEqual({ token: TOKEN, ...RANGO });
      expect(pedidos[0].headers()['authorization']).toBeUndefined();
    });

    test('página: 503 y 429 con copy pulido, sin el error crudo', async ({ page }) => {
      let estado = 503;
      await page.route(RUTA_EXPORTAR, (route) => route.fulfill(json({ error: 'CRUDO-EXCEL', motivo: 'BLOQUE_CAIDO' }, estado)));
      await abrir(page, activa());
      await page.getByTestId('torre-excel').click();
      await expect(page.getByText('No pudimos generar el Excel. Intente de nuevo en un momento.')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Reintentar' })).toBeVisible();
      estado = 429;
      await page.getByRole('button', { name: 'Cerrar aviso' }).first().click();
      await page.getByTestId('torre-excel').click();
      await expect(page.getByText('Ya descargó varios Excel seguidos. Espere unos minutos e intente de nuevo.')).toBeVisible();
      await expect(page.getByText(/CRUDO-EXCEL|BLOQUE_CAIDO/)).toHaveCount(0);
    });

    test('panel: corte, origen y placa en el body (sin paginar); nombre del servidor', async ({ page }) => {
      const pedidos: Request[] = [];
      await page.route(RUTA_DETALLE, (route) => route.fulfill(json(detalle(route.request().postDataJSON() as Json))));
      await page.route(RUTA_EXPORTAR_DETALLE, async (route) => {
        pedidos.push(route.request());
        await route.fulfill(libro('torre-cliente-detalle-creados.xlsx'));
      });
      await abrir(page, activa());
      await page.getByRole('button', { name: 'Ver los 210 trámites de Creados · Medellín' }).click();
      const panel = page.getByRole('dialog', { name: 'Trámites creados' });
      await expect(panel.getByRole('cell', { name: 'ZZA100' })).toBeVisible();
      await panel.getByLabel('Placa').fill('zzb');
      await panel.getByRole('button', { name: 'Buscar' }).click();
      await expect(panel.getByRole('cell', { name: /^ZZB/ }).first()).toBeVisible();
      const descarga = page.waitForEvent('download');
      await panel.getByTestId('detalle-excel').click();
      expect((await descarga).suggestedFilename()).toBe('torre-cliente-detalle-creados.xlsx');
      const body = pedidos[0].postDataJSON() as Json;
      expect(body).toEqual({ token: TOKEN, origen: 'creados', corte: { dimension: 'organismo', valor: '05001' }, placa: 'ZZB', ...RANGO });
      expect(pedidos[0].url()).not.toContain(TOKEN);
      await expect(page.getByText('Listo: se descargó el Excel de trámites creados con las placas que empiezan por «ZZB».')).toBeVisible();
    });

    test('panel: 422 (más de 10.000 filas) → toast con su copy; la lista sigue', async ({ page }) => {
      await page.route(RUTA_DETALLE, (route) => route.fulfill(json(detalle(route.request().postDataJSON() as Json))));
      await page.route(RUTA_EXPORTAR_DETALLE, (route) => route.fulfill(json({ error: 'Demasiadas filas', motivo: 'FILAS_EXCEDIDAS' }, 422)));
      await abrir(page, activa());
      await page.getByRole('button', { name: 'Ver los 210 trámites de Creados · Medellín' }).click();
      const panel = page.getByRole('dialog', { name: 'Trámites creados' });
      await expect(panel.getByRole('cell', { name: 'ZZA100' })).toBeVisible();
      await panel.getByTestId('detalle-excel').click();
      await expect(page.getByText('Esta lista tiene más de 10.000 filas y no cabe en un Excel. Acorte el periodo e intente de nuevo.')).toBeVisible();
      await expect(page.getByText(/FILAS_EXCEDIDAS|Demasiadas filas/)).toHaveCount(0);
      await expect(panel.getByRole('cell', { name: 'ZZA100' })).toBeVisible();
    });

    test('panel: con el conjunto vacío el Excel está deshabilitado y explica por qué', async ({ page }) => {
      let exportes = 0;
      await page.route(RUTA_DETALLE, (route) => route.fulfill(json({ ...detalle(route.request().postDataJSON() as Json), total: 0, filas: [] })));
      await page.route(RUTA_EXPORTAR_DETALLE, (route) => { exportes += 1; return route.fulfill(libro('x.xlsx')); });
      await abrir(page, activa());
      await page.getByRole('button', { name: 'Ver los 210 trámites de Creados · Medellín' }).click();
      const panel = page.getByRole('dialog', { name: 'Trámites creados' });
      await expect(panel.getByText('No hay registros en esta lista.')).toBeVisible();
      const excel = panel.getByTestId('detalle-excel');
      await expect(excel).toBeDisabled();
      await expect(excel).toHaveAttribute('title', 'No hay registros que descargar en esta lista.');
      expect(exportes).toBe(0);
    });
  });

  // Capturas de la verificación visual (paso 8): solo con TORRE_CAPTURAS_DIR definido.
  test('capturas (opt-in)', async ({ page }) => {
    const dir = process.env.TORRE_CAPTURAS_DIR;
    test.skip(!dir, 'Solo con TORRE_CAPTURAS_DIR');
    await page.route(RUTA_DETALLE, (route) => route.fulfill(json(detalle(route.request().postDataJSON() as Json))));
    const tomar = async (nombre: string, ancho: number, alto: number, tema: 'dark' | 'light') => {
      await page.setViewportSize({ width: ancho, height: alto });
      await page.addInitScript((t) => localStorage.setItem('flito-torre-cliente-tema', t), tema);
      await page.goto('about:blank'); // documento nuevo: un goto que solo cambia el fragmento no recargaría
      await page.goto(`/torre-cliente#${TOKEN}`);
      await expect(page.getByRole('heading', { name: 'Derechos de tránsito', exact: true })).toBeVisible();
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${dir}/lleno-${nombre}.png`, fullPage: true });
      await page.getByRole('button', { name: 'Ver los 210 trámites de Creados · Medellín' }).click();
      await expect(page.getByTestId('detalle-total')).toBeVisible();
      await page.screenshot({ path: `${dir}/detalle-${nombre}.png` });
    };
    await page.route(RUTA_CONSULTAR, (route) => route.fulfill(json(activa())));
    await tomar('1366-claro', 1366, 768, 'light');
    await tomar('375-claro', 375, 812, 'light');
    await tomar('1366-oscuro', 1366, 768, 'dark');
    console.log(`[consola] ${consola.length ? consola.join('\n') : 'sin errores ni warnings'}`);
  });
});

// ── «Mis trámites» (Épica #14682, PR3; UX docs/ux/epica-14682-mis-tramites.md) ─────────────────────────────
//
// Mock total de `/tramites`, `/tramites/soporte` y `/tramites/soportes/zip`; `/consultar` devuelve el rango que pide
// (para poder cambiar el periodo). Se cubre: chips, «En gestión», «Sin soportes» y etiquetas con tilde; token (y placa)
// solo en el body de las 3 rutas; búsqueda; los dos vacíos; error con reintento; descarga uno a uno con el nombre del
// servidor y el 404 que re-pide la lista; selección → modal → ZIP con los `tipos` marcados; copy de 409/422/400;
// casillas deshabilitadas; selección borrada al cambiar el periodo; 375 px sin desborde.
const RUTA_TRAMITES = '**/api/public/torre-cliente/tramites';
const RUTA_SOPORTE = '**/api/public/torre-cliente/tramites/soporte';
const RUTA_ZIP = '**/api/public/torre-cliente/tramites/soportes/zip';
const RUTA_SELECCION = '**/api/public/torre-cliente/tramites/seleccion';
const uuid = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;

let nSoporte = 0;
const sop = (origen: string, tipo: string, heredadoDeIdFlit: string | null = null): Json => {
  nSoporte += 1;
  return { id: uuid(9000 + nSoporte), origen, tipo, nombreArchivo: `${tipo}.pdf`, subidoEn: '2026-12-05T15:00:00.000Z', heredadoDeIdFlit };
};
const tramite = (i: number, placa: string, tipoTramite: string, estado: string, soportes: Json[], compania: string | null = null): Json => ({
  id: uuid(i), placa, idFlit: `FL-${10234 - i}`, tipoTramite, estado, creadoEn: `2026-12-0${(i % 9) + 1}T14:00:00.000Z`, compania, soportes,
});
const FIJOS: Json[] = [
  tramite(1, 'ZZA101', 'Traspaso', 'aprobado', [sop('logistica', 'acta_entrega'), sop('impuesto', 'recibo_impuesto'), sop('soat', 'factura_soat'), sop('impuesto', 'recibo_impuesto_sin_marca_agua')], HIJAS[0]),
  tramite(2, 'ZZB102', 'Matrícula inicial', 'aprobado', [sop('soat', 'factura_soat', 'FL-10198'), sop('impuesto', 'recibo_impuesto_sin_marca_agua')]),
  tramite(3, 'ZZC103', 'Duplicado de placa', 'en_tramite', []),
  tramite(4, 'ZZD104', 'Traspaso', 'anulado', []),
  tramite(5, 'ZZE105', 'Levantamiento de prenda', 'radicado', [sop('soat', 'factura_venta')]),
  tramite(6, 'ZZF106', 'Traspaso', 'con_novedad', [sop('derecho', 'derecho_tramite')]),
];
const TODOS: Json[] = [
  ...FIJOS,
  ...Array.from({ length: 54 }, (_, k) => tramite(10 + k, `ZZG${String(200 + k)}`, 'Traspaso', 'aprobado', [sop('soat', 'factura_soat'), sop('impuesto', 'recibo_impuesto')])),
];

function listaTramites(body: Json, todos: Json[] = TODOS): Json {
  const placa = typeof body.placa === 'string' ? body.placa : '';
  const tamano = Number(body.tamano ?? 25);
  const pagina = Number(body.pagina ?? 1);
  const filtrados = todos.filter((t) => String(t.placa).startsWith(placa));
  return { rango: { desde: body.desde, hasta: body.hasta }, pagina, tamano, total: filtrados.length, filas: filtrados.slice((pagina - 1) * tamano, pagina * tamano) };
}

interface Espia { tramites: Request[]; soportes: Request[]; zips: Request[] }

/** Abre la torre con «Mis trámites» mockeado; `tramites` decide la respuesta de la lista (por defecto, la lista llena). */
async function abrirMisTramites(page: Page, tramites: (body: Json) => { status?: number; body: unknown } = (b) => ({ body: listaTramites(b) })): Promise<Espia> {
  const espia: Espia = { tramites: [], soportes: [], zips: [] };
  await page.route(RUTA_CONSULTAR, (route) => {
    const b = (route.request().postDataJSON() ?? {}) as Json;
    const rango = b.desde && b.hasta ? { desde: b.desde, hasta: b.hasta } : RANGO;
    return route.fulfill(json({ ...activa(), rango }));
  });
  await page.route(RUTA_TRAMITES, (route) => {
    espia.tramites.push(route.request());
    const r = tramites(route.request().postDataJSON() as Json);
    return route.fulfill(json(r.body, r.status ?? 200));
  });
  await page.goto(`/torre-cliente#${TOKEN}`);
  await expect(page.getByRole('heading', { level: 1, name: CLIENTE })).toBeVisible();
  return espia;
}

/** Cambia la lista que responde `/tramites` (la ruta registrada al final gana) y abre «Mis trámites» con ella. */
async function abrirOtraLista(page: Page, filas: Json[]) {
  await page.route(RUTA_TRAMITES, (route) => route.fulfill(json(listaTramites((route.request().postDataJSON() ?? {}) as Json, filas))));
  await irAMisTramites(page);
}

/** El atajo de la cabecera: scroll + foco al `h2` y carga de la lista. */
async function irAMisTramites(page: Page) {
  await page.getByRole('button', { name: 'Ver mis trámites y soportes' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Mis trámites' })).toBeFocused();
}

const bloque = (page: Page) => page.getByTestId('mis-tramites');
const filaMT = (page: Page, placa: string) => page.getByTestId('fila-mis-tramites').filter({ hasText: placa });
const sinTokenEnUrl = (r: Request) => { expect(r.url()).not.toContain(TOKEN); expect(r.url()).not.toContain('?'); };

test.describe('Torre del cliente: Mis trámites', () => {
  test('lista llena: carga perezosa, chips en orden, «En gestión», «Sin soportes», estados con tilde; token solo en el body', async ({ page }) => {
    const espia = await abrirMisTramites(page);
    // Perezosa: el bloque está al final; sin acercarse no se pide la lista.
    await page.waitForTimeout(400);
    expect(espia.tramites.length).toBe(0);
    await irAMisTramites(page);
    await expect(filaMT(page, 'ZZA101')).toBeVisible();
    await expect(bloque(page).getByText(/^60 trámites creados · 1 – 9 dic 2026 · todos los estados$/)).toBeVisible();
    // Orden fijo de los chips: SOAT → Liquidación → Pago → Acta.
    await expect(filaMT(page, 'ZZA101').getByTestId('chip-soporte')).toHaveText(['SOAT', 'Liquidación impuesto', 'Pago impuesto', 'Acta de entrega']);
    await expect(filaMT(page, 'ZZA101').getByText(HIJAS[0])).toBeVisible();
    await expect(filaMT(page, 'ZZB102').getByRole('button', { name: 'Descargar el SOAT de ZZB102, compartido con el radicado FL-10198' })).toBeVisible();
    await expect(filaMT(page, 'ZZC103').getByText('En gestión')).toBeVisible();
    await expect(filaMT(page, 'ZZC103').getByText('En trámite')).toBeVisible();
    await expect(filaMT(page, 'ZZD104').getByText('Sin soportes')).toBeVisible();
    await expect(filaMT(page, 'ZZF106').getByText('Con novedad')).toBeVisible();
    await expect(filaMT(page, 'ZZA101').getByText('Radicado FL-10233 · creado el')).toBeVisible();
    await expect(bloque(page).locator('.paginador__texto')).toHaveText('60 trámites · página 1 de 3');
    const ultimo = espia.tramites[espia.tramites.length - 1];
    sinTokenEnUrl(ultimo);
    expect(ultimo.postDataJSON()).toEqual({ token: TOKEN, desde: RANGO.desde, hasta: RANGO.hasta, pagina: 1, tamano: 25 });
  });

  test('casillas: deshabilitada sin soportes; habilitada con soportes de ZIP (también con solo factura de venta)', async ({ page }) => {
    await abrirMisTramites(page);
    await irAMisTramites(page);
    await expect(page.getByRole('checkbox', { name: 'Seleccionar ZZE105, Levantamiento de prenda' }).first()).toBeEnabled();
    await expect(page.getByRole('checkbox', { name: 'ZZC103: todavía no tiene soportes para el ZIP' }).first()).toBeDisabled();
    await expect(page.getByRole('checkbox', { name: 'Seleccionar ZZA101, Traspaso' }).first()).toBeEnabled();
  });

  test('búsqueda por placa: la placa va en el body (nunca en la URL); vacío por búsqueda y «Borrar búsqueda»', async ({ page }) => {
    const espia = await abrirMisTramites(page);
    await irAMisTramites(page);
    await expect(filaMT(page, 'ZZA101')).toBeVisible();
    await page.getByLabel('Placa', { exact: true }).fill('zzc');
    await page.getByRole('button', { name: 'Buscar', exact: true }).click();
    await expect(page.getByTestId('fila-mis-tramites')).toHaveCount(1);
    await expect(filaMT(page, 'ZZC103')).toBeVisible();
    const conPlaca = espia.tramites[espia.tramites.length - 1];
    sinTokenEnUrl(conPlaca);
    expect(conPlaca.url()).not.toContain('ZZC');
    expect(conPlaca.postDataJSON()).toMatchObject({ token: TOKEN, placa: 'ZZC', pagina: 1 });

    await page.getByLabel('Placa', { exact: true }).fill('ZZQ9');
    await page.getByRole('button', { name: 'Buscar', exact: true }).click();
    await expect(page.getByText('Ninguna placa de este periodo empieza por «ZZQ9».')).toBeVisible();
    // El total del periodo no cambia con la búsqueda.
    await expect(bloque(page).getByText(/^60 trámites creados · 1 – 9 dic 2026 · todos los estados$/)).toBeVisible();
    await page.getByRole('button', { name: 'Borrar búsqueda' }).click();
    await expect(page.getByTestId('fila-mis-tramites')).toHaveCount(25);
  });

  test('vacío por periodo: copy y «Cambiar periodo» lleva el foco a «Desde»', async ({ page }) => {
    await abrirMisTramites(page, (b) => ({ body: listaTramites(b, []) }));
    await irAMisTramites(page);
    await expect(page.getByText('No hay trámites creados en este periodo.')).toBeVisible();
    await expect(bloque(page).getByText(/^0 trámites creados · 1 – 9 dic 2026 · todos los estados$/)).toBeVisible();
    await page.getByRole('button', { name: 'Cambiar periodo' }).click();
    await expect(page.locator('#torre-desde')).toBeFocused();
  });

  test('error en la primera carga: copy pulido y Reintentar (nunca el error crudo)', async ({ page }) => {
    let caido = true;
    await abrirMisTramites(page, (b) => (caido ? { status: 503, body: { error: 'CRUDO-503' } } : { body: listaTramites(b) }));
    await irAMisTramites(page);
    await expect(bloque(page).getByText(/No pudimos cargar sus trámites\. La torre no está disponible/)).toBeVisible();
    await expect(page.getByText('CRUDO-503')).toHaveCount(0);
    caido = false;
    await bloque(page).getByRole('button', { name: 'Reintentar' }).click();
    await expect(filaMT(page, 'ZZA101')).toBeVisible();
  });

  test('descarga uno a uno: nombre del servidor, toast, ids en el body; 404 re-pide la lista', async ({ page }) => {
    const espia = await abrirMisTramites(page);
    let soporteFalta = false;
    await page.route(RUTA_SOPORTE, (route) => {
      espia.soportes.push(route.request());
      if (soporteFalta) return route.fulfill(json({ error: 'Enlace no válido' }, 404));
      return route.fulfill({ status: 200, contentType: 'application/pdf', headers: { 'Content-Disposition': "attachment; filename*=UTF-8''soat-ZZA101.pdf" }, body: Buffer.from('%PDF-1.4 prueba') });
    });
    await irAMisTramites(page);
    const descarga = page.waitForEvent('download');
    await filaMT(page, 'ZZA101').getByRole('button', { name: 'Descargar el SOAT de ZZA101' }).click();
    expect((await descarga).suggestedFilename()).toBe('soat-ZZA101.pdf');
    await expect(page.getByText('Listo: se descargó el SOAT de ZZA101.')).toBeVisible();
    const pedido = espia.soportes[0];
    sinTokenEnUrl(pedido);
    const soat = (FIJOS[0].soportes as Json[]).find((s) => s.tipo === 'factura_soat');
    expect(pedido.postDataJSON()).toEqual({ token: TOKEN, tramiteId: uuid(1), soporteId: soat?.id });

    soporteFalta = true;
    const antes = espia.tramites.length;
    await filaMT(page, 'ZZA101').getByRole('button', { name: 'Descargar el acta de entrega de ZZA101' }).click();
    await expect(page.getByText('Este soporte ya no está disponible. Actualizamos la lista.')).toBeVisible();
    expect(espia.tramites.length).toBe(antes + 1);
  });

  test('selección → modal → ZIP con los tipos marcados; la selección persiste al paginar', async ({ page }) => {
    const espia = await abrirMisTramites(page);
    await page.route(RUTA_ZIP, (route) => {
      espia.zips.push(route.request());
      return route.fulfill({ status: 200, contentType: 'application/zip', headers: { 'Content-Disposition': 'attachment; filename="soportes-2026-12-11.zip"' }, body: Buffer.from('PK-zip') });
    });
    await irAMisTramites(page);
    await page.getByRole('checkbox', { name: 'Seleccionar ZZA101, Traspaso' }).first().check();
    await page.getByRole('checkbox', { name: 'Seleccionar ZZB102, Matrícula inicial' }).first().check();
    await expect(filaMT(page, 'ZZA101')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('contador-seleccion')).toHaveText('2 trámites seleccionados');
    // Persiste al paginar: en la página 2 las dos quedan «fuera de esta vista».
    await bloque(page).getByRole('button', { name: /siguiente/i }).click();
    await expect(page.getByTestId('contador-seleccion')).toHaveText('2 trámites seleccionados · 2 fuera de esta vista');
    await bloque(page).getByRole('button', { name: /anterior/i }).click();
    await expect(filaMT(page, 'ZZA101')).toBeVisible();

    await page.getByRole('region', { name: 'Selección para descargar' }).getByRole('button', { name: 'Descargar ZIP' }).click();
    const modal = page.getByTestId('modal-zip-soportes');
    await expect(modal.getByText('2 trámites seleccionados.')).toBeVisible();
    await expect(modal.getByRole('checkbox', { name: 'Derecho de tránsito' })).toBeDisabled();
    await expect(modal.getByText('Ninguno de los seleccionados lo tiene')).toHaveCount(3); // factura de venta, recibo de caja y derecho
    await expect(modal.getByText('en 2 de los 2')).toHaveCount(2); // SOAT y liquidación
    await expect(modal.getByText('Recibirá un ZIP con un archivo por soporte, en una carpeta por trámite, con los tipos que marque.')).toBeVisible();
    await expect(modal.getByText(/no van en el ZIP/)).toHaveCount(0);
    await modal.getByRole('checkbox', { name: 'Pago del impuesto' }).uncheck();
    const descarga = page.waitForEvent('download');
    await modal.getByTestId('zip-descargar').click();
    expect((await descarga).suggestedFilename()).toBe('soportes-2026-12-11.zip');
    await expect(page.getByText('Listo: se descargó el ZIP con los soportes de 2 trámites.')).toBeVisible();
    await expect(modal).toHaveCount(0);
    const pedido = espia.zips[0];
    sinTokenEnUrl(pedido);
    expect(pedido.postDataJSON()).toEqual({ token: TOKEN, tramiteIds: [uuid(1), uuid(2)], tipos: ['factura_soat', 'liquidacion_impuesto', 'logistica_entrega'] });
    // La selección se mantiene tras el éxito.
    await expect(page.getByTestId('contador-seleccion')).toHaveText('2 trámites seleccionados');
  });

  test('ZIP: copy de 409, 422 y 400 zip_demasiados_registros dentro del modal, sin el error crudo', async ({ page }) => {
    const espia = await abrirMisTramites(page);
    const respuestas = [
      json({ error: 'CRUDO-409', codigo: 'zip_sin_soportes' }, 409),
      json({ error: 'CRUDO-422', codigo: 'zip_demasiado_grande' }, 422),
      json({ error: 'CRUDO-400', codigo: 'zip_demasiados_registros' }, 400),
    ];
    await page.route(RUTA_ZIP, (route) => { espia.zips.push(route.request()); return route.fulfill(respuestas[Math.min(espia.zips.length - 1, 2)]); });
    await irAMisTramites(page);
    await page.getByRole('checkbox', { name: 'Seleccionar ZZF106, Traspaso' }).first().check();
    await page.getByRole('region', { name: 'Selección para descargar' }).getByRole('button', { name: 'Descargar ZIP' }).click();
    const modal = page.getByTestId('modal-zip-soportes');
    await modal.getByTestId('zip-descargar').click();
    await expect(modal.getByText('Ninguno de los trámites seleccionados tiene soportes de los tipos marcados. Marque otros tipos o cambie la selección.')).toBeVisible();
    await modal.getByTestId('zip-descargar').click();
    await expect(modal.getByText('Los soportes elegidos pesan demasiado para un solo ZIP. Quite algunos trámites o tipos de soporte e intente de nuevo.')).toBeVisible();
    await modal.getByTestId('zip-descargar').click();
    await expect(modal.getByText('Son demasiados trámites para un solo ZIP. Seleccione hasta 300 e intente de nuevo.')).toBeVisible();
    await expect(page.getByText(/CRUDO-/)).toHaveCount(0);
    // Cerrar devuelve el foco a «Descargar ZIP» de la barra.
    await modal.getByRole('button', { name: 'Cancelar' }).click();
    await expect(page.getByRole('region', { name: 'Selección para descargar' }).getByRole('button', { name: 'Descargar ZIP' })).toBeFocused();
  });

  test('modal: lista las 7 opciones en su orden; la nota de «uno por uno» ya no existe; factura de venta y recibo de caja viajan en tipos', async ({ page }) => {
    const espia = await abrirMisTramites(page);
    await page.route(RUTA_ZIP, (route) => {
      espia.zips.push(route.request());
      return route.fulfill({ status: 200, contentType: 'application/zip', headers: { 'Content-Disposition': 'attachment; filename="soportes.zip"', 'X-Soportes-Incluidos': '2', 'X-Soportes-Registros': '1', 'X-Soportes-Omitidos': '0' }, body: Buffer.from('PK-zip') });
    });
    const conCaja = tramite(99, 'ZZH999', 'Traspaso', 'aprobado', [sop('soat', 'factura_soat'), sop('soat', 'factura_venta'), sop('impuesto', 'recibo_caja_impuesto')]);
    await abrirOtraLista(page, [conCaja]);
    await page.getByRole('checkbox', { name: 'Seleccionar ZZH999, Traspaso' }).first().check();
    await page.getByRole('region', { name: 'Selección para descargar' }).getByRole('button', { name: 'Descargar ZIP' }).click();
    const modal = page.getByTestId('modal-zip-soportes');
    const etiquetas = ['SOAT', 'Factura de venta', 'Liquidación del impuesto', 'Pago del impuesto', 'Recibo de caja', 'Derecho de tránsito', 'Acta de entrega'];
    await expect(modal.getByRole('checkbox')).toHaveCount(7);
    for (const [i, e] of etiquetas.entries()) await expect(modal.getByRole('checkbox').nth(i)).toHaveAccessibleName(e);
    await expect(modal.getByRole('checkbox', { name: 'Factura de venta' })).toBeChecked();
    await expect(modal.getByRole('checkbox', { name: 'Recibo de caja' })).toBeChecked();
    await expect(modal.getByText(/no van en el ZIP|uno por uno desde su trámite/)).toHaveCount(0);
    await modal.getByTestId('zip-descargar').click();
    await expect(page.getByText('Listo: se descargó el ZIP con los soportes de 1 trámite.')).toBeVisible();
    expect(espia.zips[0].postDataJSON().tipos).toEqual(['factura_soat', 'factura_venta_soporte', 'recibo_caja_impuesto']);
    await expect(page.getByTestId('aviso-zip')).toHaveCount(0);
  });

  test('ZIP con cabeceras parciales: aviso persistente con las cifras (no toast); se cierra y se limpia al cambiar la selección', async ({ page }) => {
    const espia = await abrirMisTramites(page);
    await page.route(RUTA_ZIP, (route) => {
      espia.zips.push(route.request());
      return route.fulfill({ status: 200, contentType: 'application/zip', headers: { 'Content-Disposition': 'attachment; filename="soportes.zip"', 'X-Soportes-Incluidos': '5', 'X-Soportes-Registros': '2', 'X-Soportes-Omitidos': '1' }, body: Buffer.from('PK-zip') });
    });
    await irAMisTramites(page);
    for (const n of ['Seleccionar ZZA101, Traspaso', 'Seleccionar ZZB102, Matrícula inicial', 'Seleccionar ZZF106, Traspaso']) await page.getByRole('checkbox', { name: n }).first().check();
    await page.getByRole('region', { name: 'Selección para descargar' }).getByRole('button', { name: 'Descargar ZIP' }).click();
    await page.getByTestId('modal-zip-soportes').getByTestId('zip-descargar').click();
    const aviso = page.getByTestId('aviso-zip');
    await expect(aviso).toHaveText('Incluimos los soportes de 2 de 3 trámites (5 archivos). 1 no se pudo incluir; descárguelo uno por uno desde la lista. Además, un documento no se pudo leer y quedó fuera del ZIP.');
    await expect(page.getByText(/^Listo: se descargó el ZIP/)).toHaveCount(0);
    await expect(page.getByTestId('modal-zip-soportes')).toHaveCount(0);
    // Selección nueva → el aviso se va.
    await page.getByRole('checkbox', { name: 'Seleccionar ZZF106, Traspaso' }).first().uncheck();
    await expect(aviso).toHaveCount(0);
    // Y se puede cerrar a mano.
    await page.getByRole('checkbox', { name: 'Seleccionar ZZF106, Traspaso' }).first().check();
    await page.getByRole('region', { name: 'Selección para descargar' }).getByRole('button', { name: 'Descargar ZIP' }).click();
    await page.getByTestId('modal-zip-soportes').getByTestId('zip-descargar').click();
    await expect(aviso).toBeVisible();
    await page.getByRole('button', { name: 'Cerrar aviso' }).click();
    await expect(aviso).toHaveCount(0);
  });

  test('cambiar el periodo borra la selección con aviso y vuelve a pedir la lista con el rango nuevo', async ({ page }) => {
    const espia = await abrirMisTramites(page);
    await irAMisTramites(page);
    await page.getByRole('checkbox', { name: 'Seleccionar ZZA101, Traspaso' }).first().check();
    await expect(page.getByTestId('barra-seleccion-zip')).toBeVisible();
    await page.locator('#torre-desde').fill('2026-11-01');
    await expect(bloque(page).getByText('Se quitó la selección porque cambió el periodo.').first()).toBeVisible();
    await expect(page.getByTestId('barra-seleccion-zip')).toHaveCount(0);
    await expect.poll(() => espia.tramites.some((r) => (r.postDataJSON() as Json).desde === '2026-11-01')).toBe(true);
  });

  test('375 px: sin desborde horizontal con la lista y la barra de selección', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await abrirMisTramites(page);
    await irAMisTramites(page);
    await expect(filaMT(page, 'ZZA101')).toBeVisible();
    await page.getByRole('checkbox', { name: 'Seleccionar ZZA101, Traspaso' }).first().check();
    await expect(page.getByTestId('barra-seleccion-zip')).toBeVisible();
    await expect(page.getByText('Seleccionar esta página')).toBeVisible();
    const desborde = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(desborde).toBeLessThanOrEqual(0);
  });

  test('Q2: aprobado sin soportes es «En gestión»; rechazado sin soportes es «Sin soportes»', async ({ page }) => {
    const filas = [tramite(80, 'ZZJ801', 'Traspaso', 'aprobado', []), tramite(81, 'ZZJ802', 'Traspaso', 'rechazado', [])];
    await abrirMisTramites(page, (b) => ({ body: listaTramites(b, filas) }));
    await irAMisTramites(page);
    await expect(filaMT(page, 'ZZJ801').getByText('En gestión')).toBeVisible();
    await expect(filaMT(page, 'ZZJ801').getByText('Sin soportes')).toHaveCount(0);
    await expect(filaMT(page, 'ZZJ802').getByText('Sin soportes')).toBeVisible();
    await expect(filaMT(page, 'ZZJ802').getByText('En gestión')).toHaveCount(0);
  });

  test('tope de 300: marcando páginas completas se llega a 300, la 301 queda deshabilitada y sale el aviso', async ({ page }) => {
    test.setTimeout(60_000);
    const muchas = Array.from({ length: 301 }, (_, k) => tramite(1000 + k, `ZT${String(k + 1).padStart(4, '0')}`, 'Traspaso', 'aprobado', [sop('soat', 'factura_soat')]));
    await abrirMisTramites(page, (b) => ({ body: listaTramites(b, muchas) }));
    await irAMisTramites(page);
    await expect(filaMT(page, 'ZT0001')).toBeVisible();
    await page.getByLabel('Filas por página').selectOption('100');
    await expect(page.getByTestId('fila-mis-tramites')).toHaveCount(100);
    const cabecera = page.getByRole('checkbox', { name: 'Seleccionar los trámites de esta página' });
    for (let p = 1; p <= 3; p += 1) {
      await expect(filaMT(page, `ZT${String((p - 1) * 100 + 1).padStart(4, '0')}`)).toBeVisible();
      await cabecera.check();
      const fuera = p > 1 ? ` · ${(p - 1) * 100} fuera de esta vista` : '';
      await expect(page.getByTestId('contador-seleccion')).toHaveText(`${p * 100} trámites seleccionados${fuera}`);
      await bloque(page).getByRole('button', { name: /siguiente/i }).click();
    }
    await expect(filaMT(page, 'ZT0301')).toBeVisible();
    await expect(page.getByTestId('fila-mis-tramites')).toHaveCount(1);
    await expect(page.getByRole('checkbox', { name: 'Seleccionar ZT0301, Traspaso' }).first()).not.toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'Seleccionar ZT0301, Traspaso' }).first()).toBeDisabled();
    await expect(page.getByTestId('contador-seleccion')).toHaveText('300 trámites seleccionados · 300 fuera de esta vista');
    await expect(bloque(page).getByText('Llegó al máximo de 300 trámites por ZIP. Quite algunos para marcar otros.').first()).toBeVisible();
  });

  test('la selección persiste al buscar otra placa: la marcada queda «fuera de esta vista»', async ({ page }) => {
    await abrirMisTramites(page);
    await irAMisTramites(page);
    await page.getByRole('checkbox', { name: 'Seleccionar ZZA101, Traspaso' }).first().check();
    await expect(page.getByTestId('contador-seleccion')).toHaveText('1 trámite seleccionado');
    await page.getByLabel('Placa', { exact: true }).fill('ZZB');
    await page.getByRole('button', { name: 'Buscar', exact: true }).click();
    await expect(page.getByTestId('fila-mis-tramites')).toHaveCount(1);
    await expect(filaMT(page, 'ZZB102')).toBeVisible();
    await expect(page.getByTestId('contador-seleccion')).toHaveText('1 trámite seleccionado · 1 fuera de esta vista');
  });

  test('solo recibo de caja: la casilla está habilitada (ya va en el ZIP)', async ({ page }) => {
    const soloCaja = tramite(82, 'ZZK803', 'Traspaso', 'aprobado', [sop('impuesto', 'recibo_caja_impuesto')]);
    await abrirMisTramites(page, (b) => ({ body: listaTramites(b, [soloCaja]) }));
    await irAMisTramites(page);
    await expect(page.getByRole('checkbox', { name: 'Seleccionar ZZK803, Traspaso' }).first()).toBeEnabled();
  });

  test('ZIP: 429 con copy pulido dentro del modal, sin el error crudo', async ({ page }) => {
    const espia = await abrirMisTramites(page);
    await page.route(RUTA_ZIP, (route) => { espia.zips.push(route.request()); return route.fulfill(json({ error: 'CRUDO-429' }, 429)); });
    await irAMisTramites(page);
    await page.getByRole('checkbox', { name: 'Seleccionar ZZA101, Traspaso' }).first().check();
    await page.getByRole('region', { name: 'Selección para descargar' }).getByRole('button', { name: 'Descargar ZIP' }).click();
    const modal = page.getByTestId('modal-zip-soportes');
    await modal.getByTestId('zip-descargar').click();
    await expect(modal.getByText('Llegó al límite de 15 descargas en 15 minutos (ZIP y Excel cuentan juntos). Espere unos minutos e intente de nuevo.')).toBeVisible();
    await expect(page.getByText(/CRUDO-429/)).toHaveCount(0);
    expect(espia.zips.length).toBe(1);
  });

  test.describe('Seleccionar todos los del periodo', () => {
    const conSoportes = TODOS.filter((t) => (t.soportes as Json[]).length > 0);
    const botonTodos = (page: Page) => page.getByTestId('seleccionar-todos-periodo');

    test('marca las filas devueltas; periodo y token solo en el body; sin placa si no se buscó', async ({ page }) => {
      const peticiones: Request[] = [];
      await abrirMisTramites(page);
      await page.route(RUTA_SELECCION, (route) => { peticiones.push(route.request()); return route.fulfill(json({ rango: RANGO, total: conSoportes.length, truncado: false, filas: conSoportes })); });
      await irAMisTramites(page);
      await botonTodos(page).click();
      await expect(page.getByTestId('contador-seleccion')).toHaveText('58 trámites seleccionados · 35 fuera de esta vista');
      await expect(filaMT(page, 'ZZA101')).toHaveAttribute('aria-selected', 'true');
      await expect(page.getByTestId('aviso-seleccion-periodo')).toHaveCount(0);
      sinTokenEnUrl(peticiones[0]);
      const b = peticiones[0].postDataJSON();
      expect(b.token).toBe(TOKEN);
      expect(b.desde).toBeTruthy();
      expect(b).not.toHaveProperty('placa');
    });

    test('truncado: marca 300, avisa con el total y la placa vigente viaja en el body', async ({ page }) => {
      const peticiones: Request[] = [];
      const filas = Array.from({ length: 300 }, (_, k) => tramite(2000 + k, `ZZG${String(200 + (k % 54))}`, 'Traspaso', 'aprobado', [sop('soat', 'factura_soat')]));
      await abrirMisTramites(page);
      await page.route(RUTA_SELECCION, (route) => { peticiones.push(route.request()); return route.fulfill(json({ rango: RANGO, total: 412, truncado: true, filas })); });
      await irAMisTramites(page);
      await page.getByLabel('Placa', { exact: true }).fill('ZZG');
      await page.getByRole('button', { name: 'Buscar', exact: true }).click();
      await expect(filaMT(page, 'ZZG200')).toBeVisible();
      await botonTodos(page).click();
      await expect(page.getByTestId('aviso-seleccion-periodo')).toHaveText('Marcamos los primeros 300 de 412 trámites con soportes. Descargue este ZIP y repita con otro periodo o con una placa.');
      await expect(page.getByTestId('contador-seleccion')).toContainText('300 trámites seleccionados');
      expect(peticiones[0].postDataJSON().placa).toBe('ZZG');
      // Cambiar la placa cancela el resultado: el aviso deja de hablar de la lista vigente.
      await page.getByLabel('Placa', { exact: true }).fill('');
      await expect(page.getByTestId('aviso-seleccion-periodo')).toHaveCount(0);
    });

    test('vacío: mensaje claro y la selección no cambia', async ({ page }) => {
      await abrirMisTramites(page);
      await page.route(RUTA_SELECCION, (route) => route.fulfill(json({ rango: RANGO, total: 0, truncado: false, filas: [] })));
      await irAMisTramites(page);
      await botonTodos(page).click();
      await expect(page.getByTestId('aviso-seleccion-periodo')).toHaveText('Ningún trámite de este periodo tiene soportes para el ZIP.');
      await expect(page.getByTestId('barra-seleccion-zip')).toHaveCount(0);
    });

    test('429: copy de espera con Reintentar (nunca el error crudo); ocupado con aria-busy mientras responde', async ({ page }) => {
      let llamadas = 0;
      await abrirMisTramites(page);
      await page.route(RUTA_SELECCION, async (route) => {
        llamadas += 1;
        if (llamadas === 1) return route.fulfill(json({ error: 'CRUDO-429' }, 429));
        await new Promise((r) => setTimeout(r, 400));
        return route.fulfill(json({ rango: RANGO, total: 1, truncado: false, filas: [conSoportes[0]] }));
      });
      await irAMisTramites(page);
      await botonTodos(page).click();
      await expect(bloque(page).getByText('Hizo muchas selecciones seguidas. Espere un minuto e intente de nuevo.')).toBeVisible();
      await expect(page.getByText(/CRUDO-429/)).toHaveCount(0);
      await bloque(page).getByRole('button', { name: 'Reintentar' }).click();
      await expect(botonTodos(page)).toHaveAttribute('aria-busy', 'true');
      await expect(page.getByTestId('contador-seleccion')).toContainText('1 trámite seleccionado');
      expect(llamadas).toBe(2);
    });
  });

  // Capturas de la verificación visual (PR3): solo con MIS_TRAMITES_CAPTURAS_DIR definido.
  test('capturas Mis trámites (opt-in)', async ({ page }) => {
    const dir = process.env.MIS_TRAMITES_CAPTURAS_DIR;
    test.skip(!dir, 'Solo con MIS_TRAMITES_CAPTURAS_DIR');
    test.setTimeout(120_000);
    const consola: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') consola.push(`${m.type()}: ${m.text()}`); });
    const tomar = async (nombre: string, ancho: number, alto: number, tema: 'dark' | 'light') => {
      await page.setViewportSize({ width: ancho, height: alto });
      await page.addInitScript((t) => localStorage.setItem('flito-torre-cliente-tema', t), tema);
      await page.goto('about:blank');
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await abrirMisTramites(page);
      await irAMisTramites(page);
      await expect(filaMT(page, 'ZZA101')).toBeVisible();
      await page.mouse.move(0, 0);
      await page.waitForTimeout(300);
      await bloque(page).screenshot({ path: `${dir}/${nombre}-1-lleno.png` });
      await page.getByRole('checkbox', { name: 'Seleccionar ZZA101, Traspaso' }).first().check();
      await page.getByRole('checkbox', { name: 'Seleccionar ZZB102, Matrícula inicial' }).first().check();
      await page.getByRole('checkbox', { name: 'Seleccionar ZZF106, Traspaso' }).first().check();
      await page.getByTestId('barra-seleccion-zip').scrollIntoViewIfNeeded();
      await page.waitForTimeout(200);
      await page.screenshot({ path: `${dir}/${nombre}-2-seleccion.png` });
      await page.getByRole('region', { name: 'Selección para descargar' }).getByRole('button', { name: 'Descargar ZIP' }).click();
      await expect(page.getByTestId('modal-zip-soportes')).toBeVisible();
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${dir}/${nombre}-3-modal.png` });
    };
    await tomar('1366-claro', 1366, 768, 'light');
    await tomar('375-claro', 375, 812, 'light');
    await tomar('1366-oscuro', 1366, 768, 'dark');
    console.log(`[consola] ${consola.length ? consola.join('\n') : 'sin errores ni warnings'}`);
  });
});
