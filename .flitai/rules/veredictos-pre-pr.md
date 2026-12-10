# Veredictos pre-PR (FLITO)

Contrato que exige `scripts/check-pr-gates.mjs` (CI, job `pr-gates`) y que aplican `max`, `william`, `albert` y la skill `flit-code-review`. Fuente normativa: `AGENTS.md` (matriz de invocación) y `.cursor/rules/pre-pr-gates.mdc`.

## Veredictos y quién los emite

| Gate | Emisor | Verde (único éxito) | No verde |
|---|---|---|---|
| `code-review` | skill `flit-code-review` | `OK` | `OK-CON-OBSERVACIONES`, `BLOQUEADO` |
| `qa` (modo B) | `max` | `PASS` · `SIN-ENTORNO` declarado | `FAIL`, `PASS-CON-OBSERVACIONES` |
| `security` | `william` | `PASS` · `N/A — <motivo>` | `FAIL`, `PASS-CON-OBSERVACIONES` |
| `db` | `albert` | `SANO` · `N/A — <motivo>` | `DEUDA-CRITICA`, `SANO-CON-OBSERVACIONES` |

`*-CON-OBSERVACIONES` solo pasa con waiver humano escrito en esa sesión y citado en la misma línea (`waiver: <cita>`). Sin waiver se trata como FAIL. Un nit es Nota (P4) + veredicto limpio, no CON-OBSERVACIONES.

Orden pre-PR: implementación verde en P1 → `max` B ∥ `flit-code-review` → `william` ∥ `albert` si el diff los dispara → recién entonces `create_pull_request`. Los cuatro veredictos van en el cuerpo del PR, una línea por gate (`:` o `=`) con las **etiquetas** `code-review`, `qa B`, `security`, `db` (no los nombres de agente: el regex de `check-pr-gates.mjs` no los reconoce). `CHORE/`, `DOCS/` y `RELEASE` están exentos.

## Gate QA (`max`, modo B)

- Re-run propio (P3): no copia el stdout del implementador. Comando = P1 (`npm test -w apps/api -- <tests de este WI>` o el spec Playwright de la HU), nunca el directorio del módulo.
- HU → matriz AC→TC (una fila por AC). Bug → repro en verde + regresión del módulo tocado (el tipo Bug no tiene AC).
- Mutantes (P2): 0 por defecto; hasta 3 nombrados solo si el AC/repro tiene lógica condicional de negocio (ramas, cálculos, umbrales, permisos); uno vivo = FAIL. En copy, UI, tests-only, docs, config: `mutantes: no aplica — <motivo>`.
- `SIN-ENTORNO`: si en ≤2 comprobaciones (health local, `docker ps`, config Playwright) no hay entorno, se declara y se sale; nunca se inventa PASS.
- FAIL = retrabajo del mismo WI antes del PR. **Nunca** un Bug nuevo ni preguntar «¿radico un Bug?».
- Radicar Bugs en ADO (antes «modo C» del agente QA propio, retirado): `max` no tiene herramientas ADO. Solo con pedido explícito del QA humano en `staging`; lo escribe el hilo con `flit-crear-hu`/`flit-gestion-hu` (o `tech-lead-agent`) y `max` aporta repro y regresión. Reactiva hacia arriba (`flit-gestion-hu` Paso 5).
- Cada afirmación con comando exacto + salida real. No cierra WIs, no mueve `System.State` (salvo reactivar a `Active` por FAIL), no pone tags de entrega.

### Severidad de Bugs

**Crítico** bloquea un flujo completo en producción sin workaround · **Alto** afecta funcionalidad principal, workaround difícil · **Medio** funcionalidad secundaria o workaround fácil · **Bajo** cosmético o de UX. Ante duda, el nivel más alto y se avisa.

## Gate de seguridad (`william`): fast-path diff-scoped

- Entrada: `git diff origin/develop...HEAD --name-only` y el diff de esos archivos (2 comandos).
- Si el diff no toca auth, PII, multer, rutas nuevas, `package*.json`, `laft/` ni `privacy/` → `PASS` con `superficie sensible: no aplica`, sin capas 1–4. Copy, alias, CSS y tests-only caen aquí (P5).
- `npm audit --omit=dev` solo si el diff toca `package*.json` (tolerancia 0 Critical / 0 High); si no, «Dependencias: N/A este PR».
- Capas 2–4 (secretos, patrones inseguros, Habeas Data) solo sobre archivos del diff (+ imports directos si PII/auth). Deuda preexistente = Nota, nunca FAIL de este PR.
- Herramientas: `eslint` vive en `node_modules/.bin/` (no en el PATH) y `gitleaks` está instalado; faltan `semgrep` y `trufflehog`. No declarar ausente sin probar ambas rutas, y nunca simular la salida de un scanner ausente.
- Un secreto real en el diff es bloqueante absoluto: se redacta en el reporte (`AKIA…****`), se rota y no se mergea.

## Gate de esquema (`albert`)

Solo si el diff toca `apps/api/src/db/schema.ts`, `apps/api/src/db/schema/` o `apps/api/src/db/migrations/`. Checklist en `revision-esquema-bd.md`.

## Formato HANDOFF

Todo gate cierra con un bloque `HANDOFF` con: veredicto, evidencia (comando + salida real), `Reconocimiento: N` (presupuesto P8: 6 llamadas en gates), bloqueantes, waiver (`no` | cita) y `Siguiente`. Sin veredicto + evidencia, el hilo re-invoca al agente.
