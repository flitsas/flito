// FLITO Impuestos — workflow (cola, envío al gestor, estados). Porta la parte de gestión de
// packages/server/src/impuestos/impuestos.servicio.ts sobre drizzle. La carga de factura de venta
// (precondición) vive en flito-factura-venta.service.ts; la carga de recibos → Pagado llega en P3.
//
// Dos fronteras innegociables, como en SOAT: compañías que autogestionan quedan fuera SIEMPRE
// (CA-05), y un gestor de impuestos solo ve SUS organismos (CA-10) — atadura =
// flito_gestor_organismos (HU #12053), leída de BD, nunca el JWT; son VARIOS y la lista vacía
// significa que no ve nada. El gestor NUNCA ve los Pendiente.
//
// Bug #14815: la reversa manual (`reversarEnTx`) mueve la bolsa ANTES de su UPDATE (`bolsaAlReversarImpuesto`):
// desde `pagado` devuelve lo cobrado (periodo cerrado → `PeriodoCerradoError`, 409 en la ruta); hacia `pagado` cobra.

import { and, asc, desc, eq, inArray, or, sql, type SQL } from 'drizzle-orm';
import type { PgSelect } from 'drizzle-orm/pg-core';
import { db } from '../../db/client.js';
import {
  auditLogs, clients, flitoCompradores, flitoImpuestoCertificaciones, flitoImpuestos, flitoSoportes,
  flitoTramites, organismosTransitoConfig, users, vehicles,
} from '../../db/schema.js';
import { aIso } from '../../shared/utils/fecha-rango.js';
import { registrarCambio, registrarCambios } from '../../shared/historial/estado-historial.js';
import { clasificacionDeTipoFlit, expresionesFlitRaw } from '../../shared/export/cola-flito-derivados.js';
import {
  ANS_OPERATIVO, EstadoImpuesto, ESTADO_IMPUESTO_LABEL, ESTADOS_IMPUESTO_OPERATIVOS, NOMBRE_CERTIFICADOR_AUTOMATICO, SemaforoImpuesto,
  TipoSoporte, esMotivoSemaforoRojo, type AnalisisEstadoImpuesto, type ComparacionFacturaRunt,
  type DatosDocumentoFacturaImpuesto, type DireccionCompradorImpuesto, type DocumentosImpuesto,
  type EnvioComprobante, type EnvioComprobanteFlit2, type ImpuestoExcluido, type MotivoSemaforoRojo,
} from '@operaciones/shared-types';
import { CAMPOS_CONDICION, EXPR_CONDICION_IMPUESTO, condicionDeFila } from './flito-impuestos.condicion.js';
import { ImpuestoError, esGestorDeOrganismo as esGestor, fueraDelAlcanceImpuestos, type ImpuestoCtx } from './flito-factura-venta.service.js';
import { condicionAlcanceImpuesto, exigirCompaniaPropia, exigirImpuestosPropios } from './flito-impuestos.alcance.js';
import { actorVisible } from '../../shared/alcance-filas.js';
import type { AlcanceResuelto } from '../../shared/middleware/frontera-enlace.js';
import type { RegistroZip } from '../../shared/soportes/soportes-zip.js';
import { encolarAnalisis, marcarEnCursoEnTx } from './flito-impuestos.analisis.service.js';
import { bloqueDireccionDetalle, direccionFlitDe } from './flito-impuestos.direccion.js';
import { bloqueDatosDocumentoFacturaDetalle } from './flito-impuestos.documento-factura.js';
import { envioDeImpuesto, programarEnvioComprobante } from './flito-impuestos.envio-flit2.service.js';
import { exigirImpuestoVigente, TRAMITE_VIVO } from '../../shared/tramite-vigente.js';
import { condicionFiltroPrenda, type FiltroPrenda } from '../flito-tramites/flito-prenda.js';
import { habilitaSoportes } from '../flito-tramites/flito-tramites.soportes.js';
import { bolsaAlReversarImpuesto } from '../flito-bolsas/flito-bolsas.descuento-pago.js';
import { soporteVigente } from '../../shared/soportes/soporte-vigente.js';
import { conceptoAdquirido } from '../flito-adquirido.js';
import type { ConceptoAdquirido } from '@operaciones/shared-types';
import { textoConMotivo } from '../../shared/soportes/soporte-retiro.js';
import { reversarConRetiroEnTx, type OpcionesReversa } from './flito-impuestos.reversa-retiro.js';
import { condicionConcesion, conJoinsConcesion, expresionesConcesion } from '../flito-jerarquia/flito-jerarquia.concesion-sql.js';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Lo único que ve un gestor de impuestos. Pendiente NO está: su trabajo arranca al recibir el envío. */
const ESTADOS_VISIBLES_GESTOR: readonly EstadoImpuesto[] = [EstadoImpuesto.SOLICITADO, EstadoImpuesto.PAGADO];

/**
 * Los documentos de la hacienda que puede tener un impuesto (HU #12590): la liquidación del impuesto
 * (sin marca) y el pago —con marca (masiva) o el recibo de caja de ventanilla (HU #12591)—. UNA
 * constante para el `inArray`: drizzle no deduplica literales, y dos `${literal}` sueltos serían dos
 * parámetros. Sin el tipo de caja aquí, el set nunca lo traería y `documentosDe` no lo vería.
 */
const TIPOS_DOCUMENTO_IMPUESTO: readonly TipoSoporte[] = [
  TipoSoporte.RECIBO_IMPUESTO_SIN_MARCA_AGUA, TipoSoporte.RECIBO_IMPUESTO, TipoSoporte.RECIBO_CAJA_IMPUESTO,
];

/**
 * Qué documentos tiene el impuesto, a partir de los tipos de soporte no descartados que existen.
 * Pura y exportada para probarla sin base.
 */
export function documentosDe(tipos: ReadonlySet<string>): DocumentosImpuesto | null {
  const liq = tipos.has(TipoSoporte.RECIBO_IMPUESTO_SIN_MARCA_AGUA);
  const pago = tipos.has(TipoSoporte.RECIBO_IMPUESTO) || tipos.has(TipoSoporte.RECIBO_CAJA_IMPUESTO);
  if (liq && pago) return 'ambos';
  if (liq) return 'liquidacion';
  if (pago) return 'pago';
  return null;
}


/**
 * Quién entra en la cola: lo de las compañías que NO autogestionan, más lo que se desbloqueó
 * excepcionalmente (HU #10980). `COALESCE` porque la bandera del cliente es nullable.
 */
const FRONTERA_AUTOGESTION_IMP = sql`(NOT COALESCE(${clients.impuestosAutogestionable}, false)
  OR ${flitoImpuestos.excepcionAutogestion})`;

