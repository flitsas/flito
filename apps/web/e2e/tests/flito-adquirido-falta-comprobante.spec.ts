// Épica #14596 (ADR-0055) · cobertura de UI del BLOQUEANTE de QA (P4).
//
// (A) La marca «Adquirido · falta comprobante» aparece en la cola SOAT (columna Valor) y en la ficha
//     («Valor pagado») SOLO si el item trae `sinSoporte === true`. La ficha añade la fecha de confirmación
//     RUNT (`adquiridoEn`) cuando el API la manda. No se pinta en el canal Cliente.
// (B) En Trámites FLITO, «Solicitar SOAT» se ofrece desde Asignado, Entregado y Aprobado. Anulado y
//     Rechazado no admiten soportes. «Entregar» sigue siendo solo de Asignado.
//
// Los textos se escriben como literales a propósito: este spec vigila el copy que el usuario ve, no la
// constante que lo produce. Datos: solo `DATOS_DEMO` (placas ZZ…, cédulas 99…, correos @ejemplo.test).
import type { Page, Route } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { loginAs, CLIENTE_CON_CANAL, OPERACIONES_USER } from '../helpers/auth';
import { DATOS_DEMO, EMPRESAS_DEMO, NOMBRES_DEMO } from '../helpers/datos-demo';

const MARCA_SIN_SOPORTE = 'Adquirido · falta comprobante';
const DETALLE_SIN_SOPORTE = /Confirmado en el RUNT el .+; falta cargar el comprobante/;

/**
 * Fila «Valor pagado» de la FICHA (su `dt` y el `dd` de al lado). La tabla de fondo sigue montada y
 * también lleva la marca, y «Valor pagado» aparece además en un texto del panel de exportación: acotar
 * aquí evita falsos positivos y strict-mode violations.
 */
function filaValorPagado(page: Page) {
  return page.locator('dt', { hasText: /^Valor pagado$/ }).locator('xpath=..');
}

const json = (route: Route, body: unknown) =>
  route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

// ── (A) Cola SOAT ────────────────────────────────────────────────────────────────────────────────

/** Una fila de la cola SOAT. `extra` añade `sinSoporte` / `adquiridoEn` (los que el API manda). */
function filaSoat(id: string, placa: string, extra: Record<string, unknown>) {
  return {
    id, vin: `9ZZDEMO000000010${id}`, placa, marca: 'Mazda', linea: 'CX-30',
    cilindraje: '1598', carroceria: 'SUV', tipoServicio: 'Particular',
    estado: 'pagado', esMultiplePropietario: false, companiaNombre: EMPRESAS_DEMO[0],
    organismoNombre: 'STT Manizales', proveedorSoatId: 'p1', proveedorSoatNombre: 'Seguros Alfa',
    gestionOperaciones: false, compradores: [{ nombreCompleto: NOMBRES_DEMO[0], numeroDocumento: DATOS_DEMO.cedulas[0], tipoDocumento: 'CC', orden: 1, porcentajeParticipacion: null }],
    tramitesFlit: [], tipoTramite: 'Traspaso',
    fechaAprobacion: '2026-09-01T12:00:00Z', fechaCreacion: '2026-09-01T10:00:00Z',
    enviadoPorNombre: NOMBRES_DEMO[2], enviadoEn: '2026-09-02T12:00:00Z',
    pagadoEn: '2026-09-03T12:00:00Z', valorPagado: 740800, estancado: false, motivoRechazo: null,
    creadoEn: '2026-09-01T12:00:00Z', vigencia: null, ...extra,
  };
}

