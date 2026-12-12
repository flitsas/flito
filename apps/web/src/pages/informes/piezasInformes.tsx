// Épica #14911 (ADR-0061) — Piezas compartidas de «Informes» y «Modelos de informe» (maqueta aprobada por David,
// `docs/ux/maquetas/epica-14911-informes/`; UX `docs/ux/epica-14911-informes.md`). Solo presentación: los datos
// llegan por `lib/informes.ts`.
import { useState, type ReactNode } from 'react';
import {
  ETIQUETAS_SECCION_INFORME, type ClienteInforme, type EstadoInforme, type FrecuenciaInforme, type ResultadoCorteInforme,
  type SeccionInforme,
} from '@operaciones/shared-types';
import FlitComboboxBuscable, { type EstadoBuscable, type OpcionBuscable } from '../../components/flit/FlitComboboxBuscable';
import StatusChip from '../../components/flit/StatusChip';
import { horaBogota } from '../../components/torre-cliente/piezas';

export const ENVOLTURA = 'mx-auto flex w-full max-w-[1600px] flex-col gap-4 lg:gap-5';
export const RUTA_INFORMES = '/flito/informes';
export const RUTA_PROGRAMACIONES = '/flito/informes/programaciones';

/** (c) Pestañas «Informes | Programaciones» (UX §18.1): solo con permiso de programar; sin él no se pinta la tira. */
export const PESTANAS_INFORMES = [
  { id: 'informes', etiqueta: 'Informes', to: RUTA_INFORMES },
  { id: 'programaciones', etiqueta: 'Programaciones', to: RUTA_PROGRAMACIONES },
];

/** «1 destinatario» / «3 destinatarios». */
export const nDestinatarios = (n: number): string => (n === 1 ? '1 destinatario' : `${n} destinatarios`);

// ── Estado del informe (UX §3.3: los cuatro, para que (c) encaje sin tocar la lista) ────────────────────────────

const ESTADOS: Record<EstadoInforme, { texto: string; tone: 'warning' | 'active' | 'success' | 'danger' }> = {
  por_revisar: { texto: 'Por revisar', tone: 'warning' },
  generado: { texto: 'Generado', tone: 'active' },
  enviado: { texto: 'Enviado', tone: 'success' },
  error_envio: { texto: 'Error de envío', tone: 'danger' },
};

export function ChipEstado({ estado }: { estado: EstadoInforme }) {
  const e = ESTADOS[estado];
  return <StatusChip tone={e.tone}>{e.texto}</StatusChip>;
}

// ── Secciones del catálogo: ayuda del formulario de modelos y del resumen de «Nuevo informe» ──────────────────

/** Por qué una sección sale «Sin dato en FLITO» (Q-2). Las demás tienen fuente. */
export const SIN_FUENTE: Partial<Record<SeccionInforme, string>> = {
  causales_rechazo: 'FLITO todavía no registra la causal del rechazo.',
  identidad_flit: 'FLITO todavía no tiene la fuente de estos indicadores.',
};

export const DESCRIPCION_SECCION: Readonly<Record<SeccionInforme, string>> = {
  portada: 'Siempre sale: lleva el cliente y el periodo.',
  kpis: 'Las cifras del periodo que elija abajo.',
  vision_general: 'Dónde están hoy los trámites creados en el periodo.',
  ans_equipo: 'Tiempos de aprobación (mediana y 9 de cada 10), por organismo. Nunca por persona.',
  por_ot: 'Órdenes de trámite creadas en el periodo y en qué estado están.',
  tipos_tramite: 'Cuántos trámites de cada tipo.',
  causales_rechazo: 'Por qué rechazó el organismo.',
  identidad_flit: 'Indicadores de la identidad de servicio.',
  hallazgos: 'Texto que propone la IA y usted revisa. Si queda vacío, no sale en el PDF.',
  notas_metodologicas: 'Cómo se calcula cada cifra del informe.',
};

export const etiquetaSeccion = (s: SeccionInforme): string => ETIQUETAS_SECCION_INFORME[s];

// ── Fechas (hora de Bogotá) ───────────────────────────────────────────────────────────────────────────────────

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MESES_LARGOS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

/** `2026-12-11` (o ISO) → `11 dic 2026`. Para un instante, en la fecha de Bogotá. */
export function fechaCorta(fechaIso: string): string {
  const [y, m, d] = fechaIso.slice(0, 10).split('-').map(Number);
  return `${d} ${MESES[m - 1]} ${y}`;
}

/** Fecha `YYYY-MM-DD` de Bogotá de un instante ISO. */
export function fechaBogota(iso: string): string {
  const f = new Date(iso);
  if (Number.isNaN(f.getTime())) return iso.slice(0, 10);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(f);
}

