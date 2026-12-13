// FLITO Logística — «Ingresar a mano» (HU #14111, decisión de David). Formulario a pantalla completa con
// SOLO tres datos: placa, N.º de licencia de tránsito (frente) y N.º de sustrato (reverso, empieza por «LT»).
// Al escribir la placa se consulta el vehículo (`POST /consultar-vehiculo`, placa en el BODY) y se muestra una
// tarjeta de solo lectura para confirmar que es el vehículo. Nada de esto va a la URL, consola ni almacenamiento.

import { useCallback, useEffect, useRef, useState } from 'react';
import { iconoComo } from '../../flit/kit/iconoComo';
const ChevronLeft = iconoComo('izquierda');
import { MENSAJE_LT_NO_ENCONTRADA } from '@operaciones/shared-types';
import { api } from '../../../lib/api';
import ModalPortal from '../../flit/ModalPortal';
import { FlitField, flitBtnPrimary, flitBtnPrimaryStyle, flitBtnSecondary, flitInp } from '../../flit/flitPageKit';
import { mensajeConsulta, type Candidato, type DatosManual, type RespuestaConsulta } from './recogidaTipos';

export type ConsultaVehiculo = { fase: 'inicio' } | { fase: 'cargando' } | { fase: 'sin' } | { fase: 'error'; texto: string } | { fase: 'ok'; candidatos: Candidato[] };

export const PLACA_OK = /^[A-Z0-9]{5,7}$/;
export const limpiaPlaca = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 7);
const sustratoOk = (v: string) => /^LT/i.test(v.trim()) && v.trim().length > 2;

/**
 * Consulta del vehículo por placa (`POST /consultar-vehiculo`, placa en el BODY): al dejar de escribir (700 ms) y al salir
 * del campo. La comparten «Ingresar a mano» y «Agregar a esta parada» (Épica #15021). `activa = false` no consulta (sin señal).
 */
export function useConsultaVehiculo(placa: string, activa = true) {
  const [consulta, setConsulta] = useState<ConsultaVehiculo>({ fase: 'inicio' });
  const ultima = useRef('');
  const consultar = useCallback(async (p: string) => {
    if (!activa || !PLACA_OK.test(p) || p === ultima.current) return;
    ultima.current = p;
    setConsulta({ fase: 'cargando' });
    try {
      const r = await api.post<RespuestaConsulta>('/flito/logistica/consultar-vehiculo', { placa: p });
      if (ultima.current !== p) return;
      setConsulta(r.encontrado ? { fase: 'ok', candidatos: r.candidatos } : { fase: 'sin' });
    } catch (e) {
      if (ultima.current !== p) return;
      ultima.current = ''; // permite reintentar la misma placa
      setConsulta({ fase: 'error', texto: mensajeConsulta(e) });
    }
  }, [activa]);
  useEffect(() => {
    if (!activa || !PLACA_OK.test(placa)) { ultima.current = ''; setConsulta({ fase: 'inicio' }); return undefined; }
    const t = setTimeout(() => { void consultar(placa); }, 700);
    return () => clearTimeout(t);
  }, [placa, activa, consultar]);
  return { consulta, consultar };
}

interface Props {
  /** Registra la LT; devuelve un texto de error (el formulario sigue abierto) o null si salió bien. */
  onAgregar: (datos: DatosManual, candidato: Candidato | undefined) => Promise<string | null>;
  onCerrar: () => void;
}

