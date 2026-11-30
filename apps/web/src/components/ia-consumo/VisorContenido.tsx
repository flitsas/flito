// Épica #14548, bloque C2 (C2-02) — Visor del contenido de una llamada (spec UX Pantalla 4, `FlitModal full`).
// El texto va como NODOS DE TEXTO (`whitespace-pre-wrap`): nunca HTML interpretado, resaltado ni markdown.
// No hay «Copiar» (copiar datos personales al portapapeles es una fuga que la auditoría no ve). El texto vive solo en
// el estado de quien abre el visor y se borra al cerrarlo: verlo otra vez exige un motivo nuevo.
import type { RefObject } from 'react';
import type { IaContenidoRespuesta, IaRegistroDetalle } from '@operaciones/shared-types';
import FlitModal from '../flit/FlitModal';
import GradientButton from '../flit/GradientButton';
import InlineAlert from '../flit/InlineAlert';
import { fechaHora, tamano } from '../../lib/ia-consumo';

function Bloque({ titulo, bytes, texto, vacio }: { titulo: string; bytes: number | null; texto: string | null; vacio: string }) {
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <h3 className="m-0 text-sm font-semibold">
        {titulo} <span className="font-normal" style={{ color: 'var(--color-text-secondary)' }}>({tamano(bytes)})</span>
      </h3>
      {texto === null ? (
        <p className="m-0 text-sm" style={{ color: 'var(--color-text-secondary)' }}>{vacio}</p>
      ) : (
        <div role="region" aria-label={titulo} tabIndex={0}
          className="flit-focus whitespace-pre-wrap break-words rounded-[9px] p-3 font-mono text-[0.8125rem] lg:max-h-[55vh] lg:overflow-y-auto"
          style={{ background: 'var(--kit-hover)', color: 'var(--color-text-primary)' }}>
          {texto}
        </div>
      )}
    </section>
  );
}

export default function VisorContenido({ detalle, contenido, onCerrar, restoreFocusRef }: {
  detalle: IaRegistroDetalle;
  contenido: IaContenidoRespuesta;
  onCerrar: () => void;
  restoreFocusRef: RefObject<HTMLElement | null>;
}) {
  const modelo = detalle.modeloRespondido ?? detalle.modeloSolicitado;
  return (
    <FlitModal full title="Contenido de la llamada" antetitulo="Consumo de IA" onClose={onCerrar} restoreFocusRef={restoreFocusRef}>
      <div className="flex flex-col gap-4" data-ia="visor">
        <div className="flex flex-col gap-1">
          <p className="m-0 break-words text-sm">
            {fechaHora(detalle.fechaInicio, true)} · <span className="font-mono">{detalle.proceso}</span>
            {modelo && <> · <span className="font-mono">{modelo}</span></>}
          </p>
          <p className="m-0 text-sm" style={{ color: 'var(--color-text-secondary)' }}>
            Este acceso quedó registrado en la auditoría con tu motivo.
          </p>
        </div>
        {detalle.posiblementeRecortado && (
          <InlineAlert tono="warn">Uno de los textos puede estar recortado: el registro guarda hasta 64 KB por texto.</InlineAlert>
        )}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Bloque titulo="Prompt" bytes={detalle.bytesPrompt} texto={contenido.promptTexto} vacio="No se guardó el prompt de esta llamada." />
          <Bloque titulo="Respuesta" bytes={detalle.bytesRespuesta} texto={contenido.respuestaTexto}
            vacio="No se guardó la respuesta de esta llamada." />
        </div>
        <div className="flex justify-end">
          <GradientButton type="button" variant="secondary" className="w-full sm:w-auto" onClick={onCerrar}>Cerrar</GradientButton>
        </div>
      </div>
    </FlitModal>
  );
}
