import type { Page, Route } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { loginAs, ADMIN_USER } from '../helpers/auth';

// Épica #14713 — resultado de la reconciliación al cambiar la modalidad de un organismo (Tránsito → Organismos →
// Editar › Autogestión) o la autogestión de una compañía (Clientes → Editar). Diseño: docs/diseno/
// epica-14713-arranque-por-modalidad.md («Delta de ejecución por volumen», «Copy»). API mockeada:
//   · retiro inmediato (viene en la respuesta del guardado);
//   · arranque por lotes: en curso → sondeo cada 3 s → terminado; reabrir muestra el en curso; cancelado;
//     reintentando; error de la consulta con «Reintentar»;
//   · compañía: toast con el resumen (en lugar de «Cambios guardados.») y aviso del arranque al abrir.

type Arranque = {
  id: string; concepto: 'impuesto' | 'soat'; estado: 'en_curso' | 'terminado' | 'cancelado';
  revisados: number; creados: number; bloqueados: number; fallidos: number; reintentando: boolean;
  creadoEn: string; terminadoEn: string | null;
};
const arranque = (o: Partial<Arranque>): Arranque => ({
  id: 'arr-1', concepto: 'impuesto', estado: 'en_curso', revisados: 0, creados: 0, bloqueados: 0, fallidos: 0,
  reintentando: false, creadoEn: '2026-12-03T10:00:00.000Z', terminadoEn: null, ...o,
});

const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

/**
 * GET …/(organismos/:codigo|companias/:id)/reconciliaciones: cada llamada consume la siguiente respuesta de la cola y la última se repite. `poner` cambia
 * la cola a mitad del test (el montaje en desarrollo consulta dos veces por StrictMode: contar llamadas no sirve).
 */
async function mockArranques(page: Page, inicial: Array<Arranque[] | 500>) {
  const consultas: string[] = [];
  let cola = [...inicial];
  await page.route(/\/api\/flito\/parametrizacion\/(organismos\/[^/]+|companias\/\d+)\/reconciliaciones$/, (route) => {
    consultas.push(new URL(route.request().url()).pathname);
    const r = cola.length > 1 ? cola.shift()! : cola[0];
    return r === 500 ? json(route, 500, { error: 'detalle interno del servidor' }) : json(route, 200, r);
  });
  return { consultas, poner: (nueva: Array<Arranque[] | 500>) => { cola = [...nueva]; } };
}

// ───────────────────────────── Organismo ─────────────────────────────

const ORG_CONFIG = [{ codigo: '05001', nombre: 'STRIA TTEyTTO MEDELLIN', ciudad: 'Medellín', alias: null, logoUrl: null, activo: true, userCount: 1, updatedAt: null }];
const flitoOrg = (modalidadVigente: string) => [{
  codigo: '05001', nombre: 'STRIA TTEyTTO MEDELLIN', alias: null, activo: true,
  modalidadVigente, umbralOcr: 0.8, slaHoras: 48, diferenciaValorActiva: false, tramitesRetenidos: 0,
}];

async function abrirOrganismo(page: Page, modalidad: string, reconciliacion?: unknown) {
  const posts: unknown[] = [];
  await page.route('**/api/transito/organismos-config', (route) => json(route, 200, ORG_CONFIG));
  await page.route(/\/api\/flito\/parametrizacion\/organismos(\?|$)/, (route) => json(route, 200, flitoOrg(modalidad)));
  // La respuesta del guardado devuelve la vigente nueva (la que se mandó), como la API real.
  await page.route(/\/api\/flito\/parametrizacion\/organismos\/05001\/modalidad$/, (route) => {
    const body = route.request().postDataJSON() as { modalidad: string };
    posts.push(body);
    return json(route, 200, { ...flitoOrg(body.modalidad)[0], reconciliacion });
  });
  // Historial de vigencias: la inicial más una por cada cambio guardado, la más reciente primero y la única abierta.
  await page.route(/\/api\/flito\/parametrizacion\/organismos\/05001\/vigencias$/, (route) => {
    const modalidades = [modalidad, ...posts.map((p) => (p as { modalidad: string }).modalidad)];
    return json(route, 200, modalidades.map((m, i) => ({
      id: `vig-${i}`, modalidad: m, desde: '2026-12-03T10:00:00.000Z',
      hasta: i === modalidades.length - 1 ? null : '2026-12-03T10:00:00.000Z',
      motivo: null, actorNombre: null, creadoEn: '2026-12-03T10:00:00.000Z',
    })).reverse());
  });
  await loginAs(page, ADMIN_USER);
  await page.goto('/transito/organismos');
  await page.getByRole('button', { name: 'Editar' }).first().click();
  await page.getByRole('button', { name: 'Autogestión' }).click();
  const modal = page.getByRole('dialog');
  await expect(modal.getByText(/Modalidad de gestión/i)).toBeVisible();
  return { modal, posts };
}

