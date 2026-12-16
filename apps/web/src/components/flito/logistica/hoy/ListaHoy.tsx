// Épica #15021 (bloque 1) — las listas de «Hoy»: lo pendiente (por compañía, por OT o sin agrupar) y los bloques «Llegan
// por correo a FLIT» y «Los gestiona el cliente» (spec UX §4.3). Una fila por documento (D-UX-2). La selección es UNA
// para toda la página: la casilla de la cabecera de cada tabla solo marca sus filas. Lo que ya dice el grupo no se repite
// en columnas. Las acciones no son optimistas: la fila queda ocupada (atenuada y con girador) hasta que responde el API.
import type { ReactNode } from 'react';
import type { DocumentoHoyDto } from '@operaciones/shared-types';
import DataTable, { type ColumnaTabla, type SeleccionTabla } from '../../../flit/DataTable';
import FlitAcordeon from '../../../flit/FlitAcordeon';
import MenuFila, { type OpcionMenuFila } from '../../../flit/MenuFila';
import Placa from '../../../flit/Placa';
import { FlitCard, flitBtnSecondarySm } from '../../../flit/flitPageKit';
import {
  accionesAplicables, correoMarcado, cuandoMarca, fechaCorta, llaveDe, resumenGrupo,
  type Agrupar, type GrupoHoy,
} from '../../../../lib/recogidaHoy';
import { CeldaOcupada, ChipEspera, DosLineas, MarcasCuenta, TINTA_2, accionesDe, objetoDoc } from './piezasHoy';
import { nombreDocumento } from '../../../../lib/documentosRecogida';

export type AccionFila = 'in_house' | 'por_correo' | 'volver_a_pendientes';

/** Nombre accesible del botón «Volver a pendientes» de una fila del cliente (también destino del foco). */
export const etiquetaVolver = (d: DocumentoHoyDto) => `Volver a pendientes: ${objetoDoc(d)}`;

interface Props {
  hoy: string;
  agrupar: Agrupar;
  grupos: GrupoHoy[];
  correo: DocumentoHoyDto[];
  cliente: DocumentoHoyDto[];
  soloAlerta: boolean;
  puedeOperar: boolean;
  marcados: ReadonlySet<string>;
  /** Llaves con una acción en curso. */
  ocupados: ReadonlySet<string>;
  abierto: (clave: string) => boolean;
  onToggle: (clave: string) => void;
  /** Nueva selección de UNA tabla (solo cambia sus llaves). */
  onSeleccion: (llaves: string[], siguiente: ReadonlySet<string>) => void;
  onMarcarTodos: (llaves: string[], si: boolean) => void;
  onAccion: (accion: AccionFila, docs: DocumentoHoyDto[]) => void;
  /** Vacío de la lista de pendientes (o null si hay filas). */
  vacio: ReactNode | null;
  /** Filtro de situación «Los gestiona el cliente»: no hay lista de pendientes, solo los bloques. */
  soloBloques: boolean;
}

