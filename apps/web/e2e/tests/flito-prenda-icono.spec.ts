import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { loginAs, OPERACIONES_USER } from '../helpers/auth';

// Épica #15142 — columna «Prenda» de las tres colas: con prenda, el ícono de FLIT 2; sin ella, «—».
// Backend mockeado. Con PRENDA_CAPTURAS=<carpeta> además guarda las capturas de la revisión.

const base = { companiaNombre: 'Concesionario Norte', organismoNombre: 'STT Manizales', creadoEn: '2026-04-01T12:00:00Z' };
const filas = [{ n: 1, placa: 'CON111', tienePrenda: true }, { n: 2, placa: 'SIN222', tienePrenda: false }];

const COLAS = [
  {
    nombre: 'tramites', ruta: '/flito/tramites', api: /\/api\/flito\/tramites\?/,
    items: filas.map(({ n, placa, tienePrenda }) => ({
      ...base, tienePrenda, tramiteId: `aaaaaaaa-0000-0000-0000-00000000000${n}`, idFlit: `FLIT-100${n}`,
      estado: 'Asignado', asignado: true, tipoTramite: 'Matricula', ciudad: 'Manizales', empresaExiste: true,
      vehiculo: { vin: `VIN000000000000${n}`, placa, marca: 'Mazda', linea: '2' },
      compradorPrincipal: null, compradores: [], soat: null, impuesto: null, excepcionesAutogestion: [],
      vigenciaTramite: 'vigente', listoParaEntregar: false,
    })),
  },
  {
    nombre: 'impuestos', ruta: '/flito/impuestos', api: /\/api\/flito\/impuestos\?/,
    items: filas.map(({ n, placa, tienePrenda }) => ({
      ...base, tienePrenda, id: `i${n}`, tramiteId: `t${n}`, idFlit: `FLIT-100${n}`, placa, vin: `VIN000000000000${n}`,
      estado: 'pendiente', compradorNombre: 'Persona Ficticia', compradorDocumento: '1', organismoCodigo: 'STT-MZL',
      tieneFacturaVenta: true, gestionOperaciones: false, certificacion: null, liquidadoEn: null, documentos: null,
    })),
  },
  {
    nombre: 'soat', ruta: '/flito/soat', api: /\/api\/flito\/soat\?/,
    items: filas.map(({ n, placa, tienePrenda }) => ({
      ...base, tienePrenda, id: `s${n}`, vin: `VIN000000000000${n}`, placa, marca: 'Mazda', linea: '2',
      estado: 'pendiente', compradores: [], tramitesFlit: [`FLIT-100${n}`], tipoTramite: 'Matricula',
      estancado: false, gestionOperaciones: false,
    })),
  },
];

async function abrirCola(page: Page, cola: (typeof COLAS)[number]) {
  await loginAs(page, OPERACIONES_USER);
  await page.route(/\/api\/flito\/(tramites|impuestos|soat)\/facetas/, (route) => route.fulfill({
    json: { companias: [], organismos: [], proveedores: [], estados: [], tramites: [], ciudades: [], transitos: [], concesiones: [] },
  }));
  await page.route(cola.api, (route) => route.fulfill({ json: { items: cola.items, total: 2, page: 1, pageSize: 50 } }));
  await page.goto(cola.ruta);
}

for (const cola of COLAS) {
  test(`${cola.nombre}: ícono «Con prenda» con prenda y «—» sin ella`, async ({ page }) => {
    await abrirCola(page, cola);

    const conPrenda = page.getByRole('row').filter({ hasText: 'CON111' });
    const sinPrenda = page.getByRole('row').filter({ hasText: 'SIN222' });
    const icono = conPrenda.getByRole('img', { name: 'Con prenda' });
    await expect(icono).toBeVisible();
    // La imagen cargó de verdad: un src roto sigue teniendo nombre accesible.
    await expect.poll(() => icono.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
    await expect(sinPrenda.getByRole('img', { name: 'Con prenda' })).toHaveCount(0);

    const encabezados = await page.getByRole('columnheader').allInnerTexts();
    const columna = encabezados.findIndex((t) => t.trim().toLowerCase() === 'prenda');
    expect(columna).toBeGreaterThanOrEqual(0);
    await expect(sinPrenda.getByRole('cell').nth(columna)).toHaveText('—');

    const carpeta = process.env.PRENDA_CAPTURAS;
    if (!carpeta) return;
    for (const [ancho, alto, tema] of [[1366, 768, 'light'], [375, 812, 'light'], [1366, 768, 'dark']] as const) {
      await page.setViewportSize({ width: ancho, height: alto });
      await page.emulateMedia({ colorScheme: tema });
      await page.reload();
      await expect(icono).toBeVisible();
      await icono.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
      await page.screenshot({ path: `${carpeta}/prenda-${cola.nombre}-${ancho}x${alto}-${tema}.png`, animations: 'disabled' });
    }
  });
}
