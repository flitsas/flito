# Diseño — Subcarpetas, navegación y lista paginada del catálogo de Drives (Épica #15149, PR siguiente a #1030)

- **Modo:** full (tabla nueva, contrato nuevo, invariante de seguridad que cambia: «padre directo» → «dentro del árbol»).
- **Habla con:** módulo FLITO `flito-drives-secretarias` (no toca el legacy `drive/` salvo una función nueva en `services/googleDrive.ts`).
- **Base:** worktree `flito-epica-15149-desactivar` (rama `EPICA/15149-davidchica-desactivar-conexiones`, PR #1030). Este PR se apila encima.
- **ADR:** enmienda **D14 (Propuesta)** al ADR-0067. Ver § ADR.

---

## Contexto

Hoy (leído en el código):

| Pieza | Comportamiento actual | Dónde |
|---|---|---|
| Listado Google | `listFiles(carpeta, min(limite*2,1000))`: **una sola página**, sin `nextPageToken`; descarta carpetas por MIME | `google.ts:69`, `services/googleDrive.ts:61` |
| Listado OneDrive | `/children` hasta 20 páginas × 200; descarta `folder` | `onedrive.ts:186` |
| Guarda de descarga | Google: `meta.parents.includes(carpeta)`; OneDrive: `parentReference.id === carpetaId` (padre directo = raíz) | `google.ts:85`, `onedrive.ts:200` |
| `GET /archivos` | pide `desde+limite` (tope 1000) al proveedor y recorta: paginación falsa; `total` = lo visto | `service.ts:314` |
| Procesar a mano | `buscarMeta` lista **500 PDF de la raíz** para encontrar autor/fecha de UN archivo | `procesar.ts:168`, `manual.ts:28` |
| Cron | primer encendido: `marcarOmitidos` de la raíz y fija `auto_arrancado_en`; luego procesa lo que no está en el ledger (100 por barrido, más viejos primero) | `cron.ts:451` |
| Ledger | único `(conexion_id, proveedor_file_id)`; sin carpeta | `schema/flito-drives-secretarias.ts:66` |

Hallazgos que el diseño corrige de paso (porque se tocan igual):
- **Atajos de Google pasan como PDF:** `esPdf` acepta cualquier MIME que no sea carpeta si el nombre termina en `.pdf`; un atajo (`application/vnd.google-apps.shortcut`) llamado `x.pdf` se lista y, al procesar, `downloadFile` intenta exportarlo. Se excluye todo `application/vnd.google-apps.*`.
- `buscarMeta` (500 PDF listados por cada proceso manual) se sustituye por los metadatos que ya trae el `files.get` / `GET item` de la guarda: −1 listado por archivo.

Decisiones del humano (cerradas): ver prompt, puntos 1–8. No se reabren.

---

## Alternativas

### (a) Recorrido de subcarpetas

**R1 — BFS por carpeta (listar hijos de cada carpeta, profundidad ≤ 2 en automático).**
- Pros: mismo primitivo en ambos proveedores (Google `'X' in parents`, Graph `/items/X/children`); consistente (no depende de índices de búsqueda); profundidad y exclusiones se aplican mientras se baja (una carpeta excluida no se lista: ahorra llamadas); da el árbol que necesitan las migas y el registro.
- Contras: N llamadas por barrido (1 + nivel1 + nivel2 páginas). Con `Raíz › 2026 › Diciembre` típico: 5 años × 12 meses ≈ 66 listados.
- Esfuerzo: **M**. Riesgos: cuota en árboles anchos → topes + ronda (round-robin) por registro.

**R2 — Búsqueda/delta del proveedor.**
- Google: no hay consulta recursiva por ancestro; `changes.list` es de **todo** lo que ve la identidad (la SA de FLITO ve las carpetas de todas las secretarías) y habría que reconstruir el árbol para filtrar. Graph: `delta` en OneDrive for Business/SharePoint **solo en la raíz del drive** (una biblioteca entera de la secretaría, y con `Sites.Selected` ni siquiera aplica); `search(q=)` en carpeta es recursivo pero **basado en índice** (latencia de minutos/horas para archivos nuevos, sin profundidad, `parentReference` incompleto).
- Pros: menos llamadas en régimen estable. Contras: dos implementaciones distintas, inconsistencia temporal (un PDF subido no aparece) → el automático se lo saltaría; no sirve para el límite de 2 niveles ni para exclusiones.
- Esfuerzo: **L**. Riesgo: alto (archivos no procesados en silencio).

**R3 — BFS + listado incremental por `modifiedTime`/`cTag` de carpeta.** Google no actualiza el `modifiedTime` de la carpeta al añadir hijos de forma fiable; en Graph el `cTag` de carpeta no está garantizado para descendientes en Business. Optimización especulativa: **fuera** de v1.

**Recomendación: R1**, con los topes y la ronda del § Límites.

### (b) Paginación, filtro por estado y búsqueda

**P1 — Listar la carpeta entera (con tope) y filtrar/paginar en servidor.**
- El servidor lista **una** carpeta (no recursivo) hasta `NAV_MAX_ELEMENTOS = 2000` (Google 2 páginas de 1000; Graph 10 de 200), cruza **todos** con el ledger (`inArray` en lotes de 500), filtra por estado y por nombre en memoria, ordena y corta `desde/limite`.
- Pros: `total` **exacto** del conjunto filtrado; el filtro por estado (que vive en el ledger, no en el proveedor) es correcto; la búsqueda es idéntica en ambos proveedores (subcadena, sin mayúsculas ni tildes); `conteos` por estado gratis; `truncado` honesto si la carpeta supera el tope.
- Contras: cada clic de página re-lista la carpeta (1–10 llamadas). Aceptable para carpetas de mes (cientos). Una caché en memoria de 60 s es optimización posterior, no v1.
- Esfuerzo: **S–M**.

**P2 — Paginación real del proveedor (tokens opacos).**
- Contras decisivos: el filtro por estado no se puede empujar al proveedor (páginas con 0 coincidencias o «cargar más» infinito); `total` desconocido (Google no lo da; Graph solo `folder.childCount`, que cuenta no-PDF y carpetas); la búsqueda difiere por proveedor (Google `name contains` es **prefijo de palabra**; Graph children no filtra por nombre en Business). Rompe la decisión 6 (paginación de 25 con total).
- Esfuerzo: **M**. Riesgo: UX incoherente entre proveedores.

**P3 — Ledger primero para procesado/error/omitido + proveedor solo para «nuevo».**
- Pros: paginación de BD barata. Contras: dos fuentes con semánticas distintas (el ledger muestra archivos ya borrados o movidos de la carpeta), dos caminos de código, y «nuevo» sigue exigiendo P1.
- Esfuerzo: **M**.

**Recomendación: P1.**

### (c) Transición de conexiones ya arrancadas (decisión 5)

**T1 — Sello por conexión `subcarpetas_arrancado_en` + línea base por carpeta en el registro (`linea_base_en`).**
- Mientras el sello sea `NULL`, el cron trata la conexión como «arranque de subcarpetas»: lee el árbol (≤ 2 niveles, sin excluidas) y marca `omitido` sin OCR los PDF de subcarpetas que no están en el ledger; **no procesa nada** en ese barrido (tampoco lo nuevo de la raíz, que espera al siguiente barrido debido: respeta la `hora_fija`). Al terminar sin cortes, fija el sello. Sin acción del operador; migración sin *backfill* (la columna nace `NULL` para todos = todos transicionan solos en el siguiente tick).
- La misma regla sirve para el primer encendido (decisión 4), para reincluir una carpeta excluida y para conexiones cuya carpeta raíz cambió (RN-DRV-4). Un solo mecanismo.
- Esfuerzo: **M**. Riesgo: lógica de «pendiente» que hay que testear bien (mutante 1).

**T2 — Script/job de despliegue que lista y marca.** El initContainer `db-apply` solo corre SQL; un job aparte con credenciales de Drive en el despliegue es infra nueva y no se puede ensayar en P6. Un endpoint «re-baselinar» exige al operador (viola la decisión 5). Descartada.

**T3 — Corte por fecha (`createdTime` del PDF < sello ⇒ omitido, sin listar).** Barato y sin registro, pero **un PDF viejo movido** a «Diciembre» para que se procese conserva su `createdTime` y se omitiría en silencio — el peor fallo posible (no se procesa y nadie lo nota). Descartada.

**Recomendación: T1.**

### (d) Verificación de pertenencia al árbol (seguridad)

**S1 — Subir la cadena de padres en vivo en cada petición.** Google: `files.get(parents)` por nivel; con navegación sin límite de profundidad son K llamadas por clic. OneDrive: 1 llamada (`parentReference.path`). Contra: coste lineal en Google y contradice «una llamada por clic».

**S2 — Registro de carpetas descubiertas por el servidor (`flito_drive_carpetas`) + id opaco propio.** El cliente **nunca** manda un id del proveedor para navegar: manda el `uuid` de una fila del registro. Una fila solo nace como hija de una carpeta que ya es raíz o ya está en el registro, y solo a partir de un listado que hizo el servidor. Cadena de confianza anclada en la raíz, coste 0 llamadas extra en Google; en OneDrive se añade la comprobación de ruta (gratis o ≤ 1 llamada).
- El mismo registro guarda exclusiones, línea base, ronda del cron, nombres para las migas y la carpeta del archivo en el ledger.

**S3 — Tokens HMAC firmados por carpeta (sin estado).** Requiere llave nueva y TTL, ids largos en el cuerpo, y aun así hace falta persistencia para exclusiones y migas. Más piezas que S2 sin ventaja.

**Recomendación: S2** (detalle en § Seguridad).

---

## Decisión y justificación

**R1 + P1 + T1 + S2**, sobre **una tabla nueva `flito_drive_carpetas`** (registro de carpetas por conexión) que concentra: anclaje de seguridad, exclusiones (decisión 7), línea base (decisiones 4, 5 y reinclusión), ronda del cron y migas. Reutiliza el patrón del propio módulo (adapters + `conTimeoutYReintento`, `marcarOmitidos`, ledger con `onConflict`), sin dependencias nuevas.

---

## Seguridad — pertenencia al árbol

Invariante nuevo (sustituye a «padre directo = raíz»): **un archivo se lista, descarga o procesa solo si su carpeta contenedora es una fila del registro de ESA conexión, y el proveedor confirma en la misma llamada que el archivo cuelga de esa carpeta.**

1. **Anclaje (ambos proveedores).** Se inserta una fila en `flito_drive_carpetas` solo dentro de `upsertHijas(conexionId, padreRegistroId, hijasDelListado)`, llamada exclusivamente con el resultado de un listado hecho por el servidor de la carpeta `padreRegistroId` (raíz incluida). No hay endpoint que acepte un id del proveedor para crear filas. La raíz se crea perezosamente desde la fila de la conexión (`google_folder_id` / `onedrive_item_id`).
2. **Navegar** (`carpetaId` = uuid del registro): `404 CARPETA_NO_ENCONTRADA` si no existe **para esa conexión** (`WHERE id = $1 AND conexion_id = $2`). Luego se lista en vivo `'X' in parents` / `/items/X/children`: si la identidad ya no ve X, el proveedor responde 404/403 → 502 como hoy.
3. **Procesar** (`fileId` + `carpetaId?`): la guarda del adaptador pasa a `metaArchivo(fileId, carpetaProveedorId)`:
   - Google: `files.get(fileId, fields=id,name,mimeType,size,modifiedTime,parents,trashed,lastModifyingUser)`; exige `parents.includes(carpetaProveedorId)`, `!trashed` y MIME no `application/vnd.google-apps.*`.
   - OneDrive: `GET item` con `parentReference`; exige `file`, `!remoteItem`, `parentReference.driveId === driveId`, `parentReference.id === carpetaProveedorId` **y** `rutaDentroDeRaiz(parentReference.path, rutaRaiz)`.
   - Devuelve también nombre/autor/fecha → `buscarMeta` (500 PDF listados) desaparece.
4. **OneDrive: ruta además del registro.** Con `identidad_flito`, la app de Entra puede ver más que la carpeta compartida (permiso a nivel de sitio/biblioteca). Si la secretaría **saca** una subcarpeta del árbol después de descubierta, el registro seguiría aceptándola. Mitigación: comparar `parentReference.path` (viene en cada hijo del listado y en el `GET item`, sin llamada extra) con la ruta de la raíz, guardada en `ruta_proveedor` de la fila raíz. Regla: `path === rutaRaiz || path.startsWith(rutaRaiz + '/')` (la barra evita aceptar la hermana `Raiz2`). Si no casa, se refresca la ruta de la raíz **una vez** (renombre de la raíz) y se recompara; si sigue sin casar → `404 CARPETA_NO_ENCONTRADA` y la fila queda sin uso. Carpeta vacía (sin hijos que traigan `path`): `GET item` de X (1 llamada).
5. **Google: sin comprobación de cadena.** Las carpetas de Google heredan el permiso del padre: sacar una subcarpeta del árbol compartido le quita el acceso a la SA de FLITO (el listado da 404 → 502). Con `credenciales_propias` la SA es de la propia secretaría (sus datos). Riesgo residual declarado para `william`: una carpeta movida a OTRA carpeta también compartida con FLITO sigue visible; no hay alcance por conexión en este módulo (cerrado a `admin` + operadores Drive), así que no amplía lo que el operador ya puede ver.
6. **Atajos y elementos remotos: no se siguen nunca.**
   - Google: `application/vnd.google-apps.shortcut` (a archivo o a carpeta) no es ni PDF ni carpeta navegable; se descarta (y con él todo `application/vnd.google-apps.*` del filtro de PDF). Así un atajo a una carpeta de otra secretaría no abre su contenido.
   - OneDrive: ítems con `remoteItem` («Agregar acceso directo a Mis archivos», carpetas compartidas de otro drive) se descartan; `$select` añade `remoteItem`. Una carpeta solo es navegable si tiene `folder` y no `remoteItem`.
7. **Profundidad y ciclos.** El registro no necesita subir cadenas al proveedor, así que la navegación manual no tiene coste por profundidad (respeta «sin límite, una llamada por clic» en Google; en OneDrive, 1 + 0/1). Defensa: `profundidad` con CHECK `≤ 64` y migas con CTE recursiva acotada a 64 saltos (un registro desfasado por carpetas movidas podría formar un ciclo transitorio; el tope lo corta). Ver pregunta abierta 3.
8. **Errores:** ningún id de proveedor ni nombre de carpeta en mensajes de error ni en logs (RN-DRVC-7 extendida a nombres de carpeta).

---

## Límites, cuota y orden (automático)

| Constante (cron / recorrido) | Valor propuesto | Motivo |
|---|---|---|
| `MAX_PROFUNDIDAD_AUTO` | 2 | decisión 2 |
| `MAX_CARPETAS_POR_BARRIDO` | 80 listados de carpeta (raíz incluida) | 5 años × 12 meses + nivel 1 caben (≈ 66) |
| `MAX_PAGINAS_POR_BARRIDO` | 200 páginas de listado | corte duro de llamadas por conexión y barrido |
| `MAX_PAGINAS_POR_CARPETA` | Google 10 × 1000; Graph 50 × 200 (≈ 10 000 elementos) | sustituye al `MAX_PAGINAS = 20` actual solo en el recorrido |
| `LIMITE_BARRIDO` (PDF considerados) | 5000 en todo el árbol (hoy 500 solo raíz) | metadatos baratos; cruce con ledger en lotes de 500 |
| `MAX_ARCHIVOS_POR_BARRIDO` (OCR) | 100 (sin cambio) | coste OCR |
| `NAV_MAX_ELEMENTOS` (navegación manual) | 2000 por carpeta | P1; `truncado: true` si se supera |

**Orden.**
1. La raíz se lista siempre; todo el nivel 1 se lista siempre (si el nivel 1 supera el tope, por `modificadoEn` desc).
2. Nivel 2: por **ronda** del registro: `listada_en ASC NULLS FIRST` (las recién descubiertas primero, luego la que hace más que no se lee). Si un barrido corta por tope, el siguiente sigue donde quedó: ninguna carpeta se queda sin leer para siempre.
3. Candidatos a OCR: todos los PDF reunidos sin fila en el ledger, en carpetas con línea base, **más viejos primero** en todo el árbol, 100 por barrido (como hoy).

**429 / 5xx.** `conTimeoutYReintento` mantiene su único reintento. En el recorrido:
- Falla la **raíz** → igual que hoy (`error_acceso` / `no_configurado`).
- Falla **transitoria** en una subcarpeta (tras el reintento) → se **corta el recorrido** de esa conexión en ese barrido (no se sigue golpeando al proveedor), se procesa lo ya reunido si la conexión está sellada, `resumen.corte = 'proveedor_no_disponible'`, log con conteos, **sin** cambiar `estado`. El barrido cuenta como parcial (no sella).
- 403/404 en una subcarpeta → se salta esa carpeta, se sigue con las demás; sin cambio de estado.
- Recomendado (no obligatorio): en OneDrive, honrar `Retry-After` en el único reintento si es ≤ 10 s.

**Lock.** `LOCK_TTL_MS = 45 min` alcanza: 80 listados × ~0,3 s ≈ 25 s más el OCR que ya había.

---

## Regla de línea base (nueva RN-DRVC-8; sustituye la parte de primer encendido de RN-DRVC-4)

1. **Raíz:** sus PDF siguen como hoy (`auto_arrancado_en`).
2. **Alta de subcarpeta en el registro** (desde cualquier listado: cron o navegación): nace **pendiente** (`linea_base_en = NULL`) si la conexión no tiene `subcarpetas_arrancado_en` **o** si su padre está pendiente; si no, nace con `linea_base_en = now()` (es nueva de verdad: lo que contenga se procesa).
3. **Cron lee una carpeta pendiente** (profundidad ≤ 2, fuera de subárbol excluido): sus PDF sin fila → `marcarOmitidos` (con `carpeta_id`/`carpeta_ruta`), sin OCR; `linea_base_en = now()` **solo si** su listado no se truncó por `MAX_PAGINAS_POR_CARPETA`. Una carpeta que se trunca sigue pendiente: nunca recibe OCR automático (falla cerrada por coste) y el barrido anota `carpeta_excede_tope` en log y resumen.
4. **Conexión no sellada** (`auto_arrancado_en` o `subcarpetas_arrancado_en` en NULL): el barrido **solo marca vistos**; no procesa nada. `esDebida` devuelve `true` sin esperar la agenda (como hoy con `auto_arrancado_en`).
5. **Sello:** al terminar un barrido que listó raíz y todo el nivel 1 sin cortes, y en el registro no queda ninguna carpeta de profundidad ≤ 2 fuera de subárbol excluido con `listada_en NULL` → `subcarpetas_arrancado_en = now()` (y `auto_arrancado_en = now()` si era NULL). Si no, el siguiente tick continúa (la ronda garantiza el avance).
6. **Reincluir** una carpeta (`excluida → false`): ella y sus descendientes **del registro** vuelven a pendiente (`linea_base_en = NULL`); los no registrados heredan por la regla 2. Ver pregunta abierta 2.
7. **RN-DRV-4 extendida:** cambiar carpeta o credenciales borra el registro de la conexión (incluye exclusiones: los ids ya no significan nada) y pone ambos sellos en NULL, en una sola transacción.
8. **Archivo movido** entre carpetas del árbol: mismo `fileId` → ya tiene fila → no se reprocesa (decisión 8). El ledger conserva la carpeta donde se vio o procesó (`carpeta_ruta`); un reproceso manual la actualiza.

Casos que cubre: primer encendido (decisión 4) = conexión sin sellos; transición (decisión 5) = `auto_arrancado_en` con valor y `subcarpetas_arrancado_en` NULL → raíz intacta, subcarpetas a `omitido`; carpeta nueva creada tras el sello → sus PDF se procesan; carpeta que entra al árbol desde fuera tras el sello → se procesa (contenido nuevo para el árbol; ver pregunta abierta 6).

---

## Diagrama de secuencia (Mermaid)

### Barrido automático

```mermaid
sequenceDiagram
    participant T as tickDrivesSecretarias
    participant B as barrerConexion
    participant R as recorrerArbol (recorrido.ts)
    participant Reg as flito_drive_carpetas
    participant A as Adaptador (Google/Graph)
    participant L as Ledger
    participant P as procesarArchivoDeConexion
    T->>B: conexión debida (o sin sellos)
    B->>Reg: cargar registro (exclusiones, linea_base, listada_en)
    B->>R: recorrer(raíz, prof ≤ 2, topes)
    loop raíz → nivel 1 → nivel 2 (ronda)
        R->>A: listarHijos(carpeta, páginas)
        A-->>R: PDFs + subcarpetas (sin atajos ni remoteItem)
        R->>Reg: upsertHijas (pendiente según regla 2) + listada_en
        Note over R: excluida → no baja; 429 tras reintento → corte
    end
    R-->>B: {pdfsPorCarpeta, corte, completo}
    B->>L: ¿qué fileIds ya tienen fila? (lotes de 500)
    alt carpeta pendiente
        B->>L: marcarOmitidos(carpeta) sin OCR
        B->>Reg: linea_base_en = now() (si no truncó)
    else conexión sellada y carpeta con línea base
        B->>P: nuevos (más viejos primero, ≤100) con carpetaProveedorId
        P->>A: metaArchivo + descargar (guarda de carpeta)
        P->>L: completado/error/omitido + carpeta_id/ruta
    end
    B->>B: ¿sellar? (regla 5)
```

### Navegación manual

```mermaid
sequenceDiagram
    participant UI as PanelArchivos
    participant Rt as POST /archivos/buscar
    participant C as carpetas.ts
    participant Reg as flito_drive_carpetas
    participant A as Adaptador
    participant L as Ledger
    UI->>Rt: {carpetaId?, estado?, q?, limite 25, desde}
    Rt->>C: buscarArchivos
    C->>Reg: fila de carpetaId (de ESTA conexión) o raíz → 404 si no
    C->>A: listarHijos(carpeta, ≤ 2000)
    A-->>C: PDFs + subcarpetas (+ path en OneDrive)
    C->>C: OneDrive: ruta dentro de la raíz (si no → 404)
    C->>Reg: upsertHijas (regla 2)
    C->>L: estados de todos los fileIds (lotes)
    C->>C: filtro estado + q, orden, conteos, corte 25
    C->>Reg: migas (CTE ≤ 64)
    C-->>UI: carpeta, migas, subcarpetas, archivos, total, conteos, truncado
```

---

## Contrato de endpoints

Montaje `/api/flito/drives-secretarias`. Todas con `authMiddleware` + `exigirFuncion` + `Cache-Control: no-store` (RN-DRV-A/C). **No hay funciones nuevas.**

| Método y ruta | Cambio | Función (reutilizada) | Notas |
|---|---|---|---|
| `POST /conexiones/:id/archivos/buscar` | **nueva**, sustituye a `GET /conexiones/:id/archivos` | `drives_secretarias.conexion.listar_archivos` | Lectura por POST: `q` puede llevar placa/cédula (§14). `logPiiAccess` con `['nombre_archivo','modificado_por','nombre_carpeta']`; ni `q` ni nombres en log |
| `GET /conexiones/:id/archivos` | **se retira** (en el PR de UI si se parte en dos; ver «PRs») | — | precedente HU #14282 (GET→POST) |
| `POST /conexiones/:id/procesar` | body `+ carpetaId?: uuid` | `drives_secretarias.conexion.procesar` | sin `carpetaId` = raíz (compatible) |
| `PUT /conexiones/:id/carpetas/:carpetaId/exclusion` | **nueva** | `drives_secretarias.conexion.gestionar` | body `{ excluida: boolean }`; 400 `CARPETA_RAIZ` si es la raíz; `audit()` con uuid, sin nombre; reincluir aplica la regla 6 |
| `GET /conexiones/:id/carpetas/excluidas` | **nueva** | `drives_secretarias.conexion.listar_archivos` | nombres de carpeta = contenido del Drive (cuasi-PII como los de archivo) → `logPiiAccess` |
| `GET /conexiones/:id/historial` | DTO `+ carpetaRuta` | `ver_historial` | `camposAccedidos + 'carpeta_ruta'` |

`:carpetaId` es el **uuid del registro** (opaco; §14 lo admite en path). Ningún id del proveedor viaja del cliente al servidor para navegar.

**Búsqueda por nombre: cuerpo, no query.** Los PDF de secretarías se nombran con placas y a veces cédulas («Recibo ABC123.pdf», «CC 1020…pdf»): el término buscado es cuasi-PII. AGENTS.md §14: filtros con cuasi-PII → `POST …/buscar`. No hay ADR que habilite GET+query aquí y no se propone. `estado`, `limite`, `desde` y `carpetaId` irían bien en query, pero partir el contrato en dos (GET sin `q`, POST con `q`) duplica la ruta: **una sola POST**.

Cuerpo (Zod, `.strict()`):

```ts
buscarArchivosBodySchema = z.object({
  carpetaId: z.uuid().optional(),                                   // ausente = raíz
  estado: z.enum(['nuevo', 'procesado', 'error', 'omitido']).optional(),
  q: z.string().trim().min(1).max(100).optional(),
  limite: z.coerce.number().int().min(1).max(100).default(25),
  desde: z.coerce.number().int().min(0).max(10_000).default(0),
}).strict();
```

Respuesta (shared-types):

```ts
type DriveArchivoFiltroEstado = 'nuevo' | 'procesado' | 'error' | 'omitido';
interface DriveCarpetaDto { id: string; nombre: string; profundidad: number; excluida: boolean; excluidaPorAncestro: boolean; modificadoEn: string | null }
interface DriveMigaDto { id: string; nombre: string }   // raíz primero
interface RespuestaArchivosDrive {
  carpeta: DriveCarpetaDto; migas: DriveMigaDto[]; subcarpetas: DriveCarpetaDto[];   // subcarpetas: filtradas por q, sin paginar, tope 200
  archivos: DriveArchivoDto[]; total: number;                                          // total = PDF tras filtro estado+q
  conteos: Record<DriveArchivoFiltroEstado, number>;                                   // sobre los PDF de la carpeta (tras q, antes de estado)
  truncado: boolean;                                                                    // la carpeta superó NAV_MAX_ELEMENTOS
}
```

- `nuevo` = sin fila en el ledger; `procesado` = `completado`; `procesando` solo aparece sin filtro.
- Búsqueda: subcadena, sin mayúsculas ni tildes (`normalize('NFD')`), **solo en la carpeta actual** (no recursiva; pregunta 5). Orden: PDF por `modificadoEn` desc (como hoy); subcarpetas por nombre (`localeCompare` numérico).
- Errores nuevos: 404 `CARPETA_NO_ENCONTRADA` (no existe para esta conexión o, en OneDrive, quedó fuera de la raíz) · 400 `CARPETA_RAIZ` (excluir la raíz).
- `DriveConexionDto` `+ subcarpetasArrancado: boolean` (la UI puede decir «preparando subcarpetas: lo existente se da por visto»).
- Constantes: `DRIVE_ARCHIVOS_LIMITE_DEFECTO 100→25`, `DRIVE_ARCHIVOS_LIMITE_MAX 500→100`.

Rate limit: el listado no lleva limitador hoy; P1 hace 1–10 llamadas por clic. Se deja sin limitador nuevo (Nota para `william`; si lo pide, uno por usuario de ~60/min).

---

## Modelo de datos (Drizzle + SQL a mano)

### Drizzle — `apps/api/src/db/schema/flito-drives-secretarias.ts`

```ts
export const flitoDriveCarpetas = pgTable('flito_drive_carpetas', {
  id: uuid('id').primaryKey().defaultRandom(),
  conexionId: uuid('conexion_id').notNull().references(() => flitoDriveConexiones.id, { onDelete: 'cascade' }),
  /** Google folderId / Graph itemId. Nunca sale al cliente. */
  proveedorCarpetaId: varchar('proveedor_carpeta_id', { length: 128 }).notNull(),
  padreId: uuid('padre_id').references((): AnyPgColumn => flitoDriveCarpetas.id, { onDelete: 'cascade' }),
  profundidad: smallint('profundidad').notNull(),
  /** Nombre visible (cuasi-PII como el de archivo): no se loguea. */
  nombre: varchar('nombre', { length: 255 }).notNull(),
  /** OneDrive: `parentReference.path` + nombre (solo se usa en la raíz). Google: NULL. */
  rutaProveedor: text('ruta_proveedor'),
  excluida: boolean('excluida').notNull().default(false),
  excluidaPorId: integer('excluida_por_id').references(() => users.id, { onDelete: 'set null' }),
  excluidaEn: timestamp('excluida_en', { withTimezone: true }),
  /** NULL = pendiente: el automático marca vistos sus PDF sin OCR (RN-DRVC-8). */
  lineaBaseEn: timestamp('linea_base_en', { withTimezone: true }),
  /** Última vez que el cron la listó (ronda). */
  listadaEn: timestamp('listada_en', { withTimezone: true }),
  vistaEn: timestamp('vista_en', { withTimezone: true }).notNull().defaultNow(),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  carpetaUq: unique('uq_flito_drive_carpetas_conexion_carpeta').on(t.conexionId, t.proveedorCarpetaId),
  raizUq: uniqueIndex('uq_flito_drive_carpetas_raiz').on(t.conexionId).where(sql`${t.padreId} IS NULL`),
  padreIdx: index('idx_flito_drive_carpetas_padre').on(t.padreId),
  excluidasIdx: index('idx_flito_drive_carpetas_excluidas').on(t.conexionId).where(sql`${t.excluida}`),
  raizChk: check('ck_flito_drive_carpetas_raiz', sql`(${t.padreId} IS NULL) = (${t.profundidad} = 0)`),
  profChk: check('ck_flito_drive_carpetas_profundidad', sql`${t.profundidad} BETWEEN 0 AND 64`),
  exclRaizChk: check('ck_flito_drive_carpetas_excluida_no_raiz', sql`NOT ${t.excluida} OR ${t.profundidad} > 0`),
  exclCohChk: check('ck_flito_drive_carpetas_excluida_coherente', sql`${t.excluida} = (${t.excluidaEn} IS NOT NULL)`),
}));
```

- `flitoDriveConexiones` `+ subcarpetasArrancadoEn: timestamp('subcarpetas_arrancado_en', { withTimezone: true })`.
- `flitoDriveArchivosProcesados` `+ carpetaId: uuid('carpeta_id').references(() => flitoDriveCarpetas.id, { onDelete: 'set null' })`, `+ carpetaRuta: varchar('carpeta_ruta', { length: 500 })` (instantánea «Raíz › 2026 › Diciembre», truncada por la izquierda con «… › »; NULL = raíz, que es lo correcto para todo el histórico previo) y un índice parcial sobre `carpeta_id` (el `SET NULL` de la FK recorre el ledger al borrar el registro).
- Orden en el archivo: `flitoDriveCarpetas` entre conexiones y ledger. Autorreferencia con `AnyPgColumn`.
- La decisión 7 (nunca la raíz) queda en BD con `ck_…_excluida_no_raiz`, además de la validación del servicio.

### SQL (número `NNNN` lo fija el hilo al integrar; tip actual 0388)

```sql
-- Épica #15149 (ADR-0067 D14) — Subcarpetas del catálogo de Drives: registro de carpetas por conexión (anclaje de
-- seguridad, exclusiones del automático, línea base), sello de arranque de subcarpetas y carpeta del archivo en el ledger.
-- Idempotente. Sin backfill: subcarpetas_arrancado_en nace NULL y el cron re-baselina solo cada conexión (RN-DRVC-8).
CREATE TABLE IF NOT EXISTS flito_drive_carpetas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conexion_id uuid NOT NULL REFERENCES flito_drive_conexiones(id) ON DELETE CASCADE,
  proveedor_carpeta_id varchar(128) NOT NULL,
  padre_id uuid REFERENCES flito_drive_carpetas(id) ON DELETE CASCADE,
  profundidad smallint NOT NULL,
  nombre varchar(255) NOT NULL,
  ruta_proveedor text,
  excluida boolean NOT NULL DEFAULT false,
  excluida_por_id integer REFERENCES users(id) ON DELETE SET NULL,
  excluida_en timestamptz,
  linea_base_en timestamptz,
  listada_en timestamptz,
  vista_en timestamptz NOT NULL DEFAULT now(),
  creado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_flito_drive_carpetas_conexion_carpeta UNIQUE (conexion_id, proveedor_carpeta_id),
  CONSTRAINT ck_flito_drive_carpetas_raiz CHECK ((padre_id IS NULL) = (profundidad = 0)),
  CONSTRAINT ck_flito_drive_carpetas_profundidad CHECK (profundidad BETWEEN 0 AND 64),
  CONSTRAINT ck_flito_drive_carpetas_excluida_no_raiz CHECK (NOT excluida OR profundidad > 0),
  CONSTRAINT ck_flito_drive_carpetas_excluida_coherente CHECK (excluida = (excluida_en IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_drive_carpetas_raiz ON flito_drive_carpetas (conexion_id) WHERE padre_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_flito_drive_carpetas_padre ON flito_drive_carpetas (padre_id);
CREATE INDEX IF NOT EXISTS idx_flito_drive_carpetas_excluidas ON flito_drive_carpetas (conexion_id) WHERE excluida;

ALTER TABLE flito_drive_conexiones ADD COLUMN IF NOT EXISTS subcarpetas_arrancado_en timestamptz;

ALTER TABLE flito_drive_archivos_procesados
  ADD COLUMN IF NOT EXISTS carpeta_id uuid REFERENCES flito_drive_carpetas(id) ON DELETE SET NULL;
ALTER TABLE flito_drive_archivos_procesados ADD COLUMN IF NOT EXISTS carpeta_ruta varchar(500);
CREATE INDEX IF NOT EXISTS idx_flito_drive_archivos_carpeta
  ON flito_drive_archivos_procesados (carpeta_id) WHERE carpeta_id IS NOT NULL;
```

P6: aplicar ese archivo dos veces sobre la BD local ya migrada.

---

## Archivos a crear/modificar

### Bloque 0 — contract-first (serial, `danny`)

| Archivo | Acción |
|---|---|
| `apps/api/src/db/schema/flito-drives-secretarias.ts` | modificar (tabla nueva + 3 columnas) |
| `apps/api/src/db/migrations/NNNN_flito_drive_subcarpetas.sql` | crear |
| `packages/shared-types/src/flito-drives-secretarias.ts` | modificar (DTOs, constantes 25/100, body de buscar/exclusión, `carpetaId` en procesar, `carpetaRuta`, `subcarpetasArrancado`) |
| `apps/api/src/modules/flito-drives-secretarias/flito-drives-secretarias.esquemas.ts` | modificar (`buscarArchivosBodySchema`, `exclusionBodySchema`, `paramsCarpetaSchema`, `procesarBodySchema + carpetaId`; retirar `queryArchivosSchema` cuando se retire el GET) |

### Bloque A — backend (`danny`, tras el 0)

| Archivo | Acción | Líneas hoy → estimadas |
|---|---|---|
| `…/flito-drives-secretarias.adapters.ts` | interfaz: `listarHijos(carpetaProveedorId, opts)` → `{ pdfs, carpetas, truncado, rutaPadre? }`; `metaArchivo(fileId, carpetaProveedorId)`; `descargar(fileId, carpetaProveedorId)`; `listarPdfs` queda para `probar` | 136 → ~175 |
| `…/flito-drives-secretarias.google.ts` | paginación con `pageToken`; excluir `vnd.google-apps.*`; guarda por carpeta + `trashed` | 96 → ~180 |
| `…/flito-drives-secretarias.onedrive.ts` | `listarHijos` con `remoteItem`/`path`; guarda por carpeta + `driveId` + ruta | 314 → ~400 |
| `apps/api/src/services/googleDrive.ts` | **añadir** `listarHijosPagina(folderId, { pageToken, pageSize }, cliente?)` (fields `nextPageToken, files(id,name,mimeType,size,createdTime,modifiedTime,parents,trashed,lastModifyingUser(…))`); no tocar `listFiles` (lo usa el módulo legacy `drive/`) | +~25 |
| `…/flito-drives-secretarias.carpetas.ts` | **crear**: registro (`asegurarRaiz`, `upsertHijas`, `filaDeCarpeta`, `migas` CTE ≤ 64, `rutaDentroDeRaiz`), `buscarArchivos` (P1), `fijarExclusion`, `listarExcluidas` | ~280 |
| `…/flito-drives-secretarias.recorrido.ts` | **crear**: `recorrerArbol` (BFS, topes, ronda, exclusión heredada, corte por 429) | ~200 |
| `…/flito-drives-secretarias.cron.ts` | regla de línea base, sellos, `esDebida` con `subcarpetasArrancadoEn`, procesar con carpeta; RN-DRVC-8 en cabecera | 190 → ~260 |
| `…/flito-drives-secretarias.procesar.ts` | `marcarOmitidos(…, carpeta)` y `tomarArchivo` con `carpeta_id`/`carpeta_ruta`; `procesarArchivoDeConexion(…, carpeta)`; retirar `buscarMeta` | 257 → ~260 |
| `…/flito-drives-secretarias.manual.ts` | `carpetaId` del body → fila del registro → procesar | 41 → ~55 |
| `…/flito-drives-secretarias.service.ts` | sale `listarArchivosConexion` (a `carpetas.ts`); `editarConexion` borra registro + sellos en transacción; historial con `carpetaRuta`; `aDto + subcarpetasArrancado`; RN-DRV-4 en cabecera | 357 → ~350 |
| `…/flito-drives-secretarias.routes.ts` | rutas nuevas, errores 404/400 nuevos, retirar GET (si un solo PR) | 237 → ~290 |
| `…/flito-drives-secretarias.errors.ts` | `DriveCarpetaNoEncontradaError`, `DriveCarpetaRaizError` | 84 → ~100 |
| `apps/api/src/modules/permisos/catalogo-operaciones.ts` | −1 +3 operaciones (reutilizan funciones; sin siembra) | |
| `apps/api/src/modules/permisos/inventario.drives-secretarias.ts` | idem | |
| `apps/api/src/modules/permisos/inventario.generado.ts` | contador del comentario (`−1 +3 por la Épica #15149 …`) | |
| `contracts/openapi/flito-api.v1.yaml` | regenerar con `npm run contrato:generar` (no a mano) | |

### Bloque B — frontend (`jiwoon`, en paralelo al A tras el 0; previa `adiris` slim + maqueta)

| Archivo | Acción | Líneas hoy → estimadas |
|---|---|---|
| `apps/web/src/lib/drivesSecretariasApi.ts` | `buscarArchivos` (POST), `fijarExclusion`, `excluidas`; `procesar` con `carpetaId` | |
| `apps/web/src/lib/drivesSecretarias.ts` | etiquetas de filtro, formato de ruta | |
| `apps/web/src/components/flito/drives/PanelArchivos.tsx` | contenedor: estado de carpeta/filtro/búsqueda/página (4 estados) | 175 → ~220 |
| `apps/web/src/components/flito/drives/MigasCarpeta.tsx` | **crear** (migas navegables, volver) | ~60 |
| `apps/web/src/components/flito/drives/FiltrosArchivos.tsx` | **crear** (estado con conteos + búsqueda con *debounce*, `<label>` asociado) | ~90 |
| `apps/web/src/components/flito/drives/TablaArchivos.tsx` | **crear** (filas carpeta + PDF; altura acotada, scroll interno, `thead` fijo; interruptor «No leer en automático» por subcarpeta si `gestionar`) | ~200 |
| `apps/web/src/components/flito/drives/PanelHistorial.tsx` | columna/linea «Carpeta» (`carpetaRuta ?? 'Raíz'`) | 87 → ~95 |
| `apps/web/src/components/flito/drives/AutomaticoConexion.tsx` | aviso «preparando subcarpetas» y lista de excluidas | 141 → ~180 |
| `apps/web/src/components/flito/drives/DetalleConexion.tsx` | pasar permiso `gestionar` a la tabla | 200 → ~205 |
| `apps/web/e2e/tests/flito-drives-secretarias.spec.ts` | escenarios nuevos | |
| `apps/web/src/content/ayuda/flito_drives_secretarias.md` | delta de ayuda (skill `flit-ayuda-flito`) | |

**Riesgo de 800 líneas:** ninguno. El mayor queda `onedrive.ts` (~400). Por eso la navegación va en `carpetas.ts` y el BFS en `recorrido.ts` en vez de engordar `service.ts` y `cron.ts`, y `PanelArchivos.tsx` se parte en tres componentes.

**Solapes entre bloques:** A y B solo comparten `shared-types` (cerrado en el 0). `routes.ts` y `esquemas.ts` son solo de backend. Paralelizables.

### PRs

Estimado: ~1100 líneas de backend + ~650 de frontend → supera ~1500 y mezcla backend de riesgo (seguridad del árbol, cron con OCR) con UI. Según AGENTS (Modo Feature 4) se recomiendan **2 PRs en serie** de la Épica: **PR-a** = bloque 0 + A, que **mantiene** `GET /archivos` (raíz, comportamiento actual) para que DEV no se rompa; **PR-b** = bloque B + retiro del GET (y de su operación en el catálogo/inventario). Lo decide el hilo.

---

## Impacto en shared-types

- Cambia la forma de `RespuestaArchivosDrive` (nuevos campos obligatorios). Consumidores en web: `PanelArchivos.tsx`, `drivesSecretariasApi.ts` (hacer `grep` de `RespuestaArchivosDrive|DriveArchivoDto|DRIVE_ARCHIVOS_LIMITE` en `apps/web` — regla 7).
- `ProcesarArchivoDriveBody.carpetaId?` (opcional: compatible).
- `DriveHistorialItemDto.carpetaRuta` y `DriveConexionDto.subcarpetasArrancado` (nuevos: los literales de prueba de web/API que construyen estos DTO deben añadirlos).
- Tipos nuevos: `DriveCarpetaDto`, `DriveMigaDto`, `DriveArchivoFiltroEstado`, `BuscarArchivosDriveBody`, `ExclusionCarpetaDriveBody`, `RespuestaCarpetasExcluidasDrive`.
- `npm run build -w packages/shared-types` + `npm run test:shared-types`.

---

## Tests (P1) y mutantes

Crear o modificar (lista explícita, `npm test -w apps/api -- <estos>`):

| Archivo | Qué cubre |
|---|---|
| `apps/api/__tests__/modules/flito-drives-secretarias/adapters.google.test.ts` (mod) | paginación con `pageToken`; se descartan atajo y `vnd.google-apps.*` aunque el nombre acabe en `.pdf`; `metaArchivo` rechaza otro padre y `trashed` |
| `…/adapters.onedrive.test.ts` (mod) | `listarHijos` separa carpetas/PDF y descarta `remoteItem`; guarda rechaza otro `driveId`, otro padre y ruta hermana (`/Raiz2`); refresco único de la ruta raíz |
| `…/recorrido.test.ts` (**crear**) | profundidad ≤ 2 (no lista nivel 3); excluida no se baja (hereda); tope de carpetas y ronda `listada_en NULLS FIRST`; 429 en subcarpeta corta sin cambiar estado; 404 en subcarpeta se salta |
| `…/cron.test.ts` (mod) | primer encendido omite raíz + subcarpetas y sella; **transición** (raíz arrancada, sin sello de subcarpetas): subcarpetas → omitido, raíz nueva NO se procesa en ese barrido, sella; sellada: carpeta nueva → procesa; reincluida → omite; corte → no sella; `esDebida` con sello NULL |
| `…/carpetas.test.ts` (**crear**) | `carpetaId` ajeno a la conexión → 404; `upsertHijas` solo bajo padre conocido; regla 2 (pendiente heredado); migas con ciclo cortado en 64; exclusión de la raíz → 400; reincluir pone pendiente el subárbol; `buscarArchivos`: filtro estado, `q` sin tildes, página de 25, `total`/`conteos`/`truncado` |
| `…/procesar.test.ts` (mod) | ledger con `carpeta_id`/`carpeta_ruta`; `marcarOmitidos` con carpeta; sin `buscarMeta` |
| `…/service.test.ts` (mod) | `editarConexion` con cambio de acceso borra registro y ambos sellos; historial con `carpetaRuta` (NULL = raíz) |
| `…/routes.test.ts` (mod) | `POST /archivos/buscar` (400 por `q` > 100 / `carpetaId` no uuid / campo extra); `PUT …/exclusion` exige `gestionar`; 404 `CARPETA_NO_ENCONTRADA` |
| `…/esquemas.test.ts` (mod) | esquemas nuevos |
| `…/permisos.test.ts` (mod) | las tres operaciones mapean a funciones existentes |
| `apps/web/e2e/tests/flito-drives-secretarias.spec.ts` (mod) | entrar a subcarpeta → migas → volver; filtro por estado; búsqueda; interruptor de exclusión; tabla con scroll y encabezado fijo |

Mutantes (`max` B, ≤ 3, hay lógica condicional de negocio):
1. **Línea base heredada** (`carpetas.ts`/`recorrido.ts`): en `upsertHijas`, que una hija de padre pendiente nazca con línea base (`linea_base_en = now()`) → debe matarlo «reincluir carpeta marca omitidos sin OCR» / «transición: subcarpeta nivel 2 queda omitida».
2. **Profundidad** (`recorrido.ts`): `profundidad <= MAX_PROFUNDIDAD_AUTO` → `<` → debe matarlo «nivel 2 se lee en automático».
3. **Ruta dentro de la raíz** (`onedrive.ts`): `startsWith(rutaRaiz + '/')` → `startsWith(rutaRaiz)` → debe matarlo «carpeta hermana `/Raiz2` rechazada».

---

## ADR

**Recomendación: enmienda D14 al ADR-0067, en estado `Propuesto`**, con el mismo formato que D13 (el resto del ADR sigue `Aceptado`). Motivo: amplía D6 (tabla nueva) y D7 (primer encendido) sin contradecirlos, y el ADR no fija en ningún sitio la regla «padre directo» (vive solo en el código), así que no hace falta un `Supersedes`. Sí cambia un invariante de seguridad, por eso queda por escrito y lo aprueba el Líder Técnico. Precedente de enmienda post-aceptación: D10–D13 en el propio ADR-0067 y el addendum 2026-12-11 de ADR-0059.

Borrador del texto (va en el PR-a, en `docs/adr/ADR-0067-flito-catalogo-drives-secretarias.md`):

> **Enmienda D14 (Propuesta, 2026-12-21) — Subcarpetas.** (1) Se leen subcarpetas en Google y OneDrive: el automático, raíz + 2 niveles; a mano, sin límite (una llamada por clic). (2) Registro `flito_drive_carpetas` por conexión: el cliente navega con el uuid del registro, nunca con ids del proveedor; una fila solo nace de un listado del servidor bajo una carpeta ya conocida. Invariante: un archivo se descarga solo si el proveedor confirma que cuelga de una carpeta del registro de esa conexión (OneDrive, además, por ruta dentro de la raíz). Atajos de Google y `remoteItem` de Graph no se siguen. (3) Exclusión por subcarpeta (nunca la raíz) solo para el automático, heredada por su subárbol. (4) Línea base por carpeta + sello `subcarpetas_arrancado_en`: primer encendido, transición de conexiones ya arrancadas y reinclusión marcan vistos sin OCR; un barrido de una conexión sin sellar no procesa nada. (5) Lista: paginación en servidor sobre la carpeta listada con tope (2000), filtro por estado y búsqueda por nombre en el cuerpo de `POST …/archivos/buscar` (§14). (6) El ledger guarda la carpeta (`carpeta_id`, `carpeta_ruta`); un PDF movido no se reprocesa.

Nota aparte: en `docs/adr/` hay **dos archivos ADR-0067** (`…catalogo-drives-secretarias` y `…sitti-sesion-sidecar-novnc`), una colisión ya existente que no se corrige aquí. Si el Líder Técnico prefiere un ADR nuevo en vez de una enmienda, que no reutilice el 0067.

---

## Notas operativas por agente

- **danny (bloque 0 → A):** autorreferencia Drizzle con `AnyPgColumn`. `upsertHijas` con `onConflictDoUpdate` sobre `(conexion_id, proveedor_carpeta_id)` actualiza `nombre`, `padre_id`, `profundidad`, `vista_en` y **nunca** `excluida` ni `linea_base_en`. Migas con `sql` parametrizado (`WITH RECURSIVE … WHERE n < 64`). `editarConexion` hace el borrado del registro y la actualización de la fila en `db.transaction`. El cruce con el ledger va en lotes de 500 (`inArray`). Logs con conteos e ids de conexión/registro, nunca nombres ni ids del proveedor. `probar` sigue listando solo la raíz.
- **jiwoon (bloque B):** con maqueta `adiris` aprobada antes. La tabla usa el scroll del kit `FlitTable` con altura máxima y `thead` *sticky*; las filas de carpeta son botones con texto (navegables con teclado), no filas clicables mudas. La búsqueda dispara en el cuerpo (nunca en la URL del router: §14). Ni `carpetaId` ni `q` van al router. Al cambiar de carpeta, filtro o búsqueda: `desde = 0` y se limpia la selección. El interruptor «No leer en automático» va solo en subcarpetas y solo con `gestionar`; texto de ayuda: afecta solo al automático.
- **max (B):** matriz AC→TC desde las decisiones 1–8; mutantes arriba.
- **william:** superficie nueva (rutas, PII en nombres de carpeta, invariante del árbol). Revisar § Seguridad 4–6 y el riesgo residual de Google (5).
- **albert:** tabla nueva con autorreferencia, CHECKs y FK `SET NULL` con índice parcial.
- **flit-ayuda-flito:** la ficha `flito_drives_secretarias.md` existe → hay delta.

---

## Riesgos abiertos y qué falta decidir

Ver preguntas abiertas en el HANDOFF. Riesgos técnicos que quedan:
- Una carpeta con > 10 000 elementos se queda pendiente para siempre (no recibe OCR automático; se ve `carpeta_excede_tope` en el log). Es fallar cerrado a propósito.
- Primer barrido de transición en PDN: todas las conexiones arrancadas hacen su barrido de línea base en el primer tick tras el despliegue (en serie, bajo candado; sin OCR). Coste en llamadas acotado por los topes.
- **Nota preexistente (fuera de alcance):** las llamadas a Google no llevan `supportsAllDrives/includeItemsFromAllDrives`; una raíz dentro de una **unidad compartida** de Google no lista. No se toca aquí salvo que se pida.

---

## Decisiones cerradas por el humano (2026-12-21, tras la ronda de cierre)

Se aceptaron todas las recomendaciones. Mandan sobre las «preguntas abiertas» de este documento y del UX slim.

1. **Excluir hereda:** excluir una subcarpeta excluye todo su subárbol (la hija muestra el interruptor bloqueado con el motivo; `excluidaPorAncestro`).
2. **Reincluir:** lo que ya estaba en la carpeta (y su subárbol) se marca como visto sin OCR (regla 6 de RN-DRVC-8).
3. **«Procesar nuevos»** actúa sobre los nuevos de la página visible, con contador. Procesar no recorre subcarpetas.
4. **Búsqueda** solo en la carpeta actual (no recursiva).
5. **Carpeta que entra al árbol tras el sello** (movida desde fuera): sus PDF se procesan (contenido nuevo para el árbol).
6. **Carpeta de más de 10 000 elementos:** falla cerrada (queda pendiente, sin OCR automático) con aviso en log/resumen.
7. **Interruptor en positivo «Leer en automático»** (encendido = incluida). La API sigue con `excluida: boolean`.
8. **Excluidas en el bloque Automático:** sí («No lee: …», ≤3 rutas cortas o «No lee N subcarpetas») → `GET /conexiones/:id/carpetas/excluidas`.
9. **«omitido» se rotula «Vistos»** en el filtro (coincide con el chip).
10. **2 PRs en serie:** PR-a = bloque 0 + A (backend; mantiene `GET /archivos`), PR-b = bloque B (UI) + retiro del `GET`.
11. Subcarpetas en **bloque separado** de teselas encima de la tabla (opción B del UX). Maqueta aprobada: `docs/ux/epica-15149-subcarpetas.html`.
12. **Migración:** `0390_flito_drive_subcarpetas.sql` (0388 = #1030, 0389 = #1029, 0391 reservada por otra sesión).

Fuera de alcance: unidades compartidas de Google (`supportsAllDrives`).
