// «En camino» (Épica #15021, bloque 5; spec §7.2, D-B5-2). Primera sección: «Recogido, sin viaje», la pestaña Viajes de
// antes (`ViajesACliente`, sin cambios) en un `FlitAcordeon` de nivel 2, solo si hay algo y con
// `logistica.traslado.registrar`. Debajo van «Con mensajero» y «Llegan por correo», que trae `SeccionEnCamino` de B3U-b.
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import FlitAcordeon from '../../../flit/FlitAcordeon';
import { ErrorVista } from '../../../flit/Cargador';
import ViajesACliente from '../ViajesACliente';
import { AvisoNoActualizado, EsqueletoTarjetas } from '../consolaLogistica';
import { CabeceraEtapa } from './piezasEtapas';
import type { ConsolaLogistica } from './useConsolaLogistica';

const LINEA_OPERACIONES = 'Lo que ya salió del organismo: lo recogido que aún no tiene viaje, lo que los mensajeros traen a FLIT y lo que llega por correo. Cuando le entreguen los documentos, confírmelo aquí: queda registrado con su usuario y la hora, sin firma.';
const LINEA_PROVEEDOR = 'Lo que sus mensajeros ya recogieron: lo que aún no tiene viaje y lo que llevan a FLIT. FLIT confirma la recepción cuando se lo entregan.';

export default function EtapaEnCamino({ consola }: { consola: ConsolaLogistica }) {
  const { c, facetas: f, refrescarTodo } = consola;
  const navigate = useNavigate();
  const [abierto, setAbierto] = useState(true);
  const { asegurarFacetas } = f;
  // Cada etapa carga lo suyo al entrar (F1); al volver, en silencio.
  useEffect(() => { if (c.puedeRegistrarViaje) asegurarFacetas(); }, [c.puedeRegistrarViaje, asegurarFacetas]);

  const cerrables = f.facetas?.companiasCerrables ?? [];
  const registradas = cerrables.reduce((n, g) => n + g.disponibles, 0);
  // Sin la función, o con 403 (la función se perdió), la sección no se pinta. Vacía, tampoco (spec §13).
  const conSeccion = c.puedeRegistrarViaje && f.facetasCarga !== 'error403';

  return (
    <div className="space-y-4">
      <CabeceraEtapa titulo="En camino" linea={c.esProveedor ? LINEA_PROVEEDOR : LINEA_OPERACIONES} />

      {conSeccion && f.facetasCarga === 'cargando' && (
        <div role="status" aria-busy="true" aria-label="Cargando lo que viene en camino"><EsqueletoTarjetas /></div>
      )}
      {conSeccion && f.facetasCarga === 'error' && (
        <FlitAcordeon nivel={2} titulo="Recogido, sin viaje" abierto={abierto} onToggle={() => setAbierto((x) => !x)}>
          <ErrorVista texto="No pudimos cargar lo recogido sin viaje." onReintentar={() => { void f.recargarFacetas(); }} />
        </FlitAcordeon>
      )}
      {conSeccion && f.facetasCarga === 'ok' && cerrables.length > 0 && (
        <>
          {f.viajesDesactualizados && <AvisoNoActualizado onReintentar={() => { void f.recargarFacetas(true); }} />}
          <FlitAcordeon nivel={2} titulo="Recogido, sin viaje" cantidad={registradas} abierto={abierto} onToggle={() => setAbierto((x) => !x)}
            resumen="Licencias que ya se recogieron y aún no tienen viaje. Elija si van al cliente o a FLIT." testId="recogido-sin-viaje">
            <ViajesACliente
              grupos={cerrables}
              estado={f.facetasCarga}
              sinPrecios={c.esProveedor}
              onReintentar={() => { void f.recargarFacetas(); }}
              onRegistrado={refrescarTodo}
              onIrMotivos={c.puedeGestionarMotivos ? () => navigate('/flito/logistica/configuracion/motivos', { state: { origen: 'en-camino' } }) : undefined}
            />
          </FlitAcordeon>
        </>
      )}

      {/* B3U-b: <SeccionEnCamino onSinAcceso={() => consola.perder('en-camino')} onCambio={refrescarTodo} />, con sus
          cuatro estados («Con mensajero» y «Llegan por correo»). Hasta el rebase, la etapa es la cabecera y esta sección. */}
    </div>
  );
}
