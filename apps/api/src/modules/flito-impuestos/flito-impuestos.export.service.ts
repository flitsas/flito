// FLITO Impuestos — export a Excel de la cola filtrada (Feature #11908, HU #11909, #11934, #12403;
// Bug #12642: variante AMPLIADA con datos de pago, ver `flito-impuestos.export-pago.ts`; HU #14294: las
// tres columnas de la factura de venta, ver `flito-impuestos.export-factura.ts`).
//
// Gemelo de `flito-soat.export.service.ts` y con las mismas reglas (RN-E1 lista blanca, RN-E2 tope
// duro, RN-E3 `tope + 1`, RN-E4 el 422 antes de la primera fila). Lo que comparten de verdad —las
// veintisiete columnas, el sello del nombre y el error del tope— vive en
// `shared/export/cola-flito-excel.ts`, y cómo se derivan las columnas calculadas, en
// `shared/export/cola-flito-derivados.ts`. Nada de eso está copiado aquí; lo que cambia entre los dos
// servicios es de dónde sale cada valor, y eso es justo lo que justifica que haya dos:
//
//   · **Los datos del trámite son DIRECTOS.** `flito_impuestos.tramite_id` es NOT NULL y UNIQUE, así
//     que un impuesto tiene un trámite y solo uno: el municipio, el organismo crudo y las NUEVE
//     claves de `flit_raw` salen del `innerJoin` que la cola ya hace, como nueve expresiones más en
//     la proyección y CERO joins nuevos. En SOAT no se puede —un SOAT es por VIN y sirve a varios
//     trámites— y allí hay que leer por lote y reconciliar con `comun()`.
//   · **El propietario tiene UNA sola vía.** `flito_compradores` cuelga de dos padres desde la 0167,
//     pero las filas del canal Cliente son de SOAT: aquí solo hay `tramite_id`.
//   · **Los tres datos técnicos del vehículo (HU #11906) no estaban en la proyección de esta cola**
//     —el DTO de Impuestos no los publica— y el archivo sí los pide, así que se leen aquí.
//
// El registro de acceso (Ley 1581 art. 17) lo pone la RUTA: es el borde HTTP quien sabe quién pidió
// el archivo. Este servicio no toca `req`.

import { and, desc, inArray, type SQL } from 'drizzle-orm';
import type { PgSelect } from 'drizzle-orm/pg-core';
import { db } from '../../db/client.js';
import { flitoCompradores, flitoImpuestos, flitoTramites, vehicles } from '../../db/schema.js';
import { env } from '../../config/env.js';
import {
  celdaTexto, CONSTANTES_COLA_EXPORT, ExportColaDemasiadoGrandeError, nombreArchivoColaExport,
  type FilaColaExportImpuestos, type FilaColaExportPagoImpuestos,
} from '../../shared/export/cola-flito-excel.js';
import { celdasFacturaImpuestos, COLUMNAS_FACTURA_IMPUESTOS } from './flito-impuestos.export-factura.js';
import { celdasPagoImpuestos, COLUMNAS_PAGO_IMPUESTOS } from './flito-impuestos.export-pago.js';
import { direccionEfectiva } from './flito-impuestos.direccion.js';
import {
  bloqueTitular, celdaDesdeJson, ciudadDeOrganismo, expresionesFlitRaw,
} from '../../shared/export/cola-flito-derivados.js';
import { conJoinsColaImpuestos, condicionesColaImpuestos, type FiltrosColaImpuestos } from './flito-impuestos.service.js';
import { textoExcelPrenda } from '../flito-tramites/flito-prenda.js';
import type { ImpuestoCtx } from './flito-factura-venta.service.js';

/**
 * Filtros del export: los de la cola SIN paginación. Un export no pagina —entrega el conjunto
 * entero o responde 422—, así que `page`/`pageSize` no son parámetros que se ignoren, son un 400; y
 * que el tipo los prohíba impide que alguien los pase desde la ruta y el archivo salga con 50 filas
 * presentándose como el conjunto completo.
 */
