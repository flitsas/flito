# ADR-0058 — Torre de control por cliente: enlace público sin login, alcance por concesión y detalle de cada cifra

- **Estado:** Propuesto. Pendiente de aprobación del Líder Técnico humano.
- **Fecha:** 2026-12-09
- **Work item:** Épica #14682 «[Clientes] Torre de control por cliente con enlace sin login» (sin Features ni HUs; 3 bloques de PR en serie, ramas `EPICA/14682-davidchica-…`).
- **Supersedes:** ninguno.
- **Relacionado:**
  - ADR-0043 (motor de métricas de la Torre);
  - ADR-0044 (explorador, rangos);
  - ADR-0047 (cifra y detalle con el mismo SQL);
  - ADR-0054 (jerarquía de concesiones);
  - ADR-0024 §4.4 / HU #13426 (alcance por enlace);
  - ADR-0034 (cifrado PII).
- **Diseño:** `docs/diseno/epica-14682-torre-cliente-enlace.md`
- **Módulos con los que habla:** módulo nuevo `flito-torre-cliente` (FLITO), que reutiliza `flito-torre` y `flito-jerarquia` (FLITO). Lee `clients` (legacy) sin modificarla. En web toca «Clientes y proveedores» (legacy) solo para añadir una pestaña.

## Contexto

