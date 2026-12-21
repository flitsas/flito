// Épica #15149 (ADR-0067) — Esquemas Zod de `/api/flito/drives-secretarias`. Todo lo que entra se valida AQUÍ, en el servidor.
// Los mensajes son en español y NO repiten el valor recibido (los cuerpos pueden traer secretos: Ley 1581).
import { z } from 'zod';
import {
  DRIVE_AUTO_HORA_MAX, DRIVE_AUTO_HORA_MIN, DRIVE_AUTO_INTERVALO_MAX, DRIVE_AUTO_INTERVALO_MIN, DRIVE_AUTO_MODO,
  DRIVE_ARCHIVO_ESTADO, DRIVE_ARCHIVO_FILTRO_ESTADO, DRIVE_ARCHIVOS_DESDE_MAX, DRIVE_ARCHIVOS_LIMITE_DEFECTO, DRIVE_ARCHIVOS_LIMITE_MAX,
  DRIVE_BUSQUEDA_MAX, DRIVE_CONCEPTO, DRIVE_ETIQUETA_MAX, DRIVE_HISTORIAL_LIMITE_DEFECTO, DRIVE_HISTORIAL_LIMITE_MAX,
} from '@operaciones/shared-types';

const etiqueta = z.string({ error: 'La etiqueta es obligatoria.' }).trim()
  .min(1, 'La etiqueta es obligatoria.').max(DRIVE_ETIQUETA_MAX, `La etiqueta admite hasta ${DRIVE_ETIQUETA_MAX} caracteres.`);
const organismoCodigo = z.string({ error: 'El organismo es obligatorio.' }).regex(/^[0-9]{5}$/, 'El código del organismo (DIVIPOLA) son 5 dígitos.');

/** Id de carpeta de Google Drive: alfanumérico con `-` y `_`. */
const googleFolderId = z.string({ error: 'La carpeta de Google Drive es obligatoria.' }).trim()
  .min(1, 'La carpeta de Google Drive es obligatoria.').max(128, 'El id de la carpeta es demasiado largo.')
  .regex(/^[A-Za-z0-9_-]+$/, 'El id de la carpeta de Google Drive solo admite letras, números, «-» y «_».');

/** Ids de Graph (drive, item, site): sin espacios ni caracteres de control. */
const idGraph = (nombre: string, max: number) => z.string({ error: `${nombre} es obligatorio.` }).trim()
  .min(1, `${nombre} es obligatorio.`).max(max, `${nombre} es demasiado largo.`)
  // eslint-disable-next-line no-control-regex
  .regex(/^[^\s\u0000-\u001f]+$/, `${nombre} no es válido.`);

const onedriveWebUrl = z.string().trim().url('El enlace no es válido.').max(2000, 'El enlace es demasiado largo.')
  .refine((u) => u.startsWith('https://'), 'El enlace debe ser https.').nullish();

/** Dominios desde los que se resuelve un enlace de OneDrive/SharePoint (el bloque 2 resuelve; aquí solo se acota el destino). */
const HOSTS_ONEDRIVE = [/^1drv\.ms$/, /^onedrive\.live\.com$/, /^([a-z0-9-]+\.)*sharepoint\.com$/];
export const esHostOnedrive = (host: string): boolean => HOSTS_ONEDRIVE.some((re) => re.test(host.toLowerCase()));

const credencialesJsonGoogle = z.string({ error: 'El JSON de la cuenta de servicio es obligatorio.' })
  .min(2, 'El JSON de la cuenta de servicio es obligatorio.').max(20_000, 'El JSON de la cuenta de servicio es demasiado grande.')
  .superRefine((valor, ctx) => {
    let o: unknown;
    try {
      o = JSON.parse(valor);
    } catch {
      ctx.addIssue({ code: 'custom', message: 'El JSON de la cuenta de servicio no es válido.' });
      return;
    }
    const r = (o ?? {}) as Record<string, unknown>;
    if (typeof o !== 'object' || o === null || Array.isArray(o) || r.type !== 'service_account') {
      ctx.addIssue({ code: 'custom', message: 'Debe ser el JSON de una cuenta de servicio de Google (type = service_account).' });
    } else if (typeof r.client_email !== 'string' || !r.client_email || typeof r.private_key !== 'string' || !r.private_key) {
      ctx.addIssue({ code: 'custom', message: 'El JSON de la cuenta de servicio debe traer client_email y private_key.' });
    }
  });

