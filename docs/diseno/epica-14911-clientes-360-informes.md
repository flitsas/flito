# Diseño — Épica 14911 «Clientes 360 e informes a clientes con modelos configurables»

- **Modo:** full para la Épica (dos módulos nuevos, tablas y contratos nuevos, PII, IA, SMTP, Chromium). Este documento está alineado al plan técnico cerrado de la Épica y a las decisiones de David del 2026-12-11.
- **ADR:** [ADR-0061](../adr/ADR-0061-flito-informes-clientes-360-y-modelos-de-informe.md) (Propuesto).
- **Work item:** Épica ADO #14911, sin Features ni HUs. Trazabilidad y Deploy van sobre la Épica.
- **Tres PRs en serie** (cada uno se mergea a `develop` antes de empezar el siguiente):

  | PR | Rama | Alcance |
  |---|---|---|
  | (a) | `EPICA/14911-davidchica-ficha-360` | Ficha Cliente 360, solo lectura. Módulo `flito-clientes-360` |
  | (b) | `EPICA/14911-davidchica-informes-pdf` | Modelos de informe + generación de PDF + lista de informes. Módulo `flito-informes` |
  | (c) | `EPICA/14911-davidchica-informes-envio` | Correo + outbox + programación (cron). Módulo `flito-informes` |

- **Coexistencia:** todo es FLITO (`flito-*`, bajo `/api/flito/…`). No se tocan los legacy `fleet`, `vehicles`, `tramites` (`tramites_digitales`) ni `soat`.
- **Genérico multi-cliente:** los HTML de Tesla y Mobilize son solo referencia de forma. No hay ninguna lógica exclusiva de un cliente.
- **Nivel de detalle:** (a) a nivel de archivo (§2.10). (b) a nivel de archivo desde §3.7 (corte recomendado en dos PRs, (b1) API y (b2) UI). (c) a nivel de archivo desde §4.1 (corte recomendado en dos PRs, (c1) API y (c2) UI; preguntas en §4.10).

---

## 1. Contexto

| Pedido de la Épica | Qué hay hoy en el repo |
|---|---|
| Ficha por cliente: trámites por etapa, tiempos, organismos, quién radica | `flito-torre-cliente.bloques.ts` calcula, con el alcance de la concesión, `indicadores` (creados, aprobados, tasa, mediana/p90), `avance`, `antiguedad`, `tendencia`, `porOrganismo`, `porGestor` (con «Sin gestor»), `porEstado`, `porTipo`, `porCompania`, `soat`, `impuestos` y `derechos`. Cada bloque va en su sobre `ok \| error` (RN-11) y el tablero entero tiene caché de 60 s en Redis |
| Alertas del cliente | Bloque `alertas`: 7 alertas (`borrador_abandonado`, `sin_respuesta_organismo`, `soat_por_vencer`, `soat_sin_gestion`, `impuesto_sin_gestion`, `aprobado_sin_soporte`, `retenido`). Cada una ya trae `severidad: 'ok' \| 'atencion' \| 'critico'` y el pedido de detalle que abre `PanelDetalle` |
| Concesión: la cabeza incluye a sus hijas | `companiasDeConcesion(clienteId)` (`flito-jerarquia.concesion-sql.ts`): cabeza + hijas `vinculado`; la hija se ve sola |
| Hallazgos con IA | `tramites/anthropic.ts` → `anthropicPeticion` + catálogo `ia-consumo` |
| Correo con adjunto, outbox y cron | `services/email.ts` (`sendEmail` con `cc`/`attachments`) y el patrón completo de `flito-envio-soportes` (outbox con `SKIP LOCKED`, `reloj-bogota`, `lock`) |
| Almacenamiento | `services/storage.ts` (MinIO/S3) |
| PDF | Hoy solo `pdf-lib` (certificados). Para el informe se decidió Playwright + Chromium (§3.6) |

---

## 2. PR (a) — Ficha Cliente 360 (solo lectura)

### 2.1 Patrón reutilizado

- **Cifras:** `consultarTableroCliente` de `apps/api/src/modules/flito-torre-cliente/flito-torre-cliente.tablero.service.ts`, el mismo motor y la misma caché que el enlace público. La ficha no tiene SQL propio para las cifras, así que el número de la ficha y el del enlace coinciden por construcción (RN-TC-B1).
- **Detalle de una cifra («Ver cuáles →»):** `consultarDetalleCliente` de `flito-torre-cliente.detalle.service.ts`, con su lista blanca de columnas (sin dinero ni cédula).
- **Montaje y permisos:** igual que `flito-torre-cliente.routes.ts` (router con `authMiddleware` + `exigirFuncion`, montado sin `conAlcance`) y el árbol de permisos de `flito-envio-soportes` (`acciones-envio-soportes.ts`, `sql-envio-soportes.ts`, migración `0346_permisos_envio_soportes.sql` generada con `npm run permisos:seed`).

### 2.2 Contenido de la ficha

| Sección | Fuente | Nota |
|---|---|---|
| Encabezado + **salud** del cliente | `alertas` (§2.4) | Punto verde / naranja / rojo |
| **Alertas** | Bloque `alertas`: las 7 que ya calcula la torre del cliente | «Ver cuáles →» abre `PanelDetalle` con el pedido de detalle de la alerta. **Ninguna regla de alerta nueva** |
| Operación | `indicadores`, `avance`, `antiguedad`, `tendencia`, `porOrganismo`, `porEstado`, `porTipo`, `porCompania` (solo cabeza) | Mediana y p90, como las da el motor. La serie diaria es la de `tendencia` (≤ 31 días → por día, RN-TC-B4) |
| **Quién radica** | `porGestor` | **Con el nombre del gestor**, incluida la fila «Sin gestor». Es una vista interna (§2.6) |
| Servicios | `soat`, `impuestos`, `derechos` | Impuesto: año gravable + estado (el comprobante no trae vigencia). «Por vencer» a 30 días aplica **solo** al SOAT y solo en lo que la torre ya calcula |
| Su día en Operaciones | Pendiente (§2.8) | **Pregunta abierta para David**. No entra en (a) hasta que se decida |

