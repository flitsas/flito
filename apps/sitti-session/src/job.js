import { randomUUID } from 'node:crypto';
import { atomicWriteJson, assertWritablePath } from './atomic-write.js';
import { hasValidSharepointCookies, isSharepointHost } from './cookies.js';
import {
  assertVerifyUrl, isAccessDeniedPage, probeFolderStatus, redactUrls,
} from './verify.js';

/** Vueltas seguidas en la página de denegado antes de fallar: descarta redirecciones de paso. */
const DENIED_POLLS = 4;

/** Playwright se carga solo al capturar: los tests inyectan `launch` y no lo necesitan. */
async function launchChromium(options) {
  const { chromium } = await import('playwright');
  return chromium.launch(options);
}

/**
 * Entorno del navegador, por lista explícita: el operador lo maneja por noVNC, así que no hereda
 * `SITTI_SESSION_INTERNAL_TOKEN` ni ningún otro secreto del proceso Node.
 */
const BROWSER_ENV_KEYS = ['PATH', 'HOME', 'DISPLAY', 'LANG', 'LANGUAGE', 'LC_ALL', 'TZ', 'XDG_RUNTIME_DIR'];

export function browserEnv(source = process.env) {
  return Object.fromEntries(
    BROWSER_ENV_KEYS.filter((k) => source[k] !== undefined).map((k) => [k, source[k]]),
  );
}

/** @typedef {'starting'|'awaiting_login'|'succeeded'|'failed'|'cancelled'} JobStatus */

/**
 * Un solo job en memoria (replicas=1). No loguea cookies ni el JSON del state.
 */
export function createJobManager(opts) {
  const {
    defaultTimeoutSec = 900,
    allowedPathPrefixes = ['/data'],
    log = console,
    launch = launchChromium,
    pause = sleep,
  } = opts;

  /** @type {{
   *   id: string,
   *   status: JobStatus,
   *   updatedAt: string,
   *   errorCode?: string,
   *   loginUrl: string,
   *   verifyUrl?: string,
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

  async function startJob({ loginUrl, verifyUrl, storageStatePath, timeoutSec }) {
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
    if (verifyUrl) assertVerifyUrl(verifyUrl, loginUrl);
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
      verifyUrl: verifyUrl || undefined,
      storageStatePath: resolvedPath,
      timeoutSec: ttl,
      cancelRequested: false,
    };

    current.runPromise = runCapture(current).catch((e) => {
      log.warn({ jobId: id, err: redactUrls(e?.message), code: e?.code }, 'job captura terminó con error');
      if (current?.id === id && current.status !== 'cancelled' && current.status !== 'succeeded') {
        stamp('failed', ['TIMEOUT', 'NO_ACCESS'].includes(e?.code) ? e.code : 'CAPTURE_FAILED');
      }
    });

    return publicView(current);
  }

  async function runCapture(job) {
    log.info({ jobId: job.id }, 'captura SITTI: abriendo Chromium');
    const browser = await launch({
      headless: false,
      // Sin gestor de ventanas en la imagen: el tamaño es el de la pantalla virtual.
      args: ['--no-sandbox', '--disable-dev-shm-usage', '--window-position=0,0', '--window-size=1280,800'],
      env: browserEnv(),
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
      let deniedPolls = 0;
      while (Date.now() < deadline) {
        if (job.cancelRequested) {
          stamp('cancelled');
          return;
        }
        const url = page.url();
        const onSharepoint = isSharepointHost(url);
        // Sin `verifyUrl` (API anterior) bastan host y cookies, como antes.
        const probe = onSharepoint && job.verifyUrl
          ? await probeFolderStatus(context, job.verifyUrl)
          : undefined;
        // 401/403/404 sobre la página de denegado; sin respuesta, 429 o 5xx no cuentan.
        deniedPolls = isAccessDeniedPage(url) && [401, 403, 404].includes(probe) ? deniedPolls + 1 : 0;
        if (deniedPolls >= DENIED_POLLS) {
          const err = new Error('La cuenta no tiene permiso sobre la carpeta');
          err.code = 'NO_ACCESS';
          throw err;
        }
        if (
          onSharepoint
          && (!job.verifyUrl || probe === 200)
          && await hasValidSharepointCookies(context, job.loginUrl)
        ) {
          // PoC: breve espera para que SharePoint asiente cookies.
          await pause(4000);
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
        await pause(1500);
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
