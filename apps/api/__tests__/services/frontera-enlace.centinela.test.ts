// HU #12875 (AC3, diseño §6) — Centinela de la frontera por enlace sobre la app REAL (`createApp()`).
//
//   1. Recorre cada prefijo MONTADO en `app.ts` (internals de Express 4 SOLO aquí, nunca en runtime) y
//      lo sondea con un usuario de enlace compañía que tiene el catálogo ENTERO: nunca un 2xx. Un router
//      nuevo que alguien monte mañana sin `conAlcance` cae en este recorrido y tiene que salir cerrado.
//   2. Snapshot EXACTO de los montajes declarados (`conAlcance`) y de las rutas de cada router abierto
//      (incluidos los sub-routers anidados): una ruta nueva en un módulo abierto pone esto rojo y obliga
//      a decidir (¿acota por enlace, o va con `soloSinEnlace()`?). HU #13426: la decisión de cada ruta
//      de los módulos que abre está escrita en `RUTAS_13426` y se COMPRUEBA contra el código (la marca
//      de `soloSinEnlace()` en la pila de la ruta), no solo se lista.
//   3. `conAlcance` restaura la marca: dos montajes sobre el mismo prefijo no se la heredan (§6.3).
//   4. TC-06d: el tipo interno/externo retirado no tiene lectores en el código.
//
// Mutantes que mata: quitar la comprobación del módulo en la guarda (1 y 3 en rojo), no restaurar la
// marca en `conAlcance` (3), envolver un montaje más con `conAlcance` sin decidirlo (2).
import { describe, it, expect, vi, beforeAll } from 'vitest';
import express, { Router, type Request, type Response } from 'express';
import request from 'supertest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chain } from '../helpers/db.js';
import { registrarUsuarioDePrueba, testToken } from '../helpers/auth.js';

vi.mock('../../src/db/client.js', () => {
  const vacio = () => chain([]);
  return {
    db: {
      select: vi.fn(vacio), selectDistinct: vi.fn(vacio), insert: vi.fn(vacio), update: vi.fn(vacio),
      delete: vi.fn(vacio), execute: vi.fn().mockResolvedValue([]), transaction: vi.fn(),
    },
    getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }),
  };
});
vi.mock('../../src/shared/middleware/rateLimiter.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/shared/middleware/rateLimiter.js')>();
  const pasa = (_req: unknown, _res: unknown, next: () => void) => next();
  return { ...actual, apiLimiter: pasa, authLimiter: pasa, qrPublicLimiter: pasa };
});
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn().mockResolvedValue(undefined), redisHealthy: vi.fn().mockResolvedValue(false),
}));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn().mockResolvedValue(undefined) }));

const { conAlcance, alcanceDe, alcanceDeUsuario } = await import('../../src/shared/middleware/frontera-enlace.js');
const { TIPOS_ENLACE } = await import('@operaciones/shared-types');
const { authMiddleware } = await import('../../src/shared/middleware/auth.js');
const { catalogoCompleto } = await import('../../src/modules/permisos/catalogo.js');

const aqui = path.dirname(fileURLToPath(import.meta.url));

/**
 * Montajes que NO autentican a nadie (su token o su ausencia de sesión es la autenticación). Nombrados:
 * cualquier otro prefijo entra al recorrido. Ni el antes ni el después de la HU los cierra.
 */
const PUBLICOS = [
  '/api/rum', '/api/files', '/api/webhooks/firma', '/api/validacion-identidad/completar', '/api/tramite-portal',
  '/api/public/tramite-verificar', '/api/public/drive', '/api/rndc/public/manifiestos', '/api/auth/login',
  // Épica #14682 (ADR-0058): torre del cliente sin login; la autenticación es el token del enlace (en el body).
  '/api/public/torre-cliente',
  // Épica #15202 (ADR-0069): API de tickets de los productos; autentica con credencial de sistema. Una sesión recibe 401 (abajo).
  '/api/integracion/tickets/v1',
  // Épica #15202: el asignado sin acceso a la consola; la autenticación es el token del enlace (en el cuerpo o en `x-ticket-token`).
  '/api/public/tickets',
];

type Capa = {
  name: string; regexp: RegExp; route?: unknown; handle: ((...a: unknown[]) => unknown) & {
    fronteraModulo?: string; fronteraRouter?: { stack: Capa[] }; stack?: Capa[];
    /** Bug del 2026-12-14: el montaje de vistas de columnas declara la frontera POR TABLA (`vistasColumnasConFrontera`). */
    fronteraPorTabla?: Record<string, string>;
  };
  route_?: never;
};