export interface ImpuestoColaItem extends ConceptoAdquirido {
  /** Épica #14821: nombre de la concesión (cabeza de red) o null («—»). Solo nombre (RN-JER-11). */
  concesion: string | null;
  id: string; tramiteId: string; idFlit: string; placa: string | null; vin: string;
  /** Vehículo y datos del trámite, homologados con las demás tablas. */
  marca: string | null; linea: string | null;
  tipoTramite: string | null; fechaAprobacion: string | null; fechaCreacion: string | null;
  estado: EstadoImpuesto; compradorNombre: string | null; compradorDocumento: string | null;
  /**
   * QUÉ documento es `compradorDocumento`: `'CC' | 'NIT' | 'PP' | 'CE' | null` (HU #11947).
   *
   * Es el código YA RESUELTO y **no el `tipo` crudo de FLIT** (`n`, `cc`, `ps`, `ce`, `otro`): la
   * tabla que traduce lo uno en lo otro vive en `shared/export/cola-flito-derivados.ts` y tiene UNA
   * sola copia en el repo (AC6). Si el crudo viajara al navegador, cada página que consume una cola
   * necesitaría la suya.
   *
   * `null` cuando el origen no lo dice (`tipo` ausente o desconocido) y también cuando no hay
   * comprador: sin propietario al que atribuírselo, un tipo de documento suelto sería un dato con
   * aspecto de cierto colgado de dos celdas vacías.
   */
  compradorTipoDocumento: string | null;
  companiaNombre: string; organismoCodigo: string; organismoNombre: string | null;
  valorLiquidado: number | null; valorPagado: number | null; marcadoPorDiferencia: boolean;
  tieneFacturaVenta: boolean; enviadoPorNombre: string | null; enviadoEn: string | null;
  /** Fecha de pago. Ya se leía de BD para el detalle; la cola la necesita para el orden cronológico. */
  pagadoEn: string | null;
  /**
   * HU #12590: cuándo se cargó la liquidación del impuesto (documento de la hacienda sin marca), o
   * `null`. Es una marca sobre `solicitado`, no un estado. No es `flito_liquidaciones.liquidado_en`.
   */
  liquidadoEn: string | null;
  /** HU #12590: qué documentos de la hacienda tiene: liquidación, pago con marca, ambos o ninguno. */
  documentos: DocumentosImpuesto | null;
  estancado: boolean; motivoRechazo: string | null; creadoEn: string;
  /** true = lo gestiona Operaciones por contingencia (HU #11155), no el gestor del organismo. */
  gestionOperaciones: boolean;
  /**
   * Certificación vigente contra el RUNT, o `null` si el registro no está certificado (HU #11168).
   *
   * Viaja en el listado y no se consulta fila a fila: la cola pagina hasta 200 registros y una
   * petición por fila para pintar una columna sería el patrón N+1 movido al navegador, con la
   * columna parpadeando mientras llegan las respuestas.
   *
   * Solo lo que la cola necesita PINTAR. El detalle campo a campo vive en el certificado PDF y en la
   * respuesta de certificar; meterlo aquí engordaría cada fila del listado con datos que la tabla no
   * muestra.
   */
  certificacion: {
    id: string; certificadoEn: string; certificadoPorNombre: string | null;
    /** HU #12830/#12832: `true` = la firmó el análisis post-envío (12828), no una persona. */
    automatica: boolean;
  } | null;
  /**
   * HU #12830: análisis post-envío factura ↔ RUNT (12825-12828). `null` = nunca encolado. Con
   * `en_curso` el `semaforo` puede ser el de la corrida anterior: quien pinta manda el `en_curso`.
   */
  analisisEstado: AnalisisEstadoImpuesto | null;
  semaforo: SemaforoImpuesto | null;
  /** Por qué el semáforo es rojo; `null` si no es rojo. La comparación campo a campo va en el detalle. */
  motivoSemaforo: MotivoSemaforoRojo | null;
  /** Épica #15142. */
  tienePrenda: boolean | null;
}

const SELECT_COLA = {
  id: flitoImpuestos.id, tramiteId: flitoImpuestos.tramiteId, idFlit: flitoTramites.idFlit,
  adquiridoEn: flitoImpuestos.adquiridoEn,
  // Homologación con las demás tablas (tipo, aprobación, creación, vehículo). El impuesto SÍ es por
  // trámite, así que aquí no hay la ambigüedad que tiene el SOAT.
  tipoTramite: flitoTramites.tipoTramite,
  fechaAprobacion: flitoTramites.fechaAprobacion,
  // La fecha de FLIT y no `created_at`, que es cuándo el sync ingirió la fila.
  fechaCreacion: sql<Date | null>`COALESCE(${flitoTramites.fechaCreacionFlit}, ${flitoTramites.createdAt})`,
  marca: vehicles.brand, linea: vehicles.model, tipoServicio: vehicles.tipoServicio,
  estado: flitoImpuestos.estado, organismoCodigo: flitoImpuestos.organismoCodigo,
  valorLiquidado: flitoImpuestos.valorLiquidado, valorPagado: flitoImpuestos.valorPagado,
  marcadoPorDiferencia: flitoImpuestos.marcadoPorDiferencia, facturaVentaFlitId: flitoTramites.facturaVentaFlitId,
  gestionOperaciones: flitoImpuestos.gestionOperaciones,
  enviadoEn: flitoImpuestos.enviadoEn, pagadoEn: flitoImpuestos.pagadoEn, liquidadoEn: flitoImpuestos.liquidadoEn,
  motivoRechazo: flitoImpuestos.motivoRechazo, createdAt: flitoImpuestos.createdAt,
  placa: vehicles.plate, vin: vehicles.vin, companiaNombre: clients.name,
  // Épica #14821: nombre de la concesión (cabeza) o null («—»). Solo nombre (RN-JER-11).
  concesion: expresionesConcesion().concesionNombre,
  organismoNombre: organismosTransitoConfig.alias, organismoSla: organismosTransitoConfig.flitoSlaHoras,
  enviadoPorNombre: users.name,
  // HU #11947: el tipo de documento del titular, que FLIT manda dentro de `flit_raw` y que ninguna
  // columna de FLITO tiene. Sale de `expresionesFlitRaw` —la misma función que usan los dos exports,
  // así que la clave ligada es LA MISMA que la del `.xlsx` y el descarte de lo no escalar ocurre en
  // SQL— y entra en el `innerJoin` con `flito_tramites` que esta consulta ya hacía: cero joins
  // nuevos, cero consultas nuevas, cero migración, y `flit_raw` NO se proyecta entera.
  tipoTitularFlit: expresionesFlitRaw(flitoTramites.flitRaw).tipo,
  // HU #12830: el semáforo y su motivo. Del jsonb de la comparación solo viaja `motivo` (->>), no el
  // documento entero: la tabla campo a campo es del detalle (`GET /:id`), no de cada fila.
  analisisEstado: flitoImpuestos.analisisEstado, semaforo: flitoImpuestos.semaforo,
  motivoSemaforo: sql<string | null>`${flitoImpuestos.comparacionFacturaRunt}->>'motivo'`,
  tienePrenda: flitoTramites.tienePrenda,
} as const;

/**
 * Los joins de la cola, compartidos por la página y —desde la HU #11909— por el export a Excel.
 *
 * Se exporta por lo mismo que `condicionesColaImpuestos`: el predicado compartido nombra columnas de
 * `clients` (la frontera de autogestión), `flito_tramites` y `vehicles` (el término de búsqueda) y
 * `organismos_transito_config` (el ANS del estancado), así que solo es ejecutable sobre ESTOS joins.
 * Reescribirlos en el export dejaría la puerta abierta a que uno sumara un join que multiplica
 * filas, y en un archivo eso no se ve como un error: se ve como más filas de las que hay.
 *
 * El `leftJoin` de `users` se conserva aunque el export no imprima al remitente: es un join por
 * clave primaria —no puede duplicar ni descartar filas— y quitarlo dejaría al export sin la tabla
 * que necesitaría cualquier condición futura que alguien añada al predicado compartido.
 */
export function conJoinsColaImpuestos<Q extends PgSelect>(q: Q) {
  // Épica #14821: «Concesión» por la compañía (`clients.id`); LEFT 1:1, no multiplica filas.
  return conJoinsConcesion(q
    .innerJoin(flitoTramites, eq(flitoImpuestos.tramiteId, flitoTramites.id))
    .innerJoin(vehicles, eq(flitoTramites.vehiculoId, vehicles.id))
    .innerJoin(clients, eq(flitoImpuestos.companiaId, clients.id))
    .innerJoin(organismosTransitoConfig, eq(flitoImpuestos.organismoCodigo, organismosTransitoConfig.codigo))
    .leftJoin(users, eq(flitoImpuestos.enviadoPorId, users.id)), clients.id);
}

function fromCola() {
  return conJoinsColaImpuestos(db.select(SELECT_COLA).from(flitoImpuestos).$dynamic());
}

type FilaCola = Awaited<ReturnType<ReturnType<typeof fromCola>['where']>>[number];

