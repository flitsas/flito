import { test, expect, type Locator, type Page, type Request } from '@playwright/test';
import { loginAs, OPERACIONES_USER, funcionesDe } from '../helpers/auth';

// Épica #15021, B3U-b — «En camino» y «En FLIT» en la consola de Logística, y lo que cuelga de ellas en «Actas»
// (UX `docs/ux/logistica-tramos-en-flit-15021.md`, delta `docs/diseno/epica-15021-n2-b3u-delta.md`). El backend está
// mockeado con las formas de los DTO de F0 (`packages/shared-types/src/flito-logistica-tramos.ts`): lo que se prueba es
// qué pinta la web y qué cuerpo manda. Las reglas del servidor (alcance, estados, transacciones) las prueba la API.
// Sin datos personales: placas, nombres y direcciones demo.

const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json' as const, body: JSON.stringify(body) });

const OPERACIONES_FLIT = [
  ...funcionesDe(OPERACIONES_USER),
  'logistica.flit.recibir', 'logistica.actas.entregar', 'logistica.traslado.anular',
];

const LEASING = { id: 5, nombre: 'Leasing Demo S.A.' };
const CONCESIONARIO = { id: 7, nombre: 'Concesionario Demo S.A.' };
const PROVEEDOR = { id: 'prov-1', nombre: 'Logística Demo' };
const ORGANISMO = { codigo: '17001', nombre: 'Tránsito de Loma Verde' };

const T_ANA = '11111111-1111-4111-8111-111111111111';
const T_PROG = '22222222-2222-4222-8222-222222222222';
const T_PAQ = '33333333-3333-4333-8333-333333333333';
const T_ORG = '44444444-4444-4444-8444-444444444444';
const T_FLIT = '55555555-5555-4555-8555-555555555555';

// ── «En camino» ──────────────────────────────────────────────────────────────────────────────────────────────────────

const docCamino = (o: Record<string, unknown>) => ({
  documentoId: 'dc-1', trasladoId: T_ANA, tramiteId: 'tr-1', idFlit: '48231', tipoTramite: 'Traspaso',
  tipoDocumento: 'licencia_transito', placa: 'ZZA101', compania: LEASING, organismo: ORGANISMO,
  salioEn: '2026-12-13T14:20:00.000Z', noLlego: null, ...o,
});
const EN_CAMINO = {
  generadoEn: '2026-12-13T15:00:00.000Z',
  grupos: [{
    mensajero: { id: 9, nombre: 'Ana Prueba' }, proveedor: PROVEEDOR, ultimoSalioEn: '2026-12-13T14:20:00.000Z', organismos: 1,
    documentos: [
      docCamino({}),
      docCamino({ documentoId: 'dc-2', tramiteId: 'tr-2', idFlit: '48235', placa: 'ZZB202' }),
    ],
  }],
  porCorreo: [{
    llave: { tramiteId: 'tr-c1', tipoDocumento: 'licencia_transito' }, documentoId: null, idFlit: '48236',
    tipoTramite: 'Cambio de color', placa: 'ZZC314', compania: { ...LEASING, proveedorLogisticaId: PROVEEDOR.id },
    organismo: { codigo: '76001', nombre: 'Tránsito de Valle Demo' },
    porque: { tipo: 'exclusion', motivo: 'Destino lejano', porNombre: 'Operador Demo', en: '2026-12-12T15:00:00.000Z' },
  }],
};
const EN_CAMINO_VACIO = { generadoEn: '2026-12-13T15:00:00.000Z', grupos: [], porCorreo: [] };

// ── «En FLIT» ────────────────────────────────────────────────────────────────────────────────────────────────────────

const docFlit = (o: Record<string, unknown>) => ({
  documentoId: 'df-1', tramiteId: 'tr-11', idFlit: '48300', tipoTramite: 'Traspaso', tipoDocumento: 'licencia_transito',
  placa: 'ZZA107', llegoEn: '2026-12-09T15:00:00.000Z',
  llegada: { medio: 'mensajero', mensajeroNombre: 'Ana Prueba', organismo: ORGANISMO }, dias: 4, alerta: true, ...o,
});
const EN_FLIT = {
  generadoEn: '2026-12-13T15:00:00.000Z', umbralAlerta: 3,
  grupos: [
    {
      compania: LEASING, proveedor: PROVEEDOR, direccionFicha: { direccion: 'Calle 10 # 43-20', municipio: 'Loma Verde' },
      tarifaFlitCliente: 9500, diasMax: 4, conAlerta: 1,
      documentos: [
        docFlit({}),
        docFlit({
          documentoId: 'df-2', tramiteId: 'tr-12', idFlit: '48301', placa: 'ZZA112', dias: 1, alerta: false,
          llegada: { medio: 'correo_externo', transportadora: 'Mensajería Demo', organismo: null },
        }),
      ],
    },
    {
      compania: CONCESIONARIO, proveedor: null, direccionFicha: { direccion: null, municipio: null }, tarifaFlitCliente: null,
      diasMax: 2, conAlerta: 0,
      documentos: [docFlit({ documentoId: 'df-3', tramiteId: 'tr-13', idFlit: '48302', placa: 'ZZD424', dias: 2, alerta: false })],
    },
  ],
};
const MENSAJEROS_ENTREGA = {
  companiaId: LEASING.id, proveedor: PROVEEDOR,
  mensajeros: [{ id: 9, nombre: 'Ana Prueba', proveedor: PROVEEDOR }, { id: 3, nombre: 'Carlos Flito', proveedor: null }],
};

