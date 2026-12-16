// Texto de cada hito de la línea de tiempo del trámite (Épica #15021, bloque 5; spec §8.2, delta §6). Se arma con la
// `clase` y el `contexto` que manda el API. Los nombres son de usuarios de FLIT y del proveedor (como hoy en el detalle):
// nunca del titular. Un dato que falta no inventa otro: la frase se acorta. Las clases que el §8.2 no rotula
// (`devuelto_de_ot`, `exclusion_revertida`) y `otro` usan `rotuloEvento`, como hoy; `cierre_historico_revertido` lleva
// su rótulo de siempre con el motivo y quien lo reabrió, como la exclusión.
import type { DocumentoRefDto, HitoLineaTiempoLogistica } from '@operaciones/shared-types';
import { lista } from '../../../lib/recogidaHoy';
import { enFrase } from '../../../lib/documentosRecogida';
import { rotuloEvento } from './rotuloEvento';

const ZONA = 'America/Bogota';

/** «10 dic., 11:30 a. m.»; con el año si no es el de hoy. */
export function fechaHito(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const mismoAnio = d.toLocaleDateString('es-CO', { year: 'numeric', timeZone: ZONA }) === new Date().toLocaleDateString('es-CO', { year: 'numeric', timeZone: ZONA });
  return d.toLocaleString('es-CO', {
    day: 'numeric', month: 'short', ...(mismoAnio ? {} : { year: 'numeric' }), hour: 'numeric', minute: '2-digit', timeZone: ZONA,
  });
}

/** «10 dic.» (y el año si no es el de hoy). */
export function diaCorto(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const mismoAnio = d.toLocaleDateString('es-CO', { year: 'numeric', timeZone: ZONA }) === new Date().toLocaleDateString('es-CO', { year: 'numeric', timeZone: ZONA });
  return d.toLocaleDateString('es-CO', { day: 'numeric', month: 'short', ...(mismoAnio ? {} : { year: 'numeric' }), timeZone: ZONA });
}

const hora = (iso: string | null | undefined) => (iso
  ? new Date(iso).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit', timeZone: ZONA })
  : null);

/**
 * El chip del hito: los nombres del catálogo que trae el API («Licencia de tránsito y placa»). Sin documentos, sin chip.
 * Un hito viejo sin nombre enseña la clave tal cual (Épica #15055, B1a).
 */
export function nombresDocumentosHito(docs: readonly DocumentoRefDto[]): string | null {
  const nombres = docs.map((d) => d.nombre?.trim() || d.clave).filter(Boolean).map((n, i) => (i === 0 ? n : enFrase(n)));
  return nombres.length ? lista(nombres) : null;
}

const limpio = (s: string | null | undefined) => (s?.trim() ? s.trim() : null);

export interface TextoHito { titulo: string; detalle: string | null }

