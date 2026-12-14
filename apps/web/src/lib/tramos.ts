// Épica #15021, B3U-b — piezas puras de «En camino» y «En FLIT» (UX `docs/ux/logistica-tramos-en-flit-15021.md`,
// delta `docs/diseno/epica-15021-n2-b3u-delta.md` G1–G15).
//
// - Copy de error por `codigo` (`CODIGOS_ERROR_FLIT`), nunca por el texto del `error` del servidor: el cuerpo solo trae
//   ids y llaves en `detalle`, y la placa que se nombra la pone la vista desde sus propios datos.
// - Chip de días en FLIT, armado de la recepción por mensajero (conteo por tramo) y la dirección de entrega con el
//   contrato de B4 (`DireccionEntregaCuerpo`), sin redefinirlo: el contacto y el teléfono van en sus campos de `libre`,
//   nunca dentro del texto de la dirección.
// Sin E/S ni estado: lo usan solo componentes lazy de la consola (R10).
import {
  CODIGOS_ERROR_FLIT, LARGO_DIRECCION_CLIENTE, LIMITES_TRAMOS_FLIT, PATRON_TELEFONO_DIRECCION,
  type CodigoErrorFlit, type DireccionEntregaCuerpo, type DireccionEntregaLibre,
  type DocumentoEnCaminoDto, type ErrorFlitDto, type GrupoEnFlitDto, type LlaveDocumento, type RecibirEnFlitCuerpo,
  type TramoDeActaDto,
} from '@operaciones/shared-types';
import { MENSAJE_ESCRITURA_RECHAZADA } from './mensajesLogisticaHttp';
import { aLasHora, diaBogota, fechaCorta } from './recogidaHoy';

// ── Errores ──────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Qué se estaba haciendo: cambia el texto de red y el «nada se guardó» del aviso. */
export type AccionFlit = 'recibir' | 'correo' | 'programar' | 'salida' | 'transportadora' | 'anular' | 'despachar' | 'tarifa';

const NADA_GUARDADO: Record<AccionFlit, string> = {
  recibir: 'No se recibió nada.',
  correo: 'No se recibió nada.',
  programar: 'No se programó nada.',
  salida: 'No salió nada.',
  transportadora: 'No se confirmó la entrega.',
  anular: 'No se anuló la programación.',
  despachar: 'No se despachó el viaje.',
  tarifa: 'No se aplicó la tarifa.',
};

const TEXTO_RED: Record<AccionFlit, string> = {
  recibir: 'No se pudo registrar la recepción. Revise la conexión e inténtelo de nuevo.',
  correo: 'No se pudo registrar la recepción por correo. Revise la conexión e inténtelo de nuevo.',
  programar: 'No se pudo programar la entrega. Revise la conexión e inténtelo de nuevo.',
  salida: 'No se pudo registrar la salida. Revise la conexión e inténtelo de nuevo.',
  transportadora: 'No se pudo confirmar la entrega de la transportadora. Revise la conexión e inténtelo de nuevo.',
  anular: 'No se pudo anular la programación. Revise la conexión e inténtelo de nuevo.',
  despachar: 'No se pudo despachar el viaje. Revise la conexión e inténtelo de nuevo.',
  tarifa: 'No se pudo aplicar la tarifa. Revise la conexión e inténtelo de nuevo.',
};

const DE_ESTA: Record<AccionFlit, string> = {
  recibir: 'esta recepción',
  correo: 'esta recepción',
  programar: 'esta entrega',
  salida: 'esta salida',
  transportadora: 'esta confirmación',
  anular: 'esta anulación',
  despachar: 'este despacho',
  tarifa: 'esta línea',
};

/** Lo que la vista necesita para nombrar lo que cambió, desde sus propios datos (nunca desde el cuerpo del error). */
export interface ContextoErrorFlit {
  /** Nombre del mensajero del grupo (recepción) o del elegido (programar). */
  mensajero?: string;
  placaDeDocumento?: (documentoId: string) => string | undefined;
  placaDeLlave?: (llave: LlaveDocumento) => string | undefined;
}

