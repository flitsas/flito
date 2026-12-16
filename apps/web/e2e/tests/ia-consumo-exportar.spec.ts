// Épica #14548, bloque C2 (C2-04, C2-05, C2-06) — Exportación CSV del visor de consumo de IA.
//
//   - Con `capacidades.exportar`: botón y nota con el tope de `GET /catalogos`; descarga por `downloadPostNamed` con el
//     nombre validado (`consumo-ia_AAAAMMDD-HHmm.csv`) y el cuerpo de la búsqueda APLICADA, sin cursor; toast de éxito.
//   - Un nombre con otra forma no se propaga: cae al respaldo `consumo-ia.csv`.
//   - 422 → aviso de página con el tope y sin reintento; 503 de auditoría y 429 → aviso con reintento. Nunca toast.
//   - Sin la capacidad, ni botón ni nota.
import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { ADMIN_USER, loginAs } from '../helpers/auth';
import { HOY, RUTA_VISOR, mockVisorIa, peticionesA, sumarDias, type OpcionesMockIa } from '../helpers/ia-consumo-fixtures';

async function entrar(page: Page, opciones: OpcionesMockIa = {}) {
  await loginAs(page, ADMIN_USER);
  const peticiones = await mockVisorIa(page, opciones);
  await page.goto(RUTA_VISOR);
  await expect(page.getByRole('table', { name: 'Llamadas a IA' })).toBeVisible();
  return peticiones;
}

const boton = (page: Page) => page.getByRole('button', { name: 'Exportar CSV' });

test.describe('Visor de consumo de IA — exportación CSV (C2)', () => {
  test.use({ viewport: { width: 1366, height: 768 } });

  test('C2-04 descarga con nombre válido y el cuerpo de la búsqueda aplicada; toast de éxito', async ({ page }) => {
    const peticiones = await entrar(page, { maxFilas: 1500 });
    await expect(page.getByText('Todo el rango y los filtros, hasta 1.500 filas, sin prompts.')).toBeVisible();

    // Lo aplicado: usuario con Enter. Lo que se escribe después en el buscador sin Enter NO entra.
    const buscador = page.getByRole('searchbox', { name: 'Usuario (login o id exacto)' });
    await buscador.fill('operador.demo');
    await buscador.press('Enter');
    await expect.poll(() => peticionesA(peticiones, '/registros/buscar').length).toBe(2);
    await buscador.fill('sin.aplicar');

    const descarga = page.waitForEvent('download');
    await boton(page).click();
    const archivo = await descarga;
    expect(archivo.suggestedFilename()).toBe('consumo-ia_20261130-1042.csv');

    const exportes = peticionesA(peticiones, '/registros/exportar');
    expect(exportes).toHaveLength(1);
    expect(exportes[0].metodo).toBe('POST');
    expect(exportes[0].cuerpo).toEqual({ desde: sumarDias(HOY, -6), hasta: HOY, filtros: { usuario: 'operador.demo' } });

    await expect(page.getByText('Archivo descargado: consumo-ia_20261130-1042.csv')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reintentar la descarga' })).toHaveCount(0);
    expect(new URL(page.url()).search).toBe('');
  });

  test('un nombre de archivo con otra forma no se propaga: cae al respaldo', async ({ page }) => {
    await entrar(page, { exportar: () => ({ status: 200, csv: 'id\r\n', nombre: 'consumo-ia_900123456.csv' }) });
    const descarga = page.waitForEvent('download');
    await boton(page).click();
    expect((await descarga).suggestedFilename()).toBe('consumo-ia.csv');
    await expect(page.getByText('900123456')).toHaveCount(0);
  });

  test('C2-04 422 muestra el tope en un aviso de página, sin reintento ni toast', async ({ page }) => {
    await entrar(page, { exportar: () => ({ status: 422, cuerpo: { codigo: 'export_demasiado_grande', tope: 2000 } }) });
    await boton(page).click();
    const aviso = page.getByRole('alert').filter({ hasText: 'El filtro supera las 2.000 filas' });
    await expect(aviso).toHaveText(/El filtro supera las 2\.000 filas que admite una exportación\. Acota el rango o los filtros y vuelve a intentarlo\./);
    await expect(page.getByRole('button', { name: 'Reintentar la descarga' })).toHaveCount(0);
    await expect(page.getByText(/^Archivo descargado/)).toHaveCount(0);
    await page.getByRole('button', { name: 'Cerrar el aviso' }).click();
    await expect(page.getByText('El filtro supera las 2.000 filas', { exact: false })).toHaveCount(0);
  });

  test('503 de auditoría y 429: aviso de página con reintento; al reintentar con éxito el aviso se va', async ({ page }) => {
    const peticiones = await entrar(page, {
      exportar: (n) => {
        if (n === 1) return { status: 503, cuerpo: { error: 'RAW-503', codigo: 'auditoria_no_disponible' } };
        if (n === 2) return { status: 429, cuerpo: { error: 'RAW-429' } };
        return { status: 200, csv: 'id\r\n', nombre: 'consumo-ia_20261130-1043.csv' };
      },
    });
    await boton(page).click();
    await expect(page.getByText('No pudimos registrar el acceso a datos personales, así que no generamos el archivo. Intenta de nuevo en un momento.')).toBeVisible();
    await expect(page.getByText('RAW-503')).toHaveCount(0);

    await page.getByRole('button', { name: 'Reintentar la descarga' }).click();
    await expect(page.getByText('Se descargaron demasiados archivos seguidos. Espera un minuto y vuelve a intentarlo.')).toBeVisible();
    await expect(page.getByText('RAW-429')).toHaveCount(0);

    const descarga = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Reintentar la descarga' }).click();
    expect((await descarga).suggestedFilename()).toBe('consumo-ia_20261130-1043.csv');
    await expect(page.getByText('Se descargaron demasiados archivos seguidos', { exact: false })).toHaveCount(0);
    expect(peticionesA(peticiones, '/registros/exportar')).toHaveLength(3);
  });

  test('sin la capacidad exportar no hay botón ni nota, y nada sale a /exportar', async ({ page }) => {
    const peticiones = await entrar(page, { capacidades: { verContenido: true, exportar: false } });
    await expect(boton(page)).toHaveCount(0);
    await expect(page.getByText('sin prompts', { exact: false })).toHaveCount(0);
    expect(peticionesA(peticiones, '/registros/exportar')).toHaveLength(0);
  });
});
