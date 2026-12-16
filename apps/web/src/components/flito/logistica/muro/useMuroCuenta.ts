// Épica #15055, B2 (ADR-0064) — la lectura del muro: filtro, ventana y página van en el cuerpo y las resuelve el
// servidor. El último pedido manda: una respuesta vieja no pisa la de ahora. Al cambiar de vista no quedan filas de la
// anterior a la vista; la recarga silenciosa (tras agregar o quitar) las conserva y, si falla, lo dice.
import { useCallback, useEffect, useRef, useState } from 'react';
import { VENTANAS_MURO_DIAS, type FilaMuroCuentaDto, type FiltroMuroCuenta, type MuroCuentaDto, type VentanaMuroDias } from '@operaciones/shared-types';
import { ApiError } from '../../../../lib/api';
import { recogidaApi } from '../../../../lib/recogidaApi';

export interface VistaMuro { filtro: FiltroMuroCuenta; ventanaDias: VentanaMuroDias; pagina: number }
const INICIAL: VistaMuro = { filtro: 'todos', ventanaDias: VENTANAS_MURO_DIAS[0], pagina: 1 };

export const paginasDe = (d: MuroCuentaDto) => Math.max(1, Math.ceil(d.total / d.porPagina));

export function useMuroCuenta(onSinAcceso: () => void) {
  const [vista, setVista] = useState<VistaMuro>(INICIAL);
  const [fase, setFase] = useState<'cargando' | 'error' | 'ok'>('cargando');
  const [datos, setDatos] = useState<MuroCuentaDto | null>(null);
  /** Las pastillas no dependen del filtro: sus cifras siguen al cambiar de filtro o de página, no al cambiar de ventana. */
  const [cifras, setCifras] = useState<MuroCuentaDto['cifras'] | null>(null);
  const [desactualizado, setDesactualizado] = useState(false);
  const vistaRef = useRef(INICIAL);
  const pedido = useRef(0);
  const faseRef = useRef(fase);
  useEffect(() => { faseRef.current = fase; }, [fase]);
  const sinAcceso = useRef(onSinAcceso);
  useEffect(() => { sinAcceso.current = onSinAcceso; }, [onSinAcceso]);

  const pedir = useCallback(async (v: VistaMuro, silencioso: boolean) => {
    const id = ++pedido.current;
    if (!silencioso) { setFase('cargando'); setDatos(null); setDesactualizado(false); }
    try {
      let d = await recogidaApi.buscarMuroCuenta(v);
      // La página ya no existe (se vació al quitar o cambiaron los datos): se va a la última.
      if (id === pedido.current && d.filas.length === 0 && d.total > 0 && v.pagina > paginasDe(d)) {
        d = await recogidaApi.buscarMuroCuenta({ ...v, pagina: paginasDe(d) });
      }
      if (id !== pedido.current) return;
      const final = { ...v, pagina: d.pagina };
      vistaRef.current = final;
      setVista(final);
      setDatos(d); setCifras(d.cifras); setFase('ok'); setDesactualizado(false);
    } catch (e) {
      if (id !== pedido.current) return;
      if (e instanceof ApiError && e.status === 403) { sinAcceso.current(); return; }
      if (silencioso) { setDesactualizado(true); return; }
      setCifras(null);
      setFase('error');
    }
  }, []);

  useEffect(() => {
    void pedir(vistaRef.current, false);
    // Al salir de la etapa, lo que llegue tarde no cuenta.
    return () => { pedido.current += 1; };
  }, [pedir]);

  const cambiar = useCallback((cambio: Partial<VistaMuro>) => {
    const v = { ...vistaRef.current, pagina: 1, ...cambio };
    if (v.ventanaDias !== vistaRef.current.ventanaDias) setCifras(null);
    vistaRef.current = v;
    setVista(v);
    void pedir(v, false);
  }, [pedir]);

  const reintentar = useCallback(() => { void pedir(vistaRef.current, false); }, [pedir]);

  /** Tras agregar o quitar: la fila como la devolvió el servidor, ya, y la vista entera por detrás. */
  const aplicar = useCallback((fila?: FilaMuroCuentaDto) => {
    if (fila) setDatos((d) => d && { ...d, filas: d.filas.map((f) => (f.tramiteId === fila.tramiteId ? fila : f)) });
    // Con una lectura en curso o fallida no hay filas que conservar: se vuelve a pedir a la vista.
    void pedir(vistaRef.current, faseRef.current === 'ok');
  }, [pedir]);

  return { vista, fase, datos, cifras, desactualizado, cambiar, reintentar, aplicar };
}
