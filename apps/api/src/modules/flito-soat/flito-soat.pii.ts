// FLITO SOAT — registro de acceso a datos personales (Ley 1581 art. 17, AGENTS.md §16).
//
// La cola y el detalle de SOAT devuelven `compradores[].nombreCompleto` y
// `compradores[].numeroDocumento` —la CÉDULA del propietario del vehículo— además de la placa y el
// VIN, y el módulo `flito-soat` no llamaba a `logPiiAccess` en ningún punto: `grep -c logPiiAccess`
// sobre el módulo daba 0 mientras `clients/`, `drivers/`, `flito-comparendos/`,
// `flito-conciliacion/` y `pesv/` sí registran. Es la misma deuda que cerró `clients.pii.ts` para el
// padrón, en un módulo que además acaba de ganar un lector EXTERNO (el rol `cliente`, Feature
// #11912): a partir de esta HU, «¿quién consultó mis datos?» puede tener por respuesta una empresa
// tercera, y esa respuesta tiene que estar escrita.
//
// Existe aparte del router por el mismo motivo que `flito-conciliacion.pii.ts` y
// `flito-comparendos.pii.ts`, que son sus precedentes exactos: son dos endpoints que devuelven lo
// mismo, y si cada uno arma su llamada a `logPiiAccess` por su cuenta, `resource_tipo` y
// `campos_accedidos` acaban escritos de dos maneras distintas y el log deja de ser consultable —que
// es lo único que un registro de acceso tiene que ser (ADR-0006 §7.5).
//
// ── Lo que NO va aquí ────────────────────────────────────────────────────────────────────────────
//
// No sustituye a `audit()`: la bitácora responde «quién CAMBIÓ qué» —el envío al gestor, el rechazo,
// la carga de la factura— y esto responde «quién MIRÓ datos personales». Las mutaciones de este
// router siguen anotándose con `audit()` y no se registran aquí: quien las hace ya recibió el dato
// por la lectura que las precede.
//
// `GET /:id/historial` y `GET /:id/soportes` tampoco entran, y no es un olvido: el historial
// devuelve estados y motivos —y desde esta HU ni siquiera el nombre del empleado cuando pregunta un
// cliente— y los soportes devuelven nombres de archivo y enlaces firmados. Ninguno proyecta una
// columna personal del titular. Registrar ahí escribiría una fila de «acceso a datos personales»
// por cada despliegue de un acordeón, sin que nadie haya mirado a nadie.

import type { Request } from 'express';
import { logPiiAccess } from '../../shared/pii-audit.js';
import { hmacPlaca, hmacVin, tokenPii } from '../../shared/utils/crypto.js';
import { CAMPOS_PII_COLA_EXPORT } from '../../shared/export/cola-flito-excel.js';

/** `resource_tipo` de una lectura de SOAT. Mismo literal con el que `audit()` anota las escrituras. */
export const RECURSO_SOAT = 'flito_soat';

/**
 * Columnas personales que la cola y el detalle entregan, con el nombre que tienen en la BASE.
 *
 * Se usan los nombres de columna y no los del DTO (`nombre_completo`, no `nombreCompleto`) por lo
 * mismo que el resto del repo: `pii_access_log` tiene que poder cruzarse con la tabla real, no con
 * la forma de una pantalla.
 *
 *   · `nombre_completo` y `numero_documento` (`flito_compradores`) — nombre y CÉDULA del propietario.
 *   · `tipo_documento` — QUÉ documento es esa cédula (`CC`, `NIT`, `PP`, `CE`), resuelto desde
 *     `flit_raw->>'tipo'` (HU #11947). El DTO lo publica por comprador desde esta HU, así que entra
 *     aquí en la misma edición, que es la regla que este archivo se aplica dos párrafos más abajo.
 *     Es un dato del titular y no un formato: `CE` dice que quien figura es extranjero.
 *   · `placa` y `vin` (`vehicles`) — identifican indirectamente a ese propietario. Es la misma
 *     clasificación que ya hace `flito-conciliacion.pii.ts` con la placa y la que sostiene la regla
 *     14 de AGENTS.md, que las mantiene fuera de cualquier path y de cualquier query string.
 *
 * La lista describe lo que estas DOS rutas devuelven y nada más. Un campo declarado que la ruta no
 * entrega fue un bloqueante en su día y no se repite: quien añada una columna personal a la
 * proyección de `cola()`/`detalle()` la añade aquí en la misma edición.
 */
export const CAMPOS_PII_SOAT = ['nombre_completo', 'numero_documento', 'tipo_documento', 'placa', 'vin'] as const;

