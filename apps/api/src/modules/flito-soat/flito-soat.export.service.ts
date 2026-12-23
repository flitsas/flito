// FLITO SOAT — export a Excel de la cola filtrada (Feature #11908, HU #11909, #11934, #12403; Bug
// #12642: variante AMPLIADA con datos de pago, ver `flito-soat.export-pago.ts`).
//
// La segunda lectura de `flito_soat` del módulo, y no es la de `cola()`: aquella pagina y devuelve el
// DTO que pinta una pantalla; esta entrega el conjunto entero una sola vez y con las veintisiete
// columnas del archivo. Lo único que comparten —y por eso vive en el servicio del listado, no aquí— es
// `condicionesCola`/`conJoinsCola`: qué significa cada filtro y qué ve cada rol se decide en un solo
// sitio, o el `.xlsx` acabaría conteniendo algo distinto de lo que el visor enseña y nadie se
// enteraría hasta que un cliente comparase las dos cosas.
//
// ── Reglas ───────────────────────────────────────────────────────────────────────────────────────
//
// RN-E1  Las columnas son una LISTA BLANCA (`COLUMNAS_COLA_EXPORT`) y la proyección se escribe campo
//        a campo. Un `select()` sin proyección traería la fila entera de `flito_soat` —incluidos
//        `valor_pagado`, `proveedor_soat_id` y `extraccion`— y una columna personal que alguien
//        añada mañana al esquema no puede aparecer en un archivo que sale del perímetro por el mero
//        hecho de existir.
//
// RN-E2  TOPE DURO de filas (`FLITO_COLA_EXPORT_MAX_FILAS`, 2 000 por defecto). Por encima no se
//        entrega un archivo recortado: se lanza y no se genera nada. Un export truncado en silencio
//        es peor que un error — el usuario concilia contra un conjunto que cree completo.
//
// RN-E3  El tope se comprueba pidiendo `tope + 1` filas, no con un `count(*)` sobre el filtro: la
//        fila 2 001 ya contesta la pregunta y ahorra recorrer el filtro dos veces.
//
// RN-E4  La comprobación ocurre ANTES de que exista una sola fila del archivo, y eso no depende del
//        orden en que se escriba la ruta: esta función o devuelve las filas o lanza. Quien escriba
//        la ruta no puede invertirlo aunque quiera, porque `sendExcel` necesita unas filas que solo
//        existen si el tope se cumplió.
//
// El registro de acceso (Ley 1581 art. 17) lo pone la RUTA, como el resto de lecturas del módulo: es
// el borde HTTP quien sabe quién pidió el archivo. Este servicio no toca `req`.

import { and, desc, inArray, sql, type SQL } from 'drizzle-orm';
import type { PgSelect } from 'drizzle-orm/pg-core';
import { db } from '../../db/client.js';
import {
  flitoCompradores, flitoSoat, flitoTramites, organismosTransitoConfig, vehicles,
} from '../../db/schema.js';
import { env } from '../../config/env.js';
import {
  celdaTexto, CONSTANTES_COLA_EXPORT, ExportColaDemasiadoGrandeError, nombreArchivoColaExport,
  organismoParaExport, type FilaColaExport, type FilaColaExportPagoSoat,
} from '../../shared/export/cola-flito-excel.js';
import { celdasPagoSoat, COLUMNAS_PAGO_SOAT, fechasComprobantePorSoat } from './flito-soat.export-pago.js';
import {
  bloqueTitular, bloqueTitularDesdeComprador, bloqueTitularFlit2, celdaDesdeJson, ciudadDeOrganismo, claveTitular,
  expresionesFlitRaw, expresionTiposDocumentoFlit2, titularDeClave, TITULAR_VACIO, type BloqueTitular,
} from '../../shared/export/cola-flito-derivados.js';
import {
  comun, conJoinsCola, condicionesCola, ORIGEN_CLIENTE,
  type FiltrosCola, type SoatCtx,
} from './flito-soat.service.js';
import { textoExcelPrenda, tienePrendaDeLista } from '../flito-tramites/flito-prenda.js';

/**
 * Filtros que admite el export: los mismos de la cola SIN paginación.
 *
 * La resta es el contrato y no una omisión: un export no pagina —entrega el conjunto entero o
 * responde 422—, así que `page` y `pageSize` no son parámetros que se ignoren, son un 400. Que el
 * tipo los prohíba aquí es lo que impide que alguien los pase «por si acaso» desde la ruta y el
 * archivo salga con 50 filas presentándose como el conjunto completo.
 */
export type FiltrosExportSoat = Omit<FiltrosCola, 'page' | 'pageSize'>;

