// Épica #14712 (bloques 3–5) — validación Zod de las rutas de configuración, bandeja, registro y reenvío. Vive aparte
// de `routes.ts` para que los tests de validación la ejerciten sin HTTP. Los mensajes son los del UX (§3.4) para que
// la pantalla pueda mostrarlos tal cual; el CHECK de la 0345 repite las reglas estructurales en BD.
import { z } from 'zod';
import { isValidEmail } from '../../services/email.js';
import {
  EMPAQUETADOS_ENVIO_SOPORTES, ESTADOS_CONFIG_ENVIO_SOPORTES, LIMITES_BANDEJA_ENVIO_SOPORTES, LIMITES_ENVIO_SOPORTES,
  MAX_LONGITUD_ASUNTO_ENVIO_SOPORTES, ORIGENES_DESTINATARIO_ENVIO, SEGMENTOS_BANDEJA_ENVIO_SOPORTES, TIPOS_SOPORTE_ENVIO,
  VARIABLES_ASUNTO_ENVIO_SOPORTES,
} from '@operaciones/shared-types';

const uuid = z.string().uuid();
const correo = z.string().trim().toLowerCase().email('no es un correo válido').max(254);
const correosLibres = z.array(correo).max(LIMITES_ENVIO_SOPORTES.maxCorreosLibresPorRol,
  `Máximo ${LIMITES_ENVIO_SOPORTES.maxCorreosLibresPorRol} correos`);
const sinRepetidos = <T>(xs: readonly T[]): boolean => new Set(xs).size === xs.length;

/**
 * Variables `{…}` del asunto que no son una de las cuatro admitidas con UNA llave (`{placa}`, `{tramite}`,
 * `{compania}`, `{tipoTramite}`). Se rechazan las desconocidas, las mal cerradas y la forma antigua `{{placa}}`
 * (el motor aún la entiende, pero una plantilla nueva se guarda en la sintaxis de la maqueta).
 */
export function variablesAsuntoDesconocidas(plantilla: string): string[] {
  const validas = new Set<string>(VARIABLES_ASUNTO_ENVIO_SOPORTES);
  const desconocidas: string[] = [];
  // Sin espacios dentro: `renderAsunto` reemplaza el literal exacto `{placa}`.
  for (const m of plantilla.matchAll(/\{\{?([^{}]*)\}?\}/g)) {
    const unaLlave = !m[0].startsWith('{{') && !m[0].endsWith('}}');
    if (!unaLlave || !validas.has(m[1])) desconocidas.push(m[0]);
  }
  return desconocidas;
}

/** `{placa}, {tramite}, {compania} o {tipoTramite}`: la lista para el mensaje de error. */
const VARIABLES_CON_LLAVES = VARIABLES_ASUNTO_ENVIO_SOPORTES.map((x) => `{${x}}`);
const LISTA_VARIABLES_ASUNTO = `${VARIABLES_CON_LLAVES.slice(0, -1).join(', ')} o ${VARIABLES_CON_LLAVES.at(-1)}`;

export const companiaIdParam = z.coerce.number().int().positive();
export const tramiteIdParam = uuid;

type OrigenDestinatarioEnvio = (typeof ORIGENES_DESTINATARIO_ENVIO)[number];

const codigoOrganismo = z.string().trim().min(1).max(5);
const organismosCodigos = z.array(codigoOrganismo)
  .max(LIMITES_ENVIO_SOPORTES.maxOrganismosPorProgramacion,
    `Máximo ${LIMITES_ENVIO_SOPORTES.maxOrganismosPorProgramacion} organismos.`)
  .refine(sinRepetidos, 'Hay organismos repetidos.')
  .optional();

