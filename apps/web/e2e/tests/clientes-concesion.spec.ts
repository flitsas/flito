// Épica #14821 — bloque «Concesión» en la ficha del cliente (Clientes y proveedores). Backend mockeado.
// Diseño: `docs/ux/flito-clientes-concesion-14821-slim.md` («Revisión vigente»). API: `GET /api/flito/jerarquia/companias/:id`.
//
// Lo normal no se anuncia: independiente y cargando NO pintan nada (la ausencia del bloque es el estado vacío).
// Ni el rótulo «Cabeza de concesión» ni el tipo de FLIT 2 existen en la ficha.
import type { Page, Route } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { loginAs, ADMIN_USER } from '../helpers/auth';

const RE_CLIENTES = /\/api\/clients(\?|$)/;
const RE_JERARQUIA = /\/api\/flito\/jerarquia\/companias\/(\d+)$/;

const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const cliente = (id: number, name: string) => ({
  id, name, active: true, document: `9001${id}`, documentType: 'NIT', phone: null, email: null,
  address: null, city: 'Cali',
  soatAutogestionable: false, impuestosAutogestionable: false, logisticaAutogestionable: true,
  gestorSoatSinTramite: null, permisoSinTramiteSinEfecto: false,
});

const compania = (clienteId: number, nombre: string, nit: string | null, etiqueta = nombre) =>
  ({ clienteId, nombre, nit, tipoFlit2: 'CONCESIONARIO', etiqueta });

type Respuesta = { status: number; body: unknown } | 'abort';

/** Lista con un cliente por escenario; la ficha de concesión la decide `ficha(id)`. */
async function montar(page: Page, ficha: (id: number, intento: number) => Respuesta) {
  const intentos = new Map<number, number>();
  const pedidos: string[] = [];
  const patches: unknown[] = [];
  await page.route(RE_CLIENTES, (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    return json(route, 200, [
      cliente(1, 'Independiente S.A.S.'), cliente(2, 'Hija Uno S.A.S.'), cliente(3, 'Hija Pendiente S.A.S.'),
      cliente(4, 'Cabeza Tres S.A.S.'), cliente(5, 'Cabeza Vacia S.A.S.'), cliente(6, 'Cliente Caido S.A.S.'),
    ]);
  });
  await page.route(/\/api\/siigo\/clientes\/validacion\/detalle/, (route) => json(route, 200, { data: [] }));
  await page.route(/\/api\/flito\/parametrizacion\/proveedores\/selector\?servicio=/, (route) => json(route, 200, []));
  await page.route(/\/api\/flito\/parametrizacion\/companias\/\d+$/, (route) => {
    patches.push(route.request().postData());
    return json(route, 200, {});
  });
  await page.route(RE_JERARQUIA, (route) => {
    const id = Number(RE_JERARQUIA.exec(route.request().url())?.[1]);
    pedidos.push(route.request().url());
    const n = (intentos.get(id) ?? 0) + 1;
    intentos.set(id, n);
    const r = ficha(id, n);
    return r === 'abort' ? route.abort('failed') : json(route, r.status, r.body);
  });
  await page.goto('/clients');
  await expect(page.getByRole('button', { name: 'Editar Independiente S.A.S.' })).toBeVisible();
  return { pedidos, patches, intentos: (id: number) => intentos.get(id) ?? 0 };
}

const abrir = async (page: Page, nombre: string) => {
  await page.getByRole('button', { name: `Editar ${nombre}`, exact: true }).click();
  await expect(dialogo(page).getByRole('heading', { name: 'Servicios' })).toBeVisible();
};
const dialogo = (page: Page) => page.getByRole('dialog');
const bloque = (page: Page) => dialogo(page).getByTestId('concesion');

