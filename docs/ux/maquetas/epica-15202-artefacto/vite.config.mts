// Maqueta DESCARTABLE del módulo de tickets de soporte (Épica #15202). No es código de producto.
// Renderiza el shell y el kit REALES de `apps/web/src` con datos 100 % ficticios, sin API ni login.
// Compilar a un solo HTML autónomo (sin servidor): node docs/ux/maquetas/epica-15202-soporte-tickets/construir.mjs
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';
import { existsSync, readFileSync } from 'fs';
import { fileURLToPath } from 'url';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(aqui, '../../../..');
const web = path.join(raiz, 'apps/web');
const AUTH = path.join(web, 'src/lib/auth.tsx');

function maqueta(): Plugin {
  return {
    name: 'maqueta-15202',
    enforce: 'pre',
    async resolveId(source, importer, opciones) {
      if (!importer || !/(^|\/)auth(\.tsx?)?$/.test(source)) return null;
      const r = await this.resolve(source, importer, { ...opciones, skipSelf: true });
      return r?.id === AUTH ? path.join(aqui, 'authStub.tsx') : null;
    },
    transform(code, id) {
      if (!/\.tsx?$/.test(id) || id.includes('node_modules')) return null;
      let c = code;
      // Entrada «Soporte» en el menú real, solo en la maqueta (toma prestado un slug que el usuario ficticio tiene).
      if (id.endsWith('navEntradas.ts')) {
        c = c.replace("  { page: 'flito_envios', to: '/flito/envios', ", "  { page: 'flito_envios', to: '/flito/soporte', section: 'operaciones', etiqueta: 'Soporte', keywords: 'soporte tickets casos' },\n$&");
      }
      // Los SVG de /kit/ viajan dentro del HTML.
      c = c.replace(/(['"])\/kit\/([\w/-]+\.svg)\1/g, (todo, _q, f) => {
        const p = path.join(web, 'public/kit', f);
        return existsSync(p) ? JSON.stringify(`data:image/svg+xml;base64,${readFileSync(p).toString('base64')}`) : todo;
      });
      return c === code ? null : { code: c, map: null };
    },
  };
}

export default defineConfig({
  root: aqui,
  base: './',
  publicDir: false,
  plugins: [maqueta(), react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.join(web, 'src'),
      '@operaciones/shared-types': path.join(raiz, 'packages/shared-types/src/index.ts'),
    },
  },
  build: { emptyOutDir: true, cssCodeSplit: false, modulePreload: false, rollupOptions: { output: { inlineDynamicImports: true } } },
});
