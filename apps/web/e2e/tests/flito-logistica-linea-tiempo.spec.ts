import { mkdirSync } from 'node:fs';
import { test, expect } from '../helpers/fixtures';
import { loginAs, OPERACIONES_USER, funcionesDe } from '../helpers/auth';
import { abrirTramites } from '../helpers/consolaLogistica';
import { DATOS_DEMO, EMPRESAS_DEMO, NOMBRES_DEMO, ORGANISMOS_REALES } from '../helpers/datos-demo';

// HU #14126 — Línea de tiempo en el detalle de Logística. Reemplaza la bitácora del modal.
// La placa va en el título del modal (como antes) y nunca en la URL del GET.

type Page = import('@playwright/test').Page;

const FUNCION = 'logistica.documento.ver';

const TRAMITE = {
  tramiteId: 'tr-2', idFlit: 'FLIT-2002', placa: 'XYZ789', vin: 'VIN0000000000002', propietario: 'Ana Ruiz',
  companiaId: 5, companiaNombre: 'Concesionario Norte', companiaNit: '900111', organismoCodigo: '05001', organismoNombre: 'STT Medellín',
  docId: 'doc-2', estado: 'recogido', estadoLabel: 'Recogido', estadoSimple: 'registrada', estadoSimpleLabel: 'Registrada',
  numeroLicencia: '100381', numeroLt: 'LT-77', actaId: null, motivo: null, actualizadoEn: '2026-07-20T11:00:00Z',
};

const DETALLE = {
  ...TRAMITE, propietarioDocumento: null, combustible: null, tieneFoto: false,
  eventos: [{ id: 'ev-1', estadoAnterior: null, estadoNuevo: 'recogido', actorNombre: 'Mensajero E2E', lat: null, lng: null, motivo: null, origen: 'pwa', creadoEn: '2026-07-20T11:00:00Z' }],
};

const FACETAS = {
  estados: ['pendiente', 'registrada', 'despachada', 'entregada', 'novedad'],
  empresas: [{ nit: '900111', nombre: 'Concesionario Norte' }],
  organismos: [{ codigo: '05001', nombre: 'STT Medellín' }],
  companiasCerrables: [], mensajeros: [],
};

const ISO_LLEGADA = '2026-10-29T18:30:00.000Z';
const ISO_RECOGIDA = '2026-10-28T14:00:00.000Z';
const ISO_ACTA = '2026-10-27T11:15:00.000Z';

const LINEA_LLENA = {
  documentoId: 'doc-2',
  tramiteId: 'tr-2',
  hitos: [
    {
      id: 'h-llegada', tipo: 'llegada', fecha: ISO_LLEGADA,
      actorNombre: 'No Debe Verse', destino: 'sede-oculta', motivo: 'Recibida en ventanilla', estadoNuevo: 'en_flit',
    },
    {
      id: 'h-recogida', tipo: 'recogida', fecha: ISO_RECOGIDA,
      actorNombre: 'Mensajero Secreto', destino: null, motivo: null, estadoNuevo: 'recogido',
    },
    {
      id: 'h-acta', tipo: null, fecha: ISO_ACTA,
      actorNombre: null, destino: null, motivo: null, estadoNuevo: 'en_acta',
    },
  ],
};

// Épica #15021 — filas de la consola con los estados simples nuevos y la línea de tiempo con los hitos de la recogida
// del día y de la depuración del histórico. Solo datos demo (placas ZZ, nombres de NOMBRES_DEMO).
const TRAMITE_SIN_RECOGIDA = {
  tramiteId: 'tr-demo-1', idFlit: 'FLIT-DEMO-1', placa: DATOS_DEMO.placas[0], vin: DATOS_DEMO.vins[0], propietario: NOMBRES_DEMO[0],
  companiaId: 71, companiaNombre: EMPRESAS_DEMO[0], companiaNit: DATOS_DEMO.nits[0], organismoCodigo: '17001', organismoNombre: ORGANISMOS_REALES[0],
  docId: 'doc-demo-1', estado: 'generado', estadoLabel: 'Cerrado sin recogida (depuración)', estadoSimple: 'sin_recogida', estadoSimpleLabel: 'Sin recogida',
  numeroLicencia: '90000000101', numeroLt: 'LT90000000101', actaId: null, motivo: null, actualizadoEn: '2026-12-12T11:00:00Z',
  vigenciaTramite: 'vigente',
};

