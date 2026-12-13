import { test, expect } from '../helpers/fixtures';
import { loginAs, FINANCIERA_USER, OPERACIONES_USER } from '../helpers/auth';

// Épica #15021, B3U-c — el panel «Viajes de logística» del Reporte de costos agrupado por viaje (tramo), con los
// conceptos de N2 y «Aplicar tarifa». UX `docs/ux/logistica-tramos-en-flit-15021.md` §10.5 y F8; contrato G9/G10
// (`docs/diseno/epica-15021-n2-b3u-delta.md`). Todo `/api` mockeado; datos ficticios (placas ZZ, nombres demo).

type Pagina = import('@playwright/test').Page;
type Ruta = import('@playwright/test').Route;

const json = (route: Ruta, cuerpo: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(cuerpo) });

const TRAMITE = 'aaaa0000-0000-0000-0000-000000015021';
const FLIT = 'FLIT-48231';
const EMPRESA = 'Renting Demo S.A.S.';

/** Un concepto de costo de proveedor con valor (`CostoProveedorConcepto`): la celda nunca lo recibe null. */
const costo = (proveedor: string, valor: number) => ({
  estado: 'costo', proveedorId: `p-${proveedor}`, proveedor, vigenciaId: 'v-1', valor,
  fechaReferencia: '2026-12-10T12:00:00.000Z', contadoEnTramiteId: null, contadoEnIdFlit: null,
});

/** La fila del reporte: la forma completa que pinta la tabla, con datos ficticios. */
const FILA = {
  tramiteId: TRAMITE, idFlit: FLIT, placa: 'ZZA107', estado: 'Aprobado', empresa: EMPRESA, tipoTramite: 'Traspaso',
  vin: '9ZZDEMO0000015021', marca: 'Marca Demo', linea: 'Línea Demo',
  fechaAprobacion: '2026-12-14T15:30:00.000Z', fechaCreacion: '2026-12-02T10:00:00.000Z',
  soat: 450000, impuesto: 120000, derechoTramite: 80000, logistica: 16000, tramiteDigital: 200000,
  gmf: 3460, total: 869460, sellada: false, estadoLiquidacion: null, noConfigurados: [], sinRecibo: [],
  pendientesPago: [], autogestionados: [], noAplican: [],
  estadoFacturacion: 'no_enviado', facturaNumero: null, facturaRequiereRevision: false,
  soatConciliado: false, boletaReferencia: null, soatConciliadoEn: null,
  titularNombres: 'Laura Demo', titularApellidos: 'Ejemplo', titularRazonSocial: null,
  titularTipoDocumento: 'CC', titularDocumento: '9912345678',
  organismoCodigo: '05266', organismoNombre: 'Envigado', mes: '2026-12', trimestre: '2026-T4',
  totalReintegro: 669460, totalServicio: 200000,
  serviciosAdicionales: 0, serviciosAdicionalesCantidad: 0,
  logisticaViajesCantidad: 2,
  origenes: { tramiteDigital: 'tarifa', logistica: 'tarifa' },
  valorDocumental: { tramiteDigital: null, logistica: null, serviciosAdicionales: null },
  costoProveedorSoat: costo('Aseguradora Demo', 48000), costoProveedorLogistica: costo('Transportes Demo', 16000),
  costoProveedorTotal: 64000,
};

const TOTALES = {
  totales: {
    soat: 450000, impuesto: 120000, derechoTramite: 80000, logistica: 16000, tramiteDigital: 200000, gmf: 3460,
    total: 869460, filasIncompletas: 0, totalReintegro: 669460, totalServicio: 200000, serviciosAdicionales: 0,
  },
  totalesCostosProveedor: {
    costoProveedorSoat: 48000, costoProveedorLogistica: 16000, costoProveedorTotal: 64000, tramitesCostoSinConfigurar: 0,
  },
};

