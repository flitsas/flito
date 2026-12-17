# Diseño — Torre de control por cliente con enlace sin login

- **Épica:** #14682 «[Clientes] Torre de control por cliente con enlace sin login». Sin Features ni HUs: se trabaja sobre la Épica en **3 bloques de PR en serie** (ramas `EPICA/14682-davidchica-<desc>`, títulos `EPICA 14682: …`). B1 sale de `EPICA/14682-davidchica-torre-cliente-enlace`.
- **Modo:** full. **ADR:** `docs/adr/ADR-0058-flito-torre-cliente-enlace-publico.md` (Propuesto).
- **Fecha:** 2026-12-09. Autor: architecture-agent. No incluye código de producción.
- **Paso 0:** directo a DEV (decidido por David).
- **Módulos con los que habla:** módulo **nuevo `flito-torre-cliente`** (FLITO). **Reusa** el motor de la Torre interna `flito-torre` (Épica #14590, ADR-0043/0044/0047) y `flito-jerarquia` (ADR-0054), ambos FLITO. **Lee** la tabla legacy `clients` sin modificarla. En web toca el módulo legacy «Clientes y proveedores» (`pages/Clients.tsx`, `components/clientes/ServiciosCliente.tsx`), sin unificar nada con él.
- **Autorización:** admin por **función** (`exigirFuncion`), no `requireRole` literal. El rol `operaciones` no existe (CF-12): «Operaciones» = `admin`.

---

## 1. Contexto

Cada cliente (= compañía, fila de `clients`) tiene una torre de control **pública**. Se abre con un **enlace fijo sin login** y muestra solo la operación de ese cliente. El visitante elige tema claro u oscuro (arranca en oscuro) y puede descargar Excel. Un admin activa o inactiva la torre y copia el enlace desde la ficha del cliente (`ModalCliente`).

**Reglas de la Épica:**

| RN | Regla |
|---|---|
| RN-1 | Máximo un enlace por cliente, y siempre el mismo. |
| RN-2 | Con la torre inactiva, el enlace muestra «torre inactiva» y ninguna cifra. |
| RN-3 | Con la torre activa, solo se ven los trámites y las cifras de ese cliente. |
| RN-4 | No pide login. |
| RN-5 | Cambiar el tema no cambia ninguna configuración. |
| RN-7 | Solo aparecen los gestores de ese cliente. |
| RN-9 | El Excel usa los mismos filtros y el mismo alcance que la pantalla. |
| RN-10 | Sin trámites, la vista queda vacía con «Sin datos para este cliente». |
| RN-11 | Si algo falla, se muestra el motivo y nunca un total inventado. |
| RN-12 | Inactivar no borra el enlace. |

**Decisiones de David, cerradas:**
- **Concesión:** el enlace de una cabeza incluye a sus hijas. Una hija ve solo lo suyo.
- **Periodo:** rango libre desde/hasta, con tope de 24 meses; por defecto, el mes en curso en Bogotá. Además hay una columna «Hoy» aparte. El Excel usa el mismo rango.
- **Enlace:** es fijo e inactivar no lo borra. El admin puede **regenerarlo**: el viejo pasa a dar 404 y la acción queda en `audit()`. El token se puede mostrar siempre, así que se guarda cifrado más su hash.
- **Gestor:** solo `nombre_gestor`. Nunca `correo_gestor`.
- **Fuera:** el canal y el dinero. No se muestra ningún valor en pesos.
- **Excel:** una hoja por tabla, más una hoja de detalle por trámite con placa. La placa es cuasi-PII y va a `pii_access_log`.

**Requisito añadido el 2026-12-09:** toda cifra lleva a su detalle («no solo el dato, poder ver cuáles»). Esto incluye cada alerta, KPI, fila de tabla, paso del embudo, tramo de antigüedad, barra de tendencia y cifra de servicios. El detalle usa **el mismo SQL** que el total (ADR-0047). Ese corte también se puede descargar en Excel.

### Lo que dice el código hoy (verificado)

| Hecho | Dónde |
|---|---|
| `AlcanceResuelto` admite **una** compañía por variante: `{ enlace: 'compania'; companiaId: number \| null }`. No hay variante de lista | `apps/api/src/shared/middleware/frontera-enlace.ts:52-57` |
| `condicionPorCompania` es la única condición de compañía del motor. Ante un enlace desconocido devuelve `sql\`false\`` (falla cerrado) | `apps/api/src/shared/alcance-filas.ts:22-26` |
| RN-TOR-F1: `condicionesTorre()` **siempre** aplica `condicionPorCompania(dims.compania, alcance)`, aunque el bloque ignore filtros de la barra. Lo mismo hacen `condicionesCompania`, `conjuntos.ts:165`, `opciones`, `placa` y `contarSinGestion` (`flito-tablero.service.ts:141`) | `flito-torre.filtro.ts:183-211` |
| Los conjuntos de productos arman la base con `ignorar: filtrosIgnorados`. El filtro de la barra puede saltarse, pero el alcance no | `flito-torre.conjuntos-productos.ts:38-40` |
| ADR-0047: cifra y detalle salen del mismo `FragmentoDetalle`. `contarConjuntos`, `totalFragmento` y `listarFragmento` (con lista explícita de columnas) están exportados. `condSegmento` y `aFilas` **no** lo están | `flito-torre.conjuntos.ts:59,302,358,387,400,247` y `flito-torre.detalle.service.ts:157` |
| `consultarDetalle(c, acc)` exige las funciones `torre.*` de origen del usuario (`AccesoDetalle.funciones`), y `resolver()` es privado. No sirve tal cual para un visitante anónimo | `flito-torre.detalle.service.ts:57-66,83,194` |
| Ya existen como conjuntos: `borrador_abandonado`, `estancado_ot`, `soat_sin_gestion`, `impuesto_sin_gestion`, `en_curso`, `inventario_estado`, `tramites_creados`, `radicados_cohorte` (= pasó por «Entregado» o «Enviado a OT»), `aprobados_cohorte`, `rechazados_cohorte`, `soportes_faltantes`, `soat_por_estado`, `soat_por_vencer`, `soat_vigencia_no_verificada`, `soat_pagados_periodo`, `impuestos_por_estado`, `impuestos_con_diferencia`, `impuestos_direccion_pendiente`, `derechos_pagados_periodo` y `derechos_sin_soporte` | `packages/shared-types/src/flito-torre-detalle.ts:185-320`, `flito-torre-productos.ts:29-127` |
| Patrón de portal público: token `randomBytes(24).base64url`, lookup por SHA-256 hex, 404 genérico. El token va **en el path** y nginx lo enmascara en el access log (G8) | `modules/tramites/portal.ts:39,60`, `apps/web/nginx.conf.template:22`, `__tests__/services/nginx-template-pii.test.ts:45` |
| Hay cifrado AES-256-GCM genérico para secretos: `encryptSecret`/`decryptSecret`, con AAD `table\|column\|empresaNit\|aadNonce\|keyVersion` y llave `RNDC_ENC_KEY` (obligatoria en producción). Hoy solo lo usa `rndc_credenciales` (columnas `*_cipher`, `*_iv`, `*_auth_tag`, `aad_nonce`, `key_version`) | `apps/api/src/shared/utils/crypto.ts:61-104`, `db/schema/rndc.ts:259-273` |
| `pii_access_log.user_id` es nullable. `logPiiAccess` usa `req.user?.sub ?? null` | `db/schema/nucleo.ts:310`, `shared/pii-audit.ts:125` |
| Hay una lista centinela de prefijos públicos sin frontera | `__tests__/services/frontera-enlace.centinela.test.ts:55` |
| El cliente HTTP web `lib/api.ts` mete Bearer y hace `endSession` en 401. Las páginas públicas actuales hacen `fetch` suelto: es deuda, no se copia | `apps/web/src/pages/PublicTramitePortal.tsx:50` |
| El tema se guarda en `localStorage['flit-tema']` y se aplica con `data-theme` en `<html>` | `apps/web/src/lib/theme.tsx:7,52` |
| `docs/ux/flito-torre-control.md:22` dice «No es el canal Cliente». La Torre interna lo sigue siendo; la excepción la acota el ADR-0058 | — |

---

## 2. Alternativas

### (a) Dónde vive el token

**A1 — Tabla nueva `flito_torre_cliente_enlaces`, una fila por cliente (recomendada)**
- **Pros:** RN-1 por `UNIQUE (cliente_id)`. El secreto queda fuera de `clients`, que es la tabla más ancha del repo y se lee entera con `select()` en muchos sitios: así un listado de clientes no lo puede filtrar por accidente. Lleva su propia auditoría de quién creó o regeneró. Copia la forma de `rndc_credenciales`.
- **Contras:** una tabla y un JOIN más.
- **Esfuerzo:** S.
- **Riesgos:** bajos. La FK a `clients` no borra en cascada (los clientes se borran de forma lógica); el lookup público exige `clients.deleted_at IS NULL`.

**A2 — Columnas en `clients` (`torre_activa`, `torre_token_*`)**
- **Pros:** sin tabla nueva.
- **Contras:** `db.select().from(clients)` y `PATCH /api/clients/:id` / `flito-parametrizacion` devuelven filas completas, así que el cifrado y el hash del token entrarían en payloads legacy. Habría que revisar cada proyección. Además mezcla un concepto FLITO con la tabla legacy.
- **Esfuerzo:** S en esquema, M o L en blindaje.
- **Riesgos:** **altos**. Una fuga de token es una fuga de datos de cliente.

**A3 — Solo hash, como el portal**
- **Pros:** no hay nada que descifrar.
- **Contras:** no se puede volver a mostrar ni copiar el enlace. Contradice la decisión de David.
- **Descartada.**

### (b) Cómo se sirve la vista pública

**B1 — Un endpoint agregado «tablero-cliente», más uno de detalle y uno de exportación (recomendada)**
- **Pros:** el DTO es una **lista blanca propia**: nada del DTO interno pasa solo. Un único lookup de token por carga. Un rate-limit por tipo de operación. RN-11 se resuelve **por bloque** (sobre propio `ok | error`) sin inventar totales.
- **Contras:** un servicio de composición nuevo.
- **Esfuerzo:** M.
- **Riesgos:** que ese servicio calcule cifras con SQL propio y descuadre con el detalle. Mitigación: **toda cifra sale de un `FragmentoDetalle`** (§5) y hay un test de paridad.

**B2 — Reusar los endpoints internos `/api/flito/torre/tableros/*` con un adaptador que convierta el token en un `req.user` sintético**
- **Pros:** cero cálculo nuevo.
- **Contras:** los DTO internos llevan dinero (que solo se anula con un flag), `destino` a conjuntos internos, nombres de funcionarios de FLIT (`porFuncionario` = `users.name`), frentes y hallazgos. Cualquier campo nuevo de la Torre interna saldría solo al público. Además fabricar una sesión rompe `exigirFuncion` y la auditoría.
- **Esfuerzo:** S.
- **Riesgos:** **altos** (fuga por evolución del contrato interno).
- **Descartada.**

**B3 — Un endpoint público por bloque (alertas, KPIs, tablas…)**
- **Pros:** carga y fallo independientes.
- **Contras:** entre 8 y 10 lookups de token y rate-limits por visita, más superficie pública y más rutas en el inventario.
- **Esfuerzo:** M.
- **Riesgos:** medios (superficie). El fallo por bloque ya lo cubre B1.

### (c) Alcance cabeza + hijas

**C1 — Nueva variante de `AlcanceResuelto`: `{ enlace: 'publico_companias'; companiaIds: readonly number[] }` (recomendada)**
- **Pros:** todo el motor ya pasa por `condicionPorCompania`, que pasaría a devolver `inArray(col, companiaIds)` (lista vacía → `false`). RN-TOR-F1 la aplica **siempre**, aunque un conjunto ignore filtros de barra. Los demás helpers (`condicionPorOrganismos`, `condicionPorProveedor`, `esPropio`, `companiaDeAlcance`) ya fallan cerrado ante una variante desconocida. Las medianas, el p90 y los porcentajes se calculan en una sola consulta.
- **Contras:** toca un tipo transversal: 27 archivos importan `AlcanceResuelto` y unos 24 leen `.enlace`. `tsc` señala los `switch` exhaustivos.
- **Esfuerzo:** S o M.
- **Riesgos:** medios, controlados:
  1. Solo `flito-torre-cliente` construye la variante; `alcanceDe(req)` y `guardiaFrontera` **nunca** la devuelven. Lo prueba la centinela.
  2. `esProyeccionCliente` la trata como cliente (sin nombres de funcionarios FLIT).
  3. El `backend-agent` lista los sitios de `.enlace` que alcanzan los conjuntos que usa la vista pública.

**C2 — `alcance: { enlace: 'ninguno' }` con `filtro.companiaIds` forzado en el servidor**
- **Pros:** no toca ningún tipo.
- **Contras:** `ninguno` significa «ve todo». Si un conjunto, ahora o en el futuro, declara `companiaIds` en `filtrosIgnorados` (`ignorar`), muestra **todas** las compañías: **falla abierto**. Hoy ninguno lo declara, pero nada lo impide.
- **Esfuerzo:** S.
- **Riesgos:** **altos**.
- **Descartada.**

**C3 — Una consulta por compañía y sumar en TypeScript**
- **Contras:** la mediana y el p90 no son aditivos. Son N veces las consultas, y el detalle tendría que unir listas paginadas.
- **Esfuerzo:** M.
- **Descartada.**

---

## 3. Decisión

**A1 + B1 + C1.** El motor de la Torre interna se reutiliza **por piezas**: `FragmentoDetalle`, `contarConjuntos`, `totalFragmento`, `listarFragmento`, `condicionesTorre` y la caché. Sus DTO de tablero **no** se reutilizan. Se reúsa lo que garantiza el alcance y la paridad cifra↔detalle. Se descarta lo que arrastra contrato interno (dinero, funcionarios, destinos, frentes).

Además:
- **Token fuera de las URL que viajan al servidor (AGENTS §14 prohíbe tokens en URL de páginas web y en logs de access):**
  - El enlace web lleva el token en el **fragmento**: `${PUBLIC_URL}/torre-cliente#<token>`. El fragmento no se envía al servidor, no queda en logs de nginx ni de Express y no viaja en `Referer`.
  - La API lo recibe en el **body** (`POST`).
  - Así no hace falta enmascararlo en nginx. Es una mejora sobre el precedente `/tramite/portal/:token`, que sí lo lleva en el path. Si `security-agent` prefiere el path (`/api/public/torre-cliente/:token/…`, como pidió el coordinador), hay que añadir la máscara G8 en `nginx.conf.template` y en su test, y un `redact` del path en pino. La forma del body no cambia.
- **Cifrado del token:** se reutiliza `encryptSecret`/`decryptSecret` (AES-256-GCM, llave `RNDC_ENC_KEY`, que ya existe en los tres ambientes). La AAD es `flito_torre_cliente_enlaces|token|cliente:<id>|<aadNonce>`. No se crea una variable de entorno nueva (eso pediría un sealed-secret en `flit-gitops` ×3). Lo que queda por decidir está en §12.
- **Detalle universal público:** hay un catálogo de **orígenes públicos** en lista blanca (§5.2). Cada clave pública apunta a un conjunto o métrica del motor, más los cortes admitidos y las columnas públicas. No hay SQL dinámico: las claves y dimensiones se validan con `z.enum`.

---

## 4. Diagramas de secuencia

### 4.1 Consulta pública (tablero) y detalle

```mermaid
sequenceDiagram
  autonumber
  actor V as Visitante (sin login)
  participant W as Web /torre-cliente#token<br/>(PublicTorreCliente)
  participant L as lib/torreClientePublica.ts
  participant A as API /api/public/torre-cliente
  participant S as flito-torre-cliente<br/>(enlace + tablero + detalle)
  participant J as flito-jerarquia<br/>companiasDeConcesion()
  participant M as Motor flito-torre<br/>(fragmentos, contarConjuntos, caché)
  participant DB as PostgreSQL / Redis

  V->>W: abre el enlace (el fragmento no sale del navegador)
  W->>L: consultar({ token, desde?, hasta? })
  L->>A: POST /consultar (body), sin Bearer
  A->>A: torreClienteConsultaLimiter (IP) · Zod .strict()
  A->>S: resolverEnlace(sha256(token))
  S->>DB: SELECT enlace JOIN clients (deleted_at IS NULL)
  alt token desconocido / regenerado / cliente borrado
    A-->>L: 404 { error: 'Enlace no válido' }
  else enlace inactivo (o cliente desactivado)
    A-->>L: 200 { estado: 'inactiva', cliente: { nombre } }
  else activo
    S->>J: companiasDeConcesion(clienteId)
    J->>DB: cabeza CONCESION → [cabeza, hijas vinculadas vigentes]; si no → [id]
    S->>M: ctx = { filtro:{rango}, alcance:{enlace:'publico_companias', companiaIds}, dinero:false }
    M->>DB: conCacheTablero('cliente', ctx) → contarConjuntos / contarPorDimension (un fragmento por cifra)
    M-->>S: bloques (cada uno ok | error)
    A-->>L: 200 { estado:'activa'|'sin_datos', … } · no-store · noindex
  end
  V->>W: clic en una cifra
  W->>L: detalle({ token, origen, corte?, hoy?, desde, hasta, pagina, tamano, placa? })
  L->>A: POST /detalle
  A->>A: torreClienteDetalleLimiter · lista blanca origen/dimensión
  A->>S: mismo enlace + alcance → fragmentoConjunto(origen interno, ctx, segmentos)
  S->>DB: totalFragmento + listarFragmento(columnas públicas)
  S->>DB: logPiiAccessOrThrow (actor «enlace público», cliente, origen, filas)
  A-->>L: 200 { total, filas, columnas, … }
```

### 4.2 Administración del enlace

```mermaid
sequenceDiagram
  autonumber
  actor Ad as Admin
  participant W as ModalCliente · pestaña «Torre del cliente»
  participant A as API /api/flito/torre-cliente (auth + exigirFuncion)
  participant S as flito-torre-cliente.enlace.service
  participant DB as PostgreSQL

  Ad->>W: abre la ficha del cliente
  W->>A: GET /companias/:clienteId/enlace
  A->>S: obtener → descifra el token → url
  A-->>W: { existe, activa, url|null, … }
  Ad->>W: Activar / Inactivar
  W->>A: PUT /companias/:clienteId/enlace { activa }
  A->>S: si no existe → crea token (cifrado + hash); si existe → solo cambia activa (RN-12)
  S->>DB: INSERT … ON CONFLICT (cliente_id) / UPDATE · audit()
  Ad->>W: Regenerar (con confirmación)
  W->>A: POST /companias/:clienteId/enlace/regenerar
  A->>S: nuevo token + nuevo aad_nonce; el viejo deja de existir (404)
  S->>DB: UPDATE · audit() sin el token
```

---

## 5. Contrato

### 5.1 Endpoints de administración: `/api/flito/torre-cliente` (montaje sin `conAlcance`, cerrado a todo enlace)

Todas las rutas llevan `authMiddleware` y `exigirFuncion('clients.torre_cliente.gestionar')`, y responden `Cache-Control: no-store`. `:clienteId` es un entero de `clients.id` (id opaco, no es PII: puede ir en el path).

| Método y ruta | Body | Respuesta | Errores |
|---|---|---|---|
| `GET /companias/:clienteId/enlace` | — | `EnlaceTorreClienteDto` | 404 si el cliente no existe o está borrado |
| `PUT /companias/:clienteId/enlace` | `{ activa: boolean }` (`.strict()`) | `EnlaceTorreClienteDto` | 400 si los datos son inválidos · 404 si no hay cliente |
| `POST /companias/:clienteId/enlace/regenerar` | `{}` | `EnlaceTorreClienteDto` (url nueva) | 404 si no hay cliente · 409 `ENLACE_INEXISTENTE` si nunca se activó |

- El **primer `PUT {activa:true}`** crea el enlace (lazy). Un `PUT {activa:false}` sobre un cliente sin enlace es idempotente: devuelve `existe:false` y no crea nada.
- `audit()` en cada mutación: `torre_cliente.enlace.crear | activar | inactivar | regenerar`, con `{ clienteId, enlaceId }`. **Nunca** el token, ni su hash, ni la url.
- `GET` no audita (no es PII del titular). La url viaja solo en la respuesta.

```ts
// packages/shared-types/src/flito-torre-cliente.ts — admin
export interface EnlaceTorreClienteDto {
  clienteId: number;
  existe: boolean;
  activa: boolean;
  /** `${PUBLIC_URL}/torre-cliente#<token>`; null si no existe. */
  url: string | null;
  creadoEn: string | null;
  actualizadoEn: string | null;
  regeneradoEn: string | null;
  /** Informativo para el admin: la cabeza incluye a sus hijas (ADR-0054). */
  alcance: { esCabeza: boolean; companias: number };
}
```

### 5.2 Endpoints públicos: `/api/public/torre-cliente` (sin auth, endpoint público explícito de la Épica, comentado en el código)

Las tres rutas comparten estas reglas:
- Cabeceras: `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`.
- `token` en el body, validado con `z.string().regex(/^[A-Za-z0-9_-]{43}$/)` (32 bytes en base64url).
- Un token mal formado, desconocido o regenerado, o un cliente borrado → **404 `{ error: 'Enlace no válido' }`**. Siempre el mismo cuerpo, sin oráculo.
- Torre inactiva:
  - En `/consultar` → **200 `{ estado: 'inactiva' }`** (RN-2: sin cifras).
  - En `/detalle` y `/exportar*` → **404 genérico** (pedido del coordinador: no se distingue inactiva de inexistente fuera de la vista).
- Rango: `desde`/`hasta` `YYYY-MM-DD`, ambos opcionales. Por defecto, el mes en curso de Bogotá. `hasta` se recorta a hoy. `desde ≤ hasta`. El tope `exigirTopesRango` da 24 meses; si se supera, **400 `RANGO_EXCEDIDO`** con el mensaje del motor.
- Logs: ninguna ruta ni servicio registra el body. El logger usa `enlaceId` (uuid), nunca el token.

| Método y ruta | Limitador (nuevo, por IP, store Redis) | Body | Respuesta |
|---|---|---|---|
| `POST /consultar` | `torreClienteConsultaLimiter` 30/min | `ConsultaTorreClienteBody` | `RespuestaTorreCliente` |
| `POST /detalle` | `torreClienteDetalleLimiter` 20/min (más estricto) | `DetalleTorreClienteBody` | `ResultadoDetalleTorreCliente` |
| `POST /exportar` (B3) | `torreClienteExportLimiter` 15/15 min | `ConsultaTorreClienteBody` | `.xlsx` (libro completo) |
| `POST /detalle/exportar` (B3) | `torreClienteExportLimiter` | `DetalleTorreClienteBody` sin `pagina`/`tamano` | `.xlsx` del corte (reusa `exportarDetalle`) |

**Errores:**
- Si un bloque falla (timeout de `enTorre` a 15 s, o error de Postgres), su sobre va `{ estado: 'error', motivo }` y los demás siguen (RN-11).
- Si falla el lookup o fallan **todos** los bloques → **503 `{ error: 'La torre no está disponible en este momento. Intente más tarde.', motivo: 'no_disponible' }`**.
- Detalle con más filas que `FILAS_DETALLE_EXPORTAR_MAX` → **422** (igual que la Torre interna).

**`sin_datos` (RN-10):** la concesión no tiene **ningún** trámite, SOAT, impuesto ni derecho de tránsito, sin mirar el rango (una consulta `EXISTS` por tabla con el alcance). Si tiene datos pero ninguno en el rango, el estado es `activa` y cada bloque muestra su vacío («Sin datos en el periodo»).

```ts
// packages/shared-types/src/flito-torre-cliente.ts — público
export interface RangoTorreClienteBody { desde?: string; hasta?: string }
export interface ConsultaTorreClienteBody extends RangoTorreClienteBody { token: string }

