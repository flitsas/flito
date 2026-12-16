// Épica #14911 (ADR-0061, PR c2) — `/flito/informes/programaciones`: pestaña «Programaciones» dentro de Informes
// (D-c8: mismo PageSlug `flito_informes`, sin entrada de menú; solo con `informes.programaciones.gestionar`). Lista +
// panel lateral de alta/edición + eliminar (UX `docs/ux/epica-14911-informes.md` §18; maqueta aprobada
// `Programaciones.tsx`).
//
// Ley 1581 / AGENTS §14: el filtro de cliente viaja en el BODY de `POST /programaciones/buscar`; la lista NO lleva
// direcciones (solo cuántos destinatarios). Las direcciones se leen al abrir una programación (`GET /programaciones/:id`).
// N-c2: el aviso de atención usa `requierenAtencion` (total SIN filtros, no cuenta `error_transitorio`).
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FUNCION_INFORMES_PROGRAMACIONES_GESTIONAR,
  type ModeloInformeLista, type PaginaProgramaciones, type ProgramacionInforme, type ProgramacionInformeResumen,
} from '@operaciones/shared-types';
import PageHeaderCard from '../components/flit/PageHeaderCard';
import Pestanas from '../components/flit/Pestanas';
import DataTable, { type ColumnaTabla } from '../components/flit/DataTable';
import InlineAlert from '../components/flit/InlineAlert';
import StatusChip from '../components/flit/StatusChip';
import { MenuFila } from '../components/flit/MenuFila';
import { claseBoton } from '../components/flit/GradientButton';
import { Icono } from '../components/flit/kit/Icono';
import { toastError, toastOk } from '../components/flit/ToastFlito';
import type { EstadoUi } from '../components/flit/Cargador';
import { Esqueleto } from '../components/torre-cliente/piezas';
import { useAuth } from '../lib/auth';
import {
  buscarProgramaciones, guardarProgramacion, listarClientesInforme, listarModelosInforme, obtenerProgramacion,
} from '../lib/informes';
import { ModalEliminarProgramacion, PanelProgramacion, type Edicion } from './informes/PanelProgramacion';
import {
  ComboCliente, ENVOLTURA, FRECUENCIAS_UI, PESTANAS_INFORMES, RESULTADOS_CORTE, RUTA_INFORMES, cuandoCorta, fechaCorta,
  fechaBogota, horaLarga, nDestinatarios, periodoInforme, type ClientesInforme,
} from './informes/piezasInformes';

const TAMANO = 25;
type Modelos = { tipo: 'cargando' } | { tipo: 'error' } | { tipo: 'ok'; modelos: ModeloInformeLista[] };

/** «5 ene 2027, 7:00 a. m.» del disparo (ISO con −05:00: su fecha ya es la de Bogotá). */
const cuandoProximo = (p: { proximoCorte: { disparo: string } | null; hora: number }) =>
  (p.proximoCorte ? `${fechaCorta(p.proximoCorte.disparo.slice(0, 10))}, ${horaLarga(p.hora)}` : '');

export default function FlitoInformesProgramaciones() {
  const { funciones, permisosError, hasFuncion } = useAuth();
  if (funciones === null && !permisosError) {
    return <div className={ENVOLTURA}><PageHeaderCard title="Informes" icono="reportes" /><Esqueleto alto={320} etiqueta="Cargando" /></div>;
  }
  if (!hasFuncion(FUNCION_INFORMES_PROGRAMACIONES_GESTIONAR)) {
    return (
      <div className={ENVOLTURA}>
        <PageHeaderCard title="Informes" icono="reportes" />
        <InlineAlert tono="info" titulo="No tiene permiso para programar informes.">
          Puede consultar los informes en Informes. Si necesita programar uno, pídale el permiso a un administrador.
        </InlineAlert>
      </div>
    );
  }
  return <Programaciones />;
}

