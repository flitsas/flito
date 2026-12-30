// Épica #15147 (ADR-0066, PR 3/3) — Comprobantes desde Outlook: página de conexión y delta de la cola.
// Backend mockeado (no hay Entra en local). Un test por comportamiento; el mutante que cada aserto mata va en su comentario.
import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { loginAs, ADMIN_USER } from '../helpers/auth';

const RUTA = '/flito/comprobantes/outlook';
const FUNCIONES = [
  'comprobantes.cola.ver', 'comprobantes.comprobante.ver', 'comprobantes.lote.cargar',
  'outlook_ingesta.conexion.ver', 'outlook_ingesta.conexion.conectar', 'outlook_ingesta.conexion.desconectar',
  'outlook_ingesta.conexion.editar_propia',
];
const ENTORNO_OK = { configurado: true, entornoCompleto: true, ingestaActiva: true, conectable: true };
const CLIENT_ID = '11111111-2222-3333-4444-555555555555';
const TENANT_ID = 'contoso.onmicrosoft.com';
const configGlobal = (extra: Record<string, unknown> = {}) => ({
  clientId: CLIENT_ID, tenantId: TENANT_ID, ingestaActiva: true, entornoCompleto: true, conexionesConAutorizacion: 0,
  actualizadoEn: '2026-12-17T10:00:00.000Z', actualizadoPorId: 1, ...extra,
});
const URL_SALTO = 'https://api.flito.example/api/flito/outlook/oauth/arrancar';

const conexion = (extra: Record<string, unknown> = {}) => ({
  id: 'c1', estado: 'activa', mailbox: 'ana.demo@example.com', intervaloMinutos: 15, historicoDesde: '2026-12-10T00:00:00.000Z',
  ultimaLecturaEn: new Date(Date.now() - 12 * 60_000).toISOString(), ultimoErrorCodigo: null, conectadoEn: '2026-12-17T00:00:00.000Z',
  actualizadoEn: '2026-12-17T00:00:00.000Z', ...extra,
});
const remitentes = (...p: string[]) => ({ remitentes: p.map((patron, i) => ({ id: `r${i}`, patron, creadoEn: '2026-12-17T00:00:00.000Z' })) });
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

async function mockOutlook(
  page: Page, c: unknown, rem = remitentes(), extra: { entorno?: Record<string, unknown>; config?: Record<string, unknown> } = {},
) {
  const llamadas: { metodo: string; ruta: string; cuerpo: unknown }[] = [];
  await page.route(/\/api\/flito\/outlook\/.*/, (route) => {
    const req = route.request();
    const ruta = new URL(req.url()).pathname.replace('/api/flito/outlook', '');
    llamadas.push({ metodo: req.method(), ruta, cuerpo: req.postDataJSON?.() ?? null });
    if (ruta === '/conexion' && req.method() === 'GET') return route.fulfill(json({ conexion: c, entorno: extra.entorno ?? ENTORNO_OK }));
    if (ruta === '/conexion' && req.method() === 'PATCH') return route.fulfill(json({ ...(c as object), intervaloMinutos: (req.postDataJSON() as { intervaloMinutos: number }).intervaloMinutos }));
    if (ruta === '/remitentes' && req.method() === 'GET') return route.fulfill(json(rem));
    if (ruta === '/remitentes' && req.method() === 'PUT') return route.fulfill(json(remitentes(...(req.postDataJSON() as { patrones: string[] }).patrones)));
    if (ruta === '/config' && req.method() === 'GET') return route.fulfill(json(extra.config ?? configGlobal()));
    if (ruta === '/config' && req.method() === 'PUT') return route.fulfill(json({ ...configGlobal(extra.config), ...(req.postDataJSON() as object) }));
    if (ruta === '/oauth/iniciar') return route.fulfill(json({ url: URL_SALTO, boleto: 'boleto-opaco' }));
    if (ruta === '/desconectar') return route.fulfill({ status: 204 });
    return route.fulfill(json({}, 404));
  });
  return llamadas;
}

