// Cambiar el estado y reabrir (Épica #15202, §4.2). Resolver no se hace aquí: primero se escribe lo que recibe el cliente.
import { useState, type ReactNode } from 'react';
import {
  TICKET_TEXTO_MAX,
  type CambiarEstadoTicketBody, type TicketDetalleDto, type TicketMotivoEsperaManual,
} from '@operaciones/shared-types';
import FlitModal from '../../flit/FlitModal';
import GradientButton from '../../flit/GradientButton';
import OpcionRadio from './OpcionRadio';
import { Campo, Pie, Selector, areaTexto, useCierreConTexto } from './piezas';
import { quienReporta } from './ticketsUi';

type Destino = 'en_gestion' | 'en_espera' | 'resuelto';
const MOTIVOS: { valor: TicketMotivoEsperaManual; texto: string }[] = [
  { valor: 'tercero', texto: 'A un tercero (RUNT, organismo, proveedor)' },
  { valor: 'tecnologia', texto: 'Una entrega de Tecnología' },
  { valor: 'otro', texto: 'Otra razón' },
];

export function ModalEstado({ ticket, puedeResolver, aviso, onCambiar, onResolver, onCerrar }: {
  ticket: TicketDetalleDto; puedeResolver: boolean; aviso?: ReactNode;
  onCambiar: (b: Omit<CambiarEstadoTicketBody, 'version'>) => Promise<unknown>; onResolver: () => void; onCerrar: () => void;
}) {
  // El estado en el que ya está no es un cambio: no se ofrece.
  const destinos = (['en_gestion', 'en_espera'] as const).filter((d) => d !== ticket.estado);
  const [elegido, setElegido] = useState<Destino>(destinos[0]);
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<string>();
  const [ocupado, setOcupado] = useState(false);
  const resuelto = ticket.estado === 'resuelto';
  // Si otra persona lo movió al mismo estado que estaba elegido, la elección pasa al que queda.
  const destino: Destino = elegido === ticket.estado ? destinos[0] : elegido;

  const cambiar = async () => {
    if (destino === 'resuelto') { onResolver(); return; }
    if (destino === 'en_espera' && !motivo) { setError('Elige qué estamos esperando.'); return; }
    setOcupado(true);
    try {
      await onCambiar(destino === 'en_espera' ? { estado: destino, motivoEspera: motivo as TicketMotivoEsperaManual } : { estado: destino });
    } finally { setOcupado(false); }
  };

  return (
    <FlitModal title="Cambiar estado" antetitulo={`Ticket ${ticket.numero}`} icono="avance" onClose={onCerrar} cierreBloqueado={ocupado}>
      {aviso && <div className="mb-4">{aviso}</div>}
      <fieldset className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0">
        <legend className="sr-only">Estado nuevo</legend>
        {destinos.map((d) => (
          <OpcionRadio key={d} nombre="estado" marcada={destino === d} onElegir={() => setElegido(d)}
            titulo={d === 'en_gestion' ? 'En gestión' : 'En espera'}
            detalle={d === 'en_gestion' ? 'Alguien del equipo lo está trabajando.' : 'No se puede avanzar hasta que llegue algo.'} />
        ))}
        {puedeResolver && (
          <OpcionRadio nombre="estado" marcada={destino === 'resuelto'} onElegir={() => setElegido('resuelto')} titulo="Resuelto"
            detalle="Primero escribes la solución que recibe el cliente." />
        )}
      </fieldset>
      {destino === 'en_espera' && (
        <div className="mt-4">
          <Selector rotulo="¿Qué estamos esperando?" vacia="Elegir…" opciones={MOTIVOS} valor={motivo} error={error}
            onCambio={(v) => { setMotivo(v); setError(undefined); }} />
        </div>
      )}
      <Pie>
        <GradientButton variant="secondary" disabled={ocupado} onClick={onCerrar}>Volver</GradientButton>
        <GradientButton disabled={resuelto} ocupado={ocupado} onClick={() => { void cambiar(); }}>
          {destino === 'resuelto' ? 'Escribir la solución' : 'Cambiar estado'}
        </GradientButton>
      </Pie>
    </FlitModal>
  );
}

export function ModalReabrir({ ticket, aviso, onReabrir, onCerrar }: {
  ticket: TicketDetalleDto; aviso?: ReactNode; onReabrir: (motivo: string) => Promise<unknown>; onCerrar: () => void;
}) {
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<string>();
  const [ocupado, setOcupado] = useState(false);
  const { cerrar, confirmacion } = useCierreConTexto(motivo.trim() !== '', onCerrar);

  const reabrir = async () => {
    if (!motivo.trim()) { setError('Escribe por qué lo reabres.'); return; }
    setOcupado(true);
    try { await onReabrir(motivo.trim()); } finally { setOcupado(false); }
  };

  return (
    <>
      <FlitModal title="Reabrir ticket" antetitulo={`Ticket ${ticket.numero}`} icono="reintento" onClose={cerrar} cierreBloqueado={ocupado}>
        {aviso && <div className="mb-4">{aviso}</div>}
        <Campo rotulo="¿Por qué lo reabres?" error={error}
          ayuda={`Queda en la bitácora. A ${quienReporta(ticket.reportante.nombre)} no le llega ningún correo.`}>
          {(p) => <textarea {...p} required className={areaTexto} maxLength={TICKET_TEXTO_MAX} value={motivo} onChange={(e) => { setMotivo(e.target.value); setError(undefined); }} />}
        </Campo>
        <Pie>
          <GradientButton variant="secondary" disabled={ocupado} onClick={cerrar}>Volver</GradientButton>
          <GradientButton disabled={ticket.estado !== 'resuelto'} ocupado={ocupado} onClick={() => { void reabrir(); }}>Reabrir ticket</GradientButton>
        </Pie>
      </FlitModal>
      {confirmacion}
    </>
  );
}
