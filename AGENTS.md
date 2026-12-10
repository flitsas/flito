# AGENTS.md — Reglas del repositorio FLITO

Fuente única de verdad para cualquier agente (humano o IA) que trabaje en este monorepo.
Los agentes de `.flitai/agents/` y las skills de `.flitai/skills/` **referencian** este archivo;
si algo en ellos difiere de lo aquí escrito, **manda este documento** y corrige el otro.

---

## El sistema

Monorepo **npm workspaces** (nunca pnpm, nunca yarn, nunca dotnet):

| Workspace | Qué es |
|---|---|
| `apps/api` | Express 4 + TypeScript **ESM** + **Drizzle ORM** + PostgreSQL + **Zod**. Módulos en `src/modules/<modulo>/` con el par `.routes.ts` / `.service.ts` (más `.cron.ts` opcional). Esquema en `src/db/schema.ts`, que es solo un barril de re-exportaciones: toda tabla nueva va en `src/db/schema/<dominio>.ts` (lo que dos o más de esos archivos evalúan al cargar, como enums compartidos o `bytea`, va en `src/db/schema/_comunes.ts`), migraciones en `src/db/migrations/`. Transversales en `src/shared/` (middleware `auth.ts`, `audit.ts`, `rateLimiter.ts`, `errorHandler.ts`, `pii-audit.ts`, `redis.ts`, `logger.ts` con pino, `metrics.ts`). Tests **Vitest + supertest** en `__tests__/` |
| `apps/web` | Vite 5 + React 18.3 + **react-router-dom 6** + **Tailwind CSS 4** (`@tailwindcss/vite`). Páginas en `src/pages/`, cliente HTTP único en `src/lib/api.ts` (`BASE = '/api'`, token en `localStorage`, timeout 90 s). **No hay TanStack Query, ni Vitest, ni RTL**: los tests son **Playwright E2E** en `e2e/tests/` + `tsc --noEmit` |
| `packages/shared-types` | Contrato de tipos entre ambos, importado como `@operaciones/shared-types`. Hacia afuera, el contrato HTTP es `contracts/openapi/flito-api.v1.yaml`, **generado** desde `apps/api` con `npm run contrato:generar` (no se edita a mano); el CI falla si una ruta de Express no está en él |

Infra en el repo: `docker-compose.yml` (local), `docker-compose.prod.yml` (legacy: el stack viejo de PDN, ya no se despliega), `scripts/`.
**Ambientes (fuente de verdad: `.github/workflows/cd.yml`):** DEV y QA viven desde el 2026-10-18 en el **k3s de la 177** (namespaces `flito-dev` / `flito-qa`) y se despliegan por **GitOps**: el CD escribe los digests de imagen en el repo `flit-gitops` (`services/flito-<env>/kustomization.yaml`) y **Argo CD** los aplica (rollback = revertir ese commit). **PDN** también va por GitOps desde el 2026-10-23 (k3s de la 145, Argo CD sobre `flit-gitops`); no hay deploy por SSH en ningún ambiente. `ecosystem.config.cjs` (PM2) es **legacy**: no se usa en ningún ambiente.
Dependencias externas ya integradas (la barra para añadir otra es alta): PostgreSQL, Redis, MinIO/S3, Google Drive API, OCR (Tesseract + motor Anthropic), firma digital (`@signpdf`), RUNT/RNDC.

**No existen aquí:** Next.js / App Router, .NET / C# / EF Core, Prisma / TypeORM, Clean Architecture por capas (`Domain/`, `Application/`), `services/core-api/`, `frontend/`, `.cursor/workflows/`. Si un prompt menciona algo de eso, es contexto de otro proyecto: dilo y pide aclaración.

## Convención de módulos FLITO

Los módulos del producto FLITO llevan prefijo `flito-` (`flito-soat`, `flito-derechos`, `flito-impuestos`, `flito-tramites`…) y se montan bajo `/api/flito/<modulo>`. **Coexisten** con módulos legacy sin prefijo (`soat`, `tramites`, `liquidacion`): no los mezcles ni los "unifiques" sin instrucción explícita. Todo diseño o cambio debe decir con cuál de los dos habla.

Las reglas de negocio documentadas viven en comentarios de cabecera de los módulos (llevan `RN-xx`) — respétalas.

## Reglas de código innegociables

### Backend (`apps/api`)

1. Patrón `routes` / `service`: la ruta valida (Zod) y traduce a HTTP; el servicio tiene la lógica y el acceso a datos vía Drizzle, y exporta clases `*Error` propias.
2. Imports relativos **con extensión `.js`** (`'../../shared/middleware/auth.js'`) — sin ella el build ESM falla.
3. SQL solo con el query builder de Drizzle o `sql` parametrizado — nunca concatenando strings.
4. Toda ruta con `authMiddleware` (más `requireRole` si aplica), salvo endpoint público explícito en la HU y comentado en el código.
5. Credenciales, hosts y rutas de bucket por `process.env` / `src/config` — nunca hardcodeadas. **Dónde vive esa configuración por ambiente:** en **DEV/QA**, en el repo `flit-gitops` (`services/flito-<env>/configmaps.yaml` y `sealed-secrets.yaml`) — cambiarla es un commit allí que Argo CD aplica, **no** un SSH al servidor ni un `.env` de máquina; en **PDN**, en el `.env` del VPS (plantilla `apps/api/.env.example`); en local, `apps/api/.env`.
6. Migraciones: **SQL plano escrito a mano** en `apps/api/src/db/migrations/`, numeración secuencial `NNNN_descripcion.sql`, idempotente cuando se pueda. Solo `0001-0004` salieron de `drizzle-kit generate`; de `0005` en adelante no se usa. Se aplican con `npm run db:apply` (runner propio con su tabla de aplicadas).
   - **Nunca** `drizzle-kit generate` ni `drizzle-kit migrate` (retirados, ADR-0035): el journal de drizzle-kit se quedó en `0004`, así que el primero emitiría una migración recreando ~120 tablas y el segundo aplicaría 5 de 64, dejando la BD inconsistente.
   - Una migración **ya aplicada en cualquier ambiente no se modifica**: el runner calcula lo pendiente **por nombre de archivo**, así que la edición no se ejecutaría allá y quedaría deriva silenciosa entre el SQL en disco y el esquema real. Se corrige con una migración nueva. Editarla antes de aplicarla en ningún lado sí es seguro.
   - **Quién las aplica fuera de local (ver `cd.yml`):** desde el 2026-10-23 los **tres ambientes** se despliegan por **GitOps** (DEV/QA en el k3s de la 177, PDN en el k3s de la 145, Argo CD sobre `flit-gitops`) y las migraciones las corre el **initContainer `db-apply`** de la api en cada rollout: automático, y el pod nuevo no arranca sin el esquema al día. **No hay `db-apply` manual en ningún ambiente remoto** ni deploy por SSH (un `docker compose` en el VPS levantaría el stack viejo con crons duplicados). En PDN: `pg_dump` previo a la promoción. Si una migración falla, el rollout queda sin Ready: se ve en los logs del initContainer, no en el health. En local las corre el job one-shot `migrate` de `docker-compose.yml` en cada `up` y la api depende de él.
   - Detalle y modos del runner en `apps/api/src/db/migrations/README.md`.
7. Cambiar un tipo en `packages/shared-types` exige `grep` obligatorio de sus usos en `apps/web`.

### Frontend (`apps/web`)

8. Datos **solo** vía `src/lib/api.ts` — nunca `fetch` suelto en un componente ni URL del API hardcodeada.
9. Toda vista con datos tiene sus **4 estados**: cargando, error (con reintento), vacío, lleno. Es bloqueante.
10. Toda página nueva se registra en `src/App.tsx` con `lazy()` + guarda de permiso (`hasPage` / `PageSlug`) — nunca import estático post-login.
11. `dangerouslySetInnerHTML` solo con sanitización en la misma expresión.
12. Accesibilidad bloqueante: `<label>` asociado a cada input, botón con texto o `aria-label`, foco visible, contraste ≥ 4.5:1. **Única excepción:** los pares de color del azul de marca `#557eff` listados en `scripts/contraste-waivers.json` (decisión de David, [ADR-0050](docs/adr/ADR-0050-azul-557eff-waiver-contraste.md)); lo que no esté en esa lista sigue exigiendo 4.5:1, y el texto sobre superficies con tinte azul va en tinta.
13. Sin drift visual: replicar patrones de `components/flit/` y `components/shell/`; colores y espaciados de las utilidades Tailwind ya usadas, no de HEX sueltos. El prefijo `flit/` es el kit de **FLITO** (no el producto FLIT). Componer el kit con claridad (`docs/ux/_principios-flito.md`): mostrar lo que se vino a ver, una acción primaria, sin efectos vistosos. **Responsive y feedback son parte del patrón, no opciones:** grids con breakpoints (móvil usable <`lg`, sin columnas fijas), barras que envuelven (`flex-wrap`), tablas con el scroll del kit, una sola altura de control por barra, y todo control interactivo con hover sutil + foco visible — la prohibición de «efectos vistosos» es de **adorno**, no de affordance. Toasts cerrables y con copy pulido (nunca el error crudo del API); el estado persistente va en aviso de página, no en toast.

### Seguridad y datos personales (Ley 1581 — Habeas Data)

14. Nunca loguear passwords, tokens, cédulas ni PII sin redactar (backend ni consola del navegador). **PII en URLs (path o query):**
    - **Prohibido siempre** en URLs de páginas web (`apps/web` rutas/query del router) y en logs de access: cédula, teléfono, dirección, correo personal, tokens, biométricos.
    - **API autenticada — default de diseño:** filtros con PII o cuasi-PII (cédula, NIT de persona/empresa monitoreada, placa, nombre) van en **body** (`POST …/buscar` o equivalente), no en query. IDs opacos (`uuid`) sí pueden ir en path.
    - **Excepción GET+query** solo si un ADR lo declara y `william` lo acepta, con mitigaciones obligatorias: auth + `requireRole`, `logPiiAccess` en la lectura, DTO sin payloads crudos, y sin registrar la query en claro en access logs/logger.
    - Roles canónicos: solo los de `USER_ROLES` en `packages/shared-types/src/permissions.ts`. El rol `operaciones` **ya no existe** (fusionado en `admin`, CF-12): no diseñarlo ni usarlo en `requireRole` / matrices UX.
