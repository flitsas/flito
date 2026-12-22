// Bug #15217 — «Revisar uno tras otro»: cuál es el siguiente pendiente que necesita a una persona. Recorre lo que queda de la
// página, pide las siguientes y da la vuelta. Lo saltado se recuerda solo en memoria.
import { useRef } from 'react';
import type { ComprobanteListaDto, ListaComprobantesDto } from '@operaciones/shared-types';
import { agruparPorCarga } from '../../../lib/comprobantes';
import { necesitaAyuda } from '../../../lib/comprobantesResolucion';

export function useRevision({ orden, quedan, pagina, listar, onPagina }: {
  /** Los comprobantes de la página en el orden en que se ven. */
  orden: readonly ComprobanteListaDto[];
  /** `resumen.ayuda`: de todo el filtro, no de la página. */
  quedan: number;
  pagina: number;
  listar: (pagina: number) => Promise<ListaComprobantesDto>;
  onPagina: (pagina: number) => void;
}) {
  const saltados = useRef(new Set<string>());
  const resueltos = useRef(new Set<string>());
  const porVer = (c: ComprobanteListaDto) => necesitaAyuda(c) && !saltados.current.has(c.id) && !resueltos.current.has(c.id);

  /** `restantes` = cuántos necesitan ayuda sin contar el que se acaba de resolver. `null` = no hay más sin saltar. */
  const siguiente = async (actual: string | null, restantes: number): Promise<ComprobanteListaDto | null> => {
    const local = orden.slice(actual ? orden.findIndex((c) => c.id === actual) + 1 : 0).find(porVer);
    if (local) return local;
    if (restantes <= saltados.current.size) return null;
    // La página actual se vuelve a pedir primero: al resolver, las filas de la siguiente se corren hacia ella.
    let total = pagina;
    for (let n = 0, pg = pagina; n < total; n += 1, pg = pg >= total ? 1 : pg + 1) {
      const d = await listar(pg);
      total = Math.max(1, Math.ceil(d.total / d.pageSize));
      const c = agruparPorCarga(d.items).flatMap((g) => g.filas).find(porVer);
      if (c) { if (pg !== pagina) onPagina(pg); return c; }
    }
    return null;
  };

  return {
    siguiente,
    /** Si ya se saltó todo lo que queda, se empieza de nuevo. */
    primero: () => { if (saltados.current.size >= quedan) saltados.current.clear(); return siguiente(null, quedan); },
    saltar: (id: string) => { saltados.current.add(id); },
    resuelto: (id: string) => { resueltos.current.add(id); saltados.current.delete(id); },
    olvidar: (id: string) => { resueltos.current.delete(id); saltados.current.delete(id); },
  };
}
