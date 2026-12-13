// «En FLIT» de B3U, solo como fondo y punto de entrada de los dos modales (Épica #15021, B4). DESCARTABLE.
// Calco de `../epica-15021-tramos-en-flit/EtapaEnFlit.tsx` sin filtros ni estados (B4 no cambia la etapa): grupos por
// compañía con su barra «Programar entrega (N)» / «Salida externa (N)». Cada vista abre el modal con su caso.
import { useState } from 'react';
import DataTable, { type ColumnaTabla } from '@/components/flit/DataTable';
import FlitAcordeon from '@/components/flit/FlitAcordeon';
import GradientButton from '@/components/flit/GradientButton';
import Placa from '@/components/flit/Placa';
import { toastOk } from '@/components/flit/ToastFlito';
import ModalProgramarEntrega, { type InicialProgramar } from './ModalProgramarEntrega';
import ModalSalidaExterna, { type InicialSalida } from './ModalSalidaExterna';
import { CAMPOS_VACIOS } from './SelectorDireccion';
import { CabeceraEtapa, ChipDias, DosLineas, TINTA_2 } from './piezas';
import {
  EN_FLIT, ES_PROVEEDOR, PROVEEDOR_SESION, UMBRAL_FLIT, VISTA, compania, etiquetaDoc, nombreDoc, nombreProveedor, plural, type DocEnFlit,
} from './mocks';

type Modal =
  | { tipo: 'programar'; compania: string; inicial?: InicialProgramar }
  | { tipo: 'salida'; compania: string; inicial?: InicialSalida };

const BODEGA_SUR = {
  ...CAMPOS_VACIOS, direccion: 'Calle 80 # 20-15, bodega 12', municipio: 'Loma Verde',
  indicaciones: 'Muelle 4, preguntar por Recepción de documentos', contactoTelefono: '3000000105',
};
/** Una dirección de un solo uso para la compañía que ya llegó al tope de 50. */
const PATIO_EVENTUAL = { ...CAMPOS_VACIOS, direccion: 'Carrera 7 # 9-30, patio 2', municipio: 'Santa Brisa' };

function modalInicial(): Modal | null {
  switch (VISTA) {
    case 'programar': return { tipo: 'programar', compania: 'leasing', inicial: { mensajero: 'mensajero' } };
    case 'programar-otra':
      return { tipo: 'programar', compania: 'leasing', inicial: { mensajero: 'mensajero', seleccion: { modo: 'libre', campos: BODEGA_SUR, guardar: true, alias: 'Bodega Sur' } } };
    case 'programar-alias-409':
      return {
        tipo: 'programar', compania: 'leasing',
        inicial: { mensajero: 'mensajero', aliasRepetido: true, seleccion: { modo: 'libre', campos: BODEGA_SUR, guardar: true, alias: 'bodega norte' } },
      };
    case 'programar-sin-libreta': return { tipo: 'programar', compania: 'renting', inicial: { mensajero: 'mensajero' } };
    case 'programar-sin-direccion': return { tipo: 'programar', compania: 'concesionario', inicial: { mensajero: 'carlos' } };
    case 'programar-elegir': return { tipo: 'programar', compania: 'flota', inicial: { mensajero: 'carlos', intento: true } };
    case 'programar-tope':
      return { tipo: 'programar', compania: 'transportes', inicial: { mensajero: 'carlos', seleccion: { modo: 'libre', campos: PATIO_EVENTUAL } } };
    case 'programar-cargando': return { tipo: 'programar', compania: 'leasing', inicial: { mensajero: 'mensajero', carga: 'cargando' } };
    case 'programar-error': return { tipo: 'programar', compania: 'leasing', inicial: { mensajero: 'mensajero', carga: 'error' } };
    case 'salida':
      return { tipo: 'salida', compania: 'leasing', inicial: { medio: 'paqueteria', transportadora: 'Mensajería Exprés Demo', guia: '7781-2290', costo: '22.500' } };
    default: return null;
  }
}

