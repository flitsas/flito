// Épica #15021 (bloque 2) — Mi ruta del mensajero: las paradas. El API de la ruta (B2a) se simula con `page.route`, como
// «Hoy» del bloque 1b, contra el contrato F0 (`@operaciones/shared-types`). Se verifica el cableado de la UI: la lista y su
// orden (§4.1), marcar (§4.2), los faltantes (§4.3), los extras (§4.4), el cierre con lotes, «Pasar por FLIT» y firma
// (§4.5–§4.7), sin señal (§4.8), «Cambios que no se guardaron» (§4.9), la ruta guardada en el celular (P8) y el aviso de
// cambios sin enviar al cerrar sesión (PT6). La placa nunca va en la URL; nombres, placas y compañías son de prueba.

import type { BrowserContext, Page, Route } from '@playwright/test';
import {
  MENSAJE_LT_NO_ENCONTRADA,
  type CerrarOtCuerpo, type CierreOtDto, type CompaniaParadaDto, type DestinoLogistica, type ExtraCuerpo, type ExtraResultadoDto,
  type ItemParadaDto, type MarcarItemCuerpo, type MiRutaDto, type ParadaRutaDto, type PrevioExtra, type ResultadoExtra, type RutaEntrega,
} from '@operaciones/shared-types';
import { test, expect } from '../helpers/fixtures';
import { loginAs, MENSAJERO_USER, sobreDeMe, sobreDeMios } from '../helpers/auth';
import { correrAxe, esperarSinViolacionesGraves } from '../helpers/axe';
import { json } from '../helpers/recogidaHoy';
import { LoginPage } from '../pages/LoginPage';

const VER = 'logistica.ruta.ver';
const CONFIRMAR = 'logistica.recogida.confirmar';
const FUNCIONES = [VER, CONFIRMAR];
const RAW = 'detalle interno de prueba';

const CIA_DIRECTO: CompaniaParadaDto = { id: 501, nombre: 'Concesionario Demo Centro', logisticaDestino: 'cliente' };
const CIA_FLIT: CompaniaParadaDto = { id: 502, nombre: 'Transportes Prueba Norte', logisticaDestino: 'flit' };
const BOGOTA = { codigo: '11001', nombre: 'Secretaría de Movilidad de Bogotá' };
const MANIZALES = { codigo: '17001', nombre: 'Secretaría de Movilidad de Manizales' };
const MEDELLIN = { codigo: '05001', nombre: 'Secretaría de Movilidad de Medellín' };
const PALMIRA = { codigo: '76520', nombre: 'Secretaría de Tránsito de Palmira' };
const YO = { id: MENSAJERO_USER.id, nombre: MENSAJERO_USER.name };
const MOTIVOS = [{ id: 'mot-1', nombre: 'Lo pidió la compañía' }, { id: 'mot-2', nombre: 'Falta un papel' }];
const MARCADO = '2026-12-14T15:10:00.000Z';
/** Un punto público del centro de Bogotá: la ubicación del cierre (RN-07). */
const GEO = { latitude: 4.5981, longitude: -74.0761 };

const doc = (itemId: string, placa: string, compania: CompaniaParadaDto, extra: Partial<ItemParadaDto> = {}): ItemParadaDto => ({
  itemId, tramiteId: `t-${itemId}`, tipoDocumento: 'licencia_transito',
  nombreDocumento: extra.tipoDocumento === 'placa' ? 'Placa' : 'Licencia de tránsito', placa, compania, estado: 'esperado', origen: 'envio', marcadoEn: null, ...extra,
});

function parada(otId: string, numero: number, organismo: ParadaRutaDto['organismo'], documentos: ItemParadaDto[], extra: Partial<ParadaRutaDto> = {}): ParadaRutaDto {
  const iniciada = documentos.some((d) => d.estado !== 'esperado');
  return {
    otId, recogida: { id: `rec-${numero}`, numero, enviadaEn: '2026-12-14T14:40:00.000Z' }, organismo,
    estado: iniciada ? 'iniciada' : 'enviada', iniciadaEn: iniciada ? MARCADO : null,
    mensajero: YO, documentos, extras: [], ...extra,
  };
}

/** Bogotá por empezar (la lista viene desordenada a propósito), Manizales en curso y Medellín con todo marcado. */
const paradaBogota = () => parada('ot-bog', 3, BOGOTA, [doc('i-411', 'ZZD411', CIA_DIRECTO), doc('i-402', 'ZZD402', CIA_DIRECTO), doc('i-407', 'ZZD407', CIA_FLIT)]);
const rutaBase = (): MiRutaDto => ({
  generadoEn: '2026-12-14T15:30:00.000Z',
  paradas: [
    paradaBogota(),
    parada('ot-mzl', 2, MANIZALES, [doc('i-501', 'ZZE501', CIA_DIRECTO, { estado: 'recogido', marcadoEn: MARCADO }), doc('i-502', 'ZZE502', CIA_FLIT)]),
    parada('ot-med', 4, MEDELLIN, [
      doc('i-601', 'ZZF601', CIA_DIRECTO, { estado: 'recogido', marcadoEn: MARCADO }),
      doc('i-602', 'ZZF602', CIA_DIRECTO, { estado: 'no_estaba', marcadoEn: MARCADO }),
      doc('i-603', 'ZZF603', CIA_FLIT, { estado: 'recogido', marcadoEn: MARCADO }),
    ]),
  ],
  entregas: [],
  motivosLlegada: MOTIVOS,
});

interface Peticion<T> { cuerpo: T; clave: string | undefined }
interface ServidorRuta {
  ruta: MiRutaDto;
  /** Resultado del extra por placa (por defecto «enlazado», sin previo). */
  extras: Record<string, { resultado: ResultadoExtra; previo?: PrevioExtra | null }>;
  /** Destino vigente de una compañía al cerrar, si cambió desde que se leyó la ruta (R7). */
  destinos: Record<number, DestinoLogistica>;
  marcas: Array<Peticion<MarcarItemCuerpo> & { itemId: string }>;
  agregados: Array<Peticion<ExtraCuerpo> & { otId: string }>;
  cierres: Array<Peticion<CerrarOtCuerpo> & { otId: string }>;
}

/** El id del segmento anterior al último (`/items/:itemId/marcar`, `/ots/:otId/cerrar`). */
const idDe = (route: Route) => decodeURIComponent(new URL(route.request().url()).pathname.split('/').slice(-2)[0]);
const claveDe = (route: Route) => route.request().headers()['idempotency-key'];

/** El API de la ruta en memoria: lo que se marca, agrega o cierra cambia lo que devuelve la siguiente lectura. */
async function servidorRuta(page: Page, ruta: MiRutaDto): Promise<ServidorRuta> {
  const s: ServidorRuta = { ruta, extras: {}, destinos: {}, marcas: [], agregados: [], cierres: [] };
  const paradaDe = (otId: string) => s.ruta.paradas.find((p) => p.otId === otId);
  await page.route(/\/api\/flito\/logistica\/mi-ruta$/, (route) => json(route, s.ruta));
  await page.route(/\/api\/flito\/logistica\/consultar-vehiculo$/, (route) => json(route, { encontrado: false }));
  await page.route(/\/api\/flito\/logistica\/recogida\/items\/[^/]+\/marcar$/, (route) => {
    const itemId = idDe(route);
    const cuerpo = route.request().postDataJSON() as MarcarItemCuerpo;
    s.marcas.push({ itemId, cuerpo, clave: claveDe(route) });
    for (const p of s.ruta.paradas) {
      const d = p.documentos.find((x) => x.itemId === itemId);
      if (!d) continue;
      d.estado = cuerpo.resultado;
      d.marcadoEn = new Date().toISOString();
      if (p.estado === 'enviada') { p.estado = 'iniciada'; p.iniciadaEn = d.marcadoEn; }
      return json(route, d);
    }
    return json(route, { error: RAW, codigo: 'ITEM_DEVUELTO', otId: '', itemId }, 409);
  });
  await page.route(/\/api\/flito\/logistica\/recogida\/ots\/[^/]+\/extras$/, (route) => {
    const otId = idDe(route);
    const cuerpo = route.request().postDataJSON() as ExtraCuerpo;
    s.agregados.push({ otId, cuerpo, clave: claveDe(route) });
    const p = paradaDe(otId);
    if (!p) return json(route, { error: RAW, codigo: 'OT_LIBERADA', otId }, 409);
    const placa = 'placa' in cuerpo ? cuerpo.placa : 'ZZS000';
    const { resultado, previo = null } = s.extras[placa] ?? { resultado: 'enlazado' as const };
    const conItem = resultado === 'enlazado' || resultado === 'reubicado';
    const item = conItem ? doc(`x-${placa}`, placa, CIA_DIRECTO, { estado: 'recogido', origen: 'extra', marcadoEn: new Date().toISOString() }) : null;
    const novedadId = resultado === 'enlazado' && !previo ? null : `nov-${placa}`;
    if (item) p.documentos.push(item);
    p.extras.push({ resultado, previo, placa, itemId: item?.itemId ?? null, novedadId, creadoEn: new Date().toISOString() });
    return json(route, { resultado, previo, item, novedadId } satisfies ExtraResultadoDto, 201);
  });
  await page.route(/\/api\/flito\/logistica\/recogida\/ots\/[^/]+\/cerrar$/, (route) => {
    const otId = idDe(route);
    const cuerpo = route.request().postDataJSON() as CerrarOtCuerpo;
    s.cierres.push({ otId, cuerpo, clave: claveDe(route) });
    const p = paradaDe(otId);
    if (!p) return json(route, { error: RAW, codigo: 'OT_CERRADA', otId }, 409);
    const recogidos = p.documentos.filter((d) => d.estado === 'recogido');
    const lotes = new Map<number, CierreOtDto['lotes'][number]>();
    for (const d of recogidos) {
      const defecto = s.destinos[d.compania.id] ?? d.compania.logisticaDestino;
      const aFlit = cuerpo.cambiosAFlit.some((c) => c.companiaId === d.compania.id);
      const lote = lotes.get(d.compania.id)
        ?? { companiaId: d.compania.id, companiaNombre: d.compania.nombre, destino: aFlit ? 'flit' : defecto, destinoDefecto: defecto, documentos: 0, trasladoId: null };
      lote.documentos += 1;
      lotes.set(d.compania.id, lote);
    }
    s.ruta.paradas = s.ruta.paradas.filter((x) => x.otId !== otId);
    return json(route, {
      otId, cerradaEn: new Date().toISOString(), recogidos: recogidos.length,
      noEstaba: p.documentos.filter((d) => d.origen === 'envio' && d.estado !== 'recogido').length, lotes: [...lotes.values()],
    } satisfies CierreOtDto);
  });
  return s;
}

async function entrar(page: Page, { funciones = FUNCIONES, ruta = rutaBase() }: { funciones?: string[]; ruta?: MiRutaDto } = {}) {
  await loginAs(page, MENSAJERO_USER, { funciones });
  const s = await servidorRuta(page, ruta);
  await page.goto('/flito/ruta');
  await expect(page.getByRole('heading', { name: /^Para recoger · \d+$/ })).toBeVisible();
  return s;
}

const tarjeta = (page: Page, organismo: string) => page.getByRole('button', { name: new RegExp(`^${organismo}`) });
const tituloRuta = (page: Page) => page.getByRole('heading', { level: 2, name: /^Para recoger/ });
const grupo = (page: Page, placa: string) => page.getByRole('group', { name: `${placa}, licencia de tránsito` });
const marcar = (page: Page, placa: string, marca: 'La recogí' | 'No estaba') => grupo(page, placa).getByRole('button', { name: marca }).click();
const anunciado = (page: Page, texto: string) => expect(page.locator('p[aria-live="polite"]', { hasText: texto })).toHaveCount(1);
const aviso = (page: Page) => page.getByRole('status').filter({ hasText: /Sin señal|por enviar/ });

async function abrir(page: Page, organismo: string) {
  await tarjeta(page, organismo).click();
  await expect(page.getByRole('heading', { level: 2, name: organismo })).toBeFocused();
}

async function firmar(page: Page) {
  await page.getByRole('img', { name: 'Firma de quien entrega, vacía' }).evaluate((el) => {
    const r = el.getBoundingClientRect();
    const pe = (type: string, x: number, y: number) =>
      el.dispatchEvent(new PointerEvent(type, { clientX: r.left + x, clientY: r.top + y, bubbles: true, pointerId: 1 }));
    pe('pointerdown', 20, 20); pe('pointermove', 90, 60); pe('pointermove', 140, 30); pe('pointerup', 140, 30);
  });
  await expect(page.getByRole('img', { name: 'Firma de quien entrega, capturada' })).toBeVisible();
}

/** Cuántos registros guarda el celular en un almacén de la BD de campo (IndexedDB). */
const enCelular = (page: Page, almacen: 'campo-pending' | 'campo-conflictos' | 'ruta-cache') => page.evaluate((nombre) =>
  new Promise<number>((resolve, reject) => {
    const req = indexedDB.open('flito-offline');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(nombre)) { db.close(); resolve(0); return; }
      const c = db.transaction(nombre, 'readonly').objectStore(nombre).count();
      c.onsuccess = () => { resolve(c.result); db.close(); };
      c.onerror = () => { reject(c.error); db.close(); };
    };
  }), almacen);

/** Los registros de un almacén de la BD de campo tal como quedaron (datos de prueba), en el orden de su clave. */
const leerAlmacen = <T>(page: Page, almacen: 'campo-pending' | 'campo-conflictos' | 'ruta-cache') => page.evaluate((nombre) =>
  new Promise<unknown[]>((resolve, reject) => {
    const req = indexedDB.open('flito-offline');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const g = db.transaction(nombre, 'readonly').objectStore(nombre).getAll();
      g.onsuccess = () => { resolve(g.result); db.close(); };
      g.onerror = () => { reject(g.error); db.close(); };
    };
  }), almacen) as Promise<T[]>;

