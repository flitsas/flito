// HU #12089 — Baja lógica de usuarios: listado sin bajas, filtro «Dados de baja», reactivar.
//
// Mock API con `page.route` (mismo patrón que users-reporte). Certifica la PANTALLA:
// qué query pide, qué chip pinta y que Reactivar llama POST /reactivar.

import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { loginAs, ADMIN_USER } from '../helpers/auth';

type Fila = Record<string, unknown>;

function usuario(over: Fila): Fila {
  return {
    id: 2, username: 'u', name: 'Usuario', email: null, role: 'compliance', active: true,
    allowedPages: [], funciones: [], flitoProveedorSoatId: null, organismosCodigos: [],
    createdAt: '2026-01-01T00:00:00.000Z', deletedAt: null, ...over,
  };
}

const VIVO = usuario({ id: 2, username: 'cumple', name: 'Carlos Cumplimiento' });
const BAJA = usuario({
  id: 3, username: 'baja_u', name: 'Baja Uno', role: 'auditor',
  deletedAt: '2026-09-01T12:00:00.000Z',
});

const RESUMEN = {
  porRol: {
    admin: 1, compliance: 1, auditor: 1, transito: 0, proveedor: 0, lider_pesv: 0,
    supervisor_flota: 0, conductor: 0, gestor_impuestos: 0, mensajero: 0, financiera: 0, cliente: 0,
  },
  activos: 2,
  inactivos: 0,
};

const json = (body: unknown, status = 200) => ({
  status, contentType: 'application/json', body: JSON.stringify(body),
});

