// Visor de PDF que NO ejecuta el JavaScript del documento.
//
// Antes esto era un `<object type="application/pdf">`, que delega en el visor nativo del navegador.
// Ese visor sí ejecuta las acciones embebidas del PDF, y las facturas de SOAT las traen: los cuatro
// ficheros que revisamos llevan `/OpenAction`, `/JavaScript` y `/AA` con un `this.print()`. Resultado:
// abrir el soporte de un SOAT lanzaba el diálogo de impresión, cada vez. No es un fallo nuestro sino
// del PDF de la aseguradora, pero se puede desactivar sin pedirle nada a nadie.
//
// pdf.js rasteriza las páginas a canvas y no corre nada del documento, así que el `print()` queda
// muerto. Es la misma librería y el mismo patrón que ya usan ExpedienteVisor y DriveViewer: no añade
// dependencia.
//
// Las páginas van en scroll continuo, no una a una: un recibo de dos hojas se lee bajando, no
// buscando el botón de «siguiente». Se pintan todas salvo que se pidan unas concretas (`paginas`).

import { useEffect, useRef, useState } from 'react';
import { PDF_WASM_URL, PDF_WORKER_SRC } from '../../lib/pdfWorker';
import { COPY_PDF_PROTEGIDO, esPdfProtegido } from '../../lib/pdf-protegido';

/** Ancho al que se rasteriza cada página. Suficiente para leer sin que el canvas pese de más. */
const ANCHO_OBJETIVO = 1400;

export default function VisorPdf({ url, nombre, paginas }: {
  url: string;
  nombre?: string;
  /**
   * Páginas (base 1) que se pintan, no necesariamente contiguas (Bug #15238): las que ocupa un
   * documento dentro de un consolidado. Sin la prop, o `null`, todas.
   */
  paginas?: number[] | null;
}) {
  const [hojas, setHojas] = useState<{ numero: number; total: number; src: string }[] | null>(null);
  // Qué falló, no el `message` de pdf.js: ese viene en inglés («No password given») y no se pinta.
  const [error, setError] = useState<'protegido' | 'generico' | null>(null);
  // Evita pintar el resultado de una carga que ya no interesa cuando se cambia de documento rápido.
  const vigente = useRef(0);
  // La clave, no el array: repintar el detalle trae otro array con las mismas páginas.
  const pedidas = paginas?.join(',') ?? '';

  useEffect(() => {
    const token = ++vigente.current;
    setHojas(null); setError(null);

    (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`No se pudo descargar el documento (${res.status})`);
        const datos = new Uint8Array(await res.arrayBuffer());

        const pdfjs = await import('pdfjs-dist');
        // El worker lo emite el bundler desde `node_modules` (HU #11775): misma versión que la API
        // por construcción y con hash de contenido. Ver `src/lib/pdfWorker.ts`.
        pdfjs.GlobalWorkerOptions.workerSrc = PDF_WORKER_SRC;
        // pdfjs-dist v6 corrige CVE-2024-4367 (GHSA-wgrm-67xf-hhpq, CVSS 8.8) EN LA LIBRERÍA: ya no
        // compila los glifos con `new Function(...)`, que era como un PDF malicioso ejecutaba
        // JavaScript arbitrario al abrirse. El workaround del advisory que había aquí —`isEvalSupported:
        // false`— ya no existe en v6 (0 coincidencias en `build/pdf.mjs`, y no está en
        // `DocumentInitParameters`), así que pasarlo sería seguridad aparente. No lo vuelvas a añadir.
        // El suelo de navegador que impone v6 está fijado en `docs/adr/ADR-0007`.
        const doc = await pdfjs.getDocument({ data: datos, wasmUrl: PDF_WASM_URL }).promise;

        const todas = Array.from({ length: doc.numPages }, (_, i) => i + 1);
        const elegidas = new Set(pedidas.split(',').map(Number));
        const propias = todas.filter((n) => elegidas.has(n));
        const salida: { numero: number; total: number; src: string }[] = [];
        // Si ninguna de las pedidas existe en el archivo, se muestra entero antes que un visor vacío.
        for (const n of propias.length ? propias : todas) {
          const pagina = await doc.getPage(n);
          const base = pagina.getViewport({ scale: 1 });
          const viewport = pagina.getViewport({ scale: ANCHO_OBJETIVO / base.width });
          const canvas = document.createElement('canvas');
          canvas.width = viewport.width; canvas.height = viewport.height;
          await pagina.render({ canvas, viewport }).promise;
          salida.push({ numero: n, total: doc.numPages, src: canvas.toDataURL('image/png') });
        }
        if (token === vigente.current) setHojas(salida);
      } catch (e) {
        if (token === vigente.current) setError(esPdfProtegido(e) ? 'protegido' : 'generico');
      }
    })();
  }, [url, pedidas]);

  if (error) {
    return (
      <div role="status" className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-sm">
        <p style={{ color: error === 'protegido' ? 'var(--color-text-primary)' : 'var(--kit-rojo-texto)' }}>
          {error === 'protegido' ? `${COPY_PDF_PROTEGIDO}.` : 'No pudimos mostrar la vista previa.'}
        </p>
        {/* Salida de emergencia: si pdf.js no puede con el fichero, que al menos se pueda descargar. */}
        <a href={url} target="_blank" rel="noreferrer" className="underline" style={{ color: 'var(--color-action)' }}>
          Abrir en una pestaña nueva
        </a>
      </div>
    );
  }

  if (!hojas) {
    return (
      <div className="flex h-full items-center justify-center text-sm" style={{ color: 'var(--color-text-tertiary)' }}>
        Cargando {nombre ?? 'el documento'}…
      </div>
    );
  }

  return (
    // `tabIndex=0`: una región que desplaza tiene que poder recibir foco para recorrerla con el teclado (axe `scrollable-region-focusable`, WCAG 2.1.1).
    <div tabIndex={0} role="region" aria-label={`Páginas de ${nombre ?? 'el documento'}`} className="flit-focus h-full overflow-auto rounded-md" style={{ background: 'var(--color-border)' }}>
      <div className="flex flex-col items-center gap-3 p-3">
        {hojas.map((h) => (
          <img
            key={h.numero}
            data-pagina={h.numero}
            src={h.src}
            alt={`${nombre ?? 'Documento'} — página ${h.numero} de ${h.total}`}
            className="w-full max-w-4xl rounded-sm bg-white shadow"
          />
        ))}
      </div>
    </div>
  );
}
