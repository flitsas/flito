import { test, expect, type Page } from '../helpers/fixtures';
import { loginAs, OPERACIONES_USER, funcionesDe } from '../helpers/auth';

// Épica #14713, bloque 2 — la factura de venta de Gestión de trámites va por el TRÁMITE
// (`GET /api/flito/tramites/:id/factura-venta`), con o sin impuesto. Desaparece «Factura en FLIT».
// Todo `/api` mockeado; datos ficticios (placas ZZ…).

const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

const base = {
  asignado: true, tipoTramite: 'Traspaso', ciudad: 'Pereira', fechaCreacion: null, fechaAprobacion: null, derechoTramiteValor: null,
  empresaExiste: true, empresaNit: '900111', secretariaEmparejada: true, transitoNombre: 'STT Pereira',
  companiaNombre: 'Concesionario Norte', organismoNombre: 'STT Pereira', fuente: 'flit', compradorPrincipal: null, compradores: [],
  soatAutogestionado: false, impuestosAutogestionado: false, excepcionesAutogestion: [], listoParaEntregar: false,
  nombreGestor: null, correoGestor: null, logistica: null, vigenciaTramite: 'vigente', estado: 'Asignado',
  soatResuelto: false, impuestosResueltos: false, valorSoat: null, valorImpuesto: null, sincronizadoEn: '2026-12-01T12:00:00Z',
};
const soat = (id: string) => ({
  id, estado: 'pendiente', proveedorSoatNombre: null, valorPagado: null, enviadoEn: null, pagadoEn: null, estancado: false, motivoRechazo: null,
});
const impuesto = (id: string) => ({
  id, estado: 'pendiente', tieneFacturaVenta: true, coincidenciaFacturaVenta: null, valorLiquidado: null, valorPagado: null,
  marcadoPorDiferencia: false, enviadoEn: null, pagadoEn: null, estancado: false, motivoRechazo: null,
  condicion: 'habilitado', motivoCondicion: null, cilindraje: '200',
});
const tramiteId = (n: number) => `ffffffff-0000-0000-0000-00000000000${n}`;
const tramite = (n: number, placa: string, facturaVentaFlitId: string | null, imp: ReturnType<typeof impuesto> | null) => ({
  ...base, tramiteId: tramiteId(n), idFlit: `2026-00080${n}`, facturaVentaFlitId,
  vehiculo: { vin: `VIN00000000000080${n}`, placa, marca: 'Yamaha', linea: 'XTZ', tipoVehiculo: 'Motocicleta', tipoServicio: 'Particular' },
  soat: soat(`s${n}`), impuesto: imp,
});

const TRAMITES = [
  // Con factura y SIN impuesto (antes decía «Factura en FLIT» en tenue, sin enlace).
  tramite(1, 'ZZA11B', 'fv-1', null),
  // Sin factura en FLIT: ni enlace ni texto.
  tramite(2, 'ZZC22D', null, impuesto('i2')),
  // Con factura y con impuesto: también va por el trámite.
  tramite(3, 'ZZE33F', 'fv-3', impuesto('i3')),
];

const PDF = '%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n';

// Quien descarga la factura necesita `tramites.soportes.descargar` (Épica #14713, bloque 6), que el admin del fixture no trae.
const CON_DESCARGA = { ...OPERACIONES_USER, funciones: [...funcionesDe(OPERACIONES_USER), 'tramites.soportes.descargar'] };

async function montarBandeja(page: Page, usuario: Parameters<typeof loginAs>[1] = OPERACIONES_USER) {
  await page.route(/\/api\/flito\/tramites\/facetas/, (r) => r.fulfill(json({ estados: ['Asignado'], tramites: ['Traspaso'], ciudades: ['Pereira'], transitos: ['STT Pereira'] })));
  await page.route(/\/api\/flito\/tramites\?/, (r) => r.fulfill(json({ items: TRAMITES, total: TRAMITES.length, page: 1, pageSize: 50, marca: 'm1' })));
  await loginAs(page, usuario);
  await page.goto('/flito/tramites');
  await expect(page.getByText('2026-000801')).toBeVisible();
}

const fila = (page: Page, idFlit: string) => page.getByRole('row').filter({ hasText: idFlit });