/**
 * Proyección del export, escrita una a una (RN-E1).
 *
 * Es DELIBERADAMENTE más estrecha que la de `cola()`: aquí no se leen `valorPagado`,
 * `proveedorSoatId`, `gestionOperaciones`, `motivoRechazo` ni `enviadoPorNombre`. No es ahorro, es
 * la frontera: lo que no sale de la base no se puede publicar por descuido más arriba, y esa es la
 * única defensa que sobrevive a que alguien añada una columna a `COLUMNAS_COLA_EXPORT`.
 *
 * `origen` sí se lee y no se imprime: decide POR QUÉ PADRE hay que buscar al propietario (ver
 * `propietariosDe`), exactamente como en `ensamblarCola`.
 */
const COLUMNAS_CONSULTA = {
  id: flitoSoat.id,
  origen: flitoSoat.origen,
  // El VIN de la SOLICITUD (`flito_soat.vin`, NOT NULL) y no el de `vehicles`, que es nullable: son
  // el mismo vehículo, pero solo uno de los dos garantiza que la celda tenga valor.
  vin: flitoSoat.vin,
  placa: vehicles.plate,
  // Los tres datos técnicos salen de `vehicles` y no de `flit_raw`, y es la única vía que sirve: las
  // filas del canal Cliente tienen `vehiculo_id` pero NO trámite, así que no tienen payload. El sync
  // ya los aterriza ahí (HU #11906) y el canal los escribe desde el RUNT (ADR-0010 §Decisión 4).
  carroceria: vehicles.carroceria,
  servicio: vehicles.tipoServicio,
  cilindraje: vehicles.cilindraje,
  // HU #12403: motor y serie van por la MISMA vía que los tres de arriba —`vehicles`, para los dos
  // orígenes— y no por `flit_raw`. Los escribe el sync de FLIT (`numeroMotor`/`numeroSerie`, Bug
  // #12643) para los de trámite, y el RUNT donde ya escribía (HU #12401: canal Cliente al radicar,
  // certificación de Impuestos y recorrido de vigencia). Fuera de `DatosDeTramite` a propósito: no
  // dependen de la bifurcación por `origen`.
  numMotor: vehicles.numMotor,
  numSerie: vehicles.numSerie,
  /**
   * Los SEIS de `vehicles` que la HU #11966 añade a la proyección, y que **solo se leen para filas
   * `origen = 'cliente'`** (ver `datosDeCanal`).
   *
   * `brand`/`model`/`year`/`vehicleClass` existían en la tabla desde siempre y hasta esta HU el
   * archivo no los miraba: la fila de trámite los saca de `flit_raw`, que es donde FLIT los manda y
   * con la normalización de FLIT. Se leen ahora porque el canal no tiene payload.
   *
   * **Ojo con el cruce de nombres, que ya tiene su párrafo en `CLAVES_FLIT_RAW`: `vehicles.model` es
   * la LÍNEA comercial y `vehicles.year` es el año.** El mapeo obvio (`Modelo ← vehicles.model`) mete
   * líneas comerciales en una columna de años y pasa cualquier aserto de cabeceras.
   *
   * Sigue siendo lista blanca escrita campo a campo (RN-E1): no aparecen `owner_name`,
   * `owner_document`, `notes` ni ninguna de las columnas de flota.
   */
  marca: vehicles.brand,
  linea: vehicles.model,
  anio: vehicles.year,
  clase: vehicles.vehicleClass,
  pasajerosSentados: vehicles.pasajerosSentados,
  puertas: vehicles.puertas,
  // **`flito_soat.organismo_codigo` y NO `flit_raw->>'codigoSecretaria'`** — ver `ciudadDeOrganismo`:
  // el del payload llega sin el cero de relleno en la mitad de las filas y dejaría la ciudad vacía
  // sin que nada fallara. Esta columna la normalizó el sync y existe también en el canal Cliente.
  organismoCodigo: flitoSoat.organismoCodigo,
  // El ALIAS del catálogo, para `OrganismoDetto` de las filas del canal: una fila del canal no tiene
  // FLIT y por tanto no tiene `transito_nombre_flit`. `conJoinsCola` ya hace `leftJoin` a
  // `organismos_transito_config`, así que esto no añade NI UNA consulta ni un join.
  organismoAlias: organismosTransitoConfig.alias,
} as const;

/**
 * Columnas de `flito_compradores` que el archivo necesita.
 *
 * **`nombre_completo` sigue SIN estar, y el argumento se CONSERVA y se AMPLÍA.** El nombre de una
 * fila de TRÁMITE sale de `flit_raw` —`nombres` y `apellidos` SEPARADOS, tal como los manda FLIT— y
 * esta columna es lo contrario, los dos fundidos en una sola cadena por `flit-http.adapter.ts:74`.
 * Partirla por el espacio para rellenar `NombrePila` y `Apellidos` sería una heurística sobre un
 * dato que ya viene desagregado en origen, y fallaría en cada nombre compuesto y en cada razón
 * social. Leerla «por si acaso» sería además traerse al proceso una copia peor del mismo dato
 * personal.
 *
 * **Lo que la HU #11966 añade son las columnas DESAGREGADAS que el canal sí guarda por separado**
 * (`nombres`, `apellidos`, `razon_social`) más `tipo_documento` —que es lo que CLASIFICA al titular
 * del canal, igual que `flit_raw->>'tipo'` clasifica al del trámite— y el domicilio
 * (`municipio`, `departamento`). Es exactamente la misma regla de antes con el otro origen: se lee
 * el dato partido, nunca la cadena fundida.
 */
