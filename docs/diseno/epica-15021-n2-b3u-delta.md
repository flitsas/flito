# Diseño slim (delta) — Épica #15021, N2 (API de FLIT) y B3U (UI de «En camino» y «En FLIT»)

- **Estado:** Propuesto. Lo escribe `architecture-agent` el 2026-12-12 sobre el worktree `flito-epica-15021-s2b` (develop + pieza P de avisos). N1 se leyó en `flito-epica-15021-s2a` sin commitear: si su firma cambia al commitear, manda N1 y este delta se ajusta.
- **Qué es:** el delta que cierra los huecos de contrato **G1–G16** de N2 (router `/api/flito/logistica/flit` y cambios en rutas existentes) y de B3U (spec `docs/ux/logistica-tramos-en-flit-15021.md`: §10, §17 y §18) contra el diseño principal (`docs/diseno/epica-15021-logistica-recogida-del-dia.md`: §3.9–§3.11, §7.3, §9.3, §13.6 y §15). No edita el diseño: si difieren, **manda este delta para N2 y B3U**, y lo que cambia del §7.3 se dice («cambia §7.3»).
- **Módulo:** `flito-logistica` (FLITO, `/api/flito/logistica`). Toca además la lectura del desglose de `finanzas` y, solo si David aprueba P13, la pieza P (`flito-avisos`). Ningún módulo legacy.
- **ADR:** no aplica (§9).

## 0. Marcas, posiciones de S1 y hallazgos

### 0.1 Decisiones cerradas por el equipo (2026-12-13, por delegación de David, transmitida por S1)

Todas quedan con la opción por defecto de la tabla. Las marcas `[DECIDIDO-EQUIPO …]` del documento se refieren a estas filas. Se suman tres decisiones:
- **C3 = A.** El costo de un envío por correo o paquetería es del envío y se reparte entre sus trámites: enteros en COP, y el residuo va al primer trámite en el orden de las líneas, de modo que la suma da exacta. Se corrige en N2, porque hoy el núcleo de N1 congela el costo completo en la línea que cobra de cada trámite.
- **C2 = A.** «Aplicar tarifa» toma la tarifa vigente al aplicar.
- **Q1 = A.** Se acepta la ventana de «Enviar a cliente» sin tarifa en DEV; la tarifa se carga con el panel de Tarifas (B3U-a).

| Marca | Opción por defecto | Dónde pega |
|---|---|---|
| `[DECIDIDO-EQUIPO P4]` (D2) | «No llegó» deja el documento `en_ruta` en el grupo de su mensajero, marcado con motivo, hasta otra recepción o hasta que Operaciones devuelva el viaje. No hay recepciones con 0 recibidos | G2, 0368 parte 2 |
| `[DECIDIDO-EQUIPO P7]` | «La transportadora entregó» es una acción de fila en «Actas» sobre el viaje de paquetería en tránsito. Solo Operaciones, con sesión | G8, G11 |
| `[DECIDIDO-EQUIPO P8]` (D9) | Sin sección «Programadas»: lo programado se ve en «Actas» | G4, G11 |
| `[DECIDIDO-EQUIPO P13]` | «Anular programación» en el acta, solo antes del despacho. Los documentos vuelven a «En FLIT» y el mensajero recibe el aviso nuevo `entrega_anulada` (campana + push) | G13, §4, 0368 parte 3 (o 0364) |
| `[DECIDIDO-EQUIPO P14]` | Lo que sale de FLIT lo despacha solo personal de FLIT: `soloSinEnlace()` efectivo en tramos con origen FLIT. Va a `william` | G12 |
| `[DECIDIDO-EQUIPO C1]` (nuevo) | El modal no pide contacto ni teléfono hasta el bloque 4: `{ libre }` no tiene dónde guardarlos | G6 |
| `[DECIDIDO-EQUIPO C2]` (nuevo) | «Aplicar tarifa» toma la tarifa vigente **al aplicar**, no la de la fecha del viaje | G9 |
| D1–D10 | Las opciones A de la spec (§17). Impacto en el contrato: tabla 0.2 | — |

### 0.2 D1–D10 frente al contrato

| # | Opción A (por defecto) | Qué fija en el contrato |
|---|---|---|
| D1 | Selección por compañía | Un `companiaId` por cuerpo (G6, G7). El 422 `TRASLADO_COMPANIA_MIXTA` queda para peticiones armadas a mano |
| D2 | Grupo + «No llegó» por documento | `RecibirEnFlitCuerpo.excepciones` (G2). La opción B (casillas) usa el mismo contrato |
| D3 | Marcar primero en «Hoy» | Sin búsqueda por placa en el modal de correo. B pediría un endpoint nuevo (fuera de N2) |
| D4 | «Recibir en «En camino»» | Solo UI. La llegada con firma (`/traslados/:id/entregar`) sigue para la cola offline vieja |
| D5 | Desplazamiento de la tira | Solo UI; espera a 1b (`FlitoLogistica.tsx`) |
| D6 | Sin «Nombre de quien entrega» | P15 (G12): el servidor pone el nombre de la sesión |
| D7 | «Aplicar tarifa» en Finanzas | G9. Sin lote en Operaciones: el contrato ya admite 500 ids si un día se quiere |
| D8 | Tercero sin dirección | La rama `tercero` de `SalidaExternaCuerpo` no lleva `direccion` (G7) |
| D9 | Lo programado en «Actas» | `ActaFilaLogistica.tramo` (G11). La opción B pediría `EnFlitDto.programadas` |
| D10 | «Entrega de FLIT a cliente» | Rótulo de `logistica_flit_cliente` en `flito-estados.ts` (N1). F0 lo alinea si N1 puso otro texto |

### 0.3 Posiciones de S1 convertidas en contrato

P1 → G1 · P2 → G4 · P3 → G5 · P5 → G10 (con hueco) · P6 → G9 · P9 → G14 · P10 → G10 · P11 → G11 · P12 → G6 · P15 → G12.

### 0.4 Hallazgos en el código (verificados)

1. **`POST /lineas/aplicar-tarifa` no existe**: no hay ruta ni servicio en `s2b`, en N1 (`s2a`) ni en B2. Solo está en el §7.3, con `{ aplicadas, sinVigencia }` sin tipos. Es nueva en N2 (G9).
2. **`ViajeLogistica` no tiene de dónde sacar medio ni guía**: sale de `flito_tramite_viajes_logistica` (viajes adicionales manuales: número, valor y motivo), sin enlace a traslados (`flito-logistica-viajes.service.ts:32`). Choca con la posición de S1 en P5 (G10).
3. **`POST /traslados/:id/anular` ya existe**: solo `registrado`, guardas `soloSinEnlaceOProveedor()` + `logistica.traslado.anular`, cuerpo `{ motivo }`. P13 lo reusa (G13).
4. **`miRuta()` y `listarActas()` viven en archivos de S1** (`consulta.ts`, `service.ts`). N2 completa su salida en el handler de la ruta sin tocarlos (G11, G14), y por eso los campos nuevos de `MiRutaDto`, `RutaEntrega` y `ActaFilaLogistica` son **opcionales en el tipo** (el código de S1 compila sin cambios) y siempre presentes en la respuesta.
5. **`LineaTrasladoLogistica` vive en `flito-viajes-logistica.ts`**. N1 ya amplió su `conceptoPrecio` a los liquidables, y el tipo es también el del **sello** de la liquidación (R1).
6. **Despachar** (`/traslados/:id/despachar` y `/actas/:id/despachar`) usa `soloSinEnlaceOProveedor()` y, si `entregaNombre` no viene, pone `ctx.username` (`flito-logistica-traslados-ciclo.service.ts:165`, `flito-logistica.service.ts:128`).
7. **N1** deja `flito-logistica-tramos.ts` (medios, conceptos y eventos), `crearTramo(tx, CrearTramoInput, ctx) → TramoCreado { trasladoId, actaId, creado, mensajeroId, lineas }` e `insertarFirmaSesion(tx, { actaId, rol, ctx })`.

### 0.5 Actualización de S1 (2026-12-13, bloque 5 aprobado, commit b7a09a06 en `EPICA/15021-davidchica-avisos-trazabilidad`)

- **Numeración vigente:** B4-API se queda la 0365 y la 0366 si abre su PR primero. B2a pasa a la 0367 (la renumera S1). N2 toma el **siguiente libre al integrar**: la 0368.
- **`entrega_anulada` (G13):**
  - clave de dedupe `entrega_anulada:<trasladoId>`;
  - el push lleva el **mismo tag del tramo** que su `entrega_programada`, así lo reemplaza en el celular. Hay que comprobar cómo arma el tag `flito-avisos-push.service.ts`;
  - `RUTA_AVISO_LOGISTICA.entrega_anulada = '/flito/ruta'`.