/** Los conflictos guardados en el celular: su código y los campos de su body (sin leer la firma), para ver qué conservó. */
const conflictosEnCelular = async (page: Page) =>
  (await leerAlmacen<{ codigo: string | null; body: Record<string, unknown> | null }>(page, 'campo-conflictos'))
    .map((c) => ({ codigo: c.codigo, campos: Object.keys(c.body ?? {}).sort() }));

/** Un cierre que chocó con OT_REASIGNADA y conserva la firma (PT1), como lo deja la cola en el celular (datos de prueba). */
const cierreReasignado = (key: string, detectadoEn: number, userId: number) => ({
  key, path: '/flito/logistica/recogida/ots/ot-x/cerrar', label: 'Cierre', createdAt: detectadoEn, detectadoEn,
  userId, status: 409, codigo: 'OT_REASIGNADA',
  body: { firmante: { nombre: 'Firmante De Prueba', firma: 'data:image/png;base64,AAAA' }, cambiosAFlit: [], pendientesComoNoEstaba: false },
  contexto: { accion: 'cerrar', otId: 'ot-x', organismoNombre: 'Organismo de prueba', recogidaNumero: 9 },
});

/** Un token con el id del usuario en el payload, como los del API (el de `loginAs` no lo trae). Sin firma válida: es de prueba. */
const jwtDe = (id: number) => `e2e.${Buffer.from(JSON.stringify({ id })).toString('base64url')}.firma`;

/** Deja un registro en la BD de campo tal como lo habría dejado otra sesión del celular (datos de prueba). */
const sembrar = (page: Page, almacen: 'campo-pending' | 'campo-conflictos', registro: Record<string, unknown>) => page.evaluate(
  ({ nombre, r }) => new Promise<void>((resolve, reject) => {
    const req = indexedDB.open('flito-offline');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction(nombre, 'readwrite');
      tx.objectStore(nombre).put(r);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    };
  }),
  { nombre: almacen, r: registro },
);

// ── N7: la purga que un cierre de sesión dejó a medias (ronda 4) ─────────────────────────────────────────────────────

/** Otro mensajero que recibe el mismo celular (datos de prueba). */
const OTRO = { ...MENSAJERO_USER, id: 77, username: 'e2e_mensajero_otro', name: 'Mensajero Otro E2E' };

/** Una marca de la parada de Bogotá que quedó en la cola sin señal, de ese usuario y a esa hora (datos de prueba). */
const marcaEnCola = (key: string, createdAt: number, userId: number, itemId = 'i-402', placa = 'ZZD402') => ({
  key, path: `/flito/logistica/recogida/items/${itemId}/marcar`, label: 'Marca', createdAt, userId, body: { resultado: 'recogido' },
  contexto: { accion: 'marcar', otId: 'ot-bog', itemId, organismoNombre: BOGOTA.nombre, recogidaNumero: 3, placa, resultado: 'recogido' },
});

type VentanaE2e = { e2eBorradoRoto?: boolean; e2eFallosBorrado?: number };

/**
 * Hace que borrar en la BD de campo pueda fallar a voluntad: con `e2eBorradoRoto` puesto, `clear` (el cierre de sesión) y
 * `openCursor` (la purga pendiente) lanzan y cuentan el fallo. Va como init script, antes de que cargue la app.
 */
const instalarBorradoRompible = (page: Page) => page.addInitScript(() => {
  const w = window as unknown as VentanaE2e;
  for (const metodo of ['clear', 'openCursor'] as const) {
    const original = IDBObjectStore.prototype[metodo] as (this: IDBObjectStore, ...args: unknown[]) => IDBRequest;
    (IDBObjectStore.prototype as unknown as Record<string, unknown>)[metodo] = function (this: IDBObjectStore, ...args: unknown[]) {
      if (w.e2eBorradoRoto) {
        w.e2eFallosBorrado = (w.e2eFallosBorrado ?? 0) + 1;
        throw new DOMException('Fallo de prueba', 'UnknownError');
      }
      return original.apply(this, args);
    };
  }
});
const romperBorrado = (page: Page, roto: boolean) => page.evaluate((r) => { (window as unknown as VentanaE2e).e2eBorradoRoto = r; }, roto);
const fallosDeBorrado = (page: Page) => page.evaluate(() => (window as unknown as VentanaE2e).e2eFallosBorrado ?? 0);
const marcaDePurga = (page: Page) => page.evaluate(() => localStorage.getItem('purgaCampoPendiente'));

/** Cierra sesión desde el menú; con cambios sin enviar, confirma el aviso (PT6). */
async function cerrarSesion(page: Page) {
  await page.getByRole('button', { name: /^Menú de usuario/ }).click();
  await page.getByRole('menuitem', { name: 'Cerrar sesión' }).click();
  await page.getByRole('dialog', { name: '¿Cerrar sesión?' }).getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page).toHaveURL(/\/login/);
}

/** `OTRO` entra por el formulario de /login de la pestaña, sin recargarla (quien recibe el celular). */
async function entrarComoOtro(page: Page) {
  await page.route('**/api/auth/login', (route) => json(route, { estado: 'sesion', token: jwtDe(OTRO.id), user: sobreDeMe(OTRO) }));
  await page.route('**/api/auth/me', (route) => json(route, sobreDeMe(OTRO)));
  await new LoginPage(page).login(OTRO.username, 'clave-de-prueba');
}

/** El login terminó: la sesión de `OTRO` está abierta (su menú de usuario en la barra). */
const sesionDeOtro = (page: Page) => page.getByRole('button', { name: `Menú de usuario · ${OTRO.name}` });

/** Va a «Mi ruta» por la navegación principal, sin recargar (el login lleva al Tablero). */
const irAMiRuta = (page: Page) =>
  page.getByRole('navigation', { name: 'Navegación principal' }).getByRole('link', { name: 'Mi ruta' }).click();

/** La ruta de `OTRO`: las mismas paradas, a su nombre (es suya, así que se guarda en el celular, P8). */
const rutaDeOtro = (): MiRutaDto => {
  const ruta = rutaBase();
  ruta.paradas = ruta.paradas.map((p) => ({ ...p, mensajero: { id: OTRO.id, nombre: OTRO.name } }));
  return ruta;
};

/** Sirve la ruta de `OTRO` retenida hasta `soltar()`: deja mirar el celular antes de que la pantalla escriba nada en él. */
async function rutaDeOtroRetenida(page: Page) {
  let soltar: () => void = () => {};
  const retenida = new Promise<void>((r) => { soltar = r; });
  await page.route(/\/api\/flito\/logistica\/mi-ruta$/, async (route) => { await retenida; return json(route, rutaDeOtro()); });
  return () => soltar();
}

/** La sesión termina por un 401 al enviar la cola: el aviso pide iniciar sesión y la cola se conserva a propósito. */
async function terminarSesionPor401(page: Page, context: BrowserContext) {
  await page.route(/\/recogida\/items\/[^/]+\/marcar$/, (route) => json(route, { error: RAW }, 401));
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await expect(page).toHaveURL(/\/login/);
}

/** La app abierta de nuevo en una pestaña sin sesión (la nueva no trae el token que siembra `loginAs`). */
async function abrirSinSesion(context: BrowserContext) {
  const app = await context.newPage();
  await app.route('**/api/**', (route) => json(route, []));
  await app.goto('/login');
  await expect(new LoginPage(app).username).toBeVisible();
  return app;
}

