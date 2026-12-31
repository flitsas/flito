import { useCallback, useEffect, useState } from 'react';
import type { TicketOpcionesDto } from '@operaciones/shared-types';
import { soporteApi } from '../../../lib/soporteApi';

/** Sistemas, tipos, áreas y prioridades: una vez por pantalla. */
export function useOpciones(): { opciones: TicketOpcionesDto | null; fallo: boolean; reintentar: () => void } {
  const [opciones, setOpciones] = useState<TicketOpcionesDto | null>(null);
  const [fallo, setFallo] = useState(false);
  const [intento, setIntento] = useState(0);
  useEffect(() => {
    let vivo = true;
    setFallo(false);
    soporteApi.opciones().then((o) => { if (vivo) setOpciones(o); }).catch(() => { if (vivo) setFallo(true); });
    return () => { vivo = false; };
  }, [intento]);
  return { opciones, fallo, reintentar: useCallback(() => setIntento((n) => n + 1), []) };
}
