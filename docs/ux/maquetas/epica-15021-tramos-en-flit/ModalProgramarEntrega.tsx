// «Programar entrega» (Épica #15021, B3U). DESCARTABLE: no es producto.
// Destino: components/flito/logistica/en-flit/ModalProgramarEntrega.tsx (`POST …/flit/entregas-programadas`,
// `ProgramarEntregaCuerpo { companiaId, documentoIds, mensajeroId, direccion: DireccionEntregaCuerpo | null }`).
// Mensajero obligatorio y dirección libre o vacía (hasta el bloque 4). Crea el tramo FLIT → cliente `registrado` con la
// tarifa `logistica_flit_cliente`; si no hay tarifa, se crea igual con la línea «sin tarifa» (Q5). Errores: 422
// mensajero no asignable (se recarga la lista) · 409 documento ya en un tramo vivo o fuera de FLIT (se quita y se
// confirma de nuevo). Al coordinador del proveedor: solo sus mensajeros y sin precio (ADR-0039 D4).
import { useState } from 'react';
import FlitModal from '@/components/flit/FlitModal';
import InlineAlert from '@/components/flit/InlineAlert';
import { formatoPlaca } from '@/components/flit/Placa';
import { flitBtnPrimary, flitBtnSecondary } from '@/components/flit/flitPageKit';
import {
  BloqueDireccion, Botonera, ChipDias, ListaDocs, SelectMensajero, TINTA_2, camposDe, type CamposDireccion, type ModoDireccion,
} from './piezas';
import {
  ES_PROVEEDOR, MENSAJEROS, PROVEEDOR_SESION, mensajero, pesos, plural, type Compania, type Doc, type DocEnFlit,
} from './mocks';

export interface InicialProgramar {
  mensajero?: string;
  /** 409: documentos que el servidor rechazó (ya no están en FLIT o tienen un tramo vivo). */
  fuera?: string[];
  /** 422: mensajero que dejó de ser asignable (sale de la lista). */
  sinMensajero?: string;
}

export default function ModalProgramarEntrega({ cia, docs, inicial, onCerrar, onProgramada }: {
  cia: Compania; docs: DocEnFlit[]; inicial?: InicialProgramar; onCerrar: () => void;
  onProgramada: (ids: string[], nombreMensajero: string) => void;
}) {
  const candidatos = ES_PROVEEDOR
    ? MENSAJEROS.filter((m) => m.proveedor === PROVEEDOR_SESION)
    : MENSAJEROS.filter((m) => m.proveedor === cia.proveedor || m.proveedor === null);
  const disponibles = candidatos.filter((m) => m.id !== inicial?.sinMensajero);
  const [elegido, setElegido] = useState(inicial?.mensajero ?? '');
  const [modo, setModo] = useState<ModoDireccion>(cia.direccion ? 'libre' : 'vacia');
  const [campos, setCampos] = useState<CamposDireccion>(() => camposDe(cia.direccion, cia.municipio));
  const [intento, setIntento] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const fuera = new Set(inicial?.fuera ?? []);
  const dentro = docs.filter((d) => !fuera.has(d.id));
  const quitados = docs.filter((d) => fuera.has(d.id));

  const errMensajero = inicial?.sinMensajero && !elegido
    ? `${mensajero(inicial.sinMensajero).nombre} ya no está disponible para entregas. Elija otro mensajero.`
    : intento && !elegido ? 'Elija el mensajero que lleva la entrega.' : undefined;
  const direccionOk = modo === 'vacia' || (!!campos.direccion.trim() && !!campos.municipio.trim());
  const nombreElegido = elegido ? mensajero(elegido).nombre : 'El mensajero';

  const confirmar = () => {
    setIntento(true);
    if (!elegido || !direccionOk || dentro.length === 0) return;
    setOcupado(true);
    window.setTimeout(() => onProgramada(dentro.map((d) => d.id), mensajero(elegido).nombre), 900);
  };

  return (
    <FlitModal title="Programar entrega" antetitulo={`${cia.nombre} · ${plural(dentro.length, 'documento', 'documentos')}`}
      onClose={onCerrar} cierreBloqueado={ocupado} wide>
      {quitados.length > 0 && (
        <div className="mb-4">
          <InlineAlert tono="danger" titulo="No se programó nada.">
            <p className="m-0">
              {quitados.map((d) => formatoPlaca(d.placa)).join(', ')} ya no {quitados.length === 1 ? 'está' : 'están'} en FLIT o ya {quitados.length === 1 ? 'tiene' : 'tienen'} una entrega en curso. {quitados.length === 1 ? 'Lo quitamos' : 'Los quitamos'} de esta entrega; revise y vuelva a confirmar.
            </p>
          </InlineAlert>
        </div>
      )}
      <ListaDocs docs={dentro} etiqueta="Documentos de la entrega" fin={(d: Doc) => <ChipDias dias={(d as DocEnFlit).dias} />} />

      <div className="mt-4">
        <SelectMensajero valor={elegido} onCambio={setElegido} mensajeros={disponibles} agrupar={!ES_PROVEEDOR}
          disabled={ocupado} error={errMensajero}
          ayuda={ES_PROVEEDOR ? 'Uno de sus mensajeros. La ve en su ruta para pasar a recogerla en FLIT.' : 'Del proveedor de la compañía o de FLITO. La ve en su ruta para pasar a recogerla en FLIT.'} />
      </div>

      <BloqueDireccion modo={modo} onModo={setModo} campos={campos} intento={intento} deLaFicha={!!cia.direccion} disabled={ocupado}
        onCampo={(k, v) => setCampos((c) => ({ ...c, [k]: v }))} />

      {!ES_PROVEEDOR && (cia.tarifaFlitCliente !== null ? (
        <p className={`mb-0 mt-4 text-sm ${TINTA_2}`}>
          Se cobra la tarifa «Entrega de FLIT a cliente» de la compañía: <strong className="tabular-nums text-[color:var(--color-text-primary)]">{pesos(cia.tarifaFlitCliente)}</strong> por trámite.
        </p>
      ) : (
        <div className="mt-4">
          <InlineAlert tono="info" titulo="Sin tarifa «Entrega de FLIT a cliente»">
            <p className="m-0">{cia.nombre} no tiene esa tarifa vigente. La entrega se programa igual y el viaje queda «sin tarifa» hasta que Financiera la fije y se aplique.</p>
          </InlineAlert>
        </div>
      ))}
      <p className={`mb-0 mt-3 text-sm ${TINTA_2}`}>
        {nombreElegido} la ve en «Mi ruta» como «Recoger en FLIT y entregar». Los documentos siguen en FLIT hasta que {ES_PROVEEDOR ? 'FLIT se los entregue' : 'usted se los despache en «Actas»'}.
      </p>

      <Botonera>
        <button type="button" className={`${flitBtnSecondary} w-full sm:w-auto`} disabled={ocupado} onClick={onCerrar}>Cancelar</button>
        <button type="button" className={`${flitBtnPrimary} w-full sm:w-auto`} disabled={ocupado || dentro.length === 0}
          aria-busy={ocupado || undefined} onClick={confirmar}>
          {ocupado ? 'Programando…' : `Programar entrega (${dentro.length})`}
        </button>
      </Botonera>
    </FlitModal>
  );
}
