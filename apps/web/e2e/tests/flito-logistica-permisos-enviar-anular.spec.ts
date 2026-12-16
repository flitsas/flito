import { test, expect, type Page } from '@playwright/test';
import { loginAs, OPERACIONES_USER, funcionesDe } from '../helpers/auth';
import { abrirEtapa, abrirTodosLosViajes, enlaceEtapa, tiraEtapas } from '../helpers/consolaLogistica';

// Épica #13758 — pestañas de Logística según función y «Anular viaje». Épica #15021 (bloque 5 + quitar «Enviar a
// cliente»): las pestañas son etapas; Viajes es «En camino › Recogido, sin viaje» (solo clasificadas; lo de FLIT va
// a En FLIT) y Entregas, «Entregas › Todos los viajes».

const BASE = funcionesDe(OPERACIONES_USER).filter((f) => !f.startsWith('logistica.'));
const conFunciones = (...f: string[]) => [...new Set([...BASE, ...f])];

const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json' as const, body: JSON.stringify(body) });

const FACETAS = {
  estados: [], empresas: [], organismos: [], mensajeros: [],
  companiasCerrables: [{
    companiaId: 10, nombre: 'Transportes Andinos', disponibles: 3, precioEntregaCliente: 50000, precioEntregaFlit: 30000,
    lts: [
      { documentoId: 'doc-org', origen: 'organismo', placa: 'ORG111', numeroLt: '1001', idFlit: 'F1' },
      { documentoId: 'doc-fl-1', origen: 'flit', placa: 'FLI222', numeroLt: '1002', idFlit: 'F2' },
      { documentoId: 'doc-fl-2', origen: 'flit', placa: 'FLI333', numeroLt: '1003', idFlit: 'F3' },
    ],
  }],
};

const VIAJES = [
  { id: '11111111-1111-4111-8111-111111111111', companiaId: 10, companiaNombre: 'Transportes Andinos', destino: 'cliente', estado: 'registrado', cantidadLt: 2, registradoEn: '2026-10-28T15:04:00.000Z' },
  { id: '22222222-2222-4222-8222-222222222222', companiaId: 20, companiaNombre: 'Logística Norte', destino: 'flit', estado: 'en_ruta', cantidadLt: 1, registradoEn: '2026-10-27T11:00:00.000Z' },
];

async function mockBase(page: Page) {
  const pedidos: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/api/flito/logistica')) pedidos.push(`${r.method()} ${new URL(r.url()).pathname}`); });
  await page.route(/\/api\/flito\/logistica\/facetas/, (r) => r.fulfill(json(FACETAS)));
  await page.route(/\/api\/flito\/logistica\/actas$/, (r) => r.fulfill(json([])));
  await page.route(/\/api\/flito\/logistica\/buscar$/, (r) => r.fulfill(json({ items: [], total: 0, page: 1, pageSize: 50 })));
  await page.route(/\/api\/flito\/logistica\/traslados\/buscar/, (r) => r.fulfill(json({ viajes: VIAJES, companias: [] })));
  return pedidos;
}

test.describe('Logística — pestañas por función', () => {
  test('solo actas.listar: una pestaña, sin pedir trámites ni facetas', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER, { funciones: conFunciones('logistica.actas.listar') });
    const pedidos = await mockBase(page);
    await page.goto('/flito/logistica');
    await expect(page).toHaveURL(/\/flito\/logistica\/entregas$/);
    // Con una sola etapa visible no se pinta la tira (regla 1; antes, HU #14353).
    await expect(page.getByRole('heading', { name: 'Entregas', level: 2 })).toBeVisible();
    await expect(tiraEtapas(page)).toHaveCount(0);
    expect(pedidos.some((p) => p === 'POST /api/flito/logistica/buscar')).toBe(false);
    expect(pedidos.some((p) => p.endsWith('/facetas'))).toBe(false);
    expect(pedidos.some((p) => p.endsWith('/logistica/actas'))).toBe(true);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('sin ninguna función: pantalla de acceso denegado', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER, { funciones: conFunciones() });
    await mockBase(page);
    await page.goto('/flito/logistica');
    await expect(page.getByRole('heading', { name: /No tienes acceso a FLITO — Logística/ })).toBeVisible();
  });

  test('403 con la página abierta: quita la pestaña y avisa', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER, { funciones: conFunciones('logistica.actas.listar', 'logistica.consola.ver') });
    await mockBase(page);
    await page.route(/\/api\/flito\/logistica\/actas$/, (r) => r.fulfill(json({ error: 'Sin permisos' }, 403)));
    await page.goto('/flito/logistica/entregas');
    // Regla 2: la etapa sale de la tira, queda el aviso y se llega a la primera etapa que sigue visible.
    await expect(page.getByRole('alert').filter({ hasText: 'Ya no tiene acceso a «Entregas».' }))
      .toContainText('Se la quitamos de la barra. Vuelva a iniciar sesión si cree que es un error.');
    await expect(enlaceEtapa(page, 'entregas')).toHaveCount(0);
    await expect(page).toHaveURL(/\/flito\/logistica\/en-camino$/);
  });
});

