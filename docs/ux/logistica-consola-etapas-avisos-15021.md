# Consola de Logística por etapas, campana y avisos (Épica #15021 · pieza B5U) · UX full · v1

| | |
|---|---|
| Modo | **full**: la consola de Logística (`/flito/logistica`) pasa de pestañas sueltas a **cinco etapas** y un menú **«Configuración»**; etapa nueva **«Historial»** con búsqueda por placa; **línea de tiempo** del trámite enriquecida; **campana** y panel **«Avisos»** en la barra superior de FLITO; tarjeta **«Activar avisos»** del mensajero en «Mi ruta». Todo con el kit `components/flit/`. La campana es el único componente React nuevo de forma, y su CSS ya existe en el kit (`.icono-btn`, `.punto`, `.menu-flotante.menu-avisos`). Ningún color ni token nuevo |
| Fuentes | Encargo B5U del hilo coordinador · diseño `docs/diseno/epica-15021-logistica-recogida-del-dia.md` (§5.5, §7.4, §7.5, §8, §9.5, §11, §14) · contrato de avisos mergeado en `origin/develop` (PR #955): `packages/shared-types/src/flito-avisos.ts` y `apps/api/.../flito-avisos.escritura.ts` (`DESTINATARIOS_AVISO_LOGISTICA`) · `docs/ux/_principios-flito.md` · specs y maquetas de los bloques 1 y 2, de B3U (`logistica-tramos-en-flit-15021.md`) y de B4 (`logistica-direcciones-15021.md`) · código actual: `pages/FlitoLogistica.tsx`, `App.tsx`, `components/flit/FlitTopbar.tsx`, `AvisosUsuario.tsx`, `Pestanas.tsx`, `MenuFila.tsx`, `logistica/LineaTiempoDetalle.tsx`, `TabTramites.tsx`, `TabEntregas.tsx`, `TabActas.tsx`, `ViajesACliente.tsx`, `BandejaLtPendientes.tsx` |
| Maqueta | `docs/ux/maquetas/epica-15021-consola-avisos/`: descartable, con el shell, la barra superior y el kit reales, datos 100 % sintéticos, sin API ni login. Vistas y capturas en el §22 |
| Estado | **Aprobada por el equipo el 2026-12-13, por delegación de David** («entre los agentes tomen decisiones para entregar un desarrollo de calidad, cualquier pregunta la resuelven entre ustedes»). Las once decisiones de forma quedan con la recomendada (§18) y las dependencias de los bloques 2, 3 y 4 quedan resueltas (§20). Las siete preguntas de contrato (§19) las cierra el delta de arquitectura del bloque 5 (`docs/diseno/epica-15021-bloque5-avisos-delta.md`) |
| Fuera de alcance | El contenido de «Hoy» (bloque 1), de «En camino» y «En FLIT» (B3U), de la libreta (B4) y de la recogida en «Mi ruta» (bloque 2): aquí solo se decide **dónde viven** · el cron de alertas y sus destinatarios (B5L) · avisos por correo · contadores por etapa (D-B5-9, si David no elige B) · cobro y costos (los viajes del historial no muestran precio) |

---

## 1. Qué vino a hacer cada quien

| Quién | Cómo lo reconoce el sistema | Dispositivo | Qué viene a hacer | Qué ve |
|---|---|---|---|---|
| **Operaciones** | Rol `admin`; función `logistica.recogida.operar` | Escritorio, 1366 | Mandar a recoger, recibir en FLIT, programar y despachar entregas, cerrar el día. Y responder «¿dónde está la licencia de la placa X?» | Las cinco etapas, «Configuración» completa y la campana |
| **Coordinador del proveedor** | Enlace `proveedor`; función `logistica.recogida.asignar` (no hay rol «líder», §14 supuesto 1 del diseño) | Escritorio y celular | Seguir lo de su proveedor: recogidas, lo que traen sus mensajeros, lo que llega a FLIT y sus entregas | Las cinco etapas con el alcance de su proveedor; en «Configuración», parámetros en solo lectura y direcciones; la campana |
| **Compañía** | Enlace `compania`; `logistica.consola.ver` y `logistica.actas.listar` | Escritorio | Ver sus trámites y sus entregas, y descargar sus actas | «Entregas» e «Historial» (la tabla de sus trámites). Sin campana ni «Configuración» |
| **Mensajero** | Función `logistica.ruta.ver` | Celular, 375 | Enterarse de una parada o una entrega nueva sin tener FLITO abierto | «Mi ruta»: la tarjeta «Activar avisos» y la campana |

---

## 2. Dónde vive

- **Las etapas viven en la URL**: `/flito/logistica/hoy`, `/en-camino`, `/en-flit`, `/entregas` e `/historial`. Así el botón «atrás», los avisos y la recarga llevan a la etapa correcta.
  - Sub-vistas:
    - `/flito/logistica/hoy/licencias-pendientes`;
    - `/flito/logistica/configuracion/parametros`, `/motivos`, `/viajes-adicionales` y `/direcciones`.
  - `/flito/logistica` sin etapa redirige a la primera etapa visible del rol: «Hoy» para Operaciones y el coordinador, y «Entregas» para la compañía.
  - **Ninguna ruta lleva datos** (regla 14): ni placa, ni compañía, ni filtro. La placa del historial viaja en el cuerpo del POST.
- **`App.tsx`**: la ruta pasa de `/flito/logistica` a `/flito/logistica/*`, con el mismo PageSlug `flito_logistica`. No hay PageSlug nuevo.
- **Campana**: en la barra superior (`FlitTopbar.tsx`) de todo FLITO, entre el interruptor de tema y el menú de usuario (D-B5-6).
- **Panel «Avisos»** (la bitácora de 90 días): un panel lateral que se abre desde la campana. No tiene ruta (D-B5-7).
  - Ya existe una página «FLITO — Bitácora» (`/flito/bitacora`). Por eso la interfaz **nunca** llama «bitácora» a los avisos: el panel se titula «Avisos».
- **«Activar avisos»**: tarjeta arriba en «Mi ruta» (`/flito/ruta`) y una línea discreta al final (D-B5-11).
- **Línea de tiempo**: un solo componente. Se usa en los resultados de «Historial» y en el detalle del trámite que ya existe (`LineaTiempoDetalle.tsx`).

---

## 3. Reglas de negocio que la pantalla respeta

1. **Permisos por función, como hoy.** Una sección o acción sin su función no se pinta; no se deshabilita. Una etapa sin ninguna sección visible no aparece en la tira. Con una sola etapa visible, la tira no se pinta.
2. **Pérdida de permiso en vivo.** Si una etapa responde 403 al cargar, sale de la tira y queda el aviso de página «Ya no tiene acceso a «Entregas».». Es el patrón actual de las pestañas.
3. **Push solo para dos tipos y un destinatario (RN-AL3).** `ot_asignada` y `entrega_programada`, al mensajero explícito. Los demás tipos solo van a la campana.
4. **El push no lleva la compañía.** `PayloadPushAviso` trae `tipo`, `cantidad`, `nombre` (alias del organismo o `null`), `ruta` y `tag`. El texto lo arma `sw.js` (§12.4).
5. **Avisos sin datos del titular.** La campana y el panel muestran tipo, cantidad, alias del organismo y nombre de la compañía. Nunca placa, cédula ni nombre del titular.
6. **Contrato de avisos** (`/api/flito/avisos`, solo los del usuario del token):
   - `GET /` devuelve los **no vistos**, como máximo 50 (`MAX_AVISOS_USUARIO`), y `noVistos` con el total.
   - `POST /visto` recibe la **lista exacta de ids mostrados**, nunca «todos»: un aviso que llegó después de pintar el panel no se oculta.
   - `GET /historial?antes=` trae vistos y no vistos de 90 días (`DIAS_HISTORIAL_AVISOS`), 50 por página, con el cursor `siguiente`.
7. **Historial por placa.** `POST /api/flito/logistica/historial/buscar` con `{ placa }` en el body. Guardas: `soloSinEnlaceOProveedor()`, `exigirFuncion('logistica.documento.ver')` y limitador.
   - La placa nunca va a la URL, al almacenamiento local, a los logs ni a la consola.
   - El resultado se conserva en memoria mientras no se recargue la página.
8. **Suscripción push.**
   - Se resincroniza al iniciar sesión y se da de baja al cerrarla (`lib/push.ts`, §9.5; nota N6).
   - El permiso del celular se pide **solo dentro de un gesto del usuario** («Activar avisos»), nunca al cargar.
9. **Cierre histórico.** Un trámite aprobado antes de la fecha de depuración (P-B: el despliegue en DEV del PR 1a menos 15 días) sale de los pendientes con el hito «Cierre histórico». No se inventa un recorrido.
10. **Copy.** Trato de usted y «licencia», nunca «LT», en todo texto visible de esta pieza.

---

## 4. Mapa de etapas (D-B5-1)

### 4.1 De pestañas a etapas

Con B3U y B4, la consola de Operaciones llegaría a **once pestañas**: las ocho de hoy, «En camino» y «En FLIT», y la temporal de B4. A 1366 la última ya se corta. Se reparten así, **sin perder ninguna función**:

| Pestaña (hoy o prevista) | Dónde queda | Quién la ve (sin cambios) | Qué cambia |
|---|---|---|---|
| Hoy | **«Hoy»** | `logistica.recogida.ver`, sin enlace o con enlace de proveedor | El acordeón «Parámetros, organismos y festivos de la recogida» sale a «Configuración». La tarjeta de licencias pendientes abre su bandeja (§7.1) |
| En camino (B3U) | **«En camino»** | `logistica.consola.ver`, sin enlace o proveedor | Gana, como primera sección, «Recogido, sin viaje» (§7.2) |
| En FLIT (B3U) | **«En FLIT»** | Igual | Sin cambios |
| Viajes (a cliente, `ViajesACliente`) | **«En camino › Recogido, sin viaje»**, solo cuando hay algo (D-B5-2) | `logistica.traslado.registrar` | Mismo contenido: licencias clasificadas por compañía y «Registrar viaje» |
| Entregas (lista de viajes, `TabEntregas`) | **«Entregas › Todos los viajes»**, plegado al final | `logistica.consola.ver` | Mismo contenido y filtros, con «Anular viaje» |
| Actas (`TabActas`) | **«Entregas»**: las vivas en «Por despachar» y «En ruta»; las cerradas en «Cerradas · últimos 30 días». Además, las de cada placa en «Historial» (D-B5-4) | `logistica.actas.listar`; cada acción con su función (`despachar`, `devolver`, `descargar`) | «Firmar llegada» se va a «En camino» (B3U D4) |
| Trámites (`TabTramites`) | **«Historial › Todos los trámites aprobados»**, plegado bajo la búsqueda; para la compañía es todo el contenido de «Historial» (D-B5-3) | `logistica.consola.ver` | Misma tabla (búsqueda, estados, empresa, detalle, novedad). Solo se carga al abrirla |
| LT pendientes (`BandejaLtPendientes`) | **Tarjeta «Licencias pendientes de trámite» en «Hoy»**, que abre la bandeja en `/hoy/licencias-pendientes` | `FUNCION_RESOLVER_TRAMITE`, no proveedor | La bandeja no cambia; deja de ser pestaña. Coincide con la preferencia de S2 |
| Viajes adicionales | **«Configuración › Viajes adicionales»** | `logistica.viajes.registrar`, no proveedor | Sin cambios de contenido |
| Motivos de llegada | **«Configuración › Motivos de llegada»** | `logistica.motivos.gestionar`, no proveedor | Sin cambios |
| Direcciones de entrega (B4, temporal) | **«Configuración › Direcciones de entrega»** | `logistica.direcciones.ver` (edita con `gestionar`) | Es lo que B4 D2 ya prevé. Si B5U se mergea antes, B4 solo agrega su ítem al menú |
| Parámetros, organismos y festivos (acordeón de «Hoy») | **«Configuración › Parámetros y festivos»** | Ver: quien hoy ve el acordeón. Editar: con la función que hoy pide | El coordinador lo ve en solo lectura |

### 4.2 Qué ve cada rol

| Rol | Etapas | «Configuración» |
|---|---|---|
| Operaciones | Hoy · En camino · En FLIT · Entregas · Historial | Parámetros y festivos · Motivos de llegada · Viajes adicionales · Direcciones de entrega |
| Coordinador del proveedor | Hoy · En camino · En FLIT · Entregas · Historial, todo con lo de su proveedor | Parámetros y festivos (solo lectura) · Direcciones de entrega |
| Compañía | Entregas · Historial | Sin botón |

### 4.3 Reglas de la tira

- Es `Pestanas` en modo enlace (`<nav aria-label="Etapas de Logística">`), con el mismo estilo de hoy: mayúscula, 14 px bold y la activa en azul con 3 px.
- **Sin contadores** (D-B5-9).
- «Hoy» sigue marcada en su sub-vista de licencias pendientes. Hace falta un delta mínimo en el kit: `Pestana.end?: boolean`, por defecto `true`, y «Hoy» va con `end: false`.
- En una sub-vista de «Configuración» ninguna etapa queda marcada: la cabecera de la sub-vista dice «CONFIGURACIÓN».
- En teléfono la tira se desliza (`useDesbordeScroll` del kit). **La etapa activa entra a la vista** al montar y al cambiar de etapa (`scrollIntoView({ inline: 'nearest' })`). Sin eso, a 375 «Historial» queda fuera de la pantalla aunque esté activa.

---

## 5. Flujos

**F1. Operaciones empieza el día.**
1. Entra a Logística y cae en «Hoy».
2. Ve las recogidas, los KPI y la tarjeta «Licencias pendientes de trámite · 2». La campana marca 5.
3. Cambia de etapa con la tira. Las etapas cargan cada una lo suyo al entrar, como las pestañas de hoy.

**F2. Un aviso lleva a su etapa.**
1. Campana (5) → se abre el panel → toca «Se cerró la OT de Tránsito de Loma Verde».
2. El aviso se marca visto (`POST /visto` con su id), el panel se cierra y la consola abre «En camino».
- Si marcar visto falla: navega igual, el aviso vuelve a la campana y sale el toast «No pudimos marcar el aviso como visto. Intente de nuevo.».
- Si la etapa de destino no es visible para su rol: llega a la primera etapa visible, con el aviso de página de la regla 2.

**F3. Ver todos los avisos.**
1. Campana → «Ver todos los avisos» → panel lateral «Avisos · Últimos 90 días», agrupado por día.
2. Cada aviso lleva a su pantalla y lo marca visto. El botón de visto solo lo marca.
3. «Ver más» trae 50 más. Al final: «No hay más avisos de los últimos 90 días.».

**F4. El mensajero activa los avisos.**
1. Abre «Mi ruta» y ve la tarjeta «Reciba sus paradas en el celular» → «Activar avisos».
2. El celular pide el permiso → lo acepta → suscripción y `POST /push/suscripciones`.
3. Toast «Avisos activados en este celular.». La tarjeta se va y queda la línea «Avisos activos en este celular · Desactivar».
- Caminos tristes en el §12: permiso denegado, error, sin señal, iPhone sin instalar, iOS anterior a 16.4, navegador sin push y push apagado en el ambiente.

**F5. «¿Dónde está la licencia de ZZA 101?»**
1. «Historial» → escribe la placa → «Buscar» o Enter.
2. Ve los trámites de esa placa, del más reciente al más antiguo: destino y estado de cada documento, línea de tiempo, actas y viajes.
- Caminos tristes: placa vacía, formato inválido, sin resultados, error y demasiadas búsquedas (§13).

**F6. La compañía.**
1. Entra a Logística y cae en «Entregas»: sus entregas en curso, las cerradas y todos sus viajes.
2. En «Historial» ve la tabla de sus trámites, la de hoy.

**F7. Pierde una función con la sesión abierta.** La etapa responde 403, sale de la tira y queda el aviso (regla 2).

**F8. Cierra sesión.** Se da de baja la suscripción push de ese celular (`POST /push/suscripciones/baja`), en el mismo punto donde el bloque 2 (Q11) borra la ruta guardada en el celular.

---

## 6. Cabecera, tira de etapas y «Configuración»

### 6.1 Escritorio (1366)

```
┌───────────────────────────────────────────────────────────────────────────────────────────────┐
│ flit | FLITO                  [Buscar o ir a sección…  Ctrl K]  (tema)  [campana 5]  Laura Demo (LD) ⋮ │
└───────────────────────────────────────────────────────────────────────────────────────────────┘
┌─ PageHeaderCard ──────────────────────────────────────────────────────────────────────────────┐
│ (ícono)  Inicio › Logística                                               [(ajustes) Configuración ▾] │
│          Logística                                                                             │
│          Trámites aprobados a la espera de su licencia de tránsito: de la recogida en el       │
│          organismo a la entrega firmada.                                                        │
└───────────────────────────────────────────────────────────────────────────────────────────────┘
  HOY     EN CAMINO     EN FLIT     ENTREGAS     HISTORIAL          ← nav «Etapas de Logística»
  ═══
┌─ Cabecera de la etapa (FlitCard) ─────────────────────────────────────────────────────────────┐
│ Recogidas del lunes 14 de diciembre                                                            │
│ Lo aprobado entra solo a «Pendientes». Marque lo que se recoge y pulse «Mandar a recoger»…    │
└───────────────────────────────────────────────────────────────────────────────────────────────┘
  … contenido de la etapa …
```

- El subtítulo para el coordinador y la compañía es «Trámites, licencias y actas de su operación: de la recogida en el organismo a la entrega firmada.».
- Cada etapa abre con una `FlitCard`: un h2 con su nombre y una línea que dice qué hay en ella (§7).

### 6.2 Celular (375)

```
┌─────────────────────────────────────┐
│ ≡  flit  [lupa] (tema) [campana 5] (LD) │
└─────────────────────────────────────┘
┌─────────────────────────────────────┐
│ Inicio › Logística                   │
│ Logística                            │
│ Trámites aprobados a la espera de    │
│ su licencia de tránsito: …           │
│ [       (ajustes) Configuración ▾        ]   │  ← ancho completo (patrón del kit)
└─────────────────────────────────────┘
  HOY  EN CAMINO  EN FLIT  ENTRE…  →     ← se desliza; la activa entra a la vista
  ═══
```

### 6.3 Menú «Configuración» y sus sub-vistas (D-B5-5)

```
                                                  [(ajustes) Configuración ▾]
                                                  ┌────────────────────────────────────┐
                                                  │ (calendario) Parámetros y festivos  │
                                                  │   Días de alerta, tipos con placa,  │
                                                  │   organismos en ruta y festivos.    │
                                                  ├────────────────────────────────────┤
                                                  │ (lista) Motivos de llegada          │
                                                  │   Por qué un documento pasa por FLIT.│
                                                  ├────────────────────────────────────┤
                                                  │ (ruta) Viajes adicionales           │
                                                  │   Cargar viajes extra por placa,    │
                                                  │   con su valor.                     │
                                                  ├────────────────────────────────────┤
                                                  │ (marcador) Direcciones de entrega   │
                                                  │   La libreta de direcciones de cada │
                                                  │   compañía.                         │
                                                  └────────────────────────────────────┘
```

**El botón.**
- `GradientButton` `secondary` `sm` con el ícono `ajustes`, el texto «Configuración» y el ícono `abajo`.
- `aria-haspopup="menu"`, `aria-expanded` y `aria-controls`.
- Va en `actions` de `PageHeaderCard`. Solo se pinta si el rol tiene al menos una opción.

**El panel.**
- `.menu-flotante.menu-usuario` del kit, con las mismas entradas que el menú de usuario: `kico`, `strong` y `small`. `role="menu"`, `aria-label="Configuración de Logística"` y cada entrada `role="menuitem"`.
- **Va en un portal a `<body>` con `position: fixed`, como `MenuFila`**, porque `.page-header` recorta lo que sobresale. Se comprobó en la maqueta: dentro de la cabecera el menú quedaba cortado.
- En teléfono, la hoja fija del kit bajo la barra.
- Se cierra con Escape, que devuelve el foco al botón, con clic fuera o al elegir una opción.

**La sub-vista.**

```
┌──────────────────────────────────────────────────────────────┐
│ ← Volver a Entregas                (la etapa de la que vino)  │
│ CONFIGURACIÓN                                                  │
│ Parámetros y festivos de la recogida                           │
│ Cuántos días hábiles esperan los documentos antes de la        │
│ alerta, qué trámites traen placa, qué organismos visita el     │
│ mensajero y qué días no cuentan.                               │
└──────────────────────────────────────────────────────────────┘
  … el contenido de hoy, sin cambios …
```

- **El enlace de vuelta.** Dice «Volver a {etapa de origen}», con el origen guardado en el estado de navegación. Si se entró directo, «Volver a Hoy» (la primera etapa visible).
- **La cabecera.** Las demás sub-vistas usan como título el nombre de la entrada y como línea su detalle del menú. En solo lectura, la línea de parámetros dice «Puede consultar estos parámetros; cambiarlos requiere el permiso de Operaciones.».
- **«Parámetros y festivos»**: `ParametrosRecogida`, `OrganismosEnRuta` y `FestivosLogistica`, los mismos del acordeón de hoy.
  - En solo lectura (coordinador), los interruptores y los botones «Editar parámetros» y «Agregar festivo» no se pintan.
- **«Motivos de llegada»**: `TabMotivosLlegada`, tal cual.
- **«Viajes adicionales»**: la pestaña de hoy, tal cual.
- **«Direcciones de entrega»**: `LibretaDirecciones` de B4, en su variante de consola.

---

## 7. Las etapas

### 7.1 «Hoy» (delta sobre el bloque 1)

- **La KPI de licencias pendientes.** Se renombra de «LT pendientes de trámite» a **«Licencias pendientes de trámite»**, y su botón de «Ver LT pendientes» a **«Ver licencias pendientes»**. Ahora abre la sub-vista `/hoy/licencias-pendientes`; antes cambiaba de pestaña. Sin la función, la tarjeta no se pinta.
- **El acordeón de parámetros, organismos y festivos** sale de «Hoy» y pasa a «Configuración».
- Todo lo demás es del bloque 1. Las novedades y el avance de las OT dependen del bloque 2 (Q13 y Q14).

```
 [Pendientes  14]   [Con alerta  3]   [Licencias pendientes de trámite  2 · Ver licencias pendientes]
```

**La sub-vista de licencias pendientes.**

```
┌──────────────────────────────────────────────────────────┐
│ ← Volver a Hoy                                             │
│ Licencias pendientes de trámite · 2                        │
│ Licencias que se recogieron sin un trámite que las espere. │
│ Busque su trámite y resuélvalas aquí.                      │
└──────────────────────────────────────────────────────────┘
  Placa | Recogida | Desde | [Resolver]        ← BandejaLtPendientes, sin cambios
```

### 7.2 «En camino» (delta sobre B3U)

- **Primera sección: «Recogido, sin viaje · N»** (D-B5-2). Es un `FlitAcordeon` de nivel 2, abierto, con el resumen «Licencias que ya se recogieron y aún no tienen viaje. Elija si van al cliente o a FLIT.».
  - Contenido: las tarjetas por compañía de `ViajesACliente`, con «Registrar viaje».
  - **Solo se pinta si hay algo** y el usuario tiene `logistica.traslado.registrar`. Con el bloque 2, el destino se elige al cerrar la OT, así que aquí quedan sobre todo los casos de «Recoger sin parada».
- Debajo, igual que B3U: «Con mensajero» y «Llegan por correo».
- La línea de la cabecera: «Lo que ya salió del organismo: lo recogido que aún no tiene viaje, lo que los mensajeros traen a FLIT y lo que llega por correo. Cuando le entreguen los documentos, confírmelo aquí: queda registrado con su usuario y la hora, sin firma.».

### 7.3 «En FLIT»

Sin cambios respecto a B3U. La línea de la cabecera: «Lo que está en las instalaciones de FLIT, por compañía, con sus días. Marque lo que sale y elija cómo: con un mensajero o por una salida externa.».

### 7.4 «Entregas»

```
┌─ Entregas ─────────────────────────────────────────────────────────────────────────────────┐
│ Lo que sale hacia el cliente: lo programado por despachar y lo que va en ruta, con un        │
│ mensajero o por paquetería. Cuando el receptor firma, la entrega pasa a «Cerradas».         │
└─────────────────────────────────────────────────────────────────────────────────────────────┘
 [ En curso (5) ][ Cerradas · últimos 30 días ]                    ← FiltroSegmentado
 Por despachar · 2
 Programadas y esperando al mensajero en FLIT. Despache cuando se las lleve: queda registrado con su usuario y la hora.
 ACTA      COMPAÑÍA                  DOCUMENTOS            MENSAJERO     DIRECCIÓN              PROGRAMADA
 Acta 1043 Concesionario Demo Norte  3 documentos          Andrés Demo   Sede principal (libreta) Hoy, 9:30 a. m.  [Despachar] [⋮]
                                     ZZA107, ZZC311 y 1 más                                                      ⋮ Ver acta · Descargar PDF · Anular el viaje
 En ruta · 3
 Salieron hacia el cliente. Se cierran con la firma del receptor; la paquetería, cuando confirme que la transportadora entregó.
 ACTA      COMPAÑÍA                  DOCUMENTOS    VA CON                                    SALIÓ             ESTADO
 Acta 1038 Concesionario Demo Centro 4 documentos  Mensajero · Andrés Demo                   Hoy, 8:15 a. m.   (Con el mensajero)  [Ver acta]
 Acta 1036 Concesionario Demo Sur    1 documento   Paquetería · Paquetería Demo · guía 99…  11 dic.           (En tránsito)       [La transportadora entregó]
┌ ▸ Todos los viajes ─────────────────────────────────────────────────────────────────────────┐
│   Cada viaje registrado, con filtros por placa, estado, destino y compañía. Aquí se anula un │
│   viaje registrado por error.                                                                │
└─────────────────────────────────────────────────────────────────────────────────────────────┘
```

- **«Cerradas · últimos 30 días»**: tabla Acta | Compañía | Documentos | Se cerró | Estado (Entregada o Devuelta) | [Ver acta] [PDF].
  - Debajo, la línea «Para algo más antiguo, busque la placa en «Historial».».
- **«Por despachar»** es lo programado en «En FLIT» (B3U D9/P8). **«La transportadora entregó»** es B3U P7.
- **«Despachar»** y «Anular el viaje» son de Operaciones (`logistica.actas.despachar`, sin enlace de compañía). Para el coordinador, la maqueta supone que no despacha (B3U P14, sin respuesta).
- **Compañía.**
  - Cabecera: «Lo que FLIT le envía: entregas programadas, en ruta y las ya firmadas.».
  - Ve sus filas, sin «Despachar» ni «Anular». «Todos los viajes» sigue ahí, sin la frase de anular.
- **«Todos los viajes»** es `TabEntregas` tal cual, plegado: solo pide sus datos al abrirlo.

### 7.5 «Historial» (nueva, D-B5-3)

**Al entrar (Operaciones y coordinador).**

```
┌─ Historial ──────────────────────────────────────────────────────────────────────────────┐
│ Busque una placa para ver sus trámites: dónde está cada documento, por dónde pasó y sus   │
│ actas.                                                                                     │
└──────────────────────────────────────────────────────────────────────────────────────────┘
┌─ <form role="search" aria-label="Historial por placa"> ──────────────────────────────────┐
│ Placa                                                                                      │
│ [ ____________ ]  [ Buscar ]                                                               │
│ Escriba la placa completa; los espacios y el guion no importan.                            │
└──────────────────────────────────────────────────────────────────────────────────────────┘
┌ ▸ Todos los trámites aprobados ──────────────────────────────────────────────────────────┐
│   La tabla general, con su estado en la logística. Filtre por placa, VIN o trámite FLIT,  │
│   por estado o por empresa.                                                                │
└──────────────────────────────────────────────────────────────────────────────────────────┘
```

**Resultado.**

```
 [ZZA 101]  3 trámites en la logística, del más reciente al más antiguo           [Limpiar búsqueda]
┌──────────────────────────────────────────────────────────────────────────────────────────┐
│ Traspaso · Trámite 50112                                                     (En FLIT)    │
│ Concesionario Demo Norte · Transportes Demo Norte · aprobado el 9 dic. 2026               │
│ DOCUMENTO              DESTINO                         DÓNDE ESTÁ               ESTADO     │
│ Licencia de tránsito   Pasa por FLIT y va al cliente   En FLIT desde el 10 dic. (Día 2)   │
│ Placa                  Lo gestiona el cliente          No la recoge FLITO       (Lo gestiona el cliente) │
│ ──────────────────────────────────────────────────────────────────────────────────────── │
│ ▾ Línea de tiempo (6)   Recibido en FLIT · 10 dic., 11:30 a. m.                           │
│     ● Recibido en FLIT  [Licencia]  10 dic., 11:30 a. m. · Lo confirmó Laura Demo con su sesión. │
│     ○ En camino a FLIT con Andrés Demo  [Licencia] …                                       │
│     ○ …                                                                                     │
│ ▸ Actas (2)    Acta 1029 (firmada) · Acta 1030 (recibida)                                  │
│ ▸ Viajes (1)   Tránsito de Loma Verde → FLIT                                               │
└──────────────────────────────────────────────────────────────────────────────────────────┘
 (una tarjeta por trámite; la línea de tiempo abierta solo en la primera)
```

**El campo y la búsqueda.**
- **Campo.** `<label>` «Placa». `autocomplete="off"` y `spellcheck={false}`. Se ve en mayúscula. Sin placeholder: el formato lo explica la ayuda debajo.
  - Al enviar se normaliza a mayúsculas y sin espacios ni guion.
  - Vacío: el error de campo «Escriba la placa del vehículo.» con `role="alert"`, `aria-invalid` y `aria-describedby`. No sale el POST.
- **«Buscar»** es la primaria de la etapa (`GradientButton`). Mientras busca dice «Buscando…» y está ocupado. Enter envía.
- **Al terminar**, el h2 del resultado recibe el foco (`tabIndex={-1}`) para que el lector anuncie cuántos trámites hay. «Limpiar búsqueda» vacía el campo y vuelve al estado inicial, con el foco en el campo.

**Lo que muestra.**
- **Tarjeta por trámite.**
  - h3 «{tipo} · Trámite {número}».
  - La línea «{compañía} · {proveedor} · aprobado el {fecha}». El coordinador no ve el proveedor, porque es el suyo.
  - Chip con el estado del trámite en la logística.
  - Tabla de documentos: Documento | Destino | Dónde está | Estado.
  - Acordeones: «Línea de tiempo» (§8), «Actas» y «Viajes». Los dos últimos solo si hay. El resumen de «Línea de tiempo» es el último hito con su fecha.
- **«Actas»**: Acta | Dónde | Estado | Fecha | [Ver acta] [PDF]. El PDF exige `logistica.actas.descargar`.
- **«Viajes»**: Tramo | Medio | Guía | Fecha | Estado. **Sin costo.**
- **«Todos los trámites aprobados»** es `TabTramites` tal cual. Solo pide sus datos al abrir el acordeón, así que el total aparece **después de abrirlo**: cerrado no lleva contador.
  - En cada fila se suma **«Historial»**, que busca esa placa arriba. Lo hace en memoria, sin la placa en la URL.
- **Compañía.** La búsqueda no aparece: el contrato la excluye (P-B5-5). «Historial» es la tabla, abierta, con la cabecera «Todos los trámites aprobados de su compañía, con su estado en la logística.».

**Lo que la pantalla necesita del contrato.** `HistorialPlacaDto` todavía no tiene campos: es la pregunta P-B5-1. Por trámite hacen falta:
- id, tipo, número FLIT, compañía, proveedor, fecha de aprobación y estado logístico;
- por documento: tipo, destino, ubicación y desde cuándo, y estado con días;
- sus actas: id, número, punto, estado y fecha;
- sus viajes: tramo, medio, guía, fecha y estado;
- la línea de tiempo, que puede venir dentro o cargarse al abrir el acordeón con `GET /tramites/:id/linea-tiempo`.

---

## 8. Línea de tiempo del trámite (D-B5-10)

### 8.1 Forma

```
 ● Recibido en FLIT   [Licencia]                       ← el más reciente: arriba, resaltado
   10 dic., 11:30 a. m.                                  (fondo --kit-hover y barra azul de 3 px a la izquierda)
   Lo confirmó Laura Demo con su sesión.
 │
 ○ En camino a FLIT con Andrés Demo   [Licencia]
   10 dic., 10:05 a. m.
   Lote de Concesionario Demo Norte: va a FLIT (ruta por FLIT).
 │
 ○ Lo gestiona el cliente   [Placa]
   9 dic., 3:20 p. m.
   Motivo: «El cliente la reclama en el organismo». Lo marcó Laura Demo.
 │
 ○ Entró a la logística   [Licencia y placa]
   9 dic., 2:00 p. m.
   Trámite aprobado.
```

- **Una sola línea por trámite**, del más reciente al más antiguo. Cada hito lleva un chip con el documento que toca: «Licencia», «Placa» o «Licencia y placa».
- Usa el mismo riel y los mismos puntos de `LineaTiempoDetalle.tsx`.
- `<ol aria-label="Línea de tiempo, del más reciente al más antiguo">`. Los puntos son `aria-hidden` y la fecha va en `<time>`.

### 8.2 Hitos y su texto

| Hito (diseño §7.5) | Título | Detalle |
|---|---|---|
| Entrada | Entró a la logística | «Trámite aprobado.» Si el tipo no trae placa, se suma: «Este tipo de trámite no incluye placa.» |
| Envío a OT | En la recogida {n} ({hora}) con {mensajero} | {proveedor} |
| No estaba | No estaba en {organismo} | «Lo marcó {mensajero}. Vuelve a «Pendientes» para la siguiente recogida.» |
| Exclusión | Lo gestiona el cliente (o el motivo que corresponda) | «Motivo: «{motivo}». Lo marcó {usuario}.» |
| Recogida | Recogida en {organismo} | «OT de la recogida {n}. Escaneada.» |
| Lote y destino | En camino a FLIT con {mensajero} · Va directo a {compañía} | «Lote de {compañía}: va a FLIT (ruta por FLIT).» |
| No llegó (B3U P4) | No llegó a FLIT | «Lo marcó {usuario} al recibir lo de {mensajero}.» |
| Tramo con medio y guía (sin costo) | Llega por correo a FLIT · Salió de FLIT por paquetería | «{organismo} está fuera de ruta.» · «{paquetería} · guía {n}. Queda en tránsito hasta confirmar la entrega.» |
| Recepción | Recibido en FLIT · Recibido en FLIT por correo | «Lo confirmó {usuario} con su sesión.» · «Llegó en el envío de {paquetería} (guía {n}). Lo confirmó {usuario}.» |
| Entrega | Entregado a {compañía} | «Acta {n} firmada.» Con paquetería: «La transportadora entregó. Lo confirmó {usuario} con su sesión.» |
| Cierre histórico | Cierre histórico | «Salió de los pendientes en la depuración inicial de la logística: el trámite se aprobó antes del {fecha P-B} y no tiene recorrido en FLITO.» |

Los nombres que aparecen aquí son de usuarios de FLIT y del proveedor, como hoy en el detalle. **Nunca del titular.**

---

## 9. Campana (D-B5-6, D-B5-8)

### 9.1 El botón

- `.icono-btn` del kit, de 44 × 44, con el glifo `campana`.
- Nombre accesible: «Avisos, 5 sin ver» o «Avisos, ninguno sin ver». Lleva `aria-haspopup="dialog"`, `aria-expanded` y `aria-controls`.
- **El contador** es el `.punto` del kit con `noVistos`, tope «99+». Es `aria-hidden`, porque el nombre ya dice el número. Con 0 no se pinta.
  - **Contraste.** El `.punto` del kit pinta blanco sobre `--kit-naranja` (#ff4e00, unos 3,3:1), **que no cumple**. Va con `--kit-naranja-boton` (#d44100) y `--kit-sobre-relleno` (#fff), unos 4,6:1: el par del botón «Cerrar sesión».
- **Quién la ve.** Quien tiene alguna de `logistica.recogida.ver`, `.operar`, `.asignar` o `logistica.ruta.ver`. La compañía no la ve.
  - Muestra **todos** los avisos del usuario, también `solicitud_retirada`, porque `GET /` trae la unión.
- **Aviso al lector de pantalla.** Una región `aria-live="polite"`, oculta a la vista, dice «Tiene un aviso nuevo» o «Tiene 3 avisos nuevos» **solo cuando `noVistos` sube** respecto al valor anterior. Nunca en la primera carga.

### 9.2 El panel

```
 Escritorio (1366): .menu-flotante.menu-avisos, ancho min(26rem, 100vw − 1rem), bajo la campana
┌────────────────────────────────────────────────────┐
│ Avisos                                    5 sin ver │
├────────────────────────────────────────────────────┤
│ (doble-check) • Se cerró la OT de Tránsito de Loma Verde  [visto]│
│        Se recogieron 7 documentos. Lo que va a      │
│        FLIT aparece en «En camino».                 │
│        hace 5 min · Ir a En camino                  │
├────────────────────────────────────────────────────┤
│ ( ! ) • Novedad en la ruta: Tránsito de Puerto…  [visto]│
│        El mensajero reportó una novedad. Resuélvala │
│        en «Hoy».                                     │
│        hace 40 min · Ir a Hoy                        │
├────────────────────────────────────────────────────┤
│ …  (hasta 6; si hay más: «Y 3 más en «Ver todos».») │
├────────────────────────────────────────────────────┤
│ Ver todos los avisos      [(doble-check) Marcar los 5 como vistos] │
└────────────────────────────────────────────────────┘

 Celular (375): la hoja fija del kit bajo la barra (left/right 8 px); el botón de visto y el pie, de 44 px
```

- **Cabecera.** h2 «Avisos» (`tabIndex={-1}`). A la derecha, «N sin ver» o «Todo visto».
- **Lista.** Los no vistos que trajo `GET /`, del más reciente al más antiguo. **Se muestran hasta 6** y, si hay más, «Y N más en «Ver todos».».
- **Pie.**
  - «Ver todos los avisos», un enlace que abre el panel lateral (§10).
  - «Marcar los N como vistos», un contorno pequeño con el ícono `doble-check`. Solo con lista. Manda **los ids que se están mostrando**, como pide el contrato.
- `role="dialog"`, `aria-modal="false"` y `aria-labelledby` apuntando al h2.

### 9.3 La fila

Sigue el patrón del kit `.menu-avisos`. Es un botón con el ícono del tipo en disco (`kico`) y un `span` en grid con:
- `strong`: el título. Si no se ha visto, lleva un punto azul, negrita y un «Sin ver:» solo para el lector;
- el cuerpo;
- `small`: «{cuándo} · Ir a {etapa}».

A la derecha va el **botón de visto**: `flitBtnIconoSm` con el ícono `check`, `aria-label="Marcar como visto: {título}"` y el `title` «Marcar como visto». Mide 32 px y en teléfono 44. En el panel lateral, un aviso ya visto muestra «Visto» en su lugar.

### 9.4 Comportamiento

- **Abrir y cerrar.** Abre y cierra con clic. Al abrir, el foco va al h2. Escape cierra y devuelve el foco a la campana; un clic fuera también cierra. No atrapa el foco: es un diálogo no modal.
- **Tocar un aviso.** Lo marca visto, cierra el panel y navega al destino de la tabla del §11.
- **Marcar visto es optimista.** La fila sale y el contador baja. Si el POST falla, la fila vuelve y sale el toast «No pudimos marcar el aviso como visto. Intente de nuevo.».
- **Refresco** de `GET /`, como mucho una vez cada 30 s:
  - al montar;
  - al volver el foco a la ventana o la pestaña (`visibilitychange`);
  - al navegar entre páginas;
  - cada 2 minutos mientras la pestaña está visible.
  - Si un refresco en segundo plano falla, el contador se queda con el último valor conocido. El error solo se muestra si el panel está abierto.

---

## 10. Panel «Avisos», los últimos 90 días (D-B5-7)

```
                                     ┌─ FlitModal lateral ───────────────────────────┐
                                     │ Últimos 90 días                             X │
                                     │ Avisos                                         │
                                     │ Lo que le avisamos, visto o no. Toque un aviso │
                                     │ para ir a su pantalla.                         │
                                     │ HOY                                            │
                                     │ (doble-check) • Se cerró la OT de Tránsito de Loma… [visto] │
                                     │ …                                              │
                                     │ AYER                                           │
                                     │ (firma)  Entrega firmada: Concesionario Demo Sur │
                                     │        …                              Visto    │
                                     │ ───────────────────────────────────────────── │
                                     │                [ Ver más ]                     │
                                     └───────────────────────────────────────────────┘
```

- **Contenido.**
  - Antetítulo «Últimos 90 días», título «Avisos» y la línea «Lo que le avisamos, visto o no. Toque un aviso para ir a su pantalla.».
  - Grupos por día con h3: «Hoy», «Ayer», «jueves 10 de diciembre», en hora de Bogotá.
  - Cada fila es la misma del §9.3.
- **Paginación.**
  - «Ver más» pide la página siguiente con `antes = siguiente`. Mientras carga dice «Cargando…».
  - Cuando `siguiente` es `null`: «No hay más avisos de los últimos 90 días.».
  - Si «Ver más» falla: la línea «No pudimos cargar más avisos.» con [Reintentar]. Lo ya cargado se queda.
- **Cerrar.** El panel cierra con X o Escape, y el foco vuelve a la campana.
- **En teléfono** ocupa el ancho completo, como el `FlitModal` lateral del kit.

---

## 11. Copy de los 10 tipos de aviso

Cada aviso tiene una frase de **qué pasó** (título) y una de **qué sigue** (cuerpo). Las partes opcionales se caen solas si el aviso no las trae. Singular y plural se resuelven por la cantidad: «1 documento» y «7 documentos».

| Tipo | Quién lo recibe (`DESTINATARIOS_AVISO_LOGISTICA`) | Título | Cuerpo | Lleva a | Push |
|---|---|---|---|---|---|
| `ot_asignada` | Solo el mensajero de la OT | «Nueva parada: {organismo}». Sin organismo: «Tiene una parada nueva» | «Recoja {n} documentos. Ábrala en «Mi ruta».» | Mi ruta | **Sí** (§12.4) |
| `entrega_programada` | Solo el mensajero de la entrega | «Entrega por recoger en FLIT» | «{compañía}: {n} documentos. Recójalos en FLIT; la entrega está en «Mi ruta».» | Mi ruta | **Sí** (§12.4) |
| `ot_cerrada` | Operaciones y el líder (`asignar`). Si el líder tiene enlace, solo cuando la OT es de su proveedor | «Se cerró la OT de {organismo}» | «Se recogieron {n} documentos. Lo que va a FLIT aparece en «En camino».» | En camino | No |
| `novedad_recogida` | Igual que `ot_cerrada` | «Novedad en la ruta: {organismo}» | «El mensajero reportó una novedad. Resuélvala en «Hoy».» Con varias: «…reportó {n} novedades. Resuélvalas en «Hoy».» | Hoy | No |
| `llegada_flit` | Operaciones y el proveedor del evento (`ver` con enlace al proveedor) | «Llegaron {n} documentos a FLIT» | «Vienen de {organismo}. Ya están en «En FLIT», listos para programar su entrega.» | En FLIT | No |
| `entregado` | Operaciones | «Entrega firmada: {compañía}» | «Se entregaron {n} documentos. El acta firmada queda en «Entregas», en «Cerradas».» | Entregas, con «Cerradas» elegido | No |
| `alerta_sin_recoger` | Los del cron (B5L, P-B5-4) | «{n} documentos tienen alerta por días sin recoger». Si es por compañía, empieza con «{compañía}: » | «Véalos en «Hoy» con el filtro «Con alerta».» | Hoy | No |
| `alerta_ot_abierta` | Los del cron | «{n} OT de días anteriores siguen abiertas». Con una: «1 OT de un día anterior sigue abierta» | «Revíselas en «Hoy» y hable con los mensajeros.» Con una: «Revísela en «Hoy» y hable con el mensajero.» | Hoy | No |
| `alerta_en_flit` | Los del cron | «{n} documentos tienen alerta por días en FLIT». Si es por compañía, empieza con «{compañía}: » | «Programe su entrega en «En FLIT».» | En FLIT | No |
| `solicitud_retirada` (existente) | Quien solicitó el SOAT o el impuesto | «Se retiró 1 SOAT que usted solicitó». Con impuesto: «…1 impuesto…» | «Su trámite se anuló en FLIT y salió de la cola. No tiene que hacer nada más.» Si se revocó: «se revocó» | La cola de SOAT (`/flito/soat`) o de impuestos (`/flito/impuestos`) | No |

**Reglas del texto.**
- Sin cantidad, la frase se dice sin número: «Se cerró una OT», «Llegaron documentos a FLIT».
- **Qué cuenta `cantidad` en cada tipo es la pregunta P-B5-3.** El copy supone documentos, salvo en `alerta_ot_abierta`, que cuenta OT.
- La campana trata de usted a todos, también en `solicitud_retirada`. El aviso de página de SOAT e Impuestos (`AvisosUsuario.tsx`) conserva su texto y su voz de hoy.
- El destino del aviso sale de `RUTA_AVISO_LOGISTICA`, que hoy manda a `/flito/logistica` los tipos sin push. La propuesta es que apunte a la etapa (P-B5-6).
- **Si B3U P13 se resuelve con A (anular la programación), hace falta un tipo nuevo**, por ejemplo `entrega_anulada`:
  - para el mensajero de la entrega, con push;
  - campana: «Se anuló una entrega de su ruta» / «Ya no tiene que recoger en FLIT los {n} documentos de {compañía}.»;
  - push: «Se anuló una entrega de su ruta» / «Ya no tiene que recoger {n} documentos en FLIT.».

---

## 12. «Activar avisos» en «Mi ruta» (D-B5-11)

### 12.1 Dónde

```
┌───────────────────────────────────────┐
│ ≡ flit  [lupa] (tema) [campana 2] (AD) │
└───────────────────────────────────────┘
┌───────────────────────────────────────┐
│ Inicio › Mi ruta                       │
│ Mi ruta                                │
│ Recoja los documentos de cada parada y │
│ entréguelos firmados.                  │
│ [        Mis recogidas  >          ]   │
└───────────────────────────────────────┘
  (Cambios que no se guardaron · N: bloque 2, Q3, si hay)
┌───────────────────────────────────────┐
│ (celular)  Reciba sus paradas en el    │
│            celular                     │
│ Le avisamos cuando le asignen una      │
│ parada o una entrega, aunque no tenga  │
│ FLITO abierto. El aviso solo dice      │
│ dónde recoger y cuántos documentos     │
│ son: nunca placas ni datos de personas.│
│ [          Activar avisos          ]   │  ← primaria, 48 px
│ [             Ahora no             ]   │  ← contorno, 48 px
└───────────────────────────────────────┘
  Para recoger · 2
  …
  Entregas · 1
  …
 ─────────────────────────────────────────
  (campana) Avisos activos en este celular · Desactivar
```

Sigue las reglas del mensajero del bloque 2: botones de 48 px o más, texto de 16 px o más, usted y una sola primaria en la pantalla, que es «Activar avisos».

### 12.2 Cómo decide el estado (al montar «Mi ruta»)

1. **`GET /push/clave-publica`.** Con `clave: null` (push apagado en el ambiente) no se pinta nada: ni tarjeta ni línea.
2. **Sin `serviceWorker`, `PushManager` o `Notification`:**
   - iPhone o iPad abierto en Safari, sin instalar: con iOS 16.4 o superior, **«iphone»** (la guía para instalar); con una versión anterior, **«ios-viejo»**;
   - cualquier otro: **«no-soportado»**.
3. **`Notification.permission === 'denied'`** → **«denegado»**.
4. **`granted` y con suscripción** (`pushManager.getSubscription()`) → **«activo»**, solo la línea. Se resincroniza en silencio, salvo que este usuario la haya desactivado.
5. **`default`** → **«listo»**, la tarjeta. Si este usuario pulsó «Ahora no» en este celular, **«pospuesto»**, solo la línea.

- **Sin señal** (`navigator.onLine === false`): la variante **«sin-señal»** de la tarjeta.
- **Lo que recuerda el celular.** Guarda en el almacenamiento local `flito-push:<idUsuario>` con `activo`, `pospuesto` o `desactivado`. Es un id opaco, sin PII. Sirve para que la resincronización del inicio de sesión no deshaga un «Desactivar», y para que un segundo mensajero en el mismo celular decida por sí mismo.
- **«Activar avisos»**, dentro del clic:
  1. `Notification.requestPermission()`;
  2. `pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })`;
  3. `POST /push/suscripciones`.
  - Si el permiso se concede: **«activo»**. Si se niega: **«denegado»**. Si el usuario cierra el cuadro sin elegir, vuelve a **«listo»** sin mensaje. Cualquier otro fallo: **«error»**.
- **«Desactivar»**: `subscription.unsubscribe()` y `POST /push/suscripciones/baja`.
  - Bien: toast «Avisos desactivados en este celular.».
  - Si falla: toast «No pudimos desactivar los avisos. Intente de nuevo.» y la línea sigue en «activos».
- **«Activar avisos» desde la línea** hace lo mismo que el botón de la tarjeta. Mientras tanto, la línea dice «Activando… Acepte el permiso que le pide el celular.».

### 12.3 Estados y copy

| Estado | Título | Cuerpo | Acciones |
|---|---|---|---|
| listo | Reciba sus paradas en el celular | Le avisamos cuando le asignen una parada o una entrega, aunque no tenga FLITO abierto. El aviso solo dice dónde recoger y cuántos documentos son: nunca placas ni datos de personas. | [Activar avisos] [Ahora no] |
| activando | (igual) | (igual) + «Acepte el permiso que le pide el celular.» (`role="status"`) | [Activando…], ocupado. «Ahora no» se oculta |
| sin-señal | (igual) | (igual) + «Necesita señal para activar los avisos.» | [Activar avisos] deshabilitado · [Ahora no] |
| error | No pudimos activar los avisos | Revise la señal e inténtelo de nuevo. Su ruta sigue funcionando igual. | [Reintentar] [Ahora no] |
| iphone | Reciba sus paradas en el iPhone | En iPhone, los avisos llegan solo si abre FLITO desde su ícono en la pantalla de inicio: 1. Toque Compartir (el cuadro con la flecha hacia arriba), en la barra de Safari. 2. Elija «Agregar a pantalla de inicio» y toque «Agregar». 3. Abra FLITO desde ese ícono y toque «Activar avisos». | [Ahora no] |
| ios-viejo | Su iPhone necesita una actualización para recibir avisos | Los avisos funcionan desde iOS 16.4. Actualícelo en Ajustes › General › Actualización de software. Mientras tanto, revise «Mi ruta» al empezar el día. | [Entendido]: no vuelve a salir |
| no-soportado | Este navegador no puede mostrar avisos | Para recibir sus paradas en el celular, abra FLITO en Chrome o instálelo en su celular. Mientras tanto, revise «Mi ruta» al empezar el día. | [Entendido]: no vuelve a salir |
| denegado | Los avisos están bloqueados en este celular | El celular ya no vuelve a preguntar. Para recibirlos, permítalos usted, con los pasos de su celular (abajo). | [Ya los permití] [Ahora no]. Si siguen bloqueados: «Siguen bloqueados. Revise los pasos e inténtelo de nuevo.» |
| activo | (sin tarjeta) | Toast «Avisos activados en este celular.» y la línea «Avisos activos en este celular · Desactivar» | Desactivar |
| pospuesto | (sin tarjeta) | La línea «Avisos apagados en este celular · Activar avisos» | Activar avisos |
| push apagado | (nada) | (nada) | (nada) |

**Pasos del estado «denegado».** Se muestran solo los del celular en uso:
- **Android, FLITO instalado:**
  1. Mantenga presionado el ícono de FLITO y toque «Información de la aplicación».
  2. Entre a «Notificaciones» y actívelas.
  3. Vuelva aquí y toque «Ya los permití».
- **Android, en Chrome sin instalar:**
  1. Toque el candado junto a la dirección.
  2. Entre a «Permisos» › «Notificaciones» y elija «Permitir».
  3. Vuelva aquí y toque «Ya los permití».
- **iPhone:**
  1. Abra Ajustes › Notificaciones › FLITO.
  2. Active «Permitir notificaciones».
  3. Vuelva aquí y toque «Ya los permití».
- «Ya los permití» vuelve a leer el permiso. Además se vuelve a leer solo cuando la página recupera el foco (`visibilitychange`).

**Foco.**
- Al cerrar la tarjeta, con «Ahora no», «Entendido» o tras activar, el foco va al h2 «Para recoger» (`tabIndex={-1}`).
- Los pasos son una `<ol>`.

### 12.4 La notificación push (`sw.js`)

| Tipo | Título | Cuerpo |
|---|---|---|
| `ot_asignada` | Nueva parada en su ruta | «{organismo}: {n} documentos por recoger.» Sin alias: «Tiene {n} documentos por recoger.» Sin cantidad: «Ábrala en Mi ruta.» |
| `entrega_programada` | Nueva entrega en su ruta | «Recoja {n} documentos en FLIT para entregar.» Sin cantidad: «Recoja los documentos en FLIT. Ábrala en Mi ruta.» |

- Ícono `/pwa-192.png`.
- `tag` del payload: un aviso nuevo de la misma OT o entrega **reemplaza** al anterior, no se apila.
- `notificationclick` abre `ruta` (`/flito/ruta`), solo si es una ruta interna permitida (§9.5).
- Nunca lleva la compañía.

---

## 13. Los cuatro estados y los caminos tristes

| Vista | Cargando | Error (nunca el error crudo) | Vacío | Lleno |
|---|---|---|---|---|
| Tira de etapas | Las etapas cargan cada una lo suyo | 403 en una etapa: sale de la tira y queda el aviso de página «Ya no tiene acceso a «Entregas».» / «Se la quitamos de la barra. Vuelva a iniciar sesión si cree que es un error.» | — | — |
| «Hoy» y la bandeja de licencias pendientes | Bloque 1 y `BandejaLtPendientes`, sin cambios | Igual | Igual | Igual |
| «En camino › Recogido, sin viaje» | Dentro del esqueleto de la etapa | En la sección: «No pudimos cargar lo recogido sin viaje.» + [Reintentar], sin tapar el resto de la etapa | La sección no se pinta | Tarjetas por compañía |
| «Entregas» | Esqueleto de dos tarjetas, `role="status"` «Cargando las entregas…» | `ErrorVista` «No pudimos cargar las entregas. Revise la conexión e intente de nuevo.» + Reintentar | En curso: `Vacio` «No hay entregas en curso.» / «Cuando programe una entrega en «En FLIT», o un mensajero cierre una OT con destino al cliente, aparece aquí.» + [Ver cerradas]. Cerradas: «No hay entregas cerradas en los últimos 30 días.» / «Para algo más antiguo, busque la placa en «Historial».» | Tablas |
| «Historial», búsqueda | Botón «Buscando…» y esqueleto de dos tarjetas, `role="status"` «Buscando la placa…» | `ErrorVista` «No pudimos buscar la placa. Revise la conexión e intente de nuevo.» + Reintentar, que repite la misma búsqueda | `Vacio` (`historial-placa`) «No encontramos trámites de {placa} en la logística.» / Operaciones: «Revise la placa. Aquí aparecen los trámites aprobados de compañías con logística.» Coordinador: «…de las compañías de su operación.» + [Limpiar búsqueda] | Tarjetas por trámite |
| «Historial», campo | — | Vacío: «Escriba la placa del vehículo.» · 400 por formato: «Revise la placa: use solo letras y números.» (P-B5-2) · 429: aviso en línea «Hizo muchas búsquedas seguidas. Espere un minuto e intente de nuevo.» (P-B5-2) | — | — |
| «Todos los trámites aprobados» | Los de `TabTramites` | Igual | Igual | Igual |
| Línea de tiempo, si carga aparte | «Cargando la línea de tiempo…» dentro del acordeón | «No pudimos cargar la línea de tiempo.» + Reintentar, dentro del acordeón | «Todavía no tiene movimientos en la logística.» | Hitos |
| Campana, panel | Esqueleto de tres filas, `role="status"` «Cargando avisos…». Solo si no hay datos todavía | «No pudimos cargar sus avisos.» / «Revise la conexión e intente de nuevo.» + [Reintentar]. El contador conserva el último valor | «No tiene avisos sin ver.» + detalle por rol + «Ver todos los avisos». Operaciones: «Aquí le avisamos cuando se cierre una OT, llegue algo a FLIT, se firme una entrega o algo pase de su plazo.» Coordinador: «Aquí le avisamos lo de su proveedor: OT cerradas, novedades de la ruta y llegadas a FLIT.» Mensajero: «Aquí le avisamos cuando le asignen una parada o una entrega.» | Filas |
| Marcar visto | — | La fila vuelve y sale el toast «No pudimos marcar el aviso como visto. Intente de nuevo.» | — | — |
| Panel «Avisos» | Esqueleto, `role="status"` «Cargando sus avisos…» | `ErrorVista` «No pudimos cargar sus avisos. Revise la conexión e intente de nuevo.» | `Vacio` (`campana`) «No tiene avisos de los últimos 90 días.» / «Aquí quedan los avisos de sus recogidas, llegadas a FLIT y entregas, vistos o no.» El mensajero: «…de las paradas y entregas que le asignen.» | Grupos por día · «Ver más» · fin |
| «Activar avisos» | «Activando…» | Estado «error» (§12.3) | — | Línea «activos» |

**Conexión lenta.** Los esqueletos y los botones ocupados se quedan mientras dura la petición. Al vencer el tiempo del cliente (`lib/api.ts`, 90 s) se pasa al estado de error de la vista, nunca a un vacío falso. Ninguna vista muestra «vacío» antes de recibir la respuesta.

---

## 14. Componentes y sus estados

| Componente | Dónde | Estados |
|---|---|---|
| `Pestanas`, modo enlace, con el delta `end?` | Tira de etapas | Normal, hover sutil, activa (azul, 3 px), foco visible; se desliza en teléfono con la pista de desborde del kit |
| `PageHeaderCard` | Cabecera | — |
| `MenuConfiguracion` (nuevo; `.menu-flotante.menu-usuario` en un portal, como `MenuFila`) | Cabecera | Cerrado, abierto, hover y foco por entrada; Escape o clic fuera lo cierran |
| `FlitCard` + h2 + una línea | Cabecera de cada etapa y de cada sub-vista | — |
| `KpiCard` con botón | «Hoy» | — |
| `FlitAcordeon` (nivel 2) | Secciones plegables | Cerrado, abierto, con cantidad, con resumen |
| `FiltroSegmentado` | «Entregas» | «En curso (N)» o «Cerradas · últimos 30 días» |
| `FlitTable`, `FlitTh`, `FlitTr` | Tablas | Hover de fila; en teléfono, filas apiladas con su etiqueta |
| `StatusChip` | Estados | Tonos del kit |
| `MenuFila` | ⋮ de las filas de «Entregas» | Entrada de peligro «Anular el viaje» |
| `GradientButton` | «Buscar», «Activar avisos» | Normal, hover, foco, ocupado («Buscando…», «Activando…»), deshabilitado |
| `flitBtnSecondarySm`, `flitBtnIconoSm` | Acciones de fila, «Marcar como visto» | Normal, hover, foco |
| `Vacio`, `ErrorVista` (`Cargador`) | Estados | — |
| `InlineAlert` | «Ya no tiene acceso» | `danger` |
| `Placa` | «Historial» | — |
| `FlitModal lateral` | Panel «Avisos» (`BitacoraAvisos.tsx`) | Cargando, error, vacío, lleno, cargando más, error al cargar más, fin |
| `CampanaAvisos` (nuevo; CSS del kit `.icono-btn`, `.punto`, `.menu-flotante.menu-avisos`) | Barra superior | Sin contador, con contador, «99+», abierto, cargando, error, vacío |
| `FilaAviso` (nuevo) | Campana y panel lateral | Sin ver, visto, hover, foco |
| `ActivarAvisos` (nuevo, `components/flito/ruta/`) | «Mi ruta» | Los 11 estados del §12.3 |
| `LineaTiempo` (delta de `LineaTiempoDetalle`) | «Historial» y detalle del trámite | Con hitos, cargando, error, vacío |
| `toastOk`, `toastError` | Confirmaciones | Cerrables, con copy pulido |

---

## 15. Tokens

- **Ningún token ni color nuevo.**
- El contador de la campana usa `--kit-naranja-boton` y `--kit-sobre-relleno`, no `--kit-naranja` (§9.1).
- El hito reciente usa `--kit-hover` de fondo y `--kit-azul` en la barra izquierda. El riel usa `--color-border`.
- Los errores de campo usan `--flit-danger-ink`, que es `--kit-rojo-texto`.
- Tinta: `--color-text-primary`, `-secondary` y `-tertiary`. Los títulos de las tarjetas del mensajero van en `--color-heading`, como en el bloque 2.
- Espaciado: `space-y-4` entre bloques de la página, como hoy. «Mi ruta» usa `space-y-5`, como el bloque 2.
- Tipografía del kit (Poppins). En «Mi ruta», 16 px o más.

## 16. Responsive

- **Consola.**
  - La cabecera se apila por debajo de `md` y «Configuración» ocupa el ancho en teléfono: es el comportamiento del kit.
  - La tira se desliza y la etapa activa entra a la vista.
  - Las tablas siguen el comportamiento de `FlitTable`: en teléfono cada fila se apila como tarjeta, con la etiqueta de cada columna (se ve en `historial-resultado-375-claro.png`). Si `TabActas` cambia hoy a lista por debajo de `lg` (`useDesdeLg()`), «Entregas» conserva ese comportamiento en sus tablas de actas.
- **«Historial».**
  - El formulario envuelve (`flex-wrap`) y «Buscar» ocupa el ancho por debajo de `sm`.
  - Las tarjetas por trámite se apilan, y la tabla de documentos pasa a filas apiladas, como todo `FlitTable`.
- **Campana.** En teléfono el panel es la hoja fija del kit bajo la barra. Sus botones de visto y del pie miden 44 px.
- **Panel «Avisos».** En teléfono ocupa el ancho completo.
- **«Mi ruta».** Columna `max-w-md`, como el bloque 2.

## 17. Accesibilidad

- **Orden de foco en la consola:**
  1. Barra superior: buscar, tema, campana y usuario.
  2. «Configuración».
  3. Tira de etapas.
  4. Cabecera de la etapa y su contenido.
  - En «Historial»: Placa → Buscar → resultado (h2 con foco tras buscar) → «Limpiar búsqueda» → cada tarjeta (acordeones, acciones) → «Todos los trámites aprobados».
- **Roles y nombres:**
  - la tira es `<nav aria-label="Etapas de Logística">`, con `aria-current="page"` en la activa;
  - el menú, `role="menu"` y `menuitem`;
  - la búsqueda, `<form role="search">`;
  - el panel de la campana, `role="dialog"` no modal;
  - el panel «Avisos» es el diálogo del kit;
  - los estados de carga, `role="status"` con `aria-busy`;
  - los errores de campo, `role="alert"`.
- **Textos alternativos.** Todos los íconos son decorativos (`aria-hidden`): el texto los acompaña siempre. El botón de visto lleva `aria-label` con el título del aviso. El ícono de la notificación push no lleva texto alternativo: es del sistema.
- **No solo color:**
  - el aviso sin ver lleva punto, negrita y «Sin ver:» para el lector;
  - el hito reciente va primero y en negrita, además del fondo;
  - los chips llevan texto.
- **Contraste.** El contador de la campana se corrige a unos 4,6:1. Lo demás usa pares del kit ya revisados. El azul de marca se usa solo en pares de `scripts/contraste-waivers.json` (ADR-0050).
- **Tema oscuro.** Todo va con tokens. Se capturó cada vista principal en oscuro (§22).
- **Foco visible** en todo control (`flit-focus` del kit). Hover sutil en filas, entradas de menú y avisos.

---

## 18. Decisiones de UX con alternativas

**Cerradas por el equipo el 2026-12-13, por delegación de David: las once quedan con la recomendada (A).** En tres de ellas la otra sesión (S2) prefería otra opción, y se eligió A por estas razones:
- **D-B5-2:** lo recogido sin viaje ya salió del organismo, así que es «en camino». Con el bloque 2 casi siempre estará vacío.
- **D-B5-3:** a «Historial» se viene a buscar una placa, y la tabla plegada no se paga en cada visita.
- **D-B5-4:** sin el listado de cerradas en «Entregas» no hay cómo descargar el acta firmada de ayer sin saber la placa.

La tabla conserva las alternativas como registro.

| # | Decisión | Recomendada | Alternativas | Por qué / contra |
|---|---|---|---|---|
| D-B5-1 | Mapa de la consola | **A.** Cinco etapas (Hoy · En camino · En FLIT · Entregas · Historial) y el menú «Configuración», con las licencias pendientes como tarjeta de «Hoy» | **B.** Mantener las pestañas sueltas (once en Operaciones). **C.** Etapas con sub-pestañas dentro (Entregas › Viajes, Actas) | A sigue el camino del documento y cabe a 1366 sin cortar. Contra: cambia la memoria de dónde estaba cada cosa, y por eso la tabla del §4.1 va a la ayuda. B corta la última pestaña ya con diez. C duplica la navegación |
| D-B5-2 | «Viajes» (recogido sin viaje) | **A.** Primera sección de «En camino», solo cuando hay algo | **B.** Al final de «Hoy» (S2). **C.** Aviso con contador en «Hoy» que abre su bandeja | Físicamente ya salió del organismo y espera un viaje: es «en camino». Con el bloque 2 casi siempre estará vacío, y por eso solo aparece con algo. Contra: quien lo buscaba en «Hoy» tiene que aprenderlo |
| D-B5-3 | «Historial» | **A.** La búsqueda por placa arriba y «Todos los trámites aprobados» plegado debajo; el POST de la tabla solo sale al abrirla | **B.** La tabla abierta por defecto y la búsqueda en el cuerpo (S2) | La pregunta que trae la gente a «Historial» es por una placa. A no paga la carga de la tabla en cada visita. Contra: un clic más para quien usaba la tabla. La compañía ve la tabla abierta igual |
| D-B5-4 | Actas cerradas | **A.** En «Entregas», con el selector «En curso / Cerradas · últimos 30 días», y en el historial de cada placa | **B.** Solo en «Historial», por placa (S2) | B pierde el listado de cerradas: descargar el acta firmada de ayer sin saber la placa. Contra de A: dos lugares para un acta cerrada |
| D-B5-5 | Dónde vive la configuración | **A.** Botón «Configuración» con menú en la cabecera | **B.** Sexta pestaña «Configuración». **C.** Página aparte con su PageSlug | Se usa de vez en cuando: no compite con el trabajo diario. B es una pestaña que no es etapa. C pide permisos y navegación nuevos |
| D-B5-6 | Dónde vive la campana | **A.** En la barra superior de todo FLITO, para quien tiene funciones de logística; muestra todos sus avisos, también los retiros de SOAT | **B.** Solo en las cabeceras de Logística y «Mi ruta». **C.** Para todo usuario de FLITO | A avisa donde esté el usuario y el patrón ya está en el kit. B obliga a entrar a Logística para enterarse. C pone una campana casi siempre vacía a quien solo pide SOAT |
| D-B5-7 | Bitácora de 90 días | **A.** Panel lateral desde la campana, sin ruta | **B.** Página `/flito/avisos` con su PageSlug | Es una consulta corta que vuelve a donde estaba. B suma PageSlug y permisos, y convive con la página «FLITO — Bitácora» |
| D-B5-8 | Marcar como visto | **A.** Explícito: botón por aviso y «Marcar los N como vistos»; abrir un aviso también lo marca | **B.** Abrir el panel marca todo lo mostrado | Con A el contador significa «lo que no he atendido». Con B se pierde un aviso que solo se vio de reojo. El contrato admite las dos, porque son los ids mostrados |
| D-B5-9 | Contadores en la tira | **A.** Sin contadores | **B.** Contadores de trabajo por etapa (`Pestana.cuenta` ya existe) | B pide cuatro cargas al entrar o un endpoint de resumen que no está en el contrato (P-B5-7). La campana y la KPI de «Hoy» ya dicen lo urgente |
| D-B5-10 | Línea de tiempo | **A.** Una sola línea, con el documento en cada hito | **B.** Una línea por documento, con un selector | La licencia y la placa comparten casi todos los hitos: A no los repite. Contra: con muchos hitos de un solo documento se lee más larga |
| D-B5-11 | «Activar avisos» | **A.** Tarjeta arriba de «Mi ruta» hasta que se active o se pulse «Ahora no»; después, una línea al final | **B.** Solo la línea al final | Sin la tarjeta casi nadie lo activa, y entonces el push no sirve. Contra: ocupa espacio arriba la primera vez |

---

## 19. Preguntas abiertas (contrato y producto: no se inventaron)

- **P-B5-1. Campos de `HistorialPlacaDto`.** El §7.5 dice lo que necesita la pantalla. ¿La línea de tiempo viene dentro de la respuesta o se carga al abrir el acordeón (`GET /tramites/:id/linea-tiempo`)? La recomendación es al abrir: la respuesta pesa menos y la primera tarjeta la pide de inmediato.
- **P-B5-2. Formato de la placa en `historial/buscar`.**
  - Normalización: mayúsculas y sin espacios ni guion, ¿en el cliente, en el servidor o en los dos?
  - ¿Se aceptan las placas de moto (ABC12D) y las especiales?
  - ¿Qué código y qué texto devuelven el 400 y el 429, y cuál es la ventana del limitador? El copy del §13 es una propuesta.
- **P-B5-3. Qué llena cada tipo de aviso** (`organismoNombre`, `companiaNombre`, `cantidad`) y qué cuenta `cantidad` en cada uno: documentos, OT o novedades.
- **P-B5-4. Alertas del cron (B5L).**
  - ¿Quién las recibe? Operaciones, el líder del proveedor, o los dos.
  - ¿Agregadas por día o por compañía? Las claves `alerta_sin_recoger:<AAAA-MM-DD>` y `…:<companiaId>:<AAAA-MM-DD>` admiten las dos. Cambia si el título lleva «{compañía}: ».
- **P-B5-5. ¿La compañía ve la búsqueda por placa?** Hoy el contrato no se lo permite (`soloSinEnlaceOProveedor`), así que la maqueta le muestra solo la tabla.
- **P-B5-6. `RUTA_AVISO_LOGISTICA`.** ¿Se actualiza en `shared-types` para que cada tipo apunte a su etapa (`/flito/logistica/en-camino`…), o la UI traduce el tipo a la etapa? La recomendación es el contrato, una sola fuente. El push no cambia: sus dos tipos ya van a `/flito/ruta`.
- **P-B5-7. Contadores por etapa.** Solo si David elige D-B5-9 B: hace falta un endpoint de resumen. ¿Lo hay o se agrega?

---

## 20. Lo que depende de los bloques 2, 3 y 4

**Resuelto el 2026-12-13** (decisiones del equipo, por delegación de David):
- **Bloque 2.** «Mi ruta» queda en usted y con «licencia», y su sección persistente de conflictos va arriba, con la tarjeta de avisos justo debajo. La ruta guardada en el celular se borra al cerrar sesión, y la baja del push va en ese mismo punto (F8). Las novedades y el avance por OT viven en «Hoy», así que `novedad_recogida` lleva a «Hoy».
- **B3U** (todas con A):
  - D4: «Firmar llegada» va a «En camino».
  - D9 y P8: lo programado se ve en «Entregas › Por despachar».
  - P7: «La transportadora entregó» va en «Entregas › En ruta».
  - P4: el hito «No llegó a FLIT».
  - P14: el coordinador **no** despacha.
  - **P13 = A**: anular la programación avisa al mensajero (campana y push). El tipo `entrega_anulada` lo añade **N2** (S2) con su migración del CHECK de `flito_avisos_usuario` y su emisor. B5U pone su copy del §11 cuando N2 esté en `develop`; mientras tanto, la campana muestra un tipo desconocido con un texto genérico.
- **B4.** D2: las direcciones pasan a «Configuración › Direcciones de entrega».

| Pieza | Pregunta o decisión pendiente | Qué cambia aquí |
|---|---|---|
| Bloque 2 · Q12 | Usted y «licencia» en «Mi ruta» | El copy de «Activar avisos» ya está en usted. Si David elige tú, se reescribe el §12.3 |
| Bloque 2 · Q3 | «Cambios que no se guardaron» va arriba | La tarjeta de avisos va justo debajo. Si esa sección se mueve, la tarjeta queda bajo la cabecera |
| Bloque 2 · Q11 | Borrar la ruta del celular al cerrar sesión | La baja del push va en el mismo punto del cierre de sesión (F8) |
| Bloque 2 · Q13 y Q14 | Novedades y avance de las OT en «Hoy» | `novedad_recogida` lleva a «Hoy». Si la novedad vive en otro lado, cambia el destino |
| B3U · D5 | Dónde caben las pestañas nuevas | Lo resuelve D-B5-1 |
| B3U · D4 | «Firmar llegada» pasa a «En camino» | «Entregas» no la lleva |
| B3U · D9 y P8 | Lo programado vive en «Entregas › Por despachar» | Así se dibujó |
| B3U · P7 | «La transportadora entregó» | Va en «Entregas › En ruta» |
| B3U · P13 | Anular la programación | Con A hace falta el tipo `entrega_anulada` (copy en el §11) y un cambio de contrato |
| B3U · P4 | «No llegó» en la línea de tiempo | El hito «No llegó a FLIT» del §8.2 |
| B3U · P14 | ¿El coordinador despacha? | La maqueta supone que no. Si sí, ve «Despachar» en «Por despachar» |
| B4 · D2 | Direcciones, temporal en la consola | Pasa a «Configuración › Direcciones de entrega» |

---

## 21. Para `jiwoon`: archivos y notas

**Archivos.** Los del §9.5 del diseño, con estos ajustes de UI:
- **`components/flit/FlitTopbar.tsx`**: se suma la campana entre el tema y el usuario.
- **`components/flit/CampanaAvisos.tsx`** (nuevo): el botón, el panel y `FilaAviso`.
- **`components/flit/BitacoraAvisos.tsx`**: el panel lateral «Avisos».
- **`AvisosUsuario.tsx`**: el §9.5 le suma los tipos nuevos y «Ver todos». En esta propuesta **queda como aviso de página de SOAT e Impuestos**, sin cambios de forma; la campana comparte con él `avisosApi` y la función de copy.
- **`App.tsx`**: `/flito/logistica/*`.
- **`components/flit/Pestanas.tsx`**: `end?` opcional.
- **`FlitoLogistica.tsx`** (412 líneas): se reparte en `consolaLogistica.tsx` (mapa de etapas, §9.5), una carpeta por etapa nueva y el menú «Configuración». Ningún archivo pasa de 800 líneas.
- **La ayuda**: los dos `.md` del §9.5, con la tabla del §4.1 (dónde quedó cada pestaña) y el §12.

**Trampas del kit que la maqueta destapó:**
1. **`.menu-flotante button`** pinta entradas de menú: flex, 40 px de alto, ancho completo y sin radio. Además, `.menu-flotante li + li > button` pone un separador. Las filas de avisos usan la estructura del kit `.menu-avisos` (`kico` + `span` en grid + `strong` + `small`). El botón de visto y los del pie reponen su forma.
2. **`.page-header` recorta lo que sobresale.** Por eso el menú «Configuración» va en un portal con `position: fixed`, como `MenuFila`.
3. **`.punto`** no cumple contraste: corregirlo en el kit si no se usa en otro lado, o con un modificador.
4. **`NavLink end`** en `Pestanas`: sin `end: false`, «Hoy» se desmarca en su sub-vista.
5. **En teléfono la etapa activa queda fuera** de la tira deslizable si no se desplaza a la vista.
6. **Ids con espacios** (los grupos por día) rompen `aria-labelledby`: se normalizan.

**E2E** (§9.5): `flito-logistica-consola-etapas.spec.ts` (etapas por rol, sub-vistas, 403, historial con sus cuatro estados) y `flito-avisos-push.spec.ts` (campana, marcar visto, panel, suscripción). La entrega real del push se prueba en DEV con un celular.

---

## 22. Maqueta: vistas y capturas

**Cómo verla**, desde la raíz del repo:
1. Levantarla con `npx vite --config docs/ux/maquetas/epica-15021-consola-avisos/vite.config.mts --port 5195 --strictPort`.
2. Abrir `http://localhost:5195/?vista=<vista>&rol=<rol>&tema=oscuro`. `rol` puede ser `operaciones` (por defecto), `coordinador`, `compania` o `mensajero`; las vistas `ruta-*` ya usan el mensajero.
3. Para el humo y las capturas: `node docs/ux/maquetas/epica-15021-consola-avisos/capturar.mjs [prefijo]`. Sale con 1 si una vista falla o hay errores de consola. **La última corrida dio 64 vistas y 0 fallos.**

**Vistas:**
- **Consola:** `hoy` · `hoy-lt` · `en-camino` · `en-flit` · `entregas` · `entregas-cerradas` · `entregas-cargando` · `entregas-error` · `entregas-vacio` · `historial` · `historial-resultado` · `historial-tramites` · `historial-cargando` · `historial-error` · `historial-vacio` · `historial-invalida` · `config-menu` · `config-parametros` · `perdida`
- **Campana y panel:** `campana` · `campana-cargando` · `campana-error` · `campana-vacia` · `bitacora` · `bitacora-cargando` · `bitacora-error` · `bitacora-vacia` · `bitacora-fin`
- **Mensajero (375):** `ruta-activar` · `ruta-activando` · `ruta-iphone` · `ruta-ios-viejo` · `ruta-no-soportado` · `ruta-denegado` · `ruta-error` · `ruta-sin-senal` · `ruta-activo` · `ruta-pospuesto` · `ruta-campana` · `ruta-push`

**Capturas**, en `docs/ux/maquetas/epica-15021-consola-avisos/capturas/`, con el nombre `<vista>[-<rol>]-<ancho>-<tema>.png`:
- **todas las vistas de consola, campana y panel** a 1366 en claro;
- **las principales** también a 375 en claro y a 1366 en oscuro: `hoy`, `en-camino`, `entregas`, `historial`, `historial-resultado`, `campana` y `bitacora`;
- **página completa** a 1366: `hoy`, `en-camino`, `entregas`, `historial-resultado`, `historial-tramites` y `config-parametros` (`-1366-completo.png`);
- **roles:**
  - coordinador: `hoy` a 1366 y a 375, `config-menu`, `campana` e `historial-resultado`;
  - compañía: `entregas` e `historial`;
- **mensajero:** las doce vistas `ruta-*` a 375 en claro, y `ruta-activar`, `ruta-denegado` y `ruta-campana` también en oscuro.

**Solo en la maqueta** (no se implementa):
- el recuadro punteado «Qué está viendo»;
- la pantalla bloqueada con las dos notificaciones push (`ruta-push`);
- los tiempos simulados («Activando…», «Buscando…»);
- «Volver a Hoy» fijo en las sub-vistas: el producto vuelve a la etapa de origen;
- el acordeón «Todos los viajes», que muestra solo sus filtros: el contenido es `TabEntregas` tal cual.
