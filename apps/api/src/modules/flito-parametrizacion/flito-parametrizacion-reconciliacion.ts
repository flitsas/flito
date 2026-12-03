// Épica #14713 (docs/diseno/epica-14713-arranque-por-modalidad.md, «Transiciones» + «Delta de ejecución por volumen») —
// lo que hace un guardado de parametrización con los SOAT e impuestos ya existentes:
//
//   | Guardado                                  | Transición                                  | Acción                     |
//   | POST /organismos/:codigo/modalidad        | autogestionado → requiere_gestion           | encola arranque (impuesto) |
//   |                                           | requiere_gestion → autogestionado           | retira pendientes (impuesto)|
//   | PATCH /companias/:id                      | impuestosAutogestionable true → false       | encola arranque (impuesto) |
//   |                                           | impuestosAutogestionable false → true       | retira pendientes (impuesto)|
//   |                                           | soatAutogestionable true → false            | encola arranque (SOAT)     |
//   |                                           | soatAutogestionable false → true            | retira pendientes (SOAT)   |
//
// Corre DENTRO de la transacción del guardado y DESPUÉS de escribir la configuración nueva. Retirar es síncrono (por
// conjuntos); habilitar encola un trabajo que el worker procesa por lotes. Un fallo revierte el guardado entero.
// Dirección de imports: `flito-parametrizacion` importa de `flito-sync` (como `clients`), nunca al revés.
import { ModalidadOrganismo, type ResultadoReconciliacion } from '@operaciones/shared-types';
import type { db } from '../../db/client.js';
import { anioGravableEnCurso } from '../flito-impuestos/impuesto-por-vehiculo.js';
import { encolarArranque } from '../flito-sync/reconciliar-por-modalidad.js';
import { retirarPendientes, type AmbitoReconciliacion, type ConceptoReconciliacion } from '../flito-sync/retirar-pendientes-autogestion.js';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface ActorGuardado { usuarioId: number; nombre: string }

interface Cambio { concepto: ConceptoReconciliacion; accion: 'habilitar' | 'retirar'; motivo: string }

async function aplicar(
  tx: Tx, ambito: AmbitoReconciliacion, cambios: Cambio[], actor: ActorGuardado,
): Promise<ResultadoReconciliacion> {
  const anio = anioGravableEnCurso();
  const r: ResultadoReconciliacion = { retiros: [], arranques: [] };
  for (const c of cambios) {
    if (c.accion === 'retirar') {
      r.retiros.push(await retirarPendientes(tx, {
        concepto: c.concepto, ambito, anio, motivo: c.motivo,
        actor: { usuarioId: actor.usuarioId, usuarioEmail: actor.nombre },
      }));
    } else {
      r.arranques.push(await encolarArranque(tx, {
        concepto: c.concepto, ambito, anio, actor: { usuarioId: actor.usuarioId, nombre: actor.nombre },
      }));
    }
  }
  return r;
}

/** Cambio de modalidad de un organismo (siempre hay transición: la ruta rechaza la misma modalidad con 400). */
export function reconciliarOrganismo(
  tx: Tx, codigo: string, nueva: ModalidadOrganismo, motivo: string, actor: ActorGuardado,
): Promise<ResultadoReconciliacion> {
  const retira = nueva === ModalidadOrganismo.AUTOGESTIONADO;
  return aplicar(tx, { tipo: 'organismo', organismoCodigo: codigo }, [{
    concepto: 'impuesto',
    accion: retira ? 'retirar' : 'habilitar',
    motivo: `Retirado: el organismo ${codigo} pasó a autogestionado. Motivo: ${motivo}`,
  }], actor);
}

export interface BanderasAutogestion { soatAutogestionable: boolean; impuestosAutogestionable: boolean }

/**
 * Cambio de autogestión de una compañía. `null` si ni la de SOAT ni la de impuestos cambió (un PATCH que reenvía el
 * mismo valor, o que toca otra cosa).
 */
export async function reconciliarCompania(
  tx: Tx, companiaId: number, antes: BanderasAutogestion, despues: BanderasAutogestion, actor: ActorGuardado,
): Promise<ResultadoReconciliacion | null> {
  const cambios: Cambio[] = [];
  if (antes.impuestosAutogestionable !== despues.impuestosAutogestionable) {
    cambios.push({
      concepto: 'impuesto', accion: despues.impuestosAutogestionable ? 'retirar' : 'habilitar',
      motivo: 'Retirado: la compañía pasó a autogestionar los impuestos.',
    });
  }
  if (antes.soatAutogestionable !== despues.soatAutogestionable) {
    cambios.push({
      concepto: 'soat', accion: despues.soatAutogestionable ? 'retirar' : 'habilitar',
      motivo: 'Retirado: la compañía pasó a autogestionar el SOAT.',
    });
  }
  if (cambios.length === 0) return null;
  return aplicar(tx, { tipo: 'compania', companiaId }, cambios, actor);
}

/** Resumen para `audit_logs`: contadores, sin PII. */
export function resumenAudit(r: ResultadoReconciliacion | null): string {
  if (!r) return '';
  const partes = [
    ...r.retiros.map((x) => `retiro ${x.concepto}: ${x.borrados} borrados de ${x.revisados}`
      + ` (conservados: ${x.conservados.conDatos} con datos, ${x.conservados.excepcion} excepción, ${x.conservados.compartido} compartidos)`),
    ...r.arranques.map((x) => `arranque ${x.concepto} encolado (${x.id})`),
  ];
  return partes.length ? ` — Reconciliación: ${partes.join('; ')}` : '';
}
