// «Seleccionar todos los del periodo» de «Mis trámites» (Épica #14682, ajuste del ZIP del 2026-12-17).
//
// Pide `POST /tramites/seleccion` con el periodo y la placa vigentes (token y placa solo en el body) y entrega las filas
// (hasta `ZIP_SOPORTES_MAX_REGISTROS`) a quien lo usa. Estados: ocupado, error con reintento y el aviso del resultado
// (truncado o vacío). Un pedido a la vez; cambiar el periodo o la placa lo cancela y limpia todo.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ZIP_SOPORTES_MAX_REGISTROS, type RangoFechasTorreCliente, type TramiteTorreCliente } from '@operaciones/shared-types';
import { mensajeErrorSeleccionTorreCliente, seleccionarTramitesTorreCliente } from '../../lib/torreClientePublica';
import { fmt } from './piezas';

export interface AvisoSeleccion { tono: 'info' | 'warn'; texto: string }

/** Copy del resultado: `null` = salió completo (solo se anuncia). Separado para que sea legible y fácil de probar. */
export function avisoDeSeleccion(total: number, marcadas: number, truncado: boolean, conPlaca: boolean): AvisoSeleccion | null {
  if (marcadas === 0) {
    return { tono: 'info', texto: conPlaca ? 'Ningún trámite de este periodo con esa placa tiene soportes para el ZIP.' : 'Ningún trámite de este periodo tiene soportes para el ZIP.' };
  }
  if (total > marcadas) {
    return { tono: 'info', texto: `Marcamos los primeros ${fmt(marcadas)} de ${fmt(total)} trámites con soportes. Descargue este ZIP y repita con otro periodo o con una placa.` };
  }
  if (truncado) {
    return { tono: 'info', texto: `Marcamos ${fmt(marcadas)} trámites con soportes, pero el periodo tiene más de los que pudimos revisar. Descargue este ZIP y repita con otro periodo o con una placa.` };
  }
  return null;
}

export function useSeleccionPeriodo({ token, rango, placa, alFilas, alEnlaceNoValido }: {
  token: string;
  rango: RangoFechasTorreCliente;
  placa: string;
  /** Las filas devueltas reemplazan la selección. No se llama con el resultado vacío. */
  alFilas: (filas: readonly TramiteTorreCliente[]) => void;
  alEnlaceNoValido: () => void;
}) {
  const [buscando, setBuscando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<AvisoSeleccion | null>(null);
  const [anuncio, setAnuncio] = useState('');
  const ctrlRef = useRef<AbortController | null>(null);

  const limpiar = useCallback(() => { setError(null); setAviso(null); setAnuncio(''); }, []);

  // Cambiar el periodo o la placa cancela el pedido en curso y borra el resultado: ya no habla de la lista vigente.
  useEffect(() => {
    ctrlRef.current?.abort();
    ctrlRef.current = null;
    setBuscando(false);
    limpiar();
  }, [rango.desde, rango.hasta, placa, limpiar]);
  useEffect(() => () => ctrlRef.current?.abort(), []);

  const seleccionar = useCallback(async () => {
    if (ctrlRef.current) return;
    const ctrl = new AbortController();
    ctrlRef.current = ctrl;
    limpiar();
    setBuscando(true);
    try {
      const r = await seleccionarTramitesTorreCliente({ token, desde: rango.desde, hasta: rango.hasta, ...(placa ? { placa } : {}) }, ctrl.signal);
      if (ctrl.signal.aborted) return;
      const filas = r.filas.slice(0, ZIP_SOPORTES_MAX_REGISTROS);
      const av = avisoDeSeleccion(r.total, filas.length, r.truncado, placa !== '');
      setAviso(av);
      if (filas.length > 0) {
        alFilas(filas);
        setAnuncio(`Marcamos ${fmt(filas.length)} ${filas.length === 1 ? 'trámite' : 'trámites'} con soportes del periodo.`);
      } else {
        setAnuncio(av?.texto ?? '');
      }
    } catch (e) {
      if (ctrl.signal.aborted) return;
      const m = mensajeErrorSeleccionTorreCliente(e);
      if (!m) return;
      if (m.tipo === 'enlace_no_valido') { alEnlaceNoValido(); return; }
      setError(m.mensaje);
    } finally {
      if (ctrlRef.current === ctrl) { ctrlRef.current = null; setBuscando(false); }
    }
  }, [token, rango.desde, rango.hasta, placa, alFilas, alEnlaceNoValido, limpiar]);

  return { buscando, error, aviso, anuncio, seleccionar, limpiar, cerrarAviso: () => setAviso(null) };
}
