import { chromium } from 'playwright';
import { randomUUID } from 'node:crypto';
import { atomicWriteJson, assertWritablePath } from './atomic-write.js';
import { hasValidSharepointCookies, isSharepointHost } from './cookies.js';

/** @typedef {'starting'|'awaiting_login'|'succeeded'|'failed'|'cancelled'} JobStatus */

/**
 * Un solo job en memoria (replicas=1). No loguea cookies ni el JSON del state.
 */
export function createJobManager(opts) {
  const {
    defaultTimeoutSec = 900,
    allowedPathPrefixes = ['/data'],
    log = console,
  } = opts;

  /** @type {{
   *   id: string,
   *   status: JobStatus,
   *   updatedAt: string,
   *   errorCode?: string,
   *   loginUrl: string,
   *   storageStatePath: string,
   *   timeoutSec: number,
   *   cancelRequested: boolean,
   *   browser?: import('playwright').Browser,
   *   runPromise?: Promise<void>,
   * } | null} */
  let current = null;

  function stamp(status, errorCode) {
    if (!current) return;
    current.status = status;
    current.updatedAt = new Date().toISOString();
    if (errorCode) current.errorCode = errorCode;
    else delete current.errorCode;
  }

  function publicView(job) {
    if (!job) return null;
    return {
      jobId: job.id,
      status: job.status,
      updatedAt: job.updatedAt,
      ...(job.errorCode ? { errorCode: job.errorCode } : {}),
    };
  }

  function busy() {
    return Boolean(current && (current.status === 'starting' || current.status === 'awaiting_login'));
  }

  async function startJob({ loginUrl, storageStatePath, timeoutSec }) {
    if (busy()) {
      const err = new Error('Ya hay una captura en curso');
      err.code = 'BUSY';
      throw err;
    }
    if (!loginUrl || typeof loginUrl !== 'string') {
      const err = new Error('loginUrl requerido');
      err.code = 'VALIDATION';
      throw err;
    }
    const resolvedPath = assertWritablePath(
      storageStatePath || process.env.SITTI_STORAGE_STATE_PATH || '/data/sitti_storage_state.json',
      allowedPathPrefixes,
    );
    const ttl = Math.min(
      Math.max(Number(timeoutSec) || defaultTimeoutSec, 60),
      defaultTimeoutSec,
    );

    const id = randomUUID();
    current = {
      id,
      status: 'starting',
      updatedAt: new Date().toISOString(),
      loginUrl,
      storageStatePath: resolvedPath,
      timeoutSec: ttl,
      cancelRequested: false,
    };

    current.runPromise = runCapture(current).catch((e) => {
      log.warn({ jobId: id, err: e?.message, code: e?.code }, 'job captura terminó con error');
      if (current?.id === id && current.status !== 'cancelled' && current.status !== 'succeeded') {
        stamp('failed', e?.code === 'TIMEOUT' ? 'TIMEOUT' : 'CAPTURE_FAILED');
      }
    });

    return publicView(current);
  }

  async function runCapture(job) {
    log.info({ jobId: job.id }, 'captura SITTI: abriendo Chromium');
    const browser = await chromium.launch({
      headless: false,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    job.browser = browser;
    try {
      if (job.cancelRequested) {
        stamp('cancelled');
        return;
      }
      const context = await browser.newContext();
      const page = await context.newPage();
      await page.goto(job.loginUrl, { waitUntil: 'domcontentloaded', timeout: 60_000 });
      stamp('awaiting_login');
      log.info({ jobId: job.id }, 'captura SITTI: esperando login del operador');

      const deadline = Date.now() + job.timeoutSec * 1000;
      let captured = false;
      while (Date.now() < deadline) {
        if (job.cancelRequested) {
          stamp('cancelled');
          return;
        }
        const url = page.url();
        if (
          isSharepointHost(url)
          && await hasValidSharepointCookies(context, job.loginUrl)
        ) {
          // PoC: breve espera para que SharePoint asiente cookies.
          await sleep(4000);
          if (job.cancelRequested) {
            stamp('cancelled');
            return;
          }
          const state = await context.storageState();
          await atomicWriteJson(job.storageStatePath, state);
          stamp('succeeded');
          log.info({ jobId: job.id }, 'captura SITTI: storage_state persistido');
          captured = true;
          break;
        }
        await sleep(1500);
      }
      if (!captured && job.status !== 'cancelled') {
        const err = new Error('Tiempo agotado esperando el inicio de sesión');
        err.code = 'TIMEOUT';
        throw err;
      }
    } finally {
      try { await browser.close(); } catch { /* ignore */ }
      job.browser = undefined;
    }
  }

  async function getJob(id) {
    if (!current || current.id !== id) return null;
    return publicView(current);
  }

  function getCurrent() {
    return publicView(current);
  }

  async function cancelJob(id) {
    if (!current || current.id !== id) {
      const err = new Error('Job no encontrado');
      err.code = 'NOT_FOUND';
      throw err;
    }
    if (current.status === 'succeeded' || current.status === 'failed' || current.status === 'cancelled') {
      return publicView(current);
    }
    current.cancelRequested = true;
    stamp('cancelled');
    const browser = current.browser;
    if (browser) {
      try { await browser.close(); } catch { /* ignore */ }
      current.browser = undefined;
    }
    log.info({ jobId: id }, 'captura SITTI: cancelada');
    return publicView(current);
  }

  return { startJob, getJob, getCurrent, cancelJob, busy };
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
