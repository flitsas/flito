# Diseño slim (delta) — Épica #15021, bloque 2: la ruta del mensajero

- **Estado:** Propuesto. Lo escribe `architecture-agent` el 2026-12-12 sobre la rama `EPICA/15021-davidchica-ruta-mensajero`, que sale del contrato F0 del bloque 1 (`7ce00ac2`).
- **Qué es:** el delta que cierra los huecos de datos **G1–G10** de la spec UX `docs/ux/logistica-ruta-mensajero-15021-slim.md` (§14) contra el diseño principal `docs/diseno/epica-15021-logistica-recogida-del-dia.md` (§5.2, §7.2, §9.2, §12). Este archivo no edita el diseño principal: si los dos difieren, **manda este delta para el bloque 2**, y lo que cambia del §7.2 se dice en cada sección («cambia §7.2»).
- **Módulo:** `flito-logistica` (FLITO, montado en `/api/flito/logistica`). No toca módulos legacy.
- **ADR:** no aplica. Extiende ADR-0062 y el diseño principal sin precedente nuevo. Si `william` pide formalizar «datos de campo en el dispositivo» (§4 y §3: cola con firma y ruta guardada), el ADR lo decide el Líder Técnico.

## 0. Decisiones del bloque 2: cerradas

**Cerradas por el equipo el 2026-12-13, por delegación expresa de David** («entre los agentes tomen decisiones para entregar un desarrollo de calidad, cualquier pregunta la resuelven entre ustedes»). D-UX-1 a D-UX-3 y P1 a P11 quedan con la recomendación de la spec, que es con la que se diseñó este delta. La marca `[PENDIENTE-DAVID <id>]` se conserva solo para ubicar dónde pega cada decisión en el contrato. Las preguntas técnicas del §11 quedan cerradas allí mismo.

| Marca | Recomendación con la que se diseña | Dónde pega en el contrato |
|---|---|---|
| `[PENDIENTE-DAVID D-UX-1]` | Dos botones por documento, sin «marcar todo» | Marcar sigue por ítem; **no** hay endpoint de lote (G1) |
| `[PENDIENTE-DAVID D-UX-2]` | Cierre en una pantalla | Sin impacto: un solo `POST …/cerrar` en las dos opciones |
| `[PENDIENTE-DAVID D-UX-3]` | Sección persistente de conflictos | Sin impacto en el API; la cola guarda conflictos en las dos opciones (§3) |
| `[PENDIENTE-DAVID P1]` | «Recoger licencias» plegado al final | Solo UI (B2b) |
| `[PENDIENTE-DAVID P2]` | Corregir «La recogí» ↔ «No estaba» en los dos sentidos hasta cerrar | Transiciones de marcar (G1) |
| `[PENDIENTE-DAVID P3]` | Firma obligatoria si hay recogidos; sin «Confirmar sin firma» en paradas | `CerrarOtCuerpo.firmante` (G4) |
| `[PENDIENTE-DAVID P4]` | Resoluciones por tipo de novedad | `ResolverNovedadCuerpo` (G5) |
| `[PENDIENTE-DAVID P5]` | Duplicado y sin trámite se llevan a FLIT | Solo copy; sin contrato |
| `[PENDIENTE-DAVID P6]` | Extra a mano solo con `{ placa }` | `ExtraCuerpo` (G2) |
| `[PENDIENTE-DAVID P7]` | Nadie elige a mano el motivo del sistema | Listas de motivos (G3, G6) |
| `[PENDIENTE-DAVID P8]` | Se guarda en el celular la última ruta | §4 |
| `[PENDIENTE-DAVID P9]` | Todo Mi ruta a usted y «licencia» | Solo copy (B2b) y asertos E2E |
| `[PENDIENTE-DAVID P10]` | Las novedades de días anteriores siguen hasta resolverse | `GET …/novedades` (G5) |
| `[PENDIENTE-DAVID P11]` | Avance por OT en «Hoy» | `cerradaEn` y lectura de ítems (G9) |

## 1. Patrón reutilizado

- **Rutas:** el router ya montado `apps/api/src/modules/flito-logistica/flito-logistica-recogida.routes.ts` (`/api/flito/logistica/recogida`), con sus guardas tal cual: lectura `soloSinEnlaceOProveedor()` + `exigirFuncion('logistica.recogida.ver')`; Operaciones `soloSinEnlace()` + `exigirFuncion('logistica.recogida.operar')`; escrituras con `Idempotency-Key` como `POST /envios` (`conIdempotencia`). «Mi ruta» sigue en `flito-logistica.routes.ts:153` (`logistica.ruta.ver`).
- **Servicios:** un archivo por caso de uso, como el bloque 1 (`flito-logistica-recogida.envio.ts`, `.devolucion.ts`, `.acciones.ts`). Errores con `LogisticaError` (`codigo` + ids opacos) en `flito-logistica-recogida.errors.ts`.
- **Tipos:** todo el contrato nuevo vive en `packages/shared-types/src/flito-logistica-recogida.ts`, debajo del bloque 1 (420 líneas hoy), con el mismo estilo `CONST as const` + `type`.
- **Idempotencia:** `flito-logistica.idempotencia.ts` (`buscarIdempotencia` / `guardarIdempotencia`, tabla `flito_logistica_idempotencia`).
- **Cola offline:** `apps/web/src/lib/offlineQueue.ts` (IndexedDB a mano, sin dependencias). Se extiende, no se reemplaza.
- **Sin dependencias nuevas** en API ni en web.

## 2. Huecos G1–G10

Las rutas son relativas a `/api/flito/logistica/recogida` salvo `GET /api/flito/logistica/mi-ruta`. Los tipos van en `packages/shared-types/src/flito-logistica-recogida.ts` salvo que se diga otro archivo. Los tests van junto a los del bloque 1 (misma carpeta que `recogida-envio.test.ts`).

### G1 — `ParadaRutaDto` y `MiRutaDto`

**Tipos** (nuevos; `MiRuta`, `RutaEntrega` y `RutaDocumento` se mudan desde `flito-logistica.consulta.ts:364-371` sin cambiar su forma, y `consulta.ts` los re-exporta como tipo para no romper importaciones):

```ts
export const ESTADOS_ITEM_PARADA = ['esperado', 'recogido', 'no_estaba'] as const;
export type EstadoItemParada = (typeof ESTADOS_ITEM_PARADA)[number];

export const DESTINOS_LOGISTICA = ['cliente', 'flit'] as const;          // G7
export type DestinoLogistica = (typeof DESTINOS_LOGISTICA)[number];

export interface CompaniaParadaDto { id: number; nombre: string; logisticaDestino: DestinoLogistica }

export interface ItemParadaDto {
  itemId: string;
  tramiteId: string;
  tipoDocumento: TipoDocumentoRecogida;
  placa: string;
  compania: CompaniaParadaDto;
  estado: EstadoItemParada;
  origen: 'envio' | 'extra';
  marcadoEn: string | null;
}

export interface ParadaRutaDto {
  otId: string;
  recogida: { id: string; numero: number; enviadaEn: string };
  organismo: { codigo: string; nombre: string };
  estado: 'enviada' | 'iniciada';          // solo lo que deja ver otVisibleEnRuta
  iniciadaEn: string | null;
  mensajero: MensajeroRefDto;              // la UI lo pinta solo a quien opera ajenas (S9)
  documentos: ItemParadaDto[];             // ítems vivos: del envío y extras
  extras: ExtraParadaDto[];                // G2: los cuatro resultados del extra en esta OT
}

export interface MotivoLlegadaRefDto { id: string; nombre: string }   // G3

export interface MiRutaDto {
  generadoEn: string;                      // P8: «su ruta de las …»
  paradas: ParadaRutaDto[];
  entregas: RutaEntrega[];                 // sin cambios (G10)
  motivosLlegada: MotivoLlegadaRefDto[];   // G3
}
```

**De dónde sale.** Una consulta para OT + ítems (§9.2: «paradas en una consulta») y otra para los extras (G2):
- `flito_logistica_recogida_ots` (filtro `otVisibleEnRuta`: su mensajero, o todas las del alcance con `operaAjenas`; estado `enviada` o `iniciada`) ⋈ `flito_logistica_recogidas` (`numero`, `enviada_en`) ⋈ `organismos_transito_config` (nombre) ⋈ `users` (mensajero).
- `flito_logistica_recogida_items` con `estado IN ('esperado','recogido','no_estaba')`: **fuera** `devuelto` (lo devolvió Operaciones) y `reubicado` (lo recogió otro mensajero) ⋈ `flito_tramites` ⋈ `vehicles.plate` ⋈ `clients` (`name`, `logistica_destino`).
- Al usuario de un proveedor, la misma condición de alcance que ya usa `miRuta` para las actas (`condicionActasLogistica`), aplicada al `proveedor_logistica_id` de la OT.
- **Sin propietario, cédula ni contacto** del titular: las paradas no proyectan columnas personales (mismo criterio que el DTO de «Hoy» del bloque 1). Las **entregas** de `MiRutaDto` sí: la dirección de entrega del acta (desde B4, la de la libreta o la ficha de la compañía), que el mensajero necesita para entregar (AC6). Por eso `GET /mi-ruta` registra su lectura con `logPiiAccess`: una fila por respuesta y solo si alguna entrega trae dirección (`flito_logistica_acta`, `read`, `['direccion_entrega']`, motivo `mi-ruta:entregas=<n>`, sin ids ni PII).

