// Servicios de la compañía en Clientes (HU #14105 sobre #13935/#13968/#14104).
//
// SOAT, Impuestos y Logística son los tres SERVICIOS y se leen igual: el interruptor dice «FLITO
// gestiona» (marcado = FLITO lo gestiona; el dato sigue siendo `*Autogestionable`, así que
// `gestiona = !dato`). En la lista van como un chip por servicio en una sola columna; en el modal de
// edición, como tres filas homogéneas.
//
// Logística encendida EXIGE proveedor (RN-PLOGC-1, lo valida también el servidor con 422). Apagada, el
// selector sigue ahí y es OPCIONAL (David, 2026-12-15, ADR-0064): ese proveedor atiende los trámites que se
// agreguen a la cuenta desde Logística. Al apagarla no se borra, se puede cambiar por otro pero no quitar, y
// mientras esté asignado no se puede inactivar.
//
// «SOAT sin trámite» (#13968): solo el selector de proveedor, y solo con la función
// `parametrizacion.companias.soat_sin_tramite`; sin ella no aparece nada de eso (ni en el chip).
// «Parcial» ya no se muestra ni se envía (`logisticaPermiteParcial` no se toca).
//
// Épica #15021 (bloque 2, G7, spec UX §5.4): con Logística encendida, «Destino al cerrar la OT» (FLIT o directo a la
// compañía), justo después del proveedor. Al apagarla el valor se conserva. Aplica a las OT que se cierren desde ahora.

