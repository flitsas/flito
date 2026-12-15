# ADR-0065 — Viajes adicionales con causal y gestor, catálogo único «Motivos de viaje» y «Mes del proveedor» (Logística FLITO)

- **Estado:** Propuesto. Decisiones de producto cerradas con David el 2026-12-15. Sin preguntas abiertas.
- **Fecha:** 2026-12-15
- **Contexto de trabajo:** Épica #15055, bloque **B3**. Módulo FLITO `flito-logistica` (`/api/flito/logistica`), no el legacy.
- **Relacionados:** ADR-0064 (muro de la cuenta), ADR-0063 (catálogo editable), ADR-0062 (tramos y medios), ADR-0041 §13
  (costo de proveedor), ADR-0039 (el proveedor no ve precios), ADR-0017 (bloqueo del trámite). No reemplaza ninguno.

Las rutas de código abreviadas (`viajes.service.ts`, `motivos.service.ts`…) son de `apps/api/src/modules/flito-logistica/`,
con el prefijo `flito-logistica-`.

## Decisiones cerradas (David, 2026-12-15)

| # | Tema | Decisión |
|---|---|---|
| P1 | Cómo se fija el valor | Conviven el monto a mano y la tarifa vigente |
| P2 | Qué muestra el mes | Lo cobrado al cliente, rotulado así. Es solo de consulta. No se pide el costo del proveedor |
| P3 | Terceros | Grupo aparte «Hechos por terceros», con la transportadora y su total |
| P4 | Envío ya cobrado por paquetería o correo | Se avisa al registrar. No se impide |
| P5 | Trámite liquidado o facturado | Sigue bloqueado |
| P6 | FLITO deja de gestionar un trámite con viajes | No se puede quitar de la cuenta. Si la compañía se apaga o el trámite se anula, la línea sale como «No se cobra» y no suma |
| P7 | Fecha y cambios | Solo la fecha de registro. El mes es vivo. Los viajes no se editan |
| P8 | Catálogo | Uno solo, «Motivos de viaje», que marca dónde se usa cada motivo |
| P9 | «Otro» | Exige texto solo en viajes adicionales |
| P10 | Viajes ya registrados | Conservan su causal, gestor «Sin registrar», y no salen en ningún mes |
| P11 | Financiera | Ve el mes, y nada más de Logística |
| P12 | Quién hace el viaje | El proveedor o un tercero. FLITO no tiene mensajeros propios. Se sugiere el proveedor de la compañía y se puede cambiar por otro activo |
| P13 | Masivo | Cada placa toma el proveedor de su compañía; sin proveedor, se rechaza. Se puede fijar uno para la tanda. Acepta Entregado y Aprobado |
| P14 | Valor cero | Prohibido en las tres entradas (detalle, masivo y muro), también si la tarifa copiada es cero |
| P15 | Desde el muro | Solo en filas «Ya entra» |

Cinco ajustes aprobados entran en el PR 1:

- **Dirección del viaje manual al cliente.** Usa la predeterminada de la libreta. Si no hay, sale sin dirección.
- **Libreta de una compañía apagada.** Con logística pendiente, el proveedor solo la ve.
- **Cambio de proveedor de una compañía.** Pasan todos los documentos sin entregar, no solo la licencia de tránsito. Los de un acta
  abierta o una recogida en curso los termina el proveedor anterior (R43).
- **«Ver viajes adicionales» en el ⋮ del muro.** Abre el detalle del trámite, también si está Entregado: sin eso, un viaje de un
  trámite Entregado no se podría quitar desde ninguna pantalla.
- **Aviso sin mensajeros en «Mandar a recoger» (bloque B5).** Dice de qué depende la lista. No cambia quién sale en ella.

## Contexto

La Épica pide un «valor suelto»: monto, proveedor y causal, sumado aparte de la tarifa y listado en el mes del proveedor. David
decidió el 14-dic que el valor suelto **es** un viaje adicional, que «Motivos de llegada» pasa a ser un solo catálogo y que el
mes va en la etapa «Cuenta», junto al muro.

### Estado actual

| Tema | Cómo es hoy | Dónde |
|---|---|---|
| Viajes adicionales | Una fila por viaje, del número 2 en adelante. El 1 es la tarifa | `db/schema/flito-logistica-viajes.ts:20-50` |
| Valor | `inicial` copia la tarifa; `manual` es un monto a mano. El cero se admite en el API, en la base y en la pantalla | `viajes.service.ts:170-196`; `viajes.routes.ts:43`; `lib/viajesMasivo.ts` (`errorDeValor`) |
| Causal | Cuatro claves fijas en código y en un CHECK. «Otro» exige texto | `shared-types/src/flito-viajes-logistica.ts:16-24`; 0199 |
| Quién lo hace | **No se guarda** | — |
| Cobro | `valor = (líneas de traslado que cobran, o la tarifa si no hay) + Σ viajes adicionales`. Si FLITO no gestiona, los viajes se ignoran | `flito-liquidacion.service.ts:512-535` |
| Sello | Los viajes se congelan en `detalle.logistica.viajes`, leídos con el trámite bloqueado | `flito-liquidacion.service.ts:906-914` |
| Reporte de costos | Sin liquidar suma la tabla viva; liquidado lee el sello | `finanzas.service.ts:309, 362-365` |
| Quitar un viaje | Borrado físico con rastro en `audit`. No se edita | `viajes.service.ts:202-212` |
| Masivo | Hasta 200 placas con monto a mano, solo trámites Aprobado | `viajes.service.ts:233-296` |
| Doble clic | El masivo lleva `Idempotency-Key`. El registro de uno **no** | `viajes.routes.ts:102-115, 136-178` |
| Motivos de llegada | Por qué un documento pasa por FLIT. Nombre único; `clave` solo en los dos del sistema | `db/schema/flito-logistica-traslados.ts:27-47`; 0276, 0363 |
| Costo del proveedor | Fijo por trámite. Los viajes adicionales no lo cambian | `finanzas.costos-proveedor.ts:17-22` |
| Dirección del viaje manual | Usa la dirección de la ficha de la compañía | `traslados.service.ts:137, 226` |
| Libreta con la compañía apagada | El proveedor la lee y la edita mientras haya logística pendiente | `flito-logistica.alcance.ts:88-108`; `direcciones.routes.ts` |

