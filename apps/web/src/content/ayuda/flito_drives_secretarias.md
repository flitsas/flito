---
resumen: Conecte las carpetas compartidas de las secretarías (Google Drive u OneDrive), vea sus PDF y procéselos a mano o en automático.
palabras_clave:
  - drives y secretarías
  - google drive
  - onedrive
  - carpeta compartida
  - organismo
  - procesar pdf
  - automático
consultas:
  - cómo conecto la carpeta de una secretaría
  - por qué FLITO no puede leer la carpeta
  - cómo proceso los PDF de una secretaría
  - cómo enciendo el procesamiento automático
version: 1.0
fecha: 2026-12-17
---
## Qué es

Pantalla para dar de alta las **carpetas compartidas** donde las secretarías de tránsito dejan sus PDF (en **Google Drive** o en **OneDrive**), ver qué hay en cada carpeta y procesarlo. FLITO lee el PDF, decide si es de **derechos** o de **impuestos** y lo asocia a los trámites que corresponden. Usted no elige el tipo de documento: lo clasifica FLITO.

## Para quién

Administrador y quien tenga acceso a **Drives y secretarías**. Quien no tenga el permiso no verá la entrada en el menú. Según su permiso, puede ver y procesar, o también crear, editar y encender el automático.

## Cómo se entra

En la barra de navegación, pulse **Operaciones** y el ítem **Drives y secretarías**. En tableta o teléfono use el menú lateral. Con **Ctrl + K** (**Command + K** en Mac) puede escribir «drive» o «secretaría».

## Pasos

### Dar de alta una conexión

1. Pida antes a la secretaría que **comparta la carpeta** con la identidad de FLITO (o que le entregue las credenciales, según el caso).
2. Pulse **Nueva conexión**. Si es la primera, el botón está en el aviso **Aún no hay conexiones**.
3. Elija el **Organismo** y el **Proveedor** (Google Drive u OneDrive).
4. En **Cómo accede FLITO** elija **Identidad de FLITO** o **Credenciales que entrega la secretaría**.
5. Indique la carpeta.
   - **Google Drive:** basta pegar el **enlace** de la carpeta o su **ID** (por ejemplo `/drive/folders/…` o `open?id=…`). No hace falta sacar IDs en Graph Explorer ni en otra herramienta.
   - **OneDrive con identidad de FLITO:** pegue el enlace y pulse **Resolver enlace** (o indique los IDs a mano).
   - **OneDrive con credenciales de la secretaría:** complete inquilino, aplicación y secreto; pegue el enlace y pulse **Resolver enlace** (FLITO usa esas credenciales para resolver). También puede indicar los IDs a mano.
6. Si eligió credenciales de la secretaría y el proveedor es **Google**, pegue el JSON completo de la cuenta de servicio.
7. Pulse **Guardar conexión**. FLITO prueba el acceso enseguida.

> [!IMPORTANTE]
> Las credenciales se guardan cifradas y **no se vuelven a mostrar**. Al editar solo verá **Credencial configurada** y el botón **Reemplazar credencial**.

### Probar el acceso

1. Elija la conexión en la lista **Conexiones**.
2. Pulse **Probar acceso**. Si todo va bien verá «Acceso correcto» con el número de archivos.
3. Si ve **FLITO no pudo leer esta carpeta**, revise que la carpeta esté compartida y que los IDs sean correctos. Corrija con **Editar** y pruebe de nuevo.

### Procesar PDF a mano

1. Elija la conexión y abra **Archivos**. Use **Actualizar listado** si hace falta.
2. Marque los PDF que quiere procesar y pulse **Procesar seleccionados**. Sin marcas, el botón es **Procesar nuevos**.
3. Al terminar verá cuántos PDF se procesaron. El resultado queda en **Historial**.
4. En un archivo ya procesado, **Ver detalle** abre una ventana con su clasificación y los trámites asociados. Cada trámite con placa tiene **Ver trámite**, que abre Gestión Trámites en otra pestaña.

### Procesar en automático

1. En la conexión, encienda **Procesar en automático**.
2. Elija **Hora fija** (hora de Colombia) o **Intervalo** (entre 15 y 1440 minutos) y pulse **Guardar automático**.
3. Para apagarlo, vuelva a pulsar el interruptor.

> [!NOTA]
> La primera vez que lo enciende, lo que ya estaba en la carpeta se marca como **visto** y no se procesa; solo se procesará lo que llegue después.

### Editar o pausar

Pulse **Editar** para cambiar organismo, etiqueta o carpeta, o para **pausar** la conexión. Una conexión pausada no procesa nada, ni a mano ni en automático. El proveedor y la forma de acceso no se cambian: cree otra conexión.

### Desactivar

Pulse **Desactivar** en el detalle si la conexión ya no debe usarse (pruebas, carpeta incorrecta, secretaría que deja de publicar). Sale del catálogo habitual, no se procesa y el historial se conserva. Marque **Mostrar desactivadas** para verlas y **Reactivar**. La misma carpeta puede darse de alta de nuevo tras desactivar.

## Estados

| Estado | Qué ve | Qué puede hacer |
|---|---|---|
| Cargando | Esqueleto de la pantalla | Espere |
| Error al cargar | Aviso de que no se pudo cargar el catálogo | **Reintentar** |
| Sin conexiones | Mensaje de vacío | **Nueva conexión** |
| Activa | Chip **Activa**, archivos e historial | Probar, editar, procesar, desactivar |
| Sin acceso | Chip **Sin acceso** y aviso rojo | **Probar acceso**, **Editar**, **Desactivar** |
| Pausada | Chip **Pausada** y aviso | **Editar** para reactivar, **Desactivar** |
| Desactivada | Chip **Desactivada** (con «Mostrar desactivadas») | **Reactivar** o historial |
| Carpeta sin PDF | **No hay PDF en esta carpeta** | **Actualizar listado** |

## Qué no hace

- No pide ni usa la contraseña personal de nadie de la secretaría.
- No procesa imágenes (JPG/PNG): solo PDF.
- No muestra una vista previa del PDF.
- No cambia el tipo de documento: lo decide FLITO al leer el PDF.
- No mueve ni borra archivos en el Drive de la secretaría.
