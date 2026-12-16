// Épica #15021 (bloque 1) — copy de los resultados de las acciones de «Hoy» (spec UX §8 y §9). Los toasts y avisos nunca
// llevan el error crudo del API: las listas de los 409/422 solo traen ids y los nombres salen de lo que hay en pantalla.
import type {
  AccionDocumentosRecogida, CodigoErrorOtRecogida, DocumentoHoyDto, EnvioRecogidaDto, MotivoNoDevolvible, OtRecogidaDto,
} from '@operaciones/shared-types';
import { etiquetaRecogida, nombreOt, plural, type RecogidaVista } from '../../../../lib/recogidaHoy';
import { objetoDoc, sujetoDoc } from './piezasHoy';

export const SIN_PERMISO = 'No tiene permiso para cambiar las recogidas. Si cree que es un error, pida acceso a un administrador.';
export const ERROR_MOTIVO = 'No pudimos guardar el cambio. Inténtelo de nuevo.';
export const ERROR_ENVIO = 'No pudimos mandar la recogida. Revise su conexión e inténtelo de nuevo: no salió nada y lo marcado sigue pendiente.';
export const ERROR_LIBERAR = 'No pudimos liberar la OT. Inténtelo de nuevo: sus documentos siguen en la recogida.';
export const OT_YA_LIBERADA = 'Esta OT ya se había liberado: sus documentos están en pendientes.';
export const ERROR_CAMBIO = 'No pudimos guardar los cambios. Revise su conexión e inténtelo de nuevo: la recogida sigue como estaba.';
/** 422 `MENSAJERO_DE_OTRO_PROVEEDOR` del envío: la compañía cambió de proveedor mientras se elegía (el modal sigue abierto). */
export const ENVIO_OTRO_PROVEEDOR = 'El proveedor de logística de alguna compañía cambió mientras elegía. Revise el mensajero de cada OT y vuelva a mandar.';
/** 422 `MENSAJERO_NO_ASIGNABLE`: un mensajero elegido dejó de estar activo (se vuelven a pedir las listas). */
export const ENVIO_MENSAJERO_INACTIVO = 'Uno de los mensajeros elegidos ya no está activo. Elija otro y vuelva a mandar.';
export const ENVIO_NADA_ENVIABLE = 'Lo que tenía marcado ya no se puede mandar a recoger. Le mostramos cómo quedó.';
export const TOPE_SELECCION = (max: number) => `Puede marcar hasta ${max} documentos a la vez: actúe sobre estos y luego siga con el resto.`;

/** Toast de una acción de documentos que salió bien (§7). */
export function textoAccionOk(accion: AccionDocumentosRecogida, docs: readonly DocumentoHoyDto[], aplicados: number): string {
  if (aplicados === 1 && docs.length === 1) {
    const d = docs[0];
    if (accion === 'por_correo') return `${sujetoDoc(d)}: pasó a «Llegan por correo a FLIT».`;
    if (accion === 'in_house') return `${sujetoDoc(d)}: ahora la gestiona el cliente.`;
    return `${sujetoDoc(d)} volvió a pendientes.`;
  }
  const n = plural(aplicados, 'documento', 'documentos');
  const uno = aplicados === 1;
  if (accion === 'por_correo') return `${n} ${uno ? 'pasó' : 'pasaron'} a «Llegan por correo a FLIT».`;
  if (accion === 'in_house') return `${n}: ahora ${uno ? 'lo' : 'los'} gestiona el cliente.`;
  return `${n} ${uno ? 'volvió' : 'volvieron'} a pendientes.`;
}

/** Toast de una acción inmediata que falló (§8): la fila no se mueve y se puede reintentar. */
export function textoAccionError(accion: AccionDocumentosRecogida, docs: readonly DocumentoHoyDto[]): string {
  const quien = docs.length === 1 ? objetoDoc(docs[0]) : `los ${docs.length} documentos`;
  if (accion === 'por_correo') return `No pudimos pasar ${quien} a «Llegan por correo a FLIT». Inténtelo de nuevo.`;
  if (accion === 'in_house') return `No pudimos pasar ${quien} a «Los gestiona el cliente». Inténtelo de nuevo.`;
  return `No pudimos devolver a pendientes ${quien}. Inténtelo de nuevo.`;
}

