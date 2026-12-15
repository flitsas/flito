import { test, expect } from '../helpers/fixtures';
import { loginAs, OPERACIONES_USER, FUNCIONES_POR_ROL } from '../helpers/auth';
import { abrirEtapa, abrirTramites } from '../helpers/consolaLogistica';
import type { OpcionesViajeDto, RegistrarViajeCuerpo, ViajeLogistica, ViajesLogisticaDeTramite } from '@operaciones/shared-types';

// FLITO — Logística: viajes adicionales de un trámite desde el detalle de la consola (HU #12620,
// Feature #12617, Épica #12244; Épica #15055, B3). Diseño: `docs/ux/logistica-viajes-mes-proveedor-15055-slim.md` §2 y §3.
//
// El backend está mockeado con estado: el GET de viajes devuelve lo que el POST y el DELETE dejaron,
// y los totales los calcula el MOCK (como el servidor real): la UI nunca suma. Se verifica el
// cableado de la UI, el gating por función y que ningún precio se escape al acta.

type Page = import('@playwright/test').Page;

const TRAMITE = {
  tramiteId: 'tr-2', idFlit: 'FLIT-2002', placa: 'XYZ789', vin: 'VIN0000000000002', propietario: 'Ana Ruiz',
  companiaId: 5, companiaNombre: 'Concesionario Norte', companiaNit: '900111', organismoCodigo: '05001', organismoNombre: 'STT Medellín',
  docId: 'doc-2', estado: 'recogido', estadoLabel: 'Recogido', estadoSimple: 'registrada', estadoSimpleLabel: 'Registrada',
  numeroLicencia: '100381', numeroLt: 'LT-77', actaId: 'acta-1', motivo: null, actualizadoEn: '2026-07-20T11:00:00Z',
};

const DETALLE = {
  ...TRAMITE, propietarioDocumento: null, combustible: null, tieneFoto: false,
  eventos: [{ id: 'ev-1', estadoAnterior: null, estadoNuevo: 'recogido', actorNombre: 'Mensajero E2E', lat: null, lng: null, motivo: null, origen: 'pwa', creadoEn: '2026-07-20T11:00:00Z' }],
};

const ACTAS = [
  { id: 'acta-1', companiaId: 5, companiaNombre: 'Concesionario Norte', estado: 'generada', estadoLabel: 'Generada', mensajeroId: null, mensajeroNombre: null, documentos: 1, receptorNombre: null, entregadoEn: null, creadoEn: '2026-07-21T08:00:00Z' },
];

const ACTA_DETALLE = {
  acta: ACTAS[0], tienePdf: true, firmaEntrega: false, firmaRecibe: false, entregaNombre: null,
  documentos: [{ id: 'doc-2', placa: 'XYZ789', secretaria: 'STT Medellín', propietario: 'Ana Ruiz', numeroLicencia: '100381', numeroLt: 'LT-77', estado: 'en_acta', estadoLabel: 'En acta', idFlit: 'FLIT-2002' }],
  bitacora: [
    { id: 'ev-9', documentoId: 'doc-2', placa: 'XYZ789', tipo: 'acta_organismo', estadoAnterior: 'recogido', estadoNuevo: 'en_acta', actorNombre: 'Operaciones E2E', motivo: null, origen: 'web', creadoEn: '2026-07-21T08:00:00Z' },
    { id: 'ev-8', documentoId: 'doc-2', placa: 'XYZ789', tipo: 'destino_registrado', estadoAnterior: 'en_acta', estadoNuevo: 'en_acta', actorNombre: 'Operaciones E2E', motivo: 'Dirección por confirmar', origen: 'web', creadoEn: '2026-07-21T07:50:00Z' },
    { id: 'ev-7', documentoId: 'doc-2', placa: 'XYZ789', tipo: 'acta_cliente', estadoAnterior: 'en_acta', estadoNuevo: 'en_acta', actorNombre: 'Operaciones E2E', motivo: null, origen: 'web', creadoEn: '2026-07-21T07:40:00Z' },
  ],
};

const FACETAS = {
  estados: ['pendiente', 'registrada', 'despachada', 'entregada', 'novedad'],
  empresas: [{ nit: '900111', nombre: 'Concesionario Norte' }],
  organismos: [{ codigo: '05001', nombre: 'STT Medellín' }],
  companiasCerrables: [], mensajeros: [{ id: 9, nombre: 'Mensajero E2E', proveedorId: null }],
};