export interface ErrorFlitUi {
  /** Título corto del aviso del modal («No se programó nada.»). */
  titulo: string;
  /** Qué pasó y qué hacer, en usted. */
  texto: string;
  codigo: CodigoErrorFlit | null;
  status: number;
  /** Lo que se ve quedó viejo: la vista recarga. */
  recargar: boolean;
  /** Red, tope o servidor: el mismo envío se repite con la misma `Idempotency-Key`. */
  reintentable: boolean;
  /**
   * El error es de un campo del formulario (400 `DATOS_INVALIDOS` con `campo`, o un 422 que se pinta bajo un campo):
   * la ruta del contrato (`receptor.firma`, `porCompania.0.costo`, `mensajeroId`, `direccion`…).
   */
  campo: string | null;
  /** Documentos que hay que quitar de la selección (`detalle.documentoIds`). */
  documentoIds: string[];
  /** Llaves que hay que quitar de la selección del correo (`detalle.documentos`). */
  llaves: LlaveDocumento[];
}

const CODIGOS = new Set<string>(Object.values(CODIGOS_ERROR_FLIT));
const esCodigo = (v: unknown): v is CodigoErrorFlit => typeof v === 'string' && CODIGOS.has(v);

/** Lee el cuerpo de error sin confiar en su forma: solo `codigo`, `campo` y los ids del `detalle`. */
export function leerCuerpoErrorFlit(cuerpo: unknown): Pick<ErrorFlitDto, 'codigo' | 'campo' | 'detalle'> {
  if (!cuerpo || typeof cuerpo !== 'object') return {};
  const c = cuerpo as Record<string, unknown>;
  const detalle = c.detalle && typeof c.detalle === 'object' ? (c.detalle as Record<string, unknown>) : null;
  const ids = (v: unknown): string[] | undefined =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined;
  const llaves = (v: unknown): LlaveDocumento[] | undefined =>
    Array.isArray(v)
      ? v.filter((x): x is LlaveDocumento =>
        !!x && typeof x === 'object' && typeof (x as LlaveDocumento).tramiteId === 'string'
        && typeof (x as LlaveDocumento).tipoDocumento === 'string')
      : undefined;
  return {
    codigo: esCodigo(c.codigo) ? c.codigo : undefined,
    campo: typeof c.campo === 'string' ? c.campo : undefined,
    detalle: detalle
      ? { documentoIds: ids(detalle.documentoIds), documentos: llaves(detalle.documentos), trasladoIds: ids(detalle.trasladoIds) }
      : undefined,
  };
}

/** «ZZA 123», «ZZA 123 y ZZB 221» o «3 documentos»: nunca más de dos placas en una frase. */
export function nombrarPlacas(placas: readonly string[], respaldo = 'Un documento'): string {
  const unicas = [...new Set(placas.filter(Boolean))];
  if (unicas.length === 0) return respaldo;
  if (unicas.length === 1) return unicas[0];
  if (unicas.length === 2) return `${unicas[0]} y ${unicas[1]}`;
  return `${unicas.length} documentos`;
}

