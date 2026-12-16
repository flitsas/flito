// FLITO Logística — lector PDF417 de respaldo para navegadores SIN BarcodeDetector (Safari iOS y Chrome/Edge
// de escritorio en Windows/Linux). Se importa SOLO con import() dinámico desde Escaner.tsx y únicamente cuando
// falta el detector nativo, así ni el JS ni el wasm (~0,9 MB) entran en ningún chunk inicial. El wasm lo
// empaqueta Vite como asset del mismo origen (`?url`): sin CDN ni URL externa.
//
// Bug #15022 — por qué recorta, reescala y gira. Medido con zxing-wasm 3.1.8 sobre cuadros de cámara
// sintéticos hechos con el reverso de una LT (desenfoque y ruido de cámara, 8 cuadros por caso):
// - El PDF417 de la LT es denso (~290 módulos de ancho). Leer el cuadro COMPLETO con tryHarder (lo de antes)
//   no lee nunca un código del tamaño del recuadro (~800 px en un video de 1080 de ancho): 0 de 8 cuadros.
// - Recortar la zona del recuadro y reescalarla para que el código mida ~1250 px lo lee en 4 a 7 de cada 8
//   cuadros, en 10-20 ms. tryHarder no suma lecturas y cuesta el doble: no se usa.
// - Con 2° de giro no lee ningún cuadro; girar el recorte para compensarlo lo devuelve a 7-8 de 8. Como el
//   giro tolerado es ~±1°, cada lectura prueba otra combinación de giro y escala: los dos ciclos tienen
//   largos primos entre sí (8 y 3), así que en 24 lecturas pasan todas, y el giro 0 va en una de cada dos.
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';

/** Rectángulo en píxeles del VIDEO (no de pantalla). */
export interface ZonaVideo { x: number; y: number; w: number; h: number }
export interface DeteccionPdf417 { rawValue: string; boundingBox?: DOMRectReadOnly }
/** `zona` = dónde está el recuadro guía en el video; sin ella se usa una franja central. */
export interface DetectorPdf417 { detect(video: HTMLVideoElement, zona?: ZonaVideo | null): Promise<DeteccionPdf417[]> }

/** Ancho que debe medir, en la imagen que se decodifica, un código que llena el recuadro. */
const CODIGO_PX = 1250;
const MAX_ANCHO = 2200;
const MAX_ALTO = 1400;
const GIROS = [0, 2, 0, -2, 0, 4, 0, -4]; // grados
// Alrededor de CODIGO_PX: cubre un código de ~60 % a ~130 % del ancho del recuadro.
const ESCALAS = [1, 1.3, 0.85];
// Sin tryHarder/tryRotate/tryInvert/tryDownscale: el recorte ya trae la escala y el giro a probar.
const OPCIONES: NonNullable<Parameters<typeof readBarcodes>[1]> = {
  formats: ['PDF417'], maxNumberOfSymbols: 1, tryHarder: false, tryRotate: false, tryInvert: false, tryDownscale: false,
};

function franjaCentral(W: number, H: number): ZonaVideo {
  const w = W * 0.8; const h = w / 2.8;
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}

export async function crearDetectorPdf417(): Promise<DetectorPdf417> {
  await prepareZXingModule({
    overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) },
    fireImmediately: true,
  });
  const lienzo = document.createElement('canvas');
  const ctx = lienzo.getContext('2d', { willReadFrequently: true })!;
  let paso = 0;
  return {
    async detect(video, zona) {
      const W = video.videoWidth; const H = video.videoHeight;
      if (!W || !H) return [];
      const g = zona && zona.w > 0 && zona.h > 0 ? zona : franjaCentral(W, H);
      const giro = GIROS[paso % GIROS.length];
      const factor = ESCALAS[paso % ESCALAS.length];
      paso += 1;

      // Recorte: el recuadro con margen (el código puede quedar algo más grande o corrido), dentro del cuadro.
      const rw = Math.min(W, g.w * 1.5);
      const rh = Math.min(H, Math.max(g.h * 1.8, rw * 0.35));
      const cx = Math.min(Math.max(g.x + g.w / 2, rw / 2), W - rw / 2);
      const cy = Math.min(Math.max(g.y + g.h / 2, rh / 2), H - rh / 2);
      const s = Math.min(2.5, (CODIGO_PX / g.w) * factor, MAX_ANCHO / rw, MAX_ALTO / rh);
      const bw = Math.round(rw * s); const bh = Math.round(rh * s);
      if (lienzo.width !== bw || lienzo.height !== bh) { lienzo.width = bw; lienzo.height = bh; }

      // lienzo = centro + R(giro) · s · (video − c). Solo se pinta la parte del video que cae en el lienzo.
      const rad = (giro * Math.PI) / 180;
      const cos = Math.abs(Math.cos(rad)); const sin = Math.abs(Math.sin(rad));
      const ow = (rw * cos + rh * sin) / 2; const oh = (rw * sin + rh * cos) / 2;
      const sx = Math.max(0, cx - ow); const sy = Math.max(0, cy - oh);
      const sw = Math.min(W, cx + ow) - sx; const sh = Math.min(H, cy + oh) - sy;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#808080';
      ctx.fillRect(0, 0, bw, bh);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.translate(bw / 2, bh / 2);
      ctx.rotate(rad);
      ctx.scale(s, s);
      ctx.translate(-cx, -cy);
      ctx.drawImage(video, sx, sy, sw, sh, sx, sy, sw, sh);
      ctx.setTransform(1, 0, 0, 1, 0, 0);

      const res = await readBarcodes(ctx.getImageData(0, 0, bw, bh), OPCIONES);
      // De vuelta a píxeles del video: el recorte del número de la licencia se hace sobre el video.
      const aVideo = (p: { x: number; y: number }) => {
        const dx = (p.x - bw / 2) / s; const dy = (p.y - bh / 2) / s;
        const c = Math.cos(-rad); const n = Math.sin(-rad);
        return { x: cx + dx * c - dy * n, y: cy + dx * n + dy * c };
      };
      return res.filter((r) => r.isValid && r.text).map((r) => {
        const p = r.position;
        const esquinas = [p.topLeft, p.topRight, p.bottomLeft, p.bottomRight].map(aVideo);
        const xs = esquinas.map((e) => e.x); const ys = esquinas.map((e) => e.y);
        const x = Math.min(...xs); const y = Math.min(...ys);
        return { rawValue: r.text, boundingBox: new DOMRectReadOnly(x, y, Math.max(...xs) - x, Math.max(...ys) - y) };
      });
    },
  };
}
