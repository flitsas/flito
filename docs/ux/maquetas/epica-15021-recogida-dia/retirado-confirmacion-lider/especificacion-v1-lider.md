# Vista del líder de logística · especificación v1 (retirada)

Épica #15021 · bloque 1 · «Recogida del día». Es la copia literal de la sección A.1 de `docs/ux/logistica-recogida-dia-15021-slim.md`, tal como estaba el 2026-12-12, antes de la v2. David confirmó al aprobar la v2 que no hay líder: **no se implementa**. Se guarda por si vuelve, junto con `HoyLider.tsx` y `piezas-lider.tsx` de esta carpeta, que están fuera de la compilación.

Si vuelve, el punto de enganche es el envío: la recogida saldría «por confirmar» y el líder vería las tarjetas de su proveedor con el mensajero propuesto por Operaciones. La v1 suponía un solo líder y una recogida al día (D1). Con varios proveedores (ADR-0039) y varias recogidas, habría que rehacer la agrupación: por proveedor del líder y por recogida.

---

### A.1 Especificación v1 de la vista del líder (tal cual estaba el 2026-12-12, antes de la v2)

**Escritorio**

```
  Hoy │ Trámites │ Entregas │ Actas            ← las pestañas que su función le da
  ━━━
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ Recogida del lunes 14 de diciembre   ◖Por asignar                   ( Confirmar asignación ) │
│ Operaciones la envió a las 7:12 a. m. Llegó con los mensajeros de la última vez: cambie solo │
│ lo que haga falta y confirme.                                                                │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ ORGANISMO                  DOCUMENTOS                    MENSAJERO                           │
│ Tránsito de Loma Verde     9 · 2 de días anteriores      [ Bruno Ejemplo     ▾]  (Ver docum.)│
│ Tránsito de Puerto Arena   7 · 2 con alerta              [ Ana Prueba        ▾]  (Ver docum.)│
│ Tránsito de Santa Brisa    6 · 1 de días anteriores      [ Bruno Ejemplo     ▾]  (Ver docum.)│
│ Tránsito de Valle Claro    9 · 1 con alerta              [ Carla Muestra     ▾]  (Ver docum.)│
│                                                          Cambiado · antes iba Ana Prueba     │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
  Carga de hoy: Ana Prueba, 1 organismo y 7 documentos · Bruno Ejemplo, 2 organismos y 15 documentos ·
  Carla Muestra, 1 organismo y 9 documentos
```

**Celular**

```
┌───────────────────────────────┐
│ Recogida del lunes 14 de dic. │
│ ◖Por asignar                  │
│ Operaciones la envió a las    │
│ 7:12 a. m. Llegó con los …    │
│ (   Confirmar asignación    ) │  ← ancho completo
├───────────────────────────────┤
│ ┌───────────────────────────┐ │
│ │ Organismo  Tránsito de L… │ │  ← cada organismo es una tarjeta (modo tarjeta del kit)
│ │ Documentos 9 · 2 de días… │ │
│ │ Mensajero [Bruno Ejemp… ▾]│ │  ← select nativo: en el celular abre la lista del sistema
│ │              (Ver docum.) │ │  ← al pie, a la derecha
│ └───────────────────────────┘ │
│ …                             │
│ Carga de hoy: Ana Prueba, 1 … │
└───────────────────────────────┘
```

**Interacción de la asignación**

- Una `DataTable` con **una fila por organismo**: Organismo · Documentos («9 · 2 de días anteriores» / «7 · 2 con alerta») · Mensajero · «Ver documentos». Por debajo de 900 px cada fila pasa a tarjeta.
- **Mensajero**: `<select>` nativo con la clase `flitInp`, ya elegido con el mensajero de la última vez y con nombre accesible «Mensajero para Tránsito de Loma Verde». No se usa `FlitSelect` porque su rótulo visible repetiría el encabezado de la columna, y en tarjeta la celda ya dice «Mensajero». Las opciones son los mensajeros activos del proveedor.
- **Cambio** respecto a lo sugerido: debajo del select aparece «Cambiado · antes iba Ana Prueba» en tinta secundaria. El aviso dice qué cambió, nada más.
- **Organismo sin mensajero previo** (nuevo, o el de la vez pasada ya no está activo): el select abre en «Elija un mensajero» y debajo dice «Nadie fue la última vez: elija uno.» o «Ana Prueba ya no está activa: elija otro mensajero.».
- **Confirmar asignación**: siempre habilitado; la validación ocurre al pulsar, para que el motivo se pueda leer y alcanzar con teclado. Si falta algún mensajero, no se envía nada: aparece un `InlineAlert` `warn` sobre la tabla («Falta elegir el mensajero de Tránsito de Santa Brisa.»), el select queda con `aria-invalid`, su ayuda pasa a «Elija un mensajero.» en `--flit-danger-ink` y el foco va al primero que falta. Si todo está bien, el botón pasa a «Confirmando…» deshabilitado y al terminar sale el toast «Asignación confirmada.». La cabecera queda en chip «Asignada» con «Confirmada a las 7:31 a. m. por Líder Demo».
- **Después de confirmar** no hay primaria. Si el líder cambia un select, aparecen «Guardar cambios» (primaria) y «Descartar cambios» (secundaria), con el mismo flujo. Cómo se limita el cambio una vez que el mensajero empezó el organismo es tema del bloque 2.
- **Ver documentos** abre un `Drawer` de solo lectura («Documentos de Tránsito de Puerto Arena»): Placa · Documento · Compañía · En la recogida.
- **Carga de hoy**: una línea bajo la tabla que se recalcula al cambiar un select. Es el «tablero» del RF-03 sin otra tabla más.
- El líder **no** ve las cifras de Operaciones, el bloque de correo ni «Fuera de hoy»: no son su trabajo.

