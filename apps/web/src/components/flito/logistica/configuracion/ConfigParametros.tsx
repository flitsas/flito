// «Configuración › Parámetros y festivos» (Épica #15021, bloque 5; spec §6.3). Son los tres bloques del acordeón que
// salió de «Hoy», tal cual: `ParametrosRecogida`, `OrganismosEnRuta` y `FestivosLogistica`. Edita quien tiene
// `logistica.recogida.operar` sin enlace (lo que pedía el acordeón); el coordinador los ve en solo lectura, sin
// interruptores ni botones de editar.
import { useCallback } from 'react';
import { useAuth } from '../../../../lib/auth';
import { fechaHoyColombia } from '../../../../lib/dateColombia';
import { toastError } from '../../../flit/ToastFlito';
import { FlitCard } from '../../../flit/flitPageKit';
import FestivosLogistica from '../hoy/FestivosLogistica';
import OrganismosEnRuta from '../hoy/OrganismosEnRuta';
import ParametrosRecogida from '../hoy/ParametrosRecogida';
import { SIN_PERMISO } from '../hoy/textosHoy';

export default function ConfigParametros({ puedeEditar }: { puedeEditar: boolean }) {
  const { refrescarSesion } = useAuth();
  const sinPermiso = useCallback(() => {
    toastError(SIN_PERMISO, undefined, { id: 'recogida-sin-permiso' });
    void refrescarSesion();
  }, [refrescarSesion]);

  return (
    <FlitCard>
      <div className="space-y-8">
        <ParametrosRecogida puedeEditar={puedeEditar} onSinPermiso={sinPermiso} onGuardado={() => undefined} />
        <OrganismosEnRuta puedeEditar={puedeEditar} onSinPermiso={sinPermiso} onCambio={() => undefined} />
        <FestivosLogistica anioActual={Number(fechaHoyColombia().slice(0, 4))} puedeEditar={puedeEditar} onSinPermiso={sinPermiso}
          onCambio={() => undefined} />
      </div>
    </FlitCard>
  );
}
