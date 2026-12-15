// Épica #15021 (B4-UI, fase 2) — `SelectorDireccion` en «Programar entrega» y «Salida externa» (paquetería), y
// «Configuración › Direcciones de entrega» de la consola de Logística (UX `docs/ux/logistica-direcciones-15021.md` §2, §6,
// §8, §11 y D2/D4; B5U la llevó de la tira al menú «Configuración», spec `logistica-consola-etapas-avisos-15021.md` §6.3). Todo con `page.route` y fixtures demo (`direcciones-demo.ts`, `datos-demo.ts`): ninguna dirección,
// contacto ni teléfono reales, y ningún dato personal en un toast.
import type { Locator, Page, Route } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { loginAs, funcionesDe, OPERACIONES_USER } from '../helpers/auth';
import { abrirConfiguracion, abrirEtapa, tiraEtapas } from '../helpers/consolaLogistica';
import {
  AREA, BODEGA, CIA_DIRECCIONES as CIA, CONTACTOS_DEMO, FICHA_DEMO, LIBRETA_DEMO, SEDE,
  libretaLlena, mockLibreta, registrarToasts, type OpcionesLibreta,
} from '../helpers/direcciones-demo';

const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const BASE = [
  ...funcionesDe(OPERACIONES_USER).filter((f) => !f.startsWith('logistica.direcciones.')),
  'logistica.flit.recibir', 'logistica.actas.entregar',
];
const PERMISOS = {
  gestionar: [...BASE, 'logistica.direcciones.ver', 'logistica.direcciones.gestionar'],
  soloVer: [...BASE, 'logistica.direcciones.ver'],
  ninguno: BASE,
} as const;

const OTRA_CIA = { id: 42, nombre: 'Concesionario Demo Sur' };
const PERSONALES = Object.values(CONTACTOS_DEMO).flatMap((c) => [c.nombre, c.telefono]);

const EN_FLIT = {
  generadoEn: '2026-12-11T15:00:00.000Z', umbralAlerta: 3,
  grupos: [{
    compania: { id: CIA.id, nombre: CIA.nombre }, proveedor: null, direccionFicha: { ...FICHA_DEMO },
    tarifaFlitCliente: 9500, diasMax: 2, conAlerta: 0,
    documentos: [{
      documentoId: 'df-1', tramiteId: 'tr-11', idFlit: '48300', tipoTramite: 'Traspaso', tipoDocumento: 'licencia_transito',
      nombreDocumento: 'Licencia de tránsito',
      placa: 'ZZA107', llegoEn: '2026-12-09T15:00:00.000Z', dias: 2, alerta: false,
      llegada: { medio: 'mensajero', mensajeroNombre: 'Ana Prueba', organismo: { codigo: '17001', nombre: 'Tránsito de Loma Verde' } },
    }],
  }],
};
const MENSAJEROS = { companiaId: CIA.id, proveedor: null, mensajeros: [{ id: 3, nombre: 'Carlos Flito', proveedor: null }] };

async function mockConsola(page: Page) {
  await page.route(/\/api\/flito\/logistica\/buscar$/, (r) => json(r, 200, { items: [], total: 0, page: 1, pageSize: 50 }));
  await page.route(/\/api\/flito\/logistica\/facetas/, (r) => json(r, 200, { estados: [], empresas: [], organismos: [], companiasCerrables: [] }));
  await page.route(/\/api\/flito\/logistica\/actas$/, (r) => json(r, 200, []));
  await page.route(/\/api\/flito\/logistica\/pendientes-tramite$/, (r) => json(r, 200, { pendientes: [] }));
}

type Envio = { cuerpo: Record<string, unknown> };
interface OpcionesModal extends OpcionesLibreta {
  permisos?: keyof typeof PERMISOS;
  /** Respuesta del POST: por defecto, éxito. */
  falla?: { status: number; codigo: string; error: string };
  /** La ficha de la compañía que trae «En FLIT» (`direccionFicha`). */
  fichaGrupo?: { direccion: string | null; municipio: string | null };
}

