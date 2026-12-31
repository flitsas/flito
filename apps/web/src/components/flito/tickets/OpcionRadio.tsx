import type { ReactNode } from 'react';
import { tenue } from './piezas';

/** Opción de radio en tarjeta: el título y qué pasa si se elige. */
export default function OpcionRadio({ nombre, marcada, onElegir, titulo, detalle, extra }: {
  nombre: string; marcada: boolean; onElegir: () => void; titulo: string; detalle?: string; extra?: ReactNode;
}) {
  return (
    <label className={`flex cursor-pointer items-start gap-3 rounded-[9px] border px-3.5 py-2.5 transition-colors hover:bg-[var(--kit-hover)] has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--kit-azul)] ${marcada ? 'border-[color:var(--kit-azul)] bg-[var(--kit-hover)]' : 'border-[color:var(--color-border)]'}`}>
      <input type="radio" name={nombre} checked={marcada} onChange={onElegir} className="mt-1 h-4 w-4 shrink-0 accent-[var(--kit-azul)]" />
      <span className="min-w-0 flex-1">
        <strong className="block break-words text-sm font-semibold">{titulo}</strong>
        {detalle && <span className={`block text-[0.8125rem] ${tenue}`}>{detalle}</span>}
      </span>
      {extra}
    </label>
  );
}