/** Texto bajo el campo para un 400 `DATOS_INVALIDOS` (la ruta viene en `campo`). */
export function textoCampoInvalido(campo: string, accion: AccionFlit): string {
  // «Aplicar tarifa» (G9) no tiene formulario: el único dato es la línea, que sale del desglose.
  if (accion === 'tarifa') return 'No se reconoció la línea. Actualice el panel e inténtelo de nuevo.';
  if (campo === 'transportadora') {
    return accion === 'correo' ? 'Escriba la transportadora que trajo el envío.' : 'Escriba la transportadora.';
  }
  if (campo === 'guia') return 'Escriba el número de guía: con él se sigue el envío.';
  if (campo === 'costo') return 'Escriba el costo del envío. Si no tuvo costo, escriba 0.';
  if (/^porCompania\.\d+\.costo$/.test(campo)) return 'Escriba el costo del envío de esta compañía. Si no tuvo costo, escriba 0.';
  if (campo === 'receptor.nombre') return 'Escriba el nombre de quien recoge.';
  if (campo === 'receptor.firma') return 'Falta la firma de quien recoge.';
  if (campo === 'mensajeroId') return 'Elija el mensajero.';
  if (campo.startsWith('direccion')) return 'Revise la dirección: escriba la dirección y el municipio, o elija «Sin dirección».';
  if (/^excepciones\.\d+\.motivo$/.test(campo)) {
    const { min, max } = LIMITES_TRAMOS_FLIT.motivoNoLlego;
    return `Escriba el motivo, de ${min} a ${max} caracteres.`;
  }
  return 'Revise los datos del formulario e inténtelo de nuevo.';
}

/**
 * Traduce un error de las rutas de FLIT a copy pulido. `status` 0 es red o tope (`api.ts`). El 403 de las guardas no
 * trae `codigo`: es el texto canónico de escritura rechazada y la vista recarga.
 */
