# UX slim · «Concesión» y filtro «Concesión» en listados (Épica #14821)

> Modo **slim** (extensión de patrón existente). Maqueta descartable: [`docs/ux/mockups/flito-concesion-listados-14821.html`](mockups/flito-concesion-listados-14821.html).
> Capturas: `docs/ux/mockups/flito-concesion-listados-14821-*-{1366,375}.png`.
> Decisiones de producto cerradas con el humano el 2026-12-03. Enmienda ADR-0054 (que dejaba los listados fuera de alcance).
> Revisión 2026-12-03 (2): filtros en acordeón como Gestión de trámites (SOAT, Impuestos, Costos), «Empresa» de costos en multiselección y «Trámite» renombrado a «Estado».

## 1. Problema

En SOAT, Impuestos, Gestión de trámites y Reporte de costos no se distingue a qué concesión pertenece cada fila. La ficha del cliente ya muestra la concesión (bloque «Concesión»), pero las pantallas de trabajo diario no.

## 2. Reglas de pantalla

| Tema | Regla |
|---|---|
| Columna «Concesión» | Hija → nombre de su cabeza. **Cabeza → «—»** (una concesión no es su propia concesión; decisión del humano, 2026-12-03, tras verlo en DEV). Independiente, Marca Blanca (RN-JER-14) o sin vínculo → «—». Al filtrar por una concesión siguen saliendo la cabeza y sus hijas. |
| Solo nombre | Nunca se muestra NIT en la columna ni en el filtro (RN-JER-11). |
| Filtro «Compañía» / «Empresa gestora» / «Empresa» | **Lista todas las compañías**, sin acotar. Es el filtro de empresa de siempre. |
| Filtro «Concesión» (nuevo) | Multiselección de **concesiones**: solo las compañías **padre** (cabezas con hijas vinculadas), más **«Sin concesión (independientes)»**. Las hijas son clientes de la concesión, no concesiones, y no aparecen en este filtro. Elegir una concesión **filtra las filas** (la cabeza y sus hijas). **No acota** el filtro de «Compañía». |
| Acordeón de filtros | Como en Gestión de trámites (`acordeon-filtros`): cabecera «› Filtros» con contador, búsqueda, «Columnas» (SOAT, Impuestos, Trámites) y «Limpiar filtros». Al desplegar, una rejilla de campos (`filtros-rejilla`: rótulo + control de 40 px con chevron; los de selección múltiple abren casillas) y los filtros aplicados en «Aplicados» (`filtros-pie`). Sin alturas mínimas ni espacio vacío. |
| Nombre «Estado» | El filtro de estado del trámite se llama **«Estado»** en todos los listados. Antes se llamaba «Trámite» en Gestión de trámites. |
| Empresa en costos | **Selección múltiple** (casillas), no lista de una sola. Lista todas las empresas; «Concesión» la acota. |
| Selector «Columnas» (SOAT e Impuestos) | Mismo componente que Trámites (`PanelColumnas`, ADR-0045): vista (predeterminada del sistema, mía o para todos), casillas en orden del catálogo, «Restablecer», «Guardar como vista» y «Aplicar». «Vehículo» es fija. Cada pantalla tiene su catálogo. Las vistas se guardan en servidor con el módulo `flito-vistas-columnas`, sin pasar por localStorage. |
| Columna «Propietario» (SOAT) | Es dato personal. Sale **oculta por defecto** y, cuando se muestra, su lectura queda en `pii_access_log` (regla 16). Sin ella no aparece en la vista ni en el Excel. |
| Costos: sin valores por defecto | Se quitan el estado «Aprobado» y el rango del mes en curso (CF-05). Al entrar no hay estado ni periodo elegidos, y «Limpiar filtros» deja la pantalla sin filtros. Las etapas (Todos, Listos para liquidar, Incompletos…) van como pastillas encima de la tarjeta de filtros. |
| Usuario acotado a su compañía | Ve la columna y **no** ve el filtro. Se decide por **alcance por enlace** del usuario, no por nombre de rol: un usuario «Cliente», o con cualquier otro nombre de rol, se trata igual. El backend devuelve facetas de concesión vacías en ese alcance y la UI pinta el filtro solo si hay opciones. |
| Columna en «Columnas» (trámites) | Es una columna más del catálogo de vistas (ADR-0045): visible por defecto y ocultable. |
| Reporte de costos, consolidado | La agrupación no cambia (sigue por cliente). La columna es informativa y va **junto a «Cliente»**. Los totales no cambian. |
| Reporte de costos, detalle | La columna va **junto a «Empresa»** en pantalla. En el Excel también va junto a «Cliente», con el riesgo declarado de §5. |