test.describe('Épica #14713 bloque 2 — factura de venta por el trámite en Gestión de trámites', () => {
  test('con factura y sin impuesto: el enlace abre el visor pidiendo la ruta del trámite', async ({ page }) => {
    const pedidas: string[] = [];
    await page.route(/\/api\/flito\/(tramites|impuestos)\/[^/]+\/factura-venta$/, (r) => {
      pedidas.push(new URL(r.request().url()).pathname);
      return r.fulfill({
        status: 200, contentType: 'application/pdf', body: PDF,
        headers: { 'Content-Disposition': 'inline; filename="ZZA11B-STTPEREIRA.pdf"', 'Access-Control-Expose-Headers': 'Content-Disposition' },
      });
    });
    await montarBandeja(page, CON_DESCARGA);

    const f1 = fila(page, '2026-000801');
    await expect(f1.getByText('Factura en FLIT')).toHaveCount(0);
    await f1.getByRole('button', { name: 'Ver la factura de venta del trámite 2026-000801' }).click();

    const visor = page.getByRole('dialog', { name: 'Factura de venta' });
    await expect(visor).toBeVisible();
    await expect(visor.getByRole('link', { name: 'Descargar' })).toHaveAttribute('download', 'ZZA11B-STTPEREIRA.pdf');
    // (En dev, StrictMode monta el efecto dos veces: se comparan las rutas pedidas, no cuántas veces.)
    expect([...new Set(pedidas)]).toEqual([`/api/flito/tramites/${tramiteId(1)}/factura-venta`]);

    // Con impuesto también va por el trámite (no por el impuesto).
    await visor.getByRole('button', { name: 'Cerrar' }).first().click();
    await fila(page, '2026-000803').getByRole('button', { name: 'Ver la factura de venta del trámite 2026-000803' }).click();
    await expect(page.getByRole('dialog', { name: 'Factura de venta' })).toBeVisible();
    expect([...new Set(pedidas)]).toEqual([`/api/flito/tramites/${tramiteId(1)}/factura-venta`, `/api/flito/tramites/${tramiteId(3)}/factura-venta`]);
  });

  test('sin facturaVentaFlitId no hay enlace ni «Factura en FLIT»', async ({ page }) => {
    await montarBandeja(page);
    const f2 = fila(page, '2026-000802');
    await expect(f2.getByRole('button', { name: 'Ver soportes' })).toBeVisible();
    await expect(f2.getByRole('button', { name: /factura de venta/i })).toHaveCount(0);
    await expect(f2.getByText('Factura en FLIT')).toHaveCount(0);
    await expect(page.getByText('Factura en FLIT')).toHaveCount(0);
  });

  // Épica #14713, bloque 6: el visor abre al instante y gestiona su carga y sus errores DENTRO (ya no hay toast).
  test('404 «ya no disponible»: el visor dice qué pasó, sin el mensaje crudo ni «Reintentar» (y sin toast)', async ({ page }) => {
    await page.route(/\/api\/flito\/tramites\/[^/]+\/factura-venta$/, (r) => r.fulfill(json({ error: 'La factura ya no está disponible en FLIT' }, 404)));
    await montarBandeja(page);
    await fila(page, '2026-000801').getByRole('button', { name: 'Ver la factura de venta del trámite 2026-000801' }).click();
    const visor = page.getByRole('dialog', { name: 'Factura de venta · 2026-000801' });
    await expect(visor.getByText('FLIT ya no tiene disponible esta factura. Pídele a FLIT que la vuelva a cargar y ábrela de nuevo.')).toBeVisible();
    await expect(page.getByText('La factura ya no está disponible en FLIT')).toHaveCount(0);
    await expect(visor.getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
    await expect(visor.getByRole('link', { name: /Descargar/ })).toHaveCount(0);
    // El copy viejo del toast ya no sale.
    await expect(page.getByText('FLIT ya no tiene disponible la factura de venta de este trámite.')).toHaveCount(0);
  });

  test('4 estados del visor: cargando → error 502 con Reintentar → lleno; 404 sin referencia = vacío', async ({ page }) => {
    let status = 502;
    let soltar: () => void = () => {};
    let suelto = false;
    const espera = new Promise<void>((res) => { soltar = () => { suelto = true; res(); }; });
    let pedidas = 0;
    await page.route(/\/api\/flito\/tramites\/[^/]+\/factura-venta$/, async (r) => {
      pedidas += 1;
      if (!suelto) await espera;
      if (status === 200) {
        return r.fulfill({ status: 200, contentType: 'application/pdf', body: PDF,
          headers: { 'Content-Disposition': 'inline; filename="ZZE33F-STTPEREIRA.pdf"', 'Access-Control-Expose-Headers': 'Content-Disposition' } });
      }
      return r.fulfill(json({ error: status === 404 ? 'El trámite no tiene factura de venta' : 'No se pudo descargar la factura de venta desde FLIT' }, status));
    });
    await montarBandeja(page, CON_DESCARGA);
    const enlace = fila(page, '2026-000803').getByRole('button', { name: 'Ver la factura de venta del trámite 2026-000803' });

    // Cargando: el visor abre AL INSTANTE, antes de tener el archivo.
    await enlace.click();
    const visor = page.getByRole('dialog', { name: 'Factura de venta · 2026-000803' });
    await expect(visor.getByRole('status')).toHaveText('Trayendo la factura desde FLIT…');
    await expect(visor.getByRole('link', { name: /Descargar/ })).toHaveCount(0);
    soltar();

    // Error transitorio: copy fijo + Reintentar; nunca el texto del API.
    const fallo = visor.getByRole('alert');
    await expect(fallo).toHaveText(/No pudimos traer la factura desde FLIT\. Puede ser algo pasajero: vuelve a intentarlo\./);
    await expect(page.getByText('No se pudo descargar la factura de venta desde FLIT')).toHaveCount(0);

    // Lleno tras reintentar: iframe con su título y Descargar con el nombre del servidor.
    status = 200;
    await fallo.getByRole('button', { name: 'Reintentar' }).click();
    await expect(visor.locator('iframe[title="Factura de venta del trámite 2026-000803"]')).toBeVisible();
    await expect(visor.getByRole('link', { name: 'Descargar la factura de venta del trámite 2026-000803' })).toHaveAttribute('download', 'ZZE33F-STTPEREIRA.pdf');
    await expect(visor.getByText('ZZE33F · Se descarga como ZZE33F-STTPEREIRA.pdf')).toBeVisible();
    const tras = pedidas;

    // Sin caché: cerrar y volver a abrir pide el archivo otra vez. 404 sin referencia = vacío, sin Reintentar.
    await visor.getByRole('button', { name: 'Cerrar' }).last().click();
    await expect(visor).toHaveCount(0);
    status = 404;
    await enlace.click();
    const visor2 = page.getByRole('dialog', { name: 'Factura de venta · 2026-000803' });
    await expect(visor2.getByText(/Este trámite no tiene factura de venta en FLIT\./)).toBeVisible();
    await expect(visor2.getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
    expect(pedidas).toBeGreaterThan(tras);
  });

  test('sin `tramites.soportes.descargar` el visor es de consulta: sin «Descargar»', async ({ page }) => {
    await page.route(/\/api\/flito\/tramites\/[^/]+\/factura-venta$/, (r) => r.fulfill({ status: 200, contentType: 'application/pdf', body: PDF }));
    await page.route(/\/api\/flito\/tramites\/facetas/, (r) => r.fulfill(json({ estados: ['Asignado'], tramites: ['Traspaso'], ciudades: ['Pereira'], transitos: ['STT Pereira'] })));
    await page.route(/\/api\/flito\/tramites\?/, (r) => r.fulfill(json({ items: TRAMITES, total: TRAMITES.length, page: 1, pageSize: 50, marca: 'm1' })));
    await loginAs(page, { ...OPERACIONES_USER, funciones: funcionesDe(OPERACIONES_USER).filter((f) => f !== 'tramites.soportes.descargar') });
    await page.goto('/flito/tramites');
    await fila(page, '2026-000801').getByRole('button', { name: 'Ver la factura de venta del trámite 2026-000801' }).click();
    const visor = page.getByRole('dialog', { name: 'Factura de venta · 2026-000801' });
    await expect(visor.locator('iframe')).toBeVisible();
    await expect(visor.getByRole('link', { name: /Descargar/ })).toHaveCount(0);
    await expect(visor.getByRole('button', { name: 'Cerrar' }).last()).toBeVisible();
  });
});
