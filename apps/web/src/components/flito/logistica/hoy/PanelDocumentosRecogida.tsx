// Épica #15021 (bloque 1) — «Ver documentos» de una recogida (panel lateral) y el diálogo «Liberar OT» ([OT-ABIERTA]).
// Lo que lleva cada mensajero, OT por OT. Mientras el mensajero no haya empezado (OT `enviada`), Operaciones devuelve a
// pendientes un documento («Devolver a pendientes», sin motivo) o todos los de una OT («Liberar OT», con motivo, en un
// diálogo del kit encima del panel: el kit apila modales y Escape cierra solo el de arriba). Un botón por fila y no el
// ⋮: `MenuFila` cuelga de <body> con z-[55] y queda debajo del panel (spec N1).
//
// Bloque 2 [P11] (spec §5.3, delta G9): una OT `iniciada` dice desde cuándo («El mensajero empezó a las …») y ya no se
// devuelve ni se libera; una `cerrada` conserva sus documentos. En las dos, cada fila dice su estado («Recogido», «No
// estaba», «Por marcar», «Agregado por el mensajero»), que sale de `GET …/ots/:otId/items`: en «Hoy» solo viaja lo que
// espera, y lo marcado sale del pool. Las `enviada` se pintan como en el bloque 1, con lo que ya trae «Hoy».
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { MAX_MOTIVO_RECOGIDA, type DocumentoHoyDto, type ItemOtDto, type OtRecogidaDto } from '@operaciones/shared-types';
import Drawer from '../../../flit/Drawer';
import FlitModal from '../../../flit/FlitModal';
import Placa from '../../../flit/Placa';
import { Vacio } from '../../../flit/Cargador';
import { flitBtnPrimary, flitBtnSecondary, flitBtnSecondarySm, flitInp } from '../../../flit/flitPageKit';
import { recogidaApi } from '../../../../lib/recogidaApi';
import {
  cuandoRecogida, etiquetaRecogida, horaBogota, llaveDe, nombreOt, plural, porMensajero, type RecogidaVista,
} from '../../../../lib/recogidaHoy';
import { Botonera, ChipAvance, ROTULO, TINTA_1, TINTA_2, objetoDoc, totalOt } from './piezasHoy';
import { nombreDocumento } from '../../../../lib/documentosRecogida';

const nombreOtDe = (ot: OtRecogidaDto) => nombreOt(ot.organismoNombre, ot.proveedor.nombre);

/** Nombre accesible de «Liberar OT» (también es el destino del foco tras liberar la OT vecina). */
export const etiquetaLiberar = (ot: OtRecogidaDto, vista: RecogidaVista) =>
  `Liberar la OT ${nombreOtDe(ot)} de la recogida ${etiquetaRecogida(vista)}`;
/** Nombre accesible de «Devolver a pendientes» de un documento (destino del foco tras devolver el vecino). */
export const etiquetaDevolver = (d: DocumentoHoyDto) => `Devolver a pendientes ${objetoDoc(d)}`;

/** Las OT del panel en el orden en que se ven: por mensajero y, dentro, por organismo. */
export const otsDelPanel = (vista: RecogidaVista) => porMensajero(vista).flatMap((m) => m.ots);

