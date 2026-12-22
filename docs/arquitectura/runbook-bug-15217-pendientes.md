# Runbook — comprobantes pendientes anteriores al Bug #15217

Script: `apps/api/src/scripts/flito-comprobantes-pendientes.ts`. Relee los comprobantes que ya estaban pendientes antes
del Bug #15217 (`estado = 'pendiente'` y `auto_estado` NULL) y dice cuáles se aplicarían con las reglas nuevas. El
reintento automático no los toca: solo entran si una persona aprueba la lista. Diseño:
[`bug-15217-comprobantes-ocr-slim.md`](../diseno/bug-15217-comprobantes-ocr-slim.md), § e.

**El informe gasta OCR de pago** (una relectura por documento) y aplicar lo gasta otra vez sobre los grupos elegidos: se
relee para no guardar datos personales en un archivo. **QA y PDN solo con aprobación humana explícita, también el informe.**

## Antes de empezar

- El Bug #15217 está desplegado en el ambiente, con la migración 0393 aplicada.
- `COMPROBANTES_AUTO_APLICAR` no está en `0` (el script se niega a correr).
- Para el grupo `espera`, el ambiente tiene `COMPROBANTES_REINTENTO_CRON_ENABLED=1`. Sin ella quedan habilitados, pero
  nadie los reintenta.
- Lo que una persona ya desaplicó está bloqueado. La 0393 lo marca por el texto `Desaplicado:`, y se le escapa lo que se
  intentó aplicar después (el rechazo reemplaza ese texto) y lo desaplicado durante el despliegue. Con el despliegue
  terminado y **antes del informe**, contar los que faltan:

  ```sql
  SELECT count(*) FROM flito_comprobantes c
  WHERE c.estado = 'pendiente' AND c.auto_estado IS DISTINCT FROM 'bloqueado' AND EXISTS (
    SELECT 1 FROM audit_logs a WHERE a.resource = 'flito_comprobante' AND a.resource_id = c.id::text
      AND a.detail LIKE 'Comprobante desaplicado a pendiente:%');
  ```

  Si hay alguno, marcarlos con el mismo filtro (escribe en la base: en QA y PDN, solo con aprobación humana explícita):

  ```sql
  UPDATE flito_comprobantes c SET auto_estado = 'bloqueado'
  WHERE c.estado = 'pendiente' AND c.auto_estado IS DISTINCT FROM 'bloqueado' AND EXISTS (
    SELECT 1 FROM audit_logs a WHERE a.resource = 'flito_comprobante' AND a.resource_id = c.id::text
      AND a.detail LIKE 'Comprobante desaplicado a pendiente:%');
  ```

## Pasos

1. **Informe** (no escribe en los comprobantes; solo registra el consumo de IA). Conviene empezar con `--limite=20`,
   que toma los más antiguos, para estimar tiempo y costo:

   ```bash
   # En local, desde apps/api:
   npx tsx src/scripts/flito-comprobantes-pendientes.ts --salida=/tmp/pendientes.json
   # En DEV/QA/PDN (k3s), dentro del pod de la api:
   node dist/scripts/flito-comprobantes-pendientes.js --salida=/tmp/pendientes.json
   ```

   El archivo de salida no puede existir. El del pod se pierde si el pod se reinicia: copiarlo fuera al terminar.
   Al final imprime la **huella** de la lista.

2. **Revisar con Financiera** el resumen y los ids de la lista. Ni la salida ni el archivo llevan placa, emisor o nombre
   de archivo (Ley 1581). La pantalla de Comprobantes no busca por id: para ver uno concreto, su detalle está en
   `GET /api/flito/comprobantes/<id>`, con la sesión de un usuario autorizado.

   | Resultado | Grupo en la lista | Qué significa |
   |---|---|---|
   | `se_aplicaria` | `aplicar` | Cumple todo: se aplicaría ya |
   | `en_espera` | `espera` | Se aplicaría cuando su trámite aparezca, se apruebe o quede uno solo que admita el pago |
   | `no_procede` | `no_procede` | Lo decide una persona en la pantalla; el script no lo toca |

   Razones frecuentes de `no_procede`:

   | Razón | Qué pasa |
   |---|---|
   | `placa_insuficiente`, `placa_contradicen` | No hay dos fuentes que den la misma placa del trámite, o se contradicen |
   | `impuesto_sin_constancia_de_pago` | Liquidación sin sello de pagado |
   | `valor_contradicho` | El OCR local verificó otro valor |
   | `otro_recibo_igual` | Hay otro pendiente del mismo concepto y la misma placa (o trámite, ID FLIT o VIN). Una persona aplica uno o descarta el que sobra; tras descartarlo, un informe nuevo ya ofrece el otro |
   | `fuera_de_ventana` | Más de 60 días desde la carga: el reintento ya no lo tomaría |
   | `decidido_a_mano` | Alguien corrigió un campo, eligió el trámite o lo desaplicó |
   | `ocr_no_disponible`, `error_de_lectura` | No se pudo releer; se puede repetir el informe más tarde |

3. **Aplicar** los grupos aprobados, con el id del usuario que autoriza (queda en la auditoría):

   ```bash
   node dist/scripts/flito-comprobantes-pendientes.js --aplicar --lista=/tmp/pendientes.json \
     --huella=<huella del informe> --grupos=aplicar,espera --usuario=<id>
   ```

   La lista no se edita: cualquier cambio invalida la huella. Para dejar fuera un grupo, no se nombra en `--grupos`; para
   dejar fuera un comprobante, se resuelve o se descarta antes en la pantalla.

4. **Leer el conteo final**:

   | Conteo | Qué significa |
   |---|---|
   | `aplicado` | Pagado como automático |
   | `habilitado` | Entró al reintento |
   | `cambio_el_resultado` | Al releer dio otro grupo, trámite, concepto o valor, o después del informe llegó otro recibo igual: quedó intacto. Sale en el siguiente informe |
   | `omitido` | Ya estaba aplicado, descartado o habilitado |
   | `fallido` | El log trae el id y el status (el logger oculta el código). Si falló al aplicar, conserva la lectura nueva y sigue pendiente |

5. **Si se corta a mitad**: repetir el mismo comando. Lo ya hecho se omite sin gastar OCR.

6. **Verificar**: los aplicados aparecen en la pantalla como aplicados automáticamente, y un informe nuevo ya no los lista.
   Borrar el archivo de la lista.

## Después: qué hace el reintento con los del grupo `espera`

- Cada 10 minutos, hasta 60 días desde la carga. Al tercer **rechazo de negocio** deja de intentarlo.
- Un **fallo nuestro** (almacenamiento, base, red) no gasta intento. Tres seguidos cortan la corrida, con el log
  `Reintento de comprobantes cortado: fallos internos seguidos`: revisar el almacenamiento y la base; la siguiente corrida sigue sola.
- Una fila que da tres fallos nuestros seguidos pasa a intentarse una vez cada 24 h (`auto_fallos_internos` ≥ 3). La pantalla sigue
  diciendo que se reintenta. Los fallos de una corrida cortada no cuentan. Vuelve al ritmo normal en cuanto un intento no falle por nosotros.
- Si llega otro recibo de la misma placa y concepto, no aplica ninguno de los dos hasta que una persona decida.

## Revertir

No hay reversa masiva. Un comprobante mal aplicado se **desaplica** en la pantalla: vuelve a pendiente y queda bloqueado
para lo automático. Para detener el reintento de todos, `COMPROBANTES_REINTENTO_CRON_ENABLED` distinto de `1`.
