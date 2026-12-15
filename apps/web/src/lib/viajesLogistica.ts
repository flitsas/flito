// FLITO — Viajes adicionales DE UN TRÁMITE en la consola logística: lo que la sección del detalle, la fila, el modal de
// registro y el registro por placa comparten sin ser UI (HU #12620, Feature #12617; Épica #15055, B3, ADR-0065).
// Diseño: `docs/ux/logistica-viajes-mes-proveedor-15055-slim.md` §2, §3 y §8.
//
// Todo lo que hay aquí es puro y se prueba sin DOM: la ruta, el copy de la fila, la validez de cada campo, el cuerpo del
// POST y la lectura de un fallo. La pantalla escribe por `codigo`: nunca se pinta el `error` del servidor.

import {
  CODIGO_VIAJE_LOGISTICA, nombreMotivoViaje,
  type CausalViajeDto, type GestorViaje, type GestorViajeCuerpo, type ModoPrecioViaje, type RegistrarViajeCuerpo,
  type ViajeLogistica, type ViajeLogisticaSellado,
} from '@operaciones/shared-types';
import { ApiError, esTramiteNoVigente } from './api.ts';
import { pesos } from './pesos.ts';

/** Los tres verbos cuelgan de la misma ruta; el DELETE le añade `/:viajeId`. */
export const rutaViajesDeTramite = (tramiteId: string): string =>
  `/flito/logistica/tramites/${tramiteId}/viajes`;

/** Las causales activas de viaje adicional y los proveedores activos. */
export const RUTA_OPCIONES_VIAJE = '/flito/logistica/viajes/opciones';

export const MAX_DETALLE = 300;
export const MAX_TRANSPORTADORA = 120;

// ── La fila de un viaje ───────────────────────────────────────────────────────────────────────────

/** «Tarifa de la compañía» | «Valor escrito · la tarifa era $ 45.000» | «Valor escrito · sin tarifa». */
export function etiquetaFijacion(viaje: Pick<ViajeLogistica, 'modo' | 'tarifaVigente'>): string {
  if (viaje.modo === 'inicial') return 'Tarifa de la compañía';
  return viaje.tarifaVigente === null ? 'Valor escrito · sin tarifa' : `Valor escrito · la tarifa era ${pesos(viaje.tarifaVigente)}`;
}

/** «Devolución» · «Otro: cliente pidió entrega en sede norte». Vale para la fila viva y para el sello, viejo o nuevo. */
export function textoMotivo(viaje: Pick<ViajeLogisticaSellado, 'motivo' | 'motivoNombre' | 'motivoDetalle'>): string {
  const etiqueta = nombreMotivoViaje(viaje);
  const detalle = viaje.motivoDetalle?.trim();
  return detalle ? `${etiqueta}: ${detalle}` : etiqueta;
}

export const SIN_REGISTRAR = 'Sin registrar';

/**
 * Quién hizo el viaje. `nombre: null` = «Sin registrar»: los viajes de antes de B3 y los sellos viejos, que no traen los
 * campos. Para un usuario de una compañía el dato llega vacío a propósito: la pantalla no pinta la línea.
 */
export function quienLoHizo(
  viaje: Pick<ViajeLogisticaSellado, 'gestor' | 'proveedorNombre' | 'transportadora'>,
): { nombre: string | null; tercero: boolean } {
  if (viaje.gestor === 'proveedor') return { nombre: viaje.proveedorNombre ?? null, tercero: false };
  if (viaje.gestor === 'tercero') return { nombre: viaje.transportadora ?? null, tercero: true };
  return { nombre: null, tercero: false };
}

/** «Transportes Demo Norte» · «Paquetería Demo (tercero)» · «Sin registrar». */
export function textoLoHizo(viaje: Parameters<typeof quienLoHizo>[0]): string {
  const { nombre, tercero } = quienLoHizo(viaje);
  if (!nombre) return SIN_REGISTRAR;
  return tercero ? `${nombre} (tercero)` : nombre;
}

/** Lo que dice la confirmación en fila de «Quitar»: qué deja de cobrarse y cuál es el camino de vuelta. */
export const textoConfirmarQuitar = (viaje: Pick<ViajeLogistica, 'numero' | 'valor'>): string =>
  `Se quita el viaje ${viaje.numero}, de ${pesos(viaje.valor)}, y deja de cobrarse. Un viaje no se edita: para corregirlo, quítelo y regístrelo de nuevo.`;

