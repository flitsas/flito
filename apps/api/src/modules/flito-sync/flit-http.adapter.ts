// FLITO — adaptador HTTP de FLIT (real). Consume el reporte público de trámites y el file-manager de
// facturas. Solo lectura. Ver docs/integracion/integracionFlit.md.

import { loggerFor } from '../../shared/logger.js';
import { motorYSerieParaVehiculo } from '../runt/vehiculo-motor-serie.js';
import { campoFlit, type FlitPort, type RangoSync, type TramiteFlit } from './flit.port.js';

const log = loggerFor('flit-http');

// Host del API de FLIT. Configurable por si cambia de ambiente; default = el del doc de integración.
const BASE = (process.env.FLIT_BASE_URL ?? 'https://1qmxln7fa7.execute-api.us-east-1.amazonaws.com/pdn').replace(/\/$/, '');
const REPORT_TYPE_ID = 18; // SIEMPRE 18 (doc §parámetros).

/**
 * Tope de una llamada al reporte (HU #13629, D5). Sin él, un FLIT 1 colgado retendría el candado de la
 * lectura automática (y su `enCurso`) indefinidamente y pararía todas las lecturas siguientes.
 */
export const FLIT1_REPORTE_TIMEOUT_MS = 5 * 60 * 1000;

/**
 * Fallo al pedir el reporte de FLIT 1 (HU #13629, D5/D8). Lleva un código técnico y el status HTTP, NUNCA
 * el cuerpo de la respuesta: puede traer PII y antes acababa en el log y en el 500 de la ruta manual.
 * Códigos (`^[a-z0-9_]{1,40}$`, CHECK de la 0241): `flit1_http_<status>`, `flit1_timeout`, `flit1_red`,
 * `flit1_respuesta_invalida`.
 */
export class Flit1ReporteError extends Error {
  constructor(public readonly codigo: string, public readonly status: number | null = null) {
    super(`Reporte de FLIT 1 no disponible (${codigo})`);
    this.name = 'Flit1ReporteError';
  }
}

function esTimeout(e: unknown): boolean {
  return e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
}

// Item crudo del reporte. Solo tipamos lo que usamos; el resto viaja en `raw`.
export interface ItemFlit {
  Id: string; Vin?: string; Placa?: string; Ciudad?: string; Estado?: string; Tramite?: string;
  factura?: string; nombres?: string; apellidos?: string; cedulanit?: string; direccion?: string;
  celular?: string; correoelectronico?: string; Transito?: string; CompaniaGestora?: string;
  fecha_aprobacion?: string | null;
  /**
   * Código DIVIPOLA de la secretaría, que el reporte SÍ trae desde 2026-07. Es la vía autoritativa
   * para emparejar el organismo: hasta ahora había que deducirlo del nombre o la ciudad, que llegan
   * como texto libre ("STRIA TTOyTTE MCPAL FUNZA") y fallan ante cualquier variación de escritura.
   */
  codigoSecretaria?: string;
  /** Fecha de creación del trámite en FLIT. Campo reciente del reporte: puede no venir. */
  fechaCreacion?: string | null;
  /** También nuevos en el reporte; aún sin uso en FLITO, viajan en `raw`. */
  modelo?: string; tipo?: string;
  /**
   * Datos técnicos del vehículo (HU #11906). Medido contra el reporte real el 2026-08-27 (2733
   * items): las tres claves vienen SIEMPRE y siempre como cadena. Se tipan opcionales igual que el
   * resto de este `interface` porque describe JSON de un tercero, no una promesa nuestra: el que
   * afirma que el valor puede faltar y aun así el mapeo no rompe es `TramiteFlit`, con su `null`.
   */
  cilindraje?: string; carroceria?: string; tipoServicio?: string;
  /** Clase del vehículo (Épica #14713). FLIT 1 la manda; hasta ahora el adaptador no la leía. */
  clase?: string;
  /** Número de motor y de serie (Bug #12643). Nombres confirmados con FLIT; se tipan como el resto. */
  numeroMotor?: string; numeroSerie?: string;
  /** Persona que gestiona el trámite (PII). Opcionales: el reporte puede no traerlos aún. */
  nombreGestor?: string; correoGestor?: string;
}
const s = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

/**
 * Ancho de las columnas de `vehicles` donde aterrizan los tres datos técnicos (migración 0166).
 *
 * Se exporta para que el test de paridad los contraste con `getTableConfig(vehicles)` en vez de
 * dejarlos como números sueltos: un guardián que se separa de su columna no protege de nada.
 */
export const MAX_DATOS_VEHICULO = { cilindraje: 10, carroceria: 60, tipoServicio: 30, clase: 50 } as const;

