// Maqueta — `/flito/informes/modelos`: lista de modelos + crear/editar (panel lateral) + eliminar (Épica #14911, PR b).
import { useEffect, useId, useRef, useState } from 'react';
import PageHeaderCard from '@/components/flit/PageHeaderCard';
import DataTable, { type ColumnaTabla } from '@/components/flit/DataTable';
import FlitModal from '@/components/flit/FlitModal';
import FlitSwitch from '@/components/flit/FlitSwitch';
import InlineAlert from '@/components/flit/InlineAlert';
import { MenuFila } from '@/components/flit/MenuFila';
import GradientButton, { claseBoton } from '@/components/flit/GradientButton';
import { flitInp } from '@/components/flit/flitPageKit';
import { Icono } from '@/components/flit/kit/Icono';
import { toastOk } from '@/components/flit/ToastFlito';
import type { EstadoUi } from '@/components/flit/Cargador';
import { ENVOLTURA } from './piezas';
import { espera, etiquetaSeccion, fecha, INDICADORES, MODELOS, PUEDE, SECCIONES, VISTA, type Modelo } from './mocks';

type Edicion = { modo: 'nuevo' } | { modo: 'editar' | 'ver'; modelo: Modelo };

export default function Modelos() {
  const [modelos, setModelos] = useState<Modelo[]>(VISTA === 'modelos-vacio' ? [] : MODELOS);
  const [status, setStatus] = useState<EstadoUi>('loading');
  const [edicion, setEdicion] = useState<Edicion | null>(
    VISTA === 'modelo-nuevo' || VISTA === 'modelo-duplicado' ? { modo: 'nuevo' }
      : VISTA === 'modelo-editar' ? { modo: PUEDE.gestionarModelos ? 'editar' : 'ver', modelo: MODELOS[1] } : null);
  const [eliminar, setEliminar] = useState<Modelo | null>(
    VISTA === 'modelo-eliminar' ? MODELOS[2] : VISTA === 'modelo-eliminar-c' ? { ...MODELOS[0], programaciones: 2 } : null);
  const disparador = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (VISTA === 'modelos-cargando') return;
    void espera(350).then(() => setStatus(VISTA === 'modelos-error' ? 'error' : modelos.length ? 'ready' : 'empty'));
  }, [modelos.length]);

  const abrir = (e: Edicion) => { disparador.current = document.activeElement as HTMLElement; setEdicion(e); };

  const columnas: ColumnaTabla<Modelo>[] = [
    { key: 'nombre', header: 'Modelo', render: (m) => (
      <div className="min-w-0">
        <span className="font-semibold text-[color:var(--color-heading)]">{m.nombre}</span>
        <span className="block text-xs text-[color:var(--color-text-secondary)]">
          {m.secciones.length} secciones: {m.secciones.filter((s) => s !== 'portada').slice(0, 3).map(etiquetaSeccion).join(', ')}{m.secciones.length > 4 ? '…' : ''}
        </span>
      </div>
    ) },
    { key: 'revision', header: 'Requiere revisión', render: (m) => (m.requiereRevision ? 'Sí' : 'No') },
    { key: 'programacion', header: 'Permite programación', render: (m) => (m.permiteProgramacion ? 'Sí' : 'No') },
    { key: 'actualizado', header: 'Actualizado', render: (m) => (
      <span className="text-[color:var(--color-text-secondary)]">{fecha(m.actualizadoEn)}<span className="block text-xs">{m.actualizadoPor}</span></span>
    ) },
    { key: 'acciones', header: <span className="sr-only">Acciones</span>, acciones: true, render: (m) => (PUEDE.gestionarModelos ? (
      <MenuFila etiqueta={`Acciones de ${m.nombre}`} opciones={[
        { id: 'editar', texto: 'Editar', onElegir: () => abrir({ modo: 'editar', modelo: m }) },
        { id: 'eliminar', texto: 'Eliminar', tono: 'peligro', onElegir: () => setEliminar(m) },
      ]} />
    ) : (
      <button type="button" className={claseBoton('secondary', 'sm')} aria-label={`Ver el modelo ${m.nombre}`} onClick={() => abrir({ modo: 'ver', modelo: m })}>Ver</button>
    )) },
  ];

  return (
    <div className={ENVOLTURA}>
      <PageHeaderCard title="Modelos de informe" icono="reportes-detallados" miga={[{ etiqueta: 'Informes', to: '/flito/informes' }]}
        subtitle="Qué secciones lleva cada informe, si hay que revisarlo antes de enviarlo y si se puede programar."
        actions={PUEDE.gestionarModelos ? (
          <button type="button" className={claseBoton('primary')} onClick={() => abrir({ modo: 'nuevo' })}><Icono nombre="mas" size={18} /> Nuevo modelo</button>
        ) : undefined} />

      <section className="card m-0!" aria-label="Lista de modelos">
        <DataTable<Modelo> ariaLabel="Modelos de informe" columnas={columnas} filas={modelos} getKey={(m) => m.id} status={status}
          onRetry={() => setStatus('ready')}
          onFilaClick={(m) => abrir({ modo: PUEDE.gestionarModelos ? 'editar' : 'ver', modelo: m })}
          errorMessage="No pudimos cargar los modelos. Intente de nuevo."
          emptyMessage="Todavía no hay modelos de informe."
          emptyDetalle={PUEDE.gestionarModelos
            ? 'Cree el primero con «Nuevo modelo»: elija sus secciones y si requiere revisión.'
            : 'Cuando un administrador cree un modelo, aparecerá aquí.'} />
      </section>

      {edicion && (
        <EditorModelo edicion={edicion} restoreFocus={disparador} onCerrar={() => setEdicion(null)}
          onGuardado={(m, nuevo) => {
            setModelos((xs) => (nuevo ? [m, ...xs] : xs.map((x) => (x.id === m.id ? m : x))));
            setEdicion(null);
            toastOk(nuevo ? `Modelo «${m.nombre}» creado.` : `Modelo «${m.nombre}» guardado.`);
          }} />
      )}
      {eliminar && (
        <ModalEliminar modelo={eliminar} onCerrar={() => setEliminar(null)}
          onEliminado={() => { setModelos((xs) => xs.filter((x) => x.id !== eliminar.id)); toastOk(`Modelo «${eliminar.nombre}» eliminado.`); setEliminar(null); }} />
      )}
    </div>
  );
}

