import { test, expect, type Locator, type Page, type Request } from '@playwright/test';
import { loginAs, OPERACIONES_USER, funcionesDe } from '../helpers/auth';
import { abrirEtapa, enlaceEtapa } from '../helpers/consolaLogistica';

// Épica #15021, B3U-b — «En camino» y «En FLIT» en la consola de Logística, y lo que cuelga de ellas en «Actas»
// (UX `docs/ux/logistica-tramos-en-flit-15021.md`, delta `docs/diseno/epica-15021-n2-b3u-delta.md`). El backend está
// mockeado con las formas de los DTO de F0 (`packages/shared-types/src/flito-logistica-tramos.ts`): lo que se prueba es
// qué pinta la web y qué cuerpo manda. Las reglas del servidor (alcance, estados, transacciones) las prueba la API.
// Sin datos personales: placas, nombres y direcciones demo.

const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json' as const, body: JSON.stringify(body) });

// Operaciones de FLITO con las funciones de los tramos y `operar_ajenas`, que la siembra (0228) da a `admin`.
const OPERACIONES_FLIT = [
  ...funcionesDe(OPERACIONES_USER),
  'logistica.flit.recibir', 'logistica.actas.entregar', 'logistica.traslado.anular', 'logistica.actas.operar_ajenas',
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
  tipoDocumento: 'licencia_transito', nombreDocumento: 'Licencia de tránsito', placa: 'ZZA101', compania: LEASING, organismo: ORGANISMO,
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
    llave: { tramiteId: 'tr-c1', tipoDocumento: 'licencia_transito' }, nombreDocumento: 'Licencia de tránsito', documentoId: null, idFlit: '48236',
    tipoTramite: 'Cambio de color', placa: 'ZZC314', compania: { ...LEASING, proveedorLogisticaId: PROVEEDOR.id },
    organismo: { codigo: '76001', nombre: 'Tránsito de Valle Demo' },
    porque: { tipo: 'exclusion', motivo: 'Destino lejano', porNombre: 'Operador Demo', en: '2026-12-12T15:00:00.000Z' },
  }],
};
const EN_CAMINO_VACIO = { generadoEn: '2026-12-13T15:00:00.000Z', grupos: [], porCorreo: [] };
const LLAVE_ZZC = { tramiteId: 'tr-c1', tipoDocumento: 'licencia_transito' };
const LLAVE_ZZE = { tramiteId: 'tr-c2', tipoDocumento: 'licencia_transito' };
/** Dos compañías en el mismo envío; con `leasingSinProveedor`, la lectura que llega tras el 422 de proveedor. */
const enCaminoCorreo = (leasingSinProveedor = false) => ({
  ...EN_CAMINO,
  grupos: [],
  porCorreo: [
    { ...EN_CAMINO.porCorreo[0], compania: { ...LEASING, proveedorLogisticaId: leasingSinProveedor ? null : PROVEEDOR.id } },
    {
      ...EN_CAMINO.porCorreo[0], llave: LLAVE_ZZE, idFlit: '48237', placa: 'ZZE515',
      compania: { ...CONCESIONARIO, proveedorLogisticaId: PROVEEDOR.id },
    },
  ],
});

// ── «En FLIT» ────────────────────────────────────────────────────────────────────────────────────────────────────────