export type FiltrosExportImpuestos = Omit<FiltrosColaImpuestos, 'page' | 'pageSize'>;

/**
 * Proyección del export, escrita una a una (RN-E1).
 *
 * Deliberadamente más estrecha que `SELECT_COLA`: aquí no se leen `valorLiquidado`, `valorPagado`,
 * `motivoRechazo`, `gestionOperaciones` ni el remitente. Lo que no sale de la base no se puede
 * publicar por descuido más arriba, y esa es la única defensa que sobrevive a que alguien añada una
 * columna a la lista blanca.
 */
const COLUMNAS_CONSULTA = {
  id: flitoImpuestos.id,
  tramiteId: flitoImpuestos.tramiteId,
  placa: vehicles.plate,
  // El VIN del vehículo: en Impuestos no hay copia en la tabla del trámite. Es nullable, así que la
  // celda puede ir vacía (AC7) y eso es correcto — no se rellena con nada.
  vin: vehicles.vin,
  // 1:1 con el trámite (`tramite_id` NOT NULL UNIQUE): sin la ambigüedad del SOAT. Antes se rotulaba
  // `CIUDAD`; desde la HU #11934 la cabecera es `Municipio` y el origen es el mismo.
  municipio: flitoTramites.ciudad,
  // `OrganismoDetto` = el nombre CRUDO que manda FLIT, no el alias configurado en FLITO.
  organismoDetto: flitoTramites.transitoNombreFlit,
  // HU #11906. No están en el DTO de esta cola; el archivo sí las pide, y salen del `innerJoin` con
  // `vehicles` que la consulta ya hacía, así que no cuestan una lectura más.
  carroceria: vehicles.carroceria,
  servicio: vehicles.tipoServicio,
  cilindraje: vehicles.cilindraje,
  // HU #12403: motor y serie, del mismo `innerJoin` con `vehicles` que los tres de arriba. Los
  // escribe el RUNT —la certificación (HU #12402) y las consultas del SOAT (HU #12401)—, no el sync
  // de FLIT: no salen de `flit_raw`.
  numMotor: vehicles.numMotor,
  numSerie: vehicles.numSerie,
  // **`flito_impuestos.organismo_codigo` y NO `flit_raw->>'codigoSecretaria'`** — ver
  // `ciudadDeOrganismo`: el del payload llega sin el cero de relleno en la mitad de las filas y
  // dejaría `OrganismoDettoCiudad` vacía sin que nada fallara.
  organismoCodigo: flitoImpuestos.organismoCodigo,
  // HU #11934, HU #11947: las NUEVE claves del payload de FLIT, una expresión `->>` cada una (la
  // novena, `tipo`, no se imprime: decide las cinco columnas del titular). Entran en la proyección
  // que ya existía porque `conJoinsColaImpuestos` ya une `flito_tramites` 1:1 — cero joins nuevos,
  // cero consultas nuevas, y `flit_raw` NO se proyecta entera (RN-E1).
  ...expresionesFlitRaw(flitoTramites.flitRaw),
  // HU #12833 (AC2): la dirección CONFIRMADA (factura o manual) manda sobre la de FLIT. Solo lectura:
  // no son celdas nuevas; deciden `direccion`/`municipio`/`departamento` vía `direccionEfectiva`.
  direccionFuente: flitoImpuestos.direccionFuente,
  direccionFactura: flitoImpuestos.direccionFactura,
  municipioFactura: flitoImpuestos.municipioFactura,
  departamentoFactura: flitoImpuestos.departamentoFactura,
  // HU #14294: valor y `confiable` de las tres claves de la lectura; nunca el jsonb entero (RN-E1).
  ...COLUMNAS_FACTURA_IMPUESTOS,
  tienePrenda: flitoTramites.tienePrenda,
} as const;

