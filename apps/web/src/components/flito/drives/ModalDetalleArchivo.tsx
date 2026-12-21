// Épica #15149 (UX §2.8, D11) — Detalle de un archivo y sus trámites asociados, en MODAL (no acordeón en la tabla).
// Un consolidado trae N filas. «Ver trámite» abre Gestión Trámites con la placa en otra pestaña solo si hay placa; la placa
// no se registra en consola ni en la URL de esta pantalla. Sin «Bolsa descontada» en el copy.
import { useEffect, useState, type RefObject } from 'react';
import type { DriveArchivoDetalleDto, DriveTramiteArchivoDto } from '@operaciones/shared-types';
import FlitModal from '../../flit/FlitModal';
import GradientButton from '../../flit/GradientButton';
import InlineAlert from '../../flit/InlineAlert';
import Placa from '../../flit/Placa';
import StatusChip from '../../flit/StatusChip';
import { Fichas } from '../../flit/Bloques';
import { FlitTable, FlitTh, FlitTr, flitBtnSecondarySm } from '../../flit/flitPageKit';
import { drivesSecretariasApi } from '../../../lib/drivesSecretariasApi';
import {
  ETIQUETA_CLASIFICACION, ETIQUETA_CONCEPTO, ETIQUETA_RESULTADO, ETIQUETA_TRAMITE_RESULTADO, TONO_RESULTADO, fechaCorta, formatoTamano,
  hrefVerTramite, rutaCompletaCarpeta,
} from '../../../lib/drivesSecretarias';

export interface ArchivoParaDetalle {
  /** Id del ledger (viene de la lista de archivos o del historial). */
  archivoId: string;
  nombre: string;
  tamanoBytes: number | null;
  modificadoEn: string | null;
}

type Carga = { fase: 'cargando' } | { fase: 'error' } | { fase: 'lista'; detalle: DriveArchivoDetalleDto };

const td = 'px-3 py-2 align-top text-sm';

/** «Parcial»: hubo trámites aplicados y otros que no se pudieron aplicar. */
function esParcial(d: DriveArchivoDetalleDto): boolean {
  if (d.estado !== 'completado') return false;
  const buenos = d.tramites.some((t) => t.resultado === 'aplicado' || t.resultado === 'duplicado');
  const malos = d.tramites.some((t) => t.resultado === 'error' || t.resultado === 'sin_coincidencia');
  return buenos && malos;
}

function FilaTramite({ t }: { t: DriveTramiteArchivoDto }) {
  return (
    <FlitTr>
      <td className={td}>{t.placa ? <Placa placa={t.placa} /> : <span style={{ color: 'var(--color-text-secondary)' }}>Sin placa</span>}</td>
      <td className={`${td} break-all`} style={{ color: 'var(--color-text-primary)' }}>{t.flitId ?? '—'}</td>
      <td className={td} style={{ color: 'var(--color-text-primary)' }}>{ETIQUETA_CONCEPTO[t.concepto]}</td>
      <td className={td} style={{ color: 'var(--color-text-primary)' }}>{ETIQUETA_TRAMITE_RESULTADO[t.resultado]}</td>
      <td className={`${td} sm:text-right`}>
        {t.placa ? (
          <a href={hrefVerTramite(t.placa)} target="_blank" rel="noopener noreferrer" className={flitBtnSecondarySm}
            aria-label={`Ver trámite de la placa ${t.placa} (se abre en otra pestaña)`}>Ver trámite</a>
        ) : <span className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>Sin enlace</span>}
      </td>
    </FlitTr>
  );
}

