// FLITO — Tarifas · los precios de logística (HU #14107 y Épica #15021 · B3U-a). Backend mockeado.
// AC1 dos precios con vigencias · AC2 sin precio FLIT, guardar abre vigencia · AC3 cero pide confirmación · AC4 estados.
// B3U-a: la tercera tarifa, «Entrega de FLIT a cliente», con valor, sin valor, en el historial y en los faltantes.

import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { loginAs, FINANCIERA_USER } from '../helpers/auth';

const ANDINOS = 'Transportes Andinos S.A.S.';
const RE_CLIENTS = /\/api\/clients(\?|$)/;
const RE_ABIERTAS = /\/api\/flito\/parametrizacion\/tarifas$/;
const RE_VISTA = /\/api\/flito\/parametrizacion\/tarifas\/companias\/7$/;
const RE_CREAR = /\/api\/flito\/parametrizacion\/tarifas$/;
const ANA = { id: 10, nombre: 'Ana Pérez' };

const json = (cuerpo: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(cuerpo) });
type Fila = Record<string, unknown>;
const fila = (concepto: string, tipoTramite: string | null, over: Fila = {}): Fila => ({
  concepto, tipoTramite, vigenciaId: null, valor: null, vigenteDesde: null, fijadoPor: null, ...over,
});

/** Cliente con valor y FLIT sin configurar: el API aún manda la logística del cliente como `logistica`. */
const VISTA = {
  companiaId: 7,
  companiaNombre: ANDINOS,
  tarifas: [
    fila('tramite_digital', 'MATRICULA', { vigenciaId: 'v-mat', valor: 270000, vigenteDesde: '2026-09-01T15:00:00.000Z', fijadoPor: ANA }),
    fila('tramite_digital', 'TRASPASO', { vigenciaId: 'v-tra', valor: 200000, vigenteDesde: '2026-09-01T15:00:00.000Z', fijadoPor: ANA }),
    fila('tramite_digital', 'OTROS', { vigenciaId: 'v-otr', valor: 1000, vigenteDesde: '2026-09-01T15:00:00.000Z', fijadoPor: ANA }),
    fila('logistica', null, { vigenciaId: 'v-log', valor: 38000, vigenteDesde: '2026-10-02T15:00:00.000Z', fijadoPor: ANA, flitoGestionaLogistica: true }),
  ],
  capacidades: { editar: true, verHistorial: true },
};

async function preparar(page: Page, vista: unknown = VISTA, abiertas: unknown[] = []) {
  await loginAs(page, FINANCIERA_USER);
  await page.route(RE_CLIENTS, (r) => r.fulfill(json([{ id: 7, name: ANDINOS, document: '900777', logisticaAutogestionable: false }])));
  await page.route(RE_ABIERTAS, (r) => (r.request().method() === 'GET' ? r.fulfill(json(abiertas)) : r.fallback()));
  await page.route(RE_VISTA, (r) => r.fulfill(json(vista)));
}

const panelDe = (page: Page, nombre: string) => page.getByRole('region', { name: nombre, exact: true });

// Épica #15021 · B3U-a: la tercera tarifa, «Entrega de FLIT a cliente» (`logistica_flit_cliente`). El API de N1 ya
// manda su fila, sin vigencia hasta que Financiera la fije.
const FLIT_CLIENTE = 'Entrega de FLIT a cliente';
const NOTA_FLIT_CLIENTE = 'Se cobra cuando un mensajero lleva al cliente lo que esperaba en FLIT.';
const AVISO_FLIT_CLIENTE = 'Mientras falte, «Enviar a cliente» no registra viajes desde FLIT para esta compañía.';
const vistaTres = (flitCliente: Fila) => ({
  ...VISTA,
  tarifas: [
    ...VISTA.tarifas,
    fila('logistica_flit', null, { vigenciaId: 'v-flit', valor: 16000, vigenteDesde: '2026-11-01T15:00:00.000Z', fijadoPor: ANA }),
    fila('logistica_flit_cliente', null, flitCliente),
  ],
});
const CON_FLIT_CLIENTE = vistaTres({ vigenciaId: 'v-fc', valor: 21000, vigenteDesde: '2026-12-01T15:00:00.000Z', fijadoPor: ANA });
const SIN_FLIT_CLIENTE = vistaTres({});
const PANELES = ['Entrega a cliente', 'Entrega a FLIT', FLIT_CLIENTE];

