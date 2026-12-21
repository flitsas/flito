---
resumen: Conecte su Outlook para que los PDF de sus correos entren solos a la cola de comprobantes; puede limitarlos a ciertos remitentes.
palabras_clave:
  - outlook
  - correo
  - comprobantes desde outlook
  - conectar buzón
  - remitentes
  - configuración global
  - ID de aplicación
  - historial
  - correos procesados
  - rechazado
  - PDF cifrado
consultas:
  - cómo conecto mi Outlook a comprobantes
  - por qué no entran PDF por correo
  - cómo autorizo remitentes
  - qué pasa si no pongo remitentes
  - por qué un correo dice sin dato
  - por qué no puedo pulsar Conectar Outlook
  - dónde configuro la aplicación de Outlook
  - dónde veo los correos que ya se procesaron
  - por qué un correo dice rechazado
  - qué hago con un PDF cifrado o dañado
version: 1.4
fecha: 2026-12-21
---
## Qué es

Pantalla para conectar **su** buzón de Outlook a FLITO. FLITO lee solo la bandeja de entrada, toma los **PDF** de los correos (de todos los remitentes, o solo de los que usted autorice si arma la lista) y los entrega a la misma cola de **Comprobantes**. No mueve ni borra correos en Outlook. El día a día no pasa por aquí: una vez conectado y configurado, los documentos llegan solos.

## Para quién

Financiera y Administrador, si su usuario tiene acceso a **Desde Outlook**. Quien no tenga el permiso no verá la entrada en el menú.

## Cómo se entra

En la barra de navegación, pulse **Financiera** y el ítem **Desde Outlook**. También desde la cola de **Comprobantes**, con el botón **Desde Outlook** (junto a **Cargar comprobantes**). En tableta o teléfono use el menú lateral. Con **Ctrl + K** (**Command + K** en Mac) puede escribir «outlook» o «correo».

## Pasos

### Conectar el buzón (primera vez)

1. Abra **Desde Outlook**. Si aún no hay buzón, verá el mensaje de que no hay conexión y el botón **Conectar Outlook**.
2. Pulse **Conectar Outlook**. FLITO lo lleva a Microsoft para iniciar sesión y aceptar que FLITO lea su correo (**solo lectura**).
3. Al volver, el estado debe quedar **Activa** y verá su dirección de correo. Configure remitentes y frecuencia (pasos siguientes).

> [!IMPORTANTE]
> Debe usar la cuenta de Microsoft del buzón desde el que le llegan los comprobantes. FLITO no usa un buzón compartido de la empresa en esta versión.

### Remitentes y frecuencia

1. Pulse **Editar configuración** (si está en modo lectura).
2. En **Cada cuántos minutos consultar**, indique un número **mayor o igual a 5**. Por defecto suele ser **15**.
3. En **Remitentes permitidos**, agregue un correo completo (por ejemplo `ops@aseguradora.ejemplo`) o un dominio con `@` al inicio (por ejemplo `@aseguradora.ejemplo`). Pulse **Agregar**.
4. Quite un remitente con la **×** del chip.
5. Pulse **Guardar**. Si cambia de idea, **Cancelar cambios**.

Si deja la lista **vacía**, FLITO toma los PDF de **cualquier remitente**: en modo lectura verá **Todos (sin filtro)** y un aviso naranja. Con al menos un correo o dominio en la lista, solo entran los PDF de esos remitentes.

> [!IMPORTANTE]
> Sin lista de remitentes, **cualquier persona** que le escriba (incluso alguien que se haga pasar por otro remitente) puede hacer entrar un PDF a la cola de comprobantes. Le recomendamos limitar la lista a los correos o dominios de los que de verdad recibe comprobantes.

> [!NOTA]
> Solo se procesan adjuntos **PDF**. Un correo sin PDF, o solo con imagen, no crea fila en la cola. Al conectar, FLITO puede mirar hasta los **últimos 7 días**; después solo lo nuevo.

### Configuración global de la ingesta (solo administración)

Solo la ve quien tenga la función **Configurar Outlook para toda la instalación**. Vale para todas las personas de FLITO.

1. En el bloque **Configuración global de la ingesta**, escriba el **ID de aplicación (Client ID)** y el **ID de directorio (Tenant ID)**. Los encuentra en Microsoft Entra, en *Registros de aplicaciones*, en la página «Información general» de la aplicación de FLITO.
2. Use el interruptor **Ingesta automática** para encender o apagar la lectura de correo de todos. Está bloqueado hasta que haya un ID de aplicación y un tenant válidos.
3. Pulse **Guardar**. El cambio aplica en el siguiente ciclo (cerca de 1 minuto), sin reiniciar nada.

