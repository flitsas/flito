// FLITO «adquirido» de DERECHOS, el recorrido diario (Épica #14596, ADR-0055 §2, Bloque 2).
//
// Recorre la cola `flito_derechos_por_verificar` (la alimenta el sync al quedar el trámite `aprobado`)
// y consulta el RUNT del vehículo con la MISMA consulta que el SOAT (`consultarRuntCrudo`), por el
// limitador global de consultas al RUNT (`limitadorRunt`) y con el breaker `runt-vehicle` delante.
//
// I2  Un fallo de la consulta no marca nada: `verificado_en` y `adquirido_*` no cambian. Solo cuenta
//     como pendiente, y es lo único que reprograma el reintento horario.
// I3  `adquirido_en` se fija con COALESCE: la primera confirmación gana.
// I4  `ultimo_error` es un token de vocabulario cerrado (`causaDeCaida`, `MotivoNoConcluyente`), nunca
//     el mensaje de la pasarela.
// I1  No toca `estado`, `valor_pagado`, `pagado_en` ni el trámite. Solo escribe la cola.
//
// Un «no adquirido» (el RUNT respondió y la regla no se cumple) NO es pendiente: es una respuesta
// válida de hoy. Si contara, un derecho que nunca se compra mantendría el día en `parcial`.
//
// Tope de la cola: el sync encola también aprobados históricos, así que el barrido solo toma lo que la
// regla todavía puede confirmar: trámite aún `aprobado`, sin `flito_derechos_tramite` (con recibo no hay
// «falta soporte») y `fecha_aprobacion` dentro de `DIAS_VENTANA_DERECHO` antes del corte. Lo que cae
// fuera no se borra: solo deja de consultarse.

