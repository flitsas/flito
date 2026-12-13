// Épica #15021 (bloque 1) — las recogidas de «Hoy»: las de días anteriores con alguna OT sin cerrar ([OT-ABIERTA]) y las
// enviadas hoy. Cada envío es una recogida numerada con su hora (decisión de David: el envío tiene que verse). La
// tarjeta dice cuántos documentos lleva, de qué organismos y con qué mensajero; «Ver documentos» abre el panel
// (`PanelDocumentosRecogida`) y «Cambiar mensajero» la modal del envío en modo cambio. Una anulada se ve sin acciones.
// Bloque 2 [P11] (spec §5.3): bajo cada mensajero, una línea por OT con su organismo y en qué va («Por empezar · 4»,
// «En curso · 4 de 9», «Cerrada · …»). «Cambiar mensajero» solo con alguna OT `enviada`.
import StatusChip from '../../../flit/StatusChip';
import { FlitCard, flitBtnSecondarySm } from '../../../flit/flitPageKit';
import {
  cuandoRecogida, etiquetaRecogida, plural, porMensajero, type RecogidaVista,
} from '../../../../lib/recogidaHoy';
import { ChipAvance, H2_HOY, TINTA_1, TINTA_2 } from './piezasHoy';

/** Destino de foco de la tarjeta (tras enviar, cambiar o cerrar su panel). */
export const selectorTarjeta = (recogidaId: string) => `[data-recogida="${recogidaId}"]`;

function TarjetaRecogida({ vista, puedeAsignar, ocupado, onVer, onCambiar }: {
  vista: RecogidaVista; puedeAsignar: boolean; ocupado: boolean;
  onVer: () => void; onCambiar: () => void;
}) {
  const r = vista.recogida;
  const anulada = r.estado === 'anulada';
  const etiqueta = etiquetaRecogida(vista);
  const organismos = new Set(vista.ots.map((o) => o.organismoCodigo)).size;
  const chip = anulada
    ? <StatusChip tone="neutral">Anulada</StatusChip>
    : vista.deHoy ? <StatusChip tone="success">Enviada</StatusChip>
      : vista.alerta ? <StatusChip tone="danger">Sin cerrar · alerta</StatusChip>
        : <StatusChip tone="warning">Sin cerrar</StatusChip>;
  const resumen = anulada
    ? 'Se devolvieron todos sus documentos'
    : `${plural(r.documentos, 'documento', 'documentos')} · ${plural(organismos, 'organismo', 'organismos')}`;
  const cambiable = vista.ots.some((o) => o.estado === 'enviada');
  return (
    <FlitCard className="flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 tabIndex={-1} data-recogida={r.id} className={`m-0 text-base font-semibold ${TINTA_1} outline-none`}>
          Recogida {r.numero} · {cuandoRecogida(vista)}
        </h3>
        {chip}
      </div>
      <p className={`mb-0 mt-1 text-sm ${TINTA_2}`}>{resumen} · Envió {r.enviadaPorNombre}</p>
      {!anulada && (
        <ul className="m-0 mt-3 list-none space-y-2.5 border-t border-[color:var(--color-divider)] p-0 pt-3"
          aria-label={`Mensajeros de la recogida ${etiqueta}`}>
          {porMensajero(vista).map((m) => (
            <li key={m.mensajeroId} className="text-sm">
              <span className={`block ${TINTA_1}`}>
                <span className="font-semibold">{m.nombre}</span> · {m.proveedorNombre}
              </span>
              <ul className="m-0 mt-1 list-none space-y-1.5 p-0" aria-label={`OT de ${m.nombre}`}>
                {m.ots.map(({ ot }) => (
                  // El chip baja de línea a la derecha cuando no cabe (spec §5.3).
                  <li key={ot.id} className={`flex flex-wrap items-center gap-x-2 gap-y-1 ${TINTA_2}`} data-testid={`avance-ot-${ot.id}`}>
                    <span className="min-w-0">{ot.organismoNombre}</span>
                    <span className="ml-auto max-w-full"><ChipAvance ot={ot} /></span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
      {!anulada && (
        <div className="mt-auto flex flex-wrap gap-2 pt-4">
          <button type="button" className={flitBtnSecondarySm} aria-label={`Ver los documentos de la recogida ${etiqueta}`} onClick={onVer}>
            Ver documentos
          </button>
          {puedeAsignar && cambiable && (
            <button type="button" className={flitBtnSecondarySm} disabled={ocupado}
              aria-label={`Cambiar el mensajero de la recogida ${etiqueta}`} onClick={onCambiar}>
              Cambiar mensajero
            </button>
          )}
        </div>
      )}
    </FlitCard>
  );
}

export default function OtsRecogidas({ anteriores, deHoy, puedeOperar, puedeAsignar, ocupado, onVer, onCambiar }: {
  anteriores: RecogidaVista[];
  deHoy: RecogidaVista[];
  puedeOperar: boolean;
  puedeAsignar: boolean;
  /** Hay una acción en curso: «Cambiar mensajero» queda deshabilitado. */
  ocupado: boolean;
  onVer: (v: RecogidaVista) => void;
  onCambiar: (v: RecogidaVista) => void;
}) {
  const tarjeta = (v: RecogidaVista) => (
    <TarjetaRecogida key={v.recogida.id} vista={v} puedeAsignar={puedeAsignar} ocupado={ocupado}
      onVer={() => onVer(v)} onCambiar={() => onCambiar(v)} />
  );
  return (
    <>
      {anteriores.length > 0 && (
        <section aria-labelledby="hoy-titulo-anteriores" className="space-y-3" data-testid="recogidas-anteriores">
          <h2 id="hoy-titulo-anteriores" tabIndex={-1} className={H2_HOY}>
            Recogidas de días anteriores sin cerrar<span className={`font-normal ${TINTA_2}`}> · {anteriores.length}</span>
          </h2>
          {/* Sin margen inferior propio: la separación con las tarjetas la pone el `space-y-3` de la sección. */}
          <p className={`mx-0 mt-0 max-w-[80ch] text-sm ${TINTA_2}`}>
            {puedeOperar
              ? 'Tienen alguna OT que el mensajero no ha cerrado. Si nadie la va a trabajar, libérela desde «Ver documentos»: sus documentos vuelven a pendientes.'
              : 'Tienen alguna OT que el mensajero no ha cerrado.'}
          </p>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">{anteriores.map(tarjeta)}</div>
        </section>
      )}

      <section aria-labelledby="hoy-titulo-enviadas" className="space-y-3" data-testid="recogidas-enviadas">
        <h2 id="hoy-titulo-enviadas" tabIndex={-1} className={H2_HOY}>
          Recogidas enviadas hoy{deHoy.length > 0 && <span className={`font-normal ${TINTA_2}`}> · {deHoy.length}</span>}
        </h2>
        {deHoy.length === 0 ? (
          <FlitCard>
            <p className={`m-0 text-sm ${TINTA_2}`}>
              Todavía no ha enviado ninguna. Cada envío aparece aquí como una recogida, con su hora, su mensajero y sus documentos.
            </p>
          </FlitCard>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">{deHoy.map(tarjeta)}</div>
        )}
      </section>
    </>
  );
}
