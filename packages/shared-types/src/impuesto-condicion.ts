// Condición del impuesto vehicular (Épica #14713, bloque 1; ADR-0056 §2, §3 y §5; UX
// `docs/ux/epica-14713-no-aplica-verificar.md`, «Tabla de copys final»).
//
// El impuesto no aplica a los vehículos de servicio público ni a las motos de 125 cc o menos. La condición NO se
// persiste: la API la calcula en cada lectura (cola, celda de Gestión de trámites, detalle, envío, compuerta y
// liquidación) con `condicionImpuesto()`, el ÚNICO intérprete de la regla (mismo criterio que
// `normalizarTipoServicio`: sin acceso a la base de datos). La web no la llama: pinta lo que entrega la API.
// La pertenencia de la clase a la lista blanca la resuelve la API en SQL (`EXISTS` sobre
// `flito_impuesto_clases_bajo_cilindraje`) y llega aquí como booleano. No es PII.

import { normalizarTipoServicio } from './vehiculo-placa.js';

export const CONDICIONES_IMPUESTO = ['habilitado', 'no_aplica', 'verificar', 'sin_factura'] as const;
export type CondicionImpuesto = (typeof CONDICIONES_IMPUESTO)[number];

export const MOTIVOS_CONDICION_IMPUESTO = ['servicio_publico', 'bajo_cilindraje', 'cilindraje_sin_dato', 'sin_factura'] as const;
export type MotivoCondicionImpuesto = (typeof MOTIVOS_CONDICION_IMPUESTO)[number];

/** Texto del chip. «Sin factura» y no «Sin factura de venta», por ancho (UX). */
export const CONDICION_IMPUESTO_LABEL: Record<CondicionImpuesto, string> = {
  habilitado: 'Habilitado',
  no_aplica: 'No aplica',
  verificar: 'Verificar',
  sin_factura: 'Sin factura',
};

/** Motivo corto, bajo el chip (columna «Motivo» de la tabla de copys de la UX). Impersonal: sin «tú» ni «usted». */
export const MOTIVO_CONDICION_IMPUESTO_TEXTO: Record<MotivoCondicionImpuesto, string> = {
  servicio_publico: 'Servicio público: no se solicita impuesto',
  bajo_cilindraje: 'Moto ≤125 cc: no se solicita impuesto',
  cilindraje_sin_dato: 'Moto sin cilindraje válido: corregir en FLIT',
  sin_factura: 'Se envía cuando FLIT tenga la factura de venta',
};

/** Tope inclusivo de la regla de motos (decisión 4 de la Épica: «igual o menor a 125»). Sin redondeo: 125,4 no entra. */
export const CILINDRAJE_MAXIMO_NO_APLICA = 125;

const SUFIJO_UNIDAD = /(CC|C\.C\.|CM3)$/;

/**
 * Lee el cilindraje (texto libre de `vehicles.cilindraje`, o de la factura en el bloque 3) como número de cc, o `null`.
 * Limpieza: recorta, mayúsculas, sin espacios y sin el sufijo de unidad (`CC`, `C.C.`, `CM3`). Luego la PRIMERA regla
 * que coincida (ADR-0056 §3):
 *   1. `^\d+$` → entero.
 *   2. `^\d{1,2}([.,]\d{3})+$` → separador de miles: «1.598» → 1598, «12.000» → 12000.
 *   3. `^\d+[.,]\d+$` → decimal: «124.59» y «124,59» → 124.59; «125.000» → 125.
 *   4. Cualquier otro texto → `null`.
 * No redondea.
 */
export function parsearCilindraje(texto: string | number | null | undefined): number | null {
  if (texto == null) return null;
  const t = String(texto).trim().toUpperCase().replace(/\s+/g, '').replace(SUFIJO_UNIDAD, '');
  if (/^\d+$/.test(t)) return Number(t);
  if (/^\d{1,2}([.,]\d{3})+$/.test(t)) return Number(t.replace(/[.,]/g, ''));
  if (/^\d+[.,]\d+$/.test(t)) return Number(t.replace(',', '.'));
  return null;
}

/** Unidad al final, más laxa que `SUFIJO_UNIDAD`: «CC», «C.C», «C.C.», «CC.», «CM3», «CM³». */
const UNIDAD_CILINDRADA = /(C\.?C\.?|CM3|CM³)$/;