/** Lista blanca de orígenes del detalle público (§5.3). */
export const ORIGENES_TORRE_CLIENTE = [
  'alerta_borrador_abandonado', 'alerta_sin_respuesta_organismo', 'alerta_soat_por_vencer',
  'alerta_soat_sin_gestion', 'alerta_impuesto_sin_gestion', 'alerta_aprobado_sin_soporte', 'alerta_retenido',
  'creados', 'aprobados', 'aprobados_de_creados', 'rechazados_de_creados', 'radicados_de_creados', 'entregados_de_creados',
  'en_curso',
  'soat_pagados', 'soat_vigencia', 'soat_por_vencer', 'impuestos_por_estado', 'impuestos_con_diferencia',
  'impuestos_direccion_pendiente', 'derechos_pagados', 'derechos_sin_soporte', 'derechos_con_soporte',
] as const;
export type OrigenTorreCliente = (typeof ORIGENES_TORRE_CLIENTE)[number];

export const DIMENSIONES_CORTE_TORRE_CLIENTE = [
  'organismo', 'gestor', 'flit_estado', 'tipo_tramite', 'compania', 'dia', 'semana', 'mes',
  'tramo_antiguedad', 'severidad', 'estado', 'motivo', 'vigencia',
] as const;
export type DimensionCorteTorreCliente = (typeof DIMENSIONES_CORTE_TORRE_CLIENTE)[number];

