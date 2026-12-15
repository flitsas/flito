// Maqueta DESCARTABLE de los viajes adicionales y el «Mes del proveedor» (Épica #15055, bloque B3; ADR-0065).
// No es código de producto. Renderiza el shell y el kit REALES de `apps/web/src` con datos 100 % sintéticos, sin API ni login.
//
// Levantar (desde la raíz del worktree):
//   npx vite --config docs/ux/maquetas/epica-15055-viajes-mes/vite.config.mts --port 5197 --strictPort
// y abrir http://localhost:5197/?vista=muro  (lista de vistas en `mocks.ts`; &rol=financiera; &tema=oscuro).
// Detener el servidor al terminar (P10).
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';
import { fileURLToPath } from 'url';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(aqui, '../../../..');
const web = path.join(raiz, 'apps/web');
const AUTH = path.join(web, 'src/lib/auth.tsx');
/** Opcional: la caché de Vite fuera del repositorio (`MAQUETA_CACHE=/ruta npx vite …`). */
const cache = process.env.MAQUETA_CACHE;

/** `lib/auth.tsx` → `authStub.tsx`: el shell real lee `useAuth()` (usuario, páginas y funciones) sin `/auth/me`. */
function stubAuth(): Plugin {
  return {
    name: 'maqueta-15055-b3-auth',
    enforce: 'pre',
    async resolveId(source, importer, opciones) {
      if (!importer || !/(^|\/)auth(\.tsx?)?$/.test(source)) return null;
      const r = await this.resolve(source, importer, { ...opciones, skipSelf: true });
      return r?.id === AUTH ? path.join(aqui, 'authStub.tsx') : null;
    },
  };
}

export default defineConfig({
  root: aqui,
  ...(cache ? { cacheDir: cache } : {}),
  publicDir: path.join(web, 'public'),
  plugins: [stubAuth(), react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.join(web, 'src'),
      '@operaciones/shared-types': path.join(raiz, 'packages/shared-types/src/index.ts'),
    },
  },
  server: { fs: { allow: cache ? [raiz, cache] : [raiz] } },
});
