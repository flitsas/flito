// Bug #15217 — «Placa y trámite» de un pendiente que se resuelve en la fila: se escribe la placa o el ID FLIT, se confirma una
// sugerencia o se elige entre varios trámites. Lo que la fila no sabe se pregunta por POST (la placa nunca va en la URL).
import { useEffect, type KeyboardEvent } from 'react';
import type { ComprobanteListaDto } from '@operaciones/shared-types';
import { buscarTramites } from '../../../lib/comprobantes';
import { claveBusqueda, limpiarLlave, textoErrorBuscar, type Borrador, type Evaluacion } from '../../../lib/comprobantesResolucion';
import { formatoPlaca } from '../../flit/Placa';
import { CAMPO_FILA, COLOR_SUGERIDO, SUGERIDO, SUAVE } from './estilosFila';
import type { PonerBorrador } from './useBorradores';

export default function CeldaPlacaTramite({ c, b, ev, poner, puedeBuscar, releer, onEnter, registrar }: {
  c: ComprobanteListaDto; b: Borrador; ev: Evaluacion; poner: PonerBorrador; puedeBuscar: boolean;
  /** `null` sin la función. */
  releer: { leyendo: boolean; nota: string; onReleer: () => void } | null;
  onEnter: () => void;
  registrar: (el: HTMLElement | null) => void;
}) {
  const { porBuscar } = ev;
  useEffect(() => {
    if (!porBuscar || !puedeBuscar) return undefined;
    // Última escritura gana: la respuesta solo entra si el borrador sigue pidiendo lo mismo.
    const guardar = (busqueda: Omit<NonNullable<Borrador['busqueda']>, 'clave'>) =>
      poner(c, (x) => (claveBusqueda(x) === porBuscar ? { busqueda: { clave: porBuscar, ...busqueda } } : {}));
    const t = setTimeout(() => {
      buscarTramites(b.q, b.concepto ?? undefined)
        .then((r) => guardar({ hallados: r.candidatos, parecidos: r.sugeridos ?? [], error: '' }))
        .catch((e) => guardar({ hallados: [], parecidos: [], error: textoErrorBuscar(e) }));
    }, 300);
    return () => clearTimeout(t);
  // `porBuscar` ya resume la placa y el concepto; `c` cambia de identidad al refrescar y no debe repetir la búsqueda.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [porBuscar, puedeBuscar]);

  const escribir = (q: string) => poner(c, { q, tramiteId: null, causasApi: [], error: '' });
  const alTeclear = (e: KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter') { e.preventDefault(); if (!e.repeat) onEnter(); } };
  const falloBuscar = b.busqueda?.error && b.busqueda.clave === claveBusqueda(b);
  const verReleer = releer && !ev.hay.length && !ev.sugeridas.length;

  return (
    <div className="space-y-1.5 text-left lg:w-[10rem] xl:w-[12.5rem]">
      <input type="text" ref={registrar} className={`${CAMPO_FILA} font-semibold`} aria-label={`Placa o ID FLIT de ${c.archivo.nombre}`} placeholder="Placa o ID FLIT"
        autoComplete="off" value={b.q} onChange={(e) => escribir(limpiarLlave(e.target.value))} onKeyDown={alTeclear} />
      {ev.hay.length === 1 && <span className="block text-xs" style={SUAVE}>{[ev.hay[0].idFlit, ev.hay[0].tipoTramite].filter(Boolean).join(' · ')}</span>}
      {ev.hay.length > 1 && (
        <select className={`${CAMPO_FILA} !px-2.5`} aria-label={`Trámite de ${c.archivo.nombre}`} value={ev.elegido ? ev.hay.indexOf(ev.elegido) : ''}
          onChange={(e) => poner(c, { tramiteId: ev.hay[Number(e.target.value || NaN)]?.tramiteId ?? null, causasApi: [], error: '' })}>
          <option value="">Elige el trámite…</option>
          {ev.hay.map((t, i) => <option key={t.tramiteId} value={i}>{[t.idFlit, t.tipoTramite].filter(Boolean).join(' · ')}</option>)}
        </select>
      )}
      {(ev.sugeridas.length > 0 || verReleer || releer?.nota || falloBuscar) && (
        <span className="flex flex-wrap items-center gap-1.5">
          {ev.sugeridas.map((p) => (
            <button key={p} type="button" className={SUGERIDO} style={COLOR_SUGERIDO} onClick={() => escribir(limpiarLlave(p))}>
              {ev.sugeridas.length > 1 ? formatoPlaca(p) : `¿Es ${formatoPlaca(p)}?`}<span className="sr-only"> Usar esta placa en {c.archivo.nombre}</span>
            </button>
          ))}
          {falloBuscar && <button type="button" className={SUGERIDO} style={COLOR_SUGERIDO} onClick={() => poner(c, { busqueda: null })}>Buscar de nuevo</button>}
          {verReleer && (
            <button type="button" className={SUGERIDO} style={COLOR_SUGERIDO} aria-busy={releer.leyendo || undefined} aria-label={`Releer ${c.archivo.nombre}`} onClick={releer.onReleer}>
              {releer.leyendo ? 'Releyendo…' : 'Releer'}
            </button>
          )}
          {releer?.nota && <span role="status" className="text-xs" style={SUAVE}>{releer.nota}</span>}
        </span>
      )}
    </div>
  );
}