/** El prefijo de un `app.use('<prefijo>', …)` a partir de la expresión que Express 4 compila. */
function prefijoDe(re: RegExp): string | null {
  const fuente = re.source;
  if (fuente === '^\\/?(?=\\/|$)') return null; // `app.use(fn)` global
  const m = /^\^(.*)\\\/\?\(\?=\\\/\|\$\)$/.exec(fuente);
  if (!m) return null;
  return m[1]!.replace(/\\\//g, '/').replace(/\\-/g, '-').replace(/\\\./g, '.');
}

let app: express.Express;
let capas: Capa[];
let auth: string;

// Importar la app entera en frío (todos los routers) ya supera los 10 s por defecto del hook.
beforeAll(async () => {
  const { createApp } = await import('../../src/app.js');
  app = createApp();
  capas = (app as unknown as { _router: { stack: Capa[] } })._router.stack;
  // Enlace compañía con el catálogo ENTERO: marcarle todas las funciones no lo saca de su frontera.
  auth = `Bearer ${await testToken({ sub: 77001, role: 'cliente' })}`;
  await registrarUsuarioDePrueba(77001, {
    rol: 'aseguradora_x', tipoEnlace: 'compania', funcionesDelRol: catalogoCompleto().map((f) => f.codigo), excepciones: [],
  });
}, 60_000);

const montajes = () => capas
  .filter((c) => !c.route)
  .map((c) => ({ prefijo: prefijoDe(c.regexp), capa: c }))
  .filter((m): m is { prefijo: string; capa: Capa } => !!m.prefijo && m.prefijo.startsWith('/api'));

describe('AC3 — recorrido de la app real: ningún prefijo montado le da un 2xx a un usuario de compañía fuera de lo declarado', () => {
  it('hay un número razonable de montajes (el parser de la expresión de Express no se quedó en cero)', () => {
    expect(montajes().length).toBeGreaterThan(80);
  });

  it('cada prefijo NO público y NO declarado → 403 de la frontera o 404; nunca 2xx', async () => {
    const declarados = new Set(montajes().filter((m) => m.capa.handle.fronteraModulo).map((m) => m.prefijo));
    const sondeados = [...new Set(montajes().map((m) => m.prefijo))]
      .filter((p) => !PUBLICOS.includes(p) && !declarados.has(p));
    const malos: string[] = [];
    let cerradosPorFrontera = 0;
    for (const prefijo of sondeados) {
      for (const metodo of ['get', 'post'] as const) {
        const r = await request(app)[metodo](`${prefijo}/__sonda-frontera`).set('Authorization', auth).send({});
        if (r.status === 403 && r.body?.error === 'Sin permisos') cerradosPorFrontera += 1;
        if (r.status >= 200 && r.status < 300) malos.push(`${metodo.toUpperCase()} ${prefijo} → ${r.status}`);
        if (![403, 404].includes(r.status)) malos.push(`${metodo.toUpperCase()} ${prefijo} → ${r.status}`);
      }
    }
    expect(malos).toEqual([]);
    // Y la mayoría lo cierra la FRONTERA, no un 404 casual: si la guarda dejara pasar, aquí habría 403
    // de `exigirFuncion` (cuerpo con `funcion`) o 2xx, no este cuerpo.
    expect(cerradosPorFrontera).toBeGreaterThan(sondeados.length);
  });

  it('la API de tickets de los productos no acepta la sesión de un usuario', async () => {
    const r = await request(app).get('/api/integracion/tickets/v1/tickets/1').set('Authorization', auth);
    expect([r.status, r.body.codigo]).toEqual([401, 'credencial_invalida']);
  });

  it('el prefijo raíz de los legacy sensibles, uno a uno: vehículos, RUNT, usuarios, catálogos → 403 de la frontera', async () => {
    for (const [metodo, ruta] of [
      ['get', '/api/vehicles'], ['post', '/api/runt/consulta-persona'], ['get', '/api/users'],
      ['get', '/api/flito/parametrizacion/companias'], ['get', '/api/permisos/roles'], ['get', '/api/flito/liquidacion'],
      // HU #13426: Tránsito se abre SOLO a `organismos_transito`; para una compañía sigue cerrado.
      ['get', '/api/transito/pendientes'], ['get', '/api/transito/organismos'],
    ] as const) {
      const r = await request(app)[metodo](ruta).set('Authorization', auth).send({});
      expect([r.status, r.body], `${metodo} ${ruta}`).toEqual([403, { error: 'Sin permisos' }]);
    }
  });
});

describe('AC3 — snapshot de lo declarado: montajes con `conAlcance` y rutas de los routers abiertos', () => {
  it('los montajes declarados: los cuatro de SOAT (#12875) y los de #13426 (Tránsito: solo `transitoRoutes`)', () => {
    const declarados = montajes().filter((m) => m.capa.handle.fronteraModulo)
      .map((m) => ({ prefijo: m.prefijo, modulo: m.capa.handle.fronteraModulo }));
    expect(declarados).toEqual([
      { prefijo: '/api/flito/soat', modulo: 'soat' },
      { prefijo: '/api/flito/soat', modulo: 'soat' },
      { prefijo: '/api/flito/soat', modulo: 'soat' },
      { prefijo: '/api/flito/soat', modulo: 'soat' }, // Épica #14783 (ADR-0052): reemplazar/eliminar soportes
      { prefijo: '/api/flito/soat', modulo: 'soat' },
      { prefijo: '/api/flito/impuestos', modulo: 'impuestos' }, // Épica #14783 (ADR-0052)
      { prefijo: '/api/flito/impuestos', modulo: 'impuestos' },
      { prefijo: '/api/flito/derechos', modulo: 'derechos' },
      { prefijo: '/api/flito/tramites', modulo: 'tramites' }, // Épica #14783 (ADR-0052)
      { prefijo: '/api/flito/tramites', modulo: 'tramites' },
      { prefijo: '/api/flito/tablero', modulo: 'tablero' },
      { prefijo: '/api/flito/logistica/motivos-llegada', modulo: 'logistica' }, // HU #14351
      { prefijo: '/api/flito/logistica/documentos-recogida', modulo: 'logistica' }, // Épica #15055, B1a (ADR-0063)
      { prefijo: '/api/flito/logistica/recogida', modulo: 'logistica' }, // Épica #15021 (ADR-0062)
      { prefijo: '/api/flito/logistica/direcciones', modulo: 'logistica' }, // Épica #15021 (B4)
      { prefijo: '/api/flito/logistica/historial', modulo: 'logistica' }, // Épica #15021, bloque 5
      { prefijo: '/api/flito/logistica/flit', modulo: 'logistica' }, // Épica #15021 (N2)
      { prefijo: '/api/flito/logistica', modulo: 'logistica' },
      { prefijo: '/api/flito/logistica', modulo: 'logistica' },
      { prefijo: '/api/flito/bolsas', modulo: 'bolsas' },
      { prefijo: '/api/flito/bolsas-documentos', modulo: 'bolsas' }, // HU #13889 (ADR-0028)
      { prefijo: '/api/flito/comprobantes', modulo: 'comprobantes' },
      { prefijo: '/api/transito', modulo: 'transito' },
    ]);
  });

  it('las rutas de los routers abiertos (método + path, sub-routers incluidos): una ruta nueva obliga a decidir', () => {
    expect(rutasAbiertas().map((r) => r.ruta)).toEqual([...RUTAS_SOAT_ABIERTAS, ...RUTAS_13426.map(([r]) => r)]);
  });

  // Bug del 2026-12-14: `/api/flito/vistas-columnas` NO declara un módulo (no entra en la lista de arriba ni en
  // `rutasAbiertas`): declara uno POR TABLA, el del módulo que la pinta. Las de lotes no declaran ninguno (cerradas a todo
  // enlace, como `/api/flito/lotes`, ADR-0057), y el recorrido de arriba sigue sondeando el prefijo con una tabla
  // desconocida (403). La configuración global (predeterminada general) va con `soloSinEnlace()`.
  it('vistas de columnas: frontera por tabla exacta y la decisión de cada ruta de su router', () => {
    const vistas = montajes().filter((m) => m.prefijo === '/api/flito/vistas-columnas');
    expect(vistas).toHaveLength(1);
    const handle = vistas[0]!.capa.handle;
    expect(handle.fronteraModulo).toBeUndefined();
    expect(handle.fronteraPorTabla).toEqual({ 'flito-tramites': 'tramites', 'flito-soat': 'soat', 'flito-impuestos': 'impuestos' });
    expect(rutasDePila(handle.fronteraRouter!.stack as unknown as CapaPila[]).map((r) => `${r.verbo} ${r.path} ${r.decision}`))
      .toEqual([
        'GET /:tablaId filtra',
        'POST /:tablaId/vistas filtra',
        'PUT /:tablaId/vistas/:vistaId filtra',
        'DELETE /:tablaId/vistas/:vistaId filtra',
        'PUT /:tablaId/predeterminada/personal filtra',
        'PUT /:tablaId/predeterminada/general soloSinEnlace',
      ]);
  });

  it('HU #13426 y #14351 — la decisión escrita de cada ruta es la del código: la guarda de la pila ⇔ su fila', () => {
    const enCodigo = rutasAbiertas().filter((r) => !r.ruta.includes('/api/flito/soat'))
      .map((r) => [r.ruta, r.decision]);
    expect(enCodigo).toEqual(RUTAS_13426);
    // SOAT acota todas por `contextoSoat` (#12875): ninguna lleva la guarda, salvo las cinco de reemplazar/eliminar
    // soportes (Épica #14783, ADR-0052 P-10), que se cierran a TODO enlace con `soloSinEnlace()` por ruta.
    expect(rutasAbiertas().filter((r) => r.ruta.includes('/api/flito/soat') && r.cerrada).map((r) => r.ruta))
      .toEqual(RUTAS_SOPORTES_CAMBIO('soat'));
  });
});

describe('§6.3 — `conAlcance` restaura la marca: dos montajes sobre el mismo prefijo no se la heredan', () => {
  const ok = vi.fn((_req: Request, res: Response) => { res.json({ ok: true }); });
  function laboratorio() {
    const a = express();
    const declarado = Router();
    declarado.use(authMiddleware);
    declarado.get('/solo-aqui', ok); // no casa con `/hermano`: deja pasar la petición
    const sinDeclarar = Router();
    sinDeclarar.use(authMiddleware);
    sinDeclarar.get('/hermano', ok);
    a.use('/api/x', conAlcance('soat', declarado));
    a.use('/api/x', sinDeclarar);
    return a;
  }

  it('el segundo montaje (sin declarar) cierra al usuario de compañía aunque el primero sí estuviera declarado', async () => {
    const r = await request(laboratorio()).get('/api/x/hermano').set('Authorization', auth);
    expect([r.status, r.body]).toEqual([403, { error: 'Sin permisos' }]);
    expect(ok).not.toHaveBeenCalled();
  });

  it('control: el primer montaje sí le deja pasar, y un usuario sin enlace pasa los dos', async () => {
    expect((await request(laboratorio()).get('/api/x/solo-aqui').set('Authorization', auth)).status).toBe(200);
    const admin = `Bearer ${await testToken({ sub: 77002, role: 'admin' })}`;
    expect((await request(laboratorio()).get('/api/x/hermano').set('Authorization', admin)).status).toBe(200);
  });

  it('un módulo que no es de la frontera no se puede declarar (error al arrancar, no en runtime)', () => {
    expect(() => conAlcance('inventado' as never, Router())).toThrow(/módulo de frontera desconocido/);
  });
});

describe('Épica #14682 (ADR-0058 C1) — `publico_companias` solo lo construye la torre del cliente', () => {
  const archivosTs = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? archivosTs(p) : p.endsWith('.ts') ? [p] : [];
  });

  it('`alcanceDe(req)` y `alcanceDeUsuario` nunca devuelven `publico_companias` (ningún enlace de usuario, ni sin sesión)', async () => {
    for (const enlace of [...TIPOS_ENLACE, null]) {
      const a = await alcanceDeUsuario(77001, enlace);
      expect(a.enlace, String(enlace)).not.toBe('publico_companias');
    }
    expect((await alcanceDe({ headers: {} } as never)).enlace).toBeNull();
    const conSesion = await alcanceDe({ headers: {}, user: { sub: 77001, role: 'cliente' } } as never);
    expect(conSesion.enlace).not.toBe('publico_companias');
  });

  it('en `apps/api/src`, la variante solo se escribe en su tipo, en la condición y en `flito-torre-cliente`', () => {
    const raiz = path.resolve(aqui, '../../src');
    const PERMITIDOS = new Set(['shared/middleware/frontera-enlace.ts', 'shared/alcance-filas.ts']);
    const conVariante = archivosTs(raiz)
      .map((p) => path.relative(raiz, p).split(path.sep).join('/'))
      .filter((rel) => readFileSync(path.join(raiz, rel), 'utf8').includes("'publico_companias'"))
      .filter((rel) => !PERMITIDOS.has(rel) && !rel.startsWith('modules/flito-torre-cliente/'));
    expect(conVariante).toEqual([]);
  });
});

