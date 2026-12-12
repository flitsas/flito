// Épica #14911 — Piezas compartidas del selector y la ficha «Cliente 360»: la salud del cliente (punto + texto, el
// color nunca va solo: WCAG 1.4.1), el resumen de alertas en palabras y el ancho real de un contenedor.
import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import {
  COLOR_SALUD_CLIENTE_360, type ColorSaludCliente360, type ResumenAlertasCliente360, type SaludCliente360,
} from '@operaciones/shared-types';
import type { ChipTone } from '../../components/flit/StatusChip';
import { fmt } from '../../components/torre-cliente/piezas';

/** Ancho real del contenedor (la tira decide cuántas tarjetas caben; los SVG se dibujan a ese ancho). */
export function useAncho<T extends HTMLElement>(): [RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [ancho, setAncho] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    setAncho(el.clientWidth);
    const ro = new ResizeObserver(([e]) => setAncho(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, ancho];
}

const VAR_COLOR: Record<ColorSaludCliente360, string> = {
  verde: 'var(--color-success)', naranja: 'var(--color-warning)', rojo: 'var(--color-danger)', gris: 'var(--kit-gris)',
};

/** Texto de cada salud (UX §6.3). `sin_datos` y `desconocida` comparten el gris: el texto los distingue. */
export const TEXTO_SALUD: Record<SaludCliente360, string> = {
  verde: 'Al día', naranja: 'Requiere atención', rojo: 'Con alertas críticas', sin_datos: 'Sin datos en FLITO',
  desconocida: 'Alertas no disponibles',
};

export const TONO_SALUD: Record<SaludCliente360, ChipTone> = {
  verde: 'success', naranja: 'warning', rojo: 'danger', sin_datos: 'neutral', desconocida: 'neutral',
};

/** Punto de salud. Siempre va con texto (visible o para lector de pantalla). */
export function Punto({ salud }: { salud: SaludCliente360 }) {
  return (
    <span aria-hidden="true" className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
      style={{ background: VAR_COLOR[COLOR_SALUD_CLIENTE_360[salud]] }} />
  );
}

/** «{n} críticas, {m} atención» / «Al día» (UX §6.2), sobre las cuentas del resumen. */
export function resumenAlertas(r: ResumenAlertasCliente360): string {
  if (r.salud === 'sin_datos') return 'Sin trámites en FLITO';
  if (r.salud === 'desconocida') return 'Alertas no disponibles';
  if (r.total === 0) return 'Al día';
  const atencion = Math.max(0, r.total - r.criticas);
  const partes: string[] = [];
  if (r.criticas > 0) partes.push(`${fmt(r.criticas)} ${r.criticas === 1 ? 'crítica' : 'críticas'}`);
  if (atencion > 0) partes.push(`${fmt(atencion)} atención`);
  return partes.join(', ');
}

/** «{n} en curso hoy» / «Sin trámites en curso». */
export const textoEnCurso = (n: number): string => (n ? `${fmt(n)} en curso hoy` : 'Sin trámites en curso');

/** Foco visible del kit para los botones propios de la página. */
export const FOCO = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-action)]';
