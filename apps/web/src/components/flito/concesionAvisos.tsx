// FLITO — Avisos del filtro «Concesión» (Épica 14821, bloque FRONTEND).
//
// · AvisoConcesiones: estado de error de las facetas. Es aviso de página con reintento, nunca toast (regla 16).
//   El filtro se oculta mientras no hay opciones y el resto de la barra sigue usable.
// · VacioConcesion: el vacío cuando hay concesiones puestas. Copy de la spec y botón «Limpiar filtros».
import { claseBoton } from '../flit/GradientButton';
import type { OpcionFiltro } from '../flit/ThFiltroMulti';
import { textoConcesion } from './concesionFiltro';

export function AvisoConcesiones({ onReintentar }: { onReintentar: () => void }) {
  return (
    <div role="status" className="mb-3 flex flex-wrap items-center gap-3 rounded-[10px] border p-3 text-sm"
      style={{ borderColor: 'var(--color-border-control)', color: 'var(--color-text-primary)' }}>
      <span>No pudimos cargar las concesiones. Los demás filtros siguen disponibles.</span>
      <button type="button" className={claseBoton('secondary', 'sm')} onClick={onReintentar}>Reintentar</button>
    </div>
  );
}

export function VacioConcesion({ seleccion, opciones, onLimpiar }: {
  seleccion: string[];
  opciones: OpcionFiltro[];
  onLimpiar: () => void;
}) {
  return (
    <>
      <p>Ninguna fila coincide con «Concesión: {textoConcesion(seleccion, opciones)}»</p>
      <button type="button" className={`${claseBoton('secondary', 'sm')} mt-3`} onClick={onLimpiar}>Limpiar filtros</button>
    </>
  );
}
