// FLITO — «Entregas a FLIT 2» (Épica #14782, PR3; UX `docs/ux/epica-14782-modulo-entregas-flit2.md`): estado de los
// filtros y de la página de la tabla «Listos para entregar».
//
// Cuatro filtros (Empresa gestora, Concesión, Tránsito, Antigüedad en Asignado), sin buscador y con orden fijo (lo más
// antiguo primero). La query sale de la misma `queryTramites` que la bandeja, con `listosLote=1`: el servidor aplica la
// regla de elegibilidad del lote. Nada se serializa en la URL de la página (AGENTS.md §14). Cambiar un filtro vuelve a
// la página 1; la tabla limpia la selección al cambiar `clave` o `page`.
import { useEffect, useState } from 'react';
import { queryTramites } from '../tramites/useNovedadesTramites';

export const PAGINA_LISTOS = 50;
const SIN_RANGO = { desde: '', hasta: '' };

export function useFiltrosListos() {
  const [empresas, setEmpresas] = useState<string[]>([]); // NITs de clientes FLITO
  const [concesiones, setConcesiones] = useState<string[]>([]); // cabezas + token «Sin concesión» (Épica 14821)
  const [transitos, setTransitos] = useState<string[]>([]);
  const [dias, setDias] = useState(''); // «min-max» en días cumplidos en Asignado
  const [page, setPage] = useState(1);

  const query = (p: number, pageSize: number) => queryTramites({
    buscar: '', estados: [], transitos, ciudades: [], empresas, concesiones, soat: [], impuesto: [], autogestion: '', fuente: '',
    orden: 'antiguos', alerta: '', creado: SIN_RANGO, aprobado: SIN_RANGO, asignadoDias: dias, listosLote: true,
  }, p, pageSize);
  /** Clave estable de los filtros (sin página). */
  const clave = query(1, 1).toString();
  useEffect(() => { setPage(1); }, [clave]);

  const hayFiltros = empresas.length + concesiones.length + transitos.length > 0 || dias !== '';
  const limpiar = () => { setEmpresas([]); setConcesiones([]); setTransitos([]); setDias(''); };
  /** Los filtros vigentes como objeto, para generar «con los N listos» (modo `filtro`: viajan en el BODY, nunca en la URL). */
  const filtrosLote = (): Record<string, string> => {
    const q = query(1, 1); q.delete('page'); q.delete('pageSize');
    return Object.fromEntries(q.entries());
  };

  return {
    empresas, setEmpresas, concesiones, setConcesiones, transitos, setTransitos, dias, setDias,
    page, setPage, hayFiltros, limpiar, clave, query, filtrosLote,
  };
}

export type EstadoFiltrosListos = ReturnType<typeof useFiltrosListos>;
