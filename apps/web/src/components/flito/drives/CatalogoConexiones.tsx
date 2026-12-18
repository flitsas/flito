// Épica #15149 (UX §2.6) — Catálogo de conexiones: lista seleccionable (listbox). Teclas ↑↓ mueven el foco, Enter o espacio
// eligen; clic elige. Solo lo que decide «abro esta»: organismo, proveedor, estado y modo automático (nada de IDs ni secretos).
import { useRef, type KeyboardEvent } from 'react';
import type { DriveConexionDto } from '@operaciones/shared-types';
import StatusChip from '../../flit/StatusChip';
import {
  ETIQUETA_ESTADO, ETIQUETA_PROVEEDOR_CORTA, TONO_ESTADO, ciudadOrganismo, nombreOrganismo, resumenAutomatico,
} from '../../../lib/drivesSecretarias';

export default function CatalogoConexiones({ conexiones, seleccionadaId, onElegir }: {
  conexiones: DriveConexionDto[]; seleccionadaId: string | null; onElegir: (id: string) => void;
}) {
  const refs = useRef<Array<HTMLLIElement | null>>([]);
  // Un solo tabstop: la elegida, o la primera si no hay elección.
  const destino = seleccionadaId && conexiones.some((c) => c.id === seleccionadaId) ? seleccionadaId : conexiones[0]?.id;

  const alTeclear = (e: KeyboardEvent<HTMLLIElement>, i: number, id: string) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = conexiones.length;
      refs.current[(i + (e.key === 'ArrowDown' ? 1 : n - 1)) % n]?.focus();
    } else if (e.key === 'Home') { e.preventDefault(); refs.current[0]?.focus(); }
    else if (e.key === 'End') { e.preventDefault(); refs.current[conexiones.length - 1]?.focus(); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onElegir(id); }
  };

  return (
    <ul role="listbox" aria-label="Conexiones" className="m-0 flex list-none flex-col gap-2 p-0" data-testid="catalogo-conexiones">
      {conexiones.map((c, i) => {
        const elegida = c.id === seleccionadaId;
        const ciudad = ciudadOrganismo(c.organismoCodigo);
        return (
          <li key={c.id} role="option" aria-selected={elegida} tabIndex={c.id === destino ? 0 : -1}
            ref={(el) => { refs.current[i] = el; }}
            onClick={() => onElegir(c.id)} onKeyDown={(e) => alTeclear(e, i, c.id)}
            className="flit-focus cursor-pointer rounded-[9px] border p-3 transition-colors hover:bg-[var(--kit-hover)]"
            style={{
              borderColor: elegida ? 'var(--kit-azul)' : 'var(--color-border)',
              background: elegida ? 'var(--kit-hover)' : 'var(--color-surface-elevated)',
            }}>
            <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
              <div className="min-w-0">
                <p className="m-0 break-words text-sm font-semibold" style={{ color: 'var(--color-text-primary)' }}>{c.etiqueta}</p>
                <p className="m-0 text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                  {nombreOrganismo(c.organismoCodigo)}{ciudad && ` · ${ciudad}`} · {c.organismoCodigo}
                </p>
              </div>
              <StatusChip tone={TONO_ESTADO[c.estado]}>{ETIQUETA_ESTADO[c.estado]}</StatusChip>
            </div>
            <p className="m-0 mt-1 text-xs" style={{ color: 'var(--color-text-secondary)' }}>
              {ETIQUETA_PROVEEDOR_CORTA[c.proveedor]} · {resumenAutomatico(c)}
            </p>
          </li>
        );
      })}
    </ul>
  );
}
