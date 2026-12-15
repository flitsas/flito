import { test, expect } from '../helpers/fixtures';
import { loginAs, OPERACIONES_USER, funcionesDe } from '../helpers/auth';
import { abrirConfiguracion, RUTA_CONSOLA } from '../helpers/consolaLogistica';
import type { MotivoLlegadaDto } from '@operaciones/shared-types';

// HU #14120 — el catálogo «Motivos de viaje» (antes «Motivos de llegada»): gated, GET al entrar, CRUD sin DELETE, 4 estados,
// 409 en línea. Épica #15021 (bloque 5): es una entrada del menú «Configuración». Épica #15055, B3: dónde se usa cada motivo.

const FUNCION = 'logistica.motivos.gestionar';
const SIN_FUNCION = funcionesDe(OPERACIONES_USER).filter((f) => f !== FUNCION);

const motivo = (id: string, nombre: string, orden: number, parte: Partial<MotivoLlegadaDto> = {}): MotivoLlegadaDto => ({
  id, nombre, activo: true, orden, usaEnLlegada: true, usaEnViajeAdicional: false, exigeDetalle: false, ...parte,
});
const SEED = [
  motivo('11111111-1111-4111-8111-111111111111', 'Sin dirección de entrega al recoger', 10),
  motivo('22222222-2222-4222-8222-222222222222', 'Destino lejano (transportadora externa)', 20, { usaEnLlegada: false, usaEnViajeAdicional: true }),
  motivo('33333333-3333-4333-8333-333333333333', 'Otro', 30, { usaEnViajeAdicional: true, exigeDetalle: true }),
];

const FACETAS = {
  estados: ['pendiente', 'registrada', 'despachada', 'entregada', 'novedad'],
  empresas: [],
  organismos: [],
  companiasCerrables: [],
  mensajeros: [],
};

async function mockConsola(page: import('@playwright/test').Page) {
  await page.route(/\/api\/flito\/logistica\/facetas/, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FACETAS) }));
  await page.route(/\/api\/flito\/logistica\/actas$/, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route(/\/api\/flito\/logistica\/buscar$/, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], total: 0, page: 1, pageSize: 50 }) }));
}

function json(body: unknown, status = 200) {
  return { status, contentType: 'application/json' as const, body: JSON.stringify(body) };
}

async function mockMotivos(
  page: import('@playwright/test').Page,
  inicial: typeof SEED = SEED,
  opts: { getStatus?: number; holdGet?: Promise<void> } = {},
) {
  const st = {
    lista: inicial.map((m) => ({ ...m })),
    gets: 0,
    posts: [] as Record<string, unknown>[],
    patches: [] as Array<{ url: string; body: Record<string, unknown> }>,
    getUrls: [] as string[],
  };
  await page.route(/\/api\/flito\/logistica\/motivos-llegada(?:\/|\?|$)/, async (route) => {
    const req = route.request();
    const url = req.url();
    const method = req.method();
    if (method === 'GET') {
      st.gets += 1;
      st.getUrls.push(url);
      if (opts.holdGet) await opts.holdGet;
      if (opts.getStatus === 403) return route.fulfill(json({ error: 'forbidden' }, 403));
      if (opts.getStatus && opts.getStatus >= 500) return route.fulfill(json({ error: 'boom' }, opts.getStatus));
      return route.fulfill(json(st.lista));
    }
    if (method === 'POST') {
      const body = req.postDataJSON() as Record<string, unknown>;
      st.posts.push(body);
      const nombre = String(body.nombre ?? '');
      if (st.lista.some((m) => m.nombre.toLowerCase() === nombre.toLowerCase())) {
        return route.fulfill(json({ error: `Ya existe un motivo de llegada llamado "${nombre}".` }, 409));
      }
      const creado = motivo('44444444-4444-4444-8444-444444444444', nombre, Number(body.orden ?? 0), {
        usaEnLlegada: Boolean(body.usaEnLlegada), usaEnViajeAdicional: Boolean(body.usaEnViajeAdicional),
      });
      st.lista.push(creado);
      return route.fulfill(json(creado, 201));
    }
    if (method === 'PATCH') {
      const body = (req.postDataJSON() ?? {}) as Record<string, unknown>;
      st.patches.push({ url, body });
      const idMatch = /motivos-llegada\/([^/?]+)/.exec(url);
      const id = idMatch?.[1] ?? '';
      const fila = st.lista.find((m) => m.id === id);
      if (!fila) return route.fulfill(json({ error: 'Motivo de llegada no encontrado' }, 404));
      if (url.endsWith('/estado')) {
        fila.activo = Boolean(body.activo);
        return route.fulfill(json(fila));
      }
      if (typeof body.nombre === 'string') {
        const nombre = body.nombre;
        if (st.lista.some((m) => m.id !== id && m.nombre.toLowerCase() === nombre.toLowerCase())) {
          return route.fulfill(json({ error: `Ya existe un motivo de llegada llamado "${nombre}".` }, 409));
        }
        fila.nombre = nombre;
      }
      if (typeof body.orden === 'number') fila.orden = body.orden;
      if (typeof body.usaEnLlegada === 'boolean') fila.usaEnLlegada = body.usaEnLlegada;
      if (typeof body.usaEnViajeAdicional === 'boolean') fila.usaEnViajeAdicional = body.usaEnViajeAdicional;
      return route.fulfill(json(fila));
    }
    return route.fallback();
  });
  return st;
}

