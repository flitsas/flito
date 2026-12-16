# ADR-0063 — Catálogo de documentos que se recogen y selección por trámite (Logística FLITO)

- **Estado:** Propuesto (pendiente de aprobación del Líder Técnico)
- **Fecha:** 2026-12-14. Revisión 2, el mismo día, tras las decisiones de David sobre Q1, Q2, Q3 y Q5.
- **Contexto de trabajo:** Épica #15055, bloque B1, partido en **B1a** (catálogo y esquema) y **B1b** (selección en «Mandar a
  recoger» y retiro de la placa automática). Módulo FLITO `flito-logistica` (`/api/flito/logistica`), no el legacy.
- **Relacionados:** ADR-0062 (recogida del día, `tramiteEnLogisticaSql`, `asegurarDocumentos`). No lo contradice: la
  entrada a logística no cambia. Sí generaliza los «documentos esperados» de §3.3, que pasan de ser LT/placa a las claves
  del catálogo.

## Contexto

Hoy un documento de recogida es el par (trámite, tipo), con el tipo como enum de Postgres `flito_logistica_tipo_doc`
(`'licencia_transito' | 'placa' | 'otro'`, migración 0102). Ese enum tipa dos columnas:

- `flito_logistica_documentos.tipo`
- `flito_logistica_recogida_items.tipo_documento`

En TypeScript, `TIPOS_DOCUMENTO_RECOGIDA = ['licencia_transito', 'placa']`. La placa se espera de forma automática si el
tipo de trámite figura en `flito_logistica_recogida_parametros.tipos_tramite_con_placa` (pantalla «Parámetros y festivos»).

Decisiones de David (14-dic):

1. **Catálogo editable por Operaciones.** Operaciones marca y desmarca `por_defecto` y `activo` en cualquier entrada.
   LT y placa son del sistema: no se borran ni se renombran, pero sí se pueden desactivar o dejar de ser por defecto.
2. **Nombre de la función.** `logistica.motivos.gestionar` se llama ahora «Gestionar catálogos de Logística». Solo cambia
   el texto visible.
3. **Selección por trámite en «Mandar a recoger».** Cada trámite llega con sus documentos por defecto preseleccionados, y
   el operador suma o quita documentos activos del catálogo antes de enviar. **Se retira la placa automática por tipo de
   trámite.** B2 (el muro y «agregar por placa») reutiliza esta misma selección.

## Alternativas: identidad del documento

### Opción 1: el `tipo` pasa a ser la clave del catálogo (FK por `clave`) — **recomendada**

El catálogo tiene `clave varchar(40) NOT NULL UNIQUE`, inmutable. `documentos.tipo` e `items.tipo_documento` pasan de enum
a `varchar(40)` con FK a `catalogo(clave)`. En las entradas del sistema, la `clave` es el valor de hoy (`licencia_transito`,
`placa`). En las de Operaciones, la genera el servidor (slug del nombre, con sufijo si choca); no se muestra ni se edita.

- **Pros:**
  - Las filas existentes son válidas sin tocar datos.
  - El índice único `(tramite_id, tipo)` admite N documentos por trámite.
  - Los `ON CONFLICT` y los JOIN siguen igual.
  - `LlaveDocumento {tramiteId, tipoDocumento}` conserva su forma, solo se amplía de unión literal a `string`.
- **Contras:**
  - `ALTER COLUMN … TYPE` reescribe dos tablas pequeñas.
  - La `clave` es NOT NULL en todas las filas (en Motivos es nullable), así que la marca del sistema pasa a `es_sistema`.
- **Esfuerzo:** M.
- **Riesgos:** algún índice, CHECK o SQL crudo con un literal `::flito_logistica_tipo_doc` (§Riesgos 1).

### Opción 2: FK por `id` (columna `catalogo_id uuid`)

Se conserva el enum y los documentos de Operaciones se guardan como `otro`.

- **Contras:**
  - Cada documento queda con dos identidades (`tipo` y `catalogo_id`).
  - Varios documentos `otro` en un mismo trámite chocan con el índice único `(tramite_id, tipo)`, así que hay que rehacer
    el único, los `onConflict`, `LlaveDocumento` y el Zod de todas las rutas.
- **Esfuerzo:** L. Con la selección por trámite ya en B1, ese coste cae ahora.