test.describe('Épica #15147 · Comprobantes desde Outlook', () => {
  test.beforeEach(async ({ page }) => { await loginAs(page, ADMIN_USER, { funciones: FUNCIONES }); });

  test('sin conexión: vacío con una sola primaria; «Conectar Outlook» pide el boleto y hace el salto por el host del API (mata: popup, GET o sin boleto)', async ({ page }) => {
    const llamadas = await mockOutlook(page, null);
    let salto: { metodo: string; cuerpo: string | null } | null = null;
    await page.route(URL_SALTO, (route) => {
      salto = { metodo: route.request().method(), cuerpo: route.request().postData() };
      return route.fulfill({ status: 200, contentType: 'text/html', body: '<title>Salto</title>' });
    });
    await page.goto(RUTA);
    await expect(page.getByText('Aún no hay un buzón conectado.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Conectar Outlook' })).toHaveCount(1);
    await page.getByRole('button', { name: 'Conectar Outlook' }).click();
    await page.waitForURL(URL_SALTO);
    expect(salto).toEqual({ metodo: 'POST', cuerpo: 'boleto=boleto-opaco' });
    expect(llamadas.some((l) => l.metodo === 'POST' && l.ruta === '/oauth/iniciar')).toBe(true);
  });

  for (const [etiqueta, urlMala] of [['http', 'http://login.microsoftonline.example/oauth2/authorize'], ['javascript', 'javascript:alert(1)']] as const) {
    test(`Conectar con una URL ${etiqueta} NO navega: toast de error y el botón se rehabilita (mata: quitar la guarda https)`, async ({ page }) => {
      await mockOutlook(page, null);
      let iniciar = 0;
      await page.route(/\/api\/flito\/outlook\/oauth\/iniciar$/, (route) => { iniciar += 1; return route.fulfill(json({ url: urlMala, boleto: 'boleto-opaco' })); });
      // Si la guarda faltara, la navegación a http:// saldría a la red: se intercepta para que el fallo sea limpio.
      await page.route('http://login.microsoftonline.example/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>Entra</title>' }));
      await page.goto(RUTA);
      const antes = page.url();
      await page.getByRole('button', { name: 'Conectar Outlook' }).click();
      await expect(page.getByText('No pudimos llevarte a Microsoft. Inténtalo de nuevo.').first()).toBeVisible();
      await expect(page.getByRole('button', { name: 'Conectar Outlook' })).toBeEnabled();
      expect(page.url()).toBe(antes);
      expect(iniciar).toBe(1);
    });
  }

  test('activa: chip, buzón y remitentes en lectura; editar → quitar/agregar y Guardar manda PUT con la lista (mata: guardar sin PUT)', async ({ page }) => {
    const llamadas = await mockOutlook(page, conexion(), remitentes('ops@demo.example'));
    await page.goto(RUTA);
    await expect(page.getByText('Activa')).toBeVisible();
    await expect(page.getByText('ana.demo@example.com')).toBeVisible();
    await expect(page.getByText('ops@demo.example')).toBeVisible();
    await page.getByRole('button', { name: 'Editar configuración' }).click();
    await page.getByLabel('Agregar remitente o dominio').fill('@Aseguradora.Example');
    await page.getByRole('button', { name: 'Agregar' }).click();
    await page.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Configuración guardada.').first()).toBeVisible();
    const put = llamadas.find((l) => l.metodo === 'PUT' && l.ruta === '/remitentes');
    expect(put?.cuerpo).toEqual({ patrones: ['ops@demo.example', '@aseguradora.example'] });
    expect(llamadas.some((l) => l.metodo === 'PATCH')).toBe(false); // intervalo sin cambios: no hay PATCH
  });

  test('frecuencia menor a 5: error en línea y NO se llama al servidor (mata: validación solo en el servidor)', async ({ page }) => {
    const llamadas = await mockOutlook(page, conexion(), remitentes('ops@demo.example'));
    await page.goto(RUTA);
    await page.getByRole('button', { name: 'Editar configuración' }).click();
    await page.getByLabel('Cada cuántos minutos consultar').fill('3');
    await page.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Indica al menos 5 minutos.')).toBeVisible();
    expect(llamadas.some((l) => l.metodo === 'PATCH' || l.metodo === 'PUT')).toBe(false);
  });

  test('remitente inválido: error en línea que no repite el valor (mata: aceptar texto libre)', async ({ page }) => {
    await mockOutlook(page, conexion(), remitentes());
    await page.goto(RUTA);
    await page.getByRole('button', { name: 'Editar configuración' }).click();
    await page.getByLabel('Agregar remitente o dominio').fill('no es un correo');
    await page.getByRole('button', { name: 'Agregar' }).click();
    await expect(page.getByText('Usa un correo (ana@ejemplo.com) o un dominio (@ejemplo.com).')).toBeVisible();
  });

  test('400 con índices: se marca el chip y el aviso no contiene el valor (mata: eco del valor en el aviso)', async ({ page }) => {
    await mockOutlook(page, conexion(), remitentes('ok@demo.example'));
    await page.route(/\/api\/flito\/outlook\/remitentes$/, (route) => route.request().method() === 'PUT'
      ? route.fulfill(json({ error: 'Remitente inválido', motivo: 'REMITENTE_INVALIDO', indices: [0] }, 400)) : route.fallback());
    await page.goto(RUTA);
    await page.getByRole('button', { name: 'Editar configuración' }).click();
    await page.getByLabel('Agregar remitente o dominio').fill('otro@demo.example');
    await page.getByRole('button', { name: 'Agregar' }).click();
    await page.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Hay remitentes que no son válidos. Quita los marcados e inténtalo de nuevo.')).toBeVisible();
    await expect(page.locator('li[data-invalido]')).toHaveCount(1);
    await expect(page.getByRole('alert').filter({ hasText: 'otro@demo.example' })).toHaveCount(0);
  });

  test('pausada: aviso persistente con Reconectar; la config sigue editable (mata: aviso solo en toast)', async ({ page }) => {
    await mockOutlook(page, conexion({ estado: 'pausada_auth', ultimoErrorCodigo: 'invalid_grant' }), remitentes('ops@demo.example'));
    await page.goto(RUTA);
    await expect(page.getByRole('alert').filter({ hasText: 'Outlook dejó de autorizar a FLITO.' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reconectar Outlook' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Editar configuración' })).toBeVisible();
    await expect(page.getByText('invalid_grant')).toHaveCount(0); // el código crudo no se muestra
  });

  test('historial: chip por resultado (cargado/rechazado/parcial) y motivo visible bajo el chip (mata: tono fijo en éxito / motivo solo en tooltip)', async ({ page }) => {
    await mockOutlook(page, conexion(), remitentes('ops@demo.example'));
    const fila = (mensajeId: string, resultado: string, pdfs: number, motivos: string[]) => ({
      mensajeId, fecha: '2026-12-21T14:36:00.000Z', remitente: 'ops@demo.example', asunto: `Comprobante ${mensajeId}`, pdfs, resultado, motivos,
    });
    const items = [
      fila('m1', 'cargado', 2, []),
      fila('m2', 'rechazado', 1, ['El archivo está dañado o cifrado']),
      fila('m3', 'parcial', 3, ['Pesa más de 15 MB', 'No es un PDF válido']),
    ];
    // Registrada después de mockOutlook: Playwright resuelve primero la última ruta que coincide.
    await page.route(/\/api\/flito\/outlook\/historial(\?|$)/, (route) => route.fulfill(json({ items, total: items.length, limite: 20, desde: 0 })));
    await page.goto(RUTA);
    const tabla = page.getByRole('region', { name: 'Historial de correos procesados desde Outlook' });
    const filaDe = (asunto: string) => tabla.getByRole('row').filter({ hasText: asunto });
    await expect(filaDe('Comprobante m1').locator('[data-flit-chip]')).toHaveAttribute('data-tono', 'ok');
    await expect(filaDe('Comprobante m2').locator('[data-flit-chip]')).toHaveAttribute('data-tono', 'danger');
    await expect(filaDe('Comprobante m3').locator('[data-flit-chip]')).toHaveAttribute('data-tono', 'warn');
    await expect(filaDe('Comprobante m1').getByRole('list', { name: 'Motivo del rechazo' })).toHaveCount(0);
    await expect(filaDe('Comprobante m2').getByRole('listitem')).toHaveText(['El archivo está dañado o cifrado']);
    await expect(filaDe('Comprobante m3').getByRole('listitem')).toHaveText(['Pesa más de 15 MB', 'No es un PDF válido']);
    await expect(filaDe('Comprobante m3').getByText('No es un PDF válido')).toBeVisible();
  });

  test('retorno ?conectado=1: toast y la query se limpia; ?error=: aviso con Conectar (mata: query que queda en la URL)', async ({ page }) => {
    await mockOutlook(page, conexion(), remitentes('ops@demo.example'));
    await page.goto(`${RUTA}?conectado=1`);
    await expect(page.getByText('Outlook conectado. Configura remitentes y frecuencia.').first()).toBeVisible();
    await expect.poll(() => new URL(page.url()).search).toBe('');
    await mockOutlook(page, null);
    await page.goto(`${RUTA}?error=acceso_denegado`);
    await expect(page.getByRole('alert').filter({ hasText: 'No se completó la conexión con Microsoft.' })).toBeVisible();
    await expect.poll(() => new URL(page.url()).search).toBe('');
  });

  test('error de carga: aviso con Reintentar que vuelve a pedir el estado (mata: error sin salida)', async ({ page }) => {
    let caido = true; // el efecto corre dos veces en dev (StrictMode): se falla por estado, no por número de intento
    await page.route(/\/api\/flito\/outlook\/conexion$/, (route) =>
      (caido ? route.fulfill(json({ error: 'x' }, 500)) : route.fulfill(json({ conexion: null, entorno: ENTORNO_OK }))));
    await page.goto(RUTA);
    await expect(page.getByText('No se pudo cargar el estado de Outlook.')).toBeVisible();
    caido = false;
    await page.getByRole('button', { name: 'Reintentar' }).click();
    await expect(page.getByText('Aún no hay un buzón conectado.')).toBeVisible();
  });

  test('desconectar: el modal enfoca Cancelar y confirmar llama al API (mata: desconectar sin confirmación)', async ({ page }) => {
    const llamadas = await mockOutlook(page, conexion(), remitentes('ops@demo.example'));
    await page.goto(RUTA);
    await page.getByRole('button', { name: 'Desconectar' }).click();
    const modal = page.getByRole('dialog', { name: 'Desconectar Outlook' });
    await expect(modal).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    expect(llamadas.some((l) => l.ruta === '/desconectar')).toBe(false);
    await modal.getByRole('button', { name: 'Desconectar' }).click();
    await expect(page.getByText('Outlook desconectado. Ya no leemos tu bandeja.').first()).toBeVisible();
    expect(llamadas.some((l) => l.metodo === 'POST' && l.ruta === '/desconectar')).toBe(true);
  });
});

