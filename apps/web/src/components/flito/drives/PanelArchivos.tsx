// Épica #15149 (UX §2.8) — PDF de la carpeta de la conexión elegida. Solo PDF; sin vista previa en v1. Procesar es manual,
// por archivo (reproceso permitido): la primaria es «Procesar seleccionados» con checks y «Procesar nuevos» sin ellos.
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { DRIVE_ARCHIVOS_LIMITE_DEFECTO, type DriveArchivoDto, type DriveConexionDto } from '@operaciones/shared-types';
import GradientButton from '../../flit/GradientButton';
import Paginacion from '../../flit/Paginacion';
import StatusChip from '../../flit/StatusChip';
import { FlitEmpty, FlitTable, FlitTh, FlitTr, flitBtnSecondarySm } from '../../flit/flitPageKit';
import { toastError, toastOk } from '../../flit/ToastFlito';
import { drivesSecretariasApi } from '../../../lib/drivesSecretariasApi';
import {
  ETIQUETA_ESTADO_ARCHIVO, TONO_ESTADO_ARCHIVO, esLimiteDeUso, esNoDisponible, estadoVistaArchivo, fechaCorta, formatoTamano, motivoDe,
} from '../../../lib/drivesSecretarias';
import { ApiError } from '../../../lib/api';
import { PanelCargando, PanelError } from './PanelEstado';
import type { ArchivoParaDetalle } from './ModalDetalleArchivo';

type Carga = { fase: 'cargando' } | { fase: 'error' } | { fase: 'lista'; archivos: DriveArchivoDto[]; total: number };

const td = 'px-3 py-2 align-top text-sm';
const LIMITE = DRIVE_ARCHIVOS_LIMITE_DEFECTO;