// ── «Actas» ──────────────────────────────────────────────────────────────────────────────────────────────────────────

const acta = (o: Record<string, unknown>) => ({
  id: 'acta-p', companiaId: LEASING.id, companiaNombre: LEASING.nombre, estado: 'generada', estadoLabel: 'Generada',
  mensajeroId: 9, mensajeroNombre: 'Ana Prueba', documentos: 2, receptorNombre: null, entregadoEn: null,
  creadoEn: '2026-12-13T14:00:00.000Z', punto: 'cliente', trasladoId: T_PROG,
  tramo: {
    origen: 'flit', medio: 'mensajero', estado: 'registrado', eventoOrigen: 'entrega_programada',
    programadaEn: '2026-12-13T16:20:00.000Z', direccionEntrega: 'Calle 10 # 43-20, Loma Verde', transportadora: null, guia: null,
  },
  ...o,
});
const ACTAS = [
  acta({}),
  acta({
    id: 'acta-q', companiaId: CONCESIONARIO.id, companiaNombre: CONCESIONARIO.nombre, estado: 'despachada', estadoLabel: 'Despachada',
    mensajeroId: null, mensajeroNombre: null, documentos: 1, trasladoId: T_PAQ,
    tramo: {
      origen: 'flit', medio: 'paqueteria', estado: 'en_ruta', eventoOrigen: 'salida_externa', programadaEn: null,
      direccionEntrega: 'Carrera 5 # 1-10, Valle Demo', transportadora: 'Servientrega Demo', guia: '7781-2290',
    },
  }),
  acta({
    id: 'acta-o', companiaId: 8, companiaNombre: 'Renting Demo S.A.S.', mensajeroId: null, mensajeroNombre: null, trasladoId: T_ORG,
    tramo: {
      origen: 'organismo', medio: 'mensajero', estado: 'registrado', eventoOrigen: 'manual', programadaEn: null,
      direccionEntrega: null, transportadora: null, guia: null,
    },
  }),
  acta({
    id: 'acta-f', companiaId: 8, companiaNombre: 'Flota Demo S.A.S.', estado: 'despachada', estadoLabel: 'Despachada',
    punto: 'flit', trasladoId: T_FLIT,
    tramo: {
      origen: 'organismo', medio: 'mensajero', estado: 'en_ruta', eventoOrigen: 'cierre_ot', programadaEn: null,
      direccionEntrega: null, transportadora: null, guia: null,
    },
  }),
];
const MENSAJEROS_ACTA = [
  { id: 3, nombre: 'Carlos Flito', grupo: 'flito' },
  { id: 9, nombre: 'Ana Prueba', grupo: 'proveedor', proveedorNombre: PROVEEDOR.nombre },
];

/** La consola de fondo: lo que piden las pestañas vecinas al entrar. Nada de lo que se prueba aquí. */
async function mockConsola(page: Page, actas: unknown[] = ACTAS) {
  await page.route(/\/api\/flito\/logistica\/buscar$/, (r) => r.fulfill(json({ items: [], total: 0, page: 1, pageSize: 50 })));
  await page.route(/\/api\/flito\/logistica\/facetas/, (r) => r.fulfill(json({ estados: [], empresas: [], organismos: [], companiasCerrables: [] })));
  await page.route(/\/api\/flito\/logistica\/actas$/, (r) => r.fulfill(json(actas)));
  await page.route(/\/api\/flito\/logistica\/pendientes-tramite$/, (r) => r.fulfill(json({ pendientes: [] })));
}

const entrar = async (page: Page, funciones: string[] = OPERACIONES_FLIT) => {
  await loginAs(page, OPERACIONES_USER, { funciones });
};

async function abrirPestana(page: Page, nombre: 'En camino' | 'En FLIT' | 'Actas') {
  await page.goto('/flito/logistica');
  await page.getByRole('tab', { name: nombre === 'Actas' ? /^Actas/ : nombre, exact: nombre !== 'Actas' }).click();
}

const claveDe = (req: Request) => req.headers()['idempotency-key'] ?? '';

const trazar = (lienzo: Locator) => lienzo.evaluate((el: HTMLCanvasElement) => {
  const r = el.getBoundingClientRect();
  const pe = (type: string, x: number, y: number) =>
    el.dispatchEvent(new PointerEvent(type, { clientX: r.left + x, clientY: r.top + y, bubbles: true, pointerId: 1 }));
  pe('pointerdown', 20, 30); pe('pointermove', 90, 60); pe('pointermove', 150, 25); pe('pointerup', 150, 25);
});

