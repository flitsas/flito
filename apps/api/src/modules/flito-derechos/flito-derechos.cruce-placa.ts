// FLITO Derechos — resolución de la placa para el cruce (Bug #15068, Ítem 5).
//
// Une la corrección determinista de la placa de moto (`flito-derechos.placa-moto.ts`) con el cruce
// contra trámites. Archivo propio: `flito-derechos.service.ts` tiene techo de líneas congelado.
//
// Orden (la evidencia manda, nunca se adivina):
//   1. La placa tal como salió del OCR. Si cruza con algún trámite, NO se toca (patrón válido o no).
//   2. Si no cruza y la última posición pudo ser una letra (LLLDD + dígito parecido): se prueba la forma
//      moto. Si CRUZA con un trámite conocido, esa es la evidencia (un trámite con esa placa existe).
//   3. Sin cruce, pero el documento dice que la clase es motocicleta → se corrige igual (evidencia del
//      documento); el recibo irá a revisión con la placa corregida.
//   4. Sin evidencia → la placa queda como salió y se marca `dudosa`.
// Trazabilidad: `nota` describe la corrección (placas, nunca PII) y viaja a las advertencias del derecho
// o al detalle de la revisión.
import type { AlcanceResuelto } from '../../shared/middleware/frontera-enlace.js';
import { buscarCandidatos, type CandidatoTramite } from './flito-derechos.service.js';
import { claseEsMoto, placaMotoEquivalente } from './flito-derechos.placa-moto.js';

export interface CruceDePlaca {
  placa: string;
  candidatos: CandidatoTramite[];
  /** Placa corregida respecto del OCR (null si no se tocó). */
  placaCorregida: string | null;
  /** La placa pudo ser de moto pero no hay evidencia: no se adivinó. */
  placaDudosa: boolean;
  /** Texto de trazabilidad, o null si no hubo corrección ni duda. */
  nota: string | null;
}

export async function resolverCrucePlaca(
  placaOcr: string, clase: string | null | undefined, alcance?: AlcanceResuelto,
): Promise<CruceDePlaca> {
  const directos = await buscarCandidatos(placaOcr, alcance);
  const sinTocar: CruceDePlaca = { placa: placaOcr, candidatos: directos, placaCorregida: null, placaDudosa: false, nota: null };
  if (directos.length > 0) return sinTocar;

  const alterna = placaMotoEquivalente(placaOcr);
  if (!alterna) return sinTocar;

  const conocidos = await buscarCandidatos(alterna, alcance);
  if (conocidos.length > 0) {
    return { placa: alterna, candidatos: conocidos, placaCorregida: alterna, placaDudosa: false,
      nota: `La placa se leyó ${placaOcr} y se corrigió a ${alterna} (moto): existe un trámite con esa placa.` };
  }
  if (claseEsMoto(clase)) {
    return { placa: alterna, candidatos: [], placaCorregida: alterna, placaDudosa: false,
      nota: `La placa se leyó ${placaOcr} y se corrigió a ${alterna}: el documento indica que es una motocicleta.` };
  }
  return { ...sinTocar, placaDudosa: true,
    nota: `La placa ${placaOcr} podría ser de moto (${alterna}) pero el documento no lo confirma: verifícala.` };
}
