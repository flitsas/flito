import { test, expect, type Page, type Route } from '../helpers/fixtures';
import { loginAs, CLIENTE_USER, OPERACIONES_USER, funcionesDe, type UsuarioFixture } from '../helpers/auth';

// FLITO — Reemplazar o eliminar soportes: ENTRADAS al visor en modo gestión y delta de la reversa del SOAT (Épica #14783,
// ADR-0052). API mockeado. Spec UX: docs/ux/flito-tramites-reemplazar-eliminar-soporte-14783-slim.md (copy exacto).
// Complementa `flito-soportes-cambio.spec.ts` (visor desde la bandeja de Gestión de trámites) y, para el impuesto,
// `flito-impuestos-envio-flit2.spec.ts` (entrada desde «Ver soporte» y reversa con el bloque de FLIT).

const json = (route: Route, status: number, body?: unknown) =>
  route.fulfill({ status, contentType: 'application/json', body: body === undefined ? '' : JSON.stringify(body) });

const cambio = (o: Record<string, unknown> = {}) => ({
  cambiable: true, motivoNoCambiable: null, eliminable: true, motivoNoEliminable: null, efectoEliminar: null,
  advertenciasEliminar: [], quedaVigente: null, avisoReemplazo: null, devolucionBolsa: null, anteriores: 0, ...o,
});
const conFunciones = (base: UsuarioFixture, extra: string[]): UsuarioFixture => ({
  ...base, funciones: [...new Set([...funcionesDe(base), ...extra])],
});

// ── Detalle del trámite → pestaña Soportes ──────────────────────────────────────────────────────────────────────
const TID = 'cccccccc-0000-0000-0000-000000000001';
const filaTramite = {
  tramiteId: TID, idFlit: 'FLIT-401', estado: 'Asignado', asignado: true,
  fuente: 'flit', tipoTramite: 'Matricula', ciudad: 'Manizales', fechaCreacion: null, fechaAprobacion: null,
  derechoTramiteValor: null, empresaExiste: true, empresaNit: '900111', secretariaEmparejada: true,
  transitoNombre: 'STT Manizales', facturaVentaFlitId: null, companiaNombre: 'Concesionario Norte',
  organismoNombre: 'STT Manizales', vehiculo: { vin: 'VIN000000000001', placa: 'PLC001', marca: 'Mazda', linea: '2', tipoVehiculo: null, tipoServicio: 'Particular' },
  compradorPrincipal: null, compradores: [], soat: null, soatAutogestionado: false, impuesto: null,
  impuestosAutogestionado: false, excepcionesAutogestion: [], vigenciaTramite: 'vigente', listoParaEntregar: false, sincronizadoEn: '2026-11-18T10:00:00.000Z',
};
const detalleTramite = {
  id: TID, idFlit: 'FLIT-401', vigenciaTramite: 'vigente',
  resumen: {
    estado: 'Asignado', asignado: true, tipoTramite: 'Matricula', fuente: 'flit',
    creado: '2026-11-01T10:00:00.000Z', aprobado: null, ciudad: 'Manizales', pendientes: ['soat'],
    listoParaEntregar: false, semaforo: 'amarillo', logisticaEstado: null, sincronizadoEn: '2026-11-18T10:00:00.000Z',
  },
  vehiculo: { placa: 'PLC001', vin: 'VIN000000000001', marca: 'Mazda', linea: null, clase: 'Automóvil' },
  propietarios: [],
  gestora: { nombre: 'Concesionario Norte', nit: '900111', existe: true, nombrePersona: null, correoPersona: null },
  costos: { conceptos: [], tieneFacturaVenta: false, total: 0 },
};