async function cambiarModalidad(page: Page, a: string) {
  const modal = page.getByRole('dialog');
  await modal.getByRole('combobox', { name: 'Modalidad' }).selectOption(a);
  await modal.getByLabel(/Motivo del cambio/).fill('Cambio pedido por la secretaría');
  await modal.getByRole('button', { name: 'Cambiar modalidad' }).click();
}

test.describe('Épica #14713 — reconciliación al cambiar la modalidad del organismo', () => {
  test('pasar a autogestionado: el retiro sale de inmediato, con lo conservado y sin partes en 0', async ({ page }) => {
    await mockArranques(page, [[]]);
    const { modal, posts } = await abrirOrganismo(page, 'requiere_gestion', {
      retiros: [{ concepto: 'impuesto', revisados: 5, borrados: 3, conservados: { conDatos: 1, excepcion: 1, compartido: 0 } }],
      arranques: [],
    });
    await expect(modal.getByTestId('aviso-reconciliacion')).toHaveCount(0);
    await cambiarModalidad(page, 'autogestionado');
    expect(posts).toEqual([{ modalidad: 'autogestionado', motivo: 'Cambio pedido por la secretaría' }]);
    const aviso = modal.getByRole('status').filter({ hasText: 'Se retiraron' });
    await expect(aviso).toHaveText('Se retiraron 3 impuestos pendientes sin gestión. Se conservaron 2: 1 con documentos o datos cargados, 1 con excepción o gestión de Operaciones.');
    await expect(aviso).not.toContainText('compartido');
    // El modal sigue abierto y el motivo se limpia: el mismo cambio no se manda dos veces.
    await expect(modal.getByRole('button', { name: 'Cambiar modalidad' })).toBeDisabled();
  });

  test('tras el cambio el diálogo toma la vigente nueva: recarga el historial y deja revertir sin cerrarse', async ({ page }) => {
    await mockArranques(page, [[]]);
    const { modal, posts } = await abrirOrganismo(page, 'requiere_gestion', { retiros: [], arranques: [] });
    const historial = modal.getByRole('list', { name: 'Historial de vigencias' });
    await expect(historial.getByRole('listitem')).toHaveCount(1);
    await expect(historial.getByRole('listitem').first()).toContainText('Requiere gestión FLITO');

    await cambiarModalidad(page, 'autogestionado');
    await expect(historial.getByRole('listitem')).toHaveCount(2);
    await expect(historial.getByRole('listitem').first()).toContainText('Autogestionado por el organismo');
    await expect(historial.getByRole('listitem').first()).toContainText('vigente');

    // Volver a la modalidad anterior: el botón compara contra la vigente nueva, no contra la de la apertura.
    const boton = modal.getByRole('button', { name: 'Cambiar modalidad' });
    await modal.getByRole('combobox', { name: 'Modalidad' }).selectOption('requiere_gestion');
    await modal.getByLabel(/Motivo del cambio/).fill('Reversión pedida por la secretaría');
    await expect(boton).toBeEnabled();
    await boton.click();
    expect(posts).toEqual([
      { modalidad: 'autogestionado', motivo: 'Cambio pedido por la secretaría' },
      { modalidad: 'requiere_gestion', motivo: 'Reversión pedida por la secretaría' },
    ]);
    await expect(historial.getByRole('listitem')).toHaveCount(3);
    await expect(historial.getByRole('listitem').first()).toContainText('Requiere gestión FLITO');
    await expect(modal).toBeVisible();
    await expect(boton).toBeDisabled();
  });

  test('pasar a requiere gestión: el arranque en curso se sondea cada 3 s hasta terminar y deja de consultar', async ({ page }) => {
    const { consultas, poner } = await mockArranques(page, [[]]);
    const { modal } = await abrirOrganismo(page, 'autogestionado', { retiros: [], arranques: [arranque({})] });
    await expect(modal.getByTestId('aviso-reconciliacion')).toHaveCount(0);
    poner([
      [arranque({ revisados: 200, creados: 12 })],
      [arranque({ estado: 'terminado', revisados: 450, creados: 30, bloqueados: 5, terminadoEn: '2026-12-03T10:01:00.000Z' })],
    ]);
    await cambiarModalidad(page, 'requiere_gestion');
    await expect(modal.getByRole('status').filter({ hasText: 'Arrancando' })).toHaveText(
      'Arrancando impuestos en los trámites de este año: 200 revisados, 12 creados hasta ahora. Puedes cerrar esta ventana; el proceso sigue.');
    await expect(modal.getByRole('status').filter({ hasText: 'Listo:' })).toHaveText(
      'Listo: se crearon 30 impuestos pendientes en trámites de este año. 5 no se crearon porque el vehículo ya tiene el impuesto del año solicitado o pagado. 415 no cumplían las condiciones de arranque.',
      { timeout: 8_000 });
    await expect(modal.getByText(/Arrancando/)).toHaveCount(0);
    expect(consultas[0]).toBe('/api/flito/parametrizacion/organismos/05001/reconciliaciones');
    const tras = consultas.length;
    await page.waitForTimeout(3_500);
    expect(consultas.length).toBe(tras);
  });

  test('al reabrir muestra el arranque en curso (no el último terminado) y avisa del reintento', async ({ page }) => {
    await mockArranques(page, [[
      arranque({ id: 'viejo', estado: 'terminado', revisados: 9, creados: 9, creadoEn: '2026-12-01T10:00:00.000Z', terminadoEn: '2026-12-01T10:05:00.000Z' }),
      arranque({ id: 'nuevo', revisados: 40, creados: 0, reintentando: true }),
    ]]);
    const { modal } = await abrirOrganismo(page, 'requiere_gestion');
    const aviso = modal.getByTestId('aviso-reconciliacion');
    await expect(aviso.getByRole('alert')).toHaveText(
      'Arrancando impuestos en los trámites de este año: 40 revisados hasta ahora. Puedes cerrar esta ventana; el proceso sigue. Hubo un problema al procesar; se está reintentando.');
    await expect(aviso.getByText(/Listo:/)).toHaveCount(0);
  });

  test('arranque cancelado: explica que se detuvo y que lo creado se retiró', async ({ page }) => {
    await mockArranques(page, [[arranque({ estado: 'cancelado', revisados: 10, creados: 3, terminadoEn: '2026-12-03T10:02:00.000Z' })]]);
    const { modal } = await abrirOrganismo(page, 'autogestionado');
    await expect(modal.getByRole('status').filter({ hasText: 'Se detuvo' })).toHaveText(
      'Se detuvo el arranque de impuestos porque la configuración volvió a autogestionado. Lo que alcanzó a crearse se retiró en ese cambio.');
  });

  test('si la consulta falla: aviso sin el error crudo y «Reintentar» la repite', async ({ page }) => {
    const { poner } = await mockArranques(page, [500]);
    const { modal } = await abrirOrganismo(page, 'requiere_gestion');
    const error = modal.getByRole('alert').filter({ hasText: 'No se pudo consultar el avance del arranque.' });
    await expect(error).toBeVisible();
    await expect(page.getByText('detalle interno del servidor')).toHaveCount(0);
    poner([[arranque({ estado: 'terminado', revisados: 0, terminadoEn: '2026-12-03T10:02:00.000Z' })]]);
    await error.getByRole('button', { name: 'Reintentar' }).click();
    await expect(modal.getByRole('status').filter({ hasText: 'No había trámites' })).toHaveText('No había trámites de este año a los que aplicar el cambio.');
    await expect(error).toHaveCount(0);
  });
});

