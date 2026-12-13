// FLITO Logística — Mi ruta · «Agregar a esta parada» (Épica #15021, bloque 2, §4.4). Subpantalla `…/parada/:otId/agregar`.
// A mano primero (solo la placa, P6) y el escáner como opción. La placa nunca va en la URL: si llega desde la búsqueda de la
// parada, viaja en el `state` del router. Reutiliza la consulta y la tarjeta del vehículo de «Ingresar a mano» y el `Escaner`.

import { useState } from 'react';
import { MENSAJE_LT_NO_ENCONTRADA, RE_PLACA_EXTRA, parseLicenciaTransito, type ExtraCuerpo } from '@operaciones/shared-types';
import { FlitField, flitInp } from '../../flit/flitPageKit';
import Escaner, { escaneoDisponible } from '../Escaner';
import { TarjetaVehiculo, limpiaPlaca, useConsultaVehiculo } from './IngresoManual';
import type { ParadaVista } from './paradas';
import { BotonAtras, Camara, PieFijo, T_ERROR, T_PRIMARIO, T_SECUNDARIO, TituloPaso, btnContorno, btnPrimarioAncho } from './piezasRuta';

interface Props {
  p: ParadaVista;
  placaInicial: string;
  online: boolean;
  onVolver: () => void;
  /** Manda el extra (o lo deja en la cola). Devuelve un texto de error si la pantalla debe quedarse abierta. */
  onAgregar: (cuerpo: ExtraCuerpo, placa: string) => Promise<string | null>;
}

export default function ExtraParada({ p, placaInicial, online, onVolver, onAgregar }: Props) {
  const [placa, setPlaca] = useState(() => limpiaPlaca(placaInicial));
  const [escaneando, setEscaneando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { consulta } = useConsultaVehiculo(placa, online);
  const valida = RE_PLACA_EXTRA.test(placa);
  const camara = escaneoDisponible();

  const enviar = async (cuerpo: ExtraCuerpo, placaDe: string) => {
    if (enviando) return;
    setEnviando(true); setError(null);
    const e = await onAgregar(cuerpo, placaDe);
    setEnviando(false);
    if (e) setError(e);
  };
  const alEscanear = (rawValue: string, numeroLt?: string | null) => {
    setEscaneando(false);
    const leida = limpiaPlaca(parseLicenciaTransito(rawValue)?.placa ?? '');
    void enviar({ escaneo: { rawValue, ...(numeroLt ? { numeroLt } : {}) } }, leida || placa);
  };

  return (
    <section aria-labelledby="extra-titulo" className="space-y-4">
      <BotonAtras texto="Volver a la parada" onClick={onVolver} disabled={enviando} />
      <div>
        <TituloPaso id="extra-titulo">Agregar a esta parada</TituloPaso>
        <p className={`mx-0 mt-0 text-base ${T_SECUNDARIO}`}>{p.dto.organismo.nombre} · Recogida {p.dto.recogida.numero}</p>
      </div>
      <p className={`mx-0 mt-0 text-base ${T_PRIMARIO}`}>Si le entregan un documento que no está en su lista, agréguelo aquí: queda como recogido.</p>

      {/* El vehículo se consulta al dejar de escribir, no al salir del campo: con el `blur` de tocar «Agregar a la parada», el
          «Buscando el vehículo…» empujaba el botón bajo el dedo y el toque se perdía. */}
      <FlitField label="Placa">
        <input className={`${flitInp} uppercase tabular-nums`} value={placa} autoComplete="off" autoCapitalize="characters" spellCheck={false}
          aria-describedby="extra-vehiculo" onChange={(e) => setPlaca(limpiaPlaca(e.target.value))} />
      </FlitField>
      <div id="extra-vehiculo" role="status" aria-live="polite" className="text-base">
        {valida && !online && <p className={`mx-0 mt-0 ${T_SECUNDARIO}`}>Sin señal: no podemos mostrar el vehículo. Revise bien la placa.</p>}
        {online && consulta.fase === 'cargando' && <p className={`mx-0 mt-0 ${T_SECUNDARIO}`}>Buscando el vehículo…</p>}
        {online && consulta.fase === 'ok' && <TarjetaVehiculo candidatos={consulta.candidatos} />}
        {online && consulta.fase === 'sin' && <p className={`mx-0 mt-0 ${T_SECUNDARIO}`}>{MENSAJE_LT_NO_ENCONTRADA}. Puede agregarla igual.</p>}
        {online && consulta.fase === 'error' && <p className={`mx-0 mt-0 ${T_SECUNDARIO}`}>No pudimos buscar el vehículo. Puede agregarla igual.</p>}
      </div>

      {camara && (
        <>
          <p className={`mx-0 mt-0 text-base ${T_SECUNDARIO}`}>Si la licencia tiene el código, también puede escanearla:</p>
          <button type="button" className={`${btnContorno} w-full`} disabled={enviando} onClick={() => setEscaneando(true)}>
            <Camara size={20} aria-hidden="true" />Escanear la licencia
          </button>
        </>
      )}

      {error && <p role="alert" className={`mx-0 mt-0 text-base ${T_ERROR}`}>{error}</p>}
      <PieFijo>
        <button type="button" className={btnPrimarioAncho} disabled={!valida || enviando} aria-busy={enviando || undefined}
          onClick={() => void enviar({ placa }, placa)}>
          {enviando ? 'Agregando…' : 'Agregar a la parada'}
        </button>
      </PieFijo>

      {escaneando && <Escaner onScan={alEscanear} onClose={() => setEscaneando(false)} />}
    </section>
  );
}