export default function IngresoManual({ onAgregar, onCerrar }: Props) {
  const [placa, setPlaca] = useState('');
  const [licencia, setLicencia] = useState('');
  const [sustrato, setSustrato] = useState('');
  const { consulta, consultar } = useConsultaVehiculo(placa);
  const [tocoSustrato, setTocoSustrato] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [errorEnvio, setErrorEnvio] = useState<string | null>(null);
  const placaRef = useRef<HTMLInputElement>(null);

  useEffect(() => { placaRef.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCerrar(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCerrar]);

  const encontrado = consulta.fase === 'ok';
  const unico = consulta.fase === 'ok' && consulta.candidatos.length === 1 ? consulta.candidatos[0] : null;
  const sustratoError = tocoSustrato && sustrato.trim() !== '' && !sustratoOk(sustrato);
  const completo = PLACA_OK.test(placa) && licencia.trim().length > 0 && sustratoOk(sustrato) && encontrado;

  const agregar = async () => {
    if (!completo || enviando) return;
    setEnviando(true); setErrorEnvio(null);
    const err = await onAgregar({ placa, numeroLicencia: licencia.trim(), numeroLt: sustrato.trim().toUpperCase() }, unico ?? undefined);
    setEnviando(false);
    if (err) setErrorEnvio(err);
  };

  return (
    <ModalPortal>
    <div role="dialog" aria-modal="true" aria-labelledby="manual-titulo" className="fixed inset-0 z-50 flex flex-col overflow-y-auto"
      style={{ background: 'var(--color-surface)', color: 'var(--color-text-primary)' }}>
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 p-3">
        <header className="flex items-center gap-2">
          <button type="button" onClick={onCerrar}
            className="flit-focus -ml-1 inline-flex items-center gap-1 rounded-full px-3 py-2 text-sm font-medium transition-colors hover:bg-[var(--kit-hover)]"
            style={{ color: 'var(--color-text-secondary)', minHeight: 44 }}>
            <ChevronLeft size={18} aria-hidden="true" /> Atrás
          </button>
          <h2 id="manual-titulo" className="text-lg font-bold" style={{ color: 'var(--color-action)' }}>Ingresar a mano</h2>
        </header>
        <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
          Escriba estos tres datos de la licencia de tránsito. No hace falta el código de barras.
        </p>

        <div className="space-y-3">
          <FlitField label="Placa">
            <input ref={placaRef} className={`${flitInp} uppercase tabular-nums`} value={placa} autoComplete="off" autoCapitalize="characters" spellCheck={false}
              onChange={(e) => setPlaca(limpiaPlaca(e.target.value))} onBlur={() => void consultar(placa)} aria-describedby="manual-consulta" />
          </FlitField>
          <div id="manual-consulta" aria-live="polite">
            {consulta.fase === 'cargando' && <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>Buscando el vehículo…</p>}
            {consulta.fase === 'sin' && (
              <div role="alert" className="text-sm" style={{ color: 'var(--kit-rojo-texto)' }}>
                <p>{MENSAJE_LT_NO_ENCONTRADA}</p>
                <p>Revise la placa e inténtelo de nuevo.</p>
              </div>
            )}
            {consulta.fase === 'error' && (
              <div role="alert" className="flex flex-wrap items-center gap-2 text-sm" style={{ color: 'var(--kit-rojo-texto)' }}>
                <span>{consulta.texto}</span>
                <button type="button" className={`${flitBtnSecondary} text-xs`} style={{ minHeight: 40 }} onClick={() => void consultar(placa)}>Reintentar</button>
              </div>
            )}
            {consulta.fase === 'ok' && <TarjetaVehiculo candidatos={consulta.candidatos} />}
          </div>

          <FlitField label="N.º de licencia de tránsito (frente)">
            <input className={`${flitInp} tabular-nums`} value={licencia} inputMode="numeric" autoComplete="off"
              onChange={(e) => setLicencia(e.target.value.replace(/\s/g, ''))} />
          </FlitField>
          <div>
            <FlitField label="N.º de sustrato (reverso)">
              <input className={`${flitInp} uppercase tabular-nums`} value={sustrato} autoComplete="off" autoCapitalize="characters" spellCheck={false}
                aria-invalid={sustratoError} aria-describedby="manual-sustrato-ayuda"
                onChange={(e) => setSustrato(e.target.value.toUpperCase().replace(/\s/g, ''))} onBlur={() => setTocoSustrato(true)} />
            </FlitField>
            <p id="manual-sustrato-ayuda" className="mt-1 text-xs" style={{ color: sustratoError ? 'var(--kit-rojo-texto)' : 'var(--color-text-tertiary)' }}>
              {sustratoError ? 'El N.º de sustrato empieza siempre por LT. Revíselo en el reverso.' : 'Está en el reverso y empieza por LT.'}
            </p>
          </div>
        </div>

        {errorEnvio && <p role="alert" className="text-sm" style={{ color: 'var(--kit-rojo-texto)' }}>{errorEnvio}</p>}

        <div className="sticky bottom-0 mt-auto pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2" style={{ background: 'var(--color-surface)' }}>
          <button type="button" className={`${flitBtnPrimary} w-full justify-center`} style={{ ...flitBtnPrimaryStyle, minHeight: 48 }}
            disabled={!completo || enviando} onClick={() => void agregar()}>
            {enviando ? 'Agregando…' : 'Agregar licencia'}
          </button>
        </div>
      </div>
    </div>
    </ModalPortal>
  );
}

export function TarjetaVehiculo({ candidatos }: { candidatos: Candidato[] }) {
  const c = candidatos[0];
  const v = c.vehiculo;
  const vehiculo = [v?.marca, v?.linea, v?.modelo].filter((x) => x != null && x !== '').join(' ');
  return (
    <section aria-label="Confirme que es el vehículo" className="space-y-1 rounded-xl border bg-flit-card p-3.5" style={{ borderColor: 'var(--color-border)' }}>
      <h3 className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--color-text-secondary)' }}>Confirme que es el vehículo</h3>
      {candidatos.length > 1 ? (
        <p className="text-sm" style={{ color: 'var(--color-text-primary)' }}>
          Esta placa tiene {candidatos.length} trámites. Al agregar la licencia elegirá a cuál corresponde.
        </p>
      ) : (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          <dt style={{ color: 'var(--color-text-tertiary)' }}>VIN</dt><dd className="break-all tabular-nums">{c.vin ?? '—'}</dd>
          <dt style={{ color: 'var(--color-text-tertiary)' }}>Organismo</dt><dd>{c.organismoNombre ?? c.organismoCodigo ?? '—'}</dd>
          <dt style={{ color: 'var(--color-text-tertiary)' }}>Vehículo</dt><dd>{vehiculo || '—'}</dd>
        </dl>
      )}
    </section>
  );
}
