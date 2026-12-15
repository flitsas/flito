// Épica #15055, B2 (ADR-0064) — copy del muro de la cuenta. Los textos salen del `codigo` y del `detalle` del servidor,
// nunca de su `error`. La placa solo se usa en pantalla (regla 14): ni en la URL, ni guardada, ni en la consola.
import type {
  EstadoFlitCuenta, ErrorMuroDto, FilaMuroCuentaDto, FiltroMuroCuenta, MotivoNoAgregable, MotivoNoEntra, MuroCuentaDto,
  VentanaMuroDias,
} from '@operaciones/shared-types';
import { ApiError, esTramiteNoVigente } from '../../../../lib/api';
import { conPunto } from '../../../../lib/tramos';
import { codigoDe } from '../../../../lib/viajesCliente';
import { formatoPlaca } from '../../../flit/Placa';
import { ERROR_PLACA_FORMATO } from '../historial/useHistorialPlaca';

export const TITULO_MURO = 'Muro de la cuenta';
export const ERROR_CARGA = 'No pudimos cargar el muro de la cuenta. Revise la conexión e intente de nuevo.';
export const PLACA_VACIA = 'Escriba la placa.';
export const YA_ENTRA = 'La placa ya está en la cuenta.';
export const SIN_TRAMITE = 'No hay un trámite con esa placa.';
/** Por qué no se ofrece «Registrar viaje adicional…» (ADR-0065 §6). */
export const POR_QUE_REGISTRAR: Record<NonNullable<FilaMuroCuentaDto['viajeBloqueado']>, string> = {
  no_entra: 'El trámite no entra a la cuenta.',
  liquidado: 'El trámite está liquidado. Reverse la liquidación en «Reporte de costos».',
  facturado: 'El trámite está facturado.',
};
export const ERROR_DATOS_VIAJE = 'No pudimos cargar los datos del viaje. Revise la conexión e intente de nuevo.';
/** Por qué no sale de la cuenta, por `codigo`: repetir no cambia nada, así que el diálogo solo deja cerrar. */
const NO_SE_QUITA: Record<string, string> = {
  EN_RECOGIDA: 'No se puede quitar: sus documentos ya salieron a recogida.',
  CON_VIAJES_ADICIONALES: 'No se puede quitar: el trámite tiene viajes adicionales. Quítelos primero en el detalle del trámite.',
};
/** El texto del rechazo definitivo al quitar, o `null` si el error es otro. También lo usa «Revocar» en Trámites. */
export const noSeQuita = (e: unknown): string | null => NO_SE_QUITA[codigoDe(e) ?? ''] ?? null;
export const SIN_PERMISO = 'No tiene permiso para cambiar la cuenta de logística. Si cree que es un error, pida acceso a un administrador.';
const LIMITE = 'Hizo muchos cambios seguidos. Espere un minuto e intente de nuevo.';
const NO_VIGENTE = 'El trámite cambió en FLIT y ya no se puede agregar a la cuenta.';

export const ESTADO_FLIT: Record<EstadoFlitCuenta, string> = { entregado: 'Entregado', aprobado: 'Aprobado' };

export const MOTIVO_NO_ENTRA: Record<MotivoNoEntra, string> = {
  sin_compania: 'Sin compañía',
  cerrado_por_depuracion: 'Cerrado por depuración',
  logistica_apagada: 'Logística apagada',
  aprobado_antes_de_habilitar: 'Aprobado antes de habilitar la logística',
};

const NO_AGREGABLE: Record<MotivoNoAgregable, string> = {
  sin_compania: 'No se puede agregar: el trámite no tiene compañía.',
  cerrado_por_depuracion: 'No se puede agregar: el trámite se cerró por depuración.',
};

/** Las pastillas, en su orden, con la cifra de cada una. */
export const PASTILLAS: ReadonlyArray<{ valor: FiltroMuroCuenta; texto: string; cifra: keyof MuroCuentaDto['cifras'] }> = [
  { valor: 'todos', texto: 'Todos', cifra: 'todos' },
  { valor: 'entregados', texto: 'Entregados', cifra: 'entregados' },
  { valor: 'aprobados', texto: 'Aprobados', cifra: 'aprobados' },
  { valor: 'no_entran', texto: 'No entran', cifra: 'noEntran' },
  { valor: 'ya_entran', texto: 'Ya entran', cifra: 'yaEntran' },
];

const VACIO: Record<FiltroMuroCuenta, { texto: string; detalle: string }> = {
  todos: {
    texto: 'No hay trámites entregados ni aprobados',
    detalle: 'Cuando un trámite quede entregado o aprobado, aparece aquí con su estado en la cuenta.',
  },
  entregados: { texto: 'No hay trámites entregados', detalle: 'Vea «Todos» para el resto del muro.' },
  aprobados: { texto: 'No hay trámites aprobados', detalle: 'Vea «Todos» para el resto del muro.' },
  no_entran: {
    texto: 'No hay trámites entregados ni aprobados por fuera de la cuenta',
    detalle: 'Todos los trámites del muro entran a la cuenta de logística.',
  },
  ya_entran: {
    texto: 'Ningún trámite entra todavía a la cuenta',
    detalle: 'Entran solos los de compañías con la logística prendida, o los que agregue con su placa.',
  },
};
/** El vacío dice la ventana: fuera de ella puede haber trámites. */
export const textoVacio = (filtro: FiltroMuroCuenta, dias: VentanaMuroDias) => ({
  texto: `${VACIO[filtro].texto} en los últimos ${dias} días.`, detalle: VACIO[filtro].detalle,
});

