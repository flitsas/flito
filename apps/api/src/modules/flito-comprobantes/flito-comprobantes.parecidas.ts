// Comprobantes universales — Bug #15217: placas parecidas a una mal leída, para SUGERIR trámites. Puro.
//
// Una sugerencia nunca se aplica sola: ni el cruce, ni la auto-aplicación, ni el reintento, ni la aplicación en masa importan
// este archivo. Una placa real tiene una docena de placas a un carácter de distancia; por eso van antes las confusiones
// típicas del OCR y hay un tope.

import { normalizarPlaca } from './flito-comprobantes.evidencia.js';

export const MAX_PLACAS_SUGERIDAS = 3;

/** 1 = confusión típica; 2 = cualquier otro cambio de un carácter. */
export type NivelParecida = 1 | 2;

const LETRAS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
const CIFRAS = [...'0123456789'];
/** Tres letras, dos números y el sexto cualquiera (carro `ABC123`, moto `ABC12D`). */
const FORMA = /^[A-Z]{3}\d{2}[A-Z0-9]$/;
const ADMITIDOS: readonly string[][] = [LETRAS, LETRAS, LETRAS, CIFRAS, CIFRAS, [...LETRAS, ...CIFRAS]];

const A_LETRA: Readonly<Record<string, string>> = { 0: 'O', 1: 'I', 2: 'Z', 4: 'A', 5: 'S', 6: 'G', 7: 'T', 8: 'B' };
const A_CIFRA: Readonly<Record<string, string>> = { O: '0', Q: '0', D: '0', I: '1', L: '1', Z: '2', A: '4', S: '5', G: '6', T: '7', B: '8' };
const MAX_ARREGLOS = 2;

const PARES = ['DO', 'OQ', 'DQ', 'CG', 'IJ', 'IL', 'UV', 'VY', 'MN', 'KX', 'EF', 'PR', 'BR', '38', '68', '17', '56', '35', '08', '06', '49', '14', '27'];

const con = (placa: string, i: number, c: string): string => placa.slice(0, i) + c + placa.slice(i + 1);

/** Letra por número (o al revés) donde la posición no lo permite. `null` si algo no tiene arreglo o hacen falta más de dos. */
function arreglar(placa: string): string | null {
  let arreglos = 0;
  let salida = '';
  for (const [i, c] of [...placa].entries()) {
    if (ADMITIDOS[i]!.includes(c)) { salida += c; continue; }
    const arreglo = (i < 3 ? A_LETRA : A_CIFRA)[c];
    arreglos += 1;
    if (!arreglo || arreglos > MAX_ARREGLOS) return null;
    salida += arreglo;
  }
  return salida;
}

/** Las placas parecidas a `leida`, con su nivel y sin ella misma. Vacío si no tiene seis caracteres. */
export function variantesDePlaca(leida: string | null): Map<string, NivelParecida> {
  const placa = normalizarPlaca(leida);
  const variantes = new Map<string, NivelParecida>();
  if (placa?.length !== 6) return variantes;
  const agregar = (v: string, nivel: NivelParecida): void => { if (v !== placa && FORMA.test(v) && !variantes.has(v)) variantes.set(v, nivel); };
  const arreglada = arreglar(placa);
  if (arreglada) agregar(arreglada, 1);
  for (const [i, c] of [...placa].entries()) {
    for (const par of PARES) if (par.includes(c)) agregar(con(placa, i, par[0] === c ? par[1]! : par[0]!), 1);
  }
  for (const [i, admitidos] of ADMITIDOS.entries()) for (const c of admitidos) agregar(con(placa, i, c), 2);
  return variantes;
}

/**
 * De los trámites encontrados (más recientes primero), los de a lo sumo tres placas parecidas. El nivel 2 solo cuenta si el
 * 1 no dio nada y son pocas: con más, no es una sugerencia sino una lista.
 */
export function elegirParecidas<T extends { placa: string | null }>(leidas: readonly (string | null)[], tramites: readonly T[]): T[] {
  const niveles = leidas.map(variantesDePlaca);
  const deNivel = (nivel: NivelParecida): string[] =>
    [...new Set(tramites.map((t) => normalizarPlaca(t.placa)).filter((p): p is string => p !== null && niveles.some((n) => n.get(p) === nivel)))];
  const tipicas = deNivel(1);
  const otras = tipicas.length > 0 ? [] : deNivel(2);
  const elegidas = tipicas.length > 0 ? tipicas.slice(0, MAX_PLACAS_SUGERIDAS) : otras.length <= MAX_PLACAS_SUGERIDAS ? otras : [];
  return elegidas.flatMap((p) => tramites.filter((t) => normalizarPlaca(t.placa) === p));
}
