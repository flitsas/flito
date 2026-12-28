// FLITO — panel de asociación de un comprobante PENDIENTE (HU 12634, Feature 12606, Épica 12245).
// Las tres decisiones (¿pago o documentación? · trámite · concepto) pre-llenadas con lo que leyó el
// servidor, los campos editables con su chip de confianza, el motivo cuando hay algo que justificar,
// y el pie con UNA primaria (Aplicar / Adjuntar) y Descartar. Lo que no es de aquí (cabecera del
// detalle, visor, Releer) lo pinta `DetalleComprobante` y entra como `children`.
//
// Reglas que se certifican aquí:
//  · La primaria NUNCA se apaga por validación (criterio 11915): se valida al pulsar, con
//    `aria-invalid` + `<p role="alert">` y foco al primer campo con error. Única excepción, por
//    spec (UX slim Bug 12913): en un PAGO de servicios adicionales «Aplicar» espera al tipo de
//    servicio, con la razón escrita bajo el botón.
//  · Bug 12913: ese pago elige su tipo de servicio (`servicioTipoId`) y el valor del comprobante
//    entra a la puente del trámite. El campo solo existe en ese caso; en cualquier otro NO viaja
//    (el API da 400 si llega de más).
//  · Se decide por `codigo` del `ErrorComprobanteDto`, nunca por texto. Un 409 con `puedeAdjuntar`
//    es un CAMINO (bloque sin rojo + «Adjuntar como documentación»), no un error (slim D-8).
//  · Al servidor viaja solo el delta de campos (D-7) y el motivo solo cuando hace falta. Bug #15217: lo decide
//    `causasDeMotivo` con `resolucion.seguro` del detalle; si el API responde 400 `motivo_requerido`, manda el API.
//  · Nunca se pinta `extraccion` cruda: solo `campos[]` con el nivel que calcula el servidor.
//  · Bug #15217: primero el trámite (con las placas parecidas y qué vio cada lectura) y el motivo justo debajo; el nivel de
//    confianza solo se dice cuando no es «Alta». En «Revisar uno tras otro» (`revision`) el foco va a lo que falta y
//    Enter aplica, Alt+S salta y Alt+R relee.

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  CONCEPTOS_COSTO, CONCEPTO_COSTO_LABEL, CodigoErrorComprobante,
  type AplicarComprobanteBody, type CampoComprobanteDto, type CandidatoTramiteDto, type CausaMotivo, type ComprobanteDetalleDto, type ConceptoCosto,
  type ServicioAdicionalTipo, type ServiciosAdicionalesDeTramite,
} from '@operaciones/shared-types';
import { ApiError, api, errorMessage } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { hasPage } from '../../lib/permissions';
import { rutaServiciosDeTramite, tipoIdsDe } from '../../lib/serviciosAdicionalesTramite';
import BuscadorTipoServicio from '../finanzas/BuscadorTipoServicio';
import {
  ADMISION_LABEL, AYUDA_MOTIVO, CAMPOS_OCULTOS, MOTIVO_MAX, MOTIVO_MIN, aplicarComprobante, chipConfianza, deltaCampos,
  alertasSaldo, descartarComprobante, errorComprobante, esCampoEditable, labelCampo, llaveSugerido, type AlertaSaldoBolsa,
} from '../../lib/comprobantes';
import { ADMISION_TITULO, MAX_SUGERIDAS, causasDe, preguntaMotivo, toastAplicado, type InicialPanel } from '../../lib/comprobantesResolucion';
import Placa, { formatoPlaca } from '../flit/Placa';
import StatusChip from '../flit/StatusChip';
import GradientButton, { claseBoton } from '../flit/GradientButton';
import CampoValorMiles from '../flit/CampoValorMiles';
import { flitInp } from '../flit/flitPageKit';
import { avisoConValorGuardado, rotuloValorMiles, textoValorMilesInicial, validarValorMiles } from '../../lib/valorMiles';
import ComboboxTramite, { type Sugerido } from './ComboboxTramite';
import { MotivosRapidos } from './comprobantes/DialogoDescartar';
import type { FocoDetalle } from './comprobantes/useAplicarFila';

// Copy exacto de la ficha UX §7.6 / slim §5 (AC3, AC4, AC5, AC7).
export const MSG_ES_PAGO = 'Di si es un comprobante de pago o documentación.';
export const MSG_TRAMITE = 'Elige el trámite al que pertenece.';
export const MSG_CONCEPTO = 'Elige el concepto.';
export const MSG_VALOR = 'El valor debe ser mayor que cero.';
export const MSG_MOTIVO = 'Escribe el motivo (mínimo 5 caracteres).';
export const MSG_TIPO_SERVICIO = 'Elige el tipo de servicio para aplicar este pago.';
export const RAZON_SIN_TIPO = 'Elige el tipo de servicio para aplicar.';
const COPY_TIPO_DE_BAJA = 'Ese tipo de servicio ya no está activo. Elige otro.';
const COPY_SA_LIQUIDADO = 'El trámite ya está liquidado: no se le pueden asignar servicios. Reversa la liquidación y vuelve a aplicar.';
export const MSG_MOTIVO_DESCARTE = 'Escribe el motivo del descarte (mínimo 5 caracteres).';
const COPY_403 = 'Tu usuario no puede aplicar comprobantes. Vuelve a entrar para actualizar tus permisos.';
const COPY_YA_RESUELTO = 'Alguien resolvió este comprobante mientras lo tenías abierto.';
const COPY_NO_APLICAR = 'Tu usuario puede ver este comprobante pero no aplicarlo.';
const COPY_SIN_BUSCAR_NI_SUGERIDOS = 'No hay trámites sugeridos para este documento y tu usuario no puede buscar trámites. Pídele a un administrador la función “Buscar trámites para un comprobante”, o descarta el comprobante.';
const COPY_NOTA_DESCARTE = 'El documento queda como descartado y su archivo deja de contar como duplicado: se podrá volver a cargar.';
const COPY_FALLO = 'No se pudo aplicar. Vuelve a intentarlo.';
const AYUDA_VALOR = 'El punto separa los miles: 236.700.';
// UI Kit 2026: error de campo naranja con aviso-alerta 14 px delante; fallo de la petición en rojo; ayuda gris AA.
const ERROR_CAMPO = 'flex items-start gap-1 text-xs text-[color:var(--kit-naranja-texto)]';
const AvisoIcono = () => <img src="/kit/aviso-alerta.svg" alt="" aria-hidden="true" className="mt-px h-3.5 w-3.5 shrink-0" />;
const SECUNDARIO = 'text-[color:var(--color-text-secondary)]';
const AYUDA = 'text-xs text-[color:var(--color-text-tertiary)]';
const ROTULO = 'text-xs font-semibold text-[color:var(--color-text-primary)]';
const PRIMARIO = 'text-[color:var(--color-text-primary)]';
const CAJA = 'space-y-2 rounded-[9px] border border-[color:var(--color-border-control)] p-3 text-sm';

