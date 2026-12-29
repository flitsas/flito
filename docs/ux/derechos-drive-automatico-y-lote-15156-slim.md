# Derechos · Drive · Medellín: automático y «Procesar todo» (Épica #15156, slim)

Pantalla: `apps/web/src/pages/FlitoDerechos.tsx` (`TabDrive`). Público: operador administrativo. Tono: tú.
Maqueta descartable (kit real, datos ficticios): `docs/ux/maquetas/epica-15156-drive-automatico/` (`capturas/`).

Se ve primero: si el automático está encendido y cuántos consolidados faltan. Única primaria de la pestaña: **Procesar todo**.

## Composición

1. Texto de cabecera: «Consolidados de Medellín en OneDrive SITTI. Cada cuenta se asocia a su trámite por placa.»
2. Tarjeta **Procesamiento automático** (reemplaza «Barrido automático diario a las 9:00…»).
3. Tarjeta o aviso de **avance** (solo con permiso y solo si hay un lote en curso o sin descartar).
4. Tarjeta de la tabla. Barra: «{p} pendientes de {t} consolidados» · `Ver el registro` (ghost) · `Procesar todo` (primario, `sm`).

Componentes: `FlitCard`, `FlitSwitch`, `<select class="control">`, `FlitModal`, `InlineAlert`, `GradientButton`, `DataTable`. La única pieza sin kit es la barra de avance: `div role="progressbar"` de 8 px, fondo `--color-surface-sunken`, relleno `--kit-azul-relleno`. Sin tokens nuevos ni animación.

Si la página supera 800 líneas (hoy 738), `TabDrive` y sus piezas van a `components/flito/derechos/`.

## Permisos

| | Con `derechos.drive.procesar` | Sin él (con acceso a la pestaña) |
|---|---|---|
| Automático | Interruptor y hora | Solo texto |
| Procesar todo, avance, confirmación | Sí | No se pintan |
| Botón por fila | Sí | No se pinta (hoy se pinta; ver pregunta 4) |

## Automático

`GET/PUT /flito/derechos/drive/automatico` → `{ activo, hora, activadoDesde, actualizadoEn, actualizadoPor, disponible }`. `PUT` recibe `{ activo, hora }`.

- El estado sale siempre del servidor. Mientras no llega o falla, **no** se pinta el interruptor (nunca un «Apagado» supuesto).
- Interruptor y hora guardan al cambiar, sin botón Guardar. `FlitSwitch ocupado` / select `disabled` mientras guardan. Sin actualización optimista.
- Hora: 24 opciones en punto, `12:00 a. m.` a `11:00 p. m.`; etiqueta «Hora diaria (Colombia)». Editable también apagado.
- «Próxima corrida» se calcula en la web con la hora de Bogotá: «hoy» si la hora elegida es posterior a la actual, si no «mañana». La corrida es una al día; tras cambiar la hora, si hoy ya corrió, será mañana (la web no lo sabe: ver pendiente 3).
- Encender no procesa lo acumulado: la corrida solo toma lo modificado después de `activadoDesde`. Apagar detiene la corrida en curso antes del siguiente archivo. Esos consolidados siguen apareciendo como «Nunca».

| Estado | Copy |
|---|---|
| Cargando | «Consultando el estado del automático…» |
| Error | `danger`: «No pudimos consultar el automático.» / «No sabemos si está encendido o apagado. Puedes seguir procesando a mano.» + `Reintentar` |
| Vacío (nadie lo ha cambiado, `actualizadoEn` null) | Sin la línea «Último cambio» |
| Lleno, encendido | «**Encendido.** Próxima corrida: {hoy/mañana} a las {hora}.» / «Último cambio: {actualizadoPor}, {actualizadoEn}.» |
| Lleno, apagado | «**Apagado.** Nada se procesa solo.» |
| Solo lectura | Estado + «Todos los días a las {hora} (hora Colombia)»; apagado: sin la línea de hora |
| Recién encendido | `info`: «Automático encendido.» / «Los consolidados que ya estaban en la carpeta no se procesan solos. Si los necesitas, usa «Procesar todo».» |
| `disponible: false` | `warn` dentro de la tarjeta: «La conexión con OneDrive SITTI no está configurada: no correrá nada.» El interruptor sigue operable (el servidor lo guarda) |
| Falló al guardar | Toast: «No se pudo guardar el cambio. Inténtalo de nuevo.» El control conserva el valor anterior |
| Guardó | Toast: «Automático encendido.» / «Automático apagado.» / «Hora actualizada: {hora}.» |

