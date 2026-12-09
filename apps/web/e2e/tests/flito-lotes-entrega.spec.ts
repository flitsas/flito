import type { Page, Route } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { loginAs, OPERACIONES_USER, AUDITOR_USER, OPERACIONES_SIN_LOTES_USER } from '../helpers/auth';
import { abrirFiltros, controlMulti, panelFiltros } from '../helpers/filtrosTramites';

// FLITO — Lote «entregado» para FLIT 2 (Épica #14782, ADR-0057). FLITO arma el lote y muestra el texto copiable;
// FLIT 2 lo aplica. Aquí: generar desde la selección (k de n y desglose), navegar al lote, copiar, KPIs y aviso de
// mezcla de compañías, las dos tablas con su selector «Columnas» y sus 4 estados, «Anular lote» con confirmación en
// pantalla, el filtro «Lote» y la vista rápida «Listos para entregar». El backend está mockeado.

const LOTE_ID = '0b5e3c1a-7d2f-4c11-9a0e-5d8e6f1b2a07';
const LOTE_CERRADO_ID = '1c6f4d2b-8e3a-4d22-8b1f-6e9f7a2c3b08';
const DIA = 86_400_000;
const ahora = Date.now();
const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const TEXTO = [
  'LOTE LT-0007 · destino=entregado · n=3',
  '3f2a9c1e-7b4d-4e21-9a0c-5d8e6f1b2a01\t2026-0004121',
  '8c1d2e3f-4a5b-46c7-8d9e-0f1a2b3c4d02\t2026-0004122',
  '1a2b3c4d-5e6f-4789-a0b1-c2d3e4f5a603\t2026-0004130',
].join('\n');

const LOTE = {
  id: LOTE_ID, numero: 7, codigo: 'LT-0007', estado: 'parcial', abierto: true, destino: 'entregado', modoSeleccion: 'ids',
  nSeleccionados: 4, nItems: 3, nAplicados: 1, nPendientes: 2, nCompanias: 2, creadoPor: 'Laura Gestora',
  creadoEn: new Date(ahora - 60_000).toISOString(), venceEn: new Date(ahora + 7 * DIA).toISOString(), cerradoEn: null, anuladoPor: null,
  texto: TEXTO,
};
const LOTE_CERRADO = {
  ...LOTE, id: LOTE_CERRADO_ID, numero: 5, codigo: 'LT-0005', estado: 'aplicado', abierto: false, nAplicados: 3, nPendientes: 0,
  nCompanias: 1, creadoEn: new Date(ahora - 3 * DIA).toISOString(), cerradoEn: new Date(ahora - DIA).toISOString(),
};
const resumen = ({ texto: _t, ...r }: typeof LOTE) => r;
const ITEMS = [
  { tramiteId: 't-1', orden: 2, idFlit2: '8c1d2e3f-4a5b-46c7-8d9e-0f1a2b3c4d02', radicado: '2026-0004122', companiaNombre: 'Concesionario Norte',
    concesion: 'Chevrolet Norte', transito: 'Chía', placa: 'KTR52F', resultado: 'pendiente', asignadoDesde: null,
    flitEstadoActual: 'Asignado', flitEstadoFinal: null, conciliadoEn: null },
  { tramiteId: 't-2', orden: 3, idFlit2: '1a2b3c4d-5e6f-4789-a0b1-c2d3e4f5a603', radicado: '2026-0004130', companiaNombre: 'Autos Sabana',
    concesion: null, transito: 'Mosquera', placa: 'PQS40D', resultado: 'pendiente', asignadoDesde: null,
    flitEstadoActual: 'Preparado', flitEstadoFinal: null, conciliadoEn: null },
];

