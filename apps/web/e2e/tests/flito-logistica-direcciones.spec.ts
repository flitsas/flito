// Épica #15021 (B4-UI, fase 1a) — libreta de direcciones de entrega en la ficha de la compañía: Clientes →
// `ModalCliente` → sexta pestaña «Direcciones de entrega» (`LibretaDirecciones` variante `lista` + `FormDireccion`).
// UX `docs/ux/logistica-direcciones-15021.md` §2, §5, §8 y §11. La API de B4 va mockeada con estado
// (`helpers/direcciones-demo.ts`); el catch-all de `fixtures` tapa el resto. Datos ficticios de `helpers/datos-demo.ts`.
//
// Cubre: los 4 estados (cargando, error con «Reintentar», vacío con la primaria dentro, lleno con orden y pie), agregar
// (D7, validación, `maxLength`, cuerpo del POST, toast con el alias y foco de vuelta), editar (PATCH solo con lo
// cambiado), marcar predeterminada, desactivar (confirmación, aviso si es la predeterminada, cuerpo del POST), 409 de
// alias (error y foco en Alias), 409 de tope, otro fallo, el tope de 50 en la UI, 404 (toast y recarga), permisos
// (`.ver` solo, sin `.ver`), la lista a 375 px y que ningún toast ni URL lleve contacto, teléfono ni dirección.
import type { Locator, Page, Route } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { loginAs, funcionesDe, ADMIN_USER } from '../helpers/auth';
import { DATOS_DEMO } from '../helpers/datos-demo';
import {
  ARCHIVO, BODEGA, CIA_DIRECCIONES as CIA, CONTACTOS_DEMO, FALLAS_LIBRETA, LIBRETA_DEMO, SEDE,
  libretaLlena, mockLibreta, registrarToasts, type OpcionesLibreta, type PedidoLibreta,
} from '../helpers/direcciones-demo';

const SIN_DIRECCIONES = funcionesDe(ADMIN_USER).filter((f) => !f.startsWith('logistica.direcciones.'));
const PERMISOS = {
  gestionar: [...SIN_DIRECCIONES, 'logistica.direcciones.ver', 'logistica.direcciones.gestionar'],
  soloVer: [...SIN_DIRECCIONES, 'logistica.direcciones.ver'],
  ninguno: SIN_DIRECCIONES,
} as const;

const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const CLIENTE = {
  id: CIA.id, name: CIA.nombre, document: DATOS_DEMO.nits[0], documentType: 'NIT', phone: DATOS_DEMO.telefonos[2], email: null,
  address: 'Calle 1 # 2-3', city: 'Loma Verde', active: true, soatAutogestionable: false, impuestosAutogestionable: false,
  logisticaAutogestionable: false, gestorSoatSinTramite: null, proveedorLogisticaId: null, proveedorLogisticaNombre: null,
};

/** Datos personales de la libreta: ninguno puede salir en un toast ni en una URL. */
const PERSONALES = Object.values(CONTACTOS_DEMO).flatMap((c) => [c.nombre, c.telefono]);
const LISTA = `Direcciones de entrega de ${CIA.nombre}`;

/** Clientes con la compañía demo y la libreta mockeada; abre su ficha y (por defecto) la pestaña «Direcciones de entrega». */
async function abrirLibreta(page: Page, o: OpcionesLibreta & { permisos?: keyof typeof PERMISOS; pestana?: boolean } = {}) {
  const toasts = await registrarToasts(page);
  await loginAs(page, { ...ADMIN_USER, funciones: PERMISOS[o.permisos ?? 'gestionar'] });
  await page.route(/\/api\/clients(\?|$)/, (r) => json(r, 200, [CLIENTE]));
  await page.route(/\/api\/siigo\/clientes\/validacion\/detalle/, (r) => json(r, 200, { data: [] }));
  const api = await mockLibreta(page, o);
  await page.goto('/clients');
  await page.getByRole('button', { name: `Editar ${CIA.nombre}` }).click();
  const modal = page.getByRole('dialog', { name: `Editar · ${CIA.nombre}` });
  await expect(modal).toBeVisible();
  if (o.pestana !== false) await modal.getByRole('button', { name: 'Direcciones de entrega' }).click();
  return { modal, api, toasts };
}

