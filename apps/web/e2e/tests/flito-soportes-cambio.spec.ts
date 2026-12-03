import { test, expect, type Page, type Route } from '../helpers/fixtures';
import { loginAs, OPERACIONES_USER, funcionesDe, type UsuarioFixture } from '../helpers/auth';

// FLITO — Reemplazar o eliminar un soporte y conservar el anterior (Épica #14783, ADR-0052). API mockeado.
// Spec UX: docs/ux/flito-tramites-reemplazar-eliminar-soporte-14783-slim.md (copy exacto). El visor de Gestión de
// trámites abre en modo gestión (`gestion`); Derechos (y Finanzas, Comprobantes) siguen de consulta.

const ID = (n: number) => `cccccccc-0000-0000-0000-00000000000${n}`;
const S = { soat: ID(5), pago: ID(6), dup: ID(7), fe: ID(8) };
const EV1 = 'eeeeeeee-0000-0000-0000-000000000001';

const fila = {
  tramiteId: ID(1), idFlit: 'FLIT-401', estado: 'Asignado', asignado: true,
  fuente: 'flit', tipoTramite: 'Matricula', ciudad: 'Manizales', fechaCreacion: null, fechaAprobacion: null,
  derechoTramiteValor: null, empresaExiste: true, empresaNit: '900111', secretariaEmparejada: true,
  transitoNombre: 'STT Manizales', facturaVentaFlitId: null, companiaNombre: 'Concesionario Norte',
  organismoNombre: 'STT Manizales', vehiculo: { vin: 'VIN000000000001', placa: 'ZZZ999', marca: 'Mazda', linea: '2', tipoVehiculo: null, tipoServicio: 'Particular' },
  compradorPrincipal: null, compradores: [], soat: null, soatAutogestionado: false, impuesto: null,
  impuestosAutogestionado: false, excepcionesAutogestion: [], vigenciaTramite: 'vigente', listoParaEntregar: false, sincronizadoEn: '2026-11-18T10:00:00.000Z',
};

const cambio = (o: Record<string, unknown> = {}) => ({
  cambiable: true, motivoNoCambiable: null, eliminable: true, motivoNoEliminable: null, efectoEliminar: null,
  advertenciasEliminar: [], quedaVigente: null, avisoReemplazo: null, devolucionBolsa: null, anteriores: 0, ...o,
});
const SOPORTES = [
  { id: S.soat, origen: 'soat', tipo: 'factura_soat', nombreArchivo: 'soat_poliza.pdf', url: '/x/soat.pdf', subidoEn: '2026-11-29T10:00:00.000Z',
    cambio: cambio(), heredadoDe: { tramiteId: ID(9), idFlit: 'FL-DEMO-0037' } },
  { id: S.pago, origen: 'impuesto', tipo: 'recibo_impuesto', nombreArchivo: 'pago_impuesto_2026.pdf', url: '/x/pago.pdf', subidoEn: '2026-11-28T10:00:00.000Z',
    cambio: cambio({ efectoEliminar: 'vuelve_a_solicitado', advertenciasEliminar: ['ya_enviado_a_flit'], devolucionBolsa: { valor: 350000 } }), heredadoDe: null },
  { id: S.dup, origen: 'impuesto', tipo: 'recibo_impuesto', nombreArchivo: 'pago_impuesto_2026_dup.pdf', url: '/x/dup.pdf', subidoEn: '2026-11-27T10:00:00.000Z',
    cambio: cambio({ advertenciasEliminar: ['queda_otro_vigente'], quedaVigente: { id: S.pago, tipo: 'recibo_impuesto', archivo: 'pago_impuesto_2026.pdf' } }), heredadoDe: null },
  { id: S.fe, origen: 'factura_electronica', tipo: 'factura_venta', nombreArchivo: 'FE-DEMO-0001.pdf', url: '/x/fe.pdf', subidoEn: '2026-11-26T10:00:00.000Z',
    cambio: cambio({ cambiable: false, motivoNoCambiable: 'siigo', eliminable: false }), heredadoDe: null },
];
const ESTADO_VIVO = {
  contexto: 'tramite', vivo: true, motivoNoVivo: null, motivoObligatorio: false, tramite: { idFlit: 'FLIT-401', estado: 'Asignado', flitEstado: null },
  tramitesTotal: null, tramitesEnCurso: null, reversa: null,
};
const EVIDENCIA = [{
  id: EV1, accion: 'reemplazado', via: 'cambio', tipo: 'recibo_impuesto', registro: 'impuesto', nombreAnterior: 'pago_impuesto_v1.pdf',
  nombreVigente: 'pago_impuesto_2026.pdf', usuarioNombre: 'Operador Demo', creadoEn: '2026-11-28T15:42:00.000Z', contexto: 'tramite',
  heredadoDe: null, yaEnviadoAFlit: false,
}];

const json = (route: Route, status: number, body?: unknown) =>
  route.fulfill({ status, contentType: 'application/json', body: body === undefined ? '' : JSON.stringify(body) });

const usuario = (conCambiar: boolean): UsuarioFixture => ({
  ...OPERACIONES_USER,
  funciones: [...new Set([...funcionesDe(OPERACIONES_USER), 'tramites.tramite.ver_soportes', ...(conCambiar ? ['tramites.soportes.cambiar'] : [])])]
    .filter((f) => conCambiar || f !== 'tramites.soportes.cambiar'),
});

type Respuesta = { status: number; body: unknown };
interface Opciones {
  conCambiar?: boolean;
  estado?: unknown;
  eliminar?: Respuesta[];
  reemplazar?: Respuesta[];
  /** Lista de soportes del visor (por defecto `SOPORTES`). */
  soportes?: unknown[];
  /** Respuesta de la evidencia por pedido (1, 2, …); puede tardar (estado cargando). Por defecto 200 con `EVIDENCIA`. */
  evidencia?: (n: number) => Respuesta | Promise<Respuesta>;
}