const CAT_LOTES = [
  ['lote', 'Lote', true], ['creado', 'Creado'], ['creado_por', 'Creado por'], ['tramites', 'Trámites'], ['companias', 'Compañías'],
  ['avance', 'Avance'], ['vence', 'Vence'], ['estado', 'Estado'],
] as const;
const CAT_PEND = [
  ['tramite', 'Trámite', true], ['vehiculo', 'Vehículo'], ['empresa_gestora', 'Empresa gestora'], ['concesion', 'Concesión'],
  ['transito', 'Tránsito'], ['estado_flit2', 'Estado en FLIT 2'], ['detectado', 'Detectado'],
] as const;
const respuestaVistas = (tablaId: string, cat: ReadonlyArray<readonly [string, string, boolean?]>, sistema: string[]) => ({
  tablaId, columnasDisponibles: cat.map(([clave, etiqueta, fija]) => ({ clave, etiqueta, fija: fija === true })),
  vistaActiva: { id: null, origen: 'sistema', columnas: sistema }, sistema: { columnas: sistema }, vistas: [],
  limites: { columnasPorVista: 30, vistasPersonales: 20 },
});

interface OpcionesLotes { listado?: 'ok' | 'vacio' | 'error'; items?: 'ok' | 'vacio' | 'error' }

/** Mocks de la página de lotes. Devuelve los cuerpos de «anular» y un conmutador para el listado. */
async function mockLotes(page: Page, op: OpcionesLotes = {}) {
  let listado = op.listado ?? 'ok';
  let items = op.items ?? 'ok';
  const anulados: unknown[] = [];
  let lote: typeof LOTE = LOTE;
  await page.route(/\/api\/flito\/vistas-columnas\/flito-lotes-pendientes/, (r) =>
    json(r, respuestaVistas('flito-lotes-pendientes', CAT_PEND, ['tramite', 'empresa_gestora', 'estado_flit2'])));
  await page.route(/\/api\/flito\/vistas-columnas\/flito-lotes(\?|$)/, (r) =>
    json(r, respuestaVistas('flito-lotes', CAT_LOTES, ['lote', 'creado', 'avance', 'estado'])));
  await page.route(/\/api\/flito\/lotes\?/, (r) => {
    if (listado === 'error') return json(r, { error: 'detalle interno' }, 500);
    const its = listado === 'vacio' ? [] : [resumen(lote), resumen(LOTE_CERRADO)];
    return json(r, { items: its, total: its.length, page: 1, pageSize: 20 });
  });
  await page.route(new RegExp(`/api/flito/lotes/${LOTE_ID}$`), (r) => json(r, lote));
  await page.route(new RegExp(`/api/flito/lotes/${LOTE_ID}/items/buscar$`), (r) => {
    if (items === 'error') return json(r, { error: 'detalle interno' }, 500);
    const its = items === 'vacio' || !lote.abierto ? [] : ITEMS;
    return json(r, { items: its, total: its.length, page: 1, pageSize: 50 });
  });
  await page.route(new RegExp(`/api/flito/lotes/${LOTE_ID}/anular$`), (r) => {
    anulados.push(r.request().postDataJSON());
    lote = { ...LOTE, estado: 'anulado', abierto: false, cerradoEn: new Date().toISOString(), anuladoPor: 'Operaciones E2E' };
    return json(r, lote);
  });
  return {
    anulados,
    setListado: (v: OpcionesLotes['listado']) => { listado = v ?? 'ok'; },
    setItems: (v: OpcionesLotes['items']) => { items = v ?? 'ok'; },
  };
}

