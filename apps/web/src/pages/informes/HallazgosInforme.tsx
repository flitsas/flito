// Épica #14911 (ADR-0061) — Tarjeta «Hallazgos y recomendaciones» del detalle del informe (UX §5.4; maqueta
// `DetalleInforme.tsx`). El texto es el editable de la fila (`InformeDetalle.hallazgos`): guardarlo re-renderiza el
// PDF y sube la versión (control optimista: 409 `VERSION_DESACTUALIZADA` si otra persona guardó antes; N5: el 409 dice
// quién y cuándo).
// D-b3: se puede dejar vacío (la sección no sale en el PDF). D-b4: editar un `generado` lo deja `generado`.
// D-b12: tope de 4 000 caracteres con contador.
// (c) UX §17.1: con un envío en curso el editor queda deshabilitado con su motivo (evita el 409 `ENVIO_EN_CURSO`), y la
// nota bajo el editor dice qué pasa con el envío según el estado (D-c4: editar un enviado lo devuelve a «Generado»).
import { useId } from 'react';
import { HALLAZGOS_INFORME_MAX, type InformeDetalle } from '@operaciones/shared-types';
import InlineAlert from '../../components/flit/InlineAlert';
import GradientButton, { claseBoton } from '../../components/flit/GradientButton';
import { Tarjeta } from '../../components/torre-cliente/piezas';
import type { ConflictoInforme } from '../../lib/informes';
import { fechaHora } from './piezasInformes';

export type FalloHallazgos = null | 'conflicto' | 'error';

const ORIGEN: Record<InformeDetalle['hallazgosOrigen'], string> = {
  ia: 'Escritos por la IA. Revíselos antes de confirmar.',
  editado: 'Editados a mano en FLITO: ya no son el texto de la IA.',
  sin_ia: 'La IA no los escribió.',
};

/** N5: quién y cuándo, si el 409 lo trae; si no, el copy general. */
function quienGuardo(c: ConflictoInforme | null): string {
  if (!c) return 'Otra persona guardó cambios en este informe mientras usted editaba.';
  return `${c.actualizadoPor?.nombre ?? 'Otra persona'} guardó cambios en este informe el ${fechaHora(c.actualizadoEn)}, mientras usted editaba.`;
}