const COLUMNAS_COMPRADOR = {
  id: flitoCompradores.id,
  tramiteId: flitoCompradores.tramiteId,
  soatId: flitoCompradores.soatId,
  tipoDocumento: flitoCompradores.tipoDocumento,
  nombres: flitoCompradores.nombres,
  apellidos: flitoCompradores.apellidos,
  razonSocial: flitoCompradores.razonSocial,
  // Bug #14491 (decisión del humano: FLIT 2 no entrega el nombre partido): el nombre del titular de
  // FLIT 2 —NombrePila de la natural, RazonSocial de la jurídica—, que solo guarda `nombre_completo`.
  // SOLO para compradores de un trámite `fuente = 'flit2'`: para FLIT 1 la base devuelve NULL y la
  // cadena fundida sigue sin entrar al proceso (el aserto de la HU #11934 sobre esta lectura).
  nombreCompletoFlit2: sql<string | null>`case when exists (select 1 from ${flitoTramites} where ${flitoTramites.id} = ${flitoCompradores.tramiteId} and ${flitoTramites.fuente} = ${'flit2'}) then ${flitoCompradores.nombreCompleto} end`,
  numeroDocumento: flitoCompradores.numeroDocumento,
  correo: flitoCompradores.correo,
  celular: flitoCompradores.celular,
  direccion: flitoCompradores.direccion,
  municipio: flitoCompradores.municipio,
  departamento: flitoCompradores.departamento,
  orden: flitoCompradores.orden,
} as const;

/**
 * Lo que devuelve esa proyección. Se escribe a mano —y no derivado de las columnas— porque derivarlo
 * pierde la nullabilidad (`['_']['data']` da el tipo base, no `string | null`), y aquí la
 * nullabilidad es justo lo que el AC7 obliga a respetar: `correo`, `celular` y `direccion` son
 * opcionales en la tabla y su ausencia tiene que llegar hasta la celda vacía. Las seis de la HU
 * #11966 son nullable por el mismo motivo, y además porque las ~7 052 filas del sync no las tienen.
 */
interface Comprador {
  id: string;
  tramiteId: string | null;
  soatId: string | null;
  tipoDocumento: string | null;
  nombres: string | null;
  apellidos: string | null;
  razonSocial: string | null;
  nombreCompletoFlit2: string | null;
  numeroDocumento: string;
  correo: string | null;
  celular: string | null;
  direccion: string | null;
  municipio: string | null;
  departamento: string | null;
  orden: number;
}

/**
 * Ordena los compradores de un mismo padre de forma ESTABLE: `orden asc, id asc`.
 *
 * `flito_compradores.orden` es `notNull().default(0)` y **no es único por trámite**: dos
 * copropietarios pueden compartir el 0. Sin el desempate por `id`, «el principal» sería quien
 * PostgreSQL devolviera primero, y dos exports del mismo filtro podrían traer cédulas distintas en
 * la misma fila sin que nada hubiera cambiado en la base.
 */
function principal(cs: Comprador[]): Comprador | undefined {
  return [...cs].sort((a, b) => (a.orden - b.orden) || a.id.localeCompare(b.id))[0];
}

/**
 * El propietario principal de cada SOAT del lote, por sus DOS vías.
 *
 * `flito_compradores` cuelga de dos padres desde la 0167, con un CHECK de «uno y solo uno»:
 *
 *   · las filas que vienen de un trámite cuelgan de `tramite_id`;
 *   · las del canal Cliente (`origen = 'cliente'`) tienen `tramite_id IS NULL` y cuelgan de
 *     `soat_id`.
 *
 * **Leer solo la primera vía es el fallo silencioso de esta HU**: las filas del canal saldrían en el
 * archivo con CEDULA, CORREO, TELEFONO y DIRECCION vacías, el `.xlsx` se abriría sin problema y
 * ningún aserto de columnas se enteraría. Es el mismo defecto que `ensamblarCola` ya tuvo que cerrar
 * en la cola, y por eso aquí se unen las dos igual que allí.
 *
 * La segunda consulta solo se hace si hay filas del canal en el lote: una selección de puro trámite
 * no paga una lectura más.
 */
