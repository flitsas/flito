import { test, expect, type Page } from '../helpers/fixtures';
import { loginAs, ADMIN_USER, CLIENTE_USER } from '../helpers/auth';

// Épica 14821 — «Concesión» en los listados de SOAT, impuestos, trámites y reporte de costos (bloque FRONTEND).
// Las facetas se mockean: el filtro «Concesión» solo se pinta si hay concesiones que ofrecer (compañías padre),
// y el alcance por enlace las recibe vacías. Sin datos de persona en la URL (AGENTS §14).

const CONCESIONES = [{ id: 1, nombre: 'Concesión Norte' }, { id: 2, nombre: 'Concesión Sur' }];

async function mockJson(page: Page, ruta: RegExp, cuerpo: unknown) {
  await page.route(ruta, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(cuerpo) }));
}

/** Abre el acordeón «Filtros» de la barra (botón con el rótulo «Filtros», con o sin contador). */
async function abrirFiltros(page: Page) {
  await page.getByRole('button', { name: /^Filtros/ }).first().click();
}

test.describe('Épica 14821 — Concesión en listados', () => {
  test('Trámites: el admin ve el filtro «Concesión» y el campo se llama «Estado»', async ({ page }) => {
    await mockJson(page, /\/api\/flito\/tramites\/facetas/, { estados: ['Asignado'], ciudades: [], transitos: [], concesiones: CONCESIONES });
    await loginAs(page, ADMIN_USER);
    await page.goto('/flito/tramites');
    await abrirFiltros(page);
    await expect(page.getByText('Concesión', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Estado', { exact: true }).first()).toBeVisible();
  });

  test('SOAT: el alcance de cliente no ve el filtro «Concesión» cuando no hay concesiones que ofrecer', async ({ page }) => {
    await mockJson(page, /\/api\/flito\/soat\/facetas/, { companias: [], concesiones: [], organismos: [], proveedores: [] });
    await loginAs(page, CLIENTE_USER);
    await page.goto('/flito/soat');
    await abrirFiltros(page);
    await expect(page.getByText('Concesión', { exact: true })).toHaveCount(0);
  });

  test('Costos: el admin ve «Empresa» y «Concesión» en el acordeón y no hay estado ni periodo por defecto', async ({ page }) => {
    await mockJson(page, /\/api\/finanzas\/reporte-costos\/facetas/, {
      estados: ['Aprobado', 'Pendiente'], empresas: [{ valor: '900111', nombre: 'ACME SAS' }],
      concesiones: [{ valor: '1', nombre: 'Concesión Norte' }], tipos: [], organismos: [],
    });
    await loginAs(page, ADMIN_USER);
    await page.goto('/finanzas/reporte-costos');
    await abrirFiltros(page);
    await expect(page.getByText('Empresa', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Concesión', { exact: true }).first()).toBeVisible();
    // CF-05: al entrar no hay estado elegido (ni «Estado: Aprobado» en los chips).
    await expect(page.getByRole('button', { name: /Quitar filtro Estado: Aprobado/ })).toHaveCount(0);
  });

  test.describe('móvil 375 px', () => {
    test.use({ viewport: { width: 375, height: 812 } });

    test('Costos: la barra de filtros envuelve y la página no desborda en horizontal', async ({ page }) => {
      await mockJson(page, /\/api\/finanzas\/reporte-costos\/facetas/, {
        estados: [], empresas: [], concesiones: CONCESIONES, tipos: [], organismos: [],
      });
      await loginAs(page, ADMIN_USER);
      await page.goto('/finanzas/reporte-costos');
      await expect(page.getByRole('button', { name: /^Filtros/ }).first()).toBeVisible();
      const anchoPagina = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(anchoPagina).toBeLessThanOrEqual(375);
    });
  });
});
