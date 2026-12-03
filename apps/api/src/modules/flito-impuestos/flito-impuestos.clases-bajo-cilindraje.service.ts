// FLITO Impuestos — lista blanca de clases de bajo cilindraje (Épica #14713, bloque 1; ADR-0055 §4–§5).
//
// Catálogo global, sin PII: las clases de vehículo a las que aplica la regla de cilindraje del impuesto (≤125 cc →
// «No aplica»; sin cilindraje válido → «Verificar»). Hoy solo `MOTOCICLETA`. Sin caché: el `EXISTS` de la condición
// lee la tabla en cada consulta, así que un alta o una baja rige desde la siguiente lectura.
//
// La clase se guarda NORMALIZADA con `normalizarClaseSql`, la MISMA expresión que usa el `EXISTS`
// (`flito-impuestos.condicion.ts`): lo que se guarda y lo que se compara se escriben igual por construcción. No hay
// normalización en JS a propósito: dos implementaciones divergirían en la primera tilde rara.
//
// La lista puede quedar vacía (decisión 7 del ADR): apaga la regla de motos, no la de servicio público.

import { asc, eq, sql } from 'drizzle-orm';
import type { ClaseBajoCilindraje } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoImpuestoClasesBajoCilindraje as tabla } from '../../db/schema.js';
import { normalizarClaseSql } from './flito-impuestos.condicion.js';

/** La clase ya está en la lista (índice único `flito_impuestos_clases_bc_clase_uq`). → 409. */
export class ClaseDuplicadaError extends Error {
  constructor() { super('La clase ya está en la lista'); this.name = 'ClaseDuplicadaError'; }
}

/** La clase queda vacía al normalizar (CHECK `flito_impuesto_clases_bc_clase_chk`). → 400. */
export class ClaseVaciaError extends Error {
  constructor() { super('La clase queda vacía al normalizarla'); this.name = 'ClaseVaciaError'; }
}

/** No existe una clase con ese id. → 404. */
export class ClaseNoEncontradaError extends Error {
  constructor() { super('La clase no existe'); this.name = 'ClaseNoEncontradaError'; }
}

type Fila = typeof tabla.$inferSelect;

function aDto(f: Fila): ClaseBajoCilindraje {
  return { id: f.id, clase: f.clase, creadoEn: f.createdAt.toISOString() };
}

/** ¿Es la violación del CHECK de clase no vacía? Drizzle puede envolver el error del driver en `cause`. */
function esClaseVacia(e: unknown): boolean {
  for (let x: unknown = e, i = 0; x && typeof x === 'object' && i < 3; x = (x as { cause?: unknown }).cause, i++) {
    const pg = x as { code?: unknown };
    if (pg.code === '23514') return true;
  }
  return false;
}

/** La lista blanca, ordenada por clase. */
export async function listarClases(): Promise<ClaseBajoCilindraje[]> {
  const filas = await db.select().from(tabla).orderBy(asc(tabla.clase));
  return filas.map(aDto);
}

/**
 * Alta de una clase. Normaliza en SQL. `ON CONFLICT DO NOTHING` y no capturar el 23505: un duplicado (también en
 * carrera) no devuelve fila y se traduce a `ClaseDuplicadaError` sin abortar nada.
 */
export async function agregarClase(clase: string, usuarioId: number | null): Promise<ClaseBajoCilindraje> {
  let filas: Fila[];
  try {
    filas = await db.insert(tabla)
      .values({ clase: normalizarClaseSql(sql`${clase}::text`), creadoPorId: usuarioId })
      .onConflictDoNothing({ target: tabla.clase })
      .returning();
  } catch (e) {
    if (esClaseVacia(e)) throw new ClaseVaciaError();
    throw e;
  }
  if (filas.length === 0) throw new ClaseDuplicadaError();
  return aDto(filas[0]);
}

/** Baja de una clase. Devuelve la clase borrada (para la auditoría). */
export async function eliminarClase(id: string): Promise<ClaseBajoCilindraje> {
  const [borrada] = await db.delete(tabla).where(eq(tabla.id, id)).returning();
  if (!borrada) throw new ClaseNoEncontradaError();
  return aDto(borrada);
}
