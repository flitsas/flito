// SOLO MAQUETA (Épica #15202): incidentes sugeridos y activos, agrupar a mano, sacar un ticket y resolver todos.
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import FlitModal from '@/components/flit/FlitModal';
import GradientButton from '@/components/flit/GradientButton';
import InlineAlert from '@/components/flit/InlineAlert';
import PageHeaderCard from '@/components/flit/PageHeaderCard';
import { FlitTable, FlitTh, FlitTr, flitBtnSecondarySm, flitInp } from '@/components/flit/flitPageKit';
import { toastOk } from '@/components/flit/ToastFlito';
import { INCIDENTES, SOLUCION, ticketsDe, ticket } from './datos';
import { Campo, ChipAns, ChipEstado, Estados, Modulo, OpcionRadio, Pie, R, Tarjeta, TextoPrioridad, area, tenue, useVista } from './piezas';
import { useModal } from './estado';
import { Soluciones } from './Extras';
import ModalCrear from './Crear';
import { CorreoVista } from './Correos';

export function ModalAgrupar({ numeros, onCerrar }: { numeros: number[]; onCerrar: () => void }) {
  const [sel, setSel] = useState('nuevo'); const [titulo, setTitulo] = useState('');
  const k = numeros.length;
  return (
    <FlitModal title={k === 1 ? 'Agregar a un incidente' : `Agrupar ${k} tickets`} icono="todos" wide onClose={onCerrar}>
      <div className="flex flex-col gap-4">
        <p className="m-0 text-sm">Los tickets con la misma causa se resuelven juntos, con una sola respuesta. A los clientes no les llega nada por agruparlos.</p>
        <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0"><legend className="mb-1.5 text-[0.8125rem] font-semibold">¿En cuál incidente?</legend>
          <OpcionRadio nombre="inc" marcada={sel === 'nuevo'} onElegir={() => setSel('nuevo')} titulo="Crear uno nuevo" />
          {INCIDENTES.map((i) => <OpcionRadio key={i.n} nombre="inc" marcada={sel === String(i.n)} onElegir={() => setSel(String(i.n))} titulo={`Incidente ${i.n} · ${i.titulo}`} detalle={`${i.sistema} · ${i.modulo} · ${i.tickets} tickets`} />)}
        </fieldset>
        {sel === 'nuevo' && <Campo rotulo="Nombre del incidente" ayuda="Qué está fallando, en una frase. Solo lo ve el equipo.">{(a) => <input {...a} className={flitInp} value={titulo} onChange={(e) => setTitulo(e.target.value)} />}</Campo>}
      </div>
      <Pie><GradientButton variant="secondary" onClick={onCerrar}>Volver</GradientButton><GradientButton disabled={sel === 'nuevo' && !titulo.trim()} onClick={() => { toastOk(`Agrupaste ${k} ${k === 1 ? 'ticket' : 'tickets'} en el incidente ${sel === 'nuevo' ? 14 : sel}.`); onCerrar(); }}>{sel === 'nuevo' ? 'Crear incidente' : `Agregar al incidente ${sel}`}</GradientButton></Pie>
    </FlitModal>
  );
}

/** Deshacer una agrupación automática: los tickets vuelven a la bandeja y FLITO no los vuelve a juntar. */
function ModalSeparar({ n, total, onCerrar, onHecho }: { n: number; total: number; onCerrar: () => void; onHecho: () => void }) {
  return <FlitModal title={`¿Separar los ${total} tickets?`} antetitulo={`Incidente ${n}`} icono="menos" onClose={onCerrar}><p className="m-0 text-sm">Vuelven a la bandeja uno por uno, con su reloj como iba. FLITO no los vuelve a agrupar. A los clientes no les llega nada.</p>
    <Pie><GradientButton variant="secondary" onClick={onCerrar}>Dejarlos juntos</GradientButton><GradientButton onClick={onHecho}>Separar tickets</GradientButton></Pie></FlitModal>;
}