async function propietariosDe(
  filas: { id: string; origen: string }[],
  tramites: TramiteDeSoat[],
): Promise<Map<string, Comprador>> {
  if (filas.length === 0) return new Map();

  const soatPorTramite = new Map(tramites.map((t) => [t.id, t.soatId]));
  const tramiteIds = tramites.map((t) => t.id);

  const porTramite = tramiteIds.length
    ? await db.select(COLUMNAS_COMPRADOR).from(flitoCompradores)
        .where(inArray(flitoCompradores.tramiteId, tramiteIds))
    : [];

  const idsCanal = filas.filter((f) => f.origen === ORIGEN_CLIENTE).map((f) => f.id);
  const porSoat = idsCanal.length
    ? await db.select(COLUMNAS_COMPRADOR).from(flitoCompradores)
        .where(inArray(flitoCompradores.soatId, idsCanal))
    : [];

  // Se AGRUPA primero y se elige después, en vez de quedarse con el primero que llegue: elegir al
  // vuelo dependería del orden en que la base devuelva las filas, que es justo lo que `principal()`
  // existe para no depender.
  const porSoatId = new Map<string, Comprador[]>();
  const acumular = (soatId: string | null | undefined, c: Comprador): void => {
    if (!soatId) return;
    const arr = porSoatId.get(soatId) ?? [];
    arr.push(c); porSoatId.set(soatId, arr);
  };
  for (const c of porTramite) acumular(c.tramiteId ? soatPorTramite.get(c.tramiteId) ?? null : null, c);
  for (const c of porSoat) acumular(c.soatId, c);

  const salida = new Map<string, Comprador>();
  for (const [soatId, cs] of porSoatId) {
    const p = principal(cs);
    if (p) salida.set(soatId, p);
  }
  return salida;
}

/** Las NUEVE expresiones `->>` sobre `flito_tramites.flit_raw`, definidas una sola vez para el repo. */
const RAW = expresionesFlitRaw(flitoTramites.flitRaw);

/**
 * Un trámite del lote: su id (para colgar al propietario), su SOAT y todo lo que el archivo saca de
 * ÉL —tres columnas propias y las nueve claves del payload—.
 *
 * Los nueve campos del `jsonb` se tipan `unknown` y no `string | null` a propósito: `->>` devuelve
 * texto en PostgreSQL, pero el tipo de una expresión `sql<...>` es una promesa de TypeScript que
 * nadie comprueba en ejecución y el origen es JSON de un tercero. `celdaDesdeJson` es quien decide
 * qué llega a la celda; declarar `string` aquí solo serviría para que el compilador dejara pasar un
 * `.trim()` sobre un número.
 */
interface TramiteDeSoat {
  id: string;
  soatId: string | null;
  municipio: string | null;
  organismoDetto: string | null;
  marca: unknown;
  linea: unknown;
  modelo: unknown;
  clase: unknown;
  capacidad: unknown;
  departamento: unknown;
  nombres: unknown;
  apellidos: unknown;
  /** HU #11947: lo que decide las CINCO columnas del titular. No se imprime; clasifica. */
  tipo: unknown;
  /** Bug #14491: `flito_tramites.fuente` (`flit` | `flit2`). */
  fuente: string;
  tienePrenda: boolean | null;
  /** Bug #14491: `tipoDocumento` de los compradores del crudo de FLIT 2, por `orden`; NULL en FLIT 1. */
  tiposDocumentoFlit2: unknown;
}

/**
 * Los trámites de este lote de SOAT, en UNA sola lectura.
 *
 * **Aquí no hay `innerJoin` a `flito_tramites` en la consulta principal, y es la decisión que
 * sostiene la corrección del archivo.** Un SOAT es por VIN y puede servir a VARIOS trámites (RN-01),
 * así que unir allí multiplicaría la fila del SOAT una vez por trámite: el `.xlsx` traería 800 filas
 * para 500 SOAT —pasando todos los asertos de columnas sin despeinarse— y, peor, el conteo contra el
 * tope contaría duplicados, de modo que un filtro legítimo podría recibir un 422.
 *
 * **La HU #11934 no cambió eso: colgó de esta MISMA lectura las nueve columnas nuevas del trámite, y
 * la #11947 le sumó la novena clave (`tipo`) sin tocar una consulta.** Tocar `conJoinsCola` para
 * traer lo mismo habría metido el join que este comentario existe para no tener, y además habría
 * cambiado el predicado que el export comparte con la pantalla.
 *
 * `flit_raw` **no se proyecta entera**: una expresión `->>` por clave (RN-E1). Traerla completa serían
 * 27 claves × 2 000 filas en el heap para escribir seis celdas.
 */
async function tramitesDe(ids: string[]): Promise<TramiteDeSoat[]> {
  if (ids.length === 0) return [];
  return db.select({
    id: flitoTramites.id,
    soatId: flitoTramites.soatId,
    // `Municipio` es el mismo `flito_tramites.ciudad` que la hoja de once columnas rotulaba
    // `CIUDAD`: cambia la cabecera, no el origen ni la reconciliación.
    municipio: flitoTramites.ciudad,
    // `OrganismoDetto` = el nombre CRUDO que manda FLIT, no el alias configurado en FLITO.
    organismoDetto: flitoTramites.transitoNombreFlit,
    ...RAW,
    fuente: flitoTramites.fuente,
    tiposDocumentoFlit2: expresionTiposDocumentoFlit2(flitoTramites.flitRaw, flitoTramites.fuente),
    tienePrenda: flitoTramites.tienePrenda,
  }).from(flitoTramites).where(inArray(flitoTramites.soatId, ids));
}

