// Épica #15021 (bloque 4; UX `docs/ux/logistica-direcciones-15021.md` §3 y §13) — validación (Zod `.strict()`) de la
// libreta de direcciones y de `DireccionEntregaCuerpo`. La usan `flito-logistica-direcciones.routes.ts` y, en N2, las
// rutas de programar entrega y salida externa: la ruta valida, el servicio decide. Largos: `LARGO_DIRECCION_CLIENTE`
// (los mismos de las columnas y de la copia en el acta).
import { z } from 'zod';
import { LARGO_DIRECCION_CLIENTE as L, PATRON_TELEFONO_DIRECCION } from '@operaciones/shared-types';
import type { CambiosDireccion, DatosDireccion } from './flito-logistica-direcciones.service.js';

/** Mensajes con su concordancia: `[falta, largo]`. */
const obligatorio = (max: number, [falta, largo]: readonly [string, string]) => z.string({ error: falta }).trim()
  .min(1, falta).max(max, largo);

/** Opcional: texto, `null` u omitido. `''` (tras recortar) se guarda como `null`. */
const opcional = (max: number, [tipo, largo]: readonly [string, string]) => z.string({ error: tipo }).trim()
  .max(max, largo).nullable().optional();

const telefono = opcional(L.contactoTelefono, ['El teléfono debe ser texto', `El teléfono admite máximo ${L.contactoTelefono} caracteres`]).refine(
  (v) => v === undefined || v === null || v === '' || (PATRON_TELEFONO_DIRECCION.test(v) && /\d/.test(v)),
  'El teléfono solo admite números, espacios y los signos + ( ) - .',
);

const CAMPOS = {
  alias: obligatorio(L.alias, ['El alias es obligatorio', `El alias admite máximo ${L.alias} caracteres`]),
  direccion: obligatorio(L.direccion, ['La dirección es obligatoria', `La dirección admite máximo ${L.direccion} caracteres`]),
  municipio: obligatorio(L.municipio, ['El municipio es obligatorio', `El municipio admite máximo ${L.municipio} caracteres`]),
  indicaciones: opcional(L.indicaciones, ['Las indicaciones deben ser texto', `Las indicaciones admiten máximo ${L.indicaciones} caracteres`]),
  contactoNombre: opcional(L.contactoNombre, ['El contacto debe ser texto', `El contacto admite máximo ${L.contactoNombre} caracteres`]),
  contactoTelefono: telefono,
};

/** `POST /companias/:companiaId` (`DireccionClienteCuerpo`). */
export const direccionClienteCuerpoSchema = z.object({ ...CAMPOS, predeterminada: z.boolean().optional() }).strict();

/** `PATCH /:id`: parcial, al menos un campo. Los obligatorios no se pueden vaciar. */
export const direccionClienteCambiosSchema = z.object({
  alias: CAMPOS.alias.optional(),
  direccion: CAMPOS.direccion.optional(),
  municipio: CAMPOS.municipio.optional(),
  indicaciones: CAMPOS.indicaciones,
  contactoNombre: CAMPOS.contactoNombre,
  contactoTelefono: CAMPOS.contactoTelefono,
  predeterminada: z.boolean().optional(),
}).strict().refine((c) => Object.values(c).some((v) => v !== undefined), { message: 'No hay datos para actualizar' });

const vacioANulo = (v: string | null | undefined): string | null => (v ? v : null);

export function datosDe(c: z.infer<typeof direccionClienteCuerpoSchema>): DatosDireccion {
  return {
    alias: c.alias, direccion: c.direccion, municipio: c.municipio, indicaciones: vacioANulo(c.indicaciones),
    contactoNombre: vacioANulo(c.contactoNombre), contactoTelefono: vacioANulo(c.contactoTelefono),
  };
}

/** Solo lo que llegó: `undefined` no toca la columna; `null` o `''` vacían un opcional. */
export function cambiosDe(c: z.infer<typeof direccionClienteCambiosSchema>): CambiosDireccion {
  const r: CambiosDireccion = {};
  if (c.alias !== undefined) r.alias = c.alias;
  if (c.direccion !== undefined) r.direccion = c.direccion;
  if (c.municipio !== undefined) r.municipio = c.municipio;
  if (c.indicaciones !== undefined) r.indicaciones = vacioANulo(c.indicaciones);
  if (c.contactoNombre !== undefined) r.contactoNombre = vacioANulo(c.contactoNombre);
  if (c.contactoTelefono !== undefined) r.contactoTelefono = vacioANulo(c.contactoTelefono);
  if (c.predeterminada !== undefined) r.predeterminada = c.predeterminada;
  return r;
}

const libreSchema = z.object({
  direccion: CAMPOS.direccion,
  municipio: CAMPOS.municipio,
  indicaciones: CAMPOS.indicaciones,
  contactoNombre: CAMPOS.contactoNombre,
  contactoTelefono: CAMPOS.contactoTelefono,
  alias: CAMPOS.alias.optional(),
}).strict();

/**
 * `DireccionEntregaCuerpo` (diseño §7.4; UX §13 P1): `{ direccionId }`, `{ libre, guardar }` o `null`. Un solo objeto con
 * las dos formas excluyentes, para que el 400 diga QUÉ falta (una unión solo respondería «Invalid input»). Con
 * `guardar: true`, `libre.alias` es obligatorio. N2 lo incrusta en el cuerpo de programar entrega y de salida externa.
 */
export const direccionEntregaCuerpoSchema = z.object({
  direccionId: z.string().uuid('La dirección elegida no es válida').optional(),
  libre: libreSchema.optional(),
  guardar: z.boolean().optional(),
}).strict().superRefine((c, ctx) => {
  const porId = c.direccionId !== undefined;
  const escrita = c.libre !== undefined;
  if (porId === escrita) {
    ctx.addIssue({ code: 'custom', message: 'Elija una dirección guardada o escriba una (no las dos)', path: [porId ? 'libre' : 'direccionId'] });
    return;
  }
  if (porId && c.guardar !== undefined) {
    ctx.addIssue({ code: 'custom', message: '«guardar» solo aplica a una dirección escrita', path: ['guardar'] });
  }
  if (escrita && c.guardar === undefined) {
    ctx.addIssue({ code: 'custom', message: 'Indique si la dirección escrita se guarda en la libreta', path: ['guardar'] });
  }
  if (escrita && c.guardar === true && c.libre?.alias === undefined) {
    ctx.addIssue({ code: 'custom', message: 'El alias es obligatorio para guardar la dirección', path: ['libre', 'alias'] });
  }
}).transform((c) => (c.direccionId !== undefined
  ? { direccionId: c.direccionId }
  : { libre: c.libre!, guardar: c.guardar === true }))
  .nullable();