export function ListaIncidentes() {
  const vista = useVista(); const [modal, abrir, cerrar] = useModal();
  const [nuevos, setNuevos] = useState(INCIDENTES.filter((i) => !i.responsable)); const [mios, setMios] = useState<typeof INCIDENTES>([]);
  const activos = [...mios, ...INCIDENTES.filter((i) => i.responsable)];
  return (
    <Modulo onCrear={() => abrir('crear')}>
      <Estados vista={vista} cosa="los incidentes" vacio={<p className="m-0">No hay incidentes abiertos. Cuando varias personas reporten lo mismo en poco tiempo, FLITO junta sus tickets aquí. También puedes marcarlos en la bandeja y agruparlos tú.</p>}>
        {nuevos.map((i) => (
          <Tarjeta key={i.n} titulo="FLITO agrupó estos tickets y nadie los ha tomado" icono="destello">
            <div className="flex flex-wrap items-center gap-3">
              <div className="min-w-0 flex-1 basis-72">
                <Link to={`${R}/incidentes/${i.n}`} className="font-semibold text-[color:var(--color-action)] hover:underline">Incidente {i.n} · {i.titulo}</Link>
                <p className="m-0 mt-0.5 text-sm">{i.personas} personas reportaron una falla en {i.sistema} · {i.modulo} en 40 minutos.</p>
              </div>
              <div className="flex w-full flex-wrap gap-2 sm:w-auto"><GradientButton variant="ghost" size="sm" onClick={() => abrir('separar')}>No es lo mismo</GradientButton><GradientButton variant="secondary" size="sm" className="w-full sm:w-auto" onClick={() => { setNuevos([]); setMios([{ ...i, responsable: 'Tú' }]); toastOk(`Tomaste el incidente ${i.n} con sus ${i.tickets} tickets.`); }}>Tomar incidente</GradientButton></div>
            </div>
          </Tarjeta>
        ))}
        <section aria-labelledby="activos" className="flex flex-col gap-3">
          <h2 id="activos" className="m-0 text-lg font-semibold">En gestión ({activos.length})</h2>
          <FlitTable label="Incidentes en gestión">
            <thead><FlitTr><FlitTh>Incidente</FlitTh><FlitTh>Tickets</FlitTh><FlitTh>Personas</FlitTh><FlitTh>Desde</FlitTh><FlitTh>Responsable</FlitTh><FlitTh aria-label="Acciones" /></FlitTr></thead>
            <tbody>{activos.map((i) => (
              <FlitTr key={i.n}>
                <td className="px-3.5 py-2.5" data-celda-titulo=""><div><Link to={`${R}/incidentes/${i.n}`} className="font-semibold text-[color:var(--color-action)] hover:underline">Incidente {i.n} · {i.titulo}</Link><span className={`block text-[0.8125rem] ${tenue}`}>{i.sistema} · {i.modulo}</span></div></td>
                <td className="px-3.5 py-2.5 tabular-nums">{i.tickets}</td><td className="px-3.5 py-2.5 tabular-nums">{i.personas}</td><td className="px-3.5 py-2.5 text-sm">{i.desde}</td><td className="px-3.5 py-2.5 text-sm">{i.responsable}</td>
                <td className="px-3.5 py-2.5 text-right"><Link className={flitBtnSecondarySm} to={`${R}/incidentes/${i.n}`} aria-label={`Ver el incidente ${i.n}`}>Ver</Link></td>
              </FlitTr>))}</tbody>
          </FlitTable>
        </section>
        <Soluciones />
      </Estados>
      {modal === 'crear' && <ModalCrear onCerrar={cerrar} />}
      {modal === 'separar' && <ModalSeparar n={13} total={5} onCerrar={cerrar} onHecho={() => { setNuevos([]); toastOk('Separaste los 5 tickets. Ya están en la bandeja.'); cerrar(); }} />}
    </Modulo>
  );
}

