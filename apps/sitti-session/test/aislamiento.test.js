import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { browserEnv, createJobManager } from '../src/job.js';

test('el navegador no hereda el token interno ni otras variables del proceso', async () => {
  fs.mkdirSync('/tmp/sitti-test', { recursive: true });
  process.env.SITTI_SESSION_INTERNAL_TOKEN = 'token-de-prueba';
  let opciones;
  const jobs = createJobManager({
    allowedPathPrefixes: ['/tmp/sitti-test'],
    log: { info() {}, warn() {} },
    launch: async (o) => { opciones = o; throw new Error('basta con las opciones'); },
  });
  await jobs.startJob({ loginUrl: 'https://x.sharepoint.com/', storageStatePath: '/tmp/sitti-test/s.json' });
  assert.ok(opciones.env, 'env explícito');
  assert.equal(opciones.env.SITTI_SESSION_INTERNAL_TOKEN, undefined);
  assert.deepEqual(browserEnv({ PATH: '/bin', DISPLAY: ':99', SITTI_SESSION_INTERNAL_TOKEN: 'x' }), { PATH: '/bin', DISPLAY: ':99' });
  delete process.env.SITTI_SESSION_INTERNAL_TOKEN;
});

test('la política bloquea todo salvo Microsoft/SharePoint por https, y la imagen la instala', () => {
  const politica = JSON.parse(fs.readFileSync(new URL('../docker/policies/flito-sitti.json', import.meta.url)));
  assert.ok(politica.URLBlocklist.includes('*') && politica.URLBlocklist.includes('file://*'));
  assert.ok(politica.URLAllowlist.every((u) => /^https:\/\/[a-z.-]+\.(com|net)$/.test(u)));
  assert.equal(politica.AllowFileSelectionDialogs, false);
  // Con 2, `newPage` de Playwright falla: DevTools se bloquea por URLBlocklist.
  assert.equal(politica.DeveloperToolsAvailability, undefined);
  const dockerfile = fs.readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8');
  assert.match(dockerfile, /docker\/policies\/flito-sitti\.json \/etc\/chromium\/policies\/managed\//);
});