export interface FiltrosColaImpuestos {
  /** Épica #14821: ids de concesión (cabezas). Solo acota. */
  concesiones?: number[];
  /** Épica #14821: compañías sin concesión (independientes). */
  sinConcesion?: boolean;
  /**
   * Épica #14821 (R3): `true` = proyectar `compradores` (nombre y documento del propietario). Sin él la fila
   * va sin datos del titular. La ruta registra la lectura PII solo cuando viene `true`.
   */
  propietario?: boolean;
  estados?: EstadoImpuesto[];
  buscar?: string;
  /** Multiselect. Vacío = sin acotar. En impuestos el equivalente al proveedor es el organismo. */
  companias?: number[];
  organismos?: string[];
  /**
   * Quién gestiona. Útil solo para Operaciones y auditoría: la frontera del gestor ya excluye lo de
   * Operaciones, así que para él «operaciones» daría vacío y «organismo» sería redundante.
   */
  gestion?: 'operaciones' | 'organismo';
  /** Rangos yyyy-mm-dd, inclusivos por día. */
  solicitadoDesde?: string; solicitadoHasta?: string;
  pagadoDesde?: string; pagadoHasta?: string;
  /**
   * Rango por CUÁNDO SE CREÓ el registro de impuesto (`flito_impuestos.created_at`), HU #11909.
   *
   * Eje DISTINTO de `solicitadoDesde/Hasta`, que mide `enviado_en` —cuándo se despachó al gestor—.
   * Un impuesto nace en `pendiente` y puede tardar en enviarse, así que resolver «Creado» como un
   * alias del rango «Solicitado» dejaría fuera justo lo que aún no se ha despachado, devolviendo
   * igualmente filas: el filtro parecería funcionar.
   *
   * NO es `flito_tramites.fecha_creacion_flit` (la fecha del trámite en FLIT) aunque el DTO de la
   * cola publique esa como `fechaCreacion`: decisión de producto pegada en la HU.
   */
  creadoDesde?: string; creadoHasta?: string;
  /** true = solo lo que superó el SLA de su organismo. */
  estancado?: boolean;
  /**
   * HU #12590: true = solo los `solicitado` que ya tienen la liquidación del impuesto cargada
   * (`liquidado_en IS NOT NULL`) y esperan el pago con marca. Va AND con lo demás, así que no altera
   * la frontera del gestor ni `ESTADOS_VISIBLES_GESTOR`.
   */
  liquidadoPendientePago?: boolean;
  /** HU #12830: semáforos factura ↔ RUNT (OR entre ellos, AND con lo demás). Vacío = sin acotar. */
  semaforo?: SemaforoImpuesto[];
  /** Épica #15142. */
  prenda?: FiltroPrenda;
  page?: number; pageSize?: number;
}

export interface ColaImpuestosPaginada {
  items: ImpuestoColaItem[]; total: number; page: number; pageSize: number;
}

/**
 * «Estancado» en SQL, para poder filtrar y contar por él. Misma regla que `estaEstancado()` aplica
 * en JavaScript al ensamblar la fila: si una cambia, la otra debe cambiar con ella.
 *
 * `make_interval` y no concatenar texto: `sla || ' hours'` deja el tipo del parámetro ambiguo.
 */
const EXPR_ESTANCADO_IMP = sql`(${flitoImpuestos.estado} = ${EstadoImpuesto.SOLICITADO}
  AND ${flitoImpuestos.enviadoEn} IS NOT NULL
  AND CASE WHEN ${flitoImpuestos.gestionOperaciones}
        THEN ${flitoImpuestos.enviadoEn} < NOW() - make_interval(hours => ${ANS_OPERATIVO.SIN_GESTION_HORAS})
        ELSE ${organismosTransitoConfig.flitoSlaHoras} IS NOT NULL
             AND ${flitoImpuestos.enviadoEn} < NOW() - make_interval(hours => ${organismosTransitoConfig.flitoSlaHoras})
      END)`;

/**
 * Condiciones de la cola, compartidas por la página y el conteo. `null` = la frontera del gestor
 * hace que no pueda ver nada, que no es lo mismo que «sin filtros».
 *
 * **`export` desde la HU #11909**: el archivo `.xlsx` tiene que contener EXACTAMENTE el conjunto que
 * la pantalla enseña. Un predicado paralelo escrito en el servicio del export empezaría idéntico y
 * divergiría en el primer filtro que se añada a uno y no al otro, sin que se note —los dos devuelven
 * filas—. Y aquí dentro viven las dos fronteras (CA-05 autogestión, CA-10 organismo del gestor):
 * reimplementarlas fuera es la vía por la que un gestor acaba descargando lo de otro organismo.
 */
export function condicionesColaImpuestos(ctx: ImpuestoCtx, f: FiltrosColaImpuestos): SQL[] | null {
  // Épica #14707 (diseño §7): un impuesto `descartado` o de un trámite muerto no existe en la cola, ni en su conteo,
  // facetas, export o ZIP (todos comparten estas condiciones).
  const conds = [FRONTERA_AUTOGESTION_IMP, sql`${flitoImpuestos.estado} <> 'descartado'`, TRAMITE_VIVO()];
  // Épica #14713 (ADR-0056, decisión 3): la regla va ANTES de solicitar. Un `pendiente` que no está `habilitado`
  // (no aplica, verificar, sin factura) no llega a la cola — tampoco a su conteo, facetas, export ni ZIP. Lo ya
  // enviado o pagado se muestra como siempre. Sin parámetro: no es un filtro, es la frontera de la cola.
  conds.push(sql`(${flitoImpuestos.estado} <> ${EstadoImpuesto.PENDIENTE} OR ${EXPR_CONDICION_IMPUESTO} = 'habilitado')`);
  // HU #13426: enlace que Impuestos no contempla → nada. Compañía → solo la suya (AC2).
  if (fueraDelAlcanceImpuestos(ctx)) return null;
  if (ctx.alcance.enlace === 'compania') conds.push(condicionAlcanceImpuesto(ctx)!);

  if (esGestor(ctx)) {
    // Sin organismos no hay frontera → nada. El retorno temprano va ANTES del `inArray` también por
    // mecánica: `inArray` con una lista vacía no produce SQL válido en drizzle, así que llegar ahí
    // sería un 500 donde hoy hay una cola vacía.
    if (ctx.organismos.length === 0) return null;
    // Lo asumido por Operaciones sale de su cola. Aquí la bandera no es una comodidad: no hay
    // columna de destinatario que poner a null, así que es lo ÚNICO capaz de sacarlo — y sin ello
    // el gestor podría pagar un recibo que Operaciones ya está pagando. Dinero real, dos veces.
    //
    // Va en las condiciones COMPARTIDAS por la página, el conteo y las facetas: si viviera solo en
    // la consulta de filas, el total seguiría contándolo y nadie lo notaría.
    conds.push(eq(flitoImpuestos.gestionOperaciones, false));
    conds.push(inArray(flitoImpuestos.organismoCodigo, ctx.organismos));
    const visibles = f.estados?.length ? f.estados.filter((e) => ESTADOS_VISIBLES_GESTOR.includes(e)) : [EstadoImpuesto.SOLICITADO];
    if (visibles.length === 0) return null;
    conds.push(inArray(flitoImpuestos.estado, visibles));
  } else if (f.estados?.length) {
    conds.push(inArray(flitoImpuestos.estado, f.estados));
  }

  const termino = f.buscar?.trim();
  if (termino) {
    const patron = `%${termino.toUpperCase().replace(/[\s-]/g, '')}%`;
    const patronTexto = `%${termino.toUpperCase()}%`;
    conds.push(or(
      sql`UPPER(REPLACE(${vehicles.plate}, '-', '')) LIKE ${patron}`,
      sql`UPPER(${vehicles.vin}) LIKE ${patron}`,
      sql`UPPER(${flitoTramites.idFlit}) LIKE ${patronTexto}`,
      sql`EXISTS (SELECT 1 FROM ${flitoCompradores} fc WHERE fc.tramite_id = ${flitoTramites.id}
            AND (UPPER(fc.nombre_completo) LIKE ${patronTexto} OR fc.numero_documento LIKE ${patronTexto}))`,
    )!);
  }

  if (f.companias?.length) conds.push(inArray(flitoImpuestos.companiaId, f.companias));
  if (f.organismos?.length) conds.push(inArray(flitoImpuestos.organismoCodigo, f.organismos));
  // Épica #14821: «Concesión». Se ANDea: no amplía filas en ningún alcance.
  const filtroConcesion = condicionConcesion({ concesiones: f.concesiones, sinConcesion: f.sinConcesion }, clients.id);
  if (filtroConcesion) conds.push(filtroConcesion);
  if (f.gestion === 'operaciones') conds.push(eq(flitoImpuestos.gestionOperaciones, true));
  else if (f.gestion === 'organismo') conds.push(eq(flitoImpuestos.gestionOperaciones, false));

  // Rangos inclusivos por día: `hasta` suma un día para no dejar fuera esa jornada.
  if (f.solicitadoDesde) conds.push(sql`${flitoImpuestos.enviadoEn} >= ${f.solicitadoDesde}::date`);
  if (f.solicitadoHasta) conds.push(sql`${flitoImpuestos.enviadoEn} < (${f.solicitadoHasta}::date + INTERVAL '1 day')`);
  if (f.pagadoDesde) conds.push(sql`${flitoImpuestos.pagadoEn} >= ${f.pagadoDesde}::date`);
  if (f.pagadoHasta) conds.push(sql`${flitoImpuestos.pagadoEn} < (${f.pagadoHasta}::date + INTERVAL '1 day')`);
  // «Creado» (HU #11909) es `flito_impuestos.created_at`, no `enviado_en` (el rango de arriba) ni la
  // fecha del trámite en FLIT. Va aquí dentro, con los otros tres: estas condiciones las comparten
  // la página, el `count(*)`, las facetas y el archivo, así que un solo `if` acota las cuatro y el
  // total sigue cuadrando con lo que se descarga.
  if (f.creadoDesde) conds.push(sql`${flitoImpuestos.createdAt} >= ${f.creadoDesde}::date`);
  if (f.creadoHasta) conds.push(sql`${flitoImpuestos.createdAt} < (${f.creadoHasta}::date + INTERVAL '1 day')`);

  if (f.estancado) conds.push(EXPR_ESTANCADO_IMP);
  // Liquidado y pendiente de pago (HU #12590): estado + marca. El estado va explícito aunque el
  // gestor ya lo acote, porque Operaciones ve todos los estados y un `pagado` también tiene marca.
  if (f.liquidadoPendientePago) {
    conds.push(sql`(${flitoImpuestos.estado} = ${EstadoImpuesto.SOLICITADO} AND ${flitoImpuestos.liquidadoEn} IS NOT NULL)`);
  }
  // HU #12830 (preset «Con alertas» = naranja,rojo). `NULL` (sin analizar) nunca entra en el IN.
  if (f.semaforo?.length) conds.push(inArray(flitoImpuestos.semaforo, f.semaforo));
  const filtroPrenda = condicionFiltroPrenda(f.prenda);
  if (filtroPrenda) conds.push(filtroPrenda);

  return conds;
}