/** Las lecturas del reporte que no son el desglose. Devuelve cuántas veces se pidió la lista (el `refrescar()`). */
async function mockReporte(page: Pagina) {
  const peticiones = { lista: 0 };
  await page.route(/\/api\/finanzas\/reporte-costos\/facetas/, (route) => json(route, {
    estados: ['Aprobado'], empresas: [{ valor: '999000111-1', nombre: EMPRESA }], concesiones: [], tipos: ['Traspaso'],
    organismos: [{ valor: '05266', nombre: 'Envigado' }],
  }));
  await page.route(/\/api\/finanzas\/reporte-costos\/totales/, (route) => json(route, TOTALES));
  await page.route(/\/api\/finanzas\/reporte-costos\/facturacion-electronica/, (route) => json(route, {
    no_enviado: 1, encolado: 0, en_proceso: 0, emitido: 0, aceptado: 0, rechazado: 0, anulado: 0, fallido: 0, total: 1,
  }));
  await page.route(/\/api\/siigo\/facturacion\/tramites/, (route) => json(route, { items: [] }));
  await page.route(/\/api\/siigo\/elegibilidad\/tramites/, (route) => json(route, {
    items: [], resumen: {
      total: 0, elegibles: 0, noElegibles: 0, anterioresAlCorte: 0,
      porMotivo: {
        liquidacion_no_facturada: 0, documentacion_incompleta: 0, anterior_al_corte: 0, sin_compania: 0,
        tercero_sin_vincular: 0, cliente_no_facturable: 0, compuerta_cerrada: 0, ya_facturado: 0,
      },
    },
  }));
  await page.route(/\/api\/finanzas\/reporte-costos\?/, (route) => {
    peticiones.lista += 1;
    return json(route, {
      items: [FILA], total: 1, page: 1, pageSize: 50, ...TOTALES,
      resumen: { listo: 1, incompleto: 0, porFacturar: 0, facturado: 0 },
    });
  });
  return peticiones;
}

// ── Líneas de traslado de N2 (G10) ─────────────────────────────────────────────────────────────────────────────

type Concepto = 'logistica_flit' | 'logistica_cliente' | 'logistica_flit_cliente' | 'costo_externo' | 'incluido' | 'sin_cobro' | 'sin_tarifa';
interface Tramo {
  id: string;
  destino: 'flit' | 'cliente';
  origen: 'organismo' | 'flit';
  medio: 'mensajero' | 'correo_externo' | 'paqueteria' | 'tercero';
  fecha: string;
  transportadora?: string | null;
  guia?: string | null;
}

