// Épica #15147 — Aviso con acción para Outlook: la acción va DEBAJO del texto en móvil y a su derecha desde `sm`
// (con la acción como hermana del texto, `InlineAlert` la deja en una columna de ~90 px y el mensaje se parte).
import type { ReactNode } from 'react';
import InlineAlert, { type TonoAviso } from '../../flit/InlineAlert';

export default function AvisoOutlook({ tono, titulo, children, accion }: {
  tono: TonoAviso; titulo: string; children?: ReactNode; accion?: ReactNode;
}) {
  return (
    <InlineAlert tono={tono}>
      <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <div className="min-w-0">
          <p className="m-0 font-semibold">{titulo}</p>
          {children && <div className="mt-0.5">{children}</div>}
        </div>
        {accion && <div className="shrink-0">{accion}</div>}
      </div>
    </InlineAlert>
  );
}
