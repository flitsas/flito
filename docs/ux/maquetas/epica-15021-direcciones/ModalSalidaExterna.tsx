// «Salida externa» de B3U con el `SelectorDireccion` de B4 (Épica #15021). DESCARTABLE: no es producto.
// Destino: components/flito/logistica/en-flit/ModalSalidaExterna.tsx (`POST …/flit/salidas-externas`, `direccion?`).
// Solo Operaciones (`soloSinEnlace`). El selector va solo en «Paquetería»: cuando lo recoge un tercero no se pide
// dirección (D8 de B3U). Todo lo demás es el modal de B3U sin cambios.
import { useRef, useState } from 'react';
import FlitModal from '@/components/flit/FlitModal';
import FirmaCanvas from '@/components/flito/FirmaCanvas';
import { flitBtnPrimary, flitBtnSecondary } from '@/components/flit/flitPageKit';
import SelectorDireccion, { copyAliasRepetido, seleccionInicial, seleccionValida, type Carga, type Seleccion } from './SelectorDireccion';
import { Botonera, Campo, ERROR, ListaDocs, Opcion, ROTULO, TINTA_2 } from './piezas';
import { LIBRETAS, conPunto, plural, type Compania, type DocEnFlit } from './mocks';

export interface InicialSalida { medio?: 'paqueteria' | 'tercero'; transportadora?: string; guia?: string; costo?: string }