## 3. Por pantalla

**SOAT (`FlitoSoat`) e Impuestos (`FlitoImpuestos`)**
- Embudo de estados arriba, como hoy. Debajo, el acordeón de filtros de Gestión de trámites: cabecera con «Filtros» (contador), búsqueda, «Columnas» y «Limpiar filtros». Al desplegar, «Compañía» (todas) y «Concesión» (solo compañías padre; filtra las filas) en la rejilla, y «Aplicados» debajo.
- Tabla: columna «Concesión» después de «Compañía».

**Gestión de trámites (`FlitoTramites`)**
- Referencia del patrón. Filtro «Empresa gestora» (todas las empresas) y «Concesión» (solo compañías padre; filtra las filas). Columna «Concesión» en la tabla y en el panel «Columnas».

**Reporte de costos (`FinanzasReporteCostos`)**
- Pastillas de etapa (Todos, Listos para liquidar, Incompletos…) encima de la tarjeta, junto a Detalle / Consolidado. Dentro, el mismo acordeón que Trámites (cabecera «Filtros», búsqueda, «Limpiar filtros») con la rejilla: «Empresa» (selección múltiple, lista todas), «Concesión» (solo compañías padre; filtra las filas), «Periodo» y «Estado» (ambos sin valor por defecto).
- Se quita la selección por defecto de «Aprobado» y del mes en curso.
- Columna «Concesión» en ambas tablas y en los dos Excel. Los totales se recalculan con el filtro aplicado.

## 4. Estados (los 4, bloqueante)

Cada listado con la columna nueva conserva sus estados actuales:

| Estado | Comportamiento con la columna nueva |
|---|---|
| Cargando | Skeleton de la tabla actual. La columna no tiene estado propio. |
| Error | Aviso de página con reintento (no toast). El filtro de concesión muestra el mismo aviso si fallan las facetas, y deja la barra usable con las demás opciones. |
| Vacío | Sin cambios. Si hay filtro activo: «Ninguna fila coincide con «Concesión: …»» con «Limpiar filtros». |
| Lleno | Columna visible con el nombre de la cabeza (en las hijas) o «—». |

## 5. Riesgo declarado (decisión del humano)

El Excel detallado mueve 38 columnas al poner «Concesión» junto a «Cliente». HU #12536 fijó ese orden para las fórmulas de Financiero. **Antes del despliegue hay que avisar a Financiero** y confirmar si usan referencias por posición.

## 6. Accesibilidad

- Cada opción de los selectores «Compañía» y «Concesión» es un `<label>` que envuelve su `checkbox`.
- Los selectores son `ThFiltroMulti` (un `<details>`) con su `<summary>` como botón. El chip de filtro activo tiene `aria-label` «Quitar filtro Concesión: …».
- El filtro «Concesión» lista solo compañías padre. Su texto de ayuda indica que filtra las filas y que no acota «Compañía», para que el usuario no busque compañías que no aparecen en ese filtro.
- El «—» de la columna lleva `aria-label="Sin concesión"`, para que el lector de pantalla no lea solo un guion.
- Foco visible en checkboxes, opciones y chips (ya en el kit). Contraste ≥ 4,5:1 con tokens; el azul de marca solo en los pares listados en `scripts/contraste-waivers.json`.
- La columna nueva se marca con una franja superior (token de acción), no solo con color. El texto siempre va en tinta.

## 7. Responsive (375 px)