// ── El valor escrito a mano ───────────────────────────────────────────────────────────────────────

/** «350.000», «$ 350000» → «350000». Lo que no es un entero («1.5», «12,50») queda tal cual para que se marque. */
export function limpiarValor(crudo: string): string {
  const t = crudo.replace(/[$\s\u00A0]/g, '');
  return /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t;
}

export const VALOR_MAYOR_QUE_CERO = `Escriba un valor mayor que ${pesos(0)}.`;
const VALOR_SOLO_NUMEROS = 'Use solo números, sin decimales.';

/** null = válido. Entero mayor que cero, en pesos; el servidor es la fuente de verdad del máximo. */
export function errorDeValor(texto: string): string | null {
  const v = limpiarValor(texto);
  if (v === '') return VALOR_MAYOR_QUE_CERO;
  if (!/^\d+$/.test(v) || !Number.isSafeInteger(Number(v))) return VALOR_SOLO_NUMEROS;
  return Number(v) > 0 ? null : VALOR_MAYOR_QUE_CERO;
}

// ── El formulario de registro ─────────────────────────────────────────────────────────────────────

/** El motivo y su texto: los comparten el registro de uno y el de varias placas. */
export interface MotivoElegido { motivoId: string; detalle: string }

export interface FormularioViaje extends MotivoElegido {
  gestor: GestorViaje;
  proveedorId: string;
  transportadora: string;
  modo: ModoPrecioViaje;
  /** Lo tecleado en «Valor en pesos», tal cual. */
  valor: string;
}

export type CampoViaje = 'motivo' | 'detalle' | 'proveedor' | 'transportadora' | 'valor';
export type ErroresViaje = Partial<Record<CampoViaje, string>>;

export const SIN_MOTIVOS = 'No hay motivos para viajes adicionales. Active uno en «Configuración › Motivos de viaje».';
export const SIN_PROVEEDORES = 'No hay proveedores de logística activos.';
const ELIJA_MOTIVO = 'Elija el motivo.';
const ESCRIBA_MOTIVO = 'Escriba el motivo.';
const ELIJA_PROVEEDOR = 'Elija el proveedor.';
const ESCRIBA_TRANSPORTADORA = 'Escriba el nombre de la transportadora.';

const causalDe = (motivoId: string, causales: readonly CausalViajeDto[]) => causales.find((c) => c.id === motivoId);
/** «Otro» pide escribir cuál fue: lo dice el catálogo (`exigeDetalle`), no el nombre. */
export const exigeDetalle = (motivoId: string, causales: readonly CausalViajeDto[]): boolean =>
  causalDe(motivoId, causales)?.exigeDetalle ?? false;

export function erroresDeMotivo(m: MotivoElegido, causales: readonly CausalViajeDto[]): ErroresViaje {
  if (!causalDe(m.motivoId, causales)) return { motivo: causales.length ? ELIJA_MOTIVO : SIN_MOTIVOS };
  return exigeDetalle(m.motivoId, causales) && !m.detalle.trim() ? { detalle: ESCRIBA_MOTIVO } : {};
}

export function erroresDeGestor(
  g: Pick<FormularioViaje, 'proveedorId' | 'transportadora'> & { gestor: GestorViaje }, proveedores: readonly { id: string }[],
): ErroresViaje {
  if (g.gestor === 'tercero') return g.transportadora.trim() ? {} : { transportadora: ESCRIBA_TRANSPORTADORA };
  if (proveedores.some((p) => p.id === g.proveedorId)) return {};
  return { proveedor: proveedores.length ? ELIJA_PROVEEDOR : SIN_PROVEEDORES };
}

/** Lo que falta o está mal, campo por campo. Vacío = se puede registrar. */
export function erroresDeFormulario(
  f: FormularioViaje, opciones: { causales: readonly CausalViajeDto[]; proveedores: readonly { id: string }[] },
): ErroresViaje {
  const valor = f.modo === 'manual' ? errorDeValor(f.valor) : null;
  return { ...erroresDeMotivo(f, opciones.causales), ...erroresDeGestor(f, opciones.proveedores), ...(valor ? { valor } : {}) };
}

/** El motivo en el cuerpo. El texto solo viaja con un motivo que lo pide: lo escrito antes de cambiar de motivo no se envía. */
export function cuerpoMotivo(m: MotivoElegido, causales: readonly CausalViajeDto[]): { motivoId: string; motivoDetalle?: string } {
  return { motivoId: m.motivoId, ...(exigeDetalle(m.motivoId, causales) ? { motivoDetalle: m.detalle.trim() } : {}) };
}

