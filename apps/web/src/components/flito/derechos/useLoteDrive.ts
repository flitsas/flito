// Estado del «Procesar todo»: se consulta al entrar y cada 5 s mientras está en curso. Vive en el
// servidor, así que sobrevive a cambiar de pantalla y recargar.

import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../../lib/api';
import { URL_DRIVE, type EstadoLote } from './tipos';

const CADA_MS = 5_000;

export function useLoteDrive(habilitado: boolean) {
  const [lote, setLote] = useState<EstadoLote | null>(null);
  const [errorLote, setErrorLote] = useState(false);
  const [vez, setVez] = useState(0);
  const enCurso = useRef(false);

  useEffect(() => {
    if (!habilitado) return;
    let vivo = true;
    let reloj: number | undefined;
    const consultar = () => {
      api.get<EstadoLote>(`${URL_DRIVE}/lote`)
        .then((l) => {
          if (!vivo) return;
          enCurso.current = l.estado === 'en_curso';
          setLote(l); setErrorLote(false);
          if (enCurso.current) reloj = window.setTimeout(consultar, CADA_MS);
        })
        .catch(() => {
          if (!vivo) return;
          setErrorLote(true);
          // Un corte pasajero con el proceso andando no puede dejar la pantalla congelada.
          if (enCurso.current) reloj = window.setTimeout(consultar, CADA_MS);
        });
    };
    consultar();
    return () => { vivo = false; window.clearTimeout(reloj); };
  }, [habilitado, vez]);

  const reconsultar = useCallback(() => setVez((v) => v + 1), []);
  /** Tras iniciar o detener: pinta la respuesta ya y reanuda la consulta periódica. */
  const fijarLote = useCallback((l: EstadoLote) => {
    enCurso.current = l.estado === 'en_curso';
    setLote(l); setErrorLote(false); setVez((v) => v + 1);
  }, []);

  return { lote, errorLote, reconsultar, fijarLote };
}
