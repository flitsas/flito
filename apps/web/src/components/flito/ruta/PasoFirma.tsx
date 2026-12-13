// FLITO Logística — paso «Confirmar recogida» con la firma del funcionario (HU #14111, ADR-0030 §17).
// Una sola firma sirve para todas las actas (una por compañía). Nombre, cédula y firma viven SOLO en el
// estado de este componente: nunca en URL, consola, localStorage ni estado del router.
// `BloqueFirma` es el bloque de nombre, cédula (opcional) y firma; el cierre de la parada (Épica #15021) lo usa sin cédula.

import { useId, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { iconoComo } from '../../flit/kit/iconoComo';
const ChevronLeft = iconoComo('izquierda');
import { api } from '../../../lib/api';
import { obtenerUbicacion } from '../../../lib/geo';
import FlitModal from '../../flit/FlitModal';
import { FlitField, flitBtnPrimary, flitBtnPrimaryStyle, flitBtnSecondary, flitInp } from '../../flit/flitPageKit';
import FirmaCanvas from '../FirmaCanvas';
import { mensajeConfirmar, nuevaKey, type FilaLt, type RecogidaConfirmada } from './recogidaTipos';

export interface ResumenRecogida { actas: number; companias: Array<{ nombre: string; lt: number }>; pendientes: number }

const NOMBRE_OK = /^[^\d]{3,}$/;
const CEDULA_OK = /^\d{5,12}$/;
/** Tope de la imagen de la firma (bytes del PNG decodificado). */
export const MAX_FIRMA = 1_000_000;
export const firmaPesada = (firma: string) => firma.length * 0.75 > MAX_FIRMA;
export const ERROR_FIRMA_PESADA = 'La firma es muy pesada. Bórrela y vuelva a firmar con trazos más cortos.';

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

interface BloqueFirmaProps {
  leyenda: string;
  etiquetaNombre: string;
  /** Nombre accesible del lienzo: «… , vacía» / «… , capturada». */
  quien: string;
  nombre: string;
  onNombre: (v: string) => void;
  /** Sin `onCedula` no se pide cédula (cierre de la parada). */
  cedula?: string;
  onCedula?: (v: string) => void;
  firma: string | null;
  onFirma: (v: string | null) => void;
  errores: { nombre: string | null; cedula?: string | null; firma: string | null };
  deshabilitado: boolean;
  /** Mi ruta (Épica #15021): leyenda y errores a 16 px. */
  grande?: boolean;
  refNombre?: RefObject<HTMLInputElement>;
  /** Texto bajo la firma, dentro del mismo grupo (p. ej. cuántas actas salen de ella). */
  pie?: ReactNode;
}

/** Nombre, cédula (opcional) y firma de quien firma. Los errores van bajo cada campo, unidos con `aria-describedby`. */
export function BloqueFirma({
  leyenda, etiquetaNombre, quien, nombre, onNombre, cedula, onCedula, firma, onFirma, errores, deshabilitado, grande = false, refNombre, pie,
}: BloqueFirmaProps) {
  const id = useId();
  const txtError = grande ? 'text-base' : 'text-xs';
  return (
    <fieldset className="space-y-3 border-t pt-4" style={{ borderColor: 'var(--color-border)' }} disabled={deshabilitado}>
      <legend className={grande ? 'text-lg font-bold' : 'text-[11px] font-bold uppercase tracking-wide'}
        style={{ color: grande ? 'var(--color-heading)' : 'var(--color-text-secondary)' }}>{leyenda}</legend>
      <FlitField label={etiquetaNombre}>
        <input ref={refNombre} className={flitInp} value={nombre} autoComplete="off" aria-invalid={!!errores.nombre}
          aria-describedby={errores.nombre ? `${id}-nombre` : undefined} onChange={(e) => onNombre(e.target.value)} />
      </FlitField>
      {errores.nombre && <p id={`${id}-nombre`} className={txtError} style={{ color: 'var(--kit-rojo-texto)' }}>{errores.nombre}</p>}
      {onCedula && (
        <>
          <FlitField label="Cédula">
            <input className={`${flitInp} tabular-nums`} value={cedula ?? ''} inputMode="numeric" autoComplete="off" aria-invalid={!!errores.cedula}
              aria-describedby={errores.cedula ? `${id}-cedula` : undefined} onChange={(e) => onCedula(e.target.value.replace(/\D/g, '').slice(0, 12))} />
          </FlitField>
          {errores.cedula && <p id={`${id}-cedula`} className={txtError} style={{ color: 'var(--kit-rojo-texto)' }}>{errores.cedula}</p>}
        </>
      )}
      <div>
        <span className={`mb-1 block font-semibold ${grande ? 'text-base' : 'text-[11px]'}`} style={{ color: 'var(--color-text-primary)' }}>Firma</span>
        <div className={deshabilitado ? 'pointer-events-none opacity-60' : ''}>
          <FirmaCanvas onChange={onFirma} grande={grande} label={firma ? `${quien}, capturada` : `${quien}, vacía`} />
        </div>
        {errores.firma && <p role="alert" className={`mt-1 ${txtError}`} style={{ color: 'var(--kit-rojo-texto)' }}>{errores.firma}</p>}
      </div>
      {pie}
    </fieldset>
  );
}

interface Props {
  filas: FilaLt[]; // ya registradas (con documentoId) y que entran a la recogida
  onAtras: () => void;
  onConfirmado: (r: ResumenRecogida) => void;
  onSinFirma: () => void;
}

export default function PasoFirma({ filas, onAtras, onConfirmado, onSinFirma }: Props) {
  const [nombre, setNombre] = useState('');
  const [cedula, setCedula] = useState('');
  const [firma, setFirma] = useState<string | null>(null);
  const [intento, setIntento] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dialogoSinFirma, setDialogoSinFirma] = useState(false);
  const claves = useRef<Map<string, string>>(new Map());

  const { grupos, pendientes, sinOrganismo, porOrganismo } = useMemo(() => {
    const g = new Map<string, FilaLt[]>(); const pend: FilaLt[] = []; const sinOrg: FilaLt[] = []; const org = new Map<string, FilaLt[]>();
    for (const f of filas) {
      if (!f.organismoCodigo) { sinOrg.push(f); continue; }
      org.set(f.organismoCodigo, [...(org.get(f.organismoCodigo) ?? []), f]);
      if (f.estado === 'pendiente') pend.push(f);
      else { const k = f.companiaNombre ?? 'Compañía sin nombre'; g.set(k, [...(g.get(k) ?? []), f]); }
    }
    return { grupos: [...g.entries()], pendientes: pend, sinOrganismo: sinOrg, porOrganismo: org };
  }, [filas]);

  const total = filas.length - sinOrganismo.length;
  const errNombre = intento && !NOMBRE_OK.test(nombre.trim()) ? 'Escriba el nombre completo del funcionario' : null;
  const errCedula = intento && !CEDULA_OK.test(cedula) ? 'La cédula debe tener solo números (5 a 12 dígitos)' : null;
  const errFirma = intento && !firma ? 'Falta la firma del funcionario' : intento && firma && firmaPesada(firma) ? ERROR_FIRMA_PESADA : null;

  const confirmar = async () => {
    setIntento(true); setError(null);
    if (!NOMBRE_OK.test(nombre.trim()) || !CEDULA_OK.test(cedula) || !firma || firmaPesada(firma)) return;
    setEnviando(true);
    try {
      const geo = await obtenerUbicacion(); // RN-07: solo en el evento de confirmar
      let actas = 0;
      for (const [organismo, fs] of porOrganismo) {
        const ids = fs.map((f) => f.documentoId!).sort();
        const sig = `${organismo}:${ids.join(',')}:${nombre.trim()}:${cedula}:${firma}`; // misma clave solo si el cuerpo es idéntico
        if (!claves.current.has(sig)) claves.current.set(sig, nuevaKey()); // el reintento reusa la clave: no duplica actas
        const r = await api.post<RecogidaConfirmada>('/flito/logistica/recogidas/confirmar',
          { organismoCodigo: organismo, documentoIds: ids, firmante: { nombre: nombre.trim(), documento: cedula, firma }, ...geo },
          { 'Idempotency-Key': claves.current.get(sig)! });
        actas += r.actas.length;
      }
      onConfirmado({ actas, companias: grupos.map(([n, fs]) => ({ nombre: n, lt: fs.length })), pendientes: pendientes.length });
    } catch (e) { setError(mensajeConfirmar(e)); }
    finally { setEnviando(false); }
  };

  const resumen = `${plural(total, 'licencia', 'licencias')} · ${grupos.length} ${grupos.length === 1 ? 'compañía' : 'compañías'}${pendientes.length ? ` · ${pendientes.length} ${pendientes.length === 1 ? 'pendiente' : 'pendientes'}` : ''}`;

  if (total === 0) {
    return (
      <section className="space-y-3" aria-labelledby="firma-titulo">
        <h2 id="firma-titulo" className="text-sm font-bold uppercase tracking-wide" style={{ color: 'var(--color-text-secondary)' }}>Confirmar recogida</h2>
        <p className="rounded-xl border border-dashed p-6 text-center text-sm" style={{ borderColor: 'var(--color-border-control)', color: 'var(--color-text-tertiary)' }}>
          Ninguna de las licencias escaneadas se puede recoger. Vuelva atrás y escanee otras.
        </p>
        <button type="button" className={`${flitBtnSecondary} w-full justify-center`} style={{ minHeight: 48 }} onClick={onAtras}>Atrás</button>
      </section>
    );
  }

  return (
    <section className="space-y-4" aria-labelledby="firma-titulo">
      <div className="flex items-center gap-2">
        <button type="button" onClick={onAtras} disabled={enviando}
          className="flit-focus -ml-1 inline-flex items-center gap-1 rounded-full px-3 py-2 text-sm font-medium transition-colors hover:bg-[var(--kit-hover)] disabled:opacity-50"
          style={{ color: 'var(--color-text-secondary)', minHeight: 44 }}>
          <ChevronLeft size={18} aria-hidden="true" /> Atrás
        </button>
        <h2 id="firma-titulo" className="text-lg font-bold" style={{ color: 'var(--color-action)' }}>Confirmar recogida</h2>
      </div>
      <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
        {resumen}. Se generará 1 acta por compañía con una sola firma{grupos.length > 1 ? `: una firma sirve para las ${grupos.length} actas` : ''}.
      </p>

      <div className="space-y-2">
        {grupos.map(([nombreCia, fs], i) => (
          <GrupoLt key={nombreCia} titulo={nombreCia} detalle={`${plural(fs.length, 'licencia', 'licencias')} → acta ${i + 1}`} filas={fs} />
        ))}
        {pendientes.length > 0 && (
          <GrupoLt titulo="Pendientes de trámite" detalle={`${plural(pendientes.length, 'licencia', 'licencias')} (sin acta)`} filas={pendientes}
            nota="Quedan con la firma, sin acta, hasta que Operaciones de FLITO elija el trámite." />
        )}
      </div>
      {sinOrganismo.length > 0 && (
        <p role="status" className="rounded-[9px] border px-3 py-2 text-xs" style={{ borderColor: 'var(--color-border)', color: 'var(--kit-naranja-texto)' }}>
          {plural(sinOrganismo.length, 'licencia no se incluye', 'licencias no se incluyen')} porque no pudimos identificar su organismo. Quítela y vuelva a escanearla, o ingrésela a mano.
        </p>
      )}

      <BloqueFirma leyenda="Funcionario del organismo" etiquetaNombre="Nombre" quien="Firma del funcionario"
        nombre={nombre} onNombre={setNombre} cedula={cedula} onCedula={setCedula} firma={firma} onFirma={setFirma}
        errores={{ nombre: errNombre, cedula: errCedula, firma: errFirma }} deshabilitado={enviando} />

      <div className="sticky bottom-3 z-10 lg:bottom-24 space-y-2 rounded-xl p-1" style={{ background: 'var(--color-surface)' }}>
        {error && (
          <div role="alert" className="flex flex-wrap items-center gap-2 rounded-[9px] border px-3 py-2 text-sm" style={{ borderColor: 'var(--color-border)', color: 'var(--kit-rojo-texto)', background: 'var(--color-surface-elevated)' }}>
            <span className="flex-1">{error}</span>
            <button type="button" className={`${flitBtnSecondary} text-xs`} style={{ minHeight: 40 }} onClick={() => void confirmar()}>Reintentar</button>
          </div>
        )}
        <button type="button" className={`${flitBtnPrimary} w-full justify-center`} style={{ ...flitBtnPrimaryStyle, minHeight: 48 }}
          disabled={enviando} onClick={() => void confirmar()}>
          {enviando ? 'Confirmando…' : 'Confirmar recogida'}
        </button>
        <button type="button" disabled={enviando} onClick={() => setDialogoSinFirma(true)}
          className="flit-focus mx-auto block rounded px-2 py-2 text-sm font-medium underline-offset-2 transition-colors hover:underline disabled:opacity-50" style={{ color: 'var(--color-text-secondary)', minHeight: 40 }}>
          Confirmar sin firma
        </button>
      </div>

      {dialogoSinFirma && (
        <FlitModal title="Confirmar sin firma" onClose={() => setDialogoSinFirma(false)}>
          <div className="space-y-4">
            <p className="text-sm" style={{ color: 'var(--color-text-primary)' }}>
              Sin firma la recogida no se confirma: las licencias quedan escaneadas con el acta pendiente de firma. Podrá firmarla después desde esta pantalla.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className={flitBtnSecondary} onClick={() => setDialogoSinFirma(false)}>Volver</button>
              <button type="button" className={flitBtnPrimary} style={flitBtnPrimaryStyle} onClick={() => { setDialogoSinFirma(false); onSinFirma(); }}>Confirmar sin firma</button>
            </div>
          </div>
        </FlitModal>
      )}
    </section>
  );
}

function GrupoLt({ titulo, detalle, filas, nota }: { titulo: string; detalle: string; filas: FilaLt[]; nota?: string }) {
  return (
    <section aria-label={titulo} className="rounded-xl border bg-flit-card p-3" style={{ borderColor: 'var(--color-border)' }}>
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold" style={{ color: 'var(--color-text-primary)' }}>{titulo}</h3>
        <span className="shrink-0 text-xs" style={{ color: 'var(--color-text-tertiary)' }}>{detalle}</span>
      </div>
      <ul className="mt-1.5 space-y-0.5 text-sm">
        {filas.map((f) => (
          <li key={f.key} className="tabular-nums" style={{ color: 'var(--color-text-secondary)' }}>{f.placa} · {f.numeroLt || '—'}</li>
        ))}
      </ul>
      {nota && <p className="mt-1.5 text-xs" style={{ color: 'var(--color-text-tertiary)' }}>{nota}</p>}
    </section>
  );
}
