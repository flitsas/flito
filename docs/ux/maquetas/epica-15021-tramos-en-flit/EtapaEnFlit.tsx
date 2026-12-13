// «En FLIT» (Épica #15021, B3U). DESCARTABLE: no es producto.
// Destino: components/flito/logistica/en-flit/EtapaEnFlit.tsx (`GET /api/flito/logistica/flit/en-flit` →
// `GrupoEnFlitDto[]`). Lo que está en FLIT, por compañía, con sus días y la alerta. La selección es POR COMPAÑÍA
// (los dos cuerpos llevan un solo `companiaId`): cada grupo tiene su barra con «Programar entrega (N)», la primaria, y
// «Salida externa (N)». Al coordinador del proveedor: sin precios y sin salida externa (`soloSinEnlace`).
import { useState } from 'react';
import DataTable, { type ColumnaTabla } from '@/components/flit/DataTable';
import FlitAcordeon from '@/components/flit/FlitAcordeon';
import FlitSelect from '@/components/flit/FlitSelect';
import GradientButton from '@/components/flit/GradientButton';
import Placa from '@/components/flit/Placa';
import { ErrorVista, Vacio } from '@/components/flit/Cargador';
import { FlitCard } from '@/components/flit/flitPageKit';
import { toastOk } from '@/components/flit/ToastFlito';
import ModalProgramarEntrega, { type InicialProgramar } from './ModalProgramarEntrega';
import ModalSalidaExterna, { type InicialSalida } from './ModalSalidaExterna';
import { CabeceraEtapa, ChipDias, DosLineas, EsqueletoEtapa, TINTA_2 } from './piezas';
import {
  COMPANIAS, EN_FLIT, ES_PROVEEDOR, PROVEEDOR_SESION, UMBRAL_FLIT, VISTA, compania, etiquetaDoc, nombreDoc, nombreProveedor,
  plural, type DocEnFlit,
} from './mocks';

const CARGA: 'cargando' | 'error' | 'ok' = VISTA === 'en-flit-cargando' ? 'cargando' : VISTA === 'en-flit-error' ? 'error' : 'ok';

type Modal =
  | { tipo: 'programar'; compania: string; ids: string[]; inicial?: InicialProgramar }
  | { tipo: 'salida'; compania: string; ids: string[]; inicial?: InicialSalida };

const TRES_LEASING = ['ZZA107-licencia', 'ZZA112-licencia', 'ZZC318-licencia'];
const DOS_LEASING = ['ZZA107-licencia', 'ZZA112-licencia'];
const RENTING = ['ZZB204-licencia', 'ZZB207-licencia', 'ZZB210-licencia'];
const CONCESIONARIO = ['ZZD424-licencia', 'ZZD430-licencia'];

function modalInicial(): Modal | null {
  switch (VISTA) {
    case 'programar': return { tipo: 'programar', compania: 'leasing', ids: TRES_LEASING, inicial: { mensajero: ES_PROVEEDOR ? 'bruno' : 'ana' } };
    case 'programar-sin-direccion': return { tipo: 'programar', compania: 'concesionario', ids: CONCESIONARIO, inicial: { mensajero: 'carla' } };
    case 'programar-error-docs': return { tipo: 'programar', compania: 'leasing', ids: TRES_LEASING, inicial: { mensajero: 'ana', fuera: ['ZZC318-licencia'] } };
    case 'programar-error-mensajero': return { tipo: 'programar', compania: 'renting', ids: RENTING, inicial: { mensajero: '', sinMensajero: 'bruno' } };
    case 'salida-paqueteria': return { tipo: 'salida', compania: 'leasing', ids: DOS_LEASING, inicial: { medio: 'paqueteria', transportadora: 'Mensajería Exprés Demo', guia: '7781-2290', costo: '22.500' } };
    case 'salida-validacion': return { tipo: 'salida', compania: 'leasing', ids: DOS_LEASING, inicial: { medio: 'paqueteria', transportadora: 'Mensajería Exprés Demo', intento: true } };
    case 'salida-tercero': return { tipo: 'salida', compania: 'leasing', ids: DOS_LEASING, inicial: { medio: 'tercero', nombre: 'Marta Ejemplo' } };
    default: return null;
  }
}
function seleccionInicial(): Record<string, Set<string>> {
  const m = modalInicial();
  if (VISTA === 'en-flit-seleccion') return { leasing: new Set(TRES_LEASING) };
  return m ? { [m.compania]: new Set(m.ids) } : {};
}
function docsIniciales(): DocEnFlit[] {
  if (VISTA === 'en-flit-vacio') return [];
  return ES_PROVEEDOR ? EN_FLIT.filter((d) => compania(d.compania).proveedor === PROVEEDOR_SESION) : EN_FLIT;
}