test.describe('Épica #15147 · admin «Otras conexiones»', () => {
  test('solo con editar_ajena: lista ajenas y edita SOLO remitentes (mata: sección visible sin la función / guardar sin PUT)', async ({ page }) => {
    const ajena = { ...conexion({ id: 'c2', mailbox: 'luis.demo@example.com' }), usuarioId: 9, usuarioNombre: 'Luis Gómez', remitentes: remitentes('pagos@demo.example').remitentes };
    await loginAs(page, ADMIN_USER, { funciones: FUNCIONES });
    await mockOutlook(page, conexion(), remitentes('ops@demo.example'));
    await page.goto(RUTA);
    await expect(page.getByRole('heading', { name: 'Otras conexiones' })).toHaveCount(0);

    await loginAs(page, ADMIN_USER, { funciones: [...FUNCIONES, 'outlook_ingesta.conexion.editar_ajena'] });
    let putAjeno: unknown = null;
    await page.route(/\/api\/flito\/outlook\/admin\/conexiones.*/, (route) => {
      const req = route.request();
      if (req.method() === 'PUT') { putAjeno = req.postDataJSON(); return route.fulfill(json(remitentes('pagos@demo.example', 'nuevo@demo.example'))); }
      return route.fulfill(json({ conexiones: [ajena], total: 1, limite: 50, desde: 0 }));
    });
    await page.goto(RUTA);
    await expect(page.getByRole('heading', { name: 'Otras conexiones' })).toBeVisible();
    await expect(page.getByText('luis.demo@example.com')).toBeVisible();
    await page.getByRole('button', { name: 'Editar remitentes de luis.demo@example.com' }).click();
    const modal = page.getByRole('dialog', { name: 'Editar remitentes' });
    await modal.getByLabel('Agregar remitente o dominio').fill('nuevo@demo.example');
    await modal.getByRole('button', { name: 'Agregar' }).click();
    await modal.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Remitentes guardados.').first()).toBeVisible();
    expect(putAjeno).toEqual({ patrones: ['pagos@demo.example', 'nuevo@demo.example'] });
  });
});