function ModalLiberarOt({ vista, ot, docs, ocupado, error, onCerrar, onConfirmar }: {
  vista: RecogidaVista; ot: OtRecogidaDto; docs: number; ocupado: boolean; error: string | null;
  onCerrar: () => void; onConfirmar: (motivo: string) => void;
}) {
  const [motivo, setMotivo] = useState('');
  const id = useId();
  const mensajero = ot.mensajero.nombre;
  const ultima = vista.ots.length === 1;
  return (
    <FlitModal title="Liberar OT" antetitulo={`Recogida ${vista.recogida.numero} · ${cuandoRecogida(vista)}`}
      icono="devolucion" onClose={onCerrar} cierreBloqueado={ocupado}>
      <p className={`m-0 text-sm font-semibold ${TINTA_1}`}>{nombreOtDe(ot)}</p>
      <p className={`m-0 mt-1 text-sm ${TINTA_2}`}>{plural(docs, 'documento', 'documentos')} con {mensajero}</p>
      <div className="mt-4">
        <label htmlFor={id} className={ROTULO}>Motivo (obligatorio)</label>
        {/* Sin autoFocus (spec N19): el kit enfoca el diálogo y, al cerrar, el foco vuelve a «Liberar OT». */}
        <input id={id} type="text" maxLength={MAX_MOTIVO_RECOGIDA} className={flitInp} value={motivo} disabled={ocupado}
          placeholder="Ej.: nadie pudo ir al organismo" aria-describedby={`${id}-efecto`} onChange={(e) => setMotivo(e.target.value)} />
      </div>
      <p id={`${id}-efecto`} className={`mb-0 mt-3 text-sm ${TINTA_2}`}>
        {docs === 1
          ? `Su documento vuelve a pendientes, con sus días contados, y ${mensajero} ya no lo recoge.`
          : `Sus ${docs} documentos vuelven a pendientes, con sus días contados, y ${mensajero} ya no los recoge.`}
        {ultima && ` Es la única OT que le queda a la recogida ${vista.recogida.numero}: la recogida queda anulada.`}
      </p>
      {error && <p role="alert" className="mb-0 mt-3 text-sm text-[color:var(--flit-danger-ink)]">{error}</p>}
      <Botonera>
        <button type="button" className={`${flitBtnSecondary} w-full sm:w-auto`} disabled={ocupado} onClick={onCerrar}>Cancelar</button>
        <button type="button" className={`${flitBtnPrimary} w-full sm:w-auto`} disabled={ocupado || !motivo.trim()}
          aria-busy={ocupado || undefined} onClick={() => onConfirmar(motivo.trim())}>
          {ocupado ? 'Liberando…' : 'Liberar OT'}
        </button>
      </Botonera>
    </FlitModal>
  );
}

/** OT de las que el panel pide el estado de cada documento: las que el mensajero ya empezó. */
const conSeguimiento = (ot: OtRecogidaDto) => ot.estado === 'iniciada' || ot.estado === 'cerrada';

type ItemsOt = { estado: 'cargando' } | { estado: 'error' } | { estado: 'ok'; items: ItemOtDto[] };

/** Lee los documentos de las OT empezadas; vuelve a leer cuando «Hoy» trae otro avance de la misma OT. */
function useItemsDeOts(ots: readonly OtRecogidaDto[]) {
  const [porOt, setPorOt] = useState<Record<string, ItemsOt>>({});
  const vivo = useRef(true);
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);
  // Al releer, lo que ya se ve se queda en pantalla (sin parpadeo); si la relectura falla, también.
  const leer = useCallback((otId: string) => {
    setPorOt((p) => (p[otId]?.estado === 'ok' ? p : { ...p, [otId]: { estado: 'cargando' } }));
    recogidaApi.itemsDeOt(otId).then(
      (items) => { if (vivo.current) setPorOt((p) => ({ ...p, [otId]: { estado: 'ok', items: Array.isArray(items) ? items : [] } })); },
      () => { if (vivo.current) setPorOt((p) => (p[otId]?.estado === 'ok' ? p : { ...p, [otId]: { estado: 'error' } })); },
    );
  }, []);
  const firma = ots.filter(conSeguimiento)
    .map((o) => `${o.id}:${o.estado}:${o.cifras.esperados}:${o.cifras.recogidos}:${o.cifras.noEstaba}`).join('|');
  useEffect(() => {
    for (const parte of firma ? firma.split('|') : []) leer(parte.split(':')[0]);
  }, [firma, leer]);
  return { porOt, leer };
}

const ESTADO_ITEM: Partial<Record<ItemOtDto['estado'], string>> = { recogido: 'Recogido', no_estaba: 'No estaba', esperado: 'Por marcar' };
const estadoDeItem = (i: ItemOtDto) => (i.origen === 'extra' ? 'Agregado por el mensajero' : ESTADO_ITEM[i.estado] ?? '');

