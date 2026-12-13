// Consola de Logística con la pestaña nueva «Hoy» (maqueta de la Épica #15021, bloque 1). Descartable: no es producto.
// Misma cabecera y misma barra que `pages/FlitoLogistica.tsx`. `?consola=etapas` pinta la barra del bloque 5
// («Hoy · En camino · En FLIT · Entregas · Historial»): el contenido de «Hoy» es idéntico en las dos.
import { useState } from 'react';
import PageHeaderCard from '@/components/flit/PageHeaderCard';
import Pestanas from '@/components/flit/Pestanas';
import { FlitEmpty } from '@/components/flit/flitPageKit';
import HoyOperaciones from './HoyOperaciones';
import QueEstaViendo from './QueEstaViendo';
import { CONSOLA, ROL } from './mocks';

interface Tab { id: string; label: string; badge?: number }

// Bloque 1: «Hoy» delante de las pestañas que ya existen (conteos ficticios).
const ACTUAL_OPERACIONES: Tab[] = [
  { id: 'hoy', label: 'Hoy' },
  { id: 'tramites', label: 'Trámites', badge: 1204 },
  { id: 'viajes-cliente', label: 'Viajes', badge: 12 },
  { id: 'entregas', label: 'Entregas' },
  { id: 'actas', label: 'Actas', badge: 3 },
  { id: 'viajes', label: 'Viajes adicionales' },
  { id: 'pendientes', label: 'LT pendientes', badge: 2 },
  { id: 'motivos-llegada', label: 'Motivos de llegada' },
];
const ACTUAL_LIDER: Tab[] = [
  { id: 'hoy', label: 'Hoy' },
  { id: 'tramites', label: 'Trámites', badge: 311 },
  { id: 'entregas', label: 'Entregas' },
  { id: 'actas', label: 'Actas', badge: 1 },
];
// Bloque 5: consola por etapas.
const ETAPAS: Tab[] = [
  { id: 'hoy', label: 'Hoy' },
  { id: 'en-camino', label: 'En camino' },
  { id: 'en-flit', label: 'En FLIT' },
  { id: 'entregas', label: 'Entregas' },
  { id: 'historial', label: 'Historial' },
];

export default function Consola() {
  const esLider = ROL === 'lider';
  const tabs = CONSOLA === 'etapas' ? ETAPAS : esLider ? ACTUAL_LIDER : ACTUAL_OPERACIONES;
  const [tab, setTab] = useState('hoy');
  const verLtPendientes = CONSOLA === 'actual' && !esLider ? () => setTab('pendientes') : undefined;

  return (
    <div className="space-y-4">
      {tab === 'hoy' && <QueEstaViendo />}
      <PageHeaderCard
        title="Logística"
        icono="flito-logistica"
        miga={[]}
        subtitle={esLider
          ? 'Trámites, licencias y actas de su operación: de la recogida en el organismo a la entrega firmada.'
          : 'Trámites aprobados a la espera de su licencia de tránsito: de la recogida en el organismo a la entrega firmada.'}
      />
      <Pestanas
        etiqueta="Secciones de Logística"
        activa={tab}
        onElegir={setTab}
        pestanas={tabs.map((t) => ({
          id: t.id,
          nombre: t.badge != null ? `${t.label}, ${t.badge}` : undefined,
          etiqueta: (
            <>
              {t.label}
              {t.badge != null && (
                <span aria-hidden="true" className="acordeon__cuenta !h-6 !min-w-6 text-xs tabular-nums">{t.badge.toLocaleString('es-CO')}</span>
              )}
            </>
          ),
        }))}
      />
      {tab === 'hoy'
        ? (esLider ? (
          <FlitEmpty>
            <p className="m-0 font-semibold">Sin vista del líder.</p>
            <p className="m-0">Operaciones elige el mensajero al mandar cada recogida; el líder no confirma nada aquí.</p>
          </FlitEmpty>
        ) : <HoyOperaciones onVerLtPendientes={verLtPendientes} />)
        : (
          <FlitEmpty>
            <p className="m-0 font-semibold">Esta pestaña no cambia en el bloque 1.</p>
            <p className="m-0">La maqueta solo dibuja «Hoy».</p>
          </FlitEmpty>
        )}
    </div>
  );
}
