// Épica #14911 (ADR-0061) — Tarjeta «Su día en Operaciones» al final de la ficha Cliente 360 (diseño §2.8 Opción 2,
// UX `docs/ux/epica-14911-informes.md` §8; maqueta aprobada `SuDia.tsx`).
//
// D-b11: las filas «FLITO lo hace» llegan derivadas de la configuración real (cabeza + hijas de la concesión, cada una
// con su `compania`; las pausadas no llegan) y son de solo lectura; las de Operaciones son solo de la compañía abierta, con
// responsable siempre «operaciones», y se editan solo con `clients.clientes_360.rutina_editar`. Subir/Bajar solo
// entre tareas de Operaciones a la misma hora. Si las automáticas fallan, las manuales se ven y se editan igual.
// D-b12: 30 tareas por compañía y 160 caracteres por tarea (422 `RUTINA_LLENA`).
import { useCallback, useEffect, useId, useRef, useState, type RefObject } from 'react';
import { Link } from 'react-router-dom';
import {
  FILAS_RUTINA_MAX, FUNCION_CLIENTES_360_RUTINA_EDITAR, FUNCION_INFORMES_PROGRAMACIONES_GESTIONAR, TAREA_RUTINA_MAX,
  type FilaRutinaAutomatica, type FilaRutinaCliente360, type RutinaCliente360,
} from '@operaciones/shared-types';
import StatusChip from '../../components/flit/StatusChip';
import FlitModal from '../../components/flit/FlitModal';
import InlineAlert from '../../components/flit/InlineAlert';
import { MenuFila, type OpcionMenuFila } from '../../components/flit/MenuFila';
import GradientButton, { claseBoton } from '../../components/flit/GradientButton';
import { flitInp } from '../../components/flit/flitPageKit';
import { Icono } from '../../components/flit/kit/Icono';
import { toastError, toastOk } from '../../components/flit/ToastFlito';
import { ChipHoy, ErrorBloque, Esqueleto, Tarjeta } from '../../components/torre-cliente/piezas';
import { useAuth } from '../../lib/auth';
import { hasPage } from '../../lib/permissions';
import { borrarFilaRutina, errorRutina, guardarFilaRutina, listarRutina } from '../../lib/clientes360';

type Fila =
  | { tipo: 'flito'; clave: string; hora: string; tarea: string; origen: FilaRutinaAutomatica['origen']; compania: FilaRutinaAutomatica['compania'] }
  | { tipo: 'operaciones'; clave: string; hora: string; tarea: string; fila: FilaRutinaCliente360 };
type Estado = { tipo: 'cargando' } | { tipo: 'error' } | { tipo: 'ok'; r: RutinaCliente360 };

const hhmm = (h: string) => `${Number(h.slice(0, 2))}:${h.slice(3, 5)}`;
const COPY_LLENA = `Llegó al máximo de ${FILAS_RUTINA_MAX} tareas. Elimine alguna para añadir otra.`;

/** Por hora; a la misma hora, primero «FLITO lo hace» y luego Operaciones por su `orden`. */
function filasOrdenadas(r: RutinaCliente360): Fila[] {
  const auto: Fila[] = r.automaticas.estado === 'ok'
    ? r.automaticas.datos.map((a, i) => ({ tipo: 'flito', clave: `a${i}`, hora: a.hora, tarea: a.tarea, origen: a.origen, compania: a.compania }))
    : [];
  const manuales: Fila[] = r.manuales.map((f) => ({ tipo: 'operaciones', clave: f.id, hora: f.hora, tarea: f.tarea, fila: f }));
  const orden = (f: Fila) => (f.tipo === 'flito' ? -1 : f.fila.orden);
  return [...auto, ...manuales].sort((a, b) => a.hora.localeCompare(b.hora) || orden(a) - orden(b));
}