test.describe('Logística — Recogido sin viaje (sin Enviar a cliente)', () => {
  const FUN = conFunciones('logistica.consola.ver', 'logistica.consola.filtrar', 'logistica.actas.listar', 'logistica.traslado.registrar');

  test('solo clasificadas: Registrar viaje; sin bloque En FLIT ni botón Enviar a cliente', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER, { funciones: FUN });
    await mockBase(page);
    await abrirEtapa(page, 'en-camino');
    await expect(page.getByText('Clasificadas (1)')).toBeVisible();
    await expect(page.getByText('En FLIT (2)')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Enviar a cliente' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Registrar viaje' })).toBeVisible();
    await expect(page.getByText('ORG111')).toBeVisible();
    await expect(page.getByText('FLI222')).toHaveCount(0);
  });

  test('grupo solo con LT en FLIT: no se lista en Recogido, sin viaje', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER, { funciones: FUN });
    await mockBase(page);
    await page.route(/\/api\/flito\/logistica\/facetas/, (r) => r.fulfill(json({
      ...FACETAS,
      companiasCerrables: [{
        companiaId: 10, nombre: 'Transportes Andinos', disponibles: 2, precioEntregaCliente: 50000, precioEntregaFlit: 30000,
        lts: [
          { documentoId: 'doc-fl-1', origen: 'flit', placa: 'FLI222', numeroLt: '1002', idFlit: 'F2' },
          { documentoId: 'doc-fl-2', origen: 'flit', placa: 'FLI333', numeroLt: '1003', idFlit: 'F3' },
        ],
      }],
    })));
    await abrirEtapa(page, 'en-camino');
    await expect(page.getByTestId('recogido-sin-viaje')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Enviar a cliente' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Registrar viaje' })).toHaveCount(0);
  });
});

test.describe('Logística — Anular viaje', () => {
  const BASE_FUN = ['logistica.consola.ver', 'logistica.consola.filtrar', 'logistica.actas.listar'];

  test('sin traslado.anular no hay columna Acciones', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER, { funciones: conFunciones(...BASE_FUN) });
    await mockBase(page);
    await abrirTodosLosViajes(page);
    const tabla = page.getByRole('region', { name: 'Viajes', exact: true });
    await expect(tabla.getByText('Transportes Andinos')).toBeVisible();
    await expect(tabla.getByRole('columnheader', { name: 'Acciones' })).toHaveCount(0);
  });

  test('solo filas registrado, motivo obligatorio y POST con { motivo }', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER, { funciones: conFunciones(...BASE_FUN, 'logistica.traslado.anular') });
    await mockBase(page);
    const posts: Array<{ url: string; body: Record<string, unknown> }> = [];
    await page.route(/\/api\/flito\/logistica\/traslados\/[^/]+\/anular$/, (r) => {
      posts.push({ url: r.request().url(), body: r.request().postDataJSON() });
      return r.fulfill(json({ ok: true }));
    });
    await abrirTodosLosViajes(page);
    const tabla = page.getByRole('region', { name: 'Viajes', exact: true });
    await expect(tabla.getByRole('columnheader', { name: 'Acciones' })).toBeVisible();
    await expect(tabla.getByRole('button', { name: /Anular viaje/ })).toHaveCount(1);
    await tabla.getByRole('button', { name: /Anular viaje de Transportes Andinos, 2 LT/ }).click();
    const dlg = page.getByRole('dialog', { name: 'Anular viaje' });
    const confirmar = dlg.getByRole('button', { name: 'Anular viaje' });
    await expect(confirmar).toBeDisabled();
    await dlg.getByLabel('Motivo de la anulación (obligatorio)').fill('   ');
    await expect(confirmar).toBeDisabled();
    await dlg.getByLabel('Motivo de la anulación (obligatorio)').fill('Viaje registrado por error');
    await expect(confirmar).toBeEnabled();
    await confirmar.click();
    await expect.poll(() => posts.length).toBe(1);
    expect(posts[0].body).toEqual({ motivo: 'Viaje registrado por error' });
    expect(posts[0].url).toContain('/traslados/11111111-1111-4111-8111-111111111111/anular');
  });

  test('409: copy fijo y la lista se recarga', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER, { funciones: conFunciones(...BASE_FUN, 'logistica.traslado.anular') });
    await mockBase(page);
    await page.route(/\/api\/flito\/logistica\/traslados\/[^/]+\/anular$/, (r) => r.fulfill(json({ error: 'ESTADO crudo' }, 409)));
    await abrirTodosLosViajes(page);
    await page.getByRole('button', { name: /Anular viaje de Transportes Andinos/ }).click();
    const dlg = page.getByRole('dialog', { name: 'Anular viaje' });
    await dlg.getByLabel('Motivo de la anulación (obligatorio)').fill('Error');
    await dlg.getByRole('button', { name: 'Anular viaje' }).click();
    await expect(dlg.getByRole('alert')).toContainText('Este viaje ya no se puede anular porque cambió de estado.');
    await expect(page.getByText('ESTADO crudo')).toHaveCount(0);
  });
});
