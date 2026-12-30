import { createHash } from 'node:crypto';
import rateLimit, { Options, ipKeyGenerator, type RateLimitInfo } from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import { decodeJwt } from 'jose';
import { getRedis } from '../redis.js';
import type { Request, Response } from 'express';
import { loggerFor } from '../logger.js';
import { rateLimitBloqueadoTotal } from '../metrics.js';
import { env } from '../../config/env.js';
import { rutaSinDato } from './ruta-segura.js';

// Helper: keyGenerator que prefiere userId si está autenticado, sino normaliza IP (IPv6 /64).
// Sin esta normalización, atacantes con IPv6 pueden bypassear los límites cambiando los bits bajos.
export function userOrIpKey(prefix: string) {
  return (req: Request): string => {
    const userId = (req as Request & { user?: { sub?: string } }).user?.sub;
    if (userId) return `${prefix}-${userId}`;
    return `${prefix}-${ipKeyGenerator(req.ip ?? '')}`;
  };
}

// Si Redis está disponible, usamos su store para rate limit distribuido entre instancias.
// Si no, fallback al store in-memory por defecto de express-rate-limit.
export function makeStore(prefix: string): Options['store'] | undefined {
  const r = getRedis();
  if (!r) return undefined;
  return new RedisStore({
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    sendCommand: (...args: string[]) => (r.call as any)(...args),
    prefix,
  });
}

const logFreno = loggerFor('rate-limit');

/**
 * Handler de 429 que además deja rastro: un `warn` con la llave y un punto en el contador.
 *
 * ── Por qué existe (HU #11299) ─────────────────────────────────────────────────────────────────
 *
 * La corrección de seguridad de esa HU puso los limitadores del módulo `siigo/` DELANTE de las
 * guardas de permiso, porque una denegación escribe en `siigo_operaciones` y esa tabla es
 * append-only: sin limitador por delante, un autenticado sin permiso podía inundar una bitácora que
 * nadie puede podar. El intercambio es el correcto, pero abrió un punto ciego: a partir del intento
 * 61, el mismo actor recibe 429 y ya NO deja la fila `permiso_denegado`. Y el 429 no era observable
 * por ningún lado —`metrics.ts` no expone estados HTTP y el handler por defecto de
 * `express-rate-limit` no escribe nada—, así que quien insistía se volvía invisible exactamente
 * cuando pasaba a ser interesante. Frenar a un atacante sin verlo es media defensa.
 *
 * Se cierra con los dos mecanismos que el repo ya tiene, cada uno con lo que sabe hacer:
 *
 *   · **El contador** (`rate_limit_bloqueado_total`, etiquetado por limitador) responde «¿cuánto?»
 *     y es lo que se grafica y lo que dispara una alerta. No lleva llave ni ruta: serían series sin
 *     techo de cardinalidad.
 *   · **El log** responde «¿quién?». La llave del limitador es `<prefijo>-<sub>` para un
 *     autenticado, y ese `sub` es el identificador interno del usuario en `users` — que es
 *     justamente lo que hace falta para cruzarlo con `audit_logs` y con la bitácora del módulo.
 *
 * **Nada de datos personales**, y no por costumbre: `logger` no redacta lo que no reconoce, y aquí
 * el 429 puede venir de una petición cuya query trae un documento o una placa. Por eso se escribe
 * la llave y NO el correo, y por eso la ruta va sin query string ni dato de path (HU #14280). Un log de frenos que copiara la
 * consulta sería una copia sin control de aquello que el resto de esta HU se ha dedicado a acotar.
 *
 * Responde igual que el handler por defecto —mismo estado y mismo cuerpo, tomados de `options`—
 * para que añadir el rastro no cambie ni una respuesta.
 */
export function frenoConRastro(limitador: string): Options['handler'] {
  return (req: Request, res: Response, _next, options) => {
    // `key`, `limit` y `used` los deja el propio middleware en `req.rateLimit`; el tipo no está
    // declarado en el `Request` de Express, de ahí el ensanchado local (igual que en `userOrIpKey`).
    const info = (req as Request & { rateLimit?: RateLimitInfo }).rateLimit;
    rateLimitBloqueadoTotal.inc({ limitador });
    logFreno.warn({
      limitador,
      // La llave, no el usuario: lleva el `sub` y nunca el correo ni el nombre.
      llave: info?.key ?? null,
      metodo: req.method,
      // Sin query ni parámetros de path: ahí es donde viajan el documento, la placa y el token.
      ruta: rutaSinDato(req),
      limite: info?.limit ?? null,
      intentos: info?.used ?? null,
    }, 'Limitador activado: peticion rechazada con 429');
    if (!res.writableEnded) res.status(options.statusCode).send(options.message);
  };
}

// General API rate limit: 500 requests per 15 min per IP
export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 500,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiadas solicitudes, intente de nuevo mas tarde' },
  store: makeStore('rl:api:'),
});

/**
 * Llave del `authLimiter`: IP normalizada + usuario (Bug #12953, segundo PR).
 *
 * El usuario se normaliza igual que en `loginLockout.ts` (trim + minúsculas), así que `Ana` y
 * `ana` comparten contador. NO viaja en claro: la llave termina en Redis (`rl:auth:`) y en el
 * `warn` de un 429, así que se usa un hash corto (sha256, 16 hex). Sin `username` string en el
 * cuerpo la llave es solo la IP con un sufijo fijo; esas peticiones igual reciben 400 de la ruta.
 * `ipKeyGenerator` normaliza IPv6 a /64 y evita la validación `ERR_ERL_KEY_GEN_IPV6`.
 *
 * Requiere `req.body` ya parseado: en `app.ts` `express.json()` se monta antes que el limitador.
 */
export function authLoginKey(req: Request): string {
  const ip = ipKeyGenerator(req.ip ?? '');
  const raw = (req.body as { username?: unknown } | undefined)?.username;
  const usuario = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!usuario) return `${ip}-sin-usuario`;
  const huella = createHash('sha256').update(usuario).digest('hex').slice(0, 16);
  return `${ip}-${huella}`;
}

// Login: 10 intentos FALLIDOS por IP + USUARIO cada 3 min (freno a la fuerza bruta).
//
// Bug #12953 — «bloqueo general por intentos de ingreso». Tres cosas lo volvían un cupo global:
//   · La IP: con dos saltos (proxy del host → nginx del contenedor web → api) y `trust proxy = 1`,
//     `req.ip` era la IP del gateway Docker, la misma para todos. Se corrige en
//     `apps/web/nginx.conf.template` (realip), no aquí: `trust proxy` sigue en 1 porque el dominio
//     api.* llega con un solo salto y subirlo abriría la suplantación por X-Forwarded-For.
//   · Los aciertos: contaban igual que los fallos. `skipSuccessfulRequests` descuenta toda
//     respuesta < 400, así que solo suman las contraseñas malas (401) y los rechazos.
//   · La llave solo por IP: una oficina sale a internet por UNA IP pública, así que los errores de
//     una persona dejaban fuera a sus compañeros. Decisión de negocio: los errores de un usuario no
//     deben afectar a otro → la llave es IP + usuario ({@link authLoginKey}).
// Trade-off aceptado explícitamente: se pierde el freno contra el password spraying desde una sola
// IP (probar una contraseña contra muchas cuentas). El freno por cuenta sigue siendo
// `loginLockout.ts` (5 fallos → 3 min), que es independiente de la IP. No hay tope extra por IP.
// La espera baja de 15 a 3 min por pedido explícito del negocio (15 min era excesivo); los 3 min
// coinciden con el bloqueo por cuenta de `loginLockout.ts`, así los dos mensajes dicen lo mismo.
export const authLimiter = rateLimit({
  windowMs: 3 * 60 * 1000,
  max: 10,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: authLoginKey,
  message: { error: 'Demasiados intentos de autenticacion, espere 3 minutos' },
  store: makeStore('rl:auth:'),
});

