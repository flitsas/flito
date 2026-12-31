# ADR-0069 — El soporte vive en FLITO: tickets con texto persistido, API para los productos de FLIT y retiro de Dr. Flit

- **Estado:** Propuesto. Lo aprueba el Líder Técnico humano; ningún agente lo marca Aceptado.
- **Fecha:** 2026-12-30
- **Work item:** Épica #15202 (sin Features ni HUs; PR en serie `EPICA/15202-…`).
- **Supersedes, cuando se acepte y se ejecute el retiro:** ADR-0026 y ADR-0027. El detalle está en «Qué reemplaza».
- **Relacionados:** ADR-0024 (frontera por enlace), ADR-0036 (datos personales fuera de las URL), ADR-0049 §7 y ADR-0062 (avisos por usuario), ADR-0058 (enlace público), ADR-0060 (cola de correos por referencias).
- **Diseño:** `docs/diseno/epica-15202-soporte-tickets.md`

## Contexto

Hoy un usuario pide soporte desde Dr. Flit. FLITO crea un Bug en Azure DevOps y guarda solo metadatos del intento durante 12 meses (ADR-0026). El caso se gestiona fuera, y otros productos de FLIT tienen sus propias vías.

David decidió el 2026-12-30 que FLITO gestione el 100 % del soporte, sin Azure; que cualquier producto de FLIT cree tickets por API; que el cliente solo cree el ticket y se entere de lo relevante; y que Dr. Flit se retire completo.

Gestionar un caso exige tener su texto. Eso invierte la premisa central del ADR-0026: no persistirlo.

## Decisión

1. **Módulo propio `flito-tickets`.** Se llama así, y no «soporte», porque en este repo «soporte» ya significa documento adjunto.
2. **El ticket se persiste con su texto y sus adjuntos**, y se conserva.
3. **Bitácora inmutable sin texto libre.** Los eventos guardan solo códigos e identificadores y la base impide editarlos o borrarlos. El texto vive en otra tabla cuyo único cambio permitido es vaciarse al anonimizar.
4. **Público e interno separados desde la escritura.** Son campos distintos, la base limita qué tipos de evento pueden ser públicos y las respuestas externas se arman con lista blanca.
5. **Una credencial por producto.** Secreto de 256 bits guardado como hash, con alcance, vencimiento, revocación inmediata y hasta dos vigentes para rotar. Un sistema solo consulta los tickets que creó, y solo su estado público.
6. **Consecutivo entero desde 100001.** No coincide con los IDs de Azure (15.2xx) ni con los números de PR de GitHub (1.0xx).
7. **Directorio de asignables separado de `users`**, con vínculo opcional y manual. El historial apunta al directorio y no cambia al vincular.
8. **Dos clases de enlace, en tablas distintas:** el del asignado sin acceso (un ticket, 30 días, varios usos) y el de la pregunta al cliente (una pregunta, 7 días, un uso). El token va en el fragmento y en el cuerpo, como en ADR-0058. A diferencia de ese ADR, se genera al enviar el correo y solo se guarda su hash.
9. **Los incidentes los agrupa un proceso único por reglas; los resuelve una persona.** Agrupar es reversible y no avisa a nadie. Resolver actúa sobre la lista exacta que la persona vio, en una transacción idempotente y con un correo por persona.
10. **Cola de correos por referencias.** No se usa `notification_outbox`, que guarda destinatarios y cuerpo en claro.
11. **Dr. Flit se retira al final**, cuando el módulo ya funcione. Las autorizaciones aceptadas se archivan hasta tener concepto jurídico.

## Qué reemplaza

### ADR-0026 (Propuesto)

| Decisión del ADR-0026 | Qué pasa |
|---|---|
| 1. Radicación síncrona en Azure, sin guardar el caso | **Reemplazada.** El ticket se crea y se guarda en FLITO |
| 2. Cliente REST de Azure DevOps | **Reemplazada.** Se elimina, junto con su PAT |
| 3. Adaptador simulado prohibido en producción | **Reemplazada.** La variable `DEPLOY_ENVIRONMENT` **se conserva**: la usa el registro de consumo de IA |
| 4. Autorización previa de solo inserción e intentos purgados a 12 meses | **Reemplazada** para lo nuevo: crear no pide autorización. El mecanismo de triggers **se reutiliza** en la bitácora. Las filas existentes se conservan como prueba |
| 5. Rutas propias del usuario en `RUTAS_TRANSVERSALES` | **Se conserva el patrón** para «Pedir soporte». Se retiran las rutas de Dr. Flit |

