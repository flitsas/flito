/**
 * Sidecar flito-sitti-session — Épica #15156 / ADR-0067.
 *
 * HTTP de control /v1/* (Bearer interno) + estáticos noVNC en /novnc/.
 * Chromium headed vía Playwright; el API FLITO proxea noVNC (no Ingress público).
 * replicas=1; segundo POST /v1/jobs → 409.
 */
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createJobManager } from './job.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8080);
const TOKEN = process.env.SITTI_SESSION_INTERNAL_TOKEN || '';
const NOVNC_ROOT = process.env.NOVNC_WEBROOT
  || path.resolve(__dirname, '../novnc-static');
const DEFAULT_TIMEOUT = Number(process.env.SITTI_SESSION_JOB_TIMEOUT_SEC || 900);
const ALLOWED_PREFIXES = (process.env.SITTI_SESSION_ALLOWED_PATHS || '/data,/tmp/sitti-session')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const log = {
  info: (obj, msg) => console.log(JSON.stringify({ level: 'info', msg, ...sanitize(obj) })),
  warn: (obj, msg) => console.warn(JSON.stringify({ level: 'warn', msg, ...sanitize(obj) })),
};

function sanitize(obj) {
  if (!obj || typeof obj !== 'object') return {};
  const out = { ...obj };
  for (const k of Object.keys(out)) {
    const low = k.toLowerCase();
    if (low.includes('cookie') || low.includes('token') || low.includes('fedauth') || low.includes('storage')) {
      out[k] = '[redacted]';
    }
  }
  return out;
}

const jobs = createJobManager({
  defaultTimeoutSec: DEFAULT_TIMEOUT,
  allowedPathPrefixes: ALLOWED_PREFIXES,
  log,
});

function unauthorized(res) {
  res.writeHead(401, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ error: 'No autorizado' }));
}

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

function checkAuth(req) {
  if (!TOKEN) return false;
  const h = req.headers.authorization || '';
  return h === `Bearer ${TOKEN}`;
}

async function readJson(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    const err = new Error('JSON inválido');
    err.code = 'VALIDATION';
    throw err;
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};