La Torre de Control (#14590) es interna: está cerrada a todo enlace de compañía y pide funciones `torre.*`. `docs/ux/flito-torre-control.md:22` lo dice explícitamente: «No es el canal Cliente».

La Épica #14682 pide **lo contrario para un subconjunto**: cada cliente recibe una torre propia, pública por enlace fijo y sin login. Solo con su operación (la cabeza de concesión incluye a sus hijas), sin dinero y con Excel. Toda cifra debe poder abrirse para ver los registros que la componen.

Al mismo tiempo, el repo prohíbe tokens en URLs de páginas web y en logs (AGENTS §14), exige `pii_access_log` en toda lectura que proyecte datos del titular (regla 16), y el motor solo sabe acotar a **una** compañía (`AlcanceResuelto`).

## Decisiones

**D1. Excepción acotada al «no es el canal Cliente».**
- La Torre **interna** sigue siendo interna y no cambia.
- Se crea una vista **pública por cliente**, separada, en el módulo `flito-torre-cliente`, con su propio DTO en lista blanca. **No** se exponen ni adaptan los endpoints ni los DTO de `/api/flito/torre/*`: sus campos de dinero, funcionarios, destinos y frentes nunca llegan al público, ni hoy ni cuando la Torre interna crezca.

**D2. Enlace: una fila por cliente en una tabla aparte.**
- La tabla `flito_torre_cliente_enlaces` lleva `UNIQUE (cliente_id)` (RN-1).
- El token tiene 32 bytes aleatorios. Se guarda **cifrado** con `encryptSecret` (AES-256-GCM, la infraestructura que ya existe en `shared/utils/crypto.ts`) para poder mostrarlo y copiarlo siempre, y **hasheado** con SHA-256 para el lookup.
- No va en `clients`: esa tabla se proyecta entera en muchos sitios legacy.
- Inactivar conserva el token (RN-12).
- Regenerar reemplaza token y `aad_nonce`, y deja el viejo en 404.
- Toda mutación pasa por `audit()`, sin el token.

**D3. El token nunca viaja en una URL que llegue a un servidor.**
- El enlace web es `${PUBLIC_URL}/torre-cliente#<token>`. El fragmento no se envía, no queda en access logs y no viaja en `Referer`.
- La API lo recibe en el **body** de `POST`.
- Es la excepción declarada a «tokens prohibidos en URLs de páginas web»: el token **es** el producto (enlace compartible), y la mitigación hace que no toque logs.
- Respuestas públicas con `no-store`, `noindex` y `no-referrer`.
- 404 genérico para un token inválido, regenerado o de un cliente borrado.
- `security-agent` debe aceptar esta forma. La alternativa es el token en el path con máscara G8 en nginx, como el portal de participantes.

**D4. Alcance de concesión con una variante nueva de `AlcanceResuelto`: `{ enlace: 'publico_companias'; companiaIds }`.**
- `condicionPorCompania` la traduce a `inArray` (lista vacía → `false`).
- Como RN-TOR-F1 aplica el alcance **siempre** (incluso cuando un conjunto ignora filtros de barra), la vista pública hereda el aislamiento por construcción.
- Todos los demás helpers fallan cerrado ante la variante.
- **Solo** la construye `flito-torre-cliente` desde el enlace; `alcanceDe(req)` nunca la devuelve, y lo vigila la centinela.
- Se descartan:
  - `enlace: 'ninguno'` con `companiaIds` forzado, porque falla **abierto** si un bloque ignora ese filtro;
  - consultar compañía por compañía, porque las medianas no se pueden sumar.
- La lista de la concesión la resuelve `flito-jerarquia` en cada petición, con las reglas de ADR-0054 (cabeza `CONCESION` + hijas vinculadas vigentes; si no es cabeza, solo ella).

**D5. Toda cifra pública sale de un fragmento del motor y abre su detalle (extensión pública de ADR-0047).**
- Hay un catálogo de **orígenes públicos** en lista blanca. Cada clave apunta a un conjunto o métrica del motor, con sus cortes admitidos y **sus columnas públicas**.
- El tablero cuenta con `contarConjuntos` y con `contarPorDimension`, que agrupa por la misma expresión que el segmento del detalle.
- El detalle lista con `listarFragmento` usando solo esas columnas.
- Las brechas (retenidos, entregados, vigencia RUNT, derechos con soporte, gestor) se cierran **añadiendo conjuntos, dimensiones y columnas al catálogo interno**, no con SQL paralelo. Un test de paridad exige que cada fila del tablero sea igual al `total` de su detalle.
- No hay SQL dinámico: `origen`, `dimension` y columnas se validan contra enumeraciones.

**D6. Habeas Data.**
- El payload del tablero es agregado: sin dinero, sin cédulas, sin correos, y el gestor va **solo por nombre**.
- La placa aparece únicamente en el detalle y en el Excel. Cada lectura de detalle y cada exportación se registra en `pii_access_log`:
  - actor «enlace público» en `motivo`, con `user_id` NULL;
  - `resource_id` = cliente;
  - origen, corte y conteo de filas;
  - nunca el token.
- El registro **falla cerrado**: sin identidad de usuario, esa fila es el único rastro.
- Retención: la de `pii_access_log`. El enlace no contiene datos del titular.

**D7. Abuso.**
- Tres limitadores públicos propios, por IP y en Redis: consulta, detalle (más estricto) y exportación.
- Topes del motor: 24 meses de rango; filas paginables y exportables de `TOPES_TORRE`.

**D8. Tema (RN-5).**
- La página pública guarda su tema en una clave propia de `localStorage` (arranca oscuro) y no escribe `flit-tema`.
- No hay configuración de servidor asociada al tema.

## Consecuencias

- **Positivas:**
  - Un solo motor de cifras.
  - El aislamiento por cliente se hereda del constructor único de condiciones.
  - Las cifras públicas son auditables registro a registro.
  - No hay variable de entorno nueva ni dependencia nueva (`exceljs`, `express-rate-limit` y Redis ya están).
- **Negativas:**
  - Se toca un tipo transversal (`AlcanceResuelto`, 27 importadores).
  - El catálogo interno de la Torre crece con conjuntos que nacieron para la vista pública.
  - El fallo cerrado del registro PII convierte una caída de esa tabla en un 503 del detalle público.
- **Precedente:** ninguna vista pública futura reutiliza DTO internos. Si necesita datos de compañía, lo hace con esta variante de alcance construida en el servidor, y con el token fuera de las URLs.

## Pendiente

**Producto:** definir el paso «entregado» del embudo. En el motor, «Entregado» es un estado de radicación.

**Técnico, Líder Técnico o security:**
- reusar `RNDC_ENC_KEY` o crear una llave propia;
- acción exclusiva de admin o delegable;
- token en body (fragmento) o en path enmascarado.

## Addendum 2026-12-11 — Mis trámites y descarga pública de soportes

- **Estado:** Propuesto (el ADR entero sigue en Propuesto; este addendum no lo cambia).
- **Alcance:** bloque «Mis trámites» de `/torre-cliente#token`. Se entrega en 3 PRs de la Épica #14682: (1) API + shared-types (este diseño); (2) maqueta UX; (3) web.
- **Diseño:** `docs/diseno/epica-14682-torre-cliente-enlace.md` §13.
- **Decisiones de producto cerradas por David (2026-12-11):** solo el enlace actual; sin login, dinero, chat ni comparendos. Lista = trámites de la concesión **creados** en el periodo, en todos los estados, paginada 25/50/100, con filtro opcional por placa en el body. Soportes = los de Gestión menos los de dinero. Descarga individual y ZIP por endpoints propios. Enmienda del mismo día: el catálogo del ZIP se amplía con derecho de tránsito y logística (acta de entrega al cliente), y el ZIP público los incluye. Segunda enmienda del mismo día (David): la foto del propietario de logística **no** sale por el enlace público (ver D10). La `factura_venta` del vehículo se muestra.

**D9. «Mis trámites» es una lectura del módulo, con el mismo alcance y el mismo rango que el tablero.**
- Alcance: `AlcancePublico` → `companiaIds` de `companiasDeConcesion` (D4). El servidor lo resuelve en cada petición y el body no lo trae (`.strict()`).
- «Creado» es la misma expresión del motor (`COALESCE(fecha_creacion_flit, created_at)`, la del paso «creado» del tablero) con el mismo `resolverRangoCliente`: por defecto el mes en curso de Bogotá, `hasta` recortado a hoy y más de 24 meses → 400 `RANGO_EXCEDIDO`. No se escribe otra aritmética de fechas.
- La placa es un filtro de prefijo (`upper(plate_complete)`) que llega en el body con el mismo validador que `/detalle`.
- Fila pública en lista blanca: id opaco (uuid), placa, `id_flit`, tipo de trámite, `flit_estado`, fecha de creación y, solo si el cliente es cabeza de concesión, la compañía. Sin dinero, gestor, organismo ni datos del titular.

**D10. Soportes públicos: lista blanca de origen × tipo, leída por lote y sin firmar.**
- Cada **origen** tiene sus **tipos** admitidos (`SOPORTES_PUBLICOS_TORRE_CLIENTE`):
  - `soat`: `factura_soat`, `factura_venta`;
  - `impuesto`: `recibo_impuesto`, `recibo_impuesto_sin_marca_agua`, `recibo_caja_impuesto`, `factura_venta`;
  - `derecho`: `derecho_tramite`;
  - `logistica`: solo el acta de entrega `punto='cliente'` (`acta_entrega`).
- **La foto del propietario queda excluida (decisión de David, 2026-12-11).** `flito_logistica_documentos.foto_storage_key` no es una foto del documento entregado: es la foto del propietario embebida en el código de la LT (`schema/flito-logistica.ts`), un dato biométrico (AGENTS §16; Ley 1581, dato sensible). No se lista, no se descarga y no entra en el ZIP; la lectura pública ni siquiera la proyecta. Gestión la sigue mostrando detrás de login, así que el test de paridad la descarta por la lista blanca (`logistica: ['acta_entrega']`).
- El tipo también va en lista blanca, además del origen. El motivo es que un comprobante de la puerta universal aplicado a un SOAT o a un derecho deja `soat_id`/`derecho_id` en el soporte hijo (HU #12629). Con lista blanca solo de origen, un `comprobante_pago` se colaría como «soat».
- **No se leen**, y por tanto no salen ni se descargan: `factura_electronica` (Siigo), `comprobante` (comprobantes aplicados: honorarios, `documento_tramite`, `comprobante_pago`, `consolidado_comprobantes`), `conciliacion` (`comprobante_pse`) ni `TIPOS_SOPORTE_FUERA_DE_LISTA`. Se aplica lo de `soportes-consulta.ts`: no se lee lo que no se va a devolver.
- Los heredados salen igual que en Gestión con `conHermanos`:
  - el SOAT compartido por VIN;
  - los impuestos compartidos de la **misma compañía** (`impuestosCompartidosConTramite`). Esa compañía siempre pertenece a la concesión del enlace.
- **Fallo cerrado ante un origen nuevo:**
  - la lectura pública es una función aparte (`shared/soportes/soportes-publicos.ts`) que solo consulta los cuatro orígenes;
  - una centinela recorre los `origen: '…'` de `soportes-consulta.ts` y falla si aparece uno que no esté en la lista pública ni en `ORIGENES_SOPORTE_NO_PUBLICOS` (con su motivo).
  - Así, quien añada un origen a Gestión tiene que decidir aquí. Por omisión, el origen nuevo queda fuera.
- Un test de paridad exige que la lista pública de un trámite sea exactamente `soportesDeTramite(id, { conHermanos: true })` filtrada por la lista blanca, comparando por `id`.

**D11. La descarga es un endpoint público propio (`POST …/tramites/soporte`), no una URL firmada `/api/files`.**
- Una URL firmada es una **capacidad al portador**: dura 300 s, no está atada al enlace y su uso no deja rastro en `pii_access_log`. Regenerar o inactivar la torre no la revoca durante su vida, y quien la reciba reenviada descarga sin token.
- La URL firmada lleva `key`, `exp` y `sig` en la **query**: llegaría al historial del navegador, a los access logs y al `Referer`. Eso es lo que D3 evita con el token (AGENTS §14).
- Firmar cada soporte de una página de hasta 100 trámites emitiría cientos de capacidades para archivos que nadie pidió. El registro PII («quién se llevó qué archivo») sería imposible, porque la descarga ocurriría fuera del módulo.
- El endpoint propio, en cambio:
  1. revalida en cada descarga el enlace (activo y cliente activo), que el trámite sea de la concesión y que el soporte esté en **la misma lista pública** que vio el visitante (misma función, por construcción);
  2. si algo falla, responde un 404 genérico idéntico, sin oráculo entre «no existe», «no es suyo» y «es de dinero»;
  3. escribe `logPiiAccessOrThrow` antes de emitir cabeceras;
  4. transmite desde storage (`getEntityDocumentStream`).
- Coste aceptado: los bytes pasan por la API en vez de ir directo a storage. El volumen es el de un cliente, y lo acotan los limitadores (D14).

**D12. ZIP público con el molde del ZIP de Gestión de trámites.**
- Se reutilizan:
  - `resolverEntradasZip` → `consolidarPorRegistro` (un PDF por trámite, en disco) → `emitirZipConsolidado`;
  - los topes `ZIP_SOPORTES_MAX_REGISTROS` y los de bytes;
  - 409 `CODIGO_ZIP_SIN_SOPORTES` y 422 por registros o bytes, con el mismo `instanceof ZipError`.
- La frontera la construye el módulo: `RegistroZip[]` solo con trámites de la concesión. Los ids ajenos se descartan en silencio (si no queda ninguno → 409, igual que «sin soportes»).
- **Catálogo ampliado (decisión de David, 2026-12-11).** `TipoSoporteZip` gana dos valores, añadidos **al final** de `ORDEN_TIPOS_SOPORTE_ZIP`, después de `factura_soat`:
  - `derecho_transito`: `flito_soportes.tipo = 'derecho_tramite'`, con ancla `derecho_id`;
  - `logistica_entrega`: el **acta de entrega al cliente** (`flito_logistica_actas` con `punto='cliente'`, PDF), con ancla `tramite_id`; no vive en `flito_soportes`. Nunca la foto del propietario (D10).
- El acta **entra al PDF consolidado del trámite**, después del derecho. No viaja como archivo suelto: se mantiene «un PDF por trámite».
- **Las 3 superficies internas no cambian:**
  - SOAT fija `[FACTURA_SOAT]`;
  - Impuestos y el PDF individual enumeran `[FACTURA_VENTA, LIQUIDACION_IMPUESTO, PAGO_IMPUESTO]`;
  - Gestión de trámites enumera sus 4 tipos actuales.
  - Ninguna valida con el enum entero, así que los tipos nuevos les dan 400. Que alguna los gane es una decisión aparte del humano.
- Tipos públicos del ZIP = el catálogo **sin `factura_venta`**, porque esa es la factura de venta que emite FLIT (dinero): `liquidacion_impuesto`, `pago_impuesto`, `factura_soat`, `derecho_transito` y `logistica_entrega`. `facturaVentaFlitId` no se llena nunca en el registro público.
- La `factura_venta` del vehículo (sobre `soat_id`/`impuesto_id`) y el `recibo_caja_impuesto` se listan y se descargan uno a uno, pero no van en el ZIP: no están en el catálogo.
- A diferencia de `registrarAccesoZipTramites` (`logPiiAccess`, que falla abierto), el ZIP público registra con `logPiiAccessOrThrow`: sin identidad de usuario, esa fila es el único rastro (D6).

**D13. Habeas Data.** Cada evento deja una fila en `pii_access_log` con `user_id` NULL, `resource_tipo='flito_tramite'` y `resource_id` = cliente del enlace. El token nunca se registra, y la placa tampoco, ni la buscada ni la listada.

| Evento | `accion` | `campos_accedidos` | `motivo` (formato fijo) | Si falla el registro |
|---|---|---|---|---|
| Página de la lista | `read` | `['placa']` | `Enlace público torre cliente · mis_tramites · filas=N/total[ · filtro=placa]` | 503 sin filas |
| Descarga individual | `export` | `CAMPOS_PII_ZIP_SOPORTES` | `Enlace público torre cliente · mis_tramites · soporte=<uuid> · origen=<o> · tipo=<t>` | 503 sin archivo (el stream abierto se destruye) |
| ZIP | `export` | `CAMPOS_PII_ZIP_SOPORTES` | `Enlace público torre cliente · mis_tramites · zip · tipos=<…> · registros=N · pdfs=M` | 503 sin archivo (se limpia el temporal) |

- No se usa `audit()`, porque no hay mutación ni usuario.
- Retención: la de `pii_access_log`.

**D14. Abuso.** Hay un limitador nuevo y dos reutilizados:
- La lista usa `torreClienteDetalleLimiter` (20/min por IP), compartiendo el cupo con el panel de detalle: es la misma naturaleza, filas con placa paginadas.
- La descarga individual usa `torreClienteSoporteLimiter`, **nuevo**: 60 cada 15 min por IP, en Redis, con `llavePublica` y `frenoConRastro`. Va aparte porque es egreso binario y no debe consumir el cupo de navegación.
- El ZIP usa `torreClienteExportLimiter` (**15 cada 15 min** desde el addendum de D12; eran 5), compartido con el Excel: los dos son salidas masivas.
- Topes: `tamano` ≤ 100, 24 meses de rango, `ZIP_SOPORTES_MAX_REGISTROS` y bytes del ZIP.

**Para `william` (acepta o rechaza explícitamente):**
1. Descarga por endpoint propio con stream: verificar que no hay `Content-Disposition` con datos sin sanear, que lleva `X-Content-Type-Options: nosniff` y que el `Content-Type` sale de los bytes y no de la extensión.
2. 404 idéntico para soporte ajeno, de dinero o inexistente (sin diferencia de tiempos atribuible a la rama).
3. Registro fallo-cerrado en los tres eventos.
4. Límites de D14.
5. Que la centinela de orígenes y el test de paridad cubran la lista blanca.

**Consecuencias:**
- Positivas: «lo que se lista» y «lo que se descarga» salen de la misma función; un origen o tipo nuevo queda fuera por omisión; no hay capacidades firmadas fuera del perímetro del enlace.
- Negativas:
  - hay una segunda lectura de soportes, por lote y sin firmar, junto a `soportesDeTramite`, atada a ella por paridad y centinela;
  - los bytes de las descargas pasan por la API;
  - `TipoSoporteZip` es un contrato compartido por 4 rutas y 3 pantallas. Los tipos nuevos amplían el tipo TS, aunque ninguna superficie interna los acepte; los mapas del web y del API sobre ese catálogo son `Record<string, …>` o `Partial`, no exhaustivos.

## Addendum 2026-12-17 — D12 revisada: el ZIP sale de la misma fuente que la lista (Bug del ZIP incompleto)

**Problema.** El ZIP armaba sus propias anclas (`registrosZipCliente` → `resolverEntradasZip` → `consolidarPorRegistro`), mientras que la lista usa `soportesPublicosDeTramites`. Esa función incluye los impuestos COMPARTIDOS entre trámites y los SOAT heredados; el ZIP no. Además la consolidación descartaba en silencio los documentos ilegibles. Resultado: el visitante veía N soportes en la lista y el ZIP traía menos; la descarga individual sí los traía.

**Decisión (David, 2026-12-17). Sustituye lo dicho en D12 sobre «un PDF por trámite» y sobre el catálogo del ZIP:**
1. **Misma fuente.** El ZIP llama a `soportesPublicosDeTramites` (la función de la lista) y filtra por los tipos pedidos. Lo listado y lo zipeado coinciden por construcción. Ya no se usan `registrosZipCliente`, `resolverEntradasZip`, `consolidarPorRegistro` ni `emitirZipConsolidado` en este módulo.
2. **Un archivo por soporte**, en una carpeta por trámite (`<placa> - <idFlit>`), con su nombre original y extensión real. Ya no se fusionan PDFs. Esto **revoca** «se mantiene un PDF por trámite».
3. **Catálogo del ZIP ampliado a 7 tipos**, derivados de la lista blanca D10 (mapa `SOPORTES_POR_TIPO_ZIP_TORRE_CLIENTE` en `shared-types`): se añaden `factura_venta_soporte` (la `factura_venta` del vehículo sobre `soat_id`/`impuesto_id`) y `recibo_caja_impuesto`. Esto **revoca** «no van en el ZIP» (Q1). No cambia lo que es dinero de FLIT: la factura de venta de FLIT sigue sin existir en `flito_soportes`. Un test fija el mapa contra la lista blanca en ambos sentidos.
4. **Omitidos visibles.** Los documentos que se encuentran pero no se pueden leer se sondean ANTES de emitir y se cuentan en `X-Soportes-Incluidos` / `X-Soportes-Omitidos` / `X-Soportes-Registros`. Si ninguno es legible → 409 `zip_sin_soportes`.
5. **Selección de todo el periodo.** Endpoint nuevo `POST /api/public/torre-cliente/tramites/seleccion` (público, token en el body, `.strict()`, `torreClienteDetalleLimiter`): devuelve los trámites del filtro (rango + placa opcional) que tienen al menos un soporte ZIP-able, hasta 300 filas, con `total` y `truncado`. Registra `pii_access_log` fallo-cerrado (`… · seleccion · filas=X/Y`). Tope de revisión: 3000 trámites.
6. **Límite 15 cada 15 min** en `torreClienteExportLimiter`.
7. **PII:** el motivo del ZIP pasa a `… · zip · tipos=<…> · registros=N · documentos=M · omitidos=K` (sin token ni placa). Sigue siendo `logPiiAccessOrThrow` antes de la primera cabecera.

Reglas en las cabeceras de módulo: RN-TC-T12 (ZIP) y RN-TC-T13 (selección).