**Ruta.** `GET /api/flito/logistica/mi-ruta`, guardas sin cambio (`soloSinEnlaceOProveedor()` + `logistica.ruta.ver`), `Cache-Control: no-store`.

**Marcar** (`POST /items/:itemId/marcar`, `soloSinEnlaceOProveedor()` + `exigirFuncion('logistica.recogida.confirmar')` + `recogidaRutaLimiter` nuevo + `Idempotency-Key`). Cuerpo `MarcarItemCuerpo` del §7.2 sin cambios; responde `ItemParadaDto`. Por ítem: no hay endpoint de lote `[PENDIENTE-DAVID D-UX-1]`.
- Transiciones `[PENDIENTE-DAVID P2]`: `esperado → recogido | no_estaba`, `recogido → no_estaba` y `no_estaba → recogido`, mientras la OT no esté `cerrada`. Marcar lo mismo dos veces es un 200 sin cambios.
- **Marcar solo toca el ítem** (y la primera escritura, que pasa la OT a `iniciada`). El estado del documento cambia **en el cierre**, no al marcar: así «No estaba» vuelve a pendientes en el acto (AC3) y la corrección de P2 no deshace nada en el documento.
- `no_estaba → recogido` sobre un documento que mientras tanto salió en otra OT o se excluyó aplica las reglas del extra (G2: reubicado o «lo físico manda»). Si ya se recogió en otra OT, 409 `DOCUMENTO_YA_RECOGIDO`.
- **Invariante que B2a debe garantizar en el pool del PR 1a:** un documento con ítem `recogido` en una OT `iniciada` **no** es `por_enviar` (cuenta como `en_ot` para «Hoy», el envío y el lote). El §3.5 solo nombra el ítem `esperado` (riesgo R2).
- **Errores (409, cuerpo `ErrorRutaDto`, solo ids):**

```ts
export const CODIGOS_ERROR_RUTA = ['OT_REASIGNADA', 'ITEM_DEVUELTO', 'ITEM_REUBICADO', 'ITEMS_SIN_MARCAR',
  'DOCUMENTO_YA_RECOGIDO', 'FIRMA_REQUERIDA', 'MOTIVO_LLEGADA_INVALIDO',
  'RESOLUCION_NO_PERMITIDA', 'MOTIVO_DE_SISTEMA'] as const;   // + OT_CERRADA y OT_LIBERADA del bloque 1
export type CodigoErrorRuta = (typeof CODIGOS_ERROR_RUTA)[number];
export interface ErrorRutaDto { error: string; codigo: CodigoErrorRuta | CodigoErrorOtRecogida; otId: string; itemId?: string }
```

- **403 contra 409 `OT_REASIGNADA`.** No hay historial de asignaciones (solo el `mensajero_id` vigente). Regla: si quien escribe no es el mensajero de la OT ni opera ajenas, responde 409 `OT_REASIGNADA` cuando pasa R14 para el proveedor de la OT (es un mensajero de ese proveedor), y 403 en cualquier otro caso. Va a `william` (PT5).
- `ITEM_REUBICADO` es nuevo frente al §7.2: un ítem que otro mensajero se llevó como extra. Con `resultado = 'no_estaba'` la UI lo descarta sin tarjeta (es coherente); con `recogido`, tarjeta de conflicto (copy: PT2).

**Test P1:** `recogida-ruta.test.ts` (§9.2), que suma: la forma de `MiRutaDto` (paradas propias, ajenas con `operaAjenas`, sin devueltos ni reubicados, OT reasignada o liberada fuera); las cuatro transiciones de P2; el invariante del pool; 403 frente a 409 `OT_REASIGNADA`; y la regla de idempotencia del §3 (un 409 no se guarda bajo la clave).

### G2 — de dónde venía el documento del extra

**Tipos:**

```ts
export const RESULTADOS_EXTRA = ['enlazado', 'reubicado', 'pendiente_tramite', 'duplicado'] as const;
export type ResultadoExtra = (typeof RESULTADOS_EXTRA)[number];
export type PrevioExtra = 'in_house' | 'por_correo' | 'otra_parada';

export type ExtraCuerpo = { escaneo: EscaneoCuerpo } | { placa: string };   // [PENDIENTE-DAVID P6]

export interface ExtraResultadoDto {
  resultado: ResultadoExtra;
  previo: PrevioExtra | null;      // null = el texto genérico de «enlazado»
  item: ItemParadaDto | null;      // enlazado y reubicado
  novedadId: string | null;
}

export interface ExtraParadaDto {  // lo que relee la parada tras recargar
  resultado: ResultadoExtra;
  previo: PrevioExtra | null;
  placa: string;
  itemId: string | null;
  novedadId: string | null;
  creadoEn: string;
}
```

- `EscaneoCuerpo` es el cuerpo actual de `POST /escanear` (`flito-logistica.routes.ts:298`). Si hoy es un esquema Zod local, F0 lo exporta como tipo, sin cambiar su forma.
- `placa`: Zod `trim().toUpperCase()` y `/^[A-Z0-9]{5,7}$/`. Va en el body (regla 14). Resuelve al documento **licencia** de un trámite aprobado de ese vehículo; la placa física por extra a mano queda fuera mientras la lista de Q1 esté vacía (PT4).

**De dónde sale `previo`.** Se fija en la transacción del extra:
- exclusión viva revertida por «lo físico manda» → su `tipo` (`in_house` o `por_correo`);
- ítem `esperado` en otra OT que pasa a `reubicado` → `otra_parada`.

Para releerlo después, las novedades guardan la referencia (dos columnas nuevas en la `CREATE TABLE` de novedades de la migración de B2a, §6): `exclusion_id` en `recogido_excluido` e `item_relacionado_id` en `extra_reubicado`. `ExtraParadaDto` sale de los ítems `origen = 'extra'` de la OT más las novedades de esa OT con `creado_por_id` = el mensajero.

**Ruta.** `POST /ots/:otId/extras`, guardas del §7.2 sin cambio (`soloSinEnlaceOProveedor()` + `exigirFuncion('logistica.documento.escanear')` + `escanearLimiter` + `Idempotency-Key`). 400 sin escaneo ni placa. Los 409 de G1 aplican igual (`OT_REASIGNADA`, `OT_CERRADA`, `OT_LIBERADA`).

**Test P1:** `recogida-extras.test.ts` (§9.2): los cuatro resultados, `previo` en sus tres valores, «lo físico manda», reubicado con las dos OT bloqueadas `ORDER BY id`, duplicado con `item_relacionado_id` cuando hay recogida anterior, y 400 sin cuerpo válido.

### G3 — motivos para «Pasar por FLIT» en `MiRutaDto`

- **Tipo:** `MiRutaDto.motivosLlegada: MotivoLlegadaRefDto[]` (G1).
- **De dónde:** `flito_logistica_motivos_llegada` activos **y** `clave IS NULL` (sin los del sistema), por `orden`. Función nueva `listarMotivosElegibles()` en `flito-logistica-motivos.service.ts`, junto a `listarMotivosActivos()` `[PENDIENTE-DAVID P7]`.
- Con P7, los selects de «Registrar viaje a FLIT» también usan `listarMotivosElegibles()`: el motivo del sistema no se elige a mano en ningún lado.
- **Ruta:** la de G1, sin guarda nueva.
- **Test P1:** `motivos-sistema.test.ts` (nuevo; también cubre G6).

### G4 — el cierre en cola no debe poder fallar por el destino (cambia §7.2)

**Cambio de contrato.** `CerrarOtCuerpo.lotes` se reemplaza por `cambiosAFlit`: el cliente manda **solo** las compañías que el mensajero pasó a FLIT, y el servidor arma todos los lotes con el defecto **vigente al cerrar**. Sale del §7.2 el 422 «lote con un destino distinto del defecto que no es FLIT».

```ts
export interface CambioAFlitCuerpo { companiaId: number; motivoLlegadaId: string; motivoNota?: string }   // nota: trim, 1–300

export interface CerrarOtCuerpo {
  firmante?: { nombre: string; firma: string };   // sin cédula; [PENDIENTE-DAVID P3]
  cambiosAFlit: CambioAFlitCuerpo[];              // 0–20, sin companiaId repetido
  pendientesComoNoEstaba: boolean;
  lat?: number; lng?: number;                      // S10: opcionales, como «Recoger licencias»
}

export interface LoteCerradoDto {
  companiaId: number; companiaNombre: string;
  destino: DestinoLogistica; destinoDefecto: DestinoLogistica;
  documentos: number;
  trasladoId: string | null;                       // null si el tramo se mueve a B5L (§5)
}

export interface CierreOtDto { otId: string; cerradaEn: string; recogidos: number; noEstaba: number; lotes: LoteCerradoDto[] }
```