// ── Bandeja ───────────────────────────────────────────────────────────────────────────────────────
const fila = (n: number, p: Record<string, unknown>) => ({
  fechaCreacion: '2026-12-01T12:00:00Z', tramiteId: `aaaaaaaa-0000-0000-0000-00000000000${n}`, idFlit: `FLIT-500${n}`,
  estado: 'Asignado', asignado: true, fuente: 'flit2', tipoTramite: 'Traspaso', ciudad: 'Pereira', empresaExiste: true,
  empresaNit: '900222', secretariaEmparejada: true, transitoNombre: 'STT Pereira', facturaVentaFlitId: null,
  companiaNombre: 'Concesionario Sur', organismoNombre: 'STT Pereira',
  vehiculo: { vin: `VIN00000000000${n}`, placa: `ABC12${n}`, marca: 'Renault', linea: 'Kwid' },
  compradorPrincipal: null, compradores: [], excepcionesAutogestion: [], soatAutogestionado: false,
  soat: { id: `s${n}`, estado: 'pagado', proveedorSoatNombre: 'Seguros Alfa', valorPagado: 450000 }, soatResuelto: true,
  impuesto: { id: `i${n}`, estado: 'pagado', tieneFacturaVenta: true, valorPagado: 120000 }, impuestosResueltos: true,
  vigenciaTramite: 'vigente', listoParaEntregar: true,
  lote: { elegible: true, abierto: null }, asignadoDesde: '2026-12-01T12:00:00Z', ...p,
});
const FILAS = [
  fila(1, {}),
  fila(2, {}),
  // FLIT 1: no entra (motivo aproximado en la fila: «No viene de FLIT 2»).
  fila(3, { fuente: 'flit', lote: { elegible: false, abierto: null }, asignadoDesde: null }),
  // Ya en un lote abierto: chip «En LT-0007».
  fila(4, { lote: { elegible: false, abierto: { id: LOTE_ID, codigo: 'LT-0007' } } }),
];

async function mockBandeja(page: Page) {
  const urls: string[] = [];
  const previas: unknown[] = [];
  const generados: unknown[] = [];
  await page.route(/\/api\/flito\/tramites\/facetas/, (r) => json(r, { estados: ['Asignado'], ciudades: ['Pereira'], transitos: ['STT Pereira'], concesiones: [] }));
  await page.route(/\/api\/flito\/tramites\?/, (r) => { urls.push(r.request().url()); return json(r, { items: FILAS, total: FILAS.length, page: 1, pageSize: 50, marca: 'm1' }); });
  await page.route(/\/api\/flito\/lotes\/previsualizar$/, (r) => {
    previas.push(r.request().postDataJSON());
    return json(r, { n: 3, k: 2, nCompanias: 1, descartes: { no_flit2: 1 } });
  });
  await page.route(/\/api\/flito\/lotes$/, (r) => {
    if (r.request().method() !== 'POST') return r.fallback();
    generados.push(r.request().postDataJSON());
    return json(r, LOTE, 201);
  });
  return { urls, previas, generados };
}

