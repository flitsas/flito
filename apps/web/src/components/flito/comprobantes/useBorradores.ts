// Bug #15217 — lo escrito en cada pendiente. Sobrevive a filtrar, paginar y abrir el detalle, pero SOLO en memoria.
import { useCallback, useState } from 'react';
import type { ComprobanteListaDto } from '@operaciones/shared-types';
import { borradorInicial, type Borrador } from '../../../lib/comprobantesResolucion';

export type CambioBorrador = Partial<Borrador> | ((b: Borrador) => Partial<Borrador>);
export type PonerBorrador = (c: ComprobanteListaDto, cambio: CambioBorrador) => void;

export function useBorradores() {
  const [mapa, setMapa] = useState<Record<string, Borrador>>({});
  const de = useCallback((c: ComprobanteListaDto): Borrador => mapa[c.id] ?? borradorInicial(c), [mapa]);
  const tiene = useCallback((id: string) => id in mapa, [mapa]);
  const poner = useCallback<PonerBorrador>((c, cambio) => setMapa((prev) => {
    const b = prev[c.id] ?? borradorInicial(c);
    return { ...prev, [c.id]: { ...b, ...(typeof cambio === 'function' ? cambio(b) : cambio) } };
  }), []);
  const quitar = useCallback((id: string) => setMapa((prev) => {
    if (!(id in prev)) return prev;
    const resto = { ...prev };
    delete resto[id];
    return resto;
  }), []);
  return { de, tiene, poner, quitar };
}