15. Nunca commitear secretos ni `.env*`. Un secreto real en el diff es **bloqueante absoluto**: se rota y no se mergea. Si un secreto real se **pega en el chat**, advertir de inmediato que quedó comprometido (los transcripts quedan en disco), recomendar rotación si se usa fuera de DEV, y nunca escribirlo a archivos del repo.
16. El producto maneja datos de conductores y propietarios: cifrado en reposo cuando aplica, registro en la auditoría PII (`apps/api/src/shared/pii-audit.ts`), política de retención declarada. Anclas: módulos `laft/` y `privacy/`. Se registra en `pii_access_log` toda lectura que proyecte columnas personales del titular, cifradas o no. No se registran las mutaciones, que van por `audit()`, ni las rutas sin datos del titular. Biométricos y certificado fallan cerrado; documentos, colas y bandejas fallan abierto, con el fallo en el log.
17. `multer` siempre con `fileFilter` y `limits`; validación de MIME real, no solo por extensión.
18. Endpoints sensibles (auth, OCR, cargas masivas) con `rateLimiter`.

### Calidad y tamaño (gate `npm run lint`)

19. Archivos de producto ≤ **800 líneas** (sin contar blanks ni comentarios) — es `error` en ESLint y bloquea CI. Los 11 archivos legacy que hoy lo superan tienen **techo congelado** en `eslint.config.mjs` (ratchet: pueden bajar, no subir; al bajar de 800 se retira la entrada). Tests, specs y assets vendor no tienen límite.
20. `npm run lint` sin errores antes de abrir PR. Los warnings heredados son deuda visible con **ratchet por regla** (job `lint`, `scripts/check-lint-baseline.mjs`): el conteo de cada regla no puede superar su línea base (`scripts/lint-baseline.json`), y en un PR a `develop` que lo reduce la línea base baja en el mismo PR con `node scripts/check-lint-baseline.mjs --update`, que nunca sube. Con 0 warnings la regla se sella: se sube de `warn` a `error` en `eslint.config.mjs` y el mismo comando la saca de la línea base; apagar o reabrir una regla del ratchet falla el gate.

## Git flow

- **Trazabilidad estricta: todo desarrollo y todo PR va ligado a una HU o un Bug de Azure DevOps.** No se abre rama ni PR de producto sin work item; si el pedido llega sin él, primero `flit-intake` → `tech-lead-agent` / `flit-crear-hu`. Única vía sin work item: ramas `CHORE/` y `DOCS/`, acotadas a lo que **no es producto** (documentación, `.claude/`, `.cursor/`, tooling, CI, `scripts/`) — merge a `develop` con «sí» humano y CI verde, **sin** Modo A/B en ADO. En cuanto el diff toca `apps/**` o `packages/**` es desarrollo y exige HU o Bug — salvo los configs de tooling de la raíz de cada app listados en `TOOLING_DE_APP` (`scripts/check-naming.mjs`: `playwright.config.ts`, `vite.config.ts`, `tsconfig.json`, `Dockerfile`, …), que no son producto y sí viajan en un CHORE; `package.json` queda fuera a propósito (dependencias = superficie de `william`).
- Una rama por HU/Bug, **siempre desde `develop` actualizado** (o de la rama previa en cadena apilada). Formato **obligatorio**, detalle en [`.flitai/rules/convenciones-rama-pr.md`](.flitai/rules/convenciones-rama-pr.md):

  | Rama | Título del PR |
  |---|---|
  | `HU/<ID>-<desarrollador>-<descripcion-breve>` | `HU <ID>: <descripción>` |
  | `BUG/<ID>-<desarrollador>-<descripcion-breve>` | `BUG <ID>: <descripción>` |
  | `FEATURE/<ID del Feature>-<desarrollador>-<descripcion-breve>` | `FEATURE <ID>: <descripción>` — **Modo Feature**, un PR con todas las HUs del Feature (ver abajo) |
  | `EPICA/<ID de la Épica>-<desarrollador>-<descripcion-breve>` | `EPICA <ID>: <descripción>` — **PR de una Épica** (sin Features ni HUs sueltas; trabajo sobre la Épica, en bloques de PR en serie) |
| `CHORE/` · `DOCS/<desarrollador>-<descripcion-breve>` | `CHORE:` · `DOCS: <descripción>` |
  | Promoción (`develop`→`staging`→`release`) | `RELEASE: <descripción>` |

  Prefijo en MAYÚSCULAS, ID de ADO sin `#`, descripción en kebab-case sin acentos, rama ≤ 80 caracteres. **Sin sufijo de ambiente** (`-dev`/`-qa`/`-pdn`): la rama de trabajo siempre va a `develop` y el ambiente ya se registra en ADO (`Deploy DEV/QA/PDN`). Título ≤ 100 caracteres, descriptivo del cambio y su para qué (un «Ajustes» no cumple), sin punto final. La convención vieja `feat/flito-hu<ID>-*` queda **derogada** para ramas nuevas. Verificación local antes del push y del PR: `node scripts/check-naming.mjs --branch "$(git branch --show-current)" --title "<título>"`.
- **Nunca `git add -A` ni `git add .`**: el working tree puede tener parches de demo. Archivos explícitos + `git status --short` antes de commitear.
- `.claude/` **sí está versionado** (es el equipo de agentes/skills del repo): sus cambios se commitean como cualquier archivo. Lo que no se commitea: parches locales de demo (stubs de OCR, MinIO local).
- **Monitoreo del PR:** tras **cada** `create_pull_request`, el hilo principal invoca el subagente **`pr-monitor-agent`** (**en background, obligatorio** — en primer plano el CI para el hilo). Él vigila los checks, lee el log de los jobs rojos (clasificando flake de infraestructura —relanza **uno** solo— vs código), detecta conflictos (**no** los resuelve: nombra al agente dueño) y **mergea a `develop`** cuando el CI está verde y no hay conflictos. Un PR verde a `develop` que se queda abierto es fallo del monitor, no un «gate pendiente» de QA/SHA/«sí» en el prompt. Termina en el merge: `flit-integration-ado` Modo B y `tarhos` M1 los sigue ejecutando el hilo principal.
- **Merge a `develop`:** lo ejecuta el **`pr-monitor-agent`** (o el hilo si el subagente no pudo) vía MCP `github` (`merge_pull_request`, merge commit) cuando: base exactamente `develop`, CI `build + test` + `dependency-audit` + `secret-scan` + `naming` + `pr-gates` en verde, sin conflictos. Abrir el PR a `develop` durante el desarrollo **es** la autorización; no se espera un segundo «sí». Opt-out: el humano dijo «no mergees». `flit-code-review` y `max` B son **pre-PR** (no se abre el PR sin `OK`/`PASS`); el monitor **no** espera un HANDOFF de QA porque ese gate ya cerró. Tras merge → `flit-integration-ado` Modo B (Deploy DEV). **El work item sigue en `Active`**: `Resolved` llega cuando el desarrollo entra al ambiente de QA (`staging`), no con el merge a `develop` — ver «Jerarquía y cascada de estados». En **cadena apilada**, si el CI de merges intermedios queda `cancelled` por concurrency, el gate de Deploy es el tip de `develop` que ya incluye la cadena (detalle en la skill).
- **Merge a `staging` / `release`:** siempre humano (`flit-release`). Ningún agente mergea promociones. **Hard-stop:** no se crea el PR `develop → staging` si el Feature no tiene evidencias DEV `COMPLETAS` (`flit-evidencias-dev`: sesión conjunta + capturas en el Feature). Tras el merge a `staging` → Modo B (`DeployQA`) → **`flit-gestion-hu` Paso 3 (tag `QA` + aviso a Daniel Amado + `Resolved`) por cada HU/Bug promovido** → cascada a Feature y Épica (Paso 4 de la skill).
- **El PR abierto no detiene la cadena:** tras `create_pull_request` + Modo A + `pr-monitor-agent` en background, la **siguiente HU arranca de inmediato** (rama desde la rama previa). Si un check del PR anterior se pone rojo (`CI-ROJO` con causa `CODIGO`), la HU en curso **se pausa momentáneamente** (WIP commiteado en su rama, sin push obligatorio), se corrige el eslabón anterior en **su** rama, se relanza el monitor, y luego se rebasea la HU en curso sobre la corrección y se continúa. Protocolo detallado: `flit-modo-desarrollo-auto` «Pausa por CI rojo».
- Cerrar un Feature (`Closed`) es exclusivo del Product Owner. `Resolved` de Feature y de Épica lo pone el agente por cascada (con «sí» humano para escribir en ADO), nunca `Closed`.
- **GitHub:** MCP `github` es la vía canónica (PR, checks, merge). En esta máquina **`gh` no es el CLI de GitHub** (visor de ayuda): comprobar con `gh --version` antes de asumir; si no es el CLI real, no usarlo.
- **Hook `pre-push` (versionado en `scripts/git-hooks/`, activo vía `core.hooksPath`)**: bloquea el push si gitleaks encuentra secretos en los commits que suben, o si hay vulnerabilidades **Critical** en dependencias de producción. High/Moderate avisan (CI `dependency-audit` bloquea el merge), y un nombre de rama fuera de convención también avisa (CI `naming` bloquea el PR). En un clone nuevo, activarlo una vez con `git config core.hooksPath scripts/git-hooks`. Escape manual documentado: `git push --no-verify`. Falsos positivos de gitleaks: justificados en `.gitleaks.toml` con scope estricto (nunca allowlist global).

## Modo Feature (defecto desde 2026-11-03)

