// Épica #14911 (PR b) — Mocks compartidos de «Informes» y «Modelos de informe» para los E2E. Todo `/api/flito/informes`
// se sirve con `page.route` (el API de la rama responde 501). Datos ficticios (`datos-demo.ts`): empresas y personas
// «Demo»; el PDF es el fixture de dos páginas del repo.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page, Route } from '@playwright/test';
import { ADMIN_USER, funcionesDe } from './auth';
import { EMPRESAS_DEMO, NOMBRES_DEMO } from './datos-demo';

type Json = Record<string, unknown>;
export const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

export const PDF_DEMO = readFileSync(fileURLToPath(new URL('../fixtures/soporte-dos-paginas.pdf', import.meta.url)));

/** Las cuatro operaciones de Informes, sobre las de admin del fixture. */
export const FUNCIONES_INFORMES = ['informes.informe.ver', 'informes.informe.generar', 'informes.modelos.ver', 'informes.modelos.gestionar'];
export const conInformes = (extra: string[] = FUNCIONES_INFORMES) => ({ funciones: [...funcionesDe(ADMIN_USER), ...extra] });
/** Solo lectura: ver informes y modelos, sin generar ni gestionar. */
export const soloLectura = () => ({ funciones: [...funcionesDe(ADMIN_USER), 'informes.informe.ver', 'informes.modelos.ver'] });

export const [CLIENTE_A, CLIENTE_B] = EMPRESAS_DEMO;
export const CLIENTE_SIN_NIT = 'Transportes Demo Sin Documento';
export const CLIENTES = [
  { id: 401, nombre: CLIENTE_A, datosFiscalesCompletos: true },
  { id: 402, nombre: CLIENTE_B, datosFiscalesCompletos: true },
  { id: 408, nombre: CLIENTE_SIN_NIT, datosFiscalesCompletos: false },
];
export const OPERADOR = NOMBRES_DEMO[2];
export const ANALISTA = NOMBRES_DEMO[3];

const TODAS = ['portada', 'kpis', 'vision_general', 'ans_equipo', 'por_ot', 'tipos_tramite', 'causales_rechazo', 'identidad_flit', 'hallazgos', 'notas_metodologicas'];
export const MODELOS = [
  { id: '11111111-1111-4111-8111-111111111111', nombre: 'Informe mensual completo', secciones: TODAS,
    indicadores: ['creados', 'aprobados', 'tasa_aprobacion', 'tiempo_aprobacion'], requiereRevision: true, permiteProgramacion: true,
    creadoEn: '2026-11-02T15:00:00.000Z', actualizadoEn: '2026-12-02T15:00:00.000Z', programaciones: 2 },
  { id: '22222222-2222-4222-8222-222222222222', nombre: 'Resumen ejecutivo', secciones: ['portada', 'kpis', 'hallazgos'],
    indicadores: ['creados', 'aprobados'], requiereRevision: false, permiteProgramacion: false,
    creadoEn: '2026-11-02T15:00:00.000Z', actualizadoEn: '2026-11-20T15:00:00.000Z', programaciones: 0 },
];

export const HALLAZGOS_IA = 'En noviembre se crearon 623 trámites, un 8 % más que en octubre.\nRecomendamos revisar los radicados con más de 15 días.';

export const ID_POR_REVISAR = 'aaaaaaaa-0000-4000-8000-000000000001';
export const ID_GENERADO = 'aaaaaaaa-0000-4000-8000-000000000002';
export const ID_SIN_IA = 'aaaaaaaa-0000-4000-8000-000000000003';
export const ID_NUEVO = 'aaaaaaaa-0000-4000-8000-000000000009';

