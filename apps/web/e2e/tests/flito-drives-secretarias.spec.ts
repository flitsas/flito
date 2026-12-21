// Épica #15149 (ADR-0067) — Drives y secretarías: catálogo de conexiones, archivos, historial, automático y modal de detalle.
// Backend mockeado (no hay Google ni Graph en local). Un test por comportamiento; el mutante que cada aserto mata va en su título.
import type { Page, Route } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { loginAs, ADMIN_USER } from '../helpers/auth';

const RUTA = '/flito/drives-secretarias';
const BASE = '/api/flito/drives-secretarias';
const FUNCIONES = [
  'drives_secretarias.conexion.ver', 'drives_secretarias.conexion.gestionar', 'drives_secretarias.conexion.listar_archivos',
  'drives_secretarias.conexion.ver_historial', 'drives_secretarias.conexion.procesar',
];
const SOLO_OPERAR = FUNCIONES.filter((f) => f !== 'drives_secretarias.conexion.gestionar');
const SECRETO_ONEDRIVE = 'secreto-de-prueba-onedrive';
const JSON_SA = JSON.stringify({ type: 'service_account', client_email: 'sa@proyecto.example', private_key: 'llave-de-prueba' });

const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

const conexion = (extra: Record<string, unknown> = {}) => ({
  id: 'c1', etiqueta: 'Soportes Medellín', organismoCodigo: '05001', proveedor: 'google', modoAcceso: 'identidad_flito', tieneCredenciales: false,
  estado: 'activa', googleFolderId: 'carpetaAbc123', onedriveSiteId: null, onedriveDriveId: null, onedriveItemId: null, onedriveWebUrl: null,
  automatico: false, autoModo: null, autoHora: null, autoIntervaloMinutos: null, autoArrancado: false, lastPollAt: new Date(Date.now() - 12 * 60_000).toISOString(),
  lastErrorCode: null, creadoEn: '2026-12-17T00:00:00.000Z', actualizadoEn: '2026-12-17T00:00:00.000Z', ...extra,
});
const archivo = (extra: Record<string, unknown> = {}) => ({
  fileId: 'f1', nombre: 'recibo-demo.pdf', tamanoBytes: 245_760, modificadoEn: '2026-12-16T15:00:00.000Z', modificadoPor: null,
  procesado: false, omitido: false, estado: null, ...extra,
});
const histItem = (extra: Record<string, unknown> = {}) => ({
  id: 'h1', fileId: 'f9', nombreArchivo: 'consolidado-demo.pdf', estado: 'completado', concepto: 'impuestos', clasificacion: 'impuestos_consolidado',
  tamanoBytes: 1_258_291, numTramites: 2, modificadoPor: null, driveModificadoEn: '2026-12-15T10:00:00.000Z', creadoEn: '2026-12-16T16:00:00.000Z', ...extra,
});

interface Opciones {
  conexiones?: unknown[];
  archivos?: unknown[];
  historial?: unknown[];
  detalle?: unknown;
  /** Estado de los endpoints que el backend aún puede devolver en 501. */
  archivosStatus?: number;
  probar?: unknown;
}
interface Llamada { metodo: string; ruta: string; cuerpo: unknown }

