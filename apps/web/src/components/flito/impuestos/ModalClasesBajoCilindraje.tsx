// FLITO Impuestos — editor de la lista blanca de clases de bajo cilindraje (Épica #14713, bloque 1; ADR-0056 §4–§5;
// maqueta aprobada `docs/ux/mockups/epica-14713-no-aplica-verificar.html`, vista `clases`).
//
// Las clases de vehículo (como llegan de FLIT) a las que aplica la regla de cilindraje: ≤125 cc → «No aplica»; sin
// cilindraje válido → «Verificar». Se abre desde la cabecera de la cola, solo con la función
// `impuestos.clases_bajo_cilindraje.editar` (hoy admin): sin ruta ni `PageSlug` nuevos. Datos solo por `lib/api.ts`.
// Cuatro estados (cargando, error con reintento, vacío, lleno); los errores de escritura van en página, con copy
// propio, nunca el mensaje crudo del API.
import { useEffect, useId, useState, type FormEvent } from 'react';
import type { ClaseBajoCilindraje } from '@operaciones/shared-types';
import { ApiError, api } from '../../../lib/api';
import FlitModal from '../../flit/FlitModal';
import GradientButton from '../../flit/GradientButton';
import InlineAlert from '../../flit/InlineAlert';
import { Cargador, ErrorVista, Vacio } from '../../flit/Cargador';
import { flitInp } from '../../flit/flitPageKit';

const RUTA = '/flito/impuestos/clases-bajo-cilindraje';
const MAX_CLASE = 50;

const texto2 = 'text-[color:var(--color-text-secondary)]';

/** Copy del error al agregar, por status. Nunca el mensaje del API. */
function errorAlAgregar(e: unknown): string {
  if (e instanceof ApiError && e.status === 409) return 'Esa clase ya está en la lista.';
  if (e instanceof ApiError && e.status === 400) return `Esa clase no es válida: escríbela como llega de FLIT, con hasta ${MAX_CLASE} caracteres.`;
  if (e instanceof ApiError && e.status === 403) return 'No tienes permiso para cambiar esta lista.';
  return 'No se pudo agregar la clase. Intenta de nuevo en un momento.';
}

export default function ModalClasesBajoCilindraje({ onClose, onCambio }: {
  onClose: () => void;
  /** La lista cambió: la cola se refresca (la condición se calcula en cada lectura). */
  onCambio: () => void;
}) {
  const campoId = useId();
  const errorCampoId = useId();
  const [items, setItems] = useState<ClaseBajoCilindraje[] | null>(null);
  const [errorCarga, setErrorCarga] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [nueva, setNueva] = useState('');
  const [agregando, setAgregando] = useState(false);
  const [errorCampo, setErrorCampo] = useState<string | null>(null);
  const [quitando, setQuitando] = useState<string | null>(null);
  const [errorQuitar, setErrorQuitar] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    setErrorCarga(false);
    setItems(null);
    api.get<{ items: ClaseBajoCilindraje[] }>(RUTA)
      .then((r) => { if (vivo) setItems(r.items); })
      .catch(() => { if (vivo) setErrorCarga(true); });
    return () => { vivo = false; };
  }, [nonce]);

  const agregar = async (e: FormEvent) => {
    e.preventDefault();
    const clase = nueva.trim();
    if (!clase) { setErrorCampo('Escribe la clase como llega de FLIT.'); return; }
    setAgregando(true);
    setErrorCampo(null);
    setErrorQuitar(null);
    try {
      const creada = await api.post<ClaseBajoCilindraje>(RUTA, { clase });
      setItems((prev) => [...(prev ?? []), creada].sort((a, b) => a.clase.localeCompare(b.clase, 'es')));
      setNueva('');
      onCambio();
    } catch (err) {
      setErrorCampo(errorAlAgregar(err));
    } finally {
      setAgregando(false);
    }
  };

  const quitar = async (c: ClaseBajoCilindraje) => {
    setQuitando(c.id);
    setErrorQuitar(null);
    setErrorCampo(null);
    try {
      await api.delete<void>(`${RUTA}/${encodeURIComponent(c.id)}`);
      setItems((prev) => (prev ?? []).filter((x) => x.id !== c.id));
      onCambio();
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        // Otra persona ya la quitó: la lista se pone al día y se dice, sin error rojo.
        setItems((prev) => (prev ?? []).filter((x) => x.id !== c.id));
        setErrorQuitar(`${c.clase} ya no estaba en la lista.`);
        onCambio();
      } else {
        setErrorQuitar(`No se pudo quitar ${c.clase}. Intenta de nuevo en un momento.`);
      }
    } finally {
      setQuitando(null);
    }
  };

  return (
    <FlitModal title="Clases de bajo cilindraje" onClose={onClose}>
      <div className="space-y-4">
        <p className={`m-0 text-sm ${texto2}`}>
          Si la clase del vehículo está en esta lista y su cilindraje es de 125 cc o menos, el impuesto no aplica.
          Si el cilindraje falta o es 0, queda por verificar.
        </p>

        {errorCarga ? (
          <ErrorVista texto="No se pudo cargar la lista de clases." onReintentar={() => setNonce((n) => n + 1)} />
        ) : items === null ? (
          <Cargador texto="Cargando clases…" />
        ) : (
          <>
            {items.length === 0 ? (
              <Vacio texto="No hay clases en la lista: ninguna moto se excluye por cilindraje." detalle="Agrega abajo la clase como llega de FLIT." />
            ) : (
              <ul className="m-0 list-none divide-y divide-[color:var(--color-border)] p-0" aria-label="Clases en la lista">
                {items.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-3 py-2">
                    <span className="min-w-0 break-words text-sm font-semibold">{c.clase}</span>
                    <GradientButton variant="ghost" size="sm" disabled={quitando !== null || agregando}
                      aria-label={`Quitar ${c.clase} de la lista`} onClick={() => quitar(c)}>
                      {quitando === c.id ? 'Quitando…' : 'Quitar'}
                    </GradientButton>
                  </li>
                ))}
              </ul>
            )}

            {errorQuitar && <InlineAlert tono="warn">{errorQuitar}</InlineAlert>}

            <form className="space-y-1" onSubmit={agregar} noValidate>
              <label htmlFor={campoId} className="mb-1.5 block text-[0.8125rem] font-semibold text-[color:var(--color-text-primary)]">
                Clase como llega de FLIT
              </label>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <input id={campoId} className={`${flitInp} h-10 sm:flex-1`} placeholder="Ej.: MOTOCARRO" maxLength={MAX_CLASE}
                  value={nueva} autoComplete="off" disabled={agregando}
                  aria-invalid={errorCampo ? true : undefined} aria-describedby={errorCampo ? errorCampoId : undefined}
                  onChange={(e) => { setNueva(e.target.value); if (errorCampo) setErrorCampo(null); }} />
                <GradientButton type="submit" className="h-10 w-full justify-center sm:w-auto" disabled={agregando || quitando !== null}>
                  {agregando ? 'Agregando…' : 'Agregar'}
                </GradientButton>
              </div>
              {errorCampo && (
                <p id={errorCampoId} role="alert" className="m-0 text-xs text-[color:var(--flit-danger-ink)]">{errorCampo}</p>
              )}
            </form>
            <p className={`m-0 text-xs ${texto2}`}>
              Se guarda en mayúsculas y sin tildes. El cambio aplica en la siguiente lectura de la cola, sin esperar la sincronización.
            </p>
          </>
        )}
      </div>
    </FlitModal>
  );
}
