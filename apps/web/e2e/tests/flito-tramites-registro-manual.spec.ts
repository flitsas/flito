import { test, expect, type Page, type Route } from '../helpers/fixtures';
import { loginAs, OPERACIONES_USER, funcionesDe, type UsuarioFixture } from '../helpers/auth';

// Bug #15126 — Gestión Trámites. (1) Registro MANUAL de contingencia desde el detalle (SOAT/impuesto → queda pagado),
// solo con la función `tramites.soportes.registrar_manual` y un trámite vigente en Asignado/Entregado/Aprobado.
// (2) La solicitud de lote que omite trámites fuera de Asignado lo dice con frase propia. (3) La selección de filas
// sobrevive a paginar. API mockeado: lista paginada (2 filas en la página 1, 1 en la 2), detalle por id.

const ID = (n: number) => `dddddddd-0000-0000-0000-00000000000${n}`;
const filaDe = (n: number, estado = 'Asignado', extra: Record<string, unknown> = {}) => ({
  tramiteId: ID(n), idFlit: `FLIT-50${n}`, estado, asignado: estado === 'Asignado',
  fuente: 'flit2', tipoTramite: 'Matricula', ciudad: 'Manizales', fechaCreacion: null, fechaAprobacion: null,
  derechoTramiteValor: null, empresaExiste: true, empresaNit: '900111', secretariaEmparejada: true,
  transitoNombre: 'STT Manizales', facturaVentaFlitId: null, companiaNombre: 'Concesionario Norte',
  organismoNombre: 'STT Manizales', vehiculo: { vin: `VIN00000000000${n}`, placa: `PLD00${n}`, marca: 'Mazda', linea: '2', tipoVehiculo: null, tipoServicio: 'Particular' },
  compradorPrincipal: null, compradores: [], soat: null, soatAutogestionado: false, impuesto: null,
  impuestosAutogestionado: false, impuestosAutogestionadoOrganismo: false, excepcionesAutogestion: [],
  vigenciaTramite: 'vigente', listoParaEntregar: false, sincronizadoEn: '2026-11-18T10:00:00.000Z', ...extra,
});

const detalleDe = (n: number, estado: string) => ({
  id: ID(n), idFlit: `FLIT-50${n}`, vigenciaTramite: 'vigente',
  resumen: {
    estado, asignado: estado === 'Asignado', tipoTramite: 'Matricula', fuente: 'flit2', creado: '2026-11-01T10:00:00.000Z',
    aprobado: null, ciudad: 'Manizales', pendientes: ['soat'], listoParaEntregar: false, semaforo: 'amarillo',
    logisticaEstado: null, sincronizadoEn: '2026-11-18T10:00:00.000Z',
  },
  vehiculo: { placa: `PLD00${n}`, vin: `VIN00000000000${n}`, marca: 'Mazda', linea: null, clase: 'Automóvil' },
  propietarios: [],
  gestora: { nombre: 'Concesionario Norte', nit: '900111', existe: true, nombrePersona: null, correoPersona: null },
  costos: { conceptos: [], tieneFacturaVenta: false, total: 0 },
});

const json = (route: Route, status: number, body?: unknown) =>
  route.fulfill({ status, contentType: 'application/json', body: body === undefined ? '' : JSON.stringify(body) });

const conFunciones = (extra: string[], quitar: string[] = []): UsuarioFixture => ({
  ...OPERACIONES_USER,
  funciones: [...new Set([...funcionesDe(OPERACIONES_USER), ...extra])].filter((f) => !quitar.includes(f)),
});
const MANUAL = 'tramites.soportes.registrar_manual';
const BASE = ['tramites.solicitud.pedir_soat', 'tramites.solicitud.pedir_impuestos', 'tramites.tramite.ver_historial', 'tramites.tramite.ver_soportes'];
const CRUDO = 'detalle interno del servidor: no mostrar';

