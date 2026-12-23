import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const sharedTypesEntry = path.resolve(
  __dirname,
  '../../packages/shared-types/src/index.ts',
);

/**
 * Alias a un `.ts` salta `package.json#sideEffects: false`. Sin eso Rollup conserva
 * el barrel (zod + schemas) en el entry `/login` y rompe `check:bundle`.
 * Este plugin restaura el tree-shake solo para el paquete local.
 */
function sharedTypesNoSideEffects(): Plugin {
  const marker = `${path.sep}packages${path.sep}shared-types${path.sep}`;
  return {
    name: 'shared-types-no-side-effects',
    transform(code, id) {
      if (!id.includes(marker)) return null;
      return { code, moduleSideEffects: false, map: null };
    },
  };
}

const pdfjsPkg = createRequire(path.join(__dirname, 'package.json')).resolve('pdfjs-dist/package.json');
/** Carpeta pública de los decodificadores de pdf.js. Lleva la versión porque `/assets/` se cachea como inmutable. */
const PDFJS_WASM_DIR = `assets/pdfjs-${JSON.parse(readFileSync(pdfjsPkg, 'utf8')).version}/wasm/`;

/**
 * Bug #15238 — publica `pdfjs-dist/wasm` (CCITT/JBIG2, JPEG 2000, color) en el dev server y en el
 * build; sin ellos los escaneos en blanco y negro salen en blanco. `quickjs-*` queda fuera: es el
 * motor del JavaScript de los PDF, que aquí no se ejecuta.
 */
function pdfjsWasm(): Plugin {
  const origen = path.join(path.dirname(pdfjsPkg), 'wasm');
  const archivos = readdirSync(origen).filter((f) => !f.startsWith('quickjs') && !f.endsWith('QUICKJS'));
  return {
    name: 'pdfjs-wasm',
    configureServer(server) {
      server.middlewares.use(`/${PDFJS_WASM_DIR}`, (req, res, next) => {
        const nombre = (req.url ?? '').split('?')[0].slice(1);
        if (!archivos.includes(nombre)) return next();
        res.setHeader('Content-Type', nombre.endsWith('.wasm') ? 'application/wasm' : 'text/javascript');
        res.end(readFileSync(path.join(origen, nombre)));
      });
    },
    generateBundle() {
      for (const f of archivos) {
        this.emitFile({ type: 'asset', fileName: `${PDFJS_WASM_DIR}${f}`, source: readFileSync(path.join(origen, f)) });
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), sharedTypesNoSideEffects(), pdfjsWasm()],
  define: { __PDFJS_WASM_DIR__: JSON.stringify(PDFJS_WASM_DIR) },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      // Worktrees comparten `node_modules` con el checkout principal: sin este alias
      // Vite resuelve `@operaciones/shared-types` al paquete del padre.
      '@operaciones/shared-types': sharedTypesEntry,
    },
  },
  build: {
    rollupOptions: {
      output: {
        // FIONA-F2 — un único chunk `vendor-react` que CO-LOCA todo el runtime
        // React (react + react-dom + scheduler + router + toast). El intento previo
        // (#144) separaba vendor-react de vendor-router y rompía `React.memo`
        // («Cannot read properties of undefined») por orden de carga entre vendors.
        // Co-locándolos NO hay dependencia cruzada entre chunks de vendor → seguro.
        // Beneficio: ese ~70 KB gzip estable se cachea entre deploys (no re-descarga
        // al cambiar app-code). pdfjs sigue lazy (dynamic import) y NO entra aquí.
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          const REACT_RUNTIME = [
            'react', 'react-dom', 'scheduler', 'use-sync-external-store',
            'react-router', 'react-router-dom', '@remix-run/router',
            'react-hot-toast', 'goober',
          ];
          // Trailing slash → `react` no captura `react-dom`/`react-router`.
          if (REACT_RUNTIME.some((p) => id.includes(`/node_modules/${p}/`))) {
            return 'vendor-react';
          }
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5175,
    proxy: {
      '/api': 'http://localhost:3005',
    },
  },
});
