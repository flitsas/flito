// Épica #14911 (ADR-0061, PR b) — Validación (Zod `.strict()`) de `/api/flito/informes`. Diseño: docs/diseno/
// epica-14911-clientes-360-informes.md §3.4 y §3.8. Espejo exacto de los cuerpos de `@operaciones/shared-types`
// (`flito-informes.ts`): si uno cambia sin el otro, el bloque `Igual<…>` del final deja de compilar.
// Ley 1581 (AGENTS §14): ningún filtro viaja en el query; `buscar` lleva los filtros en el body. En el path, solo ids
// opacos (`uuid`).
//
// (c), §4.2: los correos viajan SOLO en el body (nunca en path ni query). Se normalizan (trim + minúsculas), se validan
// con `isValidEmail` de `services/email.ts` (≤ 254) y sin repetidos; lo que está en `para` sale de `cc`. Es obligatorio:
// `sendEmail` descarta en silencio las direcciones inválidas, así que lo que no pasa aquí nunca llega al outbox.
import { z } from 'zod';
import {
  ASUNTO_INFORME_MAX, CORREO_INFORME_MAX, CUERPO_INFORME_MAX, DESTINATARIOS_INFORME_MAX, DIA_DEL_MES_INFORME_MAX,
  ESTADOS_INFORME, FRECUENCIAS_INFORME, HALLAZGOS_INFORME_MAX, INDICADORES_INFORME, NOMBRE_MODELO_INFORME_MAX,
  SECCIONES_INFORME, TAMANOS_PAGINA_INFORMES,
  type ActualizarProgramacionInformeBody, type BuscarInformesBody, type BuscarProgramacionesBody,
  type CuerpoModeloInforme, type CuerpoProgramacionInforme, type EditarHallazgosBody, type EnviarInformeBody,
  type GenerarInformeBody,
} from '@operaciones/shared-types';
import { isValidEmail } from '../../services/email.js';

/** `YYYY-MM-DD` que además es una fecha real (rechaza `2026-02-30`). Mismo validador que la ficha Cliente 360. */
const FECHA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s));

/** Lista sin repetidos. */
const sinRepetir = <T>(xs: readonly T[]): boolean => new Set(xs).size === xs.length;

/** `:id` de un modelo o de un informe (uuid opaco). */
export const paramsIdSchema = z.object({ id: z.string().uuid() }).strict();

/** `CuerpoModeloInforme` (`POST /modelos` y `PUT /modelos/:id`). */
export const cuerpoModeloInformeSchema = z.object({
  nombre: z.string().trim().min(1).max(NOMBRE_MODELO_INFORME_MAX),
  secciones: z.array(z.enum(SECCIONES_INFORME)).min(1).max(SECCIONES_INFORME.length).refine(sinRepetir, 'Secciones repetidas.'),
  indicadores: z.array(z.enum(INDICADORES_INFORME)).max(INDICADORES_INFORME.length).refine(sinRepetir, 'Indicadores repetidos.'),
  requiereRevision: z.boolean(),
  permiteProgramacion: z.boolean(),
}).strict()
  // D-b8: con la sección «Indicadores clave», al menos un indicador. Sin ella, el servicio guarda los indicadores vacíos.
  .refine((m) => !m.secciones.includes('kpis') || m.indicadores.length >= 1, {
    message: 'La sección de indicadores necesita al menos un indicador.', path: ['indicadores'],
  });

const [TAMANO_A, TAMANO_B, TAMANO_C] = TAMANOS_PAGINA_INFORMES;

/** `BuscarInformesBody` (`POST /informes/buscar`). */
export const buscarInformesBodySchema = z.object({
  companiaId: z.number().int().positive().optional(),
  estado: z.enum(ESTADOS_INFORME).optional(),
  modeloId: z.string().uuid().optional(),
  desde: FECHA.optional(),
  hasta: FECHA.optional(),
  pagina: z.number().int().min(1),
  tamano: z.union([z.literal(TAMANO_A), z.literal(TAMANO_B), z.literal(TAMANO_C)]),
}).strict().refine((b) => !b.desde || !b.hasta || b.desde <= b.hasta, { message: 'desde > hasta', path: ['desde'] });

/** `GenerarInformeBody` (`POST /informes`). El tope de rango (24 meses) lo valida el motor de la torre del cliente. */
export const generarInformeBodySchema = z.object({
  companiaId: z.number().int().positive(),
  modeloId: z.string().uuid(),
  desde: FECHA,
  hasta: FECHA,
}).strict().refine((b) => b.desde <= b.hasta, { message: 'desde > hasta', path: ['desde'] });

/** `EditarHallazgosBody` (`PUT /informes/:id/hallazgos`): control optimista por `version`. */
export const editarHallazgosBodySchema = z.object({
  version: z.number().int().min(1),
  hallazgos: z.string().max(HALLAZGOS_INFORME_MAX),
}).strict();

// ── (c) Envío y programaciones ──────────────────────────────────────────────────────────────────────────────────