/**
 * Llave del `desafioLimiter` (Épica #14706, ADR-0059 D4): IP normalizada + huella del `sub` del desafío, decodificado
 * SIN verificar (solo para repartir cubetas; la ruta verifica la firma). Mismo criterio que {@link authLoginKey}: los
 * errores de una persona no frenan a sus compañeros de oficina. Sin desafío legible → solo la IP con sufijo fijo.
 */
function subSinVerificar(token: unknown): string | null {
  if (typeof token !== 'string' || token.length > 4096) return null;
  try {
    const sub = decodeJwt(token).sub;
    return typeof sub === 'string' && /^\d{1,12}$/.test(sub) ? sub : null;
  } catch {
    return null;
  }
}

export function desafioKey(req: Request): string {
  const ip = ipKeyGenerator(req.ip ?? '');
  const sub = subSinVerificar((req.body as { desafio?: unknown } | undefined)?.desafio);
  if (!sub) return `${ip}-sin-desafio`;
  return `${ip}-${createHash('sha256').update(sub).digest('hex').slice(0, 16)}`;
}

// Pasos del desafío de login (`/api/auth/desafio/*`, rutas sin `authMiddleware`): 10 fallos por IP + usuario cada
// 3 min. Solo cuentan los fallos (`skipSuccessfulRequests`), como el `authLimiter`. El freno por cuenta sigue siendo
// `loginLockout.ts`: cada código malo suma ahí también.
export const desafioLimiter = rateLimit({
  windowMs: 3 * 60 * 1000,
  max: 10,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: desafioKey,
  handler: frenoConRastro('desafio'),
  message: { error: 'Demasiados intentos de verificación, espere 3 minutos' },
  store: makeStore('rl:desafio:'),
});

// GET /metrics: 120 requests / 15 min / IP (Bug #11599). La ruta vive FUERA de `/api`, así
// que `apiLimiter` nunca la cubrió; ahora que porta autenticación, la regla 18 de AGENTS.md
// pide freno propio. No es contención de costo —`metricsAuth` rechaza antes de llamar a
// `registry.metrics()`, no hay amplificación— sino techo a la fuerza bruta contra el token.
// 120/15min deja holgura al scrape legítimo de Prometheus (60 con el intervalo por defecto
// de 15s) incluso con dos scrapers apuntando a la misma instancia.
export const metricsLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('metrics:'),
  message: { error: 'Demasiadas solicitudes' },
  store: makeStore('rl:metrics:'),
});

// QR público RNDC: 60 requests / 15 min / IP. Anti-enumeración del token.
export const qrPublicLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiadas consultas, espere unos minutos' },
  store: makeStore('rl:qr:'),
});

// PESV upload evidencia: 50 uploads / 15 min / usuario (o IP si no auth).
// BELK B3 (sprint rediseño PHVA): contención contra cuenta comprometida que
// intente llenar bucket MinIO en minutos. 50/15min es generoso para uso normal
// del líder PESV (típicamente 24×N evidencias en sesiones de horas).
export const pesvUploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 50,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('pesv-up:'),
  message: { error: 'Demasiadas evidencias subidas. Espere 15 minutos.' },
  store: makeStore('rl:pesv-up:'),
});

/**
 * Canal Cliente de SOAT: 20 peticiones / 15 min / usuario (Feature #11912, HU #11914, AC5).
 *
 * ── Por qué el canal necesita freno propio, y no le basta el `apiLimiter` ───────────────────────
 *
 * `apiLimiter` es 500/15min POR IP y está pensado para una plantilla que trabaja desde la oficina.
 * Estas rutas son otra cosa: las llama un principal EXTERNO —el primer rol que entra desde fuera de
 * la operación— y cada llamada gasta algo que se paga fuera: una consulta al RUNT por pasarela y,
 * en el alta, una subida de hasta 15 MB a MinIO más una escritura en cinco tablas. Una cuenta de
 * cliente comprometida podía quemar 500 consultas al RUNT y llenar el bucket antes de que nadie
 * mirara.
 *
 * **Son DOS rutas desde la HU #12214** —`POST /cliente/preconsulta` y `POST /cliente`—, y conviene
 * decir cuál se fue y por qué, porque entre la #12092 y la #12214 este párrafo enumeraba TRES:
 * `POST /cliente/factura/lectura` colgaba también de este contador y ya no. Manda el PDF a un
 * ENCARGADO EXTERNO de pago (el modelo que hace el OCR), no consulta el RUNT, no escribe ninguna
 * fila, y cada relectura le quitaba presupuesto al envío de la misma solicitud que estaba
 * prellenando. Tiene contador propio: {@link soatLecturaFacturaLimiter}.
 *
 * ── Por qué UN contador compartido para estas dos, y no uno por ruta ────────────────────────────
 *
 * Comparten llave (`soat-cliente:<sub>`), así que comparten contador, y eso es lo que se busca: el
 * flujo real es preconsultar y radicar —2 peticiones por solicitud—, así que 20 son diez solicitudes
 * en quince minutos, muy por encima de lo que una persona teclea. Un contador por ruta le daría a
 * cada una su presupuesto entero y multiplicaría el techo del canal sin que nadie lo decidiera.
 *
 * Que la lectura saliera de aquí NO es un contraejemplo de esa regla, es su otra mitad: las dos que
 * quedan gastan el MISMO recurso escaso —la ficha del RUNT, que es lo que se puede cosechar—, y por
 * eso tienen que competir por un solo presupuesto. La lectura no consulta el RUNT ni crea filas: su
 * riesgo es de coste y es suyo, así que se raciona aparte. El techo agregado del canal sube de 20 a
 * 32 peticiones por ventana, y hay que decirlo sin adornos. Lo que NO sube es este presupuesto: el
 * compartido sigue en 20 y de él siguen saliendo las que tocan el RUNT y las que escriben.
 *
 * **Cuidado con leer eso como «la exposición al RUNT no cambia», porque sí cambia** —y no por este
 * contador, sino por el de al lado—: el vinculante para la preconsulta nunca fueron los 20, era su
 * sub-límite, y ese pasa de 8 a 15. Las consultas al registro por usuario y ventana casi se doblan.
 * Está medido y escrito donde toca, en el docblock de {@link soatPreconsultaLimiter}.
 *
 * ── LO QUE ESTE PÁRRAFO DECÍA Y ERA FALSO DESDE LA HU #12090 ────────────────────────────────────
 *
 * Decía que 20/15min está «muy por debajo de lo que sirve para enumerar placas contra el RUNT».
 * Cuando se escribió era cierto por una razón que ya no existe: **enumerar era imposible a cualquier
 * ritmo**, porque la consulta exigía el documento del propietario (Bug #11927) y el RUNT no
 * respondía si ese documento no figuraba entre los propietarios activos del vehículo. El límite no
 * era lo que impedía la cosecha; era el requisito de conocer al titular.
 *
 * Desde la #12090 la consulta va SOLO por VIN y ese requisito desapareció: cualquiera que conozca un
 * VIN obtiene la ficha. **El limitador pasó de ser una contención de coste a ser la única barrera de
 * ritmo entre una cuenta `cliente` y la cosecha de una flota ajena.** Y los números, dichos sin
 * adornos, porque el párrafo viejo daba a entender un margen que no hay:
 *
 *   · `userOrIpKey` cuenta POR USUARIO, no por compañía: una compañía con N usuarios dispone de 20N
 *     peticiones por ventana.
 *   · 20/15min = 80/hora ≈ 1 920/día por usuario.
 *   · Los VIN de una flota comparten las 11 primeras posiciones y difieren en un serial consecutivo,
 *     así que una flota de 200 vehículos son ~200 peticiones: **unas 2,5 h** a ese ritmo.
 *
 * Por eso la preconsulta gana ADEMÁS un sub-límite propio: {@link soatPreconsultaLimiter}.
 *
 * `userOrIpKey` y no la IP pelada: el canal es autenticado y varios usuarios de la misma compañía
 * salen por la misma IP corporativa. Frenar por IP castigaría a la compañía por lo que hace una
 * cuenta.
 */
