// Resultado del registro por placa (HU #14128; Épica #15055, B3, ADR-0065): qué quedó y quién lo hizo, qué no y por qué, y
// qué placas ya tenían un envío cobrado. Diseño: `docs/ux/logistica-viajes-mes-proveedor-15055-slim.md` §4. Se queda en la
// página (no es un toast). «Registrados» entra abierto: ahí se confirma el proveedor que tomó cada placa.

import { forwardRef, useState } from 'react';
import { pesos } from '../../../lib/pesos';
import { textoLoHizo } from '../../../lib/viajesLogistica';
import { CODIGOS_CORREGIBLES, plural, textoDeRechazo, type CreadoMasivo, type RespuestaMasivo } from '../../../lib/viajesMasivo';
import DataTable from '../../flit/DataTable';
import FlitAcordeon from '../../flit/FlitAcordeon';
import InlineAlert from '../../flit/InlineAlert';
import Placa, { formatoPlaca } from '../../flit/Placa';
import { FlitCard, flitBtnPrimary, flitBtnSecondarySm } from '../../flit/flitPageKit';
import { TINTA_1, TINTA_2 } from './hoy/piezasHoy';

const celdaPlaca = (placa: string) => (placa ? <Placa placa={placa} /> : <span className={TINTA_2}>Sin placa</span>);
/** En tarjeta, el texto largo va a la derecha, como el resto de los datos. */
const CELDA_TEXTO = 'block text-right min-[901px]:text-left';

function AvisoEnvios({ conEnvio }: { conEnvio: CreadoMasivo[] }) {
  const una = conEnvio.length === 1;
  return (
    <div className="mt-5">
      <InlineAlert tono="warn" titulo={`${plural(conEnvio.length, 'placa ya tenía', 'placas ya tenían')} un envío cobrado por paquetería o correo`}>
        <p className="m-0">
          {conEnvio.map((c) => formatoPlaca(c.placa)).join(', ')}. {una
            ? 'El viaje quedó registrado. Si era ese mismo envío, quítelo en el detalle del trámite.'
            : 'Los viajes quedaron registrados. Si alguno era ese mismo envío, quítelo en el detalle del trámite.'}
        </p>
      </InlineAlert>
    </div>
  );
}

const ResumenViajesMasivo = forwardRef<HTMLHeadingElement, {
  resultado: RespuestaMasivo;
  onCorregir: () => void;
  onNueva: () => void;
}>(function ResumenViajesMasivo({ resultado, onCorregir, onNueva }, ref) {
  const [abierto, setAbierto] = useState(true);
  const { creados, rechazados } = resultado;
  const corregibles = rechazados.filter((r) => CODIGOS_CORREGIBLES.includes(r.codigo) && r.placa).length;
  const conEnvio = creados.filter((c) => c.envioExterno);
  const total = creados.reduce((s, c) => s + c.viaje.valor, 0);
  const noRegistradas = rechazados.map((r, i) => ({ clave: `${r.placa}-${i}`, placa: r.placa, texto: textoDeRechazo(r) }));

  return (
    <FlitCard>
      <h2 ref={ref} tabIndex={-1} className={`m-0 text-base font-semibold outline-none ${TINTA_1}`}>Resultado del registro</h2>
      <p role="status" className={`mx-0 mb-0 mt-2 text-sm ${TINTA_1}`}>
        {creados.length === 0 ? 'No se registró ningún viaje.' : (
          <>{creados.length === 1 ? 'Se registró' : 'Se registraron'} <strong>{plural(creados.length, 'viaje', 'viajes')}</strong> por <strong className="tabular-nums">{pesos(total)}</strong>.</>
        )}
        {creados.length > 0 && rechazados.length > 0 && (
          <> {rechazados.length === 1 ? 'No se registró' : 'No se registraron'} <strong>{plural(rechazados.length, 'placa', 'placas')}</strong>.</>
        )}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        {corregibles > 0 && (
          <button type="button" className={`${flitBtnPrimary} max-sm:w-full`} onClick={onCorregir}>Corregir {plural(corregibles, 'placa', 'placas')}</button>
        )}
        <button type="button" className={corregibles > 0 ? flitBtnSecondarySm : `${flitBtnPrimary} max-sm:w-full`} onClick={onNueva}>Empezar otra tanda</button>
      </div>

      {conEnvio.length > 0 && <AvisoEnvios conEnvio={conEnvio} />}

      {noRegistradas.length > 0 && (
        <section className="mt-5" aria-labelledby="mx-rechazadas">
          <h3 id="mx-rechazadas" className={`mx-0 mb-2 mt-0 text-sm font-semibold ${TINTA_1}`}>No se registraron ({noRegistradas.length})</h3>
          <DataTable ariaLabel="Placas no registradas" filas={noRegistradas} getKey={(r) => r.clave} columnas={[
            { key: 'placa', header: 'Placa', render: (r) => celdaPlaca(r.placa) },
            { key: 'porque', header: 'Por qué', render: (r) => <span className={CELDA_TEXTO}>{r.texto}</span> },
          ]} />
        </section>
      )}

      {creados.length > 0 && (
        <div className="mt-5">
          <FlitAcordeon titulo="Registrados" cantidad={creados.length} abierto={abierto} onToggle={() => setAbierto((a) => !a)} nivel={3}>
            <div className="mt-3">
              <DataTable ariaLabel="Viajes registrados" filas={creados} getKey={(c) => c.viaje.id} columnas={[
                { key: 'placa', header: 'Placa', render: (c) => celdaPlaca(c.placa) },
                { key: 'tramite', header: 'Trámite', render: (c) => c.idFlit },
                { key: 'numero', header: 'Viaje', render: (c) => c.viaje.numero },
                { key: 'quien', header: 'Quién lo hizo', render: (c) => <span className={CELDA_TEXTO}>{textoLoHizo(c.viaje)}</span> },
                { key: 'valor', header: 'Valor', align: 'right', render: (c) => <span className="tabular-nums">{pesos(c.viaje.valor)}</span> },
              ]} />
            </div>
          </FlitAcordeon>
        </div>
      )}
    </FlitCard>
  );
});

export default ResumenViajesMasivo;
