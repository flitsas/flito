// Épica #15055, B2 (ADR-0064) — etapa «Cuenta»: el muro de la cuenta de logística. Sus cuatro estados, los filtros, la
// ventana y las páginas (los resuelve el servidor), cada resultado de agregar una placa, quitar lo agregado, quién ve
// qué, y que la placa no sale de la pantalla: ni a la URL, ni al almacenamiento, ni a la consola. El backend está
// simulado con los tipos del contrato (`helpers/muroCuenta.ts`) y los datos salen del registro demo.
import type { Page } from '@playwright/test';
import type { FilaMuroCuentaDto } from '@operaciones/shared-types';
import { test, expect } from '../helpers/fixtures';
import { funcionesDe, loginAs, OPERACIONES_USER, type UsuarioFixture } from '../helpers/auth';
import { enlaceEtapa, tiraEtapas } from '../helpers/consolaLogistica';
import { DATOS_DEMO, EMPRESAS_DEMO, MURO_CUENTA_DEMO, NOMBRES_DEMO } from '../helpers/datos-demo';
import { errorMuro, servidorMuro } from '../helpers/muroCuenta';
import { consolaSinDatos, json, servidorRecogida } from '../helpers/recogidaHoy';

const RUTA = '/flito/logistica/cuenta';
const VER = 'logistica.recogida.ver';
const OPERAR = 'logistica.recogida.operar';
const BASE = funcionesDe(OPERACIONES_USER);
/** Sin el mes: estos specs aíslan el muro (el mes va en `flito-logistica-mes-proveedor.spec.ts`). */
const BASE_MURO = BASE.filter((f) => f !== 'finanzas.reporte_costos.ver');
const COORDINADOR: UsuarioFixture = {
  id: 40, username: 'e2e_coord', name: 'Coordinador Demo', role: 'proveedor', tipoEnlace: 'proveedor', allowedPages: ['flito_logistica'],
};
const [P1, P2, , P4] = DATOS_DEMO.placas;
const [ENTREGADO, APAGADA, AGREGADA] = MURO_CUENTA_DEMO.filas;

async function entrar(page: Page, o: { funciones?: readonly string[]; user?: UsuarioFixture } = {}) {
  await consolaSinDatos(page);
  await servidorRecogida(page, {
    hoy: '2026-10-21', operador: 'ANA DEMO PRUEBA', proximoEnvio: '2026-10-21T15:20:00.000Z',
    documentos: [], recogidas: [], ots: [], mensajeros: {}, festivos: [], organismos: [],
    parametros: { diasAlertaSinRecoger: 3, diasAlertaEnFlit: 5, actualizadoEn: '2026-10-01T15:00:00.000Z', actualizadoPorNombre: 'ANA DEMO PRUEBA' },
  });
  await loginAs(page, o.user ?? OPERACIONES_USER, { funciones: [...(o.funciones ?? [...BASE_MURO, VER, OPERAR])] });
  await page.goto(RUTA);
}

const tabla = (page: Page) => page.getByRole('table', { name: 'Muro de la cuenta' });
const fila = (page: Page, idFlit: string) => tabla(page).getByRole('row').filter({ hasText: idFlit });
const pastilla = (page: Page, nombre: RegExp) => page.getByRole('group', { name: 'Filtrar el muro' }).getByRole('button', { name: nombre });
const campo = (page: Page) => page.getByLabel('Placa', { exact: true });
const agregar = async (page: Page, placa: string) => {
  await campo(page).fill(placa);
  await page.getByRole('button', { name: 'Agregar a la cuenta', exact: true }).click();
};
const toast = (page: Page) => page.locator('[data-kit="aviso"]');
const elegirVentana = async (page: Page, dias: 30 | 60 | 90) => {
  await page.getByRole('button', { name: /^Periodo/ }).click();
  await page.getByRole('radiogroup', { name: 'Periodo' }).getByText(`Últimos ${dias} días`).click();
};
const copia = (f: FilaMuroCuentaDto, n: number, cambio: Partial<FilaMuroCuentaDto> = {}): FilaMuroCuentaDto =>
  ({ ...f, tramiteId: `00000000-0000-4000-8000-0000000006${String(n).padStart(2, '0')}`, idFlit: `FLIT-DEMO-6${String(n).padStart(2, '0')}`, ...cambio });

