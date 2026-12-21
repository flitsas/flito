// Épica #15149 (UX slim §3.3) — Tabla de PDF de la carpeta actual: casilla, nombre, modificado, tamaño, estado y «Ver
// detalle». Páginas de 25 en el servidor; en escritorio la caja se acota con encabezado fijo, en teléfono son tarjetas.
import { useRef, type RefObject } from 'react';
import type { DriveArchivoDto } from '@operaciones/shared-types';
import Paginacion from '../../flit/Paginacion';
import StatusChip from '../../flit/StatusChip';
import { FlitTable, FlitTh, FlitTr, flitBtnSecondarySm } from '../../flit/flitPageKit';
import { ETIQUETA_ESTADO_ARCHIVO, TONO_ESTADO_ARCHIVO, estadoVistaArchivo, fechaCorta, formatoTamano } from '../../../lib/drivesSecretarias';
import type { ArchivoParaDetalle } from './ModalDetalleArchivo';

const td = 'px-3 py-2 align-top text-sm';

export default function TablaPdfCarpeta({
  nombreCarpeta, archivos, total, limite, desde, seleccion, puedeProcesar, puedeVerDetalle, bloqueada,
  onAlternar, onSeleccionarTodos, onPagina, onVerDetalle,
}: {
  nombreCarpeta: string; archivos: DriveArchivoDto[]; total: number; limite: number; desde: number;
  seleccion: ReadonlySet<string>; puedeProcesar: boolean; puedeVerDetalle: boolean; bloqueada: boolean;
  onAlternar: (fileId: string) => void; onSeleccionarTodos: (todos: boolean) => void; onPagina: (desde: number) => void;
  onVerDetalle: (a: ArchivoParaDetalle, boton: RefObject<HTMLElement | null>) => void;
}) {
  const todos = archivos.length > 0 && archivos.every((a) => seleccion.has(a.fileId));
  const totalPaginas = Math.max(1, Math.ceil(total / limite));
  const page = Math.floor(desde / limite) + 1;

  return (
    <div className="space-y-2">
      <h4 className="m-0 text-xs font-semibold" style={{ color: 'var(--color-text-primary)' }}>PDF en esta carpeta</h4>
      <FlitTable label={`PDF de ${nombreCarpeta}`} altoMax="min(36rem, 60vh)">
        <thead>
          <tr>
            {puedeProcesar && (
              <FlitTh estrecha>
                <label className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-2">
                  <input type="checkbox" className="size-4 flit-focus accent-[var(--kit-azul)]" aria-label="Seleccionar todos los PDF de esta página" checked={todos}
                    disabled={bloqueada} onChange={() => onSeleccionarTodos(!todos)} />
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
                        checked={seleccion.has(a.fileId)} disabled={bloqueada} onChange={() => onAlternar(a.fileId)} />
                    </label>
                  </td>
                )}
                {/* `data-celda-titulo`: en tarjeta (<1024) el nombre es el título, a todo el ancho y sin rótulo. */}
                <td className={`${td} font-semibold [overflow-wrap:anywhere]`} data-celda-titulo="" style={{ color: 'var(--color-text-primary)' }}>{a.nombre}</td>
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
      {total > limite && (
        <Paginacion total={total} page={page} totalPaginas={totalPaginas} porPagina={limite} sustantivo="PDF"
          onPrev={() => onPagina(Math.max(0, desde - limite))} onNext={() => onPagina(desde + limite)} />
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
