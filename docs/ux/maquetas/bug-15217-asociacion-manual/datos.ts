import type { CandidatoTramiteDto, ComprobanteDetalleDto, ConceptoCosto } from '@operaciones/shared-types';
import { FUNCIONES_POR_ROL, FINANCIERA_USER, sobreDeMe } from '~w/e2e/helpers/auth';

// Datos inventados. Ninguna placa, nombre ni valor sale de FLITO.
const tram = (n: number, placa: string, tipoTramite: string): CandidatoTramiteDto => ({
  tramiteId: `t-${n}`, idFlit: `FLIT-${n}`, placa, vin: null, tipoTramite, empresa: 'Empresa de ejemplo', flitEstado: 'Aprobado', liquidado: false,
  admite: new Proxy({}, { get: () => 'admite' }) as CandidatoTramiteDto['admite'],
});
export const TRAMITES = [
  tram(20481, 'QZX481', 'Traspaso'), tram(20455, 'JWK730', 'Traspaso'), tram(20498, 'JWK780', 'Matrícula'),
  tram(20466, 'TRM905', 'Traspaso'), tram(20512, 'TRM905', 'Levantamiento de prenda'), tram(20470, 'KDL612', 'Traspaso'),
  tram(20503, 'NVC357', 'Matrícula'), tram(20488, 'HBN264', 'Traspaso'), { ...tram(20530, 'RFP840', 'Traspaso'), flitEstado: 'En revisión' }, tram(20390, 'BXF172', 'Traspaso'), tram(20391, 'CMH538', 'Traspaso'),
];
export interface Extra { fuentes: [string, string, string]; doc: string; ent: string; liq?: boolean; borroso?: boolean; relee?: string; solo?: string; conceptoDudoso?: boolean; docConcepto?: string; fecha: string }
export type Comp = ComprobanteDetalleDto & { x: Extra };