/** Quién hizo el viaje en el cuerpo: solo lo de la opción elegida. */
export function cuerpoGestor(g: Pick<FormularioViaje, 'gestor' | 'proveedorId' | 'transportadora'>): GestorViajeCuerpo {
  return g.gestor === 'proveedor'
    ? { gestor: 'proveedor', proveedorId: g.proveedorId }
    : { gestor: 'tercero', transportadora: g.transportadora.trim() };
}

/** El body del POST. En `inicial` NO viaja `valor`: la tarifa la copia el servidor. Llamar solo con un formulario válido. */
export function cuerpoRegistro(f: FormularioViaje, causales: readonly CausalViajeDto[]): RegistrarViajeCuerpo {
  const precio = f.modo === 'inicial' ? { modo: 'inicial' as const } : { modo: 'manual' as const, valor: Number(limpiarValor(f.valor)) };
  return { ...precio, ...cuerpoGestor(f), ...cuerpoMotivo(f, causales) };
}

// ── Qué hacer con un error ────────────────────────────────────────────────────────────────────────

/** Lo que falla al PEDIR (la lista o las opciones). El 403 no se reintenta: reintentar no lo arregla. */
export interface ErrorCarga { mensaje: string; reintentable: boolean }

const es403 = (err: unknown) => err instanceof ApiError && err.status === 403;

export function errorDeCarga(err: unknown): ErrorCarga {
  if (es403(err)) return { mensaje: 'No tiene permiso para ver los viajes.', reintentable: false };
  return { mensaje: 'No pudimos cargar los viajes del trámite. Revise la conexión e intente de nuevo.', reintentable: true };
}

export function errorDeOpciones(err: unknown): ErrorCarga {
  if (es403(err)) return { mensaje: SIN_PERMISO_REGISTRAR, reintentable: false };
  return { mensaje: 'No pudimos cargar los datos del viaje. Revise la conexión e intente de nuevo.', reintentable: true };
}

export const SIN_PERMISO_REGISTRAR = 'No tiene permiso para registrar viajes.';
export const LIMITE_CAMBIOS = 'Hizo muchos cambios seguidos. Espere un minuto e intente de nuevo.';

export function codigoDe(err: unknown): string | undefined {
  return err instanceof ApiError ? (err.rawDetails as { codigo?: string } | null | undefined)?.codigo : undefined;
}

/**
 * La lectura de un fallo del POST o del DELETE, en una sola función pura: qué se dice (sin cerrar el modal ni la lista)
 * y qué tiene que rehacer la pantalla.
 */
export interface FalloEscritura {
  mensaje: string;
  /** El campo bajo el que va el mensaje. Sin él, va como aviso del formulario. */
  campo?: CampoViaje;
  /** Repedir la lista: lo que se ve ya no es lo que hay. */
  recargarLista: boolean;
  /** No hay nada que corregir en el formulario: solo queda «Cerrar». */
  definitivo: boolean;
  /** El trámite está liquidado: la sección queda bloqueada en el acto, sin sondear. */
  bloquea: boolean;
  /** La tarifa ya no se puede copiar (falta, o está en $ 0): el formulario pasa a «Otro valor». Sin la clave, no cambió. */
  tarifaAhora?: 0 | null;
  /** El motivo o el proveedor elegidos ya no valen: se releen las opciones. */
  releerOpciones: boolean;
}

const SIN_NADA = { recargarLista: false, definitivo: false, bloquea: false, releerOpciones: false };

/** Los códigos que señalan un campo de los que comparten el registro de uno y el de varias placas. */
export function falloDeCampoComun(codigo: string | undefined): Pick<FalloEscritura, 'mensaje' | 'releerOpciones'> & { campo: CampoViaje } | null {
  switch (codigo) {
    case CODIGO_VIAJE_LOGISTICA.CAUSAL_NO_DISPONIBLE:
      return { campo: 'motivo', mensaje: 'Ese motivo ya no está disponible. Elija otro.', releerOpciones: true };
    case CODIGO_VIAJE_LOGISTICA.CAUSAL_REQUERIDA:
      return { campo: 'detalle', mensaje: ESCRIBA_MOTIVO, releerOpciones: false };
    case CODIGO_VIAJE_LOGISTICA.PROVEEDOR_NO_DISPONIBLE:
      return { campo: 'proveedor', mensaje: 'Ese proveedor ya no está activo. Elija otro.', releerOpciones: true };
    case CODIGO_VIAJE_LOGISTICA.TRANSPORTADORA_REQUERIDA:
      return { campo: 'transportadora', mensaje: ESCRIBA_TRANSPORTADORA, releerOpciones: false };
    default: return null;
  }
}

