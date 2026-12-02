// Épica #14821 (ADR-0054) — datos del bloque «Concesión» de la ficha del cliente.
//
// `GET /flito/jerarquia/companias/:id` entrega solo la concesión propia del cliente (RN-JER-8). El id es opaco y va en el
// path; no hay nada en la query. Un 404, un 500 o la red caída son el mismo estado «error»: la web nunca muestra el
// mensaje del API.

import { useCallback, useEffect, useState } from 'react';
import type { FichaConcesionDto } from '@operaciones/shared-types';
import { api } from '../../lib/api';

export const RUTA_JERARQUIA_COMPANIAS = '/flito/jerarquia/companias';

export const cargarFichaConcesion = (clienteId: number) =>
  api.get<FichaConcesionDto>(`${RUTA_JERARQUIA_COMPANIAS}/${clienteId}`);

export type EstadoConcesion =
  | { estado: 'cargando' }
  | { estado: 'error' }
  | { estado: 'ok'; ficha: FichaConcesionDto };

/**
 * Carga la ficha de concesión de un cliente: `cargando | error | ok`. Se pide al montar y de nuevo cuando cambia el
 * cliente o se llama a `recargar()`; la respuesta de un cliente anterior se descarta.
 */
export function useFichaConcesion(clienteId: number) {
  const [resultado, setResultado] = useState<EstadoConcesion>({ estado: 'cargando' });
  const [recarga, setRecarga] = useState(0);
  useEffect(() => {
    let vivo = true;
    setResultado({ estado: 'cargando' });
    cargarFichaConcesion(clienteId)
      .then((ficha) => { if (vivo) setResultado({ estado: 'ok', ficha }); })
      .catch(() => { if (vivo) setResultado({ estado: 'error' }); });
    return () => { vivo = false; };
  }, [clienteId, recarga]);
  return { ...resultado, recargar: useCallback(() => setRecarga((n) => n + 1), []) };
}