/** Lo que el archivo saca del trámite, ya reconciliado para UN SOAT. */
interface DatosDeTramite {
  municipio: string | null;
  organismoDetto: string | null;
  marca: string | null;
  linea: string | null;
  modelo: string | null;
  clase: string | null;
  capacidad: string | null;
  departamento: string | null;
  titular: BloqueTitular;
}

/**
 * Lo que se escribe cuando un SOAT de TRÁMITE no tiene trámite que leer.
 *
 * Desde la HU #11966 esto **ya no describe al canal Cliente**, que tiene su propia fuente
 * (`datosDeCanal`). Lo que queda cubriendo es el caso raro y real que el §7.1 del diseño señala: un
 * SOAT `origen='tramite'` cuyo trámite se borró o quedó con `soat_id` nulo. Esa fila sigue saliendo
 * con las nueve celdas vacías —que es la respuesta honesta— y **no** cambia de fuente.
 */
const SIN_TRAMITE: DatosDeTramite = {
  municipio: null, organismoDetto: null, marca: null, linea: null, modelo: null,
  clase: null, capacidad: null, departamento: null, titular: TITULAR_VACIO,
};

/** Lo mínimo que `datosDeCanal` necesita de la fila proyectada. Escrito así para que el test lo pueda llamar. */
export interface FilaCanalExport {
  marca: string | null;
  linea: string | null;
  anio: number | null;
  clase: string | null;
  pasajerosSentados: string | null;
  organismoCodigo: string | null;
  organismoAlias: string | null;
}

/**
 * Las nueve celdas de una fila `origen = 'cliente'`, leídas de lo PERSISTIDO (HU #11966, AC6).
 *
 * Devuelve la misma forma que `datosDeTramitePorSoat` —un `DatosDeTramite`— para que la fila del
 * archivo se escriba con UN solo objeto y no con nueve ternarios repartidos por el `map`: con
 * ternarios, olvidarse de uno deja una celda leyendo la fuente equivocada y nada falla.
 *
 * ── De dónde sale cada una, y las dos trampas ───────────────────────────────────────────────────
 *
 *   · `modelo` (el AÑO) ← `vehicles.year`; `linea` (la LÍNEA comercial) ← `vehicles.model`. **Los
 *     nombres están cruzados en la tabla igual que en `flit_raw`**: `vehicles.model` es la línea.
 *     El mapeo obvio mete líneas comerciales en una columna de años y pasa cualquier aserto de
 *     cabeceras (ver `CLAVES_FLIT_RAW`).
 *   · `capacidad` ← `vehicles.pasajeros_sentados`, y **no** una capacidad de carga: el AC6 lo dice
 *     con esas palabras. Si el RUNT no la trajo, la celda va vacía.
 *   · `organismoDetto` ← el ALIAS del catálogo (`organismoParaExport`), porque una fila del canal no
 *     tiene FLIT y por tanto no tiene `transito_nombre_flit`. Con el alias vacío cae al código, que
 *     es un dato útil y el que aparece en el filtro.
 *   · `municipio` y `departamento` ← el DOMICILIO del titular. Para la fila de trámite esas dos
 *     celdas son la ciudad del trámite y la jurisdicción del organismo: **son datos distintos bajo la
 *     misma cabecera**, y es justo por eso que la bifurcación tiene que ser por `origen` y no por
 *     ausencia de trámite (§7.1 del diseño).
 *   · el bloque del titular ← `bloqueTitularDesdeComprador`, que clasifica por `tipo_documento`.
 */
function datosDeCanal(f: FilaCanalExport, comprador: Comprador | undefined): DatosDeTramite {
  return {
    municipio: celdaTexto(comprador?.municipio),
    organismoDetto: organismoParaExport(f.organismoAlias, f.organismoCodigo),
    marca: celdaTexto(f.marca),
    linea: celdaTexto(f.linea),
    // `vehicles.year` es integer. `String(null)` sería la cadena `"null"` en una celda, así que la
    // conversión se hace solo cuando hay número.
    modelo: f.anio === null || f.anio === undefined ? null : celdaTexto(String(f.anio)),
    clase: celdaTexto(f.clase),
    capacidad: celdaTexto(f.pasajerosSentados),
    departamento: celdaTexto(comprador?.departamento),
    titular: bloqueTitularDesdeComprador(comprador ?? null),
  };
}