/** Título y detalle de un hito (spec §8.2). Un hito sin `clase` (mock E2E viejo) se pinta como `otro`. */
export function textoHito(h: HitoLineaTiempoLogistica): TextoHito {
  const cx = h.contexto ?? {};
  const usuario = limpio(h.actorNombre);
  const mensajero = limpio(cx.mensajeroNombre);
  const organismo = limpio(cx.organismoNombre);
  const compania = limpio(cx.companiaNombre);
  const motivo = limpio(h.motivo);
  const generico: TextoHito = { titulo: rotuloEvento(h), detalle: motivo };
  switch (h.clase ?? 'otro') {
    case 'entrada':
      return {
        titulo: 'Entró a la logística',
        detalle: 'Trámite entregado o aprobado.',
      };
    case 'envio_ot': {
      if (cx.recogidaNumero == null) return generico;
      const h1 = hora(cx.recogidaEnviadaEn);
      const titulo = `En la recogida ${cx.recogidaNumero}${h1 ? ` (${h1})` : ''}${mensajero ? ` con ${mensajero}` : ''}`;
      return { titulo, detalle: limpio(cx.proveedorNombre) };
    }
    case 'no_estaba':
      if (!organismo) return generico;
      return {
        titulo: `No estaba en ${organismo}`,
        detalle: `${mensajero ? `Lo marcó ${mensajero}. ` : ''}Vuelve a «Pendientes» para la siguiente recogida.`,
      };
    case 'exclusion': {
      const partes = [motivo ? `Motivo: «${motivo}».` : null, usuario ? `Lo marcó ${usuario}.` : null].filter(Boolean);
      return {
        titulo: cx.exclusion === 'por_correo' ? 'Llega por correo a FLIT' : cx.exclusion === 'in_house' ? 'Lo gestiona el cliente' : rotuloEvento(h),
        detalle: partes.length ? partes.join(' ') : null,
      };
    }
    case 'recogida':
      if (!organismo) return generico;
      return { titulo: `Recogida en ${organismo}`, detalle: cx.recogidaNumero != null ? `OT de la recogida ${cx.recogidaNumero}. Escaneada.` : null };
    case 'lote':
      if (h.destino === 'flit') {
        return {
          titulo: mensajero ? `En camino a FLIT con ${mensajero}` : 'En camino a FLIT',
          detalle: compania ? `Lote de ${compania}: va a FLIT${motivo ? ` (${motivo})` : ''}.` : null,
        };
      }
      return compania ? { titulo: `Va directo a ${compania}`, detalle: null } : generico;
    case 'no_llego': {
      // «Lo marcó {usuario} al recibir lo de {mensajero}.» (§8.2). Un nombre en null (ya no está, o es de otro proveedor)
      // quita su parte sin dejar hueco: «Lo marcó Laura Demo.» · «Al recibir lo de Andrés Demo.» · sin ninguno, nada.
      const deMensajero = mensajero ? `al recibir lo de ${mensajero}` : null;
      const detalle = usuario
        ? `Lo marcó ${usuario}${deMensajero ? ` ${deMensajero}` : ''}.`
        : deMensajero ? `${deMensajero.charAt(0).toUpperCase()}${deMensajero.slice(1)}.` : null;
      return { titulo: 'No llegó a FLIT', detalle };
    }
    case 'tramo': {
      const transportadora = limpio(cx.transportadora);
      const guia = limpio(cx.guia);
      if (cx.medio === 'correo_externo') {
        return { titulo: 'Llega por correo a FLIT', detalle: organismo ? `${organismo} está fuera de ruta.` : null };
      }
      if (cx.medio === 'paqueteria') {
        const envio = [transportadora, guia ? `guía ${guia}` : null].filter(Boolean).join(' · ');
        return { titulo: 'Salió de FLIT por paquetería', detalle: `${envio ? `${envio}. ` : ''}Queda en tránsito hasta confirmar la entrega.` };
      }
      return generico;
    }
    case 'recepcion': {
      if (cx.medio === 'correo_externo' || cx.medio === 'paqueteria') {
        const transportadora = limpio(cx.transportadora);
        const guia = limpio(cx.guia);
        const envio = transportadora ? `Llegó en el envío de ${transportadora}${guia ? ` (guía ${guia})` : ''}.` : null;
        return { titulo: 'Recibido en FLIT por correo', detalle: [envio, usuario ? `Lo confirmó ${usuario}.` : null].filter(Boolean).join(' ') || null };
      }
      return { titulo: 'Recibido en FLIT', detalle: usuario ? `Lo confirmó ${usuario} con su sesión.` : null };
    }
    case 'entrega':
      return {
        titulo: compania ? `Entregado a ${compania}` : 'Entregado',
        // El acta no tiene número visible (se rotula por compañía, como hoy): «Acta firmada.».
        detalle: cx.medio === 'paqueteria'
          ? `La transportadora entregó.${usuario ? ` Lo confirmó ${usuario} con su sesión.` : ''}`
          : cx.actaId ? 'Acta firmada.' : null,
      };
    case 'cierre_historico':
      return {
        titulo: 'Cierre histórico',
        detalle: 'Salió de los pendientes en la depuración inicial de la logística: el trámite se aprobó antes de la fecha de corte y no tiene recorrido en FLITO.',
      };
    case 'cierre_historico_revertido': {
      const partes = [motivo ? `Motivo: «${motivo}».` : null, usuario ? `Lo reabrió ${usuario}.` : null].filter(Boolean);
      return { titulo: rotuloEvento(h), detalle: partes.length ? partes.join(' ') : null };
    }
    // Épica #15055 (B2): del trámite, no de un documento; llegan con `documentos: []` y no llevan chip.
    case 'agregado_a_cuenta':
      return { titulo: 'Agregado a la cuenta de logística', detalle: usuario ? `Lo agregó ${usuario}.` : null };
    case 'quitado_de_cuenta':
      return { titulo: 'Quitado de la cuenta de logística', detalle: usuario ? `Lo quitó ${usuario}.` : null };
    default:
      return generico;
  }
}
