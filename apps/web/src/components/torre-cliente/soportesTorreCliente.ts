// «Mis trámites» de la torre pública (Épica #14682, PR3; UX docs/ux/epica-14682-mis-tramites.md §2, §3 y §5).
//
// Rótulos de los soportes, el mapa tipo ↔ ZIP y las etiquetas de estado. Puro: sin React ni red.
// Q1 (decisión de David, 2026-12-11): la factura de venta y el recibo de caja solo se descargan uno a uno (fuera del ZIP).
import {
  ESTADOS_FLIT_CERRADOS,
  type SoporteTramiteTorreCliente,
  type TipoZipTorreCliente,
  type TramiteTorreCliente,
} from '@operaciones/shared-types';
import type { ChipTone } from '../flit/StatusChip';
import { fmt } from './piezas';

export interface DefSoporte {
  /** Rótulo del chip. */
  chip: string;
  /** Con artículo, para el `aria-label` y el toast («Descargar el SOAT de ABC123»). */
  larga: string;
  /** Tipo del ZIP; `null` = solo uno a uno. */
  zip: TipoZipTorreCliente | null;
  /** Orden fijo de los chips (UX §2). */
  orden: number;
}

/** UX §3: clave `origen/tipo` del API. */
const DEFS: Readonly<Record<string, DefSoporte>> = {
  'soat/factura_soat': { chip: 'SOAT', larga: 'el SOAT', zip: 'factura_soat', orden: 0 },
  'soat/factura_venta': { chip: 'Factura de venta', larga: 'la factura de venta', zip: null, orden: 1 },
  'impuesto/factura_venta': { chip: 'Factura de venta', larga: 'la factura de venta', zip: null, orden: 1.5 },
  'impuesto/recibo_impuesto_sin_marca_agua': { chip: 'Liquidación impuesto', larga: 'la liquidación del impuesto', zip: 'liquidacion_impuesto', orden: 2 },
  'impuesto/recibo_impuesto': { chip: 'Pago impuesto', larga: 'el pago del impuesto', zip: 'pago_impuesto', orden: 3 },
  'impuesto/recibo_caja_impuesto': { chip: 'Recibo de caja', larga: 'el recibo de caja del impuesto', zip: null, orden: 4 },
  'derecho/derecho_tramite': { chip: 'Derecho de tránsito', larga: 'el recibo del derecho de tránsito', zip: 'derecho_transito', orden: 5 },
  'logistica/acta_entrega': { chip: 'Acta de entrega', larga: 'el acta de entrega', zip: 'logistica_entrega', orden: 6 },
};
/** Defensa: un tipo que el API agregue sin que el web lo conozca se descarga uno a uno con rótulo genérico. */
const DEF_OTRO: DefSoporte = { chip: 'Soporte', larga: 'el soporte', zip: null, orden: 9 };

export const defSoporte = (s: SoporteTramiteTorreCliente): DefSoporte => DEFS[`${s.origen}/${s.tipo}`] ?? DEF_OTRO;

/** Opciones del modal del ZIP, en el orden del copy (UX §5). */
export const OPCIONES_ZIP: readonly { tipo: TipoZipTorreCliente; etiqueta: string }[] = [
  { tipo: 'factura_soat', etiqueta: 'SOAT' },
  { tipo: 'liquidacion_impuesto', etiqueta: 'Liquidación del impuesto' },
  { tipo: 'pago_impuesto', etiqueta: 'Pago del impuesto' },
  { tipo: 'derecho_transito', etiqueta: 'Derecho de tránsito' },
  { tipo: 'logistica_entrega', etiqueta: 'Acta de entrega' },
];

export interface ChipDeFila { s: SoporteTramiteTorreCliente; def: DefSoporte; rotulo: string }

