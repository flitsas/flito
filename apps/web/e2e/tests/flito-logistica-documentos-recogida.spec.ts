import { test, expect, type Page } from '../helpers/fixtures';
import { loginAs, OPERACIONES_USER } from '../helpers/auth';
import { abrirConfiguracion, RUTA_CONSOLA } from '../helpers/consolaLogistica';

// Épica #15055, B1a (ADR-0063) — «Documentos que se recogen» en Configuración de Logística. Réplica del spec de Motivos de
// llegada: todo el API del catálogo con `page.route` (GET, POST, PATCH /:id y PATCH /:id/estado, 409 con `codigo`).

const RE_API = /\/api\/flito\/logistica\/documentos-recogida(?:\/|\?|$)/;
const AHORA = '2026-12-14T15:00:00.000Z';

type Doc = {
  id: string; clave: string; nombre: string; activo: boolean; porDefecto: boolean; esSistema: boolean; orden: number;
  actualizadoEn: string;
};
const doc = (d: Omit<Doc, 'actualizadoEn'>): Doc => ({ ...d, actualizadoEn: AHORA });

const SEED: Doc[] = [
  doc({ id: '11111111-1111-4111-8111-111111111111', clave: 'licencia_transito', nombre: 'Licencia de tránsito', activo: true, porDefecto: true, esSistema: true, orden: 10 }),
  doc({ id: '22222222-2222-4222-8222-222222222222', clave: 'placa', nombre: 'Placa', activo: true, porDefecto: false, esSistema: true, orden: 20 }),
  doc({ id: '33333333-3333-4333-8333-333333333333', clave: 'tarjeta_de_operacion', nombre: 'Tarjeta de operación', activo: true, porDefecto: false, esSistema: false, orden: 30 }),
  doc({ id: '44444444-4444-4444-8444-444444444444', clave: 'soat_impreso', nombre: 'SOAT impreso', activo: false, porDefecto: false, esSistema: false, orden: 40 }),
];

const FACETAS = { estados: ['pendiente', 'registrada', 'despachada', 'entregada', 'novedad'], empresas: [], organismos: [], companiasCerrables: [], mensajeros: [] };

const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json' as const, body: JSON.stringify(body) });

async function mockConsola(page: Page) {
  await page.route(/\/api\/flito\/logistica\/facetas/, (r) => r.fulfill(json(FACETAS)));
  await page.route(/\/api\/flito\/logistica\/actas$/, (r) => r.fulfill(json([])));
  await page.route(/\/api\/flito\/logistica\/buscar$/, (r) => r.fulfill(json({ items: [], total: 0, page: 1, pageSize: 50 })));
}

