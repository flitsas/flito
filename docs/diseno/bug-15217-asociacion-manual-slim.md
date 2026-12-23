# Diseño slim — Bug #15217 · Comprobantes: resolver pendientes desde la tabla (PR 2)

Módulo `flito-comprobantes` (no el legacy). Pantalla aprobada: `docs/ux/bug-15217-asociacion-manual-slim.md` (la «spec»).
Base: PR #1040. ADR: no aplica (extiende ADR-0018). **Sin rutas nuevas, sin migración y sin dependencias nuevas.**

## Patrón reutilizado

- Cálculo por conjuntos para toda la página: `conOtroRecibo` de `flito-comprobantes.otro-recibo.ts`.
- Regla pura compartida por API y web: funciones que ya exporta `@operaciones/shared-types` (`tramiteEnCurso`, `partirCargaMasivaEnTandas`).
- Sonda de permiso sin registrar intento denegado: `funcionesConcedidas` de `shared/middleware/exigir-funcion.ts`.

## Contradicciones entre la spec, la maqueta y el código

| # | Qué choca | Propuesta |
|---|---|---|
| C1 | La maqueta deja en solo lectura la fila que «se reintenta». En el código, `reintentoAutomatico` también es `true` para `llave_no_cruza` y `cruce_ambiguo`, que la spec quiere editables | Campo nuevo `espera`, más estrecho (§ b). `reintentoAutomatico` no cambia |
| C2 | «Qué falta» necesita la causa. Hoy lo frenado por placa, sello o valor queda en `leido`, sin detalle: la fila diría «Leído, pendiente de asociar» | `falta`, calculado al leer, sin columna ni motivo nuevos (§ b) |
| C3 | Placa segura: la decisión dice «dos lecturas iguales»; `logica.ts` exige además que esa placa exista en FLITO | Manda la decisión: se pide motivo aunque la placa leída no exista |
| C4 | `logica.ts` sugiere cualquier placa a distancia 1. Medido: una placa real tiene **12** así (mediana) | Primero las confusiones típicas, tope 3 (§ c) |
| C5 | La maqueta cuenta «N necesitan tu ayuda» sobre la página cargada; en la cola real hay varias páginas | Conteo en el servidor sobre todo el filtro (§ b) |
| C6 | La fila no tiene campo para el valor ni para el tipo de servicio adicional, y ambos son obligatorios en su caso | En esos dos casos «Aplicar» abre el detalle con el foco en lo que falta |
| C7 | La evidencia «no sale en listados» (PR 1) y la maqueta muestra en la fila las placas leídas | Sale el resultado (`placaSegura`, `sugeridos`), no la evidencia. El detalle sigue con `fuentesPlaca` |
| C8 | Si universal y especializada leyeron placas distintas, solo se guardó una de las dos | La fila dice «Las lecturas vieron placas distintas» y ofrece las que haya, quizá una |

## a) Cuándo hace falta motivo

**Vive en `packages/shared-types/src/flito-comprobantes-motivo.ts`**, pura. El API arma `LecturaSegura` desde la fila, la envía
en el DTO y vuelve a armarla al aplicar. La web usa la misma función con la misma entrada; si su copia es vieja, manda el API.

```ts
type CausaMotivo = 'placa_contradice' | 'sin_sello' | 'cambia_tipo' | 'cambia_concepto' | 'cambia_dato';
interface LecturaSegura {
  placa: string | null;             // al menos dos lecturas iguales y ninguna distinta
  concepto: ConceptoCosto | null;   // confiable y sin `sugerenciaConcepto` que lo discuta
  esPago: boolean | null;           // confiable
  sinSello: boolean;                // ver la decisión Q2
}
function causasDeMotivo(l: LecturaSegura, d: { placa: string | null; concepto: ConceptoCosto; esPago: boolean; cambiaDato: boolean }): CausaMotivo[];
function cambiaDatoSeguro(campos: { campo: string; valor: string | null; confiable: boolean }[], nuevos: Record<string, string>): boolean;
```

Con una causa o más, el motivo es obligatorio (5 a 500). La pantalla pregunta por la primera, en el orden de la tabla.