Los datos de PDN no se consultaron. En la BD demo hay 6 viajes, todos a mano y sin liquidar.

## Alternativas

### A. Unificar el catálogo

| Opción | A favor | En contra | Esfuerzo | Riesgo |
|---|---|---|---|---|
| **A1 — La tabla actual crece con «dónde se usa»** (elegida) | Un catálogo y una pantalla. Los ids y el histórico no se mueven. Cada selector muestra lo suyo | La tabla y la ruta conservan el nombre interno `motivos_llegada` | M | Bajo |
| A2 — La tabla actual sin distinguir uso | Lo más simple | El mensajero vería «Segunda entrega» al pasar por FLIT. Contradice P8 | S | Medio |
| A3 — Tabla nueva y migrar los de llegada | Nombres limpios | Mueve FKs de dos tablas de campo y rompe los pods viejos durante el despliegue | L | Alto |

La FK va por `id`. Aquí `clave` significa «del sistema» y tres consultas excluyen lo que la tiene.

### B. Guardar gestor, proveedor y causal

| Opción | A favor | En contra | Esfuerzo | Riesgo |
|---|---|---|---|---|
| **B1 — Columnas en `flito_tramite_viajes_logistica`** (elegida) | La liquidación, el reporte, la bolsa y la Torre ya suman esta tabla: el cobro no cambia | Las filas viejas quedan sin gestor (P10) | M | Bajo |
| B2 — Tabla nueva de «valores sueltos» | Aísla lo nuevo | Segunda fuente de cobro que hay que sumar en cuatro sitios | L | Alto |
| B3 — Un traslado con medio `tercero` | Reusa los tramos | Un tramo exige documentos, acta y ruta. `tercero` hoy cobra $0 | L | Alto |

### C. Calcular el mes

| Opción | A favor | En contra | Esfuerzo | Riesgo |
|---|---|---|---|---|
| **C1 — Consulta en vivo por fecha de registro** (elegida) | Sin tabla ni cron. Siempre cuadra con los viajes | Un mes pasado cambia si se quita un viaje (aceptado en P7) | S | Bajo |
| C2 — Cierre mensual congelado | El mes no cambia | Estado, permiso y proceso que nadie pidió | L | Medio |
| C3 — Leer los sellos de liquidación | Lo cobrado exacto | No sale lo que aún no se liquida | M | Alto |

### D. Que nadie quite de la cuenta mientras se registra un viaje (P6)

| Opción | A favor | En contra |
|---|---|---|
| **D1 — Registrar toma la compañía `FOR SHARE` y después el trámite** (elegida) | Quitar ya toma la compañía `FOR NO KEY UPDATE`: las dos acciones se ponen en fila sin bloqueos nuevos en quitar | Una lectura más al registrar |
| D2 — Quitar bloquea también el trámite | Más directo de leer | Cierra ciclos: liquidar y vincular toman el trámite antes que la compañía; registrar un traslado, la compañía antes que el trámite. Cualquier orden choca con uno |

## Decisión y justificación

**A1 + B1 + C1 + D1.** Se extiende lo que existe y no cambia ninguna fórmula de cobro.

## Diagrama de secuencia

```mermaid
sequenceDiagram
  actor Op as Operador
  participant W as Web (detalle, PR 1 · muro, PR 2)
  participant R as viajes.routes
  participant S as viajes.service
  participant DB as PostgreSQL
  actor Fin as Financiera

  Op->>W: «Registrar viaje adicional…»
  W->>R: GET /viajes/opciones + GET /tramites/:id/viajes
  R-->>W: causales, proveedores, proveedor sugerido, tarifa de hoy, aviso de envío externo
  W->>R: POST /tramites/:id/viajes (Idempotency-Key)
  R->>S: registrar(tramiteId, entrada, usuario, clave)
  S->>DB: tx: compañía FOR SHARE → trámite vivo FOR UPDATE
  S->>DB: clave ya usada → la misma respuesta, sin otra fila
  S->>DB: no liquidado · FLITO gestiona · causal y proveedor vigentes · valor > 0
  S->>DB: INSERT viaje (MAX + 1) + guardar la clave
  R->>DB: audit (sin placa ni texto libre)
  R-->>W: 201
  Fin->>R: POST /viajes/mes/buscar (PR 2)
  R-->>Fin: líneas del mes y total «Cobrado a clientes»
```

## Reglas

### Registrar y quitar

