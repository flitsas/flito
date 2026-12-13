// Maqueta DESCARTABLE de «Direcciones de entrega» (Épica #15021, pieza B4). No es código de producto.
// Andamiaje calcado de la maqueta de B3U (`../epica-15021-tramos-en-flit`): renderiza el shell y el kit REALES de
// `apps/web/src` (AppShell, PageHeaderCard, Pestanas, FlitTable, FlitModal, FlitSelect, InlineAlert, MenuFila, StatusChip…)
// con datos 100 % sintéticos, sin API ni login.
//
// Levantar (desde la raíz del worktree):
//   npx vite --config docs/ux/maquetas/epica-15021-direcciones/vite.config.mts --port 5193 --strictPort
// y abrir http://localhost:5193/?vista=direcciones  (todas las vistas en `mocks.ts` y en
// docs/ux/logistica-direcciones-15021.md §12; tema oscuro con &tema=oscuro; coordinador del proveedor con
// &rol=proveedor; las vistas `ruta-*` son del mensajero). Detener el servidor al terminar (P10).
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';
import { fileURLToPath } from 'url';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(aqui, '../../../..');
const web = path.join(raiz, 'apps/web');
const authReal = path.join(web, 'src/lib/auth.tsx');
const authStub = path.join(aqui, 'authStub.tsx');

/**
 * Sustituye `apps/web/src/lib/auth.tsx` por un stub (Operaciones, coordinador del proveedor o mensajero, según la
 * vista): el shell real lee `useAuth()` (usuario, páginas y funciones) y así se pinta con su navegación real sin
 * `/auth/me`.
 */
function stubAuth(): Plugin {
  return {
    name: 'maqueta-15021-direcciones-stub-auth',
    enforce: 'pre',
    async resolveId(source, importer, opciones) {
      if (!importer || importer === authStub || !/(^|\/)auth(\.tsx?)?$/.test(source)) return null;
      const r = await this.resolve(source, importer, { ...opciones, skipSelf: true });
      return r && r.id === authReal ? authStub : null;
    },
  };
}

export default defineConfig({
  root: aqui,
  publicDir: path.join(web, 'public'),
  plugins: [stubAuth(), react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.join(web, 'src'),
      '@operaciones/shared-types': path.join(raiz, 'packages/shared-types/src/index.ts'),
    },
  },
  server: { fs: { allow: [raiz] } },
});
