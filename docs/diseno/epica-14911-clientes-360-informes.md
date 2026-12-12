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
- **Nivel de detalle:** (a) a nivel de archivo. (b) y (c) a nivel de contrato y decisión, para que (a) no fije nada que haya que repintar después.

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