export const soatClienteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('soat-cliente:'),
  handler: frenoConRastro('soat-cliente'),
  message: { error: 'Demasiadas solicitudes de SOAT. Espera unos minutos e intenta de nuevo.' },
  store: makeStore('rl:soat-cliente:'),
});

/**
 * HU #13804 (AC9) — Dr. Flit: radicar un caso en FLIT - SOPORTE (`POST /api/flito/dr-flit/casos-soporte`).
 * `DRFLIT_RADICACIONES_POR_HORA` (5) por usuario y hora. Cuenta lo que llama (o pudo llamar) a un
 * tercero: las radicaciones (2xx) y los fallos (5xx, incluidos los de ADO). NO cuenta los 4xx de
 * validación, autorización ni `radicacion-en-curso`. Va DESPUÉS de auth/rol/enlace y ANTES de la
 * autorización y del handler. Con ADO caído el usuario tiene ~4 reintentos en la hora (declarado).
 */
export const drflitCasosLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: env.DRFLIT_RADICACIONES_POR_HORA,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('drflit-casos:'),
  handler: frenoConRastro('drflit-casos'),
  skipFailedRequests: true,
  requestWasSuccessful: (_req, res) => res.statusCode < 400 || res.statusCode >= 500,
  message: {
    error: 'Ya radicó varios casos en la última hora. Espere un rato e intente de nuevo.',
    codigo: 'demasiadas-radicaciones',
  },
  store: makeStore('rl:drflit-casos:'),
});

/**
 * Épica #15202 (§6.4): «Pedir soporte», 5 por hora y usuario. Cuenta toda solicitud que llega aquí, también la que se corta antes de la
 * respuesta: el ticket se crea igual. La ruta valida el cuerpo ANTES, para que uno mal formado no gaste cupo.
 */
export const ticketsSolicitudesLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('tickets-solicitudes:'),
  handler: frenoConRastro('tickets-solicitudes'),
  message: { error: 'Ya envió varias solicitudes en la última hora. Espere un rato e intente de nuevo.', codigo: 'limite_superado' },
  store: makeStore('rl:tickets-solicitudes:'),
});

/**
 * Épica #15202 (§6.3): autenticaciones fallidas de la API de tickets, 20 por minuto e IP. `autenticarSistema` lo llama SOLO cuando la
 * credencial no sirve: así una válida nunca se frena por los fallos de otro que salga por la misma IP, ni un pico de creaciones
 * válidas consume este cupo mientras está en curso (con `skipSuccessfulRequests` sí lo haría: suma al entrar y resta al responder).
 */
export const ticketsFallidosLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `tickets-fallidos-${ipKeyGenerator(req.ip ?? '')}`,
  handler: frenoConRastro('tickets-fallidos'),
  message: { error: 'Demasiadas solicitudes. Espere un momento e intente de nuevo.', codigo: 'limite_superado' },
  store: makeStore('rl:tickets-fallidos:'),
});

/**
 * Épica #15202 (§6.3): tope por minuto de una operación de la API de tickets, por SISTEMA. Con dos credenciales vigentes no se
 * duplica. Va después de `autenticarSistema` y antes de leer el cuerpo.
 */
export function limitePorSistema(operacion: string, tope: (s: { limitePorMinuto: number }) => number) {
  const nombre = `tickets-${operacion}`;
  return rateLimit({
    windowMs: 60 * 1000,
    max: (req) => tope(req.sistemaTickets!),
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => `${nombre}-${req.sistemaTickets!.sistemaId}`,
    handler: frenoConRastro(nombre),
    message: { error: 'Demasiadas solicitudes. Espere un momento e intente de nuevo.', codigo: 'limite_superado' },
    store: makeStore(`rl:${nombre}:`),
  });
}

/**
 * Épica #14596, bloque 5 (D7) — reintento manual del detector de adquirido
 * (`POST /api/flito/sync/detector-adquirido/reintento`). 4 por hora y usuario: cada uno dispara
 * consultas al RUNT bajo demanda. Calcado de {@link drflitCasosLimiter}: cuenta SOLO los 2xx (un 409
 * «no disponible» o un 5xx no gastan cupo). Va DESPUÉS de `exigirFuncion`.
 */
export const detectorReintentoLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 4,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('detector-reintento:'),
  handler: frenoConRastro('detector-reintento'),
  skipFailedRequests: true,
  requestWasSuccessful: (_req, res) => res.statusCode < 400,
  message: {
    error: 'Ya pidió varios reintentos en la última hora. Espere un rato e intente de nuevo.',
    codigo: 'demasiados-reintentos',
  },
  store: makeStore('rl:detector-reintento:'),
});

/**
 * HU #13364 (AC10) — carga posterior de documentos adicionales (`POST /api/flito/soat/:id/documentos-adicionales`).
 * 30 envíos / 15 min por usuario + IP. Presupuesto PROPIO: otro público (operación y proveedor) y
 * otra ruta que el canal Cliente. Va DESPUÉS de `exigirFuncion` y ANTES de multer: quien no tiene la
 * función no gasta presupuesto, y quien lo agotó no escribe nada a disco.
 */
export const soatDocumentosAdicionalesLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('soat-doc-adic:'),
  handler: frenoConRastro('soat-doc-adic'),
  message: { error: 'Demasiadas cargas de documentos adicionales. Espera unos minutos e intenta de nuevo.' },
  store: makeStore('rl:soat-doc-adic:'),
});

/** Bug #14921: descarte masivo de SOAT/impuestos (admin). Previsualizar y ejecutar comparten presupuesto: 20 / 15 min / usuario. */
export const descarteMasivoLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('descarte-masivo:'),
  handler: frenoConRastro('descarte-masivo'),
  message: { error: 'Demasiadas operaciones de descarte masivo. Espera unos minutos e intenta de nuevo.' },
  store: makeStore('rl:descarte-masivo:'),
});

/**
 * Sub-límite SOLO de `POST /cliente/preconsulta`: 15 / 15 min / usuario (HU #12090, bloqueante 3;
 * el techo sube de 8 a 15 en la HU #12214).
 *
 * ── Anidado, no paralelo ────────────────────────────────────────────────────────────────────────
 *
 * Va DETRÁS de {@link soatClienteLimiter} en la cadena de la ruta, así que un intento que este
 * middleware rechace ya ha consumido su punto del contador compartido. Eso es deliberado y es lo que
 * conserva la decisión ya razonada de arriba: la preconsulta **no** recibe un presupuesto propio que
 * se sume a los 20, recibe un techo MÁS BAJO dentro de ellos. Sondear sigue gastando el presupuesto
 * del canal, y las altas siguen teniendo sitio: con 15 preconsultas quedan ≥5 peticiones para las
 * que sí crean una fila.
 *
 * Ese margen es más estrecho que el de antes (con 8 quedaban ≥12) y no se disimula: quien agote las
 * 15 se queda con cinco altas en la ventana. Se acepta por dos razones medibles en el propio código.
 * (a) El flujo legítimo es 1:1, así que quien gasta 15 preconsultas está REINTENTANDO, no radicando
 * quince veces; con el flujo 1:1 el techo efectivo del canal sigue siendo diez solicitudes. (b) Desde
 * esta misma HU la lectura de factura ya no cuelga del contador compartido, así que esos 20 se
 * reparten ahora entre DOS rutas y no entre tres: el presupuesto real del alta sube, no baja.
 *
 * ── Por qué 15, y qué compra ────────────────────────────────────────────────────────────────────
 *
 * El flujo legítimo es 1 preconsulta + 1 alta por solicitud. 15 preconsultas en quince minutos dejan
 * siete solicitudes con un reintento cada una —o cinco con dos reintentos, que es el caso del RUNT
 * caído, donde la pantalla invita a volver a consultar y cada intento gasta su punto igual—, muy por
 * encima de lo que una persona teclea en ese rato. Al otro lado de la cuenta: 15/15min = 60/hora, así
 * que la flota de 200 vehículos del párrafo de arriba pasa de **~2,5 h a ~3,3 h**.
 *
 * Ese ~3,3 h es la parte incómoda del cambio y va escrita a propósito: con 8 la misma flota costaba
 * ~6,3 h, así que subir a 15 devuelve poco más de la mitad del coste que el sub-límite le había
 * puesto a la cosecha. Se acepta porque el 8 frenaba también al usuario legítimo —los 429 que motivan
 * esta HU los emitía este middleware, nunca el RUNT— y porque el ritmo nunca fue lo que cierra esta
 * amenaza; lo que la cierra es que cada intento queda escrito.
 *
 * **No es una solución, es una cota, y conviene no venderla como otra cosa**: ningún límite por
 * ventana detiene a quien tiene paciencia. Lo que hace es (a) subir el coste, (b) dejar el intento
 * dentro de un presupuesto que la compañía también necesita para trabajar, y sobre todo (c)
 * garantizar que cada intento queda escrito — cada preconsulta deja su línea en `pii_access_log`
 * (`registrarAccesoRuntCliente`) y cada 429 deja un `warn` con la llave vía {@link frenoConRastro}.
 * La detección es lo que cierra lo que el ritmo no cierra.
 *
 * **El valor sigue siendo REVISABLE y se sigue eligiendo sin telemetría**: no hay medida de cuántas
 * preconsultas gasta de verdad una solicitud en producción. Ni el 8 ni el 15 salen de un percentil
 * observado; el 15 sale del flujo descrito arriba y del único dato que hay, que es cualitativo —429
 * intermitentes reportados por quien usa el canal—. Si el dato dijera que el uso legítimo roza el
 * techo, sube; si dijera que sobra holgura, baja. Lo que no puede volver es la justificación
 * anterior, que describía una amenaza que ya no es la real.
 *
 * Llave y store PROPIOS (`soat-preconsulta:`): con el prefijo del compartido, los dos limitadores
 * escribirían sobre el mismo contador y el más estricto ganaría para las dos rutas.
 */
export const soatPreconsultaLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('soat-preconsulta:'),
  handler: frenoConRastro('soat-preconsulta'),
  message: { error: 'Demasiadas consultas al RUNT. Espera unos minutos e intenta de nuevo.' },
  store: makeStore('rl:soat-preconsulta:'),
});

/**
 * Límite PROPIO de `POST /cliente/factura/lectura`: 12 / 15 min / usuario (HU #12214).
 *
 * ── Aparte, no anidado: es lo contrario que la preconsulta y es a propósito ─────────────────────
 *
 * {@link soatPreconsultaLimiter} va DETRÁS del compartido porque lo que quiere es un techo más bajo
 * DENTRO de los 20. Aquí se pide justo lo contrario: que releer la factura no le quite presupuesto al
 * envío. Anidarla dejaría el problema intacto —cada relectura seguiría gastando un punto de los 20—,
 * así que la ruta sale del contador compartido y queda solo con este.
 *
 * Eso no rompe el razonamiento del párrafo vecino, lo delimita: aquel dice que las rutas que compiten
 * por el MISMO recurso escaso comparten presupuesto, y el recurso escaso del canal es la ficha del
 * RUNT —lo único cosechable—. La lectura no consulta el RUNT ni escribe ninguna fila; su PDF lo
 * adjuntó quien ya lo tenía y de él no sale ningún dato de un tercero. Sacarla no le abre a nadie ni
 * una consulta más al registro: las que tocan el RUNT siguen siendo 20, y de ellas HASTA 15 pueden
 * ser preconsulta —el sub-límite es un techo, no una cuota reservada: el reparto entre preconsulta y
 * alta lo decide el uso, y las 20 son el único total—.
 *
 * ── Por qué 12 ──────────────────────────────────────────────────────────────────────────────────
 *
 * Es la petición más cara del canal POR BYTE —hasta 15 MB a un encargado externo de pago— y a la vez
 * la que el usuario legítimo repite más: la HU #12092 la introdujo con relectura y sobrescritura
 * precisamente porque el OCR falla y se reintenta con el PDF re-exportado. Las dos cosas son ciertas,
 * y 12 es donde se cruzan: son cuatro solicitudes con TRES lecturas cada una (la buena más dos
 * relecturas) en quince minutos, o una sola solicitud con doce intentos si alguien se empeña con un
 * escaneo malo. Por encima de eso ya no se está prellenando un formulario.
 *
 * Comparado con sus dos vecinos, que es como se elige un número aquí: por debajo del canal (20)
 * porque cuesta más por petición, y por debajo de la preconsulta (15) porque su reintento es más
 * caro que el de una consulta al RUNT. Y aun así generoso frente al flujo real, que es UNA lectura
 * por solicitud: 12 son doce veces ese flujo.
 *
 * **Cota revisable y sin telemetría, igual que los otros dos**: no hay medida de cuántas relecturas
 * gasta de verdad una factura en producción. Si el dato dijera que el uso legítimo roza el techo,
 * sube; si dijera que sobra, baja. Lo que no se puede es quitarlo: el gasto lo dispara un principal
 * externo y lo paga FLITO por byte enviado.
 *
 * Llave y store PROPIOS (`soat-lectura:` / `rl:soat-lectura:`), distintos de los otros dos: con un
 * prefijo compartido los limitadores escribirían sobre el mismo contador y el `max` más estricto
 * ganaría para todas las rutas — que es exactamente lo que esta HU viene a deshacer.
 */