| # | Regla | Error |
|---|---|---|
| R1 | Un viaje nuevo lleva valor, causal y gestor | 400 `DATOS_INVALIDOS` |
| R2 | `manual` exige un valor mayor que cero | 400 `VALOR_REQUERIDO` «Escriba el valor» |
| R3 | `inicial` copia la tarifa de logística de hoy. Sin tarifa, como hoy | 422 `TARIFA_LOGISTICA_NO_CONFIGURADA` |
| R4 | Una tarifa en cero no se copia | 422 `TARIFA_EN_CERO` «La tarifa de la compañía está en $0. Escriba el valor» |
| R5 | La causal está activa, sirve para viaje adicional y no es del sistema | 422 `CAUSAL_NO_DISPONIBLE` |
| R6 | Una causal con `exige_detalle` («Otro») pide texto. Solo aquí; al pasar por FLIT la nota sigue opcional | 400 `CAUSAL_REQUERIDA` «Escriba la causal» |
| R7 | Gestor `proveedor`: un proveedor de logística activo. Se sugiere el de la compañía y se puede cambiar | 422 `PROVEEDOR_NO_DISPONIBLE` |
| R8 | Gestor `tercero`: el nombre de la transportadora. Nunca proveedor y transportadora a la vez | 400 `TRANSPORTADORA_REQUERIDA` |
| R9 | Con liquidación (también facturada) no se registra ni se quita | 409 `TRAMITE_LIQUIDADO` |
| R10 | Si FLITO no gestiona la logística del trámite, no se registra | 409 `LOGISTICA_AUTOGESTIONADA` |
| R11 | La misma `Idempotency-Key` devuelve la misma respuesta y no crea otro viaje | — |
| R12 | Si el trámite tiene una línea viva cobrada por paquetería o correo, se avisa antes de confirmar. No se impide | — |
| R13 | Un viaje no se edita. Se quita y se registra de nuevo | — |
| R14 | La fórmula de cobro no cambia | — |

### Masivo

| # | Regla | Error por placa |
|---|---|---|
| R15 | Acepta trámites Entregado y Aprobado, vivos y no retenidos (`estadoPoolSql` + `TRAMITE_VIVO()`) | `NO_ENCONTRADO` |
| R16 | Una placa con varios trámites elegibles no se registra; se listan | `VARIOS_TRAMITES_APROBADOS` (el código se conserva; el copy dice «varios trámites») |
| R17 | Por defecto, cada placa toma el proveedor de su compañía | `SIN_PROVEEDOR` si no tiene |
| R18 | Se puede fijar para toda la tanda un proveedor o un tercero | — |
| R19 | El valor es mayor que cero | `VALOR_INVALIDO` |
| R20 | Reintentar con la misma clave no repite lo creado, aunque el primer intento se cortara a la mitad | — |
| R21 | Cada creado dice si el trámite ya tenía un envío externo cobrado | — |

### Dejar de gestionar (P6)

| # | Regla | Error |
|---|---|---|
| R22 | Con viajes adicionales no se quita de la cuenta, ni desde el muro ni desde Trámites. `EN_RECOGIDA` se evalúa primero | 409 `CON_VIAJES_ADICIONALES` «No se puede quitar: el trámite tiene viajes adicionales. Quítelos primero en el detalle del trámite» |

### Catálogo «Motivos de viaje»

| # | Regla | Error |
|---|---|---|
| R23 | Cada motivo marca dónde se usa: al pasar por FLIT, en viajes adicionales o en ambos. Al menos uno | 422 `MOTIVO_SIN_USO` |
| R24 | Cada selector muestra solo sus motivos activos | — |
| R25 | Los dos del sistema no cambian de uso, de nombre ni de estado | 409 `MOTIVO_LLEGADA_DEL_SISTEMA` |
| R26 | Quitar un uso o desactivar no toca lo registrado. Un cierre de ruta en cola con ese motivo se acepta, como hoy uno desactivado | — |
| R27 | `exige_detalle` no se edita desde la pantalla | — |
| R28 | Un viaje anterior a B3 muestra su causal de siempre, aunque el catálogo cambie. Un sello viejo se lee igual. Gestor: «Sin registrar» | — |

### Mes del proveedor

| # | Regla |
|---|---|
| R29 | La línea entra por `registrado_en`, desde las 00:00 del día 1 hasta las 00:00 del día 1 siguiente, en America/Bogota |
| R30 | La cifra es lo cobrado al cliente, sin GMF, rotulada «Cobrado a clientes». Incluye lo registrado y aún sin liquidar |
| R31 | Los viajes de terceros van en «Hechos por terceros», con su transportadora y su total. No suman en ningún proveedor |
| R32 | Los viajes sin gestor no salen en ningún mes |
| R33 | Una línea sale como «No se cobra» y no suma si: **(a)** el trámite está liquidado y el viaje no está en su sello; o **(b)** no está liquidado y FLITO no lo gestiona, o el trámite está anulado o abortado. Un **revocado** suma, como en el Reporte de costos (`sumaEnFinanzasEn`) |
| R34 | El total suma todo el mes, no solo la página |
| R35 | Un mes sin líneas responde 200 con lista vacía y total 0 |
| R36 | El mes no crea, no edita ni quita. Exige `finanzas.reporte_costos.ver` y un usuario sin enlace |
| R37 | Quien no tiene otras funciones de Logística ve solo el mes dentro de «Cuenta» |

### Muro

| # | Regla |
|---|---|
| R38 | La fila muestra cuántos viajes adicionales tiene, su total y el último |
| R39 | «Registrar viaje adicional» se ofrece solo en filas «Ya entra» sin liquidar. Lo calcula el servidor (`viajeBloqueado`) |

### Ajustes de B2

| # | Regla | Error |
|---|---|---|
| R40 | El viaje manual al cliente copia al acta la dirección predeterminada activa de la libreta. Si no hay, el acta sale sin dirección. Nunca cae a la ficha. Hacia FLIT no cambia | — |
| R41 | Con la logística de la compañía apagada, el proveedor no crea, edita, desactiva ni cambia la predeterminada. Tampoco con «Guardar para la próxima» al programar una entrega. Sigue viendo la libreta y programando entregas | 403 `LIBRETA_SOLO_LECTURA` |
| R42 | Una compañía ajena sigue respondiendo 403 «Sin permisos». Con la logística encendida, y para Operaciones, nada cambia | — |
| R43 | Al cambiar el proveedor de una compañía pasan al nuevo los documentos sin entregar, de cualquier tipo. No pasan los de un acta abierta ni los que siguen en una OT de recogida viva: si pasaran, el mensajero que los lleva dejaría de verlos (`flito-logistica.consulta.ts` filtra por dueño) y lo entregado quedaría a nombre de otro (ADR-0039 §6.3). Lo que no se recoge o no se entrega llega después al proveedor vigente. Con la logística apagada, solo los trámites agregados a la cuenta | — |