- Las tablas pasan a tarjetas (comportamiento del kit). **Cada celda necesita `data-etiqueta`** con el nombre de la columna para que la tarjeta muestre «Concesión: …». La maqueta ya lo lleva en todas las celdas.
- La barra de filtros hace `flex-wrap`. El selector «Concesión» ocupa el ancho disponible dentro del panel.
- En el reporte de costos, las pastillas y los botones de exportar envuelven.

## 8. Qué se declara como límite

- Trámites que solo traen NIT y no tienen compañía registrada salen con «—» y **no entran** en el filtro de concesión.
- Las concesiones aparecen en el filtro solo si tienen hijas vinculadas (`estado_vinculo = 'vinculado'`).

## 9. Ayuda in-app

Al implementar, cada ficha de `apps/web/src/content/ayuda/` de SOAT, impuestos, trámites y `finanzas_reporte_costos.md` recibe un delta (`flit-ayuda-flito`). No se hace en esta fase.

## 10. Preguntas abiertas para la revisión

1. ¿La columna en el Excel detallado va junto a «Cliente» (como está en la maqueta) o al final, como el resto de columnas nuevas de costos? La decisión tomada es la primera; se deja registrada aquí.
2. ¿El filtro «Concesión» debe ser visible también para el gestor (no solo admin)? La maqueta lo muestra para ambos, porque el gestor sí gestiona varias compañías.
3. **CF-05, sin valores por defecto (confirmado por el humano 2026-12-03). Cómo crece la tabla:**
   - **Detalle:** la tabla de pantalla sigue **paginada en servidor** (50 filas por página, máximo 200). Lo que crece es el número de páginas, no lo que ve el usuario de una vez.
   - **Totales:** se calculan sobre todo el filtro aunque la tabla esté paginada (`GET /reporte-costos/totales`).
   - **Excel (detalle y consolidado):** descarga todas las filas del filtro. El detalle tiene tope de 20.000 filas.
   - **Consolidado:** no está paginado. Es una cuadrícula cliente × periodo, así que crece con el número de clientes que entran en el filtro.
   - **Pendiente de decidir:** el eje de periodo del consolidado tiene su propio valor por defecto en el código (mes en curso). Hay que decidir si también se quita, para que sea coherente con el filtro de Periodo. Además, actualizar los tests que esperan el valor por defecto.
4. **Columnas en SOAT e Impuestos:** reutiliza `flito-vistas-columnas` (ADR-0045), que hoy solo tiene consumidor en Trámites. Añadir dos catálogos es trabajo de backend; conviene confirmar si las vistas «para todos» deben compartirse entre gestores y operaciones.
5. **Resuelta por el humano (2026-12-03):** «Compañía», «Empresa gestora» y «Empresa» listan **todas** las compañías, sin acotar. El filtro «Concesión» lista solo las compañías **padre**; las hijas son clientes de la concesión, no concesiones. Elegir una concesión filtra las filas (la cabeza y sus hijas) y no acota la lista de compañías.

---

## Diseño técnico (Épica 14821, slim)

> Arquitecto, 2026-12-03. Enmienda de decisiones: [ADR-0054, «Enmienda (Épica 14821)»](../adr/ADR-0054-flito-jerarquia-de-companias-de-concesion.md) (estado Propuesta, pendiente del Líder Técnico).
> Decisiones de producto: las de §2 y §10 de esta spec, sin cambios.

### 0. Estado de partida verificado