test.describe('Épica #14782 — lote «entregado» para FLIT 2', () => {
  test('generar desde la selección: «(2 de 3)», nota del motivo, chip del lote abierto, desglose y navega al lote', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const b = await mockBandeja(page);
    await mockLotes(page);
    await page.goto('/flito/tramites');
    // En frío (primer test del archivo) la bandeja tarda más que el timeout por defecto en pintar la primera fila.
    await expect(page.getByText('FLIT-5001')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('link', { name: 'Lotes enviados' })).toBeVisible();
    await expect(page.getByText('En LT-0007')).toBeVisible();

    for (const n of [1, 2, 3]) await page.getByLabel(`Seleccionar ABC12${n}`).check();
    await expect(page.getByRole('button', { name: /^Entregar/ })).toHaveCount(0);
    const generar = page.getByRole('button', { name: 'Generar lote para FLIT 2 (2 de 3)', exact: true });
    await expect(generar).toBeEnabled();
    await expect(page.getByText(/De las 3 filas marcadas, 2 entran al lote\. Solo entran trámites de FLIT 2 en\s+Asignado/)).toBeVisible();
    await expect(page.getByText('No entra al lote: No viene de FLIT 2.')).toBeVisible();

    await generar.click();
    const dialogo = page.getByRole('dialog', { name: 'Generar lote para FLIT 2' });
    await expect(dialogo.getByTestId('lote-k-de-n')).toContainText('2 de 3');
    await expect(dialogo.getByRole('list', { name: 'Trámites que no entran, por motivo' })).toContainText('No viene de FLIT 2');
    expect(b.previas[0]).toEqual({ seleccion: { tipo: 'ids', tramiteIds: FILAS.slice(0, 3).map((f) => f.tramiteId) } });

    await dialogo.getByRole('button', { name: 'Generar lote (2)' }).click();
    await expect(page).toHaveURL(new RegExp(`/flito/tramites/lotes/${LOTE_ID}$`));
    await expect(page.getByRole('heading', { name: 'Lote LT-0007 listo para FLIT 2', level: 1 })).toBeVisible();
    expect(b.generados).toHaveLength(1);
  });

  test('«Generar lote con el filtro» manda los filtros en el body (no en la URL) y previsualiza', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const b = await mockBandeja(page);
    await mockLotes(page);
    await page.goto('/flito/tramites');
    await expect(page.getByText('FLIT-5001')).toBeVisible({ timeout: 15_000 }); // arranque en frío del dev server
    await page.getByRole('button', { name: 'Listos para entregar' }).click();
    await expect.poll(() => b.urls.some((u) => u.includes('listosLote=1'))).toBe(true);
    await page.getByRole('button', { name: 'Generar lote con el filtro' }).click();
    await expect(page.getByRole('dialog', { name: 'Generar lote para FLIT 2' })).toContainText('trámites del filtro actual');
    expect(b.previas[0]).toEqual({ seleccion: { tipo: 'filtro', filtros: { orden: 'antiguos', listosLote: '1' } } });
    expect(page.url()).not.toContain('listosLote');
  });

  test('filtro «Lote» y vista rápida «Listos para entregar» llegan a la query del listado', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const b = await mockBandeja(page);
    await mockLotes(page);
    await page.goto('/flito/tramites');
    await expect(page.getByText('FLIT-5001')).toBeVisible({ timeout: 15_000 }); // arranque en frío del dev server

    const vista = page.getByRole('button', { name: 'Listos para entregar' });
    await vista.click();
    await expect(vista).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => b.urls.at(-1) ?? '').toContain('listosLote=1');
    await vista.click();
    await expect(vista).toHaveAttribute('aria-pressed', 'false');

    await abrirFiltros(page);
    await panelFiltros(page).getByRole('button', { name: /^Filtrar por lote/ }).click();
    await panelFiltros(page).getByRole('radio', { name: 'Sin lote abierto', exact: true }).click();
    await expect.poll(() => b.urls.at(-1) ?? '').toContain('lote=sin');
    // Un LT concreto (de `GET /flito/lotes`) también es opción.
    await panelFiltros(page).getByRole('button', { name: /^Filtrar por lote/ }).click();
    await panelFiltros(page).getByRole('radio', { name: 'LT-0007', exact: true }).click();
    await expect.poll(() => b.urls.at(-1) ?? '').toContain(`lote=${LOTE_ID}`);
    // Antigüedad en Asignado: «min-max» en días.
    await panelFiltros(page).getByRole('button', { name: /^Filtrar por antigüedad en Asignado/ }).click();
    await panelFiltros(page).getByRole('radio', { name: 'De 3 a 7 días', exact: true }).click();
    await expect.poll(() => b.urls.at(-1) ?? '').toMatch(/asignadoDiasMin=3&asignadoDiasMax=7/);
  });

  test('filtros «Asignado» (fecha) y «Antigüedad en Asignado» viajan como asignadoDesde/Hasta y asignadoDiasMin/Max', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const b = await mockBandeja(page);
    await mockLotes(page);
    await page.goto('/flito/tramites');
    await expect(page.getByText('FLIT-5001')).toBeVisible({ timeout: 15_000 });
    expect(b.urls.at(-1) ?? '').not.toMatch(/asignadoDesde|asignadoHasta|asignadoDiasMin|asignadoDiasMax/);

    await abrirFiltros(page);
    // «Asignado» es el rango de fechas (botón «Asignado Cualquier fecha»); el atajo «7 días» pone hoy-6 → hoy.
    await controlMulti(page, 'Asignado').click();
    await page.getByRole('dialog', { name: 'Rango de fechas: Asignado' }).getByRole('button', { name: '7 días', exact: true }).click();
    await expect.poll(() => b.urls.at(-1) ?? '').toMatch(/asignadoDesde=\d{4}-\d{2}-\d{2}&asignadoHasta=\d{4}-\d{2}-\d{2}/);
    const q = new URL(b.urls.at(-1)!).searchParams;
    const dias = (Date.parse(q.get('asignadoHasta')!) - Date.parse(q.get('asignadoDesde')!)) / DIA;
    expect(dias).toBe(6);
    await page.keyboard.press('Escape');

    // «Antigüedad en Asignado»: «8-15» → los dos extremos; se suman al rango de fechas, no lo reemplazan.
    await panelFiltros(page).getByRole('button', { name: /^Filtrar por antigüedad en Asignado/ }).click();
    await panelFiltros(page).getByRole('radio', { name: 'De 8 a 15 días', exact: true }).click();
    await expect.poll(() => b.urls.at(-1) ?? '').toContain('asignadoDiasMin=8&asignadoDiasMax=15');
    const final = new URL(b.urls.at(-1)!).searchParams;
    expect(final.get('asignadoDesde')).toBe(q.get('asignadoDesde'));
    expect(final.get('asignadoHasta')).toBe(q.get('asignadoHasta'));
    // «Más de 15 días» es abierto por arriba: solo viaja el mínimo.
    await panelFiltros(page).getByRole('button', { name: /^Filtrar por antigüedad en Asignado/ }).click();
    await panelFiltros(page).getByRole('radio', { name: 'Más de 15 días', exact: true }).click();
    await expect.poll(() => b.urls.at(-1) ?? '').toContain('asignadoDiasMin=16');
    expect(b.urls.at(-1)).not.toContain('asignadoDiasMax');
  });

  test('detalle del lote: KPIs, aviso de mezcla, copiar con toast y tablas con sus columnas por defecto', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await loginAs(page, OPERACIONES_USER);
    await mockLotes(page);
    await page.goto(`/flito/tramites/lotes/${LOTE_ID}`);

    await expect(page.getByRole('heading', { name: 'Lote LT-0007 listo para FLIT 2', level: 1 })).toBeVisible();
    await expect(page.getByText('Cópialo y pégalo en FLIT 2 › Trámites › Cambio masivo a entregado. FLITO no cambia el estado: lo hace FLIT 2.')).toBeVisible();
    const kpis = page.getByRole('region', { name: 'Resumen del lote' });
    await expect(kpis).toContainText('Trámites');
    await expect(kpis).toContainText('En 7 días');
    await expect(page.getByText('Mezcla 2 compañías: debe pegarlo un SuperAdmin de FLIT 2.')).toBeVisible();
    await expect(page.getByTestId('texto-lote')).toHaveValue(TEXTO);
    await expect(page.getByText('Solo el ID de FLIT 2 y el radicado. Sin cédulas, nombres ni placas.')).toBeVisible();

    await page.getByRole('button', { name: /^Copiar para FLIT 2/ }).click();
    await expect(page.getByText('3 líneas copiadas')).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(TEXTO);
    await page.getByRole('button', { name: 'Cerrar aviso' }).click();
    await expect(page.getByText('3 líneas copiadas')).toHaveCount(0);

    const enviados = page.getByTestId('tabla-lotes-enviados');
    for (const h of ['Lote', 'Creado', 'Avance', 'Estado']) await expect(enviados.getByRole('columnheader', { name: h, exact: true })).toBeVisible();
    await expect(enviados.getByRole('columnheader', { name: 'Creado por', exact: true })).toHaveCount(0);
    await expect(enviados.getByText('Parcial · 2 pendientes')).toBeVisible();
    await expect(enviados.getByText('1 de 3')).toBeVisible();
    await expect(enviados.getByText('Aplicado', { exact: true })).toBeVisible();

    const pendientes = page.getByTestId('tabla-pendientes-lote');
    await expect(pendientes.getByRole('heading', { name: /Pendientes de LT-0007/ })).toBeVisible();
    for (const h of ['Trámite', 'Empresa gestora', 'Estado en FLIT 2']) await expect(pendientes.getByRole('columnheader', { name: h, exact: true })).toBeVisible();
    await expect(pendientes.getByRole('columnheader', { name: 'Vehículo', exact: true })).toHaveCount(0);
    await expect(pendientes.getByText('2026-0004130')).toBeVisible();
    await expect(pendientes.getByText('Preparado')).toBeVisible();

    await page.getByRole('link', { name: 'Volver a Gestión Trámites' }).first().click();
    await expect(page).toHaveURL(/\/flito\/tramites$/);
  });

  test('selector «Columnas» en las dos tablas: «Creado por» y «Vehículo» aparecen al marcarlas', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockLotes(page);
    await page.goto(`/flito/tramites/lotes/${LOTE_ID}`);
    const enviados = page.getByTestId('tabla-lotes-enviados');
    await expect(enviados.getByText('Parcial · 2 pendientes')).toBeVisible();
    await enviados.getByRole('button', { name: /^Columnas/ }).click();
    const panel = page.getByRole('dialog', { name: 'Columnas de la tabla' });
    await expect(panel.getByRole('checkbox', { name: /Lote/ })).toBeDisabled();
    await panel.getByRole('checkbox', { name: 'Creado por' }).check();
    await expect(enviados.getByRole('columnheader', { name: 'Creado por', exact: true })).toBeVisible();
    await expect(enviados.getByText('Laura Gestora').first()).toBeVisible();
    await page.keyboard.press('Escape');

    const pendientes = page.getByTestId('tabla-pendientes-lote');
    await pendientes.getByRole('button', { name: /^Columnas/ }).click();
    await page.getByRole('dialog', { name: 'Columnas de la tabla' }).getByRole('checkbox', { name: 'Vehículo' }).check();
    await expect(pendientes.getByRole('columnheader', { name: 'Vehículo', exact: true })).toBeVisible();
    await expect(pendientes.locator('[data-kit="placa"]').first()).toBeVisible();
  });

  test('cuatro estados de «Lotes enviados» y de «Pendientes»: cargando, error con reintento, vacío y lleno', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const m = await mockLotes(page, { listado: 'error', items: 'error' });
    await page.goto(`/flito/tramites/lotes/${LOTE_ID}`);
    await expect(page.getByText('No pudimos cargar los lotes.')).toBeVisible();
    await expect(page.getByText('No pudimos cargar los pendientes del lote.')).toBeVisible();
    await expect(page.getByText('detalle interno')).toHaveCount(0);

    m.setListado('vacio'); m.setItems('vacio');
    await page.getByTestId('tabla-lotes-enviados').getByRole('button', { name: 'Reintentar' }).click();
    await page.getByTestId('tabla-pendientes-lote').getByRole('button', { name: 'Reintentar' }).click();
    await expect(page.getByText(/Todavía no hay lotes\./)).toBeVisible();
    await expect(page.getByText(/No quedan pendientes/)).toBeVisible();

    // Cargando: la respuesta tarda y el bloque anuncia que carga.
    m.setListado('ok'); m.setItems('ok');
    await page.route(/\/api\/flito\/lotes\?/, async (r) => { await new Promise((res) => setTimeout(res, 800)); return r.fallback(); });
    await page.goto('/flito/tramites/lotes');
    await expect(page.getByRole('status', { name: 'Cargando lotes' })).toBeVisible();
    await expect(page.getByTestId('tabla-lotes-enviados').getByText('LT-0007')).toBeVisible();
    await expect(page.getByTestId('tabla-pendientes-lote')).toHaveCount(0);
  });

  test('«Anular lote»: confirmación en la pantalla (no `confirm()`), body vacío y el lote queda «Anulado»', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const m = await mockLotes(page);
    let dialogoNativo = false;
    page.on('dialog', (d) => { dialogoNativo = true; void d.dismiss(); });
    await page.goto(`/flito/tramites/lotes/${LOTE_ID}`);
    await page.getByRole('button', { name: 'Anular lote' }).click();
    const conf = page.getByTestId('confirmar-anular-lote');
    await expect(conf).toContainText('¿Anular LT-0007?');
    await expect(conf).toContainText('Los 2 trámites pendientes quedan libres para otro lote. Si ya pegaste el lote en FLIT 2, anularlo aquí no lo detiene allá.');
    await conf.getByRole('button', { name: 'Cancelar' }).click();
    await expect(conf).toHaveCount(0);

    await page.getByRole('button', { name: 'Anular lote' }).click();
    await page.getByRole('button', { name: 'Sí, anular LT-0007' }).click();
    await expect.poll(() => m.anulados.length).toBe(1);
    expect(m.anulados[0]).toEqual({});
    expect(dialogoNativo).toBe(false);
    await expect(page.getByRole('heading', { name: 'Lote LT-0007', level: 1 })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Anular lote' })).toHaveCount(0);
    await expect(page.getByText('Anulado', { exact: true }).first()).toBeVisible();
  });

  test('auditor en el detalle del lote: lo ve y puede copiarlo, pero sin «Anular lote»', async ({ page }) => {
    await loginAs(page, { ...AUDITOR_USER, allowedPages: ['flito_tramites'] });
    await mockLotes(page);
    await page.goto(`/flito/tramites/lotes/${LOTE_ID}`);
    await expect(page.getByRole('heading', { name: 'Lote LT-0007 listo para FLIT 2', level: 1 })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Anular lote' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Copiar para FLIT 2/ })).toBeVisible();
  });

  /** R7. Mutante M1: `puedeGenerarLote` con `tramites.lotes.ver` en vez de `tramites.lotes.generar` (FlitoTramites). */
  test('auditor en la bandeja (R7): ve «Lotes enviados», pero sin «Generar lote con el filtro» ni «Generar lote para FLIT 2»', async ({ page }) => {
    await loginAs(page, { ...AUDITOR_USER, allowedPages: ['flito_tramites'] });
    await mockBandeja(page);
    await mockLotes(page);
    await page.goto('/flito/tramites');
    await expect(page.getByText('FLIT-5001')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('link', { name: 'Lotes enviados' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Generar lote con el filtro' })).toHaveCount(0);
    // FILAS trae dos elegibles para lote; el auditor es de solo lectura y no tiene casillas que marcar.
    await expect(page.getByLabel('Seleccionar ABC121')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Generar lote para FLIT 2/ })).toHaveCount(0);
    // Con la vista rápida «Listos para entregar» puesta tampoco aparece la acción por filtro.
    await page.getByRole('button', { name: 'Listos para entregar' }).click();
    await expect(page.getByRole('button', { name: 'Listos para entregar' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Generar lote con el filtro' })).toHaveCount(0);
  });
});

// Guarda `tramites.lotes.ver` (Épica #14782): con la página Gestión Trámites pero sin la función, las rutas de
// lotes muestran «sin acceso» (`FuncionGate` → `NoAccess`) y la bandeja no enlaza «Lotes enviados».
test.describe('Épica #14782 — guarda «tramites.lotes.ver»', () => {
  for (const ruta of ['/flito/tramites/lotes', `/flito/tramites/lotes/${LOTE_ID}`]) {
    test(`sin la función, ${ruta.replace(LOTE_ID, ':loteId')} muestra «sin acceso» y no pinta el lote`, async ({ page }) => {
      await loginAs(page, OPERACIONES_SIN_LOTES_USER);
      await mockLotes(page);
      await page.goto(ruta);
      await expect(page.getByRole('heading', { name: /^No tienes acceso a /, level: 1 })).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText('Tu usuario no tiene el permiso para ver esta sección.')).toBeVisible();
      await expect(page.getByTestId('tabla-lotes-enviados')).toHaveCount(0);
      await expect(page.getByText('LT-0007')).toHaveCount(0);
    });
  }

  test('sin la función, la bandeja no enlaza «Lotes enviados»', async ({ page }) => {
    await loginAs(page, OPERACIONES_SIN_LOTES_USER);
    await mockBandeja(page);
    await mockLotes(page);
    await page.goto('/flito/tramites');
    await expect(page.getByText('FLIT-5001')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('link', { name: 'Lotes enviados' })).toHaveCount(0);
  });
});