async function montar(page: Page, o: Opciones = {}) {
  const posts: { url: string; body: string | null; json: unknown }[] = [];
  const pedidos = { soportes: 0, cambio: 0, evidencia: 0 };
  const cola = { eliminar: [...(o.eliminar ?? [])], reemplazar: [...(o.reemplazar ?? [])] };
  await page.route(/\/api\/flito\/parametrizacion\/proveedores\/selector/, (r) => json(r, 200, []));
  await page.route(/\/api\/flito\/tramites\/facetas/, (r) => json(r, 200, { estados: ['Asignado'], tramites: ['Matricula'], ciudades: ['Manizales'], transitos: ['STT Manizales'] }));
  await page.route(/\/api\/flito\/vistas-columnas\//, (r) => json(r, 500, { error: 'sin vistas' }));
  await page.route(/\/api\/flito\/tramites\?/, (r) => json(r, 200, { items: [fila], total: 1, page: 1, pageSize: 50, marca: 'm' }));
  await page.route(/\/x\//, (r) => r.fulfill({ status: 404, body: '' }));
  await page.route(/\/api\/flito\/tramites\/[^/]+\/soportes$/, (r) => { pedidos.soportes += 1; return json(r, 200, o.soportes ?? SOPORTES); });
  await page.route(/\/api\/flito\/tramites\/[^/]+\/soportes\/cambio$/, (r) => { pedidos.cambio += 1; return json(r, 200, o.estado ?? ESTADO_VIVO); });
  await page.route(/\/api\/flito\/tramites\/[^/]+\/soportes\/evidencia$/, async (r) => {
    pedidos.evidencia += 1;
    const resp = o.evidencia ? await o.evidencia(pedidos.evidencia) : { status: 200, body: EVIDENCIA };
    return json(r, resp.status, resp.body);
  });
  await page.route(/\/api\/flito\/tramites\/[^/]+\/soportes\/evidencia\/[^/]+\/anterior$/, (r) =>
    json(r, 200, { url: '/x/anterior.pdf', nombreArchivo: 'pago_impuesto_v1.pdf', contentType: 'application/pdf' }));
  await page.route(/\/api\/flito\/tramites\/[^/]+\/soportes\/[^/]+\/(eliminar|reemplazar)$/, (r) => {
    const req = r.request();
    const accion = req.url().endsWith('/eliminar') ? 'eliminar' : 'reemplazar';
    const leer = (): unknown => { try { return accion === 'eliminar' ? req.postDataJSON() : null; } catch { return null; } };
    posts.push({ url: req.url(), body: req.postData(), json: leer() });
    const resp = cola[accion].shift() ?? { status: 500, body: { error: 'sin respuesta' } };
    return json(r, resp.status, resp.body);
  });
  await loginAs(page, usuario(o.conCambiar ?? true));
  await page.goto('/flito/tramites');
  await expect(page.getByText('FLIT-401').first()).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Ver soportes' }).first().click();
  const visor = page.getByRole('dialog', { name: 'Documentos de FLIT-401' });
  await expect(visor).toBeVisible();
  await expect(visor.getByText('1 · Documentos vigentes')).toBeVisible();
  return { visor, posts, pedidos };
}

const item = (visor: ReturnType<Page['getByRole']>, re: RegExp) => visor.getByRole('button', { name: re });
const RESPUESTA_OK = (o: Record<string, unknown> = {}) => ({
  accion: 'eliminado', evidenciaId: EV1, soporteAnteriorId: S.dup, soporteVigente: null, efectoAplicado: null, ...o,
});

test.describe('FLITO — Reemplazar o eliminar soportes (Épica #14783)', () => {
  test('sin `gestion` (Derechos) el visor sigue de consulta: sin franja, sin acciones y sin pedir el estado de cambio', async ({ page }) => {
    const pedidosCambio: string[] = [];
    await page.route(/\/api\/flito\/derechos\/facetas/, (r) => json(r, 200, { organismos: ['05001'], origenes: ['manual'] }));
    await page.route(/\/api\/flito\/derechos\?/, (r) => json(r, 200, { items: [{
      id: 'd1', tramiteId: 't1', idFlit: 'FLIT-1001', placa: 'QTP701', organismoCodigo: '05001', empresa: 'Concesionario Norte',
      valor: '236700.00', fechaPago: '2026-05-23', numeroRadicado: '1005504347', tipoTramiteRecibo: 'MATRICULA INICIAL', origen: 'manual',
      advertencias: null, soporteId: 'sop1', createdAt: '2026-05-23T10:00:00Z', archivoOrigen: 'recibos-mayo.pdf', paginas: null,
      procesamientoId: null, procesamientoArchivo: null,
    }], total: 1, page: 1, pageSize: 50 }));
    // Aunque la lista trajera `cambio`, sin la prop el visor no lo usa.
    await page.route(/\/api\/finanzas\/tramites\/.*\/soportes$/, (r) => json(r, 200, SOPORTES));
    await page.route(/\/soportes\/(cambio|evidencia)/, (r) => { pedidosCambio.push(r.request().url()); return json(r, 200, {}); });
    await page.route(/\/x\//, (r) => r.fulfill({ status: 404, body: '' }));
    await loginAs(page, usuario(true));
    await page.goto('/flito/derechos');
    await page.getByRole('row', { name: /QTP701/ }).getByRole('button', { name: 'Ver todos' }).click();
    const visor = page.getByRole('dialog', { name: 'Documentos de FLIT-1001' });
    await expect(visor.getByText('4 documento(s)')).toBeVisible();
    await expect(visor.getByRole('button', { name: /^Reemplazar/ })).toHaveCount(0);
    await expect(visor.getByRole('button', { name: /^Eliminar/ })).toHaveCount(0);
    await expect(visor.getByText('1 · Documentos vigentes')).toHaveCount(0);
    await expect(visor.getByText('2 · Evidencia del documento anterior')).toHaveCount(0);
    await expect(visor.getByText(/Llegó del trámite/)).toHaveCount(0);
    expect(pedidosCambio).toEqual([]);
  });

  test('Eliminar con «Queda vigente»: efecto antes del botón, sin motivo ni casilla, foco en Cancelar; el cuerpo no manda confirmarIrreversible', async ({ page }) => {
    const { visor, posts } = await montar(page, { eliminar: [{ status: 200, body: RESPUESTA_OK() }] });
    // Franja del trámite en curso y motivo de solo consulta (siigo) en el lugar de los botones.
    await expect(visor.getByText('FLIT-401 · ZZZ999')).toBeVisible();
    await item(visor, /FE-DEMO-0001\.pdf/).click();
    await expect(visor.getByText('La factura electrónica la emite Siigo; aquí solo se consulta.')).toBeVisible();
    await expect(visor.getByRole('button', { name: /^Reemplazar/ })).toHaveCount(0);

    await item(visor, /^Impuesto · Pago pago_impuesto_2026_dup\.pdf/).click();
    await visor.getByRole('button', { name: 'Eliminar Impuesto · Pago — pago_impuesto_2026_dup.pdf' }).click();
    const panel = visor.getByRole('group', { name: '¿Seguro que quieres hacer este cambio?' });
    await expect(panel.getByText('Vas a eliminar «pago_impuesto_2026_dup.pdf». Deja de ser soporte y queda como evidencia. Queda vigente: «pago_impuesto_2026.pdf», así que nada más cambia. Esta acción no se deshace sola.')).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    await expect(panel.getByLabel('Motivo (opcional)')).toHaveCount(0);
    await expect(panel.getByRole('checkbox')).toHaveCount(0);
    // La lista queda bloqueada mientras el panel está abierto.
    await expect(item(visor, /^SOAT soat_poliza\.pdf/)).toBeDisabled();
    await panel.getByRole('button', { name: 'Sí, confirmar el cambio' }).click();
    await expect(page.getByText('Eliminaste «pago_impuesto_2026_dup.pdf»; quedó como evidencia y sigue vigente «pago_impuesto_2026.pdf».')).toBeVisible();
    await expect(panel).toHaveCount(0);
    expect(posts).toHaveLength(1);
    expect(posts[0].url).toContain(`/soportes/${S.dup}/eliminar`);
    expect(posts[0].json).toEqual({});
  });

  test('Eliminar con el bloque de FLIT: confirmar deshabilitado hasta marcar; envio_en_curso en línea con Reintentar; luego confirmarIrreversible + motivo', async ({ page }) => {
    const { visor, posts } = await montar(page, { eliminar: [
      { status: 409, body: { error: 'interno', codigo: 'envio_en_curso' } },
      { status: 200, body: RESPUESTA_OK({ soporteAnteriorId: S.pago, efectoAplicado: 'vuelve_a_solicitado' }) },
    ] });
    await item(visor, /^Impuesto · Pago pago_impuesto_2026\.pdf/).click();
    await visor.getByRole('button', { name: 'Eliminar Impuesto · Pago — pago_impuesto_2026.pdf' }).click();
    const panel = visor.getByRole('group', { name: '¿Seguro que quieres hacer este cambio?' });
    await expect(panel.getByText(/el impuesto vuelve a «Solicitado» y el comprobante queda como evidencia\. Se devuelven \$\s?350\.000 a la bolsa\. Esta acción no se deshace sola\./)).toBeVisible();
    await expect(panel.getByText('Este comprobante ya se envió a FLIT.')).toBeVisible();
    const confirmar = panel.getByRole('button', { name: 'Sí, confirmar el cambio' });
    await expect(confirmar).toBeDisabled();
    const casilla = panel.getByRole('checkbox', { name: 'Entiendo que eliminarlo aquí no lo retira de FLIT y que no tiene reversa.' });
    await expect(casilla).not.toBeChecked();
    await casilla.check();
    await expect(confirmar).toBeEnabled();
    await panel.getByLabel('Motivo (opcional)').fill('Duplicado por VIN repetido');
    await expect(panel.getByText('No escribas datos personales.')).toBeVisible();
    await confirmar.click();
    const alerta = panel.getByRole('alert');
    await expect(alerta).toContainText('Se está enviando a FLIT en este momento. No se cambió nada; intenta de nuevo en unos minutos.');
    await expect(alerta).not.toContainText('interno');
    // Reintentar conserva motivo y casilla.
    await expect(casilla).toBeChecked();
    await alerta.getByRole('button', { name: 'Reintentar' }).click();
    await expect(page.getByText('Eliminaste «pago_impuesto_2026.pdf»; quedó como evidencia y el impuesto volvió a «Solicitado».')).toBeVisible();
    expect(posts).toHaveLength(2);
    expect(posts[1].json).toEqual({ motivo: 'Duplicado por VIN repetido', confirmarIrreversible: true });
  });

  test('Reemplazar: sin archivo pide uno; PDF protegido del SOAT pide la contraseña; el rechazo limpia el archivo y dice que el vigente no cambió', async ({ page }) => {
    const { visor, posts } = await montar(page, { reemplazar: [
      { status: 422, body: { error: 'cifrado', codigo: 'archivo_protegido' } },
      { status: 422, body: { error: 'placa X', codigo: 'placa_no_coincide' } },
    ] });
    // El activo es el SOAT heredado: marca en la lista y frase en el documento activo.
    await expect(visor.getByText('Llegó del trámite FL-DEMO-0037', { exact: true })).toBeVisible();
    await expect(visor.getByText(/Este trámite se creó con los mismos datos y el comprobante vigente pasó aquí\./)).toBeVisible();
    await visor.getByRole('button', { name: 'Reemplazar SOAT — soat_poliza.pdf' }).click();
    const panel = visor.getByRole('group', { name: '¿Seguro que quieres hacer este cambio?' });
    await expect(panel.getByText('Vas a reemplazar «soat_poliza.pdf». Deja de ser el soporte y queda como evidencia. El archivo nuevo ocupa su lugar. Esta acción no se deshace sola.')).toBeVisible();
    await expect(panel.getByText(/ya se envió a FLIT/)).toHaveCount(0);
    await panel.getByRole('button', { name: 'Sí, confirmar el cambio' }).click();
    await expect(panel.getByRole('alert')).toHaveText('Indica el archivo nuevo.');
    expect(posts).toHaveLength(0);

    await panel.locator('input[type="file"]').setInputFiles({ name: 'poliza_nueva.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 demo') });
    await expect(panel.getByText(/poliza_nueva\.pdf · /)).toBeVisible();
    await panel.getByRole('button', { name: 'Sí, confirmar el cambio' }).click();
    // archivo_protegido NO es rechazo: el archivo se conserva y el campo de contraseña aparece con el foco.
    await expect(panel.getByText('Este PDF está protegido con contraseña.')).toBeVisible();
    const clave = panel.getByLabel('Contraseña de poliza_nueva.pdf');
    await expect(clave).toBeFocused();
    await expect(panel.getByText(/poliza_nueva\.pdf · /)).toBeVisible();
    await expect(panel.getByText('Usar el nombre del archivo como contraseña')).toHaveCount(0);
    await clave.fill('clave-demo');
    await panel.getByRole('button', { name: 'Sí, confirmar el cambio' }).click();
    await expect(panel.getByRole('alert')).toHaveText('El archivo no corresponde a la placa. El documento vigente no cambió.');
    await expect(panel.getByText(/poliza_nueva\.pdf · /)).toHaveCount(0);
    await expect(panel.getByText('Este PDF está protegido con contraseña.')).toHaveCount(0);
    expect(posts).toHaveLength(2);
    expect(posts[0].body).not.toContain('name="contrasena"');
    expect(posts[1].body).toContain('name="contrasena"');
    // La clave viaja solo en el multipart: nunca en la URL.
    for (const p of posts) expect(p.url).not.toContain('clave-demo');
    // Esc cancela el panel, no el modal; el foco vuelve a «Reemplazar».
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(visor).toBeVisible();
    await expect(visor.getByRole('button', { name: 'Reemplazar SOAT — soat_poliza.pdf' })).toBeFocused();
  });

  test('Evidencia: tabla con lo reemplazado y «Ver anterior» lo muestra en la vista con la línea fija; «Volver a los vigentes» regresa', async ({ page }) => {
    const { visor } = await montar(page);
    const tarjeta = visor.getByRole('region', { name: '2 · Evidencia del documento anterior', exact: true });
    await expect(visor.getByText('2 · Evidencia del documento anterior')).toBeVisible();
    await expect(tarjeta.getByText('pago_impuesto_v1.pdf')).toBeVisible();
    await expect(tarjeta.getByText('Operador Demo')).toBeVisible();
    await tarjeta.getByRole('button', { name: 'Ver anterior: pago_impuesto_v1.pdf' }).click();
    const linea = visor.getByText(/^Estás viendo un documento anterior \(Reemplazado el .+\)\. No es soporte vigente\.$/);
    await expect(linea).toBeVisible();
    await expect(visor.locator('[aria-pressed="true"]')).toHaveCount(0);
    await expect(visor.getByRole('button', { name: /^Reemplazar/ })).toHaveCount(0);
    await visor.getByRole('button', { name: 'Volver a los vigentes' }).click();
    await expect(linea).toHaveCount(0);
    await expect(visor.getByRole('button', { name: 'Reemplazar SOAT — soat_poliza.pdf' })).toBeVisible();
  });

  test('sin la función `tramites.soportes.cambiar`: franja, evidencia y marca de heredado sí; ni botones ni motivos', async ({ page }) => {
    const { visor } = await montar(page, { conCambiar: false });
    await expect(visor.getByText('FLIT-401 · ZZZ999')).toBeVisible();
    await expect(visor.getByText('2 · Evidencia del documento anterior')).toBeVisible();
    await expect(visor.getByText('Llegó del trámite FL-DEMO-0037', { exact: true })).toBeVisible();
    await expect(visor.getByRole('button', { name: /^Reemplazar/ })).toHaveCount(0);
    await expect(visor.getByRole('button', { name: /^Eliminar/ })).toHaveCount(0);
    await item(visor, /FE-DEMO-0001\.pdf/).click();
    await expect(visor.getByText('La factura electrónica la emite Siigo; aquí solo se consulta.')).toHaveCount(0);
  });

  test('registro descartado: la franja es aviso de página y ningún documento tiene acciones (único motivo de solo consulta del estado)', async ({ page }) => {
    const { visor } = await montar(page, { estado: { ...ESTADO_VIVO, vivo: false, motivoNoVivo: 'descartado' } });
    await expect(visor.getByRole('status').filter({ hasText: 'Este trámite no admite cambios en sus soportes: solo se consultan.' })).toBeVisible();
    await expect(visor.getByRole('button', { name: /^Reemplazar/ })).toHaveCount(0);
    await expect(visor.getByText('2 · Evidencia del documento anterior')).toBeVisible();
  });

  // Decisión 2-dic-2026 (Épica #14783): se cambia en CUALQUIER estado del trámite; el motivo es obligatorio solo en Aprobado/Entregado.
  for (const estadoTramite of ['Aprobado', 'Entregado', 'Anulado', 'Revocado', 'Rechazado']) {
    test(`trámite ${estadoTramite}: el chip muestra su estado real y Reemplazar y Eliminar siguen disponibles (sin aviso de solo consulta)`, async ({ page }) => {
      const obligatorio = estadoTramite === 'Aprobado' || estadoTramite === 'Entregado';
      const { visor } = await montar(page, { estado: { ...ESTADO_VIVO, motivoObligatorio: obligatorio, tramite: { idFlit: 'FLIT-401', estado: estadoTramite, flitEstado: null } } });
      await expect(visor.getByText(estadoTramite, { exact: true }).first()).toBeVisible();
      await expect(visor.getByRole('button', { name: 'Reemplazar SOAT — soat_poliza.pdf' })).toBeVisible();
      await expect(visor.getByRole('button', { name: 'Eliminar SOAT — soat_poliza.pdf' })).toBeVisible();
      await expect(visor.getByText(/solo se consultan|ya no se cambian/)).toHaveCount(0);
    });
  }

  test('motivo obligatorio (Aprobado): Eliminar sin efecto muestra el campo, confirmar deshabilitado hasta escribir y el motivo viaja en el cuerpo', async ({ page }) => {
    const { visor, posts } = await montar(page, {
      estado: { ...ESTADO_VIVO, motivoObligatorio: true, tramite: { idFlit: 'FLIT-401', estado: 'Aprobado', flitEstado: null } },
      eliminar: [{ status: 200, body: RESPUESTA_OK() }],
    });
    await item(visor, /^Impuesto · Pago pago_impuesto_2026_dup\.pdf/).click();
    await visor.getByRole('button', { name: 'Eliminar Impuesto · Pago — pago_impuesto_2026_dup.pdf' }).click();
    const panel = visor.getByRole('group', { name: PANEL });
    const motivo = panel.getByLabel('Motivo (obligatorio)');
    await expect(motivo).toHaveAttribute('aria-required', 'true');
    await expect(panel.getByText('Este trámite ya está aprobado o entregado: indica por qué cambias el soporte. No escribas datos personales.')).toBeVisible();
    const confirmar = panel.getByRole('button', { name: 'Sí, confirmar el cambio' });
    await expect(confirmar).toBeDisabled();
    await motivo.fill('   ');
    await expect(confirmar).toBeDisabled();
    await motivo.fill('Soporte equivocado');
    await expect(confirmar).toBeEnabled();
    await confirmar.click();
    await expect(page.getByText(/^Eliminaste «pago_impuesto_2026_dup\.pdf»/)).toBeVisible();
    expect(posts[0].json).toEqual({ motivo: 'Soporte equivocado' });
  });

  test('motivo obligatorio (Entregado): Reemplazar deshabilita confirmar sin motivo y manda `motivo` en el multipart', async ({ page }) => {
    const { visor, posts } = await montar(page, {
      estado: { ...ESTADO_VIVO, motivoObligatorio: true, tramite: { idFlit: 'FLIT-401', estado: 'Entregado', flitEstado: null } },
      reemplazar: [{ status: 200, body: RESPUESTA_OK({ accion: 'reemplazado', soporteVigente: { id: S.soat } }) }],
    });
    await visor.getByRole('button', { name: 'Reemplazar SOAT — soat_poliza.pdf' }).click();
    const panel = visor.getByRole('group', { name: PANEL });
    await panel.locator('input[type="file"]').setInputFiles({ name: 'poliza_nueva.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 demo') });
    const confirmar = panel.getByRole('button', { name: 'Sí, confirmar el cambio' });
    await expect(confirmar).toBeDisabled();
    await panel.getByLabel('Motivo (obligatorio)').fill('Póliza vencida');
    await expect(confirmar).toBeEnabled();
    await confirmar.click();
    await expect(panel).toHaveCount(0);
    expect(posts).toHaveLength(1);
    expect(posts[0].body).toContain('name="motivo"');
    expect(posts[0].body).toContain('Póliza vencida');
  });

  test('motivo NO obligatorio: Reemplazar lo ofrece como «(opcional)», confirma sin escribirlo y no manda el campo', async ({ page }) => {
    const { visor, posts } = await montar(page, { reemplazar: [{ status: 200, body: RESPUESTA_OK({ accion: 'reemplazado', soporteVigente: { id: S.soat } }) }] });
    await visor.getByRole('button', { name: 'Reemplazar SOAT — soat_poliza.pdf' }).click();
    const panel = visor.getByRole('group', { name: PANEL });
    await expect(panel.getByLabel('Motivo (opcional)')).not.toHaveAttribute('aria-required', 'true');
    await expect(panel.getByText('No escribas datos personales.')).toBeVisible();
    await panel.locator('input[type="file"]').setInputFiles({ name: 'poliza_nueva.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 demo') });
    const confirmar = panel.getByRole('button', { name: 'Sí, confirmar el cambio' });
    await expect(confirmar).toBeEnabled();
    await confirmar.click();
    await expect(panel).toHaveCount(0);
    expect(posts[0].body).not.toContain('name="motivo"');
  });

  test('422 `motivo_requerido` (carrera): copy en línea sin texto crudo, el campo pasa a obligatorio y recibe el foco; no se escribió nada', async ({ page }) => {
    const { visor, posts } = await montar(page, { reemplazar: [{ status: 422, body: { error: 'interno motivo', codigo: 'motivo_requerido' } }] });
    await visor.getByRole('button', { name: 'Reemplazar SOAT — soat_poliza.pdf' }).click();
    const panel = visor.getByRole('group', { name: PANEL });
    await panel.locator('input[type="file"]').setInputFiles({ name: 'poliza_nueva.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 demo') });
    await panel.getByRole('button', { name: 'Sí, confirmar el cambio' }).click();
    const alerta = panel.getByRole('alert');
    await expect(alerta).toHaveText('Indica el motivo del cambio: el trámite ya está aprobado o entregado.');
    await expect(alerta).not.toContainText('interno');
    const motivo = panel.getByLabel('Motivo (obligatorio)');
    await expect(motivo).toBeFocused();
    await expect(panel.getByRole('button', { name: 'Sí, confirmar el cambio' })).toBeDisabled();
    // El archivo elegido se conserva.
    await expect(panel.getByText(/poliza_nueva\.pdf · /)).toBeVisible();
    expect(posts).toHaveLength(1);
  });

  test('422 `motivo_requerido` al Eliminar: aparece el campo obligatorio con el foco y el error se limpia al escribir', async ({ page }) => {
    const { visor } = await montar(page, { eliminar: [{ status: 422, body: { error: 'x', codigo: 'motivo_requerido' } }] });
    await item(visor, /^Impuesto · Pago pago_impuesto_2026_dup\.pdf/).click();
    await visor.getByRole('button', { name: 'Eliminar Impuesto · Pago — pago_impuesto_2026_dup.pdf' }).click();
    const panel = visor.getByRole('group', { name: PANEL });
    await expect(panel.getByLabel(/^Motivo/)).toHaveCount(0);
    await panel.getByRole('button', { name: 'Sí, confirmar el cambio' }).click();
    await expect(panel.getByRole('alert')).toHaveText('Indica el motivo del cambio: el trámite ya está aprobado o entregado.');
    const motivo = panel.getByLabel('Motivo (obligatorio)');
    await expect(motivo).toBeFocused();
    await motivo.fill('Duplicado');
    await expect(panel.getByRole('alert')).toHaveCount(0);
  });
});

