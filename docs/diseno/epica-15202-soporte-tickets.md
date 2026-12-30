# Diseño — Tickets de soporte en FLITO (Épica #15202)

- **Modo:** full. **Fecha:** 2026-12-30. **Estado:** decisiones de producto confirmadas por David el 2026-12-30 (§17). Falta la revisión del Líder Técnico. No hay código escrito.
- **Alcance:** el plan aprobado por David el 2026-12-30. Donde la descripción de la Épica en Azure diga otra cosa, manda ese plan.
- **ADR:** `docs/adr/ADR-0069-flito-tickets-soporte-propio-y-retiro-de-dr-flit.md` (Propuesto).
- **Con qué módulos habla:** módulo **nuevo** `flito-tickets` (FLITO). Usa `flito-avisos`, `services/email.ts`, `services/storage.ts` y el motor de permisos. Retira `flito-dr-flit`. No toca módulos legacy; solo lee `clients` y `users`.
- **Convención:** **[V]** = verificado leyendo el código, con archivo y línea. **[I]** = inferido o de conocimiento general. Las rutas `apps/api/src/…` se abrevian a `src/…`.

---

## 1. Resumen de decisiones

| # | Tema | Decisión |
|---|---|---|
| D1 | Nombre técnico | `flito-tickets`, tablas `flito_ticket*`, funciones `tickets.*`. En el repo «soporte» ya significa «documento» (`flito-envio-soportes`, `flito-soportes-cambio`, `flito_soportes`). En pantalla se puede llamar «Soporte» |
| D2 | Acceso de sistemas | Una credencial por producto: secreto de 256 bits en `Authorization: Bearer`, guardado solo como hash. Hasta dos vigentes a la vez para rotar sin corte |
| D3 | Número | Secuencia entera que arranca en **100001** (§3.2) |
| D4 | Textos y bitácora | Los eventos no llevan texto libre. El texto vive aparte y solo admite una transición: vaciarse al anonimizar |
| D5 | Público o interno | El texto público se escribe en un campo distinto al de la nota interna. La base impide que un tipo de evento interno se marque como público |
| D6 | Catálogos | Módulo y submódulo se registran solos como «por revisar», sin perder nunca el ticket. El sistema sale de la credencial |
| D7 | Asignables | Directorio propio con vínculo opcional a `users`. Los eventos apuntan al directorio, así que el historial no cambia al vincular la cuenta |
| D8 | Enlaces | Dos tablas y dos endpoints: enlace del asignado y pregunta al cliente. Un token de una clase no sirve en la otra |
| D9 | Incidentes | Un proceso único cada minuto agrupa por reglas. Agrupar es reversible y no avisa a nadie. **Resolver siempre lo decide una persona**, sobre la lista exacta que vio |
| D10 | ANS | Minutos hábiles consumidos y hora de vencimiento guardados en el ticket. Con calendario vacío el reloj cuenta los festivos como hábiles y la consola lo advierte |
| D11 | Correos | Cola propia **sin cuerpo ni destinatario**, solo referencias. No se usa `notification_outbox` |
| D12 | Campana | Se amplía `flito_avisos_usuario` con tipos de ticket |
| D13 | Dr. Flit | Se retira en el bloque 4: primero código, permisos y variables; las tablas, en una migración posterior |

---

## 2. Contexto verificado

**Lo que ya existe y se reutiliza**

