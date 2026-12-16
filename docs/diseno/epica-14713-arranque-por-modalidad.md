# Diseño slim — Arranque y retiro de SOAT e impuesto al cambiar modalidad o autogestión (Épica #14713)

> Módulos **FLITO**: `flito-parametrizacion`, `flito-sync`, `flito-tramites` (no legacy). Origen: corrección pedida por el
> humano en la sesión de evidencias DEV (FLIT-042685, FLIT-0238057, FLIT-0238048 siguen en «Sin registro» tras pasar
> Funza 25286 y Bello 05088 a `requiere_gestion`). Autor: `architecture-agent` (slim), 2026-12-03.

## Decisiones del humano (2026-12-03, cerradas)

1. **Habilitar** (organismo `autogestionado` → `requiere_gestion`; compañía `impuestosAutogestionable` true → false;
   `soatAutogestionable` true → false) arranca, al guardar, los trámites existentes en alcance.
2. **Alcance:** trámites vigentes, estado FLIT Asignado/Entregado/Aprobado, creados en el año gravable en curso, sin
   registro del concepto, con las condiciones de `arrancarTramiteGuardado`, respetando bloqueo por vehículo (impuesto)
   y deduplicación por VIN (SOAT).
3. **SOAT simétrico.**
4. **Reversa:** al pasar a autogestionado se **borran** los registros `pendiente` nunca enviados; al volver a habilitar se
   recrean. Nunca se tocan solicitados/con novedad/pagados/descartados. Los pendientes con algo cargado se **conservan**
   y el resultado lo dice. Simétrico para SOAT.
5. **Ejecución:** en el mismo guardado, con resultado (contadores) en el aviso.
6. **Pantalla:** chip «Impuestos autogestionado» también cuando autogestiona el organismo; el detalle no ofrece
   «Solicitar Impuestos»/«Solicitar ambos» sin impuesto solicitable; «Estado de la gestión → Impuestos» dice autogestionado.

D-1, D-2 y D-3 (al final) están pendientes de confirmación humana; **no** bloquean el Bloque 0.

## Patrón reutilizado