/**
 * Columnas de `flito_compradores` que el archivo necesita.
 *
 * **`nombre_completo` sigue SIN estar, aunque la hoja de la HU #11934 ya publique el nombre del
 * titular.** El nombre del archivo sale de `flit_raw` —`nombres` y `apellidos` SEPARADOS, tal como
 * los manda FLIT— y esta columna es lo contrario: los dos fundidos en una cadena por
 * `flit-http.adapter.ts:74`. Partirla por el espacio sería una heurística sobre un dato que ya viene
 * desagregado en origen, y fallaría en cada nombre compuesto y en cada razón social.
 */
const COLUMNAS_COMPRADOR = {
  id: flitoCompradores.id,
  tramiteId: flitoCompradores.tramiteId,
  numeroDocumento: flitoCompradores.numeroDocumento,
  correo: flitoCompradores.correo,
  celular: flitoCompradores.celular,
  direccion: flitoCompradores.direccion,
  orden: flitoCompradores.orden,
} as const;

/**
 * Lo que devuelve esa proyección. Se escribe a mano —y no derivado de las columnas— porque derivarlo
 * pierde la nullabilidad, y aquí la nullabilidad es justo lo que el AC7 obliga a respetar: `correo`,
 * `celular` y `direccion` son opcionales en la tabla y su ausencia tiene que llegar a la celda vacía.
 */
interface Comprador {
  id: string;
  tramiteId: string | null;
  numeroDocumento: string;
  correo: string | null;
  celular: string | null;
  direccion: string | null;
  orden: number;
}

/**
 * El propietario principal de cada trámite del lote: `orden asc, id asc`.
 *
 * `flito_compradores.orden` es `notNull().default(0)` y **no es único por trámite**: dos
 * copropietarios pueden compartir el 0. Sin el desempate por `id`, «el principal» sería quien
 * PostgreSQL devolviera primero y dos exports del mismo filtro podrían traer cédulas distintas en la
 * misma fila sin que nada hubiera cambiado en la base.
 *
 * Consulta aparte y no un JOIN, por dos motivos que se leen en el archivo: un `INNER JOIN` borraría
 * en silencio las filas sin comprador —justo las que hay que revisar— y un `LEFT JOIN` DUPLICARÍA la
 * fila del impuesto una vez por copropietario, entregando más filas de las que hay y falseando de
 * paso el conteo contra el tope.
 */
async function propietariosDe(tramiteIds: string[]): Promise<Map<string, Comprador>> {
  if (tramiteIds.length === 0) return new Map();
  const compradores = await db.select(COLUMNAS_COMPRADOR).from(flitoCompradores)
    .where(inArray(flitoCompradores.tramiteId, tramiteIds));

  const porTramite = new Map<string, Comprador[]>();
  for (const c of compradores) {
    // La consulta filtró por `tramite_id IN (…)`, así que el descarte no puede ocurrir: está para
    // que lo compruebe el compilador en vez de taparlo con un `!` (`tramiteId` es nullable desde la
    // 0167).
    if (!c.tramiteId) continue;
    const arr = porTramite.get(c.tramiteId) ?? [];
    arr.push(c); porTramite.set(c.tramiteId, arr);
  }

  const salida = new Map<string, Comprador>();
  for (const [tramiteId, cs] of porTramite) {
    const p = [...cs].sort((a, b) => (a.orden - b.orden) || a.id.localeCompare(b.id))[0];
    if (p) salida.set(tramiteId, p);
  }
  return salida;
}

/**
 * Filtro, orden y tope de la lectura principal, iguales para las DOS proyecciones (Bug #12642): el
 * archivo con columnas de pago trae LAS MISMAS filas, en el mismo orden, que el del gestor.
 */