describe('TC-06d — el tipo interno/externo retirado no tiene lectores ni escritores en el código', () => {
  /** Excepciones NOMBRADAS: la columna (expand/contract) y el reporte de transición (AC9), cuyo «antes» ES ese tipo. */
  const PERMITIDOS = new Set([
    'db/schema/permisos.ts', 'modules/permisos/frontera-en-seco.ts', 'scripts/permisos-reparto-en-seco.ts',
  ]);
  const archivos = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? archivos(p) : p.endsWith('.ts') ? [p] : [];
  });

  it('`apps/api/src` (sin migraciones): solo el esquema y el reporte en seco nombran el tipo retirado', () => {
    const raiz = path.resolve(aqui, '../../src');
    const conTipo = archivos(raiz)
      .map((p) => path.relative(raiz, p).split(path.sep).join('/'))
      .filter((rel) => !rel.startsWith('db/migrations/'))
      .filter((rel) => /tipoPrincipal|tipo_principal|TipoPrincipal/.test(readFileSync(path.join(raiz, rel), 'utf8')));
    expect(conTipo.filter((rel) => !PERMITIDOS.has(rel))).toEqual([]);
  });

  it('la frontera del canal externo se fue entera: ni el archivo ni su guarda existen en el código', () => {
    const raiz = path.resolve(aqui, '../../src');
    const conCanal = archivos(raiz)
      .filter((p) => /guardiaCanalCliente|RUTAS_PERMITIDAS_CLIENTE|FUNCIONES_DEL_CANAL_EXTERNO|middleware\/canal-cliente/.test(readFileSync(p, 'utf8')));
    expect(conCanal).toEqual([]);
  });

  it('`packages/shared-types/src`: solo la lista de campos auditables (histórico, paridad con el CHECK de la 0185)', () => {
    const raiz = path.resolve(aqui, '../../../../packages/shared-types/src');
    const conTipo = archivos(raiz)
      .filter((p) => /tipoPrincipal|tipo_principal|TipoPrincipal/.test(readFileSync(p, 'utf8')))
      .map((p) => path.basename(p));
    expect(conTipo).toEqual(['permisos-auditoria.ts']);
  });
});

/**
 * Épica #14783 (ADR-0052 P-10) — las cinco rutas del router `flitoSoportesCambioRouter`, montado ANTES del router de
 * cada módulo (SOAT, impuestos, trámites). Todas llevan `soloSinEnlace()` por ruta: ningún enlace reemplaza, elimina ni
 * lee la evidencia de un soporte.
 */
function RUTAS_SOPORTES_CAMBIO(modulo: 'soat' | 'impuestos' | 'tramites'): string[] {
  const base = `/api/flito/${modulo}/:id/soportes`;
  return [
    `GET ${base}/cambio`,
    `GET ${base}/evidencia`,
    `GET ${base}/evidencia/:evidenciaId/anterior`,
    `POST ${base}/:soporteId/reemplazar`,
    `POST ${base}/:soporteId/eliminar`,
  ];
}

