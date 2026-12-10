// Épica #14682 — pestaña «Torre de control» en la ficha del cliente (lado admin). Backend mockeado.
// Diseño: `docs/ux/flito-torre-cliente-publica.md` §7 y §9. API: §5.1 de `docs/diseno/epica-14682-torre-cliente-enlace.md`
// (`GET|PUT /api/flito/torre-cliente/companias/:id/enlace`, `POST …/enlace/regenerar`).
//
// El portapapeles se sustituye por un doble (`window.__copiado`) para comprobar qué se copió sin pedir permisos
// al navegador, y para poder forzar el fallo de la copia.
import type { Page, Route } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { loginAs, ADMIN_USER, funcionesDe } from '../helpers/auth';

const FUNCION = 'clients.torre_cliente.gestionar';
const RE_CLIENTES = /\/api\/clients(\?|$)/;
const RE_ENLACE = /\/api\/flito\/torre-cliente\/companias\/(\d+)\/enlace$/;
const RE_REGENERAR = /\/api\/flito\/torre-cliente\/companias\/(\d+)\/enlace\/regenerar$/;
const URL_1 = 'https://flito.example.test/torre-cliente#tokenUno111';
const URL_2 = 'https://flito.example.test/torre-cliente#tokenDos222';

const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const cliente = (id: number, name: string) => ({
  id, name, active: true, document: `9001${id}`, documentType: 'NIT', phone: null, email: null,
  address: null, city: 'Cali',
  soatAutogestionable: false, impuestosAutogestionable: false, logisticaAutogestionable: true,
  gestorSoatSinTramite: null, permisoSinTramiteSinEfecto: false,
});

type Dto = {
  clienteId: number; existe: boolean; activa: boolean; url: string | null;
  creadoEn: string | null; actualizadoEn: string | null; regeneradoEn: string | null;
  alcance: { esCabeza: boolean; companias: number };
};

const NUEVA: Dto = {
  clienteId: 7, existe: false, activa: false, url: null, creadoEn: null, actualizadoEn: null, regeneradoEn: null,
  alcance: { esCabeza: false, companias: 1 },
};
const ACTIVA: Dto = {
  clienteId: 7, existe: true, activa: true, url: URL_1, creadoEn: '2026-12-02T15:00:00.000Z',
  actualizadoEn: '2026-12-02T15:00:00.000Z', regeneradoEn: null, alcance: { esCabeza: true, companias: 4 },
};

type Respuesta = { status: number; body: unknown } | 'abort';
interface Mocks {
  get?: (intento: number) => Respuesta;
  put?: (activa: boolean) => Respuesta;
  regenerar?: () => Respuesta;
}

async function montar(page: Page, mocks: Mocks, conFuncion = true) {
  const base = funcionesDe(ADMIN_USER).filter((f) => f !== FUNCION);
  await loginAs(page, ADMIN_USER, { funciones: conFuncion ? [...base, FUNCION] : base });
  await page.addInitScript(() => {
    const w = window as unknown as { __copiado: string | null; __falla: boolean };
    w.__copiado = null;
    w.__falla = false;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (t: string) => { if (w.__falla) throw new Error('denegado'); w.__copiado = t; },
      },
    });
  });
  const llamadas = { get: 0, put: [] as boolean[], regenerar: 0 };
  await page.route(RE_CLIENTES, (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    return json(route, 200, [cliente(7, 'Transportes Demo S.A.S.')]);
  });
  await page.route(/\/api\/siigo\/clientes\/validacion\/detalle/, (route) => json(route, 200, { data: [] }));
  await page.route(/\/api\/flito\/parametrizacion\/proveedores\/selector\?servicio=/, (route) => json(route, 200, []));
  await page.route(/\/api\/flito\/jerarquia\/companias\/\d+$/, (route) => json(route, 200, {
    posicion: 'independiente', compania: { clienteId: 7, nombre: 'Transportes Demo S.A.S.', nit: null, tipoFlit2: null, etiqueta: 'Transportes Demo S.A.S.' },
    etiqueta: 'Transportes Demo S.A.S.', padre: null, padrePendiente: null, hijos: [],
  }));
  const responder = (route: Route, r: Respuesta) => (r === 'abort' ? route.abort('failed') : json(route, r.status, r.body));
  await page.route(RE_REGENERAR, (route) => {
    llamadas.regenerar += 1;
    return responder(route, mocks.regenerar?.() ?? { status: 500, body: {} });
  });
  await page.route(RE_ENLACE, (route) => {
    const req = route.request();
    if (req.method() === 'PUT') {
      const activa = (JSON.parse(req.postData() ?? '{}') as { activa: boolean }).activa;
      llamadas.put.push(activa);
      return responder(route, mocks.put?.(activa) ?? { status: 500, body: {} });
    }
    llamadas.get += 1;
    return responder(route, mocks.get?.(llamadas.get) ?? { status: 200, body: NUEVA });
  });
  await page.goto('/clients');
  await page.getByRole('button', { name: 'Editar Transportes Demo S.A.S.', exact: true }).click();
  await expect(dialogo(page).getByRole('heading', { name: 'Servicios' })).toBeVisible();
  return llamadas;
}