export default function PanelArchivos({
  conexion, puedeProcesar, puedeVerDetalle, refresco, onVerDetalle, onAccesoFallido, onNoDisponible, onProcesado,
}: {
  conexion: DriveConexionDto; puedeProcesar: boolean; puedeVerDetalle: boolean; refresco: number;
  onVerDetalle: (a: ArchivoParaDetalle, boton: RefObject<HTMLElement | null>) => void;
  onAccesoFallido: () => void; onNoDisponible: () => void; onProcesado: () => void;
}) {
  const [carga, setCarga] = useState<Carga>({ fase: 'cargando' });
  const [desde, setDesde] = useState(0);
  const [nonce, setNonce] = useState(0);
  const [seleccion, setSeleccion] = useState<Set<string>>(new Set());
  const [procesando, setProcesando] = useState(false);
  const pausada = conexion.estado === 'pausada';
  // Los avisos del padre pueden ser lambdas nuevas en cada render: se leen por ref para que no relancen la carga.
  const avisos = useRef({ onAccesoFallido, onNoDisponible });
  avisos.current = { onAccesoFallido, onNoDisponible };

  useEffect(() => { setDesde(0); setSeleccion(new Set()); }, [conexion.id]);
  useEffect(() => {
    let vivo = true;
    setCarga({ fase: 'cargando' });
    drivesSecretariasApi.archivos(conexion.id, LIMITE, desde)
      .then((r) => { if (vivo) setCarga({ fase: 'lista', archivos: r.archivos, total: r.total }); })
      .catch((e) => {
        if (!vivo) return;
        if (e instanceof ApiError && e.status === 502) avisos.current.onAccesoFallido();
        if (esNoDisponible(e)) avisos.current.onNoDisponible();
        setCarga({ fase: 'error' });
      });
    return () => { vivo = false; };
  }, [conexion.id, desde, nonce, refresco]);

  const archivos = useMemo(() => (carga.fase === 'lista' ? carga.archivos : []), [carga]);
  const nuevos = useMemo(() => archivos.filter((a) => estadoVistaArchivo(a) === 'nuevo'), [archivos]);
  const todos = archivos.length > 0 && archivos.every((a) => seleccion.has(a.fileId));

  const alternar = useCallback((id: string) => setSeleccion((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; }), []);

  const procesar = async (ids: string[]) => {
    if (ids.length === 0 || procesando) return;
    setProcesando(true);
    let bien = 0; let intentados = 0; let cortado = false;
    for (const fileId of ids) {
      intentados += 1;
      try {
        const r = await drivesSecretariasApi.procesar(conexion.id, { fileId });
        if (r.estado === 'completado') bien += 1;
      } catch (e) {
        if (esLimiteDeUso(e)) { cortado = true; break; }
        if (esNoDisponible(e)) { onNoDisponible(); cortado = true; break; }
        if (e instanceof ApiError && e.status === 502) onAccesoFallido();
        if (motivoDe(e) === 'ARCHIVO_NO_PDF') continue;
      }
    }
    setProcesando(false); setSeleccion(new Set()); setNonce((n) => n + 1); onProcesado();
    if (cortado && bien === 0) toastError('Vas muy rápido o el servicio no está disponible. Espera un momento e inténtalo de nuevo.');
    else if (bien === 0) toastError('No se pudo procesar. Revisa el historial e inténtalo de nuevo.');
    else toastOk(`Se procesaron ${bien} de ${cortado ? ids.length : intentados} PDF.`);
  };

  const hayChecks = seleccion.size > 0;
  const idAyuda = 'ayuda-procesar';
  const etiquetaPrimaria = hayChecks ? `Procesar seleccionados (${seleccion.size})` : 'Procesar nuevos';
  const sinNuevos = !hayChecks && nuevos.length === 0;
  const totalPaginas = carga.fase === 'lista' ? Math.max(1, Math.ceil(carga.total / LIMITE)) : 1;
  const page = Math.floor(desde / LIMITE) + 1;

  return (
    <div className="space-y-3" data-testid="panel-archivos">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <GradientButton variant="ghost" disabled={procesando || carga.fase === 'cargando'} onClick={() => setNonce((n) => n + 1)}>Actualizar listado</GradientButton>
        {puedeProcesar && (
          <GradientButton ocupado={procesando} disabled={pausada || sinNuevos || carga.fase !== 'lista'} aria-describedby={idAyuda}
            onClick={() => void procesar(hayChecks ? [...seleccion] : nuevos.map((a) => a.fileId))}>
            {procesando ? 'Procesando…' : etiquetaPrimaria}
          </GradientButton>
        )}
      </div>
      {puedeProcesar && (pausada || sinNuevos) && carga.fase === 'lista' && (
        <p id={idAyuda} className="m-0 text-right text-xs" style={{ color: 'var(--color-text-secondary)' }}>
          {pausada ? 'La conexión está pausada: no se procesa nada hasta que la reactives.' : 'No hay PDF nuevos por procesar.'}
        </p>
      )}

      {carga.fase === 'cargando' && <PanelCargando etiqueta="Cargando los archivos" />}
      {carga.fase === 'error' && <PanelError titulo="No se pudo leer la carpeta." onReintentar={() => setNonce((n) => n + 1)} />}
      {carga.fase === 'lista' && archivos.length === 0 && (
        <FlitEmpty>
          <p className="font-semibold" style={{ color: 'var(--color-text-primary)' }}>No hay PDF en esta carpeta.</p>
          <p className="mt-1">Cuando la secretaría suba soportes, aparecen aquí.</p>
        </FlitEmpty>
      )}
      {carga.fase === 'lista' && archivos.length > 0 && (
        <>
          <FlitTable label="PDF de la carpeta">
            <thead>
              <tr>
                {puedeProcesar && (
                  <FlitTh estrecha>
                    <label className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-2">
                      <input type="checkbox" className="size-4 flit-focus accent-[var(--kit-azul)]" aria-label="Seleccionar todos los archivos" checked={todos}
                        disabled={procesando} onChange={() => setSeleccion(todos ? new Set() : new Set(archivos.map((a) => a.fileId)))} />
                      <span aria-hidden="true" className="text-xs font-semibold lg:hidden">Seleccionar todos</span>
                    </label>
                  </FlitTh>
                )}
                <FlitTh>Nombre</FlitTh><FlitTh>Modificado</FlitTh><FlitTh>Tamaño</FlitTh><FlitTh>Estado</FlitTh><FlitTh><span className="sr-only">Detalle</span></FlitTh>
              </tr>
            </thead>
            <tbody>
              {archivos.map((a) => {
                const estado = estadoVistaArchivo(a);
                return (
                  <FlitTr key={a.fileId} marcada={seleccion.has(a.fileId)}>
                    {puedeProcesar && (
                      <td className="px-3 py-1 align-middle">
                        <label className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center">
                          <input type="checkbox" className="size-4 flit-focus accent-[var(--kit-azul)]" aria-label={`Seleccionar ${a.nombre}`}
                            checked={seleccion.has(a.fileId)} disabled={procesando} onChange={() => alternar(a.fileId)} />
                        </label>
                      </td>
                    )}
                    <td className={`${td} break-all font-semibold`} style={{ color: 'var(--color-text-primary)' }}>{a.nombre}</td>
                    <td className={td} style={{ color: 'var(--color-text-secondary)' }}>{fechaCorta(a.modificadoEn)}</td>
                    <td className={td} style={{ color: 'var(--color-text-secondary)' }}>{formatoTamano(a.tamanoBytes)}</td>
                    <td className={td}><StatusChip tone={TONO_ESTADO_ARCHIVO[estado]}>{ETIQUETA_ESTADO_ARCHIVO[estado]}</StatusChip></td>
                    <td className={`${td} sm:text-right`}>
                      {puedeVerDetalle && a.archivoId && (estado === 'procesado' || estado === 'error') && <BotonDetalle a={a} archivoId={a.archivoId} onVer={onVerDetalle} />}
                    </td>
                  </FlitTr>
                );
              })}
            </tbody>
          </FlitTable>
          {carga.total > LIMITE && (
            <Paginacion total={carga.total} page={page} totalPaginas={totalPaginas} sustantivo="archivos"
              onPrev={() => setDesde((d) => Math.max(0, d - LIMITE))} onNext={() => setDesde((d) => d + LIMITE)} />
          )}
        </>
      )}
    </div>
  );
}

function BotonDetalle({ a, archivoId, onVer }: { a: DriveArchivoDto; archivoId: string; onVer: (a: ArchivoParaDetalle, boton: RefObject<HTMLElement | null>) => void }) {
  const ref = useRef<HTMLElement | null>(null);
  return (
    <button type="button" className={flitBtnSecondarySm} aria-label={`Ver detalle de ${a.nombre}`}
      onClick={(e) => { ref.current = e.currentTarget; onVer({ archivoId, nombre: a.nombre, tamanoBytes: a.tamanoBytes, modificadoEn: a.modificadoEn }, ref); }}>
      Ver detalle
    </button>
  );
}
