// Rama «Compañía» del formulario único de bolsa: alta y edición (HU #13901; Bug #14815 varias bolsas por
// compañía — spec `docs/ux/flito-bolsas-multibolsa-compania-14815-slim.md`, W2–W4 y «Decisiones del humano»).
//
// Reglas que este archivo hace cumplir y no debe perder:
//   - GMF no se ofrece (CONCEPTOS_BOLSA_COMPANIA ya lo excluye) y ningún concepto viene marcado al crear.
//   - Bug #14815: una compañía puede tener VARIAS bolsas, pero cada concepto solo en UNA activa. El concepto que
//     ya cubre otra bolsa activa de la compañía sale deshabilitado con el nombre de esa bolsa (se previene antes
//     de enviar); el 409 `concepto_en_otra_bolsa` (carrera) lo pinta en línea. Nunca el `message` del API.
//   - El nombre es OBLIGATORIO (3–120 tras `trim`) y único en la compañía (activas e inactivas, sin distinguir
//     mayúsculas ni espacios extremos). Se puede renombrar al editar. El 409 `nombre_bolsa_repetido` va en línea.
//   - AC10: los conceptos autogestionados llevan su marca y un aviso, pero se pueden marcar igual.

import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icono } from '../flit/kit/Icono';
import {
  CONCEPTO_BOLSA_LABEL, CONCEPTOS_BOLSA_COMPANIA, CodigoErrorBolsa, NOMBRE_BOLSA_MAX, NOMBRE_BOLSA_MIN,
  type BolsaDetalleDto, type BolsaResumenDto, type ConceptoBolsa, type ConceptoCosto, type SolapeBolsaDto,
} from '@operaciones/shared-types';
import { api, bolsasApi } from '../../lib/api';
import type { useAuth } from '../../lib/auth';
import { hasPage } from '../../lib/permissions';
import {
  avisoAutogestion, errorBolsa, nombreCompletoBolsa, solapesDe, type ClienteOpcion,
} from '../../lib/bolsas';
import { toastOk } from '../flit/ToastFlito';
import StatusChip from '../flit/StatusChip';
import { opcionesConEstado } from '../flit/opcionesConEstado';
import { flitInp } from '../flit/flitPageKit';
import GradientButton from '../flit/GradientButton';

export const ENLACE = 'flit-focus rounded-sm font-semibold underline transition-colors hover:text-[color:var(--color-action)]';

