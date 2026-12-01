# Runbook — backfill de pagos cargados por los módulos dueños (Bug #14815, ADR-0053)

Script: `apps/api/src/scripts/flito-bolsas-backfill-pagos-modulo.ts`. Descuenta de las bolsas (compañía y
tránsito) los pagos que quedaron `pagado` **por su módulo** desde el corte y que no movieron ninguna bolsa
(hasta el Bug #14815 solo descontaba el comprobante universal; caso WYO847). Usa el mismo gancho que el
descuento normal (`descontarPagoDeItem`): mismas llaves por ítem, mismas omisiones, idempotente.

## Qué recorre (RN-B2)

| Concepto | Candidato | «Ya cobrado» (no es candidato) |
|---|---|---|
| impuesto | `flito_impuestos.estado = 'pagado'` y `pagado_en >= corte` | salida viva `salida:%` de compañía del trámite × `impuesto` (cualquier llave) |
| SOAT | `flito_soat.estado = 'pagado'` y `pagado_en >= corte` | movimiento `salida:soat:<soatId>` |
| derecho | `flito_derechos_tramite.created_at >= corte` (registrado = pagado) | salida viva `salida:%` de compañía del trámite × `derecho` |

**Fecha del movimiento (decisión humana):** el día real del pago (`pagado_en` / `created_at`, día de
Colombia), no el de ejecución. Si ese mes ya está cerrado en la bolsa, el movimiento se imputa al primer
periodo abierto (`periodoImputable`): la fecha real se conserva y el rezago queda visible.

> Nota: el recibo de caja guarda en `pagado_en` la fecha leída del recibo. Un recibo de caja cargado después
> del corte con fecha anterior a él no es candidato (el script mira `pagado_en`, como el diseño).

## Cuándo

Después de desplegar el PR 1 del Bug #14815 en el ambiente. **QA y PDN solo con aprobación humana explícita.**
Sin corte registrado (`flito_bolsas_corte` vacío) termina con `SinCorteError` y no lee ni escribe nada.

## Pasos

1. **Simulación** (no escribe: el mismo camino en una transacción que se deshace), con el id del usuario que
   ejecuta (queda como `registrado_por` de los movimientos):

   ```bash
   # En local, desde apps/api:
   npx tsx src/scripts/flito-bolsas-backfill-pagos-modulo.ts --usuario=<id>
   # En DEV/QA/PDN (k3s), dentro del pod de la api:
   node dist/scripts/flito-bolsas-backfill-pagos-modulo.js --usuario=<id>
   ```

2. **Revisar el reporte** con Financiera. Una línea por ítem y alcance, solo con ids (Ley 1581):
   `<concepto> <id> | trámite <id> | compania|transito | bolsa <id> | <valor> | descontado|ya_descontado|omitido: <motivo>`.
   Motivos esperables: `autogestionado`, `sin_bolsa`, `inactiva`, `concepto_no_cubierto`, `sin_organismo`,
   `sin_compania`, `cubierto_por_liquidacion`, `cubierto_por_conciliacion`. Si una bolsa debería cubrir y sale
   `inactiva`/`sin_bolsa`, se corrige la bolsa **antes** de aplicar. `(saldo negativo)` no bloquea; se informa.
3. **Aplicar**, con el mismo usuario: el mismo comando más `--apply`.
4. **Si falla a mitad**: cada ítem va en su propia transacción (con el trámite bloqueado). Los anteriores quedan
   completos y el que falló sin movimientos. Corregir la causa (el log trae el concepto y el id del ítem) y
   volver a ejecutar el paso 3: retoma sin duplicar.
5. **Verificación**: una segunda simulación no debe mostrar líneas `descontado` (los ítems ya cobrados dejan de
   ser candidatos; los que se omiten por motivo, como `autogestionado`, siguen apareciendo como `omitido`).
