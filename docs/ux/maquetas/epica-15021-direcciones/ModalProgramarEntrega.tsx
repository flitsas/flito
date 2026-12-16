// «Programar entrega» de B3U con el `SelectorDireccion` de B4 (Épica #15021). DESCARTABLE: no es producto.
// Destino: components/flito/logistica/en-flit/ModalProgramarEntrega.tsx (`POST …/flit/entregas-programadas`,
// `ProgramarEntregaCuerpo { companiaId, documentoIds, mensajeroId, direccion: DireccionEntregaCuerpo | null }`).
// Lo único que cambia respecto de B3U es el bloque de dirección: el resto (mensajero, tarifa, 409/422) es el de B3U.
// La primaria sigue siendo una sola. Mientras la lista de guardadas carga, la primaria espera (no se sabe qué va elegido).
import { useRef, useState } from 'react';
import FlitModal from '@/components/flit/FlitModal';
import InlineAlert from '@/components/flit/InlineAlert';
import { flitBtnPrimary, flitBtnSecondary } from '@/components/flit/flitPageKit';
import SelectorDireccion, {
  copyAliasRepetido, seleccionInicial, seleccionValida, type Carga, type Seleccion,
} from './SelectorDireccion';
import { Botonera, ChipDias, ListaDocs, SelectMensajero, TINTA_2 } from './piezas';
import {
  ES_PROVEEDOR, LIBRETAS, MENSAJEROS, PROVEEDOR_SESION, conPunto, mensajero, pesos, plural, type Compania, type DocEnFlit,
} from './mocks';

export interface InicialProgramar {
  mensajero?: string; carga?: Carga; seleccion?: Partial<Seleccion>; intento?: boolean;
  /** Muestra ya el 409 del alias (vista `programar-alias-409`). */
  aliasRepetido?: boolean;
}

/** Primer campo inválido del diálogo, para llevar ahí el foco al intentar confirmar. */
function enfocarPrimerError() {
  window.setTimeout(() => {
    document.querySelector<HTMLElement>('[role="dialog"] [aria-invalid="true"]')?.focus();
  }, 0);
}

export default function ModalProgramarEntrega({ cia, docs, inicial, onCerrar, onProgramada }: {
  cia: Compania; docs: DocEnFlit[]; inicial?: InicialProgramar; onCerrar: () => void;
  onProgramada: (ids: string[], texto: string) => void;
}) {
  const candidatos = ES_PROVEEDOR
    ? MENSAJEROS.filter((m) => m.proveedor === PROVEEDOR_SESION)
    : MENSAJEROS.filter((m) => m.proveedor === cia.proveedor || m.proveedor === null);
  const libreta = LIBRETAS[cia.id] ?? [];
  const [carga, setCarga] = useState<Carga>(inicial?.carga ?? 'ok');
  const [sel, setSel] = useState<Seleccion>(() => ({ ...seleccionInicial(cia, libreta, inicial?.carga ?? 'ok'), ...inicial?.seleccion }));
  const [elegido, setElegido] = useState(inicial?.mensajero ?? '');
  const [intento, setIntento] = useState(inicial?.intento ?? false);
  const [ocupado, setOcupado] = useState(false);
  const [errorAlias, setErrorAlias] = useState<string | undefined>(
    inicial?.aliasRepetido ? copyAliasRepetido(libreta.find((d) => d.alias.toLowerCase() === sel.alias.trim().toLowerCase())?.alias ?? sel.alias) : undefined,
  );
  const aliasRef = useRef<HTMLInputElement>(null);

  const errMensajero = intento && !elegido ? 'Elija el mensajero que lleva la entrega.' : undefined;
  const nombreElegido = elegido ? mensajero(elegido).nombre : 'El mensajero';

  const reintentar = () => {
    setCarga('cargando');
    window.setTimeout(() => { setCarga('ok'); setSel(seleccionInicial(cia, libreta, 'ok')); }, 700);
  };
  const cambiar = (s: Seleccion) => { setSel(s); if (s.alias !== sel.alias || !s.guardar) setErrorAlias(undefined); };

  const confirmar = () => {
    setIntento(true);
    if (!elegido || !seleccionValida(sel) || errorAlias) { enfocarPrimerError(); return; }
    setOcupado(true);
    window.setTimeout(() => {
      // Simulación del 409: el alias ya existe en la compañía (sin distinguir mayúsculas). No se programa nada.
      const choca = sel.modo === 'libre' && sel.guardar ? libreta.find((d) => d.alias.toLowerCase() === sel.alias.trim().toLowerCase()) : undefined;
      if (choca) {
        setOcupado(false);
        setErrorAlias(copyAliasRepetido(choca.alias));
        window.setTimeout(() => aliasRef.current?.focus(), 0);
        return;
      }
      const guardada = sel.modo === 'libre' && sel.guardar ? ` «${sel.alias.trim()}» quedó guardada en las direcciones de la compañía.` : '';
      onProgramada(docs.map((d) => d.id),
        `${conPunto(`Entrega programada con ${mensajero(elegido).nombre}: ${plural(docs.length, 'documento', 'documentos')} de ${cia.nombre}`)}${guardada}`);
    }, 900);
  };

  return (
    <FlitModal title="Programar entrega" antetitulo={`${cia.nombre} · ${plural(docs.length, 'documento', 'documentos')}`}
      onClose={onCerrar} cierreBloqueado={ocupado} wide>
      <ListaDocs docs={docs} etiqueta="Documentos de la entrega" fin={(d) => <ChipDias dias={d.dias} />} />

      <div className="mt-4">
        <SelectMensajero valor={elegido} onCambio={setElegido} mensajeros={candidatos} agrupar={!ES_PROVEEDOR}
          disabled={ocupado} error={errMensajero}
          ayuda={ES_PROVEEDOR ? 'Uno de sus mensajeros. La ve en su ruta para pasar a recogerla en FLIT.' : 'Del proveedor de la compañía o de FLITO. La ve en su ruta para pasar a recogerla en FLIT.'} />
      </div>

      <SelectorDireccion cia={cia} carga={carga} libreta={libreta} seleccion={sel} onCambio={cambiar} intento={intento}
        puedeGuardar errorAlias={errorAlias} onReintentar={reintentar} disabled={ocupado} aliasRef={aliasRef} />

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
        <button type="button" className={`${flitBtnPrimary} w-full sm:w-auto`} disabled={ocupado || carga === 'cargando'}
          aria-busy={ocupado || undefined} onClick={confirmar}>
          {ocupado ? 'Programando…' : `Programar entrega (${docs.length})`}
        </button>
      </Botonera>
    </FlitModal>
  );
}