/**
 * Columnas personales que entrega el EXPORT a Excel de la cola (HU #11909, HU #11934).
 *
 * Es una lista APARTE de `CAMPOS_PII_SOAT` y no una ampliación de aquella, por el criterio que este
 * mismo archivo fija dos párrafos más arriba: la lista de una acción describe lo que ESA acción
 * devuelve, y declarar de más ya fue un bloqueante. La cola y el detalle no entregan el correo, el
 * celular ni la dirección del propietario; el archivo sí, y hasta la HU #11909 eso no constaba en
 * ninguna parte.
 *
 * **La HU #11934 le devuelve `nombre_completo`, que la #11909 le había restado.** Aquella resta era
 * correcta para su hoja —once columnas, ninguna era el nombre— y dejó de serlo en cuanto el archivo
 * ganó `NombrePila`, `Apellidos` y `RazonSocial`: mantenerla haría que `pii_access_log` mintiera por
 * omisión exactamente en el dato que la HU añade, que es el argumento con el que se quitó. Que el
 * nombre venga ahora de `flito_tramites.flit_raw` y no de `flito_compradores.nombre_completo` no
 * cambia nada: esto declara QUÉ dato personal salió del perímetro, no de qué columna se leyó.
 *
 * Se construye SOBRE `CAMPOS_PII_SOAT` —sin restarle nada— para que las dos no puedan separarse si
 * mañana se renombra una columna. El vocabulario compartido con la cola de Impuestos, que exporta
 * exactamente la misma hoja, vive en `shared/export/cola-flito-excel.ts`.
 */
export const CAMPOS_PII_SOAT_EXPORT = [
  ...CAMPOS_PII_SOAT,
  ...CAMPOS_PII_COLA_EXPORT.filter((c) => !(CAMPOS_PII_SOAT as readonly string[]).includes(c)),
] as const;

/**
 * Épica #14821 (R3): lo que lee el export de SOAT SIN `propietario: true`. Quita las columnas del titular
 * (nombre, documento, contacto, domicilio) y deja las del vehículo (placa, VIN, motor, serie), que sí salen.
 */
const CAMPOS_TITULAR_EXPORT = [
  'nombre_completo', 'nombres', 'apellidos', 'razon_social', 'numero_documento', 'tipo_documento',
  'correo', 'celular', 'direccion', 'ciudad', 'municipio', 'departamento',
] as const;
export const CAMPOS_PII_SOAT_EXPORT_SIN_PROPIETARIO = CAMPOS_PII_SOAT_EXPORT
  .filter((c) => !(CAMPOS_TITULAR_EXPORT as readonly string[]).includes(c));

/** Épica #14821 (B1): lo que la cola de SOAT entrega SIN `propietario`: placa y VIN del vehículo, no el titular. */
export const CAMPOS_PII_SOAT_SIN_PROPIETARIO = CAMPOS_PII_SOAT
  .filter((c) => !(CAMPOS_TITULAR_EXPORT as readonly string[]).includes(c));

/**
 * Columnas personales que **el DETALLE de una fila del canal Cliente** entrega (HU #11966).
 *
 * Es una TERCERA lista y no una ampliación de {@link CAMPOS_PII_SOAT}, por el criterio que este
 * archivo se aplica desde su primera línea: la lista describe lo que ESA lectura devuelve, y
 * declarar de más ya fue un bloqueante. El detalle de una fila de TRÁMITE sigue declarando
 * `CAMPOS_PII_SOAT` y ni una columna más, porque no entrega ni una columna más.
 *
 * Lo que la clave `propietarioCanal` añade sobre la lista de la cola: el nombre PARTIDO
 * (`nombres`/`apellidos`/`razon_social`), el contacto (`correo`, `celular`, `direccion`) y el
 * DOMICILIO (`municipio`, `departamento`). Son datos que hasta esta HU no salían por ninguna ruta de
 * lectura del módulo —solo por el `.xlsx`— y que ahora se sirven para que la subsanación no obligue
 * a reteclearlos a ciegas.
 *
 * ── El alcance NO es `GET /:id`, y decirlo así sería falso ──────────────────────────────────────
 *
 * Esta lista la CONSUME `GET /:id`, que es la única lectura pura del detalle y la única que escribe
 * una línea con ella. Pero el cuerpo que la lleva —`propietarioCanal`— sale de `detalle()`, y
 * `detalle()` es también lo que devuelven SIETE rutas de mutación a través de `responderDetalle`
 * (`flito-soat.routes.ts`): `:id/rechazar`, `:id/reactivar`, `:id/reversar`, `:id/proveedor`,
 * `:id/asumir-operaciones`, `:id/devolver-gestor` y `POST /:id/factura` (esta vía
 * `cargarFactura`, que termina en `return detalle(...)`). Para una fila del canal en `solicitado`,
 * la respuesta de esas siete lleva las diez columnas de aquí.
 *
 * **Ninguna de las siete escribe en `pii_access_log`, y es correcto**: caen en la exención que este
 * mismo archivo declara en su cabecera —las mutaciones se anotan con `audit()`, y quien las ejecuta
 * ya recibió el dato en la lectura que las precede—. Se deja escrito porque la frase anterior decía
 * «`GET /:id`» y quien la leyera concluiría que el detalle del canal solo viaja por ahí.
 *
 * Al GESTOR del proveedor no le llegan por ninguna de esas siete: `propietarioDelCanal` corta por
 * `esGestor` antes de consultar, así que su `propietarioCanal` es `null`. Lo que sí recibe es el
 * `.xlsx` de la cola; ver el docblock de `propietarioDelCanal`.
 */
