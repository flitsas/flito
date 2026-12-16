// FLITO Logística — Mi ruta · piezas de las paradas (Épica #15021, bloque 2). Componen el kit (`components/flit/`) con las
// reglas del mensajero: texto de 16 px, una primaria por pantalla, trato de usted y «licencia» (nunca «LT»). El alto táctil
// es el del kit (44 px por debajo de `lg`, regla V9 de kit-responsive.css): aquí no se fija otro. El estado se dice con texto
// e ícono (`Estado`), no con chips de 13 px.

import { useEffect, useRef, type ReactNode } from 'react';
import { flitBtnPrimary, flitContorno } from '../../flit/flitPageKit';
import { iconoComo } from '../../flit/kit/iconoComo';
import { plural } from '../../../lib/recogidaHoy';

export const Check = iconoComo('check');
export const NubeSin = iconoComo('nube-sin');
export const Alerta = iconoComo('alerta');
export const Derecha = iconoComo('derecha');
export const Izquierda = iconoComo('izquierda');
export const Mas = iconoComo('mas');
export const Camara = iconoComo('rejilla');
export const Devolucion = iconoComo('devolucion');

/** Contorno del kit a la altura de control (`h-10`) y texto de 16 px. */
export const btnContorno = `flit-focus inline-flex h-10 items-center justify-center gap-2 rounded-full px-5 text-base font-semibold ${flitContorno}`;
/** Par «La recogí» / «No estaba»: menos relleno lateral para que no se parta a 375 px. */
export const btnMarca = `flit-focus inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 text-base font-semibold ${flitContorno}`;
/** Acción de ancho completo con texto largo: esquinas de tarjeta, texto a la izquierda. */
export const btnFila = `flit-focus flex w-full items-center gap-3 rounded-2xl px-4 py-2.5 text-left text-base font-semibold ${flitContorno}`;
export const btnPrimarioAncho = `${flitBtnPrimary} w-full text-base`;
const enlaceAtras = 'flit-focus -ml-2 inline-flex h-10 items-center gap-1 rounded-full px-3 text-base font-semibold text-[color:var(--color-text-secondary)] transition-colors hover:bg-[var(--kit-hover)]';

export const T_PRIMARIO = 'text-[color:var(--color-text-primary)]';
export const T_SECUNDARIO = 'text-[color:var(--color-text-secondary)]';
export const T_TITULO = 'text-[color:var(--color-heading)]';
export const T_ERROR = 'text-[color:var(--kit-rojo-texto)]';

export type TonoEstado = 'ok' | 'warn' | 'danger' | 'neutro' | 'info' | 'primario';
const COLOR: Record<TonoEstado, string> = {
  ok: 'text-[color:var(--kit-verde-texto)]', warn: 'text-[color:var(--kit-naranja-texto)]', danger: 'text-[color:var(--kit-rojo-texto)]',
  neutro: T_SECUNDARIO, info: 'text-[color:var(--color-action)]', primario: T_PRIMARIO,
};

/** Estado en texto de 16 px con su ícono: el color nunca va solo. */
export function Estado({ tono, icono, children }: { tono: TonoEstado; icono?: ReactNode; children: ReactNode }) {
  return <span className={`inline-flex items-center gap-1.5 text-base font-semibold ${COLOR[tono]}`}>{icono}{children}</span>;
}

/** Pie fijo de cada paso: el estado de la pantalla y su única primaria, siempre a mano con el pulgar. */
/** Pie con la acción principal de la subpantalla. Desde `lg` queda encima del dock flotante, como el de la firma y la entrega. */
export function PieFijo({ children }: { children: ReactNode }) {
  return (
    <div data-pie-fijo className="sticky bottom-3 z-10 space-y-2 rounded-xl border border-[color:var(--color-border)] bg-[var(--color-surface)] p-3 lg:bottom-24">
      {children}
    </div>
  );
}

export function BotonAtras({ texto, onClick, disabled }: { texto: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className={`${enlaceAtras} disabled:opacity-50`} onClick={onClick} disabled={disabled}>
      <Izquierda size={20} aria-hidden="true" />{texto}
    </button>
  );
}

/** `h2` de cada subpantalla: recibe el foco al entrar (sin anillo: no es un control) y la página sube al inicio. */
export function TituloPaso({ id, children, enfocar = true }: { id: string; children: ReactNode; enfocar?: boolean }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!enfocar) return;
    ref.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [enfocar]);
  return <h2 id={id} ref={ref} tabIndex={-1} className={`mx-0 mt-0 text-xl font-bold leading-snug outline-none ${T_TITULO}`}>{children}</h2>;
}

/** Aviso de señal (§4.8): sin señal, o con cambios por enviar y el botón para forzar el envío. */
export function AvisoSenal({ online, pendientes, enviando, onEnviar }: {
  online: boolean; pendientes: number; enviando: boolean; onEnviar: () => void;
}) {
  if (online && pendientes === 0) return null;
  return (
    <div role="status" className={`card flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-base ${online ? 'text-[color:var(--kit-naranja-texto)]' : T_SECUNDARIO}`}>
      <span className="inline-flex items-start gap-2">
        <NubeSin size={22} aria-hidden="true" className="mt-0.5 shrink-0" />
        <span>
          {online ? `${plural(pendientes, 'cambio', 'cambios')} por enviar.`
            : <><strong>Sin señal</strong>{pendientes > 0 ? ` · ${plural(pendientes, 'cambio por enviar', 'cambios por enviar')}. Se envían solos al recuperar la señal.` : '. Lo que marque se guarda en el celular.'}</>}
        </span>
      </span>
      {online && (
        <button type="button" className={btnContorno} disabled={enviando} aria-busy={enviando || undefined} onClick={onEnviar}>
          {enviando ? 'Enviando…' : 'Enviar ahora'}
        </button>
      )}
    </div>
  );
}

/** Una sola región anuncia la carga; el esqueleto de «Entregas» es solo visual (`anunciar = false`). */
export function EsqueletoParadas({ anunciar = true }: { anunciar?: boolean }) {
  return (
    <div {...(anunciar ? { role: 'status', 'aria-label': 'Cargando su ruta…' } : { 'aria-hidden': true })} className="flex flex-col gap-3">
      {[0, 1].map((k) => (
        <div key={k} data-kit="esqueleto" className="card p-4">
          <div className="kit-esqueleto h-5 w-2/3" />
          <div className="kit-esqueleto mt-3 h-4 w-1/2" />
          <div className="kit-esqueleto mt-3 h-4 w-1/3" />
        </div>
      ))}
    </div>
  );
}