Fuera de (a): la sección **Flota** (omitida por ahora), «Lo que vería el cliente» (pasó a #14682), modelos, PDF y correo.

### 2.3 Contrato HTTP

Prefijo `/api/flito/clientes-360`. Todas las rutas: `authMiddleware` + `exigirFuncion(<operación>)` + `Cache-Control: no-store`. Body validado con Zod `.strict()`. En el path solo va el id opaco `clients.id`. Ningún filtro con PII viaja en el query.

| Método y ruta | Operación | Entrada → salida | Registro PII |
|---|---|---|---|
| `GET /clientes` | `clients.clientes_360.ver` | Sin query → `ListaClientes360` | No (nombres de clientes y conteos) |
| `POST /clientes/:clienteId/ficha` | `clients.clientes_360.ver` | `ConsultaFicha360Body` (= `RangoTorreClienteBody`: `desde?`, `hasta?`) → `RespuestaFicha360` | No (agregados; ver §2.6 sobre los nombres de gestores) |
| `POST /clientes/:clienteId/detalle` | `clients.clientes_360.detalle` | `DetalleFicha360Body` (= `Omit<DetalleTorreClienteBody, 'token'>`) → `ResultadoDetalleTorreCliente` | **Sí**: `logPiiAccessOrThrow` con el usuario real **antes** de responder (proyecta placas). Falla cerrado (503) |

Errores: 400 (params, body o rango: `RANGO_EXCEDIDO`, `desde > hasta`) · 403 (sin la operación) · 404 `CLIENTE_NO_ENCONTRADO` (no existe o está borrado) · 503 `no_disponible` (fallan todos los bloques, o falla el registro PII en `detalle`). Un bloque en error **no** tumba los demás: viaja como `{ estado: 'error', motivo }` y la página lo pinta como estado de error con reintento.

**Tipos** (`packages/shared-types/src/flito-clientes-360.ts`, nuevo):

```ts
export const FUNCION_CLIENTES_360_VER = 'clientes_360.ver';
export const FUNCION_CLIENTES_360_DETALLE = 'clientes_360.detalle';

export const SALUDES_CLIENTE_360 = ['verde', 'naranja', 'rojo', 'sin_datos', 'desconocida'] as const;
export type SaludCliente360 = (typeof SALUDES_CLIENTE_360)[number];

export interface ClienteRef360 { id: number; nombre: string }
export interface ClienteLista360 extends ClienteRef360 {
  activo: boolean; esCabeza: boolean; padre: ClienteRef360 | null;   // padre = cabeza de la concesión si es hija `vinculado`
}
export interface ResumenAlertasCliente360 {
  salud: SaludCliente360;
  total: number;          // suma de las 7 alertas
  criticas: number;       // suma de las cuentas «crítico»
  porClave: Record<AlertaTorreCliente['clave'], number>;
}
export interface ListaClientes360 {
  hoy: string; rango: RangoFechasTorreCliente; generadoEn: string;
  clientes: ClienteLista360[];                                     // siempre llega (no depende del motor)
  resumen: BloqueTorreCliente<Record<number, ResumenAlertasCliente360>>;  // sobre ok|error: si falla, el selector lista sin orden por alertas
}

export interface ClienteFicha360 extends ClienteRef360 {
  activo: boolean; esCabeza: boolean; padre: ClienteRef360 | null;
  companias: ClienteRef360[];                                      // alcance de la concesión: cabeza primero
}
export type RespuestaFicha360 =
  | { estado: 'sin_datos'; cliente: ClienteFicha360; rango: RangoFechasTorreCliente; hoy: string }
  | { estado: 'activa'; cliente: ClienteFicha360; rango: RangoFechasTorreCliente; periodoAnterior: RangoFechasTorreCliente;
      hoy: string; generadoEn: string; salud: SaludCliente360; bloques: BloquesTorreCliente };

export type ConsultaFicha360Body = RangoTorreClienteBody;
export type DetalleFicha360Body = Omit<DetalleTorreClienteBody, 'token'>;
```

No se cambia ningún tipo existente de la torre del cliente: la ficha **reutiliza** `BloquesTorreCliente`, `BloqueTorreCliente`, `AlertaTorreCliente`, `RangoTorreClienteBody`, `DetalleTorreClienteBody` y `ResultadoDetalleTorreCliente`.

### 2.4 Salud del cliente (calculada)

La salud es la **peor severidad** de sus 7 alertas, usando la severidad que **ya** calcula el bloque `alertas` (`valor = 0 → ok`; `criticos > 0 → critico`; si no, `atencion`). No hay umbrales nuevos.

| Alerta | Naranja (`atencion`) | Rojo (`critico`) |
|---|---|---|
| `borrador_abandonado` | ≥ 1 | Alguno pasa del doble del umbral |
| `sin_respuesta_organismo` | ≥ 1 | Alguno pasa del doble del umbral |
| `soat_por_vencer` | ≥ 1 | Alguno vence en 7 días o menos |
| `soat_sin_gestion` | ≥ 1 | Alguno pasa del doble del umbral |
| `impuesto_sin_gestion` | ≥ 1 | Alguno pasa del doble del umbral |
| `aprobado_sin_soporte` | ≥ 1 | — (el motor no tiene «crítico»: tope naranja) |
| `retenido` | ≥ 1 | — (tope naranja) |

Salud del cliente: alguna roja → `rojo`; si no, alguna naranja → `naranja`; si no → `verde`. La concesión sin ningún trámite, SOAT, impuesto ni derecho → `sin_datos` (gris). El bloque `alertas` en error → `desconocida` (gris con «No disponible»). La regla vive en **una** función pura exportada del motor (`severidadAlerta(valor, criticos)` + `saludDe(alertas)`), y la usan la ficha y la lista, para que nunca diverjan.

### 2.5 Selector y lista de clientes con resumen de alertas (sin N+1)

La UI muestra una **tira de tarjetas** con los clientes ordenados por más alertas, y los que no caben siguen, con el mismo orden, en un **combobox** con el resumen de alertas de cada uno. El orden es: `criticas` desc → `total` desc → nombre. La lista entera (40+ clientes) llega en una respuesta y el combobox filtra en el navegador: no hay búsqueda por texto en el API, así que ningún nombre viaja como filtro.

**Coste del enfoque ingenuo:** el tablero completo por cliente (13 bloques, ~25–30 SQL) × 40 clientes ≈ 1 000–1 200 SQL por carga del selector. Se descarta.

**Diseño (RN-C360-R1..R6), `flito-clientes-360.resumen.service.ts`:**

- **R1. Clientes:** una consulta a `clients` (no borrados, activos) con `expresionesConcesion()` de `flito-jerarquia.concesion-sql.ts` para saber la cabeza de cada hija `vinculado`. Sale `ClienteLista360[]` y el mapa compañía → concesión.
- **R2. Con datos:** una consulta `UNION` de `SELECT DISTINCT compania_id` sobre `flito_tramites`, `flito_soat`, `flito_impuestos` y `flito_derechos_tramite` (la misma regla RN-10 del motor, pero en lote).
- **R3. Alertas por compañía, una sola pasada:** un contexto del motor con alcance `publico_companias` = todas las compañías con datos, el rango por defecto del motor (`resolverRangoCliente({}, hoy)`) y los mismos `valoresUmbrales()`. Por cada alerta, `contarPorDimension(conjunto, 'compania', OPCIONES_TABLERO[modo])`, y en las 5 alertas con «crítico», la misma llamada con el segmento `severidad = critico`. Son **≤ 12 SQL**, sin importar cuántos clientes haya.
- **R4. Plegado por concesión en memoria:** cabeza = suma de la cabeza y sus hijas `vinculado`; hija = sola. Es aditivo porque cada fila de los conjuntos tiene una sola `compania_id`. Un test de paridad compara el conjunto de compañías del plegado con `companiasDeConcesion(id)`.
- **R5. Severidad y salud** con la función pura de §2.4.
- **R6. Caché:** Redis, `claveCache('clientes-360-resumen', hoy, rango)`, el mismo TTL del motor (60 s), solo si todo salió bien (molde del tablero). Si Redis no está, se calcula igual (RN-TOR-M8).

**Coste:** en frío ≈ 1 + 1 + ≤ 12 ≈ **14 SQL** por carga (cada uno dentro de `enTorre`, con `statement_timeout`); en caliente, un `GET` de Redis. La ficha de un cliente cuesta lo mismo que hoy el enlace público, y comparte su caché.

**Cambio mínimo en el motor (no amplía métricas):** `contarPorDimension` (`flito-torre/flito-torre.conjuntos.ts`) recibe un parámetro opcional `segmentos` (hoy pasa `[]` a `fragmentoConjunto`), y `flito-torre-cliente.bloques.ts` exporta `severidadAlerta`/`saludDe` y el conjunto `CON_CRITICO` en vez de tenerlos internos. Ninguna cifra cambia, y lo comprueban los tests existentes del motor.

**Contingencia (decide `danny` con evidencia):** si algún conjunto de alerta no admite la dimensión `compania` en `exprAgrupable`, esa alerta se calcula por concesión con `calculosBloque.alertas` en tandas de 4 (`enTandas`) y se declara en el HANDOFF con el número real de SQL.

**Matiz que debe ver la UX:** las alertas en modo `rango` del resumen usan el periodo por defecto del motor. Si en la ficha el usuario cambia Desde/Hasta, esas cuentas pueden diferir de las de la tarjeta del selector. El copy de la tarjeta lo dice («periodo por defecto»).

### 2.6 Habeas Data (reglas 14 y 16)

- **Nombres de gestores en la ficha: sin `logPiiAccess`.** La regla 16 registra en `pii_access_log` las lecturas que proyectan columnas personales **del titular** (conductor, propietario, comprador). `nombre_gestor` es el nombre de un empleado o de un aliado de FLIT que hizo la gestión, no un dato del titular. Es el mismo criterio de ADR-0058 (RN-7), donde el propio cliente ya ve esos nombres en su enlace. Mitigaciones: la página es solo de `admin` por defecto, la respuesta va `no-store`, no se loguea el body, y el PDF al cliente (b) **no** lleva gestores por tipo (§3.6). `william` confirma esta conclusión en el gate de (a).
- **Detalle con placas: `logPiiAccessOrThrow`** antes de responder, con el usuario real y el motivo «Operaciones · Cliente 360». Si el registro falla → 503 sin filas (falla cerrado, igual que la exportación del Administrador de ADR-0058).
- La lista y la ficha no proyectan documento de cliente ni de titular. En la URL del web solo va el id del cliente.

### 2.7 Permisos, página y navegación

| Pieza | Valor |
|---|---|
| PageSlug | `flito_clientes_360`, label en `PAGES` «FLITO — Cliente 360», en el grupo `PAGE_GROUPS` «FLITO (SOAT e Impuestos)» junto a `flito_envios` |
| `ROLE_DEFAULT_PAGES` | **Sin fila** para ningún rol no-admin (igual que `flito_envios`) |
| Árbol de permisos | Ítem `flito_clientes_360` (clave `clientes_360`, `elemento: 'operaciones'`, el siguiente orden libre tras 120). Acciones: `ver` (lectura) → `clients.clientes_360.ver` · `ver_detalle` → `clients.clientes_360.detalle` (+ `apoyo: clientes_360.ver`) |
| Siembra | Migración `0351_permisos_clientes_360.sql` (la última en `develop` d6b0dbd0 es `0350_permisos_perfil_mfa_gestionar.sql`; **se renumera al integrar** si otra rama toma la 0351). Generada entre las marcas «ÁRBOL GENERADO» con `npm run permisos:seed -w apps/api -- --arbol clientes-360`, con el mismo patrón que la 0346: `INSERT … ON CONFLICT (codigo) DO UPDATE … WHERE … IS DISTINCT FROM` en `permisos_funciones`, y `admin` en `permisos_rol_funcion` vía `JOIN permisos_roles` (un ambiente sin el rol recibe 0 filas). Idempotente: se aplica dos veces (P6). Solo permisos, sin tablas |
| Ruta web | `/flito/clientes-360` (selector) y `/flito/clientes-360/:clienteId` (selector + ficha), las dos con `lazy()` + `ProtectedRoute page="flito_clientes_360"` (molde: `/flito/envios/config/:companiaId`) |
| Nav | `navEntradas.ts`, `section: 'operaciones'`, etiqueta «Cliente 360» |
| Enlace desde `/clients` | En la fila del cliente, «Cliente 360» → `/flito/clientes-360/<id>`, visible solo si `hasPage(user, 'flito_clientes_360')` |
| Rol `operaciones` | No existe (CF-12). No se nombra en ningún lado |

### 2.8 «Su día en Operaciones» — decidido: Opción 2 en (b)

La Épica la incluye (rutina por cliente: hora · tarea · «FLITO lo hace» / «Operaciones»), pero su forma no está decidida. Dos opciones concretas:

| | Opción 1 — Derivada de automatizaciones reales | Opción 2 — Lista editable por Operaciones |
|---|---|---|
| Qué muestra | Filas «FLITO lo hace» armadas con la configuración real por compañía: las horas de envío de soportes de la versión vigente de `flito-envio-soportes` (por compañía) y, desde (c), las programaciones de informes (`flito_informe_programaciones`) | Filas que Operaciones escribe: hora, tarea y responsable (`flito` \| `operaciones`) |
| Esquema | Ninguno. Un bloque más de la ficha, en su sobre `ok \| error` | Tabla nueva `flito_cliente_rutina` (`compania_id` FK, `hora time`, `tarea varchar(160)`, `responsable` CHECK, `orden`, auditoría y borrado lógico) + 3 rutas (listar, guardar, borrar) + la acción nueva `editar_rutina` en el ítem `flito_clientes_360` |
| Coste | S | M |
| Ventaja | Siempre es verdad: lo que dice es lo que FLITO ejecuta | Cubre las tareas manuales, que son la mitad de la rutina |
| Límite | La columna «Operaciones» queda vacía: no hay tareas manuales | El texto puede desactualizarse frente a lo que FLITO hace de verdad |
| PR | (a), sin tablas | (b), que ya trae esquema y los gates `albert` + `william`. (a) se queda sin tablas |

**Recomendación:** Opción 2 en el PR (b), mostrando además las filas de la Opción 1 como «FLITO lo hace» (de solo lectura, no editables). Así lo automatizado nunca miente y Operaciones solo escribe lo manual. **Decisión de David (2026-12-11): se acepta la recomendación.** La tarjeta «Su día en Operaciones» entra completa en el PR (b) (tabla `flito_cliente_rutina` + filas derivadas «FLITO lo hace»); el PR (a) **no** la pinta.

### 2.9 Diagrama de secuencia (a)

```mermaid
sequenceDiagram
  autonumber
  actor Op as Operaciones (admin)
  participant Web as web /flito/clientes-360
  participant R as flito-clientes-360.routes
  participant RS as resumen.service
  participant FS as ficha.service
  participant J as flito-jerarquia
  participant TC as flito-torre-cliente (motor)
  participant P as pii-audit
  Op->>Web: abre Cliente 360
  Web->>R: GET /clientes
  R->>RS: listarClientes360(hoy)
  RS->>RS: caché Redis (60 s)
  RS->>TC: contarPorDimension(alerta, 'compania') ×≤12 (una pasada)
  RS-->>Web: clientes[] + resumen {ok|error} (tira + combobox)
  Op->>Web: elige un cliente
  Web->>R: POST /clientes/:id/ficha {desde?, hasta?}
  R->>FS: consultarFicha360(id, rango)
  FS->>J: companiasDeConcesion(id) ([] → 404)
  FS->>TC: consultarTableroCliente (bloques ok|error, caché 60 s)
  FS-->>Web: RespuestaFicha360 + salud
  Op->>Web: «Ver cuáles →» en una alerta
  Web->>R: POST /clientes/:id/detalle {pedido}
  R->>TC: consultarDetalleCliente
  R->>P: logPiiAccessOrThrow ANTES de responder
  R-->>Web: filas (503 sin filas si falla el registro)
```

### 2.10 Archivos por bloque — PR (a)

Orden: **A0 contract-first** (un agente, en serie) → **A1 `danny`** ∥ **A2 `jiwoon`** (las dos llamadas `Agent` en el mismo mensaje, cada una en su worktree). Ningún archivo de A1 aparece en A2 ni al revés. A0 y A1 comparten la ruta y el contrato OpenAPI, pero van en serie.

#### A0 — Contract-first (`danny`, en serie)

| Archivo | Cambio |
|---|---|
| `packages/shared-types/src/flito-clientes-360.ts` | **Nuevo.** Los tipos y constantes de §2.3 |
| `packages/shared-types/src/index.ts` | Re-exportar `flito-clientes-360` |
| `packages/shared-types/src/permissions.ts` | `flito_clientes_360: 'FLITO — Cliente 360'` en `PAGES` (comentario Épica #14911, sin fila en `ROLE_DEFAULT_PAGES`) + en el grupo «FLITO (SOAT e Impuestos)» junto a `flito_envios` |
| `packages/shared-types/src/permisos-arbol/gestion.ts` | Ítem `flito_clientes_360` (acciones `ver`, `ver_detalle`) + su árbol, como el de `flito_envios` |
| `packages/shared-types/src/permisos-arbol/index.ts` | Incluir el árbol nuevo |
| `apps/api/src/modules/permisos/arbol/acciones-clientes-360.ts` | **Nuevo** (calco de `acciones-envio-soportes.ts`) |
| `apps/api/src/modules/permisos/arbol/sql-clientes-360.ts` | **Nuevo** (calco de `sql-envio-soportes.ts`) |
| Registro del árbol en `apps/api/src/modules/permisos/arbol/` (`expansion.ts`, `catalogo-operaciones.ts`, `catalogo.ts`, `inventario-guardas.ts`, `inventario.generado.ts`) | El mismo conjunto que se tocó al nacer el árbol de envío de soportes; solo lo que el test pida |
| `apps/api/src/scripts/generar-seed-permisos.ts` | `--arbol clientes-360` |
| `apps/api/src/db/migrations/0351_permisos_clientes_360.sql` | **Nuevo**, generado (§2.7). Numerar con el libre al integrar |
| `apps/api/src/modules/flito-clientes-360/flito-clientes-360.esquemas.ts` | **Nuevo.** Zod `.strict()`: params `clienteId`, cuerpo de ficha (reutiliza el validador de rango de torre-cliente si está exportado) y cuerpo de detalle |
| `apps/api/src/modules/flito-clientes-360/flito-clientes-360.routes.ts` | **Nuevo.** Cabecera con RN-C360-*, `authMiddleware`, `no-store`, las 3 rutas con `exigirFuncion`; los handlers responden **501** hasta A1 |
| `apps/api/src/app.ts` | `app.use('/api/flito/clientes-360', flitoClientes360Routes)` **sin** `conAlcance`, antes del router general `/api/flito`, con el comentario de torre-cliente |
| `contracts/openapi/flito-api.v1.yaml` | `npm run contrato:generar` |
| `apps/api/__tests__/services/flito-clientes-360-permisos.test.ts` | **Nuevo**: la salida del generador == bloque de la 0351 (calco de `flito-envio-soportes-permisos.test.ts`) |
| Tests de paridad de permisos existentes (`permisos-catalogo`, `permisos-menu-por-areas`, `permisos.paridad-reconduccion`, `permisos.reconduccion-cierre` y sus fixtures/helpers) | Solo los que fallen al nacer el ítem |

Verificación A0: `npm run build -w packages/shared-types` · `npm run test:shared-types` · `npm test -w apps/api -- __tests__/services/flito-clientes-360-permisos.test.ts <tests de paridad ajustados>` · 0351 aplicada dos veces sobre la BD local · `NODE_OPTIONS=--max-old-space-size=8192 npm run build:api`.

#### A1 — Backend (`danny`)

| Archivo | Cambio |
|---|---|
| `apps/api/src/modules/flito-clientes-360/flito-clientes-360.errors.ts` | **Nuevo.** `ClienteNoEncontradoError` (o re-export del de torre-cliente) |
| `apps/api/src/modules/flito-clientes-360/flito-clientes-360.resumen.service.ts` | **Nuevo.** `listarClientes360` (RN-C360-R1..R6) |
| `apps/api/src/modules/flito-clientes-360/flito-clientes-360.ficha.service.ts` | **Nuevo.** `consultarFicha360` (`resolverRangoCliente` + `companiasDeConcesion` + `consultarTableroCliente` + `ClienteFicha360` + `saludDe`) y `detalleFicha360` (`consultarDetalleCliente` + el registro PII con el motivo «Operaciones · Cliente 360») |
| `apps/api/src/modules/flito-clientes-360/flito-clientes-360.routes.ts` | Reemplazar los 501; `logPiiAccessOrThrow` antes de responder en `detalle`; mapeo de errores (404/400/503) |
| `apps/api/src/modules/flito-torre/flito-torre.conjuntos.ts` | `contarPorDimension(…, segmentos = [])` opcional (no rompe a quien ya la llama) |
| `apps/api/src/modules/flito-torre-cliente/flito-torre-cliente.bloques.ts` | Exportar `CON_CRITICO`, `severidadAlerta(valor, criticos)` y `saludDe(alertas)`; `calculosBloque.alertas` usa `severidadAlerta` (misma salida) |
| `contracts/openapi/flito-api.v1.yaml` | Volver a correr `contrato:generar` solo si cambió algún esquema de A0 |
| `apps/api/__tests__/services/flito-clientes-360.resumen.test.ts` | **Nuevo**: plegado cabeza + hijas `vinculado` (paridad con `companiasDeConcesion`), hija sola, salud por severidad (rojo/naranja/verde/`sin_datos`), orden (`criticas` → `total` → nombre), **paridad con la ficha** (para el periodo por defecto, `porClave` == valores del bloque `alertas` del mismo cliente), número de SQL independiente de N (spy), caché, fallo del motor → `resumen.estado = 'error'` con `clientes` presentes |
| `apps/api/__tests__/services/flito-clientes-360.ficha.test.ts` | **Nuevo**: cabeza con hijas / hija sola / borrado → 404 / `sin_datos` / delega en `consultarTableroCliente` (spy) / salud `desconocida` con `alertas` en error / `porGestor` con «Sin gestor» |
| `apps/api/__tests__/services/flito-clientes-360.routes.test.ts` | **Nuevo**: 401 / 403 por operación / 400 `.strict()` / `detalle`: `logPiiAccessOrThrow` antes de las filas y 503 sin filas si falla / `no-store` |
| Tests existentes del motor que cubren `contarPorDimension` y `calculosBloque.alertas` | Sin cambio de asertos: deben seguir en verde. `danny` los nombra en el HANDOFF y entran en P1 |

No toca nada de `apps/web`. **P1 de (a)** = `flito-clientes-360-permisos.test.ts` + `flito-clientes-360.resumen.test.ts` + `flito-clientes-360.ficha.test.ts` + `flito-clientes-360.routes.test.ts` + los tests del motor nombrados por `danny` + los de paridad de permisos que se ajustaron.

#### A2 — Frontend (`jiwoon`, tras el «ok» humano a la maqueta de `adiris`)

| Archivo | Cambio |
|---|---|
| `apps/web/src/lib/clientes360.ts` | **Nuevo.** Cliente vía `api.ts`: `listarClientes360`, `consultarFicha360`, `detalleFicha360`, con mensajes de error con copy pulido |
| `apps/web/src/pages/FlitoClientes360.tsx` | **Nuevo.** Página: selector + ficha; periodo con `PeriodoTorreCliente`; 4 estados por página y por bloque. En la URL solo el id del cliente |
| `apps/web/src/pages/clientes-360/SelectorClientes360.tsx` | **Nuevo.** Tira de tarjetas ordenadas por alertas + combobox con el resumen de alertas y la salud (con texto, no solo color); `<label>` asociado; si `resumen` viene en error, lista alfabética con aviso |
| `apps/web/src/pages/clientes-360/Ficha360.tsx` | **Nuevo.** Secciones de §2.2 reutilizando `components/torre-cliente/*`; «Ver cuáles →» abre `PanelDetalle` |
| `apps/web/src/components/torre-cliente/PanelDetalle.tsx` | La prop `token` pasa a `cargar(body) => Promise<ResultadoDetalleTorreCliente>` (+ `exportar?`), para que sirva en la ficha (autenticada) y en el enlace público |
| `apps/web/src/pages/PublicTorreCliente.tsx` | Adaptarse a la nueva firma de `PanelDetalle` (el token queda cerrado dentro de la función) |
| `apps/web/src/App.tsx` | `lazy()` + `ProtectedRoute page="flito_clientes_360"` para `/flito/clientes-360` y `/flito/clientes-360/:clienteId` |
| `apps/web/src/components/shell/navEntradas.ts` | Entrada `flito_clientes_360` → `/flito/clientes-360`, `section: 'operaciones'`, etiqueta «Cliente 360», keywords (cliente 360 ficha alertas salud concesion gestor organismo) |
| `apps/web/src/pages/Clients.tsx` | Enlace «Cliente 360» en la fila, con `hasPage(user, 'flito_clientes_360')` |
| `apps/web/e2e/tests/flito-clientes-360.spec.ts` | **Nuevo**: selector ordenado → ficha → un bloque en error no tumba los demás → «Ver cuáles →» abre el detalle → enlace desde `/clients`; usuario sin permiso no ve la entrada ni el enlace |
| `apps/web/src/content/ayuda/flito_clientes_360.md` + `apps/web/src/content/ayuda/catalogo.ts` | **Condicional:** solo si `flit-ayuda-flito` exige ficha para la página nueva (§2.11) |

Regresión obligatoria por el cambio de `PanelDetalle`: los specs existentes de la torre del cliente (`e2e/tests/torre-cliente-*.spec.ts`) + `npm run typecheck -w apps/web` + `npm run check:bundle` (la página pública no debe arrastrar el chunk de la ficha). Cerrar el servidor Vite antes del HANDOFF (P10).

**Integración (hilo):** A0 → A1 → A2 sobre `EPICA/14911-davidchica-ficha-360`; P1 sobre el conjunto; `npm run lint`.

### 2.11 Gates del PR (a) y riesgos

| Gate | ¿Dispara? | Motivo |
|---|---|---|
| `flit-code-review` | Sí | Siempre |
| `max` B | Sí | Matriz AC→TC sobre P1. Mutantes con sentido (≤ 3): severidad → salud (rojo/naranja), plegado de la concesión (hija `vinculado` incluida en la cabeza), orden de la lista |
| `william` | Sí | Rutas nuevas + nombres de gestores en una vista interna (§2.6) + `detalle` con placas y registro que falla cerrado + montaje sin `conAlcance` |
| `albert` | Sí | Migración de siembra 0351 (idempotencia; bloque generado == salida del generador) |
| `flit-ayuda-flito` | A evaluar con la skill | Por la matriz, un módulo sin ficha es N/A declarado. Si la skill pide ficha para una página nueva, el par `content/ayuda` es de A2 |

Riesgos:
- **Cambio en el motor compartido** (`contarPorDimension`, exportar la severidad): se mitiga con parámetro opcional, salida idéntica y los tests existentes del motor en P1.
- **`PanelDetalle` compartido** con el enlace público: se mitiga con los E2E de la torre del cliente en A2.
- **Caché de 60 s:** la ficha y el selector pueden ir hasta 60 s por detrás. Es la misma regla del enlace.
- **Alertas en modo `rango`:** la tarjeta del selector usa el periodo por defecto (§2.5). Si se le olvida a la UX, parecerá que las cifras no cuadran.

---

## 3. PR (b) — Modelos de informe + PDF + lista (nivel contrato)

### 3.1 Módulo, páginas y permisos

- Módulo `apps/api/src/modules/flito-informes/`, montado en `/api/flito/informes` sin `conAlcance`, todas las rutas con `authMiddleware` + `exigirFuncion`.
- PageSlugs: `flito_informes` «FLITO — Informes» (`/flito/informes`: lista + «Nuevo informe») y `flito_informes_modelos` «FLITO — Modelos de informe» (`/flito/informes/modelos`). Las dos en el grupo «FLITO (SOAT e Impuestos)», sin fila en `ROLE_DEFAULT_PAGES`, con `admin` por siembra en `permisos_rol_funcion` (migración de permisos de (b), con el mismo patrón que la 0351). Nav `operaciones`: «Informes» y «Modelos de informe».
- Operaciones del árbol: `informes.ver`, `informes.generar`, `informes.modelos.ver`, `informes.modelos.gestionar`. (c) suma `informes.enviar` y `informes.programar` en un tramo nuevo.

### 3.2 Tablas (las cuatro nacen en (b); (c) solo las cablea)

Esquema en `apps/api/src/db/schema/flito-informes.ts` (+ re-export en el barril `schema.ts`). Migraciones a mano, idempotentes, numeradas al integrar.

| Tabla | Columnas clave |
|---|---|
| `flito_informe_modelos` | `id uuid`, `nombre` (único sin distinguir mayúsculas entre los no eliminados), `secciones text[]` (CHECK ≥ 1 y dentro del catálogo), `indicadores text[]`, `requiere_revision`, `permite_programacion`, auditoría, `eliminado_en` (borrado lógico; nunca físico) |
| `flito_informes` | `id uuid`, `compania_id` FK `clients`, `modelo_id` NULL FK, `modelo_snapshot jsonb` (manda la instantánea), `periodo_desde`/`periodo_hasta date`, `origen` (`manual`\|`programado`), `programacion_id` NULL FK, `estado` (CHECK `generado`\|`por_revisar`\|`enviado`\|`error_envio`), `datos jsonb` (**solo agregados**, sin gestores ni PII), `hallazgos text` (editable), `hallazgos_origen` (`ia`\|`editado`\|`sin_ia`), `version`, `pdf_storage_key`, `pdf_sha256`, destinatarios del último envío (`para`/`cc text[]`), `generado_por_id` (NULL = programado), `generado_en`, `confirmado_por_id`/`confirmado_en`, `enviado_en`. Índice único del corte: `(programacion_id, periodo_desde, periodo_hasta) WHERE origen = 'programado'` |
| `flito_informe_programaciones` | `id`, `modelo_id`, `compania_id`, `frecuencia` (CHECK `diaria`\|`mensual`\|`trimestral`\|`semestral`\|`anual`), `dia_del_mes` (NULL si es diaria; si no, 1–28), `hora` (0–23, Bogotá), `activa`, `ultimo_corte_en`, `ultimo_resultado`, destinatarios y plantillas de asunto/cuerpo, auditoría |
| `flito_informe_outbox` | Cola de envío con el patrón `SKIP LOCKED` de `flito-envio-soportes`: `informe_id`, `informe_version`, `para`/`cc`, `asunto`, `cuerpo`, `estado`, `intentos`, `proximo_intento_en`, `error_codigo` (sin el mensaje crudo de SMTP), `creado_por_id`, `enviado_en` |

Dominio propio: ninguna fila del informe va a las tablas de envío de soportes.

### 3.3 Estados del informe

| Caso | Estado al generar | Envío |
|---|---|---|
| Manual, modelo sin `requiere_revision` | `generado` | Habilitado |
| Manual, modelo con `requiere_revision` | `por_revisar` | Solo tras confirmar (→ `generado`) |
| Programado (cualquier modelo) | `por_revisar` | Solo tras confirmar |
| Correo aceptado por SMTP | → `enviado` | Se puede reenviar |
| Fallo de SMTP | → `error_envio` (**no** `enviado`) | Se puede reintentar |

Confirma quien lo generó o cualquier otra persona con el permiso: no hay cuatro ojos. Eliminar un modelo no borra informes; sus programaciones quedan inválidas hasta que se les asigne otro modelo.

### 3.4 Contrato (b)

| Método y ruta | Operación | Notas |
|---|---|---|
| `GET /modelos` · `POST /modelos` · `PUT /modelos/:id` · `DELETE /modelos/:id` | `informes.modelos.ver` / `.gestionar` | Catálogo cerrado de secciones e indicadores en shared-types. `DELETE` lógico, y responde cuántas programaciones quedan sin modelo. `audit()` |
| `POST /informes/buscar` | `informes.ver` | Filtros en el body (compañía, estado, modelo, fechas) + paginación |
| `POST /informes` | `informes.generar` | `{ companiaId, modeloId, desde, hasta }`. Arma `datos` con el motor de la torre del cliente (sin `porGestor`), pide los hallazgos, renderiza el PDF, lo sube a S3 y fija el estado (§3.3). Limitador por usuario (IA + render) |
| `GET /informes/:id` · `GET /informes/:id/pdf` | `informes.ver` | El PDF sale de S3 (`application/pdf`, `inline`) |
| `PUT /informes/:id/hallazgos` | `informes.generar` | Edita el texto con control optimista (`version`), vuelve a renderizar y `version++` |
| `POST /informes/:id/confirmar` | `informes.generar` | `por_revisar → generado`. `audit()` |

### 3.5 Hallazgos con IA

`anthropicPeticion` sobre los agregados del periodo, **sin PII ni nombres de gestores**, con un proceso nuevo en el catálogo `ia-consumo` (y en `docs/contratos/ia-consumo.v1.md` en el mismo PR). Si Anthropic falla, se agota el tiempo o está degradado, los hallazgos quedan **vacíos y editables**: la generación del PDF **no** falla y el estado sigue la tabla de §3.3. Nunca se rellena con texto inventado ni se loguea el prompt.

### 3.6 PDF (Playwright + Chromium dentro de `apps/api`)

- **Motor:** `playwright-core` (+ Chromium) en el mismo proceso Node del API: HTML del molde → `page.pdf()`. `pdf-lib` **no** se usa para el informe al cliente (sigue en los certificados).
- **Moldes:** `apps/api/src/modules/flito-informes/moldes/`, derivados de la forma de los HTML de referencia (que no se leen en runtime ni se commitean). Se escriben como **módulos `.ts`** que devuelven el HTML con todo escapado (`escaparHtml`) y el CSS, las fuentes y los logos embebidos, porque `tsc -b` no copia archivos `.html` a `dist/`. Sin motor de plantillas nuevo. Secciones configurables por modelo sobre un conjunto fijo: portada, KPIs, visión general, ANS del equipo (agregado por tipo, **nunca** por funcionario), por OT, tipos de trámite, causales de rechazo, identidad FLIT 2.0, hallazgos y recomendaciones, notas metodológicas.
- **Endurecimiento** (lo revisan `william` y `tarhos`): un navegador por pod, lanzado bajo demanda; contexto con `javaScriptEnabled: false`; toda petición de red abortada (`route('**/*', abort)`) porque el HTML no necesita ninguna; `setContent` con tiempo máximo; un render a la vez por pod (semáforo); el modo de sandbox de Chromium en k3s lo decide `tarhos`.
- **Imagen:** el `Dockerfile` del API instala Chromium y sus dependencias (+300–400 MB de imagen; 150–300 MB de RAM por render). Hay que revisar el límite de memoria del pod en `flit-gitops`.
- **Dependencia nueva justificada (regla 4):** el repo ya usa Playwright (`@playwright/test` ^1.59 en `apps/web` para E2E). Pasa a dependencia de producción del API, con la misma versión menor fijada. La alternativa sin dependencia (`pdf-lib`) se descartó porque no da la fidelidad con el molde HTML que pidió David (ADR-0061).
- **Almacenamiento:** S3/MinIO con `services/storage.ts`, clave `${INFORMES_S3_PREFIX}<informeId>/v<version>.pdf` (`INFORMES_S3_PREFIX` por entorno, por defecto `informes/`; en DEV/QA en el configmap de `flit-gitops`, en PDN en el `.env`). Junto al informe se guardan la clave y el `sha256`. El binario no se versiona en git.
- **Pruebas:** el HTML del molde se prueba como texto (sin navegador): no debe contener ningún `nombre_gestor` del fixture ni el documento del cliente. Una prueba de render real con `pdftotext` queda condicionada a que haya Chromium en el runner.

### 3.7 Corte del PR (b) — recomendado: dos PRs del mismo bloque

**Estimación de líneas de producto** (sin tests, sin `contracts/openapi`, sin docs ni maquetas):

| Pieza | Líneas aprox. |
|---|---|
| Esquema Drizzle (`flito-informes.ts` + `flito-clientes-360.ts`) | 200 |
| Migraciones (4, §3.8) | 300 |
| shared-types (catálogo, tipos, permisos) | 300 |
| Árbol de permisos del API (acciones, SQL, registros) | 150 |
| `flito-informes` API (esquemas, rutas, errores, modelos, datos, generar, IA, render, almacenamiento, limitador) | 1 300 |
| Moldes `.ts` (10 secciones + CSS + logo SVG) | 700 |
| Rutina «Su día» backend (`flito-clientes-360`) | 200 |
| `Dockerfile` + `env.ts` | 20 |
| **Backend** | **~3 150** |
| UI Informes (lista, «Nuevo informe» en pasos, previa, hallazgos y confirmar) | 900 |
| UI Modelos de informe | 550 |
| Tarjeta «Su día en Operaciones» | 250 |
| `lib/`, `App.tsx`, nav | 200 |
| **Frontend** | **~1 900** |
| **(b) completo** | **~5 000** |

(b) pasa de ~1 500 líneas **y** mezcla backend de riesgo (esquema + dependencia nueva + Chromium en la imagen + IA) con UI: por `AGENTS.md` «Modo Feature» 4 se parte en **dos PRs**, que es el máximo.

| PR | Rama | Bloques | Título |
|---|---|---|---|
| **(b1)** | `EPICA/14911-davidchica-informes-pdf` (la rama ya creada, apilada sobre (a) #946) | B0 + B1: esquema, migraciones, shared-types, permisos y PageSlugs, API completa de modelos e informes, hallazgos IA, PDF, rutina «Su día» (API), `playwright-core`, `Dockerfile` | `EPICA 14911: Modelos de informe, PDF con Chromium y rutina del cliente en el API` |
| **(b2)** | `EPICA/14911-davidchica-informes-ui` (desde (b1)) | B2: páginas `/flito/informes`, `/flito/informes/modelos`, tarjeta «Su día en Operaciones», E2E y ayuda | `EPICA 14911: Pantallas de informes, modelos y Su dia en Operaciones de la ficha 360` |

**Por qué este corte:**
- Todo el riesgo (dependencia nueva, Chromium, imagen, IA, migraciones) queda en (b1) con sus gates (`william` + `albert`); (b2) es UI sobre un contrato ya fijado por B0, sin superficie sensible nueva.
- Encaja con el paralelismo de Modo Feature 10: tras B0, `danny` (B1) y `jiwoon` (B2) van en paralelo, cada uno en su worktree; B2 se integra en su propia rama apilada sobre (b1). (b1) es el ejemplo literal de la regla («backend/esquema primero»).
- **Alternativa descartada:** cortar por funcionalidad ((b1) modelos + rutina de punta a punta; (b2) generación + PDF de punta a punta). Cada PR sería usable solo, pero (b2) mezclaría UI con el riesgo de Chromium (justo lo que la regla quiere evitar) y el contrato B0 se partiría en dos (más migraciones que renumerar).
- **Límite asumido:** (b1) solo ya ronda 3 150 líneas y no se puede partir más (tope de 2 PRs). Mitigación: un commit por bloque lógico (B0 contrato · B1a modelos + rutina · B1b generar + IA + PDF + imagen), para que la revisión siga el orden.
- **Orden de merge:** (a) #946 → (b1) → (b2) → (c). En DEV, (b1) deja los PageSlugs en el panel de permisos sin página ni entrada de menú hasta (b2); es transitorio y no rompe nada. La sesión de evidencias DEV es una sola, con la Épica completa.

### 3.8 B0 — Contract-first (`danny`, en serie)

**Contrato delta de (b)** (además de §3.4; todo con `authMiddleware` + `exigirFuncion` + `no-store` + Zod `.strict()`):

| Método y ruta | Operación | Notas |
|---|---|---|
| `GET /api/flito/informes/clientes` | `informes.ver` | **Nuevo** respecto de §3.4. Lista `ClienteRef360[]` (no borrados, activos) para el paso «Cliente» y el filtro de la lista. Hace falta porque el usuario de Informes puede no tener `clientes_360.ver`. Reutiliza la consulta R1 de `flito-clientes-360.resumen.service.ts` (se exporta como `listarClientesBase()`); sin alertas ni motor |
| `GET /api/flito/clientes-360/clientes/:clienteId/rutina` | `clientes_360.ver` | `RutinaCliente360`: filas manuales + `automaticas` en su sobre `ok \| error` |
| `PUT /api/flito/clientes-360/clientes/:clienteId/rutina` | `clientes_360.rutina_editar` | `GuardarFilaRutinaBody` `{ id?, hora 'HH:MM', tarea 1–160, responsable, orden }`: crea o edita una fila. Tope de filas por compañía en el servicio (p. ej. 30). `audit()` |
| `DELETE /api/flito/clientes-360/clientes/:clienteId/rutina/:filaId` | `clientes_360.rutina_editar` | Borrado lógico. `audit()` |

**Ajuste a §3.6 (almacenamiento):** se reutiliza `uploadEntityDocument(INFORMES_S3_PREFIX, informeId, …)` / `getEntityDocumentStream(key)` de `services/storage.ts` en vez de añadir una función con la clave `…/v<version>.pdf`. La clave queda `<prefijo>/<informeId>/<timestamp>_<uuid>.pdf` (opaca, por informe) y la versión vive en la fila (`version`, `pdf_storage_key`, `pdf_sha256`). Así `storage.ts` (compartido) no se toca. `INFORMES_S3_PREFIX` por defecto `informes` (sin barra final: la pone la función).

| Archivo | Cambio |
|---|---|
| `apps/api/src/db/schema/flito-informes.ts` | **Nuevo.** Las 4 tablas de §3.2. CHECKs: `estado`, `origen`, `hallazgos_origen`, `frecuencia`, `dia_del_mes` (NULL si `diaria`, si no 1–28), `hora` 0–23, `version >= 1`, `periodo_hasta >= periodo_desde`, `secciones` con `cardinality >= 1` y `<@ ARRAY[…]` del catálogo (molde: `ck_flito_envio_soportes_config_horas`), `indicadores <@ ARRAY[…]`, `origen = 'programado' ⇔ programacion_id IS NOT NULL`, `generado_por_id IS NULL ⇒ origen = 'programado'`. Únicos: `lower(nombre) WHERE eliminado_en IS NULL` en modelos; el del corte `(programacion_id, periodo_desde, periodo_hasta) WHERE origen = 'programado'`. Índices de `buscar`: `(compania_id, generado_en DESC)`, `(estado, generado_en DESC)`; outbox `(estado, proximo_intento_en)` como el de envío de soportes. **Todas las FKs `onDelete: 'restrict'`** (modelo, cliente, usuarios, programación, informe del outbox): nada en cascada |
| `apps/api/src/db/schema/flito-clientes-360.ts` | **Nuevo.** `flito_cliente_rutina` (§2.8): `id`, `compania_id` FK `clients` restrict, `hora time`, `tarea varchar(160)` CHECK `btrim(tarea) <> ''`, `responsable` CHECK `flito \| operaciones`, `orden smallint`, `creado_por_id`/`creado_en`, `actualizado_por_id`/`actualizado_en`, `eliminado_por_id`/`eliminado_en`; índice `(compania_id, hora, orden) WHERE eliminado_en IS NULL` |
| `apps/api/src/db/schema.ts` | Re-exportar los dos archivos |
| `apps/api/src/db/migrations/0352_flito_informes.sql` | **Nuevo**, a mano, idempotente (`IF NOT EXISTS`, CHECKs con `DO $$ … $$` o `DROP … IF EXISTS` + `ADD`). Las 4 tablas |
| `apps/api/src/db/migrations/0353_flito_cliente_rutina.sql` | **Nuevo**, idem |
| `apps/api/src/db/migrations/0354_permisos_informes.sql` | **Nuevo**, generado con `npm run permisos:seed -w apps/api -- --arbol informes` (patrón 0346/0351; `admin` por `JOIN permisos_roles`) |
| `apps/api/src/db/migrations/0355_permisos_clientes_360_rutina.sql` | **Nuevo**, generado con `--arbol clientes-360` (ahora con `editar_rutina`). La 0351 **no se edita**: cuando (b1) se integre, (a) ya estará aplicada en DEV. El bloque es `ON CONFLICT … DO UPDATE … WHERE IS DISTINCT FROM`, así que repetir lo de la 0351 es inocuo |
| `packages/shared-types/src/flito-informes.ts` | **Nuevo.** `FUNCION_INFORMES_VER/GENERAR/MODELOS_VER/MODELOS_GESTIONAR`; `SECCIONES_INFORME` (`portada`, `kpis`, `vision_general`, `ans_equipo`, `por_ot`, `tipos_tramite`, `causales_rechazo`, `identidad_flit`, `hallazgos`, `notas_metodologicas`) con etiquetas; `INDICADORES_INFORME` (lista cerrada, **solo** de lo que ya dan `indicadores`/`avance`/`antiguedad`/`porTipo`/`porOrganismo` del motor: supuesto 1; `danny` fija las claves con los tipos del motor); `ESTADOS_INFORME`, `ORIGENES_INFORME`, `ORIGENES_HALLAZGOS`, `FRECUENCIAS_INFORME` (la tabla nace aquí aunque se cablee en (c)); `ModeloInforme`, `CuerpoModeloInforme`, `RespuestaBorrarModelo { programacionesSinModelo }`, `InformeResumen`, `InformeDetalle`, `BuscarInformesBody` + `PaginaInformes`, `GenerarInformeBody`, `EditarHallazgosBody { version, hallazgos }`, y **`DatosInforme`**: una forma por sección, **sin ningún campo** de gestor, documento, correo ni placa (la garantía de §3.6 es estructural); las secciones sin fuente son `{ estado: 'sin_dato', motivo }` (Q-2) |
| `packages/shared-types/src/flito-clientes-360.ts` | `FUNCION_CLIENTES_360_RUTINA_EDITAR`, `RESPONSABLES_RUTINA`, `FilaRutinaCliente360`, `FilaRutinaAutomatica`, `RutinaCliente360 { manuales; automaticas: BloqueTorreCliente<FilaRutinaAutomatica[]> }`, `GuardarFilaRutinaBody` |
| `packages/shared-types/src/index.ts` | Re-exportar `flito-informes` |
| `packages/shared-types/src/permissions.ts` | `flito_informes` y `flito_informes_modelos` en `PAGES` y en el grupo «FLITO (SOAT e Impuestos)»; sin fila en `ROLE_DEFAULT_PAGES` |
| `packages/shared-types/src/permisos-arbol/gestion.ts` | Ítems `flito_informes` (acciones `ver`, `generar` + apoyo `ver`) y `flito_informes_modelos` (`ver`, `gestionar` + apoyo `ver`); acción `editar_rutina` (+ apoyo `clientes_360.ver`) en el ítem `flito_clientes_360` |
| `packages/shared-types/src/permisos-arbol/index.ts` | Incluir el árbol de informes |
| `apps/api/src/modules/permisos/arbol/acciones-informes.ts` · `sql-informes.ts` | **Nuevos** (calco de `acciones-clientes-360.ts` / `sql-clientes-360.ts`) |
| `apps/api/src/modules/permisos/arbol/acciones-clientes-360.ts` · `sql-clientes-360.ts` | `accion.clientes_360.editar_rutina` |
| Registro del árbol (`expansion.ts`, `catalogo-operaciones.ts`, `catalogo.ts`, `inventario-guardas.ts`, `inventario.generado.ts`, y `sql-legado.ts`/`acciones-finanzas.ts` solo si el test lo pide, como en (a)) | Lo mismo que tocó (a) |
| `apps/api/src/scripts/generar-seed-permisos.ts` | `--arbol informes` |
| `apps/api/src/modules/flito-informes/flito-informes.esquemas.ts` | **Nuevo.** Zod `.strict()` espejo de los cuerpos de shared-types (params `id` uuid; `desde`/`hasta` con el validador de rango de torre-cliente; catálogo con `z.enum(SECCIONES_INFORME)`) |
| `apps/api/src/modules/flito-informes/flito-informes.routes.ts` | **Nuevo.** Cabecera con RN-INF-* (estados §3.3, sin gestores ni PII en el PDF, IA no bloquea, snapshot manda), todas las rutas de §3.4 + `GET /clientes` respondiendo **501** |
| `apps/api/src/modules/flito-clientes-360/flito-clientes-360.esquemas.ts` · `.routes.ts` | Esquemas y las 3 rutas de rutina en **501** |
| `apps/api/src/app.ts` | `app.use('/api/flito/informes', flitoInformesRoutes)` **sin** `conAlcance`, junto a `clientes-360` |
| `contracts/openapi/flito-api.v1.yaml` | `npm run contrato:generar` |
| `apps/api/__tests__/services/flito-informes-permisos.test.ts` | **Nuevo**: salida del generador == bloque de la 0354 |
| `apps/api/__tests__/services/flito-clientes-360-permisos.test.ts` | Compara contra la **última** migración del árbol (0355) |
| Tests de paridad de permisos (`permisos-catalogo`, `permisos-menu-por-areas`, `permisos.paridad-reconduccion`, `permisos.reconduccion-cierre` + fixtures/helpers) | Solo los que fallen |

Verificación B0: `npm run build -w packages/shared-types` · `npm run test:shared-types` · `npm test -w apps/api -- <los dos tests de permisos + paridad ajustados>` · cada migración nueva aplicada **dos veces** sobre la BD local ya migrada (P6) · `NODE_OPTIONS=--max-old-space-size=8192 npm run build:api` · `contrato:generar` sin diff pendiente. Números 0352–0355 provisionales: se renumeran con el siguiente libre al integrar.

### 3.9 B1 — Backend (`danny`)

| Archivo | Cambio |
|---|---|
| `apps/api/src/modules/flito-informes/flito-informes.errors.ts` | **Nuevo.** `ModeloNoEncontradoError`, `NombreModeloDuplicadoError` (409), `InformeNoEncontradoError`, `VersionDesactualizadaError` (409), `EstadoInvalidoError` (409), `ClienteSinDatosFiscalesError` (422, Q-4), `RenderOcupadoError` / `RenderFallidoError` (503) |
| `…/flito-informes.modelos.service.ts` | **Nuevo.** CRUD; `DELETE` lógico que responde cuántas programaciones quedan sin modelo; `audit()` en cada mutación |
| `…/flito-informes.datos.ts` | **Nuevo.** `armarDatosInforme(bloques, modelo)`: lista blanca bloque → sección. **Nunca lee `porGestor`**; «ANS del equipo» por tipo desde `porTipo`; «Por OT» = trámites creados (Q-3); identidad FLIT 2.0 y causales de rechazo → `sin_dato` con motivo (Q-2) |
| `…/flito-informes.estado.ts` | **Nuevo.** Función pura `estadoAlGenerar({ origen, requiereRevision })` (§3.3) |
| `…/flito-informes.hallazgos-ia.ts` | **Nuevo.** Prompt solo con cifras de `DatosInforme` + nombres de organismos y tipos (sin nombre del cliente, sin gestores, sin placas); `anthropicPeticion` con tiempo máximo (~25 s); registro `ia-consumo` `modulo='flito_informes'`, `proceso='hallazgos_informe'`. Cualquier fallo → `{ texto: '', origen: 'sin_ia' }`. No loguea prompt ni respuesta |
| `apps/api/src/modules/tramites/anthropic.ts` | Una línea: `'informe'` en `AnthropicOp` (no reutilizar `'chat'`: ensuciaría sus métricas). Único archivo compartido que toca B1 |
| `docs/contratos/ia-consumo.v1.md` | Fila FLITO `flito_informes` / `hallazgos_informe` (la columna `proceso` no tiene CHECK: no hay migración) |
| `…/moldes/informe-cliente.molde.ts` | **Nuevo.** Ensambla portada + secciones del `modelo_snapshot` → HTML completo. Sin `<script>`, sin URLs `http(s)://`; fuentes del sistema de la imagen (si `adiris` exige fuente de marca: `.woff2` en `moldes/recursos/` + `COPY` en el `Dockerfile`, patrón `src/db/data`) |
| `…/moldes/secciones/<seccion>.ts` (una por clave del catálogo) · `…/moldes/estilos.ts` · `…/moldes/recursos.ts` (logo SVG como texto) | **Nuevos.** Todo valor dinámico pasa por `escaparHtml` (reutilizar el helper existente si lo hay; si no, `moldes/escapar.ts`). Cada archivo ≤ 800 líneas. Derivados de la *forma* de los HTML de referencia; ningún texto, logo ni dato exclusivo de un cliente |
| `…/flito-informes.render.ts` | **Nuevo.** `renderizarPdf(html)`: navegador único por pod lanzado bajo demanda (`chromium.launch({ args: ['--disable-dev-shm-usage'] })`), relanzado si se desconecta y cerrado tras ~5 min sin uso; contexto nuevo por render con `javaScriptEnabled: false`; `route('**/*', r => r.abort())`; `setContent` con `timeout`; `page.pdf({ format: 'A4', printBackground: true })`; contexto cerrado siempre (`finally`); semáforo de 1 con espera máxima → `RenderOcupadoError`. Exporta `cerrarNavegadorInformes()` |
| `apps/api/src/server.ts` | Llamar `cerrarNavegadorInformes()` en el cierre ordenado, si existe; si no existe, no se crea aquí (Nota) |
| `…/flito-informes.almacenamiento.ts` | **Nuevo.** `subirPdf(informeId, buf)` → `{ key, sha256 }` con `uploadEntityDocument`; `leerPdf(key)` con `getEntityDocumentStream` |
| `apps/api/src/config/env.ts` · `apps/api/.env.example` | `INFORMES_S3_PREFIX` (default `informes`) y `INFORMES_RENDER_TIMEOUT_MS` (default 20 000) |
| `…/flito-informes.generar.service.ts` | **Nuevo.** `generarInforme({ companiaId, modeloId, desde, hasta, origen, programacionId?, usuarioId \| null })` (la firma ya sirve al cron de (c)): cliente con documento y nombre (Q-4) → `companiasDeConcesion` → rango (tope del motor: 24 meses) → `consultarTableroCliente` → `armarDatosInforme` → hallazgos IA → `estadoAlGenerar` → molde → render → S3 → `INSERT` con `modelo_snapshot`. Id `uuid` generado antes de subir; si el `INSERT` falla, borrado del objeto con mejor esfuerzo |
| `…/flito-informes.service.ts` | **Nuevo.** `buscarInformes` (filtros del body, paginado), `obtenerInforme`, `streamPdf`, `confirmarInforme` (`UPDATE … WHERE estado = 'por_revisar'`; si no, 409), `editarHallazgos` (`UPDATE … WHERE version = :v`; si no, 409 → re-render → `version + 1`, `hallazgos_origen = 'editado'`, estado sin cambio). `audit()` en confirmar y editar |
| `…/flito-informes.limitador.ts` | **Nuevo.** `rateLimit` con `makeStore('informes-generar')`, `userOrIpKey`, `frenoConRastro` (de `shared/middleware/rateLimiter.ts`) para `POST /informes` y `PUT /informes/:id/hallazgos` |
| `…/flito-informes.routes.ts` | Reemplazar los 501; mapeo de errores; PDF con `application/pdf`, `inline`, nombre de archivo opaco (`informe-<id>.pdf`) |
| `apps/api/src/modules/flito-clientes-360/flito-clientes-360.resumen.service.ts` | Exportar `listarClientesBase()` (R1), sin cambiar su salida |
| `apps/api/src/modules/flito-clientes-360/flito-clientes-360.rutina.service.ts` | **Nuevo.** `listarRutina` (manuales + `automaticas`: por cada compañía del alcance con `configAbierta(companiaId)` en marcha de `flito-envio-soportes`, una fila «FLITO lo hace · Envío de soportes por correo» por hora; en su sobre `ok \| error`). Las programaciones de informes **no** se derivan hasta (c): en (b) no hay cron que las ejecute y la fila mentiría. `guardarFilaRutina`, `borrarFilaRutina`, `audit()` |
| `…/flito-clientes-360.routes.ts` | Reemplazar los 501 de rutina |
| `apps/api/package.json` · `package-lock.json` · `apps/api/Dockerfile` | §3.11 |
| Tests (`apps/api/__tests__/services/`) | **Nuevos:** `flito-informes.modelos.test.ts` · `flito-informes.estado.test.ts` (tabla §3.3) · `flito-informes.datos.test.ts` (sin `porGestor`, `sin_dato`) · `flito-informes.molde.test.ts` (HTML como texto: ningún `nombre_gestor` del fixture, ni documento del cliente, `<script>` de los hallazgos escapado, sin `http`) · `flito-informes.hallazgos-ia.test.ts` (prompt sin PII; error/timeout/degradado → vacío; sin log) · `flito-informes.generar.test.ts` (render y S3 mockeados; 422 Q-4; snapshot) · `flito-informes.render.test.ts` (navegador mockeado: JS apagado, red abortada, semáforo, contexto cerrado en error) · `flito-informes.render-real.test.ts` (condicionado, §3.11) · `flito-informes.routes.test.ts` (401/403 por operación/400 `.strict()`/409 versión/429/`no-store`/cabeceras del PDF) · `flito-clientes-360.rutina.test.ts` |

**P1 de (b1)** = los tests nuevos de esta tabla + los dos de permisos + los de paridad ajustados + `flito-clientes-360.resumen.test.ts` (por el export).

### 3.10 B2 — Frontend (`jiwoon`, tras el «ok» humano a la maqueta de `adiris`)

| Archivo | Cambio |
|---|---|
| `apps/web/src/lib/informes.ts` | **Nuevo.** Vía `api.ts`: clientes, modelos (CRUD), buscar, generar, obtener, PDF como `Blob`, confirmar, editar hallazgos. Copy pulido por motivo (409 versión, 422 sin datos fiscales, 429, 503 render) |
| `apps/web/src/lib/clientes360.ts` | `listarRutina`, `guardarFilaRutina`, `borrarFilaRutina` |
| `apps/web/src/pages/FlitoInformes.tsx` | **Nuevo.** Lista con filtros (en el body de `buscar`, nunca en la URL), estado con texto, paginación, «Nuevo informe». 4 estados |
| `apps/web/src/pages/informes/NuevoInforme.tsx` | **Nuevo.** Pasos: cliente → modelo y fechas → previa. **Sin** correo ni programación (es (c)) |
| `apps/web/src/pages/informes/DetalleInforme.tsx` | **Nuevo.** Previa con `components/flit/VisorPdf.tsx`, hallazgos editables (control de versión; 409 → recargar), «Confirmar» si `por_revisar`. Lo usan el paso 3 y la ruta `/flito/informes/:informeId` (id `uuid` opaco) |
| `apps/web/src/pages/FlitoInformesModelos.tsx` · `apps/web/src/pages/informes/FormularioModelo.tsx` | **Nuevos.** Lista + alta/edición (secciones e indicadores del catálogo, `requiere_revision`, `permite_programacion`); borrar con el aviso de programaciones sin modelo |
| `apps/web/src/pages/clientes-360/SuDiaOperaciones.tsx` | **Nuevo.** Tarjeta: filas por hora; «FLITO lo hace» de solo lectura, manuales editables solo con `clientes_360.rutina_editar`; la sección automática en error no tumba las manuales |
| `apps/web/src/pages/clientes-360/Ficha360.tsx` | Montar la tarjeta |
| `apps/web/src/App.tsx` | `lazy()` + `ProtectedRoute`: `/flito/informes` y `/flito/informes/:informeId` (`flito_informes`), `/flito/informes/modelos` (`flito_informes_modelos`) |
| `apps/web/src/components/shell/navEntradas.ts` | «Informes» y «Modelos de informe», `section: 'operaciones'` |
| `apps/web/e2e/tests/flito-informes.spec.ts` · `flito-informes-modelos.spec.ts` | **Nuevos** (API mockeada con `page.route`) |
| `apps/web/e2e/tests/flito-clientes-360.spec.ts` | Casos de «Su día» (con y sin permiso de edición; automáticas en error) |
| `apps/web/src/content/ayuda/flito_informes.md` · `flito_informes_modelos.md` · `catalogo.ts` · `apps/api/src/modules/flito-dr-flit/ayuda/fichas-ayuda.generated.ts` | Según `flit-ayuda-flito`. El `.generated.ts` está bajo `apps/api` pero solo lo toca B2 (se regenera, como en (a)) |

**Archivos compartidos entre B1 y B2: ninguno.** El contrato (shared-types, `contracts/openapi`) es solo de B0. `Ficha360.tsx` y `lib/clientes360.ts` (de (a)) los toca solo B2; `flito-clientes-360.*` del API, solo B0/B1. Cerrar Vite antes del HANDOFF (P10).

### 3.11 Dependencia, imagen y CI

- **`apps/api/package.json`:** `"playwright-core": "1.65.2"` en `dependencies`, fijado exacto. Es la versión que el lockfile ya resuelve para el `@playwright/test` `^1.59.1` de `apps/web` (`package-lock.json`, entrada `node_modules/playwright-core`): una sola copia en `node_modules` y la misma revisión de Chromium que usan los E2E. Subir uno obliga a subir el otro. `playwright-core` no descarga navegadores al instalarse.
- **`apps/api/Dockerfile` (etapa `runtime`, después de `npm ci --omit=dev …` y antes de `USER node`):**
  ```dockerfile
  ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
  RUN PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD= npx --no-install playwright-core install --with-deps --only-shell chromium \
      && rm -rf /var/lib/apt/lists/*
  ```
  `--only-shell` instala solo `chromium-headless-shell` (suficiente para `page.pdf()` en headless y más liviano). `--with-deps` trae las librerías del sistema y fuentes en Debian 12 (base `node:22-bookworm-slim`, soportada). El `chown -R node:node /app` no cubre `/ms-playwright`: comprobar que `node` la lee. Se descarta el `chromium` de apt + `executablePath`: su versión no va atada a la del protocolo de `playwright-core`. Verificación antes del PR: `docker build -f apps/api/Dockerfile .` (proceso pesado: uno a la vez).
- **Runtime:** `--disable-dev-shm-usage` evita depender del `/dev/shm` de 64 MB del pod. Chromium escribe en `/tmp`: si el pod usa `readOnlyRootFilesystem`, necesita un `emptyDir` en `/tmp`. Playwright lanza con `chromiumSandbox: false` por defecto; la mitigación es JS apagado + red abortada + solo HTML propio escapado.
- **`flit-gitops` (lo hacen `tarhos`/humano, no este PR):** límite y request de memoria del pod del API en `flito-dev`/`flito-qa` y en PDN (+300–400 MB para un render a la vez); `INFORMES_S3_PREFIX` en `configmaps.yaml` (DEV/QA) y en el `.env` de PDN (opcional: el default funciona); `emptyDir` en `/tmp` si aplica; la decisión de sandbox. Mismo bucket y credenciales de `storage.ts`: sin secreto nuevo.
- **CI:** los shards de `test-api` corren con `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: '1'` y sin navegador; solo `e2e-visor-pdf` (de `apps/web`) instala Chromium. Por eso `flito-informes.render-real.test.ts` va con `describe.skipIf(!navegadorDisponible())`: en CI se salta y en local corre (la máquina de desarrollo ya tiene esa revisión en `~/.cache/ms-playwright` por los E2E). `max` lo ejecuta en P1 y lo declara. Ese hueco de CI solo se cierra con un job nuevo (molde `e2e-visor-pdf` + `playwright-core install chromium`), que es un cambio de `ci.yml`: queda como decisión del humano, fuera de este PR.

### 3.12 Gates de (b1) y (b2)

| Gate | (b1) | (b2) |
|---|---|---|
| `flit-code-review` | Sí | Sí |
| `max` B | Sí. P1 de §3.9 + `render-real` en local. **Mutantes (3):** M1 `estadoAlGenerar` ignora `requiereRevision` → lo mata «manual + modelo con revisión → `por_revisar`» · M2 `armarDatosInforme` copia `porGestor` a «ANS del equipo» → lo mata el test del molde «ningún nombre de gestor ni documento del fixture» · M3 el fallo de IA devuelve texto de relleno o propaga el error → lo mata «IA degradada → hallazgos `''`, origen `sin_ia`, PDF generado» | Sí. Specs E2E de §3.10. Mutantes: no aplica (UI) |
| `william` | **Siempre:** `playwright-core` (`npm audit --omit=dev`), Chromium en la imagen, `escaparHtml` en todo valor del molde, red bloqueada y JS apagado en el render, prompt de IA sin PII ni gestores y sin log, limitador en generar y editar, rutas nuevas con `exigirFuncion` y montaje sin `conAlcance`, PDF de S3 solo con `informes.ver`, `tarea` de la rutina como texto escapado | N/A — solo `apps/web`, sin rutas de API, dependencias ni PII nuevas (la rutina es texto operativo y se pinta como texto) |
| `albert` | Sí: CHECKs (estados, origen, frecuencias, catálogo, coherencia `origen`/`programacion_id`/`generado_por_id`), índice único del corte, único de nombre sin distinguir mayúsculas entre no eliminados, FKs `restrict` (sin cascada), índices de `buscar` y del outbox, idempotencia de las 4 migraciones, bloques generados == generador | N/A — sin esquema |
| `flit-ayuda-flito` | N/A — BACKEND-only | Aplica (páginas nuevas `flito_informes`, `flito_informes_modelos` y tarjeta nueva en la ficha) |
| `adiris` | — | Maqueta de Informes (lista, pasos, previa), Modelos y «Su día» con «ok» de David **antes** de B2 (la v4 dejó «Su día» como hueco) |

### 3.13 Riesgos de (b) y preguntas para David

**Riesgos (técnicos, con mitigación):**
- **Memoria del pod:** 150–300 MB por render. Un render a la vez, navegador cerrado por inactividad y límite revisado en `flit-gitops` antes de (b1) en DEV. Sin eso, el riesgo es un OOMKill del API entero.
- **Tiempo de `POST /informes`:** IA (≤ 25 s) + render (≤ 20 s) caben en los 90 s de `api.ts`. Si la IA se degrada, el informe sale igual.
- **Objetos huérfanos en S3** si falla el `INSERT` tras subir: borrado con mejor esfuerzo. Las versiones anteriores del PDF se conservan; su retención no está definida (Nota, no bloquea).
- **CVEs de Chromium:** el calendario de parches va atado a subir `playwright-core` junto con `@playwright/test`.
- **Catálogo con CHECK:** añadir una sección o indicador exige una migración nueva. Es lo esperado en un catálogo cerrado.
- **(b1) > 1 500 líneas** sin poder partirse más: commits por bloque y orden de revisión B0 → B1a → B1b.
- **Permisos de (a):** la acción `editar_rutina` va en la 0355 y el test de permisos de clientes 360 pasa a comparar con ella; la 0351 no se toca.

**Preguntas que cambian el producto (no están en §7):**

| # | Pregunta | Recomendación |
|---|---|---|
| Q-b1 | Informe **manual** de un cliente sin datos en el periodo: ¿no se genera (422 «Sin datos en el periodo»), o sale un PDF con todas las secciones en «Sin dato»? | 422, coherente con el corte programado de §4, que tampoco genera un PDF vacío |
| Q-b2 | Hallazgos vacíos (la IA falló y nadie escribió): ¿se puede **confirmar** un `por_revisar` así? ¿Y qué muestra el PDF de un manual sin revisión que nace `generado` con hallazgos vacíos? | Si el modelo incluye la sección `hallazgos`, confirmar exige texto no vacío (el plan dice «Operaciones siempre edita al confirmar»). El manual sin revisión mantiene §3.3, y su PDF muestra «Sin hallazgos registrados para este periodo» |
| Q-b3 | «Su día» en la ficha de una **cabeza** de concesión: ¿incluye las filas de sus hijas `vinculado`? | Manuales: solo las de la compañía abierta (se editan donde se ven). «FLITO lo hace»: de toda la concesión, con el nombre de la hija, igual que el alcance del resto de la ficha |

**Decisiones de David para (b) (2026-12-11, «vamos con las recomendaciones»; mandan sobre Q-b1–Q-b3):**

| # | Decisión |
|---|---|
| D-b1 | Nuevo informe en **una página** (cliente, modelo, periodo, «Generar»); la previa vive en el detalle del informe |
| D-b2 | Informe manual sin operación del cliente en el periodo → **422 `INFORME_SIN_DATOS`**, no se genera PDF |
| D-b3 | Hallazgos vacíos: **se puede confirmar**; la sección «Hallazgos» se **omite del PDF** (reemplaza la recomendación de Q-b2) |
| D-b4 | Editar hallazgos de un informe ya confirmado → sigue `generado`, PDF nuevo con `version + 1` |
| D-b5 | Cliente sin documento o sin nombre: la UI **avisa al elegirlo** (`ClienteInforme.datosFiscalesCompletos`); `POST /informes` sigue con 422 |
| D-b6 | Mismo cliente + modelo + periodo ya generado: **aviso sin bloquear** (la UI consulta `buscar` antes de generar) |
| D-b7 | El filtro de fechas de la lista va por el **periodo del informe** (solapamiento), no por `generado_en` |
| D-b8 | Modelos: portada siempre; secciones en **orden fijo** del catálogo; indicadores solo con la sección KPIs activa y **al menos uno** |
| D-b9 | ANS en el PDF: solo tiempos (mediana y p90), sin metas |
| D-b10 | Logo de FLIT (la empresa) en el PDF, sin pie de producto |
| D-b11 | «Su día» en una concesión: automáticas de cabeza + hijas con su nombre; manuales solo de la compañía abierta y siempre responsable «Operaciones»; reordenar a mano solo entre filas de la misma hora (coincide con Q-b3) |
| D-b12 | Topes: hallazgos **4 000** caracteres, 30 tareas por compañía, 160 caracteres por tarea |
| D-b13 | Para (c): no se puede apagar «Permite programación» en un modelo con programaciones activas (409 con mensaje) |

**Pendiente humano (no de producto):** el job de CI para el render real (§3.11) y los cambios de `flit-gitops` (memoria, `INFORMES_S3_PREFIX`, `/tmp`, sandbox), que son de `tarhos`.

---

## 4. PR (c) — Correo + programación (nivel contrato)

- **Envío:** `POST /informes/:id/enviar` (`informes.enviar`) con `{ para (1–10), cc? (≤ 10), asunto, cuerpo (texto plano, escapado a HTML) }`. Solo desde `generado`, `enviado` (reenvío) o `error_envio` (reintento). Encola una fila en `flito_informe_outbox` con la versión vigente del PDF. Sin `SMTP_FROM` → 503. La lectura de destinatarios es PII: lleva `logPiiAccess`, con el patrón de ADR-0060.
- **Programaciones:** `POST /programaciones/buscar` · `POST /programaciones` · `PUT /programaciones/:id` · `DELETE /programaciones/:id` (`informes.programar`). 422 si el modelo no permite programación.
- **Cron** (`flito-informes.cron.ts`, patrón de `flito-envio-soportes`: `withLock` + `reloj-bogota`, apagado por defecto con una puerta de entorno): (1) genera los cortes vencidos en estado `por_revisar`; (2) vacía el outbox con `SKIP LOCKED` → `sendEmail` con el PDF de S3 como adjunto → `enviado`, o `error_envio` cuando se agotan los intentos.
- **Regla del corte** (función pura `cortesVencidos`, probada con una tabla de casos):

  | Frecuencia | Disparo (Bogotá) | Rango del corte |
  |---|---|---|
  | diaria | todos los días a la hora `H` | el día anterior |
  | mensual | día `D` de cada mes, hora `H` | el mes calendario anterior |
  | trimestral | día `D` de ene/abr/jul/oct, hora `H` | el trimestre calendario anterior |
  | semestral | día `D` de ene/jul, hora `H` | el semestre calendario anterior |
  | anual | día `D` de enero, hora `H` | el año calendario anterior |

  La clave de idempotencia es `(programacion_id, periodo_desde, periodo_hasta)`. Como sale solo del instante programado, dos latidos, dos pods o un reinicio dan la misma clave (`INSERT … ON CONFLICT DO NOTHING`). Se recuperan los cortes perdidos dentro de una ventana de 72 h. Un corte sin datos del cliente no genera un PDF vacío: queda en `ultimo_resultado`.

### 4.1 Corte recomendado: dos PRs, (c1) API y (c2) UI

Nivel archivo, escrito sobre el código ya integrado: (b1) en `develop` (`53bfa52b`) y (b2) en `eac25fbe`. Migraciones en `develop` hasta la **0355** (`git ls-tree origin/develop apps/api/src/db/migrations/`).

**Estimación de líneas de producto** (sin tests, sin `contracts/openapi`, sin docs ni maquetas):

| Pieza | Líneas aprox. |
|---|---|
| C0: shared-types (tipos de envío y de programación, errores, operaciones, árbol), 2 migraciones, árbol de permisos del API, esquemas Zod, rutas en 501 | 450 |
| C1: envío (servicio, correo, outbox, desenlace), cortes, programaciones, cron, rutas, `env`/`server`, «Su día» | 1 250 |
| **Backend (c1)** | **~1 700** |
| C2: `lib/informes.ts`, diálogo «Enviar al cliente», detalle (acciones por estado y envío en curso), pestaña «Programaciones» (lista y panel), lista (chips), ruta, ayuda | 1 050 |
| **Frontend (c2)** | **~1 050** |
| **(c) completo** | **~2 750** |

Con más de ~1 500 líneas, y con riesgo de backend (SMTP hacia clientes, cron, PII de destinatarios, migración) mezclado con UI, aplica «Modo Feature» 4: **dos PRs**, el mismo corte que en (b).

| PR | Rama | Bloques | Título |
|---|---|---|---|
| **(c1)** | `EPICA/14911-davidchica-informes-envio` (la rama de este worktree, apilada sobre (b2) `eac25fbe`) | C0 + C1 | `EPICA 14911: Envio de informes por correo con outbox y programacion de cortes en el API` |
| **(c2)** | `EPICA/14911-davidchica-informes-envio-ui` (desde (c1)) | C2 | `EPICA 14911: Pantallas para enviar informes al cliente y programar cortes periodicos` |

- **Orden de merge:** (b2) → (c1) → (c2). Con (c1) en DEV y sin (c2), el envío solo existe por API y el cron va apagado (`INFORMES_CRON` sin valor); es transitorio y no rompe nada.
- **Paralelismo:** C0 va en serie (`danny`). Después, `danny` (C1) y `jiwoon` (C2) van en paralelo, cada uno en su worktree, despachados **en el mismo mensaje**. C2 empieza solo con el «ok» de David a la maqueta (§4.9).
- **Alternativa descartada:** un solo PR de ~2 750 líneas, que juntaría el riesgo de SMTP y del cron con la UI.

### 4.2 Contrato HTTP de (c)

Todo bajo `/api/flito/informes` (rutas relativas al montaje, como en (b)), con `authMiddleware` + `exigirFuncion` + `Cache-Control: no-store` + Zod `.strict()`. **Ningún correo viaja en path ni en query** (AGENTS §14). En el path solo van ids `uuid`. El body nunca se loguea.

**Operaciones nuevas** (árbol de permisos, ítem `pagina.flito_informes`, solo `admin` por defecto):

| Acción del árbol | Operación | Apoyo |
|---|---|---|
| `accion.informes.enviar` | `informes.informe.enviar` (`FUNCION_INFORMES_ENVIAR`) | `informes.informe.ver` |
| `accion.informes.programar` | `informes.programaciones.gestionar` (`FUNCION_INFORMES_PROGRAMACIONES_GESTIONAR`) | `informes.informe.ver`, `informes.modelos.ver` |

Nota de nombres: la UX y §3.1 hablan de `informes.enviar` / `informes.programar`. Esos son los nombres de las **acciones**. Las operaciones siguen la forma que (b1) ya fijó (`informes.informe.*`).

| Método y ruta | Operación | Body / respuesta | Errores |
|---|---|---|---|
| `GET /informes/:id/envio` | `enviar` | `EnvioInformeDetalle` = `{ enCurso: boolean; ultimo: { version, para[], cc[], estado: 'enviado' \| 'error', enviadoEn \| null, errorCodigo \| null } \| null; propuesta: { para[], cc[], asunto, cuerpo, fuente: 'programacion' \| 'ultimo_envio_informe' \| 'ultimo_envio_cliente' \| 'plantilla' } }`. **`logPiiAccess`** (vía abierta): `resourceTipo 'flito_informe_envio'`, `resourceId = compania_id` (la columna es numérica; mismo criterio que envío de soportes), `camposAccedidos ['para','cc']` | 404 `INFORME_NO_ENCONTRADO` |
| `POST /informes/:id/enviar` | `enviar` + limitador `informes-enviar` (por usuario) | `EnviarInformeBody` = `{ version ≥ 1; para: email[1..10]; cc: email[0..10]; asunto: 1..200 sin CR/LF; cuerpo: 1..5000 }`. **202** `{ envio: EnvioInformeResumen }`. Encola **y** lanza un drenaje inmediato sin esperarlo (patrón «drenaje tras envío manual» de soportes). `audit()` con «envío encolado: {n} destinatarios, v{version}» (sin direcciones) | 400 · 404 · 404 `PDF_NO_DISPONIBLE` · 409 `ESTADO_INVALIDO` (si está `por_revisar`) · 409 `VERSION_DESACTUALIZADA` · 409 `ENVIO_EN_CURSO` · 429 · 503 `CORREO_NO_DISPONIBLE` (sin SMTP o sin `SMTP_FROM` válido) |
| `POST /programaciones/buscar` | `programaciones.gestionar` | `{ companiaId?, modeloId?, activa?, pagina, tamano }` → `PaginaProgramaciones { items: ProgramacionInformeResumen[]; total; pagina; tamano }`. El resumen **no lleva correos** (solo `destinatarios: n`), así que no hay `logPiiAccess` | 400 |
| `GET /programaciones/:id` | `programaciones.gestionar` | `ProgramacionInforme` (con `para`, `cc`, plantillas). **`logPiiAccess`** `resourceTipo 'flito_informe_programacion'`, `resourceId = compania_id` | 404 `PROGRAMACION_NO_ENCONTRADA` |
| `POST /programaciones` | `programaciones.gestionar` | `CuerpoProgramacionInforme` = `{ companiaId, modeloId, frecuencia, diaDelMes: 1..28 \| null (null ⇔ diaria), hora: 0..23, activa, para[1..10], cc[0..10], asunto 1..200, cuerpo 1..5000 }` → **201** `ProgramacionInforme`. `audit()` | 404 cliente o modelo · 422 `MODELO_NO_PROGRAMABLE` (modelo eliminado o sin `permiteProgramacion`) · 422 `CLIENTE_SIN_DATOS_FISCALES` (Q-c7) · 409 `PROGRAMACION_DUPLICADA` (Q-c6) |
| `PUT /programaciones/:id` | `programaciones.gestionar` | El mismo cuerpo **sin `companiaId`** (la compañía no cambia; para cambiarla se borra y se crea otra). Si cambian `frecuencia`, `diaDelMes` u `hora`, o `activa` pasa a `true`, entonces `vigente_desde = now()` (§4.4). Reasignar el modelo es la salida de «sin modelo válido». `audit()` | 404 · 422 · 409 |
| `DELETE /programaciones/:id` | `programaciones.gestionar` | Borrado lógico (`eliminado_en`). Los informes ya generados conservan su `programacion_id` (FK `restrict`). **204**. `audit()` | 404 |

**Delta de lectura sin PII** (`InformeResumen` / `InformeDetalle`, ya existentes):
- `InformeDetalle` suma `programacion: { id } | null` y `envio: EnvioInformeResumen | null`. `EnvioInformeResumen` = `{ estado: 'pendiente' | 'enviado' | 'error'; destinatarios: number; version; intentos; proximoIntentoEn | null; errorCodigo | null; actualizadoEn }` (es la última fila del outbox del informe). **Sin direcciones**: las direcciones solo salen por `GET …/envio`, con registro.
- `InformeResumen` (la lista) no cambia: ya trae `origen`, `estado` y `enviadoEn`.

**Validación de correos (Zod + servicio):** `trim` + minúsculas, `isValidEmail` de `services/email.ts`, ≤ 254 caracteres, sin repetidos, y una dirección que esté en `para` sale de `cc`. **Es obligatorio** porque `sendEmail` descarta en silencio las direcciones inválidas: lo que no pasa Zod nunca llega al outbox.

**Errores nuevos en `ERRORES_INFORMES`:** `ENVIO_EN_CURSO`, `CORREO_NO_DISPONIBLE`, `MODELO_NO_PROGRAMABLE`, `PROGRAMACION_NO_ENCONTRADA`, `PROGRAMACION_DUPLICADA`.

**Cambio en un endpoint de (b):** `PUT /informes/:id/hallazgos` responde 409 `ENVIO_EN_CURSO` si el informe tiene un envío pendiente. Su `UPDATE` final suma `AND NOT EXISTS (outbox pendiente del informe)`, así que no hay carrera con `enviar`. El estado tras la edición lo decide Q-c4.

### 4.3 Envío: outbox, correo y desenlace

- **Encolar** (`enviarInforme`, en una transacción): `SELECT … FROM flito_informes WHERE id = :id FOR UPDATE` → comprueba estado (`generado | enviado | error_envio`), `version` y que no haya un pendiente → `INSERT` en el outbox con `informe_version`, `para`, `cc`, `asunto` y `cuerpo` ya resueltos. El `FOR UPDATE` serializa dos clics. El índice único parcial de la 0356 es el cinturón.
- **Tomar sin columnas de arrendamiento:** el outbox de (b1) no tiene `tomado_por`/`tomado_en`, y no hacen falta. `proximo_intento_en` funciona como tiempo de visibilidad:
  `WITH c AS (SELECT id … WHERE estado='pendiente' AND proximo_intento_en <= now AND intentos < 5 ORDER BY proximo_intento_en LIMIT n FOR UPDATE SKIP LOCKED) UPDATE … SET intentos = intentos + 1, proximo_intento_en = now + 10 min RETURNING …`.
  El SMTP tiene `socketTimeout` de 30 s, muy por debajo de los 10 min. Si el pod muere entre el «ok» del SMTP y el `UPDATE`, el correo puede salir dos veces (al menos una vez). Es un riesgo declarado (§4.8).
- **Correo** (`flito-informes.correo.ts`):
  - From = `env.SMTP_FROM` validado; sin él, ni se encola (503) ni se toma nada. `services/email.ts` **no se toca**.
    > **Nota (2026-12-15, decisión de David):** el From sale **solo** del ajuste del sistema (`remitenteEnvioSoportes()`, el mismo del envío de soportes); `SMTP_FROM` queda **retirado** aquí y en el resto del documento. Sin SMTP → 503 `CORREO_NO_DISPONIBLE`; con SMTP y sin remitente guardado → 503 `CORREO_SIN_REMITENTE`.
  - Asunto sin saltos de línea y ≤ 200.
  - Cuerpo en texto plano → HTML con `escapeHtml` (líneas en blanco → `<p>`, salto simple → `<br>`), más la parte `text`.
  - Adjunto: el PDF de `pdf_storage_key` **por stream** desde S3, comprobando los primeros bytes (`%PDF-`, patrón `asomarCabecera` de soportes). Nombre opaco `Informe-<desde>_<hasta>.pdf` (supuesto S-c1).
- **Antes de mandar:** si `informe.version ≠ outbox.informe_version`, sale el error terminal `VERSION_CAMBIADA` (la guarda de §4.2 lo hace inalcanzable; queda como defensa).
- **Desenlace** (función pura `desenlaceEnvioInforme`):

  | Resultado | Outbox | Informe |
  |---|---|---|
  | SMTP ok | `enviado`, `enviado_en` | → `enviado`, `enviado_en = now`, `ultimo_para`/`ultimo_cc` |
  | `error_smtp` o fallo de S3, con intentos < 5 | sigue `pendiente`, `proximo_intento_en = now + [1, 5, 15, 60] min` según el intento, `error_codigo` | sin cambio |
  | Error terminal (`smtp_rechazo_tamano`, `PDF_NO_DISPONIBLE`, `PDF_FORMATO_INVALIDO`, `VERSION_CAMBIADA`) o 5.º intento fallido | `error` | → `error_envio` (Q-c5: también si antes estaba `enviado`), con `enviado_en` sin tocar |
  | Pendiente con `intentos = 5` cuyo arrendamiento venció (un pod murió en el 5.º) | barrido → `error`, `INTENTOS_AGOTADOS` | → `error_envio` |
  | Sin SMTP o sin From | no se toma (no gasta intentos) | sin cambio |

  `error_codigo` es un código propio (≤ 60), **nunca** el texto del servidor SMTP. El log lleva `informeId`, `companiaId`, el código y los intentos. Nunca direcciones, asunto ni cuerpo.

### 4.4 Cron `flito-informes.cron.ts`

Patrón de `flito-envio-soportes.cron.ts`: `setInterval` + `unref`, guarda `enVuelo` por proceso, `withLock` solo en la fase de cortes y drenaje con `SKIP LOCKED` sin candado. Puerta `INFORMES_CRON` (apagado por defecto) y `INFORMES_CRON_TICK_MS` (por defecto 60 000; rango 10 000–3 600 000). Arranque y parada en `server.ts`, junto a los de soportes. La puerta gobierna los cortes **y** los reintentos. El drenaje inmediato tras `POST …/enviar` funciona aunque el cron esté apagado, pero entonces un fallo transitorio no se reintenta hasta que se encienda (en DEV/QA va `true`, §4.7).

**Fase 1, cortes (bajo `withLock('flito-informes-cortes', 15 min)`):**
- Por cada programación con `activa AND eliminado_en IS NULL`, `cortesVencidos({ frecuencia, diaDelMes, hora }, base, ahora)`, con `base = max(vigente_desde, ultimo_corte_en, ahora − 72 h)`. Devuelve los disparos en `(base, ahora]`, del más viejo al más nuevo.
- **Como mucho 2 generaciones por latido** en todo el proceso (IA ≤ 25 s + render ≤ 20 s cada una, así que cabe en el TTL). Lo que sobra queda para el latido siguiente.
- Bogotá es UTC−5 fijo, sin horario de verano: la función trabaja con fecha civil + hora y convierte con −05:00, el mismo supuesto que `reloj-bogota`.

| Frecuencia | Disparo (Bogotá) | Rango del corte | Ejemplo |
|---|---|---|---|
| diaria | cada día a la hora `H` | el día anterior | 2026-12-11 07:00 → 2026-12-10 … 2026-12-10 |
| mensual | día `D`, hora `H` | el mes calendario anterior completo | D=5 · 2026-12-05 → 2026-11-01 … 2026-11-30 |
| trimestral | día `D` de ene/abr/jul/oct | el trimestre calendario anterior | 2027-01-05 → 2026-10-01 … 2026-12-31 |
| semestral | día `D` de ene/jul | el semestre calendario anterior | 2026-07-05 → 2026-01-01 … 2026-06-30 |
| anual | día `D` de enero | el año calendario anterior | 2027-01-05 → 2026-01-01 … 2026-12-31 |

`D` va de 1 a 28 (CHECK), así que todos los meses lo tienen. El rango anual (12 meses) cabe en el tope de 24 meses del motor.

**Qué hace con cada corte:**
1. Pre-chequeo barato: si ya existe un informe `(programacion_id, desde, hasta)`, se marca `ya_generado` y no se renderiza nada.
2. Si no, `generarInforme({ origen: 'programado', programacionId, usuarioId: null, hoy })`. El informe **nace `por_revisar`** (§3.3, `estadoAlGenerar`) y **no se envía solo** (Q-c1).
3. Desenlace sobre la programación: el siguiente `UPDATE` deja `ultimo_corte_en = disparo` y `ultimo_resultado`, salvo en los transitorios.

| Caso | `ultimo_resultado` | ¿Avanza el corte? |
|---|---|---|
| Generado | `generado` | sí |
| `23505` en `uq_flito_informes_corte_programado` (otro pod lo hizo; `generarInforme` ya borró el PDF huérfano) o pre-chequeo | `ya_generado` | sí |
| `InformeSinDatosError` (el cliente no operó en el periodo): no hay PDF vacío, ni correo, ni error | `sin_datos` | sí |
| `ClienteSinDatosFiscalesError` | `cliente_sin_datos_fiscales` | sí |
| `ClienteNoEncontradoError` (cliente borrado) | `cliente_no_disponible` | sí |
| Modelo eliminado (`ModeloNoEncontradoError`): la programación sigue activa y queda **sin modelo válido** hasta que `PUT` le asigne otro | `sin_modelo` | sí |
| `RenderOcupadoError`, `RenderFallidoError`, `TorreClienteNoDisponibleError` o error de S3/BD | `error_transitorio` | **no**: se reintenta en el latido siguiente, con espera de 5 min por programación en memoria del proceso, siempre dentro de las 72 h |
| Disparo anterior a `ahora − 72 h` sin procesar (cron apagado o caído) | `cortes_omitidos` | sí, hasta el último disparo omitido; no se genera nada retroactivo |

- La IA ya no bloquea (RN-INF-4): un programado sin IA nace con los hallazgos vacíos y editables.
- `ultimo_resultado` es `varchar(40)` y estos códigos caben. La UI los traduce a copy.

**Fase 2, drenaje:** `drenarColaInformes({ limite: 10 })`, sin candado, como se describe en §4.3. Primero el barrido de agotadas, luego la toma.

**Fase 3, retención (solo si Q-c11 = sí):** las filas terminales del outbox con más de 12 meses quedan con `para = '{}'`, `cc = '{}'`, `asunto = ''` y `cuerpo = ''`. Hace falta relajar el CHECK `cardinality(para) BETWEEN 1 AND 10` de la 0352 para que permita 0 en filas terminales: eso va en la 0356.

**«Su día» (C1):** `listarRutina` suma una fila automática `origen: 'informe_programado'` por cada programación **diaria**, activa y con modelo válido de las compañías del alcance, a su hora y con la tarea «Informe diario · {modelo}» (UX §8.2; el tipo ya existe en shared-types). Las demás frecuencias no pintan fila diaria.

### 4.5 Migraciones (siguiente libre: 0356)

| Archivo | Contenido |
|---|---|
| `apps/api/src/db/migrations/0356_flito_informes_envio.sql` | A mano e idempotente. (1) `ALTER TABLE flito_informe_programaciones ADD COLUMN IF NOT EXISTS vigente_desde timestamptz NOT NULL DEFAULT now()`. La tabla está vacía en todos los ambientes porque (b) no crea programaciones. (2) `CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_informe_outbox_pendiente ON flito_informe_outbox (informe_id) WHERE estado = 'pendiente'`. (3) Solo si Q-c6 = 409: `uq_flito_informe_programaciones_unica (compania_id, modelo_id, frecuencia) WHERE eliminado_en IS NULL`. (4) Solo si Q-c11 = sí: `DROP CONSTRAINT IF EXISTS ck_flito_informe_outbox_destinatarios` + `ADD` con `(estado = 'pendiente' AND cardinality(para) BETWEEN 1 AND 10 OR estado <> 'pendiente' AND cardinality(para) <= 10) AND cardinality(cc) <= 10` |
| `apps/api/src/db/migrations/0357_permisos_informes_envio.sql` | Generada con `npm run permisos:seed -w apps/api -- --arbol informes` (las acciones `enviar` y `programar`). La 0354 **no se edita**, porque ya está aplicada en DEV. El bloque `ON CONFLICT … DO UPDATE … WHERE IS DISTINCT FROM` hace inocuo repetir lo de la 0354 |

Los números se reconfirman con el siguiente libre **al integrar**. P6: cada SQL dos veces sobre la BD local ya migrada.

### 4.6 Archivos por bloque

#### C0: contract-first (`danny`, en serie)

| Archivo | Cambio |
|---|---|
| `packages/shared-types/src/flito-informes.ts` | `FUNCION_INFORMES_ENVIAR`, `FUNCION_INFORMES_PROGRAMACIONES_GESTIONAR`; topes (`DESTINATARIOS_INFORME_MAX = 10`, `ASUNTO_INFORME_MAX = 200`, `CUERPO_INFORME_MAX = 5000`); `EnviarInformeBody`, `EnvioInformeResumen`, `EnvioInformeDetalle`; `CuerpoProgramacionInforme`, `ActualizarProgramacionInformeBody`, `ProgramacionInforme`, `ProgramacionInformeResumen` (con `modelo: { id, nombre, valido }`, `proximoCorte: { disparo, desde, hasta } \| null`, `ultimoCorteEn`, `ultimoResultado`, `ultimoInformeId`), `BuscarProgramacionesBody`, `PaginaProgramaciones`, `RESULTADOS_CORTE_INFORME`; `programacion` y `envio` en `InformeDetalle`; los 5 errores nuevos |
| `packages/shared-types/src/permisos-arbol/gestion.ts` | Acciones `enviar` y `programar` en el ítem `flito_informes` |
| `apps/api/src/modules/permisos/arbol/acciones-informes.ts` · `sql-informes.ts` | `accion.informes.enviar` y `accion.informes.programar` (§4.2). El resto del registro del árbol (`catalogo-operaciones`, `inventario-guardas`, `inventario.generado`…) solo si lo pide el test, como en (b1) |
| `apps/api/src/db/schema/flito-informes.ts` | `vigenteDesde` en programaciones; índice `uq_flito_informe_outbox_pendiente`; los de Q-c6/Q-c11 según la respuesta |
| `apps/api/src/db/migrations/0356_…` · `0357_…` | §4.5 |
| `apps/api/src/modules/flito-informes/flito-informes.esquemas.ts` | `enviarInformeBodySchema`, `cuerpoProgramacionSchema`, `actualizarProgramacionSchema`, `buscarProgramacionesBodySchema` (`.strict()`, más el bloque `Igual<…>`); helper `correos(min, max)` |
| `apps/api/src/modules/flito-informes/flito-informes.routes.ts` | Rutas de §4.2 en **501** y cabecera con RN-INF-8…11 (envío, programación, PII de destinatarios, cron) |
| `contracts/openapi/flito-api.v1.yaml` | `npm run contrato:generar` |
| `apps/api/__tests__/services/flito-informes-permisos.test.ts` | Compara contra la **0357** |

Verificación C0: `build -w packages/shared-types` · `test:shared-types` · el test de permisos y los de paridad que fallen · 0356/0357 dos veces (P6) · `NODE_OPTIONS=--max-old-space-size=8192 npm run build:api` · `contrato:generar` sin diff pendiente.

#### C1: backend (`danny`)

| Archivo | Cambio |
|---|---|
| `…/flito-informes/flito-informes.errors.ts` | `EnvioEnCursoError` (409), `CorreoNoDisponibleError` (503), `ModeloNoProgramableError` (422), `ProgramacionNoEncontradaError` (404), `ProgramacionDuplicadaError` (409) |
| `…/flito-informes.envio.service.ts` | **Nuevo.** `leerEnvio` (propuesta con la prioridad programación → último envío del informe → último envío al cliente (Q-c3) → plantilla), `enviarInforme` (§4.3, transacción) y `resumenEnvio` para el detalle |
| `…/flito-informes.correo.ts` | **Nuevo.** `fromInformes()`, `renderPlantilla` (variables de Q-c9 en una sola pasada), `cuerpoHtml`, `abrirAdjuntoPdf` (stream + `%PDF-`), `nombreAdjunto` |
| `…/flito-informes.outbox.ts` | **Nuevo.** Sentencias de toma, barrido de agotadas y retención; `desenlaceEnvioInforme` (pura) y `esperaReintento(intento)`; `drenarColaInformes` (un drenaje a la vez por proceso) |
| `…/flito-informes.cortes.ts` | **Nuevo.** `cortesVencidos` y `rangoDelCorte`, funciones puras |
| `…/flito-informes.programaciones.service.ts` | **Nuevo.** `buscar`, `obtener`, `crear`, `actualizar`, `borrar`; valida el modelo (vigente + `permiteProgramacion`) y el cliente (Q-c7); `vigente_desde`; `audit()` en cada mutación |
| `…/flito-informes.cron.ts` | **Nuevo.** §4.4: `latidoInformes(ahora)`, `startInformesCron`, `stopInformesCron`, `reiniciarEstadoCronInformes` (tests) |
| `…/flito-informes.service.ts` | `editarHallazgos`: guarda de `ENVIO_EN_CURSO` y estado tras editar (Q-c4); `obtenerInforme` suma `programacion` y `envio` |
| `…/flito-informes.limitador.ts` | `informesEnvioLimiter` (`makeStore('informes-enviar')`, `userOrIpKey`) |
| `…/flito-informes.routes.ts` | Reemplazar los 501; `logPiiAccess` en `GET …/envio` y `GET /programaciones/:id`; mapeo de errores |
| `apps/api/src/config/env.ts` · `apps/api/.env.example` | `INFORMES_CRON` y `INFORMES_CRON_TICK_MS` |
| `apps/api/src/server.ts` | `startInformesCron()` / `stopInformesCron()` junto a los de soportes |
| `apps/api/src/modules/flito-clientes-360/flito-clientes-360.rutina.service.ts` | Filas automáticas de programaciones diarias (§4.4) |
| Tests nuevos (`apps/api/__tests__/services/`) | `flito-informes.cortes.test.ts` (tabla de §4.4, bordes de año, base de 72 h, `vigente_desde`) · `flito-informes.outbox.test.ts` (desenlace, espera, toma con `intentos < 5`, barrido) · `flito-informes.envio.test.ts` (estados, versión, en curso, 503 sin From, propuesta) · `flito-informes.correo.test.ts` (asunto sin CR/LF, cuerpo escapado, `<script>` inerte, adjunto no PDF → terminal) · `flito-informes.cron.test.ts` (los casos de la tabla de §4.4, 2 por latido, puerta apagada, `23505` → `ya_generado`) · `flito-informes.programaciones.test.ts` · `flito-informes.envio-routes.test.ts` (401/403 por operación, 400 `.strict()`, 429, `no-store`, `logPiiAccess` llamado, ninguna dirección en el log) |
| Tests modificados | `flito-informes.routes.test.ts` (409 `ENVIO_EN_CURSO` en hallazgos), `flito-clientes-360.rutina.test.ts`, `flito-informes-permisos.test.ts` |

**P1 de (c1)** = los tests nuevos y modificados de esta tabla.

#### C2: frontend (`jiwoon`, tras el «ok» a la maqueta de `adiris`)

| Archivo | Cambio |
|---|---|
| `apps/web/src/lib/informes.ts` | `leerEnvio`, `enviarInforme`, CRUD y `buscar` de programaciones; copy pulido por código (`ENVIO_EN_CURSO`, `CORREO_NO_DISPONIBLE`, `MODELO_NO_PROGRAMABLE`, `PROGRAMACION_DUPLICADA`, 429) y por `ultimo_resultado` / `error_codigo` |
| `apps/web/src/pages/informes/EnviarInforme.tsx` | **Nuevo.** Panel lateral: Para (≥ 1) y CC con validación en línea, asunto, cuerpo y el adjunto que saldrá. Prellenado desde `GET …/envio`. Una primaria «Enviar» |
| `apps/web/src/pages/informes/DetalleInforme.tsx` | Acciones por estado (UX §5.6), «Enviando…» mientras `envio.estado = 'pendiente'` (sondeo de `GET /informes/:id` cada 5 s, máximo 2 min), metadatos del último envío, «por una programación» |
| `apps/web/src/pages/FlitoInformes.tsx` | Pestañas «Informes \| Programaciones» (la segunda solo con `programaciones.gestionar`); chips `enviado` y `error_envio` |
| `apps/web/src/pages/informes/ProgramacionesInforme.tsx` · `FormularioProgramacion.tsx` | **Nuevos.** Lista (cliente, modelo o «Sin modelo válido», frecuencia legible, próximo corte, último resultado, destinatarios: n) con 4 estados; panel de alta y edición; pausar y eliminar |
| `apps/web/src/App.tsx` | `lazy()` de `/flito/informes/programaciones` con `flito_informes` + guarda de la operación |
| `apps/web/src/pages/clientes-360/SuDiaOperaciones.tsx` | Solo si no pinta ya `origen: 'informe_programado'`: segunda línea «Lo configura Informes · {compañía}» |
| `apps/web/e2e/tests/flito-informes-envio.spec.ts` · `flito-informes-programaciones.spec.ts` | **Nuevos** (API mockeada) |
| `apps/web/src/content/ayuda/flito_informes.md` · `apps/api/src/modules/flito-dr-flit/ayuda/fichas-ayuda.generated.ts` | `flit-ayuda-flito` (envío y programaciones). El `.generated.ts` solo lo toca C2 |

**Archivos compartidos entre C1 y C2: ninguno.** El contrato (shared-types, openapi) es solo de C0. Cerrar Vite antes del HANDOFF (P10).

### 4.7 Configuración y operación (`tarhos` / humano, fuera del PR)

- `flit-gitops`: `INFORMES_CRON=true` en el configmap de `flito-dev` y `flito-qa`. En PDN, decisión de David al promover (en el `.env`).
- `SMTP_*` y `SMTP_FROM` ya existen (envío de soportes): no hay secreto nuevo.
- La generación programada usa Chromium en el pod del API: la memoria ya revisada en (b) alcanza, porque el semáforo de render sigue siendo 1 y el cron cede ante `RenderOcupadoError`.
- Coste de IA: cada corte programado llama a Anthropic una vez (se registra en `ia-consumo`). Con programaciones diarias son ~30 llamadas al mes por programación.

### 4.8 Gates y riesgos

| Gate | (c1) | (c2) |
|---|---|---|
| `flit-code-review` | Sí | Sí |
| `max` B | Sí, sobre P1 de C1. **Mutantes (3):** M1 `rangoDelCorte` mensual devuelve el mes en curso → lo mata «D=5 · 2026-12-05 → 2026-11-01…30» · M2 `desenlaceEnvioInforme` marca el informe `enviado` en el 5.º fallo → lo mata «agotado → `error_envio`, nunca `enviado`» · M3 `enviarInforme` acepta `por_revisar` → lo mata «por revisar → 409 `ESTADO_INVALIDO`» | Sí: los specs de C2. Mutantes: no aplica (UI) |
| `william` | **Siempre:** SMTP hacia terceros (From fijo, asunto sin CR/LF, cuerpo escapado sin HTML del usuario), correos solo en el body, `logPiiAccess` en las dos lecturas con direcciones, logs sin direcciones ni cuerpo, `error_codigo` sin texto del SMTP, adjunto con `%PDF-` real, limitador en `enviar`, rutas nuevas con `exigirFuncion`, cron con puerta apagada por defecto, retención de destinatarios (Q-c11) | N/A: solo `apps/web`, sin rutas, dependencias ni PII nueva en URL (las direcciones van en el body y no en la ruta) |
| `albert` | Sí: 0356 (columna con default sobre una tabla vacía, índice único parcial del pendiente, únicos de Q-c6 y CHECK de Q-c11 si aplican, idempotencia) y 0357 == generador | N/A |
| `flit-ayuda-flito` | N/A (BACKEND-only) | Aplica |

**Riesgos:**
- **Doble correo** si el pod muere entre el «ok» del SMTP y el `UPDATE` (al menos una vez). Ventana de milisegundos; mitigado con el `UPDATE` inmediato. Se acepta y se declara.
- **Programados que nadie confirma:** con la recomendación de Q-c1 nada sale solo. Una programación diaria pide una confirmación y un envío al día; el aviso N4 («Hay n por revisar») es la única señal (Q-c2).
- **Cron y usuarios compiten por el único render del pod:** el cron cede (`error_transitorio`, reintento) y nunca bloquea a un usuario más de un render.
- **Envío de soportes y de informes comparten el SMTP:** una caída afecta a los dos; cada outbox reintenta por su lado.
- **Cuota de IA** con muchas programaciones diarias (§4.7).

### 4.9 UX: hace falta maqueta nueva (`adiris` slim)

La maqueta de (b2) (`docs/ux/epica-14911-informes.md`) deja (c) fuera a propósito y solo fija dónde va «Enviar al cliente» (§5.2, §5.6). Faltan:
1. El panel «Enviar al cliente»: Para/CC como chips con error en línea, asunto, cuerpo, adjunto y de dónde salió la propuesta.
2. El envío en curso y el error en la tarjeta de estado (reintentar).
3. La pestaña «Programaciones»: lista, «Sin modelo válido», últimos resultados con copy, próximo corte legible («día 5 de cada mes, 7:00 a. m.») y el panel de alta y edición.
4. La fila «FLITO lo hace» de los informes diarios en «Su día».

Modo **slim**: extiende las pantallas de Informes con el kit, sin PageSlug ni entrada de menú nuevos. Si David prefiere una ruta propia en el menú (Q-c8), pasa a **full**. «Ok» de David a la maqueta **antes** de C2. C0 y C1 no esperan.

### 4.10 Preguntas que cambian el producto (ronda de cierre de (c))

| # | Pregunta | Recomendación |
|---|---|---|
| Q-c1 | Un informe **programado** nace `por_revisar` (§3.3, ADR-0061 punto 8). ¿Al confirmarlo se envía solo a los destinatarios de la programación, o queda `generado` y alguien pulsa «Enviar»? ¿Y un programado de un modelo **sin** revisión debería salir sin intervención? | Mantener el ADR: **nada sale solo**. Al confirmar queda `generado` y «Enviar al cliente» abre prellenado con la programación (dos clics, siempre con alguien viendo el PDF y los hallazgos de la IA). El envío automático sin revisión cambiaría `estadoAlGenerar` y el punto 8 del ADR-0061: sería una decisión aparte |
| Q-c2 | ¿Cómo se entera Operaciones de que hay un programado por revisar? | Solo en la app: el aviso N4 de la lista y el chip «Programado». Sin correo interno en (c) |
| Q-c3 | Informe manual: ¿se proponen los destinatarios del **último envío a ese cliente**? ¿Se ofrecen los correos configurados en Envío de soportes? | Sí al último envío al cliente (prellenado editable; la lectura queda en `pii_access_log`). No a los de Envío de soportes: son otro propósito y otro consentimiento |
| Q-c4 | Editar hallazgos de un informe `enviado` o `error_envio`: ¿se permite? ¿En qué estado queda? | Se permite (salvo con un envío en curso: 409). Vuelve a `generado`, con versión nueva sin enviar, y los metadatos muestran «Último envío: versión n, {fecha}» |
| Q-c5 | Un **reenvío** que falla sobre un informe que ya estaba `enviado`: ¿pasa a `error_envio`? | Sí: manda el último intento. `enviado_en` conserva la fecha del envío bueno |
| Q-c6 | ¿Se permiten dos programaciones del mismo cliente + modelo + frecuencia? | No: 409 `PROGRAMACION_DUPLICADA`, con índice único parcial en la 0356 |
| Q-c7 | ¿Se puede programar un cliente sin documento o sin nombre? | No: 422 `CLIENTE_SIN_DATOS_FISCALES` al crear. Si los pierde después, el cron registra `cliente_sin_datos_fiscales` |
| Q-c8 | ¿Dónde viven las programaciones? | Pestaña «Programaciones» dentro de Informes (`/flito/informes/programaciones`, mismo PageSlug, solo con `informes.programar`). Sin entrada de menú nueva |
| Q-c9 | Plantillas de asunto y cuerpo: ¿con qué variables y qué texto por defecto? | Variables `{cliente}`, `{periodo}` («1 al 30 de noviembre de 2026»), `{desde}` y `{hasta}`. Asunto por defecto «Informe de operación — {cliente} — {periodo}». Cuerpo en texto plano (sin HTML ni formato) ≤ 5 000, con un saludo y el aviso de que el PDF va adjunto |
| Q-c10 | ¿Reply-To? El remitente es `SMTP_FROM` (no-reply) | Sin Reply-To en (c). Si el cliente debe responder, el cuerpo lo dice. Con Reply-To = quien envía, los programados no tendrían a quién poner |
| Q-c11 | ¿Cuánto se guardan las direcciones del historial de envíos (outbox)? | 12 meses. Después el cron vacía `para`/`cc`/asunto/cuerpo de las filas terminales (con el CHECK relajado de la 0356). `ultimo_para`/`ultimo_cc` del informe se conservan mientras exista el informe |
| Q-c12 | Primera ejecución de una programación nueva (o tras cambiar frecuencia, día u hora): ¿genera ya el periodo anterior? | No es retroactiva: empieza en el siguiente disparo después de crearla (`vigente_desde`). Para el periodo anterior está el informe manual |

**Supuestos que no cambian el comportamiento:**
- **S-c1:** adjunto `Informe-<desde>_<hasta>.pdf`, sin nombre del cliente.
- **S-c2:** reintentos 1/5/15/60 min, 5 intentos, arrendamiento de 10 min.
- **S-c3:** como mucho 2 cortes por latido.
- **S-c4:** espera de 5 min por programación ante un fallo transitorio.

**ADR:** no hace falta uno nuevo. (c) implementa el punto 10 del ADR-0061 (Propuesto). Si Q-c1 se decide por el envío automático, hay que enmendar su punto 8 antes de C1.

**Decisiones de David (2026-12-11, ronda de cierre de (c)):** acepta las 12 recomendaciones tal cual.
D-c1…D-c12 = la columna «Recomendación» de Q-c1…Q-c12; los supuestos S-c1…S-c4 quedan vigentes.
En concreto: nada sale solo (el programado confirmado queda `generado` y se envía con «Enviar al
cliente» prellenado); aviso solo en la app; destinatarios propuestos = último envío al cliente;
hallazgos editables tras enviar (salvo envío en curso) y vuelve a `generado`; reenvío fallido →
`error_envio`; sin duplicados cliente+modelo+frecuencia; 422 sin datos fiscales; pestaña
«Programaciones» dentro de Informes (adiris **slim**); variables `{cliente}`/`{periodo}`/`{desde}`/`{hasta}`;
sin Reply-To; retención de 12 meses de destinatarios/asunto/cuerpo del outbox; programación no
retroactiva. ADR-0061 punto 8 no cambia.

---

## 5. Diagrama de secuencia (b) y (c)

```mermaid
sequenceDiagram
  autonumber
  actor Op as Operaciones
  participant R as flito-informes.routes
  participant S as informes.service
  participant TC as motor torre-cliente
  participant IA as anthropicPeticion
  participant PW as Playwright/Chromium
  participant S3 as MinIO/S3
  participant C as informes.cron
  participant SMTP as services/email.ts
  Op->>R: POST /informes {companiaId, modeloId, desde, hasta}
  R->>S: generar
  S->>TC: agregados del periodo (sin porGestor)
  S->>IA: hallazgos (sin PII)
  IA-->>S: texto | fallo → vacío editable
  S->>PW: HTML del molde → page.pdf()
  S->>S3: PUT informes/<id>/v1.pdf
  S-->>Op: generado | por_revisar
  Op->>R: confirmar / editar hallazgos (re-render, v++)
  Op->>R: POST /informes/:id/enviar
  R->>S: encolar en flito_informe_outbox
  C->>S: latido (withLock): cortes vencidos → por_revisar
  C->>S3: GET PDF
  C->>SMTP: sendEmail(adjunto)
  SMTP-->>C: ok → enviado | fallo → error_envio
```

---

## 6. Notas operativas por agente

- **`danny`:** imports con `.js`; ningún SQL concatenado. En (a) no se reimplementa ningún bloque: si falta una cifra, es una pregunta, no SQL nuevo. El resumen de §2.5 debe probar que el número de SQL no depende de N. Migración numerada al integrar; `contrato:generar` tras tocar rutas. Archivos ≤ 800 líneas. `Reconocimiento: N` en el HANDOFF.
- **`jiwoon`:** no empieza A2 sin el «ok» humano a la maqueta de `adiris`. Reutiliza `components/torre-cliente/*`. Cuatro estados por página y por bloque. Salud con texto además del color (regla 12). Solo el id del cliente en la URL. Cierra Vite antes del HANDOFF (P10).
- **`adiris`:** la maqueta debe reflejar §2.2–§2.5: las 7 alertas de la torre con «Ver cuáles →», salud por punto, la tira + combobox ordenada por alertas, «Quién radica» con nombres de gestores, mediana/p90 (no promedio), sin Flota y sin «Lo que vería el cliente». «Su día en Operaciones» queda como hueco marcado hasta la decisión de §2.8.
- **`albert`:** (a) solo la migración de siembra. (b): CHECKs de estados, frecuencias y catálogo, índice único del corte, FKs sin cascada al modelo (borrado lógico).
- **`william`:** (a) §2.11. (b) siempre: dependencia `playwright-core`, Chromium en la imagen, escape del HTML, red bloqueada en el render, prompt de IA sin PII, limitador. (c): cuerpo escapado (sin HTML del usuario), destinatarios con `logPiiAccess`, S3.
- **`tarhos`:** (b) imagen y memoria del pod con Chromium, sandbox en k3s, `INFORMES_S3_PREFIX` en `flit-gitops` y en el `.env` de PDN.

---

## 7. Preguntas abiertas y supuestos

### Decisiones de David (2026-12-11) — cerradas

| # | Pregunta | Decisión |
|---|---|---|
| Q-1 | Forma de «Su día en Operaciones» (§2.8) | Opción 2 (lista editable `flito_cliente_rutina`) en **(b)**, con las filas derivadas de la Opción 1 como «FLITO lo hace» de solo lectura. (a) no pinta la tarjeta |
| Q-2 | Secciones del molde sin fuente en FLITO hoy (identidad FLIT 2.0, causales de rechazo) | Salen con «Sin dato en FLITO» y el motivo; nunca con una cifra inventada |
| Q-3 | «Por OT» en el molde | OT = orden de trámite, es decir, trámites creados |
| Q-4 | «Sin NIT o razón social no genera» | Basta un documento y un nombre no vacíos, de cualquier tipo; sin ellos, 422 `CLIENTE_SIN_DATOS_FISCALES` |
| UX-P2 | Concesiones hijas en el selector | Fuera de la tira (sus alertas cuentan en el padre); en el combobox con «Hija de {padre}» |
| UX-P3/P4/P5 | «Quién radica», enlace desde Clients, Informes en (a) | «Quién radica» = gestor del trámite, con nombres. Enlace «Ver Cliente 360» en la fila de `Clients.tsx` con `hasPage`. Nada de Informes en (a) |

La maqueta v4 (`docs/ux/maquetas/epica-14911-ficha-360/`) tiene el «ok» de David.

### Supuestos (aceptados por David con las recomendaciones, 2026-12-11)

1. **No se amplía el motor de la torre:** sin fugas por anulado/revocado/abortado, sin importes y sin series nuevas. La ficha usa solo lo que el motor ya da (la serie diaria es la de `tendencia`). El único cambio en el motor es técnico y no cambia ninguna cifra (§2.5).
2. **Alcance por concesión:** el padre incluye a sus hijas `vinculado` vía `companiasDeConcesion`, y la hija se ve sola (RN de la Épica).
3. **Periodo:** Desde/Hasta con `PeriodoTorreCliente` y el tope de rango del motor.
4. **Lista del selector:** clientes no borrados y **activos**. A un cliente desactivado se llega por su id (por ejemplo, desde `/clients`) y su ficha muestra el aviso «Cliente inactivo».
5. **Una operación para todos los agregados de la ficha** (`clients.clientes_360.ver`), sin recortar SOAT o impuestos por permiso de producto. Esa granularidad no se pidió.
