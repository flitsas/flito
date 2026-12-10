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
  });
});