/** Los documentos de una OT empezada, con su estado, y los cuatro estados de la lectura. */
function ItemsDeOt({ ot, lectura, onReintentar }: { ot: OtRecogidaDto; lectura: ItemsOt | undefined; onReintentar: () => void }) {
  if (!lectura || lectura.estado === 'cargando') {
    return (
      <div role="status" aria-label={`Cargando los documentos de la OT ${nombreOtDe(ot)}`} className="space-y-2 px-3 py-3">
        {[0, 1].map((i) => <div key={i} className="kit-esqueleto h-4 w-56 max-w-full" />)}
      </div>
    );
  }
  if (lectura.estado === 'error') {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-3">
        <p className={`m-0 mr-auto text-sm ${TINTA_1}`}>No pudimos cargar los documentos de esta OT.</p>
        <button type="button" className={flitBtnSecondarySm} onClick={onReintentar}>Reintentar</button>
      </div>
    );
  }
  if (lectura.items.length === 0) return <p className={`m-0 px-3 py-3 text-sm ${TINTA_2}`}>Esta OT ya no tiene documentos.</p>;
  return (
    <ul className="m-0 list-none p-0" aria-label={`Documentos de la OT ${nombreOtDe(ot)}`}>
      {lectura.items.map((i) => (
        <li key={i.itemId} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-[color:var(--color-divider)] px-3 py-2.5 last:border-b-0">
          {i.placa ? <Placa placa={i.placa} /> : <span className={`text-sm ${TINTA_2}`}>Sin placa</span>}
          <span className="min-w-0 flex-[1_1_12rem] text-sm">
            <span className={`block ${TINTA_1}`}>{nombreDocumento(i)}</span>
            <span className={`block text-xs ${TINTA_2}`}>{i.companiaNombre}</span>
          </span>
          <span className={`text-sm font-semibold ${TINTA_1}`}>{estadoDeItem(i)}</span>
        </li>
      ))}
    </ul>
  );
}

