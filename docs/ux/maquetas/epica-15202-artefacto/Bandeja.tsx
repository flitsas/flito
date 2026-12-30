// SOLO MAQUETA (Épica #15202): bandeja de tickets. Orden fijo: nadie los ha tomado → vencidos o por vencer → en curso → en espera.
import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { FlitTable, FlitTh, FlitTr, flitBtnSecondarySm } from '@/components/flit/flitPageKit';
import { Embudo } from '@/components/flit/Bloques';
import FiltroSegmentado from '@/components/flit/FiltroSegmentado';
import PanelFiltros from '@/components/flit/PanelFiltros';
import CampoFiltro from '@/components/flit/CampoFiltro';
import Paginacion from '@/components/flit/Paginacion';
import StatusChip from '@/components/flit/StatusChip';
import MenuFila from '@/components/flit/MenuFila';
import GradientButton from '@/components/flit/GradientButton';
import { Icono } from '@/components/flit/kit/Icono';
import { toastOk } from '@/components/flit/ToastFlito';
import { AREAS, INCIDENTES, PERSONAS, SISTEMAS, YO, persona, type Ticket } from './datos';
import { ChipAns, ChipEstado, Estados, Modulo, R, TextoPrioridad, tenue, useVista } from './piezas';
import { useModal, useTickets } from './estado';
import { ModalAsignar } from './Modales';
import ModalCrear from './Crear';
import { ModalAgrupar } from './Incidentes';

const opc = (l: string[]) => l.map((x) => ({ value: x, label: x }));
type Conjunto = 'todos' | 'sin' | 'mios';