/** «11 dic 2026, 9:58» (hora de Bogotá). */
export function fechaHora(iso: string): string {
  return `${fechaCorta(fechaBogota(iso))}, ${horaBogota(iso).replace(/^0(\d)/, '$1')}`;
}

/** Hoy en Bogotá (`YYYY-MM-DD`). */
export function hoyBogota(): string {
  return fechaBogota(new Date().toISOString());
}

/** «Noviembre 2026» si es un mes calendario completo; si no «1 – 15 nov 2026» / «1 oct – 30 nov 2026». */
export function periodoInforme({ desde, hasta }: { desde: string; hasta: string }): string {
  const [y1, m1, d1] = desde.split('-').map(Number);
  const [y2, m2, d2] = hasta.split('-').map(Number);
  const finDeMes = new Date(Date.UTC(y2, m2, 0)).getUTCDate();
  if (y1 === y2 && m1 === m2 && d1 === 1 && d2 === finDeMes) return `${MESES_LARGOS[m1 - 1]} ${y1}`;
  if (y1 === y2 && m1 === m2) return d1 === d2 ? fechaCorta(desde) : `${d1} – ${d2} ${MESES[m1 - 1]} ${y1}`;
  if (y1 === y2) return `${d1} ${MESES[m1 - 1]} – ${d2} ${MESES[m2 - 1]} ${y1}`;
  return `${fechaCorta(desde)} – ${fechaCorta(hasta)}`;
}

/** Mes calendario anterior a `hoy` (supuesto S-B1). */
export function mesAnterior(hoy: string): { desde: string; hasta: string } {
  const [y, m] = hoy.split('-').map(Number);
  const ya = m === 1 ? y - 1 : y;
  const ma = m === 1 ? 12 : m - 1;
  const fin = new Date(Date.UTC(ya, ma, 0)).getUTCDate();
  const mm = String(ma).padStart(2, '0');
  return { desde: `${ya}-${mm}-01`, hasta: `${ya}-${mm}-${String(fin).padStart(2, '0')}` };
}

/** Meses entre dos fechas (`2026-01-01`→`2027-12-31` = 23): el tope del motor es 24 meses. */
export function mesesEntre(desde: string, hasta: string): number {
  return (Number(hasta.slice(0, 4)) - Number(desde.slice(0, 4))) * 12 + Number(hasta.slice(5, 7)) - Number(desde.slice(5, 7));
}

// ── Formulario ────────────────────────────────────────────────────────────────────────────────────────────────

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

/** Estado de la lista de clientes de `GET /informes/clientes` (la comparten la lista y «Nuevo informe»). */
export type ClientesInforme = { tipo: 'cargando' } | { tipo: 'error' } | { tipo: 'ok'; clientes: ClienteInforme[] };

/**
 * Selector de cliente: el mismo combobox de Cliente 360 (`FlitComboboxBuscable`), con la lista de activos filtrada
 * en el navegador: ningún nombre viaja como filtro.
 */