export const credencialesOnedriveSchema = z.object({
  tenantId: z.string({ error: 'El tenant es obligatorio.' }).trim().min(1, 'El tenant es obligatorio.').max(128, 'El tenant es demasiado largo.')
    .regex(/^[A-Za-z0-9.-]+$/, 'El tenant solo admite letras, números, «.» y «-».'),
  clientId: z.string({ error: 'El client id es obligatorio.' }).trim().min(1, 'El client id es obligatorio.').max(128, 'El client id es demasiado largo.')
    .regex(/^[A-Za-z0-9-]+$/, 'El client id no es válido.'),
  clientSecret: z.string({ error: 'El client secret es obligatorio.' }).min(1, 'El client secret es obligatorio.').max(512, 'El client secret es demasiado largo.'),
}).strict();

const baseAlta = { etiqueta, organismoCodigo };
const camposOnedrive = {
  onedriveSiteId: idGraph('El site', 256).nullish(),
  onedriveDriveId: idGraph('El drive', 128),
  onedriveItemId: idGraph('La carpeta', 128),
  onedriveWebUrl,
};

/** `POST /conexiones`: cuerpo distinto por proveedor y por modo de acceso (ADR D12). */
export const crearConexionBodySchema = z.discriminatedUnion('proveedor', [
  z.discriminatedUnion('modoAcceso', [
    z.object({ ...baseAlta, proveedor: z.literal('google'), modoAcceso: z.literal('identidad_flito'), googleFolderId }).strict(),
    z.object({ ...baseAlta, proveedor: z.literal('google'), modoAcceso: z.literal('credenciales_propias'), googleFolderId, credencialesJson: credencialesJsonGoogle }).strict(),
  ]),
  z.discriminatedUnion('modoAcceso', [
    z.object({ ...baseAlta, proveedor: z.literal('onedrive'), modoAcceso: z.literal('identidad_flito'), ...camposOnedrive }).strict(),
    z.object({ ...baseAlta, proveedor: z.literal('onedrive'), modoAcceso: z.literal('credenciales_propias'), ...camposOnedrive, credenciales: credencialesOnedriveSchema }).strict(),
  ]),
], { error: 'El proveedor debe ser «google» u «onedrive» y el modo de acceso «identidad_flito» o «credenciales_propias».' });

/** `PATCH /conexiones/:id`: parcial. El proveedor y el modo no cambian; la coherencia con la fila la juzga el servicio. */
export const editarConexionBodySchema = z.object({
  etiqueta: etiqueta.optional(),
  organismoCodigo: organismoCodigo.optional(),
  estado: z.enum(['activa', 'pausada'], { error: 'El estado solo puede ser «activa» o «pausada».' }).optional(),
  googleFolderId: googleFolderId.optional(),
  onedriveSiteId: idGraph('El site', 256).nullish(),
  onedriveDriveId: idGraph('El drive', 128).optional(),
  onedriveItemId: idGraph('La carpeta', 128).optional(),
  onedriveWebUrl,
  credencialesJson: credencialesJsonGoogle.optional(),
  credenciales: credencialesOnedriveSchema.optional(),
}).strict().refine((b) => Object.values(b).some((v) => v !== undefined), 'No hay nada que cambiar.');

export const resolverEnlaceBodySchema = z.object({
  url: z.string({ error: 'El enlace es obligatorio.' }).trim().url('El enlace no es válido.').max(2000, 'El enlace es demasiado largo.')
    .refine((u) => { try { const x = new URL(u); return x.protocol === 'https:' && esHostOnedrive(x.hostname); } catch { return false; } },
      'El enlace debe ser https de OneDrive o SharePoint.'),
  /** App-only de la secretaría para resolver ANTES de guardar; si falta → identidad FLITO global. */
  credenciales: credencialesOnedriveSchema.optional(),
}).strict();

/** `PATCH /conexiones/:id/automatico`: switch + modo `hora_fija` (hora Bogotá) o `intervalo` (minutos). */
export const automaticoBodySchema = z.object({
  automatico: z.boolean({ error: 'Indica si el procesamiento automático queda encendido o apagado.' }),
  modo: z.enum(DRIVE_AUTO_MODO, { error: 'El modo debe ser «hora_fija» o «intervalo».' }).optional(),
  hora: z.number().int('La hora debe ser un entero.').min(DRIVE_AUTO_HORA_MIN, 'La hora va de 0 a 23.').max(DRIVE_AUTO_HORA_MAX, 'La hora va de 0 a 23.').optional(),
  intervaloMinutos: z.number().int('El intervalo debe ser un entero.')
    .min(DRIVE_AUTO_INTERVALO_MIN, `El intervalo mínimo es de ${DRIVE_AUTO_INTERVALO_MIN} minutos.`)
    .max(DRIVE_AUTO_INTERVALO_MAX, `El intervalo máximo es de ${DRIVE_AUTO_INTERVALO_MAX} minutos.`).optional(),
}).strict().superRefine((b, ctx) => {
  if (!b.automatico) return;
  if (!b.modo) { ctx.addIssue({ code: 'custom', path: ['modo'], message: 'Indica el modo: «hora_fija» o «intervalo».' }); return; }
  if (b.modo === 'hora_fija' && b.hora === undefined) ctx.addIssue({ code: 'custom', path: ['hora'], message: 'Indica la hora (0 a 23).' });
  if (b.modo === 'intervalo' && b.intervaloMinutos === undefined) ctx.addIssue({ code: 'custom', path: ['intervaloMinutos'], message: 'Indica el intervalo en minutos.' });
});