export const CAMPOS_PII_SOAT_DETALLE_CANAL = [
  ...CAMPOS_PII_SOAT,
  'nombres', 'apellidos', 'razon_social', 'correo', 'celular', 'direccion', 'municipio', 'departamento',
] as const;

export interface AccesoSoat {
  /**
   * `search` = la cola (un tramo). `read` = un SOAT concreto. `export` = el `.xlsx` de la cola.
   *
   * `export` es un valor propio y no un `search` con más filas: los agregados de
   * `/api/privacy/pii-access/stats` distinguen «alguien miró una pantalla» de «alguien se llevó un
   * archivo fuera del perímetro», y son dos hechos con consecuencias distintas para un titular que
   * pregunte por el artículo 17.
   */
  accion: 'read' | 'search' | 'export';
  /**
   * Qué columnas se entregaron, cuando no son las de la cola.
   *
   * Sin este parámetro, el export tendría que armar su propia llamada a `logPiiAccess` y el módulo
   * volvería a tener dos formas de escribir `resource_tipo` — que es exactamente lo que este archivo
   * existe para evitar. Por defecto, {@link CAMPOS_PII_SOAT}.
   */
  campos?: readonly string[];
  /**
   * Marcador del desenlace, cuando la lectura corrió pero no entregó nada (el 422 del export).
   *
   * Va DELANTE del resto en el motivo porque `motivo` se recorta por el final: sin él, la línea del
   * export rechazado por el tope sería indistinguible de una búsqueda cualquiera, y el dato con el
   * que ADR-0004 promete recalibrar el tope quedaría sesgado justo en la cola que se quiere medir.
   */
  resultado?: string;
  /**
   * El uuid del SOAT leído, en el detalle.
   *
   * `pii_access_log.resource_id` es `integer` y `flito_soat.id` es uuid, así que el identificador
   * viaja en `motivo`, que es texto — el mismo apaño que `flito-conciliacion.pii.ts` documenta. Va
   * el uuid y no la placa: la placa es justo uno de los campos que este registro protege y no puede
   * acabar guardada como el MOTIVO de su propia lectura.
   */
  soatId?: string | null;
  /** Cuántas filas se entregaron. Una página de 50 no es la misma lectura que un detalle. */
  filas?: number;
  /**
   * QUÉ archivo salió, cuando `accion: 'export'` ya no significa una sola cosa (HU #11910).
   *
   * Desde esta HU el módulo exporta dos cosas distintas: el `.xlsx` de la cola —once columnas con
   * cédula, correo, teléfono y dirección— y el ZIP de comprobantes, que publica la PLACA en el
   * nombre de cada entrada y los documentos dentro. Son dos hechos con consecuencias distintas para
   * un titular que pregunte por el artículo 17, y sin este campo las dos líneas del `pii_access_log`
   * serían indistinguibles: mismo `accion`, mismo `resource_tipo`, y solo `campos_accedidos` para
   * adivinar.
   *
   * **La ausencia significa el `.xlsx` de la cola**, que era el único export del módulo hasta ahora:
   * así la ruta de la HU #11909 no tiene que cambiar para seguir diciendo la verdad.
   */
  archivo?: 'zip_soportes';
}

/** `pii_access_log.motivo` es `varchar(200)`: pasarse sería un 22001 en vez de un rastro. */
const MOTIVO_MAX = 200;

/**
 * Deja constancia de una lectura de SOAT.
 *
 * Es `await` y no fuego-y-olvido a propósito, como en los otros dos módulos: `logPiiAccess` ya es
 * best-effort —atrapa su propio error y nunca tumba la operación—, así que esperar cuesta una
 * inserción y garantiza que el rastro está escrito ANTES de que la respuesta salga.
 */
