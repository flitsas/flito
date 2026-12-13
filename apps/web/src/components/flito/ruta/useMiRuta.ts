// FLITO Logística — Mi ruta · la ruta del mensajero en memoria (Épica #15021, bloque 2). Carga `GET /mi-ruta`, la guarda en
// el celular tras cada 200 (P8, solo la propia: nunca con `operaAjenas`) y, si la lectura falla por red, muestra la guardada
// de hoy con su hora. Una recarga que falla con la ruta ya en pantalla no la borra: el mensajero sigue trabajando.

import { useCallback, useRef, useState } from 'react';
import type { ExtraParadaDto, ItemParadaDto, MiRutaDto } from '@operaciones/shared-types';
import { api, ApiError } from '../../../lib/api';
import { borrarRutaGuardada, guardarRutaEnCelular, leerRutaGuardada } from '../../../lib/offlineQueue';

export type CargaRuta = 'cargando' | 'ok' | 'error' | 'sin_acceso';

export interface MiRutaEnPantalla {
  ruta: MiRutaDto | null;
  carga: CargaRuta;
  /** `generadoEn` de la ruta guardada en el celular, si es la que se ve (sin señal). */
  guardadaDe: string | null;
  cargar: () => Promise<void>;
  /** La respuesta de marcar (o la marca optimista) reemplaza al documento en su parada. */
  ponerItem: (otId: string, item: ItemParadaDto) => void;
  /** El extra recién agregado, mientras llega la recarga: la fila aparece y recibe el foco en el acto. */
  ponerExtra: (otId: string, extra: ExtraParadaDto, item: ItemParadaDto | null) => void;
  quitarParada: (otId: string) => void;
}

/**
 * La ruta con sus listas siempre presentes. Una lectura a la que le falte alguna (un API anterior al bloque 2 solo trae
 * `entregas`) no rompe la pantalla; una que ni siquiera es un objeto es un error de lectura.
 */
function conForma(r: Partial<MiRutaDto> | null | undefined): MiRutaDto {
  if (!r || typeof r !== 'object') throw new Error('forma');
  return {
    ...r,
    generadoEn: typeof r.generadoEn === 'string' ? r.generadoEn : new Date().toISOString(),
    paradas: Array.isArray(r.paradas) ? r.paradas : [],
    entregas: Array.isArray(r.entregas) ? r.entregas : [],
    motivosLlegada: Array.isArray(r.motivosLlegada) ? r.motivosLlegada : [],
  };
}

export function useMiRuta(userId: number | null, operaAjenas: boolean): MiRutaEnPantalla {
  const [ruta, setRuta] = useState<MiRutaDto | null>(null);
  const [carga, setCarga] = useState<CargaRuta>('cargando');
  const [guardadaDe, setGuardadaDe] = useState<string | null>(null);
  const pedido = useRef(0);
  const enPantalla = useRef(false);

  const cargar = useCallback(async () => {
    const n = ++pedido.current;
    if (!enPantalla.current) setCarga('cargando');
    try {
      const r = conForma(await api.get<Partial<MiRutaDto>>('/flito/logistica/mi-ruta'));
      if (n !== pedido.current) return;
      enPantalla.current = true;
      setRuta(r);
      setGuardadaDe(null);
      setCarga('ok');
      // P8: la ruta propia se guarda en el celular; quien ve paradas de otros no deja nada en su equipo.
      const ajenas = operaAjenas || r.paradas.some((p) => p.mensajero.id !== userId);
      if (userId === null) return;
      (ajenas ? borrarRutaGuardada() : guardarRutaEnCelular(userId, r)).catch(() => { /* sin IndexedDB: no se guarda */ });
    } catch (e) {
      if (n !== pedido.current || enPantalla.current) return;
      // Solo ante un fallo de red (nunca un 4xx) se lee la guardada, si es de este usuario y de hoy.
      if (e instanceof ApiError && e.status === 0 && userId !== null) {
        const guardada = await leerRutaGuardada(userId).catch(() => null);
        if (n !== pedido.current) return;
        if (guardada) {
          enPantalla.current = true;
          setRuta({ ...guardada, entregas: [] });
          setGuardadaDe(guardada.generadoEn);
          setCarga('ok');
          return;
        }
      }
      setCarga(e instanceof ApiError && e.status === 403 ? 'sin_acceso' : 'error');
    }
  }, [userId, operaAjenas]);

  const cambiarParada = useCallback((otId: string, cambio: (p: MiRutaDto['paradas'][number]) => MiRutaDto['paradas'][number]) => {
    setRuta((r) => (r ? { ...r, paradas: r.paradas.map((p) => (p.otId === otId ? cambio(p) : p)) } : r));
  }, []);

  const ponerItem = useCallback((otId: string, item: ItemParadaDto) => {
    cambiarParada(otId, (p) => ({ ...p, documentos: p.documentos.map((d) => (d.itemId === item.itemId ? item : d)) }));
  }, [cambiarParada]);

  const ponerExtra = useCallback((otId: string, extra: ExtraParadaDto, item: ItemParadaDto | null) => {
    cambiarParada(otId, (p) => ({
      ...p,
      documentos: item && !p.documentos.some((d) => d.itemId === item.itemId) ? [...p.documentos, item] : p.documentos,
      extras: [...p.extras, extra],
    }));
  }, [cambiarParada]);

  const quitarParada = useCallback((otId: string) => {
    setRuta((r) => (r ? { ...r, paradas: r.paradas.filter((p) => p.otId !== otId) } : r));
  }, []);

  return { ruta, carga, guardadaDe, cargar, ponerItem, ponerExtra, quitarParada };
}
