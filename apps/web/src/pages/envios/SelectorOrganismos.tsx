// Bug #15200 — selector «Organismos incluidos» del editor de programaciones de envío (UX slim
// `docs/ux/bug-15200-organismos-eliminar-programacion-slim.md` §1, maqueta aprobada: panel visible, no combobox).
// Resumen arriba (conteo + chips de elegidos en orden de elección), buscador y lista alfabética estable con casillas.
// Filtra en cliente sin acentos ni mayúsculas (`normalizeSearch` del combobox de organismos). Nada se guarda aquí: el
// padre recibe la lista de códigos y la envía al «Guardar configuración».
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { LIMITES_ENVIO_SOPORTES } from '@operaciones/shared-types';
import GradientButton from '../../components/flit/GradientButton';
import InlineAlert from '../../components/flit/InlineAlert';
import StatusChip from '../../components/flit/StatusChip';
import { Icono } from '../../components/flit/kit/Icono';
import { normalizeSearch } from '../../components/flit/FlitOrganismoCombobox';
import { flitBtnSecondary, flitBtnSecondarySm, flitInp } from '../../components/flit/flitPageKit';

export type OrganismoOpcion = { codigo: string; nombre: string; alias: string | null; correoEnvioSoportes: string | null };
export type EstadoOrganismos = 'cargando' | 'lista' | 'error' | 'vacio';

const secundario = 'text-[color:var(--color-text-secondary)]';
const naranja = 'text-[color:var(--kit-naranja-texto)]';
const chipBase = 'inline-flex h-8 max-w-full items-center gap-1 rounded-full border pl-3 pr-1 text-[13px] font-medium text-[color:var(--color-text-primary)]';
const chipNormal = 'border-[color:var(--color-border)] bg-[color-mix(in_srgb,var(--kit-azul)_10%,transparent)]';
const chipWarn = 'border-[color:color-mix(in_srgb,var(--kit-naranja)_40%,transparent)] bg-[color-mix(in_srgb,var(--kit-naranja)_10%,transparent)]';
const etiquetaDe = (o: OrganismoOpcion) => o.alias?.trim() || o.nombre;