export function Pie({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-wrap justify-end gap-2 pt-1">{children}</div>;
}

export type EstadoLista = 'cargando' | 'error' | 'lista';
type EstadoAuto = { tipo: 'nada' } | { tipo: 'cargando' } | { tipo: 'error' } | { tipo: 'lista'; conceptos: ConceptoBolsa[] };

/** Bolsa que ya cubre un concepto (de la lista de la compañía o del 409). */
interface Ocupante { bolsaId: string; bolsaNombre: string }

/** Comparación del nombre único en la compañía: sin mayúsculas ni espacios de los extremos (R3/P3). */
const claveNombre = (n: string): string => n.trim().toLocaleLowerCase('es');

export function RamaCompania({ bolsa, companiaInicial, user, cabecera, onClose, onGuardada, onVerBolsa }: {
  bolsa?: BolsaDetalleDto;
  companiaInicial: number | null;
  user: ReturnType<typeof useAuth>['user'];
  cabecera: React.ReactNode;
  onClose: () => void;
  onGuardada: (b: BolsaDetalleDto) => void;
  onVerBolsa: (bolsaId: string) => void;
}) {
  const edicion = bolsa !== undefined;
  const idCompania = useId();
  const idErrorConceptos = useId();
  const idNombre = useId();
  const idErrNombre = useId();
  const idConcepto = useId();
  const verClientes = hasPage(user, 'clients');

  const [clientes, setClientes] = useState<ClienteOpcion[]>([]);
  /** Todas las bolsas de compañía (activas e inactivas); se filtran por la compañía elegida. */
  const [bolsas, setBolsas] = useState<BolsaResumenDto[]>([]);
  const [estadoLista, setEstadoLista] = useState<EstadoLista>('cargando');
  const [reintentoLista, setReintentoLista] = useState(0);

  const [companiaId, setCompaniaId] = useState<number | null>(edicion ? bolsa.companiaId : companiaInicial);
  const [auto, setAuto] = useState<EstadoAuto>(
    edicion ? { tipo: 'lista', conceptos: bolsa.conceptosAutogestionados } : { tipo: 'nada' },
  );
  const [reintentoAuto, setReintentoAuto] = useState(0);

  const inicial = useMemo(() => new Set<string>(edicion ? bolsa.conceptos : []), [edicion, bolsa]);
  const [conceptos, setConceptos] = useState<Set<string>>(inicial);
  const [nombre, setNombre] = useState(edicion ? bolsa.nombre : '');
  const [tocado, setTocado] = useState({ conceptos: false, nombre: false });
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 409 `concepto_en_otra_bolsa` (carrera): conceptos que ya cubre otra bolsa activa. */
  const [solapes, setSolapes] = useState<SolapeBolsaDto[]>([]);
  /** 409 `nombre_bolsa_repetido`: el nombre (normalizado) que el servidor rechazó. */
  const [nombreRechazado, setNombreRechazado] = useState<string | null>(null);

  // Alta: compañías + bolsas de compañía en una sola carga. Edición: solo las bolsas (las hermanas).
  useEffect(() => {
    let vigente = true;
    setEstadoLista('cargando');
    const peticion = edicion
      ? bolsasApi.buscar({ alcance: 'compania' }).then((b) => [null, b] as const)
      : Promise.all([api.get<ClienteOpcion[]>('/clients'), bolsasApi.buscar({ alcance: 'compania' })]);
    peticion
      .then(([c, b]) => {
        if (!vigente) return;
        if (c) setClientes(Array.isArray(c) ? c.map((x) => ({ id: x.id, name: x.name, active: x.active })) : []);
        setBolsas(Array.isArray(b) ? b : []);
        setEstadoLista('lista');
      })
      .catch(() => { if (vigente) setEstadoLista('error'); });
    return () => { vigente = false; };
  }, [edicion, reintentoLista]);

  // Autogestión de la compañía elegida (AC10). Informativa: su error no bloquea crear (D15).
  useEffect(() => {
    if (edicion || companiaId === null) return;
    let vigente = true;
    setAuto({ tipo: 'cargando' });
    bolsasApi.estadoCompania(companiaId)
      .then((r) => { if (vigente) setAuto({ tipo: 'lista', conceptos: r.conceptosAutogestionados ?? [] }); })
      .catch(() => { if (vigente) setAuto({ tipo: 'error' }); });
    return () => { vigente = false; };
  }, [edicion, companiaId, reintentoAuto]);

  const autogestionados = auto.tipo === 'lista' ? auto.conceptos : [];
  const nombreCompania = edicion
    ? bolsa.companiaNombre ?? bolsa.nombre
    : clientes.find((c) => c.id === companiaId)?.name ?? 'la compañía';

  // Las otras bolsas de la compañía (la propia nunca cuenta). Las activas son las que ocupan conceptos.
  const hermanas = companiaId === null ? [] : bolsas.filter((b) => b.companiaId === companiaId && b.id !== bolsa?.id);
  const activas = hermanas.filter((b) => b.activa);
  const ocupantes = new Map<string, Ocupante>();
  for (const b of activas) for (const c of b.conceptos) if (!ocupantes.has(c)) ocupantes.set(c, { bolsaId: b.id, bolsaNombre: b.nombre });
  for (const s of solapes) if (!ocupantes.has(s.concepto)) ocupantes.set(s.concepto, { bolsaId: s.bolsaId, bolsaNombre: s.bolsaNombre });

  // Marcado Y ocupado = choque (rojo, se puede desmarcar). Ocupado sin marcar = deshabilitado con su porqué.
  const choques = CONCEPTOS_BOLSA_COMPANIA.filter((c) => conceptos.has(c) && ocupantes.has(c))
    .map((c) => ({ concepto: c, ...ocupantes.get(c)! }));
  const libres = CONCEPTOS_BOLSA_COMPANIA.filter((c) => !ocupantes.has(c));
  const todosOcupadosCrear = !edicion && companiaId !== null && estadoLista === 'lista' && libres.length === 0;
  const demasOcupados = edicion && estadoLista === 'lista' && activas.length > 0
    && CONCEPTOS_BOLSA_COMPANIA.filter((c) => !inicial.has(c)).every((c) => ocupantes.has(c));

  const nombreLimpio = nombre.trim();
  const repetido = nombreLimpio !== '' && (
    nombreRechazado === claveNombre(nombreLimpio)
    || hermanas.some((b) => claveNombre(b.nombre) === claveNombre(nombreLimpio)));
  const errNombre = repetido
    ? `${nombreCompania} ya tiene una bolsa con ese nombre. Escribe otro.`
    : !tocado.nombre ? null
      : nombreLimpio === '' ? 'Escribe el nombre de la bolsa.'
        : nombreLimpio.length < NOMBRE_BOLSA_MIN ? `Escribe al menos ${NOMBRE_BOLSA_MIN} caracteres.` : null;
  const nombreValido = nombreLimpio.length >= NOMBRE_BOLSA_MIN && nombreLimpio.length <= NOMBRE_BOLSA_MAX && !repetido;

  const sinCambios = edicion && nombreLimpio === bolsa.nombre
    && conceptos.size === inicial.size && [...conceptos].every((c) => inicial.has(c));
  // En edición la carga de hermanas solo bloquea MIENTRAS carga: si falla, el servidor valida al guardar.
  const puedeGuardar = !enviando && companiaId !== null && conceptos.size > 0 && choques.length === 0
    && nombreValido && !sinCambios && (edicion ? estadoLista !== 'cargando' : estadoLista === 'lista');

  const alternar = (c: ConceptoCosto) => {
    setTocado((t) => ({ ...t, conceptos: true }));
    setConceptos((prev) => {
      const n = new Set(prev);
      if (n.has(c)) n.delete(c); else n.add(c);
      return n;
    });
  };

  const guardar = useCallback(async () => {
    if (!puedeGuardar || companiaId === null) return;
    setEnviando(true);
    setError(null);
    const lista = CONCEPTOS_BOLSA_COMPANIA.filter((c) => conceptos.has(c));
    try {
      if (edicion) {
        const r = await bolsasApi.editar(bolsa.id, { alcance: 'compania', nombre: nombreLimpio, conceptos: lista });
        toastOk('Bolsa actualizada.');
        onGuardada(r);
      } else {
        const r = await bolsasApi.crear({ alcance: 'compania', companiaId, nombre: nombreLimpio, conceptos: lista });
        toastOk(`Bolsa creada: ${nombreCompletoBolsa(r.nombre || nombreLimpio, r.companiaNombre ?? nombreCompania)}.`);
        onGuardada(r);
      }
    } catch (e) {
      const { status, codigo, datos } = errorBolsa(e);
      if (codigo === CodigoErrorBolsa.CONCEPTO_EN_OTRA_BOLSA) {
        setSolapes(solapesDe(datos));
      } else if (codigo === CodigoErrorBolsa.NOMBRE_BOLSA_REPETIDO) {
        setNombreRechazado(claveNombre(nombreLimpio));
        setTocado((t) => ({ ...t, nombre: true }));
      } else if (codigo === CodigoErrorBolsa.BOLSA_INACTIVA) {
        setError('Reactiva la bolsa primero para cambiarla.');
      } else if (status === 404) {
        setError('Esa compañía ya no existe. Elige otra.');
      } else if (codigo === CodigoErrorBolsa.DATOS_INVALIDOS) {
        setError('Revisa el nombre y los conceptos marcados e intenta de nuevo.');
      } else {
        setError(edicion ? 'No pudimos guardar los cambios. Intenta de nuevo.' : 'No pudimos crear la bolsa. Intenta de nuevo.');
      }
    } finally {
      setEnviando(false);
    }
  }, [puedeGuardar, companiaId, conceptos, edicion, bolsa, nombreLimpio, nombreCompania, onGuardada]);

  const aviso = avisoAutogestion(autogestionados);

  const campoNombre = (
    <div>
      <label htmlFor={idNombre} className="mb-1 block text-[11px] font-semibold" style={{ color: 'var(--color-text-primary)' }}>
        Nombre de la bolsa *
      </label>
      <input id={idNombre} type="text" className={flitInp} value={nombre} maxLength={NOMBRE_BOLSA_MAX}
        placeholder="Ej. Bolsa operación Medellín" data-testid="nombre-bolsa-compania"
        aria-invalid={errNombre ? true : undefined} aria-describedby={errNombre ? idErrNombre : undefined}
        onChange={(e) => setNombre(e.target.value)}
        onBlur={() => setTocado((t) => ({ ...t, nombre: true }))} />
      {errNombre && (
        <p id={idErrNombre} className="mt-1 text-xs" style={{ color: 'var(--kit-rojo-texto)' }}>{errNombre}</p>
      )}
    </div>
  );

  return (
    <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void guardar(); }}>
      {cabecera}

      {!edicion && (
        <div>
          <label htmlFor={idCompania} className="mb-1 block text-[11px] font-semibold" style={{ color: 'var(--color-text-primary)' }}>
            Compañía *
          </label>
          {estadoLista === 'error' ? (
            <div role="alert" className="flex flex-wrap items-center gap-3 text-sm" style={{ color: 'var(--kit-rojo-texto)' }}>
              <span>No pudimos cargar las compañías.</span>
              <GradientButton variant="secondary" type="button"
                onClick={() => setReintentoLista((n) => n + 1)}>
                Reintentar
              </GradientButton>
            </div>
          ) : estadoLista === 'lista' && clientes.length === 0 ? (
            <p className="text-sm" style={{ color: 'var(--color-text-secondary)' }}>
              No hay compañías registradas. Créala primero en{' '}
              {verClientes
                ? <Link to="/clients" className={ENLACE} style={{ color: 'var(--color-action)' }}>Clientes y proveedores</Link>
                : 'Clientes y proveedores'}.
            </p>
          ) : (
            <select id={idCompania} className={flitInp} required disabled={estadoLista === 'cargando'}
              value={companiaId ?? ''}
              onChange={(e) => {
                setSolapes([]);
                setNombreRechazado(null);
                setError(null);
                setCompaniaId(e.target.value ? Number(e.target.value) : null);
              }}>
              <option value="">{estadoLista === 'cargando' ? 'Cargando compañías…' : 'Elige una compañía…'}</option>
              {/* HU #13950: inactiva = en gris, «(Inactivo)» en texto y no elegible. */}
              {opcionesConEstado(clientes.map((c) => ({ id: c.id, nombre: c.name, activo: c.active })), String(companiaId ?? ''))
                .map((o) => (
                  <option key={o.valor} value={o.valor} disabled={o.deshabilitada || undefined} aria-disabled={o.deshabilitada || undefined}>
                    {o.nota ? `${o.etiqueta} (${o.nota})` : o.etiqueta}
                  </option>
                ))}
            </select>
          )}
          {estadoLista === 'lista' && activas.length > 0 && (
            <p role="note" data-testid="nota-bolsas-activas" className="mt-1 text-xs" style={{ color: 'var(--color-text-secondary)' }}>
              {activas.length === 1
                ? `${nombreCompania} ya tiene 1 bolsa activa. Puedes crear otra con los conceptos que todavía no cubre.`
                : `${nombreCompania} ya tiene ${activas.length} bolsas activas. Puedes crear otra con los conceptos que todavía no cubren.`}
            </p>
          )}
        </div>
      )}

      {edicion && campoNombre}

      <fieldset aria-describedby={tocado.conceptos && conceptos.size === 0 ? idErrorConceptos : undefined}>
        <legend className="mb-2 text-sm font-semibold" style={{ color: 'var(--color-text-primary)' }}>
          ¿Qué conceptos descuenta? *
        </legend>
        {auto.tipo === 'cargando' && (
          <p role="status" className="mb-2 text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
            Consultando la autogestión de la compañía…
          </p>
        )}
        {auto.tipo === 'error' && (
          <div className="mb-2 flex flex-wrap items-center gap-2 text-xs" style={{ color: 'var(--color-text-secondary)' }}>
            <span>No pudimos consultar la autogestión de esta compañía.</span>
            <button type="button" className={ENLACE} style={{ color: 'var(--color-action)' }}
              onClick={() => setReintentoAuto((n) => n + 1)}>
              Reintentar
            </button>
          </div>
        )}
        {edicion && estadoLista === 'cargando' && (
          <p role="status" className="mb-2 text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
            Revisando qué conceptos tienen las otras bolsas de la compañía…
          </p>
        )}
        {edicion && estadoLista === 'error' && (
          <p className="mb-2 text-xs" style={{ color: 'var(--color-text-secondary)' }}>
            No pudimos revisar las otras bolsas de la compañía. Puedes guardar igual: si un concepto ya está en otra, te lo diremos al guardar.{' '}
            <button type="button" className={ENLACE} style={{ color: 'var(--color-action)' }}
              onClick={() => setReintentoLista((n) => n + 1)}>
              Reintentar
            </button>
          </p>
        )}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {CONCEPTOS_BOLSA_COMPANIA.map((c) => {
            const ocupante = ocupantes.get(c);
            const marcado = conceptos.has(c);
            const bloqueado = !!ocupante && !marcado;
            const idPor = `${idConcepto}-${c}`;
            return (
              <div key={c} data-testid={`concepto-${c}`}>
                <label
                  className={bloqueado
                    ? 'flex cursor-default items-center gap-2 rounded-lg px-2 py-1.5 text-sm'
                    : 'flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-[var(--kit-hover)]'}
                  style={bloqueado ? { color: 'var(--color-text-secondary)' } : undefined}>
                  <input type="checkbox" className="flit-focus" checked={marcado} disabled={bloqueado}
                    aria-describedby={ocupante ? idPor : undefined} onChange={() => alternar(c)} />
                  <span>{CONCEPTO_BOLSA_LABEL[c]}</span>
                  {autogestionados.includes(c) && <StatusChip tone="neutral">Autogestionado</StatusChip>}
                </label>
                {ocupante && (
                  <p id={idPor} className="pb-1 pl-8 text-xs"
                    style={{ color: marcado ? 'var(--kit-rojo-texto)' : 'var(--color-text-secondary)' }}>
                    {marcado ? `Ya lo cubre «${ocupante.bolsaNombre}». Desmárcalo para guardar.` : (
                      <>
                        Ya lo cubre «{ocupante.bolsaNombre}».{' '}
                        <button type="button" className={ENLACE} style={{ color: 'var(--color-action)' }}
                          onClick={() => onVerBolsa(ocupante.bolsaId)}>
                          Ver esa bolsa
                        </button>
                      </>
                    )}
                  </p>
                )}
              </div>
            );
          })}
        </div>
        {tocado.conceptos && conceptos.size === 0 && !todosOcupadosCrear && (
          <p id={idErrorConceptos} className="mt-1 text-xs" style={{ color: 'var(--kit-rojo-texto)' }}>
            Marca al menos un concepto.
          </p>
        )}
      </fieldset>

      {todosOcupadosCrear && (
        <AvisoBolsa rol="status" testid="aviso-todos-ocupados">
          Todos los conceptos de {nombreCompania} ya están cubiertos por sus bolsas activas. Para crear otra, primero
          quita conceptos de una de ellas o inactívala.
        </AvisoBolsa>
      )}
      {demasOcupados && (
        <AvisoBolsa rol="status" testid="aviso-demas-ocupados">
          Los demás conceptos de {nombreCompania} ya están cubiertos por sus otras bolsas activas.
        </AvisoBolsa>
      )}

      {choques.length > 0 && (
        <div role="alert" data-testid="aviso-concepto-en-otra-bolsa" className="rounded-lg border px-3 py-2 text-sm"
          style={{ borderColor: 'var(--color-border)', background: 'var(--color-surface)', color: 'var(--kit-rojo-texto)' }}>
          <p>Estos conceptos ya los cubre otra bolsa activa de la compañía. Desmárcalos para guardar:</p>
          <ul className="mt-1 list-disc pl-5">
            {choques.map((s) => (
              <li key={s.concepto}>
                {CONCEPTO_BOLSA_LABEL[s.concepto]} — en «{s.bolsaNombre}» ·{' '}
                <button type="button" className={ENLACE} style={{ color: 'var(--color-action)' }}
                  onClick={() => onVerBolsa(s.bolsaId)}>
                  Ver esa bolsa
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {!edicion && campoNombre}

      {aviso && <AvisoAutogestion texto={aviso} verClientes={verClientes} />}

      {error && <p role="alert" className="text-sm" style={{ color: 'var(--kit-rojo-texto)' }}>{error}</p>}

      <Pie>
        <GradientButton variant="alerta" type="button" onClick={onClose}>Cancelar</GradientButton>
        <GradientButton type="submit" disabled={!puedeGuardar}>
          {edicion ? (enviando ? 'Guardando…' : 'Guardar cambios') : (enviando ? 'Creando…' : 'Crear bolsa')}
        </GradientButton>
      </Pie>
    </form>
  );
}

/** Aviso informativo del formulario (no es error). */
function AvisoBolsa({ rol, testid, children }: { rol: 'status' | 'note'; testid: string; children: React.ReactNode }) {
  return (
    <div role={rol} data-testid={testid}
      className="flex items-start gap-2 rounded-lg border px-3 py-2 text-sm"
      style={{ borderColor: 'var(--color-border)', background: 'var(--color-surface)', color: 'var(--color-text-secondary)' }}>
      <Icono nombre="exclamacion" size={16} className="mt-0.5 shrink-0" />
      <p className="min-w-0">{children}</p>
    </div>
  );
}

/** Aviso de autogestión (AC10). `role="note"`: informa, no es un error. Lo reutiliza el detalle. */
export function AvisoAutogestion({ texto, verClientes }: { texto: string; verClientes: boolean }) {
  return (
    <div role="note" data-testid="aviso-autogestion"
      className="flex items-start gap-2 rounded-lg border px-3 py-2 text-sm"
      style={{ borderColor: 'var(--color-border)', background: 'var(--color-surface)', color: 'var(--color-text-secondary)' }}>
      <Icono nombre="exclamacion" size={16} className="mt-0.5 shrink-0" />
      <p className="min-w-0">
        {texto}{' '}
        {verClientes ? (
          <Link to="/clients" className={ENLACE} style={{ color: 'var(--color-action)' }}>
            Cambiarlo en Clientes y proveedores
          </Link>
        ) : (
          'Lo cambia Operaciones en Clientes y proveedores.'
        )}
      </p>
    </div>
  );
}