### Opción 3: varchar sin FK, con validación en el código

Viola «FK o CHECK coherente»: la sincronización FLIT, el escaneo y los extras escriben documentos sin pasar por un único
servicio. **Descartada.**

**Decisión: Opción 1.** El patrón de catálogo se copia de Motivos de llegada: servicio, rutas, 409 y UI de
`flito-logistica-motivos.*` y `TabMotivosLlegada.tsx`.

## Alternativas: contrato del pool para la selección por trámite

### Opción A: el pool sigue listando documentos, y «Hoy» trae el catálogo activo para el selector — **recomendada**

`DocumentoHoyDto` sigue siendo una fila por documento esperado:

- los documentos virtuales de las claves por defecto;
- los documentos ya materializados de cualquier clave, mientras sigan pendientes.

`HoyRecogidaDto` gana `catalogoDocumentos` (las entradas activas), que alimenta el selector «+ documento» de cada trámite
en `ModalEnvio`.

Lo que el operador agrega viaja como una `LlaveDocumento` más en `EnvioCuerpo.documentos`, sin cambio de forma. El
servidor lo acepta porque `clasificarLlaves` pasa las llaves pedidas a `documentosDelPool` como `solicitadas`.

- **Pros:**
  - El modal sigue agrupando por proveedor u OT y contando documentos, y conserva `llaveDe`, `marcados`, las facetas y los
    filtros.
  - «Quitar» es lo que ya existe: desmarcar. Lo desmarcado sigue pendiente.
- **Contras:** un trámite sin ningún documento esperado no tiene fila en «Hoy». Se resuelve con el invariante de §Reglas 1.

### Opción B: el pool lista trámites con sus documentos

- **Contras:** rompe el modelo de fila, la agrupación y el conteo del modal, la selección por llave, las facetas, los
  filtros y `CambiarMensajeroCuerpo`. Además duplica lo que hace la consola por etapas.
- **Esfuerzo:** L.

**Decisión: Opción A**, porque es la que menos rompe el modal.

## Reglas

1. **Invariante del catálogo:** siempre queda al menos una entrada `activo AND por_defecto`. Desactivar o desmarcar la
   última responde 409 («Debe quedar al menos un documento que se recoja por defecto»).
   - Motivo: con el contrato A, un trámite sin documentos por defecto desaparecería de «Hoy» y nadie podría sumarle nada.
   - La alternativa que propuso el coordinador («llega sin nada preseleccionado») exige el contrato B.
   - Pendiente de confirmar con David (Q-A).

   Que no se pueda enviar un trámite sin documentos ya está garantizado: el envío es por llaves (`documentos` 1..500).
2. **Documentos esperados de un trámite en logística** (`tramiteEnLogisticaSql`, sin cambios), en `documentosDelPool`:
   - **Materializados:** cualquier clave en `generado` o `gestion_cliente` se lista siempre, aunque su entrada esté
     inactiva o haya dejado de ser por defecto.
   - **Virtuales por defecto:** por cada clave `D = {activo AND por_defecto}` sin fila `(t, c)`, solo si el trámite **no
     ha salido**: ningún documento suyo en un estado distinto de `generado`. Es la regla (b) de hoy de la placa («no
     resucitar trámites cuya licencia ya salió»), generalizada.
     - Cambiar `por_defecto` afecta a todos los trámites que aún no han salido (Q-B).
     - Solo en B1a, por convivencia: `D` incluye también `placa` cuando está activa y el tipo de trámite figura en la lista.
   - **Virtuales solicitadas** (B1b, solo cuando `documentosDelPool` recibe `solicitadas`, es decir, el envío): por cada
     llave pedida, si su clave está activa y no hay fila `(t, c)`.
3. **`asegurarDocumentos`:**
   - Crea los documentos de claves activas que falten.
   - Lanza `DocumentoCatalogoInactivoError` (409) si se pide una clave inactiva o desconocida sin fila previa. Las filas
     existentes se devuelven siempre.
   - **Hermanas** (generaliza la placa hermana, AC4): al materializar un documento de un trámite que no ha salido, también
     crea las claves de `D` que falten. Así, una LT marcada como in-house deja esperado lo que se recoge por defecto.
