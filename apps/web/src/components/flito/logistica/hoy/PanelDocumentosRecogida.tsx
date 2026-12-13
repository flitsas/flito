// Épica #15021 (bloque 1) — «Ver documentos» de una recogida (panel lateral) y el diálogo «Liberar OT» ([OT-ABIERTA]).
// Lo que lleva cada mensajero, OT por OT. Mientras el mensajero no haya empezado (OT `enviada`), Operaciones devuelve a
// pendientes un documento («Devolver a pendientes», sin motivo) o todos los de una OT («Liberar OT», con motivo, en un
// diálogo del kit encima del panel: el kit apila modales y Escape cierra solo el de arriba). Un botón por fila y no el
// ⋮: `MenuFila` cuelga de <body> con z-[55] y queda debajo del panel (spec N1).
import { useId, useState } from 'react';
import { MAX_MOTIVO_RECOGIDA, type DocumentoHoyDto, type OtRecogidaDto } from '@operaciones/shared-types';
import Drawer from '../../../flit/Drawer';
import FlitModal from '../../../flit/FlitModal';
import Placa from '../../../flit/Placa';
import { Vacio } from '../../../flit/Cargador';
import { flitBtnPrimary, flitBtnSecondary, flitBtnSecondarySm, flitInp } from '../../../flit/flitPageKit';
import {
  NOMBRE_DOCUMENTO, cuandoRecogida, etiquetaRecogida, llaveDe, nombreOt, plural, porMensajero, type RecogidaVista,
} from '../../../../lib/recogidaHoy';
import { Botonera, ROTULO, TINTA_1, TINTA_2, objetoDoc } from './piezasHoy';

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
              <span className={`font-normal ${TINTA_2}`}> · {plural(m.total, 'documento', 'documentos')}</span>
            </h3>
            {m.ots.map(({ ot, docs }) => {
              const editable = puedeOperar && ot.estado === 'enviada';
              return (
                <div key={ot.id} className="mt-2 rounded-[9px] border border-[color:var(--color-border)]" data-testid={`panel-ot-${ot.id}`}>
                  {/* El título envuelve y el botón se queda a la derecha, en todas las OT a la misma altura. */}
                  <div className="flex items-center gap-3 border-b border-[color:var(--color-divider)] px-3 py-2">
                    <h4 className={`m-0 min-w-0 flex-1 text-sm font-semibold ${TINTA_1}`}>
                      {ot.organismoNombre}
                      <span className={`font-normal ${TINTA_2}`}> · {plural(docs.length, 'documento', 'documentos')}</span>
                    </h4>
                    {editable && (
                      <button type="button" className={`${flitBtnSecondarySm} flex-none`} disabled={ocupado}
                        aria-label={etiquetaLiberar(ot, vista)} onClick={() => onAbrirLiberar(ot)}>
                        Liberar OT
                      </button>
                    )}
                  </div>
                  <ul className="m-0 list-none p-0" aria-label={`Documentos de la OT ${nombreOtDe(ot)}`}>
                    {docs.map((d) => {
                      const enCurso = devolviendo.includes(llaveDe(d));
                      return (
                        <li key={llaveDe(d)} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-[color:var(--color-divider)] px-3 py-2.5 last:border-b-0">
                          {d.placa ? <Placa placa={d.placa} /> : <span className={`text-sm ${TINTA_2}`}>Sin placa</span>}
                          <span className={`min-w-0 flex-[1_1_12rem] text-sm ${enCurso ? 'opacity-60' : ''}`}>
                            <span className={`block ${TINTA_1}`}>{NOMBRE_DOCUMENTO[d.tipoDocumento]} · {d.tipoTramite ?? 'Trámite'} {d.idFlit}</span>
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