/** «Recogida 3 enviada: 1 documento con Bruno Ejemplo (Logística Andina).» · «… 33 documentos con 3 mensajeros.» */
export function textoEnviada(r: EnvioRecogidaDto): string {
  const mensajeros = [...new Set(r.ots.map((o) => o.mensajero.id))];
  const docs = plural(r.enviados, 'documento', 'documentos');
  if (mensajeros.length === 1 && r.ots[0]) {
    return `Recogida ${r.numero} enviada: ${docs} con ${r.ots[0].mensajero.nombre} (${r.ots[0].proveedor.nombre}).`;
  }
  return `Recogida ${r.numero} enviada: ${docs} con ${mensajeros.length} mensajeros.`;
}

/** Los 409 de una OT (bloque 2, D2): qué pasó, en negocio. `null` si el código no es de OT. */
export function textoOtNoEditable(codigo: string | null, ot: OtRecogidaDto, v: RecogidaVista, que: 'cambiar' | 'liberar'): string | null {
  const nombre = nombreOt(ot.organismoNombre, ot.proveedor.nombre);
  // Los casos se comprueban contra el catálogo del bloque 1 (N7): uno mal escrito no compila. Otro código cae en `default`.
  switch (codigo as CodigoErrorOtRecogida | null) {
    case 'OT_INICIADA':
      return que === 'liberar'
        ? `${ot.mensajero.nombre} ya empezó la OT ${nombre}: ya no se puede liberar.`
        : `${ot.mensajero.nombre} ya empezó la recogida ${etiquetaRecogida(v)}: ya no se puede cambiar.`;
    case 'OT_CERRADA':
      return `${ot.mensajero.nombre} ya cerró la OT ${nombre}: sus documentos se quedan en ella.`;
    case 'OT_LIBERADA':
      return que === 'liberar' ? OT_YA_LIBERADA : `La OT ${nombre} ya se había liberado: sus documentos están en pendientes.`;
    case 'VERSION_OT':
      return `Otra persona cambió la recogida ${etiquetaRecogida(v)} mientras usted la editaba. Le mostramos cómo quedó.`;
    default:
      return null;
  }
}

/** 409 `DOCUMENTOS_NO_DEVOLVIBLES` de un documento del panel. */
export function textoNoDevolvible(motivo: MotivoNoDevolvible | undefined, d: DocumentoHoyDto, v: RecogidaVista): string {
  const quien = d.ot?.mensajeroNombre ?? 'El mensajero';
  if (motivo === 'ot_iniciada') return `${quien} ya empezó la recogida ${etiquetaRecogida(v)}: ya no se puede cambiar.`;
  if (motivo === 'ot_cerrada') return `${quien} ya cerró la OT de ${objetoDoc(d)}: el documento se queda en ella.`;
  return `${sujetoDoc(d)} ya no está en la recogida ${etiquetaRecogida(v)}. Le mostramos cómo quedó.`;
}

/** «Recogida 2: cambios guardados. 1 documento volvió a pendientes.» */
export function textoCambioGuardado(v: RecogidaVista, devueltos: number): string {
  const extra = devueltos ? ` ${devueltos === 1 ? '1 documento volvió' : `${devueltos} documentos volvieron`} a pendientes.` : '';
  return `Recogida ${etiquetaRecogida(v)}: cambios guardados.${extra}`;
}

/** Guardado a medias (la devolución salió y un cambio de mensajero no, o al revés): qué quedó hecho. */
export function textoCambioParcial(v: RecogidaVista, devueltos: number, otsCambiadas: number): string {
  const hecho = [
    devueltos ? `${devueltos === 1 ? '1 documento volvió' : `${devueltos} documentos volvieron`} a pendientes` : '',
    otsCambiadas ? `${otsCambiadas === 1 ? 'cambió el mensajero de 1 OT' : `cambió el mensajero de ${otsCambiadas} OT`}` : '',
  ].filter(Boolean).join(' y ');
  return `Recogida ${etiquetaRecogida(v)}: ${hecho}, pero no pudimos guardar el resto. Revise la recogida e inténtelo de nuevo.`;
}
