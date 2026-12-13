# Retención de datos personales en logística: la cédula de las actas y el contacto de la libreta

HU #14113 · Feature #14091 · Épica #13758 · módulo `flito-logistica` (FLITO).
ADR-0030 C8b / Q6 / N6. Regla `RN-RET1` en la cabecera de
`apps/api/src/modules/flito-logistica/flito-logistica-retencion.cron.ts`.

## Base legal

Ley 1581 de 2012 (Habeas Data), art. 4 lit. b (finalidad) y art. 11 (supresión); Decreto 1377
de 2013, art. 11: los datos personales se conservan solo el tiempo necesario para la finalidad que
justificó su tratamiento.

La cédula del firmante (receptor, contacto de entrega u organismo de tránsito) se trata para
identificar a quien firma el acta de traslado o de recogida. Cumplidos **10 años** desde la
entrega (`firmado_en`), esa finalidad de identificación ya no justifica conservar el dato. El
nombre y la imagen de la firma sí se conservan: son la constancia de que el acta se firmó.

## Política

| Qué | Regla |
|---|---|
| Plazo | **10 años** desde la entrega: `firmado_en <= ahora − 10 años`, frontera inclusiva (exactamente 10 años sí se purga) |
| Tablas | `flito_logistica_acta_firmas` (receptor y contacto de entrega) y `flito_logistica_recogida_firmantes` (organismo de tránsito). Ambas tienen cédula |
| Se borra | `documento_cifrado` y `documento_ultimos` → NULL. Solo la cédula |
| Se conserva | La fila, `nombre` y `firma_storage_key`. El PDF del acta pinta «—» cuando la cédula ya no está (C1.5) |
| Nunca se toca | Firmas con menos de 10 años; filas cuya cédula ya está en NULL |
| Traza | Logs de la corrida con conteos, host y cutoff. Sin cédula, sin nombre, sin id de persona |
| Consulta | El PDF y las lecturas del acta ya tratan `documento_cifrado` NULL como cédula ausente |

## Garantías de la ejecución

- **Idempotencia**: el UPDATE filtra `documento_cifrado IS NOT NULL OR documento_ultimos IS NOT NULL`.
  Una fila ya purgada no vuelve a cambiarse. La segunda corrida reporta 0 filas.
- **Un solo servidor**: candado `flito-logistica-retencion` (`withLock`).
- **Encendido**: `LOGISTICA_RETENCION_CRON_ENABLED=1`. Sin él la purga no arranca y lo dice en el log.
- **Horario**: una vez al día, 03:00–03:59 de Colombia (`America/Bogota`), en lotes acotados.
- **Logs**: solo conteos, host y cutoff. Nunca cédula ni nombre.

## Contacto de la libreta de direcciones (Épica #15021, bloque 4)

Referencias:
- diseño: `docs/diseno/epica-15021-logistica-recogida-del-dia.md` §13.1;
- tabla: `flito_cliente_direcciones` (0365);
- servicio: `apps/api/src/modules/flito-logistica/flito-logistica-direcciones.service.ts`.

El contacto de una dirección de entrega es un dato personal de un empleado de la compañía cliente. Consta de nombre y teléfono, y los dos son opcionales.

Tiene una sola **finalidad** (Ley 1581, art. 4 lit. b; Decreto 1377 de 2013, art. 11): coordinar la entrega de los documentos en esa dirección, es decir, que el mensajero sepa por quién preguntar y a quién llamar.

| Qué | Regla |
|---|---|
| Datos | `contacto_nombre` y `contacto_telefono` de `flito_cliente_direcciones`, y su copia en `flito_logistica_actas` (`contacto_nombre`, `contacto_telefono`) |
| Quién los ve | <ul><li>Operaciones, con `logistica.direcciones.ver`.</li><li>El proveedor de logística de esa compañía.</li><li>El mensajero del acta.</li></ul> |
| Dónde no aparecen nunca | URL, logs, avisos, push y toasts (los toasts nombran solo el alias). El PDF del acta no imprime el teléfono |
| Lecturas | <ul><li>Toda lectura que los proyecta registra `logPiiAccess`.</li><li>En la libreta: `GET /api/flito/logistica/direcciones/companias/:companiaId`.</li><li>En las actas y en «Mi ruta»: la pieza que los proyecte.</li></ul> |
| Plazo en la libreta | Mientras la dirección esté **activa**. Al desactivarla, el mismo UPDATE pone `contacto_nombre` y `contacto_telefono` en NULL |
| Qué conserva la fila desactivada | Alias, dirección, municipio e indicaciones, como historia |
| Reactivación | No existe. Si se vuelve a necesitar, se agrega otra vez |
| Copia en el acta | Al programar una entrega, el acta copia la dirección y el contacto: es la constancia de a dónde y a quién se llevó |
| Plazo en el acta | <ul><li>La copia se conserva con el acta, como el nombre del receptor.</li><li>Editar o desactivar la libreta no la cambia.</li><li>La cédula del firmante sigue la regla de 10 años de arriba.</li></ul> |
