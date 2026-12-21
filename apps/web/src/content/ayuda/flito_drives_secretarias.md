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
  - subcarpetas
  - excluir carpeta
  - buscar pdf
consultas:
  - cómo conecto la carpeta de una secretaría
  - por qué FLITO no puede leer la carpeta
  - cómo proceso los PDF de una secretaría
  - cómo enciendo el procesamiento automático
  - cómo entro en una subcarpeta
  - qué carpetas lee el automático
  - cómo excluyo una carpeta del automático
version: 1.2
fecha: 2026-12-21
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

### Navegar por las subcarpetas

1. Elija la conexión y abra **Archivos**. Arriba verá la ruta, que empieza en **Carpeta raíz**.
2. En **Subcarpetas**, pulse una carpeta para entrar. Dentro verá sus subcarpetas y sus PDF. Puede bajar tantos niveles como tenga la carpeta. Si hay muchas, pulse **Ver las N subcarpetas**.
3. Para volver, pulse cualquier tramo de la ruta (por ejemplo **Carpeta raíz** o **2026**). En el teléfono, el **…** de la ruta muestra los tramos del medio. El botón Atrás del navegador no cambia de carpeta.
4. Para encontrar un PDF, escriba parte del nombre en **Buscar PDF por nombre** o elija un **Estado** (Nuevos, Procesados, Con error, Vistos). La búsqueda y el filtro actúan solo sobre la carpeta en la que está. **Quitar filtros** vuelve a mostrar todo.
5. La lista muestra 25 PDF por página; use las flechas de abajo para pasar de página.

### Procesar PDF a mano

1. Entre en la carpeta que quiere procesar. Use **Actualizar listado** si hace falta.
2. Marque los PDF y pulse **Procesar seleccionados**. Sin marcas, **Procesar nuevos** procesa los PDF nuevos de la página que está viendo. Procesar no entra en las subcarpetas: entre en cada una.
3. Al terminar verá cuántos PDF se procesaron y de qué carpeta. El resultado queda en **Historial**; bajo el nombre de cada archivo verá la carpeta donde estaba.
4. En un archivo ya procesado, **Ver detalle** abre una ventana con su carpeta, su clasificación y los trámites asociados. Cada trámite con placa tiene **Ver trámite**, que abre Gestión Trámites en otra pestaña.

### Procesar en automático

1. En la conexión, encienda **Procesar en automático**.
2. Elija **Hora fija** (hora de Colombia) o **Intervalo** (entre 15 y 1440 minutos) y pulse **Guardar automático**.
3. Para apagarlo, vuelva a pulsar el interruptor.
4. El automático lee la **carpeta raíz** y hasta **2 niveles de subcarpetas** (por ejemplo, *2026 › Diciembre*), salvo las que usted excluya. Las carpetas más profundas no las lee: sus PDF se procesan a mano. Bajo el interruptor, **No lee:** indica las subcarpetas excluidas.

> [!NOTA]
> La primera vez que lo enciende, lo que ya estaba en la carpeta y en esas subcarpetas se marca como **visto** y no se procesa; solo se procesará lo que llegue después.

### Excluir una subcarpeta del automático

1. Entre en la subcarpeta.
2. Apague **Leer en automático**. La carpeta queda marcada como **Excluida** en la lista de subcarpetas, y también dejan de leerse sus subcarpetas.
3. Puede seguir entrando en ella y procesando sus PDF a mano.
4. Para que el automático vuelva a leerla, encienda de nuevo **Leer en automático**. Lo que ya estaba en la carpeta se marca como **visto**; solo se procesará lo que llegue después.

La carpeta raíz no se puede excluir: para dejar de procesar en automático, apague el automático de la conexión. Si una carpeta está dentro de otra excluida, el interruptor aparece bloqueado y le dice cuál es la carpeta excluida.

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
| Carpeta vacía | **Esta carpeta está vacía** | Volver a la carpeta anterior o **Actualizar listado** |
| Carpeta solo con subcarpetas | **No hay PDF sueltos aquí** | Entrar en una subcarpeta |
| Sin resultados | **Ningún PDF coincide…** | **Quitar filtros** |
| Subcarpeta inaccesible | **No puede abrir «…»** | Pedir a la secretaría que la comparta; **Volver**, **Reintentar** |
| Demasiadas búsquedas seguidas | Aviso para esperar un momento | **Reintentar** pasados unos segundos |
| Subcarpeta excluida | Chip **Excluida** | Procesar a mano o encender **Leer en automático** |

## Qué no hace

- No pide ni usa la contraseña personal de nadie de la secretaría.
- No procesa imágenes (JPG/PNG): solo PDF.
- No muestra una vista previa del PDF.
- No cambia el tipo de documento: lo decide FLITO al leer el PDF.
- No mueve ni borra archivos en el Drive de la secretaría.
- El automático no lee carpetas a más de 2 niveles de la carpeta raíz.
- **Procesar** no recorre las subcarpetas: procesa la carpeta en la que está.
- La búsqueda no busca dentro de las subcarpetas: solo en la carpeta en la que está.