export default function EtapaEnFlit() {
  const [docs, setDocs] = useState(docsIniciales);
  const [filtroCia, setFiltroCia] = useState('');
  const [filtroAlerta, setFiltroAlerta] = useState('todos');
  const [sel, setSel] = useState(seleccionInicial);
  const [abiertos, setAbiertos] = useState<Record<string, boolean>>({});
  const [modal, setModal] = useState(modalInicial);

  if (CARGA === 'cargando') return <EsqueletoEtapa etiqueta="Cargando lo que está en FLIT" />;
  if (CARGA === 'error') {
    return (
      <FlitCard>
        <ErrorVista texto="No pudimos cargar lo que está en FLIT. Revise su conexión e inténtelo de nuevo." onReintentar={() => undefined} />
      </FlitCard>
    );
  }

  const visibles = docs.filter((d) => (!filtroCia || d.compania === filtroCia) && (filtroAlerta === 'todos' || d.dias >= UMBRAL_FLIT));
  const companias = [...new Set(visibles.map((d) => d.compania))].sort((a, b) => {
    const alertas = (c: string) => visibles.filter((d) => d.compania === c && d.dias >= UMBRAL_FLIT).length;
    const maximo = (c: string) => Math.max(...visibles.filter((d) => d.compania === c).map((d) => d.dias));
    return alertas(b) - alertas(a) || maximo(b) - maximo(a);
  });
  const nAlerta = docs.filter((d) => d.dias >= UMBRAL_FLIT).length;
  const ciasConDocs = [...new Set(docs.map((d) => d.compania))];
  const salir = (ids: string[], texto: string) => {
    setDocs((ds) => ds.filter((d) => !ids.includes(d.id)));
    setSel({});
    setModal(null);
    toastOk(texto);
  };
  const docsDe = (m: Modal) => docs.filter((d) => m.ids.includes(d.id));

  return (
    <div className="space-y-4">
      <CabeceraEtapa titulo="En FLIT" linea={ES_PROVEEDOR
        ? 'Lo de sus compañías que está en FLIT, con sus días. Marque lo que sale y programe la entrega con uno de sus mensajeros.'
        : 'Lo que está en las instalaciones de FLIT, por compañía, con sus días. Marque lo que sale y elija cómo: con un mensajero o por una salida externa.'} />

      {docs.length === 0 ? (
        <FlitCard>
          <Vacio texto="No hay documentos en FLIT."
            detalle="Lo que se recibe en «En camino» aparece aquí, por compañía, para programar su entrega." />
        </FlitCard>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            {(!ES_PROVEEDOR || ciasConDocs.length > 1) && (
              <div className="w-full sm:w-[240px]">
                <FlitSelect label="Compañía" value={filtroCia} onChange={setFiltroCia}
                  opciones={[{ valor: '', etiqueta: 'Todas' }, ...COMPANIAS.filter((c) => ciasConDocs.includes(c.id)).map((c) => ({ valor: c.id, etiqueta: c.nombre }))]} />
              </div>
            )}
            <div className="w-full sm:w-[200px]">
              <FlitSelect label="Alerta" value={filtroAlerta} onChange={setFiltroAlerta}
                opciones={[{ valor: 'todos', etiqueta: 'Todos' }, { valor: 'alerta', etiqueta: 'Solo con alerta' }]} />
            </div>
          </div>
          <p className={`m-0 text-sm ${TINTA_2}`} aria-live="polite">
            {plural(visibles.length, 'documento', 'documentos')} de {plural(companias.length, 'compañía', 'compañías')}
            {nAlerta > 0 && filtroAlerta === 'todos' ? ` · ${nAlerta} con alerta (${UMBRAL_FLIT} días hábiles o más en FLIT)` : ''}. Marque los que salen.
          </p>
          {visibles.length === 0 ? (
            <FlitCard>
              <Vacio texto="Ningún documento en FLIT con estos filtros."
                accion={<GradientButton variant="secondary" size="sm" onClick={() => { setFiltroCia(''); setFiltroAlerta('todos'); }}>Quitar filtros</GradientButton>} />
            </FlitCard>
          ) : companias.map((c) => (
            <GrupoCompania key={c} cia={c} docs={visibles.filter((d) => d.compania === c)} sel={sel[c] ?? new Set()}
              abierto={abiertos[c] ?? true} onToggle={() => setAbiertos((a) => ({ ...a, [c]: !(a[c] ?? true) }))}
              onSel={(s) => setSel((x) => ({ ...x, [c]: s }))}
              onProgramar={() => setModal({ tipo: 'programar', compania: c, ids: [...(sel[c] ?? [])] })}
              onSalida={() => setModal({ tipo: 'salida', compania: c, ids: [...(sel[c] ?? [])] })} />
          ))}
        </>
      )}

      {modal?.tipo === 'programar' && (
        <ModalProgramarEntrega cia={compania(modal.compania)} docs={docsDe(modal)} inicial={modal.inicial} onCerrar={() => setModal(null)}
          onProgramada={(ids, nombre) => salir(ids, `Entrega programada con ${nombre}: ${plural(ids.length, 'documento', 'documentos')} de ${compania(modal.compania).nombre}. ${ES_PROVEEDOR ? 'FLIT se los entrega cuando pase a recogerlos.' : 'Despáchela en «Actas» cuando pase a recogerla.'}`)} />
      )}
      {modal?.tipo === 'salida' && (
        <ModalSalidaExterna cia={compania(modal.compania)} docs={docsDe(modal)} inicial={modal.inicial} onCerrar={() => setModal(null)}
          onRegistrada={(ids, texto) => salir(ids, texto)} />
      )}
    </div>
  );
}

