---
resumen: Alta, edición, bloqueo y baja de las personas que entran a FLITO, con el historial de cambios.
palabras_clave:
  - usuarios
  - gestión de usuarios
  - nuevo usuario
  - contraseña
  - dar de baja
  - historial de cambios
  - correo obligatorio
  - MFA
  - doble factor
  - verificación en dos pasos
  - authenticator
  - resetear MFA
  - acciones de la fila
  - reactivar
consultas:
  - cómo creo un usuario
  - puede un usuario ingresar con su correo
  - cómo le cambio la contraseña a un usuario
  - cómo desactivo o doy de baja a un usuario
  - quién le cambió el rol a un usuario
  - por qué no puedo darle a un usuario la función de eliminar clientes
  - por qué no me deja guardar un usuario sin correo
  - cómo le exijo el MFA a un usuario
  - cómo reseteo el MFA de alguien que perdió el celular
  - qué diferencia hay entre desactivar y resetear el MFA
  - dónde quedaron los botones Contraseña y MFA de cada usuario
  - qué diferencia hay entre desactivar y dar de baja
version: 1.13
fecha: 2026-12-29
---
## Qué es

La pantalla **Gestión de usuarios**: las personas que pueden entrar a FLITO, su rol, su ámbito (compañía, proveedor u organismos, según el enlace del rol) y su estado. Desde aquí se crean, se editan, se les cambia la contraseña, se gestiona su MFA, se desactivan, se dan de baja y se reactivan. La pestaña **Historial** registra cada cambio en usuarios, roles y permisos.

## Para quién

Quien tenga el ítem **Usuarios**. De partida, el Administrador gestiona todo; el Auditor entra a la misma pantalla y solo ve el **Historial**. **Descargar Excel** pide además la acción de exportar usuarios. Todo se reparte desde **Roles y permisos**.

## Cómo se entra

Menú **Administración**, ítem **Usuarios**. Arriba de la pantalla, las pestañas **Usuarios** y **Roles y permisos** llevan de una a otra; **Roles y permisos** solo aparece si usted puede abrir esa pantalla.

## Pasos

1. Entre a **Usuarios**. En la pestaña **Usuarios** filtre por **Rol** y por **Vista** (**En alta**, **Dados de baja** o **Todos**); debajo, **Usuarios por rol** cuenta cuántos hay de cada rol y cuántos están activos e inactivos. **Descargar Excel** baja todas las coincidencias del filtro, como dice la nota sobre el botón. ![Lista de usuarios demo con filtros, conteo por rol y acciones por fila](./users/01-usuarios.png)
2. Para crear a alguien pulse **Nuevo usuario** y complete **Username (login)**, **Nombre completo**, **Email** (obligatorio: no puede repetir el de otra persona; la persona puede ingresar a FLITO con su usuario o con este correo), **Contraseña** (mínimo 8 caracteres con minúscula, mayúscula, número y un carácter especial) y **Rol base**; según el enlace del rol se pide la compañía, el proveedor o los organismos. Una compañía inactiva aparece con **(Inactivo)** y no se puede elegir; si el usuario ya estaba atado a una que se desactivó, el campo la conserva con esa marca y el resto del formulario se guarda igual. El campo **Proveedor** ofrece los proveedores activos, sea cual sea su servicio; uno desactivado no sale en la lista. Si el usuario ya estaba atado a él, el campo lo conserva con **(No disponible)**. Si su usuario no tiene la función **Ver los proveedores SOAT**, el campo lo dice y no deja elegir: pídala a un administrador. Debajo, **Permisos de este usuario** muestra lo que trae el rol y permite añadir o quitar excepciones. El rol **Proveedor** trae también Logística: la consola, las actas (incluido **Generar actas**), **Mi ruta** y registrar el viaje a cliente; solo la ve si su proveedor presta ese servicio. Para un mensajero de proveedor, quítele a ese usuario **Operar actas asignadas a otro mensajero**. Pulse **Crear usuario**. ![Formulario Nuevo usuario vacío con los campos y los permisos que trae el rol](./users/02-nuevo-usuario.png)
3. En la fila de una persona hay dos controles: **Editar** y el menú **⋮** (**Acciones de** y el nombre de la persona), que reúne **Cambiar contraseña**, **Gestionar MFA**, **Desactivar** (o **Activar**) y, separada, **Dar de baja**. **Editar** cambia sus datos, su rol, su ámbito y sus excepciones de permisos; **Cambiar contraseña** le asigna una nueva. Cuatro funciones son exclusivas del Administrador y no admiten excepción: **Activar o desactivar clientes**, **Eliminar clientes**, **Activar o desactivar proveedores** y **Eliminar proveedores**. En una persona con otro rol aparecen apagadas con la nota **Exclusiva del Administrador: solo la tiene quien tiene ese rol.**; en un Administrador, marcadas por el rol con **Exclusiva del Administrador: la da su rol y no se puede quitar.** Para que alguien las tenga, cámbiele el **Rol base** a Administrador. Si la persona no tiene correo, **Editar** lo avisa con «Este usuario no tiene correo. Es obligatorio para guardar.» y no guarda ningún cambio hasta que usted lo escriba.
4. **Gestionar MFA**, en el menú **⋮**, abre el cuadro **MFA de** y el nombre de la persona, con su MFA (verificación en dos pasos): el código de seis dígitos que pide su app de autenticación (por ejemplo, Google Authenticator o Microsoft Authenticator) después de la contraseña. Según el estado, el cuadro ofrece estas acciones. **Activar** (estado **Inactiva**): en su próximo ingreso la persona tendrá que vincular su app; usted no ve su código QR. **Cancelar activación** (estado **Por vincular**): retira la exigencia antes de que la persona vincule su app. **Desactivar…** (estado **Activa**): la persona vuelve a entrar solo con usuario y contraseña, y su vinculación y sus códigos de respaldo dejan de servir; no cierra sus sesiones abiertas. **Resetear…** (estado **Activa**), para quien perdió el celular o cambió de app: borra su vinculación y sus códigos de respaldo, **cierra todas sus sesiones abiertas** y en su próximo ingreso tendrá que vincular su app de nuevo. **Desactivar…** y **Resetear…** piden confirmación antes de aplicar. En su propia fila los botones del cuadro están apagados con la nota «Gestione su propio MFA desde Mi perfil.». ![Cuadro MFA de un usuario demo con el MFA activo y los botones Desactivar y Resetear](./users/03-dos-pasos.png)
5. **Desactivar**, en el menú **⋮**, le impide entrar sin sacarla de la lista; conserva su rol, su ámbito y su MFA. **Activar**, en el mismo menú, la devuelve. Antes de aplicar, un cuadro explica qué pasa y cómo se deshace; pulse **Desactivar** o **Activar** para confirmar, o **Cancelar**. En su propia fila (dice «(tú)») **Desactivar** y **Dar de baja** aparecen apagadas con el motivo: «No puede desactivar su propia cuenta.» y «No puede dar de baja su propia cuenta.».
6. **Dar de baja**, al final del menú **⋮**, la saca de la lista **En alta** y le impide entrar; queda en **Dados de baja** con su historial. Ahí su fila solo muestra **Reactivar**, que la devuelve a **En alta**. Las dos acciones piden confirmación en un cuadro, como en el paso 5.
7. En la pestaña **Historial** filtre por **Usuario**, **Recurso** (**Todos**, **Usuarios**, **Roles**, **Cuadro rol × función** o **Funciones por usuario**) y fechas. Cada fila dice **Cuándo**, **Quién**, **Qué** y el **Cambio** (antes → después). ![Historial con dos cambios demo: una desactivación y un cambio de rol](./users/04-historial.png)