export function describirErrorFlit(status: number, cuerpo: unknown, accion: AccionFlit, ctx: ContextoErrorFlit = {}): ErrorFlitUi {
  const { codigo, campo, detalle } = leerCuerpoErrorFlit(cuerpo);
  const documentoIds = detalle?.documentoIds ?? [];
  const llaves = detalle?.documentos ?? [];
  const base: ErrorFlitUi = {
    titulo: NADA_GUARDADO[accion], texto: '', codigo: codigo ?? null, status,
    recargar: false, reintentable: false, campo: null, documentoIds, llaves,
  };
  // Concordancia: «ZZC 320 entró… Lo quitamos» / «ZZC 320 y ZZA 101 entraron… Los quitamos».
  const afectados = (n: number, placas: string) => ({
    placas, uno: n <= 1,
    quitado: `${n <= 1 ? 'Lo quitamos' : 'Los quitamos'} de ${DE_ESTA[accion]}; revise y vuelva a confirmar.`,
  });
  const porIds = () => afectados(documentoIds.length, nombrarPlacas(documentoIds.map((id) => ctx.placaDeDocumento?.(id) ?? '')));
  const porLlaves = () => afectados(llaves.length, nombrarPlacas(llaves.map((l) => ctx.placaDeLlave?.(l) ?? '')));
  const cambio = ctx.mensajero
    ? `Lo de ${ctx.mensajero} cambió mientras lo revisaba. Actualizamos la lista; revise y vuelva a confirmar.`
    : 'La lista cambió mientras la revisaba. Actualizamos la lista; revise y vuelva a confirmar.';

  // Red o tope: no se sabe si el servidor alcanzó a guardar, así que el aviso no dice «nada se guardó» (el reintento
  // con la misma `Idempotency-Key` devuelve lo que haya quedado).
  if (status === 0 || status >= 500) return { ...base, titulo: '', texto: TEXTO_RED[accion], reintentable: true };
  if (status === 429) {
    return { ...base, titulo: '', texto: 'Hubo demasiados intentos seguidos. Espere un momento e inténtelo de nuevo.', reintentable: true };
  }

  switch (codigo) {
    case 'DATOS_INVALIDOS':
      return { ...base, texto: textoCampoInvalido(campo ?? '', accion), campo: campo ?? null };
    case 'TRASLADO_NO_EN_RUTA':
    case 'EXCEPCION_FUERA_DE_RECEPCION':
    case 'TRASLADO_COMPANIA_MIXTA':
      return { ...base, texto: cambio, recargar: true };
    case 'RECEPCION_VACIA':
      return { ...base, texto: 'No hay nada que recibir: todo está marcado «No llegó». Deshaga alguna marca para confirmar.' };
    case 'DOCUMENTO_EN_OT': {
      const a = porLlaves();
      return {
        ...base, recargar: true,
        texto: `${a.placas} ${a.uno ? 'entró' : 'entraron'} en una recogida que sigue abierta: espere a que el mensajero cierre esa OT o libérela en «Hoy». ${a.quitado}`,
      };
    }
    case 'DOCUMENTO_NO_PENDIENTE': {
      const a = porLlaves();
      return {
        ...base, recargar: true,
        texto: `${a.placas} ya no ${a.uno ? 'está pendiente: lo recogió' : 'están pendientes: los recogió'} un mensajero o ya avanzó. ${a.quitado}`,
      };
    }
    case 'PROVEEDOR_LOGISTICA_REQUERIDO':
      // El 422 no trae `detalle`: la vista sabe cuál fue al recargar (la compañía vuelve con `proveedorLogisticaId: null`)
      // y, en el correo, la saca de la recepción con su chip (UX F2). Por eso no se pide «vuelva a confirmar» lo mismo.
      return {
        ...base, recargar: true,
        texto: accion === 'correo'
          ? 'Una de las compañías ya no tiene proveedor de logística: actualizamos la lista para sacarla de esta recepción y que pueda confirmar el resto. Para recibir sus documentos, asígnele uno en Parametrización.'
          : 'La compañía ya no tiene proveedor de logística: asígnele uno en Parametrización y vuelva a intentarlo.',
      };
    case 'LT_NO_EN_FLIT': {
      const a = porIds();
      return { ...base, recargar: true, texto: `${a.placas} ya no ${a.uno ? 'está' : 'están'} en FLIT. ${a.quitado}` };
    }
    case 'LT_YA_EN_TRASLADO': {
      const a = porIds();
      return { ...base, recargar: true, texto: `${a.placas} ya ${a.uno ? 'tiene' : 'tienen'} una entrega en curso. ${a.quitado}` };
    }
    case 'LT_NO_ENCONTRADA': {
      const a = porIds();
      return { ...base, recargar: true, texto: `${a.placas} ya no ${a.uno ? 'está disponible' : 'están disponibles'}. ${a.quitado}` };
    }
    case 'MENSAJERO_NO_ASIGNABLE':
      return {
        ...base, campo: 'mensajeroId',
        texto: `${ctx.mensajero ?? 'El mensajero'} ya no está disponible para entregas. Elija otro mensajero.`,
      };
    case 'DIRECCION_ENTREGA_INCOMPLETA':
      return { ...base, campo: 'direccion', texto: 'La dirección está incompleta. Escriba la dirección y el municipio, o elija «Sin dirección».' };
    case 'DIRECCION_ENTREGA_NO_DISPONIBLE':
      return { ...base, campo: 'direccion', texto: 'La dirección elegida ya no está disponible. Elija otra de la lista, escriba la dirección o elija «Sin dirección».' };
    case 'DIRECCION_ALIAS_REPETIDO':
      return { ...base, campo: 'direccion', texto: 'Ya hay una dirección guardada con ese nombre. Use otro.' };
    case 'DIRECCIONES_TOPE':
      return { ...base, campo: 'direccion', texto: 'Ya hay 50 direcciones guardadas. Desmarque «Guardar para la próxima» para programar con esta dirección.' };
    case 'FIRMA_INVALIDA':
      // G7, lo recoge un tercero: la firma llegó, pero no es una imagen válida. Va bajo el lienzo y SIN recargar: la
      // lista no cambió, y el nombre y lo demás de la ventana se conservan; solo hay que volver a firmar.
      return { ...base, campo: 'receptor.firma', texto: 'No pudimos leer la firma. Pulse «Limpiar» y pídale a quien recoge que firme de nuevo.' };
    case 'TRASLADO_NO_EN_TRANSITO':
      return { ...base, recargar: true, texto: 'Este envío ya no está en tránsito: ya se confirmó su entrega o cambió. Revise la lista actualizada.' };
    case 'TRASLADO_ESTADO_NO_ADMISIBLE':
      return {
        ...base, recargar: true,
        texto: accion === 'anular'
          ? 'Esta entrega ya salió de FLIT o cambió: ya no se puede anular la programación. Revise la lista actualizada.'
          : accion === 'despachar'
            ? 'Este viaje ya se despachó o cambió mientras lo revisaba. Revise la lista actualizada.'
            : 'Este viaje cambió mientras lo revisaba. Revise la lista actualizada.',
      };
    case 'DESPACHO_SOLO_FLIT':
      return { ...base, recargar: true, texto: 'Lo que sale de FLIT lo despacha el personal de FLITO.' };
    case 'TRASLADO_NO_ENCONTRADO':
      return { ...base, recargar: true, texto: 'No encontramos este viaje. Revise la lista actualizada.' };
    case 'COMPANIA_NO_ENCONTRADA':
      return { ...base, recargar: true, texto: 'No encontramos esta compañía. Revise la lista actualizada.' };
    default:
      break;
  }
  if (status === 403 || status === 404) return { ...base, texto: MENSAJE_ESCRITURA_RECHAZADA, recargar: true };
  if (status === 409 || status === 422) return { ...base, texto: cambio, recargar: true };
  if (status === 400) return { ...base, texto: textoCampoInvalido(campo ?? '', accion), campo: campo ?? null };
  return { ...base, titulo: '', texto: TEXTO_RED[accion], reintentable: true };
}

