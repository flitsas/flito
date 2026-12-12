// FLITO Logística (Fase 2 · Inc 4) — escáner CONTINUO de la LT: en un mismo apuntado lee el PDF417 y,
// con el boundingBox del código, recorta la banda inferior para OCR del N.º de LT (impreso debajo, no
// viaja en el barcode). El mensajero recoge VARIAS LT seguidas: tras cada lectura emite el resultado y
// sigue escaneando (deduplica por contenido para no repetir la misma LT), hasta que pulsa «Listo».
//
// Usa BarcodeDetector nativo; si falta (Safari iOS; Chrome/Edge de escritorio en Windows/Linux) carga BAJO
// DEMANDA el polyfill PDF417 (zxing-wasm). Requiere contexto seguro (HTTPS/localhost). Robusto ante el
// doble-montaje (StrictMode).
//
// Bug #15022: el recuadro guía se dimensiona en píxeles del VIDEO (el polyfill necesita que el código mida
// ~CODIGO_VIDEO_PX) y su zona se le pasa al detector; un código que no es de una LT avisa y no queda
// bloqueado; la carga del OCR tiene tiempo límite; y si pasa un rato sin leer, se sugiere acercar la
// licencia o ingresarla a mano. Nunca se escribe en consola el contenido del código (datos del propietario).

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { parseLicenciaTransito } from '@operaciones/shared-types';
import { conLimite, ocrListo, ocrNumeroLt, precargarOcr } from '../../lib/ocrLt';
import type { ZonaVideo } from '../../lib/pdf417Polyfill';
import GradientButton from '../flit/GradientButton';

// Visor de cámara: fondo tinta fija del kit (igual en los dos temas) y rótulos sobre velo tinta; las
// píldoras de estado van sobre la superficie del kit para leerse encima del video en claro y oscuro.
const VELO = 'bg-[color-mix(in_srgb,var(--kit-tinta-fija)_80%,transparent)] text-white';
const PILDORA = 'rounded-full border border-[color:var(--color-border)] bg-[var(--color-surface-elevated)] px-4 py-2 text-center text-sm font-semibold';
// Avisos de varias líneas: misma superficie que la píldora, con la esquina del kit.
const NOTA = 'max-w-full break-words rounded-[9px] border border-[color:var(--color-border)] bg-[var(--color-surface-elevated)] px-4 py-2 text-center text-sm font-semibold';

/** Ancho, en px del video, que ocupa el código al llenar el recuadro: con menos, el polyfill no lo lee. */
const CODIGO_VIDEO_PX = 1150;
const GUIA_MIN_ANCHO = 260; // px de pantalla
const GUIA_MIN_ALTO = 160; // px de pantalla (el h-40 de siempre)
const GUIA_ASPECTO = 2.8; // 448 × 160, el recuadro de siempre
const OCR_CARGA_MS = 15000; // descarga del OCR (~4 MB) la primera vez
const OCR_LECTURA_MS = 20000;
const AYUDA_MS = 10000; // sin leer nada en este tiempo → sugerencia
const AVISO_NO_LT_MS = 4000; // el aviso sigue visible mientras el código ajeno siga en cuadro
const NO_ES_LT = 'Ese código no es de una licencia de tránsito. Apunte al código de barras del reverso de la licencia.';
// El número impreso debajo del código (sustrato, «LT» + 11 dígitos) se nombra por lo que se ve: hay OTRO número
// de 11 dígitos, el de la licencia (frente), y el campo de la tarjeta donde va este se llama «N.º de LT».
const SIN_OCR = 'No se pudo leer el número que empieza por LT. Escríbalo en la lista, en «N.º de LT».';