export const soatLecturaFacturaLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 12,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('soat-lectura:'),
  handler: frenoConRastro('soat-lectura'),
  message: { error: 'Demasiadas lecturas de factura seguidas. Espera unos minutos e intenta de nuevo.' },
  store: makeStore('rl:soat-lectura:'),
});

/**
 * Reintento de lectura OCR desde la cola de revisión (Bug #14569, punto 9). Cada reintento vuelve a
 * pasar el soporte guardado por el motor de OCR —un encargado externo con coste por llamada— y por
 * eso se raciona aparte (AGENTS.md §18), con contador propio por usuario: un clic repetido sobre la
 * misma revisión no le quita presupuesto a ninguna otra ruta. 10 en 15 minutos sobra para quien
 * revisa a mano y corta un bucle de clics o un script.
 */
export const revisionReintentoOcrLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('revision-ocr:'),
  handler: frenoConRastro('revision-ocr'),
  message: { error: 'Demasiados reintentos de lectura seguidos. Espera unos minutos e intenta de nuevo.' },
  store: makeStore('rl:revision-ocr:'),
});

/**
 * Reintento de lectura de número/fecha/avalúo de la factura desde el detalle de Impuestos (HU
 * #14664, AC3): vuelve a pasar el documento ya guardado por el motor de OCR, encargado externo con
 * coste por llamada (AGENTS.md §18). Contador propio por usuario, calco de
 * {@link revisionReintentoOcrLimiter}: 10 en 15 minutos.
 */
export const documentoFacturaReintentoLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('documento-factura-reintento:'),
  handler: frenoConRastro('documento-factura-reintento'),
  message: { error: 'Demasiados reintentos de lectura seguidos. Espera unos minutos e intenta de nuevo.' },
  store: makeStore('rl:documento-factura-reintento:'),
});

/**
 * Intentos de contraseña de un comprobante SOAT en PDF cifrado (Bug #14569; calco de
 * {@link soatLecturaFacturaLimiter}). La clave suele ser la cédula o el NIT del titular: sin tope,
 * la carga de factura sería un oráculo para adivinarla por fuerza bruta. 10 intentos cada 15 min
 * por usuario (decisión del humano).
 *
 * **Excepción al «va delante de multer»:** este limitador solo cuenta las peticiones que TRAEN
 * contraseña (`skip` sin `contrasena`/`contrasenas`), y esos campos viven en el cuerpo multipart,
 * que no existe hasta que multer lo procesa. Por eso se monta DESPUÉS de multer en
 * `POST /:id/factura` y `POST /facturas`. Una carga sin clave no gasta cupo.
 *
 * Llave y store propios (`soat-pdf-clave:` / `rl:soat-pdf-clave:`), como los demás.
 */
export const soatPdfContrasenaLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('soat-pdf-clave:'),
  handler: frenoConRastro('soat-pdf-clave'),
  skip: (req) => !req.body?.contrasena && !req.body?.contrasenas,
  message: { error: 'Demasiados intentos de contraseña seguidos. Espera unos minutos e intenta de nuevo.' },
  store: makeStore('rl:soat-pdf-clave:'),
});

/**
 * Modo «nombre del archivo como contraseña» de la carga de comprobantes SOAT (Bug #14569, punto 10;
 * calco de {@link soatPdfContrasenaLimiter}). Cada archivo protegido prueba hasta 3 variantes de su
 * nombre, así que el cupo es propio y no gasta el de contraseñas escritas. 60 peticiones en quince
 * minutos = 300 archivos a 5 por petición (`CARGA_MASIVA_ARCHIVOS_POR_PETICION`): dos lotes
 * completos de 150. Va DESPUÉS de multer (el flag viene en el body) y solo cuenta las peticiones que
 * lo piden: `usarNombreComoClave === 'true'` (individual) o al menos un `true` en `nombresComoClave`
 * (masiva, arreglo JSON por posición). Llave y store propios.
 */
/** ¿`nombresComoClave` (JSON) trae al menos un `true`? Mal formado = no (la ruta lo rechaza con 400). */
function pideNombreEnLote(bruto: unknown): boolean {
  if (typeof bruto !== 'string' || bruto === '') return false;
  try { const v: unknown = JSON.parse(bruto); return Array.isArray(v) && v.includes(true); } catch { return false; }
}

export const soatPdfNombreClaveLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('soat-pdf-nombre:'),
  handler: frenoConRastro('soat-pdf-nombre'),
  skip: (req) => req.body?.usarNombreComoClave !== 'true' && !pideNombreEnLote(req.body?.nombresComoClave),
  message: { error: 'Demasiados intentos de abrir PDFs protegidos con el nombre del archivo. Espera unos minutos e intenta de nuevo.' },
  store: makeStore('rl:soat-pdf-nombre:'),
});

/**
 * Carga de comprobantes universales (`POST /api/flito/comprobantes`, HU #12629 AC9; calco de
 * {@link soatLecturaFacturaLimiter}): cada petición son hasta 5 archivos que pasan por el OCR
 * (gasto externo por byte, como la lectura de factura) y el lote entero son hasta 150 archivos = 30
 * peticiones (`CARGA_MASIVA_MAX_ARCHIVOS / CARGA_MASIVA_ARCHIVOS_POR_PETICION`). 60 en quince
 * minutos son DOS lotes completos seguidos por persona: por encima de eso no se está cargando el
 * correo del día, se está vaciando una carpeta. Va DELANTE de multer: el exceso se frena antes de
 * leer el cuerpo. Llave y store propios, como los demás. Cota revisable y sin telemetría.
 */
export const comprobantesCargaLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('comprobantes-carga:'),
  handler: frenoConRastro('comprobantes-carga'),
  message: { error: 'Demasiados envíos de comprobantes seguidos. Espera unos minutos e intenta de nuevo.' },
  store: makeStore('rl:comprobantes-carga:'),
});