4. **Desactivar o quitar de por defecto con recogidas abiertas:** se permite, incluidas LT y placa, y no toca nada en curso.
   - Documentos, ítems y OT siguen su ciclo. La FK es `RESTRICT`, pero no hay DELETE ni cambio de clave.
   - El efecto es solo hacia adelante: no se crean documentos nuevos de esa clave y no aparecen virtuales nuevos.
   - El escaneo, la sincronización FLIT y la recepción por correo **no** se bloquean: un documento físico que llega se
     registra (la entrada inactiva sigue siendo destino válido de la FK).
   - `PATCH /:id/estado` devuelve `documentosAbiertos`, que la UI muestra como aviso de página.
5. **Retiro de la placa automática (B1b):**
   - `tipos_tramite_con_placa` deja de leerse y de escribirse.
   - La columna **no se borra** en esta épica: el comentario de schema la marca obsoleta y se retira en una migración
     posterior, cuando B1b esté en PDN.
   - Las placas ya materializadas siguen; las virtuales desaparecen de «Hoy» (Q-C). No hay backfill.

## Diagrama de secuencia

```mermaid
sequenceDiagram
  actor Op as Operaciones
  participant W as Web (Hoy / ModalEnvio)
  participant R as recogida.routes (envíos)
  participant E as envio.ts
  participant P as pool (documentosDelPool)
  participant A as asegurarDocumentos
  participant DB as Postgres
  Op->>W: Abre «Hoy»
  W->>R: GET /recogida/hoy
  R->>P: documentosDelPool()
  P->>DB: catálogo (D = activos ∧ por_defecto) + trámites + documentos
  P-->>W: documentos (virtuales D + materializados, con nombreDocumento) + catalogoDocumentos
  Op->>W: Mandar a recoger: desmarca la LT de T1, «+ Placa» en T2
  W->>R: POST /recogida/envios { documentos: [(T2,licencia_transito),(T2,placa)…], asignaciones }
  R->>E: enviarRecogida
  E->>P: clasificarLlaves(llaves) → documentosDelPool({ tramiteIds, solicitadas: llaves })
  E->>A: asegurarDocumentos(llaves) (clave activa; hermanas D)
  A->>DB: INSERT documentos(tipo = clave) ON CONFLICT DO NOTHING
  E->>DB: OT + ítems
  E-->>W: 201 EnvioRecogidaDto
```

## Modelo de datos (B1a, migración `0370_flito_logistica_documentos_catalogo.sql`, idempotente)

1. **Tabla del catálogo.** `CREATE TABLE IF NOT EXISTS flito_logistica_documentos_catalogo` con:
   - `id uuid PK DEFAULT gen_random_uuid()`;
   - `clave varchar(40) NOT NULL`, `nombre varchar(120) NOT NULL`;
   - `activo bool NOT NULL DEFAULT true`, `por_defecto bool NOT NULL DEFAULT false`, `es_sistema bool NOT NULL DEFAULT false`;
   - `orden int NOT NULL DEFAULT 0`, `creado_por_id int REFERENCES users(id)`, `created_at` y `updated_at`;
   - `CONSTRAINT uq_flito_log_doc_cat_clave UNIQUE (clave)` (no parcial: es el destino de la FK);
   - `CHECK (clave ~ '^[a-z0-9_]{1,40}$')`;
   - índice único sobre `lower(nombre)` e índice `(activo, orden)`.
2. **Siembra**, con `ON CONFLICT (clave) DO NOTHING`:
   - `licencia_transito`: «Licencia de tránsito», activa, por defecto, del sistema, orden 10.
   - `placa`: «Placa», activa, no por defecto, del sistema, orden 20.
   - `otro`: «Otro documento (histórico)», inactiva, del sistema. Solo si hay filas `tipo='otro'` en `documentos` o en
     `items` (`INSERT … SELECT … WHERE EXISTS`).
3. **Conversión de tipo**, dentro de un `DO $$` y solo si `udt_name = 'flito_logistica_tipo_doc'`:
   - `ALTER TABLE flito_logistica_documentos ALTER COLUMN tipo TYPE varchar(40) USING tipo::text`;
   - lo mismo para `flito_logistica_recogida_items.tipo_documento`.
4. **FKs**, guardadas por `pg_constraint`, `ON UPDATE RESTRICT ON DELETE RESTRICT`:
   - `fk_flito_log_doc_catalogo` desde `documentos(tipo)`;
   - `fk_flito_log_rec_items_catalogo` desde `items(tipo_documento)`;
   - índices `idx_flito_log_doc_tipo` e `idx_flito_log_rec_items_tipo`.