type Decision = 'filtra' | 'soloSinEnlace' | 'soloSinEnlaceOProveedor' | 'cerradaAlProveedor';
type CapaPila = {
  route?: {
    path: string; methods: Record<string, boolean>;
    stack: { handle: { fronteraSoloSinEnlace?: boolean; fronteraSoloSinEnlaceOProveedor?: boolean; fronteraCerradaAlProveedor?: boolean } }[];
  };
  regexp: RegExp;
  handle: { stack?: CapaPila[] };
};
/**
 * Rutas de una pila de Express, entrando en los sub-routers (`router.use(subRouter)`). Épica #14713: un sub-router
 * montado CON prefijo (`router.use('/clases-bajo-cilindraje', sub)`) antepone ese prefijo a sus rutas; sin él, sus
 * `GET /` y `DELETE /:id` se confundirían con los de la raíz del módulo.
 */
function rutasDePila(pila: CapaPila[], base = ''): { verbo: string; path: string; cerrada: boolean; decision: Decision }[] {
  return pila.flatMap((c) => {
    if (c.route) {
      const lleva = (m: 'fronteraSoloSinEnlace' | 'fronteraSoloSinEnlaceOProveedor' | 'fronteraCerradaAlProveedor') => c.route!.stack.some((l) => l.handle[m] === true);
      const cerrada = lleva('fronteraSoloSinEnlace');
      const decision: Decision = cerrada ? 'soloSinEnlace'
        : lleva('fronteraSoloSinEnlaceOProveedor') ? 'soloSinEnlaceOProveedor'
          : lleva('fronteraCerradaAlProveedor') ? 'cerradaAlProveedor' : 'filtra';
      const ruta = c.route.path === '/' && base ? base : `${base}${c.route.path}`;
      return Object.keys(c.route.methods).map((v) => ({ verbo: v.toUpperCase(), path: ruta, cerrada, decision }));
    }
    return c.handle.stack ? rutasDePila(c.handle.stack, `${base}${prefijoDe(c.regexp) ?? ''}`) : [];
  });
}
function rutasAbiertas(): { ruta: string; cerrada: boolean; decision: Decision }[] {
  return montajes().filter((m) => m.capa.handle.fronteraModulo).flatMap((m) =>
    rutasDePila(m.capa.handle.fronteraRouter!.stack as unknown as CapaPila[]).map((r) => ({
      ruta: `${r.verbo} ${m.prefijo}${r.path === '/' ? '' : r.path}`, cerrada: r.cerrada, decision: r.decision,
    })));
}

/**
 * HU #13426 — Rutas de los routers que abre esta HU, en orden de montaje, con su DECISIÓN (diseño §3):
 *   · `filtra`        → acota por el enlace en el servicio (lectura: solo su alcance, detalle ajeno 404;
 *                       escritura sobre lo ajeno 403 sin comprobar existencia).
 *   · `soloSinEnlace` → catálogo, configuración u operación interna de FLIT: 403 a todo enlace.
 *   · `soloSinEnlaceOProveedor` → HU #14351 (ADR-0039 §6.5): cerrada a la compañía; el proveedor entra y filtra por su dueño.
 *   · `cerradaAlProveedor` → HU #14351: la compañía la conserva con su filtro; el proveedor, 403 aunque tenga la función.
 * Revisada una a una al abrir cada módulo; NO se regenera a ciegas. Una ruta nueva exige su fila.
 */
