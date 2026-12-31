// FLITO — Soporte: bandeja de tickets (Épica #15202, PR 4; PageSlug `flito_tickets`). UX: docs/ux/epica-15202-soporte-tickets.md §4.1.
//
// Regla 14: los filtros y la búsqueda (que admite nombres y placas) viajan en el cuerpo de la petición y viven solo en memoria. Cada
// control se dibuja por función (§6), nunca por rol.
//
// Diferencias con la maqueta, por el contrato: «Responsable» es de elección única y comparte campo con «Sin asignar» y «Míos» (elegir
// uno suelta el otro), y la fila no trae si el responsable contesta por correo.
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FUNCION_TICKETS_CREAR, FUNCION_TICKETS_OPERAR, TICKET_ESTADO, TICKET_PAGINA_DEFECTO,
  type AsignarTicketBody, type TicketAsignableOpcionDto, type TicketEstado, type TicketFilaDto, type TicketsPaginaDto,
} from '@operaciones/shared-types';
import { Embudo } from '../components/flit/Bloques';
import CampoFiltro, { type OpcionFiltro } from '../components/flit/CampoFiltro';
import FiltroSegmentado from '../components/flit/FiltroSegmentado';
import GradientButton from '../components/flit/GradientButton';
import InlineAlert from '../components/flit/InlineAlert';
import PageHeaderCard from '../components/flit/PageHeaderCard';
import Paginacion from '../components/flit/Paginacion';
import PanelFiltros from '../components/flit/PanelFiltros';
import { FlitEmpty } from '../components/flit/flitPageKit';
import { toastError, toastOk } from '../components/flit/ToastFlito';
import ModalAsignar from '../components/flito/tickets/ModalAsignar';
import ModalCrearTicket from '../components/flito/tickets/ModalCrearTicket';
import { ALaVista, ErrorDeCarga, Esqueleto } from '../components/flito/tickets/piezas';
import { NOMBRE_ESTADO, claveEstado, nombrePersona, textoDeError } from '../components/flito/tickets/ticketsUi';
import { useOpciones } from '../components/flito/tickets/useOpciones';
import { useAuth } from '../lib/auth';
import { esCambioAjeno, soporteApi } from '../lib/soporteApi';
import TablaTickets, { idBloque, idTicket } from './soporte/TablaTickets';

type Conjunto = 'todos' | 'sin_asignar' | 'mios';
interface Filtros { sistemaIds: string[]; areaIds: string[]; prioridades: string[]; asignableId: string }
const SIN_FILTROS: Filtros = { sistemaIds: [], areaIds: [], prioridades: [], asignableId: '' };
const TITULO = 'titulo-tickets';
const DIA_MS = 86_400_000;

const opc = (l: readonly { id: string; nombre: string }[]): OpcionFiltro[] => l.map((x) => ({ value: x.id, label: x.nombre }));

/** Las personas se leen al abrir los filtros, no al entrar: cada lectura queda en el registro de accesos. */
function FiltroResponsable({ personas, onPedir, valor, onCambio }: {
  personas: readonly TicketAsignableOpcionDto[]; onPedir: () => void; valor: string; onCambio: (v: string) => void;
}) {
  useEffect(() => { onPedir(); }, [onPedir]);
  return (
    <CampoFiltro tipo="unica" rotulo="Responsable" valor={valor} onCambio={onCambio} ariaLabel={(v) => `Filtrar por responsable: ${v}`}
      opciones={[{ value: '', label: 'Todos' }, ...personas.map((p) => ({ value: p.id, label: nombrePersona(p.nombre) }))]} />
  );
}

