// FLITO Logística — Mi ruta (mensajero). PWA de campo. Dos tareas:
//  1) RECOGER: en el organismo escanea el PDF417 del reverso de CADA LT (o la ingresa a mano) y el funcionario
//     firma UNA vez la recogida (HU #14111, components/flito/ruta/). «Mis recogidas» es una sub-vista.
//  2) ENTREGAR: lleva el viaje a la empresa y captura la firma del receptor (HU #14116: paso que sustituye
//     el panel, casillas de LT no entregadas, FlitModal de devolución). Recogida no se toca.
// Todo pasa por la cola offline (RN-06/CA-06): con señal va directo; sin señal se encola (CA-15).

import { useEffect, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { usePendingQueue } from '../lib/offlineQueue';
import { mensajeCargarEntregas } from '../lib/viajesCliente';
import { flitBtnDanger, flitBtnPrimary, flitBtnSecondary, flitBtnSecondaryStyle } from '../components/flit/flitPageKit';
import PageHeaderCard from '../components/flit/PageHeaderCard';
import StatusChip from '../components/flit/StatusChip';
import { iconoComo } from '../components/flit/kit/iconoComo';
import PanelRecogida from '../components/flito/ruta/PanelRecogida';
import MisRecogidas from '../components/flito/ruta/MisRecogidas';
import PasoEntrega, { DevolverViajeModal, type ActaEntrega } from '../components/flito/ruta/PasoEntrega';
import { LineaAvisos, TarjetaActivarAvisos } from '../components/flito/ruta/ActivarAvisos';
import { useActivarAvisos } from '../components/flito/ruta/useActivarAvisos';

interface RutaDocumento { id: string; placa: string | null; idFlit: string; numeroLt: string | null }
interface RutaEntrega extends ActaEntrega { contactoNombre: string | null; documentos: RutaDocumento[] }
interface MiRuta { entregas: RutaEntrega[] }

const ChevronRight = iconoComo('derecha');
const btn = `${flitBtnPrimary} min-h-12 w-full text-base`;

type CargaEntregas = 'cargando' | 'ok' | 'error' | 'error403';

export default function FlitoRuta() {
  const [ruta, setRuta] = useState<MiRuta | null>(null);
  const [carga, setCarga] = useState<CargaEntregas>('cargando');
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [paso, setPaso] = useState<RutaEntrega | null>(null);
  const [devolver, setDevolver] = useState<RutaEntrega | null>(null);
  const { count, online, flushing, flush } = usePendingQueue();
  const { hasFuncion, tipoEnlace } = useAuth();
  const avisos = useActivarAvisos(); // Épica #15021, bloque 5 (spec §12): «Activar avisos».
  const puedeConfirmar = hasFuncion('logistica.recogida.confirmar');
  const esProveedor = tipoEnlace === 'proveedor';
  // Doble cerradura (HU #14353, AC4): el proveedor no firma la llegada aunque le asignen la función.
  const puedeFirmarFlit = hasFuncion('logistica.actas.firmar_flit') && !esProveedor;
  // Sin `firmar_flit` el viaje a FLIT no se lista, salvo al mensajero de proveedor: lo lleva él y lo ve sin firma (H1).
  const entregasVisibles = (ruta?.entregas ?? []).filter((e) => e.destino !== 'flit' || puedeFirmarFlit || esProveedor);
  const [vista, setVista] = useState<'ruta' | 'recogidas'>('ruta');

  const cargar = () => {
    setCarga((prev) => (prev === 'ok' ? 'ok' : 'cargando'));
    setErrorCarga(null);
    api.get<MiRuta>('/flito/logistica/mi-ruta')
      .then((r) => { setRuta(r); setCarga('ok'); })
      .catch((e) => {
        const m = mensajeCargarEntregas(e);
        setRuta(null);
        setCarga(e instanceof ApiError && e.status === 403 ? 'error403' : 'error');
        setErrorCarga(m.texto);
      });
  };
  useEffect(cargar, []);
  useEffect(() => { if (online && count === 0) cargar(); }, [online, count]);

  const alListo = () => { setPaso(null); setDevolver(null); cargar(); };

  return (
    <div className="mx-auto max-w-md space-y-5 p-3 pb-24">
      <PageHeaderCard
        title="Mi ruta"
        icono="flito-ruta"
        miga={[]}
        subtitle="Escanea las LT en el organismo y entrégalas firmadas."
        actions={puedeConfirmar && vista === 'ruta' && !paso ? (
          <button type="button" onClick={() => setVista('recogidas')}
            className={`${flitBtnSecondary} min-h-11`} style={flitBtnSecondaryStyle}>
            Mis recogidas <ChevronRight size={16} aria-hidden="true" />
          </button>
        ) : undefined}
      />

      {(!online || count > 0) && (
        <div role="status" className="flex items-center justify-between gap-3 rounded-[9px] px-3 py-2 text-sm"
          style={{ background: 'var(--color-surface-elevated)', color: online ? 'var(--kit-naranja-texto)' : 'var(--color-text-secondary)', border: '1px solid var(--color-border)' }}>
          <span>{online ? '' : 'Sin conexión · '}{count > 0 ? `${count} cambio(s) sin sincronizar` : 'Trabajando offline'}</span>
          {count > 0 && online && (
            <button type="button" className="flit-focus min-h-11 rounded-full px-3 py-1 font-semibold underline transition-colors hover:bg-[var(--kit-hover)] disabled:opacity-50" disabled={flushing} onClick={flush}>
              {flushing ? 'Sincronizando…' : 'Reintentar'}
            </button>
          )}
        </div>
      )}

      {vista === 'ruta' && !paso && <TarjetaActivarAvisos avisos={avisos} />}

      {vista === 'recogidas' && !paso && <MisRecogidas puedeConfirmar={puedeConfirmar} onVolver={() => setVista('ruta')} onEscanear={() => setVista('ruta')} />}
      {/* Montado siempre: ir a «Mis recogidas» o al paso de entrega no pierde la lista de recogida. */}
      <div hidden={vista === 'recogidas' || !!paso}><PanelRecogida puedeConfirmar={puedeConfirmar} onVerRecogidas={() => setVista('recogidas')} /></div>

      {paso ? (
        <PasoEntrega acta={paso} onAtras={() => setPaso(null)} onListo={alListo} />
      ) : vista === 'ruta' ? (
        <section className="space-y-3" aria-labelledby="entregas-titulo">
          <h2 id="entregas-titulo" className="text-xl font-bold" style={{ color: 'var(--color-heading)' }}>
            Entregas{ruta ? ` (${entregasVisibles.length})` : ''}
          </h2>
          <BloqueEntregas
            carga={carga}
            error={errorCarga}
            entregas={entregasVisibles}
            onReintentar={cargar}
            onEntregar={setPaso}
            onDevolver={setDevolver}
            puedeFirmarFlit={puedeFirmarFlit}
          />
        </section>
      ) : null}

      {vista === 'ruta' && !paso && <LineaAvisos avisos={avisos} />}

      {devolver && (
        <DevolverViajeModal
          nombre={devolver.companiaNombre}
          actaId={devolver.actaId}
          trasladoId={esProveedor && devolver.destino === 'flit' ? devolver.trasladoId : undefined}
          onClose={() => setDevolver(null)}
          onListo={alListo}
        />
      )}
    </div>
  );
}

function BloqueEntregas({ carga, error, entregas, onReintentar, onEntregar, onDevolver, puedeFirmarFlit }: {
  carga: CargaEntregas;
  error: string | null;
  entregas: RutaEntrega[];
  onReintentar: () => void;
  onEntregar: (a: RutaEntrega) => void;
  onDevolver: (a: RutaEntrega) => void;
  puedeFirmarFlit: boolean;
}) {
  if (carga === 'cargando') {
    return (
      <div role="status" aria-label="Cargando entregas…" data-kit="esqueleto" className="card p-4">
        <div className="kit-esqueleto h-4 w-1/2" />
        <div className="kit-esqueleto mt-3 h-3 w-3/4" />
        <div className="kit-esqueleto mt-2 h-3 w-1/3" />
        <div className="mt-4 flex gap-2">
          <div className="kit-esqueleto h-12 flex-1 !rounded-full" />
          <div className="kit-esqueleto h-12 w-28 !rounded-full" />
        </div>
      </div>
    );
  }
  if (carga === 'error' || carga === 'error403') {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border px-3 py-3 text-sm" style={{ borderColor: 'var(--color-border)', color: 'var(--kit-rojo-texto)', background: 'var(--color-surface-elevated)' }}>
        <p className="flex-1">{error}</p>
        {carga === 'error' && (
          <button type="button" className={flitBtnSecondary} style={flitBtnSecondaryStyle} onClick={onReintentar}>Reintentar</button>
        )}
      </div>
    );
  }
  if (entregas.length === 0) {
    return (
      <p className="text-sm" style={{ color: 'var(--color-text-tertiary)' }}>
        No tienes viajes despachados para entregar. Cuando te despachen un viaje, aparece aquí.
      </p>
    );
  }
  return (
    <ul className="space-y-3">
      {entregas.map((acta) => (
        <li key={acta.actaId}>
          {acta.destino === 'flit' && !puedeFirmarFlit
            ? <TarjetaViajeAFlit acta={acta} onDevolver={() => onDevolver(acta)} />
            : <TarjetaEntrega acta={acta} onEntregar={() => onEntregar(acta)} onDevolver={() => onDevolver(acta)} />}
        </li>
      ))}
    </ul>
  );
}