function acotar<Q extends PgSelect>(q: Q, conds: SQL[], tope: number) {
  return conJoinsColaImpuestos(q)
    .where(and(...conds))
    // El mismo orden del listado —el archivo se lee como la pantalla— y desde la HU #11963 eso es de
    // lo más nuevo a lo más antiguo, no al revés. El desempate por `id` sigue, en el MISMO sentido:
    // sin él, dos impuestos creados en el mismo instante saldrían en el orden que quisiera PostgreSQL
    // y dos descargas del mismo filtro no coincidirían.
    .orderBy(desc(flitoImpuestos.createdAt), desc(flitoImpuestos.id))
    // Tope + 1 (RN-E3): la fila sobrante no se entrega, solo demuestra que hay más.
    .limit(tope + 1);
}

/** La lectura del archivo del gestor: sin ninguna columna de pago. */
function consultaBase(conds: SQL[], tope: number) {
  return acotar(db.select(COLUMNAS_CONSULTA).from(flitoImpuestos).$dynamic(), conds, tope);
}

/** La lectura del archivo AMPLIADO: las mismas columnas más las de pago. Solo corre con `incluirPago`. */
function consultaConPago(conds: SQL[], tope: number) {
  return acotar(db.select({ ...COLUMNAS_CONSULTA, ...COLUMNAS_PAGO_IMPUESTOS }).from(flitoImpuestos).$dynamic(), conds, tope);
}

/** Una fila de la lectura principal, con lo que las celdas del gestor y las de factura necesitan. */
type FilaConsulta = Awaited<ReturnType<typeof consultaBase>>[number];

/** Lo que el llamador puede pedir además del filtro (Bug #12642). */
export interface OpcionesExportImpuestos {
  /** `true` = añadir las 12 columnas de pago y trazabilidad. La ruta ya comprobó la función. */
  incluirPago?: boolean;
}

/**
 * Las filas del archivo, o el 422 (RN-E2, RN-E4).
 *
 * @param ctx El contexto REAL del actor (`contextoImpuesto`, que lee el organismo de la BD y no del
 *            JWT). Es lo que aplica las dos fronteras dentro de `condicionesColaImpuestos`.
 * @param opciones `incluirPago` (Bug #12642): con `true`, la proyección SUMA las columnas de pago y
 *            cada fila lleva además las 12 celdas de `celdasPagoImpuestos`. Sin él, la lectura no pide
 *            ninguna de ellas — hay un test que afirma que la consulta no pide más.
 * @throws ExportColaDemasiadoGrandeError si el filtro devuelve más del tope. Se lanza ANTES de
 *         construir una sola fila: no hay valor de retorno que escribir cuando el tope se pasa.
 */
export async function construirFilasExportImpuestos(
  ctx: ImpuestoCtx, filtros?: FiltrosExportImpuestos, opciones?: { incluirPago?: false },
): Promise<FilaColaExportImpuestos[]>;
export async function construirFilasExportImpuestos(
  ctx: ImpuestoCtx, filtros: FiltrosExportImpuestos, opciones: { incluirPago: true },
): Promise<FilaColaExportPagoImpuestos[]>;
export async function construirFilasExportImpuestos(
  ctx: ImpuestoCtx, filtros: FiltrosExportImpuestos, opciones: OpcionesExportImpuestos,
): Promise<FilaColaExportImpuestos[] | FilaColaExportPagoImpuestos[]>;
export async function construirFilasExportImpuestos(
  ctx: ImpuestoCtx,
  filtros: FiltrosExportImpuestos = {},
  opciones: OpcionesExportImpuestos = {},
): Promise<FilaColaExportImpuestos[] | FilaColaExportPagoImpuestos[]> {
  const tope = env.FLITO_COLA_EXPORT_MAX_FILAS;

  const conds = condicionesColaImpuestos(ctx, filtros);
  if (conds === null) return [];

  if (opciones.incluirPago !== true) {
    const filas = await consultaBase(conds, tope);
    if (filas.length > tope) throw new ExportColaDemasiadoGrandeError(tope);
    return ensamblarFilas(filas);
  }

  const filas = await consultaConPago(conds, tope);
  if (filas.length > tope) throw new ExportColaDemasiadoGrandeError(tope);
  // Las del gestor y las de factura se construyen con EL MISMO código que el archivo sin pago; la
  // variante ampliada solo le pega doce celdas a la derecha.
  const base = await ensamblarFilas(filas);
  return filas.map((f, i) => ({ ...base[i]!, ...celdasPagoImpuestos(f) }));
}