/** Lista de correos normalizados (trim + minúsculas), válidos, ≤ 254 y sin repetidos, con `min..max` elementos. */
export const correos = (min: number, max: number) => z.array(
  z.string().trim().toLowerCase().min(1).max(CORREO_INFORME_MAX).refine(isValidEmail, 'Correo inválido.'),
).min(min).max(max).refine(sinRepetir, 'Correos repetidos.');

/** Asunto 1..200 sin CR/LF (cabecera de correo: sin inyección de cabeceras). */
const ASUNTO = z.string().trim().min(1).max(ASUNTO_INFORME_MAX).refine((s) => !/[\r\n]/.test(s), 'El asunto no admite saltos de línea.');
/** Cuerpo en texto plano 1..5000 (el servidor lo escapa a HTML). */
const CUERPO = z.string().trim().min(1).max(CUERPO_INFORME_MAX);

/** Lo que está en `para` sale de `cc` (sin avisar: es el mismo destinatario). */
const sinCcRepetidoEnPara = <T extends { para: string[]; cc: string[] }>(b: T): T =>
  ({ ...b, cc: b.cc.filter((c) => !b.para.includes(c)) });

/** `EnviarInformeBody` (`POST /informes/:id/enviar`). `cc` omitido = vacío. */
export const enviarInformeBodySchema = z.object({
  version: z.number().int().min(1),
  para: correos(1, DESTINATARIOS_INFORME_MAX),
  cc: correos(0, DESTINATARIOS_INFORME_MAX).default([]),
  asunto: ASUNTO,
  cuerpo: CUERPO,
}).strict().transform(sinCcRepetidoEnPara);

const programacionBase = z.object({
  companiaId: z.number().int().positive(),
  modeloId: z.string().uuid(),
  frecuencia: z.enum(FRECUENCIAS_INFORME),
  diaDelMes: z.number().int().min(1).max(DIA_DEL_MES_INFORME_MAX).nullable(),
  hora: z.number().int().min(0).max(23),
  activa: z.boolean(),
  para: correos(1, DESTINATARIOS_INFORME_MAX),
  cc: correos(0, DESTINATARIOS_INFORME_MAX).default([]),
  asunto: ASUNTO,
  cuerpo: CUERPO,
}).strict();

/** `diaDelMes` null ⇔ `diaria` (espejo de `ck_flito_informe_programaciones_dia`). */
const diaCuadra = (b: { frecuencia: string; diaDelMes: number | null }): boolean =>
  (b.frecuencia === 'diaria') === (b.diaDelMes === null);
const DIA_MSG = { message: 'El día del mes va vacío solo en la frecuencia diaria.', path: ['diaDelMes'] };

/** `CuerpoProgramacionInforme` (`POST /programaciones`). */
export const cuerpoProgramacionSchema = programacionBase.refine(diaCuadra, DIA_MSG).transform(sinCcRepetidoEnPara);

/** `ActualizarProgramacionInformeBody` (`PUT /programaciones/:id`): sin `companiaId` (la compañía no cambia). */
export const actualizarProgramacionSchema = programacionBase.omit({ companiaId: true }).strict()
  .refine(diaCuadra, DIA_MSG).transform(sinCcRepetidoEnPara);

/** `BuscarProgramacionesBody` (`POST /programaciones/buscar`). */
export const buscarProgramacionesBodySchema = z.object({
  companiaId: z.number().int().positive().optional(),
  modeloId: z.string().uuid().optional(),
  activa: z.boolean().optional(),
  pagina: z.number().int().min(1),
  tamano: z.union([z.literal(TAMANO_A), z.literal(TAMANO_B), z.literal(TAMANO_C)]),
}).strict();

// El esquema y el tipo compartido no pueden divergir: si uno cambia sin el otro, esto deja de compilar.
type Igual<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const _modeloCuadra: Igual<z.infer<typeof cuerpoModeloInformeSchema>, CuerpoModeloInforme> = true;
const _buscarCuadra: Igual<z.infer<typeof buscarInformesBodySchema>, BuscarInformesBody> = true;
const _generarCuadra: Igual<z.infer<typeof generarInformeBodySchema>, GenerarInformeBody> = true;
const _hallazgosCuadra: Igual<z.infer<typeof editarHallazgosBodySchema>, EditarHallazgosBody> = true;
void _modeloCuadra; void _buscarCuadra; void _generarCuadra; void _hallazgosCuadra;
const _enviarCuadra: Igual<z.infer<typeof enviarInformeBodySchema>, EnviarInformeBody> = true;
const _programacionCuadra: Igual<z.infer<typeof cuerpoProgramacionSchema>, CuerpoProgramacionInforme> = true;
const _actualizarCuadra: Igual<z.infer<typeof actualizarProgramacionSchema>, ActualizarProgramacionInformeBody> = true;
const _buscarProgCuadra: Igual<z.infer<typeof buscarProgramacionesBodySchema>, BuscarProgramacionesBody> = true;
void _enviarCuadra; void _programacionCuadra; void _actualizarCuadra; void _buscarProgCuadra;