export default function SuDiaOperaciones({ clienteId, clienteNombre }: { clienteId: number; clienteNombre: string }) {
  const { user, hasFuncion } = useAuth();
  const puedeEditar = hasFuncion(FUNCION_CLIENTES_360_RUTINA_EDITAR);
  const veConfigEnvios = hasPage(user, 'flito_envios_config');
  // (c) UX §19 / N-c3: «Programaciones de informes» enlaza solo con permiso de programar; sin él, texto plano.
  const veProgramaciones = hasFuncion(FUNCION_INFORMES_PROGRAMACIONES_GESTIONAR);
  const [estado, setEstado] = useState<Estado>({ tipo: 'cargando' });
  const [editando, setEditando] = useState<FilaRutinaCliente360 | 'nueva' | null>(null);
  const [borrando, setBorrando] = useState<FilaRutinaCliente360 | null>(null);
  const [moviendo, setMoviendo] = useState(false);
  const disparador = useRef<HTMLElement | null>(null);
  const secuencia = useRef(0);

  const cargar = useCallback((conEsqueleto = true) => {
    const n = ++secuencia.current;
    if (conEsqueleto) setEstado({ tipo: 'cargando' });
    listarRutina(clienteId)
      .then((r) => {
        if (n !== secuencia.current) return;
        // Una respuesta sin la forma del contrato es un error del bloque, no un cuelgue de toda la ficha.
        setEstado(Array.isArray(r?.manuales) && r.automaticas ? { tipo: 'ok', r } : { tipo: 'error' });
      })
      .catch(() => { if (n === secuencia.current) setEstado({ tipo: 'error' }); });
  }, [clienteId]);
  useEffect(() => { cargar(); }, [cargar]);

  const abrir = (f: FilaRutinaCliente360 | 'nueva') => { disparador.current = document.activeElement as HTMLElement | null; setEditando(f); };

  const r = estado.tipo === 'ok' ? estado.r : null;
  const manuales = r?.manuales ?? [];
  const filas = r ? filasOrdenadas(r) : [];
  const nFlito = filas.filter((f) => f.tipo === 'flito').length;
  const llena = manuales.length >= FILAS_RUTINA_MAX;
  const mismaHora = (hora: string) => manuales.filter((x) => x.hora === hora).sort((a, b) => a.orden - b.orden);

  // Intercambia el `orden` con la vecina de la misma hora (dos escrituras) y recarga.
  const mover = async (f: FilaRutinaCliente360, d: -1 | 1) => {
    const grupo = mismaHora(f.hora);
    const otra = grupo[grupo.findIndex((x) => x.id === f.id) + d];
    if (!otra || moviendo) return;
    setMoviendo(true);
    try {
      const ordenF = f.orden === otra.orden ? f.orden + d : otra.orden;
      await guardarFilaRutina(clienteId, { id: f.id, hora: f.hora, tarea: f.tarea, responsable: 'operaciones', orden: ordenF });
      await guardarFilaRutina(clienteId, { id: otra.id, hora: otra.hora, tarea: otra.tarea, responsable: 'operaciones', orden: f.orden });
    } catch {
      toastError('No pudimos cambiar el orden de la tarea. Intente de nuevo.');
    } finally {
      setMoviendo(false);
      cargar(false);
    }
  };

  const puedeAnadir = puedeEditar && estado.tipo === 'ok';
  const extremo = (
    <div className="flex flex-wrap items-center gap-2">
      <ChipHoy />
      {puedeAnadir && (
        <button type="button" className={claseBoton('secondary', 'sm')} disabled={llena}
          aria-describedby={llena ? 'su-dia-llena' : undefined} onClick={() => abrir('nueva')}>
          <Icono nombre="mas" size={16} /> Añadir tarea
        </button>
      )}
    </div>
  );

  let cuerpo;
  if (estado.tipo === 'cargando') cuerpo = <Esqueleto alto={200} etiqueta="Cargando su día en Operaciones" />;
  else if (estado.tipo === 'error') cuerpo = <ErrorBloque motivo="no_disponible" alReintentar={() => cargar()} />;
  else {
    const errorAuto = r?.automaticas.estado === 'error';
    cuerpo = (
      <>
        {llena && puedeEditar && <p id="su-dia-llena" className="m-0 text-xs text-[color:var(--color-text-secondary)]">{COPY_LLENA}</p>}
        {errorAuto && (
          <InlineAlert tono="warn" accion={<button type="button" className={claseBoton('secondary', 'sm')} onClick={() => cargar(false)}>Reintentar</button>}>
            No pudimos cargar las tareas que FLITO hace solo. Por ahora se ven solo las de Operaciones.
          </InlineAlert>
        )}
        {filas.length === 0 ? (
          <div className="flex flex-col gap-1 py-2">
            <p className="m-0 text-sm font-medium">Todavía no hay una rutina para este cliente.</p>
            <p className="m-0 text-sm text-[color:var(--color-text-secondary)]">
              {puedeEditar
                ? 'Añada las tareas que Operaciones hace cada día con él. Las que FLITO hace solo aparecen aquí sin que las escriba.'
                : 'Cuando Operaciones registre su rutina, aparecerá aquí.'}
            </p>
          </div>
        ) : (
          <ul className="m-0 flex list-none flex-col p-0" aria-label={`Rutina diaria de ${clienteNombre}`}>
            {filas.map((f) => {
              let menu = null;
              if (f.tipo === 'operaciones' && puedeEditar) {
                const grupo = mismaHora(f.hora);
                const pos = grupo.findIndex((x) => x.id === f.fila.id);
                const sola = grupo.length < 2 ? 'Solo se ordena entre tareas a la misma hora.' : undefined;
                const opciones: OpcionMenuFila[] = [
                  { id: 'editar', texto: 'Editar', onElegir: () => abrir(f.fila) },
                  { id: 'subir', texto: 'Subir', cierra: false, onElegir: () => void mover(f.fila, -1),
                    deshabilitada: moviendo || !!sola || pos === 0,
                    motivo: sola ?? (pos === 0 ? `Ya es la primera de las ${hhmm(f.hora)}.` : undefined) },
                  { id: 'bajar', texto: 'Bajar', cierra: false, onElegir: () => void mover(f.fila, 1),
                    deshabilitada: moviendo || !!sola || pos === grupo.length - 1,
                    motivo: sola ?? (pos === grupo.length - 1 ? `Ya es la última de las ${hhmm(f.hora)}.` : undefined) },
                  { id: 'eliminar', texto: 'Eliminar', tono: 'peligro', onElegir: () => setBorrando(f.fila) },
                ];
                menu = <MenuFila etiqueta={`Acciones de la tarea de las ${hhmm(f.hora)}: ${f.tarea}`} opciones={opciones} />;
              }
              return (
                <li key={f.clave} data-testid={f.tipo === 'flito' ? 'su-dia-flito' : 'su-dia-operaciones'}
                  className={`grid items-start gap-x-3 gap-y-1.5 border-t border-[color:var(--color-border)] py-3 first:border-t-0 sm:items-center ${puedeEditar
                    ? 'grid-cols-[3.75rem_minmax(0,1fr)_2.5rem] sm:grid-cols-[3.75rem_minmax(0,1fr)_auto_2.5rem]'
                    // Sin permiso no hay menú: no se reserva su columna (en 375 px apretaba el texto).
                    : 'grid-cols-[3.75rem_minmax(0,1fr)] sm:grid-cols-[3.75rem_minmax(0,1fr)_auto]'}`}>
                  <span className="text-sm font-semibold tabular-nums text-[color:var(--color-heading)]">{hhmm(f.hora)}</span>
                  <span className="min-w-0 break-words text-sm">
                    {f.tarea}
                    {f.tipo === 'flito' && (
                      <span className="block text-xs text-[color:var(--color-text-secondary)]">
                        {/* D-b11: la compañía de la fila (cabeza o hija), porque `tarea` ya no la nombra. */}
                        {f.origen === 'envio_soportes'
                          ? <>Lo configura {veConfigEnvios
                            ? <Link to={`/flito/envios/config/${f.compania.id}`} className="enlace-btn">Envío de soportes</Link>
                            : 'Envío de soportes'} · {f.compania.nombre}</>
                          : <>Lo configura {veProgramaciones
                            ? <Link to="/flito/informes/programaciones" className="enlace-btn">Programaciones de informes</Link>
                            : 'Programaciones de informes'} · {f.compania.nombre}</>}
                      </span>
                    )}
                  </span>
                  <span className="col-start-2 sm:col-start-auto">
                    {f.tipo === 'flito' ? <StatusChip tone="success">FLITO lo hace</StatusChip> : <StatusChip tone="neutral">Operaciones</StatusChip>}
                  </span>
                  {puedeEditar && <span className="col-start-3 row-start-1 justify-self-end sm:col-start-auto sm:row-start-auto">{menu}</span>}
                </li>
              );
            })}
          </ul>
        )}
        {filas.length > 0 && manuales.length === 0 && (
          <p className="m-0 text-xs text-[color:var(--color-text-secondary)]">Operaciones todavía no ha registrado sus tareas con este cliente.</p>
        )}
      </>
    );
  }

  return (
    <>
      <Tarjeta titulo="Su día en Operaciones" extremo={extremo}
        frase={filas.length ? `${nFlito} de ${filas.length} tareas las hace FLITO solo.` : 'Qué se hace cada día con este cliente y qué hace FLITO solo.'}>
        {cuerpo}
      </Tarjeta>
      {editando && (
        <ModalTarea clienteId={clienteId} clienteNombre={clienteNombre} fila={editando === 'nueva' ? null : editando}
          ordenNuevo={(hora) => Math.max(0, ...mismaHora(hora).map((x) => x.orden + 1))}
          restoreFocus={disparador} onCerrar={() => setEditando(null)}
          onGuardada={(nueva) => { setEditando(null); toastOk(nueva ? 'Tarea añadida.' : 'Tarea guardada.'); cargar(false); }}
          onDesaparecida={() => { setEditando(null); cargar(false); }} />
      )}
      {borrando && (
        <ModalBorrar clienteId={clienteId} clienteNombre={clienteNombre} fila={borrando}
          onCerrar={() => setBorrando(null)} onBorrada={() => { setBorrando(null); toastOk('Tarea eliminada.'); cargar(false); }} />
      )}
    </>
  );
}