export default function PanelDocumentosRecogida({
  vista, puedeOperar, ocupado, devolviendo, liberar, liberando, errorLiberar,
  onCerrar, onDevolver, onAbrirLiberar, onCerrarLiberar, onConfirmarLiberar,
}: {
  vista: RecogidaVista;
  puedeOperar: boolean;
  /** Hay una acción en curso: «Liberar OT» y «Devolver a pendientes» quedan deshabilitados. */
  ocupado: boolean;
  /** Llaves de los documentos que se están devolviendo («Devolviendo…»). */
  devolviendo: readonly string[];
  /** OT del diálogo «Liberar OT» abierto. */
  liberar: OtRecogidaDto | null;
  liberando: boolean;
  errorLiberar: string | null;
  onCerrar: () => void;
  onDevolver: (d: DocumentoHoyDto) => void;
  onAbrirLiberar: (ot: OtRecogidaDto) => void;
  onCerrarLiberar: () => void;
  onConfirmarLiberar: (motivo: string) => void;
}) {
  const r = vista.recogida;
  const grupos = porMensajero(vista);
  const conDocs = r.estado !== 'anulada' && grupos.length > 0;
  const { porOt, leer } = useItemsDeOts(vista.ots);
  const docsLiberar = liberar ? (otsDelPanel(vista).find((o) => o.ot.id === liberar.id)?.docs.length || liberar.cifras.esperados) : 0;
  return (
    <>
      <Drawer title={`Recogida ${r.numero} · ${cuandoRecogida(vista)}`} antetitulo={`Enviada por ${r.enviadaPorNombre}`} onClose={onCerrar}>
        {puedeOperar && conDocs && (
          <p className={`m-0 text-sm ${TINTA_2}`}>
            Mientras el mensajero no haya empezado, puede devolver a pendientes un documento o, con «Liberar OT», todos los de
            una OT: siguen con sus días contados y puede mandarlos en la siguiente recogida.
          </p>
        )}
        {!conDocs ? (
          <Vacio icono="check" texto="Esta recogida se quedó sin documentos." detalle="Quedó anulada; su número no se vuelve a usar." />
        ) : grupos.map((m) => (
          <section key={m.mensajeroId} className="mt-5" aria-label={`${m.nombre} · ${m.proveedorNombre}`}>
            <h3 className={`m-0 text-sm font-semibold ${TINTA_1}`}>
              {m.nombre} · {m.proveedorNombre}
              <span className={`font-normal ${TINTA_2}`}> · {plural(m.ots.reduce((n, o) => n + totalOt(o.ot, o.docs), 0), 'documento', 'documentos')}</span>
            </h3>
            {m.ots.map(({ ot, docs }) => {
              const editable = puedeOperar && ot.estado === 'enviada';
              const seguimiento = conSeguimiento(ot);
              return (
                <div key={ot.id} className="mt-2 rounded-[9px] border border-[color:var(--color-border)]" data-testid={`panel-ot-${ot.id}`}>
                  {/* El título envuelve y el botón (o el avance) se queda a la derecha, en todas las OT a la misma altura. Con
                      el avance, el título pide 12rem: en el celular el chip baja a su línea en vez de partir el nombre en cuatro. */}
                  <div className="border-b border-[color:var(--color-divider)] px-3 py-2">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <h4 className={`m-0 min-w-0 ${seguimiento ? 'grow basis-48' : 'flex-1'} text-sm font-semibold ${TINTA_1}`}>
                        {ot.organismoNombre}
                        <span className={`font-normal ${TINTA_2}`}> · {plural(totalOt(ot, docs), 'documento', 'documentos')}</span>
                      </h4>
                      {seguimiento && <span className="ml-auto max-w-full"><ChipAvance ot={ot} /></span>}
                      {editable && (
                        <button type="button" className={`${flitBtnSecondarySm} flex-none`} disabled={ocupado}
                          aria-label={etiquetaLiberar(ot, vista)} onClick={() => onAbrirLiberar(ot)}>
                          Liberar OT
                        </button>
                      )}
                    </div>
                    {ot.estado === 'iniciada' && ot.iniciadaEn && (
                      <p className={`mb-0 mt-1 text-xs ${TINTA_2}`}>
                        El mensajero empezó a las {horaBogota(ot.iniciadaEn)}: ya no se puede devolver ni liberar.
                      </p>
                    )}
                  </div>
                  {seguimiento ? <ItemsDeOt ot={ot} lectura={porOt[ot.id]} onReintentar={() => leer(ot.id)} /> : (
                  <ul className="m-0 list-none p-0" aria-label={`Documentos de la OT ${nombreOtDe(ot)}`}>
                    {docs.map((d) => {
                      const enCurso = devolviendo.includes(llaveDe(d));
                      return (
                        <li key={llaveDe(d)} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-[color:var(--color-divider)] px-3 py-2.5 last:border-b-0">
                          {d.placa ? <Placa placa={d.placa} /> : <span className={`text-sm ${TINTA_2}`}>Sin placa</span>}
                          <span className={`min-w-0 flex-[1_1_12rem] text-sm ${enCurso ? 'opacity-60' : ''}`}>
                            <span className={`block ${TINTA_1}`}>{nombreDocumento(d)} · {d.tipoTramite ?? 'Trámite'} {d.idFlit}</span>
                            <span className={`block text-xs ${TINTA_2}`}>{d.companiaNombre}</span>
                          </span>
                          {editable && (
                            <button type="button" className={flitBtnSecondarySm} disabled={enCurso || ocupado} aria-busy={enCurso || undefined}
                              aria-label={etiquetaDevolver(d)} onClick={() => onDevolver(d)}>
                              {enCurso ? 'Devolviendo…' : 'Devolver a pendientes'}
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  )}
                </div>
              );
            })}
          </section>
        ))}
      </Drawer>
      {liberar && (
        <ModalLiberarOt vista={vista} ot={liberar} docs={docsLiberar} ocupado={liberando} error={errorLiberar}
          onCerrar={onCerrarLiberar} onConfirmar={onConfirmarLiberar} />
      )}
    </>
  );
}
