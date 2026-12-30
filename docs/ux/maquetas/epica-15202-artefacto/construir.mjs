// Compila el artefacto completo (maqueta + guía) en un solo HTML. DESCARTABLE.
// Uso, desde la raíz del repo: node docs/ux/maquetas/epica-15202-artefacto/construir.mjs <salida.html>   (no levanta servidor)
import { build } from 'vite';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = resolve(aqui, '../../../..');
const publico = join(raiz, 'apps/web/public');
const salida = mkdtempSync(join(process.env.MAQUETA_TMP ?? tmpdir(), 'maqueta-15202-'));
await build({ configFile: join(aqui, 'vite.config.mts'), logLevel: 'warn', cacheDir: join(salida, 'cache'), build: { outDir: join(salida, 'dist') } });
const activos = join(salida, 'dist/assets');
const lee = (ext) => readdirSync(activos).filter((f) => f.endsWith(ext)).map((f) => readFileSync(join(activos, f), 'utf8')).join('\n');
const MIME = { woff2: 'font/woff2', svg: 'image/svg+xml' };
const css = lee('.css').replace(/url\((['"]?)(?:\.{0,2}\/)*((?:fonts|kit)\/[\w/.-]+\.(woff2|svg))\1\)/g, (t, _q, f, ext) => {
  const p = join(publico, f);
  return existsSync(p) ? `url("data:${MIME[ext]};base64,${readFileSync(p).toString('base64')}")` : t;
});
const js = lee('.js').replace(/<\/script/gi, '<\\/script');
const html = readFileSync(join(aqui, 'index.html'), 'utf8')
  .replace(/\s*<script type="module"[^>]*><\/script>/, () => `\n    <script type="module">${js}</script>`)
  .replace('</head>', () => `<style>${css}</style>\n  </head>`);
const destino = process.argv[2];
writeFileSync(destino, html);
rmSync(salida, { recursive: true, force: true });
console.log(destino, `${Math.round(html.length / 1024)} KB`);
