# ADR-0061 — Clientes 360 e informes a clientes: módulos `flito-clientes-360` y `flito-informes`, ficha sobre el motor de la torre del cliente, PDF con Playwright y Chromium, modelos con instantánea y envío por outbox

- **Estado:** Propuesto — 2026-12-11 (architecture-agent). Pendiente de aceptación del Líder Técnico humano.
- **Fecha:** 2026-12-11
- **Work item:** Épica ADO #14911 «[ Operaciones ] Clientes 360 e informes a clientes con modelos configurables». Épica sola, sin Features ni HUs. Tres PRs en serie, cada uno en su rama desde `develop`: **(a)** `EPICA/14911-davidchica-ficha-360` (ficha 360 de solo lectura) · **(b)** `EPICA/14911-davidchica-informes-pdf` (modelos de informe + PDF + lista) · **(c)** `EPICA/14911-davidchica-informes-envio` (correo + outbox + programación).
- **Supersedes:** ninguno.
- **Relacionado:**
  - ADR-0058: torre de control por cliente con enlace público. Su motor de bloques (`flito-torre-cliente.bloques.ts`) y su alcance por concesión son la base de la ficha; su RN-7 (el gestor va con su nombre) es el criterio de la ficha interna.
  - ADR-0054 y Épica #14821: jerarquía de concesiones. La cabeza incluye a sus hijas `vinculado` y la hija se ve sola.
  - ADR-0047: motor de conjuntos y detalle de la Torre (la cifra y su detalle salen del mismo fragmento) y el contrato `ia-consumo` v1.
  - ADR-0060: envío de soportes por correo (outbox con `SKIP LOCKED`, `sendEmail` con `cc`/`attachments`, `reloj-bogota`, `lock`, permisos por árbol con siembra a `admin`). Es el molde de (c) y de las migraciones de permisos.
  - ADR-0027: llamadas a Anthropic sin SDK (`anthropicPeticion`).
  - ADR-0035: migraciones SQL a mano.
  - Diseño: [`docs/diseno/epica-14911-clientes-360-informes.md`](../diseno/epica-14911-clientes-360-informes.md).
- **Módulos:** dos nuevos, ambos FLITO: **`flito-clientes-360`** (`/api/flito/clientes-360`, PR a) y **`flito-informes`** (`/api/flito/informes`, PRs b y c). Leen de `flito-torre-cliente`, `flito-torre`, `flito-jerarquia`, `clients`, `tramites/anthropic.ts`, `services/email.ts` y `services/storage.ts`. **No** hablan con los legacy `fleet`, `vehicles`, `tramites` (`tramites_digitales`) ni `soat`.

## Contexto

Operaciones arma hoy a mano, fuera de FLITO, los informes que entrega a cada cliente, y no tiene una vista por cliente que reúna trámites, tiempos, organismos, gestores, servicios y alertas. La torre del cliente (ADR-0058) ya calcula esa vista con el alcance de la concesión, pero solo la expone por un enlace público. Los HTML de Tesla y Mobilize son solo una referencia de forma: el producto es genérico y multi-cliente, sin lógica exclusiva de ningún cliente.

Restricciones de producto cerradas: el PDF al cliente nunca lleva nombres de gestores ni PII de titulares o compradores; la IA propone hallazgos y Operaciones los edita; el periodo es libre; hay cinco frecuencias de programación; un informe programado o de un modelo que pide revisión espera confirmación; no hay regla de cuatro ojos.

## Decisión

1. **Dos módulos.** La ficha vive en `flito-clientes-360` (solo lectura). Los modelos, el PDF, el envío y la programación viven en `flito-informes`. Los dos se montan **sin `conAlcance`**, así que quedan cerrados a cualquier usuario de enlace (ADR-0024), igual que `flito-torre-cliente.routes.ts`. Todas las rutas llevan `authMiddleware` + `exigirFuncion(<operación>)` + `no-store`.

