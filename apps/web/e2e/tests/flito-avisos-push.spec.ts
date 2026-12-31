// Épica #15021, bloque 5 (B5U) — avisos: la campana de la barra y su panel (spec UX §9–§11, delta X1), el panel
// lateral «Avisos» (los últimos 90 días) y «Activar avisos» en «Mi ruta» (§12) con su baja al cerrar sesión (F8, X5).
// El backend está simulado y el push del navegador también (permiso, service worker y suscripción): se prueba qué pinta
// la web y qué manda. Nada de PII en la URL ni en el almacenamiento: solo ids opacos y `flito-push:<idUsuario>`.
import type { Page } from '@playwright/test';
import type { AvisoUsuarioDto } from '@operaciones/shared-types';
import { test, expect } from '../helpers/fixtures';
import { funcionesDe, loginAs, MENSAJERO_USER, OPERACIONES_USER, type UsuarioFixture } from '../helpers/auth';
import { consolaSinDatos, json } from '../helpers/recogidaHoy';

const RECOGIDA = ['logistica.recogida.ver', 'logistica.recogida.operar', 'logistica.recogida.asignar'];
const OPERACIONES = [...funcionesDe(OPERACIONES_USER), ...RECOGIDA];
const CLAVE = 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U';
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/e2e-suscripcion';
const LLAVES = { p256dh: 'BEe2eClaveP256dh', auth: 'e2eAuth' };

const haceMin = (n: number) => new Date(Date.now() - n * 60_000).toISOString();
const aviso = (o: Partial<AvisoUsuarioDto> & Pick<AvisoUsuarioDto, 'id' | 'tipo'>): AvisoUsuarioDto => ({
  creadoEn: haceMin(5), vistoEn: null, concepto: null, motivo: null, idFlit: null, placa: null, refTipo: 'traslado',
  refId: '7d3c3f2e-6a7b-4c1d-9e2f-0a1b2c3d4e5f', organismoNombre: null, companiaNombre: null, cantidad: null, ...o,
} as AvisoUsuarioDto);
const LLEGADA = aviso({ id: 'av-1', tipo: 'llegada_flit', cantidad: 3 });
const OT_CERRADA = aviso({ id: 'av-2', tipo: 'ot_cerrada', refTipo: 'recogida_ot', organismoNombre: 'Secretaría de Movilidad de Manizales', creadoEn: haceMin(90) });

interface ServidorAvisos { lecturas: string[]; vistos: Array<{ ids: string[] }>; conteos: number }

/** Avisos con estado: `GET /`, `GET /conteo` y `POST /visto` (lo marcado deja de contar). */
async function servidorAvisos(page: Page, avisos: AvisoUsuarioDto[], o: { fallaVisto?: boolean; fallaLista?: () => boolean } = {}) {
  const s: ServidorAvisos = { lecturas: [], vistos: [], conteos: 0 };
  const vistos = new Set<string>();
  const sinVer = () => avisos.filter((a) => !vistos.has(a.id));
  await page.route(/\/api\/flito\/avisos\/conteo$/, (r) => { s.conteos += 1; return json(r, { noVistos: sinVer().length }); });
  await page.route(/\/api\/flito\/avisos(\?[^/]*)?$/, (r) => {
    s.lecturas.push(r.request().url());
    if (o.fallaLista?.()) return json(r, { error: 'boom' }, 500);
    return json(r, { avisos: sinVer(), noVistos: sinVer().length });
  });
  await page.route(/\/api\/flito\/avisos\/visto$/, (r) => {
    const cuerpo = r.request().postDataJSON() as { ids: string[] };
    s.vistos.push(cuerpo);
    if (o.fallaVisto) return json(r, { error: 'boom' }, 500);
    cuerpo.ids.forEach((id) => vistos.add(id));
    return json(r, { marcados: cuerpo.ids.length });
  });
  return s;
}

async function entrarConsola(page: Page, user: UsuarioFixture = OPERACIONES_USER, funciones: readonly string[] = OPERACIONES) {
  await consolaSinDatos(page);
  await loginAs(page, user, { funciones });
}

const campana = (page: Page) => page.getByRole('button', { name: /^Avisos/ });
const panel = (page: Page) => page.getByRole('dialog', { name: 'Avisos' });