export function ComboCliente({ id, clientes, valor, onElegir, onReintentar, conTodos = false, describedBy, invalido }: {
  id: string; clientes: ClientesInforme; valor: number | null; onElegir: (id: number | null) => void; onReintentar: () => void;
  conTodos?: boolean; describedBy?: string; invalido?: boolean;
}) {
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState('');
  const t = texto.trim().toLocaleLowerCase('es');
  const lista = clientes.tipo === 'ok' ? clientes.clientes : [];
  const estado: EstadoBuscable = clientes.tipo === 'cargando' ? 'cargando' : clientes.tipo === 'error' ? 'error' : 'lista';
  const filtrados = lista.filter((c) => !t || c.nombre.toLocaleLowerCase('es').includes(t));
  const opciones: OpcionBuscable[] = [
    ...(conTodos && !t ? [{ id: 'todos', principal: 'Todos los clientes' }] : []),
    ...filtrados.map((c) => ({
      id: String(c.id),
      principal: c.nombre,
      detalle: c.datosFiscalesCompletos ? null : 'Sin documento o nombre registrados',
    })),
  ];
  const elegido = lista.find((c) => c.id === valor);
  return (
    <div className={invalido ? '[&_button[aria-haspopup]]:border-[color:var(--flit-danger-ink)]' : ''}>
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
        onReintentar={onReintentar}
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

// ── (c) Programaciones: copy de frecuencia, regla y último resultado (UX §18.2 y §18.3) ─────────────────────────

export const FRECUENCIAS_UI: Readonly<Record<FrecuenciaInforme, { etiqueta: string; cubre: string }>> = {
  diaria: { etiqueta: 'Diaria', cubre: 'Cada informe cubre el día anterior.' },
  mensual: { etiqueta: 'Mensual', cubre: 'Cada informe cubre el mes anterior completo.' },
  trimestral: { etiqueta: 'Trimestral', cubre: 'Cada informe cubre el trimestre anterior completo (cortes en enero, abril, julio y octubre).' },
  semestral: { etiqueta: 'Semestral', cubre: 'Cada informe cubre el semestre anterior completo (cortes en enero y julio).' },
  anual: { etiqueta: 'Anual', cubre: 'Cada informe cubre el año anterior completo (corte en enero).' },
};

/** `7` → «7:00 a. m.» (hora en punto de Bogotá). */
export const horaLarga = (h: number): string => `${h % 12 === 0 ? 12 : h % 12}:00 ${h < 12 ? 'a. m.' : 'p. m.'}`;

/** «Día 5 de cada mes, 7:00 a. m.»; con `enFrase`, en minúscula para ir en medio de una frase. */
export function cuandoCorta(f: FrecuenciaInforme, dia: number | null, hora: number, enFrase = false): string {
  const h = horaLarga(hora);
  const t = f === 'diaria' ? `Todos los días, ${h}`
    : f === 'mensual' ? `Día ${dia} de cada mes, ${h}`
      : f === 'trimestral' ? `Día ${dia} de enero, abril, julio y octubre, ${h}`
        : f === 'semestral' ? `Día ${dia} de enero y julio, ${h}`
          : `Día ${dia} de enero de cada año, ${h}`;
  return enFrase ? t[0].toLowerCase() + t.slice(1) : t;
}

export const RESULTADOS_CORTE: Readonly<Record<ResultadoCorteInforme, { chip: string; tone: 'success' | 'neutral' | 'warning' | 'danger'; frase: string }>> = {
  generado: { chip: 'Informe generado', tone: 'success', frase: 'Quedó por revisar.' },
  ya_generado: { chip: 'Ya estaba generado', tone: 'neutral', frase: 'El informe de ese periodo ya existía: no se creó otro.' },
  sin_datos: { chip: 'Sin datos', tone: 'neutral', frase: 'El cliente no tuvo operación en ese periodo: no se generó informe.' },
  cliente_sin_datos_fiscales: { chip: 'Cliente sin datos fiscales', tone: 'warning', frase: 'Falta el documento o el nombre del cliente. Complételos en Clientes.' },
  cliente_no_disponible: { chip: 'Cliente no disponible', tone: 'danger', frase: 'El cliente ya no existe en FLITO. Elimine esta programación.' },
  sin_modelo: { chip: 'Sin modelo válido', tone: 'warning', frase: 'Su modelo se eliminó. Edítela y elija otro para que vuelva a generar.' },
  error_transitorio: { chip: 'No se pudo generar', tone: 'warning', frase: 'Falló por un problema temporal. FLITO lo vuelve a intentar solo.' },
  cortes_omitidos: { chip: 'Cortes sin generar', tone: 'warning', frase: 'FLITO estuvo detenido y no generó algunos cortes. Para esos periodos use «Nuevo informe».' },
};

/**
 * Frecuencia de la programación que generó un informe, deducida de su periodo: el corte cubre siempre un día, un mes,
 * un trimestre, un semestre o un año calendario completos (diseño §4.4). `null` si no encaja (no se adivina).
 * `InformeDetalle.programacion` solo trae el id, y leer la programación registraría un acceso a PII sin necesidad.
 */
export function frecuenciaDelPeriodo({ desde, hasta }: { desde: string; hasta: string }): FrecuenciaInforme | null {
  if (desde === hasta) return 'diaria';
  const [y1, m1, d1] = desde.split('-').map(Number);
  const [y2, m2, d2] = hasta.split('-').map(Number);
  if (d1 !== 1 || d2 !== new Date(Date.UTC(y2, m2, 0)).getUTCDate()) return null;
  const meses = (y2 - y1) * 12 + m2 - m1 + 1;
  if (meses === 1) return 'mensual';
  if (meses === 3 && [1, 4, 7, 10].includes(m1)) return 'trimestral';
  if (meses === 6 && [1, 7].includes(m1)) return 'semestral';
  if (meses === 12 && m1 === 1) return 'anual';
  return null;
}

/** «10:50 a. m.» de un instante ISO, en hora de Bogotá (UTC−5 fijo, el mismo supuesto del API). */
export function horaAmPm(iso: string): string {
  const b = new Date(new Date(iso).getTime() - 5 * 3_600_000);
  const h = b.getUTCHours();
  return `${h % 12 === 0 ? 12 : h % 12}:${String(b.getUTCMinutes()).padStart(2, '0')} ${h < 12 ? 'a. m.' : 'p. m.'}`;
}
