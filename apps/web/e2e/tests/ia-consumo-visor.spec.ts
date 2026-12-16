// Épica #14548, bloque C1 (C1-02 a C1-06, C1-08) — Visor de consumo de IA en `/admin/consumo-ia`.
//
// Red mockeada (`page.route`), como el resto de la suite: la API de `/api/ia-consumo` no se toca.
//   C1-02  Sin `ia_consumo`: acceso denegado y NINGUNA petición al visor.
//   C1-03  Rango por defecto (últimos 7 días en Colombia) en el cuerpo; filtros fuera de la URL y del storage;
//          validación local del rango sin llamar a la API y con la tabla en su último resultado válido.
//   C1-04  Los cuatro estados (cargando, error sin filas viejas, vacío, lleno), «Cargar más» por cursor sin total,
//          error al cargar más que conserva las filas, y copy decidido por `codigo` (nunca el texto del API).
//   C1-05  Panel sin texto de prompt/respuesta; bloque Contenido solo con `verContenido`; restringido explicado.
//   C1-06  La paleta ofrece «Consumo de IA» solo con el permiso.
//   Panel de filtros: «Aplicar filtros» deshabilitado mientras el modelo no es válido.
//
// C1-07 (axe) no va aquí: `helpers/axe.ts` exige `QA_AXE_PATH` o `QA_AXE_CDN=1` y FALLA sin ellos, y el CI no
// ejecuta la suite E2E ni provee axe. Meterlo pondría en rojo la corrida por defecto de este spec.
import type { Page, Request } from '@playwright/test';
import type { IaCapacidades, IaCatalogos, IaRegistroDetalle, IaRegistroLista } from '@operaciones/shared-types';
import { test, expect } from '../helpers/fixtures';
import { ADMIN_USER, FINANCIERA_USER, loginAs } from '../helpers/auth';

const RUTA = '/admin/consumo-ia';
const ZONA = 'America/Bogota';

const hoyCo = (): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const sumar = (iso: string, n: number): string => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

const HOY = hoyCo();
const TODAS: IaCapacidades = { verContenido: true, exportar: true };

const catalogos = (capacidades: IaCapacidades = TODAS): IaCatalogos => ({
  origenes: ['usuario', 'job', 'sistema', 'ciudadano', 'prueba_prompt'],
  resultados: ['exito', 'rate_limit', 'timeout', 'red', 'error_proveedor', 'rechazado', 'respuesta_invalida', 'cancelado', 'no_configurado'],
  tiposTarea: ['ocr', 'clasificacion', 'chat'],
  proveedores: ['anthropic', 'openai'],
  procesos: [{ proceso: 'ocr_factura_soat', modulo: 'soat' }, { proceso: 'validar_identidad', modulo: 'tramites' }],
  modulos: ['soat', 'tramites', 'desconocido'],
  ventana: { desde: sumar(HOY, -91), hasta: HOY, meses: 3 },
  exportacion: { maxFilas: 2000 },
  capacidades,
});

function fila(i: number, extra: Partial<IaRegistroLista> = {}): IaRegistroLista {
  return {
    id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    correlacionId: 'corr-e2e-1', intento: 1, pasada: 1,
    fechaInicio: `${HOY}T15:42:15.000Z`, fechaFin: `${HOY}T15:42:17.100Z`, latenciaMs: 2100,
    aplicativo: 'flito', servicio: 'api', ambiente: 'dev', tenantId: null,
    usuarioId: '7', usuarioLogin: 'operador.demo', origen: 'usuario', modulo: 'soat', proceso: 'ocr_factura_soat', tipoTarea: 'ocr',
    placa: 'TST123', entidadTipo: 'tramite', entidadId: '4f1c', archivoMime: 'application/pdf', archivoBytes: 186_000, archivoPaginas: 2,
    archivoSha256: null, proveedor: 'anthropic', modeloSolicitado: 'claude-haiku-4-5-20251001', modeloRespondido: 'claude-haiku-4-5-20251001',
    idRespuestaProveedor: null, maxTokens: 1024, promptCodigo: 'factura_soat', promptVersion: 'v3', promptHash: null,
    httpStatus: 200, resultado: 'exito', stopReason: 'end_turn', errorCodigo: null,
    tokensEntrada: 3412, tokensSalida: 288, tokensCacheLectura: 0, tokensCacheEscritura: 0, costoUsdEstimado: '0.0049',
    ...extra,
  };
}

