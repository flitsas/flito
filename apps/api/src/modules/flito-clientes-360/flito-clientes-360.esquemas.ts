// Épica #14911 (ADR-0061) — Validación (Zod `.strict()`) de `/api/flito/clientes-360`. Diseño: docs/diseno/
// epica-14911-clientes-360-informes.md §2.3. Mismas reglas que la torre del cliente (`flito-torre-cliente.public.routes.ts`),
// sin `token`: la ficha es interna (sesión + `exigirFuncion`). Ningún filtro con PII viaja en el query; la placa del
// detalle va SOLO en el body (AGENTS §14). En el path, solo el id opaco `clients.id`.
import { z } from 'zod';
import {
  CORTE_VALOR_MAX_TORRE_CLIENTE, DIMENSIONES_CORTE_TORRE_CLIENTE, ORIGENES_TORRE_CLIENTE, TAMANOS_PAGINA_TORRE_CLIENTE,
  type ConsultaFicha360Body, type DetalleFicha360Body,
} from '@operaciones/shared-types';

/** `YYYY-MM-DD` que además es una fecha real (rechaza `2026-02-30`). */
const FECHA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s));
const camposRango = { desde: FECHA.optional(), hasta: FECHA.optional() };

/** `:clienteId` = `clients.id` (entero positivo). */
export const paramsCliente360Schema = z.object({ clienteId: z.coerce.number().int().positive() });

/** `ConsultaFicha360Body` (= `RangoTorreClienteBody`). El tope de rango (24 meses) y `desde > hasta` los valida el motor. */
export const fichaCliente360BodySchema = z.object(camposRango).strict();

const [TAMANO_A, TAMANO_B, TAMANO_C] = TAMANOS_PAGINA_TORRE_CLIENTE;

/** `DetalleFicha360Body` (= `DetalleTorreClienteBody` sin `token`). */
export const detalleCliente360BodySchema = z.object({
  ...camposRango,
  origen: z.enum(ORIGENES_TORRE_CLIENTE),
  corte: z.object({
    dimension: z.enum(DIMENSIONES_CORTE_TORRE_CLIENTE),
    valor: z.string().max(CORTE_VALOR_MAX_TORRE_CLIENTE).nullable(),
  }).strict().optional(),
  hoy: z.boolean().optional(),
  // Prefijo de 3 a 7 [A-Z0-9] (el mismo validador que la torre del cliente).
  placa: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{3,7}$/).optional(),
  pagina: z.number().int().min(1),
  tamano: z.union([z.literal(TAMANO_A), z.literal(TAMANO_B), z.literal(TAMANO_C)]),
}).strict();

// El esquema y el tipo compartido no pueden divergir: si uno cambia sin el otro, esto deja de compilar.
type Igual<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const _fichaCuadra: Igual<z.infer<typeof fichaCliente360BodySchema>, ConsultaFicha360Body> = true;
const _detalleCuadra: Igual<z.infer<typeof detalleCliente360BodySchema>, DetalleFicha360Body> = true;
void _fichaCuadra; void _detalleCuadra;
