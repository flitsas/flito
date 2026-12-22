// FLITO — combobox de trámite del panel de asociación (HU 12634, UX slim §2 y wireframe).
//
// Un solo control: el `<input role="combobox">` escribe y elige. La lista va EN FLUJO (empuja
// «Concepto» hacia abajo mientras está abierta; una lista flotante se recorta dentro de la columna
// con `overflow-auto`). Del precedente `FlitOrganismoCombobox` se calca el teclado (↓/↑ con tope,
// Enter elige, Esc cierra la lista y PARA la propagación para que el `useEscape` del modal no lo
// cierre), el `ul role="listbox"` y la fila de dos renglones; no se copia el botón disparador, el
// `<button>` dentro del `li`, la lista `absolute` ni el listener global de `mousedown`.
//
// Sugeridos primero (chip «Sugerido · por {llave}», filtrados en cliente por lo escrito), debajo lo
// que devuelve `POST /tramites/buscar` con ≥ 3 caracteres tras 300 ms; la respuesta que llega tarde
// se descarta (último texto gana). Sin `comprobantes.tramites.buscar` NO se llama nunca al
// buscador: escribir ≥ 3 caracteres pinta el copy del 403 (AC7) con 0 POST.

import { useEffect, useId, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { CONCEPTO_COSTO_LABEL, type CandidatoTramiteDto, type ConceptoCosto } from '@operaciones/shared-types';
import {
  ADMISION_LABEL, BUSCAR_MAX, BUSCAR_MIN, buscarTramites, coincideCandidato, errorComprobante, type LlaveSugerido,
} from '../../lib/comprobantes';
import { ApiError } from '../../lib/api';
import { textoErrorBuscar } from '../../lib/comprobantesResolucion';
import { useDebounce } from '../../lib/useDebounce';
import { Girador } from '../flit/Cargador';
import StatusChip from '../flit/StatusChip';
import { flitInp } from '../flit/flitPageKit';
import { Icono } from '../flit/kit/Icono';

// Error del campo en naranja (UI Kit 2026, formularios); la ayuda en gris AA.
const ERROR_CLS = 'flex items-start gap-1 text-xs text-[color:var(--kit-naranja-texto)]';
const AYUDA_CLS = 'text-xs text-[color:var(--color-text-tertiary)]';
const AvisoIcono = () => <img src="/kit/aviso-alerta.svg" alt="" aria-hidden="true" className="mt-px h-3.5 w-3.5 shrink-0" />;

export const COPY_SIN_FUNCION_BUSCAR = 'Tu usuario no puede buscar trámites: solo puedes elegir uno de los sugeridos. Pídele a un administrador la función “Buscar trámites para un comprobante”.';
export const COPY_SIN_SUGERIDOS = 'Ningún trámite coincide con lo leído. Busca por ID FLIT, placa o VIN.';
export const COPY_ERROR_BUSCAR = 'No se pudo buscar. Vuelve a intentarlo.';

export type Sugerido = { candidato: CandidatoTramiteDto; llave: LlaveSugerido | null; parecida?: boolean };

type Busqueda =
  | { estado: 'inactiva' }
  | { estado: 'buscando' }
  | { estado: 'lista'; texto: string; resultados: CandidatoTramiteDto[]; parecidos: CandidatoTramiteDto[] }
  | { estado: 'error'; texto: string };

export default function ComboboxTramite({ inputId, sugeridos, elegido, onElegir, concepto, puedeBuscar, abrirAlMontar, inputRef, invalido, errorId, textoInicial = '' }: {
  /** El `<label for>` visible «Trámite» vive en el panel. */
  inputId: string;
  sugeridos: readonly Sugerido[];
  elegido: CandidatoTramiteDto | null;
  onElegir: (c: CandidatoTramiteDto | null) => void;
  /** Para la 2.ª línea `{Concepto}: {admisión}`; sin concepto elegido solo `tipoTramite · empresa`. */
  concepto: ConceptoCosto | null;
  puedeBuscar: boolean;
  /** D-1: con `tramite = null` y candidatos, el campo arranca vacío con la lista abierta. */
  abrirAlMontar: boolean;
  inputRef: RefObject<HTMLInputElement>;
  invalido: boolean;
  errorId: string;
  /** Bug #15217: lo que la persona alcanzó a escribir en la fila. */
  textoInicial?: string;
}) {
  const id = useId();
  const listboxId = `${id}-listbox`;
  const [texto, setTexto] = useState(textoInicial);
  const [abierta, setAbierta] = useState(abrirAlMontar);
  const [activo, setActivo] = useState(0);
  const [busqueda, setBusqueda] = useState<Busqueda>({ estado: 'inactiva' });
  const diferido = useDebounce(texto, 300);
  const peticion = useRef(0);

  // La lista va en flujo: si se cerrara al pulsar el ratón, lo de debajo subiría y el clic caería en otra parte.
  const pulsando = useRef(false);
  useEffect(() => {
    const baja = () => { pulsando.current = true; };
    const sube = () => { pulsando.current = false; };
    window.addEventListener('mousedown', baja, true);
    window.addEventListener('mouseup', sube, true);
    return () => { window.removeEventListener('mousedown', baja, true); window.removeEventListener('mouseup', sube, true); };
  }, []);
  const cerrarAlSalir = () => {
    if (!pulsando.current) { setAbierta(false); return; }
    window.addEventListener('mouseup', () => setTimeout(() => { if (document.activeElement !== inputRef.current) setAbierta(false); }, 0), { once: true });
  };

  const buscable = texto.trim().length >= BUSCAR_MIN;

  useEffect(() => {
    const t = diferido.trim();
    if (!puedeBuscar || elegido || t.length < BUSCAR_MIN) { setBusqueda({ estado: 'inactiva' }); return undefined; }
    const n = ++peticion.current;
    setBusqueda({ estado: 'buscando' });
    buscarTramites(t, concepto ?? undefined)
      .then((r) => { if (n === peticion.current) setBusqueda({ estado: 'lista', texto: t, resultados: r.candidatos, parecidos: r.sugeridos ?? [] }); })
      .catch((e) => {
        if (n !== peticion.current) return;
        const err = errorComprobante(e);
        setBusqueda({ estado: 'error', texto: err?.status === 400 ? err.error : e instanceof ApiError && e.status === 429 ? textoErrorBuscar(e) : COPY_ERROR_BUSCAR });
      });
    return undefined;
  // El concepto solo acota las parecidas: cambiarlo no repite la búsqueda.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [diferido, puedeBuscar, elegido]);

  const sugeridosVisibles = sugeridos.filter((s) => coincideCandidato(s.candidato, texto));
  const idsSugeridos = new Set(sugeridos.map((s) => s.candidato.tramiteId));
  const resultados = busqueda.estado === 'lista' && busqueda.texto === texto.trim()
    ? busqueda.resultados.filter((c) => !idsSugeridos.has(c.tramiteId))
    : [];
  // Bug #15217: placas parecidas a la escrita, solo si no hubo coincidencia. Hay que elegirlas.
  const parecidos = busqueda.estado === 'lista' && busqueda.texto === texto.trim() && !sugeridosVisibles.length && !resultados.length
    ? busqueda.parecidos.filter((c) => !idsSugeridos.has(c.tramiteId)) : [];
  const opciones: Sugerido[] = [...sugeridosVisibles, ...resultados.map((candidato) => ({ candidato, llave: null })),
    ...parecidos.map((candidato) => ({ candidato, llave: null, parecida: true }))];
  const hayLista = abierta && !elegido && opciones.length > 0;
  const idOpcion = (i: number) => `${id}-opt-${i}`;

  useEffect(() => { if (activo >= opciones.length) setActivo(0); }, [opciones.length, activo]);

  const elegir = (c: CandidatoTramiteDto) => { onElegir(c); setTexto(''); setAbierta(false); setBusqueda({ estado: 'inactiva' }); };
  const quitar = () => { onElegir(null); setTexto(''); setAbierta(true); setActivo(0); requestAnimationFrame(() => inputRef.current?.focus()); };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (elegido) {
      if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); quitar(); }
      return;
    }
    if (e.key === 'Escape') {
      // Sin lista visible no se intercepta: llega al modal y lo cierra (slim §2).
      if (!hayLista) return;
      e.preventDefault(); e.stopPropagation(); setAbierta(false);
      return;
    }
    if (e.key === 'ArrowDown') { e.preventDefault(); if (!abierta) setAbierta(true); else setActivo((a) => Math.min(a + 1, Math.max(0, opciones.length - 1))); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActivo((a) => Math.max(a - 1, 0)); return; }
    if (e.key === 'Enter' && hayLista && opciones[activo]) { e.preventDefault(); elegir(opciones[activo].candidato); }
  };

  const valor = elegido ? `${elegido.idFlit}${elegido.placa ? ` · ${elegido.placa}` : ''}` : texto;
  const sinFuncionAlEscribir = !puedeBuscar && buscable && !elegido;

  return (
    <div className="space-y-1">
      <div className="relative">
        <input
          ref={inputRef}
          id={inputId}
          role="combobox"
          className={`${flitInp} ${elegido ? 'pr-10' : ''}`}
          value={valor}
          readOnly={!!elegido}
          maxLength={BUSCAR_MAX}
          placeholder={sugeridos.length ? 'Elige un trámite sugerido o busca por ID FLIT, placa o VIN' : 'ID FLIT, placa o VIN'}
          autoComplete="off"
          aria-required="true"
          aria-invalid={invalido || undefined}
          aria-describedby={invalido ? errorId : undefined}
          aria-haspopup="listbox"
          aria-autocomplete="list"
          aria-expanded={hayLista}
          aria-controls={hayLista ? listboxId : undefined}
          aria-activedescendant={hayLista && opciones[activo] ? idOpcion(activo) : undefined}
          onChange={(e) => { setTexto(e.target.value); setAbierta(true); setActivo(0); }}
          onFocus={() => { if (!elegido) setAbierta(true); }}
          onBlur={cerrarAlSalir}
          onKeyDown={onKeyDown}
        />
        {elegido && (
          <button type="button" aria-label="Quitar trámite" onClick={quitar}
            className="flit-focus absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full text-[color:var(--color-text-tertiary)] transition-colors hover:bg-[var(--kit-hover)] hover:text-[color:var(--color-action)]">
            <Icono nombre="cerrar" size={16} />
          </button>
        )}
      </div>

      {sinFuncionAlEscribir && <p role="alert" className={AYUDA_CLS}>{COPY_SIN_FUNCION_BUSCAR}</p>}
      {!elegido && busqueda.estado === 'buscando' && <p role="status" aria-live="polite" className={`flex items-center gap-1.5 ${AYUDA_CLS}`}><Girador />Buscando…</p>}
      {!elegido && busqueda.estado === 'error' && <p role="alert" className={ERROR_CLS}><AvisoIcono />{busqueda.texto}</p>}
      {!elegido && busqueda.estado === 'lista' && opciones.length === 0 && (
        <p role="status" aria-live="polite" className={AYUDA_CLS}>Ningún trámite coincide con «{busqueda.texto}».</p>
      )}
      {!elegido && !sugeridos.length && !buscable && puedeBuscar && busqueda.estado === 'inactiva' && (
        <p className={AYUDA_CLS}>{COPY_SIN_SUGERIDOS}</p>
      )}

      {hayLista && (
        <ul id={listboxId} role="listbox" aria-label="Trámites" className="max-h-52 overflow-auto rounded-[9px] border border-[color:var(--color-border-control)] bg-[var(--color-surface-elevated)] py-1">
          {opciones.map((o, i) => {
            const c = o.candidato;
            const esActivo = i === activo;
            const admision = concepto ? c.admite?.[concepto] : undefined;
            return (
              <li key={c.tramiteId} id={idOpcion(i)} role="option" aria-selected={esActivo}
                onMouseEnter={() => setActivo(i)} onMouseDown={(e) => { e.preventDefault(); elegir(c); }}
                className={`cursor-pointer border-b border-[color:var(--color-border)] px-3 py-2 text-sm text-[color:var(--color-text-primary)] transition-colors last:border-0 ${esActivo ? 'bg-[var(--kit-hover)]' : ''}`}>
                <span className="flex flex-wrap items-center gap-2">
                  {o.parecida && <StatusChip tone="warning">Placa parecida</StatusChip>}
                  {(o.llave || idsSugeridos.has(c.tramiteId)) && <StatusChip tone="active">{o.llave ? `Sugerido · por ${o.llave}` : 'Sugerido'}</StatusChip>}
                  <span className="font-medium">{c.idFlit}{c.placa ? ` · ${c.placa}` : ''}</span>
                </span>
                <span className="flex items-center justify-between gap-2 text-xs text-[color:var(--color-text-tertiary)]">
                  <span className="truncate">{[c.tipoTramite, c.empresa].filter(Boolean).join(' · ') || '—'}</span>
                  {concepto && admision && <span className="shrink-0">{CONCEPTO_COSTO_LABEL[concepto]}: {ADMISION_LABEL[admision]}</span>}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
