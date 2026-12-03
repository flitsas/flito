---
resumen: Lo que FLITO hace solo cada día contra el RUNT: el detector de adquiridos y la verificación de vigencia SOAT.
palabras_clave:
  - procesos automáticos
  - detector RUNT
  - vigencia SOAT
  - adquirido
  - corrida nocturna
  - hora de la corrida
  - reintentar ahora
consultas:
  - cómo enciendo el detector RUNT
  - cómo enciendo la verificación de vigencia SOAT
  - a qué hora corre el detector
  - por qué el RUNT no respondió
  - dónde quedó el detector que estaba en Trámites
version: 1.1
fecha: 2026-12-03
---
## Qué es

La página **Procesos automáticos** reúne los dos procesos que FLITO corre solo, una vez al día, contra el RUNT en este ambiente: el **Detector RUNT** y la **Vigencia SOAT**. Para cada uno le dice si está encendido, a qué hora corre y cómo terminó la última corrida. Antes el detector estaba en **Gestión Trámites › Sincronización**; ahora vive aquí, y en Trámites ya no aparece.

Los dos se parecen pero hacen cosas distintas:

- El **Detector RUNT** revisa en el RUNT los SOAT solicitados y los derechos aprobados que aún no tienen comprobante cargado, y marca los que el RUNT ya muestra como adquiridos (la marca **Adquirido · falta comprobante**).
- La **Vigencia SOAT** confirma en el RUNT que los SOAT **con** comprobante cargado siguen vigentes. Con eso se actualiza la vigencia que muestran la bandeja SOAT, su filtro, el Excel y la Torre.

## Para quién

El Administrador: ve los dos procesos y puede encenderlos, apagarlos, cambiarles la hora y, en el detector, pedir **Reintentar ahora**. Un administrador puede conceder la página a otro rol desde **Roles y permisos**, con la acción de ver (solo lectura) o también la de configurar.

## Cómo se entra

En la barra de navegación al pie de la pantalla, pulse **Administración** y, en el panel que se abre, el ítem **Procesos automáticos**. En tableta o teléfono, pulse el botón de menú de la barra superior y abra la opción en el menú lateral. También puede pulsar **Ctrl + K** (**Command + K** en Mac) y escribir «procesos» o «detector».

## Pasos

