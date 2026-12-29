# Borrador — ficha de ayuda FLITO · Comprobantes desde Outlook

> **Estado:** publicada como `apps/web/src/content/ayuda/flito_comprobantes_outlook.md` (Épica #15147, PR 3/3); la ficha vigente manda sobre este borrador.  
> **Destino al codear:** `apps/web/src/content/ayuda/flito_comprobantes_outlook.md` + entrada en `catalogo.ts` + `npm run ayuda:drflit -w apps/api`.  
> **No** es producto todavía: no registrar en el catálogo hasta que exista la pantalla.  
> **Tono:** usted (plantilla Dr. Flit). **Público:** Financiera / Administrador con el permiso de la pantalla.  
> **Ops / Entra:** [`docs/ops/guia-entra-outlook-comprobantes.md`](../ops/guia-entra-outlook-comprobantes.md).

El bloque siguiente es el contenido canónico de la ficha (copiar tal cual al `.md` de ayuda).

---

```markdown
---
resumen: Conecte su Outlook para que los PDF de remitentes permitidos entren solos a la cola de comprobantes.
palabras_clave:
  - outlook
  - correo
  - comprobantes desde outlook
  - conectar buzón
  - remitentes
consultas:
  - cómo conecto mi Outlook a comprobantes
  - por qué no entran PDF por correo
  - cómo autorizo remitentes
version: 1.0
fecha: 2026-12-17
---
## Qué es

Pantalla para conectar **su** buzón de Outlook a FLITO. FLITO lee solo la bandeja de entrada, toma los **PDF** de los remitentes que usted autorice y los entrega a la misma cola de **Comprobantes**. No mueve ni borra correos en Outlook. El día a día no pasa por aquí: una vez conectado y configurado, los documentos llegan solos.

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

> [!NOTA]
> Solo se procesan adjuntos **PDF**. Un correo sin PDF, o solo con imagen, no crea fila en la cola. Al conectar, FLITO puede mirar hasta los **últimos 7 días**; después solo lo nuevo.

### Ver lo que entró por correo

1. Vaya a **Comprobantes** (Financiera) o use **Ver cola de comprobantes**.
2. Filtre por origen **Correo** si quiere ver solo lo llegado por Outlook. Esos documentos llevan el chip **Correo**.
3. Asocie o aplique igual que un comprobante cargado a mano.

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

En la cola de **Comprobantes**, si su Outlook está pausado, puede ver un aviso compacto con **Reconectar**.

## Qué no hace

- No mueve, archiva ni borra correos en Outlook.
- No lee el cuerpo del mensaje ni enlaces: solo adjuntos PDF de remitentes permitidos.
- No acepta JPG/PNG por esta vía (la carga manual en **Comprobantes** sí admite imágenes).
- No conecta un buzón compartido de la organización: cada usuario conecta el suyo.
- No sustituye la carga manual: sigue pudiendo usar **Cargar comprobantes**.
- No envía correos (el envío de soportes es otra pantalla).
```

---

## Nota para quien implemente (Claude / jiwoon)

1. Copiar el bloque `markdown` interior a `apps/web/src/content/ayuda/flito_comprobantes_outlook.md`.
2. Registrar el PageSlug en `catalogo.ts` (sección financiera) cuando exista la ruta.
3. Correr `npm run ayuda:drflit -w apps/api` y commitear el generated.
4. Capturas: cuando la UI exista, `npm run capturas:ayuda -w apps/web -- --grep flito_comprobantes_outlook`.
5. Delta en ficha `flito_comprobantes.md`: mencionar **Desde Outlook** y el filtro/chip **Correo** (mismo PR o el de UI).