/** «Ese {SOAT | impuesto | derecho de tránsito} ya está pagado.» (AC4, aviso anticipado D6). */
const COSA_PAGADA: Partial<Record<ConceptoCosto, string>> = { soat: 'SOAT', impuesto: 'impuesto', derecho: 'derecho de tránsito' };
const cosaPagada = (c: ConceptoCosto) => COSA_PAGADA[c] ?? CONCEPTO_COSTO_LABEL[c].toLowerCase();

type Respuesta =
  | { tipo: 'error'; texto: string }
  | { tipo: 'actualizar'; texto: string }
  | { tipo: 'camino'; texto: string; puedeAdjuntar: boolean }
  | { tipo: 'liquidado'; texto: string }
  | { tipo: 'documentado'; texto: string; anteriorId: string | null };

type Clave = 'esPago' | 'tramite' | 'concepto' | 'servicioTipo' | 'valorTotal' | 'motivo';

const esPagoSa = (esPago: boolean | null, concepto: ConceptoCosto | '') => esPago === true && concepto === 'servicios_adicionales';
/** Lo escrito en el campo Valor, para el toast: entero COP. */
const valorEscrito = (v: string | undefined) => {
  const r = validarValorMiles(v ?? '');
  return r.ok ? r.valor : 0;
};

const CAMPO_VALOR_VACIO: CampoComprobanteDto = { campo: 'valorTotal', valor: null, confianza: 0, confiable: false, nivel: null, confirmadoPor: null };

function candidatoDe(detalle: ComprobanteDetalleDto): CandidatoTramiteDto | null {
  const fijado = detalle.tramite;
  if (!fijado) return null;
  return detalle.candidatos.find((c) => c.tramiteId === fijado.id)
    ?? { tramiteId: fijado.id, idFlit: fijado.idFlit, placa: fijado.placa, vin: null, tipoTramite: null, empresa: null, flitEstado: null, liquidado: false, admite: {} as CandidatoTramiteDto['admite'] };
}

/** «Revisar uno tras otro». */
export interface RevisionPanel {
  /** Los que faltan por ver, contando este. */
  quedan: number;
  /** Hay otros pendientes, aunque ya se hayan saltado. */
  puedeSaltar: boolean;
  /** Qué pasó con el anterior; se dice en el pie, no en un toast que tape el siguiente. */
  aviso: string;
  onSaltar: () => void;
  /** `false` con otro visor abierto encima. */
  atajos: boolean;
}