test.describe('FLITO — Tarifas · logística cliente y FLIT (HU #14107)', () => {
  test.use({ viewport: { width: 1366, height: 768 } });

  test('AC1: ambos precios, con desde y quién; FLIT sin configurar se marca como falta', async ({ page }) => {
    await preparar(page);
    await page.goto('/flito/tarifas/7');
    const cliente = panelDe(page, 'Entrega a cliente');
    await expect(cliente).toContainText('$38.000');
    await expect(cliente).toContainText('Desde 2 oct 2026 · Ana Pérez');
    const flit = panelDe(page, 'Entrega a FLIT');
    await expect(flit).toContainText('Sin configurar');
    await expect(flit).toContainText('Falta');
    await expect(flit).toContainText('Sin este precio no se puede registrar un viaje a FLIT.');
    await expect(flit).toContainText('Se cobra solo cuando la LT pasa por FLIT');
    await expect(flit.getByRole('button', { name: /^Dejar de cobrar/ })).toBeDisabled();
    await expect(page.getByText('Gestiona FLITO')).toHaveCount(1);
    // Épica #15021 · B3U-a: esta vista no trae «Entrega de FLIT a cliente», que también falta y también cuenta.
    await expect(page.getByText('Faltan 2 valores', { exact: false }).first()).toBeVisible();
    await expect(page.getByText(/\blogistica(_flit)?\b/)).toHaveCount(0);
  });

  test('AC2: fijar el precio FLIT crea una vigencia nueva con concepto logistica_flit', async ({ page }) => {
    await preparar(page);
    const cuerpos: unknown[] = [];
    await page.route(RE_CREAR, (r) => {
      if (r.request().method() !== 'POST') return r.fallback();
      cuerpos.push(r.request().postDataJSON());
      return r.fulfill(json({ id: 'v-flit', valor: 12000 }, 201));
    });
    await page.goto('/flito/tarifas/7');
    await panelDe(page, 'Entrega a FLIT').getByRole('button', { name: /^Fijar valor/ }).click();
    await page.getByLabel(`Valor de Entrega a FLIT de ${ANDINOS}`).fill('12000');
    await page.getByRole('button', { name: /^Guardar/ }).click();
    expect(cuerpos).toEqual([{ companiaId: 7, concepto: 'logistica_flit', valor: 12000 }]);
    await expect(page.getByText(`Entrega a FLIT de ${ANDINOS}: Sin configurar → $12.000. Rige desde ahora.`)).toBeVisible();
  });

  test('AC3: guardar 0 pide la confirmación y cancelar no guarda', async ({ page }) => {
    await preparar(page);
    let posts = 0;
    await page.route(RE_CREAR, (r) => { if (r.request().method() === 'POST') posts += 1; return r.fallback(); });
    await page.goto('/flito/tarifas/7');
    await panelDe(page, 'Entrega a FLIT').getByRole('button', { name: /^Fijar valor/ }).click();
    await page.getByLabel(`Valor de Entrega a FLIT de ${ANDINOS}`).fill('0');
    await page.getByRole('button', { name: /^Guardar/ }).click();
    const modal = page.getByRole('dialog', { name: 'Cobrar cero por Entrega a FLIT' });
    await expect(modal).toBeVisible();
    await modal.getByRole('button', { name: 'Cancelar' }).click();
    expect(posts).toBe(0);
  });

  test('AC4: error con reintento y carga', async ({ page }) => {
    await loginAs(page, FINANCIERA_USER);
    await page.route(RE_CLIENTS, (r) => r.fulfill(json([{ id: 7, name: ANDINOS, document: '900777', logisticaAutogestionable: false }])));
    await page.route(RE_ABIERTAS, (r) => r.fulfill(json([])));
    let falla = true;
    await page.route(RE_VISTA, (r) => (falla ? r.fulfill(json({ error: 'boom' }, 500)) : r.fulfill(json(VISTA))));
    await page.goto('/flito/tarifas/7');
    await expect(page.getByText(`No se pudieron cargar los valores de ${ANDINOS}.`)).toBeVisible();
    falla = false;
    await page.getByRole('button', { name: 'Reintentar' }).click();
    await expect(panelDe(page, 'Entrega a cliente')).toContainText('$38.000');
  });

  test('móvil 375: los paneles se apilan sin desbordar la página', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await preparar(page);
    await page.goto('/flito/tarifas/7');
    await expect(panelDe(page, 'Entrega a FLIT')).toBeVisible();
    // Épica #15021 · B3U-a: los tres paneles en una sola columna, uno debajo del otro.
    await expect(panelDe(page, FLIT_CLIENTE)).toBeVisible();
    const cajas = await Promise.all(PANELES.map((n) => panelDe(page, n).boundingBox()));
    expect(new Set(cajas.map((c) => c?.x)).size).toBe(1);
    expect(cajas[0]!.y).toBeLessThan(cajas[1]!.y);
    expect(cajas[1]!.y).toBeLessThan(cajas[2]!.y);
    const ancho = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    expect(ancho).toBe(true);
  });
});

