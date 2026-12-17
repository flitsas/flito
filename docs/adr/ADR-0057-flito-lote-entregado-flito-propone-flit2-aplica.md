# ADR-0057 — Lote «entregado» para FLIT 2: FLITO propone, FLIT 2 aplica (y se retira el «Entregar» de FLITO)

- **Estado:** Aceptado (David, 2026-12-09), con las decisiones R1, R2, R3, R7 y R8 del diseño: se exige también `flit_estado = 'Asignado'`, y entra la acción «Anular lote» (estado `anulado`).
- **Fecha:** 2026-12-09
- **Work item:** Épica #14782, sin Features ni HUs por decisión del humano. Se entrega en 2 PRs en serie: PR1 con backend, esquema y retiro backend; PR2 con UI y retiro UI. Rama `EPICA/14782-davidchica-lote-entregado-flit2`.
- **Supersedes:** **ADR-0046, en parte.** Solo la acción «Entregar» de la modal de detalle y la fila `POST /entregar` (`tramites.tramite.entregar`) de su contrato. El resto de ADR-0046 sigue vigente: modal, navegación, secciones, ZIP y las acciones Solicitar.
- **Relacionado:**
  - ADR-0024: frontera por enlace declarada en el montaje.
  - ADR-0025: árbol de permisos, con acciones que expanden operaciones.
  - ADR-0045: vistas de columnas persistidas.
  - ADR-0056: condición del impuesto en lectura y su espejo SQL.
  - ADR-0037: propiedad de `flito_tramites.estado`.
  - ADR-0020: outbox hacia FLIT 2, como evolución futura y fuera de alcance.
  - HU #14910 del tablero de FLIT 2: el aplicador masivo lo construye ese equipo.
- **Diseño:** `docs/diseno/epica-14782-lote-entregado-flit2.md`.
- **Módulos con los que habla:** solo módulos `flito-*`. No toca ningún legacy, ni `tramites` ni `soat`.
  - Nuevo: `flito-lotes`.
  - Se tocan:
    - `flito-tramites`: filtros, campos de fila y retiro.
    - `flito-compuerta`: se conserva `decidir()` y se retira la ejecución.
    - `flito-sync`: el gancho de conciliación en el tick de FLIT 2, y `FlitPort`.
    - `flito-tablero`: el KPI.
    - `flito-vistas-columnas` y `permisos`.

## Contexto

La épica pedía que FLITO cambiara estados en FLIT 2. El humano lo acotó:

- FLITO **arma** un lote de trámites listos.
- El operador lo copia y lo pega en FLIT 2.
- FLIT 2 aplica `asignado → entregado` con su propio permiso, sus validaciones y su auditoría.
- FLITO **nunca** escribe estado en FLIT 2.

El «Entregar» actual de FLITO se retira. Hoy:

- marca `entregado` solo en local;
- `FlitPort.marcarEntregado` ya era un no-op;
- deja a FLITO con un estado que FLIT no tiene.

La regla de qué trámites entran al lote es `decidir()`, que se conserva, más tres condiciones:

- fuente FLIT 2;
- no estar en otro lote abierto;
- tener al menos un concepto gestionado por FLITO.

