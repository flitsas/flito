import { test, expect, type Page } from '../helpers/fixtures';
import { loginAs, OPERACIONES_USER } from '../helpers/auth';

// Épica #14713 — el organismo autogestiona el impuesto (`impuestosAutogestionadoOrganismo`, docs/diseno/
// epica-14713-arranque-por-modalidad.md, «Pantalla»). En Gestión de trámites:
//   · sin registro de impuesto → chip «Impuestos autogestionado» (no «Sin registro»); con registro, su estado (D-2);
//   · `impuestoSolicitable`: sin impuesto pendiente habilitado desaparecen «Solicitar Impuestos» y «Solicitar
//     ambos» del detalle (y «Solicitar» de la celda); «Solicitar SOAT» sigue;
//   · el lateral «Estado de la gestión» dice «Autogestionado» en Impuestos. API mockeada.

const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

const base = {
  asignado: true, tipoTramite: 'Traspaso', ciudad: 'Pereira', fechaCreacion: null, fechaAprobacion: null, derechoTramiteValor: null,
  empresaExiste: true, empresaNit: '900111', secretariaEmparejada: true, transitoNombre: 'STT Pereira', facturaVentaFlitId: null,
  companiaNombre: 'Concesionario Norte', organismoNombre: 'STT Pereira', fuente: 'flit', compradorPrincipal: null, compradores: [],
  soatAutogestionado: false, impuestosAutogestionado: false, excepcionesAutogestion: [], listoParaEntregar: false,
  nombreGestor: null, correoGestor: null, logistica: null, vigenciaTramite: 'vigente', estado: 'Asignado',
  soatResuelto: false, impuestosResueltos: false, valorSoat: null, valorImpuesto: null, sincronizadoEn: '2026-12-01T12:00:00Z',
};
const soat = (id: string) => ({
  id, estado: 'pendiente', proveedorSoatNombre: null, valorPagado: null, enviadoEn: null, pagadoEn: null, estancado: false, motivoRechazo: null,
});
const impuesto = (id: string, estado: string) => ({
  id, estado, tieneFacturaVenta: true, coincidenciaFacturaVenta: null, valorLiquidado: null, valorPagado: null,
  marcadoPorDiferencia: false, enviadoEn: null, pagadoEn: null, estancado: false, motivoRechazo: null,
  condicion: 'habilitado', motivoCondicion: null, cilindraje: '1600',
});
const tramite = (n: number, placa: string, imp: ReturnType<typeof impuesto> | null, organismoAutogestiona: boolean) => ({
  ...base, tramiteId: `abababab-0000-0000-0000-00000000000${n}`, idFlit: `2026-00070${n}`,
  vehiculo: { vin: `VIN00000000000070${n}`, placa, marca: 'Mazda', linea: '3', tipoVehiculo: 'Automóvil', tipoServicio: 'Particular' },
  soat: soat(`s${n}`), impuesto: imp, impuestosAutogestionadoOrganismo: organismoAutogestiona,
});

const TRAMITES = [
  tramite(1, 'ORG001', null, true), // organismo autogestionado, sin registro → chip
  tramite(2, 'ORG002', impuesto('i2', 'solicitado'), true), // organismo autogestionado con registro → su estado (D-2)
  tramite(3, 'SIN003', null, false), // sin registro y sin autogestión → «Sin registro»
  tramite(4, 'PEN004', impuesto('i4', 'pendiente'), false), // pendiente habilitado → se solicita
];

async function montar(page: Page) {
  await page.route(/\/api\/flito\/tramites\/facetas/, (r) => r.fulfill(json({ estados: ['Asignado'], tramites: ['Traspaso'], ciudades: ['Pereira'], transitos: ['STT Pereira'] })));
  await page.route(/\/api\/flito\/tramites\?/, (r) => r.fulfill(json({ items: TRAMITES, total: TRAMITES.length, page: 1, pageSize: 50, marca: 'm1' })));
  await page.route(/\/api\/flito\/tramites\/[^/]+\/historial/, (r) => r.fulfill(json([])));
  // El lateral «Estado de la gestión» y las acciones salen de la fila; el detalle no hace falta.
  await page.route(/\/api\/flito\/tramites\/[^/]+\/detalle$/, (r) => r.fulfill(json({ error: 'boom' }, 500)));
  await loginAs(page, OPERACIONES_USER);
  await page.goto('/flito/tramites');
  await expect(page.getByText('2026-000701')).toBeVisible();
}