async function mockDrives(page: Page, o: Opciones = {}) {
  const llamadas: Llamada[] = [];
  let conexiones = [...(o.conexiones ?? [conexion()])];
  await page.route(/\/api\/flito\/drives-secretarias\/.*/, (route: Route) => {
    const req = route.request();
    const ruta = new URL(req.url()).pathname.replace(BASE, '');
    const metodo = req.method();
    const cuerpo = metodo === 'GET' ? null : (req.postDataJSON?.() ?? null);
    llamadas.push({ metodo, ruta, cuerpo });
    if (ruta === '/conexiones' && metodo === 'GET') {
      const incluir = new URL(req.url()).searchParams.get('incluirDesactivadas') === '1';
      const lista = incluir ? conexiones : conexiones.filter((c) => (c as { estado: string }).estado !== 'desactivada');
      return route.fulfill(json({ conexiones: lista }));
    }
    if (ruta === '/conexiones' && metodo === 'POST') {
      const nueva = conexion({ id: 'c-nueva', etiqueta: (cuerpo as { etiqueta: string }).etiqueta, organismoCodigo: (cuerpo as { organismoCodigo: string }).organismoCodigo,
        proveedor: (cuerpo as { proveedor: string }).proveedor, modoAcceso: (cuerpo as { modoAcceso: string }).modoAcceso,
        tieneCredenciales: (cuerpo as { modoAcceso: string }).modoAcceso === 'credenciales_propias' });
      conexiones = [nueva, ...conexiones];
      return route.fulfill(json(nueva, 201));
    }
    if (ruta === '/conexiones/resolver-enlace') return route.fulfill(json({ siteId: 'site-1', driveId: 'drive-1', itemId: 'item-1', nombre: 'Soportes', webUrl: 'https://tenant.sharepoint.example/carpeta' }));
    const m = /^\/conexiones\/([^/]+)(\/.*)?$/.exec(ruta);
    const sub = m?.[2] ?? '';
    if (sub === '/probar') return route.fulfill(json(o.probar ?? { ok: true, archivosPdf: 3, muestra: [], errorCodigo: null, detalle: null }));
    if (sub === '/archivos') return o.archivosStatus && o.archivosStatus !== 200
      ? route.fulfill(json({ error: 'No implementado', motivo: 'NO_IMPLEMENTADO' }, o.archivosStatus))
      : route.fulfill(json({ archivos: o.archivos ?? [archivo()], total: (o.archivos ?? [archivo()]).length }));
    if (sub === '/historial') return route.fulfill(json({ items: o.historial ?? [], total: (o.historial ?? []).length }));
    if (sub.startsWith('/historial/')) return route.fulfill(json(o.detalle ?? {}));
    if (sub === '/procesar') return route.fulfill(json({ archivoId: 'h-x', estado: 'completado', clasificacion: 'derechos', numTramites: 1 }));
    if (sub === '/desactivar') {
      const idC = m![1];
      conexiones = conexiones.map((c) => ((c as { id: string }).id === idC ? { ...c, estado: 'desactivada', automatico: false } : c));
      return route.fulfill(json(conexiones.find((c) => (c as { id: string }).id === idC)));
    }
    if (sub === '/reactivar') {
      const idC = m![1];
      conexiones = conexiones.map((c) => ((c as { id: string }).id === idC ? { ...c, estado: 'activa' } : c));
      return route.fulfill(json(conexiones.find((c) => (c as { id: string }).id === idC)));
    }
    if (sub === '/automatico') {
      const b = cuerpo as { automatico: boolean; modo?: string; hora?: number; intervaloMinutos?: number };
      return route.fulfill(json(conexion({ id: m![1], automatico: b.automatico, autoModo: b.modo ?? null, autoHora: b.hora ?? null,
        autoIntervaloMinutos: b.intervaloMinutos ?? null, autoArrancado: b.automatico })));
    }
    if (!sub && metodo === 'PATCH') return route.fulfill(json(conexion({ id: m![1], ...(cuerpo as object) })));
    return route.fulfill(json({}, 404));
  });
  return llamadas;
}

const elegir = async (page: Page, nombre = 'Soportes Medellín') => { await page.getByRole('option', { name: new RegExp(nombre) }).click(); };

