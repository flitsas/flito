import type { Locator, Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { funcionesDe, loginAs, OPERACIONES_USER } from '../helpers/auth';
import { correrAxe, esperarSinViolacionesGraves } from '../helpers/axe';

// FLITO — Impuestos · HU #13270: indicador «Comprobante en FLIT 2» (solo lectura) y «Reemplazar
// comprobante» desde el detalle del impuesto. Spec UX: docs/ux/flito-impuestos-envio-flit2-y-reemplazo.md.
// HU #13312: el indicador se generaliza a FLIT 1 (`envioComprobante` con `destino`) y el toast del
// reemplazo lee `envio` (HU #13311). Spec UX: docs/ux/flito-impuestos-envio-comprobante-flit1.md.
// Backend mockeado (`GET /api/flito/impuestos/:id` con `envioComprobante` y `soportes`;
// `POST …/recibos/reemplazar-pago`, HU #13269/#13311), mismo patrón que `flito-impuestos-carga-comprobante`.
//
// `impuestos.recibos.reemplazar` (0220) NO la trae ningún rol, ni admin: por eso no va a
// `FUNCIONES_POR_ROL` (que replica lo que siembra el servidor) y el spec la añade por usuario.

const BASE = {
  tramiteId: 't', vin: 'VIN0000000000000', marca: 'Renault', linea: 'Duster', tipoTramite: 'Traspaso',
  fechaAprobacion: null, fechaCreacion: '2026-09-01T12:00:00Z',
  compradorNombre: 'Ana Pérez', compradorDocumento: '10101010', compradorTipoDocumento: 'CC',
  companiaNombre: 'Concesionario Norte', organismoCodigo: 'STT-MZL', organismoNombre: 'STT Manizales',
  valorLiquidado: 120000, valorPagado: 120000, marcadoPorDiferencia: false, tieneFacturaVenta: true,
  enviadoPorNombre: 'Operaciones E2E', enviadoEn: '2026-09-02T12:00:00Z', pagadoEn: '2026-09-04T12:00:00Z', estancado: false,
  motivoRechazo: null, creadoEn: '2026-09-01T12:00:00Z', gestionOperaciones: false,
  certificacion: null, liquidadoEn: '2026-09-03T12:00:00Z', documentos: 'ambos', analisisEstado: 'completado',
  semaforo: 'verde', motivoSemaforo: null, estado: 'pagado',
};

type Envio = { estado: string; intentos: number; ultimoIntentoEn: string | null; destino?: 'flit1' | 'flit2' } | null;
type Fila = Record<string, unknown> & { id: string; placa: string };
type Soporte = { id: string; tipo: string; nombreArchivo: string; subidoEn: string };

const PAGO: Soporte = { id: 'sp', tipo: 'recibo_impuesto', nombreArchivo: 'pago.pdf', subidoEn: '2026-09-04T12:00:00Z' };
const CAJA: Soporte = { id: 'sc', tipo: 'recibo_caja_impuesto', nombreArchivo: 'caja.pdf', subidoEn: '2026-09-04T12:00:00Z' };
const LIQ: Soporte = { id: 'sl', tipo: 'recibo_impuesto_sin_marca_agua', nombreArchivo: 'liq.pdf', subidoEn: '2026-09-03T12:00:00Z' };
const INTENTO = '2026-10-05T15:32:00Z';

const fila = (id: string, placa: string, extra: Partial<Fila> = {}): Fila => ({ ...BASE, id, idFlit: `FLIT-${id}`, placa, ...extra });

/** Por impuesto: lo que el detalle añade a la fila (envío y soportes). */
const iniciales = (): Record<string, { envio: Envio; soportes: Soporte[] }> => ({
  pe: { envio: { estado: 'pendiente', intentos: 0, ultimoIntentoEn: null }, soportes: [LIQ, PAGO] },
  ee: { envio: { estado: 'en_espera', intentos: 0, ultimoIntentoEn: INTENTO }, soportes: [LIQ, PAGO] },
  en: { envio: { estado: 'enviado', intentos: 1, ultimoIntentoEn: INTENTO }, soportes: [LIQ, PAGO] },
  yg: { envio: { estado: 'ya_cargado_gestor', intentos: 1, ultimoIntentoEn: INTENTO }, soportes: [LIQ, PAGO] },
  er: { envio: { estado: 'error', intentos: 3, ultimoIntentoEn: INTENTO }, soportes: [LIQ, PAGO] },
  sc: { envio: { estado: 'sin_comprobante', intentos: 0, ultimoIntentoEn: null }, soportes: [LIQ] },
  nf: { envio: null, soportes: [LIQ, PAGO] },
  cj: { envio: null, soportes: [LIQ, CAJA] },
  so: { envio: null, soportes: [LIQ] },
  // HU #13312 — trámites de FLIT 1.
  p1: { envio: { destino: 'flit1', estado: 'pendiente', intentos: 1, ultimoIntentoEn: INTENTO }, soportes: [LIQ, PAGO] },
  e1: { envio: { destino: 'flit1', estado: 'enviado', intentos: 1, ultimoIntentoEn: INTENTO }, soportes: [LIQ, PAGO] },
  r1: { envio: { destino: 'flit1', estado: 'error', intentos: 3, ultimoIntentoEn: INTENTO }, soportes: [LIQ, PAGO] },
  s1: { envio: { destino: 'flit1', estado: 'sin_comprobante', intentos: 0, ultimoIntentoEn: null }, soportes: [LIQ] },
  w1: { envio: { destino: 'flit1', estado: 'en_espera', intentos: 0, ultimoIntentoEn: INTENTO }, soportes: [LIQ, PAGO] },
  // Defensivo: el tipo admite `ya_cargado_gestor` con destino FLIT 1 aunque el backend no lo emita.
  // Es el único estado en que la guarda de destino de la línea del gestor decide algo.
  g1: { envio: { destino: 'flit1', estado: 'ya_cargado_gestor', intentos: 1, ultimoIntentoEn: INTENTO }, soportes: [LIQ, PAGO] },
});

const filasIniciales = (): Fila[] => [
  fila('pe', 'PEN001'), fila('ee', 'ESP001'), fila('en', 'ENV001'), fila('yg', 'GES001'), fila('er', 'ERR001'),
  fila('sc', 'SIN001', { documentos: 'liquidacion' }),
  fila('nf', 'NOF001'),
  // Pago solo por recibo de caja: `documentos` dice «ambos», pero no hay `recibo_impuesto` que reemplazar.
  fila('cj', 'CAJ001'),
  fila('so', 'SOL001', { estado: 'solicitado', documentos: 'liquidacion', valorPagado: null, pagadoEn: null }),
  fila('p1', 'UNO001'), fila('e1', 'UNO002'), fila('r1', 'UNO003'),
  fila('s1', 'UNO004', { documentos: 'liquidacion' }), fila('w1', 'UNO005'), fila('g1', 'GES101'),
];

type Respuesta = { status: number; body?: unknown; abortar?: boolean };
const estado = {
  filas: filasIniciales(),
  extra: iniciales(),
  respuesta: { status: 200, body: {} } as Respuesta,
  /** Envío que el detalle devuelve tras un reemplazo con escritura. */
  envioTrasReemplazo: null as Envio | undefined | null,
  /** Mientras sea true el detalle responde 500 (el cliente puede reintentar solo un GET). */
  detalleRoto: false,
  /** Mientras sea true el GET del detalle / el POST del reemplazo no contestan (estado cargando). */
  retenerDetalle: false,
  retenerPost: false,
  detalles: 0,
  listados: 0,
  posts: 0,
  ultimoCuerpo: '',
};

async function mock(page: Page) {
  estado.filas = filasIniciales(); estado.extra = iniciales();
  estado.respuesta = { status: 200, body: {} };
  estado.envioTrasReemplazo = undefined;
  estado.detalleRoto = false; estado.retenerDetalle = false; estado.retenerPost = false; estado.detalles = 0; estado.listados = 0; estado.posts = 0;
  await page.route(/\/api\/flito\/impuestos\/facetas/, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ companias: [], organismos: [] }) }));
  await page.route(/\/api\/flito\/impuestos\?/, (route) => {
    estado.listados += 1;
    return route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ items: estado.filas, total: estado.filas.length, page: 1, pageSize: 50 }),
    });
  });
  await page.route(/\/api\/flito\/impuestos\/[a-z0-9]+\/soportes$/, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route(/\/api\/flito\/impuestos\/[a-z0-9]+\/recibos\/reemplazar-pago$/, async (route) => {
    const id = new URL(route.request().url()).pathname.split('/').at(-3)!;
    estado.posts += 1;
    estado.ultimoCuerpo = route.request().postData() ?? '';
    while (estado.retenerPost) await new Promise((r) => setTimeout(r, 50));
    const r = estado.respuesta;
    if (r.abortar) return route.abort('failed');
    if (r.status === 200 && (r.body as { resultado?: string }).resultado === 'reemplazado' && estado.envioTrasReemplazo !== undefined) {
      estado.extra[id] = { ...estado.extra[id], envio: estado.envioTrasReemplazo };
    }
    return route.fulfill({ status: r.status, contentType: 'application/json', body: JSON.stringify(r.body ?? {}) });
  });
  await page.route(/\/api\/flito\/impuestos\/[a-z0-9]+$/, async (route) => {
    const id = new URL(route.request().url()).pathname.split('/').pop()!;
    const f = estado.filas.find((x) => x.id === id);
    if (!f) return route.fallback();
    estado.detalles += 1;
    while (estado.retenerDetalle) await new Promise((r) => setTimeout(r, 50));
    if (estado.detalleRoto) {
      return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom interno' }) });
    }
    const x = estado.extra[id];
    return route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({
        ...f, direccionComprador: null, soportes: x.soportes,
        envioComprobante: x.envio ? { destino: 'flit2', ...x.envio } : null,
        comparacion: { version: 1, motivo: null, campos: [], resumen: { coinciden: 0, difieren: 0, noVerificables: 0 }, calculadoEn: '2026-09-02T12:05:00Z' },
      }),
    });
  });
}

