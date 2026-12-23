// FLITO — el archivo `.xlsx` de las colas de SOAT e Impuestos (Feature #11908, HU #11909, #11934;
// Bug #12642: la variante AMPLIADA con datos de pago y trazabilidad; HU #14294: las columnas de factura
// de Impuestos).
//
// Las dos colas comparten la MISMA base: veintisiete columnas del vehículo y de su titular, y SOAT
// exporta exactamente esas. Impuestos añade después de `NumeroSerie` tres datos de la factura de venta
// que SOAT no lleva (HU #14294, `COLUMNAS_FACTURA_IMPUESTOS_EXPORT`). La base vive aquí y no duplicado en cada módulo por el motivo que la HU deja escrito y que ya se ha cumplido antes
// en este repo: dos listas de columnas copiadas divergen en el cambio siguiente —alguien añade una
// columna donde está trabajando y no en la otra— y a partir de ahí el mismo botón produce dos
// archivos distintos según la pantalla. El precedente de directorio compartido es
// `shared/soportes/soportes-consulta.ts`, que resolvió lo mismo con los soportes de los dos módulos.
//
// Lo que NO vive aquí: de dónde sale cada valor. Eso es de cada módulo —el SOAT lee los datos del
// trámite por lote y reconcilia, el impuesto los tiene 1:1— y por eso cada uno tiene su
// `*.export.service.ts`. Lo que sí es compartido y tampoco vive aquí: CÓMO se derivan las seis
// columnas calculadas y las nueve claves de `flit_raw`, que están en `cola-flito-derivados.ts`
// —funciones puras, comprobables sin generar un archivo—.
//
// Aquí solo está lo que el archivo TIENE que compartir para no divergir: qué columnas hay, cómo se
// llaman, cómo se sella el nombre del archivo, qué error corta el export y —desde la corrección del
// gate de seguridad— la CUOTA, que es compartida por el mismo motivo que el tope: lo que se está
// racionando es el heap de UN proceso. Ver `exportColaLimiter` al final.

import rateLimit from 'express-rate-limit';
import { makeStore, userOrIpKey } from '../middleware/rateLimiter.js';
import { TZ_COLOMBIA } from '../utils/fecha-rango.js';

/**
 * Las VEINTISIETE columnas del archivo, en su orden exacto (HU #12403; antes eran veinticinco, HU
 * #11934, y antes once, HU #11909).
 *
 * Es una LISTA BLANCA escrita a mano, igual que `COLUMNAS_EXPORT` de comparendos y por lo mismo: una
 * columna personal que alguien añada mañana a la proyección de la cola no puede aparecer en un
 * archivo que sale del perímetro por el mero hecho de existir. `Object.keys(fila)` daría lo
 * contrario — y las celdas más sensibles de esta hoja (nombre, documento, correo, dirección) hacen
 * que esa diferencia no sea académica.
 *
 * **Las cabeceras van en CamelCase, literalmente como están escritas aquí.** Es la plantilla del
 * cliente, no una convención nuestra: la regla de «MAYÚSCULAS y sin tildes» era de las once columnas
 * de la HU #11909 y NO aplica a esta lista. `N_I` con guion bajo, `CapacidadCargaOPasajeros` y
 * `OrganismoDettoCiudad` sin separador: quien las «normalice» rompe la carga en el sistema del
 * cliente, que empareja por el texto exacto.
 *
 * Lo que esta lista sigue SIN tener, y no por olvido: la fecha de creación (aunque el filtro sea por
 * ella), el valor pagado y el proveedor. Son los tres de la operación de FLITO; el archivo describe
 * el vehículo y a su titular.
 *
 * Quien lea este archivo desde fuera tiene que localizar las columnas POR EL TEXTO de la cabecera y
 * no por su posición: el orden es contrato de la HU, pero es el texto lo que se mantiene estable si
 * algún día se inserta una columna.
 *
 * **`key` es lo que empareja el valor con su columna, no `header`.** ExcelJS escribe cada fila
 * buscando `fila[col.key]`, así que permutar dos `header` sin permutar sus `key` produce un archivo
 * con las cabeceras correctas y los VALORES cruzados: el aserto de cabeceras sigue verde. Por eso la
 * suite comprueba además cada valor bajo su propia cabecera, con 27 centinelas distinguibles.
 *
 * **`NumeroMotor` y `NumeroSerie` van AL FINAL (HU #12403), y no junto a `Vin`, que es donde un
 * lector las buscaría.** Es la plantilla del cliente otra vez: empareja por texto, pero las 25
 * anteriores ya están cargadas en su sistema y lo que menos cuesta es añadir por la derecha. Las
 * dos salen de `vehicles.num_motor` / `vehicles.num_serie` en las DOS colas y para los DOS
 * orígenes del SOAT —las escribe el RUNT (HU #12401 en SOAT, #12402 en Impuestos) en la misma
 * tabla; FLIT no las manda—, así que no dependen de `flit_raw` ni de la bifurcación por `origen`.
 */
