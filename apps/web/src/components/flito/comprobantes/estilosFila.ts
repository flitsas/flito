// Bug #15217 — clases de la fila de Comprobantes (UX «Medidas»: campos de 40 px, texto esencial a 14 px).
import { flitInp } from '../../flit/flitPageKit';

/** Primera línea de cada celda a la altura de los campos: placa, concepto, valor y botones quedan alineados. */
export const LINEA = 'flex min-h-10 items-center';
export const CAMPO_FILA = `${flitInp} h-10 !py-0`;
export const TINTA = { color: 'var(--color-text-primary)' } as const;
export const SUAVE = { color: 'var(--color-text-secondary)' } as const;
export const SUGERIDO = 'flit-focus inline-flex min-h-8 items-center whitespace-nowrap rounded-[9px] border px-1.5 text-[0.8125rem] font-semibold transition-colors hover:bg-[var(--kit-hover)]';
export const COLOR_SUGERIDO = { borderColor: 'var(--color-border-control)', color: 'var(--color-action)' } as const;
