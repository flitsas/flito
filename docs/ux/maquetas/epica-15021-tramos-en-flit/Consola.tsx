// Consola de Logística con las pestañas nuevas «En camino» y «En FLIT» (Épica #15021, B3U). DESCARTABLE: no es producto.
// Misma cabecera y misma barra que `pages/FlitoLogistica.tsx`. Las dos pestañas nuevas van justo después de «Hoy»
// (bloque 1), en el orden del recorrido, y sin conteo: piden sus datos al entrar, como «Entregas».
import { useState, type ReactNode } from 'react';
import PageHeaderCard from '@/components/flit/PageHeaderCard';
import Pestanas from '@/components/flit/Pestanas';
import StatusChip from '@/components/flit/StatusChip';
import { FlitCard, FlitEmpty, FlitTable, FlitTh, FlitTr } from '@/components/flit/flitPageKit';
import { toastOk } from '@/components/flit/ToastFlito';
import EtapaEnCamino from './EtapaEnCamino';
import EtapaEnFlit from './EtapaEnFlit';
import { ENTREGA_PROGRAMADA, ModalDespacharSesion, MotivosLlegada } from './Deltas';
import { QueEstaViendo } from './piezas';
import { ES_PROVEEDOR, VISTA, compania, mensajero } from './mocks';

interface Tab { id: string; label: string; badge?: number }

const OPERACIONES: Tab[] = [
  { id: 'hoy', label: 'Hoy' },
  { id: 'en-camino', label: 'En camino' },
  { id: 'en-flit', label: 'En FLIT' },
  { id: 'tramites', label: 'Trámites', badge: 1204 },
  { id: 'viajes-cliente', label: 'Viajes', badge: 12 },
  { id: 'entregas', label: 'Entregas' },
  { id: 'actas', label: 'Actas', badge: 3 },
  { id: 'viajes', label: 'Viajes adicionales' },
  { id: 'pendientes', label: 'LT pendientes', badge: 2 },
  { id: 'motivos-llegada', label: 'Motivos de llegada' },
];
// El coordinador del proveedor (mismas pestañas que en la maqueta aprobada del bloque 1, más las dos nuevas).
const PROVEEDOR: Tab[] = [
  { id: 'hoy', label: 'Hoy' },
  { id: 'en-camino', label: 'En camino' },
  { id: 'en-flit', label: 'En FLIT' },
  { id: 'tramites', label: 'Trámites', badge: 311 },
  { id: 'entregas', label: 'Entregas' },
  { id: 'actas', label: 'Actas', badge: 1 },
];

function tabInicial(): string {
  if (VISTA.startsWith('en-camino') || VISTA.startsWith('correo')) return 'en-camino';
  if (VISTA.startsWith('en-flit') || VISTA.startsWith('programar') || VISTA.startsWith('salida')) return 'en-flit';
  if (VISTA === 'despachar' || VISTA === 'actas') return 'actas';
  if (VISTA === 'motivos') return 'motivos-llegada';
  return 'en-camino';
}

/** Calco de `BotonFila` (`logistica/consolaLogistica.tsx`). */
function BotonFila({ children, aria, peligro, onClick }: { children: ReactNode; aria: string; peligro?: boolean; onClick?: () => void }) {
  return (
    <button type="button" aria-label={aria} onClick={onClick}
      className={`flit-focus rounded-full px-2.5 py-1 text-xs font-semibold transition-colors hover:bg-[var(--kit-hover)] ${peligro ? 'text-[color:var(--kit-naranja-texto)]' : 'text-[color:var(--color-action)]'}`}>
      {children}
    </button>
  );
}

/**
 * «Actas» (delta de `logistica/TabActas.tsx`): «Firmar y despachar» pasa a «Despachar» (con sesión) y «Firmar llegada»
 * deja de abrir un lienzo: lleva a «En camino», donde se recibe por mensajero.
 */
