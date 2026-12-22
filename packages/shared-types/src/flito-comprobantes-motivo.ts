// Bug #15217: cuándo aplicar un comprobante exige un motivo escrito. Lo usan la pantalla, para pedirlo, y el API, que manda:
// vuelve a armar `LecturaSegura` desde la fila y no se fía de la del cliente. Puro.

import { ConceptoCosto } from './flito-conceptos.js';

/** En el orden en que se preguntan: la pantalla pregunta por la primera. */
export const CAUSAS_MOTIVO = ['placa_contradice', 'sin_sello', 'cambia_tipo', 'cambia_concepto', 'cambia_dato'] as const;
export type CausaMotivo = (typeof CAUSAS_MOTIVO)[number];

/** Lo leído con seguridad suficiente para que contradecirlo haya que explicarlo. */
export interface LecturaSegura {
  /** Al menos dos lecturas iguales y ninguna distinta, exista o no en FLITO. */
  placa: string | null;
  /** Confiable y sin `sugerenciaConcepto` que lo discuta. */
  concepto: ConceptoCosto | null;
  /** Confiable. */
  esPago: boolean | null;
  /** Aplicado como impuesto no consta el sello: se negó o no se pudo saber. `false` en un `recibo_caja_impuesto`, que está exento. */
  sinSello: boolean;
  /**
   * Alguna lectura NIEGA el pago: «No tiene sello de pago». Con `sinSello` y esto en `false` no se pudo saber: «No vimos el
   * sello de pago». Solo cambia el texto; nunca es `true` si `sinSello` es `false`.
   */
  selloNegado: boolean;
}

/** Lo que la persona va a aplicar. `placa` es la del trámite elegido (`null` = no tiene en FLITO). */
export interface DecisionAplicar {
  placa: string | null;
  concepto: ConceptoCosto;
  esPago: boolean;
  /** De `cambiaDatoSeguro`. */
  cambiaDato: boolean;
}

const soloPlaca = (v: string | null): string => (v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Por qué hace falta motivo, en el orden de `CAUSAS_MOTIVO`. Vacío = no hace falta. */
export function causasDeMotivo(l: LecturaSegura, d: DecisionAplicar): CausaMotivo[] {
  const leida = soloPlaca(l.placa);
  const elegida = soloPlaca(d.placa);
  const sinSello = d.esPago && d.concepto === ConceptoCosto.IMPUESTO && l.sinSello;
  const hay: Record<CausaMotivo, boolean> = {
    placa_contradice: leida !== '' && elegida !== '' && leida !== elegida,
    sin_sello: sinSello,
    // Sin sello ya pregunta por qué se aplica como pago: no se pregunta dos veces lo mismo.
    cambia_tipo: d.esPago && l.esPago === false && !sinSello,
    cambia_concepto: l.concepto !== null && l.concepto !== d.concepto,
    cambia_dato: d.cambiaDato,
  };
  return CAUSAS_MOTIVO.filter((c) => hay[c]);
}

/** «95.000», «$ 95000» y «95000.00» → 95000. Uno o dos dígitos tras el último separador son decimales. `null` si no es un número. */
export function aPesos(v: string): number | null {
  if (!/^\$?[\d.,\s]*\d$/.test(v)) return null;
  const [, entero, decimal] = /^(.*?)(?:[.,](\d{1,2}))?$/.exec(v.replace(/[^\d.,]/g, ''))!;
  return Number(`${entero!.replace(/\D/g, '')}.${decimal ?? '0'}`);
}

function mismoDato(campo: string, a: string, b: string): boolean {
  if (a.trim() === b.trim()) return true;
  if (campo !== 'valorTotal' && campo !== 'destino.valorTotal') return false;
  const n = aPesos(a.trim());
  return n !== null && n === aPesos(b.trim());
}

/** ¿`nuevos` cambia algo que se leyó con seguridad? Las claves son las de `campos[]`, con `destino.` en las del extractor especializado. */
export function cambiaDatoSeguro(
  campos: readonly { campo: string; valor: string | null; confiable: boolean }[], nuevos: Readonly<Record<string, string | undefined>>,
): boolean {
  return campos.some((c) => {
    const nuevo = nuevos[c.campo];
    return nuevo !== undefined && c.confiable && c.valor !== null && !mismoDato(c.campo, c.valor, nuevo);
  });
}
