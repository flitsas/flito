// Franja del visor en modo gestión (Épica #14783): primera línea del modal, responde «¿se puede corregir?». Si nada
// está en curso, la franja ES el aviso de página (`role="status"`, nunca toast). Sin estado cargado no se pinta.

import type { ContextoCambioSoporte, EstadoCambioSoportes } from '@operaciones/shared-types';
import StatusChip from '../StatusChip';
import { textoFranjaRegistro } from './copy-cambio-soporte';

const AVISO = 'rounded-[9px] border p-3 text-sm';
const ESTILO_AVISO = { borderColor: 'var(--color-border)', background: 'var(--color-surface-elevated)', color: 'var(--color-text-primary)' };

export default function FranjaCambioSoportes({ estado, contexto, placa, idFlit }: {
  estado: EstadoCambioSoportes;
  contexto: ContextoCambioSoporte;
  placa?: string | null;
  /** Identificador visible del trámite (contexto `tramite`). */
  idFlit?: string | null;
}) {
  if (contexto === 'tramite') {
    const nombre = [estado.tramite?.idFlit ?? idFlit, placa].filter(Boolean).join(' · ');
    // 2-dic-2026: `vivo` ya no significa «en curso»; el chip muestra el estado REAL del trámite (sin inventar uno).
    const chip = estado.tramite?.estado ?? null;
    return (
      <div className="flex flex-col gap-2" data-franja-soportes="">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          {chip && <StatusChip tone="neutral">{chip}</StatusChip>}
          {nombre && <strong style={{ color: 'var(--color-text-primary)' }}>{nombre}</strong>}
        </div>
        {estado.motivoNoVivo && (
          <div role="status" className={AVISO} style={ESTILO_AVISO}>Este trámite no admite cambios en sus soportes: solo se consultan.</div>
        )}
      </div>
    );
  }
  const registro = `${contexto === 'soat' ? 'SOAT' : 'Impuesto'}${placa ? ` · ${placa}` : ''}`;
  const { texto, aviso } = textoFranjaRegistro(estado, contexto);
  if (aviso) {
    return (
      <div role="status" className={`${AVISO} flex flex-wrap gap-x-3 gap-y-1`} style={ESTILO_AVISO} data-franja-soportes="">
        <strong>{registro}</strong><span>{texto}</span>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" data-franja-soportes="">
      <strong style={{ color: 'var(--color-text-primary)' }}>{registro}</strong>
      <span style={{ color: 'var(--color-text-secondary)' }}>{texto}</span>
    </div>
  );
}