import { useId, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import type { DestinoLogistica } from '@operaciones/shared-types';
import { Link } from 'react-router-dom';
import { toastOk } from '../flit/ToastFlito';
import { api, ApiError } from '../../lib/api';
import FlitModal from '../flit/FlitModal';
import FlitSelect from '../flit/FlitSelect';
import FlitSwitch from '../flit/FlitSwitch';
import StatusChip from '../flit/StatusChip';
import GradientButton, { claseBoton } from '../flit/GradientButton';
import { opcionesConEstado } from '../flit/opcionesConEstado';
import {
  FlitPillGroup, FlitPillButton,
} from '../flit/flitPageKit';
import type { ResultadoReconciliacion } from '@operaciones/shared-types';
import { AvisoReconciliacion } from '../flito/autogestionPanels';
import { resumenReconciliacion } from '../flito/resumenReconciliacion';
import { useArranquesReconciliacion } from '../flito/useArranquesReconciliacion';
import BloqueConcesion from './BloqueConcesion';
import FichaFiscal from './FichaFiscal';
import TorreClienteEnlace from './TorreClienteEnlace';
import CorreosEnvioSoportes from './CorreosEnvioSoportes';
import { useAuth } from '../../lib/auth';
import { FN_ENVIOS } from '../flito/envios/enviosUi';
import LibretaDirecciones from '../flito/logistica/direcciones/LibretaDirecciones';
import { FN_DIRECCIONES } from '../flito/logistica/direcciones/direccionesUi';
import { useProveedoresSelector, type CatalogoSelector } from './proveedoresDatos';

export interface Client {
  id: number; name: string; document: string | null; documentType: string | null;
  phone: string | null; email: string | null; address: string | null;
  city: string | null;
  /** HU #13948: el listado ya no trae eliminados; `false` = inactivo. */
  active: boolean;
  soatAutogestionable: boolean; impuestosAutogestionable: boolean; logisticaAutogestionable: boolean;
  /**
   * A qué gestor salen las solicitudes de «SOAT sin trámite», ya RESUELTO por `GET /clients`
   * (HU #12079). `null` = ninguno. `activo: false` = las solicitudes nuevas caen en la contingencia.
   */
  gestorSoatSinTramite: { id: string; nombre: string; activo: boolean } | null;
  /** HU #13967/#13968: la compañía no tiene proveedor y algún usuario ya tiene el permiso: sin efecto. */
  permisoSinTramiteSinEfecto?: boolean;
  /** HU #14162: proveedor de logística que entrega `GET /clients` (también con la logística apagada). `null` = sin proveedor. */
  proveedorLogisticaId?: string | null;
  proveedorLogisticaNombre?: string | null;
  /** Épica #15021 (bloque 2, G7): a dónde va por defecto lo recogido al cerrar la OT. Sin el campo, `flit` (Q2). */
  logisticaDestino?: DestinoLogistica;
}

/** Logística encendida (FLITO gestiona) y con proveedor CONOCIDAMENTE vacío. */
export const sinProveedorLogistica = (c: Client): boolean =>
  !c.logisticaAutogestionable && c.proveedorLogisticaId === null;

// ─────────── «SOAT sin trámite»: copy y lógica ya existentes (HU #12079 → #13968) ───────────
const PROVEEDOR_LABEL = 'Proveedor de SOAT sin trámite';
const PROVEEDOR_NINGUNO = 'Sin proveedor';
const PROVEEDOR_AYUDA = 'A este proveedor salen las solicitudes nuevas. Con «Sin proveedor», los usuarios de la compañía no pueden solicitar SOAT sin trámite. Las ya radicadas conservan su proveedor.';
const PROVEEDOR_CARGANDO = 'Cargando proveedores…';
const PROVEEDOR_ERROR = 'No se pudieron cargar los proveedores.';
const PROVEEDOR_VACIO = 'No hay proveedores de SOAT activos. Cree uno en la pestaña Proveedores.';
const PROVEEDOR_REINTENTO = 'Volver a cargar';
const AVISO_PERMISO_SIN_EFECTO = 'Tiene usuarios con permiso de SOAT sin trámite, pero no tiene proveedor elegido: el permiso no toma efecto hasta elegirlo.';
const ERROR_PROVEEDOR_NO_ACTIVO = 'Ese proveedor ya no está activo. Elija otro o «Sin proveedor».';
const ERROR_SIN_PERMISO = 'No tiene permiso para elegir el proveedor de esta compañía.';
const ERROR_GENERICO = 'No se pudo guardar el proveedor. Intente de nuevo en un momento.';
const ERROR_SIN_PERMISO_SERVICIOS = 'No tiene permiso para guardar estos cambios en esta compañía.';
const ERROR_GENERICO_SERVICIOS = 'No se pudieron guardar los cambios. Intente de nuevo en un momento.';
const TOAST_CON_PROVEEDOR = 'Proveedor de SOAT sin trámite actualizado. Las solicitudes ya radicadas conservan el suyo.';
const toastSinProveedor = (compania: string) =>
  `${compania} queda sin proveedor: sus usuarios no pueden solicitar SOAT sin trámite.`;

// ─────────── Logística ───────────
const LOG_LABEL = 'Proveedor de logística';
const LOG_REQUERIDO = 'Elija el proveedor que atenderá los viajes de esta compañía.';
const LOG_APAGADA = 'La compañía se encarga de sus viajes. FLITO solo lleva los trámites que se agreguen a la cuenta desde Logística.';
const LOG_AYUDA_OPCIONAL = 'Opcional. Recoge los documentos de los trámites agregados a la cuenta; sin proveedor, nadie puede recogerlos.';
const LOG_AYUDA_ASIGNADO = 'Recoge los documentos de los trámites agregados a la cuenta. Mientras esté asignado, no se puede inactivar.';
// Al elegir otro proveedor (David, 2026-12-15; Épica #15055): qué pasa con lo que ya está en curso. Con la logística apagada
// solo hay documentos de los trámites agregados a la cuenta, así que la frase los nombra.
const LOG_CAMBIO_RESTO = 'Los que ya van en una recogida o en un acta los termina el anterior.';
const LOG_AYUDA_CAMBIO = `Los documentos pendientes pasan al proveedor nuevo. ${LOG_CAMBIO_RESTO}`;
const LOG_AYUDA_CAMBIO_APAGADA = `Los documentos pendientes de los trámites agregados a la cuenta pasan al proveedor nuevo. ${LOG_CAMBIO_RESTO}`;
const DESTINO_LABEL = 'Destino al cerrar la OT';
const DESTINO_OPCIONES: { valor: DestinoLogistica; etiqueta: string }[] = [
  { valor: 'flit', etiqueta: 'FLIT' }, { valor: 'cliente', etiqueta: 'Directo a la compañía' },
];
const DESTINO_AYUDA: Record<DestinoLogistica, string> = {
  flit: 'Al cerrar la OT en el organismo, el mensajero lleva a FLIT lo que recogió de esta compañía. Aplica a las OT que se cierren desde ahora.',
  cliente: 'Al cerrar la OT en el organismo, el mensajero lleva lo que recogió directo a la compañía. Si hace falta, puede pasarlo por FLIT diciendo por qué. Aplica a las OT que se cierren desde ahora.',
};
const esDestino = (v: string): v is DestinoLogistica => v === 'flit' || v === 'cliente';
const LOG_VACIO_PUEDE = 'No hay proveedores de logística activos. Cree uno en la pestaña Proveedores.';
const LOG_VACIO_NO_PUEDE = 'No hay proveedores de logística activos. Pida a un administrador que cree uno.';
const LOG_ERROR = 'No pudimos cargar los proveedores de logística.';
const ERROR_LOG_NO_ACTIVO = 'Ese proveedor de logística ya no está activo. Elija otro.';

function mensajeErrorGuardado(err: unknown, enviaSoatSinTramite: boolean): string {
  const status = err instanceof ApiError ? err.status : 0;
  if (status === 403) return enviaSoatSinTramite ? ERROR_SIN_PERMISO : ERROR_SIN_PERMISO_SERVICIOS;
  if (status === 422) return ERROR_LOG_NO_ACTIVO;
  if ((status === 400 || status === 409) && enviaSoatSinTramite) return ERROR_PROVEEDOR_NO_ACTIVO;
  return enviaSoatSinTramite ? ERROR_GENERICO : ERROR_GENERICO_SERVICIOS;
}

/** Lo que la parte «SOAT sin trámite» del chip dice, en tono neutro: nombre, «(inactivo)» o «Sin proveedor». */
function textoCanal(c: Client): string {
  const g = c.gestorSoatSinTramite;
  if (!g) return PROVEEDOR_NINGUNO;
  return g.activo ? g.nombre : `${g.nombre} (inactivo)`;
}

// ───────────────────────────── Lista: un chip por servicio ─────────────────────────────

export function ChipsServicios({ c, nombreProveedorLogistica, editaSinTramite, puedeAbrir, onAbrir }: {
  c: Client; nombreProveedorLogistica: string | null; editaSinTramite: boolean; puedeAbrir: boolean; onAbrir: () => void;
}) {
  const gestiona = (autogestionable: boolean) => (autogestionable ? 'Autogestiona' : 'FLITO gestiona');
  const soat = `SOAT · ${gestiona(c.soatAutogestionable)}${editaSinTramite ? ` · Proveedor SOAT sin trámite: ${textoCanal(c)}` : ''}`;
  const sin = sinProveedorLogistica(c);
  const logistica = c.logisticaAutogestionable ? 'Logística · Autogestiona'
    : sin ? 'Logística · Sin proveedor'
      : `Logística · Proveedor: ${nombreProveedorLogistica ?? 'asignado'}`;
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label={`Servicios de ${c.name}`}>
      <li><StatusChip tone="neutral">{soat}</StatusChip></li>
      <li><StatusChip tone="neutral">{`Impuestos · ${gestiona(c.impuestosAutogestionable)}`}</StatusChip></li>
      <li>
        {sin && puedeAbrir ? (
          <button type="button" onClick={onAbrir} aria-label={`Logística de ${c.name}: sin proveedor. Elegir proveedor`}
            className="flit-focus rounded-full transition-colors hover:bg-[var(--kit-hover)]">
            <StatusChip tone="warning">{logistica}</StatusChip>
          </button>
        ) : <StatusChip tone={sin ? 'warning' : 'neutral'}>{logistica}</StatusChip>}
      </li>
    </ul>
  );
}

