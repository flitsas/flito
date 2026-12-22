// FLITO — resolver un comprobante pendiente (Bug #15217): lo que la fila y el detalle comparten y no es JSX.
// CUÁNDO hace falta motivo lo decide `causasDeMotivo` de shared-types (la misma función que usa el API); aquí solo se
// arma la decisión con lo que hay en pantalla y se elige la pregunta. Si el API ve otra cosa, manda el API.

import {
  CONCEPTO_COSTO_LABEL, cambiaDatoSeguro, causasDeMotivo,
  type AdmisionConcepto, type CampoComprobanteDto, type CandidatoFilaDto, type CandidatoTramiteDto, type CausaMotivo, type ComprobanteDetalleDto,
  type ComprobanteListaDto, type ConceptoCosto, type FaltaComprobante, type LecturaSegura,
} from '@operaciones/shared-types';
import { formatoPlaca } from '../components/flit/Placa';
import { ApiError } from './api';
import { MOTIVO_MIN, errorComprobante, pesosComprobante, textoAsociacion } from './comprobantes';

/** Por qué hay que escribir un motivo. Sin `seguro` (el API no lo mandó) no se inventa ninguna causa. */
export function causasDe(seguro: LecturaSegura | null | undefined, d: {
  tramite: { placa: string | null } | null; concepto: ConceptoCosto | '' | null; esPago: boolean | null;
  campos?: readonly CampoComprobanteDto[]; cambios?: Readonly<Record<string, string>>;
}): CausaMotivo[] {
  if (!seguro || !d.tramite || !d.concepto || d.esPago === null) return [];
  return causasDeMotivo(seguro, {
    placa: d.tramite.placa, concepto: d.concepto, esPago: d.esPago, cambiaDato: cambiaDatoSeguro(d.campos ?? [], d.cambios ?? {}),
  });
}

/** La pregunta de una causa. Se pregunta solo por la primera. */
export function preguntaMotivo(causa: CausaMotivo, seguro: LecturaSegura | null | undefined): string {
  switch (causa) {
    case 'placa_contradice':
      return seguro?.placa ? `Las lecturas coinciden en ${formatoPlaca(seguro.placa)}. ¿Por qué usas otra placa?` : 'Las lecturas coinciden en otra placa. ¿Por qué usas esta?';
    case 'sin_sello':
      return `${seguro?.selloNegado ? 'No tiene sello de pago' : 'No vimos el sello de pago'}. ¿Por qué lo aplicas como pago?`;
    case 'cambia_tipo': return 'El documento no parece un pago. ¿Por qué lo aplicas como pago?';
    case 'cambia_concepto': return '¿Por qué cambias el concepto leído?';
    case 'cambia_dato': return '¿Por qué cambias lo leído?';
  }
}

// ─────────────────────────── La fila: qué falta, qué se sugiere y cuándo se puede aplicar ─────────────────────────────

export interface BusquedaFila { clave: string; hallados: CandidatoFilaDto[]; parecidos: CandidatoFilaDto[];
  /** Vacío = la búsqueda respondió. */
  error: string }

/** Lo que la persona lleva escrito de un pendiente. Vive solo en memoria: la placa nunca va a la URL ni a `localStorage`. */
export interface Borrador {
  q: string;
  tramiteId: string | null;
  concepto: ConceptoCosto | null;
  motivo: string;
  /** Ya pulsó «Aplicar» y hace falta motivo: a partir de ahí se ve el campo. */
  pideMotivo: boolean;
  /** Causas de un 400 `motivo_requerido`. */
  causasApi: CausaMotivo[];
  busqueda: BusquedaFila | null;
  error: string;
}

export const FALTA_LABEL: Record<Exclude<FaltaComprobante, 'sin_sello'>, string> = {
  sin_lectura: 'No se pudo leer el documento',
  otro_recibo: 'Hay otro recibo de la misma placa y concepto',
  placas_distintas: 'Las lecturas vieron placas distintas',
  sin_placa: 'No se pudo leer la placa',
  placa_no_existe: 'La placa leída no existe en FLITO',
  varios_tramites: 'La placa tiene varios trámites',
  tramite_sin_aprobar: 'El trámite aún no está aprobado',
  ya_pagado: 'El trámite ya tiene pagado este concepto',
  no_admite: 'El trámite no admite este concepto',
  una_lectura: 'Solo una lectura vio la placa',
  valor_dudoso: 'El valor no se leyó con seguridad',
  sin_concepto: 'No se identificó el concepto',
  revisar: 'Leído, falta tu confirmación',
};

