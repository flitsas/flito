// FLITO — «Cliente 360» (Épica #14911, PR a, bloque A2). Ficha interna de Operaciones: selector ordenado por alertas
// + ficha del cliente. UX `docs/ux/epica-14911-ficha-360.md` (Revisión v4); diseño
// `docs/diseno/epica-14911-clientes-360-informes.md` §2.2–§2.7.
//
// Mock total: `/api/flito/clientes-360/*` se sirve con `page.route` (el catch-all de `fixtures` tapa el resto). Datos
// ficticios (`helpers/datos-demo.ts`, placas serie `ZZ`). Se cubre: selector ordenado (criticas ↓ · total ↓ ·
// nombre) con las hijas fuera de la tira y en el combobox con «Hija de …», resumen en error → orden alfabético con
// aviso, lista en error sin tumbar la ficha, ficha llena, un bloque en error no tumba los demás y su reintento,
// cifra → panel de detalle por la ruta autenticada (sin token, sin Excel), periodo en el body, 404 / id inválido,
// enlace desde `/clients` con `hasPage`, usuario sin permiso sin entrada ni enlace, y 375 px sin desborde.
import type { Page, Route } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { loginAs, ADMIN_USER, FINANCIERA_USER, funcionesDe } from '../helpers/auth';
import { EMPRESAS_DEMO, NOMBRES_DEMO } from '../helpers/datos-demo';

type Json = Record<string, unknown>;
const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const RE_LISTA = /\/api\/flito\/clientes-360\/clientes$/;
const RE_FICHA = /\/api\/flito\/clientes-360\/clientes\/(\d+)\/ficha$/;
const RE_DETALLE = /\/api\/flito\/clientes-360\/clientes\/(\d+)\/detalle$/;
const RE_RUTINA = /\/api\/flito\/clientes-360\/clientes\/(\d+)\/rutina(\/[^/]+)?$/;

// ── Datos ────────────────────────────────────────────────────────────────────────────────────────────────
const [CABEZA, SUELTO_A, SUELTO_B] = EMPRESAS_DEMO;
const HIJA = 'Compañía Hija Demo';
const AL_DIA = 'Transportes Demo Al Día';
const IDS = { cabeza: 301, hija: 302, sueltoA: 303, sueltoB: 304, alDia: 305 } as const;
const RANGO = { desde: '2026-12-01', hasta: '2026-12-11' };
const HOY = '2026-12-11';

const ref = (id: number, nombre: string) => ({ id, nombre });
const CLIENTES = [
  { ...ref(IDS.sueltoA, SUELTO_A), activo: true, esCabeza: false, padre: null },
  { ...ref(IDS.cabeza, CABEZA), activo: true, esCabeza: true, padre: null },
  { ...ref(IDS.hija, HIJA), activo: true, esCabeza: false, padre: ref(IDS.cabeza, CABEZA) },
  { ...ref(IDS.sueltoB, SUELTO_B), activo: true, esCabeza: false, padre: null },
  { ...ref(IDS.alDia, AL_DIA), activo: true, esCabeza: false, padre: null },
];
const porClave = (n: number) => ({
  borrador_abandonado: n, sin_respuesta_organismo: 0, soat_por_vencer: 0, soat_sin_gestion: 0, impuesto_sin_gestion: 0,
  aprobado_sin_soporte: 0, retenido: 0,
});
const resumen = (salud: string, total: number, criticas: number, enCursoHoy: number) => ({ salud, total, criticas, porClave: porClave(total), enCursoHoy });
const RESUMEN = {
  [IDS.cabeza]: resumen('rojo', 23, 9, 187),
  [IDS.hija]: resumen('rojo', 30, 12, 40), // la hija tiene más alertas que todos, pero no va en la tira
  [IDS.sueltoA]: resumen('naranja', 8, 0, 41),
  [IDS.sueltoB]: resumen('rojo', 15, 9, 93),
  [IDS.alDia]: resumen('verde', 0, 0, 0),
};
function lista(cambios: Json = {}): Json {
  return { hoy: HOY, rango: RANGO, generadoEn: '2026-12-11T15:42:00.000Z', clientes: CLIENTES, resumen: { estado: 'ok', datos: RESUMEN }, ...cambios };
}

const c = (valor: number, origen: string, corte?: { dimension: string; valor: string | null }): Json => ({
  valor, detalle: valor === 0 ? null : { origen, ...(corte ? { corte } : {}) },
});
const ok = (datos: unknown) => ({ estado: 'ok', datos });
const fila = (clave: string | null, etiqueta: string, creados: number, dim: string) => ({
  clave, etiqueta, creados: c(creados, 'creados', { dimension: dim, valor: clave }), hoy: c(0, 'creados'), aprobados: c(0, 'aprobados'),
});
const filaOrg = (clave: string | null, etiqueta: string, creados: number, rech: number) => ({
  ...fila(clave, etiqueta, creados, 'organismo'), pctRechazo: null, medianaDiasRespuesta: null,
  rechazados: c(rech, 'rechazados_de_creados', clave ? { dimension: 'organismo', valor: clave } : undefined),
});
const tabla = (filas: Json[], total: Json) => ({ filas, otros: null, total });
const ALERTAS: [string, string, number, string][] = [
  ['borrador_abandonado', 'Borradores abandonados', 4, 'atencion'], ['sin_respuesta_organismo', 'Radicados sin respuesta', 6, 'critico'],
  ['soat_por_vencer', 'SOAT por vencer', 9, 'atencion'], ['soat_sin_gestion', 'SOAT sin soporte', 3, 'critico'],
  ['impuesto_sin_gestion', 'Impuestos sin soporte', 0, 'ok'], ['aprobado_sin_soporte', 'Aprobados sin soporte de pago', 1, 'atencion'],
  ['retenido', 'Trámites retenidos', 0, 'ok'],
];
const serie = [20, 31, 0, 24, 22, 18, 26, 30, 9, 40, 12];

