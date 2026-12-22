// Bug #15217 — una fila de la cola (UX `docs/ux/bug-15217-asociacion-manual-slim.md`). Un pendiente que necesita ayuda se resuelve
// aquí mismo: placa, trámite, concepto y «Aplicar»; el detalle es opcional. Lo que espera a su trámite, lo aplicado y lo que este
// usuario no puede aplicar (`resolucion` nula) van en texto. Sin uuid, sin VIN completo y sin remitente en el DOM.
import { useId, useRef, useState } from 'react';
import {
  CONCEPTO_COSTO_LABEL, CONCEPTOS_COSTO, TIPO_DOCUMENTO_COMPROBANTE_LABEL, type ComprobanteListaDto, type ConceptoCosto,
} from '@operaciones/shared-types';
import {
  ASOCIACION_COMPROBANTE_LABEL, MOTIVO_MAX, TONO_ASOCIACION, asociacionDe, hrefVerTramite, llaveLeida, pesosComprobante, textoAsociacion, textoPaginas,
} from '../../../lib/comprobantes';
import { evaluarFila, necesitaAyuda, preguntaMotivo, textoFalta, textoReintento, textosFila, type Borrador } from '../../../lib/comprobantesResolucion';
import GradientButton from '../../flit/GradientButton';
import { MenuFila, type OpcionMenuFila } from '../../flit/MenuFila';
import StatusChip from '../../flit/StatusChip';
import { FlitTr, flitBtnSecondarySm } from '../../flit/flitPageKit';
import CeldaPlacaTramite from './CeldaPlacaTramite';
import { CAMPO_FILA, COLOR_SUGERIDO, LINEA, SUAVE, SUGERIDO, TINTA } from './estilosFila';
import type { PonerBorrador } from './useBorradores';

const TD = 'px-2 py-3 align-top text-sm xl:px-3';

/** Lo que la página sabe hacer con un pendiente; igual para todas las filas. */
export interface OperacionesFila {
  /** Pastilla Pendientes: la columna es «Qué falta» y sobra la etiqueta de estado. */
  vistaPendientes: boolean;
  puedeVer: boolean;
  puedeVerTramites: boolean;
  puedeBuscar: boolean;
  puedeReclasificar: boolean;
  borradorDe: (c: ComprobanteListaDto) => Borrador;
  poner: PonerBorrador;
  /** `true` = falta el motivo. */
  aplicar: (c: ComprobanteListaDto) => Promise<boolean>;
  aplicando: ReadonlySet<string>;
  /** `null` sin la función. Devuelve lo que hay que decir en la fila. */
  releer: ((c: ComprobanteListaDto) => Promise<string>) | null;
  descartar: ((c: ComprobanteListaDto) => void) | null;
  onVer: (c: ComprobanteListaDto) => void;
  onSugerir: (id: string, c: ConceptoCosto) => void;
  /** Para llevar el foco a la siguiente fila al resolver una. */
  registrar: (id: string, el: HTMLElement | null) => void;
}

