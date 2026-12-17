// «Mis trámites» de la torre pública (Épica #14682, PR3; UX docs/ux/epica-14682-mis-tramites.md §2, §3 y §5).
//
// Rótulos de los soportes, el mapa tipo ↔ ZIP y las etiquetas de estado. Puro: sin React ni red.
// El tipo de ZIP de cada soporte sale de `tipoZipDeSoporteTorreCliente` (shared-types): la misma tabla que usa el API
// para armar el ZIP, así el chip y el ZIP no divergen. Desde el ajuste del 2026-12-17 (Q1 revocada) la factura de venta
// y el recibo de caja también van en el ZIP.
import {
  ESTADOS_FLIT_CERRADOS,
  tipoZipDeSoporteTorreCliente,
  type SoporteTramiteTorreCliente,
  type TipoZipTorreCliente,
  type TramiteTorreCliente,
} from '@operaciones/shared-types';
import type { CifrasZipTorreCliente } from '../../lib/torreClientePublica';
import type { ChipTone } from '../flit/StatusChip';
import { fmt } from './piezas';

export interface DefSoporte {
  /** Rótulo del chip. */
  chip: string;
  /** Con artículo, para el `aria-label` y el toast («Descargar el SOAT de ABC123»). */
  larga: string;
  /** Tipo del ZIP; `null` = un tipo que el web no conoce (solo uno a uno). */
  zip: TipoZipTorreCliente | null;
  /** Orden fijo de los chips (UX §2). */
  orden: number;
}

const def = (origen: string, tipo: string, chip: string, larga: string, orden: number): [string, DefSoporte] =>
  [`${origen}/${tipo}`, { chip, larga, zip: tipoZipDeSoporteTorreCliente(origen, tipo), orden }];

/** UX §3: clave `origen/tipo` del API. */
const DEFS: Readonly<Record<string, DefSoporte>> = Object.fromEntries([
  def('soat', 'factura_soat', 'SOAT', 'el SOAT', 0),
  def('soat', 'factura_venta', 'Factura de venta', 'la factura de venta', 1),
  def('impuesto', 'factura_venta', 'Factura de venta', 'la factura de venta', 1.5),
  def('impuesto', 'recibo_impuesto_sin_marca_agua', 'Liquidación impuesto', 'la liquidación del impuesto', 2),
  def('impuesto', 'recibo_impuesto', 'Pago impuesto', 'el pago del impuesto', 3),
  def('impuesto', 'recibo_caja_impuesto', 'Recibo de caja', 'el recibo de caja del impuesto', 4),
  def('derecho', 'derecho_tramite', 'Derecho de tránsito', 'el recibo del derecho de tránsito', 5),
  def('logistica', 'acta_entrega', 'Acta de entrega', 'el acta de entrega', 6),
]);
/** Defensa: un tipo que el API agregue sin que el web lo conozca se descarga uno a uno con rótulo genérico. */
const DEF_OTRO: DefSoporte = { chip: 'Soporte', larga: 'el soporte', zip: null, orden: 9 };

export const defSoporte = (s: SoporteTramiteTorreCliente): DefSoporte => DEFS[`${s.origen}/${s.tipo}`] ?? DEF_OTRO;

/** Opciones del modal del ZIP, en el orden del copy (UX §5). */
export const OPCIONES_ZIP: readonly { tipo: TipoZipTorreCliente; etiqueta: string }[] = [
  { tipo: 'factura_soat', etiqueta: 'SOAT' },
  { tipo: 'factura_venta_soporte', etiqueta: 'Factura de venta' },
  { tipo: 'liquidacion_impuesto', etiqueta: 'Liquidación del impuesto' },
  { tipo: 'pago_impuesto', etiqueta: 'Pago del impuesto' },
  { tipo: 'recibo_caja_impuesto', etiqueta: 'Recibo de caja' },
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

/** ¿La fila puede ir al ZIP? (≥1 soporte de un tipo conocido: ya todos los soportes públicos tienen tipo de ZIP). */
export const tieneZip = (f: TramiteTorreCliente): boolean => f.soportes.some((s) => defSoporte(s).zip !== null);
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

/**
 * Aviso persistente tras el ZIP con las cifras de las cabeceras (`null` = todo entró: basta el toast). Los trámites que no
 * aportaron nada son `seleccionados − registros` (el API no distingue por qué); `omitidos` son documentos ilegibles.
 */
export function avisoDeZip(seleccionados: number, c: CifrasZipTorreCliente): string | null {
  const faltan = c.registros === null ? 0 : Math.max(0, seleccionados - c.registros);
  const ilegibles = c.omitidos ?? 0;
  if (faltan === 0 && ilegibles === 0) return null;
  const archivos = c.incluidos === null ? '' : ` (${plural(c.incluidos, 'archivo', 'archivos')})`;
  const ilegible = ilegibles === 1 ? 'un documento no se pudo leer y quedó fuera del ZIP' : `${fmt(ilegibles)} documentos no se pudieron leer y quedaron fuera del ZIP`;
  if (faltan > 0 && c.registros !== null) {
    const falta = faltan === 1 ? '1 no se pudo incluir; descárguelo' : `${fmt(faltan)} no se pudieron incluir; descárguelos`;
    return `Incluimos los soportes de ${fmt(c.registros)} de ${fmt(seleccionados)} trámites${archivos}. ${falta} uno por uno desde la lista.${ilegibles > 0 ? ` Además, ${ilegible}.` : ''}`;
  }
  return `El ZIP lleva los soportes de ${plural(c.registros ?? seleccionados, 'trámite', 'trámites')}${archivos}, pero ${ilegible}. Descárguelo uno por uno desde la lista.`;
}