- El módulo `apps/api/src/modules/flito-jerarquia/` **ya existe**: `flito-jerarquia.service.ts` (exporta `TIPOS_CABEZA_RED = ['CONCESION']`, `TIPOS_SIN_CONCESION = ['MARCA_BLANCA']`, `esRedSinConcesion`, `obtenerFicha`, `ClienteNoEncontradoError`), `flito-jerarquia.etiqueta.ts` (`etiquetaHijo`, `hayHomonimo`, `nombreComparable`) y `flito-jerarquia.routes.ts` (`GET /companias/:id`, con `exigirFuncion('clients.clientes.ver')`). El helper nuevo va en este mismo módulo.
- Espejo: `apps/api/src/db/schema/flito-companias-jerarquia.ts`, exporta `flitoCompaniaFlit2` (tabla `flito_compania_flit2`). El índice único `uq_flito_compania_flit2_cliente` sobre `cliente_id` garantiza **como máximo una fila espejo por cliente**. Un LEFT JOIN por `cliente_id` no duplica filas.
- Filtros de empresa que ya existen: SOAT e Impuestos usan `companias?: number[]`; Trámites usa `empresas?: string[]`. El filtro de concesión convive con ellos y no los sustituye.
- Vistas: `TABLAS_VISTAS` en `flito-vistas-columnas.catalogo.ts`, indexado por `TablaVistasId` (tipo de `@operaciones/shared-types`).
- Contrato: `contracts/openapi/flito-api.v1.yaml` ya lista el módulo `flito-jerarquia` y las rutas de `reporte-costos` (listado, consolidado y exports). Se regenera con `npm run contrato:generar`; no se edita a mano.

### 1. Bloque CONTRACT: helper compartido y tipos

**Archivo nuevo:** `apps/api/src/modules/flito-jerarquia/flito-jerarquia.concesion-sql.ts`

Superficie (firmas orientativas; el backend ajusta los tipos de Drizzle):

| Función | Qué hace |
|---|---|
| `expresionesConcesion(compania: SQL)` | Devuelve `{ concesionId, concesionNombre }` como expresiones `sql`. Nunca selecciona `nit` ni `tenant_id`. |
| `conJoinsConcesion<Q extends PgSelect>(q, compania: SQL): Q` | LEFT JOIN con alias fijos: `jer_fc` (espejo de la compañía), `jer_pcli` (espejo del padre por `cliente_id`), `jer_pten` (espejo del padre por `tenant_id`, para el padre sin cliente) y `jer_cli_padre` (`clients` del padre). **Debe ir después** del join que trae la compañía. Mismo patrón que `conJoinsCola` de SOAT. |
| `condicionConcesion(f, compania: SQL): SQL \| null` | Con `concesiones` (ids): `concesionId IN (…)`. Con `sinConcesion`: `compania IS NOT NULL AND concesionNombre IS NULL`. Ambos a la vez se combinan con OR. Devuelve `null` si no hay filtro. |
| `facetaConcesiones(): Promise<{id: number; nombre: string}[]>` | Cabezas (`tipo='CONCESION'`, sin padre, con cliente vigente según `clienteVigente()`) con al menos una hija `estado_vinculo='vinculado'`. |
| `parseFiltroConcesion(entrada)` | Zod: ids enteros positivos, máximo 50; `sinConcesion` booleano. Lo usan las rutas de query y de body. |

**Reglas de la expresión** (F = espejo de la compañía; P = su padre):

| Caso | `concesionId` | `concesionNombre` (columna) |
|---|---|---|
| F es cabeza: `tipo='CONCESION'`, sin padre, con cliente | `NULL` (columna «—»; el filtro la incluye por `F.cliente_id`) | `NULL` |
| F es hija vinculada y el padre (cliente) tiene `tipo='CONCESION'` | `F.padre_cliente_id` | `clients.name` del padre |
| F es hija y el padre **no es cliente** (`padre_sin_cliente`), con `tipo='CONCESION'` | `NULL` | `jer_pten.nombre` (nombre del padre en el espejo) |
| F es hija de `MARCA_BLANCA` | `NULL` | `NULL` → «—» |
| F independiente, sin vínculo o compañía `NULL` | `NULL` | `NULL` → «—» |

`concesionNombre IS NULL` equivale a «no tiene concesión». Por eso «Sin concesión» excluye las hijas cuyo padre aún no es cliente (límite R5).