test.describe('Usuarios — baja lógica (HU #12089)', () => {
  test('lista en alta no pide bajas y no muestra chip «Dado de baja»', async ({ page }) => {
    const pedidos = mockListado(page, ({ soloBajas, incluirBajas }) => {
      if (soloBajas) return [BAJA];
      if (incluirBajas) return [VIVO, BAJA];
      return [VIVO];
    });

    await loginAs(page, ADMIN_USER);
    await page.goto('/users');

    await expect(page.getByRole('table').getByText('cumple')).toBeVisible();
    await expect(page.getByRole('table').getByText('Dado de baja')).toHaveCount(0);
    // Alternativa A: Desactivar y Dar de baja viven en el ⋮ de la fila.
    await page.getByRole('button', { name: 'Acciones de Carlos Cumplimiento' }).click();
    await expect(page.getByRole('menuitem', { name: 'Dar de baja' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Desactivar' })).toBeVisible();

    const ultimo = pedidos.at(-1) ?? '';
    expect(ultimo).not.toMatch(/soloBajas=/);
    expect(ultimo).not.toMatch(/incluirBajas=/);
  });

  test('filtro «Dados de baja» pide soloBajas y muestra chip + Reactivar', async ({ page }) => {
    const pedidos = mockListado(page, ({ soloBajas }) => (soloBajas ? [BAJA] : [VIVO]));

    await loginAs(page, ADMIN_USER);
    await page.goto('/users');
    await expect(page.getByRole('table').getByText('cumple')).toBeVisible();

    await page.getByLabel('Vista').selectOption('dados_de_baja');

    await expect(page.getByRole('table').getByText('baja_u')).toBeVisible();
    await expect(page.getByRole('table').getByText('Dado de baja')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reactivar a Baja Uno' })).toHaveAttribute('data-variante', 'secundario');
    // Dada de baja: solo «Reactivar», sin ⋮ (ninguna otra acción aplica).
    await expect(page.getByRole('button', { name: /^Acciones de/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Editar/ })).toHaveCount(0);

    expect(pedidos.some((u) => u.includes('soloBajas=true'))).toBe(true);
  });

  test('Reactivar llama POST /users/:id/reactivar y recarga en alta', async ({ page }) => {
    let reactivarUrl: string | null = null;
    let dadoDeBaja = true;

    mockListado(page, () => (dadoDeBaja ? [BAJA] : [VIVO]));

    await page.route(/\/api\/users\/\d+\/reactivar$/, async (route) => {
      if (route.request().method() !== 'POST') return route.fulfill(json({}, 405));
      reactivarUrl = route.request().url();
      dadoDeBaja = false;
      return route.fulfill(json({ ...BAJA, deletedAt: null }));
    });

    await loginAs(page, ADMIN_USER);
    await page.goto('/users');
    await page.getByLabel('Vista').selectOption('dados_de_baja');
    await page.getByRole('button', { name: 'Reactivar a Baja Uno' }).click();

    // D4: confirma en `FlitModal` (ya no `confirm()`); no destructiva → foco inicial en la primaria.
    const dialogo = page.getByRole('dialog', { name: 'Reactivar a Baja Uno' });
    await expect(dialogo.getByText('Baja Uno volverá a la vista «En alta» y podrá iniciar sesión.')).toBeVisible();
    const primaria = dialogo.getByRole('button', { name: 'Reactivar', exact: true });
    await expect(primaria).toBeFocused();
    expect(reactivarUrl).toBeNull();
    await primaria.click();

    await expect.poll(() => reactivarUrl).toMatch(/\/api\/users\/3\/reactivar/);
    await expect(page.getByText('Baja Uno quedó reactivado')).toBeVisible();
    await expect(dialogo).toHaveCount(0);
    await page.getByLabel('Vista').selectOption('en_alta');
    await expect(page.getByRole('table').getByText('cumple')).toBeVisible();
  });

  test('vacío con filtro bajas muestra mensaje específico', async ({ page }) => {
    mockListado(page, ({ soloBajas }) => (soloBajas ? [] : [VIVO]));

    await loginAs(page, ADMIN_USER);
    await page.goto('/users');
    await page.getByLabel('Vista').selectOption('dados_de_baja');

    await expect(page.getByText('Nadie dado de baja')).toBeVisible();
  });
});

// ── Épica #14706, alternativa A: «Editar» + ⋮ y confirmaciones en `FlitModal` ─────────────────────
// UX `docs/ux/usuarios-acciones-fila.md` §3.2–§3.5.

const PROPIO = usuario({ id: ADMIN_USER.id, username: 'admin', name: 'Admin', role: 'admin' });

test.describe('Usuarios — acciones de fila (Épica #14706, alternativa A)', () => {
  test('el ⋮ lista las opciones en orden, se maneja con teclado y Esc devuelve el foco al ⋮', async ({ page }) => {
    mockListado(page, () => [VIVO]);
    await loginAs(page, ADMIN_USER);
    await page.goto('/users');

    const fila = page.getByRole('table').getByRole('row', { name: /cumple/ });
    await expect(fila.getByRole('button', { name: 'Editar cumple', exact: true })).toHaveAttribute('data-variante', 'secundario');
    const kebab = fila.getByRole('button', { name: 'Acciones de Carlos Cumplimiento' });
    await expect(kebab).toHaveAttribute('aria-expanded', 'false');

    await kebab.focus();
    await page.keyboard.press('Enter');
    const menu = page.getByRole('menu', { name: 'Acciones de Carlos Cumplimiento' });
    await expect(menu).toBeVisible();
    await expect(kebab).toHaveAttribute('aria-expanded', 'true');
    await expect(menu.getByRole('menuitem')).toHaveText(['Cambiar contraseña', 'Gestionar MFA', 'Desactivar', 'Dar de baja']);
    // Un solo divisor, justo antes de «Dar de baja» (único ítem en tinta de peligro).
    await expect(menu.getByRole('separator')).toHaveCount(1);

    const items = menu.getByRole('menuitem');
    await expect(items.nth(0)).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(items.nth(1)).toBeFocused();
    await page.keyboard.press('End');
    await expect(items.nth(3)).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(items.nth(0)).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(kebab).toBeFocused();
  });

  test('Desactivar abre D1 con foco en Cancelar; el error va en línea y el reintento confirma, recarga y enfoca la lista', async ({ page }) => {
    let activo = true;
    let toggles = 0;
    mockListado(page, () => [{ ...VIVO, active: activo }]);
    await page.route(/\/api\/users\/2\/toggle$/, (route) => {
      toggles += 1;
      if (toggles === 1) return route.fulfill(json({ error: 'fallo' }, 500));
      activo = false;
      return route.fulfill(json({ ...VIVO, active: false }));
    });
    await loginAs(page, ADMIN_USER);
    await page.goto('/users');

    const kebab = page.getByRole('button', { name: 'Acciones de Carlos Cumplimiento' });
    await kebab.click();
    await page.getByRole('menuitem', { name: 'Desactivar' }).click();

    const dialogo = page.getByRole('dialog', { name: 'Desactivar a Carlos Cumplimiento' });
    await expect(dialogo.getByText('Carlos Cumplimiento no podrá iniciar sesión mientras esté inactivo.', { exact: false })).toBeVisible();
    await expect(dialogo.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    await expect(dialogo.getByRole('button', { name: 'Desactivar', exact: true })).toHaveAttribute('data-variante', 'alerta');

    // Cancelar no llama al API y devuelve el foco al ⋮.
    await dialogo.getByRole('button', { name: 'Cancelar' }).click();
    await expect(dialogo).toHaveCount(0);
    await expect(kebab).toBeFocused();
    expect(toggles).toBe(0);

    await kebab.click();
    await page.getByRole('menuitem', { name: 'Desactivar' }).click();
    await dialogo.getByRole('button', { name: 'Desactivar', exact: true }).click();
    await expect(dialogo.getByRole('alert')).toContainText('No se pudo desactivar a Carlos Cumplimiento. Inténtelo de nuevo.');
    await expect(dialogo).toBeVisible();
    const primaria = dialogo.getByRole('button', { name: 'Desactivar', exact: true });
    await expect(primaria).toBeEnabled();

    await primaria.click();
    await expect(page.getByText('Carlos Cumplimiento quedó inactivo')).toBeVisible();
    await expect(dialogo).toHaveCount(0);
    expect(toggles).toBe(2);
    await expect(page.getByRole('heading', { name: 'Lista de usuarios' })).toBeFocused();
    // Recargada: ahora ofrece «Activar» y no «Desactivar».
    await page.getByRole('button', { name: 'Acciones de Carlos Cumplimiento' }).click();
    await expect(page.getByRole('menuitem', { name: 'Activar' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Desactivar' })).toHaveCount(0);
  });

  test('Dar de baja abre D3 y confirma con DELETE', async ({ page }) => {
    let borrado: string | null = null;
    mockListado(page, () => (borrado ? [] : [VIVO]));
    await page.route(/\/api\/users\/2$/, (route) => {
      if (route.request().method() !== 'DELETE') return route.fulfill(json({}, 405));
      borrado = route.request().url();
      return route.fulfill(json({ ok: true }));
    });
    await loginAs(page, ADMIN_USER);
    await page.goto('/users');

    await page.getByRole('button', { name: 'Acciones de Carlos Cumplimiento' }).click();
    await page.getByRole('menuitem', { name: 'Dar de baja' }).click();
    const dialogo = page.getByRole('dialog', { name: 'Dar de baja a Carlos Cumplimiento' });
    await expect(dialogo.getByText('Su historial se conserva.', { exact: false })).toBeVisible();
    await expect(dialogo.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    await dialogo.getByRole('button', { name: 'Dar de baja', exact: true }).click();

    await expect.poll(() => borrado).toMatch(/\/api\/users\/2$/);
    await expect(page.getByText('Carlos Cumplimiento quedó dado de baja')).toBeVisible();
  });

  test('fila propia: Desactivar y Dar de baja deshabilitados con su motivo; no abren confirmación', async ({ page }) => {
    mockListado(page, () => [PROPIO, VIVO]);
    await loginAs(page, ADMIN_USER);
    await page.goto('/users');

    await page.getByRole('button', { name: 'Acciones de Admin' }).click();
    const menu = page.getByRole('menu', { name: 'Acciones de Admin' });
    const desactivar = menu.getByRole('menuitem', { name: 'Desactivar' });
    const baja = menu.getByRole('menuitem', { name: 'Dar de baja' });
    await expect(desactivar).toHaveAttribute('aria-disabled', 'true');
    await expect(baja).toHaveAttribute('aria-disabled', 'true');
    await expect(desactivar).toHaveAccessibleDescription('No puede desactivar su propia cuenta.');
    await expect(baja).toHaveAccessibleDescription('No puede dar de baja su propia cuenta.');
    await expect(menu.getByText('No puede desactivar su propia cuenta.')).toBeVisible();
    // «Gestionar MFA» y «Cambiar contraseña» siguen disponibles en la fila propia.
    await expect(menu.getByRole('menuitem', { name: 'Gestionar MFA' })).not.toHaveAttribute('aria-disabled', 'true');

    // `aria-disabled` (no `disabled`): se alcanza con las flechas, pero Enter no la elige.
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(desactivar).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});

/**
 * Mock del listado + resumen. `pedidos` guarda URLs del GET listado para afirmar la query.
 * Rutas más específicas (`/resumen`, `/reactivar`) se registran después del catch-all.
 */
function mockListado(
  page: Page,
  filas: (q: { soloBajas: boolean; incluirBajas: boolean }) => Fila[],
): string[] {
  const pedidos: string[] = [];
  page.route(/\/api\/users(\?.*)?$/, (route) => {
    if (route.request().method() !== 'GET') return route.fulfill(json({}, 405));
    const url = route.request().url();
    pedidos.push(url);
    const sp = new URL(url).searchParams;
    const body = filas({
      soloBajas: sp.get('soloBajas') === 'true',
      incluirBajas: sp.get('incluirBajas') === 'true',
    });
    return route.fulfill({
      ...json(body),
      headers: { 'content-type': 'application/json', 'X-Total-Count': String(body.length) },
    });
  });
  page.route(/\/api\/users\/resumen$/, (route) => route.fulfill(json(RESUMEN)));
  return pedidos;
}

// ── Gate QA B (max), Épica #14706: huecos de la matriz AC→TC de `usuarios-acciones-fila.md` §3.2–§3.5 ──

const INACTIVO = usuario({ id: 4, username: 'inact', name: 'Ines Inactiva', active: false });

test.describe('Usuarios — confirmaciones D2, estado en curso y Cambiar contraseña (Épica #14706)', () => {
  test('Activar abre D2 con los textos literales y foco en la primaria; confirma, avisa y enfoca la lista', async ({ page }) => {
    let activo = false;
    let toggles = 0;
    mockListado(page, () => [{ ...INACTIVO, active: activo }]);
    await page.route(/\/api\/users\/4\/toggle$/, (route) => {
      toggles += 1;
      activo = true;
      return route.fulfill(json({ ...INACTIVO, active: true }));
    });
    await loginAs(page, ADMIN_USER);
    await page.goto('/users');

    await page.getByRole('button', { name: 'Acciones de Ines Inactiva' }).click();
    const menu = page.getByRole('menu', { name: 'Acciones de Ines Inactiva' });
    // Activar y Desactivar nunca juntos.
    await expect(menu.getByRole('menuitem')).toHaveText(['Cambiar contraseña', 'Gestionar MFA', 'Activar', 'Dar de baja']);
    await menu.getByRole('menuitem', { name: 'Activar' }).click();

    const dialogo = page.getByRole('dialog', { name: 'Activar a Ines Inactiva' });
    await expect(dialogo.getByText('Ines Inactiva podrá volver a iniciar sesión con su usuario y su contraseña actuales.', { exact: true })).toBeVisible();
    const primaria = dialogo.getByRole('button', { name: 'Activar', exact: true });
    await expect(primaria).toBeFocused();
    await expect(primaria).toHaveAttribute('data-variante', 'confirmar');
    expect(toggles).toBe(0);

    await primaria.click();
    await expect(page.getByText('Ines Inactiva quedó activo')).toBeVisible();
    await expect(dialogo).toHaveCount(0);
    expect(toggles).toBe(1);
    await expect(page.getByRole('heading', { name: 'Lista de usuarios' })).toBeFocused();
  });

  test('acción en curso: «Dando de baja…» con aria-busy, Cancelar deshabilitado y Esc no cierra; al responder se cierra', async ({ page }) => {
    let soltar: () => void = () => {};
    const respuesta = new Promise<void>((r) => { soltar = r; });
    let borrados = 0;
    mockListado(page, () => (borrados > 0 ? [] : [VIVO]));
    await page.route(/\/api\/users\/2$/, async (route) => {
      if (route.request().method() !== 'DELETE') return route.fulfill(json({}, 405));
      await respuesta;
      borrados += 1;
      return route.fulfill(json({ ok: true }));
    });
    await loginAs(page, ADMIN_USER);
    await page.goto('/users');

    await page.getByRole('button', { name: 'Acciones de Carlos Cumplimiento' }).click();
    await page.getByRole('menuitem', { name: 'Dar de baja' }).click();
    const dialogo = page.getByRole('dialog', { name: 'Dar de baja a Carlos Cumplimiento' });
    await expect(dialogo.getByText(
      'Carlos Cumplimiento dejará de poder iniciar sesión y saldrá de la vista «En alta». Su historial se conserva. Puede reactivarlo desde la vista «Dados de baja».',
      { exact: true },
    )).toBeVisible();
    await expect(dialogo.getByRole('button', { name: 'Dar de baja', exact: true })).toHaveAttribute('data-variante', 'alerta');
    await dialogo.getByRole('button', { name: 'Dar de baja', exact: true }).click();

    const enCurso = dialogo.getByRole('button', { name: 'Dando de baja…', exact: true });
    await expect(enCurso).toHaveAttribute('aria-busy', 'true');
    await expect(enCurso).toBeDisabled();
    await expect(dialogo.getByRole('button', { name: 'Cancelar' })).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(dialogo).toBeVisible();

    soltar();
    await expect(page.getByText('Carlos Cumplimiento quedó dado de baja')).toBeVisible();
    await expect(dialogo).toHaveCount(0);
    expect(borrados).toBe(1);
  });

  test('«Cambiar contraseña» del ⋮ abre el modal «Contraseña — {usuario}»', async ({ page }) => {
    mockListado(page, () => [VIVO]);
    await loginAs(page, ADMIN_USER);
    await page.goto('/users');

    await page.getByRole('button', { name: 'Acciones de Carlos Cumplimiento' }).click();
    await page.getByRole('menuitem', { name: 'Cambiar contraseña' }).click();
    await expect(page.getByRole('dialog', { name: 'Contraseña — cumple' })).toBeVisible();
  });
});
