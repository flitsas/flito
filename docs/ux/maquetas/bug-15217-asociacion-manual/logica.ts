import type { CandidatoTramiteDto, ConceptoCosto } from '@operaciones/shared-types';
import { COMPS, TRAMITES, esperar, pinta, type Comp } from './datos';

export interface Borrador { q: string; tramiteId: string | null; concepto?: ConceptoCosto; motivo?: string; pideVisto?: boolean }
export const limpiar = (s: string) => s.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 12);
const iguales = (q: string) => TRAMITES.filter((t) => t.placa === q || t.idFlit === q);
const distancia = (a: string, b: string) => (a.length !== b.length ? 9 : [...a].filter((c, i) => c !== b[i]).length);

export function borradorInicial(c: Comp): Borrador {
  const vistas = [...new Set(c.x.fuentes.filter(Boolean))];
  return { q: vistas.length === 1 ? vistas[0] : '', tramiteId: null };
}
export interface Evaluacion { hay: CandidatoTramiteDto[]; elegido: CandidatoTramiteDto | null; opciones: string[]; pide: string; bloqueo: string }
/** Trámite que corresponde a lo escrito, placas parecidas que sí existen y si hace falta motivo. */
export function evaluar(c: Comp, b: Borrador, esPago = true, cambio = false): Evaluacion {
  const hay = iguales(b.q);
  const elegido = hay.length === 1 ? hay[0] : hay.find((t) => t.tramiteId === b.tramiteId) ?? null;
  const vistas = [...new Set(c.x.fuentes.filter(Boolean))];
  const opciones = hay.length ? [] : vistas.filter((p) => iguales(p).length > 0);
  if (!hay.length && b.q.length === 6) for (const t of TRAMITES) if (t.placa && distancia(t.placa, b.q) === 1 && !opciones.includes(t.placa)) opciones.push(t.placa);
  const segura = c.x.fuentes.filter(Boolean).length > 1 && vistas.length === 1 && iguales(vistas[0]).length ? vistas[0] : '';
  const cambioConcepto = !!b.concepto && b.concepto !== c.concepto && !c.x.conceptoDudoso;
  let pide = '';
  if (elegido && segura && elegido.placa !== segura) pide = `Las lecturas coinciden en ${pinta(segura)}. ¿Por qué usas otra placa?`;
  else if (elegido && c.x.liq && esPago) pide = 'No tiene sello de pago. ¿Por qué la aplicas como pago?';
  else if (elegido && cambioConcepto && !c.x.borroso) pide = '¿Por qué cambias el concepto leído?';
  else if (elegido && cambio && !c.x.borroso) pide = '¿Por qué cambias lo leído?';
  const bloqueo = elegido && elegido.flitEstado !== 'Aprobado' && esPago ? 'El trámite aún no está aprobado.' : '';
  return { hay, elegido, opciones, pide, bloqueo };
}
export function aplicar(c: Comp, t: CandidatoTramiteDto, esPago: boolean, motivo: string, concepto?: ConceptoCosto): string {
  const x = COMPS.find((k) => k.id === c.id)!;
  Object.assign(x, { estado: 'aplicado', esPago, concepto: concepto ?? c.concepto, tramite: { id: t.tramiteId, idFlit: t.idFlit, placa: t.placa }, cruce: 'manual', aplicadoEn: new Date().toISOString(), aplicadoAutomaticamente: false, aplicadoPorNombre: 'Usuario de ejemplo', aplicadoMotivo: motivo || null, motivoPendiente: null, detallePendiente: null });
  return `${esPago ? 'Aplicado' : 'Adjuntado'} a ${t.idFlit}`;
}
export async function releer(c: Comp): Promise<boolean> {
  await esperar(1100);
  if (!c.x.relee) return false;
  const x = COMPS.find((k) => k.id === c.id)!;
  Object.assign(x, { placaLeida: c.x.relee, detallePendiente: 'Releído: dos lecturas vieron la misma placa', x: { ...c.x, fuentes: [c.x.relee, c.x.relee, ''], relee: undefined } });
  return true;
}
export function descartar(c: Comp, motivo: string) {
  Object.assign(COMPS.find((k) => k.id === c.id)!, { estado: 'descartado', descartadoEn: new Date().toISOString(), descartadoPorNombre: 'Usuario de ejemplo', descartadoMotivo: motivo, motivoPendiente: null, detallePendiente: null });
}