function Actas({ onDespachar, onRecibir }: { onDespachar: () => void; onRecibir: () => void }) {
  const sub = (t: string) => <div className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>{t}</div>;
  const programada = compania(ENTREGA_PROGRAMADA.compania).nombre;
  return (
    <FlitCard>
      <h2 className="mb-3 text-lg font-bold" style={{ color: 'var(--color-action)' }}>Actas</h2>
      <FlitTable label="Actas">
        <thead>
          <FlitTr>
            <FlitTh>Empresa</FlitTh><FlitTh>Licencias</FlitTh><FlitTh>Mensajero</FlitTh><FlitTh>Estado</FlitTh>
            {!ES_PROVEEDOR && <FlitTh>Receptor</FlitTh>}<FlitTh>Acciones</FlitTh>
          </FlitTr>
        </thead>
        <tbody>
          <FlitTr>
            <td className="px-4 py-2 text-sm">
              {programada}
              {sub(ES_PROVEEDOR ? 'Desde FLIT. Operaciones de FLITO la despacha cuando su mensajero pase por ella.' : 'Desde FLIT · entrega programada')}
            </td>
            <td className="px-4 py-2 text-sm tabular-nums">3</td>
            <td className="px-4 py-2 text-sm">{mensajero(ENTREGA_PROGRAMADA.mensajero).nombre}</td>
            <td className="px-4 py-2"><StatusChip tone="neutral">Generada</StatusChip></td>
            {!ES_PROVEEDOR && <td className="px-4 py-2 text-sm">—</td>}
            <td className="px-4 py-2">
              <div className="flex flex-wrap gap-1">
                <BotonFila aria={`Ver acta de ${programada}`}>Ver</BotonFila>
                {/* Sin «Devolver»: el contrato no trae cómo se anula una entrega programada (pregunta abierta). */}
                {!ES_PROVEEDOR && <BotonFila aria={`Despachar acta de ${programada}`} onClick={onDespachar}>Despachar</BotonFila>}
              </div>
            </td>
          </FlitTr>
          <FlitTr>
            <td className="px-4 py-2 text-sm">Concesionario Muestra S.A.{sub(ES_PROVEEDOR ? 'A FLIT. Operaciones de FLITO la recibe en «En camino».' : 'A FLIT')}</td>
            <td className="px-4 py-2 text-sm tabular-nums">2</td>
            <td className="px-4 py-2 text-sm">Carla Muestra</td>
            <td className="px-4 py-2"><StatusChip tone="warning">Despachada</StatusChip></td>
            {!ES_PROVEEDOR && <td className="px-4 py-2 text-sm">—</td>}
            <td className="px-4 py-2">
              <div className="flex flex-wrap gap-1">
                <BotonFila aria="Ver acta de Concesionario Muestra S.A.">Ver</BotonFila>
                {!ES_PROVEEDOR && <BotonFila aria="Recibir en «En camino» lo de Carla Muestra" onClick={onRecibir}>Recibir en «En camino»</BotonFila>}
              </div>
            </td>
          </FlitTr>
          <FlitTr>
            <td className="px-4 py-2 text-sm">Flota Demo S.A.S.</td>
            <td className="px-4 py-2 text-sm tabular-nums">4</td>
            <td className="px-4 py-2 text-sm">Carla Muestra</td>
            <td className="px-4 py-2"><StatusChip tone="success">Entregada</StatusChip></td>
            {!ES_PROVEEDOR && <td className="px-4 py-2 text-sm">Recepción Flota · 12 dic 4:10 p. m.</td>}
            <td className="px-4 py-2"><div className="flex flex-wrap gap-1"><BotonFila aria="Ver acta de Flota Demo S.A.S.">Ver</BotonFila></div></td>
          </FlitTr>
        </tbody>
      </FlitTable>
    </FlitCard>
  );
}

export default function Consola() {
  const tabs = ES_PROVEEDOR ? PROVEEDOR : OPERACIONES;
  const [tab, setTab] = useState(tabInicial);
  const [despachando, setDespachando] = useState(VISTA === 'despachar');
  const explicar = (VISTA === 'en-camino' || VISTA === 'en-flit') && !ES_PROVEEDOR;

  let cuerpo: ReactNode;
  if (tab === 'en-camino') cuerpo = <EtapaEnCamino />;
  else if (tab === 'en-flit') cuerpo = <EtapaEnFlit />;
  else if (tab === 'actas') cuerpo = <Actas onDespachar={() => setDespachando(true)} onRecibir={() => setTab('en-camino')} />;
  else if (tab === 'motivos-llegada') cuerpo = <MotivosLlegada />;
  else {
    cuerpo = (
      <FlitEmpty>
        <p className="m-0 font-semibold">Esta pestaña no cambia en B3U.</p>
        <p className="m-0">La maqueta dibuja «En camino», «En FLIT», «Actas» y «Motivos de llegada».</p>
      </FlitEmpty>
    );
  }

  return (
    <div className="space-y-4">
      {explicar && <QueEstaViendo />}
      <PageHeaderCard
        title="Logística"
        icono="flito-logistica"
        miga={[]}
        subtitle={ES_PROVEEDOR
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
      {cuerpo}
      {despachando && (
        <ModalDespacharSesion onCerrar={() => setDespachando(false)}
          onDespachado={(texto) => { setDespachando(false); toastOk(texto); }} />
      )}
    </div>
  );
}
