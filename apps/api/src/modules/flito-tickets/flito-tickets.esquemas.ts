// Entrada de los tickets de soporte (Épica #15202), por la consola, por «Pedir soporte» y por la API de sistemas. Los mensajes
// nunca repiten lo recibido: son datos de quien reporta.
import { z } from 'zod';
import {
  TICKET_ALCANCE, TICKET_DETALLE_MAX, TICKET_DETALLE_MIN, TICKET_ESTADO, TICKET_EVENTOS_DEFECTO, TICKET_EVENTOS_MAX,
  TICKET_MODULO_ESTADO, TICKET_MOTIVO_ESPERA_MANUAL, TICKET_NOMBRE_MODULO_MAX, TICKET_PAGINA_DEFECTO, TICKET_PAGINA_MAX, TICKET_REFERENCIA_TIPO,
  TICKET_REFERENCIAS_MAX, TICKET_TEXTO_MAX, TICKET_TITULO_MAX, TICKET_TITULO_MIN,
} from '@operaciones/shared-types';

const INT_MAX = 2_147_483_647;
const SMALLINT_MAX = 32_767;

const id = z.uuid({ error: 'El identificador no es válido.' });
const entero = z.number().int().positive().max(INT_MAX);
const version = entero;

/** Varias líneas. PostgreSQL no admite el carácter nulo. */
const texto = (min: number, max: number) => z.string().trim()
  .min(min, min === 1 ? 'Es obligatorio.' : `Escriba al menos ${min} caracteres.`)
  .max(max, `Admite hasta ${max} caracteres.`)
  .refine((v) => !v.includes('\0'), 'Tiene un carácter no permitido.');
/** Una sola línea: saltos y espacios repetidos se colapsan. */
const linea = (min: number, max: number) => z.string().transform((v) => v.replace(/\s+/g, ' ')).pipe(texto(min, max));
/** Debe tener alguna letra o número: de aquí sale un código o una clave. */
const nombre = linea(1, 80).refine((v) => /[\p{L}\p{N}]/u.test(v), 'Escriba un nombre con letras o números.');
const correo = z.string().trim().toLowerCase().max(254, 'Admite hasta 254 caracteres.').pipe(z.email('El correo no es válido.'));
const codigo = z.string().trim().regex(/^[a-z0-9][a-z0-9_]*$/, 'El código no es válido.').max(40);
const lista = <T extends z.ZodType>(de: T) => z.array(de).max(50, 'Admite hasta 50 valores.');

/** Acotada: PostgreSQL rechaza el año 0 y los de cinco cifras. */
const fecha = z.iso.datetime({ offset: true, error: 'La fecha no es válida.' })
  .refine((v) => new Date(v) >= new Date('2000-01-01') && new Date(v) < new Date('2100-01-01'), 'La fecha no es válida.');

const pagina = z.number().int().positive().max(100_000).default(1);
const tamano = z.number().int().positive().max(TICKET_PAGINA_MAX).default(TICKET_PAGINA_DEFECTO);
const conAlgo = (o: object) => Object.values(o).some((v) => v !== undefined);
const SIN_CAMBIOS = 'Envíe al menos un cambio.';

const referencias = z.array(z.strictObject({ tipo: z.enum(TICKET_REFERENCIA_TIPO), valor: linea(1, 60) }))
  .max(TICKET_REFERENCIAS_MAX, `Admite hasta ${TICKET_REFERENCIAS_MAX} referencias.`)
  .transform((rs) => [...new Map(rs.map((r) => [`${r.tipo}:${r.valor}`, r])).values()]);

// ── Parámetros y consultas ───────────────────────────────────────────────────────────────────────────────────────────
export const paramsId = z.object({ id });
export const paramsNumero = z.object({ numero: z.coerce.number().int().positive().max(INT_MAX) });
export const paramsAdjunto = z.object({ id, adjuntoId: id });
export const paramsPrioridad = z.object({ codigo });
export const queryEventos = z.object({
  despues: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0),
  limite: z.coerce.number().int().positive().max(TICKET_EVENTOS_MAX).default(TICKET_EVENTOS_DEFECTO),
});
export const querySistema = z.object({ sistemaId: id });
export const queryModulos = z.object({
  sistemaId: id.optional(),
  estado: z.enum(TICKET_MODULO_ESTADO).optional(),
  pagina: z.coerce.number().pipe(z.number().int().positive().max(100_000)).default(1),
  tamano: z.coerce.number().pipe(z.number().int().positive().max(TICKET_PAGINA_MAX)).default(TICKET_PAGINA_DEFECTO),
});

// ── Consola ──────────────────────────────────────────────────────────────────────────────────────────────────────────
export const claveIdempotencia = z.string({ error: 'La clave no es válida.' }).trim()
  .min(8, 'La clave no es válida.').max(80, 'La clave no es válida.').regex(/^[A-Za-z0-9_-]+$/, 'La clave no es válida.');
