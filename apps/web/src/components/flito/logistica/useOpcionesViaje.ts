// Épica #15055, B3 (ADR-0065): los motivos activos de viaje adicional y los proveedores activos, para registrar un viaje
// (`ModalRegistrarViaje`) o varios por placa (`ViajesMasivo`). Se piden al abrir; `releer` las actualiza sin borrar lo que
// ya se ve, cuando el servidor dice que el motivo o el proveedor elegido ya no está disponible.
import { useCallback, useEffect, useState } from 'react';
import type { OpcionesViajeDto } from '@operaciones/shared-types';
import { api } from '../../../lib/api';
import { RUTA_OPCIONES_VIAJE, errorDeOpciones, type ErrorCarga } from '../../../lib/viajesLogistica';

export function useOpcionesViaje() {
  const [opciones, setOpciones] = useState<OpcionesViajeDto | null>(null);
  const [error, setError] = useState<ErrorCarga | null>(null);
  const [vuelta, setVuelta] = useState(0);

  useEffect(() => {
    let vivo = true;
    setError(null);
    api.get<OpcionesViajeDto>(RUTA_OPCIONES_VIAJE)
      .then((r) => { if (vivo) setOpciones(r); })
      .catch((e: unknown) => { if (vivo) setError(errorDeOpciones(e)); });
    return () => { vivo = false; };
  }, [vuelta]);

  const releer = useCallback(() => setVuelta((n) => n + 1), []);
  /** El error solo cuenta si no hay nada que mostrar: un refresco fallido deja las opciones que había. */
  return { opciones, error: opciones ? null : error, releer };
}
