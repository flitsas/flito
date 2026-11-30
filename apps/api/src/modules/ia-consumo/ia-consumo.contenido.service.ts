// Épica #14548 (ADR-0051, bloque B) — El contenido de una llamada de IA (prompt y respuesta), pedido con motivo.
// Es el flujo con más riesgo del visor: el ORDEN de las comprobaciones decide qué se audita y qué se lee (diseño §7).
//   1. La fila de `ia_consumo_log` dentro de la ventana, sin ninguna columna de texto: solo `proceso` y si hay detalle
//      (`EXISTS`). Inexistente o fuera de la ventana → 404 `no_encontrado`, el mismo cuerpo en los dos casos, sin auditoría.
//   2. `proceso` en `PROCESOS_CONTENIDO_RESTRINGIDO` → 403 `contenido_restringido`, sin auditoría y sin SELECT de texto.
//   3. Sin fila en `ia_consumo_detalle` → 404 `sin_contenido`, sin auditoría.
//   4. La auditoría por la vía cerrada, esperada. Si no se escribe, lanza `PiiAccessLogError` y el texto no se lee.
//   5. Solo entonces el SELECT de `prompt_texto` y `respuesta_texto`.
// Las dos lecturas van en transacciones separadas y la auditoría ENTRE ellas, fuera de `enLecturaAcotada`: dentro, su
// error acabaría convertido en 500 `consulta_fallida` y el 503 `auditoria_no_disponible` no existiría.
// Ni el motivo ni el texto pasan por el log.
import type { Request } from 'express';
import { and, eq, sql } from 'drizzle-orm';
import { PROCESOS_CONTENIDO_RESTRINGIDO, type IaContenidoRespuesta } from '@operaciones/shared-types';
import { iaConsumoDetalle, iaConsumoLog } from '../../db/schema.js';
import { createdInRangeCondition } from '../../shared/utils/fecha-rango.js';
import { IaConsumoError, MENSAJES_IA } from './ia-consumo.errors.js';
import { auditarContenido } from './ia-consumo.pii.js';
import { enLecturaAcotada, ventanaVigente } from './ia-consumo.service.js';

const RESTRINGIDOS: ReadonlySet<string> = new Set(PROCESOS_CONTENIDO_RESTRINGIDO);

/** Lo que decide si se audita y se lee: el proceso y si existe el detalle. Ninguna columna de texto. */
const COLUMNAS_PREVIAS = {
  proceso: iaConsumoLog.proceso,
  tieneContenido: sql<boolean>`EXISTS (SELECT 1 FROM ${iaConsumoDetalle} WHERE ${iaConsumoDetalle.consumoId} = ${iaConsumoLog.id})`,
};

/** Las dos únicas columnas de texto que el visor lee, y solo aquí. */
const COLUMNAS_TEXTO = {
  promptTexto: iaConsumoDetalle.promptTexto,
  respuestaTexto: iaConsumoDetalle.respuestaTexto,
};

/**
 * El prompt y la respuesta guardados de un registro de la ventana, después de dejar la lectura auditada con su motivo.
 * `req` solo viaja hasta la auditoría (quién lee y desde dónde).
 */
export async function contenidoDeRegistro(
  id: string,
  motivo: string,
  req: Request,
  ahora: Date = new Date(),
): Promise<IaContenidoRespuesta> {
  const ventana = ventanaVigente(ahora);
  const enVentana = createdInRangeCondition(iaConsumoLog.fechaInicio, { desde: ventana.desde, hasta: ventana.hasta })!;
  const previa = await enLecturaAcotada(async (tx) => {
    const [fila] = await tx.select(COLUMNAS_PREVIAS).from(iaConsumoLog).where(and(eq(iaConsumoLog.id, id), enVentana)).limit(1);
    return fila ?? null;
  });
  if (!previa) throw new IaConsumoError('no_encontrado', MENSAJES_IA.no_encontrado);
  if (RESTRINGIDOS.has(previa.proceso)) throw new IaConsumoError('contenido_restringido', MENSAJES_IA.contenido_restringido);
  if (!previa.tieneContenido) throw new IaConsumoError('sin_contenido', MENSAJES_IA.sin_contenido);

  await auditarContenido(req, id, motivo);

  const texto = await enLecturaAcotada(async (tx) => {
    const [fila] = await tx.select(COLUMNAS_TEXTO).from(iaConsumoDetalle).where(eq(iaConsumoDetalle.consumoId, id)).limit(1);
    return fila ?? null;
  });
  // Entre las dos lecturas el detalle pudo borrarse (cascada desde el registro). El acceso ya quedó auditado: se dice
  // que no hay contenido, que es lo que hay.
  if (!texto) throw new IaConsumoError('sin_contenido', MENSAJES_IA.sin_contenido);
  return { promptTexto: texto.promptTexto, respuestaTexto: texto.respuestaTexto };
}
