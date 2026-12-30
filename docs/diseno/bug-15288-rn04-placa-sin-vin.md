# Diseño slim — Bug #15288 · RN-04: trámite sin VIN (DRF-22)

Módulo `flito-sync` (FLIT 1 y FLIT 2). Work item: Bug #15288 (`FLIT - SOPORTE`). **Sin migración, sin rutas nuevas, sin dependencias, sin shared-types, sin canal SOAT-sin-trámite (renovación).** Recuperación de saltados: **fuera de este diff** (ops post-deploy PDN: rebobinar cursor FLIT 2 + marca sync FLIT 1).

## Patrón reutilizado

- `upsertVehiculo` en `apps/api/src/modules/flito-sync/flito-sync.service.ts` (único alta/update de `vehicles` del sync; FLIT 1 y FLIT 2 ya lo comparten).
- Convención tres estados de `campoFlit` / `setVehiculoDesdeFlit` (vacío no borra placa ni VIN conocido).
- Arranque partido por `ConceptosArranque` (`soat` / `impuesto`) ya usado en reconciliar-por-modalidad.
- `vehicles.vin` unique **nullable** (`apps/api/src/db/schema/flota.ts`): Postgres permite varios `NULL`; **no** varios `''`.
- `flito_tramites.vehiculo_id` NOT NULL (`schema/tramites.ts`): todo trámite nace con fila en `vehicles`.

## Contrato delta

### RN-04 (enmendar cabecera de `flit2-lectura.service.ts` ~L17)

Hoy: *«un trámite NUEVO sin vehículo o sin VIN no se guarda»*.

Propuesta:

