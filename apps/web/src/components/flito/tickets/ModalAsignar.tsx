// Asignar o reasignar un ticket (Épica #15202, §3.4 y §4.2). Lo usan la bandeja y la ficha.
import { useEffect, useState, type ReactNode } from 'react';
import { TICKET_TEXTO_MAX, type TicketAcceso, type TicketAsignableOpcionDto, type TicketResponsableDto } from '@operaciones/shared-types';
import FlitModal from '../../flit/FlitModal';
import GradientButton from '../../flit/GradientButton';
import InlineAlert from '../../flit/InlineAlert';
import StatusChip from '../../flit/StatusChip';
import { flitInp } from '../../flit/flitPageKit';
import { soporteApi } from '../../../lib/soporteApi';
import OpcionRadio from './OpcionRadio';
import { Campo, ErrorDeCarga, Esqueleto, Pie, useCierreConTexto } from './piezas';
import { corto, nombrePersona, respondePorCorreo } from './ticketsUi';

const ACCESO: Record<TicketAcceso, string> = { con_acceso: 'Con cuenta', sin_cuenta: 'Sin cuenta', sin_acceso: 'Sin acceso' };
const sinTildes = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function comoSeEntera(p: TicketAsignableOpcionDto): string {
  const n = corto(nombrePersona(p.nombre));
  if (!respondePorCorreo(p.acceso)) return `Le avisamos a ${n} por correo y en la campana de FLITO.`;
  const porque = p.acceso === 'sin_acceso' ? 'tiene cuenta, pero no acceso a Soporte' : 'no tiene cuenta en FLITO';
  return `${n} ${porque}. Le llega un correo con un enlace seguro para ver este ticket y responder.`;
}

export default function ModalAsignar({ numero, responsable, bloqueado = false, aviso, onAsignar, onCerrar }: {
  numero: number; responsable: TicketResponsableDto | null;
  /** El ticket ya no admite cambios (lo resolvieron mientras se elegía). */
  bloqueado?: boolean;
  aviso?: ReactNode;
  onAsignar: (persona: TicketAsignableOpcionDto, mensaje: string | undefined) => Promise<unknown>;
  onCerrar: () => void;
}) {
  const [personas, setPersonas] = useState<TicketAsignableOpcionDto[] | null>(null);
  const [fallo, setFallo] = useState(false);
  const [intento, setIntento] = useState(0);
  const [busqueda, setBusqueda] = useState('');
  const [elegida, setElegida] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const { cerrar, confirmacion } = useCierreConTexto(mensaje.trim() !== '', onCerrar);

  useEffect(() => {
    let vivo = true;
    setPersonas(null); setFallo(false);
    soporteApi.asignables().then((l) => { if (vivo) setPersonas(l); }).catch(() => { if (vivo) setFallo(true); });
    return () => { vivo = false; };
  }, [intento]);

  const disponibles = (personas ?? []).filter((p) => p.id !== responsable?.id);
  const visibles = disponibles.filter((p) => sinTildes(`${p.nombre ?? ''} ${p.sector ?? ''}`).includes(sinTildes(busqueda.trim())));
  const persona = disponibles.find((p) => p.id === elegida);

  const asignar = async () => {
    if (!persona) return;
    setOcupado(true);
    try { await onAsignar(persona, mensaje.trim() || undefined); } finally { setOcupado(false); }
  };

  return (
    <>
      <FlitModal title={responsable ? 'Reasignar ticket' : 'Asignar ticket'} antetitulo={`Ticket ${numero}`} icono="persona" wide
        onClose={cerrar} cierreBloqueado={ocupado}>
        <div className="flex flex-col gap-4">
          {aviso}
          {responsable && <p className="m-0 text-sm">Hoy lo tiene <strong>{nombrePersona(responsable.nombre)}</strong>.</p>}
          {fallo && <ErrorDeCarga titulo="No pudimos cargar las personas." onReintentar={() => setIntento((n) => n + 1)} />}
          {!personas && !fallo && <Esqueleto etiqueta="Cargando las personas" filas={4} />}
          {personas && (
            <>
              <Campo rotulo="Buscar persona">
                {(p) => <input {...p} type="search" className={flitInp} placeholder="Nombre o área" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />}
              </Campo>
              <fieldset className="m-0 flex max-h-64 min-w-0 flex-col gap-1.5 overflow-y-auto border-0 p-0.5">
                <legend className="sr-only">Persona</legend>
                {visibles.map((p) => (
                  <OpcionRadio key={p.id} nombre="persona" marcada={elegida === p.id} onElegir={() => setElegida(p.id)} titulo={nombrePersona(p.nombre)}
                    detalle={[p.sector, `${p.abiertos} ${p.abiertos === 1 ? 'abierto' : 'abiertos'}`].filter(Boolean).join(' · ')}
                    extra={<StatusChip tone={p.acceso === 'con_acceso' ? 'active' : 'neutral'}>{ACCESO[p.acceso]}</StatusChip>} />
                ))}
                {!visibles.length && (
                  <p className="m-0 text-sm">{disponibles.length ? 'Nadie coincide. Prueba con otro nombre o área.' : 'No hay nadie más a quien asignarlo.'}</p>
                )}
              </fieldset>
              <Campo rotulo="Mensaje para esa persona" opcional
                ayuda={persona && respondePorCorreo(persona.acceso)
                  ? `Le llega a ${corto(nombrePersona(persona.nombre))} y queda como nota interna. El cliente no lo ve.`
                  : 'Queda como nota interna. El cliente no lo ve.'}>
                {(p) => <textarea {...p} className={`${flitInp} min-h-16 resize-y`} maxLength={TICKET_TEXTO_MAX} value={mensaje} onChange={(e) => setMensaje(e.target.value)} />}
              </Campo>
              {persona && <InlineAlert tono="info"><p className="m-0">{comoSeEntera(persona)}</p></InlineAlert>}
            </>
          )}
        </div>
        <Pie>
          <GradientButton variant="secondary" disabled={ocupado} onClick={cerrar}>Volver</GradientButton>
          <GradientButton disabled={!persona || bloqueado} ocupado={ocupado} onClick={() => { void asignar(); }}>
            {persona ? `Asignar a ${corto(nombrePersona(persona.nombre))}` : 'Asignar'}
          </GradientButton>
        </Pie>
      </FlitModal>
      {confirmacion}
    </>
  );
}