5. `DROP TYPE IF EXISTS flito_logistica_tipo_doc`.
6. **Nombre de la función (Q3).** No se edita la 0285, que ya está aplicada:
   - `UPDATE permisos_funciones SET nombre_negocio = 'Gestionar catálogos de Logística', descripcion = 'Crear, editar y
     activar o desactivar los catálogos de Logística: motivos de llegada a FLIT y documentos que se recogen. No se borra:
     el histórico los conserva.' WHERE codigo = 'logistica.motivos.gestionar'`;
   - es idempotente por sí misma. La clave y el reparto de roles no cambian.

En Drizzle:

- La tabla nueva va en `schema/flito-logistica.ts`, antes de `flitoLogisticaDocumentos`.
- `documentos.tipo` e `items.tipoDocumento` pasan a `varchar(…, { length: 40 }).notNull().references(() =>
  flitoLogisticaDocumentosCatalogo.clave, { onDelete: 'restrict', onUpdate: 'restrict' })`.
- Se retira `flitoLogisticaTipoDocEnum` de `_comunes.ts`.

B1b no necesita migración. Solo actualiza el comentario de `tiposTramiteConPlaca` en `schema/flito-logistica-recogida.ts`
para marcarla obsoleta.

## Contrato

### Catálogo (B1a)

Ruta base `/api/flito/logistica/documentos-recogida`, montada con `conAlcance('logistica', …)`. Todas las rutas usan
`authMiddleware` + `soloSinEnlace()` + `exigirFuncion('logistica.motivos.gestionar')`. No hay DELETE. Las escrituras
llevan `audit()`. No hay PII.

| Método | Path | Cuerpo | Respuesta |
|---|---|---|---|
| GET | `/` (`?soloActivos=true`) | — | `DocumentoRecogidaCatalogoDto[]`, por `orden, nombre` |
| POST | `/` | `{ nombre, orden?, porDefecto? }` | 201; 409 si el nombre está duplicado |
| PATCH | `/:id` | `{ nombre?, orden?, porDefecto? }` | 409 al renombrar una del sistema; 409 si se viola el invariante; 404 |
| PATCH | `/:id/estado` | `{ activo }` | `{ documento, documentosAbiertos }`; 409 si se viola el invariante |

### shared-types (B1a, contract-first)

- **Archivo nuevo** `flito-logistica-documentos-catalogo.ts`:
  - `DocumentoRecogidaCatalogoDto { id, clave, nombre, activo, porDefecto, esSistema, orden, actualizadoEn }`;
  - los cuerpos de crear, editar y cambiar estado, y `CambiarEstadoDocumentoRecogidaRespuesta`;
  - `DocumentoRefDto { clave: string; nombre: string }`.
- **En `flito-logistica-recogida.ts`:**
  - `TipoDocumentoRecogida = string`: es la clave del catálogo, con su comentario.
  - Se **retira** `TIPOS_DOCUMENTO_RECOGIDA`, para que el compilador señale a todos sus consumidores.
  - Entran `CLAVES_DOCUMENTO_SISTEMA = ['licencia_transito','placa'] as const` y `RE_CLAVE_DOCUMENTO`.
- **`nombreDocumento: string`** junto a **cada** `tipoDocumento` de un DTO: `DocumentoHoyDto` (que además lleva
  `ordenDocumento: number`), los DTO de ítem, novedad y parada en `flito-logistica-recogida.ts`, `flito-logistica-historial.ts`,
  `flito-logistica-tramos.ts` y `flito-viajes-logistica.ts`.
- `FacetasHoyDto.tiposDocumento[]` gana `nombre`.
- `flito-logistica.ts:496` (`documentos: TipoDocumentoRecogida[]`) y el hito de entrada de la línea de tiempo pasan a
  `DocumentoRefDto[]`.
- **El Zod de las rutas** que hoy usan `z.enum(TIPOS_DOCUMENTO_RECOGIDA)` (`recogida.routes.ts` para llave y filtros,
  `flit.routes.ts`) pasa a `z.string().regex(RE_CLAVE_DOCUMENTO)`. Que la clave esté activa lo valida el servicio
  (`asegurarDocumentos` o `no_pendiente` del pool).
