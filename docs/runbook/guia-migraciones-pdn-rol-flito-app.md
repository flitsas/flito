# Guía para desarrollo: migraciones SQL y deploy PDN (rol `flito_app`)

**Audiencia:** backend / quien escribe o revisa migraciones y promociones a `release`.  
**Contexto:** incidente post-[PR #989](https://github.com/flitsas/flito/pull/989) (promoción a PDN sin MFA).  
**Síntoma en CD:** paso *Comprobar que responde* → `curl` 502 en bucle.  
**Causa real:** pod `api` en `Init:CrashLoopBackOff` porque `db-apply` falló con:

```text
error: must be able to SET ROLE "postgres"
```

---

## 1. Cómo corre el deploy en PDN (lo que hay que tener en la cabeza)

| Capa | Qué pasa |
|------|----------|
| GitHub Actions CD | Build imágenes → actualiza digests en GitOps → espera health del front + `https://…/api/health` |
| Argo CD | Sincroniza `flito-pdn` |
| Pod `api` | **Antes** de subir el contenedor de la app, el init **`db-apply`** aplica migraciones pendientes |
| Usuario de BD | En PDN la app (y `db-apply`) usan **`flito_app`**, no el superusuario `postgres` |
| Si `db-apply` falla | El pod no pasa a Ready → Service sin endpoints → ingress/nginx responde **502** → el CD parece “fallo de red” |

**Regla:** un 502 en *Comprobar que responde* casi siempre es “la API no arrancó”; lo primero es mirar logs del init `db-apply`, no reintentar curl a ciegas.

```bash
kubectl -n flito-pdn get pods
kubectl -n flito-pdn logs deploy/api -c db-apply --tail=80
```

---

## 2. Qué falló en el #989

- El #989 promovió a `release`/PDN un lote grande de migraciones pendientes de QA (**~45**, excluyendo MFA `0344` y `0350`).
- Entre ellas está `0345_flito_envio_soportes.sql` (tabla WORM / append-only).
- Al final del SQL hay un bloque de “endurecimiento” que hace:

```sql
ALTER TABLE … OWNER TO postgres;
ALTER FUNCTION … OWNER TO postgres;
```

- En PostgreSQL, `OWNER TO postgres` exige poder actuar como ese rol (`SET ROLE "postgres"` o ser superuser).
- **`flito_app` no es miembro de `postgres`** (y no debe serlo).
- El bloque solo comprobaba `EXISTS (rol postgres)`. En PDN el rol **sí existe**, así que intentaba el `OWNER TO` y **abortaba** la migración.
- El resto de migraciones del lote no llegaban a aplicarse; la API quedaba caída.

**Nota:** el mismo patrón existe en migraciones WORM ya aplicadas (`0045`, `0126`, `0137`, `0140`, `0141`). En PDN esas tablas quedaron con owner `flito_app` (el `OWNER TO` no llegó a materializarse como en un entorno superuser). El riesgo se materializó al **aplicar de nuevo** el patrón en `0345` bajo `flito_app`.

---

## 3. Patrón obligatorio en migraciones nuevas (WORM / ownership)

### Incorrecto (rompe PDN)

```sql
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'postgres') THEN
    ALTER TABLE mi_tabla_worm OWNER TO postgres;
    ALTER FUNCTION fn_mi_worm() OWNER TO postgres;
  END IF;
END $$;
```

### Correcto

```sql
-- Guard 1: en docker-compose a veces no existe el rol "postgres".
-- Guard 2: en PDN el runner es flito_app y NO puede SET ROLE postgres.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'postgres')
     AND pg_has_role(CURRENT_USER, 'postgres', 'member') THEN
    ALTER TABLE mi_tabla_worm OWNER TO postgres;
    ALTER FUNCTION fn_mi_worm() OWNER TO postgres;
  END IF;
END $$;
```

**Efecto en PDN:** se crean tabla, triggers y GRANTs; se **omite** el cambio de owner. Eso es aceptable y alineado con el estado real de otras tablas WORM en PDN (owner `flito_app` + triggers append-only).

**Efecto en un entorno donde el runner sí es miembro de `postgres`:** se aplica el endurecimiento por ownership.

Los disparadores WORM y los `GRANT` al rol de aplicación **sí deben crearse siempre**; no van dentro del `IF` de ownership.

---

## 4. Checklist para quien escribe la migración

Antes de abrir PR que añada SQL en `apps/api/src/db/migrations/`:

- [ ] ¿Hay `OWNER TO postgres`, `SET ROLE`, `ALTER … OWNER TO`?
- [ ] Si sí: ¿está protegido con `pg_has_role(CURRENT_USER, 'postgres', 'member')` (además del `EXISTS` del rol)?
- [ ] ¿La migración asume superuser (crear extensiones, tocar `pg_catalog`, roles ajenos)? Si sí, rediseñar o documentar paso manual de DBA **antes** del deploy automático.
- [ ] ¿Hay `GRANT` al rol que usa la app en PDN (`flito_app` / el que figure en `DATABASE_URL`)? Si el owner queda en otro rol, la app puede quedar sin permisos.
- [ ] ¿Cumple ADR-DB-001? (migraciones ≥ 0071 **sin** `BEGIN`/`COMMIT`/`ROLLBACK` propios; el runner envuelve la TX).
- [ ] ¿Es idempotente donde haga falta (`IF EXISTS`, `DROP … IF EXISTS`)?
- [ ] Probar apply con un usuario **no** superuser (ideal: mismo nombre/privilegios que PDN), no solo con `postgres` local.

Búsqueda rápida en el diff:

```bash
rg -n "OWNER TO postgres|SET ROLE" apps/api/src/db/migrations/
```

---

## 5. Checklist para quien promociona a PDN (`release` / GitOps)

Promociones grandes (como el #989: “todo QA excepto X”) concentran muchas migraciones: **una sola mala tumba el deploy entero**.

Antes del merge a `release` / del CD:

- [ ] Listar migraciones nuevas respecto a lo ya aplicado en PDN (o respecto al tip anterior de `release`).
- [ ] En ese conjunto, buscar `OWNER TO postgres` / `SET ROLE` sin `pg_has_role(…, 'member')` → **bloquear** hasta corregir.
- [ ] No marcar `db: N/A` solo porque el delta del PR “quita” cosas (p. ej. MFA): si el PR **trae** migraciones de otros features, el riesgo de BD es de **esas** migraciones.
- [ ] Confirmar que QA/staging aplicaron con un rol comparable; si staging corre como superuser, **no** valida el camino PDN.
- [ ] Tras el CD: si falla health/502, ir primero a `db-apply`, no solo re-correr el workflow.

Post-merge útil:

```bash
# ¿Cuántas pendientes habría visto el runner?
# (en PDN, tras un deploy sano, aplicadas ≈ archivos .sql en la imagen)
kubectl -n flito-pdn logs deploy/api -c db-apply --tail=50
```

---

## 6. Qué no hacer

| Acción | Por qué no |
|--------|------------|
| `GRANT postgres TO flito_app` | Equivale a permitir que la app escale a superuser |
| Quitar el init `db-apply` “para que suba el pod” | Deja el schema desfasado respecto al código |
| Reintentar solo el curl del CD sin mirar el cluster | Enmascara el error real |
| Confiar en que “el guard de EXISTS postgres” basta | En PDN el rol existe; el fallo es de **membresía** |
| Aplicar a mano SQL distinto al de la imagen y registrar otro SHA | Genera **deriva** (ADR-0035) y el próximo `db-apply` puede abortar o mentir |

---

## 7. Si vuelve a pasar (runbook corto)

1. Confirmar `api` en `Init:CrashLoopBackOff` y leer `db-apply`.
2. Identificar el archivo SQL (suele ser el primero pendiente tras el último en `_kyverum_applied_migrations`).
3. Corregir el SQL en el repo (guard `pg_has_role`) y desplegar **o**, solo como contención urgente:
   - Aplicar la migración de forma equivalente a “sin OWNER TO” con el rol `flito_app`.
   - Registrar en `_kyverum_applied_migrations` el **SHA256 del archivo tal cual está en la imagen** (no el del archivo parcheado).
   - Reiniciar el pod `api` para que siga con el resto.
4. Abrir PR del fix permanente para que el próximo entorno no dependa del hotfix.
5. Re-ejecutar el job de CD cuando `/api/health` responda 200.

---

## 8. Referencias

| Recurso | Uso |
|---------|-----|
| [PR #989](https://github.com/flitsas/flito/pull/989) | Promoción que disparó el incidente |
| `apps/api/src/scripts/db-apply.ts` | Runner de migraciones (init del pod) |
| `docs/adr/ADR-0035-integridad-de-migraciones-y-retiro-de-drizzle-kit.md` | Ledger + deriva / SHA |
| `docs/runbook/adr-db-001-migration-transaction-policy.md` | Política de transacciones en SQL |
| Migración canónica a alinear | `0345_flito_envio_soportes.sql` (guard `pg_has_role`) |

---

## 9. Mensaje corto para code review

> En PDN, `db-apply` corre como `flito_app`. Cualquier `OWNER TO postgres` / `SET ROLE postgres` sin `pg_has_role(CURRENT_USER, 'postgres', 'member')` tumba el init, deja la API sin Ready y el CD reporta 502. Revisar siempre el diff de `apps/api/src/db/migrations/` en promociones a `release`.
