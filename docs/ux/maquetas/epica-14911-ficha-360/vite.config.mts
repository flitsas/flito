// Maqueta DESCARTABLE v4 de «Cliente 360» (Épica #14911, PR a). No es código de producto.
// Renderiza el shell y el kit REALES de `apps/web/src` (AppShell, FlitTopbar, FlitNavBar, FlitSidebar,
// components/flit/*, components/torre-cliente/*) con datos 100 % ficticios, sin API ni login.
//
// Levantar (desde la raíz del repo):
//   npx vite --config docs/ux/maquetas/epica-14911-ficha-360/vite.config.mts --port 5191 --strictPort
// y abrir http://localhost:5191/?vista=lleno  (vistas: lleno · hija · al-dia · independiente-vacio · combobox ·
// cargando · error-seccion · error-lista · sin-clientes · sin-cliente · no-encontrado; tema oscuro con
// &tema=oscuro; cliente concreto con &cliente=301..322).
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
    name: 'maqueta-14911-stub-auth',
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
