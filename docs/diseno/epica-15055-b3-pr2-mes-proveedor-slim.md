# Diseño slim — Épica #15055 B3 PR2 · Mes del proveedor + registro desde el muro

- **Modo:** slim (extiende el módulo `flito-logistica` y el muro de ADR-0064; contrato y reglas ya cerrados en ADR-0065 § PR 2).
- **Worktree:** `/home/david/proyectosFlit/flito-epica-15055-b3-pr2`
- **Rama:** `EPICA/15055-davidchica-mes-proveedor` (tip base `72681ac9`, PR1 #980 mergeado).
- **Fuente:** ADR-0065 § «PR 2 — Registro desde el muro y Mes del proveedor», DTOs, SQL 0374, UX `docs/ux/logistica-viajes-mes-proveedor-15055-slim.md` §6–§7 + maqueta `docs/ux/maquetas/epica-15055-viajes-mes/`.
- **ADR nuevo:** no aplica (precedente = ADR-0065 Propuesto).

## Qué ya existe tras PR1 (no rehacer)

| Pieza | Path | Estado |
|---|---|---|
| Viajes con causal/gestor, POST + Idempotency-Key, GET opciones | `flito-logistica-viajes.service.ts`, `flito-logistica-viajes.routes.ts` | Listo; **reusar** POST `/tramites/:id/viajes` desde el muro |
| Modal de registro | `ModalRegistrarViaje.tsx` + `useOpcionesViaje` + `lib/viajesLogistica.ts` | Listo; el muro abre el mismo modal tras GET de viajes del trámite |
| Muro B2 + menú «Ver viajes adicionales» | `muro/MuroCuenta.tsx`, `TablaMuro.tsx`, `useMuroCuenta.ts`, `textosMuro.ts` | Parcial: falta columna viajes, «Registrar…», `viajeBloqueado` |
| `FilaMuroCuentaDto` | `packages/shared-types/.../flito-logistica-recogida.ts` | Sin `viajesAdicionales` / `viajeBloqueado` |
| Catálogo motivos + migración 0373 | schema + `0373_flito_logistica_motivos_viaje.sql` | Fuera de alcance PR2 |
| Índice mes | `idx_flito_tramite_viajes_log_prov_mes` (0373) | Disponible para la consulta del mes |
| UX / maqueta B3 | `docs/ux/logistica-viajes-mes-proveedor-15055-slim.md`, maquetas | Ya aprobadas (no bloquear por adiris otra vez) |

## Qué falta (solo PR2)

1. `POST /api/flito/logistica/viajes/mes/buscar` → `MesProveedorDto`
2. Extender `FilaMuroCuentaDto` + proyección en `recogida.muro.ts`
3. Migración `0374_permiso_financiera_pagina_logistica.sql` (SQL exacto del ADR) + `REPARTO_POSTERIOR_AL_ARBOL`
4. UI: `cuenta/MesProveedor` + hook; muro con registrar; `puedeVerMes`; rutas `/cuenta` y `/cuenta/mes`

**Fuera:** fórmula de liquidación; export; 0373; catálogo motivos; editar/quitar viajes.

## Patrón reutilizado

- **Buscar con filtros en body (PII/placa):** `POST …/buscar` como muro (`recogida.muro.ts` + `recogidaApi.buscarMuroCuenta`) e informes (`flito-informes`).
- **Mes en vivo por `registrado_en` (C1):** servicio nuevo de solo lectura; no cron ni tabla de cierre.
- **Registro desde muro:** mismo `ModalRegistrarViaje` que `ViajesLogistica.tsx` (GET `/tramites/:id/viajes` → `DatosRegistro` → POST existente).
- **Reparto financiera + página:** molde 0299 / `REPARTO_POSTERIOR_AL_ARBOL` + INSERT condicional del ADR (cuatro guardas + NOTICE).
- **Etapa con dos vistas:** segmentado como «Entregas» (`EtapaEntregas`); etapa `cuenta` pasa a `end: false`.

## Contrato delta (≤15 líneas)

| Método | Ruta | Guardas | Cuerpo / respuesta |
|---|---|---|---|
| **POST** (nueva) | `/viajes/mes/buscar` | `soloSinEnlace()`, `finanzas.reporte_costos.ver`, `Cache-Control: no-store` | `BuscarMesProveedorCuerpo` → `MesProveedorDto` |
| **POST** (extiende) | `/recogida/muro/buscar` | las de hoy | Cada `FilaMuroCuentaDto` + `viajesAdicionales` + `viajeBloqueado` |
| **POST** (sin cambio de contrato) | `/tramites/:tramiteId/viajes` | `logistica.viajes.registrar` | El muro lo reutiliza; sin endpoint nuevo |

```ts
// BuscarMesProveedorCuerpo (.strict())
{ mes?: string /* YYYY-MM; default Bogotá */; pagina?: number }
  & ({ gestor: 'proveedor'; proveedorId: string } | { gestor: 'tercero' })

// MesProveedorDto / LineaMesProveedorDto — literales del ADR-0065
// FilaMuroCuentaDto += viajesAdicionales | null; viajeBloqueado: 'liquidado'|'facturado'|'no_entra'|null
```

Pantalla del mes: **dos** POSTs (proveedor elegido + `gestor: 'tercero'`). `proveedores[]` viene en la respuesta de proveedor (activos + con líneas en el mes).

## Archivos por bloque

### 1. Contract-first (serial — danny)

| Acción | Path |
|---|---|
| Crear | `apps/api/src/db/migrations/0374_permiso_financiera_pagina_logistica.sql` (SQL exacto ADR) |
| Crear | `apps/api/__tests__/db/migracion-0374.test.ts` |
| Modificar | `packages/shared-types/src/flito-viajes-logistica.ts` (`LineaMesProveedorDto`, `MesProveedorDto`, cuerpo buscar) |
| Modificar | `packages/shared-types/src/flito-logistica-recogida.ts` (`FilaMuroCuentaDto`) |
| Modificar | `apps/api/src/modules/permisos/catalogo.ts` (`REPARTO_POSTERIOR_AL_ARBOL`: `financiera` → `pagina.flito_logistica`) |
| Modificar | `apps/api/src/modules/permisos/catalogo-operaciones.ts` + inventario generado (`POST /viajes/mes/buscar` → `finanzas.reporte_costos.ver`) |
| Stub | `flito-logistica-viajes.routes.ts` (ruta + Zod + 501/vacío hasta servicio) |
| Modificar | `apps/api/__tests__/helpers/permisos-seed-sql.ts` (0374 en listas) |
| Generar | `contracts/openapi/flito-api.v1.yaml` (`npm run contrato:generar`) |
| Tests contrato | `permisos-catalogo.test.ts` (si el reparto lo exige) |

### 2. API (danny — tras contract)

| Acción | Path |
|---|---|
| Crear | `apps/api/src/modules/flito-logistica/flito-logistica-mes-proveedor.service.ts` |
| Modificar | `flito-logistica-viajes.routes.ts` (wire real del mes) |
| Modificar | `flito-logistica-recogida.muro.ts` (`aFila` / batch de viajes + bloqueo; **no** tocar `recogida.routes.ts` salvo wiring imposible — hoy 649 líneas) |
| Crear | `apps/api/__tests__/db/flito-logistica.mes-proveedor.pg.test.ts` (R29–R35) |
| Crear | `apps/api/__tests__/services/flito-logistica-mes-proveedor.routes.test.ts` (R36) |
| Extender | `apps/api/__tests__/db/flito-logistica.recogida-muro.pg.test.ts` (R38–R39) |
| **No tocar** | `flito-liquidacion.service.ts`, `finanzas.service.ts`, 0373, motivos |

### 3. UI (jiwoon — tras contract; ∥ API)

| Acción | Path |
|---|---|
| Crear | `apps/web/src/components/flito/logistica/cuenta/MesProveedor.tsx` |
| Crear | `apps/web/src/components/flito/logistica/cuenta/useMesProveedor.ts` |
| Crear | wrapper etapa cuenta (segmentado muro/mes) — p. ej. `cuenta/EtapaCuenta.tsx` o inline en `FlitoLogistica` |
| Modificar | `muro/TablaMuro.tsx`, `MuroCuenta.tsx`, `textosMuro.ts`, `useMuroCuenta.ts` (columna + menú Registrar + toast; reusa `ModalRegistrarViaje`) |
| Modificar | `etapas/etapasLogistica.ts` (`puedeVerMes`; `cuenta.visible = puedeVerCuenta \|\| puedeVerMes`; `end: false`) |
| Modificar | `pages/FlitoLogistica.tsx` (`/cuenta`, `/cuenta/mes`; Financiera solo mes) |
| Modificar | `lib/recogidaApi.ts` (tipos muro) + cliente mes (`lib/viajesLogistica.ts` o `lib/mesProveedor.ts` vía `api.post`) |
| Ayuda | `content/ayuda/flito_logistica.md`, `finanzas_reporte_costos.md` + `npm run ayuda:drflit -w apps/api` |
| E2E | `e2e/tests/flito-logistica-mes-proveedor.spec.ts` (nuevo); extender `flito-logistica-muro-cuenta.spec.ts`, `flito-logistica-consola-etapas.spec.ts` |

## Reparto paralelo (archivos no compartidos)

Tras el **contract-first** (un solo agente):

| danny (API) | jiwoon (UI) |
|---|---|
| `flito-logistica-mes-proveedor.service.ts` | `cuenta/**` (nuevo) |
| `flito-logistica-viajes.routes.ts` (impl) | `muro/**` |
| `flito-logistica-recogida.muro.ts` | `etapas/etapasLogistica.ts` |
| Tests `mes-proveedor*`, muro pg R38–39 | `pages/FlitoLogistica.tsx` |
| | `lib/*` cliente mes/muro, ayuda, e2e |

**No solapar:** `shared-types`, `0374`, `catalogo.ts`, `permisos-seed-sql`, OpenAPI (solo contract). `ModalRegistrarViaje.tsx` — jiwoon **no** lo reescribe; solo lo importa desde el muro.

## Sentinelas / riesgos

| # | Riesgo | Mitigación |
|---|---|---|
| S1 | Confundir «Cobrado a clientes» con pago al proveedor | Rótulo UX + `totalCobrado` solo de líneas cobrables (R30–R31) |
| S2 | Viajes sin gestor (pre-B3) en el mes | R32: excluir `gestor IS NULL` |
| S3 | Ventana de mes en UTC vs Bogotá | R29: `[00:00 día 1, 00:00 día 1 siguiente)` America/Bogota |
| S4 | Línea liquidada sin el viaje en el sello / anulado / cliente gestiona | R33 → `noSeCobra`; no suman; chip sin cifra |
| S5 | Financiera ve muro u otras etapas | Solo `pagina.flito_logistica` + `finanzas.reporte_costos.ver`; etapas: `puedeVerMes` sin `puedeVerCuenta` |
| S6 | 0374 no aplica (rol custom / ya tiene logistica.*) | NOTICE + paso manual; test de las 4 condiciones |
| S7 | Registrar en fila «No entra» | UI deshabilitada + servidor `viajeBloqueado: 'no_entra'` (R39); POST sigue con R9–R10 |
| S8 | `recogida.routes.ts` cerca del techo 800 | Lógica solo en `.muro.ts`; no hinchar routes |
| S9 | Doble clic desde muro | Misma `Idempotency-Key` del modal (R11) |
| S10 | Tocar liquidación «por si acaso» | **Prohibido** en este PR (R14) |

## Notas operativas

**danny**

- Servicio mes: consulta viva sobre `flito_tramite_viajes_logistica` + join trámite/compañía/motivo; paginación 50; total del mes completo (R34); mes vacío 200 + total 0 (R35).
- Muro: batch de agregados de viajes por `tramiteId` de la página (evitar N+1); `viajesAdicionales = null` si el lector no tiene `logistica.viajes.ver` o el trámite no gestiona logística (DTO ADR).
- `viajeBloqueado`: `no_entra` si `!enCuenta.entra`; si entra, mapear liquidación/facturación como en GET viajes; null = se puede ofrecer registrar (UI aún exige «Ya entra» + permiso).
- P1 tests: archivos nuevos/extendidos de la tabla ADR R29–R39 / 0374 — no el glob del módulo.

**jiwoon**

- Abrir modal desde muro: GET viajes → pasar `DatosRegistro`; antetítulo con placa + idFlit; al 201 toast UX §2 y releer muro.
- Segmentado muro/mes; URL sin mes/proveedor/placa; Financiera: `/cuenta` → mes, subtítulos del UX §7.
- Cuatro estados en MesProveedor y en la columna nueva del muro.
- Copy de usted; textos por `codigo`, no el `error` crudo.

## Verificación mínima (P1)

```bash
# API
npm test -w apps/api -- \
  __tests__/db/migracion-0374.test.ts \
  __tests__/db/flito-logistica.mes-proveedor.pg.test.ts \
  __tests__/services/flito-logistica-mes-proveedor.routes.test.ts \
  # + paths de recogida-muro.pg / permisos-catalogo que se toquen

# Web
npm run typecheck -w apps/web
npx playwright test e2e/tests/flito-logistica-mes-proveedor.spec.ts \
  e2e/tests/flito-logistica-muro-cuenta.spec.ts \
  e2e/tests/flito-logistica-consola-etapas.spec.ts
```