test.describe('Épica #15055 · muro de la cuenta: lectura', () => {
  test('lleno: pastillas con cifras, una fila por trámite y por qué no entra cada uno', async ({ page }) => {
    const s = await servidorMuro(page);
    await entrar(page);
    await expect(page.getByRole('heading', { name: 'Muro de la cuenta', level: 2 })).toBeVisible();
    await expect(enlaceEtapa(page, 'cuenta')).toHaveAttribute('aria-current', 'page');
    await expect(tabla(page).getByRole('columnheader')).toHaveText([
      'Placa', 'Trámite', 'Estado', 'Compañía', 'En la cuenta', 'Viajes adicionales', 'Acciones',
    ]);
    await expect(page.getByRole('group', { name: 'Filtrar el muro' }).getByRole('button'))
      .toHaveText(['Todos (6)', 'Entregados (3)', 'Aprobados (3)', 'No entran (4)', 'Ya entran (2)']);
    await expect(fila(page, 'FLIT-DEMO-501')).toContainText(`Entregado${EMPRESAS_DEMO[0]}Logística prendidaYa entra`);
    await expect(fila(page, 'FLIT-DEMO-502')).toContainText(`Aprobado${EMPRESAS_DEMO[1]}Logística apagadaNo entraLogística apagada`);
    await expect(fila(page, 'FLIT-DEMO-503')).toContainText('Ya entra · agregadaAgregada por Laura Demo el 20 oct.');
    await expect(fila(page, 'FLIT-DEMO-504')).toContainText('No entraAprobado antes de habilitar la logística');
    await expect(fila(page, 'FLIT-DEMO-505')).toContainText('No entraCerrado por depuración');
    await expect(fila(page, 'FLIT-DEMO-506')).toContainText('No entraSin compañía');
    await expect(page.getByText('6 trámites · página 1 de 1')).toBeVisible();
    expect(s.busquedas.at(-1)).toEqual({ filtro: 'todos', ventanaDias: 30, pagina: 1 });
    // «Ver» + «Registrar…» en todas; «Quitar…», solo en lo agregado a mano.
    await expect(tabla(page).getByRole('button')).toHaveCount(6);
    await fila(page, 'FLIT-DEMO-501').getByRole('button', { name: /^Acciones de/ }).click();
    await expect(page.getByRole('menuitem')).toHaveText(['Ver viajes adicionales', 'Registrar viaje adicional…']);
    await page.keyboard.press('Escape');
    await fila(page, 'FLIT-DEMO-502').getByRole('button', { name: /^Acciones de/ }).click();
    await expect(page.getByRole('menuitem', { name: 'Registrar viaje adicional…' })).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByText('El trámite no entra a la cuenta.')).toBeVisible();
    await page.keyboard.press('Escape');
    await fila(page, 'FLIT-DEMO-503').getByRole('button', { name: 'Acciones de ZZC 303, Cambio de color FLIT-DEMO-503' }).click();
    await expect(page.getByRole('menuitem')).toHaveText([
      'Ver viajes adicionales', 'Registrar viaje adicional…', 'Quitar de la cuenta…',
    ]);
  });

  test('cargando, error con «Reintentar» y, al cambiar de filtro con fallo, sin filas viejas', async ({ page }) => {
    const s = await servidorMuro(page);
    let soltar: () => void = () => undefined;
    const espera = new Promise<void>((ok) => { soltar = ok; });
    s.buscar = (route) => espera.then(() => json(route, { error: 'CRUDO' }, 500));
    await entrar(page);
    await expect(page.getByRole('status', { name: 'Cargando el muro de la cuenta…' })).toBeVisible();
    soltar();
    const error = page.getByRole('alert').filter({ hasText: 'No pudimos cargar el muro de la cuenta. Revise la conexión e intente de nuevo.' });
    await expect(error).toBeVisible();
    await expect(page.getByText('CRUDO')).toHaveCount(0);
    s.buscar = null;
    await error.getByRole('button', { name: 'Reintentar' }).click();
    await expect(fila(page, 'FLIT-DEMO-501')).toBeVisible();

    s.buscar = (route) => json(route, { error: 'CRUDO' }, 500);
    await pastilla(page, /^Entregados/).click();
    await expect(error).toBeVisible();
    await expect(tabla(page)).toHaveCount(0);
    // Las cifras de antes tampoco se quedan como si fueran actuales.
    await expect(pastilla(page, /^Todos/)).toHaveText('Todos');
  });

  test('vacío: sin trámites en la ventana, y sin trámites con el filtro («Ver todos»)', async ({ page }) => {
    const s = await servidorMuro(page, { filas: [] });
    await entrar(page);
    await expect(page.getByText('No hay trámites entregados ni aprobados en los últimos 30 días.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Ver todos' })).toHaveCount(0);

    s.filas = [structuredClone(MURO_CUENTA_DEMO.filas[0])];
    await pastilla(page, /^No entran/).click();
    await expect(page.getByText('No hay trámites entregados ni aprobados por fuera de la cuenta en los últimos 30 días.')).toBeVisible();
    await page.getByRole('button', { name: 'Ver todos' }).click();
    await expect(pastilla(page, /^Todos/)).toHaveAttribute('aria-pressed', 'true');
    await expect(fila(page, 'FLIT-DEMO-501')).toBeVisible();
  });

  test('filtro, ventana y página van al servidor; cambiar filtro o ventana vuelve a la primera página', async ({ page }) => {
    const base = MURO_CUENTA_DEMO.filas[0];
    const s = await servidorMuro(page, {
      porPagina: 2,
      filas: [...MURO_CUENTA_DEMO.filas, copia(base, 1, { fechaEstado: '2026-09-01T14:00:00.000Z' }), copia(base, 2, { fechaEstado: '2026-08-01T14:00:00.000Z' })],
    });
    await entrar(page);
    await expect(page.getByText('6 trámites · página 1 de 3')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Página anterior' })).toBeDisabled();
    await page.getByRole('button', { name: 'Página siguiente' }).click();
    await expect(page.getByText('6 trámites · página 2 de 3')).toBeVisible();
    await expect(tabla(page).getByRole('row')).toHaveCount(3);
    // El paginador se vuelve a pintar: el foco queda en el muro, no en el vacío.
    await expect(page.getByRole('region', { name: 'Muro de la cuenta' })).toBeFocused();

    await elegirVentana(page, 60);
    await expect(page.getByText('7 trámites · página 1 de 4')).toBeVisible();
    expect(s.busquedas.at(-1)).toEqual({ filtro: 'todos', ventanaDias: 60, pagina: 1 });
    await elegirVentana(page, 90);
    await expect(pastilla(page, /^Todos/)).toHaveText('Todos (8)');
    await pastilla(page, /^Ya entran/).click();
    await expect(page.getByText('4 trámites · página 1 de 2')).toBeVisible();
    expect(s.busquedas.at(-1)).toEqual({ filtro: 'ya_entran', ventanaDias: 90, pagina: 1 });
  });

  test('una respuesta lenta de un filtro anterior no pisa la del filtro de ahora', async ({ page }) => {
    const s = await servidorMuro(page);
    await entrar(page);
    await expect(fila(page, 'FLIT-DEMO-501')).toBeVisible();
    let soltar: () => void = () => undefined;
    const espera = new Promise<void>((ok) => { soltar = ok; });
    s.buscar = (route, c) => (c.filtro === 'entregados'
      ? espera.then(() => json(route, { ...MURO_CUENTA_DEMO, filas: [copia(MURO_CUENTA_DEMO.filas[0], 77)], total: 1 }))
      : null);
    await pastilla(page, /^Entregados/).click();
    await pastilla(page, /^Aprobados/).click();
    await expect(fila(page, 'FLIT-DEMO-502')).toBeVisible();
    const tarde = page.waitForResponse((r) => r.url().endsWith('/muro/buscar'));
    soltar();
    await tarde;
    await expect(pastilla(page, /^Aprobados/)).toHaveAttribute('aria-pressed', 'true');
    await expect(fila(page, 'FLIT-DEMO-502')).toBeVisible();
    await expect(fila(page, 'FLIT-DEMO-677')).toHaveCount(0);
  });

  test('un 403 al leer saca «Cuenta» de la tira, con el aviso de las otras etapas', async ({ page }) => {
    const s = await servidorMuro(page);
    s.buscar = (route) => json(route, { error: 'CRUDO' }, 403);
    await entrar(page);
    await expect(page.getByRole('alert').filter({ hasText: 'Ya no tiene acceso a «Cuenta».' })).toBeVisible();
    await expect(page).toHaveURL(/\/hoy$/);
    await expect(enlaceEtapa(page, 'cuenta')).toHaveCount(0);
  });
});