export const COLUMNAS_COLA_EXPORT: { header: string; key: string; width: number }[] = [
  { header: 'Vin', key: 'vin', width: 20 },
  { header: 'Placa', key: 'placa', width: 12 },
  { header: 'Modelo', key: 'modelo', width: 10 },
  { header: 'Servicio', key: 'servicio', width: 14 },
  { header: 'Marca', key: 'marca', width: 18 },
  { header: 'Linea', key: 'linea', width: 20 },
  { header: 'Clase', key: 'clase', width: 18 },
  { header: 'Carroceria', key: 'carroceria', width: 18 },
  { header: 'Cilindraje', key: 'cilindraje', width: 12 },
  { header: 'CapacidadCargaOPasajeros', key: 'capacidadCargaOPasajeros', width: 26 },
  { header: 'Puertas', key: 'puertas', width: 10 },
  { header: 'OrganismoDetto', key: 'organismoDetto', width: 30 },
  { header: 'N_I', key: 'nI', width: 14 },
  { header: 'ClaseDeInterlocutor', key: 'claseDeInterlocutor', width: 20 },
  { header: 'NombrePila', key: 'nombrePila', width: 24 },
  { header: 'Apellidos', key: 'apellidos', width: 24 },
  { header: 'RazonSocial', key: 'razonSocial', width: 36 },
  { header: 'ClaseId', key: 'claseId', width: 10 },
  { header: 'NumeroId', key: 'numeroId', width: 16 },
  { header: 'Direccion', key: 'direccion', width: 36 },
  { header: 'Municipio', key: 'municipio', width: 20 },
  { header: 'Departamento', key: 'departamento', width: 20 },
  { header: 'Celular', key: 'celular', width: 16 },
  { header: 'Correo', key: 'correo', width: 32 },
  { header: 'OrganismoDettoCiudad', key: 'organismoDettoCiudad', width: 22 },
  { header: 'NumeroMotor', key: 'numeroMotor', width: 18 },
  { header: 'NumeroSerie', key: 'numeroSerie', width: 22 },
];

/**
 * Las TRES columnas de la factura de venta, solo de Impuestos y en este orden, después de `NumeroSerie`
 * (HU #14294). Lista aparte: `COLUMNAS_COLA_EXPORT` es también la hoja de SOAT y sigue midiendo 27.
 * Las celdas son {@link CeldasFacturaImpuestos}; los textos son la plantilla del cliente, como arriba.
 */
export const COLUMNAS_FACTURA_IMPUESTOS_EXPORT: { header: string; key: string; width: number }[] = [
  { header: 'NumeroFactura', key: 'numeroFactura', width: 20 },
  { header: 'FechaFactura', key: 'fechaFactura', width: 14 },
  { header: 'AvaluoComercial', key: 'avaluoComercial', width: 18 },
];

/**
 * Las dos columnas que valen SIEMPRE lo mismo, sea cual sea la fila.
 *
 * No salen de ninguna tabla y no se calculan: la plantilla del cliente las pide con un valor fijo.
 * Están en una constante compartida —y no como literales dentro de cada `*.export.service.ts`—
 * porque son dos, están en dos archivos y el día que el cliente cambie una, cambiarla en un solo
 * servicio produciría dos `.xlsx` distintos del mismo documento sin que nada fallara.
 *
 * Son de tipo texto a propósito: `Puertas` es `'4'` y no `4`. La hoja entera es texto ya formateado
 * (ver {@link FilaColaExport}), y un número suelto en una columna que el cliente lee como cadena se
 * alinea distinto y se importa distinto.
 *
 * **`puertas` dejó de valer «siempre» con la HU #11966, y solo para la cola de SOAT**: una fila
 * `origen='cliente'` publica el dato del RUNT (`vehicles.puertas`) o una celda vacía. Sigue aquí
 * porque es el valor de TODAS las filas de trámite y de todas las de Impuestos, que no tiene canal
 * Cliente. Quien la lea sin mirar el `origen` vuelve a publicar la constante como si fuera un dato.
 */
export const CONSTANTES_COLA_EXPORT = {
  puertas: '4',
  nI: 'IMPORTADO',
} as const;

/**
 * Una fila del archivo, con las claves de {@link COLUMNAS_COLA_EXPORT}.
 *
 * Extiende `Record<string, string | null>` por dos motivos, y el segundo es el que importa: el
 * primero es que `sendExcel` recibe `Record<string, unknown>[]`; el segundo es que la firma cierra
 * los VALORES a `string | null`, de modo que un `Date`, un número o un objeto no pueden acabar en
 * una celda por accidente. Todo lo que entra en esta hoja es texto ya formateado o vacío — y eso
 * importa el doble desde que seis columnas salen de un `jsonb` de un tercero.
 */
export interface FilaColaExport extends Record<string, string | null>, CeldasColaExport {}

/**
 * Las VEINTISIETE celdas del archivo del gestor, sin la firma de índice (Bug #12642).
 *
 * Se separan de {@link FilaColaExport} para que la fila AMPLIADA pueda extenderlas: una interfaz
 * cuyo índice cierra los valores a `string | null` no admite un hijo con `number` en dos claves, y
 * `ValorPagado` tiene que ser número (ver {@link CeldasPagoSoat}). Las 27 siguen siendo texto o vacío.
 */