// ───────────────────────────── Compañía ─────────────────────────────

const cliente = (id: number, name: string) => ({
  id, name, document: `9001${id}`, documentType: 'NIT', phone: '3000000000', email: null, address: null, city: 'Medellín',
  active: true, soatAutogestionable: false, impuestosAutogestionable: true, logisticaAutogestionable: true,
  gestorSoatSinTramite: null, proveedorLogisticaId: null, proveedorLogisticaNombre: null,
});

async function abrirCompania(page: Page, reconciliacion: unknown) {
  const patches: unknown[] = [];
  await page.route(/\/api\/clients(\?|$)/, (r) => json(r, 200, [cliente(7, 'Compañía Siete')]));
  await page.route(/\/api\/siigo\/clientes\/validacion\/detalle/, (r) => json(r, 200, { data: [] }));
  await page.route(/\/api\/flito\/parametrizacion\/companias\/\d+$/, (r) => {
    patches.push(r.request().postDataJSON());
    return json(r, 200, { id: 7, reconciliacion });
  });
  await page.route(/\/api\/flito\/parametrizacion\/proveedores\/selector/, (r) => json(r, 200, []));
  await loginAs(page, ADMIN_USER);
  await page.goto('/clients');
  await page.getByRole('button', { name: 'Editar Compañía Siete' }).click();
  const modal = page.getByRole('dialog', { name: 'Editar · Compañía Siete' });
  await expect(modal).toBeVisible();
  return { modal, patches };
}

