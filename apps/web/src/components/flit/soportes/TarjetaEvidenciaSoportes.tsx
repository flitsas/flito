// Tarjeta «2 · Evidencia del documento anterior» (Épica #14783). Carga independiente de la tarjeta 1: si falla, los
// documentos vigentes siguen usables. Tabla del kit (`FlitTable`, que bajo `lg` pasa a tarjetas con sus rótulos).

import type { EvidenciaSoporte } from '@operaciones/shared-types';
import { claseBoton } from '../GradientButton';
import StatusChip from '../StatusChip';
import { FlitEmpty, FlitTable, FlitTh, FlitTr } from '../flitPageKit';
import { rotuloSoporte } from './copy-cambio-soporte';

const BTN = claseBoton('secondary', 'sm', 'max-lg:w-full max-lg:min-h-11');

export const ACCION_EVIDENCIA: Record<EvidenciaSoporte['accion'], string> = { reemplazado: 'Reemplazado', eliminado: 'Eliminado' };
export const fechaEvidencia = (iso: string) => new Date(iso).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: '2-digit' });
const horaEvidencia = (iso: string) => new Date(iso).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', hour12: false });

export default function TarjetaEvidenciaSoportes({ lista, error, bloqueada, errorAnterior, onReintentar, onVerAnterior }: {
  lista: EvidenciaSoporte[] | null;
  error: boolean;
  /** Panel de confirmación abierto: «Ver anterior» no responde. */
  bloqueada: boolean;
  /** No se pudo abrir un documento anterior (copy propio, nunca el error del API). */
  errorAnterior: boolean;
  onReintentar: () => void;
  onVerAnterior: (ev: EvidenciaSoporte) => void;
}) {
  return (
    <section aria-labelledby="tarjeta-evidencia-soportes" className="rounded-[9px] border p-3" style={{ borderColor: 'var(--color-border)' }}>
      <h3 id="tarjeta-evidencia-soportes" className="m-0 mb-3 text-xs font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
        2 · Evidencia del documento anterior
      </h3>
      {error && (
        <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="m-0 text-sm" style={{ color: 'var(--kit-rojo-texto)' }}>
            No pudimos cargar la evidencia. Los documentos vigentes no se ven afectados.
          </p>
          <button type="button" className={claseBoton('secondary', 'sm', 'max-lg:min-h-11')} onClick={onReintentar}>Reintentar</button>
        </div>
      )}
      {!error && !lista && (
        <div role="status" aria-busy="true" aria-label="Cargando la evidencia…">
          <div className="kit-esqueleto mb-2 h-9 rounded-md" />
          <div className="kit-esqueleto h-9 rounded-md" />
        </div>
      )}
      {!error && lista && lista.length === 0 && (
        <FlitEmpty>
          <strong className="block" style={{ color: 'var(--color-text-primary)' }}>Todavía no hay un documento anterior</strong>
          <span style={{ color: 'var(--color-text-tertiary)' }}>Cuando se reemplace o se elimine un soporte, el anterior queda aquí.</span>
        </FlitEmpty>
      )}
      {errorAnterior && (
        <p role="alert" className="m-0 mb-2 text-sm" style={{ color: 'var(--kit-rojo-texto)' }}>
          No pudimos abrir el documento anterior. Reintenta en un momento.
        </p>
      )}
      {!error && lista && lista.length > 0 && (
        <FlitTable label="Evidencia del documento anterior">
          <thead>
            <tr>
              <FlitTh>Acción</FlitTh><FlitTh>Documento anterior</FlitTh><FlitTh>Quedó vigente</FlitTh>
              <FlitTh>Quién</FlitTh><FlitTh>Cuándo</FlitTh><FlitTh><span className="sr-only">Acciones</span></FlitTh>
            </tr>
          </thead>
          <tbody>
            {lista.map((ev) => (
              <FlitTr key={ev.id}>
                <td className="px-3.5 py-2.5 align-top"><StatusChip tone="neutral">{ACCION_EVIDENCIA[ev.accion]}</StatusChip></td>
                <td className="px-3.5 py-2.5 align-top text-[0.8125rem]">
                  {rotuloSoporte({ origen: ev.registro, tipo: ev.tipo })}
                  <span className="block break-all text-xs" style={{ color: 'var(--color-text-tertiary)' }}>{ev.nombreAnterior}</span>
                </td>
                <td className="break-all px-3.5 py-2.5 align-top text-[0.8125rem]">{ev.nombreVigente ?? 'Ninguno'}</td>
                <td className="px-3.5 py-2.5 align-top text-[0.8125rem]">{ev.usuarioNombre}</td>
                <td className="whitespace-nowrap px-3.5 py-2.5 align-top text-[0.8125rem] tabular-nums">
                  {fechaEvidencia(ev.creadoEn)}
                  <span className="block text-xs" style={{ color: 'var(--color-text-tertiary)' }}>{horaEvidencia(ev.creadoEn)}</span>
                </td>
                <td className="px-3.5 py-2.5 align-top">
                  <button type="button" className={BTN} disabled={bloqueada} aria-label={`Ver anterior: ${ev.nombreAnterior}`}
                    onClick={() => onVerAnterior(ev)}>
                    Ver anterior
                  </button>
                </td>
              </FlitTr>
            ))}
          </tbody>
        </FlitTable>
      )}
    </section>
  );
}
