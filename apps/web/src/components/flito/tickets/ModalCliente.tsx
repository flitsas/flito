// «Escribir al cliente» (Épica #15202, §4.2): la única puerta hacia quien reportó. Nunca comparte texto con la nota interna.
import { useState, type ReactNode } from 'react';
import {
  TICKET_TEXTO_MAX,
  type TicketCorreoImpedimento, type TicketCorreoVistaDto, type TicketDetalleDto,
} from '@operaciones/shared-types';
import FlitModal from '../../flit/FlitModal';
import GradientButton from '../../flit/GradientButton';
import InlineAlert from '../../flit/InlineAlert';
import { flitBtnSecondarySm } from '../../flit/flitPageKit';
import { Icono } from '../../flit/kit/Icono';
import { esCambioAjeno, soporteApi } from '../../../lib/soporteApi';
import CorreoVista from './CorreoVista';
import OpcionRadio from './OpcionRadio';
import { Campo, Pie, areaTexto, tenue, useCierreConTexto } from './piezas';
import { corto, quienReporta } from './ticketsUi';

export type Proposito = 'avance' | 'resuelto';
const COPY: Record<Proposito, { titulo: string; detalle: string; rotulo: string; ejemplo: string; falta: string }> = {
  avance: {
    titulo: 'Contarle un avance', detalle: 'El ticket sigue abierto.', rotulo: 'El avance',
    ejemplo: 'Ya encontramos la causa y estamos trabajando en ella.', falta: 'Escribe el avance.',
  },
  resuelto: {
    titulo: 'Darle la solución', detalle: 'El ticket pasa a Resuelto.', rotulo: 'La solución',
    ejemplo: 'Ya corregimos el documento. Puede descargarlo de nuevo.', falta: 'Escribe la solución.',
  },
};
const IMPEDIMENTO: Record<TicketCorreoImpedimento, string> = {
  sin_correo: 'Este ticket no tiene correo. Lo que escribas queda en la bitácora, pero no le llega a nadie.',
  dominio_no_permitido: 'Este ambiente no le escribe a esa dirección. Lo que escribas queda en la bitácora, pero el correo no sale.',
  envio_apagado: 'El envío de correos está apagado. Lo que escribas queda en la bitácora y el correo sale cuando lo enciendan.',
};
const esImpedimento = (c: string | null | undefined): c is TicketCorreoImpedimento => !!c && c in IMPEDIMENTO;

type Vista = { de: string; correo: TicketCorreoVistaDto };