## Procesar todo

**Pendiente** = consolidado sin procesamiento exitoso (incluye «Dado por visto» y los que fallaron). «Desde una fecha» es inclusiva y usa la fecha del consolidado: la del nombre `FLIT dd-mm-aaaa.pdf` y, si no la trae, la de modificación en Bogotá. Se procesa del más antiguo al más nuevo. Conteo: `GET /drive/lote/previa?desde=` → `{ total }`; inicio: `POST /drive/lote` `{ desde? }` → 202 (409 si hay lote; hay límite de frecuencia: en 429, «Espera un momento antes de volver a intentarlo.»).

Modal «Procesar todo»:
- `fieldset` «Qué consolidados pendientes»: «Todos los pendientes» (por defecto) / «Desde una fecha».
- La barra «{p} pendientes de {t}»: `p` = `total` de la previa sin `desde`; `t` = filas del listado.
- Fecha: `input type="date"`, etiqueta «Consolidados desde», máximo hoy, sin valor inicial.
- Aviso `warn`: «Se van a procesar {n} archivos.» (singular «1 archivo») (sin texto de costo: el humano lo retiró) Región `aria-live="polite"` para el conteo.
- Botones: `Cancelar` · `Procesar {n} archivos` (primario, `ocupado` al enviar).

| Estado del modal | Comportamiento |
|---|---|
| Contando | «Contando los archivos…», confirmar deshabilitado |
| Sin fecha elegida | «Elige una fecha para ver cuántos archivos son.», deshabilitado |
| Cero | «No hay pendientes desde esa fecha. Elige una anterior.», deshabilitado |
| Error al contar | `role="alert"`: «No pudimos contar los archivos.» + `Reintentar` |
| Falló al iniciar | En el modal: «No se pudo iniciar el proceso. Inténtalo de nuevo.» |
| Ya hay un lote | «Ya hay un proceso en curso.»; cerrar y mostrar el avance |

El servidor fija la lista al iniciar; el `total` del avance manda si difiere del confirmado.

En la barra: con 0 pendientes, `Procesar todo` deshabilitado y el texto «No hay pendientes. {t} consolidados procesados.» Con lote en curso, deshabilitados él y los botones por fila.

## Avance

`GET /drive/lote` → `{ estado: sin_lote|en_curso|terminado|detenido, total, procesados, fallidos[{archivo,detalle}], actual, motivo, iniciadoEn, terminadoEn }`. Se consulta al entrar y cada 5 s mientras `en_curso`. Sobrevive a cambiar de pantalla y recargar; lo ven todas las personas con el permiso. Al avanzar se refrescan tabla y conteos.

`hechos` = `procesados + fallidos.length` (`procesados` no incluye fallidos). `ok` = `procesados`; `f` = `fallidos.length`; `r` = `total - hechos` (incluye el archivo en el que se cortó).