export async function registrarAccesoSoat(req: Request, acceso: AccesoSoat): Promise<void> {
  const partes = [
    // Primero el marcador: `motivo` se recorta por el final y esto es lo que hace la línea
    // reconocible cuando el export no llegó a entregarse.
    acceso.resultado ? `resultado=${acceso.resultado}` : null,
    acceso.archivo ? `archivo=${acceso.archivo}` : null,
    acceso.soatId ? `soat ${acceso.soatId}` : null,
    acceso.filas === undefined ? null : `filas=${acceso.filas}`,
  ].filter((p): p is string => p !== null);

  const motivo = `Lectura de SOAT${partes.length > 0 ? ` — ${partes.join(' · ')}` : ''}`;

  await logPiiAccess(req, {
    resourceTipo: RECURSO_SOAT,
    // Ver la nota de `soatId`: el uuid no cabe en una columna integer, así que va en el motivo.
    resourceId: null,
    accion: acceso.accion,
    camposAccedidos: [...(acceso.campos ?? CAMPOS_PII_SOAT)],
    motivo: motivo.slice(0, MOTIVO_MAX),
  });
}

// ── Canal Cliente: la preconsulta al RUNT (Feature #11912, HU #11914) ────────────────────────────

/**
 * Columnas personales que devuelve `POST /cliente/preconsulta`.
 *
 * Es una lista DISTINTA de `CAMPOS_PII_SOAT` y no una copia por descuido: aquí no se lee ninguna
 * fila de FLITO —la solicitud todavía no existe—, se consulta el RUNT y se devuelve lo que responde.
 * Placa y VIN siempre; el nombre del propietario solo cuando el RUNT lo trae, y por eso el registro
 * lo declara caso a caso en vez de afirmar siempre que se accedió a él.
 *
 * **La lista NO cambia con la HU #12090, y merece una frase porque la entrada sí cambió.** Desde esa
 * HU la preconsulta recibe solo el VIN —ya no la placa ni el documento del propietario— pero sigue
 * DEVOLVIENDO placa y VIN: la placa dejó de ser el eco de la petición y pasó a ser el dato que trae
 * el registro, que es exactamente el tipo de divulgación que esta lista existe para declarar. Quitar
 * `placa` de aquí porque «ya no se teclea» haría que el registro subdeclarara lo que la respuesta
 * entrega.
 *
 * `numero_documento` sigue sin estar, y ahora por partida doble: la preconsulta ni lo recibe ni lo
 * devuelve. Esta lista es de columnas ACCEDIDAS en la respuesta, no de las que viajan de ida. El
 * alta sí lo persiste, y esa ruta es una MUTACIÓN —queda en `audit_logs`, no aquí—, por la misma
 * división que explica la cabecera de este archivo.
 */
export const CAMPOS_PII_PRECONSULTA = ['placa', 'vin'] as const;
const CAMPO_PROPIETARIO = 'nombre_completo';
/** El dato que estrena el 200 de la preconsulta con la renovación anticipada (HU #12212). */
const CAMPO_VENCIMIENTO_SOAT = 'fecha_vencimiento_soat';

/**
 * Los datos del SOAT activo que publican el aviso `vigenciaProxima` y el `409 soat_vigente`
 * (HU #12842, RN-05 del Feature #12840): póliza, aseguradora, fechas de expedición e inicio y estado.
 *
 * El vencimiento NO está en la lista porque ya tiene su campo, {@link CAMPO_VENCIMIENTO_SOAT}, y se
 * declara aparte: en el 409 solo viaja cuando el RUNT trae la fecha.
 *
 * Consultados por VIN son dato personal (Ley 1581, art. 3.c): el RUNT liga el VIN a un propietario
 * determinable, y la póliza con sus fechas dice de ese propietario cuándo y con quién aseguró su
 * vehículo. Publicarlos sin declararlos en `campos_accedidos` dejaría el registro del artículo 17
 * sub-declarando justo en las respuestas que dicen más.
 */
export const CAMPOS_PII_SOAT_ACTIVO = [
  'poliza_soat', 'aseguradora_soat', 'fecha_expedicion_soat', 'inicio_vigencia_soat', 'estado_soat',
] as const;

/**
 * De cuál de los DOS endpoints salió la consulta al RUNT (HU #11966).
 *
 * Hasta esa HU solo la preconsulta hablaba con Kyverum dentro de la petición; el alta lo hacía
 * después del COMMIT, fuera de cualquier `req`. Desde ADR-0010 el alta también consulta, así que hay
 * dos consultas al mismo registro nacional con consecuencias distintas —una es una mirada, la otra
 * termina en una solicitud radicada— y el motivo tiene que poder distinguirlas: si las dos
 * escribieran la misma línea, «¿cuántas veces consultaron mi vehículo sin llegar a radicar nada?»
 * dejaría de tener respuesta.
 */
const MOTIVO_RUNT: Record<'preconsulta' | 'alta' | 'reintento', string> = {
  preconsulta: 'Preconsulta RUNT del canal Cliente (paso previo al alta de solicitud de SOAT)',
  alta: 'Consulta RUNT del canal Cliente durante el alta de la solicitud de SOAT',
  // HU #12998: el reintento manual de una solicitud pendiente de validar. Es una tercera consulta al
  // registro nacional con su propia consecuencia (completa, descarta o sigue esperando).
  reintento: 'Consulta RUNT del canal Cliente al reintentar una solicitud SOAT pendiente de validar',
};