1. Arriba está la tarjeta **Detector RUNT** y debajo la tarjeta **Vigencia SOAT**. Cada una muestra su estado junto al título (**Encendido** o **Apagado** en el detector; **Encendida** o **Apagada** en la vigencia), quién lo cambió y cuándo, y el bloque de la última corrida. ![Página Procesos automáticos con la tarjeta Detector RUNT encendido, su última corrida completa con los cuatro conteos, la línea de SOAT solicitados y derechos aprobados del último intento y la hora de la corrida, y debajo la tarjeta Vigencia SOAT apagada con su aviso azul](./procesos_automaticos/01-procesos-automaticos.png)
2. **Encender o apagar.** Si usted es Administrador, use el interruptor de cada tarjeta. Encender pide confirmar, porque hace consultas reales al RUNT desde este ambiente: **¿Encender el detector RUNT?** o **¿Encender la verificación de vigencia SOAT?**, con **Cancelar** y **Encender**. Apagar no pide confirmación. Un aviso emergente le confirma el cambio, por ejemplo **Vigencia SOAT encendida. Corre cada día a las 12:10 a. m.** ![Ventana ¿Encender la verificación de vigencia SOAT? con la hora de la corrida y los botones Cancelar y Encender](./procesos_automaticos/02-encender-vigencia.png)
3. **Hora de la corrida.** Elija a qué hora arranca cada proceso, entre las 12:00 a. m. y las 7:00 p. m. (hora de Colombia), y pulse **Guardar hora**, que solo aparece cuando hay un cambio sin guardar. Si la hora está fuera de ese rango, el campo se lo dice y no se guarda. La hora nueva aplica desde la próxima corrida. Los dos procesos nunca consultan el RUNT a la vez: si los dos están encendidos y sus horas quedan a menos de una hora, bajo el campo verá que uno espera a que el otro termine. Para evitar la espera, separe las horas.
4. **Cómo va el detector.** El bloque de la corrida dice cómo va o cómo le fue a la del día, o **Aún no ha corrido.** si nunca ha corrido en este ambiente. Mientras corre verá un indicador que gira y el avance (por ejemplo, «420 de 1.325»), que se actualiza solo cada pocos segundos mientras tenga la página abierta. Debajo, los conteos: **Procesados**, **Marcados como adquiridos** (marcas nuevas de hoy), **Sin registro en el RUNT** (el RUNT respondió y no hubo marca nueva) y **El RUNT no respondió**. Bajo los conteos, una línea le dice cuántos de los vehículos del último intento del día son SOAT solicitados y cuántos derechos aprobados (por ejemplo, «Último intento: 94 SOAT solicitados y 1.231 derechos aprobados.»); se ve también mientras ese intento corre. En corridas antiguas, anteriores a este dato, la línea no aparece.
5. **Cuando el RUNT no respondió.** Un aviso en ámbar le dice por cuántos vehículos y cuándo es el próximo intento automático (o que será **en los próximos minutos**). Si usted es Administrador, también verá **Reintentar ahora**, que vuelve a consultar solo los pendientes del día después de pedirle confirmar; puede usarlo unas pocas veces por hora. Si en ese momento está corriendo la verificación de vigencia SOAT, un aviso le pide intentarlo en unos minutos.
6. **Cuando la corrida no terminó por un error de FLITO** (no del RUNT), el aviso del detector sale en rojo y sin botón: avise al equipo técnico.
7. **Cómo va la vigencia.** El titular dice **Corrida de hoy · en curso**, **Última corrida: … · completa** o **… · parcial**, con dos conteos: **Verificados** y **El RUNT no respondió**. Los SOAT sin respuesta se reintentan solos cada hora durante el día; los que queden se revisan de nuevo en la próxima corrida. Este proceso no tiene **Reintentar ahora**.

> [!IMPORTANTE]
> La **Vigencia SOAT** viene **Apagada** en cada ambiente. Mientras esté apagada, la vigencia que muestran la bandeja SOAT, el Excel y la Torre no se actualiza; la tarjeta lo recuerda con un aviso azul.

> [!NOTA]
> Si no es Administrador pero tiene la página, verá el estado y la hora en texto, sin interruptor ni campo: solo un administrador puede cambiarlos.

## Estados

- Cargando: la cabecera de la página aparece de inmediato y cada tarjeta muestra un esqueleto gris mientras llega su información.
- Error: si no se puede consultar un proceso, solo su tarjeta lo dice (**No se pudo consultar el detector.** o **No se pudo consultar la vigencia SOAT.**) con **Reintentar**; la otra tarjeta sigue funcionando. Si su rol no tiene permiso para consultarlo, la tarjeta dice **Su rol no puede consultar este proceso. Pídale a un administrador el permiso en Roles y permisos.**
- Vacío: un proceso que nunca ha corrido en este ambiente dice **Aún no ha corrido.**; encendido, le dice a qué hora es la primera.
- Lleno: las dos tarjetas con su estado, la última corrida, los conteos y la hora.

## Qué no hace

- No muestra placas, pólizas ni la lista de vehículos revisados: solo conteos. La vigencia de cada SOAT se ve en la bandeja SOAT y la marca de adquirido, en Trámites y Derechos.
- No guarda un historial de corridas: muestra solo la última.
- No corre un proceso a mano fuera de su hora, salvo **Reintentar ahora** del detector para los vehículos que el RUNT no respondió hoy.
- No configura FLIT 1 ni FLIT 2: eso sigue en **Gestión Trámites › Sincronización**.