/**
 * El aviso del 422 `PROVEEDOR_LOGISTICA_REQUERIDO` en «Recibir por correo» cuando la lista ya volvió y se sabe qué
 * compañías quedaron sin proveedor (los nombres salen de la lista, no del error): salen de la recepción y, si queda
 * algo, se confirma el resto (UX F2); si no queda nada, no se invita a confirmar.
 */
export function textoSinProveedorCorreo(companias: readonly string[], quedaResto: boolean): string {
  const una = companias.length === 1;
  const quien = una ? companias[0] : `${companias.length} compañías`;
  const tiene = una ? 'ya no tiene' : 'ya no tienen';
  if (quedaResto) {
    return `${quien} ${tiene} proveedor de logística: ${una ? 'la quitamos' : 'las quitamos'} de esta recepción y puede confirmar el resto. Para recibir sus documentos, ${una ? 'asígnele' : 'asígneles'} uno en Parametrización.`;
  }
  return `${quien} ${tiene} proveedor de logística: no se puede recibir nada de este envío hasta que se ${una ? 'le' : 'les'} asigne uno en Parametrización.`;
}

// ── Días en FLIT ─────────────────────────────────────────────────────────────────────────────────────────────────────

export type TonoDias = 'neutral' | 'warning' | 'danger';

/**
 * La convención de «Hoy» (`ChipEspera` de `hoy/piezasHoy.tsx`, que pide un `DocumentoHoyDto` y por eso no se reusa):
 * `dias` cuenta desde 0 (`diasDesdeEntrada` de 1a; 0 = llegó hoy) y la alerta la decide el servidor (`dias >= umbral`).
 * Con alerta, «Día N · alerta» en rojo (la palabra va en el texto, no solo en el color); hasta el día 1, «Día 1» neutro;
 * después, «Día N» en advertencia.
 */
export function chipDias(dias: number, alerta: boolean): { texto: string; tono: TonoDias } {
  if (alerta) return { texto: `Día ${dias} · alerta`, tono: 'danger' };
  if (dias <= 1) return { texto: 'Día 1', tono: 'neutral' };
  return { texto: `Día ${dias}`, tono: 'warning' };
}

