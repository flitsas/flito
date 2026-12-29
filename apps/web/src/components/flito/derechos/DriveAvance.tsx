// Avance del «Procesar todo» (Épica #15156): en curso, terminado o detenido. Las acciones de los
// avisos van en el cuerpo y no en `accion`, que a 375 px deja el texto a una palabra por línea.

import { useState, type RefObject } from 'react';
import { FlitCard } from '../../flit/flitPageKit';
import GradientButton from '../../flit/GradientButton';
import InlineAlert from '../../flit/InlineAlert';
import type { EstadoLote } from './tipos';

const CODIGOS_DE_SESION = ['SessionExpiredError', 'SittiNoAccessError'];
export const DETENIDO_POR_USUARIO = 'DetenidoPorUsuario';

function Fallidos({ lista }: { lista: EstadoLote['fallidos'] }) {
  return (
    <ul className="m-0 mt-2 list-disc pl-5 text-sm">
      {lista.map((f) => <li key={f.archivo} className="break-words">{f.archivo}: {f.detalle}</li>)}
    </ul>
  );
}

export default function DriveAvance({ lote, deteniendo, onDetener, onDescartar, onContinuar, onRenovar, renovarRef, continuarRef }: {
  lote: EstadoLote;
  deteniendo: boolean;
  onDetener: () => void;
  onDescartar: () => void;
  onContinuar: () => void;
  onRenovar: () => void;
  renovarRef: RefObject<HTMLButtonElement>;
  continuarRef: RefObject<HTMLButtonElement>;
}) {
  const [verErrores, setVerErrores] = useState(false);
  const { total, procesados: ok } = lote;
  const f = lote.fallidos.length;
  const hechos = ok + f;
  const faltan = Math.max(0, total - hechos);
  const botonDescartar = <GradientButton variant="ghost" size="sm" onClick={onDescartar}>Descartar aviso</GradientButton>;

  if (lote.estado === 'en_curso') {
    return (
      <FlitCard>
        <p role="status" className="sr-only">Proceso en curso.</p>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="m-0 text-base font-bold text-[color:var(--color-action)]">Procesando todo</h2>
          <span className="text-sm font-semibold tabular-nums">{hechos} de {total} · {f} con error</span>
        </div>
        <div role="progressbar" aria-label="Avance del proceso" aria-valuemin={0} aria-valuemax={total} aria-valuenow={hechos}
          aria-valuetext={`${hechos} de ${total} archivos, ${f} con error`}
          className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[color:var(--color-surface-sunken)]">
          <div className="h-full bg-[color:var(--kit-azul-relleno)]" style={{ width: total ? `${(hechos / total) * 100}%` : 0 }} />
        </div>
        {lote.actual && (
          <p className="m-0 mt-1 break-words text-sm text-[color:var(--color-text-secondary)]">Ahora: {lote.actual}</p>
        )}
        <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
          <p className="m-0 text-xs text-[color:var(--color-text-tertiary)]">
            {deteniendo
              ? 'Termina el archivo en curso y no empieza el siguiente.'
              : 'Sigue en segundo plano: puedes salir de esta pantalla y volver.'}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            {f > 0 && (
              <GradientButton variant="ghost" size="sm" aria-expanded={verErrores} onClick={() => setVerErrores((v) => !v)}>
                {verErrores ? 'Ocultar los errores' : f === 1 ? 'Ver el error' : `Ver los ${f} con error`}
              </GradientButton>
            )}
            <GradientButton variant="alerta" size="sm" disabled={deteniendo} onClick={onDetener}>
              {deteniendo ? 'Deteniendo…' : 'Detener'}
            </GradientButton>
          </div>
        </div>
        {verErrores && f > 0 && <Fallidos lista={lote.fallidos} />}
      </FlitCard>
    );
  }

  if (lote.estado === 'terminado') {
    const titulo = total === 0
      ? 'No había consolidados pendientes.'
      : `Proceso terminado: ${ok} ${ok === 1 ? 'procesado' : 'procesados'}${f === 0 ? '' : `, ${f} con error`}.`;
    return (
      <InlineAlert tono={total === 0 ? 'info' : f === 0 ? 'ok' : 'warn'} titulo={titulo}>
        {f > 0 && <Fallidos lista={lote.fallidos} />}
        <div className="mt-2 flex flex-wrap gap-2">{botonDescartar}</div>
      </InlineAlert>
    );
  }

  const porUsuario = lote.codigo === DETENIDO_POR_USUARIO;
  const deSesion = CODIGOS_DE_SESION.includes(lote.codigo ?? '');
  return (
    <InlineAlert tono={porUsuario ? 'warn' : 'danger'} titulo={porUsuario ? 'Proceso detenido.' : `Proceso detenido: ${lote.motivo ?? 'error desconocido'}`}>
      <p className="m-0 mt-1">
        {hechos === 1 ? 'Va' : 'Van'} {hechos} de {total} ({f} con error). {faltan === 1 ? 'Falta' : 'Faltan'} {faltan}.{deSesion && ' Renueva el acceso y luego continúa.'}
      </p>
      {f > 0 && <Fallidos lista={lote.fallidos} />}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {deSesion && (
          <GradientButton ref={renovarRef} size="sm" variant="secondary" onClick={onRenovar}>Renovar acceso</GradientButton>
        )}
        {faltan > 0 && (
          <GradientButton ref={continuarRef} size="sm" variant="secondary" onClick={onContinuar}>Continuar con {faltan}</GradientButton>
        )}
        {porUsuario && botonDescartar}
      </div>
    </InlineAlert>
  );
}