test.describe('Épica #15147 · delta de la cola de Comprobantes', () => {
  const fila = (extra: Record<string, unknown>) => ({
    id: '11111111-1111-4111-8111-111111111111', loteId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', estado: 'pendiente', motivoPendiente: 'leido', detallePendiente: null,
    tipoDocumento: 'recibo_impuesto', esPago: true, concepto: 'impuesto', tramite: null, cruce: null, placaLeida: null, vinLeido: null, idFlitLeido: null,
    valor: 312000, fechaDocumento: null, numeroDocumento: null, emisor: null, marcadoPorDiferencia: false, diferenciaTarifa: null, diferenciaAceptada: false,
    paginas: null, archivo: { nombre: 'recibo.pdf', contentType: 'application/pdf' }, createdAt: '2026-12-16T15:42:00.000Z', aplicadoEn: null,
    aplicadoAutomaticamente: false, descartadoEn: null, subidoPorNombre: 'Ana Pérez', aplicadoPorNombre: null, descartadoPorNombre: null, aplicadoMotivo: null,
    descartadoMotivo: null, soporteAplicadoId: null, origenCarga: 'manual', correoRemitente: null, correoAsunto: null, ...extra,
  });

  test.beforeEach(async ({ page }) => { await loginAs(page, ADMIN_USER, { funciones: FUNCIONES }); });

  test('«Por correo» solo en la fila de correo, sin el remitente (Bug #15217: queda en el detalle), y el filtro Origen consulta con origenCarga (mata: filtro sin parámetro)', async ({ page }) => {
    const gets: string[] = [];
    await mockOutlook(page, conexion({ estado: 'pausada_auth' }));
    await page.route(/\/api\/flito\/comprobantes(\?|$)/, (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      const q = new URL(route.request().url()).search; gets.push(q);
      const items = q.includes('origenCarga=correo') ? [] : [
        fila({ origenCarga: 'correo', correoRemitente: 'ops@demo.example', correoAsunto: 'Recibo' }),
        fila({ id: '22222222-2222-4222-8222-222222222222', archivo: { nombre: 'manual.pdf', contentType: 'application/pdf' } }),
      ];
      return route.fulfill(json({ items, total: items.length, page: 1, pageSize: 50 }));
    });
    await page.goto('/flito/comprobantes');
    await expect(page.getByRole('row', { name: /recibo\.pdf/ })).toContainText('Por correo');
    await expect(page.locator('tbody').getByText('Por correo')).toHaveCount(1);
    await expect(page.getByText(/ops@demo\.example/)).toHaveCount(0);
    await expect(page.getByRole('alert').filter({ hasText: 'Tu Outlook está pausado.' })).toBeVisible();
    await page.getByLabel('Origen de carga').selectOption('correo');
    await expect(page.getByText('No hay comprobantes llegados por correo con estos filtros.')).toBeVisible();
    expect(gets.some((g) => g.includes('origenCarga=correo'))).toBe(true);
  });
  test('detalle: con origen correo se ven remitente y asunto completos; con manual no hay bloque «Correo» (mata: bloque siempre visible o recortado)', async ({ page }) => {
    const id = '11111111-1111-4111-8111-111111111111';
    const campos = [{ campo: 'tipoDocumento', valor: 'recibo_impuesto', confianza: 0.9, confiable: true, nivel: 'alta', confirmadoPor: null }];
    const base = fila({ id });
    const largo = { origenCarga: 'correo', correoRemitente: 'recaudo-notaria-doce-bogota@notaria12.example', correoAsunto: 'Recibo impuesto vehicular diciembre — placa en el adjunto' };
    let cuerpo: Record<string, unknown> = { ...base, ...largo, campos, candidatos: [] };
    await mockOutlook(page, null);
    await page.route(/\/api\/flito\/comprobantes(\?|$)/, (route) => (route.request().method() !== 'GET' ? route.fallback()
      : route.fulfill(json({ items: [cuerpo], total: 1, page: 1, pageSize: 50 }))));
    await page.route(new RegExp(`/api/flito/comprobantes/${id}$`), (route) => route.fulfill(json(cuerpo)));
    await page.route(/\/api\/flito\/comprobantes\/[0-9a-f-]+\/archivo$/, (route) => route.fulfill({ status: 200, contentType: 'application/pdf', body: '%PDF-1.4 t' }));

    await page.goto('/flito/comprobantes');
    await page.getByRole('button', { name: /^Ver recibo\.pdf/ }).click();
    const bloque = page.getByRole('group', { name: 'Correo' });
    await expect(bloque).toBeVisible();
    await expect(bloque).toContainText('De: recaudo-notaria-doce-bogota@notaria12.example');
    await expect(bloque).toContainText('Asunto: Recibo impuesto vehicular diciembre — placa en el adjunto');
    await page.keyboard.press('Escape');

    cuerpo = { ...base, origenCarga: 'manual', correoRemitente: null, correoAsunto: null, campos, candidatos: [] };
    await page.reload();
    await page.getByRole('button', { name: /^Ver recibo\.pdf/ }).click();
    await expect(page.getByRole('dialog', { name: /Comprobante/ })).toBeVisible();
    await expect(page.getByText('Leído:').first()).toBeVisible();
    await expect(page.getByRole('group', { name: 'Correo' })).toHaveCount(0);
  });
});