- **B5L** calcula `alerta_en_flit` con la lectura de días en FLIT de N2. Esa función debe quedar **exportada**.
  - **Contrato fijado con S1 el 2026-12-13.** Lo implementa el paso de servicios, no F0. Va en `flito-logistica-flit.service.ts`:
    ```ts
    export interface DocumentoEnFlitLeido {
      documentoId: string; tramiteId: string; companiaId: number; proveedorLogisticaId: string | null;
      llegoEn: Date; dias: number; alerta: boolean;
    }
    export async function leerDocumentosEnFlit(
      tx: DbOrTx,
      opciones: { alcance: AlcanceResuelto; hoy?: string; companiaIds?: number[] },
    ): Promise<{ umbralAlerta: number; documentos: DocumentoEnFlitLeido[] }>
    ```
    - Qué lee: lo `en_flit` sin línea viva en un tramo `registrado` o `en_ruta`.
    - `dias = diasDesdeEntrada(llegoEn, hoy, festivos)`, de 1a.
    - `alerta = dias >= diasAlertaEnFlit`, la misma regla `>=` de 1a.
    - `GET /en-flit` (G4) arma su DTO con esta función.
    - Si cambia, se avisa a S1 antes del PR.
- **B3U-b:** `SeccionEnCamino` y `SeccionEnFlit` autónomas: cargan por `src/lib/api.ts` y traen sus 4 estados. B5U las monta en su etapa y mueve las actas a «Entregas › Por despachar / En ruta».
- **B4-UI:** «Direcciones de entrega» va en «Configuración». Si B5U ya está en develop, se suma con una línea en `entradasConfiguracion.ts`; si no, la monta B5U.
- **Orden por defecto:** B3U-b → B4-UI → B5U. Quien entre segundo alinea `RUTA_AVISO_LOGISTICA` y `entradasConfiguracion.ts`.
- **B2a:** el enganche de `direccionPredeterminadaDe` en el cierre (`flito-logistica-recogida.cierre.ts`) lo pone quien mergee segundo, entre B4-API y B2a.

## 1. Patrón reutilizado

- **Rutas:** el router nuevo se monta como `flito-logistica-motivos.routes.ts` (`app.ts:355`, `conAlcance('logistica', …)`) y **antes** de `app.use('/api/flito/logistica', …)` (`app.ts:356`). Guardas, `conIdempotencia(req, res, fn, '<scope>')` y limitadores (`trasladoCicloLimiter`, `trasladoRegistrarLimiter`) como el despacho de `flito-logistica.routes.ts:391-421`.
- **Núcleo (N1):** `crearTramo`, `insertarFirmaSesion` y `precioTramoDe`. Si hay N1, el núcleo no se edita: solo se llama.
- **Mensajeros:** `mensajerosParaActa(alcance, proveedor)` y `exigirMensajeroAsignable(exec, id, alcance, proveedor)` (`flito-logistica.mensajeros.ts:60,73`). Solo se llaman: el archivo es de S1.
- **Errores:** `TrasladoLogisticaError` (`flito-logistica-traslados.errors.ts`), con `codigo` e ids opacos.
- **Avisos:** `encolarAvisoLogistica(tx, EventoAvisoLogistica)` dentro de la transacción del negocio; `patearDespachoPush()` después del commit si `pushPendientes > 0` (`flito-avisos.escritura.ts:120-125`).
- **Web:** `lib/informes.ts` (`import { api, ApiError } from './api'`, `const BASE`, una función por ruta y copy por `codigo`), más `lib/mensajesLogisticaHttp.ts` para el 403.
- **Sin dependencias nuevas** en API ni en web.

## 2. Huecos G1–G16

Las rutas son relativas a `/api/flito/logistica/flit` salvo que se diga otra cosa. Los tipos van en `packages/shared-types/src/flito-logistica-tramos.ts` (el de N1) salvo que se diga otro archivo. `…/` = `apps/api/src/modules/flito-logistica/`. Los tests van en la carpeta de los de N1 (`apps/api/__tests__/services/flito-logistica/`).

### G1 — `EnCaminoDto` (P1)

**Cambia §7.3:** `GET /en-camino` responde un objeto con dos listas, no `EnCaminoDto[]`.

```ts
import type { LlaveDocumento, TipoDocumentoRecogida } from './flito-logistica-recogida.js';   // de 1a

export interface RefCompaniaDto { id: number; nombre: string }
export interface RefOrganismoDto { codigo: string; nombre: string }
export interface RefProveedorDto { id: string; nombre: string }
export interface NoLlegoDto { motivo: string; porNombre: string; en: string }       // [DECIDIDO-EQUIPO P4]

export interface DocumentoEnCaminoDto {
  documentoId: string; trasladoId: string;
  tramiteId: string; idFlit: string; tipoTramite: string;
  tipoDocumento: TipoDocumentoRecogida; placa: string;
  compania: RefCompaniaDto; organismo: RefOrganismoDto | null;
  salioEn: string;                      // cierre de su OT (cierre_ot) o despacho del viaje (manual)
  noLlego: NoLlegoDto | null;
}
export interface GrupoEnCaminoDto {
  mensajero: { id: number; nombre: string };
  proveedor: RefProveedorDto | null;    // null = mensajero de FLITO
  ultimoSalioEn: string; organismos: number;
  documentos: DocumentoEnCaminoDto[];
}
export type PorqueCorreoDto =
  | { tipo: 'organismo_fuera_de_ruta'; desde: string }
  | { tipo: 'exclusion'; motivo: string | null; porNombre: string; en: string };
export interface DocumentoPorCorreoDto {
  llave: LlaveDocumento; documentoId: string | null;   // null: aún sin materializar (ADR-0062 a.1)
  idFlit: string; tipoTramite: string; placa: string;
  compania: RefCompaniaDto & { proveedorLogisticaId: string | null };
  organismo: RefOrganismoDto | null;
  porque: PorqueCorreoDto;
}
export interface EnCaminoDto { generadoEn: string; grupos: GrupoEnCaminoDto[]; porCorreo: DocumentoPorCorreoDto[] }
```

