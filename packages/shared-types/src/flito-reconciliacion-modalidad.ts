/**
 * Reconciliación de SOAT e impuesto al cambiar la modalidad de un organismo o la autogestión
 * de una compañía (Épica #14713). Al guardar el cambio, en la misma transacción, se arrancan
 * los conceptos que pasan a gestionarse (`habilitar`) o se retiran los pendientes que dejan de
 * gestionarse (`retirar`). El resultado viaja en la respuesta del guardado para que la pantalla
 * muestre un resumen de lo que se hizo.
 *
 * Rutas: `POST /api/flito/parametrizacion/organismos/:codigo/modalidad` y
 * `PATCH /api/flito/parametrizacion/companias/:id`.
 */

/** Qué se hizo con el concepto: arrancarlo en los trámites en alcance o retirar sus pendientes. */
export type AccionReconciliacion = 'habilitar' | 'retirar';

/**
 * Resultado de la reconciliación de un concepto. Los contadores que no aplican a la `accion`
 * van en 0: `creados` y `bloqueados` solo cuentan al habilitar; `borrados` y `conservados`,
 * solo al retirar.
 */
export interface ReconciliacionConcepto {
  concepto: 'impuesto' | 'soat';
  accion: AccionReconciliacion;
  /**
   * Universo revisado. Al habilitar: trámites en alcance (la pantalla muestra
   * `revisados − creados − bloqueados` como «no cumplían las condiciones»). Al retirar:
   * registros pendientes en alcance.
   */
  revisados: number;
  /** Habilitar: registros del concepto creados en los trámites en alcance. */
  creados: number;
  /**
   * Habilitar: trámites en los que no se creó el registro porque el vehículo ya tiene uno en
   * curso: impuesto del vehículo/año ya solicitado o pagado, o SOAT del VIN en curso.
   */
  bloqueados: number;
  /** Retirar: registros pendientes borrados (sin nada cargado, sin excepción y sin dependientes). */
  borrados: number;
  /** Retirar: registros pendientes que se conservaron, por motivo. */
  conservados: {
    /** Tienen algo cargado: datos de gestión, soportes, certificaciones o movimiento de estado. */
    conDatos: number;
    /** Marcados con excepción de autogestión o gestión por operaciones. */
    excepcion: number;
    /**
     * Solo SOAT: lo enlaza un trámite que sigue gestionando SOAT tras el cambio, o lo referencian
     * incompletas, cargas masivas, una solicitud o la conciliación.
     */
    compartido: number;
  };
}

/** Resumen de la reconciliación: un elemento por concepto reconciliado (vacío si no hubo cambio). */
export interface ResultadoReconciliacion {
  conceptos: ReconciliacionConcepto[];
}