function bloques(): Json {
  return {
    alertas: ok(ALERTAS.map(([clave, etiqueta, n, severidad]) => ({
      ...c(n, `alerta_${clave}`), clave, etiqueta, severidad, umbral: null,
      frase: n === 0 ? 'Al día: ninguno pasa su límite.' : `${n} pasan su límite hoy.`, definicion: `Definición de ${etiqueta}.`,
    }))),
    indicadores: ok({
      agrupacion: 'dia',
      creados: { ...c(623, 'creados'), anterior: null, variacionPct: null, serie: [] },
      aprobados: { ...c(397, 'aprobados'), anterior: null, variacionPct: null, serie: [] },
      tasaAprobacion: { pct: 60, anteriorPct: null, numerador: c(397, 'aprobados_de_creados'), denominador: c(623, 'creados'), radicados: c(500, 'radicados_de_creados'), serie: [] },
      tiempoAprobacion: { medianaDias: 4.8, p90Dias: 9, anteriorMedianaDias: null, base: c(397, 'aprobados'), serie: [] },
      enCurso: { total: c(187, 'en_curso'), porEstado: [] },
    }),
    tendencia: ok({
      agrupacion: 'dia',
      puntos: serie.map((v, i) => {
        const dia = `2026-12-${String(i + 1).padStart(2, '0')}`;
        return { clave: dia, etiqueta: `${i + 1} dic`, parcial: i === serie.length - 1, creados: c(v, 'creados'), aprobados: c(v, 'aprobados', { dimension: 'dia', valor: dia }) };
      }),
    }),
    avance: ok({ pasos: [] }),
    antiguedad: ok({ total: c(0, 'en_curso'), tramos: [] }),
    porOrganismo: ok({
      filas: [filaOrg('76001', 'Cali', 285, 12), filaOrg('05360', 'Itagüí', 167, 5), filaOrg('25175', 'Chía', 99, 2)],
      otros: null, total: filaOrg('__total__', 'Total', 551, 19),
    }),
    porGestor: ok(tabla(
      [fila(NOMBRES_DEMO[2], NOMBRES_DEMO[2], 211, 'gestor'), fila(null, 'Sin gestor', 74, 'gestor'), fila(NOMBRES_DEMO[3], NOMBRES_DEMO[3], 105, 'gestor')],
      fila('__total__', 'Total', 390, 'gestor'))),
    porEstado: ok(tabla(
      [fila('borrador', 'Borrador', 50, 'flit_estado'), fila('enviado', 'Enviado a OT', 19, 'flit_estado'), fila('aprobado', 'Aprobado', 397, 'flit_estado')],
      fila('__total__', 'Total', 623, 'flit_estado'))),
    porTipo: ok(tabla([], fila('__total__', 'Total', 0, 'tipo_tramite'))),
    porCompania: null,
    soat: ok({ pagados: c(434, 'soat_pagados'), vigencia: { vigente: c(0, 'soat_vigencia'), sinRegistro: c(0, 'soat_vigencia'), noVerificado: c(0, 'soat_vigencia') }, porVencer: c(9, 'soat_por_vencer'), porVencerPorSemana: [] }),
    impuestos: ok({ porEstado: [{ estado: 'pagado', etiqueta: 'Pagado', n: c(298, 'impuestos_por_estado', { dimension: 'estado', valor: 'pagado' }) }], novedades: { diferenciaValor: c(0, 'impuestos_con_diferencia'), direccion: c(0, 'impuestos_direccion_pendiente') } }),
    derechos: ok({ pagados: c(0, 'derechos_pagados'), conSoporte: c(0, 'derechos_con_soporte'), sinSoporte: c(0, 'derechos_sin_soporte') }),
  };
}

function ficha(id: number, cambios: Json = {}): Json {
  const cli = CLIENTES.find((x) => x.id === id)!;
  const companias = id === IDS.cabeza ? [ref(IDS.cabeza, CABEZA), ref(IDS.hija, HIJA)] : [ref(id, cli.nombre)];
  return {
    estado: 'activa', cliente: { ...cli, companias }, rango: RANGO, periodoAnterior: { desde: '2026-11-20', hasta: '2026-11-30' },
    hoy: HOY, generadoEn: '2026-12-11T15:42:00.000Z', salud: id === IDS.alDia ? 'verde' : 'rojo', bloques: { ...bloques(), ...cambios },
  };
}

// Las respuestas dependen de banderas del test, no del número de petición: en dev `React.StrictMode` monta dos
// veces y cada efecto de carga pide dos veces.
interface Montaje {
  lista?: () => { status: number; body: unknown };
  ficha?: (id: number) => { status: number; body: unknown };
}