const filas = (modal: Locator) => modal.getByRole('list', { name: LISTA }).getByRole('listitem');
const toast = (page: Page, texto: string) => page.locator('.kit-aviso__texto').filter({ hasText: texto });
const campo = (modal: Locator, label: string) => modal.getByLabel(label, { exact: true });

async function llenarNueva(modal: Locator, alias: string, direccion = 'Calle 30 # 8-15', municipio = 'Loma Verde') {
  await campo(modal, 'Alias (obligatorio)').fill(alias);
  await campo(modal, 'Dirección (obligatorio)').fill(direccion);
  await campo(modal, 'Municipio (obligatorio)').fill(municipio);
}

/** Ningún toast ni URL pedida lleva contacto ni teléfono (regla 16, UX §3). */
async function sinDatosPersonales(toasts: () => Promise<string[]>, pedidos: PedidoLibreta[]) {
  const vistos = await toasts();
  expect(vistos.length).toBeGreaterThan(0);
  for (const t of vistos) for (const p of PERSONALES) expect(t, `toast «${t}»`).not.toContain(p);
  for (const { ruta } of pedidos) {
    for (const p of PERSONALES) expect(decodeURIComponent(ruta)).not.toContain(p);
    expect(ruta).not.toMatch(/calle|carrera|avenida|diagonal/i);
  }
}