// ── Re-trabajo del gate QA (PR 2): variantes del panel, estados de la evidencia y Cancelar ─────────────────────────
const LIQ_UNICA = {
  id: ID(4), origen: 'impuesto', tipo: 'recibo_impuesto_sin_marca_agua', nombreArchivo: 'liquidacion_2026.pdf', url: '/x/liq.pdf',
  subidoEn: '2026-11-25T10:00:00.000Z', cambio: cambio({ efectoEliminar: 'pierde_liquidacion' }), heredadoDe: null,
};
const PANEL = '¿Seguro que quieres hacer este cambio?';
const evidenciaDe = (visor: ReturnType<Page['getByRole']>) =>
  visor.getByRole('region', { name: '2 · Evidencia del documento anterior', exact: true });

test.describe('FLITO — Reemplazar o eliminar soportes: variantes y estados (Épica #14783, gate QA)', () => {
  test('Eliminar la única liquidación (`pierde_liquidacion`): copy de la variante con motivo opcional, sin casilla, y su toast', async ({ page }) => {
    const { visor, posts } = await montar(page, {
      soportes: [...SOPORTES, LIQ_UNICA],
      eliminar: [{ status: 200, body: RESPUESTA_OK({ soporteAnteriorId: LIQ_UNICA.id, efectoAplicado: 'pierde_liquidacion' }) }],
    });
    await item(visor, /^Impuesto · Liquidación liquidacion_2026\.pdf/).click();
    await visor.getByRole('button', { name: 'Eliminar Impuesto · Liquidación — liquidacion_2026.pdf' }).click();
    const panel = visor.getByRole('group', { name: PANEL });
    await expect(panel.getByText('Vas a eliminar «liquidacion_2026.pdf», la única liquidación del impuesto. El impuesto sigue en «Solicitado», pero deja de estar marcado como liquidado y pierde el valor liquidado. La liquidación queda como evidencia. Esta acción no se deshace sola.')).toBeVisible();
    await expect(panel.getByLabel('Motivo (opcional)')).toBeVisible();
    await expect(panel.getByRole('checkbox')).toHaveCount(0);
    const confirmar = panel.getByRole('button', { name: 'Sí, confirmar el cambio' });
    await expect(confirmar).toBeEnabled();
    await confirmar.click();
    await expect(page.getByText('Eliminaste «liquidacion_2026.pdf»; quedó como evidencia y el impuesto ya no está marcado como liquidado.')).toBeVisible();
    expect(posts).toHaveLength(1);
    expect(posts[0].url).toContain(`/soportes/${LIQ_UNICA.id}/eliminar`);
    expect(posts[0].json).toEqual({});
  });

  test('P-29 · Reemplazar con `avisoReemplazo = se_reenvia_a_flit`: línea «El nuevo comprobante se enviará a FLIT.», sin casilla; sin el aviso no aparece', async ({ page }) => {
    const soportes = SOPORTES.map((s) => (s.id === S.pago ? { ...s, cambio: { ...s.cambio, avisoReemplazo: 'se_reenvia_a_flit' } } : s));
    const { visor } = await montar(page, { soportes });
    await item(visor, /^Impuesto · Pago pago_impuesto_2026\.pdf/).click();
    await visor.getByRole('button', { name: 'Reemplazar Impuesto · Pago — pago_impuesto_2026.pdf' }).click();
    const panel = visor.getByRole('group', { name: PANEL });
    await expect(panel.getByText('Vas a reemplazar «pago_impuesto_2026.pdf». Deja de ser el soporte y queda como evidencia. El archivo nuevo ocupa su lugar. Esta acción no se deshace sola.')).toBeVisible();
    await expect(panel.getByText('El nuevo comprobante se enviará a FLIT.', { exact: true })).toBeVisible();
    await expect(panel.getByRole('checkbox')).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'Sí, confirmar el cambio' })).toBeEnabled();
    await panel.getByRole('button', { name: 'Cancelar' }).click();
    // El SOAT no trae el aviso: la línea no se pinta.
    await item(visor, /^SOAT soat_poliza\.pdf/).click();
    await visor.getByRole('button', { name: 'Reemplazar SOAT — soat_poliza.pdf' }).click();
    await expect(visor.getByRole('group', { name: PANEL })).toBeVisible();
    await expect(visor.getByText('El nuevo comprobante se enviará a FLIT.')).toHaveCount(0);
  });

  test('Evidencia: esqueleto mientras carga; el error ofrece «Reintentar» (sin el texto del API), vuelve a pedir y se llena; los vigentes siguen usables', async ({ page }) => {
    let soltar!: () => void;
    const puerta = new Promise<void>((r) => { soltar = r; });
    let reintentado = false;
    const { visor, pedidos } = await montar(page, {
      evidencia: async () => {
        if (reintentado) return { status: 200, body: EVIDENCIA };
        await puerta;
        return { status: 500, body: { error: 'boom interno evidencia' } };
      },
    });
    const tarjeta = evidenciaDe(visor);
    await expect(tarjeta.getByRole('status', { name: 'Cargando la evidencia…' })).toBeVisible();
    await expect(visor.getByRole('button', { name: 'Reemplazar SOAT — soat_poliza.pdf' })).toBeVisible();
    soltar();
    const alerta = tarjeta.getByRole('alert');
    await expect(alerta).toContainText('No pudimos cargar la evidencia. Los documentos vigentes no se ven afectados.');
    await expect(alerta).not.toContainText('boom');
    await expect(tarjeta.getByRole('status', { name: 'Cargando la evidencia…' })).toHaveCount(0);
    await expect(visor.getByRole('button', { name: 'Reemplazar SOAT — soat_poliza.pdf' })).toBeEnabled();
    const antes = pedidos.evidencia;
    reintentado = true;
    await alerta.getByRole('button', { name: 'Reintentar' }).click();
    await expect(tarjeta.getByText('pago_impuesto_v1.pdf')).toBeVisible();
    await expect(tarjeta.getByRole('alert')).toHaveCount(0);
    expect(pedidos.evidencia).toBeGreaterThan(antes);
  });

  test('Evidencia vacía: «Todavía no hay un documento anterior» con su línea, sin tabla', async ({ page }) => {
    const { visor } = await montar(page, { evidencia: () => ({ status: 200, body: [] }) });
    const tarjeta = evidenciaDe(visor);
    await expect(tarjeta.getByText('Todavía no hay un documento anterior')).toBeVisible();
    await expect(tarjeta.getByText('Cuando se reemplace o se elimine un soporte, el anterior queda aquí.')).toBeVisible();
    await expect(tarjeta.getByRole('table')).toHaveCount(0);
    await expect(tarjeta.getByRole('button', { name: /^Ver anterior/ })).toHaveCount(0);
  });

  test('Cancelar no cambia nada: Eliminar y Reemplazar (con archivo elegido) se cierran sin POST, sin recargar lista, estado ni evidencia', async ({ page }) => {
    const { visor, posts, pedidos } = await montar(page);
    const tarjeta = evidenciaDe(visor);
    await expect(tarjeta.getByText('pago_impuesto_v1.pdf')).toBeVisible();
    const antes = { ...pedidos };

    await item(visor, /^Impuesto · Pago pago_impuesto_2026_dup\.pdf/).click();
    await visor.getByRole('button', { name: 'Eliminar Impuesto · Pago — pago_impuesto_2026_dup.pdf' }).click();
    const panel = visor.getByRole('group', { name: PANEL });
    await expect(panel).toBeVisible();
    await panel.getByRole('button', { name: 'Cancelar' }).click();
    await expect(panel).toHaveCount(0);
    await expect(visor.getByRole('button', { name: 'Eliminar Impuesto · Pago — pago_impuesto_2026_dup.pdf' })).toBeVisible();

    await visor.getByRole('button', { name: 'Reemplazar Impuesto · Pago — pago_impuesto_2026_dup.pdf' }).click();
    await panel.locator('input[type="file"]').setInputFiles({ name: 'otro_pago.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 demo') });
    await expect(panel.getByText(/otro_pago\.pdf · /)).toBeVisible();
    await panel.getByRole('button', { name: 'Cancelar' }).click();
    await expect(panel).toHaveCount(0);

    // El vigente sigue igual: los cuatro documentos en la lista, la misma evidencia y ningún toast de cambio.
    for (const re of [/^SOAT soat_poliza\.pdf/, /^Impuesto · Pago pago_impuesto_2026\.pdf/, /^Impuesto · Pago pago_impuesto_2026_dup\.pdf/, /FE-DEMO-0001\.pdf/]) {
      await expect(item(visor, re)).toBeEnabled();
    }
    await expect(tarjeta.getByRole('row')).toHaveCount(2);
    await expect(page.getByText(/^(Eliminaste|Reemplazaste) /)).toHaveCount(0);
    await page.waitForTimeout(300);
    expect(posts).toEqual([]);
    expect(pedidos).toEqual(antes);
  });

  test('`periodo_cerrado` en línea con la bolsa y el periodo: sin «Reintentar», sin texto crudo, panel abierto', async ({ page }) => {
    const { visor, posts } = await montar(page, { eliminar: [
      { status: 409, body: { error: 'interno periodo', codigo: 'periodo_cerrado', bolsaNombre: 'Bolsa Norte', periodo: '2026-11' } },
    ] });
    await item(visor, /^Impuesto · Pago pago_impuesto_2026\.pdf/).click();
    await visor.getByRole('button', { name: 'Eliminar Impuesto · Pago — pago_impuesto_2026.pdf' }).click();
    const panel = visor.getByRole('group', { name: PANEL });
    await panel.getByRole('checkbox', { name: 'Entiendo que eliminarlo aquí no lo retira de FLIT y que no tiene reversa.' }).check();
    await panel.getByRole('button', { name: 'Sí, confirmar el cambio' }).click();
    const alerta = panel.getByRole('alert');
    await expect(alerta).toHaveText('No se puede: el periodo 2026-11 de la bolsa «Bolsa Norte» ya está cerrado. Pide a Contabilidad que lo reabra o espera al siguiente periodo.');
    await expect(alerta.getByRole('button')).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'Cancelar' })).toBeEnabled();
    expect(posts).toHaveLength(1);
  });

  test('`soat_otro_abierto` al eliminar la factura del SOAT: copy en línea y «Cerrar» cierra el panel con el foco en «Reemplazar», sin recargar', async ({ page }) => {
    const soportes = SOPORTES.map((s) => (s.id === S.soat ? { ...s, cambio: cambio({ efectoEliminar: 'vuelve_a_solicitado' }) } : s));
    const { visor, pedidos } = await montar(page, { soportes, eliminar: [
      { status: 409, body: { error: 'interno soat', codigo: 'soat_otro_abierto' } },
    ] });
    await expect(evidenciaDe(visor).getByText('pago_impuesto_v1.pdf')).toBeVisible();
    const antes = { ...pedidos };
    await visor.getByRole('button', { name: 'Eliminar SOAT — soat_poliza.pdf' }).click();
    const panel = visor.getByRole('group', { name: PANEL });
    await panel.getByRole('button', { name: 'Sí, confirmar el cambio' }).click();
    const alerta = panel.getByRole('alert');
    await expect(alerta).toContainText('El vehículo ya tiene otro SOAT abierto, así que este no puede volver a «Solicitado». No se eliminó nada; si la factura está mal, reemplázala.');
    await alerta.getByRole('button', { name: 'Cerrar' }).click();
    await expect(panel).toHaveCount(0);
    await expect(visor.getByRole('button', { name: 'Reemplazar SOAT — soat_poliza.pdf' })).toBeFocused();
    expect(pedidos).toEqual(antes);
  });
});