/** Chips de una fila en orden fijo; un rótulo repetido de distinto origen lleva el origen entre paréntesis. */
export function chipsDeFila(f: TramiteTorreCliente): ChipDeFila[] {
  const lista = f.soportes.map((s) => ({ s, def: defSoporte(s) })).sort((a, b) => a.def.orden - b.def.orden);
  return lista.map(({ s, def }) => {
    const repetido = lista.some((o) => o.s !== s && o.def.chip === def.chip && o.s.origen !== s.origen);
    return { s, def, rotulo: repetido ? `${def.chip} (${s.origen === 'soat' ? 'SOAT' : 'impuesto'})` : def.chip };
  });
}

/** ¿La fila puede ir al ZIP? (≥1 soporte con tipo de ZIP). */
export const tieneZip = (f: TramiteTorreCliente): boolean => f.soportes.some((s) => defSoporte(s).zip !== null);
/** ¿La fila tiene algún soporte que solo va uno a uno? (factura de venta, recibo de caja). */
export const tieneUnoAUno = (f: TramiteTorreCliente): boolean => f.soportes.some((s) => s.tipo === 'factura_venta' || s.tipo === 'recibo_caja_impuesto');

/** Cuántos trámites de la selección tienen cada tipo del ZIP (conteos del modal, en cliente). */
export function conteosZip(seleccion: readonly TramiteTorreCliente[]): Record<TipoZipTorreCliente, number> {
  const r = Object.fromEntries(OPCIONES_ZIP.map((o) => [o.tipo, 0])) as Record<TipoZipTorreCliente, number>;
  for (const f of seleccion) {
    const tipos = new Set(f.soportes.map((s) => defSoporte(s).zip).filter((z): z is TipoZipTorreCliente => z !== null));
    tipos.forEach((t) => { r[t] += 1; });
  }
  return r;
}

// ── Estado ────────────────────────────────────────────────────────────────────────────────────────────────

/** Etiquetas con tilde (decisión de David, 2026-12-11). Lo que no esté aquí usa la regla mecánica. */
const ETIQUETAS_ESTADO: Readonly<Record<string, string>> = {
  borrador: 'Borrador',
  radicado: 'Radicado',
  enviado: 'Enviado',
  revision: 'En revisión',
  en_revision: 'En revisión',
  en_validacion: 'En validación',
  subsanacion: 'Subsanación',
  en_tramite: 'En trámite',
  en_proceso: 'En proceso',
  con_novedad: 'Con novedad',
  pendiente: 'Pendiente',
  solicitado: 'Solicitado',
  aprobado: 'Aprobado',
  entregado: 'Entregado',
  rechazado: 'Rechazado',
  anulado: 'Anulado',
  abortado: 'Abortado',
  revocado: 'Revocado',
};

/** Etiqueta legible del `flit_estado`: el mapa; si no está, capitalizar y `_` → espacio. */
export function etiquetaEstado(e: string): string {
  const fija = ETIQUETAS_ESTADO[e];
  if (fija) return fija;
  const t = e.replace(/_/g, ' ').trim();
  return t ? t[0].toUpperCase() + t.slice(1) : e;
}

/** Tono del chip de estado (misma lógica que `colorEstado` de la tabla por estado). */
export function tonoEstado(e: string): ChipTone {
  if (e === 'aprobado') return 'success';
  if (e === 'rechazado') return 'danger';
  if (e === 'anulado' || e === 'abortado' || e === 'revocado') return 'neutral';
  if (e === 'borrador') return 'draft';
  return 'active';
}

const CERRADOS: readonly string[] = ESTADOS_FLIT_CERRADOS;
/** Q2: sin soportes y cerrado no aprobado → «Sin soportes»; el resto (incluido aprobado sin soporte) → «En gestión». */
export const esSinSoportes = (f: TramiteTorreCliente): boolean =>
  f.soportes.length === 0 && f.estado !== null && CERRADOS.includes(f.estado) && f.estado !== 'aprobado';

// ── Copy ──────────────────────────────────────────────────────────────────────────────────────────────────

export const placaDe = (f: TramiteTorreCliente): string => f.placa ?? 'Sin placa';
export const tramiteDe = (f: TramiteTorreCliente): string => f.tipoTramite || 'Sin tipo';
export const plural = (n: number, uno: string, varios: string): string => (n === 1 ? `1 ${uno}` : `${fmt(n)} ${varios}`);