## Contrato de endpoints

Prefijo `/api/flito/logistica`. Ninguna función nueva. Las respuestas con dinero van con `Cache-Control: no-store`.

| PR | Método y ruta | Guardas | Qué cambia |
|---|---|---|---|
| 1 | `GET /motivos-llegada` | las de hoy | El DTO suma `usaEnLlegada`, `usaEnViajeAdicional`, `exigeDetalle`. `?soloActivos=true` devuelve solo los de llegada |
| 1 | `POST`, `PATCH /motivos-llegada[/:id]` | las de hoy | Aceptan los dos usos |
| 1 | `GET /viajes/opciones` **(nueva)** | `soloSinEnlace()`, `logistica.viajes.registrar` | `{ causales: { id, nombre, exigeDetalle }[], proveedores: { id, nombre }[] }` |
| 1 | `GET /tramites/:tramiteId/viajes` | las de hoy | Causal, gestor, `proveedorSugerido` y `envioExterno` |
| 1 | `POST /tramites/:tramiteId/viajes` | las de hoy | Cuerpo nuevo e `Idempotency-Key` |
| 1 | `POST /viajes/masivo` | las de hoy | Causal y gestor comunes. `creados[].envioExterno: boolean` |
| 1 | `POST /recogida/muro/quitar` y `POST /flito/tramites/:id/revocar-autogestion` | las de hoy | 409 `CON_VIAJES_ADICIONALES` |
| 1 | `GET /direcciones/companias/:companiaId` | las de hoy | Suma `soloLectura: boolean` |
| 1 | Las cuatro escrituras de la libreta y `POST /entregas-programadas` con `guardar: true` | las de hoy | 403 `LIBRETA_SOLO_LECTURA` |
| 2 | `POST /viajes/mes/buscar` **(nueva)** | `soloSinEnlace()`, `finanzas.reporte_costos.ver` | El mes |
| 2 | `POST /recogida/muro/buscar` | las de hoy | Cada fila suma `viajesAdicionales` y `viajeBloqueado` |

### Cuerpos (Zod `.strict()`)

```ts
type Gestor = { gestor: 'proveedor'; proveedorId: string /* uuid */ } | { gestor: 'tercero'; transportadora: string /* 1..120, trim */ };
type Precio = { modo: 'inicial' } | { modo: 'manual'; valor: number /* > 0, 2 decimales, numeric(14,2) */ };
type RegistrarViajeCuerpo = Precio & Gestor & { motivoId: string; motivoDetalle?: string /* 1..300 */ };

type ViajesMasivoCuerpo = { items: { placa: string; valor: number }[]; motivoId: string; motivoDetalle?: string }
  & ({ gestor: 'proveedor_de_la_compania' } | Gestor);

type BuscarMesProveedorCuerpo = { mes?: string /* YYYY-MM; por defecto, el actual en Bogotá */; pagina?: number }
  & ({ gestor: 'proveedor'; proveedorId: string } | { gestor: 'tercero' });
```

La pantalla del mes hace dos llamadas: el proveedor elegido y los terceros. La de terceros trae la lista para el selector.

### DTOs en `packages/shared-types`

```ts
// PR 1 · flito-viajes-logistica.ts
export const GESTORES_VIAJE = ['proveedor', 'tercero'] as const;
export type GestorViaje = (typeof GESTORES_VIAJE)[number];
/** Las claves de antes de B3: solo para leer filas y sellos viejos. `MOTIVO_VIAJE_LOGISTICA_LABEL` se conserva. */
export type MotivoViajeLegado = 'devolucion' | 'segunda_entrega' | 'documento_faltante' | 'otro';

export interface ViajeLogistica {
  id: string; numero: number; modo: ModoPrecioViaje; valor: number; tarifaVigente: number | null;
  /** null = registrado antes de B3. `motivoNombre` viene siempre. */
  motivoId: string | null; motivoNombre: string; motivoDetalle: string | null;
  /** null = «Sin registrar». */
  gestor: GestorViaje | null; proveedorId: string | null; proveedorNombre: string | null; transportadora: string | null;
  registradoPorId: number | null; registradoPorNombre: string | null; registradoEn: string;
}
/** Un sello viejo trae `motivo` y no los campos nuevos. Se lee con `nombreMotivoViaje(v)`. */
export type ViajeLogisticaSellado =
  Omit<ViajeLogistica, 'registradoPorId' | 'motivoId' | 'motivoNombre' | 'gestor' | 'proveedorId' | 'proveedorNombre' | 'transportadora'>
  & Partial<Pick<ViajeLogistica, 'motivoId' | 'motivoNombre' | 'gestor' | 'proveedorId' | 'proveedorNombre' | 'transportadora'>>
  & { motivo?: MotivoViajeLegado };

// ViajesLogisticaDeTramite suma:
proveedorSugerido: { id: string; nombre: string } | null;   // null si la compañía no tiene o está inactivo
envioExterno: { medio: 'paqueteria' | 'correo_externo'; transportadora: string | null; valor: number } | null;
bloqueo: 'liquidado' | 'facturado' | null;                  // `liquidado` se conserva; la pantalla distingue si se puede reversar

// PR 1 · flito-logistica-direcciones.ts, en DireccionesCompaniaDto
soloLectura: boolean;

// PR 2 · flito-viajes-logistica.ts
export interface LineaMesProveedorDto {
  viajeId: string; tramiteId: string; idFlit: string; placa: string | null; companiaNombre: string | null;
  motivoNombre: string; motivoDetalle: string | null; transportadora: string | null;
  valor: number; registradoEn: string;
  /** Presente = «No se cobra»: no suma en `totalCobrado`. */
  noSeCobra?: 'cliente_gestiona' | 'tramite_anulado' | 'fuera_de_liquidacion'; // el último: se liquidó sin este viaje (R33 a)
}
export interface MesProveedorDto {
  generadoEn: string; mes: string; gestor: GestorViaje; proveedor: { id: string; nombre: string } | null;
  totalCobrado: number; cantidad: number; // `cantidad` cuenta todas las líneas, también las que no se cobran
  lineas: LineaMesProveedorDto[]; pagina: number; porPagina: number /* 50 */;
  /** Los activos y los que tienen líneas en ese mes. */
  proveedores: { id: string; nombre: string; activo: boolean }[];
}

// PR 2 · flito-logistica-recogida.ts, en FilaMuroCuentaDto
/** null si quien lee no tiene `logistica.viajes.ver` o si FLITO no gestiona el trámite. */
viajesAdicionales: { cantidad: number; total: number; ultimo: Pick<ViajeLogistica,
  'valor' | 'motivoNombre' | 'motivoDetalle' | 'gestor' | 'proveedorNombre' | 'transportadora'> | null } | null;
viajeBloqueado: 'liquidado' | 'facturado' | 'no_entra' | null;
```

