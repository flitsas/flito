// Épica #15142 — ícono de prenda de FLIT 2 (círculo verde con $ blanco). Sin prenda: raya, nunca otro ícono.

export const PRENDA_FILTRO_OPC = [
  { value: '', label: 'Todos' }, { value: 'si', label: 'Sí' }, { value: 'no', label: 'No' },
] as const;
export type FiltroPrendaUi = '' | 'si' | 'no';

export const COPY_VACIO_PRENDA = 'Ningún trámite con este filtro.';

export default function CeldaPrenda({ tienePrenda }: { tienePrenda: boolean | null | undefined }) {
  if (tienePrenda !== true) {
    return <span className="text-[color:var(--color-muted)]">—</span>;
  }
  return <img src="/kit/tramite-prenda.svg" alt="Con prenda" title="Con prenda" width={24} height={24} className="h-6 w-6" />;
}