export function informe(id: string, cambios: Json = {}): Json {
  const m = MODELOS[0];
  return {
    id, compania: { id: 401, nombre: CLIENTE_A }, modelo: { id: m.id, nombre: m.nombre },
    periodo: { desde: '2026-11-01', hasta: '2026-11-30' }, origen: 'manual', estado: 'por_revisar', version: 1,
    generadoEn: '2026-12-11T14:58:00.000Z', generadoPor: { id: 7, nombre: OPERADOR }, enviadoEn: null,
    modeloSnapshot: { nombre: m.nombre, secciones: m.secciones, indicadores: m.indicadores, requiereRevision: true, permiteProgramacion: true },
    datos: { periodo: { desde: '2026-11-01', hasta: '2026-11-30' }, armadoEn: '2026-12-11T14:58:00.000Z', secciones: {} },
    hallazgos: HALLAZGOS_IA, hallazgosOrigen: 'ia', confirmadoPor: null, confirmadoEn: null, pdfDisponible: true,
    ...cambios,
  };
}

export const resumen = (inf: Json): Json => {
  const { modeloSnapshot: _s, datos: _d, hallazgos: _h, hallazgosOrigen: _o, confirmadoPor: _cp, confirmadoEn: _ce, pdfDisponible: _p, ...r } = inf;
  return r;
};

export const LISTA = [
  informe(ID_POR_REVISAR),
  informe(ID_GENERADO, { compania: { id: 402, nombre: CLIENTE_B }, modelo: { id: MODELOS[1].id, nombre: MODELOS[1].nombre },
    periodo: { desde: '2026-10-01', hasta: '2026-10-15' }, estado: 'generado', generadoEn: '2026-11-04T15:40:00.000Z' }),
  informe(ID_SIN_IA, { estado: 'por_revisar', hallazgos: '', hallazgosOrigen: 'sin_ia', periodo: { desde: '2026-10-01', hasta: '2026-11-30' },
    generadoEn: '2026-12-01T13:10:00.000Z' }),
];

/** Respuesta de cada endpoint: `{ status, body }`. Lo que el test no fija sale de los datos de arriba. */
export interface MontajeInformes {
  clientes?: () => { status: number; body: unknown };
  modelos?: () => { status: number; body: unknown };
  buscar?: (body: Json) => { status: number; body: unknown };
  generar?: (body: Json) => { status: number; body: unknown } | Promise<{ status: number; body: unknown }>;
  detalle?: (id: string) => { status: number; body: unknown };
  pdf?: (id: string) => { status: number } | null;
  confirmar?: (id: string) => { status: number; body: unknown };
  hallazgos?: (id: string, body: Json) => { status: number; body: unknown };
  guardarModelo?: (body: Json, id: string | null) => { status: number; body: unknown };
  borrarModelo?: (id: string) => { status: number; body: unknown };
}

/** N4: informes `por_revisar` de la lista entera, SIN los filtros del body. */
export const porRevisarDe = (lista: Json[] = LISTA) => lista.filter((i) => i.estado === 'por_revisar').length;

/** Pagina sobre `LISTA` aplicando los filtros del body (periodo por solapamiento, D-b7); `porRevisar` sin filtros (N4). */
export function buscarEnLista(body: Json, lista: Json[] = LISTA): Json {
  const filtradas = lista.filter((i) => {
    const per = i.periodo as { desde: string; hasta: string };
    return (body.companiaId === undefined || (i.compania as { id: number }).id === body.companiaId)
      && (body.estado === undefined || i.estado === body.estado)
      && (body.modeloId === undefined || (i.modelo as { id: string }).id === body.modeloId)
      && (body.desde === undefined || per.hasta >= (body.desde as string))
      && (body.hasta === undefined || per.desde <= (body.hasta as string));
  });
  const pagina = body.pagina as number;
  const tamano = body.tamano as number;
  return { items: filtradas.slice((pagina - 1) * tamano, pagina * tamano).map(resumen), total: filtradas.length, pagina, tamano, porRevisar: porRevisarDe(lista) };
}