/** Corte de una cifra: un solo valor (null = «Sin gestor» / «Sin secretaría»…). */
export interface CorteTorreCliente { dimension: DimensionCorteTorreCliente; valor: string | null }

/** Lo que el web reenvía tal cual a /detalle; null cuando la cifra es 0 (patrón `destino: ninguno`). */
export interface PedidoDetalleTorreCliente { origen: OrigenTorreCliente; corte?: CorteTorreCliente; hoy?: boolean }

export interface CifraTorreCliente { valor: number; detalle: PedidoDetalleTorreCliente | null }
export interface IndicadorTorreCliente extends CifraTorreCliente {
  anterior: number | null;           // periodo anterior de igual duración (RN-TOR-K1)
  variacionPct: number | null;
  serieMensual: { mes: string; valor: number }[]; // YYYY-MM, sparkline
}

export type BloqueTorreCliente<T> =
  | { estado: 'ok'; datos: T }
  | { estado: 'error'; motivo: 'tiempo_agotado' | 'no_disponible' };

export type ClaveAlertaTorreCliente =
  | 'borrador_abandonado' | 'sin_respuesta_organismo' | 'soat_por_vencer'
  | 'soat_sin_gestion' | 'impuesto_sin_gestion' | 'aprobado_sin_soporte' | 'retenido';
export interface AlertaTorreCliente extends CifraTorreCliente {
  clave: ClaveAlertaTorreCliente; etiqueta: string;
  umbral: { valor: number; unidad: 'dias' | 'horas' } | null;
  severidad: 'ok' | 'atencion' | 'critico';
}

/** Fila de las tablas con Rango + Hoy. `clave` es el valor del corte (código de organismo, estado, tipo, nombre de gestor, id de compañía como texto). */
export interface FilaTablaTorreCliente {
  clave: string | null; etiqueta: string;
  creados: CifraTorreCliente; hoy: CifraTorreCliente; aprobados: CifraTorreCliente;
}
export interface FilaOrganismoTorreCliente extends FilaTablaTorreCliente {
  pctRechazo: number | null;            // detalle: rechazados_de_creados + corte organismo
  rechazados: CifraTorreCliente;
  medianaDiasRespuesta: number | null;  // sobre el mismo fragmento de aprobados con corte
}
export interface TablaTorreCliente<F = FilaTablaTorreCliente> { filas: F[]; otros: F | null; total: F }

export interface BloquesTorreCliente {
  alertas: BloqueTorreCliente<AlertaTorreCliente[]>;
  indicadores: BloqueTorreCliente<{
    creados: IndicadorTorreCliente;
    aprobados: IndicadorTorreCliente;
    tasaAprobacion: { pct: number | null; anteriorPct: number | null; numerador: CifraTorreCliente; denominador: CifraTorreCliente };
    tiempoAprobacion: { medianaDias: number | null; p90Dias: number | null; anteriorMedianaDias: number | null; base: CifraTorreCliente };
    enCurso: { total: CifraTorreCliente; porEstado: { clave: string | null; etiqueta: string; n: CifraTorreCliente }[] };
  }>;
  tendencia: BloqueTorreCliente<{ agrupacion: 'dia' | 'semana' | 'mes';
    puntos: { clave: string; etiqueta: string; creados: CifraTorreCliente; aprobados: CifraTorreCliente }[] }>;
  embudo: BloqueTorreCliente<{ pasos: { paso: 'creado' | 'radicado' | 'aprobado' | 'entregado'; n: CifraTorreCliente; pct: number }[] }>;
  antiguedad: BloqueTorreCliente<{ tramos: { tramo: '0_2' | '3_7' | '8_15' | '16_30' | 'mas_30'; etiqueta: string; n: CifraTorreCliente }[] }>;
  porOrganismo: BloqueTorreCliente<TablaTorreCliente<FilaOrganismoTorreCliente>>;
  porGestor: BloqueTorreCliente<TablaTorreCliente>;
  porEstado: BloqueTorreCliente<TablaTorreCliente>;
  porTipo: BloqueTorreCliente<TablaTorreCliente>;
  /** null si el cliente no es cabeza de concesión. */
  porCompania: BloqueTorreCliente<TablaTorreCliente> | null;
  servicios: BloqueTorreCliente<{
    soat: { pagados: CifraTorreCliente;
      vigencia: { vigente: CifraTorreCliente; sinRegistro: CifraTorreCliente; noVerificado: CifraTorreCliente };
      porVencerPorSemana: { semana: string; n: CifraTorreCliente }[] };
    impuestos: { porEstado: { estado: string; etiqueta: string; n: CifraTorreCliente }[];
      novedades: { diferenciaValor: CifraTorreCliente; direccion: CifraTorreCliente } };
    derechos: { pagados: CifraTorreCliente; conSoporte: CifraTorreCliente; sinSoporte: CifraTorreCliente };
  }>;
}

export interface ClienteTorreCliente { nombre: string; esCabeza: boolean; companias: string[] /* nombres; solo si es cabeza */ }

export type RespuestaTorreCliente =
  | { estado: 'inactiva'; cliente: { nombre: string } }
  | { estado: 'sin_datos'; cliente: ClienteTorreCliente; rango: { desde: string; hasta: string }; hoy: string }
  | { estado: 'activa'; cliente: ClienteTorreCliente; rango: { desde: string; hasta: string };
      periodoAnterior: { desde: string; hasta: string }; hoy: string; generadoEn: string; bloques: BloquesTorreCliente };

export interface DetalleTorreClienteBody extends ConsultaTorreClienteBody, PedidoDetalleTorreCliente {
  pagina: number;            // 1-based
  tamano: 25 | 50 | 100;
  /** SOLO body (§14). 3–7 [A-Z0-9], por prefijo (mismo validador que FiltrosDetalleTorre.placa). */
  placa?: string;
}
export type ColumnaTorreCliente =
  | 'placa' | 'tipo_tramite' | 'organismo' | 'compania' | 'estado' | 'dias_en_estado' | 'creado_en' | 'aprobado_en'
  | 'gestor' | 'vence_el' | 'estado_vigencia' | 'motivo' | 'fecha_pago' | 'con_soporte';
