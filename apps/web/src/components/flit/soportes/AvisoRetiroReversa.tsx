// Delta de la reversa (Épica #14783): «Reversar» desde «Corregir el caso» (`DetalleSoat` / `DetalleImpuesto`) retira el
// comprobante vigente a evidencia. Este módulo trae, del estado de cambio, qué retiraría cada destino (`reversa[]`) y
// pinta la advertencia; el bloque de FLIT (solo impuesto) lo pone el detalle con `BloqueIrreversibleFlit`.
// No se rediseña la reversa: mismo «Estado destino», mismo formulario de motivo.

import { useEffect, useState } from 'react';
import { TipoSoporte, type RetiroAlReversar } from '@operaciones/shared-types';
import { soportesCambioApi } from '../../../lib/api';

/**
 * `reversa[]` del estado de cambio del SOAT o del impuesto, pedido al abrir «Reversar». Falla abierto a «sin aviso»:
 * si no carga, la reversa funciona como hoy (el servidor sigue retirando y exigiendo la confirmación que toque).
 */
export function useRetiroReversa(contexto: 'soat' | 'impuesto', id: string, activo: boolean): RetiroAlReversar[] | null {
  const [retiro, setRetiro] = useState<RetiroAlReversar[] | null>(null);
  useEffect(() => {
    if (!activo) return;
    let vigente = true;
    soportesCambioApi.estado(contexto, id)
      .then((e) => { if (vigente) setRetiro(e.reversa ?? []); })
      .catch(() => { if (vigente) setRetiro(null); });
    return () => { vigente = false; };
  }, [contexto, id, activo]);
  return activo ? retiro : null;
}

/** La fila del destino elegido, solo si la reversa a ese destino retira algo. */
export function retiroDelDestino(retiro: RetiroAlReversar[] | null, destino: string): RetiroAlReversar | null {
  const fila = retiro?.find((r) => r.destino === destino) ?? null;
  return fila && fila.soportes.length > 0 ? fila : null;
}

/** Copy exacto de la spec (tabla «Delta de la reversa»). */
export function textoAvisoReversa(contexto: 'soat' | 'impuesto', destinoLabel: string, fila: RetiroAlReversar): string {
  if (contexto === 'soat') {
    return `Al reversar a «${destinoLabel}», la factura vigente del SOAT deja de ser soporte y queda como evidencia en «Ver soporte».`;
  }
  const conCaja = fila.soportes.some((s) => s.tipo === TipoSoporte.RECIBO_CAJA_IMPUESTO);
  const conPago = fila.soportes.some((s) => s.tipo !== TipoSoporte.RECIBO_CAJA_IMPUESTO);
  return conCaja && conPago
    ? `Al reversar a «${destinoLabel}», el comprobante de pago y el recibo de caja vigentes dejan de ser soporte y quedan como evidencia en «Ver soporte».`
    : `Al reversar a «${destinoLabel}», el comprobante de pago vigente deja de ser soporte y queda como evidencia en «Ver soporte».`;
}

export default function AvisoRetiroReversa({ id, texto }: { id: string; texto: string | null }) {
  // `aria-live`: aparece al cambiar el destino. El contenedor existe siempre para que el anuncio se dispare.
  return (
    <div aria-live="polite">
      {texto && <p id={id} className="m-0 mt-2 text-sm" style={{ color: 'var(--color-text-primary)' }}>{texto}</p>}
    </div>
  );
}