/** Ancho de `flito_tramites.nombre_gestor` / `correo_gestor` (migración 0320); el test de paridad lo contrasta. */
export const MAX_GESTOR = { nombreGestor: 200, correoGestor: 254 } as const;

/**
 * Como `acotado`, para el gestor (tres estados, Épica #14713): ausente → `undefined`, vacío → `null`, y lo que no
 * cabe se descarta a `undefined` (con warn sin el valor): un dato mal formado no borra el guardado.
 */
export function gestorAcotado(v: unknown, campo: keyof typeof MAX_GESTOR, idFlit: string): string | null | undefined {
  const valor = campoFlit(v);
  if (!valor) return valor;
  if (valor.length > MAX_GESTOR[campo]) {
    log.warn({ idFlit, campo, longitud: valor.length, max: MAX_GESTOR[campo] }, 'dato del gestor más largo que su columna: se descarta');
    return undefined;
  }
  return valor;
}

/**
 * `campoFlit()` (tres estados: ausente → `undefined`, vacío → `null`, texto) + tope de longitud. Lo que no
 * cabe en la columna se DESCARTA a `undefined` con un warn —se conserva lo guardado: un dato inválido del
 * proveedor no es un vacío explícito y no debe borrar nada—; no se trunca.
 *
 * Los dos motivos, en orden de importancia:
 *   1. Truncar cambia el dato. Un cilindraje recortado es OTRO cilindraje, y saldría en la cola con
 *      el mismo aspecto de dato bueno que los demás. Es el argumento ya escrito para
 *      `owner_document` en `titularDe()` (flito-sync.service.ts).
 *   2. Dejarlo pasar entero sería un `22001 value too long` DENTRO de la transacción de ese trámite
 *      —el sync envuelve uno por transacción con try/catch—, así que ese trámite se caería del sync
 *      en esa corrida y en todas las siguientes, con el único rastro en un `log.error`.
 *
 * El `log.warn` lleva el id del trámite, el campo y la longitud; NO el valor, para que un campo mal
 * alineado por el proveedor (una dirección donde debía ir la carrocería) no acabe en el log.
 */
function acotado(v: unknown, campo: keyof typeof MAX_DATOS_VEHICULO, idFlit: string): string | null | undefined {
  const valor = campoFlit(v);
  if (!valor) return valor;
  const max = MAX_DATOS_VEHICULO[campo];
  if (valor.length > max) {
    log.warn({ idFlit, campo, longitud: valor.length, max }, 'valor de FLIT más largo que su columna: se descarta');
    return undefined;
  }
  return valor;
}

/**
 * `numeroMotor`/`numeroSerie` del reporte → `numMotor`/`numSerie` del puerto, en tres estados (Épica #14713):
 * clave ausente → `undefined` (conserva), vacía → `null` (limpia), con valor → el recortado del RUNT.
 */
function motorYSerie(it: ItemFlit): Pick<TramiteFlit, 'numMotor' | 'numSerie'> {
  const motor = campoFlit(it.numeroMotor);
  const serie = campoFlit(it.numeroSerie);
  const ms = motorYSerieParaVehiculo({ numMotor: motor ?? null, numSerie: serie ?? null }, log);
  return {
    numMotor: motor === undefined ? undefined : ms.numMotor ?? null,
    numSerie: serie === undefined ? undefined : ms.numSerie ?? null,
  };
}

/**
 * Copia del ítem para `flit_raw` sin el gestor (Habeas Data, AGENTS.md §14/§16): `nombreGestor` y
 * `correoGestor` son PII y van solo a sus columnas tipadas. Mismo criterio que `rawSinPii` de FLIT 2.
 */
function rawSinGestor(it: ItemFlit): ItemFlit {
  const copia: ItemFlit = { ...it };
  delete copia.nombreGestor;
  delete copia.correoGestor;
  return copia;
}

