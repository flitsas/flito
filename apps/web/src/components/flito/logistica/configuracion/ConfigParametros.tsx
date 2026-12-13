// «Configuración › Parámetros y festivos» (Épica #15021, bloque 5; spec §6.3). Son los tres bloques del acordeón que
// salió de «Hoy», tal cual: `ParametrosRecogida`, `OrganismosEnRuta` y `FestivosLogistica`. Edita quien tiene
// `logistica.recogida.operar` sin enlace (lo que pedía el acordeón); el coordinador los ve en solo lectura, sin
// interruptores ni botones de editar.
import { useCallback, useEffect, useState } from 'react';
import { recogidaApi } from '../../../../lib/recogidaApi';
import { useAuth } from '../../../../lib/auth';
import { fechaHoyColombia } from '../../../../lib/dateColombia';
import { toastError } from '../../../flit/ToastFlito';
import { FlitCard } from '../../../flit/flitPageKit';
import FestivosLogistica from '../hoy/FestivosLogistica';
import OrganismosEnRuta from '../hoy/OrganismosEnRuta';
import ParametrosRecogida from '../hoy/ParametrosRecogida';
import { SIN_PERMISO } from '../hoy/textosHoy';

const cmpEs = (a: string, b: string) => a.localeCompare(b, 'es', { sensitivity: 'base' });

export default function ConfigParametros({ puedeEditar }: { puedeEditar: boolean }) {
  const { refrescarSesion } = useAuth();
  // Las sugerencias de «tipos con placa» salían de los documentos de «Hoy»: solo alimentan un datalist, así que se
  // piden solo a quien edita y, si fallan, el campo queda sin sugerencias (best-effort).
  const [tiposSugeridos, setTiposSugeridos] = useState<string[]>([]);
  useEffect(() => {
    if (!puedeEditar) return undefined;
    let vivo = true;
    recogidaApi.hoy()
      .then((d) => {
        if (!vivo) return;
        setTiposSugeridos([...new Set(d.documentos.map((x) => x.tipoTramite).filter((t): t is string => !!t))].sort(cmpEs));
      })
      .catch(() => { /* sin sugerencias */ });
    return () => { vivo = false; };
  }, [puedeEditar]);

  const sinPermiso = useCallback(() => {
    toastError(SIN_PERMISO, undefined, { id: 'recogida-sin-permiso' });
    void refrescarSesion();
  }, [refrescarSesion]);

  return (
    <FlitCard>
      <div className="space-y-8">
        <ParametrosRecogida puedeEditar={puedeEditar} tiposSugeridos={tiposSugeridos} onSinPermiso={sinPermiso} onGuardado={() => undefined} />
        <OrganismosEnRuta puedeEditar={puedeEditar} onSinPermiso={sinPermiso} onCambio={() => undefined} />
        <FestivosLogistica anioActual={Number(fechaHoyColombia().slice(0, 4))} puedeEditar={puedeEditar} onSinPermiso={sinPermiso}
          onCambio={() => undefined} />
      </div>
    </FlitCard>
  );
}