import { EstadoTramiteFlito } from '@operaciones/shared-types';
import { and, eq, gte, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { flitoDerechosPorVerificar, flitoDerechosTramite, flitoTramites, vehicles } from '../../db/schema.js';
import { circuitoAbierto } from '../../services/circuitBreaker.js';
import { loggerFor } from '../../shared/logger.js';
import { limitadorRunt } from '../flito-impuestos/runt-limitador.js';
import { causaDeCaida, consultarRuntCrudo } from '../flito-soat/flito-soat-cliente-runt.js';
import { corteDelDia, type RecorridoVigenciaParams } from '../flito-soat/flito-soat-vigencia.service.js';
import { derechoAdquiridoPorRunt, FUENTE_ADQUIRIDO_DERECHO } from './flito-adquirido-derechos.regla.js';
import { instanteLigado } from './flito-adquirido-soat.js';
import type { AvanceIntento } from './flito-adquirido-detector.avance.js';

const log = loggerFor('flito-adquirido-derechos');
const CIRCUITO_RUNT = 'runt-vehicle';
const DIA_MS = 24 * 60 * 60 * 1000;

/**
 * Días hacia atrás desde el corte del día en que un derecho aprobado sigue en el barrido.
 * Decisión técnica del agente (no de producto): la regla exige `fechaSolicitud` a ±3 días de la
 * aprobación y el RUNT refleja la compra tras la medianoche; un derecho que a los 30 días no se ha
 * confirmado ya no aparecerá, y seguir consultándolo solo hace crecer sin límite las consultas al
 * RUNT y deja el día `parcial` por presupuesto.
 */
export const DIAS_VENTANA_DERECHO = 30;

/** Filas que se verifican cada vez que se consulta el interruptor y se vuelca el avance (bloque 5, D2/D3). */
const FILAS_POR_TANDA = 20;

/** Lo que el recorrido necesita de cada fila de la cola. El VIN no sale de este archivo. */
export interface DerechoAVerificar {
  id: string;
  fechaAprobacion: Date | null;
  vin: string | null;
}

/** Opciones de la corrida del detector (Épica #14596, bloque 5). Sin ellas, el recorrido es el de siempre. */
export interface OpcionesRecorridoDerechos {
  /** La cola ya leída por quien orquesta la corrida (universo fijado antes de consultar nada). */
  filas?: DerechoAVerificar[];
  avance?: AvanceIntento;
  /** Interruptor del detector, cada 20 filas: apagado termina la tanda y el resto queda pendiente (`apagado`). */
  debeSeguir?: () => Promise<boolean>;
}

export interface RecorridoDerechosParams extends RecorridoVigenciaParams {
  /** Instante (ms) a partir del cual no se consulta más: el presupuesto total de la corrida. */
  finMs: number;
  opciones?: OpcionesRecorridoDerechos;
}

export interface ResultadoRecorridoDerechos {
  considerados: number;
  verificados: number;
  pendientes: number;
  cambiaron: number;
  motivos: Record<string, number>;
  /** Marcas NUEVAS de adquirido (la cola ya filtra `adquirido_en IS NULL`): la rama `adquirido`. */
  adquiridos: number;
}

function sumar(motivos: Record<string, number>, clave: string, n = 1): void {
  if (n === 0) return;
  motivos[clave] = (motivos[clave] ?? 0) + n;
}

/**
 * El censo de la cola de derechos del día (tope de la cabecera). Exportado para que la corrida del
 * detector lo lea ANTES de consultar nada y fije el universo (bloque 5, D2).
 */
export async function derechosPorVerificar(dia: string): Promise<DerechoAVerificar[]> {
  const corte = corteDelDia(dia);
  const desde = new Date(corte.getTime() - DIAS_VENTANA_DERECHO * DIA_MS);
  return db
    .select({
      id: flitoDerechosPorVerificar.id,
      fechaAprobacion: flitoTramites.fechaAprobacion,
      vin: vehicles.vin,
    })
    .from(flitoDerechosPorVerificar)
    .innerJoin(flitoTramites, eq(flitoTramites.id, flitoDerechosPorVerificar.tramiteId))
    .innerJoin(vehicles, eq(vehicles.id, flitoTramites.vehiculoId))
    .where(and(
      isNull(flitoDerechosPorVerificar.adquiridoEn),
      or(
        isNull(flitoDerechosPorVerificar.verificadoEn),
        lt(flitoDerechosPorVerificar.verificadoEn, corte),
      ),
      // Tope de la cola (ver cabecera): solo lo que la regla todavía puede confirmar.
      eq(flitoTramites.estado, EstadoTramiteFlito.APROBADO),
      sql`NOT EXISTS (SELECT 1 FROM ${flitoDerechosTramite} WHERE ${flitoDerechosTramite.tramiteId} = ${flitoTramites.id})`,
      isNotNull(flitoTramites.fechaAprobacion),
      gte(flitoTramites.fechaAprobacion, desde),
    ))
    .orderBy(sql`${flitoDerechosPorVerificar.verificadoEn} ASC NULLS FIRST`);
}

export async function recorrerDerechosPorVerificar(params: RecorridoDerechosParams): Promise<ResultadoRecorridoDerechos> {
  const { avance, debeSeguir } = params.opciones ?? {};
  const filas = params.opciones?.filas ?? await derechosPorVerificar(params.dia);

  const r: ResultadoRecorridoDerechos = {
    considerados: filas.length, verificados: 0, pendientes: 0, cambiaron: 0, motivos: {}, adquiridos: 0,
  };

  // Bloque 5, D2: el avance recibe el DELTA desde el último volcado, cada 20 filas.
  const volcado = { verificados: 0, adquiridos: 0, pendientes: 0 };
  const volcarAvance = async (): Promise<void> => {
    if (!avance) return;
    const delta = {
      verificados: r.verificados - volcado.verificados,
      adquiridos: r.adquiridos - volcado.adquiridos,
      fallidos: r.pendientes - volcado.pendientes,
    };
    if (delta.verificados === 0 && delta.adquiridos === 0 && delta.fallidos === 0) return;
    avance.sumar(delta);
    volcado.verificados = r.verificados;
    volcado.adquiridos = r.adquiridos;
    volcado.pendientes = r.pendientes;
    await avance.volcar();
  };

  for (let i = 0; i < filas.length; i += 1) {
    const f = filas[i]!;
    const restantes = filas.length - i;
    if (circuitoAbierto(CIRCUITO_RUNT) || Date.now() >= params.finMs) {
      r.pendientes += restantes;
      sumar(r.motivos, circuitoAbierto(CIRCUITO_RUNT) ? 'circuito' : 'presupuesto', restantes);
      log.warn(
        { dia: params.dia, intento: params.intento, pendientes: restantes },
        'corrida de derechos: se para y el resto queda pendiente',
      );
      break;
    }
    if (i % FILAS_POR_TANDA === 0) {
      if (i > 0) await volcarAvance();
      // D3: el interruptor se consulta antes de cada tanda de 20; apagado termina aquí.
      if (debeSeguir && !(await debeSeguir())) {
        r.pendientes += restantes;
        sumar(r.motivos, 'apagado', restantes);
        log.warn(
          { dia: params.dia, intento: params.intento, pendientes: restantes },
          'corrida de derechos: detector apagado a mitad de corrida, el resto queda pendiente',
        );
        break;
      }
    }

    // Sin VIN no hay a qué preguntar al RUNT: reintentar mañana tampoco lo arregla. No es pendiente.
    if (!f.vin) {
      await db.update(flitoDerechosPorVerificar).set({
        ultimoError: 'sin_vin', intentos: sql`${flitoDerechosPorVerificar.intentos} + 1`,
      }).where(eq(flitoDerechosPorVerificar.id, f.id));
      continue;
    }

    const vin = f.vin;
    const respuesta = await limitadorRunt
      .ejecutar(() => consultarRuntCrudo(vin))
      .catch((err: unknown) => ({ ok: false as const, message: causaDeCaida(err) }));

    if (respuesta.ok !== true) {
      // I2: sin respuesta no hay `verificado_en` nuevo ni marca.
      const causa = causaDeCaida(respuesta.message);
      r.pendientes += 1;
      sumar(r.motivos, causa);
      await db.update(flitoDerechosPorVerificar).set({
        ultimoError: causa, intentos: sql`${flitoDerechosPorVerificar.intentos} + 1`,
      }).where(eq(flitoDerechosPorVerificar.id, f.id));
      continue;
    }

    r.verificados += 1;
    const ahora = new Date();
    const desenlace = derechoAdquiridoPorRunt(respuesta.data, f.fechaAprobacion);

    if (desenlace.estado === 'adquirido') {
      await db.update(flitoDerechosPorVerificar).set({
        verificadoEn: ahora,
        ultimoError: null,
        intentos: sql`${flitoDerechosPorVerificar.intentos} + 1`,
        adquiridoFuente: sql`COALESCE(${flitoDerechosPorVerificar.adquiridoFuente}, ${FUENTE_ADQUIRIDO_DERECHO})`,
        // `instanteLigado` y no `${ahora}` crudo: un Date suelto en `sql` revienta en postgres-js (ver allí).
        adquiridoEn: sql`COALESCE(${flitoDerechosPorVerificar.adquiridoEn}, ${instanteLigado(ahora, flitoDerechosPorVerificar.adquiridoEn)})`,
      }).where(eq(flitoDerechosPorVerificar.id, f.id));
      r.cambiaron += 1;
      r.adquiridos += 1;
      continue;
    }

    // `no_adquirido` o `no_concluyente`: el RUNT respondió, así que `verificado_en` sí avanza.
    await db.update(flitoDerechosPorVerificar).set({
      verificadoEn: ahora,
      ultimoError: desenlace.estado === 'no_concluyente' ? desenlace.motivo : null,
      intentos: sql`${flitoDerechosPorVerificar.intentos} + 1`,
    }).where(eq(flitoDerechosPorVerificar.id, f.id));
  }

  await volcarAvance();
  return r;
}
