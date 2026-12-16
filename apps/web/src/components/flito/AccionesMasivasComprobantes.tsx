// FLITO — Comprobantes · aplicar y descartar en MASIVO (Bug #15068, ítem 6).
//
// Barra contextual de la cola: aparece al haber selección. La regla de negocio es del servidor
// (`POST …/aplicar-masivo` y `…/descartar-masivo`, resultado PARCIAL por fila); aquí solo se pide
// confirmación, se envía y se pinta el resultado. Los omitidos y fallidos quedan seleccionados
// (los decide la página con `onResultado`) para reintentar o revisar.

import { useRef, useState } from 'react';
import {
  CONCEPTO_COSTO_LABEL, CONCEPTOS_COSTO, TOPE_COMPROBANTES_MASIVO, type ConceptoCosto, type ResultadoMasivoComprobantesDto,
} from '@operaciones/shared-types';
import { ApiError, api } from '../../lib/api';
import { comprobantesApi } from '../../lib/comprobantesApi';
import { RUTA_COMPROBANTES } from '../../lib/comprobantes';
import FlitModal from '../flit/FlitModal';
import GradientButton from '../flit/GradientButton';
import { FlitCard, FlitTable, FlitTh, FlitTr, flitInp } from '../flit/flitPageKit';
import { Icono } from '../flit/kit/Icono';

const MOTIVO_MIN = 5;
const MOTIVO_MAX = 500;

type Operacion = 'aplicar' | 'descartar';

const ROTULO_FILA: Record<string, string> = { aplicado: 'Aplicado', descartado: 'Descartado', omitido: 'Omitido', fallido: 'No se pudo' };

/** Copy para la persona: nunca el error crudo del API. */
function copyError(e: unknown, op: Operacion): string {
  const verbo = op === 'aplicar' ? 'aplicar' : 'descartar';
  if (e instanceof ApiError) {
    if (e.status === 403) return `Tu usuario no tiene permiso para ${verbo} comprobantes.`;
    if (e.status === 429) return 'Hay demasiadas solicitudes seguidas. Espera un momento y vuelve a intentarlo.';
    if (e.status === 400) return 'La selección o el motivo no son válidos. Revísalos e inténtalo de nuevo.';
  }
  return `No se pudo ${verbo} la selección. Revisa tu conexión e inténtalo de nuevo; la selección se conserva.`;
}

interface Props {
  ids: string[];
  puedeAplicar: boolean;
  puedeDescartar: boolean;
  /** Bug #15068: la selección es de UNA clase a la vez (pendientes ⇒ aplicar/descartar; aplicados ⇒ cambiar concepto). */
  clase: 'pendiente' | 'aplicado' | null;
  puedeReclasificar: boolean;
  onCambiarConcepto: () => void;
  /** Nombre de archivo conocido de un comprobante (el resultado dice la fila por su nombre, no por su uuid). */
  nombreDe: (id: string) => string;
  /** Vacía la selección (la página es la dueña de la selección). */
  onLimpiar: () => void;
  onResultado: (r: ResultadoMasivoComprobantesDto) => void;
}

