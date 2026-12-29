// `npm test` en apps/sitti-session. Navegador falso: no abre Chromium ni llama a SharePoint.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createJobManager } from '../src/job.js';
import { redactUrls } from '../src/verify.js';

const HOST = 'https://demo-my.sharepoint.com';
const LOGIN = `${HOST}/personal/demo/Documents/FLIT`;
const VERIFY = `${HOST}/personal/demo/_api/v2.0/drives/d/items/i/children?$top=1`;
const DENIED = `${HOST}/_layouts/15/AccessDenied.aspx?Source=x`;

/** `urls` y `statuses`: un valor por vuelta; el último se repite. */
async function run({ urls, statuses = [200], verifyUrl = VERIFY }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sitti-job-'));
  const state = path.join(dir, 'state.json');
  fs.writeFileSync(state, '"anterior"');
  let turn = 0;
  let polls = 0;
  const pick = (list) => list[Math.min(turn, list.length - 1)];
  const context = {
    newPage: async () => ({ goto: async () => {}, url: () => pick(urls) }),
    cookies: async () => [{ name: 'FedAuth' }],
    storageState: async () => ({ cookies: ['nueva'] }),
    request: { get: async () => ({ status: () => pick(statuses), dispose: async () => {} }) },
  };
  const jobs = createJobManager({
    allowedPathPrefixes: [dir],
    log: { info() {}, warn() {} },
    launch: async () => ({ newContext: async () => context, close: async () => {} }),
    pause: async (ms) => {
      if (ms === 1500) { turn += 1; polls += 1; }
      // Tope del test: un job que nunca termina se cancela.
      if (polls > 20) await jobs.cancelJob(jobs.getCurrent().jobId);
    },
  });
  const { jobId } = await jobs.startJob({ loginUrl: LOGIN, verifyUrl, storageStatePath: state });
  for (let i = 0; i < 500 && ['starting', 'awaiting_login'].includes(jobs.getCurrent().status); i += 1) {
    await new Promise((r) => setImmediate(r));
  }
  const view = await jobs.getJob(jobId);
  const saved = fs.readFileSync(state, 'utf8');
  fs.rmSync(dir, { recursive: true, force: true });
  return { view, saved };
}

test('200 en la carpeta: succeeded y guarda la sesión', async () => {
  const { view, saved } = await run({ urls: [LOGIN], statuses: [403, 200] });
  assert.equal(view.status, 'succeeded');
  assert.match(saved, /nueva/);
});

test('200 aunque la página sea AccessDenied (invitado sin acceso a la raíz): succeeded', async () => {
  const { view } = await run({ urls: [DENIED], statuses: [200] });
  assert.equal(view.status, 'succeeded');
});

test('AccessDenied estable sin 200: failed NO_ACCESS y no pisa la sesión anterior', async () => {
  const { view, saved } = await run({ urls: [DENIED], statuses: [403] });
  assert.equal(view.status, 'failed');
  assert.equal(view.errorCode, 'NO_ACCESS');
  assert.equal(saved, '"anterior"');
});

test('AccessDenied de paso durante el login no falla', async () => {
  const { view } = await run({ urls: [DENIED, DENIED, LOGIN], statuses: [403, 403, 200] });
  assert.equal(view.status, 'succeeded');
});

test('host y cookies sin 200 en la carpeta: no da la sesión por buena', async () => {
  const { view, saved } = await run({ urls: [LOGIN], statuses: [403] });
  assert.equal(view.status, 'cancelled');
  assert.equal(saved, '"anterior"');
});

test('sin verifyUrl (API anterior): basta host y cookies', async () => {
  const { view } = await run({ urls: [LOGIN], statuses: [403], verifyUrl: null });
  assert.equal(view.status, 'succeeded');
});

test('verifyUrl de otro host o sin https: VALIDATION', async () => {
  for (const verifyUrl of ['https://evil.example/x', VERIFY.replace('https:', 'http:')]) {
    await assert.rejects(run({ urls: [LOGIN], verifyUrl }), { code: 'VALIDATION' });
  }
});

test('redactUrls quita query y fragmento', () => {
  assert.equal(redactUrls(`goto ${LOGIN}?tempauth=abc#f falló`), `goto ${LOGIN} falló`);
});