export default function PanelAsociacion({ detalle, children, onResuelto, onActualizarCola, inicial = null, foco, errorInicial, onBorrador, releer = null, revision = null }: {
  detalle: ComprobanteDetalleDto;
  /** La cabecera del detalle (estado, carga, «Leído») y, si toca, el bloque de Releer: van dentro del área que desplaza. */
  children: ReactNode;
  /** 200 de aplicar o descartar: el texto del toast; el detalle cierra y la página refresca. HU 13904 (AC6): con aplicar, las alertas de saldo negativo de la respuesta. */
  onResuelto: (toast: string, alertas?: AlertaSaldoBolsa[]) => void;
  /** `ya_resuelto` / 404: cierra y refresca la cola. */
  onActualizarCola: () => void;
  /** Bug #15217: el borrador de la fila. */
  inicial?: InicialPanel | null;
  /** «Aplicar» en la fila abrió el detalle porque falta esto: se lleva el foco ahí. La fila aplica siempre como pago. */
  foco?: FocoDetalle;
  /** La respuesta del API a ese «Aplicar» (p. ej. un 409 con `puedeAdjuntar`): se explica aquí, sin volver a enviarla. */
  errorInicial?: unknown;
  /** Trámite, concepto o motivo cambiados aquí: la fila muestra lo mismo al cerrar. */
  onBorrador?: (d: { tramite: CandidatoTramiteDto | null; concepto: ConceptoCosto | null; motivo: string }) => void;
  /** Volver a leer el documento; `null` sin la función. `nota`: lo que pasó la última vez. */
  releer?: { leyendo: boolean; nota: string; error: string | null; onReleer: () => void } | null;
  revision?: RevisionPanel | null;
}) {
  const { hasFuncion, user } = useAuth();
  const puedeAplicar = hasFuncion('comprobantes.comprobante.aplicar');
  const puedeDescartar = hasFuncion('comprobantes.comprobante.descartar');
  const puedeBuscar = hasFuncion('comprobantes.tramites.buscar');
  const veReporteCostos = hasPage(user, 'finanzas_reporte_costos');
  const id = useId();

  const conceptoInicial = (inicial ? inicial.concepto : detalle.concepto) ?? '';
  // Una liquidación de impuesto sin sello se lee como «no es un pago». En la revisión se pregunta, como en la fila: que Enter no la
  // adjunte sin más. El API manda `sinSello` con cualquier concepto, pero solo dice algo de un impuesto. Sin registro del impuesto no
  // hay pago posible: se queda en lo que se leyó.
  const [tramite, setTramite] = useState<CandidatoTramiteDto | null>(() => (inicial ? detalle.candidatos.find((c) => c.tramiteId === inicial.tramite?.tramiteId) ?? inicial.tramite : candidatoDe(detalle)));
  const impuestoSinSello = conceptoInicial === 'impuesto' && !!detalle.resolucion?.seguro.sinSello && tramite?.admite?.impuesto !== 'sin_registro';
  const [esPago, setEsPago] = useState<boolean | null>(foco || errorInicial || (revision && impuestoSinSello) ? true : detalle.esPago);
  const [concepto, setConcepto] = useState<ConceptoCosto | ''>(conceptoInicial);
  const [valores, setValores] = useState<Record<string, string>>(() => Object.fromEntries(
    detalle.campos.map((c) => [c.campo, c.campo === 'valorTotal' ? textoValorMilesInicial(c.valor) : (c.valor ?? '')]),
  ));
  const [motivo, setMotivo] = useState(inicial?.motivo ?? '');
  /** Causas que devolvió un 400 `motivo_requerido`; valen para la decisión enviada y se sueltan al cambiarla. */
  const [causasApi, setCausasApi] = useState<CausaMotivo[]>([]);
  const [errores, setErrores] = useState<Partial<Record<Clave, string>>>({});
  const [enviando, setEnviando] = useState(false);
  const [respuesta, setRespuesta] = useState<Respuesta | null>(null);
  const [reemplazo, setReemplazo] = useState<{ motivo: string; error: string | null } | null>(null);
  const [descarte, setDescarte] = useState<{ motivo: string; error: string | null; enviando: boolean } | null>(null);
  const [servicioTipo, setServicioTipo] = useState<ServicioAdicionalTipo | null>(null);
  const [recargaCatalogo, setRecargaCatalogo] = useState(0);
  // Bug 12913: MANUALES se corrigen (upsert); los que vinieron de un COMPROBANTE no admiten otro (409).
  const [asignadosTramite, setAsignadosTramite] = useState<string[]>([]);
  const [conComprobanteTramite, setConComprobanteTramite] = useState<string[]>([]);

  const refs = {
    esPago: useRef<HTMLInputElement>(null), tramite: useRef<HTMLInputElement>(null), concepto: useRef<HTMLSelectElement>(null),
    servicioTipo: useRef<HTMLInputElement>(null), valorTotal: useRef<HTMLInputElement>(null), motivo: useRef<HTMLInputElement>(null),
  };
  const botonDescartarRef = useRef<HTMLButtonElement>(null);
  const primariaRef = useRef<HTMLButtonElement>(null);
  /** Placa con varios trámites elegida entre las parecidas: el combobox arranca de nuevo filtrado por ella. */
  const [placaElegida, setPlacaElegida] = useState('');

  const sugeridos: Sugerido[] = detalle.candidatos.map((c) => ({ candidato: c, llave: llaveSugerido(c, detalle) }));
  const sinCombobox = sugeridos.length === 0 && !puedeBuscar; // estado (g) del slim

  // Foco al abrir (slim §6): al input del combobox, después de que la trampa de foco del modal
  // haya puesto el suyo en el diálogo (el efecto del hijo corre antes que el del padre).
  useEffect(() => {
    if (errorInicial) manejarError(errorInicial);
    if (foco === 'valorTotal') setErrores({ valorTotal: MSG_VALOR });
    const t = setTimeout(() => (foco || !revision ? refs[foco ?? 'tramite'].current?.focus() : enfocarPaso()), 0);
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const avisado = useRef({ tramite, concepto, motivo });
  useEffect(() => {
    const a = avisado.current;
    if (a.tramite === tramite && a.concepto === concepto && a.motivo === motivo) return;
    avisado.current = { tramite, concepto, motivo };
    onBorrador?.({ tramite, concepto: concepto || null, motivo });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tramite, concepto, motivo]);

  const camposTodos = detalle.campos.some((c) => c.campo === 'valorTotal') ? detalle.campos : [...detalle.campos, CAMPO_VALOR_VACIO];
  const camposVisibles = camposTodos.filter((c) => !CAMPOS_OCULTOS.has(c.campo) && esCampoEditable(c.campo) && !(c.campo === 'valorTotal' && esPago === false));
  const valoresApi = (() => {
    const o = { ...valores };
    const v = validarValorMiles(o.valorTotal ?? '');
    if (v.ok) o.valorTotal = String(v.valor);
    return o;
  })();
  const delta = deltaCampos(camposTodos, valoresApi);

  const seguro = detalle.resolucion?.seguro ?? null;
  const causas = causasDe(seguro, { tramite, concepto, esPago, campos: detalle.campos, cambios: delta });
  const causa = causas[0] ?? causasApi[0] ?? null;
  const motivoMontado = causa !== null;
  useEffect(() => { setCausasApi([]); }, [tramite, concepto, esPago, valores]);

  const admision = tramite && concepto ? tramite.admite?.[concepto] : undefined;
  // Lo que ya se sabe que el API va a rechazar se dice antes de enviar. Con su respuesta a la vista, manda la respuesta.
  const avisoSinPago = esPago !== true || !concepto || respuesta?.tipo === 'camino' ? null
    : admision === 'ya_pagado' ? `Ese ${cosaPagada(concepto)} ya está pagado.`
      : admision === 'sin_registro' ? `${ADMISION_TITULO.sin_registro}. Regístralo en el detalle del trámite o adjunta este documento como documentación.` : null;
  const idFlitElegido = tramite?.idFlit ?? '';
  const pideTipo = esPagoSa(esPago, concepto);
  const faltaTipo = pideTipo && !servicioTipo;
  const tramiteIdElegido = tramite?.tramiteId ?? null;

  // Qué tipos lleva ya el trámite, solo para marcarlos en la lista: el manual «se actualizará el
  // valor»; el que vino de un comprobante aplicado no se puede elegir (el backend respondería 409
  // `valor_ya_documentado`). Es una ayuda, no una condición: sin permiso de lectura del panel, la
  // lista va sin marcas y el 409 lo explica `manejarError`.
  useEffect(() => {
    const limpiar = () => { setAsignadosTramite([]); setConComprobanteTramite([]); };
    if (!pideTipo || !tramiteIdElegido) { limpiar(); return; }
    let vivo = true;
    api.get<ServiciosAdicionalesDeTramite>(rutaServiciosDeTramite(tramiteIdElegido))
      .then((r) => {
        if (!vivo) return;
        setAsignadosTramite(tipoIdsDe(r.items, 'manual'));
        setConComprobanteTramite(tipoIdsDe(r.items, 'comprobante'));
      })
      .catch(() => { if (vivo) limpiar(); });
    return () => { vivo = false; };
  }, [pideTipo, tramiteIdElegido]);
  // Elegido antes de cambiar de trámite y bloqueado en el nuevo: se suelta, para no llegar al 409.
  useEffect(() => {
    if (servicioTipo && conComprobanteTramite.includes(servicioTipo.id)) setServicioTipo(null);
  }, [servicioTipo, conComprobanteTramite]);

  const validar = (): Partial<Record<Clave, string>> => {
    const e: Partial<Record<Clave, string>> = {};
    if (esPago === null) e.esPago = MSG_ES_PAGO;
    if (!tramite) e.tramite = MSG_TRAMITE;
    if (!concepto) e.concepto = MSG_CONCEPTO;
    if (faltaTipo) e.servicioTipo = MSG_TIPO_SERVICIO;
    if (esPago === true) {
      const v = validarValorMiles(valores.valorTotal ?? '');
      if (!v.ok) e.valorTotal = v.mensaje;
    }
    if (motivoMontado && motivo.trim().length < MOTIVO_MIN) e.motivo = MSG_MOTIVO;
    return e;
  };
  const enfocar = (e: Partial<Record<Clave, string>>) => {
    const primera = (['tramite', 'motivo', 'esPago', 'concepto', 'servicioTipo', 'valorTotal'] as Clave[]).find((k) => e[k]);
    if (primera) refs[primera].current?.focus();
  };

  /** En la revisión el foco va a lo siguiente que hay que hacer: aplicar si está listo, el motivo, o el trámite. */
  const enfocarPaso = () => {
    const pendientes = validar();
    if (!Object.keys(pendientes).length && primariaRef.current) primariaRef.current.focus();
    else enfocar(Object.keys(pendientes).length ? pendientes : { tramite: MSG_TRAMITE });
  };
  const alElegir = useRef(false);
  useEffect(() => {
    if (!alElegir.current) return;
    alElegir.current = false;
    enfocarPaso();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tramite, placaElegida]);
  const elegirTramite = (c: CandidatoTramiteDto | null) => { alElegir.current = !!c && !!revision; setTramite(c); setRespuesta(null); };

  // Trámites de placas parecidas (o de cada placa leída si se contradicen): siempre los confirma la persona.
  const parecidos = tramite || sugeridos.length ? [] : detalle.resolucion?.sugeridos ?? [];
  const placasParecidas = [...new Set(parecidos.flatMap((t) => (t.placa ? [t.placa] : [])))].slice(0, MAX_SUGERIDAS);
  const elegirPlaca = (placa: string) => {
    const suyos = parecidos.filter((t) => t.placa === placa);
    alElegir.current = true;
    if (suyos.length === 1) { setTramite({ vin: null, empresa: null, ...suyos[0] }); setRespuesta(null); } else setPlacaElegida(placa);
  };

  useEffect(() => {
    if (!revision?.atajos) return undefined;
    const alTeclear = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.repeat || enviando || descarte) return;
      if (e.code === 'KeyS' && revision.puedeSaltar) { e.preventDefault(); revision.onSaltar(); }
      if (e.code === 'KeyR' && releer && !releer.leyendo) { e.preventDefault(); releer.onReleer(); }
    };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  });

  const adjuntarComoDocumentacion = () => { setEsPago(false); setRespuesta(null); void enviar(false); };

  const manejarError = (e: unknown) => {
    const err = errorComprobante(e);
    const status = e instanceof ApiError ? e.status : 0;
    if (status === 403) { setRespuesta({ tipo: 'error', texto: COPY_403 }); return; }
    if (status === 404) { setRespuesta({ tipo: 'actualizar', texto: err?.error ?? 'Este comprobante ya no existe.' }); return; }
    const nombreConcepto = concepto ? CONCEPTO_COSTO_LABEL[concepto] : 'este concepto';
    const sa = esPagoSa(esPago, concepto);
    switch (err?.codigo) {
      case CodigoErrorComprobante.YA_RESUELTO:
        if (revision) onActualizarCola(); else setRespuesta({ tipo: 'actualizar', texto: COPY_YA_RESUELTO });
        return;
      case CodigoErrorComprobante.YA_PAGADO:
      case CodigoErrorComprobante.DESTINO_NO_ADMITE:
        setRespuesta({ tipo: 'camino', texto: `${idFlitElegido} no admite ${nombreConcepto} como pago: ${err.detalle ?? err.error}.`, puedeAdjuntar: err.puedeAdjuntar === true }); return;
      case CodigoErrorComprobante.TRAMITE_LIQUIDADO:
        if (sa) { setRespuesta({ tipo: 'liquidado', texto: COPY_SA_LIQUIDADO }); return; }
        setRespuesta({ tipo: 'liquidado', texto: `La liquidación de ${idFlitElegido} está sellada. Reversa la liquidación en el reporte de costos y vuelve a aplicar.` }); return;
      case CodigoErrorComprobante.VALOR_YA_DOCUMENTADO:
        if (sa) {
          const nombre = servicioTipo ? `«${servicioTipo.nombre}»` : 'Ese servicio';
          setRespuesta({ tipo: 'documentado', texto: `${nombre} ya tiene un comprobante de pago aplicado en ${idFlitElegido}. Para usar este, descarta el anterior.`, anteriorId: err.comprobanteAnteriorId ?? null });
          return;
        }
        setRespuesta({ tipo: 'documentado', texto: `${idFlitElegido} ya tiene un valor de ${nombreConcepto} documentado con otro comprobante. Para usar este, descarta el anterior.`, anteriorId: err.comprobanteAnteriorId ?? null }); return;
      case CodigoErrorComprobante.MOTIVO_REQUERIDO:
        setCausasApi(err.causas ?? ['cambia_dato']);
        setErrores({ motivo: MSG_MOTIVO }); setTimeout(() => refs.motivo.current?.focus(), 0); return;
      case CodigoErrorComprobante.VALOR_REQUERIDO:
        setErrores({ valorTotal: MSG_VALOR }); requestAnimationFrame(() => refs.valorTotal.current?.focus()); return;
      case CodigoErrorComprobante.DATOS_INVALIDOS:
        // Los dos 400 del tipo de servicio (Bug 12913) se distinguen por el texto del API, que es
        // contrato del addendum de ADR-0018; ninguno de los dos se pinta crudo.
        if (sa && /ya no está disponible/i.test(err.error ?? '')) {
          setServicioTipo(null); setRecargaCatalogo((n) => n + 1);
          setRespuesta({ tipo: 'error', texto: COPY_TIPO_DE_BAJA });
          return;
        }
        if (sa && /exige elegir el servicio/i.test(err.error ?? '')) {
          setServicioTipo(null);
          setErrores({ servicioTipo: MSG_TIPO_SERVICIO }); requestAnimationFrame(() => refs.servicioTipo.current?.focus());
          return;
        }
        setRespuesta({ tipo: 'error', texto: `Revisa los datos marcados. ${err.error}` });
        if (motivoMontado) requestAnimationFrame(() => refs.motivo.current?.focus());
        return;
      default:
        setRespuesta({ tipo: 'error', texto: `${COPY_FALLO} ${err?.error ?? errorMessage(e)}` });
    }
  };

  /** `pagoForzado === false` es el camino «Adjuntar como documentación»: reenvía con lo escrito, sin volver a pedir motivo. */
  const enviar = async (pagoForzado?: false) => {
    if (!tramite || !concepto || (pagoForzado === undefined && esPago === null)) return;
    const ep = pagoForzado ?? esPago!;
    const body: AplicarComprobanteBody = { tramiteId: tramite.tramiteId, concepto, esPago: ep };
    // Solo en un pago SA; «Adjuntar como documentación» (ep = false) no lo lleva nunca.
    const tipo = esPagoSa(ep, concepto) ? servicioTipo : null;
    if (tipo) body.servicioTipoId = tipo.id;
    if (delta) body.campos = delta;
    if (motivoMontado && motivo.trim()) body.motivo = motivo.trim().slice(0, MOTIVO_MAX);
    setEnviando(true); setErrores({});
    try {
      const r = await aplicarComprobante(detalle.id, body);
      const servicio = tipo ? { nombre: tipo.nombre, valor: valorEscrito(valores.valorTotal), yaAsignado: asignadosTramite.includes(tipo.id) } : undefined;
      const aviso = toastAplicado(r.comprobante, ep, tramite.idFlit, concepto, servicio);
      onResuelto(ep ? avisoConValorGuardado(r.comprobante.concepto ?? concepto, valores.valorTotal, aviso) : aviso, alertasSaldo(r.comprobante));
    } catch (e) {
      manejarError(e);
    } finally {
      setEnviando(false);
    }
  };

  const onSubmit = (ev: FormEvent) => {
    ev.preventDefault();
    if (enviando) return;
    const e = validar();
    setErrores(e); setRespuesta(null);
    if (Object.keys(e).length) { enfocar(e); return; }
    void enviar();
  };

  const descartarAnteriorYAplicar = async () => {
    if (!reemplazo || respuesta?.tipo !== 'documentado' || !respuesta.anteriorId) return;
    if (reemplazo.motivo.trim().length < MOTIVO_MIN) { setReemplazo({ ...reemplazo, error: MSG_MOTIVO_DESCARTE }); return; }
    setEnviando(true);
    try {
      await descartarComprobante(respuesta.anteriorId, reemplazo.motivo.trim());
    } catch (e) {
      setReemplazo({ ...reemplazo, error: `No se pudo descartar el anterior. ${errorMessage(e)}` }); setEnviando(false); return;
    }
    setReemplazo(null); setRespuesta(null);
    await enviar();
  };

  const confirmarDescarte = async () => {
    if (!descarte) return;
    if (descarte.motivo.trim().length < MOTIVO_MIN) { setDescarte({ ...descarte, error: MSG_MOTIVO_DESCARTE }); return; }
    setDescarte({ ...descarte, error: null, enviando: true });
    try {
      await descartarComprobante(detalle.id, descarte.motivo.trim());
      onResuelto('Comprobante descartado.');
    } catch (e) {
      const err = errorComprobante(e);
      const status = e instanceof ApiError ? e.status : 0;
      if (status === 404) { setDescarte(null); setRespuesta({ tipo: 'actualizar', texto: err?.error ?? 'Este comprobante ya no existe.' }); return; }
      if (err?.codigo === CodigoErrorComprobante.YA_RESUELTO) { setDescarte(null); setRespuesta({ tipo: 'actualizar', texto: COPY_YA_RESUELTO }); return; }
      setDescarte({ ...descarte, enviando: false, error: `No se pudo descartar. ${err?.error ?? errorMessage(e)}` });
    }
  };
  const cerrarDescarte = () => { setDescarte(null); requestAnimationFrame(() => botonDescartarRef.current?.focus()); };

  const rotuloPrimaria = esPago === false ? 'Adjuntar' : 'Aplicar';
  const seguir = revision && revision.quedan > 1 ? ' y seguir' : '';
  const errorId = (k: Clave) => `${id}-err-${k}`;
  const alerta = (k: Clave) => errores[k] && <p id={errorId(k)} role="alert" className={ERROR_CAMPO}><AvisoIcono />{errores[k]}</p>;

  return (
    <form className="flex min-h-0 flex-1 flex-col max-lg:[&_input]:scroll-mb-36 max-lg:[&_select]:scroll-mb-36" noValidate onSubmit={onSubmit} aria-label="Asociar comprobante"
      onKeyDown={(e) => { if (e.key === 'Enter' && e.repeat) e.preventDefault(); }}>
      <div className="min-h-0 flex-1 space-y-4 pb-3 lg:-ml-1 lg:overflow-auto lg:px-1">
        {children}

        {/* (1) Trámite, con lo que ayuda a decidirlo */}
        <div className="space-y-2">
          <label htmlFor={`${id}-tramite`} className={`block ${ROTULO}`}>Trámite <span aria-hidden="true">*</span></label>
          <div className="flex flex-wrap items-start gap-2">
            <div className="min-w-0 flex-1 basis-56">
              {sinCombobox
                ? <p className={`text-xs ${SECUNDARIO}`}>{COPY_SIN_BUSCAR_NI_SUGERIDOS}</p>
                : <ComboboxTramite key={placaElegida} inputId={`${id}-tramite`} sugeridos={placaElegida ? parecidos.map((t) => ({ candidato: { vin: null, empresa: null, ...t }, llave: null })) : sugeridos}
                    elegido={tramite} onElegir={elegirTramite} concepto={concepto || null} puedeBuscar={puedeBuscar}
                    textoInicial={placaElegida || (inicial && !inicial.tramite ? inicial.q : '')} abrirAlMontar={!!placaElegida || (!detalle.tramite && sugeridos.length > 0)}
                    inputRef={refs.tramite} invalido={!!errores.tramite} errorId={errorId('tramite')} />}
            </div>
            {releer && <GradientButton type="button" variant="secondary" size="sm" className="mt-0.5" disabled={releer.leyendo} onClick={releer.onReleer}>Releer</GradientButton>}
          </div>
          {alerta('tramite')}
          {releer?.leyendo ? <p role="status" aria-live="polite" className="m-0 text-xs">Releyendo…</p>
            : releer?.nota && <p role="status" aria-live="polite" className="m-0 text-xs">{releer.nota}</p>}
          {releer?.error && <p role="alert" className="m-0 text-[color:var(--kit-rojo-texto)]">{releer.error}</p>}
          {placasParecidas.length > 0 && !placaElegida && (
            <div className="flex flex-wrap items-center gap-2">
              <span>{placasParecidas.length > 1 ? 'Elige la que ves en el documento:' : 'Existe una parecida:'}</span>
              {placasParecidas.map((p) => (
                <button key={p} type="button" className="flit-focus rounded-[9px] transition-opacity hover:opacity-80" aria-label={`Usar la placa ${formatoPlaca(p)}`} onClick={() => elegirPlaca(p)}><Placa placa={p} /></button>
              ))}
            </div>
          )}
          {tramite && (tramite.placa || tramite.tipoTramite) && (
            <div className="flex flex-wrap items-center gap-3 rounded-[9px] p-3" style={{ background: 'var(--kit-hover)' }}>
              {tramite.placa && <Placa placa={tramite.placa} />}
              <p className={`m-0 ${PRIMARIO}`}>{[tramite.tipoTramite, tramite.flitEstado].filter(Boolean).join(' · ') || tramite.idFlit}</p>
            </div>
          )}
          <LecturasLlave detalle={detalle} />
        </div>

        {causa && (
          <div className="space-y-1.5">
            <label htmlFor={`${id}-motivo`} className={`block ${ROTULO}`}>{preguntaMotivo(causa, seguro)}</label>
            <input id={`${id}-motivo`} ref={refs.motivo} className={flitInp} value={motivo} maxLength={MOTIVO_MAX} autoComplete="off"
              aria-describedby={`${id}-ayuda-motivo${errores.motivo ? ` ${errorId('motivo')}` : ''}`} aria-invalid={errores.motivo ? true : undefined}
              onChange={(e) => setMotivo(e.target.value)} />
            <p id={`${id}-ayuda-motivo`} className={AYUDA}>{AYUDA_MOTIVO}</p>
            {alerta('motivo')}
          </div>
        )}

        {/* (2) ¿Pago o documentación? — preseleccionado solo si `detalle.esPago` es confiable (D-6). */}
        <fieldset className="space-y-1">
          <legend className={`flex items-center gap-2 ${ROTULO}`}>
            ¿Qué es este documento? <ChipDuda campo={detalle.campos.find((c) => c.campo === 'esComprobantePago')} />
          </legend>
          <div className="flex flex-wrap gap-4">
            {([['pago', true, 'Comprobante de pago'], ['doc', false, 'Documentación del trámite']] as const).map(([k, v, rotulo], i) => (
              <label key={k} className={`flex cursor-pointer items-center gap-2 text-sm ${PRIMARIO}`}>
                <input ref={i === 0 ? refs.esPago : undefined} type="radio" name={`${id}-esPago`} value={k} checked={esPago === v}
                  aria-invalid={errores.esPago ? true : undefined} aria-describedby={errores.esPago ? errorId('esPago') : undefined}
                  onChange={() => { setEsPago(v); setRespuesta(null); if (!v) setServicioTipo(null); }} className="flit-focus h-4 w-4 accent-[var(--kit-azul)]" />
                {rotulo}
              </label>
            ))}
          </div>
          {alerta('esPago')}
        </fieldset>

        {/* (3) Concepto — sufijo « · {admisión}» según el trámite elegido, SIN apagar opciones (D6). */}
        <div className="space-y-1">
          <label htmlFor={`${id}-concepto`} className={`flex items-center gap-2 ${ROTULO}`}>
            Concepto <span aria-hidden="true">*</span> <ChipDuda campo={detalle.campos.find((c) => c.campo === 'concepto')} />
          </label>
          <select id={`${id}-concepto`} ref={refs.concepto} className={flitInp} value={concepto} aria-required="true"
            aria-invalid={errores.concepto ? true : undefined} aria-describedby={errores.concepto ? errorId('concepto') : undefined}
            onChange={(e) => { setConcepto(e.target.value as ConceptoCosto | ''); setRespuesta(null); setServicioTipo(null); setErrores((x) => ({ ...x, servicioTipo: undefined })); }}>
            <option value="">Elige el concepto…</option>
            {CONCEPTOS_COSTO.map((c) => {
              const a = tramite?.admite?.[c];
              return <option key={c} value={c}>{CONCEPTO_COSTO_LABEL[c]}{a && a !== 'admite' ? ` · ${ADMISION_LABEL[a]}` : ''}</option>;
            })}
          </select>
          {alerta('concepto')}
        </div>

        {/* (3b) Tipo de servicio — solo en un PAGO de servicios adicionales (Bug 12913). */}
        {pideTipo && (
          <div className="space-y-1">
            <BuscadorTipoServicio modo="elegir" inputId={`${id}-servicio-tipo`} asignados={asignadosTramite} conComprobante={conComprobanteTramite} elegido={servicioTipo}
              onElegir={(t) => { setServicioTipo(t); setRespuesta(null); if (t) setErrores((x) => ({ ...x, servicioTipo: undefined })); }}
              recarga={recargaCatalogo} inputRef={refs.servicioTipo} invalido={!!errores.servicioTipo} errorId={errorId('servicioTipo')} />
            {alerta('servicioTipo')}
          </div>
        )}

        {avisoSinPago && (
          <div role="status" aria-live="polite" className={`${CAJA} ${SECUNDARIO}`}>
            <p>{avisoSinPago}</p>
            <GradientButton type="button" variant="secondary" size="sm" onClick={() => { setEsPago(false); setRespuesta(null); }}>Adjuntar como documentación</GradientButton>
          </div>
        )}

        {/* Campos de §7.5: solo los `campos[]` que trae el servidor (D-5). */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {camposVisibles.map((c) => {
            const esValor = c.campo === 'valorTotal';
            const inputId = `${id}-campo-${c.campo}`;
            const ayudaId = esValor ? `${id}-ayuda-valor` : undefined;
            const describedBy = [ayudaId, errores.valorTotal && esValor ? errorId('valorTotal') : undefined].filter(Boolean).join(' ') || undefined;
            return (
              <div key={c.campo} className="min-w-0 space-y-1">
                <div className="flex min-h-6 items-center justify-between gap-2">
                  <label htmlFor={inputId} className={ROTULO}>{esValor ? rotuloValorMiles(concepto) : labelCampo(c.campo)}</label>
                  <ChipDuda campo={c} />
                </div>
                {esValor ? (
                  <CampoValorMiles id={inputId} inputRef={refs.valorTotal} valor={valores[c.campo] ?? ''}
                    aria-describedby={describedBy} aria-invalid={!!errores.valorTotal}
                    onCambio={(texto) => { setValores((v) => ({ ...v, [c.campo]: texto })); setRespuesta(null); }} />
                ) : (
                  <input id={inputId} className={flitInp} value={valores[c.campo] ?? ''}
                    aria-describedby={describedBy}
                    onChange={(e) => { setValores((v) => ({ ...v, [c.campo]: e.target.value })); setRespuesta(null); }} />
                )}
                {esValor && <p id={ayudaId} className={AYUDA}>{AYUDA_VALOR}</p>}
                {esValor && alerta('valorTotal')}
              </div>
            );
          })}
        </div>

        {respuesta && (
          <div role="alert" className={`${CAJA} ${respuesta.tipo === 'camino' ? SECUNDARIO : 'text-[color:var(--kit-rojo-texto)]'}`}>
            <p>{respuesta.texto}{respuesta.tipo === 'camino' && respuesta.puedeAdjuntar ? ' Puedes adjuntar este documento como documentación del trámite.' : ''}</p>
            {respuesta.tipo === 'camino' && respuesta.puedeAdjuntar && (
              <GradientButton type="button" variant="secondary" size="sm" disabled={enviando} onClick={adjuntarComoDocumentacion}>Adjuntar como documentación</GradientButton>
            )}
            {respuesta.tipo === 'actualizar' && (
              <GradientButton type="button" variant="secondary" size="sm" onClick={onActualizarCola}>Actualizar la cola</GradientButton>
            )}
            {respuesta.tipo === 'liquidado' && veReporteCostos && (
              <Link to="/finanzas/reporte-costos" className="flit-focus inline-block rounded text-sm font-semibold text-[color:var(--color-action)] underline transition-colors hover:text-[color:var(--kit-azul)]">Ir al reporte de costos</Link>
            )}
            {respuesta.tipo === 'documentado' && respuesta.anteriorId && !reemplazo && (
              <GradientButton type="button" variant="secondary" size="sm" onClick={() => setReemplazo({ motivo: '', error: null })}>Reemplazar</GradientButton>
            )}
            {respuesta.tipo === 'documentado' && reemplazo && (
              <div className="space-y-1">
                <label htmlFor={`${id}-motivo-anterior`} className={ROTULO}>Motivo para descartar el anterior</label>
                <textarea id={`${id}-motivo-anterior`} className={`${flitInp} min-h-[64px]`} value={reemplazo.motivo} maxLength={MOTIVO_MAX}
                  aria-describedby={`${id}-ayuda-anterior${reemplazo.error ? ` ${id}-err-anterior` : ''}`} aria-invalid={reemplazo.error ? true : undefined}
                  onChange={(e) => setReemplazo({ motivo: e.target.value, error: null })} />
                <p id={`${id}-ayuda-anterior`} className={AYUDA}>{AYUDA_MOTIVO}</p>
                {reemplazo.error && <p id={`${id}-err-anterior`} role="alert" className={ERROR_CAMPO}><AvisoIcono />{reemplazo.error}</p>}
                <GradientButton type="button" variant="alerta" size="sm" disabled={enviando} onClick={descartarAnteriorYAplicar}>
                  {enviando ? 'Aplicando…' : 'Descartar el anterior y aplicar'}
                </GradientButton>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Pie fijo (slim §6). Con el bloque de descarte abierto, el bloque ES el pie. */}
      <div className="shrink-0 border-t border-[color:var(--color-border)] bg-[var(--color-surface-elevated)] pt-3 max-lg:sticky max-lg:-bottom-6 max-lg:z-10 max-lg:-mb-6 max-lg:pb-6">
        {descarte ? (
          <div className="space-y-2" onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cerrarDescarte(); } }}>
            <label htmlFor={`${id}-motivo-descarte`} className={ROTULO}>Motivo del descarte (mínimo 5 caracteres)</label>
            <MotivosRapidos valor={descarte.motivo} onElegir={(m) => setDescarte({ ...descarte, motivo: m, error: null })} />
            <textarea id={`${id}-motivo-descarte`} autoFocus className={`${flitInp} min-h-[64px]`} value={descarte.motivo} maxLength={MOTIVO_MAX}
              aria-describedby={`${id}-ayuda-descarte${descarte.error ? ` ${id}-err-descarte` : ''}`} aria-invalid={descarte.error ? true : undefined}
              onChange={(e) => setDescarte({ ...descarte, motivo: e.target.value, error: null })} />
            <p id={`${id}-ayuda-descarte`} className={AYUDA}>{AYUDA_MOTIVO}</p>
            <p className={`text-xs ${SECUNDARIO}`}>{COPY_NOTA_DESCARTE}</p>
            {descarte.error && <p id={`${id}-err-descarte`} role="alert" className={ERROR_CAMPO}><AvisoIcono />{descarte.error}</p>}
            <div className="flex flex-wrap items-center justify-end gap-3">
              <GradientButton type="button" variant="secondary" onClick={cerrarDescarte}>Cancelar</GradientButton>
              <GradientButton type="button" variant="alerta" disabled={descarte.enviando} onClick={confirmarDescarte}>
                {descarte.enviando ? 'Descartando…' : 'Descartar'}
              </GradientButton>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-end gap-3 max-sm:gap-2 max-sm:[&>button]:!px-2.5">
            {revision && (
              <p role="status" className={`m-0 min-w-0 text-xs ${revision.aviso ? 'basis-full' : 'max-sm:hidden sm:flex-1 lg:max-[1360px]:basis-full'}`}>
                {revision.aviso ? <span className="font-semibold text-[color:var(--kit-verde-texto)]">{revision.aviso}</span>
                  : ['Enter aplica', revision.puedeSaltar && 'Alt+S salta', releer && 'Alt+R relee'].filter(Boolean).map((t) => String(t).replace(/ /g, '\u00a0')).join(' · ')}
              </p>
            )}
            {!puedeAplicar && <p className={`mr-auto text-xs ${SECUNDARIO}`}>{COPY_NO_APLICAR}</p>}
            {puedeAplicar && !sinCombobox && faltaTipo && (
              <p id={`${id}-razon-aplicar`} className={`mr-auto ${AYUDA}`}>{RAZON_SIN_TIPO}</p>
            )}
            {puedeDescartar && (
              // Botón nativo (no `GradientButton`): necesita `ref` para devolver el foco al cerrar el descarte.
              <button ref={botonDescartarRef} type="button" className={claseBoton('alerta')} data-variante="alerta" disabled={enviando}
                onClick={() => setDescarte({ motivo: '', error: null, enviando: false })}>Descartar</button>
            )}
            {revision?.puedeSaltar && <GradientButton type="button" variant="secondary" disabled={enviando} onClick={revision.onSaltar}>Saltar</GradientButton>}
            {puedeAplicar && !sinCombobox && (
              <GradientButton ref={primariaRef} type="submit" disabled={enviando || faltaTipo}
                aria-describedby={faltaTipo ? `${id}-razon-aplicar` : undefined}>
                {enviando ? `${rotuloPrimaria === 'Adjuntar' ? 'Adjuntando' : 'Aplicando'}…` : `${rotuloPrimaria}${seguir}`}
              </GradientButton>
            )}
          </div>
        )}
      </div>
    </form>
  );
}

/** El nivel de confianza, solo cuando hay algo que mirar: «Alta» no se dice. */
function ChipDuda({ campo }: { campo: CampoComprobanteDto | undefined }) {
  const chip = campo ? chipConfianza(campo) : { texto: 'Sin lectura', tono: 'neutral' as const };
  return chip.texto === 'Alta' ? null : <StatusChip tone={chip.tono}>{chip.texto}</StatusChip>;
}

/** Con qué comparar el documento: la placa que vio cada fuente y, si se leyeron, el VIN y el ID FLIT. */
function LecturasLlave({ detalle }: { detalle: ComprobanteDetalleDto }) {
  const f = detalle.fuentesPlaca;
  const leido = (campo: string) => detalle.campos.find((c) => c.campo === campo);
  const placa = leido('placa');
  const filas: { rotulo: string; valor: string; campo?: CampoComprobanteDto }[] = f
    ? [['Primera lectura', f.claude], ['Segunda lectura', f.local], ['Nombre del archivo', f.nombre]].map(([rotulo, v]) => ({ rotulo: rotulo!, valor: v ? formatoPlaca(v) : 'sin placa' }))
    : [{ rotulo: 'Placa leída', valor: placa?.valor ? formatoPlaca(placa.valor) : 'sin placa', campo: placa?.valor ? placa : undefined }];
  for (const [campo, rotulo] of [['vin', 'VIN leído'], ['idFlit', 'ID FLIT leído']]) {
    const c = leido(campo);
    if (c?.valor) filas.push({ rotulo, valor: c.valor, campo: c });
  }
  return (
    <dl className={`m-0 flex flex-wrap gap-x-4 gap-y-1 ${AYUDA}`}>
      {filas.map(({ rotulo, valor, campo }) => (
        <div key={rotulo} className="flex flex-wrap items-center gap-1"><dt>{rotulo}:</dt><dd className="m-0 break-all font-semibold">{valor}</dd>{campo && <dd className="m-0"><ChipDuda campo={campo} /></dd>}</div>
      ))}
    </dl>
  );
}
