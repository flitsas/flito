// Consulta de soportes (documentos) para enseñarlos, vengan del flujo que vengan.
//
// Nació dentro de finanzas.routes como el cuerpo de GET /tramites/:id/soportes, y se saca aquí
// porque las mismas listas hacen falta desde tres pantallas más —Gestión de trámites, el detalle
// de un SOAT y el detalle de un impuesto— y cada una entra con un rol distinto. Lo que cambia
// entre ellas es QUIÉN puede pedirlas y con qué frontera, que es cosa de la ruta; lo que NO debe
// cambiar es cómo se arma la lista. Dos copias de este armado se separan en cuanto una gane un
// origen nuevo y la otra no, y el síntoma es un documento que existe y no se ve.
//
// Todas las URLs son enlaces firmados y con caducidad (`/api/files?...`): el storage no se expone.

import { and, asc, eq, inArray, isNotNull, notInArray, sql } from 'drizzle-orm';
import {
  EstadoComprobante, EstadoSoat, TipoSoporte, type CambioSoporteVista, type HeredadoDe,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import {
  flitoComprobantes, flitoConciliacionLineas, flitoDerechosTramite, flitoImpuestos, flitoLogisticaActas,
  flitoLogisticaDocumentos, flitoSoat, flitoSoportes, flitoTramites, siigoFacturaTramites,
} from '../../db/schema.js';
import { firmarDescargaEntidad } from '../../services/storage.js';
import { impuestosCompartidosConTramite } from '../../modules/flito-impuestos/impuesto-hermanos.js';
import { soporteVigente } from './soporte-vigente.js';
import type { Lector } from './soportes-cambiabilidad.js';

/** Un documento listo para enseñar: con su enlace ya firmado. */
export interface SoporteVista {
  id: string;
  /**
   * De qué flujo viene: soat · impuesto · derecho · logistica · factura_electronica · conciliacion ·
   * comprobante. Lo usa la UI para agrupar.
   */
  origen: string;
  tipo: string;
  nombreArchivo: string;
  url: string;
  subidoEn: string;
  /**
   * Épica #14783: qué se puede hacer con él (Reemplazar/Eliminar) — solo en las 3 entradas de Gestión y sin enlace
   * (`conCambio` de `soportes-cambiabilidad.ts`). Finanzas, derechos y comprobantes no lo reciben.
   */
  cambio?: CambioSoporteVista;
  /**
   * Épica #14783 D5: trámite origen del registro compartido/heredado (misma compañía), o null si es propio. Solo con
   * `soportesDeTramite(…, { conHermanos: true })` (Gestión de trámites sin enlace).
   */
  heredadoDe?: HeredadoDe | null;
}

/** Del más reciente al más antiguo: lo último cargado es lo que se viene a mirar. */
function ordenar(soportes: SoporteVista[]): SoporteVista[] {
  return soportes.sort((a, b) => b.subidoEn.localeCompare(a.subidoEn));
}

/**
 * HU #13362 (AC9) — tipos que NUNCA salen en la lista general de soportes, para ningún rol ni origen:
 * los documentos adicionales del alta de SOAT se leen solo por su propia ruta, con su propia función.
 */
export const TIPOS_SOPORTE_FUERA_DE_LISTA: readonly string[] = [TipoSoporte.DOCUMENTO_ADICIONAL_SOAT];

/**
 * Soportes de `flito_soportes` que cuelgan de un registro concreto (SOAT, impuesto o derecho).
 *
 * Solo los VIGENTES (`soporteVigente()`, Épica #14783): los descartados en la cola de revisión no son evidencia de nada,
 * y los retirados por Reemplazar/Eliminar/reversa se consultan aparte, como evidencia.
 *
 * `tipos` acota la lectura a los tipos que el actor puede ver (`null` = sin recorte, los once roles
 * internos). Va en la CONSULTA y no solo en un filtro posterior por la razón que la HU #11913 dejó
 * escrita para el comprobante PSE: no se lee lo que no se va a devolver. Quien llama sigue filtrando
 * además en memoria, y esa redundancia es deliberada — así la garantía no depende de que este
 * `where` siga aquí, y se puede afirmar sin una base de datos real.
 */
async function porRegistro(
  columna: typeof flitoSoportes.soatId | typeof flitoSoportes.impuestoId
    | typeof flitoSoportes.derechoId | typeof flitoSoportes.siigoFacturaId,
  registroId: string,
  origen: string,
  tipos: readonly string[] | null = null,
): Promise<SoporteVista[]> {
  const filas = await db.select({
    id: flitoSoportes.id, tipo: flitoSoportes.tipo, nombreArchivo: flitoSoportes.nombreArchivo,
    storageKey: flitoSoportes.storageKey, subidoEn: flitoSoportes.subidoEn,
  }).from(flitoSoportes)
    .where(and(
      eq(columna, registroId),
      soporteVigente(),
      notInArray(flitoSoportes.tipo, [...TIPOS_SOPORTE_FUERA_DE_LISTA]),
      ...(tipos === null ? [] : [inArray(flitoSoportes.tipo, [...tipos])]),
    ));
  return filas.map((f) => ({
    id: f.id, origen, tipo: f.tipo, nombreArchivo: f.nombreArchivo,
    url: firmarDescargaEntidad(f.storageKey), subidoEn: f.subidoEn.toISOString(),
  }));
}

/**
 * Soportes que un comprobante de la puerta universal APLICÓ a este trámite (Feature #12606, HU #12633).
 *
 * Es el camino por el que llegan los documentos que NO tienen columna propia en `flito_soportes`:
 * los honorarios y la documentación adjunta de logística no cuelgan de un `soat_id`, un `impuesto_id`
 * ni un `derecho_id`, así que `porRegistro` no los alcanza y, sin esta consulta, un pago aplicado
 * existía y no se veía — el mismo síntoma que la cabecera de este archivo advierte.
 *
 * **Qué fila se enseña.** `COALESCE(soporte_aplicado_id, soporte_id)`: si el comprobante venía en un
 * consolidado y se recortó, el HIJO (la página que se aplicó); si no, el original. Consultar solo
 * `soporte_id` mostraría el archivo entero de N pagos en vez de la página de este trámite (AC1).
 *
 * **Solo `aplicado`.** Un comprobante pendiente todavía no es de nadie y uno descartado no es
 * evidencia de nada; ninguno de los dos tiene `tramite_id` firme (AC3). El `descartado = false` de
 * `flito_soportes` se mantiene además por coherencia con `porRegistro`.
 *
 * **Lo que ya sale por FK NO se repite.** Un SOAT aplicado por comprobante deja `soat_id` en el
 * soporte hijo (HU #12629), así que `porRegistro` ya lo devuelve con `origen: 'soat'`; quien llama
 * deduplica por `id` antes de sumar lo de aquí (AC2). Esta función no lo sabe ni debe saberlo: solo
 * responde «qué aplicó un comprobante».
 *
 * `tipos` acota la lectura en la CONSULTA, con la misma firma y por la misma razón que `porRegistro`:
 * no se lee lo que no se va a devolver. `null` = sin recorte (los roles internos).
 */
export async function soportesDeComprobantesAplicados(
  tramiteId: string,
  tipos: readonly string[] | null = null,
): Promise<SoporteVista[]> {
  const filas = await db.select({
    id: flitoSoportes.id, tipo: flitoSoportes.tipo, nombreArchivo: flitoSoportes.nombreArchivo,
    storageKey: flitoSoportes.storageKey, subidoEn: flitoSoportes.subidoEn,
  }).from(flitoComprobantes)
    .innerJoin(
      flitoSoportes,
      eq(flitoSoportes.id, sql`COALESCE(${flitoComprobantes.soporteAplicadoId}, ${flitoComprobantes.soporteId})`),
    )
    .where(and(
      eq(flitoComprobantes.tramiteId, tramiteId),
      eq(flitoComprobantes.estado, EstadoComprobante.APLICADO),
      soporteVigente(),
      ...(tipos === null ? [] : [inArray(flitoSoportes.tipo, [...tipos])]),
    ));
  return filas.map((f) => ({
    id: f.id, origen: 'comprobante', tipo: f.tipo, nombreArchivo: f.nombreArchivo,
    url: firmarDescargaEntidad(f.storageKey), subidoEn: f.subidoEn.toISOString(),
  }));
}

/**
 * Comprobante del pago PSE de la boleta en la que este SOAT se concilió (HU #11678, AC3).
 *
 * El puente son tres saltos —`flito_conciliacion_lineas.soat_id` → `boleta_id` →
 * `flito_soportes.conciliacion_boleta_id`— porque el comprobante cuelga de la BOLETA: la financiera
 * paga una boleta que agrupa N SOAT y el portal emite un solo archivo. Es exactamente el mismo caso
 * que la factura electrónica, que tampoco cuelga del trámite sino de la factura, y se resuelve igual.
 *
 * `conciliada_en IS NOT NULL` no es decoración: una línea sin sellar es una fila de un cuadre que
 * todavía no movió un peso, y su boleta puede acabar descartada. Solo el pago consumado tiene
 * comprobante que enseñar.
 *
 * **La frontera del GESTOR no se decide aquí.** La aplica `detalle()` de SOAT antes de llegar a esta
 * función, devolviendo 404 y no 403 (AC4). Lo que sí se decide aquí es **qué rol tiene derecho a ver
 * este bloque**, que es otra pregunta y se resuelve en `soportesDeSoat`.
 */
async function comprobanteDeConciliacion(soatId: string): Promise<SoporteVista[]> {
  const filas = await db.select({
    id: flitoSoportes.id, tipo: flitoSoportes.tipo, nombreArchivo: flitoSoportes.nombreArchivo,
    storageKey: flitoSoportes.storageKey, subidoEn: flitoSoportes.subidoEn,
  }).from(flitoConciliacionLineas)
    .innerJoin(
      flitoSoportes,
      eq(flitoSoportes.conciliacionBoletaId, flitoConciliacionLineas.boletaId),
    )
    .where(and(
      eq(flitoConciliacionLineas.soatId, soatId),
      isNotNull(flitoConciliacionLineas.conciliadaEn),
      eq(flitoSoportes.tipo, TipoSoporte.COMPROBANTE_PSE),
      soporteVigente(),
    ));
  return filas.map((f) => ({
    id: f.id, origen: 'conciliacion', tipo: f.tipo, nombreArchivo: f.nombreArchivo,
    url: firmarDescargaEntidad(f.storageKey), subidoEn: f.subidoEn.toISOString(),
  }));
}

/**
 * Quién puede ver el comprobante del pago PSE dentro de la lista de un SOAT (HU #11678, AC5).
 *
 * `auditor` **no está**, y esa ausencia es el arreglo de un bloqueante. `GET /flito/soat/:id/soportes`
 * está abierta a `admin`, `proveedor` y `auditor`, y `buscarConAcceso` solo aplica frontera de
 * pertenencia cuando el rol es `proveedor`: para auditoría no filtra nada. Sin esta lista, colgar el
 * comprobante de esa respuesta le daba a `auditor` el comprobante de CUALQUIER boleta conciliada con
 * solo conocer el id de uno de sus SOAT —y con la URL ya firmada—, que es más fácil que la puerta de
 * atrás que esta misma HU cerró en `flito-bolsas` y `flito-revisiones`.
 *
 * Manda el AC5 («proveedor y auditor → 403»), la matriz de `docs/ux/flito-conciliacion.md` y el
 * ADR-0006 §7.5: el comprobante es de Administración, Financiera y —solo el suyo— el gestor.
 * Auditoría sigue viendo todo lo demás del SOAT exactamente como antes.
 *
 * `financiera` figura aquí por coherencia con la matriz aunque hoy el router de SOAT no la admita:
 * la lista describe QUIÉN tiene derecho al dato, no por qué puerta entra.
 */
const ROLES_COMPROBANTE_PSE: readonly string[] = ['admin', 'financiera', 'proveedor'];

/** Una entrada de la allowlist del canal Cliente: qué tipo, desde qué estado, y por qué. */
export interface SoporteVisibleCliente {
  tipo: TipoSoporte;
  /**
   * `null` = visible siempre que el cliente pueda ver la solicitud. Un estado = **solo** ahí.
   *
   * Es la mitad que sostiene el AC3 de la #11916 («sin `pagado` no hay descarga»): sin este campo,
   * abrir la póliza habría sido añadir un tipo a una lista plana, y la condición de estado habría
   * acabado en un `if` de la ruta —lejos de la lista, donde nadie la ve al revisar qué se abrió—.
   */
  soloEn: EstadoSoat | null;
  /** Qué se rompe si se quita. Mismo gesto que `RutaTransversal.porque` en `frontera-enlace.ts`. */
  porque: string;
}

/**
 * Qué documentos de un SOAT puede ver una compañía CLIENTE, y desde qué estado (Feature #11912,
 * HU #11916 AC2/AC3).
 *
 * La #11913 la dejó VACÍA y escribió que la #11916 abriría la póliza «de una línea, en el sitio
 * donde se ve lo que se abre». Esto es esa línea. Sigue siendo una **allowlist** —se enumera lo que
 * SÍ, nunca lo que no—, igual que `ROLES_COMPROBANTE_PSE` unas líneas más arriba, para que un tipo
 * de soporte nuevo quede fuera por defecto sin que nadie tenga que acordarse.
 *
 * ── El hecho medido que hay que saber antes de tocar esta lista ──────────────────────────────────
 *
 * **En este sistema la póliza y «la factura del proveedor» son LA MISMA FILA.** No hay un
 * `TipoSoporte.POLIZA`: el documento que el gestor sube por `POST /:id/factura` es
 * `factura_soat`, el prompt del OCR lo llama «PÓLIZA/FACTURA DE SOAT» y de él se extraen número de
 * póliza, aseguradora, vigencia y prima. La propia HU #11916 lo nombra así en su descripción («el
 * OCR de la factura-póliza») y su AC2 pide el PDF de «la póliza cargada por OCR». Por eso abrir
 * `factura_soat` **es** el AC2, y no una ampliación de alcance.
 *
 * **Y la consecuencia que hay que asumir con los ojos abiertos:** ese PDF trae la PRIMA TOTAL, que
 * es el mismo dato que la #11913 quitó del DTO del cliente (`CAMPOS_SOLO_INTERNOS.valorPagado`,
 * «lo que FLITO pagó por la póliza, frente a lo que le factura al cliente»). El campo sigue fuera
 * de la respuesta JSON; el importe entra por el documento. Es una decisión de producto ya tomada
 * —el SOAT es del vehículo del cliente y su póliza es suya—, no un descuido de esta lista, y queda
 * escrita aquí para que quien la revise no tenga que deducirla. Si un día se quisiera lo contrario,
 * lo que hace falta es un documento distinto para el cliente, no un filtro más.
 *
 * ── Lo que NO entra, y por qué ───────────────────────────────────────────────────────────────────
 *
 *   · `comprobante_pse` — el pago de la boleta con la que FLITO concilia. Ya está fuera dos veces:
 *     por `ROLES_COMPROBANTE_PSE`, que tampoco gana `cliente` (ADR-0008 §6), y por no estar aquí.
 *   · `factura_electronica_pdf` / `_xml`, `recibo_impuesto*` — no cuelgan de un SOAT, así que hoy
 *     no pueden aparecer en esta lista; están nombrados para que quien ate uno a `soat_id` mañana
 *     tenga que venir a decidirlo aquí en vez de que se cuele.
 */
export const TIPOS_SOPORTE_VISIBLES_CLIENTE: readonly SoporteVisibleCliente[] = [
  {
    tipo: TipoSoporte.FACTURA_SOAT,
    soloEn: EstadoSoat.PAGADO,
    porque: 'Es la póliza (AC2). Antes de `pagado` no hay nada que descargar y el AC3 lo prohíbe '
      + 'expresamente: el documento existe en la fila desde que el gestor lo sube, pero mientras el '
      + 'OCR no lo haya validado no es la prueba de nada — puede acabar descartado en la cola de '
      + 'revisión y ser sustituido por otro.',
  },
  {
    tipo: TipoSoporte.FACTURA_VENTA,
    soloEn: null,
    porque: 'Es SU PROPIO adjunto: desde la HU #12080 la ÚNICA forma de que un `factura_venta` '
      + 'cuelgue de un `soat_id` es que lo subiera el propio cliente al radicar (`POST /cliente`) '
      + '— la del flujo de trámite cuelga de `flito_impuestos`, nunca de un SOAT. Sin esta entrada, '
      + 'la ficha de su solicitud no puede responder «¿qué factura tengo cargada?», que es lo único '
      + 'que le permite comprobar que adjuntó el documento correcto. No trae ningún dato de la '
      + 'operación: lo escribió él. Sin `soloEn` porque es suyo en TODO momento y no hay ningún '
      + 'estado en el que deje de serlo: condicionarlo sería esconderle su propio documento.',
  },
];

/**
 * Los tipos que este cliente puede ver AHORA, resueltos contra el estado de la solicitud.
 *
 * Se recorre la lista y no se escribe una segunda copia de la regla: el día que una entrada gane un
 * `soloEn`, la puerta se cierra sin tocar nada más.
 */
function tiposVisiblesCliente(estadoSoat: string): readonly string[] {
  return TIPOS_SOPORTE_VISIBLES_CLIENTE
    .filter((s) => s.soloEn === null || s.soloEn === estadoSoat)
    .map((s) => s.tipo);
}

/** Lo que la ruta sabe del actor y esta consulta necesita para decidir qué bloques devuelve. */
export interface ActorSoporte {
  rol: string;
  /**
   * La proyección del canal Cliente (`SoatCtx.proyeccionCliente`, HU #12875: por ENLACE). Decide la
   * allowlist `TIPOS_SOPORTE_VISIBLES_CLIENTE` para todo rol con esa proyección, no solo para el
   * literal `'cliente'` (HU #12815). Obligatorio por lo mismo que `rol`: un opcional se olvida y el
   * olvido abre.
   */
  proyeccionCliente: boolean;
  /**
   * El estado del SOAT que se está mirando, tal como lo devolvió la consulta que ya autorizó el
   * acceso (`detalle()` → `buscarConAcceso()`). **Obligatorio**, por lo mismo que `rol`: un campo
   * opcional habría dejado que el llamador siguiente se olvidara de decir en qué estado está la
   * fila, y el AC3 se apoya entero en ese dato. No se vuelve a leer de la base porque sería una
   * segunda lectura del mismo hecho, que además podría discrepar de la que autorizó.
   */
  estadoSoat: string;
}

/**
 * Comprobantes del SOAT (la factura de la aseguradora). El SOAT se ancla al VIN, no al trámite.
 *
 * Desde la HU #11678 la lista trae además el comprobante del pago PSE de la boleta que lo concilió,
 * con `origen: 'conciliacion'`. Se AÑADE, no sustituye: la factura de la aseguradora que el gestor
 * ya veía sigue en la lista y sigue con `origen: 'soat'`, que es lo que el AC3 exige literalmente.
 *
 * Sale por aquí y no por una ruta nueva (que es lo que proponía el ADR-0006 §7.5) porque el AC3 pide
 * este endpoint por su nombre, y porque la ruta que lo sirve ya resuelve la PERTENENCIA: pasa por
 * `detalle()`, o sea por la frontera del gestor, y devuelve enlaces firmados.
 *
 * **`actor` es obligatorio y no tiene valor por defecto.** Un opcional habría hecho que el bloque
 * más sensible de la lista se incluyera por olvido —que es exactamente cómo se coló el bloqueante—;
 * exigirlo obliga a cada llamador nuevo a decidir a quién está sirviendo. Y la consulta ni se emite
 * cuando el rol no tiene derecho: no se lee lo que no se va a devolver.
 *
 * Desde la HU #11916 `actor` lleva además el ESTADO del SOAT, y por la misma razón: para el
 * `cliente` la lista de tipos depende de él (la póliza solo en `pagado`, AC2/AC3). Los otros once
 * roles no lo miran — su recorte por tipo sigue siendo `null`, «lo de siempre».
 */
export async function soportesDeSoat(
  soatId: string, actor: ActorSoporte,
): Promise<SoporteVista[]> {
  // `null` = sin recorte por tipo (los 11 roles internos: ven lo de siempre). Para el `cliente` es
  // la allowlist RESUELTA CONTRA EL ESTADO, y si en este estado no le toca ningún tipo la consulta
  // ni se emite — no se lee lo que no se va a devolver, el mismo criterio que ya aplica la línea de
  // abajo con el comprobante PSE. Esa rama no es teórica: basta con vaciar la lista, o con que un
  // día todas las entradas lleven `soloEn`.
  const tiposVisibles = actor.proyeccionCliente ? tiposVisiblesCliente(actor.estadoSoat) : null;
  const [propios, conciliacion] = await Promise.all([
    tiposVisibles !== null && tiposVisibles.length === 0
      ? Promise.resolve([] as SoporteVista[])
      : porRegistro(flitoSoportes.soatId, soatId, 'soat', tiposVisibles),
    // Un rol externo nunca, aunque su código coincidiera con uno de la lista (HU #12815).
    !actor.proyeccionCliente && ROLES_COMPROBANTE_PSE.includes(actor.rol) ? comprobanteDeConciliacion(soatId) : [],
  ]);
  const visibles = tiposVisibles === null ? propios : propios.filter((s) => tiposVisibles.includes(s.tipo));
  return ordenar([...visibles, ...conciliacion]);
}

/** Comprobantes del impuesto (el recibo del organismo). */
export async function soportesDeImpuesto(impuestoId: string): Promise<SoporteVista[]> {
  return ordenar(await porRegistro(flitoSoportes.impuestoId, impuestoId, 'impuesto'));
}

/** Comprobantes del derecho de tránsito (el recibo del organismo). */
export async function soportesDeDerecho(derechoId: string): Promise<SoporteVista[]> {
  return ordenar(await porRegistro(flitoSoportes.derechoId, derechoId, 'derecho'));
}

/**
 * TODOS los documentos de un trámite, vengan del origen que vengan, en una sola respuesta.
 *
 * Aquí no se elige: se devuelve lo que haya. Lo que no exista simplemente no aparece. Devuelve
 * `null` —y no una lista vacía— cuando el trámite no existe, para que la ruta pueda distinguir
 * «no hay documentos» de «ese trámite no es de este sistema» y responder 404.
 *
 * Los tres primeros viven en `flito_soportes`; logística guarda los suyos aparte —la foto del
 * documento entregado y el acta firmada— y por eso se consultan por separado (HU #11025).
 *
 * Épica #14783 (D5) — `conHermanos: true` (solo Gestión de trámites SIN enlace): añade los soportes vigentes de los
 * impuestos compartidos con este trámite (hermanos de la MISMA compañía, `impuestosCompartidosConTramite`) con
 * `origen: 'impuesto'`, y marca `heredadoDe` en los del impuesto y del SOAT (null si son propios). Default `false`:
 * finanzas y el resto ven lo de siempre.
 */
export interface OpcionesSoportesTramite { conHermanos?: boolean }

/** D5: origen del SOAT = el trámite ligado más antiguo; `heredadoDe` solo si no es este y es de la misma compañía. */
export async function heredadoDelSoat(
  soatId: string, tramiteId: string, companiaId: number | null, lector: Lector = db,
): Promise<HeredadoDe | null> {
  const [o] = await lector.select({ id: flitoTramites.id, idFlit: flitoTramites.idFlit, companiaId: flitoTramites.companiaId })
    .from(flitoTramites).where(eq(flitoTramites.soatId, soatId))
    .orderBy(asc(sql`COALESCE(${flitoTramites.fechaCreacionFlit}, ${flitoTramites.createdAt})`), asc(flitoTramites.id)).limit(1);
  if (!o || o.id === tramiteId || companiaId === null || o.companiaId !== companiaId) return null;
  return { tramiteId: o.id, idFlit: o.idFlit };
}

export async function soportesDeTramite(tramiteId: string, opciones: OpcionesSoportesTramite = {}): Promise<SoporteVista[] | null> {
  const conHermanos = opciones.conHermanos === true;
  const [t] = await db.select({
    soatId: flitoTramites.soatId, impuestoId: flitoImpuestos.id, derechoId: flitoDerechosTramite.id,
    companiaId: flitoTramites.companiaId,
  }).from(flitoTramites)
    .leftJoin(flitoSoat, eq(flitoTramites.soatId, flitoSoat.id))
    .leftJoin(flitoImpuestos, eq(flitoImpuestos.tramiteId, flitoTramites.id))
    .leftJoin(flitoDerechosTramite, eq(flitoDerechosTramite.tramiteId, flitoTramites.id))
    .where(eq(flitoTramites.id, tramiteId)).limit(1);

  if (!t) return null;

  const salida: SoporteVista[] = [];

  // Logística: la foto del documento entregado y el acta de entrega con sus firmas. No están en
  // `flito_soportes` porque nacen del flujo de entrega, no de una carga de comprobantes.
  const docsLogistica = await db.select({
    id: flitoLogisticaDocumentos.id, tipo: flitoLogisticaDocumentos.tipo,
    foto: flitoLogisticaDocumentos.fotoStorageKey, createdAt: flitoLogisticaDocumentos.createdAt,
    actaPdf: flitoLogisticaActas.pdfStorageKey, actaEn: flitoLogisticaActas.createdAt,
    actaId: flitoLogisticaActas.id,
  }).from(flitoLogisticaDocumentos)
    // HU #14109: solo el acta de la compañía (`punto='cliente'`); la de organismo es multi-compañía y no se expone aquí.
    .leftJoin(flitoLogisticaActas, and(eq(flitoLogisticaDocumentos.actaId, flitoLogisticaActas.id), eq(flitoLogisticaActas.punto, 'cliente')))
    .where(eq(flitoLogisticaDocumentos.tramiteId, tramiteId));

  const actasVistas = new Set<string>();
  for (const d of docsLogistica) {
    if (d.foto) {
      salida.push({
        id: d.id, origen: 'logistica', tipo: d.tipo, nombreArchivo: `${d.tipo}.jpg`,
        url: firmarDescargaEntidad(d.foto), subidoEn: d.createdAt.toISOString(),
      });
    }
    // Un acta cubre varios documentos del mismo trámite: se lista una sola vez.
    if (d.actaPdf && d.actaId && !actasVistas.has(d.actaId)) {
      actasVistas.add(d.actaId);
      salida.push({
        id: d.actaId, origen: 'logistica', tipo: 'acta_entrega', nombreArchivo: 'Acta de entrega.pdf',
        url: firmarDescargaEntidad(d.actaPdf), subidoEn: (d.actaEn ?? d.createdAt).toISOString(),
      });
    }
  }

  if (t.soatId) {
    const delSoat = await porRegistro(flitoSoportes.soatId, t.soatId, 'soat');
    const heredadoDe = conHermanos ? await heredadoDelSoat(t.soatId, tramiteId, t.companiaId) : undefined;
    salida.push(...(conHermanos ? delSoat.map((s) => ({ ...s, heredadoDe })) : delSoat));
  }
  if (t.impuestoId) {
    const propios = await porRegistro(flitoSoportes.impuestoId, t.impuestoId, 'impuesto');
    salida.push(...(conHermanos ? propios.map((s) => ({ ...s, heredadoDe: null })) : propios));
  }
  if (conHermanos) {
    for (const c of await impuestosCompartidosConTramite(db, tramiteId)) {
      if (c.impuestoId === t.impuestoId) continue;
      const heredadoDe: HeredadoDe = { tramiteId: c.tramiteDuenoId, idFlit: String(c.idFlitDueno ?? '') };
      salida.push(...(await porRegistro(flitoSoportes.impuestoId, c.impuestoId, 'impuesto')).map((s) => ({ ...s, heredadoDe })));
    }
  }
  if (t.derechoId) salida.push(...await porRegistro(flitoSoportes.derechoId, t.derechoId, 'derecho'));

  // El PDF y el XML de la factura electrónica (HU #11335). Se consultan aparte y no con los otros
  // tres porque el trámite no los alcanza por una columna suya: cuelgan de la factura, y el puente
  // es `siigo_factura_tramites`. Solo las VIVAS —una factura fallida se reintenta y sus documentos,
  // si existieran, no son el soporte de nada.
  //
  // Que salgan por aquí es además lo que resuelve el permiso (AC6): las dos rutas que sirven esta
  // lista ya exigen acceso a Gestión de trámites o al reporte de costos, y la URL es un enlace
  // firmado con caducidad, igual que la de los demás soportes. No hay una ruta de descarga nueva
  // que proteger, que es exactamente lo que se buscaba.
  const facturas = await db.select({ facturaId: siigoFacturaTramites.facturaId })
    .from(siigoFacturaTramites)
    .where(and(
      eq(siigoFacturaTramites.tramiteId, tramiteId),
      eq(siigoFacturaTramites.activo, true),
    ));
  for (const f of facturas) {
    salida.push(...await porRegistro(flitoSoportes.siigoFacturaId, f.facturaId, 'factura_electronica'));
  }

  // Lo que un comprobante de la puerta universal aplicó a este trámite (HU #12633). Va DESPUÉS de
  // los bloques por FK y deduplicado por `id` a propósito: un SOAT aplicado por comprobante ya salió
  // arriba con `origen: 'soat'` porque su soporte hijo lleva `soat_id`, y debe seguir saliendo así
  // —una vez— (AC2). Lo que entra por aquí es lo que ninguna FK alcanza: honorarios y documentación.
  const yaListados = new Set(salida.map((s) => s.id));
  for (const s of await soportesDeComprobantesAplicados(tramiteId)) {
    if (!yaListados.has(s.id)) salida.push(s);
  }

  return ordenar(salida);
}