`envioExterno` sale de la línea de traslado más reciente del trámite con `concepto_precio = 'costo_externo'`, `precio > 0`, sin
anular ni devolver y `legado = false`.

### Quién ve qué

| Usuario | Registrar | Muro | Mes |
|---|---|---|---|
| Operaciones | Con `logistica.viajes.registrar` | Con `logistica.recogida.ver` | Con `finanzas.reporte_costos.ver` |
| Financiera | No | No | Sí |
| Auditor | No | No: hoy no tiene `logistica.recogida.ver` | Sí: ya tiene la página de Logística y el reporte |
| Mensajero, quien ve el rutero | No | No | No |
| Usuario de un proveedor | No | No | No. Tampoco ve precios hoy |
| Usuario de una compañía | Deja de poder en la práctica: la ruta no se cierra, pero no recibe la lista de proveedores. En la demo nadie tiene ese permiso | No | No. En su detalle, proveedor, transportadora, `proveedorSugerido` y `envioExterno` van en null |

**PII.** El mes trae placa, compañía y causal, sin datos del titular. Igual que el muro, no escribe en `pii_access_log` (regla
16). La placa va en el body; nunca en query, logs, `audit` ni en la clave de idempotencia. El texto de «Otro» no va a `audit` ni
a la Torre, y el campo pide no escribir datos personales.

## Financiera (P11)

**Qué necesita.** Solo `pagina.flito_logistica`. La función del mes ya la tiene por el Reporte de costos. La página sola no abre
ninguna ruta del API: cada una pide su función. Y cada etapa de la consola pide la suya, así que solo verá «Cuenta» con el mes.

**Cómo se asigna.** Con una migración en el **PR 2**, `0374_permiso_financiera_pagina_logistica.sql` (número provisional). En el
PR 1 la página la llevaría a «Sin acceso».

**Es seguro para un rol personalizado.** La migración solo agrega una fila que falta; no reescribe el cuadro del rol. Y solo
actúa si se cumplen las cuatro condiciones:

1. `financiera` conserva `accion.reporte_costos.ver_listado`.
2. `financiera` conserva `menu.operaciones`. Sin él, la página no sale en el menú.
3. `financiera` no tiene ninguna función `logistica.*` ni `accion.logistica.*`. Si las tuviera, la página le abriría más que el mes.
4. `permisos_auditoria` no registra que un administrador le haya quitado esa página.

Si una falla, no cambia nada, deja un `NOTICE` y queda como **paso manual** en Roles y permisos. Las revocaciones por usuario se
respetan: restan después del rol. Un rol financiero creado en PDN con otro código también es paso manual.

```sql
DO $financiera$
BEGIN
  IF EXISTS (SELECT 1 FROM permisos_rol_funcion WHERE rol_codigo = 'financiera' AND funcion_codigo = 'accion.reporte_costos.ver_listado')
     AND EXISTS (SELECT 1 FROM permisos_rol_funcion WHERE rol_codigo = 'financiera' AND funcion_codigo = 'menu.operaciones')
     AND NOT EXISTS (SELECT 1 FROM permisos_rol_funcion WHERE rol_codigo = 'financiera'
                       AND (funcion_codigo LIKE 'logistica.%' OR funcion_codigo LIKE 'accion.logistica.%'))
     AND NOT EXISTS (SELECT 1 FROM permisos_auditoria WHERE entidad = 'rol_funcion' AND rol_afectado_codigo = 'financiera'
                       AND valor_antes -> 'conjunto' ? 'pagina.flito_logistica'
                       AND NOT (valor_despues -> 'conjunto' ? 'pagina.flito_logistica'))
  THEN
    INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)
    SELECT v.rol, v.fn FROM (VALUES ('financiera', 'pagina.flito_logistica')) AS v(rol, fn)
    JOIN permisos_roles r ON r.codigo = v.rol
    ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING;
  ELSE
    RAISE NOTICE '0374: financiera no recibe la página de Logística; asignarla en Roles y permisos';
  END IF;
END $financiera$;
```

El `INSERT` usa la forma que reconoce `__tests__/helpers/permisos-seed-sql.ts`. El reparto se refleja en
`REPARTO_POSTERIOR_AL_ARBOL` (`permisos/catalogo.ts`), como hizo la 0299.

## Modelo de datos y migración 0373

