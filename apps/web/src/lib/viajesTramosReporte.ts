// Épica #15021, B3U-c — las líneas de traslado del panel «Viajes de logística» del Reporte de costos, agrupadas por
// viaje (tramo). UX `docs/ux/logistica-tramos-en-flit-15021.md` §10.5 y F8; contrato G9/G10
// (`docs/diseno/epica-15021-n2-b3u-delta.md`).
//
// Todo es puro. Lo que no está aquí es deliberado:
//   · NO se suma nada: «Total logística» viene del servidor. Aquí solo se cuentan TRAMOS (`trasladoId` distinto, P10).
//   · NO se inventa cabecera: una línea de un sello anterior a N2 no trae `origen` ni `medio`, y se pinta como antes.
import {
  MEDIO_TRAMO_LABEL, TIPO_DOCUMENTO_LOGISTICA_LABEL, esConceptoLineaLiquidable,
  type ConceptoLineaVisible, type ConceptoTarifa, type LineaTrasladoLogistica,
} from '@operaciones/shared-types';
import { pesos } from './pesos';
import { fechaCorta, lista, plural } from './recogidaHoy';
import { etiquetaLlave } from './tarifas';

/**
 * Una línea tal como la manda el desglose `vigente` de N2 (G10): con `incluido` y `sin_tarifa`, y `precio` null solo
 * sin tarifa. Es la forma que `LineaTrasladoLogistica` toma en shared-types con la implementación de N2; aquí se acepta
 * también la de antes (solo liquidables, precio siempre número), así que el panel compila y pinta con las dos.
 */
export type LineaVisible = Omit<LineaTrasladoLogistica, 'conceptoPrecio' | 'precio'> & {
  conceptoPrecio: ConceptoLineaVisible;
  precio: number | null;
};

/** Los cinco viajes que el panel nombra (§10.5). */
export type ClaseTramo = 'a_flit' | 'correo' | 'desde_flit' | 'tercero' | 'al_cliente';

const TITULO_TRAMO: Record<ClaseTramo, string> = {
  a_flit: 'Viaje a FLIT',
  correo: 'Llegó a FLIT por correo',
  desde_flit: 'Entrega desde FLIT',
  tercero: 'Lo recogió un tercero en FLIT',
  al_cliente: 'Viaje al cliente',
};

/** El mismo viaje dentro de una frase: «Tarifa aplicada: $ 14.000 a la entrega desde FLIT.» (F8). */
const AL_TRAMO: Record<ClaseTramo, string> = {
  a_flit: 'al viaje a FLIT',
  correo: 'al envío por correo',
  desde_flit: 'a la entrega desde FLIT',
  tercero: 'a la entrega a un tercero',
  al_cliente: 'al viaje al cliente',
};

/**
 * La tarifa que le falta a una línea `sin_tarifa`, por su ruta (§3.9). Solo los viajes con mensajero quedan sin tarifa:
 * el correo y la paquetería llevan su costo digitado y el tercero no cobra.
 */
const TARIFA_DEL_TRAMO: Record<ClaseTramo, ConceptoTarifa | null> = {
  a_flit: 'logistica_flit',
  correo: null,
  desde_flit: 'logistica_flit_cliente',
  tercero: null,
  al_cliente: 'logistica_cliente',
};

/** El viaje de la línea, o null si es de un sello anterior a N2 (sin `origen` ni `medio`). */
export function claseTramo(l: Pick<LineaVisible, 'origen' | 'medio' | 'destino'>): ClaseTramo | null {
  if (l.origen === undefined || l.medio === undefined) return null;
  if (l.destino === 'flit') return l.medio === 'correo_externo' ? 'correo' : 'a_flit';
  if (l.origen === 'flit') return l.medio === 'tercero' ? 'tercero' : 'desde_flit';
  return 'al_cliente';
}

/** «Mensajero · 9 dic.» · «Paquetería · Mensajería Exprés Demo · guía 7781-2290 · 14 dic.»: lo que venga. */
export function detalleTramo(l: Pick<LineaVisible, 'medio' | 'transportadora' | 'guia' | 'fecha'>): string {
  const partes = [
    l.medio ? MEDIO_TRAMO_LABEL[l.medio] : '',
    l.transportadora ?? '',
    l.guia ? `guía ${l.guia}` : '',
    l.fecha ? fechaCorta(l.fecha) : '',
  ];
  return partes.filter((p) => p.trim() !== '').join(' · ');
}

/** Un viaje del panel: su cabecera (null = sello anterior, sin cabecera) y sus documentos, en el orden del servidor. */
export interface TramoPanel {
  trasladoId: string;
  clase: ClaseTramo | null;
  titulo: string | null;
  detalle: string;
  lineas: LineaVisible[];
}

/** Agrupa por `trasladoId` en el orden en que llegan las líneas (el del sello: `created_at`, `id`). */
export function agruparPorTramo(lineas: readonly LineaVisible[]): TramoPanel[] {
  const porTramo = new Map<string, TramoPanel>();
  for (const l of lineas) {
    let tramo = porTramo.get(l.trasladoId);
    if (!tramo) {
      const clase = claseTramo(l);
      tramo = { trasladoId: l.trasladoId, clase, titulo: clase ? TITULO_TRAMO[clase] : null, detalle: detalleTramo(l), lineas: [] };
      porTramo.set(l.trasladoId, tramo);
    }
    tramo.lineas.push(l);
  }
  return [...porTramo.values()];
}