/** Relectura de un comprobante (Bug #15217): OCR de pago sobre cualquier pendiente, uno por petición. */
export const comprobantesReleerLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('comprobantes-releer:'),
  handler: frenoConRastro('comprobantes-releer'),
  message: { error: 'Demasiadas relecturas seguidas. Espera unos minutos e intenta de nuevo.' },
  store: makeStore('rl:comprobantes-releer:'),
});

/** Buscar trámites para un comprobante (Bug #15217): la pantalla pregunta al escribir la placa en cada fila; frena un recorrido del padrón. */
export const comprobantesTramitesLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 600,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('comprobantes-tramites:'),
  handler: frenoConRastro('comprobantes-tramites'),
  message: { error: 'Demasiadas búsquedas seguidas. Espera unos minutos e intenta de nuevo.' },
  store: makeStore('rl:comprobantes-tramites:'),
});

/**
 * Carga o reemplazo de un documento del expediente de la compañía (HU #13889, ADR-0028 §8):
 * 30 / 10 min por usuario. Cada carga son hasta 15 MB cifrados en memoria y subidos a MinIO.
 */
export const bolsasDocumentosCargaLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('bolsas-docs:'),
  handler: frenoConRastro('bolsas-docs'),
  message: { error: 'Demasiadas cargas de documentos seguidas. Espera unos minutos e intenta de nuevo.' },
  store: makeStore('rl:bolsas-docs:'),
});

/**
 * Registro masivo de viajes adicionales de logística (HU #14127, AGENTS #18): hasta 200 LT por
 * petición, cada una con su transacción. 10 / 10 min por usuario.
 */
export const viajesMasivoLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('viajes-masivo:'),
  handler: frenoConRastro('viajes-masivo'),
  message: { error: 'Demasiados registros masivos seguidos. Espera unos minutos e intenta de nuevo.' },
  store: makeStore('rl:viajes-masivo:'),
});

/**
 * Épica #14712: `POST /api/flito/envio-soportes/probar` y `/enviar` (correo saliente con adjuntos de hasta 25 MB y
 * drenaje de la cola). Comparten presupuesto: 10 / min / usuario (va detrás de `authMiddleware`; llave = `sub`).
 */
export const envioSoportesLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('envio-soportes:'),
  handler: frenoConRastro('envio-soportes'),
  message: { error: 'Demasiados envíos de soportes seguidos. Espera un minuto e intenta de nuevo.' },
  store: makeStore('rl:envio-soportes:'),
});

/**
 * Ingesta de Outlook (Épica #15147, ADR-0066). `POST /oauth/iniciar`: 10 por minuto por usuario (cada llamada deja un
 * `state` en Redis con TTL de 10 min; el tope acota esa escritura). `GET /oauth/callback`: sin sesión, por IP, 30 cada
 * 15 min — frena el sondeo de `state` y el uso del `code` como oráculo.
 */
export const outlookIniciarLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('outlook-iniciar:'),
  handler: frenoConRastro('outlook-iniciar'),
  message: { error: 'Demasiados intentos de conectar Outlook. Espera un minuto e intenta de nuevo.' },
  store: makeStore('rl:outlook-iniciar:'),
});

export const outlookCallbackLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `outlook-callback-${ipKeyGenerator(req.ip ?? '')}`,
  handler: frenoConRastro('outlook-callback'),
  message: { error: 'Demasiados intentos. Espera unos minutos.' },
  store: makeStore('rl:outlook-callback:'),
});

/**
 * `PATCH /api/users/:id/password`: 10 / 15 min / usuario autenticado (HU #13255, Feature #13254).
 *
 * La HU abre la ruta al canal externo (pantalla Perfil), y la regla 18 de AGENTS.md pide freno para
 * todo endpoint de autenticación: sin él, un token robado sirve para probar la contraseña ACTUAL sin
 * techo (el 401 de «Contraseña actual incorrecta» es un oráculo). Va DETRÁS de `authMiddleware`, así
 * que la llave es el `sub` ({@link userOrIpKey}) y no la IP: una oficina sale por una IP pública y los
 * intentos de una persona no deben dejar fuera a sus compañeros (misma decisión que el Bug #12953).
 * Cuenta todas las peticiones, no solo los fallos: diez cambios de contraseña en 15 minutos ya no es
 * un uso legítimo.
 */
export const passwordChangeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('password-change:'),
  handler: frenoConRastro('password-change'),
  message: { error: 'Demasiados intentos de cambio de contraseña. Espera unos minutos e intenta de nuevo.' },
  store: makeStore('rl:password-change:'),
});

/**
 * HU #13632 (AC9): avisos firmados de FLIT 2 (`POST /api/flito/sync/flit2/avisos`, ruta pública). Dos niveles,
 * los dos por IP real (`req.ip` con `trust proxy`; la ruta no autentica, así que la llave nunca lleva usuario)
 * y los dos ANTES de la verificación HMAC: acotan la CPU de la firma y los logs de rechazo. Stores y llaves
 * propios: no comparten cupo entre sí ni con el `apiLimiter` global, que esta ruta no pasa. Los cupos se leen
 * del entorno en cada petición.
 *
 *   1. General (`FLIT2_AVISOS_LIMITE_MIN`, por defecto 3000/min): cuenta todas las peticiones. Anti-saturación;
 *      el despachador de FLIT 2 manda hasta ~3000 avisos/min desde una sola IP en operaciones masivas.
 *   2. Fallidos (`FLIT2_AVISOS_LIMITE_FALLIDOS_MIN`, por defecto 120/min): solo cuentan las respuestas 401
 *      (firma) y 400 (cuerpo); las 200 (válidos, duplicados, otro tipo, fuente apagada) se descuentan al
 *      terminar. Excedido, el 429 sale antes de mirar la firma.
 */
export const flit2AvisosLimiter = rateLimit({
  windowMs: 60_000,
  limit: () => env.FLIT2_AVISOS_LIMITE_MIN,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('flit2-avisos:'),
  handler: frenoConRastro('flit2-avisos'),
  message: { error: 'Demasiadas solicitudes' },
  store: makeStore('rl:flit2-avisos:'),
});

/** Respuestas que consumen el cupo de fallidos (HU #13632): solo 401 y 400. */
export const esAvisoFallido = (status: number): boolean => status === 401 || status === 400;

export const flit2AvisosFallidosLimiter = rateLimit({
  windowMs: 60_000,
  limit: () => env.FLIT2_AVISOS_LIMITE_FALLIDOS_MIN,
  standardHeaders: false,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  requestWasSuccessful: (_req, res) => !esAvisoFallido(res.statusCode),
  keyGenerator: userOrIpKey('flit2-avisos-fallidos:'),
  handler: frenoConRastro('flit2-avisos-fallidos'),
  message: { error: 'Demasiadas solicitudes' },
  store: makeStore('rl:flit2-avisos-fallidos:'),
});

/**
 * HU #13684 — sondeo de novedades de Gestión Trámites (`POST /api/flito/tramites/novedades/buscar`): 6 / min por
 * usuario. El cliente pregunta cada ~50 s solo con la pestaña visible; 6 cubre varias pestañas y una
 * recarga. Va DETRÁS de `exigirFuncion` (quien no tiene la función no gasta cupo). Llave y store propios.
 * Cota revisable y sin telemetría.
 */