/**
 * TODOS los estados OPERATIVOS (HU #11910; Épica #14707: sin `descartado`, que no existe en FLITO).
 */
const ESTADOS_IMPUESTO_TODOS: readonly EstadoImpuesto[] = ESTADOS_IMPUESTO_OPERATIVOS;

/**
 * Los impuestos del lote que ESTE actor puede ver, para el ZIP de soportes (HU #11910).
 *
 * Gemelo de `registrosZipSoat` y con el mismo razonamiento en las tres decisiones que importan:
 *
 *   · **Una consulta por LOTE**, con `condicionesColaImpuestos` + `conJoinsColaImpuestos`, y no una
 *     llamada a `buscarConAcceso` por id (N×2 consultas para 100 ids).
 *   · **`estados: [...todos]` no es «traerlo todo»**: el defecto de la PANTALLA del gestor es
 *     `solicitado`, y el recibo solo existe cuando el impuesto ya está `pagado`. Con la lista
 *     completa, la intersección con `ESTADOS_VISIBLES_GESTOR` que hay dentro devuelve exactamente lo
 *     que `buscarConAcceso` deja pasar.
 *   · **Los ids que no vuelven no se distinguen** de los que no tienen documento: el ZIP no responde
 *     por id, y publicar cuántos quedaron fuera lo convertiría en un oráculo de pertenencia.
 *
 * Trae DOS anclas porque esta superficie ofrece dos tipos (AC3): el impuesto —de donde cuelga el
 * recibo— y la factura de venta de FLIT, que no está en `flito_soportes` sino en el trámite.
 */
export async function registrosZipImpuestos(ids: string[], ctx: ImpuestoCtx): Promise<RegistroZip[]> {
  if (ids.length === 0) return [];
  const conds = condicionesColaImpuestos(ctx, { estados: [...ESTADOS_IMPUESTO_TODOS] });
  if (conds === null) return []; // gestor sin organismo → nada, nunca la tabla entera
  const filas = await conJoinsColaImpuestos(db.select({
    id: flitoImpuestos.id,
    createdAt: flitoImpuestos.createdAt,
    placa: vehicles.plate,
    organismoAlias: organismosTransitoConfig.alias,
    organismoCodigo: organismosTransitoConfig.codigo,
    facturaVentaFlitId: flitoTramites.facturaVentaFlitId,
    fuente: flitoTramites.fuente,
    idFlit2: flitoTramites.idFlit2,
  }).from(flitoImpuestos).$dynamic())
    .where(and(...conds, inArray(flitoImpuestos.id, ids)));

  return filas.map((f) => ({
    registroId: f.id,
    placa: f.placa,
    organismoAlias: f.organismoAlias,
    organismoCodigo: f.organismoCodigo,
    createdAt: f.createdAt,
    impuestoId: f.id,
    facturaVentaFlitId: f.facturaVentaFlitId,
    fuente: f.fuente ?? null,
    idFlit2: f.idFlit2 ?? null,
  }));
}

/** Cola de impuestos con las dos fronteras (CA-05 autogestión, CA-10 organismo del gestor). */
export async function colaImpuestos(ctx: ImpuestoCtx, f: FiltrosColaImpuestos = {}): Promise<ColaImpuestosPaginada> {
  const page = Math.max(1, Math.floor(f.page ?? 1));
  const pageSize = Math.min(200, Math.max(1, Math.floor(f.pageSize ?? 50)));

  const conds = condicionesColaImpuestos(ctx, f);
  if (conds === null) return { items: [], total: 0, page, pageSize };
  const where = and(...conds);

  const [countRows, rows] = await Promise.all([
    // Épica #14821: mismos joins que la página (`conJoinsColaImpuestos`), incluido el de «Concesión».
    conJoinsColaImpuestos(db.select({ total: sql<number>`count(*)::int` }).from(flitoImpuestos).$dynamic())
      .where(where),
    // Lo más RECIENTE arriba (HU #11963), igual que la cola de SOAT y por la misma decisión: la cola
    // abre por lo que acaba de entrar. Lo que deja de estar disponible aquí es la lectura por
    // antigüedad —el ángulo del SLA—, y es a propósito: no hay selector de orden en esta pantalla.
    //
    // Desempate por id EN EL MISMO SENTIDO, que por eso pasa a `desc` y no se queda en `asc`: sin él,
    // dos impuestos creados en el mismo instante pueden salir en dos páginas o en ninguna.
    fromCola().where(where).orderBy(desc(flitoImpuestos.createdAt), desc(flitoImpuestos.id))
      .limit(pageSize).offset((page - 1) * pageSize),
  ]);

  return {
    items: await ensamblar(rows, ctx.alcance, f.propietario === true),
    total: Number(countRows[0]?.total ?? 0),
    page,
    pageSize,
  };
}

export interface FacetasColaImpuestos {
  /** Épica #14821: cabezas de concesión (solo padres). Vacío con alcance compañía. */
  concesiones: { id: number; nombre: string }[];
  companias: { id: number; nombre: string }[];
  organismos: { codigo: string; nombre: string | null }[];
}

/**
 * Valores disponibles para los filtros, sobre el universo que el usuario PUEDE ver: a un gestor no
 * se le ofrece filtrar por un organismo ajeno, porque eso ya le contaría que existe.
 */
export async function facetasColaImpuestos(ctx: ImpuestoCtx): Promise<FacetasColaImpuestos> {
  const conds = condicionesColaImpuestos(ctx, {});
  if (conds === null) return { concesiones: [], companias: [], organismos: [] };
  const where = and(...conds);

  // Los mismos joins que la cola: las facetas tienen que ofrecer exactamente los valores que
  // producen resultados, no los de la tabla entera. Se repiten en cada consulta en vez de
  // factorizarlos porque un helper genérico pierde el tipo de la proyección.
  const [companias, organismos] = await Promise.all([
    db.selectDistinct({ id: clients.id, nombre: clients.name }).from(flitoImpuestos)
      .innerJoin(flitoTramites, eq(flitoImpuestos.tramiteId, flitoTramites.id))
      .innerJoin(vehicles, eq(flitoTramites.vehiculoId, vehicles.id))
      .innerJoin(clients, eq(flitoImpuestos.companiaId, clients.id))
      .innerJoin(organismosTransitoConfig, eq(flitoImpuestos.organismoCodigo, organismosTransitoConfig.codigo))
      .where(where),
    db.selectDistinct({ codigo: organismosTransitoConfig.codigo, nombre: organismosTransitoConfig.alias }).from(flitoImpuestos)
      .innerJoin(flitoTramites, eq(flitoImpuestos.tramiteId, flitoTramites.id))
      .innerJoin(vehicles, eq(flitoTramites.vehiculoId, vehicles.id))
      .innerJoin(clients, eq(flitoImpuestos.companiaId, clients.id))
      .innerJoin(organismosTransitoConfig, eq(flitoImpuestos.organismoCodigo, organismosTransitoConfig.codigo))
      .where(where),
  ]);

  // Épica #14821 (D4): cabezas de concesión del universo visible. Con alcance compañía no se ofrecen.
  const concesiones = ctx.alcance.enlace === 'compania'
    ? []
    : (await conJoinsColaImpuestos(db.selectDistinct({ id: expresionesConcesion().concesionId, nombre: expresionesConcesion().concesionNombre })
        .from(flitoImpuestos).$dynamic()).where(where) as { id: number | null; nombre: string | null }[])
      .filter((c): c is { id: number; nombre: string } => c.id != null && !!c.nombre)
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));

  return {
    concesiones,
    companias: companias.sort((a, b) => a.nombre.localeCompare(b.nombre)),
    organismos: organismos.sort((a, b) => (a.nombre ?? '').localeCompare(b.nombre ?? '')),
  };
}