/** Viajes = tramos distintos, no líneas: dos documentos en el mismo viaje son un viaje (P10). */
export const contarTramos = (lineas: readonly Pick<LineaVisible, 'trasladoId'>[]): number =>
  new Set(lineas.map((l) => l.trasladoId)).size;

/** El documento de la línea: «Licencia de tránsito», «Placa». */
export const nombreDocumentoLinea = (l: Pick<LineaVisible, 'tipoDocumento'>): string =>
  l.tipoDocumento ? TIPO_DOCUMENTO_LOGISTICA_LABEL[l.tipoDocumento] : 'Documento';

/** Lo que la línea enseña a la derecha, por concepto (§10.5). `sin_tarifa` lo pinta el panel: chip y botón. */
export type ValorLinea =
  | { clase: 'precio'; texto: string; nota: string | null }
  | { clase: 'incluido'; texto: string; nota: string }
  | { clase: 'sin_cobro'; texto: string }
  | { clase: 'sin_tarifa' };

export function valorLinea(l: Pick<LineaVisible, 'conceptoPrecio' | 'precio'>): ValorLinea {
  switch (l.conceptoPrecio) {
    case 'sin_tarifa':
      return { clase: 'sin_tarifa' };
    case 'incluido':
      return { clase: 'incluido', texto: 'Incluido', nota: 'se cobra una vez por trámite' };
    case 'sin_cobro':
      return { clase: 'sin_cobro', texto: 'Sin cobro' };
    case 'costo_externo':
      return { clase: 'precio', texto: textoPrecio(l.precio), nota: 'costo del envío' };
    default:
      return { clase: 'precio', texto: textoPrecio(l.precio), nota: null };
  }
}

/** Un precio congelado de 0 se nombra «Sin costo», como antes; un null fuera de `sin_tarifa` no debería llegar. */
const textoPrecio = (precio: number | null): string => (precio === null ? '—' : precio === 0 ? 'Sin costo' : pesos(precio));

// ── «Aplicar tarifa» (G9) ────────────────────────────────────────────────────────────────────────────────────────

/** La nota naranja del pie, con alguna línea sin tarifa (§10.5). */
export const NOTA_SIN_TARIFA = 'Una línea sin tarifa no suma al total ni se liquida hasta que se aplique.';

/**
 * El toast del 200 con `aplicadas > 0` (F8): «Tarifa aplicada: $ 14.000 a la entrega desde FLIT.». El precio sale del
 * desglose recargado; si no se pudo leer, la frase va sin él.
 */
export function textoTarifaAplicada(aplicadas: number, linea: LineaVisible | undefined): string {
  if (aplicadas > 1) return `Tarifa aplicada a ${aplicadas} líneas.`;
  const clase = linea ? claseTramo(linea) : null;
  const destino = clase ? ` ${AL_TRAMO[clase]}` : '';
  const conPrecio = linea && esConceptoLineaLiquidable(linea.conceptoPrecio) && linea.precio !== null;
  return conPrecio ? `Tarifa aplicada: ${pesos(linea.precio as number)}${destino}.` : `Tarifa aplicada${destino}.`;
}

/**
 * El aviso persistente de `sinVigencia` (F8): «<Compañía> todavía no tiene tarifa «Entrega de FLIT a cliente». Cuando
 * Financiera la fije en Tarifas, vuelva a aplicarla. La línea sigue sin tarifa.». El título, «No se aplicó la tarifa.»,
 * lo pone el aviso.
 */
export function textoSinVigencia(empresa: string | null, lineas: readonly LineaVisible[]): string {
  const tarifas = [...new Set(lineas.map((l) => {
    const clase = claseTramo(l);
    const concepto = clase ? TARIFA_DEL_TRAMO[clase] : null;
    return concepto ? `«${etiquetaLlave({ concepto, tipoTramite: null })}»` : '';
  }).filter(Boolean))];
  const quien = empresa?.trim() || 'La compañía';
  const falta = tarifas.length === 0
    ? 'todavía no tiene la tarifa de este viaje'
    : tarifas.length === 1 ? `todavía no tiene tarifa ${tarifas[0]}` : `todavía no tiene las tarifas ${lista(tarifas)}`;
  const una = lineas.length <= 1;
  const sigue = una ? 'La línea sigue sin tarifa.' : `Las ${lineas.length} líneas siguen sin tarifa.`;
  return `${quien} ${falta}. Cuando Financiera ${tarifas.length > 1 ? 'las fije' : 'la fije'} en Tarifas, ${una && tarifas.length <= 1 ? 'vuelva a aplicarla' : 'vuelva a aplicarlas'}. ${sigue}`;
}

/** `omitidas`, sin jerga: la línea ya no estaba sin tarifa, ya no existe o su trámite se liquidó entretanto. */
export function textoOmitidas(n: number): string {
  if (n === 1) {
    return 'No se cambió nada: esa línea ya no estaba sin tarifa (ya tenía precio, se quitó o el trámite se liquidó). El panel muestra lo que hay ahora.';
  }
  return `No se cambiaron ${plural(n, 'línea', 'líneas')}: ya no estaban sin tarifa (ya tenían precio, se quitaron o el trámite se liquidó). El panel muestra lo que hay ahora.`;
}