export default function ModalCliente({ ticket, inicial, puedeAvance, puedeResolver, aviso, onEnviar, onCambioAjeno, onCerrar }: {
  ticket: TicketDetalleDto; inicial: Proposito;
  /** Contar un avance y pedir la vista del correo exigen la misma función. */
  puedeAvance: boolean;
  puedeResolver: boolean;
  aviso?: ReactNode;
  onEnviar: (proposito: Proposito, mensaje: string) => Promise<unknown>;
  /** Al pedir la vista, otra persona ya había cambiado el ticket. */
  onCambioAjeno: () => Promise<unknown>;
  onCerrar: () => void;
}) {
  const [proposito, setProposito] = useState<Proposito>(inicial);
  const [texto, setTexto] = useState('');
  const [error, setError] = useState<string>();
  const [vista, setVista] = useState<Vista | null>(null);
  const [cargandoVista, setCargandoVista] = useState(false);
  const [falloVista, setFalloVista] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const { cerrar, confirmacion } = useCierreConTexto(texto.trim() !== '', onCerrar, '¿Salir sin enviar?');

  const c = COPY[proposito];
  const nombre = quienReporta(ticket.reportante.nombre);
  const mensaje = texto.trim();
  const clave = `${proposito}·${mensaje}`;
  const alDia = vista?.de === clave ? vista.correo : null;
  // Lo que ya se sabe: que no hay dirección, lo que dijo la última vista o lo que frenó el último correo.
  const ultimo = ticket.correos.cliente?.codigo;
  const impedimento: TicketCorreoImpedimento | null = !ticket.reportante.correo ? 'sin_correo'
    : vista ? vista.correo.impedimento : esImpedimento(ultimo) ? ultimo : null;
  const resuelto = ticket.estado === 'resuelto';
  const opciones = (['avance', 'resuelto'] as const).filter((p) => (p === 'avance' ? puedeAvance : puedeResolver));

  const verCorreo = async () => {
    if (!mensaje) { setError(c.falta); return; }
    setCargandoVista(true); setFalloVista(false);
    try { setVista({ de: clave, correo: await soporteApi.verCorreo(ticket.id, { plantilla: proposito, mensajePublico: mensaje }) }); }
    catch (e) { if (esCambioAjeno(e)) await onCambioAjeno(); else setFalloVista(true); }
    finally { setCargandoVista(false); }
  };
  const enviar = async () => {
    if (!mensaje) { setError(c.falta); return; }
    setOcupado(true);
    try { await onEnviar(proposito, mensaje); } finally { setOcupado(false); }
  };

  const boton = proposito === 'avance'
    ? (impedimento ? 'Guardar avance' : `Enviar avance a ${corto(nombre)}`)
    : (impedimento ? 'Resolver ticket' : `Resolver y avisar a ${corto(nombre)}`);

  return (
    <>
      <FlitModal title={`Escribirle a ${nombre}`} antetitulo={`Ticket ${ticket.numero} · Sale por correo`} icono="correo" wide
        onClose={cerrar} cierreBloqueado={ocupado}>
        <div className="flex flex-col gap-4">
          {aviso}
          {impedimento
            ? <InlineAlert tono="warn" titulo={impedimento === 'envio_apagado' ? 'El correo no sale por ahora.' : `A ${nombre} no le llega este correo.`}><p className="m-0">{IMPEDIMENTO[impedimento]}</p></InlineAlert>
            : <InlineAlert tono="info" titulo={`Esto lo va a leer ${nombre}.`}><p className="m-0 break-words">Llega a {ticket.reportante.correo} y no se puede deshacer.</p></InlineAlert>}
          <fieldset className="m-0 min-w-0 border-0 p-0">
            <legend className="mb-1.5 text-[0.8125rem] font-semibold">¿Para qué le escribes?</legend>
            <div className="flex flex-col gap-1.5">
              {opciones.map((p) => (
                <OpcionRadio key={p} nombre="para" marcada={proposito === p} titulo={COPY[p].titulo} detalle={COPY[p].detalle}
                  onElegir={() => { setProposito(p); setError(undefined); }} />
              ))}
            </div>
          </fieldset>
          <Campo rotulo={c.rotulo} error={error} ayuda="Trátalo de usted y no incluyas datos internos.">
            {(p) => <textarea {...p} required className={areaTexto} maxLength={TICKET_TEXTO_MAX} placeholder={c.ejemplo} value={texto} onChange={(e) => { setTexto(e.target.value); setError(undefined); }} />}
          </Campo>
          {puedeAvance && !resuelto && (
            <section aria-label="Así le llega">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <h3 className="m-0 text-[0.8125rem] font-semibold !text-[color:var(--color-text-primary)]">Así le llega</h3>
                {!alDia && (
                  <button type="button" className={flitBtnSecondarySm} disabled={cargandoVista} aria-busy={cargandoVista} onClick={() => { void verCorreo(); }}>
                    <Icono nombre="correo" size={14} />{vista ? 'Actualizar el correo' : 'Ver el correo'}
                  </button>
                )}
              </div>
              <div aria-live="polite">
                {cargandoVista ? <Esqueleto />
                  : falloVista ? <p className="m-0 text-[0.8125rem] text-[color:var(--kit-rojo-texto)]">No pudimos armar el correo. Inténtalo de nuevo.</p>
                    : alDia ? <CorreoVista correo={alDia} />
                      : <p className={`m-0 text-[0.8125rem] ${tenue}`}>{vista ? 'Cambiaste el mensaje: actualiza el correo para verlo como queda.' : 'Míralo completo antes de enviarlo.'}</p>}
              </div>
            </section>
          )}
        </div>
        <Pie>
          <GradientButton variant="secondary" disabled={ocupado} onClick={cerrar}>Volver sin enviar</GradientButton>
          <GradientButton disabled={resuelto} ocupado={ocupado} onClick={() => { void enviar(); }}>{boton}</GradientButton>
        </Pie>
      </FlitModal>
      {confirmacion}
    </>
  );
}

const Esqueleto = () => <div role="status" aria-label="Armando el correo" data-kit="esqueleto" className="kit-esqueleto h-40 w-full" />;