export default function AccionesMasivasComprobantes({ ids, puedeAplicar, puedeDescartar, clase, puedeReclasificar, onCambiarConcepto, nombreDe, onLimpiar, onResultado }: Props) {
  const [dialogo, setDialogo] = useState<Operacion | null>(null);
  const [motivo, setMotivo] = useState('');
  const [conceptoAplicar, setConceptoAplicar] = useState<ConceptoCosto | ''>('');
  const [ejecutando, setEjecutando] = useState<Operacion | null>(null);
  const [fallo, setFallo] = useState<{ op: Operacion; texto: string } | null>(null);
  const [resultado, setResultado] = useState<ResultadoMasivoComprobantesDto | null>(null);
  const enCurso = useRef(false);

  const n = ids.length;
  const motivoLimpio = motivo.trim();
  const motivoValido = motivoLimpio.length >= MOTIVO_MIN && motivoLimpio.length <= MOTIVO_MAX;

  const ejecutar = async (op: Operacion) => {
    if (enCurso.current || n === 0) return;
    enCurso.current = true;
    setEjecutando(op); setFallo(null);
    try {
      const r = op === 'aplicar'
        ? await comprobantesApi.aplicarMasivo(ids, conceptoAplicar || undefined)
        : await api.post<ResultadoMasivoComprobantesDto>(`${RUTA_COMPROBANTES}/descartar-masivo`, { ids, motivo: motivoLimpio });
      setDialogo(null); setMotivo(''); setConceptoAplicar('');
      setResultado(r);
      onResultado(r);
    } catch (e) {
      setDialogo(null);
      setFallo({ op, texto: copyError(e, op) });
    } finally {
      enCurso.current = false;
      setEjecutando(null);
    }
  };

  const reintentar = () => {
    if (!fallo) return;
    if (fallo.op === 'descartar' && !motivoValido) { setDialogo('descartar'); setFallo(null); return; }
    void ejecutar(fallo.op);
  };

  if (!puedeAplicar && !puedeDescartar && !puedeReclasificar) return null;

  const r = resultado;
  const filasProblema = r ? r.filas.filter((f) => f.resultado === 'omitido' || f.resultado === 'fallido') : [];

  return (
    <>
      {n > 0 && (
        <FlitCard className="flex flex-wrap items-center gap-3">
          <p className="m-0 text-sm font-medium" style={{ color: 'var(--color-text-primary)' }}>
            {n} {n === 1 ? 'seleccionado' : 'seleccionados'}
            {n >= TOPE_COMPROBANTES_MASIVO && <span className="font-normal" style={{ color: 'var(--color-text-secondary)' }}> (máximo por operación)</span>}
          </p>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <button type="button" className="flit-focus rounded px-1 text-sm underline" style={{ color: 'var(--color-action)' }}
              disabled={ejecutando !== null} onClick={onLimpiar}>Quitar selección</button>
            {clase === 'aplicado' && puedeReclasificar && (
              <GradientButton variant="secondary" disabled={ejecutando !== null} onClick={onCambiarConcepto}>Cambiar concepto…</GradientButton>
            )}
            {clase !== 'aplicado' && puedeDescartar && (
              <GradientButton variant="secondary" disabled={ejecutando !== null} ocupado={ejecutando === 'descartar'}
                onClick={() => { setMotivo(''); setDialogo('descartar'); }}>
                {ejecutando === 'descartar' ? 'Descartando…' : `Descartar ${n}…`}
              </GradientButton>
            )}
            {clase !== 'aplicado' && puedeAplicar && (
              <GradientButton disabled={ejecutando !== null} ocupado={ejecutando === 'aplicar'} onClick={() => { setConceptoAplicar(''); setDialogo('aplicar'); }}>
                {ejecutando === 'aplicar' ? 'Aplicando…' : `Aplicar ${n}`}
              </GradientButton>
            )}
          </div>
        </FlitCard>
      )}

      {fallo && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3 text-sm"
          style={{ borderColor: 'var(--color-border)', background: 'var(--color-surface-elevated)' }}>
          <span className="min-w-0 flex-1 text-[color:var(--kit-rojo-texto)]">{fallo.texto}</span>
          <GradientButton variant="secondary" onClick={reintentar}>Reintentar</GradientButton>
          <button type="button" aria-label="Cerrar el aviso" onClick={() => setFallo(null)} className="kit-aviso__cerrar">
            <Icono nombre="cerrar" size={16} />
          </button>
        </div>
      )}

      {r && (
        <FlitCard className="flex flex-col gap-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div role="status" aria-live="polite" className="text-sm" style={{ color: 'var(--color-text-primary)' }}>
              <p className="m-0 font-semibold">Resultado de la operación</p>
              <p className="m-0 mt-1">
                {r.resumen.solicitados} solicitados · {r.resumen.aplicados} aplicados · {r.resumen.descartados} descartados · {r.resumen.omitidos} omitidos · {r.resumen.fallidos} fallidos
              </p>
              {filasProblema.length > 0 && (
                <p className="m-0 mt-1" style={{ color: 'var(--color-text-secondary)' }}>
                  Los {filasProblema.length} que no se procesaron siguen seleccionados para que los reintentes o los revises.
                </p>
              )}
            </div>
            <button type="button" aria-label="Cerrar el resultado" onClick={() => setResultado(null)} className="kit-aviso__cerrar">
              <Icono nombre="cerrar" size={16} />
            </button>
          </div>
          {r.filas.length > 0 && (
            <FlitTable label="Resultado por comprobante">
              <thead>
                <tr><FlitTh estrecha>Comprobante</FlitTh><FlitTh estrecha>Resultado</FlitTh><FlitTh estrecha>Detalle</FlitTh></tr>
              </thead>
              <tbody>
                {r.filas.map((f) => (
                  <FlitTr key={f.id}>
                    <td className="px-3 py-2 align-top text-sm"><span className="block max-w-[16rem] truncate" title={nombreDe(f.id)}>{nombreDe(f.id)}</span></td>
                    <td className="px-3 py-2 align-top text-sm whitespace-nowrap">{ROTULO_FILA[f.resultado] ?? f.resultado}</td>
                    <td className="px-3 py-2 align-top text-sm" style={{ color: 'var(--color-text-secondary)' }}>{f.motivo ?? '—'}</td>
                  </FlitTr>
                ))}
              </tbody>
            </FlitTable>
          )}
        </FlitCard>
      )}

      {dialogo === 'aplicar' && (
        <FlitModal title={`Aplicar ${n} ${n === 1 ? 'comprobante' : 'comprobantes'}`} onClose={() => setDialogo(null)} cierreBloqueado={ejecutando !== null}>
          <div className="flex flex-col gap-4 text-sm" style={{ color: 'var(--color-text-primary)' }}>
            <p className="m-0">FLITO aplicará cada comprobante a su trámite y registrará el costo. Los que no se puedan aplicar quedarán señalados con su motivo.</p>
            <label className="flex max-w-sm flex-col gap-1">
              <span className="font-medium">Aplicar todos como…</span>
              <select className={`${flitInp} w-auto py-1.5`} value={conceptoAplicar} disabled={ejecutando !== null}
                onChange={(e) => setConceptoAplicar(e.target.value as ConceptoCosto | '')}>
                <option value="">El concepto de cada comprobante</option>
                {CONCEPTOS_COSTO.map((c) => <option key={c} value={c}>{CONCEPTO_COSTO_LABEL[c]}</option>)}
              </select>
              {conceptoAplicar && <span className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>Se aplicará el mismo concepto a todos los seleccionados.</span>}
            </label>
            <div className="flex flex-wrap justify-end gap-2">
              <GradientButton variant="secondary" disabled={ejecutando !== null} onClick={() => setDialogo(null)}>Cancelar</GradientButton>
              <GradientButton ocupado={ejecutando === 'aplicar'} onClick={() => void ejecutar('aplicar')}>
                {ejecutando === 'aplicar' ? 'Aplicando…' : `Aplicar ${n}`}
              </GradientButton>
            </div>
          </div>
        </FlitModal>
      )}

      {dialogo === 'descartar' && (
        <FlitModal title={`Descartar ${n} ${n === 1 ? 'comprobante' : 'comprobantes'}`} onClose={() => setDialogo(null)} cierreBloqueado={ejecutando !== null}>
          <form className="flex flex-col gap-4 text-sm" onSubmit={(e) => { e.preventDefault(); if (motivoValido) void ejecutar('descartar'); }}>
            <p className="m-0" style={{ color: 'var(--color-text-primary)' }}>Los comprobantes descartados salen de la cola y no se aplican a ningún trámite. El motivo queda registrado en cada uno.</p>
            <label className="flex flex-col gap-1" style={{ color: 'var(--color-text-primary)' }}>
              <span className="font-medium">Motivo del descarte</span>
              <textarea className={flitInp} rows={3} maxLength={MOTIVO_MAX} value={motivo} onChange={(e) => setMotivo(e.target.value)}
                aria-describedby="motivo-masivo-ayuda" autoFocus />
              <span id="motivo-masivo-ayuda" className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                Entre {MOTIVO_MIN} y {MOTIVO_MAX} caracteres · {motivoLimpio.length}/{MOTIVO_MAX}
              </span>
            </label>
            <div className="flex flex-wrap justify-end gap-2">
              <GradientButton type="button" variant="secondary" disabled={ejecutando !== null} onClick={() => setDialogo(null)}>Cancelar</GradientButton>
              <GradientButton type="submit" disabled={!motivoValido} ocupado={ejecutando === 'descartar'}>
                {ejecutando === 'descartar' ? 'Descartando…' : `Descartar ${n}`}
              </GradientButton>
            </div>
          </form>
        </FlitModal>
      )}
    </>
  );
}