/** «En FLIT» con un documento de la compañía demo y la libreta mockeada; abre «Programar entrega» o «Salida externa». */
async function abrirModal(page: Page, cual: 'programar' | 'salida', o: OpcionesModal = {}) {
  const toasts = await registrarToasts(page);
  await loginAs(page, OPERACIONES_USER, { funciones: [...PERMISOS[o.permisos ?? 'gestionar']] });
  await mockConsola(page);
  const enFlit = o.fichaGrupo ? { ...EN_FLIT, grupos: [{ ...EN_FLIT.grupos[0], direccionFicha: o.fichaGrupo }] } : EN_FLIT;
  await page.route(/\/api\/flito\/logistica\/flit\/en-flit$/, (r) => json(r, 200, enFlit));
  await page.route(/\/api\/flito\/logistica\/flit\/companias\/\d+\/mensajeros$/, (r) => json(r, 200, MENSAJEROS));
  const envios: Envio[] = [];
  let falla = o.falla ?? null;
  const responder = (r: Route) => {
    envios.push({ cuerpo: r.request().postDataJSON() as Record<string, unknown> });
    if (falla) { const f = falla; falla = null; return json(r, f.status, { error: f.error, codigo: f.codigo }); }
    return json(r, 201, { trasladoId: '22222222-2222-4222-8222-222222222222', actaId: 'acta-p', documentos: 1 });
  };
  await page.route(/\/api\/flito\/logistica\/flit\/entregas-programadas$/, responder);
  await page.route(/\/api\/flito\/logistica\/flit\/salidas-externas$/, responder);
  const api = await mockLibreta(page, o);
  await page.goto('/flito/logistica');
  await abrirEtapa(page, 'en-flit');
  await page.getByRole('checkbox', { name: 'Seleccionar Licencia de tránsito ZZA 107' }).check();
  await page.getByRole('button', { name: cual === 'programar' ? 'Programar entrega (1)' : 'Salida externa (1)' }).click();
  const modal = page.getByRole('dialog', { name: cual === 'programar' ? 'Programar entrega' : 'Salida externa' });
  await expect(modal).toBeVisible();
  return { modal, api, toasts, envios };
}

const primariaProgramar = (modal: Locator) => modal.getByRole('button', { name: 'Programar entrega (1)' });
const elegirMensajero = (modal: Locator) => modal.getByRole('combobox', { name: /Mensajero/ }).selectOption({ label: 'Carlos Flito' });
const radio = (modal: Locator, nombre: string) => modal.getByRole('radio', { name: nombre, exact: true });
const guardada = (modal: Locator) => modal.getByRole('combobox', { name: 'Dirección guardada' });
const campo = (modal: Locator, label: string) => modal.getByLabel(label, { exact: true });
const casillaGuardar = (modal: Locator) => modal.getByRole('checkbox', { name: /Guardar para la próxima/ });

async function sinDatosPersonales(toasts: () => Promise<string[]>) {
  const vistos = await toasts();
  for (const t of vistos) for (const p of [...PERSONALES, 'Calle', 'Carrera']) expect(t).not.toContain(p);
}