function ModalTarea({ clienteId, clienteNombre, fila, ordenNuevo, onCerrar, onGuardada, onDesaparecida, restoreFocus }: {
  clienteId: number; clienteNombre: string; fila: FilaRutinaCliente360 | null; ordenNuevo: (hora: string) => number;
  onCerrar: () => void; onGuardada: (nueva: boolean) => void; onDesaparecida: () => void; restoreFocus: RefObject<HTMLElement | null>;
}) {
  const [hora, setHora] = useState(fila?.hora ?? '');
  const [tarea, setTarea] = useState(fila?.tarea ?? '');
  const [errores, setErrores] = useState<{ hora?: string; tarea?: string }>({});
  const [fallo, setFallo] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const id = useId();

  const guardar = async () => {
    const e = { hora: !hora ? 'Indique la hora.' : undefined, tarea: !tarea.trim() ? 'Escriba la tarea.' : undefined };
    setErrores(e);
    setFallo(null);
    if (e.hora || e.tarea) return;
    setOcupado(true);
    try {
      // Una tarea que cambia de hora va al final de su nueva hora; si no, conserva su orden.
      const orden = fila && fila.hora === hora ? fila.orden : ordenNuevo(hora);
      await guardarFilaRutina(clienteId, { ...(fila ? { id: fila.id } : {}), hora, tarea: tarea.trim(), responsable: 'operaciones', orden });
      onGuardada(!fila);
    } catch (err) {
      const tipo = errorRutina(err);
      if (tipo === 'no_encontrada' && fila) {
        toastError('Esta tarea ya no existe: otra persona la eliminó.');
        onDesaparecida();
        return;
      }
      setFallo(tipo === 'llena' ? COPY_LLENA : 'No pudimos guardar la tarea. Intente de nuevo.');
      setOcupado(false);
    }
  };

  return (
    <FlitModal title={fila ? 'Editar tarea' : 'Añadir tarea'} antetitulo={clienteNombre} onClose={onCerrar} restoreFocusRef={restoreFocus} cierreBloqueado={ocupado}>
      <form className="flex flex-col gap-4 p-4 sm:p-5" noValidate onSubmit={(ev) => { ev.preventDefault(); void guardar(); }}>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-h`} className="text-[0.8125rem] font-semibold">Hora</label>
          <input id={`${id}-h`} type="time" step={300} className={`${flitInp} max-w-[10rem]`} value={hora} disabled={ocupado}
            aria-invalid={!!errores.hora || undefined} aria-describedby={errores.hora ? `${id}-h-e` : `${id}-h-a`}
            onChange={(e) => { setHora(e.target.value.slice(0, 5)); setErrores((x) => ({ ...x, hora: undefined })); }} />
          {errores.hora
            ? <p id={`${id}-h-e`} role="alert" className="m-0 text-xs font-medium text-[color:var(--flit-danger-ink)]">{errores.hora}</p>
            : <p id={`${id}-h-a`} className="m-0 text-xs text-[color:var(--color-text-secondary)]">Hora de Colombia. Se repite todos los días.</p>}
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-t`} className="text-[0.8125rem] font-semibold">Tarea</label>
          <input id={`${id}-t`} className={flitInp} value={tarea} maxLength={TAREA_RUTINA_MAX} disabled={ocupado}
            aria-invalid={!!errores.tarea || undefined} placeholder="Por ejemplo: Llamar al asesor por los trámites retenidos"
            aria-describedby={errores.tarea ? `${id}-t-e` : `${id}-t-a`} onChange={(e) => { setTarea(e.target.value); setErrores((x) => ({ ...x, tarea: undefined })); }} />
          {errores.tarea
            ? <p id={`${id}-t-e`} role="alert" className="m-0 text-xs font-medium text-[color:var(--flit-danger-ink)]">{errores.tarea}</p>
            : (
              <p id={`${id}-t-a`} className="m-0 flex justify-between gap-2 text-xs text-[color:var(--color-text-secondary)]">
                <span>La hace Operaciones.</span><span aria-live="polite" className="tabular-nums">{tarea.length} / {TAREA_RUTINA_MAX}</span>
              </p>
            )}
        </div>
        {fallo && <p role="alert" className="m-0 text-sm font-medium text-[color:var(--flit-danger-ink)]">{fallo}</p>}
        <div className="flex flex-wrap gap-2 pt-1">
          <GradientButton type="submit" ocupado={ocupado}>{ocupado ? 'Guardando…' : 'Guardar tarea'}</GradientButton>
          <button type="button" className={claseBoton('ghost')} disabled={ocupado} onClick={onCerrar}>Cancelar</button>
        </div>
      </form>
    </FlitModal>
  );
}