async function montar(page: Page, opts: {
  usuario?: UsuarioFixture; estado?: string; fila?: Record<string, unknown>;
  manual?: { status: number; body: unknown };
  solicitud?: unknown;
} = {}) {
  const estado = opts.estado ?? 'Entregado';
  const registros: { ruta: string; tipo: string | undefined; cuerpo: string }[] = [];
  const listas: string[] = [];
  const solicitudes: unknown[] = [];
  await page.route(/\/api\/flito\/parametrizacion\/proveedores\/selector/, (route) => json(route, 200, [{ id: 'prov-1', nombre: 'Aseguradora Sur' }]));
  await page.route(/\/api\/flito\/tramites\/facetas/, (route) => json(route, 200,
    { estados: ['Asignado', 'Entregado'], tramites: ['Matricula'], ciudades: ['Manizales'], transitos: ['STT Manizales'], concesiones: [] }));
  await page.route(/\/api\/flito\/vistas-columnas\//, (route) => json(route, 500, { error: 'sin vistas' }));
  await page.route(/\/api\/flito\/tramites\?/, (route) => {
    const p = Number(new URL(route.request().url()).searchParams.get('page') ?? '1');
    listas.push(String(p));
    return json(route, 200, p === 2
      ? { items: [filaDe(3, 'Asignado')], total: 51, page: 2, pageSize: 50, marca: 'm' }
      : { items: [filaDe(1, estado, opts.fila), filaDe(2, 'Asignado')], total: 51, page: 1, pageSize: 50, marca: 'm' });
  });
  await page.route(/\/api\/flito\/tramites\/[^/]+\/detalle/, (route) => {
    const n = Number(route.request().url().match(/0000000(\d)\/detalle/)?.[1]);
    return json(route, 200, detalleDe(n, n === 1 ? estado : 'Asignado'));
  });
  await page.route(/\/api\/flito\/tramites\/[^/]+\/(historial|soportes)$/, (route) => json(route, 200, []));
  await page.route(/\/api\/flito\/tramites\/[^/]+\/(soat|impuesto)-manual$/, (route) => {
    const req = route.request();
    registros.push({ ruta: new URL(req.url()).pathname, tipo: req.headers()['content-type'], cuerpo: req.postData() ?? '' });
    const r = opts.manual ?? { status: 200, body: { concepto: 'soat', tramiteId: ID(1), registroId: 'r1', estado: 'pagado', soporteId: 's1' } };
    return json(route, r.status, r.body);
  });
  await page.route(/\/api\/flito\/tramites\/solicitar-soat/, (route) => {
    solicitudes.push(route.request().postDataJSON());
    return json(route, 200, opts.solicitud ?? { enviados: 0, yaEnviados: 0, autogestionados: 0, sinRegistro: 0, fueraDeAsignado: 1 });
  });
  await loginAs(page, opts.usuario ?? conFunciones([...BASE, MANUAL], ['tramites.soportes.descargar']));
  await page.goto('/flito/tramites');
  await expect(page.getByText('FLIT-501').first()).toBeVisible({ timeout: 20_000 });
  return { registros, listas, solicitudes };
}

const detalle = (page: Page) => page.getByRole('dialog', { name: /^(?!Registrar).*FLIT-50\d/ });
const abrir = async (page: Page, n: number) => {
  await page.getByRole('button', { name: `Ver el detalle del trámite FLIT-50${n}` }).click();
  await expect(detalle(page)).toBeVisible();
};
const PDF = { name: 'poliza.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF\n') };
const dialogoManual = (page: Page) => page.getByRole('dialog', { name: /Registrar SOAT manualmente/ });