test.describe('Épica #15021 · B4-UI — selector de dirección en «Programar entrega» (preselección D4)', () => {
  test('con predeterminada: «Una guardada» con ella, su resumen y el POST con `{ direccionId }`', async ({ page }) => {
    const { modal, envios, toasts } = await abrirModal(page, 'programar', { direcciones: LIBRETA_DEMO });
    await expect(radio(modal, 'Una guardada')).toBeChecked();
    await expect(guardada(modal)).toHaveValue(SEDE.id);
    await expect(guardada(modal).locator('option').nth(1)).toHaveText(`${SEDE.alias} (predeterminada) · ${SEDE.municipio}`);
    await expect(modal.getByText(`${SEDE.direccion} · ${SEDE.municipio}`)).toBeVisible();
    await expect(modal.getByText(SEDE.indicaciones ?? '')).toBeVisible();
    await expect(modal.getByText(`Contacto: ${CONTACTOS_DEMO.sede.nombre} · ${CONTACTOS_DEMO.sede.telefono}`)).toBeVisible();
    await expect(guardada(modal)).toHaveAccessibleDescription(/Calle 10 # 43-20/);
    await elegirMensajero(modal);
    await primariaProgramar(modal).click();
    await expect(page.locator('.kit-aviso__texto').filter({ hasText: 'Entrega programada con Carlos Flito' })).toBeVisible();
    expect(envios).toHaveLength(1);
    expect(envios[0].cuerpo.direccion).toEqual({ direccionId: SEDE.id });
    await sinDatosPersonales(toasts);
  });

  test('una sola guardada sin predeterminada: viene esa', async ({ page }) => {
    const { modal } = await abrirModal(page, 'programar', { direcciones: [BODEGA] });
    await expect(radio(modal, 'Una guardada')).toBeChecked();
    await expect(guardada(modal)).toHaveValue(BODEGA.id);
  });

  test('varias sin predeterminada: ninguna elegida; al confirmar, el error y el foco en el select', async ({ page }) => {
    const { modal, envios } = await abrirModal(page, 'programar', { direcciones: [BODEGA, AREA] });
    await expect(radio(modal, 'Una guardada')).toBeChecked();
    await expect(guardada(modal)).toHaveValue('');
    await elegirMensajero(modal);
    await primariaProgramar(modal).click();
    await expect(modal.getByText('Elija una dirección guardada, o cambie a «Otra dirección» o «Sin dirección».')).toBeVisible();
    await expect(guardada(modal)).toBeFocused();
    await expect(guardada(modal)).toHaveAttribute('aria-invalid', 'true');
    expect(envios).toHaveLength(0);
  });

  test('sin guardadas: «Escribir la dirección» con la ficha, sin «Una guardada», y la casilla invita a guardarla', async ({ page }) => {
    const { modal } = await abrirModal(page, 'programar', { direcciones: [] });
    await expect(radio(modal, 'Escribir la dirección')).toBeChecked();
    await expect(radio(modal, 'Una guardada')).toHaveCount(0);
    await expect(campo(modal, 'Dirección (obligatorio)')).toHaveValue(FICHA_DEMO.direccion);
    await expect(campo(modal, 'Municipio (obligatorio)')).toHaveValue(FICHA_DEMO.municipio);
    await expect(modal.getByText('Tomada de la ficha de la compañía.')).toBeVisible();
    await expect(casillaGuardar(modal)).toHaveAccessibleDescription(`${CIA.nombre} aún no tiene direcciones guardadas: si la guarda, la próxima vez viene elegida.`);
  });

  test('sin `.ver`: no se pide la libreta, viene la ficha y no hay «Guardar para la próxima»', async ({ page }) => {
    const { modal, api } = await abrirModal(page, 'programar', { permisos: 'ninguno', direcciones: LIBRETA_DEMO });
    await expect(radio(modal, 'Escribir la dirección')).toBeChecked();
    await expect(campo(modal, 'Dirección (obligatorio)')).toHaveValue(FICHA_DEMO.direccion);
    await expect(casillaGuardar(modal)).toHaveCount(0);
    expect(api.cargas()).toBe(0);
  });

  test('ficha sin dirección y sin guardadas: «Sin dirección» y el POST con `direccion: null`', async ({ page }) => {
    const { modal, envios } = await abrirModal(page, 'programar', {
      direcciones: [], ficha: null, fichaGrupo: { direccion: null, municipio: null },
    });
    await expect(radio(modal, 'Sin dirección')).toBeChecked();
    await expect(modal.getByText('La entrega sale sin dirección: el mensajero confirma con la compañía dónde entregar. No hace falta para seguir.')).toBeVisible();
    await elegirMensajero(modal);
    await primariaProgramar(modal).click();
    await expect.poll(() => envios.length).toBe(1);
    expect(envios[0].cuerpo.direccion).toBeNull();
  });
});

test.describe('Épica #15021 · B4-UI — selector de dirección: estados, «Otra dirección» y errores del API', () => {
  test('cargando: esqueleto con `role="status"` y la primaria deshabilitada hasta que llega la lista', async ({ page }) => {
    const { modal, api } = await abrirModal(page, 'programar', { direcciones: LIBRETA_DEMO, retenerCarga: true });
    await expect(modal.getByRole('status', { name: `Cargando las direcciones guardadas de ${CIA.nombre}` })).toBeVisible();
    await elegirMensajero(modal);
    await expect(primariaProgramar(modal)).toBeDisabled();
    api.soltarCarga();
    await expect(radio(modal, 'Una guardada')).toBeChecked();
    await expect(primariaProgramar(modal)).toBeEnabled();
  });

  test('error al cargar: aviso con «Reintentar», la ficha de respaldo sin casilla; al reintentar, la tabla D4', async ({ page }) => {
    const { modal, api } = await abrirModal(page, 'programar', { direcciones: LIBRETA_DEMO, cargaRota: true });
    await expect(modal.getByRole('alert').filter({ hasText: 'No pudimos cargar las direcciones guardadas.' })).toBeVisible();
    await expect(modal.getByText('Error interno del servidor')).toHaveCount(0);
    await expect(radio(modal, 'Escribir la dirección')).toBeChecked();
    await expect(campo(modal, 'Dirección (obligatorio)')).toHaveValue(FICHA_DEMO.direccion);
    await expect(casillaGuardar(modal)).toHaveCount(0);
    api.repararCarga();
    await modal.getByRole('button', { name: 'Reintentar' }).click();
    await expect(radio(modal, 'Una guardada')).toBeChecked();
    await expect(guardada(modal)).toHaveValue(SEDE.id);
  });

  test('«Otra dirección» sin guardar: `{ libre, guardar: false }` con el contacto en sus campos', async ({ page }) => {
    const { modal, envios, toasts } = await abrirModal(page, 'programar', { direcciones: LIBRETA_DEMO });
    await radio(modal, 'Otra dirección').check();
    await campo(modal, 'Dirección (obligatorio)').fill('Calle 30 # 8-15');
    await campo(modal, 'Municipio (obligatorio)').fill('Valle Alto');
    await campo(modal, 'Contacto (opcional)').fill(CONTACTOS_DEMO.nuevo.nombre);
    await campo(modal, 'Teléfono del contacto (opcional)').fill(CONTACTOS_DEMO.nuevo.telefono);
    await expect(campo(modal, 'Dirección (obligatorio)')).toHaveAttribute('autocomplete', 'off');
    await expect(casillaGuardar(modal)).not.toBeChecked();
    await expect(casillaGuardar(modal)).toHaveAccessibleDescription('Si no la guarda, vale solo para esta entrega.');
    await elegirMensajero(modal);
    await primariaProgramar(modal).click();
    await expect.poll(() => envios.length).toBe(1);
    expect(envios[0].cuerpo.direccion).toEqual({
      libre: {
        direccion: 'Calle 30 # 8-15', municipio: 'Valle Alto', indicaciones: null,
        contactoNombre: CONTACTOS_DEMO.nuevo.nombre, contactoTelefono: CONTACTOS_DEMO.nuevo.telefono,
      },
      guardar: false,
    });
    await expect(page.locator('.kit-aviso__texto').filter({ hasText: 'Entrega programada' })).not.toContainText('quedó guardada');
    await sinDatosPersonales(toasts);
  });

  test('«Guardar para la próxima»: Alias obligatorio, `{ libre: { …, alias }, guardar: true }` y el toast con solo el alias', async ({ page }) => {
    const { modal, envios, toasts } = await abrirModal(page, 'programar', { direcciones: LIBRETA_DEMO });
    await radio(modal, 'Otra dirección').check();
    await campo(modal, 'Dirección (obligatorio)').fill('Calle 30 # 8-15');
    await campo(modal, 'Municipio (obligatorio)').fill('Valle Alto');
    await campo(modal, 'Contacto (opcional)').fill(CONTACTOS_DEMO.nuevo.nombre);
    await casillaGuardar(modal).check();
    await elegirMensajero(modal);
    await primariaProgramar(modal).click();
    await expect(modal.getByText('Escriba un alias para guardarla, o desmarque «Guardar para la próxima».')).toBeVisible();
    await expect(campo(modal, 'Alias (obligatorio)')).toBeFocused();
    expect(envios).toHaveLength(0);

    await campo(modal, 'Alias (obligatorio)').fill('Bodega Sur');
    await primariaProgramar(modal).click();
    await expect(page.locator('.kit-aviso__texto').filter({ hasText: '«Bodega Sur» quedó guardada en las direcciones de la compañía.' })).toBeVisible();
    expect(envios[0].cuerpo.direccion).toEqual({
      libre: {
        direccion: 'Calle 30 # 8-15', municipio: 'Valle Alto', indicaciones: null,
        contactoNombre: CONTACTOS_DEMO.nuevo.nombre, contactoTelefono: null, alias: 'Bodega Sur',
      },
      guardar: true,
    });
    await sinDatosPersonales(toasts);
  });

  test('409 de alias: el error queda en Alias con el foco, sin cerrar el modal', async ({ page }) => {
    const { modal, envios } = await abrirModal(page, 'programar', {
      direcciones: LIBRETA_DEMO,
      falla: { status: 409, codigo: 'DIRECCION_ALIAS_REPETIDO', error: 'Ya existe una dirección activa con ese alias' },
    });
    await radio(modal, 'Otra dirección').check();
    await campo(modal, 'Dirección (obligatorio)').fill('Calle 30 # 8-15');
    await campo(modal, 'Municipio (obligatorio)').fill('Valle Alto');
    await casillaGuardar(modal).check();
    await campo(modal, 'Alias (obligatorio)').fill('Sede principal');
    await elegirMensajero(modal);
    await primariaProgramar(modal).click();
    await expect(modal.getByText('Ya existe una dirección guardada con el alias «Sede principal». Cambie el alias o desmarque «Guardar para la próxima».')).toBeVisible();
    await expect(campo(modal, 'Alias (obligatorio)')).toBeFocused();
    await expect(modal).toBeVisible();
    await expect(modal.getByText('Ya existe una dirección activa con ese alias')).toHaveCount(0);
    expect(envios).toHaveLength(1);
  });

  test('409 de tope (carrera): el error queda en la casilla, con el foco, y al desmarcarla se programa', async ({ page }) => {
    const { modal, envios } = await abrirModal(page, 'programar', {
      direcciones: LIBRETA_DEMO,
      falla: { status: 409, codigo: 'DIRECCIONES_TOPE', error: 'La compañía llegó al máximo de direcciones activas' },
    });
    await radio(modal, 'Otra dirección').check();
    await campo(modal, 'Dirección (obligatorio)').fill('Calle 30 # 8-15');
    await campo(modal, 'Municipio (obligatorio)').fill('Valle Alto');
    await casillaGuardar(modal).check();
    await campo(modal, 'Alias (obligatorio)').fill('Bodega Sur');
    await elegirMensajero(modal);
    await primariaProgramar(modal).click();
    await expect(modal.getByText('Ya hay 50 direcciones guardadas. Desmarque «Guardar para la próxima» para programar con esta dirección.')).toBeVisible();
    await expect(casillaGuardar(modal)).toBeFocused();
    await casillaGuardar(modal).uncheck();
    await primariaProgramar(modal).click();
    await expect.poll(() => envios.length).toBe(2);
    expect(envios[1].cuerpo.direccion).toMatchObject({ guardar: false });
  });

  test('tope de 50: la casilla deshabilitada y descrita por el motivo', async ({ page }) => {
    const { modal } = await abrirModal(page, 'programar', { direcciones: libretaLlena() });
    await radio(modal, 'Otra dirección').check();
    await expect(casillaGuardar(modal)).toBeDisabled();
    await expect(casillaGuardar(modal)).toHaveAccessibleDescription(`${CIA.nombre} ya tiene 50 direcciones guardadas, el máximo. Esta vale solo para esta entrega.`);
    await expect(campo(modal, 'Alias (obligatorio)')).toHaveCount(0);
  });

  test('sin `.gestionar`: «Otra dirección» sin «Guardar para la próxima»', async ({ page }) => {
    const { modal } = await abrirModal(page, 'programar', { permisos: 'soloVer', direcciones: LIBRETA_DEMO });
    await expect(radio(modal, 'Una guardada')).toBeChecked();
    await radio(modal, 'Otra dirección').check();
    await expect(campo(modal, 'Dirección (obligatorio)')).toBeVisible();
    await expect(casillaGuardar(modal)).toHaveCount(0);
  });

  test('con la libreta de solo lectura: «Otra dirección» sin «Guardar para la próxima» (Épica #15055, R41)', async ({ page }) => {
    const { modal } = await abrirModal(page, 'programar', { direcciones: LIBRETA_DEMO, soloLectura: true });
    await expect(radio(modal, 'Una guardada')).toBeChecked();
    await radio(modal, 'Otra dirección').check();
    await expect(campo(modal, 'Dirección (obligatorio)')).toBeVisible();
    await expect(casillaGuardar(modal)).toHaveCount(0);
  });

  test('403 de solo lectura al confirmar: dice por qué, conserva lo escrito y se programa sin guardarla', async ({ page }) => {
    const { modal, envios } = await abrirModal(page, 'programar', {
      direcciones: LIBRETA_DEMO, falla: { status: 403, codigo: 'LIBRETA_SOLO_LECTURA', error: 'CRUDO' },
    });
    await radio(modal, 'Otra dirección').check();
    await campo(modal, 'Dirección (obligatorio)').fill('Calle 30 # 8-15');
    await campo(modal, 'Municipio (obligatorio)').fill('Valle Alto');
    await casillaGuardar(modal).check();
    await campo(modal, 'Alias (obligatorio)').fill('Bodega Sur');
    await elegirMensajero(modal);
    await primariaProgramar(modal).click();
    await expect(modal.getByText('La logística de esta compañía está apagada: puede ver sus direcciones, pero no cambiarlas.')).toBeVisible();
    await expect(modal).not.toContainText('CRUDO');
    await expect(casillaGuardar(modal)).toHaveCount(0);
    await expect(campo(modal, 'Dirección (obligatorio)')).toHaveValue('Calle 30 # 8-15');
    await primariaProgramar(modal).click();
    await expect.poll(() => envios.length).toBe(2);
    expect(envios[1].cuerpo.direccion).toMatchObject({ guardar: false });
  });

  test('422 «ya no está disponible»: la lista se recarga y pide elegir otra, con el foco en el select', async ({ page }) => {
    const { modal, api } = await abrirModal(page, 'programar', {
      direcciones: LIBRETA_DEMO,
      falla: { status: 422, codigo: 'DIRECCION_ENTREGA_NO_DISPONIBLE', error: 'Dirección no disponible' },
    });
    await elegirMensajero(modal);
    await primariaProgramar(modal).click();
    await expect(modal.getByText('La dirección elegida ya no está disponible. Elija otra de la lista, escriba la dirección o elija «Sin dirección».')).toBeVisible();
    await expect(guardada(modal)).toHaveValue('');
    await expect(guardada(modal)).toBeFocused();
    expect(api.cargas()).toBeGreaterThanOrEqual(2);
  });
});

test.describe('Épica #15021 · B4-UI — selector de dirección en «Salida externa»', () => {
  test('solo con «Paquetería», después de la guía y el costo; «Lo recoge un tercero» no lleva dirección', async ({ page }) => {
    const { modal, envios, toasts } = await abrirModal(page, 'salida', { direcciones: LIBRETA_DEMO });
    const leyenda = modal.getByRole('group', { name: 'Dirección de entrega' });
    await expect(leyenda).toBeVisible();
    await expect(radio(modal, 'Una guardada')).toBeChecked();
    // Orden: el costo va antes que el selector.
    const yCosto = (await campo(modal, 'Costo del envío (obligatorio)').boundingBox())?.y ?? 0;
    const ySelector = (await leyenda.boundingBox())?.y ?? 0;
    expect(ySelector).toBeGreaterThan(yCosto);

    await modal.getByRole('radio', { name: /Lo recoge un tercero/ }).check();
    await expect(leyenda).toBeHidden();
    await modal.getByRole('radio', { name: /Paquetería/ }).check();
    await expect(leyenda).toBeVisible();

    await campo(modal, 'Transportadora (obligatorio)').fill('Servientrega Demo');
    await campo(modal, 'Número de guía (obligatorio)').fill('7781-2290');
    await campo(modal, 'Costo del envío (obligatorio)').fill('22500');
    await radio(modal, 'Otra dirección').check();
    await campo(modal, 'Dirección (obligatorio)').fill('Carrera 5 # 1-10');
    await campo(modal, 'Municipio (obligatorio)').fill('Valle Alto');
    await casillaGuardar(modal).check();
    await campo(modal, 'Alias (obligatorio)').fill('Bodega Sur');
    await modal.getByRole('button', { name: 'Registrar salida por paquetería' }).click();
    await expect(page.locator('.kit-aviso__texto').filter({ hasText: '«Bodega Sur» quedó guardada en las direcciones de la compañía.' })).toBeVisible();
    expect(envios[0].cuerpo).toMatchObject({
      medio: 'paqueteria', direccion: { libre: { direccion: 'Carrera 5 # 1-10', municipio: 'Valle Alto', alias: 'Bodega Sur' }, guardar: true },
    });
    await sinDatosPersonales(toasts);
  });
});

// ── Consola: «Configuración › Direcciones de entrega» (D2) ──────────────────────────────────────────────────────────────────

async function abrirConsola(page: Page, o: OpcionesLibreta & { funciones?: string[]; proveedor?: boolean; compania?: boolean } = {}) {
  if (o.compania) {
    // Enlace de compañía: la libreta es solo sin enlace o del proveedor (`soloSinEnlaceOProveedor`), aunque tenga `.ver`.
    const compania = { ...OPERACIONES_USER, id: 41, username: 'e2e_cia', name: 'Compañía Demo', tipoEnlace: 'compania' as const };
    await loginAs(page, compania, { funciones: o.funciones ?? [...PERMISOS.soloVer] });
  } else if (o.proveedor) {
    const coordinador = {
      id: 40, username: 'e2e_coord', name: 'Coordinador Demo', role: 'proveedor' as const, tipoEnlace: 'proveedor',
      allowedPages: ['flito_logistica', 'flito_logistica_ruta'],
    };
    await loginAs(page, coordinador, { funciones: [
      ...BASE.filter((f) => !f.startsWith('logistica.')), 'logistica.consola.ver', 'logistica.actas.listar',
      'logistica.direcciones.ver', 'logistica.direcciones.gestionar',
    ] });
  } else {
    await loginAs(page, OPERACIONES_USER, { funciones: o.funciones ?? [...PERMISOS.gestionar] });
  }
  await mockConsola(page);
  await page.route(/\/api\/flito\/logistica\/flit\/(en-flit|en-camino)$/, (r) => json(r, 200, { generadoEn: '2026-12-11T15:00:00.000Z', umbralAlerta: 3, grupos: [], porCorreo: [] }));
  const api = await mockLibreta(page, o);
  await page.goto('/flito/logistica');
  return api;
}

const abrirDirecciones = (page: Page) => abrirConfiguracion(page, 'direcciones');
const menuConfiguracion = (page: Page) => page.getByRole('menu', { name: 'Configuración de Logística' });
const RUTA_DIRECCIONES = /\/flito\/logistica\/configuracion\/direcciones$/;
const LISTA = `Direcciones de entrega de ${CIA.nombre}`;

test.describe('Épica #15021 · B4-UI — «Configuración › Direcciones de entrega» de la consola', () => {
  test('con `.ver`: la última del menú «Configuración», no es etapa ni cambia la de entrada; tabla a 1366 tras elegir la compañía', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await abrirConsola(page, { direcciones: LIBRETA_DEMO, companias: [CIA, OTRA_CIA] });
    await expect(page).toHaveURL(/\/flito\/logistica\/(hoy|en-camino|en-flit|entregas|historial)$/);
    await expect(tiraEtapas(page).getByRole('link', { name: 'Direcciones de entrega' })).toHaveCount(0);
    await page.getByTestId('configuracion-logistica').click();
    await expect(menuConfiguracion(page).getByRole('menuitem').last()).toContainText('Direcciones de entrega');
    await page.keyboard.press('Escape');
    await abrirDirecciones(page);
    await expect(page.getByRole('heading', { name: 'Direcciones de entrega' })).toBeVisible();
    await expect(page.getByText('Las direcciones de cada compañía. Se eligen al programar una entrega o una salida por paquetería: la predeterminada viene elegida.')).toBeVisible();
    await expect(page.getByText('Elija una compañía para ver sus direcciones de entrega.')).toBeVisible();
    await page.getByRole('combobox', { name: 'Compañía' }).selectOption({ label: CIA.nombre });
    // `FlitTable` nombra la región que envuelve la tabla (su scroll); la lista `<ul>` lleva el nombre ella misma.
    const tabla = page.getByRole('region', { name: LISTA }).getByRole('table');
    await expect(tabla).toBeVisible();
    await expect(tabla.getByText(SEDE.alias)).toBeVisible();
    const ancho = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(ancho).toBeLessThanOrEqual(0);
  });

  test('375 px: la libreta en lista y sin desborde horizontal', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await abrirConsola(page, { direcciones: LIBRETA_DEMO, companias: [CIA, OTRA_CIA] });
    await abrirDirecciones(page);
    await page.getByRole('combobox', { name: 'Compañía' }).selectOption({ label: CIA.nombre });
    await expect(page.getByRole('list', { name: LISTA })).toBeVisible();
    await expect(page.getByRole('table')).toHaveCount(0);
    const ancho = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(ancho).toBeLessThanOrEqual(0);
  });

  test('sin `.ver`: no está en «Configuración», su URL lleva a una etapa con el aviso y no se piden las compañías', async ({ page }) => {
    const api = await abrirConsola(page, { funciones: [...PERMISOS.ninguno] });
    await expect(tiraEtapas(page).getByRole('link').first()).toBeVisible();
    const boton = page.getByTestId('configuracion-logistica');
    if (await boton.isVisible()) {
      await boton.click();
      await expect(menuConfiguracion(page).getByRole('menuitem', { name: /Direcciones de entrega/ })).toHaveCount(0);
      await page.keyboard.press('Escape');
    }
    await page.goto('/flito/logistica/configuracion/direcciones');
    await expect(page.getByText('Ya no tiene acceso a «Direcciones de entrega».')).toBeVisible();
    await expect(page).not.toHaveURL(RUTA_DIRECCIONES);
    expect(api.pedidos.filter((p) => p.ruta === '/companias')).toHaveLength(0);
  });

  test('enlace de compañía con `.ver`: no está en «Configuración», su URL lleva a una etapa con el aviso y no se piden las compañías', async ({ page }) => {
    const api = await abrirConsola(page, { compania: true, direcciones: LIBRETA_DEMO, companias: [CIA] });
    await expect(page).toHaveURL(/\/flito\/logistica\/(hoy|en-camino|en-flit|entregas|historial)$/);
    const boton = page.getByTestId('configuracion-logistica');
    if (await boton.isVisible()) {
      await boton.click();
      await expect(menuConfiguracion(page).getByRole('menuitem', { name: /Direcciones de entrega/ })).toHaveCount(0);
      await page.keyboard.press('Escape');
    }
    await page.goto('/flito/logistica/configuracion/direcciones');
    await expect(page.getByText('Ya no tiene acceso a «Direcciones de entrega».')).toBeVisible();
    await expect(page).not.toHaveURL(RUTA_DIRECCIONES);
    expect(api.pedidos.filter((p) => p.ruta === '/companias')).toHaveLength(0);
  });

  test('proveedor con una sola compañía: viene elegida y con el copy del proveedor', async ({ page }) => {
    await abrirConsola(page, { proveedor: true, direcciones: LIBRETA_DEMO, companias: [CIA] });
    await abrirDirecciones(page);
    await expect(page.getByText('Las direcciones de sus compañías. Se eligen al programar una entrega: la predeterminada viene elegida.')).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Compañía' })).toHaveValue(String(CIA.id));
    await expect(page.getByText(SEDE.alias).first()).toBeVisible();
  });

  test('403 al leer las compañías: sale del menú y vuelve a una etapa con el aviso', async ({ page }) => {
    await abrirConsola(page, { companiasFalla: 403 });
    // A mano (no `abrirConfiguracion`): el 403 saca de la URL de la entrada antes de que se pueda afirmar.
    await page.getByTestId('configuracion-logistica').click();
    await menuConfiguracion(page).getByRole('menuitem', { name: /Direcciones de entrega/ }).click();
    await expect(page.getByText('Ya no tiene acceso a «Direcciones de entrega».')).toBeVisible();
    await expect(page).not.toHaveURL(RUTA_DIRECCIONES);
    await page.getByTestId('configuracion-logistica').click();
    await expect(menuConfiguracion(page).getByRole('menuitem', { name: /Direcciones de entrega/ })).toHaveCount(0);
  });

  test('cargando las compañías: esqueleto con `role="status"`; al llegar, el selector «Compañía» con sus opciones', async ({ page }) => {
    let soltar: () => void = () => {};
    const retenida = new Promise<void>((res) => { soltar = res; });
    await abrirConsola(page, { direcciones: LIBRETA_DEMO });
    // Registrada después que la de `mockLibreta`: gana y retiene el GET hasta `soltar()`.
    await page.route(/\/api\/flito\/logistica\/direcciones\/companias$/, async (r) => {
      await retenida;
      await json(r, 200, [CIA, OTRA_CIA]);
    });
    await abrirDirecciones(page);
    const cargando = page.getByRole('status', { name: 'Cargando las compañías' });
    await expect(cargando).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Compañía' })).toBeDisabled();
    soltar();
    await expect(cargando).toHaveCount(0);
    const selector = page.getByRole('combobox', { name: 'Compañía' });
    await expect(selector).toBeEnabled();
    await expect(selector.getByRole('option')).toHaveText(['Elija una compañía…', CIA.nombre, OTRA_CIA.nombre]);
  });

  test('sin compañías (sin enlace): «Todavía no hay compañías.» y el selector deshabilitado', async ({ page }) => {
    await abrirConsola(page, { companias: [] });
    await abrirDirecciones(page);
    await expect(page.getByText('Todavía no hay compañías.', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Compañía' })).toBeDisabled();
    await expect(page.getByText('Su empresa aún no tiene compañías asignadas.')).toHaveCount(0);
  });

  test('proveedor sin compañías: «Su empresa aún no tiene compañías asignadas.»', async ({ page }) => {
    await abrirConsola(page, { proveedor: true, companias: [] });
    await abrirDirecciones(page);
    await expect(page.getByText('Su empresa aún no tiene compañías asignadas.', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Compañía' })).toBeDisabled();
    await expect(page.getByText('Todavía no hay compañías.')).toHaveCount(0);
  });

  test('error al leer las compañías: copy pulido y «Reintentar»', async ({ page }) => {
    let fallar = true;
    await abrirConsola(page, { direcciones: LIBRETA_DEMO });
    await page.route(/\/api\/flito\/logistica\/direcciones\/companias$/, (r) =>
      (fallar ? json(r, 500, { error: 'Error interno del servidor' }) : json(r, 200, [CIA, OTRA_CIA])));
    await abrirDirecciones(page);
    await expect(page.getByText('No pudimos cargar las compañías. Revise su conexión e inténtelo de nuevo.')).toBeVisible();
    await expect(page.getByText('Error interno del servidor')).toHaveCount(0);
    fallar = false;
    await page.getByRole('button', { name: 'Reintentar' }).click();
    await expect(page.getByText('Elija una compañía para ver sus direcciones de entrega.')).toBeVisible();
  });
});
