// Maqueta DESCARTABLE de la pestaña «Hoy» de Logística: recogida del día (Épica #15021, bloque 1). No es código de
// producto. Renderiza el shell y el kit REALES de `apps/web/src` (AppShell, PageHeaderCard, Pestanas, FlitAcordeon,
// DataTable, MenuFila, FlitModal, KpiCard…) con datos 100 % sintéticos, sin API ni login.
//
// Levantar (desde la raíz del repo / worktree):
//   npx vite --config docs/ux/maquetas/epica-15021-recogida-dia/vite.config.mts --port 5193 --strictPort
// y abrir http://localhost:5193/?rol=operaciones&vista=lleno  (todas las vistas en `mocks.ts` y en
// docs/ux/logistica-recogida-dia-15021-slim.md §17; tema oscuro con &tema=oscuro; barra del bloque 5 con
// &consola=etapas). Detener el servidor al terminar (P10).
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
 * Sustituye `apps/web/src/lib/auth.tsx` por un stub (Operaciones o líder de logística, según `?rol=`): el shell real
 * lee `useAuth()` (usuario, páginas y funciones) y así se pinta con su navegación real sin `/auth/me`.
 */
function stubAuth(): Plugin {
  return {
    name: 'maqueta-15021-recogida-stub-auth',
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
