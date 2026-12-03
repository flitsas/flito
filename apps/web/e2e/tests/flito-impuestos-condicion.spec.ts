import { test, expect, type Page } from '../helpers/fixtures';
import { loginAs, OPERACIONES_USER, funcionesDe } from '../helpers/auth';

// Épica #14713, bloque 1 — condición de envío del impuesto (UX `docs/ux/epica-14713-no-aplica-verificar.md`, con el
// ajuste del humano: «No aplica», «Verificar» y «Sin factura» se ven SOLO en Gestión de trámites, sin «Solicitar»).
// Cubre: la celda Impuesto de la bandeja, el detalle del trámite, el resultado del lote, el toast de la cola cuando
// el envío excluye por una carrera, y el editor de clases de bajo cilindraje (con y sin la función). API mockeada.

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
const impuesto = (id: string, condicion: string, motivoCondicion: string | null, cilindraje: string | null, estado = 'pendiente') => ({
  id, estado, tieneFacturaVenta: condicion !== 'sin_factura', coincidenciaFacturaVenta: null, valorLiquidado: null, valorPagado: null,
  marcadoPorDiferencia: false, enviadoEn: null, pagadoEn: null, estancado: false, motivoRechazo: null,
  condicion, motivoCondicion, cilindraje,
});
const tramite = (n: number, placa: string, imp: ReturnType<typeof impuesto>) => ({
  ...base, tramiteId: `eeeeeeee-0000-0000-0000-00000000000${n}`, idFlit: `2026-00090${n}`,
  vehiculo: { vin: `VIN00000000000090${n}`, placa, marca: 'Yamaha', linea: 'XTZ', tipoVehiculo: 'Motocicleta', tipoServicio: 'Particular' },
  soat: soat(`s${n}`), impuesto: imp,
});

const TRAMITES = [
  tramite(1, 'ABC12D', impuesto('i1', 'no_aplica', 'bajo_cilindraje', '110')),
  tramite(2, 'TUV345', impuesto('i2', 'no_aplica', 'servicio_publico', null)),
  tramite(3, 'XYZ98E', impuesto('i3', 'verificar', 'cilindraje_sin_dato', null)),
  tramite(4, 'LMN678', impuesto('i4', 'sin_factura', 'sin_factura', '150')),
  tramite(5, 'HAB555', impuesto('i5', 'habilitado', null, '200')),
  // Moto de 110 cc solicitada antes del cambio: se ve como hoy (la condición solo decide en `pendiente`).
  tramite(6, 'RST11F', impuesto('i6', 'no_aplica', 'bajo_cilindraje', '110', 'solicitado')),
];

async function montarBandeja(page: Page) {
  await page.route(/\/api\/flito\/tramites\/facetas/, (r) => r.fulfill(json({ estados: ['Asignado'], tramites: ['Traspaso'], ciudades: ['Pereira'], transitos: ['STT Pereira'] })));
  await page.route(/\/api\/flito\/tramites\?/, (r) => r.fulfill(json({ items: TRAMITES, total: TRAMITES.length, page: 1, pageSize: 50, marca: 'm1' })));
  await page.route(/\/api\/flito\/tramites\/[^/]+\/historial/, (r) => r.fulfill(json([])));
  // El detalle no hace falta: el lateral «Estado de la gestión» sale de la fila.
  await page.route(/\/api\/flito\/tramites\/[^/]+\/detalle$/, (r) => r.fulfill(json({ error: 'boom' }, 500)));
  await loginAs(page, OPERACIONES_USER);
  await page.goto('/flito/tramites');
  await expect(page.getByText('2026-000901')).toBeVisible();
}

const fila = (page: Page, idFlit: string) => page.getByRole('row').filter({ hasText: idFlit });

