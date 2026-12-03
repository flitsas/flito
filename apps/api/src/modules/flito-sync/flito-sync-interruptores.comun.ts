// FLITO sync — piezas comunes de los dos routers de escritura bajo `/api/flito/sync`: el de FLIT 1/2
// (`flito-sync-interruptores.routes.ts`) y el de los procesos automáticos (`flito-sync-procesos-automaticos.routes.ts`,
// Épica #14596, bloque 6/D7). Sin estado ni E/S: el schema del interruptor y el 400 canónico.

import type { Response } from 'express';
import { z } from 'zod';
import { mensajesDeTipo } from '../../shared/utils/zod-mensajes.js';

const ENCENDIDO_INVALIDO = 'El campo encendido debe ser true o false.';

/** `.strict()`: una clave de más es un error de dedo, no un campo que se ignora en silencio. */
export const interruptorSchema = z.object({
  encendido: z.boolean({ error: mensajesDeTipo({ requerido: ENCENDIDO_INVALIDO, tipo: ENCENDIDO_INVALIDO }) }),
}).strict();

/** 400 con los mensajes de las reglas, nunca con lo recibido (calco de `flit2.routes.ts`). */
export function datosInvalidos(res: Response, faltantes: string[]): void {
  res.status(400).json({ error: 'Datos inválidos', codigo: 'datos_invalidos', faltantes: [...new Set(faltantes)] });
}

/** Los mensajes de un `safeParse` fallido: la clave sobrante se nombra, el resto con el mensaje de su regla. */
export function mensajesDe(error: z.ZodError): string[] {
  return error.issues.map((i) => (i.code === 'unrecognized_keys' ? `Campo no admitido: ${i.keys.join(', ')}.` : i.message));
}