export default function SelectorOrganismos({ organismos, estado, onReintentar, seleccion, onCambiar, error }: {
  organismos: OrganismoOpcion[] | null;
  estado: EstadoOrganismos;
  onReintentar: () => void;
  /** Códigos elegidos, en el orden en que se eligieron. */
  seleccion: string[];
  onCambiar: (codigos: string[]) => void;
  error?: string;
}) {
  const [texto, setTexto] = useState('');
  const buscadorRef = useRef<HTMLInputElement>(null);
  const chipsRef = useRef<Array<HTMLButtonElement | null>>([]);
  /** Índice del chip a enfocar tras quitar uno (`-1` = buscador); `null` = nada pendiente. */
  const enfocarTras = useRef<number | null>(null);

  const catalogo = useMemo(
    () => [...(organismos ?? [])].sort((a, b) => etiquetaDe(a).localeCompare(etiquetaDe(b), 'es', { sensitivity: 'base' })),
    [organismos],
  );
  const porCodigo = useMemo(() => new Map(catalogo.map((o) => [o.codigo, o])), [catalogo]);
  const total = catalogo.length;
  const conCatalogo = estado === 'lista';
  const max = LIMITES_ENVIO_SOPORTES.maxOrganismosPorProgramacion;
  const lleno = seleccion.length >= max;
  const sinCorreo = conCatalogo ? seleccion.filter((c) => porCodigo.has(c) && !porCodigo.get(c)?.correoEnvioSoportes).length : 0;
  const huerfanos = conCatalogo && seleccion.some((c) => !porCodigo.has(c));
  const q = normalizeSearch(texto.trim());
  const visibles = q
    ? catalogo.filter((o) => normalizeSearch(`${o.nombre} ${o.alias ?? ''} ${o.codigo}`).includes(q))
    : catalogo;

  useEffect(() => {
    const i = enfocarTras.current;
    if (i === null) return;
    enfocarTras.current = null;
    const destino = i >= 0 ? chipsRef.current[Math.min(i, seleccion.length - 1)] : null;
    (destino ?? buscadorRef.current)?.focus();
  }, [seleccion]);

  const quitar = (codigo: string, indice: number) => {
    enfocarTras.current = seleccion.length > 1 ? indice : -1;
    onCambiar(seleccion.filter((c) => c !== codigo));
  };
  const quitarTodos = () => { enfocarTras.current = -1; onCambiar([]); };
  const alternar = (codigo: string) => {
    onCambiar(seleccion.includes(codigo) ? seleccion.filter((c) => c !== codigo) : [...seleccion, codigo]);
  };
  const limpiarBusqueda = () => { setTexto(''); buscadorRef.current?.focus(); };

  const conteo = seleccion.length === 0
    ? 'Ninguno elegido todavía.'
    : (
      <>
        <strong>{conCatalogo ? `${seleccion.length} de ${total} elegidos` : `${seleccion.length} ${seleccion.length === 1 ? 'elegido' : 'elegidos'}`}</strong>
        {sinCorreo > 0 && ` · ${sinCorreo} sin correo (${sinCorreo === 1 ? 'se omitirá' : 'se omitirán'} al enviar)`}
      </>
    );
  const describedBy = ['org-conteo', 'ayuda-org', error ? 'error-organismos' : null].filter(Boolean).join(' ');
  const botonQuitarTodos = (clase: string) => (
    <button type="button" className={`${flitBtnSecondarySm} ${clase}`} onClick={quitarTodos}>Quitar todos</button>
  );

  return (
    <fieldset className="m-0 min-w-0 border-0 p-0" aria-describedby={describedBy}>
      <legend className="float-left m-0 p-0 text-sm font-bold text-[color:var(--color-text-primary)]">Organismos incluidos</legend>
      {seleccion.length >= 2 && <div className="hidden justify-end sm:flex">{botonQuitarTodos('')}</div>}
      <p id="org-conteo" aria-live="polite" className="clear-both m-0 mt-1 text-sm text-[color:var(--color-text-primary)]">{conteo}</p>

      {seleccion.length > 0 && (
        <ul aria-label="Organismos elegidos" className="m-0 mt-2 flex list-none flex-wrap gap-1.5 p-0">
          {seleccion.map((codigo, i) => {
            const o = porCodigo.get(codigo);
            const ausente = conCatalogo && !o;
            const sinMail = !!o && !o.correoEnvioSoportes;
            const nombre = o ? etiquetaDe(o) : `Código ${codigo}`;
            return (
              <li key={codigo} className={`${chipBase} ${ausente || sinMail ? chipWarn : chipNormal}`}>
                <span className="min-w-0 truncate">{nombre}</span>
                {sinMail && <span className={`shrink-0 text-[11px] font-semibold ${naranja}`}>· sin correo</span>}
                {ausente && <span className={`shrink-0 text-[11px] font-semibold ${naranja}`}>· ya no está en la lista</span>}
                <button type="button" ref={(el) => { chipsRef.current[i] = el; }} onClick={() => quitar(codigo, i)}
                  aria-label={ausente ? `Quitar organismo ${codigo}, que ya no está en la lista` : `Quitar ${nombre}${sinMail ? ' (sin correo)' : ''}`}
                  className={`flit-focus grid h-[26px] w-[26px] shrink-0 place-items-center rounded-full ${secundario} transition-colors hover:bg-[var(--kit-hover)] hover:text-[color:var(--color-text-primary)]`}>
                  <Icono nombre="cerrar" size={14} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {huerfanos && (
        <p className={`m-0 mt-2 text-xs ${naranja}`}>
          Se quitó de Tránsito → Organismos después de guardar esta programación. Quítalo o se guardará igual y no recibirá nada.
        </p>
      )}
      {seleccion.length >= 2 && botonQuitarTodos('mt-2 w-full sm:hidden')}

      {estado === 'cargando' && (
        <div role="status" aria-label="Cargando organismos" className="mt-4 space-y-2">
          <div className="kit-esqueleto h-10 w-full" />
          {[0, 1, 2].map((i) => <div key={i} className="kit-esqueleto h-[52px] w-full" />)}
        </div>
      )}

      {estado === 'error' && (
        <div className="mt-4">
          <InlineAlert tono="danger" titulo="No se pudo cargar la lista de organismos."
            accion={<button type="button" className={flitBtnSecondary} onClick={onReintentar}>Reintentar</button>}>
            <p className="m-0">Lo que ya tenías elegido se conserva. Revisa tu conexión y vuelve a intentarlo.</p>
          </InlineAlert>
        </div>
      )}

      {estado === 'vacio' && (
        <div className={`mt-4 rounded-[9px] border border-[color:var(--color-border)] px-3 py-3 text-sm ${secundario}`}>
          <p className="m-0 font-semibold text-[color:var(--color-text-primary)]">
            No hay organismos de tránsito configurados, así que no puedes elegir ninguno.
          </p>
          <p className="m-0 mt-1">
            Créalos en{' '}
            <Link to="/transito/organismos" className="flit-focus rounded font-semibold text-[color:var(--color-action)] hover:underline">Tránsito → Organismos</Link>
            {' '}y vuelve aquí. Mientras tanto, la fila «Organismos de tránsito» queda en «No se usa».
          </p>
        </div>
      )}

      {conCatalogo && (
        <div className="mt-4">
          <label htmlFor="buscar-org" className="mb-1 block text-sm font-semibold text-[color:var(--color-text-primary)]">Buscar organismo</label>
          <div className="relative">
            <span aria-hidden="true" className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 ${secundario}`}>
              <Icono nombre="buscar" size={16} />
            </span>
            <input ref={buscadorRef} id="buscar-org" type="search" autoComplete="off" className={`${flitInp} pl-9`}
              placeholder="Nombre, alias o código (p. ej. 05266)" value={texto} onChange={(e) => setTexto(e.target.value)}
              aria-controls="lista-org" aria-describedby="org-resultados" aria-invalid={!!error || undefined} />
          </div>
          <p id="org-resultados" aria-live="polite" className={`m-0 mt-1.5 text-xs ${secundario}`}>
            {q ? `${visibles.length} de ${total} organismos coinciden` : `${total} ${total === 1 ? 'organismo' : 'organismos'}`}
          </p>
          {lleno && (
            <div role="status" className="mt-2">
              <InlineAlert tono="warn" vivo={false}>
                <p className="m-0">Llegaste al máximo de {max} organismos. Quita uno para elegir otro.</p>
              </InlineAlert>
            </div>
          )}
          <div id="lista-org" role="group" aria-label="Organismos de tránsito"
            className="mt-2 max-h-[15rem] overflow-y-auto rounded-[9px] border border-[color:var(--color-border)] lg:max-h-[19.5rem]">
            {visibles.length === 0 ? (
              <div className="px-3 py-4 text-sm">
                <p className="m-0 font-semibold text-[color:var(--color-text-primary)] break-words">Ningún organismo coincide con «{texto.trim()}».</p>
                <p className={`m-0 mt-1 ${secundario}`}>Prueba con el código DIVIPOLA o una parte del nombre. Si no existe, créalo en Tránsito → Organismos.</p>
                <GradientButton type="button" variant="ghost" size="sm" className="mt-2" onClick={limpiarBusqueda}>Limpiar búsqueda</GradientButton>
              </div>
            ) : visibles.map((o) => {
              const elegido = seleccion.includes(o.codigo);
              const bloqueado = lleno && !elegido;
              return (
                <label key={o.codigo}
                  className={`flex min-h-[52px] items-start gap-3 border-b border-[color:var(--color-border)] px-3 py-2 text-sm last:border-b-0 ${
                    bloqueado ? `cursor-not-allowed ${secundario}` : 'cursor-pointer transition-colors hover:bg-[var(--kit-hover)]'}`}>
                  <input type="checkbox" className="mt-1 shrink-0" checked={elegido} disabled={bloqueado} onChange={() => alternar(o.codigo)} />
                  <span className="min-w-0">
                    <span className="block font-medium text-[color:var(--color-text-primary)]">{etiquetaDe(o)}</span>
                    <span className={`mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs ${secundario}`}>
                      {o.correoEnvioSoportes
                        ? <span className="break-all">{o.codigo} · {o.correoEnvioSoportes}</span>
                        : <>{o.codigo} <StatusChip tone="warning">Sin correo · se omite al enviar</StatusChip></>}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      )}

      <p id="ayuda-org" className={`m-0 mt-2 text-xs ${secundario}`}>
        Cada organismo recibe solo los trámites de su secretaría. Se fijan al guardar. Un organismo sin correo se omite en el envío automático; en el envío manual puedes escribir el Para a mano.
      </p>
      {error && <p id="error-organismos" className="m-0 mt-1 text-xs font-semibold text-[color:var(--kit-rojo-texto)]">{error}</p>}
    </fieldset>
  );
}