const INDEPENDIENTE = (id: number) => ({
  posicion: 'independiente', compania: compania(id, 'Independiente S.A.S.', '900.1'), etiqueta: 'Independiente S.A.S.',
  padre: null, padrePendiente: null, hijos: [],
});
const PADRE = compania(40, 'Concesiones del Valle S.A.S.', '900.555.111');
const HIJO = {
  posicion: 'hijo', compania: compania(2, 'Hija Uno S.A.S.', '900.222', 'Concesiones del Valle / Hija Uno'),
  etiqueta: 'Concesiones del Valle / Hija Uno', padre: PADRE, padrePendiente: null, hijos: [],
};
const HIJO_PENDIENTE = {
  posicion: 'hijo', compania: compania(3, 'Hija Pendiente S.A.S.', '900.333'), etiqueta: 'Hija Pendiente S.A.S.',
  padre: null, padrePendiente: { nombre: 'Matriz Futura S.A.S.', nit: '800.777.000' }, hijos: [],
};
const CABEZA = (hijos: ReturnType<typeof compania>[]) => ({
  posicion: 'cabeza', compania: compania(4, 'Cabeza Tres S.A.S.', '900.444'), etiqueta: 'Cabeza Tres S.A.S.',
  padre: null, padrePendiente: null, hijos,
});

const SIN_ROTULOS = async (page: Page) => {
  await expect(dialogo(page).getByText(/Cabeza de concesi/i)).toHaveCount(0);
  await expect(dialogo(page).getByText('CONCESIONARIO')).toHaveCount(0);
};

