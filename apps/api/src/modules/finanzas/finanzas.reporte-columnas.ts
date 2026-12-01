// Reporte de costos — titular, organismo de tránsito, periodo y subtotales (HU #12432, Feature #12404).
//
// Lo que Financiero copiaba a mano al Excel de 31 columnas: quién es el titular del vehículo, ante
// qué organismo se hizo el trámite, en qué mes y trimestre se aprobó, y cuánto de la fila es
// reintegro (lo que FLITO desembolsó) y cuánto es servicio (lo que FLITO cobra por hacerlo).
//
// Vive aparte de `finanzas.service.ts` por el mismo motivo que sus dos hermanos
// (`finanzas.facturacion-electronica.ts`, `finanzas.conciliacion-soat.ts`): un `SELECT_*` que se
// compone en `SELECT_FILA` y una función `*DeFila`, autocontenidos, y el archivo principal ya ronda
// las 700 líneas.
//
// ── El titular NO se clasifica aquí ──────────────────────────────────────────────────────────────
//
// La tabla «`n` = NIT = jurídica; `cc`/`ce`/`ps` = natural» tiene UNA sola copia en el repo, en
// `cola-flito-derivados.ts`, y es la que ya clasifica los Excel de SOAT e Impuestos (RN-01). Copiarla
// daría dos tablas que coinciden hoy y divergen en cuanto FLIT añada un tipo — y la divergencia no
// falla: solo hace que el mismo titular sea persona natural en un archivo y jurídica en otro.
// `bloqueTitular` además absorbe S-05 (apellidos que llegan como `' '`) y el descarte de valores no
// escalares, que son garantías que no hay que volver a ganar aquí.
//
// ── El documento y el contacto: subconsulta correlacionada, NO un join ───────────────────────────
//
// El número de documento —y desde la HU #12531 el correo, el celular y la dirección— no viajan en
// `flit_raw`: están en `flito_compradores`, que puede tener VARIAS filas por trámite. Un `leftJoin` en `conJoins` multiplicaría la fila del trámite y con ella los
// totales de dinero, el `count(distinct)` de la paginación y el CSV — el mismo abanico que
// `SELECT_CONCILIACION_SOAT` explica en su cabecera. La subconsulta devuelve exactamente un valor por
// fila POR CONSTRUCCIÓN (`ORDER BY orden, id LIMIT 1`: el comprador PRINCIPAL), y no toca a ninguno de
// los otros llamadores de `conJoins`.
//
// ── El comprador principal: el de menor `orden`, con desempate por `id` (Bug #14817) ──────────────
//
// Es el MISMO criterio que `principal()` del export de SOAT (`flito-soat.export.service.ts`): el
// `orden` no es único por trámite y el `id` es un UUID aleatorio, así que `ORDER BY id` elegía un
// copropietario cualquiera. Todas las columnas del comprador (documento, contacto y, en FLIT 2, el
// nombre) salen de ESE mismo comprador.
//
// ── El titular de FLIT 2 (Bug #14817) ─────────────────────────────────────────────────────────────
//
// FLIT 2 no trae `tipo`/`nombres`/`apellidos` en `flit_raw`: el bloque del crudo sale vacío. Para ese
// caso (y SOLO ese: `fuente = 'flit2'` y bloque vacío) el titular se decide con el comprador principal,
// con la MISMA regla que el export de SOAT (`bloqueTitularFlit2`). FLIT 1 sigue leyendo `flit_raw`.

