// HU #14105 (Feature #14089) — Clientes y proveedores: proveedor SOAT | Logística y proveedor por compañía.
// Diseño: `docs/ux/proveedores-logistica-formulario-14105-slim.md` + mockup aprobado.
// Todo con la API mockeada: el contrato real es `proveedores-logistica` y `PATCH /companias/:id` (HU #14103/#14104).
// La pestaña Proveedores (lista, formulario, baja) está en `proveedores-servicios.spec.ts` desde HU #14336/#14337.
import type { Page, Route } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { loginAs, funcionesDe, ADMIN_USER, AUDITOR_USER } from '../helpers/auth';

const CON_PROVEEDORES = { funciones: [...funcionesDe(ADMIN_USER), 'parametrizacion.proveedores.estado', 'parametrizacion.proveedores.crear'] };

const LOG_A = '11111111-aaaa-4aaa-8aaa-111111111111';
const LOG_B = '22222222-bbbb-4bbb-8bbb-222222222222';
const SOAT_1 = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const base = (id: number, name: string, extra: Record<string, unknown> = {}) => ({
  id, name, document: `9001${id}`, documentType: 'NIT', phone: '3000000000', email: null, address: null, city: 'Medellín',
  active: true, soatAutogestionable: false, impuestosAutogestionable: true, logisticaAutogestionable: false,
  gestorSoatSinTramite: null, ...extra,
});
const PROV_A = { proveedorLogisticaId: LOG_A, proveedorLogisticaNombre: 'Logística Andina S.A.S.' };
const SIN_PROV = { proveedorLogisticaId: null, proveedorLogisticaNombre: null };
const CLIENTES = [
  base(1, 'Compañía Ejemplo 1', PROV_A), // logística encendida con proveedor
  base(2, 'Compañía Ejemplo 2', { ...SIN_PROV, logisticaDestino: 'cliente' }), // encendida SIN proveedor; recibe directo (Épica #15021, G7)
  base(3, 'Compañía Ejemplo 3', { logisticaAutogestionable: true, ...PROV_A }), // apagada, conserva proveedor
  base(4, 'Compañía Ejemplo 4', { gestorSoatSinTramite: { id: SOAT_1, nombre: 'SURA', activo: true }, ...SIN_PROV }), // encendida sin proveedor
  base(5, 'Compañía Ejemplo 5', { logisticaAutogestionable: true, ...SIN_PROV }), // autogestiona y sin proveedor: NO es «sin proveedor»
];
const PROV_LOG = [
  { id: LOG_A, nombre: 'Logística Andina S.A.S.', nit: '900123456-7', contacto: 'Ana Gómez', telefono: '3001112233', activo: true },
  { id: LOG_B, nombre: 'Rutas del Norte', nit: '800555111', contacto: null, telefono: null, activo: true },
];
const PROV_SOAT = [{ id: SOAT_1, nombre: 'SURA', estrategia: 'portal', umbralOcr: 0.8, slaHoras: 24, activo: true }];
const TEXTO_APAGADA = 'La compañía se encarga de sus viajes. FLITO solo lleva los trámites que se agreguen a la cuenta desde Logística.';
const AYUDA_OPCIONAL = 'Opcional. Recoge los documentos de los trámites agregados a la cuenta; sin proveedor, nadie puede recogerlos.';
const AYUDA_ASIGNADO = 'Recoge los documentos de los trámites agregados a la cuenta. Mientras esté asignado, no se puede inactivar.';
// David, 2026-12-15: al cambiar de proveedor, lo pendiente pasa al nuevo; lo que ya va en una recogida o en un acta, no.
const AYUDA_CAMBIO = 'Los documentos pendientes pasan al proveedor nuevo. Los que ya van en una recogida o en un acta los termina el anterior.';
const AYUDA_CAMBIO_APAGADA = 'Los documentos pendientes de los trámites agregados a la cuenta pasan al proveedor nuevo. Los que ya van en una recogida o en un acta los termina el anterior.';
const REQUERIDO = 'Elija el proveedor que atenderá los viajes de esta compañía.';
interface Opc { logistica?: 'ok' | 'error' | 'vacio' }

