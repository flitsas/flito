// FLITO — Logística · registro de viajes adicionales por placa (HU #14128, Feature #14095; Épica #15055, B3, ADR-0065).
// Diseño: `docs/ux/logistica-viajes-mes-proveedor-15055-slim.md` §4. Funciones puras: lo que se pega, lo que se valida, el
// cuerpo y el copy de cada rechazo. La placa es cuasi-PII: vive en estado y body, nunca en URL, localStorage ni consola.

import type { CausalViajeDto, GestorViaje, ViajeLogistica, ViajesMasivoCuerpo } from '@operaciones/shared-types';
import { ApiError } from './api.ts';
import { pesos } from './pesos.ts';
import {
  LIMITE_CAMBIOS, SIN_PERMISO_REGISTRAR, codigoDe, cuerpoGestor, cuerpoMotivo, erroresDeGestor, erroresDeMotivo, falloDeCampoComun,
  limpiarValor, type CampoViaje, type ErroresViaje, type MotivoElegido,
} from './viajesLogistica.ts';

export const MAX_PLACAS_MASIVO = 200;
export const RUTA_VIAJES_MASIVO = '/flito/logistica/viajes/masivo';

export interface CandidatoMasivo { tramiteId: string; idFlit: string }
export interface CreadoMasivo {
  placa: string; tramiteId: string; idFlit: string; viaje: ViajeLogistica;
  /** El trámite ya tenía un envío cobrado por paquetería o correo: se avisa y no se impide (R12). */
  envioExterno: boolean;
}
export interface RechazoMasivo { placa: string; motivo: string; codigo: string; candidatos?: CandidatoMasivo[] }
export interface RespuestaMasivo { creados: CreadoMasivo[]; rechazados: RechazoMasivo[] }

export interface PlacaPegada { placa: string; valor: string }

const ES_NUMERO = /^\$?[\d.]+$/;

/** Una placa por línea o separadas por coma, `;`, espacio o tab; una 2.ª columna numérica es el valor. */
export function parsearPlacas(texto: string): PlacaPegada[] {
  const salida: PlacaPegada[] = [];
  for (const linea of texto.split(/\r?\n/)) {
    const tokens = linea.replace(/\$\s+/g, '$').split(/[\t;, ]+/).map((t) => t.trim()).filter(Boolean);
    if (tokens.length === 0) continue;
    if (tokens.length === 2 && ES_NUMERO.test(tokens[1])) {
      salida.push({ placa: tokens[0].toUpperCase(), valor: limpiarValor(tokens[1]) });
    } else {
      for (const t of tokens) salida.push({ placa: t.toUpperCase(), valor: '' });
    }
  }
  return salida;
}

export interface ResultadoAgregar { nuevas: PlacaPegada[]; repetidas: number; sobrantes: PlacaPegada[] }

/** Separa lo que entra, lo repetido (se omite) y lo que no cabe en el tope (se queda en el cuadro). */
export function repartirPegado(pegadas: PlacaPegada[], existentes: readonly string[]): ResultadoAgregar {
  const vistas = new Set(existentes);
  const nuevas: PlacaPegada[] = [];
  const sobrantes: PlacaPegada[] = [];
  let repetidas = 0;
  for (const p of pegadas) {
    if (vistas.has(p.placa)) { repetidas++; continue; }
    vistas.add(p.placa);
    if (existentes.length + nuevas.length < MAX_PLACAS_MASIVO) nuevas.push(p);
    else sobrantes.push(p);
  }
  return { nuevas, repetidas, sobrantes };
}

export const textoDeSobrantes = (s: readonly PlacaPegada[]): string =>
  s.map((p) => (p.valor ? `${p.placa}\t${p.valor}` : p.placa)).join('\n');

export const plural = (n: number, uno: string, varios: string): string => `${n} ${n === 1 ? uno : varios}`;

// ── Quién hizo los viajes: común a la tanda ───────────────────────────────────────────────────────

/** Por defecto, cada placa toma el proveedor de su compañía (R17). */
export type QuienMasivo = 'proveedor_de_la_compania' | GestorViaje;
export interface ComunMasivo extends MotivoElegido { quien: QuienMasivo; proveedorId: string; transportadora: string }
export const COMUN_VACIO: ComunMasivo = { motivoId: '', detalle: '', quien: 'proveedor_de_la_compania', proveedorId: '', transportadora: '' };