const L1 = 'lote-1', L2 = 'lote-2';
let n = 0;
function comp(concepto: ConceptoCosto, valor: number, nombre: string, lote: string, motivoPendiente: string, detalle: string | null, leida: string | null, x: Extra, mas: Partial<Comp> = {}): Comp {
  n += 1;
  const num = String(7700400 + n * 37);
  const nivel = x.borroso ? 'media' : 'alta';
  const campo = (c: string, v: string | null) => ({ campo: c, valor: v, confianza: x.borroso ? 0.7 : 0.97, confiable: !x.borroso, nivel: v ? nivel : null });
  return {
    id: `c-${n}`, loteId: lote, estado: 'pendiente', motivoPendiente, detallePendiente: detalle,
    tipoDocumento: concepto === 'derecho' ? 'recibo_derecho' : 'recibo_impuesto', esPago: !x.liq, concepto, sugerenciaConcepto: null,
    tramite: null, cruce: null, placaLeida: leida, vinLeido: null, idFlitLeido: null, valor, fechaDocumento: null, numeroDocumento: num, emisor: x.ent,
    marcadoPorDiferencia: false, diferenciaTarifa: null, diferenciaAceptada: false, paginas: null,
    archivo: { nombre, contentType: 'image/svg+xml' },
    createdAt: lote === L1 ? '2026-12-22T15:42:00.000Z' : '2026-12-21T20:15:00.000Z',
    aplicadoEn: null, aplicadoAutomaticamente: false, descartadoEn: null, subidoPorNombre: 'Usuario de ejemplo', aplicadoPorNombre: null, descartadoPorNombre: null,
    origenCarga: 'manual', correoRemitente: null, correoAsunto: null, reintentoAutomatico: !!x.solo,
    campos: [campo('esComprobantePago', 'true'), campo('concepto', concepto), campo('tipoDocumento', 'recibo'), campo('placa', leida), campo('valorTotal', String(valor)), campo('fechaPago', x.fecha), campo('numeroDocumento', num), campo('emisor', x.ent)],
    candidatos: [], fuentesPlaca: null, aplicadoMotivo: null, descartadoMotivo: null, soporteAplicadoId: null,
    diferenciaAceptadaEn: null, diferenciaAceptadaMotivo: null, diferenciaAceptadaPorNombre: null, x, ...mas,
  } as unknown as Comp;
}
const crear = (): Comp[] => { n = 0; return [
  comp('derecho', 428600, 'derecho_0917.pdf', L1, 'leido', 'La placa leída no existe en FLITO', 'QZX461', { fuentes: ['QZX461', '', ''], doc: 'QZX481', ent: 'Movilidad Norte', fecha: '14/12/2026' }),
  comp('derecho', 428600, 'foto_recibo_03.jpg', L1, 'leido', 'No se pudo leer la placa', null, { fuentes: ['', '', ''], doc: 'NVC357', ent: 'Movilidad Centro', fecha: '17/12/2026', borroso: true, relee: 'NVC357' }),
  comp('impuesto', 1254000, 'impuesto_dic_12.pdf', L1, 'leido', 'Las dos lecturas vieron placas distintas', 'JWK730', { fuentes: ['JWK730', 'JWK780', ''], doc: 'JWK780', ent: 'Hacienda Departamental', fecha: '12/12/2026' }),
  comp('impuesto', 673000, 'recibo_dic_17.pdf', L1, 'leido', 'Solo una lectura vio la placa', 'HBN264', { fuentes: ['HBN264', '', ''], doc: 'HBN264', ent: 'Movilidad Norte', fecha: '17/12/2026', conceptoDudoso: true, docConcepto: 'derecho' }, { sugerenciaConcepto: 'derecho' }),
  comp('derecho', 312400, 'RFP840.pdf', L2, 'leido', 'El trámite aún no está aprobado', 'RFP840', { fuentes: ['RFP840', 'RFP840', 'RFP840'], doc: 'RFP840', ent: 'Movilidad Sur', fecha: '15/12/2026', solo: 'Se reintenta solo 52 días más' }),
  comp('derecho', 312400, 'TRM905.pdf', L2, 'leido', 'La placa tiene dos trámites', 'TRM905', { fuentes: ['TRM905', 'TRM905', 'TRM905'], doc: 'TRM905', ent: 'Movilidad Sur', fecha: '15/12/2026' }),
  comp('impuesto', 896000, 'liquidacion_KDL612.pdf', L2, 'leido', 'Es una liquidación, sin sello de pago', 'KDL612', { fuentes: ['KDL612', 'KDL612', 'KDL612'], doc: 'KDL612', ent: 'Hacienda Departamental', fecha: '16/12/2026', liq: true }),
  comp('impuesto', 940000, 'BXF172.pdf', L2, 'leido', null, 'BXF172', { fuentes: ['BXF172', 'BXF172', 'BXF172'], doc: 'BXF172', ent: 'Hacienda Departamental', fecha: '11/12/2026' }, { estado: 'aplicado', tramite: { id: 't-20390', idFlit: 'FLIT-20390', placa: 'BXF172' }, cruce: 'placa', aplicadoEn: '2026-12-21T20:16:00.000Z', aplicadoAutomaticamente: true, motivoPendiente: null }),
  comp('derecho', 428600, 'CMH538.pdf', L2, 'leido', null, 'CMH538', { fuentes: ['CMH538', 'CMH538', 'CMH538'], doc: 'CMH538', ent: 'Movilidad Norte', fecha: '11/12/2026' }, { estado: 'aplicado', tramite: { id: 't-20391', idFlit: 'FLIT-20391', placa: 'CMH538' }, cruce: 'placa', aplicadoEn: '2026-12-21T20:16:00.000Z', aplicadoAutomaticamente: true, motivoPendiente: null }),
] as Comp[]; };
export let COMPS = crear();
export const reiniciarDatos = () => { COMPS = crear(); };

export const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
export const pinta = (p: string) => (p.length > 3 ? `${p.slice(0, 3)} ${p.slice(3)}` : p);

