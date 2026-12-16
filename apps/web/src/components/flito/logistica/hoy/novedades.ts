// Épica #15021 (bloque 2, delta G5) — textos de «Novedades de la ruta» (spec UX §5.1 y §5.2). Puro: sin React ni API.
// Cada novedad dice qué pasó con lo que trae su `contexto`; si el contexto falta (flujo viejo o dato incompleto), la frase
// se queda con lo que hay, sin huecos ni «null».
import type { ChipTone } from '../../../flit/StatusChip';
import { formatoPlaca } from '../../../flit/Placa';
import type { NovedadRecogidaDto, TipoExclusionRecogida, TipoNovedadRecogida } from '@operaciones/shared-types';
import { fechaCorta } from '../../../../lib/recogidaHoy';
import { enFrase, nombreDocumento } from '../../../../lib/documentosRecogida';

export const ETIQUETA_NOVEDAD: Record<TipoNovedadRecogida, string> = {
  duplicado: 'Duplicado', recogido_excluido: 'Estaba excluido', extra_sin_tramite: 'Sin trámite', extra_reubicado: 'Cambió de OT',
};

export const TONO_NOVEDAD: Record<TipoNovedadRecogida, ChipTone> = {
  duplicado: 'danger', recogido_excluido: 'warning', extra_sin_tramite: 'warning', extra_reubicado: 'neutral',
};

/** Nombre de la exclusión como se ve en «Hoy» (acciones «Lo gestiona el cliente…» y «Llega por correo a FLIT…»). */
const NOMBRE_EXCLUSION: Record<TipoExclusionRecogida, string> = { in_house: 'Lo gestiona el cliente', por_correo: 'Llega por correo a FLIT' };

export const placaNovedad = (n: Pick<NovedadRecogidaDto, 'placa'>) => (n.placa ? formatoPlaca(n.placa) : 'sin placa');

/** «Duplicado de ZZC 290»: el objeto de los nombres accesibles de las acciones. */
export const objetoNovedad = (n: Pick<NovedadRecogidaDto, 'tipo' | 'placa'>) => `${ETIQUETA_NOVEDAD[n.tipo]} de ${placaNovedad(n)}`;

/** «el 11 dic.» o, sin fecha, «antes». */
const cuandoAntes = (fecha: string | null) => {
  const f = fecha ? fechaCorta(fecha) : '';
  return f ? `el ${f}` : 'antes';
};

/** Cierra la frase con punto sin repetir el de una abreviatura («el 11 dic.» no lleva otro). */
const conPunto = (frase: string) => (frase.endsWith('.') ? frase : `${frase}.`);

/** La columna «Qué pasó» (spec §5.1). */
export function quePaso(n: NovedadRecogidaDto): string {
  const c = n.contexto;
  switch (n.tipo) {
    case 'duplicado': {
      const ant = c?.tipo === 'recogida_anterior' ? c : null;
      const partes = [ant?.recogidaNumero != null ? `recogida ${ant.recogidaNumero}` : '', ant?.mensajeroNombre ?? ''].filter(Boolean);
      return `${conPunto(`Ya se había recogido ${cuandoAntes(ant?.fecha ?? null)}${partes.length ? ` (${partes.join(', ')})` : ''}`)} `
        + 'No entró a la OT: revise si es un papel repetido.';
    }
    case 'recogido_excluido': {
      if (c?.tipo !== 'exclusion_revertida') return 'Estaba excluido de la recogida. Como el mensajero la recogió, salió de ahí y va en su OT.';
      const fecha = fechaCorta(c.creadaEn);
      return `Estaba en «${NOMBRE_EXCLUSION[c.exclusion]}» (${[c.creadaPorNombre, fecha].filter(Boolean).join(', ')}). `
        + 'Como el mensajero la recogió, salió de ahí y va en su OT.';
    }
    case 'extra_sin_tramite':
      return 'No tiene un trámite aprobado. Quedó en «Licencias pendientes de trámite» para asignarle uno.';
    case 'extra_reubicado':
      return c?.tipo === 'ot_origen'
        ? `Estaba en la OT de ${c.mensajeroNombre} (recogida ${c.recogidaNumero}). ${n.mensajero.nombre} la recogió primero y pasó a su OT.`
        : `Estaba en la OT de otro mensajero. ${n.mensajero.nombre} la recogió primero y pasó a su OT.`;
    default:
      return '';
  }
}

/** El texto del diálogo «Resolver la novedad» (spec §5.2). */
export function preguntaDuplicado(n: NovedadRecogidaDto): string {
  const ant = n.contexto?.tipo === 'recogida_anterior' ? n.contexto : null;
  // El nombre viene del catálogo (B1a); sin tipo, como antes, la licencia. Sin artículo: el género del nombre no se sabe.
  const doc = n.tipoDocumento ? enFrase(nombreDocumento(n)) : 'licencia de tránsito';
  return `${conPunto(`${n.mensajero.nombre} registró en ${n.organismo.nombre} el documento «${doc}» que ya se había recogido ${cuandoAntes(ant?.fecha ?? null)}`)} `
    + '¿Qué pasó con ese papel?';
}