function GrupoCompania({ cia, docs, sel, abierto, onToggle, onSel, onProgramar, onSalida }: {
  cia: string; docs: DocEnFlit[]; sel: Set<string>; abierto: boolean; onToggle: () => void;
  onSel: (s: Set<string>) => void; onProgramar: () => void; onSalida: () => void;
}) {
  const c = compania(cia);
  const alertas = docs.filter((d) => d.dias >= UMBRAL_FLIT).length;
  const maximo = Math.max(...docs.map((d) => d.dias));
  const n = docs.filter((d) => sel.has(d.id)).length;
  const resumen = [
    ES_PROVEEDOR ? null : nombreProveedor(c.proveedor),
    maximo <= 1 ? 'todo llegó hoy' : `el más antiguo va en el día ${maximo}`,
    alertas ? `${alertas} con alerta` : null,
    c.direccion ? null : 'sin dirección en la ficha',
  ].filter(Boolean).join(' · ');
  const columnas: ColumnaTabla<DocEnFlit>[] = [
    { key: 'placa', header: 'Placa', render: (d) => <Placa placa={d.placa} /> },
    { key: 'tramite', header: 'Trámite', render: (d) => <DosLineas arriba={d.tipoTramite} abajo={`Trámite ${d.tramite}`} /> },
    { key: 'documento', header: 'Documento', render: (d) => nombreDoc(d.tipo) },
    { key: 'llego', header: 'Llegó a FLIT', render: (d) => <DosLineas arriba={d.llego} abajo={d.llegoComo} /> },
    { key: 'dias', header: 'En FLIT', render: (d) => <ChipDias dias={d.dias} /> },
  ];
  return (
    <FlitAcordeon nivel={3} titulo={c.nombre} cantidad={docs.length} abierto={abierto} onToggle={onToggle} resumen={resumen}>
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