const telefono = z.string().trim().regex(/^[0-9+() -]{7,20}$/, 'El teléfono no es válido.').optional();
/** Lo que cuenta quien reporta, igual en los tres canales. */
const contenido = {
  titulo: linea(TICKET_TITULO_MIN, TICKET_TITULO_MAX),
  detalle: texto(TICKET_DETALLE_MIN, TICKET_DETALLE_MAX),
  modulo: linea(1, TICKET_NOMBRE_MODULO_MAX).optional(),
  submodulo: linea(1, TICKET_NOMBRE_MODULO_MAX).optional(),
};
const reportante = z.strictObject({ nombre: linea(1, 120), correo, telefono });
const conSuModulo = (b: { modulo?: string; submodulo?: string }) => b.submodulo === undefined || b.modulo !== undefined;
const FALTA_MODULO = { path: ['modulo'], error: 'Indique también el módulo.' };

export const crearTicketSchema = z.strictObject({
  claveIdempotencia,
  sistemaId: id,
  ...contenido,
  reportante,
  tipoId: id.optional(),
  areaId: id.optional(),
  prioridad: codigo.optional(),
  asignableId: id.optional(),
  companiaId: entero.optional(),
  referencias: referencias.optional(),
}).refine(conSuModulo, FALTA_MODULO);

/** «Pedir soporte». Quién es y de qué compañía salen de la sesión: no se admiten en el cuerpo. */
export const crearSolicitudSchema = z.strictObject({ claveIdempotencia, ...contenido, correo: correo.optional(), telefono })
  .refine(conSuModulo, FALTA_MODULO);

// ── API de sistemas ──────────────────────────────────────────────────────────────────────────────────────────────────
/** `tipo` admite cualquier texto: uno que no esté en el catálogo entra con un aviso. Un `clienteNit` sin compañía se ignora. */
export const crearTicketSistemaSchema = z.strictObject({
  sistema: z.string().trim().min(1).max(40).optional(),
  ...contenido,
  reportante,
  tipo: linea(1, 80).optional(),
  clienteNit: z.string().trim().max(20, 'Admite hasta 20 caracteres.').optional(),
  referencias: referencias.optional(),
}).refine(conSuModulo, FALTA_MODULO);

export const buscarTicketsSchema = z.strictObject({
  texto: linea(1, 100).optional(),
  estados: z.array(z.enum(TICKET_ESTADO)).min(1).max(TICKET_ESTADO.length).optional(),
  responsable: z.union([z.enum(['sin_asignar', 'mios']), z.strictObject({ asignableId: id })]).optional(),
  sistemaIds: lista(id).optional(),
  moduloIds: lista(id).optional(),
  areaIds: lista(id).optional(),
  tipoIds: lista(id).optional(),
  prioridades: lista(codigo).optional(),
  resueltosDesde: fecha.optional(),
  pagina,
  tamano,
});
export const buscarCompaniasSchema = z.strictObject({ texto: linea(2, 100) });
export type BusquedaTickets = z.output<typeof buscarTicketsSchema>;

// ── Gestión ──────────────────────────────────────────────────────────────────────────────────────────────────────────
export const estadoSchema = z.discriminatedUnion('estado', [
  z.strictObject({ version, estado: z.literal('en_gestion') }),
  z.strictObject({ version, estado: z.literal('en_espera'), motivoEspera: z.enum(TICKET_MOTIVO_ESPERA_MANUAL, 'Elija el motivo de la espera.') }),
], { error: 'Elija «En gestión» o «En espera».' });

export const clasificarSchema = z.strictObject({
  version,
  moduloId: id.nullable().optional(),
  submoduloId: id.nullable().optional(),
  tipoId: id.nullable().optional(),
  areaId: id.nullable().optional(),
  prioridad: codigo.optional(),
  companiaId: entero.nullable().optional(),
  referencias: referencias.optional(),
}).refine(({ version: _v, ...cambios }) => conAlgo(cambios), SIN_CAMBIOS);

const mensaje = texto(1, TICKET_TEXTO_MAX).optional();
export const asignarSchema = z.union([
  z.strictObject({ version, asignableId: id, mensaje }),
  z.strictObject({ version, aMi: z.literal(true), mensaje }),
], { error: 'Indique a quién se asigna.' });
export const notaSchema = z.strictObject({ nota: texto(1, TICKET_TEXTO_MAX) });
export const responderSchema = z.strictObject({ version, mensajePublico: texto(1, TICKET_TEXTO_MAX), avisarCliente: z.boolean().optional() });
/** Los mismos límites que `responderSchema` y `resolverSchema`. */
export const vistaCorreoSchema = z.strictObject({ plantilla: z.enum(['avance', 'resuelto']), mensajePublico: texto(1, TICKET_TEXTO_MAX) });
export const resolverSchema = z.strictObject({
  version, mensajePublico: texto(1, TICKET_TEXTO_MAX), notaInterna: texto(1, TICKET_TEXTO_MAX).optional(),
});
export const reabrirSchema = z.strictObject({ version, motivo: texto(1, TICKET_TEXTO_MAX) });

