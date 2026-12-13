// Maqueta DESCARTABLE de la consola de Logística por etapas, la campana y los avisos (Épica #15021, pieza B5U).
// No es código de producto. Renderiza el shell y el kit REALES de `apps/web/src` (AppShell, PageHeaderCard, Pestanas,
// FlitAcordeon, FlitTable, StatusChip, InlineAlert, KpiCard, FlitModal…) con datos 100 % sintéticos, sin API ni login.
//
// Levantar (desde la raíz del worktree):
//   npx vite --config docs/ux/maquetas/epica-15021-consola-avisos/vite.config.mts --port 5195 --strictPort
// y abrir http://localhost:5195/?vista=hoy  (lista de vistas en `mocks.ts` y en
// docs/ux/logistica-consola-etapas-avisos-15021.md §17; &rol=coordinador|compania|mensajero; &tema=oscuro).
// Detener el servidor al terminar (P10).
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';
import { fileURLToPath } from 'url';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(aqui, '../../../..');
const web = path.join(raiz, 'apps/web');

/**
 * Sustituciones de la maqueta (sin tocar `apps/`):
 *   · `lib/auth.tsx` → `authStub.tsx`: el shell real lee `useAuth()` (usuario, páginas y funciones) sin `/auth/me`.
 *   · `components/flit/FlitTopbar.tsx` → `TopbarConCampana.tsx`: la barra real, más la campana propuesta.
 */
const STUBS = new Map<string, string>([
  [path.join(web, 'src/lib/auth.tsx'), path.join(aqui, 'authStub.tsx')],
  [path.join(web, 'src/components/flit/FlitTopbar.tsx'), path.join(aqui, 'TopbarConCampana.tsx')],
]);
function stubs(): Plugin {
  return {
    name: 'maqueta-15021-b5u-stubs',
    enforce: 'pre',
    async resolveId(source, importer, opciones) {
      if (!importer || !/(^|\/)(auth|FlitTopbar)(\.tsx?)?$/.test(source)) return null;
      const r = await this.resolve(source, importer, { ...opciones, skipSelf: true });
      if (!r) return null;
      const stub = STUBS.get(r.id);
      // Un stub no se sustituye a sí mismo (sí recibe el otro: la barra usa el auth de la maqueta).
      return stub && importer !== stub ? stub : null;
    },
  };
}

export default defineConfig({
  root: aqui,
  publicDir: path.join(web, 'public'),
  plugins: [stubs(), react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.join(web, 'src'),
      '@operaciones/shared-types': path.join(raiz, 'packages/shared-types/src/index.ts'),
    },
  },
  server: { fs: { allow: [raiz] } },
});