**Tipos en `packages/shared-types`** (bloque CONTRACT):
- `TablaVistasId`: añadir los ids de las pantallas SOAT e Impuestos. Los nombres se alinean con los ids ya existentes (verificar con grep en el fichero que define `TablaVistasId`).
- Campo `concesion: string | null` en: fila de cola SOAT, fila de cola Impuestos, `TramiteFila` y fila de costos (detalle). El maestro del consolidado también lo lleva.
- `FacetaConcesion = { id: number; nombre: string }` y `concesiones: FacetaConcesion[]` en las facetas de SOAT, Impuestos y Trámites. Para costos, en el payload de facetas si existe; si no existe endpoint de facetas, en el listado (verificar).
- Parámetros de filtro: `concesiones?: number[]` y `sinConcesion?: boolean`.
- Cambio de tipos ⇒ `grep` obligatorio de sus usos en `apps/web` (AGENTS regla 7).

### 2. Puntos de enganche por módulo (bloque BACKEND)

**SOAT** (`apps/api/src/modules/flito-soat/flito-soat.service.ts`)
- `FiltrosCola`: añadir `concesiones` y `sinConcesion`.
- `condicionesCola`: añadir `condicionConcesion(…, clients.id)`.
- `conJoinsCola`: añadir `conJoinsConcesion(q, clients.id)` después del join de clientes. Así lo usan `cola()`, `facetasCola` y el detalle sin cambiar sus firmas.
- `facetasCola`: añadir `concesiones` (vacío con alcance `compania`).
- `ensamblarCola` y el tipo de fila: añadir `concesion`. `sinCamposInternos` no cambia, porque el nombre de concesión no es PII. El tratamiento de `propietario` está en R3.
- Rutas (`flito-soat.routes.ts`, nombre a verificar): parseo con `parseFiltroConcesion`.

**Impuestos** (`flito-impuestos.service.ts`): el mismo patrón en `condicionesColaImpuestos`, `conJoinsColaImpuestos`, `SELECT_COLA` y `facetasColaImpuestos`. Compañía = `clients.id`.

**Gestión de trámites** (`flito-tramites.service.ts`)
- `FiltrosListado`: añadir `concesiones` y `sinConcesion`.
- `construirCondiciones`: añadir el predicado sobre el `companiaId` del trámite (R1).
- `proyeccion()`: añadir `conJoinsConcesion` y la columna `concesion` en el select.
- `aFila`: añadir `concesion`.
- `facetas(alcance)`: añadir `concesiones`; con `alcance.enlace === 'compania'` devuelve `[]`.
- `filtrosDesdeQuery`: parseo con `parseFiltroConcesion`. Verificar si vive en el service o en las rutas.
- Trámite sin `companiaId`: `concesion = null` (UI «—») y **no** entra en el filtro (spec §8).

**Reporte de costos** (`apps/api/src/modules/finanzas/`)
- `finanzas.service.ts`: añadir el predicado en `condiciones`. **No se toca `conJoins`**, porque lo comparten conciliación SOAT y gastos diarios. Se crea `conJoinsReporte(q) = conJoins(q) + conJoinsConcesion(q, <companiaId del trámite>)`, y lo usan las tres consultas del reporte (listado, totales y consolidado), que deben ver las mismas filas (CF-13 / CF-19).
- `SELECT_FILA` y `aFila`: añadir `concesion`.
- `finanzas.reporte-columnas.ts`: si `SELECT_FILA` se compone ahí, la columna va en ese fichero.
- `finanzas.routes.ts`: `filtrosDe` (GET de listado y totales) y `filtrosDeCuerpo` (POST de exportación) parsean `concesiones` y `sinConcesion`. Verificar si el servidor aplica un default de estado «Aprobado»; si existe, se quita.
- `finanzas.consolidado.ts`: `consolidadoReporte` y la función que hoy llama a `conJoins(q)` (línea ~109) pasan a `conJoinsReporte`. El maestro por cliente de `plegarConsolidado(grupos, maestro)` lleva `concesion`. No se añade agrupación: una compañía tiene una sola fila espejo, así que la concesión depende solo del cliente. Se quita el valor por defecto del rango de periodo (D5).
- `finanzas.export-excel.ts`: `COLUMNAS_EXPORT_DETALLE` y `COLUMNAS_EXPORT_CONSOLIDADO` añaden «Concesión» junto a «Cliente». `filasExcelDetalle` y `filasExcelConsolidado` mapean la clave nueva.