/**
 * Deja constancia de una consulta al RUNT desde el canal Cliente.
 *
 * La consulta es a un registro NACIONAL sobre un vehículo que puede no ser de quien pregunta, y
 * quien pregunta es una empresa tercera: es exactamente el caso que el artículo 17 de la Ley 1581
 * quiere poder reconstruir. Va con `await` y sin identificar la placa en el motivo, por lo mismo que
 * el resto del archivo: la placa es uno de los campos que este registro protege y no puede acabar
 * guardada como el MOTIVO de su propia consulta.
 *
 * `conPropietario` se declara CASO A CASO y no siempre: el nombre solo se accede cuando el RUNT lo
 * trae y la respuesta lo publica. El alta lo pasa en `false` —su 201 es `{ id, estado }` y no
 * devuelve el nombre—, y declararlo sería declarar de más, que ya fue un bloqueante en este módulo.
 */
export async function registrarAccesoRuntCliente(
  req: Request,
  opciones: {
    /**
     * El VIN consultado, **obligatorio** (ADR-0012, «Contrato de las primitivas»). Se espera ya
     * normalizado —es `parsed.data.vin`, la salida del `preprocess` de Zod— y de todas formas
     * `hmacVin` vuelve a normalizar con la misma regla.
     *
     * Obligatorio y no opcional-con-defecto a propósito: un opcional convierte «se me olvidó
     * pasarlo» en una línea sin correlación que compila, pasa los tests y no ve nadie.
     *
     * **Renovación (HU #14017):** `null` cuando se consulta por placa y el intento no llegó a
     * devolver VIN (422/503 antes de conocerlo). Nunca se loguea la placa tecleada.
     */
    vin?: string | null;
    /**
     * La placa que DEVOLVIÓ el RUNT, cuando la devolvió (ADR-0012, «lo que NO compra» #2).
     *
     * `null` es un caso real y no una defensa teórica: desde la HU #12090 la placa es un dato de
     * salida, y esta misma HU dejó medido que el registro puede no publicarla. Sin placa no se
     * escribe su token, y eso no rompe ni el formato ni la búsqueda — cada token se busca por su
     * propio prefijo.
     *
     * Existe porque el HMAC del VIN deja fuera al titular que solo conoce su PLACA, que es como la
     * gente identifica su carro. La traducción placa→VIN por `vehicles` falla justo para la
     * población de este canal: son los vehículos que NO tienen fila ahí.
     */
    placa?: string | null;
    conPropietario: boolean;
    /**
     * ¿La respuesta llevó ADEMÁS la fecha de vencimiento del SOAT que el RUNT reporta? (HU #12212).
     *
     * Misma mecánica condicional que {@link conPropietario} y por el mismo motivo: desde esta HU el
     * 200 de la preconsulta puede divulgar un dato que antes no salía —hasta cuándo está vigente la
     * póliza de un vehículo—, y `campos_accedidos` es la columna con la que se responde al artículo
     * 17 de la Ley 1581. Si el aviso no viaja, el campo no se declara: declararlo siempre convertiría
     * el registro en una cuenta de divulgaciones que no ocurrieron, que es justo lo que la lista de
     * `intento` viene a evitar unas líneas más abajo.
     *
     * Opcional porque el alta y los intentos fallidos no lo tienen que pensar; su ausencia es
     * `false`, y `false` es «no se divulgó», que es el defecto seguro para una lista de divulgaciones.
     */
    conVigenciaProxima?: boolean;
    /**
     * Solo para un INTENTO (`resultado` presente): ¿el error publicó ADEMÁS el SOAT activo?
     * (HU #12842, RN-05 del Feature #12840).
     *
     * Es el `409 soat_vigente`: no entrega ni placa, ni VIN, ni nombre, pero sí `soatActivo` —y la
     * fecha de vencimiento cuando el RUNT la trae—. La ruta lo deriva del CÓDIGO del error, nunca
     * del mensaje. `'sin_fecha'` declara los cinco datos del SOAT activo; `'con_fecha'` suma
     * `fecha_vencimiento_soat`. Ausente, el intento sigue declarando `[]`.
     */
    soatActivoEnIntento?: 'con_fecha' | 'sin_fecha';
    motivo?: 'preconsulta' | 'alta' | 'reintento';
    /**
     * El desenlace cuando la consulta **no entregó nada** (409, 422, 503).
     *
     * Mismo parámetro y mismo criterio que {@link AccesoSoat.resultado} —«la lectura corrió pero no
     * entregó nada»—: no lo inventa esta HU.
     */
    resultado?: string;
  },
): Promise<void> {
  const intento = opciones.resultado !== undefined;

  await logPiiAccess(req, {
    resourceTipo: RECURSO_SOAT,
    resourceId: null,
    accion: 'read',
    // **Un intento fallido no accedió a ningún campo, y la columna que se llama `campos_accedidos`
    // tiene que decirlo.** Es lo que separa «se intentó» de «se accedió» sin tener que leer el
    // motivo: un 503 del RUNT caído, un 422 o un 409 no entregaron ni la placa, ni el VIN, ni el
    // nombre del propietario. Escribir la lista de siempre en esas líneas convertiría el registro en
    // una cuenta de divulgaciones que nunca ocurrieron — y es con ese registro con el que se
    // responde al artículo 17. La única excepción es el `409 soat_vigente`, que sí publica el SOAT
    // activo (HU #12842): lo declara `camposDelIntento`, y solo lo que viajó.
    camposAccedidos: intento ? camposDelIntento(opciones.soatActivoEnIntento) : camposDeLaEntrega(opciones),
    motivo: motivoRunt(opciones),
  });
}

