// FLITO — puerto de integración con FLIT. Portado de packages/server/src/puertos.
//
// FLIT es de SOLO LECTURA para FLITO: el reporte trae TODOS los trámites en cualquier estado y esa
// es la fuente de verdad. El adaptador `http` consume el endpoint real (público); el `mock` lee de
// flito_mock_tramite para demo/tests. La sincronización solo pide "dame el reporte de este rango";
// cómo lo consigue el adaptador no es asunto suyo. Ver docs/integracion/integracionFlit.md.

/**
 * Normaliza un campo crudo de FLIT (1 o 2) a la convención de tres estados (Épica #14713, decisión 8):
 * clave ausente (`undefined`) → `undefined` (conservar); `null`, `''` o solo espacios → `null` (limpiar);
 * texto → recortado (escribir). Cualquier otro tipo es dato inválido del proveedor y cuenta como ausente:
 * un número donde iba texto no debe borrar lo que ya sabíamos.
 */
export function campoFlit(v: unknown): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  return t === '' ? null : t;
}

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
  /** null = vacío/blanco en el reporte. Nunca se persiste como `''` (Bug #15288). */
  vin: string | null;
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
   * Datos técnicos del vehículo que el reporte trae (HU #11906). Medido contra el reporte real
   * (2733 items): las tres claves vienen casi siempre como cadena, a veces vacía (10 en `cilindraje`,
   * 14 en `carroceria`, 0 en `tipoServicio`).
   *
   * **Convención de tres estados (Épica #14713, decisión 8 del humano: «FLIT manda»).** Rige para
   * estos campos del vehículo (`cilindraje`, `carroceria`, `tipoServicio`, `clase`, `numMotor`,
   * `numSerie`, y `marca`/`linea` cuando vienen) y la usa `setVehiculoDesdeFlit`:
   *   - `string`    → FLIT trae valor: se escribe si difiere del guardado.
   *   - `null`      → FLIT manda la clave VACÍA (`''`, solo espacios o `null` en el JSON): se escribe NULL.
   *   - `undefined` → la clave NO viene en el reporte: se conserva lo guardado.
   * Un valor que no cabe en su columna es dato inválido, no un vacío: el adaptador lo descarta a
   * `undefined` (con warn sin el valor) para no borrar lo guardado por un error del proveedor.
   * Excepciones que NO siguen la convención (sus vacíos conservan): la placa (Bug #13585 / RN-04 de
   * FLIT 2), el titular (`compradores` → `owner_*`, RN-14 de FLIT 2) y el motor/serie (columnas
   * compartidas con el RUNT, HU #12401): el adaptador sí distingue `null`/`undefined`, pero el sync
   * solo escribe estos tres con valor.
   */
  cilindraje?: string | null;
  carroceria?: string | null;
  tipoServicio?: string | null;
  /**
   * Clase del vehículo (campo `clase` del reporte; Épica #14713, decisión 4 del humano). Misma convención de tres
   * estados que los de arriba; lo que no cabe en `vehicles.vehicle_class` (50) se descarta (`undefined`). FLIT manda:
   * con valor sobrescribe la clase guardada (la regla de motos ≤125 cc del impuesto la lee) y vacía la limpia.
   */
  clase?: string | null;
  /**
   * Número de motor y de serie (Bug #12643). Vienen del reporte de FLIT como `numeroMotor` /
   * `numeroSerie` y aterrizan en `vehicles.num_motor` / `num_serie`, las MISMAS columnas que
   * escribe el RUNT (HU #12401): FLIT es la fuente por defecto y el RUNT completa donde ya escribe.
   *
   * El adaptador los entrega en tres estados, pero el sync es la EXCEPCIÓN: con valor sobrescribe, y vacío
   * (`null`) o ausente (`undefined`) conservan lo guardado, que puede venir del RUNT (decisión del hilo,
   * Épica #14713). Lo que no cabe en la columna se RECORTA a 50 en vez de descartarse, porque es la regla
   * que ya rige esa columna (`motorYSerieParaVehiculo`).
   */
  numMotor?: string | null;
  numSerie?: string | null;
  /**
   * Persona que gestiona el trámite (`nombreGestor`/`correoGestor` del reporte). PII. Misma convención de
   * tres estados que los datos del vehículo (Épica #14713): `undefined` = el reporte no trae la clave
   * (pueden faltar hasta que se corrija el SP de FLIT) y se conserva lo guardado; `null` = FLIT la manda
   * vacía y se limpia; texto = se escribe. Lo que no cabe en su columna, o un correo con formato inválido,
   * se trata como ausente (`gestorSiViene`).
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
  // Épica #14782 (ADR-0057): se retiró `marcarEntregado` (era un no-op). FLITO no escribe estado en FLIT: arma un
  // lote que FLIT 2 aplica (`flito-lotes`).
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