**Vistas** (`flito-vistas-columnas.catalogo.ts`)
- Catálogos nuevos de SOAT e Impuestos con `tabla(tablaId, funcionAcceso, columnas)`. «Vehículo» es fija. «Concesión» es visible por defecto y ocultable. «Propietario» va oculta por defecto y marcada como PII.
- Trámites: añadir `concesion`, visible por defecto.
- Servicio y rutas de vistas (`flito-vistas-columnas.service.ts`, `.routes.ts`): sin cambios; ADR-0045.

### 3. Bloque FRONTEND

Páginas (rutas a verificar con grep): `FlitoSoat`, `FlitoImpuestos`, `FlitoTramites` y `FinanzasReporteCostos`.
- Reutilizar `ThFiltroMulti`, el acordeón de filtros y `PanelColumnas` del kit. No se crea un componente de filtro nuevo.
- El filtro «Concesión» se pinta solo si `facetas.concesiones.length > 0`. Con filtro activo, el chip sigue visible.
- La celda «—» lleva `aria-label="Sin concesión"`. Cada celda lleva `data-etiqueta`.
- Costos: se quitan los defaults de estado «Aprobado» y de mes en curso. «Empresa» pasa a multiselección.
- Los 4 estados se conservan. Si fallan las facetas, aviso de página con reintento, y la barra sigue usable (spec §4).
- Ayuda in-app: ver conflicto C1 antes de cerrar el PR.

### 4. Archivos por bloque (reparto)

| Bloque | Archivo | Acción | Nota |
|---|---|---|---|
| CONTRACT (serie, primero) | `apps/api/src/modules/flito-jerarquia/flito-jerarquia.concesion-sql.ts` | nuevo | Helper |
| CONTRACT | `packages/shared-types/src/<fichero de TablaVistasId>` | modificar | Verificar ruta |
| CONTRACT | `packages/shared-types/src/<fichero de tipos de listados>` | modificar | Verificar ruta |
| BACKEND (∥ FRONTEND) | `apps/api/src/modules/flito-soat/flito-soat.service.ts` y `flito-soat.routes.ts` | modificar | |
| BACKEND | `apps/api/src/modules/flito-impuestos/flito-impuestos.service.ts` y `flito-impuestos.routes.ts` | modificar | |
| BACKEND | `apps/api/src/modules/flito-tramites/flito-tramites.service.ts` (y routes si `filtrosDesdeQuery` vive allí) | modificar | R1 |
| BACKEND | `apps/api/src/modules/flito-vistas-columnas/flito-vistas-columnas.catalogo.ts` | modificar | |
| BACKEND | `apps/api/src/modules/finanzas/finanzas.service.ts`, `finanzas.reporte-columnas.ts` (si aplica), `finanzas.consolidado.ts`, `finanzas.export-excel.ts`, `finanzas.routes.ts` | modificar | |
| BACKEND (al final) | `contracts/openapi/flito-api.v1.yaml` | **generado** con `npm run contrato:generar` | No se edita a mano |
| FRONTEND (∥ BACKEND) | `apps/web/src/pages/FlitoSoat.tsx`, `FlitoImpuestos.tsx`, `FlitoTramites.tsx`, `FinanzasReporteCostos.tsx` | modificar | Rutas a verificar |
| FRONTEND | `e2e/tests/flito-concesion-listados.spec.ts` | nuevo | Un solo spec (P1) |

Ficheros compartidos entre bloques: **ninguno** entre BACKEND y FRONTEND. Todo lo que comparten viene de CONTRACT. El OpenAPI lo genera BACKEND al final, y FRONTEND no lo toca.

**Orden de integración:** CONTRACT → BACKEND ∥ FRONTEND (dos agentes, en dos worktrees, con `npm install` antes; el tope de dos agentes de código se respeta) → integrar en la rama de la Épica en el orden contract, backend, frontend → `npm run contrato:generar` → P1 sobre el conjunto → typecheck web → gates.

### 5. Tests a crear o modificar (P1: solo los de este WI)

