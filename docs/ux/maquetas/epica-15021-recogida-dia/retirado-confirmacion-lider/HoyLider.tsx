// RETIRADO el 2026-12-12 · NO SE USA NI SE COMPILA. Archivo de la confirmación del líder de logística, descartada.
// Decisión confirmada por David (2026-12-12): Operaciones elige el mensajero al mandar cada recogida y el líder no
// confirma nada. Spec v1 de esta vista: especificacion-v1-lider.md (en esta carpeta).
// Si vuelve: importaba de la versión anterior de ../mocks y ../piezas (ver
// piezas-lider.tsx en esta carpeta, que guarda las piezas y constantes que ya no existen allá) y se montaba en
// Consola.tsx con `rol=lider`.
// Pestaña «Hoy» del líder de logística (maqueta de la Épica #15021, bloque 1 · v2 del 2026-12-12). Descartable: no es producto.
// La recogida llega con el último mensajero de cada OT (organismo × proveedor, dec. 23): el líder cambia lo que haga falta y confirma.
// Cada OT ofrece solo los mensajeros de su proveedor y el selector muestra nombre y proveedor (decisión 6 de David).
// `enlace=proveedor`: un usuario del proveedor ve solo las OT de su proveedor (frontera de ADR-0039, R14).
import { useEffect, useRef, useState } from 'react';
import DataTable from '@/components/flit/DataTable';
import Drawer from '@/components/flit/Drawer';
import InlineAlert from '@/components/flit/InlineAlert';
import StatusChip from '@/components/flit/StatusChip';
import { ErrorVista, Vacio } from '@/components/flit/Cargador';
import { FlitCard, flitBtnPrimary, flitBtnSecondary } from '@/components/flit/flitPageKit';
import { toastError, toastOk } from '@/components/flit/ToastFlito';
import {
  CabeceraRecogida, EsqueletoHoy, TablaAsignacion, columnasDocumentos, faltantes, textoCarga, type FilaAsignacion, type Mapa,
} from './piezas';
import {
  ENLACE_PROVEEDOR, HORA_ENVIO, LIDER, MENSAJEROS, OTS, PROVEEDOR_DEL_LIDER, SUGERIDOS, VISTA, docsIniciales, lista,
  nombreOt, nombreProveedor, ordenDocs, otDe, otPartes, plural,
} from './mocks';

type Fase = 'cargando' | 'error' | 'no-enviada' | 'lista';

const ESPERA = 700;
const HORA_CONFIRMACION = '7:31 a. m.';
/** OT que en `sin-mensajero` no tiene a quién recordar (nadie fue la última vez). */
const OT_SIN_MENSAJERO = 'santa-brisa~valle';

/** Lo que llegó preasignado: el último mensajero de cada OT. */
function referenciaInicial(): Mapa {
  if (VISTA === 'sin-mensajeros') return {};
  const ref = { ...SUGERIDOS };
  if (VISTA === 'sin-mensajero') delete ref[OT_SIN_MENSAJERO];
  return ref;
}
function asignacionInicial(ref: Mapa): Mapa {
  if (VISTA === 'cambio') return { ...ref, 'valle-claro~andina': 'bruno' };
  if (VISTA === 'asignada-cambio') return { ...ref, 'puerto-arena~andina': 'bruno' };
  return { ...ref };
}

