// FLITO kit — Migas de una carpeta DENTRO de un panel (Épica #15149, UX slim §3.2). Mismo aspecto que la miga de la
// cabecera (reutiliza `.miga` / `.miga__actual`), pero no es navegación de página: no antepone «Inicio», los tramos son
// botones (cambian la ubicación dentro de la vista, no la URL) y el actual lleva `aria-current="location"`.
// En teléfono (<640 px), con más de 2 tramos, el medio se colapsa en «…»; ese botón despliega la ruta entera.
import { forwardRef, Fragment, useEffect, useRef, useState } from 'react';

export interface TramoMigaCarpeta { id: string; nombre: string }

interface Props {
  /** Primero la raíz; el último es la carpeta actual. */
  tramos: ReadonlyArray<TramoMigaCarpeta>;
  /** Índice del tramo pulsado (nunca el actual). */
  onPaso: (indice: number) => void;
  /** Mientras se procesa un lote no se cambia de carpeta. */
  deshabilitado?: boolean;
  ariaLabel?: string;
}

/** El `ref` apunta al tramo actual (`tabIndex=-1`): quien navega le pasa el foco al llegar a la carpeta. */
const MigaCarpeta = forwardRef<HTMLSpanElement, Props>(function MigaCarpeta(
  { tramos, onPaso, deshabilitado = false, ariaLabel = 'Ruta de la carpeta' },
  refActual,
) {
  const [expandida, setExpandida] = useState(false);
  const listaRef = useRef<HTMLOListElement>(null);
  const ultimo = tramos.length - 1;
  const colapsable = tramos.length > 2;
  const claveActual = tramos[ultimo]?.id ?? '';

  // Otra carpeta: la ruta vuelve a colapsarse en el teléfono.
  useEffect(() => { setExpandida(false); }, [claveActual]);

  const desplegar = () => {
    setExpandida(true);
    // El «…» desaparece: el foco pasa al primer tramo que se acaba de mostrar, no se pierde en el documento.
    requestAnimationFrame(() => listaRef.current?.querySelectorAll<HTMLButtonElement>('li[data-medio] button')[0]?.focus());
  };

  return (
    <nav aria-label={ariaLabel} className="min-w-0">
      <ol ref={listaRef} className="miga miga--carpeta">
        {tramos.map((t, i) => {
          const medio = colapsable && i > 0 && i < ultimo;
          return (
            <Fragment key={`${t.id}-${i}`}>
              {i === 1 && colapsable && !expandida && (
                <li className="sm:hidden">
                  <i aria-hidden="true">›</i>
                  <button type="button" className="flit-focus" aria-label="Mostrar la ruta completa" aria-expanded={false} onClick={desplegar}>…</button>
                </li>
              )}
              <li data-medio={medio || undefined} className={medio && !expandida ? 'max-sm:hidden' : undefined}>
                {i > 0 && <i aria-hidden="true">›</i>}
                {i === ultimo ? (
                  <span ref={refActual} className="miga__actual flit-focus" aria-current="location" tabIndex={-1}>{t.nombre}</span>
                ) : (
                  <button type="button" className="flit-focus" disabled={deshabilitado} onClick={() => onPaso(i)}>{t.nombre}</button>
                )}
              </li>
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
});

export default MigaCarpeta;