> [!IMPORTANTE]
> Si cambia el ID de aplicación o el tenant y ya hay conexiones autorizadas, FLITO le pide confirmar: esas conexiones quedan en pausa y cada persona debe volver a conectar su buzón.

> [!NOTA]
> Mientras falte esta configuración, o el ambiente no tenga completa la del servidor, **Conectar Outlook** queda deshabilitado y la pantalla lo explica en un aviso.

### Ver lo que entró por correo

1. En **Desde Outlook**, el bloque **Correos procesados** lista fecha (día y hora), remitente, asunto, cantidad de PDF y resultado. Va por páginas (no es un listado interminable).
   Si el remitente o el asunto dicen **Sin dato**, ese correo se procesó antes de que FLITO empezara a guardar esos datos (antes del 21 de diciembre de 2026). El PDF sí entró a la cola.
   El **Resultado** dice **Cargado** si todos los PDF del correo entraron a la cola, **Rechazado** si ninguno entró y **Parcial** si entraron unos y otros no. En **Rechazado** y **Parcial**, debajo del chip se lee el motivo (por ejemplo «El archivo está dañado o cifrado» o «Pesa más de 15 MB»).
2. Para trabajar los documentos, vaya a **Comprobantes** (Financiera) o use **Ver cola de comprobantes**.
3. Filtre por origen **Correo** si quiere ver solo lo llegado por Outlook. Esos documentos llevan el chip **Correo**.
4. Asocie o aplique igual que un comprobante cargado a mano.

### Si un correo sale Rechazado o Parcial

1. Lea el motivo debajo del chip. Los PDF rechazados **no** entran a la cola de comprobantes.
2. Abra el correo en Outlook y revise el PDF: que abra, que no pida contraseña y que no supere el tamaño o las páginas que dice el motivo.
3. Si es un SOAT u otro comprobante **cifrado** o con restricciones, pida al remitente una copia sin contraseña ni restricciones, o consiga el documento por otra vía y súbalo con **Cargar comprobantes**.
4. Si el PDF es muy pesado o muy largo, pártalo o redúzcalo y cárguelo a mano.

### Si la conexión se pausa

1. Si Microsoft deja de autorizar a FLITO, verá el aviso **Outlook dejó de autorizar a FLITO** y el estado **Pausada**.
2. Pulse **Reconectar Outlook** y complete de nuevo el consentimiento en Microsoft.
3. Mientras esté pausada no entran PDF nuevos por correo. Puede seguir editando remitentes y frecuencia.

### Desconectar

1. Pulse **Desconectar**.
2. Confirme en el diálogo **Desconectar Outlook**. FLITO deja de leer su bandeja y borra la autorización. Los comprobantes que ya están en la cola **no** se eliminan. Los correos en Outlook no se tocan.

## Estados

| Estado | Qué ve | Qué puede hacer |
|---|---|---|
| Cargando | Esqueleto / espera | Espere |
| Error al cargar | Aviso de que no se pudo cargar el estado | **Reintentar** |
| Sin conectar | Mensaje de vacío y **Conectar Outlook** | Conectar |
| Activa | Chip **Activa**, buzón, última consulta | **Editar configuración**, **Desconectar**, ver cola |
| Pausada | Chip **Pausada** y aviso naranja | **Reconectar Outlook**, **Desconectar**, editar config |
| Guardando cambios | Botón **Guardar** tras editar | Guarde o cancele |
| Sin configurar el ambiente | Aviso y **Conectar Outlook** deshabilitado | Pida a un administrador completar la configuración |
| Correo **Cargado** | Chip verde en **Correos procesados** | Trabaje los PDF en **Comprobantes** |
| Correo **Rechazado** | Chip rojo y el motivo debajo | Revise el PDF; si está cifrado, pida una copia sin restricciones o cárguelo a mano |
| Correo **Parcial** | Chip naranja y el motivo de los PDF que no entraron | Los que entraron ya están en la cola; resuelva los rechazados como en **Rechazado** |

En la cola de **Comprobantes**, si su Outlook está pausado, puede ver un aviso compacto con **Reconectar**.

## Qué no hace

- No mueve, archiva ni borra correos en Outlook.
- No lee el cuerpo del mensaje ni enlaces: solo adjuntos PDF (de los remitentes de la lista, o de cualquiera si la lista está vacía).
- No acepta JPG/PNG por esta vía (la carga manual en **Comprobantes** sí admite imágenes).
- No conecta un buzón compartido de la organización: cada usuario conecta el suyo.
- No sustituye la carga manual: sigue pudiendo usar **Cargar comprobantes**.
- No envía correos (el envío de soportes es otra pantalla).
- No abre PDF cifrados ni con contraseña: un PDF rechazado no entra a la cola; cárguelo usted por otra vía.
