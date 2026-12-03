// FLITO — Administración › «Procesos automáticos» (Épica #14596, bloque 6, D7).
// Spec UX: `docs/ux/flito-procesos-automaticos.md`; maqueta aprobada `docs/ux/mockups/procesos-automaticos.html`.
// Diseño: `docs/diseno/epica-14596-b6-detector-solo-solicitados-slim.md` (D7.1, D7.2).
//
// Los dos procesos que FLITO corre solo cada día contra el RUNT, en dos tarjetas apiladas (detector arriba,
// vigencia abajo). Cada tarjeta tiene su GET y sus 4 estados: el error de una no tapa la otra. La página no tiene
// primaria, ni acciones en la cabecera, ni resumen de página; la cabecera es estática y se pinta de inmediato.
//
// Permisos (D7.2): leer = `procesos_automaticos.corridas.ver` o `…configurar`; editar = `…configurar` y que el
// servidor no la haya revocado (un 403 en un PUT/POST deja esa tarjeta en solo lectura). Sin la función de ver,
// cada tarjeta dice que su rol no puede consultarla (sin pedir el GET).

import {
  FUNCION_PROCESOS_AUTOMATICOS_CONFIGURAR, FUNCION_PROCESOS_AUTOMATICOS_VER,
} from '@operaciones/shared-types';
import PageHeaderCard from '../../components/flit/PageHeaderCard';
import DetectorAdquirido, { useDetectorAdquirido } from '../../components/flito/procesos-automaticos/DetectorAdquirido';
import VigenciaSoatSync, { useVigenciaSoat } from '../../components/flito/procesos-automaticos/VigenciaSoatSync';
import { useAuth } from '../../lib/auth';

const MIGA = [{ etiqueta: 'Administración' }];

export default function ProcesosAutomaticosPage() {
  const { hasFuncion } = useAuth();
  const configura = hasFuncion(FUNCION_PROCESOS_AUTOMATICOS_CONFIGURAR);
  const ve = configura || hasFuncion(FUNCION_PROCESOS_AUTOMATICOS_VER);

  const detector = useDetectorAdquirido(ve);
  const vigencia = useVigenciaSoat(ve);
  const d = detector.estado.fase === 'listo' ? detector.estado.dato : null;
  const v = vigencia.estado.fase === 'listo' ? vigencia.estado.dato : null;

  return (
    <div className="flex flex-col" data-testid="pagina-procesos-automaticos">
      <PageHeaderCard
        title="Procesos automáticos"
        icono="configuracion"
        miga={MIGA}
        subtitle="Lo que FLITO hace solo cada día en este ambiente: si está encendido, a qué hora corre y cómo terminó la última corrida."
      />
      {/* El espacio entre tarjetas es el del kit (`--kit-gap`, el mismo que deja la cabecera). */}
      <div className="flex flex-col" style={{ gap: 'var(--kit-gap)' }}>
        <DetectorAdquirido uso={detector} editable={configura && !detector.revocado}
          otro={v ? { encendido: v.encendido, hora: v.hora } : null} />
        <VigenciaSoatSync uso={vigencia} editable={configura && !vigencia.revocado}
          otro={d ? { encendido: d.encendido, hora: d.hora } : null} />
      </div>
    </div>
  );
}