export const novedadesTramitesLimiter = rateLimit({
  windowMs: 60_000,
  max: 6,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('flito-tramites-novedades:'),
  handler: frenoConRastro('flito-tramites-novedades'),
  message: { error: 'Demasiadas consultas de novedades. Espera un minuto.' },
  store: makeStore('rl:flito-tramites-novedades:'),
});

/**
 * Bug #15126 — carga MANUAL de contingencia de SOAT / impuesto desde un trámite
 * (`POST /api/flito/tramites/:id/soat-manual` y `/:id/impuesto-manual`). Cada petición gasta una lectura OCR y mueve
 * dinero (descuenta la bolsa), así que lleva su propio cupo: 30 cada 10 minutos por usuario. Va DETRÁS de
 * `exigirFuncion` (quien no tiene la función no gasta cupo). Llave y store propios.
 */
export const registroManualTramiteLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('flito-tramites-registro-manual:'),
  handler: frenoConRastro('flito-tramites-registro-manual'),
  message: { error: 'Demasiados registros manuales seguidos. Espera unos minutos e intenta de nuevo.' },
  store: makeStore('rl:flito-tramites-registro-manual:'),
});

/**
 * HU #13836 (Feature #13834) — consultas de gestión de Dr. Flit (`POST /api/flito/<modulo>/buscar`): 40 / min
 * por usuario, UNA bolsa compartida por los cuatro módulos (una consulta completa son hasta 4 POST, así que
 * 40 ≈ 10 consultas por minuto). Va DETRÁS de `exigirFuncion` (quien no tiene la función no gasta cupo).
 * No comparte bolsa con `drflit-casos` ni con el cupo de IA. Cota revisable y sin telemetría (decisión
 * humana Q4 del diseño). `frenoConRastro` registra la ruta, nunca el body con el valor buscado.
 */
export const drFlitGestionLimiter = rateLimit({
  windowMs: 60_000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('drflit-gestion:'),
  handler: frenoConRastro('drflit-gestion'),
  message: { error: 'Hizo muchas consultas seguidas; intente en un momento' },
  store: makeStore('rl:drflit-gestion:'),
});

/**
 * HU #13856 (Feature #13696, IA-4) — ráfaga del chat con IA de Dr. Flit (`POST /api/flito/dr-flit/chat`):
 * 10 / min por usuario. Va PRIMERO en la cadena del chat (antes de Zod y del cupo): es un freno de ráfaga,
 * no el control de costo (ese es el cupo diario en PostgreSQL, `dr-flit-ia.cupo.ts`). Bolsa propia: no
 * comparte con `drflit-casos` ni con `drflit-gestion`. `frenoConRastro` no registra el cuerpo (el mensaje).
 */
export const drflitChatLimiter = rateLimit({
  windowMs: 60_000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('drflit-chat:'),
  handler: frenoConRastro('drflit-chat'),
  message: { error: 'Envió muchos mensajes seguidos. Espere un momento e intente de nuevo.', codigo: 'demasiados-mensajes' },
  store: makeStore('rl:drflit-chat:'),
});

/**
 * HU #14142 — `POST /api/flito/logistica/consultar-vehiculo` (consulta por placa = PII): 20 / min por usuario
 * para que un mensajero no enumere placas. Va DETRÁS de `exigirFuncion`. Llave y store propios.
 */
export const consultarVehiculoLimiter = rateLimit({
  windowMs: 60_000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('flito-log-consultar-vehiculo:'),
  handler: frenoConRastro('flito-log-consultar-vehiculo'),
  message: { error: 'Demasiadas consultas. Espera un minuto.' },
  store: makeStore('rl:flito-log-consultar-vehiculo:'),
});

/**
 * Épica #14590 — Torre de Control. Tres bolsas propias, todas DETRÁS de `exigirFuncion` (quien no tiene la función
 * no gasta presupuesto) y con `frenoConRastro`, que no registra el cuerpo (filtros y placa):
 *   · consultar métricas (`POST /api/flito/torre/metricas/consultar`): 60 / min por usuario — los tableros piden varias.
 *   · exportar (`POST …/metricas/exportar`): 10 / 15 min por usuario — hasta 50.000 filas por archivo.
 *   · buscar una placa (`POST …/placa/buscar`, cuasi-PII): 30 / min por usuario, para que no se enumeren placas.
 *   · sugerencias de placa (`POST …/placa/sugerencias`, cuasi-PII, ADR-0044 D4): 60 / min por usuario, bolsa aparte
 *     de la ficha para que escribir (con debounce) no agote `placa/buscar`.
 */
export const torreConsultaLimiter = rateLimit({
  windowMs: 60_000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('flito-torre-consulta:'),
  handler: frenoConRastro('flito-torre-consulta'),
  message: { error: 'Demasiadas consultas seguidas. Espera un minuto.' },
  store: makeStore('rl:flito-torre-consulta:'),
});

export const torreExportLimiter = rateLimit({
  windowMs: 15 * 60_000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('flito-torre-export:'),
  handler: frenoConRastro('flito-torre-export'),
  message: { error: 'Demasiadas exportaciones seguidas. Espera unos minutos.' },
  store: makeStore('rl:flito-torre-export:'),
});

export const torrePlacaLimiter = rateLimit({
  windowMs: 60_000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('flito-torre-placa:'),
  handler: frenoConRastro('flito-torre-placa'),
  message: { error: 'Demasiadas búsquedas seguidas. Espera un minuto.' },
  store: makeStore('rl:flito-torre-placa:'),
});

export const torrePlacaSugerirLimiter = rateLimit({
  windowMs: 60_000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('flito-torre-placa-sugerir:'),
  handler: frenoConRastro('flito-torre-placa-sugerir'),
  message: { error: 'Demasiadas búsquedas seguidas. Espera un minuto.' },
  store: makeStore('rl:flito-torre-placa-sugerir:'),
});

/**
 * Épica #14782 (ADR-0057) — previsualizar y generar lotes «entregado» para FLIT 2 (`POST /api/flito/lotes/previsualizar`
 * y `POST /api/flito/lotes`): 20 / min por usuario, una bolsa para ambas. La generación toma un candado global y puede
 * recorrer todo el filtro de la bandeja. Va DETRÁS de `exigirFuncion`. Cota revisable y sin telemetría.
 */
export const lotesEntregaLimiter = rateLimit({
  windowMs: 60_000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('flito-lotes-entrega:'),
  handler: frenoConRastro('flito-lotes-entrega'),
  message: { error: 'Demasiadas solicitudes de lotes seguidas. Espera un minuto.' },
  store: makeStore('rl:flito-lotes-entrega:'),
});

/**
 * Épica #14682 (ADR-0058, diseño §5.2 y §7) — torre de control PÚBLICA del cliente (`/api/public/torre-cliente`), sin
 * login: la llave es la IP normalizada (IPv6 /64), no hay usuario. Store Redis compartido entre instancias y rastro de
 * cada 429 (`frenoConRastro`, sin el body: el token viaja ahí). Límites del diseño: consultar 30/min, detalle 20/min
 * (más estricto: proyecta placas) y exportar 15 / 15 min (B3; era 5 hasta el ajuste del ZIP del 2026-12-17). Cota revisable con `security-agent`.
 */
