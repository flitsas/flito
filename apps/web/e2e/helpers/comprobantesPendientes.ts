// Bug #15217 — cola de comprobantes con memoria: aplicar, descartar y releer cambian lo que devuelve el siguiente GET, como el
// API. Datos inventados: ninguna placa, nombre ni valor sale de FLITO.
import type { Page } from '@playwright/test';
import type { CandidatoTramiteDto, ComprobanteDetalleDto, ConceptoCosto, FaltaComprobante, LecturaSegura } from '@operaciones/shared-types';

const uuid = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const ADMITE = { derecho: 'admite', soat: 'admite', impuesto: 'admite', tramite_digital: 'admite', logistica: 'admite', servicios_adicionales: 'admite' } as const;
export const tramite = (n: number, placa: string, tipoTramite: string, admite: Partial<CandidatoTramiteDto['admite']> = {}): CandidatoTramiteDto => ({
  tramiteId: uuid(n), idFlit: `FLIT-${n}`, placa, vin: null, tipoTramite, empresa: 'Empresa de ejemplo', flitEstado: 'Aprobado', liquidado: false, admite: { ...ADMITE, ...admite },
});
export const T = {
  sugerido: tramite(20481, 'QZX481', 'Traspaso'), a: tramite(20455, 'JWK730', 'Traspaso'), b: tramite(20498, 'JWK780', 'Matrícula'),
  prenda1: tramite(20466, 'TRM905', 'Traspaso'), prenda2: tramite(20512, 'TRM905', 'Levantamiento de prenda'), sinSello: tramite(20470, 'KDL612', 'Traspaso'),
  releido: tramite(20503, 'NVC357', 'Matrícula'), concepto: tramite(20488, 'HBN264', 'Traspaso'), espera: tramite(20530, 'RFP840', 'Traspaso', { derecho: 'estado_no_permitido' }),
};

type Fila = ComprobanteDetalleDto;
interface Receta {
  n: number; nombre: string; lote: 1 | 2; concepto: ConceptoCosto | null; valor: number | null; placa: string | null; falta: FaltaComprobante | null;
  candidatos?: CandidatoTramiteDto[]; sugeridos?: CandidatoTramiteDto[]; espera?: boolean; dias?: number | null; seguro?: Partial<LecturaSegura>; mas?: Partial<Fila>;
}
export function pendiente(r: Receta): Fila {
  const campo = (c: string, v: string | null) => ({ campo: c, valor: v, confianza: v ? 0.97 : 0, confiable: !!v, nivel: v ? 'alta' : null, confirmadoPor: null });
  const filas = (ts: CandidatoTramiteDto[] = []) => ts.map(({ vin: _v, empresa: _e, ...t }) => t);
  return {
    id: uuid(r.n), loteId: uuid(900 + r.lote), estado: 'pendiente', motivoPendiente: 'leido', detallePendiente: null,
    tipoDocumento: r.concepto === 'impuesto' ? 'recibo_impuesto' : 'recibo_derecho', esPago: true, concepto: r.concepto, sugerenciaConcepto: null,
    tramite: null, cruce: null, placaLeida: r.placa, vinLeido: null, idFlitLeido: null, valor: r.valor, fechaDocumento: null, numeroDocumento: '7700437', emisor: 'Movilidad Norte',
    marcadoPorDiferencia: false, diferenciaTarifa: null, diferenciaAceptada: false, paginas: null, archivo: { nombre: r.nombre, contentType: 'image/svg+xml' },
    createdAt: r.lote === 1 ? '2026-12-22T15:42:00.000Z' : '2026-12-21T20:15:00.000Z', aplicadoEn: null, aplicadoAutomaticamente: false, descartadoEn: null,
    subidoPorNombre: 'Usuario de ejemplo', aplicadoPorNombre: null, descartadoPorNombre: null, origenCarga: 'manual', correoRemitente: null, correoAsunto: null,
    reintentoAutomatico: !!r.espera, otroReciboIgual: r.falta === 'otro_recibo',
    resolucion: {
      falta: r.falta, espera: !!r.espera, diasReintento: r.dias ?? null, candidatos: filas(r.candidatos), sugeridos: filas(r.sugeridos),
      // Como el API: `sinSello` llega con cualquier documento sin sello afirmado, salvo el recibo de caja de impuesto.
      seguro: { placa: null, concepto: null, esPago: true, sinSello: r.concepto !== 'impuesto' && r.mas?.tipoDocumento !== 'recibo_caja_impuesto', selloNegado: false, ...r.seguro },
    },
    campos: [campo('esComprobantePago', 'true'), campo('concepto', r.concepto), campo('tipoDocumento', 'recibo_derecho'), campo('placa', r.placa), campo('vin', null), campo('idFlit', null),
      campo('valorTotal', r.valor === null ? null : String(r.valor)), campo('fechaPago', '2026-12-14'), campo('numeroDocumento', '7700437'), campo('emisor', 'Movilidad Norte')],
    candidatos: r.candidatos ?? [], fuentesPlaca: { claude: r.placa, local: null, nombre: null, resultado: 'insuficiente' }, aplicadoMotivo: null, descartadoMotivo: null, soporteAplicadoId: null,
    ...r.mas,
  } as unknown as Fila;
}