test.describe('«En camino» (G1–G3)', () => {
  test('lleno: un grupo por mensajero con su primaria y lo que llega por correo', async ({ page }) => {
    await entrar(page);
    await mockConsola(page);
    await page.route(/\/api\/flito\/logistica\/flit\/en-camino$/, (r) => r.fulfill(json(EN_CAMINO)));
    await abrirPestana(page, 'En camino');

    await expect(page.getByRole('heading', { name: 'En camino a FLIT' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Ana Prueba · Logística Demo/ })).toBeVisible();
    const tabla = page.getByRole('table').first();
    await expect(tabla.getByText('ZZA 101')).toBeVisible();
    await expect(tabla.getByText('ZZB 202')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Recibí todo lo de Ana Prueba (2)' })).toBeEnabled();
    await expect(page.getByRole('button', { name: /Llegan por correo/ })).toBeVisible();
    await expect(page.getByText('ZZC 314')).toBeVisible();
    await expect(page.getByText('«Destino lejano»')).toBeVisible();
  });

  test('vacío: explica cómo llega algo aquí', async ({ page }) => {
    await entrar(page);
    await mockConsola(page);
    await page.route(/\/api\/flito\/logistica\/flit\/en-camino$/, (r) => r.fulfill(json(EN_CAMINO_VACIO)));
    await abrirPestana(page, 'En camino');
    await expect(page.getByText('Nada en camino a FLIT.')).toBeVisible();
    await expect(page.getByRole('button', { name: /Recibí/ })).toHaveCount(0);
  });

  test('error: copy pulido con «Reintentar», que vuelve a pedir y pinta la lista', async ({ page }) => {
    await entrar(page);
    await mockConsola(page);
    // El modo estricto de React (dev) pide dos veces al montar: falla hasta que se pulsa «Reintentar».
    let fallar = true;
    let reintentos = 0;
    await page.route(/\/api\/flito\/logistica\/flit\/en-camino$/, (r) => {
      if (fallar) return r.fulfill(json({ error: 'Error interno' }, 500));
      reintentos += 1;
      return r.fulfill(json(EN_CAMINO));
    });
    await abrirPestana(page, 'En camino');
    await expect(page.getByText('No pudimos cargar lo que viene en camino. Revise su conexión e inténtelo de nuevo.')).toBeVisible();
    await expect(page.getByText('Error interno')).toHaveCount(0);
    fallar = false;
    await page.getByRole('button', { name: 'Reintentar' }).click();
    await expect(page.getByRole('button', { name: 'Recibí todo lo de Ana Prueba (2)' })).toBeVisible();
    expect(reintentos).toBe(1);
  });

  test('recibir con sesión: un POST por mensajero, sin firma, con su Idempotency-Key', async ({ page }) => {
    await entrar(page);
    await mockConsola(page);
    const envios: Array<{ body: unknown; clave: string }> = [];
    // Solo cuentan las lecturas posteriores a la recepción (el modo estricto duplica la del montaje).
    let recargas = 0;
    await page.route(/\/api\/flito\/logistica\/flit\/en-camino$/, (r) => {
      if (envios.length > 0) recargas += 1;
      return r.fulfill(json(EN_CAMINO));
    });
    await page.route(/\/api\/flito\/logistica\/flit\/recepciones$/, (r) => {
      envios.push({ body: r.request().postDataJSON(), clave: claveDe(r.request()) });
      return r.fulfill(json({ recibidos: 2, excepciones: 0, trasladoIds: [T_ANA] }));
    });
    await abrirPestana(page, 'En camino');

    await page.getByRole('button', { name: 'Recibí todo lo de Ana Prueba (2)' }).click();
    await expect(page.getByText('Recibidos en FLIT: 2 documentos de Ana Prueba. Ya están en «En FLIT».')).toBeVisible();
    expect(envios).toHaveLength(1);
    expect(envios[0].body).toEqual({ mensajeroId: 9, trasladoIds: [T_ANA], excepciones: [] });
    expect(envios[0].clave).not.toBe('');
    await expect.poll(() => recargas).toBe(1);
  });

  test('«No llegó» con motivo viaja como excepción de la recepción y el resto se recibe', async ({ page }) => {
    await entrar(page);
    await mockConsola(page);
    await page.route(/\/api\/flito\/logistica\/flit\/en-camino$/, (r) => r.fulfill(json(EN_CAMINO)));
    let cuerpo: unknown = null;
    await page.route(/\/api\/flito\/logistica\/flit\/recepciones$/, (r) => {
      cuerpo = r.request().postDataJSON();
      return r.fulfill(json({ recibidos: 1, excepciones: 1, trasladoIds: [T_ANA] }));
    });
    await abrirPestana(page, 'En camino');

    await page.getByRole('button', { name: 'No llegó: Licencia de tránsito ZZB 202' }).click();
    const modal = page.getByRole('dialog', { name: 'No llegó' });
    const confirmar = modal.getByRole('button', { name: 'Marcar «No llegó»' });
    await expect(confirmar).toBeDisabled();
    await modal.getByLabel('Motivo (obligatorio)').fill('No venía en el sobre');
    await confirmar.click();
    await expect(modal).toBeHidden();
    await expect(page.getByText('No venía en el sobre')).toBeVisible();

    await page.getByRole('button', { name: 'Recibí 1 de Ana Prueba' }).click();
    await expect(page.getByText('Recibido en FLIT: 1 documento de Ana Prueba. El que no llegó sigue en camino con su motivo.')).toBeVisible();
    expect(cuerpo).toEqual({ mensajeroId: 9, trasladoIds: [T_ANA], excepciones: [{ documentoId: 'dc-2', motivo: 'No venía en el sobre' }] });
  });

  test('recepción por correo: transportadora obligatoria, un costo por compañía y las llaves en el cuerpo', async ({ page }) => {
    await entrar(page);
    await mockConsola(page);
    await page.route(/\/api\/flito\/logistica\/flit\/en-camino$/, (r) => r.fulfill(json(EN_CAMINO)));
    const envios: Array<{ body: unknown; clave: string }> = [];
    await page.route(/\/api\/flito\/logistica\/flit\/recepciones\/correo$/, (r) => {
      envios.push({ body: r.request().postDataJSON(), clave: claveDe(r.request()) });
      return r.fulfill(json({ recibidos: 1, excepciones: 0, trasladoIds: [T_ANA] }));
    });
    await abrirPestana(page, 'En camino');

    await page.getByRole('checkbox', { name: 'Seleccionar Licencia de tránsito ZZC 314' }).check();
    await page.getByRole('button', { name: 'Recibir por correo (1)' }).click();
    const modal = page.getByRole('dialog', { name: 'Recibir por correo' });
    await modal.getByRole('button', { name: 'Recibir 1 documento' }).click();
    await expect(modal.getByText('Escriba la transportadora que trajo el envío.')).toBeVisible();
    await expect(modal.getByRole('textbox', { name: /Transportadora/ })).toBeFocused();
    expect(envios).toHaveLength(0);

    await modal.getByRole('textbox', { name: /Transportadora/ }).fill('Mensajería Demo');
    await modal.getByRole('textbox', { name: /Número de guía/ }).fill('7781');
    await modal.getByRole('textbox', { name: /Costo del envío/ }).fill('22.500');
    await modal.getByRole('button', { name: 'Recibir 1 documento' }).click();
    await expect(page.getByText('Recibido en FLIT por correo: 1 documento. Ya está en «En FLIT».')).toBeVisible();
    expect(envios[0].body).toEqual({
      transportadora: 'Mensajería Demo', guia: '7781',
      porCompania: [{ companiaId: LEASING.id, costo: 22500, documentos: [{ tramiteId: 'tr-c1', tipoDocumento: 'licencia_transito' }] }],
    });
    expect(envios[0].clave).not.toBe('');
  });
});

test.describe('«En FLIT» (G4–G7)', () => {
  async function abrirEnFlit(page: Page) {
    await entrar(page);
    await mockConsola(page);
    await page.route(/\/api\/flito\/logistica\/flit\/en-flit$/, (r) => r.fulfill(json(EN_FLIT)));
    await page.route(/\/api\/flito\/logistica\/flit\/companias\/\d+\/mensajeros$/, (r) => r.fulfill(json(MENSAJEROS_ENTREGA)));
    await abrirPestana(page, 'En FLIT');
    await expect(page.getByRole('heading', { name: 'En FLIT', exact: true })).toBeVisible();
  }

  test('lleno: por compañía, con los días y la alerta en texto', async ({ page }) => {
    await abrirEnFlit(page);
    await expect(page.getByText('3 documentos de 2 compañías · 1 con alerta (3 días hábiles o más en FLIT). Marque los que salen.')).toBeVisible();
    await expect(page.getByText('Día 4 · alerta')).toBeVisible();
    await expect(page.getByText('9 dic. · con Ana Prueba').first()).toBeVisible();
    await expect(page.getByText('9 dic. · por correo')).toBeVisible();
    await expect(page.getByText('desde Tránsito de Loma Verde').first()).toBeVisible();
    await expect(page.getByRole('button', { name: /Concesionario Demo S\.A\..*sin dirección en la ficha/ })).toBeVisible();
  });

  test('programar con la dirección de la ficha: mensajero, tarifa y el cuerpo de B4 sin guardar', async ({ page }) => {
    await abrirEnFlit(page);
    let cuerpo: Record<string, unknown> | null = null;
    let clave = '';
    await page.route(/\/api\/flito\/logistica\/flit\/entregas-programadas$/, (r) => {
      cuerpo = r.request().postDataJSON() as Record<string, unknown>;
      clave = claveDe(r.request());
      return r.fulfill(json({ trasladoId: T_PROG, actaId: 'acta-p', documentos: 2 }));
    });

    await page.getByRole('checkbox', { name: 'Seleccionar Licencia de tránsito ZZA 107' }).check();
    await page.getByRole('checkbox', { name: 'Seleccionar Licencia de tránsito ZZA 112' }).check();
    await page.getByRole('button', { name: 'Programar entrega (2)' }).click();
    const modal = page.getByRole('dialog', { name: 'Programar entrega' });
    await expect(modal.getByText(/\$\s9\.500/)).toBeVisible();
    await expect(modal.getByRole('radio', { name: /Escribir la dirección/ })).toBeChecked();
    await expect(modal.getByRole('textbox', { name: 'Dirección (obligatorio)' })).toHaveValue('Calle 10 # 43-20');

    await modal.getByRole('button', { name: 'Programar entrega (2)' }).click();
    await expect(modal.getByText('Elija el mensajero que lleva la entrega.')).toBeVisible();
    await expect(modal.getByRole('combobox', { name: /Mensajero/ })).toBeFocused();
    expect(cuerpo).toBeNull();

    await modal.getByRole('combobox', { name: /Mensajero/ }).selectOption({ label: 'Ana Prueba' });
    await modal.getByRole('textbox', { name: 'Indicaciones (opcional)' }).fill('Portería, oficina 501');
    await modal.getByRole('button', { name: 'Programar entrega (2)' }).click();
    await expect(page.getByText('Entrega programada con Ana Prueba: 2 documentos de Leasing Demo S.A. Despáchela en «Actas» cuando pase a recogerla.')).toBeVisible();
    expect(cuerpo).toEqual({
      companiaId: LEASING.id, documentoIds: ['df-1', 'df-2'], mensajeroId: 9,
      direccion: {
        libre: { direccion: 'Calle 10 # 43-20', municipio: 'Loma Verde', indicaciones: 'Portería, oficina 501', contactoNombre: null, contactoTelefono: null },
        guardar: false,
      },
    });
    expect(clave).not.toBe('');
  });

  test('programar «Sin dirección por ahora» (ficha sin dirección) y sin tarifa: aviso informativo, no bloquea', async ({ page }) => {
    await abrirEnFlit(page);
    let cuerpo: Record<string, unknown> | null = null;
    await page.route(/\/api\/flito\/logistica\/flit\/entregas-programadas$/, (r) => {
      cuerpo = r.request().postDataJSON() as Record<string, unknown>;
      return r.fulfill(json({ trasladoId: T_PROG, actaId: 'acta-x', documentos: 1, sinTarifa: true }));
    });
    await page.getByRole('checkbox', { name: 'Seleccionar Licencia de tránsito ZZD 424' }).check();
    await page.getByRole('button', { name: 'Programar entrega (1)' }).click();
    const modal = page.getByRole('dialog', { name: 'Programar entrega' });
    await expect(modal.getByText('Sin tarifa «Entrega de FLIT a cliente»')).toBeVisible();
    await expect(modal.getByRole('radio', { name: /Sin dirección por ahora/ })).toBeChecked();
    await modal.getByRole('combobox', { name: /Mensajero/ }).selectOption({ label: 'Carlos Flito' });
    await modal.getByRole('button', { name: 'Programar entrega (1)' }).click();
    await expect(page.getByText(/Entrega programada con Carlos Flito: 1 documento de Concesionario Demo S\.A\./)).toBeVisible();
    expect(cuerpo).toEqual({ companiaId: CONCESIONARIO.id, documentoIds: ['df-3'], mensajeroId: 3, direccion: null });
  });

  test('409 con copy por código: lo que ya tiene entrega sale de la lista y nada se programa', async ({ page }) => {
    await abrirEnFlit(page);
    let intentos = 0;
    await page.route(/\/api\/flito\/logistica\/flit\/entregas-programadas$/, (r) => {
      intentos += 1;
      return r.fulfill(json({ error: 'conflicto', codigo: 'LT_YA_EN_TRASLADO', detalle: { documentoIds: ['df-2'] } }, 409));
    });
    await page.getByRole('checkbox', { name: 'Seleccionar Licencia de tránsito ZZA 107' }).check();
    await page.getByRole('checkbox', { name: 'Seleccionar Licencia de tránsito ZZA 112' }).check();
    await page.getByRole('button', { name: 'Programar entrega (2)' }).click();
    const modal = page.getByRole('dialog', { name: 'Programar entrega' });
    await modal.getByRole('combobox', { name: /Mensajero/ }).selectOption({ label: 'Ana Prueba' });
    await modal.getByRole('button', { name: 'Programar entrega (2)' }).click();

    await expect(modal.getByText('No se programó nada.')).toBeVisible();
    await expect(modal.getByText('ZZA 112 ya tiene una entrega en curso. Lo quitamos de esta entrega; revise y vuelva a confirmar.')).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Programar entrega (1)' })).toBeEnabled();
    await expect(modal.getByText('conflicto')).toHaveCount(0);
    expect(intentos).toBe(1);
  });

  test('422 de mensajero no asignable: el error va bajo el select y la lista de mensajeros se recarga', async ({ page }) => {
    await abrirEnFlit(page);
    // Solo cuentan las listas pedidas después del 422 (el modo estricto duplica la del montaje).
    let rechazado = false;
    let recargas = 0;
    await page.route(/\/api\/flito\/logistica\/flit\/companias\/\d+\/mensajeros$/, (r) => {
      if (rechazado) recargas += 1;
      return r.fulfill(json(MENSAJEROS_ENTREGA));
    });
    await page.route(/\/api\/flito\/logistica\/flit\/entregas-programadas$/, (r) => {
      rechazado = true;
      return r.fulfill(json({ error: 'no asignable', codigo: 'MENSAJERO_NO_ASIGNABLE', campo: 'mensajeroId' }, 422));
    });
    await page.getByRole('checkbox', { name: 'Seleccionar Licencia de tránsito ZZA 107' }).check();
    await page.getByRole('button', { name: 'Programar entrega (1)' }).click();
    const modal = page.getByRole('dialog', { name: 'Programar entrega' });
    await modal.getByRole('combobox', { name: /Mensajero/ }).selectOption({ label: 'Ana Prueba' });
    await modal.getByRole('button', { name: 'Programar entrega (1)' }).click();
    await expect(modal.getByText('Ana Prueba ya no está disponible para entregas. Elija otro mensajero.')).toBeVisible();
    await expect(modal.getByRole('combobox', { name: /Mensajero/ })).toHaveValue('');
    await expect.poll(() => recargas).toBe(1);
  });

  test('salida externa por paquetería: transportadora, guía y costo obligatorios', async ({ page }) => {
    await abrirEnFlit(page);
    let cuerpo: Record<string, unknown> | null = null;
    await page.route(/\/api\/flito\/logistica\/flit\/salidas-externas$/, (r) => {
      cuerpo = r.request().postDataJSON() as Record<string, unknown>;
      return r.fulfill(json({ trasladoId: T_PAQ, actaId: 'acta-q', documentos: 1 }));
    });
    await page.getByRole('checkbox', { name: 'Seleccionar Licencia de tránsito ZZA 107' }).check();
    await page.getByRole('button', { name: 'Salida externa (1)' }).click();
    const modal = page.getByRole('dialog', { name: 'Salida externa' });
    await expect(modal.getByRole('radio', { name: /Paquetería/ })).toBeChecked();

    await modal.getByRole('button', { name: 'Registrar salida por paquetería' }).click();
    await expect(modal.getByText('Escriba la transportadora.')).toBeVisible();
    await expect(modal.getByText('Escriba el número de guía: con él se sigue el envío.')).toBeVisible();
    await expect(modal.getByText('Escriba el costo del envío. Si no tuvo costo, escriba 0.')).toBeVisible();
    await expect(modal.getByRole('textbox', { name: 'Transportadora (obligatorio)' })).toBeFocused();
    expect(cuerpo).toBeNull();

    await modal.getByRole('textbox', { name: 'Transportadora (obligatorio)' }).fill('Servientrega Demo');
    await modal.getByRole('textbox', { name: 'Número de guía (obligatorio)' }).fill('7781-2290');
    await modal.getByRole('textbox', { name: 'Costo del envío (obligatorio)' }).fill('$ 22.500');
    await modal.getByRole('button', { name: 'Registrar salida por paquetería' }).click();
    await expect(page.getByText('Salida por paquetería registrada: 1 documento de Leasing Demo S.A., guía 7781-2290. Quedan en tránsito hasta que confirme la entrega.')).toBeVisible();
    expect(cuerpo).toEqual({
      medio: 'paqueteria', companiaId: LEASING.id, documentoIds: ['df-1'], transportadora: 'Servientrega Demo', guia: '7781-2290',
      costo: 22500,
      // La dirección de la ficha tal cual, sin tocarla: libre y sin guardar (B4).
      direccion: { libre: { direccion: 'Calle 10 # 43-20', municipio: 'Loma Verde' }, guardar: false },
    });
  });

  test('salida externa: lo recoge un tercero, con nombre y firma dibujada, sin dirección ni costo', async ({ page }) => {
    await abrirEnFlit(page);
    let cuerpo: { medio?: string; receptor?: { nombre: string; firma: string } } | null = null;
    await page.route(/\/api\/flito\/logistica\/flit\/salidas-externas$/, (r) => {
      cuerpo = r.request().postDataJSON() as typeof cuerpo;
      return r.fulfill(json({ trasladoId: T_PAQ, actaId: 'acta-t', documentos: 1 }));
    });
    await page.getByRole('checkbox', { name: 'Seleccionar Licencia de tránsito ZZA 112' }).check();
    await page.getByRole('button', { name: 'Salida externa (1)' }).click();
    const modal = page.getByRole('dialog', { name: 'Salida externa' });
    await modal.getByRole('radio', { name: /Lo recoge un tercero/ }).check();
    await expect(modal.getByRole('textbox', { name: 'Transportadora (obligatorio)' })).toBeHidden();

    await modal.getByRole('button', { name: 'Entregar al tercero' }).click();
    await expect(modal.getByText('Escriba el nombre de quien recoge.')).toBeVisible();
    await expect(modal.getByText('Falta la firma de quien recoge.')).toBeVisible();
    expect(cuerpo).toBeNull();

    await modal.getByRole('textbox', { name: 'Nombre de quien recoge (obligatorio)' }).fill('Marta Ejemplo');
    await trazar(modal.getByRole('img', { name: /Firma de quien recoge/ }));
    await modal.getByRole('button', { name: 'Entregar a Marta Ejemplo' }).click();
    await expect(page.getByText('Entregados a Marta Ejemplo: 1 documento de Leasing Demo S.A.')).toBeVisible();
    expect(cuerpo).toMatchObject({ medio: 'tercero', companiaId: LEASING.id, documentoIds: ['df-2'], receptor: { nombre: 'Marta Ejemplo' } });
    expect(cuerpo?.receptor?.firma).toMatch(/^data:image\/png;base64,/);
    expect(Object.keys(cuerpo ?? {})).not.toContain('direccion');
  });
});

test.describe('«Actas» de los tramos (G11–G13, P7, P13, P14)', () => {
  test('subtítulo de origen y «Despachar» con sesión: sin lienzo, con el mensajero programado preseleccionado', async ({ page }) => {
    await entrar(page);
    await mockConsola(page);
    await page.route(/\/api\/flito\/logistica\/actas\/acta-p\/mensajeros$/, (r) => r.fulfill(json(MENSAJEROS_ACTA)));
    const envios: Array<{ body: unknown; clave: string }> = [];
    await page.route(/\/api\/flito\/logistica\/traslados\/[^/]+\/despachar$/, (r) => {
      envios.push({ body: r.request().postDataJSON(), clave: claveDe(r.request()) });
      return r.fulfill(json({ documentos: 2 }));
    });
    await abrirPestana(page, 'Actas');

    const fila = page.getByRole('row', { name: /Leasing Demo S\.A\./ });
    await expect(fila.getByText('Desde FLIT · entrega programada')).toBeVisible();
    await expect(page.getByRole('row', { name: /Concesionario Demo S\.A\./ }).getByText('Desde FLIT · paquetería · Servientrega Demo · guía 7781-2290')).toBeVisible();
    await expect(page.getByRole('row', { name: /Flota Demo/ }).getByText('A FLIT', { exact: true })).toBeVisible();

    await fila.getByRole('button', { name: 'Despachar acta de Leasing Demo S.A.' }).click();
    const modal = page.getByRole('dialog', { name: 'Despachar el viaje' });
    await expect(modal.getByText('Entrega programada · Leasing Demo S.A.')).toBeVisible();
    await expect(modal.getByText('Calle 10 # 43-20, Loma Verde')).toBeVisible();
    await expect(modal.locator('canvas')).toHaveCount(0);
    await expect(modal.getByRole('combobox', { name: /Mensajero/ })).toHaveValue('9');
    await expect(modal.getByText(/Queda registrado con su usuario \(e2e_operaciones\) y la hora: no hace falta firma\./)).toBeVisible();
    await modal.getByRole('button', { name: 'Despachar a Ana Prueba' }).click();
    await expect(page.getByText('Viaje despachado a Ana Prueba.')).toBeVisible();
    expect(envios).toHaveLength(1);
    expect(envios[0].body).toEqual({ mensajeroId: 9 });
    expect(envios[0].clave).not.toBe('');
  });

  test('«La transportadora entregó» cierra el envío por paquetería en tránsito', async ({ page }) => {
    await entrar(page);
    await mockConsola(page);
    let pedido: { url: string; body: unknown; clave: string } | null = null;
    await page.route(/\/api\/flito\/logistica\/flit\/traslados\/[^/]+\/entregado-transportadora$/, (r) => {
      pedido = { url: r.request().url(), body: r.request().postDataJSON(), clave: claveDe(r.request()) };
      return r.fulfill(json({ trasladoId: T_PAQ, entregadoEn: '2026-12-13T16:00:00.000Z', documentos: 1 }));
    });
    await abrirPestana(page, 'Actas');
    await expect(page.getByRole('button', { name: /La transportadora entregó/ })).toHaveCount(1);
    await page.getByRole('button', { name: 'La transportadora entregó el acta de Concesionario Demo S.A.' }).click();
    const modal = page.getByRole('dialog', { name: 'La transportadora entregó' });
    await expect(modal.getByText('Servientrega Demo')).toBeVisible();
    await modal.getByRole('button', { name: 'Confirmar entrega' }).click();
    await expect(page.getByText('Entrega confirmada: 1 documento de Concesionario Demo S.A., por Servientrega Demo.')).toBeVisible();
    expect(pedido?.url).toContain(`/traslados/${T_PAQ}/entregado-transportadora`);
    expect(pedido?.body).toEqual({});
    expect(pedido?.clave).not.toBe('');
  });

  test('«Anular programación» con el motivo de la ventana de anular, solo en la entrega programada aún sin despachar', async ({ page }) => {
    await entrar(page);
    await mockConsola(page);
    let pedido: { url: string; body: unknown } | null = null;
    await page.route(/\/api\/flito\/logistica\/traslados\/[^/]+\/anular$/, (r) => {
      pedido = { url: r.request().url(), body: r.request().postDataJSON() };
      return r.fulfill(json({ ok: true }));
    });
    await abrirPestana(page, 'Actas');
    await expect(page.getByRole('button', { name: /^Anular programación/ })).toHaveCount(1);
    await page.getByRole('button', { name: 'Anular programación de Leasing Demo S.A.' }).click();
    const modal = page.getByRole('dialog', { name: 'Anular programación' });
    await expect(modal.getByText('Los documentos vuelven a «En FLIT» y Ana Prueba recibe el aviso de que se anuló. Esta acción no se puede deshacer.')).toBeVisible();
    await modal.getByLabel('Motivo de la anulación (obligatorio)').fill('La compañía pidió otra fecha');
    await modal.getByRole('button', { name: 'Anular programación' }).click();
    await expect(page.getByText('Programación anulada. Los documentos volvieron a «En FLIT».')).toBeVisible();
    expect(pedido?.url).toContain(`/traslados/${T_PROG}/anular`);
    expect(pedido?.body).toEqual({ motivo: 'La compañía pidió otra fecha' });
  });

  test('«Recibir en «En camino»» lleva a esa pestaña en lugar de firmar la llegada', async ({ page }) => {
    await entrar(page);
    await mockConsola(page);
    await page.route(/\/api\/flito\/logistica\/flit\/en-camino$/, (r) => r.fulfill(json(EN_CAMINO)));
    await abrirPestana(page, 'Actas');
    await expect(page.getByRole('button', { name: /Firmar llegada/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Recibir en «En camino» el acta de Flota Demo S.A.S.' }).click();
    await expect(page.getByRole('tab', { name: 'En camino', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('heading', { name: 'En camino a FLIT' })).toBeVisible();
  });

  test('P14: el proveedor no ve «Despachar» en lo que sale de FLIT, y sí en lo suyo que sale del organismo', async ({ page }) => {
    const coordinador = {
      id: 40, username: 'e2e_coord', name: 'Coordinador Demo', role: 'proveedor' as const, tipoEnlace: 'proveedor',
      allowedPages: ['flito_logistica', 'flito_logistica_ruta'],
    };
    const base = funcionesDe(OPERACIONES_USER).filter((f) => !f.startsWith('logistica.'));
    await loginAs(page, coordinador, { funciones: [
      ...base, 'logistica.consola.ver', 'logistica.actas.listar', 'logistica.actas.ver', 'logistica.actas.despachar',
      'logistica.traslado.registrar', 'logistica.actas.entregar', 'logistica.flit.recibir',
    ] });
    await mockConsola(page);
    await abrirPestana(page, 'Actas');

    const programada = page.getByRole('row', { name: /Leasing Demo S\.A\./ });
    await expect(programada.getByText('Desde FLIT. Operaciones de FLITO la despacha cuando su mensajero pase por ella.')).toBeVisible();
    await expect(programada.getByRole('button', { name: /Despachar/ })).toHaveCount(0);
    await expect(page.getByRole('row', { name: /Renting Demo/ }).getByRole('button', { name: 'Despachar acta de Renting Demo S.A.S.' })).toBeVisible();
    // Con enlace no confirma la transportadora ni recibe en FLIT, aunque le asignen las funciones.
    await expect(page.getByRole('button', { name: /La transportadora entregó|Recibir en «En camino»/ })).toHaveCount(0);
    await expect(page.getByRole('row', { name: /Flota Demo/ }).getByText('A FLIT. Operaciones de FLITO confirma la recepción.')).toBeVisible();
  });
});

test('una pestaña que responde 403 al leer desaparece con el aviso de página', async ({ page }) => {
  await entrar(page);
  await mockConsola(page);
  await page.route(/\/api\/flito\/logistica\/flit\/en-camino$/, (r) => r.fulfill(json({ error: 'Sin permiso' }, 403)));
  await abrirPestana(page, 'En camino');
  await expect(page.getByText('Ya no tiene acceso a esta sección. Vuelva a iniciar sesión si cree que es un error.')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'En camino', exact: true })).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'En FLIT', exact: true })).toBeVisible();
});