const NORTE = { id: 'p-norte', nombre: 'Transportes Demo Norte' };
const SUR = { id: 'p-sur', nombre: 'Mensajería Demo Sur' };
const OPCIONES: OpcionesViajeDto = {
  causales: [
    { id: 'm-dev', nombre: 'Devolución', exigeDetalle: false },
    { id: 'm-segunda', nombre: 'Segunda entrega', exigeDetalle: false },
    { id: 'm-otro', nombre: 'Otro', exigeDetalle: true },
  ],
  proveedores: [SUR, NORTE],
};

const VIAJE_2: ViajeLogistica = {
  id: 'vj-2', numero: 2, modo: 'inicial', valor: 45000, tarifaVigente: 45000, motivoId: 'm-dev', motivoNombre: 'Devolución', motivoDetalle: null,
  gestor: 'proveedor', proveedorId: NORTE.id, proveedorNombre: NORTE.nombre, transportadora: null,
  registradoPorId: 7, registradoPorNombre: 'Ana Ríos', registradoEn: '2026-09-15T15:12:00Z',
};
/** Un viaje de antes de B3: no se sabe quién lo hizo. */
const VIAJE_VIEJO: ViajeLogistica = { ...VIAJE_2, id: 'vj-3', numero: 3, gestor: null, proveedorId: null, proveedorNombre: null };

const RUTA_VIAJES = /\/api\/flito\/logistica\/tramites\/tr-2\/viajes(\/[^/?]+)?$/;
const RUTA_OPCIONES = /\/api\/flito\/logistica\/viajes\/opciones$/;
const json = (status: number, cuerpo: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(cuerpo) });

async function mockConsola(page: Page) {
  await page.route(/\/api\/flito\/logistica\/facetas/, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FACETAS) }));
  await page.route(/\/api\/flito\/logistica\/actas$/, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ACTAS) }));
  await page.route(/\/api\/flito\/logistica\/actas\/acta-1$/, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ACTA_DETALLE) }));
  await page.route(/\/api\/flito\/logistica\/buscar$/, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [TRAMITE], total: 1, page: 1, pageSize: 50 }) }));
  await page.route(/\/api\/flito\/logistica\/tr-2$/, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(DETALLE) }));
}

type EstadoMock = Partial<Pick<ViajesLogisticaDeTramite, 'gestionaLogistica' | 'bloqueo' | 'tarifaVigente' | 'items' | 'proveedorSugerido' | 'envioExterno'>>;

/** GET/POST/DELETE con estado, totales calculados como el servidor. Devuelve los cuerpos y las claves capturados. */
async function mockViajes(page: Page, estado: EstadoMock = {}) {
  const items: ViajeLogistica[] = [...(estado.items ?? [VIAJE_2])];
  const tarifaVigente = estado.tarifaVigente === undefined ? 45000 : estado.tarifaVigente;
  const proveedorSugerido = estado.proveedorSugerido === undefined ? NORTE : estado.proveedorSugerido;
  const posts: RegistrarViajeCuerpo[] = [];
  const claves: string[] = [];
  const deletes: string[] = [];
  const cuerpo = (): ViajesLogisticaDeTramite => ({
    tramiteId: 'tr-2', idFlit: 'FLIT-2002', gestionaLogistica: estado.gestionaLogistica ?? true, liquidado: !!estado.bloqueo,
    bloqueo: estado.bloqueo ?? null, proveedorSugerido, envioExterno: estado.envioExterno ?? null,
    tarifaVigente, items, totalViajes: 1 + items.length, totalAdicionales: items.reduce((t, v) => t + v.valor, 0),
  });
  await page.route(RUTA_OPCIONES, (route) => route.fulfill(json(200, OPCIONES)));
  await page.route(RUTA_VIAJES, async (route) => {
    const req = route.request();
    if (req.method() === 'GET') return route.fulfill(json(200, cuerpo()));
    if (req.method() === 'POST') {
      const body = req.postDataJSON() as RegistrarViajeCuerpo;
      posts.push(body);
      claves.push(req.headers()['idempotency-key'] ?? '');
      // Como el servidor: el siguiente ordinal, sin renumerar lo quitado.
      const numero = (items.length ? items[items.length - 1].numero : 1) + 1;
      const proveedor = body.gestor === 'proveedor' ? OPCIONES.proveedores.find((p) => p.id === body.proveedorId) : undefined;
      const nuevo: ViajeLogistica = {
        id: `vj-${numero}`, numero, modo: body.modo, valor: body.modo === 'inicial' ? (tarifaVigente as number) : body.valor, tarifaVigente,
        motivoId: body.motivoId, motivoNombre: OPCIONES.causales.find((c) => c.id === body.motivoId)!.nombre, motivoDetalle: body.motivoDetalle ?? null,
        gestor: body.gestor, proveedorId: proveedor?.id ?? null, proveedorNombre: proveedor?.nombre ?? null,
        transportadora: body.gestor === 'tercero' ? body.transportadora : null,
        registradoPorId: 7, registradoPorNombre: 'Operaciones E2E', registradoEn: '2026-09-16T10:00:00Z',
      };
      items.push(nuevo);
      return route.fulfill(json(201, nuevo));
    }
    if (req.method() === 'DELETE') {
      const id = req.url().split('/').pop()!;
      deletes.push(id);
      const i = items.findIndex((v) => v.id === id);
      if (i >= 0) items.splice(i, 1);
      return route.fulfill({ status: 204 });
    }
    return route.fallback();
  });
  return { posts, claves, deletes };
}