/** Resumen del grupo de «En FLIT»: proveedor (no al coordinador), antigüedad, alertas y la ficha sin dirección. */
export function resumenGrupoEnFlit(grupo: GrupoEnFlitDto, verProveedor: boolean): string {
  const partes: string[] = [];
  if (verProveedor && grupo.proveedor) partes.push(grupo.proveedor.nombre);
  // `diasMax` también cuenta desde 0: «todo llegó hoy» solo con 0; si no, el día como lo pinta el chip (nunca «día 0»).
  partes.push(grupo.diasMax === 0 ? 'todo llegó hoy' : `el más antiguo va en el día ${Math.max(grupo.diasMax, 1)}`);
  if (grupo.conAlerta > 0) partes.push(`${grupo.conAlerta} con alerta`);
  if (!grupo.direccionFicha.direccion?.trim()) partes.push('sin dirección en la ficha');
  return partes.join(' · ');
}

/** Hoy en Bogotá (`AAAA-MM-DD`). */
export const hoyBogota = (): string => diaBogota(new Date().toISOString());

/** «a las 9:20 a. m.» si fue hoy; «el 11 dic., a las 4:05 p. m.» si fue otro día. */
export function cuandoFue(iso: string, hoy = hoyBogota()): string {
  return diaBogota(iso) === hoy ? aLasHora(iso) : `el ${fechaCorta(iso)}, ${aLasHora(iso)}`;
}

/** «Hoy» o «9 dic.». */
export function diaCorto(iso: string, hoy = hoyBogota()): string {
  return diaBogota(iso) === hoy ? 'Hoy' : fechaCorta(iso);
}

/**
 * Costo en pesos escrito a mano: «$ 22.500» → 22500 · «9500,5» o «9500.5» → 9500.5 · «0» → 0. Puntos de miles solo en
 * grupos de tres. Vacío o texto → `null`. COP, ≥ 0 y hasta 2 decimales (el contrato de G3 y G7).
 */
export function parsearPesos(texto: string): number | null {
  const limpio = texto.replace(/[$\s\u00a0]/g, '');
  if (!limpio) return null;
  let normal: string | null = null;
  if (/^\d+([.,]\d{1,2})?$/.test(limpio)) normal = limpio.replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(limpio)) normal = limpio.replace(/\./g, '').replace(',', '.');
  if (normal === null) return null;
  const n = Number(normal);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** Épica #15055: texto cuando el acta al cliente salió sin dirección (fila, tarjeta y modales del acta). */
export const SIN_DIRECCION_ENTREGA = 'Sin dirección de entrega';

/** La dirección de la copia del acta: «dirección · municipio» (municipio solo si viene), o el aviso sin dirección. */
export function textoDireccionEntrega(t: Pick<TramoDeActaDto, 'direccionEntrega' | 'direccionMunicipio'> | null | undefined): string {
  const d = t?.direccionEntrega?.trim();
  if (!d) return SIN_DIRECCION_ENTREGA;
  const m = t?.direccionMunicipio?.trim();
  return m ? `${d} · ${m}` : d;
}

/** «1 documento» / «N documentos». */
export const documentosTexto = (n: number): string => `${n} ${n === 1 ? 'documento' : 'documentos'}`;

/** Cierra con punto una frase que termina en un nombre («Leasing Demo S.A.» no lleva otro). */
export const conPunto = (texto: string): string => (/[.!?…]$/.test(texto.trim()) ? texto.trim() : `${texto.trim()}.`);

// ── Recepción por mensajero (conteo por tramo) ──────────────────────────────────────────────────────────────────────

/** Los tramos de un grupo, sin repetir y en el orden en que aparecen. */
export function trasladosDe(documentos: readonly Pick<DocumentoEnCaminoDto, 'trasladoId'>[]): string[] {
  return [...new Set(documentos.map((d) => d.trasladoId))];
}

/**
 * Arma `POST /recepciones` para un grupo: todos sus tramos y, como excepciones, los marcados «No llegó» (motivo con
 * `trim`). `recibibles = 0` deshabilita la primaria: el servidor respondería 422 `RECEPCION_VACIA`.
 */