export async function montarInformes(page: Page, m: MontajeInformes = {}) {
  const peticiones: { metodo: string; url: string; body: Json | null }[] = [];
  await page.route(/\/api\/flito\/informes\//, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const ruta = url.pathname.replace(/^\/api\/flito\/informes/, '');
    const metodo = req.method();
    let body: Json | null = null;
    try { body = req.postDataJSON() as Json; } catch { body = null; }
    peticiones.push({ metodo, url: req.url(), body });
    const r = (x: { status: number; body: unknown }) => json(route, x.status, x.body);

    if (metodo === 'GET' && ruta === '/clientes') return r(m.clientes?.() ?? { status: 200, body: { clientes: CLIENTES } });
    if (metodo === 'GET' && ruta === '/modelos') return r(m.modelos?.() ?? { status: 200, body: { modelos: MODELOS } });
    if ((metodo === 'POST' && ruta === '/modelos') || (metodo === 'PUT' && /^\/modelos\/[^/]+$/.test(ruta))) {
      const id = metodo === 'PUT' ? ruta.split('/')[2] : null;
      return r(m.guardarModelo?.(body ?? {}, id) ?? { status: metodo === 'POST' ? 201 : 200,
        body: { ...body, id: id ?? '33333333-3333-4333-8333-333333333333', creadoEn: '2026-12-11T15:00:00.000Z', actualizadoEn: '2026-12-11T15:00:00.000Z' } });
    }
    if (metodo === 'DELETE' && /^\/modelos\/[^/]+$/.test(ruta)) return r(m.borrarModelo?.(ruta.split('/')[2]) ?? { status: 200, body: { programacionesSinModelo: 0 } });
    if (metodo === 'POST' && ruta === '/informes/buscar') return r(m.buscar?.(body ?? {}) ?? { status: 200, body: buscarEnLista(body ?? {}) });
    if (metodo === 'POST' && ruta === '/informes') {
      return r(await (m.generar?.(body ?? {}) ?? { status: 201, body: informe(ID_NUEVO, { compania: CLIENTES.find((c) => c.id === body?.companiaId) }) }));
    }
    const pdf = /^\/informes\/([^/]+)\/pdf$/.exec(ruta);
    if (metodo === 'GET' && pdf) {
      const x = m.pdf?.(pdf[1]) ?? null;
      if (x && x.status !== 200) return json(route, x.status, { error: 'PDF_NO_DISPONIBLE' });
      return route.fulfill({ status: 200, contentType: 'application/pdf', body: PDF_DEMO });
    }
    const conf = /^\/informes\/([^/]+)\/confirmar$/.exec(ruta);
    if (metodo === 'POST' && conf) {
      return r(m.confirmar?.(conf[1]) ?? { status: 200, body: informe(conf[1], { estado: 'generado', confirmadoPor: { id: 7, nombre: OPERADOR }, confirmadoEn: '2026-12-11T15:10:00.000Z' }) });
    }
    const hall = /^\/informes\/([^/]+)\/hallazgos$/.exec(ruta);
    if (metodo === 'PUT' && hall) {
      return r(m.hallazgos?.(hall[1], body ?? {}) ?? { status: 200,
        body: informe(hall[1], { hallazgos: body?.hallazgos, hallazgosOrigen: 'editado', version: Number(body?.version) + 1 }) });
    }
    const det = /^\/informes\/([^/]+)$/.exec(ruta);
    if (metodo === 'GET' && det) {
      const base = LISTA.find((i) => i.id === det[1]) ?? (det[1] === ID_NUEVO ? informe(ID_NUEVO) : null);
      return r(m.detalle?.(det[1]) ?? (base ? { status: 200, body: base } : { status: 404, body: { error: 'INFORME_NO_ENCONTRADO' } }));
    }
    return json(route, 404, { error: 'NO_MOCKEADO' });
  });
  return { peticiones };
}

/** Comprueba que ninguna URL pedida al API lleve query (los filtros van en el body, AGENTS §14). */
export const sinQuery = (peticiones: { url: string }[]) => peticiones.every((p) => !new URL(p.url).search);
