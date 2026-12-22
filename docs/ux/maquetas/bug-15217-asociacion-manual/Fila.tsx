import { useState } from 'react';
import { CONCEPTO_COSTO_LABEL, CONCEPTOS_COSTO, TIPO_DOCUMENTO_COMPROBANTE_LABEL, type ComprobanteListaDto, type ConceptoCosto } from '@operaciones/shared-types';
import FlitModal from '@/components/flit/FlitModal';
import GradientButton from '@/components/flit/GradientButton';
import { MenuFila, type OpcionMenuFila } from '@/components/flit/MenuFila';
import StatusChip from '@/components/flit/StatusChip';
import { FlitPillButton, FlitTr, flitBtnSecondarySm, flitInp } from '@/components/flit/flitPageKit';
import { ASOCIACION_COMPROBANTE_LABEL, TONO_ASOCIACION, asociacionDe, hrefVerTramite, pesosComprobante, textoAsociacion, textoEsPago, textoPaginas } from '@/lib/comprobantes';
import { pinta, type Comp } from './datos';
import { borradorInicial, evaluar, limpiar, releer, type Borrador } from './logica';

const TD = 'px-2 py-3 align-top text-sm xl:px-3';
/** Primera línea de cada celda a la altura de los campos: placa, concepto, valor y botones quedan alineados. */
const LINEA = 'flex min-h-10 items-center';
const CAMPO = `${flitInp} h-10 !py-0`;
const NOTA = 'mt-1 block text-xs';
const tinta = { color: 'var(--color-text-primary)' } as const;
const suave = { color: 'var(--color-text-secondary)' } as const;
const SUGERIDO = 'flit-focus inline-flex min-h-8 items-center whitespace-nowrap rounded-[9px] border px-1.5 text-[0.8125rem] font-semibold transition-colors hover:bg-[var(--kit-hover)]';
const COLOR_SUGERIDO = { borderColor: 'var(--color-border-control)', color: 'var(--color-action)' } as const;
const CAUSAS = ['Está repetido', 'No es de un trámite', 'No se puede leer'];

/** Qué hacer ahora: siempre una sola frase, la del siguiente paso. */
function siguiente(c: Comp, b: Borrador): string {
  const { hay, elegido, opciones } = evaluar(c, b);
  if (elegido && c.x.liq) return 'Si ya se pagó, aplícala y escribe el motivo.';
  if (elegido) return 'Compara la placa con el documento.';
  if (hay.length > 1) return 'Elige el trámite.';
  if (opciones.length > 1) return 'Elige la placa que ves en el documento.';
  if (opciones.length === 1) return 'Confirma la placa sugerida.';
  return b.q.length >= 6 ? 'No hay un trámite con esa placa.' : 'Escribe la placa o vuelve a leerlo.';
}