const TRAMITE_GESTION_CLIENTE = {
  tramiteId: 'tr-demo-2', idFlit: 'FLIT-DEMO-2', placa: DATOS_DEMO.placas[1], vin: DATOS_DEMO.vins[1], propietario: NOMBRES_DEMO[1],
  companiaId: 72, companiaNombre: EMPRESAS_DEMO[1], companiaNit: DATOS_DEMO.nits[1], organismoCodigo: '11001', organismoNombre: ORGANISMOS_REALES[1],
  docId: 'doc-demo-2', estado: 'gestion_cliente', estadoLabel: 'Lo gestiona el cliente', estadoSimple: 'gestion_cliente', estadoSimpleLabel: 'Lo gestiona el cliente',
  numeroLicencia: '90000000202', numeroLt: 'LT90000000202', actaId: null, motivo: null, actualizadoEn: '2026-12-11T15:00:00Z',
  vigenciaTramite: 'vigente',
};

// Del más reciente al más antiguo, como los entrega la API. Cada hito con el rótulo que debe verse en su fila.
const HITOS_RECOGIDA = [
  {
    hito: { id: 'h-cierre', tipo: 'cierre_historico', fecha: '2026-12-12T11:00:00.000Z', actorNombre: null, destino: null,
      motivo: 'Depuración del histórico de trámites aprobados', estadoNuevo: 'cierre_historico' },
    rotulo: 'Cerrado sin recogida (depuración)',
  },
  {
    hito: { id: 'h-reabierto', tipo: 'cierre_historico_revertido', fecha: '2026-12-11T20:00:00.000Z', actorNombre: NOMBRES_DEMO[3],
      destino: null, motivo: 'Revisión de la depuración', estadoNuevo: 'cierre_historico_revertido' },
    rotulo: 'Se reabrió el cierre de la depuración',
  },
  {
    hito: { id: 'h-revertida', tipo: 'exclusion_revertida', fecha: '2026-12-11T15:00:00.000Z', actorNombre: NOMBRES_DEMO[2],
      destino: null, motivo: null, estadoNuevo: 'generado' },
    rotulo: 'Volvió a pendientes',
  },
  {
    hito: { id: 'h-cliente', tipo: 'exclusion_creada', fecha: '2026-12-11T10:00:00.000Z', actorNombre: NOMBRES_DEMO[2],
      destino: null, motivo: null, estadoNuevo: 'gestion_cliente' },
    rotulo: 'Lo gestiona el cliente',
  },
  {
    hito: { id: 'h-correo', tipo: 'exclusion_creada', fecha: '2026-12-10T16:00:00.000Z', actorNombre: NOMBRES_DEMO[2],
      destino: null, motivo: null, estadoNuevo: 'generado' },
    rotulo: 'Llega por correo a FLIT',
  },
  {
    hito: { id: 'h-devuelto', tipo: 'devuelto_de_ot', fecha: '2026-12-10T12:00:00.000Z', actorNombre: NOMBRES_DEMO[4],
      destino: null, motivo: null, estadoNuevo: 'generado' },
    rotulo: 'Salió de la OT y volvió a pendientes',
  },
  {
    hito: { id: 'h-enviado', tipo: 'enviado_a_ot', fecha: '2026-12-09T14:00:00.000Z', actorNombre: NOMBRES_DEMO[2],
      destino: null, motivo: null, estadoNuevo: 'generado' },
    rotulo: 'Mandado a recoger en una OT',
  },
];

const RUTA_LINEA = /\/api\/flito\/logistica\/tramites\/tr-2\/linea-tiempo$/;

const CAPTURAS = '/tmp/hu14126-linea-tiempo';

function json(body: unknown, status = 200) {
  return { status, contentType: 'application/json' as const, body: JSON.stringify(body) };
}

async function mockConsola(page: Page, filas: ReadonlyArray<typeof TRAMITE> = [TRAMITE]) {
  await page.route(/\/api\/flito\/logistica\/facetas/, (route) => route.fulfill(json(FACETAS)));
  await page.route(/\/api\/flito\/logistica\/actas$/, (route) => route.fulfill(json([])));
  await page.route(/\/api\/flito\/logistica\/buscar$/, (route) =>
    route.fulfill(json({ items: filas, total: filas.length, page: 1, pageSize: 50 })));
  for (const fila of filas) {
    const detalle = fila === TRAMITE
      ? DETALLE
      : { ...fila, propietarioDocumento: null, combustible: null, tieneFoto: false, eventos: [] };
    await page.route(new RegExp(`/api/flito/logistica/${fila.tramiteId}$`), (route) => route.fulfill(json(detalle)));
    await page.route(new RegExp(`/api/flito/logistica/tramites/${fila.tramiteId}/viajes$`), (route) => route.fulfill(json({
      tramiteId: fila.tramiteId, idFlit: fila.idFlit, gestionaLogistica: true, liquidado: false,
      tarifaVigente: 45000, items: [], totalViajes: 1, totalAdicionales: 0,
    })));
  }
}

