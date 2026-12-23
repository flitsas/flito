// Bug #15217 — «Aplicar» desde la fila. Siempre como pago; adjuntar como documentación se hace en el detalle.
import { useRef, useState } from 'react';
import { CodigoErrorComprobante, type ComprobanteDetalleDto, type ComprobanteListaDto } from '@operaciones/shared-types';
import { aplicarComprobante, errorComprobante } from '../../../lib/comprobantes';
import { evaluarFila, textoErrorFila, toastAplicado, type Borrador } from '../../../lib/comprobantesResolucion';
import type { PonerBorrador } from './useBorradores';

export type FocoDetalle = 'valorTotal' | 'servicioTipo';
/** Con qué se abre el detalle cuando la fila no alcanza: el foco en lo que falta o la respuesta del API. */
export interface AperturaDetalle { foco?: FocoDetalle; error?: unknown }

export function useAplicarFila({ de, poner, onAplicado, onAbrir, onYaResuelto }: {
  de: (c: ComprobanteListaDto) => Borrador;
  poner: PonerBorrador;
  onAplicado: (c: ComprobanteListaDto, r: ComprobanteDetalleDto, toast: string) => void;
  onAbrir: (c: ComprobanteListaDto, a: AperturaDetalle) => void;
  onYaResuelto: (c: ComprobanteListaDto) => void;
}) {
  const [aplicando, setAplicando] = useState<ReadonlySet<string>>(new Set());
  const enCurso = useRef(new Set<string>());

  /** `true` = hace falta el motivo: la fila muestra el campo y le da el foco. */
  const aplicar = async (c: ComprobanteListaDto): Promise<boolean> => {
    const b = de(c);
    const ev = evaluarFila(c, b);
    if (!ev.elegido || !ev.aplicable || !b.concepto || enCurso.current.has(c.id)) return false;
    if (b.concepto === 'servicios_adicionales') { onAbrir(c, { foco: 'servicioTipo' }); return false; }
    if (!c.valor) { onAbrir(c, { foco: 'valorTotal' }); return false; }
    if (ev.faltaMotivo) { poner(c, { pideMotivo: true, error: '' }); return true; }
    const { tramiteId, idFlit } = ev.elegido;
    enCurso.current.add(c.id); setAplicando(new Set(enCurso.current));
    poner(c, { error: '' });
    try {
      const r = await aplicarComprobante(c.id, { tramiteId, concepto: b.concepto, esPago: true, ...(ev.causa && { motivo: b.motivo.trim() }) });
      onAplicado(c, r.comprobante, toastAplicado(r.comprobante, true, idFlit, b.concepto));
      return false;
    } catch (e) {
      const err = errorComprobante(e);
      switch (err?.codigo) {
        case CodigoErrorComprobante.MOTIVO_REQUERIDO: poner(c, { pideMotivo: true, causasApi: err.causas ?? ['cambia_dato'] }); return true;
        case CodigoErrorComprobante.VALOR_REQUERIDO: onAbrir(c, { foco: 'valorTotal' }); return false;
        case CodigoErrorComprobante.YA_RESUELTO: case CodigoErrorComprobante.NO_ENCONTRADO: onYaResuelto(c); return false;
        default:
      }
      if (err?.puedeAdjuntar) onAbrir(c, { error: e }); else poner(c, { error: textoErrorFila(e, idFlit) });
      return false;
    } finally {
      enCurso.current.delete(c.id); setAplicando(new Set(enCurso.current));
    }
  };
  return { aplicar, aplicando };
}