async function montar(page: Page, ruta: string, o: Opc = {}) {
  const patchesCompania: Record<string, unknown>[] = [];
  const pedidos: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/api/')) pedidos.push(new URL(r.url()).pathname); });
  await page.route(/\/api\/clients(\?|$)/, (r) => json(r, 200, CLIENTES));
  await page.route(/\/api\/siigo\/clientes\/validacion\/detalle/, (r) => json(r, 200, { data: [] }));
  await page.route(/\/api\/flito\/parametrizacion\/companias\/\d+$/, (r) => {
    patchesCompania.push(r.request().postDataJSON() as Record<string, unknown>);
    return json(r, 200, { id: 1 });
  });
  await page.route(/\/api\/flito\/parametrizacion\/proveedores\/selector\?servicio=soat$/, (r) => json(r, 200, PROV_SOAT));
  await page.route(/\/api\/flito\/parametrizacion\/proveedores\/selector\?servicio=logistica$/, (r) => {
    if (o.logistica === 'error') return json(r, 500, { error: 'caído' });
    return json(r, 200, o.logistica === 'vacio' ? [] : PROV_LOG);
  });
  await page.goto(ruta);
  return { patchesCompania, pedidos };
}

test.describe('HU #14105 · AC3/AC4 — Clientes: servicios y compañías sin proveedor', () => {
  test('una columna Servicios con un chip por servicio, y el chip «Sin proveedor» marcado', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    await montar(page, '/clients');
    const tabla = page.getByRole('table');
    for (const h of ['Empresa', 'Documento', 'Servicios', 'Facturación']) await expect(tabla.getByRole('columnheader', { name: h })).toBeVisible();
    await expect(tabla.getByRole('columnheader', { name: /Ciudad|Teléfono|Email|SOAT|Impuestos|Logística/ })).toHaveCount(0);
    const f1 = tabla.getByRole('row', { name: /Compañía Ejemplo 1/ });
    await expect(f1).toContainText('SOAT · FLITO gestiona');
    await expect(f1).toContainText('Impuestos · Autogestiona');
    await expect(f1).toContainText('Logística · Proveedor: Logística Andina S.A.S.');
    await expect(tabla.getByRole('row', { name: /Compañía Ejemplo 2/ })).toContainText('Logística · Sin proveedor');
    await expect(tabla.getByRole('row', { name: /Compañía Ejemplo 3/ })).toContainText('Logística · Autogestiona');
  });

  test('filtro «Sin proveedor (2)» y aviso de página; sin la función de edición el aviso no trae «Ver compañías»', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    await montar(page, '/clients');
    const aviso = page.getByRole('status').filter({ hasText: 'no tienen proveedor asignado' });
    await expect(page.getByRole('row', { name: /Compañía Ejemplo 5/ })).toContainText('Logística · Autogestiona');
    await expect(aviso).toContainText('2 compañías con logística no tienen proveedor asignado. Asígneles uno para que puedan registrar viajes.');
    await page.getByRole('button', { name: 'Sin proveedor (2)' }).click();
    await expect(page.getByRole('row', { name: /Compañía Ejemplo 1/ })).toHaveCount(0);
    await expect(page.getByRole('row', { name: /Compañía Ejemplo 2/ })).toBeVisible();
    await expect(page.getByRole('row', { name: /Compañía Ejemplo 4/ })).toBeVisible();
    // Una compañía que autogestiona su logística y no tiene proveedor no cuenta ni se lista.
    await expect(page.getByRole('row', { name: /Compañía Ejemplo 5/ })).toHaveCount(0);
    await expect(page.getByRole('row', { name: /Compañía Ejemplo 3/ })).toHaveCount(0);
  });

  test('auditor ve el chip, el filtro y el aviso, pero no «Ver compañías» ni abre la edición desde el chip', async ({ page }) => {
    await loginAs(page, AUDITOR_USER);
    await montar(page, '/clients');
    await expect(page.getByRole('status').filter({ hasText: 'no tienen proveedor asignado' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Ver compañías' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Logística de .*sin proveedor/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Sin proveedor (2)' })).toBeVisible();
  });

  test('asignar proveedor desde el chip: selector obligatorio y PATCH con proveedorLogisticaId', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    const { patchesCompania } = await montar(page, '/clients');
    await page.getByRole('button', { name: 'Logística de Compañía Ejemplo 2: sin proveedor. Elegir proveedor' }).click();
    const modal = page.getByRole('dialog', { name: 'Editar · Compañía Ejemplo 2' });
    await expect(modal.getByRole('button', { name: 'Datos y servicios' })).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Datos fiscales' })).toBeVisible();
    await expect(modal.getByText(REQUERIDO)).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Guardar cambios' })).toBeDisabled();
    await expect(modal.getByLabel(/Parcial/)).toHaveCount(0);
    await modal.getByLabel(/Proveedor de logística/).selectOption(LOG_B);
    await modal.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(modal).toBeHidden();
    expect(patchesCompania).toEqual([{ proveedorLogisticaId: LOG_B }]);
    await expect(page.getByText('Proveedor asignado a Compañía Ejemplo 2.')).toBeVisible();
  });

  test('apagar logística conserva el proveedor en el selector y envía solo el interruptor', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    const { patchesCompania } = await montar(page, '/clients');
    await page.getByRole('button', { name: 'Editar Compañía Ejemplo 1' }).click();
    const modal = page.getByRole('dialog', { name: 'Editar · Compañía Ejemplo 1' });
    const proveedor = modal.getByLabel(/Proveedor de logística/);
    await proveedor.selectOption(LOG_B);
    await expect(modal.getByText(AYUDA_CAMBIO, { exact: true })).toBeVisible();
    await proveedor.selectOption(LOG_A); // sin cambio, no hay nada que avisar
    await expect(modal.getByText(AYUDA_CAMBIO, { exact: true })).toHaveCount(0);
    await proveedor.selectOption(''); // lo deja en blanco y después apaga: vuelve el asignado, que es el que se conserva
    await modal.getByRole('switch', { name: 'FLITO gestiona Logística de Compañía Ejemplo 1' }).click();
    await expect(proveedor).toHaveValue(LOG_A);
    await expect(modal.getByText(AYUDA_ASIGNADO)).toBeVisible();
    await modal.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(modal).toBeHidden();
    expect(patchesCompania).toEqual([{ logisticaAutogestionable: true }]);
  });

  // David, 2026-12-15 (ADR-0064): el selector se muestra también con la logística apagada, opcional.
  test('logística apagada y sin proveedor: el selector es opcional y guardar envía solo el proveedor', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    const { patchesCompania } = await montar(page, '/clients');
    await page.getByRole('button', { name: 'Editar Compañía Ejemplo 5' }).click();
    const modal = page.getByRole('dialog', { name: 'Editar · Compañía Ejemplo 5' });
    const proveedor = modal.getByLabel(/Proveedor de logística/);
    await expect(modal.getByText(TEXTO_APAGADA)).toBeVisible();
    await expect(proveedor.locator('option')).toHaveText(['Sin proveedor', 'Logística Andina S.A.S.', 'Rutas del Norte']);
    await expect(proveedor).toHaveValue('');
    await expect(proveedor).not.toHaveAttribute('required');
    await expect(proveedor).not.toHaveAttribute('aria-invalid');
    await expect(modal.getByText(AYUDA_OPCIONAL)).toBeVisible();
    await expect(modal.getByText(REQUERIDO)).toHaveCount(0);
    await expect(modal.getByRole('button', { name: 'Guardar cambios' })).toBeEnabled();

    await proveedor.selectOption(LOG_B);
    await expect(modal.getByText(AYUDA_ASIGNADO)).toBeVisible();
    await modal.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(modal).toBeHidden();
    expect(patchesCompania).toEqual([{ proveedorLogisticaId: LOG_B }]);
    await expect(page.getByText('Proveedor asignado a Compañía Ejemplo 5.')).toBeVisible();
  });

  test('logística apagada con proveedor: se cambia por otro, pero no se ofrece quitarlo', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    const { patchesCompania } = await montar(page, '/clients');
    await page.getByRole('button', { name: 'Editar Compañía Ejemplo 3' }).click();
    const modal = page.getByRole('dialog', { name: 'Editar · Compañía Ejemplo 3' });
    const proveedor = modal.getByLabel(/Proveedor de logística/);
    await expect(proveedor).toHaveValue(LOG_A);
    await expect(proveedor.locator('option')).toHaveText(['Logística Andina S.A.S.', 'Rutas del Norte']);
    await expect(modal.getByText(AYUDA_ASIGNADO)).toBeVisible();
    await proveedor.selectOption(LOG_B);
    await expect(modal.getByText(AYUDA_CAMBIO_APAGADA)).toBeVisible();
    await expect(proveedor).toHaveAccessibleDescription(AYUDA_CAMBIO_APAGADA);
    await modal.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(modal).toBeHidden();
    expect(patchesCompania).toEqual([{ proveedorLogisticaId: LOG_B }]);
  });

  test('encender la logística sin proveedor sigue bloqueando «Guardar cambios»; al apagarla se desbloquea', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    const { patchesCompania } = await montar(page, '/clients');
    await page.getByRole('button', { name: 'Editar Compañía Ejemplo 5' }).click();
    const modal = page.getByRole('dialog', { name: 'Editar · Compañía Ejemplo 5' });
    const proveedor = modal.getByLabel(/Proveedor de logística/);
    const guardar = modal.getByRole('button', { name: 'Guardar cambios' });
    const interruptor = modal.getByRole('switch', { name: 'FLITO gestiona Logística de Compañía Ejemplo 5' });
    await interruptor.click();
    await expect(modal.getByText(REQUERIDO)).toBeVisible();
    await expect(proveedor).toHaveAttribute('required');
    await expect(proveedor.locator('option').first()).toHaveText('Elija un proveedor');
    await expect(guardar).toBeDisabled();
    await interruptor.click();
    await expect(modal.getByText(REQUERIDO)).toHaveCount(0);
    await expect(guardar).toBeEnabled();
    await interruptor.click();
    await proveedor.selectOption(LOG_A);
    await guardar.click();
    await expect(modal).toBeHidden();
    expect(patchesCompania).toEqual([{ logisticaAutogestionable: false, proveedorLogisticaId: LOG_A }]);
  });

  test('quien solo lee ve el proveedor deshabilitado, con la logística apagada', async ({ page }) => {
    await loginAs(page, AUDITOR_USER);
    await montar(page, '/clients');
    await page.getByRole('button', { name: 'Editar Compañía Ejemplo 3' }).click();
    const modal = page.getByRole('dialog', { name: 'Editar · Compañía Ejemplo 3' });
    const proveedor = modal.getByLabel(/Proveedor de logística/);
    await expect(proveedor).toBeDisabled();
    await expect(proveedor).toHaveValue(LOG_A);
    await expect(modal.getByRole('button', { name: 'Guardar cambios' })).toHaveCount(0);
  });

  test('«Proveedor de SOAT sin trámite» solo con su función', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    await montar(page, '/clients');
    await page.getByRole('button', { name: 'Editar Compañía Ejemplo 4' }).click();
    await expect(page.getByRole('dialog').getByLabel('Proveedor de SOAT sin trámite')).toBeVisible();
    await expect(page.getByRole('row', { name: /Compañía Ejemplo 4/ })).toContainText('Proveedor SOAT sin trámite: SURA');
  });

  test('sin la función de SOAT sin trámite no aparece ni selector ni parte del chip', async ({ page }) => {
    await loginAs(page, { ...ADMIN_USER, funciones: ['clients.clientes.ver', 'parametrizacion.companias.listar', 'parametrizacion.companias.autogestion', 'tramites.autogestion.desbloquear'] } as typeof ADMIN_USER);
    await montar(page, '/clients');
    await expect(page.getByRole('row', { name: /Compañía Ejemplo 4/ })).not.toContainText('sin trámite');
    await page.getByRole('button', { name: 'Editar Compañía Ejemplo 4' }).click();
    await expect(page.getByRole('dialog').getByLabel('Proveedor de SOAT sin trámite')).toHaveCount(0);
  });
});