export default function ModalSalidaExterna({ cia, docs, inicial, onCerrar, onRegistrada }: {
  cia: Compania; docs: DocEnFlit[]; inicial?: InicialSalida; onCerrar: () => void;
  onRegistrada: (ids: string[], texto: string) => void;
}) {
  const libreta = LIBRETAS[cia.id] ?? [];
  const [medio, setMedio] = useState<'paqueteria' | 'tercero'>(inicial?.medio ?? 'paqueteria');
  const [transportadora, setTransportadora] = useState(inicial?.transportadora ?? '');
  const [guia, setGuia] = useState(inicial?.guia ?? '');
  const [costo, setCosto] = useState(inicial?.costo ?? '');
  const [carga, setCarga] = useState<Carga>('ok');
  const [sel, setSel] = useState<Seleccion>(() => seleccionInicial(cia, libreta, 'ok'));
  const [errorAlias, setErrorAlias] = useState<string | undefined>();
  const [nombre, setNombre] = useState('');
  const [firma, setFirma] = useState<string | null>(null);
  const [intento, setIntento] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const aliasRef = useRef<HTMLInputElement>(null);
  const n = docs.length;
  const paq = medio === 'paqueteria';

  const err = {
    transportadora: intento && paq && !transportadora.trim() ? 'Escriba la transportadora.' : undefined,
    guia: intento && paq && !guia.trim() ? 'Escriba el número de guía: con él se sigue el envío.' : undefined,
    costo: intento && paq && !costo.trim() ? 'Escriba el costo del envío. Si no tuvo costo, escriba 0.' : undefined,
    nombre: intento && !paq && !nombre.trim() ? 'Escriba el nombre de quien recoge.' : undefined,
    firma: intento && !paq && !firma ? 'Falta la firma de quien recoge.' : undefined,
  };
  const valido = paq ? !!(transportadora.trim() && guia.trim() && costo.trim()) && seleccionValida(sel) && !errorAlias : !!(nombre.trim() && firma);

  const reintentar = () => {
    setCarga('cargando');
    window.setTimeout(() => { setCarga('ok'); setSel(seleccionInicial(cia, libreta, 'ok')); }, 700);
  };
  const confirmar = () => {
    setIntento(true);
    if (!valido) return;
    setOcupado(true);
    window.setTimeout(() => {
      const choca = paq && sel.modo === 'libre' && sel.guardar ? libreta.find((d) => d.alias.toLowerCase() === sel.alias.trim().toLowerCase()) : undefined;
      if (choca) { setOcupado(false); setErrorAlias(copyAliasRepetido(choca.alias)); window.setTimeout(() => aliasRef.current?.focus(), 0); return; }
      onRegistrada(docs.map((d) => d.id), paq
        ? `Salida por paquetería registrada: ${plural(n, 'documento', 'documentos')} de ${cia.nombre}, guía ${guia.trim()}. Quedan en tránsito hasta que confirme la entrega.${sel.modo === 'libre' && sel.guardar ? ` «${sel.alias.trim()}» quedó guardada en las direcciones de la compañía.` : ''}`
        : conPunto(`Entregados a ${nombre.trim()}: ${plural(n, 'documento', 'documentos')} de ${cia.nombre}`));
    }, 900);
  };

  return (
    <FlitModal title="Salida externa" antetitulo={`${cia.nombre} · ${plural(n, 'documento', 'documentos')}`} onClose={onCerrar}
      cierreBloqueado={ocupado} wide>
      <ListaDocs docs={docs} etiqueta="Documentos que salen" />

      <fieldset className="m-0 mt-4 min-w-0 border-0 p-0">
        <legend className={`${ROTULO} p-0`}>¿Cómo sale?</legend>
        <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
          <Opcion name="medio-salida" checked={paq} disabled={ocupado} onElegir={() => setMedio('paqueteria')}
            titulo="Paquetería" detalle="Una transportadora lo lleva a la compañía. Se cobra el costo del envío." />
          <Opcion name="medio-salida" checked={!paq} disabled={ocupado} onElegir={() => setMedio('tercero')}
            titulo="Lo recoge un tercero" detalle="Alguien lo recoge en FLIT y firma aquí. Sin cobro." />
        </div>
      </fieldset>

      {paq ? (
        <>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Campo label="Transportadora" obligatorio valor={transportadora} onCambio={setTransportadora} disabled={ocupado}
              placeholder="Ej.: Mensajería Exprés Demo" error={err.transportadora} />
            <Campo label="Número de guía" obligatorio valor={guia} onCambio={setGuia} disabled={ocupado} error={err.guia} />
            <Campo label="Costo del envío" obligatorio prefijo="$" inputMode="numeric" valor={costo} onCambio={setCosto}
              disabled={ocupado} error={err.costo} ayuda="Se le cobra a la compañía." />
          </div>
          <SelectorDireccion cia={cia} carga={carga} libreta={libreta} seleccion={sel} intento={intento} puedeGuardar
            onCambio={(s) => { setSel(s); setErrorAlias(undefined); }} errorAlias={errorAlias} onReintentar={reintentar}
            disabled={ocupado} aliasRef={aliasRef} />
          <p className={`mb-0 mt-4 text-sm ${TINTA_2}`}>
            Quedan «En tránsito» hasta que usted confirme que la transportadora los entregó. Queda registrado con su usuario y la hora.
          </p>
        </>
      ) : (
        <>
          <Campo className="mt-4" label="Nombre de quien recoge" obligatorio valor={nombre} onCambio={setNombre} disabled={ocupado}
            error={err.nombre} />
          <div className="mt-4">
            <span className={ROTULO}>Firma de quien recoge (obligatorio)</span>
            <div className={ocupado ? 'pointer-events-none opacity-60' : 'w-full'}>
              <FirmaCanvas onChange={setFirma} label={firma ? 'Firma de quien recoge, capturada' : 'Firma de quien recoge, vacía'} />
            </div>
            {err.firma && <p className={ERROR}>{err.firma}</p>}
          </div>
          <p className={`mb-0 mt-4 text-sm ${TINTA_2}`}>Quedan entregados al confirmar, con la firma de quien los recoge. No se cobra.</p>
        </>
      )}

      <Botonera>
        <button type="button" className={`${flitBtnSecondary} w-full sm:w-auto`} disabled={ocupado} onClick={onCerrar}>Cancelar</button>
        <button type="button" className={`${flitBtnPrimary} w-full sm:w-auto`} disabled={ocupado || (paq && carga === 'cargando')}
          aria-busy={ocupado || undefined} onClick={confirmar}>
          {ocupado ? 'Registrando…' : paq ? 'Registrar salida por paquetería' : nombre.trim() ? `Entregar a ${nombre.trim()}` : 'Entregar al tercero'}
        </button>
      </Botonera>
    </FlitModal>
  );
}