/**
 * `alcance` decide la proyección (HU #13426, Habeas Data): la compañía no recibe el nombre de quien
 * envió ni de quien certificó (`actorVisible` → `null`). `organismos_transito` sigue como estaba.
 */
async function ensamblar(
  rows: FilaCola[], alcance: AlcanceResuelto, conPropietario = true,
): Promise<ImpuestoColaItem[]> {
  const tramiteIds = [...new Set(rows.map((r) => r.tramiteId))];
  // Épica #14821 (R3): sin `propietario` no se lee ni un comprador. La fila sale con las celdas del titular en null.
  const compradores = conPropietario && tramiteIds.length
    ? await db.select().from(flitoCompradores).where(inArray(flitoCompradores.tramiteId, tramiteIds)).orderBy(asc(flitoCompradores.orden))
    : [];
  const principalPorTramite = new Map<string, typeof compradores[number]>();
  // El `continue` no es defensivo de más: desde el Feature #11912 `flito_compradores` cuelga de dos
  // padres y `tramiteId` es nullable. Aquí la consulta ya filtró por `tramite_id IN (…)`, así que
  // ninguna fila del canal Cliente puede entrar; la guarda es lo que hace verdad esa frase para el
  // compilador en vez de taparlo con un `!`.
  for (const c of compradores) {
    if (!c.tramiteId) continue;
    if (!principalPorTramite.has(c.tramiteId)) principalPorTramite.set(c.tramiteId, c);
  }

  // Una sola consulta para toda la página, igual que los compradores. Un LEFT JOIN en `fromCola`
  // habría servido, pero el índice único parcial ya garantiza como mucho una vigente por impuesto y
  // esto deja el SELECT de la cola —que ya arrastra cinco joins— sin un sexto.
  const impuestoIds = rows.map((r) => r.id);
  const certificaciones = impuestoIds.length
    ? await db.select({
      id: flitoImpuestoCertificaciones.id,
      impuestoId: flitoImpuestoCertificaciones.impuestoId,
      createdAt: flitoImpuestoCertificaciones.createdAt,
      certificadoPorNombre: flitoImpuestoCertificaciones.certificadoPorNombre,
      certificadoPorId: flitoImpuestoCertificaciones.certificadoPorId,
    })
      .from(flitoImpuestoCertificaciones)
      .where(and(
        inArray(flitoImpuestoCertificaciones.impuestoId, impuestoIds),
        eq(flitoImpuestoCertificaciones.vigente, true),
      ))
    : [];
  const certPorImpuesto = new Map(certificaciones.map((c) => [c.impuestoId, c]));

  // Documentos de la hacienda por impuesto (HU #12590), con el mismo patrón que las certificaciones:
  // UNA consulta a `flito_soportes` por página, solo los dos tipos que cuentan y sin descartados. El
  // detalle también pasa por aquí, así que recibe `documentos` sin código aparte.
  const soportes = impuestoIds.length
    ? await db.select({ impuestoId: flitoSoportes.impuestoId, tipo: flitoSoportes.tipo })
      .from(flitoSoportes)
      .where(and(
        inArray(flitoSoportes.impuestoId, impuestoIds),
        inArray(flitoSoportes.tipo, TIPOS_DOCUMENTO_IMPUESTO),
        soporteVigente(),
      ))
    : [];
  const tiposPorImpuesto = new Map<string, Set<string>>();
  for (const s of soportes) {
    if (!s.impuestoId) continue;
    let set = tiposPorImpuesto.get(s.impuestoId);
    if (!set) { set = new Set(); tiposPorImpuesto.set(s.impuestoId, set); }
    set.add(s.tipo);
  }
  const SIN_DOCUMENTOS: ReadonlySet<string> = new Set();

  return rows.map((r) => {
    const p = principalPorTramite.get(r.tramiteId);
    const cert = certPorImpuesto.get(r.id);
    return {
      certificacion: cert
        ? {
          id: cert.id, certificadoEn: cert.createdAt.toISOString(),
          certificadoPorNombre: actorVisible(alcance, cert.certificadoPorNombre), // `null` para la compañía
          // Sin usuario Y con la firma del sistema: un manual de usuario borrado (FK SET NULL) no cuenta.
          automatica: cert.certificadoPorId == null && cert.certificadoPorNombre === NOMBRE_CERTIFICADOR_AUTOMATICO,
        }
        : null,
      analisisEstado: (r.analisisEstado ?? null) as AnalisisEstadoImpuesto | null,
      semaforo: (r.semaforo ?? null) as SemaforoImpuesto | null,
      motivoSemaforo: r.semaforo === SemaforoImpuesto.ROJO && esMotivoSemaforoRojo(r.motivoSemaforo) ? r.motivoSemaforo : null,
      liquidadoEn: r.liquidadoEn ? r.liquidadoEn.toISOString() : null,
      documentos: documentosDe(tiposPorImpuesto.get(r.id) ?? SIN_DOCUMENTOS),
      id: r.id, tramiteId: r.tramiteId, idFlit: r.idFlit, placa: r.placa, vin: r.vin ?? '',
      marca: r.marca, linea: r.linea,
      tipoTramite: r.tipoTramite,
      fechaAprobacion: aIso(r.fechaAprobacion),
      fechaCreacion: aIso(r.fechaCreacion),
      estado: r.estado as EstadoImpuesto,
      ...conceptoAdquirido(r.estado, r.adquiridoEn),
      compradorNombre: p?.nombreCompleto ?? null, compradorDocumento: p?.numeroDocumento ?? null,
      // El código RESUELTO desde `flit_raw->>'tipo'` (1:1 con el trámite, sin nada que reconciliar),
      // y NO la columna `flito_compradores.tipo_documento`, que sigue a 0 de 7 052 para las filas
      // del sync. Sin comprador va `null`, igual que las dos celdas de arriba.
      compradorTipoDocumento: p ? clasificacionDeTipoFlit(r.tipoTitularFlit)?.claseId ?? null : null,
      companiaNombre: r.companiaNombre, concesion: r.concesion, organismoCodigo: r.organismoCodigo, organismoNombre: r.organismoNombre,
      valorLiquidado: r.valorLiquidado === null ? null : Number(r.valorLiquidado),
      valorPagado: r.valorPagado === null ? null : Number(r.valorPagado),
      marcadoPorDiferencia: r.marcadoPorDiferencia, tieneFacturaVenta: r.facturaVentaFlitId !== null,
      enviadoPorNombre: actorVisible(alcance, r.enviadoPorNombre), enviadoEn: r.enviadoEn ? r.enviadoEn.toISOString() : null,
      pagadoEn: r.pagadoEn ? r.pagadoEn.toISOString() : null,
      estancado: estaEstancado(r.estado, r.enviadoEn, r.gestionOperaciones, r.organismoSla),
      gestionOperaciones: r.gestionOperaciones,
      motivoRechazo: r.motivoRechazo, creadoEn: r.createdAt.toISOString(),
      tienePrenda: r.tienePrenda ?? null,
    };
  });
}

/**
 * Gemelo en JavaScript de `EXPR_ESTANCADO_IMP`. Conviven porque la píldora se pinta desde la fila ya
 * ensamblada y el filtro tiene que ocurrir en la consulta; si una cambia, la otra debe cambiar con
 * ella o la píldora dice una cosa y el conteo otra.
 *
 * Ojo: hasta la HU #11155 estas dos NO coincidían —el SQL medía contra el ANS del organismo y esto
 * contra el global— pese a que el comentario afirmaba lo contrario. Ahora las dos aplican el mismo
 * criterio: el ANS global de Operaciones cuando la contingencia está activa, y el del organismo
 * cuando lo gestiona su gestor. Un organismo sin ANS configurado nunca marca a su gestor, pero sí
 * marca lo que asumió Operaciones: el retraso deja de esconderse por una parametrización que falta.
 */