2. **La ficha no tiene SQL propio para las cifras.** Compone `companiasDeConcesion(clienteId)` + `consultarTableroCliente(...)`, con el mismo motor y la misma caché que la torre pública, así que la ficha y el enlace coinciden por construcción (RN-TC-B1). Las alertas son las 7 que ya calcula la torre del cliente, sin reglas nuevas, y «Ver cuáles →» reutiliza `consultarDetalleCliente`. La sección Flota queda fuera por ahora. (a) **no crea tablas**: solo una migración de siembra de permisos.

3. **Salud del cliente calculada:** es la peor severidad de sus alertas, con la severidad que ya da el motor (`critico` → rojo, `atencion` → naranja, ninguna → verde; sin datos o con el bloque en error, gris). La regla vive en una función pura exportada del motor y la usan la ficha y la lista.

4. **Lista de clientes con resumen de alertas en una sola pasada.** El selector ordena los clientes por alertas. En vez de calcular el tablero por cliente (~1 000 SQL con 40 clientes), se cuenta cada alerta **por compañía** una sola vez sobre todas las compañías con datos (`contarPorDimension(…, 'compania')`, ≤ 12 SQL sin importar N), se pliega por concesión en memoria y se guarda 60 s en Redis. El único cambio en el motor compartido es técnico (un parámetro opcional `segmentos` en `contarPorDimension` y exportar la función de severidad). No cambia ninguna cifra.

5. **Habeas Data (reglas 14 y 16).** En el path solo va el id opaco `clients.id`, y en el query no viaja ningún filtro con PII. La ficha interna **muestra los nombres de los gestores** («Quién radica», con «Sin gestor») **sin** registrar en `pii_access_log`: la regla 16 registra columnas personales **del titular**, y el gestor es un empleado o aliado de FLIT cuyo nombre ya ve el propio cliente en su enlace (RN-7 de ADR-0058). El detalle que proyecta placas escribe `logPiiAccessOrThrow` antes de responder y falla cerrado (503). El informe persistido (`datos`) es **solo agregado** y por tipo no tiene campo de gestor, documento ni correo, y un test lo comprueba sobre el HTML del molde.

6. **PDF con Playwright y Chromium dentro de `apps/api`.** El HTML del molde (módulos `.ts` en `flito-informes/moldes/`, con todo escapado y los recursos embebidos) pasa a PDF con `page.pdf()`. Se endurece así: JavaScript apagado, toda petición de red abortada, un render a la vez por pod y tiempo máximo. El `Dockerfile` del API instala Chromium. El PDF se guarda en MinIO/S3 bajo `INFORMES_S3_PREFIX` (por defecto `informes/`) con su `sha256`, y cada edición de hallazgos vuelve a renderizar en una versión nueva. `pdf-lib` no se usa para el informe (sigue en los certificados).

7. **Modelos con instantánea y borrado lógico.** `flito_informe_modelos` guarda secciones (catálogo cerrado en shared-types, CHECK ≥ 1), indicadores, `requiere_revision` y `permite_programacion`. Cada informe copia el modelo en `modelo_snapshot`: editar o eliminar el modelo no cambia ni borra lo generado. Una programación cuyo modelo fue eliminado queda inválida hasta que se le asigne otro.

8. **Cuatro tablas en (b)** (`flito_informe_modelos`, `flito_informes`, `flito_informe_programaciones`, `flito_informe_outbox`); (c) solo cablea envío y cron. **Estados:** `generado` | `por_revisar` | `enviado` | `error_envio`. Un informe manual de un modelo sin revisión nace `generado`; uno con revisión o programado nace `por_revisar` y solo se envía tras confirmarlo. Un fallo de SMTP deja `error_envio`, nunca `enviado`.

9. **Hallazgos con IA que no bloquean.** `anthropicPeticion`, con un proceso nuevo en el catálogo `ia-consumo`, sobre agregados sin PII. Si la IA falla, los hallazgos quedan vacíos y editables, y la generación del PDF no falla.