/**
 * Los campos que una entrega REAL divulgó: los dos de siempre, más los condicionales que viajaron.
 *
 * Los dos añadidos se acumulan y no se excluyen —una respuesta puede traer propietario Y aviso de
 * vigencia—, y por eso esto es una lista que crece y no un ternario anidado, que es lo que había
 * cuando el único condicional era el propietario.
 */
function camposDeLaEntrega(opciones: { conPropietario: boolean; conVigenciaProxima?: boolean }): string[] {
  const campos: string[] = [...CAMPOS_PII_PRECONSULTA];
  if (opciones.conPropietario) campos.push(CAMPO_PROPIETARIO);
  // El aviso `vigenciaProxima` lleva `venceEl` y, desde la HU #12842, los datos del SOAT activo.
  if (opciones.conVigenciaProxima) campos.push(CAMPO_VENCIMIENTO_SOAT, ...CAMPOS_PII_SOAT_ACTIVO);
  return campos;
}

/**
 * Los campos que un intento fallido divulgó: ninguno, salvo el SOAT activo del `409 soat_vigente`
 * (HU #12842, RN-05 del Feature #12840).
 */
function camposDelIntento(soatActivo: 'con_fecha' | 'sin_fecha' | undefined): string[] {
  if (soatActivo === undefined) return [];
  const campos: string[] = [...CAMPOS_PII_SOAT_ACTIVO];
  if (soatActivo === 'con_fecha') campos.push(CAMPO_VENCIMIENTO_SOAT);
  return campos;
}

/**
 * El `motivo` de una consulta al RUNT del canal Cliente: **los tokens DELANTE, la prosa detrás**.
 *
 *     vin=v1:<32 hex> · placa=v1:<32 hex> · resultado=<codigo> · <la prosa de siempre>
 *
 * ── Por qué un HMAC y no el VIN ─────────────────────────────────────────────────────────────────
 *
 * La regla de este archivo no cambia: la placa y el VIN son datos que este registro PROTEGE y no
 * pueden acabar guardados como el motivo de su propia consulta. Lo que entra es un identificador
 * OPACO —AGENTS.md §14 lo permite—, del mismo tipo que el `soat <uuid>` que ya escriben las otras dos
 * funciones de aquí: **no estrena el patrón, lo continúa**. Y sigue siendo cuasi-PII seudonimizada y
 * no dato anónimo: con la clave y una lista de candidatos se recomputa. Sube el listón frente a un
 * volcado del log, no frente a un compromiso del entorno, y la retención de 6 años se le aplica igual.
 *
 * ── Por qué el token va PRIMERO, que es una decisión y no un gusto ──────────────────────────────
 *
 * `motivo` se recorta con `.slice(0, MOTIVO_MAX)` y el corte cae POR EL FINAL — lo dice ya
 * `registrarAccesoSoat` en su propio comentario. Un token al final es un token que, el día que
 * alguien alargue la prosa, se recorta en silencio y deja la fila correlacionando NADA con 200
 * caracteres de aspecto perfectamente sano. Delante, lo que se pierde ante un cambio de prosa es
 * prosa.
 *
 * **Presupuesto medido (ADR-0012 §2), sobre `varchar(200)`:** 163 caracteres en el caso real más
 * largo —los dos tokens y la prosa de la preconsulta— y **199** en el peor caso ARITMÉTICO, que
 * suma además el marcador `resultado=` con el código más largo del catálogo. Ese peor caso es
 * **inalcanzable por construcción y no por suerte**: un éxito nunca lleva `resultado`, y un intento
 * nunca lleva `placa` — ni podría, porque si el RUNT hubiera devuelto la placa no habría intento que
 * registrar. Se calcula igualmente porque lo que se mide es el TECHO, no lo que hoy ocurre. El
 * `slice` se conserva como red.
 *
 * ── El cálculo NO puede tumbar la petición ──────────────────────────────────────────────────────
 *
 * `hmacVin` lanza si falta `PII_HMAC_KEY` (herencia de `hmacCedula`). Hoy es casi imposible —`env.ts`
 * la exige al arrancar, sin `.optional()`— pero el orden de las llamadas hace que un `throw` aquí
 * ocurra DESPUÉS de que el servicio devolvió los datos y ANTES del `res.json`: convertiría una
 * preconsulta correcta en un 500. Si el token no se puede calcular se escribe `vin=?` y **la línea se
 * escribe igual**. Perder el identificador es una molestia; perder la fila del artículo 17 es un
 * incumplimiento — la misma distinción que `pii-audit.ts` ya tiene escrita en su `catch`.
 */
