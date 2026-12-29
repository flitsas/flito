// Épica #15149 (UX §2.7–2.10) — Detalle de la conexión elegida: estado, fichas, automático y las pestañas Archivos / Historial.
// La primaria del bloque es «Procesar» (vive en Archivos); aquí secundarias: Probar acceso, Editar, Desactivar / Reactivar.
import { forwardRef, useCallback, useState, type RefObject } from 'react';
import type { DriveConexionDto } from '@operaciones/shared-types';
import GradientButton from '../../flit/GradientButton';
import InlineAlert from '../../flit/InlineAlert';
import StatusChip from '../../flit/StatusChip';
import FlitModal from '../../flit/FlitModal';
import { Fichas } from '../../flit/Bloques';
import { FlitCard, FlitPillButton, FlitPillGroup, flitBtnSecondarySm } from '../../flit/flitPageKit';
import { toastError, toastOk } from '../../flit/ToastFlito';
import AvisoOutlook from '../outlook/AvisoOutlook';
import { hace } from '../../../lib/outlook';
import { drivesSecretariasApi } from '../../../lib/drivesSecretariasApi';
import {
  ETIQUETA_ESTADO, ETIQUETA_MODO_ACCESO, ETIQUETA_PROVEEDOR, TONO_ESTADO, ciudadOrganismo, descripcionAutomatico, nombreOrganismo,
} from '../../../lib/drivesSecretarias';
import AutomaticoConexion from './AutomaticoConexion';
import ModalDetalleArchivo, { type ArchivoParaDetalle } from './ModalDetalleArchivo';
import PanelArchivos from './PanelArchivos';
import PanelHistorial from './PanelHistorial';

export interface PermisosDrive { gestionar: boolean; listarArchivos: boolean; verHistorial: boolean; procesar: boolean }

type Pestana = 'archivos' | 'historial';

function textoCarpeta(c: DriveConexionDto): string {
  const id = c.proveedor === 'google' ? c.googleFolderId : c.onedriveItemId;
  return `${ETIQUETA_PROVEEDOR[c.proveedor]} · carpeta ${id ? `…${id.slice(-6)}` : 'sin indicar'}`;
}

function ultimoAcceso(c: DriveConexionDto): string {
  if (c.estado === 'error_acceso') return c.lastPollAt ? `Falló · último intento ${hace(c.lastPollAt) ?? ''}`.trim() : 'Falló';
  const t = hace(c.lastPollAt);
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : 'Nunca';
}

const BotonEditar = forwardRef<HTMLButtonElement, { onClick: () => void }>(function BotonEditar({ onClick }, ref) {
  return <button ref={ref} type="button" className={`${flitBtnSecondarySm} min-h-9`} onClick={onClick}>Editar</button>;
});

