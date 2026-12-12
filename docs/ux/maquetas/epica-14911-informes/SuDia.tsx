// Maqueta — tarjeta «Su día en Operaciones» dentro de la ficha Cliente 360 (Épica #14911, PR b; diseño §2.8,
// Opción 2 decidida). Filas «FLITO lo hace» derivadas (solo lectura, con su origen) + filas «Operaciones» editables
// con la acción `editar_rutina`. Se pinta al FINAL de la ficha; el resto de la ficha (PR a) no cambia.
import { useId, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import PageHeaderCard from '@/components/flit/PageHeaderCard';
import StatusChip from '@/components/flit/StatusChip';
import FlitModal from '@/components/flit/FlitModal';
import InlineAlert from '@/components/flit/InlineAlert';
import { MenuFila, type OpcionMenuFila } from '@/components/flit/MenuFila';
import GradientButton, { claseBoton } from '@/components/flit/GradientButton';
import { flitInp } from '@/components/flit/flitPageKit';
import { Icono } from '@/components/flit/kit/Icono';
import { toastOk } from '@/components/flit/ToastFlito';
import { ChipHoy, ErrorBloque, Esqueleto, Tarjeta } from '@/components/torre-cliente/piezas';
import { ENVOLTURA } from './piezas';
import { espera, PUEDE, RUTINA_FLITO, RUTINA_FLITO_C, RUTINA_OPERACIONES, VISTA, type FilaRutina } from './mocks';

const CLIENTE = 'Concesionario Demo Norte';
const hhmm = (h: string) => `${Number(h.slice(0, 2))}:${h.slice(3, 5)}`;
const ordenar = (xs: FilaRutina[]) =>
  [...xs].sort((a, b) => a.hora.localeCompare(b.hora) || (a.responsable === b.responsable ? a.orden - b.orden : a.responsable === 'flito' ? -1 : 1));

export default function FichaConSuDia() {
  const navegar = useNavigate();
  return (
    <div className={ENVOLTURA}>
      <PageHeaderCard title="Cliente 360" icono="flito-clientes"
        subtitle="Cómo va cada cliente: sus alertas, su operación del periodo y su día en Operaciones · actualizado hoy a las 10:42"
        actions={PUEDE.generar ? (
          <button type="button" className={claseBoton('primary')} onClick={() => navegar('/flito/informes/nuevo', { state: { clienteId: 401 } })}>
            <Icono nombre="mas" size={18} /> Nuevo informe
          </button>
        ) : undefined} />
      <section className="card m-0! flex flex-wrap items-center gap-2" aria-label="Cliente elegido">
        <h2 className="m-0 text-lg font-semibold text-[color:var(--color-heading)]">{CLIENTE}</h2>
        <StatusChip tone="warning">Requiere atención</StatusChip>
        <span className="text-xs text-[color:var(--color-text-secondary)]">Concesión · incluye 2 compañías hijas: Demo Norte Renting · Demo Norte Leasing</span>
      </section>
      <div className="rounded-[9px] border border-dashed border-[color:var(--color-border)] px-4 py-6 text-center text-sm text-[color:var(--color-text-secondary)]">
        Selector, alertas de hoy y operación del periodo: sin cambios (PR a, maqueta <code>epica-14911-ficha-360</code>).
      </div>
      <SuDia />
    </div>
  );
}

function SuDia() {
  const [manuales, setManuales] = useState<FilaRutina[]>(
    VISTA === 'su-dia-vacio' || VISTA === 'su-dia-solo-flito' ? [] : RUTINA_OPERACIONES);
  const derivadas = VISTA === 'su-dia-vacio' || VISTA === 'su-dia-error-flito' ? [] : VISTA === 'su-dia-c' ? [...RUTINA_FLITO_C, ...RUTINA_FLITO] : RUTINA_FLITO;
  const [editando, setEditando] = useState<FilaRutina | 'nueva' | null>(VISTA === 'su-dia-editar' ? RUTINA_OPERACIONES[1] : null);
  const [borrando, setBorrando] = useState<FilaRutina | null>(null);
  const disparador = useRef<HTMLElement | null>(null);

  const abrir = (f: FilaRutina | 'nueva') => { disparador.current = document.activeElement as HTMLElement; setEditando(f); };
  const filas = ordenar([...derivadas, ...manuales]);
  const nFlito = filas.filter((f) => f.responsable === 'flito').length;

  const mover = (f: FilaRutina, d: -1 | 1) => {
    const misma = manuales.filter((x) => x.hora === f.hora).sort((a, b) => a.orden - b.orden);
    const i = misma.findIndex((x) => x.id === f.id);
    const otro = misma[i + d];
    if (!otro) return;
    setManuales((xs) => xs.map((x) => (x.id === f.id ? { ...x, orden: otro.orden } : x.id === otro.id ? { ...x, orden: f.orden } : x)));
  };

  const extremo = (
    <div className="flex flex-wrap items-center gap-2">
      <ChipHoy />
      {PUEDE.editarRutina && VISTA !== 'su-dia-error' && VISTA !== 'su-dia-cargando' && (
        <button type="button" className={claseBoton('secondary', 'sm')} onClick={() => abrir('nueva')}><Icono nombre="mas" size={16} /> Añadir tarea</button>
      )}
    </div>
  );

  let cuerpo;
  if (VISTA === 'su-dia-cargando') cuerpo = <Esqueleto alto={200} etiqueta="Cargando su día en Operaciones" />;
  else if (VISTA === 'su-dia-error') cuerpo = <ErrorBloque motivo="no_disponible" alReintentar={() => undefined} />;
  else if (filas.length === 0) {
    cuerpo = (
      <div className="flex flex-col gap-1 py-2">
        <p className="m-0 text-sm font-medium">Todavía no hay una rutina para este cliente.</p>
        <p className="m-0 text-sm text-[color:var(--color-text-secondary)]">
          {PUEDE.editarRutina
            ? 'Añada las tareas que Operaciones hace cada día con él. Las que FLITO hace solo aparecen aquí sin que las escriba.'
            : 'Cuando Operaciones registre su rutina, aparecerá aquí.'}
        </p>
      </div>
    );
  } else {
    cuerpo = (
      <>
        {VISTA === 'su-dia-error-flito' && (
          <InlineAlert tono="warn" accion={<button type="button" className={claseBoton('secondary', 'sm')}>Reintentar</button>}>
            No pudimos cargar las tareas que FLITO hace solo. Por ahora se ven solo las de Operaciones.
          </InlineAlert>
        )}
        <ul className="m-0 flex list-none flex-col p-0" aria-label={`Rutina diaria de ${CLIENTE}`}>
          {filas.map((f) => {
            const mismaHora = manuales.filter((x) => x.hora === f.hora).sort((a, b) => a.orden - b.orden);
            const pos = mismaHora.findIndex((x) => x.id === f.id);
            const motivo = mismaHora.length < 2 ? 'Solo se ordena entre tareas a la misma hora.' : undefined;
            const opciones: OpcionMenuFila[] = [
              { id: 'editar', texto: 'Editar', onElegir: () => abrir(f) },
              { id: 'subir', texto: 'Subir', onElegir: () => mover(f, -1), deshabilitada: !!motivo || pos === 0, motivo: motivo ?? (pos === 0 ? 'Ya es la primera de las ' + hhmm(f.hora) + '.' : undefined), cierra: false },
              { id: 'bajar', texto: 'Bajar', onElegir: () => mover(f, 1), deshabilitada: !!motivo || pos === mismaHora.length - 1, motivo: motivo ?? (pos === mismaHora.length - 1 ? 'Ya es la última de las ' + hhmm(f.hora) + '.' : undefined), cierra: false },
              { id: 'eliminar', texto: 'Eliminar', tono: 'peligro', onElegir: () => setBorrando(f) },
            ];
            return (
              <li key={f.id} className="grid grid-cols-[3.75rem_minmax(0,1fr)_2.5rem] items-start gap-x-3 gap-y-1.5 border-t border-[color:var(--color-border)] py-3 first:border-t-0 sm:grid-cols-[3.75rem_minmax(0,1fr)_auto_2.5rem] sm:items-center">
                <span className="text-sm font-semibold tabular-nums text-[color:var(--color-heading)]">{hhmm(f.hora)}</span>
                <span className="min-w-0 text-sm">
                  {f.tarea}
                  {f.origen && (
                    <span className="block text-xs text-[color:var(--color-text-secondary)]">
                      {/* (c) Enlace al origen solo con permiso de verlo (envíos: `hasPage('flito_envios_config')`; informes: `informes.programar`); sin él, texto plano. */}
                      Lo configura{' '}
                      {f.origen.startsWith('Programaciones') && !PUEDE.programar
                        ? f.origen.split(' · ')[0]
                        : <Link to={f.origen.startsWith('Programaciones') ? '/flito/informes/programaciones' : '/flito/envios/config'} className="enlace-btn">{f.origen.split(' · ')[0]}</Link>}
                      {f.origen.includes(' · ') ? ` · ${f.origen.split(' · ')[1]}` : ''}
                    </span>
                  )}
                </span>
                <span className="col-start-2 sm:col-start-auto">
                  {f.responsable === 'flito' ? <StatusChip tone="success">FLITO lo hace</StatusChip> : <StatusChip tone="neutral">Operaciones</StatusChip>}
                </span>
                <span className="col-start-3 row-start-1 justify-self-end sm:col-start-auto sm:row-start-auto">
                  {f.responsable === 'operaciones' && PUEDE.editarRutina
                    ? <MenuFila etiqueta={`Acciones de la tarea de las ${hhmm(f.hora)}: ${f.tarea}`} opciones={opciones} />
                    : null}
                </span>
              </li>
            );
          })}
        </ul>
        {manuales.length === 0 && (
          <p className="m-0 text-xs text-[color:var(--color-text-secondary)]">Operaciones todavía no ha registrado sus tareas con este cliente.</p>
        )}
      </>
    );
  }

  return (
    <>
      <Tarjeta titulo="Su día en Operaciones" extremo={extremo}
        frase={filas.length && VISTA !== 'su-dia-error' && VISTA !== 'su-dia-cargando' ? `${nFlito} de ${filas.length} tareas las hace FLITO solo.` : 'Qué se hace cada día con este cliente y qué hace FLITO solo.'}>
        {cuerpo}
      </Tarjeta>
      {editando && (
        <ModalTarea fila={editando === 'nueva' ? null : editando} restoreFocus={disparador} onCerrar={() => setEditando(null)}
          onGuardar={(f) => {
            setManuales((xs) => (xs.some((x) => x.id === f.id) ? xs.map((x) => (x.id === f.id ? f : x)) : [...xs, f]));
            setEditando(null);
            toastOk(editando === 'nueva' ? 'Tarea añadida.' : 'Tarea guardada.');
          }} />
      )}
      {borrando && (
        <FlitModal title="¿Eliminar esta tarea?" onClose={() => setBorrando(null)} icono="papelera">
          <div className="flex flex-col gap-3 p-4 text-sm sm:p-5">
            <p className="m-0">«{borrando.tarea}», a las {hhmm(borrando.hora)}, deja de aparecer en el día de {CLIENTE}.</p>
            <div className="flex flex-wrap gap-2">
              <GradientButton variant="alerta" onClick={() => { setManuales((xs) => xs.filter((x) => x.id !== borrando.id)); setBorrando(null); toastOk('Tarea eliminada.'); }}>Eliminar tarea</GradientButton>
              <button type="button" className={claseBoton('ghost')} onClick={() => setBorrando(null)}>Cancelar</button>
            </div>
          </div>
        </FlitModal>
      )}
    </>
  );
}

function ModalTarea({ fila, onCerrar, onGuardar, restoreFocus }: {
  fila: FilaRutina | null; onCerrar: () => void; onGuardar: (f: FilaRutina) => void; restoreFocus: React.RefObject<HTMLElement | null>;
}) {
  const [hora, setHora] = useState(fila?.hora ?? '');
  const [tarea, setTarea] = useState(fila?.tarea ?? '');
  const [errores, setErrores] = useState<{ hora?: string; tarea?: string }>({});
  const [ocupado, setOcupado] = useState(false);
  const id = useId();
  const guardar = async () => {
    const e = { hora: !hora ? 'Indique la hora.' : undefined, tarea: !tarea.trim() ? 'Escriba la tarea.' : undefined };
    setErrores(e);
    if (e.hora || e.tarea) return;
    setOcupado(true);
    await espera(500);
    onGuardar({ id: fila?.id ?? `o${Date.now()}`, hora, tarea: tarea.trim(), responsable: 'operaciones', orden: fila?.orden ?? 99 });
  };
  return (
    <FlitModal title={fila ? 'Editar tarea' : 'Añadir tarea'} antetitulo={CLIENTE} onClose={onCerrar} restoreFocusRef={restoreFocus} cierreBloqueado={ocupado}>
      <form className="flex flex-col gap-4 p-4 sm:p-5" noValidate onSubmit={(ev) => { ev.preventDefault(); void guardar(); }}>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-h`} className="text-[0.8125rem] font-semibold">Hora</label>
          <input id={`${id}-h`} type="time" step={300} className={`${flitInp} max-w-[10rem]`} value={hora} aria-invalid={!!errores.hora || undefined}
            aria-describedby={errores.hora ? `${id}-h-e` : `${id}-h-a`} onChange={(e) => setHora(e.target.value)} />
          {errores.hora
            ? <p id={`${id}-h-e`} role="alert" className="m-0 text-xs font-medium text-[color:var(--flit-danger-ink)]">{errores.hora}</p>
            : <p id={`${id}-h-a`} className="m-0 text-xs text-[color:var(--color-text-secondary)]">Hora de Colombia. Se repite todos los días.</p>}
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-t`} className="text-[0.8125rem] font-semibold">Tarea</label>
          <input id={`${id}-t`} className={flitInp} value={tarea} maxLength={160} aria-invalid={!!errores.tarea || undefined}
            placeholder="Por ejemplo: Llamar al asesor por los trámites retenidos"
            aria-describedby={errores.tarea ? `${id}-t-e` : `${id}-t-a`} onChange={(e) => setTarea(e.target.value)} />
          {errores.tarea
            ? <p id={`${id}-t-e`} role="alert" className="m-0 text-xs font-medium text-[color:var(--flit-danger-ink)]">{errores.tarea}</p>
            : <p id={`${id}-t-a`} className="m-0 flex justify-between text-xs text-[color:var(--color-text-secondary)]"><span>La hace Operaciones.</span><span>{tarea.length} / 160</span></p>}
        </div>
        <div className="flex flex-wrap gap-2 pt-1">
          <GradientButton type="submit" ocupado={ocupado}>{ocupado ? 'Guardando…' : 'Guardar tarea'}</GradientButton>
          <button type="button" className={claseBoton('ghost')} disabled={ocupado} onClick={onCerrar}>Cancelar</button>
        </div>
      </form>
    </FlitModal>
  );
}