export default function ListaHoy({
  hoy, agrupar, grupos, correo, cliente, soloAlerta, puedeOperar, marcados, ocupados, abierto, onToggle, onSeleccion, onMarcarTodos,
  onAccion, vacio, soloBloques,
}: Props) {
  const atenuado = (d: DocumentoHoyDto) => ocupados.has(llaveDe(d));
  const a = (d: DocumentoHoyDto, n: ReactNode) => (atenuado(d) ? <span className="opacity-60">{n}</span> : n);

  const base: ColumnaTabla<DocumentoHoyDto>[] = [
    { key: 'placa', header: 'Placa', render: (d) => a(d, d.placa ? <Placa placa={d.placa} /> : <span className={TINTA_2}>Sin placa</span>) },
    {
      key: 'tramite', header: 'Trámite',
      render: (d) => a(d, (
        <span className="block min-w-0">
          <DosLineas arriba={d.tipoTramite ?? 'Trámite'} abajo={`${d.idFlit} · creado el ${fechaCorta(d.tramiteCreadoEn)}`} />
          <MarcasCuenta doc={d} />
        </span>
      )),
    },
    { key: 'documento', header: 'Documento', render: (d) => a(d, nombreDocumento(d)) },
  ];
  const colCompania: ColumnaTabla<DocumentoHoyDto> = { key: 'compania', header: 'Compañía', render: (d) => a(d, d.companiaNombre) };
  const colOt: ColumnaTabla<DocumentoHoyDto> = {
    key: 'ot', header: 'OT',
    render: (d) => a(d, <DosLineas arriba={d.organismoNombre ?? 'Sin organismo'} abajo={d.proveedorNombre ?? 'Sin proveedor'} />),
  };
  const colOrganismo: ColumnaTabla<DocumentoHoyDto> = { key: 'organismo', header: 'Organismo', render: (d) => a(d, d.organismoNombre ?? 'Sin organismo') };
  const colAcciones = (render: (d: DocumentoHoyDto) => ReactNode): ColumnaTabla<DocumentoHoyDto>[] => (puedeOperar
    ? [{ key: 'acciones', header: <span className="sr-only">Acciones</span>, etiqueta: 'Acciones', acciones: true, render }]
    : []);

  /** ⋮ de la fila con lo que aplica a su situación (diseño §3.7). Sin nada que ofrecer, no se pinta. */
  const menu = (d: DocumentoHoyDto) => {
    if (atenuado(d)) return <CeldaOcupada />;
    const aplican = accionesAplicables(d);
    const opciones: OpcionMenuFila[] = [
      ...(aplican.includes('volver_a_pendientes') ? [{ id: 'volver', texto: 'Volver a pendientes', onElegir: () => onAccion('volver_a_pendientes', [d]) }] : []),
      ...(aplican.includes('in_house') ? [{ id: 'cliente', texto: 'Lo gestiona el cliente…', onElegir: () => onAccion('in_house', [d]) }] : []),
      ...(aplican.includes('por_correo') ? [{ id: 'correo', texto: 'Llega por correo a FLIT…', onElegir: () => onAccion('por_correo', [d]) }] : []),
    ];
    return opciones.length ? <MenuFila etiqueta={accionesDe(d)} opciones={opciones} /> : null;
  };
  const botonVolver = (d: DocumentoHoyDto) => (
    <button type="button" className={flitBtnSecondarySm} disabled={atenuado(d)} aria-busy={atenuado(d) || undefined}
      aria-label={etiquetaVolver(d)} onClick={() => onAccion('volver_a_pendientes', [d])}>
      {atenuado(d) ? 'Volviendo…' : 'Volver a pendientes'}
    </button>
  );

  const colsPendientes: ColumnaTabla<DocumentoHoyDto>[] = [
    ...base,
    ...(agrupar !== 'compania' ? [colCompania] : []),
    ...(agrupar !== 'ot' ? [colOt] : []),
    { key: 'espera', header: 'Espera', render: (d) => a(d, <ChipEspera doc={d} />) },
    ...colAcciones(menu),
  ];
  const colsCorreo: ColumnaTabla<DocumentoHoyDto>[] = [
    ...base, colCompania, colOrganismo,
    {
      key: 'porque', header: 'Por qué',
      render: (d) => a(d, correoMarcado(d) && d.exclusion
        ? <DosLineas arriba={`Marcado por ${d.exclusion.creadaPorNombre}, ${cuandoMarca(d.exclusion.creadaEn, hoy)}`} abajo={`«${d.exclusion.motivo}»`} />
        : 'Organismo fuera de ruta'),
    },
    ...colAcciones(menu),
  ];
  const colsCliente: ColumnaTabla<DocumentoHoyDto>[] = [
    ...base, colCompania, colOrganismo,
    {
      key: 'motivo', header: 'Motivo',
      render: (d) => a(d, d.exclusion
        ? <DosLineas arriba={`«${d.exclusion.motivo}»`} abajo={`${d.exclusion.creadaPorNombre}, ${cuandoMarca(d.exclusion.creadaEn, hoy)}`} />
        : '—'),
    },
    ...colAcciones(botonVolver),
  ];

  const seleccionDe = (docs: DocumentoHoyDto[]): SeleccionTabla | undefined => {
    if (!puedeOperar) return undefined;
    const llaves = docs.map(llaveDe);
    return {
      seleccionados: new Set(llaves.filter((k) => marcados.has(k))),
      onCambio: (sig) => onSeleccion(llaves, sig),
      etiquetaFila: (k) => {
        const d = docs.find((x) => llaveDe(x) === k);
        return d ? `Seleccionar ${objetoDoc(d)}` : 'Seleccionar fila';
      },
    };
  };
  const tabla = (filas: DocumentoHoyDto[], aria: string, columnas: ColumnaTabla<DocumentoHoyDto>[]) => (
    <DataTable ariaLabel={aria} columnas={columnas} filas={filas} getKey={llaveDe}
      seleccion={seleccionDe(filas)} filaMarcada={(d) => marcados.has(llaveDe(d))} />
  );
  /** «Seleccionar todo» del grupo en el encabezado: solo < lg, donde la tabla pasa a tarjetas y no tiene cabecera. */
  const casillaGrupo = (docs: DocumentoHoyDto[], titulo: string) => {
    if (!puedeOperar) return undefined;
    const llaves = docs.map(llaveDe);
    const todos = llaves.every((k) => marcados.has(k));
    return (
      <span className="inline-flex h-8 w-8 items-center justify-center lg:hidden">
        <input type="checkbox" className="size-4 accent-[var(--kit-azul)]" checked={todos}
          aria-label={`Seleccionar los ${docs.length} documentos de ${titulo}`} onChange={() => onMarcarTodos(llaves, !todos)} />
      </span>
    );
  };

  return (
    <>
      {vacio ? <FlitCard>{vacio}</FlitCard>
        : soloBloques ? null
        : agrupar === 'ninguno' ? tabla(grupos[0]?.docs ?? [], 'Documentos pendientes', colsPendientes) : (
          <div className="space-y-3">
            {grupos.map((g) => (
              <FlitAcordeon key={g.clave} nivel={3} testId={`grupo-${g.clave}`} titulo={g.titulo} cantidad={g.docs.length}
                abierto={abierto(g.clave)} onToggle={() => onToggle(g.clave)} resumen={resumenGrupo(g, { agrupar, soloAlerta })}
                accion={casillaGrupo(g.docs, g.titulo)}>
                {tabla(g.docs, `Pendientes de ${g.titulo}`, colsPendientes)}
              </FlitAcordeon>
            ))}
          </div>
        )}

      {(correo.length > 0 || cliente.length > 0) && (
        <div className="space-y-3">
          {correo.length > 0 && (
            <FlitAcordeon nivel={2} testId="bloque-correo" titulo="Llegan por correo a FLIT" cantidad={correo.length}
              abierto={abierto('correo')} onToggle={() => onToggle('correo')} accion={casillaGrupo(correo, 'Llegan por correo a FLIT')}
              resumen="No van con el mensajero: se reciben en FLIT. Organismos fuera de ruta y lo que usted marque.">
              {tabla(correo, 'Documentos que llegan por correo a FLIT', colsCorreo)}
            </FlitAcordeon>
          )}
          {cliente.length > 0 && (
            <FlitAcordeon nivel={2} testId="bloque-cliente" titulo="Los gestiona el cliente" cantidad={cliente.length}
              abierto={abierto('cliente')} onToggle={() => onToggle('cliente')} accion={casillaGrupo(cliente, 'Los gestiona el cliente')}
              resumen="Salen de FLITO: no van en ninguna recogida ni generan viaje o cobro. Puede volverlos a pendientes mientras el trámite siga esperando el documento.">
              {tabla(cliente, 'Documentos que gestiona el cliente', colsCliente)}
            </FlitAcordeon>
          )}
        </div>
      )}
    </>
  );
}