export interface CeldasColaExport {
  vin: string | null;
  placa: string | null;
  /** El AÑO-modelo (`flit_raw->>'modeloAno'`). NO la línea comercial: ver `CLAVES_FLIT_RAW`. */
  modelo: string | null;
  servicio: string | null;
  marca: string | null;
  /** La LÍNEA comercial (`flit_raw->>'modelo'`). El nombre de la clave de FLIT engaña. */
  linea: string | null;
  clase: string | null;
  carroceria: string | null;
  cilindraje: string | null;
  capacidadCargaOPasajeros: string | null;
  puertas: string | null;
  organismoDetto: string | null;
  nI: string | null;
  claseDeInterlocutor: string | null;
  nombrePila: string | null;
  apellidos: string | null;
  razonSocial: string | null;
  claseId: string | null;
  numeroId: string | null;
  direccion: string | null;
  /**
   * Antes se llamaba `CIUDAD`. **Dos fuentes desde la HU #11966, según el `origen` de la fila:**
   * `flito_tramites.ciudad` para el trámite, `flito_compradores.municipio` —el domicilio del
   * titular— para el canal Cliente.
   */
  municipio: string | null;
  /**
   * Igual que `municipio`: para el trámite es la jurisdicción del organismo
   * (`flit_raw->>'departamentoTransito'`) y para el canal Cliente es el DOMICILIO del titular. Los
   * dos están declarados en {@link CAMPOS_PII_COLA_EXPORT} desde la HU #11966.
   */
  departamento: string | null;
  celular: string | null;
  correo: string | null;
  organismoDettoCiudad: string | null;
  /** `vehicles.num_motor` (HU #12403). Tal cual lo dejó el RUNT; vacío si no hay dato. */
  numeroMotor: string | null;
  /** `vehicles.num_serie` (HU #12403). NO es el VIN: son dos identificadores distintos del RUNT. */
  numeroSerie: string | null;
  /** Épica #15142: `Sí` / `No` (nunca el dibujo). */
  prenda?: string | null;
}

/**
 * Columnas personales que este archivo entrega, con el nombre que tienen en la BASE (Ley 1581
 * art. 17).
 *
 * Se declara aquí, junto a las columnas, para que quien toque {@link COLUMNAS_COLA_EXPORT} vea en la
 * misma pantalla lo que el `pii_access_log` va a tener que decir. Es la lista del EXPORT y no la de
 * la cola: son lecturas distintas y declarar de más hace que `campos_accedidos` deje de decir la
 * verdad, que es lo único que ese registro tiene que hacer.
 *
 * **`nombre_completo` ENTRA con la HU #11934, y es el cambio de esta lista.** La HU #11909 lo dejó
 * fuera con un argumento correcto para su hoja —«lleva la CÉDULA del propietario y no su nombre»— y
 * ese argumento dejó de ser cierto: `NombrePila`, `Apellidos` y `RazonSocial` publican el nombre del
 * titular. Sin esta línea el registro mentiría POR OMISIÓN justo en lo que la HU añade, que es
 * textualmente el motivo por el que se dejó fuera antes.
 *
 * Que el nombre venga ahora de `flito_tramites.flit_raw` y no de `flito_compradores.nombre_completo`
 * NO cambia la declaración: `campos_accedidos` describe QUÉ dato personal salió del perímetro, no de
 * qué columna se leyó. El vocabulario tiene que ser el del resto del `pii_access_log` —donde el
 * nombre de una persona es `nombre_completo` en cinco módulos— o la tabla deja de ser consultable.
 *
 * `ciudad` conserva el nombre de la COLUMNA aunque la cabecera del archivo sea ahora `Municipio`:
 * esta lista se cruza con la base, no con la plantilla del cliente.
 *
 * **`Departamento` ENTRA con la HU #11966, y es la corrección del párrafo anterior.** Hasta esta HU
 * la columna salía siempre de `flit_raw->>'departamentoTransito'` —la jurisdicción del ORGANISMO,
 * que acompaña a `OrganismoDetto` y a `OrganismoDettoCiudad`— y por eso se dejó fuera con el
 * argumento de que no es un dato del titular. Aquel párrafo escribió además su propio disparador:
 * «si algún día se cambiara por un departamento de la dirección, tendría que entrar aquí en la misma
 * edición». **Ese día es hoy, para la mitad Cliente del archivo**: una fila `origen='cliente'` no
 * tiene trámite y publica `flito_compradores.departamento`, que es el DOMICILIO del titular. Que la
 * mitad de trámite siga siendo jurisdicción no cambia la declaración —el archivo es uno y sale
 * entero del perímetro—, y declarar de menos es lo que este archivo prohíbe. Lo mismo `municipio`,
 * que para el canal deja de ser `flito_tramites.ciudad`.
 *
 * **`nombres`, `apellidos` y `razon_social` entran con la misma HU y en la misma edición.** El
 * nombre del titular ya se declaraba como `nombre_completo` desde la #11934 —el vocabulario del
 * `pii_access_log` es el de la base, y ahí el nombre de una persona es `nombre_completo` en cinco
 * módulos—, pero desde esta HU el archivo lee TRES columnas nuevas de `flito_compradores` que
 * contienen ese nombre. Se declaran por su nombre real para que el registro se pueda cruzar con la
 * tabla, que es lo único que tiene que poder hacerse con él.
 *
 * **`tipo_documento` ENTRA con la HU #11947, y es el cambio de esta lista.** La columna `ClaseId` ya
 * salía en el archivo desde la #11934 sin constar aquí, y hasta ahora era una CONSECUENCIA de otro
 * dato —se deducía de si había apellido—, así que el registro podía leerse como que solo se publicaba
 * el nombre. Desde esta HU es un tipo de documento AFIRMADO por el origen (`flit_raw->>'tipo'`), que
 * es un dato del titular por derecho propio: dice si una persona se identifica con cédula, pasaporte
 * o cédula de extranjería —y esto último, en un archivo que sale del perímetro, es una condición
 * personal, no un formato—. Se declara con el nombre de columna del resto del `pii_access_log`
 * (`flito_compradores.tipo_documento`), no con el de la cabecera del archivo, por lo mismo que
 * `ciudad`: esta lista se cruza con la base, no con la plantilla del cliente.
 *
 * **`num_motor` y `num_serie` ENTRAN con la HU #12403, por lo mismo que `placa` y `vin`.** Son
 * identificadores del vehículo que el RUNT ata a su propietario: indirectos, pero identificadores
 * (Ley 1581, dato personal = el que permite asociar a una persona). Se declaran con el nombre de
 * columna de `vehicles`, no con la cabecera del archivo.
 */