async function mockCatalogo(page: Page, inicial: Doc[] = SEED, opts: {
  getStatus?: number; holdGet?: Promise<void>; holdPatch?: Promise<void>; abiertos?: number;
} = {}) {
  const st = {
    lista: inicial.map((d) => ({ ...d })),
    gets: 0,
    getStatus: opts.getStatus ?? 200,
    posts: [] as Record<string, unknown>[],
    patches: [] as Array<{ url: string; body: Record<string, unknown> }>,
  };
  await page.route(RE_API, async (route) => {
    const req = route.request();
    const url = req.url();
    const method = req.method();
    if (method === 'GET') {
      st.gets += 1;
      if (opts.holdGet) await opts.holdGet;
      if (st.getStatus !== 200) return route.fulfill(json({ error: 'boom' }, st.getStatus));
      return route.fulfill(json(st.lista));
    }
    const body = (req.postDataJSON() ?? {}) as Record<string, unknown>;
    if (method === 'POST') {
      st.posts.push(body);
      const nombre = String(body.nombre ?? '');
      if (st.lista.some((d) => d.nombre.toLowerCase() === nombre.toLowerCase())) {
        return route.fulfill(json({ error: `Ya existe un documento llamado "${nombre}".`, codigo: 'DOCUMENTO_RECOGIDA_DUPLICADO' }, 409));
      }
      const creado = doc({ id: '55555555-5555-4555-8555-555555555555', clave: 'certificado', nombre, activo: true, porDefecto: false, esSistema: false, orden: Number(body.orden ?? 0) });
      st.lista.push(creado);
      return route.fulfill(json(creado, 201));
    }
    if (method === 'PATCH') {
      st.patches.push({ url, body });
      if (opts.holdPatch) await opts.holdPatch;
      const id = /documentos-recogida\/([^/?]+)/.exec(url)?.[1] ?? '';
      const fila = st.lista.find((d) => d.id === id);
      if (!fila) return route.fulfill(json({ error: 'No encontrado' }, 404));
      const ultimo = st.lista.filter((d) => d.activo && d.porDefecto).length === 1 && fila.activo && fila.porDefecto;
      if (url.endsWith('/estado')) {
        if (body.activo === false && ultimo) return route.fulfill(json({ error: 'último', codigo: 'ULTIMO_POR_DEFECTO' }, 409));
        fila.activo = Boolean(body.activo);
        if (!fila.activo) fila.porDefecto = false;
        return route.fulfill(json({ documento: fila, documentosAbiertos: fila.activo ? 0 : (opts.abiertos ?? 0) }));
      }
      if (body.porDefecto === false && ultimo) return route.fulfill(json({ error: 'último', codigo: 'ULTIMO_POR_DEFECTO' }, 409));
      if (typeof body.porDefecto === 'boolean') fila.porDefecto = body.porDefecto;
      if (typeof body.nombre === 'string') fila.nombre = body.nombre;
      return route.fulfill(json(fila));
    }
    return route.fallback();
  });
  return st;
}

async function entrar(page: Page) {
  await page.goto(RUTA_CONSOLA);
  await abrirConfiguracion(page, 'documentos-recogida');
}

const fila = (page: Page, nombre: string) => page.getByRole('row').filter({ has: page.getByRole('switch', { name: `${nombre} va por defecto` }) });
const interruptor = (page: Page, nombre: string) => page.getByRole('switch', { name: `${nombre} va por defecto` });