**Backend** (`apps/api/__tests__/…`, directorio exacto a confirmar con el árbol vigente):
1. `concesion-sql.test.ts` (nuevo): los 5 casos de la tabla de reglas; el SQL renderizado no contiene `nit`; `conJoinsConcesion` no duplica filas.
2. `flito-soat-cola-concesion.test.ts` (nuevo): `concesiones` acota las filas; `sinConcesion` excluye hijas con padre sin cliente; `facetasCola` devuelve `concesiones: []` con alcance `compania`; el filtro no amplía lo visible.
3. `flito-impuestos-cola-concesion.test.ts` (nuevo): lo mismo para Impuestos.
4. `flito-tramites-concesion.test.ts` (nuevo): `construirCondiciones` con `concesiones` y `sinConcesion`; trámite sin `companiaId` fuera de ambos filtros; facetas vacías con alcance `enlace: 'compania'`.
5. **Alcance por enlace con un nombre de rol arbitrario** (en 2–4): usuario con `alcance.enlace === 'compania'` y un nombre de rol que no está en `USER_ROLES` (p. ej. «Auditoría externa»). Se afirma que las facetas están vacías y que el filtro no amplía las filas. La decisión no depende del nombre.
6. `finanzas-reporte-concesion.test.ts` (nuevo): listado, totales y consolidado con el mismo filtro devuelven las mismas filas (CF-13 / CF-19); sin estado ni periodo por defecto; el consolidado sin periodo no usa el mes en curso.
7. `finanzas-export-concesion.test.ts` (nuevo, o modificación del export existente): «Concesión» tras «Cliente» en los dos Excel; el tope de 20.000 se mantiene.
8. Catálogos de vistas (modificar el test de `flito-vistas-columnas`): `propietario` oculta por defecto; `concesion` visible por defecto; una vista guardada sin la columna nueva se completa con el orden del catálogo.
9. PII: si `propietario` se proyecta, `logPiiAccess` se llama; si no se proyecta, no se llama.
10. Tests **existentes** que esperan el valor por defecto de costos (estado «Aprobado», mes en curso): se localizan con grep y se actualizan. Son P1 porque el diff los afecta (spec §10.3).

**Frontend:** `e2e/tests/flito-concesion-listados.spec.ts`: admin ve el filtro «Concesión» con solo cabezas; usuario con alcance `compania` no lo ve; «—» tiene `aria-label`; a 375 px las filas son tarjetas con «Concesión: …». Requiere entorno; si no levanta, `SIN-ENTORNO`.

**Verificación local mínima:** `npm test -w apps/api -- <estos *.test.ts>`; `NODE_OPTIONS=--max-old-space-size=8192 npm run build:api` (si cambian tipos); `npm run build:web` (typecheck); `npx playwright test e2e/tests/flito-concesion-listados.spec.ts`.

### 6. Riesgos y límites