/**
 * Los datos de trámite de cada SOAT, cada campo reconciliado con `comun()`.
 *
 * Cuando los trámites de un mismo SOAT discrepan en un campo, ese campo es `null` y la celda va
 * vacía: es la misma respuesta honesta que da la cola con `tipoTramite` y `fechaAprobacion`. Elegir
 * el del primer trámite pondría en el archivo un dato con aspecto de cierto que depende del orden de
 * la consulta. Las filas del canal Cliente no tienen trámite y por tanto no tienen ninguno de estos
 * nueve valores; eso es lo esperado y no un hueco a rellenar — sus otras doce columnas sí se llenan
 * y la fila sale igual.
 *
 * ── `tipo`, `nombres` y `apellidos` se reconcilian COMO TRIPLA, con UN solo `comun()` ────────────
 *
 * Es la trampa cara de esta mitad de la HU, y desde la #11947 el campo que más pesa está DENTRO de
 * la tupla. Un `comun()` por campo sobre dos trámites del mismo VIN que coinciden en el nombre y
 * discrepan en el `tipo` —uno `n`, otro `cc`— publicaría un nombre reconciliado con una clase que
 * ningún trámite afirma. No lanza, no avisa y no lo ve ningún aserto de columnas. Se reconcilia la
 * TRIPLA (`claveTitular`) y se clasifica después (`bloqueTitular`).
 */
function datosDeTramitePorSoat(tramites: TramiteDeSoat[]): Map<string, DatosDeTramite> {
  const porSoat = new Map<string, TramiteDeSoat[]>();
  for (const t of tramites) {
    if (!t.soatId) continue;
    const arr = porSoat.get(t.soatId) ?? [];
    arr.push(t); porSoat.set(t.soatId, arr);
  }

  const salida = new Map<string, DatosDeTramite>();
  for (const [soatId, ts] of porSoat) {
    salida.set(soatId, {
      municipio: comun(ts, (t) => celdaTexto(t.municipio)),
      organismoDetto: comun(ts, (t) => celdaTexto(t.organismoDetto)),
      marca: comun(ts, (t) => celdaDesdeJson(t.marca)),
      linea: comun(ts, (t) => celdaDesdeJson(t.linea)),
      modelo: comun(ts, (t) => celdaDesdeJson(t.modelo)),
      clase: comun(ts, (t) => celdaDesdeJson(t.clase)),
      capacidad: comun(ts, (t) => celdaDesdeJson(t.capacidad)),
      departamento: comun(ts, (t) => celdaDesdeJson(t.departamento)),
      titular: bloqueTitular(titularDeClave(comun(ts, (t) => claveTitular(t.tipo, t.nombres, t.apellidos)))),
    });
  }
  return salida;
}

/**
 * Bug #14491: el titular de una fila de trámite de FLIT 2. El crudo de FLIT 2 no trae `tipo` ni el
 * nombre, así que `bloqueTitular` lo deja vacío; aquí se decide con el comprador principal
 * (`flito_compradores`, ya cargado por `propietariosDe`) y el `tipoDocumento` del crudo sin PII.
 * Solo cuando el trámite de ese comprador es `fuente = 'flit2'` y el bloque del crudo salió vacío:
 * una fila de FLIT 1 no cambia.
 */
function conTitularFlit2(d: DatosDeTramite, p: Comprador | undefined, tramites: Map<string, TramiteDeSoat>): DatosDeTramite {
  const t = p?.tramiteId ? tramites.get(p.tramiteId) : undefined;
  if (!t || t.fuente !== 'flit2' || d.titular.claseDeInterlocutor !== null) return d;
  return { ...d, titular: bloqueTitularFlit2(t.tiposDocumentoFlit2, p) };
}

/**
 * Filtro, orden y tope de la lectura principal, iguales para las DOS proyecciones (Bug #12642).
 *
 * Se extrae para que la variante ampliada no pueda ordenar ni acotar distinto: el archivo con
 * columnas de pago tiene que traer LAS MISMAS filas, en el mismo orden, que el del gestor.
 */
function acotar<Q extends PgSelect>(q: Q, conds: SQL[], tope: number) {
  return conJoinsCola(q)
    .where(and(...conds))
    // El mismo orden del listado: el archivo tiene que leerse como la pantalla. La invariante no
    // cambia con la HU #11963 —sigue siendo «como la pantalla»—, cambia el SENTIDO: de lo más nuevo
    // a lo más antiguo, porque eso es lo que la cola enseña desde esa HU. Si un día vuelve a girar,
    // gira aquí también o el archivo deja de ser la pantalla.
    //
    // El desempate por `id` importa igual aquí y viaja CON la clave (`desc` los dos): sin él, dos
    // altas del mismo instante saldrían en el orden que quisiera PostgreSQL y dos descargas del mismo
    // filtro no coincidirían.
    .orderBy(desc(flitoSoat.createdAt), desc(flitoSoat.id))
    // Tope + 1 (RN-E3): la fila sobrante no se entrega, solo demuestra que hay más.
    .limit(tope + 1);
}

/** La lectura del archivo del gestor: la proyección de HOY, sin una columna más. */
function consultaBase(conds: SQL[], tope: number) {
  return acotar(db.select(COLUMNAS_CONSULTA).from(flitoSoat).$dynamic(), conds, tope);
}

/** La lectura del archivo AMPLIADO: las mismas columnas más las de pago. Solo corre con `incluirPago`. */
function consultaConPago(conds: SQL[], tope: number) {
  return acotar(db.select({ ...COLUMNAS_CONSULTA, ...COLUMNAS_PAGO_SOAT }).from(flitoSoat).$dynamic(), conds, tope);
}