export function estaEstancado(estado: string, enviadoEn: Date | null, gestionOperaciones: boolean, slaOrganismo: number | null): boolean {
  if (estado !== EstadoImpuesto.SOLICITADO || !enviadoEn) return false;
  const horas = gestionOperaciones ? ANS_OPERATIVO.SIN_GESTION_HORAS : slaOrganismo;
  if (horas === null) return false;
  return (Date.now() - enviadoEn.getTime()) / 3_600_000 > horas;
}

/**
 * Busca un impuesto aplicando la frontera del gestor. 404-no-403 (un 403 ya confirma que el id
 * existe): registro autogestionado, de otro organismo, o en estado no visible → null.
 */
export async function buscarConAcceso(id: string, ctx: ImpuestoCtx): Promise<typeof flitoImpuestos.$inferSelect | null> {
  if (fueraDelAlcanceImpuestos(ctx)) return null;
  // HU #13426 (AC2): la compañía va EN EL WHERE: lo ajeno responde igual que lo inexistente.
  const porCompania = ctx.alcance.enlace === 'compania' ? condicionAlcanceImpuesto(ctx) : undefined;
  const [row] = await db.select({ imp: flitoImpuestos, dentroDeFrontera: FRONTERA_AUTOGESTION_IMP })
    .from(flitoImpuestos).innerJoin(clients, eq(flitoImpuestos.companiaId, clients.id))
    .where(and(eq(flitoImpuestos.id, id), porCompania)).limit(1);
  if (!row) return null;
  // La misma frontera que la cola: el desbloqueo excepcional vale en todo el flujo, no solo para
  // aparecer en la lista (HU #11021).
  if (!row.dentroDeFrontera) return null;
  if (esGestor(ctx)) {
    // Antes que el organismo: lo que asumió Operaciones deja de ser suyo aunque el organismo siga
    // siendo el mismo — y lo sigue siendo siempre, porque el impuesto se paga ante él igual.
    if (row.imp.gestionOperaciones) return null;
    // Con la lista vacía esto da `null`, que es lo correcto: sin frontera no ve NADA.
    if (!ctx.organismos.includes(row.imp.organismoCodigo)) return null;
    if (!ESTADOS_VISIBLES_GESTOR.includes(row.imp.estado as EstadoImpuesto)) return null;
  }
  return row.imp;
}

/**
 * Factura de venta (S3 de FLIT) de un impuesto, respetando la frontera del gestor (404-no-403).
 * Devuelve null si el impuesto no es accesible o su trámite aún no trae factura. Integración FLIT.
 *
 * ── Qué viene con ella, y por qué CAMBIÓ en la HU #11910 ─────────────────────────────────────────
 *
 * Traía el `idFlit` porque era el nombre con el que se descargaba el archivo. Ahora trae **la placa
 * y el organismo**, porque el AC5 unifica el nombre de la descarga individual con el de las entradas
 * del ZIP: `PLACA-ORGANISMO`. Desde la HU #12817 el nombre es solo `PLACA` y el organismo ya no se
 * usa para nombrar (se sigue leyendo; no cambia la consulta). El `idFlit` se queda —lo sigue leyendo
 * quien lo necesite para trazabilidad— pero ya no decide el nombre.
 *
 * Los tres salen de los joins que la cola ya hace (`vehicles`, `organismos_transito_config`), así que
 * es la misma lectura de antes con tres columnas más y ningún viaje adicional. Son `leftJoin`: el
 * organismo del trámite es nullable y la placa del vehículo también, y su ausencia tiene que llegar
 * hasta `SIN-ORGANISMO`/`SIN-PLACA`, no borrar la factura de la respuesta.
 */
export async function facturaVentaFlitConAcceso(
  id: string, ctx: ImpuestoCtx,
): Promise<{
  facturaId: string; idFlit: string | null;
  placa: string | null; organismoAlias: string | null; organismoCodigo: string | null;
  /** Bug #13230: decide si la factura se pide a FLIT 1 o al puerto de FLIT 2. */
  fuente: string | null; idFlit2: string | null;
} | null> {
  const imp = await buscarConAcceso(id, ctx);
  if (!imp) return null;
  const [t] = await db.select({
    facturaVentaFlitId: flitoTramites.facturaVentaFlitId,
    idFlit: flitoTramites.idFlit,
    fuente: flitoTramites.fuente,
    idFlit2: flitoTramites.idFlit2,
    placa: vehicles.plate,
    organismoAlias: organismosTransitoConfig.alias,
    organismoCodigo: flitoTramites.organismoCodigo,
  }).from(flitoTramites)
    .leftJoin(vehicles, eq(flitoTramites.vehiculoId, vehicles.id))
    .leftJoin(organismosTransitoConfig, eq(flitoTramites.organismoCodigo, organismosTransitoConfig.codigo))
    .where(eq(flitoTramites.id, imp.tramiteId)).limit(1);
  return t?.facturaVentaFlitId
    ? {
      facturaId: t.facturaVentaFlitId, idFlit: t.idFlit ?? null,
      placa: t.placa ?? null, organismoAlias: t.organismoAlias ?? null,
      organismoCodigo: t.organismoCodigo ?? null,
      fuente: t.fuente ?? null, idFlit2: t.idFlit2 ?? null,
    }
    : null;
}

export interface ImpuestoDetalle extends ImpuestoColaItem {
  extraccion: unknown; extraccionFacturaVenta: unknown; pagadoEn: string | null;
  direccionComprador: DireccionCompradorImpuesto; // HU #12833: la efectiva (factura/manual > FLIT)
  /** HU #14664: número, fecha y avalúo de la factura, con su último cambio manual (AC1/AC5). */
  datosDocumentoFactura: DatosDocumentoFacturaImpuesto;
  /** HU #12830/#12831: comparación factura ↔ RUNT tal como la guardó la 12827; `null` = sin calcular. */
  comparacion: ComparacionFacturaRunt | null;
  soportes: Array<{ id: string; tipo: string; nombreArchivo: string; subidoEn: string }>;
  /** HU #13268 (AC10): estado del envío del comprobante a FLIT 2; null si el trámite no es de FLIT 2 o no hay envío. */
  envioFlit2: EnvioComprobanteFlit2 | null;
  /** HU #13310 (AC10): el envío del comprobante con su destino (FLIT 1 o FLIT 2); null si la fuente no envía o no hay fila. */
  envioComprobante: EnvioComprobante | null;
  /** Épica #14707 (rediseño): `vehicles.tipo_servicio` (p. ej. «Público»), para la placa blanca. Sin PII. */
  tipoServicio: string | null;
}

export async function detalleImpuesto(id: string, ctx: ImpuestoCtx): Promise<ImpuestoDetalle | null> {
  const imp = await buscarConAcceso(id, ctx); // frontera (404-no-403)
  if (!imp) return null;
  const rows = await fromCola().where(eq(flitoImpuestos.id, id)).limit(1);
  const [item] = await ensamblar(rows, ctx.alcance);
  if (!item) return null;
  const soportes = await db.select({ id: flitoSoportes.id, tipo: flitoSoportes.tipo, nombreArchivo: flitoSoportes.nombreArchivo, subidoEn: flitoSoportes.subidoEn })
    .from(flitoSoportes).where(and(eq(flitoSoportes.impuestoId, id), soporteVigente())).orderBy(asc(flitoSoportes.subidoEn));
  const envio = await envioDeImpuesto(id);
  return {
    ...item, extraccion: imp.extraccion, extraccionFacturaVenta: imp.extraccionFacturaVenta,
    pagadoEn: imp.pagadoEn ? imp.pagadoEn.toISOString() : null,
    direccionComprador: bloqueDireccionDetalle(imp, await direccionFlitDe(imp.tramiteId)),
    datosDocumentoFactura: bloqueDatosDocumentoFacturaDetalle(imp.extraccionFacturaVenta),
    comparacion: imp.comparacionFacturaRunt ?? null,
    soportes: soportes.map((s) => ({ ...s, subidoEn: s.subidoEn.toISOString() })),
    envioFlit2: envio.envioFlit2,
    envioComprobante: envio.envioComprobante,
    tipoServicio: rows[0]?.tipoServicio ?? null,
  };
}

async function auditEnTx(tx: Tx, ctx: ImpuestoCtx, resourceId: string, detail: string): Promise<void> {
  await tx.insert(auditLogs).values({ userId: ctx.userId, userEmail: ctx.username, action: 'update', resource: 'flito_impuesto', resourceId, detail });
}