export function escaneoDisponible(): boolean {
  if (typeof window === 'undefined') return false;
  // Sin BarcodeDetector (iOS) el polyfill cubre el escaneo mientras haya cámara disponible.
  return 'BarcodeDetector' in window || !!navigator.mediaDevices?.getUserMedia;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

interface Guia { w: number; h: number; zona: ZonaVideo }

/**
 * Recuadro guía en pantalla y su zona en el video. El video va en object-cover y centrado, igual que el
 * recuadro, así que comparten el centro. En un teléfono con video de 1080 queda como siempre (90 % del ancho);
 * con video 4K se achica (la licencia se sostiene más lejos y la cámara enfoca mejor) y en escritorio crece
 * hasta que el código llenándolo mida CODIGO_VIDEO_PX.
 */
function medirGuia(video: HTMLVideoElement): Guia | null {
  const W = video.videoWidth; const H = video.videoHeight; const vw = video.clientWidth; const vh = video.clientHeight;
  if (!W || !H || !vw || !vh) return null;
  const s = Math.max(vw / W, vh / H); // px de pantalla por px de video
  const w = Math.round(Math.min(vw * 0.9, Math.max(GUIA_MIN_ANCHO, CODIGO_VIDEO_PX * s)));
  const h = Math.round(Math.min(vh * 0.45, Math.max(GUIA_MIN_ALTO, w / GUIA_ASPECTO)));
  return { w, h, zona: { x: (W - w / s) / 2, y: (H - h / s) / 2, w: w / s, h: h / s } };
}

/** Enfoque continuo donde el navegador lo expone (Chrome Android, muchas webcams). Safari iOS no publica
 *  `focusMode`: ahí no se pide nada y la cámara sigue con su autoenfoque. */
async function enfoqueContinuo(track: MediaStreamTrack | undefined): Promise<void> {
  try {
    const caps = (track as Any)?.getCapabilities?.();
    if (track && caps?.focusMode?.includes?.('continuous')) await track.applyConstraints({ advanced: [{ focusMode: 'continuous' } as Any] });
  } catch { /* sin control de enfoque */ }
}

/** Recorta la banda justo debajo del código (donde va el N.º de LT), reescalada y en gris para el OCR. Pinta
 *  solo esa banda desde el video: no copia el cuadro entero (puede ser 4K). */
function recortarDebajo(video: HTMLVideoElement, bb?: DOMRectReadOnly): HTMLCanvasElement {
  const W = video.videoWidth; const H = video.videoHeight;
  let x: number; let y: number; let w: number; let h: number;
  if (bb && bb.width > 0) {
    w = Math.min(bb.width * 1.06, W);
    x = Math.max(0, bb.x - bb.width * 0.03);
    y = Math.min(H - 1, Math.max(0, bb.y + bb.height));
    h = Math.min(bb.height * 0.5, H - y);
  } else {
    w = W * 0.8; x = W * 0.1; y = H * 0.62; h = H * 0.16;
  }
  if (h < 8) h = Math.min(48, H - y);
  w = Math.min(w, W - x); // Safari no pinta un origen que se sale del video

  const escala = Math.max(1, Math.min(4, 220 / h)); // sube resolución del número para un OCR nítido
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(w * escala));
  out.height = Math.max(1, Math.round(h * escala));
  const ctx = out.getContext('2d')!;
  ctx.drawImage(video, x, y, w, h, 0, 0, out.width, out.height);
  // Solo escala de grises: el umbral DURO mataba el texto claro de las fotos (número tenue sobre fondo
  // con textura). Tesseract binariza mejor a partir de la imagen en grises.
  const img = ctx.getImageData(0, 0, out.width, out.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    d[i] = d[i + 1] = d[i + 2] = g;
  }
  ctx.putImageData(img, 0, 0);
  return out;
}

