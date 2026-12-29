import { test, expect, type Page } from '../helpers/fixtures';
import { loginAs, AUDITOR_USER, OPERACIONES_USER } from '../helpers/auth';

// FLITO — Gestión Trámites: «Exportar trámites a Excel» (Bug #15272). API mockeada.

const ITEM = {
  tramiteId: 'eeeeeeee-0000-0000-0000-000000000001', idFlit: '2026-001001', asignado: true, tipoTramite: 'Traspaso',
  ciudad: 'Pereira', fechaCreacion: null, fechaAprobacion: null, derechoTramiteValor: null, empresaExiste: true,
  empresaNit: '900111', secretariaEmparejada: true, transitoNombre: 'STT Pereira', facturaVentaFlitId: null,
  companiaNombre: 'Concesionario Norte', organismoNombre: 'STT Pereira', fuente: 'flit', compradorPrincipal: null,
  compradores: [], soatAutogestionado: false, impuestosAutogestionado: false, excepcionesAutogestion: [],
  listoParaEntregar: false, nombreGestor: null, correoGestor: null, logistica: null, estado: 'Asignado',
  vigenciaTramite: 'vigente', soat: null, impuesto: null,
  vehiculo: { vin: '9FBHSR5A8KM100001', placa: 'KLM482', marca: 'Mazda', linea: '3', tipoVehiculo: 'Automóvil', tipoServicio: 'Particular' },
};
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const NOMBRE = 'tramites_20261229-1015.xlsx';

async function montar(page: Page, user: typeof OPERACIONES_USER | typeof AUDITOR_USER = OPERACIONES_USER) {
  await page.route(/\/api\/flito\/tramites\/facetas/, (r) => r.fulfill({ status: 200, contentType: 'application/json',
    body: JSON.stringify({ estados: ['Asignado'], tramites: ['Traspaso'], ciudades: ['Pereira'], transitos: ['STT Pereira'], concesiones: [] }) }));
  await page.route(/\/api\/flito\/tramites\?/, (r) => r.fulfill({ status: 200, contentType: 'application/json',
    body: JSON.stringify({ items: [ITEM], total: 120, page: 1, pageSize: 50, marca: 'm1' }) }));
  await loginAs(page, user);
  await page.goto('/flito/tramites');
  await expect(page.getByText('2026-001001')).toBeVisible();
}

/** Responde el export y deja anotado lo que se pidió. */
async function mockExport(page: Page, status = 200, error?: Record<string, string>) {
  const cuerpos: unknown[] = [];
  const urls: string[] = [];
  await page.route(/\/api\/flito\/tramites\/exportar/, async (r) => {
    cuerpos.push(r.request().postDataJSON());
    urls.push(r.request().url());
    await r.fulfill(status === 200
      ? { status, contentType: XLSX, headers: { 'content-disposition': `attachment; filename="${NOMBRE}"` }, body: 'xlsx' }
      : { status, contentType: 'application/json', body: JSON.stringify(error ?? {}) });
  });
  return { cuerpos, urls };
}

const boton = (page: Page) => page.getByRole('button', { name: 'Exportar trámites a Excel' });

test.describe('Bug #15272 — exportar trámites a Excel', () => {
  test('sin filtros manda un cuerpo vacío y guarda el archivo con el nombre del servidor', async ({ page }) => {
    const { cuerpos } = await mockExport(page);
    await montar(page);
    await expect(boton(page)).toHaveAccessibleDescription(/No incluye soportes ni costos/);
    const [descarga] = await Promise.all([page.waitForEvent('download'), boton(page).click()]);
    expect(descarga.suggestedFilename()).toBe(NOMBRE);
    expect(cuerpos).toEqual([{ filtros: {} }]);
    await expect(page.getByText(`Archivo descargado: ${NOMBRE}.`).last()).toBeVisible();
  });

  test('manda búsqueda y orden en el cuerpo, sin paginación ni nada en la URL', async ({ page }) => {
    const { cuerpos, urls } = await mockExport(page);
    await montar(page);
    await page.getByRole('searchbox', { name: 'Buscar placa, VIN, id o propietario…' }).fill('KLM482');
    await page.getByLabel('Orden').selectOption('antiguos');
    // Espera a que la tabla ya haya pedido con la búsqueda (va con retardo).
    await page.waitForRequest((r) => r.url().includes('buscar=KLM482'));
    await boton(page).click();
    await expect.poll(() => cuerpos.length).toBe(1);
    expect(cuerpos[0]).toEqual({ filtros: { buscar: 'KLM482', orden: 'antiguos' } });
    expect(new URL(urls[0]).search).toBe('');
  });

  test('mientras descarga, el botón queda ocupado', async ({ page }) => {
    let soltar = () => {};
    const espera = new Promise<void>((ok) => { soltar = ok; });
    await page.route(/\/api\/flito\/tramites\/exportar/, async (r) => {
      await espera;
      await r.fulfill({ status: 200, contentType: XLSX, body: 'xlsx' });
    });
    await montar(page);
    await boton(page).click();
    const ocupado = page.getByRole('button', { name: 'Preparando el archivo…' });
    await expect(ocupado).toBeDisabled();
    await expect(ocupado).toHaveAttribute('aria-busy', 'true');
    soltar();
    await expect(boton(page)).toBeEnabled();
  });

  test('422 pide acotar los filtros y no ofrece reintento', async ({ page }) => {
    await mockExport(page, 422, { codigo: 'export_demasiado_grande' });
    await montar(page);
    await boton(page).click();
    const alerta = page.getByRole('alert').filter({ hasText: 'Acota los filtros' });
    await expect(alerta).toBeVisible();
    await expect(alerta.getByRole('button', { name: 'Reintentar la descarga' })).toHaveCount(0);
  });

  test('429 muestra su propio mensaje y deja reintentar', async ({ page }) => {
    await mockExport(page, 429);
    await montar(page);
    await boton(page).click();
    const alerta = page.getByRole('alert').filter({ hasText: 'demasiados archivos' });
    await expect(alerta.getByRole('button', { name: 'Reintentar la descarga' })).toBeVisible();
  });

  test('un 500 no muestra el texto crudo del servidor', async ({ page }) => {
    await mockExport(page, 500, { error: 'relation does not exist' });
    await montar(page);
    await boton(page).click();
    await expect(page.getByRole('alert').filter({ hasText: 'No se pudo generar el archivo' })).toBeVisible();
    await expect(page.getByText('relation does not exist')).toHaveCount(0);
  });

  test('sin la función no hay botón', async ({ page }) => {
    await montar(page, AUDITOR_USER);
    await expect(boton(page)).toHaveCount(0);
  });

  test('a 375 px el botón cabe sin desbordar', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await montar(page);
    await expect(boton(page)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});
