// Épica #14911 (ADR-0061) — `/flito/informes/modelos`: lista de modelos de informe + panel lateral crear/editar +
// eliminar (UX `docs/ux/epica-14911-informes.md` §7; maqueta aprobada `Modelos.tsx`; diseño §3.10). Sin
// `informes.modelos.gestionar` la página es de lectura: sin «Nuevo modelo», sin menú por fila, botón «Ver».
import { useCallback, useEffect, useRef, useState } from 'react';
import { FUNCION_INFORMES_MODELOS_GESTIONAR, type ModeloInformeLista } from '@operaciones/shared-types';
import PageHeaderCard from '../components/flit/PageHeaderCard';
import DataTable, { type ColumnaTabla } from '../components/flit/DataTable';
import { MenuFila } from '../components/flit/MenuFila';
import { claseBoton } from '../components/flit/GradientButton';
import { Icono } from '../components/flit/kit/Icono';
import { toastOk } from '../components/flit/ToastFlito';
import type { EstadoUi } from '../components/flit/Cargador';
import { useAuth } from '../lib/auth';
import { listarModelosInforme } from '../lib/informes';
import { EditorModelo, ModalEliminarModelo, type EdicionModelo } from './informes/FormularioModelo';
import { ENVOLTURA, RUTA_INFORMES, etiquetaSeccion, fechaCorta, fechaBogota } from './informes/piezasInformes';

const porNombre = (a: ModeloInformeLista, b: ModeloInformeLista) => a.nombre.localeCompare(b.nombre, 'es');

export default function FlitoInformesModelos() {
  const { hasFuncion } = useAuth();
  const puedeGestionar = hasFuncion(FUNCION_INFORMES_MODELOS_GESTIONAR);
  const [modelos, setModelos] = useState<ModeloInformeLista[]>([]);
  const [status, setStatus] = useState<EstadoUi>('loading');
  const [edicion, setEdicion] = useState<EdicionModelo | null>(null);
  const [eliminar, setEliminar] = useState<ModeloInformeLista | null>(null);
  const disparador = useRef<HTMLElement | null>(null);

  const cargar = useCallback(() => {
    setStatus('loading');
    listarModelosInforme()
      .then((r) => { setModelos([...r.modelos].sort(porNombre)); setStatus(r.modelos.length ? 'ready' : 'empty'); })
      .catch(() => setStatus('error'));
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  const abrir = (e: EdicionModelo) => { disparador.current = document.activeElement as HTMLElement | null; setEdicion(e); };

  const columnas: ColumnaTabla<ModeloInformeLista>[] = [
    { key: 'nombre', header: 'Modelo', render: (m) => {
      const resto = m.secciones.filter((s) => s !== 'portada');
      return (
        <div className="min-w-0">
          <span className="font-semibold text-[color:var(--color-heading)]">{m.nombre}</span>
          <span className="block text-xs text-[color:var(--color-text-secondary)]">
            {m.secciones.length} {m.secciones.length === 1 ? 'sección' : 'secciones'}: {resto.slice(0, 3).map(etiquetaSeccion).join(', ')}{resto.length > 3 ? '…' : ''}
          </span>
        </div>
      );
    } },
    { key: 'revision', header: 'Requiere revisión', render: (m) => (m.requiereRevision ? 'Sí' : 'No') },
    { key: 'programacion', header: 'Permite programación', render: (m) => (m.permiteProgramacion ? 'Sí' : 'No') },
    { key: 'actualizado', header: 'Actualizado', render: (m) => (
      <span className="whitespace-nowrap text-[color:var(--color-text-secondary)]">{fechaCorta(fechaBogota(m.actualizadoEn))}</span>
    ) },
    { key: 'acciones', header: <span className="sr-only">Acciones</span>, acciones: true, render: (m) => (puedeGestionar ? (
      <MenuFila etiqueta={`Acciones de ${m.nombre}`} opciones={[
        { id: 'editar', texto: 'Editar', onElegir: () => abrir({ modo: 'editar', modelo: m }) },
        { id: 'eliminar', texto: 'Eliminar', tono: 'peligro', onElegir: () => setEliminar(m) },
      ]} />
    ) : (
      <button type="button" className={claseBoton('secondary', 'sm')} aria-label={`Ver el modelo ${m.nombre}`}
        onClick={(e) => { e.stopPropagation(); abrir({ modo: 'ver', modelo: m }); }}>
        Ver
      </button>
    )) },
  ];

  return (
    <div className={ENVOLTURA}>
      <PageHeaderCard title="Modelos de informe" icono="reportes-detallados" miga={[{ etiqueta: 'Informes', to: RUTA_INFORMES }]}
        subtitle="Qué secciones lleva cada informe, si hay que revisarlo antes de enviarlo y si se puede programar."
        actions={puedeGestionar ? (
          <button type="button" className={claseBoton('primary')} onClick={() => abrir({ modo: 'nuevo' })}>
            <Icono nombre="mas" size={18} /> Nuevo modelo
          </button>
        ) : undefined} />

      <section className="card m-0! min-w-0" aria-label="Lista de modelos">
        <DataTable<ModeloInformeLista> ariaLabel="Modelos de informe" columnas={columnas} filas={modelos} getKey={(m) => m.id} status={status}
          onRetry={cargar}
          onFilaClick={(m) => abrir({ modo: puedeGestionar ? 'editar' : 'ver', modelo: m })}
          errorMessage="No pudimos cargar los modelos. Intente de nuevo."
          emptyMessage="Todavía no hay modelos de informe."
          emptyDetalle={puedeGestionar
            ? 'Cree el primero con «Nuevo modelo»: elija sus secciones y si requiere revisión.'
            : 'Cuando un administrador cree un modelo, aparecerá aquí.'} />
      </section>

      {edicion && (
        <EditorModelo edicion={edicion} restoreFocus={disparador} onCerrar={() => setEdicion(null)}
          onGuardado={(m, nuevo) => {
            // El PUT/POST no trae `programaciones` (N3): un modelo nuevo no tiene; uno editado conserva la de la lista.
            setModelos((xs) => (nuevo ? [...xs, { ...m, programaciones: 0 }]
              : xs.map((x) => (x.id === m.id ? { ...m, programaciones: x.programaciones } : x))).sort(porNombre));
            setStatus('ready');
            setEdicion(null);
            toastOk(nuevo ? `Modelo «${m.nombre}» creado.` : `Modelo «${m.nombre}» guardado.`);
          }} />
      )}
      {eliminar && (
        <ModalEliminarModelo modelo={eliminar} onCerrar={() => setEliminar(null)}
          onEliminado={(n) => {
            const restantes = modelos.filter((x) => x.id !== eliminar.id);
            setModelos(restantes);
            setStatus(restantes.length ? 'ready' : 'empty');
            toastOk(n === 0 ? `Modelo «${eliminar.nombre}» eliminado.`
              : `Modelo «${eliminar.nombre}» eliminado. ${n === 1 ? '1 programación quedó' : `${n} programaciones quedaron`} sin modelo: asígneles otro para que vuelvan a generar informes.`);
            setEliminar(null);
          }} />
      )}
    </div>
  );
}
