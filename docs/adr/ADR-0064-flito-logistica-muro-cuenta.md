# ADR-0064 — Muro de la cuenta de logística: Entregado en el pool y «agregar por placa» (Logística FLITO)

- **Estado:** Propuesto. Decisiones de producto cerradas con David el 2026-12-15 (ver «Decisiones cerradas»)
- **Fecha:** 2026-12-14
- **Contexto de trabajo:** Épica #15055, bloque **B2 «Muro de la cuenta»**. Módulo FLITO `flito-logistica`
  (`/api/flito/logistica`), no el legacy. Rama `EPICA/15055-davidchica-muro-cuenta`, apilada sobre B1b (PR #974).
- **Relacionados:** ADR-0062 (recogida del día: `tramiteEnLogisticaSql`, `asegurarDocumentos`, [P-C], depuración P-B,
  [SIN-PROVEEDOR] a). ADR-0063 (catálogo de documentos; B1b elige los documentos al «Mandar a recoger»). HU #10980
  (`flito_excepciones_autogestion`, desbloqueo de la autogestión por trámite) y HU #12546 / #12619
  (`gestionaLogistica`: liquidación y viajes). **No contradice** ninguno aceptado: amplía la «única definición» de
  entrada de ADR-0062 con dos ramas nuevas (estado Entregado y excepción por trámite).

## Decisiones cerradas (David, 2026-12-15)

Mandan sobre lo que el resto del documento deje condicionado o recomiende distinto.

| Tema | Decisión |
|---|---|
| Cobro (Q1) | **Sí se cobra.** Opción 2: «Agregar a la cuenta» crea la excepción de logística en `flito_excepciones_autogestion`. Sin migración |
| Ubicación | **Sexta etapa «Cuenta»** (`/flito/logistica/cuenta`, título «Muro de la cuenta»), después de Historial. Se añade `'cuenta'` a `ETAPAS_LOGISTICA`. El «Mes del proveedor» de B3 irá ahí. Maqueta aprobada |
| Deshacer (Q6) | **«Quitar de la cuenta» en la fila agregada** (`POST /muro/quitar`). Se rechaza si sus documentos ya salieron a recogida |
| Agregables (Q4) | **Logística apagada** y **aprobado antes de habilitar**. **No**: cerrado por depuración ni sin compañía (422, con su motivo) |
| Ya liquidado | **Permitir y avisar** (`avisoLiquidado`): la liquidación sellada no cambia sola; hay que reversarla y volver a liquidar. Solo se avisa si la compañía tiene la logística apagada, porque con ella prendida el cobro no depende del agregado |
| Línea de tiempo (Q7) | Dos hitos leídos de la excepción, sin evento nuevo: `agregado_a_cuenta` y `quitado_de_cuenta`, con fecha y persona |

Supuestos del diseño que se aplican como estaban recomendados (no se preguntaron uno a uno): las excepciones de logística ya
vivas entran a «Hoy» al desplegar y se cuentan en PDN antes de promover (Q2, consecuencia de Q1); placa con varios trámites →
el operador elige (Q3); sin motivo escrito al agregar ni al quitar, con un texto fijo en la auditoría (Q5); hito en la línea de
tiempo del trámite (Q7); solo Operaciones ve el muro (Q8); ventana de 30 días con selector 30/60/90 y páginas de 50 (Q9);
compañía sin proveedor → se agrega con aviso.

## Contexto

El PO pide un **muro** en Logística con los trámites FLIT en **Entregado** y **Aprobado**. Columnas: placa, trámite,
estado, compañía, logística (Prendida/Apagada) y «En la cuenta». «En la cuenta» **se calcula**: «Ya entra» si el trámite
cumple la regla del pool y «No entra» si no, con el motivo. Desde el muro se busca una placa y se **agrega a la cuenta**
aunque la compañía tenga la logística apagada. Entonces la fila queda «Ya entra · agregada». Mensajes: placa vacía →
«Escriba la placa.»; ya entra → «La placa ya está en la cuenta.» (sin duplicar); sin trámite → «No hay un trámite con
esa placa.». La vista tiene los cuatro estados. No se crea un permiso nuevo.

Decisiones ya cerradas con David (plan aprobado): (1) el pool de «Hoy» y el muro incluyen **Entregado + Aprobado**, pero
el escaneo **no** se amplía; (2) «Ya entra» = la regla actual del pool, y el muro muestra el motivo de «No entra»;
(3) el agregado manual entra **dentro** de `tramiteEnLogisticaSql`, en una tabla nueva; (4) permisos
`logistica.recogida.ver` / `.operar`, búsqueda por placa en el body, ruta nueva en el catálogo y en el OpenAPI; (5) agregar
por placa no elige documentos.

### Lo que el código dice y el pedido no

1. **Ya existe la excepción por trámite.** `flito_excepciones_autogestion` (migración 0113, `concepto = 'logistica'`,
   índice único parcial `(tramite_id, concepto) WHERE revocado_en IS NULL`, motivo, quién y cuándo, revocación con motivo)
   significa «FLITO gestiona la logística de **este** trámite aunque su compañía la autogestione». Ya la leen la
   liquidación, que **cobra** la logística (`flito-liquidacion/gestiona-logistica.ts`), y los viajes. Hoy se crea en
   Trámites (`POST /api/flito/tramites/:id/desbloquear-autogestion`, `tramites.autogestion.desbloquear`).
   **Logística la ignora**: `tramiteEnLogisticaSql` no la mira. Un trámite «desbloqueado» se cobra, pero no entra a «Hoy».
   Una tabla nueva de inclusiones sería una **segunda verdad** de lo mismo (va contra la regla 5 del agente: no inventar un
   patrón cuando ya existe). **Por eso la decisión 3 se reabre** (ver Alternativas).
2. **«Compañía apagada ⇒ fuera» está repetido aguas abajo, no solo en la elegibilidad.** Un trámite agregado de una
   compañía apagada entraría a «Hoy», pero se atascaría más adelante en el flujo:
   - `asegurarDocumentos` y `documentosDelPool` estampan el proveedor con
     `CASE WHEN logistica_autogestionable THEN NULL …`. Con proveedor nulo, el trámite queda siempre «Bloqueado · sin
     proveedor».
   - `flito-logistica.alcance.ts` `tramitesDelProveedor` (rama sin documentos) exige `aprobadoSql` y
     `logistica_autogestionable = false`, así que el proveedor no lo ve.
   - El escaneo (`flito-logistica.escaneo.ts` l.131 y l.147) exige `NOT logistica_autogestionable`.
   - Traslados: `exigirCompaniaRegistrable` lanza `LogisticaAutogestionadaTrasladoError`, así que el lote no viaja.
   - La consola (`consulta.ts` l.88 y l.300-301), el historial (`historial.service.ts` l.82) y «En FLIT»
     (`flito-logistica-flit.service.ts` `PROVEEDOR_VIGENTE`) también lo dejan fuera.
   Este trabajo es necesario **con cualquier** forma de guardar el agregado. Es el grueso del bloque.
3. **Volumen.** En la BD demo local (copia con datos de ago–oct 2026), en 2,5 meses: 6 850 Aprobado y 633 Entregado vivos y no
   retenidos (258 + 9 sin compañía), 62 vehículos con más de un trámite en esos estados y 1 936 cierres históricos. Aprobado
   es un estado final y se acumula sin techo. El muro **no** puede leerse entero en el cliente, como «Hoy» (`MAX_POOL_HOY`).
4. **Entregado.** `fecha_aprobacion` se llena también en Entregado en la transición interna (`flito-tramites.service.ts`
   l.227). Cuando FLIT no la trae, cae a `created_at` (sobrecuenta de días, igual que hoy, §14 de ADR-0062). Un Entregado
   puede pasar a Rechazado y volver: mientras está en Rechazado, sale del pool.

## Alternativas

### Opción 1 — Tabla nueva `flito_logistica_inclusiones_cuenta` (lo decidido en el plan)

`id uuid`, `tramite_id uuid FK flito_tramites ON DELETE RESTRICT`, `creado_por_id FK users`, `creado_en`, `revertida_en`,
`revertida_por_id`, `motivo_reversion varchar(300)` (CHECK de pares) y único parcial `(tramite_id) WHERE revertida_en IS
NULL`. Migración `0371_flito_logistica_inclusiones_cuenta.sql`. `tramiteEnLogisticaSql` añade `OR EXISTS(inclusión viva)`.

- **Pros:** aislada de la liquidación. Agregar no cambia lo que se cobra. Gate `albert` acotado.
- **Contras:** dos verdades para «FLITO gestiona la logística de este trámite». El desbloqueo de Trámites sigue invisible
  para Logística, y el agregado del muro es invisible para la liquidación: se recoge y no se cobra. Habría que decidir
  cuál gana cuando discrepan.
- **Esfuerzo:** L (la migración suma a la parte que comparten las dos opciones: los atascos de §2).
- **Riesgos:** deriva entre las dos tablas. `william` y `albert` tienen más superficie.

### Opción 2 — Reutilizar `flito_excepciones_autogestion` (concepto `logistica`) — **recomendada**

«Agregar a la cuenta» **crea la excepción de logística** del trámite (misma tabla, mismo índice parcial, mismo `audit`).
`tramiteEnLogisticaSql` y los atascos de §2 pasan a un predicado **por trámite**: `tramiteGestionadoSql()` = compañía
gestionada **o** excepción viva. Es el mismo criterio que `gestionaLogistica()` ya aplica en la liquidación.

- **Pros:** una sola verdad. Cierra el hueco latente (lo desbloqueado en Trámites por fin entra a «Hoy»). Sin migración.
  Quién, cuándo, revocación e histórico ya existen. «En la cuenta» y el cobro dicen lo mismo.
- **Contras:** agregar en el muro **sí afecta a la liquidación**: FLITO cobra la logística de ese trámite. Hay que
  confirmarlo con el PO (Q1). Las excepciones vivas que ya existen en PDN entran a «Hoy» al desplegar (Q2).
- **Esfuerzo:** M-L. Sin esquema; el trabajo es el predicado por trámite en ~9 sitios.
- **Riesgos:** regresión en el escaneo y los traslados si el predicado se aplica mal. Revocar en Trámites un trámite con
  documentos ya en recogida (se mitiga con una guarda, ver Contrato).

### Opción 3 — Prender la logística de la compañía «solo para esa placa» (bandera en `flito_tramites`)

Columna booleana en el trámite.

- **Pros:** trivial de leer.
- **Contras:** sin histórico ni reversión auditada. Duplica la excepción. Toca la tabla más ancha del sistema.
- **Esfuerzo:** S en esquema, L en lo demás (mismos atascos).
- **Riesgos:** drift. Descartada.

## Decisión y justificación

**Opción 2** (Q1 confirmada). El pedido dice «agregarla **a la cuenta**», y la cuenta de logística es lo que FLITO
gestiona y cobra. Ese concepto ya tiene tabla, revocación y lectores (liquidación y viajes). Si el PO responde que agregar
**no** debe cobrarse, se aplica la Opción 1 tal cual: el resto del diseño (predicado por trámite, muro, endpoints, web) es
idéntico, porque el predicado solo cambia de subconsulta.

Reglas que fija este ADR (con cualquiera de las dos opciones):

1. **Estado del pool.** Nuevo `estadoPoolSql` en `flito-logistica.aprobado.ts`:
   `lower(flit_estado) IN ('entregado','aprobado') AND NOT retenido`. **`aprobadoSql` no cambia**, así que el escaneo, los
   viajes, `pendientes.ts` y las facetas siguen solo con Aprobado (decisión 1).
2. **Única definición** (`flito-logistica.elegibilidad.ts`):
   ```
   tramiteGestionadoSql() = (clients.logistica_autogestionable = false OR excepciónLogísticaViva)
   reglaCompaniaSql()     = (autogestionable = false AND (habilitada_en IS NULL OR fecha >= habilitada_en))      -- [P-C]
   tramiteEnLogisticaSql()= compania_id IS NOT NULL AND estadoPoolSql AND TRAMITE_VIVO
                            AND (reglaCompaniaSql() OR excepciónLogísticaViva)
                            AND NOT cierre histórico vivo
   ```
   La excepción salta «apagada» y [P-C]; **no** salta la depuración: un trámite cerrado por depuración no se puede agregar (Q4).
3. **Motivo de «No entra»** (solo el muro), en este orden: `sin_compania` → `cerrado_por_depuracion` →
   `logistica_apagada` → `aprobado_antes_de_habilitar`. La primera condición que aplica gana.
4. **Proveedor vigente por trámite:** `proveedorVigenteTramiteSql()` = `CASE WHEN tramiteGestionado THEN
   clients.flito_proveedor_logistica_id END`. Sustituye al `CASE WHEN autogestionable THEN NULL …` del pool, de
   `asegurarDocumentos`, de «En FLIT» y de los tramos. Si la compañía apagada no tiene proveedor, el trámite queda
   «Bloqueado · sin proveedor» ([SIN-PROVEEDOR] a). En local, 100 de 206 compañías apagadas tienen proveedor.
   (2026-12-15, David) el selector de proveedor se muestra también con la logística apagada, opcional; cambia lo definido
   en `docs/ux/proveedores-logistica-formulario-14105-slim.md`.
   Al cambiarlo con la logística apagada, pasan al proveedor nuevo solo las licencias de los trámites agregados, no
   entregadas y sin acta abierta; las demás de la compañía no se tocan.
   **Alcance por compañía** (`companiaConLogisticaSql`: libreta de direcciones y mensajeros para programar): una compañía
   apagada cuenta solo mientras alguno de sus trámites agregados tenga logística pendiente (algo por recoger y aún en
   «Hoy», o algo ya recogido y sin entregar); entregado el último, su
   proveedor pierde el acceso a la libreta, aunque la excepción siga viva para sostener el cobro.
5. **Entrada y días de un agregado:** `fechaEntradaSql` = la de hoy si cumple la regla de compañía. Si entra solo por la
   excepción, `GREATEST(fecha, excepción.created_at)`. Así un aprobado de hace 60 días no llega a «Hoy» ya en alerta.
6. **Documentos:** se **confirma la decisión 5**. Agregar no elige documentos: el trámite entra con `D` (catálogo activo y
   por defecto) y lo demás se suma en «Mandar a recoger» (B1b). Justificación: hay un solo selector de documentos (B1b).
   Se mantiene el invariante «se materializa al primer toque», y la excepción no materializa nada.
7. Agregar es **naturalmente idempotente** (índice parcial + `ON CONFLICT DO NOTHING`). Un doble clic responde
   `ya_entra`. No hace falta `Idempotency-Key`.

## Diagrama de secuencia (Mermaid)

```mermaid
sequenceDiagram
  actor Op as Operador (sin enlace, logistica.recogida.operar)
  participant W as Web · Muro (/flito/logistica/cuenta)
  participant R as recogida.routes (POST /muro/agregar)
  participant S as recogida.muro.ts
  participant X as flito-excepciones.service (insertarExcepcionLogistica)
  participant DB as PostgreSQL
  participant H as «Hoy» (poolHoy)

  Op->>W: escribe placa y pulsa «Agregar a la cuenta»
  W->>R: POST {placa, tramiteId?} (body, sin query)
  R->>R: Zod: placa vacía → 400 PLACA_REQUERIDA
  R->>S: agregarACuenta(placa, tramiteId, ctx)
  S->>DB: candidatos = dePlaca ∧ estadoPoolSql ∧ TRAMITE_VIVO (sin ventana) + entra/motivo
  alt ninguno
    S-->>R: 404 SIN_TRAMITE
  else todos entran
    S-->>R: 200 {resultado: ya_entra}
  else >1 sin entrar y sin tramiteId
    S-->>R: 409 VARIOS_TRAMITES {candidatos}
  else uno: apagada / antes de habilitar
    S->>X: tx: exigirTramiteVivo + INSERT excepción ON CONFLICT DO NOTHING
    X->>DB: flito_excepciones_autogestion (concepto logistica)
    S-->>R: 201 {resultado: agregada, fila, avisoSinProveedor?}
    R->>DB: audit(tramiteId, 'Agregado a la cuenta de logística')
  end
  R-->>W: respuesta → aviso de página / toast
  Note over H,DB: siguiente lectura de «Hoy»: tramiteEnLogisticaSql ya lo incluye con D virtual
```

## Contrato de endpoints

Los tres van en el router de recogida (`/api/flito/logistica/recogida`), con `soloSinEnlace()`: el muro cruza compañías y
un proveedor vería trámites que no son suyos (Q8). La función va en la misma línea del `router.post` (inventario).

| Método y ruta | Guardas | Cuerpo (Zod `.strict()`) | Respuesta |
|---|---|---|---|
| `POST /muro/buscar` | `soloSinEnlace()`, `exigirFuncion('logistica.recogida.ver')` | `{ filtro?: 'todos'\|'entregados'\|'aprobados'\|'no_entran'\|'ya_entran' = 'todos', ventanaDias?: 30\|60\|90 = 30, placa?: string (RE_PLACA_EXTRA, normalizada), pagina?: int ≥1 = 1 }` | `200 MuroCuentaDto`, `Cache-Control: no-store` |
| `POST /muro/agregar` | `soloSinEnlace()`, `exigirFuncion('logistica.recogida.operar')`, `recogidaLoteLimiter` | `{ placa: string, tramiteId?: uuid }` | `201 {resultado:'agregada', fila, avisoSinProveedor?}` · `200 {resultado:'ya_entra', fila}` · `400 PLACA_REQUERIDA` «Escriba la placa.» · `404 SIN_TRAMITE` «No hay un trámite con esa placa.» · `409 VARIOS_TRAMITES {candidatos: FilaMuroCuentaDto[]}` · `422 NO_AGREGABLE {motivo: 'sin_compania' \| 'cerrado_por_depuracion'}` |
| `POST /muro/quitar` | las mismas que `/muro/agregar` | `{ tramiteId: uuid }` | `200 {fila}` (la fila vuelve a «No entra» con su motivo) · `404 NO_AGREGADA` si no hay excepción viva · `409 EN_RECOGIDA` «No se puede quitar: sus documentos ya salieron a recogida.» |

- **Ventana:** se mide sobre `COALESCE(fecha_aprobacion, created_at)` (`fechaEstado`). Con `placa` se **ignora** (buscar una
  placa concreta no debe fallar porque tiene 40 días). `agregar` nunca usa ventana.
- **Paginación:** 50 filas por página (`POR_PAGINA_MURO`), `ORDER BY fechaEstado DESC, id`. Las `cifras` (un solo
  `COUNT(*) FILTER (…)`) se calculan sobre ventana + placa, **sin** el filtro de pastilla. Así las pastillas muestran sus
  totales.
- **Varios trámites de una placa:** cada uno es una fila (la fila es el trámite, no el documento).
- **PII (§14):** placa solo en el body y en la respuesta. Sin propietario, cédula ni NIT de persona. **Sin
  `logPiiAccess`**: no proyecta columnas del titular, igual que «Hoy» (precedente del módulo). Lo confirma `william`.
  `audit()` con `tramiteId` y conteo: ni placa ni nombres.
- **Quitar** reutiliza `revocar` (concepto `logistica`) con motivo fijo. Como la excepción es una sola, quita también las que se
  crearon desde Trámites. `VARIOS_TRAMITES` solo lista candidatos **agregables**.
- **Guarda nueva en la revocación** (`flito-excepciones.service.ts` `revocar`, concepto `logistica`): `409` si el trámite
  tiene algún documento fuera de `generado` o un ítem `esperado`/`recogido` en una OT abierta. Así el trámite no se saca
  de la cuenta con la licencia en la mano del mensajero.

### DTO (`packages/shared-types/src/flito-logistica-recogida.ts`)

```ts
export const FILTROS_MURO_CUENTA = ['todos', 'entregados', 'aprobados', 'no_entran', 'ya_entran'] as const;
export const VENTANAS_MURO_DIAS = [30, 60, 90] as const;
export const POR_PAGINA_MURO = 50;
export const MOTIVOS_NO_ENTRA = ['sin_compania', 'cerrado_por_depuracion', 'logistica_apagada', 'aprobado_antes_de_habilitar'] as const;
export type EnCuentaDto =
  | { entra: true; via: 'regla' }
  | { entra: true; via: 'agregada'; agregadaEn: string; agregadaPorNombre: string }
  | { entra: false; motivo: MotivoNoEntra };
export interface FilaMuroCuentaDto {
  tramiteId: string; idFlit: string; placa: string | null; tipoTramite: string | null;
  estadoFlit: 'entregado' | 'aprobado'; fechaEstado: string;
  companiaId: number | null; companiaNombre: string | null; logistica: 'prendida' | 'apagada' | null;
  enCuenta: EnCuentaDto;
}
export interface MuroCuentaDto {
  generadoEn: string; ventana: { desde: string; hasta: string } | null; // null con placa
  cifras: { todos: number; entregados: number; aprobados: number; noEntran: number; yaEntran: number };
  filas: FilaMuroCuentaDto[]; total: number; pagina: number; porPagina: number;
}
export type AgregarACuentaDto =
  | { resultado: 'agregada'; fila: FilaMuroCuentaDto; avisoSinProveedor?: true }
  | { resultado: 'ya_entra'; fila: FilaMuroCuentaDto };
// Delta en «Hoy» (opcional, no rompe): DocumentoHoyDto.estadoFlit?: 'entregado' | 'aprobado'; .agregadaACuenta?: true
```

`via = 'agregada'` solo cuando la regla de compañía **no** se cumple. Si la compañía se prende después, la fila pasa a
`'regla'`.

## Modelo de datos (Drizzle)

**Opción 2: sin cambios de esquema** (se reutiliza `flitoExcepcionesAutogestion`, `db/schema/finanzas.ts`). `albert`: N/A.
Índice: el muro filtra por `lower(flit_estado)`, así que `idx_flito_tramites_flit_estado` no aplica, igual que hoy en
`aprobadoSql`. Con ~10 k filas por trimestre, el seq scan con ventana es aceptable. Si `EXPLAIN` en DEV pasa de ~200 ms,
la medida es un índice de expresión en una migración aparte (no en B2).
**Opción 1 (si Q1 = no):** la tabla de arriba, en `db/schema/flito-logistica-recogida.ts` + `0371_…sql` idempotente
(`CREATE TABLE IF NOT EXISTS`, índice parcial, CHECK). En ese caso, `albert` sí aplica.

## Archivos a crear/modificar (por bloque, sin solapes)

**B2-0 · contract-first (serial, `danny`)**
- `packages/shared-types/src/flito-logistica-recogida.ts`: los tipos y constantes de arriba, y el delta opcional de `DocumentoHoyDto`.
- `packages/shared-types/src/flito-avisos.ts`: `'cuenta'` al final de `ETAPAS_LOGISTICA`, con `grep` de los `Record<EtapaLogistica, …>` en api y web.
- `apps/api/src/modules/flito-logistica/flito-logistica-recogida.routes.ts`: las 3 rutas con Zod y guardas (servicio stub
  hasta B2-A).
- `apps/api/src/modules/permisos/catalogo-operaciones.ts` (`op(\`${LOGR} POST /muro/buscar\`, 'logistica.recogida.ver', …)`
  y `/muro/agregar` + `/muro/quitar` con `.operar`) + `apps/api/src/modules/permisos/inventario.logistica-recogida.ts` (roles `["admin"]`
  en agregar y quitar; `["admin","proveedor"]` en buscar, porque el catálogo exige un solo reparto por función. Al proveedor lo
  deja fuera `soloSinEnlace()`).
- `contracts/openapi/flito-api.v1.yaml`: regenerado con `npm run contrato:generar`.

**B2-A · backend (`danny`)**
- `apps/api/src/modules/flito-logistica/flito-logistica.aprobado.ts`: `estadoPoolSql`.
- `apps/api/src/modules/flito-logistica/flito-logistica.elegibilidad.ts`: `excepcionLogisticaVivaSql`,
  `tramiteGestionadoSql`, `reglaCompaniaSql`, `motivoNoEntraSql`, `proveedorVigenteTramiteSql`. Cambian
  `tramiteEnLogisticaSql`, `fechaEntradaSql` (regla 5) y el proveedor de `asegurarDocumentos` (por trámite).
- `apps/api/src/modules/flito-logistica/flito-logistica-recogida.pool.ts`: proveedor por `proveedorVigenteTramiteSql` y
  delta opcional del DTO.
- **Nuevo** `apps/api/src/modules/flito-logistica/flito-logistica-recogida.muro.ts`: `muroCuenta(cuerpo)` y
  `agregarACuenta(placa, tramiteId, ctx)`. Reutiliza `dePlaca` del módulo.
- `apps/api/src/modules/flito-excepciones/flito-excepciones.service.ts`: extraer `insertarExcepcionLogistica(tx, …)`
  (insert + `auditLogs`, sin la guarda «la compañía no autogestiona», que se queda en `desbloquear`) y la guarda nueva de
  `revocar`.
- Atascos de §2. Cambiar el criterio por compañía por el **criterio por trámite**: el trámite o sus documentos pasan si
  cumplen `tramiteGestionadoSql`.
  - `flito-logistica.alcance.ts` (`tramitesDelProveedor`): `estadoPoolSql` + `tramiteGestionadoSql`.
  - `flito-logistica.escaneo.ts` l.131 y l.147: solo el criterio de gestión; **`aprobadoSql` se queda**.
  - `flito-logistica-traslados.service.ts`: `exigirCompaniaRegistrable` y l.135. Permitir el traslado si todos sus
    documentos son de trámites gestionados.
  - `flito-logistica.consulta.ts` l.88 y l.300-301.
  - `flito-logistica-historial.service.ts` l.82.
  - `flito-logistica-flit.service.ts` `PROVEEDOR_VIGENTE`.
  - `flito-logistica-tramos-auto.service.ts` l.192.
  - `flito-logistica.base.ts` `proveedorQueGestiona` (por compañía, para reasignar al cerrar un acta): **revisar**. Si la
    compañía está apagada pero el documento viene de un trámite con excepción, debe tomar el proveedor de la compañía.
  `danny` verifica cada sitio leyéndolo y declara en el HANDOFF cuáles cambió y cuáles dejó, con el motivo.
- Línea de tiempo: `flito-logistica.linea-tiempo.ts` muestra la excepción viva o revocada como hito
  «Agregado a la cuenta» (se lee de la tabla, sin evento nuevo).
- Tests (P1): **nuevos** `apps/api/__tests__/…/flito-logistica-recogida.muro.test.ts` y
  `…/flito-logistica.elegibilidad-cuenta.test.ts` (Entregado, excepción, [P-C], depuración, proveedor, entrada). También
  los tests existentes de pool, escaneo, traslados y alcance que cubren los sitios tocados (lista explícita, no el
  directorio).

**B2-B · frontend (`jiwoon`, después de `adiris` slim + maqueta y del «ok» humano)**
- **Nuevo** `apps/web/src/components/flito/logistica/muro/MuroCuenta.tsx`: pastillas de filtro con cifras, selector de
  ventana, tabla con el scroll del kit, buscador «Agregar a la cuenta», selector de trámite ante `VARIOS_TRAMITES` y
  4 estados.
- **Nuevo** `apps/web/src/components/flito/logistica/muro/textosMuro.ts` (copy de mensajes y de motivos).
- `apps/web/src/lib/recogidaApi.ts`: `buscarMuroCuenta`, `agregarACuenta`.
- `apps/web/src/pages/FlitoLogistica.tsx`: `<Route path="cuenta">`, y la etapa «Cuenta» en
  `components/flito/logistica/etapas/etapasLogistica.ts` (visible solo sin enlace y con `logistica.recogida.ver`).
- «Quitar de la cuenta» en la fila agregada. Opcional, `ListaHoy.tsx`: chip «Entregado» / «Agregada».
- E2E: **nuevo** `apps/web/e2e/tests/flito-logistica-muro-cuenta.spec.ts`.
- Ayuda in-app: delta de la ficha de Logística en `apps/web/src/content/ayuda/` (skill `flit-ayuda-flito`).

Recomendación de PR (Modo Feature 4): **dos PRs** del bloque. B2-0 + B2-A (backend con gates de escaneo y traslados) y
luego B2-B (UI): mezcla backend de riesgo con UI.

## Impacto en shared-types

Solo se suman tipos al final de `flito-logistica-recogida.ts`. Los dos campos de `DocumentoHoyDto` son **opcionales**: no
rompen a `apps/web`. Con todo, `grep` de `DocumentoHoyDto` en `apps/web` (regla 7). Build de `packages/shared-types`.

## Notas operativas por agente

- **danny:** no tocar `aprobadoSql` (decisión 1). Ningún sitio copia el predicado: se importa de `elegibilidad.ts`.
  `agregarACuenta` hace todo en una tx: `exigirTramiteVivo`, luego bloquear la compañía `FOR SHARE` (regla «cliente
  antes que licencias»), luego el insert con `ON CONFLICT DO NOTHING`. Si hubo conflicto, responde `ya_entra`.
  `audit()` en la ruta, sin placa.
- **jiwoon:** placa solo en el body, nunca en la URL del router. El estado persistente del agregado (sin proveedor) va en
  aviso de página, no en toast. El copy del pedido es literal: «Escriba la placa.», «La placa ya está en la cuenta.»,
  «No hay un trámite con esa placa.».
- **william:** dispara (rutas nuevas y lectura con placa). Confirmar «sin `logPiiAccess`» y `soloSinEnlace`.
- **albert:** N/A con la Opción 2. Aplica con la Opción 1 (0371).
- **max B:** mutantes candidatos (lógica condicional): quitar `OR excepción` de `tramiteEnLogisticaSql`; invertir el
  orden del motivo; quitar la ventana con placa.
- **adiris:** slim. Subvista de «Hoy», densidad de 6 columnas, pastillas con cifras y el selector de trámite.

## Riesgos abiertos y qué falta decidir

| # | Riesgo | Mitigación |
|---|---|---|
| R1 | Entregado sin aprobar puede no tener la LT en la OT (decisión 1, declarado) | Chip «Entregado» en «Hoy» (opcional) y la regla de días de siempre |
| R2 | Entregado → Rechazado: el trámite sale del pool y su fila `en_ot` desaparece de «Hoy» | Los ítems de la OT siguen (la ruta trabaja por ítem). Declarado, sin cambio en B2 |
| R3 | Excepciones de logística ya vivas en PDN entran a «Hoy» al desplegar | Contarlas en PDN antes de promover (Q2) |
| R4 | Aguas abajo (escaneo, traslados, actas) con un criterio por trámite | Tests por sitio. `danny` declara cada sitio |
| R5 | Volumen del muro sin techo | Ventana, paginación en servidor y cifras con un solo agregado |
| R6 | Revocar con la licencia en recogida | Guarda 409 en `revocar` |
| R7 | Consola y «Hoy» cuentan distinto (la consola sigue solo con Aprobado) | Declarado. La consola no es parte de B2 |

Preguntas de producto: cerradas, ver «Decisiones cerradas».
