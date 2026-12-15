// Épica #15055 B3 PR 2 — etapa «Cuenta»: muro + mes del proveedor, segmentados como «Entregas». Financiera solo ve
// el mes (`/cuenta` → `/cuenta/mes`). Un 403 del mes quita solo esa vista; el muro sigue.
import { useState } from 'react';
import { Navigate, useMatch, useNavigate } from 'react-router-dom';
import FiltroSegmentado from '../../../flit/FiltroSegmentado';
import { CabeceraEtapa } from '../piezasTramos';
import MuroCuenta from '../muro/MuroCuenta';
import { rutaEtapa, type CapacidadesLogistica } from '../etapas/etapasLogistica';
import MesProveedor from './MesProveedor';

type Vista = 'muro' | 'mes';

export default function EtapaCuenta({
  c, onVerViajes, onSinAccesoCuenta,
}: {
  c: CapacidadesLogistica;
  onVerViajes?: (tramiteId: string) => void;
  onSinAccesoCuenta: () => void;
}) {
  const navigate = useNavigate();
  const enMes = !!useMatch(`${rutaEtapa('cuenta')}/mes`);
  // 403 del mes con la página abierta: sale del segmentado; el muro sigue (UX §7).
  const [mesPerdido, setMesPerdido] = useState(false);
  const puedeMes = c.puedeVerMes && !mesPerdido;
  const soloMes = puedeMes && !c.puedeVerCuenta;
  const soloMuro = c.puedeVerCuenta && !puedeMes;
  const ambas = c.puedeVerCuenta && puedeMes;
  const vista: Vista = (enMes && puedeMes) || soloMes ? 'mes' : 'muro';

  if (!c.puedeVerCuenta && !puedeMes) return null;
  if (soloMes && !enMes) return <Navigate to={`${rutaEtapa('cuenta')}/mes`} replace />;
  if ((soloMuro || !puedeMes) && enMes) return <Navigate to={rutaEtapa('cuenta')} replace />;

  const irA = (v: Vista) => navigate(v === 'mes' ? `${rutaEtapa('cuenta')}/mes` : rutaEtapa('cuenta'));

  return (
    <div className="space-y-4">
      {soloMes ? (
        <CabeceraEtapa titulo="Mes del proveedor" linea="Elija el mes y el proveedor. Es solo de consulta." />
      ) : ambas ? (
        <CabeceraEtapa titulo="Cuenta" linea="Qué trámites entran a la cuenta y cuánto se cobró por los viajes adicionales." />
      ) : null}

      {ambas && (
        <FiltroSegmentado<Vista> ariaLabel="Qué ver en la cuenta" valor={vista} onCambio={irA}
          opciones={[
            { valor: 'muro', etiqueta: 'Muro de la cuenta' },
            { valor: 'mes', etiqueta: 'Mes del proveedor' },
          ]} />
      )}

      {vista === 'mes' && puedeMes ? (
        <MesProveedor
          onSinAcceso={() => {
            // Con muro, solo sale el mes; sin él, se pierde toda la etapa (Financiera).
            if (c.puedeVerCuenta) setMesPerdido(true);
            else onSinAccesoCuenta();
          }}
          sinCabecera={soloMes || ambas}
        />
      ) : (
        <MuroCuenta
          puedeOperar={c.puedeOperarRecogida}
          puedeVerViajes={c.puedeVerViajesMuro}
          puedeRegistrarViajes={c.puedeViajesAdicionales}
          onVerViajes={onVerViajes}
          onSinAcceso={onSinAccesoCuenta}
          sinCabecera={ambas}
        />
      )}
    </div>
  );
}