export default function FlitoSoporte() {
  const { hasFuncion } = useAuth();
  const puedeCrear = hasFuncion(FUNCION_TICKETS_CREAR);
  const puedeOperar = hasFuncion(FUNCION_TICKETS_OPERAR);
  const { opciones, fallo: falloOpciones, reintentar: reintentarOpciones } = useOpciones();

  const [conjunto, setConjunto] = useState<Conjunto>('todos');
  const [estado, setEstado] = useState<TicketEstado | ''>('');
  const [filtros, setFiltros] = useState<Filtros>(SIN_FILTROS);
  const [texto, setTexto] = useState('');
  const [buscado, setBuscado] = useState('');
  const [pagina, setPagina] = useState(1);
  const [datos, setDatos] = useState<TicketsPaginaDto | null>(null);
  const [fase, setFase] = useState<'cargando' | 'error' | 'lista'>('cargando');
  const [refresco, setRefresco] = useState(0);
  const [personas, setPersonas] = useState<TicketAsignableOpcionDto[]>([]);
  const [creando, setCreando] = useState(false);
  const [asignando, setAsignando] = useState<TicketFilaDto | null>(null);
  const [cambio, setCambio] = useState<string | null>(null);
  const [tomando, setTomando] = useState<string | null>(null);
  const pedido = useRef(0);
  const enSilencio = useRef(false);
  const enfocar = useRef<number | null>(null);
  const personasPedidas = useRef(false);

  useEffect(() => {
    const t = window.setTimeout(() => { setBuscado(texto.trim().slice(0, 100)); }, 350);
    return () => window.clearTimeout(t);
  }, [texto]);
  useEffect(() => { setPagina(1); }, [buscado]);

  useEffect(() => {
    const yo = ++pedido.current;
    // Tras tomar o asignar la tabla se queda en pantalla: el foco no se pierde con ella.
    if (!enSilencio.current) setFase('cargando');
    enSilencio.current = false;
    soporteApi.buscar({
      ...(buscado && { texto: buscado }),
      ...(estado && { estados: [estado] }),
      ...(filtros.asignableId ? { responsable: { asignableId: filtros.asignableId } } : conjunto !== 'todos' && { responsable: conjunto }),
      ...(filtros.sistemaIds.length && { sistemaIds: filtros.sistemaIds }),
      ...(filtros.areaIds.length && { areaIds: filtros.areaIds }),
      ...(filtros.prioridades.length && { prioridades: filtros.prioridades }),
      // Siempre: así la cuenta de «Resuelto» es la de los que se ven al tocarla.
      resueltosDesde: new Date(Date.now() - 30 * DIA_MS).toISOString(),
      pagina,
      tamano: TICKET_PAGINA_DEFECTO,
    })
      .then((r) => { if (yo === pedido.current) { setDatos(r); setFase('lista'); } })
      .catch(() => { if (yo === pedido.current) setFase('error'); });
  }, [buscado, estado, conjunto, filtros, pagina, refresco]);

  const refrescar = () => { enSilencio.current = true; setRefresco((n) => n + 1); };

  // El último de la página se fue (lo tomaron o cambió de filtro): se vuelve a la que sí tiene filas.
  useEffect(() => {
    if (datos && !datos.filas.length && datos.total > 0 && pagina > 1) setPagina(Math.ceil(datos.total / datos.tamano));
  }, [datos, pagina]);
  // Tras «Tomar» el botón desaparece: el foco sigue al ticket o, si ya no está, al título de su bloque.
  useEffect(() => {
    if (enfocar.current === null) return;
    const numero = enfocar.current;
    enfocar.current = null;
    (document.getElementById(idTicket(numero)) ?? document.getElementById(idBloque('sin_tomar')) ?? document.getElementById(TITULO))?.focus();
  }, [datos]);

  const filtrar = (f: Partial<Filtros>) => {
    setFiltros((p) => ({ ...p, ...f }));
    if (f.asignableId) setConjunto('todos');
    setPagina(1);
  };
  const elegirConjunto = (c: Conjunto) => {
    setConjunto(c);
    if (c !== 'todos' && filtros.asignableId) setFiltros((p) => ({ ...p, asignableId: '' }));
    setPagina(1);
  };
  const limpiarPanel = () => { setFiltros(SIN_FILTROS); setTexto(''); setBuscado(''); setPagina(1); };
  const quitarTodo = () => { limpiarPanel(); setEstado(''); setConjunto('todos'); };

  const pedirPersonas = useCallback(() => {
    if (personasPedidas.current) return;
    personasPedidas.current = true;
    soporteApi.asignables().then(setPersonas).catch(() => { personasPedidas.current = false; toastError('No pudimos cargar los responsables. Cierra los filtros y ábrelos de nuevo.'); });
  }, []);

  const tomar = async (t: TicketFilaDto) => {
    setTomando(t.id);
    try {
      await soporteApi.asignar(t.id, { version: t.version, aMi: true });
      toastOk(`Tomaste el ticket ${t.numero}. Quedó En gestión.`);
      enfocar.current = t.numero;
      refrescar();
    } catch (e) {
      if (esCambioAjeno(e)) {
        const actual = await soporteApi.detalle(t.id).catch(() => null);
        toastError(actual?.responsable?.activo ? `${nombrePersona(actual.responsable.nombre)} ya tomó este ticket.` : `El ticket ${t.numero} cambió. Ya ves los datos nuevos.`);
        enfocar.current = t.numero;
        refrescar();
      } else toastError(textoDeError(e));
    } finally { setTomando(null); }
  };

  const cerrarAsignar = () => { setAsignando(null); setCambio(null); };
  const asignar = async (persona: TicketAsignableOpcionDto, mensaje: string | undefined) => {
    if (!asignando) return;
    setCambio(null);
    const cuerpo: AsignarTicketBody = { version: asignando.version, asignableId: persona.id, mensaje };
    try {
      await soporteApi.asignar(asignando.id, cuerpo);
      toastOk(`Asignaste el ticket ${asignando.numero} a ${nombrePersona(persona.nombre)}.`);
      cerrarAsignar();
      refrescar();
    } catch (e) {
      const actual = esCambioAjeno(e) ? await soporteApi.detalle(asignando.id).catch(() => null) : null;
      if (!actual) { toastError(textoDeError(e)); return; }
      setAsignando(actual);
      setCambio(actual.estado === 'resuelto' ? 'Ahora está resuelto. Lo que escribiste sigue aquí, por si quieres copiarlo.'
        : 'Ya ves los datos nuevos. Lo que escribiste sigue aquí: revísalo y vuelve a guardar.');
      refrescar();
    }
  };

  const aplicados = [
    ...filtros.sistemaIds.map((id) => ({ id: `sistemaIds|${id}`, etiqueta: opciones?.sistemas.find((s) => s.id === id)?.nombre ?? 'Sistema' })),
    ...filtros.areaIds.map((id) => ({ id: `areaIds|${id}`, etiqueta: opciones?.areas.find((a) => a.id === id)?.nombre ?? 'Área' })),
    ...filtros.prioridades.map((c) => ({ id: `prioridades|${c}`, etiqueta: `Prioridad ${opciones?.prioridades.find((p) => p.codigo === c)?.nombre.toLowerCase() ?? c}` })),
    ...(filtros.asignableId ? [{ id: 'asignableId|', etiqueta: nombrePersona(personas.find((p) => p.id === filtros.asignableId)?.nombre ?? null) }] : []),
  ];
  const quitar = (clave: string) => {
    const [campo, valor] = clave.split('|') as [keyof Filtros, string];
    filtrar(campo === 'asignableId' ? { asignableId: '' } : { [campo]: filtros[campo].filter((x) => x !== valor) });
  };

  const conFiltro = conjunto !== 'todos' || estado !== '' || buscado !== '' || aplicados.length > 0;
  const total = datos?.total ?? 0;
  const botonCrear = (secundario: boolean) => puedeCrear && (
    <GradientButton variant={secundario ? 'secondary' : 'primary'} className={secundario ? 'mt-3' : undefined} onClick={() => setCreando(true)}>Crear ticket</GradientButton>
  );

  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-4">
      <PageHeaderCard title="Soporte" icono="flito-soporte" miga={[]}
        subtitle="Los tickets de todos los sistemas, en un solo lugar. Primero ves los que nadie ha tomado." actions={botonCrear(false) || undefined} />
      <section aria-labelledby={TITULO} className="flex flex-col gap-3">
        <h2 id={TITULO} tabIndex={-1} className="sr-only">Tickets</h2>
        <Embudo etiqueta="Filtrar por estado" activo={estado && claveEstado(estado)}
          onElegir={(id) => { const e = TICKET_ESTADO.find((x) => claveEstado(x) === id); setEstado(!e || e === estado ? '' : e); setPagina(1); }}
          chips={TICKET_ESTADO.map((e) => ({ id: claveEstado(e), etiqueta: NOMBRE_ESTADO[e], cuenta: datos?.conteos[e] }))} />
        <div className="grid gap-3 lg:grid-cols-[auto_minmax(0,1fr)] lg:items-start">
          <FiltroSegmentado<Conjunto> ariaLabel="Qué tickets ver" valor={conjunto} onCambio={elegirConjunto}
            opciones={[{ valor: 'todos', etiqueta: 'Todos' }, { valor: 'sin_asignar', etiqueta: 'Sin asignar' }, { valor: 'mios', etiqueta: 'Míos' }]} />
          <PanelFiltros busqueda={texto} onBusqueda={setTexto} placeholder="Número, título, persona o placa"
            etiquetaBusqueda="Buscar tickets por número, título, persona o placa" aplicados={aplicados} onQuitar={quitar} onLimpiar={limpiarPanel}
            onAplicar={() => undefined}
            campos={(
              <>
                <CampoFiltro tipo="multi" rotulo="Sistema" todos="Todos" nombreGrupo="Sistemas" opciones={opc((opciones?.sistemas ?? []).filter((s) => !s.esCanal))}
                  seleccion={filtros.sistemaIds} onCambio={(v) => filtrar({ sistemaIds: v })} />
                <CampoFiltro tipo="multi" rotulo="Área" todos="Todas" nombreGrupo="Áreas" opciones={opc(opciones?.areas ?? [])}
                  seleccion={filtros.areaIds} onCambio={(v) => filtrar({ areaIds: v })} />
                <CampoFiltro tipo="multi" rotulo="Prioridad" todos="Todas" nombreGrupo="Prioridades"
                  opciones={(opciones?.prioridades ?? []).map((p) => ({ value: p.codigo, label: p.nombre }))}
                  seleccion={filtros.prioridades} onCambio={(v) => filtrar({ prioridades: v })} />
                {puedeOperar && <FiltroResponsable personas={personas} onPedir={pedirPersonas} valor={filtros.asignableId} onCambio={(v) => filtrar({ asignableId: v })} />}
              </>
            )} />
        </div>

        {fase === 'cargando' && <Esqueleto etiqueta="Cargando los tickets" filas={6} />}
        {fase === 'error' && <ErrorDeCarga titulo="No pudimos cargar los tickets." onReintentar={() => setRefresco((n) => n + 1)} />}
        {fase === 'lista' && datos && total === 0 && (conFiltro ? (
          <FlitEmpty>
            <p className="m-0">Ningún ticket coincide con lo que buscas. Quita un filtro o cambia la búsqueda.</p>
            <GradientButton variant="secondary" className="mt-3" onClick={quitarTodo}>Quitar filtros</GradientButton>
          </FlitEmpty>
        ) : datos.conteos.resuelto > 0 ? (
          <FlitEmpty>
            <p className="m-0">No hay tickets abiertos. Los resueltos en los últimos 30 días están en «Resuelto».</p>
            <GradientButton variant="secondary" className="mt-3" onClick={() => setEstado('resuelto')}>Ver los resueltos</GradientButton>
          </FlitEmpty>
        ) : (
          <FlitEmpty>
            <p className="m-0">Todavía no hay tickets. Llegan solos desde los sistemas conectados{puedeCrear && ', y también puedes crear uno aquí'}.</p>
            {botonCrear(true)}
          </FlitEmpty>
        ))}
        {fase === 'lista' && datos && total > 0 && (
          <>
            <TablaTickets datos={datos} prioridades={opciones?.prioridades ?? []} puedeOperar={puedeOperar} tomando={tomando}
              onTomar={(t) => { void tomar(t); }} onAsignar={setAsignando} />
            <Paginacion total={total} page={pagina} totalPaginas={Math.max(1, Math.ceil(total / datos.tamano))} sustantivo="tickets" singular="ticket"
              onPrev={() => setPagina((p) => p - 1)} onNext={() => setPagina((p) => p + 1)} />
          </>
        )}
      </section>

      {creando && (
        <ModalCrearTicket opciones={opciones} falloOpciones={falloOpciones} onReintentarOpciones={reintentarOpciones} onCerrar={() => setCreando(false)}
          onCreado={() => { setCreando(false); refrescar(); }} />
      )}
      {asignando && (
        <ModalAsignar numero={asignando.numero} responsable={asignando.responsable} bloqueado={asignando.estado === 'resuelto'} onAsignar={asignar} onCerrar={cerrarAsignar}
          aviso={cambio && <ALaVista><InlineAlert tono="warn" titulo="Este ticket cambió mientras lo tenías abierto."><p className="m-0">{cambio}</p></InlineAlert></ALaVista>} />
      )}
    </div>
  );
}