| Caso | ¿Motivo? | Hoy |
|---|---|---|
| Elegir trámite sin sugerencia, o distinto del sugerido, sin contradecir dos lecturas iguales | No | Sí (parte del bug) |
| La placa del trámite elegido contradice dos lecturas iguales | `placa_contradice` | Sí |
| El trámite elegido no tiene placa en FLITO | No: no hay contradicción | Sí |
| Impuesto como pago, sin sello | `sin_sello` (P3) | **No** |
| Leído con seguridad como «no es un pago» y se aplica como pago | `cambia_tipo` (si ya hay `sin_sello`, solo esa) | Solo en la web |
| Leído como pago y se adjunta como documentación | No: no mueve dinero | Solo en la web |
| Concepto cambiado, leído con seguridad | `cambia_concepto` | Solo en la web |
| Concepto sin leer, o el documento sugiere otro («¿Es derecho de tránsito?») | No | Solo en la web |
| Valor, fecha, número o emisor cambiado, leído con seguridad | `cambia_dato` | Sí |
| El mismo dato sin leer o con confianza baja | No | Sí (parte del bug) |

**API** (`prepararAplicacion`):
- Se quitan el `refine` «Confirmar campos exige motivo» y la guarda `!esSugerido && !motivo`. `cruce` se sigue calculando igual.
- Guarda nueva tras validar el cuerpo y antes de S3: 400 `motivo_requerido` con `causas`. La placa del trámite sale de la base, no del cliente.
- «Dato cambiado» lo decide el API comparando con la extracción guardada; el valor se compara como número.
- `automatico: true`: solo comprueba `sin_sello`, y si aparece **rechaza siempre**. El resto ya lo exige `decidirAutoAplicar`.
- Auditoría: el motivo ya va a `aplicado_motivo` y a `audit_logs`; se añaden las causas al detalle, sin placa.