const camposProgramacion = {
  tiposSoporte: z.array(z.enum(TIPOS_SOPORTE_ENVIO)).min(1, 'Elige al menos un soporte.').max(TIPOS_SOPORTE_ENVIO.length)
    .refine(sinRepetidos, 'Hay soportes repetidos.'),
  horas: z.array(z.number().int().min(0).max(23)).min(1, 'Elige al menos una hora.').max(24)
    .refine(sinRepetidos, 'Hay horas repetidas.'),
  paraOrigenes: z.array(z.enum(ORIGENES_DESTINATARIO_ENVIO))
    .min(1, 'Elige al menos un destinatario en Para: el correo del trámite, los de la compañía, un organismo u otro correo.')
    .refine(sinRepetidos, 'Hay orígenes repetidos en Para.'),
  ccOrigenes: z.array(z.enum(ORIGENES_DESTINATARIO_ENVIO)).refine(sinRepetidos, 'Hay orígenes repetidos en CC.'),
  paraLibres: correosLibres,
  ccLibres: correosLibres,
  organismosCodigos,
  nombre: z.string().trim().max(LIMITES_ENVIO_SOPORTES.maxNombreProgramacion).nullable().optional(),
  asuntoPlantilla: z.string().trim().min(1, 'Escribe el asunto.').max(MAX_LONGITUD_ASUNTO_ENVIO_SOPORTES)
    .refine((s) => !/[\r\n]/.test(s), 'El asunto va en una sola línea.'),
  usuarioPruebaId: z.number().int().positive().nullable(),
  empaquetadoManualDefecto: z.enum(EMPAQUETADOS_ENVIO_SOPORTES).optional(),
  estado: z.enum(ESTADOS_CONFIG_ENVIO_SOPORTES).optional(),
};

function refinarProgramacion(
  b: {
    paraOrigenes: OrigenDestinatarioEnvio[];
    ccOrigenes: OrigenDestinatarioEnvio[];
    paraLibres: string[];
    ccLibres: string[];
    organismosCodigos?: string[];
    asuntoPlantilla: string;
    estado?: string;
    usuarioPruebaId: number | null;
  },
  ctx: z.RefinementCtx,
): void {
  // libre puede ir en Para y CC; comprador/compania/organismo no.
  const enAmbos = b.paraOrigenes.filter((o) => o !== 'libre' && b.ccOrigenes.includes(o));
  if (enAmbos.length > 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom, path: ['ccOrigenes'],
      message: 'Cada origen (salvo otros correos) va en Para o en CC, no en los dos.',
    });
  }
  for (const c of new Set(b.paraLibres.filter((x) => b.ccLibres.includes(x)))) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['ccLibres'], message: `«${c}» está en Para y en CC. Déjalo solo en uno.` });
  }
  if (b.paraOrigenes.includes('libre') !== (b.paraLibres.length > 0)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['paraLibres'], message: 'Escribe los otros correos en Para o quita ese origen.' });
  }
  if (b.ccOrigenes.includes('libre') !== (b.ccLibres.length > 0)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['ccLibres'], message: 'Escribe los otros correos en CC o quita ese origen.' });
  }
  const quiereOt = b.paraOrigenes.includes('organismo') || b.ccOrigenes.includes('organismo');
  const ots = b.organismosCodigos ?? [];
  if (quiereOt !== (ots.length > 0)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom, path: ['organismosCodigos'],
      message: quiereOt
        ? 'Elige al menos un organismo de tránsito o quita ese origen.'
        : 'Quita los organismos o marca el origen organismo en Para o CC.',
    });
  }
  for (const v of variablesAsuntoDesconocidas(b.asuntoPlantilla)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom, path: ['asuntoPlantilla'],
      message: `${v} no es una variable válida del asunto. Usa ${LISTA_VARIABLES_ASUNTO}.`,
    });
  }
  if (b.estado === 'en_prueba' && b.usuarioPruebaId == null) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['usuarioPruebaId'], message: 'Para dejarla en prueba, elige el usuario de prueba.' });
  }
}

export const bodyGuardarConfig = z.object({
  versionBaseId: uuid.nullable(),
  ...camposProgramacion,
}).strict().superRefine(refinarProgramacion);
export type BodyGuardarConfig = z.infer<typeof bodyGuardarConfig>;

/** POST /config/:companiaId/programaciones — alta de línea (bloque B implementa el servicio). */
export const bodyCrearProgramacion = z.object(camposProgramacion).strict().superRefine(refinarProgramacion);
export type BodyCrearProgramacion = z.infer<typeof bodyCrearProgramacion>;

