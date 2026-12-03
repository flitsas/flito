// FLITO — Avance de los arranques por lotes de un organismo o una compañía (Épica #14713, D-3).
// GET /flito/parametrizacion/organismos/:codigo/reconciliaciones | /companias/:id/reconciliaciones: en curso +
// último terminal por concepto. Sondea cada 3 s mientras haya uno `en_curso` y se detiene al terminar o al desmontar.

import { useCallback, useEffect, useState } from 'react';
import type { ArranqueReconciliacion } from '@operaciones/shared-types';
import { api, ApiError } from '../../lib/api';

export const SONDEO_ARRANQUES_MS = 3_000;
const ERROR_ARRANQUES = 'No se pudo consultar el avance del arranque.';

export type AmbitoReconciliacion = { organismo: string } | { compania: number };

export interface EstadoArranques {
  data: ArranqueReconciliacion[] | null;
  error: string | null;
  cargando: boolean;
  recargar: () => void;
}

export function useArranquesReconciliacion(ambito: AmbitoReconciliacion): EstadoArranques {
  const ruta = 'organismo' in ambito
    ? `/flito/parametrizacion/organismos/${encodeURIComponent(ambito.organismo)}/reconciliaciones`
    : `/flito/parametrizacion/companias/${encodeURIComponent(String(ambito.compania))}/reconciliaciones`;
  const [data, setData] = useState<ArranqueReconciliacion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let vivo = true;
    let temporizador: ReturnType<typeof setTimeout> | undefined;
    const consultar = async () => {
      try {
        const lista = await api.get<ArranqueReconciliacion[]>(ruta);
        if (!vivo) return;
        setData(Array.isArray(lista) ? lista : []);
        setError(null);
        if (Array.isArray(lista) && lista.some((a) => a.estado === 'en_curso')) {
          temporizador = setTimeout(() => { void consultar(); }, SONDEO_ARRANQUES_MS);
        }
      } catch (e) {
        if (!vivo) return;
        // Sin el permiso de lectura del ámbito no hay avance que mostrar: es vacío, no un error.
        if (e instanceof ApiError && e.status === 403) { setData([]); setError(null); return; }
        setError(ERROR_ARRANQUES);
      }
    };
    void consultar();
    return () => { vivo = false; if (temporizador) clearTimeout(temporizador); };
  }, [ruta, nonce]);

  const recargar = useCallback(() => { setError(null); setNonce((n) => n + 1); }, []);
  return { data, error, cargando: data === null && error === null, recargar };
}
