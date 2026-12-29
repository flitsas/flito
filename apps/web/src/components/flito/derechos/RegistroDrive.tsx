// Registro de procesamientos del Drive: incluye lo que ya no está en la carpeta.

import { FlitCard } from '../../flit/flitPageKit';
import DataTable, { type ColumnaTabla } from '../../flit/DataTable';
import StatusChip, { type ChipTone } from '../../flit/StatusChip';
import { fechaHora, pesos } from './tipos';

/** Una pasada del procesador. Sobrevive al archivo: por eso hay `sigueEnDrive`. */
export interface RegistroRow {
  id: number; fileId: string | null; nombreArchivo: string | null; estado: string;
  modificadoPor: string | null; modificadoEn: string | null;
  totalPaginas: number | null; cuentasDetectadas: number | null; placasUnicas: number | null;
  valorTotal: string | null; error: string | null; procesadoEn: string; sigueEnDrive: boolean;
}
const TONO_ESTADO_PROC: Record<string, ChipTone> = {
  completado: 'success', error: 'danger', omitido: 'neutral', procesando: 'active',
};
const ETIQUETA_ESTADO_PROC: Record<string, string> = {
  completado: 'Procesado', error: 'Con error', omitido: 'Dado por visto', procesando: 'En curso',
};

const COLUMNAS: ColumnaTabla<RegistroRow>[] = [
  {
    key: 'archivo', header: 'Archivo', render: (r) => (
      <>
        <div className="font-medium">{r.nombreArchivo ?? '—'}</div>
        {!r.sigueEnDrive && (
          <div className="text-xs text-[color:var(--kit-naranja-texto)]">
            Ya no está en el Drive
          </div>
        )}
      </>
    ),
  },
  {
    key: 'estado', header: 'Estado', render: (r) => (
      <>
        <StatusChip tone={TONO_ESTADO_PROC[r.estado] ?? 'neutral'}>
          {ETIQUETA_ESTADO_PROC[r.estado] ?? r.estado}
        </StatusChip>
        {r.estado === 'error' && r.error && (
          <div className="mt-1 text-xs text-[color:var(--kit-rojo-texto)]">{r.error}</div>
        )}
      </>
    ),
  },
  { key: 'por', header: 'Subido por', className: 'text-xs', render: (r) => r.modificadoPor ?? '—' },
  {
    key: 'extraido', header: 'Extraído', className: 'text-xs tabular-nums', render: (r) => (
      r.cuentasDetectadas !== null
        ? `${r.cuentasDetectadas} cuenta(s) · ${r.placasUnicas ?? 0} placa(s)`
        : '—'
    ),
  },
  { key: 'valor', header: 'Valor', className: 'text-xs tabular-nums', render: (r) => pesos(r.valorTotal) },
  { key: 'procesado', header: 'Procesado', className: 'text-xs', render: (r) => fechaHora(r.procesadoEn) },
];

export default function RegistroDrive({ registro }: { registro: RegistroRow[] | null }) {
  return (
    <FlitCard>
      <h3 className="mb-1 text-base font-bold text-[color:var(--color-action)]">
        Registro de procesamientos
      </h3>
      <p className="mb-3 text-sm text-[color:var(--color-text-tertiary)]">
        Queda constancia de cada pasada, incluidas las de archivos que ya <strong>no están</strong> en
        el Drive: la carpeta la manejan personas del organismo y un consolidado puede desaparecer.
      </p>
      <DataTable
        ariaLabel="Registro de procesamientos"
        columnas={COLUMNAS}
        filas={registro ?? []}
        getKey={(r) => String(r.id)}
        status={registro ? 'ready' : 'loading'}
        emptyMessage="Todavía no se ha procesado ningún archivo."
      />
    </FlitCard>
  );
}