test.describe('Épica #14821 · Ficha del cliente — bloque «Concesión»', () => {
  test('independiente: el bloque no existe en el DOM y «Servicios» queda intacto', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    const m = await montar(page, (id) => ({ status: 200, body: INDEPENDIENTE(id) }));
    await abrir(page, 'Independiente S.A.S.');
    await expect.poll(() => m.intentos(1)).toBeGreaterThan(0);
    // Espera a que la carga termine: tras responder, sigue sin haber bloque.
    await page.waitForLoadState('networkidle');
    await expect(page.getByTestId('concesion')).toHaveCount(0);
    await expect(dialogo(page).getByRole('heading', { name: 'Concesión' })).toHaveCount(0);
    await expect(dialogo(page).getByRole('heading', { name: 'Servicios' })).toBeVisible();
    await expect(dialogo(page).getByRole('button', { name: 'Guardar cambios' })).toBeEnabled();
    expect(m.pedidos[0]).toMatch(/\/api\/flito\/jerarquia\/companias\/1$/);
  });

  test('cargando: no se pinta nada (ni texto ni girador)', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    let soltar: () => void = () => {};
    const espera = new Promise<void>((r) => { soltar = r; });
    await page.route(RE_JERARQUIA, async (route) => { await espera; await json(route, 200, HIJO); });
    await page.route(RE_CLIENTES, (route) => json(route, 200, [cliente(2, 'Hija Uno S.A.S.')]));
    await page.route(/\/api\/siigo\/clientes\/validacion\/detalle/, (route) => json(route, 200, { data: [] }));
    await page.route(/\/api\/flito\/parametrizacion\/proveedores\/selector\?servicio=/, (route) => json(route, 200, []));
    await page.goto('/clients');
    await page.getByRole('button', { name: 'Editar Hija Uno S.A.S.', exact: true }).click();
    await expect(dialogo(page).getByRole('heading', { name: 'Servicios' })).toBeVisible();
    await expect(page.getByTestId('concesion')).toHaveCount(0);
    await expect(dialogo(page).getByText(/Cargando concesi/i)).toHaveCount(0);
    soltar();
    await expect(bloque(page)).toBeVisible();
  });

  test('hijo: «Pertenece a…», nombre en la concesión y padre con NIT; sin tipo ni rótulo de cabeza', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    await montar(page, () => ({ status: 200, body: HIJO }));
    await abrir(page, 'Hija Uno S.A.S.');
    await expect(bloque(page).getByRole('heading', { name: 'Concesión' })).toBeVisible();
    const lleno = bloque(page).getByTestId('concesion-lleno');
    await expect(lleno).toHaveAttribute('data-rol', 'hijo');
    await expect(lleno).toContainText('Pertenece a la concesión de Concesiones del Valle S.A.S.');
    await expect(bloque(page).getByTestId('concesion-etiqueta')).toHaveText('Concesiones del Valle / Hija Uno');
    await expect(bloque(page).getByTestId('concesion-padre')).toHaveText('Concesiones del Valle S.A.S. · NIT 900.555.111');
    await expect(bloque(page).getByText('Nombre en la concesión')).toBeVisible();
    await expect(bloque(page).getByText('Padre', { exact: true })).toBeVisible();
    await expect(bloque(page).getByRole('button')).toHaveCount(0);
    await expect(bloque(page).getByRole('link')).toHaveCount(0);
    await SIN_ROTULOS(page);
    // Orden de la ficha: datos → Concesión → Servicios.
    const y = async (t: ReturnType<Page['locator']>) => (await t.boundingBox())!.y;
    expect(await y(bloque(page))).toBeGreaterThan(await y(dialogo(page).getByText('Documento', { exact: true })));
    expect(await y(bloque(page))).toBeLessThan(await y(dialogo(page).getByRole('heading', { name: 'Servicios' })));
  });

  test('hijo con padre sin NIT: el padre se muestra solo con el nombre', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    await montar(page, () => ({ status: 200, body: { ...HIJO, padre: { ...PADRE, nit: null } } }));
    await abrir(page, 'Hija Uno S.A.S.');
    await expect(bloque(page).getByTestId('concesion-padre')).toHaveText('Concesiones del Valle S.A.S.');
  });

  test('hijo con padre pendiente: aviso corto con el copy exacto, sin botón ni enlace', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    await montar(page, () => ({ status: 200, body: HIJO_PENDIENTE }));
    await abrir(page, 'Hija Pendiente S.A.S.');
    const aviso = bloque(page).getByTestId('concesion-padre-pendiente');
    await expect(aviso).toHaveAttribute('role', 'status');
    await expect(aviso).toHaveAttribute('data-tono', 'warn');
    await expect(aviso).toHaveText(
      'Esta compañía es hija de Matriz Futura S.A.S. (NIT 800.777.000) que aún no es cliente en FLITO. Créela con «Nuevo cliente» para ver el vínculo aquí.',
    );
    await expect(bloque(page).getByRole('button')).toHaveCount(0);
    await expect(bloque(page).getByRole('link')).toHaveCount(0);
    await expect(bloque(page).getByTestId('concesion-lleno')).toHaveCount(0);
    await SIN_ROTULOS(page);
  });

  test('padre pendiente sin nombre ni NIT: «una compañía» y sin paréntesis', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    await montar(page, () => ({ status: 200, body: { ...HIJO_PENDIENTE, padrePendiente: { nombre: null, nit: null } } }));
    await abrir(page, 'Hija Pendiente S.A.S.');
    await expect(bloque(page).getByTestId('concesion-padre-pendiente')).toHaveText(
      'Esta compañía es hija de una compañía que aún no es cliente en FLITO. Créela con «Nuevo cliente» para ver el vínculo aquí.',
    );
  });

  test('cabeza con 3 hijos: conteo, una fila por hijo, región con scroll enfocable y sin rótulo de rol', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    const hijos = [
      compania(11, 'Hija A S.A.S.', '900.011', 'Cabeza Tres / Hija A'),
      compania(12, 'Hija B S.A.S.', null, 'Cabeza Tres / Hija B'),
      compania(13, 'Hija C S.A.S.', '900.013', 'Cabeza Tres / Hija C'),
    ];
    await montar(page, () => ({ status: 200, body: CABEZA(hijos) }));
    await abrir(page, 'Cabeza Tres S.A.S.');
    await expect(bloque(page).getByTestId('concesion-lleno')).toHaveAttribute('data-rol', 'cabeza');
    await expect(bloque(page).getByTestId('concesion-hijos-conteo')).toHaveText('3 hijos vinculados como cliente');
    const region = bloque(page).getByRole('region', { name: 'Hijos de la concesión' });
    await expect(region).toHaveAttribute('tabindex', '0');
    await expect(region.getByRole('listitem')).toHaveCount(3);
    await expect(bloque(page).getByTestId('concesion-hijo-11')).toContainText('Cabeza Tres / Hija A');
    await expect(bloque(page).getByTestId('concesion-hijo-11')).toContainText('NIT 900.011');
    // Sin NIT: solo la etiqueta.
    await expect(bloque(page).getByTestId('concesion-hijo-12')).toHaveText('Cabeza Tres / Hija B');
    await expect(bloque(page).getByTestId('concesion-hijos-ninguno')).toHaveCount(0);
    await region.focus();
    await expect(region).toBeFocused();
    await SIN_ROTULOS(page);
  });

  test('cabeza con un solo hijo: singular', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    await montar(page, () => ({ status: 200, body: CABEZA([compania(11, 'Hija A S.A.S.', '900.011', 'Cabeza Tres / Hija A')]) }));
    await abrir(page, 'Cabeza Tres S.A.S.');
    await expect(bloque(page).getByTestId('concesion-hijos-conteo')).toHaveText('1 hijo vinculado como cliente');
  });

  test('cabeza sin hijos: una sola línea, sin región ni rótulo de rol', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    await montar(page, () => ({ status: 200, body: CABEZA([]) }));
    await abrir(page, 'Cabeza Vacia S.A.S.');
    await expect(bloque(page).getByTestId('concesion-hijos-ninguno')).toHaveText('Todavía no tiene hijos creados como cliente.');
    await expect(bloque(page).getByTestId('concesion-hijos')).toHaveCount(0);
    await expect(bloque(page).getByTestId('concesion-hijos-conteo')).toHaveCount(0);
    await SIN_ROTULOS(page);
  });

  test('error 500: línea discreta + «Reintentar»; no envía el formulario y el reintento exitoso muestra el bloque', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    let falla = true;
    const m = await montar(page, () => (falla
      ? { status: 500, body: { error: 'boom interno SQLSTATE 42P01' } }
      : { status: 200, body: HIJO }));
    await abrir(page, 'Hija Uno S.A.S.');
    const error = bloque(page).getByTestId('concesion-error');
    await expect(error).toHaveText('No pudimos cargar la concesión de este cliente. Puede seguir editando.');
    await expect(error).toHaveAttribute('role', 'status');
    await expect(bloque(page).locator('.kit-alerta')).toHaveCount(0);
    await expect(page.getByText(/boom interno|SQLSTATE|500/)).toHaveCount(0);
    const reintentar = bloque(page).getByTestId('concesion-reintentar');
    await expect(reintentar).toHaveAttribute('type', 'button');
    await expect(reintentar).toHaveAttribute('data-variante', 'secundario');
    // El error no bloquea editar ni guardar.
    await expect(dialogo(page).getByRole('button', { name: 'Guardar cambios' })).toBeEnabled();
    falla = false;
    // Contador relativo: en dev, StrictMode dispara el efecto de montaje dos veces.
    const antes = m.intentos(2);
    await reintentar.click();
    await expect(bloque(page).getByTestId('concesion-lleno')).toHaveAttribute('data-rol', 'hijo');
    await expect(bloque(page).getByTestId('concesion-error')).toHaveCount(0);
    expect(m.intentos(2)).toBe(antes + 1);
    // Pulsar «Reintentar» no guardó nada y el modal sigue abierto.
    expect(m.patches).toEqual([]);
    await expect(dialogo(page)).toBeVisible();
    await expect(dialogo(page).getByRole('button', { name: 'Guardar cambios' })).toBeEnabled();
  });

  test('404 y red caída se ven igual que un error', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    await montar(page, (id) => (id === 2 ? { status: 404, body: { error: 'No encontrada' } } : 'abort'));
    await abrir(page, 'Hija Uno S.A.S.');
    await expect(bloque(page).getByTestId('concesion-error')).toHaveText(
      'No pudimos cargar la concesión de este cliente. Puede seguir editando.',
    );
    await expect(bloque(page).getByTestId('concesion-reintentar')).toBeVisible();
    await expect(page.getByText('No encontrada')).toHaveCount(0);
    await dialogo(page).getByRole('button', { name: 'Cancelar' }).click();
    await abrir(page, 'Cliente Caido S.A.S.');
    await expect(bloque(page).getByTestId('concesion-error')).toBeVisible();
  });
});