export function aTramite(it: ItemFlit): TramiteFlit {
  const nombre = `${it.nombres ?? ''} ${it.apellidos ?? ''}`.trim();
  return {
    idFlit: it.Id,
    estadoFlit: s(it.Estado) ?? 'Desconocido',
    vin: s(it.Vin) ?? '',
    placa: s(it.Placa),
    ciudad: s(it.Ciudad),
    tipoTramite: s(it.Tramite),
    facturaVentaFlitId: s(it.factura),
    companiaNit: s(it.CompaniaGestora),
    transitoNombre: s(it.Transito),
    // El reporte ya trae el código DIVIPOLA. El sync lo usa primero y solo cae a ciudad/nombre si
    // ese código no corresponde a un organismo configurado en FLITO.
    organismoCodigo: s(it.codigoSecretaria),
    fechaAprobacion: s(it.fecha_aprobacion ?? null),
    fechaCreacionFlit: s(it.fechaCreacion ?? null),
    // HU #11906 + Épica #14713 (decisión 8): tres estados — ausente → `undefined` (el sync conserva), vacío →
    // `null` (el sync limpia; la cola pinta «—»), valor → se escribe. `tipo` y `modelo` siguen SIN mapear.
    cilindraje: acotado(it.cilindraje, 'cilindraje', it.Id),
    carroceria: acotado(it.carroceria, 'carroceria', it.Id),
    tipoServicio: acotado(it.tipoServicio, 'tipoServicio', it.Id),
    // Épica #14713 (decisión 4): la clase, que la regla de motos ≤125 cc del impuesto necesita. Va a `vehicle_class`.
    clase: acotado(it.clase, 'clase', it.Id),
    // Bug #12643. Motor y serie NO pasan por `acotado()` (que descarta) sino por la regla del RUNT,
    // que RECORTA a 50: van a la misma columna de `vehicles` y un mismo dato no puede tener dos
    // destinos según quién lo traiga. El porqué de truncar está en `recortado()` del helper.
    ...motorYSerie(it),
    nombreGestor: gestorAcotado(it.nombreGestor, 'nombreGestor', it.Id),
    correoGestor: gestorAcotado(it.correoGestor, 'correoGestor', it.Id),
    tipoPropiedad: 'unico_propietario', // el reporte trae un titular por trámite.
    compradores: [{
      nombreCompleto: nombre || '(sin nombre)',
      numeroDocumento: s(it.cedulanit) ?? '',
      correo: s(it.correoelectronico),
      celular: s(it.celular),
      direccion: s(it.direccion),
    }],
    valorImpuestoLiquidado: null, // el reporte no lo trae.
    raw: rawSinGestor(it),
  };
}

export function createFlitHttpAdapter(): FlitPort {
  return {
    async obtenerTramites(rango: RangoSync): Promise<TramiteFlit[]> {
      const qs = new URLSearchParams({
        'filter.initialDate': `$gte:${rango.initialDate}`,
        'filter.finalDate': `$lt:${rango.finalDate}`,
        'filter.reportTypeId': `$eq:${REPORT_TYPE_ID}`,
        'filter.trafficSecretary': '$eq:-1',
        'filter.companyRegistered': '$eq:-1',
        'filter.procedure': '$eq:-1',
      });
      const url = `${BASE}/api/v1/report/vehicle-report?${qs.toString()}`;
      let res: Response;
      try {
        res = await fetch(url, { signal: AbortSignal.timeout(FLIT1_REPORTE_TIMEOUT_MS) });
      } catch (e) {
        throw new Flit1ReporteError(esTimeout(e) ? 'flit1_timeout' : 'flit1_red');
      }
      if (!res.ok) {
        // El cuerpo se descarta sin leerlo al log ni al error (D8).
        await res.body?.cancel().catch(() => undefined);
        throw new Flit1ReporteError(`flit1_http_${res.status}`, res.status);
      }
      let body: { data?: ItemFlit[] };
      try {
        body = await res.json() as { data?: ItemFlit[] };
      } catch (e) {
        throw new Flit1ReporteError(esTimeout(e) ? 'flit1_timeout' : 'flit1_respuesta_invalida', res.status);
      }
      // JSON que no es objeto: respuesta inválida. Un objeto sin `data` sigue siendo «cero trámites» (como antes).
      if (!body || typeof body !== 'object') throw new Flit1ReporteError('flit1_respuesta_invalida', res.status);
      const items = Array.isArray(body.data) ? body.data : [];
      log.info({ total: items.length, rango }, 'reporte FLIT recibido');
      return items.filter((it) => it && it.Id).map(aTramite);
    },

    async obtenerUrlFactura(facturaId: string): Promise<string | null> {
      if (!facturaId) return null;
      const url = `${BASE}/api/v1/file-manager/${encodeURIComponent(facturaId)}/presigned-url`;
      const res = await fetch(url);
      if (!res.ok) { log.warn({ facturaId, status: res.status }, 'factura no disponible'); return null; }
      const body = await res.json() as { presignedUrl?: { url?: string } };
      return body.presignedUrl?.url ?? null;
    },

    async marcarEntregado(idFlit: string): Promise<void> {
      // Solo lectura: FLIT no expone escritura. La entrega se registra localmente.
      log.debug({ idFlit }, 'marcarEntregado no-op (integración de solo lectura)');
    },
  };
}