/** Fila con un proceso único (`proc_<i>`): su presencia en la tabla identifica de qué respuesta viene. */
const filaN = (i: number, extra: Partial<IaRegistroLista> = {}) => fila(i, { proceso: `proc_${i}`, ...extra });

const FILAS = [fila(1), fila(2, { resultado: 'error_proveedor', costoUsdEstimado: null, usuarioLogin: null, origen: 'job' })];

interface Peticion { metodo: string; ruta: string; cuerpo: unknown }
type Respuesta = { status: number; cuerpo: unknown };
type CuerpoBusqueda = { desde: string; hasta: string; cursor?: string; filtros?: Record<string, string> };

interface OpcionesMock {
  /** Respuesta de la n-ésima búsqueda (1, 2, …). Puede esperar para dejar la tabla en «cargando». */
  buscar: (n: number) => Respuesta | Promise<Respuesta>;
  capacidades?: IaCapacidades;
  /** Proceso del registro que devuelve el detalle. */
  procesoDetalle?: string;
}

/** Mocks del visor y registro de cada petición a `/api/ia-consumo`. */
async function mockVisor(page: Page, opciones: OpcionesMock): Promise<Peticion[]> {
  const peticiones: Peticion[] = [];
  let n = 0;
  await page.route(/\/api\/ia-consumo\//, async (route) => {
    const req: Request = route.request();
    const ruta = new URL(req.url()).pathname;
    peticiones.push({ metodo: req.method(), ruta, cuerpo: req.postDataJSON?.() ?? null });
    const json = (status: number, cuerpo: unknown) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(cuerpo) });
    if (ruta.endsWith('/catalogos')) return json(200, catalogos(opciones.capacidades));
    if (ruta.endsWith('/registros/buscar')) {
      n += 1;
      const r = await opciones.buscar(n);
      return json(r.status, r.cuerpo);
    }
    if (/\/registros\/[0-9a-f-]+$/.test(ruta)) {
      const detalle: IaRegistroDetalle = {
        ...FILAS[0], proceso: opciones.procesoDetalle ?? 'ocr_factura_soat',
        errorMensaje: null, metadatos: { paginas: 2 }, metadatosBytes: 14, tieneContenido: true,
        bytesPrompt: 12_700, bytesRespuesta: 3_200, posiblementeRecortado: false, relacionados: [],
      };
      return json(200, detalle);
    }
    return json(404, { error: 'x', codigo: 'no_encontrado' });
  });
  return peticiones;
}

const busquedas = (p: Peticion[]): CuerpoBusqueda[] =>
  p.filter((x) => x.ruta.endsWith('/registros/buscar')).map((x) => x.cuerpo as CuerpoBusqueda);
const tabla = (page: Page) => page.getByRole('table', { name: 'Llamadas a IA' });
const buscador = (page: Page) => page.getByRole('searchbox', { name: 'Usuario (login o id exacto)' });
const unaPagina = (items: IaRegistroLista[], siguienteCursor: string | null = null): Respuesta =>
  ({ status: 200, cuerpo: { items, siguienteCursor } });

async function abrirPrimerDetalle(page: Page) {
  await tabla(page).getByRole('button', { name: /^Ver detalle de la llamada del/ }).first().click();
  return page.getByRole('dialog', { name: 'Detalle de la llamada' });
}