async function montarCola(page: Page, filas: ReturnType<typeof filaSoat>[]) {
  await page.route(/\/api\/flito\/parametrizacion\/proveedores\/selector\?servicio=soat/, (route) =>
    json(route, [{ id: 'p1', nombre: 'Seguros Alfa', activo: true }]));
  await page.route(/\/api\/flito\/soat\/facetas/, (route) =>
    json(route, { companias: [{ id: 2, nombre: EMPRESAS_DEMO[0] }], organismos: [], concesiones: [], proveedores: [{ id: 'p1', nombre: 'Seguros Alfa' }] }));
  await page.route(/\/api\/flito\/soat\?/, (route) =>
    json(route, { items: filas, total: filas.length, page: 1, pageSize: 50 }));
  await page.goto('/flito/soat');
  await expect(page.getByRole('region', { name: 'Pólizas SOAT' })).toBeVisible();
}

test.describe('Épica #14596 · (A) marca «adquirido sin soporte» en la cola SOAT', () => {
  test('con sinSoporte true, la fila muestra la marca en la tabla', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await montarCola(page, [
      filaSoat('a1', DATOS_DEMO.placas[0], { sinSoporte: true, adquiridoEn: '2026-09-03T12:00:00Z' }),
    ]);
    const tabla = page.getByRole('region', { name: 'Pólizas SOAT' });
    await expect(tabla.getByRole('row').filter({ hasText: DATOS_DEMO.placas[0] }).getByText(MARCA_SIN_SOPORTE)).toBeVisible();
  });

  test('control negativo: sinSoporte false o ausente no pinta la marca (ni en la tabla ni en la ficha)', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await montarCola(page, [
      filaSoat('a2', DATOS_DEMO.placas[1], { sinSoporte: false }),
      filaSoat('a3', DATOS_DEMO.placas[2], {}),
    ]);
    const tabla = page.getByRole('region', { name: 'Pólizas SOAT' });
    await expect(tabla.getByRole('row').filter({ hasText: DATOS_DEMO.placas[1] })).toBeVisible();
    await expect(tabla.getByText(MARCA_SIN_SOPORTE)).toHaveCount(0);

    await tabla.getByRole('row').filter({ hasText: DATOS_DEMO.placas[1] }).getByRole('button', { name: 'Ver', exact: true }).click();
    await expect(filaValorPagado(page)).toBeVisible();
    await expect(filaValorPagado(page).getByText(MARCA_SIN_SOPORTE)).toHaveCount(0);
    await expect(page.getByText(MARCA_SIN_SOPORTE)).toHaveCount(0);
    await expect(page.getByText(DETALLE_SIN_SOPORTE)).toHaveCount(0);
  });

  test('la ficha con sinSoporte true muestra la marca bajo «Valor pagado» y el detalle de la fecha RUNT', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await montarCola(page, [
      filaSoat('a4', DATOS_DEMO.placas[3], { sinSoporte: true, adquiridoEn: '2026-09-03T12:00:00Z' }),
    ]);
    await page.getByRole('row').filter({ hasText: DATOS_DEMO.placas[3] }).getByRole('button', { name: 'Ver', exact: true }).click();
    await expect(filaValorPagado(page)).toBeVisible();
    await expect(filaValorPagado(page).getByText(MARCA_SIN_SOPORTE)).toBeVisible();
    await expect(filaValorPagado(page).getByText(DETALLE_SIN_SOPORTE)).toBeVisible();
  });

  test('la ficha con sinSoporte true y sin adquiridoEn muestra la marca pero no inventa fecha', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await montarCola(page, [
      filaSoat('a5', DATOS_DEMO.placas[0], { sinSoporte: true, adquiridoEn: null }),
    ]);
    await page.getByRole('row').filter({ hasText: DATOS_DEMO.placas[0] }).getByRole('button', { name: 'Ver', exact: true }).click();
    await expect(filaValorPagado(page).getByText(MARCA_SIN_SOPORTE)).toBeVisible();
    await expect(page.getByText(DETALLE_SIN_SOPORTE)).toHaveCount(0);
  });

  test('canal Cliente: la cola no pinta la marca (la columna Valor no se muestra), aunque la fila esté adquirida sin soporte', async ({ page }) => {
    await loginAs(page, CLIENTE_CON_CANAL);
    await montarCola(page, [
      filaSoat('a6', DATOS_DEMO.placas[0], { sinSoporte: true, adquiridoEn: '2026-09-03T12:00:00Z' }),
    ]);
    const tabla = page.getByRole('region', { name: 'Pólizas SOAT' });
    await expect(tabla.getByRole('row').filter({ hasText: DATOS_DEMO.placas[0] })).toBeVisible();
    await expect(tabla.getByText(MARCA_SIN_SOPORTE)).toHaveCount(0);
  });
});