export const CAMPOS_PII_COLA_EXPORT = [
  'nombre_completo', 'nombres', 'apellidos', 'razon_social',
  'numero_documento', 'tipo_documento', 'correo', 'celular', 'direccion', 'placa',
  'vin', 'ciudad', 'municipio', 'departamento', 'num_motor', 'num_serie',
] as const;

// ─────────────────────────── El archivo AMPLIADO (Bug #12642) ────────────────────────────────────
//
// Operaciones necesita, sobre las MISMAS filas, lo que el archivo del gestor deja fuera a propósito:
// el valor pagado, las fechas de solicitud y pago y la trazabilidad (quién gestiona, qué dijo el RUNT,
// cuándo se cargó el comprobante). No se añaden a `COLUMNAS_COLA_EXPORT` —esa lista es la plantilla
// del cliente y su frontera («el archivo describe el vehículo y a su titular») sigue en pie— sino que
// van en listas blancas APARTE que la ruta concatena solo cuando el cuerpo trae `incluirPago: true` y
// el actor tiene la función `<modulo>.excel.exportar_pago`. Sin el parámetro, el archivo no las lleva
// ni las lee.
//
// Van AL FINAL, a la derecha de `NumeroSerie` (en Impuestos, de las tres de factura), por el mismo motivo por el que motor y serie fueron al
// final en la HU #12403: el cliente empareja por texto y ya tiene las 27 cargadas; añadir por la
// derecha es lo que menos le cuesta. Y son dos listas —una por cola— porque las dos colas NO pagan lo
// mismo: el SOAT tiene póliza, proveedor y vigencia del RUNT; el impuesto tiene liquidación, modalidad
// y marca por diferencia. Forzar una sola lista dejaría celdas siempre vacías en una de las dos hojas.

/** Las TRECE columnas de pago y trazabilidad del SOAT, en su orden exacto, después de `NumeroSerie`. */
export const COLUMNAS_PAGO_SOAT_EXPORT: { header: string; key: string; width: number }[] = [
  { header: 'Estado', key: 'estado', width: 14 },
  { header: 'FechaSolicitud', key: 'fechaSolicitud', width: 18 },
  { header: 'FechaPago', key: 'fechaPago', width: 18 },
  { header: 'ValorPagado', key: 'valorPagado', width: 14 },
  { header: 'NumeroPoliza', key: 'numeroPoliza', width: 20 },
  { header: 'Gestor', key: 'gestor', width: 24 },
  { header: 'MotivoNovedad', key: 'motivoNovedad', width: 36 },
  { header: 'VigenciaRunt', key: 'vigenciaRunt', width: 14 },
  { header: 'VenceEl', key: 'venceEl', width: 12 },
  { header: 'PolizaRunt', key: 'polizaRunt', width: 20 },
  { header: 'VerificadaEn', key: 'verificadaEn', width: 18 },
  { header: 'FechaCreacion', key: 'fechaCreacion', width: 18 },
  { header: 'FechaCargaComprobante', key: 'fechaCargaComprobante', width: 22 },
];

/** Las DOCE columnas de pago y trazabilidad de Impuestos (la última, HU #12833), en su orden exacto, después de `AvaluoComercial`. */
export const COLUMNAS_PAGO_IMPUESTOS_EXPORT: { header: string; key: string; width: number }[] = [
  { header: 'Estado', key: 'estado', width: 14 },
  { header: 'FechaSolicitud', key: 'fechaSolicitud', width: 18 },
  { header: 'FechaLiquidacion', key: 'fechaLiquidacion', width: 18 },
  { header: 'ValorLiquidado', key: 'valorLiquidado', width: 14 },
  { header: 'ValorPagado', key: 'valorPagado', width: 14 },
  { header: 'FechaPago', key: 'fechaPago', width: 18 },
  { header: 'MarcadoPorDiferencia', key: 'marcadoPorDiferencia', width: 20 },
  { header: 'Modalidad', key: 'modalidad', width: 14 },
  { header: 'Gestor', key: 'gestor', width: 16 },
  { header: 'MotivoNovedad', key: 'motivoNovedad', width: 36 },
  { header: 'FechaCreacion', key: 'fechaCreacion', width: 18 },
  // HU #12833 (AC4): «Sí» solo con análisis terminado y dirección pendiente; si no, vacía.
  { header: 'Dirección sin confirmar', key: 'direccionSinConfirmar', width: 22 },
];