const llavePublica = (prefijo: string) => (req: Request): string => `${prefijo}${ipKeyGenerator(req.ip ?? '')}`;
const MENSAJE_TORRE_CLIENTE = { error: 'Hizo muchas consultas seguidas. Espere un minuto e intente de nuevo.' };

export const torreClienteConsultaLimiter = rateLimit({
  windowMs: 60_000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: llavePublica('torre-cliente-consulta:'),
  handler: frenoConRastro('torre-cliente-consulta'),
  message: MENSAJE_TORRE_CLIENTE,
  store: makeStore('rl:torre-cliente-consulta:'),
});

export const torreClienteDetalleLimiter = rateLimit({
  windowMs: 60_000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: llavePublica('torre-cliente-detalle:'),
  handler: frenoConRastro('torre-cliente-detalle'),
  message: MENSAJE_TORRE_CLIENTE,
  store: makeStore('rl:torre-cliente-detalle:'),
});

/**
 * B3: lo montan `/exportar`, `/detalle/exportar` y el ZIP de «Mis trámites» (`/tramites/soportes/zip`). 15 cada 15 min por
 * IP (era 5; ajuste del 2026-12-17 de la Épica #14682: el ZIP es un archivo por soporte y el cliente descarga por lotes).
 */
export const torreClienteExportLimiter = rateLimit({
  windowMs: 15 * 60_000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: llavePublica('torre-cliente-export:'),
  handler: frenoConRastro('torre-cliente-export'),
  message: { error: 'Hizo muchas descargas seguidas. Espere unos minutos e intente de nuevo.' },
  store: makeStore('rl:torre-cliente-export:'),
});

/**
 * Épica #14682 (ADR-0058 D14): descarga individual de un soporte desde «Mis trámites» (`/tramites/soporte`).
 * 60 cada 15 min por IP: es egreso binario y va aparte para no consumir el cupo de navegación ni el de exportes.
 */
export const torreClienteSoporteLimiter = rateLimit({
  windowMs: 15 * 60_000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: llavePublica('torre-cliente-soporte:'),
  handler: frenoConRastro('torre-cliente-soporte'),
  message: { error: 'Hizo muchas descargas seguidas. Espere unos minutos e intente de nuevo.' },
  store: makeStore('rl:torre-cliente-soporte:'),
});

/** Aplicar / descartar comprobantes en masivo (Bug #15068): hasta 100 por operación, secuenciales; cota por usuario. */
export const comprobantesMasivoLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('comprobantes-masivo:'),
  handler: frenoConRastro('comprobantes-masivo'),
});

/**
 * Catálogo de Drives de secretarías (Épica #15149, ADR-0067). `probar` pega contra el proveedor (Google/Graph) y `procesar`
 * dispara OCR de pago: ambos con tope por usuario. `probar`: 20 por minuto. `procesar`: 30 por 15 minutos. `archivos/buscar`
 * (D14) lista hasta 2000 elementos del proveedor por llamada y se llama en cada clic de navegación, página, filtro o búsqueda:
 * 60 por minuto por usuario (1/s sostenido, holgado para navegar a mano) acota la cuota de Google/Graph que comparte con el cron.
 */
export const drivesProbarLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('drives-probar:'),
  handler: frenoConRastro('drives-probar'),
  message: { error: 'Demasiadas pruebas de acceso. Espera un minuto e intenta de nuevo.' },
  store: makeStore('rl:drives-probar:'),
});

export const drivesBuscarLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('drives-buscar:'),
  handler: frenoConRastro('drives-buscar'),
  message: { error: 'Demasiadas consultas a la carpeta. Espera un minuto e intenta de nuevo.' },
  store: makeStore('rl:drives-buscar:'),
});

export const drivesProcesarLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('drives-procesar:'),
  handler: frenoConRastro('drives-procesar'),
  message: { error: 'Demasiados procesamientos manuales. Espera unos minutos e intenta de nuevo.' },
  store: makeStore('rl:drives-procesar:'),
});

/**
 * Renovación sesión OneDrive SITTI (Épica #15156, ADR-0067): `POST …/drive/sesion/iniciar`.
 * 5 / 15 min por usuario — un job abre Chromium en el sidecar;
 * el tope evita abusar del display compartido (replicas=1) sin bloquear a compañeros (llave = sub).
 */
export const sittiSesionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('sitti-sesion:'),
  handler: frenoConRastro('sitti-sesion'),
  message: { error: 'Demasiados intentos de renovar el acceso. Espere unos minutos e intente de nuevo.' },
  store: makeStore('rl:sitti-sesion:'),
});

/** `POST …/drive/sesion/cancelar`: cupo propio, para poder soltar la sesión con el de iniciar agotado. */
export const sittiCancelarLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('sitti-cancelar:'),
  handler: frenoConRastro('sitti-cancelar'),
  message: { error: 'Demasiadas cancelaciones. Espere unos minutos e intente de nuevo.' },
  store: makeStore('rl:sitti-cancelar:'),
});

/**
 * «Procesar todo» del Drive de derechos (Épica #15156): `POST …/drive/lote` lanza OCR de pago sobre
 * todos los consolidados pendientes. Ya hay un solo lote a la vez; esto frena el martilleo. 5 / 15 min
 * por usuario.
 */
export const derechosLoteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: userOrIpKey('derechos-lote:'),
  handler: frenoConRastro('derechos-lote'),
  message: { error: 'Lanzó «Procesar todo» muchas veces seguidas. Espere unos minutos e intente de nuevo.' },
  store: makeStore('rl:derechos-lote:'),
});

/**
 * Épica #15202 (§9.2): el enlace del asignado, por IP y por minuto. Cuentan todo pedido bien formado, sirva o no su token: aquí no hay
 * sesión y el límite es también el freno a quien prueba tokens. Sin `skipFailedRequests`: cortar la conexión devolvería el cupo.
 */
const limiteEnlaceTicket = (que: string, max: number) => rateLimit({
  windowMs: 60 * 1000,
  max,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: llavePublica(`tickets-enlace-${que}:`),
  handler: frenoConRastro(`tickets-enlace-${que}`),
  message: { error: 'Demasiadas solicitudes. Espere un momento e intente de nuevo.', codigo: 'limite_superado' },
  store: makeStore(`rl:tickets-enlace-${que}:`),
});
export const ticketsEnlaceConsultarLimiter = limiteEnlaceTicket('consultar', 30);
export const ticketsEnlaceResponderLimiter = limiteEnlaceTicket('responder', 5);
export const ticketsEnlaceAdjuntarLimiter = limiteEnlaceTicket('adjuntar', 5);
export const ticketsEnlaceDescargarLimiter = limiteEnlaceTicket('descargar', 20);
export const ticketsEnlaceRenovarLimiter = limiteEnlaceTicket('renovar', 5);
