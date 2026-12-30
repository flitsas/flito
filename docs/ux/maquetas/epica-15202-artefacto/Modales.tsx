// SOLO MAQUETA (Épica #15202): asignar, cambiar estado y «Escribir al cliente» (la única puerta hacia quien reporta).
import { useState } from 'react';
import FlitModal from '@/components/flit/FlitModal';
import GradientButton from '@/components/flit/GradientButton';
import StatusChip from '@/components/flit/StatusChip';
import InlineAlert from '@/components/flit/InlineAlert';
import { flitInp } from '@/components/flit/flitPageKit';
import { toastOk } from '@/components/flit/ToastFlito';
import { PERSONAS, SOLUCION, YO, type Ticket } from './datos';
import { Campo, OpcionRadio, Pie, Selector, area } from './piezas';
import { useTickets } from './estado';
import { CorreoVista } from './Correos';

const corto = (n: string) => n.split(' ')[0];

export function ModalAsignar({ t, onCerrar }: { t: Ticket; onCerrar: () => void }) {
  const { cambiar } = useTickets();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(t.n === 100042 || t.n === 100051 ? 'p4' : '');
  const p = PERSONAS.find((x) => x.id === sel);
  const lista = PERSONAS.filter((x) => x.activa && x.nombre !== t.responsable && `${x.nombre} ${x.area}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <FlitModal title={t.responsable ? 'Reasignar ticket' : 'Asignar ticket'} antetitulo={`Ticket ${t.n}`} icono="persona" wide onClose={onCerrar}>
      <div className="flex flex-col gap-4">
        {t.responsable && <p className="m-0 text-sm">{t.responsable === YO ? <>Hoy lo tienes <strong>tú</strong>.</> : <>Hoy lo tiene <strong>{t.responsable}</strong>.</>}</p>}
        <Campo rotulo="Buscar persona">{(a) => <input {...a} type="search" className={flitInp} placeholder="Nombre o área" value={q} onChange={(e) => setQ(e.target.value)} />}</Campo>
        <fieldset className="m-0 max-h-64 flex flex-col gap-1.5 overflow-y-auto border-0 p-0.5"><legend className="sr-only">Persona</legend>
          {lista.map((x) => <OpcionRadio key={x.id} nombre="persona" marcada={sel === x.id} onElegir={() => setSel(x.id)} titulo={x.nombre === YO ? `${x.nombre} (tú)` : x.nombre} detalle={`${x.area} · ${x.abiertos} abiertos`}
            extra={<StatusChip tone={x.cuenta && !x.sinAcceso ? 'active' : 'neutral'}>{x.sinAcceso ? 'Sin acceso' : x.cuenta ? 'Con cuenta' : 'Sin cuenta'}</StatusChip>} />)}
          {!lista.length && <p className="m-0 text-sm">Nadie coincide. Agrega a la persona en Soporte › Personas.</p>}
        </fieldset>
        <Campo rotulo="Mensaje para esa persona" opcional ayuda={p && (!p.cuenta || p.sinAcceso) ? `Le llega a ${corto(p.nombre)} y queda como nota interna. El cliente no lo ve.` : 'Queda como nota interna. El cliente no lo ve.'}>{(a) => <textarea {...a} className={`${flitInp} min-h-16`} />}</Campo>
        {p && <InlineAlert tono="info">{p.cuenta && !p.sinAcceso ? <p className="m-0">Le avisamos a {corto(p.nombre)} por correo y en la campana de FLITO.</p>
          : <p className="m-0">{corto(p.nombre)} {p.cuenta ? 'tiene cuenta, pero no acceso a Soporte' : 'no tiene cuenta en FLITO'}. Le llega un correo con un enlace seguro para ver este ticket y responder.</p>}</InlineAlert>}
      </div>
      <Pie><GradientButton variant="secondary" onClick={onCerrar}>Volver</GradientButton>
        <GradientButton disabled={!p} onClick={() => { cambiar(t.n, { responsable: p!.nombre, ...(t.estado === 'nuevo' ? { estado: 'gestion' as const } : {}) }); toastOk(`Ticket ${t.n} asignado a ${p!.nombre}. Ya le avisamos.`); onCerrar(); }}>{p ? `Asignar a ${corto(p.nombre)}` : 'Asignar'}</GradientButton></Pie>
    </FlitModal>
  );
}

export function ModalEstado({ t, onCerrar, onResolver }: { t: Ticket; onCerrar: () => void; onResolver: () => void }) {
  const { cambiar } = useTickets();
  const [e, setE] = useState<string>('espera');
  return (
    <FlitModal title="Cambiar estado" antetitulo={`Ticket ${t.n}`} icono="avance" onClose={onCerrar}>
      <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0"><legend className="sr-only">Estado nuevo</legend>
        <OpcionRadio nombre="estado" marcada={e === 'gestion'} onElegir={() => setE('gestion')} titulo="En gestión" detalle="El reloj del ANS corre." />
        <OpcionRadio nombre="estado" marcada={e === 'espera'} onElegir={() => setE('espera')} titulo="En espera" detalle="El reloj se pausa hasta que lo retomes." />
        {!t.incidente && <OpcionRadio nombre="estado" marcada={e === 'resuelto'} onElegir={() => setE('resuelto')} titulo="Resuelto" detalle="Primero escribes la solución que recibe el cliente." />}
      </fieldset>
      {e === 'espera' && <div className="mt-4"><Selector rotulo="¿Qué estamos esperando?" opciones={['Elegir…', 'A un tercero (RUNT, organismo, proveedor)', 'Una entrega de Tecnología', 'Otra razón']} ayuda="¿Esperas al cliente? Usa «Escribir al cliente»: le llega tu pregunta y el ticket pasa solo a En espera." /></div>}
      <Pie><GradientButton variant="secondary" onClick={onCerrar}>Volver</GradientButton>
        <GradientButton onClick={() => { if (e === 'resuelto') { onResolver(); return; } cambiar(t.n, e === 'espera' ? { estado: 'espera', ans: 'pausa', ansTexto: 'En pausa' } : { estado: 'gestion' }); toastOk('Cambiaste el estado. Solo lo ve el equipo.'); onCerrar(); }}>{e === 'resuelto' ? 'Escribir la solución' : 'Cambiar estado'}</GradientButton></Pie>
    </FlitModal>
  );
}

export type Proposito = 'dato' | 'avance' | 'solucion';
const COPY: Record<Proposito, { titulo: string; detalle: string; rotulo: string; ejemplo: string; boton: (n: string) => string; hecho: string }> = {
  dato: { titulo: 'Pedirle un dato', detalle: 'Recibe un enlace para responder solo esta pregunta. El ticket pasa a En espera hasta 7 días y el reloj se pausa.', rotulo: 'Tu pregunta', ejemplo: '¿Nos puede confirmar el número del trámite?', boton: (n) => `Enviar pregunta a ${n}`, hecho: 'Enviamos tu pregunta. El ticket quedó En espera.' },
  avance: { titulo: 'Contarle un avance', detalle: 'El ticket sigue abierto y el reloj sigue corriendo.', rotulo: 'El avance', ejemplo: 'Ya encontramos la causa y estamos trabajando en ella.', boton: (n) => `Enviar avance a ${n}`, hecho: 'Enviamos el avance por correo.' },
  solucion: { titulo: 'Darle la solución', detalle: 'El ticket pasa a Resuelto.', rotulo: 'La solución', ejemplo: 'Ya corregimos el documento. Puede descargarlo de nuevo.', boton: (n) => `Resolver y avisar a ${n}`, hecho: 'Ticket resuelto. Enviamos la solución por correo.' },
};
export function ModalCliente({ t, inicial, sugerida, onCerrar }: { t: Ticket; inicial: Proposito; sugerida?: boolean; onCerrar: () => void }) {
  const { cambiar } = useTickets();
  const [p, setP] = useState<Proposito>(inicial);
  const [texto, setTexto] = useState(sugerida || inicial === 'solucion' ? SOLUCION.respuesta : inicial === 'dato' ? '¿Nos puede enviar el PDF que le devolvió el organismo?' : '');
  const c = COPY[p]; const n = corto(t.reporta);
  return (
    <FlitModal title={`Escribirle a ${t.reporta}`} antetitulo={`Ticket ${t.n} · Sale por correo`} icono="correo" wide onClose={onCerrar}>
      <div className="flex flex-col gap-4">
        <InlineAlert tono="info" titulo={`Esto lo va a leer ${t.reporta}.`}><p className="m-0">Llega a {t.correo} y no se puede deshacer.</p></InlineAlert>
        <fieldset className="m-0 border-0 p-0"><legend className="mb-1.5 text-[0.8125rem] font-semibold">¿Para qué le escribes?</legend>
          <div className="flex flex-col gap-1.5">{(Object.keys(COPY) as Proposito[]).map((k) => <OpcionRadio key={k} nombre="para" marcada={p === k} onElegir={() => setP(k)} titulo={COPY[k].titulo} detalle={COPY[k].detalle} />)}</div>
        </fieldset>
        <Campo rotulo={c.rotulo} ayuda="Trátalo de usted y no incluyas datos internos.">{(a) => <textarea {...a} className={area} value={texto} placeholder={c.ejemplo} onChange={(e) => setTexto(e.target.value)} />}</Campo>
        <div><p className="m-0 mb-1.5 text-[0.8125rem] font-semibold">Así le llega</p><CorreoVista tipo={p} t={t} texto={texto || c.ejemplo} compacto /></div>
      </div>
      <Pie><GradientButton variant="secondary" onClick={onCerrar}>Volver sin enviar</GradientButton>
        <GradientButton disabled={!texto.trim()} onClick={() => { if (p === 'dato') cambiar(t.n, { estado: 'espera', ans: 'pausa', ansTexto: 'En pausa' }); if (p === 'solucion') cambiar(t.n, { estado: 'resuelto', ans: 'cumplido', ansTexto: 'Resuelto a tiempo' }); toastOk(c.hecho); onCerrar(); }}>{c.boton(n)}</GradientButton></Pie>
    </FlitModal>
  );
}
