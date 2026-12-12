// FLITO Logística — OCR del número de LT (formato «LT» + 11 dígitos, p. ej. LT10000848803).
//
// El número de LT NO viaja en el PDF417: va impreso justo debajo del código. Aquí se reconoce con
// Tesseract.js 100% en el cliente (encaja con la operación offline del mensajero). El runtime y el
// modelo se auto-alojan en /public/tesseract (same-origin → el Service Worker los cachea; además
// Tesseract guarda el modelo en IndexedDB), así que tras el primer uso funciona sin señal.
//
// Rendimiento: se fija el core LSTM plano (compatible con todo equipo) y se reutiliza un único worker
// (singleton). El resultado es ASISTIVO: se prellena el campo y el mensajero puede corregirlo.

import type { Worker } from 'tesseract.js';

let workerPromise: Promise<Worker> | null = null;
// PSM ausente en el import de tipos; se carga junto al worker y se cachea para no reimportar.
let PSM_CACHE: typeof import('tesseract.js').PSM | null = null;

async function getWorker(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker, PSM } = await import('tesseract.js');
      PSM_CACHE = PSM;
      const worker = await createWorker('eng', 1, {
        workerPath: '/tesseract/worker.min.js',
        corePath: '/tesseract/tesseract-core-lstm.wasm.js', // archivo exacto → sin auto-selección de variantes
        langPath: '/tesseract/',
        workerBlobURL: false, // carga el worker same-origin (cacheable por el SW), no como blob
        gzip: true,
      });
      await worker.setParameters({
        tessedit_char_whitelist: 'LT0123456789', // solo L, T y dígitos
        tessedit_pageseg_mode: PSM.SINGLE_LINE,   // una sola línea de texto
      });
      return worker;
    })().catch((e) => { workerPromise = null; throw e; });
  }
  return workerPromise;
}

/** Dispara la carga del worker (para solaparla con el usuario apuntando la cámara). No lanza. */
export function precargarOcr(): void { getWorker().catch(() => {}); }

/** Resuelve con `alVencer` si `p` no termina en `ms` milisegundos (y limpia el temporizador). */
export function conLimite<T>(p: Promise<T>, ms: number, alVencer: T): Promise<T> {
  let t: ReturnType<typeof setTimeout> | undefined;
  const limite = new Promise<T>((r) => { t = setTimeout(() => r(alVencer), ms); });
  return Promise.race([p, limite]).finally(() => clearTimeout(t));
}

/**
 * Resuelve true cuando el worker está listo (para esperar antes del primer OCR). No lanza.
 * Bug #15022: con `limiteMs`, resuelve false si la descarga (~4 MB, sin señal puede no terminar nunca) no
 * acaba a tiempo; la descarga sigue en segundo plano y la próxima lectura la aprovecha si ya terminó.
 */
export async function ocrListo(limiteMs?: number): Promise<boolean> {
  const listo = getWorker().then(() => true, () => false);
  return limiteMs === undefined ? listo : conLimite(listo, limiteMs, false);
}

/** Extrae "LT"+11 dígitos del texto crudo de Tesseract, tolerante al prefijo mal leído. */
function parsearLt(texto: string): string | null {
  const txt = (texto || '').toUpperCase().replace(/[^LT0-9]/g, '');
  // Caso limpio: "LT" + 11 dígitos.
  const limpio = txt.match(/LT(\d{11})/);
  if (limpio) return `LT${limpio[1]}`;
  // El prefijo "LT" se confunde seguido (T→1, L→1…). Como el formato es SIEMPRE LT + 11 dígitos, el
  // número son los ÚLTIMOS 11 dígitos del bloque (11–13); los de más vienen del prefijo mal leído.
  const digitos = txt.replace(/\D/g, '');
  if (digitos.length >= 11 && digitos.length <= 13) return `LT${digitos.slice(-11)}`;
  return null;
}

/**
 * Extrae el N.º de LT de una imagen recortada (la banda bajo el código). Devuelve `LT` + 11 dígitos,
 * o null si no reconoce el patrón. Robusto: espera a que el worker esté listo (el primer uso descarga
 * ~4 MB) y, si la lectura en línea única no encuentra el número, reintenta con otro modo de segmentación.
 */
export async function ocrNumeroLt(source: HTMLCanvasElement): Promise<string | null> {
  const worker = await getWorker();
  const { data } = await worker.recognize(source);
  const lt = parsearLt(data.text || '');
  if (lt) return lt;
  // Segundo intento con SPARSE_TEXT: útil cuando el número queda partido o con ruido alrededor.
  if (PSM_CACHE) {
    try {
      await worker.setParameters({ tessedit_pageseg_mode: PSM_CACHE.SPARSE_TEXT });
      const alt = await worker.recognize(source);
      return parsearLt(alt.data.text || '');
    } catch {
      /* best-effort */
    } finally {
      await worker.setParameters({ tessedit_pageseg_mode: PSM_CACHE.SINGLE_LINE }).catch(() => {});
    }
  }
  return null;
}