export default function Bandeja() {
  const vista = useVista();
  const navigate = useNavigate();
  const { tickets, cambiar } = useTickets();
  const [modal, abrir, cerrar] = useModal(); const [q] = useSearchParams();
  const [conjunto, setConjunto] = useState<Conjunto>('todos');
  const [estado, setEstado] = useState('');
  const [texto, setTexto] = useState('');
  const [f, setF] = useState<Record<string, string[]>>({ sistema: [], area: [], prioridad: [], responsable: [], ans: [] });
  const [marcados, setMarcados] = useState<Set<number>>(new Set(q.has('demo') ? [100042, 100051] : []));
  const [asignar, setAsignar] = useState<Ticket | null>(null);

  const visibles = tickets.filter((t) => !t.incidente
    && (estado ? t.estado === estado : t.estado !== 'resuelto')
    && (conjunto === 'sin' ? !t.responsable : conjunto === 'mios' ? t.responsable === YO : true)
    && (!f.sistema.length || f.sistema.includes(t.sistema)) && (!f.area.length || f.area.includes(t.area))
    && (!f.prioridad.length || f.prioridad.includes(t.prioridad)) && (!f.responsable.length || f.responsable.includes(t.responsable ?? ''))
    && (!f.ans.length || f.ans.includes(t.ans))
    && (!texto || `${t.n} ${t.titulo} ${t.reporta} ${t.correo} ${t.referencia ?? ''}`.toLowerCase().includes(texto.toLowerCase())));
  const urgente = (t: Ticket) => t.ans === 'vencido' || t.ans === 'por_vencer';
  const conIncidentes = conjunto !== 'mios' && !texto && estado !== 'espera' && estado !== 'resuelto' && Object.values(f).every((v) => !v.length);
  const grupos: { id: string; titulo: string; nota?: string; filas: Ticket[]; incidentes?: typeof INCIDENTES }[] = [
    { id: 'sin', titulo: 'Nadie los ha tomado', nota: 'El más antiguo espera hace 1 día y 1 h', filas: visibles.filter((t) => !t.responsable), incidentes: conIncidentes && estado !== 'gestion' ? INCIDENTES.filter((i) => !i.responsable) : [] },
    { id: 'urg', titulo: 'Vencidos o por vencer', filas: visibles.filter((t) => t.responsable && t.estado === 'gestion' && urgente(t)), incidentes: conIncidentes && estado !== 'nuevo' && conjunto === 'todos' ? INCIDENTES.filter((i) => i.responsable) : [] },
    { id: 'cur', titulo: 'En curso, a tiempo', filas: visibles.filter((t) => t.responsable && t.estado !== 'espera' && t.estado !== 'resuelto' && !urgente(t)) },
    { id: 'esp', titulo: 'En espera', nota: 'El reloj está en pausa', filas: visibles.filter((t) => t.estado === 'espera') },
    { id: 'res', titulo: 'Resueltos en los últimos 30 días', filas: visibles.filter((t) => t.estado === 'resuelto') },
  ].filter((g) => g.filas.length || g.incidentes?.length);

  const aplicados = Object.entries(f).flatMap(([k, v]) => v.map((x) => ({ id: `${k}|${x}`, etiqueta: k === 'ans' ? ({ vencido: 'ANS vencido', por_vencer: 'Por vencer', a_tiempo: 'A tiempo', pausa: 'En pausa' } as Record<string, string>)[x] : x })));
  const poner = (k: string) => (v: string[]) => setF((p) => ({ ...p, [k]: v }));
  const limpiar = () => { setF({ sistema: [], area: [], prioridad: [], responsable: [], ans: [] }); setTexto(''); };
  const tomar = (t: Ticket) => { cambiar(t.n, { responsable: YO, estado: 'gestion' }); toastOk(`Tomaste el ticket ${t.n}. Quedó En gestión.`); };
  const alternar = (n: number) => setMarcados((s) => { const x = new Set(s); if (x.has(n)) x.delete(n); else x.add(n); return x; });
  const cuenta = (e: string, m: number) => tickets.filter((t) => t.estado === e && !t.incidente).length + m;

  const cabeza = (g: { id: string; titulo: string; nota?: string; filas: Ticket[]; incidentes?: typeof INCIDENTES }): ReactNode => (
    <tr><th scope="rowgroup" colSpan={7} className="border-t border-[color:var(--color-border)] bg-[var(--kit-hover)] px-3.5 py-2 text-left">
      <span className="flex flex-wrap items-center gap-x-2 text-sm font-semibold">
        {g.id === 'sin' && <Icono nombre="alerta" size={16} className="text-[color:var(--kit-naranja-texto)]" />}
        {g.titulo} · {g.filas.length + (g.incidentes ?? []).reduce((a, i) => a + i.tickets, 0)}
        {g.nota && <span className={`font-normal ${tenue}`}>{g.nota}</span>}
      </span>
    </th></tr>
  );

  return (
    <Modulo onCrear={() => abrir('crear')}>
      <section aria-labelledby="titulo-tickets" className="flex flex-col gap-3">
        <h2 id="titulo-tickets" className="sr-only">Tickets</h2>
        <Embudo etiqueta="Filtrar por estado" activo={estado} onElegir={(e) => setEstado(e === estado ? '' : e)}
          chips={[{ id: 'nuevo', etiqueta: 'Nuevo', cuenta: cuenta('nuevo', 5) }, { id: 'gestion', etiqueta: 'En gestión', cuenta: cuenta('gestion', 19) }, { id: 'espera', etiqueta: 'En espera', cuenta: cuenta('espera', 0) }, { id: 'resuelto', etiqueta: 'Resuelto', cuenta: cuenta('resuelto', 63) }]} />
        <div className="grid gap-3 lg:grid-cols-[auto_minmax(0,1fr)] lg:items-start">
          <FiltroSegmentado<Conjunto> ariaLabel="Qué tickets ver" valor={conjunto} onCambio={setConjunto}
            opciones={[{ valor: 'todos', etiqueta: 'Todos' }, { valor: 'sin', etiqueta: 'Sin asignar', cuenta: tickets.filter((t) => !t.responsable).length + 5 }, { valor: 'mios', etiqueta: 'Míos', cuenta: tickets.filter((t) => t.responsable === YO).length }]} />
          <PanelFiltros busqueda={texto} onBusqueda={setTexto} placeholder="Número, título, persona o placa" etiquetaBusqueda="Buscar tickets por número, título, persona o placa"
            aplicados={aplicados} onQuitar={(id) => { const [k, v] = id.split('|'); poner(k)(f[k].filter((x) => x !== v)); }} onLimpiar={limpiar} onAplicar={() => undefined}
            campos={<>
              <CampoFiltro tipo="multi" rotulo="Sistema" todos="Todos" nombreGrupo="Sistemas" opciones={opc(SISTEMAS)} seleccion={f.sistema} onCambio={poner('sistema')} />
              <CampoFiltro tipo="multi" rotulo="Área" todos="Todas" nombreGrupo="Áreas" opciones={opc(AREAS)} seleccion={f.area} onCambio={poner('area')} />
              <CampoFiltro tipo="multi" rotulo="Prioridad" todos="Todas" nombreGrupo="Prioridades" opciones={opc(['Alta', 'Media', 'Baja'])} seleccion={f.prioridad} onCambio={poner('prioridad')} />
              <CampoFiltro tipo="multi" rotulo="Responsable" todos="Todos" nombreGrupo="Responsables" opciones={opc(PERSONAS.map((p) => p.nombre))} seleccion={f.responsable} onCambio={poner('responsable')} />
              <CampoFiltro tipo="multi" rotulo="ANS" todos="Todos" nombreGrupo="Situación del ANS" seleccion={f.ans} onCambio={poner('ans')}
                opciones={[{ value: 'vencido', label: 'Vencido' }, { value: 'por_vencer', label: 'Por vencer' }, { value: 'a_tiempo', label: 'A tiempo' }, { value: 'pausa', label: 'En pausa' }]} />
            </>} />
        </div>
        {marcados.size > 0 && (
          <div className="barra-tabla" data-modo="seleccion">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <p className="m-0 mr-auto text-base font-semibold" aria-live="polite">{marcados.size} {marcados.size === 1 ? 'ticket marcado' : 'tickets marcados'}</p>
              <GradientButton variant="ghost" size="sm" className="!text-[color:var(--color-text-primary)]" onClick={() => setMarcados(new Set())}>Quitar selección</GradientButton>
              <GradientButton variant="secondary" size="sm" className="w-full sm:w-auto" onClick={() => abrir('agrupar')}>Agrupar en un incidente</GradientButton>
            </div>
          </div>
        )}
        <Estados vista={vista !== 'lleno' ? vista : grupos.length ? 'lleno' : 'vacio-filtro'} cosa="los tickets"
          vacio={<><p className="m-0">Todavía no hay tickets. Llegan solos desde los sistemas conectados, y también puedes crear uno aquí.</p><button type="button" className="btn secondary mt-3" onClick={() => abrir('crear')}>Crear ticket</button></>}
          vacioFiltro={<><p className="m-0">Ningún ticket coincide con lo que buscas. Quita un filtro o cambia la búsqueda.</p><button type="button" className="btn secondary mt-3" onClick={() => { limpiar(); setEstado(''); setConjunto('todos'); if (vista !== 'lleno') navigate(R); }}>Quitar filtros</button></>}>
          <FlitTable label="Tickets de soporte">
            <thead><FlitTr>
              <FlitTh estrecha aria-label="Marcar" /><FlitTh>Ticket</FlitTh><FlitTh>Prioridad</FlitTh><FlitTh>Estado</FlitTh><FlitTh>ANS</FlitTh><FlitTh>Responsable</FlitTh><FlitTh aria-label="Acciones" />
            </FlitTr></thead>
            {grupos.map((g) => (
              <tbody key={g.id}>
                {cabeza(g)}
                {g.incidentes?.map((i) => (
                  <FlitTr key={`i${i.n}`}>
                    <td className="px-3 py-2.5 max-lg:hidden" />
                    <td className="px-3.5 py-2.5" data-celda-titulo=""><div>
                      <Link to={`${R}/incidentes/${i.n}`} className="font-semibold text-[color:var(--color-action)] underline-offset-2 hover:underline">Incidente {i.n} · {i.titulo}</Link>
                      <span className={`block text-[0.8125rem] ${tenue}`}>{i.sistema} · {i.modulo} · {i.tickets} tickets de {i.personas} personas</span>
                    </div></td>
                    <td className="px-3.5 py-2.5"><TextoPrioridad p={i.n === 12 ? 'Alta' : 'Media'} /></td>
                    <td className="px-3.5 py-2.5"><ChipEstado e={i.responsable ? 'gestion' : 'nuevo'} /></td>
                    <td className="px-3.5 py-2.5"><ChipAns t={i.n === 13 ? { ans: 'a_tiempo', ansTexto: 'Quedan 7 h' } : i.n === 12 ? { ans: 'por_vencer', ansTexto: 'Vence en 45 min' } : { ans: 'vencido', ansTexto: 'Vencido hace 1 h' }} /></td>
                    <td className="px-3.5 py-2.5 text-sm">{i.responsable ?? <span><StatusChip tone="warning">Sin asignar</StatusChip><span className={`mt-0.5 block text-xs ${tenue}`}>Hace 25 min</span></span>}</td>
                    <td className="px-3.5 py-2.5 text-right"><Link className={flitBtnSecondarySm} to={`${R}/incidentes/${i.n}`} aria-label={`Ver el incidente ${i.n}`}>Ver</Link></td>
                  </FlitTr>
                ))}
                {g.filas.map((t) => (
                  <FlitTr key={t.n} marcada={marcados.has(t.n)}>
                    <td className="px-3 py-2.5">{t.estado !== 'resuelto' && <input type="checkbox" className="h-4 w-4 accent-[var(--kit-azul)]" checked={marcados.has(t.n)} onChange={() => alternar(t.n)} aria-label={`Marcar el ticket ${t.n}`} />}</td>
                    <td className="px-3.5 py-2.5" data-celda-titulo=""><div>
                      <Link to={`${R}/tickets/${t.n}`} className="font-semibold text-[color:var(--color-action)] underline-offset-2 hover:underline">{t.n} · {t.titulo}</Link>
                      <span className={`block text-[0.8125rem] ${tenue}`}>{t.sistema} · {t.modulo}</span>
                    </div></td>
                    <td className="px-3.5 py-2.5"><TextoPrioridad p={t.prioridad} /></td>
                    <td className="px-3.5 py-2.5"><ChipEstado e={t.estado} /></td>
                    <td className="px-3.5 py-2.5"><ChipAns t={t} /></td>
                    <td className="px-3.5 py-2.5 text-sm">
                      {t.responsable ? <span>{t.responsable === YO ? 'Tú' : t.responsable}{(!persona(t.responsable)?.cuenta || persona(t.responsable)?.sinAcceso) && <span className={`block text-xs ${tenue}`}>Responde por correo</span>}</span>
                        : <span><StatusChip tone="warning">Sin asignar</StatusChip><span className={`mt-0.5 block text-xs ${tenue}`}>Hace {t.espera}</span></span>}
                    </td>
                    <td className="px-3.5 py-2.5">
                      <span className="flex items-center justify-end gap-1.5">
                        {!t.responsable && <button type="button" className={flitBtnSecondarySm} onClick={() => tomar(t)} aria-label={`Tomar el ticket ${t.n}`}>Tomar</button>}
                        <MenuFila etiqueta={`Acciones del ticket ${t.n}`} opciones={[
                          { id: 'ver', texto: 'Ver ticket', onElegir: () => navigate(`${R}/tickets/${t.n}`) },
                          ...(t.estado !== 'resuelto' ? [{ id: 'asi', texto: t.responsable ? 'Reasignar' : 'Asignar', onElegir: () => setAsignar(t) }, { id: 'inc', texto: 'Agregar a un incidente', onElegir: () => { setMarcados(new Set([t.n])); abrir('agrupar'); } }] : []),
                        ]} />
                      </span>
                    </td>
                  </FlitTr>
                ))}
              </tbody>
            ))}
          </FlitTable>
          <Paginacion total={grupos.reduce((a, g) => a + g.filas.length + (g.incidentes?.length ?? 0), 0)} page={1} totalPaginas={1} sustantivo="filas" singular="fila" onPrev={() => undefined} onNext={() => undefined} />
        </Estados>
      </section>
      {modal === 'crear' && <ModalCrear onCerrar={cerrar} />}
      {modal === 'agrupar' && <ModalAgrupar numeros={[...marcados]} onCerrar={() => { cerrar(); setMarcados(new Set()); }} />}
      {asignar && <ModalAsignar t={asignar} onCerrar={() => setAsignar(null)} />}
    </Modulo>
  );
}