// ── Aviso del valor al reemplazar liquidación/pago/recibo de caja (Épica #14783, decisión 2-dic-2026) ───────────────
test.describe('FLITO — Reemplazar soporte de impuesto: aviso del valor', () => {
  const reemplazarPago = async (page: Page, avisoValor?: Record<string, unknown>) => {
    const { visor } = await montar(page, { reemplazar: [{ status: 200, body: RESPUESTA_OK({
      accion: 'reemplazado', soporteAnteriorId: S.pago, soporteVigente: { id: S.pago, tipo: 'recibo_impuesto', archivo: 'pago_nuevo.pdf' },
      ...(avisoValor ? { avisoValor } : {}),
    }) }] });
    await item(visor, /^Impuesto · Pago pago_impuesto_2026\.pdf/).click();
    await visor.getByRole('button', { name: 'Reemplazar Impuesto · Pago — pago_impuesto_2026.pdf' }).click();
    const panel = visor.getByRole('group', { name: PANEL });
    await panel.locator('input[type="file"]').setInputFiles({ name: 'pago_nuevo.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 demo') });
    await panel.getByRole('button', { name: 'Sí, confirmar el cambio' }).click();
    await expect(visor.getByRole('group', { name: PANEL })).toHaveCount(0);
    return visor;
  };

  test('`diferencia`: aviso persistente en el visor con ambos valores, que se limpia con «Actualizar»', async ({ page }) => {
    const visor = await reemplazarPago(page, { tipo: 'diferencia', documento: 'pago', valorNuevo: 350000, valorContraparte: 360000, contraparte: 'liquidacion' });
    const aviso = visor.locator('[data-aviso-valor="diferencia"]');
    await expect(aviso).toHaveText(/El valor del documento nuevo \(\$\s?350\.000\) no coincide con la liquidación \(\$\s?360\.000\)\. Revisa cuál es el correcto\./);
    await expect(aviso).toHaveAttribute('role', 'status');
    await visor.getByRole('button', { name: 'Actualizar', exact: true }).first().click();
    await expect(visor.locator('[data-aviso-valor]')).toHaveCount(0);
  });

  test('`valor_no_leido`: aviso persistente con su copy', async ({ page }) => {
    const visor = await reemplazarPago(page, { tipo: 'valor_no_leido', documento: 'liquidacion', valorNuevo: null, valorContraparte: 350000, contraparte: 'pago' });
    await expect(visor.locator('[data-aviso-valor="valor_no_leido"]')).toHaveText('No pudimos leer el valor del documento nuevo; revisa que coincida con el pago.');
  });

  test('`actualizado`: toast con el valor y sin aviso persistente', async ({ page }) => {
    const visor = await reemplazarPago(page, { tipo: 'actualizado', documento: 'pago', valorNuevo: 350000, valorContraparte: 350000, contraparte: 'liquidacion' });
    await expect(page.getByText(/el valor quedó en \$\s?350\.000\./)).toBeVisible();
    await expect(visor.locator('[data-aviso-valor]')).toHaveCount(0);
  });

  test('sin `avisoValor`: ni aviso ni frase de valor en el toast', async ({ page }) => {
    const visor = await reemplazarPago(page);
    await expect(page.getByText(/^Reemplazaste «pago_impuesto_2026\.pdf»/)).toBeVisible();
    await expect(page.getByText(/el valor quedó en/)).toHaveCount(0);
    await expect(visor.locator('[data-aviso-valor]')).toHaveCount(0);
  });
});