export interface ResultadoDetalleTorreCliente {
  origen: OrigenTorreCliente; corte: CorteTorreCliente | null; hoy: boolean;
  etiqueta: string; definicion: string;   // copy fijo del catálogo público
  total: number;                          // = la cifra clicada (mismo fragmento)
  columnas: { id: ColumnaTorreCliente; etiqueta: string }[];
  filas: Record<ColumnaTorreCliente, string | number | null>[];
  pagina: number; tamano: number; truncado: boolean;
  rango: { desde: string; hasta: string } | null; generadoEn: string;
}
```

> Las etiquetas y frases las fija `ux-agent`. La forma de arriba es el contrato: los nombres de campo son estables y el copy puede cambiar.

### 5.3 Catálogo de orígenes públicos (lista blanca, en el servidor: `flito-torre-cliente.origenes.ts`)

Cada origen público apunta a **un** `OrigenDetalle` interno (conjunto o métrica) con su modo de rango. El **tablero cuenta con el mismo fragmento** que lista el detalle (ADR-0047):
- cifras escalares → `contarConjuntos`;
- filas de tabla → `contarPorDimension`, nuevo y exportado desde `conjuntos.ts`, que agrupa por **la misma expresión** que `condSegmento` compara (se factoriza `exprSegmento()` y la usan los dos).

| Origen público | Origen interno | Rango | Cortes admitidos | Entidad · columnas públicas |
|---|---|---|---|---|
| `alerta_borrador_abandonado` | conjunto `borrador_abandonado` | foto | `severidad` | trámite · T |
| `alerta_sin_respuesta_organismo` | `estancado_ot` | foto | `severidad`, `organismo` | trámite · T |
| `alerta_soat_por_vencer` | `soat_por_vencer` | foto | `semana` (sobre `vence_el`) | SOAT · S |
| `alerta_soat_sin_gestion` / `alerta_impuesto_sin_gestion` | `soat_sin_gestion` / `impuesto_sin_gestion` | foto | `severidad` | SOAT · S / impuesto · I |
| `alerta_aprobado_sin_soporte` | `soportes_faltantes` | foto | — | trámite · T |
| `alerta_retenido` | **nuevo** conjunto `retenidos` (`retenido = true` y en curso) | foto | `organismo`, `flit_estado` | trámite · T |
| `creados` | `tramites_creados` | rango · `hoy` | `organismo`, `gestor`, `flit_estado`, `tipo_tramite`, `compania`, `dia`/`semana`/`mes` | trámite · T |
| `aprobados` | métrica de trámites con `fechaBase: 'aprobacion'` del catálogo. Si no la admite, **nuevo** conjunto `aprobados_periodo` | rango · `hoy` | igual que `creados` | trámite · T |
| `aprobados_de_creados` / `radicados_de_creados` / `rechazados_de_creados` | `aprobados_cohorte` / `radicados_cohorte` / `rechazados_cohorte` | rango | `organismo` | trámite · T |
| `entregados_de_creados` | **nuevo** conjunto `entregados_cohorte` (definición pendiente del PO, §12) | rango | — | trámite · T |
| `en_curso` | `en_curso` (los tramos vienen de `inventario_estado`, dims con `diasEnEstado`) | foto | `flit_estado`, `tramo_antiguedad` | trámite · T |
| `soat_pagados` | `soat_pagados_periodo` | rango | — | SOAT · S |
| `soat_vigencia` | **nuevo** conjunto `soat_vigencia_runt` (los mismos SOAT de la cifra), con corte `vigencia` = `vigente`/`sin_registro`/`no_verificado` | foto | `vigencia` | SOAT · S |
| `soat_por_vencer` | `soat_por_vencer` | foto | `semana` | SOAT · S |
| `impuestos_por_estado` | `impuestos_por_estado` | foto | `estado` | impuesto · I |
| `impuestos_con_diferencia` / `impuestos_direccion_pendiente` | ídem internos | foto | `motivo` | impuesto · I |
| `derechos_pagados` / `derechos_sin_soporte` | `derechos_pagados_periodo` / `derechos_sin_soporte` | rango / foto | — | derecho · D |
| `derechos_con_soporte` | **nuevo** conjunto `derechos_con_soporte` (complemento exacto de `sin_soporte` dentro de `pagados_periodo`) | rango | — | derecho · D |

**Columnas públicas (lista blanca: se pasan a `listarFragmento`, que solo proyecta las columnas pedidas):**
- **T (trámites):** `placa`, `tipo_tramite`, `organismo`, `compania` (**solo si el cliente es cabeza**), `estado` (flit_estado actual), `dias_en_estado`, `creado_en`, `aprobado_en`, `gestor` (**nueva** columna de detalle = `flito_tramites.nombre_gestor`).
- **S (SOAT):** `placa`, `estado`, `vence_el`, `estado_vigencia`.
- **I (impuestos):** `placa`, `estado`, `motivo`.
- **D (derechos de tránsito):** `placa`, `fecha_pago`, `con_soporte` (**nueva**, Sí/No).

Nunca se proyectan `valor*`, `correo_gestor`, cédulas, propietarios, `funcionario` ni `poliza_ultimos`. Si el catálogo interno añade columnas a un conjunto, la vista pública **no** las hereda: proyecta su propia lista.

**Brechas del catálogo interno.** Se añaden en B2, contract-first, en `shared-types` y en los `conjuntos*.ts` de `flito-torre`:
- conjuntos `retenidos`, `entregados_cohorte`, `soat_vigencia_runt`, `derechos_con_soporte` y, si hace falta, `aprobados_periodo`;
- dimensión de segmento `gestor` (y `vigencia`);
- columnas de detalle `gestor` y `con_soporte`.

Llevan `funcionesOrigen` internos (operativo/productos), así que la Torre interna también puede abrirlos. Es aditivo: ningún tablero interno cambia sus cifras.

**Validación en la ruta:**
- `origen ∈ ORIGENES_TORRE_CLIENTE`.
- `corte.dimension ∈` los cortes admitidos **de ese origen**; si no, 400.
- `corte.dimension = 'compania'` solo si el cliente es cabeza. Aun así, el alcance se aplica **siempre** en `base`: un `valor` manipulado no sale de la concesión, solo da 0 filas.
- `corte.valor` es un string de 100 caracteres como máximo, o `null`.
- `hoy: true` solo en los orígenes con rango, y fija `{hoy, hoy}`.

**Cifras derivadas:**
- Porcentajes, medianas y p90 **no** tienen detalle propio: abren su base. La tasa abre el numerador o el denominador; el tiempo abre los aprobados del rango.
- La mediana y el p90 se calculan con `percentile_cont` **sobre el mismo fragmento**.

**Tendencia:**
- La agrupación sale del rango: ≤ 31 días → `dia`, ≤ 183 → `semana`, más → `mes`. Respeta `DIAS_RANGO_MAX_POR_DIA`.
- La barra abre `creados` o `aprobados` con corte `dia`/`semana`/`mes`.

**Paridad con la caché:** el tablero se cachea (`conCacheTablero`) y el detalle se calcula en vivo. Dentro del TTL puede haber una diferencia de pocos trámites nuevos. Es el mismo comportamiento de la Torre interna: el panel muestra su `total` vivo.

### 5.4 Excel (B3)

- **`/exportar` (libro completo, RN-9):**
  - Mismo rango y mismo alcance que la pantalla.
  - Hojas: «Alertas», «Indicadores», «Por organismo», «Por gestor», «Por estado», «Por tipo», «Por compañía» (solo si es cabeza), «Tendencia», «Embudo», «Antigüedad», «SOAT», «Impuestos», «Derechos de tránsito», «Detalle de trámites» y «Definiciones».
  - «Detalle de trámites» es el fragmento `creados` del rango con las columnas T. Si pasa de `FILAS_DETALLE_EXPORTAR_MAX` filas → 422 con mensaje («acorte el periodo»).
  - Celdas con `textoSeguro` (anti-inyección de fórmulas, `flito-torre.export.ts`).
  - Nombre del archivo: `torre-cliente-<desde>_<hasta>.xlsx`, **sin** el nombre de la compañía.
- **`/detalle/exportar`:** reusa `exportarDetalle(res, datos, filtro)`, con `dinero:false` y solo las columnas públicas.
- **Escritura del libro:** se extrae `escribirLibro(res, nombreArchivo, hojas)` de `exportarTablero` (refactor sin cambio de comportamiento), y lo usan los dos.

---

## 6. Modelo de datos (Drizzle) y migración

**`apps/api/src/db/schema/flito-torre-cliente.ts`** (nuevo; re-exportado en el barril `schema.ts`; `bytea` desde `_comunes.ts`):

```ts
export const flitoTorreClienteEnlaces = pgTable('flito_torre_cliente_enlaces', {
  id: uuid('id').primaryKey().defaultRandom(),
  clienteId: integer('cliente_id').notNull().references(() => clients.id),
  activa: boolean('activa').notNull().default(false),
  tokenHash: char('token_hash', { length: 64 }).notNull(),           // sha256 hex (lookup)
  tokenCipher: bytea('token_cipher').notNull(),                     // encryptSecret (AES-256-GCM)
  tokenIv: bytea('token_iv').notNull(),
  tokenAuthTag: bytea('token_auth_tag').notNull(),
  aadNonce: uuid('aad_nonce').notNull(),
  keyVersion: smallint('key_version').notNull().default(1),
  creadoPor: integer('creado_por').references(() => users.id, { onDelete: 'set null' }),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
  actualizadoPor: integer('actualizado_por').references(() => users.id, { onDelete: 'set null' }),
  actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
  regeneradoEn: timestamp('regenerado_en', { withTimezone: true }),
}, (t) => ({
  clienteUq: uniqueIndex('uq_flito_torre_cliente_enlaces_cliente').on(t.clienteId),   // RN-1
  hashUq: uniqueIndex('uq_flito_torre_cliente_enlaces_hash').on(t.tokenHash),
  hashCk: check('ck_flito_torre_cliente_enlaces_hash', sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
}));
```

**Migración `NNNN_flito_torre_cliente_enlaces.sql`** (hoy sería `0339`; se numera **al integrar**; SQL a mano e idempotente):

```sql
CREATE TABLE IF NOT EXISTS flito_torre_cliente_enlaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id integer NOT NULL REFERENCES clients(id),
  activa boolean NOT NULL DEFAULT false,
  token_hash char(64) NOT NULL,
  token_cipher bytea NOT NULL,
  token_iv bytea NOT NULL,
  token_auth_tag bytea NOT NULL,
  aad_nonce uuid NOT NULL,
  key_version smallint NOT NULL DEFAULT 1,
  creado_por integer REFERENCES users(id) ON DELETE SET NULL,
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_por integer REFERENCES users(id) ON DELETE SET NULL,
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  regenerado_en timestamptz,
  CONSTRAINT ck_flito_torre_cliente_enlaces_hash CHECK (token_hash ~ '^[0-9a-f]{64}$')
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_torre_cliente_enlaces_cliente ON flito_torre_cliente_enlaces (cliente_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_torre_cliente_enlaces_hash ON flito_torre_cliente_enlaces (token_hash);
COMMENT ON TABLE flito_torre_cliente_enlaces IS 'Épica #14682 (ADR-0058): enlace público de la torre por cliente. Token cifrado (encryptSecret) + hash SHA-256 para el lookup. Nunca se loguea.';
-- + siembra del permiso: molde de la 0261 (acción `accion.clientes.torre_cliente`, ítem «Clientes y proveedores»,
--   operación `clients.torre_cliente.gestionar` absorbida, `exclusiva_admin = true`, rol `admin`; ON CONFLICT DO NOTHING).
```

- **Sin backfill.** Los enlaces nacen al primer «Activar».
- **Retención:** la fila vive mientras exista el cliente. Si el cliente se borra lógicamente, el lookup devuelve 404 (`clients.deleted_at IS NULL` en el JOIN) y la fila queda inerte. No hay datos del titular en la tabla.
- **Índices de lectura:** ya existen `idx_flito_tramites_compania_aprobacion` y similares, y el `inArray` sobre `compania_id` aprovecha los índices actuales. `db-review-agent` confirma con `EXPLAIN` sobre una concesión grande.

---

## 7. Seguridad y Habeas Data (Ley 1581)

| Tema | Decisión |
|---|---|
| Token | 32 bytes con `randomBytes` en base64url (256 bits: no se puede enumerar). Lookup por SHA-256. Cifrado en reposo con `encryptSecret`. Nunca en logs, `audit()`, `pii_access_log`, mensajes de error ni nombres de archivo |
| URL | Web: `/torre-cliente#<token>` (fragmento). API: token en el body. `<meta name="robots" content="noindex">` y `<meta name="referrer" content="no-referrer">` en la página |
| Alcance | Variante `publico_companias`, construida **solo** en el servidor a partir del enlace. El visitante no puede mandar `companiaIds`, `organismos` ni filtros de barra (Zod `.strict()`) |
| Concesión | `companiasDeConcesion(clienteId)` (nuevo, en `flito-jerarquia`): si el cliente es cabeza `CONCESION` sin padre (RN-JER-14), devuelve la cabeza más sus hijas `estado_vinculo='vinculado'` con `clients.deleted_at IS NULL`; si no, `[clienteId]`. Se resuelve en **cada** petición: los cambios de jerarquía aplican sin invalidar nada, porque la clave de caché incluye la lista |
| Proyección | Payload del tablero: solo conteos, porcentajes, días, nombres de organismo, estados y tipos, nombres de compañía de la concesión y **nombre** de gestor. Sin dinero (`dinero:false`, y el DTO ni siquiera tiene campos de dinero) |
| `pii_access_log` | **Cada `/detalle` y cada exportación** (proyectan placa): `logPiiAccessOrThrow(req, { resourceTipo: fragmento.tabla, resourceId: clienteId, accion: 'read' \| 'export', camposAccedidos: <columnas públicas proyectadas: placa, gestor…>, motivo: 'Enlace público torre cliente · <origen>[·<dimension>] · filas=<n>/<total>' })`. `user_id` y `user_role` quedan NULL: el actor «enlace público» va en `motivo`, sin token. **Falla cerrado** (503): sin identidad de usuario, esta fila es el único rastro del acceso. Es más estricto que el detalle interno (que falla abierto) y lo valida `security-agent`. `/consultar` **no** registra: no proyecta columnas del titular (regla 16) |
| Retención | `pii_access_log` sigue la política vigente de esa tabla. El enlace no guarda datos del titular |
| Abuso | Tres limitadores por IP con store Redis y `frenoConRastro`. Con `trust proxy` vigente |
| Gestores (RN-7) | Salen del propio fragmento con alcance. Nunca se lee `users` |

---

## 8. Web

- **Ruta pública** en `App.tsx`: `<Route path="/torre-cliente" element={<Lazy fallback={fullScreenLoading}><PublicTorreCliente /></Lazy>} />`, fuera de `ProtectedRoute` y junto a `/tramite/portal/:token`.
  - Lee el token de `location.hash`. Si falta o tiene un formato inválido, muestra la misma pantalla que un 404.
  - No hace `navigate` con el token ni lo escribe en query, path o `localStorage`.
- **Cliente HTTP público:** `src/lib/torreClientePublica.ts` (regla 8: nada de `fetch` suelto en componentes).
  - Sin Bearer, sin `endSession`, timeout de 90 s como `api.ts`, `BASE='/api'`.
  - Funciones: `consultar`, `detalle`, `exportar` y `exportarDetalle` (descarga por blob).
  - Mapea 404, 429 y 503 a copy pulido.
- **Admin:** `src/lib/torreCliente.ts`, vía `api.ts`.
- **Tema (RN-5):**
  - Estado propio de la página con clave `localStorage['flito-torre-cliente-tema']`, por defecto `'dark'`.
  - Al montar, aplica `data-theme` en `<html>` y al desmontar restaura el valor previo.
  - **No** escribe `flit-tema`, así que no pisa la preferencia del usuario logueado en el mismo navegador.
  - Control con `aria-pressed` y foco visible.
- **Página:** `LayoutPublico` (`producto="Torre de control"`), con los bloques en el orden del artefacto de referencia:
  1. alertas en fila;
  2. 5 KPIs;
  3. tendencia (2/3) junto al embudo (1/3);
  4. organismo (2/3) junto a antigüedad (1/3);
  5. estado, tipo, gestor y concesión;
  6. servicios.
- **Comportamiento de la página:**
  - Usa los gráficos de `components/flit/Graficos.tsx` (`LineaTendencia`, `BarrasGrupo`, `Dona`).
  - **4 estados** por bloque (cargando, error con reintento, vacío, lleno), más los estados de página `inactiva`, `sin_datos` y 404.
  - Grids con breakpoints (`<lg` en una columna).
- **Detalle:** panel lateral (`components/torre-cliente/PanelDetalle.tsx`) que copia el patrón de `docs/ux/flito-torre-detalle-universal.md`.
  - Encabezado con el `total`, tabla paginada (25/50/100), búsqueda por placa (va en el body) y «Descargar Excel» (B3).
  - Toda cifra con `detalle != null` es un `<button>` con `aria-label` («Ver los 12 trámites de …»). Con 0 no es clicable.
- **Admin:** pestaña nueva «Torre del cliente» en `ModalCliente` (`ServiciosCliente.tsx`), visible con `hasFuncion('clients.torre_cliente.gestionar')`, que llega como prop desde `Clients.tsx` igual que `editaAutogestion`. El contenido va en `components/clientes/TorreClienteEnlace.tsx`:
  - interruptor Activar/Inactivar;
  - url de solo lectura con «Copiar» (`lib/copyEnlace.ts`);
  - «Regenerar» con confirmación («el enlace anterior dejará de funcionar»);
  - aviso «incluye N compañías de la concesión» si es cabeza.

---

## 9. Archivos por bloque

Convención: **CF** = contract-first (serial, un solo agente, antes del resto). **∥** = backend y frontend en paralelo, en worktrees propios, sin archivos compartidos.

### B1: configuración y enlace, con la UI de admin (PR 1, rama `EPICA/14682-davidchica-torre-cliente-enlace`)

| Paso | Agente | Archivos |
|---|---|---|
| CF | backend-agent | **crear** `apps/api/src/db/schema/flito-torre-cliente.ts`, `apps/api/src/db/migrations/NNNN_flito_torre_cliente_enlaces.sql` (tabla + siembra del permiso) · **modificar** `apps/api/src/db/schema.ts` (barril), `apps/api/src/modules/permisos/arbol/acciones-administracion.ts` (acción `accion.clientes.torre_cliente`), la lista de exclusivas de admin (`FUNCIONES_EXCLUSIVAS_ADMIN`, en `packages/shared-types/src/permisos-arbol/gestion.ts` / `apps/api/src/modules/permisos/catalogo.ts`, donde viva) · **crear** `packages/shared-types/src/flito-torre-cliente.ts` (solo `EnlaceTorreClienteDto`) · **modificar** `packages/shared-types/src/index.ts` |
| ∥ backend | backend-agent | **crear** `apps/api/src/modules/flito-torre-cliente/flito-torre-cliente.enlace.service.ts` (crear/activar/inactivar/regenerar/obtener, `resolverEnlacePorToken` para B2; errores `*Error`), `flito-torre-cliente.routes.ts` (admin) · **modificar** `apps/api/src/app.ts` (montaje `/api/flito/torre-cliente`), `contracts/openapi/flito-api.v1.yaml` (`npm run contrato:generar`) · **tests** `apps/api/__tests__/services/flito-torre-cliente-enlace.test.ts` (RN-1, RN-12, regenerar → el viejo no resuelve, `audit` sin token, 403 sin función) |
| ∥ frontend | frontend-agent | **crear** `apps/web/src/lib/torreCliente.ts`, `apps/web/src/components/clientes/TorreClienteEnlace.tsx` · **modificar** `apps/web/src/components/clientes/ServiciosCliente.tsx` (pestaña), `apps/web/src/pages/Clients.tsx` (prop de permiso) · **E2E** `apps/web/e2e/tests/torre-cliente-admin.spec.ts` |

Gates: `db-review-agent` (migración) ∥ `security-agent` (secreto cifrado, ruta nueva), más `flit-code-review` y `qa-agent` B. Ayuda in-app: delta en la ficha de Clientes si existe (`flit-ayuda-flito`).

### B2: vista pública con API y web, incluido el detalle (PR 2; si pasa de ~1500 líneas se parte en 2a API y 2b web, declarado)

| Paso | Agente | Archivos |
|---|---|---|
| CF | backend-agent | **modificar** `packages/shared-types/src/flito-torre-cliente.ts` (todo el contrato público §5.2, incluidos los tipos de exportación de B3), `packages/shared-types/src/flito-torre-detalle.ts` (conjuntos `retenidos`, `entregados_cohorte`, `aprobados_periodo` si aplica; dimensiones `gestor` y `vigencia`; columnas `gestor` y `con_soporte`), `packages/shared-types/src/flito-torre-productos.ts` (conjuntos `soat_vigencia_runt`, `derechos_con_soporte`). **Regla 7:** `grep` de `CONJUNTOS_TORRE`, `COLUMNAS_DETALLE` y `DIMENSIONES_SEGMENTO_TORRE` en `apps/web` (los `Record<…>` exhaustivos de la Torre interna pueden exigir la entrada nueva) |
| ∥ backend | backend-agent | **modificar** `apps/api/src/shared/middleware/frontera-enlace.ts` (variante `publico_companias`, documentada como «solo la construye flito-torre-cliente»), `apps/api/src/shared/alcance-filas.ts` (`condicionPorCompania` con `inArray`; `esProyeccionCliente` → true), `apps/api/src/modules/flito-jerarquia/flito-jerarquia.concesion-sql.ts` (`companiasDeConcesion`), `apps/api/src/modules/flito-torre/flito-torre.conjuntos.ts` (factorizar `exprSegmento`, exportar `contarPorDimension`, conjuntos nuevos de trámite, columna `gestor`), `flito-torre.conjuntos-productos.ts` (conjuntos nuevos de producto, columna `con_soporte`), `flito-torre.detalle.service.ts` (exportar `aFilas`; sin cambio de comportamiento), `apps/api/src/shared/middleware/rateLimiter.ts` (`torreClienteConsultaLimiter`, `torreClienteDetalleLimiter`, `torreClienteExportLimiter`), `apps/api/src/app.ts` (montaje `/api/public/torre-cliente`), `contracts/openapi/flito-api.v1.yaml` · **crear** `apps/api/src/modules/flito-torre-cliente/flito-torre-cliente.origenes.ts` (lista blanca §5.3), `flito-torre-cliente.tablero.service.ts` (composición por bloques, caché, `sin_datos`), `flito-torre-cliente.detalle.service.ts`, `flito-torre-cliente.public.routes.ts` · **tests** `apps/api/__tests__/services/flito-torre-cliente-publica.test.ts` (404 genérico, inactiva sin cifras, RN-3 y cabeza con hijas, hija sola, `.strict()` rechaza `companiaIds`, rango > 24 meses → 400, bloque con error no tumba los demás, `no-store`), `flito-torre-cliente-paridad.test.ts` (**por cada origen y cada fila de tabla: `total` del detalle = cifra del tablero**), `flito-torre-cliente-detalle.test.ts` (lista blanca origen/dimensión/columnas, `pii_access_log` con filas y sin token, falla cerrado), y **modificar** `apps/api/__tests__/services/frontera-enlace.centinela.test.ts` (`/api/public/torre-cliente` en `PUBLICOS`; `alcanceDe` nunca devuelve `publico_companias`) |
| ∥ frontend | frontend-agent | **crear** `apps/web/src/lib/torreClientePublica.ts`, `apps/web/src/pages/PublicTorreCliente.tsx`, `apps/web/src/components/torre-cliente/` (`BloqueAlertas.tsx`, `BloqueIndicadores.tsx`, `BloqueGraficas.tsx`, `TablaTorreCliente.tsx`, `BloqueServicios.tsx`, `PanelDetalle.tsx`, `TemaTorreCliente.tsx`; cada archivo con menos de 800 líneas) · **modificar** `apps/web/src/App.tsx` (ruta pública lazy) · **E2E** `apps/web/e2e/tests/torre-cliente-publica.spec.ts` (inactiva, sin datos, llena, clic en cifra → panel con el mismo total, tema arranca oscuro y no toca `flit-tema`) |

Los dos lados paralelos no comparten archivos: backend solo `apps/api/**` y frontend solo `apps/web/**`; `shared-types` queda cerrado en CF. Gates: `security-agent` (ruta pública, PII, limitadores, cambio en `frontera-enlace`) ∥ `flit-code-review`, más `qa-agent` B. Sin migración, salvo que la siembra de los conjuntos nuevos la exija; si es así, también `db-review-agent`.

### B3: Excel (PR 3)

| Paso | Agente | Archivos |
|---|---|---|
| CF | — | No aplica: los tipos ya se cerraron en B2 |
| ∥ backend | backend-agent | **crear** `apps/api/src/modules/flito-torre-cliente/flito-torre-cliente.export.ts` (hojas del libro completo + «Detalle de trámites» + «Definiciones»; `/detalle/exportar` vía `exportarDetalle`) · **modificar** `apps/api/src/modules/flito-torre/flito-torre.tablero-export.ts` (extraer `escribirLibro`; `exportarTablero` lo usa, sin cambio de salida), `flito-torre-cliente.public.routes.ts` (`/exportar`, `/detalle/exportar`), `contracts/openapi/flito-api.v1.yaml` · **tests** `apps/api/__tests__/services/flito-torre-cliente-export.test.ts` (RN-9: mismas cifras que `/consultar`; sin columnas de dinero, correo ni cédula; hoja de compañía solo si es cabeza; `pii_access_log` `export`; 422 por tope; `textoSeguro`) |
| ∥ frontend | frontend-agent | **modificar** `apps/web/src/pages/PublicTorreCliente.tsx` («Descargar Excel» de la página), `apps/web/src/components/torre-cliente/PanelDetalle.tsx` (Excel del corte), `apps/web/src/lib/torreClientePublica.ts` (`exportar`, `exportarDetalle`) · **E2E**: ampliar `torre-cliente-publica.spec.ts` (descarga) |

Gates: `security-agent` (exportación pública de placas) ∥ `flit-code-review`, más `qa-agent` B.

**Paralelismo entre bloques:** no aplica. B1 → B2 → B3 en serie: B2 depende de `resolverEnlacePorToken` de B1, y B3 de las rutas y del panel de B2.

---

## 10. Impacto en `shared-types`

- Archivo nuevo `flito-torre-cliente.ts`: en B1 el DTO de admin; en B2 el contrato público.
- Cambios **aditivos** en `flito-torre-detalle.ts` y `flito-torre-productos.ts`: conjuntos, dimensiones y columnas nuevos. Pueden romper `Record<ConjuntoTorreId|ColumnaDetalleId, …>` exhaustivos del web de la Torre interna. El `grep` es obligatorio (regla 7), y se completa la entrada; no se cambia ningún valor existente.
- No cambia ningún tipo existente de la Torre interna.

## 11. Notas operativas por agente

- **backend-agent:**
  1. Ningún SQL de cifra fuera de un `FragmentoDetalle`. Si una cifra no tiene conjunto, se crea el conjunto: no se escribe `count(*)` a mano.
  2. `ctx.dinero = false` siempre, y en la vista pública `ctx.funciones` queda vacío.
  3. El servicio de detalle público **no** llama a `consultarDetalle` (pide funciones de usuario). Usa `fragmentoConjunto`/`fragmentoMetrica` + `totalFragmento` + `listarFragmento(columnasPublicas)` + `aFilas`.
  4. `resolverEnlacePorToken` **no** se cachea: activar, inactivar y regenerar tienen efecto inmediato.
  5. Tras tocar `frontera-enlace.ts`: `NODE_OPTIONS=--max-old-space-size=8192 npm run build:api`. Listar en el HANDOFF los sitios de `.enlace` revisados.
  6. Sin logs con body ni token.
  7. P1: solo los tests nombrados en §9.
- **frontend-agent:**
  1. El token se lee solo del hash y vive en el estado de la página; nunca en el router.
  2. 4 estados por bloque y por panel.
  3. Toasts cerrables con copy pulido; un 404 o una torre inactiva van como aviso de página, no como toast.
  4. El tema con su propia clave.
  5. Kit `components/flit/` sin HEX sueltos.
  6. Matar el servidor Vite antes del HANDOFF (P10).
- **ux-agent (antes de B1 y B2):** la vista pública es pantalla nueva → maqueta con el kit y «ok» humano antes del `frontend-agent`. El copy de las etiquetas y definiciones del catálogo público (tratamiento «usted», sin jerga interna: es canal cliente) y el panel de detalle se apoyan en `flito-torre-detalle-universal.md`.
- **security-agent:** acepta o rechaza explícitamente:
  - token en el fragmento y en el body (en vez del path);
  - `logPiiAccessOrThrow` falla cerrado;
  - límites de los limitadores;
  - la variante `publico_companias`.
- **db-review-agent:** tabla, índices únicos, check del hash, FK sin cascada y `EXPLAIN` de un `inArray` con una concesión grande.

## 12. Riesgos abiertos y qué falta decidir

**Decide el producto (PO o David):**
1. **Paso «entregado» del embudo.** En el motor, «Entregado» es un `flit_estado` de **radicación**: `radicados_cohorte` ya cuenta «Entregado» o «Enviado a OT». Por eso el cuarto paso no puede ser ese estado. Propuesta por defecto: «entregado al cliente» = trámite de la cohorte con entrega de logística registrada (`entregado_en` de logística). Alternativa: quitar el paso o usar «facturado» como la Torre interna. Bloquea solo `entregados_de_creados` (B2).

**Supuestos por defecto (no bloquean; el PO puede cambiarlos):**
2. Un cliente desactivado (`clients.active=false`) se ve como torre `inactiva`, y uno borrado da 404. **Confirmado por David (2026-12-09).**
3. La vista `inactiva` muestra el nombre del cliente.
4. `sin_datos` significa que el cliente no tiene ningún trámite ni producto en ningún momento; un rango vacío muestra los bloques en cero o vacíos.

**Decisión técnica (Líder Técnico o security):**
5. Reusar `RNDC_ENC_KEY` (`encryptSecret`) para el token, o crear `TORRE_CLIENTE_ENC_KEY` (sealed-secret en `flit-gitops` ×3 y `.env` de PDN).
6. Que la acción sea **exclusiva de admin** (`FUNCIONES_EXCLUSIVAS_ADMIN`), o solo sembrada a admin y delegable.
7. Token en el body frente a token en el path (§3).

**Riesgo:** cambiar `AlcanceResuelto` es transversal. Mitigaciones: tipo discriminado, fallo cerrado por defecto en todos los helpers, centinela y `build:api` en frío.

---

## 13. Mis trámites (diseño slim, addendum 2026-12-11 de ADR-0058 D9–D14)

Es una extensión del módulo `flito-torre-cliente` (FLITO). No toca módulos legacy. Se entrega en 3 PRs en serie: **PR1, API + shared-types (esta sección)** → PR2, maqueta (`adiris`) → PR3, web. Patrón reutilizado:
- rutas: `flito-torre-cliente.public.routes.ts`, con el mismo orden `tokenDe` → Zod → rango → `resolverActivo` → servicio → PII → respuesta;
- ZIP: `POST /flito/tramites/soportes/zip` (`flito-tramites.routes.ts`) con `shared/soportes/soportes-zip*.ts`;
- soportes: `soportesDeTramite` (`shared/soportes/soportes-consulta.ts`).

### 13.1 Contrato

Los tres endpoints se montan bajo `/api/public/torre-cliente` y heredan las cabeceras `no-store`/`noindex`/`no-referrer`. Todos responden 404 `{ error: 'Enlace no válido' }` **idéntico** a un token mal formado, desconocido o regenerado, a una torre inactiva y a un cliente inactivo: aquí no existe la variante `inactiva` de `/consultar`.

| Endpoint | Limitador | Body (Zod `.strict()`) | 200 | Otros |
|---|---|---|---|---|
| `POST /tramites` | `torreClienteDetalleLimiter` | `{ token, desde?, hasta?, placa?, pagina: int ≥ 1, tamano: 25\|50\|100 }` | `ResultadoTramitesTorreCliente` (JSON) | 400 `Datos no válidos.` · 400 `RANGO_EXCEDIDO` · 404 · 429 · 503 (PII o BD) |
| `POST /tramites/soporte` | `torreClienteSoporteLimiter` (nuevo) | `{ token, tramiteId: uuid, soporteId: uuid }` | binario (stream) | 400 · 404 (trámite fuera de la concesión, soporte no listado, de dinero o inexistente: **el mismo 404 de enlace**) · 429 · 503 (PII, o storage antes del primer byte) |
| `POST /tramites/soportes/zip` | `torreClienteExportLimiter` (15/15 min) | `{ token, tramiteIds: uuid[] (min 1, sin .max: tope con comprobarTopeRegistrosZip), tipos: TipoZipTorreCliente[] (min 1, max 7) }` | `application/zip` (`emitirZipSoportes`, un archivo por soporte en carpeta por trámite; cabeceras `X-Soportes-*`) | 400 (incluido `zip_demasiados_registros`, `codigo` del `ZipError`) · 404 · 409 `zip_sin_soportes` · 422 `zip_demasiado_grande` (bytes) · 429 · 503 |
| `POST /tramites/seleccion` (addendum §13.8) | `torreClienteDetalleLimiter` | `{ token, desde?, hasta?, placa? }` | `ResultadoSeleccionTramitesTorreCliente` | 400 · 404 · 429 · 503 |

- `token`, `desde`, `hasta` y `placa` reutilizan **los mismos** esquemas que `/detalle`: `FECHA`, `camposRango` y el validador de placa (prefijo `[A-Z0-9]{3,7}`, `trim().toUpperCase()`). Se extraen a un módulo común; no se copian (§13.4).
- `/tramites/soporte`:
  - descarga un soporte de **cualquier** trámite de la concesión, aunque no esté en el periodo: el periodo solo acota la lista;
  - el orden es: verificar el trámite en la concesión → `soportesPublicosDeTramites([tramiteId])` → buscar `soporteId` → abrir `getEntityDocumentStream(storageKey)` → `logPiiAccessOrThrow` → cabeceras → `pipe`. Si el registro PII falla, se destruye el stream y se responde 503; si el stream falla después del primer byte, `res.destroy()` (como `responderError`);
  - cabeceras: `Content-Type` desde `tipoPorBytes` sobre el primer chunk (`application/octet-stream` si no se reconoce), `X-Content-Type-Options: nosniff` y `Content-Disposition: attachment; filename*=UTF-8''<nombreArchivo saneado>`.
- `/tramites/soportes/zip`:
  - (rediseñado en §13.8) `identidadesZipCliente` + `soportesPublicosDeTramites` → `entradasZipCliente` (sondeo previo) → `logPiiAccessOrThrow` → `emitirZipSoportes`;
  - los ids fuera de la concesión se descartan en silencio (sin oráculo), así que todos ajenos → 409;
  - con `res.headersSent` → `res.destroy()`; `ZipError` → `{ error, codigo }` con `e.status`.

### 13.2 DTOs (`packages/shared-types/src/flito-torre-cliente-tramites.ts`, nuevo y reexportado en `index.ts`)

```ts
export const ORIGENES_SOPORTE_TORRE_CLIENTE = ['soat', 'impuesto', 'derecho', 'logistica'] as const;
export type OrigenSoporteTorreCliente = (typeof ORIGENES_SOPORTE_TORRE_CLIENTE)[number];
/** Subconjunto público de `TipoSoporteZip`: sin `factura_venta` (la de FLIT es dinero). */
export const TIPOS_ZIP_TORRE_CLIENTE = [
  TipoSoporteZip.LIQUIDACION_IMPUESTO, TipoSoporteZip.PAGO_IMPUESTO, TipoSoporteZip.FACTURA_SOAT,
  TipoSoporteZip.DERECHO_TRANSITO, TipoSoporteZip.LOGISTICA_ENTREGA, // §13.7
] as const;
export type TipoZipTorreCliente = (typeof TIPOS_ZIP_TORRE_CLIENTE)[number];

export interface ListarTramitesTorreClienteBody extends ConsultaTorreClienteBody {
  placa?: string; pagina: number; tamano: TamanoPaginaTorreCliente;
}
export interface SoporteTramiteTorreCliente {
  id: string;                         // uuid opaco (flito_soportes.id | flito_logistica_actas.id)
  origen: OrigenSoporteTorreCliente;
  tipo: string;                       // valor crudo; la etiqueta la pone el web (PR3, copy de adiris)
  nombreArchivo: string;
  subidoEn: string;                   // ISO
  heredadoDeIdFlit: string | null;    // SOAT/impuesto compartido: id_flit del trámite dueño (misma compañía)
}
export interface TramiteTorreCliente {
  id: string;                         // uuid de flito_tramites (opaco, se reenvía en /soporte y /zip)
  placa: string | null; idFlit: string; tipoTramite: string | null; estado: string | null; // estado = flit_estado
  creadoEn: string;                   // ISO de COALESCE(fecha_creacion_flit, created_at)
  compania: string | null;            // solo si el cliente es cabeza de concesión; si no, null
  soportes: SoporteTramiteTorreCliente[]; // [] = «En gestión» (lo decide el web)
}
export interface ResultadoTramitesTorreCliente {
  rango: RangoFechasTorreCliente; pagina: number; tamano: TamanoPaginaTorreCliente; total: number;
  filas: TramiteTorreCliente[];
}
export interface DescargarSoporteTorreClienteBody { token: string; tramiteId: string; soporteId: string }
export interface ZipSoportesTorreClienteBody { token: string; tramiteIds: string[]; tipos: TipoZipTorreCliente[] }
```

Regla 7: los tipos son nuevos y no cambia ninguno existente, así que no hay usos en `apps/web` que revisar. El `storageKey` vive solo en el tipo interno del API (`SoportePublicoInterno`) y el DTO nunca lo lleva.

### 13.3 Consultas: sin N+1, número constante por página

`listarTramitesCliente(alc, { rango, placa?, pagina, tamano })`:

1. Página: `flito_tramites` con `compania_id IN companiaIds` (la condición `publico_companias`), `CREADO` en rango (la **misma** expresión y el mismo predicado de rango del conjunto «creados» del motor: exportar `CREADO`, o un helper, desde `flito-torre.conjuntos.ts`; no se reescribe) y `upper(plate_complete) LIKE <placa>||'%'` parametrizado. `ORDER BY CREADO DESC, id DESC`, `LIMIT/OFFSET`, solo columnas públicas.
2. `count(*)` con el mismo `where`.
3. `soportesPublicosDeTramites(ids)` (`shared/soportes/soportes-publicos.ts`), con un número fijo de consultas para N ids:
   1. anclas: `soat_id` de los trámites, `flito_impuestos.id` y `flito_derechos_tramite.id` por `tramite_id IN ids`;
   2. impuestos compartidos por lote: `impuestosCompartidosConTramites(db, ids)`, variante aditiva de `impuestosCompartidosConTramite` con el mismo `nucleoHermanos` y `MISMA_COMPANIA`, `tB.id = ANY(ids)`, que devuelve también `tB.id`;
   3. origen del SOAT por lote (`DISTINCT ON (soat_id) … ORDER BY soat_id, CREADO, id`), el mismo criterio que `heredadoDelSoat`;
   4. `flito_soportes` vigentes (`soporteVigente()`), con `(soat_id|impuesto_id|derecho_id) IN anclas` y el tipo **en la lista blanca del origen** dentro del `where`, además de un filtro redundante en memoria (como `soportesDeSoat`);
   5. logística: SOLO las actas `punto='cliente'` (por los documentos con `tramite_id IN ids`), deduplicadas como en `soportesDeTramite`. La foto del propietario no se proyecta (§13.7).

   Devuelve `Map<tramiteId, SoportePublicoInterno[]>` ordenado por `subidoEn` descendente. No firma nada y no lee siigo, comprobantes ni conciliación.
4. `registroPii` (D13), que la ruta escribe con `logPiiAccessOrThrow` antes de `res.json`.

Lista blanca en el mismo archivo: `SOPORTES_PUBLICOS_TORRE_CLIENTE: Readonly<Record<OrigenSoporteTorreCliente, readonly string[]>>` (`logistica: ['acta_entrega']`: la foto de `flito_logistica_documentos` es la del propietario y queda fuera, §13.7) y `ORIGENES_SOPORTE_NO_PUBLICOS` con un motivo por entrada (`factura_electronica`, `comprobante`, `conciliacion`).

`registrosZipCliente(alc, ids)`: una consulta sobre `flito_tramites` con `id IN ids AND compania_id IN companiaIds`. Construye `RegistroZip` con placa, organismo (las mismas columnas que `registrosZipTramites`), `createdAt = CREADO`, `soatId`, `impuestoId`, `derechoId` (`flito_derechos_tramite.id`) y `tramiteId` (ancla de logística, §13.7). **Nunca** lleva `facturaVentaFlitId`, `fuente` ni `idFlit2`.

### 13.4 Archivos a crear/modificar (PR1, serial: contract → backend; un solo agente `danny`)

| Acción | Archivo |
|---|---|
| crear | `packages/shared-types/src/flito-torre-cliente-tramites.ts` (§13.2) |
| modificar | `packages/shared-types/src/index.ts` (reexport) |
| crear | `apps/api/src/shared/soportes/soportes-publicos.ts` (lista blanca + `soportesPublicosDeTramites`; ~220 líneas) |
| modificar | `apps/api/src/modules/flito-impuestos/impuesto-hermanos.ts` (aditivo: `impuestosCompartidosConTramites`) |
| modificar | `apps/api/src/modules/flito-torre/flito-torre.conjuntos.ts` (solo exportar `CREADO` o el helper de rango de «creados»; sin cambio de comportamiento) |
| crear | `apps/api/src/modules/flito-torre-cliente/flito-torre-cliente.public.comun.ts`: se extraen de `public.routes.ts` el middleware de cabeceras, `FECHA`, `camposRango`, el validador de placa, `responder`/`noValido`/`noDisponible`/`datosNoValidos`, `tokenDe`, `resolver`, `resolverActivo` y `responderError` (sin cambio de comportamiento) |
| modificar | `apps/api/src/modules/flito-torre-cliente/flito-torre-cliente.public.routes.ts` (importa lo común; `router.use('/tramites', tramitesRouter)` **después** del middleware de cabeceras) |
| crear | `apps/api/src/modules/flito-torre-cliente/flito-torre-cliente.tramites.service.ts` (`listarTramitesCliente`, `soporteDescargableCliente`, `registrosZipCliente`, los `registroPii`; ~250 líneas) |
| crear | `apps/api/src/modules/flito-torre-cliente/flito-torre-cliente.tramites.routes.ts` (los 3 endpoints, con una cabecera de RN `RN-TC-T1…` como la de `public.routes.ts`; ~200 líneas) |
| modificar | `apps/api/src/shared/middleware/rateLimiter.ts` (`torreClienteSoporteLimiter`; 875 líneas brutas y sin techo congelado; si `npm run lint` marca `max-lines`, los 4 limitadores de torre-cliente se mueven a `shared/middleware/rateLimiter.torre-cliente.ts`, reexportados) |
| modificar | `packages/shared-types/src/flito-estados.ts` (`TipoSoporteZip.DERECHO_TRANSITO` y `LOGISTICA_ENTREGA`, al final de `ORDEN_TIPOS_SOPORTE_ZIP`, §13.7) |
| modificar | `apps/api/src/shared/soportes/soportes-zip.ts` (`RegistroZip.derechoId`/`tramiteId`; `TIPOS_BD_POR_TIPO_ZIP[DERECHO_TRANSITO]`; `soportesDeLote` admite `flitoSoportes.derechoId`; rama de logística en `resolverEntradasZip`) |
| crear | `apps/api/src/shared/soportes/soportes-zip-logistica.ts` (lectura por lote de las actas `punto='cliente'` → entradas con `abrir()` en streaming; así `soportes-zip.ts`, con 770 líneas brutas, no crece de más) |
| verificar (sin cambio) | `flito-tramites.routes.ts`, `flito-impuestos.routes.ts`, `flito-impuestos.soporte-pdf.routes.ts` y `flito-soat.routes.ts`: siguen enumerando su subconjunto. Regla 7: el web (`SeccionSoportes.tsx`, `DescargarSoportesZip.tsx`, `DescargarSoporteImpuesto.tsx`) enumera sus opciones a mano y no recorre el catálogo; `npm run typecheck -w apps/web` lo confirma |
| regenerar | `contracts/openapi/flito-api.v1.yaml` con `npm run contrato:generar` (3 rutas nuevas; el CI falla sin ellas). Si el generador no recorre el subrouter, montar `tramitesRouter` en `app.ts` en `/api/public/torre-cliente/tramites` y declararlo |
| verificar | `apps/api/__tests__/services/frontera-enlace.centinela.test.ts`: el prefijo `/api/public/torre-cliente` ya está en `PUBLICOS`; solo se modifica si la centinela enumera rutas exactas |

Sin migración ni esquema (`albert`: N/A). Gates: `william` (rutas públicas nuevas, PII, descarga y limitador), `flit-code-review` y `max` B.

### 13.5 Tests P1 (los únicos que corre el impl; `max` B los re-ejecuta)

- **crear** `apps/api/__tests__/services/flito-torre-cliente-tramites.test.ts` (supertest):
  - aislamiento: el cliente A no ve los trámites del cliente B; la cabeza ve los de sus hijas y la hija sola no ve la cabeza; `compania` solo si es cabeza;
  - periodo por `CREADO`, todos los estados, paginación con `total`; placa por prefijo; `.strict()` rechaza `companiaIds`; rango de más de 24 meses → 400 `RANGO_EXCEDIDO`;
  - token mal formado, regenerado, torre inactiva o cliente inactivo → 404 idéntico en los 3 endpoints;
  - `/soporte`: un soporte de otro cliente → 404; un `tramiteId` propio con el `soporteId` de otro trámite → 404; un soporte de origen de dinero (`factura_electronica`, `comprobante_pago` aplicado con `soat_id`, `comprobante_pse`) → no aparece en la lista y su descarga → 404; un soporte válido → 200 con bytes, `nosniff` y `no-store`;
  - fallo cerrado: `logPiiAccessOrThrow` lanza → 503 sin filas (lista), sin bytes y con el stream destruido (`/soporte`), sin ZIP y con el temporal limpio (`/zip`);
  - `pii_access_log` con `resource_id` = cliente, `user_id` NULL, el conteo en `motivo` y sin token ni placa en ninguna columna;
  - ZIP: ids ajenos → 409; selección sin soportes → 409; más de `ZIP_SOPORTES_MAX_REGISTROS` → 400 con `codigo` `zip_demasiados_registros` (es el `status` de `ZipDemasiadosRegistrosError`, igual que en Gestión); `tipos` con `factura_venta` → 400.
- **crear** `apps/api/__tests__/services/soportes-publicos.test.ts`:
  - lista blanca origen × tipo;
  - **centinela**: cada literal `origen: '…'` de `soportes-consulta.ts` está en `ORIGENES_SOPORTE_TORRE_CLIENTE` o en `ORIGENES_SOPORTE_NO_PUBLICOS`;
  - **paridad**: para un trámite con SOAT compartido, impuesto compartido, derecho y logística, los `id` públicos son iguales a los de `soportesDeTramite(id, { conHermanos: true })` filtrados por la lista blanca;
  - lote: N trámites → número fijo de consultas (espía del ejecutor o conteo).
- **crear** `apps/api/__tests__/services/flito-soportes-zip-catalogo-ampliado.test.ts` (§13.7):
  - `derecho_transito`: sale el `derecho_tramite` vigente; no salen uno descartado ni un `comprobante_pago` con `derecho_id`;
  - `logistica_entrega`: sale solo el acta `punto='cliente'`; el acta de organismo nunca sale; el acta compartida sale una sola vez; un registro sin `tramiteId` no aporta entradas; la foto del propietario ni se proyecta ni se abre;
  - en `flito-torre-cliente-tramites.test.ts`: la foto del propietario no se lista, su id en `/tramites/soporte` da el 404 de enlace y no entra en el ZIP;
  - orden del PDF: liquidación → pago → SOAT → derecho → logística;
  - regresión de superficies: `POST /api/flito/tramites/soportes/zip` y `POST /api/flito/impuestos/soportes/zip` con `derecho_transito` o `logistica_entrega` → 400.
- **re-ejecutar** (tocan el ZIP compartido): `apps/api/__tests__/services/flito-soportes-zip.test.ts`, `flito-soportes-zip-consolidar.test.ts` y `flito-soportes-zip-coste.test.ts`.
- **ampliar** en `flito-torre-cliente-tramites.test.ts`: un ZIP público con `derecho_transito` + `logistica_entrega` → un PDF por trámite que los incluye.
- **re-ejecutar** (por la extracción a `public.comun.ts`): `apps/api/__tests__/services/flito-torre-cliente-publica.test.ts` y `flito-torre-cliente-export.test.ts`.
- `NODE_OPTIONS=--max-old-space-size=8192 npm run build:api` y `npm run build -w packages/shared-types`.

### 13.6 Notas operativas (backend)

1. Logs: nunca el body, el token, la placa, el `soporteId` ni el `storageKey`; solo el `enlaceId` y el nombre del error.
2. La lista y la descarga **deben** salir de `soportesPublicosDeTramites`. Prohibido un segundo filtro de dinero en la ruta.
3. `soportesDeTramite` y `/api/files` no se tocan.
4. Cardinalidad: si un trámite puede tener más de un `flito_impuestos` o `flito_derechos_tramite`, `soportesDeTramite` toma uno (`limit(1)`) y el lote los tomaría todos. Hay que verificarlo; si es N:1, alinear la paridad (Nota en el HANDOFF, no un Bug).
5. P10: no dejar ningún servidor vivo.

### 13.7 Ampliación del catálogo del ZIP (decisión de David, 2026-12-11)

**Valores nuevos** (`packages/shared-types/src/flito-estados.ts`), añadidos **al final** del orden:

```ts
DERECHO_TRANSITO: 'derecho_transito',     // flito_soportes.tipo = 'derecho_tramite' (TIPO_SOPORTE_DERECHO), ancla derecho_id
LOGISTICA_ENTREGA: 'logistica_entrega',   // acta de entrega al cliente: flito_logistica_actas punto='cliente' (PDF), ancla tramite_id
ORDEN_TIPOS_SOPORTE_ZIP = [FACTURA_VENTA, LIQUIDACION_IMPUESTO, PAGO_IMPUESTO, FACTURA_SOAT, DERECHO_TRANSITO, LOGISTICA_ENTREGA]
```

Al ir al final, el desempate y el orden de los cuatro tipos existentes no se mueven.

**`resolverEntradasZip`:**
- `RegistroZip` gana `derechoId?` y `tramiteId?` (ancla de logística; no se reutiliza `registroId`, porque su significado cambia según la superficie).
- Derecho: `TIPOS_BD_POR_TIPO_ZIP[DERECHO_TRANSITO] = [TIPO_SOPORTE_DERECHO]` y `soportesDeLote(flitoSoportes.derechoId, …)` en el mismo `Promise.all`. El recorte por tipo va en la consulta, igual que los recibos: un `comprobante_pago` con `derecho_id` no entra.
- Logística: `logistica_entrega` significa en todas partes **«acta de entrega al cliente»**. `soportes-zip-logistica.ts` lee por lote (`tramite_id IN anclas`):
  - solo las actas con `punto='cliente'`, deduplicadas por `acta_id` y ordenadas por `created_at, id`;
  - **la foto de `flito_logistica_documentos.foto_storage_key` no se lee**: es la foto del propietario embebida en el código de la LT (`schema/flito-logistica.ts`), un dato biométrico. Queda excluida del enlace público (lista, descarga y ZIP) por decisión de David (2026-12-11, AGENTS §16). El diseño original la tomaba por «foto del documento entregado»; el código lo desmintió en la implementación;
  - cada acta es una `EntradaZip` con `abrir()` en streaming (`getEntityDocumentStream`) y extensión `pdf` (el acta la genera FLITO).
  - Si esa tabla no guarda el tamaño, `bytes` = un cupo declarado por documento, una constante con nombre en ese archivo. El tope real lo sigue imponiendo `leerConTope` en la consolidación (422 con los bytes reales). No hay variable de entorno nueva.
- El 409 (sin entradas) y el 422 (presupuesto) siguen decidiéndose en el mismo punto.

**`consolidarPorRegistro`:** no cambia. El acta es un PDF y se añade como sus páginas. (Sin fotos de logística, la pregunta por su formato deja de aplicar.)

**Superficies internas (comportamiento sin cambio):**
- `flito-soat.routes.ts` fija `[FACTURA_SOAT]`.
- `flito-impuestos.routes.ts` y `flito-impuestos.soporte-pdf.routes.ts` hacen `z.enum([FACTURA_VENTA, LIQUIDACION_IMPUESTO, PAGO_IMPUESTO])`.
- `flito-tramites.routes.ts` hace `z.enum([FACTURA_VENTA, LIQUIDACION_IMPUESTO, PAGO_IMPUESTO, FACTURA_SOAT])`.
- Ninguna usa el enum entero, así que el tipo nuevo da 400 (caso de regresión en §13.5).
- `CARPETAS_ZIP_IMPUESTOS` es `Partial` y `SUFIJO_PDF_SOPORTE` es un literal sin `Record<TipoSoporteZip>`: no exigen entrada nueva.

### 13.8 Addendum 2026-12-17 — ZIP desde la misma fuente que la lista, y `/seleccion`

Corrige el ZIP incompleto (la lista mostraba soportes que el ZIP no traía). Detalle de la decisión: addendum de ADR-0058.

- **Fuente única:** el ZIP usa `soportesPublicosDeTramites` (la de la lista) filtrada por tipo; incluye impuestos compartidos y SOAT heredados. Módulo nuevo `flito-torre-cliente.tramites.zip.ts` (RN-TC-T12).
- **Estructura del ZIP:** `<placa> - <idFlit>/<nombre original>` (colisión de carpeta → sufijo `-2`; colisión de nombre → sufijo único). Un archivo por soporte, sin fusionar PDFs.
- **Catálogo:** 7 tipos (`TIPOS_ZIP_TORRE_CLIENTE`); el mapa `SOPORTES_POR_TIPO_ZIP_TORRE_CLIENTE` y `tipoZipDeSoporteTorreCliente(origen, tipo)` (shared-types) liga chips de la UI, lista y ZIP.
- **Cabeceras:** `X-Soportes-Incluidos` (archivos), `X-Soportes-Registros` (trámites con ≥1 archivo), `X-Soportes-Omitidos` (documentos encontrados e ilegibles). Seleccionados − registros = trámites que no aportaron nada (indistinguibles). Copy sugerido: «Incluimos {registros} de {seleccionados} trámites…».
- **`POST /tramites/seleccion`:** trámites del filtro con al menos un soporte ZIP-able; máx. 300 filas; `total`, `truncado`; lotes de 150; tope de revisión 3000. Alimenta «seleccionar todos del periodo».
- **Riesgo residual:** entre el sondeo y la emisión un documento puede dejar de leerse; se registra en log y se omite, y las cabeceras pueden quedar desfasadas en 1.
- **Límite:** `torreClienteExportLimiter` 15/15 min (compartido con el Excel).