test.describe('Épica #15147 · configuración global de la ingesta', () => {
  const CONFIGURAR = 'outlook_ingesta.config.configurar';

  test('sin la función no hay bloque ni se pide /config; con entorno no conectable, «Conectar» queda deshabilitado con aviso (mata: bloque visible sin permiso / conectar siempre habilitado)', async ({ page }) => {
    await loginAs(page, ADMIN_USER, { funciones: FUNCIONES });
    const llamadas = await mockOutlook(page, null, remitentes(), { entorno: { ...ENTORNO_OK, configurado: false, conectable: false } });
    await page.goto(RUTA);
    await expect(page.getByText('Falta configurar la aplicación de Outlook (ID de aplicación y tenant).')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Conectar Outlook' })).toBeDisabled();
    await expect(page.getByRole('heading', { name: 'Configuración global de la ingesta' })).toHaveCount(0);
    expect(llamadas.some((l) => l.ruta === '/config')).toBe(false);
  });

  test('con la función: guardar válido manda UN PUT con los tres campos normalizados y avisa del ciclo (mata: autoguardado / ids sin normalizar)', async ({ page }) => {
    await loginAs(page, ADMIN_USER, { funciones: [...FUNCIONES, CONFIGURAR] });
    const llamadas = await mockOutlook(page, conexion(), remitentes());
    await page.goto(RUTA);
    await expect(page.getByRole('heading', { name: 'Configuración global de la ingesta' })).toBeVisible();
    await expect(page.getByLabel('ID de aplicación (Client ID)')).toHaveValue(CLIENT_ID);
    await page.getByLabel('ID de aplicación (Client ID)').fill('  AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE ');
    await page.getByRole('switch', { name: 'Ingesta automática' }).click();
    expect(llamadas.some((l) => l.metodo === 'PUT' && l.ruta === '/config')).toBe(false);
    await page.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText(/aplica en el siguiente ciclo/).first()).toBeVisible();
    const puts = llamadas.filter((l) => l.metodo === 'PUT' && l.ruta === '/config');
    expect(puts).toHaveLength(1);
    expect(puts[0].cuerpo).toEqual({ clientId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', tenantId: TENANT_ID, ingestaActiva: false });
  });

  test('validación: ids inválidos muestran error en línea y NO llaman al servidor; con config vacía el interruptor está bloqueado (mata: validar solo en el servidor)', async ({ page }) => {
    await loginAs(page, ADMIN_USER, { funciones: [...FUNCIONES, CONFIGURAR] });
    const llamadas = await mockOutlook(page, conexion(), remitentes(), { config: { clientId: null, tenantId: null, ingestaActiva: false, actualizadoEn: null, actualizadoPorId: null } });
    await page.goto(RUTA);
    await expect(page.getByText('Falta registrar la aplicación de Outlook.')).toBeVisible();
    await expect(page.getByRole('switch', { name: 'Ingesta automática' })).toHaveAttribute('aria-disabled', 'true');
    await page.getByLabel('ID de aplicación (Client ID)').fill('no-es-un-guid');
    await page.getByLabel('ID de directorio (Tenant ID)').fill('valor invalido!');
    await page.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText(/El ID de aplicación debe ser un identificador/)).toBeVisible();
    expect(llamadas.some((l) => l.metodo === 'PUT' && l.ruta === '/config')).toBe(false);
    await page.getByLabel('ID de aplicación (Client ID)').fill(CLIENT_ID);
    await page.getByLabel('ID de directorio (Tenant ID)').fill('common');
    await expect(page.getByRole('switch', { name: 'Ingesta automática' })).not.toHaveAttribute('aria-disabled', 'true');
  });

  test('cambiar client id con conexiones autorizadas pide confirmación; Cancelar no guarda y Continuar sí (mata: guardar sin advertir)', async ({ page }) => {
    await loginAs(page, ADMIN_USER, { funciones: [...FUNCIONES, CONFIGURAR] });
    const llamadas = await mockOutlook(page, conexion(), remitentes(), { config: { conexionesConAutorizacion: 3 } });
    await page.goto(RUTA);
    await page.getByLabel('ID de aplicación (Client ID)').fill('aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
    await page.getByRole('button', { name: 'Guardar' }).click();
    const modal = page.getByRole('dialog');
    await expect(modal).toContainText('Las 3 conexiones actuales quedarán en pausa');
    await expect(modal.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    await modal.getByRole('button', { name: 'Cancelar' }).click();
    expect(llamadas.some((l) => l.metodo === 'PUT' && l.ruta === '/config')).toBe(false);
    await page.getByRole('button', { name: 'Guardar' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Continuar' }).click();
    await expect(page.getByText(/aplica en el siguiente ciclo/).first()).toBeVisible();
    expect(llamadas.filter((l) => l.metodo === 'PUT' && l.ruta === '/config')).toHaveLength(1);
  });
});