export default function FilaComprobante({ c, op, conCasilla, seleccionable, marcada, onMarcar }: {
  c: ComprobanteListaDto; op: OperacionesFila; conCasilla: boolean; seleccionable: boolean; marcada: boolean; onMarcar: (id: string) => void;
}) {
  const id = useId();
  const motivoRef = useRef<HTMLInputElement>(null);
  const [leyendo, setLeyendo] = useState(false);
  const [nota, setNota] = useState('');
  const pendiente = c.estado === 'pendiente';
  const editable = necesitaAyuda(c);
  const b = op.borradorDe(c);
  const ev = evaluarFila(c, b);
  const { titulo, paso } = textosFila(c, b, ev, { buscar: op.puedeBuscar, releer: !!op.releer });
  const concepto = editable ? b.concepto : c.concepto;
  const parece = c.sugerenciaConcepto && c.sugerenciaConcepto !== concepto ? c.sugerenciaConcepto : null;
  const paginas = textoPaginas(c.paginas);
  const nombre = `${c.archivo.nombre}${paginas ? ` ${paginas}` : ''}`;
  const enviando = op.aplicando.has(c.id);
  const verMotivo = editable && b.pideMotivo && ev.causa;

  const aplicar = async () => { if (await op.aplicar(c)) setTimeout(() => motivoRef.current?.focus(), 0); };
  const { releer: releerFila } = op;
  const releer = releerFila && (async () => {
    if (leyendo) return;
    setLeyendo(true); setNota('');
    setNota(await releerFila(c));
    setLeyendo(false);
  });
  const espera = pendiente && !!c.resolucion?.espera;
  const menu: OpcionMenuFila[] = [
    ...(op.puedeVer ? [{ id: 'ver', texto: 'Ver detalle', onElegir: () => op.onVer(c) }] : []),
    ...(releer && !espera ? [{ id: 'releer', texto: leyendo ? 'Releyendo…' : 'Releer', onElegir: () => void releer() }] : []),
    ...(op.descartar ? [{ id: 'descartar', texto: 'Descartar', tono: 'peligro' as const, onElegir: () => op.descartar?.(c) }] : []),
  ];
  const ponerConcepto = (k: ConceptoCosto | null) => op.poner(c, { concepto: k, causasApi: [], error: '' });
  const asociacion = asociacionDe(c);

  return (
    <FlitTr marcada={marcada}>
      {conCasilla && (
        <td className={TD}>
          {seleccionable && (
            <span className={LINEA}>
              <input type="checkbox" className="flit-focus size-4" checked={marcada} onChange={() => onMarcar(c.id)} aria-label={`Seleccionar ${nombre}`} />
            </span>
          )}
        </td>
      )}
      <td className={TD}>
        <div>
          {op.puedeVer ? (
            <button type="button" ref={editable ? undefined : (el) => op.registrar(c.id, el)} title={c.archivo.nombre} aria-label={`Ver ${nombre}`} onClick={() => op.onVer(c)}
              className={`${LINEA} flit-focus max-w-full rounded text-left font-semibold underline-offset-4 hover:underline max-lg:ml-auto`} style={{ color: 'var(--color-action)' }}>
              <span className="block max-w-[13rem] truncate lg:max-w-[9rem] xl:max-w-[13rem]">{c.archivo.nombre}</span>
            </button>
          ) : <span className={`${LINEA} font-semibold max-lg:justify-end`} style={TINTA}><span className="block max-w-[13rem] truncate" title={c.archivo.nombre}>{c.archivo.nombre}</span></span>}
          <span className="block text-xs" style={SUAVE}>
            {[c.tipoDocumento ? TIPO_DOCUMENTO_COMPROBANTE_LABEL[c.tipoDocumento] : 'Sin identificar', sinPago(c), paginas, c.origenCarga === 'correo' && 'Por correo'].filter(Boolean).join(' · ')}
          </span>
        </div>
      </td>
      <td className={TD}>
        <div className="lg:min-w-[8.5rem] xl:min-w-[13rem]">
          {!op.vistaPendientes && <StatusChip tone={TONO_ASOCIACION[asociacion]}>{ASOCIACION_COMPROBANTE_LABEL[asociacion]}</StatusChip>}
          {pendiente ? (
            <>
              <span className={`${LINEA} max-lg:justify-end ${op.vistaPendientes ? 'font-medium' : ''}`} style={TINTA}>{editable ? titulo : textoFalta(c)}</span>
              {editable && paso && <span className="block text-xs" style={SUAVE}>{paso}</span>}
              {(espera || (editable && c.resolucion?.falta === 'placa_no_existe' && c.resolucion.diasReintento !== null && !ev.aplicable)) && (
                <span className="block text-xs" style={SUAVE}>{textoReintento(c.resolucion?.diasReintento ?? null)}.</span>
              )}
            </>
          ) : <span className="mt-1 block text-xs" style={SUAVE}>{textoAsociacion(c)}</span>}
          {verMotivo && (
            <div className="mt-2 space-y-1 text-left">
              <label htmlFor={`${id}-motivo`} className="block text-[0.8125rem] font-semibold" style={TINTA}>{preguntaMotivo(verMotivo, c.resolucion?.seguro)}</label>
              <input id={`${id}-motivo`} ref={motivoRef} className={CAMPO_FILA} maxLength={MOTIVO_MAX} autoComplete="off" value={b.motivo}
                aria-describedby={`${id}-motivo-ayuda`} onChange={(e) => op.poner(c, { motivo: e.target.value, error: '' })}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (!e.repeat) void aplicar(); } }} />
              <span id={`${id}-motivo-ayuda`} className="block text-xs" style={SUAVE}>Mínimo 5 caracteres, sin datos personales.</span>
            </div>
          )}
          {b.error && <p role="alert" className="m-0 mt-1 text-xs text-[color:var(--kit-rojo-texto)]">{b.error}</p>}
        </div>
      </td>
      <td className={TD}>
        {editable
          ? <CeldaPlacaTramite c={c} b={b} ev={ev} poner={op.poner} puedeBuscar={op.puedeBuscar} releer={releer ? { leyendo, nota, onReleer: () => void releer() } : null}
              onEnter={() => void aplicar()} registrar={(el) => op.registrar(c.id, el)} />
          : <PlacaEnTexto c={c} puedeVerTramites={op.puedeVerTramites} />}
      </td>
      <td className={TD}>
        {editable ? (
          <div className="space-y-1.5 text-left lg:w-[11.5rem]">
            <select className={`${CAMPO_FILA} !px-2.5`} aria-label={`Concepto de ${c.archivo.nombre}`} value={b.concepto ?? ''} onChange={(e) => ponerConcepto((e.target.value || null) as ConceptoCosto | null)}>
              {!b.concepto && <option value="">Elige el concepto…</option>}
              {CONCEPTOS_COSTO.map((k) => <option key={k} value={k}>{CONCEPTO_COSTO_LABEL[k]}</option>)}
            </select>
            {parece && (
              <button type="button" className={SUGERIDO} style={COLOR_SUGERIDO} onClick={() => ponerConcepto(parece)}>
                ¿Es {CONCEPTO_COSTO_LABEL[parece].toLowerCase().replace('soat', 'SOAT')}?<span className="sr-only"> Cambiar el concepto de {c.archivo.nombre}</span>
              </button>
            )}
          </div>
        ) : (
          <div>
            <span className={`${LINEA} max-lg:justify-end`} style={TINTA}>{concepto ? CONCEPTO_COSTO_LABEL[concepto] : '—'}</span>
            {parece && (c.estado === 'aplicado' && op.puedeReclasificar ? (
              <button type="button" className={SUGERIDO} style={COLOR_SUGERIDO} title="El documento parece de otro concepto. Pulsa para cambiar el concepto." onClick={() => op.onSugerir(c.id, parece)}>
                Parece: {CONCEPTO_COSTO_LABEL[parece]}<span className="sr-only">. El documento parece de otro concepto; abre el cambio de concepto de {nombre}</span>
              </button>
            ) : (
              <span className="block text-xs" style={SUAVE} title="El documento parece de otro concepto">
                Parece: {CONCEPTO_COSTO_LABEL[parece]}<span className="sr-only">. El documento parece de otro concepto</span>
              </span>
            ))}
          </div>
        )}
      </td>
      <td className={`${TD} whitespace-nowrap`}><span className={`${LINEA} justify-end tabular-nums`} style={TINTA}>{pesosComprobante(c.valor)}</span></td>
      <td className={TD}>
        <span className="flex min-h-10 items-center justify-end gap-2 whitespace-nowrap">
          {editable && ev.aplicable && (
            // `aria-busy` y no `disabled`: apagarlo perdería el foco de quien lo pulsó con el teclado.
            <GradientButton size="sm" variant="secondary" aria-busy={enviando || undefined} aria-label={`${enviando ? 'Aplicando' : 'Aplicar'} ${nombre}`} onClick={() => void aplicar()}>
              {enviando ? 'Aplicando…' : 'Aplicar'}
            </GradientButton>
          )}
          {pendiente
            ? <MenuFila etiqueta={`Acciones de ${nombre}`} opciones={menu} />
            : op.puedeVer && <button type="button" className={flitBtnSecondarySm} aria-label={`Ver detalle de ${nombre}`} onClick={() => op.onVer(c)}>Ver detalle</button>}
        </span>
      </td>
    </FlitTr>
  );
}