/**
 * Las columnas del archivo según la cola y lo que se pidió. SOAT: las 27, más las 13 de pago si se
 * piden. Impuestos: las 27 y las 3 de factura, más las 12 de pago si se piden. Devuelve un arreglo NUEVO
 * salvo en SOAT sin pago: `COLUMNAS_COLA_EXPORT` no se muta nunca (los tests exigen que siga midiendo 27).
 */
/** Épica #15142: columna Prenda (Sí/No) al final de las 27, antes de factura/pago. */
export const COLUMNAS_PRENDA_EXPORT: { header: string; key: string; width: number }[] = [
  { header: 'Prenda', key: 'prenda', width: 10 },
];

export function columnasColaExport(
  modulo: 'soat' | 'impuestos',
  incluirPago: boolean,
  conPropietario = true,
): { header: string; key: string; width: number }[] {
  if (modulo === 'impuestos') {
    return [...COLUMNAS_COLA_EXPORT, ...COLUMNAS_PRENDA_EXPORT, ...COLUMNAS_FACTURA_IMPUESTOS_EXPORT, ...(incluirPago ? COLUMNAS_PAGO_IMPUESTOS_EXPORT : [])];
  }
  const base = conPropietario
    ? [...COLUMNAS_COLA_EXPORT, ...COLUMNAS_PRENDA_EXPORT]
    : [...COLUMNAS_COLA_EXPORT.filter((c) => !CLAVES_PROPIETARIO_EXPORT.has(c.key)), ...COLUMNAS_PRENDA_EXPORT];
  return incluirPago ? [...base, ...COLUMNAS_PAGO_SOAT_EXPORT] : base;
}

/**
 * Épica #14821 (R3): las columnas del titular en el archivo de SOAT. Sin `propietario: true` en el body no salen
 * (ni cabecera ni celda), y la fila no las lleva. El resto del archivo describe el vehículo.
 */
export const CLAVES_PROPIETARIO_EXPORT: ReadonlySet<string> = new Set([
  'nombrePila', 'apellidos', 'razonSocial', 'claseDeInterlocutor', 'claseId', 'numeroId',
  'direccion', 'municipio', 'departamento', 'celular', 'correo',
]);

/**
 * Las celdas de la factura de venta de Impuestos (HU #14294). `avaluoComercial` es NÚMERO, con sus
 * decimales, por lo mismo que {@link CeldasPagoSoat}: en texto no suma. `null` si el dato no es fiable.
 */
export interface CeldasFacturaImpuestos {
  numeroFactura: string | null;
  /** Texto `YYYY-MM-DD`, no una fecha nativa de Excel. */
  fechaFactura: string | null;
  avaluoComercial: number | null;
}

/**
 * Las celdas de pago del SOAT. Fechas como texto `YYYY-MM-DD HH:mm` en hora de Colombia
 * ({@link celdaInstante}); `venceEl` es `date` y va `YYYY-MM-DD` ({@link celdaFecha}).
 *
 * **`valorPagado` es NÚMERO y no texto**, a diferencia de todo lo demás de esta hoja: un Excel de
 * conciliación con el importe en texto no suma, no ordena ni filtra por rango — deja de servir para
 * lo que Operaciones lo pidió. Es la misma decisión que el export de comparendos. `null` si no hay.
 */
export interface CeldasPagoSoat {
  estado: string | null;
  fechaSolicitud: string | null;
  fechaPago: string | null;
  valorPagado: number | null;
  numeroPoliza: string | null;
  /** El nombre del proveedor, o «Operaciones» si la solicitud la asumió Operaciones. */
  gestor: string | null;
  motivoNovedad: string | null;
  vigenciaRunt: string | null;
  venceEl: string | null;
  polizaRunt: string | null;
  verificadaEn: string | null;
  fechaCreacion: string | null;
  /** `flito_soportes.subido_en` de la factura del SOAT más reciente no descartada; vacía si no hay. */
  fechaCargaComprobante: string | null;
}

/** Las celdas de pago de Impuestos. Mismas reglas de fecha y número que {@link CeldasPagoSoat}. */
export interface CeldasPagoImpuestos {
  estado: string | null;
  fechaSolicitud: string | null;
  fechaLiquidacion: string | null;
  valorLiquidado: number | null;
  valorPagado: number | null;
  fechaPago: string | null;
  /** Texto «Sí»/«No»: es lo que un lector filtra; un booleano crudo se importa como TRUE/FALSE. */
  marcadoPorDiferencia: string | null;
  modalidad: string | null;
  /** «Operaciones» o «Organismo»: el gestor de impuestos es por organismo, no hay tabla de proveedor. */
  gestor: string | null;
  motivoNovedad: string | null;
  fechaCreacion: string | null;
  /** HU #12833: «Sí» si el análisis terminó y la dirección quedó pendiente de revisión; `null` en otro caso. */
  direccionSinConfirmar: string | null;
}

/** Una fila del archivo AMPLIADO del SOAT: las 27 del gestor más las 13 de pago. */
export interface FilaColaExportPagoSoat extends Record<string, string | number | null>, CeldasColaExport, CeldasPagoSoat {}

/** Una fila del archivo de Impuestos: las 27 del gestor más las 3 de factura. */
export interface FilaColaExportImpuestos extends Record<string, string | number | null>, CeldasColaExport, CeldasFacturaImpuestos {}

/** Una fila del archivo AMPLIADO de Impuestos: las 27 del gestor, las 3 de factura y las 12 de pago. */
export interface FilaColaExportPagoImpuestos extends Record<string, string | number | null>, CeldasColaExport, CeldasFacturaImpuestos, CeldasPagoImpuestos {}

