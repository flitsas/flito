// Maqueta DESCARTABLE: automático y lote del Drive de Medellín (Épica #15156). No es código de producto.
// npx vite --config docs/ux/maquetas/epica-15156-drive-automatico/vite.config.mts --port 5196 --strictPort
// ?vista=lleno|encendido|lectura|cargando|error|confirmar|confirmar-fecha|avance|sesion|terminado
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
    name: 'maqueta-15156-stub-auth',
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