/**
 * `excluidos` (Épica #14713): `pendiente` bloqueados que la condición dejó fuera; `id` = el del impuesto.
 * `fueraDeAsignado` (Bug #15126): `pendiente` cuyo trámite ya no está en Asignado; se omiten (ni enviados ni «ya enviados»).
 */
export interface ResultadoEnvio { enviados: string[]; yaEnviados: string[]; excluidos: ImpuestoExcluido[]; fueraDeAsignado: string[] }

/**
 * Envía impuestos al gestor del organismo: Pendiente → En gestión. Solo Operaciones. Atómico
 * (CA-04): con dos usuarios despachando la misma cola, FOR UPDATE OF flito_impuestos SKIP LOCKED
 * evita que ambos manden el mismo registro.
 *
 * Épica #14713 (ADR-0056 §1): es el ÚNICO punto por el que pasan la cola, `solicitar-impuestos` y
 * `solicitar-ambos`, así que aquí vive la guarda de la condición. Solo los `habilitado` pasan al
 * UPDATE, la auditoría, el historial y el análisis; el resto (no aplica, verificar, SIN FACTURA)
 * vuelve en `excluidos` con su motivo. El estado `pendiente` NO garantiza la factura: el alta crea
 * siempre la fila en `pendiente` (el viejo `sin_factura` ya no existe), por eso se comprueba aquí.
 * `OF flito_impuestos`: los joins con `flito_tramites` y `vehicles` solo leen, no bloquean.
 */
export async function enviarAlGestor(ids: string[], ctx: ImpuestoCtx, gestionOperaciones = false): Promise<ResultadoEnvio> {
  if (ids.length === 0) return { enviados: [], yaEnviados: [], excluidos: [], fueraDeAsignado: [] };
  await exigirImpuestosPropios(ids, ctx); // HU #13426 (AC3): un id ajeno → 403 y no se envía nada
  const { enviados, excluidos, porAnalizar, fueraDeAsignado } = await db.transaction(async (tx) => {
    const bloqueados = await tx.select({ id: flitoImpuestos.id, analizadoEn: flitoImpuestos.analizadoEn, flitEstado: flitoTramites.flitEstado, ...CAMPOS_CONDICION })
      .from(flitoImpuestos)
      .innerJoin(clients, eq(flitoImpuestos.companiaId, clients.id))
      .innerJoin(flitoTramites, eq(flitoImpuestos.tramiteId, flitoTramites.id))
      .leftJoin(vehicles, eq(flitoTramites.vehiculoId, vehicles.id))
      .where(and(inArray(flitoImpuestos.id, ids), eq(flitoImpuestos.estado, EstadoImpuesto.PENDIENTE), FRONTERA_AUTOGESTION_IMP))
      .for('update', { of: flitoImpuestos, skipLocked: true });
    const fuera: ImpuestoExcluido[] = [];
    const sinAsignar: string[] = [];
    const locked: { id: string; analizadoEn: Date | null }[] = [];
    for (const r of bloqueados) {
      // Bug #15126: solo se pide en Asignado; el resto se omite y se cuenta aparte, sin pasar por la condición.
      if (!habilitaSoportes(r.flitEstado)) { sinAsignar.push(r.id); continue; }
      const { condicion, motivo } = condicionDeFila(r);
      if (condicion === 'habilitado' || !motivo) locked.push({ id: r.id, analizadoEn: r.analizadoEn });
      else fuera.push({ id: r.id, condicion, motivo });
    }
    const idsEnviados = locked.map((r) => r.id);
    if (idsEnviados.length === 0) return { enviados: [] as string[], excluidos: fuera, porAnalizar: [] as string[], fueraDeAsignado: sinAsignar };
    const ahora = new Date();
    await tx.update(flitoImpuestos).set({
      estado: EstadoImpuesto.SOLICITADO, enviadoPorId: ctx.userId, enviadoEn: ahora, updatedAt: ahora,
      // A diferencia de SOAT no hay XOR que validar: sin proveedor con el que competir, la
      // contingencia es solo una marca más sobre el mismo envío.
      ...(gestionOperaciones
        ? { gestionOperaciones: true, gestionOperacionesPorId: ctx.userId, gestionOperacionesEn: ahora }
        : {}),
    }).where(inArray(flitoImpuestos.id, idsEnviados));
    const destino = gestionOperaciones ? 'gestión de Operaciones' : 'gestor';
    for (const id of idsEnviados) await auditEnTx(tx, ctx, id, `Envío a ${destino} (pendiente→solicitado).`);
    await registrarCambios(tx, idsEnviados.map((iid) => ({
      concepto: 'impuesto' as const, registroId: iid,
      estadoAnterior: EstadoImpuesto.PENDIENTE, estadoNuevo: EstadoImpuesto.SOLICITADO,
      motivo: gestionOperaciones ? 'Envío a gestión de Operaciones' : 'Envío al gestor',
      usuarioId: ctx.userId, usuarioEmail: ctx.username,
    })));
    // HU #12825 (AC1): `en_curso` en la misma transacción; el job se encola tras el commit.
    return { enviados: idsEnviados, excluidos: fuera, porAnalizar: await marcarEnCursoEnTx(tx, locked, ahora), fueraDeAsignado: sinAsignar };
  });
  encolarAnalisis(porAnalizar);
  const idsExcluidos = new Set([...excluidos.map((e) => e.id), ...fueraDeAsignado]);
  return { enviados, yaEnviados: ids.filter((id) => !enviados.includes(id) && !idsExcluidos.has(id)), excluidos, fueraDeAsignado };
}

// ────────────── Traspaso de gestión: Operaciones ↔ gestor del organismo (HU #11155) ──────────────

/** Mientras el impuesto está en gestión y sin pagar. Igual que en SOAT. */
const ESTADOS_TRASPASO_IMP: readonly EstadoImpuesto[] = [EstadoImpuesto.SOLICITADO, EstadoImpuesto.CON_NOVEDAD];

function noAdmiteTraspasoImp(estado: EstadoImpuesto): ImpuestoError {
  if (estado === EstadoImpuesto.PAGADO) {
    return new ImpuestoError(400, 'Este impuesto ya está pagado: su gestión no se traspasa. Si hay que rehacerlo, primero reversarlo con justificación.');
  }
  return new ImpuestoError(400, `Este impuesto aún no se ha enviado a gestión (está en "${ESTADO_IMPUESTO_LABEL[estado]}").`);
}

function exigirMotivoImp(motivo: string, accion: string): string {
  const limpio = motivo?.trim() ?? '';
  if (limpio.length < 5) throw new ImpuestoError(400, `${accion} exige un motivo que explique el porqué`);
  return limpio;
}

/**
 * Operaciones asume la gestión de un impuesto. No cambia el estado ni toca `enviadoEn` —el tiempo
 * que lleva esperando es el que es— y el organismo se conserva: el impuesto se paga ante él aunque
 * lo tramite otro. Lo que cambia es quién lo trabaja, y con ello el ANS contra el que se mide.
 */
export async function asumirEnOperaciones(id: string, motivo: string, ctx: ImpuestoCtx): Promise<typeof flitoImpuestos.$inferSelect> {
  const [imp] = await db.select().from(flitoImpuestos).where(eq(flitoImpuestos.id, id)).limit(1);
  if (!imp) throw new ImpuestoError(404, 'El impuesto no existe');
  const limpio = exigirMotivoImp(motivo, 'Asumir la gestión en Operaciones');
  if (imp.gestionOperaciones) throw new ImpuestoError(400, 'Este impuesto ya lo gestiona Operaciones');
  if (!ESTADOS_TRASPASO_IMP.includes(imp.estado as EstadoImpuesto)) throw noAdmiteTraspasoImp(imp.estado as EstadoImpuesto);

  const ahora = new Date();
  return db.transaction(async (tx) => {
    const [u] = await tx.update(flitoImpuestos).set({
      gestionOperaciones: true, gestionOperacionesMotivo: limpio,
      gestionOperacionesPorId: ctx.userId, gestionOperacionesEn: ahora, updatedAt: ahora,
    }).where(eq(flitoImpuestos.id, id)).returning();
    await auditEnTx(tx, ctx, id, `Gestión asumida por Operaciones (organismo ${imp.organismoCodigo}): ${limpio}`);
    await registrarCambio(tx, {
      concepto: 'impuesto', registroId: id,
      estadoAnterior: imp.estado as EstadoImpuesto, estadoNuevo: imp.estado as EstadoImpuesto,
      motivo: `Gestión asumida por Operaciones: ${limpio}`,
      usuarioId: ctx.userId, usuarioEmail: ctx.username,
    });
    return u;
  });
}