function Programaciones() {
  const navegar = useNavigate();
  const [clienteId, setClienteId] = useState<number | null>(null);
  const [pagina, setPagina] = useState(1);
  const [edicion, setEdicion] = useState<Edicion>(null);
  const [borrando, setBorrando] = useState<ProgramacionInformeResumen | null>(null);
  const disparador = useRef<HTMLElement | null>(null);

  // ── Catálogos (cliente del filtro y del panel; modelos programables del panel) ──
  const [clientes, setClientes] = useState<ClientesInforme>({ tipo: 'cargando' });
  const cargarClientes = useCallback(() => {
    setClientes({ tipo: 'cargando' });
    listarClientesInforme().then((r) => setClientes({ tipo: 'ok', clientes: r.clientes })).catch(() => setClientes({ tipo: 'error' }));
  }, []);
  const [modelos, setModelos] = useState<Modelos>({ tipo: 'cargando' });
  const cargarModelos = useCallback(() => {
    setModelos({ tipo: 'cargando' });
    listarModelosInforme().then((r) => setModelos({ tipo: 'ok', modelos: r.modelos })).catch(() => setModelos({ tipo: 'error' }));
  }, []);
  useEffect(() => { cargarClientes(); cargarModelos(); }, [cargarClientes, cargarModelos]);

  // ── Lista ──
  const [status, setStatus] = useState<EstadoUi>('loading');
  const [resultado, setResultado] = useState<PaginaProgramaciones | null>(null);
  const secuencia = useRef(0);
  const consultar = useCallback(() => {
    const n = ++secuencia.current;
    setStatus('loading');
    buscarProgramaciones({ pagina, tamano: TAMANO, ...(clienteId !== null ? { companiaId: clienteId } : {}) })
      .then((r) => {
        if (n !== secuencia.current) return;
        setResultado(r);
        setStatus(r.items.length ? 'ready' : 'empty');
      })
      .catch(() => { if (n === secuencia.current) setStatus('error'); });
  }, [pagina, clienteId]);
  useEffect(() => { consultar(); }, [consultar]);

  const abrir = (e: Exclude<Edicion, null>) => { disparador.current = document.activeElement as HTMLElement; setEdicion(e); };
  const filtrar = (v: number | null) => { setClienteId(v); setPagina(1); };

  // Pausar / reanudar: el `PUT` lleva el cuerpo completo, así que primero se lee la programación (con sus destinatarios).
  const alternar = async (p: ProgramacionInformeResumen) => {
    try {
      // Pausar se permite aunque el modelo ya no sea válido (el API lo acepta): se reenvía el mismo `modeloId`.
      const a = await obtenerProgramacion(p.id);
      const r = await guardarProgramacion(p.id, {
        modeloId: a.modelo.id, frecuencia: a.frecuencia, diaDelMes: a.diaDelMes, hora: a.hora, activa: !p.activa,
        para: a.para, cc: a.cc, asunto: a.asunto, cuerpo: a.cuerpo,
      });
      if (p.activa) toastOk('Programación en pausa. No generará informes hasta que la reanude.');
      else toastOk(r.proximoCorte ? `Programación reanudada. Próximo informe: ${cuandoProximo(r)}.` : 'Programación reanudada.');
      consultar();
    } catch {
      toastError('No pudimos cambiar la programación. Intente de nuevo.', () => void alternar(p));
    }
  };

  const alGuardar = (p: ProgramacionInforme, nueva: boolean) => {
    setEdicion(null);
    if (nueva) toastOk(p.proximoCorte ? `Programación creada. Primer informe: ${cuandoProximo(p)}.` : 'Programación creada.');
    else toastOk('Programación guardada.');
    consultar();
  };

  const columnas: ColumnaTabla<ProgramacionInformeResumen>[] = [
    { key: 'cliente', header: 'Cliente', render: (p) => (
      <div className="min-w-0">
        <span className="font-semibold text-[color:var(--color-heading)]">{p.compania.nombre}</span>
        <span className="block text-xs text-[color:var(--color-text-secondary)]">{nDestinatarios(p.destinatarios)}</span>
      </div>
    ) },
    { key: 'modelo', header: 'Modelo', render: (p) => (p.modelo.valido ? p.modelo.nombre : (
      <span className="flex flex-col items-start gap-1">
        <StatusChip tone="warning">Sin modelo válido</StatusChip>
        <span className="text-xs text-[color:var(--color-text-secondary)]">Era «{p.modelo.nombre}»</span>
      </span>
    )) },
    { key: 'cuando', header: 'Cuándo', render: (p) => (
      <span>
        <span className="font-medium">{FRECUENCIAS_UI[p.frecuencia].etiqueta}</span>
        <span className="block text-xs text-[color:var(--color-text-secondary)]">{cuandoCorta(p.frecuencia, p.diaDelMes, p.hora)}</span>
      </span>
    ) },
    { key: 'proximo', header: 'Próximo informe', render: (p) => {
      if (!p.activa) return <span className="flex flex-col items-start gap-1"><StatusChip tone="neutral">En pausa</StatusChip><span className="text-xs text-[color:var(--color-text-secondary)]">No genera informes.</span></span>;
      if (!p.modelo.valido || !p.proximoCorte) return <span className="text-xs text-[color:var(--color-text-secondary)]">No genera hasta que tenga un modelo.</span>;
      return (
        <span>
          <span className="whitespace-nowrap">{cuandoProximo(p)}</span>
          <span className="block text-xs text-[color:var(--color-text-secondary)]">Periodo: {periodoInforme(p.proximoCorte)}</span>
        </span>
      );
    } },
    { key: 'resultado', header: 'Último resultado', render: (p) => {
      if (!p.ultimoResultado) return <span className="text-xs text-[color:var(--color-text-secondary)]">Todavía no ha generado ningún informe.</span>;
      const r = RESULTADOS_CORTE[p.ultimoResultado];
      return (
        <span className="flex max-w-[22rem] flex-col items-start gap-1">
          <span className="flex flex-wrap items-center gap-2">
            <StatusChip tone={r.tone}>{r.chip}</StatusChip>
            {p.ultimoCorteEn && <span className="text-xs text-[color:var(--color-text-secondary)]">{fechaCorta(fechaBogota(p.ultimoCorteEn))}</span>}
          </span>
          <span className="text-xs text-[color:var(--color-text-secondary)]">{r.frase}</span>
          {p.ultimoInformeId && (
            <button type="button" className="enlace-btn text-xs" onClick={(e) => { e.stopPropagation(); navegar(`${RUTA_INFORMES}/${p.ultimoInformeId}`); }}>
              Ver el informe
            </button>
          )}
        </span>
      );
    } },
    { key: 'acciones', header: <span className="sr-only">Acciones</span>, acciones: true, render: (p) => (
      // Solo corta la propagación: el clic del menú no abre el panel de la fila.
      <span onClick={(e) => e.stopPropagation()}>
        <MenuFila etiqueta={`Acciones de la programación de ${p.compania.nombre}`} opciones={[
          { id: 'editar', texto: 'Editar', onElegir: () => abrir({ modo: 'editar', id: p.id }) },
          p.activa
            ? { id: 'pausar', texto: 'Pausar', onElegir: () => void alternar(p) }
            : { id: 'reanudar', texto: 'Reanudar', onElegir: () => void alternar(p), motivo: 'Empieza en el próximo corte; no genera los que pasaron en pausa.' },
          { id: 'eliminar', texto: 'Eliminar', tono: 'peligro', onElegir: () => setBorrando(p) },
        ]} />
      </span>
    ) },
  ];

  const atencion = resultado?.requierenAtencion ?? 0;
  const total = resultado?.total ?? 0;
  const totalPaginas = Math.max(1, Math.ceil(total / TAMANO));

  return (
    <div className={ENVOLTURA}>
      <PageHeaderCard title="Informes" icono="reportes"
        subtitle="FLITO prepara solo el informe de cada cliente en cada corte. Quedan por revisar: nada se envía sin que alguien lo confirme."
        actions={
          <button type="button" className={claseBoton('primary')} onClick={() => abrir({ modo: 'nueva' })}>
            <Icono nombre="mas" size={18} /> Nueva programación
          </button>
        } />
      <Pestanas etiqueta="Secciones de Informes" pestanas={PESTANAS_INFORMES} />

      {atencion > 0 && status !== 'error' && status !== 'loading' && (
        <InlineAlert tono="warn">
          {atencion === 1 ? '1 programación activa no está generando informes.' : `${atencion} programaciones activas no están generando informes.`} Revise su último resultado: cada uno dice qué corregir.
        </InlineAlert>
      )}

      <section className="card m-0! flex min-w-0 flex-col gap-4" aria-label="Lista de programaciones">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex w-full min-w-0 flex-col gap-1.5 sm:w-[22rem]">
            <label htmlFor="prog-f-cliente" className="text-[0.8125rem] font-semibold">Cliente</label>
            <ComboCliente id="prog-f-cliente" clientes={clientes} valor={clienteId} onElegir={filtrar} onReintentar={cargarClientes} conTodos />
          </div>
          {clienteId !== null && <button type="button" className={claseBoton('ghost', 'sm')} onClick={() => filtrar(null)}>Limpiar filtro</button>}
        </div>
        <DataTable<ProgramacionInformeResumen>
          ariaLabel="Programaciones de informes"
          columnas={columnas}
          filas={resultado?.items ?? []}
          getKey={(p) => p.id}
          status={status}
          onRetry={consultar}
          onFilaClick={(p) => abrir({ modo: 'editar', id: p.id })}
          errorMessage="No pudimos cargar las programaciones. Intente de nuevo."
          emptyMessage={clienteId !== null ? 'Este cliente no tiene programaciones.' : 'Todavía no hay programaciones.'}
          emptyDetalle={clienteId !== null
            ? 'Cree una con «Nueva programación» o quite el filtro.'
            : 'Cree una para que FLITO prepare el informe de un cliente en cada corte. Usted lo revisa y lo envía.'}
          emptyCta={clienteId !== null
            ? <button type="button" className={claseBoton('secondary', 'sm')} onClick={() => filtrar(null)}>Limpiar filtro</button>
            : <button type="button" className={claseBoton('secondary', 'sm')} onClick={() => abrir({ modo: 'nueva' })}><Icono nombre="mas" size={16} /> Nueva programación</button>}
          paginacion={{
            total, page: pagina, totalPaginas, sustantivo: 'programaciones', singular: 'programación',
            onPrev: () => setPagina((x) => Math.max(1, x - 1)), onNext: () => setPagina((x) => Math.min(totalPaginas, x + 1)),
          }}
        />
      </section>

      {edicion && (
        <PanelProgramacion edicion={edicion} clientes={clientes} onReintentarClientes={cargarClientes} modelos={modelos}
          onReintentarModelos={cargarModelos} restoreFocus={disparador} onCerrar={() => setEdicion(null)} onGuardado={alGuardar} />
      )}
      {borrando && (
        <ModalEliminarProgramacion p={borrando} onCerrar={() => setBorrando(null)}
          onEliminada={() => { setBorrando(null); toastOk('Programación eliminada.'); consultar(); }} />
      )}
    </div>
  );
}