test.describe('Épica #14713 — condición del impuesto en Gestión de trámites', () => {
  test('la celda Impuesto muestra No aplica / Verificar / Sin factura con su motivo y sin «Solicitar»', async ({ page }) => {
    await montarBandeja(page);

    const moto = fila(page, '2026-000901');
    // El chip (la celda Logística sin LT también dice «No aplica», por eso se acota al chip del kit).
    await expect(moto.locator('[data-flit-chip]', { hasText: 'No aplica' })).toBeVisible();
    await expect(moto.getByText('110 cc', { exact: true })).toBeVisible();
    await expect(moto.getByText('Moto ≤125 cc: no se solicita impuesto')).toBeVisible();
    await expect(moto.getByRole('button', { name: 'Solicitar impuesto de ABC12D' })).toHaveCount(0);
    // El SOAT del mismo trámite sigue solicitable.
    await expect(moto.getByRole('button', { name: 'Solicitar SOAT de ABC12D' })).toBeVisible();

    const publico = fila(page, '2026-000902');
    await expect(publico.locator('[data-flit-chip]', { hasText: 'No aplica' })).toBeVisible();
    await expect(publico.getByText('Servicio público: no se solicita impuesto')).toBeVisible();
    await expect(publico.getByText(/\d+ cc$/)).toHaveCount(0);
    await expect(publico.getByRole('button', { name: 'Solicitar impuesto de TUV345' })).toHaveCount(0);

    const verificar = fila(page, '2026-000903');
    await expect(verificar.getByText('Verificar', { exact: true })).toBeVisible();
    await expect(verificar.getByText('Moto sin cilindraje válido: corregir en FLIT')).toBeVisible();
    await expect(verificar.getByRole('button', { name: 'Solicitar impuesto de XYZ98E' })).toHaveCount(0);

    const sinFactura = fila(page, '2026-000904');
    await expect(sinFactura.getByText('Sin factura', { exact: true })).toBeVisible();
    await expect(sinFactura.getByText('Se envía cuando FLIT tenga la factura de venta')).toBeVisible();
    await expect(sinFactura.getByRole('button', { name: 'Solicitar impuesto de LMN678' })).toHaveCount(0);

    // Habilitado: como hoy, «Pendiente» + «Solicitar».
    await expect(fila(page, '2026-000905').getByRole('button', { name: 'Solicitar impuesto de HAB555' })).toBeVisible();
    // Ya solicitado: se ve como hoy aunque sea una moto de 110 cc.
    const solicitado = fila(page, '2026-000906');
    await expect(solicitado.getByText('Solicitado', { exact: true })).toBeVisible();
    await expect(solicitado.locator('[data-flit-chip]', { hasText: 'No aplica' })).toHaveCount(0);
  });

  test('el detalle del trámite pinta la condición y oculta «Solicitar Impuestos» y «Solicitar ambos»', async ({ page }) => {
    await montarBandeja(page);
    await page.getByRole('button', { name: 'Ver el detalle del trámite 2026-000901' }).click();
    const m = page.getByRole('dialog');
    const lateral = m.getByRole('region', { name: 'Estado de la gestión' });
    await expect(lateral.getByText('No aplica', { exact: true })).toBeVisible();
    await expect(lateral.getByText('No se solicita impuesto: moto de 125 cc o menos (cilindraje en FLIT: 110 cc).')).toBeVisible();
    await expect(m.getByRole('button', { name: 'Solicitar SOAT', exact: true })).toBeVisible();
    await expect(m.getByRole('button', { name: 'Solicitar Impuestos', exact: true })).toHaveCount(0);
    await expect(m.getByRole('button', { name: 'Solicitar ambos', exact: true })).toHaveCount(0);

    // Siguiente: servicio público, luego Verificar con el cilindraje «sin dato».
    await m.getByRole('button', { name: 'Siguiente ›' }).click();
    await expect(lateral.getByText('No se solicita impuesto: vehículo de servicio público.')).toBeVisible();
    await m.getByRole('button', { name: 'Siguiente ›' }).click();
    await expect(lateral.getByText('Verificar', { exact: true })).toBeVisible();
    await expect(lateral.getByText(/cilindraje en FLIT: sin dato/)).toBeVisible();
    // Un habilitado conserva sus botones.
    await m.getByRole('button', { name: 'Siguiente ›' }).click();
    await m.getByRole('button', { name: 'Siguiente ›' }).click();
    await expect(m.getByRole('button', { name: 'Solicitar Impuestos', exact: true })).toBeVisible();
    await expect(m.getByRole('button', { name: 'Solicitar ambos', exact: true })).toBeVisible();
  });

  test('el resultado del lote dice cuántos no aplican, cuántos por verificar y cuántos sin factura', async ({ page }) => {
    await page.route(/\/api\/flito\/tramites\/solicitar-impuestos$/, (r) => r.fulfill(json({
      enviados: 1, yaEnviados: 1, noEnviables: 0, noAplica: 2, verificar: 1, sinFactura: 1,
      excluidos: [
        { id: TRAMITES[0].tramiteId, condicion: 'no_aplica', motivo: 'bajo_cilindraje' },
        { id: TRAMITES[1].tramiteId, condicion: 'no_aplica', motivo: 'servicio_publico' },
        { id: TRAMITES[2].tramiteId, condicion: 'verificar', motivo: 'cilindraje_sin_dato' },
        { id: TRAMITES[3].tramiteId, condicion: 'sin_factura', motivo: 'sin_factura' },
      ],
    })));
    await montarBandeja(page);
    await page.getByLabel('Seleccionar las filas de esta página').check();
    await page.getByRole('button', { name: /^Solicitar Impuestos/ }).click();
    const m = page.getByRole('dialog', { name: 'Resultado de solicitar Impuestos' });
    await expect(m.getByText('2 no aplican (moto ≤125 cc o servicio público): no se solicitan.')).toBeVisible();
    await expect(m.getByText('1 por verificar: falta un cilindraje válido de la moto en FLIT.')).toBeVisible();
    await expect(m.getByText('1 sin factura de venta: se envían cuando FLIT la tenga.')).toBeVisible();
    await expect(m.getByText(/no enviables/)).toHaveCount(0);
    await expect(m.getByText('Ningún trámite tenía impuesto por enviar.')).toHaveCount(0);
  });

  // Regla 11 (corrección de la sesión de evidencias en DEV): las filas «No aplica» / «Verificar» siguen marcables, pero
  // la barra no las cuenta para Impuestos. SOAT sale para todas, así que «Solicitar SOAT» y «Solicitar ambos» no cambian.
  // AC3d: la condición solo resta en `pendiente`. RST11F (No aplica, ya `solicitado`) cuenta como en develop.
  test('la barra resta de Impuestos solo las pendientes excluidas: (2 de 4) con habilitado, no aplica, verificar y no aplica ya solicitado', async ({ page }) => {
    await montarBandeja(page);
    for (const placa of ['HAB555', 'ABC12D', 'XYZ98E', 'RST11F']) await page.getByLabel(`Seleccionar ${placa}`).check();
    const barra = page.getByTestId('barra-tabla');
    await expect(barra.getByRole('button', { name: 'Solicitar Impuestos (2 de 4)', exact: true })).toBeVisible();
    await expect(barra.getByRole('button', { name: 'Solicitar SOAT (4)', exact: true })).toBeVisible();
    await expect(barra.getByRole('button', { name: 'Solicitar ambos (4)', exact: true })).toBeVisible();
    await expect(barra.getByText('De las 4 filas marcadas, 4 admiten SOAT, 2 admiten impuestos y 4 se pueden entregar.', { exact: false })).toBeVisible();
    // Solo cambia el conteo: el envío lleva las 4 marcadas (también No aplica y Verificar) y el servidor excluye.
    const enviados: Array<{ tramiteIds?: string[] }> = [];
    await page.route(/\/api\/flito\/tramites\/solicitar-impuestos$/, (r) => {
      enviados.push(r.request().postDataJSON());
      return r.fulfill(json({
        enviados: 1, yaEnviados: 1, noEnviables: 0, noAplica: 1, verificar: 1, sinFactura: 0,
        excluidos: [
          { id: TRAMITES[0].tramiteId, condicion: 'no_aplica', motivo: 'bajo_cilindraje' },
          { id: TRAMITES[2].tramiteId, condicion: 'verificar', motivo: 'cilindraje_sin_dato' },
        ],
      }));
    });
    await barra.getByRole('button', { name: 'Solicitar Impuestos (2 de 4)', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Resultado de solicitar Impuestos' })).toBeVisible();
    expect(enviados).toHaveLength(1);
    expect([...(enviados[0].tramiteIds ?? [])].sort())
      .toEqual([TRAMITES[0].tramiteId, TRAMITES[2].tramiteId, TRAMITES[4].tramiteId, TRAMITES[5].tramiteId].sort());
  });

  test('con solo filas No aplica / Verificar / Sin factura marcadas, «Solicitar Impuestos» no se pinta y SOAT sigue disponible', async ({ page }) => {
    await montarBandeja(page);
    for (const placa of ['ABC12D', 'TUV345', 'XYZ98E', 'LMN678']) await page.getByLabel(`Seleccionar ${placa}`).check();
    const barra = page.getByTestId('barra-tabla');
    await expect(barra.getByRole('button', { name: 'Solicitar SOAT (4)', exact: true })).toBeVisible();
    await expect(barra.getByRole('button', { name: /^Solicitar Impuestos/ })).toHaveCount(0);
  });

  test('si todos los contadores son 0, el resultado dice que no había impuesto por enviar', async ({ page }) => {
    await page.route(/\/api\/flito\/tramites\/solicitar-impuestos$/, (r) => r.fulfill(json({
      enviados: 0, yaEnviados: 0, noEnviables: 0, noAplica: 0, verificar: 0, sinFactura: 0, excluidos: [],
    })));
    await montarBandeja(page);
    await page.getByLabel('Seleccionar las filas de esta página').check();
    await page.getByRole('button', { name: /^Solicitar Impuestos/ }).click();
    await expect(page.getByRole('dialog').getByText('Ningún trámite tenía impuesto por enviar.')).toBeVisible();
  });
});

// ── Cola de Impuestos: toast por carrera y editor de clases ─────────────────────────────────────

const ITEM = {
  id: 'i1', tramiteId: 't1', idFlit: 'FLIT-1001', placa: 'ABC123', vin: 'VIN0000000000001',
  estado: 'pendiente', compradorNombre: 'Ana Pérez', compradorDocumento: '10101010', compradorTipoDocumento: 'CC',
  companiaNombre: 'Concesionario Norte', organismoCodigo: 'STT-MZL', organismoNombre: 'STT Manizales',
  valorLiquidado: 120000, valorPagado: null, marcadoPorDiferencia: false, tieneFacturaVenta: true,
  enviadoPorNombre: null, enviadoEn: null, estancado: false, motivoRechazo: null, creadoEn: '2026-04-01T12:00:00Z',
  gestionOperaciones: false, liquidadoEn: null, documentos: null,
};

async function montarCola(page: Page, user = OPERACIONES_USER as Parameters<typeof loginAs>[1]) {
  let lecturas = 0;
  await page.route(/\/api\/flito\/impuestos\/facetas/, (r) => r.fulfill(json({ companias: [], organismos: [] })));
  await page.route(/\/api\/flito\/impuestos\?/, (r) => { lecturas += 1; return r.fulfill(json({ items: [ITEM], total: 1, page: 1, pageSize: 50 })); });
  await loginAs(page, user);
  await page.goto('/flito/impuestos');
  await expect(page.getByText('ABC123')).toBeVisible();
  return { lecturas: () => lecturas };
}

test.describe('Épica #14713 — cola de Impuestos', () => {
  test('si el envío excluye por una carrera, toast cerrable con el copy y la cola se refresca', async ({ page }) => {
    await page.route(/\/api\/flito\/impuestos\/enviar$/, (r) => r.fulfill(json({
      enviados: [], yaEnviados: [], excluidos: [{ id: 'i1', condicion: 'no_aplica', motivo: 'bajo_cilindraje' }],
    })));
    const { lecturas } = await montarCola(page);
    const antes = lecturas();
    await page.getByLabel('Seleccionar ABC123').check();
    await page.getByRole('button', { name: /Enviar al gestor/i }).click();
    const toast = page.getByRole('status').filter({ hasText: '1 impuesto no se envió: sus datos cambiaron en FLIT. Míralo en Gestión de trámites.' });
    await expect(toast).toBeVisible();
    await expect.poll(lecturas).toBeGreaterThan(antes);
    await toast.getByRole('button', { name: 'Cerrar aviso' }).click();
    await expect(toast).toHaveCount(0);
  });

  test('sin la función, el botón «Clases de bajo cilindraje» no existe', async ({ page }) => {
    const sinFuncion = { ...OPERACIONES_USER, funciones: funcionesDe(OPERACIONES_USER).filter((f) => f !== 'impuestos.clases_bajo_cilindraje.editar') };
    await montarCola(page, sinFuncion);
    await expect(page.getByRole('button', { name: 'Clases de bajo cilindraje' })).toHaveCount(0);
  });

  test('con la función: lista, agrega (409 con copy propio), quita, y vacío con su frase', async ({ page }) => {
    let items = [{ id: 'c1', clase: 'MOTOCICLETA', creadoEn: '2026-12-01T12:00:00Z' }];
    // Las lecturas fallan hasta que el test lo decida (en dev, StrictMode monta el efecto dos veces).
    let fallarLectura = true;
    await page.route(/\/api\/flito\/impuestos\/clases-bajo-cilindraje(\/[^/?]+)?$/, async (r) => {
      const metodo = r.request().method();
      if (metodo === 'GET') {
        if (fallarLectura) return r.fulfill(json({ error: 'boom interno' }, 500));
        return r.fulfill(json({ items }));
      }
      if (metodo === 'POST') {
        const { clase } = r.request().postDataJSON() as { clase: string };
        if (clase.toUpperCase() === 'MOTOCICLETA') return r.fulfill(json({ error: 'duplicate key value violates unique constraint' }, 409));
        const nueva = { id: 'c2', clase: clase.toUpperCase(), creadoEn: '2026-12-02T12:00:00Z' };
        items = [...items, nueva];
        return r.fulfill(json(nueva, 201));
      }
      const id = new URL(r.request().url()).pathname.split('/').pop();
      items = items.filter((c) => c.id !== id);
      return r.fulfill({ status: 204, body: '' });
    });
    await montarCola(page);
    await page.getByRole('button', { name: 'Clases de bajo cilindraje' }).click();
    const m = page.getByRole('dialog', { name: 'Clases de bajo cilindraje' });

    // Error de carga con reintento (sin el crudo del API).
    await expect(m.getByText('No se pudo cargar la lista de clases.')).toBeVisible();
    await expect(m.getByText('boom interno')).toHaveCount(0);
    fallarLectura = false;
    await m.getByRole('button', { name: /Reintentar/ }).click();
    await expect(m.getByText('MOTOCICLETA', { exact: true })).toBeVisible();

    // 409: mensaje en página, nunca el error crudo.
    const campo = m.getByLabel('Clase como llega de FLIT');
    await campo.fill('motocicleta');
    await m.getByRole('button', { name: 'Agregar' }).click();
    await expect(m.getByText('Esa clase ya está en la lista.')).toBeVisible();
    await expect(m.getByText(/duplicate key/)).toHaveCount(0);

    await campo.fill('motocarro');
    await m.getByRole('button', { name: 'Agregar' }).click();
    await expect(m.getByText('MOTOCARRO', { exact: true })).toBeVisible();
    await expect(campo).toHaveValue('');

    await m.getByRole('button', { name: 'Quitar MOTOCICLETA de la lista' }).click();
    await m.getByRole('button', { name: 'Quitar MOTOCARRO de la lista' }).click();
    await expect(m.getByText('No hay clases en la lista: ninguna moto se excluye por cilindraje.')).toBeVisible();
  });
});