10. **Envío por outbox y cortes idempotentes (c).** El patrón es el de `flito-envio-soportes` (outbox `SKIP LOCKED`, `withLock`, `reloj-bogota`, puerta de entorno apagada por defecto), con tablas y dominio propios. Frecuencias `diaria` | `mensual` | `trimestral` | `semestral` | `anual`. El rango de cada corte es el periodo calendario completo anterior, y la clave de idempotencia es `UNIQUE (programacion_id, periodo_desde, periodo_hasta)` para los programados. Los cortes perdidos se recuperan dentro de 72 h.

11. **Permisos.** Tres PageSlugs en el grupo «FLITO (SOAT e Impuestos)», junto a `flito_envios`: `flito_clientes_360` (a), `flito_informes` y `flito_informes_modelos` (b). Ningún rol no-admin los recibe en `ROLE_DEFAULT_PAGES`, y `admin` los obtiene por **siembra en `permisos_rol_funcion`** con migraciones generadas por el árbol (patrón de la 0346). El rol `operaciones` no existe y no se nombra.

12. **Una sola dependencia nueva en la Épica:** `playwright-core` como dependencia de producción de `apps/api` (en (b)), con la misma versión menor que el `@playwright/test` que el repo ya usa en `apps/web`, más Chromium en la imagen. Se justifica porque el informe pide fidelidad con un molde HTML, cosa que `pdf-lib` no da.

## Alternativas consideradas

| Tema | Alternativa | Por qué no |
|---|---|---|
| Módulos | Ficha y informes en un solo `flito-informes` | Mezcla una vista de solo lectura (a) con escritura, IA, SMTP y Chromium. Dos módulos aíslan la superficie de seguridad de cada PR |
| Ficha | Torre interna (`flito-torre`) con el filtro de compañía | Exige la función de cada tablero, mezcla dinero y está pensada para toda la operación |
| Ficha | SQL propio por sección | Rompe RN-TC-B1: la ficha y el enlace darían cifras distintas |
| Lista | Tablero completo por cliente (N × 13 bloques) | ~1 000 SQL por carga con 40 clientes |
| Lista | Solo el bloque `alertas` por cliente, en tandas | N × ~4 SQL. Queda como contingencia si algún conjunto no admite la dimensión `compania` |
| PDF | `pdf-lib` con un maquetador propio | Sin dependencia, pero la fidelidad con el molde HTML es solo aproximada. David pidió el molde |
| PDF | Gotenberg (Chromium en un contenedor aparte) | Aísla Chromium, pero es un servicio nuevo en `flit-gitops` para 3 ambientes |
| Envío | Envío síncrono desde la ruta | Un fallo o una lentitud de SMTP bloquea la petición y no hay reintento. El outbox ya está probado en ADR-0060 |
| Modelo | Borrado físico con `ON DELETE CASCADE` | Borraría informes ya generados |
| Cortes | Rango móvil («últimos 30 días» al disparar) | La clave dependería del instante de ejecución: no es idempotente |

## Consecuencias

- (+) (a) sale sin tablas y casi sin backend nuevo. La ficha, el enlace público y el Excel del Administrador dan las mismas cifras.
- (+) El selector cuesta lo mismo con 10 que con 100 clientes (≤ ~14 SQL en frío y un `GET` de Redis en caliente).
- (+) La garantía de no exponer gestores ni PII en el PDF es estructural (el tipo de `datos` no tiene esos campos) y está comprobada por un test.
- (−) Chromium en el API: +300–400 MB de imagen, 150–300 MB de RAM por render dentro del pod, calendario de CVE de Chromium y sandbox en k3s. Los revisan `william` y `tarhos` en (b).
- (−) Se toca el motor compartido (`contarPorDimension`, `bloques.ts`) y `PanelDetalle` (se usa también en la página pública): hay regresión obligatoria de la torre del cliente en (a).
- (−) Dos secciones del molde no tienen fuente en FLITO hoy (identidad FLIT 2.0 y causales de rechazo). Es una pregunta abierta del diseño.
- Obliga a: migraciones SQL a mano numeradas al integrar (la primera es la 0351 de (a)); `albert` en (a) y (b); `william` en (a), (b) y (c); maqueta de `adiris` con «ok» humano antes de `jiwoon`; `npm run contrato:generar`; evaluar `flit-ayuda-flito` por PR.