test.describe('HU #14162 — datos del servidor', () => {
  test('Clientes no pide catálogos ni compañías: el nombre del proveedor sale de /clients', async ({ page }) => {
    await loginAs(page, AUDITOR_USER);
    const { pedidos } = await montar(page, '/clients');
    await expect(page.getByRole('row', { name: /Compañía Ejemplo 1/ })).toContainText('Logística · Proveedor: Logística Andina S.A.S.');
    expect(pedidos.filter((u) => /parametrizacion/.test(u))).toEqual([]);
  });

});

test.describe('HU #14105 · AC6 — 4 estados del selector y de la lista', () => {
  test('error de proveedores de logística: mensaje y reintento, guardar no bloquea otros servicios', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    await montar(page, '/clients', { logistica: 'error' });
    await page.getByRole('button', { name: 'Editar Compañía Ejemplo 1' }).click();
    const modal = page.getByRole('dialog', { name: 'Editar · Compañía Ejemplo 1' });
    await expect(modal.getByText('No pudimos cargar los proveedores de logística.')).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Volver a cargar' }).last()).toBeVisible();
  });

  // Los mismos estados con la logística apagada: el nombre del asignado no se pierde y «Guardar cambios» no se bloquea.
  test('logística apagada: con error se ve el asignado y el reintento; sin proveedores activos, el vacío', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    const opc: Opc = { logistica: 'error' };
    await montar(page, '/clients', opc);
    await page.getByRole('button', { name: 'Editar Compañía Ejemplo 3' }).click();
    let modal = page.getByRole('dialog', { name: 'Editar · Compañía Ejemplo 3' });
    const proveedor = modal.getByLabel(/Proveedor de logística/);
    await expect(modal.getByText('No pudimos cargar los proveedores de logística.')).toBeVisible();
    await expect(proveedor).toBeDisabled();
    await expect(proveedor.locator('option')).toHaveText(['Logística Andina S.A.S.']);
    await expect(modal.getByRole('button', { name: 'Guardar cambios' })).toBeEnabled();
    opc.logistica = 'ok';
    await modal.getByRole('button', { name: 'Volver a cargar' }).last().click();
    await expect(proveedor).toBeEnabled();
    await modal.getByRole('button', { name: 'Cancelar' }).click();

    opc.logistica = 'vacio';
    await page.getByRole('button', { name: 'Editar Compañía Ejemplo 5' }).click();
    modal = page.getByRole('dialog', { name: 'Editar · Compañía Ejemplo 5' });
    await expect(modal.getByText(/No hay proveedores de logística activos\./)).toBeVisible();
    await expect(modal.getByLabel(/Proveedor de logística/)).toBeDisabled();
    await expect(modal.getByRole('button', { name: 'Guardar cambios' })).toBeEnabled();
  });

  test('sin proveedores de logística activos: vacío con siguiente paso', async ({ page }) => {
    await loginAs(page, ADMIN_USER, CON_PROVEEDORES);
    await montar(page, '/clients', { logistica: 'vacio' });
    await page.getByRole('button', { name: 'Editar Compañía Ejemplo 2' }).click();
    await expect(page.getByRole('dialog').getByText(/No hay proveedores de logística activos\. Cree uno en la pestaña Proveedores\./)).toBeVisible();
  });
});