export default function Escaner({ onScan, onClose }: { onScan: (code: string, numeroLt?: string | null) => void; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;
  const yaVistos = useRef<Set<string>>(new Set()); // LT ya entregadas: no se repiten mientras siguen en cuadro
  const zonaRef = useRef<ZonaVideo | null>(null);
  const [guia, setGuia] = useState<{ w: number; h: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [listo, setListo] = useState(false);
  const [leyendo, setLeyendo] = useState(false);
  const [conteo, setConteo] = useState(0);
  const [ultima, setUltima] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [avisoOcr, setAvisoOcr] = useState<string | null>(null);
  const [ayuda, setAyuda] = useState(false);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: number | null = null;
    let cancelado = false;
    let ocrVencido = false; // la carga del OCR ya venció una vez: las siguientes LT no la vuelven a esperar
    let avisoHasta = 0;
    let ultimaDeteccion = 0;
    const v = videoRef.current!;
    const remedir = () => {
      const g = medirGuia(v);
      zonaRef.current = g?.zona ?? null;
      setGuia(g ? { w: g.w, h: g.h } : null);
    };
    v.addEventListener('loadedmetadata', remedir);
    v.addEventListener('resize', remedir); // el video cambia de tamaño al girar el teléfono
    window.addEventListener('resize', remedir);

    precargarOcr();

    (async () => {
      try {
        let detector: Any;
        const BD = (window as Any).BarcodeDetector as Any;
        if (BD) {
          let formats: string[] | undefined;
          try { formats = await BD.getSupportedFormats?.(); } catch { /* default */ }
          detector = formats?.length ? new BD({ formats }) : new BD();
        } else {
          // Sin detector nativo: el polyfill (JS + wasm) se descarga solo aquí, nunca con detector nativo.
          try {
            detector = await (await import('../../lib/pdf417Polyfill')).crearDetectorPdf417();
          } catch {
            if (!cancelado) setError('No se pudo preparar el lector de códigos en este dispositivo.');
            return;
          }
        }

        // Sin detector nativo se pide más resolución: el PDF417 de la LT es denso y el polyfill necesita
        // píxeles. Es `ideal`: la cámara entrega la más cercana que tenga (1080 en casi todas las webcams).
        const resolucion = BD ? { width: { ideal: 1920 }, height: { ideal: 1080 } } : { width: { ideal: 3840 }, height: { ideal: 2160 } };
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, ...resolucion } });
        if (cancelado) { stream.getTracks().forEach((t) => t.stop()); return; }
        await enfoqueContinuo(stream.getVideoTracks()[0]);

        v.srcObject = stream;
        try { await v.play(); } catch { /* AbortError por re-render */ }
        if (cancelado) return;
        remedir();
        setListo(true);
        ultimaDeteccion = performance.now();

        // Una lectura a la vez: la siguiente se programa cuando termina la anterior, con una pausa al menos
        // igual a lo que tardó (el polyfill corre en el hilo principal y el video debe seguir fluido).
        const tick = async () => {
          if (cancelado) return;
          let pausa = BD ? 200 : 80;
          if (v.readyState >= 2 && v.videoWidth > 0) {
            const t0 = performance.now();
            try {
              const code = (await detector.detect(v, zonaRef.current))?.[0];
              if (cancelado) return;
              const raw: string | undefined = code?.rawValue;
              if (raw) ultimaDeteccion = performance.now();
              if (raw && !yaVistos.current.has(raw)) {
                const lt = parseLicenciaTransito(raw);
                if (!lt) {
                  // No es una LT: aviso visible. NO se marca como visto: se vuelve a evaluar en cada lectura.
                  avisoHasta = performance.now() + AVISO_NO_LT_MS;
                  setAviso(NO_ES_LT);
                } else {
                  setAviso(null);
                  setAyuda(false);
                  setLeyendo(true);
                  let numeroLt: string | null = null;
                  try {
                    const recorte = recortarDebajo(v, code.boundingBox);
                    if (await ocrListo(ocrVencido ? 0 : OCR_CARGA_MS)) {
                      ocrVencido = false;
                      setAvisoOcr(null);
                      numeroLt = await conLimite(ocrNumeroLt(recorte), OCR_LECTURA_MS, null);
                    } else {
                      ocrVencido = true;
                      setAvisoOcr(SIN_OCR);
                    }
                  } catch { /* sin recorte u OCR fallido: el número queda a mano */ } finally { setLeyendo(false); }
                  if (cancelado) return;
                  yaVistos.current.add(raw); // solo una LT ya entregada queda como vista
                  onScanRef.current(raw, numeroLt);
                  setConteo((n) => n + 1);
                  setUltima(lt.placa);
                  ultimaDeteccion = performance.now();
                  timer = window.setTimeout(tick, 900); // pausa para retirar la LT y poner la siguiente
                  return;
                }
              }
            } catch { /* cuadro sin código legible */ }
            pausa = Math.max(pausa, performance.now() - t0);
          }
          const ahora = performance.now();
          if (avisoHasta && ahora > avisoHasta) { avisoHasta = 0; setAviso(null); }
          setAyuda(ahora - ultimaDeteccion > AYUDA_MS);
          timer = window.setTimeout(tick, pausa);
        };
        tick();
      } catch {
        if (!cancelado) setError('No se pudo abrir la cámara. Revise que el navegador tenga permiso para usarla.');
      }
    })();

    return () => {
      cancelado = true;
      if (timer) clearTimeout(timer);
      v.removeEventListener('loadedmetadata', remedir);
      v.removeEventListener('resize', remedir);
      window.removeEventListener('resize', remedir);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return createPortal(
    <div className="fixed inset-0 z-[70] flex flex-col bg-[var(--kit-tinta-fija)]">
      <video ref={videoRef} autoPlay playsInline muted className="h-full w-full object-cover" />
      <div className="pointer-events-none absolute left-1/2 top-1/2 h-40 w-[90vw] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-[9px] border-2 border-white/80"
        style={guia ? { width: guia.w, height: guia.h, maxWidth: 'none' } : undefined} />
      {/* Franja superior: estado a la izquierda y «Listo» a la derecha en la MISMA fila (flex), así no se pisan en pantallas angostas. */}
      <div className="absolute inset-x-0 top-0 flex items-start gap-3 px-4 pb-2" style={{ paddingTop: 'max(1rem, calc(env(safe-area-inset-top) + 0.5rem))' }}>
        <div className="flex min-w-0 flex-1 flex-col items-center gap-2">
          {error && (
            <div role="alert" className={`rounded-[9px] px-3 py-2 text-center text-sm ${VELO}`}>
              {error}
              <span className="mt-1 block text-white/90">Pulse «Cerrar» e ingrese la licencia con «Ingresar a mano».</span>
            </div>
          )}
          {!error && !listo && <div role="status" className={`rounded-full px-4 py-2 text-center text-sm ${VELO}`}>Abriendo cámara…</div>}
          {aviso && <div role="alert" className={`${NOTA} text-[color:var(--kit-rojo-texto)]`}>{aviso}</div>}
          {leyendo && (
            <div role="status" className={`${PILDORA} text-[color:var(--color-action)]`}>Leyendo el número que empieza por LT…</div>
          )}
          {conteo > 0 && !leyendo && (
            <div role="status" className={`max-w-full break-words ${PILDORA} text-[color:var(--kit-verde-texto)]`}>✓ {conteo} escaneada(s){ultima ? ` · última ${ultima}` : ''}</div>
          )}
          {avisoOcr && !leyendo && <div role="status" className={`${NOTA} text-[color:var(--color-text-primary)]`}>{avisoOcr}</div>}
        </div>
        <GradientButton type="button" onClick={onClose} className="min-h-11 min-w-11 shrink-0">
          {error ? 'Cerrar' : 'Listo'}{conteo > 0 ? ` (${conteo})` : ''}
        </GradientButton>
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center px-4" style={{ paddingBottom: 'max(2rem, calc(env(safe-area-inset-bottom) + 1rem))' }}>
        <p role="status" className={`max-w-md rounded-[9px] px-4 py-2.5 text-center text-sm font-medium ${VELO}`}>
          {ayuda && !error
            ? '¿No lo lee? Acerque la licencia hasta que el código llene el recuadro y manténgala quieta y derecha. Si sigue sin leer, pulse «Listo» y use «Ingresar a mano».'
            : 'Ubique dentro del recuadro blanco el código de barras del reverso de la licencia y, debajo de él, el número que empieza por LT.'}
        </p>
      </div>
    </div>,
    document.body,
  );
}