import { sql, type SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { flitoCompradores, flitoTramites, organismosTransitoConfig, vehicles } from '../../db/schema.js';
import {
  bloqueTitular, bloqueTitularFlit2, CLASE_ID, ciudadDeOrganismo, expresionesFlitRaw,
  expresionTiposDocumentoFlit2, type CompradorFlit2Titular,
} from '../../shared/export/cola-flito-derivados.js';
import { celdaTexto } from '../../shared/export/cola-flito-excel.js';

/** Los cuatro tipos de documento que la tabla compartida sabe afirmar. `null` = no clasificado. */
export type TipoDocumentoTitular = (typeof CLASE_ID)[keyof typeof CLASE_ID];

const CLASES_ID: readonly string[] = Object.values(CLASE_ID);
const esTipoDocumento = (v: string | null): v is TipoDocumentoTitular => v !== null && CLASES_ID.includes(v);

/**
 * Marca de la fila cuyo titular es una persona NATURAL de FLIT 2 (Bug #14817): su nombre llega en una
 * sola pieza (`nombre_completo`) y el Excel lo pone SOLO en «Nombre completo» (`filasExcelDetalle`).
 * Es un `Symbol` a propósito: `JSON.stringify` ignora las claves símbolo, así que la marca viaja con la
 * fila hasta el Excel sin aparecer en la respuesta del `GET /reporte-costos` ni en su contrato. El JSON
 * (y la tabla web) siguen como estaban: `titularNombres` = nombre completo, `titularApellidos` = null.
 */
//
// Tampoco va en el TIPO de la fila (`ColumnasDeFila`): `contrato:generar` recorre las propiedades del
// tipo con el checker de TypeScript y una clave `unique symbol` aparecería en el OpenAPI del `GET`. Se
// lee con `esTitularFlit2Natural`.
const TITULAR_FLIT2_NATURAL = Symbol('titularFlit2Natural');

/** ¿La fila lleva la marca de titular natural de FLIT 2? Solo la consulta el Excel. */
export function esTitularFlit2Natural(fila: object): boolean {
  return (fila as Record<symbol, unknown>)[TITULAR_FLIT2_NATURAL] === true;
}

/** Lo que las columnas de este archivo aportan a cada fila del reporte. */
export interface ColumnasDeFila {
  titularNombres: string | null;
  titularApellidos: string | null;
  titularRazonSocial: string | null;
  titularTipoDocumento: TipoDocumentoTitular | null;
  /** Se muestra SIEMPRE que exista, aunque el tipo no clasifique: el número no depende del tipo. */
  titularDocumento: string | null;
  /** Contacto del PRIMER comprador (HU #12531), por la misma subconsulta que el documento. */
  titularCorreo: string | null;
  titularTelefono: string | null;
  titularDireccion: string | null;
  organismoCodigo: string | null;
  organismoNombre: string | null;
  /** `YYYY-MM` de la fecha de aprobación, en UTC. null sin aprobar. */
  mes: string | null;
  /** `YYYY-Tn`, trimestre calendario (T1 = enero-marzo … T4 = octubre-diciembre). null sin aprobar. */
  trimestre: string | null;
}

// Las expresiones `->>` con la clave como PARÁMETRO y el `case jsonb_typeof` que descarta objetos y
// arrays: es la misma proyección que alimenta los Excel de la cola.
const raw = expresionesFlitRaw(flitoTramites.flitRaw);

/**
 * La LÍNEA del vehículo que muestra el reporte («Modelo» del Excel) — Bug #14817, PR 2.
 *
 * `vehicles.model` manda cuando tiene valor; si está vacío (en FLIT 1 casi siempre: 8619 de 8621
 * trámites de la BD local) cae a la línea del crudo, `flit_raw` (`modelo` en FLIT 1, `vehiculo.linea`
 * en FLIT 2; la misma expresión que el Excel de SOAT). En el `coalesce`, el orden de los argumentos
 * ES la precedencia: `vehicles.model` va primero.
 */
export const LINEA_REPORTE = sql<string | null>`coalesce(nullif(trim(${vehicles.model}), ''), nullif(trim(${raw.linea}), ''))`;

/**
 * Se compone en `SELECT_FILA`. Los nombres llevan sufijo `Flit` porque son el dato CRUDO del
 * payload, todavía sin clasificar: la fila expone `titularNombres`/`titularRazonSocial` ya repartidos
 * por `columnasDeFila`, y un nombre igual en la proyección y en la fila invitaría a leer el crudo.
 */
/**
 * UNA columna del comprador PRINCIPAL del trámite, por subconsulta correlacionada (ver cabecera). Las
 * columnas que se piden llevan exactamente la misma forma —`ORDER BY orden, id LIMIT 1`— para que
 * todas hablen del MISMO comprador: si cada una eligiera el suyo, el correo podría ser de un titular
 * y el documento de otro.
 */
const delCompradorPrincipal = <T = string | null>(col: PgColumn): SQL<T> => sql<T>`(SELECT ${col} FROM ${flitoCompradores}
    WHERE ${flitoCompradores.tramiteId} = ${flitoTramites.id} ORDER BY ${flitoCompradores.orden} ASC, ${flitoCompradores.id} ASC LIMIT 1)`;

export const SELECT_COLUMNAS_REPORTE = {
  titularTipoFlit: raw.tipo,
  titularNombresFlit: raw.nombres,
  titularApellidosFlit: raw.apellidos,
  titularDocumento: delCompradorPrincipal(flitoCompradores.numeroDocumento),
  // HU #12531 — el contacto del titular, del mismo comprador que el documento.
  titularCorreo: delCompradorPrincipal(flitoCompradores.correo),
  titularTelefono: delCompradorPrincipal(flitoCompradores.celular),
  titularDireccion: delCompradorPrincipal(flitoCompradores.direccion),
  // Bug #14817 — lo que FLIT 2 necesita para decidir el titular sin `flit_raw` partido: la fuente, el
  // `tipoDocumento` de cada comprador del crudo (por `orden`), y el `orden` y `nombre_completo` del
  // principal. Son las mismas piezas que el export de SOAT (`bloqueTitularFlit2`).
  titularFuente: flitoTramites.fuente,
  titularTiposFlit2: expresionTiposDocumentoFlit2(flitoTramites.flitRaw, flitoTramites.fuente),
  titularOrden: delCompradorPrincipal<number | null>(flitoCompradores.orden),
  titularNombreCompletoFlit2: delCompradorPrincipal(flitoCompradores.nombreCompleto),
  organismoCodigo: flitoTramites.organismoCodigo,
  // Solo existe `alias` en `organismos_transito_config`; el nombre se resuelve en `nombreOrganismo`.
  organismoAlias: organismosTransitoConfig.alias,
} as const;

/**
 * El nombre que se ENSEÑA de un organismo: el alias configurado manda; sin alias, la ciudad del
 * catálogo compartido; sin catálogo, el código pelado. Nunca null para un código presente: un
 * organismo que existe en la base tiene que poder elegirse en el filtro aunque nadie lo haya
 * bautizado todavía.
 *
 * Es UNA función y la usan la columna y la faceta, para que el filtro ofrezca exactamente el nombre
 * que la columna muestra.
 */
export function nombreOrganismo(codigo: string | null | undefined, alias: string | null | undefined): string | null {
  const cod = celdaTexto(codigo);
  if (cod === null) return null;
  return celdaTexto(alias) ?? ciudadDeOrganismo(cod) ?? cod;
}

/**
 * Mes y trimestre de una fecha de aprobación, en UTC.
 *
 * Getters UTC y no locales A PROPÓSITO: el proceso de la API no fija `TZ`, el filtro por aprobación
 * ya corta por día en la base, y la HU 2 agrupa en SQL con `AT TIME ZONE 'UTC'`. Con `getMonth()`,
 * un trámite aprobado el 1 de octubre a las 04:30Z saldría en septiembre en un servidor en Bogotá
 * y en octubre en uno en UTC — y el consolidado y el detalle dejarían de cuadrar (CF-13).
 */
export function periodoDe(fechaAprobacionIso: string | null): { mes: string | null; trimestre: string | null } {
  if (fechaAprobacionIso === null) return { mes: null, trimestre: null };
  const d = new Date(fechaAprobacionIso);
  if (Number.isNaN(d.getTime())) return { mes: null, trimestre: null };
  const anio = d.getUTCFullYear();
  const mes = d.getUTCMonth() + 1;
  return {
    mes: `${anio}-${String(mes).padStart(2, '0')}`,
    trimestre: `${anio}-T${Math.ceil(mes / 3)}`,
  };
}

/** Los conceptos ya resueltos de una fila, tal como los deja `aFila`. */
export interface ConceptosDeFila {
  soat: number | null; impuesto: number | null; derechoTramite: number | null;
  gmf: number | null; logistica: number | null; tramiteDigital: number | null;
  /** Suma de los servicios adicionales de la fila (HU #12546). `null` = el trámite no lleva. */
  serviciosAdicionales: number | null;
  noConfigurados: string[]; sinRecibo: string[]; pendientesPago: string[];
}

/** Las etiquetas con las que `aFila` nombra cada concepto en sus listas de pendientes. */
const ETIQUETA = {
  soat: 'SOAT', impuesto: 'Impuesto', derechoTramite: 'Derecho de tránsito',
  logistica: 'Logística', tramiteDigital: 'Trámite digital',
} as const;

const redondear = (v: number): number => Math.round(v * 100) / 100;

/**
 * «Total reintegro» y «Servicio» de UNA fila (RN-02): reintegro = SOAT + impuesto + derecho de
 * tránsito + GMF + logística; servicio = trámite digital + servicios adicionales (HU #12546). Se
 * calcula en JS sobre los valores que `aFila` ya resolvió, no con una expresión SQL nueva: la fila
 * ya sabe qué falta y por qué.
 *
 * Un concepto en `null` significa dos cosas distintas, y el subtotal las trata distinto:
 *   - autogestionado o «no aplica»: FLITO no lo desembolsó ni lo espera → cuenta 0.
 *   - PENDIENTE (en `pendientesPago`, `sinRecibo` o `noConfigurados`): el valor existirá y aún no
 *     está → el subtotal es `null`. Un número que cuadra sin ese sumando cuadra de mentira.
 *
 * El GMF nunca está pendiente: se calcula sobre la base. Y reintegro + servicio = total de la fila,
 * que es lo que permite a Financiero comprobar el reparto con una resta.
 */
export function subtotalesDe(f: ConceptosDeFila): { totalReintegro: number | null; totalServicio: number | null } {
  const pendientes = new Set([...f.noConfigurados, ...f.sinRecibo, ...f.pendientesPago]);
  const pendiente = (etiqueta: string): boolean => pendientes.has(etiqueta);

  const reintegroPendiente = pendiente(ETIQUETA.soat) || pendiente(ETIQUETA.impuesto)
    || pendiente(ETIQUETA.derechoTramite) || pendiente(ETIQUETA.logistica);
  const totalReintegro = reintegroPendiente
    ? null
    : redondear((f.soat ?? 0) + (f.impuesto ?? 0) + (f.derechoTramite ?? 0) + (f.gmf ?? 0) + (f.logistica ?? 0));
  // Los servicios adicionales entran en el SERVICIO, no en el reintegro: FLIT los cobra por hacer
  // algo, no reintegra un desembolso. Y nunca están pendientes —no hay tarifa que configurar ni
  // recibo que esperar—, así que no pueden anular el subtotal: solo suman.
  //
  // Sumarlos aquí no es opcional. `EXPR_TOTAL` ya los mete en el total de la fila y `SELECT_TOTALES`
  // en el agregado; si este subtotal se quedara con el trámite digital, `totalReintegro +
  // totalServicio` dejaría de dar `total` en toda fila con servicios (RN-02), la columna «Servicio»
  // del Excel no cuadraría con su pie y el detalle no cuadraría con el consolidado.
  const totalServicio = pendiente(ETIQUETA.tramiteDigital)
    ? null
    : redondear((f.tramiteDigital ?? 0) + (f.serviciosAdicionales ?? 0));
  return { totalReintegro, totalServicio };
}

/**
 * Las columnas de este archivo a partir de la fila cruda del `select`. Lee las claves de
 * `SELECT_COLUMNAS_REPORTE` y la fecha de aprobación ya normalizada por `aFila`.
 */
/**
 * El comprador principal que necesita `bloqueTitularFlit2` (Bug #14817). Null si el trámite no tiene
 * comprador: entonces el bloque queda vacío, sin fallar.
 */
function compradorPrincipalFlit2(r: Record<string, unknown>): CompradorFlit2Titular | null {
  if (r.titularOrden === null || r.titularOrden === undefined) return null;
  return {
    orden: Number(r.titularOrden),
    nombreCompletoFlit2: (r.titularNombreCompletoFlit2 as string | null | undefined) ?? null,
  };
}

/**
 * El bloque del titular de la fila. FLIT 1 lee `flit_raw` (sin cambios). Solo si el bloque del crudo
 * sale vacío y el trámite es `fuente = 'flit2'`, se decide con el comprador principal (Bug #14817).
 */
function titularDeFila(r: Record<string, unknown>) {
  const delCrudo = bloqueTitular({
    tipo: r.titularTipoFlit, nombres: r.titularNombresFlit, apellidos: r.titularApellidosFlit,
  });
  if (delCrudo.claseId !== null || r.titularFuente !== 'flit2') return { ...delCrudo, flit2: false };
  return { ...bloqueTitularFlit2(r.titularTiposFlit2, compradorPrincipalFlit2(r)), flit2: true };
}

export function columnasDeFila(r: Record<string, unknown>, fechaAprobacionIso: string | null): ColumnasDeFila {
  const titular = titularDeFila(r);
  const codigo = celdaTexto(r.organismoCodigo as string | null);
  return {
    // FLIT 2 sin razón social = persona natural: el Excel deja Nombres/Apellidos vacíos (ver la marca).
    ...(titular.flit2 && titular.razonSocial === null && titular.nombrePila !== null
      ? { [TITULAR_FLIT2_NATURAL]: true as const } : {}),
    titularNombres: titular.nombrePila,
    titularApellidos: titular.apellidos,
    titularRazonSocial: titular.razonSocial,
    titularTipoDocumento: esTipoDocumento(titular.claseId) ? titular.claseId : null,
    titularDocumento: celdaTexto(r.titularDocumento as string | null),
    titularCorreo: celdaTexto(r.titularCorreo as string | null),
    titularTelefono: celdaTexto(r.titularTelefono as string | null),
    titularDireccion: celdaTexto(r.titularDireccion as string | null),
    organismoCodigo: codigo,
    organismoNombre: nombreOrganismo(codigo, r.organismoAlias as string | null),
    ...periodoDe(fechaAprobacionIso),
  };
}

/**
 * Las entradas de la faceta de organismos: una por código PRESENTE en los trámites (el null no
 * genera entrada), con el mismo nombre que enseña la columna, ordenadas por ese nombre. El orden
 * va aquí y no en SQL porque el nombre puede venir del catálogo compilado, que la base no conoce.
 */
export function facetaOrganismos(
  filas: Array<{ codigo: string | null; alias: string | null }>,
): Array<{ valor: string; nombre: string }> {
  const vistos = new Map<string, string>();
  for (const f of filas) {
    const codigo = celdaTexto(f.codigo);
    if (codigo === null || vistos.has(codigo)) continue;
    vistos.set(codigo, nombreOrganismo(codigo, f.alias) ?? codigo);
  }
  return [...vistos.entries()]
    .map(([valor, nombre]) => ({ valor, nombre }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}
