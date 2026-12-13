/* FLIT — Service Worker (hecho a mano, sin Workbox).
 *
 * Objetivo Fase 2: instalabilidad (CA-14) + carga offline del app-shell. El offline de ESCRITURA
 * (recogidas/entregas) NO vive aquí: lo maneja una cola en IndexedDB en la capa de app (RN-06),
 * así que este SW deja pasar TODO /api/ a la red y no lo cachea. El precache de assets es en
 * caliente (stale-while-revalidate) para no precachear todo el bundle: el offline solo se exige
 * en las rutas del mensajero (§9.8), y el shell + los assets que ya visitó bastan para cargarlas.
 */
// v2 (Épica #15021, bloque 5): avisos push del mensajero.
const VERSION = 'flit-sw-v2';
const SHELL = `${VERSION}-shell`;
const ASSETS = `${VERSION}-assets`;
const SHELL_URLS = ['/', '/index.html', '/manifest.webmanifest', '/favicon.svg', '/pwa-192.png', '/pwa-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_URLS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Permite forzar la actualización desde la app (botón "nueva versión").
self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // Solo GET del mismo origen; el resto (POST, /api, terceros) va directo a la red.
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  // Navegación (SPA): red primero; si no hay señal, servir el shell cacheado.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() => caches.match('/index.html').then((r) => r || caches.match('/'))),
    );
    return;
  }

  // Assets estáticos: stale-while-revalidate (sirve de caché y refresca en segundo plano).
  event.respondWith(
    caches.open(ASSETS).then(async (cache) => {
      const cached = await cache.match(req);
      const network = fetch(req).then((res) => {
        if (res && res.status === 200) cache.put(req, res.clone());
        return res;
      }).catch(() => cached);
      return cached || network;
    }),
  );
});

// ── Avisos push del mensajero (Épica #15021, bloque 5; spec §12.4, delta §9.2 y §10) ───────────────────────────────
// El payload (`PayloadPushAviso`) trae SOLO el tipo, la cantidad, el alias del organismo (o null), la ruta y el tag:
// nunca la compañía, placas ni datos de personas, porque se lee con el celular bloqueado. El texto se arma aquí; un tipo
// que este SW no conozca sale con un texto genérico.
// entrega_anulada: llega con N2 (su texto ya está aquí).
const RUTAS_PUSH = ['/flito/ruta']; // lista fija: un clic en el aviso nunca abre nada fuera de ella (delta §10)
const RUTA_PUSH_POR_DEFECTO = '/flito/ruta';
const docsPush = (n) => (n === 1 ? '1 documento' : `${n} documentos`);

function textoPush(p) {
  const n = typeof p.cantidad === 'number' && p.cantidad > 0 ? p.cantidad : null;
  const nombre = typeof p.nombre === 'string' && p.nombre.trim() ? p.nombre.trim() : null;
  switch (p.tipo) {
    case 'ot_asignada':
      return { titulo: 'Nueva parada en su ruta', cuerpo: n ? `${nombre ? `${nombre}: ` : 'Tiene '}${docsPush(n)} por recoger.` : 'Ábrala en Mi ruta.' };
    case 'entrega_programada':
      return { titulo: 'Nueva entrega en su ruta', cuerpo: n ? `Recoja ${docsPush(n)} en FLIT para entregar.` : 'Recoja los documentos en FLIT. Ábrala en Mi ruta.' };
    case 'entrega_anulada':
      return { titulo: 'Se anuló una entrega de su ruta', cuerpo: n ? `Ya no tiene que recoger ${docsPush(n)} en FLIT.` : 'Ya no tiene que recoger los documentos en FLIT.' };
    default:
      return { titulo: 'Tiene un aviso nuevo', cuerpo: 'Ábralo en Mi ruta.' };
  }
}

/** Solo rutas internas de la lista fija y del mismo origen; cualquier otra cosa abre «Mi ruta». */
function rutaPush(ruta) {
  try {
    const u = new URL(String(ruta || ''), self.location.origin);
    if (u.origin === self.location.origin && RUTAS_PUSH.includes(u.pathname)) return u.pathname;
  } catch { /* ruta mal formada */ }
  return RUTA_PUSH_POR_DEFECTO;
}

self.addEventListener('push', (event) => {
  let p = {};
  try { p = (event.data && event.data.json()) || {}; } catch { p = {}; }
  const { titulo, cuerpo } = textoPush(p);
  const tag = typeof p.tag === 'string' && p.tag ? p.tag : null;
  const opciones = { body: cuerpo, icon: '/pwa-192.png', data: { ruta: rutaPush(p.ruta) } };
  // Un aviso nuevo de la misma OT o entrega reemplaza al anterior (y vuelve a sonar), no se apila.
  if (tag) { opciones.tag = tag; opciones.renotify = true; }
  event.waitUntil(self.registration.showNotification(titulo, opciones));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const ruta = rutaPush(event.notification.data && event.notification.data.ruta);
  const destino = new URL(ruta, self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((ventanas) => {
      const abierta = ventanas.find((c) => new URL(c.url).origin === self.location.origin && new URL(c.url).pathname === ruta);
      if (abierta && 'focus' in abierta) return abierta.focus();
      return self.clients.openWindow(destino);
    }),
  );
});