export const ADMISION_TITULO: Record<Exclude<AdmisionConcepto, 'admite'>, string> = {
  ya_pagado: FALTA_LABEL.ya_pagado,
  no_gestionado: 'El trámite no gestiona este concepto',
  sin_registro: 'FLITO no tiene el impuesto de este trámite',
  estado_no_permitido: 'El estado del trámite no lo permite',
  liquidado: 'El trámite ya está liquidado',
  ya_documentado: 'El trámite ya tiene otro comprobante',
};
const ADMISION_PASO: Record<Exclude<AdmisionConcepto, 'admite'>, string> = {
  ya_pagado: 'Ábrelo para adjuntarlo como documentación o descártalo.',
  no_gestionado: 'Cambia el concepto o ábrelo para adjuntarlo como documentación.',
  sin_registro: 'Regístralo en el detalle del trámite o ábrelo para adjuntarlo como documentación.',
  estado_no_permitido: 'Podrás aplicarlo cuando el trámite avance.',
  liquidado: 'Reversa la liquidación y vuelve a aplicar.',
  ya_documentado: 'Ábrelo para adjuntarlo como documentación o descártalo.',
};

export function textoFalta(c: ComprobanteListaDto): string {
  const falta = c.resolucion?.falta;
  if (!falta) return textoAsociacion(c);
  // En SOAT e impuesto, «falta que el trámite se apruebe» llega como `no_admite` y en espera.
  if (c.resolucion?.espera && falta === 'no_admite') return FALTA_LABEL.tramite_sin_aprobar;
  if (falta === 'sin_sello') return c.resolucion?.seguro.selloNegado ? 'No tiene sello de pago' : 'No vimos el sello de pago';
  return FALTA_LABEL[falta];
}

export const textoReintento = (dias: number | null): string =>
  dias === null ? 'Se reintenta solo' : `Se reintenta solo ${dias} ${dias === 1 ? 'día' : 'días'} más`;

/** Un pendiente que una persona puede resolver. `resolucion` nula = solo lectura (sin permiso, o usuario de una compañía). */
export const necesitaAyuda = (c: ComprobanteListaDto): boolean => c.estado === 'pendiente' && !!c.resolucion && !c.resolucion.espera;