/** Una fila de la lectura principal, con lo que las 27 celdas del gestor necesitan. */
type FilaConsulta = Awaited<ReturnType<typeof consultaBase>>[number];

/** Lo que el llamador puede pedir además del filtro (Bug #12642). */
export interface OpcionesExportSoat {
  /** `true` = añadir las 13 columnas de pago y trazabilidad. La ruta ya comprobó la función. */
  incluirPago?: boolean;
  /** Épica #14821 (R3): `true` = incluir las columnas del titular. Ausente = no salen ni se leen. */
  propietario?: boolean;
}

/**
 * Las filas del archivo, o el 422 (RN-E2, RN-E4).
 *
 * @param ctx El contexto REAL del actor (`contextoSoat`, que lee el proveedor de la BD y no del
 *            JWT). No es decorativo: es lo que aplica las tres fronteras dentro de
 *            `condicionesCola`.
 * @param filtros Los mismos del visor, ya validados, sin paginación.
 * @param opciones `incluirPago` (Bug #12642): con `true`, la proyección SUMA las columnas de pago y
 *            cada fila lleva además las 13 celdas de `celdasPagoSoat`. Sin él, la lectura es
 *            EXACTAMENTE la de siempre — hay un test que afirma que la consulta no pide más.
 * @throws ExportColaDemasiadoGrandeError si el filtro devuelve más del tope. Se lanza ANTES de
 *         construir una sola fila, que es lo que hace imposible entregar un archivo truncado.
 */
export async function construirFilasExportSoat(
  ctx: SoatCtx, filtros?: FiltrosExportSoat, opciones?: { incluirPago?: false; propietario?: boolean },
): Promise<FilaColaExport[]>;
export async function construirFilasExportSoat(
  ctx: SoatCtx, filtros: FiltrosExportSoat, opciones: { incluirPago: true; propietario?: boolean },
): Promise<FilaColaExportPagoSoat[]>;
export async function construirFilasExportSoat(
  ctx: SoatCtx, filtros: FiltrosExportSoat, opciones: OpcionesExportSoat,
): Promise<FilaColaExport[] | FilaColaExportPagoSoat[]>;
export async function construirFilasExportSoat(
  ctx: SoatCtx,
  filtros: FiltrosExportSoat = {},
  opciones: OpcionesExportSoat = {},
): Promise<FilaColaExport[] | FilaColaExportPagoSoat[]> {
  const tope = env.FLITO_COLA_EXPORT_MAX_FILAS;

  // El MISMO predicado del listado, incluidas las tres fronteras. `null` = este actor no puede ver
  // nada (un gestor sin proveedor): archivo vacío, nunca la tabla entera.
  const conds = condicionesCola(ctx, filtros);
  if (conds === null) return [];

  // Épica #14821 (R3): el titular (nombre, documento, contacto, domicilio) solo sale con `propietario: true`.
  const conPropietario = opciones.propietario === true;

  if (opciones.incluirPago !== true) {
    const filas = await consultaBase(conds, tope);
    if (filas.length > tope) throw new ExportColaDemasiadoGrandeError(tope);
    return ensamblarFilas(filas, conPropietario);
  }

  const filas = await consultaConPago(conds, tope);
  if (filas.length > tope) throw new ExportColaDemasiadoGrandeError(tope);
  // Las 27 del gestor se construyen con EL MISMO código que el archivo de hoy: la variante ampliada
  // no reescribe ninguna celda, solo le pega trece a la derecha.
  const base = await ensamblarFilas(filas, conPropietario);
  const comprobantes = await fechasComprobantePorSoat(filas.map((f) => f.id));
  return filas.map((f, i) => ({ ...base[i]!, ...celdasPagoSoat(f, comprobantes.get(f.id) ?? null) }));
}

/**
 * Las 27 celdas del gestor para cada fila de la lectura principal, en el MISMO orden de entrada.
 * Es el cuerpo que `construirFilasExportSoat` tenía antes del Bug #12642, sin un cambio de celda.
 */