const CON_REEMPLAZO = { ...OPERACIONES_USER, funciones: [...funcionesDe(OPERACIONES_USER), 'impuestos.recibos.reemplazar'] };

const iniciar = async (page: Page, user = CON_REEMPLAZO) => {
  await loginAs(page, user);
  await mock(page);
  await page.goto('/flito/impuestos');
};

const abrirDetalle = async (page: Page, placa: string) => {
  await page.getByRole('row').filter({ hasText: placa }).getByRole('button', { name: 'Ver', exact: true }).click();
  const detalle = page.getByRole('dialog', { name: `Impuesto · ${placa}` });
  await expect(detalle).toBeVisible();
  // El detalle ya llegó cuando la validación deja de cargar (misma petición).
  await expect(detalle.getByText('Ver soporte')).toBeVisible();
  return detalle;
};

const celda = (detalle: Locator) => detalle.getByTestId('envio-comprobante');
const PDF = { name: 'nuevo-recibo.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') };

const abrirReemplazo = async (page: Page, placa: string) => {
  const detalle = await abrirDetalle(page, placa);
  await detalle.getByRole('button', { name: 'Reemplazar comprobante' }).click();
  const modal = page.getByRole('dialog', { name: `Reemplazar comprobante de pago · ${placa}` });
  await expect(modal).toBeVisible();
  return { detalle, modal };
};
const reemplazarCon = async (modal: Locator) => {
  await modal.locator('input[type="file"]').setInputFiles(PDF);
  await modal.getByRole('button', { name: 'Reemplazar comprobante' }).click();
};