| Quién más aplica | Qué le pasa |
|---|---|
| Aplicación en masa | Omite con copy claro lo que tenga `sin_sello`, `placa_contradice` o `cambia_tipo`: «No tiene sello de pago: aplícalo uno a uno y escribe el motivo». Hoy lo aplica sin preguntar |
| En masa con concepto forzado (#15068) | Sigue funcionando: `cambia_concepto` lleva un motivo del sistema, «Concepto cambiado en masa a X», como ya hace reclasificar |
| `PanelAsociacion` | `motivoMontado` pasa a ser `causasDeMotivo(...).length > 0` |
| Reemplazar | Sin cambio: siempre lleva motivo escrito |
| Reclasificar aplicados | Sin cambio. Lleva motivo del sistema, así que puede pasar a impuesto un documento sin sello (riesgo 3) |

## b) Datos de la fila

`ComprobanteListaDto.resolucion: ResolucionComprobanteDto | null`. Es `null` si la fila no está pendiente, si el usuario tiene
enlace a una compañía o si no tiene `comprobantes.comprobante.aplicar`. El detalle la hereda.

| Campo | Contenido |
|---|---|
| `falta` | Causa única, la primera que se cumpla (lista abajo). `null` → se muestra `detallePendiente`, como hoy |
| `espera` | Solo falta que el trámite avance: se cumple el reintento, el motivo es `destino_no_admite` y la admisión es `estado_no_permitido`. `ya_pagado` y `no_gestionado` **no** esperan: necesitan a una persona |
| `diasReintento` | Días que quedan de los 60, hacia arriba; `null` si no se reintenta |
| `seguro` | `LecturaSegura` |
| `candidatos` | Trámites de la llave leída, con `admite`. Vacío si las lecturas se contradicen |
| `sugeridos` | Trámites de las placas leídas que sí existen y, si no hay ninguno, de placas parecidas. Máximo 3 placas |

`CandidatoFilaDto = Omit<CandidatoTramiteDto, 'vin' | 'empresa'>`: la fila no los usa.

**Orden de `falta`:** `sin_lectura` · `otro_recibo` («Hay otro recibo de la misma placa y concepto») · detalle guardado (desaplicado o rechazo del
dueño) → `null` · `placas_distintas` · `sin_placa` · `placa_no_existe` · `varios_tramites` · `tramite_sin_aprobar` · `ya_pagado` · `no_admite` ·
`sin_sello` · `una_lectura` · `valor_dudoso` · `sin_concepto` · `revisar`. Sale del cruce **vigente**, no del motivo guardado, que puede tener minutos de atraso.

`ListaComprobantesDto.resumen: { ayuda: number; esperan: number } | null`, solo con el filtro en pendientes. Usa el mismo `WHERE` del listado.

| Qué | Cuándo | Coste por página (200 filas) |
|---|---|---|
| Listado, total y `conOtroRecibo` | Ya existen | 3 consultas, sin cambio |
| `candidatos` de todas las filas, por ID FLIT, VIN y placa | Listado | 1 consulta con `= ANY($1::text[])`: 24 ms |
| `sugeridos` de las filas sin candidato | Listado | 1 consulta, hasta ~25.000 variantes en un solo parámetro: 33 ms (más ~100 ms de planificación si van como literal) |
| `resumen` | Listado, solo pendientes | 1 consulta de ids en espera, que se suman a la misma llamada a `conOtroRecibo` |
| `seguro` y `falta` | Listado, solo pendientes | 1 consulta por ids con `extraccion`, `extraccion_destino` y `evidencia`. `espera` y `diasReintento` son expresiones del listado: 0 |
| Trámites de una placa escrita a mano | Al escribir (300 ms de espera) | `POST /tramites/buscar`, solo si no está ya en la fila |
| Documento, `campos` y `fuentesPlaca` | Al abrir el detalle | `GET /:id`, como hoy |

Son **7 consultas fijas** (hoy 3), nunca una por fila. Tiempos medidos en la base local (14.338 vehículos, 7.822 trámites vivos). `extraccion`
y `evidencia` se leen en `resolucion.ts` para calcular, y **no** salen en el listado: `PROYECCION_LISTA` no cambia y el test que lo vigila sigue.

## c) Placas parecidas

`flito-comprobantes.parecidas.ts`, puro: genera variantes y las ordena. La consulta es la de candidatos, por lote.

1. Solo placas de 6 caracteres tras normalizar; si no, nada.
2. **Letra por número según la posición** (tres letras, dos números, y el sexto cualquiera): `0`→O, `1`→I, `2`→Z, `4`→A, `5`→S, `6`→G, `7`→T, `8`→B y a la
   inversa, más O, Q y D→`0` y L→`1`. Máximo dos arreglos; si no encaja, nada.
3. **Nivel 1:** esos arreglos y un cambio entre pares típicos: D/O, O/Q, D/Q, C/G, I/J, I/L, U/V, V/Y, M/N, K/X, E/F, P/R, B/R, 3/8, 6/8, 1/7, 5/6, 3/5, 0/8, 0/6, 4/9, 1/4, 2/7.
4. **Nivel 2:** cualquier otro cambio de un carácter. Solo si el nivel 1 no dio nada y en total son 3 placas o menos.
5. **Contra qué:** trámites vivos (`TRAMITE_VIVO`) que **admiten el concepto** leído o elegido; sin concepto, cualquier trámite vivo.
6. **Tope 3 placas** por fila: antes el nivel 1, luego el trámite más reciente.

| Medido sobre 1.000 placas reales | Mediana | P90 | Con 3 o menos |
|---|---|---|---|
| Cualquier cambio de un carácter | 12 | 20 | 27 % |
| Solo pares típicos | 2 | 5 | 74 % |

El filtro por concepto reduce más, pero no se pudo medir: la base local no tiene derechos registrados.

**Nunca se aplican solas:** `cruzar`, `cruzarLectura`, `decidirAutoAplicar`, el reintento y la aplicación en masa no importan este archivo. Una sugerencia
no escribe `tramite_id`. Al elegirla, el comprobante queda con `cruce = 'manual'`.

## d) Rutas, permisos y limitador

| Ruta | Cambio | Permiso | Limitador |
|---|---|---|---|
| `GET /`, `POST /buscar` | `resolucion` y `resumen`; `GET /` gana `Cache-Control: no-store` | `comprobantes.cola.ver`; `resolucion` exige además `…aplicar` | — |
| `GET /:id` | `resolucion` | Sin cambio | — |
| `POST /tramites/buscar` | Cuerpo: `concepto?`. Respuesta: `{ candidatos, sugeridos }`. La coincidencia exacta va primero: con tope 20, `FLIT-2048` podía quedar tapado por `FLIT-20481…` | Sin cambio, cerrada a enlaces | **Nuevo** `comprobantesTramitesLimiter`: 600 por usuario cada 15 min |
| `POST /:id/aplicar` | 400 `motivo_requerido` con `causas` | Sin cambio | — |
| `POST /aplicar-masivo` | Omite según § a | Sin cambio | Sin cambio |

Placa: solo en cuerpos y respuestas. Nunca en URL, `localStorage`, logs ni auditoría. «Ver trámite» ya la lleva en la URL (`hrefVerTramite`); es
deuda anterior y no se toca.

## e) Archivos por bloque

Serie: **0 → (A ∥ B)**. A y B no comparten archivos. Ningún archivo queda cerca de 800 (hoy el mayor es la página, 575) y el ratchet no se toca.

| Bloque | Crear | Modificar |
|---|---|---|
| **0 · Contrato** (`danny`) | `packages/shared-types/src/flito-comprobantes-motivo.ts`, su test en `packages/shared-types/__tests__/` | `packages/shared-types/src/flito-comprobantes.ts` (DTO, `FaltaComprobante`, `motivo_requerido`, `causas`), `src/index.ts`; `flito-comprobantes.service.ts` solo con `resolucion: null` y `resumen: null` para que compile |
| **A · Servidor** (`danny`) | `flito-comprobantes.motivo.ts` (`lecturaSeguraDe`, `exigirMotivo`), `flito-comprobantes.resolucion.ts` (por lote), `flito-comprobantes.parecidas.ts` | `flito-comprobantes.{cruce,evidencia,expr,service,aplicar,masivo,routes}.ts`, `shared/middleware/rateLimiter.ts`, `contracts/openapi/flito-api.v1.yaml` (generado) |
| **B · Pantalla** (`jiwoon`) | En `components/flito/comprobantes/`: `FilaComprobante.tsx`, `GrupoDeCarga.tsx`, `CeldaPlacaTramite.tsx`, `DialogoDescartar.tsx`, `useBorradores.ts`, `useRevision.ts`; `lib/comprobantesResolucion.ts` (copy de `falta`, qué se sugiere y cuándo se puede aplicar) | `pages/FlitoComprobantes.tsx`, `components/flito/{DetalleComprobante,PanelAsociacion}.tsx`, `lib/comprobantes.ts`, `kit-responsive.css`, `content/ayuda/flito_comprobantes.md`, `e2e/tests/flito-comprobantes.spec.ts` |

Notas para B:
- «Aplicar» aparece si hay trámite y admite el concepto. Excepción: impuesto con `no_gestionado` sí se intenta, porque el API puede dar de alta el impuesto (#15068).
- La fila aplica siempre como pago; adjuntar como documentación se hace en el detalle. Un 409 con `puedeAdjuntar` abre el detalle.
- «Revisar uno tras otro» recorre la página y, al agotarla, pide la siguiente. Lo saltado se recuerda solo en memoria. «Quedan N» sale de `resumen.ayuda`.
- `kit-responsive.css` es de todas las tablas: la regla del `th` de grupo se acota a `th[scope="rowgroup"]`. Revisar otra tabla agrupada a 768 px.
- `docs/ux/maquetas/` no se importa desde la app.

## f) Pruebas (P1) y tamaño

| Archivo | Reglas que nombra |
|---|---|
| `shared-types/__tests__/flito-comprobantes-motivo.test.ts` (nuevo) | Una prueba por fila de la tabla de § a; orden de las causas; `95.000` y `95000` son el mismo valor |
| `flito-comprobantes.motivo.test.ts` (nuevo) | Impuesto sin sello sin motivo → 400 y nada en S3; con motivo → aplicado y auditado; `automatico` sin sello → rechazo aunque traiga motivo; el cliente no puede ocultar un dato cambiado |
| `flito-comprobantes.aplicar.test.ts` | Trámite distinto del sugerido sin contradicción → aplica sin motivo. **Reemplaza AC7-M2 y «campos ⇒ motivo»**, que fijaban la regla vieja |
| `flito-comprobantes.parecidas.test.ts` (nuevo) | `QZX461`→`QZX481`; `ABCI23`→`ABC123`; 5 caracteres → nada; tope 3; nivel 2 solo si son 3 o menos; una parecida **no** cambia `cruzarLectura` |
| `flito-comprobantes.resolucion.test.ts` (nuevo) | 200 filas = el mismo número de consultas que 1; con enlace o sin `aplicar` → `null` y sin consulta; orden de `falta`; `llave_no_cruza` y `cruce_ambiguo` no esperan; `ya_pagado` no espera; el listado no expone `extraccion` ni `evidencia` |
| `flito-comprobantes.masivo.test.ts` | Omite sin sello y placa contradicha; el concepto forzado sigue aplicando |
| `flito-comprobantes.routes.test.ts` | `tramites/buscar`: exacta primero, `sugeridos`, 429, enlace → 403 |
| `e2e/tests/flito-comprobantes.spec.ts` | Aplicar desde la fila; motivo solo cuando toca; `motivo_requerido` del API abre el campo; sugerencia que se confirma; dos trámites; fila en espera sin «Releer»; revisar uno tras otro con el teclado; placa ausente de toda URL; axe; 390 y 1024 px |

Mutantes para `max` (tope 3): quitar `sin_sello`; tratar `llave_no_cruza` como espera; pedir motivo con confianza baja.

**Tamaño estimado: ~1.600 líneas de producto** (contrato 130, servidor 530, pantalla 940), más pruebas. Pasa de 1.500, así que propongo dos PR apilados:

| PR | Contenido | Por qué sirve solo |
|---|---|---|
| **2a** (~700) | Bloques 0 y A, más el motivo en `PanelAsociacion` (~40 líneas) | Quita el motivo innecesario y cierra P3 en el API y en la aplicación en masa |
| **2b** (~900) | Resto del bloque B | La tabla y la revisión continua |

`PanelAsociacion.tsx` va en los dos: 2a lo toca primero. Si se prefiere un solo PR, el reparto por bloques no cambia.

## g) Decisiones de producto (David, 2026-12-22)

| # | Decisión | Consecuencia |
|---|---|---|
| Q1 | Dos lecturas coinciden en una placa que **no existe** en FLITO: la fila **necesita ayuda** | Editable, con «Se reintenta solo N días más» debajo. `espera = false`; suma en `resumen.ayuda` |
| Q2 | Impuesto en el que **no se pudo saber** si tiene sello: **se pide motivo** | `sinSello = true` con «No vimos el sello de pago. ¿Por qué lo aplicas como pago?». Exento `recibo_caja_impuesto`. Solo si alguna lectura **niega** el pago, el copy es «No tiene sello de pago» |
| Q3 | La aplicación en masa **omite** lo que tenga `sin_sello`, `placa_contradice` o `cambia_tipo` | Cada omitido muestra la razón; se resuelve uno a uno con motivo |

## Riesgos

1. **Más omitidos en masa.** Quien hoy aplica impuestos en bloque verá omitidos los que no tienen sello. Es lo que pide P3; hay que decirlo en la ayuda.
2. **Las sugerencias dependen de la cola real.** Las medidas son de la base local. Si en DEV salen demasiadas, se baja el tope o se quita el nivel 2.
3. **Reclasificar un aplicado a impuesto** no pasa por P3 con un motivo escrito. Exigirlo bloquearía casi todo cambio de derecho a impuesto, porque el sello no se
   lee en un recibo de derecho. Queda fuera de este PR.
4. **La búsqueda por placa recorre `vehicles` entera** (la condición normaliza la columna y no usa el índice). A 14.000 filas no se nota; si la tabla crece diez veces, índice por expresión.
5. `william` aplica: placa en más respuestas y un limitador nuevo. `albert`: no aplica, sin esquema ni migraciones.