// `dias` y `diasMax` son días hábiles desde 0 (`diasDesdeEntrada` de 1a, como en «Hoy»: 0 = llegó hoy), contados aquí
// hasta el viernes 11 dic. (`generadoEn`; el martes 8 es festivo). La alerta es `dias >= umbralAlerta`.
const docFlit = (o: Record<string, unknown>) => ({
  documentoId: 'df-1', tramiteId: 'tr-11', idFlit: '48300', tipoTramite: 'Traspaso', tipoDocumento: 'licencia_transito',
  nombreDocumento: 'Licencia de tránsito', placa: 'ZZA107', llegoEn: '2026-12-04T15:00:00.000Z',
  llegada: { medio: 'mensajero', mensajeroNombre: 'Ana Prueba', organismo: ORGANISMO }, dias: 4, alerta: true, ...o,
});
/** Llegó el mismo día de `generadoEn`: `dias: 0`, y el chip dice «Día 1». */
const DOC_FLIT_HOY = {
  documentoId: 'df-2', tramiteId: 'tr-12', idFlit: '48301', placa: 'ZZA112', llegoEn: '2026-12-11T13:00:00.000Z', dias: 0, alerta: false,
  llegada: { medio: 'correo_externo', transportadora: 'Mensajería Demo', organismo: null },
};
const EN_FLIT = {
  generadoEn: '2026-12-11T15:00:00.000Z', umbralAlerta: 3,
  // En el orden del servidor (G4: `diasMax` descendente); la vista no reordena.
  grupos: [
    {
      compania: LEASING, proveedor: PROVEEDOR, direccionFicha: { direccion: 'Calle 10 # 43-20', municipio: 'Loma Verde' },
      tarifaFlitCliente: 9500, diasMax: 4, conAlerta: 1,
      documentos: [docFlit({}), docFlit(DOC_FLIT_HOY)],
    },
    {
      compania: CONCESIONARIO, proveedor: null, direccionFicha: { direccion: null, municipio: null }, tarifaFlitCliente: null,
      diasMax: 2, conAlerta: 0,
      documentos: [docFlit({
        documentoId: 'df-3', tramiteId: 'tr-13', idFlit: '48302', placa: 'ZZD424', llegoEn: '2026-12-09T15:00:00.000Z', dias: 2, alerta: false,
      })],
    },
  ],
};
const EN_FLIT_VACIO = { generadoEn: '2026-12-11T15:00:00.000Z', umbralAlerta: 3, grupos: [] };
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
    programadaEn: '2026-12-13T16:20:00.000Z', direccionEntrega: 'Calle 10 # 43-20', direccionMunicipio: 'Loma Verde',
    transportadora: null, guia: null,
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
      direccionEntrega: 'Carrera 5 # 1-10', direccionMunicipio: 'Valle Demo', transportadora: 'Servientrega Demo', guia: '7781-2290',
    },
  }),
  acta({
    id: 'acta-o', companiaId: 8, companiaNombre: 'Renting Demo S.A.S.', mensajeroId: null, mensajeroNombre: null, trasladoId: T_ORG,
    tramo: {
      origen: 'organismo', medio: 'mensajero', estado: 'registrado', eventoOrigen: 'manual', programadaEn: null,
      direccionEntrega: null, direccionMunicipio: null, transportadora: null, guia: null,
    },
  }),
  acta({
    id: 'acta-f', companiaId: 8, companiaNombre: 'Flota Demo S.A.S.', estado: 'despachada', estadoLabel: 'Despachada',
    punto: 'flit', trasladoId: T_FLIT,
    tramo: {
      origen: 'organismo', medio: 'mensajero', estado: 'en_ruta', eventoOrigen: 'cierre_ot', programadaEn: null,
      direccionEntrega: null, direccionMunicipio: null, transportadora: null, guia: null,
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
  // B4-UI: el selector de dirección de los modales lee la libreta de la compañía. Aquí, sin guardadas: se propone la
  // ficha (los casos de la libreta viven en `flito-logistica-selector-direccion.spec.ts`).
  await page.route(/\/api\/flito\/logistica\/direcciones\/companias\/\d+$/, (r) => r.fulfill(json({ direcciones: [], ficha: null })));
}

const entrar = async (page: Page, funciones: string[] = OPERACIONES_FLIT) => {
  await loginAs(page, OPERACIONES_USER, { funciones });
};

/** El coordinador del proveedor (con enlace): las funciones de la consola, aunque le asignen también las de FLIT. */
async function entrarComoCoordinador(page: Page) {
  const coordinador = {
    id: 40, username: 'e2e_coord', name: 'Coordinador Demo', role: 'proveedor' as const, tipoEnlace: 'proveedor',
    allowedPages: ['flito_logistica', 'flito_logistica_ruta'],
  };
  const base = funcionesDe(OPERACIONES_USER).filter((f) => !f.startsWith('logistica.'));
  await loginAs(page, coordinador, { funciones: [
    ...base, 'logistica.consola.ver', 'logistica.actas.listar', 'logistica.actas.ver', 'logistica.actas.despachar',
    'logistica.traslado.registrar', 'logistica.actas.entregar', 'logistica.flit.recibir',
  ] });
}

// B5U (Épica #15021, bloque 5): la consola va por etapas; las actas viven en «Entregas».
const ETAPA_DE = { 'En camino': 'en-camino', 'En FLIT': 'en-flit', Actas: 'entregas' } as const;
async function abrirPestana(page: Page, nombre: keyof typeof ETAPA_DE) {
  await abrirEtapa(page, ETAPA_DE[nombre]);
}
/** La cabecera de «En camino»: desde B5U la pone la etapa (spec §7.2), no `SeccionEnCamino`. */
const cabeceraEnCamino = (page: Page) => page.getByRole('heading', { name: 'En camino', exact: true, level: 2 });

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

    await expect(cabeceraEnCamino(page)).toBeVisible();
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

  test('cargando: «En camino» anuncia la espera con su esqueleto y pinta los grupos cuando llega la lista', async ({ page }) => {
    await entrar(page);
    await mockConsola(page);
    // La respuesta se retiene hasta `liberar()`: el esqueleto se ve sin depender del tiempo.
    let liberar = () => {};
    const gate = new Promise<void>((r) => { liberar = () => r(); });
    await page.route(/\/api\/flito\/logistica\/flit\/en-camino$/, async (r) => {
      await gate;
      return r.fulfill(json(EN_CAMINO));
    });
    await abrirPestana(page, 'En camino');

    const cargando = page.getByRole('status', { name: 'Cargando lo que viene en camino' });
    await expect(cargando).toBeVisible();
    await expect(cargando).toHaveAttribute('aria-busy', 'true');
    await expect(page.getByRole('button', { name: /^Recibí/ })).toHaveCount(0);
    liberar();
    await expect(cabeceraEnCamino(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Recibí todo lo de Ana Prueba (2)' })).toBeVisible();
    await expect(cargando).toHaveCount(0);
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
    // Con 1 o 2 caracteres la primaria sigue deshabilitada y la regla está a la vista, enlazada al campo.
    const motivo = modal.getByLabel('Motivo (obligatorio)');
    await motivo.fill('ab');
    await expect(confirmar).toBeDisabled();
    await expect(modal.getByText('De 3 a 300 caracteres.')).toBeVisible();
    await expect(motivo).toHaveAccessibleDescription(/De 3 a 300 caracteres\./);
    await motivo.fill('No venía en el sobre');
    await confirmar.click();
    await expect(modal).toBeHidden();
    await expect(page.getByText('No venía en el sobre')).toBeVisible();

    await page.getByRole('button', { name: 'Recibí 1 de Ana Prueba' }).click();
    await expect(page.getByText('Recibido en FLIT: 1 documento de Ana Prueba. El que no llegó sigue en camino con su motivo.')).toBeVisible();
    expect(cuerpo).toEqual({ mensajeroId: 9, trasladoIds: [T_ANA], excepciones: [{ documentoId: 'dc-2', motivo: 'No venía en el sobre' }] });
  });

  test('«No llegó»: con 301 caracteres el motivo se queda en 300, el tope del campo, y viaja así', async ({ page }) => {
    await entrar(page);
    await mockConsola(page);
    await page.route(/\/api\/flito\/logistica\/flit\/en-camino$/, (r) => r.fulfill(json(EN_CAMINO)));
    const cuerpos: Array<{ excepciones: Array<{ documentoId: string; motivo: string }> }> = [];
    await page.route(/\/api\/flito\/logistica\/flit\/recepciones$/, (r) => {
      cuerpos.push(r.request().postDataJSON());
      return r.fulfill(json({ recibidos: 1, excepciones: 1, trasladoIds: [T_ANA] }));
    });
    await abrirPestana(page, 'En camino');

    // 301 caracteres que terminan en letra: el `trim()` al confirmar no recorta nada de los 300 que quedan.
    const largo = 'No venía en el sobre; '.repeat(14).slice(0, 301);
    const tope = largo.slice(0, 300);
    await page.getByRole('button', { name: 'No llegó: Licencia de tránsito ZZB 202' }).click();
    const modal = page.getByRole('dialog', { name: 'No llegó' });
    const motivo = modal.getByLabel('Motivo (obligatorio)');
    await motivo.fill(largo);
    // El campo no admite el carácter 301: se queda en 300, la cuenta lo dice y la regla sigue a la vista.
    await expect(motivo).toHaveValue(tope);
    await expect(modal.getByText('300/300')).toBeVisible();
    await expect(motivo).toHaveAccessibleDescription(/De 3 a 300 caracteres\./);
    const confirmar = modal.getByRole('button', { name: 'Marcar «No llegó»' });
    await expect(confirmar).toBeEnabled();
    await confirmar.click();
    await expect(modal).toBeHidden();

    await page.getByRole('button', { name: 'Recibí 1 de Ana Prueba' }).click();
    await expect(page.getByText('Recibido en FLIT: 1 documento de Ana Prueba. El que no llegó sigue en camino con su motivo.')).toBeVisible();
    expect(cuerpos).toHaveLength(1);
    expect(cuerpos[0].excepciones).toEqual([{ documentoId: 'dc-2', motivo: tope }]);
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
  test('«Reintentar» tras un fallo de red manda las marcas «No llegó» de ahora, con otra Idempotency-Key', async ({ page }) => {
    await entrar(page);
    await mockConsola(page);
    await page.route(/\/api\/flito\/logistica\/flit\/en-camino$/, (r) => r.fulfill(json(EN_CAMINO)));
    const envios: Array<{ body: unknown; clave: string }> = [];
    await page.route(/\/api\/flito\/logistica\/flit\/recepciones$/, (r) => {
      envios.push({ body: r.request().postDataJSON(), clave: claveDe(r.request()) });
      if (envios.length === 1) return r.abort('failed');
      return r.fulfill(json({ recibidos: 1, excepciones: 1, trasladoIds: [T_ANA] }));
    });
    await abrirPestana(page, 'En camino');
    await page.getByRole('button', { name: 'Recibí todo lo de Ana Prueba (2)' }).click();
    const aviso = page.getByRole('alert').filter({ hasText: 'No se pudo registrar la recepción. Revise la conexión e inténtelo de nuevo.' });
    await expect(aviso).toBeVisible();

    // Entre el fallo y el reintento el operador marca que uno no llegó: el reintento sale con esa excepción.
    await page.getByRole('button', { name: 'No llegó: Licencia de tránsito ZZB 202' }).click();
    const modal = page.getByRole('dialog', { name: 'No llegó' });
    await modal.getByLabel('Motivo (obligatorio)').fill('No venía en el sobre');
    await modal.getByRole('button', { name: 'Marcar «No llegó»' }).click();
    await expect(modal).toBeHidden();
    await aviso.getByRole('button', { name: 'Reintentar' }).click();
    await expect(page.getByText('Recibido en FLIT: 1 documento de Ana Prueba. El que no llegó sigue en camino con su motivo.')).toBeVisible();
    expect(envios).toHaveLength(2);
    expect(envios[0].body).toEqual({ mensajeroId: 9, trasladoIds: [T_ANA], excepciones: [] });
    expect(envios[1].body).toEqual({ mensajeroId: 9, trasladoIds: [T_ANA], excepciones: [{ documentoId: 'dc-2', motivo: 'No venía en el sobre' }] });
    // Otro cuerpo, otra clave: la del primer intento no puede devolver lo de un envío distinto.
    expect(envios[1].clave).not.toBe('');
    expect(envios[1].clave).not.toBe(envios[0].clave);
  });

  test('F1: el 422 RECEPCION_VACIA pide deshacer una marca «No llegó», sin «Reintentar» y sin volver a pedir la lista', async ({ page }) => {
    await entrar(page);
    await mockConsola(page);
    // Solo cuentan las lecturas de «En camino» posteriores al 422 (el modo estricto duplica la del montaje).
    let rechazada = false;
    let recargas = 0;
    await page.route(/\/api\/flito\/logistica\/flit\/en-camino$/, (r) => {
      if (rechazada) recargas += 1;
      return r.fulfill(json(EN_CAMINO));
    });
    await page.route(/\/api\/flito\/logistica\/flit\/recepciones$/, (r) => {
      rechazada = true;
      return r.fulfill(json({ error: 'RECEPCION_VACIA: sin documentos recibibles', codigo: 'RECEPCION_VACIA' }, 422));
    });
    await abrirPestana(page, 'En camino');
    await page.getByRole('button', { name: 'No llegó: Licencia de tránsito ZZB 202' }).click();
    const modal = page.getByRole('dialog', { name: 'No llegó' });
    await modal.getByLabel('Motivo (obligatorio)').fill('No venía en el sobre');
    await modal.getByRole('button', { name: 'Marcar «No llegó»' }).click();
    await expect(modal).toBeHidden();
    await page.getByRole('button', { name: 'Recibí 1 de Ana Prueba' }).click();

    const aviso = page.getByRole('alert').filter({
      hasText: 'No hay nada que recibir: todo está marcado «No llegó». Deshaga alguna marca para confirmar.',
    });
    await expect(aviso).toBeVisible();
    await expect(aviso.getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
    await expect(page.getByText('sin documentos recibibles')).toHaveCount(0);
    // La marca sigue en pantalla para deshacerla: el 422 no toca la lista.
    await page.getByRole('button', { name: 'Deshacer «No llegó» de Licencia de tránsito ZZB 202' }).click();
    await expect(page.getByRole('button', { name: 'Recibí todo lo de Ana Prueba (2)' })).toBeEnabled();
    // Sin recarga hasta aquí (mutante: `recargar: true` → «En camino» se vuelve a pedir tras el 422).
    expect(recargas).toBe(0);
  });

  test('F1: el 409 TRASLADO_NO_EN_RUTA dice que lo del mensajero cambió y vuelve a pedir «En camino»', async ({ page }) => {
    await entrar(page);
    await mockConsola(page);
    // Solo cuentan las lecturas de «En camino» posteriores al 409 (el modo estricto duplica la del montaje).
    let rechazada = false;
    let recargas = 0;
    await page.route(/\/api\/flito\/logistica\/flit\/en-camino$/, (r) => {
      if (rechazada) recargas += 1;
      return r.fulfill(json(EN_CAMINO));
    });
    await page.route(/\/api\/flito\/logistica\/flit\/recepciones$/, (r) => {
      rechazada = true;
      return r.fulfill(json({ error: 'TRASLADO_NO_EN_RUTA: estado=entregado', codigo: 'TRASLADO_NO_EN_RUTA' }, 409));
    });
    await abrirPestana(page, 'En camino');
    await page.getByRole('button', { name: 'Recibí todo lo de Ana Prueba (2)' }).click();

    const aviso = page.getByRole('alert').filter({
      hasText: 'Lo de Ana Prueba cambió mientras lo revisaba. Actualizamos la lista; revise y vuelva a confirmar.',
    });
    await expect(aviso).toBeVisible();
    await expect(aviso.getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
    await expect(page.getByText('estado=entregado')).toHaveCount(0);
    await expect.poll(() => recargas).toBe(1);
  });

  /** Marca las dos llaves del envío, abre la ventana y escribe transportadora y costos. */
  async function prepararCorreo(page: Page) {
    await abrirPestana(page, 'En camino');
    await page.getByRole('checkbox', { name: 'Seleccionar Licencia de tránsito ZZC 314' }).check();
    await page.getByRole('checkbox', { name: 'Seleccionar Licencia de tránsito ZZE 515' }).check();
    await page.getByRole('button', { name: 'Recibir por correo (2)' }).click();
    const modal = page.getByRole('dialog', { name: 'Recibir por correo' });
    await modal.getByRole('textbox', { name: /Transportadora/ }).fill('Mensajería Demo');
    await modal.getByRole('textbox', { name: /Costo del envío de Leasing Demo S\.A\./ }).fill('10000');
    await modal.getByRole('textbox', { name: /Costo del envío de Concesionario Demo S\.A\./ }).fill('12000');
    await modal.getByRole('button', { name: 'Recibir 2 documentos' }).click();
    return modal;
  }

  test('recepción por correo: el 409 quita lo afectado con su chip y el resto se confirma con otra clave', async ({ page }) => {
    await entrar(page);
    await mockConsola(page);
    await page.route(/\/api\/flito\/logistica\/flit\/en-camino$/, (r) => r.fulfill(json(enCaminoCorreo())));
    const envios: Array<{ body: { porCompania: Array<{ companiaId: number }> }; clave: string }> = [];
    await page.route(/\/api\/flito\/logistica\/flit\/recepciones\/correo$/, (r) => {
      envios.push({ body: r.request().postDataJSON(), clave: claveDe(r.request()) });
      if (envios.length === 1) {
        return r.fulfill(json({ error: 'conflicto', codigo: 'DOCUMENTO_EN_OT', detalle: { documentos: [LLAVE_ZZC] } }, 409));
      }
      return r.fulfill(json({ recibidos: 1, excepciones: 0, trasladoIds: [] }));
    });
    const modal = await prepararCorreo(page);

    await expect(modal.getByText('No se recibió nada.')).toBeVisible();
    await expect(modal.getByText('ZZC 314 entró en una recogida que sigue abierta: espere a que el mensajero cierre esa OT o libérela en «Hoy». Lo quitamos de esta recepción; revise y vuelva a confirmar.')).toBeVisible();
    await expect(modal.getByText('conflicto')).toHaveCount(0);
    const fila = modal.getByRole('listitem').filter({ hasText: 'ZZC 314' });
    await expect(fila.getByText('En una OT abierta')).toBeVisible();
    await expect(fila.getByRole('checkbox')).not.toBeChecked();
    await modal.getByRole('button', { name: 'Recibir 1 documento' }).click();
    await expect(page.getByText('Recibido en FLIT por correo: 1 documento. Ya está en «En FLIT».')).toBeVisible();
    expect(envios).toHaveLength(2);
    expect(envios[1].body.porCompania.map((c) => c.companiaId)).toEqual([CONCESIONARIO.id]);
    expect(envios[1].clave).not.toBe(envios[0].clave);
  });

  test('F2: el 409 DOCUMENTO_NO_PENDIENTE nombra las placas, las saca con su chip y vuelve a pedir «En camino»', async ({ page }) => {
    await entrar(page);
    await mockConsola(page);
    // Solo cuentan las lecturas de «En camino» posteriores al 409 (el modo estricto duplica la del montaje).
    let rechazada = false;
    let recargas = 0;
    await page.route(/\/api\/flito\/logistica\/flit\/en-camino$/, (r) => {
      if (rechazada) recargas += 1;
      return r.fulfill(json(enCaminoCorreo()));
    });
    await page.route(/\/api\/flito\/logistica\/flit\/recepciones\/correo$/, (r) => {
      rechazada = true;
      return r.fulfill(json({
        error: 'DOCUMENTO_NO_PENDIENTE: estado=recogido', codigo: 'DOCUMENTO_NO_PENDIENTE', detalle: { documentos: [LLAVE_ZZC, LLAVE_ZZE] },
      }, 409));
    });
    const modal = await prepararCorreo(page);

    await expect(modal.getByText('No se recibió nada.')).toBeVisible();
    await expect(modal.getByText(
      'ZZC 314 y ZZE 515 ya no están pendientes: los recogió un mensajero o ya avanzó. Los quitamos de esta recepción; revise y vuelva a confirmar.',
    )).toBeVisible();
    await expect(modal.getByText('estado=recogido')).toHaveCount(0);
    for (const placa of ['ZZC 314', 'ZZE 515']) {
      const fila = modal.getByRole('listitem').filter({ hasText: placa });
      await expect(fila.getByText('Ya no está pendiente')).toBeVisible();
      await expect(fila.getByRole('checkbox')).not.toBeChecked();
    }
    // Sin nada dentro no se invita a confirmar.
    await expect(modal.getByRole('button', { name: 'Recibir 0 documentos' })).toBeDisabled();
    await expect.poll(() => recargas).toBe(1);
  });

  test('recepción por correo: el 422 de proveedor saca a esa compañía con su chip y se confirma el resto', async ({ page }) => {
    await entrar(page);
    await mockConsola(page);
    let sinProveedor = false;
    await page.route(/\/api\/flito\/logistica\/flit\/en-camino$/, (r) => r.fulfill(json(enCaminoCorreo(sinProveedor))));
    const envios: Array<{ porCompania: Array<{ companiaId: number }> }> = [];
    await page.route(/\/api\/flito\/logistica\/flit\/recepciones\/correo$/, (r) => {
      envios.push(r.request().postDataJSON());
      if (envios.length === 1) {
        sinProveedor = true;
        return r.fulfill(json({ error: 'sin proveedor', codigo: 'PROVEEDOR_LOGISTICA_REQUERIDO' }, 422));
      }
      return r.fulfill(json({ recibidos: 1, excepciones: 0, trasladoIds: [] }));
    });
    const modal = await prepararCorreo(page);

    // La lista recargada la trae sin proveedor: sale de la recepción, sin bucle de «vuelva a confirmar».
    await expect(modal.getByText('Leasing Demo S.A. ya no tiene proveedor de logística: la quitamos de esta recepción y puede confirmar el resto. Para recibir sus documentos, asígnele uno en Parametrización.')).toBeVisible();
    const fila = modal.getByRole('listitem').filter({ hasText: 'ZZC 314' });
    await expect(fila.getByText('Bloqueado · sin proveedor')).toBeVisible();
    await expect(fila.getByRole('checkbox')).toBeDisabled();
    await expect(fila.getByRole('checkbox')).not.toBeChecked();
    const costoFuera = modal.getByRole('textbox', { name: /Costo del envío de Leasing Demo S\.A\./ });
    await expect(costoFuera).toBeDisabled();
    await expect(costoFuera).toHaveValue('');
    await modal.getByRole('button', { name: 'Recibir 1 documento' }).click();
    await expect(page.getByText('Recibido en FLIT por correo: 1 documento. Ya está en «En FLIT».')).toBeVisible();
    expect(envios).toHaveLength(2);
    expect(envios[1].porCompania.map((c) => c.companiaId)).toEqual([CONCESIONARIO.id]);
  });

  test('correo: con todo lo marcado sin proveedor, «Recibir por correo» sigue a la vista, deshabilitada y con su motivo', async ({ page }) => {
    await entrar(page);
    await mockConsola(page);
    await page.route(/\/api\/flito\/logistica\/flit\/en-camino$/, (r) => r.fulfill(json(enCaminoCorreo(true))));
    await abrirPestana(page, 'En camino');
    await expect(page.getByRole('row', { name: /ZZC 314/ }).getByText('Bloqueado · sin proveedor')).toBeVisible();
    await page.getByRole('checkbox', { name: 'Seleccionar Licencia de tránsito ZZC 314' }).check();
    const recibir = page.getByRole('button', { name: 'Recibir por correo (0 de 1)' });
    await expect(recibir).toBeDisabled();
    await expect(recibir).toHaveAccessibleDescription('1 marcado es de una compañía sin proveedor de logística: no se puede recibir hasta que se le asigne uno en Parametrización.');
    await page.getByRole('checkbox', { name: 'Seleccionar Licencia de tránsito ZZE 515' }).check();
    await expect(page.getByRole('button', { name: 'Recibir por correo (1 de 2)' })).toBeEnabled();
  });

  test('coordinador del proveedor: ve lo que llevan sus mensajeros y lo que se espera por correo, sin recibir', async ({ page }) => {
    await entrarComoCoordinador(page);
    await mockConsola(page);
    await page.route(/\/api\/flito\/logistica\/flit\/en-camino$/, (r) => r.fulfill(json(EN_CAMINO)));
    await abrirPestana(page, 'En camino');
    // B5U: la línea es la de la etapa «En camino» (la sección de B3U-b va sin su cabecera).
    await expect(page.getByText('Lo que sus mensajeros ya recogieron: lo que aún no tiene viaje, lo que llevan a FLIT y lo que se espera por correo. FLIT confirma la recepción cuando se lo entregan.')).toBeVisible();
    await expect(page.getByRole('table').first().getByText('ZZA 101')).toBeVisible();
    await expect(page.getByText('ZZC 314')).toBeVisible();
    // Con enlace no recibe aunque le asignen la función: ni «Recibí…», ni «No llegó», ni marcar lo del correo.
    await expect(page.getByRole('button', { name: /^Recibí/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^No llegó/ })).toHaveCount(0);
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    await expect(page.getByText('No van con un mensajero: llegan a FLIT en el envío de una transportadora y FLIT los recibe.')).toBeVisible();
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
    await expect(page.getByText('4 dic. · con Ana Prueba')).toBeVisible();
    await expect(page.getByText('11 dic. · por correo')).toBeVisible();
    await expect(page.getByText('desde Tránsito de Loma Verde').first()).toBeVisible();
    // Base 0, la regla de «Hoy»: con alerta «Día N · alerta»; 0 o 1 → «Día 1»; desde 2 → «Día N».
    const leasing = page.getByRole('table', { name: 'Documentos de Leasing Demo S.A. en FLIT' });
    await expect(leasing.getByRole('row', { name: /ZZA 107/ }).getByText('Día 4 · alerta')).toBeVisible();
    await expect(leasing.getByRole('row', { name: /ZZA 112/ }).getByText('Día 1', { exact: true })).toBeVisible();
    await expect(page.getByRole('table', { name: 'Documentos de Concesionario Demo S.A. en FLIT' }).getByText('Día 2', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /Leasing Demo S\.A\..*Logística Demo · el más antiguo va en el día 4 · 1 con alerta/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Concesionario Demo S\.A\..*el más antiguo va en el día 2 · sin dirección en la ficha/ })).toBeVisible();
    // El orden es el del servidor (día más antiguo primero), sin reordenar en la vista.
    await expect(page.getByRole('table')).toHaveCount(2);
    await expect(page.getByRole('table').first()).toHaveAccessibleName('Documentos de Leasing Demo S.A. en FLIT');
  });

  test('en el orden del servidor: el grupo con más alertas que llega después no sube', async ({ page }) => {
    await entrar(page);
    await mockConsola(page);
    // El servidor manda primero el día más antiguo (Concesionario, `diasMax` 5 con 1 alerta) y luego Leasing (`diasMax`
    // 4 con 2 alertas). Reordenar por alertas en la vista pondría a Leasing arriba.
    const conOtroOrden = {
      ...EN_FLIT,
      grupos: [
        { ...EN_FLIT.grupos[1], diasMax: 5, conAlerta: 1, documentos: [{ ...EN_FLIT.grupos[1].documentos[0], dias: 5, alerta: true }] },
        { ...EN_FLIT.grupos[0], diasMax: 4, conAlerta: 2, documentos: [EN_FLIT.grupos[0].documentos[0], { ...EN_FLIT.grupos[0].documentos[1], dias: 3, alerta: true }] },
      ],
    };
    await page.route(/\/api\/flito\/logistica\/flit\/en-flit$/, (r) => r.fulfill(json(conOtroOrden)));
    await abrirPestana(page, 'En FLIT');
    await expect(page.getByRole('table')).toHaveCount(2);
    await expect(page.getByRole('table').first()).toHaveAccessibleName('Documentos de Concesionario Demo S.A. en FLIT');
    await expect(page.getByRole('table').nth(1)).toHaveAccessibleName('Documentos de Leasing Demo S.A. en FLIT');
  });

  test('vacío: explica qué llega aquí, sin filtros ni barra', async ({ page }) => {
    await entrar(page);
    await mockConsola(page);
    await page.route(/\/api\/flito\/logistica\/flit\/en-flit$/, (r) => r.fulfill(json(EN_FLIT_VACIO)));
    await abrirPestana(page, 'En FLIT');
    await expect(page.getByText('No hay documentos en FLIT.')).toBeVisible();
    await expect(page.getByText('Lo que se recibe en «En camino» aparece aquí, por compañía, para programar su entrega.')).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Alerta' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Programar entrega/ })).toHaveCount(0);
  });

  test('error: copy pulido con «Reintentar», que vuelve a pedir y pinta la lista', async ({ page }) => {
    await entrar(page);
    await mockConsola(page);
    // El modo estricto de React (dev) pide dos veces al montar: falla hasta que se pulsa «Reintentar».
    let fallar = true;
    let reintentos = 0;
    await page.route(/\/api\/flito\/logistica\/flit\/en-flit$/, (r) => {
      if (fallar) return r.fulfill(json({ error: 'Error interno' }, 500));
      reintentos += 1;
      return r.fulfill(json(EN_FLIT));
    });
    await abrirPestana(page, 'En FLIT');
    await expect(page.getByText('No pudimos cargar lo que está en FLIT. Revise su conexión e inténtelo de nuevo.')).toBeVisible();
    await expect(page.getByText('Error interno')).toHaveCount(0);
    fallar = false;
    await page.getByRole('button', { name: 'Reintentar' }).click();
    await expect(page.getByRole('heading', { name: 'En FLIT', exact: true })).toBeVisible();
    await expect(page.getByText('3 documentos de 2 compañías', { exact: false })).toBeVisible();
    expect(reintentos).toBe(1);
  });

  test('cargando: «En FLIT» anuncia la espera con su esqueleto y pinta los grupos cuando llega la lista', async ({ page }) => {
    await entrar(page);
    await mockConsola(page);
    // La respuesta se retiene hasta `liberar()`: el esqueleto se ve sin depender del tiempo.
    let liberar = () => {};
    const gate = new Promise<void>((r) => { liberar = () => r(); });
    await page.route(/\/api\/flito\/logistica\/flit\/en-flit$/, async (r) => {
      await gate;
      return r.fulfill(json(EN_FLIT));
    });
    await abrirPestana(page, 'En FLIT');

    const cargando = page.getByRole('status', { name: 'Cargando lo que está en FLIT' });
    await expect(cargando).toBeVisible();
    await expect(cargando).toHaveAttribute('aria-busy', 'true');
    await expect(page.getByRole('checkbox', { name: /^Seleccionar/ })).toHaveCount(0);
    liberar();
    await expect(page.getByRole('heading', { name: 'En FLIT', exact: true })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Seleccionar Licencia de tránsito ZZA 107' })).toBeVisible();
    await expect(cargando).toHaveCount(0);
  });

  test('vacío por filtros, y las alertas del resumen son las de la compañía elegida', async ({ page }) => {
    await abrirEnFlit(page);
    const compania = page.getByRole('combobox', { name: 'Compañía' });
    await compania.selectOption({ label: 'Concesionario Demo S.A.' });
    await expect(page.getByText('1 documento de 1 compañía. Marque los que salen.')).toBeVisible();
    await compania.selectOption({ label: 'Leasing Demo S.A.' });
    await expect(page.getByText('2 documentos de 1 compañía · 1 con alerta (3 días hábiles o más en FLIT). Marque los que salen.')).toBeVisible();

    await compania.selectOption({ label: 'Concesionario Demo S.A.' });
    await page.getByRole('combobox', { name: 'Alerta' }).selectOption({ label: 'Solo con alerta' });
    await expect(page.getByText('Ningún documento en FLIT con estos filtros.')).toBeVisible();
    await expect(page.getByRole('table')).toHaveCount(0);
    await page.getByRole('button', { name: 'Quitar filtros' }).click();
    await expect(page.getByText('3 documentos de 2 compañías · 1 con alerta (3 días hábiles o más en FLIT). Marque los que salen.')).toBeVisible();
    await expect(page.getByRole('table')).toHaveCount(2);
  });

  test('lo marcado que un filtro oculta no sale: la ventana lleva lo que cuenta la barra', async ({ page }) => {
    await abrirEnFlit(page);
    const cuerpos: Array<Record<string, unknown>> = [];
    await page.route(/\/api\/flito\/logistica\/flit\/entregas-programadas$/, (r) => {
      cuerpos.push(r.request().postDataJSON() as Record<string, unknown>);
      return r.fulfill(json({ trasladoId: T_PROG, actaId: 'acta-p', documentos: 1 }));
    });
    await page.getByRole('checkbox', { name: 'Seleccionar Licencia de tránsito ZZA 107' }).check();
    await page.getByRole('checkbox', { name: 'Seleccionar Licencia de tránsito ZZA 112' }).check();
    await expect(page.getByRole('button', { name: 'Programar entrega (2)' })).toBeVisible();
    await page.getByRole('combobox', { name: 'Alerta' }).selectOption({ label: 'Solo con alerta' });
    await expect(page.getByText('1 seleccionado', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Salida externa (1)' }).click();
    const salida = page.getByRole('dialog', { name: 'Salida externa' });
    await expect(salida.getByRole('list', { name: 'Documentos que salen' }).getByRole('listitem')).toHaveCount(1);
    await expect(salida.getByText('ZZA 112')).toHaveCount(0);
    await salida.getByRole('button', { name: 'Cancelar' }).click();
    await expect(salida).toBeHidden();

    await page.getByRole('button', { name: 'Programar entrega (1)' }).click();
    const modal = page.getByRole('dialog', { name: 'Programar entrega' });
    await expect(modal.getByText('Leasing Demo S.A. · 1 documento')).toBeVisible();
    await expect(modal.getByRole('list', { name: 'Documentos de la entrega' }).getByRole('listitem')).toHaveCount(1);
    await modal.getByRole('combobox', { name: /Mensajero/ }).selectOption({ label: 'Ana Prueba' });
    await modal.getByRole('button', { name: 'Programar entrega (1)' }).click();
    await expect(page.getByText(/Entrega programada con Ana Prueba: 1 documento de Leasing Demo S\.A\./)).toBeVisible();
    expect(cuerpos).toHaveLength(1);
    expect(cuerpos[0].documentoIds).toEqual(['df-1']);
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

  test('programar «Sin dirección» (ficha sin dirección) y sin tarifa: aviso informativo, no bloquea', async ({ page }) => {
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
    await expect(modal.getByRole('radio', { name: 'Sin dirección', exact: true })).toBeChecked();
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

  test('F3: el 422 TRASLADO_COMPANIA_MIXTA al programar se lee como cambio de la lista y vuelve a pedir «En FLIT»', async ({ page }) => {
    await abrirEnFlit(page);
    // Solo cuentan las lecturas de «En FLIT» posteriores al 422 (el modo estricto duplica la del montaje).
    let rechazada = false;
    let recargas = 0;
    await page.route(/\/api\/flito\/logistica\/flit\/en-flit$/, (r) => {
      if (rechazada) recargas += 1;
      return r.fulfill(json(EN_FLIT));
    });
    await page.route(/\/api\/flito\/logistica\/flit\/entregas-programadas$/, (r) => {
      rechazada = true;
      return r.fulfill(json({ error: 'TRASLADO_COMPANIA_MIXTA: companias=5,7', codigo: 'TRASLADO_COMPANIA_MIXTA' }, 422));
    });
    await page.getByRole('checkbox', { name: 'Seleccionar Licencia de tránsito ZZA 107' }).check();
    await page.getByRole('button', { name: 'Programar entrega (1)' }).click();
    const modal = page.getByRole('dialog', { name: 'Programar entrega' });
    await modal.getByRole('combobox', { name: /Mensajero/ }).selectOption({ label: 'Ana Prueba' });
    await modal.getByRole('button', { name: 'Programar entrega (1)' }).click();

    await expect(modal.getByText('No se programó nada.')).toBeVisible();
    await expect(modal.getByText('Lo de Ana Prueba cambió mientras lo revisaba. Actualizamos la lista; revise y vuelva a confirmar.')).toBeVisible();
    await expect(modal.getByText('companias=5,7')).toHaveCount(0);
    await expect.poll(() => recargas).toBe(1);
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
    const combo = modal.getByRole('combobox', { name: /Mensajero/ });
    await expect(modal.getByText('Ana Prueba ya no está disponible para entregas. Elija otro mensajero.')).toBeVisible();
    await expect(combo).toHaveValue('');
    await expect(combo).toHaveAttribute('aria-invalid', 'true');
    await expect.poll(() => recargas).toBe(1);
    // Al elegir otro, el error del servidor se va: el select deja de estar marcado como inválido.
    await combo.selectOption({ label: 'Carlos Flito' });
    await expect(modal.getByText('Ana Prueba ya no está disponible para entregas. Elija otro mensajero.')).toHaveCount(0);
    await expect(combo).not.toHaveAttribute('aria-invalid', 'true');
  });

  test('un 400 de un campo que la ventana no pinta se lee como aviso, con el copy genérico', async ({ page }) => {
    await abrirEnFlit(page);
    await page.route(/\/api\/flito\/logistica\/flit\/entregas-programadas$/, (r) =>
      r.fulfill(json({ error: 'documentoIds: Required', codigo: 'DATOS_INVALIDOS', campo: 'documentoIds' }, 400)));
    await page.getByRole('checkbox', { name: 'Seleccionar Licencia de tránsito ZZA 107' }).check();
    await page.getByRole('button', { name: 'Programar entrega (1)' }).click();
    const modal = page.getByRole('dialog', { name: 'Programar entrega' });
    await modal.getByRole('combobox', { name: /Mensajero/ }).selectOption({ label: 'Ana Prueba' });
    await modal.getByRole('button', { name: 'Programar entrega (1)' }).click();
    await expect(modal.getByText('No se programó nada.')).toBeVisible();
    await expect(modal.getByText('Revise los datos del formulario e inténtelo de nuevo.')).toBeVisible();
    await expect(modal.getByText('documentoIds: Required')).toHaveCount(0);
    await expect(modal.getByRole('combobox', { name: /Mensajero/ })).not.toHaveAttribute('aria-invalid', 'true');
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
      direccion: {
        libre: { direccion: 'Calle 10 # 43-20', municipio: 'Loma Verde', indicaciones: null, contactoNombre: null, contactoTelefono: null },
        guardar: false,
      },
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

  test('salida externa a un tercero: el 422 FIRMA_INVALIDA va bajo la firma, sin recargar, y se vuelve a firmar', async ({ page }) => {
    await abrirEnFlit(page);
    // Solo cuentan las lecturas de «En FLIT» posteriores al 422 (el modo estricto duplica la del montaje).
    let rechazada = false;
    let recargas = 0;
    let envios = 0;
    await page.route(/\/api\/flito\/logistica\/flit\/en-flit$/, (r) => {
      if (rechazada) recargas += 1;
      return r.fulfill(json(EN_FLIT));
    });
    await page.route(/\/api\/flito\/logistica\/flit\/salidas-externas$/, (r) => {
      envios += 1;
      if (envios === 1) {
        rechazada = true;
        return r.fulfill(json({ error: 'receptor.firma: no es una imagen PNG válida', codigo: 'FIRMA_INVALIDA' }, 422));
      }
      return r.fulfill(json({ trasladoId: T_PAQ, actaId: 'acta-t', documentos: 1 }));
    });
    await page.getByRole('checkbox', { name: 'Seleccionar Licencia de tránsito ZZA 112' }).check();
    await page.getByRole('button', { name: 'Salida externa (1)' }).click();
    const modal = page.getByRole('dialog', { name: 'Salida externa' });
    await modal.getByRole('radio', { name: /Lo recoge un tercero/ }).check();
    const nombre = modal.getByRole('textbox', { name: 'Nombre de quien recoge (obligatorio)' });
    await nombre.fill('Marta Ejemplo');
    await trazar(modal.getByRole('img', { name: /Firma de quien recoge/ }));
    await modal.getByRole('button', { name: 'Entregar a Marta Ejemplo' }).click();

    // El copy va bajo el lienzo, como descripción del grupo de la firma: ni el texto crudo ni «La lista cambió…».
    const COPY = 'No pudimos leer la firma. Pulse «Limpiar» y pídale a quien recoge que firme de nuevo.';
    const grupoFirma = modal.getByRole('group', { name: 'Firma de quien recoge (obligatorio)' });
    await expect(grupoFirma).toHaveAccessibleDescription(COPY);
    await expect(grupoFirma).toHaveAttribute('data-invalido', 'true');
    await expect(modal.getByText('receptor.firma: no es una imagen PNG válida')).toHaveCount(0);
    await expect(modal.getByText(/La lista cambió/)).toHaveCount(0);
    // La ventana sigue abierta con lo escrito: el tercero elegido, el nombre y la firma, todavía capturada.
    await expect(modal.getByRole('radio', { name: /Lo recoge un tercero/ })).toBeChecked();
    await expect(nombre).toHaveValue('Marta Ejemplo');
    await expect(modal.getByRole('img', { name: 'Firma de quien recoge, capturada' })).toBeVisible();

    // «Limpiar» quita el error; se firma de nuevo y se entrega con el mismo nombre.
    await modal.getByRole('button', { name: 'Limpiar' }).click();
    await expect(modal.getByText(COPY)).toHaveCount(0);
    // Sin recarga hasta aquí: la lista no cambió (mutante: `recargar: true` → «En FLIT» se vuelve a pedir tras el 422).
    expect(recargas).toBe(0);
    await trazar(modal.getByRole('img', { name: /Firma de quien recoge/ }));
    await modal.getByRole('button', { name: 'Entregar a Marta Ejemplo' }).click();
    await expect(page.getByText('Entregados a Marta Ejemplo: 1 documento de Leasing Demo S.A.')).toBeVisible();
    expect(envios).toBe(2);
  });

  test('coordinador del proveedor: lo de sus compañías, sin tarifa ni «Salida externa», con sus mensajeros', async ({ page }) => {
    await entrarComoCoordinador(page);
    await mockConsola(page);
    // Su compañía, con lo que llegó hoy (`dias` 0 → «Día 1»; `diasMax` 0 → «todo llegó hoy»). Aunque el grupo trajera
    // la tarifa, al coordinador no se le pinta ningún precio (ADR-0039 D4).
    const suyo = { ...EN_FLIT, grupos: [{ ...EN_FLIT.grupos[0], diasMax: 0, conAlerta: 0, documentos: [docFlit(DOC_FLIT_HOY)] }] };
    await page.route(/\/api\/flito\/logistica\/flit\/en-flit$/, (r) => r.fulfill(json(suyo)));
    await page.route(/\/api\/flito\/logistica\/flit\/companias\/\d+\/mensajeros$/, (r) =>
      r.fulfill(json({ ...MENSAJEROS_ENTREGA, mensajeros: [MENSAJEROS_ENTREGA.mensajeros[0]] })));
    let cuerpo: Record<string, unknown> | null = null;
    await page.route(/\/api\/flito\/logistica\/flit\/entregas-programadas$/, (r) => {
      cuerpo = r.request().postDataJSON() as Record<string, unknown>;
      return r.fulfill(json({ trasladoId: T_PROG, actaId: 'acta-p', documentos: 1 }));
    });
    await abrirPestana(page, 'En FLIT');
    await expect(page.getByText('Lo de sus compañías que está en FLIT, con sus días. Marque lo que sale y programe la entrega con uno de sus mensajeros.')).toBeVisible();
    // Una sola compañía: sin filtro de compañía, y el resumen sin el nombre del proveedor.
    await expect(page.getByRole('combobox', { name: 'Compañía' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Leasing Demo S\.A\..*todo llegó hoy/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Logística Demo/ })).toHaveCount(0);
    await expect(page.getByRole('table').getByText('Día 1', { exact: true })).toBeVisible();

    await page.getByRole('checkbox', { name: 'Seleccionar Licencia de tránsito ZZA 112' }).check();
    await expect(page.getByRole('button', { name: 'Programar entrega (1)' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Salida externa/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Programar entrega (1)' }).click();
    const modal = page.getByRole('dialog', { name: 'Programar entrega' });
    await expect(modal.getByText('Uno de sus mensajeros. La ve en su ruta para pasar a recogerla en FLIT.')).toBeVisible();
    await expect(modal.getByText(/\$\s?9\.500/)).toHaveCount(0);
    await expect(modal.getByText(/tarifa/i)).toHaveCount(0);
    await expect(modal.locator('optgroup')).toHaveCount(0);
    await modal.getByRole('combobox', { name: /Mensajero/ }).selectOption({ label: 'Ana Prueba' });
    await modal.getByRole('button', { name: 'Programar entrega (1)' }).click();
    await expect(page.getByText('Entrega programada con Ana Prueba: 1 documento de Leasing Demo S.A. FLIT se los entrega cuando pase a recogerlos.')).toBeVisible();
    expect(cuerpo).toMatchObject({ companiaId: LEASING.id, documentoIds: ['df-2'], mensajeroId: 9 });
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
    await expect(modal.getByText('Calle 10 # 43-20 · Loma Verde', { exact: true })).toBeVisible();
    await expect(modal.locator('canvas')).toHaveCount(0);
    await expect(modal.getByRole('combobox', { name: /Mensajero/ })).toHaveValue('9');
    await expect(modal.getByText(`Queda registrado con su usuario (${OPERACIONES_USER.name}) y la hora: no hace falta firma.`, { exact: false })).toBeVisible();
    await expect(modal.getByText(OPERACIONES_USER.username, { exact: false })).toHaveCount(0);
    await modal.getByRole('button', { name: 'Despachar a Ana Prueba' }).click();
    await expect(page.getByText('Viaje despachado a Ana Prueba.')).toBeVisible();
    expect(envios).toHaveLength(1);
    expect(envios[0].body).toEqual({ mensajeroId: 9 });
    expect(envios[0].clave).not.toBe('');
  });

  test('Épica #15055: el acta al cliente muestra «dirección · municipio» o «Sin dirección de entrega»; a FLIT y sin tramo, nada', async ({ page }) => {
    await entrar(page);
    const LEGADO = acta({ id: 'acta-l', companiaId: 11, companiaNombre: 'Legado Demo S.A.S.', trasladoId: null, tramo: null });
    await mockConsola(page, [...ACTAS, LEGADO]);
    await abrirPestana(page, 'Actas');

    await expect(page.getByRole('row', { name: /Leasing Demo S\.A\./ }).getByText('Calle 10 # 43-20 · Loma Verde', { exact: true })).toBeVisible();
    // Paquetería desde FLIT: la dirección se muestra igual.
    await expect(page.getByRole('row', { name: /Concesionario Demo S\.A\./ }).getByText('Carrera 5 # 1-10 · Valle Demo', { exact: true })).toBeVisible();
    await expect(page.getByRole('row', { name: /Renting Demo/ }).getByText('Sin dirección de entrega', { exact: true })).toBeVisible();
    await expect(page.getByRole('row', { name: /Flota Demo/ }).getByText('Sin dirección de entrega')).toHaveCount(0);
    await expect(page.getByRole('row', { name: /Legado Demo/ }).getByText('Sin dirección de entrega')).toHaveCount(0);
    await expect(page.getByText('Sin dirección de entrega', { exact: true })).toHaveCount(1);

    // Por debajo de `lg`, la tarjeta lleva la misma línea.
    await page.setViewportSize({ width: 390, height: 844 });
    const tarjeta = (nombre: RegExp) => page.getByRole('listitem').filter({ hasText: nombre });
    await expect(tarjeta(/Leasing Demo S\.A\./).getByText('Calle 10 # 43-20 · Loma Verde', { exact: true })).toBeVisible();
    await expect(tarjeta(/Renting Demo/).getByText('Sin dirección de entrega', { exact: true })).toBeVisible();
    await expect(tarjeta(/Flota Demo/).getByText('Sin dirección de entrega')).toHaveCount(0);
  });

  test('F4 (P14): el 403 DESPACHO_SOLO_FLIT al despachar se lee con su copy y vuelve a pedir «Actas»', async ({ page }) => {
    await entrar(page);
    await mockConsola(page);
    // Solo cuentan las lecturas de «Actas» posteriores al 403 (el modo estricto duplica la del montaje).
    let rechazado = false;
    let recargas = 0;
    await page.route(/\/api\/flito\/logistica\/actas$/, (r) => {
      if (rechazado) recargas += 1;
      return r.fulfill(json(ACTAS));
    });
    await page.route(/\/api\/flito\/logistica\/actas\/acta-p\/mensajeros$/, (r) => r.fulfill(json(MENSAJEROS_ACTA)));
    await page.route(/\/api\/flito\/logistica\/traslados\/[^/]+\/despachar$/, (r) => {
      rechazado = true;
      return r.fulfill(json({ error: 'DESPACHO_SOLO_FLIT: origen=flit', codigo: 'DESPACHO_SOLO_FLIT' }, 403));
    });
    await abrirPestana(page, 'Actas');
    await page.getByRole('button', { name: 'Despachar acta de Leasing Demo S.A.' }).click();
    const modal = page.getByRole('dialog', { name: 'Despachar el viaje' });
    await modal.getByRole('button', { name: 'Despachar a Ana Prueba' }).click();

    await expect(modal.getByRole('alert').filter({ hasText: 'Lo que sale de FLIT lo despacha el personal de FLITO.' })).toBeVisible();
    await expect(modal.getByText('origen=flit')).toHaveCount(0);
    await expect(page.getByText('Viaje despachado a Ana Prueba.')).toHaveCount(0);
    await expect.poll(() => recargas).toBe(1);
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
    // Decisión del equipo (2026-12-13): la paquetería despachada también ofrece «Devolver», para el paquete que la
    // transportadora trae de vuelta (el API lo devuelve a «En FLIT»), a quien opera viajes ajenos, como esta sesión.
    // El viaje con mensajero despachado, igual.
    await expect(page.getByRole('button', { name: 'Devolver acta de Concesionario Demo S.A.' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Devolver acta de Flota Demo S.A.S.' })).toBeVisible();
    await page.getByRole('button', { name: 'La transportadora entregó el acta de Concesionario Demo S.A.' }).click();
    const modal = page.getByRole('dialog', { name: 'La transportadora entregó' });
    await expect(modal.getByText('Servientrega Demo')).toBeVisible();
    await expect(modal.getByText('Carrera 5 # 1-10 · Valle Demo', { exact: true })).toBeVisible();
    await modal.getByRole('button', { name: 'Confirmar entrega' }).click();
    await expect(page.getByText('Entrega confirmada: 1 documento de Concesionario Demo S.A., por Servientrega Demo.')).toBeVisible();
    expect(pedido?.url).toContain(`/traslados/${T_PAQ}/entregado-transportadora`);
    expect(pedido?.body).toEqual({});
    expect(pedido?.clave).not.toBe('');
  });

  test('sin «operar actas ajenas», la paquetería despachada no ofrece «Devolver» y el acta con mensajero sí', async ({ page }) => {
    // Con `logistica.actas.devolver` pero sin `operar_ajenas`: el acta de paquetería no tiene mensajero y el API
    // (`exigirPropia`) respondería 403. El acta con mensajero conserva su «Devolver».
    const sinAjenas = OPERACIONES_FLIT.filter((f) => f !== 'logistica.actas.operar_ajenas');
    expect(sinAjenas).toContain('logistica.actas.devolver');
    await entrar(page, sinAjenas);
    await mockConsola(page);
    await abrirPestana(page, 'Actas');

    const paqueteria = page.getByRole('row', { name: /Concesionario Demo S\.A\./ });
    await expect(paqueteria.getByRole('button', { name: 'La transportadora entregó el acta de Concesionario Demo S.A.' })).toBeVisible();
    await expect(paqueteria.getByRole('button', { name: /^Devolver/ })).toHaveCount(0);
    await expect(page.getByRole('row', { name: /Flota Demo/ }).getByRole('button', { name: 'Devolver acta de Flota Demo S.A.S.' })).toBeVisible();
  });

  test('§10.1: el 409 TRASLADO_NO_EN_TRANSITO de «La transportadora entregó» se lee con su copy y vuelve a pedir «Actas»', async ({ page }) => {
    await entrar(page);
    await mockConsola(page);
    // Solo cuentan las lecturas de «Actas» posteriores al 409 (el modo estricto duplica la del montaje).
    let rechazado = false;
    let recargas = 0;
    await page.route(/\/api\/flito\/logistica\/actas$/, (r) => {
      if (rechazado) recargas += 1;
      return r.fulfill(json(ACTAS));
    });
    await page.route(/\/api\/flito\/logistica\/flit\/traslados\/[^/]+\/entregado-transportadora$/, (r) => {
      rechazado = true;
      return r.fulfill(json({ error: 'TRASLADO_NO_EN_TRANSITO: estado=entregado', codigo: 'TRASLADO_NO_EN_TRANSITO' }, 409));
    });
    await abrirPestana(page, 'Actas');
    await page.getByRole('button', { name: 'La transportadora entregó el acta de Concesionario Demo S.A.' }).click();
    const modal = page.getByRole('dialog', { name: 'La transportadora entregó' });
    await modal.getByRole('button', { name: 'Confirmar entrega' }).click();

    await expect(modal.getByText('No se confirmó la entrega.')).toBeVisible();
    await expect(modal.getByText('Este envío ya no está en tránsito: ya se confirmó su entrega o cambió. Revise la lista actualizada.')).toBeVisible();
    await expect(modal.getByText('estado=entregado')).toHaveCount(0);
    await expect(page.getByText(/^Entrega confirmada/)).toHaveCount(0);
    await expect.poll(() => recargas).toBe(1);
  });

  test('«Anular programación» con el motivo de la ventana de anular, solo en la entrega programada aún sin despachar', async ({ page }) => {
    await entrar(page);
    await mockConsola(page);
    let pedido: { url: string; body: unknown; clave: string } | null = null;
    await page.route(/\/api\/flito\/logistica\/traslados\/[^/]+\/anular$/, (r) => {
      pedido = { url: r.request().url(), body: r.request().postDataJSON(), clave: claveDe(r.request()) };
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
    expect(pedido?.clave).not.toBe('');
  });

  test('«Recibir en «En camino»» lleva a esa pestaña en lugar de firmar la llegada', async ({ page }) => {
    await entrar(page);
    await mockConsola(page);
    await page.route(/\/api\/flito\/logistica\/flit\/en-camino$/, (r) => r.fulfill(json(EN_CAMINO)));
    await abrirPestana(page, 'Actas');
    await expect(page.getByRole('button', { name: /Firmar llegada/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Recibir en «En camino» el acta de Flota Demo S.A.S.' }).click();
    await expect(page).toHaveURL(/\/flito\/logistica\/en-camino$/);
    await expect(enlaceEtapa(page, 'en-camino')).toHaveAttribute('aria-current', 'page');
    await expect(cabeceraEnCamino(page)).toBeVisible();
  });

  test('P14: el proveedor no ve «Despachar» en lo que sale de FLIT, y sí en lo suyo que sale del organismo', async ({ page }) => {
    await entrarComoCoordinador(page);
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

test('una etapa que responde 403 al leer desaparece con el aviso de página', async ({ page }) => {
  await entrar(page);
  await mockConsola(page);
  await page.route(/\/api\/flito\/logistica\/flit\/en-camino$/, (r) => r.fulfill(json({ error: 'Sin permiso' }, 403)));
  await abrirPestana(page, 'En camino');
  await expect(page.getByText('Ya no tiene acceso a «En camino».')).toBeVisible();
  await expect(page.getByText('Se la quitamos de la barra. Vuelva a iniciar sesión si cree que es un error.')).toBeVisible();
  await expect(enlaceEtapa(page, 'en-camino')).toHaveCount(0);
  await expect(enlaceEtapa(page, 'en-flit')).toBeVisible();
});