test.describe('FLITO — Impuestos · envío del comprobante a FLIT 2 y reemplazo (HU #13270)', () => {
  test('AC1 · los seis estados del indicador con chip, fecha y ayuda; sin botón de reintentar envío', async ({ page }) => {
    await iniciar(page);
    const casos: Array<{ placa: string; chip: string; fecha: RegExp | null; ayuda: string | null }> = [
      { placa: 'PEN001', chip: 'Pendiente', fecha: null, ayuda: null },
      { placa: 'ESP001', chip: 'En espera de FLIT 2', fecha: /^Último intento: /, ayuda: 'El trámite aún no admite el comprobante en FLIT 2. FLITO lo enviará solo.' },
      { placa: 'ENV001', chip: 'Enviado a FLIT 2', fecha: /^Enviado el /, ayuda: null },
      { placa: 'GES001', chip: 'Ya lo cargó el gestor', fecha: /^Último intento: /, ayuda: null },
      { placa: 'ERR001', chip: 'Error de envío', fecha: /^Último intento: /, ayuda: 'FLITO no pudo enviarlo tras 3 intentos. El motivo quedó registrado; si el archivo estaba mal, reemplázalo.' },
      { placa: 'SIN001', chip: 'Sin comprobante', fecha: null, ayuda: 'Se enviará cuando cargues el comprobante de pago con «Cargar comprobante».' },
    ];
    for (const c of casos) {
      const detalle = await abrirDetalle(page, c.placa);
      const cel = celda(detalle);
      await expect(cel.locator('dt')).toHaveText('Comprobante en FLIT 2');
      await expect(cel).toHaveAttribute('data-destino', 'flit2');
      await expect(cel.locator('dd')).toContainText(c.chip);
      const lineas = await cel.locator('dd p').allInnerTexts();
      const conFecha = lineas.filter((l) => /^(Último intento|Enviado el)/.test(l));
      if (c.fecha) { expect(conFecha).toHaveLength(1); expect(conFecha[0]).toMatch(c.fecha); } else expect(conFecha).toHaveLength(0);
      if (c.ayuda) expect(lineas).toContain(c.ayuda); else expect(lineas.length).toBe(conFecha.length);
      // Solo lectura: nada interactivo en la celda (AC2), ni el número de intentos fuera de `error`.
      await expect(cel.getByRole('button')).toHaveCount(0);
      await expect(cel.getByRole('link')).toHaveCount(0);
      // Va justo después de Soporte.
      const rotulos = await detalle.locator('dl > div > dt').allInnerTexts();
      const i = rotulos.findIndex((r) => /soporte/i.test(r));
      expect(rotulos[i + 1]).toMatch(/comprobante en flit 2/i);
      await page.keyboard.press('Escape');
    }
  });

  test('AC2 · con envioComprobante null la celda no existe y no hay reintentar en ningún lado', async ({ page }) => {
    await iniciar(page);
    const detalle = await abrirDetalle(page, 'NOF001');
    await expect(celda(detalle)).toHaveCount(0);
    await expect(detalle.getByText('Comprobante en FLIT 2')).toHaveCount(0);
    await expect(detalle.getByRole('button', { name: /reintentar env/i })).toHaveCount(0);
  });

  test('AC3 · «Reemplazar comprobante» solo con la función, Pagado y comprobante de pago vigente', async ({ page }) => {
    await iniciar(page);
    let detalle = await abrirDetalle(page, 'ENV001');
    // Apaisado (Épica 14707, UX §10.2): «Ver soporte» en el lateral; el reemplazo, en la fila del bloque Datos.
    await expect(detalle.getByRole('region', { name: 'Estado del impuesto' }).getByRole('button', { name: 'Ver soporte' })).toBeVisible();
    const textos = await detalle.getByRole('group', { name: 'Acciones del impuesto' }).getByRole('button').allInnerTexts();
    expect(textos.map((t) => t.trim())).toEqual(['Reemplazar comprobante']);
    // Secundario: el detalle sigue sin primaria.
    await expect(detalle.getByRole('button', { name: 'Reemplazar comprobante' })).not.toHaveCSS('background-image', /gradient/);
    await page.keyboard.press('Escape');
    // Pagado con recibo de caja y sin recibo_impuesto (documentos «ambos» miente), sin pago, en gestión: no está.
    for (const placa of ['CAJ001', 'SIN001', 'SOL001']) {
      detalle = await abrirDetalle(page, placa);
      await expect(detalle.getByRole('button', { name: 'Reemplazar comprobante' })).toHaveCount(0);
      await page.keyboard.press('Escape');
    }
  });

  test('AC3 · sin la función el botón no está en el DOM', async ({ page }) => {
    await iniciar(page, OPERACIONES_USER);
    const detalle = await abrirDetalle(page, 'ENV001');
    await expect(celda(detalle)).toBeVisible();
    await expect(detalle.getByRole('button', { name: 'Reemplazar comprobante' })).toHaveCount(0);
  });

  test('AC4 · éxito: toast cerrable, el detalle sigue abierto y se recarga con el nuevo estado del envío', async ({ page }) => {
    await iniciar(page);
    const { detalle, modal } = await abrirReemplazo(page, 'ERR001');
    // Aviso de descarte antes del archivo; primaria deshabilitada sin archivo.
    await expect(modal.getByText('El comprobante de pago actual se descarta y queda el nuevo.', { exact: false })).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Reemplazar comprobante' })).toBeDisabled();
    await expect(modal.getByText('Elige el archivo del nuevo comprobante.')).toBeVisible();
    await expect(modal.getByLabel(/Nuevo comprobante de pago/)).toBeAttached();

    estado.respuesta = { status: 200, body: { resultado: 'reemplazado', soporteId: 'nuevo', soportesDescartados: ['sp'], envio: { destino: 'flit2', reenviado: true } } };
    estado.envioTrasReemplazo = { estado: 'pendiente', intentos: 0, ultimoIntentoEn: null };
    const antes = { detalles: estado.detalles, listados: estado.listados };
    await reemplazarCon(modal);

    await expect(modal).toHaveCount(0);
    const toast = page.getByRole('status').filter({ hasText: 'Comprobante reemplazado. FLITO enviará el nuevo a FLIT 2.' });
    await expect(toast).toBeVisible();
    await expect(detalle).toBeVisible();
    await expect(celda(detalle).locator('dd')).toContainText('Pendiente');
    expect(estado.detalles).toBeGreaterThan(antes.detalles);
    await expect.poll(() => estado.listados).toBeGreaterThan(antes.listados);
    expect(estado.posts).toBe(1);
    // Cerrable.
    await toast.getByRole('button').first().click();
    await expect(toast).toHaveCount(0);
  });

  // Épica #14783: la ruta heredada también lleva la regla del valor (`avisoValor`).
  const REEMPLAZADO = { resultado: 'reemplazado', soporteId: 'nuevo', soportesDescartados: ['sp'], envio: { destino: 'flit2', reenviado: true } };
  const reemplazarConAviso = async (page: Page, avisoValor?: unknown) => {
    await iniciar(page);
    const { detalle, modal } = await abrirReemplazo(page, 'ERR001');
    estado.respuesta = { status: 200, body: { ...REEMPLAZADO, ...(avisoValor ? { avisoValor } : {}) } };
    await reemplazarCon(modal);
    await expect(modal).toHaveCount(0);
    return detalle;
  };
  test('Épica #14783 · diferencia: aviso persistente con ambos valores tras cerrar el modal', async ({ page }) => {
    const detalle = await reemplazarConAviso(page, { tipo: 'diferencia', documento: 'comprobante_pago', valorNuevo: 150000, valorContraparte: 120000, contraparte: 'liquidacion' });
    const aviso = detalle.locator('[data-aviso-valor="diferencia"]');
    await expect(aviso).toBeVisible();
    await expect(aviso).toHaveAttribute('role', 'status');
    await expect(aviso).toContainText('no coincide con la liquidación');
    await expect(aviso).toContainText(/150\.000/);
    await expect(aviso).toContainText(/120\.000/);
  });
  test('Épica #14783 · valor_no_leido: aviso persistente de revisión', async ({ page }) => {
    const detalle = await reemplazarConAviso(page, { tipo: 'valor_no_leido', documento: 'comprobante_pago', valorNuevo: null, valorContraparte: 120000, contraparte: 'liquidacion' });
    await expect(detalle.locator('[data-aviso-valor="valor_no_leido"]')).toContainText('No pudimos leer el valor del documento nuevo');
  });
  test('Épica #14783 · actualizado: toast con el valor y sin aviso persistente', async ({ page }) => {
    const detalle = await reemplazarConAviso(page, { tipo: 'actualizado', documento: 'comprobante_pago', valorNuevo: 150000, valorContraparte: 150000, contraparte: 'liquidacion' });
    await expect(page.getByRole('status').filter({ hasText: /el valor quedó en .*150\.000/ })).toBeVisible();
    await expect(detalle.locator('[data-aviso-valor]')).toHaveCount(0);
  });
  test('Épica #14783 · sin avisoValor: nada nuevo', async ({ page }) => {
    const detalle = await reemplazarConAviso(page);
    await expect(page.getByRole('status').filter({ hasText: 'Comprobante reemplazado. FLITO enviará el nuevo a FLIT 2.' })).toBeVisible();
    await expect(page.getByText('el valor quedó en')).toHaveCount(0);
    await expect(detalle.locator('[data-aviso-valor]')).toHaveCount(0);
  });

  test('AC4 · variantes del toast según envio FLIT 2 (sin reenvío), idénticas a #13270', async ({ page }) => {
    await iniciar(page);
    const variantes: Array<[string, string]> = [
      ['ya_cargado_gestor', 'Comprobante reemplazado en FLITO. No se envía a FLIT 2: el gestor ya cargó el suyo allá.'],
      ['sin_envio_previo', 'Comprobante reemplazado en FLITO. No se envía a FLIT 2 porque el impuesto se pagó antes del envío automático.'],
    ];
    for (const [motivo, copy] of variantes) {
      const { modal } = await abrirReemplazo(page, 'NOF001');
      estado.respuesta = { status: 200, body: { resultado: 'reemplazado', soporteId: 'n', soportesDescartados: ['sp'], envio: { destino: 'flit2', reenviado: false, motivo } } };
      await reemplazarCon(modal);
      await expect(page.getByRole('status').filter({ hasText: copy })).toBeVisible();
      await page.keyboard.press('Escape');
    }
  });

  test('AC5 · rechazo por placa: copy de negocio, sin el detalle crudo, el anterior sigue vigente', async ({ page }) => {
    await iniciar(page);
    const { detalle, modal } = await abrirReemplazo(page, 'ENV001');
    estado.respuesta = { status: 200, body: { resultado: 'placa_no_coincide', detalle: '' } };
    await reemplazarCon(modal);
    await expect(modal.getByRole('status')).toContainText('No se reemplazó');
    await expect(modal.getByRole('status')).toContainText('El comprobante es de otro vehículo');
    await expect(modal.getByRole('status')).toContainText('El comprobante anterior sigue vigente.');
    await expect(modal.getByRole('button', { name: 'Elegir otro archivo' })).toBeFocused();
    await modal.getByText('Cerrar', { exact: true }).click();
    // No hubo escritura: el indicador sigue igual.
    await expect(celda(detalle).locator('dd')).toContainText('Enviado a FLIT 2');
  });

  test('AC5 · errores 409/403/red con copy de negocio, nunca el mensaje crudo del API', async ({ page }) => {
    await iniciar(page);
    const casos: Array<[Respuesta, string, string]> = [
      [{ status: 409, body: { error: 'RAW sin vigente', codigo: 'sin_comprobante_vigente' } },
        'Este impuesto no tiene un comprobante de pago que reemplazar. Cárgalo con «Cargar comprobante».', 'Cerrar'],
      [{ status: 403, body: { error: 'RAW forbidden' } },
        'Tu usuario no tiene la función para reemplazar comprobantes. Pídela al administrador.', 'Cerrar'],
      // Épica #14783 (2-dic-2026): el 409 `TRAMITE_NO_VIVO` ya solo aplica a un registro descartado, no al estado del trámite.
      [{ status: 409, body: { error: 'RAW tramite no vivo', codigo: 'TRAMITE_NO_VIVO' } },
        'Este comprobante ya no se puede cambiar porque el registro se descartó.', 'Cerrar'],
      [{ status: 400, body: { error: 'RAW multer', codigo: 'archivo_invalido' } },
        'El archivo debe ser PDF, JPG o PNG de máximo 15 MB. Elige otro archivo.', 'Elegir otro'],
      [{ status: 0, abortar: true }, 'No se pudo completar el reemplazo. Revisa tu conexión y reintenta.', 'Reintentar'],
    ];
    for (const [r, copy, boton] of casos) {
      const { modal } = await abrirReemplazo(page, 'ENV001');
      estado.respuesta = r;
      await reemplazarCon(modal);
      await expect(modal.getByRole('alert')).toHaveText(copy);
      await expect(modal.getByText('El comprobante anterior sigue vigente.')).toBeVisible();
      await expect(modal.getByText(/RAW/)).toHaveCount(0);
      // La primaria del desenlace recibe el foco (la X del modal también se llama «Cerrar»).
      await expect(page.locator(':focus')).toHaveText(boton);
      if (boton === 'Reintentar') {
        await modal.getByRole('button', { name: 'Reintentar' }).click();
        // Conserva el archivo.
        await expect(modal.getByText('nuevo-recibo.pdf', { exact: false })).toBeVisible();
        await modal.getByRole('button', { name: 'Cancelar' }).click();
      } else if (boton === 'Elegir otro') {
        await modal.getByRole('button', { name: 'Elegir otro' }).click();
        await modal.getByRole('button', { name: 'Cancelar' }).click();
      } else {
        await page.locator(':focus').click();
      }
      await expect(modal).toHaveCount(0);
      await page.keyboard.press('Escape');
    }
  });

  test('Épica #14783 · motivo opcional en la ventana: se ofrece como «(opcional)» y viaja en el multipart solo si se escribe', async ({ page }) => {
    await iniciar(page);
    const { modal } = await abrirReemplazo(page, 'ENV001');
    await expect(modal.getByLabel('Motivo (opcional)')).toBeVisible();
    await expect(modal.getByText('No escribas datos personales.')).toBeVisible();
    estado.respuesta = { status: 200, body: { resultado: 'reemplazado', soporteId: 'nuevo', soportesDescartados: ['sp'], envio: { destino: 'flit2', reenviado: true } } };
    await modal.getByLabel('Motivo (opcional)').fill('Recibo ilegible');
    await reemplazarCon(modal);
    await expect(modal).toHaveCount(0);
    expect(estado.ultimoCuerpo).toContain('name="motivo"');
    expect(estado.ultimoCuerpo).toContain('Recibo ilegible');
  });

  test('Épica #14783 · 422 `motivo_requerido`: la etiqueta pasa a «obligatorio», error en línea, foco al campo, la ventana NO se cierra y el motivo desbloquea el envío', async ({ page }) => {
    await iniciar(page);
    const { modal } = await abrirReemplazo(page, 'ENV001');
    estado.respuesta = { status: 422, body: { error: 'RAW motivo', codigo: 'motivo_requerido' } };
    await reemplazarCon(modal);
    await expect(modal).toBeVisible();
    const motivo = modal.getByLabel('Motivo (obligatorio)');
    await expect(motivo).toBeFocused();
    await expect(modal.getByRole('alert')).toHaveText('Indica el motivo del cambio: el trámite ya está aprobado o entregado.');
    await expect(modal.getByText(/RAW/)).toHaveCount(0);
    // El archivo se conserva y, sin motivo, la primaria queda deshabilitada.
    await expect(modal.getByText('nuevo-recibo.pdf', { exact: false })).toBeVisible();
    const primaria = modal.getByRole('button', { name: 'Reemplazar comprobante' });
    await expect(primaria).toBeDisabled();
    await motivo.fill('Soporte equivocado');
    await expect(primaria).toBeEnabled();
    estado.respuesta = { status: 200, body: { resultado: 'reemplazado', soporteId: 'nuevo', soportesDescartados: ['sp'], envio: { destino: 'flit2', reenviado: true } } };
    await primaria.click();
    await expect(modal).toHaveCount(0);
    expect(estado.ultimoCuerpo).toContain('Soporte equivocado');
  });

  test('Épica #14783 · Reversar con 403: copy genérico de permiso, sin hablar de cambiar soportes ni del error crudo', async ({ page }) => {
    await iniciar(page);
    await page.route(/\/api\/flito\/impuestos\/[a-z0-9]+\/soportes\/cambio$/, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
        contexto: 'impuesto', vivo: true, motivoNoVivo: null, tramite: null, tramitesTotal: 1, tramitesEnCurso: 1, reversa: [],
      }) }));
    let reversas = 0;
    await page.route(/\/api\/flito\/impuestos\/[a-z0-9]+\/reversar$/, (route) => {
      reversas += 1;
      return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'RAW forbidden reversa' }) });
    });
    const detalle = await abrirDetalle(page, 'ENV001');
    await detalle.getByRole('button', { name: 'Reversar', exact: true }).click();
    await detalle.getByRole('button', { name: 'Confirmar' }).click();
    await expect(detalle.getByText('Tu usuario no tiene permiso para reversar. Pídelo al administrador.')).toBeVisible();
    expect(reversas).toBe(1);
    await expect(detalle.getByText(/cambiar soportes|RAW/)).toHaveCount(0);
  });

  test('Épica #14783 · «Ver soporte» del impuesto abre el visor en modo gestión: franja «Impuesto · placa», acciones y evidencia; pide /impuestos/:id/soportes/cambio', async ({ page }) => {
    await iniciar(page, { ...CON_REEMPLAZO, funciones: [...CON_REEMPLAZO.funciones, 'tramites.soportes.cambiar'] });
    const cambio = { cambiable: true, motivoNoCambiable: null, eliminable: true, motivoNoEliminable: null, efectoEliminar: null,
      advertenciasEliminar: [], quedaVigente: null, avisoReemplazo: null, devolucionBolsa: null, anteriores: 0 };
    await page.route(/\/api\/flito\/impuestos\/[a-z0-9]+\/soportes$/, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([
        { id: 'sp', origen: 'impuesto', tipo: 'recibo_impuesto', nombreArchivo: 'pago.pdf', url: '/x/pago.pdf', subidoEn: '2026-09-04T12:00:00Z', cambio, heredadoDe: null },
      ]) }));
    const pedidosCambio: string[] = [];
    await page.route(/\/api\/flito\/impuestos\/[a-z0-9]+\/soportes\/cambio$/, (route) => {
      pedidosCambio.push(new URL(route.request().url()).pathname);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
        contexto: 'impuesto', vivo: true, motivoNoVivo: null, tramite: null, tramitesTotal: 2, tramitesEnCurso: 1, reversa: [],
      }) });
    });
    await page.route(/\/api\/flito\/impuestos\/[a-z0-9]+\/soportes\/evidencia$/, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
    await page.route(/\/x\//, (route) => route.fulfill({ status: 404, body: '' }));
    const detalle = await abrirDetalle(page, 'ENV001');
    await detalle.getByRole('region', { name: 'Estado del impuesto' }).getByRole('button', { name: 'Ver soporte' }).click();
    const visor = page.getByRole('dialog', { name: 'Documentos de Impuesto ENV001' });
    await expect(visor.getByText('Impuesto · ENV001', { exact: true })).toBeVisible();
    await expect(visor.getByText('Usado en 2 trámites; 1 en curso.')).toBeVisible();
    await expect(visor.getByRole('button', { name: 'Reemplazar Impuesto · Pago — pago.pdf' })).toBeVisible();
    await expect(visor.getByRole('button', { name: 'Eliminar Impuesto · Pago — pago.pdf' })).toBeVisible();
    await expect(visor.getByText('2 · Evidencia del documento anterior')).toBeVisible();
    await expect.poll(() => pedidosCambio.length).toBeGreaterThanOrEqual(1);
    expect(new Set(pedidosCambio)).toEqual(new Set(['/api/flito/impuestos/en/soportes/cambio']));
  });

  test('Épica #14783 · Reversar el impuesto con el comprobante ya en FLIT: advertencia de retiro, bloque y casilla; «Confirmar» se habilita al marcarla, sin motivo; el POST lleva confirmarIrreversible', async ({ page }) => {
    await iniciar(page);
    await page.route(/\/api\/flito\/impuestos\/[a-z0-9]+\/soportes\/cambio$/, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
        contexto: 'impuesto', vivo: true, motivoNoVivo: null, tramite: null, tramitesTotal: 1, tramitesEnCurso: 1,
        reversa: [
          { destino: 'pendiente', soportes: [{ id: 'sp', tipo: 'recibo_impuesto', nombreArchivo: 'pago.pdf' }], comprobanteEnviadoAFlit: true },
          { destino: 'solicitado', soportes: [
            { id: 'sp', tipo: 'recibo_impuesto', nombreArchivo: 'pago.pdf' }, { id: 'sc', tipo: 'recibo_caja_impuesto', nombreArchivo: 'caja.pdf' },
          ], comprobanteEnviadoAFlit: false },
          { destino: 'con_novedad', soportes: [], comprobanteEnviadoAFlit: false },
        ],
      }) }));
    const cuerpos: unknown[] = [];
    await page.route(/\/api\/flito\/impuestos\/[a-z0-9]+\/reversar$/, (route) => {
      cuerpos.push(route.request().postDataJSON());
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });
    const detalle = await abrirDetalle(page, 'ENV001');
    await detalle.getByRole('button', { name: 'Reversar', exact: true }).click();
    await expect(detalle.getByText('Al reversar a «Pendiente», el comprobante de pago vigente deja de ser soporte y queda como evidencia en «Ver soporte».')).toBeVisible();
    await expect(detalle.getByText('El comprobante de pago ya se envió a FLIT.')).toBeVisible();
    await expect(detalle.getByText('Reversar aquí no lo retira de FLIT y no se puede deshacer.')).toBeVisible();
    const casilla = detalle.getByRole('checkbox', { name: 'Entiendo que este cambio no lo retira de FLIT y no se puede deshacer.' });
    await expect(casilla).not.toBeChecked();
    const confirmar = detalle.getByRole('button', { name: 'Confirmar' });
    await expect(confirmar).toBeDisabled();

    // Solicitado retira pago y recibo de caja, pero no salió a FLIT: otra variante del aviso y sin bloque.
    const destino = detalle.getByLabel('Estado destino');
    await destino.selectOption({ label: 'Solicitado' });
    await expect(detalle.getByText('Al reversar a «Solicitado», el comprobante de pago y el recibo de caja vigentes dejan de ser soporte y quedan como evidencia en «Ver soporte».')).toBeVisible();
    await expect(detalle.getByText('El comprobante de pago ya se envió a FLIT.')).toHaveCount(0);
    await expect(confirmar).toBeEnabled();
    // Con novedad no retira nada: sin aviso.
    await destino.selectOption({ label: 'Con novedad' });
    await expect(detalle.getByText(/Al reversar a «/)).toHaveCount(0);

    // Volver a Pendiente: la casilla nace otra vez sin marcar; marcarla habilita «Confirmar» con el motivo vacío.
    await destino.selectOption({ label: 'Pendiente' });
    await expect(casilla).not.toBeChecked();
    await expect(confirmar).toBeDisabled();
    await casilla.check();
    await expect(detalle.getByLabel('Motivo (opcional)')).toHaveValue('');
    await expect(confirmar).toBeEnabled();
    await confirmar.click();
    await expect(page.getByText(/se reversó a Pendiente; el comprobante quedó como evidencia\./)).toBeVisible();
    expect(cuerpos).toEqual([{ estadoDestino: 'pendiente', motivo: '', confirmarIrreversible: true }]);
  });

  test('AC6 · error al cargar el detalle: la celda ofrece «Reintentar» y se recupera', async ({ page }) => {
    await iniciar(page);
    estado.detalleRoto = true;
    await page.getByRole('row').filter({ hasText: 'ERR001' }).getByRole('button', { name: 'Ver', exact: true }).click();
    const detalle = page.getByRole('dialog', { name: 'Impuesto · ERR001' });
    const cel = celda(detalle);
    // HU #13312: en la primera carga el destino aún no se conoce → rótulo y copy neutros.
    await expect(cel.locator('dt')).toHaveText('Envío del comprobante');
    await expect(cel).not.toHaveAttribute('data-destino');
    await expect(cel).toContainText('No se pudo consultar el envío del comprobante.');
    await expect(cel).not.toContainText('boom');
    estado.detalleRoto = false;
    await cel.getByRole('button', { name: 'Reintentar' }).click();
    await expect(cel.locator('dd')).toContainText('Error de envío');
  });

  test('AC6 · cargando: la celda muestra el esqueleto con aria-busy hasta que llega el detalle', async ({ page }) => {
    await iniciar(page);
    estado.retenerDetalle = true;
    await page.getByRole('row').filter({ hasText: 'ENV001' }).getByRole('button', { name: 'Ver', exact: true }).click();
    const detalle = page.getByRole('dialog', { name: 'Impuesto · ENV001' });
    const cel = celda(detalle);
    await expect(cel.locator('dt')).toHaveText('Envío del comprobante');
    await expect(cel.locator('dd[aria-busy="true"]')).toBeVisible();
    await expect(cel).not.toContainText('Enviado a FLIT 2');
    estado.retenerDetalle = false;
    await expect(cel.locator('dd')).toContainText('Enviado a FLIT 2');
    await expect(cel.locator('dd[aria-busy="true"]')).toHaveCount(0);
  });

  test('AC6 · cargando del reemplazo: primaria en progreso, controles bloqueados y el diálogo no se cierra', async ({ page }) => {
    await iniciar(page);
    const { modal } = await abrirReemplazo(page, 'ENV001');
    estado.retenerPost = true;
    estado.respuesta = { status: 200, body: { resultado: 'reemplazado', soporteId: 'n', soportesDescartados: ['sp'], envio: { destino: 'flit2', reenviado: true } } };
    await reemplazarCon(modal);
    await expect(modal.getByRole('button', { name: 'Validando el comprobante…' })).toBeDisabled();
    await expect(modal.getByRole('button', { name: 'Cancelar' })).toBeDisabled();
    await expect(modal.locator('[aria-busy="true"]')).toHaveCount(1);
    // Ni Escape ni la X cierran mientras la petición está en vuelo.
    await page.keyboard.press('Escape');
    await expect(modal).toBeVisible();
    expect(estado.posts).toBe(1);
    estado.retenerPost = false;
    await expect(modal).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: 'Comprobante reemplazado. FLITO enviará el nuevo a FLIT 2.' })).toBeVisible();
  });

  test('AC6 · a 360 px la celda y el diálogo de reemplazo no desbordan', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await iniciar(page);
    // OJO: con CUALQUIER modal abierto a <=375 px el documento ya desborda ~78 px por los iconos del
    // header del shell (`div.flex.items-center.gap-1 sm:gap-2`), con o sin esta HU (medido en SOL001
    // sin la celda). Por eso no se aserta el scrollWidth global con el modal abierto: se mide la
    // celda y el diálogo por dentro y contra el viewport.
    const detalle = await abrirDetalle(page, 'ENV001');
    const cel = celda(detalle);
    await expect(cel.locator('dd')).toContainText('Enviado a FLIT 2');
    const dentro = async (loc: Locator) => {
      expect(await loc.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      const b = await loc.boundingBox();
      expect(b).not.toBeNull();
      expect(b!.x).toBeGreaterThanOrEqual(0);
      expect(b!.x + b!.width).toBeLessThanOrEqual(360);
    };
    await dentro(cel);
    await dentro(detalle);
    const boton = detalle.getByRole('button', { name: 'Reemplazar comprobante' });
    await dentro(boton);
    await boton.click();
    const modal = page.getByRole('dialog', { name: 'Reemplazar comprobante de pago · ENV001' });
    await expect(modal).toBeVisible();
    await modal.locator('input[type="file"]').setInputFiles({ ...PDF, name: `comprobante-${'muy-largo-'.repeat(12)}.pdf` });
    await dentro(modal);
    const primaria = modal.getByRole('button', { name: 'Reemplazar comprobante' });
    await expect(primaria).toBeEnabled();
    await dentro(primaria);
  });

  test('a11y · axe sin violaciones graves en el detalle y el diálogo (requiere QA_AXE_CDN/QA_AXE_PATH)', async ({ page }) => {
    test.skip(!process.env.QA_AXE_CDN && !process.env.QA_AXE_PATH, 'axe no está instalado: correr con QA_AXE_CDN=1');
    await iniciar(page);
    const { modal } = await abrirReemplazo(page, 'ERR001');
    await expect(modal).toBeVisible();
    // Acotado a los diálogos (el detalle y el de reemplazo), que es lo que este test audita. Sobre el
    // documento entero, axe medía también la cola que queda DETRÁS del modal, desplazada por el clic
    // en «Ver», y sus botones salían «parcialmente tapados» por la barra superior fija: un falso
    // `target-size` que dependía de la altura de las filas, no del diálogo (Épica #14560). La cola
    // tiene su propio axe en `flito-impuestos-fases-a11y`.
    esperarSinViolacionesGraves(await correrAxe(page, '[role="dialog"]'), 'reemplazo de comprobante');
  });
});

