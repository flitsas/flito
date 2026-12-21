// Épica #15149 (UX slim §4) — Estados de una carpeta en la pestaña Archivos: cargando (esqueleto de ESTA estructura y aviso
// de lentitud a los 8 s), sin acceso a una subcarpeta, límite de búsquedas, vacía y sin resultados. Nunca el error crudo.
import { useEffect, useState, type ReactNode } from 'react';
import GradientButton from '../../flit/GradientButton';
import InlineAlert from '../../flit/InlineAlert';
import { FlitEmpty, flitBtnSecondarySm } from '../../flit/flitPageKit';

const secundario = { color: 'var(--color-text-secondary)' } as const;
const LENTO_MS = 8_000;

export function CargandoCarpeta({ nombre }: { nombre: string }) {
  const [lento, setLento] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setLento(true), LENTO_MS);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <div className="space-y-3">
      <div role="status" aria-busy="true" aria-label={`Cargando la carpeta ${nombre}`} data-kit="esqueleto" className="space-y-3">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => <div key={i} className={`kit-esqueleto h-11 w-full${i > 0 ? ' max-sm:hidden' : ''}`} />)}
        </div>
        <div className="kit-esqueleto h-10 w-full" />
        {[0, 1, 2, 3, 4].map((i) => <div key={i} className="kit-esqueleto h-7 w-full" />)}
      </div>
      {lento && <p className="m-0 text-xs" style={secundario}>La carpeta está tardando en responder. Sigue cargando…</p>}
    </div>
  );
}

/** Subcarpeta que el proveedor ya no deja abrir (movida, borrada o sin compartir). La conexión NO pasa a «Sin acceso». */
export function SinAccesoCarpeta({ nombre, proveedor, volverA, onVolver, onReintentar }: {
  nombre: string; proveedor: string; volverA: string; onVolver: () => void; onReintentar: () => void;
}) {
  return (
    <div data-testid="carpeta-sin-acceso">
      <InlineAlert tono="danger" titulo={`No puedes abrir «${nombre}».`}>
        <p className="m-0">
          Puede que la hayan movido, borrado o dejado de compartir con FLITO. Revisa la carpeta en {proveedor} o pide a la secretaría que la comparta de nuevo.
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className={`${flitBtnSecondarySm} min-h-9`} onClick={onVolver}>{volverA}</button>
          <button type="button" className={`${flitBtnSecondarySm} min-h-9`} onClick={onReintentar}>Reintentar</button>
        </div>
      </InlineAlert>
    </div>
  );
}

/** 429 del freno de búsqueda (60 por minuto): estado persistente con reintento, no un toast. */
export function LimiteCarpeta({ onReintentar }: { onReintentar: () => void }) {
  return (
    <InlineAlert tono="warn" titulo="Vas muy rápido."
      accion={<GradientButton variant="secondary" size="sm" onClick={onReintentar}>Reintentar</GradientButton>}>
      <p className="m-0">Espera un momento y vuelve a intentarlo: FLITO limita las búsquedas seguidas para no saturar el Drive.</p>
    </InlineAlert>
  );
}

export function VacioCarpeta({ accion }: { accion?: ReactNode }) {
  return (
    <FlitEmpty>
      <p className="font-semibold" style={{ color: 'var(--color-text-primary)' }}>Esta carpeta está vacía.</p>
      <p className="mt-1">Cuando la secretaría suba soportes, aparecen aquí.</p>
      {accion && <div className="mt-3 flex justify-center">{accion}</div>}
    </FlitEmpty>
  );
}

export function SinResultadosCarpeta({ texto, onQuitar }: { texto: string; onQuitar: () => void }) {
  return (
    <FlitEmpty>
      <p className="font-semibold" style={{ color: 'var(--color-text-primary)' }}>{texto}</p>
      <div className="mt-3 flex justify-center"><GradientButton variant="ghost" onClick={onQuitar}>Quitar filtros</GradientButton></div>
    </FlitEmpty>
  );
}
