import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { loginAs, OPERACIONES_USER } from '../helpers/auth';

// Bug #15126 — la selección de filas SOBREVIVE a paginar en SOAT e impuestos. Antes se vaciaba en el
// mismo efecto que pide la página: marcar en la 1, pasar a la 2 y volver dejaba cero marcadas, y era
// imposible armar un lote que cruzara páginas. Backend mockeado, `pageSize` 1 (dos filas = dos páginas).

const siguiente = (page: Page) => page.getByRole('button', { name: 'Página siguiente' }).first();
const anterior = (page: Page) => page.getByRole('button', { name: 'Página anterior' }).first();
const FUERA_DE_VISTA = /en otras páginas o fuera del filtro actual/;

/** Una fila de la cola SOAT con todo lo que la tabla pinta (mismo molde que `flito-soat.spec.ts`). */
const soat = (id: string, placa: string, vin: string) => ({
  id, vin, placa, marca: 'Chevrolet', linea: 'Onix', cilindraje: '1598', carroceria: 'SEDAN', tipoServicio: 'Particular',
  estado: 'pendiente', esMultiplePropietario: false, companiaNombre: 'Concesionario Norte',
  organismoNombre: 'STT Manizales', proveedorSoatId: null, proveedorSoatNombre: null,
  compradores: [{ nombreCompleto: 'Ana Pérez', numeroDocumento: '10101010', tipoDocumento: 'CC', orden: 0, porcentajeParticipacion: null }],
  tramitesFlit: ['FLIT-1001'], tipoTramite: 'Matricula', fechaAprobacion: null, fechaCreacion: '2026-03-28T10:00:00Z',
  enviadoPorNombre: null, enviadoEn: null, pagadoEn: null, valorPagado: null, estancado: false, motivoRechazo: null,
  creadoEn: '2026-04-01T12:00:00Z', gestionOperaciones: false,
});

/** Una fila de la cola de impuestos (mismo molde que `flito-impuestos.spec.ts`). */
const impuesto = (id: string, placa: string, vin: string) => ({
  id, tramiteId: `t-${id}`, idFlit: `FLIT-${id}`, placa, vin,
  estado: 'pendiente', compradorNombre: 'Ana Pérez', compradorDocumento: '10101010', compradorTipoDocumento: 'CC',
  companiaNombre: 'Concesionario Norte', organismoCodigo: 'STT-MZL', organismoNombre: 'STT Manizales',
  valorLiquidado: 120000, valorPagado: null, marcadoPorDiferencia: false, tieneFacturaVenta: true,
  enviadoPorNombre: null, enviadoEn: null, estancado: false, motivoRechazo: null, creadoEn: '2026-04-01T12:00:00Z',
  gestionOperaciones: false, liquidadoEn: null, documentos: null,
});

/** Cola de dos filas, una por página: lo que pide `page=N` devuelve la fila N. */
async function mockCola(page: Page, rutaCola: RegExp, filas: unknown[]) {
  await page.route(rutaCola, (route) => {
    const n = Number(new URL(route.request().url()).searchParams.get('page') ?? '1');
    return route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ items: [filas[n - 1]], total: filas.length, page: n, pageSize: 1 }),
    });
  });
}