/**
 * Las 27 celdas del gestor y las 3 de factura para cada fila de la lectura principal, en el MISMO orden
 * de entrada.
 */
async function ensamblarFilas(filas: FilaConsulta[]): Promise<FilaColaExportImpuestos[]> {
  const propietarios = await propietariosDe([...new Set(filas.map((f) => f.tramiteId))]);

  return filas.map((f) => {
    const p = propietarios.get(f.tramiteId);
    // Las cinco columnas del titular se deciden JUNTAS y en un solo sitio: las decide el `tipo` que
    // afirma el origen, no un `if` por columna (ver `bloqueTitular`). Aquí no hay que reconciliar
    // nada —el impuesto tiene un trámite y solo uno—, así que los tres campos entran tal cual.
    const titular = bloqueTitular({ tipo: f.tipo, nombres: f.nombres, apellidos: f.apellidos });
    // HU #12833 (AC2): precedencia única factura/manual > FLIT, campo a campo.
    const dir = direccionEfectiva(
      { fuente: f.direccionFuente, direccion: f.direccionFactura, municipio: f.municipioFactura, departamento: f.departamentoFactura },
      { direccion: celdaTexto(p?.direccion), municipio: celdaTexto(f.municipio), departamento: celdaDesdeJson(f.departamento) },
    );
    // El orden de las claves es el de `COLUMNAS_COLA_EXPORT` para que las dos listas se lean juntas,
    // pero NO es lo que ordena el archivo: ExcelJS empareja por `key`.
    return {
      vin: celdaTexto(f.vin),
      placa: celdaTexto(f.placa),
      modelo: celdaDesdeJson(f.modelo),
      servicio: celdaTexto(f.servicio),
      marca: celdaDesdeJson(f.marca),
      linea: celdaDesdeJson(f.linea),
      clase: celdaDesdeJson(f.clase),
      carroceria: celdaTexto(f.carroceria),
      cilindraje: celdaTexto(f.cilindraje),
      capacidadCargaOPasajeros: celdaDesdeJson(f.capacidad),
      puertas: CONSTANTES_COLA_EXPORT.puertas,
      organismoDetto: celdaTexto(f.organismoDetto),
      nI: CONSTANTES_COLA_EXPORT.nI,
      claseDeInterlocutor: titular.claseDeInterlocutor,
      nombrePila: titular.nombrePila,
      apellidos: titular.apellidos,
      razonSocial: titular.razonSocial,
      claseId: titular.claseId,
      // Sin propietario registrado estas cuatro celdas van vacías y la fila SALE igual (AC7).
      numeroId: celdaTexto(p?.numeroDocumento),
      direccion: celdaTexto(dir.direccion),
      municipio: celdaTexto(dir.municipio),
      departamento: celdaTexto(dir.departamento),
      celular: celdaTexto(p?.celular),
      correo: celdaTexto(p?.correo),
      organismoDettoCiudad: ciudadDeOrganismo(f.organismoCodigo),
      // HU #12403: de `vehicles`, como `carroceria`. Sin dato, la celda va vacía (AC4).
      numeroMotor: celdaTexto(f.numMotor),
      numeroSerie: celdaTexto(f.numSerie),
      prenda: textoExcelPrenda(f.tienePrenda),
      // HU #14294: las tres de la factura, cada una solo si su lectura es fiable.
      ...celdasFacturaImpuestos(f),
    };
  });
}

/** `impuestos_YYYYMMDD-HHmm.xlsx`, con la hora de Colombia y sin nada del filtro dentro. */
export function nombreArchivoExportImpuestos(ahora: Date = new Date()): string {
  return nombreArchivoColaExport('impuestos', ahora);
}