/**
 * Devuelve el impuesto al gestor de su organismo. A diferencia de SOAT no recibe destinatario: el
 * organismo nunca cambió, así que quitar la marca ya lo devuelve a quien le corresponde.
 */
export async function devolverAlGestor(id: string, motivo: string, ctx: ImpuestoCtx): Promise<typeof flitoImpuestos.$inferSelect> {
  const [imp] = await db.select().from(flitoImpuestos).where(eq(flitoImpuestos.id, id)).limit(1);
  if (!imp) throw new ImpuestoError(404, 'El impuesto no existe');
  const limpio = exigirMotivoImp(motivo, 'Devolver la gestión al gestor del organismo');
  if (!imp.gestionOperaciones) throw new ImpuestoError(400, 'Este impuesto no lo gestiona Operaciones: no hay nada que devolver');
  if (!ESTADOS_TRASPASO_IMP.includes(imp.estado as EstadoImpuesto)) throw noAdmiteTraspasoImp(imp.estado as EstadoImpuesto);

  const ahora = new Date();
  return db.transaction(async (tx) => {
    const [u] = await tx.update(flitoImpuestos).set({
      gestionOperaciones: false, gestionOperacionesMotivo: null,
      gestionOperacionesPorId: null, gestionOperacionesEn: null, updatedAt: ahora,
    }).where(eq(flitoImpuestos.id, id)).returning();
    await auditEnTx(tx, ctx, id, `Gestión devuelta al gestor del organismo ${imp.organismoCodigo}: ${limpio}`);
    await registrarCambio(tx, {
      concepto: 'impuesto', registroId: id,
      estadoAnterior: imp.estado as EstadoImpuesto, estadoNuevo: imp.estado as EstadoImpuesto,
      motivo: `Gestión devuelta al gestor del organismo: ${limpio}`,
      usuarioId: ctx.userId, usuarioEmail: ctx.username,
    });
    return u;
  });
}

/** Rechazo del gestor. Solo desde En gestión; motivo obligatorio. */
export async function rechazar(id: string, motivo: string, ctx: ImpuestoCtx): Promise<typeof flitoImpuestos.$inferSelect> {
  await exigirCompaniaPropia([id], ctx);
  const imp = await buscarConAcceso(id, ctx);
  if (!imp) throw new ImpuestoError(404, 'El impuesto no existe');
  if (imp.estado !== EstadoImpuesto.SOLICITADO) throw new ImpuestoError(400, 'Solo se puede rechazar un impuesto en gestión');
  if (!motivo?.trim()) throw new ImpuestoError(400, 'El motivo del rechazo es obligatorio');
  return db.transaction(async (tx) => {
    const [u] = await tx.update(flitoImpuestos).set({ estado: EstadoImpuesto.CON_NOVEDAD, motivoRechazo: motivo.trim(), updatedAt: new Date() }).where(eq(flitoImpuestos.id, id)).returning();
    await auditEnTx(tx, ctx, id, `Rechazo (solicitado→con_novedad): ${motivo.trim()}`);
    await registrarCambio(tx, {
      concepto: 'impuesto', registroId: id,
      estadoAnterior: imp.estado, estadoNuevo: EstadoImpuesto.CON_NOVEDAD,
      motivo: `Rechazo: ${motivo.trim()}`, usuarioId: ctx.userId, usuarioEmail: ctx.username,
    });
    return u;
  });
}

/** Devuelve un impuesto rechazado a la cola. Solo Operaciones, solo desde Rechazado. */
export async function reactivar(id: string, motivo: string, ctx: ImpuestoCtx): Promise<typeof flitoImpuestos.$inferSelect> {
  await exigirImpuestosPropios([id], ctx); // HU #13426 (P-3): acotado a su alcance
  const [imp] = await db.select().from(flitoImpuestos).where(eq(flitoImpuestos.id, id)).limit(1);
  if (!imp) throw new ImpuestoError(404, 'El impuesto no existe');
  if (imp.estado !== EstadoImpuesto.CON_NOVEDAD) throw new ImpuestoError(400, `Solo un impuesto rechazado vuelve a Pendiente. Este está en "${ESTADO_IMPUESTO_LABEL[imp.estado as EstadoImpuesto]}".`);
  if (!motivo?.trim()) throw new ImpuestoError(400, 'El motivo de la corrección es obligatorio');
  return db.transaction(async (tx) => {
    const [u] = await tx.update(flitoImpuestos).set({ estado: EstadoImpuesto.PENDIENTE, enviadoPorId: null, enviadoEn: null, motivoRechazo: null, updatedAt: new Date() }).where(eq(flitoImpuestos.id, id)).returning();
    await auditEnTx(tx, ctx, id, `Reactivación (rechazado→pendiente): ${motivo.trim()}`);
    await registrarCambio(tx, {
      concepto: 'impuesto', registroId: id,
      estadoAnterior: imp.estado, estadoNuevo: EstadoImpuesto.PENDIENTE,
      motivo: `Reactivación: ${motivo.trim()}`, usuarioId: ctx.userId, usuarioEmail: ctx.username,
    });
    return u;
  });
}

/**
 * Reversa manual por Operaciones. Motivo opcional (Épica #14783, decisión 2). Retira a evidencia el comprobante que deja
 * de sostener el estado (`reversarConRetiroEnTx`); reversar a Pendiente limpia envío/pago/marca y la liquidación (P-18).
 */
export async function reversar(
  id: string, estadoDestino: EstadoImpuesto, motivo: string | null | undefined, ctx: ImpuestoCtx, o: OpcionesReversa = {},
): Promise<typeof flitoImpuestos.$inferSelect> {
  await exigirImpuestosPropios([id], ctx); // HU #13426 (P-3): acotado a su alcance
  const [imp] = await db.select().from(flitoImpuestos).where(eq(flitoImpuestos.id, id)).limit(1);
  if (!imp) throw new ImpuestoError(404, 'El impuesto no existe');
  exigirImpuestoVigente(imp); // Épica #14707: nunca se reversa DESDE `descartado` (409; el trigger FL409 es la red).
  if (imp.estado === estadoDestino) throw new ImpuestoError(400, 'El impuesto ya está en ese estado');
  return db.transaction(async (tx) => reversarConRetiroEnTx(tx, imp, estadoDestino, motivo?.trim() || null, ctx, o));
}

/**
 * La escritura de la reversa dentro de una tx ajena (la usan `reversarConRetiroEnTx`, Eliminar y la desaplicación de un
 * comprobante, HU #13903). Las guardas (alcance, mismo estado) son de quien llama. `motivo` null → «(sin motivo)».
 */
export async function reversarEnTx(
  tx: Tx, imp: Pick<typeof flitoImpuestos.$inferSelect, 'id' | 'estado'>,
  estadoDestino: EstadoImpuesto, motivo: string | null, ctx: ImpuestoCtx,
): Promise<typeof flitoImpuestos.$inferSelect> {
  const id = imp.id;
  await bolsaAlReversarImpuesto(tx, id, imp.estado, estadoDestino, motivo ?? 'sin motivo', ctx); // Bug #14815
  const limpiar = estadoDestino === EstadoImpuesto.PENDIENTE
    ? { enviadoPorId: null, enviadoEn: null, pagadoEn: null, motivoRechazo: null, marcadoPorDiferencia: false }
    : {};
  const [u] = await tx.update(flitoImpuestos).set({ estado: estadoDestino, ...limpiar, updatedAt: new Date() }).where(eq(flitoImpuestos.id, id)).returning();
  await auditEnTx(tx, ctx, id, textoConMotivo(`Reversa ${imp.estado}→${estadoDestino}`, motivo));
  await registrarCambio(tx, {
    concepto: 'impuesto', registroId: id,
    estadoAnterior: imp.estado, estadoNuevo: estadoDestino,
    motivo: textoConMotivo('Reversa', motivo), usuarioId: ctx.userId, usuarioEmail: ctx.username,
  });
  // HU #13268 (AC1): la reversa manual a pagado también programa el envío a FLIT 2.
  if (estadoDestino === EstadoImpuesto.PAGADO) await programarEnvioComprobante(tx, id);
  return u!;
}

// Reexport para las rutas.
export { ImpuestoError };
