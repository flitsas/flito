import type { Page, Route } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { loginAs, funcionesDe, OPERACIONES_USER, AUDITOR_USER, OPERACIONES_SIN_LOTES_USER } from '../helpers/auth';
import { abrirFiltros, controlMulti, panelFiltros } from '../helpers/filtrosTramites';

// FLITO — Lote «entregado» para FLIT 2 (Épica #14782, ADR-0057). FLITO arma el lote y muestra el texto copiable;
// FLIT 2 lo aplica. PR3: el lote se genera en el módulo «Entregas a FLIT 2» (`/flito/tramites/lotes`, entrada propia en
// el menú) y Gestión Trámites ya no genera nada. Aquí: el módulo (menú, 4 estados de «Listos para entregar», modo
// filtro y modo ids con su payload, concordancia del modal, sin `generar`, con enlace), navegar al lote, copiar, KPIs y
// aviso de mezcla, las dos tablas del lote con «Columnas» y sus 4 estados, «Anular lote», y en la bandeja el chip
// «Listo para entregar» que enlaza al módulo y el filtro «Lote». El backend está mockeado.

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
  creadoEn: new Date(ahora - 60_000).toISOString(), venceEn: new Date(ahora + 7 * DIA).toISOString(), cerradoEn: null as string | null, anuladoPor: null as string | null,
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

interface OpcionesLotes { listado?: 'ok' | 'vacio' | 'error'; items?: 'ok' | 'vacio' | 'error'; lote?: typeof LOTE }

/** Lote ya cerrado con el mismo id que `LOTE`: el API manda `texto: ''` en los cerrados. */
const loteCerrado = (estado: 'anulado' | 'aplicado' | 'expirado'): typeof LOTE => ({
  ...LOTE, estado, abierto: false, texto: '', cerradoEn: new Date(ahora - DIA).toISOString(),
  anuladoPor: estado === 'anulado' ? 'Operaciones E2E' : null,
  ...(estado === 'aplicado' ? { nAplicados: 3, nPendientes: 0 } : {}),
});

