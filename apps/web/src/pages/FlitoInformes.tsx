// Épica #14911 (ADR-0061) — `/flito/informes`: lista de informes a clientes con filtros y «Nuevo informe» (maqueta
// aprobada por David, `docs/ux/maquetas/epica-14911-informes/ListaInformes.tsx`; UX `docs/ux/epica-14911-informes.md`
// §3; diseño `docs/diseno/epica-14911-clientes-360-informes.md` §3.10).
//
// Ley 1581 / AGENTS §14: los filtros viven en el estado de la página y viajan en el BODY de `POST /informes/buscar`;
// nunca en la URL ni en `localStorage`. D-b7: el filtro de fechas va por el periodo del informe (solapamiento).
import { useCallback, useEffect, useRef, useState } from 'react';
import { useMatch, useNavigate } from 'react-router-dom';
import {
  FUNCION_INFORMES_GENERAR, FUNCION_INFORMES_PROGRAMACIONES_GESTIONAR, type BuscarInformesBody, type EstadoInforme, type InformeResumen, type ModeloInforme,
  type PaginaInformes,
} from '@operaciones/shared-types';
import PageHeaderCard from '../components/flit/PageHeaderCard';
import DataTable, { type ColumnaTabla } from '../components/flit/DataTable';
import FlitSelect from '../components/flit/FlitSelect';
import RangoFechas, { type Rango } from '../components/flit/RangoFechas';
import InlineAlert from '../components/flit/InlineAlert';
import FiltrosPlegables from '../components/flit/FiltrosPlegables';
import Pestanas from '../components/flit/Pestanas';
import { claseBoton } from '../components/flit/GradientButton';
import { Icono } from '../components/flit/kit/Icono';
import type { EstadoUi } from '../components/flit/Cargador';
import { useAuth } from '../lib/auth';
import { buscarInformes, listarClientesInforme, listarModelosInforme } from '../lib/informes';
import FlitoInformesProgramaciones from './FlitoInformesProgramaciones';
import {
  ChipEstado, ComboCliente, ENVOLTURA, PESTANAS_INFORMES, RUTA_INFORMES, RUTA_PROGRAMACIONES, fechaHora, periodoInforme, type ClientesInforme,
} from './informes/piezasInformes';

const TAMANO = 25;
// El select del kit mide 42 px, es inline y deja siempre montado debajo su contenedor de mensaje (mt-1): se
// iguala al combobox y a RangoFechas (44 px táctil, 40 px desde lg) y `-mb-1` compensa ese margen para que los
// controles de la barra queden a la misma línea con la rejilla alineada abajo.
const MISMA_ALTURA = 'min-w-0 -mb-1 [&_select]:block [&_select]:min-h-[44px] [&_select]:py-2 lg:[&_select]:min-h-10';
/** Los cuatro estados (UX §3.3 y §19: (c) suma «Enviado» y «Error de envío»). */
const OPCIONES_ESTADO = [
  { valor: '', etiqueta: 'Todos los estados' },
  { valor: 'por_revisar', etiqueta: 'Por revisar' },
  { valor: 'generado', etiqueta: 'Generado' },
  { valor: 'enviado', etiqueta: 'Enviado' },
  { valor: 'error_envio', etiqueta: 'Error de envío' },
];

type Modelos = { tipo: 'cargando' } | { tipo: 'error' } | { tipo: 'ok'; modelos: ModeloInforme[] };

/**
 * (PR c2) `/flito/informes/programaciones` entra por esta misma ruta (segmento opcional en `App.tsx`) y este mismo
 * chunk lazy, en lugar de una `<Route>` y un `lazy()` propios: cada uno suma bytes al chunk de entrada (`/login`), que
 * está en el límite de `check:bundle`. Mismo PageSlug (D-c8); la pestaña guarda su permiso dentro.
 */
export default function FlitoInformes() {
  const enProgramaciones = useMatch(RUTA_PROGRAMACIONES);
  return enProgramaciones ? <FlitoInformesProgramaciones /> : <ListaInformes />;
}