- `apps/api/src/modules/flito-sync/liberar-retenidos.ts` (HU #13946): dentro de la transacción del cambio de
  parametrización selecciona los trámites que quedan en condición de arrancar y llama `arrancarTramiteGuardado`
  acumulando `ContadoresArranque`; un fallo revierte el guardado.
- `arrancar-tramite-guardado.ts`: condiciones (no retenido, compañía no inactiva, `habilitaSoportes`, organismo, VIN,
  FLIT 2 PII/comprador principal). No se duplican.
- `arrancarSoatEImpuesto` / `resolverSoat` / `resolverImpuesto` (`flito-sync.service.ts`): autogestión, bloqueo por
  vehículo del año (`impuestoBloqueantePorVehiculo`), dedupe por VIN (`soatActualDelVin`). No se duplican.
- Retiro con rastro: `descarte-soat.ts` (desliga `flito_tramites.soat_id` + `flito_tramite_historial` con
  `campo: 'soat_id'`), `descarte-impuesto.ts` y `flito-impuestos.soporte-retiro.ts` (`registrarCambio` + historial).

### Dos ajustes a funciones compartidas (retrocompatibles, obligatorios)

1. **`modalidadVigente(codigo, lector = db)`** (`flito-parametrizacion.service.ts`). Hoy lee con el `db` global: dentro
   de la transacción que acaba de abrir la vigencia `requiere_gestion`, `resolverImpuesto` vería la anterior
   (sin vigencia = `autogestionado`) desde otra conexión y **no crearía nada, en silencio**. `resolverImpuesto` le pasa `tx`.
2. **`conceptos`** en `arrancarSoatEImpuesto(tx, tf, d, r, conceptos = { soat: true, impuesto: true })` y en
   `arrancarTramiteGuardado(tx, t, compania, r, conceptos?)`. El cambio de organismo solo toca impuesto y el de
   `soatAutogestionable` solo SOAT. Defaults = comportamiento actual.

## Transiciones

| Guardado | Transición | Acción | Concepto / ámbito |
|---|---|---|---|
| `POST /organismos/:codigo/modalidad` | `autogestionado` → `requiere_gestion` | habilitar | impuesto, `t.organismo_codigo = :codigo` |
| idem | `requiere_gestion` → `autogestionado` | retirar | impuesto, `i.organismo_codigo = :codigo` |
| `PATCH /companias/:id` | `impuestosAutogestionable` true → false | habilitar | impuesto, `t.compania_id = :id` |
| idem | `impuestosAutogestionable` false → true | retirar | impuesto, `i.compania_id = :id` |
| idem | `soatAutogestionable` true → false | habilitar | SOAT, `t.compania_id = :id` |
| idem | `soatAutogestionable` false → true | retirar | SOAT, `s.compania_id = :id` |

La transición se calcula **dentro de la transacción**:
- Organismo: `pg_advisory_xact_lock(hashtext('flito-modalidad:' || codigo))`, luego `anterior = modalidadVigente(codigo, tx)`;
  igual a la pedida → 400 como hoy (sin el candado, dos guardados chocan en `uq_flito_vig_vigente`).
- Compañía: `SELECT soat_autogestionable, impuestos_autogestionable FROM clients WHERE id = :id FOR UPDATE` en la tx
  (hoy `previo` se lee fuera y sin esas banderas).
- PATCH que reenvía el mismo valor → `reconciliacion: null`.

## Alcance

**Habilitar** (prefiltro SQL; quien decide es `arrancarTramiteGuardado`):
- `lower(btrim(t.flit_estado)) IN ('asignado','entregado','aprobado')`;
- `COALESCE(t.fecha_creacion_flit, t.created_at) >= 1-ene de anioGravableEnCurso() 00:00 America/Bogota` (rango, usa
  `idx_flito_tramites_inicio`);
- impuesto: `NOT EXISTS (flito_impuestos WHERE tramite_id = t.id)`; SOAT: `t.soat_id IS NULL`;
- `NOT t.retenido`, `t.organismo_codigo IS NOT NULL`, `t.compania_id IS NOT NULL`;
- habilitar impuestos por compañía exige además organismo en `requiere_gestion` (helper `organismoAutogestionaSql`).

**Retirar:** mismo alcance de trámite (estado, año, vigencia) sobre el trámite del registro: ida y vuelta simétricas.

## Contrato delta

```ts
// packages/shared-types/src/flito-reconciliacion-modalidad.ts (nuevo; export en index.ts)
export type AccionReconciliacion = 'habilitar' | 'retirar';
export interface ReconciliacionConcepto {
  concepto: 'impuesto' | 'soat';
  accion: AccionReconciliacion;
  revisados: number;   // habilitar: trámites en alcance · retirar: registros pendientes en alcance
  creados: number;     // habilitar
  bloqueados: number;  // habilitar: impuesto del vehículo/año ya solicitado o pagado · SOAT del VIN en curso
  borrados: number;    // retirar
  conservados: { conDatos: number; excepcion: number; compartido: number }; // retirar
}
export interface ResultadoReconciliacion { conceptos: ReconciliacionConcepto[] }
```

- `POST /api/flito/parametrizacion/organismos/:codigo/modalidad` → `OrganismoDto & { reconciliacion: ResultadoReconciliacion }`.
- `PATCH /api/flito/parametrizacion/companias/:id` → `CompaniaDto & { reconciliacion: ResultadoReconciliacion | null }`.
- `TramiteFila` (listado y detalle): campo nuevo `impuestosAutogestionadoOrganismo: boolean`. `impuestosAutogestionado`
  sigue significando **solo la compañía** (la excepción de autogestión depende de él: `ModalesTramite.tsx`,
  `FilaTramite.tsx`, `flito-excepciones`). `TramiteFila` está duplicado en API y web: se añade en ambas copias (no se
  mueve a shared-types).
- OpenAPI: `npm run contrato:generar` + JSDoc de la ruta de modalidad (hoy dice «en el próximo sync»).
- Permisos: sin nuevos; `parametrizacion.organismos.fijar_modalidad` y `parametrizacion.companias.autogestion`.

## Ejecución: una transacción

La del guardado (como `liberar-retenidos`): atómico, sin estado a medias. Límite práctico ~2.000 trámites por guardado
(timeout web 90 s; ~7 consultas por trámite). D-3 mide el volumen real; si se supera, lotes de 200 tras el commit
(la operación es idempotente).

## Habilitar — `flito-sync/reconciliar-por-modalidad.ts`

1. Candidatos con `COLUMNAS_TRAMITE_GUARDADO` + `companiaId`.
2. Compañías una vez (`inArray`) en un `Map` (en el caso compañía, la fila ya actualizada en la tx).
3. Por trámite: `await tx.transaction(sp => arrancarTramiteGuardado(sp, t, compania, r, conceptos))` (savepoint).
   `23505` (el sync lo creó en paralelo) → sin cambio, sigue; otro error → revierte todo.
4. Contadores: `creados` = `impuestosCreados`/`soatCreados`; `bloqueados` = `impuestosBloqueadosPorVehiculo`/
   `soatBloqueadosPorVin`; `revisados` = candidatos. La web muestra `revisados − creados − bloqueados` como «no
   cumplían las condiciones».
5. Audit/historial: los escribe el arranque; la ruta añade su `audit(req)` de resumen.

## Retirar — `flito-sync/retirar-pendientes-autogestion.ts`

### FKs hacia `flito_impuestos` / `flito_soat`

| Tabla.columna | ON DELETE | Consecuencia |
|---|---|---|
| `flito_soportes.impuesto_id` / `.soat_id` | CASCADE | Con soportes → se conserva |
| `flito_soporte_evidencias.impuesto_id` / `.soat_id` | CASCADE | Se conserva |
| `flito_impuesto_certificaciones.impuesto_id` | CASCADE | Se conserva |
| `flito_impuesto_envios_flit2.impuesto_id` | CASCADE | Se conserva |
| `flito_soat_solicitud.soat_id` | CASCADE | Canal Cliente: fuera por `origen='tramite'`; se conserva |
| `flito_compradores.soat_id` | CASCADE | Borraría propietarios: fuera por `origen='tramite'` + `NOT EXISTS` |
| `flito_tramites.soat_id` | NO ACTION | Impide el DELETE: desligar antes (patrón `descarte-soat.ts`) |
| `flito_soat_incompletas.soat_id`, `flito_soat_masivo_filas.soat_id`, `flito_soat_solicitud.soat_anterior_id` | NO ACTION | Se conserva como `compartido` |
| `flito_concil_lineas.soat_id` | SET NULL | Perdería conciliación: se conserva como `compartido` |
| `flito_estado_historial`, `flito_avisos_usuario`, `flito_revisiones` (`registro_id`) | sin FK | No impiden |

Ningún trigger impide el DELETE (`FL409` solo actúa al salir de `descartado`). **Sin migración** (índices existentes:
`idx_flito_tramites_organismo`, `idx_flito_tramites_inicio`, `idx_flito_soat_compania`, `idx_flito_impuestos_organismo`).
La cascada no es mecanismo: solo se borra lo que no tiene dependientes.

### «Tiene algo cargado» → se conserva

**Impuesto `pendiente`:**
- `excepcion`: `excepcion_autogestion` o `gestion_operaciones`.
- `conDatos`: no nulos `liquidado_en`, `valor_pagado`, `pagado_en`, `enviado_en`, `enviado_por_id`,
  `factura_venta_soporte_id`, `extraccion`, `extraccion_factura_venta`, `analisis_estado`, `direccion_fuente`,
  `adquirido_fuente`, `motivo_rechazo`; o filas en `flito_soportes`, `flito_soporte_evidencias`,
  `flito_impuesto_certificaciones`, `flito_impuesto_envios_flit2`; o **movimiento** en `flito_estado_historial`
  (`estado_anterior IS NOT NULL`).
- `valor_liquidado` copiado de FLIT en el alta (con `liquidado_en IS NULL`) **no** cuenta (D-1).

**SOAT `pendiente`, `origen='tramite'`, `compania_id = :id`:**
- `excepcion`: `excepcion_autogestion` o `gestion_operaciones`.
- `compartido`: algún trámite con `soat_id = s.id` de una compañía que **sí** gestiona SOAT tras el cambio (o sin
  compañía); o referenciado por `flito_soat_incompletas`, `flito_soat_masivo_filas`, `flito_soat_solicitud.soat_anterior_id`,
  `flito_concil_lineas`.
- `conDatos`: no nulos `proveedor_soat_id`, `proveedor_sobrescrito`, `enviado_en`, `valor_pagado`, `extraccion`,
  `numero_poliza`, `verificada_en`, `adquirido_fuente`, `vence_el`, `poliza_runt`; o filas en `flito_soportes`,
  `flito_soporte_evidencias`, `flito_compradores.soat_id`, `flito_soat_solicitud`; o movimiento en historial.

`WHERE estado='pendiente'` también en el DELETE.

### Secuencia (tx del guardado)

1. **Bloquear:** `SELECT … FOR UPDATE OF i` (y `OF s`) sobre los pendientes en ámbito y alcance.
2. **Clasificar en consulta aparte** (snapshot nuevo tras el bloqueo). Obligatorio: clasificar y borrar en un solo
   DELETE dejaría que un soporte subido en paralelo (que espera el bloqueo) no se viera en el `NOT EXISTS` y se borrara
   en cascada. Con bloqueo previo, la subida concurrente falla por FK tras el commit: error visible y correcto.
3. **Por cada borrable:** `registrarCambio(tx, { concepto, registroId, estadoAnterior: 'pendiente', estadoNuevo:
   'eliminado', motivo: 'Retirado: el organismo … pasó a autogestionado. Motivo: …' | 'Retirado: la compañía pasó a
   autogestionar …', origen: 'usuario', usuarioId, usuarioEmail })`; `flito_tramite_historial` (`campo: 'impuesto_id'` |
   `'soat_id'`, `valorAnterior: <id>`, `valorNuevo: null`, `origen: 'usuario'`); `audit_logs` `action: 'delete'`
   (helper local como `auditSistema` con actor), detalle con radicado/organismo **sin VIN ni placa**.
4. **Solo SOAT:** `UPDATE flito_tramites SET soat_id = NULL WHERE soat_id IN (borrables)`.
5. `DELETE … WHERE id IN (borrables) AND estado='pendiente' RETURNING id` → `borrados`.

Historial: las filas de `flito_estado_historial` se conservan (sin FK) y terminan en `eliminado`. Re-habilitar crea un
registro nuevo con id nuevo. Si la vista del historial del trámite traduce nombres de campo, añadir la etiqueta
«Impuesto» para `impuesto_id` junto a la de `soat_id`.

**SOAT y VIN:** un SOAT pendiente compartido por varios trámites del mismo VIN solo se borra si **todos** los trámites
que lo enlazan (cualquier año) son de compañías que autogestionan SOAT tras el cambio; si no, `compartido`.
**Impuesto compartido entre hermanos (ADR-0052):** mismos compañía/organismo → el cambio los alcanza por igual.

## Concurrencia con sync/cron

- Antes del commit el sync ve la configuración anterior y no crea; después encuentra el registro.
- Carrera posible: el sync lee «sin registro» antes y la modalidad nueva después → su INSERT choca con
  `flito_impuestos.tramite_id UNIQUE` / `uq_flito_soat_vin_abierto` → falla ese trámite en la corrida (bitácora) y se
  corrige en la siguiente. En el guardado, savepoint + `23505`.
- Retiro: un UPDATE/enlace del sync sobre un registro bloqueado espera; tras el commit afecta 0 filas o falla por FK.
- Sin `conCandado` del sync: el guardado no responde 409 por una lectura en curso.

## Pantalla (Bloque 2)

- `impuestosAutogestionadoOrganismo` (API): `t.organismo_codigo IS NOT NULL AND NOT EXISTS (vigencia abierta del
  organismo con modalidad 'requiere_gestion')`, vía helper `organismoAutogestionaSql(columna)` junto a `modalidadVigente`.
- `CeldaImpuesto`: sin registro → chip «Impuestos autogestionado» si `impuestosAutogestionadoOrganismo`; si no,
  «Sin registro». Con registro → su estado (D-2). Caso compañía sin cambios.
- Helper `impuestoSolicitable(f)` en `tiposTramites.ts`: `puedeSolicitarSoportes(f) && f.impuesto?.estado === 'pendiente'
  && condicionVisible(f.impuesto) === null && !(f.impuestosAutogestionado && !f.excepcionesAutogestion.includes('impuesto'))`.
  Lo usan la celda («Solicitar») y `ModalDetalleTramite` (filtra `impuestos` y `ambos`); sin impuesto solicitable
  desaparecen «Solicitar Impuestos» y «Solicitar ambos»; «Solicitar SOAT» sigue.
- `PanelEstadoTramite` → Impuestos sin registro: «Autogestionado» si `impuestosAutogestionado ||
  impuestosAutogestionadoOrganismo`, si no «Sin solicitar».
- Costos (`flito-tramites-detalle.service.ts`): impuesto `autogestionado: f.impuestosAutogestionado || (f.impuesto === null
  && f.impuestosAutogestionadoOrganismo)`.
- Aviso de resultado, función pura `resumenReconciliacion(r)`:
  - Organismo (`PanelGestionOrganismo`, el modal sigue abierto): `InlineAlert` del kit bajo «Cambiar modalidad».
  - Compañía (`ServiciosCliente`, se cierra con `onGuardado`): `toastOk(resumen, { duracionMs: 12_000 })` en lugar de
    «Cambios guardados.» cuando `reconciliacion !== null`.
  - Copy (una frase por concepto; partes en 0 se omiten):
    - Habilitar: «Se crearon {creados} impuestos pendientes en trámites de este año. {bloqueados} no se crearon porque el
      vehículo ya tiene el impuesto del año solicitado o pagado. {revisados−creados−bloqueados} no cumplían las
      condiciones de arranque.»
    - Retirar: «Se retiraron {borrados} impuestos pendientes sin gestión. Se conservaron {n}: {conDatos} con documentos o
      datos cargados, {excepcion} con excepción o gestión de Operaciones, {compartido} compartidos con otra compañía o
      proceso.»
    - SOAT: «impuestos» → «SOAT». `revisados = 0` → «No había trámites de este año a los que aplicar el cambio.»

## Archivos por bloque

**Bloque 0 — contract-first (serial, backend-agent):**
`packages/shared-types/src/flito-reconciliacion-modalidad.ts` (nuevo), `packages/shared-types/src/index.ts`.
Verificación: `npm run build -w packages/shared-types`, `npm run test:shared-types`.

**Bloque 1 — backend-agent (∥ B2):**
- `flito-parametrizacion/flito-parametrizacion.service.ts` (`modalidadVigente(codigo, lector)`, `organismoAutogestionaSql`)
- `flito-sync/flito-sync.service.ts` (`conceptos`; `resolverImpuesto` pasa `tx`)
- `flito-sync/arrancar-tramite-guardado.ts` (`conceptos`)
- `flito-sync/reconciliar-por-modalidad.ts` (nuevo)
- `flito-sync/retirar-pendientes-autogestion.ts` (nuevo)
- `flito-parametrizacion/flito-parametrizacion.routes.ts` (POST modalidad y PATCH companias, JSDoc, audit)
- `flito-tramites/flito-tramites.service.ts` (`impuestosAutogestionadoOrganismo`)
- `flito-tramites/flito-tramites-detalle.service.ts` (costos)
- `contracts/openapi/flito-api.v1.yaml` (regenerado)

**Bloque 2 — frontend-agent (∥ B1):**
- `apps/web/src/components/flito/tramites/tiposTramites.ts`, `CeldasTramite.tsx`,
  `detalle/ModalDetalleTramite.tsx`, `detalle/PanelEstadoTramite.tsx`
- `apps/web/src/components/flito/resumenReconciliacion.ts` (nuevo)
- `apps/web/src/components/flito/autogestionPanels.tsx`, `apps/web/src/components/clientes/ServiciosCliente.tsx`
- Ayuda: `flito_tramites.md`, `transito_organismos.md`, `clients.md`

## Tests P1

**B1** (`npm test -w apps/api -- <lista>`):
- nuevo `__tests__/services/flito-sync.reconciliar-por-modalidad.test.ts` (alcance; `conceptos`; bloqueo por vehículo;
  idempotencia; `23505` en savepoint; **`modalidadVigente` recibe `tx`** — spy del 2.º argumento).
- nuevo `__tests__/db/flito-sync.retirar-pendientes-autogestion.pg.test.ts` (PG real, se salta sin `TEST_DATABASE_URL`;
  patrón `flito-tramites.vincular-empresa-arranque.pg.test.ts`): borra intacto; conserva con soporte, `liquidado_en`,
  excepción, `gestion_operaciones`, `adquirido`, movimiento, solicitado, pagado, descartado; SOAT `compartido`; desliga
  `soat_id`; filas `eliminado` + historial + audit; ida y vuelta recrea.
- modificados: `flito-parametrizacion.routes.test.ts` (`reconciliacion` en POST/PATCH, `null` sin cambio, 403 no
  reconcilia, fallo revierte), `flito-sync.arrancar-tramite-guardado.test.ts`, `flito-parametrizacion.service.test.ts`,
  `flito-tramites.test.ts`, `flito-tramites-detalle.test.ts`.
- `NODE_OPTIONS=--max-old-space-size=8192 npm run build:api`, `npm run contrato:generar` (sin diff), `npm run check:contrato-rutas`.

**B2:** `npm run typecheck -w apps/web`; nuevos `e2e/tests/flito-tramites-autogestion-organismo.spec.ts` y
`e2e/tests/flito-parametrizacion-reconciliacion.spec.ts`; revisar `flito-tramites-detalle.spec.ts:193/:235` y
`flito-impuestos-condicion.spec.ts:114` (fixtures con impuesto pendiente habilitado).

**Mutantes QA (≤3):** quitar `estado_anterior IS NOT NULL`; quitar el desligado de `soat_id`; devolver `modalidadVigente` a `db`.

## Riesgos y notas

- PII: el arranque FLIT 2 solo proyecta `flito_compradores.id` y `flit2PiiEnmascarada`; `clients` no sale por HTTP;
  audit/historial sin VIN ni placa → security-agent N/A (P5, declarado). db-review N/A (sin migración ni esquema).
- Un trámite Aprobado que recibe un impuesto pendiente habilitado deja de estar `listoParaEntregar` hasta pagarse
  (consecuencia buscada de `requiere_gestion`).
- Trámite re-emparejado: habilitar usa `t.organismo_codigo`, retirar `i.organismo_codigo`.
- Fuera de alcance (P9): semáforo `autogestionada` solo mira la compañía; el JSDoc del catálogo de permisos.

## Pendiente humano

- **D-1.** «Valor liquidado» cargado = liquidación cargada en FLITO (`liquidado_en`); el valor que manda FLIT en el alta no cuenta.
- **D-2.** Organismo autogestionado con registro existente → se muestra el estado del registro; el chip solo sin registro.
- **D-3.** Volumen en DEV (consulta de solo lectura); >2.000 candidatos → lotes tras el commit.

---

# Delta de ejecución por volumen (D-3: producción > 15.000 trámites) — MANDA sobre las secciones anteriores

Respuestas humanas: **D-1** aceptado (solo `liquidado_en` cuenta como cargado). **D-2** confirmado sin ajuste: al
retirar se borran solo los `pendiente` sin nada cargado; lo que avanzó de pendiente no se toca nunca; en pantalla todo
registro existente muestra su estado y el chip solo sale sin registro. **D-3**: una transacción única no cabe en 90 s.

## Ejecución híbrida (reemplaza «una transacción», los pasos de «Habilitar» y «Concurrencia»)

| Acción | Cómo | Por qué |
|---|---|---|
| **Retirar** | Por **conjuntos en el mismo guardado**: bloquear, clasificar, INSERT…SELECT de historiales y audit, desligar `soat_id`, DELETE (~6 sentencias, segundos aunque sean miles) | Lógica nueva, sin reglas de arranque que duplicar; el borrado queda atómico con el cambio de configuración |
| **Habilitar** | **Asíncrono (outbox)**: el guardado commitea la configuración **y** una fila de trabajo; un worker la procesa en lotes de 200 con `arrancarTramiteGuardado` | Reutiliza la regla exacta; replicarla en SQL repetiría la deriva de la migración 0291 |

### Estado: tabla nueva `flito_reconciliaciones` (dispara db-review)

Migración con el siguiente `NNNN` libre **al integrar**; esquema en `src/db/schema/flito-reconciliaciones.ts` + barril
`schema.ts`. Patrón: `flito_soat_masivo_lotes` (ADR-0032, SKIP LOCKED). Redis (efímero) y `system_kv` (no es cola) descartados.

Columnas: `id` uuid PK · `ambito` CHECK (`organismo`,`compania`) · `organismo_codigo` (FK `organismos_transito_config`) ·
`compania_id` (FK `clients`) · CHECK exactamente uno según ámbito · `concepto` CHECK (`impuesto`,`soat`) · `estado` CHECK
(`en_curso`,`terminado`,`cancelado`) · `anio` smallint (fijado al encolar) · `cursor_tramite_id` uuid · `revisados`,
`creados`, `bloqueados`, `fallidos` int default 0 · `intentos` smallint default 0 · `proximo_intento_en` timestamptz ·
`ultimo_error` varchar(60) (solo nombre del error) · `creado_por_id` (FK `users`), `creado_por_nombre`, `creado_en`,
`latido_en`, `terminado_en` · CHECK `(estado <> 'en_curso') = (terminado_en IS NOT NULL)` · único parcial
`(concepto, COALESCE(organismo_codigo,''), COALESCE(compania_id,0)) WHERE estado='en_curso'` · índice parcial
`(proximo_intento_en) WHERE estado='en_curso'`. **Sin PII.**

### Worker

- `reconciliar-por-modalidad.cron.ts`: `setInterval` 5 s registrado en `server.ts` junto a `startSoatMasivoCron` (start/stop).
- Lote = transacción corta: (1) `SELECT … WHERE estado='en_curso' AND proximo_intento_en <= now() ORDER BY creado_en LIMIT 1
  FOR UPDATE SKIP LOCKED`; (2) hasta 200 trámites del prefiltro (con el `anio` del trabajo), `t.id > cursor ORDER BY t.id`;
  (3) savepoint por trámite con `arrancarTramiteGuardado(sp, t, compania, r, conceptos)`: cualquier error revierte su
  savepoint, suma `fallidos` y loguea nombre de error + id de trámite; (4) cursor, contadores y `latido_en` en la misma tx;
  lote < 200 → `terminado` + `auditSistema` con el resumen; (5) cada tick procesa lotes hasta ~20 s y cede.
- Proceso muerto: el lote se revierte y el candado se suelta; el siguiente tick retoma desde el cursor (idempotente).
- Lote entero falla: en tx aparte `intentos += 1`, `ultimo_error`, `proximo_intento_en = now() + min(2^intentos × 30 s, 15 min)`;
  sin estado terminal de fallo; un lote bueno reinicia `intentos`.

### Cambiar otra vez mientras corre: se cancela

- Habilitar → retirar (mismo ámbito y concepto): el retiro hace `SELECT … FOR UPDATE` del trabajo `en_curso` (espera el
  lote en vuelo), lo pasa a `cancelado` y aplica el retiro por conjuntos, que borra también lo que el trabajo creó.
- Volver a habilitar: trabajo nuevo; si choca el índice único, `ON CONFLICT DO NOTHING` y se devuelve el existente.
- Ámbitos cruzados: `resolverImpuesto` lee `modalidadVigente(tx)` y la compañía en cada lote, así que deja de crear solo.

### Concurrencia

- Candado global de transacción `hashtext('flito-arranque')`: **compartido** (`pg_advisory_xact_lock_shared`) al empezar
  `resolverSoat` y `resolverImpuesto` (lo toman sync FLIT 1/2, `liberar-retenidos`, vincular empresa y el worker; no se
  bloquean entre sí); **exclusivo** (`pg_advisory_xact_lock`) solo en la sección de retiro del guardado. Cierra la carrera
  «el sync leyó `requiere_gestion` antes del commit del retiro y su pendiente sobrevive». Coste: durante un retiro
  (segundos) los arranques esperan.
- Savepoint por trámite; ya no hace falta el caso especial `23505`.

## Contrato (rehace el Bloque 0, d28e9ce8)

En `packages/shared-types/src/flito-reconciliacion-modalidad.ts` se quitan `AccionReconciliacion` y `ReconciliacionConcepto`:

```ts
export interface RetiroReconciliacion {
  concepto: 'impuesto' | 'soat';
  revisados: number;      // pendientes en alcance evaluados
  borrados: number;
  conservados: { conDatos: number; excepcion: number; compartido: number };
}
export type EstadoArranqueReconciliacion = 'en_curso' | 'terminado' | 'cancelado';
export interface ArranqueReconciliacion {
  id: string;
  concepto: 'impuesto' | 'soat';
  estado: EstadoArranqueReconciliacion;
  revisados: number; creados: number; bloqueados: number; fallidos: number;
  reintentando: boolean;  // intentos > 0
  creadoEn: string; terminadoEn: string | null;
}
export interface ResultadoReconciliacion {
  retiros: RetiroReconciliacion[];     // hechos en el mismo guardado
  arranques: ArranqueReconciliacion[]; // encolados por el guardado ('en_curso')
}
```

- `POST /organismos/:codigo/modalidad` → `OrganismoDto & { reconciliacion: ResultadoReconciliacion }`;
  `PATCH /companias/:id` → `CompaniaDto & { reconciliacion: ResultadoReconciliacion | null }`.
- **Corregido en el PR #904:** la lectura quedó en dos rutas por ámbito, `GET /api/flito/parametrizacion/organismos/:codigo/reconciliaciones`
  (`exigirFuncion('parametrizacion.organismos.listar')`) y `GET /api/flito/parametrizacion/companias/:id/reconciliaciones`
  (`exigirFuncion('parametrizacion.companias.listar')`). La guarda en línea con `tieneFuncion` que describe el punto siguiente
  violaba `permisos.auditor-observa` (el auditor no puede tener códigos de guardas en línea).
- **Ruta nueva** `GET /api/flito/parametrizacion/reconciliaciones?organismo=<codigo>` | `?compania=<id>` (Zod: exactamente
  uno). Devuelve `ArranqueReconciliacion[]` (en curso + último terminal por concepto del ámbito). Permiso por ámbito
  (`parametrizacion.organismos.listar` | `parametrizacion.companias.listar`) con `tieneFuncion` en el handler; 403 sin él.
  Sin PII en la query (código de catálogo público, id opaco). **Dispara security-agent.** Alta en `catalogo-operaciones.ts`
  e `inventario.generado.ts`; regenerar OpenAPI.

## Archivos por bloque (actualizado)

**B0 (serial):** `flito-reconciliacion-modalidad.ts` (reescrito) + `index.ts`.

**B1 (backend-agent)** — nuevo o cambiado respecto a lo anterior:
- `apps/api/src/db/schema/flito-reconciliaciones.ts` (nuevo) + `apps/api/src/db/schema.ts`
- `apps/api/src/db/migrations/NNNN_flito_reconciliaciones.sql` (nueva, idempotente)
- `flito-sync/reconciliar-por-modalidad.ts`: `encolarArranque(tx, {…})`, `procesarLote()`, `leerArranques(ambito)`
- `flito-sync/reconciliar-por-modalidad.cron.ts` (nuevo) + `apps/api/src/server.ts`
- `flito-sync/retirar-pendientes-autogestion.ts`: por conjuntos, candado exclusivo, cancela el trabajo en curso
- `flito-sync/flito-sync.service.ts`: además, candado compartido en `resolverSoat`/`resolverImpuesto`
- `flito-parametrizacion/flito-parametrizacion.routes.ts`: retiro síncrono + encolado; GET nueva
- `permisos/catalogo-operaciones.ts`, `permisos/inventario.generado.ts`; `contracts/openapi/flito-api.v1.yaml`
- Sin cambios respecto a lo anterior: `arrancar-tramite-guardado.ts`, `flito-parametrizacion.service.ts`,
  `flito-tramites.service.ts`, `flito-tramites-detalle.service.ts`.

**B2 (frontend-agent)** — lo anterior, más:
- `apps/web/src/components/flito/useArranquesReconciliacion.ts` (nuevo): GET vía `api`, sondeo cada 3 s mientras haya
  `en_curso`, limpieza al desmontar, error con «Reintentar».
- `autogestionPanels.tsx`: `InlineAlert` con retiro (respuesta) y arranques (hook); al abrir muestra el en curso o el último.
- `ServiciosCliente.tsx`: toast al guardar + `InlineAlert` del hook al abrir el modal de la compañía.
- `resumenReconciliacion.ts`: copy de retiros y arranques.

## Copy

- En curso: «Arrancando impuestos en los trámites de este año: {revisados} revisados, {creados} creados hasta ahora. Puedes
  cerrar esta ventana; el proceso sigue.» + con `reintentando`: «Hubo un problema al procesar; se está reintentando.»
- Terminado: «Listo: se crearon {creados} impuestos pendientes en trámites de este año. {bloqueados} no se crearon porque el
  vehículo ya tiene el impuesto del año solicitado o pagado. {revisados−creados−bloqueados−fallidos} no cumplían las
  condiciones de arranque. {fallidos} no se pudieron procesar.» (partes en 0 se omiten)
- Cancelado: «Se detuvo el arranque de impuestos porque la configuración volvió a autogestionado. Lo que alcanzó a crearse
  se retiró en ese cambio.»
- Retiro: el copy de la sección anterior. SOAT: «impuestos» → «SOAT».

## Tests P1 (actualizado)

**B1:** `flito-sync.reconciliar-por-modalidad.test.ts` (encola con `anio`; lote de 200 con cursor y `terminado` <200; un
trámite que falla suma `fallidos` y sigue; lote que falla suma `intentos` + backoff, uno bueno los reinicia; `cancelado`
no se procesa; `modalidadVigente` recibe `tx`; `conceptos`) · nuevo `__tests__/db/flito-sync.reconciliar-por-modalidad.pg.test.ts`
(SKIP LOCKED: dos procesadores no toman el mismo trabajo; tras rollback retoma del cursor; único activo) ·
`flito-sync.retirar-pendientes-autogestion.pg.test.ts` (lo anterior + cancela el trabajo y borra lo que creó) ·
`flito-parametrizacion.routes.test.ts` (forma `retiros`/`arranques`; GET 400 sin/ambos parámetros, 403 por ámbito, 200).
P6: migración nueva dos veces sobre la BD local. `build:api` (8 GB), `contrato:generar`, `check:contrato-rutas`.

**B2:** `typecheck -w apps/web`; `flito-parametrizacion-reconciliacion.spec.ts` (retiro inmediato; en curso → sondeo →
terminado; reabrir muestra el en curso; cancelado; reintentando); `flito-tramites-autogestion-organismo.spec.ts` como antes.

**Mutantes QA (≤3):** quitar `estado_anterior IS NOT NULL`; cursor que no avanza en el mismo UPDATE que los contadores;
quitar el candado compartido de `resolverImpuesto`.

**Gates:** db-review-agent **SÍ** (tabla + migración); security-agent **SÍ**, diff-scoped (GET nueva + worker).