test.describe('Épica #15055 · muro de la cuenta: quién lo ve', () => {
  test('sin la función de operar se ve el muro, sin agregar ni quitar', async ({ page }) => {
    await servidorMuro(page);
    await entrar(page, { funciones: [...BASE_MURO, VER] });
    await expect(fila(page, 'FLIT-DEMO-503')).toBeVisible();
    await expect(campo(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Agregar a la cuenta' })).toHaveCount(0);
    await fila(page, 'FLIT-DEMO-503').getByRole('button', { name: /^Acciones de/ }).click();
    await expect(page.getByRole('menuitem')).toHaveText(['Ver viajes adicionales', 'Registrar viaje adicional…']);
  });

  test('sin ver los viajes adicionales, el ⋮ queda solo en lo agregado; sin operar tampoco, no hay columna', async ({ page }) => {
    await servidorMuro(page);
    const sinViajes = BASE_MURO.filter((f) => f !== 'logistica.viajes.ver');
    await entrar(page, { funciones: [...sinViajes, VER, OPERAR] });
    await expect(tabla(page).getByRole('button')).toHaveCount(1);
    await fila(page, 'FLIT-DEMO-503').getByRole('button', { name: /^Acciones de/ }).click();
    await expect(page.getByRole('menuitem')).toHaveText(['Quitar de la cuenta…']);

    await loginAs(page, OPERACIONES_USER, { funciones: [...sinViajes, VER] });
    await page.goto(RUTA);
    await expect(fila(page, 'FLIT-DEMO-503')).toBeVisible();
    await expect(tabla(page).getByRole('button')).toHaveCount(0);
    // Sin Logística ni Viajes adicionales ni Acciones: Placa · Trámite · Estado · Compañía · En la cuenta.
    await expect(tabla(page).getByRole('columnheader')).toHaveCount(5);
  });

  test('«Ver viajes adicionales» abre el detalle del trámite, también de uno entregado; al cerrar, el foco vuelve al ⋮', async ({ page }) => {
    await servidorMuro(page);
    const pedidos: string[] = [];
    await page.route(new RegExp(`/api/flito/logistica/${ENTREGADO.tramiteId}$`), (route) => {
      pedidos.push(route.request().url());
      return json(route, {
        tramiteId: ENTREGADO.tramiteId, idFlit: ENTREGADO.idFlit, placa: 'ZZA101', vin: 'VINDEMO0000000501', propietario: NOMBRES_DEMO[0],
        companiaId: 1, companiaNombre: EMPRESAS_DEMO[0], companiaNit: '900000001', organismoCodigo: '17001', organismoNombre: 'Tránsito Demo',
        docId: null, estado: null, estadoLabel: 'Pendiente', estadoSimple: 'pendiente', estadoSimpleLabel: 'Pendiente', numeroLicencia: null,
        numeroLt: null, actaId: null, motivo: null, actualizadoEn: null, propietarioDocumento: null, combustible: null, tieneFoto: false, eventos: [],
      });
    });
    await page.route(new RegExp(`/api/flito/logistica/tramites/${ENTREGADO.tramiteId}/viajes$`), (route) => json(route, {
      tramiteId: ENTREGADO.tramiteId, idFlit: ENTREGADO.idFlit, gestionaLogistica: true, liquidado: false, bloqueo: null,
      proveedorSugerido: null, envioExterno: null, tarifaVigente: 45000, items: [], totalViajes: 1, totalAdicionales: 0,
    }));
    await entrar(page);
    const menu = fila(page, ENTREGADO.idFlit).getByRole('button', { name: /^Acciones de/ });
    await menu.click();
    await page.getByRole('menuitem', { name: 'Ver viajes adicionales' }).click();
    const detalle = page.getByRole('dialog');
    await expect(detalle.getByRole('region', { name: 'Viajes adicionales' })).toContainText('Este trámite no tiene viajes adicionales.');
    await expect(detalle.getByRole('button', { name: 'Registrar viaje adicional' })).toBeVisible();
    expect(pedidos).toHaveLength(1);
    expect(page.url()).toMatch(/\/flito\/logistica\/cuenta$/);
    await page.keyboard.press('Escape');
    await expect(detalle).toHaveCount(0);
    await expect(menu).toBeFocused();
  });

  test('el proveedor no tiene la etapa, ni por su URL', async ({ page }) => {
    const s = await servidorMuro(page);
    await entrar(page, { user: COORDINADOR, funciones: ['logistica.consola.ver', VER, OPERAR] });
    await expect(page).toHaveURL(/\/hoy$/);
    await expect(page.getByRole('alert').filter({ hasText: 'Ya no tiene acceso a «Cuenta».' })).toBeVisible();
    await expect(tiraEtapas(page).getByRole('link', { name: 'Cuenta' })).toHaveCount(0);
    expect(s.busquedas).toHaveLength(0);
  });
});

test.describe('Épica #15055 · muro de la cuenta: agregar', () => {
  test('placa vacía o mal escrita: lo dice el campo, sin llamar al servidor', async ({ page }) => {
    const s = await servidorMuro(page);
    await entrar(page);
    await agregar(page, ' - ');
    await expect(page.getByRole('alert')).toHaveText('Escriba la placa.');
    await expect(campo(page)).toBeFocused();
    await expect(campo(page)).toHaveAttribute('aria-invalid', 'true');
    await expect(campo(page)).toHaveAccessibleDescription(/^Escriba la placa\./);
    await agregar(page, 'ZZ1');
    await expect(page.getByRole('alert')).toHaveText('Revise la placa: use de 5 a 7 letras y números.');
    expect(s.altas).toHaveLength(0);
  });

  test('agregada: sin espacios ni guion, un solo envío, la fila señalada y la placa solo en el cuerpo', async ({ page }) => {
    const consola: string[] = [];
    page.on('console', (m) => consola.push(m.text()));
    const urls: string[] = [];
    page.on('request', (r) => urls.push(r.url()));
    const s = await servidorMuro(page);
    let soltar: () => void = () => undefined;
    const espera = new Promise<void>((ok) => { soltar = ok; });
    await page.route(/\/muro\/agregar$/, async (route) => { await espera; await route.fallback(); });
    await entrar(page);
    await expect(fila(page, 'FLIT-DEMO-502')).toContainText('No entra');
    await campo(page).fill(`${P2.slice(0, 3).toLowerCase()} - ${P2.slice(3)}`);
    await page.getByRole('button', { name: 'Agregar a la cuenta' }).dblclick();
    await expect(page.getByRole('button', { name: 'Agregando…' })).toBeDisabled();
    soltar();

    await expect(toast(page)).toContainText(`ZZB 202 entró a la cuenta: Traspaso FLIT-DEMO-502 de ${EMPRESAS_DEMO[1]}.`);
    await expect(fila(page, 'FLIT-DEMO-502')).toHaveAttribute('data-marcada', 'true');
    await expect(fila(page, 'FLIT-DEMO-502')).toContainText('Ya entra · agregadaAgregada por Andrés Demo el 21 oct.Recién agregada');
    await expect(pastilla(page, /^Ya entran/)).toHaveText('Ya entran (3)');
    await expect(campo(page)).toHaveValue('');
    await expect(campo(page)).toBeFocused();
    expect(s.altas).toEqual([{ placa: P2 }]);

    // Regla 14: la placa no sale de la pantalla.
    await expect(page).toHaveURL(new RegExp(`${RUTA}$`));
    const guardado = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));
    for (const texto of [...urls, ...consola, guardado]) expect(texto.toUpperCase()).not.toContain(P2);
  });

  test('agregada fuera del filtro: queda de primera y lo dice, hasta cambiar de vista', async ({ page }) => {
    await servidorMuro(page);
    await entrar(page);
    await pastilla(page, /^Entregados/).click();
    await expect(page.getByText('3 trámites · página 1 de 1')).toBeVisible();
    await agregar(page, P2);
    const primera = tabla(page).getByRole('row').nth(1);
    await expect(primera).toContainText('FLIT-DEMO-502');
    await expect(primera).toContainText('Recién agregada · fuera de esta vista');
    await expect(page.getByText('3 trámites · página 1 de 1')).toBeVisible();
    await pastilla(page, /^Todos/).click();
    await expect(fila(page, 'FLIT-DEMO-502')).toBeVisible();
    await expect(page.getByText('Recién agregada')).toHaveCount(0);
  });

  test('agregada sin proveedor: aviso de página que se queda, no un toast', async ({ page }) => {
    await servidorMuro(page, { sinProveedor: true });
    await entrar(page);
    await agregar(page, P2);
    const aviso = page.getByRole('alert').filter({ hasText: 'no tiene proveedor de logística' });
    await expect(aviso).toContainText(`ZZB 202 entró a la cuenta: Traspaso FLIT-DEMO-502 de ${EMPRESAS_DEMO[1]}.`);
    await expect(aviso).toContainText(`${EMPRESAS_DEMO[1]} no tiene proveedor de logística: en «Hoy», Traspaso FLIT-DEMO-502 queda bloqueado hasta que se le asigne uno en «Clientes y proveedores».`);
    await expect(toast(page)).toHaveCount(0);
    await pastilla(page, /^Aprobados/).click();
    await expect(aviso).toBeVisible();
    await aviso.getByRole('button', { name: 'Entendido' }).click();
    await expect(aviso).toHaveCount(0);
  });

  const COMO_REVERSAR = 'hasta reversar la liquidación y volver a liquidarlo: en «Reporte de costos», «Reversar…» y después «Liquidar». Si ya está «Facturado», no se puede reversar.';
  const avisoLiquidado = (page: Page) => page.getByRole('alert').filter({ hasText: 'ya estaba liquidado' });

  test('agregada ya liquidada: aviso de página que se queda hasta cerrarlo, no un toast', async ({ page }) => {
    await servidorMuro(page, { liquidado: true });
    await entrar(page);
    await agregar(page, P2);
    await expect(avisoLiquidado(page)).toContainText('ZZB 202 entró a la cuenta, pero el trámite ya estaba liquidado');
    await expect(avisoLiquidado(page)).toContainText(`La logística de Traspaso FLIT-DEMO-502, de ${EMPRESAS_DEMO[1]}, no se cobra ${COMO_REVERSAR}`);
    await expect(page.getByText('no tiene proveedor de logística')).toHaveCount(0);
    await expect(toast(page)).toHaveCount(0);
    await pastilla(page, /^Aprobados/).click();
    await expect(avisoLiquidado(page)).toBeVisible();
    await avisoLiquidado(page).getByRole('button', { name: 'Entendido' }).click();
    await expect(avisoLiquidado(page)).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Muro de la cuenta' })).toBeFocused();
  });

  test('agregada ya liquidada y sin proveedor: los dos avisos a la vez, y cada uno se cierra solo', async ({ page }) => {
    await servidorMuro(page, { sinProveedor: true, liquidado: true });
    await entrar(page);
    await agregar(page, P2);
    const sinProveedor = page.getByRole('alert').filter({ hasText: 'no tiene proveedor de logística' });
    await expect(sinProveedor).toBeVisible();
    await expect(avisoLiquidado(page)).toBeVisible();
    await expect(toast(page)).toHaveCount(0);
    await sinProveedor.getByRole('button', { name: 'Entendido' }).click();
    await expect(sinProveedor).toHaveCount(0);
    await expect(avisoLiquidado(page)).toBeVisible();
  });

  test('ya entra, sin trámite, no agregable y límite: cada uno con su texto', async ({ page }) => {
    const s = await servidorMuro(page);
    await entrar(page);
    s.filas = s.filas.filter((f) => f.idFlit !== 'FLIT-DEMO-505' && f.idFlit !== 'FLIT-DEMO-506');
    await agregar(page, P1);
    await expect(page.locator('#muro-placa-info')).toHaveText('La placa ya está en la cuenta.');
    await expect(campo(page)).toBeFocused();
    await expect(toast(page)).toHaveCount(0);

    await agregar(page, 'ZZZ999');
    await expect(page.getByRole('alert')).toHaveText('No hay un trámite con esa placa.');
    await expect(page.locator('#muro-placa-info')).toBeEmpty();

    s.agregar = (route) => errorMuro(route, 422, 'NO_AGREGABLE', { motivo: 'cerrado_por_depuracion' });
    await agregar(page, P4);
    await expect(page.getByRole('alert')).toHaveText('No se puede agregar: el trámite se cerró por depuración.');
    s.agregar = (route) => errorMuro(route, 422, 'NO_AGREGABLE', { motivo: 'sin_compania' });
    await agregar(page, P4);
    await expect(page.getByRole('alert')).toHaveText('No se puede agregar: el trámite no tiene compañía.');
    s.agregar = (route) => json(route, { error: 'CRUDO' }, 429);
    await agregar(page, P4);
    await expect(page.getByRole('alert')).toHaveText('Hizo muchos cambios seguidos. Espere un minuto e intente de nuevo.');
    s.agregar = (route) => json(route, { error: 'CRUDO' }, 501);
    await agregar(page, P4);
    await expect(page.getByRole('alert')).toHaveText('No pudimos agregar la placa. Revise la conexión e intente de nuevo.');
    // Lo escrito sigue ahí para reintentar.
    await expect(campo(page)).toHaveValue(P4);
    await expect(page.getByText('CRUDO')).toHaveCount(0);
  });

  test('varios trámites: se elige uno, el fallo se queda en la ventana y se repite con su trámite', async ({ page }) => {
    const otro = copia(APAGADA, 10, { tipoTramite: 'Levantamiento de prenda', estadoFlit: 'entregado' });
    const s = await servidorMuro(page, { filas: [...MURO_CUENTA_DEMO.filas, otro] });
    await entrar(page);
    await agregar(page, P2);
    const dialogo = page.getByRole('dialog', { name: 'Agregar a la cuenta' });
    await expect(dialogo).toBeFocused();
    await expect(dialogo).toContainText('Placa ZZB 202');
    await expect(dialogo).toContainText('La placa tiene 2 trámites por fuera de la cuenta. Elija el que entra a la cuenta de logística.');
    await expect(dialogo.getByRole('radio')).toHaveCount(2);
    const confirmar = dialogo.getByRole('button', { name: 'Agregar a la cuenta' });
    await expect(confirmar).toBeDisabled();
    await expect(dialogo.getByText('Elija un trámite.')).toBeVisible();

    // Cancelar devuelve el foco al campo, con la placa escrita.
    await page.keyboard.press('Escape');
    await expect(dialogo).toHaveCount(0);
    await expect(campo(page)).toBeFocused();
    await expect(campo(page)).toHaveValue(P2);

    await page.keyboard.press('Enter');
    await dialogo.getByRole('radio', { name: /^Levantamiento de prenda · FLIT-DEMO-610/ }).check();
    s.agregar = (route) => json(route, { error: 'CRUDO' }, 500);
    await confirmar.click();
    await expect(dialogo.getByRole('alert')).toHaveText('No pudimos agregar el trámite. Revise la conexión e intente de nuevo.');
    s.agregar = null;
    await confirmar.click();
    await expect(dialogo).toHaveCount(0);
    await expect(toast(page)).toContainText('Levantamiento de prenda FLIT-DEMO-610');
    expect(s.altas.at(-1)).toEqual({ placa: P2, tramiteId: otro.tramiteId });
    await expect(fila(page, 'FLIT-DEMO-610')).toContainText('Ya entra · agregada');
    await expect(fila(page, 'FLIT-DEMO-502')).toContainText('No entra');
    await expect(campo(page)).toBeFocused();
  });

  test('un 403 al agregar lo dice en un toast, sin el error del servidor', async ({ page }) => {
    const s = await servidorMuro(page);
    s.agregar = (route) => json(route, { error: 'CRUDO' }, 403);
    await entrar(page);
    await agregar(page, P2);
    await expect(toast(page)).toContainText('No tiene permiso para cambiar la cuenta de logística.');
    await expect(page.getByText('CRUDO')).toHaveCount(0);
  });
});