export const procesarBodySchema = z.object({
  fileId: z.string({ error: 'El archivo es obligatorio.' }).trim().min(1, 'El archivo es obligatorio.').max(128, 'El id del archivo es demasiado largo.'),
  concepto: z.enum(DRIVE_CONCEPTO, { error: 'El concepto debe ser «derechos» o «impuestos».' }).optional(),
  /** Uuid del registro de carpetas (D14); omitido = raíz. */
  carpetaId: z.uuid({ error: 'La carpeta no es válida.' }).optional(),
}).strict();

/** `POST /conexiones/:id/archivos/buscar` (D14): lectura por POST porque `q` puede llevar placa o cédula (AGENTS §14). */
export const buscarArchivosBodySchema = z.object({
  carpetaId: z.uuid({ error: 'La carpeta no es válida.' }).optional(),
  estado: z.enum(DRIVE_ARCHIVO_FILTRO_ESTADO, { error: 'El estado debe ser «nuevo», «procesado», «error» u «omitido».' }).optional(),
  q: z.string({ error: 'La búsqueda debe ser texto.' }).trim()
    .min(1, 'La búsqueda no puede ir vacía.').max(DRIVE_BUSQUEDA_MAX, `La búsqueda admite hasta ${DRIVE_BUSQUEDA_MAX} caracteres.`).optional(),
  limite: z.coerce.number({ error: 'El límite debe ser un número.' }).int('El límite debe ser un entero.')
    .min(1, 'El límite mínimo es 1.').max(DRIVE_ARCHIVOS_LIMITE_MAX, `El límite máximo es ${DRIVE_ARCHIVOS_LIMITE_MAX}.`)
    .default(DRIVE_ARCHIVOS_LIMITE_DEFECTO),
  desde: z.coerce.number({ error: 'El desplazamiento debe ser un número.' }).int('El desplazamiento debe ser un entero.')
    .min(0, 'El desplazamiento no puede ser negativo.').max(DRIVE_ARCHIVOS_DESDE_MAX, `El desplazamiento máximo es ${DRIVE_ARCHIVOS_DESDE_MAX}.`)
    .default(0),
}).strict();

/** `PUT /conexiones/:id/carpetas/:carpetaId/exclusion`: solo el automático; la raíz se rechaza en el servicio (400). */
export const exclusionBodySchema = z.object({
  excluida: z.boolean({ error: 'Indica si la carpeta queda excluida del automático (true) o incluida (false).' }),
}).strict();

export const paramsConexionSchema = z.object({ id: z.uuid({ error: 'La conexión no es válida.' }) });
export const paramsCarpetaSchema = z.object({ id: z.uuid({ error: 'La conexión no es válida.' }), carpetaId: z.uuid({ error: 'La carpeta no es válida.' }) });
export const paramsArchivoSchema = z.object({ id: z.uuid({ error: 'La conexión no es válida.' }), archivoId: z.uuid({ error: 'El archivo no es válido.' }) });

/** `GET /conexiones`: `incluirDesactivadas=1` incluye soft-deletes. */
export const queryConexionesSchema = z.object({
  incluirDesactivadas: z.enum(['1', 'true', '0', 'false']).optional()
    .transform((v) => v === '1' || v === 'true'),
});

/** `GET /conexiones/:id/archivos` (solo raíz): se retira con la UI de subcarpetas (PR-b de la Épica #15149). */
export const queryArchivosSchema = z.object({
  limite: z.coerce.number().int().min(1).max(DRIVE_ARCHIVOS_LIMITE_MAX).default(DRIVE_ARCHIVOS_LIMITE_DEFECTO),
  desde: z.coerce.number().int().min(0).default(0),
});

export const queryHistorialSchema = z.object({
  limite: z.coerce.number().int().min(1).max(DRIVE_HISTORIAL_LIMITE_MAX).default(DRIVE_HISTORIAL_LIMITE_DEFECTO),
  desde: z.coerce.number().int().min(0).default(0),
  estado: z.enum(DRIVE_ARCHIVO_ESTADO).optional(),
});
