// Épica #15149 (UX slim §2.d) — Barra de la pestaña Archivos en dos filas que envuelven: fila 1 = dónde estoy (migas) y
// las acciones de ESTA carpeta (Actualizar, Procesar); fila 2 = filtros de la lista de PDF (búsqueda + Estado). Todo a
// h-10, una sola primaria. La búsqueda vive en el estado del componente y viaja en el cuerpo: nunca en la URL ni en consola.
import { forwardRef, useId, type Ref, type RefObject } from 'react';
import { DRIVE_BUSQUEDA_MAX, type DriveArchivoFiltroEstado } from '@operaciones/shared-types';
import FiltroSegmentado from '../../flit/FiltroSegmentado';
import GradientButton from '../../flit/GradientButton';
import MigaCarpeta, { type TramoMigaCarpeta } from '../../flit/MigaCarpeta';
import { Icono } from '../../flit/kit/Icono';
import { OPCIONES_ESTADO_PDF, type FiltroEstadoPdf } from '../../../lib/drivesSecretarias';

export interface AccionesBarra {
  puedeProcesar: boolean;
  etiquetaPrimaria: string;
  primariaDeshabilitada: boolean;
  procesando: boolean;
  onProcesar: () => void;
  actualizarDeshabilitado: boolean;
  onActualizar: () => void;
  /** Ayuda de la primaria (`aria-describedby`); `null` = sin ayuda. */
  ayuda: string | null;
}

export interface FiltrosBarra {
  visibles: boolean;
  q: string;
  onQ: (q: string) => void;
  estado: FiltroEstadoPdf;
  onEstado: (e: FiltroEstadoPdf) => void;
  conteos: Record<DriveArchivoFiltroEstado, number> | null;
  busquedaRef: RefObject<HTMLInputElement>;
}

const BarraCarpeta = forwardRef<HTMLSpanElement, {
  tramos: TramoMigaCarpeta[]; onPaso: (indice: number) => void; navegacionBloqueada: boolean;
  acciones: AccionesBarra; filtros: FiltrosBarra;
}>(function BarraCarpeta({ tramos, onPaso, navegacionBloqueada, acciones: a, filtros: f }, refActual: Ref<HTMLSpanElement>) {
  const base = useId();
  const idBusqueda = `${base}-q`;
  const idAyuda = `${base}-ayuda`;
  const opciones = OPCIONES_ESTADO_PDF.map((o) => ({ ...o, cuenta: o.valor === 'todos' || !f.conteos ? undefined : f.conteos[o.valor] }));

  return (
    <div className="space-y-2" data-testid="barra-carpeta">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-[1_1_15rem]">
          <MigaCarpeta ref={refActual} tramos={tramos} onPaso={onPaso} deshabilitado={navegacionBloqueada} />
        </div>
        {/* En el teléfono la primaria ocupa el resto de la fila y, si su contador no cabe, baja a la siguiente. */}
        <div className="flex flex-wrap gap-2 max-sm:w-full">
          <GradientButton variant="ghost" disabled={a.actualizarDeshabilitado} onClick={a.onActualizar}>
            <span className="sm:hidden">Actualizar</span><span className="max-sm:hidden">Actualizar listado</span>
          </GradientButton>
          {a.puedeProcesar && (
            <GradientButton className="max-sm:flex-1" ocupado={a.procesando} disabled={a.primariaDeshabilitada}
              aria-describedby={a.ayuda ? idAyuda : undefined} onClick={a.onProcesar}>
              {a.procesando ? 'Procesando…' : a.etiquetaPrimaria}
            </GradientButton>
          )}
        </div>
      </div>
      {f.visibles && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="control-icono min-w-0 flex-[1_1_14rem] sm:max-w-[22rem]">
            <label htmlFor={idBusqueda} className="sr-only">Buscar PDF por nombre en esta carpeta</label>
            <Icono nombre="buscar" size={18} />
            <input ref={f.busquedaRef} id={idBusqueda} type="search" className="control h-10 min-h-0 w-full" placeholder="Buscar PDF por nombre"
              maxLength={DRIVE_BUSQUEDA_MAX} autoComplete="off" spellCheck={false} value={f.q}
              onChange={(e) => f.onQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Escape' && f.q !== '') { e.preventDefault(); f.onQ(''); } }} />
          </div>
          <div className="min-w-0 max-w-full">
            {/* `envolver`: en móvil las cinco opciones se ven a la vez en dos filas, sin tira con scroll. */}
            <FiltroSegmentado envolver rotulo="Estado" ariaLabel="Filtrar PDF por estado" opciones={opciones} valor={f.estado} onCambio={f.onEstado} />
          </div>
        </div>
      )}
      {a.puedeProcesar && a.ayuda && <p id={idAyuda} className="m-0 text-xs" style={{ color: 'var(--color-text-secondary)' }}>{a.ayuda}</p>}
    </div>
  );
});

export default BarraCarpeta;