```ts
// db/schema/flito-logistica-traslados.ts — flitoLogisticaMotivosLlegada
usaEnLlegada: boolean('usa_en_llegada').notNull().default(true),
usaEnViajeAdicional: boolean('usa_en_viaje_adicional').notNull().default(false),
exigeDetalle: boolean('exige_detalle').notNull().default(false),

// db/schema/flito-logistica-viajes.ts — flitoTramiteViajesLogistica
motivo: varchar('motivo', { length: 30 }),                    // ahora admite NULL; el código nuevo no lo escribe
motivoId: uuid('motivo_id').references(() => flitoLogisticaMotivosLlegada.id, { onDelete: 'restrict' }),
gestor: varchar('gestor', { length: 10 }),
proveedorLogisticaId: uuid('proveedor_logistica_id').references(() => flitoProveedoresLogistica.id, { onDelete: 'restrict' }),
transportadora: varchar('transportadora', { length: 120 }),
```

`0373_flito_logistica_motivos_viaje.sql`, sin BEGIN/COMMIT (lo envuelve el runner). Borrador **sin ejecutar**:

```sql
SET LOCAL lock_timeout = '30s';

-- 1. Dónde se usa cada motivo
ALTER TABLE flito_logistica_motivos_llegada
  ADD COLUMN IF NOT EXISTS usa_en_llegada boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS usa_en_viaje_adicional boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS exige_detalle boolean NOT NULL DEFAULT false;
-- En un DO que mira pg_constraint:
--   ck_flito_log_motivos_uso          CHECK (usa_en_llegada OR usa_en_viaje_adicional)
--   ck_flito_log_motivos_sistema_uso  CHECK (clave IS NULL OR (usa_en_llegada AND NOT usa_en_viaje_adicional))

-- 2. Las cuatro causales. «Otro» ya existe y se adopta. Uno inactivo se reactiva solo para viajes: no vuelve a «Mi ruta».
INSERT INTO flito_logistica_motivos_llegada AS m (nombre, orden, usa_en_llegada, usa_en_viaje_adicional, exige_detalle) VALUES
  ('Devolución', 60, false, true, false),
  ('Segunda entrega', 70, false, true, false),
  ('Documento faltante', 80, false, true, false),
  ('Otro', 90, false, true, true)
ON CONFLICT (lower(nombre)) DO UPDATE SET
  usa_en_llegada = m.usa_en_llegada AND m.activo, usa_en_viaje_adicional = true, activo = true, exige_detalle = EXCLUDED.exige_detalle
  WHERE m.clave IS NULL AND NOT m.usa_en_viaje_adicional;

-- 3. Causal y gestor del viaje
ALTER TABLE flito_tramite_viajes_logistica
  ADD COLUMN IF NOT EXISTS motivo_id uuid REFERENCES flito_logistica_motivos_llegada(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS gestor varchar(10),
  ADD COLUMN IF NOT EXISTS proveedor_logistica_id uuid REFERENCES flito_proveedores_logistica(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS transportadora varchar(120);
ALTER TABLE flito_tramite_viajes_logistica ALTER COLUMN motivo DROP NOT NULL;
-- En un DO que mira pg_constraint:
--   flito_tramite_viajes_log_causal_chk CHECK (motivo_id IS NOT NULL OR motivo IS NOT NULL)
--   flito_tramite_viajes_log_gestor_chk CHECK (
--     (gestor IS NULL AND proveedor_logistica_id IS NULL AND transportadora IS NULL)
--     OR (gestor IS NOT NULL AND gestor = 'proveedor' AND proveedor_logistica_id IS NOT NULL AND transportadora IS NULL)
--     OR (gestor IS NOT NULL AND gestor = 'tercero' AND proveedor_logistica_id IS NULL AND btrim(coalesce(transportadora, '')) <> ''))
CREATE INDEX IF NOT EXISTS idx_flito_tramite_viajes_log_prov_mes ON flito_tramite_viajes_logistica (proveedor_logistica_id, registrado_en);
CREATE INDEX IF NOT EXISTS idx_flito_tramite_viajes_log_motivo ON flito_tramite_viajes_logistica (motivo_id);

-- 4. Descripción de la función (forma de la 0370, las dos líneas iguales a catalogo-operaciones.ts)
--   'Crear, editar y activar o desactivar los catálogos de Logística: motivos de viaje y documentos que se recogen. …'

-- 5. DO final: RAISE EXCEPTION si alguna de las cuatro causales no quedó activa y con usa_en_viaje_adicional.
```

- **Lo ya registrado no se toca.** `motivo` conserva su clave y `motivo_id` y `gestor` quedan en NULL. El nombre se lee así:
  si hay `motivo`, su etiqueta de siempre; si no, el nombre del catálogo. Cumple P10 aunque se renombre un motivo.
- **`CHECK (valor >= 0)` no cambia.** Puede haber filas viejas en cero. La regla nueva vive en el servicio.
- **Durante el despliegue** un pod viejo escribe solo `motivo`, y el CHECK lo admite. Una pestaña con la web vieja recibe 400 al
  registrar hasta recargar.
- **Tras un rollback**, la pantalla vieja muestra vacía la causal de un viaje nuevo. El valor se cobra igual.

## Concurrencia e idempotencia

1. **Registrar:** compañía `FOR SHARE` (por subconsulta del trámite) → trámite vivo `FOR UPDATE` → clave de idempotencia →
   guardas (R9, R10) → causal y proveedor `FOR SHARE` → número → INSERT → guardar la clave. Todo en una transacción.
2. **Quitar de la cuenta:** candado del pool → compañía `FOR NO KEY UPDATE` → documentos → contar viajes. Es el orden de hoy más
   un conteo. **No** bloquea el trámite (alternativa D2).
3. **Liquidar** sigue tomando el trámite `FOR UPDATE`: no entra un viaje entre leerlo y sellarlo.
4. **Clave individual:** `viaje:<usuario>:<tramiteId>:<clave>`. **Masivo:** la clave general de hoy, más una por trámite
   (`viajes-masivo:<usuario>:<clave>:<tramiteId>`) en la transacción de cada viaje. Nunca con la placa.
