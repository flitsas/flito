// FLITO OCR — parser determinístico de la factura de venta que emite FLIT (HU #12826, Épica #12809,
// Feature #12821). Funciones PURAS sobre el texto de `pdftotext -layout`: ni E/S, ni logs, ni OCR.
//
// La factura FLIT trae los datos del vehículo en el bloque «Notas Finales», como pares `Clave:valor`
// separados por barras, y la dirección del comprador en la columna derecha del bloque «Datos del
// Adquiriente». Leerlos de ahí cuesta cero llamadas al motor OCR y no saca la factura del perímetro;
// el OCR solo entra cuando el bloque no está (PDF escaneado, otra plantilla) — ver
// `flito-impuestos.extraccion.ts`.
//
// Minimización (Ley 1581): la tabla de claves es CERRADA. Lo que no está en ella —en particular
// `Numerodecontacto1`, un teléfono— se descarta y nunca sale de este archivo. Del adquiriente solo se
// leen dirección, ciudad y departamento; ni nombre, ni documento, ni correo, ni teléfono.

import { parsearCilindrada, type CampoExtraido, type ExtraccionFacturaVentaImpuestoCampos } from '@operaciones/shared-types';

/** Los 7 campos vehiculares que persiste el análisis post-envío (AC1). */
export const CAMPOS_VEHICULO_FACTURA = ['vin', 'marca', 'linea', 'anioVehiculo', 'color', 'cilindrada', 'clase'] as const;
export type CampoVehiculoFactura = (typeof CAMPOS_VEHICULO_FACTURA)[number];
export type ExtraccionVehiculoFactura = Record<CampoVehiculoFactura, CampoExtraido>;

/** Los 3 campos de dirección del adquiriente. */
export const CAMPOS_DIRECCION_FACTURA = ['direccion', 'municipio', 'departamento'] as const;
export type CampoDireccionFactura = (typeof CAMPOS_DIRECCION_FACTURA)[number];
export type DireccionAdquiriente = Record<CampoDireccionFactura, CampoExtraido>;

/** Los 3 datos del documento (HU #14293). Lista propia: no alimenta ni el semáforo ni la comparación. */
export const CAMPOS_DOCUMENTO_FACTURA = ['numeroFactura', 'fechaFactura', 'avaluoComercial'] as const;
export type CampoDocumentoFactura = (typeof CAMPOS_DOCUMENTO_FACTURA)[number];
export type DatosDocumentoFactura = Record<CampoDocumentoFactura, CampoExtraido>;

export const AUSENTE: CampoExtraido = Object.freeze({ valor: null, confianza: 0, confiable: false }) as CampoExtraido;
const ausente = (): CampoExtraido => ({ ...AUSENTE });
const valido = (valor: string, confianza = 1): CampoExtraido => ({ valor, confianza, confiable: true });
const dudoso = (crudo: string): CampoExtraido => ({ valor: crudo.slice(0, 100), confianza: 0.5, confiable: false });