function ModalResolver({ n, personas, total, onCerrar, onHecho }: { n: number; personas: string[]; total: number; onCerrar: () => void; onHecho: () => void }) {
  const [q] = useSearchParams();
  const [paso, setPaso] = useState(q.get('paso') === '2' ? 2 : 1);
  const [causa, setCausa] = useState(n === 12 ? 'El RUNT cambió su certificado y nuestra conexión lo rechazaba.' : '');
  const [sol, setSol] = useState(n === 12 ? 'Actualizar el certificado y reiniciar la consulta.' : '');
  const [resp, setResp] = useState(n === 12 ? 'La consulta al RUNT ya funciona. Puede volver a consultar sus placas.' : '');
  const pers = personas.length;
  return (
    <FlitModal title={paso === 1 ? 'Resolver el incidente' : 'Revisa antes de enviar'} antetitulo={`Incidente ${n} · Paso ${paso} de 2`} icono="doble-check" wide onClose={onCerrar}>
      {paso === 1 ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-4 rounded-[9px] bg-[var(--kit-hover)] p-3.5">
            <p className="m-0 text-sm font-semibold">Para el equipo</p>
            <Campo rotulo="Causa">{(a) => <textarea {...a} className={`${flitInp} min-h-16`} value={causa} onChange={(e) => setCausa(e.target.value)} />}</Campo>
            <Campo rotulo="Qué se hizo" ayuda="Se guarda para proponerlo cuando vuelva a pasar. No escribas nombres, correos ni placas.">{(a) => <textarea {...a} className={`${flitInp} min-h-16`} value={sol} onChange={(e) => setSol(e.target.value)} />}</Campo>
          </div>
          <div className="rounded-[9px] border border-[color:var(--kit-azul)] p-3.5">
            <Campo rotulo="Respuesta para los clientes" ayuda={`Les llega por correo a ${pers} personas. Trátalos de usted y no incluyas datos internos.`}>{(a) => <textarea {...a} className={area} value={resp} onChange={(e) => setResp(e.target.value)} />}</Campo>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <InlineAlert tono="warn" titulo={`Le vas a escribir a ${pers} personas.`}><p className="m-0">Los {total} tickets de esta lista pasan a Resuelto. Si entra otro mientras escribes, queda abierto. Los correos no se pueden deshacer.</p></InlineAlert>
          <div><p className="m-0 mb-1.5 text-[0.8125rem] font-semibold">Así les llega</p><CorreoVista tipo="solucion" t={{ ...ticket(100047)!, titulo: n === 12 ? 'La consulta al RUNT no responde' : INCIDENTES.find((x) => x.n === n)!.titulo }} texto={resp} compacto /></div>
          <details className="rounded-[9px] border border-[color:var(--color-border)] px-3.5 py-2.5 text-sm" open>
            <summary className="cursor-pointer font-semibold">Quiénes lo reciben ({pers})</summary>
            <p className={`m-0 mt-2 text-[0.8125rem] ${tenue}`}>{personas.join(', ')}.</p>
            {n === 12 && <p className="m-0 mt-2 text-[0.8125rem]">Inés Ejemplo y Camilo Ejemplo reportaron dos veces: reciben un solo correo con sus dos números.</p>}
          </details>
        </div>
      )}
      <Pie>{paso === 1 ? <><GradientButton variant="secondary" onClick={onCerrar}>Volver</GradientButton><GradientButton disabled={!causa.trim() || !sol.trim() || !resp.trim()} onClick={() => setPaso(2)}>Revisar</GradientButton></>
        : <><GradientButton variant="secondary" onClick={() => setPaso(1)}>Corregir</GradientButton><GradientButton onClick={onHecho}>Resolver {total} y avisar a {pers} personas</GradientButton></>}</Pie>
    </FlitModal>
  );
}