function motivoRunt(opciones: {
  vin?: string | null; placa?: string | null; motivo?: 'preconsulta' | 'alta' | 'reintento'; resultado?: string;
}): string {
  const partes: string[] = [];
  try {
    // Renovación (HU #14017): un intento puede no tener VIN todavía; la placa tecleada va como token.
    if (opciones.vin) partes.push(`vin=${tokenPii(hmacVin(opciones.vin))}`);
    if (opciones.placa) partes.push(`placa=${tokenPii(hmacPlaca(opciones.placa))}`);
  } catch {
    // Ni el valor ni el error: lo primero es PII y lo segundo es texto que aquí no aporta. Se
    // descarta lo que hubiera para no dejar media línea con un token y otro ausente por otro motivo.
    partes.length = 0;
    partes.push('vin=?');
  }
  if (opciones.resultado !== undefined) partes.push(`resultado=${opciones.resultado}`);
  partes.push(MOTIVO_RUNT[opciones.motivo ?? 'preconsulta']);

  return partes.join(' · ').slice(0, MOTIVO_MAX);
}

// ── Canal Cliente: la LECTURA OCR de la factura de venta (Feature #12073, HU #12092) ─────────────

/**
 * Columnas personales que devuelve `POST /cliente/factura/lectura`.
 *
 * Es una CUARTA lista y no una ampliación de {@link CAMPOS_PII_SOAT}, por el criterio que este
 * archivo se aplica desde su cabecera: la lista describe lo que ESA lectura devuelve, y declarar de
 * más ya fue un bloqueante aquí. Esta ruta no lee ninguna fila de FLITO —no persiste nada y la
 * solicitud puede ni existir todavía—: lo que hace es mandar el PDF del comprador a un ENCARGADO
 * EXTERNO (Anthropic) y devolver los campos personales que el modelo leyó de él. Que salgan de
 * un PDF y no de una tabla no cambia que sean datos personales de un titular que no es quien
 * pregunta, y es exactamente el hecho que el artículo 17 de la Ley 1581 quiere poder reconstruir.
 *
 * Nombres de COLUMNA (`razon_social`, no `razonSocial`) por lo mismo que el resto del archivo: el
 * registro tiene que poder cruzarse con `flito_compradores`, que es la tabla a la que estos valores
 * acabarán yendo si la solicitud se radica.
 *
 * **`placa` y `vin` ENTRAN, y no se vuelven a quitar «por limpieza».** La ruta responde la extracción
 * entera sin proyectar, así que las devuelve en cada 200: dejarlas fuera hacía que el registro
 * subdeclarara lo divulgado, que es el defecto contrario al de declarar de más y de la misma
 * gravedad. Este archivo ya las clasifica como dato personal en {@link CAMPOS_PII_SOAT} —identifican
 * indirectamente al propietario— y su criterio es uno solo: la lista dice lo que la respuesta
 * entrega. Lo que separa esta línea de una consulta a la cola no es la lista de columnas sino el
 * `motivo` («Lectura OCR de la factura de venta del canal Cliente…») y la `accion`, que son los
 * campos por los que ese registro se consulta; y mezclar tablas en una misma lista tampoco es nuevo,
 * `CAMPOS_PII_SOAT` ya combina `flito_compradores` con `vehicles`. Quien quite una de las once
 * columnas tiene que quitarla antes de la respuesta.
 */
export const CAMPOS_PII_LECTURA_FACTURA = [
  'nombres', 'apellidos', 'razon_social', 'tipo_documento', 'numero_documento',
  'direccion', 'municipio', 'departamento', 'celular',
  'placa', 'vin',
] as const;