**Estados del líder (v1)**

| Estado | Chip del líder | Línea de la cabecera del líder | Primaria del líder |
|---|---|---|---|
| Antes del envío | — | Vacío «aún no la envían» | — |
| **Enviada** | `warning` «Por asignar» | «Operaciones la envió a las 7:12 a. m. Llegó con los mensajeros de la última vez: cambie solo lo que haga falta y confirme.» | **Confirmar asignación** |
| **Asignada** | `success` «Asignada» | «Confirmada a las 7:31 a. m. por Líder Demo. Si cambia un mensajero, guarde el cambio.» | — (o «Guardar cambios» si hay cambios) |

En Operaciones, la v1 pintaba «Enviada · por asignar» (`active`) con «Enviada a las 7:12 a. m. por Operador Demo. El líder de logística está asignando los mensajeros.» y, al asignar, «Asignada a las 7:31 a. m. por Líder Demo: 2 mensajeros en 4 organismos.». El `resumen` del organismo añadía «Mensajero sugerido: Ana Prueba» (enviada) o «Mensajero: Ana Prueba» (asignada).

**Caminos tristes del líder (v1)**

| Situación | Qué se ve | Copy | Acción |
|---|---|---|---|
| Aún no la envían | `Vacio` (ícono `espera`) | «Operaciones aún no ha enviado la recogida de hoy.» · «Cuando la envíe, aparece aquí con los mensajeros de la última vez ya asignados.» | — |
| Falta mensajero | `InlineAlert` `warn` + `aria-invalid` en el select | «Falta elegir el mensajero de Tránsito de Santa Brisa.» (con varios: «Falta elegir el mensajero de 2 organismos: Santa Brisa y Valle Claro.») | El foco va al select |
| Confirmación fallida | `toastError`; los selects conservan lo elegido | «No pudimos confirmar la asignación. Inténtelo de nuevo: lo que eligió sigue aquí.» | «Reintentar» |
| Sin mensajeros activos | `InlineAlert` `warn` y selects deshabilitados | «No hay mensajeros activos en su equipo.» · «Pida a Operaciones que active sus usuarios para poder asignar la recogida.» | — |
| La recogida cambió mientras asignaba | Recarga tras confirmar + `InlineAlert` `info` | «La recogida cambió mientras la revisaba: Tránsito de Santa Brisa ya no tiene documentos hoy.» | — |

El vacío del líder no prometía avisos en el bloque 1 (la campana llega en el bloque 5).

**Copy del líder (v1)**

| Lugar | Texto |
|---|---|
| Primaria | «Confirmar asignación» · ocupada: «Confirmando…» · con cambios ya confirmados: «Guardar cambios» + secundaria «Descartar cambios» |
| Tabla | «Organismo» · «Documentos» · «Mensajero» · «Ver documentos» · opción vacía «Elija un mensajero» · «Cambiado · antes iba Ana Prueba» · «Nadie fue la última vez: elija uno.» · «Ana Prueba ya no está activa: elija otro mensajero.» · tras la validación: «Elija un mensajero.» |
| Carga | «Carga de hoy: Ana Prueba, 1 organismo y 7 documentos · Bruno Ejemplo, 2 organismos y 15 documentos · Carla Muestra, 1 organismo y 9 documentos» (en orden alfabético; lo que aún no tiene mensajero va al final: «Sin mensajero, 1 organismo y 6 documentos») |
| Cajón | título «Documentos de Tránsito de Puerto Arena» · antetítulo «Recogida de hoy» |
| Toasts | «Asignación confirmada.» · «Cambios guardados.» |

**Componentes, responsive y accesibilidad del líder (v1)**

- Mensajero: `<select>` nativo con `flitInp` y `aria-label`. Deshabilitado sin mensajeros o confirmando. En error, `aria-invalid` (con él `flitInp` pinta el borde en `--kit-naranja`) + `InlineAlert` `warn` sobre la tabla; la ayuda bajo el select va enlazada con `aria-describedby`.
- Por debajo de lg, una tarjeta por organismo (modo tarjeta del kit): rótulo a la izquierda, select a la derecha y «Ver documentos» al pie.
- Orden de foco: pestañas → «Confirmar asignación» → por fila: select → «Ver documentos».
- Validación: `InlineAlert` con `role="alert"`, `aria-invalid` en el select, mensaje enlazado por `aria-describedby` y foco al primero que falta.
- Duda v1 asociada (D3): ¿Operaciones podía confirmar en nombre del líder? Supuesto entonces: no. La regla tendría que ir por tipo de enlace, porque `admin` suele tener todas las funciones.
- Nota v1 (N1): en el bloque 1 la asignación todavía no llega al celular del mensajero («Mi ruta» es el bloque 2); por eso el copy no prometía «ya ven su ruta».

**Vistas de la maqueta v1 del líder** (las resolvía `HoyLider.tsx`, hoy archivado y fuera de la compilación): `lleno` (por asignar, preasignada) · `cambio` · `sin-mensajero` · `confirmando` · `error-confirmacion` · `asignada` · `asignada-cambio` · `documentos` · `no-enviada` · `sin-mensajeros` · `cargando` · `error`.