/** NFD, sin diacríticos, minúsculas, solo alfanuméricos: «AñoVehículo» → `anovehiculo`. */
export function normalizarClave(clave: string): string {
  return clave.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

// ─────────────────────────────── Normalizadores (también del fallback OCR) ───────────────────────────────

/** VIN: sin espacios (un salto de línea lo parte), mayúsculas, 17 caracteres sin I/O/Q. */
export function vinFacturaN(v: string): string | null {
  const s = v.replace(/\s/g, '').toUpperCase();
  return /^[A-HJ-NPR-Z0-9]{17}$/.test(s) ? s : null;
}

/** Año del vehículo: 4 dígitos entre 1950 y el año en curso + 2. */
export function anioVehiculoN(v: string, ahora: Date = new Date()): string | null {
  const s = v.trim();
  if (!/^\d{4}$/.test(s)) return null;
  const n = Number(s);
  return n >= 1950 && n <= ahora.getUTCFullYear() + 2 ? s : null;
}

/**
 * Cilindrada en cc conservando el decimal (Épica #14713, decisión 10): «1.598», «1598 cc» → `1598`;
 * «144.8» → `144.8`; «124,59» → `124.59`. Lo lee `parsearCilindrada` (shared-types). `0` es válido
 * (eléctrico); ≥ 100000 o ilegible → `null`.
 */
export function cilindradaN(v: string): string | null {
  const n = parsearCilindrada(v);
  return n !== null && n < 100000 ? String(n) : null;
}

const textoN = (max: number) => (v: string): string | null => {
  const s = v.replace(/\s+/g, ' ').trim();
  return s.length >= 1 && s.length <= max ? s : null;
};

/** Línea: 1–100 caracteres; un valor que parece un año («Modelo:2026») no es una línea. */
export function lineaN(v: string): string | null {
  const s = textoN(100)(v);
  return s && !/^\d{4}$/.test(s) ? s : null;
}

// ─────────────────────────────── Notas Finales ───────────────────────────────

/** Clave normalizada → campo. Cualquier otra clave se descarta (tabla cerrada). */
const CLAVES: Readonly<Record<string, CampoVehiculoFactura>> = {
  vin: 'vin',
  marca: 'marca',
  modelo: 'linea',
  linea: 'linea',
  anovehiculo: 'anioVehiculo',
  aniovehiculo: 'anioVehiculo',
  color: 'color',
  cilindrada: 'cilindrada',
  clase: 'clase',
};

const VALIDAR: Readonly<Record<CampoVehiculoFactura, (v: string) => string | null>> = {
  vin: vinFacturaN,
  marca: textoN(60),
  linea: lineaN,
  anioVehiculo: (v) => anioVehiculoN(v),
  color: textoN(60),
  cilindrada: cilindradaN,
  clase: textoN(60),
};

/** Líneas del bloque: desde `Notas Finales` hasta `Datos Totales` (o el final). `null` sin cabecera. */
function bloqueNotasFinales(texto: string): string[] | null {
  const lineas = texto.split(/\r?\n/);
  const ini = lineas.findIndex((l) => /^\s*Notas Finales\s*$/i.test(l));
  if (ini < 0) return null;
  const resto = lineas.slice(ini + 1);
  const fin = resto.findIndex((l) => /^\s*Datos Totales\b/i.test(l));
  return fin < 0 ? resto : resto.slice(0, fin);
}

/**
 * Parser del bloque «Notas Finales». `null` = sin bloque reconocible (sin cabecera, o ninguna de las
 * claves de la tabla): quien llama cae al OCR. Un bloque incompleto NO es `null`: los faltantes
 * quedan `confiable:false`.
 *
 * Confianza: valor válido → 1 / `confiable`; presente pero inválido o repetido con valores distintos
 * → 0.5 / no confiable; ausente → 0 / no confiable.
 */
export function parsearNotasFinales(texto: string): ExtraccionVehiculoFactura | null {
  const bloque = bloqueNotasFinales(texto);
  if (!bloque) return null;
  const unido = bloque.join(' ').replace(/\s+/g, ' ');

  const crudos = new Map<CampoVehiculoFactura, string[]>();
  for (const segmento of unido.split('|')) {
    const i = segmento.indexOf(':');
    if (i < 0) continue;
    const campo = CLAVES[normalizarClave(segmento.slice(0, i))];
    if (!campo) continue;
    const valor = segmento.slice(i + 1).trim();
    crudos.set(campo, [...(crudos.get(campo) ?? []), valor]);
  }
  if (crudos.size === 0) return null;

  const salida = {} as ExtraccionVehiculoFactura;
  for (const campo of CAMPOS_VEHICULO_FACTURA) {
    const vals = crudos.get(campo);
    if (!vals || vals.length === 0) { salida[campo] = ausente(); continue; }
    const normalizados = vals.map((v) => VALIDAR[campo](v));
    const distintos = new Set(normalizados.map((n, k) => n ?? `\u0000${vals[k]}`));
    const unico = normalizados[0];
    salida[campo] = distintos.size === 1 && unico !== null ? valido(unico) : dudoso(vals[0]);
  }
  return salida;
}

// ─────────────────────────────── Línea desde «Descripción» del producto ───────────────────────────────

/** Etiquetas que cortan el valor de la línea dentro de la descripción del producto. */
const CORTES_DESCRIPCION = /\b(?:MODELO|COLOR|MOTOR|CHASIS|VIN|SERIE|CILINDRADA|CLASE|MARCA|A[NÑ]O|TIPO|CARROCER[IÍ]A|COMBUSTIBLE|PLACA)\b/i;

/**
 * Fila de producto en el texto de `pdftotext -raw`: `No. Código Descripción U/M Cantidad Precio…`,
 * separados por UN espacio. La descripción es lo que queda entre el código y el par «U/M cantidad»
 * seguido de un importe (ancla: token + número + token con dígitos).
 *
 * Por qué `-raw` y no `-layout`: en la plantilla FLIT, `-layout` parte las palabras de la columna
 * «Descripción» con espacios espurios por el interletrado (medido en las 6 muestras: 12 letras
 * salen como 4 «palabras»); `-raw` las conserva enteras. Notas Finales y Adquiriente siguen en
 * `-layout`, que es el que respeta las dos columnas del adquiriente.
 */
const FILA_PRODUCTO = /^(\d{1,3})\s+\S+\s+(.+?)\s+\S+\s+\d+(?:[.,]\d+)?\s+\S*\d/;

/**
 * Descripción del producto de «Detalles de Productos» (decisión del humano, 2026-09-23: la línea
 * del vehículo viene ahí, no en Notas Finales), sobre el texto `-raw`. `unica` es `true` solo si la
 * factura tiene UNA fila de producto y es la `1`: con varias (accesorios, servicios) no se sabe
 * cuál es el vehículo y la regla no adivina.
 */
export function descripcionProducto(textoRaw: string): { descripcion: string; unica: boolean } | null {
  const filas = textoRaw.split(/\r?\n/).map((l) => FILA_PRODUCTO.exec(l.trim())).filter((m): m is RegExpExecArray => m !== null);
  if (filas.length === 0) return null;
  const descripcion = filas[0][2].replace(/\s+/g, ' ').trim();
  return { descripcion, unica: filas.length === 1 && filas[0][1] === '1' };
}

/**
 * Regla ACOTADA para la línea desde la descripción del producto. Da `confiable: true` solo con un
 * patrón inequívoco:
 *   1. La etiqueta explícita `LINEA`/`LÍNEA` (con o sin `:`) → el valor que la sigue, hasta la
 *      siguiente etiqueta conocida (`MODELO`, `COLOR`, `MOTOR`…), una coma o el final.
 *   2. Sin etiqueta: la factura tiene UNA sola fila de producto y su descripción no trae ninguna
 *      etiqueta conocida → la descripción entera ES la línea (formato de las facturas FLIT de
 *      vehículo: la celda trae solo la línea). Si empieza por la marca de Notas Finales, se le quita.
 *
 * Todo lo demás (varias filas de producto, etiquetas de otros datos sin `LINEA`, valor vacío o que
 * parece un año) es DUDOSO y devuelve el campo ausente —`valor: null`, `confiable: false`— sin
 * fallar el paso ni llamar al OCR. Un campo no confiable no cuenta como diferencia en el semáforo
 * de la HU 12827 (ver `ExtraccionFacturaVentaImpuesto`).
 */
export function lineaDesdeDescripcion(
  producto: { descripcion: string; unica: boolean } | null, marca: string | null = null,
): CampoExtraido {
  if (!producto) return ausente();
  const { descripcion } = producto;
  const etiquetada = /\bL[IÍ]NEA\b\s*:?\s*(.+)$/i.exec(descripcion);
  if (etiquetada) {
    const v = lineaN(etiquetada[1].split(CORTES_DESCRIPCION)[0].split(/[,;|]/)[0].replace(/[-:.\s]+$/, ''));
    return v ? valido(v) : ausente();
  }
  if (!producto.unica || CORTES_DESCRIPCION.test(descripcion) || !/\p{L}/u.test(descripcion)) return ausente();
  let v = descripcion;
  if (marca && v.toUpperCase().startsWith(`${marca.toUpperCase()} `)) {
    v = v.slice(marca.length);
  }
  const linea = lineaN(v);
  return linea ? valido(linea) : ausente();
}

// ─────────────────────────────── Adquiriente ───────────────────────────────

const ETIQUETAS_ADQUIRIENTE: ReadonlyArray<[CampoDireccionFactura, RegExp, number]> = [
  ['direccion', /(?:^|\s{2,})Direcci[oó]n\s+(.+?)\s*$/, 300],
  ['municipio', /(?:^|\s{2,})Ciudad\s+(.+?)\s*$/, 100],
  ['departamento', /(?:^|\s{2,})Departamento\s+(.+?)\s*$/, 100],
];

/**
 * Dirección, ciudad y departamento del COMPRADOR: región desde `Datos del Adquiriente` hasta
 * `Detalles de Productos` (el Emisor, que va antes, usa las mismas etiquetas). Gana la primera
 * coincidencia de la región. Confianza 0.9: heurística de columnas, no una etiqueta con `:`. El
 * departamento se guarda como venga (puede ser un código); normalizarlo es de la HU 12833.
 */
export function parsearAdquiriente(texto: string): DireccionAdquiriente {
  const salida: DireccionAdquiriente = { direccion: ausente(), municipio: ausente(), departamento: ausente() };
  const lineas = texto.split(/\r?\n/);
  const ini = lineas.findIndex((l) => /Datos del Adquiriente/i.test(l));
  if (ini < 0) return salida;
  const region: string[] = [];
  for (const l of lineas.slice(ini)) {
    if (/Detalles de Productos/i.test(l)) break;
    region.push(l);
  }
  for (const [campo, re, max] of ETIQUETAS_ADQUIRIENTE) {
    for (const l of region) {
      const m = re.exec(l);
      if (!m) continue;
      const v = textoN(max)(m[1]);
      if (v) salida[campo] = valido(v, 0.9);
      break;
    }
  }
  return salida;
}

// ─────────────────────────────── Datos del documento (HU #14293) ───────────────────────────────
//
// Número, fecha de emisión y avalúo, para el Excel de la cola. Se muestran, no deciden: cada uno lleva
// su propio `confiable` y ninguno entra en `CAMPOS_VEHICULO_FACTURA`/`CAMPOS_DIRECCION_FACTURA`, que
// son las listas de `confiables()`, `facturaIlegible` y el semáforo.

const HASH_HEX = /^[0-9a-f]{24,}$/i;
const NUMERO_FACTURA = /^(?=.*\d)[A-Z0-9][A-Z0-9-]{1,28}[A-Z0-9]$/;

/**
 * Número de factura: 3–30 caracteres `[A-Z0-9-]` con algún dígito y que no sea un hash hexadecimal.
 * Quita los espacios: el OCR puede devolver prefijo y consecutivo separados (`FV99 1234`). No pasa a
 * mayúsculas: lo que no está impreso así no es un número de factura (la continuación de un CUFE).
 */
export function numeroFacturaN(v: string): string | null {
  const s = v.replace(/\s+/g, '');
  return NUMERO_FACTURA.test(s) && !HASH_HEX.test(s) ? s : null;
}

/** `AAAA-MM-DD` si el día existe en ese mes. Sin `Date`: nada de husos que puedan mover el día. */
function fechaCalendario(anio: string, mes: string, dia: string): string | null {
  const a = Number(anio); const m = Number(mes); const d = Number(dia);
  if (a < 1900 || m < 1 || m > 12 || d < 1) return null;
  const bisiesto = (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0;
  const dias = [31, bisiesto ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
  return d <= dias ? `${anio}-${mes}-${dia}` : null;
}

/**
 * Fecha de factura: acepta `aaaa-mm-dd` y `dd/mm/aaaa[ hh:mm[:ss]]`, con la hora separada por espacio o
 * por coma (`31/01/2030, 15:48`); devuelve `AAAA-MM-DD`, sin la hora.
 */
export function fechaFacturaN(v: string): string | null {
  const s = v.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (iso) return fechaCalendario(iso[1], iso[2], iso[3]);
  const dmy = /^(\d{2})\/(\d{2})\/(\d{4})(?:(?:\s+|,\s*)(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?)?$/.exec(s);
  return dmy ? fechaCalendario(dmy[3], dmy[2], dmy[1]) : null;
}

/** Tope de la parte entera: el importe acaba en un número de Excel y ahí no puede perder centavos. */
const MAX_DIGITOS_ENTEROS = 13;

/** Las formas sin ambigüedad: [regex, separador de miles que se quita, separador decimal]. */
const FORMAS_IMPORTE: ReadonlyArray<[RegExp, RegExp | null, string | null]> = [
  [/^\d+$/, null, null],
  [/^\d+\.\d{1,2}$/, null, '.'],
  [/^\d+,\d{1,2}$/, null, ','],
  [/^\d{1,3}(?:,\d{3})+\.\d{1,2}$/, /,/g, '.'],
  [/^\d{1,3}(?:\.\d{3})+,\d{1,2}$/, /\./g, ','],
  [/^\d{1,3}(?:,\d{3}){2,}$/, /,/g, null],
  [/^\d{1,3}(?:\.\d{3}){2,}$/, /\./g, null],
];

/**
 * Importe a cadena canónica `1234567.89`, con los decimales tal como están impresos. Se decide el
 * formato ANTES de convertir nada (ni `parseFloat`, ni `normalizarPesos`, que descarta los centavos).
 * `0` y `0.00` son válidos. Rechaza lo ambiguo —un solo separador con exactamente tres dígitos detrás,
 * `123,456` o `1.234`—, los negativos, las letras y los formatos mezclados.
 */
export function importeFacturaN(v: string): string | null {
  const s = v.trim().replace(/^\$\s*/, '');
  for (const [forma, miles, decimal] of FORMAS_IMPORTE) {
    if (!forma.test(s)) continue;
    const sinMiles = miles ? s.replace(miles, '') : s;
    const [entero, centavos] = decimal ? sinMiles.split(decimal) : [sinMiles, undefined];
    const canonico = entero.replace(/^0+(?=\d)/, '');
    if (canonico.length > MAX_DIGITOS_ENTEROS) return null;
    return centavos === undefined ? canonico : `${canonico}.${centavos}`;
  }
  return null;
}

/** Ausente sin crudos; válido si todos normalizan al mismo valor; dudoso si no (misma regla que Notas Finales). */
function campoDesdeCrudos(crudos: string[], normalizar: (v: string) => string | null): CampoExtraido {
  if (crudos.length === 0) return ausente();
  const normalizados = crudos.map(normalizar);
  const unico = normalizados[0];
  return unico !== null && normalizados.every((n) => n === unico) ? valido(unico) : dudoso(crudos[0]);
}

const ETIQUETA_NUMERO = /N[uú]mero\s*de\s*Factura\s*:?/i;
const ETIQUETA_CUFE = /C[oó]digo\s*[UÚ]nico|CUFE/i;
const ETIQUETA_EMISION = /Fecha\s*de\s*Emisi[oó]n\s*:?/i;
const ETIQUETA_SUBTOTAL = /Subtotal\s*Base\s*gravable\s*(?:\(\s*=\s*\))?/i;

const primerTokenSinHash = (s: string): string | null =>
  s.trim().split(/\s+/).find((t) => t !== '' && !HASH_HEX.test(t)) ?? null;

/**
 * El valor va en la línea SIGUIENTE a la cabecera, en la columna que comparte con la continuación del
 * CUFE. Una línea con `:` ya es otra etiqueta: hasta ahí se busca (el valor está ausente).
 */
function crudoNumeroFactura(lineas: string[], i: number, resto: string): string | null {
  const mismaLinea = primerTokenSinHash(resto.split(ETIQUETA_CUFE)[0]);
  if (mismaLinea) return mismaLinea;
  for (const l of lineas.slice(i + 1, i + 4)) {
    if (l.includes(':')) return null;
    const token = primerTokenSinHash(l);
    if (token) return token;
  }
  return null;
}

/** «Número de Factura:» de la plantilla A. El valor ya trae el prefijo: `Prefijo:` no se concatena. */
export function parsearNumeroFactura(texto: string): CampoExtraido {
  const lineas = texto.split(/\r?\n/);
  const crudos: string[] = [];
  lineas.forEach((l, i) => {
    const m = ETIQUETA_NUMERO.exec(l);
    if (!m) return;
    const crudo = crudoNumeroFactura(lineas, i, l.slice(m.index + m[0].length));
    if (crudo) crudos.push(crudo);
  });
  return campoDesdeCrudos(crudos, numeroFacturaN);
}

/**
 * «Fecha de Emisión:» de la plantilla A. Comparte línea con «Fecha de Vencimiento:», por eso el valor
 * se corta en la siguiente etiqueta: sin emisión queda ausente, nunca toma el vencimiento.
 */
export function parsearFechaEmision(texto: string): CampoExtraido {
  const crudos: string[] = [];
  for (const l of texto.split(/\r?\n/)) {
    const m = ETIQUETA_EMISION.exec(l);
    if (!m) continue;
    const resto = l.slice(m.index + m[0].length).trim();
    if (resto === '' || /^Fecha\b/i.test(resto)) continue;
    crudos.push(resto.split(/\s{2,}|\s+Fecha\b/i)[0]);
  }
  return campoDesdeCrudos(crudos, fechaFacturaN);
}

/** «Subtotal Base gravable» de la plantilla A: nunca «Totalmás impuestos» ni «Valor total…». */
export function parsearSubtotalBaseGravable(texto: string): CampoExtraido {
  const crudos: string[] = [];
  for (const l of texto.split(/\r?\n/)) {
    const m = ETIQUETA_SUBTOTAL.exec(l);
    if (!m) continue;
    const valor = l.slice(m.index + m[0].length).trim();
    if (valor) crudos.push(valor);
  }
  return campoDesdeCrudos(crudos, importeFacturaN);
}

export interface FilaProductoFactura {
  descripcion: string;
  /** Columna «Valor de Venta por Artículo», la última de la fila, tal como está impresa. */
  valorVenta: string;
}

const TOKEN_IMPORTE = /^\$?\d[\d.,]*$/;

/** Límites de la tabla de productos en `-raw`, que puede perder los espacios entre palabras. */
const INICIO_TABLA = /Detalles\s*de\s*Productos/i;
const FIN_TABLA = /Descuentos\s*y\s*Recargos|Nro\.?\s*Tipo|Datos\s*de\s*Referencia|Notas\s*Finales|Datos\s*Totales/i;

interface FilaNumerada extends FilaProductoFactura {
  numero: number;
  /** Un importe con `$` antes de la cola numérica: hay texto de otra fila metido en la descripción. */
  importeIntercalado: boolean;
}

/**
 * Una fila de la tabla de impuestos también casa con `FILA_PRODUCTO` (`1 IVA 01 IVA 19 $1.900.000,00`)
 * y contarla convertiría cada factura de un producto en una de varios: de un producto salen la cantidad
 * y al menos dos importes; de un impuesto, el porcentaje y uno solo.
 */
function filaDesdeLinea(linea: string): FilaNumerada | null {
  const l = linea.trim().replace(/\$\s+/g, '$');
  const m = FILA_PRODUCTO.exec(l);
  if (!m) return null;
  const tokens = l.split(/\s+/);
  let numericosFinales = 0;
  while (numericosFinales < tokens.length && TOKEN_IMPORTE.test(tokens[tokens.length - 1 - numericosFinales])) numericosFinales++;
  if (numericosFinales < 3) return null;
  return {
    numero: Number(m[1]),
    descripcion: m[2].replace(/\s+/g, ' ').trim(),
    valorVenta: tokens[tokens.length - 1],
    importeIntercalado: tokens.slice(0, tokens.length - numericosFinales).some((t) => t.startsWith('$')),
  };
}

/** Índices `[desde, hasta)` de la tabla de productos; el encabezado puede venir en dos renglones. */
function tablaProductos(lineas: string[]): [number, number] {
  const ini = lineas.findIndex((l, i) => INICIO_TABLA.test(l) || INICIO_TABLA.test(`${l} ${lineas[i + 1] ?? ''}`));
  if (ini < 0) return [0, 0];
  const fin = lineas.findIndex((l, i) => i > ini && FIN_TABLA.test(l));
  return [ini + 1, fin < 0 ? lineas.length : fin];
}

/**
 * Las filas de producto del texto `-raw`. `-raw` puede partir una fila en varios renglones (número,
 * código, descripción y, al final, U/M, cantidad e importes; Bug #15236): solo dentro de la tabla de
 * productos, los renglones que arrancan con el número de fila que toca se unen hasta completar una
 * fila que termine en un importe con `$`. Una fila entera en un renglón descarta lo que se venía uniendo.
 */
export function filasProducto(textoRaw: string): FilaProductoFactura[] {
  const lineas = textoRaw.split(/\r?\n/).map((l) => l.trim());
  const [desde, hasta] = tablaProductos(lineas);
  const filas: FilaProductoFactura[] = [];
  let siguiente = 1;
  let partida: string[] = [];
  const agregar = ({ numero, descripcion, valorVenta }: FilaNumerada) => {
    filas.push({ descripcion, valorVenta });
    siguiente = numero + 1;
    partida = [];
  };
  lineas.forEach((l, i) => {
    const entera = filaDesdeLinea(l);
    if (entera) { agregar(entera); return; }
    if (i < desde || i >= hasta) { partida = []; return; }
    if (partida.length === 0 && /^(\d{1,3})(?:\s|$)/.exec(l)?.[1] !== String(siguiente)) return;
    partida.push(l);
    const unida = filaDesdeLinea(partida.join(' '));
    if (unida && !unida.importeIntercalado && unida.valorVenta.startsWith('$')) agregar(unida);
  });
  return filas;
}

/** Compara dos importes canónicos como cadenas, sin coma flotante: `1234567.9` = `1234567.90`, `0` = `0.00`. */
function importesIguales(a: string, b: string): boolean {
  const sinCerosDecimales = (s: string) => (s.includes('.') ? s.replace(/\.?0+$/, '') : s);
  return sinCerosDecimales(a) === sinCerosDecimales(b);
}

/**
 * Avalúo de la fila identificada del vehículo. El subtotal solo se da por fiable si coincide con el
 * «Valor de Venta» de esa fila: una sola fila VISIBLE no prueba que haya un solo producto (otra con la
 * fila que no se reconozca no cuenta), y un descuento o cargo global también los separa.
 * Si el subtotal falta, es dudoso o no coincide (plantillas sin bloque de totales, p. ej.), se devuelve
 * el valor de la fila como NO confiable (Bug #15236): la UI lo advierte y permite corregirlo, en vez
 * de dejarlo en blanco.
 */
function avaluoDeFila(texto: string, fila: FilaProductoFactura): CampoExtraido {
  const subtotal = parsearSubtotalBaseGravable(texto);
  const valorFila = importeFacturaN(fila.valorVenta);
  if (subtotal.confiable && valorFila !== null && subtotal.valor !== null && importesIguales(valorFila, subtotal.valor)) return subtotal;
  return dudoso(valorFila ?? fila.valorVenta);
}

/**
 * Avalúo (AC4–AC6): el valor del vehículo antes de impuestos. Una fila de producto → se contrasta con
 * el subtotal gravable ({@link avaluoDeFila}). Varias → solo la fila cuya descripción trae el VIN
 * confiable de Notas Finales, porque es lo único que la identifica con certeza, y sale su valor sin
 * contrastar con el subtotal (que suma todas); si no hay una y solo una, ausente. Sin filas
 * reconocibles no se sabe cuál es el vehículo: ausente también.
 */
export function avaluoDesdeFactura(texto: string, textoRaw: string, vin: string | null): CampoExtraido {
  const filas = filasProducto(textoRaw);
  if (filas.length === 1) return avaluoDeFila(texto, filas[0]);
  if (!vin) return ausente();
  const delVehiculo = filas.filter((f) => f.descripcion.replace(/\s/g, '').toUpperCase().includes(vin));
  return delVehiculo.length === 1 ? campoDesdeCrudos([delVehiculo[0].valorVenta], importeFacturaN) : ausente();
}

/** Los 3 datos del documento de una factura con Notas Finales. Cada uno se evalúa por separado (AC7). */
export function parsearDatosDocumento(texto: string, textoRaw: string, vin: string | null): DatosDocumentoFactura {
  return {
    numeroFactura: parsearNumeroFactura(texto),
    fechaFactura: parsearFechaEmision(texto),
    avaluoComercial: avaluoDesdeFactura(texto, textoRaw, vin),
  };
}

/** Las 13 claves que persiste el análisis, en el orden del jsonb. */
export function extraccionCompleta(
  vehiculo: Partial<ExtraccionVehiculoFactura>, direccion: Partial<DireccionAdquiriente>,
  documento: Partial<DatosDocumentoFactura> = {},
): ExtraccionFacturaVentaImpuestoCampos {
  const salida: ExtraccionFacturaVentaImpuestoCampos = {};
  for (const c of CAMPOS_VEHICULO_FACTURA) salida[c] = vehiculo[c] ?? ausente();
  for (const c of CAMPOS_DIRECCION_FACTURA) salida[c] = direccion[c] ?? ausente();
  for (const c of CAMPOS_DOCUMENTO_FACTURA) salida[c] = documento[c] ?? ausente();
  return salida;
}
