// FLITO Logística — Mi ruta · «Para recoger» (Épica #15021, bloque 2, §4.1). Una tarjeta por parada (OT): toda la tarjeta
// es el botón que la abre, salvo «Cierre sin enviar», que no tiene nada que hacer. Sin primaria en la lista.

import { forwardRef, type RefObject } from 'react';
import { horaBogota, plural } from '../../../lib/recogidaHoy';
import { estadoParada, type ParadaVista } from './paradas';
import { Alerta, Derecha, EsqueletoParadas, Estado, NubeSin, T_PRIMARIO, T_SECUNDARIO, T_TITULO } from './piezasRuta';

export const recogidaYHora = (p: ParadaVista) => `Recogida ${p.dto.recogida.numero} · ${horaBogota(p.dto.recogida.enviadaEn)}`;

function EstadoTarjeta({ p }: { p: ParadaVista }) {
  switch (estadoParada(p)) {
    case 'cierre_sin_enviar': return <Estado tono="neutro" icono={<NubeSin size={20} aria-hidden="true" />}>Cierre sin enviar</Estado>;
    case 'por_empezar': return <Estado tono="neutro">Por empezar · {plural(p.total, 'documento', 'documentos')}</Estado>;
    case 'en_curso': return <Estado tono="info">En curso · {p.marcados} de {p.total} marcados</Estado>;
    default: return <Estado tono="warn" icono={<Alerta size={20} aria-hidden="true" />}>Falta cerrarla · {p.total} de {p.total} marcados</Estado>;
  }
}

const TarjetaParada = forwardRef<HTMLButtonElement, { p: ParadaVista; conMensajero: boolean; onAbrir: () => void }>(
  function TarjetaParada({ p, conMensajero, onAbrir }, ref) {
    const sinEnviar = p.cierreSinEnviar;
    const cuerpo = (
      <>
        <span className="flex items-start justify-between gap-3">
          <span className={`text-lg font-semibold leading-snug ${T_PRIMARIO}`}>{p.dto.organismo.nombre}</span>
          {!sinEnviar && <Derecha size={22} aria-hidden="true" className="mt-0.5 shrink-0 text-[color:var(--color-text-tertiary)]" />}
        </span>
        <span className={`mt-0.5 block text-base ${T_SECUNDARIO}`}>
          {recogidaYHora(p)}{conMensajero ? ` · ${p.dto.mensajero.nombre}` : ''}
        </span>
        <span className="mt-2 block"><EstadoTarjeta p={p} /></span>
      </>
    );
    if (sinEnviar) {
      return (
        <article className="card p-4" aria-label={`${p.dto.organismo.nombre}, recogida ${p.dto.recogida.numero}: cierre sin enviar`}>
          {cuerpo}
          <p className={`mx-0 mt-1 text-base ${T_SECUNDARIO}`}>La cerró sin señal. Se envía sola al recuperarla.</p>
        </article>
      );
    }
    return (
      <button ref={ref} type="button" onClick={onAbrir} data-ot={p.dto.otId}
        className="card flit-focus block w-full p-4 text-left transition-colors hover:bg-[var(--kit-hover)]">
        {cuerpo}
      </button>
    );
  },
);

interface Props {
  paradas: ParadaVista[] | null;
  cargando: boolean;
  /** S9: quien opera ajenas ve el mensajero en la segunda línea. */
  conMensajero: boolean;
  onAbrir: (otId: string) => void;
  /** Al volver de una parada, el foco va a su tarjeta (§10). */
  refTarjeta: (otId: string) => (el: HTMLButtonElement | null) => void;
  refTitulo: RefObject<HTMLHeadingElement>;
}

export default function ListaParadas({ paradas, cargando, conMensajero, onAbrir, refTarjeta, refTitulo }: Props) {
  return (
    <section aria-labelledby="recoger-titulo" className="space-y-3">
      <h2 id="recoger-titulo" ref={refTitulo} tabIndex={-1} className={`mx-0 mt-0 text-xl font-bold outline-none ${T_TITULO}`}>
        Para recoger{paradas && !cargando ? ` · ${paradas.length}` : ''}
      </h2>
      {cargando || !paradas ? <EsqueletoParadas />
        : paradas.length === 0 ? (
          <p className={`card mx-0 mt-0 p-4 text-base ${T_SECUNDARIO}`}>No tiene paradas por recoger. Cuando Operaciones le mande una recogida, aparece aquí.</p>
        ) : (
          <ul className="space-y-3">
            {paradas.map((p) => (
              <li key={p.dto.otId}>
                <TarjetaParada p={p} conMensajero={conMensajero} onAbrir={() => onAbrir(p.dto.otId)} ref={refTarjeta(p.dto.otId)} />
              </li>
            ))}
          </ul>
        )}
    </section>
  );
}