- **Grupos:** líneas pendientes de tramos `en_ruta` con `destino = 'flit'`, agrupadas por el mensajero del acta, con su proveedor, el documento, el trámite, la placa y la compañía. `organismo` y `salioEn` salen de la OT si `evento_origen = 'cierre_ot'` (`cerrada_en`); si no, del despacho del tramo. Orden: grupos por `ultimoSalioEn` ascendente (el que salió antes llega antes) y documentos por compañía y placa.
- **Correo:** los documentos en situación `por_correo` del pool de 1a, con la **misma** función que «Hoy» (no se duplica el predicado). `porque` es la exclusión si la hay; si no, `organismo_fuera_de_ruta` con `desde = entroEn`.
- **Proveedor:** solo tramos con su `proveedor_logistica_id` y correo de sus compañías. Es de solo lectura: la UI no pinta acciones.
- **PII:** sin propietario, cédula ni contacto. No proyecta columnas del titular, así que no registra `logPiiAccess` (el criterio de «Hoy»).
- **Ruta:** `GET /en-camino`, con `Cache-Control: no-store`.
- **Test P1:** `en-flit.test.ts`: grupos, mensajero de FLITO con `proveedor: null`, alcance del proveedor, correo con sus dos `porque` y `noLlego`.
- **Espera a 1a** (PR #954): `LlaveDocumento`, el pool y las exclusiones.

### G2 — Recepción con sesión y «No llegó» (P4, D2)

```ts
export interface ExcepcionRecepcionCuerpo { documentoId: string; motivo: string }   // motivo: trim, 3–300
export interface RecibirEnFlitCuerpo {
  mensajeroId: number;
  trasladoIds: string[];                   // uuid, 1–200, sin repetidos
  excepciones: ExcepcionRecepcionCuerpo[]; // 0–200, sin documentoId repetido
}
export interface RecepcionDto { recibidos: number; excepciones: number; trasladoIds: string[] }
```

- **Una transacción.** Bloquea los tramos `ORDER BY id FOR UPDATE` y luego los documentos `ORDER BY id` (§3.12). Cada tramo debe estar `en_ruta`, con `destino = 'flit'` y con `mensajeroId` como mensajero de su acta. Si no, 409 `TRASLADO_NO_EN_RUTA`: la UI recarga («Lo de <mensajero> cambió…»).
- Recibe las líneas pendientes que no están en `excepciones`: la línea pasa a `entregado` y el documento a `en_flit`, con el evento de bitácora que hoy deja la llegada a FLIT.
- **Un tramo sin líneas pendientes se cierra:** tramo `entregado`, acta `entregada`, `insertarFirmaSesion(tx, { actaId, rol: 'recibe', ctx })` y `pasarAlProveedorVigente`. Con alguna excepción el tramo sigue `en_ruta`, y su firma llega cuando se cierra.
- `[DECIDIDO-EQUIPO P4]`:
  - la excepción deja la línea pendiente y marcada (`no_llego_motivo`, `no_llego_por_id`, `no_llego_en`; 0368 parte 2). El documento sigue `en_ruta` en el grupo de su mensajero;
  - se resuelve con lo que ya existe, sin ruta nueva: otra recepción que lo incluya (la marca queda como historia) o «Devolver el viaje» (`POST /api/flito/logistica/traslados/:id/devolucion`);
  - `recibidos = 0` responde 422 `RECEPCION_VACIA`, y un `documentoId` que no es línea pendiente de esos tramos, 422 `EXCEPCION_FUERA_DE_RECEPCION`;
  - si David prefiere que vuelva a «Hoy», la excepción llama a la devolución de esas líneas y la parte 2 de la 0368 sobra.
- **`danny` confirma en F0** que la línea tiene estado propio (la entrega parcial al cliente ya lo usa con `ltsEntregadas` / `ltsDevueltas`). Si no lo tiene, P4 necesita la columna y va a la parte 2 de la 0368.
- `audit()` con usuario, hora e IP: ids y conteos, sin los motivos.
- **Ruta:** `POST /recepciones`, con `soloSinEnlace()` + `exigirFuncion('logistica.flit.recibir')` + `trasladoCicloLimiter` + `Idempotency-Key`. Servicio: `recibirDeMensajero()` en `flito-logistica-flit.service.ts`.
- **Test P1:** `tramos-sesion.test.ts` (el de N1, extendido):
  - recibe todo y cierra con firma `modo = 'sesion'`;
  - con una excepción, el tramo sigue `en_ruta` y la marca se ve en `GET /en-camino`;
  - una segunda recepción lo cierra;
  - 409 con un tramo ajeno o ya recibido; 422 vacía y fuera de recepción;
  - réplica idempotente.

### G3 — Recepción por correo (espera a 1a)

```ts
export interface RecepcionCorreoCompaniaCuerpo { companiaId: number; costo: number; documentos: LlaveDocumento[] }  // costo ≥ 0, 2 decimales; 1–200
export interface RecepcionCorreoCuerpo {
  transportadora: string;                   // trim, 2–120
  guia?: string;                            // trim, 1–80
  porCompania: RecepcionCorreoCompaniaCuerpo[];   // 1–20, sin companiaId repetido; ≤ 200 llaves en total, sin repetidas
}
// Responde RecepcionDto: excepciones = 0; trasladoIds = un tramo por compañía.
```

- **Todo o nada.** Toma el candado del pool (1a) antes de los bloqueos del §3.12 y llama a `asegurarDocumentos` (1a). Por documento:
  - `generado`, con o sin exclusión `por_correo`: entra. Si no tenía la exclusión, se crea con el motivo «Recibido por correo en FLIT»;
  - in-house: lo físico manda. Se revierte la exclusión, se crea la de `por_correo` y el documento hace `gestion_cliente → generado → en_flit`, con bitácora;
  - todo lo recibido queda con `acta_organismo_pendiente = false` (en la reversión in-house no se enciende en ningún momento): lo que llega por correo no tiene firma del organismo que recoger y no entra en «pendientes de firma» (decisión del equipo, 2026-12-13);
  - con los documentos bloqueados, un trámite muerto: 409 (`exigirDocumentosVivos`, como G2, G6, G7 y G8);
  - en una OT abierta: 409 `DOCUMENTO_EN_OT`;
  - ya recogido o más adelante: 409 `DOCUMENTO_NO_PENDIENTE`;
  - compañía sin proveedor: 422, el de `ProveedorLogisticaRequeridoError`;
  - llave de otra compañía en la sección: 422 `TRASLADO_COMPANIA_MIXTA`, con `documentoIds` y las llaves (`documentos: LlaveDocumento[]`): sin materializar no hay id.
- **Por compañía:** `crearTramo(tx, { origen: 'organismo', destino: 'flit', medio: 'correo_externo', costo, transportadora, guia, mensajeroId: null, direccion: null, evento: { origen: 'recepcion_correo', ref }, motivos: <motivo del sistema correo_externo por documento>, estadoInicial: 'entregado' })`, más `insertarFirmaSesion(rol 'recibe')`. `ref` es un uuid por petición: agrupa los tramos de la recepción, y el reintento lo cubre la `Idempotency-Key`.
- Los 409 llevan `documentos: LlaveDocumento[]`, para que la UI desmarque sin comparar textos (G15).
- **Ruta:** `POST /recepciones/correo`, con `soloSinEnlace()` + `logistica.flit.recibir` + `trasladoRegistrarLimiter` + `Idempotency-Key`. Servicio: `recibirPorCorreo()` en `flito-logistica-tramos-auto.service.ts`.
- **Test P1:** `tramos-auto.test.ts`: dos compañías (dos tramos `costo_externo`, cada uno con su costo), el documento in-house, los dos 409, los dos 422, todo o nada e idempotencia.

### G4 — `EnFlitDto` y `GrupoEnFlitDto` (P2)

```ts
export type LlegadaEnFlitDto =
  | { medio: 'mensajero'; mensajeroNombre: string; organismo: RefOrganismoDto | null }
  | { medio: 'correo_externo'; transportadora: string; organismo: RefOrganismoDto | null };
export interface DocumentoEnFlitDto {
  documentoId: string; tramiteId: string; idFlit: string; tipoTramite: string;
  tipoDocumento: TipoDocumentoRecogida; placa: string;
  llegoEn: string; llegada: LlegadaEnFlitDto | null;   // null: llegó a FLIT antes de los tramos
  dias: number; alerta: boolean;                       // días hábiles; 0 = llegó hoy
}
export interface DireccionFichaDto { direccion: string | null; municipio: string | null }   // interina hasta el bloque 4
export interface GrupoEnFlitDto {
  compania: RefCompaniaDto;
  proveedor: RefProveedorDto | null;
  direccionFicha: DireccionFichaDto;      // clients.address y clients.city
  tarifaFlitCliente?: number | null;      // ausente al proveedor (ADR-0039 D4); null = sin vigencia (Q5)
  diasMax: number; conAlerta: number;
  documentos: DocumentoEnFlitDto[];
}
export interface EnFlitDto { generadoEn: string; umbralAlerta: number; grupos: GrupoEnFlitDto[] }
```

- **Qué entra:** documentos `en_flit` sin línea viva en un tramo `registrado` o `en_ruta`. Lo programado sale `[DECIDIDO-EQUIPO P8]`.
- `llegoEn` es el cierre de la línea que lo trajo a FLIT. `dias` usa el contador de días hábiles de 1a (`flito-logistica.dias-habiles.ts`). `umbralAlerta` es el parámetro `dias_alerta_en_flit` de 1a (`danny` confirma el nombre); si 1a no lo trae, la constante `DIAS_ALERTA_EN_FLIT = 3` en este archivo hasta el bloque 5.
- **Tarifa:** una por compañía, no por documento: `precioTramoDe(compania, { origen: 'flit', destino: 'cliente', medio: 'mensajero' }, hoy)`. Al proveedor, la clave **no viaja** (ni siquiera `null`).
- **Orden:** grupos por `diasMax` descendente; documentos por `dias` descendente.
- **PII de la dirección:** ver R7.
- **Ruta:** `GET /en-flit`, con `soloSinEnlaceOProveedor()` + `logistica.consola.ver` y `no-store`. Los filtros «Compañía» y «Alerta» son locales: no hay query.
- **Test P1:** `en-flit.test.ts`: agrupación, días y alerta, lo programado fuera, el proveedor sin tarifa y `direccionFicha` vacía.

### G5 — Mensajeros para programar (P3)

```ts
export interface MensajeroEntregaDto { id: number; nombre: string; proveedor: RefProveedorDto | null }   // null = FLITO
export interface MensajerosEntregaDto { companiaId: number; proveedor: RefProveedorDto | null; mensajeros: MensajeroEntregaDto[] }
```

- **Ruta:** `GET /companias/:companiaId/mensajeros`, con `soloSinEnlaceOProveedor()` + `logistica.traslado.registrar`. `companiaId` es el id entero interno, no el NIT ni el nombre. 404 `COMPANIA_NO_ENCONTRADA` si la compañía no está en el alcance del proveedor.
- **Fuente:** `mensajerosParaActa(alcance, proveedorDeLaCompania)`. R13 admite a los de FLITO y a los del proveedor de la compañía; al proveedor, solo los suyos. El servicio mapea a `MensajeroEntregaDto`: `mensajeros.ts` no se toca.
- **Orden y grupos:** los de `GET /actas/:id/mensajeros`, para que el `<select>` con `optgroup` se calque de `ModalDespacharActa`.
- R14 se exige al programar (G6), no al listar.
- **Test P1:** `en-flit.test.ts`: Operaciones ve FLITO y proveedor; el proveedor, solo los suyos; 404 fuera de alcance.

### G6 — Programar entrega (P12) y dirección

```ts
export type DireccionEntregaCuerpo = { libre: string } | null;   // hasta el bloque 4 (libreta)
export interface ProgramarEntregaCuerpo { companiaId: number; documentoIds: string[]; mensajeroId: number; direccion: DireccionEntregaCuerpo }
export interface TrasladoCreadoDto { trasladoId: string; actaId: string; documentos: number; sinTarifa?: boolean }  // sinTarifa: solo sin enlace
```

- **Zod:** `documentoIds` uuid, 1–200, sin repetidos. `libre`: trim, de 5 al largo de `flito_logistica_actas.direccion_entrega` (`danny` lo fija en F0).
- **Una transacción:**
  - documentos `ORDER BY id FOR UPDATE`. Todos `en_flit` (si no, el 409 de `LtNoEnFlitError`) y sin línea viva (409 `LT_YA_EN_TRASLADO`);
  - todos de `companiaId` (422 `TRASLADO_COMPANIA_MIXTA`);
  - `exigirMensajeroAsignable(tx, mensajeroId, alcance, proveedorDeLaCompania)` (422 de `MensajeroNoAsignableError`);
  - `crearTramo(tx, { origen: 'flit', destino: 'cliente', medio: 'mensajero', documentos, mensajeroId, direccion: libre ?? null, evento: { origen: 'entrega_programada', ref: null }, estadoInicial: 'registrado' })`. Deja el acta `generada` con `mensajero_id`, que es el mensajero programado (G11), y los documentos `en_acta`.
- **P12:** es camino automático. Sin vigencia, la línea queda `sin_tarifa` y responde 201, sin 422.
- `[DECIDIDO-EQUIPO C1]`: contacto y teléfono.
  - `{ libre }` no tiene dónde ponerlos, y meterlos en el texto guardaría el nombre y el teléfono de una persona en la dirección del acta, que viaja a «Mi ruta».
  - Por defecto el modal **no** los pide hasta el bloque 4. `libre` = «dirección, municipio», más « · indicaciones» si las hay; lo compone `lib/tramos.ts`.
  - La opción B (pedirlos ya) exige campos en el cuerpo y pasa por `william`.
- **Ruta:** `POST /entregas-programadas`, con `soloSinEnlaceOProveedor()` + `logistica.traslado.registrar` + `trasladoRegistrarLimiter` + `Idempotency-Key`. Aviso: §4. Servicio: `programarEntrega()` en `tramos-auto`.
- **Test P1:** `tramos-auto.test.ts`:
  - con tarifa: `logistica_flit_cliente` y cobro una vez por trámite;
  - sin tarifa: `sin_tarifa` y 201;
  - R14: 422; el mensajero de FLITO se admite;
  - los 409, el 422 de compañía mixta y el aviso con `push_estado = 'pendiente'`;
  - el proveedor recibe la respuesta sin `sinTarifa`.

### G7 — Salida externa (D8)

```ts
export type SalidaExternaCuerpo =
  | { medio: 'paqueteria'; companiaId: number; documentoIds: string[];
      transportadora: string; guia: string; costo: number; direccion: DireccionEntregaCuerpo }   // trim 2–120; trim 1–80; ≥ 0
  | { medio: 'tercero'; companiaId: number; documentoIds: string[];
      receptor: { nombre: string; firma: string } };                                           // nombre: trim, 3–120
```

- **Cambia §7.3:** es una unión discriminada por `medio` (`z.discriminatedUnion`), así que los 400 por campo faltante salen del Zod. El tercero no lleva dirección `[DECIDIDO-EQUIPO D8]`.
- **Paquetería:** `crearTramo({ origen: 'flit', destino: 'cliente', medio: 'paqueteria', costo, transportadora, guia, direccion, mensajeroId: null, evento: { origen: 'salida_externa', ref }, estadoInicial: 'en_ruta' })`. Los documentos quedan `despachado` («En tránsito», Q4) hasta G8.
- **Tercero:** `estadoInicial: 'entregado'`, concepto `sin_cobro`. La firma es dibujada (`modo = 'dibujada'`, rol `recibe`), con el nombre en `receptor_nombre` y la imagen por el camino de hoy de la firma del receptor (tamaño, cifrado y almacenamiento). **Sin cédula.**
- Las reglas de documentos (409 y 422) son las de G6, sin mensajero.
- **Ruta:** `POST /salidas-externas`, con `soloSinEnlace()` + `logistica.traslado.registrar` + `trasladoRegistrarLimiter` + `Idempotency-Key`. Responde `TrasladoCreadoDto`.
- **Test P1:** `tramos-auto.test.ts`: paquetería (`costo_externo`, `en_ruta`, guía obligatoria), tercero (`sin_cobro`, `entregado`, firma), los 400 por medio y el 403 del proveedor.

### G8 — «La transportadora entregó» (Q4) `[DECIDIDO-EQUIPO P7]`

```ts
export interface EntregadoTransportadoraDto { trasladoId: string; entregadoEn: string; documentos: number }
```

- **Ruta:** `POST /traslados/:id/entregado-transportadora` (bajo `/flit`), cuerpo `{}`. Guardas: `soloSinEnlace()` + `logistica.actas.entregar` + `trasladoCicloLimiter` + `Idempotency-Key`.
- **Reglas:**
  - el tramo, `FOR UPDATE`, debe ser `medio = 'paqueteria'` y estar `en_ruta`; si no, 409 `TRASLADO_NO_EN_TRANSITO`;
  - líneas y documentos pasan a `entregado`, el tramo a `entregado` y el acta a `entregada`;
  - `insertarFirmaSesion(rol 'recibe')`: el PDF dice «Confirmado en FLITO por <usuario>» (N1);
  - `pasarAlProveedorVigente` y `audit()`.
- **UI por defecto:** acción de fila en «Actas», en el acta `despachada` de un tramo de paquetería. G11 trae `medio` y `estado`.
- **Test P1:** `tramos-sesion.test.ts`: confirma y cierra, 409 sobre mensajero o ya entregado, 403 del proveedor.

### G9 — Aplicar tarifa (P6)

```ts
export interface AplicarTarifaCuerpo { lineaIds: string[] }   // uuid, 1–500, sin repetidos
export interface AplicarTarifaDto { aplicadas: number; sinVigencia: string[]; omitidas: string[] }
```

- **¿Cambia la respuesta actual?** No hay respuesta actual: la ruta no existe en el código (§0.4.1). Fijar `aplicadas: number` y `sinVigencia: string[]` no rompe nada desplegado.
- **Delta sobre la posición de S1:** suma `omitidas`, los ids que ya no estaban `sin_tarifa`, que son de un trámite liquidado o que no existen. En un lote de 500, sin ese campo la UI no sabría cuáles no se tocaron.
- **Reglas:**
  - líneas `ORDER BY id FOR UPDATE`;
  - por cada línea `sin_tarifa` de un trámite sin fila en `flito_liquidaciones`: `precioTramoDe(compania, { origen, destino, medio }, fecha)`;
  - con vigencia: `concepto_precio` según el §3.9, `precio`, `tarifa_vigencia_id`, `precio_fijado_por_id` y `precio_fijado_en`. Las `incluido` que apuntan a ella no cambian;
  - sin vigencia, el id va a `sinVigencia`;
  - un `audit()` con los conteos.
- `[DECIDIDO-EQUIPO C2]`: la fecha de la vigencia.
  - **Por defecto, la vigente al aplicar.** Con la del tramo, una tarifa fijada después del viaje nunca aplicaría, y el copy de la spec («cuando Financiera la fije, vuelva a aplicarla») supone que sí.
  - Opción B: la vigente en la fecha del tramo. Es más fiel al «precio congelado», pero deja líneas sin salida.
- **Ruta:** `POST /lineas/aplicar-tarifa`, con `soloSinEnlace()` + `logistica.traslado.registrar` + `trasladoRegistrarLimiter` + `Idempotency-Key`. El botón (D7) lo ve quien tiene esa función y no tiene enlace.
- **Test P1:** `en-flit.test.ts`: aplica, sin vigencia, omitidas (ya aplicada, liquidada), la `incluido` intacta, el 403 del proveedor y la réplica idempotente.

### G10 — Líneas de Finanzas (P10) y viajes adicionales (P5)

En `packages/shared-types/src/flito-viajes-logistica.ts`:

```ts
export type ConceptoLineaVisible = Exclude<ConceptoLineaTramo, 'legado'>;
export interface LineaTrasladoLogistica {
  id: string; documentoId: string; trasladoId: string; destino: 'flit' | 'cliente';
  conceptoPrecio: ConceptoLineaVisible;   // N2: + incluido y sin_tarifa, solo en `vigente`; el sello trae solo liquidables
  precio: number | null;                  // null solo con sin_tarifa
  tarifaVigenciaId: string | null;
  // N2 (P10), opcionales porque los sellos anteriores no los traen:
  origen?: 'organismo' | 'flit'; medio?: MedioTramo;
  transportadora?: string | null; guia?: string | null;
  fecha?: string;                         // registro del tramo
  tipoDocumento?: TipoDocumentoRecogida; cobraEnLineaId?: string | null;
}
```

- **Desglose:** con `origen: 'vigente'`, `DesgloseViajesLogistica.traslados` trae también las líneas `incluido` y `sin_tarifa`. `totalTraslados` sigue siendo la Σ de las **liquidables** (`esConceptoLineaLiquidable`): una `sin_tarifa` no suma (spec §10.5). El sello no cambia: la liquidación sigue sellando solo liquidables (N1).
- **`precio: number | null`, no un 0 falso:** `tsc` encuentra cada suma que hay que filtrar; un 0 que se pinta como «$ 0» no lo encontraría nadie.
- **Sin PII:** ni placa ni nombres; se mantiene el comentario del tipo. El conteo de viajes es por `trasladoId` distinto y lo hace la UI.
- **Archivo API:** `apps/api/src/modules/finanzas/finanzas.service.ts` (N1 ya lo toca; N2 rebasea).
- **`[HUECO-S1 P5]` `ViajeLogistica`.**
  - S1 pide extenderlo con medio y guía, pero no tiene de dónde (§0.4.2). La maqueta del §10.6 mezcla un tramo (paquetería) con un viaje adicional.
  - **Por defecto**, `ViajeLogistica` y `FilaViajeLogistica.tsx` **no cambian**: el medio y la guía se ven por tramo en el panel de Finanzas.
  - Si S1 o David quieren los tramos en el detalle del trámite, es una lectura nueva (`GET /tramites/:tramiteId/tramos`), fuera de N2.
- **Test P1:** `en-flit.test.ts` (bloque Finanzas): `vigente` con `sin_tarifa` e `incluido` y el total sin ellas, y un sello viejo sin los campos nuevos que se lee igual. El test de N1 `finanzas.viajes-logistica.test.ts` sigue verde.

### G11 — `ActaFilaLogistica.tramo` (P11, D9) `[DECIDIDO-EQUIPO P8]`

En `packages/shared-types/src/flito-logistica.ts`, junto a `ActaFilaLogistica` (así no hay ciclo de imports con `EstadoTrasladoLogistica`):

```ts
import type { EventoOrigenTramo, MedioTramo } from './flito-logistica-tramos.js';
export interface TramoDeActaDto {
  origen: 'organismo' | 'flit'; medio: MedioTramo; estado: EstadoTrasladoLogistica;
  eventoOrigen: EventoOrigenTramo;
  programadaEn: string | null;            // registro del tramo si eventoOrigen = 'entrega_programada'
  direccionEntrega: string | null;        // la del acta; null = «Sin dirección»
  transportadora: string | null; guia: string | null;
}
// ActaFilaLogistica gana: tramo?: TramoDeActaDto | null   (null: acta sin traslado o viaje viejo)
```

- **Mensajero programado:** es el `mensajeroId` / `mensajeroNombre` del acta `generada` (lo deja `crearTramo`), así que no se duplica.
- **Cómo, sin tocar S1:** el handler de `GET /actas` (`flito-logistica.routes.ts:158`) hace `res.json(await conTramoDeActa(await listarActas(alcance)))`. `conTramoDeActa` vive en `flito-logistica-flit.service.ts`: una sola consulta `traslados ⋈ actas WHERE traslado.id = ANY(ids)`, sin N+1.
- **D9:** lo programado se ve en «Actas» con este campo. Si David elige la opción B, `EnFlitDto` gana `programadas`, fuera de este delta.
- **Test P1:** `en-flit.test.ts`: la fila de una entrega programada con `origen: 'flit'`, `programadaEn` y dirección; una fila vieja con `tramo: null`.

### G12 — Despacho con sesión: P14 y P15

- `[DECIDIDO-EQUIPO P14]`: lo que sale de FLIT lo despacha solo personal de FLIT.
  - `exigirDespachoDesdeFlitSinEnlace(trasladoId, alcance)`, en `flito-logistica-flit.service.ts`, se llama en los handlers de `POST /traslados/:id/despachar` y de `POST /actas/:id/despachar` (por el `traslado_id` del acta), después de `exigirPropioLogistica`.
  - Un tramo con `origen = 'flit'` y un usuario con enlace a proveedor responde 403 `DESPACHO_SOLO_FLIT`.
  - Las guardas de ruta no cambian: el proveedor sigue despachando lo suyo que sale del organismo. Va a `william`.
- **P15:** con sesión (sin `firmaEntrega`), el handler **descarta** el `entregaNombre` del cuerpo antes de llamar al servicio, y el servicio pone `ctx.username`, que es lo que ya hace hoy cuando no viene. Así ni `flito-logistica.service.ts` (S1) ni el ciclo cambian. Con `firmaEntrega` (la cola vieja), todo sigue como hoy. El Zod conserva `entregaNombre` opcional para no romper clientes viejos.
- **Test P1:** `tramos-sesion.test.ts`: el 403 del proveedor sobre un tramo desde FLIT por las dos rutas, el proveedor despachando lo suyo desde el organismo, y el `entregaNombre` del cuerpo ignorado con sesión.

### G13 — Anular la programación `[DECIDIDO-EQUIPO P13]`

- **No hay ruta nueva.** Se usa la que existe: `POST /api/flito/logistica/traslados/:id/anular`, solo para `registrado` (es decir, antes del despacho), con sus guardas y su `{ motivo }`.
- **Delta:**
  1. en un tramo `origen = 'flit'`, los documentos vuelven a `en_flit`. `danny` verifica `anularTraslado`: si hoy los deja en otro estado, se corrige ahí;
  2. aviso `entrega_anulada` al mensajero del acta, dentro de la transacción y con push; `patearDespachoPush()` tras el commit (§4).
  3. en la misma transacción, el push de `entrega_programada` del mismo tramo y mensajero que siga `pendiente` (p. ej. en reintento) se cierra sin enviar con `no_aplica`, el cierre terminal del despacho para lo que no se manda (`descartarPushPendientes`): si saliera después, su `tag` taparía al de la anulación (decisión del equipo, 2026-12-13).
- Si `anularTraslado` vive en un archivo de S1, el aviso va en el handler, con su propia transacción después del commit (falla abierto, con el fallo en el log).
- **UI:** «Anular programación» en la fila del acta `generada` con `tramo.eventoOrigen = 'entrega_programada'`, con el modal de motivo de `ModalAnularViaje.tsx`.
- **Test P1:** `en-flit.test.ts`: anular devuelve los documentos a «En FLIT», crea el aviso con push, y tras el despacho responde el 409 de hoy.

### G14 — «Recoger en FLIT y entregar» en `MiRutaDto` (P9)

En `packages/shared-types/src/flito-logistica-recogida.ts`, tras B2a y junto a `MiRutaDto`:

```ts
export interface RecogerEnFlitDto {
  trasladoId: string; actaId: string; companiaNombre: string | null;
  direccionEntrega: string | null; programadaEn: string;
  documentos: RutaDocumento[];
}
// MiRutaDto gana:   recogerEnFlit?: RecogerEnFlitDto[]           (lista aparte; `entregas` sigue saliendo de actas `despachada`)
// RutaEntrega gana: origen?: 'organismo' | 'flit' | null         («Desde FLIT»; null: acta sin traslado)
```

- **De dónde:** tramos `registrado`, con `origen = 'flit'` y `evento_origen = 'entrega_programada'`, cuya acta `generada` tiene como `mensajero_id` al usuario. Con `operaAjenas`, todos los de su alcance, como `entregas`. Sin contacto.
- **Cómo, sin tocar S1:** el handler de `/mi-ruta` (`flito-logistica.routes.ts:152`) responde `completarRutaFlit(await miRuta(ctx), ctx)`. La función vive en `flito-logistica-flit.service.ts`, agrega `recogerEnFlit` y pone el `origen` de cada entrega con una consulta por `trasladoId`. Los dos campos siempre viajan; son opcionales solo en el tipo (§0.4.4).
- **Caché offline (B2b, S1):** está resuelta en el delta de S1 (l.369). La caché guarda una lista explícita de campos permitidos de `MiRutaDto` (`generadoEn`, `paradas` y `motivosLlegada`), así que `recogerEnFlit` no entra aunque se añada después.
- **`FlitoRuta.tsx` (reparto del 2026-12-13, S1 ↔ S2, por delegación de David; sustituye al acuerdo del 2026-12-12):** todo el «Mi ruta» del §10.2 lo hace **B4-UI**, sobre B2b y B3U, junto con «Dónde entregar» de B4 (§7 de `docs/ux/logistica-direcciones-15021.md`). Eso incluye:
  - el componente y el montaje de la tarjeta «Recoger en FLIT y entregar»;
  - la etiqueta «Desde FLIT»;
  - el vacío nuevo de «Entregas»;
  - «Sin dirección»;
  - `LlegadaFlitForm` fuera del recorrido, con «Esperando confirmación de FLIT».

  Ni B2b ni B3U montan nada de esto. N2 entrega el dato (`recogerEnFlit`, `origen`), y B4-UI amplía el DTO con la copia del acta (municipio, indicaciones, contacto y teléfono), que va en la misma fila de `logPiiAccess`.
- **PII (AGENTS.md §16):** `companiaNombre` sale de `clients.name` (no hay copia en el acta), así que, con tarjetas, `GET /mi-ruta` registra `registrarAccesoCliente` (`search`, `['name']`, una fila por tarjeta), como R7 y «En camino». La dirección de una tarjeta cuenta en la fila de `logPiiAccess` de B2a (`direccion_entrega`), con `recoger_en_flit=<n>` en el motivo solo si hay; sin tarjetas, el motivo de B2a no cambia.
- **Test P1:** `en-flit.test.ts`: el handler (`completarRutaFlit(miRuta(ctx), ctx)` y los dos registros) y `completarRutaFlit` real con un `exec` doble (`recogerEnFlit` propio, ajeno con `operaAjenas`, y `entregas[].origen`). En pg (`db/flito-logistica.flit.pg.test.ts`): programar deja la tarjeta en la ruta del mensajero programado y en la de nadie más; despachada, es una entrega con `origen = 'flit'`.
- **`MiRutaDto` no existe en develop:** lo crea B2a. Regla acordada con S1: **lo cablea el bloque que mergee segundo**.
  - Si B2a ya está en `develop` cuando N2 cierre, G14 va al final de N2.
  - Si no, lo cablean B2a o B2b, leyendo los tramos `registrado` de N2 con el contrato de «De dónde».

### G15 — Errores y códigos

`…/flito-logistica-traslados.errors.ts` (F0) suma, sobre `TrasladoLogisticaError`:

| Clase | HTTP | `codigo` | Extra (solo ids) |
|---|---|---|---|
| `DocumentoNoPendienteError` | 409 | `DOCUMENTO_NO_PENDIENTE` | `{ documentos: LlaveDocumento[] }` |
| `DocumentoEnOtError` | 409 | `DOCUMENTO_EN_OT` | `{ documentos: LlaveDocumento[] }` |
| `TrasladoNoEnRutaError` | 409 | `TRASLADO_NO_EN_RUTA` | `{ trasladoIds }` |
| `RecepcionVaciaError` | 422 | `RECEPCION_VACIA` | — |
| `ExcepcionFueraDeRecepcionError` | 422 | `EXCEPCION_FUERA_DE_RECEPCION` | `{ documentoIds }` |
| `TrasladoNoEnTransitoError` | 409 | `TRASLADO_NO_EN_TRANSITO` | — |
| `DespachoSoloFlitError` | 403 | `DESPACHO_SOLO_FLIT` | — |

- **Se reusan,** con el código de la clase tal cual (F0 lo copia): `ProveedorLogisticaRequeridoError` (422), `TrasladoCompaniaMixtaError` (422 `TRASLADO_COMPANIA_MIXTA`), `LtYaEnTrasladoError` (409 `LT_YA_EN_TRASLADO`), `LtNoEnFlitError`, `MensajeroNoAsignableError` (422), `TrasladoNoEncontradoError` (404) y `TrasladoEstadoNoAdmisibleError`.
- **shared-types:** `CODIGOS_ERROR_FLIT`, con los nuevos y los reusados, para que la UI elija el copy por `codigo` y nunca por texto. El cuerpo es `{ error, codigo, …extra }`, como hoy.
- **Zod:** 400 `DATOS_INVALIDOS` en todo el router nuevo.

### G16 — Motivos del sistema en la UI (§10.3) `[HUECO-S1]`

- La semilla `correo_externo` y la protección vienen de N1 y B2a (`esSistema`, G6 de B2). `TabMotivosLlegada.tsx` lo cambia B2b (S1): B3U **no** lo toca.
- Con dos motivos del sistema, el texto por motivo del §10.3 necesita saber cuál es cuál, y B2 decidió que la `clave` no viaja.
- **Por defecto**, un texto común: «FLITO lo pone solo. No se puede renombrar ni desactivar.». Si S1 quiere el texto por motivo, la `clave` viaja: es un cambio de G6 de B2 y lo decide S1.

## 3. Endpoints

`IK` = `Idempotency-Key` con `conIdempotencia`. Base `/api/flito/logistica/flit`:

| Método y ruta | Guardas | Cuerpo → respuesta | Errores (HTTP `codigo`) |
|---|---|---|---|
| `GET /en-camino` | `soloSinEnlaceOProveedor()` · `logistica.consola.ver` | → `EnCaminoDto` (`no-store`) | 401, 403 |
| `POST /recepciones` | `soloSinEnlace()` · `logistica.flit.recibir` · `trasladoCicloLimiter` · IK | `RecibirEnFlitCuerpo` → `RecepcionDto` | 400 `DATOS_INVALIDOS`; 409 `TRASLADO_NO_EN_RUTA`; 422 `RECEPCION_VACIA`, `EXCEPCION_FUERA_DE_RECEPCION` |
| `POST /recepciones/correo` | `soloSinEnlace()` · `logistica.flit.recibir` · `trasladoRegistrarLimiter` · IK | `RecepcionCorreoCuerpo` → `RecepcionDto` | 400; 409 `DOCUMENTO_EN_OT`, `DOCUMENTO_NO_PENDIENTE`; 422 proveedor requerido\*, `TRASLADO_COMPANIA_MIXTA` |
| `GET /en-flit` | `soloSinEnlaceOProveedor()` · `logistica.consola.ver` | → `EnFlitDto` (`no-store`; sin tarifa al proveedor) | 401, 403 |
| `GET /companias/:companiaId/mensajeros` | `soloSinEnlaceOProveedor()` · `logistica.traslado.registrar` | → `MensajerosEntregaDto` | 404 `COMPANIA_NO_ENCONTRADA` |
| `POST /entregas-programadas` | `soloSinEnlaceOProveedor()` · `logistica.traslado.registrar` · `trasladoRegistrarLimiter` · IK | `ProgramarEntregaCuerpo` → `TrasladoCreadoDto` | 400; 409 no en FLIT\*, `LT_YA_EN_TRASLADO`; 422 `TRASLADO_COMPANIA_MIXTA`, mensajero no asignable\* |
| `POST /salidas-externas` | `soloSinEnlace()` · `logistica.traslado.registrar` · `trasladoRegistrarLimiter` · IK | `SalidaExternaCuerpo` → `TrasladoCreadoDto` | 400; los 409 y el 422 de compañía de programar |
| `POST /lineas/aplicar-tarifa` | `soloSinEnlace()` · `logistica.traslado.registrar` · `trasladoRegistrarLimiter` · IK | `AplicarTarifaCuerpo` → `AplicarTarifaDto` | 400 |
| `POST /traslados/:id/entregado-transportadora` | `soloSinEnlace()` · `logistica.actas.entregar` · `trasladoCicloLimiter` · IK | `{}` → `EntregadoTransportadoraDto` | 404 `TRASLADO_NO_ENCONTRADO`; 409 `TRASLADO_NO_EN_TRANSITO` |

\* Código de la clase existente (G15).

Rutas existentes que cambian (base `/api/flito/logistica`, salvo Finanzas):

| Ruta | Guardas | Cambio | Errores nuevos |
|---|---|---|---|
| `GET /mi-ruta` | sin cambio | `recogerEnFlit` y `entregas[].origen` (G14) | — |
| `GET /actas` | sin cambio | `tramo` por fila (G11) | — |
| `POST /traslados/:id/despachar` y `POST /actas/:id/despachar` | sin cambio de ruta | P14 en el handler; P15: `entregaNombre` de la sesión (G12) | 403 `DESPACHO_SOLO_FLIT` |
| `POST /traslados/:id/anular` | sin cambio | Desde FLIT: documentos a `en_flit` y aviso (G13) | — |
| `GET /api/finanzas/tramites/:id/viajes-logistica` | sin cambio | `LineaTrasladoLogistica` ampliada (G10) | — |
| `POST /traslados` («Registrar viaje») | sin cambio | Camino manual: sin tarifa sigue en 422 | — |

**PII en la URL (AGENTS §14):** ninguna ruta lleva placa, cédula ni nombre. En el path solo van uuid o el id entero interno de la compañía. «En FLIT» filtra en el navegador, y las llaves y los ids van en el body.

## 4. Avisos por evento

Todos con `ref: { tipo: 'traslado', id: trasladoId }`, `companiaId` y `cantidad` (los documentos del evento), dentro de la transacción del negocio.

| Evento | Servicio | `tipo` | `clave` | `proveedorLogisticaId` | `usuarioIds` | Push |
|---|---|---|---|---|---|---|
| Recepción de un mensajero (G2), por tramo con algo recibido | `recibirDeMensajero` | `llegada_flit` | `llegada_flit:<trasladoId>:<ref>` (`ref` = uuid de la petición: una recepción posterior del mismo tramo también avisa) | el estampado en el tramo | — | no |
| Recepción por correo (G3), por compañía | `recibirPorCorreo` | `llegada_flit` | `llegada_flit:<trasladoId>` | `null`: solo Operaciones (§3.11) | — | no |
| Programar entrega (G6) | `programarEntrega` | `entrega_programada` | `entrega_programada:<trasladoId>` | el de la compañía (RN-AL2) | `[mensajeroId]` | sí |
| Lo recoge un tercero (G7) | `registrarSalidaExterna` | `entregado` | `entregado:<trasladoId>` | el de la compañía | — | no |
| Anular la programación (G13) `[P13]` | `anularTraslado` | **`entrega_anulada`** (nuevo) | `entrega_anulada:<trasladoId>` | el de la compañía | `[mensajero del acta]` | sí |

- **Sin aviso** (la tabla del §3.11 no los lista; supuesto que no cambia el comportamiento pedido): la paquetería, el despacho (también con cambio de mensajero), «La transportadora entregó» y «Aplicar tarifa».
- **La patada**, solo en los eventos con push:

```ts
const r = await db.transaction(async (tx) => {
  /* … negocio … */
  const a = await encolarAvisoLogistica(tx, evento);
  return { dto, push: a.pushPendientes };
});
if (r.push > 0) patearDespachoPush();   // tras el commit, dentro del callback de conIdempotencia: la réplica no patea (el barrido de 60 s cubre)
return { body: r.dto };
```

**Qué cambia en la pieza P** (solo con P13; los nueve tipos de hoy y sus reglas no cambian):
- `packages/shared-types/src/flito-avisos.ts`: `'entrega_anulada'` en `TIPOS_AVISO_LOGISTICA`, y `RUTA_AVISO_LOGISTICA.entrega_anulada = '/flito/ruta'`.
- `apps/api/src/modules/flito-avisos/flito-avisos.escritura.ts`:
  - `DESTINATARIOS_AVISO_LOGISTICA.entrega_anulada = { grupos: [], pushExplicitos: true }`;
  - RN-AL3 de la cabecera: «… de `ot_asignada`, `entrega_programada` y `entrega_anulada`».
- El CHECK `flito_avisos_usuario_tipo_chk`, en la parte 3 de la 0368. Si David decide P13 antes de abrir el PR de la pieza P, va en la 0364 y la parte 3 sobra.
- El texto del push y de la campana por tipo, sin PII («Se anuló una entrega desde FLIT: <compañía>, N documentos»), donde la pieza P los tenga.

## 5. Migraciones

### 0368 — `0368_flito_logistica_flit.sql` (F0): una sola migración para N2

**Reserva:** reservada como 0366, numerada 0368 al integrar. Todo lo de N2 va aquí, en tres partes idempotentes.

**Parte 1 — permisos.** No crea tablas. La función nueva es una sola: **`logistica.flit.recibir`** («Recibir en FLIT»: confirmar con su usuario lo que llega con un mensajero o por correo).
- **Roles:** solo `admin` (ADR-0022 AC2, diseño §8). El resto lo concede el panel. Ni `proveedor` (la ruta es `soloSinEnlace()`) ni `operaciones` (no existe).
- **Patrón 0357:**
  - `INSERT … ON CONFLICT (codigo) DO UPDATE … WHERE … IS DISTINCT FROM`;
  - reparto con `JOIN permisos_roles` (un ambiente sin el rol recibe 0 filas) y `ON CONFLICT DO NOTHING`;
  - la cadena del padre a `admin` si le falta.
- **Datos de la fila:** `modulo`, `tipo`, `padre_codigo`, `nivel` y `orden` se copian en F0 de la fila hermana `logistica.actas.despachar` (precedentes 0281 y 0284). Si 1a sembró `logistica.recogida.*` con el generador del árbol (`npm run permisos:seed -w apps/api -- --arbol …`), la función se suma a ese nodo y se regenera. Si 1a lo hizo a mano, también a mano.
- **Se reusan:** `logistica.consola.ver`, `logistica.traslado.registrar`, `logistica.actas.entregar`, `logistica.actas.despachar`, `logistica.traslado.anular`, `logistica.actas.listar` y `logistica.ruta.ver`.
- **Tipos:** si los códigos de función están tipados en shared-types, F0 suma el nuevo.

**Partes 2 y 3 (condicionales):** dentro de la misma 0368, idempotentes.
- **Parte 2 (P4, si David la mantiene):** `flito_logistica_traslado_lts` gana `no_llego_motivo varchar(300) NULL`, `no_llego_por_id integer NULL → users` y `no_llego_en timestamptz NULL`, con `ADD COLUMN IF NOT EXISTS`. Un CHECK de todo o nada (`ck_flito_log_traslado_lts_no_llego`), en `DO $$ … pg_constraint …`. Drizzle: `apps/api/src/db/schema/flito-logistica-traslados.ts`.
- **Parte 3 (P13):** solo si David aprueba P13 **después** de abrir el PR de la pieza P. Si lo aprueba antes, `entrega_anulada` entra directamente en la 0364 de P y esta parte no existe. Cambios: `DROP CONSTRAINT IF EXISTS flito_avisos_usuario_tipo_chk`, y luego `ADD … CHECK (tipo IN (<los de hoy>, 'entrega_anulada')) NOT VALID` y `VALIDATE`. Si el CHECK está declarado en Drizzle, también `apps/api/src/db/schema/flito-avisos.ts`.

**Numeración:** 0368, el siguiente libre en `develop` al integrar, tras la 0367 de B2a (AGENTS.md Modo Feature 10). Ninguna migración de N2 depende de que otra se haya aplicado antes: no usa columnas ni tablas de B2a. P6: ese SQL, dos veces, sobre la BD local ya migrada. Revisa `albert`.

## 6. Archivos por bloque

**Orden:**
1. **F0** (un solo agente, en serie), en una rama apilada sobre N1 ya commiteado, con 1a (PR #954) y B2a en `develop`; la pieza P también, para la parte B.
2. **`danny` ∥ `jiwoon`**, cada uno en su worktree desde F0, despachados en el **mismo** mensaje (AGENTS Modo Feature 10).
3. **Dos PR del mismo Feature**, porque mezcla API de riesgo con UI: N2 primero y B3U después, en cadena apilada.

Ningún archivo aparece en `danny` y en `jiwoon` a la vez.

### F0 (contrato, migraciones y stubs)

- `packages/shared-types/src/flito-logistica-tramos.ts`: G1–G9 y `CODIGOS_ERROR_FLIT` (N1 ya lo exporta en `index.ts`; F0 lo verifica)
- `packages/shared-types/src/flito-logistica.ts`: `TramoDeActaDto` y `ActaFilaLogistica.tramo` (G11)
- `packages/shared-types/src/flito-viajes-logistica.ts`: `LineaTrasladoLogistica` (G10)
- `packages/shared-types/src/flito-logistica-recogida.ts`: `RecogerEnFlitDto`, `MiRutaDto.recogerEnFlit` y `RutaEntrega.origen` (G14). Solo si B2a ya está en `develop`; si no, lo cablea el bloque que mergee segundo (G14)
- `packages/shared-types/src/flito-avisos.ts` y `apps/api/src/modules/flito-avisos/flito-avisos.escritura.ts`: `entrega_anulada`. Solo con P13; espera a la pieza P (su `Record` es exhaustivo, sin la entrada no compila)
- `apps/api/src/db/migrations/0368_flito_logistica_flit.sql` (partes 2 y 3 condicionales), más `apps/api/src/db/schema/flito-logistica-traslados.ts` (P4) y `flito-avisos.ts` (P13, si aplica)
- `…/flito-logistica-traslados.errors.ts` (G15)
- `…/flito-logistica-flit.routes.ts` (nuevo): Zod, guardas, limitadores, IK y stubs 501
- `apps/api/src/app.ts`: `app.use('/api/flito/logistica/flit', conAlcance('logistica', flitoLogisticaFlitRoutes))` antes de la línea 356
- `contracts/openapi/flito-api.v1.yaml`: regenerado con `npm run contrato:generar`, nunca a mano
- **Cierre del F0:** si `tsc` de API o web marca un consumidor exhaustivo de un tipo cambiado (un `Record` por concepto o por tipo de aviso), F0 le suma la entrada mínima, sin lógica, y lo declara. Ese archivo pasa luego a su dueño sin solaparse.

### `danny` (N2: servicios y rutas)

- `…/flito-logistica-flit.service.ts` (nuevo): lecturas (G1, G4, G5), `recibirDeMensajero` (G2), entregado-transportadora (G8), aplicar tarifa (G9), `conTramoDeActa` (G11), `exigirDespachoDesdeFlitSinEnlace` (G12) y `completarRutaFlit` (G14)
- `…/flito-logistica-tramos-auto.service.ts` (nuevo): `recibirPorCorreo` (G3), `programarEntrega` (G6) y `registrarSalidaExterna` (G7). Eventos → `crearTramo` + avisos
- `…/flito-logistica-flit.routes.ts`: de stubs a handlers
- `…/flito-logistica.routes.ts`: solo los handlers de `/mi-ruta`, `/actas` y los dos despachar (G11, G12, G14)
- `…/flito-logistica-traslados.service.ts`: `anularTraslado` (G13), si vive ahí
- `apps/api/src/modules/finanzas/finanzas.service.ts` (G10)
- El texto del push de `entrega_anulada`, en el archivo de la pieza P que lo tenga (solo con P13 y si F0 no lo tocó)
- **Tests P1** (lista explícita, nunca el directorio): `tramos-auto.test.ts` (nuevo), `en-flit.test.ts` (nuevo) y `tramos-sesion.test.ts` (de N1, extendido), más `finanzas.viajes-logistica.test.ts` de N1, que debe seguir verde
- **No toca:** `flito-logistica.{service,consulta,base,recogida,escaneo,mensajeros}.ts`, `schema/flito-logistica.ts` ni el núcleo de N1

### `jiwoon` (B3U)

- **Ya, tras F0:**
  - `apps/web/src/lib/logisticaTramosApi.ts` (nuevo, patrón `lib/informes.ts`). La cabecera `Idempotency-Key`: si `api.ts` no la admite, se exporta **un** helper desde `api.ts`; nunca `export *`
  - `apps/web/src/lib/tramos.ts` (nuevo, puro): copy por `codigo`, chip de días, `componerDireccionLibre` (C1) y conteo por tramo
  - `components/flito/logistica/en-camino/`: `EtapaEnCamino.tsx`, `ModalNoLlego.tsx` y `ModalRecepcionCorreo.tsx`
  - `components/flito/logistica/en-flit/`: `EtapaEnFlit.tsx`, `ModalProgramarEntrega.tsx`, `ModalSalidaExterna.tsx` y `BloqueDireccion.tsx` (B4-UI lo reemplaza por `SelectorDireccion`). La tarjeta «Recoger en FLIT» pasó a B4-UI (reparto del 2026-12-13).
  - `components/flito/logistica/ModalDespacharActa.tsx`: sin lienzo ni nombre, mensajero programado preseleccionado, «Entrega en» y «Programada» desde `tramo`
  - `components/flito/logistica/TabActas.tsx`: «Despachar», «Recibir en «En camino»» (con un callback que conecta 1b), el subtítulo de origen, «La transportadora entregó» (P7), «Anular programación» (P13) y sin «Despachar» al proveedor en lo que sale de FLIT (P14)
  - `apps/web/src/pages/tarifas/PanelLogistica.tsx` (tercera tarifa; N1 ya tocó `lib/tarifas.ts`: se rebasea, no se reescribe)
  - `apps/web/src/components/finanzas/PanelViajesLogistica.tsx` y `lib/viajesLogisticaReporte.ts` si cuenta viajes (G10)
- **Espera a 1b:** `apps/web/src/pages/FlitoLogistica.tsx` (pestañas y navegación), la ficha de ayuda de logística (skill `flit-ayuda-flito`) y `apps/web/e2e/tests/flito-logistica-en-flit.spec.ts`.
- **Pasó a B4-UI (reparto del 2026-12-13):**
  - `apps/web/src/pages/FlitoRuta.tsx`: el montaje de la tarjeta «Recoger en FLIT», la etiqueta «Desde FLIT» (`entregas[].origen`) y el vacío nuevo de «Entregas» (G14);
  - `components/flito/ruta/LlegadaFlit.tsx` y `components/flito/ruta/PasoEntrega.tsx` (§10.2);
  - el copy del §10.2 en `apps/web/src/lib/viajesCliente.ts`.
- **No toca:** `components/flito/ruta/*`, `logistica/hoy/*`, `TabMotivosLlegada.tsx` (G16, lo cambia S1 en B2b) ni `FilaViajeLogistica.tsx` (G10, P5 confirmado por S1: no cambia).

### Para S1 (fuera de N2 y B3U)

- **`FlitoRuta.tsx`:** solo si B3U sale antes que B2b. Si no, lo hace B3U (G14).
- **La caché offline de la ruta:** resuelta con la lista explícita de campos permitidos del delta de S1 (G14).
- **`TabMotivosLlegada.tsx`:** el texto de los dos motivos del sistema (G16).
- **No proyectar** en `listarActas()` ni en `miRuta()` campos con los nombres `tramo`, `origen` o `recogerEnFlit`, que completa N2 (R6).

## 7. Riesgos

- **R1. El sello.** `LineaTrasladoLogistica` es también el tipo del sello de la liquidación. Los campos nuevos son opcionales, `precio` admite `null` y `totalTraslados` suma solo liquidables. El test es bloqueante: un sello viejo se lee igual y el total no cambia (subcobro o sobrecobro silencioso, §13.6).
- **R2. Recepción parcial (P4).** El tramo queda `en_ruta` con líneas ya `entregado`. La devolución y la entrega no tocan el estado, el acta ni el cobro de esas líneas. **Dueño (decisión del equipo, 2026-12-13; ADR-0039 §6.3):** cuando el acta del tramo se cierra, por una recepción (G2) o por una devolución, todo documento cuya línea quede `entregado` (está en FLIT) pasa al proveedor vigente, igual que las devueltas: los dos caminos dan el mismo dueño. `pasarAlProveedorVigente` corre con el acta ya cerrada (abierta, `sinActaAbierta` lo dejaría fuera). Se prueba en `db/flito-logistica.flit.pg.test.ts` (R2 + D2, los dos cierres).
- **R3. El candado del pool en el correo** compite con el envío y el lote de 1a. El orden del §3.12 es obligatorio (pool → documentos `ORDER BY id`), o hay interbloqueo.
- **R4. `anularTraslado`** está pensado para tramos que salen del organismo. En uno desde FLIT podría dejar los documentos en un estado que no es `en_flit`.
- **R5. P14 rompe al proveedor** que hoy despache desde FLIT (403 nuevo). Antes de promover, `tarhos` lo comprueba con una consulta de solo lectura en PDN. Va a `william`.
- **R6. Composición en el handler** (`/actas`, `/mi-ruta`). Si S1 cambia `listarActas()` o `miRuta()`, el completado de N2 sigue por id. Que S1 no proyecte campos con los mismos nombres.
- **R7. La dirección de la ficha.**
  - Si `clients.address` y `clients.city` están cifradas o marcadas PII en `clients.pii.ts`, se leen con su helper y la lectura registra `logPiiAccess` (falla abierto). Si no, no. Lo decide `william`.
  - La dirección viaja al proveedor de esa compañía: es dato de la empresa, no del titular.
- **R8. La firma del tercero** es biométrica: falla cerrado, cifrado en reposo como la del receptor, y nunca va a logs ni a `audit()`.
- **R9. La caché offline de B2:** resuelto. S1 la implementa con una lista explícita de campos permitidos, así que `recogerEnFlit`, que lleva la dirección, nunca entra.
- **R10. Bundle.** `logisticaTramosApi.ts` solo lo importan componentes lazy, nunca el shell ni `api.ts`. `npm run check:bundle`: el chunk de /login tiene 32 KB gzip.
- **R11. Tipo de aviso nuevo.** Sin el CHECK, `encolarAvisoLogistica` falla dentro de la transacción y **tumba la anulación**. Lo cubre el test de anular con aviso.
- **R12. Topes.** `flito-logistica.routes.ts` y el techo de 800 líneas: solo cambian handlers que ya existen, y todo lo nuevo va al router nuevo.
- **R13. «Aplicar tarifa» con la vigente de hoy (C2):** un viaje de noviembre cobra la tarifa de diciembre.

## 8. Lo que el F0 deja probado y notas operativas

**F0 (salida real pegada en su HANDOFF):**
1. `npm run build -w packages/shared-types` y `npm run test:shared-types`.
2. El grep de usos en `apps/web` (regla 7) de `LineaTrasladoLogistica`, `ActaFilaLogistica`, `MiRutaDto`, `RutaEntrega` y `TipoAvisoLogistica`.
3. La 0368 aplicada dos veces sobre la BD local ya migrada (P6), con la fila de `admin`. Se avisa que se tocó la BD.
4. `NODE_OPTIONS=--max-old-space-size=8192 npm run build:api`, `npm run typecheck -w apps/web` y `npm run lint`.
5. **Montaje y guardas** en `en-flit.test.ts`:
   - `GET /api/flito/logistica/flit/en-camino` llega al router nuevo (stub 501), no al general;
   - 401 sin token, 403 con enlace a compañía, 403 del proveedor en cada `soloSinEnlace()`, y 400 con cuerpo inválido en cada POST.
6. `npm run contrato:generar` sin diff pendiente.

**Notas:**
- **`danny`:**
  - P1 = los tres archivos de test, nunca el directorio (en `flito-logistica` serían cientos de tests seriales);
  - P8: 8 llamadas de reconocimiento; `Reconocimiento: N` en el HANDOFF;
  - antes de rebasear sobre N1, confirmar `crearTramo`, `precioTramoDe` e `insertarFirmaSesion` con `git show`.
- **`jiwoon`:**
  - los 4 estados de cada vista (spec §11);
  - copy por `codigo`, nunca el error crudo;
  - la maqueta `docs/ux/maquetas/epica-15021-tramos-en-flit/` es la referencia visual (su `mocks.ts` no es contrato: los tipos son los de F0);
  - `check:bundle` y el servidor de Vite cerrado antes del HANDOFF (P10).
- **`william`:** rutas nuevas, P14, la firma del tercero y la dirección de la ficha (R5, R7, R8).
- **`albert`:** la 0368.

## 9. ADR: no aplica

Extiende ADR-0062 ((b) tramos con medio y cobro, (d) eventos → tramos, (e) confirmación con sesión e (i) avisos) y el diseño principal, sin precedente nuevo. Si `william` pide formalizar P14 (despacho restringido por origen del tramo, no por ruta), el ADR lo decide el Líder Técnico.