/** Los siete casos de la maqueta aprobada: sugerencia, sin placa, placas distintas, otro concepto, en espera, dos trámites y sin sello. */
export const colaDemo = (): Fila[] => [
  pendiente({ n: 1, nombre: 'derecho_0917.pdf', lote: 1, concepto: 'derecho', valor: 428600, placa: 'QZX461', falta: 'placa_no_existe', dias: 58, sugeridos: [T.sugerido] }),
  pendiente({ n: 2, nombre: 'foto_recibo_03.jpg', lote: 1, concepto: 'derecho', valor: 428600, placa: null, falta: 'sin_placa', mas: { origenCarga: 'correo', correoRemitente: 'recaudos@ejemplo.test' } }),
  pendiente({ n: 3, nombre: 'impuesto_dic_12.pdf', lote: 1, concepto: 'impuesto', valor: 1254000, placa: 'JWK730', falta: 'placas_distintas', sugeridos: [T.a, T.b],
    mas: { fuentesPlaca: { claude: 'JWK730', local: 'JWK780', nombre: null, resultado: 'contradicen' } } }),
  pendiente({ n: 4, nombre: 'recibo_dic_17.pdf', lote: 1, concepto: 'impuesto', valor: 673000, placa: 'HBN264', falta: 'una_lectura', candidatos: [T.concepto], mas: { sugerenciaConcepto: 'derecho' } }),
  pendiente({ n: 5, nombre: 'RFP840.pdf', lote: 2, concepto: 'derecho', valor: 312400, placa: 'RFP840', falta: 'tramite_sin_aprobar', espera: true, dias: 52, candidatos: [T.espera] }),
  pendiente({ n: 6, nombre: 'TRM905.pdf', lote: 2, concepto: 'derecho', valor: 312400, placa: 'TRM905', falta: 'varios_tramites', candidatos: [T.prenda1, T.prenda2] }),
  pendiente({ n: 7, nombre: 'liquidacion_KDL612.pdf', lote: 2, concepto: 'impuesto', valor: 896000, placa: 'KDL612', falta: 'sin_sello', candidatos: [T.sinSello],
    seguro: { placa: 'KDL612', concepto: 'impuesto', esPago: false, sinSello: true, selloNegado: true }, mas: { esPago: false } }),
];

