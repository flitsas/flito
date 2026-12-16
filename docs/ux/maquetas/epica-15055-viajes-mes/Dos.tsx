// SOLO MAQUETA — `DosLineas` del kit de Logística alinea la segunda línea a la izquierda también en las tarjetas del móvil, donde
// el valor va a la derecha. Esta variante la lleva al mismo lado (en código: pasar `DosLineas` a esta alineación).
import { TINTA_2 } from '@/components/flito/logistica/hoy/piezasHoy';

export function Dos({ arriba, abajo }: { arriba: React.ReactNode; abajo: React.ReactNode }) {
  return (
    <span className="flex min-w-0 flex-col items-end text-right lg:items-start lg:text-left">
      <span>{arriba}</span>
      <span className={`text-xs ${TINTA_2}`}>{abajo}</span>
    </span>
  );
}