test.describe('Bug #15126 — registro manual de contingencia desde el detalle', () => {
  test('con la función y un trámite Entregado sin SOAT: el detalle ofrece registrar a mano y NO solicitar', async ({ page }) => {
    await montar(page, { estado: 'Entregado' });
    await abrir(page, 1);
    await expect(detalle(page).getByRole('button', { name: 'Registrar SOAT manualmente' })).toBeVisible();
    await expect(detalle(page).getByRole('button', { name: 'Registrar impuesto manualmente' })).toBeVisible();
    await expect(detalle(page).getByRole('button', { name: 'Solicitar SOAT' })).toHaveCount(0);
  });

  test('sin la función no hay acciones manuales; con un SOAT ya pagado tampoco para ese concepto', async ({ page }) => {
    await montar(page, { usuario: conFunciones(BASE, ['tramites.soportes.descargar', MANUAL]) });
    await abrir(page, 1);
    await expect(detalle(page).getByRole('button', { name: /manualmente/ })).toHaveCount(0);
  });

  test('un SOAT ya pagado no se ofrece registrar de nuevo', async ({ page }) => {
    await montar(page, { fila: { soat: { id: 's1', estado: 'pagado', proveedorSoatNombre: null, valorPagado: 1, enviadoEn: null, pagadoEn: null, estancado: false, motivoRechazo: null } } });
    await abrir(page, 1);
    await expect(detalle(page).getByRole('button', { name: 'Registrar impuesto manualmente' })).toBeVisible();
    await expect(detalle(page).getByRole('button', { name: 'Registrar SOAT manualmente' })).toHaveCount(0);
  });

  test('registrar: adjunta el archivo, manda multipart a soat-manual, cierra, avisa y refresca la lista', async ({ page }) => {
    const esc = await montar(page);
    await abrir(page, 1);
    await detalle(page).getByRole('button', { name: 'Registrar SOAT manualmente' }).click();
    const d = dialogoManual(page);
    await expect(d.getByText(/Queda pagado y no se solicita al gestor/)).toBeVisible();
    await expect(d.getByRole('button', { name: 'Registrar SOAT' })).toBeDisabled();
    await d.getByLabel(/Factura de la aseguradora/).setInputFiles(PDF);
    const antes = esc.listas.length;
    await d.getByRole('button', { name: 'Registrar SOAT' }).click();
    await expect(d).toBeHidden();
    await expect(page.getByRole('status').filter({ hasText: 'registrado: quedó pagado' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Cerrar aviso' })).toBeVisible();
    await expect.poll(() => esc.listas.length).toBeGreaterThan(antes);
    expect(esc.registros).toHaveLength(1);
    expect(esc.registros[0].ruta).toBe(`/api/flito/tramites/${ID(1)}/soat-manual`);
    expect(esc.registros[0].tipo).toContain('multipart/form-data');
    expect(esc.registros[0].cuerpo).toContain('name="archivo"');
  });

  test('un rechazo se explica por su codigo (nunca el error crudo) y deja reintentar', async ({ page }) => {
    await montar(page, { manual: { status: 422, body: { error: CRUDO, codigo: 'comprobante_otro_vehiculo' } } });
    await abrir(page, 1);
    await detalle(page).getByRole('button', { name: 'Registrar SOAT manualmente' }).click();
    const d = dialogoManual(page);
    await d.getByLabel(/Factura de la aseguradora/).setInputFiles(PDF);
    await d.getByRole('button', { name: 'Registrar SOAT' }).click();
    await expect(d.getByRole('alert')).toContainText('parece ser de otro vehículo');
    await expect(page.getByText(CRUDO)).toHaveCount(0);
    await expect(d.getByRole('button', { name: 'Registrar SOAT' })).toBeEnabled();
  });

  test('un PDF protegido pide la contraseña (o el nombre del archivo) y reintenta', async ({ page }) => {
    const esc = await montar(page, { manual: { status: 400, body: { error: CRUDO, codigo: 'PDF_CIFRADO' } } });
    await abrir(page, 1);
    await detalle(page).getByRole('button', { name: 'Registrar SOAT manualmente' }).click();
    const d = dialogoManual(page);
    await d.getByLabel(/Factura de la aseguradora/).setInputFiles(PDF);
    await d.getByRole('button', { name: 'Registrar SOAT' }).click();
    await expect(d.getByText('Este PDF está protegido con contraseña.')).toBeVisible();
    await d.getByLabel('Usar el nombre del archivo como contraseña').uncheck();
    await expect(d.getByLabel('Contraseña', { exact: true })).toBeVisible();
    expect(esc.registros).toHaveLength(1);
  });
});

test.describe('Bug #15126 — solicitar y selección persistente', () => {
  test('el lote que omite trámites fuera de Asignado lo dice con su propia frase', async ({ page }) => {
    await montar(page, { estado: 'Asignado' });
    await page.getByLabel('Seleccionar PLD001').check();
    await page.getByRole('button', { name: /^Solicitar SOAT/ }).click();
    await page.getByRole('combobox').last().selectOption('prov-1');
    await page.getByRole('button', { name: 'Solicitar SOAT', exact: true }).last().click();
    await expect(page.getByRole('dialog', { name: /Resultado de solicitar SOAT/ })).toContainText('ya no está en Asignado');
    await expect(page.getByRole('dialog', { name: /Resultado de solicitar SOAT/ })).not.toContainText('se anuló o se revocó');
  });

  test('marcar en la página 1 y pasar a la 2 conserva la marca y la cuenta dice cuántas hay en otras páginas', async ({ page }) => {
    await montar(page, { estado: 'Asignado' });
    await page.getByLabel('Seleccionar PLD001').check();
    await expect(page.getByText('1 seleccionado', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Siguiente ›' }).click();
    await expect(page.getByText('FLIT-503').first()).toBeVisible();
    await expect(page.getByText('1 seleccionado · 1 en otras páginas', { exact: true })).toBeVisible();
    await expect(page.getByText(/en otras páginas o fuera del filtro actual/)).toBeVisible();
    await page.getByLabel('Seleccionar PLD003').check();
    await expect(page.getByText('2 seleccionados · 1 en otras páginas', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '‹ Anterior' }).click();
    await expect(page.getByLabel('Seleccionar PLD001')).toBeChecked();
    await page.getByRole('button', { name: 'Limpiar selección' }).click();
    await expect(page.getByTestId('barra-tabla')).toHaveCount(0);
  });
});
