# Épica #14713 — Diseño de los bloques 1 y 2 (propuesta)

> **Estado:** propuesta, sin HU ni Feature (decisión del humano, 2026-12-03: se trabaja solo sobre la
> Épica). No autoriza código. Fuente de las decisiones: descripción de la Épica #14713 en Azure DevOps.
> Módulos: **FLITO** (`flito-impuestos`, `flito-tramites`, `flito-sync`), no los legacy.
>
> Lo marcado «verificado» se leyó en el código de `develop` (commit `3e398e81`) o se midió en DEV en
> solo lectura. Las decisiones de §4 las dio el humano el 2026-12-03.

## 1. Cómo funciona hoy (verificado)

### 1.1 Alta del impuesto

- El registro de impuesto nace **solo en el arranque** del trámite: `arrancarSoatEImpuesto` →
  `resolverImpuesto` (`apps/api/src/modules/flito-sync/flito-sync.service.ts:583`, `:637`).
- Condiciones del arranque: estado FLIT `Asignado`, compañía y organismo emparejados, no retenido,
  compañía activa (`:242`, `puedeArrancar` en `:506`). FLIT 2 exige además comprador principal.
- Dentro de `resolverImpuesto`: si la compañía u organismo autogestiona → **no se crea registro**; si
  el vehículo ya tiene impuesto del año en otro trámite → **no se crea** (bloqueo por vehículo).
- La factura de venta no es condición del alta: el registro nace siempre en `pendiente`. El comentario
  de `:633-635` (estado `sin_factura`) está desactualizado: ese estado ya no existe en `EstadoImpuesto`.
- El arranque no se repite: si el trámite ya pasó de `Asignado`, ningún camino vuelve a crear el
  impuesto (`arrancarTramiteGuardado` también exige `Asignado`).

### 1.2 Envío al gestor

- Todos los caminos terminan en `enviarAlGestor` (`flito-impuestos.service.ts:702`): la cola de
  Impuestos, `POST /api/flito/tramites/solicitar-impuestos` y `solicitar-ambos`
  (`flito-tramites.service.ts:852`). Es el **único punto de control**: una regla puesta ahí cubre
  pantalla, API y lote.
- La única condición es `estado = pendiente` (+ frontera de autogestión). **No comprueba que exista la
  factura de venta**, aunque es requisito del negocio y los comentarios de la ruta y de la función lo
  den por hecho. Es un defecto del código actual.

### 1.3 Factura de venta

- El sync guarda el id en `flito_tramites.factura_venta_flit_id` (FLIT 1: campo `factura`; FLIT 2:
  `factura.adjuntoId`, RN-21). Medido en DEV: la referencia está guardada en los trámites que muestran
  «Factura en FLIT».
- El visor solo existe por impuesto: `GET /api/flito/impuestos/:id/factura-venta`
  (`flito-impuestos.routes.ts:173`). La celda de Gestión de trámites solo pinta el enlace si hay
  impuesto; si no, el texto «Factura en FLIT» (`apps/web/src/components/flito/tramites/CeldasTramite.tsx:103`).
- La lectura de la factura (clase, cilindrada, VIN…) y su comparación con el RUNT corren en el
  **análisis post-envío** (`flito-impuestos.analisis.service.ts`, pasos `extraccion` y `comparacion`).

### 1.4 Datos del vehículo

| Dato | Columna | FLIT 1 | FLIT 2 |
|---|---|---|---|
| Clase | `vehicles.vehicle_class` | FLIT 1 la envía en el campo `clase`, pero **el adaptador de FLITO no la lee** (`flit-http.adapter.ts`, `aTramite`) | Se lee (solo si la columna estaba vacía) |
| Cilindraje | `vehicles.cilindraje` (texto, 10) | Se lee | Se lee |
| Tipo de servicio | `vehicles.tipo_servicio` | Se lee | Se lee |

## 2. Bloque 1 — Regla de motos ≤125 cc y servicio público

### 2.1 Elegibilidad

Una **función pura** `condicionImpuesto(datos)` en `packages/shared-types` (ADR-0056). La tabla va en
**orden de precedencia** (gana la primera fila que se cumple; UX R5): una moto de 110 cc sin factura es
«No aplica», no «Sin factura».

| # | Condición (`condicion`) | Cuándo | ¿Se envía al gestor? |
|---|---|---|---|
| 1 | `no_aplica` · servicio público | `tipo_servicio` normalizado = `PUBLICO`, cualquier clase | No |
| 2 | `no_aplica` · moto ≤125 | clase en la lista blanca (hoy solo MOTOCICLETA) y cilindraje entre 1 y 125 | No |
| 3 | `verificar` | clase en la lista blanca y cilindraje 0, ausente o no numérico | No, hasta que se corrija |
| 4 | `sin_factura` | el trámite no tiene factura de venta | No (requisito siempre, decisión 6) |
| 5 | `habilitado` | todo lo demás | Sí (si está `pendiente`) |

