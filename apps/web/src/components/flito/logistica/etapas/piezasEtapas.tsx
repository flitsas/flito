// Piezas de la consola por etapas (Épica #15021, bloque 5; spec §6.1 y §6.3). `CabeceraEtapa` tiene la MISMA firma que
// la de `piezasTramos.tsx` de B3U-b (`{ titulo, linea }`): al rebasar sobre B3U-b queda una sola y esta se borra.
import type { ReactNode, Ref } from 'react';
import { Link } from 'react-router-dom';
import { FlitCard } from '../../../flit/flitPageKit';
import { Icono } from '../../../flit/kit/Icono';

const TINTA_1 = 'text-[color:var(--color-text-primary)]';
const TINTA_2 = 'text-[color:var(--color-text-secondary)]';

/** Cada etapa abre con una `FlitCard`: un h2 con su nombre y una línea que dice qué hay en ella (spec §6.1). */
export function CabeceraEtapa({ titulo, linea }: { titulo: string; linea: ReactNode }) {
  return (
    <FlitCard>
      <h2 className={`m-0 text-lg font-semibold ${TINTA_1}`}>{titulo}</h2>
      <p className={`mb-0 mt-1.5 max-w-[80ch] text-sm ${TINTA_2}`}>{linea}</p>
    </FlitCard>
  );
}

/**
 * Cabecera de una sub-vista (spec §6.3 y §7.1): «← Volver a {etapa}», el antetítulo opcional («CONFIGURACIÓN»), el h2 y
 * su línea. El enlace de vuelta es navegación (un `<Link>`), con el alto táctil de 44 px en teléfono.
 */
export function CabeceraSubvista({ volver, antetitulo, titulo, linea, tituloRef }: {
  volver: { texto: string; ruta: string } | null;
  antetitulo?: string;
  titulo: string;
  linea: ReactNode;
  tituloRef?: Ref<HTMLHeadingElement>;
}) {
  return (
    <FlitCard>
      {volver && (
        <Link to={volver.ruta} className="enlace-btn mb-2 inline-flex items-center gap-1 text-sm max-sm:min-h-11">
          <Icono nombre="izquierda" size={14} /> {volver.texto}
        </Link>
      )}
      {antetitulo && <p className={`mx-0 mb-0 mt-0 text-xs font-bold uppercase tracking-wide ${TINTA_2}`}>{antetitulo}</p>}
      <h2 ref={tituloRef} tabIndex={tituloRef ? -1 : undefined} className={`m-0 ${antetitulo ? 'mt-1 ' : ''}text-lg font-semibold ${TINTA_1}`}>{titulo}</h2>
      <p className={`mb-0 mt-1.5 max-w-[80ch] text-sm ${TINTA_2}`}>{linea}</p>
    </FlitCard>
  );
}