/** Monta los mocks y devuelve los cuerpos y URLs que llegaron al API (para comprobar que no viaja PII). */
async function montar(page: Page, m: Montaje = {}) {
  const fichas: { url: string; body: Json }[] = [];
  const detalles: { url: string; body: Json }[] = [];
  let listas = 0;
  await page.route(RE_LISTA, (route) => {
    listas += 1;
    const r = m.lista?.() ?? { status: 200, body: lista() };
    return json(route, r.status, r.body);
  });
  await page.route(RE_FICHA, (route) => {
    const id = Number(RE_FICHA.exec(route.request().url())![1]);
    fichas.push({ url: route.request().url(), body: route.request().postDataJSON() as Json });
    const r = m.ficha?.(id) ?? { status: 200, body: ficha(id) };
    return json(route, r.status, r.body);
  });
  // PR b: la ficha monta «Su día en Operaciones», que pide su propia rutina (vacía por defecto).
  await page.route(RE_RUTINA, (route) => json(route, 200, { manuales: [], automaticas: { estado: 'ok', datos: [] } }));
  await page.route(RE_DETALLE, (route) => {
    const body = route.request().postDataJSON() as Json;
    detalles.push({ url: route.request().url(), body });
    return json(route, 200, {
      origen: body.origen, corte: body.corte ?? null, hoy: false, etiqueta: 'Trámites creados', definicion: 'Trámites creados en el periodo elegido.',
      total: 285, columnas: [{ id: 'placa', etiqueta: 'Placa', tipo: 'texto' }, { id: 'organismo', etiqueta: 'Organismo de tránsito', tipo: 'texto' }],
      filas: Array.from({ length: 25 }, (_, i) => ({ placa: `ZZA${String(100 + i)}`, organismo: 'Cali' })),
      pagina: body.pagina, tamano: body.tamano, truncado: false, rango: RANGO, generadoEn: '2026-12-11T15:42:00.000Z',
    });
  });
  return { fichas, detalles, listas: () => listas };
}

const tira = (page: Page) => page.getByRole('group', { name: /Clientes/ });
const cabecera = (page: Page) => page.getByTestId('c360-cabecera');
const seccion = (page: Page, titulo: string) => page.locator('section').filter({ has: page.getByRole('heading', { name: titulo, exact: true }) });

