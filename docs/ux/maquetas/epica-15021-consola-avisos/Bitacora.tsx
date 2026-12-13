// SOLO MAQUETA (Épica #15021, B5U): bitácora personal de avisos (propuesta para `components/flit/BitacoraAvisos.tsx`).
// Panel lateral del kit (FlitModal `lateral`), sin ruta ni PageSlug. Vistos y no vistos de los últimos 90 días,
// 50 por página (`GET /api/flito/avisos/historial?antes=<cursor>`), agrupados por día, con «Ver más».
import { useState } from 'react';
import FlitModal from '@/components/flit/FlitModal';
import { claseBoton } from '@/components/flit/GradientButton';
import { ErrorVista, Vacio } from '@/components/flit/Cargador';
import { Icono } from '@/components/flit/kit/Icono';
import { FilaAviso } from './Campana';
import { AVISOS, ES_MENSAJERO, VISTA, type AvisoMock } from './mocks';

type Fase = 'cargando' | 'error' | 'listo';

export default function Bitacora({ onCerrar, onIr }: { onCerrar: () => void; onIr: (a: AvisoMock) => void }) {
  const [fase, setFase] = useState<Fase>(VISTA === 'bitacora-cargando' ? 'cargando' : VISTA === 'bitacora-error' ? 'error' : 'listo');
  const [avisos, setAvisos] = useState<AvisoMock[]>(VISTA === 'bitacora-vacia' ? [] : AVISOS);
  const [hayMas, setHayMas] = useState(VISTA !== 'bitacora-fin' && !ES_MENSAJERO);
  const [cargandoMas, setCargandoMas] = useState(false);

  const dias = [...new Set(avisos.map((a) => a.dia))];
  const marcar = (a: AvisoMock) => setAvisos((prev) => prev.map((x) => (x.id === a.id ? { ...x, visto: true } : x)));
  const verMas = () => { setCargandoMas(true); window.setTimeout(() => { setCargandoMas(false); setHayMas(false); }, 900); };

  return (
    <FlitModal lateral title="Avisos" antetitulo="Últimos 90 días" onClose={onCerrar}>
      {fase === 'cargando' && (
        <div role="status" aria-busy="true" aria-label="Cargando sus avisos…" className="space-y-5">
          {[0, 1].map((g) => (
            <div key={g} className="space-y-3" aria-hidden="true">
              <span className="kit-esqueleto block h-3 w-24" />
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex items-start gap-3">
                  <span className="kit-esqueleto h-9 w-9 shrink-0 rounded-full!" />
                  <span className="flex flex-1 flex-col gap-1.5">
                    <span className="kit-esqueleto h-3 w-4/5" />
                    <span className="kit-esqueleto h-2.5 w-3/5 opacity-60" />
                  </span>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {fase === 'error' && (
        <ErrorVista texto="No pudimos cargar sus avisos. Revise la conexión e intente de nuevo."
          onReintentar={() => { setFase('cargando'); window.setTimeout(() => setFase('listo'), 900); }} />
      )}

      {fase === 'listo' && avisos.length === 0 && (
        <Vacio icono="campana" texto="No tiene avisos de los últimos 90 días."
          detalle={ES_MENSAJERO
            ? 'Aquí quedan los avisos de las paradas y entregas que le asignen.'
            : 'Aquí quedan los avisos de sus recogidas, llegadas a FLIT y entregas, vistos o no.'} />
      )}

      {fase === 'listo' && avisos.length > 0 && (
        <div className="space-y-5">
          <p className="m-0 text-sm text-[color:var(--color-text-secondary)]">
            Lo que le avisamos, visto o no. Toque un aviso para ir a su pantalla.
          </p>
          {dias.map((dia) => (
            <section key={dia} aria-labelledby={`dia-${dia.replace(/\s+/g, '-')}`}>
              <h3 id={`dia-${dia.replace(/\s+/g, '-')}`} className="m-0 mb-1 text-xs font-bold uppercase tracking-wide text-[color:var(--color-text-secondary)]">{dia}</h3>
              <ul className="menu-avisos m-0 list-none p-0">
                {avisos.filter((a) => a.dia === dia).map((a) => <FilaAviso key={a.id} a={a} onIr={onIr} onVisto={marcar} />)}
              </ul>
            </section>
          ))}
          <div className="border-t border-[color:var(--color-border)] pt-4 text-center">
            {hayMas ? (
              <button type="button" className={claseBoton('secondary', 'sm')} disabled={cargandoMas} aria-busy={cargandoMas || undefined} onClick={verMas}>
                {cargandoMas ? 'Cargando…' : 'Ver más'}
              </button>
            ) : (
              <p className="m-0 flex items-center justify-center gap-2 text-sm text-[color:var(--color-text-secondary)]">
                <Icono nombre="check" size={16} /> No hay más avisos de los últimos 90 días.
              </p>
            )}
          </div>
        </div>
      )}
    </FlitModal>
  );
}