export default function HoyLider() {
  const [fase, setFase] = useState<Fase>(() => (['cargando', 'error', 'no-enviada'].includes(VISTA) ? VISTA as Fase : 'lista'));
  const [estado, setEstado] = useState<'por-asignar' | 'asignada'>(VISTA.startsWith('asignada') ? 'asignada' : 'por-asignar');
  const [referencia, setReferencia] = useState<Mapa>(referenciaInicial);
  const [asignacion, setAsignacion] = useState<Mapa>(() => asignacionInicial(referenciaInicial()));
  const [faltan, setFaltan] = useState<string[]>(VISTA === 'sin-mensajero' ? [OT_SIN_MENSAJERO] : []);
  const [ocupado, setOcupado] = useState(VISTA === 'confirmando');
  const [cajon, setCajon] = useState<string | null>(VISTA === 'documentos' ? 'puerto-arena~andina' : null);
  const [enfocar, setEnfocar] = useState<string | null>(null);
  const confirmarRef = useRef<() => void>(() => undefined);
  const sinMensajeros = VISTA === 'sin-mensajeros';
  const mensajeros = sinMensajeros ? [] : MENSAJEROS;

  // `?vista=error-confirmacion`: como si se hubiera pulsado «Confirmar asignación» y el API hubiera fallado.
  useEffect(() => {
    if (VISTA !== 'error-confirmacion') return;
    toastError('No pudimos confirmar la asignación. Inténtelo de nuevo: lo que eligió sigue aquí.', () => confirmarRef.current(), { id: 'recogida-asignacion' });
  }, []);

  useEffect(() => {
    if (!enfocar) return;
    document.querySelector<HTMLElement>(enfocar)?.focus();
    setEnfocar(null);
  }, [enfocar]);

  const ruta = docsIniciales({ conNuevos: VISTA === 'nuevos' }).filter((d) => d.ubicacion === 'ruta');
  const filas: FilaAsignacion[] = OTS.filter((o) => !ENLACE_PROVEEDOR || o.proveedor === PROVEEDOR_DEL_LIDER)
    .map((o) => ({ ot: o.id, docs: ruta.filter((d) => otDe(d) === o.id).sort(ordenDocs) }))
    .filter((f) => f.docs.length > 0);
  const cambios = filas.filter((f) => (asignacion[f.ot] ?? '') !== (referencia[f.ot] ?? '')).length;
  const otsConNuevos = filas.filter((f) => f.docs.some((d) => d.nuevo));
  const nNuevos = otsConNuevos.reduce((n, f) => n + f.docs.filter((d) => d.nuevo).length, 0);
  const proveedores = [...new Set(filas.map((f) => otPartes(f.ot).proveedor))];

  const confirmar = () => {
    const { sin } = faltantes(filas, asignacion);
    setFaltan(sin);
    if (sin.length) {
      setEnfocar(`select[aria-label="Mensajero para ${nombreOt(sin[0])}"]`);
      return;
    }
    const primeraVez = estado === 'por-asignar';
    setOcupado(true);
    window.setTimeout(() => {
      setOcupado(false);
      setEstado('asignada');
      setReferencia({ ...asignacion });
      toastOk(primeraVez ? 'Asignación confirmada.' : 'Cambios guardados.', { id: 'recogida-asignacion' });
    }, ESPERA);
  };
  confirmarRef.current = confirmar;
  const descartar = () => { setAsignacion({ ...referencia }); setFaltan([]); };
  const reintentar = () => { setFase('cargando'); window.setTimeout(() => setFase('lista'), ESPERA); };

  if (fase === 'cargando') return <EsqueletoHoy lider />;
  if (fase === 'error') return <FlitCard><ErrorVista texto="No pudimos cargar la recogida de hoy." onReintentar={reintentar} /></FlitCard>;
  if (fase === 'no-enviada') {
    return (
      <FlitCard>
        <Vacio icono="espera" texto="Operaciones aún no ha enviado la recogida de hoy."
          detalle="Cuando la envíe, aparece aquí con los mensajeros de la última vez ya asignados." />
      </FlitCard>
    );
  }

  const chip = estado === 'por-asignar' ? <StatusChip tone="warning">Por asignar</StatusChip> : <StatusChip tone="success">Asignada</StatusChip>;
  const linea = estado === 'por-asignar'
    ? `Operaciones la envió a las ${HORA_ENVIO} Llegó con los mensajeros de la última vez: cambie solo lo que haga falta y confirme.`
    : `Confirmada a las ${HORA_CONFIRMACION} por ${LIDER}. Si cambia un mensajero, guarde el cambio.`;
  const acciones = estado === 'por-asignar' ? (
    <button type="button" className={`${flitBtnPrimary} w-full sm:w-auto`} disabled={ocupado || sinMensajeros}
      aria-busy={ocupado || undefined} onClick={confirmar}>
      {ocupado ? 'Confirmando…' : 'Confirmar asignación'}
    </button>
  ) : cambios > 0 ? (
    <>
      <button type="button" className={`${flitBtnSecondary} w-full sm:w-auto`} disabled={ocupado} onClick={descartar}>Descartar cambios</button>
      <button type="button" className={`${flitBtnPrimary} w-full sm:w-auto`} disabled={ocupado} aria-busy={ocupado || undefined} onClick={confirmar}>
        {ocupado ? 'Guardando…' : 'Guardar cambios'}
      </button>
    </>
  ) : undefined;

  const aviso = faltan.length ? faltantes(filas.filter((f) => faltan.includes(f.ot)), asignacion).texto : '';
  const filaCajon = filas.find((f) => f.ot === cajon);

  return (
    <div className="space-y-4">
      <CabeceraRecogida chip={chip} linea={linea} accion={acciones} />

      {sinMensajeros && (
        <InlineAlert tono="warn" titulo={ENLACE_PROVEEDOR ? 'No hay mensajeros activos en su equipo.'
          : `${lista(proveedores.map(nombreProveedor))} no ${proveedores.length === 1 ? 'tiene' : 'tienen'} mensajeros activos.`}>
          <p className="m-0">Pida a Operaciones que active a los mensajeros para poder asignar la recogida.</p>
        </InlineAlert>
      )}
      {aviso && <InlineAlert tono="warn"><p className="m-0">{aviso}</p></InlineAlert>}
      {nNuevos > 0 && (
        <InlineAlert tono="info" titulo={`Después del envío entraron ${plural(nNuevos, 'documento', 'documentos')}.`}>
          <p className="m-0">Se sumaron a {lista(otsConNuevos.map((f) => nombreOt(f.ot)))} y van con el mensajero de esa OT.</p>
        </InlineAlert>
      )}

      <TablaAsignacion ariaLabel="OT de la recogida de hoy" filas={filas} asignacion={asignacion} referencia={referencia}
        faltan={faltan} ocupado={ocupado} mensajeros={mensajeros} onVerDocumentos={setCajon}
        onCambiar={(ot, v) => { setAsignacion((p) => ({ ...p, [ot]: v })); if (v) setFaltan((p) => p.filter((x) => x !== ot)); }} />
      <p className="m-0 text-sm text-[color:var(--color-text-secondary)]">
        <span className="font-semibold text-[color:var(--color-text-primary)]">Carga de hoy:</span> {textoCarga(filas, asignacion)}
      </p>

      {filaCajon && (
        <Drawer title={`Documentos de ${nombreOt(filaCajon.ot)}`} antetitulo="Recogida de hoy" onClose={() => setCajon(null)}>
          <DataTable ariaLabel={`Documentos de ${nombreOt(filaCajon.ot)}`} columnas={columnasDocumentos({ con: ['compania'] })}
            filas={filaCajon.docs} getKey={(d) => d.id} />
        </Drawer>
      )}
    </div>
  );
}
