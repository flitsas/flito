// SOLO MAQUETA (Épica #15202): detalle del ticket. La nota interna se escribe en la página; al cliente solo se le escribe en
// un modal aparte, que se abre junto a sus datos, dice a quién le llega y repite su nombre en el botón.
import { useState, type ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import PageHeaderCard from '@/components/flit/PageHeaderCard';
import FlitModal from '@/components/flit/FlitModal';
import GradientButton from '@/components/flit/GradientButton';
import InlineAlert from '@/components/flit/InlineAlert';
import StatusChip from '@/components/flit/StatusChip';
import FiltroSegmentado from '@/components/flit/FiltroSegmentado';
import { FlitEmpty, flitBtnSecondarySm, flitInp } from '@/components/flit/flitPageKit';
import { Icono } from '@/components/flit/kit/Icono';
import { toastOk } from '@/components/flit/ToastFlito';
import { SOLUCION, YO, persona, type Ticket } from './datos';
import { Campo, ChipAns, ChipEstado, Estados, R, Tarjeta, TextoPrioridad, tenue, useVista } from './piezas';
import { useModal, useTickets } from './estado';
import { ModalAgrupar } from './Incidentes';
import { ModalEditar } from './Extras';
import { ModalAsignar, ModalCliente, ModalEstado, type Proposito } from './Modales';

interface Evento { id: number; quien: string; cuando: string; que: string; texto?: string; publico?: boolean; nota?: boolean; adjunto?: string }
function eventos(t: Ticket): Evento[] {
  const n = t.reporta;
  const alta: Evento[] = [
    { id: 2, quien: 'FLITO', cuando: t.creado, que: `le avisó a ${n} que recibimos su ticket`, publico: true },
    { id: 1, quien: n, cuando: t.creado, que: `creó el ticket desde ${t.canal === 'API' ? t.sistema : t.canal}` },
  ];
  if (!t.responsable) return [{ id: 3, quien: 'FLITO', cuando: '30 dic, 8:00 a. m.', que: 'avisó a Soporte que el ANS venció' }, ...alta];
  if (t.n === 100033) return [
    { id: 5, quien: YO, cuando: '29 dic, 3:10 p. m.', que: `le preguntó a ${n}`, texto: '¿El número de celular que tiene registrado termina en 00?', publico: true },
    { id: 4, quien: YO, cuando: '29 dic, 3:02 p. m.', que: 'escribió una nota interna', texto: 'El proveedor de mensajes no reporta fallas. Puede ser el número.', nota: true }, ...alta];
  if (t.incidente) return [
    { id: 6, quien: t.responsable!, cuando: '30 dic, 9:20 a. m.', que: `tomó el incidente ${t.incidente} con sus tickets` },
    { id: 5, quien: 'FLITO', cuando: '30 dic, 9:18 a. m.', que: `lo agrupó en el incidente ${t.incidente}` }, ...alta];
  if (t.n !== 100042) return [{ id: 4, quien: YO, cuando: '30 dic, 8:40 a. m.', que: `le asignó el ticket a ${t.responsable}` }, ...alta];
  return [
    { id: 7, quien: 'Óscar Ficticio', cuando: '30 dic, 9:48 a. m.', que: 'escribió una nota interna', texto: 'Es el mismo caso de noviembre: el PDF se generó antes de la segunda firma. No decirle al cliente que fue la cola, solo que ya quedó.', nota: true, adjunto: 'registro-firma.pdf' },
    { id: 6, quien: YO, cuando: '30 dic, 9:05 a. m.', que: `le contó un avance a ${n}`, texto: 'Ya encontramos la causa y estamos corrigiendo su documento.', publico: true },
    { id: 5, quien: YO, cuando: '30 dic, 8:20 a. m.', que: 'cambió el estado de Nuevo a En gestión' },
    { id: 4, quien: YO, cuando: '30 dic, 8:20 a. m.', que: 'tomó el ticket' }, ...alta];
}

function Bitacora({ t, puedeNota }: { t: Ticket; puedeNota: boolean }) {
  const [ver, setVer] = useState<'todo' | 'notas' | 'cliente'>('todo');
  const [nota, setNota] = useState(''); const [mias, setMias] = useState<Evento[]>([]);
  const lista = [...mias, ...eventos(t)].filter((e) => (ver === 'todo' ? true : ver === 'notas' ? e.nota : e.publico));
  return (
    <Tarjeta titulo="Bitácora" icono="log-mensajes">
      {puedeNota && (
        <div className="mb-4 rounded-[9px] bg-[var(--kit-hover)] p-3.5">
          <Campo rotulo="Nota interna" ayuda={<span className="inline-flex items-center gap-1.5"><Icono nombre="candado" size={14} />Solo la ve el equipo. {t.reporta} no la recibe.</span>}>
            {(a) => <textarea {...a} className={`${flitInp} min-h-20 resize-y`} placeholder="Qué encontraste, qué falta, a quién le preguntaste…" value={nota} onChange={(e) => setNota(e.target.value)} />}
          </Campo>
          <div className="mt-2.5 flex flex-wrap items-center justify-end gap-2">
            <button type="button" className={flitBtnSecondarySm}><Icono nombre="archivo-subir" size={14} />Adjuntar</button>
            <button type="button" className={flitBtnSecondarySm} disabled={!nota.trim()} onClick={() => { setMias((m) => [{ id: 100 + m.length, quien: YO, cuando: 'Ahora', que: 'escribió una nota interna', texto: nota, nota: true }, ...m]); setNota(''); toastOk('Guardaste la nota interna.'); }}><Icono nombre="candado" size={14} />Guardar nota interna</button>
          </div>
        </div>
      )}
      <FiltroSegmentado ariaLabel="Qué ver de la bitácora" valor={ver} onCambio={setVer} opciones={[{ valor: 'todo', etiqueta: 'Todo' }, { valor: 'notas', etiqueta: 'Notas internas' }, { valor: 'cliente', etiqueta: 'Lo que recibió el cliente' }]} />
      <ol className="m-0 mt-3 list-none flex flex-col gap-3 p-0">
        {lista.map((e) => (
          <li key={e.id} className="flex gap-3">
            <span aria-hidden="true" className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${e.publico ? 'bg-[var(--kit-azul-relleno)] text-white' : 'bg-[var(--kit-hover)] text-[color:var(--color-text-tertiary)]'}`}><Icono nombre={e.publico ? 'correo' : e.nota ? 'candado' : 'punto'} size={15} /></span>
            <div className="min-w-0 flex-1">
              <p className="m-0 text-sm"><strong className="font-semibold">{e.quien === YO ? 'Tú' : e.quien}</strong> {e.quien === YO ? e.que.replace('escribió', 'escribiste').replace('cambió', 'cambiaste').replace('tomó', 'tomaste').replace('asignó', 'asignaste').replace('preguntó', 'preguntaste').replace('contó', 'contaste') : e.que}</p>
              <p className={`m-0 mt-0.5 flex flex-wrap items-center gap-2 text-xs ${tenue}`}>{e.cuando}{e.publico && <StatusChip tone="active">Lo recibió el cliente</StatusChip>}{e.nota && <StatusChip tone="neutral">Interna</StatusChip>}</p>
              {e.texto && <p className={`m-0 mt-1.5 rounded-[9px] border px-3 py-2 text-sm ${e.publico ? 'border-[color:var(--kit-azul)]' : 'border-transparent bg-[var(--kit-hover)]'}`}>{e.texto}</p>}
              {e.adjunto && <button type="button" className="btn ghost sm !h-8 !min-h-0 !px-0"><Icono nombre="documento" size={14} />{e.adjunto}</button>}
            </div>
          </li>
        ))}
        {!lista.length && <li className={`text-sm ${tenue}`}>Todavía no hay nada aquí.</li>}
      </ol>
    </Tarjeta>
  );
}

const Dato = ({ d, children }: { d: string; children: ReactNode }) => <><dt>{d}</dt><dd>{children}</dd></>;

export default function Detalle() {
  const vista = useVista();
  const { n } = useParams(); const { tickets, cambiar } = useTickets();
  const t = tickets.find((x) => x.n === Number(n)) ?? null;
  const [modal, abrir, cerrar] = useModal(); const [q] = useSearchParams();
  if (vista !== 'lleno') return (
    <div className="mx-auto max-w-[1600px] flex flex-col gap-4">
      <PageHeaderCard title={`Ticket ${n}`} icono="log-qx" miga={[{ etiqueta: 'Soporte', to: R }]} />
      <Estados vista={vista} cosa="el ticket" vacio={<><p className="m-0">No encontramos este ticket. Revisa el número o búscalo en la bandeja.</p><Link to={R} className="btn secondary mt-3">Ir a la bandeja</Link></>}>{null}</Estados>
    </div>
  );
  if (!t) return <FlitEmpty><p className="m-0">No encontramos este ticket. Revisa el número o búscalo en la bandeja.</p><Link to={R} className="btn secondary mt-3">Ir a la bandeja</Link></FlitEmpty>;
  const abierto = t.estado !== 'resuelto'; const p = persona(t.responsable);
  const [tipoModal, arg] = (modal ?? '').split('-');
  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-4">
      <PageHeaderCard title={`${t.n} · ${t.titulo}`} icono="log-qx" miga={[{ etiqueta: 'Soporte', to: R }]}
        detalle={<div className="mt-2 flex flex-wrap items-center gap-2"><ChipEstado e={t.estado} /><ChipAns t={t} /><TextoPrioridad p={t.prioridad} /></div>}
        actions={<>
          {abierto && <GradientButton variant="secondary" onClick={() => abrir('asignar')}>{t.responsable ? 'Reasignar' : 'Asignar'}</GradientButton>}
          {abierto && t.responsable && <GradientButton variant="secondary" onClick={() => abrir('estado')}>Cambiar estado</GradientButton>}
          {!t.responsable ? <GradientButton onClick={() => { cambiar(t.n, { responsable: YO, estado: 'gestion' }); toastOk(`Tomaste el ticket ${t.n}. Quedó En gestión.`); }}>Tomar ticket</GradientButton>
            : t.estado === 'espera' ? <GradientButton onClick={() => { cambiar(t.n, { estado: 'gestion', ans: 'a_tiempo', ansTexto: 'Quedan 3 h' }); toastOk('Retomaste el ticket. El reloj volvió a correr y el enlace de la pregunta ya no sirve.'); }}>Retomar</GradientButton>
              : t.estado === 'resuelto' ? <GradientButton variant="secondary" onClick={() => abrir('reabrir')}>Reabrir</GradientButton>
                : !t.incidente && <GradientButton onClick={() => abrir('cliente-solucion')}>Resolver</GradientButton>}
        </>} />
      {q.has('cambio') && <InlineAlert tono="warn" titulo="Óscar Ficticio cambió este ticket mientras lo tenías abierto."><p className="m-0">Ya ves los datos nuevos. Lo que escribiste sigue aquí: revísalo y vuelve a guardar.</p></InlineAlert>}
      {!t.responsable && <InlineAlert tono="warn" titulo={`Nadie ha tomado este ticket. Espera hace ${t.espera}.`} />}
      {t.estado === 'espera' && <InlineAlert tono="info" titulo={`Esperamos la respuesta de ${t.reporta} desde el 29 de diciembre.`}><p className="m-0">Cuando responda te avisamos y el reloj vuelve a correr. Si no responde antes del 5 de enero, el ticket vuelve solo a En gestión.</p></InlineAlert>}
      {t.incidente && <InlineAlert tono="info" titulo={`Es parte del incidente ${t.incidente}, con 13 tickets más.`} accion={<Link to={`${R}/incidentes/${t.incidente}`} className="btn secondary sm">Ver incidente</Link>}><p className="m-0">Se resuelve desde el incidente, para responderles a todos a la vez.</p></InlineAlert>}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:grid-rows-[auto_1fr] lg:items-start">
        <div className="flex flex-col gap-4 lg:col-start-1">
          <Tarjeta titulo="Lo que reportó" icono="documento">
            <p className="m-0 max-w-[75ch] text-sm leading-relaxed">{t.detalle}</p>
            {t.adjuntos && <><ul className="m-0 mt-3 flex list-none flex-wrap gap-2 p-0" aria-label="Adjuntos">{t.adjuntos.map((a) => <li key={a}><button type="button" className={flitBtnSecondarySm}><Icono nombre="documento" size={14} />{a}</button></li>)}</ul><p className={`m-0 mt-2 text-[0.8125rem] ${tenue}`}>Archivo externo, sin analizar. Ábrelo solo si lo esperabas.</p></>}
          </Tarjeta>
          {t.n === 100042 && abierto && (
            <Tarjeta titulo="Esto ya se resolvió antes" icono="destello" accion={<Link to={`${R}/incidentes/${SOLUCION.incidente}`} className="btn ghost sm !px-0">Incidente {SOLUCION.incidente} · {SOLUCION.fecha}</Link>}>
              <dl className="m-0 grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[auto_minmax(0,1fr)]">
                <dt className={tenue}>Causa</dt><dd className="m-0">{SOLUCION.causa}</dd>
                <dt className={tenue}>Qué se hizo</dt><dd className="m-0">{SOLUCION.solucion}</dd>
              </dl>
              <button type="button" className={`${flitBtnSecondarySm} mt-3`} onClick={() => abrir('cliente-sugerida')}>Usar la misma respuesta</button>
            </Tarjeta>
          )}
        </div>
        <aside className="flex flex-col gap-4 lg:col-start-2 lg:row-span-2 lg:row-start-1" aria-label="Datos del ticket">
          <Tarjeta titulo="Quién lo reportó" icono="persona">
            <p className="m-0 text-sm font-semibold">{t.reporta}</p><p className={`m-0 break-words text-sm ${tenue}`}>{t.correo}</p>
            {abierto && !t.incidente && <GradientButton variant="secondary" size="sm" className="mt-3 w-full" onClick={() => abrir('cliente-dato')}><Icono nombre="correo" size={16} />Escribir al cliente</GradientButton>}
          </Tarjeta>
          <Tarjeta titulo="Datos" icono="lista" accion={abierto ? <button type="button" className={flitBtnSecondarySm} onClick={() => abrir('editar')}>Editar</button> : undefined}>
            <dl className="dl-lateral">
              <Dato d="Responsable">{t.responsable ? <>{t.responsable === YO ? 'Tú' : t.responsable}{(!p?.cuenta || p.sinAcceso) && <><small className={`block font-normal ${tenue}`}>Responde por correo</small>{abierto && <button type="button" className="btn ghost sm !h-auto !min-h-0 !px-0" onClick={() => toastOk('Enviamos un enlace nuevo. El anterior ya no sirve.')}>Reenviar enlace</button>}</>}</> : 'Sin asignar'}</Dato>
              <Dato d="Área">{t.area}</Dato><Dato d="Tipo">{t.tipo}</Dato><Dato d="Prioridad">{t.prioridad}</Dato>
              <Dato d="Sistema">{t.sistema}</Dato><Dato d="Módulo">{t.modulo}{t.submodulo && ` › ${t.submodulo}`}</Dato>
              <Dato d="Entró por">{t.canal === 'API' ? t.sistema : t.canal}</Dato>
              {t.referencia && <Dato d="Trámite">{t.referencia}</Dato>}
              <Dato d="Creado">{t.creado}</Dato>
              <Dato d="Incidente">{t.incidente ? <Link to={`${R}/incidentes/${t.incidente}`} className="text-[color:var(--color-action)] underline">Incidente {t.incidente}</Link> : abierto ? <button type="button" className="btn ghost sm !h-auto !min-h-0 !px-0" onClick={() => abrir('incidente')}>Agregar a uno</button> : 'Ninguno'}</Dato>
            </dl>
          </Tarjeta>
        </aside>
        <div className="lg:col-start-1"><Bitacora t={t} puedeNota /></div>
      </div>

      {tipoModal === 'editar' && <ModalEditar t={t} onCerrar={cerrar} />}
      {tipoModal === 'incidente' && <ModalAgrupar numeros={[t.n]} onCerrar={cerrar} />}
      {tipoModal === 'asignar' && <ModalAsignar t={t} onCerrar={cerrar} />}
      {tipoModal === 'estado' && <ModalEstado t={t} onCerrar={cerrar} onResolver={() => abrir('cliente-solucion')} />}
      {tipoModal === 'cliente' && <ModalCliente key={arg} t={t} inicial={(arg === 'sugerida' ? 'solucion' : arg) as Proposito} sugerida={arg === 'sugerida'} onCerrar={cerrar} />}
      {tipoModal === 'reabrir' && <ModalReabrir t={t} onCerrar={cerrar} onHecho={() => cambiar(t.n, { estado: 'gestion', ans: 'a_tiempo', ansTexto: 'Quedan 8 h' })} />}
    </div>
  );
}

function ModalReabrir({ t, onCerrar, onHecho }: { t: Ticket; onCerrar: () => void; onHecho: () => void }) {
  const [m, setM] = useState('');
  return (
    <FlitModal title="Reabrir ticket" antetitulo={`Ticket ${t.n}`} icono="reintento" onClose={onCerrar}>
      <Campo rotulo="¿Por qué lo reabres?" ayuda={`Queda en la bitácora. A ${t.reporta} no le llega ningún correo.`}>{(a) => <textarea {...a} className={`${flitInp} min-h-24`} value={m} onChange={(e) => setM(e.target.value)} />}</Campo>
      <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><GradientButton variant="secondary" onClick={onCerrar}>Volver</GradientButton><GradientButton disabled={!m.trim()} onClick={() => { onHecho(); toastOk('Reabriste el ticket. Quedó En gestión.'); onCerrar(); }}>Reabrir ticket</GradientButton></div>
    </FlitModal>
  );
}