5. **Masivo:** `TramiteNoVigenteError` pasa a rechazo de esa placa (`TRAMITE_NO_VIGENTE`). Hoy corta la tanda entera.

## Mapa de tests (P1)

Rutas bajo `apps/api/__tests__/`, salvo las de web. «Nuevo» = archivo por crear.

| Regla | Test |
|---|---|
| R1–R4, R6, R8–R10 | `services/flito-logistica-viajes.routes.test.ts`: un caso por código y mensaje |
| R3–R5, R7, R12 | `services/flito-logistica-viajes.test.ts` |
| R11, R22 y carrera | `db/flito-logistica.viajes-gestor.pg.test.ts` (nuevo): dos POST simultáneos con la misma clave → un viaje; registrar y quitar a la vez → nunca un viaje sin cobro |
| R14, R28 | `services/flito-liquidacion.test.ts`: el mismo total que antes; un sello viejo se lee |
| R15–R21 | `services/flito-logistica-viajes-masivo.routes.test.ts`: Entregado entra, anulado no, sin proveedor se rechaza, reintento tras corte |
| R22 | `services/flito-excepciones.test.ts` y `services/flito-logistica.recogida-muro.routes.test.ts` |
| R23–R27 | `services/flito-logistica-motivos.routes.test.ts`; `db/flito-logistica.motivos-sistema.pg.test.ts` |
| R28 (Torre) | `services/flito-torre/flito-torre-logistica.test.ts`: causal nueva del catálogo y vieja por etiqueta |
| R29–R35 | `db/flito-logistica.mes-proveedor.pg.test.ts` (nuevo): 30-nov 23:59:59 y 1-dic 00:00:00 de Bogotá; total con dos páginas; tercero aparte; sin gestor fuera; compañía apagada, anulado, revocado y liquidado; mes vacío |
| R36 | `services/flito-logistica-mes-proveedor.routes.test.ts` (nuevo): 403 a proveedor, a compañía y sin la función |
| R37 y 0374 | `db/migracion-0374.test.ts` (nuevo): agrega una vez; no actúa en cada una de las cuatro condiciones. `services/permisos-catalogo.test.ts` |
| R38, R39 | `db/flito-logistica.recogida-muro.pg.test.ts` |
| R40 | `services/flito-logistica-traslados-registrar.test.ts`, `db/flito-logistica.tramos.pg.test.ts`: con predeterminada, sin ella, y hacia FLIT |
| R41, R42 | `services/flito-logistica-direcciones.test.ts`, `services/flito-logistica-direccion-entrega.test.ts`, `db/flito-logistica.direcciones.pg.test.ts`: las cinco escrituras, apagada y encendida, proveedor y Operaciones |
| 0373 | `db/migracion-0373.test.ts` (nuevo): dos pasadas; «Otro» presente, renombrado e inactivo; filas viejas intactas |
| Web PR 1 | `lib/viajesLogistica.test.ts`, `lib/viajesLogisticaReporte.test.ts`; `e2e/tests/flito-logistica-viajes.spec.ts`, `flito-logistica-motivos-llegada.spec.ts`, `flito-logistica-direcciones.spec.ts`, `flito-logistica-selector-direccion.spec.ts`, `flito-viajes-masivo.spec.ts` |
| Web PR 2 | `e2e/tests/flito-logistica-mes-proveedor.spec.ts` (nuevo), `flito-logistica-muro-cuenta.spec.ts` (hoy en la rama del muro) y `flito-logistica-consola-etapas.spec.ts` (Financiera: solo «Cuenta», solo el mes) |

## Archivos por bloque

Las rutas sin prefijo de la UI son de `apps/web/src/components/flito/logistica/`.

### PR 1 — Catálogo único, viajes con causal y gestor, y ajustes de B2

**Requisito:** la pantalla del muro (rama `EPICA/15055-davidchica-muro-cuenta-ui`) ya está en `develop`. Ver «Corte de PR».

1. **Contract-first (serial, un agente)**
   - `apps/api/src/db/migrations/0373_flito_logistica_motivos_viaje.sql`
   - `apps/api/src/db/schema/flito-logistica-traslados.ts`, `flito-logistica-viajes.ts`
   - `packages/shared-types/src/flito-viajes-logistica.ts`, `flito-logistica-recogida.ts` (`MotivoLlegadaDto`),
     `flito-logistica-direcciones.ts`
   - `apps/api/src/modules/permisos/catalogo-operaciones.ts`, `inventario.generado.ts` (`GET /viajes/opciones` y la descripción)
   - `viajes.routes.ts` (stub de `GET /viajes/opciones`); `contracts/openapi/flito-api.v1.yaml` (generado)
   - `__tests__/helpers/permisos-seed-sql.ts` (0373 en las dos listas), `__tests__/db/migracion-0373.test.ts`
2. **API (danny)**
   - `viajes.routes.ts`, `viajes.service.ts`, `motivos.routes.ts`, `motivos.service.ts`
   - `flito-logistica.consulta.ts` (motivos de «Mi ruta» con `usa_en_llegada`)
   - `traslados.service.ts` (R40 y motivos con uso), `direcciones.service.ts`, `direcciones.routes.ts`,
     `flito-logistica.direccion-entrega.ts`, `flito-logistica-tramos-auto.service.ts` (R41)
   - `flito-excepciones/flito-excepciones.service.ts` (`LogisticaConViajesError`), `recogida.muro.ts` (traducción del error)
   - `flito-torre/flito-torre.logistica-sql.ts`, `flito-torre/flito-torre.conjuntos-logistica.ts`
   - `flito-liquidacion.service.ts` y `finanzas.service.ts`: solo se revisan. No deben cambiar
   - Los tests de la tabla
