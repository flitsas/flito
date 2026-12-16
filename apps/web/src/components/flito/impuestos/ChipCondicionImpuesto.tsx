// Chip de la condición de envío del impuesto (Épica #14713, bloque 1; UX `docs/ux/epica-14713-no-aplica-verificar.md`
// §«Chip: tono, glifo y contraste»). Hermano de `ChipEstadoImpuesto`, mismo mecanismo (`registrarEstados` +
// `StatusChip` + `IconoEstado`): no es un patrón nuevo, son tres claves más del chip del kit. Tonos: «No aplica»
// es un cierre (neutro, mismo glifo que «Descartado»); «Verificar» y «Sin factura» bloquean hasta que algo cambie
// en FLIT (warn). Ninguno usa el azul, así que ninguno entra en los waivers de contraste.
//
// Por el ajuste del humano tras la maqueta, la condición se ve SOLO en Gestión de trámites (celda, detalle y
// resultado del lote): la cola de Impuestos nunca muestra un `pendiente` no habilitado.
import {
  CONDICION_IMPUESTO_LABEL, EstadoImpuesto, parsearCilindraje,
  type CondicionImpuesto, type MotivoCondicionImpuesto,
} from '@operaciones/shared-types';
import StatusChip, { type ChipTone } from '../../flit/StatusChip';
import { registrarEstados } from '../../flit/kit/tonos';
import { IconoEstado } from '../soat/ChipEstadoSoat';

export type CondicionNoHabilitada = Exclude<CondicionImpuesto, 'habilitado'>;

registrarEstados({
  'impuesto-no_aplica': { tono: 'neutro', glifo: 'menos' },
  'impuesto-verificar': { tono: 'warn', glifo: 'exclamacion' },
  'impuesto-sin_factura': { tono: 'warn', glifo: 'documento' },
});

/** `ChipTone` del kit por condición: el mismo en la celda (sin glifo) y en el detalle (con glifo). */
export const TONO_CONDICION: Record<CondicionNoHabilitada, ChipTone> = {
  no_aplica: 'neutral', verificar: 'warning', sin_factura: 'warning',
};

/** Datos mínimos del impuesto que deciden si se pinta la condición (fila de Gestión de trámites). */
interface ImpuestoConCondicion {
  estado: EstadoImpuesto; condicion: CondicionImpuesto; motivoCondicion: MotivoCondicionImpuesto | null; cilindraje: string | null;
}

/**
 * La condición solo decide algo con el impuesto en `pendiente` (UX «Cuándo se pinta la condición»): un impuesto ya
 * solicitado, con novedad o pagado se ve como hoy aunque la moto sea de 110 cc. Devuelve la condición a pintar o null.
 */
export function condicionVisible(imp: ImpuestoConCondicion | null | undefined): CondicionNoHabilitada | null {
  // Sin `condicion` (un API anterior al contrato, en pleno despliegue) se comporta como hoy: el servidor sigue
  // siendo quien excluye en el envío, así que mostrar «Solicitar» no envía nada que no deba.
  if (!imp || imp.estado !== EstadoImpuesto.PENDIENTE || !imp.condicion || imp.condicion === 'habilitado') return null;
  return imp.condicion;
}

/** «110 cc» junto al chip: solo en «No aplica» por moto y con un cilindraje que se lee como número. */
export function etiquetaCilindraje(imp: Pick<ImpuestoConCondicion, 'condicion' | 'motivoCondicion' | 'cilindraje'>): string | null {
  if (imp.condicion !== 'no_aplica' || imp.motivoCondicion !== 'bajo_cilindraje') return null;
  const cc = parsearCilindraje(imp.cilindraje);
  return cc === null ? null : `${cc.toLocaleString('es-CO')} cc`;
}

/** El valor crudo que trae FLIT, para «Verificar»: «sin dato», el número tal cual, o el texto entre comillas. */
function cilindrajeCrudo(cilindraje: string | null): string {
  const t = cilindraje?.trim() ?? '';
  if (!t) return 'sin dato';
  return /^\d+([.,]\d+)?$/.test(t) ? t : `“${t}”`;
}

/** Frase del detalle del trámite (maqueta, vista `detalle-tramite`). Impersonal, como los motivos de la fila. */
export function fraseDetalleCondicion(imp: Pick<ImpuestoConCondicion, 'condicion' | 'motivoCondicion' | 'cilindraje'>): string | null {
  switch (imp.condicion) {
    case 'no_aplica': {
      if (imp.motivoCondicion === 'servicio_publico') return 'No se solicita impuesto: vehículo de servicio público.';
      const cc = etiquetaCilindraje(imp);
      return `No se solicita impuesto: moto de 125 cc o menos${cc ? ` (cilindraje en FLIT: ${cc})` : ''}.`;
    }
    case 'verificar':
      return `No se solicita impuesto hasta corregir el cilindraje de la moto en FLIT (cilindraje en FLIT: ${cilindrajeCrudo(imp.cilindraje)}). La siguiente sincronización lo habilita.`;
    case 'sin_factura':
      return 'No se solicita impuesto: el trámite no tiene factura de venta en FLIT. La siguiente sincronización lo habilita cuando FLIT la tenga.';
    default:
      return null;
  }
}

/** Chip con glifo (detalle del trámite). En la celda de la bandeja va sin glifo, como sus vecinos. */
export default function ChipCondicionImpuesto({ condicion }: { condicion: CondicionNoHabilitada }) {
  return (
    <StatusChip tone={TONO_CONDICION[condicion]} icono={<IconoEstado clave={`impuesto-${condicion}`} />}>
      {CONDICION_IMPUESTO_LABEL[condicion]}
    </StatusChip>
  );
}