**Cómo arma los lotes el servidor**, uno por compañía con al menos un ítem `recogido` en la OT:

| Defecto vigente (`clients.logistica_destino`) | ¿Está en `cambiosAFlit`? | Lote |
|---|---|---|
| `cliente` | no | `destino = 'cliente'`, sin motivo |
| `cliente` | sí | `destino = 'flit'`, con su motivo y nota |
| `flit` | no | `destino = 'flit'`, motivo del sistema `ruta_por_flit` (G6) |
| `flit` | sí | `destino = 'flit'`, con el motivo elegido (el cambio sobra, pero no falla) |

- Una compañía de `cambiosAFlit` sin recogidos en la OT se ignora: puede ser un extra «por revisar» que resultó duplicado.
- Una compañía con recogidos que el mensajero no vio (un extra en cola de compañía desconocida) toma su defecto.
- `motivoLlegadaId` se valida por **existencia y `clave IS NULL`**, no por `activo`: un motivo desactivado mientras el cierre estaba en cola no lo tumba. Inexistente o del sistema → 422 `MOTIVO_LLEGADA_INVALIDO`, que solo produce una petición armada a mano.
- Se cumplen los CHECK del §5.2: `destino = destino_defecto OR destino = 'flit'` y `destino <> 'flit' OR motivo_llegada_id IS NOT NULL`.

**Firma** `[PENDIENTE-DAVID P3]`: obligatoria si al cerrar queda algo que firmar (N1/B3/N10): los recogidos que siguen en el pool sin acta de organismo ni firmante previos, más las LT pendientes de los extras de la OT que aún no tienen firma; si no, 400 `FIRMA_REQUERIDA`. Si no queda nada que firmar (sin recogidos, todos fuera del pool o todos ya firmados en el organismo), se cierra sin firma, y la que llegue se ignora y no se guarda; sin recogidos, tampoco hay lotes (S5). No hay «Cerrar sin firma». `nombre`: `trim`, 3–120, sin dígitos (la regla de la UI, repetida en Zod). `firma`: la validación de hoy, a través de `registrarFirmanteYActasOrganismo` (§9.2): la imagen va al storage (`uploadEntityDocument`), como hoy; lo que se cifra es la cédula, si viene (`protegerDocumento`), y el cierre de OT no la pide.

**`pendientesComoNoEstaba`:** con `false` y algún `esperado`, 409 `ITEMS_SIN_MARCAR`. La UI manda `true` siempre que el mensajero confirmó el diálogo de faltantes, para que un cierre en cola no falle por esto.

**Ruta.** `POST /ots/:otId/cerrar`, guardas del §7.2 sin cambio (`soloSinEnlaceOProveedor()` + `exigirFuncion('logistica.recogida.confirmar')` + `recogidaConfirmarLimiter` + `Idempotency-Key`). Un segundo cierre con otra clave → 409 `OT_CERRADA`; con la misma clave, la réplica del 200.

**Test P1:** `recogida-cierre.test.ts` (nuevo; el §9.2 no listaba test del cierre): las cuatro filas de la tabla, la compañía sin recogidos ignorada, el motivo desactivado que no tumba el cierre, 422 con motivo del sistema, firma obligatoria y S5, `ITEMS_SIN_MARCAR`, `OT_CERRADA` y réplica idempotente. Si N1 está en `develop`, además el enganche del §5 y G10.

### G5 — `NovedadRecogidaDto`

```ts
export const TIPOS_NOVEDAD_RECOGIDA = ['duplicado', 'extra_sin_tramite', 'extra_reubicado', 'recogido_excluido'] as const;
export type TipoNovedadRecogida = (typeof TIPOS_NOVEDAD_RECOGIDA)[number];
export const RESOLUCIONES_NOVEDAD = ['asignado_tramite', 'devuelto', 'descartado', 'sin_accion'] as const;
export type ResolucionNovedad = (typeof RESOLUCIONES_NOVEDAD)[number];

export type ContextoNovedadDto =
  | { tipo: 'recogida_anterior'; fecha: string | null; recogidaNumero: number | null; mensajeroNombre: string | null }  // duplicado
  | { tipo: 'exclusion_revertida'; exclusion: TipoExclusionRecogida; creadaPorNombre: string; creadaEn: string }      // recogido_excluido
  | { tipo: 'ot_origen'; recogidaNumero: number; mensajeroNombre: string };                                            // extra_reubicado

export interface NovedadRecogidaDto {
  id: string;
  tipo: TipoNovedadRecogida;
  creadaEn: string;
  placa: string | null;
  tipoDocumento: TipoDocumentoRecogida | null;
  tramite: { id: string; numero: string; tipo: string } | null;   // null en «sin trámite»
  compania: { id: number; nombre: string } | null;
  organismo: { codigo: string; nombre: string };
  recogida: { id: string; numero: number; enviadaEn: string };
  mensajero: MensajeroRefDto;                                      // quien la generó
  contexto: ContextoNovedadDto | null;                             // null en extra_sin_tramite
}

export interface ResolverNovedadCuerpo { resolucion: 'sin_accion' | 'descartado' | 'devuelto'; nota?: string }  // nota: trim, 1–300
```

**De dónde sale:** `flito_logistica_recogida_novedades` ⋈ OT ⋈ recogida ⋈ organismo ⋈ `users` (`creado_por_id`) ⋈ documento → `flito_tramites` (`id_flit`, tipo) → `clients` → `vehicles.plate`. El contexto:
- `duplicado`: por `item_relacionado_id` (el ítem `recogido` anterior: su `marcado_en`, su recogida y su mensajero). Si el documento se recogió por el flujo viejo («Recoger licencias», sin ítem), `recogidaNumero` y `mensajeroNombre` van en `null`, y `fecha` sale de la fecha de recogida que ya guarde el documento (columna a confirmar por `danny`) o `null`.
- `recogido_excluido`: por `exclusion_id` (tipo, `creado_por_id` → nombre, `creado_en`).
- `extra_reubicado`: por `item_relacionado_id` (el ítem que quedó `reubicado`: su OT, su recogida y su mensajero).

**Rutas:**
- `GET /novedades` (§7.2): `soloSinEnlaceOProveedor()` + `exigirFuncion('logistica.recogida.ver')`. **Todas las abiertas** (`resuelta_en IS NULL`), sin filtro de fecha, la más vieja primero `[PENDIENTE-DAVID P10]`, por el índice parcial nuevo (§6). Al proveedor, solo las de OT de su proveedor.
- `POST /novedades/:id/resolver` (§7.2): `soloSinEnlace()` + `exigirFuncion('logistica.recogida.operar')`. Bloquea la novedad `FOR UPDATE`; 409 si ya está resuelta. Resoluciones permitidas por tipo `[PENDIENTE-DAVID P4]`; fuera de ellas, 422 `RESOLUCION_NO_PERMITIDA`:

| Tipo | Manual | Automática |
|---|---|---|
| `duplicado` | `sin_accion`, `descartado`, `devuelto` | — |
| `recogido_excluido`, `extra_reubicado` | `sin_accion` | — |
| `extra_sin_tramite` | ninguna | `asignado_tramite` o `devuelto`, en la misma transacción de «Asignar trámite» / «Devolver» de «LT pendientes» |

- Las resoluciones solo registran: no mueven documentos ni crean tramos. `nota` va a `nota_resolucion` (columna nueva: el §5.2 la omitió y el §7.2 la pide).
- El cierre automático de `extra_sin_tramite` engancha en el servicio de «LT pendientes» (por nombre, `flito-logistica.pendientes.ts`; `danny` confirma la función).

**Test P1:** `recogida-novedades.test.ts` (nuevo): la forma con sus tres contextos, el orden y las de días anteriores (P10), el alcance del proveedor, la matriz de resoluciones (422), el 409 de ya resuelta y el cierre automático al asignar trámite.

### G6 — motivo del sistema en «Motivos de llegada»