test.describe('Visor de consumo de IA — C1 (Épica #14548)', () => {
  test.use({ viewport: { width: 1366, height: 768 } });

  // ── C1-03 / C1-08: búsqueda, filtros y URL ──────────────────────────────────────────────────────────

  test('admin busca con el rango por defecto, ve filas y los filtros no tocan la URL', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    const peticiones = await mockVisor(page, { buscar: () => unaPagina(FILAS) });
    await page.goto(RUTA);

    await expect(page.getByRole('heading', { level: 1, name: 'Consumo de IA' })).toBeVisible();
    await expect(tabla(page).getByText('ocr_factura_soat').first()).toBeVisible();
    await expect(tabla(page).getByText('Tarea programada')).toBeVisible();
    await expect(page.getByText('No hay más llamadas en este rango.')).toBeVisible();

    // Rango por defecto: últimos 7 días en Colombia, en el cuerpo (C1-03).
    expect(busquedas(peticiones)[0]).toEqual({ desde: sumar(HOY, -6), hasta: HOY });

    // Usuario con Enter → búsqueda con el filtro en el cuerpo y chip; la URL no cambia (C1-03, C1-08).
    await buscador(page).fill('operador.demo');
    await buscador(page).press('Enter');
    await expect(page.getByRole('button', { name: 'Quitar filtro Usuario: operador.demo' })).toBeVisible();
    await expect.poll(() => busquedas(peticiones).length).toBe(2);
    expect(busquedas(peticiones)[1]).toMatchObject({ filtros: { usuario: 'operador.demo' } });

    // Panel de filtros → placa normalizada.
    await page.getByRole('button', { name: /Filtros/ }).click();
    await page.getByLabel('Placa').fill('tst 123');
    await page.getByRole('button', { name: 'Aplicar filtros' }).click();
    await expect.poll(() => busquedas(peticiones).length).toBe(3);
    expect(busquedas(peticiones)[2]).toMatchObject({ filtros: { usuario: 'operador.demo', placa: 'TST123' } });

    const url = new URL(page.url());
    expect(url.pathname).toBe(RUTA);
    expect(url.search).toBe('');
    expect(url.hash).toBe('');
    expect(page.url()).not.toMatch(/operador|TST123|desde|hasta/i);

    // Abrir el detalle tampoco cambia la URL; el panel no trae texto de prompt ni respuesta, solo tamaños.
    const panel = await abrirPrimerDetalle(page);
    await expect(panel.getByText(/Prompt 12,4 KB · Respuesta 3,1 KB/)).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(RUTA);
    expect(new URL(page.url()).search).toBe('');
  });

  test('«Aplicar filtros» queda deshabilitado con un modelo inválido y se habilita al corregirlo', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    const peticiones = await mockVisor(page, { buscar: () => unaPagina(FILAS) });
    await page.goto(RUTA);
    await expect(tabla(page).getByText('ocr_factura_soat').first()).toBeVisible();

    await page.getByRole('button', { name: /Filtros/ }).click();
    const modelo = page.getByLabel('Modelo');
    const aplicar = page.getByRole('button', { name: 'Aplicar filtros' });
    await modelo.fill('Claude Haiku!');
    await expect(page.getByText('Usa solo minúsculas, números, punto y guion (p. ej. claude-haiku-4-5).')).toBeVisible();
    await expect(modelo).toHaveAttribute('aria-invalid', 'true');
    await expect(aplicar).toBeDisabled();
    // Enter en el formulario tampoco aplica mientras haya error.
    await modelo.press('Enter');
    await page.waitForTimeout(300);
    expect(busquedas(peticiones)).toHaveLength(1);

    await modelo.fill('Claude-Haiku-4-5');
    await expect(aplicar).toBeEnabled();
    await aplicar.click();
    await expect.poll(() => busquedas(peticiones).length).toBe(2);
    expect(busquedas(peticiones)[1]).toMatchObject({ filtros: { modelo: 'claude-haiku-4-5' } });
  });

  test('C1-03 validación local del rango: mensajes, sin llamar a la API y la tabla conserva lo último válido', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    const peticiones = await mockVisor(page, { buscar: () => unaPagina([filaN(1)]) });
    await page.goto(RUTA);
    await expect(tabla(page).getByText('proc_1')).toBeVisible();
    expect(busquedas(peticiones)[0]).toEqual({ desde: sumar(HOY, -6), hasta: HOY });
    expect(page.url()).toMatch(/\/admin\/consumo-ia$/);
    const storage = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
    expect(storage).not.toContain(sumar(HOY, -6));

    await page.getByLabel('Rango de fechas').click();
    const dia = async (iso: string) => {
      for (let i = 0; i < 8; i++) {
        const b = page.locator(`button[aria-label="${iso}"]`);
        if (await b.count()) { await b.click(); return; }
        const primero = await page.locator('.kit-rango__dia').first().getAttribute('aria-label');
        await page.getByRole('button', { name: iso < (primero ?? '') ? 'Mes anterior' : 'Mes siguiente' }).click();
      }
      throw new Error(`no encontré el día ${iso} en el calendario`);
    };
    const quitarRango = () => page.getByRole('button', { name: 'Quitar el rango' }).click();
    const alerta = page.locator('section[aria-label="Filtros de búsqueda"] [role="alert"]');

    await quitarRango(); await dia(sumar(HOY, -40)); await dia(HOY);
    await expect(alerta).toHaveText('Una consulta admite hasta 31 días. Acota el rango.');
    await quitarRango(); await dia(HOY); await dia(sumar(HOY, 1));
    await expect(alerta).toHaveText('La fecha de fin no puede ser futura.');
    await quitarRango(); await dia(sumar(HOY, -95)); await dia(sumar(HOY, -90));
    await expect(alerta).toHaveText(/^Solo se puede consultar desde el \d{1,2} [a-z]{3} \d{4}, los últimos 3 meses\.$/);
    await page.waitForTimeout(300);
    expect(busquedas(peticiones)).toHaveLength(1);
    await expect(tabla(page).getByText('proc_1')).toBeVisible();

    await quitarRango(); await dia(sumar(HOY, -3)); await dia(HOY);
    await expect(alerta).toHaveCount(0);
    await expect.poll(() => busquedas(peticiones).length).toBe(2);
    expect(busquedas(peticiones)[1]).toEqual({ desde: sumar(HOY, -3), hasta: HOY });
    expect(new URL(page.url()).search).toBe('');
  });

  // ── C1-04: los cuatro estados, «Cargar más» y copy por código ──────────────────────────────────────

  test('C1-04 cargando: tabla ocupada y sin filas mientras la búsqueda no responde', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    let soltar!: () => void;
    const espera = new Promise<void>((r) => { soltar = r; });
    await mockVisor(page, { buscar: async () => { await espera; return unaPagina([filaN(1)]); } });
    await page.goto(RUTA);
    const seccion = page.getByRole('region', { name: 'Llamadas a IA' });
    await expect(seccion.locator('[aria-busy="true"]').first()).toBeAttached();
    await expect(page.getByText('proc_1')).toHaveCount(0);
    soltar();
    await expect(tabla(page).getByText('proc_1')).toBeVisible();
  });

  test('C1-04 vacío: mensaje de la spec y «Limpiar filtros» solo con filtros aplicados', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    const peticiones = await mockVisor(page, { buscar: () => unaPagina([]) });
    await page.goto(RUTA);
    await expect(page.getByText('No hay registros en este rango')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Limpiar filtros' })).toHaveCount(0);
    await buscador(page).fill('nadie');
    await buscador(page).press('Enter');
    await expect.poll(() => busquedas(peticiones).length).toBe(2);
    await page.getByRole('button', { name: 'Limpiar filtros' }).click();
    await expect.poll(() => busquedas(peticiones).length).toBe(3);
    expect(busquedas(peticiones)[2].filtros).toBeUndefined();
  });

  test('C1-04 «Cargar más» pide con el cursor, añade filas y nunca muestra un total', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    const peticiones = await mockVisor(page, {
      buscar: (n) => (n === 1 ? unaPagina([filaN(1), filaN(2)], 'cur-1') : unaPagina([filaN(3)])),
    });
    await page.goto(RUTA);
    await expect(page.getByText('Se muestran 2 llamadas, de la más reciente a la más antigua.')).toBeVisible();
    await expect(page.getByText(/\bde \d+ llamadas|\btotal\b/i)).toHaveCount(0);
    await page.getByRole('button', { name: 'Cargar más' }).click();
    await expect(tabla(page).getByText('proc_3')).toBeVisible();
    await expect(tabla(page).getByText('proc_1')).toBeVisible();
    const [primera, segunda] = busquedas(peticiones);
    expect(segunda).toEqual({ desde: primera.desde, hasta: primera.hasta, cursor: 'cur-1' });
    await expect(page.getByText('No hay más llamadas en este rango.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Cargar más' })).toHaveCount(0);
  });

  test('C1-04 error al cargar más conserva las filas; cursor_invalido ofrece «Buscar de nuevo»; nunca el texto crudo', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    const peticiones = await mockVisor(page, {
      buscar: (n) => {
        if (n === 1) return unaPagina([filaN(1), filaN(2)], 'cur-1');
        if (n === 2) return { status: 500, cuerpo: { error: 'detalle interno', codigo: 'consulta_fallida' } };
        if (n === 3) return { status: 400, cuerpo: { error: 'cursor crudo', codigo: 'cursor_invalido' } };
        return unaPagina([filaN(9)]);
      },
    });
    await page.goto(RUTA);
    await page.getByRole('button', { name: 'Cargar más' }).click();
    await expect(page.getByText('No pudimos traer más llamadas. Vuelve a intentarlo.')).toBeVisible();
    await expect(tabla(page).getByText('proc_1')).toBeVisible();
    await expect(tabla(page).getByText('proc_2')).toBeVisible();
    await expect(page.getByText('detalle interno')).toHaveCount(0);

    await page.getByRole('button', { name: 'Reintentar' }).click();
    await expect(page.getByText('La página ya no es válida. Vuelve a buscar desde el principio.')).toBeVisible();
    await expect(tabla(page).getByText('proc_1')).toBeVisible();
    await expect(page.getByText('cursor crudo')).toHaveCount(0);

    await page.getByRole('button', { name: 'Buscar de nuevo' }).click();
    await expect(tabla(page).getByText('proc_9')).toBeVisible();
    await expect(tabla(page).getByText('proc_1')).toHaveCount(0);
    expect(busquedas(peticiones)[3].cursor).toBeUndefined();
  });

  test('un error de búsqueda tras una con filas deja la tabla sin filas y con Reintentar', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    await mockVisor(page, {
      buscar: (n) => (n === 1
        ? unaPagina(FILAS, 'c1')
        : { status: 500, cuerpo: { error: 'detalle interno', codigo: 'consulta_fallida' } }),
    });
    await page.goto(RUTA);
    await expect(tabla(page).getByText('ocr_factura_soat').first()).toBeVisible();
    await expect(page.getByText('Se muestran 2 llamadas, de la más reciente a la más antigua.')).toBeVisible();

    await buscador(page).fill('otro.usuario');
    await buscador(page).press('Enter');

    await expect(page.getByText('No se pudo consultar el registro. Inténtalo de nuevo.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reintentar' })).toBeVisible();
    await expect(page.getByText('ocr_factura_soat')).toHaveCount(0);
    await expect(page.getByText('detalle interno')).toHaveCount(0);
  });

  test('C1-04 copy por código: rango_demasiado_amplio sin Reintentar; 429 con Reintentar; nunca el texto del API', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    await mockVisor(page, {
      buscar: (n) => (n === 1
        ? { status: 400, cuerpo: { error: 'RAW-1', codigo: 'rango_demasiado_amplio' } }
        : { status: 429, cuerpo: { error: 'RAW-2' } }),
    });
    await page.goto(RUTA);
    await expect(page.getByText('Una consulta admite hasta 31 días. Acota el rango.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
    await expect(page.getByText('RAW-1')).toHaveCount(0);

    await buscador(page).fill('x');
    await buscador(page).press('Enter');
    await expect(page.getByText('Demasiadas consultas seguidas. Espera un minuto y vuelve a intentarlo.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reintentar' })).toBeVisible();
    await expect(page.getByText('RAW-2')).toHaveCount(0);
  });

  // ── C1-05: panel de detalle ───────────────────────────────────────────────────────────────────────

  test('C1-05 sin verContenido: el panel no tiene el bloque Contenido', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    await mockVisor(page, { capacidades: { verContenido: false, exportar: false }, buscar: () => unaPagina([filaN(1)]) });
    await page.goto(RUTA);
    const panel = await abrirPrimerDetalle(page);
    await expect(panel.getByRole('heading', { name: 'Consumo' })).toBeVisible();
    await expect(panel.getByRole('heading', { name: 'Contenido' })).toHaveCount(0);
    await expect(panel.getByText(/Prompt 12,4 KB/)).toHaveCount(0);
    await expect(panel.getByRole('button', { name: /Ver contenido/ })).toHaveCount(0);
  });

  test('C1-05 proceso restringido: explicación, sin tamaños ni botón', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    await mockVisor(page, { procesoDetalle: 'validar_identidad', buscar: () => unaPagina([filaN(1)]) });
    await page.goto(RUTA);
    const panel = await abrirPrimerDetalle(page);
    await expect(panel.getByText('El contenido de este tipo de consulta no se muestra desde aquí, por política de datos personales.')).toBeVisible();
    await expect(panel.getByText(/Prompt 12,4 KB/)).toHaveCount(0);
    await expect(panel.getByRole('button', { name: /Ver contenido/ })).toHaveCount(0);
  });

  // ── C1-02 / C1-06: permiso y menú ─────────────────────────────────────────────────────────────────

  test('sin el permiso ia_consumo: acceso denegado y ninguna petición al visor', async ({ page }) => {
    const peticiones: string[] = [];
    page.on('request', (r) => { if (r.url().includes('/api/ia-consumo')) peticiones.push(r.url()); });
    await loginAs(page, FINANCIERA_USER);
    await page.goto(RUTA);
    await expect(page.getByRole('heading', { name: 'No tienes acceso a Consumo de IA' })).toBeVisible();
    await page.waitForTimeout(300);
    expect(peticiones).toEqual([]);
  });

  test('C1-06 la paleta ofrece «Consumo de IA» en Administración para admin y lleva a la ruta', async ({ page }) => {
    await loginAs(page, ADMIN_USER);
    await mockVisor(page, { buscar: () => unaPagina([]) });
    await page.goto('/');
    await page.getByRole('button', { name: /^Buscar o ir a sección/ }).click();
    const paleta = page.getByRole('dialog', { name: 'Paleta de comandos' });
    await paleta.getByRole('combobox').or(paleta.getByRole('textbox')).first().fill('consumo');
    const opcion = paleta.getByRole('option').filter({ hasText: 'Consumo de IA' });
    await expect(opcion).toHaveCount(1);
    await expect(opcion).toContainText(/Administración/);
    await opcion.click();
    await expect(page).toHaveURL(/\/admin\/consumo-ia$/);
  });

  test('C1-06 sin el permiso la paleta no ofrece «Consumo de IA»', async ({ page }) => {
    await loginAs(page, FINANCIERA_USER);
    await page.goto('/');
    await page.getByRole('button', { name: /^Buscar o ir a sección/ }).click();
    const paleta = page.getByRole('dialog', { name: 'Paleta de comandos' });
    await paleta.getByRole('combobox').or(paleta.getByRole('textbox')).first().fill('consumo');
    await expect(paleta.getByRole('option').filter({ hasText: 'Consumo de IA' })).toHaveCount(0);
  });
});
