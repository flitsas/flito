// Cuerpo de `POST /api/flito/logistica/escanear` (HU #14142, ADR-0039 §8), fuera del router desde la Épica #15021
// (bloque 2): la ruta del mensajero lo reusa TAL CUAL en `MarcarItemCuerpo.escaneo` y en el extra (`ExtraCuerpo`), sin
// duplicarlo. Tipo del contrato: `EscaneoCuerpo` (`@operaciones/shared-types`). Sin cambios de forma frente al router.
//
// Entrada de la LT: o el código PDF417 (`rawValue`) o el ingreso manual (placa + n.º de licencia del frente + n.º de
// sustrato «LT…» del reverso). XOR. La placa va SIEMPRE en el body (PII), nunca en URL/query ni en logs.
import { z } from 'zod';

export const manualCampos = { placa: z.string().trim().min(1).max(10), numeroLicencia: z.string().trim().min(1).max(40), numeroLt: z.string().trim().min(1).max(40) };

/**
 * Recogida de una LT desde su código PDF417 o ingresada a mano (match placa → recogida/novedad). HU #14142: `tramiteId`
 * (elige entre candidatos) y `dejarPendiente` son excluyentes; `organismoCodigo` solo aplica al pendiente.
 */
export const escanearSchema = z.object({
  rawValue: z.string().min(1).optional(), numeroLt: z.string().optional(), lat: z.string().optional(), lng: z.string().optional(),
  placa: manualCampos.placa.optional(), numeroLicencia: manualCampos.numeroLicencia.optional(),
  tramiteId: z.string().uuid().optional(), dejarPendiente: z.boolean().optional(), organismoCodigo: z.string().min(1).max(5).optional(),
}).strict()
  .refine((b) => b.rawValue !== undefined ? (b.placa === undefined && b.numeroLicencia === undefined) : (b.placa !== undefined && b.numeroLicencia !== undefined && b.numeroLt !== undefined), { message: 'rawValue o (placa, numeroLicencia, numeroLt)' })
  .refine((b) => !(b.tramiteId && b.dejarPendiente), { message: 'tramiteId y dejarPendiente son excluyentes' });