test.describe('Épica #14713 — reconciliación al cambiar la autogestión de la compañía', () => {
  test('guardar: el toast resume el retiro y el arranque en lugar de «Cambios guardados.»', async ({ page }) => {
    await mockArranques(page, [[]]);
    const { modal, patches } = await abrirCompania(page, {
      retiros: [{ concepto: 'soat', revisados: 4, borrados: 4, conservados: { conDatos: 0, excepcion: 0, compartido: 0 } }],
      arranques: [arranque({})],
    });
    await modal.getByRole('switch', { name: 'FLITO gestiona SOAT de Compañía Siete' }).click();
    await modal.getByRole('switch', { name: 'FLITO gestiona Impuestos de Compañía Siete' }).click();
    await modal.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(modal).toBeHidden();
    expect(patches).toEqual([{ soatAutogestionable: true, impuestosAutogestionable: false }]);
    await expect(page.getByText('Se retiraron 4 SOAT pendientes sin gestión. Arrancando impuestos en los trámites de este año. Puedes cerrar esta ventana; el proceso sigue.')).toBeVisible();
    await expect(page.getByText('Cambios guardados.')).toHaveCount(0);
  });

  test('sin reconciliación (null) se mantiene «Cambios guardados.»', async ({ page }) => {
    await mockArranques(page, [[]]);
    const { modal } = await abrirCompania(page, null);
    await modal.getByRole('switch', { name: 'FLITO gestiona Impuestos de Compañía Siete' }).click();
    await modal.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page.getByText('Cambios guardados.')).toBeVisible();
  });

  test('al abrir la compañía muestra el arranque en curso de su ámbito', async ({ page }) => {
    const { consultas } = await mockArranques(page, [[arranque({ concepto: 'soat', revisados: 1, creados: 1 })]]);
    const { modal } = await abrirCompania(page, null);
    await expect(modal.getByRole('status').filter({ hasText: 'Arrancando' })).toHaveText(
      'Arrancando SOAT en los trámites de este año: 1 revisado, 1 creado hasta ahora. Puedes cerrar esta ventana; el proceso sigue.');
    expect(consultas[0]).toBe('/api/flito/parametrizacion/companias/7/reconciliaciones');
  });
});