async function abrirDetalle(page: Page) {
  // Épica #15021 (bloque 5): la tabla de trámites vive en «Historial › Todos los trámites aprobados».
  await abrirTramites(page);
  await page.getByRole('row', { name: /XYZ789/ }).getByRole('button', { name: 'Detalle' }).click();
  await expect(page.getByRole('dialog')).toContainText('Trámite FLIT');
}

const seccion = (page: Page) => page.getByRole('region', { name: 'Línea de tiempo' });

async function fechaEnPagina(page: Page, iso: string) {
  return page.evaluate(
    (valor) => new Date(valor).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' }),
    iso,
  );
}

test.describe('FLITO — Logística · línea de tiempo (HU #14126)', () => {
  // Épica #15021 (bloque 5, spec §8.1): un solo componente con «Historial»; el más reciente va arriba y resaltado, con
  // la fecha debajo del título como el resto (antes, HU #14126, a la derecha). El motivo va en tinta secundaria.
  test('la llegada con motivo va arriba, resaltada y con su fecha debajo; la placa no va en la URL', async ({ page }) => {
    mkdirSync(CAPTURAS, { recursive: true });
    await page.setViewportSize({ width: 1366, height: 768 });
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    const urls: string[] = [];
    await page.route(RUTA_LINEA, (route) => {
      urls.push(route.request().url());
      return route.fulfill(json(LINEA_LLENA));
    });
    await abrirDetalle(page);

    const s = seccion(page);
    await expect(s.getByRole('heading', { name: 'Línea de tiempo' })).toBeVisible();
    const reciente = s.getByRole('listitem').first();
    await expect(reciente.getByText('Llegada a FLIT')).toBeVisible();
    await expect(reciente.getByText('Recibida en ventanilla')).toBeVisible();
    await expect(reciente).not.toContainText('En FLIT');
    await expect(reciente).not.toContainText('No Debe Verse');
    await expect(reciente).not.toContainText('sede-oculta');
    const motivo = reciente.getByText('Recibida en ventanilla');
    await expect(motivo).toHaveClass(/--color-text-secondary/);

    const fechaLlegada = await fechaEnPagina(page, ISO_LLEGADA);
    const cajaRotulo = await reciente.getByText('Llegada a FLIT').boundingBox();
    const cajaFecha = await reciente.locator('time').boundingBox();
    expect(cajaRotulo).not.toBeNull();
    expect(cajaFecha).not.toBeNull();
    expect(cajaFecha!.y).toBeGreaterThan(cajaRotulo!.y + 4);
    expect(Math.abs(cajaFecha!.x - cajaRotulo!.x)).toBeLessThan(4);
    await expect(reciente.locator('time')).toHaveText(fechaLlegada);

    const anterior = s.getByRole('listitem').nth(1);
    await expect(anterior.getByText('Recogido', { exact: true })).toBeVisible();
    await expect(anterior).not.toContainText('recogida');
    await expect(anterior).not.toContainText('Mensajero Secreto');
    const cajaEtiqueta = await anterior.getByText('Recogido', { exact: true }).boundingBox();
    const cajaFechaAnt = await anterior.locator('time').boundingBox();
    expect(cajaFechaAnt!.y).toBeGreaterThan(cajaEtiqueta!.y + 4);

    const acta = s.getByRole('listitem').nth(2);
    await expect(acta.getByText('En acta', { exact: true })).toBeVisible();
    await expect(acta).not.toContainText('en_acta');

    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) {
      const u = new URL(url);
      expect(u.pathname).toBe('/api/flito/logistica/tramites/tr-2/linea-tiempo');
      expect(u.search).toBe('');
      expect(url).not.toContain('XYZ789');
      expect(url.toLowerCase()).not.toContain('placa');
    }

    await page.getByRole('dialog').screenshot({ path: `${CAPTURAS}/desktop-claro.png` });
    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole('dialog').screenshot({ path: `${CAPTURAS}/mobile-claro.png` });

    await page.evaluate(() => { localStorage.setItem('aura-theme', 'dark'); });
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.reload();
    await abrirDetalle(page);
    await expect(seccion(page).getByText('Llegada a FLIT')).toBeVisible();
    await page.getByRole('dialog').screenshot({ path: `${CAPTURAS}/desktop-oscuro.png` });
  });

  test('con el GET pendiente se ve el esqueleto de carga y, al responder, la llegada', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    let soltar: () => void = () => {};
    const retenido = new Promise<void>((resolve) => {
      soltar = resolve;
    });
    await page.route(RUTA_LINEA, async (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      await retenido;
      await route.fulfill(json(LINEA_LLENA));
    });
    await abrirDetalle(page);

    const s = seccion(page);
    const cargando = s.getByRole('status', { name: 'Cargando la línea de tiempo.' });
    await expect(cargando).toBeVisible();
    await expect(s.getByRole('heading', { name: 'Línea de tiempo' })).toBeVisible();
    await expect(s.getByText('Llegada a FLIT')).toHaveCount(0);

    soltar();
    await expect(s.getByText('Llegada a FLIT')).toBeVisible();
    await expect(cargando).toHaveCount(0);
  });

  test('vacío con documentoId null: aún no hay recorrido, y desaparece el texto viejo de la bitácora', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    await page.route(RUTA_LINEA, (route) => route.fulfill(json({
      documentoId: null, tramiteId: 'tr-2', hitos: [],
    })));
    await abrirDetalle(page);

    await expect(seccion(page).getByText(
      'Aún no hay recorrido de esta licencia. Lo verá usted aquí cuando el mensajero la recoja en el organismo.',
    )).toBeVisible();
    await expect(page.getByRole('dialog').getByText(/aún no se ha recogido/i)).toHaveCount(0);
    await expect(seccion(page).getByRole('listitem')).toHaveCount(0);
  });

  test('vacío con documento: no hay hitos registrados', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    await page.route(RUTA_LINEA, (route) => route.fulfill(json({
      documentoId: 'doc-2', tramiteId: 'tr-2', hitos: [],
    })));
    await abrirDetalle(page);

    await expect(seccion(page).getByText(
      'Esta licencia no tiene hitos registrados. Lo verá usted aquí cuando se registre un movimiento.',
    )).toBeVisible();
  });

  test('el GET falla: el aviso no trae el error crudo y Reintentar vuelve a pedirlo', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    let gets = 0;
    let fase: 'error' | 'ok' = 'error';
    await page.route(RUTA_LINEA, (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      gets += 1;
      if (fase === 'error') {
        return route.fulfill(json({ error: 'boom secreto XYZ789', placa: 'XYZ789' }, 500));
      }
      return route.fulfill(json(LINEA_LLENA));
    });
    await abrirDetalle(page);

    const s = seccion(page);
    await expect(s.getByRole('alert')).toHaveText('No se pudo cargar el recorrido. Inténtelo de nuevo.');
    await expect(s).not.toContainText('boom secreto');
    await expect(page.getByRole('heading', { name: 'Viajes adicionales' })).toBeVisible();
    const antes = gets;
    expect(antes).toBeGreaterThan(0);
    fase = 'ok';
    await s.getByRole('button', { name: 'Reintentar' }).click();
    await expect.poll(() => gets).toBeGreaterThan(antes);
    await expect(s.getByText('Llegada a FLIT')).toBeVisible();
    await expect(s.getByRole('alert')).toHaveCount(0);
  });

  // HU #14353: `GET /:id` exige la misma función, así que sin ella tampoco se ofrece el Detalle.
  test('sin logistica.documento.ver no hay Detalle ni petición a linea-tiempo', async ({ page }) => {
    const sinVer = funcionesDe(OPERACIONES_USER).filter((f) => f !== FUNCION);
    await loginAs(page, OPERACIONES_USER, { funciones: sinVer });
    await mockConsola(page);
    let peticiones = 0;
    await page.route(RUTA_LINEA, (route) => {
      peticiones += 1;
      return route.fulfill(json(LINEA_LLENA));
    });
    await abrirTramites(page);
    await expect(page.getByRole('row', { name: /XYZ789/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Detalle/ })).toHaveCount(0);
    expect(peticiones).toBe(0);
  });

  test('un 403 no pinta la sección ni dice Sin permisos', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    await page.route(RUTA_LINEA, (route) => route.fulfill(json({ error: 'Sin permisos' }, 403)));
    await abrirDetalle(page);

    await expect(page.getByRole('heading', { name: 'Línea de tiempo' })).toHaveCount(0);
    await expect(page.getByText('Sin permisos')).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.getByRole('dialog')).toContainText('Trámite FLIT');
    await expect(page.getByRole('heading', { name: 'Viajes adicionales' })).toBeVisible();
  });
});