export function DetalleIncidente() {
  const { n } = useParams(); const vista = useVista(); const [modal, abrir, cerrar] = useModal(); const [q] = useSearchParams();
  const [lista, setLista] = useState(ticketsDe(Number(n))); const [mio, setMio] = useState(false); const [hecho, setHecho] = useState(q.has('resuelto')); const [sacar, setSacar] = useState<number | null>(null);
  const viejo = Number(n) === SOLUCION.incidente; const i = INCIDENTES.find((x) => x.n === Number(n)) ?? INCIDENTES[0]; const cerrado = hecho || viejo; const nuevo = !i.responsable && !mio && !cerrado; const personas = [...new Set(lista.map((x) => x.quien))];
  const titulo = viejo ? 'El PDF del contrato sale sin la segunda firma' : i.titulo;
  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-4">
      <PageHeaderCard title={`Incidente ${n} · ${titulo}`} icono="log-qx" miga={[{ etiqueta: 'Soporte', to: R }, { etiqueta: 'Incidentes', to: `${R}/incidentes` }]}
        detalle={<div className="mt-2 flex flex-wrap items-center gap-2"><ChipEstado e={cerrado ? 'resuelto' : nuevo ? 'nuevo' : 'gestion'} />{!cerrado && <><ChipAns t={i.n === 12 ? { ans: 'por_vencer', ansTexto: 'El primero vence en 45 min' } : i.n === 11 ? { ans: 'vencido', ansTexto: 'El primero venció hace 1 h' } : { ans: 'a_tiempo', ansTexto: 'Al primero le quedan 7 h' }} /><TextoPrioridad p={i.n === 12 ? 'Alta' : 'Media'} /></>}<span className="text-sm">{viejo ? 'FLIT 2.0 · Firma digital' : `${i.sistema} · ${i.modulo}`} · {nuevo ? 'Sin asignar' : `Responsable: ${mio ? 'tú' : i.responsable}`}</span></div>}
        actions={cerrado ? undefined : nuevo ? <><GradientButton variant="secondary" onClick={() => abrir('separar')}>No es lo mismo</GradientButton><GradientButton onClick={() => { setMio(true); toastOk(`Tomaste el incidente ${n} con sus ${lista.length} tickets.`); }}>Tomar incidente</GradientButton></> : <><GradientButton variant="secondary" onClick={() => toastOk('Marca los tickets en la bandeja y elige este incidente.')}>Agregar tickets</GradientButton><GradientButton onClick={() => abrir('resolver')}>Resolver todos</GradientButton></>} />
      <Estados vista={vista} cosa="el incidente" vacio={<p className="m-0">Este incidente se quedó sin tickets. Puedes cerrarlo o agregarle otros.</p>}>
        {nuevo && <InlineAlert tono="info" titulo="FLITO los agrupó porque 5 personas reportaron lo mismo en 40 minutos."><p className="m-0">A los clientes no les llegó nada. Si lo tomas, los 5 tickets quedan a tu nombre.</p></InlineAlert>}
        {hecho && !viejo && <InlineAlert tono="warn" titulo={`Los ${lista.length} tickets quedaron resueltos. Un correo no salió.`} accion={<button type="button" className="btn secondary sm" onClick={() => toastOk('Volvimos a enviar el correo.')}>Reintentar el correo</button>}><p className="m-0">Llegaron {personas.length - 1} de {personas.length}. No pudimos entregar el de Rosa Simulada.</p></InlineAlert>}
        {cerrado && (
          <Tarjeta titulo="Cómo se resolvió" icono="check"><dl className="m-0 grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[auto_minmax(0,1fr)]">
            <dt className={tenue}>Causa</dt><dd className="m-0">{viejo ? SOLUCION.causa : 'El RUNT cambió su certificado y nuestra conexión lo rechazaba.'}</dd>
            <dt className={tenue}>Qué se hizo</dt><dd className="m-0">{viejo ? SOLUCION.solucion : 'Actualizar el certificado y reiniciar la consulta.'}</dd>
            <dt className={tenue}>Lo que recibió el cliente</dt><dd className="m-0">{viejo ? SOLUCION.respuesta : 'La consulta al RUNT ya funciona. Puede volver a consultar sus placas.'}</dd></dl></Tarjeta>
        )}
        <section aria-labelledby="tk" className="flex flex-col gap-3">
          <h2 id="tk" className="m-0 text-lg font-semibold">Tickets ({lista.length})</h2>
          {!cerrado && <p className="m-0 text-sm">Los tickets nuevos de {i.sistema} · {i.modulo} · Falla entran solos aquí mientras sigan llegando.</p>}
          <FlitTable label="Tickets del incidente" altoMax="min(34rem, 60vh)">
            <thead><FlitTr><FlitTh>Ticket</FlitTh><FlitTh>Quién reportó</FlitTh><FlitTh>Hora</FlitTh><FlitTh>Entró por</FlitTh>{!cerrado && <FlitTh aria-label="Acciones" />}</FlitTr></thead>
            <tbody>{lista.map((x) => (
              <FlitTr key={x.n}><td className="px-3.5 py-2" data-celda-titulo=""><div><Link to={`${R}/tickets/100047`} className="font-semibold text-[color:var(--color-action)] hover:underline">{x.n} · {x.titulo}</Link></div></td><td className="px-3.5 py-2 text-sm">{x.quien}</td><td className="px-3.5 py-2 text-sm">{x.hora}</td><td className="px-3.5 py-2 text-sm">{x.canal === 'API' ? i.sistema : x.canal}</td>
                {!cerrado && <td className="px-3.5 py-2 text-right"><button type="button" className={flitBtnSecondarySm} onClick={() => setSacar(x.n)} aria-label={`Sacar el ticket ${x.n} del incidente`}>Sacar</button></td>}</FlitTr>))}</tbody>
          </FlitTable>
        </section>
      </Estados>
      {modal === 'separar' && <ModalSeparar n={i.n} total={lista.length} onCerrar={cerrar} onHecho={() => { setLista([]); toastOk(`Separaste los ${lista.length} tickets. Ya están en la bandeja.`); cerrar(); }} />}
      {modal === 'resolver' && <ModalResolver key={q.get('paso') ?? '1'} n={i.n} personas={personas} total={lista.length} onCerrar={cerrar} onHecho={() => { cerrar(); setHecho(true); }} />}
      {sacar && <FlitModal title={`Sacar el ticket ${sacar}`} icono="menos" onClose={() => setSacar(null)}><p className="m-0 text-sm">Vuelve a la bandeja con su responsable y su reloj, y FLITO no lo vuelve a agrupar. No se le va a responder cuando resuelvas este incidente.</p>
        <Pie><GradientButton variant="secondary" onClick={() => setSacar(null)}>Dejarlo aquí</GradientButton><GradientButton onClick={() => { setLista((l) => l.filter((x) => x.n !== sacar)); toastOk(`Sacaste el ticket ${sacar}.`); setSacar(null); }}>Sacar del incidente</GradientButton></Pie></FlitModal>}
    </div>
  );
}