const RUTAS_13426: [string, Decision][] = [
  ...RUTAS_SOPORTES_CAMBIO('impuestos').map((r): [string, Decision] => [r, 'soloSinEnlace']), // Épica #14783 (ADR-0052)
  ['POST /api/flito/impuestos/:id/reanalizar',                                 'filtra'],
  ['PATCH /api/flito/impuestos/:id/direccion',                                 'filtra'],
  ['PATCH /api/flito/impuestos/:id/documento-factura',                        'filtra'], // HU #14664
  ['POST /api/flito/impuestos/:id/documento-factura/reintentar',              'filtra'], // HU #14664
  ['POST /api/flito/impuestos/certificados/zip',                               'filtra'],
  ['GET /api/flito/impuestos/certificacion-directa/catalogo',                   'filtra'],
  ['POST /api/flito/impuestos/certificacion-directa/extraer',                   'filtra'],
  ['GET /api/flito/impuestos/certificacion-directa',                            'filtra'],
  ['POST /api/flito/impuestos/certificacion-directa',                           'filtra'],
  ['GET /api/flito/impuestos/certificacion-directa/:id/factura',                'filtra'],
  ['GET /api/flito/impuestos/certificacion-directa/:id/certificado',            'filtra'],
  ['POST /api/flito/impuestos/certificacion-directa/:id/consultar',             'filtra'],
  ['GET /api/flito/impuestos/certificacion-directa/:id',                        'filtra'],
  ['PATCH /api/flito/impuestos/certificacion-directa/:id',                      'filtra'],
  ['DELETE /api/flito/impuestos/certificacion-directa/:id',                     'filtra'],
  ['POST /api/flito/impuestos/certificacion-directa/eliminar-lote',             'filtra'],
  ['POST /api/flito/impuestos/certificacion-directa/certificados/zip',          'filtra'],
  ['POST /api/flito/impuestos/:id/recibos',                                    'filtra'],
  ['POST /api/flito/impuestos/:id/recibos/reemplazar-pago',                    'filtra'],
  ['POST /api/flito/impuestos/:id/soportes/pdf',                               'filtra'], // Bug #14532: misma frontera que el ZIP
  // Épica #14713 (ADR-0056): lista blanca de clases de bajo cilindraje. Leerla es de quien ve la cola (regla global,
  // sin datos del titular); editarla, de nadie con enlace.
  ['GET /api/flito/impuestos/clases-bajo-cilindraje',                          'filtra'],
  ['POST /api/flito/impuestos/clases-bajo-cilindraje',                         'soloSinEnlace'],
  ['DELETE /api/flito/impuestos/clases-bajo-cilindraje/:id',                   'soloSinEnlace'],
  ['GET /api/flito/impuestos/:id/factura-venta',                               'filtra'],
  ['POST /api/flito/impuestos/soportes/zip',                                   'filtra'],
  ['GET /api/flito/impuestos',                                                 'filtra'],
  ['POST /api/flito/impuestos/buscar',                                         'filtra'], // HU #13838: Dr. Flit gestión, alcance de la cola
  ['POST /api/flito/impuestos/export',                                         'filtra'],
  ['GET /api/flito/impuestos/facetas',                                         'filtra'],
  ['GET /api/flito/impuestos/:id',                                             'filtra'],
  ['GET /api/flito/impuestos/:id/historial',                                   'filtra'],
  ['GET /api/flito/impuestos/:id/soportes',                                    'filtra'],
  ['POST /api/flito/impuestos/:id/certificar',                                 'filtra'],
  ['POST /api/flito/impuestos/certificar',                                     'filtra'],
  ['GET /api/flito/impuestos/:id/certificado',                                 'filtra'],
  ['POST /api/flito/impuestos/enviar',                                         'filtra'],
  ['POST /api/flito/impuestos/:id/asumir-operaciones',                         'soloSinEnlace'],
  ['POST /api/flito/impuestos/:id/devolver-gestor',                            'soloSinEnlace'],
  ['POST /api/flito/impuestos/:id/rechazar',                                   'filtra'],
  ['POST /api/flito/impuestos/:id/reactivar',                                  'filtra'],
  ['POST /api/flito/impuestos/:id/reversar',                                   'filtra'],
  ['POST /api/flito/impuestos/recibos',                                        'filtra'],
  ['POST /api/flito/impuestos/:id/recibo-caja',                                'filtra'],
  ['POST /api/flito/derechos/cargar',                                          'filtra'],
  ['GET /api/flito/derechos',                                                  'filtra'],
  ['POST /api/flito/derechos/buscar',                                          'filtra'], // HU #13838: Dr. Flit gestión, alcance por organismos
  ['GET /api/flito/derechos/facetas',                                          'filtra'],
  ['GET /api/flito/derechos/drive/archivos',                                   'soloSinEnlace'],
  ['GET /api/flito/derechos/drive/registro',                                   'soloSinEnlace'],
  ['POST /api/flito/derechos/drive/procesar',                                  'soloSinEnlace'],
  ['GET /api/flito/derechos/drive/automatico',                                   'soloSinEnlace'],
  ['PUT /api/flito/derechos/drive/automatico',                                   'soloSinEnlace'],
  ['GET /api/flito/derechos/drive/lote/previa',                                  'soloSinEnlace'],
  ['GET /api/flito/derechos/drive/lote',                                         'soloSinEnlace'],
  ['POST /api/flito/derechos/drive/lote',                                        'soloSinEnlace'],
  ['POST /api/flito/derechos/drive/lote/detener',                                 'soloSinEnlace'],
  // Épica #15156: renovar sesión SITTI (misma frontera que Drive · Medellín).
  ['POST /api/flito/derechos/drive/sesion/iniciar',                            'soloSinEnlace'],
  ['GET /api/flito/derechos/drive/sesion/estado',                              'soloSinEnlace'],
  ['POST /api/flito/derechos/drive/sesion/cancelar',                           'soloSinEnlace'],
  ['GET /api/flito/derechos/candidatos/:placa',                                'soloSinEnlace'],
  ['GET /api/flito/derechos/soporte/:id',                                      'filtra'],
  ...RUTAS_SOPORTES_CAMBIO('tramites').map((r): [string, Decision] => [r, 'soloSinEnlace']), // Épica #14783 (ADR-0052)
  ['GET /api/flito/tramites',                                                  'filtra'],
  ['POST /api/flito/tramites/novedades/buscar',                                'filtra'],
  ['POST /api/flito/tramites/exportar',                                        'filtra'], // Bug #15272: export a Excel, mismo alcance que el listado
  ['POST /api/flito/tramites/buscar',                                          'filtra'], // HU #13836: Dr. Flit gestión, alcance del listado
  ['GET /api/flito/tramites/facetas',                                          'filtra'],
  ['GET /api/flito/tramites/:id/historial',                                    'filtra'],
  ['GET /api/flito/tramites/:id/detalle',                                      'filtra'], // Épica #14560 (ADR-0046): alcance por compañía en el WHERE
  ['GET /api/flito/tramites/:id/soportes',                                     'filtra'],
  ['GET /api/flito/tramites/:id/factura-venta',                               'filtra'], // Épica #14713: misma frontera que sus soportes
  ['POST /api/flito/tramites/soportes/zip',                                    'filtra'],
  ['POST /api/flito/tramites/crear-empresa',                                   'soloSinEnlace'],
  ['POST /api/flito/tramites/demo',                                            'soloSinEnlace'],
  ['POST /api/flito/tramites/solicitar-soat',                                  'filtra'],
  ['POST /api/flito/tramites/solicitar-impuestos',                             'filtra'],
  ['POST /api/flito/tramites/solicitar-ambos',                                 'filtra'],
  ['POST /api/flito/tramites/:id/desbloquear-autogestion',                     'filtra'],
  ['POST /api/flito/tramites/:id/revocar-autogestion',                         'filtra'],
  // Bug #15126: carga manual de contingencia (stub de contrato; API-B la implementa con `exigirTramitesPropios`).
  ['POST /api/flito/tramites/:id/soat-manual',                                 'filtra'],
  ['POST /api/flito/tramites/:id/impuesto-manual',                             'filtra'],
  ['GET /api/flito/tablero',                                                   'filtra'],
  // HU #14351: catálogo de motivos, montado con `conAlcance` antes del router general. El GET no lleva PII.
  ['GET /api/flito/logistica/motivos-llegada',                                 'soloSinEnlaceOProveedor'],
  ['POST /api/flito/logistica/motivos-llegada',                                'soloSinEnlace'],
  ['PATCH /api/flito/logistica/motivos-llegada/:id/estado',                    'soloSinEnlace'],
  ['PATCH /api/flito/logistica/motivos-llegada/:id',                           'soloSinEnlace'],
  // Épica #15055, B1a (ADR-0063): catálogo de documentos que se recogen. Solo sin enlace, todas las rutas.
  ['GET /api/flito/logistica/documentos-recogida',                              'soloSinEnlace'],
  ['POST /api/flito/logistica/documentos-recogida',                             'soloSinEnlace'],
  ['PATCH /api/flito/logistica/documentos-recogida/:id/estado',                 'soloSinEnlace'],
  ['PATCH /api/flito/logistica/documentos-recogida/:id',                        'soloSinEnlace'],
  // Épica #15021 (ADR-0062 §8): la recogida del día, montada con `conAlcance` antes del router general. La compañía,
  // fuera; el proveedor entra a las lecturas y al cambio de mensajero (solo lo suyo, en el servicio). Sin PII en la query.
  ['GET /api/flito/logistica/recogida/hoy',                                    'soloSinEnlaceOProveedor'],
  ['POST /api/flito/logistica/recogida/hoy/buscar',                            'soloSinEnlaceOProveedor'],
  ['POST /api/flito/logistica/recogida/documentos/acciones',                   'soloSinEnlace'],
  ['GET /api/flito/logistica/recogida/proveedores/:proveedorId/mensajeros',    'soloSinEnlaceOProveedor'],
  ['POST /api/flito/logistica/recogida/envios',                                'soloSinEnlace'],
  ['PUT /api/flito/logistica/recogida/ots/:otId/mensajero',                    'soloSinEnlaceOProveedor'],
  ['POST /api/flito/logistica/recogida/devoluciones',                          'soloSinEnlace'],
  ['POST /api/flito/logistica/recogida/ots/:otId/liberar',                     'soloSinEnlace'],
  ['GET /api/flito/logistica/recogida/parametros',                             'soloSinEnlaceOProveedor'],
  ['PUT /api/flito/logistica/recogida/parametros',                             'soloSinEnlace'],
  ['GET /api/flito/logistica/recogida/festivos',                               'soloSinEnlaceOProveedor'],
  ['POST /api/flito/logistica/recogida/festivos',                              'soloSinEnlace'],
  ['DELETE /api/flito/logistica/recogida/festivos/:fecha',                     'soloSinEnlace'],
  ['GET /api/flito/logistica/recogida/organismos',                             'soloSinEnlaceOProveedor'], // lectura de «Organismos en ruta»
  ['PUT /api/flito/logistica/recogida/organismos/:codigo/en-ruta',             'soloSinEnlace'],
  ['POST /api/flito/logistica/recogida/cierres-historicos/:tramiteId/reabrir', 'soloSinEnlace'],
  // Épica #15021, bloque 2 (la ruta del mensajero): el proveedor marca, agrega extras y cierra SUS OT y lee novedades y
  // avance de lo suyo (alcance en el servicio); resolver una novedad es solo de Operaciones. Ids opacos en el path.
  ['POST /api/flito/logistica/recogida/items/:itemId/marcar',                  'soloSinEnlaceOProveedor'],
  ['POST /api/flito/logistica/recogida/ots/:otId/extras',                      'soloSinEnlaceOProveedor'],
  ['POST /api/flito/logistica/recogida/ots/:otId/cerrar',                      'soloSinEnlaceOProveedor'],
  ['GET /api/flito/logistica/recogida/novedades',                              'soloSinEnlaceOProveedor'],
  ['POST /api/flito/logistica/recogida/novedades/:id/resolver',                'soloSinEnlace'],
  ['GET /api/flito/logistica/recogida/ots/:otId/items',                        'soloSinEnlaceOProveedor'],
  // Épica #15055, B2 (ADR-0064): el muro de la cuenta cruza compañías, así que ni el proveedor lo lee. Placa en el body.
  ['POST /api/flito/logistica/recogida/muro/buscar',                           'soloSinEnlace'],
  ['POST /api/flito/logistica/recogida/muro/agregar',                          'soloSinEnlace'],
  ['POST /api/flito/logistica/recogida/muro/quitar',                           'soloSinEnlace'],
  // Épica #15021 (B4, diseño §8): la libreta de direcciones de entrega, montada con `conAlcance` antes del router general.
  // La compañía, fuera; el proveedor entra a todo, pero solo a las compañías cuya logística presta (en el servicio).
  // Sin PII en la URL: solo ids.
  ['GET /api/flito/logistica/direcciones/companias',                           'soloSinEnlaceOProveedor'],
  ['GET /api/flito/logistica/direcciones/companias/:companiaId',               'soloSinEnlaceOProveedor'],
  ['POST /api/flito/logistica/direcciones/companias/:companiaId',              'soloSinEnlaceOProveedor'],
  ['PATCH /api/flito/logistica/direcciones/:id',                               'soloSinEnlaceOProveedor'],
  ['POST /api/flito/logistica/direcciones/:id/predeterminada',                 'soloSinEnlaceOProveedor'],
  ['POST /api/flito/logistica/direcciones/:id/desactivar',                     'soloSinEnlaceOProveedor'],
  // Épica #15021, bloque 5: el historial por placa, montado con `conAlcance` antes del router general. [P-B5-5] La
  // compañía, fuera; el proveedor entra, solo a lo suyo (en el servicio). La placa va en el body, nunca en la URL.
  ['POST /api/flito/logistica/historial/buscar',                               'soloSinEnlaceOProveedor'],
  // Épica #15021 (N2, delta §3): la API de FLIT, montada con `conAlcance` antes del router general. La compañía, fuera.
  // El proveedor lee «En camino», «En FLIT» y los mensajeros, y programa (solo lo suyo, en el servicio); lo demás es
  // del personal de FLIT. Sin PII en la URL: solo uuid o el id entero interno de la compañía.
  ['GET /api/flito/logistica/flit/en-camino',                                  'soloSinEnlaceOProveedor'],
  ['GET /api/flito/logistica/flit/en-flit',                                    'soloSinEnlaceOProveedor'],
  ['GET /api/flito/logistica/flit/companias/:companiaId/mensajeros',           'soloSinEnlaceOProveedor'],
  ['POST /api/flito/logistica/flit/recepciones',                               'soloSinEnlace'],
  ['POST /api/flito/logistica/flit/recepciones/correo',                        'soloSinEnlace'],
  ['POST /api/flito/logistica/flit/entregas-programadas',                      'soloSinEnlaceOProveedor'],
  ['POST /api/flito/logistica/flit/salidas-externas',                          'soloSinEnlace'],
  ['POST /api/flito/logistica/flit/lineas/aplicar-tarifa',                     'soloSinEnlace'],
  ['POST /api/flito/logistica/flit/traslados/:id/entregado-transportadora',    'soloSinEnlace'],
  ['GET /api/flito/logistica',                                                 'filtra'],
  ['POST /api/flito/logistica/buscar',                                         'filtra'], // HU #14351
  ['GET /api/flito/logistica/facetas',                                         'filtra'],
  ['GET /api/flito/logistica/mi-ruta',                                         'soloSinEnlaceOProveedor'],
  ['GET /api/flito/logistica/actas',                                           'filtra'],
  ['GET /api/flito/logistica/actas/:id',                                       'filtra'],
  ['GET /api/flito/logistica/actas/:id/mensajeros',                            'soloSinEnlaceOProveedor'], // HU #14353
  ['GET /api/flito/logistica/actas/:id/pdf',                                   'filtra'],
  ['GET /api/flito/logistica/pendientes-tramite',                                 'soloSinEnlace'], // HU #14143
  ['GET /api/flito/logistica/documentos/:id/candidatos-tramite',                  'soloSinEnlace'], // HU #14143
  ['POST /api/flito/logistica/documentos/:id/resolver-tramite',                   'soloSinEnlace'], // HU #14143
  ['GET /api/flito/logistica/documentos/:id/linea-tiempo',                     'soloSinEnlaceOProveedor'], // HU #14124
  ['GET /api/flito/logistica/tramites/:tramiteId/linea-tiempo',                'soloSinEnlaceOProveedor'], // HU #14124
  ['GET /api/flito/logistica/:id',                                             'filtra'],
  ['POST /api/flito/logistica/validar-lt',                                     'soloSinEnlaceOProveedor'],
  ['POST /api/flito/logistica/consultar-vehiculo',                             'soloSinEnlaceOProveedor'],
  ['POST /api/flito/logistica/escanear',                                       'soloSinEnlaceOProveedor'],
  ['POST /api/flito/logistica/documentos/:id/novedad',                         'filtra'],
  ['POST /api/flito/logistica/traslados',                                      'soloSinEnlaceOProveedor'], // HU #14114
  ['POST /api/flito/logistica/traslados/buscar',                               'soloSinEnlaceOProveedor'], // HU #14125
  ['POST /api/flito/logistica/traslados/:id/despachar',                        'soloSinEnlaceOProveedor'], // HU #14115
  ['POST /api/flito/logistica/traslados/:id/entregar',                         'soloSinEnlaceOProveedor'], // HU #14115: destino FLIT cerrado al proveedor en el handler (N4)
  ['POST /api/flito/logistica/traslados/:id/devolucion',                       'soloSinEnlaceOProveedor'], // HU #14115
  ['POST /api/flito/logistica/traslados/:id/anular',                           'soloSinEnlaceOProveedor'], // HU #14115
  ['POST /api/flito/logistica/cerrar-lote',                                    'cerradaAlProveedor'],
  ['POST /api/flito/logistica/actas/:id/despachar',                            'soloSinEnlaceOProveedor'], // D7: la compañía, 403
  ['POST /api/flito/logistica/actas/:id/entregar',                             'filtra'],
  ['POST /api/flito/logistica/actas/:id/devolucion',                           'filtra'],
  ['POST /api/flito/logistica/documentos/:id/reversar',                        'cerradaAlProveedor'],
  ['POST /api/flito/logistica/recogidas/confirmar',                            'soloSinEnlaceOProveedor'], // HU #14110
  ['GET /api/flito/logistica/recogidas/mias',                                  'soloSinEnlaceOProveedor'], // HU #14110
  ['GET /api/flito/logistica/recogidas/pendientes-firma',                       'soloSinEnlaceOProveedor'], // HU #14147
  ['GET /api/flito/logistica/recogidas/:firmanteId',                           'soloSinEnlaceOProveedor'], // HU #14110
  ['POST /api/flito/logistica/recogidas/:firmanteId/documento',                'soloSinEnlace'], // H5 (§9.5): cerrada al proveedor por security-agent
  ['GET /api/flito/logistica/tramites/:tramiteId/viajes',                      'cerradaAlProveedor'], // D3
  ['POST /api/flito/logistica/tramites/:tramiteId/viajes',                     'cerradaAlProveedor'], // D3
  ['GET /api/flito/logistica/viajes/opciones',                                 'soloSinEnlace'], // ADR-0065: la lista de proveedores no sale a ningún enlace
  ['POST /api/flito/logistica/viajes/mes/buscar',                              'soloSinEnlace'], // ADR-0065 PR2: el mes del proveedor no sale a ningún enlace
  ['POST /api/flito/logistica/viajes/masivo',                                  'cerradaAlProveedor'], // D3
  ['DELETE /api/flito/logistica/tramites/:tramiteId/viajes/:viajeId',          'cerradaAlProveedor'], // D3
  ['GET /api/flito/bolsas/consolidado',                                        'filtra'],
  ['GET /api/flito/bolsas/riesgo',                                             'filtra'],
  ['GET /api/flito/bolsas/alertas',                                            'filtra'],
  // HU #13911: las rutas antiguas `/api/flito/bolsas/transito…` se retiraron (404 por `router.use`, sin ruta).
  // HU #13907 (ADR-0029): rama TRÁNSITO del catálogo, sub-router montado ANTES del de compañía y con sus mismas rutas;
  // gestión de FLIT, cerrada a todo enlace (lo que no es de tránsito lo cede con `next('route')`).
  ['POST /api/flito/bolsas/buscar',                                            'soloSinEnlace'],
  ['POST /api/flito/bolsas',                                                   'soloSinEnlace'],
  ['GET /api/flito/bolsas/bolsa/:bolsaId',                                     'soloSinEnlace'],
  ['PATCH /api/flito/bolsas/bolsa/:bolsaId',                                   'soloSinEnlace'],
  ['POST /api/flito/bolsas/bolsa/:bolsaId/inactivar',                          'soloSinEnlace'],
  ['POST /api/flito/bolsas/bolsa/:bolsaId/reactivar',                          'soloSinEnlace'],
  ['GET /api/flito/bolsas/bolsa/:bolsaId/movimientos',                         'soloSinEnlace'],
  ['POST /api/flito/bolsas/bolsa/:bolsaId/recuperar/preview',                  'soloSinEnlace'],
  ['POST /api/flito/bolsas/bolsa/:bolsaId/recuperar/aplicar',                  'soloSinEnlace'],
  ['POST /api/flito/bolsas/bolsa/:bolsaId/recargas',                           'soloSinEnlace'],
  ['GET /api/flito/bolsas/bolsa/:bolsaId/cierres',                             'soloSinEnlace'],
  ['POST /api/flito/bolsas/bolsa/:bolsaId/cierres',                            'soloSinEnlace'],
  // HU #13900 (ADR-0029): catálogo del modelo único (sub-router montado ANTES de `/:companiaId`). `/buscar` acota por `companiaDeAlcance`; las rutas por bolsa,
  // por `bolsaPropia` (bolsa → compañía); el estado, por `companiaPropia`; el alta, por la compañía del body.
  ['POST /api/flito/bolsas/buscar',                                            'filtra'],
  ['POST /api/flito/bolsas',                                                   'filtra'],
  ['GET /api/flito/bolsas/compania/:companiaId/estado',                        'filtra'],
  ['GET /api/flito/bolsas/bolsa/:bolsaId',                                     'filtra'],
  ['PATCH /api/flito/bolsas/bolsa/:bolsaId',                                   'filtra'],
  ['POST /api/flito/bolsas/bolsa/:bolsaId/inactivar',                          'filtra'],
  ['POST /api/flito/bolsas/bolsa/:bolsaId/reactivar',                          'filtra'],
  ['GET /api/flito/bolsas/bolsa/:bolsaId/movimientos',                         'filtra'],
  ['POST /api/flito/bolsas/bolsa/:bolsaId/recuperar/preview',                  'filtra'],
  ['POST /api/flito/bolsas/bolsa/:bolsaId/recuperar/aplicar',                  'filtra'],
  ['POST /api/flito/bolsas/bolsa/:bolsaId/recargas',                           'filtra'],
  ['GET /api/flito/bolsas/bolsa/:bolsaId/cierres',                             'filtra'],
  ['POST /api/flito/bolsas/bolsa/:bolsaId/cierres',                            'filtra'],
  ['GET /api/flito/bolsas/:companiaId',                                        'filtra'],
  ['GET /api/flito/bolsas/:companiaId/movimientos',                            'filtra'],
  ['POST /api/flito/bolsas/:companiaId/recargas',                              'filtra'],
  ['GET /api/flito/bolsas/soportes/:soporteId',                                'filtra'],
  ['GET /api/flito/bolsas/:companiaId/extracto',                               'filtra'],
  ['POST /api/flito/bolsas/:companiaId/movimientos-manuales',                  'filtra'],
  ['POST /api/flito/bolsas/:companiaId/movimientos/:movimientoId/correccion',  'filtra'],
  ['GET /api/flito/bolsas/:companiaId/cierres',                                'filtra'],
  ['POST /api/flito/bolsas/:companiaId/cierres',                               'filtra'],
  // HU #13889 (ADR-0028 D9): expediente documental de la compañía, solo personal FLIT.
  ['GET /api/flito/bolsas-documentos/companias/:companiaId',                   'soloSinEnlace'],
  ['GET /api/flito/bolsas-documentos/companias/:companiaId/tipos/:tipo/historial', 'soloSinEnlace'],
  ['POST /api/flito/bolsas-documentos/companias/:companiaId/tipos/:tipo',      'soloSinEnlace'],
  // HU #13890 (ADR-0028 §5 E4): fecha de expedición manual, también solo personal FLIT (orden del fuente).
  ['PUT /api/flito/bolsas-documentos/documentos/:documentoId/fecha-expedicion', 'soloSinEnlace'],
  // HU #13964 (ADR-0028 adenda E7): retirar la versión vigente, solo personal FLIT.
  ['POST /api/flito/bolsas-documentos/documentos/:documentoId/retirar',        'soloSinEnlace'],
  ['GET /api/flito/bolsas-documentos/documentos/:documentoId/archivo',         'soloSinEnlace'],
  // HU #13893 (ADR-0028 §5 E6): estado del lote para el chip del listado, solo personal FLIT.
  ['POST /api/flito/bolsas-documentos/estado-lote',                            'soloSinEnlace'],
  ['POST /api/flito/comprobantes',                                             'soloSinEnlace'],
  ['POST /api/flito/comprobantes/buscar',                                      'filtra'],
  ['GET /api/flito/comprobantes',                                              'filtra'],
  ['POST /api/flito/comprobantes/tramites/buscar',                             'soloSinEnlace'],
  ['GET /api/flito/comprobantes/:id',                                          'filtra'],
  ['GET /api/flito/comprobantes/:id/archivo',                                  'filtra'],
  ['GET /api/flito/comprobantes/movimientos-bolsa/:movimientoId/archivo',      'filtra'],
  ['POST /api/flito/comprobantes/:id/releer',                                  'soloSinEnlace'],
  ['POST /api/flito/comprobantes/aplicar-masivo',                              'soloSinEnlace'],
  ['POST /api/flito/comprobantes/descartar-masivo',                            'soloSinEnlace'],
  ['POST /api/flito/comprobantes/reclasificar-preview',                        'soloSinEnlace'],
  ['POST /api/flito/comprobantes/reclasificar',                                'soloSinEnlace'],
  ['POST /api/flito/comprobantes/:id/aplicar',                                 'soloSinEnlace'],
  ['POST /api/flito/comprobantes/:id/descartar',                               'soloSinEnlace'],
  ['POST /api/flito/comprobantes/:id/diferencia/aceptar',                      'soloSinEnlace'],
  // HU #13903: cerradas a todo enlace (marca), pero lo ajeno responde 404 antes del 403 (AC10, ADR-0024).
  ['POST /api/flito/comprobantes/:id/desaplicar',                              'soloSinEnlace'],
  ['POST /api/flito/comprobantes/:id/reemplazar',                              'soloSinEnlace'],
  ['GET /api/transito/organismos',                                             'filtra'],
  ['GET /api/transito/pendientes',                                             'filtra'],
  ['GET /api/transito/mis-tramites',                                           'filtra'],
  ['GET /api/transito/traspasos',                                              'filtra'],
  ['GET /api/transito/traspasos/:id',                                          'filtra'],
  ['POST /api/transito/tomar/:id',                                             'filtra'],
  ['POST /api/transito/asignar-placa/:id',                                     'filtra'],
  ['POST /api/transito/confirmar-placa/:id',                                   'filtra'],
];