/**
 * Deja constancia de una lectura OCR de la factura de venta del canal Cliente (AC7 de la #12092:
 * «quién pidió la lectura, cuándo y sobre qué solicitud»).
 *
 * **No se llama a `audit()`**: en este módulo la bitácora responde «quién CAMBIÓ qué», y esta ruta no
 * cambia nada — ni sube el archivo, ni escribe una fila, ni crea un soporte. Lo que hay que poder
 * reconstruir es quién MIRÓ datos personales, que es justo lo que esta tabla guarda.
 *
 * El «sobre qué solicitud» viaja en `motivo` y no en `resource_id` porque `pii_access_log.resource_id`
 * es `integer` y el id del SOAT es un uuid — el mismo apaño que ya documentan `registrarAccesoSoat` y
 * `flito-conciliacion.pii.ts`. El uuid es opaco (AGENTS.md §14 lo permite); ni la placa, ni el
 * documento, ni el VIN, ni ninguno de los valores leídos entran en el motivo: son precisamente los
 * datos que este registro protege y no pueden acabar guardados como el MOTIVO de su propia lectura.
 * Declarar `placa` y `vin` en {@link CAMPOS_PII_LECTURA_FACTURA} dice QUÉ se divulgó; el motivo sigue
 * sin llevar ningún valor, y las dos cosas son independientes.
 *
 * Sin `solicitudId` el motivo lo dice explícitamente en vez de callar: una lectura durante el alta
 * (todavía no hay fila) y una durante la subsanación (ya la hay) son dos hechos distintos, y si las
 * dos escribieran la misma línea, «¿sobre qué solicitud consultaron mis datos?» dejaría de tener
 * respuesta para la mitad de los casos.
 */
export async function registrarLecturaFacturaCliente(
  req: Request,
  opciones: { solicitudId?: string | null } = {},
): Promise<void> {
  const motivo = opciones.solicitudId
    ? `Lectura OCR de la factura de venta del canal Cliente — soat ${opciones.solicitudId}`
    : 'Lectura OCR de la factura de venta del canal Cliente — sin solicitud (alta en curso)';

  await logPiiAccess(req, {
    resourceTipo: RECURSO_SOAT,
    // Ver la nota de `soatId` en `AccesoSoat`: el uuid no cabe en una columna integer.
    resourceId: null,
    accion: 'read',
    camposAccedidos: [...CAMPOS_PII_LECTURA_FACTURA],
    motivo: motivo.slice(0, MOTIVO_MAX),
  });
}

// ── Canal Cliente: solicitudes incompletas por RUNT caído (Feature #12841, HU #12997) ────────────

/**
 * `resource_tipo` PROPIO de una lectura de `flito_soat_incompletas` (diseño §7): la incompleta no es
 * un SOAT, y anotarla como `flito_soat` mezclaría en el registro dos recursos con ids distintos.
 */
export const RECURSO_SOAT_INCOMPLETA = 'flito_soat_incompleta';

/** Lo que entrega cada fila de `…/incompletas/buscar`: el VIN y el nombre del titular (como la cola). */
export const CAMPOS_PII_INCOMPLETA_FILA = ['nombre_completo', 'vin', 'placa'] as const;

/** Lo que entrega `GET …/incompletas/:id`: el propietario completo, como el detalle SOAT del canal. */
export const CAMPOS_PII_INCOMPLETA_DETALLE = [
  'nombre_completo', 'numero_documento', 'tipo_documento', 'vin', 'placa',
  'nombres', 'apellidos', 'razon_social', 'correo', 'celular', 'direccion', 'municipio', 'departamento',
] as const;

/**
 * Deja constancia de una lectura de incompletas (AC3). Si hay VIN (el detalle), va como HMAC y
 * DELANTE, por la misma razón que en `motivoRunt`: el `slice` corta por el final. Si el token no se
 * puede calcular se escribe `vin=?` y la línea se escribe igual.
 */
export async function registrarAccesoIncompleta(req: Request, acceso: {
  accion: 'read' | 'search';
  incompletaId?: string;
  /** `null` en una renovación con RUNT caído (HU #14018): no hay VIN todavía. */
  vin?: string | null;
  /** La placa tecleada (renovación): va como token HMAC, nunca en claro. */
  placa?: string | null;
  filas: number;
  campos: readonly string[];
}): Promise<void> {
  const partes: string[] = [];
  if (acceso.vin) {
    try { partes.push(`vin=${tokenPii(hmacVin(acceso.vin))}`); } catch { partes.push('vin=?'); }
  }
  if (acceso.placa) {
    try { partes.push(`placa=${tokenPii(hmacPlaca(acceso.placa))}`); } catch { partes.push('placa=?'); }
  }
  if (acceso.incompletaId) partes.push(`incompleta ${acceso.incompletaId}`);
  partes.push(`filas=${acceso.filas}`);
  partes.push('Lectura de solicitud SOAT pendiente de validar');

  await logPiiAccess(req, {
    resourceTipo: RECURSO_SOAT_INCOMPLETA,
    // uuid: no cabe en la columna integer; va en el motivo, como en `registrarAccesoSoat`.
    resourceId: null,
    accion: acceso.accion,
    camposAccedidos: [...acceso.campos],
    motivo: partes.join(' · ').slice(0, MOTIVO_MAX),
  });
}
