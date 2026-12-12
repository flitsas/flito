// Piezas compartidas de la maqueta de Informes (Épica #14911, PR b). Descartable.
import { useState, type ReactNode } from 'react';
import FlitComboboxBuscable, { type EstadoBuscable, type OpcionBuscable } from '@/components/flit/FlitComboboxBuscable';
import StatusChip from '@/components/flit/StatusChip';
import { CLIENTES, ESTADOS, type EstadoInforme } from './mocks';

export const ENVOLTURA = 'mx-auto flex w-full max-w-[1600px] flex-col gap-4 lg:gap-5';

export function ChipEstado({ estado }: { estado: EstadoInforme }) {
  const e = ESTADOS[estado];
  return <StatusChip tone={e.tone}>{e.texto}</StatusChip>;
}

/** Hora de Bogotá de un ISO UTC (la maqueta resta 5 h a mano). */
export function hora(iso: string): string {
  const d = new Date(iso);
  const h = (d.getUTCHours() + 19) % 24;
  return `${h}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

/**
 * Selector de cliente: el MISMO combobox de Cliente 360 (`FlitComboboxBuscable`, lista de activos de
 * `GET /api/flito/clientes-360/clientes`, filtrada en el navegador; ningún nombre viaja como filtro).
 */
export function ComboCliente({ id, valor, onElegir, conTodos = false, estado = 'lista', describedBy, invalido }: {
  id: string; valor: number | null; onElegir: (id: number | null) => void; conTodos?: boolean;
  estado?: EstadoBuscable; describedBy?: string; invalido?: boolean;
}) {
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState('');
  const t = texto.trim().toLowerCase();
  const opciones: OpcionBuscable[] = [
    ...(conTodos && !t ? [{ id: 'todos', principal: 'Todos los clientes' }] : []),
    ...CLIENTES.filter((c) => !t || c.nombre.toLowerCase().includes(t)).map((c) => ({
      id: String(c.id),
      principal: c.nombre,
      detalle: c.padre ? `Hija de ${c.padre}` : c.hijas ? `Concesión: incluye ${c.hijas.length} compañías hijas` : null,
    })),
  ];
  const elegido = CLIENTES.find((c) => c.id === valor);
  return (
    <div aria-invalid={invalido || undefined} className={invalido ? '[&_button[aria-haspopup]]:border-[color:var(--kit-naranja)]' : ''}>
      <FlitComboboxBuscable
        id={id}
        etiquetaSeleccion={elegido?.nombre ?? (conTodos ? 'Todos los clientes' : null)}
        placeholder="Elija un cliente…"
        seleccionadoId={valor === null ? (conTodos ? 'todos' : null) : String(valor)}
        onElegir={(v) => { onElegir(v === 'todos' ? null : Number(v)); setAbierto(false); setTexto(''); }}
        abierto={abierto}
        onAbiertoChange={setAbierto}
        texto={texto}
        onTextoChange={setTexto}
        estado={estado}
        opciones={opciones}
        truncado={false}
        onReintentar={() => undefined}
        placeholderBusqueda="Nombre del cliente"
        ariaLabelBusqueda="Buscar cliente por nombre"
        ariaLabelLista="Clientes activos"
        describedBy={describedBy}
        copy={{
          pista: 'Escriba parte del nombre del cliente.',
          cargando: 'Cargando los clientes…',
          error: 'No pudimos cargar la lista de clientes.',
          sinResultados: <>Ningún cliente coincide con «{texto}». Revise el nombre.</>,
          anuncio: (n) => `${n} clientes en la lista.`,
          truncado: '',
        }}
      />
    </div>
  );
}

/** Rótulo de campo + control + ayuda/error, con los ids enlazados (regla 12). */
export function Campo({ id, label, ayuda, error, children }: {
  id: string; label: string; ayuda?: ReactNode; error?: string | null; children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-[0.8125rem] font-semibold text-[color:var(--color-text-primary)]">{label}</label>
      {children}
      {error
        ? <p id={`${id}-error`} role="alert" className="m-0 text-xs font-medium text-[color:var(--flit-danger-ink)]">{error}</p>
        : ayuda ? <p id={`${id}-ayuda`} className="m-0 text-xs text-[color:var(--color-text-secondary)]">{ayuda}</p> : null}
    </div>
  );
}