export function falloDeEscritura(err: unknown, accion: 'registrar' | 'quitar'): FalloEscritura {
  const status = err instanceof ApiError ? err.status : 0;
  const codigo = codigoDe(err);
  const comun = accion === 'registrar' ? falloDeCampoComun(codigo) : null;
  if (comun) return { ...SIN_NADA, ...comun };
  // El trámite cambió en FLIT (`code`, no `codigo`): se mira por su clase.
  if (esTramiteNoVigente(err)) {
    return { ...SIN_NADA, mensaje: 'El trámite cambió en FLIT y ya no admite viajes.', recargarLista: true, definitivo: true };
  }
  switch (codigo) {
    case CODIGO_VIAJE_LOGISTICA.VALOR_REQUERIDO:
      return { ...SIN_NADA, campo: 'valor', mensaje: VALOR_MAYOR_QUE_CERO };
    case CODIGO_VIAJE_LOGISTICA.TARIFA_LOGISTICA_NO_CONFIGURADA:
      return { ...SIN_NADA, campo: 'valor', mensaje: 'La compañía no tiene tarifa de logística. Escriba el valor.', tarifaAhora: null };
    case CODIGO_VIAJE_LOGISTICA.TARIFA_EN_CERO:
      return {
        ...SIN_NADA, campo: 'valor', tarifaAhora: 0,
        mensaje: `La tarifa de la compañía está en ${pesos(0)} y no se puede copiar. Escriba el valor.`,
      };
    case CODIGO_VIAJE_LOGISTICA.TRAMITE_LIQUIDADO:
      return {
        ...SIN_NADA, mensaje: 'El trámite ya está liquidado: no se pueden registrar ni quitar viajes.',
        recargarLista: true, definitivo: true, bloquea: true,
      };
    case CODIGO_VIAJE_LOGISTICA.LOGISTICA_AUTOGESTIONADA:
      return { ...SIN_NADA, mensaje: NO_GESTIONA, recargarLista: true, definitivo: true };
    case CODIGO_VIAJE_LOGISTICA.VIAJE_NO_ENCONTRADO:
      return { ...SIN_NADA, mensaje: 'Ese viaje ya no estaba en el trámite. Actualizamos la lista.', recargarLista: true };
    case CODIGO_VIAJE_LOGISTICA.DATOS_INVALIDOS:
      if (accion === 'registrar') return { ...SIN_NADA, mensaje: 'No pudimos registrar el viaje. Revise los datos e intente de nuevo.' };
      break;
    default:
  }
  if (status === 404) return { ...SIN_NADA, mensaje: 'Este trámite ya no existe.', definitivo: true };
  if (status === 403) {
    return { ...SIN_NADA, mensaje: accion === 'registrar' ? SIN_PERMISO_REGISTRAR : 'No tiene permiso para quitar viajes.' };
  }
  if (status === 429) return { ...SIN_NADA, mensaje: LIMITE_CAMBIOS };
  return {
    ...SIN_NADA,
    mensaje: accion === 'registrar'
      ? 'No pudimos registrar el viaje. Revise la conexión e intente de nuevo: no quedará repetido.'
      : 'No pudimos quitar el viaje. Revise la conexión e intente de nuevo.',
  };
}

export const NO_GESTIONA = 'FLITO no gestiona la logística de este trámite, así que no se le registran viajes.';

/** Por qué no se registran ni se quitan viajes (ADR-0065, P5): un trámite liquidado se puede reversar; uno facturado, no. */
export const TEXTO_BLOQUEO = {
  liquidado: {
    chip: 'Liquidado', titulo: 'El trámite está liquidado',
    texto: 'No se pueden registrar ni quitar viajes. Para cambiarlos, reverse la liquidación en «Reporte de costos».',
  },
  facturado: {
    chip: 'Facturado', titulo: 'El trámite está facturado',
    texto: 'No se pueden registrar ni quitar viajes, y la liquidación ya no se puede reversar.',
  },
} as const;