test.describe('Cliente 360 · selector y ficha (Épica #14911)', () => {
  test.use({ viewport: { width: 1366, height: 900 } });

  test('selector: tira ordenada por alertas, hijas solo en el combobox con «Hija de …»', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    await montar(page);
    await page.goto('/flito/clientes-360');

    await expect(page.getByRole('heading', { name: 'Cliente 360' })).toBeVisible();
    await expect(page.getByText('Todavía no ha elegido un cliente.')).toBeVisible();
    await expect(page.getByText(/Ordenados por sus alertas de hoy · 5 clientes/)).toBeVisible();
    // criticas ↓ (9, 9, 0, 0) → total ↓ (23 antes que 15) → nombre. La hija (30 alertas) no va en la tira.
    const nombres = tira(page).getByTestId('c360-tarjeta').locator('span.truncate');
    await expect(nombres).toHaveText([CABEZA, SUELTO_B, SUELTO_A, AL_DIA]);
    await expect(tira(page).getByTestId('c360-tarjeta').first()).toContainText('9 críticas, 14 atención');
    await expect(tira(page).getByTestId('c360-tarjeta').first()).toContainText('187 en curso hoy');
    await expect(tira(page).getByTestId('c360-tarjeta').last()).toContainText('Al día');
    await expect(tira(page)).not.toContainText(HIJA);

    // La hija está en el combobox, con su padre.
    await page.getByLabel(/Más clientes/).click();
    const opcion = page.getByRole('option', { name: new RegExp(HIJA) });
    await expect(opcion).toContainText(`Hija de ${CABEZA}`);
    await opcion.click();
    await expect(page).toHaveURL(new RegExp(`/flito/clientes-360/${IDS.hija}$`));
    await expect(cabecera(page)).toContainText(`Pertenece a la concesión de ${CABEZA}.`);
  });

  test('ficha llena: salud, concesión, alertas, línea de vida, productos, dónde opera y quién radica', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    const { fichas } = await montar(page);
    await page.goto('/flito/clientes-360');
    await tira(page).getByRole('button', { name: new RegExp(CABEZA) }).click();

    await expect(page).toHaveURL(new RegExp(`/flito/clientes-360/${IDS.cabeza}$`));
    await expect(cabecera(page).getByRole('heading', { name: CABEZA })).toBeVisible();
    await expect(cabecera(page)).toContainText('Con alertas críticas');
    await expect(cabecera(page)).toContainText(`Concesión · incluye 1 compañía hija: ${HIJA}`);
    await expect(tira(page).getByRole('button', { name: new RegExp(CABEZA) })).toHaveAttribute('aria-pressed', 'true');

    await expect(page.getByRole('region', { name: 'Alertas de hoy' })).toContainText('Borradores abandonados');
    await expect(seccion(page, 'Línea de vida del trámite')).toContainText('trámites creados en el periodo, dónde están hoy.');
    await expect(seccion(page, 'Línea de vida del trámite')).toContainText('Enviado a OT');
    await expect(seccion(page, 'Línea de vida del trámite')).toContainText('Rechazados por el organismo: 19');
    await expect(seccion(page, 'Productos y ritmo')).toContainText('4,8 días');
    await expect(seccion(page, 'Productos y ritmo')).toContainText('9 de cada 10 en 9 días o menos');
    await expect(seccion(page, 'Productos y ritmo')).toContainText('434');
    await expect(seccion(page, 'Productos y ritmo')).toContainText('298');
    await expect(seccion(page, 'Productos y ritmo').getByRole('img', { name: /Aprobaciones por día: promedio/ })).toBeVisible();
    await expect(seccion(page, 'Dónde opera')).toContainText('Itagüí');
    const gestores = seccion(page, 'Quién radica').locator('li span.truncate');
    await expect(gestores).toHaveText([NOMBRES_DEMO[2], NOMBRES_DEMO[3], 'Sin gestor']);
    await expect(seccion(page, 'Su día en Operaciones')).toContainText('Todavía no hay una rutina para este cliente.');

    // Ley 1581: en la URL de la petición solo el id; el body solo el periodo.
    expect(fichas[0].url).toMatch(new RegExp(`/clientes/${IDS.cabeza}/ficha$`));
    expect(Object.keys(fichas[0].body).every((k) => k === 'desde' || k === 'hasta')).toBe(true);
  });

  test('un bloque en error no tumba los demás y su «Reintentar» vuelve a pedir la ficha', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    let falla = true;
    const { fichas } = await montar(page, {
      ficha: (id) => ({ status: 200, body: falla ? ficha(id, { porGestor: { estado: 'error', motivo: 'no_disponible' } }) : ficha(id) }),
    });
    await page.goto(`/flito/clientes-360/${IDS.cabeza}`);

    await expect(seccion(page, 'Quién radica')).toContainText('No pudimos cargar este bloque. Intente de nuevo.');
    await expect(seccion(page, 'Dónde opera')).toContainText('Cali');
    await expect(seccion(page, 'Productos y ritmo')).toContainText('4,8 días');
    const antes = fichas.length;
    falla = false;
    await seccion(page, 'Quién radica').getByRole('button', { name: 'Reintentar' }).click();
    await expect(seccion(page, 'Quién radica')).toContainText('Sin gestor');
    expect(fichas).toHaveLength(antes + 1);
  });

  test('una cifra abre el detalle por la ruta autenticada: sin token y sin Excel', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    const { detalles } = await montar(page);
    await page.goto(`/flito/clientes-360/${IDS.cabeza}`);

    await seccion(page, 'Dónde opera').getByRole('button', { name: /285/ }).click();
    const panel = page.getByRole('dialog');
    await expect(panel.getByTestId('detalle-total')).toHaveText('285 trámites');
    await expect(panel.getByRole('cell', { name: 'ZZA100' })).toBeVisible();
    await expect(panel.getByTestId('detalle-excel')).toHaveCount(0);
    expect(detalles[0].url).toMatch(new RegExp(`/clientes/${IDS.cabeza}/detalle$`));
    expect(detalles[0].body).toMatchObject({ origen: 'creados', corte: { dimension: 'organismo', valor: '76001' }, pagina: 1, tamano: 25 });
    expect(detalles[0].body).not.toHaveProperty('token');
  });

  test('el periodo viaja en el body y solo recarga los bloques del periodo', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    const { fichas } = await montar(page);
    await page.goto(`/flito/clientes-360/${IDS.cabeza}`);
    await expect(seccion(page, 'Productos y ritmo')).toContainText('4,8 días');

    const antes = fichas.length;
    await page.getByRole('button', { name: 'Mes anterior' }).click();
    await expect.poll(() => fichas.length).toBe(antes + 1);
    expect(fichas[antes].body).toEqual({ desde: '2026-11-01', hasta: '2026-11-30' });
    await expect(cabecera(page).getByRole('heading', { name: CABEZA })).toBeVisible();
  });

  test('cliente no encontrado (404) e id inválido sin ir al API', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    const { fichas } = await montar(page, { ficha: () => ({ status: 404, body: { error: 'CLIENTE_NO_ENCONTRADO' } }) });
    await page.goto('/flito/clientes-360/999');
    await expect(page.getByText('No encontramos este cliente.')).toBeVisible();
    expect(fichas.length).toBeGreaterThan(0);

    // Id que no es un entero: ni una petición a la ficha.
    const antes = fichas.length;
    await page.goto('/flito/clientes-360/abc');
    await expect(page.getByText('No encontramos este cliente.')).toBeVisible();
    expect(fichas).toHaveLength(antes);
  });

  test('lista en error no tumba la ficha; resumen en error → orden alfabético con aviso', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    let listaFalla = true;
    const m = await montar(page, {
      lista: () => (listaFalla
        ? { status: 503, body: { error: 'no_disponible' } }
        : { status: 200, body: lista({ resumen: { estado: 'error', motivo: 'no_disponible' } }) }),
    });
    await page.goto(`/flito/clientes-360/${IDS.cabeza}`);
    const clientes = page.getByRole('region', { name: 'Clientes' });
    await expect(clientes).toContainText('No pudimos cargar este bloque. Intente de nuevo.');
    await expect(cabecera(page).getByRole('heading', { name: CABEZA })).toBeVisible();

    const antes = m.listas();
    listaFalla = false;
    await clientes.getByRole('button', { name: 'Reintentar' }).click();
    await expect(clientes).toContainText('No pudimos calcular las alertas de hoy: los clientes van en orden alfabético.');
    await expect(clientes).toContainText(/En orden alfabético · 5 clientes/);
    const esperados = [CABEZA, SUELTO_A, SUELTO_B, AL_DIA].sort((a, b) => a.localeCompare(b, 'es'));
    await expect(tira(page).getByTestId('c360-tarjeta').locator('span.truncate')).toHaveText(esperados);
    expect(m.listas()).toBe(antes + 1);
  });

  test('móvil 375 px: usable y sin desborde horizontal', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await loginAs(page, ADMIN_USER);
    await montar(page);
    await page.goto(`/flito/clientes-360/${IDS.cabeza}`);
    await expect(seccion(page, 'Quién radica')).toContainText('Sin gestor');
    const desborde = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(desborde).toBeLessThanOrEqual(0);
  });
});