function ModalBorrar({ clienteId, clienteNombre, fila, onCerrar, onBorrada }: {
  clienteId: number; clienteNombre: string; fila: FilaRutinaCliente360; onCerrar: () => void; onBorrada: () => void;
}) {
  const [ocupado, setOcupado] = useState(false);
  const [fallo, setFallo] = useState(false);
  const borrar = async () => {
    setOcupado(true); setFallo(false);
    try {
      await borrarFilaRutina(clienteId, fila.id);
      onBorrada();
    } catch (err) {
      // Ya la había borrado otra persona: el resultado es el mismo.
      if (errorRutina(err) === 'no_encontrada') { onBorrada(); return; }
      setFallo(true);
      setOcupado(false);
    }
  };
  return (
    <FlitModal title="¿Eliminar esta tarea?" onClose={onCerrar} icono="papelera" cierreBloqueado={ocupado}>
      <div className="flex flex-col gap-3 p-4 text-sm sm:p-5">
        <p className="m-0 break-words">«{fila.tarea}», a las {hhmm(fila.hora)}, deja de aparecer en el día de {clienteNombre}.</p>
        {fallo && <InlineAlert tono="danger">No pudimos eliminar la tarea. Intente de nuevo.</InlineAlert>}
        <div className="flex flex-wrap gap-2">
          <GradientButton variant="alerta" ocupado={ocupado} onClick={() => void borrar()}>{ocupado ? 'Eliminando…' : 'Eliminar tarea'}</GradientButton>
          <button type="button" className={claseBoton('ghost')} disabled={ocupado} onClick={onCerrar}>Cancelar</button>
        </div>
      </div>
    </FlitModal>
  );
}