// ───────────────────────────── Modal de edición ─────────────────────────────

type Pestana = 'servicios' | 'fiscales' | 'tarifas' | 'torre' | 'envios' | 'direcciones';

function FilaServicio({ titulo, etiqueta, checked, onToggle, disabled, children }: {
  titulo: string; etiqueta: string; checked: boolean; onToggle: (v: boolean) => void; disabled: boolean; children?: ReactNode;
}) {
  const id = useId();
  return (
    <div className="border-b py-3 last:border-b-0" style={{ borderColor: 'var(--color-border)' }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-semibold" style={{ color: 'var(--color-text-primary)' }}>{titulo}</span>
        <span className="flex items-center gap-2">
          <span id={id} className="text-sm" style={{ color: 'var(--color-text-secondary)' }}>FLITO gestiona</span>
          {disabled
            ? <span className="px-2 text-sm font-medium" style={{ color: 'var(--color-text-primary)' }}>{checked ? 'Sí' : 'No'}</span>
            : <FlitSwitch checked={checked} onToggle={onToggle} etiqueta={etiqueta} />}
        </span>
      </div>
      {children && <div className="mt-2 space-y-3">{children}</div>}
    </div>
  );
}

export function ModalCliente({ cliente, editaAutogestion, editaSinTramite, puedeCrearProveedor, veTarifas, gestionaTorre = false, editable, proveedoresSoat, onClose, onGuardado, onFiscalGuardado }: {
  cliente: Client; editaAutogestion: boolean; editaSinTramite: boolean; puedeCrearProveedor: boolean; veTarifas: boolean;
  /** Épica #14682: función `clients.torre_cliente.gestionar`. Sin ella la pestaña «Torre de control» no se pinta. */
  gestionaTorre?: boolean;
  editable: boolean; proveedoresSoat: CatalogoSelector; onClose: () => void; onGuardado: () => void; onFiscalGuardado: () => void;
}) {
  const idAviso = useId();
  const [pestana, setPestana] = useState<Pestana>('servicios');
  // Épica #14712: correos de la compañía para el envío de soportes (ver con `config.ver`, editar con `editar_correos`).
  const { hasFuncion } = useAuth();
  const veCorreosEnvio = hasFuncion(FN_ENVIOS.configVer);
  // Épica #15021 (B4): libreta de direcciones de entrega; se pinta con `.ver` y sin `.gestionar` es de solo lectura.
  const veDirecciones = hasFuncion(FN_DIRECCIONES.ver);
  const [soat, setSoat] = useState(!cliente.soatAutogestionable);
  const [impuestos, setImpuestos] = useState(!cliente.impuestosAutogestionable);
  const [logistica, setLogistica] = useState(!cliente.logisticaAutogestionable);
  const actualLog = cliente.proveedorLogisticaId ?? '';
  const [provLog, setProvLog] = useState(actualLog);
  const actualDestino: DestinoLogistica = cliente.logisticaDestino ?? 'flit';
  const [destino, setDestino] = useState<DestinoLogistica>(actualDestino);
  const actualSin = cliente.gestorSoatSinTramite?.id ?? '';
  const [provSin, setProvSin] = useState(actualSin);
  const [errorServidor, setErrorServidor] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  // Épica #14713: al abrir, el arranque por lotes en curso (o el último) de la compañía.
  const arranques = useArranquesReconciliacion({ compania: cliente.id });

  const log = useProveedoresSelector('logistica');
  const logCargando = log.data === null && !log.error;
  // HU #14342: el selector solo trae activos con el servicio. El asignado que ya no viene se conserva como inactivo.
  // Sin catálogo (cargando o con error) no se sabe si sigue activo: se muestra su nombre, sin nota.
  const ofrecidosLog = useMemo(() => {
    const catalogo = log.data ?? [];
    return actualLog && !catalogo.some((p) => p.id === actualLog)
      ? [...catalogo, { id: actualLog, nombre: cliente.proveedorLogisticaNombre ?? 'Proveedor asignado', activo: log.data === null }]
      : catalogo;
  }, [log.data, actualLog, cliente.proveedorLogisticaNombre]);
  const logVacio = log.data !== null && ofrecidosLog.length === 0;
  const logInutil = logCargando || log.error || logVacio;
  // Apagada, la opción vacía solo existe si no había proveedor: quitarlo desde aquí no guardaría nada.
  const vacioLog = logistica ? 'Elija un proveedor' : actualLog ? undefined : PROVEEDOR_NINGUNO;
  const cambiaProveedorLog = !!actualLog && !!provLog && provLog !== actualLog;
  const ayudaLog = cambiaProveedorLog
    ? (logistica ? LOG_AYUDA_CAMBIO : LOG_AYUDA_CAMBIO_APAGADA)
    : logistica ? undefined : provLog ? LOG_AYUDA_ASIGNADO : LOG_AYUDA_OPCIONAL;
  const cambiarLogistica = (encendida: boolean) => {
    setLogistica(encendida);
    if (!encendida && !provLog) setProvLog(actualLog);
  };
  const mensajeLog = log.error ? LOG_ERROR : logCargando ? PROVEEDOR_CARGANDO : logVacio ? (puedeCrearProveedor ? LOG_VACIO_PUEDE : LOG_VACIO_NO_PUEDE) : null;

  const { data, error: errorCarga, recargar } = proveedoresSoat;
  const cargando = data === null && !errorCarga;
  const sinEfecto = cliente.permisoSinTramiteSinEfecto === true;
  const ofrecidos = useMemo(() => {
    const catalogo = data ?? [];
    const asignado = cliente.gestorSoatSinTramite;
    return asignado && !catalogo.some((p) => p.id === asignado.id)
      ? [...catalogo, { id: asignado.id, nombre: asignado.nombre, activo: asignado.activo }]
      : catalogo;
  }, [data, cliente.gestorSoatSinTramite]);
  const vacio = data !== null && !ofrecidos.some((p) => p.activo || p.id === actualSin);
  const mensaje = errorCarga ? PROVEEDOR_ERROR : cargando ? PROVEEDOR_CARGANDO : vacio ? PROVEEDOR_VACIO : null;
  const selectorInutil = cargando || vacio || !!errorCarga;

  // Si la asignación es desconocida (no se pudo leer) y la logística no se tocó, no se exige aquí:
  // el servidor valida el estado final (RN-PLOGC-1) y no se bloquea otro cambio por un dato ausente.
  const logisticaTocada = logistica !== !cliente.logisticaAutogestionable;
  const faltaProveedor = logistica && !provLog && (logisticaTocada || cliente.proveedorLogisticaId === null);
  const cambios = useMemo(() => {
    const b: Record<string, unknown> = {};
    if (soat !== !cliente.soatAutogestionable) b.soatAutogestionable = !soat;
    if (impuestos !== !cliente.impuestosAutogestionable) b.impuestosAutogestionable = !impuestos;
    if (logistica !== !cliente.logisticaAutogestionable) b.logisticaAutogestionable = !logistica;
    if (provLog !== actualLog && provLog) b.proveedorLogisticaId = provLog;
    if (destino !== actualDestino) b.logisticaDestino = destino;
    if (editaSinTramite && provSin !== actualSin) b.proveedorSoatSinTramiteId = provSin || null;
    return b;
  }, [soat, impuestos, logistica, provLog, destino, provSin, cliente, actualLog, actualDestino, actualSin, editaSinTramite]);

  const guardar = async (e: FormEvent) => {
    e.preventDefault();
    if (faltaProveedor) return;
    if (Object.keys(cambios).length === 0) { onClose(); return; }
    setErrorServidor(null); setGuardando(true);
    try {
      const r = await api.patch<Partial<Client> & { reconciliacion: ResultadoReconciliacion | null }>(
        `/flito/parametrizacion/companias/${cliente.id}`, cambios);
      // Un toast por acción, el más específico.
      if ('proveedorSoatSinTramiteId' in cambios) {
        toastOk(provSin ? TOAST_CON_PROVEEDOR : toastSinProveedor(cliente.name), { id: `compania-${cliente.id}` });
      } else if ('proveedorLogisticaId' in cambios) {
        toastOk(`Proveedor asignado a ${cliente.name}.`, { id: `compania-${cliente.id}` });
      } else if (r?.reconciliacion) {
        // Épica #14713: el modal se cierra, así que el resultado del retiro / arranque va en el toast (12 s).
        toastOk(resumenReconciliacion(r.reconciliacion), { id: `compania-${cliente.id}`, duracionMs: 12_000 });
      } else toastOk('Cambios guardados.', { id: `compania-${cliente.id}` });
      onGuardado();
    } catch (err) {
      setErrorServidor(mensajeErrorGuardado(err, 'proveedorSoatSinTramiteId' in cambios));
      // AC5: el proveedor ya no se puede asignar. Vuelve el asignado y se pide la lista de nuevo: ofrecerlo otra vez sería un callejón.
      const status = err instanceof ApiError ? err.status : 0;
      if (status === 422 && 'proveedorLogisticaId' in cambios) { setProvLog(actualLog); log.recargar(); }
      if ((status === 400 || status === 409) && 'proveedorSoatSinTramiteId' in cambios) { setProvSin(actualSin); recargar(); }
    } finally { setGuardando(false); }
  };

  const datos: [string, string][] = [
    ['Documento', `${cliente.documentType ?? 'NIT'} ${cliente.document || '—'}`],
    ['Ciudad', cliente.city || '—'], ['Teléfono', cliente.phone || '—'], ['Email', cliente.email || '—'],
  ];
  const sololectura = !editaAutogestion;

  return (
    <FlitModal title={`Editar · ${cliente.name}`} icono="empresas" onClose={onClose} wide>
      <div className="min-w-0 space-y-4">
        {/* Bug #15151: 6 pills largas en modal wide no caben en una fila; envolver evita el recorte del scroll+fade. */}
        <FlitPillGroup role="tablist" label="Sección de la ficha del cliente" envolver>
          <FlitPillButton active={pestana === 'servicios'} pressed={pestana === 'servicios'} onClick={() => setPestana('servicios')}><span style={{ textTransform: 'none' }}>Datos y servicios</span></FlitPillButton>
          <FlitPillButton active={pestana === 'fiscales'} pressed={pestana === 'fiscales'} onClick={() => setPestana('fiscales')}><span style={{ textTransform: 'none' }}>Datos fiscales</span></FlitPillButton>
          {veTarifas && <FlitPillButton active={pestana === 'tarifas'} pressed={pestana === 'tarifas'} onClick={() => setPestana('tarifas')}><span style={{ textTransform: 'none' }}>Tarifas</span></FlitPillButton>}
          {gestionaTorre && <FlitPillButton active={pestana === 'torre'} pressed={pestana === 'torre'} onClick={() => setPestana('torre')}><span style={{ textTransform: 'none' }}>Torre de control</span></FlitPillButton>}
          {veCorreosEnvio && <FlitPillButton active={pestana === 'envios'} pressed={pestana === 'envios'} onClick={() => setPestana('envios')}><span style={{ textTransform: 'none' }}>Envío de soportes</span></FlitPillButton>}
          {veDirecciones && <FlitPillButton active={pestana === 'direcciones'} pressed={pestana === 'direcciones'} onClick={() => setPestana('direcciones')}><span style={{ textTransform: 'none' }}>Direcciones de entrega</span></FlitPillButton>}
        </FlitPillGroup>

        {pestana === 'fiscales' && (
          <FichaFiscal embebido clienteId={cliente.id} clienteNombre={cliente.name} editable={editable}
            onClose={onClose} onGuardado={onFiscalGuardado} />
        )}

        {pestana === 'tarifas' && (
          <div className="space-y-3">
            <p className="text-sm" style={{ color: 'var(--color-text-secondary)' }}>Los valores negociados de {cliente.name} se administran en el configurador de tarifas.</p>
            <Link to={`/flito/tarifas/${cliente.id}`} className={claseBoton('secondary')} data-variante="secundario">Abrir tarifas</Link>
          </div>
        )}

        {pestana === 'torre' && gestionaTorre && (
          <TorreClienteEnlace clienteId={cliente.id} clienteNombre={cliente.name} clienteActivo={cliente.active} />
        )}

        {pestana === 'envios' && veCorreosEnvio && (
          <CorreosEnvioSoportes clienteId={cliente.id} clienteNombre={cliente.name} editable={hasFuncion(FN_ENVIOS.correosEditar)} />
        )}

        {/* Guarda sola, dirección por dirección (como «Envío de soportes»): no pasa por el «Guardar» de «Datos y servicios». */}
        {pestana === 'direcciones' && veDirecciones && (
          <section aria-labelledby={`${idAviso}-dir`} className="space-y-3">
            <h3 id={`${idAviso}-dir`} className="m-0 text-sm font-semibold text-[color:var(--color-text-primary)]">Direcciones de entrega</h3>
            <LibretaDirecciones companiaId={cliente.id} companiaNombre={cliente.name} variante="lista"
              puedeGestionar={hasFuncion(FN_DIRECCIONES.gestionar)} />
          </section>
        )}

        {pestana === 'servicios' && (
          <form onSubmit={guardar} className="space-y-4" noValidate>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
              {datos.map(([k, v]) => (
                <div key={k}>
                  <dt className="text-[11px] font-semibold" style={{ color: 'var(--color-text-secondary)' }}>{k}</dt>
                  <dd className="break-words text-sm" style={{ color: 'var(--color-text-primary)' }}>{v}</dd>
                </div>
              ))}
            </dl>

            <BloqueConcesion clienteId={cliente.id} />

            <section aria-labelledby={`${idAviso}-t`}>
              <h3 id={`${idAviso}-t`} className="text-sm font-semibold" style={{ color: 'var(--color-text-primary)' }}>Servicios</h3>
              <FilaServicio titulo="SOAT" etiqueta={`FLITO gestiona SOAT de ${cliente.name}`} checked={soat} onToggle={setSoat} disabled={sololectura}>
                {editaSinTramite && (<>
                  {sinEfecto && (
                    <p id={idAviso} className="kit-alerta text-sm font-semibold" data-tono="warn">
                      {AVISO_PERMISO_SIN_EFECTO}
                    </p>
                  )}
                  <FlitSelect
                    label={PROVEEDOR_LABEL} value={provSin}
                    onChange={(v) => { setProvSin(v); setErrorServidor(null); }}
                    opciones={opcionesConEstado(ofrecidos, data ? provSin : '', { placeholder: PROVEEDOR_NINGUNO })}
                    ayuda={PROVEEDOR_AYUDA} mensaje={mensaje} fallo={!!errorCarga} disabled={selectorInutil}
                    onReintentar={errorCarga ? recargar : undefined} textoReintento={PROVEEDOR_REINTENTO}
                    describedBy={sinEfecto ? idAviso : undefined}
                  />
                </>)}
              </FilaServicio>
              <FilaServicio titulo="Impuestos" etiqueta={`FLITO gestiona Impuestos de ${cliente.name}`} checked={impuestos} onToggle={setImpuestos} disabled={sololectura} />
              <FilaServicio titulo="Logística" etiqueta={`FLITO gestiona Logística de ${cliente.name}`} checked={logistica} onToggle={cambiarLogistica} disabled={sololectura}>
                {!logistica && <p className="text-sm" style={{ color: 'var(--color-text-secondary)' }}>{LOG_APAGADA}</p>}
                <FlitSelect
                  label={LOG_LABEL} required={logistica} value={provLog}
                  onChange={(v) => { setProvLog(v); setErrorServidor(null); }}
                  opciones={opcionesConEstado(ofrecidosLog, provLog, { placeholder: vacioLog })}
                  ayuda={ayudaLog}
                  mensaje={mensajeLog} fallo={log.error} disabled={sololectura || !!logInutil}
                  onReintentar={log.error ? log.recargar : undefined} textoReintento={PROVEEDOR_REINTENTO}
                  error={faltaProveedor && !logInutil ? LOG_REQUERIDO : null}
                />
                {logistica && (
                  <FlitSelect
                    label={DESTINO_LABEL} required value={destino} opciones={DESTINO_OPCIONES} disabled={sololectura}
                    onChange={(v) => { if (esDestino(v)) setDestino(v); setErrorServidor(null); }}
                    ayuda={DESTINO_AYUDA[destino]}
                  />
                )}
              </FilaServicio>
            </section>

            <AvisoReconciliacion arranques={arranques} />

            {errorServidor && (
              <p role="alert" className="text-sm font-semibold" style={{ color: 'var(--kit-rojo-texto)' }}>{errorServidor}</p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className={claseBoton('secondary')} data-variante="secundario" onClick={onClose}>
                {sololectura ? 'Cerrar' : 'Cancelar'}
              </button>
              {!sololectura && (
                <GradientButton type="submit" disabled={guardando || faltaProveedor}>
                  {guardando ? 'Guardando…' : 'Guardar cambios'}
                </GradientButton>
              )}
            </div>
          </form>
        )}
      </div>
    </FlitModal>
  );
}