test.describe('FLITO — Logística · Documentos que se recogen (Épica #15055, B1a)', () => {
  test('lista: columnas, chip y ayuda «Del sistema», sin Editar en LT y placa, switches con su motivo', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    const st = await mockCatalogo(page);
    await entrar(page);
    await expect.poll(() => st.gets).toBeGreaterThanOrEqual(1);
    await expect(page.getByRole('heading', { name: 'Documentos que se recogen' })).toBeVisible();
    await expect(page.getByText('Lo que el mensajero puede recoger en cada trámite.', { exact: false })).toBeVisible();
    for (const col of ['Documento', 'Por defecto', 'Estado', 'Acciones']) {
      await expect(page.getByRole('columnheader', { name: col, exact: true })).toBeVisible();
    }
    const lt = fila(page, 'Licencia de tránsito');
    await expect(lt.getByText('Del sistema')).toBeVisible();
    await expect(lt.getByText('FLITO la usa en la recogida. No se puede renombrar; sí desactivar o quitar de por defecto.')).toBeVisible();
    await expect(fila(page, 'Placa').getByText('Del sistema')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Editar Licencia de tránsito' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Editar Placa' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Editar Tarjeta de operación' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Acciones de Licencia de tránsito' })).toBeVisible();

    // El único por defecto: deshabilitado con su motivo; clic no escribe.
    await expect(interruptor(page, 'Licencia de tránsito')).toHaveAttribute('aria-checked', 'true');
    await expect(interruptor(page, 'Licencia de tránsito')).toHaveAttribute('aria-disabled', 'true');
    await expect(interruptor(page, 'Licencia de tránsito')).toHaveAccessibleDescription('Es el único que va por defecto. Marque otro antes de quitarlo.');
    await interruptor(page, 'Licencia de tránsito').click({ force: true });
    expect(st.patches).toHaveLength(0);
    // Inactivo: deshabilitado con «Actívelo…».
    await expect(interruptor(page, 'SOAT impreso')).toHaveAttribute('aria-disabled', 'true');
    await expect(interruptor(page, 'SOAT impreso')).toHaveAccessibleDescription('Actívelo para que pueda ir por defecto.');

    // Filtros Todos / Activos / Inactivos.
    await page.getByRole('radio', { name: /Inactivos/ }).or(page.getByRole('button', { name: /Inactivos/ })).first().click();
    await expect(fila(page, 'SOAT impreso')).toBeVisible();
    await expect(fila(page, 'Placa')).toHaveCount(0);
  });

  test('marcar por defecto: guarda al momento, ocupado hasta la respuesta, toast y el único se libera', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    let soltar: () => void = () => {};
    const hold = new Promise<void>((r) => { soltar = r; });
    const st = await mockCatalogo(page, SEED, { holdPatch: hold });
    await entrar(page);
    await interruptor(page, 'Placa').click();
    // No optimista: sigue apagado y ocupado mientras el API no responde.
    await expect(interruptor(page, 'Placa')).toHaveAttribute('aria-busy', 'true');
    await expect(interruptor(page, 'Placa')).toHaveAttribute('aria-checked', 'false');
    soltar();
    await expect(interruptor(page, 'Placa')).toHaveAttribute('aria-checked', 'true');
    expect(st.patches[0].body).toEqual({ porDefecto: true });
    expect(st.patches[0].url).toMatch(/documentos-recogida\/22222222-2222-4222-8222-222222222222$/);
    await expect(page.getByText('«Placa» irá por defecto en los trámites que aún no han salido.')).toBeVisible();
    // Ya hay dos por defecto: la licencia se puede quitar.
    await expect(interruptor(page, 'Licencia de tránsito')).not.toHaveAttribute('aria-disabled', 'true');
    await interruptor(page, 'Licencia de tránsito').click();
    await expect(page.getByText('«Licencia de tránsito» ya no irá por defecto.')).toBeVisible();
    await expect(interruptor(page, 'Placa')).toHaveAttribute('aria-disabled', 'true');
  });

  test('crear y 409 por nombre duplicado en el campo, con el modal abierto', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    const st = await mockCatalogo(page);
    await entrar(page);

    await page.getByRole('button', { name: 'Nuevo documento' }).click();
    const modal = page.getByRole('dialog');
    await modal.getByRole('button', { name: 'Crear documento' }).click();
    await expect(modal.getByText('Escriba el nombre del documento.')).toBeVisible();
    await modal.getByLabel('Nombre *').fill('placa');
    await modal.getByRole('button', { name: 'Crear documento' }).click();
    await expect(modal.getByText('Ya existe un documento con ese nombre. Cambie el nombre o edite el que ya está en la lista.')).toBeVisible();
    await expect(modal).toBeVisible();
    await expect(page.getByText('Ya existe un documento llamado')).toHaveCount(0);

    await modal.getByLabel('Nombre *').fill('  Certificado de tradición  ');
    await modal.getByRole('button', { name: 'Crear documento' }).click();
    await expect(page.getByText('Documento creado.')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(fila(page, 'Certificado de tradición')).toBeVisible();
    expect(st.posts.at(-1)).toEqual({ nombre: 'Certificado de tradición', orden: 50 });
  });

  test('desactivar: copy del diálogo, aviso de página con los documentos en curso y sin toast; el único no se desactiva', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    const st = await mockCatalogo(page, SEED, { abiertos: 3 });
    await entrar(page);

    await page.getByRole('button', { name: 'Acciones de Licencia de tránsito' }).click();
    await page.getByRole('menuitem', { name: 'Desactivar' }).click();
    const noSe = page.getByRole('dialog');
    await expect(noSe.getByRole('heading', { name: 'No se puede desactivar' })).toBeVisible();
    await noSe.getByRole('button', { name: 'Entendido' }).click();
    expect(st.patches).toHaveLength(0);

    await page.getByRole('button', { name: 'Acciones de Tarjeta de operación' }).click();
    await page.getByRole('menuitem', { name: 'Desactivar' }).click();
    const dlg = page.getByRole('dialog');
    await expect(dlg.getByRole('heading', { name: 'Desactivar documento' })).toBeVisible();
    await expect(dlg.getByText('Si desactiva «Tarjeta de operación», no se podrá elegir al mandar a recoger. Lo que ya está en curso sigue su recogida hasta terminar.', { exact: true })).toBeVisible();
    await dlg.getByRole('button', { name: 'Desactivar' }).click();
    const aviso = page.getByRole('status').filter({ hasText: '«Tarjeta de operación» quedó inactivo. 3 documentos en curso siguen su recogida.' });
    await expect(aviso).toBeVisible();
    await expect(page.getByText('Documento desactivado. No se podrá elegir al mandar a recoger.')).toHaveCount(0);
    expect(st.patches.at(-1)?.body).toEqual({ activo: false });
    await aviso.getByRole('button', { name: 'Cerrar aviso' }).click();
    await expect(aviso).toHaveCount(0);

    // Activar de nuevo: toast.
    await page.getByRole('button', { name: 'Acciones de Tarjeta de operación' }).click();
    await page.getByRole('menuitem', { name: 'Activar' }).click();
    await expect(page.getByText('Documento activado. Ya se puede elegir al mandar a recoger.')).toBeVisible();
  });

  test('desactivar sin documentos en curso: toast; uno por defecto añade «También deja de ir por defecto.»', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    const conDos = SEED.map((d) => (d.clave === 'placa' ? { ...d, porDefecto: true } : d));
    await mockCatalogo(page, conDos, { abiertos: 0 });
    await entrar(page);
    await page.getByRole('button', { name: 'Acciones de Placa' }).click();
    await page.getByRole('menuitem', { name: 'Desactivar' }).click();
    const dlg = page.getByRole('dialog');
    await expect(dlg.getByText('También deja de ir por defecto.', { exact: false })).toBeVisible();
    await dlg.getByRole('button', { name: 'Desactivar' }).click();
    await expect(page.getByText('Documento desactivado. No se podrá elegir al mandar a recoger.')).toBeVisible();
    await expect(interruptor(page, 'Placa')).toHaveAttribute('aria-checked', 'false');
  });

  test('estados: esqueleto, error con Reintentar, 403 sin Reintentar y vacío', async ({ page }) => {
    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    let soltar: () => void = () => {};
    const hold = new Promise<void>((r) => { soltar = r; });
    await mockCatalogo(page, SEED, { holdGet: hold });
    await entrar(page);
    await expect(page.getByRole('status', { name: 'Cargando documentos que se recogen…' })).toBeVisible();
    soltar();
    await expect(fila(page, 'Placa')).toBeVisible();

    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    await page.unroute(RE_API);
    const stErr = await mockCatalogo(page, SEED, { getStatus: 500 });
    await entrar(page);
    const alerta = page.getByRole('alert').filter({ hasText: 'No pudimos cargar los documentos que se recogen.' });
    await expect(alerta).toBeVisible();
    stErr.getStatus = 200;
    await alerta.getByRole('button', { name: 'Reintentar' }).click();
    await expect(fila(page, 'Tarjeta de operación')).toBeVisible();

    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    await page.unroute(RE_API);
    await mockCatalogo(page, SEED, { getStatus: 403 });
    await entrar(page);
    await expect(page.getByRole('alert').filter({ hasText: 'No tiene permiso para gestionar los catálogos de Logística.' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(0);

    await loginAs(page, OPERACIONES_USER);
    await mockConsola(page);
    await page.unroute(RE_API);
    await mockCatalogo(page, []);
    await entrar(page);
    await expect(page.getByText('No hay documentos en el catálogo. Cree el primero con «Nuevo documento».')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Nuevo documento' })).toBeVisible();
  });
});
