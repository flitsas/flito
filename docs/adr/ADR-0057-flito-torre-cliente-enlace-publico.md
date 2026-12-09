# ADR-0057 — Torre de control por cliente: enlace público sin login, alcance por concesión y detalle de cada cifra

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