3. **UI (jiwoon)**
   - `TabMotivosLlegada.tsx`, `configuracion/entradasConfiguracion.ts`, `etapas/etapasLogistica.ts` (nombre de la entrada)
   - `ModalRegistrarViaje.tsx`, `ViajesLogistica.tsx`, `FilaViajeLogistica.tsx`, `ViajesMasivo.tsx`, `ResumenViajesMasivo.tsx`
   - `ViajesACliente.tsx` (enlace al catálogo por su nombre nuevo)
   - `direcciones/SeccionDirecciones.tsx`, `LibretaDirecciones.tsx`, `SelectorDireccion.tsx`
   - `muro/textosMuro.ts`, `muro/MuroCuenta.tsx`: copy de `CON_VIAJES_ADICIONALES`
   - `apps/web/src/lib/viajesLogistica.ts`, `viajesMasivo.ts`, `viajesLogisticaReporte.ts`
   - `apps/web/src/components/finanzas/PanelViajesLogistica.tsx`
   - `apps/web/src/content/ayuda/flito_logistica.md`, `finanzas_reporte_costos.md`, y el artefacto de Dr. FLIT
     (`npm run ayuda:drflit -w apps/api`)
   - `apps/web/e2e/helpers/consolaLogistica.ts` y los specs
   - Antes: `adiris` slim (modal de registro y catálogo)

### PR 2 — Registro desde el muro y «Mes del proveedor»

1. **Contract-first (serial)**
   - `packages/shared-types/src/flito-viajes-logistica.ts`, `flito-logistica-recogida.ts`
   - `0374_permiso_financiera_pagina_logistica.sql`; `permisos/catalogo.ts` (`REPARTO_POSTERIOR_AL_ARBOL`)
   - `permisos/catalogo-operaciones.ts`, `inventario.generado.ts`; stub de `POST /viajes/mes/buscar`; OpenAPI
   - `__tests__/helpers/permisos-seed-sql.ts`, `__tests__/db/migracion-0374.test.ts`
2. **API (danny)**
   - `mes-proveedor.service.ts` (nuevo), `viajes.routes.ts`, `recogida.muro.ts`
   - `recogida.routes.ts` solo si hace falta: tiene 648 líneas
3. **UI (jiwoon)**
   - `muro/TablaMuro.tsx`, `muro/MuroCuenta.tsx`, `muro/textosMuro.ts`, `muro/useMuroCuenta.ts`
   - `cuenta/MesProveedor.tsx`, `cuenta/useMesProveedor.ts` (nuevos); reutiliza `ModalRegistrarViaje.tsx`
   - `etapas/etapasLogistica.ts` (`puedeVerMes`; la etapa con `puedeVerCuenta || puedeVerMes`), `pages/FlitoLogistica.tsx`
   - `lib/recogidaApi.ts`, las dos fichas de ayuda, el artefacto de Dr. FLIT y los specs
   - Antes: `adiris` y maqueta aprobada por David

## Corte de PR

| Qué podría quedar mal entre un PR y otro | Cómo queda |
|---|---|
| Un cobro distinto | Ningún PR toca la fórmula. El PR 1 cambia qué se guarda, no cuánto se suma |
| Una pantalla que manda el cuerpo viejo | El detalle y el masivo cambian en el PR 1, con el API |
| La Torre o el Reporte muestran «Otro» en causales nuevas | Los dos cambian en el PR 1 |
| Un trámite fuera de la cuenta con viajes que nadie cobra | La guarda R22 va en el PR 1 |
| El muro dice «Revise la conexión» ante `CON_VIAJES_ADICIONALES` | Pasaría si el PR 1 entra antes que la pantalla del muro: hoy solo reconoce `EN_RECOGIDA` (`muro/textosMuro.ts:113`, en su rama). Por eso es requisito |
| Viajes registrados en el PR 1 que el mes no ve | El mes los lee al llegar: ya tienen gestor |
| Financiera con una página vacía | La 0374 va en el PR 2, con el mes |
| La ayuda describe algo que no está | Cada PR actualiza solo lo que entrega |

## Despliegue

Antes de promover a PDN, en solo lectura:

1. Motivos que se llamen «Devolución», «Segunda entrega» o «Documento faltante». La 0373 los adopta y los reactiva.
2. Las cuatro condiciones de Financiera y los roles propios con el Reporte de costos.
3. Compañías con logística encendida y sin proveedor: el masivo rechaza sus placas.
4. Viajes ya registrados: no saldrán en ningún mes.
5. Usuarios con enlace de compañía y `logistica.viajes.registrar`.

Después del PR 2: confirmar que `financiera` tiene la página. Si no, asignarla en Roles y permisos.

## Supuestos técnicos

1. Un trámite admite varios viajes.
2. El API admite dos decimales; la pantalla sigue pidiendo pesos enteros.
3. El nombre del proveedor se lee vivo; el sello lo congela.
4. Un proveedor inactivo no se elige, pero sus meses se consultan.
5. El mes no exporta: la Épica no lo pide.
6. En el masivo, el aviso de envío externo sale en el resultado. En el detalle y el muro, antes de confirmar.
7. El detalle y el masivo conservan su regla: basta con que FLITO gestione el trámite. «Ya entra» solo limita el muro.

## Riesgos

| Riesgo | Mitigación |
|---|---|
| Leer el total del mes como lo que hay que pagarle al proveedor | Rótulo «Cobrado a clientes» |
| Doble cobro por doble clic o reintento | R11 y R20 |
| Más placas «con varios trámites» en el masivo, al aceptar Entregado | El resultado lista los trámites y se registra desde el detalle |
| Una fila llamada «Otro» con `clave` en algún ambiente | El paso 5 de la 0373 detiene el despliegue con un mensaje claro |
| El PR 1 crece demasiado | Commits por tema: catálogo, viajes, dirección, libreta. El tamaño no está medido |
