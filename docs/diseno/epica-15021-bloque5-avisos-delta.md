# Diseño slim (delta) — Épica #15021, bloque 5: avisos, consola por etapas y trazabilidad

- **Estado:** Aprobado por el equipo el 2026-12-13, por delegación de David. Las decisiones que quedaban abiertas (R6, copy, orden y X5) están cerradas en el §12. Lo escribe `architecture-agent` el 2026-12-13 sobre la rama `EPICA/15021-davidchica-avisos-trazabilidad` (`0a0cd630` = develop `3a1ad704` + la spec UX del bloque 5).
- **Qué es:** el delta que cierra las preguntas de contrato **P-B5-1 a P-B5-7** de la spec UX aprobada `docs/ux/logistica-consola-etapas-avisos-15021.md` (§19) contra el diseño principal `docs/diseno/epica-15021-logistica-recogida-del-dia.md` (§5.5, §7.5, §9.5, §11). No edita el diseño principal: si difieren, **manda este delta para el bloque 5**, y cada sección dice qué cambia («cambia §9.5»).
- **Piezas:** **B5L** (API, `danny`) y **B5U** (web, `jiwoon`).
- **Módulos:** `flito-avisos` (transversal, `/api/flito/avisos`) y `flito-logistica` (FLITO, `/api/flito/logistica`). No toca módulos legacy.
- **ADR:** no aplica (§13).
- **Migración:** **no hay** (§8). `albert`: no aplica.

## 0. Decisiones cerradas

El equipo decide por delegación de David («entre los agentes tomen decisiones…»). Cada respuesta se detalla en su sección.

| # | Decisión | Por qué |
|---|---|---|
| **P-B5-1** | `HistorialPlacaDto` = un trámite con documentos, actas y viajes (§5.1). La línea de tiempo **se carga al abrir el acordeón**, con la ruta que ya existe (`GET /tramites/:id/linea-tiempo`). Para el resumen del acordeón cerrado viaja solo `ultimoMovimientoEn` | La respuesta de la búsqueda queda en una consulta por bloque, sin calcular N líneas de tiempo. La ruta y su alcance ya existen y los usa también el detalle del trámite |
| **P-B5-2** | El servidor normaliza y valida, y el cliente solo ayuda: mayúsculas, sin espacios ni guion, y `/^[A-Z0-9]{5,7}$/`. Entran las placas de moto (`ABC12D`, `ABC12`) y las especiales (`R12345`, `CD1234`). Un 400 lleva `codigo: 'PLACA_INVALIDA'`. El 429 sale del limitador, con 10 búsquedas por minuto por usuario | Es la misma regla que la placa del extra de B2a (`RE_PLACA_EXTRA`), así que la Épica tiene una sola. La ventana de 1 minuto deja intacto el copy aprobado («Espere un minuto») |
| **P-B5-3** | Tabla del §3.1: qué llena cada tipo. `cantidad` cuenta **documentos**, salvo `novedad_recogida` (novedades) y `alerta_ot_abierta` (OT). `organismo` va solo en lo que ocurre en un organismo y `compañía` solo en la entrega de una compañía. Las alertas no llevan ninguno de los dos | Es lo que pide el copy del §11. El push nunca lleva la compañía (ya lo garantiza `payloadPushAviso`) |
| **P-B5-4** | Una alerta por usuario, por tipo y por día hábil, **agregada al alcance del usuario**, sin compañía. `alerta_sin_recoger` y `alerta_ot_abierta` van a Operaciones (`operar`) y al líder (`asignar`), este último con el alcance de su proveedor. `alerta_en_flit` va solo a Operaciones. La `cantidad` es la misma cifra que el usuario ve en «Hoy» (o en «En FLIT») | Una por compañía llenaría la campana (40 compañías = 40 avisos diarios) y su tope de 50. Las alertas son `grupos: []` en `DESTINATARIOS_AVISO_LOGISTICA`, así que el cron calcula a quién van. Las claves válidas son `<tipo>:<AAAA-MM-DD>` y `<tipo>:<proveedorId>:<AAAA-MM-DD>` |
| **P-B5-5** | **No.** La compañía sigue sin la búsqueda por placa (`soloSinEnlaceOProveedor()` → 403) | Su tabla de «Historial» ya le muestra sus trámites. Una búsqueda con alcance de compañía tendría que esconder los trámites de una placa que fue de otra compañía (traspaso): riesgo de fuga sin beneficio |
| **P-B5-6** | **Sí, en shared-types.** `RUTA_AVISO_LOGISTICA` apunta a cada etapa con un tipo derivado de `ETAPAS_LOGISTICA`, que la web usa también para su mapa de etapas (§4) | Una sola fuente: `tsc` rompe si una etapa cambia de nombre y el mapa de avisos no. El push no cambia: sus tipos siguen en `/flito/ruta` |
| **P-B5-7** | No aplica (D-B5-9 = A: sin contadores) | — |

**Decisiones de diseño que este delta añade** (no estaban en la spec; cada una con su porqué):

| # | Decisión | Por qué |
|---|---|---|
| X1 | `GET /api/flito/avisos/conteo` → `{ noVistos }`. La campana sondea esta ruta, y `GET /` (la lista) solo se pide al abrir el panel | `GET /` registra `pii_access_log` cada vez que trae avisos con compañía (`registrarLecturaCompania`, `flito-avisos.routes.ts`). Sondear la lista cada 2 minutos dejaría unas 500 filas diarias por usuario, y además falsas: el contador no muestra nombres. El acceso real lo hace la persona cuando abre el panel |
| X2 | El `tag` del push pasa a ser el de la referencia (`logistica-<refId>`; si no hay referencia, `aviso-<id>`) | La spec (§12.4) pide que el aviso nuevo de la misma OT o entrega **reemplace** al anterior. Con el `tag` de hoy, uno por aviso, se apilan. Un duplicado del mismo aviso se sigue colapsando (RN-PD4) |
| X3 | Sub-ruta `/flito/logistica/entregas/cerradas` | `entregado` lleva a «Entregas» con «Cerradas» elegido (§11), y en la URL no puede ir un filtro. La sub-ruta se comporta como `/hoy/licencias-pendientes` (`end: false`) |
| X4 | `avisosApi` sale de `lib/api.ts` a `lib/avisosApi.ts` | `lib/api.ts` viaja en el chunk de `/login` (lo importa `auth.tsx`). Sacarlo da margen frente al presupuesto (31,4 de 32 KB) |
| X5 | La baja del push solo corre en el **cierre de sesión explícito**, no con un 401 | El 401 no es la persona que se va: igual que la cola de B2 (G8 y §4 de su delta), se conserva para el mismo usuario. El push no lleva PII |

## 1. Patrón reutilizado