test.describe('FLITO — Entradas al visor en modo gestión (Épica #14783)', () => {
  test('Detalle del trámite → pestaña Soportes → «Ver los documentos»: el visor abre en modo gestión y pide /tramites/:id/soportes/cambio', async ({ page }) => {
    const pedidosCambio: string[] = [];
    await page.route(/\/api\/flito\/parametrizacion\/proveedores\/selector/, (r) => json(r, 200, []));
    await page.route(/\/api\/flito\/tramites\/facetas/, (r) => json(r, 200, { estados: ['Asignado'], tramites: ['Matricula'], ciudades: ['Manizales'], transitos: ['STT Manizales'] }));
    await page.route(/\/api\/flito\/vistas-columnas\//, (r) => json(r, 500, { error: 'sin vistas' }));
    await page.route(/\/api\/flito\/tramites\?/, (r) => json(r, 200, { items: [filaTramite], total: 1, page: 1, pageSize: 50, marca: 'm' }));
    await page.route(/\/api\/flito\/tramites\/[^/]+\/detalle/, (r) => json(r, 200, detalleTramite));
    await page.route(/\/api\/flito\/tramites\/[^/]+\/historial/, (r) => json(r, 200, []));
    await page.route(/\/api\/flito\/tramites\/[^/]+\/soportes$/, (r) => json(r, 200, [
      { id: 's1', origen: 'soat', tipo: 'factura_soat', nombreArchivo: 'poliza.pdf', url: '/x/poliza.pdf', subidoEn: '2026-11-03T10:00:00.000Z', cambio: cambio(), heredadoDe: null },
    ]));
    await page.route(/\/api\/flito\/tramites\/[^/]+\/soportes\/cambio$/, (r) => {
      pedidosCambio.push(new URL(r.request().url()).pathname);
      return json(r, 200, { contexto: 'tramite', vivo: true, motivoNoVivo: null, tramite: { idFlit: 'FLIT-401', estado: 'Asignado', flitEstado: null },
        tramitesTotal: null, tramitesEnCurso: null, reversa: null });
    });
    await page.route(/\/api\/flito\/tramites\/[^/]+\/soportes\/evidencia$/, (r) => json(r, 200, []));
    await page.route(/\/x\//, (r) => r.fulfill({ status: 404, body: '' }));
    await loginAs(page, conFunciones(OPERACIONES_USER, ['tramites.tramite.ver_soportes', 'tramites.tramite.ver_historial', 'tramites.soportes.cambiar']));
    await page.goto('/flito/tramites');
    await page.getByRole('button', { name: 'Ver el detalle del trámite FLIT-401' }).click();
    const modal = page.getByRole('dialog', { name: /FLIT-401/ }).first();
    const seccion = modal.getByRole('region', { name: 'Soportes (1)' });
    await expect(seccion.getByText('poliza.pdf')).toBeVisible();
    // La pestaña en sí sigue de consulta: no pide el estado de cambio hasta abrir el visor.
    expect(pedidosCambio).toEqual([]);
    await seccion.getByRole('button', { name: 'Ver los documentos' }).click();
    const visor = page.getByRole('dialog', { name: 'Documentos de FLIT-401' });
    await expect(visor.getByText('1 · Documentos vigentes')).toBeVisible();
    await expect(visor.getByRole('button', { name: 'Reemplazar SOAT — poliza.pdf' })).toBeVisible();
    await expect(visor.getByRole('button', { name: 'Eliminar SOAT — poliza.pdf' })).toBeVisible();
    await expect(visor.getByText('2 · Evidencia del documento anterior')).toBeVisible();
    await expect.poll(() => pedidosCambio.length).toBeGreaterThanOrEqual(1);
    expect(new Set(pedidosCambio)).toEqual(new Set([`/api/flito/tramites/${TID}/soportes/cambio`]));
  });
});

// ── SOAT: «Ver soporte» del detalle y reversa ───────────────────────────────────────────────────────────────────
const filaSoat = {
  id: 's2', vin: 'VIN0000000000002', placa: 'XYZ789', marca: 'Chevrolet', linea: 'Onix',
  cilindraje: '1598', carroceria: 'SEDAN', tipoServicio: 'Particular',
  estado: 'pagado', esMultiplePropietario: false, companiaNombre: 'Concesionario Norte',
  organismoNombre: 'STT Manizales', proveedorSoatId: null, proveedorSoatNombre: null,
  compradores: [], tramitesFlit: [], tipoTramite: 'Matricula',
  fechaAprobacion: null, fechaCreacion: '2026-03-28T10:00:00Z',
  enviadoPorNombre: null, enviadoEn: null, pagadoEn: null, valorPagado: null,
  estancado: false, motivoRechazo: null, gestionOperaciones: false,
  creadoEn: '2026-03-28T10:00:00Z',
};
const FACTURA = { id: 'f1', tipo: 'factura_soat', nombreArchivo: 'factura_xyz.pdf' };
const ESTADO_SOAT = {
  contexto: 'soat', vivo: true, motivoNoVivo: null, tramite: null, tramitesTotal: 1, tramitesEnCurso: 1,
  // `comprobanteEnviadoAFlit` en true a propósito: aunque el servidor lo mandara, el SOAT nunca pinta el bloque de FLIT.
  reversa: [
    { destino: 'pendiente', soportes: [FACTURA], comprobanteEnviadoAFlit: true },
    { destino: 'solicitado', soportes: [FACTURA], comprobanteEnviadoAFlit: true },
    { destino: 'pagado', soportes: [], comprobanteEnviadoAFlit: false },
    { destino: 'con_novedad', soportes: [], comprobanteEnviadoAFlit: false },
  ],
};

async function montarSoat(page: Page, usuario: UsuarioFixture) {
  const pedidosCambio: string[] = [];
  const reversas: unknown[] = [];
  await page.route(/\/api\/flito\/soat\/facetas/, (r) => json(r, 200, { companias: [], organismos: [], proveedores: [] }));
  await page.route(/\/api\/flito\/parametrizacion\/proveedores\/selector/, (r) => json(r, 200, [{ id: 'p1', nombre: 'Seguros Alfa', activo: true }]));
  await page.route(/\/api\/flito\/soat\?/, (r) => json(r, 200, { items: [filaSoat], total: 1, page: 1, pageSize: 50 }));
  await page.route(/\/api\/flito\/soat\/s2\/soportes$/, (r) => json(r, 200, [
    { ...FACTURA, origen: 'soat', url: '/x/f.pdf', subidoEn: '2026-03-29T10:00:00.000Z', cambio: cambio(), heredadoDe: null },
  ]));
  await page.route(/\/api\/flito\/soat\/s2\/soportes\/cambio$/, (r) => {
    pedidosCambio.push(new URL(r.request().url()).pathname);
    return json(r, 200, ESTADO_SOAT);
  });
  await page.route(/\/api\/flito\/soat\/s2\/soportes\/evidencia$/, (r) => json(r, 200, []));
  await page.route(/\/api\/flito\/soat\/s2\/reversar$/, (r) => { reversas.push(r.request().postDataJSON()); return json(r, 200, {}); });
  await page.route(/\/x\//, (r) => r.fulfill({ status: 404, body: '' }));
  await loginAs(page, usuario);
  await page.goto('/flito/soat');
  await page.getByRole('row').filter({ hasText: 'XYZ789' }).getByRole('button', { name: 'Ver', exact: true }).click();
  const detalle = page.getByRole('dialog');
  await expect(detalle.getByRole('button', { name: 'Ver soporte' })).toBeVisible();
  return { detalle, pedidosCambio, reversas };
}

const CON_CAMBIAR = conFunciones(OPERACIONES_USER, ['tramites.soportes.cambiar', 'soat.solicitud.reversar']);

test.describe('FLITO — SOAT: «Ver soporte» y reversa (Épica #14783)', () => {
  test('Operaciones: «Ver soporte» abre el visor en modo gestión (franja «SOAT · placa», acciones y evidencia) y pide /soat/:id/soportes/cambio', async ({ page }) => {
    const { detalle, pedidosCambio } = await montarSoat(page, CON_CAMBIAR);
    await detalle.getByRole('button', { name: 'Ver soporte' }).click();
    const visor = page.getByRole('dialog', { name: 'Documentos de SOAT XYZ789' });
    await expect(visor.getByText('SOAT · XYZ789', { exact: true })).toBeVisible();
    await expect(visor.getByText('Usado en 1 trámite, en curso.')).toBeVisible();
    await expect(visor.getByRole('button', { name: 'Reemplazar SOAT — factura_xyz.pdf' })).toBeVisible();
    await expect(visor.getByRole('button', { name: 'Eliminar SOAT — factura_xyz.pdf' })).toBeVisible();
    await expect(visor.getByText('2 · Evidencia del documento anterior')).toBeVisible();
    await expect.poll(() => pedidosCambio.length).toBeGreaterThanOrEqual(1);
    expect(new Set(pedidosCambio)).toEqual(new Set(['/api/flito/soat/s2/soportes/cambio']));
  });

  for (const [quien, usuario] of [
    ['el Cliente', conFunciones(CLIENTE_USER, ['tramites.soportes.cambiar'])],
    ['un usuario con enlace (aunque tenga la función)', { ...CON_CAMBIAR, tipoEnlace: 'proveedor' }],
    // Aísla la cláusula `esCliente` de `DetalleSoat`: canal cliente SIN enlace y con la función → igual de consulta.
    ['el canal cliente sin enlace', { ...conFunciones(CLIENTE_USER, ['tramites.soportes.cambiar']), tipoEnlace: 'ninguno' }],
  ] as const) {
    test(`${quien}: «Ver soporte» abre el visor de consulta, sin franja ni acciones y sin pedir /cambio`, async ({ page }) => {
      const { detalle, pedidosCambio } = await montarSoat(page, usuario as UsuarioFixture);
      await detalle.getByRole('button', { name: 'Ver soporte' }).click();
      const visor = page.getByRole('dialog', { name: 'Documentos de SOAT XYZ789' });
      await expect(visor.getByText('factura_xyz.pdf').first()).toBeVisible();
      await expect(visor.getByText('SOAT · XYZ789', { exact: true })).toHaveCount(0);
      await expect(visor.getByText('1 · Documentos vigentes')).toHaveCount(0);
      await expect(visor.getByText('2 · Evidencia del documento anterior')).toHaveCount(0);
      await expect(visor.getByRole('button', { name: /^Reemplazar/ })).toHaveCount(0);
      await expect(visor.getByRole('button', { name: /^Eliminar/ })).toHaveCount(0);
      await page.waitForTimeout(300);
      expect(pedidosCambio).toEqual([]);
    });
  }

  test('Reversar el SOAT: advertencia de retiro para Pendiente y Solicitado (no para Pagado), motivo opcional, sin bloque de FLIT ni confirmarIrreversible', async ({ page }) => {
    const { detalle, reversas } = await montarSoat(page, CON_CAMBIAR);
    await detalle.getByRole('button', { name: 'Reversar', exact: true }).click();
    const aviso = (destino: string) =>
      detalle.getByText(`Al reversar a «${destino}», la factura vigente del SOAT deja de ser soporte y queda como evidencia en «Ver soporte».`);
    await expect(aviso('Pendiente')).toBeVisible();
    const destino = detalle.getByLabel('Estado destino');
    await destino.selectOption({ label: 'Solicitado' });
    await expect(aviso('Solicitado')).toBeVisible();
    await destino.selectOption({ label: 'Pagado' });
    await expect(detalle.getByText(/Al reversar a «/)).toHaveCount(0);
    await destino.selectOption({ label: 'Pendiente' });
    await expect(aviso('Pendiente')).toBeVisible();
    // Aunque `reversa[]` dijera `comprobanteEnviadoAFlit`, el SOAT no pinta el bloque ni la casilla.
    await expect(detalle.getByText('El comprobante de pago ya se envió a FLIT.')).toHaveCount(0);
    await expect(detalle.getByRole('checkbox', { name: 'Entiendo que este cambio no lo retira de FLIT y no se puede deshacer.' })).toHaveCount(0);
    await expect(detalle.getByLabel('Motivo (opcional)')).toHaveValue('');
    await expect(detalle.getByText('No escribas datos personales.')).toBeVisible();
    const confirmar = detalle.getByRole('button', { name: 'Confirmar' });
    await expect(confirmar).toBeEnabled();
    await confirmar.click();
    await expect(page.getByText('XYZ789 se reversó a Pendiente; el comprobante quedó como evidencia.')).toBeVisible();
    expect(reversas).toHaveLength(1);
    expect(reversas[0]).toEqual({ estadoDestino: 'pendiente', motivo: '' });
  });
});