function EditorModelo({ edicion, onCerrar, onGuardado, restoreFocus }: {
  edicion: Edicion; onCerrar: () => void; onGuardado: (m: Modelo, nuevo: boolean) => void; restoreFocus: React.RefObject<HTMLElement | null>;
}) {
  const base = edicion.modo === 'nuevo' ? null : edicion.modelo;
  const lectura = edicion.modo === 'ver';
  const [nombre, setNombre] = useState(VISTA === 'modelo-duplicado' ? 'Resumen ejecutivo' : base?.nombre ?? '');
  const [secciones, setSecciones] = useState<string[]>(base?.secciones ?? ['portada', 'indicadores', 'vision_general', 'hallazgos', 'notas']);
  const [indicadores, setIndicadores] = useState<string[]>(base?.indicadores ?? ['creados', 'aprobados', 'tasa', 'mediana']);
  const [revision, setRevision] = useState(base?.requiereRevision ?? true);
  const [programacion, setProgramacion] = useState(base?.permiteProgramacion ?? false);
  const [errores, setErrores] = useState<{ nombre?: string; secciones?: string; indicadores?: string }>(
    VISTA === 'modelo-duplicado' ? { nombre: 'Ya existe un modelo con este nombre. Use otro.' } : {});
  const [guardando, setGuardando] = useState(false);
  const id = useId();
  const conKpis = secciones.includes('indicadores');

  const alternar = (lista: string[], set: (v: string[]) => void, clave: string) =>
    set(lista.includes(clave) ? lista.filter((x) => x !== clave) : [...lista, clave]);

  const guardar = async () => {
    const e = {
      nombre: !nombre.trim() ? 'Escriba el nombre del modelo.'
        : MODELOS.some((m) => m.id !== base?.id && m.nombre.toLowerCase() === nombre.trim().toLowerCase()) ? 'Ya existe un modelo con este nombre. Use otro.' : undefined,
      secciones: secciones.filter((s) => s !== 'portada').length === 0 ? 'Elija al menos una sección además de la portada.' : undefined,
      indicadores: conKpis && indicadores.length === 0 ? 'Elija al menos un indicador o quite la sección «Indicadores clave».' : undefined,
    };
    setErrores(e);
    if (e.nombre || e.secciones || e.indicadores) return;
    setGuardando(true);
    await espera(700);
    onGuardado({
      id: base?.id ?? `m${Date.now()}`, nombre: nombre.trim(), secciones: SECCIONES.map((s) => s.clave).filter((c) => secciones.includes(c)),
      indicadores: conKpis ? indicadores : [], requiereRevision: revision, permiteProgramacion: programacion,
      programaciones: base?.programaciones ?? 0, actualizadoEn: '2026-12-11', actualizadoPor: 'Operador Demo',
    }, !base);
  };

  const titulo = edicion.modo === 'nuevo' ? 'Nuevo modelo' : lectura ? (base?.nombre ?? 'Modelo') : 'Editar modelo';
  const casilla = 'mt-0.5 h-4 w-4 shrink-0 accent-[var(--kit-azul)]';

  return (
    <FlitModal title={titulo} lateral onClose={onCerrar} restoreFocusRef={restoreFocus} cierreBloqueado={guardando} antetitulo="Modelo de informe">
      <form className="flex min-h-0 flex-1 flex-col" noValidate onSubmit={(ev) => { ev.preventDefault(); void guardar(); }}>
        <fieldset disabled={lectura || guardando} className="m-0 flex min-w-0 flex-col gap-5 overflow-y-auto border-0 p-4 sm:p-5">
          <legend className="sr-only">Datos del modelo</legend>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-nombre`} className="text-[0.8125rem] font-semibold">Nombre</label>
            <input id={`${id}-nombre`} className={flitInp} value={nombre} maxLength={80} aria-invalid={!!errores.nombre || undefined}
              aria-describedby={errores.nombre ? `${id}-nombre-e` : undefined} onChange={(e) => { setNombre(e.target.value); setErrores((x) => ({ ...x, nombre: undefined })); }} />
            {errores.nombre && <p id={`${id}-nombre-e`} role="alert" className="m-0 text-xs font-medium text-[color:var(--flit-danger-ink)]">{errores.nombre}</p>}
          </div>

          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0" aria-describedby={errores.secciones ? `${id}-sec-e` : undefined}>
            <legend className="mb-1 text-[0.8125rem] font-semibold">Secciones del PDF</legend>
            <p className="m-0 text-xs text-[color:var(--color-text-secondary)]">Salen en este orden. Nunca muestran datos por persona.</p>
            {SECCIONES.map((s) => (
              <label key={s.clave} className="flex cursor-pointer items-start gap-2.5 rounded-[9px] px-2 py-1.5 transition-colors hover:bg-[var(--kit-hover)] has-[:disabled]:cursor-default">
                <input type="checkbox" className={casilla} checked={s.fija || secciones.includes(s.clave)} disabled={s.fija}
                  onChange={() => { alternar(secciones, setSecciones, s.clave); setErrores((x) => ({ ...x, secciones: undefined, indicadores: undefined })); }} />
                <span className="min-w-0 text-sm">
                  <span className="font-medium">{s.etiqueta}</span>
                  <span className="block text-xs text-[color:var(--color-text-secondary)]">
                    {s.fija ? 'Siempre sale: lleva el cliente y el periodo.' : s.sinFuente ? `Hoy sale «Sin dato en FLITO». ${s.sinFuente}` : s.descripcion}
                  </span>
                </span>
              </label>
            ))}
            {errores.secciones && <p id={`${id}-sec-e`} role="alert" className="m-0 text-xs font-medium text-[color:var(--flit-danger-ink)]">{errores.secciones}</p>}
          </fieldset>

          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0" disabled={!conKpis || lectura || guardando}>
            <legend className="mb-1 text-[0.8125rem] font-semibold">Indicadores clave</legend>
            {!conKpis && <p className="m-0 text-xs text-[color:var(--color-text-secondary)]">Marque la sección «Indicadores clave» para elegirlos.</p>}
            <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
              {INDICADORES.map((i) => (
                <label key={i.clave} className="flex cursor-pointer items-start gap-2.5 rounded-[9px] px-2 py-1.5 text-sm transition-colors hover:bg-[var(--kit-hover)] has-[:disabled]:cursor-default has-[:disabled]:opacity-60">
                  <input type="checkbox" className={casilla} checked={conKpis && indicadores.includes(i.clave)}
                    onChange={() => { alternar(indicadores, setIndicadores, i.clave); setErrores((x) => ({ ...x, indicadores: undefined })); }} />
                  {i.etiqueta}
                </label>
              ))}
            </div>
            {errores.indicadores && <p role="alert" className="m-0 text-xs font-medium text-[color:var(--flit-danger-ink)]">{errores.indicadores}</p>}
          </fieldset>

          <div className="flex flex-col gap-4 border-t border-[color:var(--color-border)] pt-4">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="m-0 text-sm font-medium" aria-hidden="true">Requiere revisión</p>
                <p id={`${id}-rev`} className="m-0 text-xs text-[color:var(--color-text-secondary)]">El informe queda «Por revisar» hasta que alguien lo confirme. Los programados siempre quedan por revisar.</p>
              </div>
              <FlitSwitch checked={revision} onToggle={setRevision} etiqueta="Requiere revisión" describedBy={`${id}-rev`} ocupado={lectura || guardando} />
            </div>
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="m-0 text-sm font-medium" aria-hidden="true">Permite programación</p>
                <p id={`${id}-prog`} className="m-0 text-xs text-[color:var(--color-text-secondary)]">Se podrá usar para generar informes automáticos cada día, mes, trimestre, semestre o año.</p>
              </div>
              <FlitSwitch checked={programacion} onToggle={setProgramacion} etiqueta="Permite programación" describedBy={`${id}-prog`} ocupado={lectura || guardando} />
            </div>
          </div>

          {base && !lectura && (
            <InlineAlert tono="info">Los cambios aplican a los informes que se generen desde ahora. Los ya generados no cambian.</InlineAlert>
          )}
        </fieldset>

        <div className="mt-auto flex flex-wrap gap-2 border-t border-[color:var(--color-border)] p-4 sm:p-5">
          {lectura ? (
            <button type="button" className={claseBoton('secondary')} onClick={onCerrar}>Cerrar</button>
          ) : (
            <>
              <GradientButton type="submit" ocupado={guardando}>{guardando ? 'Guardando…' : edicion.modo === 'nuevo' ? 'Crear modelo' : 'Guardar cambios'}</GradientButton>
              <button type="button" className={claseBoton('ghost')} disabled={guardando} onClick={onCerrar}>Cancelar</button>
            </>
          )}
        </div>
      </form>
    </FlitModal>
  );
}

function ModalEliminar({ modelo, onCerrar, onEliminado }: { modelo: Modelo; onCerrar: () => void; onEliminado: () => void }) {
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState(false);
  const n = modelo.programaciones;
  return (
    <FlitModal title="¿Eliminar este modelo?" onClose={onCerrar} cierreBloqueado={ocupado} icono="papelera">
      <div className="flex flex-col gap-3 p-4 text-sm sm:p-5">
        <p className="m-0">Va a eliminar <strong>«{modelo.nombre}»</strong>. Ya no se podrá elegir para informes nuevos.</p>
        <p className="m-0 text-[color:var(--color-text-secondary)]">Los informes que ya se generaron con él no cambian: guardan una copia del modelo.</p>
        {n > 0 ? (
          <InlineAlert tono="warn">
            {n === 1 ? '1 programación usa este modelo: quedará sin modelo y no generará informes' : `${n} programaciones usan este modelo: quedarán sin modelo y no generarán informes`} hasta que les asigne otro.
          </InlineAlert>
        ) : (
          <p className="m-0 text-[color:var(--color-text-secondary)]">Ninguna programación lo usa.</p>
        )}
        {error && <InlineAlert tono="danger">No pudimos eliminar el modelo. Intente de nuevo.</InlineAlert>}
        <div className="mt-2 flex flex-wrap gap-2">
          <GradientButton variant="alerta" ocupado={ocupado} onClick={async () => { setOcupado(true); setError(false); await espera(600); onEliminado(); }}>
            {ocupado ? 'Eliminando…' : 'Eliminar modelo'}
          </GradientButton>
          <button type="button" className={claseBoton('ghost')} disabled={ocupado} onClick={onCerrar}>Cancelar</button>
        </div>
      </div>
    </FlitModal>
  );
}