> **Enmienda 2026-12-17 (Bug #15143, acordada con el humano).** La entrada al lote ya no exige que los conceptos estén *pagados*: basta con que cada concepto que FLITO gestiona (SOAT / impuesto, según la compañía) esté en `solicitado` o `pagado`. `pendiente`, `con_novedad` y `descartado` en un concepto gestionado no dejan entrar. Un impuesto `pendiente` con condición «No aplica» y un SOAT autogestionado sin excepción siguen sin contar como pendientes. Por eso `elegibleParaLote()` ya no consulta `decidir().habilitado` (que sigue siendo «resuelto = pagado» para el semáforo y `listoParaEntregar` de la bandeja). Los motivos `soat_pendiente` / `impuesto_pendiente` conservan su clave y pasan a significar «falta solicitar» (textos «SOAT sin solicitar» / «Impuesto sin solicitar»). Los lotes ya generados no se tocan.

## Decisión

1. **Módulo nuevo `flito-lotes`**, montado en `/api/flito/lotes` **sin** `conAlcance`.
   - Queda cerrado a todo usuario con enlace (ADR-0024). Un lote puede mezclar compañías y un enlace de compañía no debe ver los radicados de otra.
   - No se mete en `flito-tramites`: su servicio está en ~786 de 800 líneas efectivas y la frontera es distinta.
2. **Lote persistido** en `flito_lotes_cambio_estado`, con sus ítems en `flito_lotes_cambio_estado_items`.
   - Los ítems guardan una foto de `id_flit2`, `radicado` y `compania_id`: lo que se envió no cambia aunque el trámite cambie después.
   - `LT-NNNN` sale de una columna `numero` `GENERATED ALWAYS AS IDENTITY`. Es global y único, y es la clave de idempotencia de FLIT 2. Los huecos por rollback no importan.
3. **«No está en otro lote abierto»** se garantiza en la base con un índice único parcial: `(tramite_id) WHERE resultado = 'pendiente'`.
   - La generación además se serializa con `pg_advisory_xact_lock` y bloquea los trámites candidatos `FOR SHARE`. Con eso no compite con el sync, que los actualiza.
4. **Elegibilidad con dos caras que deben coincidir:**
   - **En TypeScript:** `elegibleParaLote(f)`, junto a `decidir()` en `flito-compuerta.service.ts`.
   - **En SQL:** `ELEGIBLE_LOTE` y `MOTIVO_LOTE` en `flito-lotes.elegibilidad.ts`, sobre las mismas columnas. Reutilizan `EXPR_CONDICION_IMPUESTO` de ADR-0056.
   - La versión SQL alimenta el filtro paginado «Listos para entregar» y la generación. La de TypeScript hace la revalidación final.
   - Un **test de paridad** recorre todas las ramas.
5. **Conciliación por barrido del estado**, no por evento.
   - `conciliarLotes()` es idempotente. Corre:
     - al final de cada tick de la lectura programada de FLIT 2 (`correrLecturaFlit2Programada`), sin cron nuevo;
     - al inicio de cada generación, en la misma transacción y bajo el mismo candado;
     - en las lecturas de lotes.
   - Un ítem cuenta como `aplicado` cuando `flito_tramites.estado ∈ {entregado, aprobado}`. Se incluye `aprobado` porque FLIT 2 puede pasar de entregado a aprobado entre dos lecturas.
   - Un ítem pasa a `retirado` si el trámite salió de asignado por otro camino, y a `expirado` al vencer el lote (7 días).
6. **Estados del lote:** `generado | parcial | aplicado | expirado | anulado`. `anulado` solo lo pone la acción «Anular lote» (`POST /:loteId/anular`), que libera los ítems pendientes.
   - Abierto significa `estado ∈ {generado, parcial}`, y equivale a `cerrado_en IS NULL`. Lo exige un CHECK.
7. **Retiro completo del Entregar de FLITO:**
   - Se van:
     - las rutas `POST /api/flito/tramites/entregar` y todo `/api/flito/compuerta`;
     - `entregar()` en los dos servicios;
     - `FlitPort.marcarEntregado`;
     - la acción `accion.tramites.entregar` con sus operaciones absorbidas;
     - la página «Compuerta de entrega» y el KPI «Habilitados para entrega».
   - Se conservan:
     - `decidir()` y `listoParaEntregar`;
     - el enum `entregado`, que ahora solo lo escribe el sync;
     - la logística.
8. **Permisos nuevos:** dos acciones bajo el ítem «Gestión de trámites», con operaciones que nacen en el árbol.

   | Acción | Operaciones |
   |---|---|
   | `accion.tramites.generar_lote_entrega` | `tramites.lotes.generar` + `tramites.lotes.ver` |
   | `accion.tramites.ver_lotes_entrega` (lectura) | `tramites.lotes.ver` |

   Reparto en la migración:
   - `admin` recibe las dos y `auditor` recibe la de lectura.
   - Calco: quien hoy tiene `accion.tramites.entregar`, por rol o por excepción de usuario, recibe las dos.
   - Después se borra la acción vieja. Nadie pierde la capacidad de «hacer avanzar a entregado».
9. **PII:**
   - El texto copiable y los DTO del lote no llevan PII. Llevan Guid de FLIT 2, radicado, compañía, conteos y el nombre del empleado que lo creó.
   - La selección por filtro viaja en el **body**: `buscar` puede traer placa o nombre.
   - La tabla de pendientes puede proyectar la placa, como columna opcional `pii: true`. Si la proyecta, la lectura deja `logPiiAccess`.
   - La generación deja `audit()` (`resource: 'flito_lote_entrega'`) sin PII.

## Alternativas descartadas (detalle en el diseño)

| Tema | Descartada | Por qué |
|---|---|---|
| Conciliación | Gancho por evento en `escribirTramite` | Es el camino caliente de FLIT 1 y FLIT 2. Choca con la generación concurrente: el ítem se inserta después de que el sync ya pasó. No se cura solo. |
| Conciliación | Cron nuevo | El tick de FLIT 2 ya existe. La regla pide no crear crons si se puede evitar. |
| «Lote abierto» | Derivarlo en lectura (`vence_en > now()`) sin estado persistido | `now()` no es inmutable: no hay índice único posible y la unicidad quedaría solo en el candado. |
| «Lote abierto» | Columna `lote_abierto_id` en `flito_tramites` | Toca la tabla más caliente del producto y acopla el sync al lote. |
| Ubicación | Dentro de `flito-tramites` | Techo de líneas y otra frontera (ADR-0024). |

## Consecuencias

- FLITO deja de tener un estado `entregado` que FLIT no conoce. El único que escribe `flito_tramites.estado = entregado` es el sync (refuerza ADR-0037).
- FLITO **no** conoce la firma. Los ítems que FLIT 2 rechace por `firma_pendiente` se quedan `pendiente` hasta que FLIT 2 los aplique o el lote venza. La UI lo explica y no lo oculta.
- Entre el merge de PR1 y el de PR2, DEV tiene una ventana de transición:
  - la página Compuerta queda sin permiso;
  - el KPI viene vacío;
  - el botón «Entregar» responde 404.
  
  No se promueve a `staging` hasta tener los dos PR y la sesión de evidencias de la épica.
- La paridad entre `elegibleParaLote()` y `ELEGIBLE_LOTE` es deuda viva: cambiar `decidir()` obliga a cambiar el espejo, y el test lo hace fallar.

## Riesgos abiertos

Ver el diseño, sección «Riesgos abiertos». Los principales:

- la diferencia entre `flit_estado` y `estado` (Preparado con estado FLITO `asignado`);
- la ventana de transición entre PR1 y PR2;
- el retiro de permisos en ambientes con excepciones de usuario;
- un lote abierto con ítems que FLIT 2 nunca aplicará (firma), que bloquea esos trámites 7 días si no hay acción de anular.