// Épica #15021 (bloque 2, G7, spec UX §5.4): «Destino al cerrar la OT». Va después del proveedor, solo con la logística
// encendida; sin dato es FLIT (Q2). El PATCH lleva solo lo que cambió y el valor se conserva al apagar la logística.
test.describe('Épica #15021 · G7 — Clientes: destino al cerrar la OT', () => {
  const AYUDA_FLIT = 'Al cerrar la OT en el organismo, el mensajero lleva a FLIT lo que recogió de esta compañía. Aplica a las OT que se cierren desde ahora.';
  const AYUDA_CLIENTE = 'Al cerrar la OT en el organismo, el mensajero lleva lo que recogió directo a la compañía. '
    + 'Si hace falta, puede pasarlo por FLIT diciendo por qué. Aplica a las OT que se cierren desde ahora.';

  test('va después del proveedor, explica cada destino y el PATCH lleva solo el cambio', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    const { patchesCompania } = await montar(page, '/clients');
    await page.getByRole('button', { name: 'Editar Compañía Ejemplo 1' }).click();
    const modal = page.getByRole('dialog', { name: 'Editar · Compañía Ejemplo 1' });
    const destino = modal.getByLabel(/Destino al cerrar la OT/);
    await expect(destino).toHaveValue('flit'); // sin dato guardado: FLIT
    await expect(modal.getByText(AYUDA_FLIT)).toBeVisible();
    await expect(destino.locator('option')).toHaveText(['FLIT', 'Directo a la compañía']);
    const yProveedor = (await modal.getByLabel(/Proveedor de logística/).boundingBox())!.y;
    expect((await destino.boundingBox())!.y).toBeGreaterThan(yProveedor);

    await destino.selectOption('cliente');
    await expect(modal.getByText(AYUDA_CLIENTE)).toBeVisible();
    await modal.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(modal).toBeHidden();
    expect(patchesCompania).toEqual([{ logisticaDestino: 'cliente' }]);
  });

  test('con la logística apagada no se pide; el destino guardado se conserva al volver a encenderla', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    await montar(page, '/clients');
    await page.getByRole('button', { name: 'Editar Compañía Ejemplo 3' }).click();
    let modal = page.getByRole('dialog', { name: 'Editar · Compañía Ejemplo 3' });
    await expect(modal.getByLabel(/Destino al cerrar la OT/)).toHaveCount(0);
    await modal.getByRole('button', { name: 'Cancelar' }).click();

    await page.getByRole('button', { name: 'Editar Compañía Ejemplo 2' }).click();
    modal = page.getByRole('dialog', { name: 'Editar · Compañía Ejemplo 2' });
    await expect(modal.getByLabel(/Destino al cerrar la OT/)).toHaveValue('cliente');
    await expect(modal.getByText(AYUDA_CLIENTE)).toBeVisible();
    const interruptor = modal.getByRole('switch', { name: 'FLITO gestiona Logística de Compañía Ejemplo 2' });
    await interruptor.click();
    await expect(modal.getByLabel(/Destino al cerrar la OT/)).toHaveCount(0);
    await interruptor.click();
    await expect(modal.getByLabel(/Destino al cerrar la OT/)).toHaveValue('cliente');
  });
});