const fila = (page: Page, idFlit: string) => page.getByRole('row').filter({ hasText: idFlit });
const abrir = async (page: Page, idFlit: string) => {
  await page.getByRole('button', { name: `Ver el detalle del trámite ${idFlit}` }).click();
  const m = page.getByRole('dialog');
  await expect(m).toBeVisible();
  return m;
};

test.describe('Épica #14713 — impuesto autogestionado por el organismo en Gestión de trámites', () => {
  test('la celda: chip sin registro, estado con registro (D-2), «Sin registro» sin autogestión y «Solicitar» solo si se puede', async ({ page }) => {
    await montar(page);
    const org = fila(page, '2026-000701');
    await expect(org.getByText('Impuestos autogestionado', { exact: true })).toBeVisible();
    await expect(org.getByText('Sin registro')).toHaveCount(0);
    await expect(org.getByRole('button', { name: 'Solicitar impuesto de ORG001' })).toHaveCount(0);

    const conRegistro = fila(page, '2026-000702');
    await expect(conRegistro.getByText('Impuestos autogestionado')).toHaveCount(0);
    await expect(conRegistro.getByText('Solicitado', { exact: true }).first()).toBeVisible();

    await expect(fila(page, '2026-000703').getByText('Sin registro', { exact: true })).toBeVisible();
    await expect(fila(page, '2026-000703').getByText('Impuestos autogestionado')).toHaveCount(0);

    await expect(fila(page, '2026-000704').getByRole('button', { name: 'Solicitar impuesto de PEN004' })).toBeVisible();
  });

  test('el detalle sin impuesto solicitable oculta «Solicitar Impuestos» y «Solicitar ambos»; «Solicitar SOAT» sigue', async ({ page }) => {
    await montar(page);
    const m = await abrir(page, '2026-000701');
    const lateral = m.getByRole('region', { name: 'Estado de la gestión' });
    await expect(lateral.getByText('Autogestionado', { exact: true })).toBeVisible();
    await expect(lateral.getByText('Sin solicitar')).toHaveCount(0);
    await expect(m.getByRole('button', { name: 'Solicitar SOAT', exact: true })).toBeVisible();
    await expect(m.getByRole('button', { name: 'Solicitar Impuestos', exact: true })).toHaveCount(0);
    await expect(m.getByRole('button', { name: 'Solicitar ambos', exact: true })).toHaveCount(0);

    // Con registro (solicitado): el lateral muestra su estado y tampoco hay qué solicitar.
    await m.getByRole('button', { name: 'Siguiente ›' }).click();
    await expect(m.getByRole('heading', { name: '2026-000702', level: 2 })).toBeVisible();
    await expect(lateral.getByText('Autogestionado', { exact: true })).toHaveCount(0);
    await expect(m.getByRole('button', { name: 'Solicitar Impuestos', exact: true })).toHaveCount(0);

    // Sin registro y sin autogestión: «Sin solicitar», y sin impuesto que pedir.
    await m.getByRole('button', { name: 'Siguiente ›' }).click();
    await expect(m.getByRole('heading', { name: '2026-000703', level: 2 })).toBeVisible();
    await expect(lateral.getByText('Sin solicitar', { exact: true }).last()).toBeVisible();
    await expect(m.getByRole('button', { name: 'Solicitar ambos', exact: true })).toHaveCount(0);
    await expect(m.getByRole('button', { name: 'Solicitar SOAT', exact: true })).toBeVisible();

    // Pendiente habilitado: vuelven los tres botones.
    await m.getByRole('button', { name: 'Siguiente ›' }).click();
    await expect(m.getByRole('heading', { name: '2026-000704', level: 2 })).toBeVisible();
    await expect(m.getByRole('button', { name: 'Solicitar Impuestos', exact: true })).toBeVisible();
    await expect(m.getByRole('button', { name: 'Solicitar ambos', exact: true })).toBeVisible();
  });
});