/** Lo que matiza el tipo de documento. «No es un pago» ya lo dice el tipo. El sello solo dice algo de un impuesto, aunque el API lo mande siempre. */
function sinPago(c: ComprobanteListaDto): string | null {
  if (c.estado === 'pendiente' && c.concepto === 'impuesto' && c.resolucion?.seguro.selloNegado) return 'Sin pago';
  return c.esPago === false && c.tipoDocumento !== 'documento_no_pago' ? 'Documentación' : null;
}

function PlacaEnTexto({ c, puedeVerTramites }: { c: ComprobanteListaDto; puedeVerTramites: boolean }) {
  const candidatos = c.resolucion?.candidatos ?? [];
  const t = c.tramite ?? (candidatos.length === 1 ? candidatos[0] : null);
  const href = puedeVerTramites ? hrefVerTramite(t) : null;
  if (!t) return <span className={`${LINEA} font-semibold max-lg:justify-end`} style={TINTA}>{llaveLeida(c) ?? '—'}</span>;
  return (
    <div>
      <span className={`${LINEA} font-semibold max-lg:justify-end`} style={TINTA}>{t.placa ?? t.idFlit}</span>
      <span className="block text-xs" style={SUAVE}>
        {t.placa && t.idFlit}
        {href && <>{' · '}<a href={href} target="_blank" rel="noopener" className="flit-focus rounded underline" style={{ color: 'var(--color-action)' }} aria-label={`Ver trámite ${t.idFlit}`}>Ver trámite ↗</a></>}
      </span>
    </div>
  );
}
