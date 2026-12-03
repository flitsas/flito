// FLITO — puerto de integración con FLIT. Portado de packages/server/src/puertos.
//
// FLIT es de SOLO LECTURA para FLITO: el reporte trae TODOS los trámites en cualquier estado y esa
// es la fuente de verdad. El adaptador `http` consume el endpoint real (público); el `mock` lee de
// flito_mock_tramite para demo/tests. La sincronización solo pide "dame el reporte de este rango";
// cómo lo consigue el adaptador no es asunto suyo. Ver docs/integracion/integracionFlit.md.

export interface CompradorFlit {
  nombreCompleto: string;
  numeroDocumento: string;
  correo: string | null;
  celular: string | null;
  direccion: string | null;
  porcentajeParticipacion?: number | null;
}

/**
 * Un trámite tal como lo entrega FLIT. Superset: los campos del reporte real conviven con los que
 * solo produce el mock (marca/línea/processStatus…), marcados opcionales.
 */
export interface TramiteFlit {
  idFlit: string;
  /** Estado CRUDO de FLIT (Borrador, Asignado, Aprobado, …). Fuente de verdad; gating por 'Asignado'. */
  estadoFlit: string;
  vin: string;
  placa: string | null;
  ciudad: string | null;
  tipoTramite: string | null;
  /** Id S3 de la factura de venta en FLIT (campo `factura`). Vacío → null (aún sin factura). */
  facturaVentaFlitId: string | null;
  /** NIT de la compañía gestora (CompaniaGestora). Puede no existir aún en FLITO. */
  companiaNit: string | null;
  /** Nombre de la secretaría en FLIT (real). El match a código DIVIPOLA lo hace el sync por nombre. */
  transitoNombre: string | null;
  /** Código DIVIPOLA si el adaptador ya lo conoce (mock). El http lo deja null y se resuelve por nombre. */
  organismoCodigo: string | null;
  fechaAprobacion: string | null;
  /**
   * Fecha en que el trámite nació EN FLIT. No confundir con `flito_tramites.created_at`, que es
   * cuándo el sync lo ingirió: en la primera corrida masiva todos los históricos comparten esa
   * fecha y mienten sobre su antigüedad. Null si el reporte no la trae (es un campo reciente).
   */
  fechaCreacionFlit: string | null;
  /**
   * Datos técnicos del vehículo que el reporte SÍ trae (HU #11906). Medido contra el reporte real
   * (2733 items): las tres claves vienen SIEMPRE y siempre como cadena; lo que varía es que el
   * valor llegue vacío (10 en `cilindraje`, 14 en `carroceria`, 0 en `tipoServicio`).
   *
   * Por eso son `string | null` NO opcionales, y no van al bloque «Solo mock» de abajo: `marca` y
   * `linea` están ahí porque el reporte real NO las trae, que es otra cosa. Marcar estas tres como
   * opcionales repetiría ese error al revés — dejaría creer que la clave puede faltar cuando lo que
   * puede faltar es el valor, y eso ya lo dice el `null`.
   *
   * `null` = FLIT no lo trajo. El adaptador normaliza vacío → null y descarta a null (con warn) lo
   * que no quepa en su columna, en vez de truncarlo.
   */
  cilindraje: string | null;
  carroceria: string | null;
  tipoServicio: string | null;
  /**
   * Clase del vehículo (campo `clase` del reporte; Épica #14713, decisión 4 del humano). Mismo contrato que los tres
   * de arriba: `null` = FLIT no la trajo; lo que no cabe en `vehicles.vehicle_class` (50) se descarta. FLIT manda:
   * con valor, sobrescribe la clase guardada (la regla de motos ≤125 cc del impuesto la lee).
   */
  clase: string | null;
  /**
   * Número de motor y de serie (Bug #12643). Vienen del reporte de FLIT como `numeroMotor` /
   * `numeroSerie` y aterrizan en `vehicles.num_motor` / `num_serie`, las MISMAS columnas que
   * escribe el RUNT (HU #12401): FLIT es la fuente por defecto y el RUNT completa donde ya escribe.
   *
   * Mismo contrato que los tres de arriba: `string | null`, no opcionales; `null` = FLIT no lo
   * trajo. A diferencia de ellos, lo que no cabe en la columna se RECORTA a 50 en vez de
   * descartarse, porque es la regla que ya rige esa columna (`motorYSerieParaVehiculo`).
   */
  numMotor: string | null;
  numSerie: string | null;
  /**
   * Persona que gestiona el trámite (`nombreGestor`/`correoGestor` del reporte). PII. Opcionales y
   * `null` = el reporte no los trajo (pueden faltar hasta que se corrija el SP de FLIT): el sync NO
   * pisa con null un valor ya guardado.
   */
  nombreGestor?: string | null;
  correoGestor?: string | null;
  tipoPropiedad: string;
  compradores: CompradorFlit[];
  valorImpuestoLiquidado: number | null;
  /** Payload crudo completo, para trazabilidad (flit_raw). */
  raw: unknown;
  // Solo mock (el reporte real no los trae):
  marca?: string | null;
  linea?: string | null;
  processStatus?: number;
}

export interface RangoSync {
  /** yyyymmdd. Fecha desde la que se piden registros (la elige el usuario). */
  initialDate: string;
  /** yyyymmdd. Siempre hoy. */
  finalDate: string;
}

export interface FlitPort {
  /** Reporte de FLIT en el rango dado: TODOS los trámites, en cualquier estado. */
  obtenerTramites(rango: RangoSync): Promise<TramiteFlit[]>;
  /** URL prefirmada para ver/descargar la factura de venta (S3), o null si el id no es válido. */
  obtenerUrlFactura(facturaId: string): Promise<string | null>;
  /**
   * Paso a Entregado. Integración de SOLO LECTURA: no hay endpoint de escritura en FLIT, así que
   * es un no-op (la entrega se registra localmente). Se conserva por la compuerta.
   */
  marcarEntregado(idFlit: string): Promise<void>;
}

/** Resultado de una corrida de sincronización (para la respuesta del trigger manual y logs). */
export interface ResultadoSync {
  tramitesLeidos: number;
  tramitesNuevos: number;
  tramitesActualizados: number;
  /** Ya existían y llegaron IGUAL (sin diferencias): no dejan rastro de auditoría. */
  tramitesSinCambios: number;
  soatCreados: number;
  soatBloqueadosPorVin: number;
  impuestosCreados: number;
  /** Altas evitadas porque el vehículo ya tenía su impuesto del año pedido o pagado. */
  impuestosBloqueadosPorVehiculo: number;
  companiasFaltantes: number;
  organismosSinEmparejar: number;
  /** HU #13091: trámites que ya existen con `fuente='flit2'` (los trajo FLIT 2): este sync no los toca. */
  tramitesOmitidosOtraFuente: number;
  ejecutadoEn: string;
}