/**
 * Columnas de la BASE que el archivo AMPLIADO del SOAT entrega ADEMÁS de {@link CAMPOS_PII_COLA_EXPORT}.
 *
 * Van en una lista aparte y NO dentro de `CAMPOS_PII_COLA_EXPORT` porque aquella describe el archivo
 * de 27 columnas y declarar de más hace que `campos_accedidos` deje de decir la verdad, que es lo
 * único que ese registro tiene que hacer. La ruta las concatena SOLO cuando el archivo salió ampliado
 * y marca además `resultado=ampliado`, de modo que quien lea el registro sepa qué versión se llevó
 * alguien sin tener que contar campos.
 *
 * Son datos de la OPERACIÓN y no del titular, pero salen del perímetro en el mismo archivo que la
 * cédula y con ella se cruzan: el valor pagado por un vehículo concreto de una persona concreta es un
 * dato que se declara. Nombres de columna de la base, no cabeceras del archivo.
 */
export const CAMPOS_COLA_EXPORT_PAGO_SOAT = [
  'estado', 'enviado_en', 'pagado_en', 'valor_pagado', 'numero_poliza', 'proveedor_soat_id',
  'gestion_operaciones', 'motivo_rechazo', 'estado_vigencia', 'vence_el', 'poliza_runt',
  'verificada_en', 'created_at', 'subido_en',
] as const;

/** Igual que {@link CAMPOS_COLA_EXPORT_PAGO_SOAT}, para las columnas de pago de `flito_impuestos`. */
export const CAMPOS_COLA_EXPORT_PAGO_IMPUESTOS = [
  'estado', 'enviado_en', 'liquidado_en', 'valor_liquidado', 'valor_pagado', 'pagado_en',
  'marcado_por_diferencia', 'modalidad_aplicada', 'gestion_operaciones', 'motivo_rechazo', 'created_at',
] as const;

/** Marcador de `resultado` en el rastro cuando el archivo salió con las columnas de pago. */
export const RESULTADO_EXPORT_AMPLIADO = 'ampliado';

/**
 * El nombre del organismo tal como se imprime: el alias, y si no lo hay, su código.
 *
 * `organismos_transito_config.alias` es NULLABLE. Sin este escalón, un organismo sin alias dejaría
 * la celda vacía teniendo el código a mano —que es un dato útil y el que aparece en el filtro— o,
 * peor, escribiría la cadena `"null"` si alguien resolviera el hueco con un `String()`. El orden es
 * el que sirve al lector: primero cómo se llama, y solo si no se sabe, cómo se identifica.
 *
 * **Desde la HU #11934 su único llamador es el ZIP de soportes** (`shared/soportes/soportes-zip.ts`,
 * que nombra las carpetas por organismo): la hoja de las colas ya no lleva el alias configurado en
 * FLITO, sino `OrganismoDetto` —el nombre CRUDO que manda FLIT, `flito_tramites.transito_nombre_flit`—
 * y `OrganismoDettoCiudad`, del catálogo. Se queda aquí y no se mueve al ZIP porque el ZIP la importa
 * a propósito para no divergir del `.xlsx`, y ese acuerdo tiene su propio test.
 */
export function organismoParaExport(alias: string | null, codigo: string | null): string | null {
  const nombre = alias?.trim();
  if (nombre) return nombre;
  const cod = codigo?.trim();
  return cod ? cod : null;
}

/**
 * Un valor de texto tal como va a la celda: el propio texto, o VACÍO si no hay dato (AC7).
 *
 * `null` viaja como `null` y ExcelJS deja la celda sin escribir. Nunca `"—"` —eso lo pinta la
 * interfaz, no el backend (`flito-soat.service.ts`, comentario de los datos técnicos)—, nunca
 * `"null"` y nunca `String(null)`: una celda vacía se filtra en Excel y un texto de relleno no, y
 * además un guion en la columna `NumeroId` de un archivo que alguien va a conciliar es un dato
 * inventado con aspecto de cierto. Misma regla que `flito-comparendos.export.service.ts`.
 *
 * La cadena vacía y la que solo tiene espacios se tratan como ausencia por lo mismo: `" "` en una
 * celda es indistinguible de vacío a la vista y distinto al filtrar.
 */
export function celdaTexto(valor: string | null | undefined): string | null {
  if (valor === null || valor === undefined) return null;
  const limpio = valor.trim();
  return limpio === '' ? null : limpio;
}

/**
 * Un `timestamptz` tal como va a la celda: `YYYY-MM-DD HH:mm` en hora de COLOMBIA, o vacío (Bug #12642).
 *
 * En hora de Colombia y no en la del servidor (UTC) por lo mismo que el sello del nombre del archivo:
 * quien concilia un pago hecho a las 9 de la mañana espera leer las 9. Se arma por PARTES con el
 * MISMO formateador que el sello del nombre (`FORMATO_SELLO`, declarado más abajo; gemelo del
 * `FORMATO_INSTANTE` de comparendos) porque el separador que ICU mete entre fecha y hora cambia
 * entre versiones y un `replace(', ', ' ')` que un día no case dejaría la coma en todas las celdas. El orden
 * ISO conserva además la ordenación alfabética = cronológica al filtrar en Excel.
 *
 * Texto y no `Date`: ExcelJS escribiría un `Date` como número de serie en UTC y la hoja mostraría la
 * hora del servidor, que es exactamente lo que se quiere evitar.
 */
