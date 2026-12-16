// Enlace de un movimiento de bolsa al trámite (Bug #15068, ítem 4-i).
//
// El detalle del trámite es una modal en memoria de la bandeja `flito-tramites` (ADR-0046): no tiene URL
// propia, y la placa o el id de FLIT no se ponen en la URL (AGENTS.md §14). Por eso el enlace lleva la
// referencia en el `state` del router —nunca en la dirección— y la bandeja la usa para buscar el trámite
// y abrir su detalle. Sin permiso sobre la bandeja, o sin `tramiteId`, se pinta texto plano.

import { Link } from 'react-router-dom';
import { useAuth } from '../../lib/auth';
import { hasPage } from '../../lib/permissions';

export interface AbrirTramiteState {
  abrirTramite: { tramiteId: string; buscar: string };
}

interface Props {
  tramiteId: string | null;
  idFlit: string | null;
  placa?: string | null;
  className?: string;
}

export default function EnlaceTramite({ tramiteId, idFlit, placa, className = '' }: Props) {
  const { user } = useAuth();
  const texto = placa ?? idFlit;
  if (!tramiteId) return <>{texto ?? '—'}</>;
  const rotulo = texto ?? 'Ver trámite';
  if (!hasPage(user, 'flito_tramites')) return <>{rotulo}</>;
  const state: AbrirTramiteState = { abrirTramite: { tramiteId, buscar: idFlit ?? placa ?? '' } };
  return (
    <Link to="/flito/tramites" state={state}
      className={`flit-focus rounded-sm font-semibold underline transition-colors hover:text-[color:var(--color-action)] ${className}`}
      style={{ color: 'var(--color-action)' }}
      aria-label={`Abrir el detalle del trámite ${rotulo}`}>
      {rotulo}
    </Link>
  );
}