- **[V]** Enlaces públicos: el token viaja en el fragmento `#`, llega a la API en el body y se busca por SHA-256 (`src/modules/flito-torre-cliente/flito-torre-cliente.enlace.service.ts`, `…public.comun.ts`; ADR-0058 D3).
- **[V]** Entrada máquina a máquina: `/api/flito/sync/flit2/avisos` se monta antes del `express.json` global y del `apiLimiter`, con su propio lector de cuerpo, sus limitadores y su manejador de errores (`src/app.ts`, comentario de la HU #13632; `src/modules/flito-sync/flit2-avisos.routes.ts`).
- **[V]** El `apiLimiter` global admite 500 peticiones cada 15 minutos **por IP** (`src/shared/middleware/rateLimiter.ts:88`). Un producto completo sale por una sola IP: en una caída del RUNT ese tope cortaría la entrada de tickets.
- **[V]** Triggers de solo inserción: migración `0245` (UPDATE, DELETE y TRUNCATE).
- **[V]** Avisos por usuario con idempotencia por `(usuario_id, clave)` y referencias sin datos del titular (`src/db/schema/flito-avisos.ts`, `src/modules/flito-avisos/flito-avisos.escritura.ts`, reglas RN-AL1 a RN-AL5).
- **[V]** Cola de correo por referencias con toma de fila y reintentos: `flito_envio_soportes_outbox` (`src/db/schema/flito-envio-soportes.ts:120`).
- **[V]** Contador de días hábiles puro, con festivos inyectados: `src/modules/flito-logistica/flito-logistica.dias-habiles.ts`.
- **[V]** Validación del tipo real de archivo por bytes: `detectMime` (`src/modules/pesv/magic-number.ts`). Claves opacas en almacenamiento: `uploadEntityDocument`.
- **[V]** Bloqueo entre procesos con vencimiento: `withLock` (`src/shared/utils/lock.ts`).

**Lo que condiciona el diseño**

- **[V]** `notification_outbox` guarda `destinatarios`, `asunto` y `cuerpo_html` en claro, y `contexto_id` es entero (`src/db/schema/nucleo.ts:301`). Además la drena el cron de RNDC (`src/modules/rndc/retry.cron.ts`), junto con otros módulos.
- **[V]** `users` exige `username` y `password_hash`; `email` es opcional y no es único (`src/db/schema/nucleo.ts:31`). En la base **local**, 536 de 547 usuarios activos no tienen correo. Ese dato no dice nada de producción.
- **[V]** `pii_access_log.resource_id` es entero (`nucleo.ts:321`): recibe el **número** del ticket, no el uuid.
- **[V]** Los festivos no tienen semilla (migración `0359`, punto 6) y los carga quien tiene `logistica.recogida.operar`. En la base local hay **0 filas**. El módulo saliría en 2027, así que hacen falta los festivos de 2027.
- **[V]** `unaccent()` no se usa en migraciones porque en DEV no resolvía (comentarios de `0182`, `0165` y `0191`). El plegado de acentos se hace en la API.
- **[V]** Un montaje sin `conAlcance` nace cerrado para todo usuario con enlace a compañía, proveedor u organismo (`src/shared/middleware/frontera-enlace.ts`, cabecera). Eso cumple «el cliente no entra» sin código adicional.
- **[V]** `check-naming.mjs` acepta IDs de 1 a 7 dígitos (`scripts/check-naming.mjs`, `BRANCH_WORK_ITEM`).
- **[V]** Siguiente ADR libre: **0069**. Los números 0047, 0066 y 0067 están repetidos. Siguiente migración libre hoy: **0397**; se numera al integrar.

---

## 3. Alternativas donde hay decisión real

### 3.1 Acceso de sistemas

| Opción | A favor | En contra | Esfuerzo | Riesgo |
|---|---|---|---|---|
| **A. Secreto opaco por producto, guardado como hash (recomendada)** | Lo implementa cualquier cliente HTTP. Funciona igual con JSON y con archivos. Revocar es inmediato porque se consulta en cada petición | Quien capture el secreto lo puede usar hasta que se revoque | S | Fuga del secreto en el cliente: se limita con alcance, vencimiento, rotación y último uso visible |
| B. Firma HMAC del cuerpo, como los avisos de FLIT 2 | El secreto no viaja | Hay que guardar el secreto recuperable. Firmar archivos obliga a retenerlos enteros. Más errores de integración para cinco clientes | M | Integraciones frágiles |
| C. OAuth 2 «client credentials» con JWT | Estándar | No hay emisor de tokens en FLITO. El JWT revocado sigue vivo hasta vencer | L | Superficie nueva de autenticación |

Un hash SHA-256 sin sal basta porque el secreto es aleatorio de 256 bits: no hay diccionario que probar. Es el mismo criterio del token de la torre.

### 3.2 Número del ticket

Los IDs de Azure van por 15.2xx y los PR de GitHub por 1.080.

| Opción | A favor | En contra |
|---|---|---|
| **A. Secuencia desde 100001, sin prefijo (recomendada)** | Seis dígitos se distinguen a simple vista de los cinco de Azure. No coincide con ningún PR: `#1080` en GitHub enlaza al PR 1080 y `#100001` no enlaza a nada. Cabe en el patrón actual de 1 a 7 dígitos | El primer ticket no es el «1» |
| B. Desde 1 con prefijo (`T-1`) | Arranca en 1 | Obliga a escribir siempre el prefijo. Quien escriba `#1080` enlaza a un PR ajeno, y `HU 15202` podría ser Azure o un ticket |
| C. Desde 20001 | Más corto | Azure llega ahí con unos 4.700 elementos más; el proyecto ya consumió 15.200 |

La secuencia de PostgreSQL no repite, pero **puede saltar números** cuando una transacción se revierte. Garantizar que no haya saltos exigiría bloquear cada creación. Se aceptan los saltos.

### 3.3 Bitácora inmutable y anonimización futura

| Opción | A favor | En contra |
|---|---|---|
| **A. Eventos sin texto + tabla de textos (recomendada)** | El evento nunca cambia. Anonimizar vacía el texto y deja la historia: quién, cuándo y qué pasó | Una tabla y un JOIN más |
| B. Texto dentro del evento | Una sola tabla | Anonimizar exigiría desactivar el trigger: deja de ser inmutable |
| C. Cifrar por ticket y destruir la llave | Borrado criptográfico | Gestión de una llave por ticket. No permite buscar por título. Excesivo para esta etapa |

### 3.4 Detección de incidentes

| Opción | A favor | En contra | Esfuerzo |
|---|---|---|---|
| A. Dentro de la creación, con bloqueo por clave | Agrupa al instante | Pone en fila a todos los tickets de la misma falla, justo en el pico. Un fallo del detector tumbaría la creación | M |
| **B. Barrido único cada minuto (recomendada)** | No frena la entrada. Un solo proceso decide, así que no hay carrera al crear el incidente. Si falla, el siguiente minuto lo recupera | Hasta un minuto de demora | M |
| C. Trigger en la base | Sin proceso aparte | Reglas de negocio en SQL, difícil de probar | M |

### 3.5 Correos

| Opción | A favor | En contra |
|---|---|---|
| A. `notification_outbox` | Ya existe | Guarda cuerpo y destinatarios en claro. La clave de contexto es entera. Comparte cron con RNDC |
| **B. Cola propia por referencias (recomendada)** | No copia datos personales. Clave única por evento. Permite crear el token del enlace justo al enviar | Una cola más, con el molde de `flito_envio_soportes_outbox` |
| C. Enviar dentro de la petición | Simple | Pierde avisos si el correo falla y atrasa la creación |

---

## 4. Modelo de datos

### 4.1 Entidades

```mermaid
erDiagram
  SISTEMAS ||--o{ CREDENCIALES : "tiene"
  SISTEMAS ||--o{ MODULOS : "envia"
  MODULOS ||--o{ MODULOS : "submodulo"
  SISTEMAS ||--o{ TICKETS : "origen y afectado"
  TICKETS ||--o{ EVENTOS : "bitacora"
  TICKETS ||--o{ TEXTOS : "contenido"
  TEXTOS |o--o| EVENTOS : "texto del evento"
  TICKETS ||--o{ ADJUNTOS : "archivos"
  TICKETS ||--o{ REFERENCIAS : "tramites"
  ASIGNABLES |o--o{ TICKETS : "responsable"
  USERS |o--o| ASIGNABLES : "vinculo opcional"
  TICKETS ||--o{ ENLACES : "asignado sin acceso"
  TICKETS ||--o{ PREGUNTAS : "dato al cliente"
  INCIDENTES ||--o{ INCIDENTE_TICKETS : "agrupa"
  TICKETS ||--o{ INCIDENTE_TICKETS : "pertenece"
  INCIDENTES ||--o{ RESOLUCIONES : "se resuelve con"
  CAUSAS |o--o{ RESOLUCIONES : "causa conocida"
  TICKETS ||--o{ CORREO_ITEMS : "mencionado en"
  CORREOS ||--o{ CORREO_ITEMS : "agrupa por persona"
```

### 4.2 Esquema Drizzle propuesto

Archivos: `src/db/schema/flito-tickets.ts` (núcleo), `flito-tickets-incidentes.ts` y `flito-tickets-correos.ts`. Se re-exportan en `schema.ts`. Todo es `varchar` + CHECK, no `pgEnum`, como `flito-avisos.ts` (evita el error 55P04). Lo que sigue es un boceto para `danny` y `albert`; los nombres de índices y CHECK se completan al implementar.

```ts
// ── Catálogos y acceso ─────────────────────────────────────────────────────
export const flitoTicketSistemas = pgTable('flito_ticket_sistemas', {
  id: uuid('id').primaryKey().defaultRandom(),
  codigo: varchar('codigo', { length: 40 }).notNull(),          // único; ^[a-z0-9][a-z0-9-]*$
  nombre: varchar('nombre', { length: 80 }).notNull(),
  /** Mía y Mateo: reporta fallas de otros sistemas (tabla de destinos). */
  esCanal: boolean('es_canal').notNull().default(false),
  activo: boolean('activo').notNull().default(true),
  limitePorMinuto: smallint('limite_por_minuto').notNull().default(120),
});
// flito_ticket_sistema_destinos (canal_id, sistema_id) PK: sobre qué sistemas puede reportar un canal.

export const flitoTicketCredenciales = pgTable('flito_ticket_credenciales', {
  id: uuid('id').primaryKey().defaultRandom(),
  sistemaId: uuid('sistema_id').notNull().references(() => flitoTicketSistemas.id, { onDelete: 'restrict' }),
  etiqueta: varchar('etiqueta', { length: 80 }).notNull(),
  pista: varchar('pista', { length: 12 }).notNull(),            // últimos 4 caracteres, para reconocerla
  secretoHash: char('secreto_hash', { length: 64 }).notNull(),  // SHA-256 hex, único
  alcances: text('alcances').array().notNull(),                 // ⊆ {tickets:crear, tickets:consultar, adjuntos:subir}
  venceEn: timestamp('vence_en', { withTimezone: true }).notNull(),
  revocadaEn: timestamp('revocada_en', { withTimezone: true }),
  revocadaPorId: integer('revocada_por_id').references(() => users.id),
  ultimoUsoEn: timestamp('ultimo_uso_en', { withTimezone: true }), // se escribe como mucho una vez por hora
  creadaPorId: integer('creada_por_id').notNull().references(() => users.id),
  creadaEn: timestamp('creada_en', { withTimezone: true }).notNull().defaultNow(),
});

export const flitoTicketModulos = pgTable('flito_ticket_modulos', {
  id: uuid('id').primaryKey().defaultRandom(),
  sistemaId: uuid('sistema_id').notNull(),                      // FK
  padreId: uuid('padre_id'),                                    // FK compuesta (padre_id, sistema_id): mismo sistema
  nombre: varchar('nombre', { length: 80 }).notNull(),          // como llegó la primera vez; editable
  clave: varchar('clave', { length: 80 }).notNull(),            // plegada en la API (§8.2)
  estado: varchar('estado', { length: 12 }).notNull().default('por_revisar'), // por_revisar | aprobado | oculto
  fusionadoEnId: uuid('fusionado_en_id'),
});
// UNIQUE (sistema_id, clave) WHERE padre_id IS NULL · UNIQUE (padre_id, clave) WHERE padre_id IS NOT NULL

// flito_ticket_tipos(id, codigo, nombre, orden, activo) · flito_ticket_areas(idem)
// flito_ticket_prioridades(codigo PK, nombre, orden, horas_ans, por_defecto, activa) — una sola por_defecto (índice parcial)
// flito_ticket_reglas_area(id, sistema_id, modulo_id NULL, area_id) — UNIQUE por (sistema, módulo) y por sistema sin módulo

export const flitoTicketAsignables = pgTable('flito_ticket_asignables', {
  id: uuid('id').primaryKey().defaultRandom(),
  nombre: varchar('nombre', { length: 120 }),                   // NULL solo si anonimizado
  correo: varchar('correo', { length: 254 }),                   // obligatorio sin cuenta; UNIQUE lower(correo)
  sector: varchar('sector', { length: 80 }),
  usuarioId: integer('usuario_id').references(() => users.id, { onDelete: 'restrict' }), // UNIQUE parcial
  vinculadoEn: timestamp('vinculado_en', { withTimezone: true }),
  vinculadoPorId: integer('vinculado_por_id').references(() => users.id),
  activo: boolean('activo').notNull().default(true),
  anonimizadoEn: timestamp('anonimizado_en', { withTimezone: true }),
});

// ── Ticket ─────────────────────────────────────────────────────────────────
export const flitoTickets = pgTable('flito_tickets', {
  id: uuid('id').primaryKey().defaultRandom(),
  numero: integer('numero').notNull().default(sql`nextval('flito_ticket_numero_seq')`), // único, START 100001
  origenId: uuid('origen_id').notNull(),                        // quién lo creó (sale de la credencial)
  sistemaId: uuid('sistema_id').notNull(),                      // sistema con la falla; = origen salvo canales
  canal: varchar('canal', { length: 10 }).notNull(),            // api | flito | consola
  credencialId: uuid('credencial_id'),                          // solo canal api
  creadoPorId: integer('creado_por_id').references(() => users.id, { onDelete: 'restrict' }),
  claveIdempotencia: varchar('clave_idempotencia', { length: 120 }).notNull(), // UNIQUE (origen_id, clave)
  huellaSolicitud: char('huella_solicitud', { length: 64 }),    // SHA-256 del cuerpo canónico; NULL al anonimizar
  titulo: varchar('titulo', { length: 160 }),
  detalle: text('detalle'),
  reportanteNombre: varchar('reportante_nombre', { length: 120 }),
  reportanteCorreo: varchar('reportante_correo', { length: 254 }), // índice por lower()
  reportanteTelefono: varchar('reportante_telefono', { length: 20 }),
  companiaId: integer('compania_id').references(() => clients.id, { onDelete: 'restrict' }),
  moduloId: uuid('modulo_id'), submoduloId: uuid('submodulo_id'),
  moduloRecibido: varchar('modulo_recibido', { length: 80 }),   // tal cual llegó, aunque no se registre
  submoduloRecibido: varchar('submodulo_recibido', { length: 80 }),
  tipoId: uuid('tipo_id'), areaId: uuid('area_id'),
  prioridad: varchar('prioridad', { length: 20 }).notNull(),    // FK a prioridades.codigo
  estado: varchar('estado', { length: 12 }).notNull().default('nuevo'), // nuevo | en_gestion | en_espera | resuelto
  motivoEspera: varchar('motivo_espera', { length: 12 }),       // cliente | tercero | tecnologia | otro
  asignableId: uuid('asignable_id'),
  version: integer('version').notNull().default(1),
  ciclo: smallint('ciclo').notNull().default(1),                // sube al reabrir
  agrupacionAuto: boolean('agrupacion_auto').notNull().default(true),
  resueltoEn: timestamp('resuelto_en', { withTimezone: true }),
  anonimizadoEn: timestamp('anonimizado_en', { withTimezone: true }),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
  actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
  // Bloque 3 (ANS): ans_objetivo_min, ans_consumido_min, ans_corre_desde, ans_vence_en, ans_avisado_ciclo
});
// CHECK: (estado='resuelto') = (resuelto_en IS NOT NULL) · (estado='en_espera') = (motivo_espera IS NOT NULL)
// CHECK: anonimizado_en IS NOT NULL OR (titulo, detalle, reportante_nombre, reportante_correo NO NULL)
// CHECK: (canal='api') = (credencial_id IS NOT NULL) · canal IN ('flito','consola') exige creado_por_id
// Índices: (estado, creado_en) · (asignable_id, estado) · (sistema_id, modulo_id, tipo_id, creado_en) WHERE estado<>'resuelto'
//          · (ans_vence_en) WHERE estado IN ('nuevo','en_gestion')

export const flitoTicketTextos = pgTable('flito_ticket_textos', {
  id: uuid('id').primaryKey().defaultRandom(),
  ticketId: uuid('ticket_id').notNull(),
  cuerpo: text('cuerpo'),                                       // texto plano; NULL ⇔ anonimizado
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
  anonimizadoEn: timestamp('anonimizado_en', { withTimezone: true }),
});

export const flitoTicketEventos = pgTable('flito_ticket_eventos', {
  id: uuid('id').primaryKey().defaultRandom(),
  orden: bigserial('orden', { mode: 'number' }).notNull(),
  ticketId: uuid('ticket_id').notNull(),
  operacionId: uuid('operacion_id').notNull(),                  // agrupa los cambios de una misma acción
  tipo: varchar('tipo', { length: 30 }).notNull(),
  visibilidad: varchar('visibilidad', { length: 8 }).notNull().default('interna'),
  actorTipo: varchar('actor_tipo', { length: 10 }).notNull(),   // usuario | asignable | sistema | cliente | flito
  actorUsuarioId: integer('actor_usuario_id').references(() => users.id, { onDelete: 'restrict' }),
  actorAsignableId: uuid('actor_asignable_id'), actorCredencialId: uuid('actor_credencial_id'),
  campo: varchar('campo', { length: 30 }),                      // estado, prioridad, area, responsable…
  valorAnterior: varchar('valor_anterior', { length: 60 }),     // SOLO códigos o ids, nunca nombres ni texto libre
  valorNuevo: varchar('valor_nuevo', { length: 60 }),
  textoId: uuid('texto_id'),                                    // FK a textos, único
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
});
// CHECK de visibilidad: visibilidad='interna' OR tipo IN ('creado','respuesta_publica','pregunta_cliente','resuelto'). Reabrir es interno: su motivo lo escribe el equipo

// flito_ticket_adjuntos(id, ticket_id, evento_id NULL, origen, nombre NULL, storage_key NULL, mime, bytes, sha256,
//   visibilidad 'interna'|'asignado' (interna por defecto), asignable_id NULL, creado_en, retirado_en) — UNIQUE (ticket_id, sha256) WHERE retirado_en IS NULL
// flito_ticket_referencias(id, ticket_id, tipo 'tramite'|'otro', valor varchar(60)) — se resuelve al leer, sin FK

// ── Enlaces (dos clases, dos tablas) ────────────────────────────────────────
// flito_ticket_enlaces(id, ticket_id, asignable_id, token_hash NULL, correo_hash NULL, emitido_en, vence_en, revocado_en, motivo_revocacion,
//   ultimo_uso_en) — UNIQUE (ticket_id) WHERE revocado_en IS NULL
// flito_ticket_preguntas(id, ticket_id, pregunta_texto_id, respuesta_texto_id NULL, token_hash NULL, vence_en,
//   respondida_en, anulada_en, vencida_en, creada_por_id) — UNIQUE (ticket_id) con las tres últimas en NULL

// ── Incidentes (bloque 3) ───────────────────────────────────────────────────
// flito_ticket_reglas_incidente(id, sistema_id NULL, modulo_id NULL, tipo_id NULL, ventana_min, umbral_personas,
//   inactividad_min, activa)
// flito_ticket_incidentes(id, numero (secuencia propia, desde 1), asignable_id NULL, titulo, sistema_id, modulo_id, tipo_id, origen 'auto'|'manual', agrega_nuevos, estado
//   'abierto'|'resuelto', version, ultimo_ticket_en, creado_en, creado_por_id NULL, resuelto_en)
//   — UNIQUE NULLS NOT DISTINCT (sistema_id, modulo_id, tipo_id) WHERE origen='auto' AND estado='abierto' AND agrega_nuevos
// flito_ticket_incidente_tickets(id, incidente_id, ticket_id, modo 'regla'|'manual', agregado_en, agregado_por_id NULL,
//   retirado_en, retirado_por_id) — UNIQUE (ticket_id) WHERE retirado_en IS NULL
// flito_ticket_causas(id, sistema_id, modulo_id NULL, tipo_id NULL, titulo, causa, solucion, mensaje_publico, activa)
// flito_ticket_incidente_resoluciones(id, incidente_id, clave_idempotencia uuid, causa_id NULL, causa, solucion,
//   mensaje_publico, resuelta_por_id, resuelta_en, resultado jsonb) — UNIQUE (incidente_id, clave_idempotencia)
// flito_ticket_ans_compania(compania_id, prioridad, horas) PK compuesta

// ── Correos y ajustes ───────────────────────────────────────────────────────
// flito_ticket_correos(id, clave UNIQUE, plantilla, destinatario 'cliente'|'asignado'|'equipo', ticket_id, evento_id NULL,
//   asignable_id NULL, enlace_id NULL, pregunta_id NULL, estado 'pendiente'|'enviado'|'error'|'omitido', intentos,
//   proximo_intento_en, tomado_por, tomado_en, ultimo_codigo, message_id, creado_en, enviado_en)
// flito_ticket_correo_items(correo_id, ticket_id) PK
// flito_ticket_ajustes(id=1, remitente, correo_equipo, hora_inicio, hora_fin, dias_enlace, dias_pregunta, calendario_huella)
```

`UNIQUE NULLS NOT DISTINCT` existe desde PostgreSQL 15. **[V]** La base local es 16.14; la versión de los tres ambientes remotos se confirma antes de la migración. Si alguno es menor, se usa `COALESCE` en el índice.

### 4.3 Qué protege la base y no solo la API

| Tabla | Trigger (molde `0245`) |
|---|---|
| `flito_ticket_eventos` | Rechaza UPDATE, DELETE y TRUNCATE |
| `flito_ticket_textos` | Rechaza DELETE y TRUNCATE. Solo permite un UPDATE: `cuerpo` a NULL con `anonimizado_en` puesto. No tiene vuelta |
| `flito_tickets` | Rechaza DELETE y TRUNCATE. `numero`, `origen_id`, `canal`, `credencial_id` y `creado_en` no cambian. `titulo`, `detalle` y los datos de quien reporta solo pueden pasar a NULL al anonimizar |
| `flito_ticket_incidente_resoluciones` | Rechaza DELETE y TRUNCATE |

Es el mismo nivel de garantía de la `0245`: la aplicación es dueña de las tablas, así que quien administra la base podría quitar el trigger. Protege contra errores de código, no contra un administrador.

**Anonimizar después.** No se construye ahora. El modelo lo permite en una transacción: se vacían los textos y los datos de quien reporta, se retiran los adjuntos del almacenamiento y se anula la huella. Quedan número, estados, fechas y eventos. La causa, la solución y el mensaje de un incidente **no** se anonimizan, así que la pantalla debe advertir que ahí no van datos de personas.

---

## 5. Estados, transiciones y concurrencia

```mermaid
stateDiagram-v2
  [*] --> Nuevo: creado por API, FLITO o consola
  Nuevo --> EnGestion: tomar, asignar o cambiar estado
  Nuevo --> EnEspera: con motivo
  Nuevo --> Resuelto: resolver
  EnGestion --> EnEspera: con motivo o al preguntar al cliente
  EnEspera --> EnGestion: retomar, llega la respuesta o vence la pregunta
  EnGestion --> Resuelto: resolver con mensaje publico
  EnEspera --> Resuelto: resolver con mensaje publico
  Resuelto --> EnGestion: reabrir con motivo
```

- **Quién.** Todas las transiciones exigen sesión y función `tickets.*`. No hay endpoint para que el sistema de origen, el cliente o el asignado con enlace cambien el estado. Las dos excepciones automáticas son la respuesta del cliente y el vencimiento de la pregunta, que devuelven a «En gestión».
- **Resolver** exige un mensaje público. La causa interna es opcional en un ticket suelto y obligatoria en un incidente.
- **Dos personas sobre el mismo ticket.** Toda mutación envía `version`. Se ejecuta `UPDATE … WHERE id = $1 AND version = $2`; con cero filas responde 409 `ticket_cambio` con el estado y la versión actuales. La pantalla conserva lo escrito.
- **Las notas internas no llevan `version`:** solo agregan, así que dos personas pueden escribir a la vez.
- **Una acción, una transacción:** cambio del ticket, eventos, aviso y correo en cola se guardan juntos o no se guarda nada.
- **Orden de bloqueo:** incidente primero y luego tickets por `id` ascendente. Así dos operaciones masivas no se bloquean entre sí.

### Estado público

Lo único que ve un sistema por la API. Es una función con mapa exhaustivo, no una columna:

| Interno | Público |
|---|---|
| Nuevo | `recibido` |
| En gestión, En espera | `en_gestion` |
| Resuelto | `resuelto` |

«En espera» no se publica: diría que FLIT depende de un tercero o de una respuesta.

---

## 6. Acceso de sistemas y contrato HTTP

### 6.1 Credenciales

- **Formato:** `flk_<ambiente>_<43 caracteres base64url>`. El prefijo permite que gitleaks lo reconozca si aparece en un repositorio; hay que añadir la regla en `.gitleaks.toml`.
- **Emisión:** se muestra una sola vez, con `Cache-Control: no-store`. Se guardan el hash y los últimos cuatro caracteres.
- **Rotación:** se crea la segunda, el producto cambia y se revoca la primera. La tercera vigente responde 409. El conteo se hace con la fila del sistema bloqueada.
- **Vencimiento:** obligatorio, propuesto en 12 meses. La consola avisa 30 días antes.
- **Revocación:** inmediata. La credencial y el sistema se consultan en cada petición, sin caché.
- **Quién administra:** solo el Administrador (`exclusivaAdmin`, mecanismo existente en `src/modules/permisos/permisos-exclusivas.ts`). Cada mutación pasa por `audit()` sin el secreto.
- **Un ambiente, una credencial.** Una de DEV no existe en PDN.

### 6.2 Flujo de entrada

```mermaid
sequenceDiagram
  participant S as Producto FLIT
  participant R as /api/integracion/tickets/v1
  participant A as Autenticacion
  participant T as Servicio de tickets
  participant B as PostgreSQL
  participant M as MinIO
  participant C as Cron de correos
  S->>R: POST /tickets (Bearer, Idempotency-Key, JSON)
  R->>R: limite de fallidos por IP
  R->>A: hash del secreto
  A->>B: credencial vigente y sistema activo
  A-->>R: sistema y alcances
  R->>R: limite por sistema, luego lee el cuerpo (64 KB) y valida con Zod
  R->>T: crear(origen, datos, clave)
  T->>B: registra modulo si es nuevo (transaccion corta propia)
  T->>B: BEGIN, INSERT ticket ON CONFLICT (origen, clave) DO NOTHING
  alt ticket nuevo
    T->>B: evento creado (publico) y correo en cola, COMMIT
    R-->>S: 201 numero, estado recibido
  else misma clave y mismo cuerpo
    R-->>S: 200 mismo numero, repetido true
  else misma clave y otro cuerpo
    R-->>S: 409 clave_reutilizada
  end
  S->>R: POST /tickets/100001/adjuntos (multipart, 1 archivo)
  R->>T: valida tipo real por bytes y tope
  T->>M: guarda con clave opaca
  T->>B: inserta la fila, unica por ticket y sha256
  R-->>S: 201, o 200 si ya estaba
  C->>B: toma el correo, arma el texto y envia
  S->>R: GET /tickets/100001
  R-->>S: numero, estado publico y fechas
```

**Montaje.** Antes del `express.json` global y del `apiLimiter`, como los avisos de FLIT 2. Router propio con su manejador de errores; nunca llama a `next()` hacia fuera. Así el cuerpo se lee **después** de autenticar y el tope de 500 por IP no corta un pico legítimo. El router genera su propio `x-request-id`, porque el saneado global va después (`src/app.ts:260`).

### 6.3 API de sistemas — `/api/integracion/tickets/v1`

Autenticación: `Authorization: Bearer flk_…`. Los datos personales solo van en el cuerpo. En la ruta solo viaja el número del ticket, que no identifica a nadie.

| Método y ruta | Alcance | Cuerpo | Respuesta |
|---|---|---|---|
| `POST /tickets` | `tickets:crear` | ver abajo; cabecera `Idempotency-Key` de 8 a 80 caracteres | 201 `{ numero, estado, creadoEn, repetido:false, avisos:[] }` · 200 si es repetido |
| `POST /tickets/:numero/adjuntos` | `adjuntos:subir` | multipart, un archivo por petición | 201 `{ id, repetido:false }` · 200 si el mismo archivo ya estaba |
| `GET /tickets/:numero` | `tickets:consultar` | — | 200 `{ numero, estado, creadoEn, resueltoEn }` |

```ts
// packages/shared-types/src/flito-tickets-api.ts
interface CrearTicketSistema {
  sistema?: string;                     // SOLO canales (Mía, Mateo): código del sistema afectado. A los demás: 400
  titulo: string;                       // 3..160
  detalle: string;                      // 10..8000
  reportante: { nombre: string; correo: string; telefono?: string };
  modulo?: string; submodulo?: string;  // ≤80; submodulo exige modulo
  tipo?: string;                        // código del catálogo de FLITO
  clienteNit?: string;                  // si coincide con una compañía, la vincula; si no, no se guarda
  referencias?: Array<{ tipo: 'tramite' | 'otro'; valor: string }>; // ≤10
}
```

- El cuerpo es `.strict()`: un campo de más es 400. Enviar `prioridad` es 400, porque la fija el equipo.
- Un `tipo` desconocido **no** pierde el ticket: entra sin tipo y la respuesta trae `avisos: ['tipo_desconocido']`.
- **Consulta:** se busca por `numero` **y** `origen_id`. Un ticket ajeno y uno inexistente devuelven el mismo 404.
- **Adjuntos:** se busca el ticket por `numero` **y** `origen_id`, igual que en la consulta. PNG, JPG o PDF, con tipo declarado igual al detectado (`checkMagicNumber`); 10 MB por archivo; 5 por ticket; solo si no está resuelto. El tope se comprueba con el ticket bloqueado. Si falla la base después de subir, el objeto va a `flito_storage_borrados_pendientes`.
- **Errores** `{ error, codigo }`, sin repetir el valor recibido: 400 `campo_invalido`, 401 `credencial_invalida` (sin decir si venció, se revocó o no existe), 403 `alcance_insuficiente`, 404, 409, 413, 415 y 429 con `Retry-After`.

**Límites**

| Qué | Tope propuesto |
|---|---|
| Autenticaciones fallidas | 20 por minuto por IP. Se cuenta solo después de un 401; **no** con `skipSuccessfulRequests`, que suma al entrar y frenaría picos válidos. Una credencial válida nunca se frena por fallos ajenos de la misma IP |
| Creación | `limite_por_minuto` del sistema, 120 por defecto. Se cuenta por sistema: con dos credenciales vigentes no se duplica |
| Adjuntos | 30 por minuto por sistema y 2 en proceso a la vez. El cupo se toma **antes** de multer y, lleno, responde 429. `crearLimitador` no sirve aquí: encola sin límite |
| Consulta | 300 por minuto por sistema |
| Correo «creado» a una misma dirección | 10 por hora. Los demás tickets entran igual y su correo queda `omitido`. Evita usar la API para llenarle el buzón a alguien |

**Contrato para los consumidores.** `contracts/openapi/tickets-sistemas.v1.yaml`, escrito a mano y con visibilidad `compartible`, como `flit2-integracion.v1.yaml`. El interno se regenera con `npm run contrato:generar`. **[V]** El generador reconoce la autenticación por el nombre del middleware (`scripts/contratos/generar-openapi.mjs:214`) y solo conoce el esquema JWT (`:698`): hay que añadirle el de credencial de sistema, o estas rutas saldrían como públicas.

### 6.4 API interna — `/api/flito/tickets`

`authMiddleware` + `exigirFuncion`, montada **sin** `conAlcance`: cerrada a todo usuario con enlace.

| Método y ruta | Función |
|---|---|
| `POST /buscar` (filtros en el cuerpo, paginado) | `tickets.consola.ver` |
| `GET /:id` · `GET /numero/:numero` · `GET /:id/eventos` · `GET /:id/adjuntos/:adjuntoId` | `tickets.consola.ver` |
| `GET /:id/sugerencias` (causas conocidas) | `tickets.consola.ver` |
| `POST /` (a nombre de otra persona) · `POST /:id/adjuntos` | `tickets.consola.crear` |
| `POST /:id/estado` · `/clasificacion` · `/asignar` · `/notas` · `/respuestas` · `/preguntas` | `tickets.gestion.operar` |
| `POST /:id/respuestas/vista` (cómo le llegaría al cliente; no guarda ni envía) · `POST /opciones/companias/buscar` | `tickets.gestion.operar` |
| `POST /:id/enlace/reenviar` · `/enlace/revocar` · `/preguntas/:preguntaId/anular` | `tickets.gestion.operar` |
| `POST /:id/resolver` · `POST /:id/reabrir` | `tickets.gestion.resolver` |
| `POST /incidentes/buscar` · `GET /incidentes/:id` | `tickets.consola.ver` |
| `POST /incidentes` · `/incidentes/:id/tickets` · `/incidentes/:id/tickets/retirar` · `PATCH /incidentes/:id` | `tickets.incidentes.gestionar` |
| `POST /incidentes/:id/resolver` | `tickets.incidentes.gestionar` y `tickets.gestion.resolver` |
| `GET /tablero` | `tickets.tablero.ver` |
| `/directorio…` · `/catalogos…` · `/reglas…` · `/ans…` · `/causas…` | `tickets.configuracion.administrar` |
| `/sistemas…` · `/credenciales…` | `tickets.credenciales.administrar`, exclusiva del Administrador |

Las rutas literales se declaran antes que `/:id`.

`POST /` con `asignableId` exige además `tickets.gestion.operar`: asignar es «Gestionar» (§7). Sin ella, 403 y no se crea nada.

**Crear desde FLITO sin acceso a la consola:** `POST /api/flito/tickets/solicitudes`. Cualquier usuario con sesión, también con enlace. Toma el nombre del usuario; si no tiene correo registrado, lo pide. Devuelve solo el número. Se declara en `RUTAS_TRANSVERSALES`, como hoy las de Dr. Flit, porque solo escribe datos del propio usuario. Si el usuario tiene compañía, el ticket la hereda: compañía y usuario salen de la sesión, nunca del cuerpo.

- **Límite:** 5 por hora por usuario, como `drflitCasosLimiter`.
- **Idempotencia:** la clave incluye el id del usuario. Si no, dos personas con la misma clave chocarían, porque es única por origen.
- **Archivos:** `POST /api/flito/tickets/solicitudes/:id/adjuntos`, hasta cinco, solo si `creado_por_id` es el usuario de la sesión. También va en `RUTAS_TRANSVERSALES`.

### 6.5 API de enlaces — `/api/public/tickets`

Sin sesión. Todo es POST con el token en el cuerpo, salvo la carga de archivos, que lo lleva en una cabecera que no se registra; las páginas son `/soporte/asignado#<token>` y `/soporte/responder#<token>`.

| Ruta | Qué hace |
|---|---|
| `POST /asignado/consultar` | El ticket acotado (§9.2) |
| `POST /asignado/responder` | Agrega una respuesta interna. No cambia el estado |
| `POST /asignado/adjunto` | Descarga un adjunto del ticket |
| `POST /pregunta/consultar` | Número del ticket y pregunta. Nada más |
| `POST /pregunta/responder` | Guarda la respuesta y consume el enlace |
| `POST /asignado/adjuntar` · `/pregunta/adjuntar` | Un archivo por respuesta. Token en cabecera |
| `POST /asignado/renovar` · `/pregunta/renovar` | Envía un enlace nuevo al correo registrado (§17.1). Responde 202 sin mostrar el correo |

**Carga pública.** El token se valida **antes** de leer el archivo. Orden: validar, subir y, en una transacción, consumir el token e insertar la fila. Si pierde la carrera, el objeto va a `flito_storage_borrados_pendientes`. Aplican los mismos controles de tipo, el tope de cinco por ticket y un cupo de subidas simultáneas.

---

## 7. Permisos

Ítem `pagina.flito_tickets` y, para la configuración, `pagina.flito_tickets_config`. Las operaciones nacen en el árbol, como en la `0385`.

| Acción del árbol | Operaciones | Reparto inicial |
|---|---|---|
| Ver tickets | `tickets.consola.ver` | `admin` |
| Crear a nombre de otra persona (también permite ver los tickets) | `tickets.consola.crear`, con `tickets.consola.ver` de apoyo | `admin` |
| Gestionar (también permite ver los tickets) | `tickets.gestion.operar` y `tickets.gestion.resolver`, con `tickets.consola.ver` de apoyo | `admin` |
| Gestionar incidentes | `tickets.incidentes.gestionar` | `admin` |
| Ver el tablero | `tickets.tablero.ver` | `admin` |
| Configurar | `tickets.configuracion.administrar` | `admin` |
| Administrar accesos de sistemas | `tickets.credenciales.administrar` | Solo `admin`, no delegable |
| Pedir soporte | sin función: basta la sesión | Todos |

- «Ver tickets» **no** se marca como `lectura`: esa marca la recibe el rol auditor (migración `0396`, cabecera), y el ticket lleva datos personales y texto libre.
- El equipo de soporte recibe sus funciones desde la pantalla de roles. No se crea un rol nuevo.
- `tickets.gestion.resolver` va separada en el código aunque hoy viaje en la misma acción. Permite restringir después quién cierra sin tocar rutas.

---

## 8. Reglas de catálogos, asignables y avisos

### 8.1 Origen y sistema afectado

El origen sale siempre de la credencial. Para un producto normal, sistema afectado y origen son el mismo. **Mía y Mateo son un caso distinto:** su credencial dice «Mía», pero la falla puede ser de FLIT 2.0. Por eso el modelo separa `origen_id` de `sistema_id`, y un canal puede indicar un `sistema` de su lista autorizada (pregunta P2).

### 8.2 Módulos que llegan solos

1. Se recorta, se colapsan espacios, se pasa a minúscula y se quitan tildes con `normalize('NFD')`. «Liquidación », «LIQUIDACION» y «liquidación» son la misma clave.
2. `INSERT … ON CONFLICT DO NOTHING` y luego lectura. No se actualiza ningún contador en la fila: en un pico sería el punto donde todos esperan.
3. Entra como «por revisar» y ya se puede filtrar por él.
4. **Topes:** 200 módulos por sistema y 50 submódulos por módulo. Superado el tope, el ticket se crea sin módulo registrado y conserva el texto recibido.
5. **Datos personales por error:** si el texto contiene `@` o seis dígitos seguidos, no se registra como módulo ni se conserva. El ticket entra con el aviso `modulo_no_valido`.
6. **Fusionar** dos módulos mueve los tickets y las reglas al destino, y la fila vieja queda como alias: el próximo ticket con ese nombre cae en el destino. No se permite fusionar en un módulo ya fusionado.

**Área:** gana la regla de sistema y módulo; luego la del sistema; si no hay, queda sin área. Se aplica solo al crear: cambiar una regla no mueve tickets existentes.

### 8.3 Directorio de asignables

- Una fila por persona. Para alguien con cuenta se elige el usuario; nombre y correo se leen de `users`. Para alguien sin cuenta, nombre y correo son obligatorios.
- **Vincular después:** se pone `usuario_id` en la misma fila. Tickets y eventos apuntan a la fila del directorio, así que el historial queda intacto.
- **La vinculación es manual.** Si aparece una cuenta con el mismo correo, la consola lo sugiere. Hacerlo solo sería inseguro: **[V]** `users.email` no es único ni verificado.
- Si ya hay otra fila vinculada a ese usuario, responde 409. Unir dos personas del directorio no se diseña.
- **Con cuenta pero sin permiso** sobre el módulo se trata como alguien sin cuenta: recibe enlace. La regla mira la función `tickets.consola.ver`, no si existe usuario.
- **Desactivar** a una persona es siempre posible y revoca sus enlaces en el momento. Sus tickets quedan marcados «responsable inactivo» para reasignar. Bloquear la baja hasta reasignar dejaría con acceso a quien ya se fue.

### 8.4 Avisos

| Suceso | Cliente | Responsable | Equipo de Soporte |
|---|---|---|---|
| Creado | Correo | — | Campana agrupada cada 10 min, con la cantidad (P9) |
| Asignado o reasignado | — | Campana y correo | — |
| Cambio de estado o prioridad hecho por otra persona | — | Campana y correo | — |
| Nota interna de otra persona | — | Campana | — |
| Respuesta del cliente o del asignado externo | — | Campana y correo | Campana si no hay responsable |
| Respuesta pública del equipo | Correo (P3) | — | — |
| Pregunta al cliente | Correo con enlace | — | — |
| Vencido | — | Campana y correo | Campana y correo |
| Incidente detectado | — | — | Campana |
| Resuelto | Correo | — | — |

- Nadie recibe aviso de lo que hizo él mismo. Quien no tiene cuenta solo recibe correo; quien tiene cuenta sin correo, solo campana.
- **Equipo de Soporte** = usuarios activos sin enlace con `tickets.gestion.operar` (`usuariosConFuncion`) para la campana, y el buzón de `ajustes.correo_equipo` para el correo.
- **Campana:** tipos nuevos `ticket_asignado`, `ticket_cambio`, `ticket_respuesta`, `ticket_vencido`, `tickets_nuevos` e `incidente_detectado`; `ref_tipo` nuevos `ticket` e `incidente`. Exige una migración de los CHECK `flito_avisos_usuario_tipo_chk` y `…_ref_tipo_chk`, y una tercera variante en `AvisoUsuarioDto`. El número se resuelve con JOIN al leer. **[V]** La campana solo se monta para ciertas funciones (`apps/web/src/components/flit/CampanaAvisos.tsx`, cabecera): hay que incluir las de tickets.
- **Sin duplicados en la campana:** `clave = <tipo>:<ticketId>:<eventoId>`; para el vencimiento, `<ticketId>:<ciclo>`.

### 8.5 Cola de correos

- **Clave única por suceso.** Reintentar la acción no crea otro correo. En un incidente la clave es resolución + ticket representante de esa persona.
- **El texto se arma al enviar**, desde el evento público. La dirección se lee en ese momento.
- **Toma con `FOR UPDATE SKIP LOCKED`**, 25 correos por minuto, hasta 5 intentos con espera creciente. **[I]** Office 365 limita el envío por SMTP a unos 30 mensajes por minuto y el buzón es el mismo del resto de FLITO; se confirma el valor antes de fijar el tope.
- **Garantía real: al menos una vez.** Si el proceso muere entre el envío y la marca, el correo puede salir dos veces. No hay forma de evitarlo con SMTP. Todo lo demás (doble clic, reintento, dos procesos) sí queda cubierto.
- **Sin SMTP o sin remitente configurado** no se toman filas ni se gastan intentos, y la consola lo muestra.
- **Antes de cada envío con enlace**, una transacción comprueba que el ticket siga abierto, el enlace no esté revocado y el asignado sea el mismo, y guarda el hash del token y el de la dirección. Así, reasignar con el correo en cola no le envía nada a la persona anterior. Si el envío falla, el enlace queda como estaba. No cubre que el proceso muera entre guardar el hash y enviar: el enlace anterior no sirve hasta el reintento, unos 10 minutos, y si era el quinto intento hay que reenviarlo a mano.
- **A quién se puede escribir:** variable `TICKETS_CORREO_DOMINIOS_PRUEBA`, **cerrada por defecto**. Sin valor no se envía nada; con dominios, solo a ellos, y lo demás queda `omitido`; PDN declara `*`. Evita escribirle a un cliente real desde una prueba.
- **Ambiente de las credenciales:** `flk_<ambiente>` necesita `DEPLOY_ENVIRONMENT`. Si no está definida, no se emiten credenciales. **[V]** Los ConfigMap de `flito-dev`, `flito-qa` y `flito-pdn` tienen el mismo servidor SMTP, y ninguno define `DEPLOY_ENVIRONMENT`.

---

## 9. Seguridad y datos personales

### 9.1 Que un evento público no filtre lo interno

1. **Dos campos, dos textos.** Resolver recibe `mensajePublico` y `notaInterna` por separado; nunca se copia uno en otro.
2. **La base lo limita:** el CHECK de `visibilidad` impide marcar como pública una nota, una asignación o un cambio de prioridad.
3. **DTO en lista blanca:** el de sistemas tiene cuatro campos fijos. No se construye quitando campos al interno.
4. **Las plantillas al cliente** solo reciben número, título, sistema y mensaje público. **«Creado» lleva solo el número, sin título**, también si entró por API: el título lo escribe cualquiera y el correo puede ser de un tercero, así que serviría para enviar engaños desde el buzón de FLIT. Nunca llevan el responsable, el área, el incidente ni cuántas personas reportaron lo mismo.
5. **Prueba centinela:** crea un ticket con marcas únicas en cada campo interno y falla si alguna aparece en la API de sistemas, en los correos al cliente o en la página de la pregunta.

### 9.2 Los dos enlaces

| | Asignado sin acceso | Pregunta al cliente |
|---|---|---|
| Página | `/soporte/asignado#…` | `/soporte/responder#…` |
| Tabla | `flito_ticket_enlaces` | `flito_ticket_preguntas` |
| Alcance | Un ticket: número, sistema, módulo, título, detalle, estado, prioridad, vencimiento, adjuntos de quien reporta y los suyos, instrucción de la asignación, respuestas públicas y las suyas | Una pregunta |
| No ve | Notas internas, archivos del equipo o de un asignado anterior, correo y teléfono de quien reporta, otros tickets, incidente | El detalle, los adjuntos y el estado |
| Puede | Leer y responder varias veces. No resuelve ni reasigna | Responder una vez |
| Vence | 30 días desde el último envío | 7 días |
| Se revoca | Al reasignar, resolver, desactivar, obtener permiso o a mano. También deja de servir al vincular una cuenta o si cambia el correo de la persona | Al responder, anular, resolver o preguntar de nuevo |
| Uso único | No | Sí: `UPDATE … WHERE token_hash = $1 AND respondida_en IS NULL AND anulada_en IS NULL AND vence_en > now()` |

Reglas comunes:

- 32 bytes aleatorios, en el fragmento de la URL y en el cuerpo del POST; nunca en la ruta ni en la consulta.
- **El token se genera al enviar el correo** y solo se guarda su hash. No queda en la cola ni se puede volver a ver; «Reenviar» emite otro y mata el anterior. Es una diferencia con ADR-0058, que lo cifra porque allí el administrador necesita copiarlo.
- Abrir el enlace no lo consume, así que los antivirus que visitan los enlaces de un correo no lo gastan.
- Respuestas con `no-store`, `noindex` y `no-referrer`. 404 idéntico para token inexistente, revocado o ajeno; 410 con el motivo solo si venció por tiempo o la pregunta ya se respondió.
- Límites por IP: consultar 30 por minuto, responder 5 por minuto, descargar 20 por minuto.
- El correo reenviado a otra persona le da el mismo acceso. Se acepta por el alcance corto y el vencimiento; para algo más sensible, la respuesta correcta es darle una cuenta.

### 9.3 Registro de acceso a datos personales

| Lectura | `resource_tipo` / `accion` | Si falla el registro |
|---|---|---|
| Bandeja y búsqueda | `flito_ticket` / `search`, solo cantidad de filas | Sigue, queda en el log (regla 16: bandejas fallan abierto) |
| Detalle y bitácora | `flito_ticket` / `read`, `resource_id` = número | Sigue, queda en el log |
| Vista previa del correo al cliente: lleva su dirección | `flito_ticket` / `read`, `resource_id` = número | Sigue, queda en el log |
| Buscar el cliente de un ticket: puede ser una persona | `client` / `search`, solo cantidad de filas | Sigue, queda en el log |
| Descarga de adjunto con sesión | `flito_ticket` / `export` | Sigue, queda en el log |
| Consulta o descarga con enlace de asignado | `flito_ticket` / `read` o `export`, `user_id` NULL, motivo con el id del asignable | **503 sin datos** (`logPiiAccessOrThrow`, ADR-0058 D6): es el único rastro |
| Directorio de asignables | `flito_ticket_asignable` / `read` | Sigue, queda en el log |
| API de sistemas y pregunta al cliente | No se registra: no entregan datos personales | — |

El motivo nunca lleva lo buscado, el título ni el correo. Las mutaciones van por `audit()` y por la bitácora del ticket.

### 9.4 Otras reglas

- **Texto plano.** Título, detalle y notas se guardan y se pintan como texto. En correos pasan por `escapeHtml`. Sin `dangerouslySetInnerHTML`.
- **Asunto del correo:** número y sistema, sin el título. El título lo escribe quien reporta y puede llevar una placa o un nombre.
- **Logs:** nunca el cuerpo, el secreto ni el token. Se agregan `secreto`, `correo`, `detalle` y `mensajePublico` a `REDACT_PATHS` como segunda barrera, en la raíz y anidados (`*.x` cubre un solo nivel). Los tests generan los secretos al ejecutarse: `.gitleaks.toml` excluye esas carpetas.
- **Descargas:** por endpoint propio, con `attachment`, `nosniff` y tipo tomado de los bytes. No se usa la URL firmada `/api/files`: lleva la firma en la consulta y se puede reenviar (ADR-0058 D11).
- **Antivirus:** **[V]** no hay escáner de archivos en el repo. Los adjuntos llegan de fuera y los abre el equipo. Mitigación: solo PNG, JPG y PDF verificados por bytes y siempre como descarga. `william` lo acepta con condiciones; el riesgo que queda (un PDF malicioso puede pasar) lo **aceptó David el 2026-12-30**. Condiciones: sin OCR ni vista previa en el servidor, nombre saneado y la consola marca «Archivo externo, sin analizar».
- **Conservación:** el ticket y sus adjuntos se conservan y crear no pide autorización. Es la regla de la épica y **choca con la política publicada**, que pide casilla y borra a los 30 días. Bloquea la salida a producción, no el desarrollo.
- **Documentos por actualizar:** `docs/privacy/retencion-flito-tickets.md` (nuevo) y `registro-terceros-destinatarios.md`.

---

## 10. Incidentes

### 10.1 Detección

Cada minuto, con `withLock('flito-tickets-detector')`:

1. **Sumar a un incidente abierto.** Un ticket no resuelto, con `agrupacion_auto` y sin incidente, entra al incidente automático abierto de su mismo sistema, módulo y tipo, si este recibió algún ticket en las últimas 4 horas (`inactividad_min`).
2. **Crear uno nuevo.** Se agrupan los tickets sueltos por sistema, módulo y tipo dentro de la ventana. Si llegan a **5 personas distintas en 60 minutos**, nace el incidente.

**Contra los falsos positivos**

- Se cuentan **personas distintas** (correo en minúscula), no tickets: alguien que reporta cinco veces no crea un incidente.
- Sin módulo no se agrupa solo. Sin tipo, solo con otros sin tipo. El tipo es opcional en la API: si los productos no lo envían, esa será la situación común.
- **Agrupar no tiene efecto hacia fuera:** no avisa al cliente, no cambia estado, prioridad ni ANS. Una agrupación equivocada se corrige con un clic.
- **Sacar un ticket** pone `agrupacion_auto = false`: el detector no lo vuelve a meter. Agregarlo a mano sigue siendo posible.
- Reglas editables: gana la más específica y se pueden apagar por módulo.

**Contra las carreras:** un solo barrido a la vez; un ticket solo puede estar en un incidente (índice único parcial); un solo incidente automático abierto por combinación. Si el bloqueo venciera a mitad de un barrido, los índices impiden el duplicado y el siguiente minuto continúa.

**Agrupación manual:** el equipo elige tickets de cualquier sistema. Un incidente manual no recibe tickets nuevos salvo que se active `agrega_nuevos`.

### 10.2 Resolver en bloque

`POST /incidentes/:id/resolver` con `{ claveIdempotencia, ticketIds, causa, solucion, mensajePublico, guardarCausa }`.

1. Inserta la resolución con su clave. Si ya existe, devuelve el resultado guardado y no hace nada más.
2. Bloquea el incidente y luego los tickets, por id.
3. Resuelve **solo los de la lista enviada** que sigan en el incidente y sin resolver. Los demás vuelven en `omitidos`.
4. Escribe en cada ticket su evento interno y su evento público.
5. Encola **un correo por persona**: agrupa por correo en minúscula y lista los números y títulos de esa persona. Si los nombres difieren, el saludo va sin nombre.
6. Si no quedan tickets pendientes, el incidente pasa a «resuelto». Si entraron otros mientras tanto, sigue abierto y la respuesta dice cuántos faltan.

Todo en una transacción, con tope de 500 tickets. No se valida `version` del incidente a propósito: en plena caída cambiaría a cada minuto y nunca se podría cerrar. La lista exacta da la misma seguridad.

**Reabrir** uno de esos tickets lo saca del incidente con `agrupacion_auto = false`: si volvió, su causa no era la común.

### 10.3 Causa conocida

Al resolver se puede guardar causa, solución y mensaje. En un ticket nuevo, `GET /:id/sugerencias` muestra hasta tres del mismo sistema y módulo, primero las del mismo tipo y luego las más recientes. **Solo sugiere:** la persona la aplica y puede editar el mensaje. No hay respuesta automática ni búsqueda por parecido de texto.

---

## 11. ANS en horas hábiles

- **Módulo puro** con dos funciones: minutos hábiles entre dos instantes y «sumar N minutos hábiles». Festivos, horario y hora actual los recibe quien llama.
- Las funciones genéricas de `flito-logistica.dias-habiles.ts` pasan a `src/shared/calendario/dias-habiles.ts` y logística las re-exporta, sin cambio de comportamiento. Es lo que ya se hizo con `reloj-bogota.ts`.
- **Qué se guarda:** objetivo, consumido, desde cuándo corre y cuándo vence. Se recalculan en cada transición, en la misma transacción.

| Suceso | Reloj |
|---|---|
| Creación | Corre. Un sábado empieza el lunes a las 8:00 |
| Pasa a «En espera» | Suma lo consumido, se detiene y borra la hora de vencimiento |
| Sale de «En espera» | Vuelve a correr con lo que faltaba |
| Cambia prioridad o compañía | Cambia el objetivo; lo consumido se conserva |
| Resolver | Se detiene y el resultado queda en la bitácora |
| Reabrir | Ciclo nuevo desde cero (P7) |

- **Objetivo:** excepción de la compañía y prioridad; si no hay, horas de la prioridad. La compañía se conoce por el NIT que envía el sistema, por el usuario de FLITO o porque el equipo la asigna.
- **Vencimiento:** cada 5 minutos se buscan los vencidos sin avisar en su ciclo. Un aviso por ciclo.
- **Cambiar festivos u horario** recalcula el vencimiento de los tickets abiertos: el mismo proceso compara una huella del calendario. No depende de que logística avise.
- **Cambiar las horas por prioridad** solo aplica a tickets nuevos o a los que cambien de prioridad: el objetivo queda copiado en cada ticket.

**Si el calendario está vacío.** El reloj **sigue** y los festivos cuentan como días hábiles. Vence antes de lo debido: se avisa de más, nunca de menos. No se bloquea la creación. La consola muestra «No hay festivos cargados para <año>» y el servidor lo deja en el log. La condición se evalúa por año: tener los de 2026 no sirve para 2027.

**Un solo calendario.** Se lee `flito_logistica_festivos`; crear otra tabla llevaría a dos listas distintas. La configuración de tickets puede agregar y quitar festivos con su propia función, y la pantalla advierte que también afecta los contadores de logística.

---

## 12. Retiro de Dr. Flit

### 12.1 Inventario verificado

| Superficie | Dónde | Destino |
|---|---|---|
| Módulo API completo | `src/modules/flito-dr-flit/` (16 archivos y `ayuda/`) | Borrar |
| Montaje y cron | `src/app.ts:55,368` · `src/server.ts:60,207,275` | Borrar |
| `POST /buscar` de SOAT, impuestos, derechos y trámites | `flito-soat.routes.ts:266` · `flito-impuestos.routes.ts:410` · `flito-derechos.routes.ts:142` · `flito-tramites.routes.ts:155` | **Borrar las cuatro rutas**, no solo su guarda: el único consumidor es `apps/web/src/lib/drFlitGestionConsulta.ts:24`. Los servicios `cola`, `colaImpuestos`, `listarDerechos` y `listar` se quedan: los usan los listados |
| Ayudantes | `src/shared/dr-flit-gestion.ts` · tres limitadores en `rateLimiter.ts:303,790,807` | Borrar |
| Frontera | `frontera-enlace.ts:117-137`, cuatro rutas transversales | Borrar y poner la de `solicitudes` |
| Variables | `config/env.ts:441-502` y validaciones `:571-582` · `.env.example:441-480` | Borrar, **menos `DEPLOY_ENVIRONMENT`**: la usa `shared/ia-consumo/registro.ts:32` |
| Salud de IA | `src/modules/ai/anthropic-health.ts:58` | Quitar la entrada `drflit` |
| Consumo de IA | `src/shared/ia-consumo/catalogo.ts:44` | Quitar el emisor. **Conservar** los registros históricos y su etiqueta en el visor |
| Fichas del API (`dr-flit/ayuda`) | `ayuda/fichas-ayuda.generated.ts`, `apps/api/scripts/generar-ayuda-drflit.ts`, script `ayuda:drflit` | Borrar. Es una **copia generada** que solo lee el chat (`dr-flit-ia.contexto.ts:18`) |
| Fichas de la Ayuda de FLITO | `apps/web/src/content/ayuda/*.md`, `catalogo.ts`, `cargarFichas.ts`, `lib/ayudaFicha.ts`, `lib/ayudaBusqueda.ts`, `components/ayuda/` | **Conservar.** La página de Ayuda no depende de Dr. Flit |
| Web | `components/drflit/`, `components/shell/DrFlitMontaje.tsx`, `lib/drFlit*.ts`, `public/assets/dr-flit/` | Borrar |
| Espacio reservado al botón flotante | `AppShell.tsx`, `FlitNavBar.tsx`, `BarraEnvioSolicitud.tsx`, `CuadroRol.tsx`, `kit-react.css:396-404`, `Layout.tsx:76`, `lib/auth.tsx:7,169,190,209,251` | Quitar solo lo de Dr. Flit |
| Permisos (`src/modules/permisos/`) | En `arbol/`: `acciones-dr-flit.ts`, `sql-dr-flit.ts`, `expansion.ts`, `acciones-finanzas.ts:24`, `sql-legado.ts:19`. En la raíz: `catalogo-operaciones.ts:835`, `inventario-guardas.ts:141`, `inventario.generado.ts`. Además `src/scripts/generar-seed-permisos.ts` | Borrar y regenerar |
| Tipos | `shared-types/src/flito-dr-flit*.ts` (3), `permisos-arbol/dr-flit.ts`, `permissions.ts`, `index.ts` | Borrar |
| Pruebas | `__tests__/services/flito-dr-flit/`, cuatro `flito-*-buscar.test.ts`, `apps/web/e2e/tests/dr-flit*.spec.ts` (10), `e2e/helpers/auth.ts`, pruebas de permisos y frontera | Borrar o ajustar |
| Pruebas de migraciones | `migracion-0245`, `0246`, `0247` | Conservar mientras existan las tablas |
| Contrato y documentos | `flito-api.v1.yaml` (regenerar), `consumos-salientes.md:29-30`, `registro-terceros-destinatarios.md:319,322`, `retencion-flito-dr-flit.md`, `docs/arquitectura/*.c4` | Actualizar |
| Skill de ayuda | `.flitai/skills/flit-ayuda-flito/SKILL.md:57-58` pide regenerar el archivo del chat | Quitar ese paso, o fallará en el siguiente PR con ayuda |
| Configuración remota | `flit-gitops/services/flito-{dev,qa,pdn}`: `DRFLIT_ADO_MODO`, `DRFLIT_ADO_ORG_URL`, `DRFLIT_IA_HABILITADA` y el secreto `DRFLIT_ADO_PAT` | Quitar en un commit aparte y **revocar el PAT en Azure** |
| Tablas | `flito_drflit_autorizaciones`, `flito_drflit_casos_soporte`, `flito_drflit_cupo_ia` | §12.3 |

**[V]** `DRFLIT_PURGA_CRON_ENABLED` no aparece en la configuración de ningún ambiente de `flit-gitops`. La purga a 12 meses **no estaría corriendo** salvo que la variable se defina por otra vía.

### 12.2 Orden

1. **Condición:** bloques 1 a 3 probados y «Pedir soporte» funcionando. Nunca debe haber un momento sin forma de pedir ayuda.
2. **Web:** retirar el panel y poner la entrada nueva.
3. **API y tipos en el mismo PR**, para que no quede un cliente llamando rutas inexistentes. Una pestaña vieja abierta recibirá 404 hasta recargar.
4. **Permisos:** migración de solo borrado en `permisos_usuario_funcion`, `permisos_rol_funcion` y `permisos_funciones` (molde `0341`). `menu.general` **no** se toca. Durante el despliegue el pod viejo responderá 403 en Dr. Flit. **[V]** Una diferencia de catálogo solo se registra en el log, no impide arrancar (`src/server.ts:89-91`).
5. **Configuración y secreto:** en `flit-gitops`, después del despliegue. Una variable sobrante no hace daño; una faltante con el código viejo, sí.
6. **Tablas:** en una migración posterior, no en ese PR.

### 12.3 Tablas

- `flito_drflit_cupo_ia`: se puede borrar enseguida. No tiene valor probatorio.
- `flito_drflit_casos_soporte`: relaciona usuario y número de Azure. Sirve mientras se cierran allá los casos vivos. Borrar cuando se cierre el último o al cumplir los 12 meses de su política.
- `flito_drflit_autorizaciones`: es la **prueba del consentimiento** (Ley 1581) de lo que se envió a Azure y a Anthropic. No se borra sin concepto jurídico (P10). La de casos la referencia, así que va de última.

Mientras existan, su esquema queda en `flito-drflit.ts` con una cabecera que diga «archivo, sin uso».

**Fuera de este repo:** el Dr. Flit de FLIT 2.0 y los agentes Mía y Mateo deben pasar a la API nueva. Retirar el de FLITO no los afecta.

---

## 13. Archivos por bloque

Reparto: primero el contrato en serie (migración, esquema, `shared-types`, rutas vacías); luego `danny` y `jiwoon` sin archivos en común. Las migraciones se numeran al integrar.

### Bloque 1 — API, ticket, estados, bitácora, directorio y catálogos

**Contrato**
- `src/db/migrations/NNNN_flito_tickets_nucleo.sql` (tablas, secuencia, triggers, semillas) y `NNNN_permisos_flito_tickets.sql`
- `src/db/schema/flito-tickets.ts`, `src/db/schema.ts`
- `packages/shared-types/src/flito-tickets.ts`, `flito-tickets-api.ts`, `permisos-arbol/tickets.ts`, `permisos-arbol/index.ts`, `permissions.ts`, `index.ts`

**`danny`**
- `src/modules/flito-tickets/`: `flito-tickets.routes.ts`, `.service.ts` (crear y leer), `.estados.ts` (transiciones puras), `.gestion.ts` (mutaciones), `.bitacora.ts` (única puerta a eventos y textos), `.publico.ts` (estado y DTO públicos), `.adjuntos.ts`, `.catalogos.ts`, `.modulos.ts`, `.directorio.ts`, `.credenciales.ts`, `.sistemas.auth.ts`, `.sistemas.routes.ts`, `.solicitudes.routes.ts`, `.errors.ts`, `.esquemas.ts`
- `src/app.ts`, `src/shared/middleware/rateLimiter.ts`, `frontera-enlace.ts`, `src/shared/logger.ts`
- `src/modules/permisos/arbol/acciones-tickets.ts`, `sql-tickets.ts`, `expansion.ts`, `catalogo*.ts`, `inventario.tickets.ts`, `src/scripts/generar-seed-permisos.ts`
- `contracts/openapi/tickets-sistemas.v1.yaml`, `scripts/contratos/generar-openapi.mjs`, `.gitleaks.toml`

### Bloque 2 — Consola y avisos

**Contrato:** `NNNN_flito_tickets_correos_enlaces.sql`, `NNNN_flito_avisos_tickets.sql`, `schema/flito-tickets-correos.ts`, `schema/flito-avisos.ts`, `shared-types/src/flito-avisos.ts`

**`danny`:** `flito-tickets.correos.ts`, `.plantillas.ts`, `.enlaces.ts`, `.public.routes.ts`, `.cron.ts`, `src/modules/flito-avisos/flito-avisos.tickets.ts`, `flito-avisos.service.ts`, `src/server.ts`, `config/env.ts`, `.env.example`

**`jiwoon`** (la pantalla la define `adiris`): `pages/FlitoTickets.tsx`, `FlitoTicketDetalle.tsx`, `FlitoTicketsConfig.tsx`, `PublicTicketAsignado.tsx`, `components/flito/tickets/*`, `lib/ticketsApi.ts`, `App.tsx`, `components/shell/navEntradas.ts`, `components/flit/CampanaAvisos.tsx`, `avisosTextos.ts`, `FlitTopbar.tsx`, ficha de ayuda y catálogo

### Bloque 3 — Incidentes, ANS, tablero y pregunta al cliente

**Contrato:** `NNNN_flito_tickets_incidentes_ans.sql`, `schema/flito-tickets-incidentes.ts`, `schema/flito-tickets.ts`, `shared-types/src/flito-tickets-incidentes.ts`

**`danny`:** `flito-tickets.incidentes.routes.ts`, `.incidentes.service.ts`, `.detector.ts`, `.causas.ts`, `.ans.ts` (puro), `.ans.service.ts`, `.preguntas.ts`, `.tablero.ts`, `src/shared/calendario/dias-habiles.ts`, `flito-logistica.dias-habiles.ts` (re-exporta), `.cron.ts`

**`jiwoon`:** `pages/FlitoTicketsTablero.tsx`, `PublicTicketPregunta.tsx`, `components/flito/tickets/incidentes/*`, configuración de ANS, reglas y causas

### Bloque 4 — Canales y retiro de Dr. Flit

- Alta de Mía y Mateo como canales: es configuración, no código.
- Retiro según §12, `NNNN_permisos_retiro_dr_flit.sql` y documentos de privacidad.

### Orden de los PR

Aprobado por David el 2026-12-30. Cada rama `EPICA/15202-…` sale de la anterior y el merge se retiene hasta la prueba local de toda la épica.

| PR | Contenido | Bloque |
|---|---|---|
| 1 | Base: tablas, permisos, ticket, estados, bitácora, catálogos y directorio | 1 |
| 2 | API para los productos: credenciales, crear, adjuntar, consultar y OpenAPI | 1 |
| 3 | Correos, enlaces y campana | 2 |
| 4 | Web: bandeja, detalle, crear, asignar y resolver | 2 |
| 5 | Web: personas, configuración, «Pedir soporte» y página del asignado | 2 |
| 6 | ANS, incidentes, preguntas y tablero, sin pantallas | 3 |
| 7 | Web: ANS, incidentes, tablero y página de la pregunta | 3 |
| 8 | Canales de Mía y Mateo, y retiro de Dr. Flit | 4 |

---

## 14. Pruebas mínimas por bloque

**Bloque 1**
- Dos creaciones simultáneas con la misma clave dejan un ticket. Misma clave con otro cuerpo da 409.
- Credencial vencida, revocada, sin alcance o de sistema inactivo. Un sistema recibe 404 por el ticket de otro, igual que por uno inexistente.
- La base rechaza editar, borrar y truncar eventos. El único cambio posible en textos es anonimizar.
- Tabla completa de transiciones. Dos personas con la misma `version`: una gana y la otra recibe 409.
- Módulo con mayúsculas y tildes no se duplica; al pasar el tope el ticket entra igual; módulo fusionado.
- Archivo con extensión falsa. Sexto adjunto simultáneo.
- Un sistema que adjunta al ticket de otro recibe 404.
- Con dos subidas lentas abiertas, la tercera recibe 429 sin que se lea su cuerpo.
- 50 creaciones válidas simultáneas: ningún 429 por el límite de fallidos.
- «Pedir soporte»: dos personas con la misma clave crean dos tickets; la sexta solicitud en una hora recibe 429; nadie adjunta a la solicitud de otra persona.
- Centinela: ninguna ruta de tickets queda abierta a usuarios con enlace, salvo `solicitudes`.

**Bloque 2**
- Repetir una acción no duplica correo ni campana. Dos procesos no toman el mismo correo.
- Centinela de filtración (§9.1, punto 5).
- Enlace de asignado: ajeno, tras reasignar y tras resolver dan el mismo 404; vencido por tiempo da 410.
- Reasignar con el correo en cola no envía nada a la persona anterior.
- Un título con una URL no aparece en el correo «Creado».
- El asignado no ve archivos del equipo ni de un asignado anterior.
- Token inválido con un archivo de 10 MB: 404 sin invocar multer.
- Cuatro renovaciones simultáneas: salen tres correos.
- Sin `TICKETS_CORREO_DOMINIOS_PRUEBA` no se envía ningún correo.
- Acceso del asignado: Si falla el registro de acceso, 503 sin datos.
- Vincular la cuenta conserva los eventos y revoca los enlaces.
- E2E de la bandeja: cargando, error con reintento, vacío y lleno; móvil; 409 sin perder lo escrito.

**Bloque 3**
- Cinco tickets de una persona no crean incidente; cinco personas sí. Dos barridos a la vez crean uno solo.
- Ticket retirado que el detector no vuelve a meter.
- Resolver dos veces con la misma clave: un solo efecto. Un correo por persona con tickets de varios sistemas. Ticket que entra durante la resolución queda abierto.
- ANS: fin de semana, festivo, fuera de horario, pausa de varios días, cambio de prioridad, calendario vacío y cambio de festivos con tickets abiertos.
- Pregunta: dos respuestas simultáneas dejan una. Al vencer vuelve a «En gestión».

**Bloque 4**
- Los cuatro listados siguen iguales sin `/buscar`. La página de Ayuda funciona. No queda ninguna referencia a `drflit` fuera de migraciones, tablas archivadas e históricos de consumo.
- La migración de permisos corre dos veces y conserva `menu.general`.

---

## 15. Riesgos

| Riesgo | Impacto | Respuesta |
|---|---|---|
| Regla de datos personales sin validar | No puede salir a producción | Jurídico, antes de promover |
| Festivos de 2027 sin cargar | Vencimientos anticipados | Cargarlos antes de encender el ANS |
| Los productos no envían módulo o tipo | No hay agrupación automática | Pedirlos en la guía de integración; la agrupación manual no depende de eso |
| Pico de correos por el buzón compartido | Se atrasan otros correos de FLITO | Tope por minuto; idealmente, un buzón propio de soporte |
| «Cambios» por correo cansa al equipo | Se ignoran los avisos | Medir en la prueba local y dejar solo campana si estorba |
| Correo de quien reporta mal escrito | No se entera | En esta versión no se corrige el dato; el correo queda en error visible |
| Alguien escribe datos internos en el mensaje público | Se filtran al cliente | Campo separado, vista previa y confirmación. No hay control técnico completo |
| Persona con cuenta y ticket asignado pierde el permiso | Queda sin acceso | El siguiente aviso le envía enlace; la consola la marca |
| Dos numeraciones conviviendo en ramas y PR | Confusión | Rango de 100001 y cambio del control del CI, aparte de esta épica |

---

## 16. Supuestos tomados

No cambian el alcance; se corrigen fácil si no gustan.

- Título, detalle y datos de quien reporta no se editan después de crear.
- Adjuntos: PNG, JPG y PDF, 10 MB, cinco por ticket.
- La credencial vence a los 12 meses y solo el Administrador la maneja.
- El sistema de origen consulta estado y fechas, sin el texto de la solución: el plan dice «consultar el estado público».

---

## 17. Preguntas y su respuesta

David confirmó el 2026-12-30 las propuestas de la maqueta. «Sin consultar» marca lo que no se le preguntó aparte: sigue la recomendación y se le puede confirmar cuando llegue su bloque.

| # | Tema | Respuesta | Estado |
|---|---|---|---|
| P1 | Inicio del consecutivo | 100001 | Confirmado |
| P2 | Mía y Mateo indican de qué sistema es la falla | Sí, de una lista autorizada | Sin consultar |
| P3 | Avances al cliente antes de resolver | Sí, como opción del equipo y por correo | Confirmado |
| P4 | Qué ve el asignado sin cuenta | El caso y sus adjuntos, sin notas internas ni contacto de quien reporta. No puede resolver | Confirmado |
| P5 | Quién pide soporte desde FLITO | Todo usuario con sesión, también clientes y proveedores | Confirmado |
| P6 | El cliente no contesta | A los 7 días vuelve a «En gestión» y se avisa al responsable. No se cierra solo | Confirmado |
| P7 | Reabrir | El ANS empieza de cero. Se avisa al cliente al volver a resolver | Confirmado |
| P8 | Agrupación | Automática: 5 personas en 60 minutos, editable por módulo | Confirmado |
| P9 | Aviso de ticket nuevo sin responsable | Al equipo, por campana, agrupado cada 10 minutos | Sin consultar |
| P10 | Autorizaciones de Dr. Flit | Se archivan hasta tener concepto jurídico | Jurídico |
| P11 | Tipos y áreas iniciales | Tipos: Falla, Consulta, Solicitud y Mejora. Áreas: Soporte, Tecnología, Operaciones y Financiera, editables | Tipos confirmados. Áreas del ejemplo: David no indicó otras |
| P12 | Quién carga los festivos | El equipo de Soporte y Operaciones, sobre el mismo calendario | Sin consultar |
| P13 | Adjuntar al responder con enlace | Sí, un archivo por respuesta, con los controles de §6.5 | Confirmado; `william` lo acepta con condiciones |
| P14 | Renovar un enlace vencido | Sí, con las condiciones de §17.1 | Confirmado |
| P15 | Reglas de asignación | Sistema y módulo → área. No ponen responsable | Confirmado |

También confirmó: tomar un incidente deja a tu nombre sus tickets sin responsable; asignar pasa el ticket a «En gestión»; ANS de 4, 8 y 24 horas hábiles, lunes a viernes de 8:00 a 18:00; menú en Operaciones.

### 17.1 Contraste con la maqueta

La maqueta final (`docs/ux/maquetas/epica-15202-artefacto/`) ya coincide en agrupación automática, área sin responsable, adjuntos de 10 MB, numeración desde 100001, dos claves por sistema, canales con sus sistemas y botón para renovar el enlace. Quedan dos puntos de implementación:

- **Enlace ya usado o vencido:** 410 solo si venció por tiempo o la pregunta ya se respondió. Revocado, ajeno o inventado: 404.
- **Cerrar un incidente sin tickets:** `PATCH /incidentes/:id` lo admite solo si no tiene tickets activos.

**Condiciones para renovar un enlace vencido (P14):** el token debe existir y haber vencido por tiempo, no por revocación ni por uso; el ticket sigue abierto; el enlace nuevo va **solo** al correo ya registrado, nunca a uno escrito en la página; tope de tres por día por ticket, atómico en la base, más límite por IP. En la pregunta al cliente, renovar no vuelve a pausar el ANS: el ticket ya volvió a «En gestión» (P6).

---

## 18. Notas por agente

- **`danny`:** toda escritura en la bitácora pasa por `.bitacora.ts`. El registro de módulos va en su propia transacción, antes de crear el ticket. La lista exacta manda al resolver un incidente.
- **`jiwoon`:** los filtros van en `POST /buscar`, nunca en la URL. En la URL solo viajan número o id. Mensaje público y nota interna deben verse distintos.
- **`albert`:** revisar los triggers, el índice `NULLS NOT DISTINCT`, los índices parciales y las FK con `RESTRICT`.
- **`william`:** revisó este diseño el 2026-12-30: acepta los siete puntos con condiciones, ya incorporadas en §4.2, §6, §8.5, §9 y §14. No sustituye el gate de seguridad de cada PR.
- **`max`:** las pruebas de carrera necesitan PostgreSQL real; con dobles no prueban nada.
- **`tarhos`:** variables nuevas `TICKETS_CRON` y `TICKETS_CORREO_DOMINIOS_PRUEBA`; revocar el PAT de Dr. Flit. Nota: `.flitai/rules/ambientes-y-despliegue.md` ubica la configuración de PDN en el `.env` del VPS, pero `flit-gitops/services/flito-pdn/configmaps.yaml` existe con esas variables. Conviene confirmar cuál manda.
