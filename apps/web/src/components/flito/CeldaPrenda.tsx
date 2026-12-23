// Épica #15142 — pill $ verde de FLIT 2. Sin prenda: raya, nunca otro ícono.
const verde = 'text-emerald-700';

export const PRENDA_FILTRO_OPC = [
  { value: '', label: 'Todos' }, { value: 'si', label: 'Sí' }, { value: 'no', label: 'No' },
] as const;
export type FiltroPrendaUi = '' | 'si' | 'no';

export const COPY_VACIO_PRENDA = 'Ningún trámite con este filtro.';

export default function CeldaPrenda({ tienePrenda }: { tienePrenda: boolean | null | undefined }) {
  if (tienePrenda !== true) {
    return <span className="text-[color:var(--color-muted)]">—</span>;
  }
  return (
    <span className={`inline-flex font-semibold tabular-nums ${verde}`} title="Con prenda" aria-label="Con prenda">
      $
    </span>
  );
}