- **Tipo:** el DTO de motivos que hoy arma `motivoLlegadaDto()` (`flito-logistica-motivos.service.ts:23`, `{ id, nombre, activo, orden }`) gana `esSistema: boolean`. Es un objeto local del servicio, no de shared-types: B2b actualiza el tipo local que use `TabMotivosLlegada.tsx`.
- **De dónde:** ya lo crea N1 (PR #957, migración 0363): `flito_logistica_motivos_llegada.clave varchar(30) NULL`, el único parcial `uq_flito_log_motivos_llegada_clave` y las semillas `ruta_por_flit` («Ruta por FLIT») y `correo_externo` («Llega por correo / externo»). B2a no las crea: toma el id con `idMotivoLlegadaDelSistema(tx, 'ruta_por_flit')` de `flito-logistica-motivos.service.ts`. `esSistema = clave IS NOT NULL`. La `clave` no viaja en el DTO; N1 no agrega `esSistema` al DTO, así que eso sí es de B2a.
- **Reglas** (§9.2): ya están en N1. `actualizarMotivoLlegada` y `cambiarEstadoMotivoLlegada` responden 409 con `codigo: 'MOTIVO_LLEGADA_DEL_SISTEMA'` (`MotivoLlegadaDelSistemaError`) sobre un motivo con `clave`. B2a no las reimplementa, y la UI de B2b usa ese código. La lista del catálogo (`listarMotivos`) lo sigue mostrando, al final.
- **Rutas:** las de `flito-logistica-motivos.routes.ts`, guardas sin cambio.
- **Test P1:** `motivos-sistema.test.ts` (nuevo): `esSistema` y `listarMotivosElegibles()` sin el del sistema (G3); el 409 al renombrar y al desactivar, solo si los tests de N1 no lo cubren ya.

### G7 — `logisticaDestino` de la compañía

- **Tipo:** `DestinoLogistica` (G1). El DTO de la compañía en parametrización, el mismo por donde ya viajan los campos de logística de la compañía, gana `logisticaDestino: DestinoLogistica` en lectura y escritura (Zod `z.enum(DESTINOS_LOGISTICA)`).
- **De dónde:** `clients.logistica_destino varchar(10) NOT NULL DEFAULT 'flit'` con CHECK `IN ('cliente','flit')` (Q2: las existentes quedan en `flit`), en la migración de B2a (§6). N1 no la crea.
- **Ruta y guarda:** las de `apps/api/src/modules/flito-parametrizacion/flito-parametrizacion.routes.ts` + `apps/api/src/modules/clients/clients.pii.ts` (§9.2), sin guarda nueva.
- **S8:** aplica a las OT que se cierren desde ese momento, porque el cierre lee el defecto vigente (G4).
- **Test P1:** `parametrizacion-logistica-destino.test.ts` (nuevo): lee el defecto `flit`, escribe `cliente` y responde 400 con un valor fuera del enum.

### G8 — conflictos de la cola offline

Solo web (B2b), más una regla del API (B2a). El diseño completo está en el §3.
- **Tipo:** `ConflictoCampo`, local de `apps/web/src/lib/offlineQueue.ts`. No va a shared-types: el API no lo ve.
- **API (B2a):** las tres escrituras del mensajero solo guardan bajo la `Idempotency-Key` las respuestas **2xx**. Así, «Reintentar» con la misma clave vuelve a ejecutar.
- **Test P1:** `recogida-ruta.test.ts` (G1). La web la cubre `flito-ruta-recogida.spec.ts` con `context.setOffline()`.

### G9 — avance de la OT en «Hoy» `[PENDIENTE-DAVID P11]`

- **`OtRecogidaDto.cerradaEn: string | null`** (nuevo campo; sale de `flito_logistica_recogida_ots.cerrada_en`, que ya existe en el bloque 1). Los chips del §5.3 de la spec salen de `estado`, `iniciadaEn`, `cifras` (`CifrasOtDto`: `esperados`, `recogidos`, `noEstaba`, `devueltos`) y `cerradaEn`. El campo lo llena el archivo del PR 1a que compone `OtRecogidaDto` para `GET /hoy`; `danny` confirma su ruta al rebasear.
- **Hueco que la spec no vio:** «Ver documentos» pide el estado de **cada** documento («Recogido», «No estaba», «Por marcar», «Agregado por el mensajero»). El contrato del bloque 1 no lo trae: en «Hoy», `en_ot` es solo el ítem `esperado`, y lo recogido sale del pool. Por eso P11 **sí** pide un contrato nuevo, de lectura y pequeño:

```ts
export interface ItemOtDto {
  itemId: string; tramiteId: string; tipoDocumento: TipoDocumentoRecogida;
  placa: string; companiaNombre: string;
  estado: EstadoItemParada;          // vivos: esperado | recogido | no_estaba
  origen: 'envio' | 'extra';
  marcadoEn: string | null;
}
```

- **Ruta:** `GET /ots/:otId/items` → `ItemOtDto[]`, con `soloSinEnlaceOProveedor()` + `exigirFuncion('logistica.recogida.ver')`. Solo un uuid en el path; al proveedor, solo OT de su proveedor (404 si no es suya).
- **Alternativa si David no quiere la lectura nueva:** «Ver documentos» de una OT `iniciada` o `cerrada` muestra solo los chips, sin estado por documento.
- **Test P1:** `recogida-avance-ot.test.ts` (nuevo): `cerradaEn` en `GET /hoy` y la lectura de ítems, con alcance de proveedor.

### G10 — entregas tras el cierre

- **Verificado en el código:** `miRuta` (`flito-logistica.consulta.ts:378-409`) lista como entregas las actas `despachada` con `punto <> 'organismo'` y `mensajero_id` = el usuario (todas, con `operaAjenas`).
- **Conclusión:** los lotes cerrados aparecen en «Entregas» **sin tocar `miRuta`** si, y solo si, `crearTramo(…, evento: cierre_ot)` deja el acta del tramo en `despachada`, con `punto` = destino del lote, `mensajero_id` = el mensajero de la OT y `traslado_id` = el tramo. Ese es el contrato que este bloque le pide a N1 (§5).
- **Sin N1** (el tramo se mueve a B5L): el cierre no crea tramos, los lotes quedan con `traslado_id = NULL` y **S12 no se cumple en B2**. Las actas de organismo que deja `registrarFirmanteYActasOrganismo` siguen el camino de hoy («Mis recogidas» → «Registrar viaje»), si esa función las deja igual que `confirmarRecogida`; `danny` lo verifica (PT3).
- **N+1 preexistente** en el bucle de entregas de `miRuta` (una consulta por acta): va como Nota; no se corrige aquí.
- **Test P1:** `recogida-cierre.test.ts`, solo con N1. Comprueba que, tras el cierre, `GET /mi-ruta` trae el lote en `entregas` con su `trasladoId` y su `destino`.

## 3. G8 en detalle — `offlineQueue.ts` con conflictos

**Lo que hay hoy** (`apps/web/src/lib/offlineQueue.ts`, 111 líneas):
- BD `flito-offline` v1, con un almacén `campo-pending` (`keyPath: 'key'`).
- `submitCampo` genera la clave con `crypto.randomUUID()`. Con señal la manda: un error HTTP se propaga; un error de red, la encola.
- `flushQueue` borra **cualquier** error HTTP (línea 79): el 409, pero también el 401, el 429 y el 5xx. Ahí se pierden marcas por un token vencido o un servidor caído.
- La cola no sabe de quién es cada operación: el reenvío usa el token de quien esté en sesión al recuperar la señal.

**Cambios (B2b):**

1. **BD v2.** `indexedDB.open('flito-offline', 2)`. `onupgradeneeded` crea los almacenes que falten y conserva las operaciones de la v1:
   - `campo-pending` (existe);
   - `campo-conflictos` (`keyPath: 'key'`);
   - `ruta-cache` (`keyPath: 'userId'`, §4).
2. **Operación con dueño y contexto** (compatible con lo que ya hay encolado):

```ts
export interface ContextoCampo {
  accion: 'marcar' | 'extra' | 'cerrar' | 'otro';
  otId?: string; itemId?: string;
  organismoNombre?: string; recogidaNumero?: number;
  placa?: string; resultado?: 'recogido' | 'no_estaba';
}
export interface PendingOp { key: string; path: string; body: unknown; label: string; createdAt: number; userId?: number; contexto?: ContextoCampo }
export interface ConflictoCampo extends PendingOp { status: number; codigo: string | null; detectadoEn: number }
```

   - `submitCampo(path, body, label, contexto?)` añade `contexto` y el `userId` de la sesión. Los llamadores de hoy no cambian.
   - El contexto lleva lo que el copy del §4.9 necesita (organismo, recogida, placa). El error del API solo trae ids, y el copy no debe depender de que la pantalla siga abierta.
3. **Clasificación en `flushQueue`**, en orden de `createdAt` y solo con las operaciones del usuario en sesión:

| Respuesta | Qué hace |
|---|---|
| 2xx | Borra de `campo-pending` |
| 409, 422, 400, 403, 404 | **Mueve** a `campo-conflictos` con la **misma `key`**, el mismo `body`, `status` y `codigo` (de `body.codigo`). Sigue con la siguiente |
| 401 | Se detiene y conserva todo. La UI pide iniciar sesión para enviar N cambios |
| 429, 5xx, error de red | Se detiene y conserva todo; reintenta después |

   Reglas de la cola (así quedó en B2b):
   - **Orden por OT (B1).** Lo nuevo de una OT con algo en cola no sale directo: se encola detrás y se lanza `flushQueue()`. Las escrituras directas de una misma OT salen de a una. El cierre envía antes la cola de su OT (máx. 20 s) y sale directo solo si esa cola quedó vacía; si no, se encola detrás.
   - **Tope por envío (B2).** Cada envío desde la cola tiene un tope de 20 s (`ESPERA_ENVIO_COLA_MS`). Vencido, cuenta como error de red: la cola y sus claves se conservan.
   - **Otra vuelta (N2).** Un `flushQueue()` pedido durante un envío corre una vuelta más al terminar.
   - **Sin contexto de parada (B3).** Un 4xx de una escritura sin contexto de parada (entrega, devolución, «Recoger sin parada») se borra como en la v1, sin pasar a conflictos.
   - **Dueño fijo y purga (B5).** Token y usuario quedan fijos al empezar el envío. La purga sube una generación que cada escritura comprueba al crear su transacción.

4. **La `Idempotency-Key` no se pierde.** El conflicto conserva la `key` original y «Reintentar» la reusa: devuelve el conflicto a `campo-pending` con su `createdAt` y vuelve a enviar. Es seguro porque el API no guarda los 4xx bajo la clave (G8, regla de B2a): un 409 no aplicó nada, y el reintento ejecuta de verdad. **Nunca** se genera una clave nueva para un reintento. Una acción distinta sí lleva clave nueva: «Agregarla a la parada» sobre un `ITEM_DEVUELTO` es un extra `{ placa }` nuevo, y descarta el conflicto.
5. **Un solo envío a la vez.** `flushQueue` guarda una promesa en curso a nivel de módulo: el evento `online`, el botón y la recarga no la duplican. Hoy pueden correr dos a la vez y mandar la misma clave en paralelo (riesgo R3).
6. **API para la UI:**
   - `listaConflictos()` y el hook `useConflictosCampo()`, que agrupa por `otId` (una tarjeta por OT con sus placas, como el §4.9);
   - `reintentarConflictos(otId)`;
   - `descartarConflicto(key)` y `descartarConflictosDeOt(otId)` («Entendido», «No la tengo»);
   - `purgarDatosDeCampo()` (§4).
7. **El camino con señal no cambia:** un 409 inmediato se propaga y lo muestra la pantalla abierta, como hoy. La sección de conflictos es solo para lo que falla **al sincronizar** `[PENDIENTE-DAVID D-UX-3]`.
8. **El cierre en cola con conflicto.** Su `body` lleva `firmante.nombre` y `firmante.firma`. Propuesta (PT1, para `william`):
   - en `OT_REASIGNADA`, el único conflicto que se puede reintentar con éxito, la firma se conserva hasta «Reintentar» con éxito, «Entendido», cerrar sesión o el fin del día (hora de Bogotá), lo primero que ocurra;
   - en cualquier otro conflicto se borra `firmante` del `body` en el mismo `put` que lo mueve.
9. **Firma con extras pendientes** (riesgo R6). Si la parada tiene un extra «por revisar» en cola, la UI pide la firma aunque no vea recogidos: ese extra puede resultar recogido al sincronizar, y entonces el cierre sin firma recibiría 400 `FIRMA_REQUERIDA`. Regla completa (así quedó en B2b): la firma se pide si hay algún recogido, algún extra `pendiente_tramite` (N10) o algún extra «por revisar» en cola (R6). Un 400 `FIRMA_REQUERIDA` muestra el bloque de firma con el foco en «Nombre completo», y se mantiene hasta cerrar.
10. **Logs:** ningún `console.*` con `body`, `contexto` ni firma (hoy no hay; se mantiene).

## 4. P8 — la última ruta en el celular `[PENDIENTE-DAVID P8]`

**Decisión: el *service worker* no cachea nada nuevo.** `apps/web/public/sw.js` (registrado en `main.tsx:20`) sigue sin guardar `/api/`, y B2b no lo toca. La ruta se guarda en la app, en IndexedDB (`flito-offline`, almacén `ruta-cache`), porque:
- la Cache API del *service worker* indexa por URL, no por usuario: en un celular compartido, la ruta de un mensajero se le serviría a otro;
- purgarla al cerrar sesión exigiría un canal de mensajes con el *service worker*;
- IndexedDB por `userId` se purga desde el mismo camino de cierre de sesión que ya borra el token, sin piezas nuevas.

**Qué se guarda:** `{ userId, diaBogota: 'AAAA-MM-DD', guardadaEn, dto }`, donde `dto` = `MiRutaDto` **sin `entregas`** (es decir, `generadoEn`, `paradas` y `motivosLlegada`).
- Las entregas llevan `direccionEntrega` y `contactoNombre`, que es el nombre de una persona.
- P8 resuelve al mensajero que recarga dentro de un organismo sin señal: lo que necesita son las paradas. Sin señal, «Entregas» dice que se ven con señal (copy de `adiris`, PT2).

**Cuándo se escribe:** tras cada 200 de `GET /mi-ruta` en `FlitoRuta.tsx`, y **solo si quien la ve no opera ajenas**. Quien opera ajenas ve las paradas de todos los mensajeros, y eso no se deja en su equipo.

**Cuándo se lee:** solo si la lectura falla por red (nunca ante un 4xx), el `userId` coincide con la sesión y `diaBogota` es hoy. La pantalla avisa que es la ruta guardada, con su hora (`generadoEn`).

**Caducidad y purga:**

| Evento | `ruta-cache` | `campo-pending` y `campo-conflictos` |
|---|---|---|
| Cambio de día (hora de Bogotá) | Se borra al leer | No cambian |
| 401 | Se borra | Se conservan: son del mismo usuario y se envían cuando vuelva a entrar |
| Cierre de sesión explícito | Se borra | Se borran (con firma). Si hay pendientes, la UI lo advierte antes (PT6) |
| Entra otro usuario | Se borra (el `userId` no coincide) | No se envían las del otro usuario. Se purgan en su cierre de sesión |

- **Enganche de la purga:** `purgarDatosDeCampo()`, llamado desde el cierre de sesión de `apps/web/src/lib/api.ts` (hoy `localStorage.removeItem('token')` en la línea 87).
- `jiwoon` distingue ahí el cierre de sesión explícito del 401, porque cada uno purga distinto. Si la línea 87 es el manejador del 401, el enganche del cierre de sesión va en la función de logout.
- **PII en el dispositivo (para `william`):** placas (cuasi-PII), nombres de compañías, organismos y el nombre del propio mensajero. Ni propietario, ni cédula, ni contacto. La firma solo vive en la cola (§3).

## 5. RE-CORTE — el evento `cierre_ot` → tramo

**Regla de corte.** El tramo del cierre va en **B2a** si el bloque N1 (el núcleo de tramos, que hace otra sesión) ya está en `develop` cuando B2a arranque. Si no, se mueve a **B5L**, y B2a deja el punto de enganche vacío y documentado.
- Hoy, en este worktree (`7ce00ac2`), no existen `flito-logistica-traslados.nucleo.ts` ni `crearTramo`.
- El chequeo se repite al arrancar B2a, contra `develop`: `git show origin/develop:apps/api/src/modules/flito-logistica/flito-logistica-traslados.nucleo.ts | grep -n 'export async function crearTramo'`.
- **Estado al 2026-12-13:** N1 está en el PR #957 (rama `EPICA/15021-davidchica-tramos-precio-cobro`, `32417ee9`) con el contrato de abajo ya implementado, y se espera en `develop` antes del F0 de B2a. Si el chequeo lo confirma, el tramo va en B2a y PT3 no aplica.

**Punto de enganche: `cerrarOt(...)` en `flito-logistica-recogida.cierre.ts`.** Todo ocurre en **una sola transacción**, sin el candado del pool (como toda escritura del mensajero, §7.2), y bloquea en este orden:
1. La OT, `FOR UPDATE`. Verifica `otVisibleEnRuta` y los 409 de G1. Con la OT en `enviada`, es la primera escritura: pasa a `iniciada`.
2. Los ítems de la OT, `ORDER BY id FOR UPDATE`. Con `pendientesComoNoEstaba = true`, los `esperado` pasan a `no_estaba`.
3. Los documentos de los ítems `recogido`, `ORDER BY id FOR UPDATE`.
4. Las compañías, `FOR SHARE`, para leer `logistica_destino` vigente. Arma los lotes (G4) y los inserta en `flito_logistica_recogida_lotes`.
5. `registrarFirmanteYActasOrganismo(tx, …)`, extraída de `flito-logistica.recogida.ts` (§9.2): un firmante, sin cédula, y las actas de organismo por compañía. La OT recibe `firmante_id`.
6. **Enganche (solo con N1):** por cada lote, `crearTramo(tx, …)`, y después `UPDATE …lotes SET traslado_id = <tramo>`. Los parámetros:
   - `companiaId` del lote, `origen: 'organismo'`, `destino` del lote, `medio: 'mensajero'`;
   - `compania`: la leída en el paso 4 (`FOR SHARE`), y `direccion: compania.direccion`, igual que `registrarTraslado`;
   - `proveedorLogisticaId`: el proveedor de la OT (R8);
   - `documentos`: los recogidos de esa compañía;
   - `mensajeroId`: el de la OT;
   - `evento: { origen: 'cierre_ot', ref: otId }`. El único `uq_flito_log_traslados_evento` es por evento, compañía y destino, así que una OT con varios lotes crea un tramo por lote, y un reintento devuelve el que ya existe (`creado: false`);
   - `motivos`: el motivo y la nota del lote si va a FLIT; el del sistema sale de `idMotivoLlegadaDelSistema(tx, 'ruta_por_flit')`;
   - `estadoInicial: 'en_ruta'`.
7. La OT pasa a `cerrada` (`cerrada_en`, `cerrada_por_id`). Después vienen la bitácora (un evento por ítem marcado en el cierre y el evento de cierre) y un solo `audit()` con conteos e ids.
8. Commit. Los avisos del bloque 5 van después del commit.

**Lo que este bloque le pedía a `crearTramo` con `cierre_ot`: N1 ya lo cumple** (verificado contra `32417ee9`, cabecera y `CrearTramoInput` de `flito-logistica-traslados.nucleo.ts`):
- no toma el candado del pool ni bloquea la OT; los documentos los bloquea solo con sus UPDATE, en orden de id. Los candados los toma el llamador, en el orden de los pasos 1 a 4;
- con `estadoInicial: 'en_ruta'` el acta nace `DESPACHADA` (`ESTADO_ACTA_INICIAL`) y los documentos `despachado`, con `punto` = destino del lote y el `mensajeroId` que se le pasa (G10);
- **no lanza** por tarifa: fuera del camino `manual`, la línea que cobra queda `sin_tarifa` (Q5, ADR-0062 (d));
- **no lanza** `LT_DE_OTRO_PROVEEDOR`: con `proveedorLogisticaId` estampa ese proveedor y no lo valida contra el vigente (R8);
- no corre R14 (`exigirMensajeroAsignable`): el mensajero ya se validó en el envío;
- genera el PDF del acta después del commit, como siempre.
Si algo de esto lanzara, el cierre en cola fallaría y se perdería la firma tomada en el organismo. El test P1 del cierre lo comprueba con N1 en `develop`.

**Sin N1 (B5L):**
- El paso 6 no existe y `LoteCerradoDto.trasladoId` va en `null`.
- B5L agrega el paso 6 en el mismo lugar.
- B5L decide también qué hace con los lotes cerrados entre B2 y B5L (`traslado_id IS NULL`). Recomendación: no hacer backfill automático, porque esos viajes se habrán registrado a mano por «Mis recogidas» (PT3).

## 6. Migración `NNNN_flito_logistica_ruta_mensajero.sql` (B2a, F0)

Es la del §9.2. **No hay número reservado:** el hilo S1 lo asigna al integrar, en el orden en que los PRs entran a `develop`, porque el runner aplica las pendientes en orden alfabético (`apps/api/src/db/migrations/README.md`). Al integrar quedó como **0367**: B4-API tomó la 0365 y la 0366. Es idempotente (`IF NOT EXISTS`, constraints en `DO $$ … pg_constraint …`, CHECK `NOT VALID` + `VALIDATE` sobre `clients`). P6: ese SQL, dos veces, sobre la BD local ya migrada.

**Igual que el §5.2:**
- la tabla `flito_logistica_recogida_lotes`;
- `clients.logistica_destino` (G7).

La `clave` de motivos, su único parcial y las semillas `ruta_por_flit` y `correo_externo` ya las crea N1 en la 0363 (G6). Esta migración no las toca.

**Delta frente al §5.2:**
- **Lotes:** la FK solo SQL `traslado_id → flito_logistica_traslados(id)` va ya en esta migración, porque la tabla de traslados existe desde antes de N1. Se agrega el único `uq_flito_log_rec_lotes_traslado (traslado_id) WHERE traslado_id IS NOT NULL`.
- **`flito_logistica_recogida_novedades`** gana, dentro de su `CREATE TABLE` (la tabla es nueva, no hay `ALTER`):
  - `exclusion_id uuid NULL → flito_logistica_recogida_exclusiones` (G2, G5), con CHECK `tipo <> 'recogido_excluido' OR exclusion_id IS NOT NULL`;
  - `item_relacionado_id uuid NULL → flito_logistica_recogida_items` (G2, G5), con CHECK `tipo <> 'extra_reubicado' OR item_relacionado_id IS NOT NULL`. En `duplicado` es opcional;
  - `nota_resolucion varchar(300) NULL` (G5);
  - índices `idx_flito_log_rec_novedades_abiertas (creado_en) WHERE resuelta_en IS NULL` (P10) e `idx_flito_log_rec_novedades_ot (recogida_ot_id)`.
- **G9:** no hay columna nueva. `cerrada_en` ya existe (bloque 1, 0359).

**Schema Drizzle:**
- `apps/api/src/db/schema/flito-logistica-recogida.ts`: lotes y novedades, con las columnas nuevas;
- `apps/api/src/db/schema/nucleo.ts`: `logisticaDestino`.

La `clave` de `flito-logistica-traslados.ts` ya la agrega N1.

Revisa `albert`.

## 7. Contrato delta frente al §7.2 (resumen)

| Ruta | Cambio |
|---|---|
| `GET /api/flito/logistica/mi-ruta` | `MiRutaDto` = `{ generadoEn, paradas, entregas, motivosLlegada }` (G1, G3). `no-store` |
| `POST /items/:itemId/marcar` | Transiciones de P2. 409 nuevos: `OT_REASIGNADA` (con la regla 403/409), `ITEM_DEVUELTO`, `ITEM_REUBICADO`, `DOCUMENTO_YA_RECOGIDO`. Limitador nuevo `recogidaRutaLimiter` |
| `POST /ots/:otId/extras` | `ExtraResultadoDto` gana `previo` y `item` pasa a `ItemParadaDto \| null` (G2) |
| `POST /ots/:otId/cerrar` | `lotes` → `cambiosAFlit`. Sale el 422 de destino; entran 400 `FIRMA_REQUERIDA` y 422 `MOTIVO_LLEGADA_INVALIDO`. Responde `CierreOtDto` con `lotes[].trasladoId` (G4) |
| `GET /novedades` | Todas las abiertas, la más vieja primero; DTO con `contexto` (G5) |
| `POST /novedades/:id/resolver` | Matriz por tipo, 422 `RESOLUCION_NO_PERMITIDA`, `nota` → `nota_resolucion` (G5) |
| `GET /ots/:otId/items` | **Nueva** (G9): `ItemOtDto[]`, guardas de lectura |
| `GET /hoy` | `OtRecogidaDto.cerradaEn` (G9) |
| Motivos de llegada | `esSistema` y 409 `MOTIVO_DE_SISTEMA` (G6) |
| Compañía en parametrización | `logisticaDestino` (G7) |
| Las tres escrituras del mensajero | Guardan solo 2xx bajo `Idempotency-Key`, con candado consultivo por clave (G8, R3) |

## 8. Partición en dos PR

**Orden:**
1. **B2a F0**, contract-first y en serie, sobre este worktree (`7ce00ac2`).
2. **B2a servicios**, solo rebasados sobre `develop` con el PR 1a ya integrado (R1).
3. **B2b**, en paralelo a los servicios de B2a, en su propio worktree desde F0, rebasado sobre 1b. Se abre después de B2a, en cadena apilada.

Ningún archivo aparece en los dos PR.

### B2a — API (`danny`)

**F0 (un solo agente, en serie):**
- `apps/api/src/db/migrations/NNNN_flito_logistica_ruta_mensajero.sql` (nuevo, §6; el número se asigna al integrar)
- `apps/api/src/db/schema/flito-logistica-recogida.ts` (lotes y novedades)
- `apps/api/src/db/schema/nucleo.ts` (`logisticaDestino`)
- `packages/shared-types/src/flito-logistica-recogida.ts` (todos los tipos de G1–G9; `MiRuta`, `RutaEntrega` y `RutaDocumento` mudados)
- `apps/api/src/modules/flito-logistica/flito-logistica-recogida.routes.ts` (stubs de marcar, extras, cerrar, novedades, resolver y `GET /ots/:otId/items`; el router ya está montado)
- `contracts/openapi/flito-api.v1.yaml` (regenerado con `npm run contrato:generar`; nunca a mano)

**Servicios:**
- `…/flito-logistica-recogida.ruta.ts` (nuevo): `otVisibleEnRuta` `[CONFIRMA-LIDER]`, paradas, marcar, primera escritura y los 409 de G1
- `…/flito-logistica-recogida.extras.ts` (nuevo): extras, «lo físico manda», reubicado. Exporta `clasificarRecogidaFisica()`, que reusa la corrección `no_estaba → recogido`
- `…/flito-logistica-recogida.cierre.ts` (nuevo): cierre, lotes (G4) y el enganche del §5
- `…/flito-logistica-recogida.novedades.ts` (nuevo): listar, resolver y cierre automático
- `…/flito-logistica-recogida.errors.ts` (llega con 1a): los errores de G1, G4, G5 y G6
- `…/flito-logistica.recogida.ts`: extraer `registrarFirmanteYActasOrganismo(tx, …)` con la cédula opcional
- `…/flito-logistica.escaneo.ts`: adopta `generado`, duplicado y «lo físico manda» (§9.2)
- `…/flito-logistica.consulta.ts`: `miRuta` compone `paradas` y `motivosLlegada`, y re-exporta los tipos mudados
- `…/flito-logistica.routes.ts`: Zod de `/recogidas/confirmar` con `documento` opcional; `no-store` en `/mi-ruta`
- `…/flito-logistica-motivos.service.ts`: `esSistema`, el 409 y `listarMotivosElegibles()`
- `…/flito-logistica.pendientes.ts`: cierre automático de `extra_sin_tramite` (`danny` confirma la función)
- `…/flito-logistica.limitadores.ts`: `recogidaRutaLimiter`, por usuario y holgado para la ráfaga de un reenvío; la cifra, junto a sus vecinos
- Archivos de 1a, rutas a confirmar al rebasear: el compositor de `OtRecogidaDto` (`cerradaEn`) y el predicado `en_ot` de `poolHoy`, si no cumple ya el invariante de R2
- `apps/api/src/modules/flito-parametrizacion/flito-parametrizacion.routes.ts` y `apps/api/src/modules/clients/clients.pii.ts` (G7)
- **Condicionales** (un `grep -n listarMotivosActivos` lo decide): `…/flito-logistica-motivos.routes.ts` y `…/flito-logistica-traslados.service.ts`, si alimentan el select o la validación del viaje manual a FLIT (P7)

`…/` = `apps/api/src/modules/flito-logistica/`. Si hay N1, el núcleo no se edita: solo se llama.

**Tests P1** (lista explícita, nunca el directorio):
- `recogida-ruta.test.ts`
- `recogida-extras.test.ts`
- `recogida-cierre.test.ts` (nuevo)
- `recogida-novedades.test.ts` (nuevo)
- `recogida-avance-ot.test.ts` (nuevo)
- `motivos-sistema.test.ts` (nuevo)
- `parametrizacion-logistica-destino.test.ts` (nuevo)
- `escaneo-adopta-generado.test.ts`
- `recogidas-confirmar-sin-cedula.test.ts`

Más `npm run build -w packages/shared-types` y `build:api` con el heap de 8 GB.

### B2b — UI (`jiwoon`)

**Sin solape con 1b:**
- `apps/web/src/pages/FlitoRuta.tsx` (paradas, entregas, conflictos, ruta guardada; «Recoger licencias» plegado `[PENDIENTE-DAVID P1]`)
- `apps/web/src/components/flito/ruta/`:
  - nuevos: `ListaParadas.tsx`, `ParadaOt.tsx`, `ItemParada.tsx`, `CierreOt.tsx`, `LotesPorDestino.tsx`, `ExtraParada.tsx` (reusa `IngresoManual.tsx` y el escáner) y `ConflictosRuta.tsx` (§4.9 de la spec);
  - existentes: `PasoFirma.tsx` (sin cédula en el cierre de OT) y `recogidaTipos.ts`;
  - solo copy `[PENDIENTE-DAVID P9]`: `IngresoManual.tsx` y `PasoEntrega.tsx`
- `apps/web/src/lib/offlineQueue.ts` (§3 y el almacén del §4)
- `apps/web/src/lib/api.ts` (tipos de `MiRutaDto` desde shared-types; `purgarDatosDeCampo()` en el cierre de sesión)
- `apps/web/src/components/clientes/ServiciosCliente.tsx` («Destino al cerrar la OT», G7)
- `apps/web/src/components/flito/logistica/TabMotivosLlegada.tsx` («Del sistema», G6)
- `apps/web/src/content/ayuda/flito_logistica_ruta.md`
- `apps/web/e2e/tests/flito-ruta-recogida.spec.ts` (nuevo, con `context.setOffline()` para G8 y P8). Más los specs existentes de Mi ruta con asertos de tuteo o «LT», si P9 = sí (`jiwoon` los ubica en `apps/web/e2e/tests/`)
- **No se toca** `apps/web/public/sw.js` (§4)

**Archivos que ya tocó 1b** (riesgo de conflicto al rebasear):

| Archivo | Qué le hace B2b | Riesgo |
|---|---|---|
| `components/flito/logistica/hoy/*`: la tarjeta de «Recogidas enviadas hoy» y «Ver documentos» | Chips del §5.3. «Cambiar mensajero» solo con OT `enviada`. Estado por documento (G9). Aviso «El mensajero empezó…». Sin «Devolver» ni «Liberar» en `iniciada` | **Alto**: mismos componentes recién escritos |
| `components/flito/logistica/hoy/*`: el contenedor de «Hoy» | Monta «Novedades de la ruta» en la posición 3 | **Alto** |
| `components/flito/logistica/hoy/NovedadesRecogida.tsx` y `DialogoResolverNovedad.tsx` | Nuevos, en la carpeta de 1b | Bajo: el archivo no choca, el montaje sí (fila anterior) |
| `lib/recogidaApi.ts` | Añade `listarNovedades`, `resolverNovedad` e `itemsDeOt` | Bajo: aditivo |
| `rotuloEvento.ts` | Rótulos de los eventos nuevos, solo si la línea de tiempo los pinta en B2 (si no, B5) | Bajo: aditivo |
| `pages/FlitoLogistica.tsx`, `consolaLogistica.tsx` | No se tocan, salvo una línea si el contenedor de «Hoy» se monta ahí | Bajo |
| `TabTramites.tsx`, `ModalesConsola.tsx`, `CeldasTramite.tsx`, `components/flit/InlineAlert.tsx`, `lib/recogidaHoy.ts` | No se tocan. `ConflictosRuta` usa `InlineAlert` tal cual | Ninguno |

Fuera de la lista del encargo: `content/ayuda/flito_logistica.md` (novedades y avance por OT) recibe el delta de ayuda de `flit-ayuda-flito`. Es probable que 1b ya lo haya tocado (**riesgo medio**).

## 9. Para `william` — PII en el dispositivo y en el contrato

| Dónde | Qué queda | Hasta cuándo | Mitigación |
|---|---|---|---|
| IndexedDB `campo-pending` | El cierre con `firmante.nombre`, `firmante.firma` y `lat`/`lng`; extras con `{ placa }` o el escaneo (el PDF417 trae datos del titular, como hoy en «Recoger licencias») | Hasta el 2xx | Dueño por `userId`; nunca se reenvía con el token de otro; se purga en el cierre de sesión explícito; ningún `console.*` del `body` |
| IndexedDB `campo-conflictos` | Lo mismo que la operación que falló | Hasta «Entendido» o «Reintentar» con éxito | Firma: solo en `OT_REASIGNADA`, con tope en el fin del día; en los demás conflictos se borra al moverla (PT1). El tope del día se aplica a todos los conflictos del celular, al abrir la BD y al listar (B4) |
| IndexedDB `ruta-cache` (P8) | Placas, compañías, organismos y el nombre del propio mensajero. **Sin entregas**, propietario, cédula ni contacto | El día (hora de Bogotá) | Solo la ruta propia (nunca con `operaAjenas`); se purga con 401, cierre de sesión, cambio de día o de usuario |
| URL | Solo `otId`, `itemId` e id de novedad (uuid) | — | La placa del extra va en el body (regla 14) |
| Errores 409/422 | `codigo`, `otId` e `itemId` | — | Sin placa ni nombres; el copy sale del `contexto` local |
| API | La imagen de la firma va al storage como hoy (`uploadEntityDocument`, vía `registrarFirmanteYActasOrganismo`); lo que se cifra es la cédula, si viene (`protegerDocumento`), y el cierre de OT no la pide; el nombre no admite dígitos | — | Sin cédula en el cierre de OT |

- **`logPiiAccess`:** las paradas de `MiRutaDto`, `NovedadRecogidaDto` e `ItemOtDto` no proyectan columnas personales del titular (la placa no lo es; propietario y cédula no viajan): es el mismo criterio que «Hoy» en el bloque 1. Las **entregas** de `MiRutaDto` sí proyectan una: la dirección de entrega del acta, que desde B4 copia la de la libreta o la de la ficha de la compañía. Como el mensajero la necesita para entregar (AC6), no se oculta: `GET /mi-ruta` registra su lectura (`flito_logistica_acta`, `read`, `['direccion_entrega']`, motivo `mi-ruta:entregas=<n>`, sin ids ni PII), una fila por respuesta y ninguna si ninguna entrega trae dirección. Así quedó tras el gate de `william` sobre B2a.
- **Superficie que dispara el gate** (`william` en B2a y en B2b): rutas nuevas, la firma y el almacenamiento local de PII.

## 10. Riesgos técnicos (no están en la spec)

| # | Riesgo | Mitigación |
|---|---|---|
| R1 | **B2a depende del PR 1a**, que no está en este worktree: `asegurarDocumentos`, el candado del pool, `poolHoy`, `devolverDocumentos`, `flito-logistica-recogida.errors.ts` y el compositor de «Hoy». Esos archivos son de los dos PR | F0 sobre `7ce00ac2`; los servicios, rebasados sobre `develop` con 1a. Los conflictos se esperan en `errors.ts`, en el pool y en el compositor |
| R2 | **Invariante del pool.** Un documento `recogido` en una OT `iniciada` sigue en `generado` hasta el cierre. Si el `en_ot` de 1a solo mira `esperado`, Operaciones puede reenviar un documento que el mensajero ya tiene en la mano | B2a lo verifica y, si falta, ajusta el predicado. Test en `recogida-ruta.test.ts` |
| R3 | **Idempotencia.** (a) Si `conIdempotencia` guarda cualquier status, un 409 bajo la clave haría inútil «Reintentar». (b) Buscar, ejecutar y guardar no es atómico: dos envíos simultáneos con la misma clave ejecutan dos veces (un extra crea dos novedades) | (a) Solo 2xx en estas rutas, con test. (b) `pg_advisory_xact_lock(hashtext(key))` al inicio de la transacción de las tres escrituras del mensajero, y un solo envío a la vez en la web |
| R4 | **Pérdida preexistente en la cola.** 401, 429 y 5xx se borran hoy (`offlineQueue.ts:79`), y el bloque 2 multiplica lo que va en cola | §3, punto 3 |
| R5 | **Cola sin dueño (preexistente).** Con firma en cola, un reenvío con el token de otro usuario le atribuiría la marca | `userId` por operación (§3, punto 2) |
| R6 | **Cierre sin firma y extra en cola** que resulta recogido al sincronizar → 400 | La UI pide la firma si hay extras pendientes (§3, punto 9) |
| R7 | **Destino visto ≠ destino vigente** (G4): el mensajero puede llevar los papeles a donde vio, no a donde dice el sistema | La UI compara `CierreOtDto.lotes[].destino` con lo que mostró y avisa (copy: PT2) |
| R8 | **El cierre choca con `LT_DE_OTRO_PROVEEDOR` o con la tarifa** dentro de `crearTramo` y pierde la firma en cola | Resuelto en N1 (§5): `proveedorLogisticaId` estampa el proveedor de la OT sin validarlo, y sin tarifa la línea queda `sin_tarifa` |
| R9 | **403 frente a 409 `OT_REASIGNADA`**, sin historial de asignaciones | La regla de R14 (G1). Va a `william` (PT5) |
| R10 | **Extra por placa ambiguo:** un vehículo con más de una licencia pendiente (dos trámites aprobados), o la placa física cuando Q1 tenga tipos | Pregunta PT4. Hasta la respuesta, la licencia esperada en otra OT y, si no hay, la de entrada más antigua |
| R11 | **Tope de 800 líneas** por archivo (gate `lint`) | Servicios por caso de uso (§8) |
| R12 | **Contrato OpenAPI:** el CI falla si una ruta no está en `contracts/openapi/flito-api.v1.yaml` | Se regenera en F0 |
| R13 | **P11 no es «sin contrato nuevo»:** el estado por documento de «Ver documentos» pide `GET /ots/:otId/items` | G9; con la alternativa, sin estado por documento |
| R14 | **Sin N1, S12 no se cumple en B2:** los lotes no aparecen en «Entregas» | PT3 |
| R15 | **Número de migración sin reserva** | El hilo S1 lo asigna al integrar, en el orden de merge a `develop` |

## 11. Preguntas técnicas: cerradas el 2026-12-13

Decisiones del equipo, por delegación de David:
- **PT1:** se conserva la firma de un cierre en conflicto `OT_REASIGNADA` hasta «Reintentar» con éxito, «Entendido», el cierre de sesión o el fin del día, lo que llegue primero (tabla del §9). En los demás conflictos se borra al moverla. `william` lo revisa en su gate.
- **PT2:** el copy lo escribe `jiwoon` en B2b, en usted y con «licencia»: una frase con qué pasó y qué hacer, sin el código del error. Lo revisa `flit-code-review`. Textos base:
  - `ITEM_REUBICADO` con «La recogí»: «Otro mensajero registró esta licencia en otra parada. Si usted la tiene, guárdela aparte y avise a Operaciones.»;
  - `DOCUMENTO_YA_RECOGIDO`: «Esta licencia ya salió en otra recogida. Si la tiene en la mano, llévela a FLIT; Operaciones verá la novedad.»;
  - destino cambiado tras un cierre en cola (R7): «Mientras no había señal cambió el destino de esta compañía: ahora va a {destino}.»;
  - «Entregas» sin señal (P8): «Las entregas se ven con señal.»;
  - 401 con cambios en cola: «Su sesión se cerró. Tiene {N} cambios sin enviar: inicie sesión para enviarlos.»;
  - cerrar sesión con pendientes: «Tiene {N} cambios sin enviar. Si cierra sesión, se borran.», con «Cerrar sesión» y «Cancelar».
- **PT3:** no aplica: N1 entra a `develop` antes del F0. Los lotes del cierre crean su tramo en B2a y no hay backfill que decidir.
- **PT4:** el extra por placa toma la licencia esperada en otra OT y, si no hay, la de entrada más antigua; la novedad lo dice. La placa física por extra a mano queda fuera: el extra resuelve a la licencia.
- **PT5:** se acepta el 409 `OT_REASIGNADA` (solo lo ve un mensajero del mismo proveedor, y sin él el caso real del §4.9 queda sin copy). `william` lo revisa en su gate.
- **PT6:** advertir con el conteo y purgar al confirmar.
- **PT7:** sí, «lo físico manda»: la corrección `no_estaba → recogido` sobre un documento que salió en otra OT lo deja en esta parada (reubicado) y crea la novedad, igual que el extra.

Texto original de las preguntas:

- **PT1 (`william`):** ¿se conserva la firma de un cierre en conflicto `OT_REASIGNADA` hasta «Reintentar», «Entendido», el cierre de sesión o el fin del día? Si no, «Reintentar» solo reenvía las marcas, y cerrar exige volver a firmar en el organismo.
- **PT2 (`adiris`, copy):** faltan estos textos:
  - `ITEM_REUBICADO` con «La recogí»;
  - `DOCUMENTO_YA_RECOGIDO`, en la corrección de P2;
  - el aviso de destino cambiado tras un cierre en cola (R7);
  - «Entregas» sin señal (P8);
  - el 401 con N cambios en cola;
  - el aviso al cerrar sesión con pendientes.
- **PT3 (David y el hilo; producto visible y plan; no aplica si N1 entra antes del F0, que es lo esperado):** si N1 no está en `develop` al arrancar B2a, ¿B2 sale con los lotes sin tramo, el viaje registrado a mano por «Mis recogidas» y S12 hasta B5L, o espera a N1? Y en B5L: ¿backfill de los lotes cerrados entretanto? Recomendación: sin backfill.
- **PT4 (David, producto):** un extra por placa con más de una licencia pendiente del mismo vehículo, ¿cuál toma? ¿Y la placa física por extra a mano, cuando Q1 tenga tipos?
- **PT5 (`william`):** el 409 `OT_REASIGNADA` le revela a un mensajero del mismo proveedor que esa OT existe y cambió de manos. ¿Aceptable, frente al 403 genérico que dejaría sin copy el caso real del §4.9?
- **PT6 (David y `adiris`, producto):** cerrar sesión con cambios sin enviar, ¿se bloquea, se advierte y se purga, o se conservan para el mismo usuario? Recomendación: advertir con el conteo y purgar al confirmar, porque la firma no debe quedar en un equipo sin sesión.
- **PT7 (David, parte de P2):** la corrección `no_estaba → recogido` sobre un documento que mientras tanto salió en otra OT, ¿aplica «lo físico manda» (reubicado), como el extra? Se diseñó así `[PENDIENTE-DAVID P2]`.

## 12. Notas operativas

**`danny`:**
- F0 en serie (migración, schema, shared-types, stubs y OpenAPI); después, rebase sobre `develop` con 1a, y los servicios.
- Cada regla que depende de una respuesta pendiente lleva su etiqueta en un comentario, como las del §12 del diseño principal: `[P2]`, `[P3]`, `[P4]`, `[P6]`, `[P7]`, `[P10]`, `[P11]`. Así se ajusta con un grep.
- Orden de bloqueo: el del §5 (OT → ítems → documentos → compañías) y el de los extras (las dos OT `ORDER BY id`). Nunca el candado del pool en una escritura del mensajero.
- Si el código de 1a contradice este delta: `HANDOFF bloqueado` con la pregunta.

**`jiwoon`:**
- B2b en su worktree desde F0, rebasado sobre 1b.
- Los cuatro estados en cada vista, 48 px y 16 px en lo del mensajero, y solo `otId` en las URL.
- P10: un `vite` por worktree, y se cierra antes del HANDOFF.

**`max` (gate B por PR):**
- P1 = la lista del §8.
- Mutantes (≤ 3, con lógica condicional):
  - la fila «defecto `flit` sin cambio → `ruta_por_flit`» de G4;
  - «lo físico manda» en un extra de un excluido (el del diseño principal);
  - «solo 2xx bajo la clave»: si se guarda el 409, debe caer el test del reintento tras devolver la OT.

**`albert`:**
- La migración de B2a: los CHECK por tipo de novedad, los índices parciales, las FK solo SQL y `clients.logistica_destino` con `NOT VALID` + `VALIDATE`. La semilla de motivos ya es de N1.
- P6: el archivo nuevo, dos veces.

## 13. ADR: no aplica

Extiende ADR-0062 y el diseño principal. El único candidato a precedente son los datos de campo en el dispositivo (§3, §4). Si `william` lo pide, se escribe un ADR en `Propuesto` y lo decide el Líder Técnico.