/**
 * Cilindrada de la FACTURA de venta y del RUNT/FLIT para compararlas (Épica #14713, decisión 10: la cilindrada
 * conserva el punto decimal, «144.8» y «124.59» no se vuelven 1448 y 12459). Es `parsearCilindraje` más una
 * regla, que va primero:
 *   0. Dos separadores DISTINTOS (`1.598,5` / `1,598.5`) → el último es decimal y el otro de miles: 1598.5.
 *   1-4. Las de `parsearCilindraje` (miles con parte entera de 1–2 dígitos y grupos de 3; si no, decimal).
 * Vacío, sin dígitos o negativo → `null`. No toca `parsearCilindraje`, cuyo espejo SQL
 * (`flito-impuestos.condicion.ts`) tiene test de paridad.
 */
export function parsearCilindrada(texto: string | number | null | undefined): number | null {
  if (texto == null) return null;
  const t = String(texto).trim().toUpperCase().replace(/\s+/g, '').replace(UNIDAD_CILINDRADA, '');
  const dos = /^(\d{1,3})([.,])(\d{3})([.,])(\d+)$/.exec(t);
  if (dos) return dos[2] === dos[4] ? null : Number(`${dos[1]}${dos[3]}.${dos[5]}`);
  return parsearCilindraje(t);
}

export interface DatosCondicionImpuesto {
  /** `vehicles.tipo_servicio` en crudo (texto libre); lo interpreta `normalizarTipoServicio`. */
  tipoServicio: string | null | undefined;
  /** La clase normalizada del vehículo está en `flito_impuesto_clases_bajo_cilindraje` (lo resuelve el SQL). */
  claseEnListaBlanca: boolean;
  /** `vehicles.cilindraje` en crudo; lo interpreta `parsearCilindraje`. */
  cilindraje: string | number | null | undefined;
  /** El trámite tiene `factura_venta_flit_id` (RN-21). */
  tieneFacturaVenta: boolean;
}

export interface ResultadoCondicionImpuesto {
  condicion: CondicionImpuesto;
  /** `null` solo con `habilitado`. */
  motivo: MotivoCondicionImpuesto | null;
}

/**
 * Condición del impuesto, en orden de precedencia (gana la primera que se cumple; UX R5, ADR-0056 §2):
 *   1. Servicio público (cualquier clase)                        → `no_aplica` · `servicio_publico`
 *   2. Clase en la lista blanca y cilindraje entre 1 y 125       → `no_aplica` · `bajo_cilindraje`
 *   3. Clase en la lista blanca y cilindraje ausente, no numérico o < 1 → `verificar` · `cilindraje_sin_dato`
 *   4. Sin factura de venta                                      → `sin_factura` · `sin_factura`
 *   5. Lo demás (incluida una clase de la lista con más de 125 cc) → `habilitado` · `null`
 * Una moto de 110 cc sin factura es «No aplica», no «Sin factura».
 */
export function condicionImpuesto(datos: DatosCondicionImpuesto): ResultadoCondicionImpuesto {
  if (normalizarTipoServicio(datos.tipoServicio) === 'publico') return { condicion: 'no_aplica', motivo: 'servicio_publico' };
  if (datos.claseEnListaBlanca) {
    const cc = parsearCilindraje(datos.cilindraje);
    if (cc == null || cc < 1) return { condicion: 'verificar', motivo: 'cilindraje_sin_dato' };
    if (cc <= CILINDRAJE_MAXIMO_NO_APLICA) return { condicion: 'no_aplica', motivo: 'bajo_cilindraje' };
  }
  if (!datos.tieneFacturaVenta) return { condicion: 'sin_factura', motivo: 'sin_factura' };
  return { condicion: 'habilitado', motivo: null };
}

/** Impuesto (o trámite, en `solicitar-*`) que el envío dejó fuera del lote, con su motivo. `id` es el de la petición. */
export interface ImpuestoExcluido {
  id: string;
  condicion: Exclude<CondicionImpuesto, 'habilitado'>;
  motivo: MotivoCondicionImpuesto;
}

/** Una clase de la lista blanca (`GET /api/flito/impuestos/clases-bajo-cilindraje`). `clase` ya normalizada. */
export interface ClaseBajoCilindraje {
  id: string;
  clase: string;
  /** ISO 8601. */
  creadoEn: string;
}