export default function DetalleConexion({
  conexion, permisos, sinAcceso, noDisponible, probando, refresco, onProbar, onEditar, botonEditar, onActualizada, onDesactivada, onAccesoFallido, onNoDisponible, onProcesado,
}: {
  conexion: DriveConexionDto; permisos: PermisosDrive; sinAcceso: boolean; noDisponible: boolean; probando: boolean; refresco: number;
  onProbar: () => void; onEditar: () => void; botonEditar: RefObject<HTMLButtonElement>;
  onActualizada: (c: DriveConexionDto) => void; onDesactivada: (c: DriveConexionDto) => void;
  onAccesoFallido: () => void; onNoDisponible: () => void; onProcesado: () => void;
}) {
  const inicial: Pestana = permisos.listarArchivos ? 'archivos' : 'historial';
  const [pestana, setPestana] = useState<Pestana>(inicial);
  const [detalle, setDetalle] = useState<{ archivo: ArchivoParaDetalle; boton: RefObject<HTMLElement | null> } | null>(null);
  const [refrescoHistorial, setRefrescoHistorial] = useState(0);
  /** Sube cuando una subcarpeta entra o sale del automático: el bloque Automático relee «No lee: …». */
  const [refrescoExcluidas, setRefrescoExcluidas] = useState(0);
  const [confirmDesactivar, setConfirmDesactivar] = useState(false);
  const [ocupadoEstado, setOcupadoEstado] = useState(false);
  const ciudad = ciudadOrganismo(conexion.organismoCodigo);
  const desactivada = conexion.estado === 'desactivada';
  const verDetalle = useCallback((archivo: ArchivoParaDetalle, boton: RefObject<HTMLElement | null>) => setDetalle({ archivo, boton }), []);
  const alProcesado = useCallback(() => { setRefrescoHistorial((n) => n + 1); onProcesado(); }, [onProcesado]);
  const alCambiarExclusion = useCallback(() => setRefrescoExcluidas((n) => n + 1), []);
  const verPestanas = permisos.listarArchivos && permisos.verHistorial;
  const activa: Pestana = pestana === 'archivos' && !permisos.listarArchivos ? 'historial' : pestana === 'historial' && !permisos.verHistorial ? 'archivos' : pestana;

  const desactivar = async () => {
    setOcupadoEstado(true);
    try {
      const nueva = await drivesSecretariasApi.desactivar(conexion.id);
      setConfirmDesactivar(false);
      toastOk('Conexión desactivada.');
      onDesactivada(nueva);
    } catch {
      toastError('No se pudo desactivar la conexión. Inténtalo de nuevo.', () => void desactivar());
    } finally { setOcupadoEstado(false); }
  };

  const reactivar = async () => {
    setOcupadoEstado(true);
    try {
      const nueva = await drivesSecretariasApi.reactivar(conexion.id);
      toastOk('Conexión reactivada.');
      onActualizada(nueva);
    } catch {
      toastError('No se pudo reactivar. Si la carpeta ya está activa en otra conexión, desactívala primero.', () => void reactivar());
    } finally { setOcupadoEstado(false); }
  };

  return (
    <FlitCard className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 id="titulo-detalle" tabIndex={-1} className="m-0 break-words text-base font-bold outline-none" style={{ color: 'var(--color-text-primary)' }}>
            {nombreOrganismo(conexion.organismoCodigo)}{ciudad && ` · ${ciudad}`} · {conexion.organismoCodigo}
          </h2>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" style={{ color: 'var(--color-text-secondary)' }}>
            <StatusChip tone={TONO_ESTADO[conexion.estado]}>{ETIQUETA_ESTADO[conexion.estado]}</StatusChip>
            <span>{ETIQUETA_PROVEEDOR[conexion.proveedor]}</span>
            <span className="break-words">{conexion.etiqueta}</span>
          </div>
        </div>
        {permisos.gestionar && (
          <div className="flex flex-wrap gap-2 max-sm:w-full">
            {!desactivada && (
              <>
                <GradientButton variant="secondary" size="sm" ocupado={probando} onClick={onProbar}>{probando ? 'Probando…' : 'Probar acceso'}</GradientButton>
                <BotonEditar ref={botonEditar} onClick={onEditar} />
                <button type="button" className={`${flitBtnSecondarySm} min-h-9`} disabled={ocupadoEstado} data-testid="btn-desactivar"
                  onClick={() => setConfirmDesactivar(true)}>Desactivar</button>
              </>
            )}
            {desactivada && (
              <GradientButton variant="secondary" size="sm" ocupado={ocupadoEstado} data-testid="btn-reactivar" onClick={() => void reactivar()}>
                {ocupadoEstado ? 'Reactivando…' : 'Reactivar'}
              </GradientButton>
            )}
          </div>
        )}
      </div>

      <div className="space-y-2 empty:hidden">
        {noDisponible && (
          <InlineAlert tono="warn" titulo={`${ETIQUETA_PROVEEDOR[conexion.proveedor]} no está disponible en este ambiente.`}>
            <p className="m-0">Avisa a quien administra FLITO.</p>
          </InlineAlert>
        )}
        {sinAcceso && !desactivada && (
          <AvisoOutlook tono="danger" titulo="FLITO no pudo leer esta carpeta."
            accion={permisos.gestionar ? <GradientButton variant="secondary" size="sm" ocupado={probando} onClick={onProbar}>Probar acceso</GradientButton> : undefined}>
            <p className="m-0">Revisa que esté compartida con la identidad de FLITO y que los IDs sean correctos.</p>
          </AvisoOutlook>
        )}
        {conexion.estado === 'pausada' && (
          <InlineAlert tono="info" titulo="Esta conexión está pausada.">
            <p className="m-0">No se procesa nada, ni a mano ni en automático, hasta que la reactives desde Editar.</p>
          </InlineAlert>
        )}
        {desactivada && (
          <InlineAlert tono="info" titulo="Esta conexión está desactivada.">
            <p className="m-0">No aparece en el catálogo habitual ni se procesa. El historial se conserva. Puedes reactivarla o dar de alta de nuevo la misma carpeta.</p>
          </InlineAlert>
        )}
      </div>

      <Fichas items={[
        { etiqueta: 'Carpeta', valor: textoCarpeta(conexion) },
        { etiqueta: 'Forma de acceso', valor: `${ETIQUETA_MODO_ACCESO[conexion.modoAcceso]}${conexion.tieneCredenciales ? ' · credencial configurada' : ''}` },
        { etiqueta: 'Último acceso', valor: ultimoAcceso(conexion) },
        { etiqueta: 'Automático', valor: descripcionAutomatico(conexion) },
      ]} />

      {!desactivada && (
        <AutomaticoConexion conexion={conexion} puedeGestionar={permisos.gestionar} puedeVerCarpetas={permisos.listarArchivos}
          refrescoExcluidas={refresco + refrescoExcluidas} onActualizada={onActualizada} onNoDisponible={onNoDisponible} />
      )}

      {!desactivada && (permisos.listarArchivos || permisos.verHistorial) && (
        <div className="space-y-3">
          {verPestanas && (
            <FlitPillGroup label="Contenido de la conexión">
              <FlitPillButton active={activa === 'archivos'} pressed={activa === 'archivos'} onClick={() => setPestana('archivos')}>Archivos</FlitPillButton>
              <FlitPillButton active={activa === 'historial'} pressed={activa === 'historial'} onClick={() => setPestana('historial')}>Historial</FlitPillButton>
            </FlitPillGroup>
          )}
          <h3 className={verPestanas ? 'sr-only' : 'm-0 text-sm font-bold'} style={{ color: 'var(--color-text-primary)' }}>
            {activa === 'archivos' ? 'Archivos' : 'Historial'}
          </h3>
          {activa === 'archivos' ? (
            // `key`: otra conexión empieza en su carpeta raíz, sin búsqueda, filtro ni selección de la anterior.
            <PanelArchivos key={conexion.id} conexion={conexion} puedeProcesar={permisos.procesar} puedeGestionar={permisos.gestionar}
              puedeVerDetalle={permisos.verHistorial} refresco={refresco} onVerDetalle={verDetalle} onAccesoFallido={onAccesoFallido}
              onNoDisponible={onNoDisponible} onProcesado={alProcesado} onExclusionCambiada={alCambiarExclusion} />
          ) : (
            <PanelHistorial conexion={conexion} refresco={refresco + refrescoHistorial} onVerDetalle={verDetalle}
              onIrAArchivos={permisos.listarArchivos ? () => setPestana('archivos') : undefined} />
          )}
        </div>
      )}

      {desactivada && permisos.verHistorial && (
        <div className="space-y-3">
          <h3 className="m-0 text-sm font-bold" style={{ color: 'var(--color-text-primary)' }}>Historial</h3>
          <PanelHistorial conexion={conexion} refresco={refresco + refrescoHistorial} onVerDetalle={verDetalle} />
        </div>
      )}

      {detalle && (
        <ModalDetalleArchivo conexionId={conexion.id} archivo={detalle.archivo} restoreFocusRef={detalle.boton} onClose={() => setDetalle(null)} />
      )}

      {confirmDesactivar && (
        <FlitModal title="Desactivar conexión" onClose={() => !ocupadoEstado && setConfirmDesactivar(false)} cierreBloqueado={ocupadoEstado}>
          <p className="m-0 text-sm" style={{ color: 'var(--color-text-secondary)' }}>
            Saldrá del catálogo habitual y no se procesará nada. El historial se conserva y podrás reactivarla o dar de alta de nuevo la misma carpeta.
          </p>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <button type="button" className={`${flitBtnSecondarySm} min-h-9`} disabled={ocupadoEstado} onClick={() => setConfirmDesactivar(false)}>Cancelar</button>
            <GradientButton size="sm" ocupado={ocupadoEstado} data-testid="btn-confirmar-desactivar" onClick={() => void desactivar()}>
              {ocupadoEstado ? 'Desactivando…' : 'Desactivar'}
            </GradientButton>
          </div>
        </FlitModal>
      )}
    </FlitCard>
  );
}