export default function ModalDetalleArchivo({ conexionId, archivo, onClose, restoreFocusRef }: {
  conexionId: string; archivo: ArchivoParaDetalle; onClose: () => void; restoreFocusRef: RefObject<HTMLElement | null>;
}) {
  const [carga, setCarga] = useState<Carga>({ fase: 'cargando' });
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let vivo = true;
    setCarga({ fase: 'cargando' });
    (async () => {
      const detalle = await drivesSecretariasApi.detalleArchivo(conexionId, archivo.archivoId);
      if (vivo) setCarga({ fase: 'lista', detalle });
    })().catch(() => { if (vivo) setCarga({ fase: 'error' }); });
    return () => { vivo = false; };
  }, [conexionId, archivo.archivoId, nonce]);

  const d = carga.fase === 'lista' ? carga.detalle : null;
  const parcial = d ? esParcial(d) : false;

  return (
    <FlitModal title={archivo.nombre} antetitulo="Detalle del archivo" onClose={onClose} wide restoreFocusRef={restoreFocusRef}>
      <div className="flex flex-col gap-4 text-sm" style={{ color: 'var(--color-text-secondary)' }} data-testid="detalle-archivo">
        {carga.fase === 'cargando' && (
          <div role="status" aria-busy="true" aria-label="Cargando el detalle" data-kit="esqueleto" className="space-y-3">
            {[0, 1, 2].map((i) => <div key={i} className="kit-esqueleto h-10 w-full" />)}
          </div>
        )}
        {carga.fase === 'error' && (
          <InlineAlert tono="danger" titulo="No se pudo cargar el detalle de este archivo."
            accion={<GradientButton variant="secondary" size="sm" onClick={() => setNonce((n) => n + 1)}>Reintentar</GradientButton>}>
            <p className="m-0">Comprueba la conexión e inténtalo de nuevo.</p>
          </InlineAlert>
        )}
        {d && (
          <>
            <Fichas items={[
              { etiqueta: 'Carpeta', valor: rutaCompletaCarpeta(d.carpetaRuta) },
              { etiqueta: 'Tamaño', valor: formatoTamano(d.tamanoBytes ?? archivo.tamanoBytes) },
              { etiqueta: 'Modificado', valor: fechaCorta(d.driveModificadoEn ?? archivo.modificadoEn) },
              { etiqueta: 'Clasificación', valor: d.clasificacion ? ETIQUETA_CLASIFICACION[d.clasificacion] : 'Sin clasificar' },
              { etiqueta: 'Resultado', valor: parcial
                ? <StatusChip tone="warning">Parcial</StatusChip>
                : <StatusChip tone={TONO_RESULTADO[d.estado]}>{ETIQUETA_RESULTADO[d.estado]}</StatusChip> },
              { etiqueta: 'Trámites asociados', valor: String(d.numTramites) },
              { etiqueta: 'Procesado', valor: fechaCorta(d.creadoEn) },
            ]} />
            {d.error && <InlineAlert tono="danger" titulo="No se pudo procesar este PDF."><p className="m-0">{d.error}</p></InlineAlert>}
            <section aria-labelledby="titulo-tramites" className="space-y-2">
              <h3 id="titulo-tramites" className="m-0 text-sm font-bold" style={{ color: 'var(--color-text-primary)' }}>Trámites asociados</h3>
              {d.tramites.length === 0 ? (
                <p className="m-0" data-testid="sin-tramites">Este archivo no quedó asociado a ningún trámite.</p>
              ) : (
                <div className="max-h-72 overflow-y-auto">
                  <FlitTable label="Trámites asociados al archivo">
                    <thead>
                      <tr><FlitTh>Placa</FlitTh><FlitTh>Id. FLIT</FlitTh><FlitTh>Concepto</FlitTh><FlitTh>Resultado</FlitTh><FlitTh><span className="sr-only">Acción</span></FlitTh></tr>
                    </thead>
                    <tbody>{d.tramites.map((t, i) => <FilaTramite key={`${t.flitId ?? t.placa ?? 'x'}-${i}`} t={t} />)}</tbody>
                  </FlitTable>
                </div>
              )}
            </section>
          </>
        )}
        <div className="flex justify-end">
          <GradientButton variant="secondary" onClick={onClose}>Cerrar</GradientButton>
        </div>
      </div>
    </FlitModal>
  );
}