- **El nombre viaja en el DTO**, no en un GET aparte: la PWA del mensajero trabaja sin conexión y el GET del catálogo exige
  la función de gestión.

### shared-types (B1b, contract-first)

- `HoyRecogidaDto` gana `catalogoDocumentos: DocumentoRecogidaCatalogoDto[]` (activos, para el selector).
- `ParametrosRecogidaDto` pierde `tiposTramiteConPlaca`.
- El esquema del PUT de parámetros **acepta e ignora** `tiposTramiteConPlaca` durante esta épica, con
  `.optional()` descartado. Así, entre el despliegue del API y el de la web, una web vieja no recibe 422.

## Tamaño y corte en 2 PRs del mismo bloque

Estimación de líneas de producto, sin contar tests:

- **API:** unas 700. Catálogo (unas 250), pool y elegibilidad generalizados (unas 200), unos 12 mapeadores con
  `nombreDocumento`, el Zod, la retirada de la lista de placas y la migración.
- **Web:** unas 650. Pestaña del catálogo (unas 200), 19 archivos que hoy leen `NOMBRE_DOCUMENTO`/`ORDEN_TIPO`/
  `chipDocumentos`, el selector del modal (unas 150) y `ParametrosRecogida`.

En total ronda las 1350–1500 líneas y mezcla un esquema de riesgo (cambio de tipo y FK) con UI, así que según `AGENTS.md`
Modo Feature §4 se parte en **2 PRs**:

- **B1a, catálogo y esquema:** migración 0370, catálogo (API y pestaña), nombre de la función, ampliación a `string`, nombres
  en los DTO y en la web, y el pool leyendo `D` (con la placa por lista todavía viva). Se puede usar sola.
- **B1b, selección y retiro:** `catalogoDocumentos` en «Hoy», `solicitadas` en pool y envío, selector en `ModalEnvio`,
  retiro de `tipos_tramite_con_placa` (API y `ParametrosRecogida`), línea de tiempo e historial sin la lista.

**Maqueta aprobada (David, 14-dic-2026):** `docs/ux/flito-logistica-b1-seleccion-documentos.html`, con un cambio: en
«Mandar a recoger» el bloque del **mensajero va arriba de todo** y la sección plegada «Documentos de cada trámite» queda
debajo de él. Decisiones UX que se adoptan: un trámite que el operador vacía en el modal no bloquea (no va y sigue
pendiente); desactivar un documento le quita también «por defecto»; el modal no ofrece una clave que el trámite ya tiene
en otro estado.

## Riesgos abiertos

1. **`ALTER TYPE` con dependencias.** Antes de escribir el SQL, `danny` ejecuta `grep -rn flito_logistica_tipo_doc` en el
   repo (incluidos `scripts/` y `__tests__`) y, en la BD local, consulta los `pg_indexes` y los `pg_get_constraintdef` de
   ambas tablas buscando literales del enum. Los dependientes se recrean en la 0370.
2. **Reescritura de las dos tablas** en el initContainer `db-apply`. Son pequeñas, así que se acepta. En PDN hay `pg_dump`
   previo.
3. **Rendimiento del pool:** el prefiltro SQL pasa de dos alias (lt/pl) a `EXISTS` sobre documentos del trámite y claves de
   `D`. Hay que mantener la ventana de 30 días y medir el `EXPLAIN` local.
4. **Ventana de despliegue API/web:** la mitigan el PUT de parámetros tolerante de B1b y los campos nuevos aditivos. En
   B1a, la retirada de `TIPOS_DOCUMENTO_RECOGIDA` es solo de compilación.
5. **El nombre de la función está fijado en tests:** `__tests__/helpers/permisos-seed-sql.ts`,
   `__tests__/fixtures/permisos-rutas-reconducidas.ts` y `__tests__/services/flito-logistica-motivos.routes.test.ts`, además
   de las 4 filas de Motivos en `catalogo-operaciones.ts` y el texto del 403 de `flito-logistica-motivos.routes.ts`.
6. **Exportados de `elegibilidad.ts`** (`ltPendienteSql`, `ltEsperadaSql`, `placaPendienteSql`, `placaEsperadaSql`): si los
   usa la consola por etapas u otro módulo, se migran todos a `documentoEsperadoSql` en B1a. `danny` debe buscarlos con grep.
