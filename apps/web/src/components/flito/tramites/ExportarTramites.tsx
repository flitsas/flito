// FLITO — Gestión Trámites: «Exportar trámites a Excel» (Bug #15272). La información base de los trámites que
// cumplen los filtros aplicados, en todas las páginas. NO son los soportes (ZIP, barra de selección) ni un reporte
// de costos. El estado, el candado del doble clic y los errores son los de SOAT/Impuestos (`../ExportarCola`).
// Los filtros van en el CUERPO (`buscar` admite placa y nombre, AGENTS.md §14), con las claves del listado.
import GradientButton from '../../flit/GradientButton';
import { Icono } from '../../flit/kit/Icono';
import type { ColaExportable } from '../ExportarCola';

export const COLA_TRAMITES: ColaExportable = {
  ruta: '/flito/tramites/exportar',
  prefijo: 'tramites',
  nombreCola: 'trámites',
  textoListo: (nombre) => `Archivo descargado: ${nombre}.`,
  redacciones: {
    tope: 'Los filtros aplicados traen más trámites de los que admite un archivo. Acota los filtros '
      + '(por ejemplo, con un rango de «Creado» más corto) y vuelve a exportar.',
  },
};

/** El cuerpo del POST: la misma consulta que pinta la tabla (incluido `orden`), sin la paginación. */
export function cuerpoExportTramites(consulta: URLSearchParams): { filtros: Record<string, string> } {
  const filtros = Object.fromEntries(consulta);
  delete filtros.page;
  delete filtros.pageSize;
  return { filtros };
}

export default function BotonExportarTramites({ ocupado, onExportar }: { ocupado: boolean; onExportar: () => void }) {
  return (
    <div className="flex w-full flex-col items-stretch gap-1 sm:w-auto sm:items-end">
      <GradientButton type="button" variant="secondary" ocupado={ocupado} aria-describedby="export-tramites-ayuda"
        onClick={onExportar}>
        <Icono nombre="nube-bajar" size={18} />
        {ocupado ? 'Preparando el archivo…' : 'Exportar trámites a Excel'}
      </GradientButton>
      <span id="export-tramites-ayuda" className="max-w-xs text-xs sm:text-right" style={{ color: 'var(--flit-text-secondary)' }}>
        Datos de los trámites filtrados, en todas las páginas. No incluye soportes ni costos.
      </span>
    </div>
  );
}