| Estado | Copy y acciones |
|---|---|
| Cargando | Nada |
| Error de consulta | `warn` «No pudimos consultar el avance. El proceso puede seguir en curso.» + `Reintentar`; `Procesar todo` deshabilitado |
| `sin_lote` | No se pinta |
| `en_curso` | «Procesando todo» · «{hechos} de {total} · {f} con error» · barra · «Ahora: {actual}» · «Sigue en segundo plano: puedes salir de esta pantalla y volver.» · `Ver los {f} con error` (despliega archivo y motivo) |
| `terminado` sin fallos | `ok`: «Proceso terminado: {ok} procesados.» + `Descartar aviso` |
| `terminado` con fallos | `warn`: «Proceso terminado: {ok} procesados, {f} con error.» + lista «{archivo}: {detalle}» + `Descartar aviso` |
| `terminado` con `total` 0 | `info`: «No había consolidados pendientes.» |
| `detenido` | `danger`: «Proceso detenido: {motivo}» / «Van {hechos} de {total} ({f} con error). Faltan {r}. Renueva el acceso y luego continúa.» + `Renovar acceso` (abre `ModalRenovarSesionSitti`) y `Continuar con {r}` (abre la confirmación; la cuenta sale de la previa) |

- `Descartar aviso` es solo de la web: guarda `terminadoEn` en `sessionStorage`; no hay endpoint.
- Si `motivo` es de configuración de SITTI (no de sesión), sin `Renovar acceso`. Hoy el lote solo trae el mensaje (ver pendiente 4).
- El estado vive en memoria: si el servidor reinicia, vuelve `sin_lote` sin aviso; se pulsa de nuevo y toma solo lo pendiente.
- La corrida automática **no** aparece en este avance.

Las acciones de estos avisos van **dentro del cuerpo** de `InlineAlert` con `flex-wrap`, no en la prop `accion` (a 375 px estrecha el texto a una palabra por línea).

## Tabla (4 estados existentes)

Se conservan los actuales. Con la lista en error o cargando, `Procesar todo` deshabilitado y sin conteo. La tarjeta del automático es independiente.

## Móvil (menor que `lg`) y oscuro

Los controles del automático bajan bajo el texto; las barras envuelven; la tabla usa el modo del kit (tarjetas); el modal apila botones. Solo tokens del kit; oscuro revisado en `capturas/avance-1366-oscuro.png`.

## Accesibilidad

- Foco: interruptor va después del selector de hora; luego avance, `Ver el registro`, `Procesar todo`, tabla.
- Interruptor: `role="switch"`, nombre «Procesamiento automático diario», `aria-describedby` al estado. La palabra Encendido/Apagado acompaña al color.
- Modal: `FlitModal` (atrapa foco, Escape, devuelve el foco a `Procesar todo`); radios con `fieldset`/`legend`.
- Barra: `aria-valuetext` «{h} de {total} archivos, {f} con error». Se anuncian (`role="status"`) inicio, fin y detención, **no** cada archivo.
- Tras `Descartar aviso`, el foco va a `Procesar todo`.

## Pendientes contra el backend en curso (leído sin commit el 29/12; puede cambiar)

1. **Solo lectura no funciona hoy:** `GET /drive/automatico` exige `derechos.drive.procesar`. El pedido es que los demás vean el estado: el `GET` debe aceptar `derechos.drive.listar` (el `PUT` sigue igual). Mientras no se cambie, `jiwoon` no puede cumplir ese punto.
2. **Sin «Detener» para el lote** (no se pidió). Un «Procesar todo» equivocado no se puede frenar y sigue costando. Decide la persona; recomendado incluirlo.
3. No hay `ultimaCorrida` ni `proximaCorrida` en la respuesta, así que no se muestra el resultado de la última corrida automática. Sería útil si se quiere ver que corrió.
4. `detenido` no trae `code`; para decidir si ofrecer `Renovar acceso` conviene añadirlo.
5. Ocultar también el botón `Procesar` por fila a quien no tiene el permiso (propuesto: sí; hoy se pinta).

## Decisiones del humano al aprobar la maqueta

- Sin texto sobre lectura con IA ni costo en la confirmación.
- Botón «Detener» en el avance: termina el archivo en curso y no empieza el siguiente.
- «Procesar» de cada fila oculto a quien no tiene `derechos.drive.procesar`.