export const bodyCambiarEstado = z.object({
  versionBaseId: uuid,
  estado: z.enum(ESTADOS_CONFIG_ENVIO_SOPORTES),
}).strict();

/** Body de «Eliminar programación»: la abierta sobre la que se decidió (409 si la línea ya tiene otra). */
export const bodyEliminarProgramacion = z.object({
  versionBaseId: uuid,
}).strict();

export const queryHistorial = z.object({
  limite: z.coerce.number().int().min(1).max(100).optional(),
  /** Bug #15200: filtrar historial por línea de programación. */
  lineaId: uuid.optional(),
}).strict();

export const configIdParam = uuid;

export const bodyCorreosCompania = z.object({
  correos: z.array(correo).max(LIMITES_ENVIO_SOPORTES.maxCorreosCompania,
    `Máximo ${LIMITES_ENVIO_SOPORTES.maxCorreosCompania} correos de la compañía.`),
}).strict();

export const bodyBuscarBandeja = z.object({
  companiaId: z.number().int().positive().optional(),
  segmento: z.enum(SEGMENTOS_BANDEJA_ENVIO_SOPORTES).optional(),
  tipoFalta: z.enum(TIPOS_SOPORTE_ENVIO).optional(),
  texto: z.string().trim().max(LIMITES_BANDEJA_ENVIO_SOPORTES.maxTexto).optional(),
  ultimoEnvioDesde: z.string().datetime({ offset: true }).optional(),
  pagina: z.number().int().min(1).max(10_000).default(1),
  tamano: z.number().int().min(1).max(LIMITES_BANDEJA_ENVIO_SOPORTES.tamanoMax)
    .default(LIMITES_BANDEJA_ENVIO_SOPORTES.tamanoDefecto),
}).strict();
export type BodyBuscarBandeja = z.infer<typeof bodyBuscarBandeja>;

const tiposSoporteBody = z.array(z.enum(TIPOS_SOPORTE_ENVIO)).min(1, 'Elige al menos un soporte.')
  .max(TIPOS_SOPORTE_ENVIO.length).refine(sinRepetidos, 'Hay soportes repetidos.');
const correosDestino = z.array(correo).max(LIMITES_ENVIO_SOPORTES.maxCorreosLibresPorRol);

export const bodyProbar = z.object({
  companiaId: z.number().int().positive(),
  tramiteId: uuid,
  tiposSoporte: tiposSoporteBody.optional(),
}).strict();

export const bodyEnviar = z.object({
  companiaId: z.number().int().positive(),
  tramiteIds: z.array(uuid).min(1).max(LIMITES_ENVIO_SOPORTES.maxTramitesPorEnvioManual),
  tiposSoporte: tiposSoporteBody,
  para: correosDestino.optional(),
  cc: correosDestino.optional(),
  empaquetado: z.enum(EMPAQUETADOS_ENVIO_SOPORTES).optional(),
}).strict().superRefine((b, ctx) => {
  for (const c of new Set((b.para ?? []).filter((x) => (b.cc ?? []).includes(x)))) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['cc'], message: `«${c}» está en Para y en CC. Déjalo solo en uno.` });
  }
});

export const bodyReenviar = z.object({
  tramiteId: uuid,
  tiposSoporte: tiposSoporteBody.optional(),
  para: correosDestino.optional(),
  cc: correosDestino.optional(),
}).strict().superRefine((b, ctx) => {
  for (const c of new Set((b.para ?? []).filter((x) => (b.cc ?? []).includes(x)))) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['cc'], message: `«${c}» está en Para y en CC. Déjalo solo en uno.` });
  }
});

/** PUT /ajustes: interruptor y remitente globales del motor. Remitente vacío o `null` = sin remitente (no sale nada). */
export const bodyAjustesMotor = z.object({
  habilitado: z.boolean({ message: 'indique si el envío está encendido o apagado' }),
  remitente: z.string({ message: 'el remitente debe ser un correo o estar vacío' }).trim()
    .max(254, 'el remitente admite como máximo 254 caracteres')
    .refine((v) => v === '' || isValidEmail(v), 'el remitente no es un correo válido')
    .transform((v) => (v === '' ? null : v))
    .nullable(),
}).strict();