export const limpiarLlave = (s: string): string => s.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 30);
const soloAlfanumerico = (s: string | null): string => (s ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
const llaveDe = (t: { placa: string | null; idFlit: string }): string => limpiarLlave(t.placa ?? t.idFlit);
const coincide = (t: CandidatoFilaDto, q: string): boolean => [t.placa, t.idFlit].some((v) => soloAlfanumerico(v) === soloAlfanumerico(q));
const unicos = (ts: readonly CandidatoFilaDto[]): CandidatoFilaDto[] => [...new Map(ts.map((t) => [t.tramiteId, t])).values()];

/** Con placas contradictorias el campo arranca vacío: elegir por la persona sería adivinar. */
export function borradorInicial(c: ComprobanteListaDto): Borrador {
  const r = c.resolucion;
  const q = !r || r.falta === 'placas_distintas' ? '' : r.candidatos.length === 1 ? llaveDe(r.candidatos[0]) : limpiarLlave(c.placaLeida ?? c.idFlitLeido ?? '');
  return { q, tramiteId: null, concepto: c.concepto, motivo: '', pideMotivo: false, causasApi: [], busqueda: null, error: '' };
}

/** El borrador que deja el detalle al elegir trámite, concepto o motivo: la fila muestra lo mismo. */
export const borradorDesdePanel = (d: { tramite: CandidatoTramiteDto | null; concepto: ConceptoCosto | null; motivo: string }): Partial<Borrador> => ({
  q: d.tramite ? llaveDe(d.tramite) : '', tramiteId: d.tramite?.tramiteId ?? null, concepto: d.concepto, motivo: d.motivo, causasApi: [], error: '',
  // Un trámite armado sin `admite` (cruce fijado fuera de los candidatos) no sirve para decidir en la fila.
  busqueda: d.tramite && Object.keys(d.tramite.admite).length ? { clave: '', hallados: [d.tramite], parecidos: [], error: '' } : null,
});

/** Desde aquí se busca lo escrito: la placa más corta tiene cinco caracteres. */
const LARGO_LLAVE = 5;
export const MAX_SUGERIDAS = 3;

export interface Evaluacion {
  hay: CandidatoFilaDto[];
  elegido: CandidatoFilaDto | null;
  /** Placas para confirmar con un clic. Nunca se eligen solas. */
  sugeridas: string[];
  admision: AdmisionConcepto | null;
  aplicable: boolean;
  causa: CausaMotivo | null;
  faltaMotivo: boolean;
  /** Lo que hay que preguntarle al servidor (`null` = la fila ya lo sabe). */
  porBuscar: string | null;
  sinResultado: boolean;
}

export const claveBusqueda = (b: Borrador): string => `${b.q}|${b.concepto ?? ''}`;

export function evaluarFila(c: ComprobanteListaDto, b: Borrador): Evaluacion {
  const r = c.resolucion;
  const inicial = borradorInicial(c);
  const candidatos = r?.candidatos ?? [];
  const respuesta = b.busqueda?.clave === claveBusqueda(b) ? b.busqueda : null;
  const conocidos = [...candidatos, ...(r?.sugeridos ?? []), ...(b.busqueda?.hallados ?? []), ...(b.busqueda?.parecidos ?? [])];
  // Lo leído pudo cruzar por VIN o ID FLIT: con el campo sin tocar valen los candidatos, aunque su placa no sea la escrita.
  const hay = unicos([...(b.q === inicial.q ? candidatos : []), ...(b.q ? conocidos.filter((t) => coincide(t, b.q)) : [])]);
  const elegido = hay.length === 1 ? hay[0] : hay.find((t) => t.tramiteId === b.tramiteId) ?? null;
  const parecidos = respuesta && !respuesta.error ? respuesta.parecidos : r?.sugeridos ?? [];
  const sugeridas = hay.length ? [] : [...new Set(parecidos.flatMap((t) => (t.placa ? [t.placa] : [])))].slice(0, MAX_SUGERIDAS);
  const admision = elegido && b.concepto ? elegido.admite?.[b.concepto] ?? null : null;
  // Un impuesto `no_gestionado` sí se intenta: el API puede darlo de alta (#15068). Con `sin_registro` nunca puede.
  const aplicable = admision === 'admite' || (admision === 'no_gestionado' && b.concepto === 'impuesto');
  const causa = aplicable ? causasDe(r?.seguro, { tramite: elegido, concepto: b.concepto, esPago: true })[0] ?? b.causasApi[0] ?? null : null;
  const tocado = b.q !== inicial.q || b.concepto !== c.concepto;
  const porBuscar = tocado && !hay.length && b.q.length >= LARGO_LLAVE && !respuesta ? claveBusqueda(b) : null;
  return {
    hay, elegido, sugeridas, admision, aplicable, causa, faltaMotivo: causa !== null && b.motivo.trim().length < MOTIVO_MIN,
    porBuscar, sinResultado: !!respuesta && !respuesta.error && !hay.length,
  };
}

/** Lo que la persona ya llevaba en la fila cuando abrió el detalle. */
export interface InicialPanel { tramite: CandidatoTramiteDto | null; q: string; concepto: ConceptoCosto | null; motivo: string }

/** `escrito`: el borrador, si lo hay. Sin él, el detalle propone el mismo trámite que la fila. */
export function inicialDesdeFila(c: ComprobanteListaDto, escrito?: Borrador): InicialPanel | null {
  const b = escrito ?? borradorInicial(c);
  const elegido = necesitaAyuda(c) ? evaluarFila(c, b).elegido : null;
  if (!elegido && !escrito) return null;
  return { tramite: elegido && { vin: null, empresa: null, ...elegido }, q: escrito?.q ?? '', concepto: b.concepto, motivo: b.motivo };
}

/** Qué dice «Qué falta»: el problema y UNA frase con el siguiente paso. */
export function textosFila(c: ComprobanteListaDto, b: Borrador, ev: Evaluacion, puede: { buscar: boolean; releer: boolean }): { titulo: string; paso: string } {
  const inicial = borradorInicial(c);
  const tocado = b.q !== inicial.q || b.concepto !== inicial.concepto || b.tramiteId !== null;
  if (b.pideMotivo && ev.faltaMotivo) return { titulo: 'Falta el motivo', paso: '' };
  if (ev.aplicable && (tocado || (b.pideMotivo && ev.causa))) return { titulo: 'Listo para aplicar', paso: '' };
  const bloqueo = ev.admision && ev.admision !== 'admite' && !ev.aplicable ? ev.admision : null;
  // `falta` no distingue el impuesto sin registro: esa razón se dice también con la fila sin tocar.
  const titulo = bloqueo && (tocado || bloqueo === 'sin_registro') ? ADMISION_TITULO[bloqueo] : textoFalta(c);
  return { titulo, paso: pasoSiguiente(c, b, ev, bloqueo, puede) };
}

function pasoSiguiente(c: ComprobanteListaDto, b: Borrador, ev: Evaluacion, bloqueo: Exclude<AdmisionConcepto, 'admite'> | null, puede: { buscar: boolean; releer: boolean }): string {
  if (ev.elegido) {
    if (!b.concepto) return 'Elige el concepto.';
    if (bloqueo === 'sin_registro' && c.esPago === false) return 'Ábrelo para adjuntarlo como documentación.';
    if (bloqueo) return ADMISION_PASO[bloqueo];
    if (c.resolucion?.falta === 'otro_recibo') return 'Compáralos y aplica solo uno.';
    if (ev.causa === 'sin_sello') return 'Si ya se pagó, aplícalo y escribe el motivo.';
    return 'Compara la placa con el documento.';
  }
  if (ev.hay.length > 1) return 'Elige el trámite.';
  if (ev.porBuscar && puede.buscar) return 'Buscando…';
  if (b.busqueda?.error && b.busqueda.clave === claveBusqueda(b)) return b.busqueda.error;
  if (ev.sugeridas.length > 1) return 'Elige la placa que ves en el documento.';
  if (ev.sugeridas.length === 1) return 'Confirma la placa sugerida.';
  if (ev.porBuscar) return 'Tu usuario no puede buscar trámites. Pídele el permiso a un administrador.';
  if (ev.sinResultado) return 'No hay un trámite con esa placa.';
  return puede.releer ? 'Escribe la placa o vuelve a leerlo.' : 'Escribe la placa que ves en el documento.';
}

// ─────────────────────────────────────── Aplicar: avisos y errores ────────────────────────────────────────────────────

/** El servicio elegido en un pago de servicios adicionales: si ya estaba asignado, el toast dice que su valor se actualizó. */
export interface ServicioAplicado { nombre: string; valor: number; yaAsignado: boolean }

export function toastAplicado(c: ComprobanteDetalleDto, esPago: boolean, idFlit: string, concepto: ConceptoCosto, servicio?: ServicioAplicado): string {
  const id = c.tramite?.idFlit ?? idFlit;
  if (!esPago) return `Documentación adjuntada a ${id}.`;
  if (servicio) {
    const valor = pesosComprobante(servicio.valor);
    return servicio.yaAsignado
      ? `Pago aplicado. «${servicio.nombre}» de ${id} se actualizó a ${valor}.`
      : `Pago aplicado. «${servicio.nombre}» quedó asignado a ${id} por ${valor}.`;
  }
  let texto = `Comprobante aplicado a ${id} · ${CONCEPTO_COSTO_LABEL[c.concepto ?? concepto]}.`;
  if (c.marcadoPorDiferencia && c.diferenciaTarifa !== null && c.diferenciaTarifa !== 0) {
    const signo = c.diferenciaTarifa > 0 ? '+' : '−';
    texto += ` El valor difiere de la tarifa (${signo}${pesosComprobante(Math.abs(c.diferenciaTarifa))}): acéptala desde el reporte de costos.`;
  }
  return texto;
}

export const COPY_YA_RESUELTO_COLA = 'Alguien ya resolvió ese comprobante. Actualizamos la cola.';

/** El error de aplicar dicho en la fila. Nunca el texto crudo del API. */
export function textoErrorFila(e: unknown, idFlit: string): string {
  const status = e instanceof ApiError ? e.status : 0;
  if (status === 403) return 'Tu usuario no puede aplicar comprobantes.';
  if (status === 429) return 'Hay demasiadas solicitudes seguidas. Espera un momento y vuelve a intentarlo.';
  switch (errorComprobante(e)?.codigo) {
    case 'tramite_liquidado': return `La liquidación de ${idFlit} está sellada. Reversa la liquidación y vuelve a aplicar.`;
    case 'valor_ya_documentado': return `${idFlit} ya tiene otro comprobante de este concepto. Abre el detalle para reemplazarlo.`;
    case 'ya_pagado': case 'destino_no_admite': return `${idFlit} no admite este pago. Cambia el concepto o ábrelo para adjuntarlo como documentación.`;
    default: return 'No se pudo aplicar. Vuelve a intentarlo.';
  }
}

export function textoErrorBuscar(e: unknown): string {
  if (e instanceof ApiError && e.status === 429) return 'Hay demasiadas búsquedas seguidas. Espera unos minutos y vuelve a intentarlo.';
  return 'No se pudo buscar el trámite.';
}

export function textoErrorReleer(e: unknown): string {
  if (e instanceof ApiError && e.status === 429) return 'Hay demasiadas relecturas seguidas. Espera unos minutos y vuelve a intentarlo.';
  if ((e instanceof ApiError && e.status === 503) || errorComprobante(e)?.codigo === 'ocr_no_disponible') return 'El lector sigue sin estar disponible. Inténtalo más tarde.';
  return 'No se pudo releer. Vuelve a intentarlo.';
}
