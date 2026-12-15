// SOLO MAQUETA (B3, ADR-0065) — la consola de Logística con «Cuenta» partida en dos vistas: «Muro de la cuenta» y «Mes del
// proveedor» (la misma forma de «Entregas»: un segmentado y una sub-ruta). Financiera solo ve el mes: sin tira ni segmentado.
import { useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import PageHeaderCard from '@/components/flit/PageHeaderCard';
import Pestanas from '@/components/flit/Pestanas';
import FiltroSegmentado from '@/components/flit/FiltroSegmentado';
import MenuConfiguracion from '@/components/flito/logistica/configuracion/MenuConfiguracion';
import { CabeceraSubvista } from '@/components/flito/logistica/etapas/piezasEtapas';
import { CabeceraEtapa } from '@/components/flito/logistica/piezasTramos';
import { FINANCIERA, RUTA, VISTA, es } from './mocks';
import DetalleConViajes from './ListaViajes';
import Masivo from './Masivo';
import Mes from './Mes';
import ModalRegistrar from './ModalRegistrar';
import Motivos from './Motivos';
import Muro from './Muro';

const ETAPAS = [['hoy', 'Hoy'], ['en-camino', 'En camino'], ['en-flit', 'En FLIT'], ['entregas', 'Entregas'], ['historial', 'Historial'], ['cuenta', 'Cuenta']];
const CONFIG = [
  { id: 'motivos', nombre: 'Motivos de viaje', detalle: 'Por qué un documento pasa por FLIT y por qué se cobra otro viaje.', icono: 'lista' as const, visible: () => true },
  { id: 'viajes-adicionales', nombre: 'Viajes adicionales', detalle: 'Registrar el mismo viaje extra en varias placas, con su valor.', icono: 'ruta' as const, visible: () => true },
];

function Cuenta({ onRegistrar }: { onRegistrar: () => void }) {
  const navigate = useNavigate();
  const enMes = useLocation().pathname.endsWith('/mes');
  return (
    <div className="space-y-4">
      {FINANCIERA
        ? <CabeceraEtapa titulo="Mes del proveedor" linea="Elija el mes y el proveedor. Es solo de consulta." />
        : <CabeceraEtapa titulo="Cuenta" linea="Qué trámites entran a la cuenta y cuánto se cobró por los viajes adicionales." />}
      {!FINANCIERA && (
        <FiltroSegmentado ariaLabel="Qué ver de la cuenta" valor={enMes ? 'mes' : 'muro'} onCambio={(v) => navigate(v === 'mes' ? `${RUTA}/cuenta/mes` : `${RUTA}/cuenta`)}
          opciones={[{ valor: 'muro', etiqueta: 'Muro de la cuenta' }, { valor: 'mes', etiqueta: 'Mes del proveedor' }]} />
      )}
      {enMes || FINANCIERA ? <Mes /> : <Muro onRegistrar={onRegistrar} />}
    </div>
  );
}

function Config({ id, children }: { id: string; children: React.ReactNode }) {
  const c = CONFIG.find((x) => x.id === id)!;
  return (
    <div className="space-y-4">
      <CabeceraSubvista volver={{ texto: 'Volver a Hoy', ruta: `${RUTA}/hoy` }} antetitulo="Configuración" titulo={c.nombre}
        linea={id === 'motivos' ? 'Por qué un documento pasa por FLIT y por qué se cobra un viaje adicional. Se ofrecen en el orden de esta lista.' : c.detalle} />
      {children}
    </div>
  );
}

export default function Consola() {
  const navigate = useNavigate();
  const [registrar, setRegistrar] = useState(es('modal'));
  const [detalle, setDetalle] = useState(es('lista') || es('modal'));
  return (
    <div className="space-y-4">
      <PageHeaderCard title="Logística" icono="flito-logistica" miga={[]}
        subtitle={FINANCIERA ? 'Lo cobrado a clientes por viajes adicionales de logística.'
          : 'Trámites entregados y aprobados a la espera de su licencia de tránsito: de la recogida en el organismo a la entrega firmada.'}
        actions={FINANCIERA ? undefined : <MenuConfiguracion entradas={CONFIG} onElegir={(id) => navigate(`${RUTA}/configuracion/${id}`)} />} />
      {!FINANCIERA && <Pestanas etiqueta="Etapas de Logística" pestanas={ETAPAS.map(([id, etiqueta]) => ({ id, etiqueta, to: `${RUTA}/${id}`, end: id !== 'cuenta' }))} />}
      <Routes>
        <Route path={`${RUTA}/cuenta/*`} element={<Cuenta onRegistrar={() => setRegistrar(true)} />} />
        <Route path={`${RUTA}/configuracion/motivos`} element={<Config id="motivos"><Motivos /></Config>} />
        <Route path={`${RUTA}/configuracion/viajes-adicionales`} element={<Config id="viajes-adicionales"><Masivo /></Config>} />
        <Route path={`${RUTA}/historial`} element={<CabeceraEtapa titulo="Historial" linea="Busque una placa para ver todo lo que pasó con sus documentos." />} />
        {['hoy', 'en-camino', 'en-flit', 'entregas'].map((e) => (
          <Route key={e} path={`${RUTA}/${e}`} element={<CabeceraEtapa titulo="Sin cambios en B3" linea="Esta etapa no hace parte de la maqueta." />} />
        ))}
        <Route path="*" element={<Navigate to={`${RUTA}/cuenta`} replace />} />
      </Routes>
      {detalle && <DetalleConViajes onRegistrar={() => setRegistrar(true)} onCerrar={() => setDetalle(false)} />}
      {registrar && <ModalRegistrar key={VISTA} onCerrar={() => setRegistrar(false)} />}
    </div>
  );
}