const reciboSvg = (c: Fila) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 700 860" width="700" height="860" font-family="Arial, sans-serif" font-size="19"><rect width="700" height="860" fill="#fff"/>
<text x="60" y="84" font-size="28" font-weight="700">Movilidad Norte</text><text x="60" y="190" fill="#555">Placa</text><text x="60" y="246" font-size="52" font-weight="700">${c.placaLeida ?? '······'}</text>
<text x="60" y="330" fill="#555">Total</text><text x="640" y="330" text-anchor="end" font-weight="700">$ ${c.valor ?? ''}</text><text x="60" y="800" font-size="15" fill="#777">Documento de ejemplo</text></svg>`;

export interface ColaSimulada {
  filas: Fila[];
  /** Cuerpos por acción (`aplicar`, `descartar`, `releer`, `buscar`). */
  cuerpos: Record<'aplicar' | 'descartar' | 'releer' | 'buscar', Record<string, unknown>[]>;
  /** Todas las URL que pidió el navegador, más las de la página. */
  urls: string[];
}
export interface OpcionesCola {
  filas?: Fila[]; pageSize?: number;
  /** Responde en lugar de la simulación; `undefined` = seguir con ella. */
  alAplicar?: (c: Fila, cuerpo: Record<string, unknown>, n: number) => { status: number; body: unknown } | undefined;
  alReleer?: (c: Fila) => Partial<Fila> | null;
  tramites?: CandidatoTramiteDto[]; parecidos?: CandidatoTramiteDto[];
}

export async function simularCola(page: Page, o: OpcionesCola = {}): Promise<ColaSimulada> {
  const s: ColaSimulada = { filas: o.filas ?? colaDemo(), cuerpos: { aplicar: [], descartar: [], releer: [], buscar: [] }, urls: [] };
  const tam = o.pageSize ?? 50;
  const catalogo = o.tramites ?? Object.values(T);
  page.on('request', (r) => s.urls.push(r.url()));
  page.on('framenavigated', (f) => s.urls.push(f.url()));
  await page.route(/\/api\/flito\/comprobantes(\/|\?|$)/, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    const [, id, accion] = /\/comprobantes(?:\/([^/]+))?(?:\/([^/]+))?$/.exec(url.pathname) ?? [];
    const cuerpo = () => (req.postDataJSON() ?? {}) as Record<string, unknown>;
    if (!id || id === 'buscar') {
      const f = id ? cuerpo() : Object.fromEntries(url.searchParams);
      const todas = s.filas.filter((c) => (!f.estado || c.estado === f.estado) && (!f.loteId || c.loteId === f.loteId));
      const pg = Number(f.page ?? 1);
      const deAyuda = todas.filter((c) => c.resolucion && !c.resolucion.espera).length;
      return json({ items: todas.slice((pg - 1) * tam, pg * tam), total: todas.length, page: pg, pageSize: tam,
        resumen: f.estado === 'pendiente' ? { ayuda: deAyuda, esperan: todas.filter((c) => c.resolucion?.espera).length } : null });
    }
    if (id === 'tramites') {
      const b = cuerpo(); s.cuerpos.buscar.push(b);
      const q = String(b.buscar);
      return json({ candidatos: catalogo.filter((t) => t.placa === q || t.idFlit === q), sugeridos: o.parecidos ?? [] });
    }
    const c = s.filas.find((x) => x.id === id);
    if (!c) return json({ error: 'No existe', codigo: 'no_encontrado' }, 404);
    if (!accion) return json(c);
    if (accion === 'archivo') return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: reciboSvg(c) });
    const poner = (x: Partial<Fila>) => { Object.assign(c, x); return c; };
    if (accion === 'aplicar') {
      const b = cuerpo(); s.cuerpos.aplicar.push(b);
      const r = o.alAplicar?.(c, b, s.cuerpos.aplicar.length);
      if (r) return json(r.body, r.status);
      const t = catalogo.find((x) => x.tramiteId === b.tramiteId)!;
      return json({ resultado: 'aplicado', comprobante: poner({
        estado: 'aplicado', motivoPendiente: null, resolucion: null, esPago: b.esPago as boolean, concepto: b.concepto as ConceptoCosto, cruce: 'manual',
        tramite: { id: t.tramiteId, idFlit: t.idFlit, placa: t.placa }, aplicadoEn: '2026-12-22T16:00:00.000Z', aplicadoPorNombre: 'Usuario de ejemplo',
      }) });
    }
    if (accion === 'descartar') { s.cuerpos.descartar.push(cuerpo()); poner({ estado: 'descartado', motivoPendiente: null, resolucion: null, descartadoEn: '2026-12-22T16:00:00.000Z' }); return json({ ok: true }); }
    s.cuerpos.releer.push({ id });
    return json(poner(o.alReleer?.(c) ?? {}));
  });
  return s;
}