export const placaDe = (f: FilaMuroCuentaDto) => (f.placa ? formatoPlaca(f.placa) : 'Sin placa');
export const companiaDe = (f: FilaMuroCuentaDto) => f.companiaNombre ?? 'Sin compañía';
/** Segunda línea de Compañía (la columna Logística pasó aquí, ADR-0065 §6). */
export const logisticaDe = (f: FilaMuroCuentaDto): string | null => {
  if (f.logistica === 'prendida') return 'Logística prendida';
  if (f.logistica === 'apagada') return 'Logística apagada';
  return null;
};
/** «Traspaso F-20210». */
export const tramiteDe = (f: FilaMuroCuentaDto) => `${f.tipoTramite ?? 'Trámite'} ${f.idFlit}`;
/** Antetítulo del modal desde el muro: «Placa ZZA 101 · Traspaso F-20101». */
export const antetituloViaje = (f: FilaMuroCuentaDto) => `Placa ${placaDe(f)} · ${tramiteDe(f)}`;

export const textoAgregada = (f: FilaMuroCuentaDto) =>
  conPunto(`${placaDe(f)} entró a la cuenta: ${tramiteDe(f)} de ${companiaDe(f)}`);
export const textoSinProveedor = (f: FilaMuroCuentaDto) =>
  `${companiaDe(f)} no tiene proveedor de logística: en «Hoy», ${tramiteDe(f)} queda bloqueado hasta que se le asigne uno en «Clientes y proveedores».`;
export const textoQuitada = (f: FilaMuroCuentaDto) =>
  conPunto(`${placaDe(f)} salió de la cuenta: ${tramiteDe(f)} de ${companiaDe(f)}`);
/**
 * `avisoLiquidado`: la liquidación sellada no cambia sola. «Reporte de costos», «Reversar…», «Liquidar» y «Facturado» son
 * los nombres de esa pantalla. No se sabe si ya está facturado, así que se dice el límite en vez de prometer el reverso.
 */
export type AccionCuenta = 'agregada' | 'quitada';
export const tituloLiquidado = (f: FilaMuroCuentaDto, accion: AccionCuenta) =>
  `${placaDe(f)} ${accion === 'agregada' ? 'entró a' : 'salió de'} la cuenta, pero el trámite ya estaba liquidado`;
export const textoLiquidado = (f: FilaMuroCuentaDto, accion: AccionCuenta) =>
  `La logística de ${tramiteDe(f)}, de ${companiaDe(f)}, ${accion === 'agregada' ? 'no se cobra' : 'se sigue cobrando'} hasta reversar la liquidación y volver a liquidarlo: en «Reporte de costos», «Reversar…» y después «Liquidar». Si ya está «Facturado», no se puede reversar.`;
export const textoYaNoEstaba = (f: FilaMuroCuentaDto) => `${placaDe(f)} ya no estaba agregada a la cuenta: ${conPunto(tramiteDe(f))}`;

/** Los trámites entre los que elige el operador (409 `VARIOS_TRAMITES`), o `null` si el error es otro. */
export function candidatosDe(e: unknown): FilaMuroCuentaDto[] | null {
  if (codigoDe(e) !== 'VARIOS_TRAMITES' || !(e instanceof ApiError)) return null;
  const c = (e.rawDetails as Partial<Extract<ErrorMuroDto, { codigo: 'VARIOS_TRAMITES' }>> | null)?.detalle?.candidatos;
  return Array.isArray(c) && c.length > 0 ? c : null;
}

/** Por qué no se agregó, en negocio. `null`: falló la conexión o el servidor, y se puede reintentar tal cual. */
export function textoNoAgregada(e: unknown): string | null {
  if (esTramiteNoVigente(e)) return NO_VIGENTE;
  if (!(e instanceof ApiError)) return null;
  switch (codigoDe(e)) {
    case 'PLACA_REQUERIDA': return PLACA_VACIA;
    case 'SIN_TRAMITE': return SIN_TRAMITE;
    case 'DATOS_INVALIDOS': return ERROR_PLACA_FORMATO;
    case 'NO_AGREGABLE': {
      const motivo = (e.rawDetails as Partial<Extract<ErrorMuroDto, { codigo: 'NO_AGREGABLE' }>> | null)?.detalle?.motivo;
      return (motivo && NO_AGREGABLE[motivo]) || 'Este trámite no se puede agregar a la cuenta.';
    }
    default: return e.status === 429 ? LIMITE : null;
  }
}
export const ERROR_AGREGAR = 'No pudimos agregar la placa. Revise la conexión e intente de nuevo.';
export const ERROR_AGREGAR_TRAMITE = 'No pudimos agregar el trámite. Revise la conexión e intente de nuevo.';
export const textoErrorQuitar = (e: unknown) => (e instanceof ApiError && e.status === 429
  ? LIMITE
  : 'No pudimos quitar el trámite de la cuenta. Revise la conexión e intente de nuevo.');
