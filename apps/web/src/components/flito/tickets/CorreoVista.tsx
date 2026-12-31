import type { TicketCorreoVistaDto } from '@operaciones/shared-types';
import { tenue } from './piezas';

/** El correo tal como lo arma el servidor, como texto plano: una copia escrita aquí terminaría diciendo otra cosa. */
export default function CorreoVista({ correo }: { correo: TicketCorreoVistaDto }) {
  const corte = correo.texto.lastIndexOf('\n\n');
  const [cuerpo, cierre] = corte > 0 ? [correo.texto.slice(0, corte), correo.texto.slice(corte + 2)] : [correo.texto, ''];
  return (
    <article aria-label={`Correo: ${correo.asunto}`}
      className="overflow-hidden rounded-[9px] border border-[color:var(--color-border)] bg-[var(--color-surface-elevated)] text-sm">
      <header className="border-b border-[color:var(--color-border)] px-4 py-2.5">
        <p className="m-0 break-words font-semibold">{correo.asunto}</p>
        <p className={`m-0 break-words text-xs ${tenue}`}>De Soporte de FLIT{correo.para && ` · Para ${correo.para}`}</p>
      </header>
      <div className="flex flex-col gap-3 px-4 py-3">
        <p className="m-0 whitespace-pre-line break-words">{cuerpo}</p>
        {cierre && <p className={`m-0 whitespace-pre-line border-t border-[color:var(--color-border)] pt-2.5 text-xs ${tenue}`}>{cierre}</p>}
      </div>
    </article>
  );
}
