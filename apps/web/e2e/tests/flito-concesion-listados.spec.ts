import { test, expect, type Page } from '../helpers/fixtures';
import { loginAs, ADMIN_USER, CLIENTE_USER } from '../helpers/auth';

// Épica 14821 — «Concesión» en los listados de SOAT, impuestos, trámites y reporte de costos (bloque FRONTEND).
// Las facetas se mockean: el filtro «Concesión» solo se pinta si hay concesiones que ofrecer (compañías padre),
// y el alcance por enlace las recibe vacías. Sin datos de persona en la URL (AGENTS §14).

const CONCESIONES = [{ id: 1, nombre: 'Concesión Norte' }, { id: 2, nombre: 'Concesión Sur' }];

async function mockJson(page: Page, ruta: RegExp, cuerpo: unknown) {
  await page.route(ruta, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(cuerpo) }));
}

/** El acordeón de búsqueda y filtros: el mismo molde en Trámites, SOAT, Impuestos y Costos. */
const acordeon = (page: Page) => page.getByRole('region', { name: 'Búsqueda y filtros' });
const botonFiltros = (page: Page) => acordeon(page).getByRole('button', { name: /^Filtros/ });

/** Abre el acordeón «Filtros» (botón con el rótulo «Filtros», con o sin contador). Arranca plegado. */
async function abrirFiltros(page: Page) {
  await expect(botonFiltros(page)).toHaveAttribute('aria-expanded', 'false');
  await botonFiltros(page).click();
  await expect(botonFiltros(page)).toHaveAttribute('aria-expanded', 'true');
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

  test('SOAT: el mismo acordeón de Trámites — cabecera con Filtros, buscador, Vistas rápidas y Columnas; Concesión en la rejilla', async ({ page }) => {
    await mockJson(page, /\/api\/flito\/soat\/facetas/, { companias: CONCESIONES, concesiones: CONCESIONES, organismos: [], proveedores: [] });
    await loginAs(page, ADMIN_USER);
    await page.goto('/flito/soat');
    await expect(acordeon(page).getByRole('searchbox', { name: 'Buscar SOAT' })).toBeVisible();
    const vistas = acordeon(page).getByRole('group', { name: 'Vistas rápidas' });
    await expect(vistas.getByRole('button', { name: 'Listos para enviar' })).toBeVisible();
    await expect(vistas.getByRole('button', { name: 'Sin gestión' })).toBeVisible();
    await expect(acordeon(page).getByTestId('herramientas-tabla')).toBeVisible();
    await abrirFiltros(page);
    for (const rotulo of ['Compañía', 'Concesión', 'Organismo', 'Proveedor', 'Gestiona', 'Vigencia del SOAT', 'Creado en FLITO', 'Solicitado', 'Pagado']) {
      await expect(acordeon(page).getByText(rotulo, { exact: true }).first()).toBeVisible();
    }
    await expect(acordeon(page).getByRole('checkbox', { name: 'Solo sin gestión' })).toBeVisible();
    // Un filtro puesto: contador en la cabecera y chip en «Aplicados», que se quita solo.
    await acordeon(page).getByRole('button', { name: /^Concesión/ }).click();
    await page.getByRole('checkbox', { name: 'Concesión Norte' }).check();
    const chip = acordeon(page).getByRole('button', { name: 'Quitar filtro Concesión: Concesión Norte' });
    await expect(chip).toBeVisible();
    await expect(acordeon(page).getByLabel('1 filtros activos')).toBeVisible();
    await chip.click();
    await expect(chip).toHaveCount(0);
  });

  test('Impuestos: el mismo acordeón — Vistas rápidas en la cabecera, rejilla con Concesión y las dos casillas', async ({ page }) => {
    await mockJson(page, /\/api\/flito\/impuestos\/facetas/, { companias: CONCESIONES, concesiones: CONCESIONES, organismos: [] });
    await loginAs(page, ADMIN_USER);
    await page.goto('/flito/impuestos');
    const vistas = acordeon(page).getByRole('group', { name: 'Vistas rápidas' });
    for (const v of ['Listos para enviar', 'Sin gestión', 'Con alertas']) {
      await expect(vistas.getByRole('button', { name: v })).toBeVisible();
    }
    await abrirFiltros(page);
    for (const rotulo of ['Compañía', 'Concesión', 'Organismo', 'Gestiona', 'Creado en FLITO', 'Solicitado', 'Pagado']) {
      await expect(acordeon(page).getByText(rotulo, { exact: true }).first()).toBeVisible();
    }
    await expect(acordeon(page).getByRole('checkbox', { name: 'Solo sin gestión' })).toBeVisible();
    await expect(acordeon(page).getByRole('checkbox', { name: 'Liquidado, pendiente de pago' })).toBeVisible();
  });

  test('Costos: el admin ve «Empresa» y «Concesión» en el acordeón y no hay estado ni periodo por defecto', async ({ page }) => {
    await mockJson(page, /\/api\/finanzas\/reporte-costos\/facetas/, {
      estados: ['Aprobado', 'Pendiente'], empresas: [{ valor: '900111', nombre: 'ACME SAS' }],
      concesiones: CONCESIONES, tipos: [], organismos: [],
    });
    await loginAs(page, ADMIN_USER);
    await page.goto('/finanzas/reporte-costos');
    await abrirFiltros(page);
    await expect(page.getByText('Empresa', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Concesión', { exact: true }).first()).toBeVisible();
    for (const rotulo of ['Periodo', 'Estado', 'OT', 'Tipo de trámite', 'Creación']) {
      await expect(acordeon(page).getByText(rotulo, { exact: true }).first()).toBeVisible();
    }
    await expect(acordeon(page).getByRole('checkbox', { name: 'Solo con soportes completos' })).toBeVisible();
    // Costos no tiene vistas rápidas.
    await expect(acordeon(page).getByRole('group', { name: 'Vistas rápidas' })).toHaveCount(0);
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
      await abrirFiltros(page);
      const anchoPagina = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(anchoPagina).toBeLessThanOrEqual(375);
    });
  });
});
