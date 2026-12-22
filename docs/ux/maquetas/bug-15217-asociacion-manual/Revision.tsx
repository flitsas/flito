import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CONCEPTO_COSTO_LABEL, CONCEPTOS_COSTO, type ConceptoCosto } from '@operaciones/shared-types';
import FlitModal from '@/components/flit/FlitModal';
import GradientButton, { claseBoton } from '@/components/flit/GradientButton';
import Placa from '@/components/flit/Placa';
import StatusChip from '@/components/flit/StatusChip';
import { FlitPillButton, flitInp } from '@/components/flit/flitPageKit';
import { chipConfianza, labelCampo, textoCarga } from '@/lib/comprobantes';
import { COMPS, pinta, reciboSvg, type Comp } from './datos';
import { aplicar, descartar, evaluar, limpiar, releer as leerDeNuevo, type Borrador } from './logica';

const ROTULO = 'text-xs font-semibold text-[color:var(--color-text-primary)]';
const AYUDA = 'text-xs text-[color:var(--color-text-tertiary)]';
const EDITABLES = ['valorTotal', 'fechaPago', 'numeroDocumento', 'emisor'];
const CAUSAS = ['Está repetido', 'No es de un trámite', 'No se puede leer'];

interface Props {
  id: string; quedan: number; aviso: string; borrador: Borrador;
  onBorrador: (b: Borrador) => void; onResuelto: (texto: string) => void; onSaltar: () => void; onClose: () => void; onReleido: () => void;
}
export default function Revision(p: Props) {
  const [version, setVersion] = useState(0);
  const c = COMPS.find((x) => x.id === p.id);
  if (!c) return null;
  return (
    <FlitModal title={`Comprobante · ${c.archivo.nombre}`} antetitulo={p.quedan === 1 ? 'Es el último por revisar' : `Quedan ${p.quedan} por revisar`} onClose={p.onClose} full>
      <div className="grid h-full min-h-0 grid-cols-1 gap-4 lg:grid-cols-[55fr_45fr] lg:grid-rows-[minmax(0,1fr)]">
        <section aria-label="Documento" className="flex min-h-0 flex-col gap-2 max-lg:max-h-[30vh]">
          <div className="min-h-0 flex-1 overflow-auto rounded-md" style={{ background: 'var(--color-border)' }}>
            <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(reciboSvg(c))}`} alt={c.archivo.nombre} className="w-full rounded-sm bg-[var(--color-surface-elevated)]" />
          </div>
        </section>
        <section aria-label="Lectura" className="flex min-h-0 flex-col text-sm" style={{ color: 'var(--color-text-secondary)' }}>
          <Panel key={`${c.id}-${version}`} {...p} c={c} onReleido={() => { setVersion((v) => v + 1); p.onReleido(); }} />
        </section>
      </div>
    </FlitModal>
  );
}

function Panel({ c, quedan, aviso, borrador, onBorrador, onResuelto, onSaltar, onReleido }: Props & { c: Comp }) {
  const [esPago, setEsPago] = useState(true);
  const concepto = borrador.concepto ?? c.concepto!;
  const setConcepto = (k: ConceptoCosto) => onBorrador({ ...borrador, concepto: k });
  const campos = c.campos.filter((k) => EDITABLES.includes(k.campo));
  const [valores, setValores] = useState<Record<string, string>>(() => Object.fromEntries(campos.map((k) => [k.campo, k.valor ?? ''])));
  const motivo = borrador.motivo ?? '';
  const setMotivo = (m: string) => onBorrador({ ...borrador, motivo: m });
  const [releyendo, setReleyendo] = useState(false);
  const [nota, setNota] = useState('');
  const [descarte, setDescarte] = useState<string | null>(null);
  const placaRef = useRef<HTMLInputElement>(null);
  const primariaRef = useRef<HTMLButtonElement>(null);
  const motivoRef = useRef<HTMLInputElement>(null);

  const cambio = campos.some((k) => valores[k.campo] !== (k.valor ?? ''));
  const { hay, elegido, opciones, pide, bloqueo } = evaluar(c, borrador, esPago, cambio);
  const listo = !!elegido && !bloqueo && (!pide || motivo.trim().length >= 5);

  const enfocar = () => setTimeout(() => (primariaRef.current && !primariaRef.current.disabled ? primariaRef : motivoRef.current ? motivoRef : placaRef).current?.focus(), 60);
  useEffect(() => { const t = enfocar(); return () => clearTimeout(t); }, []);

  const elegir = (q: string) => { onBorrador({ ...borrador, q, tramiteId: null }); enfocar(); };
  const releer = async () => {
    if (releyendo) return;
    setReleyendo(true); setNota('');
    const vista = c.x.relee;
    if (await leerDeNuevo(c)) { onBorrador({ ...borrador, q: vista!, tramiteId: null }); onReleido(); } else { setReleyendo(false); setNota('La lectura no cambió.'); }
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (!e.altKey) return;
      if (e.code === 'KeyS' && quedan > 1) { e.preventDefault(); onSaltar(); }
      if (e.code === 'KeyR') { e.preventDefault(); void releer(); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });
  const enviar = (e: FormEvent) => { e.preventDefault(); if (elegido && listo) onResuelto(aplicar(c, elegido, esPago, motivo.trim(), concepto)); };
  const falta = listo ? '' : bloqueo ? bloqueo : !hay.length ? (borrador.q.length >= 6 ? 'No hay un trámite con esa placa.' : 'Falta la placa.') : !elegido ? 'Falta elegir el trámite.' : 'Falta el motivo.';
  const lecturas = [['Primera lectura', 0], ['Segunda lectura', 1], ['Nombre del archivo', 2]] as const;

  return (
    <form className="flex min-h-0 flex-1 flex-col" noValidate onSubmit={enviar} aria-label="Asociar comprobante">
      <div className="min-h-0 flex-1 space-y-4 overflow-auto p-1">
        <div className="space-y-1">
          <p className="flex flex-wrap items-center gap-2"><StatusChip tone="warning">Pendiente de asociar</StatusChip><span className="font-semibold" style={{ color: 'var(--color-text-primary)' }}>{c.detallePendiente}</span></p>
          <p>{textoCarga(c)}</p>
        </div>

        <div className="space-y-2">
          <label htmlFor="rev-placa" className={`block ${ROTULO}`}>Placa o ID FLIT <span aria-hidden="true">*</span></label>
          <div className="flex flex-wrap items-center gap-2">
            <input id="rev-placa" ref={placaRef} className={`${flitInp} min-w-0 flex-1 font-semibold`} style={{ flexBasis: '9rem' }} autoComplete="off" placeholder="Escribe la placa que ves"
              value={borrador.q} onChange={(e) => onBorrador({ ...borrador, q: limpiar(e.target.value), tramiteId: null })} />
            <GradientButton type="button" variant="secondary" size="sm" disabled={releyendo} onClick={() => void releer()}>{releyendo ? 'Releyendo…' : 'Releer'}</GradientButton>
          </div>
          {opciones.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span>{opciones.length > 1 ? 'Elige la que ves en el documento:' : 'Existe una parecida:'}</span>
              {opciones.map((o) => (
                <button key={o} type="button" className="flit-focus rounded-[9px] transition-transform hover:-translate-y-px" aria-label={`Usar la placa ${pinta(o)}`} onClick={() => elegir(o)}><Placa placa={o} /></button>
              ))}
            </div>
          )}
          <dl className={`m-0 flex flex-wrap gap-x-4 gap-y-1 ${AYUDA}`}>
            {lecturas.map(([r, i]) => <div key={r} className="flex gap-1"><dt>{r}:</dt><dd className="m-0 font-semibold">{c.x.fuentes[i] ? pinta(c.x.fuentes[i]) : 'sin placa'}</dd></div>)}
          </dl>
          {nota && <p role="status">{nota}</p>}
        </div>

        {hay.length === 1 && (
          <div className="flex flex-wrap items-center gap-3 rounded-[9px] p-3" style={{ background: 'var(--kit-hover)' }}>
            <Placa placa={hay[0].placa!} />
            <div><p className="m-0 font-semibold" style={{ color: 'var(--color-text-primary)' }}>{hay[0].idFlit}</p><p className="m-0 text-xs">{hay[0].tipoTramite} · {hay[0].flitEstado}</p></div>
          </div>
        )}
        {hay.length > 1 && (
          <fieldset className="space-y-1 rounded-[9px] p-3" style={{ background: 'var(--kit-hover)' }}>
            <legend className="sr-only">Trámites de esta placa</legend>
            {hay.map((t) => (
              <label key={t.tramiteId} className="flex min-h-9 cursor-pointer items-center gap-2" style={{ color: 'var(--color-text-primary)' }}>
                <input type="radio" name="rev-tramite" className="flit-focus h-4 w-4 accent-[var(--kit-azul)]" checked={elegido?.tramiteId === t.tramiteId} onChange={() => { onBorrador({ ...borrador, tramiteId: t.tramiteId }); }} />
                <span className="font-semibold">{t.idFlit}</span> {t.tipoTramite}
              </label>
            ))}
          </fieldset>
        )}

        {pide && (
          <div className="space-y-2">
            <label htmlFor="rev-motivo" className={`block ${ROTULO}`}>{pide}</label>
            <input id="rev-motivo" ref={motivoRef} className={flitInp} value={motivo} maxLength={500} autoComplete="off" onChange={(e) => setMotivo(e.target.value)} />
            <p className={AYUDA}>Mínimo 5 caracteres, sin datos personales.</p>
          </div>
        )}

        <fieldset className="space-y-1">
          <legend className={ROTULO}>¿Qué es este documento?</legend>
          <div className="flex flex-wrap gap-4">
            {([[true, 'Comprobante de pago'], [false, 'Documentación del trámite']] as const).map(([v, r]) => (
              <label key={r} className="flex cursor-pointer items-center gap-2 text-sm text-[color:var(--color-text-primary)]"><input type="radio" name="rev-pago" checked={esPago === v} onChange={() => setEsPago(v)} className="flit-focus h-4 w-4 accent-[var(--kit-azul)]" />{r}</label>
            ))}
          </div>
        </fieldset>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1 sm:col-span-2">
            <label htmlFor="rev-concepto" className={ROTULO}>Concepto <span aria-hidden="true">*</span></label>
            <select id="rev-concepto" className={flitInp} value={concepto} onChange={(e) => setConcepto(e.target.value as ConceptoCosto)}>
              {CONCEPTOS_COSTO.map((k) => <option key={k} value={k}>{CONCEPTO_COSTO_LABEL[k]}</option>)}
            </select>
          </div>
          {campos.map((k) => {
            const chip = chipConfianza(k);
            return (
              <div key={k.campo} className="space-y-1">
                <div className="flex min-h-6 items-center justify-between gap-2">
                  <label htmlFor={`rev-${k.campo}`} className={ROTULO}>{k.campo === 'valorTotal' ? 'Valor' : labelCampo(k.campo)}</label>
                  {chip.texto !== 'Alta' && <StatusChip tone={chip.tono}>{chip.texto}</StatusChip>}
                </div>
                <input id={`rev-${k.campo}`} className={flitInp} value={valores[k.campo]} onChange={(e) => setValores((v) => ({ ...v, [k.campo]: e.target.value }))} />
              </div>
            );
          })}
        </div>
      </div>

      <div className="shrink-0 border-t border-[color:var(--color-border)] pt-3">
        {descarte !== null ? (
          <div className="space-y-2" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setDescarte(null); } }}>
            <label htmlFor="rev-descarte" className={ROTULO}>Motivo del descarte</label>
            <div className="flex flex-wrap gap-2">{CAUSAS.map((k) => <FlitPillButton key={k} active={descarte === k} pressed={descarte === k} onClick={() => setDescarte(k)}>{k}</FlitPillButton>)}</div>
            <input id="rev-descarte" className={flitInp} value={descarte} placeholder="O escribe otro" autoComplete="off" onChange={(e) => setDescarte(e.target.value)} />
            <div className="flex flex-wrap items-center justify-end gap-3">
              <GradientButton type="button" variant="secondary" onClick={() => setDescarte(null)}>Cancelar</GradientButton>
              <GradientButton type="button" variant="alerta" disabled={descarte.trim().length < 5} onClick={() => { descartar(c, descarte.trim()); onResuelto('Descartado'); }}>Descartar</GradientButton>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-end gap-3">
            <p role="status" className="m-0 min-w-0 flex-1 text-xs max-sm:basis-full">
              {falta && !aviso ? falta : aviso ? <span className="font-semibold text-[color:var(--kit-verde-texto)]">{aviso}</span> : <span className="hidden sm:inline">Enter aplica · Alt+S salta · Alt+R relee</span>}
            </p>
            <button type="button" className={claseBoton('alerta')} data-variante="alerta" onClick={() => setDescarte('')}>Descartar</button>
            {quedan > 1 && <GradientButton type="button" variant="secondary" onClick={onSaltar}>Saltar</GradientButton>}
            <button ref={primariaRef} type="submit" className={claseBoton('primary')} data-variante="primario" disabled={!listo}>{esPago ? 'Aplicar' : 'Adjuntar'}{quedan > 1 ? ' y seguir' : ''}</button>
          </div>
        )}
      </div>
    </form>
  );
}