test.describe('FLITO — Impuestos · envío del comprobante a FLIT 1 (HU #13312)', () => {
  /** Chip + líneas de la celda (fecha y ayuda), para asertar el copy exacto de la spec. */
  const leer = async (detalle: Locator) => {
    const cel = celda(detalle);
    await expect(cel.locator('dd[aria-busy="true"]')).toHaveCount(0);
    return { cel, lineas: await cel.locator('dd p').allInnerTexts() };
  };

  test('AC1 · enviado: «Comprobante en FLIT 1», chip «Enviado a FLIT 1» y fecha; sin FLIT 2 en la celda', async ({ page }) => {
    await iniciar(page);
    const { cel, lineas } = await leer(await abrirDetalle(page, 'UNO002'));
    await expect(cel).toHaveAttribute('data-destino', 'flit1');
    await expect(cel.locator('dt')).toHaveText('Comprobante en FLIT 1');
    await expect(cel.locator('dd')).toContainText('Enviado a FLIT 1');
    expect(lineas).toHaveLength(1);
    expect(lineas[0]).toMatch(/^Enviado el \S/);
    await expect(cel).not.toContainText('FLIT 2');
    await expect(cel.getByRole('button')).toHaveCount(0);
  });

  test('AC2 · error: chip, último intento y ayuda que nombra FLIT 1 y ofrece reemplazar', async ({ page }) => {
    await iniciar(page);
    const { cel, lineas } = await leer(await abrirDetalle(page, 'UNO003'));
    await expect(cel.locator('dd')).toContainText('Error de envío');
    expect(lineas[0]).toMatch(/^Último intento: /);
    expect(lineas).toContain('FLITO no pudo enviarlo a FLIT 1 tras 3 intentos. El motivo quedó registrado; si el archivo estaba mal, reemplázalo.');
    await expect(cel).not.toContainText('FLIT 2');
  });

  test('AC3 · pendiente y sin comprobante con la ayuda de FLIT 1; estado ajeno a FLIT 1 cae al chip neutro', async ({ page }) => {
    await iniciar(page);
    let r = await leer(await abrirDetalle(page, 'UNO001'));
    await expect(r.cel.locator('dd')).toContainText('Pendiente');
    expect(r.lineas).toEqual([expect.stringMatching(/^Último intento: /), 'FLITO lo enviará solo a FLIT 1; no tienes que hacer nada.']);
    await page.keyboard.press('Escape');
    r = await leer(await abrirDetalle(page, 'UNO004'));
    await expect(r.cel.locator('dd')).toContainText('Sin comprobante');
    expect(r.lineas).toEqual(['Se enviará a FLIT 1 cuando cargues el comprobante de pago con «Cargar comprobante».']);
    await page.keyboard.press('Escape');
    // `en_espera` no existe en FLIT 1: nunca «En espera de FLIT 2» bajo un rótulo FLIT 1.
    r = await leer(await abrirDetalle(page, 'UNO005'));
    await expect(r.cel.locator('dt')).toHaveText('Comprobante en FLIT 1');
    await expect(r.cel.locator('dd')).toContainText('Estado desconocido');
    expect(r.lineas).toEqual([]);
    await expect(r.cel).not.toContainText('FLIT 2');
  });

  test('AC5 · sin envío (envioComprobante null) no hay celda ni rótulo de FLIT 1', async ({ page }) => {
    await iniciar(page);
    const detalle = await abrirDetalle(page, 'NOF001');
    await expect(celda(detalle)).toHaveCount(0);
    await expect(detalle.getByText('Comprobante en FLIT 1')).toHaveCount(0);
  });

  test('AC6 · tras un reemplazo en FLIT 1, el cargando y el error del refresco nombran FLIT 1', async ({ page }) => {
    await iniciar(page);
    const { detalle, modal } = await abrirReemplazo(page, 'UNO003');
    estado.respuesta = { status: 200, body: { resultado: 'reemplazado', soporteId: 'n', soportesDescartados: ['sp'], envio: { destino: 'flit1', reenviado: true } } };
    estado.retenerDetalle = true;
    estado.detalleRoto = true;
    await reemplazarCon(modal);
    await expect(modal).toHaveCount(0);
    const cel = celda(detalle);
    await expect(cel.locator('dd[aria-busy="true"]')).toBeVisible();
    await expect(cel.locator('dt')).toHaveText('Comprobante en FLIT 1');
    estado.retenerDetalle = false;
    await expect(cel).toContainText('No se pudo consultar el envío a FLIT 1.');
    await expect(cel.locator('dt')).toHaveText('Comprobante en FLIT 1');
    estado.detalleRoto = false;
    await cel.getByRole('button', { name: 'Reintentar' }).click();
    await expect(cel.locator('dd')).toContainText('Error de envío');
  });

  test('AC7 · toast del reemplazo por cada combinación de envio; nunca «no es de FLIT 2»', async ({ page }) => {
    await iniciar(page);
    const variantes: Array<[unknown, string]> = [
      [{ destino: 'flit1', reenviado: true }, 'Comprobante reemplazado. FLITO enviará el nuevo a FLIT 1.'],
      [{ destino: 'flit1', reenviado: false, motivo: 'sin_envio_previo' },
        'Comprobante reemplazado en FLITO. No se envía a FLIT 1 porque el impuesto se pagó antes del envío automático.'],
      [{ destino: 'flit1', reenviado: false, motivo: 'ya_cargado_gestor' }, 'Comprobante reemplazado en FLITO. No se envía a FLIT 1.'],
      [{ destino: null, reenviado: false, motivo: 'no_aplica' },
        'Comprobante reemplazado. Este trámite no envía el comprobante a otro sistema: queda solo en FLITO.'],
      [undefined, 'Comprobante reemplazado.'],
    ];
    for (const [envio, copy] of variantes) {
      const { modal } = await abrirReemplazo(page, 'UNO002');
      // `envioFlit2` viejo con `no_flit2` sigue en el contrato: la UI ya no lo lee.
      estado.respuesta = { status: 200, body: { resultado: 'reemplazado', soporteId: 'n', soportesDescartados: ['sp'], envioFlit2: { reenviado: false, motivo: 'no_flit2' }, envio } };
      await reemplazarCon(modal);
      // Texto exacto: el respaldo «Comprobante reemplazado.» es prefijo de los demás.
      await expect(page.getByRole('status').getByText(copy, { exact: true })).toBeVisible();
      await expect(page.getByText(/no es de FLIT 2/)).toHaveCount(0);
      await page.keyboard.press('Escape');
    }
  });

  test('AC7 · en FLIT 1 el diálogo de reemplazo nunca muestra la línea del gestor', async ({ page }) => {
    await iniciar(page);
    const LINEA = 'El gestor ya cargó su comprobante en FLIT 2';
    // Control positivo: con destino FLIT 2 y `ya_cargado_gestor` la línea sí aparece.
    const flit2 = await abrirReemplazo(page, 'GES001');
    await expect(flit2.modal.getByText(LINEA, { exact: false })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(flit2.modal).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(flit2.detalle).toHaveCount(0);
    // Mismo estado con destino FLIT 1: solo la guarda de destino evita la línea.
    const { modal } = await abrirReemplazo(page, 'GES101');
    await expect(modal.getByText(LINEA, { exact: false })).toHaveCount(0);
  });

  test('AC8 · a 360 px la celda FLIT 1 con la ayuda más larga envuelve sin desbordar', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await iniciar(page);
    // Mismo criterio que el AC6 de #13270: el shell ya desborda con un modal abierto a <=375 px; se
    // mide la celda y el diálogo por dentro y contra el viewport.
    const detalle = await abrirDetalle(page, 'UNO003');
    const { cel } = await leer(detalle);
    for (const loc of [cel, cel.locator('dd p').last(), detalle]) {
      expect(await loc.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      const b = await loc.boundingBox();
      expect(b).not.toBeNull();
      expect(b!.x).toBeGreaterThanOrEqual(0);
      expect(b!.x + b!.width).toBeLessThanOrEqual(360);
    }
  });
});
