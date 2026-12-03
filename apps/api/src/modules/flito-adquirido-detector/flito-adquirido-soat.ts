// FLITO «adquirido» del SOAT (Épica #14596, ADR-0055 §4, Bloque 2): el detector diario marca
// `adquirido_*` cuando el RUNT confirma que el SOAT vigente tiene más de 30 días por correr.
//
// RN-A1  Solo cuenta el SOAT MÁS RECIENTE del RUNT (`soat[0]`, el mismo que lee `soatActivoRunt`), y
//        solo si `estado` es VIGENTE y la vigencia es válida y dura MÁS de 30 días. Con 30 días o
//        menos ya es el que se renueva: no cuenta como adquirido.
// RN-A2  Un silencio del RUNT no es un «no» (I2): la regla solo se evalúa sobre una respuesta vigente.
//        Nunca desmarca: si el RUNT deja de decir que está vigente, `adquirido_*` se conserva.
// I3     El instante se fija con COALESCE: la primera marca gana y no se mueve cada noche.
// I1     Este escritor no toca `estado`, `valor_pagado`, `pagado_en`, `motivo_rechazo` ni `numero_poliza`.

import { sql } from 'drizzle-orm';
import { flitoSoat } from '../../db/schema.js';
import {
  limiteRenovacionAnticipada, soatActivoRunt,
} from '../flito-soat/flito-soat-cliente-runt.js';

/** Vocabulario cerrado de `adquirido_fuente` para SOAT (CHECK de la 0328). */
export const FUENTE_ADQUIRIDO_SOAT = 'runt_vigencia';

/**
 * ¿El SOAT más reciente del RUNT cuenta como ADQUIRIDO hoy? (RN-A1)
 *
 * `hoy` es el día en Bogotá (`diaEnBogota`), `yyyy-mm-dd`. La comparación es lexicográfica, como en
 * el resto de reglas de vigencia del módulo: el orden alfabético de `yyyy-mm-dd` ES el cronológico.
 * Una vigencia ANTERIOR a hoy no cuenta (`> limite` la excluye también).
 */
export function soatAdquiridoPorRunt(data: unknown, hoy: string): boolean {
  const soat = soatActivoRunt(data);
  if (soat.estado?.trim().toUpperCase() !== 'VIGENTE') return false;
  if (soat.vencimiento === null) return false;
  return soat.vencimiento > limiteRenovacionAnticipada(hoy);
}

/**
 * Las dos columnas que el detector escribe sobre el SOAT cuando la regla se cumple. Vacío si no.
 *
 * COALESCE en las dos: la fuente y el instante se fijan una vez (I3) y el par CHECK
 * (`fuente` NULL ⇔ `en` NULL) se mantiene porque ambas se rellenan juntas.
 */
export function payloadAdquiridoSoat(marcar: boolean, ahora: Date): Record<string, unknown> {
  if (!marcar) return {};
  return {
    adquiridoFuente: sql`COALESCE(${flitoSoat.adquiridoFuente}, ${FUENTE_ADQUIRIDO_SOAT})`,
    adquiridoEn: sql`COALESCE(${flitoSoat.adquiridoEn}, ${ahora})`,
  };
}