async function abrirDetalle(page: Page) {
  // Épica #15021 (bloque 5): la tabla de trámites vive en «Historial › Todos los trámites aprobados».
  await abrirTramites(page);
  await page.getByRole('row', { name: /XYZ789/ }).getByRole('button', { name: 'Detalle' }).click();
  await expect(page.getByRole('dialog')).toContainText('Trámite FLIT');
}

const seccion = (page: Page) => page.getByRole('region', { name: 'Viajes adicionales' });
/** Los totales del encabezado; mientras carga, el esqueleto también es `status`. */
const total = (page: Page) => seccion(page).getByRole('status').filter({ hasText: / viajes? · / });
const BOTON = 'Registrar viaje adicional';
async function abrirRegistro(page: Page) {
  await seccion(page).getByRole('button', { name: BOTON }).click();
  const modal = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: BOTON }) });
  await expect(modal.getByLabel('Motivo (obligatorio)')).toBeFocused();
  return modal;
}

test.describe('FLITO — Logística · viajes adicionales', () => {
  test('registrar con la tarifa y el proveedor sugerido: POST sin valor; la lista y el total vienen del servidor', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    const { posts } = await mockViajes(page);
    await abrirDetalle(page);

    const s = seccion(page);
    await expect(total(page)).toHaveText('1 viaje · $ 45.000');
    // La fila: número y motivo, valor, quién lo hizo, cómo se fijó el valor y quién lo registró. Un viaje no se edita.
    const fila = s.getByRole('listitem').filter({ hasText: 'Viaje 2' });
    await expect(fila).toContainText('Viaje 2 · Devolución');
    await expect(fila).toContainText('$ 45.000');
    await expect(fila).toContainText('Lo hizo: Transportes Demo Norte');
    await expect(fila).toContainText('Tarifa de la compañía · Ana Ríos,');
    await expect(s.getByRole('button', { name: /Editar/ })).toHaveCount(0);

    const modal = await abrirRegistro(page);
    await expect(modal).toContainText('Placa XYZ 789 · Trámite FLIT-2002');
    await expect(modal.getByRole('radio', { name: /La tarifa de la compañía: \$\s45\.000/ })).toBeChecked();
    await expect(modal.getByRole('radio', { name: 'Un proveedor de logística' })).toBeChecked();
    await expect(modal.getByLabel('Proveedor (obligatorio)')).toHaveValue(NORTE.id);
    await expect(modal.getByText('Es el de la compañía. Puede elegir otro.')).toBeVisible();

    // El botón no se apaga por lo que falta: al pulsarlo lo dice en el campo y lleva el foco.
    await modal.getByRole('button', { name: 'Registrar viaje' }).click();
    await expect(modal.getByText('Elija el motivo.')).toBeVisible();
    await expect(modal.getByLabel('Motivo (obligatorio)')).toBeFocused();
    expect(posts).toHaveLength(0);

    await modal.getByLabel('Motivo (obligatorio)').selectOption('m-segunda');
    await expect(modal.getByText('Elija el motivo.')).toHaveCount(0);
    await modal.getByRole('button', { name: 'Registrar viaje' }).click();
    await expect(modal).toHaveCount(0);
    expect(posts).toEqual([{ modo: 'inicial', gestor: 'proveedor', proveedorId: NORTE.id, motivoId: 'm-segunda' }]);
    await expect(s.getByRole('listitem').filter({ hasText: 'Viaje 3 · Segunda entrega' })).toContainText('Lo hizo: Transportes Demo Norte');
    await expect(total(page)).toContainText('2 viajes · $ 90.000');
    await expect(total(page)).toContainText('Viaje 3 registrado.');
    await expect(s.getByRole('button', { name: BOTON })).toBeFocused();
  });

  test('un tercero, «Otro» y otro valor: pide cada dato en su campo y los manda', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    const { posts } = await mockViajes(page);
    await abrirDetalle(page);

    const modal = await abrirRegistro(page);
    await modal.getByLabel('Motivo (obligatorio)').selectOption('m-otro');
    await modal.getByRole('radio', { name: /Un tercero/ }).check();
    await modal.getByRole('radio', { name: 'Otro valor' }).check();
    await modal.getByRole('button', { name: 'Registrar viaje' }).click();
    await expect(modal.getByText('Escriba el motivo.')).toBeVisible();
    await expect(modal.getByText('Escriba el nombre de la transportadora.')).toBeVisible();
    await expect(modal.getByText('Escriba un valor mayor que $ 0.')).toBeVisible();
    const detalle = modal.getByLabel('¿Cuál fue el motivo? (obligatorio)');
    await expect(detalle).toBeFocused();
    await expect(detalle).toHaveAttribute('maxlength', '300');
    await expect(modal.getByText('No escriba datos personales.')).toBeVisible();

    await detalle.fill('El cliente pidió la entrega en la sede norte');
    await modal.getByLabel('Transportadora (obligatorio)').fill('Paquetería Demo');
    const valor = modal.getByLabel('Valor en pesos (obligatorio)');
    await valor.fill('1.5');
    await expect(modal.getByText('Use solo números, sin decimales.')).toBeVisible();
    await valor.fill('62.000');
    await modal.getByRole('button', { name: 'Registrar viaje' }).click();
    await expect(modal).toHaveCount(0);
    expect(posts).toEqual([{
      modo: 'manual', valor: 62000, gestor: 'tercero', transportadora: 'Paquetería Demo', motivoId: 'm-otro',
      motivoDetalle: 'El cliente pidió la entrega en la sede norte',
    }]);
    const nueva = seccion(page).getByRole('listitem').filter({ hasText: 'Viaje 3 · Otro' });
    await expect(nueva).toContainText('El cliente pidió la entrega en la sede norte');
    await expect(nueva).toContainText('Lo hizo: Paquetería Demo (tercero)');
    await expect(nueva).toContainText('Valor escrito · la tarifa era $ 45.000');
    await expect(total(page)).toContainText('2 viajes · $ 107.000');
  });

  test('el envío ya cobrado se avisa sin impedir; sin proveedor sugerido hay que elegir uno', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    const { posts } = await mockViajes(page, {
      items: [], proveedorSugerido: null, envioExterno: { valor: 18000, medio: 'paqueteria', transportadora: 'Paquetería Demo' },
    });
    await abrirDetalle(page);
    await expect(seccion(page).getByText('Este trámite no tiene viajes adicionales. Si hubo otro viaje, regístrelo aquí.')).toBeVisible();

    const modal = await abrirRegistro(page);
    await expect(modal.getByText('Este trámite ya tiene un envío cobrado')).toBeVisible();
    await expect(modal.getByText('Paquetería Demo, por paquetería: $ 18.000. Registre este viaje solo si fue otro, aparte de ese envío.')).toBeVisible();
    await expect(modal.getByText('La compañía no tiene proveedor de logística.')).toBeVisible();
    await modal.getByLabel('Motivo (obligatorio)').selectOption('m-dev');
    await modal.getByRole('button', { name: 'Registrar viaje' }).click();
    await expect(modal.getByText('Elija el proveedor.')).toBeVisible();
    await modal.getByLabel('Proveedor (obligatorio)').selectOption(SUR.id);
    await modal.getByRole('button', { name: 'Registrar viaje' }).click();
    await expect(modal).toHaveCount(0);
    expect(posts).toEqual([{ modo: 'inicial', gestor: 'proveedor', proveedorId: SUR.id, motivoId: 'm-dev' }]);
  });

  test('tras un fallo de red, reintentar usa la misma clave; si se cambia algo, otra', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    const { claves } = await mockViajes(page);
    const fallidas: string[] = [];
    await page.route(RUTA_VIAJES, async (route) => {
      if (route.request().method() !== 'POST' || fallidas.length >= 2) return route.fallback();
      fallidas.push(route.request().headers()['idempotency-key']);
      return route.fulfill(json(500, { error: 'SQL crudo' }));
    });
    await abrirDetalle(page);
    const modal = await abrirRegistro(page);
    await modal.getByLabel('Motivo (obligatorio)').selectOption('m-dev');
    const registrar = modal.getByRole('button', { name: 'Registrar viaje' });
    await registrar.click();
    await expect(modal.getByText('No pudimos registrar el viaje. Revise la conexión e intente de nuevo: no quedará repetido.')).toBeVisible();
    await expect(modal).not.toContainText('SQL crudo');
    await registrar.click();
    await expect.poll(() => fallidas.length).toBe(2);
    expect(fallidas[1]).toBe(fallidas[0]);
    await modal.getByLabel('Motivo (obligatorio)').selectOption('m-segunda');
    await registrar.click();
    await expect(modal).toHaveCount(0);
    expect(claves).toHaveLength(1);
    expect(claves[0]).not.toBe(fallidas[0]);
  });

  test('quitar un viaje se confirma en la fila y el total baja con el GET', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    const { deletes } = await mockViajes(page, { items: [VIAJE_2, { ...VIAJE_VIEJO, modo: 'manual', valor: 62000 }] });
    await abrirDetalle(page);

    const s = seccion(page);
    await expect(total(page)).toHaveText('2 viajes · $ 107.000');
    await expect(s.getByRole('listitem').filter({ hasText: 'Viaje 3' })).toContainText('Lo hizo: Sin registrar');
    await s.getByRole('button', { name: 'Quitar viaje 3' }).click();
    await expect(s.getByText('Se quita el viaje 3, de $ 62.000, y deja de cobrarse. Un viaje no se edita: para corregirlo, quítelo y regístrelo de nuevo.')).toBeVisible();
    // Sin DELETE todavía; el foco entra en «Cancelar» y Cancelar devuelve la fila.
    expect(deletes).toHaveLength(0);
    await expect(s.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    await s.getByRole('button', { name: 'Cancelar' }).click();
    await expect(s.getByRole('button', { name: 'Quitar viaje 3' })).toBeFocused();

    await s.getByRole('button', { name: 'Quitar viaje 3' }).click();
    await s.getByRole('button', { name: 'Quitar viaje', exact: true }).click();
    await expect.poll(() => deletes).toEqual(['vj-3']);
    await expect(s.getByRole('listitem').filter({ hasText: 'Viaje 3' })).toHaveCount(0);
    await expect(total(page)).toContainText('1 viaje · $ 45.000');
    // Sigue abierto el detalle: quitar no cierra nada.
    await expect(page.getByRole('dialog')).toContainText('Línea de tiempo');
  });

  test('sin logistica.viajes.ver la sección no existe ni se pide al API', async ({ page }) => {
    const sinVer = FUNCIONES_POR_ROL.admin.filter((f) => !f.startsWith('logistica.viajes.'));
    await loginAs(page, OPERACIONES_USER, { funciones: sinVer });
    await mockConsola(page);
    let peticiones = 0;
    await page.route(RUTA_VIAJES, (route) => { peticiones += 1; return route.fulfill(json(200, {})); });
    await abrirDetalle(page);

    await expect(page.getByRole('dialog')).toContainText('Línea de tiempo');
    await expect(seccion(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: BOTON })).toHaveCount(0);
    expect(peticiones).toBe(0);
  });

  test('con .ver pero sin .registrar ni .quitar: lista y total, ningún botón', async ({ page }) => {
    const soloVer = FUNCIONES_POR_ROL.admin.filter((f) => f !== 'logistica.viajes.registrar' && f !== 'logistica.viajes.quitar');
    await loginAs(page, OPERACIONES_USER, { funciones: soloVer });
    await mockConsola(page);
    await mockViajes(page);
    await abrirDetalle(page);

    const s = seccion(page);
    await expect(total(page)).toHaveText('1 viaje · $ 45.000');
    await expect(s.getByRole('button')).toHaveCount(0);
  });

  for (const [bloqueo, titulo, texto, chip] of [
    ['liquidado', 'El trámite está liquidado', 'No se pueden registrar ni quitar viajes. Para cambiarlos, reverse la liquidación en «Reporte de costos».', 'Liquidado'],
    ['facturado', 'El trámite está facturado', 'No se pueden registrar ni quitar viajes, y la liquidación ya no se puede reversar.', 'Facturado'],
  ] as const) {
    test(`trámite ${bloqueo}: la lista se ve con su causa, sin registrar ni quitar`, async ({ page }) => {
      await loginAs(page, OPERACIONES_USER);
      await mockConsola(page);
      await mockViajes(page, { bloqueo });
      await abrirDetalle(page);

      const s = seccion(page);
      await expect(s.getByText(titulo)).toBeVisible();
      await expect(s.getByText(texto)).toBeVisible();
      await expect(s.getByRole('listitem').filter({ hasText: 'Viaje 2' })).toContainText(chip);
      await expect(s.getByRole('button')).toHaveCount(0);
    });
  }

  test('FLITO no gestiona la logística del trámite: lo dice, sin registrar ni quitar', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    await mockViajes(page, { gestionaLogistica: false, items: [] });
    await abrirDetalle(page);

    const s = seccion(page);
    await expect(s.getByText('FLITO no gestiona la logística de este trámite, así que no se le registran viajes.')).toBeVisible();
    await expect(s.getByRole('button')).toHaveCount(0);
  });

  test('sin tarifa, o en $ 0, la tarifa no se puede elegir; el 422 lleva el porqué al valor sin cerrar', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    await mockViajes(page);
    // El 422 gana sobre el mock con estado: Playwright atiende primero la ruta registrada al final.
    await page.route(RUTA_VIAJES, async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      return route.fulfill(json(422, { error: 'crudo', codigo: 'TARIFA_EN_CERO' }));
    });
    await abrirDetalle(page);

    const modal = await abrirRegistro(page);
    await modal.getByLabel('Motivo (obligatorio)').selectOption('m-dev');
    await modal.getByRole('button', { name: 'Registrar viaje' }).click();
    await expect(modal.getByText('La tarifa de la compañía está en $ 0 y no se puede copiar. Escriba el valor.')).toBeVisible();
    await expect(modal.getByRole('radio', { name: 'Otro valor' })).toBeChecked();
    await expect(modal.getByRole('radio', { name: /^La tarifa de la compañía/ })).toBeDisabled();
    await expect(modal.getByLabel('Valor en pesos (obligatorio)')).toBeFocused();
    await expect(modal.getByLabel('Motivo (obligatorio)')).toHaveValue('m-dev');
  });

  test('un motivo que se desactivó mientras tanto: lo dice en el campo, suelta la elección y relee', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    await mockViajes(page);
    await page.route(RUTA_VIAJES, async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      return route.fulfill(json(422, { error: 'crudo', codigo: 'CAUSAL_NO_DISPONIBLE' }));
    });
    await abrirDetalle(page);
    const modal = await abrirRegistro(page);
    await modal.getByLabel('Motivo (obligatorio)').selectOption('m-segunda');
    const relectura = page.waitForRequest(RUTA_OPCIONES);
    await modal.getByRole('button', { name: 'Registrar viaje' }).click();
    await relectura;
    await expect(modal.getByText('Ese motivo ya no está disponible. Elija otro.')).toBeVisible();
    await expect(modal.getByLabel('Motivo (obligatorio)')).toHaveValue('');
  });

  test('el GET falla: solo la sección cae y «Reintentar» la recarga; un 403 no rompe el detalle', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    // Por FASE y no por contador: en dev React.StrictMode monta dos veces y dispara dos GET.
    let fase: 'caido' | 'ok' | 'prohibido' = 'caido';
    await page.route(RUTA_VIAJES, (route) => {
      if (fase === 'caido') return route.fulfill(json(500, { error: 'Se cayó' }));
      if (fase === 'prohibido') return route.fulfill(json(403, { error: 'Sin permiso' }));
      return route.fulfill(json(200, {
        tramiteId: 'tr-2', idFlit: 'FLIT-2002', gestionaLogistica: true, liquidado: false, bloqueo: null, proveedorSugerido: NORTE, envioExterno: null,
        tarifaVigente: 45000, items: [VIAJE_2], totalViajes: 4, totalAdicionales: 99000,
      }));
    });
    await abrirDetalle(page);

    const s = seccion(page);
    await expect(s.getByRole('alert')).toContainText('No pudimos cargar los viajes del trámite. Revise la conexión e intente de nuevo.');
    await expect(page.getByRole('dialog')).toContainText('Línea de tiempo');
    fase = 'ok';
    await s.getByRole('button', { name: 'Reintentar' }).click();
    // Total NO derivable del único item (45.000): si la sección lo sumara en el cliente diría «$ 45.000».
    await expect(total(page)).toHaveText('1 viaje · $ 99.000');

    // Reabrir: ahora el GET responde 403.
    fase = 'prohibido';
    await page.keyboard.press('Escape');
    await page.getByRole('row', { name: /XYZ789/ }).getByRole('button', { name: 'Detalle' }).click();
    await expect(seccion(page).getByText('No tiene permiso para ver los viajes.')).toBeVisible();
    await expect(seccion(page).getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
    await expect(page.getByRole('dialog')).toContainText('Línea de tiempo');
  });

  test('lo liquidaron mientras tanto (409): solo queda «Cerrar» y la lista se bloquea', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    await mockViajes(page);
    await page.route(RUTA_VIAJES, async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      return route.fulfill(json(409, { error: 'crudo', codigo: 'TRAMITE_LIQUIDADO' }));
    });
    await abrirDetalle(page);

    const s = seccion(page);
    const modal = await abrirRegistro(page);
    await modal.getByLabel('Motivo (obligatorio)').selectOption('m-dev');
    await modal.getByRole('button', { name: 'Registrar viaje' }).click();
    await expect(modal.getByText('El trámite ya está liquidado: no se pueden registrar ni quitar viajes.')).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Registrar viaje' })).toHaveCount(0);
    await modal.getByRole('button', { name: 'Cerrar', exact: true }).last().click();
    await expect(modal).toHaveCount(0);
    await expect(s.getByText('El trámite está liquidado')).toBeVisible();
    await expect(s.getByRole('button')).toHaveCount(0);
  });

  test('un usuario de una compañía no ve quién hizo el viaje ni «Registrar viaje adicional»', async ({ page }) => {
    await loginAs(page, { ...OPERACIONES_USER, tipoEnlace: 'compania' });
    await mockConsola(page);
    await mockViajes(page, { items: [{ ...VIAJE_2, gestor: null, proveedorId: null, proveedorNombre: null }] });
    await abrirDetalle(page);

    const s = seccion(page);
    await expect(s.getByRole('listitem').filter({ hasText: 'Viaje 2' })).toContainText('$ 45.000');
    await expect(s.getByText(/Lo hizo/)).toHaveCount(0);
    await expect(s.getByText('Sin registrar')).toHaveCount(0);
    await expect(s.getByRole('button', { name: BOTON })).toHaveCount(0);
  });

  test('el acta no enseña precios ni viajes', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    await mockViajes(page);
    await abrirEtapa(page, 'entregas');
    await page.getByRole('row', { name: /Concesionario Norte/ }).getByRole('button', { name: 'Ver' }).click();
    const acta = page.getByRole('dialog');
    await expect(acta).toContainText('Licencias');
    await expect(acta).toContainText('XYZ789');
    const texto = (await acta.innerText()).toLowerCase();
    expect(texto).not.toContain('$');
    expect(texto).not.toContain('viaje');
    expect(texto).not.toContain('tarifa');
    expect(texto).not.toContain('total');
  });

  test('la bitácora del acta rotula por tipo de evento: sin líneas «Registrada» repetidas', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    await mockViajes(page);
    await abrirEtapa(page, 'entregas');
    await page.getByRole('row', { name: /Concesionario Norte/ }).getByRole('button', { name: 'Ver' }).click();
    const lineas = page.getByRole('dialog').getByRole('listitem');
    await expect(lineas).toHaveCount(3);
    await expect(lineas.nth(0)).toContainText('Acta de organismo firmada');
    await expect(lineas.nth(1)).toContainText('Destino registrado');
    await expect(lineas.nth(1)).toContainText('Dirección por confirmar');
    await expect(lineas.nth(2)).toContainText('Acta a cliente generada');
    for (const i of [0, 1, 2]) {
      await expect(lineas.nth(i)).toContainText('XYZ789');
      await expect(lineas.nth(i)).toContainText('Operaciones E2E');
    }
    await expect(lineas.filter({ hasText: 'Registrada' })).toHaveCount(0);
  });
});
