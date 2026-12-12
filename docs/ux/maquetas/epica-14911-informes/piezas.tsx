// Piezas compartidas de la maqueta de Informes (Épica #14911, PR b). Descartable.
import { useRef, useState, type ReactNode } from 'react';
import { Icono } from '@/components/flit/kit/Icono';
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

// ── (c) Campo de correos en chips ────────────────────────────────────────────────────────────────────────

const RE_CORREO = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*\.[a-z]{2,}$/i;
export const correoValido = (c: string) => c.length <= 254 && RE_CORREO.test(c);
/** Lo que separa correos al escribir o pegar: Enter, coma, punto y coma, espacio o salto de línea. */
const partir = (t: string) => t.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);

/**
 * Para / CC como chips (UX §17.2). Cada correo es un chip con su «Quitar»; el que no es válido se queda como chip en
 * tono de error para que se vea cuál es. Error en línea, contador «n / máx.» y anuncio `aria-live` de cada cambio.
 * `error` (del padre: obligatorio vacío o 400 del API) gana sobre la validación propia.
 */
export function CampoCorreos({ id, label, valor, onCambio, max = 10, error, ayuda, otros = [], otrosNombre, disabled }: {
  id: string; label: string; valor: string[]; onCambio: (v: string[]) => void; max?: number; error?: string | null;
  ayuda?: string; otros?: string[]; otrosNombre?: string; disabled?: boolean;
}) {
  const [texto, setTexto] = useState('');
  const [anuncio, setAnuncio] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const caja = useRef<HTMLDivElement>(null);

  const agregar = (crudo: string) => {
    const nuevos = partir(crudo);
    if (!nuevos.length) return;
    const lista = [...valor];
    const repetidos: string[] = [];
    for (const c of nuevos) (lista.includes(c) ? repetidos.push(c) : lista.push(c));
    onCambio(lista);
    setTexto('');
    const agregados = nuevos.filter((c) => !repetidos.includes(c));
    setAnuncio(repetidos.length && !agregados.length
      ? `${repetidos[0]} ya estaba en ${label}.`
      : `${agregados.length === 1 ? `${agregados[0]} agregado` : `${agregados.length} correos agregados`} a ${label}. ${lista.length} de ${max}.`);
  };
  const quitar = (c: string) => {
    onCambio(valor.filter((x) => x !== c));
    setAnuncio(`${c} quitado de ${label}. ${valor.length - 1} de ${max}.`);
    input.current?.focus();
  };

  const invalido = valor.find((c) => !correoValido(c));
  const cruzado = otrosNombre ? valor.find((c) => otros.includes(c)) : undefined;
  const propio = invalido ? `«${invalido}» no es un correo válido. Corríjalo o quítelo.`
    : valor.length > max ? `Máximo ${max} correos en ${label}. Quite ${valor.length - max}.`
      : cruzado ? `«${cruzado}» ya está en ${otrosNombre}. Un correo va solo en Para o en CC.` : null;
  const mensaje = error ?? propio;

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-[0.8125rem] font-semibold text-[color:var(--color-text-primary)]">{label}</label>
      <div ref={caja} onClick={(e) => { if (e.target === caja.current) input.current?.focus(); }}
        className={`flex min-h-[44px] flex-wrap items-center gap-1.5 rounded-[9px] border bg-[var(--color-surface-elevated)] px-2 py-1.5 transition-[box-shadow,border-color] focus-within:border-[color:var(--kit-azul)] focus-within:shadow-[var(--kit-sombra)] hover:border-[color:var(--kit-azul)] ${mensaje ? 'border-[color:var(--flit-danger-ink)]' : 'border-[color:var(--color-border-control)]'} ${disabled ? 'pointer-events-none opacity-60' : 'cursor-text'}`}>
        <ul role="list" className="contents" aria-label={`Correos en ${label}`}>
          {valor.map((c) => {
            const malo = !correoValido(c);
            return (
              <li key={c} data-chip-correo className={`inline-flex min-w-0 max-w-full items-center gap-1 rounded-full border py-0.5 pl-2.5 pr-0.5 text-[0.8125rem] ${malo
                ? 'border-[color:var(--flit-danger-ink)] text-[color:var(--flit-danger-ink)]'
                : 'border-[color:var(--color-border)] bg-[var(--color-surface-sunken)] text-[color:var(--color-text-primary)]'}`}>
                {malo && <Icono nombre="exclamacion" size={14} />}
                <span className="min-w-0 break-all">{c}</span>
                {malo && <span className="sr-only">(no es un correo válido)</span>}
                <button type="button" disabled={disabled} aria-label={`Quitar ${c} de ${label}`}
                  onKeyDown={(e) => { if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); quitar(c); } }}
                  onClick={() => quitar(c)}
                  className="flit-focus grid h-6 w-6 shrink-0 place-items-center rounded-full text-[color:var(--color-text-secondary)] transition-colors hover:bg-[var(--kit-hover)] hover:text-[color:var(--color-text-primary)]">
                  <Icono nombre="cerrar" size={12} />
                </button>
              </li>
            );
          })}
        </ul>
        <input ref={input} id={id} type="email" inputMode="email" autoComplete="off" disabled={disabled} value={texto}
          placeholder={valor.length ? '' : 'nombre@empresa.com'}
          aria-invalid={!!mensaje || undefined} aria-describedby={`${id}-ayuda${mensaje ? ` ${id}-error` : ''}`}
          onChange={(e) => (/[\s,;]/.test(e.target.value) ? agregar(e.target.value) : setTexto(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); agregar(texto); }
            if (e.key === 'Backspace' && !texto && valor.length) {
              e.preventDefault();
              caja.current?.querySelectorAll<HTMLButtonElement>('[data-chip-correo] button')[valor.length - 1]?.focus();
            }
          }}
          onBlur={() => agregar(texto)}
          className="h-8 min-w-[10rem] flex-1 !border-0 !bg-transparent px-1 text-sm !shadow-none !outline-none text-[color:var(--color-text-primary)] outline-none placeholder:text-[color:var(--color-text-secondary)]" />
      </div>
      <p id={`${id}-ayuda`} className="m-0 flex flex-wrap justify-between gap-2 text-xs text-[color:var(--color-text-secondary)]">
        <span>{ayuda ?? 'Escriba un correo y pulse Enter o coma.'}</span>
        <span>{valor.length} / {max}</span>
      </p>
      {mensaje && <p id={`${id}-error`} role="alert" className="m-0 text-xs font-medium text-[color:var(--flit-danger-ink)]">{mensaje}</p>}
      <span className="sr-only" aria-live="polite">{anuncio}</span>
    </div>
  );
}

/** Contador «n / máx.» + ayuda, debajo de un campo de texto. */
export function AyudaConContador({ id, texto, n, max }: { id: string; texto: ReactNode; n: number; max: number }) {
  return (
    <p id={id} className="m-0 flex flex-wrap justify-between gap-2 text-xs text-[color:var(--color-text-secondary)]">
      <span>{texto}</span>
      <span aria-live="polite">{n.toLocaleString('es-CO')} / {max.toLocaleString('es-CO')}</span>
    </p>
  );
}

/** Pestañas «Informes | Programaciones» (la segunda solo con `informes.programar`; sin ella no se pinta la tira). */
export const PESTANAS_INFORMES = [
  { id: 'informes', etiqueta: 'Informes', to: '/flito/informes' },
  { id: 'programaciones', etiqueta: 'Programaciones', to: '/flito/informes/programaciones' },
];
