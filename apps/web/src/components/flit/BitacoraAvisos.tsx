// Panel lateral «Avisos», los últimos 90 días (Épica #15021, bloque 5; spec §10). Perezoso dentro de la campana: se
// abre poco. `GET /flito/avisos/historial` de 50 en 50 con el cursor opaco `siguiente`; lo ya cargado se queda si
// «Ver más» falla. Grupos por día en hora de Bogotá. Las filas son las mismas de la campana (§9.3): un aviso ya visto
// muestra «Visto». Cierra con X o Escape (`FlitModal`) y el foco vuelve a la campana.
import { useCallback, useEffect, useState, type RefObject } from 'react';
import type { AvisoUsuarioDto } from '@operaciones/shared-types';
import { avisosApi } from '../../lib/avisosApi';
import FlitModal from './FlitModal';
import { ErrorVista, Vacio } from './Cargador';
import { claseBoton } from './GradientButton';
import { Icono } from './kit/Icono';
import { FilaAviso } from './CampanaAvisos';
import { diaBogota, grupoDia } from './avisosTextos';

type Fase = 'cargando' | 'error' | 'listo';

function Esqueleto() {
  return (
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
  );
}

/** Avisos agrupados por día (Bogotá), en el orden en que llegan (del más reciente al más antiguo). */
function porDia(avisos: AvisoUsuarioDto[], ahora: Date): Array<{ clave: string; titulo: string; avisos: AvisoUsuarioDto[] }> {
  const grupos: Array<{ clave: string; titulo: string; avisos: AvisoUsuarioDto[] }> = [];
  for (const a of avisos) {
    const clave = diaBogota(new Date(a.creadoEn));
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && ultimo.clave === clave) ultimo.avisos.push(a);
    else grupos.push({ clave, titulo: grupoDia(a.creadoEn, ahora), avisos: [a] });
  }
  return grupos;
}

export default function BitacoraAvisos({ esMensajero, soloSoporte, restoreFocusRef, onCerrar, onIr, onVisto }: {
  esMensajero: boolean;
  /** Solo recibe avisos de tickets (Épica #15202). */
  soloSoporte: boolean;
  restoreFocusRef: RefObject<HTMLElement | null>;
  onCerrar: () => void;
  onIr: (a: AvisoUsuarioDto) => void;
  /** POST de la campana (baja su conteo); rechaza si falla, y la fila vuelve a «sin ver». */
  onVisto: (a: AvisoUsuarioDto) => Promise<void>;
}) {
  const [fase, setFase] = useState<Fase>('cargando');
  const [avisos, setAvisos] = useState<AvisoUsuarioDto[]>([]);
  const [siguiente, setSiguiente] = useState<string | null>(null);
  const [cargandoMas, setCargandoMas] = useState(false);
  const [errorMas, setErrorMas] = useState(false);
  const [intento, setIntento] = useState(0);
  const [ahora] = useState(() => new Date());

  useEffect(() => {
    let vivo = true;
    setFase('cargando');
    avisosApi.historial()
      .then((r) => {
        if (!vivo) return;
        setAvisos(Array.isArray(r?.avisos) ? r.avisos : []);
        setSiguiente(r?.siguiente ?? null);
        setFase('listo');
      })
      .catch(() => { if (vivo) setFase('error'); });
    return () => { vivo = false; };
  }, [intento]);

  const verMas = useCallback(() => {
    if (!siguiente) return;
    setCargandoMas(true);
    setErrorMas(false);
    avisosApi.historial(siguiente)
      .then((r) => {
        const nuevos = Array.isArray(r?.avisos) ? r.avisos : [];
        setAvisos((prev) => [...prev, ...nuevos.filter((n) => !prev.some((p) => p.id === n.id))]);
        setSiguiente(r?.siguiente ?? null);
      })
      .catch(() => setErrorMas(true))
      .finally(() => setCargandoMas(false));
  }, [siguiente]);

  const marcar = (a: AvisoUsuarioDto) => {
    const vistoEn = new Date().toISOString();
    setAvisos((prev) => prev.map((x) => (x.id === a.id ? { ...x, vistoEn } : x)));
    onVisto(a).catch(() => setAvisos((prev) => prev.map((x) => (x.id === a.id ? { ...x, vistoEn: null } : x))));
  };

  return (
    <FlitModal lateral title="Avisos" antetitulo="Últimos 90 días" onClose={onCerrar} restoreFocusRef={restoreFocusRef}>
      {fase === 'cargando' && <Esqueleto />}
      {fase === 'error' && (
        <ErrorVista texto="No pudimos cargar sus avisos. Revise la conexión e intente de nuevo." onReintentar={() => setIntento((n) => n + 1)} />
      )}
      {fase === 'listo' && avisos.length === 0 && (
        <Vacio icono="campana" texto="No tiene avisos de los últimos 90 días."
          detalle={soloSoporte ? 'Aquí quedan los avisos de tus tickets, vistos o no.' : esMensajero
            ? 'Aquí quedan los avisos de las paradas y entregas que le asignen.'
            : 'Aquí quedan los avisos de sus recogidas, llegadas a FLIT y entregas, vistos o no.'} />
      )}
      {fase === 'listo' && avisos.length > 0 && (
        <div className="space-y-5">
          <p className="mx-0 mt-0 text-sm text-[color:var(--color-text-secondary)]">Lo que le avisamos, visto o no. Toque un aviso para ir a su pantalla.</p>
          {porDia(avisos, ahora).map((g) => (
            <section key={g.clave} aria-labelledby={`avisos-dia-${g.clave}`}>
              <h3 id={`avisos-dia-${g.clave}`} className="m-0 mb-1 text-xs font-bold uppercase tracking-wide text-[color:var(--color-text-secondary)]">{g.titulo}</h3>
              <ul className="menu-avisos m-0 list-none p-0">
                {g.avisos.map((a) => <FilaAviso key={a.id} a={a} ahora={ahora} onIr={onIr} onVisto={marcar} />)}
              </ul>
            </section>
          ))}
          <div className="border-t border-[color:var(--color-border)] pt-4 text-center">
            {errorMas ? (
              <p role="alert" className="m-0 flex flex-wrap items-center justify-center gap-2 text-sm text-[color:var(--color-text-secondary)]">
                No pudimos cargar más avisos.
                <button type="button" className={claseBoton('secondary', 'sm')} onClick={verMas}>Reintentar</button>
              </p>
            ) : siguiente ? (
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