test.describe('FLITO — Tarifas · Entrega de FLIT a cliente (Épica #15021, B3U-a)', () => {
  test.use({ viewport: { width: 1366, height: 768 } });

  test('con valor: el panel muestra el precio, desde cuándo y quién, y cuándo se cobra', async ({ page }) => {
    await preparar(page, CON_FLIT_CLIENTE);
    await page.goto('/flito/tarifas/7');
    const panel = panelDe(page, FLIT_CLIENTE);
    await expect(panel).toContainText('$21.000');
    await expect(panel).toContainText('Desde 1 dic 2026 · Ana Pérez');
    await expect(panel).toContainText(NOTA_FLIT_CLIENTE);
    await expect(panel).not.toContainText('Sin configurar');
    await expect(panel).not.toContainText(AVISO_FLIT_CLIENTE);
    await expect(panel.getByRole('button', { name: `Cambiar · ${FLIT_CLIENTE} de ${ANDINOS}` })).toBeEnabled();
    await expect(panel.getByRole('button', { name: `Historial · ${FLIT_CLIENTE} de ${ANDINOS}` })).toBeEnabled();
    await expect(panel.getByRole('button', { name: `Dejar de cobrar · ${FLIT_CLIENTE} de ${ANDINOS}` })).toBeEnabled();
    // A 1366 caben los tres paneles en una fila (rejilla `xl:grid-cols-3`).
    const cajas = await Promise.all(PANELES.map((n) => panelDe(page, n).boundingBox()));
    expect(new Set(cajas.map((c) => c?.y)).size).toBe(1);
    await expect(page.getByText(/Faltan? \d+ valor/)).toHaveCount(0);
  });

  test('sin valor: «Sin configurar», «Falta» y el aviso de que «Enviar a cliente» no registra viajes desde FLIT', async ({ page }) => {
    await preparar(page, SIN_FLIT_CLIENTE);
    await page.goto('/flito/tarifas/7');
    const panel = panelDe(page, FLIT_CLIENTE);
    await expect(panel).toContainText('Sin configurar');
    await expect(panel).toContainText('Falta');
    await expect(panel).toContainText(AVISO_FLIT_CLIENTE);
    await expect(panel).toContainText(NOTA_FLIT_CLIENTE);
    // El texto de la entrega programada («salen igual y quedan sin tarifa») es de B3U-b, no de esta pieza.
    await expect(panel).not.toContainText('salen igual');
    await expect(panel.getByRole('button', { name: `Fijar valor · ${FLIT_CLIENTE} de ${ANDINOS}` })).toBeEnabled();
    await expect(panel.getByRole('button', { name: /^Dejar de cobrar/ })).toBeDisabled();
    await expect(page.getByText(/\blogistica_flit_cliente\b/)).toHaveCount(0);
  });

  test('fijar el valor crea una vigencia con concepto logistica_flit_cliente', async ({ page }) => {
    await preparar(page, SIN_FLIT_CLIENTE);
    const cuerpos: unknown[] = [];
    await page.route(RE_CREAR, (r) => {
      if (r.request().method() !== 'POST') return r.fallback();
      cuerpos.push(r.request().postDataJSON());
      return r.fulfill(json({ id: 'v-fc', valor: 21000 }, 201));
    });
    await page.goto('/flito/tarifas/7');
    await panelDe(page, FLIT_CLIENTE).getByRole('button', { name: /^Fijar valor/ }).click();
    await page.getByLabel(`Valor de ${FLIT_CLIENTE} de ${ANDINOS}`).fill('21000');
    await page.getByRole('button', { name: /^Guardar/ }).click();
    await expect(page.getByText(`${FLIT_CLIENTE} de ${ANDINOS}: Sin configurar → $21.000. Rige desde ahora.`)).toBeVisible();
    expect(cuerpos).toEqual([{ companiaId: 7, concepto: 'logistica_flit_cliente', valor: 21000 }]);
  });

  test('historial: la tercera llave sale con su rótulo, como pastilla y en la fila de su vigencia', async ({ page }) => {
    await preparar(page, CON_FLIT_CLIENTE);
    const urls: string[] = [];
    await page.route(/\/api\/flito\/parametrizacion\/tarifas\/companias\/7\/historial(\?|$)/, (r) => {
      urls.push(r.request().url());
      return r.fulfill(json([{
        id: 'v-fc', concepto: 'logistica_flit_cliente', tipoTramite: null, valor: 21000, vigenteDesde: '2026-12-01T15:00:00.000Z',
        vigenteHasta: null, fijadoPor: ANA, fijadoEn: '2026-12-01T15:00:00.000Z', cerradoPor: null, cerradoEn: null,
      }]));
    });
    await page.goto('/flito/tarifas/7');
    await page.getByRole('button', { name: 'Historial del cliente' }).click();
    const tabla = page.getByRole('region', { name: `Historial de todas las llaves de ${ANDINOS}` });
    await expect(tabla.getByRole('row').filter({ hasText: '$21.000' })).toContainText(FLIT_CLIENTE);
    const pastilla = page.getByRole('button', { name: FLIT_CLIENTE, exact: true });
    await expect(pastilla).toBeVisible();

    // Desde el panel, el historial se abre filtrado por esa llave.
    await panelDe(page, FLIT_CLIENTE).getByRole('button', { name: `Historial · ${FLIT_CLIENTE} de ${ANDINOS}` }).click();
    await expect(pastilla).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('region', { name: `Historial de ${FLIT_CLIENTE} de ${ANDINOS}` })).toBeVisible();
    await expect.poll(() => urls.some((u) => new URL(u).searchParams.get('concepto') === 'logistica_flit_cliente')).toBe(true);
  });

  test('faltantes: la tercera llave cuenta en la lista de clientes y en la cabecera de la compañía', async ({ page }) => {
    // Cinco vigencias abiertas: las tres del trámite digital y dos de logística. Falta la sexta.
    const abiertas = ['v-mat', 'v-tra', 'v-otr', 'v-log', 'v-flit'].map((id) => ({ id, companiaId: 7 }));
    await preparar(page, SIN_FLIT_CLIENTE, abiertas);
    await page.goto('/flito/tarifas/7');
    await expect(panelDe(page, FLIT_CLIENTE)).toContainText('Sin configurar');
    await expect(page.getByRole('button', { name: /^Transportes Andinos S\.A\.S\./ })).toContainText('Falta 1');
    await expect(page.getByText('Falta 1 valor', { exact: true })).toBeVisible();
  });
});
