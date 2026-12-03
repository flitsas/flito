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

import { sql, type DriverValueEncoder, type SQL } from 'drizzle-orm';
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
 * Un instante ligado DENTRO de un `sql` crudo, serializado por la columna y no por el driver.
 *
 * Un `Date` interpolado tal cual en `sql\`…${ahora}…\`` NO pasa por el `mapToDriverValue` de la
 * columna: llega crudo a postgres-js, que con el cliente de drizzle no serializa fechas, y la consulta
 * revienta EN EL CLIENTE con `TypeError [ERR_INVALID_ARG_TYPE] … Received an instance of Date` antes de
 * tocar la base. Fue la causa de que la corrida del detector lanzara en DEV (2026-12-03) en cuanto un
 * vehículo cumplía RN-A1; el mock passthrough de drizzle de la suite no lo ve. `sql.param` con la
 * columna como codificador aplica la misma serialización que un `.set({ col: fecha })` tipado.
 */
export function instanteLigado(ahora: Date, columna: DriverValueEncoder<unknown, unknown>): SQL {
  return sql`${sql.param(ahora, columna)}`;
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
    adquiridoEn: sql`COALESCE(${flitoSoat.adquiridoEn}, ${instanteLigado(ahora, flitoSoat.adquiridoEn)})`,
  };
}