export default function EtapaEnFlit() {
  const [docs, setDocs] = useState<DocEnFlit[]>(() => (ES_PROVEEDOR ? EN_FLIT.filter((d) => compania(d.compania).proveedor === PROVEEDOR_SESION) : EN_FLIT));
  const [modal, setModal] = useState(modalInicial);
  const [sel, setSel] = useState<Record<string, Set<string>>>(() => {
    const m = modalInicial();
    return m ? { [m.compania]: new Set(EN_FLIT.filter((d) => d.compania === m.compania).map((d) => d.id)) } : {};
  });
  const companias = [...new Set(docs.map((d) => d.compania))];
  const salir = (ids: string[], texto: string) => {
    setDocs((ds) => ds.filter((d) => !ids.includes(d.id)));
    setSel({});
    setModal(null);
    toastOk(texto);
  };
  const docsDe = (c: string) => docs.filter((d) => d.compania === c && (sel[c]?.has(d.id) ?? false));

  return (
    <div className="space-y-4">
      <CabeceraEtapa titulo="En FLIT" linea={ES_PROVEEDOR
        ? 'Lo de sus compañías que está en FLIT, con sus días. Marque lo que sale y programe la entrega con uno de sus mensajeros.'
        : 'Lo que está en las instalaciones de FLIT, por compañía, con sus días. Marque lo que sale y elija cómo: con un mensajero o por una salida externa.'} />
      <p className={`m-0 text-sm ${TINTA_2}`}>
        {plural(docs.length, 'documento', 'documentos')} de {plural(companias.length, 'compañía', 'compañías')}. Marque los que salen.
      </p>
      {companias.map((c) => (
        <GrupoCompania key={c} cia={c} docs={docs.filter((d) => d.compania === c)} sel={sel[c] ?? new Set()}
          onSel={(s) => setSel((x) => ({ ...x, [c]: s }))}
          onProgramar={() => setModal({ tipo: 'programar', compania: c })}
          onSalida={() => setModal({ tipo: 'salida', compania: c })} />
      ))}

      {modal?.tipo === 'programar' && (
        <ModalProgramarEntrega cia={compania(modal.compania)} docs={docsDe(modal.compania)} inicial={modal.inicial}
          onCerrar={() => setModal(null)} onProgramada={salir} />
      )}
      {modal?.tipo === 'salida' && (
        <ModalSalidaExterna cia={compania(modal.compania)} docs={docsDe(modal.compania)} inicial={modal.inicial}
          onCerrar={() => setModal(null)} onRegistrada={salir} />
      )}
    </div>
  );
}

function GrupoCompania({ cia, docs, sel, onSel, onProgramar, onSalida }: {
  cia: string; docs: DocEnFlit[]; sel: Set<string>; onSel: (s: Set<string>) => void; onProgramar: () => void; onSalida: () => void;
}) {
  const c = compania(cia);
  const [abierto, setAbierto] = useState(true);
  const alertas = docs.filter((d) => d.dias >= UMBRAL_FLIT).length;
  const maximo = Math.max(...docs.map((d) => d.dias));
  const n = docs.filter((d) => sel.has(d.id)).length;
  const resumen = [
    ES_PROVEEDOR ? null : nombreProveedor(c.proveedor),
    maximo <= 1 ? 'todo llegó hoy' : `el más antiguo va en el día ${maximo}`,
    alertas ? `${alertas} con alerta` : null,
  ].filter(Boolean).join(' · ');
  const columnas: ColumnaTabla<DocEnFlit>[] = [
    { key: 'placa', header: 'Placa', render: (d) => <Placa placa={d.placa} /> },
    { key: 'tramite', header: 'Trámite', render: (d) => <DosLineas arriba={d.tipoTramite} abajo={`Trámite ${d.tramite}`} /> },
    { key: 'documento', header: 'Documento', render: (d) => nombreDoc(d.tipo) },
    { key: 'llego', header: 'Llegó a FLIT', render: (d) => <DosLineas arriba={d.llego} abajo={d.llegoComo} /> },
    { key: 'dias', header: 'En FLIT', render: (d) => <ChipDias dias={d.dias} /> },
  ];
  return (
    <FlitAcordeon nivel={3} titulo={c.nombre} cantidad={docs.length} abierto={abierto} onToggle={() => setAbierto((a) => !a)} resumen={resumen}>
      {n > 0 && (
        <div className="barra-tabla mb-3" data-modo="seleccion">
          <div className="barra-tabla__fila">
            <span className="barra-tabla__cuenta" aria-live="polite">{plural(n, 'seleccionado', 'seleccionados')}</span>
            <div className="barra-tabla__acciones max-sm:grid-cols-1">
              <GradientButton variant="primary" size="sm" onClick={onProgramar}>Programar entrega ({n})</GradientButton>
              {!ES_PROVEEDOR && <GradientButton variant="secondary" size="sm" onClick={onSalida}>Salida externa ({n})</GradientButton>}
            </div>
            <div className="barra-tabla__der">
              <GradientButton type="button" variant="ghost" size="sm" onClick={() => onSel(new Set())}>Limpiar selección</GradientButton>
            </div>
          </div>
        </div>
      )}
      <DataTable columnas={columnas} filas={docs} getKey={(d) => d.id} ariaLabel={`Documentos de ${c.nombre} en FLIT`}
        seleccion={{
          seleccionados: sel, onCambio: onSel,
          etiquetaFila: (k) => `Seleccionar ${etiquetaDoc(docs.find((d) => d.id === k) ?? docs[0])}`,
        }} />
    </FlitAcordeon>
  );
}