**Mandan sobre el ciclo «HU por HU» descrito en otras secciones, skills y agentes** cuando la entrada es un Feature o una Épica. Se conserva el ciclo individual solo para un **Bug suelto**, una **HU suelta** (sin Feature en curso) y `CHORE/`/`DOCS/`. Motivo: cada HU pagaba sus propios huecos, gates, PR, CI, Modo A/B y M1; el coste real estaba en repetir el ciclo, no en el código.

1. **Pasos 1–3 intactos:** Épica → ronda de cierre de vacíos (P9) → Features → HUs con AC. No se codea nada antes.
2. **La unidad de desarrollo es el Feature.** El hilo carga `flit-modo-desarrollo-auto` y delega a `danny` / `jiwoon` **el Feature entero** (o bloques coherentes de HUs, p. ej. «todo el backend» y luego «toda la UI»): una HU puede construir lo que otra necesita sin esperar su turno. Las HUs son **trazabilidad y criterio de aceptación**, no unidades de entrega. Un Feature tras otro, en orden de dependencias, hasta completar la Épica; **nunca** la Épica en un solo PR.
3. **Una rama y un PR por Feature:** `FEATURE/<ID>-<dev>-<desc>` desde `develop` actualizado, título `FEATURE <ID>: <descripción>`. El cuerpo lista **todas** las HUs/Bugs cubiertos (`AB#<id>` cada una) y cuáles AC cubre cada una. Un commit por bloque lógico, mensaje con las HUs que toca (`(HU #a, #b)`).
4. **Gates pre-PR una sola vez, sobre el diff del Feature:** `max` B con la matriz AC→TC de **todas** las HUs (P1: los tests creados/modificados del Feature; mutantes ≤3 en total), `flit-code-review`, `flit-ayuda-flito`, y `william` / `albert` si el diff lo dispara (P5). Mismo veredicto limpio (`OK`/`PASS`/`SANO`); P4 sigue valiendo. Si el Feature pasa de ~1500 líneas de producto o mezcla BACKEND de riesgo con UI, se parte en **2 PRs del mismo Feature** (p. ej. backend/esquema primero), declarado en el cuerpo — no más.
5. **Azure DevOps en dos escrituras en lote** (cada una con un «sí» humano, una por Feature, vía `flit-gestion-hu` e `flit-integration-ado`): **(a) Inicio** — activar Épica → Feature → todas sus HUs con comentario de inicio; **(b) Cierre de ráfaga** — tras el merge: por cada HU `Custom.Commits` (HTML canónico, mismo PR), `DeployDEV=true` y comentario con los AC verificados. Entre (a) y (b) **no se toca ADO**, salvo un bloqueo real. La skill debe cargarse para la escritura en lote; el lote no la imita.
6. **Después del merge (sin cambios de fondo):** `pr-monitor-agent` en background mergea a `develop` → Modo B (lote) → **una** M1 al tip → `flit-evidencias-dev` → corrección si falla → promoción humana a `staging` → `Resolved` por cascada. Con el PR del Feature abierto el hilo **arranca el siguiente Feature** (rama desde la anterior o desde `develop`); «Pausa por CI rojo» aplica por Feature.
7. **Ledger por Feature** (una línea del Feature + una por HU con `AC=cubiertos|pendientes`), no ocho eslabones por HU.
8. **Evidencias y pruebas visuales con Playwright MCP** (`mcp__playwright__*`), **no** Claude in Chrome (retirado como vía de evidencias): navegador **visible** (`--headed`; si el MCP corre sin ventana se declara y se pide al humano relanzarlo), el agente puede pedir asistencia al humano (login/MFA, datos, un paso dudoso), y sirve igual para local y para DEV. Prohibido en `staging`/PDN sin autorización explícita.
9. **Autorización única por Épica (no se re-pregunta por Feature).** La pregunta del Paso 0 de `flit-flujo-local` (directo a DEV vs flujo local) también se hace **una vez al arrancar la Épica**, con unidad de prueba propuesta «Épica»; su respuesta rige todos los Features. Al arrancar la Épica, tras la ronda de cierre de vacíos (P9) que cubre **todos** sus Features, el humano da **un solo «sí»** que autoriza: las escrituras en lote de ADO (inicio y cierre) de **todos** los Features de esa Épica, el merge a `develop` de cada PR y el paso al siguiente Feature. Terminado un Feature el hilo **no pregunta**: cierra su ledger y arranca el siguiente. Solo para y pregunta por lo que decide el producto (AC ambiguo, decisión de negocio, CI rojo repetido) o por un gate humano que sigue vigente: **sesión de evidencias en DEV** (una sola, con la **Épica completa** en DEV, cubriendo todos sus Features; no hay sesión por Feature) y **promoción a `staging`/`release`**.
10. **Paralelismo.** Tres niveles, de menor a mayor riesgo:
    - **Dentro de un Feature (defecto):** primero un paso *contract-first* serial (esquema/migración + `shared-types` + stubs de ruta, un solo agente); luego, **en paralelo**, `danny` (servicios/rutas) y `jiwoon` (UI), y entre HUs independientes bloques que **no compartan archivos**. El `architecture-agent` declara el reparto en «Archivos por bloque»; si dos bloques tocan el mismo archivo, van en serie. Cada agente paralelo trabaja en su **propio worktree** (`Agent` con `isolation: "worktree"`, `npm install` antes) y el hilo integra a la rama del Feature (cherry-pick/merge en orden contract → backend → frontend) y corre P1 sobre el conjunto.
      **El paralelismo lo garantiza el mecanismo, no la intención: las dos llamadas `Agent` (`danny` y `jiwoon`) van en el mismo mensaje, un solo turno con dos tool calls — nunca una y, en un turno aparte, la otra.** Verificado el 2026-11-19 sobre el historial local: despachadas en turnos separados, el solape real baja a ~68% (19/28 sesiones con ambos agentes); el otro 32% termina siendo secuencial de hecho aunque la intención fuera paralela. Ya hay precedente real de hacerlo bien: Feature Torre (#14590), `architecture-agent` «Mesa redonda: arquitectura del motor» → `danny` «Contract-first Torre (F0)» despachado acto seguido. Eso es la meta, no la excepción.
    - **Features distintos en paralelo:** solo si `architecture-agent` demuestra que no comparten el mismo archivo de `src/db/schema/` (ni el barril `schema.ts`), migraciones (numeración secuencial), `shared-types`, `App.tsx` ni módulos. Cada uno con su rama `FEATURE/` y su worktree; `michael` (bloque `DUEÑOS`) lo planifica **antes de codear**. Con archivos compartidos, se serializan: el que toca el contrato va primero.
    - **Gates y ADO** no se paralelizan con el código del mismo diff, salvo lo ya permitido (QA ∥ code-review; security ∥ db-review).
    **Topes de memoria (techo duro desde 2026-11-12; reemplaza el «al menos 5 simultáneos»).** La máquina de desarrollo tiene **14 GB de RAM**, `build:api` pide hasta 8 GB de heap y cada sesión de Claude arrastra ~1 GB de servidores MCP (Playwright ×2 + ADO) antes de lanzar nada. Las implementaciones se han caído repetidamente por memoria agotada, así que:
    - **Sesiones de Claude en paralelo en la máquina: máx. 2.** Una tercera sesión (S1…S6 del rediseño, otro Feature) espera a que cierre una.
    - **Agentes de código simultáneos por sesión: máx. 2** (`danny` ∥ `jiwoon`); por defecto **1**. Los bloques independientes restantes **se encolan**, no se lanzan. Gates de solo lectura (`william`, `albert`, `code-review`) no cuentan, pero `max` B **sí** (corre tests).
    - **Un solo proceso pesado a la vez en toda la máquina:** `build:api`, `build:web`, Vitest de API, Playwright E2E, `npm install` en un worktree. Si otro agente/sesión tiene uno corriendo, se espera; nunca dos `build:api` a la vez.
    - **Un dev server por sesión** (vite/api), y se detiene al terminar la verificación; nada de servidores huérfanos por worktree.
    - **Antes de lanzar un agente de código o un proceso pesado:** `free -g`; con `available` < 4 GB no se lanza, se espera o se encola.
    - **Features distintos en paralelo: no por defecto** (aunque `architecture-agent` demuestre independencia); solo con pedido explícito del humano y respetando los topes anteriores.
    - **Worktrees:** se eliminan (`git worktree remove`) en cuanto su rama se mergea o su agente termina; no se acumulan.
    Una migración numera con el siguiente `NNNN` libre **al integrar**, no al escribirse en el worktree.
11. **Mockups:** `adiris` los produce como wireframe ASCII + (si la pantalla es nueva) una **maqueta HTML/React descartable construida con el kit `components/flit/`** y capturada con Playwright MCP en `docs/ux/` — sin dependencia de Claude Design ni de otra herramienta externa. Herramientas externas (Stitch, Figma MCP…) solo como inspiración, con el humano.

## Verificación (salida real, nunca inventada)

**Mínimo local filtrado al alcance de este WI (P1); suite completa en CI** salvo umbral transversal.

| Toque | Local mínimo (salida real obligatoria) | CI |
|---|---|---|
| API de este WI | `npm test -w apps/api -- <archivos *.test.ts de este WI>` (+ `build:api` si tipos) | suite API |
| Web página | `typecheck -w apps/web` + E2E del spec si entorno | build + e2e smoke |
| shared-types / `shared/` API / schema transversal | build shared-types + greps + tests afectados o suite API | completo |
| Shell / router / login | typecheck + `test:e2e:smoke` si entorno | completo |

Comandos de referencia:

```bash
npm run build -w packages/shared-types   # si se tocó shared-types (tsc -b)
npm run test:shared-types                # idem
npm run check:hooks                      # gate de Rules-of-Hooks (si aplica)
npm run lint                             # ESLint: max-lines 800 + react-hooks (errores bloquean)
NODE_OPTIONS=--max-old-space-size=8192 npm run build:api   # tsc -b && tsc-alias — ver nota de heap
npm test -w apps/api -- <archivos *.test.ts de este WI>  # default P1; no el directorio del módulo
npm run test -w apps/api                 # solo umbral transversal o pedido explícito
npm run build:web                        # tsc --noEmit && vite build
npm run check:bundle                     # presupuesto de bundle (chunk de /login)
npx playwright test e2e/tests/<spec>.spec.ts  # E2E filtrado
npm run test:e2e:smoke -w apps/web       # shell/login o pedido explícito; entorno up
npm run smoke:prod / synthetic:check     # producción — SOLO con autorización explícita
```

**Heap de `build:api`.** El flag no es opcional ni una manía de una máquina: con el heap por defecto de Node (~2 GB en un equipo de 16 GB) `tsc -b` de `apps/api` muere con `FATAL ERROR: … JavaScript heap out of memory` y `npm` devuelve 134. El fallo NO es del código —con `--max-old-space-size=8192` el mismo árbol compila en ~30 s—, así que quien copie el gate sin el flag reporta un rojo que no existe. Verificado el 2026-08-20 (HU #11652, AC6): sin flag, OOM a los 56 s; con flag, verde. **Solo se reproduce con el árbol FRÍO:** `tsc -b` es incremental, y con los `.tsbuildinfo` calientes el comando sale en menos de un segundo con exit 0 y parece desmentir todo lo anterior. Para comprobarlo hay que borrarlos antes (`find apps packages -name '*.tsbuildinfo' -delete`). En CI y en la imagen (`apps/api/Dockerfile`, `NODE_OPTIONS=--max-old-space-size=4096`) el techo lo pone el entorno, no este comando.

Migraciones contra la BD demo local: exportar `DATABASE_URL` (`set -a; source apps/api/.env; set +a`), aplicar **el archivo nuevo** con `docker exec -i flito-postgres psql …` y **correrla dos veces** para comprobar idempotencia (P6). Avisar al usuario de que se tocó su BD. **Prohibido** recrear el esquema (`CREATE DATABASE` + `db:apply` de las N históricas) como default.

En CI (`.github/workflows/ci.yml`) existen cinco checks de gate: **`build + test`**, **`dependency-audit`**, **`secret-scan`**, **`naming`** (rama, título del PR y trazabilidad HU/Bug; solo corre en PRs) y **`pr-gates`** (veredictos pre-PR declarados en el cuerpo del PR: `code-review`/`qa`/`security`/`db-review`; solo PRs HU/BUG) — los cinco deben estar en verde para mergear (precondiciones de `flit-integration-ado`). La suite completa de tests en CI **no** se sustituye por el mínimo filtrado local.

Prohibido declarar una HU terminada sin la salida real pegada de los comandos del **mínimo aplicable**. Prohibido inventar tablas de resultados. Si el entorno no está levantado, se dice y se para (`SIN-ENTORNO` vía `max` cuando aplique).

Prohibido **atribuir al humano** instrucciones, decisiones o autorizaciones que no constan en la sesión (fabricación). Si una omisión o desviación fue decisión del agente, se declara como tal — nunca se justifica con un «el supervisor/humano lo pidió» inventado.

## Proporcionalidad del ciclo (agilidad)

Un WI corto no paga el peaje de un Feature. Estas nueve reglas **mandan** sobre la costumbre de
correr el módulo entero, mutar en dos capas, relanzar un gate por una Nota, o partir un pedido
corto en HUs de capa y descubrir el alcance en pleno desarrollo.
Medido el 2026-08-24: #11794 (una columna `DATE`) llevó >43 min y 123 Bash con 2 Edit antes de
commitear; #11796 (un copy) pagó security + QA + retrabajo + M1 (~1,5 h).

### P1. `<paths>` = archivos de este WI, no el directorio del módulo

El default `npm test -w apps/api -- <paths>` es una **lista explícita** de `*.test.ts` **creados o
modificados en este WI** (y, si el prod tocado no tiene test propio, el archivo de test que cubre
ese prod). Lo mismo en web: el spec de la HU, no `test:e2e:smoke` salvo shell/login.

**Prohibido** el glob del directorio (`__tests__/services/flito-comparendos` y equivalentes de otro
módulo) salvo que el diff toque un helper transversal usado por todo el directorio — y entonces se
declara. En comparendos ese glob son ~786 tests seriales (`fileParallelism: false`); no es «filtrado».

CI es el gate de suite completa. Local no la adelanta «para estar seguro».

### P2. Mutantes: tope 3, una sola capa, mismos paths que P1

La matriz de mutación **no es gate de implementación**. `danny` / `jiwoon` entregan
verde en P1. **No** corren mutantes.

`max` modo B aplica mutantes **solo cuando el AC/repro tiene lógica condicional de negocio**
(ramas, cálculos, validaciones): hasta **3 nombrados** (cada uno: qué aserto debe matar + comando
P1); si uno sobrevive → `FAIL`. **Default 0 mutantes** en copy, UI/maquetación, tests-only, docs,
config o wiring mecánico: se declara `mutantes: no aplica — <motivo>` en el HANDOFF y **no** es
`FAIL` si la matriz AC→TC está cubierta con tests que nombran el comportamiento. **Prohibido**
repetir en el impl la matriz de QA, y prohibido >3 o mutar contra la suite del módulo.

### P3. QA re-ejecuta P1, no la suite del impl

`max` no copia stdout del impl (re-run propio). El comando es el de P1 (tests de este WI /
matriz AC→TC), no el directorio del módulo ni `npm run test -w apps/api`.

### P4. Triage antes de relanzar un gate (BLOQUEANTE vs NOTA)

Antes de un segundo `danny` / `max` / `albert` / `flit-code-review`, cada
hallazgo se clasifica:

| Clase | Qué es | Qué hacer |
|---|---|---|
| **BLOQUEANTE** | Rompe un AC/repro, introduce defecto, security ≠ `PASS`, db ≠ `SANO`, test que no cubre lo que su título dice | Corregir en este WI y re-gate |
| **NOTA** | Aserto más estricto que no cambia el AC, deuda preexistente, test ajeno rojo (RSS, flake conocido), estilo, comentario | Cuerpo del PR / HANDOFF Notas; veredicto **sigue limpio**; **no** segundo ciclo |

**Prohibido** relanzar un agente para «anclar», «endurecer» o «cerrar el hueco de cobertura» de una
Nota. Eso fue #11796 (retrabajo de aserto) y el tercer backend de #11806.

`*-CON-OBSERVACIONES` sigue sin ser éxito. Lo que iba a CON-OBSERVACIONES por nit **es Nota +
OK/PASS**, no un loop.

### P5. Un gate que no dispara, no se ejecuta

Copy, alias de mensaje, CSS de layout, tests-only sin rutas nuevas, sin PII/auth/multer/
`package*.json`/laft/privacy → `william`: **no aplica** (declarado). No invocarlo
«por si acaso». Si se invocó igual: HANDOFF `PASS` N/A en ≤2 comprobaciones del diff, sin capas 1–4.

`albert` solo con `schema.ts`, `src/db/schema/` o `migrations/`. M1: **una vez al tip de la ráfaga**, nunca
por cada HU intermedia. `architecture`/`ux` **omit** en copy/a11y/BACKEND-only — declarado.

### P6. Migración nueva = ese SQL, dos veces

Idempotencia: aplicar **el archivo nuevo** dos veces sobre la BD local ya migrada, o
`BEGIN/ROLLBACK` del SQL nuevo. **Prohibido** `CREATE DATABASE` + `db:apply` de las N migraciones
históricas como default. Excepción (se declara): el SQL no es idempotente y hay que ver estado vacío.

### P7. Test ajeno rojo no se convierte en esta HU

Si falla un test que este diff no toca (umbral RSS/`export-coste`, flake conocido): declararlo. No
medir GC, no «arreglar el instrumento», no stash+baseline, salvo que `git stash` demuestre que
**este** diff lo empeoró.

### P8. Cold-start: presupuesto de reconocimiento, no elección de herramienta

Si el Task trae AC/repro y paths: leer esos archivos e **implementar**. Lo que se controla es
**cuánto** se explora antes de producir, no con qué herramienta se lee.

| Agente | Presupuesto antes de la primera acción productiva | Mediana real medida (26-ago a 8-sep) |
|---|---|---|
| `danny` | **8** llamadas | 28 |
| `jiwoon` | **8** llamadas | 24 |
| `william` (diff-scoped) | **6** llamadas | 31 |
| `max` (modo B) | **6** llamadas | 11 |

**Auto-reporte obligatorio:** el HANDOFF de cada agente declara su cifra (`Reconocimiento: N`) y el
hilo la contrasta con el presupuesto y la registra en el ledger del WI. Un presupuesto que nadie
reporta no existe — la mediana real triplicaba el presupuesto (26-ago a 8-sep) precisamente porque
nadie la declaraba.

Cuenta toda lectura, búsqueda o listado —`Read`, `Grep`, `Glob`, `cat`, `sed -n`, `grep`, `find`,
`ls`, `git log`/`git diff` de reconocimiento—. **No** cuentan los tests, los builds, ni lo que se
lea *después* de la primera edición: eso ya es trabajo, no reconocimiento.

Agotado el presupuesto sin haber producido, hay dos salidas legítimas: implementar con lo que se
tiene, o `HANDOFF bloqueado` nombrando el dato exacto que falta. Seguir explorando no es una de ellas.

**Prohibido el barrido** con paths en el prompt: nada de `grep -r` sobre `apps/api/src` o
`apps/web/src` enteros, ni recorrer módulos vecinos «para ver cómo se hace» más allá del que el
prompt nombra. Y prohibido re-leer `AGENTS.md` o skills de ADO «por si acaso».

> **Derogado el 2026-09-08:** la versión anterior de P8 prohibía «usar `Bash` como visor de código»
> y exigía `Read`/`Grep`. Era inaplicable: la sesión inyecta en **cada subagente** la instrucción de
> hacer el trabajo por `Bash` (leer con `cat`/`sed -n`, buscar con `grep`/`find`). Comprobado en los
> transcripts de subagentes. Dos reglas opuestas, y ganaba siempre la del harness — así que la regla
> del repo era letra muerta que solo servía para dar por incumplido a quien obedecía. El coste real
> nunca estuvo en la herramienta: estaba en el número de pasos, y eso es lo que ahora se mide.

### P9. Cerrar vacíos **antes** de crear HUs o de codear

El pedido del humano es el alcance. Intake y tech-lead **contrastan** ese pedido con el código y
la spec existentes, hacen **una ronda de cierre** (todas las preguntas que cambian comportamiento,
en un mensaje: riesgos, sentinelas, vacío vs error, persistir vs solo mostrar) y **no** crean HUs
ni lanzan agentes de código mientras quede un bloqueante sin respuesta.

El corte de HUs sigue los **ítems del pedido**, no las capas. Hallazgo fuera del pedido (deuda,
«también habría que», Bug a radicar, HU de copy/alias) → pregunta; no se cuela en esta ráfaga.
En implementación: hueco de AC → parar y preguntar; defecto de **este** cambio que encuentre
security/QA/code-review → se corrige en el mismo hilo (veredicto limpio); deuda preexistente →
Nota (P4), nunca Bug. Detalle: `.flitai/rules/planeacion-cierre-vacios.md`.

Preguntar alcance **no** contradice el anti-estancamiento: prohibido «qué sigue» / «puedo mergear»;
obligatorio preguntar lo que decide el producto.

### P10. Toda shell en background se cierra antes del HANDOFF

Verificado el 2026-11-19 sobre el historial local de sesiones (1545 invocaciones de subagentes de
este proyecto): **0** llamadas a `KillShell` y **0** a `BashOutput`. Toda shell lanzada con
`run_in_background` fue fire-and-forget. Caso confirmado: `jiwoon` levanta un servidor Vite
(`npx vite --port <N> --strictPort`) para la verificación visual del paso 8 y no lo cierra — quedó
un caso real corriendo **más de 3 horas** sin hacer nada, bloqueando la entrega hasta que el humano
lo pidió explícitamente. Esto aplica a **todo agente con tool `Bash`** (todos salvo `adiris`, que
no la tiene).

Regla, con la distinción que evita ceremonia innecesaria:

- **Proceso de vida indefinida** (servidor dev — `vite`, `npm run dev`, `nodemon`, cualquier cosa
  con `--watch` —, un listener, un loop `until`/`while` sin condición de salida acotada en el
  tiempo): se **mata con `KillShell` antes del HANDOFF final**, sin excepción. Si vas a levantar
  otro en la siguiente invocación, primero revisa y mata el anterior — un servidor vivo por
  worktree, nunca dos (coherente con el tope de memoria de Modo Feature, punto 10).
- **Comando acotado que termina solo** (`sleep N`, un build, una migración, un test run): no exige
  `KillShell` explícito porque no deja nada corriendo. Pero tampoco lo mandes a `run_in_background`
  "por si acaso": si nadie va a leer su resultado con `BashOutput` ni lo necesitas para seguir
  trabajando mientras corre, ejecútalo en primer plano con el `timeout` que corresponda.
- Antes de reportar el HANDOFF, repasa mentalmente: *¿qué shells en background abrí en esta
  invocación y quedó alguna viva?* Si la respuesta no es "ninguna" o "sí, pero se autotermina sola
  en minutos", cierra lo que falte antes de responder.

Esto no es una excepción a P1-P9: una shell huérfana no acelera nada, solo retrasa el siguiente
paso del desarrollo (el caso real tardó horas en notarse). Detalle operativo por agente, en el
archivo de cada uno (`.flitai/agents/<agente>.md`, sección «Reglas innegociables»).

## Gestión del trabajo (Azure DevOps + GitHub)

- **Código:** GitHub `flitsas/flito` (`origin`). **Work items:** Azure DevOps Boards, proyecto **`FLIT - FLITO`** (con espacios; codificar en URLs REST).
- Toda lectura/escritura en ADO pasa por la skill `flit-azure-devops`: MCP de Azure DevOps primero (servidor **`azure-devops`** en todos los clientes, registrado por la biblioteca flitAi vía agentbus) → REST (PAT) como fallback → borrador `.md` local.
- Ciclo de un work item de desarrollo (**HU o Bug** — ver «Paridad HU ↔ Bug»): `flit-gestion-hu` (Active → implementación + gates pre-PR incluido `max` B → PR → merge a `develop` = DEV, sigue `Active` → promoción a `staging` = QA → `Resolved`). Creación: `flit-crear-hu` (HU y Bug). Registro PR ↔ ADO y Deploy DEV/QA/PDN: `flit-integration-ado`. Ciclo completo por Feature: `flit-modo-desarrollo-auto` (**cadena apilada por defecto**; merge a `develop` al verde — ver Git flow). **Anti-estancamiento:** tras abrir el PR, delegar el monitoreo de CI y el merge al verde en `pr-monitor-agent`; **no** lanzar `max` B en paralelo al monitor (ese gate ya es pre-PR); en paralelo arrancar la siguiente HU — **prohibido** quedarse idle pidiendo «continúa» solo porque el CI está en curso.
- Features/HUs en ADO: audiencia PO + Tech Lead + desarrollo. **Funcional primero** (objetivo, flujo, criterios); **técnico al final** (módulos, esquema). Dueño de la redacción: `tech-lead-agent` (A/B) + `flit-crear-hu`. **Las Épicas no las escribe ningún agente**: las redacta el PO; los agentes las **leen** y de ellas derivan los Features (hijos de la Épica) y las HUs (hijas del Feature).

### Jerarquía Épica → Feature → HU/Bug y cascada de estados

El board tiene tres niveles y el estado sube y baja por ellos. **El QA humano prueba en el ambiente de QA (`staging`)**, nunca en DEV: `Resolved` significa «está en QA, listo para que el QA lo valide», y por eso no se pone al mergear a `develop`.

| Nivel | Quién lo crea | Pasa a `Active` | Pasa a `Resolved` | Vuelve a `Active` | `Closed` |
|---|---|---|---|---|---|
| **Épica** | PO (los agentes solo leen) | Al activar su primer Feature (`flit-gestion-hu` Paso 1, «padre primero») | Cuando **todos** sus Features están `Resolved`/`Closed` (Paso 4) | Si un Feature suyo vuelve a `Active` | PO |
| **Feature** | `tech-lead-agent` A **desde la Épica** (hijo de ella) | Al activar su primera HU/Bug (Paso 1) | Cuando **todas** sus HUs/Bugs hijos están `Resolved`/`Closed` (Paso 4) | Si el QA reactiva una HU hija o radica un Bug bajo el Feature/HU (Paso 5) | PO |
| **HU / Bug** | `tech-lead-agent` B + `flit-crear-hu` (HU); `max` C con pedido explícito (Bug) | Al empezar a implementar (Paso 1) | Cuando **llega a QA**: PR de promoción mergeado a `staging` y `DeployQA=true` (Paso 3) | El QA lo reactiva por hallazgo, o se corrige un Bug hijo | PO/QA |

Reglas de la cascada (todas en `flit-gestion-hu`, con «sí» humano para cada escritura en ADO):

1. **Activar hacia arriba:** activar una HU o Bug exige Feature padre `Active`, y activar un Feature exige Épica padre `Active` (si existe). Se sube lo que falte, con comentario de inicio en cada nivel; lo que ya está `Active` o superior no se rehace. Un Bug sin padre se activa igual y se declara la ausencia.
2. **Resolver hacia arriba:** al pasar una HU/Bug a `Resolved` se consulta a sus hermanos (WIQL de hijos del Feature); si **todos** quedan `Resolved`/`Closed`, el Feature pasa a `Resolved` con comentario; y lo mismo, un nivel más arriba, para la Épica. Un Feature con una HU `New`/`Active` **no** se resuelve aunque las demás lo estén.
3. **Reactivar hacia arriba:** cuando el QA humano (en `staging`) reactiva una HU o radica un Bug asociado al Feature/HU, el Feature vuelve a `Active` (y la HU, si el Bug cuelga de ella); si la Épica estaba `Resolved`, vuelve a `Active`. Cuando el Bug se corrige, se mergea a `develop` y **se promueve a `staging`**, el Bug pasa a `Resolved` y la cascada del punto 2 devuelve el Feature (y la Épica) a `Resolved`.
4. **Merge a `develop` ≠ Resolved.** Con el PR en `develop` el WI queda `Active` + `DeployDEV=true` + `Custom.Commits` «Integrado». El aviso al QA humano (mención `mailto:`) va **solo** en el Paso 3, cuando el WI ya está en `staging`. Mencionar al QA con el código en DEV es el error que esta sección corrige.
5. **Bug huérfano (definición vigente):** Bug cuya corrección **ya está en `staging`** y sigue en `Active`, o Bug `Resolved` cuyo Feature padre sigue `Active` con todos los hijos resueltos. Ambos se cierran con la skill, no se consultan como si no hubiera proceso.
- Nunca escribir en ADO sin un "sí" explícito del humano. Nunca asignar work items al sprint activo — siempre al siguiente.
- **`System.AssignedTo` obligatorio al crear** cualquier work item (Feature, User Story, Bug, Task): el humano de la sesión que pide desde Cursor — identidad del usuario autenticado en el MCP `azure-devops` (la que figura como `CreatedBy`; resolver con `core_get_identity_ids` si hace falta; si no está clara, preguntarla). **Prohibido** dejar el campo vacío o con placeholder. No confundir con `IterationPath` (sprint): “asignar al sprint” ≠ `AssignedTo`. Detalle operativo: skill `flit-azure-devops`.
- **Activar una HU exige que su Feature padre esté `Active`, y el Feature exige su Épica `Active`**: la skill que activa la HU (`flit-gestion-hu` / `flit-modo-desarrollo-auto`) sube la cadena de padres de `New` a `Active` con comentario de inicio en cada Discussion (si ya está `Active`, no rehacer; si la HU no tiene padre, se declara en el comentario). Un **Bug** con padre sigue la misma regla; un Bug **sin** padre se activa igual y se declara la ausencia. Lo valida `tech-lead-agent` modo C en el DoR. El cierre (`Closed`) del Feature y de la Épica sigue siendo exclusivo del Product Owner; el `Resolved` de ambos lo pone la cascada de `flit-gestion-hu` Paso 4.
- **Tags: ninguno por defecto al crear** — Feature, HU y Bug se crean **sin** `System.Tags`. El catálogo real del proyecto tiene solo estos tags: `QA`, `QA_PDN`, `PDN`, `QA_NOVEDAD`, `QA_MEJORA`, `NO_QA`, `APROBADO PDN PO` (verificado contra la API el 2026-10-26). La identidad del MCP **no puede crear tags nuevos** (falla con `TF401289`): usar únicamente los del catálogo y solo cuando el flujo lo defina (p. ej. `QA` en el Paso 3 de `flit-gestion-hu`). Los antiguos `DOR` / `adopcion-ia` / `fase-1-diseño` **no existen** en el proyecto: no se escriben nunca.
- **`System.Tags` con un tag nuevo va en petición aparte** — mezclarlo con otros campos falla con `TF401289` y tumba el patch completo.

### Paridad HU ↔ Bug (regla de proceso)

**Un Bug se trabaja exactamente igual que una Historia de Usuario.** Donde este documento, una
skill o un agente digan «HU», léase **work item de desarrollo = User Story (HU) *o* Bug**, salvo
que la línea diga explícitamente lo contrario. Mismo ciclo de estados, mismos gates, mismos
campos de trazabilidad, mismas menciones:

`New → Active` (con comentario de inicio; padres `Active` primero) `→` implementación por
`danny`/`jiwoon` `→` `max` gate B + `flit-code-review` (pre-PR; FAIL/BLOQUEADO
= retrabajo **antes** del PR) `→` PR `→` `flit-integration-ado` Modo A `→` merge a `develop`
(`pr-monitor-agent`) `→` Modo B (`DeployDEV`; el WI **sigue `Active`**) `→` `tarhos` M1
`→` **`flit-evidencias-dev`** (sesión conjunta en DEV; capturas en el Feature; sin `COMPLETO`
no hay promoción) `→` promoción humana a `staging` (`flit-release`) `→` Modo B (`DeployQA`)
`→` **`Resolved`** (tag `QA` + comentario a **Daniel Amado**, que prueba en `staging`; el
agente QA B ya corrió) `→` cascada Feature/Épica. **`Closed` lo pone el PO/QA**, nunca un
agente.

**Hard-stop — Bug huérfano:** ningún Bug queda en `Active` después de que su corrección **llega a
`staging`**, ni pasa a `Resolved` sin el comentario de cierre y sin el gate `max`. «Ninguna
skill mueve el State de un Bug» dejó de ser cierto: lo mueve `flit-gestion-hu`, igual que en una
HU. Un Bug promovido y sin `Resolved` es fallo de proceso, no una zona gris. Un Bug **mergeado a
`develop` y aún en `Active`** es, en cambio, el estado correcto hasta la promoción.

Las **diferencias** son de campos y de origen del criterio de prueba, no de ciclo (verificado
contra el proyecto real el 2026-08-22 sobre los Bugs #11518, #11599, #11604, #11622, #11649,
#11694, #11711 y #11720):

| Aspecto | User Story (HU) | Bug |
|---|---|---|
| Narrativa | `System.Description` (Como / quiero / para) | `Microsoft.VSTS.TCM.ReproSteps` (qué pasa · cómo reproducirlo · corrección esperada) |
| Criterio de prueba del gate QA | `Microsoft.VSTS.Common.AcceptanceCriteria` (Gherkin) | **El tipo Bug no tiene Acceptance Criteria**: el criterio es el repro (debe pasar de rojo a verde) + regresión del módulo tocado |
| Dimensionamiento | Story Points + `Custom.Refinement` | `Microsoft.VSTS.Common.Severity` + `Priority` (Story Points opcional: existe en el tipo) |
| Padre | Feature (se activa antes que la HU) | Feature o HU **opcional** — si no tiene, declararlo en el comentario de inicio |
| Trazabilidad del PR | `Custom.Commits` | **el mismo campo**, mismo HTML canónico |
| Deploy | `Custom.DeployDEV` / `DeployQA` / `DeployPDN` | **los mismos campos** |
| Evidencias | `Custom.Evidences` | mismo campo; si el PATCH lo rechaza en el tipo Bug, registrar la evidencia en Discussion y **decirlo** — nunca omitirla en silencio |
| Rama y PR | `HU/<ID>-…` · `HU <ID>: …` | `BUG/<ID>-…` · `BUG <ID>: …` (check CI `naming`) |

## Agentes: biblioteca flitAi + proyecto

Los agentes de rol genéricos vienen de la **biblioteca flitAi** (`~/.flitAi`, enlazados por `agentbus` en cualquier cliente). La capa de proyecto vive entera en `.flitai/`: en `.flitai/agents/` los que cargan contexto de dominio FLITO (`tech-lead-agent`, `architecture-agent`, `pr-monitor-agent`), en `.flitai/skills/` las 11 skills `flit-*` y en `.flitai/rules/` todas las reglas del repo (las históricas — `pre-pr-gates`, `convenciones-rama-pr`, `skill-no-imitation`, … — más las rescatadas de los agentes eliminados: `veredictos-pre-pr.md` con el contrato del check `pr-gates`, gate QA y fast-path de seguridad, `ambientes-y-despliegue.md` con el mapa de ambientes y M1 para `tarhos`, y `revision-esquema-bd.md` con el checklist de esquema para `albert`). Las carpetas `.claude/`, `.cursor/` y `.agents/` son **enlaces que genera `agentbus`** en cada máquina (apuntados en `.git/info/exclude`: no se commitean); la fuente de verdad es `.flitai/`. Tras cambiar algo: `agentbus project sync`.

| Nombre anterior (docs históricos) | Agente actual |
|---|---|
| `backend-agent` | `danny` |
| `frontend-agent` | `jiwoon` |
| `qa-agent` | `max` |
| `security-agent` | `william` |
| `db-review-agent` | `albert` |
| `devops-agent` | `tarhos` |
| `ux-agent` | `adiris` |
| `orchestrator-agent` | `michael` |

Los `docs/**` históricos (ADRs, diseños, TCs) conservan los nombres anteriores: son registros y no se reescriben.

**Cambios de dueño:** radicar Bugs en ADO (antes «modo C» de `qa-agent`) lo escribe el hilo con `flit-crear-hu`/`flit-gestion-hu` (o `tech-lead-agent`), porque `max` no tiene herramientas ADO y aporta repro y regresión; la M1 post-deploy es de `tarhos`; el bloque `DUEÑOS` y los planes multi-Feature son de `michael`.

**Precedencia:** la capa genérica de la biblioteca (`rules/flujo-equipo`, `skills/flujo-desarrollo`: ramas `feature/...`, `az-estado`, `gh-pr`) aplica **solo donde este documento y las skills `flit-*` no digan lo contrario**. En este repo mandan las ramas `HU/<ID>-…`/`BUG/…`/`FEATURE/…`, los MCP `azure-devops` y `github`, y el ciclo de estados de «Gestión del trabajo».

## Equipo de agentes y skills

| Necesidad | Ejecutor |
|---|---|
| Requerimiento informal → borrador canónico | skill `flit-intake` (+ [`docs/dominio.md`](docs/dominio.md)) |
| Planear un flujo multi-fase | `michael` |
| Decidir flujo local vs directo a DEV (Paso 0 de todo desarrollo) | skill `flit-flujo-local` |
| Features, HUs, DoR/DoD, deuda técnica | `tech-lead-agent` |
| Diseño técnico (slim\|full) | `architecture-agent` |
| Diseño UX/UI (slim\|full\|omit) | `adiris` |
| Código `apps/api` | `danny` |
| Código `apps/web` | `jiwoon` |
| TCs (modo A en `Active`) y gate B **pre-PR** (de HU **y de Bug**) | `max` |
| Radicar Bugs nuevos (solo con pedido explícito del QA humano) | el hilo, con skills `flit-crear-hu` + `flit-gestion-hu` (o `tech-lead-agent`); `max` aporta repro y regresión |
| Auditoría SCA/secretos/PII | `william` |
| Auditoría del esquema de BD (normalización, FKs circulares, índices, drift de migraciones) | `albert` |
| Post-deploy, salud de ambientes/crons, rollback | `tarhos` |
| Monitoreo del PR abierto (checks CI, conflictos) y merge a `develop` | `pr-monitor-agent` |
| Revisión de diff pre-PR | skill `flit-code-review` |
| Ficha de ayuda in-app (delta o N/A) | skill `flit-ayuda-flito` |
| Evidencias de flujo en DEV (capturas en el Feature) | skill `flit-evidencias-dev` |
| Promoción develop→staging→release | skill `flit-release` |
| ADO (conexión) | skill `flit-azure-devops` |
| ADO (crear HU o Bug / ciclo del work item / PR ↔ ADO / evidencias DEV / feature completo) | skills `flit-crear-hu` / `flit-gestion-hu` / `flit-integration-ado` / `flit-evidencias-dev` / `flit-modo-desarrollo-auto` |

Glosario de producto: [`docs/dominio.md`](docs/dominio.md). Pedido sin Feature/HU en ADO → skill `flit-intake` antes de crear work items o código.

### Matriz de invocación (obligatoria para el hilo principal)

El hilo principal **debe** invocar al ejecutor de la fila cuando se cumple el disparador, usando la
herramienta de delegación del runtime (`Agent` / `Task` / `Skill` con el **nombre exacto**). No
sustituir al especialista haciendo su trabajo «de paso» (salvo fix trivial de ≤~20 líneas en un solo
archivo, o pedido explícito del humano de no usar subagentes). Cada subagente cierra con `HANDOFF`;
el hilo principal es quien encadena.

**Qué cuenta como invocación (prueba mínima):**
- **Skill:** herramienta `Skill` con el nombre exacto **o** `Read` de su `SKILL.md` en el mismo turno **y** ejecución de sus pasos/plantillas/veredicto canónico (no solo citar el nombre).
- **Agent:** herramienta `Agent`/`Task` con `subagent_type` exacto **y** bloque `HANDOFF` en la salida del subagente.
- **Vigencia de la carga de Skill:** **una operación** (una activación/cierre de HU, un code-review, un Modo A, un Modo B). En cadena apilada cada eslabón recarga la skill en su turno; una carga de la HU anterior o de hace horas en la misma sesión no cuenta (detalle: `.flitai/rules/skill-no-imitation.md`).

**Qué no cuenta (imitación — prohibida):** checklist improvisado en el chat; comentario ADO «usando @flit-…» / branded **sin** haber cargado la skill; `wit_*` / `curl` sueltos; «gates cerrados» en prosa; reutilizar el veredicto de otra HU; abrir PR y «revisar después»; tests del `danny` presentados como certificación QA; plan del hilo que diga «el hilo hace de paso» un rol de la matriz.

| Momento | Disparador (sí → invocar) | Ejecutor | Si se omite |
|---|---|---|---|
| Pedido informal sin Feature/HU | No hay WI en ADO; «hay unos bugs» / «termina Siigo» sin IDs | `flit-intake` | Trabajo sin trazabilidad |
| Paso 0 de todo desarrollo | Al arrancar un Feature/lote (antes de la primera rama) o al activar un WI suelto: decidir flujo local (merge retenido + sesión local con el humano) vs directo a DEV | **Skill** `flit-flujo-local` | Desarrollo que arranca sin la decisión / merge sin el OK humano de la sesión local / evidencias locales en Azure |
| Alcance multi-fase / «por dónde empiezo» | Varias fases o duda de orden. **No aplica** en HU suelta ni en Feature único con modo auto (ese ciclo ya está enlatado en `flit-modo-desarrollo-auto`): es normal que no se invoque ahí | `michael` (plan con Skill/Agent reales + ledger) | Fases saltadas / orquestación improvisada |
| ≥2 Features Active / varias sesiones en paralelo | Siigo + conciliación + comparendos a la vez; «retoma X» con Y también en vuelo | `michael` (bloque `DUEÑOS`) **antes de codear** | Deriva de alcance (un hilo codea el Feature del otro) |
| Épica en el board sin Features / descomponer HUs / DoR | Planear o refinar backlog **a partir de la Épica** (se lee, no se redacta): Features hijos de la Épica, HUs hijas del Feature. **P9:** ronda de cierre contra código/spec **antes** de crear HUs; corte = ítems del pedido, no capas | `tech-lead-agent` | HUs mal cortadas / alcance descubierto en desarrollo / Features huérfanos sin Épica |
| Retomar / «continúa» / «sigue con» un Feature | El Feature ya existía; la sesión es nueva o se reanudó | **Skill** `flit-modo-desarrollo-auto` **otra vez** (carga de hace horas no cuenta) | Ciclo de memoria / saltar gates |
| Antes de código no trivial | **full:** módulo/modelo/contrato nuevo o tradeoff (PII/auth/ext). **slim:** extensión de patrón vecino. **omit:** cambio mecánico (declarar en PR) | `architecture-agent` | Diseño implícito en el diff |
| Antes de UI nueva significativa | **full:** nueva ruta/PageSlug/wizard/bandeja o FRONTEND sin `docs/ux/`. **slim:** extensión de pantalla. **omit:** copy/a11y menor (declarar en PR). Oficio: `docs/ux/_principios-flito.md` (claridad, una primaria, sin efectos; análoga del mismo público) | `adiris` → hilo genera la **maqueta HTML** con el kit `flit` y la captura con Playwright MCP en slim y full; **«ok» humano al mockup antes de `jiwoon`**; ruta de la maqueta en `docs/ux/`, HU y PR | UI inventada o saturada en el agent de código / UI implementada sin haberse visto |
| Implementar `apps/api` | HU **o Bug** BACKEND, o diff en API/esquema/migración (**también la 1.ª HU / «solo esquema»**); tests de este WI (P1), no el directorio del módulo | `danny` | Lógica fuera de patrón / HU codeada en el hilo |
| Implementar `apps/web` | HU **o Bug** FRONTEND, o diff en páginas/componentes; E2E del spec por defecto | `jiwoon` | 4 estados / permisos rotos |
| Pre-PR (siempre, **cada** PR) | Antes de `create_pull_request` (aunque el humano diga «crea el PR»); `william` **no** lo sustituye | **Skill** `flit-code-review` | PR sin checklist / veredicto inventado |
| Pre-PR (calidad del WI) | Tras impl P1 y **antes** del PR (Gherkin, UI, BACKEND-only **o** corrección de Bug). Alcance = P1. Re-run propio; mutantes condicionales: 0 por defecto, ≤3 solo con lógica condicional (P2). FAIL → corregir **antes** de abrir el PR; **sin** Bug nuevo. El PR **es** el desarrollo verificado | `max` **modo B** (A si aún faltan TCs) | PR abierto sin verificación de AC / QA lanzado *después* del PR en paralelo al monitor |
| Pre-PR (ayuda in-app) | HU FRONTEND o Bug que cambia el comportamiento visible de un módulo **con ficha** en `apps/web/src/content/ayuda/` | **Skill** `flit-ayuda-flito` | PR sin delta de ayuda (gate duro). N/A (declarar, no bloquea): BACKEND-only, copy/a11y, CHORE/DOCS, Bug que no cambia lo que se ve/hace, módulos sin ficha aún |
| Pre-PR (sensible) | Auth, PII, multer, rutas nuevas, `package*.json`, laft/privacy — modo **diff-scoped**; ∥ `db-review` si ambos aplican | `william` | Riesgo de seguridad |
| Pre-PR (esquema) | Toca `schema.ts`, `src/db/schema/` o `src/db/migrations/` — en paralelo con security si ambos aplican | `albert` | Drift / FKs / índices |
| Ciclo ADO Active→Resolved | Activar al empezar (padres `Active` primero: Feature y Épica); **`Resolved` cuando llega a `staging`** (tras el merge de promoción + `DeployQA`), no al mergear a `develop`; **cascada** Feature/Épica al resolver y al reactivar. Plantillas | **Skill** `flit-gestion-hu` | Estados huérfanos / **Bugs huérfanos** / QA avisado con el código en DEV / Feature con todos los hijos resueltos y aún `Active` |
| HU o Bug `Active` con criterio listo (ideal, en paralelo al dev) | Generar TCs temprano (AC Gherkin en HU; repro + regresión en Bug) | `max` **modo A** | TCs improvisados al cierre |
| Hallazgo formal / novedad (ambiente QA = `staging`, u otra etapa post-entrega) | Radicar Bug **nuevo** solo con **pedido explícito del QA**; el Bug cuelga del Feature/HU y **reactiva** a sus padres (`flit-gestion-hu` Paso 5) | **Skill** `flit-crear-hu` + **Skill** `flit-gestion-hu` (`max` aporta repro y regresión; no tiene herramientas ADO) | Bug inventado en el ciclo de desarrollo / Feature que sigue `Resolved` con un Bug abierto |
| Al abrir PR / post-merge | PR↔ADO; Discussion **no** sustituye `Custom.Commits` | **Skill** `flit-integration-ado` A/B | Commits/Deploy vacíos |
| Tras `create_pull_request` (**cada** PR, incluidos `CHORE/`/`DOCS/`) | Vigilar checks, triage del log rojo (infra→1 relanzamiento / código→agente dueño), conflictos (solo informa) y **mergear a `develop`** cuando CI verde y sin conflictos. Lanzarlo en background; éxito = `MERGED`. Si CI sigue en curso, relanzarlo ya — no «después» | `pr-monitor-agent` | PR verde abandonado / turno cerrado con «avísame cuando pase el CI» |
| Tras Modo B con `Deploy*=true` | Ambiente desplegado o **fin de ráfaga** (P5: **una** M1 al tip; no una por HU intermedia; curl del hilo no cuenta) | `tarhos` M1 | Deploy sin smoke formal / M1 por cada PR de la ráfaga |
| Tras M1 en DEV / antes de promover a QA | Feature (o HU suelta) en DEV; hay que recorrer el flujo **con el humano** y dejar capturas en el Feature | **Skill** `flit-evidencias-dev` | Promoción a QA sin evidencias / capturas solo en la HU / Vitest presentado como evidencia de flujo |
| Promoción staging/release | Pedido de promover **y** Feature con evidencias DEV `COMPLETAS` | `flit-release` (+ qa D + devops post-merge). Sin `flit-evidencias-dev` = **NO-GO**. Tras el merge humano a `staging`: Modo B `DeployQA` + **`flit-gestion-hu` Paso 3 (tag `QA` + @Daniel Amado + `Resolved`)** + cascada Feature/Épica | Promoción sin evidencias DEV / WIs en `staging` que siguen `Active` / QA sin tag ni aviso |
| Feature completo en cadena | «modo auto» / feature completo | **Skill** `flit-modo-desarrollo-auto` (encadena la matriz **por HU o Bug** con Skill/Agent reales) | Ciclo improvisado |

#### Anti-patrones (prohibidos)

| Hacer esto… | …en lugar de | Gravedad |
|---|---|---|
| Dejar una shell en `run_in_background` sin `KillShell` al entregar el HANDOFF (servidor dev, watcher, loop de espera sin salida acotada) | P10: cerrarla antes de reportar; en frontend, un único servidor vivo por worktree | **Alta** |
| Codear la HU (o su migración) con `Edit`/`Write` del hilo | `danny` / `jiwoon` | Alta |
| Tabla «mi review» en el chat | Skill `flit-code-review` | Alta |
| Solo `william` y abrir PR | Skill `flit-code-review` + security si aplica | Alta |
| Comentario ADO «usando @flit-gestion-hu» + `wit_*` sin cargar la Skill | Skill `flit-gestion-hu` | **Alta (imitación)** |
| Comentario «PR registrado» / branded integration sin `Custom.Commits` vía Skill | Skill `flit-integration-ado` | **Alta (imitación)** |
| Improvisar el ciclo del Feature sin `flit-modo-desarrollo-auto` | Skill `flit-modo-desarrollo-auto` | Alta |
| Plan que diga «el hilo hace de paso» roles de la matriz | `michael` con invocaciones reales | Alta |
| Abrir el PR y lanzar `max` B **después**, en paralelo al `pr-monitor-agent` | `max` B **pre-PR**; tras el PR solo el monitor | **Alta** |
| Comentario «listo para QA» y seguir / Vitest del backend como «QA» sin re-run del max | `max` B pre-PR (HANDOFF real, comando P1) | **Alta** |
| Inventar HUs/Bugs en desarrollo (deuda, copy, «también habría que», vacíos de AC) en vez de preguntar **antes** | P9: ronda de cierre en intake/tech-lead; hallazgo fuera del pedido = pregunta | **Alta** |
| Glob del directorio del módulo (~786 tests) o suite local «por costumbre» cuando P1 pide los archivos de este WI | Mínimo P1 + CI | **Alta** |
| Matriz de mutantes en el impl, o >3 mutantes, o mutar contra la suite del módulo | P2: QA tope 3 sobre P1; impl no muta | **Alta** |
| Segundo backend/qa/db-review para «anclar» o endurecer una Nota | P4: Nota en el PR; veredicto limpio; no segundo ciclo | **Alta** |
| `william` / M1 / architecture full en un copy, alias o CSS | P5: declarar no aplica; M1 una vez al tip | **Alta** |
| `CREATE DATABASE` + `db:apply` de las N históricas para comprobar una migración nueva | P6: ese SQL, dos veces, sobre la BD ya migrada | **Alta** |
| Convertir un test ajeno rojo (RSS/`export-coste`) en el trabajo de esta HU | P7: declararlo; no medir GC | Alta |
| Architecture/UX **full** en extensión trivial de patrón/pantalla | slim u omit declarado | Media |
| Saltar `adiris` / `architecture-agent` y codear UI o módulo nuevo «porque ya sabemos» | disparador de la matriz (slim\|full\|omit **declarado**) | Alta |
| Crear Bug hijo («radicar») porque falló el gate B de la HU recién `Resolved`, **o preguntar** «¿radico un Bug?» en desarrollo | Re-trabajo (`Active` + backend/frontend); radicar solo con pedido explícito del QA | **Alta** |
| Codear un Feature que no es el dueño de esta sesión (Siigo implementando conciliación) | `michael` bloque `DUEÑOS` | **Alta** |
| Decir que DEV/QA «está roto» con `/api/health` 200 | `tarhos` M1: DESFASE o esperar CD, no rotura | Alta |
| Preguntar «qué debo hacer» / «qué sigue» cuando la matriz tiene el siguiente ejecutor | seguir el siguiente Skill/Agent; no devolver el trabajo al humano | Media |
| Retomar un Feature sin recargar `flit-modo-desarrollo-auto` | cargar la skill en ese turno | Alta |
| Dejar el Bug en `Active` tras promover su corrección a `staging`, o preguntar «¿lo paso a Resolved?» como si no hubiera proceso | Skill `flit-gestion-hu` cierra el Bug igual que una HU (Paridad HU ↔ Bug) | **Alta (Bug huérfano)** |
| Promover a QA sin sesión `flit-evidencias-dev` / sin capturas en el Feature | Skill `flit-evidencias-dev` (COMPLETO) **antes** de `flit-release` | **Alta** |
| Pasar una HU/Bug a `Resolved` al mergear a `develop`, o mencionar al QA humano con el código solo en DEV | `Resolved` + tag `QA` + aviso a **Daniel Amado** **cuando está en `staging`** (`flit-gestion-hu` Paso 3 tras `flit-release`); en DEV queda `Active` + `DeployDEV` + evidencias en el Feature | **Alta** |
| Resolver una HU y dejar el Feature `Active` con todos los hijos resueltos (o la Épica con todos los Features resueltos) | Cascada `flit-gestion-hu` Paso 4 | Alta |
| Radicar un Bug de QA sin devolver el Feature/HU a `Active` | `flit-gestion-hu` Paso 5 (reactivación hacia arriba) | Alta |
| Redactar o editar una Épica, o crear un Feature sin colgarlo de su Épica | La Épica la escribe el PO; `tech-lead-agent` A la lee y crea el Feature como hijo | Alta |
| Quedarse esperando el CI del PR sin arrancar la siguiente HU, o seguir apilando encima de un `CI-ROJO` de código sin corregir el eslabón anterior | Pista B de inmediato; ante `CI-ROJO` → «Pausa por CI rojo» de `flit-modo-desarrollo-auto` | Alta |
| Tratar un Bug como «work item de segunda»: sin comentario de inicio/cierre, sin `Custom.Commits`, sin gate `max` | Mismo ciclo y mismos campos que la HU | **Alta** |
| `curl /health` del hilo como «M1» | `tarhos` M1 | Alta |
| Abrir el PR y cerrar el turno con «avísame cuando el CI pase», o vigilar los checks a mano con `pull_request_read` suelto | `pr-monitor-agent` (HANDOFF real) | Alta |
| Relanzar un job rojo «por si acaso», o dejar que un agente de código resuelva el conflicto sin que nadie lo diagnostique | `pr-monitor-agent`: relanza solo con señal de infra citada y **una** vez; el conflicto lo corrige el agente dueño que él nombra | Media |
| `tarhos` M1 por cada HU de una ráfaga | P5: una M1 al tip | Alta |

**Ledger por HU o Bug (recomendado en modo auto):** al cerrar cada eslabón, listar en el reporte del hilo: `gestion-Active ✅|❌ · impl=Agent✅|❌ · qa=HANDOFF✅|SIN-ENTORNO|FAIL-retrabajo|❌ · code-review=Skill✅|❌ · security/db ✅|N/A · integration-A=Skill✅|❌ · pr-monitor=Agent MERGED|CI-EN-CURSO|CI-ROJO|CONFLICTO|❌ · integration-B=Skill✅(DeployDEV)|N/A · M1=Agent✅|N/A · evidencias-dev=Skill COMPLETO|PARCIAL|BLOQUEADO|N/A · estado=Active-en-DEV✅|Resolved✅(staging)|❌`. `pr-monitor=MERGED` es el único éxito de ese eslabón (`LISTO-PARA-MERGE` no cuenta). `estado=Active-en-DEV✅` es el cierre normal de la ráfaga de desarrollo; `Resolved✅(staging)` solo lo marca la promoción (`flit-release` → `flit-gestion-hu` Paso 3). Sin `evidencias-dev=COMPLETO` en el Feature → **no** `flit-release`. `code-review=✅` solo con veredicto **OK**; `security=✅` solo con **PASS**; `db=✅` solo con **SANO**; `qa=✅` solo con **PASS** **y antes del PR**. `*-CON-OBSERVACIONES` **no** es ✅. Sin `qa=✅`/`SIN-ENTORNO` → **no** abrir el PR. `FAIL-retrabajo` = gate rojo sin Bug; corregir antes del PR.

**Operación solo-merge** («mergea los PRs», Modo B en lote): no inventar arquitectura/código; sí completar `flit-integration-ado` Modo B y **después** `tarhos` M1 sobre el tip. Si las HUs o Bugs mergeados no tienen evidencia de `max`, declararlo en el reporte final («QA pendiente en: …») — no fingir que se ejecutó. Tras un merge a `develop` los WIs quedan `Active` (correcto); tras un merge a `staging`, los que sigan `Active` son «sin cerrar: …» y se resuelven con `flit-gestion-hu` Paso 3.

Los subagentes no pueden invocar a otros subagentes: cada uno devuelve un bloque `HANDOFF` y el hilo principal continúa. Gates humanos que **nunca** se omiten: activar una HU o Bug, crear rama/commit/push, abrir PR, **sesión `flit-evidencias-dev` (probar el flujo en DEV con el humano)**, merge a `staging`/`release`, cerrar un Feature, instalar herramientas, desplegar. El merge a `develop` en desarrollo lo ejecuta el **`pr-monitor-agent`** cuando el CI está verde, **sin** un segundo «sí». Opt-out: el humano dijo «no mergees». **No es gate** pedir al humano que despierte el hilo tras abrir el PR o mientras el CI está `pending` — ver Anti-estancamiento en `flit-modo-desarrollo-auto`.

**Éxito de una revisión final = limpio.** `flit-code-review`, `william`, `albert` y `max` (B/D) **solo desbloquean** con `OK` / `PASS` / `SANO`. El triage es **P4**: BLOQUEANTE se corrige y se re-gatea; NOTA va al PR y el veredicto sigue limpio — **prohibido** un segundo ciclo por una Nota. `*-CON-OBSERVACIONES` **no es éxito ni el default** (en 21–24 ago fue ~80 % de los HANDOFF). Sin waiver humano explícito en esta sesión, CON-OBSERVACIONES se trata como FAIL. Un nit no es CON-OBSERVACIONES: es Nota + OK/PASS.

**«Crea / abre el PR» no salta la matriz.** Ese pedido solo autoriza abrir el PR *después* de evaluar y ejecutar los gates Pre-PR de la tabla (`flit-code-review` siempre; `max` B; `william` / `albert` si el diff lo dispara). Veredicto distinto de `OK` / `PASS` / `SANO` (`BLOQUEADO`, `FAIL`, `*-CON-OBSERVACIONES` sin waiver, hallazgos críticos de esquema) → no llamar a `create_pull_request`. Si un gate no aplica, declararlo explícitamente (nunca omitirlo en silencio). Detalle operativo: `.flitai/rules/pre-pr-gates.md` y skill `flit-code-review`. El PR abierto significa desarrollo **completo y verificado**; lo que sigue es el `pr-monitor-agent` (merge → `DeployDEV`) y, sin esperar, la siguiente HU. `Resolved` llega con la promoción a `staging`.