// ── (B) Trámites: solicitar soportes por estado ──────────────────────────────────────────────────

/** Trámite de la vista de despacho. Las placas salen de DATOS_DEMO (regla de datos ficticios). */
function tramite(i: number, placa: string, estado: string, asignado: boolean) {
  return {
    fechaCreacion: '2026-10-01T15:00:00.000Z',
    tramiteId: `aaaaaaaa-0000-0000-0000-00000000000${i}`, idFlit: `FLIT-DEMO-${i}`, estado, asignado,
    tipoTramite: 'Traspaso', ciudad: 'Manizales', empresaExiste: true, empresaNit: DATOS_DEMO.nits[0], secretariaEmparejada: true,
    transitoNombre: 'STT Manizales', facturaVentaFlitId: null,
    companiaNombre: EMPRESAS_DEMO[0], organismoNombre: 'STT Manizales',
    vehiculo: { vin: DATOS_DEMO.vins[i - 1], placa, marca: 'Chevrolet', linea: 'Onix', tipoVehiculo: null, tipoServicio: 'Particular' },
    compradorPrincipal: { nombreCompleto: NOMBRES_DEMO[0], numeroDocumento: DATOS_DEMO.cedulas[0], tipoDocumento: 'CC', correo: 'ana.demo@ejemplo.test' },
    compradores: [{ nombreCompleto: NOMBRES_DEMO[0], numeroDocumento: DATOS_DEMO.cedulas[0] }],
    soat: { id: `s${i}`, estado: 'pendiente', proveedorSoatNombre: null, valorPagado: null },
    soatAutogestionado: false,
    impuesto: { id: `i${i}`, estado: 'pendiente', tieneFacturaVenta: false, valorPagado: null },
    excepcionesAutogestion: [], vigenciaTramite: 'vigente', listoParaEntregar: false,
  };
}

/** Ficha del trámite (`GET …/detalle`) con la forma que espera el modal; sale de la misma fila de la lista. */
function detalleDeTramite(f: ReturnType<typeof tramite>) {
  return {
    id: f.tramiteId, idFlit: f.idFlit, vigenciaTramite: 'vigente',
    resumen: {
      estado: f.estado, asignado: f.asignado, tipoTramite: 'Traspaso', fuente: 'flit', creado: '2026-10-01T15:00:00.000Z',
      aprobado: null, ciudad: 'Manizales', pendientes: ['soat'], listoParaEntregar: false, semaforo: 'amarillo',
      logisticaEstado: null, sincronizadoEn: '2026-10-21T13:00:00.000Z',
    },
    vehiculo: { placa: f.vehiculo.placa, vin: f.vehiculo.vin, marca: 'Chevrolet', linea: 'Onix', clase: 'Automóvil' },
    propietarios: [{
      nombreCompleto: NOMBRES_DEMO[0], tipoDocumento: 'CC', numeroDocumento: DATOS_DEMO.cedulas[0],
      correo: DATOS_DEMO.correos[3], celular: DATOS_DEMO.telefonos[0], direccion: 'Calle 10 # 20-30', orden: 1, porcentajeParticipacion: null,
    }],
    gestora: { nombre: EMPRESAS_DEMO[0], nit: DATOS_DEMO.nits[0], existe: true, nombrePersona: NOMBRES_DEMO[2], correoPersona: DATOS_DEMO.correos[0] },
    costos: { conceptos: [], tieneFacturaVenta: false, total: 0 },
  };
}

