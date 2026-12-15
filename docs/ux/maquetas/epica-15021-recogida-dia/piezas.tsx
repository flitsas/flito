// Piezas compartidas de la maqueta «Recogida del día» (Épica #15021, bloque 1 · v2.1). Descartable: no es producto.
// Todo es composición del kit `components/flit/`: ningún color ni componente nuevo.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import DataTable, { type ColumnaTabla } from '@/components/flit/DataTable';
import Drawer from '@/components/flit/Drawer';
import FlitAcordeon from '@/components/flit/FlitAcordeon';
import FlitModal from '@/components/flit/FlitModal';
import GradientButton from '@/components/flit/GradientButton';
import InlineAlert from '@/components/flit/InlineAlert';
import Placa, { formatoPlaca } from '@/components/flit/Placa';
import StatusChip from '@/components/flit/StatusChip';
import { Girador, Vacio } from '@/components/flit/Cargador';
import { FlitCard, flitBtnPrimary, flitBtnSecondary, flitBtnSecondarySm, flitInp } from '@/components/flit/flitPageKit';
import {
  FECHA, ORGANISMOS, PROVEEDORES, UMBRAL, claveRecogida, cuandoRecogida, esBloqueado, etiquetaRecogida, fechaCorta, lista,
  mensajeroConProveedor, mensajeroEnFrase,
  mensajeroPorId, nombreCompania, nombreDoc, nombreMensajero, nombreOrganismo, nombreOt, nombreProveedor, objetoDoc, ordenDocs,
  otDe, otPartes, plural, proveedorDe, type Doc, type Mensajero, type Recogida,
} from './mocks';

const TINTA_2 = 'text-[color:var(--color-text-secondary)]';
const TINTA_1 = 'text-[color:var(--color-text-primary)]';
const ROTULO = `mb-1.5 block text-[0.8125rem] font-semibold ${TINTA_1}`;

/** Cabecera de la pestaña: la fecha y qué se hace aquí. El estado vive en las tarjetas de las recogidas, no en un chip. */
export function CabeceraRecogida({ linea }: { linea: ReactNode }) {
  return (
    <FlitCard>
      <h2 className={`m-0 text-lg font-semibold ${TINTA_1}`}>Recogidas del {FECHA}</h2>
      <p className={`mb-0 mt-1.5 max-w-[80ch] text-sm ${TINTA_2}`}>{linea}</p>
    </FlitCard>
  );
}

/**
 * Espera: «Día 1» · «Día 2» · «Día 3 · alerta» · «Bloqueado · sin proveedor» (compañía con la logística encendida y sin
 * proveedor: cuenta con alerta sea cual sea su día). La palabra va en el texto (no solo color).
 */
export function ChipDias({ dias, bloqueado = false }: { dias: number; bloqueado?: boolean }) {
  if (bloqueado) return <StatusChip tone="danger">Bloqueado · sin proveedor</StatusChip>;
  if (dias <= 1) return <StatusChip tone="neutral">Día 1</StatusChip>;
  if (dias < UMBRAL) return <StatusChip tone="warning">Día {dias}</StatusChip>;
  return <StatusChip tone="danger">Día {dias} · alerta</StatusChip>;
}

/** Celda de acciones mientras el API responde: el ⋮ se sustituye por un girador (la fila no se puede tocar). */
export function CeldaOcupada() {
  return <span className="inline-grid h-8 w-8 place-items-center text-[color:var(--color-action)]" aria-hidden="true"><Girador /></span>;
}

/** Dos líneas: la principal y una secundaria en tinta 2. */
function DosLineas({ arriba, abajo }: { arriba: ReactNode; abajo: ReactNode }) {
  return (
    <span className="block min-w-0">
      <span className="block">{arriba}</span>
      <span className={`block text-xs ${TINTA_2}`}>{abajo}</span>
    </span>
  );
}

/**
 * Columnas de una lista de documentos: Placa · Trámite (tipo + número y creación) · Documento · [Compañía] · [OT] ·
 * [Espera] · [extra] · [⋮]. El tipo de trámite va ANTES del documento: así se lee que el documento sale del trámite
 * (dec. 4) sin texto de mecánica. Lo que ya dice el grupo no se repite en columnas.
 */
export function columnasDocumentos({ con = [], dias = true, acciones, extra = [], atenuado }: {
  con?: Array<'compania' | 'ot'>;
  dias?: boolean;
  acciones?: (d: Doc) => ReactNode;
  extra?: ColumnaTabla<Doc>[];
  atenuado?: (d: Doc) => boolean;
}): ColumnaTabla<Doc>[] {
  const a = (d: Doc, n: ReactNode) => (atenuado?.(d) ? <span className="opacity-60">{n}</span> : n);
  return [
    { key: 'placa', header: 'Placa', render: (d) => a(d, <Placa placa={d.placa} />) },
    {
      key: 'tramite', header: 'Trámite',
      render: (d) => a(d, <DosLineas arriba={d.tipoTramite} abajo={`${d.tramite} · creado el ${fechaCorta(d.creado)}`} />),
    },
    { key: 'documento', header: 'Documento', render: (d) => a(d, nombreDoc(d.tipo)) },
    ...(con.includes('compania') ? [{ key: 'compania', header: 'Compañía', render: (d: Doc) => a(d, nombreCompania(d.compania)) }] : []),
    ...(con.includes('ot') ? [{
      key: 'ot', header: 'OT',
      render: (d: Doc) => a(d, <DosLineas arriba={nombreOrganismo(d.organismo)} abajo={nombreProveedor(proveedorDe(d.compania))} />),
    }] : []),
    ...(dias ? [{ key: 'dias', header: 'Espera', render: (d: Doc) => a(d, <ChipDias dias={d.dias} bloqueado={esBloqueado(d)} />) }] : []),
    ...extra,
    ...(acciones ? [{ key: 'acciones', header: <span className="sr-only">Acciones</span>, etiqueta: 'Acciones', acciones: true, render: acciones }] : []),
  ];
}