- **Avisos (pieza P, PR #955, en develop):**
  - `encolarAvisoLogistica(tx, evento)` corre dentro de la transacción del negocio. `patearDespachoPush()` va **después** del commit, solo si `pushPendientes > 0`;
  - `DESTINATARIOS_AVISO_LOGISTICA` (RN-AL1 a AL5) y `claveAvisoValida`;
  - el molde del cron es `flito-avisos/flito-avisos.cron.ts`: `relojBogota`, `withLock`, `ultimoDia` y `enVuelo` por proceso, y un latido exportado para los tests.
  - Rutas `flito-avisos.routes.ts` con `registrarLecturaCompania`.
- **Logística:**
  - un router por subdominio montado en `app.ts` con `conAlcance('logistica', …)`, como `flito-logistica-recogida.routes.ts`;
  - guardas `soloSinEnlaceOProveedor()` + `exigirFuncion(...)`;
  - limitadores en `flito-logistica.limitadores.ts`;
  - alcance con `condicionTramitesLogistica`, `condicionActasLogistica`, `condicionTrasladosLogistica` y `enAlcanceLogistica` (`flito-logistica.alcance.ts`);
  - alertas con `poolHoy()` (`flito-logistica-recogida.pool.ts`: `cifras.conAlerta` y `ots[].alerta`), `esDiaHabil` (`flito-logistica.dias-habiles.ts`) y `festivosEntre` (`flito-logistica-recogida.ots.ts`);
  - línea de tiempo con `hitosDe`, `motivoDeHito`, `hitosDeCierre` y `ajenoAlProveedor` (`flito-logistica.consulta.ts:520-628`).
- **Web:**
  - cliente fuera de `api.ts` para no ir en el chunk de `/login`, como `lib/recogidaApi.ts`;
  - `Pestanas` en modo enlace, el portal de `MenuFila` y el `FlitModal` lateral;
  - para la campana, el CSS del kit (`.icono-btn`, `.punto`, `.menu-flotante.menu-avisos`).
- **Sin dependencias nuevas.** `web-push` ya entró con la pieza P.

## 2. Coordinación (hechos que este delta usa; no los cambia)

| Pieza | Quién | Qué aporta al bloque 5 |
|---|---|---|
| B2a (S1, en curso) | `ot_cerrada`, `novedad_recogida`; eventos de marcar y cerrar; `clients.logistica_destino` | La semántica del §3.1. **Pedido a S1:** los eventos de bitácora de marcar y cerrar llevan `payload.otId`, como `enviado_a_ot` del bloque 1; la línea de tiempo resuelve la OT por ahí |
| N2 (S2) | `llegada_flit`, `entrega_programada`, `entregado`; **añade `entrega_anulada`** a `TIPOS_AVISO_LOGISTICA`, a `DESTINATARIOS_AVISO_LOGISTICA` y a `RUTA_AVISO_LOGISTICA` (`/flito/ruta`), con la migración del CHECK de la 0362; eventos de recepción y «no llegó»; la lectura de «En FLIT» con sus días | La semántica del §3.1. `alerta_en_flit` usa **su** cálculo de días en FLIT (§3.3). Quien entre segundo a develop alinea `RUTA_AVISO_LOGISTICA` |
| B3U-b (S2) | `SeccionEnCamino` y `SeccionEnFlit`, autónomas (cargan por `api.ts` y traen sus cuatro estados). Lo programado (D9/P8) y «La transportadora entregó» (P7) llegan a donde hoy viven las actas | B5U las monta en su etapa, y mueve lo de las actas a «Entregas › Por despachar» y «Entregas › En ruta» |
| B4-UI (S2), después de B3U-b | «Direcciones de entrega» | Si ya está en develop al arrancar B5U, B5U la monta en «Configuración». Si no, la mueve quien entre segundo: una línea en `entradasConfiguracion.ts` (§9.2) |
| B4-API | Probablemente las migraciones 0365 y 0366 | B5L no tiene migración |

## 3. Avisos (B5L)

### 3.1 Qué llena cada tipo (P-B5-3)

`organismo` y `compañía` son ids (`organismoCodigo`, `companiaId`): el nombre se resuelve con JOIN al leer (RN-AL5). La columna «Emisor» es de coordinación: B5L solo implementa `ot_asignada` y las alertas.

| Tipo | Emisor | `ref` | `organismoCodigo` | `companiaId` | `cantidad` cuenta | `clave` | `proveedorLogisticaId` |
|---|---|---|---|---|---|---|---|
| `ot_asignada` | **B5L**: envío y cambio de mensajero | `recogida_ot` / OT | El de la OT | — | Documentos vivos de la OT (ítems `esperado`) | Envío: `ot_asignada:<otId>:<mensajeroId>`. Cambio: `ot_asignada:<otId>:<mensajeroId>:<version>` | El de la OT |
| `entrega_programada` | N2 | `traslado` / tramo | — | La del tramo | Documentos del tramo | `entrega_programada:<trasladoId>` | El del tramo (RN-AL2) |
| `entrega_anulada` | N2 | `traslado` / tramo | — | La del tramo | Documentos que tenía el tramo | `entrega_anulada:<trasladoId>` | El del tramo |
| `ot_cerrada` | B2a | `recogida_ot` / OT | El de la OT | — | Ítems `recogido` al cerrar, con los extras | `ot_cerrada:<otId>` | El de la OT |
| `novedad_recogida` | B2a | `novedad` / la novedad | El de la OT | — | Novedades que creó esa escritura (casi siempre 1) | `novedad_recogida:<novedadId>`, con la primera de la escritura | El de la OT |
| `llegada_flit` | N2 | `traslado` / tramo recibido | El de origen, si todo el tramo viene de un solo organismo; si no, ninguno | — | Documentos que pasaron a `en_flit` en ese tramo, sin los que «no llegaron» | `llegada_flit:<trasladoId>` | El del tramo (por correo: `null`, solo Operaciones) |
| `entregado` | N2 | `traslado` / tramo | — | La del tramo | Documentos entregados (en la entrega parcial, solo esos) | `entregado:<trasladoId>` | El del tramo |
| `alerta_sin_recoger` | **B5L**: cron | — | — | — | Documentos con alerta en el alcance del usuario (= `cifras.conAlerta` de «Hoy») | §3.3 | §3.3 |
| `alerta_ot_abierta` | **B5L**: cron | — | — | — | OT abiertas con alerta en el alcance (= `ots[].alerta` de «Hoy») | §3.3 | §3.3 |
| `alerta_en_flit` | **B5L**: cron | — | — | — | Documentos en FLIT con alerta (el cálculo de N2) | §3.3 | `null` |

- **Copy:** con esta tabla, el §11 de la spec queda completo. El prefijo «{compañía}: » de las alertas nunca se pinta, porque el contrato no lo llena. `jiwoon` arma los títulos sin esa rama.
- **El `<version>` del cambio de mensajero** es la `version` de la OT **después** del `UPDATE`. El cambio la sube (control optimista: `VersionOtError`), así que vale 1 o más y es un segmento válido de la clave. Si se cambia de A a B y otra vez a A, A recibe un aviso nuevo. Si el mensajero no cambia, no hay aviso. `danny` confirma que el cambio sube `version`.

### 3.2 Emisor de `ot_asignada` (B5L)

- **`flito-logistica-recogida.envio.ts`.** Tras el paso 9 (los ítems) y dentro de la transacción, un `encolarAvisoLogistica(tx, …)` por OT con `usuarioIds: [mensajeroId]`. Se acumula `pushPendientes` y, **después** de `await db.transaction(…)`, si es mayor que 0, `patearDespachoPush()`.
  - Una réplica idempotente del envío no vuelve a ejecutar la transacción, y la clave cubre el resto.
- **`flito-logistica-recogida.asignacion.ts`.** Lo mismo en la transacción del cambio, para el mensajero nuevo. El anterior no recibe aviso (supuesto 17 del diseño).
- Las devoluciones y «Liberar OT» no avisan (supuesto 17).
- **Logs:** solo conteos e ids de la OT. Nunca el nombre del mensajero.

### 3.3 Cron de alertas (P-B5-4)

Son dos archivos, como la purga de avisos (cambia §9.5, que listaba uno solo).

**`flito-logistica-alertas.cron.ts`: la programación.**
- Latido cada 5 minutos, en la ventana de 07:00 a 08:00, hora de Bogotá (`relojBogota`).
- Solo si `esDiaHabil(hoy, festivos)`, con los festivos de Operaciones (`festivosEntre`).
- `withLock('flito-logistica-alertas', 10 min)`, más `ultimoDia` y `enVuelo` por proceso.
- Sin variable de entorno.
- Exporta `latidoAlertas(ahora)` para los tests.

**`flito-logistica-alertas.service.ts`: el cálculo y el encolado.**

1. **Destinatarios por tipo.** Los códigos salen de `FUNCION_AVISO_OPERACIONES` y `FUNCION_AVISO_LIDER`, exportados por `flito-avisos.escritura.ts`:

```ts
const FUNCIONES_ALERTA = {
  alerta_sin_recoger: [FUNCION_AVISO_OPERACIONES, FUNCION_AVISO_LIDER],
  alerta_ot_abierta:  [FUNCION_AVISO_OPERACIONES, FUNCION_AVISO_LIDER],
  alerta_en_flit:     [FUNCION_AVISO_OPERACIONES],
} as const;
```

2. **Agrupar por alcance.** Se toma la unión de `usuariosConFuncion(...)` de cada código, sin repetir usuarios, y se leen `users.flito_proveedor_id` + `permisos_roles.tipo_enlace`, con la misma lectura de RN-AL2:
   - `ninguno` → grupo **global**;
   - `proveedor` con P → grupo **P**;
   - cualquier otro enlace queda fuera.
   - Un admin con `operar` y `asignar` cae una sola vez, en el global.
3. **Cantidad por alcance.** Un `poolHoy({}, alcance, { ahora })` por grupo (`SIN_ENLACE` para el global; el alcance de proveedor de P para P):
   - `alerta_sin_recoger` = `cifras.conAlerta`;
   - `alerta_ot_abierta` = `ots.filter((o) => o.alerta).length`;
   - `alerta_en_flit` = el conteo de la lectura de «En FLIT» de N2, con `dias_alerta_en_flit`. **Nunca una segunda definición de «días en FLIT».**
   - Así el número del aviso es el mismo que el usuario ve en «Hoy». Es una corrida al día, con pocos proveedores: el costo no importa.
4. **Encolado.** Con cantidad mayor que 0, un `encolarAvisoLogistica` en su propia transacción corta, por tipo y grupo:
   - global: `clave: '<tipo>:<AAAA-MM-DD>'` y `proveedorLogisticaId: null`;
   - P: `clave: '<tipo>:<P>:<AAAA-MM-DD>'` y `proveedorLogisticaId: P`;
   - en los dos casos, `usuarioIds` = el grupo y sin `ref`, organismo ni compañía.
   - Con cantidad 0 no hay aviso.
   - Repetir la corrida no duplica nada (`ON CONFLICT DO NOTHING`).
5. **Logs:** conteos por tipo, el día y el host. Ningún nombre ni placa.

Si ninguna réplica corre en la ventana, ese día no hay aviso (§13.4 del diseño). Una alerta que nadie mira se repite cada día hábil (riesgo R7).

### 3.4 `GET /api/flito/avisos/conteo` (X1)

- **Respuesta:** `ConteoAvisosRespuesta = { noVistos: number }`. Es el `count` de los no vistos del usuario del token (RN-AV1).
- **Guardas:** `authMiddleware`. Entra a `RUTAS_TRANSVERSALES` (`shared/middleware/frontera-enlace.ts`), como el resto de `/api/flito/avisos`.
- **Sin PII:** no lleva `pii_access_log` ni limitador. Va con `Cache-Control: no-store`.
- **Servicio:** `contarAvisosNoVistos(usuarioId)` en `flito-avisos.service.ts`. Usa el índice único que ya empieza por `usuario_id`.

### 3.5 `tag` del push (X2)

- **Cambio:** `payloadPushAviso` (`flito-avisos-push.service.ts:267`) arma `tag: a.refId ? \`logistica-${a.refId}\` : \`aviso-${a.id}\``. La toma del despacho debe leer `ref_id`.
- **Push de N2:** `entrega_anulada` reemplaza en el celular la notificación de su `entrega_programada`, porque las dos llevan el mismo tramo. Es lo deseable.

## 4. Rutas de los avisos y etapas: una sola fuente (P-B5-6)

En `packages/shared-types/src/flito-avisos.ts`:

```ts
/** Épica #15021, bloque 5 (D-B5-1): las etapas de la consola viven en la URL. Fuente única para la web y los avisos. */
export const RUTA_CONSOLA_LOGISTICA = '/flito/logistica';
export const ETAPAS_LOGISTICA = ['hoy', 'en-camino', 'en-flit', 'entregas', 'historial'] as const;
export type EtapaLogistica = (typeof ETAPAS_LOGISTICA)[number];
/** «Entregas» con «Cerradas · últimos 30 días» elegido (X3). */
export const RUTA_ENTREGAS_CERRADAS = '/flito/logistica/entregas/cerradas';
export type RutaAvisoLogistica = '/flito/ruta' | `/flito/logistica/${EtapaLogistica}` | typeof RUTA_ENTREGAS_CERRADAS;

export const RUTA_AVISO_LOGISTICA: Readonly<Record<TipoAvisoLogistica, RutaAvisoLogistica>> = {
  ot_asignada: '/flito/ruta',
  entrega_programada: '/flito/ruta',
  ot_cerrada: '/flito/logistica/en-camino',
  novedad_recogida: '/flito/logistica/hoy',
  llegada_flit: '/flito/logistica/en-flit',
  entregado: RUTA_ENTREGAS_CERRADAS,
  alerta_sin_recoger: '/flito/logistica/hoy',
  alerta_ot_abierta: '/flito/logistica/hoy',
  alerta_en_flit: '/flito/logistica/en-flit',
};   // N2 suma `entrega_anulada: '/flito/ruta'`; quien entre segundo alinea

export interface ConteoAvisosRespuesta { noVistos: number }   // X1
```

- **Mapa de etapas de la web.** Es un `Record<EtapaLogistica, …>` (§9.2): si una etapa cambia, `tsc` lo marca.
- **`solicitud_retirada`** no está en este mapa, porque el push nunca la lleva. La campana la traduce por `concepto` (`/flito/soat` o `/flito/impuestos`).
- **Avisos viejos:** el mapa se aplica al leer, así que los avisos creados antes también llevan a su etapa.

## 5. Historial por placa (P-B5-1, P-B5-2, P-B5-5)

### 5.1 Contrato

Archivo nuevo: `packages/shared-types/src/flito-logistica-historial.ts`.

```ts
/** P-B5-2: la misma regla que `RE_PLACA_EXTRA` (B2a). Quien entre segundo deja una sola: `RE_PLACA_EXTRA = RE_PLACA_LOGISTICA`. */
export const RE_PLACA_LOGISTICA = /^[A-Z0-9]{5,7}$/;
/** Lo que hace el servidor; la web lo usa para mostrar y prevalidar. Igual que `normPlaca` del API (`flito-logistica.aprobado.ts`). */
export const normalizarPlacaLogistica = (s: string): string => s.toUpperCase().replace(/[\s-]/g, '');
export const MAX_TRAMITES_HISTORIAL = 20;
export const CODIGOS_ERROR_HISTORIAL = ['PLACA_INVALIDA'] as const;
export type CodigoErrorHistorial = (typeof CODIGOS_ERROR_HISTORIAL)[number];
export interface ErrorHistorialDto { error: string; codigo: CodigoErrorHistorial }

export interface BuscarHistorialPlacaCuerpo { placa: string }

export const DESTINOS_DOCUMENTO_HISTORIAL = ['pasa_por_flit', 'directo_al_cliente', 'lo_gestiona_el_cliente', 'llega_por_correo'] as const;
export type DestinoDocumentoHistorial = (typeof DESTINOS_DOCUMENTO_HISTORIAL)[number];
export const UBICACIONES_DOCUMENTO_HISTORIAL = ['organismo', 'en_ot', 'en_camino_a_flit', 'en_flit',
  'en_camino_al_cliente', 'entregado', 'devuelto', 'fuera_de_flito', 'sin_recogida'] as const;
export type UbicacionDocumentoHistorial = (typeof UBICACIONES_DOCUMENTO_HISTORIAL)[number];

export interface DocumentoHistorialDto {
  tipoDocumento: TipoDocumentoRecogida;
  documentoId: string | null;            // null = aún no se materializó (licencia pendiente o placa por crear)
  destino: DestinoDocumentoHistorial;    // «Destino»
  ubicacion: UbicacionDocumentoHistorial;// «Dónde está»
  desde: string | null;                  // ISO: desde cuándo está ahí
  dias: number | null;                   // hábiles; solo en organismo, en_ot y en_flit («Día 2»)
  alerta: boolean;
}

export type ActaHistorialDto = Pick<ActaFilaLogistica, 'id' | 'punto' | 'estado' | 'estadoLabel' | 'creadoEn' | 'entregadoEn' | 'trasladoId'>;

export interface ViajeHistorialDto {      // un tramo; SIN costo (spec §7.5)
  trasladoId: string;
  origen: 'organismo' | 'flit';
  destino: 'flit' | 'cliente';
  organismoNombre: string | null;        // si el origen es un organismo
  companiaNombre: string | null;         // si el destino es el cliente
  medio: MedioTramo;
  transportadora: string | null;
  guia: string | null;
  fecha: string;
  estado: EstadoTrasladoLogistica;
}

export interface HistorialPlacaDto {      // un trámite
  tramiteId: string;
  idFlit: string;
  tipoTramite: string;                   // la etiqueta («Traspaso»)
  vigencia: VigenciaTramite;             // anulado/abortado/revocado: chip, como en la tabla
  compania: { id: number; nombre: string } | null;
  proveedor: { id: string; nombre: string } | null;   // null para el usuario de un proveedor (es el suyo)
  aprobadoEn: string | null;
  estadoSimple: EstadoLogisticaSimple;   // el mismo chip de «Todos los trámites aprobados»
  ultimoMovimientoEn: string | null;     // resumen del acordeón cerrado (P-B5-1)
  documentos: DocumentoHistorialDto[];
  actas: ActaHistorialDto[] | null;      // null sin `logistica.actas.listar`
  viajes: ViajeHistorialDto[] | null;    // null sin `logistica.consola.ver`
}

export interface HistorialPlacaRespuesta { placa: string; tramites: HistorialPlacaDto[]; truncado: boolean }
```

- **Fuera del DTO** (minimización): propietario, cédula, NIT de la compañía, VIN y cualquier dato del titular. El test compara las **claves exactas**.
- **`origen` y `destino` del viaje:** `danny` confirma sus valores contra los CHECK de la 0363. Si hay `tercero`, entra al tipo.

### 5.2 Ruta y reglas

- **Ruta:** `POST /api/flito/logistica/historial/buscar`, en el router nuevo `flito-logistica-historial.routes.ts`.
  - Se monta en `app.ts` con `conAlcance('logistica', …)` **antes** de `app.use('/api/flito/logistica', …)` (`app.ts:360`).
  - Guardas: `soloSinEnlaceOProveedor()` + `exigirFuncion('logistica.consola.ver')` + `historialPlacaLimiter`. Va con `Cache-Control: no-store`.
  - **Por qué la consola y no el documento** (decisión del equipo, 2026-12-13, sobre un hallazgo de B5L): `logistica.documento.ver` la tiene también el mensajero, por el `apoyo` de `accion.mi_ruta.ver`, y un mensajero interno sin enlace podría buscar cualquier placa de todas las compañías. `logistica.consola.ver` la dan `accion.logistica.ver_consola` (`admin`, `auditor` y `proveedor`) y la fila directa de `admin`: busca quien ya ve la tabla de la consola. Sin función nueva ni migración. El mensajero, sin la consola, recibe 403.
- **Zod:** `{ placa: z.string().max(20).transform(normalizarPlacaLogistica).pipe(z.string().regex(RE_PLACA_LOGISTICA)) }`, `.strict()`.
  - Con error, 400 `{ error: 'Placa inválida', codigo: 'PLACA_INVALIDA' }`, **sin** repetir lo que llegó.
  - Cubre vacía, menos de 5, más de 7 y otros signos.
- **Limitador** `historialPlacaLimiter`: `windowMs: 60_000` y `max: 10` por usuario (`userOrIpKey('log-historial-placa:')`), con el `{ error }` de la casa. La web reconoce el 429 por el status.
- **Universo:** los de la consola (`clients.logistica_autogestionable = false`) que estén aprobados hoy (`aprobadoSql`) **o** tengan algún documento de logística. Un trámite cuyo `flit_estado` ya dejó «aprobado» sigue teniendo recorrido. Se aplica `condicionTramitesLogistica(alcance)`.
  - Coincidencia: `UPPER(REPLACE(REPLACE(vehicles.plate,'-',''),' ','')) = :placa`, la misma expresión del buscador de la consola (`consulta.ts:97`), con su mismo costo (R12).
  - Orden: `COALESCE(fecha_aprobacion, created_at) DESC, id DESC`, `LIMIT MAX_TRAMITES_HISTORIAL + 1` → `truncado`.
- **Composición** (cinco lecturas, sin N+1):
  1. Los ids.
  2. `filasDeTramites(ids, alcance)`, nueva en `consulta.ts`. Usa `proyeccionTramites()` + `filasPara()`, así que `estadoSimple` y `vigencia` son los de la tabla.
  3. Los documentos, con su exclusión viva, su ítem vivo en una OT (y la recogida y el mensajero), su tramo vigente y `clients.logistica_destino` (de B2a).
  4. Las actas (`condicionActasLogistica`) y los tramos (`condicionTrasladosLogistica`) de esos documentos.
  5. `MAX(created_at)` de los eventos por trámite → `ultimoMovimientoEn`.
- **Destino del documento:**
  1. con una exclusión viva `in_house` o el estado `gestion_cliente` → `lo_gestiona_el_cliente`;
  2. con una exclusión `por_correo` → `llega_por_correo`;
  3. con un tramo: si su camino pasa por FLIT, `pasa_por_flit`; si es de organismo a cliente, `directo_al_cliente`;
  4. si no, el defecto de la compañía (`logistica_destino`).
- **Días:** en el organismo y en la OT, `diasDesdeEntrada` + festivos, la misma cuenta del pool. En FLIT, la cuenta de N2.
- **PII:** `logPiiAccess(req, { resourceTipo: 'flito_logistica_historial_placa', accion: 'search', camposAccedidos: ['placa', 'compania_nombre'], motivo: \`Historial por placa: ${n} trámites\` })`.
  - Se registra **en toda búsqueda**, también con 0 resultados: el rastro de un barrido es lo que interesa.
  - Lo llama la ruta (falla abierto, regla 16).
  - La placa no va en `motivo`, ni en logs, ni en el error.
- **P-B5-5:** el enlace de compañía recibe 403 por la guarda, sin mirar el cuerpo.

## 6. Línea de tiempo del trámite (D-B5-10)

### 6.1 Extracción

- `lineaTiempoTramite`, `lineaTiempoDocumento` y sus ayudantes salen de `consulta.ts` a `flito-logistica.linea-tiempo.ts` (§9.5). `consulta.ts` los **re-exporta**, para no tocar `flito-logistica.routes.ts`.
- La ruta `GET /tramites/:tramiteId/linea-tiempo` **no cambia**: guardas, `enAlcanceLogistica('tramite', …)`, 404 y `no-store`. Cambia el contenido.

### 6.2 Contrato del hito

Va en `packages/shared-types/src/flito-logistica.ts`. Los siete campos de hoy no cambian. Se suman tres, obligatorios, porque el API es el único que produce el tipo.

```ts
export const CLASES_HITO_LINEA = ['entrada', 'envio_ot', 'devuelto_de_ot', 'no_estaba', 'exclusion', 'exclusion_revertida',
  'recogida', 'lote', 'no_llego', 'tramo', 'recepcion', 'entrega', 'cierre_historico', 'cierre_historico_revertido', 'otro'] as const;
export type ClaseHitoLinea = (typeof CLASES_HITO_LINEA)[number];

/** Lo que el texto del §8.2 de la spec necesita. Usuarios de FLIT o del proveedor, organismos y compañías: nunca el titular. */
export interface ContextoHitoDto {
  organismoNombre?: string | null;
  recogidaNumero?: number | null;
  recogidaEnviadaEn?: string | null;
  mensajeroNombre?: string | null;   // null si es de otro proveedor (ADR-0039 §7.2, `ajenoAlProveedor`)
  proveedorNombre?: string | null;   // null para el usuario de un proveedor
  companiaNombre?: string | null;
  exclusion?: 'in_house' | 'por_correo' | null;
  medio?: MedioTramo | null;
  transportadora?: string | null;
  guia?: string | null;
  actaId?: string | null;            // la web lo rotula como hoy en las actas
}

// En HitoLineaTiempoLogistica, además de id, tipo, fecha, actorNombre, destino, motivo y estadoNuevo:
//   clase: ClaseHitoLinea;
//   documentos: TipoDocumentoRecogida[];   // chip: licencia, placa o «Licencia y placa»
//   contexto: ContextoHitoDto;
```

`import type { TipoDocumentoRecogida }` de `flito-logistica-recogida.ts` es solo de tipo, así que no hay ciclo en tiempo de ejecución. La web tolera un hito sin `clase` (un mock E2E viejo): lo pinta como `otro`.

### 6.3 Reglas

- **Una sola línea por trámite.** Entran los eventos de **todos** sus documentos (la licencia y la placa), por el índice `(documento_id, created_at)`, más los hitos sintéticos.
- **Fusión.** Dos eventos con el mismo tipo efectivo, el mismo `created_at`, el mismo `actor_id`, `traslado_id`, `acta_id`, `destino` y `motivo` son **un** hito, con `documentos` = la unión.
  - Los eventos de una misma transacción comparten `now()` (`defaultNow()` de la tabla). `danny` verifica que ningún emisor pase `createdAt` desde JS.
  - El `id` del hito fusionado es el del evento de la licencia.
- **Hitos sintéticos** (`tipo: null`; no se guardan):
  - `entrada`: la fecha es `fechaEntradaSql` y `documentos`, los esperados (la licencia, y la placa si el tipo de trámite la trae). La web dice «Este tipo de trámite no incluye placa.» cuando falta la placa.
  - `cierre_historico` y `cierre_historico_revertido`: `hitosDeCierre`, sin cambios.
- **Del evento a la clase** (función pura `claseDeHito(evento, tramo)`, con un test por fila):

| Evento (tipo efectivo) | Clase | Contexto | Fuente | En develop |
|---|---|---|---|---|
| `enviado_a_ot` | `envio_ot` | recogida (número y hora), mensajero, proveedor, organismo | `payload.otId` → OT → recogida | Sí (bloque 1) |
| `devuelto_de_ot` | `devuelto_de_ot` | recogida | `payload.otId` | Sí |
| `exclusion_creada` / `exclusion_revertida` | `exclusion` / `exclusion_revertida` | `exclusion` (`payload.tipo`); el motivo va en `motivo` | evento | Sí |
| Marcar «No estaba» (B2a) | `no_estaba` | organismo, mensajero | `payload.otId` | B2a |
| `recogida`, con o sin OT | `recogida` | organismo y recogida (si hay OT) | `payload.otId` o el evento viejo | B2a / sí |
| `destino_registrado` de un tramo con `evento_origen = 'cierre_ot'` | `lote` | mensajero, compañía, `destino`; el motivo, con `motivoDeHito` (la clave de sistema `ruta_por_flit`) | `traslado_id` → tramo | N1 (sí) + B2a |
| «No llegó» (B3U P4) | `no_llego` | mensajero | evento de N2 | N2 |
| `salida` de un tramo `recepcion_correo` o `salida_externa` | `tramo` | medio, transportadora, guía, organismo | `traslado_id` → tramo | N1 / N2 |
| `llegada` | `recepcion` | medio (correo), transportadora, guía | `traslado_id` → tramo | N2 |
| `entrega` | `entrega` | compañía, medio, `actaId` | `traslado_id`, `acta_id` | Sí / N2 |
| Cualquier otro | `otro` | — | `rotuloEvento` en la web | — |

- **Alcance:** igual que hoy. `mensajeroNombre` y `actorNombre` van en `null` si el actor es de otro proveedor, y `proveedorNombre` en `null` para el usuario de un proveedor.
- **Sin costo:** los tramos no proyectan precio ni líneas.
- **Lo que no esté en develop cuando B5L rebasee** (los eventos de N2 o de B2a) cae en `otro` y queda con su rótulo genérico. Quien entre segundo suma su fila a `claseDeHito` y su caso al test.

## 7. Contrato delta (resumen)

| Ruta | Cambio |
|---|---|
| `POST /api/flito/logistica/historial/buscar` | **Nueva.** `{ placa }` → `HistorialPlacaRespuesta`. 400 `PLACA_INVALIDA`, 403 para la compañía, 429 con 10 por minuto. `logPiiAccess` `search` (§5) |
| `GET /api/flito/logistica/tramites/:tramiteId/linea-tiempo` | Mismas guardas. Hitos de la licencia y la placa fusionados, con `clase`, `documentos` y `contexto` (§6). También `GET /documentos/:id/linea-tiempo`, con un solo documento |
| `GET /api/flito/avisos/conteo` | **Nueva** (X1). `{ noVistos }`, transversal, sin PII |
| `GET /api/flito/avisos` | Sin cambio de forma. Lo que cambia es `RUTA_AVISO_LOGISTICA`, que aplica la web (§4) |
| Push | `tag` por referencia (X2). El payload no cambia de forma |
| Escrituras del envío y del cambio de mensajero | Sin cambio de contrato. Crean `ot_asignada` (§3.2) |

## 8. Migración: no hay

- **Nada de B5L pide esquema:**
  - los avisos, su clave y su cola de push ya están (0362);
  - los umbrales `dias_alerta_sin_recoger` y `dias_alerta_en_flit` existen desde el bloque 1;
  - `withLock` usa `system_locks`;
  - el historial y la línea de tiempo son lecturas.
  - No hay funciones de permiso nuevas: la búsqueda por placa usa `logistica.consola.ver` (§5.2).
- **`albert`:** no aplica. Si al medir en DEV la búsqueda por placa resulta lenta (R12), el índice de expresión sobre `vehicles.plate` va en una migración nueva (`NNNN_…`, número al integrar) y entonces sí pasa por `albert`.

## 9. Partición y archivos

**Orden.**
1. **B5L F0**, contract-first y en serie, sobre este worktree.
2. **Servicios de B5L**, en dos tandas:
   - primero lo que solo depende del bloque 1 (`ot_asignada`, `conteo`, `tag`, y las alertas `sin_recoger` y `ot_abierta`);
   - después, rebasado sobre develop **con B2a y N2**: historial, línea de tiempo y `alerta_en_flit`.
   - Si al terminar la primera tanda B2a o N2 no han entrado, B5L se abre en **dos PR** (B5L-1 y B5L-2), declarado en el cuerpo, en vez de esperar.
3. **B5U** en su worktree desde F0. Se rebasea al final sobre **B2b, B3U-b y B4-UI**, porque es el que reparte la consola.

Ningún archivo va en dos PR del bloque.

### 9.1 B5L — API (`danny`)

**F0 (un agente, en serie):**
- `packages/shared-types/src/flito-avisos.ts`: `ETAPAS_LOGISTICA`, `EtapaLogistica`, `RUTA_CONSOLA_LOGISTICA`, `RUTA_ENTREGAS_CERRADAS`, `RutaAvisoLogistica`, `RUTA_AVISO_LOGISTICA` por etapa y `ConteoAvisosRespuesta` (§4)
- `packages/shared-types/src/flito-logistica-historial.ts` (nuevo, §5.1) y su línea en `packages/shared-types/src/index.ts`
- `packages/shared-types/src/flito-logistica.ts`: `CLASES_HITO_LINEA`, `ContextoHitoDto` y los tres campos del hito (§6.2). Usos en web (regla 7): `LineaTiempoDetalle.tsx` y `rotuloEvento.ts`
- `apps/api/src/modules/flito-logistica/flito-logistica-historial.routes.ts` (nuevo): la ruta con Zod, guardas, limitador y `no-store`; el servicio llega como stub
- `apps/api/src/modules/flito-logistica/flito-logistica.limitadores.ts`: `historialPlacaLimiter`
- `apps/api/src/app.ts`: el montaje de `/api/flito/logistica/historial`, antes del de `/api/flito/logistica`
- `apps/api/src/modules/flito-avisos/flito-avisos.routes.ts`: `GET /conteo`
- `apps/api/src/shared/middleware/frontera-enlace.ts`: `GET /api/flito/avisos/conteo` en `RUTAS_TRANSVERSALES`
- Los inventarios de rutas, los mismos que tocó el F0 de B2a (`ff751838`) para sus rutas:
  - `apps/api/src/modules/permisos/inventario.logistica-recogida.ts`;
  - `apps/api/src/modules/permisos/catalogo-operaciones.ts`;
  - `apps/api/__tests__/fixtures/permisos-rutas-reconducidas.ts`;
  - `apps/api/__tests__/services/frontera-enlace.centinela.test.ts`;
  - y los conteos de `apps/api/__tests__/services/permisos-catalogo.test.ts`.
  - Sin función nueva: la búsqueda va con `logistica.consola.ver` (`admin`, `auditor` y `proveedor`; §5.2); `conteo` es transversal.
- `contracts/openapi/flito-api.v1.yaml`: regenerado con `npm run contrato:generar`, nunca a mano

**Servicios** (`…/` = `apps/api/src/modules/flito-logistica/`):
- `…/flito-logistica-recogida.envio.ts`: `ot_asignada` por OT, y la patada después del commit (§3.2)
- `…/flito-logistica-recogida.asignacion.ts`: `ot_asignada` al mensajero nuevo, con `version` (§3.2)
- `…/flito-logistica-alertas.service.ts` (nuevo) y `…/flito-logistica-alertas.cron.ts` (nuevo) (§3.3)
- `apps/api/src/server.ts`: arranque y parada del cron de alertas (el despacho del push ya arranca desde la pieza P)
- `…/flito-logistica-historial.service.ts` (nuevo, §5.2)
- `…/flito-logistica.linea-tiempo.ts` (nuevo: lo extraído, la fusión y `claseDeHito`, §6)
- `…/flito-logistica.consulta.ts`: sale la línea de tiempo (re-export) y entra `filasDeTramites(ids, alcance)`
- `apps/api/src/modules/flito-avisos/flito-avisos.service.ts`: `contarAvisosNoVistos`
- `apps/api/src/modules/flito-avisos/flito-avisos-push.service.ts`: el `tag` por referencia (X2), y la toma del despacho lee `ref_id` si no lo hacía
- **De N2:** la lectura de «En FLIT» se **importa**, no se copia. Contrato fijado por S2 el 2026-12-13; lo implementa el paso de servicios de N2:
  ```ts
  // apps/api/src/modules/flito-logistica/flito-logistica-flit.service.ts
  export interface DocumentoEnFlitLeido {
    documentoId: string; tramiteId: string; companiaId: number;
    /** uuid de `flito_logistica_documentos.proveedor_logistica_id`: el dueño real de la LT; `null` = solo Operaciones (ADR-0039 §6.3). */
    proveedorLogisticaId: string | null;
    llegoEn: Date; dias: number; alerta: boolean;
  }
  export async function leerDocumentosEnFlit(
    tx: DbOrTx,
    opciones: { alcance: AlcanceResuelto; hoy?: string /* AAAA-MM-DD Bogotá */; companiaIds?: number[] },
  ): Promise<{ umbralAlerta: number; documentos: DocumentoEnFlitLeido[] }>
  ```
  - Actualizado por S2 antes de su PR (2026-12-13): `proveedorLogisticaId` pasó de `number | null` (siempre `null`) a `string | null`, con el dueño real. Con `companiaIds: []` devuelve vacío sin leer.
  - Entran los documentos `en_flit` sin línea viva en un tramo `registrado` o `en_ruta` (lo programado no cuenta).
  - `dias` = `diasDesdeEntrada(llegoEn, hoy, festivos)` de 1a, en días hábiles y en base 0 (0 = llegó hoy).
  - `alerta` = `dias >= diasAlertaEnFlit`, la misma regla `>=` que «sin recoger».
  - `GET /en-flit` de N2 arma su DTO con esta misma función. Por eso `alerta_en_flit` cuenta los `documentos` con `alerta` en el alcance de Operaciones, y la cifra coincide con la que se ve en «En FLIT» (P-B5-4).
  - Si N2 la cambia en sus servicios, S2 avisa antes de abrir su PR.

**Tests P1** (lista explícita, nunca el directorio). Se siguen las convenciones del bloque 1: `__tests__/db/*.pg.test.ts` para lo que necesita BD y `__tests__/services/*` para guardas y programación. `…` = `apps/api/__tests__`.
- `…/db/flito-logistica.recogida-avisos.pg.test.ts` (nuevo): un `ot_asignada` por OT del envío y a su mensajero, con su `cantidad`, organismo y clave; el push `pendiente` solo con el push encendido; en el cambio, el aviso es para el nuevo y no para el anterior; A → B → A crea un aviso nuevo para A; la réplica idempotente no duplica
- `…/db/flito-logistica.alertas.pg.test.ts` (nuevo):
  - `cantidad` = `poolHoy(...).cifras.conAlerta` y `ots[].alerta` en el mismo instante y alcance;
  - el global va a Operaciones; el líder de P recibe el conteo de P; el usuario de proveedor con solo `ver` no recibe nada; ni la compañía ni el organismo;
  - con cantidad 0, ningún aviso; dos corridas dejan un aviso;
  - `alerta_en_flit` solo a Operaciones (si N2 está en develop)
- `…/services/flito-logistica/alertas-cron.test.ts` (nuevo): fuera de la ventana, fin de semana, festivo, `ya_corrio_hoy` y sin candado
- `…/db/flito-logistica.historial-placa.pg.test.ts` (nuevo):
  - normaliza espacios, guion y minúsculas; encuentra `ABC12D`;
  - el orden y `truncado` en 20;
  - el proveedor no encuentra la placa de otro;
  - `actas` y `viajes` en `null` sin su función;
  - las claves exactas del DTO (sin propietario ni NIT);
  - destino y ubicación en sus casos;
  - un trámite que ya no está «aprobado» pero tiene documentos
- `…/services/flito-logistica.historial.routes.test.ts` (nuevo):
  - la compañía y quien no tiene la función reciben 403;
  - 400 `PLACA_INVALIDA` con la placa vacía, de 4, de 8 y con signos;
  - el 11.º intento en un minuto es 429;
  - `no-store`;
  - `logPiiAccess` `search` también con 0 resultados y sin la placa;
  - ningún log con la placa (espía del logger)
- `…/db/flito-logistica.linea-tiempo-tramite.pg.test.ts` (nuevo):
  - eventos de la licencia y la placa en la misma transacción → un hito «Licencia y placa»; en transacciones distintas → dos hitos;
  - `entrada` con placa y sin ella;
  - `envio_ot` con recogida, mensajero y proveedor;
  - `lote` de un tramo `cierre_ot`;
  - el cierre histórico se conserva;
  - nombres en `null` fuera del proveedor;
  - el orden, del más reciente al más antiguo
- `…/services/flito-logistica.linea-tiempo.test.ts` (existente; se ajustan sus dobles): guardas, 404 y `no-store` sin cambio
- `…/services/flito-logistica/avisos-push-despacho.test.ts` (existente): el `tag` por referencia
- `…/services/flito-avisos.test.ts` (existente): `GET /conteo` cuenta solo los propios y **no** llama a `logPiiAccess`
- Los inventarios del F0: `…/services/frontera-enlace.centinela.test.ts` y `…/services/permisos-catalogo.test.ts`

Más `npm run build -w packages/shared-types` y `NODE_OPTIONS=--max-old-space-size=8192 npm run build:api`.

### 9.2 B5U — web (`jiwoon`)

**Presupuesto del bundle** (el chunk de `/login` está en 31,4 de 32 KB):
1. `lib/api.ts` (que va en el entry, porque lo importa `auth.tsx`) **pierde** `avisosApi`, que pasa a `lib/avisosApi.ts` (X4). Ahí van también `conteo`, `historial` y los tres del push.
2. La campana es `lazy(() => import('./CampanaAvisos'))` dentro de `FlitTopbar`, y solo se monta si el usuario tiene alguna de las cuatro funciones de la spec (§9.1). `FlitTopbar` ya va en el chunk perezoso de `Layout`, así que la campana no toca el entry. Así tampoco engorda `Layout` para quien no la ve.
3. `BitacoraAvisos` es perezoso **dentro** de la campana: se abre poco.
4. `lib/push.ts` solo se importa de forma dinámica desde `auth.tsx`, y estática desde chunks perezosos (`ActivarAvisos`, la campana).
5. Ni `api.ts` ni `auth.tsx` importan valores nuevos de shared-types.
6. **Verificación:** `npm run build:web && npm run check:bundle`. El entry no puede crecer frente a la medida previa al cambio; se espera que baje.

**Cierre de sesión (F8, X5).** En `lib/auth.tsx` `logout`:
- **antes** de `clearToken()`, toma el token y lanza `void import('./push').then((m) => m.darDeBajaAlSalir(token)).catch(() => {})`;
- `darDeBajaAlSalir` hace el `unsubscribe()` local y un `POST /flito/avisos/push/suscripciones/baja` con `{ Authorization: 'Bearer <token>' }` como cabecera extra de `api.post`, que ya pisa la de `localStorage` (`api.ts:241`);
- es best-effort y nunca bloquea la salida;
- con un 401 (`SESSION_ENDED_EVENT`) no se hace nada.

**Resincronizar** al iniciar sesión: la campana lo hace una vez por sesión, solo para quien tiene `logistica.ruta.ver`, con el permiso `granted` y `flito-push:<userId>` en `activo`. `ActivarAvisos` vuelve a mirar al montar (§12.2 de la spec).
- Si el `subscribe()` sin gesto falla (iOS), queda el estado «listo» y la persona lo activa con un toque.

**La campana sondea `GET /conteo`** (X1), con las reglas de refresco del §9.4 de la spec. Pide `GET /` (la lista) al abrir el panel, y otra vez tras marcar vistos si el conteo cambió. El aviso para el lector de pantalla sale de `noVistos`.

**Archivos nuevos (sin choque):**
- `components/flito/logistica/etapas/`:
  - `etapasLogistica.ts`: el mapa `Record<EtapaLogistica, …>`, con la visibilidad por función. Las condiciones de hoy se **mudan** de `FlitoLogistica.tsx`; no se reinventan;
  - `EtapaEnCamino.tsx`: «Recogido, sin viaje» (`ViajesACliente` en un `FlitAcordeon`, solo si hay algo y con `logistica.traslado.registrar`) y `SeccionEnCamino`;
  - `EtapaEntregas.tsx`: los segmentos «En curso», con «Por despachar» y «En ruta», y «Cerradas» por la sub-ruta X3; debajo, «Todos los viajes» con `TabEntregas` plegado;
  - `useConsolaLogistica.ts`: facetas, actas, detalle y modales, que hoy viven en la página.
- `components/flito/logistica/historial/`:
  - `EtapaHistorial.tsx`;
  - `TarjetaTramiteHistorial.tsx`;
  - `useHistorialPlaca.ts`: el estado **vive en el cascarón**, para que el resultado siga al cambiar de etapa y se pierda al recargar. Nunca en storage ni en la URL.
- `components/flito/logistica/configuracion/`:
  - `MenuConfiguracion.tsx`: el portal, como `MenuFila`;
  - `entradasConfiguracion.ts`: una línea por entrada; B4-UI suma la suya;
  - `SubvistaConfiguracion.tsx`;
  - `ConfigParametros.tsx`: `ParametrosRecogida`, `OrganismosEnRuta` y `FestivosLogistica`, en solo lectura sin `operar`.
- La línea de tiempo: `components/flito/logistica/LineaTiempo.tsx` (presentación, la forma del §8.1) y `components/flito/logistica/lineaTiempoTextos.ts` (los títulos y detalles del §8.2 por `clase`).
- La campana:
  - `components/flit/CampanaAvisos.tsx`: el botón, el panel y `FilaAviso`. El `.punto` va con el par `--kit-naranja-boton` / `--kit-sobre-relleno`, por un modificador en el CSS del kit;
  - `components/flit/BitacoraAvisos.tsx`;
  - `components/flit/avisosTextos.ts`: el copy del §11 por tipo, que comparte `AvisosUsuario`. Es exhaustivo sobre `TipoAvisoUsuario` y tiene una salida genérica en tiempo de ejecución para un tipo desconocido.
- Clientes del API: `lib/avisosApi.ts`, `lib/push.ts` y `lib/historialLogisticaApi.ts`.
- `components/flito/ruta/ActivarAvisos.tsx`.
- E2E:
  - `e2e/tests/flito-logistica-consola-etapas.spec.ts`;
  - `e2e/tests/flito-avisos-push.spec.ts`;
  - `e2e/helpers/consolaLogistica.ts`: `abrirEtapa(page, etapa)` y `abrirConfiguracion(page, entrada)`.

**Archivos existentes, con su riesgo de choque:**

| Archivo | Qué le hace B5U | Choca con | Riesgo |
|---|---|---|---|
| `pages/FlitoLogistica.tsx` (412) | Pasa a ser el cascarón: cabecera, «Configuración», la tira y las `<Routes>` de etapas y sub-vistas. Su estado y sus manejadores se **mudan** a las etapas, sin reescribirlos | B3U-b (si toca actas o monta secciones aquí), B4-UI (pestaña temporal de Direcciones), B2b (una línea si monta «Hoy») | **Alto** |
| `components/flito/logistica/hoy/EtapaHoy.tsx` (739) | El copy de la KPI («Licencias pendientes de trámite», «Ver licencias pendientes»), y sale el acordeón de parámetros (l. 616-625) hacia «Configuración». El botón usa el `onVerLtPendientes` que ya existe | B2b (novedades y avance por OT en «Hoy»). Además está cerca del tope de 800 líneas | **Alto** |
| `components/flito/logistica/TabActas.tsx` | Se reutiliza en «Entregas» con un prop de segmento (por despachar, en ruta, cerradas en los últimos 30 días) | B3U-b (lo programado y «La transportadora entregó») | **Alto** |
| `pages/FlitoRuta.tsx` | Monta `ActivarAvisos`: la tarjeta debajo de los conflictos y la línea al final | B2b (reescribe «Mi ruta») | **Alto** |
| `components/flit/FlitTopbar.tsx` | La campana perezosa, entre el tema y el usuario | B2b, si PT6 (la advertencia al cerrar sesión) toca `salir` | Medio |
| `lib/auth.tsx` | `logout` con la baja del push | B2b (`purgarDatosDeCampo` en el mismo `logout`): se conservan los dos | Medio |
| `lib/api.ts` | Sale `avisosApi` (l. 724-731) | B2b (tipos de `MiRutaDto` y la purga) | Bajo-medio |
| `components/flito/logistica/TabTramites.tsx` | La acción de fila «Historial», que busca en memoria | — | Bajo |
| `components/flito/logistica/LineaTiempoDetalle.tsx` y `rotuloEvento.ts` | Carga, sus cuatro estados y `LineaTiempo`. `rotuloEvento` queda para `otro` | B2b (rótulos de sus eventos, si B2 los pinta) | Bajo-medio |
| `components/flit/AvisosUsuario.tsx` | Importa de `lib/avisosApi.ts` y usa la copy compartida. Su forma no cambia | — | Bajo |
| `components/flit/Pestanas.tsx` | `end?: boolean`, con `true` por defecto | — | Bajo |
| `App.tsx` | `/flito/logistica/*`, con el mismo PageSlug | — | Bajo |
| `apps/web/public/sw.js` | `push` con `waitUntil(showNotification)`: el copy del §12.4, `entrega_anulada` incluido y una salida genérica; `tag` del payload y `renotify: true`. `notificationclick` solo a la lista fija `['/flito/ruta']` y del mismo origen; lo demás abre `/flito/ruta`. `VERSION` pasa a `flit-sw-v2` | — (B2b no lo toca) | Ninguno |
| `content/ayuda/flito_logistica.md` y `flito_logistica_ruta.md` | La tabla del §4.1 de la spec, la campana y «Activar avisos» (gate `flit-ayuda-flito`) | B2b, B3U-b | Medio |
| `e2e/tests/flito-logistica*.spec.ts`, `logistica-bandeja-lt-pendientes.spec.ts`, `flito-viajes-masivo.spec.ts`, `flito-tramite-muerto.spec.ts`, `enlace-frontera-web.spec.ts`, `ayuda-capturas.capturas.spec.ts` (15; `jiwoon` confirma con un grep cuáles navegan por pestaña) | Navegan por pestaña: pasan a `abrirEtapa` o `abrirConfiguracion`. **El CI solo corre el spec del visor de PDF**, así que si se rompen nadie lo ve | B2b y B3U-b (specs nuevos o tocados) | Medio |
| `components/shell/navEntradas.ts` y `content/ayuda/catalogo.ts` | Solo si enlazan a una pestaña: `jiwoon` lo comprueba con un grep | — | Bajo |

**Sin cambios:** `ViajesACliente.tsx`, `TabEntregas.tsx` (solo se monta plegado y carga al abrirse), `bandeja/*` (se monta en `/hoy/licencias-pendientes`), `consolaLogistica.tsx` y `TabMotivosLlegada.tsx`.

**Rutas de la web:**
- `/flito/logistica` redirige a la primera etapa visible;
- `/hoy`, `/hoy/licencias-pendientes`, `/en-camino`, `/en-flit`, `/entregas`, `/entregas/cerradas` y `/historial`;
- `/configuracion/:entrada`;
- una ruta desconocida o no visible va a la primera etapa visible, con el aviso de página de la regla 2.

**P1 web:**
- `npm run typecheck -w apps/web`, `npm run lint` y `npm run build:web && npm run check:bundle`;
- los dos specs nuevos;
- los specs existentes que se ajustan, corridos filtrados.

## 10. Para `william` — PII y superficie

| Dónde | Qué queda | Mitigación |
|---|---|---|
| `POST /historial/buscar` | La placa (cuasi-PII) en el **body**. La respuesta trae el nombre de la compañía (persona natural posible) | Busca quien ve la consola: `logistica.consola.ver` (`admin`, `auditor` y el `proveedor`, este con su alcance), nunca el mensajero (tiene `logistica.documento.ver` por el `apoyo` de «Mi ruta», no la consola: 403). Y el alcance de la tabla (`condicionTramitesLogistica`). La compañía queda fuera (P-B5-5). DTO sin propietario, NIT ni VIN. `logPiiAccess` `search` en toda búsqueda. La placa no va en logs, errores ni `motivo`. Limitador de 10 por minuto. No expone nada que la tabla del mismo alcance no muestre ya: el limitador es de carga, y el control es la función, el alcance y el rastro |
| `GET /avisos/conteo` | Un número | Transversal, solo del usuario del token, sin PII. Por eso no registra (X1) |
| `GET /avisos` (lista) | Nombres de compañía | Se pide solo al abrir el panel. El registro de `registrarLecturaCompania` queda en las vistas reales |
| Línea de tiempo | Nombres de usuarios de FLIT o del proveedor, organismos y compañías | Las reglas de hoy (`ajenoAlProveedor`). Nada del titular. Tramos sin costo |
| Push (`sw.js`) | Tipo, cantidad, alias del organismo y `tag` por referencia (un uuid opaco) | Sin compañía (ya en `payloadPushAviso`). `notificationclick` con lista fija y el mismo origen |
| Suscripción | El `endpoint` (una capacidad) | El permiso se pide solo con un gesto. Baja en el cierre de sesión explícito, con el token tomado antes de borrarlo. Con un 401 se conserva (X5: los avisos no llevan PII y abrir pide iniciar sesión). Revisar si se acepta |
| `localStorage` | `flito-push:<idUsuario>` con un estado | Id interno opaco. Nunca la placa (el historial vive en memoria) |
| Dependencias | Ninguna nueva | `npm audit`: N/A si no cambia `package*.json` |

Disparan el gate en B5L las **rutas nuevas** y la **cuasi-PII**. En B5U, `sw.js`, la suscripción y el almacenamiento local.

## 11. Riesgos

| # | Riesgo | Mitigación |
|---|---|---|
| R1 | **Dependencia de B2a y N2:** `logistica_destino`, los eventos de la ruta con `payload.otId`, los días en FLIT y los eventos de tramo y recepción | Dos tandas o dos PR (§9). En la línea de tiempo, lo que falte cae en `otro` y lo suma quien entre segundo. `alerta_en_flit` nunca con una definición propia |
| R2 | **Refactor de `FlitoLogistica.tsx`:** regresiones en flujos que se mudan (actas, viajes, trámites, modales) | Se muda; no se reescribe. Los specs existentes, ajustados a la navegación, son la regresión |
| R3 | **Choques** con B2b, B3U-b y B4-UI | Tabla del §9.2. B5U se rebasea al final |
| R4 | **Presupuesto del entry** (31,4 de 32 KB) | §9.2: el entry no debe crecer. `check:bundle` en P1 y en el gate |
| R5 | **Volumen de `pii_access_log`** por el sondeo de la campana | X1 |
| R6 | **El aviso de SOAT e Impuestos puede no ver un retiro** si el usuario tiene más de 50 avisos sin ver de logística: `GET /` corta en 50 y `AvisosUsuario` filtra en el cliente. Ya pasaba; el volumen de logística lo agrava | El retiro sigue en la campana y en «Ver todos». **Decidido por el equipo (§12): entra en B5.** B5L añade `GET /?tipo=solicitud_retirada` (un enum, sin PII) y B5U lo usa en `AvisosUsuario` |
| R7 | **Alertas apiladas:** una por día hábil si nadie las mira | Se acepta (cada una trae la cifra de su día). No se reemplazan |
| R8 | **Ventana del cron perdida:** ese día no hay alerta | Aceptado en el §13.4 del diseño. «Hoy» las sigue calculando al leer |
| R9 | **iOS puede exigir un gesto** para `subscribe()` al resincronizar | Queda en «listo» y la persona lo activa con un toque |
| R10 | **La fusión depende del `now()`** de la transacción | Test del §9.1. Si un emisor pasa `createdAt` desde JS, salen dos hitos: es cosmético |
| R11 | **Universo del historial:** trámites cuyo `flit_estado` dejó «aprobado» | Entran por sus documentos (§5.2). `danny` lo contrasta con datos de DEV |
| R12 | **Búsqueda sin índice** (la expresión sobre `vehicles.plate`) | El mismo costo que el buscador de hoy, con el limitador. Si en DEV pasa de unos 100 ms, índice de expresión en una migración nueva (`albert`) |
| R13 | **Unos 15 specs E2E rompen en silencio** (el CI no los corre) | Se ajustan en B5U (§9.2), con el helper de navegación |
| R14 | **`RUTA_AVISO_LOGISTICA` y `entrega_anulada`** (N2) | Quien entre segundo alinea (§2). `avisosTextos.ts` y `sw.js` ya traen su copy |
| R15 | **`EtapaHoy.tsx` cerca de 800 líneas** (739), y B2b le suma | B5U le quita el acordeón. Si aun así pasa del tope, se parte (gate `lint`) |
| R16 | **Tope de 800 en el cascarón y las etapas** | Una etapa por archivo y el estado compartido en `useConsolaLogistica.ts` |

## 12. Notas operativas

**`danny`:**
- F0 en serie (§9.1); después los servicios en el orden del §9.
- Cada regla con su etiqueta en un comentario, para encontrarla con un grep: `[P-B5-1]` … `[P-B5-6]`, `[X1]` … `[X5]`.
- Si el código de B2a o N2 contradice este delta (los nombres de sus eventos, la función de «En FLIT», `logistica_destino`), devuelve `HANDOFF bloqueado` con la pregunta. Nada de inventar la regla.
- Confirma tres cosas: que el cambio de mensajero sube `version` (§3.1), que los inserts de eventos usan `defaultNow()` (§6.3) y los valores de origen y destino del tramo (§5.1).

**`jiwoon`:**
- Worktree propio desde F0, rebasado al final (§9).
- Los cuatro estados de cada vista y del acordeón de la línea de tiempo (§13 de la spec).
- Solo `otId`, uuids y etapas en la URL. La placa, en memoria.
- P10: un `vite` por worktree, y se cierra antes del HANDOFF.

**`max` (gate B por PR):**
- P1 = las listas del §9.1 (B5L) y del §9.2 (B5U).
- Mutantes de B5L (3, con lógica condicional):
  1. al grupo del proveedor se le pasa `SIN_ENLACE` en lugar de su alcance → debe caer el test del líder de P en `alertas.pg.test`;
  2. sale la condición `esDiaHabil` del latido → debe caer el caso del festivo en `alertas-cron.test`;
  3. sale `condicionTramitesLogistica(alcance)` de la búsqueda por placa → debe caer «el proveedor no encuentra la placa de otro» en `historial-placa.pg.test`.
- B5U: `mutantes: no aplica — UI`.

**`albert`:** no aplica; no hay migración (§8). Solo entra si R12 obliga al índice.

**`adiris` (deltas de copy que este delta fija):**
- el 400 dice «Revise la placa: use de 5 a 7 letras y números.», porque «use solo letras y números» no cubría el largo;
- el 429 se queda como está («Espere un minuto»: la ventana es de 1 minuto);
- el acordeón «Línea de tiempo», cerrado y sin cargar, dice «Último movimiento: {fecha}»; cargado, el título del último hito, la fecha y el conteo;
- la sub-ruta `/entregas/cerradas` (X3).

**El hilo (cerrado el 2026-12-13 por el equipo, por delegación de David):**
- **`payload.otId` en los eventos de B2a (§2):** pedido enviado a S1. Lo implementa `danny` en B2a, en los eventos de marcar y de cerrar la OT.
- **R6: sí, entra en B5.**
  - B5L añade a `GET /api/flito/avisos` el filtro opcional `?tipo=`. Zod lo valida contra el enum de tipos existentes, sin PII, y mantiene el mismo registro PII que el `GET /` actual.
  - B5U lo usa en `AvisosUsuario` para leer `solicitud_retirada` aparte.
  - Motivo: el volumen de avisos de logística de esta Épica empeora un corte que ya existía. Un defecto que este cambio agrava se corrige en el mismo ciclo (P9), no se deja como deuda.
- **Copy:** se aceptan los cuatro deltas de copy de arriba. En esos cuatro puntos manda este delta sobre la spec UX.
- **Orden de entrada:** por defecto B3U-b → B4-UI → B5U. Si cambia, quien entre segundo adapta `entradasConfiguracion.ts` y `RUTA_AVISO_LOGISTICA`.
- **X5:** el equipo la acepta. `william` la confirma en el gate; si pide formalizarla, se escribe el ADR en `Propuesto` (§13).
- **Una sola regex de placa:**
  - B2a define `RE_PLACA_EXTRA` (`/^[A-Z0-9]{5,7}$/`).
  - Si B5L arranca antes de que B2a esté en develop, define `RE_PLACA_LOGISTICA` con la misma expresión.
  - Al rebasear sobre B2a, queda una sola fuente: `RE_PLACA_LOGISTICA`, con `RE_PLACA_EXTRA` como alias. Lo hace quien entre segundo.
- **Lo que `danny` confirma en B5L:** que el cambio de mensajero sube `version`. B2a confirma por su lado los valores de origen y destino del tramo de cierre y el `defaultNow()` de los eventos.

## 13. ADR: no aplica

Extiende ADR-0049 §7 y ADR-0062 (f) e (i), y el diseño principal, sin un precedente nuevo:
- `GET /conteo` es una lectura más del mismo módulo;
- el `tag` por referencia cumple la spec aprobada;
- las etapas en la URL siguen la regla 14.

Si `william` pide formalizar la política «baja del push solo en el cierre de sesión explícito» (X5), se escribe un ADR en `Propuesto` y lo decide el Líder Técnico.