- **R1 — `companiaId` de trámites.** Verificar si es una expresión SQL (p. ej. en `proyeccion()`) o solo JS (`aFila`). Si solo existe en JS, la regla de `companiaPorNit` (NIT no único, solo vigentes, RN-CLI-9) se extrae a una expresión SQL que usen **a la vez** la proyección y el filtro. No se duplica la regla. Bloquea solo el sub-bloque de trámites, no el diseño.
- **R2 — `conJoins` compartido.** Se evita con `conJoinsReporte`. Si el backend necesita tocar `conJoins`, se declara y entran en P1 los tests de conciliación SOAT y gastos diarios.
- **R3 — PII en «Propietario» (SOAT).** Si `cola()` ya proyecta `propietario` en cada respuesta, la regla 16 obliga a registrar **cada** lectura en `pii_access_log`. Propuesta: proyectarlo solo cuando la vista lo pide (el flag viaja en body) y registrar la lectura en ese caso. Gate de `security-agent` (el diff toca PII).
- **R4 — Excel de costos.** 38 columnas desplazadas al insertar «Concesión» junto a «Cliente». Financiero debe confirmar si usa referencias por posición antes del despliegue (spec §5). Se avisa en el PR.
- **R5 — Hijas cuyo padre no es cliente.** Se ven con el nombre del padre del espejo, no son filtrables y no entran en «Sin concesión». Límite declarado (spec §8).
- **R6 — Consolidado sin periodo.** Sin rango por defecto, el número de periodos crece con el histórico. El consolidado no está paginado. Recomendación: aviso en la UI. **No se inventa un tope**.
- **R7 — Derivado en lectura.** Sin sellado ni persistencia; un cambio de padre cambia listados históricos. Consistente con ADR-0054 decisión 8. Se declara a Financiero.
- **R8 — Canal de los ids.** `concesiones` viaja por el mismo canal que `companias` de cada módulo (query en GET, body en POST). Son ids numéricos opacos, no PII, así que no requieren ADR de excepción GET+query (AGENTS regla 14). Se confirma en el gate de security si la ruta es GET.
- **R9 — Valores de `estado_vinculo`.** La spec confirma `'vinculado'`. El resto de valores hay que leerlos del tipo o del enum antes de codear.
- **R10 — Vistas «para todos».** Se comparten igual que en Trámites (ADR-0045). Pregunta 4 de §10 pendiente de confirmar.
- **Contrato OpenAPI.** No hay rutas nuevas. Cambian parámetros de query (`concesiones`, `sinConcesion`) en SOAT, Impuestos, Trámites y reporte de costos, y campos de respuesta (`concesion`, `concesiones`). Se regenera con `npm run contrato:generar`.

### 7. Decisiones tomadas en el diseño (fuera de la lista del encargo)

- **D1.** «Sin concesión» = compañía no nula y `concesionNombre` nulo. Consecuencia: las hijas cuyo padre no es cliente no entran (R5).
- **D2.** El nombre mostrado es `clients.name` (cabeza o padre cliente). El espejo se usa solo cuando el padre no es cliente.
- **D3.** El helper usa alias propios y `conJoinsConcesion` está separado de `conJoins` (R2).
- **D4.** Facetas de concesión: cabezas con hijas vinculadas y cliente vigente. No se restringen por el contexto de alcance, por el mismo criterio que «Compañía» (lista todas). Con alcance `compania`, devuelve `[]`.
- **D5.** Consolidado: se quita el rango de periodo por defecto (mes en curso). La granularidad `mes|trimestre` conserva `mes` como valor técnico; no es un filtro de periodo. Si el humano prefiere exigir la granularidad sin default, es un cambio de una línea.
- **D6.** Proyección de «Propietario» condicionada a la vista (R3).
- **D7.** Los ids de concesión van por el mismo canal que `companias` de cada módulo (R8).
- **D8.** La enmienda del ADR-0054 se marca Propuesta (ver ADR).

### 8. Conflictos que requieren decisión humana

- **C1 — Ayuda in-app.** La spec (§9) dice «No se hace en esta fase». AGENTS (matriz de invocación, «Pre-PR (ayuda in-app)») lo exige como **gate duro** para una HU de FRONTEND que cambia el comportamiento visible de un módulo con ficha. Las fichas afectadas son SOAT, impuestos, trámites y `finanzas_reporte_costos.md`. Recomendación: el delta es obligatorio antes del PR, salvo decisión humana contraria. No lo decide el arquitecto.
- **C2 — Regla 8 de ADR.** La enmienda se redacta en el ADR-0054, como pidió el encargo, pero cambia su alcance. Si el Líder Técnico lo considera contradicción, corresponde un ADR nuevo con `Supersedes`. Decisión humana.
- **C3 — Financiero.** El aviso de las 38 columnas (R4) es condición para el despliegue, no para el PR.

### 9. Pendiente de confirmar al implementar

- Ruta exacta de `TablaVistasId` y de los tipos de listados en `packages/shared-types`.
- Dónde vive `filtrosDesdeQuery` (service o routes).
- Si `companiaId` de trámites es SQL (R1).
- Si `reporte-costos` tiene endpoint de facetas propio.
- Valores completos de `estado_vinculo`.
