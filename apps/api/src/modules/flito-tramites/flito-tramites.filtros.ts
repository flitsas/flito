// FLITO Trámites — parseo de los filtros de la bandeja (query del GET, `filtros` de novedades y la selección «todo el
// filtro» del lote para FLIT 2). Un solo parseo para los tres: si cada uno leyera la query a su manera, el lote
// abarcaría otro universo que el que el operador ve. Épica #14782 (ADR-0057 §4): se muda aquí desde las rutas para que
// `flito-lotes` lo reutilice.
import type { Response } from 'express';
import { esAlertaOperativa, esFuenteTramite } from '@operaciones/shared-types';
import { FiltroConcesionInvalidoError, parseFiltroConcesion } from '../flito-jerarquia/flito-jerarquia.concesion-sql.js';
import { esOrdenListado, type FiltrosListado } from './flito-tramites.service.js';
import { esFiltroPrenda } from './flito-prenda.js';
import { diasDeQuery, loteDeQuery } from './flito-tramites.filtros-lote.js';

export const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined);
export const lista = (v: unknown): string[] | undefined => {
  const s = str(v);
  return s ? s.split(',').map((x) => x.trim()).filter(Boolean) : undefined;
};
/** Fecha de calendario, o nada. Un texto suelto en un `::date` es un 500 que se puede evitar. */
export const fecha = (v: unknown): string | undefined =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined;

/** Épica #14821: el filtro «Concesión» de la query o del body (`concesiones=1,2`, `sinConcesion=1`). */
export function concesionDeQuery(q: Record<string, unknown>) {
  return parseFiltroConcesion({
    concesiones: lista(q.concesiones)?.map(Number),
    sinConcesion: q.sinConcesion === '1' || q.sinConcesion === 'si',
  });
}

/** Responde 400 y devuelve false si el filtro «Concesión» viene fuera de forma. Lo usan el GET, `novedades` y lotes. */
export function concesionValida(q: Record<string, unknown>, res: Response): boolean {
  try { concesionDeQuery(q); return true; }
  catch (e) {
    if (e instanceof FiltroConcesionInvalidoError) { res.status(400).json({ error: e.message }); return false; }
    throw e;
  }
}

/** Filtros del listado desde la query del GET o desde `filtros` de novedades (HU #13684): un solo parseo. */
export function filtrosDesdeQuery(q: Record<string, unknown>): FiltrosListado {
  return {
    ...concesionDeQuery(q),
    buscar: str(q.buscar), estados: lista(q.estados), transitos: lista(q.transitos), ciudades: lista(q.ciudades),
    empresas: lista(q.empresas), soat: lista(q.soat), impuesto: lista(q.impuesto),
    autogestion: q.autogestion === 'si' || q.autogestion === 'no' ? q.autogestion : undefined,
    // HU #13070: igual que autogestión, una fuente desconocida se ignora (no filtra, no falla).
    fuente: esFuenteTramite(q.fuente) ? q.fuente : undefined,
    prenda: esFiltroPrenda(q.prenda) ? q.prenda : undefined,
    // Un orden desconocido no es motivo para fallar: se ignora y manda el default.
    orden: esOrdenListado(q.orden) ? q.orden : undefined,
    // Igual que el orden: una alerta desconocida se ignora en vez de tumbar la petición.
    alerta: esAlertaOperativa(q.alerta) ? q.alerta : undefined,
    // Solo se aceptan como 'yyyy-mm-dd': lo demás se ignora en vez de llegar a un cast de Postgres.
    creadoDesde: fecha(q.creadoDesde), creadoHasta: fecha(q.creadoHasta),
    aprobadoDesde: fecha(q.aprobadoDesde), aprobadoHasta: fecha(q.aprobadoHasta),
    // Épica #14782: filtros del lote para FLIT 2. Un valor fuera de forma se ignora, como los demás.
    asignadoDesde: fecha(q.asignadoDesde), asignadoHasta: fecha(q.asignadoHasta),
    asignadoDiasMin: diasDeQuery(q.asignadoDiasMin), asignadoDiasMax: diasDeQuery(q.asignadoDiasMax),
    lote: loteDeQuery(q.lote), listosLote: q.listosLote === '1' ? true : undefined,
    page: Number(q.page) || 1, pageSize: Number(q.pageSize) || 50,
  };
}
