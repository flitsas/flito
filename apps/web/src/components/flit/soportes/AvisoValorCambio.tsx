// Aviso persistente del valor tras reemplazar liquidación/pago/recibo de caja de un impuesto (Épica #14783).
// El cambio ya se aplicó: el aviso no bloquea, solo pide revisar. Vive en el visor (`role="status"`), no en un toast.

import type { AvisoValorCambio as AvisoValor } from '@operaciones/shared-types';
import { pesos } from '../../../lib/pesos';

const contraparteTexto = (c: AvisoValor['contraparte']) => (c === 'liquidacion' ? 'la liquidación' : 'el pago');

/** Texto del aviso persistente; null cuando el valor quedó actualizado (solo toast). */
export function textoAvisoValor(a: AvisoValor): string | null {
  // Bug #14908: reemplazar la liquidación con otro valor se permite, pero el pago ya no la respalda.
  if (a.tipo === 'diferencia' && a.documento === 'liquidacion') {
    return `El valor de la nueva liquidación (${pesos(a.valorNuevo)}) no coincide con el del pago (${pesos(a.valorContraparte)}). Reemplaza también el pago por uno del valor liquidado.`;
  }
  if (a.tipo === 'valor_no_leido' && a.documento === 'liquidacion') {
    return 'No pudimos leer el valor de la nueva liquidación; revisa que coincida con el pago y, si no, reemplaza también el pago.';
  }
  if (a.tipo === 'diferencia') {
    return `El valor del documento nuevo (${pesos(a.valorNuevo)}) no coincide con ${contraparteTexto(a.contraparte)} (${pesos(a.valorContraparte)}). Revisa cuál es el correcto.`;
  }
  if (a.tipo === 'valor_no_leido') {
    return `No pudimos leer el valor del documento nuevo; revisa que coincida con ${contraparteTexto(a.contraparte)}.`;
  }
  return null;
}

/** Toast de éxito ampliado cuando el valor se actualizó: «…como evidencia; el valor quedó en $X.» */
export const toastConValor = (base: string, a?: AvisoValor) =>
  a?.tipo === 'actualizado' && a.valorNuevo !== null ? `${base.replace(/\.$/, '')}; el valor quedó en ${pesos(a.valorNuevo)}.` : base;

export default function AvisoValorCambio({ aviso }: { aviso: AvisoValor }) {
  const texto = textoAvisoValor(aviso);
  if (!texto) return null;
  return (
    <div role="status" data-aviso-valor={aviso.tipo} className="rounded-[9px] border p-3 text-sm"
      style={{ borderColor: 'var(--flit-warning)', background: 'var(--flit-warning-bg)', color: 'var(--flit-warning-ink)' }}>
      {texto}
    </div>
  );
}