// Capturas de la verificación visual (paso 8 del HANDOFF): solo con CLIENTES360_CAPTURAS_DIR definido. Mismos mocks;
// el tema se fija en `flit-tema` antes de cargar (como lo guarda el selector de tema del shell).
test.describe('Cliente 360 · capturas (opt-in)', () => {
  test('lleno claro/oscuro/móvil, vacío, cargando y error', async ({ page }) => {
    const dir = process.env.CLIENTES360_CAPTURAS_DIR;
    test.skip(!dir, 'Solo con CLIENTES360_CAPTURAS_DIR');
    test.setTimeout(120_000);
    await page.addInitScript(() => {
      localStorage.setItem('flit-tema', sessionStorage.getItem('tema-captura') ?? 'light');
    });
    await loginAs(page, ADMIN_USER);
    let modo: 'ok' | 'error-bloques' | 'error-ficha' | 'cargando' = 'ok';
    let soltar: () => void = () => undefined;
    const retenido = () => new Promise<void>((r) => { soltar = r; });
    let espera = Promise.resolve();
    await montar(page, {
      lista: () => (modo === 'error-bloques' ? { status: 503, body: { error: 'no_disponible' } } : { status: 200, body: lista() }),
      ficha: (id) => {
        if (modo === 'error-ficha') return { status: 503, body: { error: 'no_disponible' } };
        if (modo === 'error-bloques') {
          return { status: 200, body: ficha(id, { porGestor: { estado: 'error', motivo: 'no_disponible' }, tendencia: { estado: 'error', motivo: 'tiempo_agotado' }, soat: { estado: 'error', motivo: 'no_disponible' } }) };
        }
        return { status: 200, body: ficha(id) };
      },
    });
    // Ruta registrada después: gana sobre la de `montar` y retiene la ficha mientras `modo === 'cargando'`.
    await page.route(RE_FICHA, async (route) => {
      if (modo === 'cargando') await espera;
      await route.fallback();
    });
    const ficha360 = `/flito/clientes-360/${IDS.cabeza}`;
    const tomar = async (nombre: string, ancho: number, alto: number, completa = true) => {
      await page.setViewportSize({ width: ancho, height: alto });
      await page.mouse.move(0, 0);
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${dir}/c360-${nombre}.png`, fullPage: completa });
    };
    const sinDesborde = async () => {
      const d = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(d).toBeLessThanOrEqual(0);
    };

    // Lleno · 1366 claro (página entera y primer pliegue) + hover sobre una tarjeta del selector.
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto(ficha360);
    await expect(seccion(page, 'Quién radica')).toContainText('Sin gestor');
    await tomar('lleno-1366-claro', 1366, 768);
    await tomar('lleno-1366-claro-pliegue', 1366, 768, false);
    await sinDesborde();
    await tira(page).getByTestId('c360-tarjeta').nth(1).hover();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${dir}/c360-hover-tarjeta-1366-claro.png` });

    // Lleno · 375 claro.
    await page.setViewportSize({ width: 375, height: 812 });
    await page.reload();
    await expect(seccion(page, 'Quién radica')).toContainText('Sin gestor');
    await tomar('lleno-375-claro', 375, 812);
    await sinDesborde();

    // Lleno · 1366 oscuro.
    await page.evaluate(() => sessionStorage.setItem('tema-captura', 'dark'));
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(seccion(page, 'Quién radica')).toContainText('Sin gestor');
    await tomar('lleno-1366-oscuro', 1366, 768);
    await page.evaluate(() => sessionStorage.setItem('tema-captura', 'light'));

    // Vacío: sin cliente elegido.
    await page.goto('/flito/clientes-360');
    await expect(page.getByText('Todavía no ha elegido un cliente.')).toBeVisible();
    await tomar('vacio-1366-claro', 1366, 768);

    // Cargando: la ficha retenida.
    modo = 'cargando';
    espera = retenido();
    await page.goto(ficha360);
    await expect(page.getByRole('status', { name: 'Cargando la ficha del cliente' })).toBeVisible();
    await tomar('cargando-1366-claro', 1366, 768);
    soltar();

    // Error por bloque (lista, quién radica, gráfica y SOAT) sin tumbar el resto.
    modo = 'error-bloques';
    await page.goto(ficha360);
    await expect(seccion(page, 'Quién radica')).toContainText('No pudimos cargar este bloque.');
    await tomar('error-bloques-1366-claro', 1366, 768);

    // Error de la ficha entera (503).
    modo = 'error-ficha';
    await page.goto(ficha360);
    await expect(page.getByRole('button', { name: /Reintentar/ }).first()).toBeVisible();
    await tomar('error-ficha-1366-claro', 1366, 768);
  });
});

