// SOLO MAQUETA (Épica #15021, B5U): la consola de Logística por etapas (propuesta para `pages/FlitoLogistica.tsx` y
// `components/flito/logistica/consolaLogistica.tsx`). Cinco etapas en la URL (`/flito/logistica/<etapa>`, sin datos
// personales) y un menú «Configuración» en la cabecera. Las etapas «Hoy», «En camino» y «En FLIT» son de los bloques
// 1 y 3: aquí se ven resumidas, solo para fijar dónde queda cada cosa.
import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import PageHeaderCard from '@/components/flit/PageHeaderCard';
import Pestanas from '@/components/flit/Pestanas';
import InlineAlert from '@/components/flit/InlineAlert';
import { ES_COORDINADOR, ES_COMPANIA, ETAPAS, VISTA, configDelRol, etapasDelRol } from './mocks';
import { MenuConfiguracion, SubvistaConfig } from './Configuracion';
import { EtapaEnCamino, EtapaEnFlit, EtapaHoy, LtPendientes } from './EtapasOperacion';
import EtapaEntregas from './EtapaEntregas';
import EtapaHistorial from './EtapaHistorial';
import QueEstaViendo from './QueEstaViendo';

export default function Consola() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const perdida = VISTA === 'perdida';
  const visibles = etapasDelRol().filter((e) => !(perdida && e === 'entregas'));
  const etapas = ETAPAS.filter((e) => visibles.includes(e.id));
  const config = configDelRol();
  const enLt = pathname.endsWith('/hoy/licencias-pendientes');
  // En teléfono la tira se desliza: la etapa activa entra a la vista al montar y al cambiar de etapa (§16 de la spec).
  useEffect(() => {
    document.querySelector<HTMLElement>('nav[aria-label="Etapas de Logística"] [aria-current="page"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [pathname]);

  return (
    <div className="space-y-4">
      <QueEstaViendo />
      <PageHeaderCard
        title="Logística"
        icono="flito-logistica"
        miga={[]}
        subtitle={ES_COORDINADOR || ES_COMPANIA
          ? 'Trámites, licencias y actas de su operación: de la recogida en el organismo a la entrega firmada.'
          : 'Trámites aprobados a la espera de su licencia de tránsito: de la recogida en el organismo a la entrega firmada.'}
        actions={config.length > 0 ? <MenuConfiguracion opciones={config} onElegir={(id) => navigate(`/flito/logistica/configuracion/${id}`)} /> : undefined}
      />

      {etapas.length > 1 && (
        <Pestanas
          etiqueta="Etapas de Logística"
          pestanas={etapas.map((e) => ({
            id: e.id,
            etiqueta: e.nombre,
            // La bandeja de LT pendientes es una sub-vista de «Hoy»: la etapa sigue marcada.
            to: e.id === 'hoy' && enLt ? pathname : `/flito/logistica/${e.id}`,
          }))}
        />
      )}

      {perdida && (
        <InlineAlert tono="danger" titulo="Ya no tiene acceso a «Entregas».">
          <p className="m-0 mt-1">Se la quitamos de la barra. Vuelva a iniciar sesión si cree que es un error.</p>
        </InlineAlert>
      )}

      <Routes>
        <Route path="/flito/logistica/hoy" element={<EtapaHoy />} />
        <Route path="/flito/logistica/hoy/licencias-pendientes" element={<LtPendientes />} />
        <Route path="/flito/logistica/en-camino" element={<EtapaEnCamino />} />
        <Route path="/flito/logistica/en-flit" element={<EtapaEnFlit />} />
        <Route path="/flito/logistica/entregas" element={<EtapaEntregas />} />
        <Route path="/flito/logistica/historial" element={<EtapaHistorial />} />
        <Route path="/flito/logistica/configuracion/:id" element={<SubvistaConfig />} />
        <Route path="*" element={<Navigate to={`/flito/logistica/${visibles[0]}`} replace />} />
      </Routes>
    </div>
  );
}