interface Props {
  c: ComprobanteListaDto; vistaPendientes: boolean; puedeVer: boolean; puedeVerTramites: boolean; onVer: (id: string) => void;
  seleccionable: boolean; marcada: boolean; onMarcar: (id: string) => void; conCasilla: boolean;
  puedeReclasificar: boolean; onSugerir: (id: string, c: ConceptoCosto) => void;
  borradorDe: (c: Comp) => Borrador; ponerBorrador: (id: string, b: Borrador) => void; aplicarFila: (c: Comp) => void; onDescartar: (c: Comp) => void;
}
export default function FilaComprobante(p: Props) {
  const { vistaPendientes, onVer } = p;
  const c = p.c as Comp;
  const [leyendo, setLeyendo] = useState(false);
  const [nota, setNota] = useState('');
  const pendiente = c.estado === 'pendiente';
  const editable = pendiente && !c.x.solo;
  const b = p.borradorDe(c);
  const poner = (x: Partial<Borrador>) => p.ponerBorrador(c.id, { ...b, ...x });
  const { hay, elegido, opciones, pide } = evaluar(c, b);
  const concepto = b.concepto ?? c.concepto;
  const inicial = borradorInicial(c);
  const resuelto = editable && !!elegido && (b.q !== inicial.q || !!b.tramiteId || (!!b.concepto && b.concepto !== c.concepto));
  const faltaMotivo = editable && !!pide && !!b.pideVisto && (b.motivo ?? '').trim().length < 5;
  const paginas = textoPaginas(c.paginas);
  const nombre = `${c.archivo.nombre}${paginas ? ` ${paginas}` : ''}`;
  const asociacion = asociacionDe(c);
  const href = p.puedeVerTramites ? hrefVerTramite(c.tramite) : null;
  const parece = c.sugerenciaConcepto && c.sugerenciaConcepto !== concepto ? c.sugerenciaConcepto : null;
  const leer = async () => {
    setLeyendo(true); setNota('');
    const vista = c.x.relee;
    if (await releer(c)) { poner({ q: vista!, tramiteId: null }); window.dispatchEvent(new Event('releido')); } else setNota('La lectura no cambió.');
    setLeyendo(false);
  };
  const menu: OpcionMenuFila[] = [
    { id: 'ver', texto: 'Ver detalle', onElegir: () => onVer(c.id) },
    { id: 'releer', texto: 'Releer', onElegir: () => void leer() },
    { id: 'descartar', texto: 'Descartar', tono: 'peligro', onElegir: () => p.onDescartar(c) },
  ];
  const verReleer = editable && !hay.length && !opciones.length;

  return (
    <FlitTr marcada={p.marcada}>
      {p.conCasilla && (
        <td className={TD}>
          {p.seleccionable && <span className={LINEA}><input type="checkbox" className="flit-focus size-4" checked={p.marcada} onChange={() => p.onMarcar(c.id)} aria-label={`Seleccionar ${nombre}`} /></span>}
        </td>
      )}
      <td className={TD}>
        <div>
          {p.puedeVer ? (
            <button type="button" className={`${LINEA} flit-focus max-w-full rounded text-left font-semibold underline-offset-4 hover:underline max-lg:ml-auto`} style={{ color: 'var(--color-action)' }} title={c.archivo.nombre} aria-label={`Ver ${nombre}`} onClick={() => onVer(c.id)}>
              <span className="block max-w-[13rem] truncate lg:max-w-[9rem] xl:max-w-[13rem]">{c.archivo.nombre}</span>
            </button>
          ) : <span className={`${LINEA} font-semibold`} style={tinta}>{c.archivo.nombre}</span>}
          <span className="block text-xs" style={suave}>
            {c.tipoDocumento ? TIPO_DOCUMENTO_COMPROBANTE_LABEL[c.tipoDocumento] : 'Sin identificar'}{c.x.liq && !c.esPago ? ' · Sin pago' : c.esPago === false ? ` · ${textoEsPago(c.esPago)}` : ''}{paginas ? ` · ${paginas}` : ''}{c.origenCarga === 'correo' ? ' · Por correo' : ''}
          </span>
        </div>
      </td>
      <td className={TD}>
        <div className="lg:min-w-[8.5rem] xl:min-w-[16rem]">
          {!vistaPendientes && <StatusChip tone={TONO_ASOCIACION[asociacion]}>{ASOCIACION_COMPROBANTE_LABEL[asociacion]}</StatusChip>}
          {pendiente ? (
            <>
              <span className={`${LINEA} max-lg:justify-end ${vistaPendientes ? 'font-medium' : ''}`} style={tinta}>{faltaMotivo ? 'Falta el motivo' : resuelto ? 'Listo para aplicar' : textoAsociacion(c)}</span>
              {!resuelto && !faltaMotivo && <span className="block text-xs" style={suave}>{c.x.solo ? `${c.x.solo}.` : siguiente(c, b)}</span>}
            </>
          ) : <span className={NOTA} style={suave}>{textoAsociacion(c)}</span>}
          {editable && pide && b.pideVisto && (
            <div className="mt-2 space-y-1 text-left">
              <label htmlFor={`motivo-${c.id}`} className="block text-[0.8125rem] font-semibold" style={tinta}>{pide}</label>
              <input id={`motivo-${c.id}`} className={CAMPO} placeholder="Mínimo 5 caracteres" maxLength={500} autoComplete="off" value={b.motivo ?? ''}
                onChange={(e) => poner({ motivo: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') p.aplicarFila(c); }} />
            </div>
          )}
        </div>
      </td>
      <td className={TD}>
        {editable ? (
          <div className="space-y-1.5 text-left lg:w-[10rem] xl:w-[12.5rem]">
            <input type="text" className={`${CAMPO} font-semibold`} aria-label={`Placa o ID FLIT de ${c.archivo.nombre}`} placeholder="Placa o ID FLIT" autoComplete="off" value={b.q}
              onChange={(e) => poner({ q: limpiar(e.target.value), tramiteId: null })} onKeyDown={(e) => { if (e.key === 'Enter') p.aplicarFila(c); }} />
            {hay.length === 1 && <span className="block text-xs" style={suave}>{hay[0].idFlit} · {hay[0].tipoTramite}</span>}
            {hay.length > 1 && (
              <select className={`${CAMPO} !px-2.5`} aria-label={`Trámite de ${c.archivo.nombre}`} value={elegido?.tramiteId ?? ''} onChange={(e) => poner({ tramiteId: e.target.value })}>
                <option value="">Elige el trámite…</option>
                {hay.map((t) => <option key={t.tramiteId} value={t.tramiteId}>{t.idFlit} · {t.tipoTramite}</option>)}
              </select>
            )}
            {(opciones.length > 0 || verReleer || nota) && (
              <span className="flex flex-wrap items-center gap-1.5">
                {opciones.map((o) => <button key={o} type="button" className={SUGERIDO} style={COLOR_SUGERIDO} onClick={() => poner({ q: o, tramiteId: null })}>{opciones.length > 1 ? pinta(o) : `¿Es ${pinta(o)}?`}</button>)}
                {verReleer && <button type="button" className={`${SUGERIDO} disabled:opacity-60`} style={COLOR_SUGERIDO} disabled={leyendo} aria-label={`Releer ${c.archivo.nombre}`} onClick={() => void leer()}>{leyendo ? 'Releyendo…' : 'Releer'}</button>}
                {nota && <span role="status" className="text-xs" style={suave}>{nota}</span>}
              </span>
            )}
          </div>
        ) : c.tramite ? (
          <div>
            <span className={`${LINEA} max-lg:justify-end font-semibold`} style={tinta}>{c.tramite.placa ?? c.tramite.idFlit}</span>
            <span className="block text-xs" style={suave}>{c.tramite.idFlit}{href && <> · <a href={href} target="_blank" rel="noopener" className="flit-focus underline" style={{ color: 'var(--color-action)' }} aria-label={`Ver trámite ${c.tramite.idFlit}`}>Ver trámite ↗</a></>}</span>
          </div>
        ) : <span className={`${LINEA} max-lg:justify-end font-semibold`} style={tinta}>{c.placaLeida ?? c.idFlitLeido ?? '—'}</span>}
      </td>
      <td className={TD}>
        {editable ? (
          <div className="space-y-1.5 text-left lg:w-[11.5rem]">
            <select className={`${CAMPO} !px-2.5`} aria-label={`Concepto de ${c.archivo.nombre}`} value={concepto ?? ''} onChange={(e) => poner({ concepto: e.target.value as ConceptoCosto })}>
              {CONCEPTOS_COSTO.map((k) => <option key={k} value={k}>{CONCEPTO_COSTO_LABEL[k]}</option>)}
            </select>
            {parece && <button type="button" className={SUGERIDO} style={COLOR_SUGERIDO} aria-label={`Parece: ${CONCEPTO_COSTO_LABEL[parece]}. Cambiar el concepto de ${c.archivo.nombre}`} onClick={() => poner({ concepto: parece })}>¿Es {CONCEPTO_COSTO_LABEL[parece].toLowerCase()}?</button>}
          </div>
        ) : (
          <div>
            <span className={`${LINEA} max-lg:justify-end`} style={tinta}>{concepto ? CONCEPTO_COSTO_LABEL[concepto] : '—'}</span>
            {parece && p.puedeReclasificar && c.estado === 'aplicado' && <button type="button" className={SUGERIDO} style={COLOR_SUGERIDO} onClick={() => p.onSugerir(c.id, parece)}>Parece: {CONCEPTO_COSTO_LABEL[parece]}</button>}
          </div>
        )}
      </td>
      <td className={`${TD} whitespace-nowrap`}><span className={`${LINEA} justify-end tabular-nums`} style={tinta}>{pesosComprobante(c.valor)}</span></td>
      <td className={TD}>
        <span className="flex min-h-10 items-center justify-end gap-2 whitespace-nowrap">
          {editable && elegido && <GradientButton size="sm" variant="secondary" aria-label={`Aplicar ${nombre}`} onClick={() => p.aplicarFila(c)}>Aplicar</GradientButton>}
          {editable ? <MenuFila etiqueta={`Acciones de ${nombre}`} opciones={menu} />
            : pendiente ? <MenuFila etiqueta={`Acciones de ${nombre}`} opciones={menu.filter((o) => o.id !== 'releer')} />
            : p.puedeVer && <button type="button" className={flitBtnSecondarySm} aria-label={`Ver detalle de ${nombre}`} onClick={() => onVer(c.id)}>Ver detalle</button>}
        </span>
      </td>
    </FlitTr>
  );
}

export function DialogoDescartar({ c, onCerrar, onDescartar }: { c: Comp; onCerrar: () => void; onDescartar: (motivo: string) => void }) {
  const [m, setM] = useState('');
  return (
    <FlitModal title="Descartar comprobante" onClose={onCerrar}>
      <div className="grid gap-5">
        <p className="m-0 text-sm" style={suave}><strong style={tinta}>{c.archivo.nombre}</strong> saldrá de Pendientes y no se aplicará a ningún trámite. Lo encuentras en Descartados.</p>
        <div className="grid gap-2">
          <label htmlFor="fila-descarte" className="block text-[0.8125rem] font-semibold" style={tinta}>Motivo</label>
          <div className="flex flex-wrap gap-2">{CAUSAS.map((k) => <FlitPillButton key={k} active={m === k} pressed={m === k} onClick={() => setM(k)}>{k}</FlitPillButton>)}</div>
          <input id="fila-descarte" className={flitInp} value={m} placeholder="O escribe otro" autoComplete="off" onChange={(e) => setM(e.target.value)} />
        </div>
        <div className="flex flex-wrap justify-end gap-3">
          <GradientButton type="button" variant="secondary" onClick={onCerrar}>Cancelar</GradientButton>
          <GradientButton type="button" variant="alerta" disabled={m.trim().length < 5} onClick={() => onDescartar(m.trim())}>Descartar</GradientButton>
        </div>
      </div>
    </FlitModal>
  );
}
