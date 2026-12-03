// FLITO «adquirido» de DERECHOS (Épica #14596, ADR-0055 §2-3, Bloque 2): el RUNT confirma la compra
// del derecho cuando el vehículo está ACTIVO y su solicitud de trámite más reciente (no preasignación)
// está AUTORIZADA y fue radicada a ±3 días de la aprobación del trámite FLIT.
//
// RN-D1  «Más reciente» = la de fecha de solicitud mayor, excluidas las preasignaciones.
// RN-D2  Sin fecha de aprobación del trámite no hay ventana: `no_concluyente`, nunca `adquirido`.
// RN-D3  Una solicitud sin fecha entre las que cuentan deja la regla `no_concluyente`: con un dato
//        que falta no se puede saber cuál es la más reciente.
// I2     Esta función recibe una respuesta del RUNT ya obtenida. Un fallo de consulta no llega aquí.

import { diaEnBogota } from '../flito-soat/flito-soat-cliente-runt.js';

/** Tolerancia de la fecha de solicitud frente a la de aprobación, en días corridos (RN-D1). */
export const VENTANA_DERECHOS_DIAS = 3;

export interface SolicitudRuntDerecho {
  tipo: string | null;
  estado: string | null;
  /** `yyyy-mm-dd` de la fecha de solicitud, o `null` si no llegó o no es una fecha. */
  dia: string | null;
  preasignacion: boolean;
}

export type MotivoNoConcluyente =
  | 'sin_fecha_aprobacion' | 'sin_fecha_solicitud';

export type DesenlaceDerecho =
  | { estado: 'adquirido' }
  | { estado: 'no_adquirido' }
  | { estado: 'no_concluyente'; motivo: MotivoNoConcluyente };

// Alias de los campos del RUNT. Los nombres de `solicitudes[]` NO están verificados contra una
// respuesta real del RUNT: el repo no trae fixture de esa forma. Se leen con alias para que la
// confirmación con una respuesta real sea un cambio de una línea, no de la regla.
const ALIAS_ESTADO_VEHICULO = ['estadoAutomotor', 'estadoVehiculo'] as const;
const ALIAS_ESTADO_SOLICITUD = ['estado', 'estadoSolicitud'] as const;
const ALIAS_FECHA_SOLICITUD = ['fechaSolicitud', 'fechaRadicacion', 'fecha'] as const;
const ALIAS_TIPO_SOLICITUD = ['tipoSolicitud', 'tipo', 'nombreTipo', 'claseSolicitud'] as const;

type Registro = Record<string, unknown>;

function esRegistro(v: unknown): v is Registro {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function texto(fuente: Registro, claves: readonly string[]): string | null {
  for (const k of claves) {
    const v = fuente[k];
    if (v === null || v === undefined) continue;
    const s = String(v).trim();
    if (s.length > 0 && s.toLowerCase() !== 'null') return s;
  }
  return null;
}

/** `yyyy-mm-dd` del prefijo de una fecha del RUNT; `null` si no empieza por una fecha. */
function diaDe(valor: string | null): string | null {
  if (!valor) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(valor);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/** Días corridos entre dos `yyyy-mm-dd`, en valor absoluto. Aritmética UTC, sin huso. */
function diasEntre(a: string, b: string): number {
  const ms = (s: string) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
  return Math.abs(ms(a) - ms(b)) / 86_400_000;
}

/** Las solicitudes de `data.solicitudes[]`, normalizadas. Lista vacía si el RUNT no trae el arreglo. */
export function solicitudesRuntDerecho(data: unknown): SolicitudRuntDerecho[] {
  const raiz: Registro = esRegistro(data) ? data : {};
  const lista: unknown[] = Array.isArray(raiz.solicitudes) ? raiz.solicitudes : [];
  return lista.filter(esRegistro).map((s) => {
    const tipo = texto(s, ALIAS_TIPO_SOLICITUD);
    const estado = texto(s, ALIAS_ESTADO_SOLICITUD);
    return {
      tipo,
      estado,
      dia: diaDe(texto(s, ALIAS_FECHA_SOLICITUD)),
      preasignacion: /PREASIGNA/i.test(`${tipo ?? ''} ${estado ?? ''}`),
    };
  });
}

/**
 * El desenlace del derecho según la respuesta del RUNT y la fecha de aprobación del trámite FLIT.
 *
 * Función pura: sin red, sin base, sin reloj del proceso (la fecha de aprobación ya viene del trámite).
 */
export function derechoAdquiridoPorRunt(data: unknown, fechaAprobacion: Date | null): DesenlaceDerecho {
  if (fechaAprobacion === null) return { estado: 'no_concluyente', motivo: 'sin_fecha_aprobacion' };

  const raiz: Registro = esRegistro(data) ? data : {};
  const vehiculo: Registro = esRegistro(raiz.vehiculo) ? raiz.vehiculo : {};
  if (texto(vehiculo, ALIAS_ESTADO_VEHICULO)?.toUpperCase() !== 'ACTIVO') return { estado: 'no_adquirido' };

  const considerables = solicitudesRuntDerecho(data).filter((s) => !s.preasignacion);
  if (considerables.length === 0) return { estado: 'no_adquirido' };
  if (considerables.some((s) => s.dia === null)) return { estado: 'no_concluyente', motivo: 'sin_fecha_solicitud' };

  const masReciente = [...considerables].sort((a, b) => (b.dia ?? '').localeCompare(a.dia ?? ''))[0]!;
  if (masReciente.estado?.toUpperCase() !== 'AUTORIZADA') return { estado: 'no_adquirido' };

  const aprobacion = diaEnBogota(fechaAprobacion);
  return diasEntre(masReciente.dia!, aprobacion) <= VENTANA_DERECHOS_DIAS
    ? { estado: 'adquirido' }
    : { estado: 'no_adquirido' };
}

/** Lo que el detector escribe sobre `adquirido_*` de la cola de derechos. Vacío si no hay compra. */
export const FUENTE_ADQUIRIDO_DERECHO = 'runt_derecho';