export function reciboSvg(c: Comp): string {
  const pesos = `$ ${String(c.valor).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
  const linea = (y: number, a: string, b: string) => `<line x1="60" x2="640" y1="${y - 30}" y2="${y - 30}" stroke="#ddd"/><text x="60" y="${y}" fill="#555">${a}</text><text x="640" y="${y}" text-anchor="end" font-weight="700">${b}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 700 860" width="700" height="860" font-family="Arial, sans-serif" font-size="19"><rect width="700" height="860" fill="#fff"/>
<text x="60" y="84" font-size="28" font-weight="700">${c.x.ent}</text><text x="60" y="116" fill="#555">${c.x.liq ? 'Liquidación' : 'Recibo de pago'} · ${(c.x.docConcepto ?? c.concepto) === 'derecho' ? 'Derechos de tránsito' : 'Impuesto vehicular'}</text>
<text x="60" y="190" fill="#555">Placa</text><text x="60" y="246" font-size="52" font-weight="700"${c.x.borroso ? ' style="filter:blur(5px)"' : ''}>${pinta(c.x.doc)}</text>
${linea(330, 'Fecha', c.x.fecha)}${linea(390, 'Referencia', c.numeroDocumento ?? '')}${linea(450, 'Trámites y derechos', pesos)}${linea(510, 'Total', pesos)}
${c.x.liq ? '<text x="60" y="640" fill="#555">Pague antes del 30/12/2026</text>' : '<g transform="rotate(-8 500 660)"><rect x="390" y="610" width="220" height="84" fill="none" stroke="#2f6b3c" stroke-width="6"/><text x="500" y="667" font-size="40" font-weight="700" fill="#2f6b3c" text-anchor="middle">PAGADO</text></g>'}
<text x="60" y="800" font-size="15" fill="#777">Documento de ejemplo</text></svg>`;
}

const mios = { funciones: [...FUNCIONES_POR_ROL.financiera], tipoEnlace: null };
const usuario = { ...sobreDeMe({ ...FINANCIERA_USER, name: 'Usuario de ejemplo', username: 'ejemplo', drFlit: false }), rolNombre: 'Financiera' };

export function instalarApi() {
  try { localStorage.setItem('token', 'ejemplo'); } catch { /* sin almacenamiento */ }
  const real = window.fetch.bind(window);
  window.fetch = async (entrada, init) => {
    const url = new URL(typeof entrada === 'string' ? entrada : entrada instanceof URL ? entrada.href : entrada.url, 'http://x.local');
    if (!url.pathname.includes('/api/')) return real(entrada, init);
    const ruta = url.pathname.slice(url.pathname.indexOf('/api/') + 4);
    const post = (init?.method ?? 'GET').toUpperCase() !== 'GET';
    const cuerpo = init?.body && typeof init.body === 'string' ? JSON.parse(init.body) : {};
    if (ruta === '/auth/me') return json(usuario);
    if (ruta === '/permisos/mios') return json(mios);
    if (ruta === '/flito/avisos/conteo') return json({ noVistos: 0 });
    if (ruta.startsWith('/flito/avisos')) return json({ avisos: [], noVistos: 0 });
    if (ruta === '/flito/comprobantes/tramites/buscar') return json({ candidatos: TRAMITES.filter((t) => t.placa?.includes(cuerpo.buscar) || t.idFlit.includes(cuerpo.buscar)) });
    if ((ruta === '/flito/comprobantes' && !post) || ruta === '/flito/comprobantes/buscar') {
      const f = ruta.endsWith('buscar') ? cuerpo : Object.fromEntries(url.searchParams);
      const items = COMPS.filter((c) => (!f.estado || c.estado === f.estado) && (!f.concepto || c.concepto === f.concepto) && (!f.loteId || c.loteId === f.loteId)
        && (!f.motivo || c.motivoPendiente === f.motivo) && (!f.origenCarga || c.origenCarga === f.origenCarga)
        && (!f.placa || (c.placaLeida ?? c.tramite?.placa ?? '').includes(f.placa)) && (!f.idFlit || (c.tramite?.idFlit ?? '').includes(f.idFlit)) && !f.sinDescuentoBolsa
        && (!f.asociacion || (f.asociacion === 'pendiente' ? c.estado === 'pendiente' : f.asociacion === 'aplicado_manual' ? c.estado === 'aplicado' && !c.aplicadoAutomaticamente : f.asociacion === 'aplicado_automatico' ? c.aplicadoAutomaticamente : c.estado === f.asociacion)));
      return json({ items, total: items.length, page: 1, pageSize: 50 });
    }
    const m = /^\/flito\/comprobantes\/(c-\d+)(?:\/(\w+))?$/.exec(ruta);
    const c = m && COMPS.find((k) => k.id === m[1]);
    if (c && !m[2]) return json(c);
    if (c && m[2] === 'archivo') {
      const svg = reciboSvg(c); const blob = new Blob([svg], { type: 'image/svg+xml' });
      const r = new Response(blob, { status: 200, headers: { 'Content-Type': 'image/svg+xml' } });
      const crearUrl = URL.createObjectURL.bind(URL);
      URL.createObjectURL = (o) => (o === blob ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : crearUrl(o));
      Object.defineProperty(r, 'blob', { value: async () => blob });
      return r;
    }
    if (post) return json({ error: 'Esta acción no está incluida en el prototipo.' }, 400);
    return json([]);
  };
}