export function celdaInstante(valor: Date | string | null | undefined): string | null {
  if (valor === null || valor === undefined) return null;
  // No siempre es un `Date` aunque la columna lo sea: una fila que venga de una expresión cruda llega
  // como la cadena del driver (ver `aIso` en `shared/utils/fecha-rango.ts`).
  const fecha = valor instanceof Date ? valor : new Date(valor);
  if (Number.isNaN(fecha.getTime())) return null;
  const p: Record<string, string> = {};
  for (const parte of FORMATO_SELLO.formatToParts(fecha)) p[parte.type] = parte.value;
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

/**
 * Una columna `date` (sin hora, como `flito_soat.vence_el`) tal como va a la celda: `YYYY-MM-DD`.
 *
 * El driver devuelve `date` como cadena `YYYY-MM-DD` ya —no hay huso que convertir—, así que se
 * valida la forma y se pasa tal cual. Pasarla por {@link celdaInstante} la interpretaría como
 * medianoche UTC y la movería al día ANTERIOR en Colombia.
 */
export function celdaFecha(valor: string | Date | null | undefined): string | null {
  if (valor === null || valor === undefined) return null;
  if (valor instanceof Date) {
    if (Number.isNaN(valor.getTime())) return null;
    return valor.toISOString().slice(0, 10);
  }
  const texto = valor.trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(texto) ? texto : null;
}

/**
 * `numeric(14,2)` → número de Excel, o vacío. El API entrega los importes como cadena a propósito
 * (pasar un `numeric` por el `double` de JavaScript es cómo un importe pierde el último centavo), pero
 * un Excel de conciliación con la columna en texto no suma ni ordena. La conversión ocurre aquí, en
 * el borde donde el destino ya no es JSON. Una cadena que no sea un número deja la celda vacía —
 * nunca `NaN`, que ExcelJS escribiría como texto.
 */
export function celdaNumero(valor: string | number | null | undefined): number | null {
  if (valor === null || valor === undefined || valor === '') return null;
  const n = typeof valor === 'number' ? valor : Number(valor);
  return Number.isFinite(n) ? n : null;
}

/**
 * El sello de tiempo del nombre del archivo, en hora de COLOMBIA y no en la del servidor (UTC).
 *
 * Misma decisión que tomó el export de comparendos: quien descarga a las 9 de la mañana espera un
 * archivo que diga las 9. Se arma por PARTES y no recortando el `format()` porque el separador que
 * mete ICU entre fecha y hora cambia entre versiones —coma, espacio estrecho, espacio duro—, y un
 * `replace(', ', ' ')` que un día no case metería una coma dentro de una cabecera HTTP.
 */
const FORMATO_SELLO = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ_COLOMBIA,
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

/**
 * `<prefijo>_YYYYMMDD-HHmm.xlsx`.
 *
 * Lleva marca de tiempo porque un export se repite —se afina el filtro y se vuelve a bajar— y tres
 * archivos con el mismo nombre en la carpeta de descargas se convierten en `soat (2).xlsx`, que no
 * dice cuál es cuál.
 *
 * **No lleva NADA del filtro**, y aquí eso pesa más que en comparendos: el filtro `buscar` de estas
 * colas casa contra placa, VIN, nombre y cédula, así que meterlo en el nombre escribiría la cédula
 * de un titular en el sistema de archivos de quien descarga y en cualquier adjunto que reenvíe.
 *
 * Los dos prefijos de Finanzas (HU #12531) usan el mismo sello: mismo huso, misma forma, mismo
 * motivo para no llevar nada del filtro (`buscar` casa contra placa, VIN, nombre y documento).
 */
export type PrefijoExport = 'soat' | 'impuestos' | 'reporte-costos' | 'consolidado-costos';

export function nombreArchivoColaExport(prefijo: PrefijoExport, ahora: Date = new Date()): string {
  const p: Record<string, string> = {};
  for (const parte of FORMATO_SELLO.formatToParts(ahora)) p[parte.type] = parte.value;
  return `${prefijo}_${p.year}${p.month}${p.day}-${p.hour}${p.minute}.xlsx`;
}

/**
 * El filtro exportado se pasa del tope: no hay archivo (RN de la HU, ADR-0004 §2).
 *
 * **422 y no 400**: la petición está bien formada y el filtro es legítimo; lo que no cabe es el
 * RESULTADO. Esa diferencia es la que permite a la pantalla decir «acota el filtro» en vez de
 * «revisa lo que escribiste».
 *
 * **No dice cuántas filas hay.** No se sabe —la comprobación es `tope + 1`, así que el número exacto
 * ni se ha contado— y devolverlo convertiría el 422 en un contador de registros por filtro: quien no
 * puede llevarse los datos podría al menos preguntar «¿cuántos SOAT tiene esta compañía?» sin dejar
 * más rastro que un error. El mensaje dice el TOPE, que es el dato con el que el usuario actúa.
 *
 * **Es una clase propia y NO un `SoatError`/`ImpuestoError`, a propósito.** Esos dos llevan solo
 * `status` + `message` y sus `handleError` responden `{ error }` sin `codigo`; la pantalla decide
 * por `codigo`. Colgarlo de ellos obligaría a cambiar el sobre de error de todos los demás endpoints
 * de los dos módulos para servir a uno. El 422 lo emite el `catch` propio de cada ruta de export.
 */
export class ExportColaDemasiadoGrandeError extends Error {
  /** Lo que la pantalla lee para distinguir este 422 de cualquier otro. */
  readonly codigo = 'export_demasiado_grande';
  readonly status = 422;

  constructor(tope: number) {
    super(
      `El filtro aplicado supera las ${tope.toLocaleString('es-CO')} filas que admite un export. `
      + 'Acota la búsqueda —por estado, por compañía, por organismo o por fecha— y vuelve a intentarlo.',
    );
    this.name = 'ExportColaDemasiadoGrandeError';
  }
}

/**
 * La cuota del export de las DOS colas: 5 por minuto y usuario, en UNA sola bolsa compartida.
 *
 * ── Por qué una y no una por cola (corrección del gate de seguridad de la HU #11909) ─────────────
 *
 * La primera versión de esta HU le dio una bolsa a cada router, con el argumento de que «son dos
 * colas y dos pantallas, así que descargar la de impuestos no puede frenar la de SOAT». Ese
 * argumento es el CONTRARIO del que sostiene `FLITO_COLA_EXPORT_MAX_FILAS`, que es una sola perilla
 * para las dos precisamente porque «el presupuesto que se reparte es el del PROCESO, y el proceso es
 * uno» (`config/env.ts`). Un presupuesto de heap y dos bolsas de peticiones que lo llenan es la
 * misma contradicción escrita dos veces.
 *
 * Y no es teórica. `sendExcel` construye el workbook ENTERO en memoria, el API corre en una sola
 * instancia fork con `max_memory_restart: '512M'` (`ecosystem.config.cjs`) y ADR-0004 midió que con
 * el tope en 2 000 **cinco exports simultáneos suman +239 MB de los 262 disponibles** —23 MB de
 * margen, y el sexto ni siquiera está medido—. El limitador cuenta peticiones POR MINUTO, no en
 * vuelo, y la cuota es por usuario sin cota global: **una sola sesión** puede tener los cinco
 * construyéndose a la vez. Con dos bolsas nuevas, esa misma sesión pasa de 5 a 10 concurrentes
 * posibles y se come el margen entero. **Y desde la HU #11934 la hoja ya no tiene once columnas sino
 * veinticinco** —y veintisiete desde la #12403—, que es 1,8 veces la de quince con la que ADR-0004
 * hizo su medición: el argumento de la bolsa única no se ha aflojado con el cambio, se ha apretado. El propio ADR advierte además que a
 * esa escala manda el ruido del allocator y del GC tanto como el número de columnas.
 *
 * El segundo motivo es de privacidad, y es el mismo con el que comparendos razona su 5/min: la cuota
 * multiplicada por el tope ES el techo de extracción del módulo. Con una bolsa son 10 000 filas por
 * minuto y usuario; con dos, 20 000 — y cada fila de aquí lleva NOMBRE, documento, correo, teléfono y
 * dirección del titular, más PII por fila que la de comparendos.
 *
 * Lo que se paga es lo que decía aquel comentario: quien acaba de bajar cinco archivos de SOAT no
 * puede bajar el sexto de Impuestos hasta que pase el minuto. Es el intercambio correcto — el
 * recurso que se está racionando no es «la pantalla», es el heap del proceso, y es uno.
 *
 * ── Por qué es UNA INSTANCIA y no dos `rateLimit()` con la misma llave ───────────────────────────
 *
 * `makeStore` devuelve `undefined` cuando no hay Redis (desarrollo, CI, tests), y entonces
 * `express-rate-limit` crea un `MemoryStore` **por llamada**. Dos llamadas con el mismo
 * `keyGenerator` compartirían el nombre de la llave y NO el contador: el freno se vería idéntico en
 * el código y valdría el doble en ejecución. Por eso el middleware se construye aquí una vez y los
 * dos routers importan el MISMO objeto.
 *
 * ── Lo que este limitador NO hace ────────────────────────────────────────────────────────────────
 *
 * No acota la CONCURRENCIA (no es un semáforo) ni el volumen diario. ADR-0004 dejó las dos cosas
 * fuera de alcance a propósito, junto con el `WorkbookWriter` en streaming; esto es la cuota que el
 * ADR sí decide, aplicada al recurso que de verdad se comparte.
 *
 * Y NO toca la bolsa del export de comparendos (`rl:flito-comparendos-export:`), que es anterior y
 * vive en su módulo: unificarla también es una decisión sobre código que esta HU no trae.
 *
 * **Un 422 consume cuota igual que un 200, y no es un descuido**: `express-rate-limit` cuenta la
 * petición al entrar, antes del handler. Si el export demasiado grande saliera gratis, sondear el
 * tamaño de un filtro —«¿cuántos SOAT tiene esta compañía?»— sería ilimitado, que es justo la
 * pregunta que el 422 evita responder.
 *
 * `userOrIpKey` y no la IP pelada: varios usuarios de Operaciones salen por la misma IP corporativa,
 * y frenar por IP castigaría a la oficina entera por lo que hace una cuenta.
 */
export const exportColaLimiter = rateLimit({
  windowMs: 60_000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('flito-cola-export'),
  message: { error: 'Demasiados exports seguidos, espera 1 minuto' },
  store: makeStore('rl:flito-cola-export:'),
});