/** Mocks de la página de lotes. Devuelve los cuerpos de «anular» y un conmutador para el listado. */
async function mockLotes(page: Page, op: OpcionesLotes = {}) {
  let listado = op.listado ?? 'ok';
  let items = op.items ?? 'ok';
  const anulados: unknown[] = [];
  let lote: typeof LOTE = op.lote ?? LOTE;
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
    lote = { ...loteCerrado('anulado'), cerradoEn: new Date().toISOString() };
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

// ── Módulo «Entregas a FLIT 2» (PR3) ───────────────────────────────────────────────────────────────
/**
 * Listos: FLIT 2, Asignado, con lo que FLITO gestiona solicitado o pagado (Bug #15143). El 2.º con SOAT e impuesto
 * SOLICITADOS (aún sin pagar); el 3.º con SOAT autogestionado e impuesto sin registro («No aplica»).
 */
const LISTOS = [
  fila(1, {}),
  fila(2, {
    companiaNombre: 'Autos Sabana',
    soat: { id: 's2', estado: 'solicitado', proveedorSoatNombre: 'Seguros Alfa', valorPagado: null }, soatResuelto: false,
    impuesto: { id: 'i2', estado: 'solicitado', tieneFacturaVenta: true, valorPagado: null }, impuestosResueltos: false,
  }),
  fila(3, { soat: null, soatAutogestionado: true, impuesto: null, concesion: 'Concesión Norte' }),
];
type Previa = { n: number; k: number; nCompanias: number; descartes: Record<string, number> };
const CAT_LISTOS = [
  ['tramite', 'Trámite', true], ['vehiculo', 'Vehículo'], ['empresa_gestora', 'Empresa gestora'], ['en_asignado', 'En Asignado'],
  ['resuelto', 'Resuelto en FLITO'], ['concesion', 'Concesión'], ['transito', 'Tránsito'], ['asignado_desde', 'Asignado desde'],
] as const;
const VISTA_LISTOS = ['tramite', 'vehiculo', 'empresa_gestora', 'en_asignado', 'resuelto'];
interface OpcionesListos { estado?: 'ok' | 'vacio' | 'error'; previa?: Previa; retraso?: number; columnas?: string[]; total?: number }

/** `GET /flito/tramites` del módulo (con `listosLote=1`), facetas, compañías, previsualizar y generar. */
async function mockListos(page: Page, op: OpcionesListos = {}) {
  const urls: string[] = [];
  const previas: unknown[] = [];
  const generados: unknown[] = [];
  let estado = op.estado ?? 'ok';
  let previa: Previa = op.previa ?? { n: 3, k: 3, nCompanias: 1, descartes: {} };
  await page.route(/\/api\/flito\/vistas-columnas\/flito-entregas-listos/, (r) =>
    json(r, respuestaVistas('flito-entregas-listos', CAT_LISTOS, op.columnas ?? VISTA_LISTOS)));
  await page.route(/\/api\/flito\/tramites\/facetas/, (r) =>
    json(r, { estados: ['Asignado'], ciudades: ['Pereira'], transitos: ['STT Pereira'], concesiones: [{ id: 1, nombre: 'Concesión Norte' }] }));
  await page.route(/\/api\/flito\/parametrizacion\/companias/, (r) =>
    json(r, [{ nit: '900222', nombre: 'Concesionario Sur' }, { nit: '900333', nombre: 'Autos Sabana' }]));
  await page.route(/\/api\/flito\/tramites\?/, async (r) => {
    const url = r.request().url();
    urls.push(url);
    if (op.retraso) await new Promise((res) => setTimeout(res, op.retraso));
    if (estado === 'error') return json(r, { error: 'detalle interno' }, 500);
    const items = estado === 'vacio' || url.includes('asignadoDiasMin=16') ? [] : LISTOS;
    const total = items.length && op.total ? op.total : items.length;
    return json(r, { items, total, page: Number(new URL(url).searchParams.get('page') ?? 1), pageSize: 50, marca: 'm1' });
  });
  await page.route(/\/api\/flito\/lotes\/previsualizar$/, (r) => { previas.push(r.request().postDataJSON()); return json(r, previa); });
  await page.route(/\/api\/flito\/lotes$/, (r) => {
    if (r.request().method() !== 'POST') return r.fallback();
    generados.push(r.request().postDataJSON());
    return json(r, LOTE, 201);
  });
  return {
    urls, previas, generados,
    setEstado: (v: OpcionesListos['estado']) => { estado = v ?? 'ok'; },
    setPrevia: (v: Previa) => { previa = v; },
  };
}

test.describe('Épica #14782 (PR3) — módulo «Entregas a FLIT 2»', () => {
  test('menú: «Entregas a FLIT 2» bajo Gestión Trámites y solo esa entrada activa en el módulo', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockListos(page);
    await mockLotes(page);
    await page.goto('/flito/tramites/lotes');
    await expect(page.getByRole('heading', { name: 'Entregas a FLIT 2', level: 1 })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Arma el lote con los trámites listos, pégalo en FLIT 2 y sigue cuánto ha aplicado.')).toBeVisible();
    await page.getByRole('button', { name: 'Operaciones', exact: true }).click();
    const entrada = page.getByRole('link', { name: 'Entregas a FLIT 2', exact: true });
    await expect(entrada).toHaveAttribute('href', '/flito/tramites/lotes');
    await expect(entrada).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('a[href="/flito/tramites"]').first()).not.toHaveAttribute('aria-current', /.*/);
    await expect(page.locator('a[aria-current="page"]')).toHaveCount(1);
  });

  test('cuatro estados de «Listos para entregar»: cargando, error con reintento, lleno y vacío (con y sin filtro)', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const m = await mockListos(page, { estado: 'error', retraso: 600 });
    await mockLotes(page);
    await page.goto('/flito/tramites/lotes');
    const listos = page.getByTestId('seccion-listos');
    // Cargando: esqueleto anunciado y la primaria deshabilitada, sin número.
    await expect(page.getByRole('status', { name: 'Cargando los trámites listos' })).toBeVisible({ timeout: 15_000 });
    await expect(listos.getByRole('button', { name: 'Generar lote', exact: true })).toBeDisabled();
    // Error: aviso con reintento, nunca el error crudo; sin primaria.
    await expect(listos.getByText('No pudimos cargar los trámites listos.')).toBeVisible();
    await expect(listos.getByText('Revisa tu conexión y vuelve a intentarlo.')).toBeVisible();
    await expect(page.getByText('detalle interno')).toHaveCount(0);
    await expect(listos.getByRole('button', { name: /^Generar lote/ })).toHaveCount(0);
    // Lleno.
    m.setEstado('ok');
    await listos.getByRole('button', { name: 'Reintentar' }).click();
    await expect(listos.getByRole('heading', { name: 'Listos para entregar (3)' })).toBeVisible();
    await expect(listos.getByText('FLIT-5003')).toBeVisible();
    await expect(listos.getByTestId('pie-listos')).toContainText('3 trámites');
    // «Resuelto en FLITO» solo pinta conceptos cumplidos: Solicitado, Pagado, Autogestión, No aplica (nunca «pendiente»).
    await expect(listos.getByText('SOAT: Pagado').first()).toBeVisible();
    await expect(listos.getByText('SOAT: Solicitado')).toBeVisible();
    await expect(listos.getByText('Impuestos: Solicitado')).toBeVisible();
    await expect(listos.getByText('SOAT: Autogestión')).toBeVisible();
    await expect(listos.getByText('Impuestos: No aplica')).toBeVisible();
    await expect(listos.getByText(/pendiente/i)).toHaveCount(0);
    // La query del módulo: listos, lo más antiguo primero, 50 por página.
    const q = new URL(m.urls.at(-1)!).searchParams;
    expect([q.get('listosLote'), q.get('orden'), q.get('pageSize')]).toEqual(['1', 'antiguos', '50']);
    // Vacío con filtro.
    await listos.getByRole('button', { name: /^Filtrar por antigüedad en Asignado/ }).click();
    await page.getByRole('radio', { name: 'Más de 15 días', exact: true }).click();
    await expect(listos.getByText('Ningún trámite listo coincide con el filtro. Quita algún filtro o usa «Limpiar».')).toBeVisible();
    await expect(listos.getByRole('button', { name: /^Generar lote/ })).toHaveCount(0);
    await listos.getByRole('button', { name: 'Limpiar', exact: true }).click();
    await expect(listos.getByText('FLIT-5001')).toBeVisible();
    // Vacío sin filtros: el siguiente paso es Gestión Trámites.
    m.setEstado('vacio');
    await page.reload();
    await expect(listos.getByText(/^No hay trámites listos para entregar\./)).toBeVisible({ timeout: 15_000 });
    await expect(listos.getByRole('link', { name: 'Ir a Gestión Trámites' })).toHaveAttribute('href', '/flito/tramites');
    await expect(listos.getByRole('button', { name: /^Generar lote/ })).toHaveCount(0);
    // «Lotes enviados» sigue debajo con lo suyo.
    await expect(page.getByTestId('tabla-lotes-enviados').getByText('LT-0007')).toBeVisible();
  });

  test('modo filtro: «Generar lote con los N listos» manda los filtros en el body y la frase concuerda (k = n, k < n)', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const m = await mockListos(page);
    await mockLotes(page);
    await page.goto('/flito/tramites/lotes');
    const listos = page.getByTestId('seccion-listos');
    await expect(listos.getByText('FLIT-5001')).toBeVisible({ timeout: 15_000 });
    await listos.getByRole('button', { name: /^Filtrar por antigüedad en Asignado/ }).click();
    await page.getByRole('radio', { name: 'De 3 a 7 días', exact: true }).click();
    await expect.poll(() => m.urls.at(-1) ?? '').toContain('asignadoDiasMin=3');

    await listos.getByRole('button', { name: 'Generar lote con los 3 listos', exact: true }).click();
    const dialogo = page.getByRole('dialog', { name: 'Generar lote para FLIT 2' });
    await expect(dialogo.getByTestId('lote-k-de-n')).toHaveText('Los 3 trámites listos entran al lote (1 compañía).');
    for (const c of m.previas) {
      expect(c).toEqual({ seleccion: { tipo: 'filtro', filtros: { orden: 'antiguos', asignadoDiasMin: '3', asignadoDiasMax: '7', listosLote: '1' } } });
    }
    expect(page.url()).not.toContain('asignadoDias');
    await dialogo.getByRole('button', { name: 'Cancelar' }).click();

    m.setPrevia({ n: 3, k: 2, nCompanias: 2, descartes: { en_lote_abierto: 1 } });
    await listos.getByRole('button', { name: 'Generar lote con los 3 listos', exact: true }).click();
    await expect(dialogo.getByTestId('lote-k-de-n')).toHaveText('2 de los 3 trámites listos entran al lote (2 compañías).');
  });

  test('modo ids: marcar → «con los k marcados», barra fija con «Quitar selección», payload ids y navega al lote', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const m = await mockListos(page, { previa: { n: 2, k: 1, nCompanias: 1, descartes: { soat_pendiente: 1 } } });
    await mockLotes(page);
    await page.goto('/flito/tramites/lotes');
    const listos = page.getByTestId('seccion-listos');
    await expect(listos.getByText('FLIT-5001')).toBeVisible({ timeout: 15_000 });

    await listos.getByLabel('Marcar el trámite FLIT-5001').check();
    await expect(listos.getByRole('button', { name: 'Generar lote con el marcado', exact: true })).toBeVisible();
    await listos.getByLabel('Marcar el trámite FLIT-5002').check();
    await expect(listos.locator('.barra-tabla[data-modo="seleccion"]')).toBeVisible();
    await expect(listos.getByText('2 marcados', { exact: true })).toBeVisible();
    // Una sola primaria: nunca «con los N listos» a la vez que «con los k marcados».
    await expect(page.getByRole('button', { name: /^Generar lote/ })).toHaveCount(1);
    await listos.getByRole('button', { name: 'Quitar selección' }).click();
    await expect(listos.getByRole('button', { name: 'Generar lote con los 3 listos', exact: true })).toBeVisible();
    await expect(listos.getByLabel('Marcar el trámite FLIT-5001')).not.toBeChecked();

    await listos.getByLabel('Marcar todos los de esta página').check();
    await listos.getByLabel('Marcar el trámite FLIT-5003').uncheck();
    await listos.getByRole('button', { name: 'Generar lote con los 2 marcados', exact: true }).click();
    const dialogo = page.getByRole('dialog', { name: 'Generar lote para FLIT 2' });
    await expect(dialogo.getByTestId('lote-k-de-n')).toHaveText('1 de los 2 trámites marcados entra al lote (1 compañía).');
    for (const c of m.previas) expect(c).toEqual({ seleccion: { tipo: 'ids', tramiteIds: LISTOS.slice(0, 2).map((f) => f.tramiteId) } });

    await dialogo.getByRole('button', { name: 'Generar lote (1)' }).click();
    await expect(page).toHaveURL(new RegExp(`/flito/tramites/lotes/${LOTE_ID}$`));
    await expect(page.getByRole('heading', { name: 'Lote LT-0007 listo para FLIT 2', level: 1 })).toBeVisible();
    expect(m.generados).toEqual([{ seleccion: { tipo: 'ids', tramiteIds: LISTOS.slice(0, 2).map((f) => f.tramiteId) } }]);
    // Sin toast: la cabecera del lote es la confirmación.
    await expect(page.getByRole('button', { name: 'Cerrar aviso' })).toHaveCount(0);
  });

  test('concordancia del modal: n = 1 («El trámite marcado entra…») y k = 0 (solo el aviso)', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const m = await mockListos(page, { previa: { n: 1, k: 1, nCompanias: 1, descartes: {} } });
    await mockLotes(page);
    await page.goto('/flito/tramites/lotes');
    const listos = page.getByTestId('seccion-listos');
    await expect(listos.getByText('FLIT-5001')).toBeVisible({ timeout: 15_000 });
    await listos.getByLabel('Marcar el trámite FLIT-5001').check();
    await listos.getByRole('button', { name: 'Generar lote con el marcado', exact: true }).click();
    const dialogo = page.getByRole('dialog', { name: 'Generar lote para FLIT 2' });
    await expect(dialogo.getByTestId('lote-k-de-n')).toHaveText('El trámite marcado entra al lote (1 compañía).');
    await dialogo.getByRole('button', { name: 'Cancelar' }).click();

    m.setPrevia({ n: 1, k: 0, nCompanias: 0, descartes: { en_lote_abierto: 1 } });
    await listos.getByRole('button', { name: 'Generar lote con el marcado', exact: true }).click();
    await expect(dialogo.getByText('Ningún trámite entra al lote.')).toBeVisible();
    await expect(dialogo.getByTestId('lote-k-de-n')).toHaveCount(0);
    await expect(dialogo.getByRole('button', { name: 'Generar lote', exact: true })).toBeDisabled();
  });

  test('«Columnas» en Listos: columnas por defecto del catálogo; una vista sin `vehiculo` oculta Vehículo', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockListos(page, { columnas: ['tramite', 'empresa_gestora', 'en_asignado', 'resuelto'] });
    await mockLotes(page);
    await page.goto('/flito/tramites/lotes');
    const listos = page.getByTestId('seccion-listos');
    await expect(listos.getByText('FLIT-5001')).toBeVisible({ timeout: 15_000 });
    await expect(listos.getByRole('button', { name: /^Columnas/ })).toBeVisible();
    for (const h of ['Trámite', 'Empresa gestora', 'En Asignado', 'Resuelto en FLITO']) {
      await expect(listos.getByRole('columnheader', { name: h, exact: true })).toBeVisible();
    }
    await expect(listos.getByRole('columnheader', { name: 'Vehículo', exact: true })).toHaveCount(0);
    await expect(listos.locator('[data-kit="placa"]')).toHaveCount(0);
    // Una opcional se activa desde el panel.
    await listos.getByRole('button', { name: /^Columnas/ }).click();
    await page.getByRole('dialog', { name: 'Columnas de la tabla' }).getByRole('checkbox', { name: 'Tránsito' }).check();
    await expect(listos.getByRole('columnheader', { name: 'Tránsito', exact: true })).toBeVisible();
  });

  /** Comprueba que la selección quedó vacía: rótulo de modo filtro, ninguna casilla marcada y sin barra fija. */
  async function seleccionLimpia(page: Page, n: number) {
    const listos = page.getByTestId('seccion-listos');
    await expect(listos.getByRole('button', { name: `Generar lote con los ${n} listos`, exact: true })).toBeVisible();
    await expect(listos.getByRole('checkbox', { checked: true })).toHaveCount(0);
    await expect(listos.locator('[data-modo="seleccion"]')).toHaveCount(0);
  }

  test('cambiar un filtro limpia la selección (C2d)', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockListos(page);
    await mockLotes(page);
    await page.goto('/flito/tramites/lotes');
    const listos = page.getByTestId('seccion-listos');
    await expect(listos.getByText('FLIT-5001')).toBeVisible({ timeout: 15_000 });
    await listos.getByLabel('Marcar el trámite FLIT-5001').check();
    await listos.getByLabel('Marcar el trámite FLIT-5002').check();
    await expect(listos.getByRole('button', { name: 'Generar lote con los 2 marcados', exact: true })).toBeVisible();
    await expect(listos.locator('[data-modo="seleccion"]')).toBeVisible();

    await listos.getByRole('button', { name: /^Filtrar por antigüedad en Asignado/ }).click();
    await page.getByRole('radio', { name: 'De 3 a 7 días', exact: true }).click();
    await expect(listos.getByText('FLIT-5001')).toBeVisible();
    await seleccionLimpia(page, 3);
  });

  test('cambiar de página limpia la selección (C2d)', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const m = await mockListos(page, { total: 120 });
    await mockLotes(page);
    await page.goto('/flito/tramites/lotes');
    const listos = page.getByTestId('seccion-listos');
    await expect(listos.getByText('FLIT-5001')).toBeVisible({ timeout: 15_000 });
    await expect(listos.getByTestId('pie-listos')).toContainText('Página 1 de 3');
    await listos.getByLabel('Marcar todos los de esta página').check();
    await expect(listos.getByRole('button', { name: 'Generar lote con los 3 marcados', exact: true })).toBeVisible();

    await listos.getByRole('button', { name: 'Siguiente ›' }).click();
    await expect(listos.getByTestId('pie-listos')).toContainText('Página 2 de 3');
    await expect.poll(() => new URL(m.urls.at(-1)!).searchParams.get('page')).toBe('2');
    await expect(listos.getByText('FLIT-5001')).toBeVisible();
    await seleccionLimpia(page, 120);
  });

  test('Empresa gestora, Concesión y Tránsito viajan en la query y en `seleccion.filtros` del modo filtro (C2c)', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const m = await mockListos(page);
    await mockLotes(page);
    await page.goto('/flito/tramites/lotes');
    const listos = page.getByTestId('seccion-listos');
    await expect(listos.getByText('FLIT-5001')).toBeVisible({ timeout: 15_000 });
    for (const [rotulo, opcion] of [['Empresa gestora', 'Autos Sabana'], ['Concesión', 'Concesión Norte'], ['Tránsito', 'STT Pereira']]) {
      await listos.getByRole('button', { name: new RegExp(`^${rotulo} `) }).click();
      await page.getByRole('checkbox', { name: opcion, exact: true }).click();
      await page.keyboard.press('Escape');
    }
    await expect.poll(() => {
      const q = new URL(m.urls.at(-1)!).searchParams;
      return [q.get('empresas'), q.get('concesiones'), q.get('transitos'), q.get('listosLote')];
    }).toEqual(['900333', '1', 'STT Pereira', '1']);

    await listos.getByRole('button', { name: 'Generar lote con los 3 listos', exact: true }).click();
    const dialogo = page.getByRole('dialog', { name: 'Generar lote para FLIT 2' });
    await expect(dialogo.getByTestId('lote-k-de-n')).toBeVisible();
    const esperado = { seleccion: { tipo: 'filtro', filtros: {
      empresas: '900333', concesiones: '1', transitos: 'STT Pereira', orden: 'antiguos', listosLote: '1',
    } } };
    expect(m.previas.length).toBeGreaterThan(0);
    for (const c of m.previas) expect(c).toEqual(esperado);
    await dialogo.getByRole('button', { name: 'Generar lote (3)' }).click();
    await expect(page).toHaveURL(new RegExp(`/flito/tramites/lotes/${LOTE_ID}$`));
    expect(m.generados).toEqual([esperado]);
    // Los filtros nunca van en la URL de la página.
    expect(page.url()).not.toMatch(/empresas|concesiones|transitos/);
  });

  test('usuario con enlace: falla cerrado con el aviso, sin listos ni lotes', async ({ page }) => {
    // Rol con enlace que hereda las funciones de Operaciones (incluidas `tramites.lotes.*`).
    await loginAs(page, { ...OPERACIONES_USER, id: 71, username: 'e2e_enlace', role: 'cliente', funciones: funcionesDe(OPERACIONES_USER) });
    const m = await mockListos(page);
    await mockLotes(page);
    const aLotes: string[] = [];
    page.on('request', (r) => { if (/\/api\/flito\/lotes(\/previsualizar)?(\?|$)/.test(r.url())) aLotes.push(r.url()); });
    await page.goto('/flito/tramites/lotes');
    await expect(page.getByText('Esta sección es de Operaciones: no está disponible para tu cuenta.')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('seccion-listos')).toHaveCount(0);
    await expect(page.getByTestId('tabla-lotes-enviados')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Generar lote/ })).toHaveCount(0);
    expect(m.urls).toEqual([]);
    // Ni el listado de lotes ni la previsualización: no se pide nada de lotes.
    expect(aLotes).toEqual([]);
  });
});