test.describe('Épica #15021 · campana de avisos', () => {
  test('cuenta lo no visto, abre el panel con el foco en su título, marca visto y lleva a la etapa del aviso', async ({ page }) => {
    await entrarConsola(page);
    const s = await servidorAvisos(page, [LLEGADA, OT_CERRADA]);
    await page.goto('/flito/logistica/en-flit');
    await expect(page.getByRole('button', { name: 'Avisos, 2 sin ver' })).toBeVisible();
    // El conteo no trae la lista: la lista se pide solo al abrir el panel.
    expect(s.lecturas).toHaveLength(0);

    await campana(page).click();
    await expect(campana(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(panel(page).getByRole('heading', { name: 'Avisos' })).toBeFocused();
    const lista = panel(page).getByRole('list', { name: 'Avisos sin ver' });
    await expect(lista.getByRole('listitem')).toHaveCount(2);
    await expect(lista.getByRole('listitem').first()).toContainText('Llegaron 3 documentos a FLIT');
    await expect(lista.getByRole('listitem').first()).toContainText('Ir a En FLIT');
    await expect(panel(page)).toContainText('2 sin ver');
    // La lista es la unión de los tipos: sin `?tipo=` y sin datos de nadie en la URL.
    expect(s.lecturas).toHaveLength(1);
    expect(new URL(s.lecturas[0]).search).toBe('');

    await panel(page).getByRole('button', { name: 'Marcar como visto: Llegaron 3 documentos a FLIT' }).click();
    await expect(lista.getByRole('listitem')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Avisos, 1 sin ver' })).toBeVisible();
    expect(s.vistos).toEqual([{ ids: ['av-1'] }]);

    // Pulsar el aviso lleva a su etapa y lo marca visto.
    await lista.getByRole('button', { name: /^Sin ver: Se cerró la OT de Secretaría de Movilidad de Manizales/ }).click();
    await expect(page).toHaveURL(/\/flito\/logistica\/en-camino$/);
    await expect(panel(page)).toHaveCount(0);
    await expect.poll(() => s.vistos).toEqual([{ ids: ['av-1'] }, { ids: ['av-2'] }]);
    await expect(page.getByRole('button', { name: 'Avisos, ninguno sin ver' })).toBeVisible();
  });

  test('Esc cierra el panel y devuelve el foco a la campana; «Marcar los N como vistos» manda los ids mostrados', async ({ page }) => {
    await entrarConsola(page);
    const s = await servidorAvisos(page, [LLEGADA, OT_CERRADA]);
    await page.goto('/flito/logistica/en-flit');
    await campana(page).click();
    await expect(panel(page).getByRole('listitem')).toHaveCount(2);
    await page.keyboard.press('Escape');
    await expect(panel(page)).toHaveCount(0);
    await expect(campana(page)).toBeFocused();

    await campana(page).click();
    await panel(page).getByRole('button', { name: 'Marcar los 2 como vistos' }).click();
    await expect(panel(page).getByText('No tiene avisos sin ver.')).toBeVisible();
    expect(s.vistos).toEqual([{ ids: ['av-1', 'av-2'] }]);
  });

  test('si marcar visto falla, el aviso vuelve a la lista y sale un aviso cerrable sin el error del servidor', async ({ page }) => {
    await entrarConsola(page);
    await servidorAvisos(page, [LLEGADA], { fallaVisto: true });
    await page.goto('/flito/logistica/en-flit');
    await campana(page).click();
    await panel(page).getByRole('button', { name: 'Marcar como visto: Llegaron 3 documentos a FLIT' }).click();
    await expect(page.getByText('No pudimos marcar el aviso como visto. Intente de nuevo.')).toBeVisible();
    await expect(panel(page).getByRole('listitem')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Avisos, 1 sin ver' })).toBeVisible();
    await expect(page.getByText('boom')).toHaveCount(0);
  });

  test('panel: error con «Reintentar» y, sin avisos, el vacío de Operaciones', async ({ page }) => {
    await entrarConsola(page);
    let falla = true;
    await servidorAvisos(page, [], { fallaLista: () => falla });
    await page.goto('/flito/logistica/en-flit');
    await expect(page.getByRole('button', { name: 'Avisos, ninguno sin ver' })).toBeVisible();
    // Con 0 no hay ningún punto: ni el contador ni el punto de adorno del glifo del kit (§9.1).
    await expect(campana(page).locator('.punto')).toHaveCount(0);
    await expect(campana(page).locator('svg circle')).toBeHidden();
    await campana(page).click();
    await expect(panel(page).getByRole('alert')).toContainText('No pudimos cargar sus avisos.');
    falla = false;
    await panel(page).getByRole('button', { name: 'Reintentar' }).click();
    await expect(panel(page).getByText('No tiene avisos sin ver.')).toBeVisible();
    await expect(panel(page).getByText('Aquí le avisamos cuando se cierre una OT, llegue algo a FLIT, se firme una entrega o algo pase de su plazo.')).toBeVisible();
  });

  test('«Ver todos los avisos» abre el panel lateral de los últimos 90 días y pagina con el cursor opaco', async ({ page }) => {
    await entrarConsola(page);
    await servidorAvisos(page, [LLEGADA]);
    const historial: string[] = [];
    const CURSOR = '1f0e2d3c-4b5a-4968-8776-655443322110';
    await page.route(/\/api\/flito\/avisos\/historial(\?[^/]*)?$/, (r) => {
      historial.push(r.request().url());
      const antes = new URL(r.request().url()).searchParams.get('antes');
      return antes
        ? json(r, { avisos: [
          aviso({ id: 'av-9', tipo: 'entregado', companiaNombre: 'Concesionario Demo Norte', creadoEn: '2026-11-02T15:00:00.000Z', vistoEn: '2026-11-02T16:00:00.000Z' }),
          aviso({ id: 'av-10', tipo: 'entrega_anulada', cantidad: 4, companiaNombre: 'Concesionario Demo Norte', creadoEn: '2026-11-02T14:00:00.000Z', vistoEn: '2026-11-02T16:00:00.000Z' }),
          aviso({ id: 'av-11', tipo: 'entrega_anulada', cantidad: 1, companiaNombre: 'Concesionario Demo Sur', creadoEn: '2026-11-02T13:00:00.000Z', vistoEn: '2026-11-02T16:00:00.000Z' }),
        ], siguiente: null })
        : json(r, { avisos: [LLEGADA, { ...OT_CERRADA, vistoEn: haceMin(30) }], siguiente: CURSOR });
    });
    await page.goto('/flito/logistica/en-flit');
    await campana(page).click();
    await panel(page).getByRole('button', { name: 'Ver todos los avisos' }).click();
    const lateral = page.getByRole('dialog', { name: 'Avisos' });
    await expect(lateral).toContainText('Últimos 90 días');
    await expect(lateral).toContainText('Llegaron 3 documentos a FLIT');
    await expect(lateral).toContainText('Visto');
    await lateral.getByRole('button', { name: 'Ver más' }).click();
    await expect(lateral).toContainText('Entrega firmada: Concesionario Demo Norte');
    // `entrega_anulada` (N2) ya tiene su texto tipado: título y cuerpo con la cantidad y la compañía.
    await expect(lateral).toContainText('Se anuló una entrega de su ruta');
    await expect(lateral).toContainText('Ya no tiene que recoger en FLIT los 4 documentos de Concesionario Demo Norte.');
    // Con uno solo, en singular: «el documento».
    await expect(lateral).toContainText('Ya no tiene que recoger en FLIT el documento de Concesionario Demo Sur.');
    await expect(lateral.getByRole('button', { name: 'Ver más' })).toHaveCount(0);
    // Solo el cursor opaco viaja en la URL. (En desarrollo, StrictMode monta el panel dos veces: la primera página puede
    // pedirse dos; «Ver más», una.)
    const busquedas = historial.map((u) => new URL(u).search);
    expect(new Set(busquedas)).toEqual(new Set(['', `?antes=${CURSOR}`]));
    expect(busquedas.filter((q) => q !== '')).toEqual([`?antes=${CURSOR}`]);
  });

  test('la compañía y quien no tiene funciones de logística ni de soporte no ven la campana ni sondean el conteo', async ({ page }) => {
    const conteos: string[] = [];
    page.on('request', (r) => { if (r.url().includes('/api/flito/avisos/conteo')) conteos.push(r.url()); });
    const compania: UsuarioFixture = { ...OPERACIONES_USER, id: 41, name: 'Compañía Demo', tipoEnlace: 'compania' };
    await entrarConsola(page, compania, [...OPERACIONES]);
    await page.goto('/flito/logistica');
    await expect(page.getByRole('heading', { name: 'Logística', level: 1 })).toBeVisible();
    await expect(campana(page)).toHaveCount(0);

    await loginAs(page, OPERACIONES_USER, { funciones: funcionesDe(OPERACIONES_USER).filter((f) => !f.startsWith('tickets.')) });
    await page.goto('/flito/logistica');
    await expect(page.getByRole('heading', { name: 'Logística', level: 1 })).toBeVisible();
    await expect(campana(page)).toHaveCount(0);
    expect(conteos).toHaveLength(0);
  });
});

// ── «Activar avisos» (Mi ruta) ────────────────────────────────────────────────────────────────────────────────────
/** Push simulado en el navegador: el permiso que hay, el que da el cuadro del sistema y si ya hay suscripción. */
async function simularPush(page: Page, o: { permiso?: NotificationPermission; alPedir?: NotificationPermission; suscrito?: boolean } = {}) {
  await page.addInitScript(({ permiso: inicial, alPedir, suscrito, endpoint, llaves }) => {
    let permiso = inicial;
    const crear = () => ({
      endpoint,
      toJSON: () => ({ endpoint, keys: llaves }),
      unsubscribe: async () => { sub = null; return true; },
    });
    let sub: ReturnType<typeof crear> | null = suscrito ? crear() : null;
    Object.defineProperty(Notification, 'permission', { configurable: true, get: () => permiso });
    Notification.requestPermission = (async () => { permiso = alPedir; return permiso; }) as typeof Notification.requestPermission;
    const registro = {
      pushManager: {
        getSubscription: async () => sub,
        subscribe: async () => { sub = crear(); return sub; },
      },
    };
    Object.defineProperty(navigator.serviceWorker, 'ready', { configurable: true, get: () => Promise.resolve(registro) });
    navigator.serviceWorker.getRegistration = (async () => registro) as unknown as typeof navigator.serviceWorker.getRegistration;
  }, { permiso: o.permiso ?? 'default', alPedir: o.alPedir ?? 'granted', suscrito: !!o.suscrito, endpoint: ENDPOINT, llaves: LLAVES });
}

interface ServidorPush { suscripciones: unknown[]; bajas: Array<{ cuerpo: unknown; autorizacion: string | undefined }> }

async function entrarRuta(page: Page, clave: string | null = CLAVE, o: { bajaStatus?: number } = {}): Promise<ServidorPush> {
  const s: ServidorPush = { suscripciones: [], bajas: [] };
  await loginAs(page, MENSAJERO_USER);
  await page.route(/\/api\/flito\/logistica\/mi-ruta/, (r) => json(r, { entregas: [] }));
  await page.route(/\/api\/flito\/avisos\/push\/clave-publica$/, (r) => json(r, { clave }));
  await page.route(/\/api\/flito\/avisos\/push\/suscripciones$/, (r) => {
    s.suscripciones.push(r.request().postDataJSON());
    return json(r, { id: 'sus-1' }, 201);
  });
  await page.route(/\/api\/flito\/avisos\/push\/suscripciones\/baja$/, (r) => {
    s.bajas.push({ cuerpo: r.request().postDataJSON(), autorizacion: r.request().headers().authorization });
    return o.bajaStatus ? json(r, { error: 'Sesión vencida' }, o.bajaStatus) : json(r, { ok: true });
  });
  await page.goto('/flito/ruta');
  return s;
}

const tarjeta = (page: Page) => page.getByTestId('activar-avisos');
const linea = (page: Page) => page.getByTestId('linea-avisos');
const preferencia = (page: Page) => page.evaluate((id) => localStorage.getItem(`flito-push:${id}`), MENSAJERO_USER.id);

test.describe('Épica #15021 · «Activar avisos» en «Mi ruta»', () => {
  test('activa con un toque: pide el permiso, registra la suscripción sin datos personales y deja «Desactivar»', async ({ page }) => {
    await simularPush(page);
    const s = await entrarRuta(page);
    await expect(tarjeta(page).getByRole('heading', { name: 'Reciba sus paradas en el celular' })).toBeVisible();
    await expect(tarjeta(page)).toContainText('nunca placas ni datos de personas');
    await tarjeta(page).getByRole('button', { name: 'Activar avisos' }).click();

    await expect(page.getByText('Avisos activados en este celular.')).toBeVisible();
    await expect(tarjeta(page)).toHaveCount(0);
    await expect(linea(page)).toContainText('Avisos activos en este celular');
    expect(s.suscripciones).toEqual([{ endpoint: ENDPOINT, keys: LLAVES, plataforma: 'escritorio' }]);
    // Lo único guardado en el celular: la preferencia con el id interno.
    expect(await preferencia(page)).toBe('activo');

    await linea(page).getByRole('button', { name: 'Desactivar' }).click();
    await expect(page.getByText('Avisos desactivados en este celular.')).toBeVisible();
    await expect(linea(page)).toContainText('Avisos apagados en este celular');
    // El endpoint va en el cuerpo, nunca en la URL.
    expect(s.bajas.map((b) => b.cuerpo)).toEqual([{ endpoint: ENDPOINT }]);
    expect(await preferencia(page)).toBe('desactivado');
  });

  test('«Ahora no» guarda la decisión y la línea del final deja activarlos después', async ({ page }) => {
    await simularPush(page);
    const s = await entrarRuta(page);
    await tarjeta(page).getByRole('button', { name: 'Ahora no' }).click();
    await expect(tarjeta(page)).toHaveCount(0);
    await expect(linea(page)).toContainText('Avisos apagados en este celular');
    expect(await preferencia(page)).toBe('pospuesto');
    expect(s.suscripciones).toHaveLength(0);

    await linea(page).getByRole('button', { name: 'Activar avisos' }).click();
    await expect(linea(page)).toContainText('Avisos activos en este celular');
    // Desde la línea, la tarjeta no vuelve a salir.
    await expect(tarjeta(page)).toHaveCount(0);
    expect(s.suscripciones).toHaveLength(1);
  });

  test('si el celular los bloquea, explica cómo permitirlos y «Ya los permití» avisa si siguen bloqueados', async ({ page }) => {
    await simularPush(page, { alPedir: 'denied' });
    await entrarRuta(page);
    await tarjeta(page).getByRole('button', { name: 'Activar avisos' }).click();
    await expect(tarjeta(page).getByRole('heading', { name: 'Los avisos están bloqueados en este celular' })).toBeVisible();
    await expect(tarjeta(page).getByRole('listitem')).toHaveCount(3);
    await tarjeta(page).getByRole('button', { name: 'Ya los permití' }).click();
    await expect(tarjeta(page).getByRole('status')).toHaveText('Siguen bloqueados. Revise los pasos e inténtelo de nuevo.');
  });

  test('con el push apagado en el ambiente (sin clave) no se pinta nada', async ({ page }) => {
    await simularPush(page);
    await entrarRuta(page, null);
    await expect(page.getByRole('heading', { name: 'Mi ruta', level: 1 })).toBeVisible();
    await expect(tarjeta(page)).toHaveCount(0);
    await expect(linea(page)).toHaveCount(0);
  });

  test('al cerrar sesión da de baja la suscripción con el token de esa sesión; un 401 no la deja atrapada', async ({ page }) => {
    await simularPush(page, { permiso: 'granted', suscrito: true });
    await page.addInitScript((id) => localStorage.setItem(`flito-push:${id}`, 'activo'), MENSAJERO_USER.id);
    const s = await entrarRuta(page, CLAVE, { bajaStatus: 401 });
    await expect(linea(page)).toContainText('Avisos activos en este celular');

    await page.getByRole('button', { name: /^Menú de usuario/ }).click();
    await page.getByRole('menuitem', { name: 'Cerrar sesión' }).click();
    await expect(page).toHaveURL(/\/login/);
    await expect.poll(() => s.bajas.length).toBe(1);
    expect(s.bajas[0].cuerpo).toEqual({ endpoint: ENDPOINT });
    expect(s.bajas[0].autorizacion).toMatch(/^Bearer \S+/);
  });
});