- **La fila de impuesto se crea siempre** en el arranque, como hoy (decisión 1). «No aplica» y
  «Verificar» no son estados guardados: se **calculan en cada lectura** (cola, celda del trámite y
  envío). Si FLIT corrige el dato, el próximo sync lo actualiza y el trámite queda habilitado solo.
- **La decisión de envío usa solo los datos de FLIT** (decisión 2, opción B). La factura no se lee
  antes del envío.
- `enviarAlGestor` excluye del lote todo lo que no esté `habilitado` y devuelve el motivo por id. Como
  todos los caminos pasan por ahí, la regla vale igual en API, pantalla y lote. Esto incluye la
  comprobación de factura de §1.2.
- **Lista blanca:** tabla nueva (p. ej. `flito_clases_bajo_cilindraje`) con una fila `MOTOCICLETA`,
  editable desde la aplicación. Es modelo nuevo: pasa por `architecture-agent` full y `db-review-agent`.
- **Clase de FLIT 1** (decisión 3): el adaptador lee el campo `clase` del reporte y lo lleva a
  `vehicles.vehicle_class`. Se adelanta al bloque 1, porque sin él la regla no reconoce ninguna moto
  de FLIT 1 (28.368 de 28.396 trámites en DEV son FLIT 1).

### 2.2 Diferencia con la factura (después del envío)

- La comparación factura ↔ datos de FLIT corre en el análisis post-envío, como hoy, y **no bloquea**
  el envío (decisión 2).
- **Cilindraje** (decisión 4): FLIT y factura coinciden si los dos son iguales o menores a 125 cc. Así,
  FLIT 125 con factura 124 o 124.59 no se marca como diferencia.
- Depende del bloque 3: la cilindrada de la factura debe conservar el punto decimal.

## 3. Bloque 2 — Factura de venta visible desde el trámite

- **API:** `GET /api/flito/tramites/:id/factura-venta`, con `authMiddleware`, el permiso de ver
  soportes del trámite (`tramites.tramite.ver_soportes`, decisión 7), frontera del trámite
  (`tramiteEnAlcance`) y `logPiiAccess` (la factura lleva datos del comprador; regla 16 de AGENTS.md).
  Lee `factura_venta_flit_id` **en cada petición** (RN-21: el id cambia en cada reemplazo). Reutiliza
  la descarga de FLIT 1 y FLIT 2 que hoy vive dentro de `flito-impuestos.routes.ts`
  (`facturaFlit1` / `facturaFlit2`), movida a un servicio compartido.
- Respuestas: sin referencia → 404 «El trámite no tiene factura de venta»; FLIT ya no la sirve → 404
  «La factura ya no está disponible en FLIT»; fallo de descarga → 502. Nunca el error crudo ni la URL.
- **Web:** la celda Soportes muestra el enlace «Factura de venta» siempre que haya referencia, con o
  sin impuesto. Desaparece el texto «Factura en FLIT». El visor apunta a la ruta del trámite.
- **ZIP de soportes:** incluye la factura desde el trámite, aunque no haya impuesto. Hoy el ZIP arma la
  factura por registro de impuesto (`soportes-zip.ts:500-514`).
- Ruta nueva → `security-agent` y regenerar el contrato OpenAPI (`npm run contrato:generar`).

## 4. Decisiones del humano (2026-12-03)

| # | Pregunta | Decisión |
|---|---|---|
| 1 | ¿Crear siempre la fila de impuesto y calcular «No aplica»? | Sí |
| 2 | ¿Leer la factura antes del envío (A) o marcar la diferencia después sin bloquear (B)? | B |
| 3 | Campo de clase en el reporte de FLIT 1 | `clase` |
| 4 | Tolerancia del cilindraje entre FLIT y factura | Coinciden si los dos son iguales o menores a 125 |
| 5 | Etiqueta del estado | «Verificar» (en lugar de «Revisar») |
| 6 | ¿El envío exige factura de venta? | Sí, siempre; no debe cambiar |
| 7 | Permiso para ver la factura desde el trámite | El de ver soportes |
| 8 | ¿«No aplica» resuelve el impuesto en la entrega y la liquidación? | Sí |
| 9 | ¿Dónde se ven «No aplica», «Verificar» y «Sin factura»? | Solo en Gestión de trámites. La regla va **antes** de solicitar: la cola de Impuestos nunca los muestra (exclusión siempre en el servidor) |
| 10 | ¿Quién manda en la clase del vehículo? | FLIT, en FLIT 1 y en FLIT 2 (sobrescribe) |
| 11 | ¿Backfill de la clase en FLIT 1? | Solo trámites con impuesto `pendiente` (bloque 5) |
| 12 | ¿Qué servicio no solicita impuesto? | Servicio público |

Las preguntas 2, 5, 6 y 7 del ADR-0056 las resolvió el hilo; están declaradas allí.