const uuidLinea = (n: number) => `11110000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const uuidTramo = (n: number) => `22220000-0000-0000-0000-${String(n).padStart(12, '0')}`;

/** Una línea de N2: con los campos de P10 (origen, medio, transportadora, guía, fecha, tipo de documento). */
const lineaN2 = (n: number, tramo: Tramo, tipoDocumento: 'licencia_transito' | 'placa', conceptoPrecio: Concepto,
  precio: number | null, cobraEnLineaId: string | null = null) => ({
  id: uuidLinea(n), documentoId: `dddd0000-0000-0000-0000-${String(n).padStart(12, '0')}`, trasladoId: tramo.id,
  destino: tramo.destino, conceptoPrecio, precio, tarifaVigenciaId: precio === null ? null : 'vvvv0000-0000-0000-0000-000000000001',
  origen: tramo.origen, medio: tramo.medio, transportadora: tramo.transportadora ?? null, guia: tramo.guia ?? null,
  fecha: tramo.fecha, tipoDocumento, cobraEnLineaId,
});

// Fechas a media mañana de Bogotá (15:00 UTC): el día no cambia con la zona.
const A_FLIT: Tramo = { id: uuidTramo(1), destino: 'flit', origen: 'organismo', medio: 'mensajero', fecha: '2026-12-09T15:00:00.000Z' };
const DESDE_FLIT: Tramo = { id: uuidTramo(2), destino: 'cliente', origen: 'flit', medio: 'mensajero', fecha: '2026-12-14T15:00:00.000Z' };
const PAQUETERIA: Tramo = {
  id: uuidTramo(3), destino: 'cliente', origen: 'flit', medio: 'paqueteria', fecha: '2026-12-14T15:00:00.000Z',
  transportadora: 'Mensajería Exprés Demo', guia: '7781-2290',
};
const CORREO: Tramo = {
  id: uuidTramo(4), destino: 'flit', origen: 'organismo', medio: 'correo_externo', fecha: '2026-12-10T15:00:00.000Z',
  transportadora: 'Transportadora Demo',
};
const TERCERO: Tramo = { id: uuidTramo(5), destino: 'cliente', origen: 'flit', medio: 'tercero', fecha: '2026-12-15T15:00:00.000Z' };

const LICENCIA_SIN_TARIFA = uuidLinea(3);

/** El desglose `vigente` de N2: la tarifa llega null porque el cobro está en las líneas. */
const desglose = (traslados: unknown[], totalLogistica: number | null, totalTraslados: number) => ({
  tramiteId: TRAMITE, idFlit: FLIT, placa: 'ZZA107', gestionaLogistica: true, liquidado: false, liquidadoEn: null,
  origen: 'vigente' as const, tarifa: null, totalViajes: 2, totalLogistica, items: [], traslados, totalTraslados,
});

/** AC5 con mensajero y Q5: a FLIT cobra la licencia (la placa va incluida); la entrega desde FLIT quedó sin tarifa. */
const MENSAJERO_Q5 = desglose([
  lineaN2(1, A_FLIT, 'licencia_transito', 'logistica_flit', 16000),
  lineaN2(2, A_FLIT, 'placa', 'incluido', 0, uuidLinea(1)),
  lineaN2(3, DESDE_FLIT, 'licencia_transito', 'sin_tarifa', null),
  lineaN2(4, DESDE_FLIT, 'placa', 'incluido', 0, LICENCIA_SIN_TARIFA),
], 16000, 16000);

/** El mismo trámite después de «Aplicar tarifa»: la entrega desde FLIT toma $ 14.000. */
const MENSAJERO_APLICADA = desglose([
  lineaN2(1, A_FLIT, 'licencia_transito', 'logistica_flit', 16000),
  lineaN2(2, A_FLIT, 'placa', 'incluido', 0, uuidLinea(1)),
  lineaN2(3, DESDE_FLIT, 'licencia_transito', 'logistica_flit_cliente', 14000),
  lineaN2(4, DESDE_FLIT, 'placa', 'incluido', 0, LICENCIA_SIN_TARIFA),
], 30000, 30000);

/**
 * El GET del desglose responde lo que diga `cuerpo` EN CADA petición: el POST lo cambia para que el GET de después de
 * aplicar traiga lo nuevo. No se responde por orden de llegada porque en dev `StrictMode` monta dos veces y dispara dos
 * GET al abrir; por lo mismo, los contadores se comparan por «creció».
 */
async function mockDesglose(page: Pagina, cuerpo: unknown) {
  const ctl = { get: 0, cuerpo };
  await page.route(/\/api\/finanzas\/tramites\/[^/]+\/viajes-logistica/, (route) => {
    ctl.get += 1;
    return json(route, ctl.cuerpo);
  });
  return ctl;
}

interface PostAplicar { cuerpo: unknown; clave: string | undefined }

/**
 * El POST de G9. `respuestas` en orden (la última se repite). `alRecibir(intento)` corre antes de responder: cambia el
 * desglose o retiene la respuesta para ver «Aplicando…».
 */
async function mockAplicar(
  page: Pagina, respuestas: { status?: number; cuerpo: unknown }[], alRecibir?: (intento: number) => Promise<void> | void,
) {
  const posts: PostAplicar[] = [];
  await page.route(/\/api\/flito\/logistica\/flit\/lineas\/aplicar-tarifa$/, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    posts.push({ cuerpo: route.request().postDataJSON(), clave: route.request().headers()['idempotency-key'] });
    if (alRecibir) await alRecibir(posts.length);
    const r = respuestas.length > 1 ? respuestas.shift()! : respuestas[0];
    return json(route, r.cuerpo, r.status ?? 200);
  });
  return posts;
}

const panelViajes = (page: Pagina) => page.getByRole('dialog', { name: /^Viajes de logística · / });
const tramo = (page: Pagina, t: Tramo) => panelViajes(page).locator(`[data-tramo="${t.id}"]`);
const linea = (page: Pagina, n: number) => panelViajes(page).locator(`[data-linea="${uuidLinea(n)}"]`);

/** Entra al reporte y abre «Viajes» de la fila desde el menú ⋮. */
async function abrirPanel(page: Pagina) {
  await page.goto('/finanzas/reporte-costos');
  await expect(page.getByText(FLIT).first()).toBeVisible();
  await page.getByRole('button', { name: `Más acciones de ${FLIT}`, exact: true }).click();
  await page.getByRole('menu').getByRole('menuitem', { name: new RegExp(`^Viajes de logística de ${FLIT}:`) }).click();
  await expect(panelViajes(page)).toBeVisible();
  await expect(panelViajes(page).getByRole('status', { name: 'Consultando los viajes…' })).toHaveCount(0);
}

test.describe('Épica #15021 B3U-c — «Viajes de logística» por viaje, con «Aplicar tarifa»', () => {
  test('AC5 con mensajero y Q5: «Viaje a FLIT» y «Entrega desde FLIT», incluido, sin tarifa y la nota naranja', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockReporte(page);
    await mockDesglose(page, MENSAJERO_Q5);
    await abrirPanel(page);
    const panel = panelViajes(page);

    // Una cabecera por viaje (h3), en el orden del servidor, con el medio y la fecha debajo.
    await expect(panel.getByRole('heading', { level: 3 })).toHaveText(['Viaje a FLIT', 'Entrega desde FLIT']);
    await expect(tramo(page, A_FLIT).locator('[data-detalle-tramo]')).toHaveText('Mensajero · 9 dic.');
    await expect(tramo(page, DESDE_FLIT).locator('[data-detalle-tramo]')).toHaveText('Mensajero · 14 dic.');

    // Por documento: el precio, «Incluido · se cobra una vez por trámite» y el chip «Sin tarifa».
    await expect(linea(page, 1)).toContainText('Licencia de tránsito');
    await expect(linea(page, 1)).toContainText('$ 16.000');
    await expect(linea(page, 2)).toContainText('Placa');
    await expect(linea(page, 2)).toContainText('Incluido');
    await expect(linea(page, 2)).toContainText('se cobra una vez por trámite');
    await expect(linea(page, 3).locator('[data-flit-chip]')).toHaveText('Sin tarifa');
    await expect(linea(page, 3).getByRole('button', { name: /^Aplicar tarifa/ })).toBeVisible();
    // mutante: un null pintado como «$ 0» o como «—» en vez del chip
    await expect(linea(page, 3)).not.toContainText('$');
    await expect(linea(page, 4)).toContainText('Incluido');

    // Pie: dos VIAJES (tramos) aunque haya cuatro líneas; el total es el del servidor; la nota naranja.
    await expect(panel.locator('[data-pie="viajes"]')).toHaveText('2 viajes');
    await expect(panel).toContainText('Total logística $ 16.000');
    await expect(panel.locator('[data-nota="sin-tarifa"]'))
      .toHaveText('Una línea sin tarifa no suma al total ni se liquida hasta que se aplique.');
    // El viaje incluido de antes no aparece: el cobro está en las líneas.
    await expect(panel.locator('[data-viaje="1"]')).toHaveCount(0);
  });

  test('AC5 con paquetería: «costo del envío» con la transportadora y la guía', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockReporte(page);
    await mockDesglose(page, desglose([
      lineaN2(1, A_FLIT, 'licencia_transito', 'logistica_flit', 16000),
      lineaN2(2, A_FLIT, 'placa', 'incluido', 0, uuidLinea(1)),
      lineaN2(5, PAQUETERIA, 'licencia_transito', 'costo_externo', 11250),
      lineaN2(6, PAQUETERIA, 'placa', 'costo_externo', 11250),
    ], 38500, 38500));
    await abrirPanel(page);
    const panel = panelViajes(page);

    await expect(panel.getByRole('heading', { level: 3 })).toHaveText(['Viaje a FLIT', 'Entrega desde FLIT']);
    await expect(tramo(page, PAQUETERIA).locator('[data-detalle-tramo]'))
      .toHaveText('Paquetería · Mensajería Exprés Demo · guía 7781-2290 · 14 dic.');
    for (const n of [5, 6]) {
      await expect(linea(page, n)).toContainText('$ 11.250');
      await expect(linea(page, n)).toContainText('costo del envío');
    }
    await expect(panel.locator('[data-pie="viajes"]')).toHaveText('2 viajes');
    await expect(panel).toContainText('Total logística $ 38.500');
    // Sin líneas sin tarifa no hay nota naranja ni botón.
    await expect(panel.locator('[data-nota="sin-tarifa"]')).toHaveCount(0);
    await expect(panel.getByRole('button', { name: /^Aplicar tarifa/ })).toHaveCount(0);
  });

  test('llega a FLIT por correo y lo recoge un tercero: las dos cabeceras y «Sin cobro»', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockReporte(page);
    await mockDesglose(page, desglose([
      lineaN2(7, CORREO, 'licencia_transito', 'costo_externo', 9000),
      lineaN2(8, TERCERO, 'licencia_transito', 'sin_cobro', 0),
      lineaN2(9, TERCERO, 'placa', 'sin_cobro', 0),
    ], 9000, 9000));
    await abrirPanel(page);
    const panel = panelViajes(page);

    await expect(panel.getByRole('heading', { level: 3 })).toHaveText(['Llegó a FLIT por correo', 'Lo recogió un tercero en FLIT']);
    await expect(tramo(page, CORREO).locator('[data-detalle-tramo]'))
      .toHaveText('Correo o transportadora externa · Transportadora Demo · 10 dic.');
    await expect(linea(page, 7)).toContainText('$ 9.000');
    await expect(linea(page, 7)).toContainText('costo del envío');
    // mutante: `sin_cobro` pintado como precio («Sin costo» / «$ 0»)
    await expect(linea(page, 8)).toContainText('Sin cobro');
    await expect(linea(page, 9)).toContainText('Sin cobro');
    await expect(tramo(page, TERCERO)).not.toContainText('$');
    await expect(panel.locator('[data-pie="viajes"]')).toHaveText('2 viajes');
  });

  test('el conteo de viajes es por tramo: tres líneas de un mismo viaje son un viaje', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockReporte(page);
    const otroTramo: Tramo = { ...A_FLIT, id: uuidTramo(6) };
    await mockDesglose(page, desglose([
      lineaN2(1, A_FLIT, 'licencia_transito', 'logistica_flit', 16000),
      lineaN2(2, A_FLIT, 'placa', 'incluido', 0, uuidLinea(1)),
      lineaN2(10, otroTramo, 'licencia_transito', 'logistica_flit', 16000),
    ], 32000, 32000));
    await abrirPanel(page);
    const panel = panelViajes(page);

    // mutante: contar líneas → «3 viajes»
    await expect(panel.locator('[data-pie="viajes"]')).toHaveText('2 viajes');
    await expect(panel.locator('[data-tramo]')).toHaveCount(2);
    await expect(tramo(page, A_FLIT).locator('[data-linea]')).toHaveCount(2);
  });

  test('«Aplicar tarifa» aplica: «Aplicando…», toast con el precio, el desglose y la fila se recargan', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const reporte = await mockReporte(page);
    const desgloses = await mockDesglose(page, MENSAJERO_Q5);
    let soltar = () => {};
    const retenido = new Promise<void>((r) => { soltar = r; });
    const posts = await mockAplicar(page, [{ cuerpo: { aplicadas: 1, sinVigencia: [], omitidas: [] } }], async () => {
      await retenido;
      desgloses.cuerpo = MENSAJERO_APLICADA;
    });
    await abrirPanel(page);
    const panel = panelViajes(page);
    const listasAntes = reporte.lista;
    const getsAntes = desgloses.get;

    await linea(page, 3).getByRole('button', { name: /^Aplicar tarifa/ }).click();
    // Mientras aplica: «Aplicando…» y deshabilitado (no hay doble envío).
    const enCurso = linea(page, 3).getByRole('button', { name: /^Aplicando…/ });
    await expect(enCurso).toBeDisabled();
    soltar();

    await expect(page.getByRole('status').filter({ hasText: 'Tarifa aplicada: $ 14.000 a la entrega desde FLIT.' })).toBeVisible();
    await expect(linea(page, 3)).toContainText('$ 14.000');
    await expect(linea(page, 3).locator('[data-flit-chip]')).toHaveCount(0);
    await expect(panel.locator('[data-nota="sin-tarifa"]')).toHaveCount(0);
    await expect(panel).toContainText('Total logística $ 30.000');
    // El foco no se pierde: va a la línea, que ya no tiene botón.
    await expect(linea(page, 3)).toBeFocused();

    expect(posts).toHaveLength(1);
    expect(posts[0].cuerpo).toEqual({ lineaIds: [LICENCIA_SIN_TARIFA] });
    expect(posts[0].clave, 'la escritura lleva Idempotency-Key').toBeTruthy();
    expect(desgloses.get).toBeGreaterThan(getsAntes);
    // La celda «Logística» de la fila cambia con la tarifa: la página refresca (no `ejecutar()`).
    await expect.poll(() => reporte.lista).toBeGreaterThan(listasAntes);
    await expect(panel).toBeVisible();
  });

  test('sin vigencia: aviso persistente en el panel, la línea sigue sin tarifa y no hay toast de éxito', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockReporte(page);
    await mockDesglose(page, MENSAJERO_Q5);
    await mockAplicar(page, [{ cuerpo: { aplicadas: 0, sinVigencia: [LICENCIA_SIN_TARIFA], omitidas: [] } }]);
    await abrirPanel(page);
    const panel = panelViajes(page);

    await linea(page, 3).getByRole('button', { name: /^Aplicar tarifa/ }).click();

    // Es un ESTADO del panel (un `InlineAlert` dentro del diálogo), no un toast que se va solo.
    const aviso = panel.locator('[data-aviso="sin-vigencia"] [data-kit="alerta"]');
    await expect(aviso).toHaveAttribute('data-tono', 'warn');
    await expect(aviso).toHaveAttribute('role', 'alert');
    await expect(aviso).toContainText('No se aplicó la tarifa.');
    await expect(aviso).toContainText(
      `${EMPRESA} todavía no tiene tarifa «Entrega de FLIT a cliente». Cuando Financiera la fije en Tarifas, vuelva a aplicarla. La línea sigue sin tarifa.`,
    );
    await expect(linea(page, 3).locator('[data-flit-chip]')).toHaveText('Sin tarifa');
    await expect(page.getByRole('status').filter({ hasText: 'Tarifa aplicada' })).toHaveCount(0);
    // El botón vuelve y conserva el foco: se puede reintentar cuando Financiera fije la tarifa.
    await expect(linea(page, 3).getByRole('button', { name: /^Aplicar tarifa/ })).toBeFocused();
    // Sigue ahí pasado el tiempo de un toast (4 s): es persistente.
    await page.waitForTimeout(4_500);
    await expect(aviso).toBeVisible();
  });

  test('con `omitidas` lo dice en una frase sin jerga y recarga el desglose y la fila', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    const reporte = await mockReporte(page);
    const desgloses = await mockDesglose(page, MENSAJERO_Q5);
    // Otra persona la aplicó entretanto: el servidor la omite y el GET siguiente ya la trae con precio.
    await mockAplicar(page, [{ cuerpo: { aplicadas: 0, sinVigencia: [], omitidas: [LICENCIA_SIN_TARIFA] } }], () => {
      desgloses.cuerpo = MENSAJERO_APLICADA;
    });
    await abrirPanel(page);
    const getsAntes = desgloses.get;
    const listasAntes = reporte.lista;

    await linea(page, 3).getByRole('button', { name: /^Aplicar tarifa/ }).click();
    await expect(panelViajes(page).locator('[data-aviso="omitidas"]')).toContainText(
      'No se cambió nada: esa línea ya no estaba sin tarifa (ya tenía precio, se quitó o el trámite se liquidó).',
    );
    await expect(linea(page, 3)).toContainText('$ 14.000');
    expect(desgloses.get).toBeGreaterThan(getsAntes);
    await expect(page.getByRole('status').filter({ hasText: 'Tarifa aplicada' })).toHaveCount(0);
    // La línea cambió por otro lado: la celda «Logística» de la fila también (mutante: recargar solo con `aplicadas`).
    await expect.poll(() => reporte.lista).toBeGreaterThan(listasAntes);
  });

  test('un error del API pasa por el copy de FLIT, nunca el texto crudo, y «Reintentar» repite la misma clave', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockReporte(page);
    const desgloses = await mockDesglose(page, MENSAJERO_Q5);
    const posts = await mockAplicar(page, [
      { status: 500, cuerpo: { error: 'TypeError: detalle interno del servidor' } },
      { cuerpo: { aplicadas: 1, sinVigencia: [], omitidas: [] } },
    ], (intento) => { if (intento === 2) desgloses.cuerpo = MENSAJERO_APLICADA; });
    await abrirPanel(page);
    const panel = panelViajes(page);

    await linea(page, 3).getByRole('button', { name: /^Aplicar tarifa/ }).click();
    const aviso = panel.locator('[data-aviso="error"]');
    await expect(aviso).toContainText('No se pudo aplicar la tarifa. Revise la conexión e inténtelo de nuevo.');
    await expect(panel).not.toContainText('detalle interno');

    await aviso.getByRole('button', { name: 'Reintentar' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Tarifa aplicada' })).toBeVisible();
    await expect(aviso).toHaveCount(0);
    expect(posts).toHaveLength(2);
    // Mismo cuerpo tras un fallo de red o de servidor → misma `Idempotency-Key` (la réplica no duplica).
    expect(posts[1].clave).toBe(posts[0].clave);
  });

  test('sin la función no hay «Aplicar tarifa»: solo el chip', async ({ page }) => {
    // Financiera ve el reporte y el panel, pero no tiene `logistica.traslado.registrar`.
    await loginAs(page, FINANCIERA_USER);
    await mockReporte(page);
    await mockDesglose(page, MENSAJERO_Q5);
    await abrirPanel(page);
    await expect(linea(page, 3).locator('[data-flit-chip]')).toHaveText('Sin tarifa');
    await expect(panelViajes(page).getByRole('button', { name: /^Aplicar tarifa/ })).toHaveCount(0);
    await expect(panelViajes(page).locator('[data-nota="sin-tarifa"]')).toBeVisible();
  });

  test('con la función pero con enlace tampoco se ofrece: el reporte es «sin acceso» y no pide el API', async ({ page }) => {
    // El Reporte de costos no está en `MODULO_FRONTERA_DE_PAGINA` (shared-types): la frontera lo cierra a
    // TODO enlace, así que un usuario con enlace nunca llega al panel. El `!conEnlace` del panel es la
    // misma regla que `soloSinEnlace` de G9, por si la frontera cambia; esto prueba lo que el usuario ve hoy.
    await loginAs(page, { ...OPERACIONES_USER, tipoEnlace: 'compania' });
    const reporte = await mockReporte(page);
    const viajes = await mockDesglose(page, MENSAJERO_Q5);
    await page.goto('/finanzas/reporte-costos');
    await expect(page.getByRole('heading', { name: /No tienes acceso a/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Aplicar tarifa/ })).toHaveCount(0);
    expect(reporte.lista).toBe(0);
    expect(viajes.get).toBe(0);
  });

  test('el pie pinta el total del servidor aunque no cuadre con la suma de las líneas', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockReporte(page);
    // Las líneas suman $ 16.000 (la placa va incluida y la entrega sigue sin tarifa); el servidor dice $ 21.000.
    await mockDesglose(page, { ...MENSAJERO_Q5, totalLogistica: 21000 });
    await abrirPanel(page);

    await expect(linea(page, 1)).toContainText('$ 16.000');
    // mutante: sumar en la web (daría $ 16.000)
    await expect(panelViajes(page).getByText('Total logística', { exact: true }).locator('..')).toHaveText('Total logística $ 21.000');
  });

  test('un sello viejo sin los campos nuevos se pinta como antes, sin cabeceras inventadas', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockReporte(page);
    const viejo = (id: string, trasladoId: string, destino: 'flit' | 'cliente', conceptoPrecio: string, precio: number) => ({
      id, documentoId: 'dddd0000-0000-0000-0000-000000000099', trasladoId, destino, conceptoPrecio, precio, tarifaVigenciaId: null,
    });
    await mockDesglose(page, {
      ...desglose([
        viejo(uuidLinea(20), uuidTramo(20), 'flit', 'logistica_flit', 16000),
        viejo(uuidLinea(21), uuidTramo(21), 'cliente', 'logistica_cliente', 21000),
      ], 37000, 37000),
      origen: 'sellado', liquidado: true, liquidadoEn: '2026-12-15T15:00:00.000Z',
    });
    await abrirPanel(page);
    const panel = panelViajes(page);

    const filas = panel.getByRole('list', { name: 'Viajes del trámite' }).getByRole('listitem');
    await expect(filas).toHaveCount(2);
    await expect(filas.nth(0)).toContainText('Viaje a FLIT');
    await expect(filas.nth(0)).toContainText('$ 16.000');
    await expect(filas.nth(1)).toContainText('Viaje al cliente');
    await expect(filas.nth(1)).toContainText('$ 21.000');
    // mutante: inventar cabecera o medio para un sello que no los trae
    await expect(panel.getByRole('heading', { level: 3 })).toHaveCount(0);
    await expect(panel.locator('[data-detalle-tramo]')).toHaveCount(0);
    await expect(panel).not.toContainText('Mensajero');
    await expect(panel).toContainText('Sellado el');
    await expect(panel.locator('[data-pie="viajes"]')).toHaveText('2 viajes');
    await expect(panel).toContainText('Total logística $ 37.000');
  });
});
