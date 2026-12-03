/**
 * Reconciliación de SOAT e impuesto al cambiar la modalidad de un organismo o la autogestión
 * de una compañía (Épica #14713, docs/diseno/epica-14713-arranque-por-modalidad.md).
 *
 * Ejecución híbrida (D-3, producción > 15.000 trámites):
 *   · Retirar (pasa a autogestionado): por conjuntos, en el mismo guardado. Se borran solo los
 *     pendientes sin nada cargado; el resultado viaja en la respuesta (`retiros`).
 *   · Habilitar (pasa a gestionarlo FLITO): el guardado encola un trabajo que un worker procesa
 *     por lotes; la respuesta trae el trabajo encolado (`arranques`) y su avance se consulta en
 *     `GET /api/flito/parametrizacion/organismos/:codigo/reconciliaciones` o `GET /api/flito/parametrizacion/companias/:id/reconciliaciones`.
 *
 * Rutas: `POST /api/flito/parametrizacion/organismos/:codigo/modalidad` y
 * `PATCH /api/flito/parametrizacion/companias/:id`.
 */

/** Retiro de pendientes hecho en el mismo guardado (organismo o compañía pasa a autogestionado). */
export interface RetiroReconciliacion {
  concepto: 'impuesto' | 'soat';
  /** Registros pendientes en alcance evaluados. */
  revisados: number;
  /** Pendientes sin nada cargado que se borraron. */
  borrados: number;
  /**
   * Pendientes que se conservaron y por qué: `conDatos` (documentos, soporte, liquidación cargada
   * en FLITO o movimiento de estado), `excepcion` (excepción de autogestión o gestión de
   * Operaciones), `compartido` (solo SOAT: lo enlaza otro trámite que sigue gestionando SOAT, o lo
   * referencian incompletas, cargas masivas, una solicitud o la conciliación).
   */
  conservados: { conDatos: number; excepcion: number; compartido: number };
}

/** Estado del trabajo de arranque por lotes. */
export type EstadoArranqueReconciliacion = 'en_curso' | 'terminado' | 'cancelado';

/** Trabajo de arranque encolado al habilitar (lo procesa el worker por lotes). */
export interface ArranqueReconciliacion {
  id: string;
  concepto: 'impuesto' | 'soat';
  estado: EstadoArranqueReconciliacion;
  /**
   * Trámites en alcance evaluados hasta ahora. La pantalla muestra
   * `revisados − creados − bloqueados − fallidos` como «no cumplían las condiciones de arranque».
   */
  revisados: number;
  /** Registros del concepto creados en pendiente. */
  creados: number;
  /** Impuesto del vehículo y del año ya solicitado o pagado, o SOAT del VIN en curso. */
  bloqueados: number;
  /** Trámites cuyo arranque falló (se registran en el log y no detienen el trabajo). */
  fallidos: number;
  /** Hubo un fallo de lote y se está reintentando (`intentos > 0`). */
  reintentando: boolean;
  creadoEn: string;
  terminadoEn: string | null;
}

/** Resultado del guardado: retiros ya hechos y arranques encolados. */
export interface ResultadoReconciliacion {
  retiros: RetiroReconciliacion[];
  arranques: ArranqueReconciliacion[];
}