export function erroresDeComun(
  c: ComunMasivo, opciones: { causales: readonly CausalViajeDto[]; proveedores: readonly { id: string }[] },
): ErroresViaje {
  const deQuien = c.quien === 'proveedor_de_la_compania' ? {} : erroresDeGestor({ ...c, gestor: c.quien }, opciones.proveedores);
  return { ...erroresDeMotivo(c, opciones.causales), ...deQuien };
}

export function cuerpoMasivo(
  items: readonly PlacaPegada[], c: ComunMasivo, causales: readonly CausalViajeDto[],
): ViajesMasivoCuerpo {
  const lista = items.map((f) => ({ placa: f.placa, valor: Number(limpiarValor(f.valor)) }));
  const motivo = cuerpoMotivo(c, causales);
  return c.quien === 'proveedor_de_la_compania'
    ? { items: lista, ...motivo, gestor: 'proveedor_de_la_compania' }
    : { items: lista, ...motivo, ...cuerpoGestor({ ...c, gestor: c.quien }) };
}

// ── El resultado ──────────────────────────────────────────────────────────────────────────────────

/** Rechazos que se arreglan en esta pantalla (el resto queda solo en el resultado). */
export const CODIGOS_CORREGIBLES: readonly string[] = ['NO_ENCONTRADO', 'PLACA_INVALIDA', 'VALOR_INVALIDO', 'SIN_PROVEEDOR'];

/** Copy por código (trato de usted). Nunca se pinta el `motivo` crudo del servidor. */
export function textoDeRechazo(r: Pick<RechazoMasivo, 'codigo' | 'candidatos'>): string {
  switch (r.codigo) {
    case 'NO_ENCONTRADO': return 'No encontramos un trámite entregado o aprobado con esta placa. Revise que esté bien escrita.';
    case 'VARIOS_TRAMITES_APROBADOS': {
      const ids = (r.candidatos ?? []).map((c) => c.idFlit).join(', ');
      return `La placa tiene varios trámites${ids ? ` (${ids})` : ''}. Registre el viaje desde el detalle del que corresponda.`;
    }
    case 'SIN_PROVEEDOR': return 'La compañía no tiene proveedor de logística. Registre esta placa eligiendo quién hizo el viaje.';
    case 'VALOR_INVALIDO': return `Escriba un valor mayor que ${pesos(0)}, sin decimales.`;
    case 'PLACA_INVALIDA': return 'La placa no tiene un formato válido. Corríjala.';
    case 'PLACA_REPETIDA': return 'La placa estaba repetida; se tomó una sola vez.';
    case 'TRAMITE_LIQUIDADO': return 'El trámite está liquidado. Para registrar el viaje, reverse la liquidación en «Reporte de costos».';
    case 'LOGISTICA_AUTOGESTIONADA': return 'FLITO no gestiona la logística de este trámite.';
    case 'TRAMITE_NO_VIGENTE': return 'El trámite cambió en FLIT y ya no admite viajes.';
    default: return 'No pudimos registrar este viaje. Intente de nuevo.';
  }
}

export interface FalloSolicitud {
  mensaje: string;
  reintentable: boolean;
  /** El motivo o quién hizo los viajes: el mensaje va bajo ese campo. */
  campo?: CampoViaje;
  releerOpciones?: boolean;
}

/** Error de TODA la solicitud (red, 5xx, 403, 400/422): copy por causa, nunca `e.message`. */
export function falloDeSolicitud(err: unknown): FalloSolicitud {
  const status = err instanceof ApiError ? err.status : 0;
  const comun = falloDeCampoComun(codigoDe(err));
  if (comun) return { ...comun, reintentable: false };
  if (status === 403) return { mensaje: SIN_PERMISO_REGISTRAR, reintentable: false };
  if (status === 429) return { mensaje: LIMITE_CAMBIOS, reintentable: true };
  if (status === 400 || status === 422) {
    return { mensaje: 'No pudimos registrar los viajes. Revise la lista; sus placas siguen ahí.', reintentable: false };
  }
  return {
    mensaje: 'No pudimos confirmar el registro. Sus placas siguen en la lista; intente de nuevo: lo ya registrado no se repite.',
    reintentable: true,
  };
}
