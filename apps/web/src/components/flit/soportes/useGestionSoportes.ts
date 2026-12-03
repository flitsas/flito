// Datos del modo gestión del visor (Épica #14783): estado de cambio (franja, vivo) y evidencia, cada uno con su carga.
// El estado falla CERRADO: si no carga, no hay franja ni botones (la tarjeta 1 sigue de consulta). La evidencia tiene
// su propio reintento: si falla, la tarjeta 1 no se ve afectada.

import { useEffect, useState } from 'react';
import type { ContextoCambioSoporte, EstadoCambioSoportes, EvidenciaSoporte } from '@operaciones/shared-types';
import { soportesCambioApi } from '../../../lib/api';

export interface GestionSoportes {
  contexto: ContextoCambioSoporte;
  /** Id opaco del trámite, SOAT o impuesto. */
  id: string;
  /** Placa para la franja («SOAT · ZZZ999», «FL-… · ZZZ999»). El estado de cambio no la trae. */
  placa?: string | null;
  /** Tras un cambio confirmado: el detalle de debajo (SOAT/impuesto) se refresca. */
  onCambio?: () => void;
}

export function useGestionSoportes(gestion: GestionSoportes | undefined, nonce: number) {
  const contexto = gestion?.contexto;
  const id = gestion?.id;
  const [estado, setEstado] = useState<EstadoCambioSoportes | null>(null);
  const [evidencia, setEvidencia] = useState<EvidenciaSoporte[] | null>(null);
  const [errorEvidencia, setErrorEvidencia] = useState(false);
  const [nonceEvidencia, setNonceEvidencia] = useState(0);

  useEffect(() => {
    if (!contexto || !id) return;
    let vigente = true;
    soportesCambioApi.estado(contexto, id)
      .then((e) => { if (vigente) setEstado(e); })
      .catch(() => { if (vigente) setEstado(null); });
    return () => { vigente = false; };
  }, [contexto, id, nonce]);

  useEffect(() => {
    if (!contexto || !id) return;
    let vigente = true;
    soportesCambioApi.evidencia(contexto, id)
      .then((l) => { if (vigente) { setEvidencia(Array.isArray(l) ? l : []); setErrorEvidencia(false); } })
      .catch(() => { if (vigente) setErrorEvidencia(true); });
    return () => { vigente = false; };
  }, [contexto, id, nonce, nonceEvidencia]);

  return {
    estado,
    evidencia,
    errorEvidencia,
    recargarEvidencia: () => setNonceEvidencia((n) => n + 1),
    reintentarEvidencia: () => { setErrorEvidencia(false); setEvidencia(null); setNonceEvidencia((n) => n + 1); },
  };
}