test.describe('Épica #15149 · Drives y secretarías', () => {
  test.beforeEach(async ({ page }) => { await loginAs(page, ADMIN_USER, { funciones: FUNCIONES }); });

  test('vacío: copy con una sola «Nueva conexión» (mata: botón duplicado en cabecera y vacío)', async ({ page }) => {
    await mockDrives(page, { conexiones: [] });
    await page.goto(RUTA);
    await expect(page.getByText('Aún no hay conexiones.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Nueva conexión' })).toHaveCount(1);
  });

  test('error de carga: aviso con Reintentar que vuelve a pedir el catálogo (mata: error sin salida)', async ({ page }) => {
    let caido = true; // el efecto corre dos veces en dev (StrictMode): se falla por estado, no por número de intento
    await page.route(/\/api\/flito\/drives-secretarias\/conexiones$/, (route) => (caido ? route.fulfill(json({ error: 'x' }, 500)) : route.fulfill(json({ conexiones: [] }))));
    await page.goto(RUTA);
    await expect(page.getByText('No se pudo cargar el catálogo de Drives.')).toBeVisible();
    caido = false;
    await page.getByRole('button', { name: 'Reintentar' }).click();
    await expect(page.getByText('Aún no hay conexiones.')).toBeVisible();
  });

  test('catálogo: sin elección pide elegir; al elegir muestra el detalle y fija ?c= sin PII (mata: detalle sin selección)', async ({ page }) => {
    await mockDrives(page, { conexiones: [conexion(), conexion({ id: 'c2', etiqueta: 'Palmira', organismoCodigo: '76520', estado: 'pausada' })] });
    await page.goto(RUTA);
    await expect(page.getByRole('heading', { name: 'Elige una conexión' })).toBeVisible();
    await expect(page.getByRole('option')).toHaveCount(2);
    await elegir(page);
    await expect(page.getByRole('option', { name: /Soportes Medellín/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('button', { name: 'Probar acceso' })).toBeVisible();
    expect(new URL(page.url()).search).toBe('?c=c1');
    await page.getByRole('option', { name: /Palmira/ }).click();
    await expect(page.getByText('Esta conexión está pausada.')).toBeVisible();
  });

  test('sin «gestionar» no hay alta, edición ni probar y el interruptor no cambia nada (mata: botones de gestión sin guarda)', async ({ page }) => {
    await loginAs(page, ADMIN_USER, { funciones: SOLO_OPERAR });
    const llamadas = await mockDrives(page);
    await page.goto(`${RUTA}?c=c1`);
    await expect(page.getByRole('heading', { name: /Medellín/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Nueva conexión' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Probar acceso' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Editar', exact: true })).toHaveCount(0);
    await expect(page.getByTestId('switch-automatico')).toHaveAttribute('aria-disabled', 'true');
    await page.getByTestId('switch-automatico').click({ force: true });
    expect(llamadas.some((l) => l.ruta.endsWith('/automatico'))).toBe(false);
  });

  test('alta Google con identidad de FLITO: el enlace se reduce al ID, el cuerpo no trae conceptos y se auto-prueba (mata: enviar el enlace crudo / selector de conceptos)', async ({ page }) => {
    const llamadas = await mockDrives(page, { conexiones: [conexion({ id: 'c0', etiqueta: 'Otra' })] });
    await page.goto(RUTA);
    await page.getByRole('button', { name: 'Nueva conexión' }).click();
    const modal = page.getByRole('dialog', { name: 'Nueva conexión' });
    await expect(modal.getByText('Conceptos')).toHaveCount(0);
    await modal.getByRole('button', { name: 'Organismo' }).click();
    await modal.getByRole('option', { name: /Medell/ }).first().click();
    await modal.getByLabel('Etiqueta (opcional)').fill('Soportes Palmira');
    await modal.getByLabel('Carpeta de Google Drive').fill('https://drive.google.example/drive/folders/1AbC_dEf-9?usp=sharing');
    await modal.getByRole('button', { name: 'Guardar conexión' }).click();
    await expect(page.getByText('Conexión guardada.').first()).toBeVisible();
    const post = llamadas.find((l) => l.metodo === 'POST' && l.ruta === '/conexiones');
    expect(post?.cuerpo).toEqual({ etiqueta: 'Soportes Palmira', organismoCodigo: '05001', proveedor: 'google', modoAcceso: 'identidad_flito', googleFolderId: '1AbC_dEf-9' });
    await expect(page.getByText('Acceso correcto. Se listaron 3 archivos.').first()).toBeVisible();
    expect(llamadas.some((l) => l.metodo === 'POST' && l.ruta === '/conexiones/c-nueva/probar')).toBe(true);
  });

  test('OneDrive con identidad de FLITO: «Resolver enlace» llena los IDs y el alta los envía (mata: enlace sin resolver)', async ({ page }) => {
    const llamadas = await mockDrives(page, { conexiones: [] });
    await page.goto(RUTA);
    await page.getByRole('button', { name: 'Nueva conexión' }).click();
    const modal = page.getByRole('dialog', { name: 'Nueva conexión' });
    await modal.getByRole('button', { name: 'Organismo' }).click();
    await modal.getByRole('option', { name: /Medell/ }).first().click();
    await modal.getByLabel('OneDrive').check();
    await modal.getByLabel('Enlace de la carpeta de OneDrive').fill('https://tenant.sharepoint.example/carpeta');
    await modal.getByRole('button', { name: 'Guardar conexión' }).click();
    await expect(page.getByText('Conexión guardada.').first()).toBeVisible();
    expect(llamadas.some((l) => l.metodo === 'POST' && l.ruta === '/conexiones/resolver-enlace' && JSON.stringify(l.cuerpo).includes('sharepoint'))).toBe(true);
    expect(llamadas.find((l) => l.metodo === 'POST' && l.ruta === '/conexiones')?.cuerpo).toMatchObject({
      proveedor: 'onedrive', modoAcceso: 'identidad_flito', onedriveDriveId: 'drive-1', onedriveItemId: 'item-1', onedriveSiteId: 'site-1',
    });
  });

  test('credenciales propias OneDrive: enlace + Resolver envía tenant/client/secret en el cuerpo (sin JSON Google; secreto nunca en la URL) (mata: resolver con identidad global / mezclar formularios)', async ({ page }) => {
    const llamadas = await mockDrives(page, { conexiones: [] });
    await page.goto(RUTA);
    await page.getByRole('button', { name: 'Nueva conexión' }).click();
    const modal = page.getByRole('dialog', { name: 'Nueva conexión' });
    await modal.getByRole('button', { name: 'Organismo' }).click();
    await modal.getByRole('option', { name: /Medell/ }).first().click();
    await modal.getByLabel('OneDrive').check();
    await modal.getByLabel('Credenciales que entrega la secretaría').check();
    await expect(modal.getByLabel('JSON de la cuenta de servicio')).toHaveCount(0);
    await expect(modal.getByLabel('Secreto de cliente')).toHaveAttribute('type', 'password');
    await expect(modal.getByLabel('Enlace de la carpeta de OneDrive')).toBeVisible();
    await expect(modal.getByText('credenciales de la secretaría', { exact: false }).first()).toBeVisible();
    await modal.getByLabel('Id. de inquilino (tenant)').fill('tenant-1');
    await modal.getByLabel('Id. de aplicación (client id)').fill('client-1');
    await modal.getByLabel('Secreto de cliente').fill(SECRETO_ONEDRIVE);
    await modal.getByLabel('Enlace de la carpeta de OneDrive').fill('https://tenant.sharepoint.example/carpeta');
    await modal.getByRole('button', { name: 'Resolver enlace' }).click();
    await expect(modal.getByText('Carpeta encontrada', { exact: false })).toBeVisible();
    const resolver = llamadas.find((l) => l.metodo === 'POST' && l.ruta === '/conexiones/resolver-enlace');
    expect(resolver?.cuerpo).toMatchObject({
      url: 'https://tenant.sharepoint.example/carpeta',
      credenciales: { tenantId: 'tenant-1', clientId: 'client-1', clientSecret: SECRETO_ONEDRIVE },
    });
    expect(resolver?.ruta.includes(SECRETO_ONEDRIVE)).toBe(false);
    await modal.getByRole('button', { name: 'Guardar conexión' }).click();
    await expect(page.getByText('Conexión guardada.').first()).toBeVisible();
    const post = llamadas.find((l) => l.metodo === 'POST' && l.ruta === '/conexiones');
    expect(post?.cuerpo).toMatchObject({
      proveedor: 'onedrive', modoAcceso: 'credenciales_propias', onedriveDriveId: 'drive-1', onedriveItemId: 'item-1',
      credenciales: { tenantId: 'tenant-1', clientId: 'client-1', clientSecret: SECRETO_ONEDRIVE },
    });
    expect(llamadas.some((l) => l.ruta.includes(SECRETO_ONEDRIVE))).toBe(false);
    await expect(page.getByText(SECRETO_ONEDRIVE)).toHaveCount(0);
  });

  test('credenciales propias Google: JSON inválido da error en línea sin llamar al API y sin repetir el texto (mata: validar solo en el servidor)', async ({ page }) => {
    const llamadas = await mockDrives(page, { conexiones: [] });
    await page.goto(RUTA);
    await page.getByRole('button', { name: 'Nueva conexión' }).click();
    const modal = page.getByRole('dialog', { name: 'Nueva conexión' });
    await modal.getByRole('button', { name: 'Organismo' }).click();
    await modal.getByRole('option', { name: /Medell/ }).first().click();
    await modal.getByLabel('Credenciales que entrega la secretaría').check();
    await expect(modal.getByLabel('Id. de inquilino (tenant)')).toHaveCount(0);
    await modal.getByLabel('Carpeta de Google Drive').fill('carpetaAbc123');
    await modal.getByLabel('JSON de la cuenta de servicio').fill('{ esto no es json con llave-de-prueba');
    await modal.getByRole('button', { name: 'Guardar conexión' }).click();
    await expect(modal.getByText('Ese texto no es un JSON válido. Pega el archivo completo, sin recortarlo.')).toBeVisible();
    await expect(modal.getByRole('alert').filter({ hasText: 'llave-de-prueba' })).toHaveCount(0);
    expect(llamadas.some((l) => l.metodo === 'POST' && l.ruta === '/conexiones')).toBe(false);
    await modal.getByLabel('JSON de la cuenta de servicio').fill(JSON_SA);
    await modal.getByRole('button', { name: 'Guardar conexión' }).click();
    await expect(page.getByText('Conexión guardada.').first()).toBeVisible();
    expect((llamadas.find((l) => l.metodo === 'POST' && l.ruta === '/conexiones')?.cuerpo as { credencialesJson: string }).credencialesJson).toBe(JSON_SA);
  });

  test('editar con credenciales: solo «Credencial configurada» (nunca el valor) y no se reenvía si no se reemplaza (mata: mostrar o reenviar el secreto)', async ({ page }) => {
    const llamadas = await mockDrives(page, { conexiones: [conexion({ modoAcceso: 'credenciales_propias', tieneCredenciales: true })] });
    await page.goto(`${RUTA}?c=c1`);
    await page.getByRole('button', { name: 'Editar', exact: true }).click();
    const modal = page.getByRole('dialog', { name: 'Editar conexión' });
    await expect(modal.getByText('Credencial configurada')).toBeVisible();
    await expect(modal.getByLabel('JSON de la cuenta de servicio')).toHaveCount(0);
    await modal.getByLabel('Etiqueta (opcional)').fill('Medellín renombrada');
    await modal.getByRole('button', { name: 'Guardar conexión' }).click();
    await expect(page.getByText('Conexión guardada.').first()).toBeVisible();
    const patch = llamadas.find((l) => l.metodo === 'PATCH' && l.ruta === '/conexiones/c1');
    expect(patch?.cuerpo).toEqual({ etiqueta: 'Medellín renombrada' });
  });

  test('archivos: «Procesar nuevos» procesa solo los Nuevo, uno por llamada, y avisa cuántos (mata: procesar también lo ya procesado)', async ({ page }) => {
    const llamadas = await mockDrives(page, { archivos: [archivo(), archivo({ fileId: 'f2', nombre: 'otro.pdf' }), archivo({ fileId: 'f3', nombre: 'hecho.pdf', procesado: true, estado: 'completado' })] });
    await page.goto(`${RUTA}?c=c1`);
    await expect(page.getByText('recibo-demo.pdf')).toBeVisible();
    await expect(page.getByText('Procesado')).toBeVisible();
    await page.getByRole('button', { name: 'Procesar nuevos' }).click();
    await expect(page.getByText('Se procesaron 2 de 2 PDF.').first()).toBeVisible();
    const cuerpos = llamadas.filter((l) => l.ruta === '/conexiones/c1/procesar').map((l) => l.cuerpo);
    expect(cuerpos).toEqual([{ fileId: 'f1' }, { fileId: 'f2' }]);
  });

  test('archivos: con checks la primaria cambia a «Procesar seleccionados» y manda solo los marcados (mata: ignorar la selección)', async ({ page }) => {
    const llamadas = await mockDrives(page, { archivos: [archivo(), archivo({ fileId: 'f3', nombre: 'hecho.pdf', procesado: true, estado: 'completado' })] });
    await page.goto(`${RUTA}?c=c1`);
    await page.getByLabel('Seleccionar hecho.pdf').check();
    await expect(page.getByRole('button', { name: 'Procesar nuevos' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Procesar seleccionados (1)' }).click();
    await expect(page.getByText('Se procesaron 1 de 1 PDF.').first()).toBeVisible();
    expect(llamadas.filter((l) => l.ruta === '/conexiones/c1/procesar').map((l) => l.cuerpo)).toEqual([{ fileId: 'f3' }]);
  });

  test('si el servidor responde 501 al listar: estado de error con Reintentar y sin el error crudo (mata: pantalla en blanco / volcado del API)', async ({ page }) => {
    await mockDrives(page, { archivosStatus: 501 });
    await page.goto(`${RUTA}?c=c1`);
    await expect(page.getByText('No se pudo leer la carpeta.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reintentar' })).toBeVisible();
    await expect(page.getByText('NO_IMPLEMENTADO')).toHaveCount(0);
  });

  test('carpeta sin PDF: vacío con copy y Actualizar listado (mata: tabla vacía muda)', async ({ page }) => {
    await mockDrives(page, { archivos: [] });
    await page.goto(`${RUTA}?c=c1`);
    await expect(page.getByText('No hay PDF en esta carpeta.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Actualizar listado' })).toBeVisible();
  });

  test('historial: el consolidado abre MODAL (no acordeón) con N trámites; «Ver trámite» solo con placa, en otra pestaña (mata: acordeón / enlace sin placa)', async ({ page }) => {
    await mockDrives(page, {
      historial: [histItem()],
      detalle: {
        ...histItem(), resumen: { aplicado: 1 }, error: null,
        tramites: [
          { placa: 'ABC123', flitId: 'FLIT-1', concepto: 'impuestos', resultado: 'aplicado' },
          { placa: null, flitId: 'FLIT-2', concepto: 'impuestos', resultado: 'sin_coincidencia' },
        ],
      },
    });
    await page.goto(`${RUTA}?c=c1`);
    await page.getByRole('button', { name: 'Historial' }).click();
    await expect(page.getByText('Asociado a 2 trámites.')).toBeVisible();
    await expect(page.getByText('Bolsa descontada')).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: /Ver 2 trámites/ }).click();
    const modal = page.getByRole('dialog', { name: 'consolidado-demo.pdf' });
    await expect(modal.getByText('Impuestos (consolidado)')).toBeVisible();
    await expect(modal.getByText('Sin trámite coincidente')).toBeVisible();
    const enlaces = modal.getByRole('link', { name: /Ver trámite/ });
    await expect(enlaces).toHaveCount(1);
    await expect(enlaces).toHaveAttribute('href', '/flito/tramites?placa=ABC123');
    await expect(enlaces).toHaveAttribute('target', '_blank');
    await expect(enlaces).toHaveAttribute('rel', /noopener/);
    await expect(modal.getByText('Sin enlace')).toBeVisible();
    await modal.getByTestId('detalle-archivo').getByRole('button', { name: 'Cerrar', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('archivos: «Ver detalle» usa el archivoId directo (sin pedir el historial) y solo aparece si hay archivoId (mata: búsqueda extra en el historial / botón sin detalle)', async ({ page }) => {
    const llamadas = await mockDrives(page, {
      archivos: [
        archivo({ fileId: 'f2', nombre: 'con-id.pdf', procesado: true, estado: 'completado', archivoId: 'h1' }),
        archivo({ fileId: 'f3', nombre: 'sin-id.pdf', procesado: true, estado: 'completado', archivoId: null }),
      ],
      detalle: { ...histItem({ nombreArchivo: 'con-id.pdf' }), resumen: null, error: null, tramites: [{ placa: 'ABC123', flitId: 'FLIT-1', concepto: 'derechos', resultado: 'aplicado' }] },
    });
    await page.goto(`${RUTA}?c=c1`);
    await expect(page.getByRole('button', { name: 'Ver detalle de sin-id.pdf' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Ver detalle de con-id.pdf' }).click();
    await expect(page.getByRole('dialog', { name: 'con-id.pdf' }).getByRole('link', { name: /Ver trámite/ })).toHaveAttribute('href', '/flito/tramites?placa=ABC123');
    expect(llamadas.some((l) => l.ruta === '/conexiones/c1/historial/h1')).toBe(true);
    expect(llamadas.some((l) => l.ruta === '/conexiones/c1/historial')).toBe(false);
  });

  test('historial vacío: copy y «Ir a Archivos» (mata: historial mudo)', async ({ page }) => {
    await mockDrives(page, { historial: [] });
    await page.goto(`${RUTA}?c=c1`);
    await page.getByRole('button', { name: 'Historial' }).click();
    await expect(page.getByText('Todavía no hay procesamientos en esta conexión.')).toBeVisible();
    await page.getByRole('button', { name: 'Ir a Archivos' }).click();
    await expect(page.getByTestId('panel-archivos')).toBeVisible();
  });

  test('automático: encender manda hora fija con la hora por defecto y avisa el «marcar visto»; apagar manda automatico=false (mata: encender sin frecuencia)', async ({ page }) => {
    const llamadas = await mockDrives(page);
    await page.goto(`${RUTA}?c=c1`);
    await page.getByTestId('switch-automatico').click();
    await expect(page.getByText('Automático encendido. Lo que ya estaba en la carpeta se marca como visto; solo se procesará lo nuevo.').first()).toBeVisible();
    expect(llamadas.find((l) => l.ruta === '/conexiones/c1/automatico')?.cuerpo).toEqual({ automatico: true, modo: 'hora_fija', hora: 9 });
    await page.getByTestId('switch-automatico').click();
    await expect(page.getByText('Automático apagado en esta conexión.').first()).toBeVisible();
    expect(llamadas.filter((l) => l.ruta === '/conexiones/c1/automatico').at(-1)?.cuerpo).toEqual({ automatico: false });
  });

  test('automático por intervalo: menos de 15 min da error en línea sin llamar; 120 guarda el intervalo (mata: validar solo en el servidor)', async ({ page }) => {
    const llamadas = await mockDrives(page, { conexiones: [conexion({ automatico: true, autoModo: 'hora_fija', autoHora: 6, autoArrancado: true })] });
    await page.goto(`${RUTA}?c=c1`);
    await page.getByLabel('Intervalo').check();
    await page.getByLabel('Cada cuántos minutos').fill('5');
    await page.getByRole('button', { name: 'Guardar automático' }).click();
    await expect(page.getByText('Indica al menos 15 minutos.')).toBeVisible();
    expect(llamadas.some((l) => l.ruta.endsWith('/automatico'))).toBe(false);
    await page.getByLabel('Cada cuántos minutos').fill('120');
    await page.getByRole('button', { name: 'Guardar automático' }).click();
    await expect(page.getByText('Frecuencia guardada.').first()).toBeVisible();
    expect(llamadas.find((l) => l.ruta.endsWith('/automatico'))?.cuerpo).toEqual({ automatico: true, modo: 'intervalo', intervaloMinutos: 120 });
  });

  test('sin acceso: aviso persistente con «Probar acceso»; al fallar la prueba el aviso se queda y no hay volcado del API (mata: aviso solo en toast)', async ({ page }) => {
    await mockDrives(page, {
      conexiones: [conexion({ estado: 'error_acceso', lastErrorCode: 'acceso_denegado' })],
      probar: { ok: false, archivosPdf: 0, muestra: [], errorCodigo: 'acceso_denegado', detalle: 'detalle-interno-del-proveedor' },
    });
    await page.goto(`${RUTA}?c=c1`);
    const aviso = page.getByRole('alert').filter({ hasText: 'FLITO no pudo leer esta carpeta.' });
    await expect(aviso).toBeVisible();
    await aviso.getByRole('button', { name: 'Probar acceso' }).click();
    await expect(aviso).toBeVisible();
    await expect(page.getByText('detalle-interno-del-proveedor')).toHaveCount(0);
    await expect(page.getByText('acceso_denegado')).toHaveCount(0);
  });

  test('503 al probar: aviso de proveedor no disponible, sin romper la pantalla (mata: error 503 sin copy)', async ({ page }) => {
    await mockDrives(page);
    await page.route(/\/api\/flito\/drives-secretarias\/conexiones\/c1\/probar$/, (route) => route.fulfill(json({ error: 'x', motivo: 'no_disponible' }, 503)));
    await page.goto(`${RUTA}?c=c1`);
    await page.getByRole('button', { name: 'Probar acceso' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Google Drive no está disponible en este ambiente.' })).toBeVisible();
  });

  test('desactivar: sale del catálogo; con «Mostrar desactivadas» se ve y se reactiva (mata: soft-delete sin UI)', async ({ page }) => {
    const llamadas = await mockDrives(page);
    await page.goto(`${RUTA}?c=c1`);
    await page.getByTestId('btn-desactivar').click();
    await page.getByTestId('btn-confirmar-desactivar').click();
    await expect(page.getByText('Conexión desactivada.').first()).toBeVisible();
    await expect(page.getByRole('option', { name: /Soportes Medellín/ })).toHaveCount(0);
    expect(llamadas.some((l) => l.ruta === '/conexiones/c1/desactivar')).toBe(true);
    await page.getByTestId('toggle-mostrar-desactivadas').check();
    await expect(page.getByRole('option', { name: /Soportes Medellín/ })).toBeVisible();
    await page.getByRole('option', { name: /Soportes Medellín/ }).click();
    // «desactivada» aparece en chips, alerta, toast y en «Mostrar desactivadas»: se acota a elementos únicos.
    await expect(page.getByRole('option', { name: /Soportes Medellín/ }).getByText('Desactivada', { exact: true })).toBeVisible();
    await expect(page.getByText('Esta conexión está desactivada.')).toBeVisible();
    await page.getByTestId('btn-reactivar').click();
    await expect(page.getByText('Conexión reactivada.').first()).toBeVisible();
    expect(llamadas.some((l) => l.ruta === '/conexiones/c1/reactivar')).toBe(true);
  });

  test('móvil 375 px: sin scroll horizontal de página y el catálogo se apila sobre el detalle (mata: columnas fijas)', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await mockDrives(page, { archivos: [archivo({ nombre: 'un-nombre-de-archivo-bastante-largo-para-probar-el-desborde-en-movil.pdf' })] });
    await page.goto(`${RUTA}?c=c1`);
    await expect(page.getByRole('heading', { name: /Medellín/ })).toBeVisible();
    await expect(page.getByTestId('panel-archivos')).toBeVisible();
    const desborda = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(desborda).toBe(false);
  });
});