const dialogo = (page: Page) => page.getByRole('dialog', { name: /Editar · Transportes Demo/ });
const pestana = (page: Page) => dialogo(page).getByRole('button', { name: 'Torre de control' });
const abrirPestana = async (page: Page) => { await pestana(page).click(); };
const interruptor = (page: Page) => dialogo(page).getByRole('switch', { name: /Torre de control de Transportes Demo S\.A\.S\. activa/ });
const copiado = (page: Page) => page.evaluate(() => (window as unknown as { __copiado: string | null }).__copiado);

test.describe('Épica #14682 · Ficha del cliente — pestaña «Torre de control»', () => {
  test('sin la función la pestaña no existe y no se pide el enlace', async ({ page }) => {
    const ll = await montar(page, {}, false);
    await expect(pestana(page)).toHaveCount(0);
    await expect(dialogo(page).getByRole('button', { name: 'Datos fiscales' })).toBeVisible();
    expect(ll.get).toBe(0);
  });

  test('vacío → «Activar torre» crea el enlace, muestra la url y avisa con toast', async ({ page }) => {
    const ll = await montar(page, { put: () => ({ status: 200, body: ACTIVA }) });
    await abrirPestana(page);
    const vacio = dialogo(page).getByTestId('torre-vacio');
    await expect(vacio).toContainText('Al activarla se crea el enlace.');
    await expect(interruptor(page)).toHaveAttribute('aria-checked', 'false');
    await expect(dialogo(page).getByRole('button', { name: 'Copiar enlace' })).toHaveCount(0);
    await expect(dialogo(page).getByRole('button', { name: 'Regenerar enlace' })).toHaveCount(0);

    await vacio.getByRole('button', { name: 'Activar torre' }).click();
    await expect(dialogo(page).getByTestId('torre-url')).toHaveValue(URL_1);
    expect(ll.put).toEqual([true]);
    await expect(interruptor(page)).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByText('Torre de control activada para Transportes Demo S.A.S. Ya puede copiar el enlace.')).toBeVisible();
    await expect(dialogo(page).getByRole('link', { name: /Abrir la torre de control del cliente/ })).toHaveAttribute('href', URL_1);
    await expect(dialogo(page).getByTestId('torre-alcance')).toHaveText('Es cabeza de concesión: el enlace incluye sus 4 compañías.');
    await expect(dialogo(page).getByTestId('torre-fechas')).toContainText('Enlace creado el');
  });

  test('copiar: escribe la url en el portapapeles, cambia el botón y sale el toast; si falla, selecciona', async ({ page }) => {
    await montar(page, { get: () => ({ status: 200, body: ACTIVA }) });
    await abrirPestana(page);
    await dialogo(page).getByRole('button', { name: 'Copiar enlace' }).click();
    expect(await copiado(page)).toBe(URL_1);
    await expect(dialogo(page).getByRole('button', { name: 'Enlace copiado ✓' })).toBeVisible();
    await expect(page.locator('.kit-aviso__texto', { hasText: 'Enlace copiado.' })).toBeVisible();

    await page.evaluate(() => { (window as unknown as { __falla: boolean }).__falla = true; });
    await dialogo(page).getByRole('button', { name: /Enlace copiado ✓|Copiar enlace/ }).click();
    await expect(dialogo(page).getByRole('button', { name: 'Copiar enlace' })).toBeVisible();
    await expect(page.getByText('No pudimos copiar. El enlace quedó seleccionado: cópielo con Ctrl+C.')).toBeVisible();
    await expect(dialogo(page).getByTestId('torre-url')).toBeFocused();
  });

  test('inactivar: la url se conserva, se ve el aviso de inactiva y desaparece «Abrir la torre»', async ({ page }) => {
    const ll = await montar(page, {
      get: () => ({ status: 200, body: ACTIVA }),
      put: (activa) => ({ status: 200, body: { ...ACTIVA, activa } }),
    });
    await abrirPestana(page);
    await interruptor(page).click();
    await expect(dialogo(page).getByTestId('torre-lleno')).toHaveAttribute('data-estado', 'inactiva');
    expect(ll.put).toEqual([false]);
    await expect(interruptor(page)).toHaveAttribute('aria-checked', 'false');
    await expect(dialogo(page).getByTestId('torre-url')).toHaveValue(URL_1);
    await expect(dialogo(page).getByText(/El enlace se conserva\. Mientras la torre esté inactiva/)).toBeVisible();
    await expect(dialogo(page).getByRole('link', { name: /Abrir la torre/ })).toHaveCount(0);
    await expect(dialogo(page).getByRole('button', { name: 'Copiar enlace' })).toBeVisible();
    await expect(dialogo(page).getByRole('button', { name: 'Regenerar enlace' })).toBeVisible();
    await expect(page.getByText('Torre de control inactivada. El enlace se conserva y mostrará que está inactiva.')).toBeVisible();
  });

  test('si el PUT falla, el interruptor vuelve a su valor y sale el toast de error sin el error crudo', async ({ page }) => {
    await montar(page, {
      get: () => ({ status: 200, body: ACTIVA }),
      put: () => ({ status: 500, body: { error: 'INTERNAL_BOOM' } }),
    });
    await abrirPestana(page);
    await interruptor(page).click();
    await expect(page.getByText('No pudimos cambiar el estado de la torre. Intente de nuevo.')).toBeVisible();
    await expect(interruptor(page)).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByText('INTERNAL_BOOM')).toHaveCount(0);
  });

  test('regenerar: cancelar no llama a la API; confirmar cambia la url y lleva el foco a «Copiar enlace»', async ({ page }) => {
    const ll = await montar(page, {
      get: () => ({ status: 200, body: ACTIVA }),
      regenerar: () => ({ status: 200, body: { ...ACTIVA, url: URL_2, regeneradoEn: '2026-12-05T15:00:00.000Z' } }),
    });
    await abrirPestana(page);
    await dialogo(page).getByRole('button', { name: 'Regenerar enlace' }).click();
    const confirmar = page.getByRole('dialog', { name: '¿Regenerar el enlace?' });
    await expect(confirmar).toContainText('El enlace actual dejará de funcionar de inmediato.');
    await expect(confirmar.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    await confirmar.getByRole('button', { name: 'Cancelar' }).click();
    await expect(confirmar).toHaveCount(0);
    expect(ll.regenerar).toBe(0);
    await expect(dialogo(page).getByTestId('torre-url')).toHaveValue(URL_1);

    await dialogo(page).getByRole('button', { name: 'Regenerar enlace' }).click();
    await confirmar.getByRole('button', { name: 'Regenerar enlace' }).click();
    await expect(confirmar).toHaveCount(0);
    expect(ll.regenerar).toBe(1);
    await expect(dialogo(page).getByTestId('torre-url')).toHaveValue(URL_2);
    await expect(dialogo(page).getByRole('button', { name: 'Copiar enlace' })).toBeFocused();
    await expect(page.getByText('Enlace regenerado. Copie el nuevo y envíelo al cliente.')).toBeVisible();
    await expect(dialogo(page).getByTestId('torre-fechas')).toContainText('regenerado el');
  });

  test('regenerar con fallo: la confirmación queda abierta con el aviso y la url no cambia', async ({ page }) => {
    await montar(page, {
      get: () => ({ status: 200, body: ACTIVA }),
      regenerar: () => ({ status: 409, body: { error: 'ENLACE_INEXISTENTE' } }),
    });
    await abrirPestana(page);
    await dialogo(page).getByRole('button', { name: 'Regenerar enlace' }).click();
    const confirmar = page.getByRole('dialog', { name: '¿Regenerar el enlace?' });
    await confirmar.getByRole('button', { name: 'Regenerar enlace' }).click();
    await expect(confirmar.getByRole('alert')).toHaveText(
      'No pudimos regenerar el enlace. El enlace actual sigue funcionando. Intente de nuevo.');
    await expect(page.getByText('ENLACE_INEXISTENTE')).toHaveCount(0);
    await confirmar.getByRole('button', { name: 'Cancelar' }).click();
    await expect(dialogo(page).getByTestId('torre-url')).toHaveValue(URL_1);
  });

  test('cargando: esqueleto con aria-busy y sin interruptor hasta que llega el enlace', async ({ page }) => {
    await montar(page, {});
    // Retiene el GET (la ruta registrada después tiene prioridad sobre la de `montar`).
    let soltar!: () => void;
    const retenido = new Promise<void>((r) => { soltar = r; });
    await page.route(RE_ENLACE, async (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      await retenido;
      return json(route, 200, ACTIVA);
    });
    await abrirPestana(page);
    const cargando = dialogo(page).getByTestId('torre-cargando');
    await expect(cargando).toHaveAttribute('aria-busy', 'true');
    await expect(cargando).toContainText('Cargando la torre de control del cliente');
    await expect(interruptor(page)).toHaveCount(0);
    soltar();
    await expect(dialogo(page).getByTestId('torre-url')).toHaveValue(URL_1);
    await expect(cargando).toHaveCount(0);
  });

  test('error de carga con reintento: sin interruptor hasta que carga', async ({ page }) => {
    // Todas las lecturas fallan hasta «Reintentar» (en dev, StrictMode monta el efecto dos veces).
    let falla = true;
    const ll = await montar(page, {
      get: () => (falla ? { status: 500, body: { error: 'X' } } : { status: 200, body: ACTIVA }),
    });
    await abrirPestana(page);
    const error = dialogo(page).getByTestId('torre-error');
    await expect(error).toContainText('No pudimos cargar la torre de control de este cliente. Intente de nuevo.');
    await expect(interruptor(page)).toHaveCount(0);
    await expect(page.getByText('X', { exact: true })).toHaveCount(0);
    const antes = ll.get;
    falla = false;
    await error.getByRole('button', { name: 'Reintentar' }).click();
    await expect(dialogo(page).getByTestId('torre-url')).toHaveValue(URL_1);
    expect(ll.get).toBeGreaterThan(antes);
  });
});