test.describe('Cliente 360 · acceso y enlace desde Clientes (Épica #14911)', () => {
  test.use({ viewport: { width: 1366, height: 900 } });

  const montarClientes = async (page: Page) => {
    const cli = (id: number, name: string) => ({
      id, name, active: true, document: `9001${id}`, documentType: 'NIT', phone: null, email: null, address: null, city: 'Cali',
      soatAutogestionable: false, impuestosAutogestionable: false, logisticaAutogestionable: false,
      gestorSoatSinTramite: null, permisoSinTramiteSinEfecto: false,
    });
    await page.route(/\/api\/clients(\?|$)/, (route) => json(route, 200, [cli(IDS.cabeza, CABEZA)]));
    await page.route(/\/api\/clients\/\d+\/impacto$/, (route) => json(route, 200, {
      activo: true, procesosAbiertos: { soat: 0, impuestos: 0, tramites: 0, liquidaciones: 0 }, saldoBolsa: 0,
      usuariosAfectados: 0, puedeEliminar: true, motivoNoEliminable: null,
    }));
  };

  test('«Ver Cliente 360» en la fila de Clientes abre la ficha con solo el id en la URL', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    await montarClientes(page);
    await montar(page);
    await page.goto('/clients');
    await page.getByRole('button', { name: `Acciones de ${CABEZA}` }).click();
    await page.getByRole('menu').getByRole('menuitem', { name: 'Ver Cliente 360' }).click();
    await expect(page).toHaveURL(new RegExp(`/flito/clientes-360/${IDS.cabeza}$`));
    await expect(cabecera(page).getByRole('heading', { name: CABEZA })).toBeVisible();
  });

  test('sin la página `flito_clientes_360`: ni entrada en el menú ni opción en la fila', async ({ page }) => {
    await loginAs(page, { ...FINANCIERA_USER, allowedPages: ['clients'] });
    await montarClientes(page);
    await page.goto('/clients');
    await expect(page.locator('a[href="/flito/clientes-360"]')).toHaveCount(0);
    const acciones = page.getByRole('button', { name: `Acciones de ${CABEZA}` });
    if (await acciones.count()) {
      await acciones.click();
      await expect(page.getByRole('menuitem', { name: 'Ver Cliente 360' })).toHaveCount(0);
    }
  });
});

// ── «Su día en Operaciones» (PR b, D-b11/D-b12; UX `docs/ux/epica-14911-informes.md` §8) ─────────────────────────
const RUTINA_EDITAR = 'clients.clientes_360.rutina_editar';
const conRutina = { funciones: [...funcionesDe(ADMIN_USER), RUTINA_EDITAR, 'informes.informe.ver', 'informes.informe.generar'] };
type FilaManual = { id: string; hora: string; tarea: string; responsable: 'operaciones'; orden: number; actualizadoEn: string };
const manual = (id: string, hora: string, tarea: string, orden: number): FilaManual =>
  ({ id, hora, tarea, responsable: 'operaciones', orden, actualizadoEn: '2026-12-10T15:00:00.000Z' });
const AUTOMATICAS = [
  // D-b11: `tarea` ya no lleva el nombre; la compañía viaja en `compania` (cabeza e hija). Las pausadas no llegan.
  { hora: '07:00', tarea: 'Enviar los soportes del día anterior', origen: 'envio_soportes', compania: { id: IDS.cabeza, nombre: CABEZA } },
  { hora: '07:00', tarea: 'Enviar los soportes del día anterior', origen: 'envio_soportes', compania: { id: IDS.hija, nombre: HIJA } },
];

/** Rutina en memoria: el PUT crea/edita y el DELETE borra; devuelve las escrituras para comprobar el body. */
async function montarRutina(page: Page, inicial: FilaManual[], opciones: { autoFalla?: () => boolean; falla?: () => boolean; llena?: boolean; automaticas?: Json[] } = {}) {
  const filas = [...inicial];
  const escrituras: { metodo: string; url: string; body: Json | null }[] = [];
  await page.route(RE_RUTINA, async (route) => {
    const req = route.request();
    const metodo = req.method();
    if (metodo === 'GET') {
      if (opciones.falla?.()) return json(route, 503, { error: 'no_disponible' });
      return json(route, 200, {
        manuales: filas,
        automaticas: opciones.autoFalla?.() ? { estado: 'error', motivo: 'no_disponible' } : { estado: 'ok', datos: opciones.automaticas ?? AUTOMATICAS },
      });
    }
    const body = metodo === 'PUT' ? (req.postDataJSON() as Json) : null;
    escrituras.push({ metodo, url: req.url(), body });
    if (metodo === 'PUT') {
      if (opciones.llena && !body!.id) return json(route, 422, { error: 'RUTINA_LLENA' });
      const fila = manual((body!.id as string) ?? `n${filas.length + 1}`, body!.hora as string, body!.tarea as string, body!.orden as number);
      const i = filas.findIndex((f) => f.id === fila.id);
      if (i >= 0) filas[i] = fila; else filas.push(fila);
      return json(route, 200, fila);
    }
    const id = RE_RUTINA.exec(req.url())![2].slice(1);
    filas.splice(filas.findIndex((f) => f.id === id), 1);
    return route.fulfill({ status: 204, body: '' });
  });
  return { escrituras };
}

const suDia = (page: Page) => seccion(page, 'Su día en Operaciones');
const tareas = (page: Page) => suDia(page).getByRole('list', { name: `Rutina diaria de ${CABEZA}` }).getByRole('listitem');