![Diagrama del ciclo de un usuario: nuevo usuario activo, desactivar y activar, dar de baja y reactivar, con cada cambio en el historial](./users/ciclo-usuario.svg)

> [!IMPORTANTE]
> Los permisos de cada rol se deciden en **Roles y permisos**. Aquí solo se añaden o quitan excepciones para una persona.

> [!PRECAUCION]
> **Resetear…** cierra todas las sesiones abiertas de la persona y la obliga a vincular su app de nuevo. Si solo quiere que deje de pedir el código, use **Desactivar…**.

## Estados

- **Cargando**: la tabla dice «Cargando...»; el historial, «Cargando el historial…».
- **Error**: «No se pudo cargar la lista de usuarios» con **Reintentar**; en la pestaña Historial, «No se pudo cargar el historial.».
- **Vacío**: «Sin usuarios» o, en **Dados de baja**, «Nadie dado de baja». El historial sin cambios dice que aparecerán a partir del primero.
- **No se guardó**: si al guardar FLITO rechaza una función exclusiva del Administrador (por ejemplo, porque otra persona cambió el rol mientras tanto), el cuadro lo dice con el nombre de la función, le pide cerrar y volver a abrir el usuario, y conserva lo que usted cambió.
- **No se guardó el correo**: el formulario lo dice junto al campo **Email**: vacío, con formato inválido o ya usado por otra persona.
- **No se aplicó la acción**: si **Desactivar**, **Activar**, **Dar de baja** o **Reactivar** fallan, el cuadro de confirmación sigue abierto con un aviso (por ejemplo, «No se pudo desactivar a» y el nombre, seguido de «Inténtelo de nuevo.»), y el botón vuelve a quedar disponible para reintentar. Mientras se aplica, el botón dice «Desactivando…», «Activando…», «Dando de baja…» o «Reactivando…».
- **Lleno**: la tabla con **Usuario**, **Nombre**, **Email**, **Rol**, **Ámbito**, **Estado**, **MFA** y **Acciones** (**Editar** y el menú **⋮**; en una persona dada de baja, solo **Reactivar**); el historial, paginado. **MFA** dice **Activa** (la persona ya vinculó su app), **Por vincular** (se le exigió y la vinculará en su próximo ingreso) o **Inactiva** (entra solo con usuario y contraseña).

## Qué no hace

- No define qué puede hacer cada rol: eso es **Roles y permisos**.
- No borra a nadie de forma definitiva: dar de baja conserva a la persona y su historial.
- No muestra los accesos a datos personales de cada persona: eso es **Log accesos PII**.
- No muestra el código QR ni los códigos de respaldo de nadie: cada persona vincula su app al iniciar sesión o desde **Mi perfil**.