/** Esqueleto de ESTA estructura: cabecera, tarjetas de recogidas, tres cifras, barra de filtros y encabezados de grupo. */
export function EsqueletoHoy() {
  return (
    <div role="status" aria-busy="true" aria-label="Cargando las recogidas" data-kit="esqueleto" className="space-y-4">
      <div className="card">
        <div className="kit-esqueleto h-6 w-80 max-w-full" />
        <div className="kit-esqueleto mt-3 h-3 w-[34rem] max-w-full opacity-60" />
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {[0, 1].map((i) => (
          <div key={i} className="card">
            <div className="kit-esqueleto h-5 w-48 max-w-full" />
            <div className="kit-esqueleto mt-3 h-3 w-56 max-w-full opacity-60" />
            <div className="kit-esqueleto mt-4 h-3 w-64 max-w-full opacity-60" />
            <div className="kit-esqueleto mt-4 h-8 w-40" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="card">
            <div className="kit-esqueleto h-3 w-32 max-w-full" />
            <div className="kit-esqueleto mt-3 h-7 w-14" />
            <div className="kit-esqueleto mt-3 h-3 w-44 max-w-full opacity-60" />
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-3">
        {[0, 1, 2, 3, 4].map((i) => <div key={i} className="kit-esqueleto h-10 w-full sm:w-[200px]" />)}
      </div>
      {[0, 1, 2].map((i) => (
        <div key={i} className="card flex items-center gap-4">
          <div className="kit-esqueleto h-5 w-5 flex-none rounded-full" />
          <div className="flex flex-1 flex-col gap-2">
            <div className="kit-esqueleto h-4 w-60 max-w-full" />
            <div className="kit-esqueleto h-3 w-40 max-w-full opacity-60" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Botonera de diálogo: en celular se apila con la primaria arriba (mismo patrón que `MotivoModal`). */
function Botonera({ children }: { children: ReactNode }) {
  return <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">{children}</div>;
}

/** «Lo gestiona el cliente» (dec. 2 y 17): uno o varios documentos, un solo motivo obligatorio para todos. */
export function ModalGestionCliente({ docs, ocupado, error, onCerrar, onConfirmar }: {
  docs: Doc[]; ocupado: boolean; error: string | null;
  onCerrar: () => void; onConfirmar: (motivo: string) => void;
}) {
  const [motivo, setMotivo] = useState('');
  const id = useId();
  const uno = docs.length === 1 ? docs[0] : null;
  return (
    <FlitModal title="Lo gestiona el cliente"
      antetitulo={uno ? `${nombreDoc(uno.tipo)} · ${formatoPlaca(uno.placa)}` : plural(docs.length, 'documento', 'documentos')}
      icono="empresas" onClose={onCerrar} cierreBloqueado={ocupado}>
      {uno ? (
        <p className={`m-0 text-sm ${TINTA_2}`}>{nombreCompania(uno.compania)} · Trámite {uno.tramite} · {nombreOrganismo(uno.organismo)}</p>
      ) : (
        <ul className="m-0 max-h-[min(30vh,12rem)] list-none overflow-y-auto rounded-[9px] border border-[color:var(--color-border)] p-0"
          aria-label="Documentos que se marcan">
          {docs.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[color:var(--color-divider)] px-3 py-2 text-sm last:border-b-0">
              <Placa placa={d.placa} />
              <span className="min-w-0 flex-1">
                <span className={`block ${TINTA_1}`}>{nombreDoc(d.tipo)}</span>
                <span className={`block text-xs ${TINTA_2}`}>{nombreCompania(d.compania)} · Trámite {d.tramite}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4">
        <label htmlFor={id} className={ROTULO}>Motivo (obligatorio)</label>
        {/* Sin autoFocus: el kit enfoca el diálogo; con autoFocus, la trampa de foco guardaría el campo (y no el disparador)
            como destino al cerrar, y el foco acabaría en <body>. */}
        <textarea id={id} rows={3} className={flitInp} value={motivo} disabled={ocupado}
          placeholder="Ej.: el cliente lo recoge con su propio mensajero" aria-describedby={`${id}-efecto`}
          onChange={(e) => setMotivo(e.target.value)} />
      </div>
      <p id={`${id}-efecto`} className={`mb-0 mt-3 text-sm ${TINTA_2}`}>
        {uno
          ? 'Este documento sale de FLITO: no va en ninguna recogida, no genera viaje ni cobro y no alerta por días. Puede deshacerlo después en «Los gestiona el cliente», mientras el trámite siga esperando el documento.'
          : 'Estos documentos salen de FLITO: no van en ninguna recogida, no generan viaje ni cobro y no alertan por días. El motivo queda en cada uno. Puede deshacerlo después en «Los gestiona el cliente», mientras sus trámites sigan esperando los documentos.'}
      </p>
      {error && <p role="alert" className="mb-0 mt-3 text-sm text-[color:var(--flit-danger-ink)]">{error}</p>}
      <Botonera>
        <button type="button" className={`${flitBtnSecondary} w-full sm:w-auto`} disabled={ocupado} onClick={onCerrar}>Cancelar</button>
        <button type="button" className={`${flitBtnPrimary} w-full sm:w-auto`} disabled={ocupado || !motivo.trim()}
          aria-busy={ocupado || undefined} onClick={() => onConfirmar(motivo.trim())}>
          {ocupado ? 'Guardando…' : uno ? 'Marcar como gestión del cliente' : `Marcar como gestión del cliente (${docs.length})`}
        </button>
      </Botonera>
    </FlitModal>
  );
}

/**
 * Barra de LOTE: mismo patrón que `BarraTablaTramites` (`.barra-tabla`, sticky y opaca; solo existe con selección).
 * «Mandar a recoger» es la acción principal y abre DIRECTAMENTE el modal del mensajero (un clic). Cada acción lleva su
 * conteo accionable: «(3)» o «(3 de 4)» si lo marcado mezcla pendientes con otros bloques o con bloqueados. La que no
 * aplica no se pinta. Lo bloqueado (compañía sin proveedor) se puede marcar para el cliente o el correo, pero no se manda
 * a recoger: la línea de abajo lo dice.
 */
export function BarraLote({ n, nEnviables, nBloqueados, nCorreo, nCliente, nVolver, nVisibles, ocupado, onEnviar, onCliente, onCorreo, onVolver, onSeleccionarVisibles, onLimpiar }: {
  n: number;
  /** Marcados en «Pendientes» que se pueden mandar a recoger (su compañía tiene proveedor de logística). */
  nEnviables: number;
  /** Marcados en «Pendientes» bloqueados: su compañía tiene la logística encendida y no tiene proveedor. */
  nBloqueados: number;
  /** Marcados en «Llegan por correo a FLIT» y en «Los gestiona el cliente». */
  nCorreo: number; nCliente: number;
  /** Marcados que pueden volver a pendientes: los del cliente y los de correo marcados a mano. */
  nVolver: number;
  /** Documentos de la lista que se ven y aún no están marcados (para «Seleccionar los N»). */
  nVisibles: { total: number; faltan: number };
  ocupado: boolean;
  onEnviar: () => void; onCliente: () => void; onCorreo: () => void; onVolver: () => void;
  onSeleccionarVisibles: () => void; onLimpiar: () => void;
}) {
  const cuenta = (k: number) => (k < n ? `${k} de ${n}` : `${k}`);
  const nPendientes = nEnviables + nBloqueados;
  const nAlCliente = nPendientes + nCorreo;
  const partes = [
    nEnviables ? plural(nEnviables, 'pendiente', 'pendientes') : '', nBloqueados ? plural(nBloqueados, 'bloqueado', 'bloqueados') : '',
    nCorreo ? `${nCorreo} por correo` : '', nCliente ? `${nCliente} del cliente` : '',
  ].filter(Boolean);
  const losBloqueados = nBloqueados === 1 ? 'el bloqueado no se puede' : 'los bloqueados no se pueden';
  const desajuste = partes.length > 1
    ? `De los ${n} marcados: ${lista(partes)}. Cada acción dice a cuántos aplica${nBloqueados ? `; ${losBloqueados} mandar a recoger` : ''}.`
    : !nBloqueados ? ''
      : n === 1 ? 'El marcado está bloqueado: no se puede mandar a recoger hasta que su compañía tenga proveedor de logística.'
        : `Los ${n} marcados están bloqueados: no se pueden mandar a recoger hasta que su compañía tenga proveedor de logística.`;
  return (
    <div className="barra-tabla" data-modo="seleccion" data-testid="barra-lote">
      <div className="barra-tabla__fila">
        <span className="barra-tabla__cuenta outline-none" data-foco="lista" tabIndex={-1} aria-live="polite">
          {plural(n, 'seleccionado', 'seleccionados')}
        </span>
        <div className="barra-tabla__acciones max-sm:grid-cols-1">
          {nEnviables > 0 && <GradientButton variant="primary" size="sm" disabled={ocupado} onClick={onEnviar}>Mandar a recoger ({cuenta(nEnviables)})</GradientButton>}
          {nAlCliente > 0 && <GradientButton variant="secondary" size="sm" disabled={ocupado} onClick={onCliente}>Lo gestiona el cliente ({cuenta(nAlCliente)})</GradientButton>}
          {nPendientes > 0 && <GradientButton variant="secondary" size="sm" disabled={ocupado} onClick={onCorreo}>Llega por correo a FLIT ({cuenta(nPendientes)})</GradientButton>}
          {nVolver > 0 && <GradientButton variant="secondary" size="sm" disabled={ocupado} onClick={onVolver}>Volver a pendientes ({cuenta(nVolver)})</GradientButton>}
        </div>
        <div className="barra-tabla__der">
          {nVisibles.faltan > 0 && (
            <GradientButton type="button" variant="ghost" size="sm" disabled={ocupado} onClick={onSeleccionarVisibles}>
              Seleccionar los {nVisibles.total}
            </GradientButton>
          )}
          <GradientButton type="button" variant="ghost" size="sm" disabled={ocupado} onClick={onLimpiar}>Limpiar selección</GradientButton>
        </div>
      </div>
      {desajuste && <p className="barra-tabla__desajuste">{desajuste}</p>}
    </div>
  );
}

/* ── Recogidas enviadas ────────────────────────────────────────────────────────────────────────────────────── */

/** Organismos de unos documentos, en el orden de la ruta. */
const organismosDe = (ds: Doc[]) => ORGANISMOS.filter((o) => ds.some((d) => d.organismo === o.id)).map((o) => o.nombre);

/** Documentos de una recogida agrupados por mensajero (por proveedor y luego por nombre). */
export function porMensajero(ds: Doc[]): Array<{ mensajero: Mensajero | undefined; docs: Doc[] }> {
  const orden = (m?: Mensajero) => PROVEEDORES.findIndex((p) => p.id === m?.proveedor);
  const ids = [...new Set(ds.map((d) => d.mensajero ?? ''))];
  return ids.map((id) => ({ mensajero: mensajeroPorId(id), docs: ds.filter((d) => (d.mensajero ?? '') === id) }))
    .sort((a, b) => orden(a.mensajero) - orden(b.mensajero) || (a.mensajero?.nombre ?? '').localeCompare(b.mensajero?.nombre ?? ''));
}

/**
 * Tarjeta de una recogida enviada (decisión 3 de David): número y hora, cuántos documentos y de qué organismos, y cada
 * mensajero con su proveedor. Es la prueba visible de que algo salió. Si le sacan todos los documentos queda «Anulada»
 * (el número no se reutiliza). La de un día anterior con alguna OT sin cerrar lleva su fecha y el chip «Sin cerrar ·
 * alerta» (desde el día hábil siguiente al envío; en la app, el API marca la alerta).
 */
export function TarjetaRecogida({ recogida, docs, soloLectura, ocupado, onVer, onCambiar }: {
  recogida: Recogida; docs: Doc[]; soloLectura: boolean; ocupado: boolean;
  onVer: () => void; onCambiar: () => void;
}) {
  const anulada = docs.length === 0;
  const anterior = !!recogida.dia;
  const resumen = anulada ? 'Se devolvieron todos sus documentos'
    : `${plural(docs.length, 'documento', 'documentos')} · ${plural(organismosDe(docs).length, 'organismo', 'organismos')}`;
  return (
    <FlitCard className="flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 tabIndex={-1} data-recogida={claveRecogida(recogida)} className={`m-0 text-base font-semibold ${TINTA_1} outline-none`}>
          Recogida {recogida.numero} · {cuandoRecogida(recogida)}
        </h3>
        <StatusChip tone={anulada ? 'neutral' : anterior ? 'danger' : 'success'}>
          {anulada ? 'Anulada' : anterior ? 'Sin cerrar · alerta' : 'Enviada'}
        </StatusChip>
      </div>
      <p className={`mb-0 mt-1 text-sm ${TINTA_2}`}>{resumen} · Envió {recogida.por}</p>
      {!anulada && (
        <ul className="m-0 mt-3 list-none space-y-2.5 border-t border-[color:var(--color-divider)] p-0 pt-3" aria-label={`Mensajeros de la recogida ${etiquetaRecogida(recogida)}`}>
          {porMensajero(docs).map(({ mensajero, docs: ds }) => (
            <li key={mensajero?.id ?? 'sin'} className="text-sm">
              <span className={`block ${TINTA_1}`}>
                <span className="font-semibold">{mensajero?.nombre ?? 'Sin mensajero'}</span>
                {mensajero && ` · ${nombreProveedor(mensajero.proveedor)}`}
              </span>
              <span className={`block text-xs ${TINTA_2}`}>{plural(ds.length, 'documento', 'documentos')}: {lista(organismosDe(ds))}</span>
            </li>
          ))}
        </ul>
      )}
      {!anulada && (
        <div className="mt-auto flex flex-wrap gap-2 pt-4">
          <button type="button" className={flitBtnSecondarySm} aria-label={`Ver los documentos de la recogida ${etiquetaRecogida(recogida)}`} onClick={onVer}>
            Ver documentos
          </button>
          {!soloLectura && (
            <button type="button" className={flitBtnSecondarySm} disabled={ocupado}
              aria-label={`Cambiar el mensajero de la recogida ${etiquetaRecogida(recogida)}`} onClick={onCambiar}>
              Cambiar mensajero
            </button>
          )}
        </div>
      )}
    </FlitCard>
  );
}

/**
 * «Ver documentos» de una recogida (panel lateral): lo que lleva cada mensajero, OT por OT. D2: mientras el mensajero no
 * haya empezado, Operaciones devuelve a pendientes un documento («Devolver a pendientes», sin motivo) o todos los de una
 * OT («Liberar OT», con motivo, en un diálogo encima del panel). Un botón por fila y no el ⋮: `MenuFila` cuelga de
 * <body> con z-[55] y queda DEBAJO del panel (el kit no lo admite dentro de un modal).
 */
export function DrawerRecogida({ recogida, docs, soloLectura, ocupado, ocupados, onCerrar, onDevolver, onLiberar }: {
  recogida: Recogida; docs: Doc[]; soloLectura: boolean;
  /** Hay una acción en curso: «Liberar OT» queda deshabilitado. */
  ocupado: boolean;
  /** Documentos que se están devolviendo uno a uno («Devolviendo…»). */
  ocupados: string[];
  onCerrar: () => void; onDevolver: (d: Doc) => void; onLiberar: (ot: string) => void;
}) {
  return (
    <Drawer title={`Recogida ${recogida.numero} · ${cuandoRecogida(recogida)}`} antetitulo={`Enviada por ${recogida.por}`} onClose={onCerrar}>
      {!soloLectura && docs.length > 0 && (
        <p className={`m-0 text-sm ${TINTA_2}`}>
          Mientras el mensajero no haya empezado, puede devolver a pendientes un documento o, con «Liberar OT», todos los de
          una OT: siguen con sus días contados y puede mandarlos en la siguiente recogida.
        </p>
      )}
      {docs.length === 0 ? (
        <Vacio icono="check" texto="Esta recogida se quedó sin documentos." detalle="Quedó anulada; su número no se vuelve a usar." />
      ) : porMensajero(docs).map(({ mensajero, docs: ds }) => (
        <section key={mensajero?.id ?? 'sin'} className="mt-5" aria-label={mensajero ? mensajeroConProveedor(mensajero) : 'Sin mensajero'}>
          <h3 className={`m-0 text-sm font-semibold ${TINTA_1}`}>
            {mensajero ? mensajeroConProveedor(mensajero) : 'Sin mensajero'}
            <span className={`font-normal ${TINTA_2}`}> · {plural(ds.length, 'documento', 'documentos')}</span>
          </h3>
          {otsDe(ds).map((o) => {
            const deOt = ds.filter((d) => otDe(d) === o);
            return (
              <div key={o} className="mt-2 rounded-[9px] border border-[color:var(--color-border)]" data-testid={`ot-${o}`}>
                {/* El título envuelve y el botón se queda a la derecha, en todas las OT a la misma altura. */}
                <div className="flex items-center gap-3 border-b border-[color:var(--color-divider)] px-3 py-2">
                  <h4 className={`m-0 min-w-0 flex-1 text-sm font-semibold ${TINTA_1}`}>
                    {nombreOrganismo(otPartes(o).organismo)}
                    <span className={`font-normal ${TINTA_2}`}> · {plural(deOt.length, 'documento', 'documentos')}</span>
                  </h4>
                  {!soloLectura && (
                    <button type="button" className={`${flitBtnSecondarySm} flex-none`} disabled={ocupado}
                      aria-label={`Liberar la OT ${nombreOt(o)} de la recogida ${etiquetaRecogida(recogida)}`} onClick={() => onLiberar(o)}>
                      Liberar OT
                    </button>
                  )}
                </div>
                <ul className="m-0 list-none p-0" aria-label={`Documentos de la OT ${nombreOt(o)}`}>
                  {deOt.map((d) => {
                    const ocupada = ocupados.includes(d.id);
                    return (
                      <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-[color:var(--color-divider)] px-3 py-2.5 last:border-b-0">
                        <Placa placa={d.placa} />
                        <span className={`min-w-0 flex-[1_1_12rem] text-sm ${ocupada ? 'opacity-60' : ''}`}>
                          <span className={`block ${TINTA_1}`}>{nombreDoc(d.tipo)} · {d.tipoTramite} {d.tramite}</span>
                          <span className={`block text-xs ${TINTA_2}`}>{nombreCompania(d.compania)}</span>
                        </span>
                        {!soloLectura && (
                          <button type="button" className={flitBtnSecondarySm} disabled={ocupada || ocupado} aria-busy={ocupada || undefined}
                            aria-label={`Devolver a pendientes ${objetoDoc(d)}`} onClick={() => onDevolver(d)}>
                            {ocupada ? 'Devolviendo…' : 'Devolver a pendientes'}
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </section>
      ))}
    </Drawer>
  );
}

/**
 * «Liberar OT» ([OT-ABIERTA], D2): devuelve a pendientes TODOS los documentos de una OT enviada que el mensajero no ha
 * empezado, con motivo obligatorio (texto corto). Diálogo del kit encima del panel (el kit apila modales: Escape cierra
 * solo el de arriba). Si era la última OT de la recogida, la recogida queda «Anulada»; el texto lo avisa antes.
 */
export function ModalLiberarOt({ recogida, ot, docs, ultima, motivoInicial = '', ocupado, error, onCerrar, onConfirmar }: {
  recogida: Recogida; ot: string; docs: Doc[];
  /** Es la única OT que le queda a la recogida: al liberarla, la recogida se anula. */
  ultima: boolean;
  motivoInicial?: string; ocupado: boolean; error: string | null;
  onCerrar: () => void; onConfirmar: (motivo: string) => void;
}) {
  const [motivo, setMotivo] = useState(motivoInicial);
  const id = useId();
  const mensajero = nombreMensajero(docs[0]?.mensajero);
  const uno = docs.length === 1;
  return (
    <FlitModal title="Liberar OT" antetitulo={`Recogida ${recogida.numero} · ${cuandoRecogida(recogida)}`}
      icono="devolucion" onClose={onCerrar} cierreBloqueado={ocupado}>
      <p className={`m-0 text-sm font-semibold ${TINTA_1}`}>{nombreOt(ot)}</p>
      <p className={`m-0 mt-1 text-sm ${TINTA_2}`}>{plural(docs.length, 'documento', 'documentos')} con {mensajero}</p>
      <div className="mt-4">
        <label htmlFor={id} className={ROTULO}>Motivo (obligatorio)</label>
        {/* Sin autoFocus, como en «Lo gestiona el cliente»: al cerrar, el foco vuelve a «Liberar OT». */}
        <input id={id} type="text" maxLength={300} className={flitInp} value={motivo} disabled={ocupado}
          placeholder="Ej.: nadie pudo ir al organismo" aria-describedby={`${id}-efecto`} onChange={(e) => setMotivo(e.target.value)} />
      </div>
      <p id={`${id}-efecto`} className={`mb-0 mt-3 text-sm ${TINTA_2}`}>
        {uno ? `Su documento vuelve a pendientes, con sus días contados, y ${mensajero} ya no lo recoge.`
          : `Sus ${docs.length} documentos vuelven a pendientes, con sus días contados, y ${mensajero} ya no los recoge.`}
        {ultima && ` Es la única OT que le queda a la recogida ${recogida.numero}: la recogida queda anulada.`}
      </p>
      {error && <p role="alert" className="mb-0 mt-3 text-sm text-[color:var(--flit-danger-ink)]">{error}</p>}
      <Botonera>
        <button type="button" className={`${flitBtnSecondary} w-full sm:w-auto`} disabled={ocupado} onClick={onCerrar}>Cancelar</button>
        <button type="button" className={`${flitBtnPrimary} w-full sm:w-auto`} disabled={ocupado || !motivo.trim()}
          aria-busy={ocupado || undefined} onClick={() => onConfirmar(motivo.trim())}>
          {ocupado ? 'Liberando…' : 'Liberar OT'}
        </button>
      </Botonera>
    </FlitModal>
  );
}

/* ── Mensajero de la recogida (decisiones de David: 17:40 y aprobación de la v2) ─────────────────────────────── */

/** Documento → mensajero (lo que recibe la página: el mensajero de la OT de cada documento). */
export type Asignacion = Record<string, string>;
export interface ResultadoMensajero { principal: string; asignacion: Asignacion; desmarcados: string[] }

/** «3 documentos son de compañías que trabajan con …» / «1 documento es de una compañía que trabaja con …». */
function textoConflicto(k: number, proveedor: string, principal: string, sinMensajeros: boolean): string {
  const uno = k === 1;
  const sujeto = uno ? `1 documento es de una compañía que trabaja con ${nombreProveedor(proveedor)}`
    : `${k} documentos son de compañías que trabajan con ${nombreProveedor(proveedor)}`;
  const lo = uno ? 'lo' : 'los';
  if (sinMensajeros) {
    return `${sujeto}, que no tiene mensajeros activos. Desmárque${lo} para no incluir${lo} en esta recogida.`;
  }
  return `${sujeto}. ${mensajeroEnFrase(principal)} no puede recoger${lo}. Elija un mensajero de ${nombreProveedor(proveedor)} o desmárque${lo} para no incluir${lo} en esta recogida.`;
}

/** «Listo: los 3 van con Carla Muestra.» · «Listo: 1 va con Elena Ficticia y 1 desmarcado sigue en pendientes.» */
function textoResuelto(marcados: Doc[], desmarcados: number, elegido: (d: Doc) => string): string {
  if (marcados.length === 0) {
    return desmarcados === 1 ? 'Desmarcado: sigue en pendientes y no va en esta recogida.'
      : `Desmarcados: los ${desmarcados} siguen en pendientes y no van en esta recogida.`;
  }
  const carga = new Map<string, number>();
  for (const d of marcados) carga.set(elegido(d), (carga.get(elegido(d)) ?? 0) + 1);
  const filas = [...carga.entries()];
  const partes = filas.length === 1 && desmarcados === 0
    ? [marcados.length === 1 ? `va con ${nombreMensajero(filas[0][0])}` : `los ${marcados.length} van con ${nombreMensajero(filas[0][0])}`]
    : filas.map(([m, n]) => `${n} ${n === 1 ? 'va' : 'van'} con ${nombreMensajero(m)}`);
  if (desmarcados) partes.push(desmarcados === 1 ? '1 desmarcado sigue en pendientes' : `${desmarcados} desmarcados siguen en pendientes`);
  return `Listo: ${lista(partes)}.`;
}

/** Posición del organismo en la ruta: ordena las OT y las filas por OT. */
const ordenOrganismo = (organismo: string) => ORGANISMOS.findIndex((o) => o.id === organismo);
const ordenOt = (a: string, b: string) => ordenOrganismo(otPartes(a).organismo) - ordenOrganismo(otPartes(b).organismo);
export const otsDe = (ds: Doc[]) => [...new Set(ds.map(otDe))].sort(ordenOt);

/**
 * Modal del mensajero. Lo abre «Mandar a recoger» directamente (un clic) y «Cambiar mensajero» de una tarjeta.
 * Arriba, UN «Mensajero para toda la recogida» (cada mensajero con su proveedor; preseleccionado el último usado).
 * El mensajero se asigna POR OT (organismo × proveedor): una OT nunca tiene dos mensajeros.
 *  · Las OT del proveedor del mensajero de arriba van con él. En «OT de <proveedor>» (plegado) se cambia el de una OT
 *    como excepción. Solo aparece con 2 OT o más de ese proveedor (con una, basta cambiar el de arriba) o si una OT ya
 *    tiene excepción, para poder deshacerla.
 *  · Regla (ADR-0039): un mensajero solo recoge documentos de compañías de su proveedor. Las OT de otro proveedor quedan
 *    en conflicto, agrupadas por proveedor: se resuelven eligiendo un mensajero de ESE proveedor (en cualquier fila de la
 *    OT, o para todo el grupo) o DESMARCANDO sus registros con la casilla de la lista (desmarcado = no se envía y sigue
 *    en pendientes). Desmarcar es por registro; mientras a una OT le quede uno marcado, necesita su mensajero.
 * El botón principal queda deshabilitado mientras quede una OT sin resolver; el pie fijo dice por qué.
 */
export function ModalMensajero({ modo, numero, hora, docs, principalInicial, asignacionInicial, desmarcadosIniciales, excepcionesAbiertas, mensajeros, error, ocupado, onCambioMarca, onCerrar, onConfirmar }: {
  modo: 'enviar' | 'cambiar';
  numero: number;
  /** Solo al cambiar: la hora en que salió. */
  hora?: string;
  /** Con lo que se abrió: lo marcado (enviar) o lo que lleva la recogida (cambiar). */
  docs: Doc[];
  /** Preselección del «Mensajero para toda la recogida»: el último usado (enviar) o el de la recogida (cambiar). */
  principalInicial: string;
  /** Mensajero ya elegido por documento (cambiar: el actual; vistas de demostración). Se lee por OT. */
  asignacionInicial?: Asignacion;
  /** Documentos ya desmarcados (vistas de demostración). */
  desmarcadosIniciales?: string[];
  /** Vista de demostración: «OT de <proveedor>» empieza desplegada. */
  excepcionesAbiertas?: boolean;
  /** Mensajeros activos. */
  mensajeros: Mensajero[];
  error: string | null; ocupado: boolean;
  /** Al enviar, desmarcar aquí es desmarcar en la lista (decisión de David): la página lo refleja al momento. */
  onCambioMarca?: (ids: string[], marcado: boolean) => void;
  onCerrar: () => void; onConfirmar: (r: ResultadoMensajero) => void;
}) {
  const id = useId();
  const enviar = modo === 'enviar';
  const activo = (m: string) => mensajeros.some((x) => x.id === m);
  const provDoc = (d: Doc) => proveedorDe(d.compania);
  const [principal, setPrincipal] = useState(() => (activo(principalInicial) ? principalInicial : ''));
  /** OT → mensajero elegido a mano: una excepción (OT del proveedor de arriba) o el de una OT en conflicto. */
  const [porOt, setPorOt] = useState<Record<string, string>>(() => {
    const provInicial = mensajeroPorId(principalInicial)?.proveedor;
    const r: Record<string, string> = {};
    for (const d of docs) {
      const m = asignacionInicial?.[d.id];
      const o = otDe(d);
      if (m && !(o in r) && !(provDoc(d) === provInicial && m === principalInicial)) r[o] = m;
    }
    return r;
  });
  const [desmarcados, setDesmarcados] = useState<Set<string>>(() => new Set(desmarcadosIniciales));
  const [verExcepciones, setVerExcepciones] = useState(!!excepcionesAbiertas);

  const provPrincipal = mensajeroPorId(principal)?.proveedor ?? '';
  const propios = (p: string) => mensajeros.filter((m) => m.proveedor === p);
  const provOt = (o: string) => otPartes(o).proveedor;
  /** Mensajero de una OT: el elegido a mano; si no hay, el de arriba cuando es de su proveedor. */
  const mensajeroOt = (o: string) => porOt[o] ?? (provOt(o) === provPrincipal ? principal : '');
  const otValida = (o: string) => { const m = mensajeroPorId(mensajeroOt(o)); return !!m && m.proveedor === provOt(o) && activo(m.id); };
  const elegido = (d: Doc) => mensajeroOt(otDe(d));
  const valido = (d: Doc) => otValida(otDe(d));
  const marcados = docs.filter((d) => !desmarcados.has(d.id));
  const enConflicto = principal ? docs.filter((d) => provDoc(d) !== provPrincipal) : [];
  const grupos = PROVEEDORES.filter((p) => enConflicto.some((d) => provDoc(d) === p.id)).map((p) => ({
    proveedor: p.id,
    // Filas ordenadas por OT: las de una misma OT quedan juntas (comparten mensajero).
    docs: enConflicto.filter((d) => provDoc(d) === p.id).sort((a, b) => ordenOrganismo(a.organismo) - ordenOrganismo(b.organismo) || ordenDocs(a, b)),
  }));
  const porResolver = enConflicto.filter((d) => !desmarcados.has(d.id) && !valido(d));
  const otsPorResolver = otsDe(porResolver);
  const nOts = otsDe(marcados).length;
  const listo = !!principal && marcados.length > 0 && marcados.every(valido);

  const marcar = (ids: string[], si: boolean) => {
    setDesmarcados((prev) => { const s = new Set(prev); ids.forEach((k) => (si ? s.delete(k) : s.add(k))); return s; });
    if (enviar) onCambioMarca?.(ids, si);
  };
  /** Mensajero para unas OT. Si es el de arriba y la OT es de su proveedor, la OT vuelve a seguirlo (deja de ser excepción). */
  const elegirOt = (os: string[], m: string) => setPorOt((prev) => {
    const r = { ...prev };
    for (const o of os) { if (!m || (m === principal && provOt(o) === provPrincipal)) delete r[o]; else r[o] = m; }
    return r;
  });

  // Resumen del envío (también explica por qué el botón principal está deshabilitado).
  const carga = new Map<string, number>();
  for (const d of marcados) if (valido(d)) carga.set(elegido(d), (carga.get(elegido(d)) ?? 0) + 1);
  const filasCarga = [...carga.entries()].sort((a, b) => b[1] - a[1]);
  const verbo = enviar ? (filasCarga.length === 1 ? 'Sale' : 'Salen') : (filasCarga.length === 1 ? 'Va' : 'Van');
  const salida = filasCarga.length === 0 ? ''
    : filasCarga.length === 1 ? `${verbo} ${nombreMensajero(filasCarga[0][0])} con ${plural(filasCarga[0][1], 'documento', 'documentos')}.`
      : `${verbo} ${filasCarga.length} mensajeros: ${lista(filasCarga.map(([m, n], i) => `${nombreMensajero(m)} con ${i === 0 ? plural(n, 'documento', 'documentos') : n}`))}.`;
  const lo = porResolver.length === 1 ? 'lo' : 'los';
  const soloDesmarcar = porResolver.every((d) => propios(provDoc(d)).length === 0);
  const motivo = !principal ? 'Elija el mensajero para toda la recogida.'
    : marcados.length === 0 ? 'No queda nada marcado: marque al menos un documento.'
      : !porResolver.length ? ''
        : soloDesmarcar ? `Falta resolver ${plural(porResolver.length, 'documento', 'documentos')}: desmárque${lo} para no incluir${lo} en esta recogida.`
          : `${otsPorResolver.length === 1 ? 'Falta 1 OT' : `Faltan ${otsPorResolver.length} OT`} por resolver: elija un mensajero de su proveedor o desmarque ${porResolver.length === 1 ? 'su documento' : 'sus documentos'}.`;

  const opcionesPrincipal = [...mensajeros].sort((a, b) =>
    PROVEEDORES.findIndex((p) => p.id === a.proveedor) - PROVEEDORES.findIndex((p) => p.id === b.proveedor) || a.nombre.localeCompare(b.nombre));
  const ayudaPrincipal = !principal || !enviar ? null
    : principal === principalInicial ? 'Es el último que usó.' : `El último que usó fue ${nombreMensajero(principalInicial)}.`;
  const todoDelPrincipal = !!principal && enConflicto.length === 0;

  // OT del proveedor del mensajero de arriba: van con él salvo excepción.
  const otsPropias = principal ? otsDe(marcados.filter((d) => provDoc(d) === provPrincipal)) : [];
  const excepciones = otsPropias.filter((o) => porOt[o] && porOt[o] !== principal);
  const restoPropias = otsPropias.length - excepciones.length;
  const resumenExcepciones = !excepciones.length
    ? `Las ${otsPropias.length} van con ${nombreMensajero(principal)}. Puede cambiar el mensajero de una OT como excepción.`
    : `Con otro mensajero: ${lista(excepciones.map((o) => `${nombreOrganismo(otPartes(o).organismo)} (${nombreMensajero(porOt[o])})`))}.${
      restoPropias === 0 ? '' : restoPropias === 1 ? ` La otra va con ${nombreMensajero(principal)}.` : ` Las demás van con ${nombreMensajero(principal)}.`}`;
  /** Con una sola OT basta cambiar el de arriba; la lista se muestra igual si esa OT ya tiene excepción (para deshacerla). */
  const verListaExcepciones = otsPropias.length >= 2 || excepciones.length > 0;
  // Si la lista desaparece con el foco dentro (se deshizo la única excepción), el foco va al select de arriba: nunca <body>.
  const refPrincipal = useRef<HTMLSelectElement>(null);
  const listaAntes = useRef(verListaExcepciones);
  useEffect(() => {
    if (listaAntes.current && !verListaExcepciones && (!document.activeElement || document.activeElement === document.body)) {
      refPrincipal.current?.focus();
    }
    listaAntes.current = verListaExcepciones;
  }, [verListaExcepciones]);

  // Tabla compacta del modal: placa y documento en una sola columna para que el mensajero quepa sin scroll horizontal.
  const columnas = (proveedor: string, idAyuda?: string): ColumnaTabla<Doc>[] => [
    {
      key: 'documento', header: 'Documento', render: (d) => (
        <div className="flex flex-col items-start gap-1">
          <Placa placa={d.placa} />
          <span className={`text-xs ${TINTA_2}`}>{nombreDoc(d.tipo)} · {d.tipoTramite} {d.tramite}</span>
        </div>
      ),
    },
    { key: 'ot', header: 'OT y compañía', render: (d) => <DosLineas arriba={nombreOrganismo(d.organismo)} abajo={nombreCompania(d.compania)} /> },
    {
      // El ancho mínimo va en el select: `min-width` en una celda no cuenta en una tabla de diseño automático.
      key: 'mensajero', header: 'Mensajero de la OT', render: (d) => {
        if (desmarcados.has(d.id)) return <span className={`text-sm ${TINTA_2}`}>Desmarcado: sigue en pendientes</span>;
        if (propios(proveedor).length === 0) return <span className={`text-sm ${TINTA_2}`}>Sin mensajeros activos</span>;
        const o = otDe(d);
        const ok = otValida(o);
        return (
          <select className={`${flitInp} min-w-[12rem]`} aria-label={`Mensajero de la OT ${nombreOrganismo(d.organismo)} (${objetoDoc(d)})`}
            aria-describedby={idAyuda} value={ok ? mensajeroOt(o) : ''} disabled={ocupado}
            aria-invalid={!ok || undefined} onChange={(e) => elegirOt([o], e.target.value)}>
            <option value="">Elija un mensajero</option>
            {propios(proveedor).map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
          </select>
        );
      },
    },
  ];

  return (
    <FlitModal wide title={enviar ? 'Mandar a recoger' : 'Cambiar mensajero'} icono="empresas"
      antetitulo={enviar ? `Recogida ${numero} · ${FECHA}` : `Recogida ${numero} · ${hora ?? ''}`}
      onClose={onCerrar} cierreBloqueado={ocupado}>
      <p className={`m-0 text-sm ${TINTA_2}`}>
        {enviar
          ? `Van ${plural(marcados.length, 'documento', 'documentos')} de ${plural(nOts, 'OT', 'OT')}. Lo que no está marcado sigue pendiente para la siguiente recogida.`
          : `Lleva ${plural(marcados.length, 'documento', 'documentos')} de ${plural(nOts, 'OT', 'OT')}. Puede cambiar el mensajero mientras no haya empezado la recogida; lo que desmarque vuelve a pendientes.`}
      </p>
      {error && <div className="mt-3"><InlineAlert tono="danger"><p className="m-0">{error}</p></InlineAlert></div>}

      <div className="mt-4 max-w-[26rem]">
        <label htmlFor={`${id}-principal`} className={ROTULO}>Mensajero para toda la recogida</label>
        <select id={`${id}-principal`} ref={refPrincipal} className={flitInp} value={principal} disabled={ocupado}
          aria-describedby={ayudaPrincipal ? `${id}-principal-ayuda` : undefined} onChange={(e) => setPrincipal(e.target.value)}>
          <option value="">Elija un mensajero</option>
          {opcionesPrincipal.map((m) => <option key={m.id} value={m.id}>{mensajeroConProveedor(m)}</option>)}
        </select>
        {ayudaPrincipal && <p id={`${id}-principal-ayuda`} className={`mb-0 mt-1 text-xs ${TINTA_2}`}>{ayudaPrincipal}</p>}
      </div>
      {todoDelPrincipal && marcados.length > 0 && (
        <div className="mt-3">
          <InlineAlert tono="ok">
            <p className="m-0">
              {excepciones.length
                ? `${marcados.length === 1 ? 'El documento es de una compañía que trabaja' : `Los ${marcados.length} documentos son de compañías que trabajan`} con ${nombreProveedor(provPrincipal)}: no hay nada por resolver.`
                : marcados.length === 1
                  ? `${mensajeroEnFrase(principal)} puede recoger el documento: es de una compañía que trabaja con ${nombreProveedor(provPrincipal)}.`
                  : `${mensajeroEnFrase(principal)} puede recoger los ${marcados.length} documentos: todos son de compañías que trabajan con ${nombreProveedor(provPrincipal)}.`}
            </p>
          </InlineAlert>
        </div>
      )}

      {/* Excepción por OT (caso a): lista plegada, una fila por OT con su mensajero. Por defecto, todas con el de arriba.
          Con una sola OT no hace falta (basta cambiar el de arriba), salvo que ya tenga excepción: así se puede deshacer. */}
      {verListaExcepciones && (
        <div className="mt-4">
          <FlitAcordeon nivel={3} testId="excepciones-ot" titulo={`OT de ${nombreProveedor(provPrincipal)}`} cantidad={otsPropias.length}
            abierto={verExcepciones} onToggle={() => setVerExcepciones((v) => !v)} resumen={resumenExcepciones}>
            <ul className="m-0 list-none rounded-[9px] border border-[color:var(--color-border)] p-0" aria-label={`Mensajero de cada OT de ${nombreProveedor(provPrincipal)}`}>
              {otsPropias.map((o) => (
                <li key={o} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[color:var(--color-divider)] px-3 py-2.5 last:border-b-0">
                  <span className="min-w-0 flex-[1_1_12rem] text-sm">
                    <span className={`block font-semibold ${TINTA_1}`}>{nombreOrganismo(otPartes(o).organismo)}</span>
                    <span className={`block text-xs ${TINTA_2}`}>{plural(marcados.filter((d) => otDe(d) === o).length, 'documento', 'documentos')}</span>
                  </span>
                  <select className={`${flitInp} sm:w-[20rem]`} value={mensajeroOt(o)} disabled={ocupado}
                    aria-label={`Mensajero de la OT ${nombreOt(o)}`} onChange={(e) => elegirOt([o], e.target.value)}>
                    {propios(provPrincipal).map((m) => (
                      <option key={m.id} value={m.id}>{m.id === principal ? `${m.nombre} (el de toda la recogida)` : m.nombre}</option>
                    ))}
                  </select>
                </li>
              ))}
            </ul>
          </FlitAcordeon>
        </div>
      )}

      {grupos.map((g) => {
        const sinMensajeros = propios(g.proveedor).length === 0;
        const marcadosG = g.docs.filter((d) => !desmarcados.has(d.id));
        const pendientesG = marcadosG.filter((d) => !valido(d));
        const comunes = [...new Set(otsDe(marcadosG).map((o) => (otValida(o) ? mensajeroOt(o) : '')))];
        const valorGrupo = comunes.length === 1 ? comunes[0] : '';
        const idGrupo = `${id}-grupo-${g.proveedor}`;
        /** Alguna OT del grupo tiene 2 filas o más: se explica que comparten mensajero. */
        const hayCompartidas = otsDe(g.docs).some((o) => g.docs.filter((d) => otDe(d) === o).length > 1);
        const conSelectores = !sinMensajeros && marcadosG.length > 0;
        return (
          <section key={g.proveedor} className="mt-5" aria-labelledby={`${idGrupo}-titulo`} data-testid={`conflicto-${g.proveedor}`}>
            {/* Casilla de grupo = «Desmarcar los N de <proveedor>» con el mismo control que la lista. Desde lg la hace
                la casilla de la cabecera de la tabla; por debajo (tabla en tarjetas, sin thead) va delante del título. */}
            <div className="flex items-center gap-2">
              <span className="inline-flex h-8 w-8 flex-none items-center justify-center lg:hidden">
                <input type="checkbox" className="h-4 w-4 accent-[var(--kit-azul)]" checked={marcadosG.length === g.docs.length}
                  aria-label={`Seleccionar los ${g.docs.length} documentos de ${nombreProveedor(g.proveedor)}`}
                  onChange={() => marcar(g.docs.map((d) => d.id), marcadosG.length !== g.docs.length)} />
              </span>
              <h3 id={`${idGrupo}-titulo`} className={`m-0 min-w-0 text-sm font-semibold ${TINTA_1}`}>
                {nombreProveedor(g.proveedor)} · {plural(g.docs.length, 'documento', 'documentos')}
              </h3>
            </div>
            <div className="mt-2">
              <InlineAlert tono={pendientesG.length ? 'warn' : 'ok'}>
                <p className="m-0">
                  {pendientesG.length
                    ? textoConflicto(pendientesG.length, g.proveedor, principal, sinMensajeros)
                    : textoResuelto(marcadosG, g.docs.length - marcadosG.length, elegido)}
                </p>
              </InlineAlert>
            </div>
            {conSelectores && (
              <div className="mt-3">
                <label htmlFor={`${idGrupo}-select`} className={ROTULO}>
                  Elegir mensajero de {nombreProveedor(g.proveedor)} para {marcadosG.length === 1 ? 'el marcado' : `los ${marcadosG.length} marcados`}
                </label>
                <select id={`${idGrupo}-select`} className={`${flitInp} max-w-[26rem]`} value={valorGrupo} disabled={ocupado}
                  onChange={(e) => { if (e.target.value) elegirOt(otsDe(g.docs), e.target.value); }}>
                  <option value="">{comunes.length > 1 ? 'Varios mensajeros' : 'Elija un mensajero'}</option>
                  {propios(g.proveedor).map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
                </select>
              </div>
            )}
            {conSelectores && hayCompartidas && (
              <p id={`${idGrupo}-ayuda`} className={`mb-0 mt-3 text-xs ${TINTA_2}`}>
                Cada OT va con un solo mensajero: al elegirlo en una fila, cambia en todas las filas de esa OT.
              </p>
            )}
            <div className="mt-3">
              <DataTable ariaLabel={`Documentos de ${nombreProveedor(g.proveedor)}`} filas={g.docs}
                columnas={columnas(g.proveedor, conSelectores && hayCompartidas ? `${idGrupo}-ayuda` : undefined)}
                getKey={(d) => d.id} filaMarcada={(d) => !desmarcados.has(d.id)}
                seleccion={{
                  seleccionados: new Set(marcadosG.map((d) => d.id)),
                  onCambio: (sig) => {
                    const entran = g.docs.filter((d) => sig.has(d.id) && desmarcados.has(d.id)).map((d) => d.id);
                    const salen = g.docs.filter((d) => !sig.has(d.id) && !desmarcados.has(d.id)).map((d) => d.id);
                    if (entran.length) marcar(entran, true);
                    if (salen.length) marcar(salen, false);
                  },
                  etiquetaFila: (k) => { const d = g.docs.find((x) => x.id === k); return d ? `Seleccionar ${objetoDoc(d)}` : 'Seleccionar fila'; },
                }} />
            </div>
          </section>
        );
      })}

      {/* Pie fijo (sticky) solo en este modal: el conteo del envío y el motivo del botón deshabilitado se ven siempre,
          también a 1366×768 con varios grupos en conflicto. Fondo y borde del propio modal; el contenido pasa por detrás. */}
      <div className="sticky bottom-0 z-[2] -mx-6 -mb-6 mt-4 border-t border-[color:var(--color-border)] bg-[color:var(--color-surface-elevated)] px-6 pb-4 pt-3 max-sm:-mx-4 max-sm:-mb-4 max-sm:px-4 max-sm:pb-3">
        <p id={`${id}-resumen`} className={`m-0 text-sm ${motivo ? `font-semibold ${TINTA_1}` : TINTA_2}`} aria-live="polite">
          {motivo || salida}
        </p>
        <div className="mt-3 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" className={`${flitBtnSecondary} w-full sm:w-auto`} disabled={ocupado} onClick={onCerrar}>Cancelar</button>
          <button type="button" className={`${flitBtnPrimary} w-full sm:w-auto`} disabled={ocupado || !listo}
            aria-busy={ocupado || undefined} aria-describedby={`${id}-resumen`}
            onClick={() => onConfirmar({
              principal,
              asignacion: Object.fromEntries(marcados.map((d) => [d.id, elegido(d)])),
              desmarcados: [...desmarcados],
            })}>
            {ocupado ? (enviar ? 'Mandando…' : 'Guardando…') : enviar ? `Mandar a recoger (${marcados.length})` : 'Guardar cambios'}
          </button>
        </div>
      </div>
    </FlitModal>
  );
}