async function montarTramites(page: Page, filas: ReturnType<typeof tramite>[]) {
  await page.route(/\/api\/flito\/parametrizacion\/proveedores\/selector\?servicio=soat/, (route) =>
    json(route, [{ id: 'p1', nombre: 'Seguros Alfa', activo: true }]));
  await page.route(/\/api\/flito\/tramites\/[^/]+\/detalle/, (route) => {
    const id = route.request().url().match(/\/tramites\/([^/]+)\/detalle/)?.[1];
    const fila = filas.find((f) => f.tramiteId === id);
    return fila ? json(route, detalleDeTramite(fila)) : route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
  });
  await page.route(/\/api\/flito\/tramites\/facetas/, (route) =>
    json(route, { estados: [...new Set(filas.map((f) => f.estado))], tramites: ['Traspaso'], ciudades: ['Manizales'], transitos: ['STT Manizales'], concesiones: [] }));
  await page.route(/\/api\/flito\/tramites\?/, (route) =>
    json(route, { items: filas, total: filas.length, page: 1, pageSize: 50 }));
  await page.goto('/flito/tramites');
  await expect(page.getByRole('heading', { name: 'Gestión Trámites', exact: true })).toBeVisible();
}

test.describe('Épica #14596 · (B) soportes de Trámites según el estado', () => {
  test('Asignado, Entregado y Aprobado ofrecen Solicitar SOAT en su fila', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await montarTramites(page, [
      tramite(1, DATOS_DEMO.placas[0], 'Asignado', true),
      tramite(2, DATOS_DEMO.placas[1], 'Entregado', false),
      tramite(3, DATOS_DEMO.placas[2], 'Aprobado', false),
    ]);
    for (const placa of [DATOS_DEMO.placas[0], DATOS_DEMO.placas[1], DATOS_DEMO.placas[2]]) {
      await expect(page.getByRole('button', { name: `Solicitar SOAT de ${placa}` })).toBeVisible();
    }
  });

  test('Anulado no ofrece soportes aunque el SOAT esté pendiente', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await montarTramites(page, [tramite(4, DATOS_DEMO.placas[3], 'Anulado', false)]);
    await expect(page.getByRole('row').filter({ hasText: DATOS_DEMO.placas[3] })).toBeVisible();
    await expect(page.getByRole('button', { name: `Solicitar SOAT de ${DATOS_DEMO.placas[3]}` })).toHaveCount(0);
  });

  test('Rechazado no ofrece soportes aunque el SOAT esté pendiente', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await montarTramites(page, [tramite(4, DATOS_DEMO.placas[3], 'Rechazado', false)]);
    await expect(page.getByRole('row').filter({ hasText: DATOS_DEMO.placas[3] })).toBeVisible();
    await expect(page.getByRole('button', { name: `Solicitar SOAT de ${DATOS_DEMO.placas[3]}` })).toHaveCount(0);
  });

  // Épica #14782: «Entregar» se retiró de la ficha también en Asignado (FLITO arma el lote, FLIT 2 entrega).
  test('la ficha ya no ofrece «Entregar»; Entregado sigue ofreciendo Solicitar SOAT', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await montarTramites(page, [
      tramite(1, DATOS_DEMO.placas[0], 'Asignado', true),
      tramite(2, DATOS_DEMO.placas[1], 'Entregado', false),
    ]);
    await page.getByRole('button', { name: 'Ver el detalle del trámite FLIT-DEMO-1' }).click();
    await expect(page.getByRole('button', { name: 'Solicitar SOAT', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Entregar', exact: true })).toHaveCount(0);
    await page.keyboard.press('Escape');
    // Entregado: la ficha ofrece Solicitar SOAT, pero no Entregar.
    await page.getByRole('button', { name: 'Ver el detalle del trámite FLIT-DEMO-2' }).click();
    await expect(page.getByRole('button', { name: 'Solicitar SOAT', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Entregar', exact: true })).toHaveCount(0);
  });
});