test.describe('Épica #15021 · B4-UI — libreta de direcciones de entrega en Clientes', () => {
  test('cargando con el esqueleto de la vista; lleno: predeterminada primero, alias en orden (es) y pie', async ({ page }) => {
    const { modal, api } = await abrirLibreta(page, { direcciones: LIBRETA_DEMO, retenerCarga: true });
    await expect(modal.getByRole('status', { name: `Cargando las direcciones de ${CIA.nombre}` })).toBeVisible();
    api.soltarCarga();
    const f = filas(modal);
    await expect(f).toHaveCount(4);
    await expect(f.nth(0)).toContainText('Sede principal');
    await expect(f.nth(0)).toContainText('Predeterminada');
    // `localeCompare('es')`: «Área» va con la A, no después de la Z como en el orden por código.
    await expect(f.nth(1)).toContainText('Archivo central');
    await expect(f.nth(2)).toContainText('Área de carga');
    await expect(f.nth(3)).toContainText('Bodega Norte');
    for (const i of [1, 2, 3]) await expect(f.nth(i)).not.toContainText('Predeterminada');
    await expect(f.nth(0)).toContainText('Calle 10 # 43-20, oficina 501 · Loma Verde');
    await expect(f.nth(0)).toContainText('Recepción del piso 5, preguntar por Contabilidad');
    await expect(f.nth(0)).toContainText(`Contacto: ${CONTACTOS_DEMO.sede.nombre} · ${CONTACTOS_DEMO.sede.telefono}`);
    await expect(f.nth(1)).toContainText('Sin contacto');
    await expect(f.nth(2)).toContainText(`Contacto: ${CONTACTOS_DEMO.bodega.nombre}`);
    await expect(modal.getByText('La predeterminada viene elegida al programar una entrega; las demás se eligen en la lista.')).toBeVisible();
    await expect(modal.getByText('4 de 50 direcciones')).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Agregar dirección' })).toBeEnabled();
    await expect(modal.getByRole('button', { name: 'Editar Sede principal' })).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Acciones de Sede principal' })).toBeVisible();
    // Guarda sola: la pestaña no lleva el «Guardar cambios» de «Datos y servicios».
    await expect(modal.getByRole('button', { name: 'Guardar cambios' })).toHaveCount(0);
    // Solo lecturas, con el id de la compañía en el path (en dev, `React.StrictMode` monta dos veces).
    expect(api.pedidos.length).toBeGreaterThan(0);
    for (const p of api.pedidos) expect(p).toEqual({ metodo: 'GET', ruta: `/companias/${CIA.id}`, cuerpo: null });
  });

  test('error al cargar: copy del §8 sin el error crudo, y «Reintentar» trae la lista', async ({ page }) => {
    const { modal, api } = await abrirLibreta(page, { direcciones: LIBRETA_DEMO, cargaRota: true });
    await expect(modal.getByText('No pudimos cargar las direcciones de entrega. Revise su conexión e inténtelo de nuevo.')).toBeVisible();
    await expect(modal.getByText('Error interno del servidor')).toHaveCount(0);
    const antes = api.cargas();
    api.repararCarga();
    await modal.getByRole('button', { name: 'Reintentar' }).click();
    await expect(filas(modal)).toHaveCount(4);
    expect(api.cargas()).toBe(antes + 1);
  });

  test('vacío con la primaria dentro; la primera dirección viene marcada como predeterminada (D7)', async ({ page }) => {
    const { modal, api, toasts } = await abrirLibreta(page, { direcciones: [] });
    await expect(modal.getByText(`${CIA.nombre} todavía no tiene direcciones de entrega.`)).toBeVisible();
    await expect(modal.getByText('Agregue la primera: vendrá elegida al programar una entrega. Mientras no haya ninguna, se propone la dirección de su ficha.')).toBeVisible();
    await modal.getByRole('button', { name: 'Agregar dirección' }).click();
    await expect(modal.getByRole('heading', { name: `Nueva dirección de ${CIA.nombre}` })).toBeFocused();
    await expect(modal.getByRole('checkbox', { name: 'Usar como predeterminada' })).toBeChecked();
    await expect(modal.getByText('Viene elegida al programar una entrega.', { exact: true })).toBeVisible();
    await llenarNueva(modal, 'Sede principal', 'Calle 10 # 43-20');
    await modal.getByRole('button', { name: 'Guardar dirección' }).click();
    await expect(toast(page, 'Dirección «Sede principal» agregada.')).toBeVisible();
    await expect(filas(modal)).toHaveCount(1);
    await expect(filas(modal).first()).toContainText('Predeterminada');
    await expect(modal.getByRole('button', { name: 'Agregar dirección' })).toBeFocused();
    expect(api.pedidos.at(-1)).toEqual({
      metodo: 'POST', ruta: `/companias/${CIA.id}`,
      cuerpo: { alias: 'Sede principal', direccion: 'Calle 10 # 43-20', municipio: 'Loma Verde', predeterminada: true },
    });
    await sinDatosPersonales(toasts, api.pedidos);
  });

  test('agregar: obligatorios, teléfono y largos; el contacto viaja en el body y el toast nombra solo el alias', async ({ page }) => {
    const { modal, api, toasts } = await abrirLibreta(page, { direcciones: LIBRETA_DEMO });
    await modal.getByRole('button', { name: 'Agregar dirección' }).click();
    // D7: ya hay predeterminada → la casilla viene desmarcada y dice a cuál reemplaza.
    await expect(modal.getByRole('checkbox', { name: 'Usar como predeterminada' })).not.toBeChecked();
    await expect(modal.getByText('Viene elegida al programar una entrega. Reemplaza a «Sede principal».')).toBeVisible();
    await expect(modal.getByText('El contacto solo lo ven Operaciones, el proveedor de la compañía y el mensajero que lleva la entrega.')).toBeVisible();
    const largos: [string, string][] = [
      ['Alias (obligatorio)', '80'], ['Dirección (obligatorio)', '300'], ['Municipio (obligatorio)', '120'],
      ['Indicaciones (opcional)', '300'], ['Contacto (opcional)', '150'], ['Teléfono del contacto (opcional)', '30'],
    ];
    for (const [label, max] of largos) await expect(campo(modal, label)).toHaveAttribute('maxlength', max);

    await modal.getByRole('button', { name: 'Guardar dirección' }).click();
    for (const t of ['Escriba el alias.', 'Escriba la dirección.', 'Escriba el municipio.']) await expect(modal.getByText(t)).toBeVisible();
    await expect(campo(modal, 'Alias (obligatorio)')).toBeFocused();
    await expect(campo(modal, 'Alias (obligatorio)')).toHaveAttribute('aria-invalid', 'true');

    await llenarNueva(modal, 'Oficina Sur');
    await campo(modal, 'Contacto (opcional)').fill(CONTACTOS_DEMO.nuevo.nombre);
    await campo(modal, 'Teléfono del contacto (opcional)').fill('ext. 12');
    await modal.getByRole('button', { name: 'Guardar dirección' }).click();
    await expect(modal.getByText('El teléfono solo admite números, espacios y los signos + ( ) - .')).toBeVisible();
    await expect(campo(modal, 'Teléfono del contacto (opcional)')).toBeFocused();
    expect(api.pedidos.filter((p) => p.metodo === 'POST')).toHaveLength(0);

    await campo(modal, 'Teléfono del contacto (opcional)').fill(CONTACTOS_DEMO.nuevo.telefono);
    await modal.getByRole('button', { name: 'Guardar dirección' }).click();
    await expect(toast(page, 'Dirección «Oficina Sur» agregada.')).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Agregar dirección' })).toBeFocused();
    expect(api.pedidos.at(-1)).toEqual({
      metodo: 'POST', ruta: `/companias/${CIA.id}`,
      cuerpo: {
        alias: 'Oficina Sur', direccion: 'Calle 30 # 8-15', municipio: 'Loma Verde', predeterminada: false,
        contactoNombre: CONTACTOS_DEMO.nuevo.nombre, contactoTelefono: CONTACTOS_DEMO.nuevo.telefono,
      },
    });
    const f = filas(modal);
    await expect(f).toHaveCount(5);
    await expect(f.nth(0)).toContainText('Sede principal');
    await expect(f.nth(4)).toContainText('Oficina Sur');
    await expect(modal.getByText('5 de 50 direcciones')).toBeVisible();
    await sinDatosPersonales(toasts, api.pedidos);
  });

  test('editar: título, nota de lo ya programado y PATCH solo con lo que cambió', async ({ page }) => {
    const { modal, api, toasts } = await abrirLibreta(page, { direcciones: LIBRETA_DEMO });
    await modal.getByRole('button', { name: 'Editar Bodega Norte' }).click();
    await expect(modal.getByRole('heading', { name: 'Editar «Bodega Norte»' })).toBeFocused();
    await expect(modal.getByText('Los cambios valen para las entregas que se programen desde ahora. Las ya programadas conservan la dirección con la que salieron.')).toBeVisible();
    await expect(campo(modal, 'Contacto (opcional)')).toHaveValue(CONTACTOS_DEMO.bodega.nombre);
    await expect(modal.getByRole('checkbox', { name: 'Usar como predeterminada' })).not.toBeChecked();
    await campo(modal, 'Municipio (obligatorio)').fill('Valle Bajo');
    await campo(modal, 'Contacto (opcional)').fill('');
    await modal.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(toast(page, 'Cambios guardados en «Bodega Norte».')).toBeVisible();
    expect(api.pedidos.at(-1)).toEqual({ metodo: 'PATCH', ruta: `/${BODEGA.id}`, cuerpo: { municipio: 'Valle Bajo', contactoNombre: null } });
    const bodega = filas(modal).filter({ hasText: 'Bodega Norte' });
    await expect(bodega).toContainText('Carrera 7 # 120-15 · Valle Bajo');
    await expect(bodega).toContainText(`Contacto: ${CONTACTOS_DEMO.bodega.telefono}`);
    await expect(modal.getByRole('button', { name: 'Agregar dirección' })).toBeFocused();

    // La predeterminada no ofrece la casilla (ya lo es).
    await modal.getByRole('button', { name: 'Editar Sede principal' }).click();
    await expect(modal.getByRole('heading', { name: 'Editar «Sede principal»' })).toBeVisible();
    await expect(modal.getByRole('checkbox', { name: 'Usar como predeterminada' })).toHaveCount(0);
    await modal.getByRole('button', { name: 'Cancelar' }).click();
    await expect(modal.getByRole('button', { name: 'Agregar dirección' })).toBeFocused();
    expect(api.pedidos.filter((p) => p.metodo !== 'GET')).toHaveLength(1);
    await sinDatosPersonales(toasts, api.pedidos);
  });

  test('marcar como predeterminada: se aplica al instante, sube a la primera fila y la anterior pierde la marca', async ({ page }) => {
    const { modal, api, toasts } = await abrirLibreta(page, { direcciones: LIBRETA_DEMO });
    await modal.getByRole('button', { name: 'Acciones de Sede principal' }).click();
    await expect(page.getByRole('menuitem', { name: 'Desactivar' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Marcar como predeterminada' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await modal.getByRole('button', { name: 'Acciones de Bodega Norte' }).click();
    await page.getByRole('menuitem', { name: 'Marcar como predeterminada' }).click();
    await expect(toast(page, 'Ahora «Bodega Norte» es la predeterminada.')).toBeVisible();
    expect(api.pedidos.at(-1)).toEqual({ metodo: 'POST', ruta: `/${BODEGA.id}/predeterminada`, cuerpo: {} });
    const f = filas(modal);
    await expect(f.nth(0)).toContainText('Bodega Norte');
    await expect(f.nth(0)).toContainText('Predeterminada');
    await expect(f.filter({ hasText: 'Sede principal' })).not.toContainText('Predeterminada');
    await sinDatosPersonales(toasts, api.pedidos);
  });

  test('desactivar: confirmación en la tarjeta, aviso si es la predeterminada y POST sin datos en el cuerpo', async ({ page }) => {
    const { modal, api, toasts } = await abrirLibreta(page, { direcciones: LIBRETA_DEMO });
    await modal.getByRole('button', { name: 'Acciones de Sede principal' }).click();
    await page.getByRole('menuitem', { name: 'Desactivar' }).click();
    await expect(modal.getByRole('heading', { name: 'Desactivar «Sede principal»' })).toBeFocused();
    await expect(modal.getByText('Si la desactiva, deja de aparecer al programar entregas; las que ya salieron con ella conservan su copia. No se puede deshacer: si la vuelve a necesitar, agréguela de nuevo.')).toBeVisible();
    await expect(modal.getByText('Calle 10 # 43-20, oficina 501 · Loma Verde')).toBeVisible();
    const aviso = modal.getByRole('alert').filter({ hasText: 'Es la predeterminada.' });
    await expect(aviso).toContainText(`${CIA.nombre} queda sin predeterminada hasta que marque otra.`);
    await expect(modal.getByRole('list', { name: LISTA })).toHaveCount(0);
    // Cancelar no pide nada y devuelve el foco.
    await modal.getByRole('button', { name: 'Cancelar' }).click();
    await expect(modal.getByRole('button', { name: 'Agregar dirección' })).toBeFocused();
    expect(api.pedidos.filter((p) => p.metodo === 'POST')).toHaveLength(0);

    await modal.getByRole('button', { name: 'Acciones de Sede principal' }).click();
    await page.getByRole('menuitem', { name: 'Desactivar' }).click();
    await modal.getByRole('button', { name: 'Desactivar', exact: true }).click();
    await expect(toast(page, 'Dirección «Sede principal» desactivada.')).toBeVisible();
    expect(api.pedidos.at(-1)).toEqual({ metodo: 'POST', ruta: `/${SEDE.id}/desactivar`, cuerpo: {} });
    await expect(filas(modal)).toHaveCount(3);
    await expect(modal.getByRole('list', { name: LISTA })).not.toContainText('Predeterminada');
    await expect(modal.getByRole('button', { name: 'Agregar dirección' })).toBeFocused();

    // Una que no es la predeterminada: sin aviso.
    await modal.getByRole('button', { name: 'Acciones de Archivo central' }).click();
    await page.getByRole('menuitem', { name: 'Desactivar' }).click();
    await expect(modal.getByRole('heading', { name: 'Desactivar «Archivo central»' })).toBeVisible();
    await expect(modal.getByText('Es la predeterminada.')).toHaveCount(0);
    await sinDatosPersonales(toasts, api.pedidos);
  });

  test('409 de alias: error en Alias con la grafía guardada y el foco en Alias ya habilitado', async ({ page }) => {
    const { modal, api } = await abrirLibreta(page, { direcciones: LIBRETA_DEMO, fallas: { crear: FALLAS_LIBRETA.aliasRepetido } });
    await modal.getByRole('button', { name: 'Agregar dirección' }).click();
    await llenarNueva(modal, 'sede PRINCIPAL');
    await modal.getByRole('button', { name: 'Guardar dirección' }).click();
    await expect(modal.getByText('Ya existe una dirección con el alias «Sede principal». Cambie el alias o edite la que ya está en la lista.')).toBeVisible();
    const alias = campo(modal, 'Alias (obligatorio)');
    await expect(alias).toBeEnabled();
    await expect(alias).toBeFocused();
    await expect(alias).toHaveAttribute('aria-invalid', 'true');
    await expect(campo(modal, 'Dirección (obligatorio)')).toHaveValue('Calle 30 # 8-15');
    await expect(page.getByText(FALLAS_LIBRETA.aliasRepetido.error)).toHaveCount(0);
    await alias.fill('Sede sur');
    await expect(modal.getByText(/Ya existe una dirección con el alias/)).toHaveCount(0);
    expect(api.pedidos.filter((p) => p.metodo === 'POST')).toHaveLength(1);
  });

  test('409 de tope al guardar: aviso en la tarjeta, lo escrito se conserva y la lista se relee', async ({ page }) => {
    const { modal, api } = await abrirLibreta(page, { direcciones: LIBRETA_DEMO, fallas: { crear: FALLAS_LIBRETA.tope } });
    await expect(filas(modal)).toHaveCount(4);
    const antes = api.cargas();
    await modal.getByRole('button', { name: 'Agregar dirección' }).click();
    await llenarNueva(modal, 'Oficina Sur');
    await modal.getByRole('button', { name: 'Guardar dirección' }).click();
    await expect(modal.getByRole('alert').filter({
      hasText: `${CIA.nombre} ya tiene 50 direcciones guardadas, el máximo. Desactive una que ya no use para agregar otra.`,
    })).toBeVisible();
    await expect(campo(modal, 'Alias (obligatorio)')).toHaveValue('Oficina Sur');
    await expect(page.getByText(FALLAS_LIBRETA.tope.error)).toHaveCount(0);
    await expect.poll(() => api.cargas()).toBe(antes + 1);
  });

  test('otro fallo al guardar: toast del §8 sin el error crudo y el formulario conserva lo escrito', async ({ page }) => {
    const { modal } = await abrirLibreta(page, { direcciones: LIBRETA_DEMO, fallas: { crear: FALLAS_LIBRETA.caida } });
    await modal.getByRole('button', { name: 'Agregar dirección' }).click();
    await llenarNueva(modal, 'Oficina Sur');
    await modal.getByRole('button', { name: 'Guardar dirección' }).click();
    await expect(toast(page, 'No pudimos guardar la dirección. Revise su conexión e inténtelo de nuevo.')).toBeVisible();
    await expect(page.getByText(FALLAS_LIBRETA.caida.error)).toHaveCount(0);
    await expect(campo(modal, 'Alias (obligatorio)')).toHaveValue('Oficina Sur');
    await expect(modal.getByRole('button', { name: 'Guardar dirección' })).toBeEnabled();
  });

  test('tope de 50 en la UI: «Agregar dirección» deshabilitado y descrito por el aviso', async ({ page }) => {
    const { modal } = await abrirLibreta(page, { direcciones: libretaLlena() });
    const agregar = modal.getByRole('button', { name: 'Agregar dirección' });
    await expect(agregar).toBeDisabled();
    const id = await agregar.getAttribute('aria-describedby');
    expect(id).toBeTruthy();
    const aviso = page.locator(`[id="${id}"]`);
    await expect(aviso).toContainText(`${CIA.nombre} tiene 50 direcciones guardadas, el máximo.`);
    await expect(aviso).toContainText('Para agregar otra, desactive una que ya no use. Las entregas que ya salieron no cambian.');
    await expect(modal.getByText('50 de 50 direcciones')).toBeVisible();
  });

  test('404 (ya la desactivó otra persona): toast, la lista se recarga y se vuelve a la lista', async ({ page }) => {
    const { modal, api, toasts } = await abrirLibreta(page, {
      direcciones: LIBRETA_DEMO, fallas: { editar: FALLAS_LIBRETA.noEncontrada, desactivar: FALLAS_LIBRETA.noEncontrada },
    });
    await expect(filas(modal)).toHaveCount(4);
    const antes = api.cargas();
    await modal.getByRole('button', { name: 'Editar Bodega Norte' }).click();
    await campo(modal, 'Municipio (obligatorio)').fill('Valle Bajo');
    await modal.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(toast(page, 'Esa dirección ya no está. Recargamos la lista.')).toBeVisible();
    await expect(filas(modal)).toHaveCount(3);
    await expect(filas(modal).filter({ hasText: 'Bodega Norte' })).toHaveCount(0);
    expect(api.cargas()).toBe(antes + 1);

    await modal.getByRole('button', { name: `Acciones de ${ARCHIVO.alias}` }).click();
    await page.getByRole('menuitem', { name: 'Desactivar' }).click();
    await modal.getByRole('button', { name: 'Desactivar', exact: true }).click();
    await expect(filas(modal)).toHaveCount(2);
    await expect(filas(modal).filter({ hasText: ARCHIVO.alias })).toHaveCount(0);
    expect(api.cargas()).toBe(antes + 2);
    await sinDatosPersonales(toasts, api.pedidos);
  });

  test('solo `.ver`: la libreta es de solo lectura (sin primaria ni acciones)', async ({ page }) => {
    const { modal } = await abrirLibreta(page, { direcciones: LIBRETA_DEMO, permisos: 'soloVer' });
    await expect(filas(modal)).toHaveCount(4);
    await expect(modal.getByRole('button', { name: 'Agregar dirección' })).toHaveCount(0);
    await expect(modal.getByRole('button', { name: /^Editar / })).toHaveCount(0);
    await expect(modal.getByRole('button', { name: /^Acciones de / })).toHaveCount(0);
  });

  const SOLO_LECTURA = 'La logística de esta compañía está apagada: puede ver sus direcciones, pero no cambiarlas.';
  test('con `soloLectura` la libreta se ve con su porqué y sin acciones, también vacía (Épica #15055, R41)', async ({ page }) => {
    const { modal } = await abrirLibreta(page, { direcciones: LIBRETA_DEMO, soloLectura: true });
    await expect(filas(modal)).toHaveCount(4);
    await expect(modal.getByText(SOLO_LECTURA)).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Agregar dirección' })).toHaveCount(0);
    await expect(modal.getByRole('button', { name: /^(Editar|Acciones de) / })).toHaveCount(0);

    const { modal: vacia } = await abrirLibreta(page, { direcciones: [], soloLectura: true });
    await expect(vacia.getByText(SOLO_LECTURA)).toBeVisible();
    await expect(vacia.getByText(`${CIA.nombre} todavía no tiene direcciones de entrega.`)).toBeVisible();
    await expect(vacia.getByRole('button', { name: 'Agregar dirección' })).toHaveCount(0);
  });

  test('403 al guardar: apagaron la logística mientras tanto; la libreta queda de solo lectura, sin el error crudo', async ({ page }) => {
    const { modal } = await abrirLibreta(page, { direcciones: LIBRETA_DEMO, fallas: { crear: FALLAS_LIBRETA.soloLectura } });
    await modal.getByRole('button', { name: 'Agregar dirección' }).click();
    await llenarNueva(modal, 'Bodega Sur');
    await modal.getByRole('button', { name: 'Guardar dirección' }).click();
    await expect(modal.getByText(SOLO_LECTURA)).toBeVisible();
    await expect(filas(modal)).toHaveCount(4);
    await expect(modal.getByRole('button', { name: 'Agregar dirección' })).toHaveCount(0);
    await expect(page.getByText('La libreta es de solo lectura')).toHaveCount(0);
  });

  test('solo `.ver` y sin direcciones: el vacío explica la ficha y no ofrece agregar', async ({ page }) => {
    const { modal } = await abrirLibreta(page, { direcciones: [], permisos: 'soloVer' });
    await expect(modal.getByText(`${CIA.nombre} todavía no tiene direcciones de entrega.`)).toBeVisible();
    await expect(modal.getByText('Mientras no haya ninguna, al programar una entrega se propone la dirección de su ficha.')).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Agregar dirección' })).toHaveCount(0);
  });

  test('sin `.ver`: la pestaña no se pinta y no se pide la libreta', async ({ page }) => {
    const { modal, api } = await abrirLibreta(page, { direcciones: LIBRETA_DEMO, permisos: 'ninguno', pestana: false });
    await expect(modal.getByRole('button', { name: 'Datos y servicios' })).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Direcciones de entrega' })).toHaveCount(0);
    expect(api.pedidos).toEqual([]);
  });

  test('375 px: la lista sin desborde horizontal y las acciones debajo del texto', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const { modal } = await abrirLibreta(page, { direcciones: LIBRETA_DEMO });
    const f = filas(modal);
    await expect(f).toHaveCount(4);
    for (let i = 0; i < 4; i += 1) {
      const fila = f.nth(i);
      const texto = await fila.locator(':scope > div').first().boundingBox();
      const acciones = await fila.locator(':scope > div').nth(1).boundingBox();
      expect(texto && acciones).toBeTruthy();
      expect(acciones!.y).toBeGreaterThanOrEqual(texto!.y + texto!.height);
      expect(await fila.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expect(modal.getByRole('button', { name: 'Agregar dirección' })).toBeVisible();
  });
});