test.describe('Cliente 360 · Su día en Operaciones (Épica #14911, PR b)', () => {
  test.use({ viewport: { width: 1366, height: 900 } });

  test('con permiso: automáticas de solo lectura primero, añadir, subir entre la misma hora y eliminar', async ({ page }) => {
    await loginAs(page, ADMIN_USER, conRutina);
    await montar(page);
    const { escrituras } = await montarRutina(page, [
      manual('m1', '08:00', 'Revisar los trámites retenidos', 0),
      manual('m2', '08:00', 'Pedir respuesta de los radicados', 1),
      manual('m3', '16:00', 'Cerrar el día', 0),
    ]);
    await page.goto(`/flito/clientes-360/${IDS.cabeza}`);

    await expect(suDia(page)).toContainText('2 de 5 tareas las hace FLITO solo.');
    await expect(tareas(page)).toHaveCount(5);
    await expect(tareas(page).nth(0)).toContainText('7:00');
    await expect(tareas(page).nth(0)).toContainText('FLITO lo hace');
    await expect(tareas(page).nth(1)).toContainText(HIJA);
    // D-b11: cada fila automática nombra su compañía (cabeza e hija) y enlaza a la configuración de ESA compañía.
    await expect(tareas(page).nth(0)).toContainText(`Enviar los soportes del día anteriorLo configura Envío de soportes · ${CABEZA}`);
    await expect(tareas(page).nth(1)).toContainText(`Lo configura Envío de soportes · ${HIJA}`);
    await expect(tareas(page).nth(1).getByRole('link', { name: 'Envío de soportes' })).toHaveAttribute('href', `/flito/envios/config/${IDS.hija}`);
    await expect(tareas(page).nth(0).getByRole('button')).toHaveCount(0);
    await expect(tareas(page).nth(2)).toContainText('Revisar los trámites retenidos');
    await expect(tareas(page).nth(2)).toContainText('Operaciones');

    // Subir: la primera de las 8:00 no sube; la segunda sí (intercambia su orden con la vecina).
    await page.getByRole('button', { name: 'Acciones de la tarea de las 8:00: Revisar los trámites retenidos' }).click();
    await expect(page.getByRole('menuitem', { name: /Subir/ })).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByRole('menu')).toContainText('Ya es la primera de las 8:00.');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Acciones de la tarea de las 16:00: Cerrar el día' }).click();
    await expect(page.getByRole('menu')).toContainText('Solo se ordena entre tareas a la misma hora.');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Acciones de la tarea de las 8:00: Pedir respuesta de los radicados' }).click();
    await page.getByRole('menuitem', { name: /Subir/ }).click();
    await expect(tareas(page).nth(2)).toContainText('Pedir respuesta de los radicados');
    expect(escrituras.slice(0, 2).map((e) => [e.body!.id, e.body!.orden])).toEqual([['m2', 0], ['m1', 1]]);
    await page.keyboard.press('Escape');

    // Añadir: responsable siempre `operaciones`, al final de su hora.
    await suDia(page).getByRole('button', { name: 'Añadir tarea' }).click();
    const modal = page.getByRole('dialog');
    await modal.getByRole('button', { name: 'Guardar tarea' }).click();
    await expect(modal.getByText('Indique la hora.')).toBeVisible();
    await expect(modal.getByText('Escriba la tarea.')).toBeVisible();
    await modal.getByLabel('Hora').fill('08:00');
    await modal.getByLabel('Tarea').fill('Confirmar matrículas de mañana');
    await expect(modal).toContainText('30 / 160');
    await modal.getByRole('button', { name: 'Guardar tarea' }).click();
    await expect(page.getByText('Tarea añadida.')).toBeVisible();
    expect(escrituras.at(-1)!.body).toEqual({ hora: '08:00', tarea: 'Confirmar matrículas de mañana', responsable: 'operaciones', orden: 2 });
    await expect(tareas(page)).toHaveCount(6);

    // Eliminar.
    await page.getByRole('button', { name: 'Acciones de la tarea de las 16:00: Cerrar el día' }).click();
    await page.getByRole('menuitem', { name: 'Eliminar' }).click();
    await expect(page.getByRole('dialog')).toContainText(`«Cerrar el día», a las 16:00, deja de aparecer en el día de ${CABEZA}.`);
    await page.getByRole('dialog').getByRole('button', { name: 'Eliminar tarea' }).click();
    await expect(page.getByText('Tarea eliminada.')).toBeVisible();
    await expect(tareas(page)).toHaveCount(5);
    expect(escrituras.at(-1)!.metodo).toBe('DELETE');
    expect(escrituras.every((e) => !new URL(e.url).search)).toBe(true);
  });

  for (const conPermiso of [true, false]) {
    test(`(c) informe diario programado: «Programaciones de informes» ${conPermiso ? 'enlaza con' : 'es texto sin'} permiso de programar (N-c3)`, async ({ page }) => {
      const diaria = { hora: '06:00', tarea: 'Preparar el informe diario «Resumen ejecutivo» para revisar', origen: 'informe_programado', compania: { id: IDS.cabeza, nombre: CABEZA } };
      await loginAs(page, ADMIN_USER, conPermiso ? { funciones: [...conRutina.funciones, 'informes.programaciones.gestionar'] } : conRutina);
      await montar(page);
      await montarRutina(page, [], { automaticas: [diaria] });
      await page.goto(`/flito/clientes-360/${IDS.cabeza}`);
      await expect(tareas(page).nth(0)).toContainText(`Preparar el informe diario «Resumen ejecutivo» para revisarLo configura Programaciones de informes · ${CABEZA}`);
      const enlace = tareas(page).nth(0).getByRole('link', { name: 'Programaciones de informes' });
      if (conPermiso) await expect(enlace).toHaveAttribute('href', '/flito/informes/programaciones');
      else await expect(enlace).toHaveCount(0);
    });
  }

  test('sin `rutina_editar`: solo lectura, sin «Añadir tarea» ni menús', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    await montar(page);
    await montarRutina(page, [manual('m1', '08:00', 'Revisar los trámites retenidos', 0)]);
    await page.goto(`/flito/clientes-360/${IDS.cabeza}`);
    await expect(tareas(page)).toHaveCount(3);
    await expect(suDia(page).getByRole('button', { name: 'Añadir tarea' })).toHaveCount(0);
    await expect(suDia(page).getByRole('button', { name: /Acciones de la tarea/ })).toHaveCount(0);
  });

  test('automáticas en error no tumban las manuales; error total con reintento; tope de 30 (422 RUTINA_LLENA)', async ({ page }) => {
    await loginAs(page, ADMIN_USER, conRutina);
    await montar(page);
    let total = true;
    await montarRutina(page, [manual('m1', '08:00', 'Revisar los trámites retenidos', 0)], { autoFalla: () => true, falla: () => total, llena: true });
    await page.goto(`/flito/clientes-360/${IDS.cabeza}`);
    await expect(suDia(page)).toContainText('No pudimos cargar este bloque. Intente de nuevo.');
    await expect(suDia(page).getByRole('button', { name: 'Añadir tarea' })).toHaveCount(0);
    total = false;
    await suDia(page).getByRole('button', { name: 'Reintentar' }).click();
    await expect(suDia(page)).toContainText('No pudimos cargar las tareas que FLITO hace solo. Por ahora se ven solo las de Operaciones.');
    await expect(tareas(page)).toHaveCount(1);
    await expect(suDia(page).getByRole('button', { name: /Acciones de la tarea de las 8:00/ })).toBeVisible();

    await suDia(page).getByRole('button', { name: 'Añadir tarea' }).click();
    await page.getByRole('dialog').getByLabel('Hora').fill('09:30');
    await page.getByRole('dialog').getByLabel('Tarea').fill('Llamar al asesor');
    await page.getByRole('dialog').getByRole('button', { name: 'Guardar tarea' }).click();
    await expect(page.getByRole('dialog')).toContainText('Llegó al máximo de 30 tareas. Elimine alguna para añadir otra.');
  });

  test('con 30 tareas, «Añadir tarea» deshabilitado con el motivo visible', async ({ page }) => {
    await loginAs(page, ADMIN_USER, conRutina);
    await montar(page);
    await montarRutina(page, Array.from({ length: 30 }, (_, i) => manual(`m${i}`, `${String(8 + (i % 10)).padStart(2, '0')}:00`, `Tarea ${i + 1}`, Math.floor(i / 10))));
    await page.goto(`/flito/clientes-360/${IDS.cabeza}`);
    await expect(suDia(page).getByRole('button', { name: 'Añadir tarea' })).toBeDisabled();
    await expect(suDia(page)).toContainText('Llegó al máximo de 30 tareas. Elimine alguna para añadir otra.');
  });

  test('«Nuevo informe» desde la ficha abre el formulario con el cliente elegido, sin nada en la URL', async ({ page }) => {
    await loginAs(page, ADMIN_USER, conRutina);
    await montar(page);
    await page.route(/\/api\/flito\/informes\/clientes$/, (route) => json(route, 200, { clientes: [{ id: IDS.cabeza, nombre: CABEZA, datosFiscalesCompletos: true }] }));
    await page.route(/\/api\/flito\/informes\/modelos$/, (route) => json(route, 200, { modelos: [] }));
    await page.goto(`/flito/clientes-360/${IDS.cabeza}`);
    await page.getByRole('button', { name: 'Nuevo informe' }).click();
    await expect(page).toHaveURL(/\/flito\/informes\/nuevo$/);
    await expect(page.getByLabel('Cliente').first()).toContainText(CABEZA);
  });

  test('móvil 375 px: Su día sin desborde horizontal', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await loginAs(page, ADMIN_USER, conRutina);
    await montar(page);
    await montarRutina(page, [manual('m1', '08:00', 'Revisar los trámites retenidos y llamar al asesor del concesionario', 0)]);
    await page.goto(`/flito/clientes-360/${IDS.cabeza}`);
    await expect(tareas(page)).toHaveCount(3);
    const d = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(d).toBeLessThanOrEqual(0);
  });

  test('capturas (opt-in): Su día con y sin permiso, claro/oscuro/móvil', async ({ page }) => {
    const dir = process.env.INFORMES_CAPTURAS_DIR;
    test.skip(!dir, 'Solo con INFORMES_CAPTURAS_DIR');
    test.setTimeout(120_000);
    await page.addInitScript(() => { localStorage.setItem('flit-tema', sessionStorage.getItem('tema-captura') ?? 'light'); });
    const filas = [
      manual('m1', '08:00', 'Revisar los trámites retenidos y llamar al asesor del concesionario', 0),
      manual('m2', '08:00', 'Pedir al organismo respuesta de los radicados con más de 15 días', 1),
      manual('m3', '16:00', 'Cerrar el día: borradores abandonados y SOAT sin soporte', 0),
    ];
    const tomar = async (nombre: string, ancho: number, alto: number) => {
      await page.setViewportSize({ width: ancho, height: alto });
      await page.mouse.move(0, 0);
      await page.waitForTimeout(400);
      await suDia(page).screenshot({ path: `${dir}/${nombre}.png` });
      const d = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(d, nombre).toBeLessThanOrEqual(0);
    };
    for (const [opciones, sufijoPermiso] of [[conRutina, 'con-permiso'], [{}, 'sin-permiso']] as const) {
      await loginAs(page, ADMIN_USER, opciones);
      await montar(page);
      await montarRutina(page, filas);
      for (const [t, sufijo] of [['light', 'claro'], ['dark', 'oscuro']] as const) {
        await page.setViewportSize({ width: 1366, height: 768 });
        await page.goto(`/flito/clientes-360/${IDS.cabeza}`);
        await page.evaluate((x) => sessionStorage.setItem('tema-captura', x), t);
        await page.reload();
        await expect(tareas(page)).toHaveCount(5);
        await tomar(`su-dia-${sufijoPermiso}-1366-${sufijo}`, 1366, 768);
        if (t === 'light') await tomar(`su-dia-${sufijoPermiso}-375-claro`, 375, 812);
      }
      await page.evaluate(() => sessionStorage.setItem('tema-captura', 'light'));
    }
  });
});