function ListaInformes() {
  const navegar = useNavigate();
  const { hasFuncion } = useAuth();
  const puedeGenerar = hasFuncion(FUNCION_INFORMES_GENERAR);
  // UX §18.1: la tira «Informes | Programaciones» solo con permiso de programar (una pestaña sola no aporta).
  const puedeProgramar = hasFuncion(FUNCION_INFORMES_PROGRAMACIONES_GESTIONAR);

  // ── Filtros (estado de la página) ──
  const [clienteId, setClienteId] = useState<number | null>(null);
  const [estado, setEstado] = useState<'' | EstadoInforme>('');
  const [modeloId, setModeloId] = useState('');
  const [rango, setRango] = useState<Rango>({ desde: '', hasta: '' });
  const [pagina, setPagina] = useState(1);
  const hayFiltros = clienteId !== null || !!estado || !!modeloId || !!rango.desde || !!rango.hasta;
  const activos = [clienteId !== null, !!estado, !!modeloId, !!rango.desde || !!rango.hasta].filter(Boolean).length;

  // ── Catálogos de los filtros ──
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

  // ── Lista: cada cambio de filtro o de página = un `POST /informes/buscar` ──
  const [status, setStatus] = useState<EstadoUi>('loading');
  const [resultado, setResultado] = useState<PaginaInformes | null>(null);
  const secuencia = useRef(0);
  const consultar = useCallback(() => {
    const n = ++secuencia.current;
    const body: BuscarInformesBody = {
      pagina, tamano: TAMANO,
      ...(clienteId !== null ? { companiaId: clienteId } : {}),
      ...(estado ? { estado } : {}),
      ...(modeloId ? { modeloId } : {}),
      ...(rango.desde ? { desde: rango.desde } : {}),
      ...(rango.hasta ? { hasta: rango.hasta } : {}),
    };
    setStatus('loading');
    buscarInformes(body)
      .then((r) => {
        if (n !== secuencia.current) return;
        setResultado(r);
        setStatus(r.items.length ? 'ready' : 'empty');
      })
      .catch(() => { if (n === secuencia.current) setStatus('error'); });
  }, [pagina, clienteId, estado, modeloId, rango.desde, rango.hasta]);
  useEffect(() => { consultar(); }, [consultar]);
  // Aviso «por revisar» (N4): `porRevisar` llega en la misma respuesta y es el total SIN los filtros del body.
  const porRevisar = resultado?.porRevisar ?? 0;

  // Cambiar un filtro vuelve a la primera página.
  const filtrar = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPagina(1); };
  const limpiar = () => { setClienteId(null); setEstado(''); setModeloId(''); setRango({ desde: '', hasta: '' }); setPagina(1); };
  const abrir = (i: InformeResumen) => navegar(`${RUTA_INFORMES}/${i.id}`);

  const columnas: ColumnaTabla<InformeResumen>[] = [
    { key: 'cliente', header: 'Cliente', render: (i) => <span className="font-semibold text-[color:var(--color-heading)]">{i.compania.nombre}</span> },
    { key: 'modelo', header: 'Modelo', render: (i) => i.modelo.nombre },
    { key: 'periodo', header: 'Periodo', render: (i) => <span className="whitespace-nowrap">{periodoInforme(i.periodo)}</span> },
    { key: 'estado', header: 'Estado', render: (i) => <ChipEstado estado={i.estado} /> },
    { key: 'generado', header: 'Generado', render: (i) => (
      <span className="text-[color:var(--color-text-secondary)]">
        <span className="whitespace-nowrap">{fechaHora(i.generadoEn)}</span>
        <span className="block text-xs">{i.generadoPor ? i.generadoPor.nombre : 'Programado'}</span>
      </span>
    ) },
    { key: 'abrir', header: <span className="sr-only">Acciones</span>, acciones: true, render: (i) => (
      <button type="button" className={claseBoton('ghost', 'sm')}
        aria-label={`Abrir el informe de ${i.compania.nombre}, ${periodoInforme(i.periodo)}`}
        onClick={(e) => { e.stopPropagation(); abrir(i); }}>
        Abrir
      </button>
    ) },
  ];

  const total = resultado?.total ?? 0;
  const totalPaginas = Math.max(1, Math.ceil(total / TAMANO));
  const opcionesModelo = [
    { valor: '', etiqueta: 'Todos los modelos' },
    ...(modelos.tipo === 'ok' ? modelos.modelos.map((m) => ({ valor: m.id, etiqueta: m.nombre })) : []),
  ];

  return (
    <div className={ENVOLTURA}>
      <PageHeaderCard title="Informes" icono="reportes"
        subtitle="Los informes en PDF que se preparan para cada cliente, con su modelo y su periodo."
        actions={puedeGenerar ? (
          <button type="button" className={claseBoton('primary')} onClick={() => navegar(`${RUTA_INFORMES}/nuevo`)}>
            <Icono nombre="mas" size={18} /> Nuevo informe
          </button>
        ) : undefined} />
      {puedeProgramar && <Pestanas etiqueta="Secciones de Informes" pestanas={PESTANAS_INFORMES} />}

      {porRevisar > 0 && estado !== 'por_revisar' && status !== 'error' && (
        // Acción debajo del texto: el aviso del kit no envuelve y en 375 px apretaba el texto.
        <InlineAlert tono="info">
          <p className="m-0">
            {porRevisar === 1 ? 'Hay 1 informe por revisar.' : `Hay ${porRevisar} informes por revisar.`} Revíselos y confírmelos antes de enviarlos al cliente.
          </p>
          <button type="button" className={`${claseBoton('secondary', 'sm')} mt-2`} onClick={() => filtrar(setEstado)('por_revisar')}>Ver solo esos</button>
        </InlineAlert>
      )}

      <section className="card m-0! flex min-w-0 flex-col gap-4" aria-label="Lista de informes">
        <FiltrosPlegables activos={activos}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 items-end xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)_auto]">
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor="inf-f-cliente" className="text-[0.8125rem] font-semibold">Cliente</label>
              <ComboCliente id="inf-f-cliente" clientes={clientes} valor={clienteId} onElegir={filtrar(setClienteId)}
                onReintentar={cargarClientes} conTodos />
            </div>
            <div className={MISMA_ALTURA}>
              <FlitSelect label="Estado" value={estado} onChange={(v) => filtrar(setEstado)(v as '' | EstadoInforme)} opciones={OPCIONES_ESTADO} />
            </div>
            <div className={MISMA_ALTURA}>
              <FlitSelect label="Modelo" value={modeloId} onChange={filtrar(setModeloId)} opciones={opcionesModelo}
                mensaje={modelos.tipo === 'error' ? 'No pudimos cargar los modelos.' : null}
                fallo={modelos.tipo === 'error'} onReintentar={cargarModelos} textoReintento="Reintentar cargar los modelos" />
            </div>
            <div className="min-w-0 [&_summary]:min-h-[44px] lg:[&_summary]:min-h-10">
              <RangoFechas etiqueta="Periodo del informe" valor={rango} onCambio={filtrar(setRango)} />
            </div>
            <div className="flex items-end">
              {hayFiltros && <button type="button" className={claseBoton('ghost', 'sm')} onClick={limpiar}>Limpiar filtros</button>}
            </div>
          </div>
        </FiltrosPlegables>

        <DataTable<InformeResumen>
          ariaLabel="Informes"
          columnas={columnas}
          filas={resultado?.items ?? []}
          getKey={(i) => i.id}
          status={status}
          onRetry={consultar}
          onFilaClick={abrir}
          errorMessage="No pudimos cargar los informes. Intente de nuevo."
          emptyMessage={hayFiltros ? 'Ningún informe coincide con estos filtros.' : 'Todavía no hay informes.'}
          emptyDetalle={hayFiltros
            ? 'Cambie el periodo o quite algún filtro.'
            : puedeGenerar
              ? 'Genere el primero con «Nuevo informe»: elija el cliente, el modelo y el periodo.'
              : 'Cuando alguien de Operaciones genere un informe, aparecerá aquí.'}
          emptyCta={hayFiltros ? <button type="button" className={claseBoton('secondary', 'sm')} onClick={limpiar}>Limpiar filtros</button> : undefined}
          paginacion={{
            total, page: pagina, totalPaginas, sustantivo: 'informes', singular: 'informe',
            onPrev: () => setPagina((p) => Math.max(1, p - 1)), onNext: () => setPagina((p) => Math.min(totalPaginas, p + 1)),
          }}
        />
      </section>
    </div>
  );
}