// Recarga la consola (los `loginAs` de un mismo test cambian los mocks) y entra por el menú «Configuración».
async function entrarAMotivos(page: import('@playwright/test').Page) {
  await page.goto(RUTA_CONSOLA);
  await abrirConfiguracion(page, 'motivos');
}

const menuConfiguracion = (page: import('@playwright/test').Page) =>
  page.getByRole('menu', { name: 'Configuración de Logística' });

test.describe('FLITO — Logística · Motivos de viaje (HU #14120)', () => {
  test('AC4: sin la función no hay entrada en Configuración ni GET', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER, { funciones: SIN_FUNCION });
    await mockConsola(page);
    const st = await mockMotivos(page);
    await page.goto(RUTA_CONSOLA);
    await expect(page.getByRole('heading', { name: 'Logística', level: 1 })).toBeVisible();
    // Operaciones conserva «Viajes adicionales»: el menú existe, sin la entrada de motivos.
    await page.getByTestId('configuracion-logistica').click();
    await expect(menuConfiguracion(page).getByRole('menuitem', { name: 'Viajes adicionales', exact: true })).toBeVisible();
    await expect(menuConfiguracion(page).getByRole('menuitem', { name: 'Motivos de viaje', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Nuevo motivo' })).toHaveCount(0);
    expect(st.gets).toBe(0);
  });

  test('AC4/AC1: entrada de Configuración, GET al entrar y no antes, sin soloActivos', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    const st = await mockMotivos(page);
    await page.goto(RUTA_CONSOLA);
    await expect(page.getByRole('heading', { name: 'Logística', level: 1 })).toBeVisible();
    expect(st.gets).toBe(0);
    await page.getByTestId('configuracion-logistica').click();
    const entrada = menuConfiguracion(page).getByRole('menuitem', { name: 'Motivos de viaje', exact: true });
    await expect(entrada).toBeVisible();
    expect(st.gets).toBe(0);
    await entrada.click();
    await expect(page).toHaveURL(/\/flito\/logistica\/configuracion\/motivos$/);
    await expect.poll(() => st.gets).toBeGreaterThanOrEqual(1);
    expect(st.getUrls.every((u) => !u.includes('soloActivos'))).toBe(true);
    await expect(page.getByRole('heading', { name: 'Motivos de viaje' })).toHaveCount(1);
    await expect(page.getByText('Por qué un documento pasa por FLIT y por qué se cobra un viaje adicional. Se ofrecen en el orden de esta lista.')).toBeVisible();
    await expect(page.getByText('Sin dirección de entrega al recoger')).toBeVisible();
    await expect(page.getByText(SEED[0].id)).toHaveCount(0);
    await expect(page.getByRole('columnheader', { name: 'Orden' })).toHaveCount(0);
    // Dónde se usa cada uno, y lo que «Otro» pide en los viajes adicionales.
    const filas = page.getByRole('table', { name: 'Motivos de viaje' }).getByRole('row');
    await expect(filas.nth(1)).toContainText('Al pasar por FLIT');
    await expect(filas.nth(2)).toContainText('En viajes adicionales');
    await expect(filas.nth(3)).toContainText('En los dos');
    await expect(filas.nth(3)).toContainText('En viajes adicionales pide escribir cuál fue.');
    await expect(page.getByRole('button', { name: /Eliminar/ })).toHaveCount(0);
    await expect(page.getByPlaceholder(/buscar/i)).toHaveCount(0);
  });

  test('AC3: esqueleto, error con Reintentar, 403 sin Reintentar, vacío y lleno', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);

    let release: () => void = () => {};
    const hold = new Promise<void>((r) => { release = r; });
    const stHold = await mockMotivos(page, SEED, { holdGet: hold });
    await entrarAMotivos(page);
    await expect(page.getByRole('status', { name: 'Cargando motivos de viaje…' })).toBeVisible();
    release();
    await expect(page.getByText('Sin dirección de entrega al recoger')).toBeVisible();
    expect(stHold.gets).toBeGreaterThan(0);

    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    const stErr = await mockMotivos(page, SEED, { getStatus: 500 });
    let siguiente = 500;
    await page.unroute(/\/api\/flito\/logistica\/motivos-llegada(?:\/|\?|$)/);
    await page.route(/\/api\/flito\/logistica\/motivos-llegada(?:\/|\?|$)/, (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      stErr.gets += 1;
      if (siguiente >= 500) return route.fulfill(json({ error: 'boom' }, 500));
      return route.fulfill(json(SEED));
    });
    await entrarAMotivos(page);
    const alerta = page.getByRole('alert').filter({ hasText: 'No pudimos cargar los motivos de viaje.' });
    await expect(alerta).toBeVisible();
    await expect(alerta.getByRole('button', { name: 'Reintentar' })).toBeVisible();
    siguiente = 200;
    await alerta.getByRole('button', { name: 'Reintentar' }).click();
    await expect(page.getByText('Otro', { exact: true })).toBeVisible();

    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    await mockMotivos(page, SEED, { getStatus: 403 });
    await entrarAMotivos(page);
    await expect(page.getByRole('alert').filter({ hasText: 'No tiene permiso para gestionar los motivos de viaje.' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(0);

    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    await mockMotivos(page, []);
    await entrarAMotivos(page);
    await expect(page.getByText('No hay motivos de viaje.')).toBeVisible();
    await expect(page.getByText('Cree el primero con «Nuevo motivo».')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Nuevo motivo' })).toBeVisible();
  });

  test('AC2: 409 en línea con copy exacto, modal abierto, sin error crudo', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    await mockMotivos(page);
    await entrarAMotivos(page);
    await page.getByRole('button', { name: 'Nuevo motivo' }).click();
    const modal = page.getByRole('dialog');
    await modal.getByLabel(/Nombre/).fill('otro');
    await modal.getByRole('checkbox', { name: 'En viajes adicionales' }).check();
    await modal.getByRole('button', { name: 'Crear motivo' }).click();
    await expect(modal.getByText('Ya existe un motivo de viaje con ese nombre. Cambie el nombre o edite el que ya está en la lista.')).toBeVisible();
    await expect(modal).toBeVisible();
    await expect(modal.getByLabel(/Nombre/)).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByText(/Ya existe un motivo de llegada llamado/)).toHaveCount(0);
  });

  test('AC1: crear al final, Subir/Bajar, desactivar y activar', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    const st = await mockMotivos(page);
    await entrarAMotivos(page);

    await page.getByRole('button', { name: 'Nuevo motivo' }).click();
    const crear = page.getByRole('dialog');
    await crear.getByLabel(/Nombre/).fill('Documentos incompletos en el organismo');
    // Un motivo nuevo entra sin casillas marcadas: hay que decir dónde se usa.
    await expect(crear.getByRole('checkbox', { name: 'Al pasar por FLIT' })).not.toBeChecked();
    await crear.getByRole('button', { name: 'Crear motivo' }).click();
    await expect(crear.getByText('Marque al menos un lugar.')).toBeVisible();
    expect(st.posts).toHaveLength(0);
    await crear.getByRole('checkbox', { name: 'En viajes adicionales' }).check();
    await expect(crear.getByText('Marque al menos un lugar.')).toHaveCount(0);
    await crear.getByRole('button', { name: 'Crear motivo' }).click();
    await expect.poll(() => st.posts.length).toBe(1);
    expect(st.posts[0]).toEqual({ nombre: 'Documentos incompletos en el organismo', orden: 40, usaEnLlegada: false, usaEnViajeAdicional: true });
    await expect(page.getByText('Motivo creado.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Cerrar aviso' })).toBeVisible();
    const filas = page.getByRole('row');
    await expect(filas.last()).toContainText('Documentos incompletos en el organismo');

    await expect(page.getByRole('button', { name: 'Subir Sin dirección de entrega al recoger' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Bajar Documentos incompletos en el organismo' })).toBeDisabled();
    await page.getByRole('button', { name: 'Bajar Sin dirección de entrega al recoger' }).click();
    await expect.poll(() => st.patches.length).toBe(2);
    expect(st.patches[0].body).toEqual({ orden: 20 });
    expect(st.patches[1].body).toEqual({ orden: 10 });
    await expect(page.getByText('Orden actualizado.')).toBeVisible();

    await page.getByRole('button', { name: 'Editar Destino lejano (transportadora externa)' }).click();
    const editar = page.getByRole('dialog');
    await expect(editar.getByRole('checkbox', { name: 'En viajes adicionales' })).toBeChecked();
    await editar.getByLabel(/Nombre/).fill('Destino lejano');
    await editar.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page.getByText('Cambios guardados.')).toBeVisible();

    await page.getByRole('button', { name: 'Acciones de Otro' }).click();
    await page.getByRole('menuitem', { name: 'Desactivar' }).click();
    const desact = page.getByRole('dialog');
    await expect(desact.getByText('Si desactiva «Otro», no se podrá elegir en ninguno de los dos. Lo ya registrado lo conserva.')).toBeVisible();
    await desact.getByRole('button', { name: 'Desactivar' }).click();
    await expect(page.getByText('Motivo desactivado.')).toBeVisible();

    await page.getByRole('button', { name: 'Activos', exact: true }).click();
    await expect(page.getByText('Otro', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Inactivos', exact: true }).click();
    await expect(page.getByText('Otro', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Acciones de Otro' }).click();
    await page.getByRole('menuitem', { name: 'Activar' }).click();
    await expect(page.getByRole('dialog').getByText('«Otro» se podrá elegir de nuevo al pasar por FLIT y en viajes adicionales.')).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Activar' }).click();
    await expect(page.getByText('Motivo activado.')).toBeVisible();
  });

  test('AC3: filtro sin filas muestra Ver todos; AC5 toast cerrable y 404 recarga', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    await mockMotivos(page);
    await entrarAMotivos(page);

    await page.getByRole('button', { name: 'Inactivos', exact: true }).click();
    await expect(page.getByText('Ningún motivo inactivo.')).toBeVisible();
    await page.getByRole('button', { name: 'Ver todos' }).click();
    await expect(page.getByText('Sin dirección de entrega al recoger')).toBeVisible();

    await page.unroute(/\/api\/flito\/logistica\/motivos-llegada(?:\/|\?|$)/);
    await mockMotivos(page, SEED);
    await page.route(/\/api\/flito\/logistica\/motivos-llegada\/11111111-1111-4111-8111-111111111111$/, (route) => {
      if (route.request().method() === 'PATCH') return route.fulfill(json({ error: 'gone' }, 404));
      return route.fallback();
    });
    await page.getByRole('button', { name: 'Editar Sin dirección de entrega al recoger' }).click();
    const modal = page.getByRole('dialog');
    await modal.getByLabel(/Nombre/).fill('Sin dirección');
    await modal.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page.getByText('Ese motivo ya no está. Recargamos la lista.')).toBeVisible();
    await page.getByRole('button', { name: 'Cerrar aviso' }).click();
    await expect(page.getByText('Ese motivo ya no está. Recargamos la lista.')).toHaveCount(0);
  });

  test('AC1: Subir/Bajar con filtro Activos usa el vecino de la lista completa', async ({ page }) => {
    const ID_Z = '55555555-5555-4555-8555-555555555555';
    const ID_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const ID_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const ID_C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const ID_Y = 'yyyyyyyy-yyyy-4yyy-8yyy-yyyyyyyyyyyy';
    const SEMILLA = [
      motivo(ID_Z, 'Zeta lejano', 5, { activo: false }),
      motivo(ID_A, 'Alfa recoger', 10),
      motivo(ID_B, 'Beta intermedio', 20, { activo: false }),
      motivo(ID_C, 'Charlie entrega', 30),
      motivo(ID_Y, 'Yankee extra', 40, { activo: false }),
    ];
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    const st = await mockMotivos(page, SEMILLA);
    await entrarAMotivos(page);
    await page.getByRole('button', { name: 'Activos', exact: true }).click();
    await expect(page.getByText('Alfa recoger')).toBeVisible();
    await expect(page.getByText('Charlie entrega')).toBeVisible();
    await expect(page.getByText('Beta intermedio')).toHaveCount(0);

    await expect(page.getByRole('button', { name: 'Subir Alfa recoger' })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Bajar Charlie entrega' })).toBeEnabled();

    await page.getByRole('button', { name: 'Bajar Alfa recoger' }).click();
    await expect.poll(() => st.patches.length).toBe(2);
    expect(st.patches[0].url).toContain(ID_A);
    expect(st.patches[0].body).toEqual({ orden: 20 });
    expect(st.patches[1].url).toContain(ID_B);
    expect(st.patches[1].body).toEqual({ orden: 10 });
    expect(st.patches.some((p) => p.url.includes(ID_C))).toBe(false);
  });

  test('editar dónde se usa: quitar los dos lo marca el servidor también (422 MOTIVO_SIN_USO)', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    await mockMotivos(page);
    await page.route(/\/api\/flito\/logistica\/motivos-llegada\/22222222-2222-4222-8222-222222222222$/, (route) => (
      route.request().method() === 'PATCH' ? route.fulfill(json({ error: 'crudo', codigo: 'MOTIVO_SIN_USO' }, 422)) : route.fallback()));
    await entrarAMotivos(page);
    await page.getByRole('button', { name: 'Editar Destino lejano (transportadora externa)' }).click();
    const modal = page.getByRole('dialog');
    await modal.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(modal.getByText('Marque al menos un lugar.')).toBeVisible();
    await expect(modal.getByRole('group', { name: 'Dónde se usa' })).toBeFocused();
    await expect(modal).not.toContainText('crudo');
  });

  test('AC5: Nombre vacío en línea; label asociado y foco', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    await mockMotivos(page);
    await entrarAMotivos(page);
    await page.getByRole('button', { name: 'Nuevo motivo' }).click();
    const modal = page.getByRole('dialog');
    await expect(modal.getByLabel(/Nombre/)).toHaveAttribute('aria-required', 'true');
    await modal.getByRole('button', { name: 'Crear motivo' }).click();
    await expect(modal.getByText('Escriba el nombre del motivo.')).toBeVisible();
    await expect(modal.getByLabel(/Nombre/)).toBeFocused();
  });
});

// Épica #15021 (bloque 2, G6, spec UX §5.5): los motivos del sistema (`esSistema`) los pone FLITO solo. Van al final, sin
// flechas, «Editar» ni menú, con el chip «Del sistema» y la línea que lo explica. Si el servidor responde 409
// `MOTIVO_LLEGADA_DEL_SISTEMA` (otra pestaña con la lista vieja), se avisa con un toast y se recarga.
test.describe('FLITO — Logística · Motivos de viaje: los del sistema (Épica #15021, bloque 2, G6)', () => {
  const SISTEMA = [
    motivo('55555555-5555-4555-8555-555555555555', 'Ruta por FLIT', 1, { esSistema: true }),
    motivo('66666666-6666-4666-8666-666666666666', 'Llega por correo / externo', 2, { esSistema: true }),
  ];
  const CON_SISTEMA = [...SISTEMA, ...SEED.map((m) => ({ ...m, esSistema: false }))];

  test('van al final, sin flechas ni editar, con su chip y la explicación', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    await mockMotivos(page, CON_SISTEMA);
    await entrarAMotivos(page);
    await expect(page.getByText('Sin dirección de entrega al recoger')).toBeVisible();
    const filas = page.getByRole('row');
    await expect(filas).toHaveCount(6); // encabezado + 3 propios + 2 del sistema
    await expect(filas.nth(1)).toContainText('Sin dirección de entrega al recoger');
    await expect(filas.nth(3)).toContainText('Otro');
    await expect(filas.nth(4)).toContainText('Ruta por FLIT');
    await expect(filas.nth(5)).toContainText('Llega por correo / externo');

    const ruta = filas.nth(4);
    await expect(ruta).toContainText('Del sistema');
    await expect(ruta).toContainText('FLITO lo pone solo cuando una compañía va a FLIT al cerrar la OT. No se puede renombrar ni desactivar.');
    await expect(ruta).toContainText('Protegido');
    await expect(ruta.getByRole('button')).toHaveCount(0);
    await expect(filas.nth(5)).toContainText('FLITO lo pone solo: nadie lo elige a mano. No se puede renombrar ni desactivar.');
    await expect(filas.nth(5).getByRole('button')).toHaveCount(0);
    // El último propio no baja: los del sistema no se ordenan.
    await expect(page.getByRole('button', { name: 'Bajar Otro' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Subir Sin dirección de entrega al recoger' })).toBeDisabled();
  });

  test('un 409 «del sistema» avisa con un toast cerrable, cierra el diálogo y recarga la lista', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    const st = await mockMotivos(page, SEED);
    await page.route(/\/api\/flito\/logistica\/motivos-llegada\/33333333-3333-4333-8333-333333333333$/, (route) => {
      if (route.request().method() !== 'PATCH') return route.fallback();
      return route.fulfill(json({ error: 'detalle interno de prueba', codigo: 'MOTIVO_LLEGADA_DEL_SISTEMA' }, 409));
    });
    await entrarAMotivos(page);
    await expect(page.getByText('Sin dirección de entrega al recoger')).toBeVisible();
    const lecturas = st.gets;

    await page.getByRole('button', { name: 'Editar Otro' }).click();
    const modal = page.getByRole('dialog');
    await modal.getByLabel(/Nombre/).fill('Otro motivo');
    await modal.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page.getByText('Ese motivo es del sistema: no se puede cambiar.')).toBeVisible();
    await expect(modal).toBeHidden();
    await expect.poll(() => st.gets).toBeGreaterThan(lecturas);
    await expect(page.getByText('detalle interno de prueba')).toHaveCount(0);
    await page.getByRole('button', { name: 'Cerrar aviso' }).click();
    await expect(page.getByText('Ese motivo es del sistema: no se puede cambiar.')).toHaveCount(0);
  });
});