/**
 * Foto de las rutas de los cuatro routers de `/api/flito/soat` (orden de montaje y de declaración).
 * Las 33 acotan por `contextoSoat` (compañía / proveedor) o por `buscarConAcceso` (404-no-403 fuera de
 * su alcance); por eso ninguna lleva `soloSinEnlace()` en #12875. Añadir una aquí es decidir eso.
 */
const RUTAS_SOAT_ABIERTAS: string[] = [
  'POST /api/flito/soat/cliente/preconsulta',
  // HU #12874 (añadida a propósito): la lista de compañías del formulario. Acota por `contextoSoat`
  // (`ctx.alcance`), no por `soloSinEnlace()`: el enlace `compania` también entra (la suya, fija).
  'GET /api/flito/soat/cliente/companias',
  'POST /api/flito/soat/cliente',
  'POST /api/flito/soat/cliente/factura/lectura',
  // HU #14131 (añadidas a propósito): carga masiva de renovaciones, montada DENTRO del router de incompletas (sin un
  // montaje más). Acotan por `contextoSoat` (alcance de compañía; lote ajeno = 404), no por `soloSinEnlace()`.
  'GET /api/flito/soat/cliente/masivo/plantilla',
  'POST /api/flito/soat/cliente/masivo',
  'GET /api/flito/soat/cliente/masivo/:loteId',
  'GET /api/flito/soat/cliente/masivo/:loteId/rechazadas', // HU #14133 (faltaba en la foto)
  // HU #14136 (añadidas a propósito): adjuntar factura y confirmar una pendiente; acotan por `contextoSoat`/alcance (404-no-403).
  'POST /api/flito/soat/cliente/incompletas/:id/factura',
  'POST /api/flito/soat/cliente/incompletas/:id/confirmar',
  'POST /api/flito/soat/cliente/incompletas/buscar',
  'GET /api/flito/soat/cliente/incompletas/:id',
  'POST /api/flito/soat/cliente/incompletas/:id/reintentar',
  'GET /api/flito/soat/:id/documentos-adicionales',
  'POST /api/flito/soat/:id/documentos-adicionales',
  'DELETE /api/flito/soat/:id/documentos-adicionales/:soporteId',
  ...RUTAS_SOPORTES_CAMBIO('soat'), // Épica #14783 (ADR-0052): cerradas a todo enlace (`soloSinEnlace()` por ruta)
  'GET /api/flito/soat',
  // HU #13837 (añadida a propósito): Dr. Flit gestión. Acota por `contextoSoat` como el GET /: el enlace
  // `compania` también entra (solo la suya), igual que en la cola.
  'POST /api/flito/soat/buscar',
  'POST /api/flito/soat/export',
  'POST /api/flito/soat/soportes/zip',
  'GET /api/flito/soat/facetas',
  'GET /api/flito/soat/:id',
  'GET /api/flito/soat/:id/historial',
  'GET /api/flito/soat/:id/soportes',
  'POST /api/flito/soat/enviar',
  'POST /api/flito/soat/:id/rechazar',
  'POST /api/flito/soat/:id/reactivar',
  'POST /api/flito/soat/:id/reversar',
  'POST /api/flito/soat/:id/proveedor',
  'POST /api/flito/soat/:id/asumir-operaciones',
  'POST /api/flito/soat/:id/devolver-gestor',
  'POST /api/flito/soat/:id/factura',
  'POST /api/flito/soat/facturas',
];