test.describe('FLITO — Logística · recogida del día y depuración del histórico (Épica #15021)', () => {
  test('la línea de tiempo rotula por tipo los hitos de la OT, de las exclusiones y del cierre de la depuración', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page, [TRAMITE_SIN_RECOGIDA]);
    await page.route(/\/api\/flito\/logistica\/tramites\/tr-demo-1\/linea-tiempo$/, (route) => route.fulfill(json({
      documentoId: 'doc-demo-1', tramiteId: 'tr-demo-1', hitos: HITOS_RECOGIDA.map(({ hito }) => hito),
    })));
    await abrirTramites(page);
    await page.getByRole('row', { name: new RegExp(TRAMITE_SIN_RECOGIDA.placa) }).getByRole('button', { name: 'Detalle' }).click();
    await expect(page.getByRole('dialog')).toContainText('Trámite FLIT');

    const s = seccion(page);
    const filas = s.getByRole('listitem');
    await expect(filas).toHaveCount(HITOS_RECOGIDA.length);
    for (const [i, { rotulo }] of HITOS_RECOGIDA.entries()) {
      await expect(filas.nth(i).getByText(rotulo, { exact: true })).toBeVisible();
    }
    // Sin el rótulo por tipo, el cierre caía al estado simple («Pendiente de recogida») y la OT al estado del documento.
    await expect(s).not.toContainText('Pendiente de recogida');
    await expect(s).not.toContainText('Generado');
    await expect(s).not.toContainText('cierre_historico');
  });

  // Épica #15055 (B2, ADR-0064): los dos hitos se leen de la excepción del trámite, no de un documento (`documentos: []`).
  test('agregado y quitado de la cuenta: título, fecha y persona, sin chip de documentos', async ({ page }) => {
    const hito = (clase: 'agregado_a_cuenta' | 'quitado_de_cuenta', fecha: string, actorNombre: string | null) => (
      { id: `h-${clase}-${fecha}`, tipo: null, fecha, actorNombre, destino: null, motivo: null, estadoNuevo: clase, clase, documentos: [], contexto: {} });
    const hitos = [
      hito('quitado_de_cuenta', '2026-12-12T15:00:00.000Z', NOMBRES_DEMO[3]),
      hito('agregado_a_cuenta', '2026-12-11T15:00:00.000Z', NOMBRES_DEMO[2]),
      // La persona ya no está: la frase desaparece, sin hueco.
      hito('agregado_a_cuenta', '2026-12-10T15:00:00.000Z', null),
    ];
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page, [TRAMITE_SIN_RECOGIDA]);
    await page.route(/\/api\/flito\/logistica\/tramites\/tr-demo-1\/linea-tiempo$/, (route) => route.fulfill(json({
      documentoId: 'doc-demo-1', tramiteId: 'tr-demo-1', hitos,
    })));
    await abrirTramites(page);
    await page.getByRole('row', { name: new RegExp(TRAMITE_SIN_RECOGIDA.placa) }).getByRole('button', { name: 'Detalle' }).click();

    const filas = seccion(page).getByRole('listitem');
    await expect(filas).toHaveCount(3);
    // El texto entero de cada fila: lo que sobre (un chip vacío, un «null», la clave cruda) lo rompe.
    const fechas = await Promise.all(hitos.map((h) => fechaEnPagina(page, h.fecha)));
    await expect(filas.nth(0)).toHaveText(`Quitado de la cuenta de logística${fechas[0]}Lo quitó ${NOMBRES_DEMO[3]}.`);
    await expect(filas.nth(1)).toHaveText(`Agregado a la cuenta de logística${fechas[1]}Lo agregó ${NOMBRES_DEMO[2]}.`);
    await expect(filas.nth(2)).toHaveText(`Agregado a la cuenta de logística${fechas[2]}`);
    await expect(filas.locator('span.rounded-full:not([aria-hidden] span)')).toHaveCount(0);
  });

  test('Trámites muestra el chip «Sin recogida» y el chip «Lo gestiona el cliente»', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page, [TRAMITE_SIN_RECOGIDA, TRAMITE_GESTION_CLIENTE]);
    await abrirTramites(page);

    await expect(page.getByRole('row', { name: new RegExp(TRAMITE_SIN_RECOGIDA.placa) })).toContainText('Sin recogida');
    await expect(page.getByRole('row', { name: new RegExp(TRAMITE_GESTION_CLIENTE.placa) })).toContainText('Lo gestiona el cliente');
  });
});