test.describe('FLITO — Mi ruta · paradas del mensajero (Épica #15021, bloque 2)', () => {
  // El cierre manda la ubicación del momento (RN-07, best-effort): con el permiso dado la respuesta es inmediata y se verifica.
  test.use({ geolocation: GEO, permissions: ['geolocation'] });

  test('«Para recoger» ordena por lo que falta; la parada marca sin escanear y «Mi ruta» vuelve con el foco en su tarjeta', async ({ page }) => {
    const s = await entrar(page);
    const lista = page.getByRole('region', { name: 'Para recoger · 3' }).getByRole('listitem');
    await expect(lista).toHaveCount(3);
    await expect(lista.nth(0)).toContainText(MEDELLIN.nombre);
    await expect(lista.nth(0)).toContainText('Recogida 4 · 9:40 a. m.');
    await expect(lista.nth(0)).toContainText('Falta cerrarla · 3 de 3 marcados');
    await expect(lista.nth(1)).toContainText(MANIZALES.nombre);
    await expect(lista.nth(1)).toContainText('En curso · 1 de 2 marcados');
    await expect(lista.nth(2)).toContainText(BOGOTA.nombre);
    await expect(lista.nth(2)).toContainText('Por empezar · 3 documentos');
    await expect(lista.nth(2)).not.toContainText(MENSAJERO_USER.name); // S9: su propia ruta no repite el mensajero
    await expect(page.getByRole('heading', { name: 'Entregas · 0' })).toBeVisible();

    await abrir(page, BOGOTA.nombre);
    await expect(page).toHaveURL(/\/flito\/ruta\/parada\/ot-bog$/);
    await expect(page.getByText('Recogida 3 · 9:40 a. m. · 3 documentos')).toBeVisible();
    // S3: orden fijo por placa, aunque la lista llegue desordenada.
    const docs = page.getByRole('list', { name: `Documentos de ${BOGOTA.nombre}` }).getByRole('listitem');
    await expect(docs.nth(0)).toContainText('ZZD 402');
    await expect(docs.nth(1)).toContainText('ZZD 407');
    await expect(docs.nth(2)).toContainText('ZZD 411');
    await expect(docs.nth(1)).toContainText('Licencia de tránsito · Transportes Prueba Norte');
    await expect(page.getByText('Faltan 3 por marcar.')).toBeVisible();
    await expect(page.getByLabel('Buscar placa')).toHaveCount(0); // la búsqueda aparece desde 9 documentos

    await marcar(page, 'ZZD 402', 'La recogí');
    await expect(grupo(page, 'ZZD 402').getByRole('button', { name: 'La recogí' })).toHaveAttribute('aria-pressed', 'true');
    await expect(docs.nth(0)).toContainText('Recogida');
    await anunciado(page, 'ZZD 402: recogida.');
    await expect.poll(() => s.marcas.length).toBe(1);
    expect(s.marcas[0]).toMatchObject({ itemId: 'i-402', cuerpo: { resultado: 'recogido' } });
    expect(s.marcas[0].clave).toMatch(/^[0-9a-f-]{36}$/);
    await expect(page.getByText('Faltan 2 por marcar.')).toBeVisible();

    // Cambiar de idea reemplaza la marca; tocar la que ya está no manda nada (no hay «desmarcar»).
    await marcar(page, 'ZZD 402', 'No estaba');
    await anunciado(page, 'ZZD 402: no estaba. Vuelve a pendientes.');
    await expect(docs.nth(0)).toContainText('No estaba');
    await expect.poll(() => s.marcas.length).toBe(2);
    expect(s.marcas[1].cuerpo).toEqual({ resultado: 'no_estaba' });
    expect(s.marcas[1].clave).not.toBe(s.marcas[0].clave);
    await marcar(page, 'ZZD 402', 'No estaba');
    await expect(grupo(page, 'ZZD 402').getByRole('button', { name: 'No estaba' })).toHaveAttribute('aria-pressed', 'true');
    expect(s.marcas).toHaveLength(2);

    await page.getByRole('button', { name: 'Mi ruta', exact: true }).click();
    await expect(page).toHaveURL(/\/flito\/ruta$/);
    await expect(tarjeta(page, BOGOTA.nombre)).toBeFocused();
    await expect(tarjeta(page, BOGOTA.nombre)).toContainText('En curso · 1 de 3 marcados');
    // El «atrás» del celular hace lo mismo.
    await abrir(page, MANIZALES.nombre);
    await expect(page.getByText('Falta 1 por marcar.')).toBeVisible();
    await page.goBack();
    await expect(tarjeta(page, MANIZALES.nombre)).toBeFocused();
    expect(page.url()).not.toMatch(/ZZ[DEF]/);
  });

  test('con documentos sin marcar, «Continuar al cierre» pregunta antes y el cierre los manda como «No estaba»', async ({ page }) => {
    const s = await entrar(page);
    await abrir(page, BOGOTA.nombre);
    await marcar(page, 'ZZD 402', 'La recogí');
    await expect.poll(() => s.marcas.length).toBe(1);
    const continuar = page.getByRole('button', { name: 'Continuar al cierre' });
    await continuar.click();
    let dialogo = page.getByRole('dialog', { name: '¿No estaban los 2 que faltan?' });
    await expect(dialogo).toContainText('Si sigue, quedan como «No estaba» y vuelven a pendientes para otra recogida: ZZD 407 y ZZD 411.');
    await dialogo.getByRole('button', { name: 'Volver a marcar' }).click();
    await expect(dialogo).toBeHidden();
    await expect(continuar).toBeFocused();

    await continuar.click();
    dialogo = page.getByRole('dialog', { name: '¿No estaban los 2 que faltan?' });
    await dialogo.getByRole('button', { name: 'Sí, no estaban' }).click();
    await expect(page).toHaveURL(/\/flito\/ruta\/parada\/ot-bog\/cerrar$/);
    await expect(page.getByRole('heading', { name: 'Cerrar la parada' })).toBeFocused();
    await expect(page.getByText('1 recogido · 2 no estaban')).toBeVisible();
    const lote = page.locator('[data-lote="501"]');
    await expect(lote).toContainText('Concesionario Demo Centro');
    await expect(lote).toContainText('1 documento');
    await expect(lote).toContainText('Va directo a la compañía');
    await expect(page.getByText('Los 2 que no estaban vuelven a pendientes.')).toBeVisible();
    await expect(page.getByText('Con esta firma queda el acta de la compañía.')).toBeVisible();
    await expect(page.getByLabel('Cédula')).toHaveCount(0); // sin cédula (contrato)

    await page.getByLabel('Nombre completo').fill('Ana Prueba');
    await firmar(page);
    await page.getByRole('button', { name: 'Cerrar la parada' }).click();
    await expect(page.getByRole('heading', { name: 'Parada cerrada' })).toBeFocused();
    expect(s.cierres).toHaveLength(1);
    expect(s.cierres[0]).toMatchObject({ otId: 'ot-bog', cuerpo: { pendientesComoNoEstaba: true, cambiosAFlit: [], firmante: { nombre: 'Ana Prueba' } } });
    const cerrada = page.getByRole('region', { name: 'Parada cerrada' });
    await expect(cerrada).toContainText(`${BOGOTA.nombre} · Recogida 3`);
    await expect(cerrada).toContainText('1 recogido:');
    await expect(cerrada.getByRole('listitem')).toHaveText(['1 de Concesionario Demo Centro va directo a la compañía.']);
    await expect(cerrada).toContainText('2 no estaban: vuelven a pendientes.');
    await expect(cerrada).toContainText('Ya están en «Entregas» para que los lleve.');

    await cerrada.getByRole('button', { name: 'Volver a Mi ruta' }).click();
    await expect(page).toHaveURL(/\/flito\/ruta$/);
    await expect(page.getByRole('heading', { name: 'Para recoger · 2' })).toBeFocused();
    await expect(tarjeta(page, BOGOTA.nombre)).toHaveCount(0);
  });

  test('el cierre arma un lote por compañía, «Pasar por FLIT» pide motivo y la firma exige nombre sin dígitos', async ({ page }) => {
    const consola: string[] = [];
    page.on('console', (m) => consola.push(m.text()));
    const s = await entrar(page);
    await abrir(page, MEDELLIN.nombre);
    await expect(page.getByText('Todos marcados.')).toBeVisible();
    await page.getByRole('button', { name: 'Continuar al cierre' }).click(); // nada por marcar: sin diálogo
    await expect(page.getByRole('heading', { name: 'Cerrar la parada' })).toBeFocused();
    await expect(page.getByText('2 recogidos · 1 no estaba')).toBeVisible();
    const directo = page.locator('[data-lote="501"]');
    const aFlit = page.locator('[data-lote="502"]');
    await expect(directo).toContainText('Va directo a la compañía');
    await expect(aFlit).toContainText('Va a FLIT');
    await expect(aFlit.getByRole('button')).toHaveCount(0); // defecto FLIT: sin acción
    await expect(page.getByText('Una firma sirve para las 2 actas: una por compañía. No se pide cédula.')).toBeVisible();
    await expect(page.getByText('El que no estaba vuelve a pendientes.')).toBeVisible();

    // «Pasar por FLIT»: sin motivo no sigue; con motivo el lote cambia y «Llevarlos directo» lo deshace.
    await directo.getByRole('button', { name: 'Pasarlos por FLIT' }).click();
    let dialogo = page.getByRole('dialog', { name: 'Pasar por FLIT' });
    await expect(dialogo).toContainText('Concesionario Demo Centro · 1 documento');
    await expect(dialogo).toContainText('Esta compañía recibe sus documentos directo. Si los lleva a FLIT, diga por qué.');
    await dialogo.getByRole('button', { name: 'Pasar por FLIT' }).click();
    await expect(dialogo.getByRole('alert').filter({ hasText: 'Elija un motivo.' })).toBeVisible();
    await expect(dialogo.getByRole('combobox', { name: /Motivo/ })).toBeFocused();
    await dialogo.getByRole('combobox', { name: /Motivo/ }).selectOption({ label: 'Lo pidió la compañía' });
    await dialogo.getByRole('button', { name: 'Pasar por FLIT' }).click();
    await expect(dialogo).toBeHidden();
    await expect(directo).toContainText('Pasa por FLIT');
    await expect(directo).toContainText('Motivo: Lo pidió la compañía');
    await expect(directo.getByRole('button', { name: 'Llevarlos directo' })).toBeFocused();
    await directo.getByRole('button', { name: 'Llevarlos directo' }).click();
    await expect(directo).toContainText('Va directo a la compañía');
    await expect(directo.getByRole('button', { name: 'Pasarlos por FLIT' })).toBeFocused();

    await directo.getByRole('button', { name: 'Pasarlos por FLIT' }).click();
    dialogo = page.getByRole('dialog', { name: 'Pasar por FLIT' });
    await dialogo.getByRole('combobox', { name: /Motivo/ }).selectOption({ label: 'Falta un papel' });
    await dialogo.getByLabel('Nota (opcional)').fill('  Pidió revisión  ');
    await dialogo.getByRole('button', { name: 'Pasar por FLIT' }).click();
    await expect(directo).toContainText('Motivo: Falta un papel. Pidió revisión');

    // La firma: los errores van bajo cada campo y el foco al primero.
    const cerrar = page.getByRole('button', { name: 'Cerrar la parada' });
    const nombre = page.getByLabel('Nombre completo');
    await cerrar.click();
    await expect(page.getByText('Escriba el nombre completo de quien entrega.')).toBeVisible();
    await expect(nombre).toBeFocused();
    await nombre.fill('Ana 52123');
    await cerrar.click();
    await expect(page.getByText('Escriba el nombre completo de quien entrega.')).toBeVisible();
    await nombre.fill('Ana Prueba');
    await cerrar.click();
    await expect(page.getByText('Falta la firma de quien entrega.')).toBeVisible();
    expect(s.cierres).toHaveLength(0);
    await firmar(page);
    await cerrar.click();

    await expect(page.getByRole('heading', { name: 'Parada cerrada' })).toBeFocused();
    expect(s.cierres).toHaveLength(1);
    const cuerpo = s.cierres[0].cuerpo;
    expect(cuerpo).toMatchObject({
      pendientesComoNoEstaba: false,
      cambiosAFlit: [{ companiaId: 501, motivoLlegadaId: 'mot-2', motivoNota: 'Pidió revisión' }],
      firmante: { nombre: 'Ana Prueba' },
    });
    expect(cuerpo.firmante?.firma).toMatch(/^data:image\//);
    expect(s.cierres[0].clave).toMatch(/^[0-9a-f-]{36}$/);
    const cerrada = page.getByRole('region', { name: 'Parada cerrada' });
    await expect(cerrada.getByRole('listitem')).toHaveText([
      '1 de Concesionario Demo Centro pasa por FLIT.',
      '1 de Transportes Prueba Norte va a FLIT.',
    ]);
    await expect(cerrada).toContainText('1 no estaba: vuelve a pendientes.');
    await expect(cerrada).not.toContainText('Mientras no había señal');
    // Nada del firmante ni de las placas va a la consola ni a la URL.
    expect(consola.filter((t) => /Ana Prueba|ZZF|data:image/.test(t))).toEqual([]);
    expect(page.url()).not.toMatch(/ZZF/);
  });

  test('los rechazos del cierre se dicen en la pantalla y la parada reasignada vuelve a Mi ruta con su tarjeta', async ({ page }) => {
    const s = await entrar(page);
    const fallas: Array<[number, Record<string, unknown>]> = [
      [400, { error: RAW, codigo: 'FIRMA_REQUERIDA', otId: 'ot-mzl' }],
      [409, { error: RAW, codigo: 'ITEMS_SIN_MARCAR', otId: 'ot-mzl' }],
      [403, { error: RAW }],
      [429, { error: RAW }],
      [422, { error: RAW, codigo: 'MOTIVO_LLEGADA_INVALIDO', otId: 'ot-mzl' }],
      [409, { error: RAW, codigo: 'OT_REASIGNADA', otId: 'ot-mzl' }],
    ];
    await page.route(/\/recogida\/ots\/ot-mzl\/cerrar$/, (route) => {
      const falla = fallas.shift();
      if (!falla) return route.fallback();
      // Reasignada: la siguiente lectura ya no la trae.
      if (falla[1].codigo === 'OT_REASIGNADA') s.ruta.paradas = s.ruta.paradas.filter((p) => p.otId !== 'ot-mzl');
      return json(route, falla[1], falla[0]);
    });
    await abrir(page, MANIZALES.nombre);
    await marcar(page, 'ZZE 502', 'La recogí');
    await expect(page.getByText('Todos marcados.')).toBeVisible();
    await page.getByRole('button', { name: 'Continuar al cierre' }).click();
    await expect(page.getByText('2 recogidos', { exact: true })).toBeVisible(); // sin «0 no estaban»
    await page.getByLabel('Nombre completo').fill('Ana Prueba');
    await firmar(page);
    const cerrar = page.getByRole('button', { name: 'Cerrar la parada' });

    await cerrar.click();
    await expect(page.getByText('Falta la firma de quien entrega.')).toBeVisible();
    await cerrar.click();
    await expect(page.getByText('Faltan documentos por marcar. Vuelva a la parada.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Volver a la parada' })).toHaveCount(2); // el de arriba y el del aviso
    await cerrar.click();
    await expect(page.getByText('No tiene permiso para cerrar paradas. Pídaselo a Operaciones.')).toBeVisible();
    await cerrar.click();
    await expect(page.getByText('Hizo muchos intentos seguidos. Espere un minuto e inténtelo de nuevo.')).toBeVisible();

    // El motivo ya no sirve: el lote vuelve a su destino y se elige otro.
    const directo = page.locator('[data-lote="501"]');
    await directo.getByRole('button', { name: 'Pasarlos por FLIT' }).click();
    const dialogo = page.getByRole('dialog', { name: 'Pasar por FLIT' });
    await dialogo.getByRole('combobox', { name: /Motivo/ }).selectOption({ label: 'Falta un papel' });
    await dialogo.getByRole('button', { name: 'Pasar por FLIT' }).click();
    await expect(directo).toContainText('Pasa por FLIT');
    await cerrar.click();
    await expect(page.getByText('El motivo que eligió para pasar por FLIT ya no se puede usar. Elija otro y cierre de nuevo.')).toBeVisible();
    await expect(directo).toContainText('Va directo a la compañía');
    await expect(page.getByText(RAW)).toHaveCount(0);

    // Operaciones se la pasó a otro mensajero: vuelve a Mi ruta y la tarjeta lo explica.
    await cerrar.click();
    await expect(page).toHaveURL(/\/flito\/ruta$/);
    const tarjetas = page.getByRole('region', { name: /^Cambios que no se guardaron/ });
    await expect(tarjetas.getByRole('heading', { level: 2, name: 'Cambios que no se guardaron · 1' })).toBeVisible();
    await expect(tarjetas).toContainText(`${MANIZALES.nombre} ya no está en su ruta`);
    await expect(tarjetas).toContainText('Operaciones le pasó la recogida 2 de ese organismo a otro mensajero antes de que llegaran sus marcas. No se guardaron: el cierre de la parada.');
    await expect(tarjetas).toContainText('Si tiene esas licencias en la mano, llame a Operaciones antes de entregarlas.');
    await expect(tarjetas).toContainText('«Reintentar» sirve si Operaciones se la devuelve.');
    await expect(page.getByRole('heading', { name: 'Para recoger · 2' })).toBeVisible();
    await tarjetas.getByRole('button', { name: 'Entendido' }).click();
    await expect(tarjetas).toHaveCount(0);
    await expect(tituloRuta(page)).toBeFocused();
    await expect.poll(() => enCelular(page, 'campo-conflictos')).toBe(0);
  });

  test('sin recoger nada, la parada se cierra sin firma', async ({ page }) => {
    const s = await entrar(page);
    await abrir(page, BOGOTA.nombre);
    await page.getByRole('button', { name: 'Continuar al cierre' }).click();
    const dialogo = page.getByRole('dialog', { name: '¿No estaba ninguno?' });
    await expect(dialogo).toContainText('Si sigue, los 3 vuelven a pendientes. La parada se cierra sin firma.');
    await dialogo.getByRole('button', { name: 'Sí, no estaba ninguno' }).click();
    await expect(page.getByText('No recogió nada en esta parada. Los 3 vuelven a pendientes y la parada se cierra sin firma.')).toBeVisible();
    await expect(page.getByLabel('Nombre completo')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'A dónde va cada compañía' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Cerrar la parada' }).click();
    await expect(page.getByRole('heading', { name: 'Parada cerrada' })).toBeVisible();
    expect(s.cierres[0].cuerpo).toEqual({ cambiosAFlit: [], pendientesComoNoEstaba: true, lat: GEO.latitude, lng: GEO.longitude });
    await expect(page.getByRole('region', { name: 'Parada cerrada' })).toContainText('3 no estaban: vuelven a pendientes.');
  });

  test('agregar a la parada: la búsqueda lleva a agregar la placa que no está, sin ponerla en la URL', async ({ page }) => {
    const ruta = rutaBase();
    ruta.paradas = [parada('ot-pal', 5, PALMIRA, Array.from({ length: 9 }, (_, i) => doc(`g-${i + 1}`, `ZZG90${i + 1}`, CIA_DIRECTO)))];
    const s = await entrar(page, { ruta });
    s.extras.ZZY777 = { resultado: 'duplicado' };
    s.extras.ZZY779 = { resultado: 'enlazado', previo: 'in_house' };
    await abrir(page, PALMIRA.nombre);
    const docs = page.getByRole('list', { name: `Documentos de ${PALMIRA.nombre}` }).getByRole('listitem');
    await expect(docs).toHaveCount(9);
    const buscar = page.getByLabel('Buscar placa');
    await buscar.fill('zzg-905');
    await expect(docs).toHaveCount(1);
    await expect(docs.first()).toContainText('ZZG 905');
    await buscar.fill('ZZX999');
    await expect(page.getByText('ZZX 999 no está en la lista de esta parada.')).toBeVisible();
    await page.getByRole('button', { name: 'Agregar ZZX 999' }).click();

    await expect(page).toHaveURL(/\/flito\/ruta\/parada\/ot-pal\/agregar$/);
    await expect(page.getByRole('heading', { name: 'Agregar a esta parada' })).toBeFocused();
    await expect(page.getByText(`${PALMIRA.nombre} · Recogida 5`)).toBeVisible();
    await expect(page.getByLabel('Placa', { exact: true })).toHaveValue('ZZX999');
    await page.getByRole('button', { name: 'Agregar a la parada' }).click();
    await expect(page).toHaveURL(/\/flito\/ruta\/parada\/ot-pal$/);
    expect(s.agregados).toEqual([{ otId: 'ot-pal', cuerpo: { placa: 'ZZX999' }, clave: expect.stringMatching(/^[0-9a-f-]{36}$/) }]);
    const agregados = page.getByRole('region', { name: /^Agregados en esta parada/ });
    await expect(agregados.getByRole('heading', { name: 'Agregados en esta parada · 1' })).toBeVisible();
    await expect(agregados.getByRole('listitem').first()).toBeFocused();
    await expect(agregados).toContainText('Queda como recogida en esta parada.');
    await anunciado(page, 'ZZX 999 agregada: queda como recogida.');

    // Volver sin agregar deja el foco en «Agregar uno…»; sin placa válida no se puede agregar.
    const agregarOtro = page.getByRole('button', { name: 'Agregar uno que no está en la lista' });
    await agregarOtro.click();
    await expect(page.getByRole('button', { name: 'Agregar a la parada' })).toBeDisabled();
    await page.getByRole('button', { name: 'Volver a la parada' }).click();
    await expect(agregarOtro).toBeFocused();

    // Un duplicado no entra; uno que estaba excluido entra y Operaciones queda avisada.
    await agregarOtro.click();
    await page.getByLabel('Placa', { exact: true }).fill('zzy777');
    await page.getByRole('button', { name: 'Agregar a la parada' }).click();
    await expect(agregados.getByRole('heading', { name: 'Agregados en esta parada · 2' })).toBeVisible();
    await expect(agregados.getByRole('listitem').nth(1)).toContainText('No entró');
    await expect(agregados.getByRole('listitem').nth(1)).toContainText('Esta licencia ya se había recogido antes. No entra a esta parada y Operaciones queda avisada. Guárdela aparte y llévela a FLIT.');
    await agregarOtro.click();
    await page.getByLabel('Placa', { exact: true }).fill('ZZY779');
    await page.getByRole('button', { name: 'Agregar a la parada' }).click();
    await expect(agregados.getByRole('listitem').nth(2)).toContainText('Estaba marcada como «Lo gestiona el cliente». Como usted la recogió, entra a esta parada y Operaciones queda avisada.');

    // Sin permiso, la pantalla se queda con su aviso (nunca el texto crudo del API).
    await page.route(/\/recogida\/ots\/ot-pal\/extras$/, (route) => json(route, { error: RAW }, 403));
    await agregarOtro.click();
    await page.getByLabel('Placa', { exact: true }).fill('ZZY778');
    await page.getByRole('button', { name: 'Agregar a la parada' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'No tiene permiso para agregar documentos. Pídaselo a Operaciones.' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Agregar a esta parada' })).toBeVisible();
    await expect(page.getByText(RAW)).toHaveCount(0);
    expect(page.url()).not.toMatch(/ZZ[XY]/);
  });

  test('sin señal: marcas y cierre se guardan en el celular y se envían solos al volver la señal', async ({ page, context }) => {
    const s = await entrar(page);
    await context.setOffline(true);
    await expect(aviso(page)).toContainText('Sin señal. Lo que marque se guarda en el celular.');
    await abrir(page, BOGOTA.nombre);
    await marcar(page, 'ZZD 402', 'La recogí');
    const docs = page.getByRole('list', { name: `Documentos de ${BOGOTA.nombre}` }).getByRole('listitem');
    await expect(docs.nth(0)).toContainText('Recogida');
    await expect(docs.nth(0)).toContainText('Sin enviar: se envía al recuperar la señal.');
    await expect(aviso(page)).toContainText('Sin señal · 1 cambio por enviar. Se envían solos al recuperar la señal.');
    await marcar(page, 'ZZD 407', 'No estaba');
    await marcar(page, 'ZZD 411', 'La recogí');
    await expect(page.getByText('Todos marcados.')).toBeVisible();
    await page.getByRole('button', { name: 'Continuar al cierre' }).click();
    await page.getByLabel('Nombre completo').fill('Ana Prueba');
    await firmar(page);
    await page.getByRole('button', { name: 'Cerrar la parada' }).click();

    const cerrada = page.getByRole('region', { name: 'Cierre guardado en el celular' });
    await expect(cerrada).toContainText('Se envía solo al recuperar la señal. Mientras tanto la parada sigue en su ruta como «Cierre sin enviar» y sus entregas aparecen cuando se envíe. Puede seguir con la siguiente.');
    await expect(cerrada.getByRole('listitem')).toHaveText(['2 de Concesionario Demo Centro van directo a la compañía.']);
    expect(s.marcas).toHaveLength(0);
    expect(s.cierres).toHaveLength(0);
    await expect.poll(() => enCelular(page, 'campo-pending')).toBe(4);
    await cerrada.getByRole('button', { name: 'Volver a Mi ruta' }).click();
    const sinEnviar = page.getByRole('article', { name: `${BOGOTA.nombre}, recogida 3: cierre sin enviar` });
    await expect(sinEnviar).toContainText('La cerró sin señal. Se envía sola al recuperarla.');
    await expect(page.getByRole('region', { name: 'Para recoger · 3' }).getByRole('listitem').last()).toContainText(BOGOTA.nombre);
    await expect(aviso(page)).toContainText('Sin señal · 4 cambios por enviar.');

    await context.setOffline(false);
    await expect.poll(() => s.cierres.length).toBe(1);
    expect(s.marcas.map((m) => [m.itemId, m.cuerpo.resultado])).toEqual([['i-402', 'recogido'], ['i-407', 'no_estaba'], ['i-411', 'recogido']]);
    expect(new Set([...s.marcas, ...s.cierres].map((p) => p.clave)).size).toBe(4);
    expect(s.cierres[0].cuerpo).toMatchObject({ pendientesComoNoEstaba: false, cambiosAFlit: [], firmante: { nombre: 'Ana Prueba' } });
    await expect(page.getByRole('heading', { name: 'Para recoger · 2' })).toBeVisible();
    await expect(sinEnviar).toHaveCount(0);
    await expect(aviso(page)).toHaveCount(0);
    await expect.poll(() => enCelular(page, 'campo-pending')).toBe(0);
  });

  test('con el servidor caído la marca queda por enviar y «Enviar ahora» la manda con la misma clave', async ({ page }) => {
    const s = await entrar(page);
    const intentos: Array<string | undefined> = [];
    let caido = true;
    await page.route(/\/recogida\/items\/i-402\/marcar$/, (route) => {
      if (!caido) return route.fallback();
      intentos.push(claveDe(route));
      return json(route, { error: RAW }, 503);
    });
    await abrir(page, BOGOTA.nombre);
    await marcar(page, 'ZZD 402', 'La recogí');
    const docs = page.getByRole('list', { name: `Documentos de ${BOGOTA.nombre}` }).getByRole('listitem');
    await expect(docs.nth(0)).toContainText('Sin enviar: se envía al recuperar la señal.');
    await expect(aviso(page)).toContainText('1 cambio por enviar.');
    await expect(page.getByText(RAW)).toHaveCount(0);

    caido = false;
    await aviso(page).getByRole('button', { name: 'Enviar ahora' }).click();
    await expect.poll(() => s.marcas.length).toBe(1);
    expect(s.marcas[0].clave).toBe(intentos[0]); // G8: el reintento reusa la clave
    await expect(aviso(page)).toHaveCount(0);
    await expect(docs.nth(0)).not.toContainText('Sin enviar');
  });

  test('con señal, lo que el servidor rechaza queda en «Cambios que no se guardaron» con su texto (PT2)', async ({ page }) => {
    const s = await entrar(page);
    const rechazos: Record<string, string> = { 'i-402': 'ITEM_REUBICADO', 'i-407': 'DOCUMENTO_YA_RECOGIDO', 'i-411': 'ITEM_DEVUELTO' };
    await page.route(/\/recogida\/items\/i-4\d\d\/marcar$/, (route) => {
      const itemId = idDe(route);
      return json(route, { error: RAW, codigo: rechazos[itemId], otId: 'ot-bog', itemId }, 409);
    });
    await abrir(page, BOGOTA.nombre);
    // Otro se la llevó y aquí dijo «No estaba»: es coherente, no deja tarjeta.
    await marcar(page, 'ZZD 402', 'No estaba');
    await expect(grupo(page, 'ZZD 402').getByRole('button', { name: 'No estaba' })).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByRole('region', { name: /^Cambios que no se guardaron/ })).toHaveCount(0);

    await marcar(page, 'ZZD 402', 'La recogí');
    const tarjetas = page.getByRole('region', { name: /^Cambios que no se guardaron/ });
    await expect(tarjetas.getByRole('heading', { level: 3, name: 'Cambios que no se guardaron · 1' })).toBeVisible();
    await expect(grupo(page, 'ZZD 402').getByRole('button', { name: 'La recogí' })).toHaveAttribute('aria-pressed', 'false');
    await marcar(page, 'ZZD 407', 'La recogí');
    await marcar(page, 'ZZD 411', 'La recogí');
    await expect(tarjetas.getByRole('heading', { level: 3, name: 'Cambios que no se guardaron · 3' })).toBeVisible();
    await expect(tarjetas).toContainText('Operaciones cambió algo de su ruta antes de que llegaran. Revise cada uno.');
    const reubicada = tarjetas.getByRole('listitem').filter({ hasText: 'ZZD 402 la registró otro mensajero' });
    await expect(reubicada).toContainText('Otro mensajero registró esta licencia en otra parada.');
    await expect(reubicada).toContainText('Si usted la tiene, guárdela aparte y avise a Operaciones.');
    const yaRecogida = tarjetas.getByRole('listitem').filter({ hasText: 'ZZD 407 ya se había recogido' });
    await expect(yaRecogida).toContainText('Esta licencia ya salió en otra recogida.');
    await expect(yaRecogida).toContainText('Si la tiene en la mano, llévela a FLIT: Operaciones verá la novedad.');
    const devuelta = tarjetas.getByRole('listitem').filter({ hasText: 'ZZD 411 salió de su lista' });
    await expect(devuelta).toContainText(`Operaciones la devolvió a pendientes antes de que llegara su «La recogí» en ${BOGOTA.nombre}.`);
    await expect(devuelta).toContainText('Si la tiene en la mano, agréguela a la parada: queda como recogida.');
    await expect(page.getByText(RAW)).toHaveCount(0);

    // En Mi ruta la misma sección va con h2.
    await page.getByRole('button', { name: 'Mi ruta', exact: true }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Cambios que no se guardaron · 3' })).toBeVisible();
    await abrir(page, BOGOTA.nombre);

    // «Agregarla a la parada» la manda como extra con su placa y la tarjeta se va.
    await devuelta.getByRole('button', { name: 'Agregarla a la parada' }).click();
    await expect.poll(() => s.agregados.length).toBe(1);
    expect(s.agregados[0]).toMatchObject({ otId: 'ot-bog', cuerpo: { placa: 'ZZD411' } });
    await expect(tarjetas.getByRole('heading', { name: 'Cambios que no se guardaron · 2' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Agregados en esta parada · 1' })).toBeVisible();

    // «Entendido» las descarta; el foco pasa a la siguiente y, con la última, al título de la parada.
    await reubicada.getByRole('button', { name: 'Entendido' }).click();
    await expect(tarjetas.getByRole('heading', { name: 'ZZD 407 ya se había recogido' })).toBeFocused();
    await yaRecogida.getByRole('button', { name: 'Entendido' }).click();
    await expect(tarjetas).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 2, name: BOGOTA.nombre })).toBeFocused();
    await expect.poll(() => enCelular(page, 'campo-conflictos')).toBe(0);
  });

  test('lo que llega tarde a una parada reasignada se agrupa; «Reintentar» reusa las claves y la firma (G8, PT1)', async ({ page, context }) => {
    const s = await entrar(page);
    await abrir(page, BOGOTA.nombre);
    await context.setOffline(true);
    await marcar(page, 'ZZD 402', 'La recogí');
    await marcar(page, 'ZZD 407', 'No estaba');
    await marcar(page, 'ZZD 411', 'La recogí');
    await page.getByRole('button', { name: 'Continuar al cierre' }).click();
    await page.getByLabel('Nombre completo').fill('Ana Prueba');
    await firmar(page);
    await page.getByRole('button', { name: 'Cerrar la parada' }).click();
    await expect(page.getByRole('heading', { name: 'Cierre guardado en el celular' })).toBeVisible();
    await page.getByRole('button', { name: 'Volver a Mi ruta' }).click();

    // Mientras tanto, Operaciones se la pasó a otro mensajero.
    let reasignada = true;
    const intentos: Array<string | undefined> = [];
    await page.route(/\/recogida\/(items\/i-4\d\d\/marcar|ots\/ot-bog\/cerrar)$/, (route) => {
      if (!reasignada) return route.fallback();
      intentos.push(claveDe(route));
      return json(route, { error: RAW, codigo: 'OT_REASIGNADA', otId: 'ot-bog' }, 409);
    });
    s.ruta.paradas = s.ruta.paradas.filter((p) => p.otId !== 'ot-bog');
    await context.setOffline(false);

    const tarjetas = page.getByRole('region', { name: /^Cambios que no se guardaron/ });
    await expect(tarjetas.getByRole('heading', { level: 2, name: 'Cambios que no se guardaron · 1' })).toBeVisible();
    await expect(tarjetas).toContainText(`${BOGOTA.nombre} ya no está en su ruta`);
    await expect(tarjetas).toContainText('Operaciones le pasó la recogida 3 de ese organismo a otro mensajero antes de que llegaran sus marcas. '
      + 'No se guardaron: 2 recogidas (ZZD 402 y ZZD 411), 1 que no estaba (ZZD 407) y el cierre de la parada.');
    await expect(page.getByRole('heading', { name: 'Para recoger · 2' })).toBeVisible();
    expect(intentos).toHaveLength(4);
    await expect.poll(() => enCelular(page, 'campo-conflictos')).toBe(4);

    // Operaciones se la devuelve: «Reintentar» manda lo mismo con las mismas claves, firma incluida.
    reasignada = false;
    s.ruta.paradas = [...s.ruta.paradas, paradaBogota()];
    await tarjetas.getByRole('button', { name: 'Reintentar' }).click();
    await expect.poll(() => s.cierres.length).toBe(1);
    expect([...s.marcas, ...s.cierres].map((p) => p.clave)).toEqual(intentos);
    expect(s.cierres[0].cuerpo.firmante?.nombre).toBe('Ana Prueba');
    expect(s.cierres[0].cuerpo.firmante?.firma).toMatch(/^data:image\//);
    await expect(tarjetas).toHaveCount(0);
    await expect(tituloRuta(page)).toBeFocused();
    await expect(tarjeta(page, BOGOTA.nombre)).toHaveCount(0);
    await expect.poll(() => enCelular(page, 'campo-conflictos')).toBe(0);
  });

  test('sin señal al abrir, se ve la ruta guardada de hoy; si el destino cambió mientras tanto, el cierre lo dice (P8, R7)', async ({ page }) => {
    const s = await entrar(page);
    await expect.poll(() => enCelular(page, 'ruta-cache')).toBe(1);
    await page.route(/\/api\/flito\/logistica\/mi-ruta$/, (route) => route.abort('internetdisconnected'));
    s.destinos[CIA_DIRECTO.id] = 'flit';
    await page.reload();

    await expect(page.getByText('Es su ruta de las 10:30 a. m., guardada en el celular. Se actualiza sola al recuperar la señal.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Para recoger · 3' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Entregas' })).toBeVisible();
    await expect(page.getByText('Las entregas se ven con señal.')).toBeVisible();

    await abrir(page, MEDELLIN.nombre);
    await page.getByRole('button', { name: 'Continuar al cierre' }).click();
    await expect(page.locator('[data-lote="501"]')).toContainText('Va directo a la compañía');
    await page.getByLabel('Nombre completo').fill('Ana Prueba');
    await firmar(page);
    await page.getByRole('button', { name: 'Cerrar la parada' }).click();
    const cerrada = page.getByRole('region', { name: 'Parada cerrada' });
    await expect(cerrada).toContainText('Mientras no había señal cambió el destino de Concesionario Demo Centro: ahora va a FLIT.');
    await expect(cerrada.getByRole('listitem')).toHaveText([
      '1 de Concesionario Demo Centro va a FLIT.',
      '1 de Transportes Prueba Norte va a FLIT.',
    ]);
  });

  test('sin el permiso de confirmar ve sus paradas pero no las marca ni las cierra (S11)', async ({ page }) => {
    await entrar(page, { funciones: [VER] });
    await expect(page.getByText('Puede ver sus paradas, pero no marcarlas ni cerrarlas: le falta el permiso para confirmar recogidas. Pídaselo a Operaciones.')).toBeVisible();
    await abrir(page, BOGOTA.nombre);
    await expect(page.getByRole('button', { name: 'La recogí' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Continuar al cierre' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Agregar uno que no está en la lista' })).toHaveCount(0);
    await page.goto('/flito/ruta/parada/ot-bog/cerrar');
    await expect(page).toHaveURL(/\/flito\/ruta\/parada\/ot-bog$/);
    await expect(page.getByRole('heading', { name: 'Cerrar la parada' })).toHaveCount(0);
  });

  test('quien opera paradas ajenas ve el mensajero de cada una y su ruta no queda guardada en el equipo (S9, P8)', async ({ page }) => {
    const ruta = rutaBase();
    ruta.paradas[1] = { ...ruta.paradas[1], mensajero: { id: 77, nombre: 'Mensajero Demo Dos' } };
    await entrar(page, { funciones: [...FUNCIONES, 'logistica.actas.operar_ajenas'], ruta });
    await expect(tarjeta(page, MANIZALES.nombre)).toContainText('Recogida 2 · 9:40 a. m. · Mensajero Demo Dos');
    await expect(tarjeta(page, BOGOTA.nombre)).toContainText(`Recogida 3 · 9:40 a. m. · ${MENSAJERO_USER.name}`);
    // Negativo: se da un margen a la escritura (asíncrona) que no debe ocurrir.
    await page.waitForTimeout(500);
    expect(await enCelular(page, 'ruta-cache')).toBe(0);
  });

  test('los cuatro estados de Mi ruta: cargando, error con «Reintentar» y sin paradas', async ({ page }) => {
    const ruta = rutaBase();
    ruta.paradas = [];
    await loginAs(page, MENSAJERO_USER, { funciones: FUNCIONES });
    await servidorRuta(page, ruta);
    // Cae hasta que se ve el error (en desarrollo React puede leer dos veces al montar).
    let soltar: () => void = () => {};
    const espera = new Promise<void>((r) => { soltar = r; });
    let caida = true;
    await page.route(/\/api\/flito\/logistica\/mi-ruta$/, async (route) => {
      if (!caida) return route.fallback();
      await espera;
      return json(route, { error: RAW }, 500);
    });
    await page.goto('/flito/ruta');
    await expect(page.getByRole('status', { name: 'Cargando su ruta…' })).toBeVisible();
    soltar();
    await expect(page.getByText('No pudimos cargar su ruta.')).toBeVisible();
    await expect(page.getByText('Revise la señal e inténtelo de nuevo. Lo que ya marcó en el celular no se pierde.')).toBeVisible();
    await expect(page.getByText(RAW)).toHaveCount(0);
    caida = false;
    await page.getByRole('button', { name: 'Reintentar' }).click();
    await expect(page.getByRole('heading', { name: 'Para recoger · 0' })).toBeVisible();
    await expect(page.getByText('No tiene paradas por recoger. Cuando Operaciones le mande una recogida, aparece aquí.')).toBeVisible();
  });

  test('la sesión vencida no pierde los cambios: el aviso pide iniciar sesión para enviarlos', async ({ page }) => {
    const s = await entrar(page);
    await page.route(/\/recogida\/items\/i-402\/marcar$/, (route) => json(route, { error: RAW }, 401));
    await abrir(page, BOGOTA.nombre);
    await marcar(page, 'ZZD 402', 'La recogí');
    await expect(page.getByText('Su sesión se cerró. Tiene 1 cambio sin enviar: inicie sesión para enviarlo.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Iniciar sesión' })).toBeVisible();
    await expect(aviso(page)).toHaveCount(0);
    expect(s.marcas).toHaveLength(0);
    await expect.poll(() => enCelular(page, 'campo-pending')).toBe(1);
  });

  test('a11y (axe): Mi ruta, la parada, agregar y cerrar', async ({ page }) => {
    test.skip(!process.env.QA_AXE_CDN && !process.env.QA_AXE_PATH, 'axe requiere QA_AXE_CDN=1 o QA_AXE_PATH');
    await entrar(page);
    esperarSinViolacionesGraves(await correrAxe(page), 'Mi ruta · Para recoger');
    await abrir(page, MEDELLIN.nombre);
    esperarSinViolacionesGraves(await correrAxe(page), 'Mi ruta · la parada');
    await page.getByRole('button', { name: 'Agregar uno que no está en la lista' }).click();
    await page.getByLabel('Placa', { exact: true }).fill('ZZX999');
    esperarSinViolacionesGraves(await correrAxe(page), 'Mi ruta · agregar a esta parada');
    await page.getByRole('button', { name: 'Volver a la parada' }).click();
    await page.getByRole('button', { name: 'Continuar al cierre' }).click();
    await page.locator('[data-lote="501"]').getByRole('button', { name: 'Pasarlos por FLIT' }).click();
    esperarSinViolacionesGraves(await correrAxe(page), 'Mi ruta · pasar por FLIT');
    await page.getByRole('dialog', { name: 'Pasar por FLIT' }).getByRole('button', { name: 'Cancelar' }).click();
    await page.getByRole('button', { name: 'Cerrar la parada' }).click();
    esperarSinViolacionesGraves(await correrAxe(page), 'Mi ruta · cerrar la parada (con errores)');
  });

  test('cerrar sesión con cambios sin enviar avisa antes; al confirmar se borran del celular, también los conflictos con su firma (PT6)', async ({ page }) => {
    await entrar(page);
    // Un conflicto anterior que conserva la firma (OT_REASIGNADA, PT1): el cierre de sesión también lo borra.
    await sembrar(page, 'campo-conflictos', cierreReasignado('k-reasignada-hoy', Date.now(), MENSAJERO_USER.id));
    expect(await enCelular(page, 'campo-conflictos')).toBe(1);
    await page.route(/\/recogida\/items\/i-402\/marcar$/, (route) => json(route, { error: RAW }, 503));
    await abrir(page, BOGOTA.nombre);
    await marcar(page, 'ZZD 402', 'La recogí');
    await expect(aviso(page)).toContainText('1 cambio por enviar.');

    const usuario = page.getByRole('button', { name: /^Menú de usuario/ });
    await usuario.click();
    await page.getByRole('menuitem', { name: 'Cerrar sesión' }).click();
    let dialogo = page.getByRole('dialog', { name: '¿Cerrar sesión?' });
    await expect(dialogo).toContainText('Tiene 1 cambio sin enviar. Si cierra sesión, se borra.');
    await dialogo.getByRole('button', { name: 'Cancelar' }).click();
    await expect(dialogo).toBeHidden();
    await expect(usuario).toBeFocused();
    await expect(page).toHaveURL(/\/flito\/ruta\/parada\/ot-bog$/);

    await usuario.click();
    await page.getByRole('menuitem', { name: 'Cerrar sesión' }).click();
    dialogo = page.getByRole('dialog', { name: '¿Cerrar sesión?' });
    await dialogo.getByRole('button', { name: 'Cerrar sesión' }).click();
    await expect(page).toHaveURL(/\/login/);
    await expect.poll(() => enCelular(page, 'campo-pending')).toBe(0);
    await expect.poll(() => enCelular(page, 'campo-conflictos')).toBe(0);
    await expect.poll(() => enCelular(page, 'ruta-cache')).toBe(0);
    // N3: el borrado terminó bien, así que no deja la marca de borrado pendiente.
    await expect.poll(() => page.evaluate(() => localStorage.getItem('purgaCampoPendiente'))).toBeNull();
  });

  // ── Ronda 2 (B1–B5, N6, delta de contrato de B2a) ──────────────────────────────────────────────────────────────

  test('B1: con algo de la parada en cola, la corrección sale detrás en orden y el cierre manda antes esa cola', async ({ page }) => {
    const s = await entrar(page);
    const orden: string[] = [];
    await page.route(/\/recogida\/(items\/[^/]+\/marcar|ots\/[^/]+\/cerrar)$/, (route) => {
      orden.push(`${route.request().url().endsWith('/cerrar') ? 'cerrar' : 'marcar'}:${idDe(route)}`);
      return route.fallback();
    });
    const caido = { 'i-402': true, 'i-407': true } as Record<string, boolean>;
    const intentos: Array<string | undefined> = [];
    await page.route(/\/recogida\/items\/i-40[27]\/marcar$/, (route) => {
      const itemId = idDe(route);
      if (!caido[itemId]) return route.fallback();
      if (itemId === 'i-402') intentos.push(claveDe(route));
      return json(route, { error: RAW }, 503);
    });
    await abrir(page, BOGOTA.nombre);
    const docs = page.getByRole('list', { name: `Documentos de ${BOGOTA.nombre}` }).getByRole('listitem');

    // El servidor no responde: «La recogí» queda en el celular.
    await marcar(page, 'ZZD 402', 'La recogí');
    await expect(docs.nth(0)).toContainText('Sin enviar: se envía al recuperar la señal.');
    await expect.poll(() => enCelular(page, 'campo-pending')).toBe(1);

    // Ya responde, pero nadie pulsó «Enviar ahora»: la corrección no se adelanta a la marca vieja, sale detrás.
    caido['i-402'] = false;
    await marcar(page, 'ZZD 402', 'No estaba');
    await expect.poll(() => s.marcas.length).toBe(2);
    expect(s.marcas.map((m) => [m.itemId, m.cuerpo.resultado])).toEqual([['i-402', 'recogido'], ['i-402', 'no_estaba']]);
    expect(s.marcas[0].clave).toBe(intentos[0]); // la vieja, con su misma clave (G8)
    expect(s.ruta.paradas.find((p) => p.otId === 'ot-bog')?.documentos.find((d) => d.itemId === 'i-402')?.estado).toBe('no_estaba');
    await expect(aviso(page)).toHaveCount(0);
    await expect(grupo(page, 'ZZD 402').getByRole('button', { name: 'No estaba' })).toHaveAttribute('aria-pressed', 'true');

    // El cierre manda antes lo que la parada tiene en cola: la marca llega antes que el cierre y el cierre sale con señal.
    await marcar(page, 'ZZD 411', 'La recogí');
    await expect.poll(() => s.marcas.length).toBe(3);
    await marcar(page, 'ZZD 407', 'La recogí');
    await expect(docs.filter({ hasText: 'ZZD 407' })).toContainText('Sin enviar: se envía al recuperar la señal.');
    caido['i-407'] = false;
    await page.getByRole('button', { name: 'Continuar al cierre' }).click();
    await page.getByLabel('Nombre completo').fill('Ana Prueba');
    await firmar(page);
    await page.getByRole('button', { name: 'Cerrar la parada' }).click();
    await expect(page.getByRole('heading', { name: 'Parada cerrada' })).toBeVisible();
    expect(orden).toEqual(['marcar:i-402', 'marcar:i-402', 'marcar:i-411', 'marcar:i-407', 'cerrar:ot-bog']);
    expect(s.cierres[0].cuerpo).toMatchObject({ pendientesComoNoEstaba: false, firmante: { nombre: 'Ana Prueba' } });
    await expect.poll(() => enCelular(page, 'campo-pending')).toBe(0);
  });

  test('N6: si la API pide la firma (400 FIRMA_REQUERIDA) que la pantalla no mostraba, aparece el bloque de firma', async ({ page }) => {
    const s = await entrar(page);
    let pedirFirma = true;
    await page.route(/\/recogida\/ots\/ot-bog\/cerrar$/, (route) => {
      if (!pedirFirma) return route.fallback();
      pedirFirma = false;
      return json(route, { error: RAW, codigo: 'FIRMA_REQUERIDA', otId: 'ot-bog' }, 400);
    });
    await abrir(page, BOGOTA.nombre);
    await page.getByRole('button', { name: 'Continuar al cierre' }).click();
    await page.getByRole('dialog', { name: '¿No estaba ninguno?' }).getByRole('button', { name: 'Sí, no estaba ninguno' }).click();
    await expect(page.getByText('No recogió nada en esta parada. Los 3 vuelven a pendientes y la parada se cierra sin firma.')).toBeVisible();
    await expect(page.getByLabel('Nombre completo')).toHaveCount(0);

    await page.getByRole('button', { name: 'Cerrar la parada' }).click();
    // La API tiene algo que firmar (p. ej. un recogido que tapaba un «No estaba» en cola): el bloque aparece con el foco.
    await expect(page.getByLabel('Nombre completo')).toBeFocused();
    await expect(page.getByText('Falta la firma de quien entrega.')).toBeVisible();
    await expect(page.getByText('No recogió nada en esta parada. Los 3 vuelven a pendientes y la parada se cierra con la firma de quien entrega.')).toBeVisible();
    await expect(page.getByText(RAW)).toHaveCount(0);
    expect(s.cierres).toHaveLength(0);

    await page.getByLabel('Nombre completo').fill('Ana Prueba');
    await firmar(page);
    await page.getByRole('button', { name: 'Cerrar la parada' }).click();
    await expect(page.getByRole('heading', { name: 'Parada cerrada' })).toBeVisible();
    expect(s.cierres[0].cuerpo).toMatchObject({ pendientesComoNoEstaba: true, firmante: { nombre: 'Ana Prueba' } });
  });

  test('B2a (N10): sin recogidos pero con una licencia «Sin trámite» agregada, el cierre pide la firma', async ({ page }) => {
    const ruta = rutaBase();
    ruta.paradas[0].extras = [{ resultado: 'pendiente_tramite', previo: null, placa: 'ZZX999', itemId: null, novedadId: 'nov-ZZX999', creadoEn: MARCADO }];
    const s = await entrar(page, { ruta });
    await abrir(page, BOGOTA.nombre);
    await page.getByRole('button', { name: 'Continuar al cierre' }).click();
    const dialogo = page.getByRole('dialog', { name: '¿No estaban los 3 que faltan?' });
    await expect(dialogo).not.toContainText('sin firma');
    await dialogo.getByRole('button', { name: 'Sí, no estaban' }).click();
    await expect(page.getByText('0 recogidos · 3 no estaban · 1 sin trámite')).toBeVisible();
    await expect(page.getByLabel('Nombre completo')).toBeVisible();
    await page.getByLabel('Nombre completo').fill('Ana Prueba');
    await firmar(page);
    await page.getByRole('button', { name: 'Cerrar la parada' }).click();
    await expect(page.getByRole('heading', { name: 'Parada cerrada' })).toBeVisible();
    expect(s.cierres[0].cuerpo).toMatchObject({ pendientesComoNoEstaba: true, firmante: { nombre: 'Ana Prueba' } });
  });

  test('N6 (PT1): el cierre en cola que choca con un código distinto de OT_REASIGNADA queda en conflictos sin la firma', async ({ page, context }) => {
    const s = await entrar(page);
    await abrir(page, BOGOTA.nombre);
    await context.setOffline(true);
    await marcar(page, 'ZZD 402', 'La recogí');
    await marcar(page, 'ZZD 407', 'La recogí');
    await marcar(page, 'ZZD 411', 'No estaba');
    await page.getByRole('button', { name: 'Continuar al cierre' }).click();
    await page.getByLabel('Nombre completo').fill('Ana Prueba');
    await firmar(page);
    await page.getByRole('button', { name: 'Cerrar la parada' }).click();
    await expect(page.getByRole('heading', { name: 'Cierre guardado en el celular' })).toBeVisible();
    await page.getByRole('button', { name: 'Volver a Mi ruta' }).click();

    // Mientras tanto Operaciones cerró la parada: las marcas entran y el cierre choca con OT_CERRADA.
    await page.route(/\/recogida\/ots\/ot-bog\/cerrar$/, (route) => json(route, { error: RAW, codigo: 'OT_CERRADA', otId: 'ot-bog' }, 409));
    await context.setOffline(false);
    const tarjetas = page.getByRole('region', { name: /^Cambios que no se guardaron/ });
    await expect(tarjetas).toContainText(`La parada de ${BOGOTA.nombre} ya estaba cerrada`);
    await expect(tarjetas).toContainText('Su cierre llegó cuando la parada ya estaba cerrada y no se guardó de nuevo.');
    expect(s.marcas).toHaveLength(3);
    await expect.poll(() => enCelular(page, 'campo-conflictos')).toBe(1);
    const [guardado] = await conflictosEnCelular(page);
    expect(guardado.codigo).toBe('OT_CERRADA');
    expect(guardado.campos).toEqual(expect.arrayContaining(['cambiosAFlit', 'pendientesComoNoEstaba']));
    expect(guardado.campos).not.toContain('firmante');
  });

  test('VERSION_OT: con señal la marca vuelve atrás y el pie lo dice en una frase hasta la siguiente marca; desde la cola, tarjeta propia', async ({ page, context }) => {
    await entrar(page);
    let lecturas = 0;
    await page.route(/\/api\/flito\/logistica\/mi-ruta$/, (route) => { lecturas += 1; return route.fallback(); });
    await page.route(/\/recogida\/items\/i-402\/marcar$/, (route) =>
      json(route, { error: RAW, codigo: 'VERSION_OT', otId: 'ot-bog', itemId: 'i-402' }, 409));
    await abrir(page, BOGOTA.nombre);
    const antes = lecturas;
    await marcar(page, 'ZZD 402', 'La recogí');
    const pie = page.getByRole('alert').filter({ hasText: 'cambió de parada' });
    await expect(pie).toContainText('ZZD 402 cambió de parada mientras la marcaba: revise cómo quedó.');
    await expect(grupo(page, 'ZZD 402').getByRole('button', { name: 'La recogí' })).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => lecturas).toBeGreaterThan(antes);
    await expect(page.getByRole('region', { name: /^Cambios que no se guardaron/ })).toHaveCount(0);
    await expect.poll(() => enCelular(page, 'campo-conflictos')).toBe(0);
    await expect(page.getByText(RAW)).toHaveCount(0);
    await expect(pie.getByRole('button')).toHaveCount(0); // una frase, sin botón: se va con la siguiente marca
    // La marca con señal tiene que terminar antes de quitar la señal: si sigue en vuelo, cae a la cola y el aviso cuenta 2.
    const marcada411 = page.waitForResponse(/\/recogida\/items\/i-411\/marcar$/);
    await marcar(page, 'ZZD 411', 'La recogí');
    await marcada411;
    await expect(pie).toHaveCount(0);

    // Sin señal la marca va a la cola; al volver la señal el VERSION_OT deja su tarjeta, con su copy.
    await context.setOffline(true);
    await marcar(page, 'ZZD 402', 'La recogí');
    await expect(aviso(page)).toContainText('Sin señal · 1 cambio por enviar.');
    await context.setOffline(false);
    const tarjetas = page.getByRole('region', { name: /^Cambios que no se guardaron/ });
    const movida = tarjetas.getByRole('listitem').filter({ hasText: 'ZZD 402 cambió de parada mientras se guardaba' });
    await expect(movida).toContainText(`Su cambio en ${BOGOTA.nombre} no se guardó porque la licencia se movió mientras llegaba.`);
    await expect(movida).toContainText('Revise la parada: si la licencia sigue en su lista, márquela de nuevo.');
    await expect(pie).toHaveCount(0);
    await movida.getByRole('button', { name: 'Entendido' }).click();
    await expect(tarjetas).toHaveCount(0);
    await expect.poll(() => enCelular(page, 'campo-conflictos')).toBe(0);
  });

  test('agregar: VERSION_OT lo dice en una frase y LICENCIA_NO_ENCONTRADA da el mensaje único (también otro proveedor)', async ({ page }) => {
    const s = await entrar(page);
    const respuestas: Array<[number, Record<string, unknown>]> = [
      [409, { error: RAW, codigo: 'VERSION_OT', otId: 'ot-bog' }],
      [422, { error: RAW, codigo: 'LICENCIA_NO_ENCONTRADA', otId: 'ot-bog' }],
    ];
    await page.route(/\/recogida\/ots\/ot-bog\/extras$/, (route) => {
      const r = respuestas.shift();
      return r ? json(route, r[1], r[0]) : route.fallback();
    });
    await abrir(page, BOGOTA.nombre);
    await page.getByRole('button', { name: 'Agregar uno que no está en la lista' }).click();
    await page.getByLabel('Placa', { exact: true }).fill('ZZX999');
    const agregar = page.getByRole('button', { name: 'Agregar a la parada' });
    await agregar.click();
    await expect(page.getByRole('alert').filter({ hasText: 'cambió de parada' }))
      .toHaveText('Esa licencia cambió de parada mientras la agregaba: revise la parada e inténtelo de nuevo.');
    await agregar.click();
    await expect(page.getByRole('alert').filter({ hasText: MENSAJE_LT_NO_ENCONTRADA }))
      .toHaveText(`${MENSAJE_LT_NO_ENCONTRADA}. Revise la placa y, si la tiene en la mano, avise a Operaciones.`);
    await expect(page.getByText(RAW)).toHaveCount(0);
    expect(s.agregados).toHaveLength(0);
    await agregar.click();
    await expect(page.getByRole('heading', { name: 'Agregados en esta parada · 1' })).toBeVisible();
  });

  test('B2: un envío de la cola que no responde se corta a los 20 s y la cola queda para «Enviar ahora»', async ({ page }) => {
    await page.clock.install();
    const s = await entrar(page);
    let servidor: 'caido' | 'colgado' | 'bien' = 'caido';
    await page.route(/\/recogida\/items\/i-402\/marcar$/, (route) => {
      if (servidor === 'bien') return route.fallback();
      if (servidor === 'caido') return json(route, { error: RAW }, 503);
      return undefined; // colgado: no responde; solo el tope de la cola lo corta
    });
    await abrir(page, BOGOTA.nombre);
    await marcar(page, 'ZZD 402', 'La recogí');
    await expect(aviso(page)).toContainText('1 cambio por enviar.');

    servidor = 'colgado';
    await aviso(page).getByRole('button', { name: 'Enviar ahora' }).click();
    await expect(aviso(page).getByRole('button', { name: 'Enviando…' })).toBeDisabled();
    await page.clock.fastForward(21_000);
    await expect(aviso(page).getByRole('button', { name: 'Enviar ahora' })).toBeEnabled();
    expect(await enCelular(page, 'campo-pending')).toBe(1);

    servidor = 'bien';
    await aviso(page).getByRole('button', { name: 'Enviar ahora' }).click();
    await expect.poll(() => s.marcas.length).toBe(1);
    await expect(aviso(page)).toHaveCount(0);
  });

  test('B3 y B4: la entrega en cola que el servidor rechaza se borra sin conflicto, y la firma de otro día se quita aunque sea de otro usuario', async ({ page }) => {
    await entrar(page);
    const ayer = Date.now() - 36 * 3600 * 1000;
    await sembrar(page, 'campo-conflictos', cierreReasignado('k-reasignada-ayer', ayer, 999_999));
    await sembrar(page, 'campo-pending', {
      key: 'k-entrega', path: '/flito/logistica/actas/acta-demo/entregar', label: 'Entrega', createdAt: Date.now(),
      body: { receptorNombre: 'Receptor De Prueba', receptorDocumento: '1234567', firma: 'data:image/png;base64,AAAA' },
    });
    let entregas = 0;
    await page.route(/\/api\/flito\/logistica\/actas\/acta-demo\/entregar$/, (route) => {
      entregas += 1;
      return json(route, { error: RAW, codigo: 'DATOS_INVALIDOS' }, 422);
    });
    await page.reload();
    await expect(page.getByRole('heading', { name: /^Para recoger · \d+$/ })).toBeVisible();
    // Mi ruta manda la cola al abrir con señal.
    await expect.poll(() => entregas).toBe(1);
    await expect.poll(() => enCelular(page, 'campo-pending')).toBe(0);
    await expect(aviso(page)).toHaveCount(0);
    // B3: la entrega no pasó a conflictos. B4: el conflicto de otro usuario sigue, pero sin la firma del día anterior.
    await expect.poll(async () => (await conflictosEnCelular(page)).map((c) => [c.codigo, c.campos]))
      .toEqual([['OT_REASIGNADA', ['cambiosAFlit', 'pendientesComoNoEstaba']]]);
    await expect(page.getByRole('region', { name: /^Cambios que no se guardaron/ })).toHaveCount(0);
  });

  test('B5: si cierra sesión mientras la cola se envía, la respuesta que llega después ya no escribe en el celular', async ({ page }) => {
    await entrar(page);
    const enVuelo: { ruta?: Route } = {};
    let caido = true;
    await page.route(/\/recogida\/items\/i-402\/marcar$/, (route) => {
      if (caido) return json(route, { error: RAW }, 503);
      enVuelo.ruta = route; // queda en vuelo hasta que el test la suelte
      return undefined;
    });
    await abrir(page, BOGOTA.nombre);
    await marcar(page, 'ZZD 402', 'La recogí');
    await expect(aviso(page)).toContainText('1 cambio por enviar.');
    caido = false;
    await aviso(page).getByRole('button', { name: 'Enviar ahora' }).click();
    await expect.poll(() => enVuelo.ruta !== undefined).toBe(true);

    await page.getByRole('button', { name: /^Menú de usuario/ }).click();
    await page.getByRole('menuitem', { name: 'Cerrar sesión' }).click();
    await page.getByRole('dialog', { name: '¿Cerrar sesión?' }).getByRole('button', { name: 'Cerrar sesión' }).click();
    await expect(page).toHaveURL(/\/login/);
    await expect.poll(() => enCelular(page, 'campo-pending')).toBe(0);

    // Llega un rechazo que antes iba a conflictos: con la purga hecha, no se vuelve a guardar nada.
    const respuesta = page.waitForResponse(/\/recogida\/items\/i-402\/marcar$/);
    await json(enVuelo.ruta!, { error: RAW, codigo: 'ITEM_DEVUELTO', otId: 'ot-bog', itemId: 'i-402' }, 409);
    await respuesta;
    await page.waitForTimeout(500); // lo que la cola haría tras la respuesta (una transacción) ya pasó
    expect(await enCelular(page, 'campo-conflictos')).toBe(0);
    expect(await enCelular(page, 'campo-pending')).toBe(0);
  });

  // ── Ronda 3 (gate QA B-1 a B-4; Notas de william N1, N2a, N3 y N6) ─────────────────────────────────────────────

  test('P8 (N6): la ruta guardada va por lista blanca: ni las entregas ni un campo raíz nuevo llegan al celular', async ({ page }) => {
    // Una entrega con dirección y el contacto que mandaba un API anterior al bloque 2 (datos de prueba).
    const entrega: RutaEntrega & { contactoNombre: string } = {
      actaId: 'acta-demo-1', companiaNombre: CIA_DIRECTO.nombre, direccionEntrega: 'Calle de Prueba 12-34, oficina 5', destino: 'cliente',
      trasladoId: null, documentos: [{ id: 'doc-demo-1', placa: 'ZZH801', idFlit: 'FLIT-E2E-801', numeroLt: null }],
      contactoNombre: 'Contacto De Prueba',
    };
    const ruta = { ...rutaBase(), entregas: [entrega], extraRaiz: 'x' };
    await entrar(page, { ruta });
    await expect(page.getByRole('heading', { name: 'Entregas · 1' })).toBeVisible();
    await expect.poll(() => enCelular(page, 'ruta-cache')).toBe(1);

    const [guardada] = await leerAlmacen<{ userId: number; dto: Record<string, unknown> }>(page, 'ruta-cache');
    expect(guardada.userId).toBe(MENSAJERO_USER.id);
    expect(guardada.dto).not.toHaveProperty('entregas');
    expect(Object.keys(guardada.dto).sort()).toEqual(['generadoEn', 'motivosLlegada', 'paradas']);
    const texto = JSON.stringify(guardada);
    for (const dato of ['extraRaiz', 'Calle de Prueba', 'Contacto De Prueba', 'acta-demo-1', 'ZZH801']) expect(texto).not.toContain(dato);
  });

  test('§4.8 (R6): sin señal, el extra agregado sin ningún «La recogí» queda «Por revisar» y el cierre en cola lleva la firma', async ({ page, context }) => {
    const s = await entrar(page);
    await abrir(page, BOGOTA.nombre);
    await context.setOffline(true);
    await page.getByRole('button', { name: 'Agregar uno que no está en la lista' }).click();
    await page.getByLabel('Placa', { exact: true }).fill('ZZX999');
    await page.getByRole('button', { name: 'Agregar a la parada' }).click();
    await expect(page).toHaveURL(/\/flito\/ruta\/parada\/ot-bog$/);
    const agregados = page.getByRole('region', { name: /^Agregados en esta parada/ });
    await expect(agregados.getByRole('heading', { name: 'Agregados en esta parada · 1' })).toBeVisible();
    const fila = agregados.getByRole('listitem').first();
    await expect(fila).toContainText('ZZX 999');
    await expect(fila).toContainText('Por revisar');
    await expect(fila).toContainText('Sin señal: la revisamos al recuperar la señal.');

    // Nada marcado como recogido, pero el extra puede resultar recogido o sin trámite: el cierre pide la firma.
    await page.getByRole('button', { name: 'Continuar al cierre' }).click();
    await page.getByRole('dialog', { name: '¿No estaban los 3 que faltan?' }).getByRole('button', { name: 'Sí, no estaban' }).click();
    await expect(page.getByText('0 recogidos · 3 no estaban · 1 por revisar')).toBeVisible();
    await expect(page.getByText('No recogió nada en esta parada. Los 3 vuelven a pendientes y la parada se cierra con la firma de quien entrega.')).toBeVisible();
    const cerrar = page.getByRole('button', { name: 'Cerrar la parada' });
    await cerrar.click();
    await expect(page.getByText('Escriba el nombre completo de quien entrega.')).toBeVisible();
    await page.getByLabel('Nombre completo').fill('Ana Prueba');
    await firmar(page);
    await cerrar.click();
    await expect(page.getByRole('heading', { name: 'Cierre guardado en el celular' })).toBeVisible();

    // En la cola, en orden: el extra y, detrás, el cierre con la firma.
    const cola = (await leerAlmacen<{ path: string; createdAt: number; body: Record<string, unknown> }>(page, 'campo-pending'))
      .sort((a, b) => a.createdAt - b.createdAt);
    expect(cola.map((op) => op.path)).toEqual(['/flito/logistica/recogida/ots/ot-bog/extras', '/flito/logistica/recogida/ots/ot-bog/cerrar']);
    expect(cola[1].body).toMatchObject({ pendientesComoNoEstaba: true, firmante: { nombre: 'Ana Prueba' } });
    expect(s.agregados).toHaveLength(0);
    expect(s.cierres).toHaveLength(0);

    // Al volver la señal sale todo en orden, y el cierre con su firma.
    await context.setOffline(false);
    await expect.poll(() => s.cierres.length).toBe(1);
    expect(s.agregados).toEqual([{ otId: 'ot-bog', cuerpo: { placa: 'ZZX999' }, clave: expect.stringMatching(/^[0-9a-f-]{36}$/) }]);
    expect(s.cierres[0].cuerpo).toMatchObject({ pendientesComoNoEstaba: true, firmante: { nombre: 'Ana Prueba' } });
    expect(s.cierres[0].cuerpo.firmante?.firma).toMatch(/^data:image\//);
    await expect.poll(() => enCelular(page, 'campo-pending')).toBe(0);
  });

  test('agregar (§6): el vehículo dice que lo busca, si falló, si no está, cómo es cuando lo encuentra y que sin señal no se puede', async ({ page, context }) => {
    await entrar(page);
    let soltar: () => void = () => {};
    const retenida = new Promise<void>((r) => { soltar = r; });
    const consultas: string[] = [];
    await page.route(/\/api\/flito\/logistica\/consultar-vehiculo$/, async (route) => {
      const { placa } = route.request().postDataJSON() as { placa: string };
      consultas.push(placa);
      if (placa === 'ZZX991') {
        await retenida;
        return json(route, {
          encontrado: true,
          candidatos: [{ tramiteId: 't-demo-991', idFlit: 'FLIT-E2E-991', companiaNombre: CIA_DIRECTO.nombre, organismoCodigo: BOGOTA.codigo,
            organismoNombre: BOGOTA.nombre, vin: 'VINPRUEBA00000991', vehiculo: { marca: 'MARCA DEMO', linea: 'LINEA DEMO', modelo: 2024 } }],
        });
      }
      if (placa === 'ZZX992') return json(route, { error: RAW }, 500);
      return route.fallback(); // el servidor simulado: `{ encontrado: false }`
    });
    await abrir(page, BOGOTA.nombre);
    await page.getByRole('button', { name: 'Agregar uno que no está en la lista' }).click();
    const placa = page.getByLabel('Placa', { exact: true });
    const vehiculo = page.locator('#extra-vehiculo');

    await placa.fill('ZZX991');
    await expect(vehiculo).toHaveText('Buscando el vehículo…');
    soltar();
    const ficha = vehiculo.getByRole('region', { name: 'Confirme que es el vehículo' });
    await expect(ficha).toContainText('VINPRUEBA00000991');
    await expect(ficha).toContainText(BOGOTA.nombre);
    await expect(ficha).toContainText('MARCA DEMO LINEA DEMO 2024');

    await placa.fill('ZZX992');
    await expect(vehiculo).toHaveText('No pudimos buscar el vehículo. Puede agregarla igual.');
    await expect(page.getByText(RAW)).toHaveCount(0);

    await placa.fill('ZZX993');
    await expect(vehiculo).toHaveText(`${MENSAJE_LT_NO_ENCONTRADA}. Puede agregarla igual.`);

    await context.setOffline(true);
    await expect(vehiculo).toHaveText('Sin señal: no podemos mostrar el vehículo. Revise bien la placa.');
    await expect(page.getByRole('button', { name: 'Agregar a la parada' })).toBeEnabled(); // se puede agregar igual
    expect(consultas).toEqual(['ZZX991', 'ZZX992', 'ZZX993']); // la placa va en el body, nunca en la URL
    expect(page.url()).not.toMatch(/ZZX/);
  });

  test('la parada abierta por la URL espera la ruta con su esqueleto y, si ya no está en la ruta, vuelve a Mi ruta (§6)', async ({ page }) => {
    await loginAs(page, MENSAJERO_USER, { funciones: FUNCIONES });
    await servidorRuta(page, rutaBase());
    let soltar: () => void = () => {};
    const retenida = new Promise<void>((r) => { soltar = r; });
    await page.route(/\/api\/flito\/logistica\/mi-ruta$/, async (route) => { await retenida; return route.fallback(); });
    await page.goto('/flito/ruta/parada/ot-bog');
    const esqueleto = page.getByRole('status', { name: 'Cargando su ruta…' });
    await expect(esqueleto).toBeVisible();
    soltar();
    await expect(page.getByRole('heading', { level: 2, name: BOGOTA.nombre })).toBeVisible();
    await expect(esqueleto).toHaveCount(0);

    // La parada ya no está en su ruta (se cerró o se la pasaron a otro mensajero): lleva a Mi ruta.
    await page.goto('/flito/ruta/parada/ot-ya-no-esta');
    await expect(page).toHaveURL(/\/flito\/ruta$/);
    await expect(page.getByRole('heading', { name: 'Para recoger · 3' })).toBeVisible();
  });

  test('N2a: la marca que espera el turno de su parada no sale con la sesión de otro usuario: queda en la cola de su dueño', async ({ page }) => {
    const s = await entrar(page);
    await page.evaluate((t) => localStorage.setItem('token', t), jwtDe(MENSAJERO_USER.id));
    const enviadas: Array<[string, string | undefined]> = [];
    let soltar: () => void = () => {};
    const retenida = new Promise<void>((r) => { soltar = r; });
    await page.route(/\/recogida\/items\/[^/]+\/marcar$/, async (route) => {
      enviadas.push([idDe(route), route.request().headers().authorization]);
      if (idDe(route) === 'i-402') await retenida;
      return route.fallback();
    });
    await abrir(page, BOGOTA.nombre);
    await marcar(page, 'ZZD 402', 'La recogí'); // queda en vuelo
    await expect.poll(() => enviadas.length).toBe(1);
    await marcar(page, 'ZZD 407', 'La recogí'); // espera su turno detrás de la anterior
    await expect(grupo(page, 'ZZD 407').getByRole('button', { name: 'La recogí' })).toHaveAttribute('aria-pressed', 'true');

    // Mientras tanto entra otro usuario en el celular; luego responde la primera.
    await page.evaluate((t) => localStorage.setItem('token', t), jwtDe(77));
    soltar();
    await expect.poll(() => s.marcas.length).toBe(1);
    await expect.poll(() => enCelular(page, 'campo-pending')).toBe(1);
    const [enCola] = await leerAlmacen<{ path: string; userId?: number }>(page, 'campo-pending');
    expect(enCola).toMatchObject({ path: '/flito/logistica/recogida/items/i-407/marcar', userId: MENSAJERO_USER.id });
    expect(enviadas).toEqual([['i-402', `Bearer ${jwtDe(MENSAJERO_USER.id)}`]]);
  });

  test('N1: lo leído del escaneo de un extra rechazado solo queda con OT_REASIGNADA, y se borra al pasar el día', async ({ page }) => {
    await entrar(page);
    const ahora = Date.now();
    const ayer = ahora - 36 * 3600 * 1000;
    // Extras escaneados que quedaron en cola sin señal (sin dueño: la sesión de prueba no trae id). Datos de prueba.
    const extraEscaneado = (key: string, otId: string, createdAt: number) => ({
      key, path: `/flito/logistica/recogida/ots/${otId}/extras`, label: 'Extra', createdAt,
      body: { escaneo: { rawValue: 'PDF417 DE PRUEBA · TITULAR FICTICIO', numeroLt: '10012345' } },
      contexto: { accion: 'extra', otId, organismoNombre: 'Organismo de prueba', recogidaNumero: 9, placa: 'ZZX999' },
    });
    await page.route(/\/recogida\/ots\/ot-bog\/extras$/, (route) => json(route, { error: RAW, codigo: 'OT_CERRADA', otId: 'ot-bog' }, 409));
    await page.route(/\/recogida\/ots\/ot-reasignada\/extras$/, (route) =>
      json(route, { error: RAW, codigo: 'OT_REASIGNADA', otId: 'ot-reasignada' }, 409));
    await sembrar(page, 'campo-pending', extraEscaneado('k-extra-cerrada', 'ot-bog', ahora));
    await sembrar(page, 'campo-pending', extraEscaneado('k-extra-reasignada', 'ot-reasignada', ahora + 1));
    await sembrar(page, 'campo-conflictos', {
      ...extraEscaneado('k-extra-ayer', 'ot-x', ayer), userId: 999_999, detectadoEn: ayer, status: 409, codigo: 'OT_REASIGNADA',
    });
    await page.reload();
    await expect(page.getByRole('heading', { name: /^Para recoger · \d+$/ })).toBeVisible();

    // Mi ruta manda la cola al abrir con señal: los dos extras chocan y pasan a conflictos.
    await expect.poll(() => enCelular(page, 'campo-pending')).toBe(0);
    const leidoPorConflicto = async () => Object.fromEntries(
      (await leerAlmacen<{ key: string; body: { escaneo?: Record<string, unknown> } }>(page, 'campo-conflictos'))
        .map((c) => [c.key, Object.keys(c.body.escaneo ?? {}).sort()]),
    );
    await expect.poll(leidoPorConflicto).toEqual({
      'k-extra-cerrada': ['numeroLt'], // otro código: se quita en el mismo `put`
      'k-extra-reasignada': ['numeroLt', 'rawValue'], // OT_REASIGNADA: se conserva para «Reintentar»
      'k-extra-ayer': ['numeroLt'], // de otro día: se quita aunque sea de otro usuario
    });
  });

  test('N3: si el cierre de sesión no terminó de borrar el celular, se termina al abrir la app sin sesión', async ({ page, context }) => {
    await entrar(page);
    await expect.poll(() => enCelular(page, 'ruta-cache')).toBe(1);
    await sembrar(page, 'campo-pending', {
      key: 'k-marca', path: '/flito/logistica/recogida/items/i-402/marcar', label: 'Marca', createdAt: Date.now(), userId: MENSAJERO_USER.id,
      body: { resultado: 'recogido' },
      contexto: { accion: 'marcar', otId: 'ot-bog', itemId: 'i-402', organismoNombre: BOGOTA.nombre, recogidaNumero: 3, placa: 'ZZD402', resultado: 'recogido' },
    });
    await sembrar(page, 'campo-conflictos', cierreReasignado('k-reasignada-hoy', Date.now(), MENSAJERO_USER.id));
    // Lo que deja un cierre de sesión cuyo borrado falló (el import o la BD): sin token, con la marca (la hora del cierre, N7)
    // y con todo guardado.
    await page.evaluate(() => { localStorage.removeItem('token'); localStorage.setItem('purgaCampoPendiente', String(Date.now())); });
    await page.goto('about:blank');

    // La app se abre de nuevo, sin sesión: una pestaña nueva no trae el token que siembra `loginAs`.
    const app = await context.newPage();
    await app.route('**/api/**', (route) => json(route, []));
    await app.goto('/login');
    for (const almacen of ['campo-pending', 'campo-conflictos', 'ruta-cache'] as const) {
      await expect.poll(() => enCelular(app, almacen)).toBe(0);
    }
    await expect.poll(() => app.evaluate(() => localStorage.getItem('purgaCampoPendiente'))).toBeNull();
    await app.close();
  });

  // ── Ronda 4 (N7, R3): la purga que un cierre de sesión dejó a medias, también al iniciar sesión ──────────────────

  test('R3: con el borrado del cierre a medias, quien entra por /login lo termina antes de escribir nada, y su cola sobrevive al 401 y a recargar', async ({ page, context }) => {
    await instalarBorradoRompible(page);
    await entrar(page);
    await page.evaluate((t) => localStorage.setItem('token', t), jwtDe(MENSAJERO_USER.id));
    await expect.poll(() => enCelular(page, 'ruta-cache')).toBe(1);
    await sembrar(page, 'campo-pending', marcaEnCola('k-de-a', Date.now(), MENSAJERO_USER.id));
    await sembrar(page, 'campo-conflictos', cierreReasignado('k-reasignada-de-a', Date.now(), MENSAJERO_USER.id));

    // 1. El cierre de sesión de A no termina de borrar: la marca queda y el celular conserva lo de A.
    await romperBorrado(page, true);
    await cerrarSesion(page);
    await expect.poll(() => fallosDeBorrado(page)).toBe(1);
    await romperBorrado(page, false);
    expect(await marcaDePurga(page)).toMatch(/^\d+$/);
    expect(await enCelular(page, 'campo-pending')).toBe(1);

    // 2. B entra sin recargar. El login termina el borrado antes de poner la sesión: con su ruta aún retenida (nada escrito),
    // el celular ya está vacío y sin marca.
    const soltarRuta = await rutaDeOtroRetenida(page);
    await entrarComoOtro(page);
    await expect(sesionDeOtro(page)).toBeVisible();
    for (const almacen of ['campo-pending', 'campo-conflictos', 'ruta-cache'] as const) expect(await enCelular(page, almacen)).toBe(0);
    expect(await marcaDePurga(page)).toBeNull();
    soltarRuta();

    // 3. B trabaja sin señal: su marca queda en la cola.
    await irAMiRuta(page);
    await expect(tituloRuta(page)).toBeVisible();
    await context.setOffline(true);
    await abrir(page, BOGOTA.nombre);
    await marcar(page, 'ZZD 402', 'La recogí');
    await expect.poll(() => enCelular(page, 'campo-pending')).toBe(1);

    // 4 a 6. La sesión de B termina por 401 y la app se abre de nuevo sin sesión: el cambio de B sigue en la cola.
    await terminarSesionPor401(page, context);
    const app = await abrirSinSesion(context);
    expect(await leerAlmacen<{ path: string; userId?: number }>(app, 'campo-pending'))
      .toEqual([expect.objectContaining({ path: '/flito/logistica/recogida/items/i-402/marcar', userId: OTRO.id })]);
    expect(await marcaDePurga(app)).toBeNull();
    await app.close();
  });

  test('N7: si el borrado vuelve a fallar al iniciar sesión, se entra igual y la marca queda; lo de la sesión nueva no lo borra ni esa purga ni la que la termina después', async ({ page, context }) => {
    await instalarBorradoRompible(page);
    await entrar(page);
    await page.evaluate((t) => localStorage.setItem('token', t), jwtDe(MENSAJERO_USER.id));
    await expect.poll(() => enCelular(page, 'ruta-cache')).toBe(1);
    await sembrar(page, 'campo-pending', marcaEnCola('k-de-a', Date.now(), MENSAJERO_USER.id));
    await sembrar(page, 'campo-conflictos', cierreReasignado('k-reasignada-de-a', Date.now(), MENSAJERO_USER.id));

    // El borrado falla al cerrar sesión A y otra vez en el login de B: B entra igual, la marca queda y no se borró nada.
    await romperBorrado(page, true);
    await cerrarSesion(page);
    await expect.poll(() => fallosDeBorrado(page)).toBe(1);
    const marca = await marcaDePurga(page);
    const soltarRuta = await rutaDeOtroRetenida(page);
    await entrarComoOtro(page);
    await expect(sesionDeOtro(page)).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('token'))).toBe(jwtDe(OTRO.id));
    expect(await fallosDeBorrado(page)).toBe(2); // la purga del login lo intentó y falló
    expect(await marcaDePurga(page)).toBe(marca);
    for (const almacen of ['campo-pending', 'campo-conflictos', 'ruta-cache'] as const) expect(await enCelular(page, almacen)).toBe(1);
    await romperBorrado(page, false);
    soltarRuta();

    // B trabaja sin señal: su cambio queda en la cola, junto al de A.
    await irAMiRuta(page);
    await expect(tituloRuta(page)).toBeVisible();
    await context.setOffline(true);
    await abrir(page, BOGOTA.nombre);
    await marcar(page, 'ZZD 407', 'La recogí');
    await expect.poll(() => enCelular(page, 'campo-pending')).toBe(2);

    // Su sesión termina por 401 y la app se abre sin sesión: la purga pendiente termina por fin, pero solo con lo que había
    // al cerrar sesión A. El cambio de B queda.
    await terminarSesionPor401(page, context);
    const app = await abrirSinSesion(context);
    await expect.poll(() => marcaDePurga(app)).toBeNull();
    expect(await leerAlmacen<{ path: string; userId?: number }>(app, 'campo-pending'))
      .toEqual([expect.objectContaining({ path: '/flito/logistica/recogida/items/i-407/marcar', userId: OTRO.id })]);
    expect(await enCelular(app, 'campo-conflictos')).toBe(0);
    await app.close();
  });

  test('C-4 (rama negativa): con la sesión abierta, recargar no termina la purga pendiente: la cola del usuario y la marca siguen', async ({ page }) => {
    await entrar(page);
    // En cada carga la sesión es la del dueño del cambio. Si el cambio se envía al recargar, el servidor caído lo deja en la
    // cola: lo único que podría sacarlo de ahí es un borrado.
    await page.addInitScript((t) => localStorage.setItem('token', t), jwtDe(MENSAJERO_USER.id));
    await page.route(/\/recogida\/items\/[^/]+\/marcar$/, (route) => json(route, { error: RAW }, 503));
    await sembrar(page, 'campo-pending', marcaEnCola('k-propia', Date.now() - 60_000, MENSAJERO_USER.id));
    const marca = String(Date.now());
    await page.evaluate((m) => localStorage.setItem('purgaCampoPendiente', m), marca);
    await page.reload();
    await expect(aviso(page)).toContainText('1 cambio por enviar.');
    expect(await leerAlmacen<{ key: string }>(page, 'campo-pending')).toEqual([expect.objectContaining({ key: 'k-propia' })]);
    expect(await marcaDePurga(page)).toBe(marca);
  });

  for (const status of [401, 502] as const) {
    test(`N7: arrancar con un token que ya no sirve (/auth/me ${status}) termina la purga pendiente, solo con lo de hasta el cierre, y quita la marca`, async ({ page, context }) => {
      await entrar(page);
      await expect.poll(() => enCelular(page, 'ruta-cache')).toBe(1);
      const cierre = Date.now();
      await sembrar(page, 'campo-pending', marcaEnCola('k-de-a', cierre - 60_000, MENSAJERO_USER.id));
      await sembrar(page, 'campo-conflictos', cierreReasignado('k-reasignada-de-a', cierre - 60_000, MENSAJERO_USER.id));
      // Lo de una sesión que entró después de ese cierre (su cola la conservó un 401) no es de la purga: se queda.
      await sembrar(page, 'campo-pending', marcaEnCola('k-de-otro', cierre + 60_000, OTRO.id, 'i-407', 'ZZD407'));
      await page.evaluate((m) => {
        localStorage.setItem('purgaCampoPendiente', m);
        localStorage.setItem('token', 'token-que-ya-no-sirve.e2e');
      }, String(cierre));
      await page.goto('about:blank');

      const app = await context.newPage();
      await app.route('**/api/**', (route) => json(route, []));
      await app.route('**/api/auth/me', (route) => json(route, { error: RAW }, status));
      await app.goto('/');
      await expect(app).toHaveURL(/\/login/);
      await expect.poll(() => marcaDePurga(app)).toBeNull();
      expect(await leerAlmacen<{ key: string }>(app, 'campo-pending')).toEqual([expect.objectContaining({ key: 'k-de-otro' })]);
      expect(await enCelular(app, 'campo-conflictos')).toBe(0);
      expect(await enCelular(app, 'ruta-cache')).toBe(0);
      expect(await app.evaluate(() => localStorage.getItem('token'))).toBeNull();
      await app.close();
    });
  }

  test('N7: si la purga no responde al iniciar sesión, se entra al cumplirse el tope y la que llega tarde ya no borra: la marca queda', async ({ page, context }) => {
    await entrar(page);
    await expect.poll(() => enCelular(page, 'ruta-cache')).toBe(1);
    const cierre = Date.now();
    await sembrar(page, 'campo-pending', marcaEnCola('k-de-a', cierre - 60_000, MENSAJERO_USER.id));
    await sembrar(page, 'campo-conflictos', cierreReasignado('k-reasignada-de-a', cierre - 60_000, MENSAJERO_USER.id));
    await page.evaluate((m) => { localStorage.removeItem('token'); localStorage.setItem('purgaCampoPendiente', m); }, String(cierre));
    await page.goto('about:blank');

    // Una pestaña nueva, sin sesión, donde el módulo de la cola no llega (red lenta): la purga del arranque se queda esperando.
    const app = await context.newPage();
    let soltarModulo: () => void = () => {};
    const retenido = new Promise<void>((r) => { soltarModulo = r; });
    await app.route(/\/src\/lib\/offlineQueue\.ts/, async (route) => { await retenido; await route.continue(); });
    await app.route('**/api/**', (route) => json(route, []));
    await app.route(/\/api\/permisos\/mios$/, (route) => json(route, sobreDeMios(OTRO, FUNCIONES)));
    await servidorRuta(app, rutaDeOtro());
    await app.goto('/login');
    const inicio = Date.now();
    await entrarComoOtro(app);
    await expect(sesionDeOtro(app)).toBeVisible({ timeout: 10_000 });
    expect(Date.now() - inicio).toBeGreaterThanOrEqual(3_000); // esperó el tope de la purga y entró
    expect(await app.evaluate(() => localStorage.getItem('token'))).toBe(jwtDe(OTRO.id));

    // Llega el módulo: la purga del arranque y la del login encuentran la sesión y no borran nada; la marca queda. Cuando la
    // ruta de B ya está guardada, las dos pasaron por la BD (abrieron antes que esa escritura).
    soltarModulo();
    await irAMiRuta(app);
    await expect.poll(async () => (await leerAlmacen<{ userId: number }>(app, 'ruta-cache')).map((r) => r.userId)).toEqual([OTRO.id]);
    expect(await enCelular(app, 'campo-pending')).toBe(1);
    expect(await enCelular(app, 'campo-conflictos')).toBe(1);
    expect(await marcaDePurga(app)).toBe(String(cierre));
    await app.close();
  });
});