export default function HallazgosInforme({
  inf, texto, setTexto, puedeEditar, guardando, enviando = false, fallo, conflicto = null, onGuardar, onDescartar, onCargarActual, className = '',
}: {
  inf: InformeDetalle; texto: string; setTexto: (t: string) => void; puedeEditar: boolean; guardando: boolean; enviando?: boolean;
  fallo: FalloHallazgos; conflicto?: ConflictoInforme | null; onGuardar: () => void; onDescartar: () => void; onCargarActual: () => void; className?: string;
}) {
  const idTexto = useId();
  const sucio = texto !== inf.hallazgos;
  const llevaHallazgos = inf.modeloSnapshot.secciones.includes('hallazgos');
  const largo = texto.length;

  return (
    <Tarjeta titulo="Hallazgos y recomendaciones" frase={llevaHallazgos ? ORIGEN[inf.hallazgosOrigen] : undefined} className={className}>
      {!llevaHallazgos ? (
        <p className="m-0 text-sm text-[color:var(--color-text-secondary)]">El modelo «{inf.modelo.nombre}» no lleva esta sección.</p>
      ) : (
        <>
          {inf.hallazgosOrigen === 'sin_ia' && !inf.hallazgos && (
            <InlineAlert tono="warn">
              La IA no pudo escribir los hallazgos esta vez. El informe se generó igual, sin esta sección.{puedeEditar ? ' Si quiere incluirla, escríbala usted y guarde.' : ''}
            </InlineAlert>
          )}
          {fallo === 'conflicto' && (
            // Acción debajo del texto: con `accion` el aviso del kit no envuelve y en 375 px apretaba el texto.
            <InlineAlert tono="danger">
              <p className="m-0">{quienGuardo(conflicto)} Su texto no se guardó y sigue abajo: cópielo si lo necesita antes de cargar la versión actual.</p>
              <button type="button" className={`${claseBoton('secondary', 'sm')} mt-2`} onClick={onCargarActual}>Cargar la versión actual</button>
            </InlineAlert>
          )}
          {fallo === 'error' && <InlineAlert tono="danger">No pudimos guardar los hallazgos. Intente de nuevo.</InlineAlert>}
          {puedeEditar ? (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={idTexto} className="text-[0.8125rem] font-semibold">Texto del PDF</label>
              <textarea id={idTexto} rows={14} maxLength={HALLAZGOS_INFORME_MAX} value={texto} disabled={guardando || enviando}
                aria-describedby={`${idTexto}-ayuda ${idTexto}-cuenta${enviando ? ` ${idTexto}-envio` : ''}`}
                placeholder="Escriba aquí lo más importante del periodo y qué le recomienda al cliente."
                onChange={(e) => setTexto(e.target.value)}
                className="w-full resize-y rounded-[9px] border border-[color:var(--color-border-control)] bg-[var(--color-surface-elevated)] px-3.5 py-2.5 text-sm leading-relaxed text-[color:var(--color-text-primary)] outline-none transition-[box-shadow,border-color] hover:border-[color:var(--kit-azul)] focus:border-[color:var(--kit-azul)] focus:shadow-[var(--kit-sombra)] disabled:opacity-70" />
              <div className="flex flex-wrap justify-between gap-2 text-xs text-[color:var(--color-text-secondary)]">
                <span id={`${idTexto}-ayuda`}>Texto sin formato. Los saltos de línea se respetan. Si lo deja vacío, la sección no sale en el PDF.</span>
                <span id={`${idTexto}-cuenta`} aria-live="polite" className="tabular-nums">
                  {largo.toLocaleString('es-CO')} / {HALLAZGOS_INFORME_MAX.toLocaleString('es-CO')}
                </span>
              </div>
              {enviando && (
                <p id={`${idTexto}-envio`} className="m-0 text-xs font-medium text-[color:var(--color-text-secondary)]">No se pueden cambiar los hallazgos mientras se envía el informe.</p>
              )}
              <div className="mt-1 flex flex-wrap gap-2">
                <GradientButton variant="secondary" size="sm" ocupado={guardando} disabled={!sucio || fallo === 'conflicto' || enviando} onClick={onGuardar}>
                  {guardando ? 'Guardando…' : 'Guardar y actualizar el PDF'}
                </GradientButton>
                {sucio && !guardando && <button type="button" className={claseBoton('ghost', 'sm')} onClick={onDescartar}>Descartar cambios</button>}
              </div>
            </div>
          ) : inf.hallazgos ? (
            <p className="m-0 whitespace-pre-line text-sm">{inf.hallazgos}</p>
          ) : (
            <p className="m-0 text-sm text-[color:var(--color-text-secondary)]">Este informe no tiene hallazgos.</p>
          )}
        </>
      )}
      {llevaHallazgos && puedeEditar && inf.estado !== 'por_revisar' && (
        <p className="m-0 text-xs text-[color:var(--color-text-secondary)]">
          {inf.estado === 'enviado'
            ? `Cambiar los hallazgos crea la versión ${inf.version + 1} del PDF y el informe vuelve a «Generado»: el cliente se queda con la versión ${inf.envio?.version ?? inf.version} hasta que le envíe la nueva.`
            : inf.estado === 'error_envio'
              ? `Cambiar los hallazgos crea la versión ${inf.version + 1} del PDF y el informe vuelve a «Generado».`
              : 'Cambiar los hallazgos crea una versión nueva del PDF; el informe sigue «Generado».'}
        </p>
      )}
    </Tarjeta>
  );
}
