// Maqueta — `/flito/informes`: lista de informes con filtros en el body y «Nuevo informe» (Épica #14911, PR b).
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import PageHeaderCard from '@/components/flit/PageHeaderCard';
import Pestanas from '@/components/flit/Pestanas';
import DataTable, { type ColumnaTabla } from '@/components/flit/DataTable';
import FlitSelect from '@/components/flit/FlitSelect';
import RangoFechas, { type Rango } from '@/components/flit/RangoFechas';
import InlineAlert from '@/components/flit/InlineAlert';
import { claseBoton } from '@/components/flit/GradientButton';
import { Icono } from '@/components/flit/kit/Icono';
import type { EstadoUi } from '@/components/flit/Cargador';
import { ChipEstado, ComboCliente, ENVOLTURA, PESTANAS_INFORMES, hora } from './piezas';
import { cliente, espera, fecha, INFORMES, INFORMES_C, MODELOS, periodo, PUEDE, VISTA, type EstadoInforme, type Informe } from './mocks';

const CON_C = VISTA === 'lista-c';

export default function ListaInformes() {
  const navegar = useNavigate();
  const [clienteId, setClienteId] = useState<number | null>(null);
  const [estado, setEstado] = useState<'' | EstadoInforme>(VISTA === 'lista-sin-resultados' ? 'por_revisar' : '');
  const [modelo, setModelo] = useState(VISTA === 'lista-sin-resultados' ? 'm3' : '');
  const [rango, setRango] = useState<Rango>({ desde: '', hasta: '' });
  const [status, setStatus] = useState<EstadoUi>('loading');

  const base = useMemo(() => (VISTA === 'lista-vacia' ? [] : CON_C ? [...INFORMES, ...INFORMES_C] : INFORMES), []);
  const filas = base.filter((i) =>
    (clienteId === null || i.clienteId === clienteId) && (!estado || i.estado === estado) && (!modelo || i.modeloId === modelo)
    && (!rango.desde || !rango.hasta || (i.desde <= rango.hasta && i.hasta >= rango.desde)));
  const hayFiltros = clienteId !== null || !!estado || !!modelo || !!rango.desde;
  const porRevisar = base.filter((i) => i.estado === 'por_revisar').length;

  // Cada cambio de filtro = un `POST /api/flito/informes/buscar` (filtros en el body, nunca en la URL).
  useEffect(() => {
    let vivo = true;
    setStatus('loading');
    if (VISTA === 'lista-cargando') return;
    espera(350).then(() => {
      if (!vivo) return;
      setStatus(VISTA === 'lista-error' ? 'error' : filas.length === 0 ? 'empty' : 'ready');
    });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clienteId, estado, modelo, rango.desde, rango.hasta]);

  const limpiar = () => { setClienteId(null); setEstado(''); setModelo(''); setRango({ desde: '', hasta: '' }); };

  const columnas: ColumnaTabla<Informe>[] = [
    { key: 'cliente', header: 'Cliente', render: (i) => {
      const c = cliente(i.clienteId);
      return (
        <div className="min-w-0">
          <span className="font-semibold text-[color:var(--color-heading)]">{c.nombre}</span>
          {c.padre && <span className="block text-xs text-[color:var(--color-text-secondary)]">Hija de {c.padre}</span>}
        </div>
      );
    } },
    { key: 'modelo', header: 'Modelo', render: (i) => i.modeloNombre },
    { key: 'periodo', header: 'Periodo', render: (i) => <span className="whitespace-nowrap">{periodo(i.desde, i.hasta)}</span> },
    { key: 'estado', header: 'Estado', render: (i) => <ChipEstado estado={i.estado} /> },
    { key: 'generado', header: 'Generado', soloEscritorio: false, render: (i) => (
      <span className="text-[color:var(--color-text-secondary)]">
        <span className="whitespace-nowrap">{fecha(i.generadoEn)}, {hora(i.generadoEn)}</span>
        <span className="block text-xs">{i.origen === 'programado' ? 'Programado' : i.generadoPor}</span>
      </span>
    ) },
    { key: 'abrir', header: <span className="sr-only">Acciones</span>, acciones: true, render: (i) => (
      <button type="button" className={claseBoton('ghost', 'sm')} aria-label={`Abrir el informe de ${cliente(i.clienteId).nombre}, ${periodo(i.desde, i.hasta)}`}
        onClick={(e) => { e.stopPropagation(); navegar(`/flito/informes/${i.id}`); }}>
        Abrir
      </button>
    ) },
  ];

  const opcionesEstado = [
    { valor: '', etiqueta: 'Todos los estados' },
    { valor: 'por_revisar', etiqueta: 'Por revisar' },
    { valor: 'generado', etiqueta: 'Generado' },
    ...(CON_C ? [{ valor: 'enviado', etiqueta: 'Enviado' }, { valor: 'error_envio', etiqueta: 'Error de envío' }] : []),
  ];

  return (
    <div className={ENVOLTURA}>
      <PageHeaderCard title="Informes" icono="reportes"
        subtitle="Los informes en PDF que se preparan para cada cliente, con su modelo y su periodo."
        actions={PUEDE.generar ? (
          <button type="button" className={claseBoton('primary')} onClick={() => navegar('/flito/informes/nuevo')}>
            <Icono nombre="mas" size={18} /> Nuevo informe
          </button>
        ) : undefined} />
      {/* (c) Pestañas solo con `informes.programar`: sin ella, una sola pestaña no aporta y no se pinta la tira. */}
      {PUEDE.programar && <Pestanas etiqueta="Secciones de Informes" pestanas={PESTANAS_INFORMES} />}

      {porRevisar > 0 && estado !== 'por_revisar' && status !== 'error' && (
        <InlineAlert tono="info" accion={
          <button type="button" className={claseBoton('secondary', 'sm')} onClick={() => setEstado('por_revisar')}>Ver solo esos</button>
        }>
          {porRevisar === 1 ? 'Hay 1 informe por revisar.' : `Hay ${porRevisar} informes por revisar.`} Revíselos y confírmelos antes de enviarlos al cliente.
        </InlineAlert>
      )}

      <section className="card m-0! flex flex-col gap-4" aria-label="Lista de informes">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)_auto] xl:items-end">
          <div className="flex min-w-0 flex-col gap-1.5">
            <label htmlFor="f-cliente" className="text-[0.8125rem] font-semibold">Cliente</label>
            <ComboCliente id="f-cliente" valor={clienteId} onElegir={setClienteId} conTodos />
          </div>
          <FlitSelect label="Estado" value={estado} onChange={(v) => setEstado(v as '' | EstadoInforme)} opciones={opcionesEstado} />
          <FlitSelect label="Modelo" value={modelo} onChange={setModelo}
            opciones={[{ valor: '', etiqueta: 'Todos los modelos' }, ...MODELOS.map((m) => ({ valor: m.id, etiqueta: m.nombre }))]} />
          <RangoFechas etiqueta="Periodo del informe" valor={rango} onCambio={setRango} />
          <div className="flex items-end">
            {hayFiltros && <button type="button" className={claseBoton('ghost', 'sm')} onClick={limpiar}>Limpiar filtros</button>}
          </div>
        </div>

        <DataTable<Informe>
          ariaLabel="Informes"
          columnas={columnas}
          filas={filas}
          getKey={(i) => i.id}
          status={status}
          onRetry={() => setStatus('ready')}
          onFilaClick={(i) => navegar(`/flito/informes/${i.id}`)}
          errorMessage="No pudimos cargar los informes. Intente de nuevo."
          emptyMessage={hayFiltros ? 'Ningún informe coincide con estos filtros.' : 'Todavía no hay informes.'}
          emptyDetalle={hayFiltros
            ? 'Cambie el periodo o quite algún filtro.'
            : PUEDE.generar
              ? 'Genere el primero con «Nuevo informe»: elija el cliente, el modelo y el periodo.'
              : 'Cuando alguien de Operaciones genere un informe, aparecerá aquí.'}
          emptyCta={hayFiltros ? <button type="button" className={claseBoton('secondary', 'sm')} onClick={limpiar}>Limpiar filtros</button> : undefined}
          paginacion={filas.length ? { total: filas.length, page: 1, totalPaginas: 1, onPrev: () => undefined, onNext: () => undefined, sustantivo: 'informes', singular: 'informe' } : undefined}
        />
      </section>
    </div>
  );
}