test.describe('Épica #14782 — lote «entregado» para FLIT 2', () => {
  test('Gestión Trámites ya no genera lotes: sin botones ni vista de lote; el chip «Listo para entregar» lleva al módulo', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockListos(page); // antes que la bandeja: su `GET /flito/tramites` (filas 1-4) es el que manda aquí
    await mockBandeja(page);
    await mockLotes(page);
    await page.goto('/flito/tramites');
    // En frío (primer test del archivo) la bandeja tarda más que el timeout por defecto en pintar la primera fila.
    await expect(page.getByText('FLIT-5001')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Solicita SOAT e impuestos de los trámites Asignados, Entregados o Aprobados; los que quedan listos se entregan en Entregas a FLIT 2.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Lotes enviados' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Generar lote con el filtro' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Listos para entregar' })).toHaveCount(0);
    // El chip del lote abierto sigue enlazando al lote.
    await expect(page.getByRole('link', { name: 'En LT-0007' })).toHaveAttribute('href', `/flito/tramites/lotes/${LOTE_ID}`);

    for (const n of [1, 2, 3]) await page.getByLabel(`Seleccionar ABC12${n}`).check();
    await expect(page.getByTestId('barra-tabla')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Generar lote/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Entregar/ })).toHaveCount(0);
    await expect(page.getByText(/No entra al lote/)).toHaveCount(0);
    await expect(page.getByText(/entran? al lote/)).toHaveCount(0);

    const chip = page.getByRole('link', { name: 'Listo para entregar' }).first();
    await expect(chip).toHaveAttribute('title', 'Ver los listos en Entregas a FLIT 2');
    await expect(chip).toHaveAttribute('href', '/flito/tramites/lotes');
    await chip.click();
    await expect(page).toHaveURL(/\/flito\/tramites\/lotes$/);
    await expect(page.getByRole('heading', { name: 'Entregas a FLIT 2', level: 1 })).toBeVisible();
  });

  test('filtro «Lote» y «Antigüedad en Asignado» de la bandeja llegan a la query del listado', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const b = await mockBandeja(page);
    await mockLotes(page);
    await page.goto('/flito/tramites');
    await expect(page.getByText('FLIT-5001')).toBeVisible({ timeout: 15_000 }); // arranque en frío del dev server
    expect(b.urls.at(-1) ?? '').not.toContain('listosLote');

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

    // PR3: la miga y «Volver» llevan al módulo, no a Gestión Trámites.
    await expect(page.getByRole('link', { name: 'Entregas a FLIT 2' }).first()).toHaveAttribute('href', '/flito/tramites/lotes');
    await mockListos(page);
    await page.getByRole('link', { name: 'Volver a Entregas a FLIT 2' }).first().click();
    await expect(page).toHaveURL(/\/flito\/tramites\/lotes$/);
    await expect(page.getByRole('heading', { name: 'Entregas a FLIT 2', level: 1 })).toBeVisible();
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
    await expect(page.getByText('Todavía no hay lotes. Genera el primero con los trámites listos de arriba.', { exact: true })).toBeVisible();
    await expect(page.getByText(/No quedan pendientes/)).toBeVisible();

    // Cargando: la respuesta tarda y el bloque anuncia que carga.
    m.setListado('ok'); m.setItems('ok');
    await mockListos(page);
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
    // Al cerrarse, el texto copiable desaparece y queda el aviso de anulado (no un toast).
    await expect(page.getByText('Este lote está anulado: no se pega en FLIT 2. Sus trámites pendientes quedaron libres para otro lote.')).toBeVisible();
    await expect(page.getByTestId('texto-lote')).toHaveCount(0);
  });

  test('confirmación de anular con 1 pendiente: «El trámite pendiente queda libre» (concordancia en singular)', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockLotes(page, { lote: { ...LOTE, nAplicados: 2, nPendientes: 1 } });
    await page.goto(`/flito/tramites/lotes/${LOTE_ID}`);
    await page.getByRole('button', { name: 'Anular lote' }).click();
    const conf = page.getByTestId('confirmar-anular-lote');
    await expect(conf).toContainText('El trámite pendiente queda libre para otro lote. Si ya pegaste el lote en FLIT 2, anularlo aquí no lo detiene allá.');
    await expect(conf).not.toContainText('Los 1 trámites');
  });

  test('lote abierto: el texto para pegar y «Copiar para FLIT 2» están, sin aviso de lote cerrado', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockLotes(page);
    await page.goto(`/flito/tramites/lotes/${LOTE_ID}`);
    await expect(page.getByLabel('Texto para pegar en FLIT 2')).toBeVisible();
    await expect(page.getByTestId('texto-lote')).toHaveValue(TEXTO);
    await expect(page.getByRole('button', { name: /^Copiar para FLIT 2/ })).toBeVisible();
    await expect(page.getByText(/no se pega en FLIT 2|no hay nada que pegar/)).toHaveCount(0);
  });

  const CERRADOS = [
    ['anulado', 'Este lote está anulado: no se pega en FLIT 2. Sus trámites pendientes quedaron libres para otro lote.'],
    ['expirado', 'Este lote venció: no se pega en FLIT 2. Sus trámites pendientes quedaron libres para otro lote.'],
    ['aplicado', 'FLIT 2 ya aplicó este lote: no hay nada que pegar.'],
  ] as const;
  for (const [estado, aviso] of CERRADOS) {
    test(`lote ${estado}: sin texto para pegar ni «Copiar para FLIT 2», con el aviso del estado`, async ({ page }) => {
      await loginAs(page, OPERACIONES_USER);
      await mockLotes(page, { lote: loteCerrado(estado) });
      await page.goto(`/flito/tramites/lotes/${LOTE_ID}`);
      await expect(page.getByRole('heading', { name: 'Lote LT-0007', level: 1 })).toBeVisible();
      await expect(page.getByText(aviso)).toBeVisible();
      await expect(page.getByTestId('texto-lote')).toHaveCount(0);
      await expect(page.getByLabel('Texto para pegar en FLIT 2')).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^Copiar para FLIT 2/ })).toHaveCount(0);
      await expect(page.getByText(/FLIT 2 aplica el lote: los trámites que no pueda pasar/)).toHaveCount(0);
      // La instrucción de pegado de la cabecera tampoco: contradiría el aviso.
      await expect(page.getByText(/^Cópialo y pégalo en FLIT 2/)).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Anular lote' })).toHaveCount(0);
      // Lo demás del detalle sigue: los KPIs del lote.
      await expect(page.getByRole('region', { name: 'Resumen del lote' })).toContainText('Trámites');
    });
  }

  test('auditor en el detalle del lote: lo ve y puede copiarlo, pero sin «Anular lote»', async ({ page }) => {
    await loginAs(page, { ...AUDITOR_USER, allowedPages: ['flito_tramites'] });
    await mockLotes(page);
    await page.goto(`/flito/tramites/lotes/${LOTE_ID}`);
    await expect(page.getByRole('heading', { name: 'Lote LT-0007 listo para FLIT 2', level: 1 })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Anular lote' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Copiar para FLIT 2/ })).toBeVisible();
  });

  /** R7. Mutante M1: `puedeGenerar` con `tramites.lotes.ver` en vez de `tramites.lotes.generar` (FlitoLotesEntrega). */
  test('auditor en el módulo (R7): ve los listos, pero sin «Generar lote» ni casillas', async ({ page }) => {
    await loginAs(page, { ...AUDITOR_USER, allowedPages: ['flito_tramites'] });
    await mockListos(page);
    await mockLotes(page);
    await page.goto('/flito/tramites/lotes');
    const listos = page.getByTestId('seccion-listos');
    await expect(listos.getByText('FLIT-5001')).toBeVisible({ timeout: 15_000 });
    await expect(listos.getByRole('heading', { name: 'Listos para entregar (3)' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Generar lote/ })).toHaveCount(0);
    await expect(listos.getByRole('checkbox')).toHaveCount(0);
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

  test('sin la función, el chip «Listo para entregar» no enlaza y el menú no trae «Entregas a FLIT 2»', async ({ page }) => {
    await loginAs(page, OPERACIONES_SIN_LOTES_USER);
    await mockBandeja(page);
    await mockLotes(page);
    await page.goto('/flito/tramites');
    await expect(page.getByText('FLIT-5001')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Listo para entregar').first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Listo para entregar' })).toHaveCount(0);
    await expect(page.locator('a[href="/flito/tramites/lotes"]')).toHaveCount(0);
  });
});