### ADR-0027 (Aceptado)

Se reemplaza completo: fichas generadas para el API, filtrado de contexto y cupo diario solo servían al chat. **Las fichas de la Ayuda de FLITO se conservan**; la copia que se borra es la generada para el modelo.

## Qué cambia frente a guardar solo metadatos

| Aspecto | Antes | Ahora |
|---|---|---|
| Texto, nombre, correo y teléfono | Pasaban por FLITO sin quedar | Quedan en la base |
| Adjuntos | Solo en memoria | Quedan en el almacenamiento de FLITO |
| Conservación | 12 meses, solo metadatos | El ticket se conserva |
| Autorización | Casilla obligatoria | No se pide |
| Lectura | Ocurría en Azure, sin rastro en FLITO | Cada lectura se registra en `pii_access_log` |
| Terceros | Azure DevOps y Anthropic | Ninguno nuevo; sale el correo por el SMTP actual |
| Responsable del acceso | Permisos de Azure | Permisos de FLITO |

FLITO asume una responsabilidad que antes evitaba. A cambio, los datos dejan de copiarse en Azure, donde quedaban adjuntos huérfanos que no se podían borrar (`docs/privacy/retencion-flito-dr-flit.md`).

**La regla de conservar y no pedir autorización está pendiente de validación jurídica** y choca con la política publicada. Bloquea la salida a producción. El modelo permite anonimizar un ticket sin alterar su bitácora, de modo que un concepto distinto no obligue a rediseñar.

## Alternativas consideradas

| Alternativa | Por qué no |
|---|---|
| Seguir en Azure y mostrarlo en FLITO | Contradice la decisión de David y deja dos fuentes de verdad |
| Herramienta externa de tickets | Un tercero más con datos personales, y no enlaza con los trámites |
| Firma HMAC u OAuth 2 para los productos | Más compleja de integrar con archivos, u obliga a montar un emisor de tokens |
| Texto dentro del evento | Anonimizar exigiría desactivar la inmutabilidad |
| Crear una cuenta en `users` a cada asignable | Exige usuario y contraseña para quien quizá atienda un solo ticket, y le abre FLITO |
| Agrupar dentro de la creación | Frena la entrada justo cuando llegan muchos tickets |
| Resolver sin intervención los tickets de causa conocida | Un falso positivo le diría «resuelto» a alguien con otro problema |

## Consecuencias

**Positivas**
- Un solo lugar para el soporte de todos los productos, con historial y tiempos propios.
- Una falla masiva se atiende una vez.
- Se retiran un PAT de Azure, un proveedor de IA para ese uso y unas 20 variables.

**Negativas**
- FLITO guarda más datos personales y necesita política de retención propia.
- Los adjuntos externos entran sin antivirus, también desde las páginas públicas de los enlaces (uno por respuesta, con el token validado antes de leer el archivo). Se limitan a tres tipos verificados por contenido, pero un PDF malicioso puede pasar. David aceptó ese riesgo el 2026-12-30; `william` lo acepta con las condiciones del diseño (§6 y §9).
- Los correos se entregan al menos una vez: una caída a mitad de envío puede repetir uno.
- El consecutivo puede tener saltos.
- Se pierden el chat de manuales y la consulta rápida de gestión. Quedan la Ayuda y los listados.

**Precedente**
- Toda integración de un producto de FLIT hacia FLITO usa una credencial propia con alcance, no una cuenta de usuario.
- Un enlace público se guarda cifrado solo si alguien necesita volver a verlo; si no, basta el hash.

## Pendiente

- **Jurídico:** conservación sin autorización y retención de las autorizaciones de Dr. Flit.
- **Al aceptar este ADR:** anotar en ADR-0026 y ADR-0027 «Reemplazado por ADR-0069». Hasta entonces siguen vigentes.
- **Aparte de la épica:** el cambio de `scripts/check-naming.mjs` y de las reglas que exigen un número de Azure.