// ── Configuración ────────────────────────────────────────────────────────────────────────────────────────────────────
export const crearCatalogoSchema = z.strictObject({ nombre });
export const editarCatalogoSchema = z.strictObject({
  nombre: nombre.optional(), orden: z.number().int().min(0).max(SMALLINT_MAX).optional(), activo: z.boolean().optional(),
}).refine(conAlgo, SIN_CAMBIOS);
export const editarPrioridadSchema = z.strictObject({
  nombre: nombre.optional(),
  horasAns: z.number().int().positive('Debe ser mayor que cero.').max(1000, 'Admite hasta 1000 horas.').optional(),
  porDefecto: z.literal(true, 'Para cambiarla, marque otra prioridad como la de por defecto.').optional(),
  activa: z.boolean().optional(),
}).refine(conAlgo, SIN_CAMBIOS);
export const editarModuloSchema = z.strictObject({
  nombre: nombre.optional(), estado: z.enum(TICKET_MODULO_ESTADO).optional(),
}).refine(conAlgo, SIN_CAMBIOS);
export const fusionarModuloSchema = z.strictObject({ destinoId: id });
export const reglaAreaSchema = z.strictObject({ sistemaId: id, moduloId: id.nullable(), areaId: id });

const nombrePersona = linea(1, 120);
const sector = linea(1, 80);
export const buscarAsignablesSchema = z.strictObject({
  texto: linea(1, 100).optional(), cuenta: z.enum(['con_cuenta', 'sin_cuenta']).optional(), pagina, tamano,
});
export const crearAsignableSchema = z.union([
  z.strictObject({ usuarioId: entero, sector: sector.optional() }),
  z.strictObject({ nombre: nombrePersona, correo, sector: sector.optional() }),
], { error: 'Elija una cuenta, o escriba el nombre y un correo válido.' });
export const editarAsignableSchema = z.strictObject({
  nombre: nombrePersona.optional(), correo: correo.optional(), sector: sector.nullable().optional(), activo: z.boolean().optional(),
}).refine(conAlgo, SIN_CAMBIOS);
export const vincularAsignableSchema = z.strictObject({ usuarioId: entero });
export const buscarCuentasSchema = z.strictObject({ texto: linea(3, 100) });

export const correoAjustesSchema = z.strictObject({ remitente: correo.nullable() });

// ── Enlace del asignado ──────────────────────────────────────────────────────────────────────────────────────────────
/** El formato del token no se valida aquí: uno mal escrito es el mismo 404 que uno que no existe. */
const token = z.string().max(200, 'No es válido.');
export const enlaceSchema = z.strictObject({ token });
export const responderEnlaceSchema = z.strictObject({ token, mensaje: texto(1, TICKET_TEXTO_MAX) });
export const adjuntoEnlaceSchema = z.strictObject({ token, adjuntoId: id });
export const queryRespuesta = z.object({ respuestaId: id });

// ── Sistemas y credenciales ──────────────────────────────────────────────────────────────────────────────────────────
const limitePorMinuto = z.number().int().positive('Debe ser mayor que cero.').max(1000, 'Admite hasta 1000 por minuto.').optional();
const destinoIds = lista(id).transform((v) => [...new Set(v)]).optional();
export const crearSistemaSchema = z.strictObject({
  codigo: z.string().trim().regex(/^[a-z0-9][a-z0-9-]*$/, 'Use minúsculas, números y guiones.').max(40, 'Admite hasta 40 caracteres.'),
  nombre, esCanal: z.boolean().optional(), limitePorMinuto, destinoIds,
});
export const editarSistemaSchema = z.strictObject({ nombre: nombre.optional(), activo: z.boolean().optional(), limitePorMinuto, destinoIds })
  .refine(conAlgo, SIN_CAMBIOS);

const VENCE_MAX_MESES = 24;
const venceEn = fecha.refine((v) => {
  const tope = new Date();
  tope.setMonth(tope.getMonth() + VENCE_MAX_MESES);
  return new Date(v) > new Date() && new Date(v) <= tope;
}, `Debe ser una fecha futura, de hasta ${VENCE_MAX_MESES} meses.`).optional();
export const emitirCredencialSchema = z.strictObject({
  etiqueta: nombre,
  alcances: z.array(z.enum(TICKET_ALCANCE)).min(1, 'Elija al menos un permiso.').transform((v) => [...new Set(v)]),
  venceEn,
});
export const rotarCredencialSchema = z.strictObject({ venceEn });