export function armarRecepcion(
  mensajeroId: number,
  documentos: readonly DocumentoEnCaminoDto[],
  noLlego: ReadonlyMap<string, string>,
): { cuerpo: RecibirEnFlitCuerpo; recibibles: number; excepciones: number } {
  const excepciones = documentos
    .filter((d) => noLlego.has(d.documentoId))
    .map((d) => ({ documentoId: d.documentoId, motivo: (noLlego.get(d.documentoId) ?? '').trim() }));
  return {
    cuerpo: { mensajeroId, trasladoIds: trasladosDe(documentos), excepciones },
    recibibles: documentos.length - excepciones.length,
    excepciones: excepciones.length,
  };
}

/** Motivo de «No llegó» válido: `trim`, de 3 a 300. */
export function motivoNoLlegoValido(motivo: string): boolean {
  const n = motivo.trim().length;
  return n >= LIMITES_TRAMOS_FLIT.motivoNoLlego.min && n <= LIMITES_TRAMOS_FLIT.motivoNoLlego.max;
}

// ── Dirección de entrega (contrato de B4, sin redefinirlo) ──────────────────────────────────────────────────────────

/** Lo que el bloque escribe a mano. Vacío = cadena vacía; al enviar, los opcionales vacíos viajan como `null`. */
export type DireccionEscrita = Required<Pick<DireccionEntregaLibre, 'direccion' | 'municipio'>> & {
  indicaciones: string;
  contactoNombre: string;
  contactoTelefono: string;
};

export const DIRECCION_VACIA: DireccionEscrita = { direccion: '', municipio: '', indicaciones: '', contactoNombre: '', contactoTelefono: '' };

/** La forma editable de un valor del contrato (para pintar los campos). */
export function escritaDe(valor: DireccionEntregaCuerpo): DireccionEscrita {
  if (!valor || !('libre' in valor)) return { ...DIRECCION_VACIA };
  const l = valor.libre;
  return {
    direccion: l.direccion ?? '', municipio: l.municipio ?? '', indicaciones: l.indicaciones ?? '',
    contactoNombre: l.contactoNombre ?? '', contactoTelefono: l.contactoTelefono ?? '',
  };
}

const opcional = (v: string): string | null => (v.trim() ? v.trim() : null);

/** `{ libre, guardar: false }` con `trim` y los opcionales vacíos en `null`. Sin libreta: nunca guarda. */
export function cuerpoDeEscrita(e: DireccionEscrita): DireccionEntregaCuerpo {
  return {
    libre: {
      direccion: e.direccion.trim(), municipio: e.municipio.trim(), indicaciones: opcional(e.indicaciones),
      contactoNombre: opcional(e.contactoNombre), contactoTelefono: opcional(e.contactoTelefono),
    },
    guardar: false,
  };
}

export type CampoDireccion = keyof DireccionEscrita;
export type ErroresDireccion = Partial<Record<CampoDireccion, string>>;

/** Validación en cliente del bloque (el servidor repite con su Zod). `null` = «Sin dirección»: siempre vale (AC6). Copy del selector (UX §8). */
export function validarDireccion(valor: DireccionEntregaCuerpo): ErroresDireccion {
  if (!valor || !('libre' in valor)) return {};
  const e = escritaDe(valor);
  const errores: ErroresDireccion = {};
  if (!e.direccion.trim()) errores.direccion = 'Escriba la dirección, o elija «Sin dirección».';
  else if (e.direccion.trim().length > LARGO_DIRECCION_CLIENTE.direccion) {
    errores.direccion = `La dirección admite hasta ${LARGO_DIRECCION_CLIENTE.direccion} caracteres.`;
  }
  if (!e.municipio.trim()) errores.municipio = 'Escriba el municipio.';
  const tel = e.contactoTelefono.trim();
  if (tel && (!PATRON_TELEFONO_DIRECCION.test(tel) || !/\d/.test(tel))) {
    errores.contactoTelefono = 'Escriba el teléfono solo con números, espacios y + ( ) - . (una extensión va en las indicaciones).';
  }
  return errores;
}
