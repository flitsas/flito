// La sección «Viajes adicionales» del detalle de un trámite en la consola logística (HU #12620, Feature #12617, Épica
// #12244; Épica #15055, B3, ADR-0065). Diseño: `docs/ux/logistica-viajes-mes-proveedor-15055-slim.md` §3.
//
// Es la ÚNICA superficie de la consola logística que enseña precios: ni la cola, ni el acta ni su PDF los muestran. Tres
// cosas que no hace, y son deliberadas:
//   · NO suma nada. `totalAdicionales` lo calcula el servidor; aquí se pinta.
//   · NO decide por rol: `puedeRegistrar`/`puedeQuitar` llegan resueltos con `hasFuncion`, y el montaje mismo lo
//     condiciona `DetalleModal` a `logistica.viajes.ver`.
//   · NO sondea para enterarse de una liquidación ajena: el 409 de la propia escritura llega antes y se atiende en caliente.

import { useEffect, useRef, useState } from 'react';
import type { ViajeLogistica, ViajesLogisticaDeTramite } from '@operaciones/shared-types';
import { api } from '../../../lib/api';
import { pesos } from '../../../lib/pesos';
import { plural } from '../../../lib/recogidaHoy';
import {
  NO_GESTIONA, TEXTO_BLOQUEO, errorDeCarga, rutaViajesDeTramite, type ErrorCarga, type FalloEscritura,
} from '../../../lib/viajesLogistica';
import { flitBtnPrimary, flitBtnSecondarySm } from '../../flit/flitPageKit';
import InlineAlert from '../../flit/InlineAlert';
import FilaViajeLogistica from './FilaViajeLogistica';
import { TINTA_1, TINTA_2 } from './hoy/piezasHoy';
import ModalRegistrarViaje from './ModalRegistrarViaje';

