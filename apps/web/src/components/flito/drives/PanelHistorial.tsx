// Épica #15149 (UX §2.9) — Historial de lo procesado en la conexión (manual y automático). Una frase por fila: nunca el
// mensaje crudo del API ni la telemetría del OCR. La modal de detalle es la misma que la de Archivos.
import { useEffect, useRef, useState, type RefObject } from 'react';
import { DRIVE_HISTORIAL_LIMITE_DEFECTO, type DriveConexionDto, type DriveHistorialItemDto } from '@operaciones/shared-types';
import GradientButton from '../../flit/GradientButton';
import Paginacion from '../../flit/Paginacion';
import StatusChip from '../../flit/StatusChip';
import { FlitEmpty, FlitTable, FlitTh, FlitTr, flitBtnSecondarySm } from '../../flit/flitPageKit';
import { drivesSecretariasApi } from '../../../lib/drivesSecretariasApi';
import { ETIQUETA_RESULTADO, TONO_RESULTADO, fechaCorta, resumenHistorial, rutaCompletaCarpeta, rutaCortaCarpeta } from '../../../lib/drivesSecretarias';
import { PanelCargando, PanelError } from './PanelEstado';
import type { ArchivoParaDetalle } from './ModalDetalleArchivo';

type Carga = { fase: 'cargando' } | { fase: 'error' } | { fase: 'lista'; items: DriveHistorialItemDto[]; total: number };

const td = 'px-3 py-2 align-top text-sm';
const LIMITE = DRIVE_HISTORIAL_LIMITE_DEFECTO;

export default function PanelHistorial({ conexion, refresco, onVerDetalle, onIrAArchivos }: {
  conexion: DriveConexionDto; refresco: number;
  onVerDetalle: (a: ArchivoParaDetalle, boton: RefObject<HTMLElement | null>) => void; onIrAArchivos?: () => void;
}) {
  const [carga, setCarga] = useState<Carga>({ fase: 'cargando' });
  const [desde, setDesde] = useState(0);
  const [nonce, setNonce] = useState(0);

  useEffect(() => { setDesde(0); }, [conexion.id]);
  useEffect(() => {
    let vivo = true;
    setCarga({ fase: 'cargando' });
    drivesSecretariasApi.historial(conexion.id, LIMITE, desde)
      .then((r) => { if (vivo) setCarga({ fase: 'lista', items: r.items, total: r.total }); })
      .catch(() => { if (vivo) setCarga({ fase: 'error' }); });
    return () => { vivo = false; };
  }, [conexion.id, desde, nonce, refresco]);

  if (carga.fase === 'cargando') return <PanelCargando etiqueta="Cargando el historial" />;
  if (carga.fase === 'error') return <PanelError titulo="No se pudo cargar el historial." onReintentar={() => setNonce((n) => n + 1)} />;
  if (carga.items.length === 0) {
    return (
      <FlitEmpty>
        <p className="font-semibold" style={{ color: 'var(--color-text-primary)' }}>Todavía no hay procesamientos en esta conexión.</p>
        <p className="mt-1">Procesa un PDF o espera al automático.</p>
        {onIrAArchivos && <div className="mt-3 flex justify-center"><GradientButton variant="ghost" onClick={onIrAArchivos}>Ir a Archivos</GradientButton></div>}
      </FlitEmpty>
    );
  }
  const totalPaginas = Math.max(1, Math.ceil(carga.total / LIMITE));
  const page = Math.floor(desde / LIMITE) + 1;
  return (
    <div className="space-y-3" data-testid="panel-historial">
      <FlitTable label="Historial de la conexión">
        <thead><tr><FlitTh>Cuándo</FlitTh><FlitTh>Archivo</FlitTh><FlitTh>Resultado</FlitTh><FlitTh>Resumen</FlitTh><FlitTh><span className="sr-only">Detalle</span></FlitTh></tr></thead>
        <tbody>
          {carga.items.map((h) => (
            <FlitTr key={h.id}>
              <td className={td} style={{ color: 'var(--color-text-secondary)' }}>{fechaCorta(h.creadoEn)}</td>
              <td className={`${td} font-semibold`} style={{ color: 'var(--color-text-primary)' }}>
                <span className="break-all">{h.nombreArchivo ?? '—'}</span>
                {/* Épica #15149: la carpeta va como segunda línea (sin columna nueva). La corta se ve; el lector oye la completa. */}
                <span className="block text-xs font-normal" style={{ color: 'var(--color-text-secondary)' }} data-testid="historial-carpeta">
                  <span aria-hidden="true">{rutaCortaCarpeta(h.carpetaRuta)}</span>
                  <span className="sr-only">Carpeta: {rutaCompletaCarpeta(h.carpetaRuta)}</span>
                </span>
              </td>
              <td className={td}><StatusChip tone={TONO_RESULTADO[h.estado]}>{ETIQUETA_RESULTADO[h.estado]}</StatusChip></td>
              <td className={td} style={{ color: 'var(--color-text-secondary)' }}>{resumenHistorial(h)}</td>
              <td className={`${td} sm:text-right`}><BotonDetalle h={h} onVer={onVerDetalle} /></td>
            </FlitTr>
          ))}
        </tbody>
      </FlitTable>
      {carga.total > LIMITE && (
        <Paginacion total={carga.total} page={page} totalPaginas={totalPaginas} sustantivo="registros"
          onPrev={() => setDesde((d) => Math.max(0, d - LIMITE))} onNext={() => setDesde((d) => d + LIMITE)} />
      )}
    </div>
  );
}

function BotonDetalle({ h, onVer }: { h: DriveHistorialItemDto; onVer: (a: ArchivoParaDetalle, boton: RefObject<HTMLElement | null>) => void }) {
  const ref = useRef<HTMLElement | null>(null);
  const nombre = h.nombreArchivo ?? 'el archivo';
  const etiqueta = h.numTramites > 0 ? (h.numTramites === 1 ? 'Ver 1 trámite' : `Ver ${h.numTramites} trámites`) : 'Ver detalle';
  return (
    <button type="button" className={flitBtnSecondarySm} aria-label={`${etiqueta} de ${nombre}`}
      onClick={(e) => {
        ref.current = e.currentTarget;
        onVer({ archivoId: h.id, nombre: h.nombreArchivo ?? 'Archivo', tamanoBytes: h.tamanoBytes, modificadoEn: h.driveModificadoEn }, ref);
      }}>
      {etiqueta}
    </button>
  );
}