async function serveStatic(req, res, urlPath) {
  let rel = null;
  try {
    rel = decodeURIComponent(urlPath.replace(/^\/novnc\/?/, '') || 'index.html');
  } catch { /* `%` mal formado */ }
  if (rel === null || rel.includes('..')) {
    res.writeHead(400);
    res.end('bad path');
    return;
  }
  const filePath = path.join(NOVNC_ROOT, rel);
  if (!filePath.startsWith(path.resolve(NOVNC_ROOT))) {
    res.writeHead(400);
    res.end('bad path');
    return;
  }
  try {
    const data = await fsp.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  } catch {
    // Fallback mínimo si no hay paquete noVNC instalado (dev local).
    if (rel === 'index.html' || rel === '') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><html><head><title>SITTI session</title></head>
<body><p>noVNC no está empaquetado en este entorno. En la imagen Docker se sirve desde NOVNC_WEBROOT.</p>
<p>Websockify debe apuntar al DISPLAY del job (ver README).</p></body></html>`);
      return;
    }
    res.writeHead(404);
    res.end('not found');
  }
}

/** Sin `Host` del cliente como base; una ruta imposible de parsear (`//[`) devuelve null. */
function parseUrl(raw) {
  try {
    return new URL(raw || '/', 'http://localhost');
  } catch {
    return null;
  }
}

const server = http.createServer(async (req, res) => {
  const url = parseUrl(req.url);
  if (!url) {
    res.writeHead(400);
    res.end('bad path');
    return;
  }
  const { pathname } = url;

  if (pathname === '/v1/health' && req.method === 'GET') {
    json(res, 200, { ok: true, busy: jobs.busy() });
    return;
  }

  if (pathname.startsWith('/novnc')) {
    await serveStatic(req, res, pathname);
    return;
  }

  if (!pathname.startsWith('/v1/')) {
    res.writeHead(404);
    res.end('not found');
    return;
  }

  if (!checkAuth(req)) {
    unauthorized(res);
    return;
  }

  try {
    if (pathname === '/v1/jobs' && req.method === 'POST') {
      const body = await readJson(req);
      try {
        const view = await jobs.startJob({
          loginUrl: body.loginUrl,
          verifyUrl: body.verifyUrl,
          storageStatePath: body.storageStatePath,
          timeoutSec: body.timeoutSec,
        });
        json(res, 201, view);
      } catch (e) {
        if (e.code === 'BUSY') {
          json(res, 409, { error: 'Ya hay una captura en curso', code: 'BUSY' });
          return;
        }
        if (e.code === 'VALIDATION' || e.code === 'PATH_DENIED' || e.code === 'PATH_MISSING') {
          json(res, 400, { error: 'Parámetros inválidos', code: e.code });
          return;
        }
        throw e;
      }
      return;
    }

    const jobMatch = pathname.match(/^\/v1\/jobs\/([^/]+)$/);
    if (jobMatch && req.method === 'GET') {
      const view = await jobs.getJob(jobMatch[1]);
      if (!view) {
        json(res, 404, { error: 'Job no encontrado' });
        return;
      }
      json(res, 200, view);
      return;
    }

    const cancelMatch = pathname.match(/^\/v1\/jobs\/([^/]+)\/cancel$/);
    if (cancelMatch && req.method === 'POST') {
      try {
        // `current`: el job en curso, para un API que ya no recuerda su id (reinicio).
        const id = cancelMatch[1] === 'current' ? jobs.getCurrent()?.jobId : cancelMatch[1];
        const view = await jobs.cancelJob(id);
        json(res, 200, view);
      } catch (e) {
        if (e.code === 'NOT_FOUND') {
          json(res, 404, { error: 'Job no encontrado' });
          return;
        }
        throw e;
      }
      return;
    }

    json(res, 404, { error: 'Ruta no encontrada' });
  } catch (e) {
    log.warn({ err: e?.message }, 'error no controlado');
    json(res, 500, { error: 'Error interno del sidecar' });
  }
});

// Upgrade WS: reenvío a websockify local si está corriendo (noVNC).
server.on('upgrade', (req, socket, head) => {
  // Sin listener, un reset de cualquiera de los dos lados tumbaría el proceso.
  socket.on('error', () => socket.destroy());
  const url = parseUrl(req.url);
  if (!url) {
    socket.destroy();
    return;
  }
  if (!url.pathname.startsWith('/novnc') && !url.pathname.includes('websockify')) {
    socket.destroy();
    return;
  }
  const targetPort = Number(process.env.WEBSOCKIFY_PORT || 5900);
  const upstream = http.request({
    host: '127.0.0.1',
    port: targetPort,
    path: req.url,
    method: req.method,
    headers: req.headers,
  });
  upstream.on('upgrade', (upRes, upSocket, upHead) => {
    upSocket.on('error', () => socket.destroy());
    upSocket.on('close', () => socket.destroy());
    socket.on('close', () => upSocket.destroy());
    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\n`
      + Object.entries(upRes.headers).map(([k, v]) => `${k}: ${v}`).join('\r\n')
      + '\r\n\r\n',
    );
    if (upHead?.length) socket.write(upHead);
    if (head?.length) upSocket.write(head);
    upSocket.pipe(socket);
    socket.pipe(upSocket);
  });
  upstream.on('error', () => {
    try {
      socket.write('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n');
    } catch { /* ignore */ }
    socket.destroy();
  });
  upstream.end();
});

if (!TOKEN) {
  console.error(JSON.stringify({
    level: 'error',
    msg: 'SITTI_SESSION_INTERNAL_TOKEN es obligatorio; el sidecar no arranca sin él',
  }));
  process.exit(1);
}

// Asegurar prefijos de escritura locales en dev.
for (const p of ALLOWED_PREFIXES) {
  try { fs.mkdirSync(p, { recursive: true, mode: 0o700 }); } catch { /* ignore */ }
}

server.listen(PORT, () => {
  log.info({ port: PORT, novncRoot: NOVNC_ROOT }, 'sitti-session listening');
});