export default function ViajesLogistica({ tramiteId, antetitulo, puedeRegistrar, puedeQuitar, verQuienLoHizo, fecha }: {
  tramiteId: string;
  /** «Placa ZZA 101 · Trámite F-20101», sobre el título del registro. */
  antetitulo: string;
  /** `logistica.viajes.registrar`, resuelta con `hasFuncion` (nunca por rol) y sin enlace. */
  puedeRegistrar: boolean;
  /** `logistica.viajes.quitar`. */
  puedeQuitar: boolean;
  /** false para un usuario de una compañía: el dato le llega vacío y «Sin registrar» sería falso. */
  verQuienLoHizo: boolean;
  /** El `fecha()` de la página: la fila se lee como la bitácora de al lado. */
  fecha: (iso: string | null) => string;
}) {
  const [datos, setDatos] = useState<ViajesLogisticaDeTramite | null>(null);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState<ErrorCarga | null>(null);
  const [recarga, setRecarga] = useState(0);
  const [registrando, setRegistrando] = useState(false);
  const [confirmando, setConfirmando] = useState<string | null>(null);
  const [errorLinea, setErrorLinea] = useState<string | null>(null);
  const [anuncio, setAnuncio] = useState('');
  /** Un 409 `TRAMITE_LIQUIDADO` bloquea la sección en el acto, antes de que llegue el GET siguiente. */
  const [bloqueadoEnCaliente, setBloqueadoEnCaliente] = useState(false);
  const registrarRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let vivo = true;
    setCargando(true);
    setErrorCarga(null);
    api.get<ViajesLogisticaDeTramite>(rutaViajesDeTramite(tramiteId))
      .then((r) => { if (vivo) setDatos(r); })
      .catch((e) => { if (vivo) { setDatos(null); setErrorCarga(errorDeCarga(e)); } })
      .finally(() => { if (vivo) setCargando(false); });
    return () => { vivo = false; };
  }, [tramiteId, recarga]);

  const items = datos?.items ?? [];
  const gestiona = datos?.gestionaLogistica ?? true;
  const bloqueo = datos?.bloqueo ?? (datos?.liquidado || bloqueadoEnCaliente ? 'liquidado' : null);
  const editable = gestiona && !bloqueo;
  // El esqueleto es SOLO de la primera carga: con datos en la mano la lista se queda a la vista.
  const primeraCarga = cargando && datos === null;

  const volverAlPie = () => setTimeout(() => registrarRef.current?.focus(), 0);

  const trasEscribir = (mensaje: string) => {
    setAnuncio(mensaje);
    setErrorLinea(null);
    setConfirmando(null);
    setRecarga((n) => n + 1);
  };

  const atenderFallo = (fallo: FalloEscritura) => {
    setConfirmando(null);
    if (fallo.bloquea) setBloqueadoEnCaliente(true);
    if (fallo.recargarLista) setRecarga((n) => n + 1);
  };

  return (
    <section aria-labelledby="viajes-logistica-titulo" className="mb-4 border-t border-[color:var(--color-border)] pt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 id="viajes-logistica-titulo" className={`m-0 text-base font-semibold ${TINTA_1}`}>Viajes adicionales</h3>
        {/* La única región viva de la sección: los totales, y dentro —sin verse— lo que se acaba de hacer. */}
        <p role="status" aria-live="polite" className={`m-0 text-sm ${TINTA_1}`}>
          {datos && items.length > 0 && (
            <>{plural(items.length, 'viaje', 'viajes')} · <strong className="tabular-nums">{pesos(datos.totalAdicionales)}</strong></>
          )}
          <span className="sr-only">{anuncio}</span>
        </p>
      </div>

      {primeraCarga && <Esqueleto />}

      {!primeraCarga && errorCarga && (
        <div role="alert" className="mt-2">
          <p className="m-0 text-sm text-[color:var(--flit-danger-ink)]">{errorCarga.mensaje}</p>
          {errorCarga.reintentable && (
            <button type="button" className={`${flitBtnSecondarySm} mt-2`} onClick={() => setRecarga((n) => n + 1)}>Reintentar</button>
          )}
        </div>
      )}

      {datos && !errorCarga && (
        <>
          {gestiona ? (
            <p className={`mx-0 mb-3 mt-1 text-xs ${TINTA_2}`}>Se le cobran al cliente aparte del viaje 1, que va en la logística del trámite.</p>
          ) : (
            <p className={`mx-0 mb-3 mt-1 text-sm ${TINTA_2}`}>{NO_GESTIONA}</p>
          )}

          {gestiona && bloqueo && (
            <InlineAlert tono="info" titulo={TEXTO_BLOQUEO[bloqueo].titulo}><p className="m-0">{TEXTO_BLOQUEO[bloqueo].texto}</p></InlineAlert>
          )}

          {gestiona && items.length === 0 && (
            <p className={`m-0 rounded-[9px] border border-dashed border-[color:var(--color-border)] px-4 py-5 text-center text-sm ${TINTA_2} ${bloqueo ? '!mt-3' : ''}`}>
              Este trámite no tiene viajes adicionales.{puedeRegistrar && editable && ' Si hubo otro viaje, regístrelo aquí.'}
            </p>
          )}

          {items.length > 0 && (
            <ul className="m-0 list-none p-0">
              {items.map((viaje) => (
                <FilaViajeLogistica key={viaje.id} viaje={viaje} tramiteId={tramiteId} fecha={fecha}
                  puedeQuitar={puedeQuitar && editable} bloqueo={bloqueo} verQuienLoHizo={verQuienLoHizo}
                  abierta={confirmando === viaje.id}
                  onAbrir={() => { setConfirmando(viaje.id); setErrorLinea(null); }}
                  onCancelar={() => setConfirmando(null)}
                  onQuitado={(v) => { trasEscribir(`Viaje ${v.numero} quitado.`); volverAlPie(); }}
                  onFallo={(fallo) => { setErrorLinea(fallo.mensaje); atenderFallo(fallo); }} />
              ))}
            </ul>
          )}

          {errorLinea && <p role="alert" className="mx-0 mb-0 mt-3 text-sm text-[color:var(--flit-danger-ink)]">{errorLinea}</p>}

          {/* La única primaria del modal del detalle. */}
          {puedeRegistrar && editable && (
            <div className="mt-4 flex justify-end">
              <button type="button" ref={registrarRef} className={`${flitBtnPrimary} max-sm:w-full`}
                onClick={() => { setRegistrando(true); setErrorLinea(null); }}>
                Registrar viaje adicional
              </button>
            </div>
          )}

          {registrando && (
            <ModalRegistrarViaje tramiteId={tramiteId} antetitulo={antetitulo} datos={datos}
              restoreFocusRef={registrarRef}
              onClose={() => setRegistrando(false)}
              onRegistrado={(v: ViajeLogistica) => { setRegistrando(false); trasEscribir(`Viaje ${v.numero} registrado.`); volverAlPie(); }}
              onFallo={atenderFallo} />
          )}
        </>
      )}
    </section>
  );
}

/** Cargando: la FORMA de la lista —dos renglones por viaje—, sin spinner. */
function Esqueleto() {
  return (
    <div role="status" aria-busy="true" aria-label="Cargando viajes…" data-kit="esqueleto" className="mt-3">
      {[0, 1].map((i) => (
        <div key={i} className="border-b border-[color:var(--color-divider)] py-3 last:border-b-0">
          <div className="flex items-center justify-between gap-3"><div className="kit-esqueleto h-4 w-44" /><div className="kit-esqueleto h-4 w-16" /></div>
          <div className="kit-esqueleto mt-2 h-3 w-56 max-w-full opacity-60" />
        </div>
      ))}
    </div>
  );
}