test.describe('Bug #15126 — la selección sobrevive a paginar', () => {
  test('SOAT — marcar en la página 1, pasar a la 2 y enviar los dos con un solo clic', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await page.route(/\/api\/flito\/parametrizacion\/proveedores\/selector\?servicio=soat/, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) }));
    await page.route(/\/api\/flito\/soat\/facetas/, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ companias: [], organismos: [], proveedores: [] }) }));
    await mockCola(page, /\/api\/flito\/soat\?/, [soat('s1', 'ABC123', 'VIN0000000000001'), soat('s2', 'XYZ789', 'VIN0000000000002')]);
    let enviado: unknown = null;
    await page.route(/\/api\/flito\/soat\/enviar$/, (route) => {
      enviado = route.request().postDataJSON();
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ enviados: ['s1', 's2'], yaEnviados: [] }) });
    });

    await page.goto('/flito/soat');
    await page.getByLabel('Seleccionar ABC123').check();
    await expect(page.getByText('1 seleccionado(s)')).toBeVisible();
    await expect(page.getByText(FUERA_DE_VISTA)).toHaveCount(0);

    // Página 2: la marca de la 1 sigue ahí y la barra dice que no se ve.
    await siguiente(page).click();
    await expect(page.getByText('XYZ789')).toBeVisible();
    await expect(page.getByText('ABC123')).toHaveCount(0);
    await expect(page.getByText('1 seleccionado(s)')).toBeVisible();
    await expect(page.getByText(FUERA_DE_VISTA)).toBeVisible();

    // «Seleccionar las filas de esta página» actúa SOLO sobre la página visible.
    const cabecera = page.getByLabel('Seleccionar las filas de esta página');
    await cabecera.check();
    await expect(page.getByText('2 seleccionado(s)')).toBeVisible();
    await cabecera.uncheck();
    await expect(page.getByText('1 seleccionado(s)')).toBeVisible();
    await page.getByLabel('Seleccionar XYZ789').check();
    await expect(page.getByText('2 seleccionado(s)')).toBeVisible();

    // Volver a la 1: sigue marcada.
    await anterior(page).click();
    await expect(page.getByLabel('Seleccionar ABC123')).toBeChecked();

    // El envío lleva las dos filas, la de esta página y la de la otra.
    await page.getByLabel('Enviar a').selectOption({ label: 'Gestionado por Operaciones' });
    await page.getByRole('button', { name: 'Enviar a Operaciones (2)' }).click();
    await expect.poll(() => enviado).not.toBeNull();
    expect(enviado).toMatchObject({ ids: ['s1', 's2'], gestionOperaciones: true });
    // Éxito: la selección se vacía.
    await expect(page.getByText('seleccionado(s)')).toHaveCount(0);
  });

  test('SOAT — «Quitar selección» vacía lo marcado en todas las páginas', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await page.route(/\/api\/flito\/parametrizacion\/proveedores\/selector\?servicio=soat/, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) }));
    await page.route(/\/api\/flito\/soat\/facetas/, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ companias: [], organismos: [], proveedores: [] }) }));
    await mockCola(page, /\/api\/flito\/soat\?/, [soat('s1', 'ABC123', 'VIN0000000000001'), soat('s2', 'XYZ789', 'VIN0000000000002')]);

    await page.goto('/flito/soat');
    await page.getByLabel('Seleccionar ABC123').check();
    await siguiente(page).click();
    await expect(page.getByText('XYZ789')).toBeVisible();
    await page.getByRole('button', { name: 'Quitar selección' }).click();
    await expect(page.getByText('seleccionado(s)')).toHaveCount(0);
    await anterior(page).click();
    await expect(page.getByLabel('Seleccionar ABC123')).not.toBeChecked();
  });

  test('impuestos — marcar en la página 1, pasar a la 2 y enviar los dos con un solo clic', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await page.route(/\/api\/flito\/impuestos\/facetas/, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ companias: [], concesiones: [], organismos: [] }) }));
    await mockCola(page, /\/api\/flito\/impuestos\?/, [impuesto('i1', 'ABC123', 'VIN0000000000001'), impuesto('i2', 'XYZ789', 'VIN0000000000002')]);
    let enviado: unknown = null;
    await page.route(/\/api\/flito\/impuestos\/enviar$/, (route) => {
      enviado = route.request().postDataJSON();
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ enviados: ['i1', 'i2'], yaEnviados: [] }) });
    });

    await page.goto('/flito/impuestos');
    await page.getByLabel('Seleccionar ABC123').check();
    await expect(page.getByText('1 seleccionado(s)')).toBeVisible();

    await siguiente(page).click();
    await expect(page.getByText('XYZ789')).toBeVisible();
    await expect(page.getByText('ABC123')).toHaveCount(0);
    await expect(page.getByText('1 seleccionado(s)')).toBeVisible();
    await expect(page.getByText(FUERA_DE_VISTA)).toBeVisible();

    await page.getByLabel('Seleccionar XYZ789').check();
    await expect(page.getByText('2 seleccionado(s)')).toBeVisible();
    await page.getByRole('button', { name: 'Enviar al gestor (2)' }).click();
    await expect.poll(() => enviado).not.toBeNull();
    expect(enviado).toEqual({ ids: ['i1', 'i2'] });
  });

  test('impuestos — «Quitar selección» vacía lo marcado en todas las páginas', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await page.route(/\/api\/flito\/impuestos\/facetas/, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ companias: [], concesiones: [], organismos: [] }) }));
    await mockCola(page, /\/api\/flito\/impuestos\?/, [impuesto('i1', 'ABC123', 'VIN0000000000001'), impuesto('i2', 'XYZ789', 'VIN0000000000002')]);

    await page.goto('/flito/impuestos');
    await page.getByLabel('Seleccionar ABC123').check();
    await siguiente(page).click();
    await expect(page.getByText('XYZ789')).toBeVisible();
    await page.getByRole('button', { name: 'Quitar selección' }).click();
    await expect(page.getByText('seleccionado(s)')).toHaveCount(0);
    await anterior(page).click();
    await expect(page.getByLabel('Seleccionar ABC123')).not.toBeChecked();
  });
});