test.describe('Épica #15055 · muro de la cuenta: quitar', () => {
  const abrirQuitar = async (page: Page) => {
    await fila(page, AGREGADA.idFlit).getByRole('button', { name: /^Acciones de/ }).click();
    await page.getByRole('menuitem', { name: 'Quitar de la cuenta…' }).click();
    return page.getByRole('dialog', { name: 'Quitar de la cuenta' });
  };

  test('confirma diciendo qué implica, quita y la fila vuelve a «No entra»', async ({ page }) => {
    const s = await servidorMuro(page);
    await entrar(page);
    const dialogo = await abrirQuitar(page);
    await expect(dialogo).toContainText('Placa ZZC 303');
    await expect(dialogo).toContainText(`Cambio de color FLIT-DEMO-503 de ${EMPRESAS_DEMO[1]} sale de la cuenta de logística: deja de aparecer en «Hoy» y, si todavía no está liquidado, su logística no se cobra.`);
    await dialogo.getByRole('button', { name: 'Cancelar' }).click();
    await expect(dialogo).toHaveCount(0);
    await expect(fila(page, 'FLIT-DEMO-503').getByRole('button', { name: /^Acciones de/ })).toBeFocused();
    expect(s.bajas).toHaveLength(0);

    await abrirQuitar(page);
    await dialogo.getByRole('button', { name: 'Quitar de la cuenta' }).click();
    await expect(dialogo).toHaveCount(0);
    await expect(toast(page)).toContainText(`ZZC 303 salió de la cuenta: Cambio de color FLIT-DEMO-503 de ${EMPRESAS_DEMO[1]}.`);
    await expect(page.getByText('ya estaba liquidado')).toHaveCount(0);
    await expect(fila(page, 'FLIT-DEMO-503')).toContainText('No entraLogística apagada');
    await expect(pastilla(page, /^Ya entran/)).toHaveText('Ya entran (1)');
    // La fila conserva su ⋮ («Ver viajes adicionales»): el foco vuelve a él.
    await expect(fila(page, 'FLIT-DEMO-503').getByRole('button', { name: /^Acciones de/ })).toBeFocused();
    expect(s.bajas).toEqual([{ tramiteId: AGREGADA.tramiteId }]);
  });

  test('quitada ya liquidada: aviso de que se sigue cobrando; al volver a agregarla sin aviso, se retira', async ({ page }) => {
    const s = await servidorMuro(page, { liquidado: true });
    await entrar(page);
    const dialogo = await abrirQuitar(page);
    await dialogo.getByRole('button', { name: 'Quitar de la cuenta' }).click();
    await expect(dialogo).toHaveCount(0);
    const aviso = page.getByRole('alert').filter({ hasText: 'ya estaba liquidado' });
    await expect(aviso).toContainText('ZZC 303 salió de la cuenta, pero el trámite ya estaba liquidado');
    await expect(aviso).toContainText(`La logística de Cambio de color FLIT-DEMO-503, de ${EMPRESAS_DEMO[1]}, se sigue cobrando hasta reversar la liquidación y volver a liquidarlo: en «Reporte de costos», «Reversar…» y después «Liquidar». Si ya está «Facturado», no se puede reversar.`);
    await expect(toast(page)).toHaveCount(0);

    // Vuelve a entrar y el servidor ya no avisa: «se sigue cobrando hasta reversar» dejó de ser cierto.
    s.agregar = (route) => json(route, { resultado: 'agregada', fila: AGREGADA }, 201);
    await agregar(page, AGREGADA.placa!);
    await expect(toast(page)).toContainText('ZZC 303 entró a la cuenta');
    await expect(aviso).toHaveCount(0);
  });

  test('con la logística prendida no promete que deja de cobrarse', async ({ page }) => {
    const s = await servidorMuro(page);
    s.filas = s.filas.map((f) => (f.tramiteId === AGREGADA.tramiteId ? { ...f, logistica: 'prendida' as const } : f));
    await entrar(page);
    const dialogo = await abrirQuitar(page);
    await expect(dialogo).toContainText('sale de la cuenta de logística: deja de aparecer en «Hoy».');
    await expect(dialogo).not.toContainText('no se cobra');
  });

  for (const [codigo, porque, texto] of [
    ['EN_RECOGIDA', 'sus documentos ya salieron a recogida', 'No se puede quitar: sus documentos ya salieron a recogida.'],
    ['CON_VIAJES_ADICIONALES', 'tiene viajes adicionales', 'No se puede quitar: el trámite tiene viajes adicionales. Quítelos primero en el detalle del trámite.'],
  ] as const) {
    test(`409: ${porque}, y solo queda cerrar`, async ({ page }) => {
      const s = await servidorMuro(page);
      s.quitar = (route) => errorMuro(route, 409, codigo);
      await entrar(page);
      const dialogo = await abrirQuitar(page);
      await dialogo.getByRole('button', { name: 'Quitar de la cuenta' }).click();
      await expect(dialogo.getByRole('alert')).toHaveText(texto);
      await expect(dialogo.getByRole('button', { name: 'Quitar de la cuenta' })).toHaveCount(0);
      await dialogo.getByRole('button', { name: 'Cerrar' }).last().click();
      await expect(fila(page, 'FLIT-DEMO-503')).toContainText('Ya entra · agregada');
    });
  }

  test('404: ya no estaba agregada, se dice y el muro se actualiza; otro fallo se puede reintentar', async ({ page }) => {
    const s = await servidorMuro(page);
    s.quitar = (route) => json(route, { error: 'CRUDO' }, 500);
    await entrar(page);
    const dialogo = await abrirQuitar(page);
    const confirmar = dialogo.getByRole('button', { name: 'Quitar de la cuenta' });
    await confirmar.click();
    await expect(dialogo.getByRole('alert')).toHaveText('No pudimos quitar el trámite de la cuenta. Revise la conexión e intente de nuevo.');
    // Otra persona lo quitó mientras tanto.
    s.quitar = null;
    s.filas = s.filas.map((f) => (f.tramiteId === AGREGADA.tramiteId ? { ...f, enCuenta: { entra: false, motivo: 'logistica_apagada' } } : f));
    await confirmar.click();
    await expect(dialogo).toHaveCount(0);
    await expect(toast(page)).toContainText('ZZC 303 ya no estaba agregada a la cuenta: Cambio de color FLIT-DEMO-503.');
    await expect(fila(page, 'FLIT-DEMO-503')).toContainText('No entraLogística apagada');
  });

  test('si al quitar falla la lectura de después, el muro dice que no se pudo actualizar', async ({ page }) => {
    const s = await servidorMuro(page);
    await entrar(page);
    const dialogo = await abrirQuitar(page);
    s.buscar = (route) => json(route, { error: 'CRUDO' }, 500);
    await dialogo.getByRole('button', { name: 'Quitar de la cuenta' }).click();
    await expect(page.getByText('No se pudo actualizar.')).toBeVisible();
    s.buscar = null;
    await page.getByRole('button', { name: 'Reintentar' }).click();
    await expect(page.getByText('No se pudo actualizar.')).toHaveCount(0);
    await expect(fila(page, 'FLIT-DEMO-503')).toContainText('No entra');
  });
});

test('Épica #15055 · 375 px: el muro cabe sin scroll horizontal de página', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await servidorMuro(page);
  await entrar(page);
  await expect(page.getByText('Ya entra · agregada')).toBeVisible();
  const desborde = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(desborde).toBeLessThanOrEqual(0);
});
