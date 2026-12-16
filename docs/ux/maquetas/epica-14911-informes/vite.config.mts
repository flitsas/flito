// Maqueta DESCARTABLE de «Informes» + «Su día en Operaciones» (Épica #14911, PR b). No es código de producto.
// Renderiza el shell y el kit REALES de `apps/web/src` (AppShell, FlitTopbar, FlitNavBar, FlitSidebar,
// components/flit/*, components/torre-cliente/*) con datos 100 % ficticios, sin API ni login.
//
// Levantar (desde la raíz del repo):
//   npx vite --config docs/ux/maquetas/epica-14911-informes/vite.config.mts --port 5192 --strictPort
// y abrir http://localhost:5192/?vista=lista  (todas las vistas en `main.tsx` y en docs/ux/epica-14911-informes.md §12;
// tema oscuro con &tema=oscuro; usuario sin permisos de escritura con &permisos=lectura).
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
 * Sustituye `apps/web/src/lib/auth.tsx` por un stub con un administrador ficticio: el shell real lee
 * `useAuth()` (usuario, páginas y funciones) y así se pinta con su navegación real sin `/auth/me`.
 */
function stubAuth(): Plugin {
  return {
    name: 'maqueta-14911-informes-stub-auth',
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