function BotonDevolver({ onClick }: { onClick: () => void }) {
  return (
    <button type="button"
      className={`${flitBtnDanger} min-h-12`}
      onClick={onClick}>
      Devolver el viaje
    </button>
  );
}

/** H1 de HU #14353: el mensajero de proveedor lleva el viaje a FLIT, pero la llegada la firma Operaciones de FLITO. Sin primaria. */
function TarjetaViajeAFlit({ acta, onDevolver }: { acta: RutaEntrega; onDevolver: () => void }) {
  const placas = acta.documentos.map((d) => d.placa).filter(Boolean).join(', ');
  return (
    <article className="card p-4">
      <div className="flex items-start justify-between gap-2">
        <span className="font-semibold" style={{ color: 'var(--color-text-primary)' }}>{acta.companiaNombre ?? 'Empresa'}</span>
        <StatusChip tone="active"><span className="normal-case">A FLIT</span></StatusChip>
      </div>
      {placas && <div className="mt-1 text-sm tabular-nums" style={{ color: 'var(--color-text-secondary)' }}>{placas}</div>}
      <p className="mt-2 text-sm" style={{ color: 'var(--color-text-secondary)' }}>Lleva estas LT a FLIT. Allí firman la llegada.</p>
      <div className="mt-2 flex justify-end"><BotonDevolver onClick={onDevolver} /></div>
    </article>
  );
}

function TarjetaEntrega({ acta, onEntregar, onDevolver }: {
  acta: RutaEntrega;
  onEntregar: () => void;
  onDevolver: () => void;
}) {
  const placas = acta.documentos.map((d) => d.placa).filter(Boolean).join(', ');
  return (
    <article className="card p-4">
      <div className="font-semibold" style={{ color: 'var(--color-text-primary)' }}>{acta.companiaNombre ?? 'Empresa'}</div>
      {acta.direccionEntrega && <div className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>{acta.direccionEntrega}</div>}
      {placas && <div className="mt-1 text-sm tabular-nums" style={{ color: 'var(--color-text-secondary)' }}>{placas}</div>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={`${btn} flex-1`} onClick={onEntregar}>
          {acta.destino === 'flit' ? 'Firmar llegada' : 'Entregar'}
        </button>
        <BotonDevolver onClick={onDevolver} />
      </div>
    </article>
  );
}