async function ensamblarFilas(filas: FilaConsulta[], conPropietario: boolean): Promise<FilaColaExport[]> {
  const tramites = await tramitesDe(filas.map((f) => f.id));
  const datos = datosDeTramitePorSoat(tramites);
  // Sin `propietario` no se consulta ni un comprador: el titular no entra en memoria para este archivo.
  const propietarios = conPropietario
    ? await propietariosDe(filas.map((f) => ({ id: f.id, origen: f.origen })), tramites)
    : new Map<string, Comprador>();
  const tramitePorId = new Map(tramites.map((t) => [t.id, t]));

  return filas.map((f) => {
    const p = propietarios.get(f.id);
    /**
     * **La bifurcación de la HU #11966, y se decide por `origen` — NUNCA por ausencia de trámite.**
     *
     * La variante tentadora (`datos.get(f.id) === undefined ? canal : tramite`) rompe el AC6 en
     * verde: un SOAT `origen='tramite'` cuyo trámite se borró, o quedó con `soat_id` nulo, también
     * cae en `undefined` y **cambiaría de fuente en nueve columnas** sin que nadie lo pidiera —
     * `Marca` y `Linea` pasarían de `flit_raw` a `vehicles` (que el sync escribe, pero con otra
     * normalización), `Municipio` pasaría de la ciudad del trámite al domicilio del titular —dos
     * datos distintos bajo la misma cabecera— y `Puertas` dejaría de ser `'4'`. Nadie lo vería hasta
     * que un cliente comparase dos descargas.
     *
     * La rama de trámite queda EXACTAMENTE como estaba, incluido el `?? SIN_TRAMITE`.
     */
    const d = f.origen === ORIGEN_CLIENTE
      ? datosDeCanal(f, p)
      : conTitularFlit2(datos.get(f.id) ?? SIN_TRAMITE, p, tramitePorId);
    // El orden de las claves es el de `COLUMNAS_COLA_EXPORT` para que las dos listas se lean juntas,
    // pero NO es lo que ordena el archivo: ExcelJS empareja por `key`, y quien mueva una columna allí
    // sin moverla aquí no rompe nada — solo cambia el sitio en que se lee esta.
    const fila: FilaColaExport = {
      vin: celdaTexto(f.vin),
      placa: celdaTexto(f.placa),
      modelo: d.modelo,
      servicio: celdaTexto(f.servicio),
      marca: d.marca,
      linea: d.linea,
      clase: d.clase,
      carroceria: celdaTexto(f.carroceria),
      cilindraje: celdaTexto(f.cilindraje),
      capacidadCargaOPasajeros: d.capacidad,
      // `Puertas` se bifurca en su propia celda porque no vive en `DatosDeTramite`: para el trámite
      // es la CONSTANTE de la plantilla del cliente y para el canal es el dato del RUNT. Si el RUNT
      // no lo trajo, la celda va VACÍA — nunca `'4'`, que sería publicar la constante como si fuera
      // un dato medido (AC6).
      puertas: f.origen === ORIGEN_CLIENTE ? celdaTexto(f.puertas) : CONSTANTES_COLA_EXPORT.puertas,
      organismoDetto: d.organismoDetto,
      nI: CONSTANTES_COLA_EXPORT.nI,
      // Las cinco del titular se escriben JUNTAS desde un solo objeto y no campo a campo: son una
      // decisión única de tres estados (ver `bloqueTitular`) y repartirlas aquí volvería a abrir la
      // puerta a que una fila salga `PJUR` con la razón social vacía.
      claseDeInterlocutor: d.titular.claseDeInterlocutor,
      nombrePila: d.titular.nombrePila,
      apellidos: d.titular.apellidos,
      razonSocial: d.titular.razonSocial,
      claseId: d.titular.claseId,
      // Sin propietario registrado, estas cuatro celdas van vacías y **la fila SALE igual**. Es el
      // motivo por el que el propietario se lee en una consulta aparte y no con un JOIN: un `INNER
      // JOIN` sobre `flito_compradores` borraría del archivo, en silencio, cada SOAT al que le
      // falte el comprador — y son justo los que hay que revisar.
      numeroId: celdaTexto(p?.numeroDocumento),
      direccion: celdaTexto(p?.direccion),
      municipio: d.municipio,
      departamento: d.departamento,
      celular: celdaTexto(p?.celular),
      correo: celdaTexto(p?.correo),
      organismoDettoCiudad: ciudadDeOrganismo(f.organismoCodigo),
      // Las dos de la HU #12403 se leen de `vehicles` sin mirar `origen`, igual que `carroceria`:
      // el trámite y el canal escriben la misma columna. Sin dato, la celda va vacía.
      numeroMotor: celdaTexto(f.numMotor),
      numeroSerie: celdaTexto(f.numSerie),
      prenda: textoExcelPrenda(tienePrendaDeLista(
        tramites.filter((t) => t.soatId === f.id).map((t) => t.tienePrenda),
      )),
    };
    return conPropietario ? fila : sinTitular(fila);
  });
}

/**
 * Épica #14821 (R3): sin `propietario: true` ninguna celda del titular sale, aunque la lectura
 * (`ensamblarFilas`) ya no la traiga. La cabecera del archivo se recorta con `columnasColaExport`.
 */
function sinTitular(fila: FilaColaExport): FilaColaExport {
  return {
    ...fila,
    claseDeInterlocutor: null, nombrePila: null, apellidos: null, razonSocial: null, claseId: null,
    numeroId: null, direccion: null, municipio: null, departamento: null, celular: null, correo: null,
  };
}

/** `soat_YYYYMMDD-HHmm.xlsx`, con la hora de Colombia y sin nada del filtro dentro. */
export function nombreArchivoExportSoat(ahora: Date = new Date()): string {
  return nombreArchivoColaExport('soat', ahora);
}
