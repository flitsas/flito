// Búsqueda del «Historial» por placa (Épica #15021, bloque 5; spec §7.5, delta §9.2). El estado vive en el cascarón
// de la consola: el resultado sigue al cambiar de etapa y se pierde al recargar. La placa va en el CUERPO del POST y en
// memoria: nunca en la URL, el almacenamiento local, los logs ni la consola (regla 14).
import { useCallback, useEffect, useRef, useState } from 'react';
import { RE_PLACA_LOGISTICA, normalizarPlacaLogistica, type HistorialPlacaRespuesta } from '@operaciones/shared-types';
import { ApiError } from '../../../../lib/api';
import { historialLogisticaApi } from '../../../../lib/historialLogisticaApi';

export type FaseHistorial = 'inicial' | 'cargando' | 'error' | 'vacio' | 'resultado';

export const ERROR_PLACA_VACIA = 'Escriba la placa del vehículo.';
// Delta §9.2 (copy de `adiris`): «use solo letras y números» no cubría el largo.
export const ERROR_PLACA_FORMATO = 'Revise la placa: use de 5 a 7 letras y números.';
export const AVISO_LIMITE = 'Hizo muchas búsquedas seguidas. Espere un minuto e intente de nuevo.';

export function useHistorialPlaca(onSinAcceso: () => void) {
  const [placa, setPlaca] = useState('');
  const [errorCampo, setErrorCampo] = useState<string | null>(null);
  const [limite, setLimite] = useState(false);
  const [fase, setFase] = useState<FaseHistorial>('inicial');
  const [buscada, setBuscada] = useState('');
  const [resultado, setResultado] = useState<HistorialPlacaRespuesta | null>(null);
  // Cuántas búsquedas terminaron: el resultado mueve el foco a su título una vez por búsqueda.
  const [busquedas, setBusquedas] = useState(0);
  const pedido = useRef(0);
  const sinAcceso = useRef(onSinAcceso);
  useEffect(() => { sinAcceso.current = onSinAcceso; }, [onSinAcceso]);

  const buscar = useCallback((valor: string): boolean => {
    const limpia = normalizarPlacaLogistica(valor);
    setPlaca(limpia);
    if (!limpia) { setErrorCampo(ERROR_PLACA_VACIA); return false; }
    if (!RE_PLACA_LOGISTICA.test(limpia)) { setErrorCampo(ERROR_PLACA_FORMATO); return false; }
    setErrorCampo(null);
    setLimite(false);
    setBuscada(limpia);
    setFase('cargando');
    const id = ++pedido.current;
    historialLogisticaApi.buscar(limpia)
      .then((r) => {
        if (id !== pedido.current) return;
        setResultado(r);
        setFase(r.tramites.length > 0 ? 'resultado' : 'vacio');
        setBusquedas((n) => n + 1);
      })
      .catch((e: unknown) => {
        if (id !== pedido.current) return;
        setResultado(null);
        const status = e instanceof ApiError ? e.status : 0;
        if (status === 400) { setErrorCampo(ERROR_PLACA_FORMATO); setFase('inicial'); return; }
        if (status === 429) { setLimite(true); setFase('inicial'); return; }
        if (status === 403) { setFase('inicial'); sinAcceso.current(); return; }
        setFase('error');
      });
    return true;
  }, []);

  const limpiar = useCallback(() => {
    pedido.current += 1;
    setPlaca(''); setBuscada(''); setResultado(null); setErrorCampo(null); setLimite(false); setFase('inicial');
  }, []);

  const cambiarPlaca = useCallback((v: string) => {
    setPlaca(v);
    setErrorCampo(null);
  }, []);

  return { placa, cambiarPlaca, errorCampo, limite, fase, buscada, resultado, busquedas, buscar, limpiar };
}

export type HistorialPlaca = ReturnType<typeof useHistorialPlaca>;