> **RN-04 Vehículo:** un trámite NUEVO se guarda siempre. VIN deja de ser compuerta. Si el ítem trae bloque `vehiculo`, se hace upsert (VIN, si no placa, si no alta con `vin` NULL). Si no trae bloque, o trae bloque sin placa ni VIN, se crea igual una fila `vehicles` con `vin` NULL (y placa NULL si falta) para satisfacer `vehiculo_id` NOT NULL. Un trámite EXISTENTE sin bloque conserva el vehículo ya ligado. Una placa que llega null no borra la conocida. Un VIN que llega vacío/inválido no borra el conocido ni se persiste como `''`. Anulado/Abortado/Borrador se persisten (el muerto operativo lo resuelve Épica #14707 tras el alta, no este skip).

El contador `sinVehiculo` (RN-08) **deja de incrementarse** en este camino: el skip desaparece. La clave y la ecuación RN-08 se conservan (quedará 0). No retirar el campo del resultado.

### `aVehiculo` (`flit2-sync-http.adapter.ts`)

Hoy: `if (!v || !vin) return null` (VIN vacío, blanco o >17 tiran el vehículo entero → `aplicarItem` cuenta `sinVehiculo` y avanza el cursor).

Delta:

- `!v` → `null` (no hay bloque). El alta stub la hace `aplicarItem`, no el adaptador.
- Con bloque: devolver `VehiculoFlit2` aunque `vin` sea null/vacío/>17. VIN inválido o demasiado largo → `vin: null` (mismo `acotado`; el warn ya lleva `idFlit2` + `campo` + `longitud`, **sin valor**).
- `VehiculoFlit2.vin: string` → `string | null`.

### `upsertVehiculo` (paridad FLIT 1 y FLIT 2)

Normalizar **nunca** `vin = ''`: vacío/blanco → `null` (FLIT 1 hoy hace `vin: s(it.Vin) ?? ''` y colapsa todos los sin VIN en **una** fila por `eq(vehicles.vin, '')`).

Resolución, en orden:

1. Si hay VIN: `eq(vehicles.vin, vin)`.
2. Si no hay match y hay placa: `eq(vehicles.plate, placa)`, preferir fila con `vin IS NULL`, luego `id` asc, `limit 1`.
3. Si no hay match: `INSERT` con `vin: null` si falta (también si falta placa).

Fusión (punto 2 con VIN entrante y fila hallada por placa con `vin IS NULL`): `SET vin` en esa fila. Si la fila de esa placa **ya tiene otro VIN**, no reutilizar → `INSERT` (placa reciclada). VIN incoming null **no** limpia un VIN guardado (`setVehiculoDesdeFlit` hoy no escribe `vin`; hay que escribir VIN **solo** en la fusión null→valor, dentro de `upsertVehiculo`).

`soloAlta` (Bug #13585): misma resolución; si existe, devolver id sin UPDATE.

**No** buscar por `vin IS NULL` como llave: cada trámite sin placa ni VIN nace con su propia fila.

### Arranque SOAT vs impuesto

Hoy un solo corte tira los dos:

- FLIT 2 `aplicarItem` ~424: `if (!vin) return`.
- `arrancarTramiteGuardado` L53: `if (!vehiculo?.vin) return`.
- FLIT 1 `sincronizarUno` ~243 llama `arrancarSoatEImpuesto` con `tf.vin` posiblemente `''` (SOAT nacería con vin vacío; `flito_soat.vin` es NOT NULL).

Delta: partir con `ConceptosArranque` ya existente.

- SOAT: solo si hay VIN no vacío. `flito_soat.vin` sigue NOT NULL. Canal renovación / cliente / masivo: **no se toca**.
- Impuesto: arranca con `vehiculoId` (ya es la llave de `impuestoBloqueantePorVehiculo`); no exige VIN.
- Quien llama:

```
const conceptos = { soat: Boolean(vin), impuesto: true };
await arrancarSoatEImpuesto(tx, { vin: vin ?? '', ... }, destino, r, conceptos);
```

Preferible: `TramiteArranque.vin: string | null` y `resolverSoat` no se invoca sin VIN (`if (conceptos.soat && tf.vin) await resolverSoat`). No insertar SOAT con vin `''`.

`arrancarTramiteGuardado`: quitar el `return` global por falta de VIN; pasar `conceptos.soat: Boolean(vehiculo.vin)`.

## Archivos a crear/modificar

| Archivo | Qué |
|---|---|
| `apps/api/src/modules/flito-sync/flit2-lectura.service.ts` | RN-04; quitar skip `sinVehiculo` del alta; stub si `!it.vehiculo`; `placaConocida` con vin nullable; arranque partido |
| `apps/api/src/modules/flito-sync/flit2-sync-http.adapter.ts` | `aVehiculo` sin exigir VIN |
| `apps/api/src/modules/flito-sync/flit2-sync.port.ts` | `VehiculoFlit2.vin: string \| null` |
| `apps/api/src/modules/flito-sync/flito-sync.service.ts` | `upsertVehiculo` VIN→placa→alta; nunca `''`; fusión VIN; `TramiteArranque.vin` nullable; `resolverSoat` solo con VIN |
| `apps/api/src/modules/flito-sync/flit.port.ts` | `TramiteFlit.vin: string \| null` |
| `apps/api/src/modules/flito-sync/flit-http.adapter.ts` | `vin: s(it.Vin)` (sin `?? ''`) |
| `apps/api/src/modules/flito-sync/arrancar-tramite-guardado.ts` | no cortar impuesto por falta de VIN |
| `apps/api/src/modules/flito-sync/flit2-sync-fake.adapter.ts` | el ítem `vehiculo: null` ya no significa skip; ajustar fixtures de test si el fake se usa para AC5 |
| `apps/api/__tests__/services/flito-sync.flit2-lectura.test.ts` | reescribir AC5 (abajo) |
| `apps/api/__tests__/services/flito-sync.flit2-sync-http.test.ts` | `aVehiculo` sin VIN |
| `apps/api/__tests__/services/flito-sync.arrancar-tramite-guardado.test.ts` | SOAT no / impuesto sí |
| `apps/api/__tests__/services/flito-sync.upsert-vehiculo-placa.test.ts` | **crear** (P1): resolución VIN/placa/stub y no-colapso `''` |

No tocar: `schema/flota.ts`, migraciones, `flito-soat-*` (renovación), `shared-types`, UI, cursor/replay.

## Tests P1 (lista explícita)

Comando:

```
npm test -w apps/api -- \
  src/../__tests__/services/flito-sync.flit2-lectura.test.ts \
  src/../__tests__/services/flito-sync.flit2-sync-http.test.ts \
  src/../__tests__/services/flito-sync.arrancar-tramite-guardado.test.ts \
  src/../__tests__/services/flito-sync.upsert-vehiculo-placa.test.ts
```

(danny confirma el path real de Vitest en `apps/api`; hoy viven en `apps/api/__tests__/services/`.)

Comportamientos a cubrir (sin PII en nombres de test: usar VIN/placa sintéticos de fixture):

1. **FLIT 2 nuevo, bloque con placa y VIN null/vacío/>17** → fila trámite + `vehicles.vin` NULL + cursor avanza + `nuevos=1` + `sinVehiculo=0`.
2. **FLIT 2 nuevo, `vehiculo: null`** → trámite + stub `vehicles` (vin y plate NULL); no skip.
3. **FLIT 2 existente, VIN null** → conserva `vehiculo_id` y placa conocida (TC-26/27 se mantienen en espíritu).
4. **Dos trámites FLIT 1/2 sin VIN y sin placa** → **dos** `vehicles`, no uno (anti-colapso de `''`).
5. **Dos trámites misma placa, sin VIN** → un `vehicles` (placa llave).
6. **Llega VIN después sobre la misma placa (`vin IS NULL`)** → `SET vin` en esa fila, no INSERT.
7. **Misma placa, VIN distinto ya guardado** → INSERT, no pisar.
8. **Anulado/Borrador sin VIN** → se persiste (`escribirTramite` + descarte #14707 intactos).
9. **Arranque Asignado sin VIN** → 0 SOAT, 1 impuesto (si compañía/organismo/principal cumplen).
10. **Arranque con VIN** → SOAT e impuesto como hoy.
11. **`aItemFlit2`**: VIN null/vacío → `vehiculo` no null; `vehiculo: null` del feed → `vehiculo` null (el stub es de `aplicarItem`).

## ADR: no aplica

Extiende `upsertVehiculo` y RN-04 del mismo módulo. Sin tabla/contrato HTTP nuevos. Decisiones de producto cerradas (David 2026-12-30).

## Riesgos

| Riesgo | Mitigación |
|---|---|
| UNIQUE `vin`: varios NULL ok; `''` no | Nunca persistir `''`; `s()` / `campoFlit` → `null` |
| Fusión VIN posterior vs placa reciclada | Solo `SET vin` si la fila hallada por placa tiene `vin IS NULL`; si ya hay otro VIN → INSERT |
| `plate` no es UNIQUE: lookup no determinista | Preferir `vin IS NULL` + `id` asc; carrera de dos altas en la misma página = dos filas (aceptable; no índice nuevo en este Bug) |
| `eq(vehicles.vin, null)` no matchea | No buscar por VIN null; alta stub |
| Logs PII | RN-07: solo `idFlit2`, radicado, contadores, HTTP. `acotado` ya no loguea el valor. Prohibido placa/VIN/nombre en warn de este diff |
| Saltados de PDN no vuelven solos | Fuera de alcance: ops rebobina cursor (RN-03 idempotente). No script, no reset en código |
| SOAT `vin` NOT NULL | No llamar `resolverSoat` sin VIN |
| `placaConocida(vin, …)` con vin null | Si placa viene, usarla; si no, no consultar `eq(vin, null)` |

## Notas operativas

**danny:** un solo bloque backend. Empezar por tipos (`VehiculoFlit2.vin`, `TramiteFlit.vin`) → `aVehiculo` / `aTramite` → `upsertVehiculo` → `aplicarItem` / `sincronizarUno` → `arrancarTramiteGuardado`. Tests P1 arriba; no glob del directorio `flito-sync`. Mutantes: no (los corre `max` B). No PII en asertos de log. No tocar ADO.

**jiwoon:** no aplica (sin UI).

**ops (no este PR):** tras PDN, rebobinar `flito_sync_flit2_lectura` y `ultima_sincronizacion` FLIT 1; no replay por id.
