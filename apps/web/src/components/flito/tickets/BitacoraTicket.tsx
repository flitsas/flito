// Bitácora del ticket (Épica #15202, §4.2): lo más reciente primero, con la nota interna arriba. La diferencia entre lo interno y lo que
// recibió el cliente se dice con icono y texto, no solo con color. Todo lo escrito por personas se pinta como texto.
import { useRef, useState, type ReactNode } from 'react';
import {
  TICKET_ADJUNTO_MIME, TICKET_ADJUNTOS_MAX, TICKET_TEXTO_MAX,
  type TicketAdjuntoDto, type TicketDetalleDto, type TicketEstado, type TicketEventoDto, type TicketMotivoEspera,
} from '@operaciones/shared-types';
import FiltroSegmentado from '../../flit/FiltroSegmentado';
import StatusChip, { type ChipTone } from '../../flit/StatusChip';
import { flitBtnSecondarySm, flitInp } from '../../flit/flitPageKit';
import { Icono } from '../../flit/kit/Icono';
import { toastError, toastOk } from '../../flit/ToastFlito';
import { soporteApi } from '../../../lib/soporteApi';
import { Campo, ErrorDeCarga, Esqueleto, Tarjeta, tenue } from './piezas';
import {
  ERROR_ARCHIVO, MOTIVO_ESPERA, NOMBRE_ESTADO, archivoValido, diaYHora, motivoCorreo, nombreActor, nombrePersona, quienReporta, textoDeError,
} from './ticketsUi';

type Ver = 'todo' | 'notas' | 'cliente';
const CAMPO: Record<string, string> = {
  modulo: 'el módulo', submodulo: 'el submódulo', tipo: 'el tipo', area: 'el área', prioridad: 'la prioridad', compania: 'el cliente',
};
const PARA_CLIENTE = ['respuesta_publica', 'pregunta_cliente', 'resuelto'];
const esParaCliente = (e: TicketEventoDto) => PARA_CLIENTE.includes(e.tipo);
/** Una instrucción a quien se asigna también es interna y se lee como nota. */
const esNota = (e: TicketEventoDto) => e.tipo === 'nota_interna' || (e.tipo === 'asignacion' && (e.texto !== null || e.textoAnonimizado));
const nombreValor = (v: TicketEventoDto['nuevo']) => v?.etiqueta ?? v?.valor ?? '';
const estado = (v: TicketEventoDto['nuevo']) => NOMBRE_ESTADO[v?.valor as TicketEstado] ?? nombreValor(v);
const esperamos = (v: TicketEventoDto['nuevo'] | undefined) => (v ? `. Esperamos ${MOTIVO_ESPERA[v.valor as TicketMotivoEspera] ?? nombreValor(v)}` : '');

function queHizo(e: TicketEventoDto, t: TicketDetalleDto, motivo: TicketEventoDto | undefined): string {
  const cliente = quienReporta(t.reportante.nombre);
  switch (e.tipo) {
    case 'creado': return t.canal === 'api' ? `creó el ticket desde ${t.origen.nombre}` : t.canal === 'flito' ? 'creó el ticket desde FLITO' : `creó el ticket en Soporte, a nombre de ${cliente}`;
    case 'estado': return e.campo === 'motivo_espera'
      ? `cambió lo que estamos esperando${esperamos(e.nuevo)}`
      : `cambió el estado de ${estado(e.anterior)} a ${estado(e.nuevo)}${esperamos(motivo?.nuevo)}`;
    case 'asignacion':
      if (e.nuevo?.etiqueta && e.nuevo.etiqueta === e.actor.nombre) return 'tomó el ticket';
      return e.anterior ? `reasignó el ticket de ${nombrePersona(e.anterior.etiqueta)} a ${nombrePersona(e.nuevo?.etiqueta ?? null)}` : `le asignó el ticket a ${nombrePersona(e.nuevo?.etiqueta ?? null)}`;
    case 'clasificacion': {
      if (e.campo === 'referencias') return 'cambió el trámite relacionado';
      const campo = CAMPO[e.campo ?? ''] ?? 'un dato';
      if (!e.nuevo) return `quitó ${campo}${e.anterior ? `: ${nombreValor(e.anterior)}` : ''}`;
      return e.anterior ? `cambió ${campo} de ${nombreValor(e.anterior)} a ${nombreValor(e.nuevo)}` : `puso ${campo}: ${nombreValor(e.nuevo)}`;
    }
    case 'nota_interna': return 'escribió una nota interna';
    case 'respuesta_publica': return `le contó un avance a ${cliente}`;
    case 'pregunta_cliente': return `le preguntó a ${cliente}`;
    case 'resuelto': return `le dio la solución a ${cliente}`;
    case 'reabierto': return 'reabrió el ticket';
    case 'adjunto': return 'agregó un archivo';
  }
}

/** «Lo recibió el cliente» solo se dice si no consta lo contrario. El estado del correo se conoce para el último mensaje. */
function chipCliente(e: TicketEventoDto, ultimo: boolean, t: TicketDetalleDto): { tono: ChipTone; texto: string } {
  const recibido = { tono: 'active' as const, texto: 'Lo recibió el cliente' };
  if (!ultimo) return recibido;
  const correo = t.correos.cliente;
  if (!correo || correo.plantilla !== (e.tipo === 'resuelto' ? 'resuelto' : 'avance')) return { tono: 'neutral', texto: 'No salió por correo' };
  if (correo.estado === 'enviado') return recibido;
  if (motivoCorreo(correo)) return { tono: 'warning', texto: 'No le ha llegado al cliente' };
  return { tono: 'neutral', texto: 'Está por salir' };
}

export function BotonAdjunto({ ticketId, adjunto, enlace = false }: { ticketId: string; adjunto: TicketAdjuntoDto; enlace?: boolean }) {
  const [ocupado, setOcupado] = useState(false);
  const nombre = adjunto.nombre ?? `archivo.${adjunto.mime === 'application/pdf' ? 'pdf' : adjunto.mime === 'image/png' ? 'png' : 'jpg'}`;
  const descargar = async () => {
    setOcupado(true);
    try { await soporteApi.descargar(ticketId, adjunto.id, nombre); }
    catch { toastError('No pudimos descargar el archivo. Inténtalo de nuevo.'); }
    finally { setOcupado(false); }
  };
  return (
    <button type="button" disabled={ocupado} aria-busy={ocupado} aria-label={`Descargar ${nombre}`} onClick={() => { void descargar(); }}
      className={`max-w-full ${enlace ? 'btn ghost sm !h-8 !min-h-0 !px-0' : flitBtnSecondarySm}`}>
      <Icono nombre="documento" size={14} /><span className="min-w-0 truncate">{nombre}</span>
    </button>
  );
}

function CajaNota({ ticket, puedeAdjuntar, onGuardar, onAdjuntado }: {
  ticket: TicketDetalleDto; puedeAdjuntar: boolean; onGuardar: (nota: string) => Promise<boolean>; onAdjuntado: () => Promise<void>;
}) {
  const [nota, setNota] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [subiendo, setSubiendo] = useState(false);
  const archivo = useRef<HTMLInputElement>(null);

  const guardar = async () => {
    setGuardando(true);
    try { if (await onGuardar(nota.trim())) setNota(''); } finally { setGuardando(false); }
  };
  const adjuntar = async (f: File) => {
    if (!archivoValido(f)) { toastError(ERROR_ARCHIVO); return; }
    setSubiendo(true);
    try {
      const { repetido } = await soporteApi.adjuntar(ticket.id, f);
      toastOk(repetido ? 'Ese archivo ya estaba en el ticket.' : 'Agregaste el archivo. Solo lo ve el equipo.');
      await onAdjuntado();
    } catch (e) { toastError(textoDeError(e, 'No pudimos subir el archivo. Inténtalo de nuevo.')); }
    finally { setSubiendo(false); }
  };

  return (
    <div className="mb-4 rounded-[9px] bg-[var(--kit-hover)] p-3.5">
      <Campo rotulo="Nota interna" ayuda={(
        <span className="inline-flex items-start gap-1.5"><Icono nombre="candado" size={14} className="mt-0.5 shrink-0" />Solo la ve el equipo. {ticket.reportante.nombre ?? 'Quien lo reportó'} no la recibe.</span>
      )}>
        {(p) => <textarea {...p} className={`${flitInp} min-h-20 resize-y`} maxLength={TICKET_TEXTO_MAX} placeholder="Qué encontraste, qué falta, a quién le preguntaste…" value={nota} onChange={(e) => setNota(e.target.value)} />}
      </Campo>
      <div className="mt-2.5 flex flex-wrap items-center justify-end gap-2">
        {puedeAdjuntar && (
          <>
            <input ref={archivo} type="file" hidden accept={TICKET_ADJUNTO_MIME.join(',')} data-testid="adjuntar-ticket"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void adjuntar(f); }} />
            <button type="button" className={flitBtnSecondarySm} disabled={subiendo} aria-busy={subiendo}
              onClick={() => { if (ticket.adjuntos.length >= TICKET_ADJUNTOS_MAX) toastError('Este ticket ya tiene 5 archivos, que es el máximo.'); else archivo.current?.click(); }}>
              <Icono nombre="archivo-subir" size={14} />{subiendo ? 'Subiendo…' : 'Adjuntar'}
            </button>
          </>
        )}
        <button type="button" className={flitBtnSecondarySm} disabled={!nota.trim() || guardando} aria-busy={guardando} onClick={() => { void guardar(); }}>
          <Icono nombre="candado" size={14} />Guardar nota interna
        </button>
      </div>
    </div>
  );
}

function Fila({ e, ticket, ultimo, motivo }: { e: TicketEventoDto; ticket: TicketDetalleDto; ultimo: boolean; motivo?: TicketEventoDto }) {
  const publico = esParaCliente(e);
  const nota = esNota(e);
  const quien = e.tipo === 'creado' && ticket.canal === 'api' ? ticket.reportante.nombre ?? 'El cliente' : nombreActor(e, ticket.reportante.nombre);
  const chip = publico ? chipCliente(e, ultimo, ticket) : null;
  const adjunto = e.tipo === 'adjunto' ? ticket.adjuntos.find((a) => a.id === e.nuevo?.valor) : undefined;
  const texto = e.texto ?? (e.textoAnonimizado ? 'Este texto se borró por protección de datos.' : null);
  return (
    <li className="flex gap-3">
      <span aria-hidden="true" className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${publico ? 'bg-[var(--kit-azul-relleno)] text-white' : 'bg-[var(--kit-hover)] text-[color:var(--color-text-tertiary)]'}`}>
        <Icono nombre={publico ? 'correo' : nota ? 'candado' : e.tipo === 'adjunto' ? 'documento' : 'punto'} size={15} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="m-0 break-words text-sm"><strong className="font-semibold">{quien}</strong> {queHizo(e, ticket, motivo)}</p>
        <p className={`m-0 mt-0.5 flex flex-wrap items-center gap-2 text-xs ${tenue}`}>
          <time dateTime={e.creadoEn}>{diaYHora(e.creadoEn)}</time>
          {chip && <StatusChip tone={chip.tono}>{chip.texto}</StatusChip>}
          {nota && <StatusChip tone="neutral">Interna</StatusChip>}
        </p>
        {texto && (
          <p className={`m-0 mt-1.5 whitespace-pre-line break-words rounded-[9px] border px-3 py-2 text-sm ${publico ? 'border-[color:var(--kit-azul)]' : 'border-transparent bg-[var(--kit-hover)]'}`}>{texto}</p>
        )}
        {adjunto && <BotonAdjunto ticketId={ticket.id} adjunto={adjunto} enlace />}
      </div>
    </li>
  );
}

export default function BitacoraTicket({ ticket, eventos, fallo, puedeNota, puedeAdjuntar, onReintentar, onNota, onAdjuntado }: {
  ticket: TicketDetalleDto;
  /** En orden de escritura; `null` mientras cargan. */
  eventos: readonly TicketEventoDto[] | null;
  fallo: boolean; puedeNota: boolean; puedeAdjuntar: boolean;
  onReintentar: () => void; onNota: (nota: string) => Promise<boolean>; onAdjuntado: () => Promise<void>;
}) {
  const [ver, setVer] = useState<Ver>('todo');
  // El motivo de la espera se cuenta en la misma línea que el cambio de estado que lo trajo.
  const conEstado = new Set((eventos ?? []).filter((e) => e.campo === 'estado').map((e) => e.operacionId));
  const motivos = new Map((eventos ?? []).filter((e) => e.campo === 'motivo_espera').map((e) => [e.operacionId, e]));
  const lista = (eventos ?? []).filter((e) => (ver === 'todo' ? !(e.campo === 'motivo_espera' && conEstado.has(e.operacionId)) : ver === 'notas' ? esNota(e) : esParaCliente(e)));
  const ultimoMensaje = (eventos ?? []).filter(esParaCliente).at(-1)?.id;

  let contenido: ReactNode;
  if (fallo) contenido = <div className="mt-3"><ErrorDeCarga titulo="No pudimos cargar la bitácora." onReintentar={onReintentar} /></div>;
  else if (!eventos) contenido = <div className="mt-3"><Esqueleto etiqueta="Cargando la bitácora" filas={3} alto="h-12" /></div>;
  else if (!lista.length) contenido = <p className={`m-0 mt-3 text-sm ${tenue}`}>Todavía no hay nada aquí.</p>;
  else contenido = (
    <ol className="m-0 mt-3 flex list-none flex-col gap-3 p-0" aria-label="Bitácora, de lo más reciente a lo más antiguo">
      {[...lista].reverse().map((e) => <Fila key={e.id} e={e} ticket={ticket} ultimo={e.id === ultimoMensaje} motivo={motivos.get(e.operacionId)} />)}
    </ol>
  );

  return (
    <Tarjeta titulo="Bitácora" icono="log-mensajes">
      {puedeNota && <CajaNota ticket={ticket} puedeAdjuntar={puedeAdjuntar} onGuardar={onNota} onAdjuntado={onAdjuntado} />}
      <FiltroSegmentado<Ver> ariaLabel="Qué ver de la bitácora" valor={ver} onCambio={setVer} envolver
        opciones={[{ valor: 'todo', etiqueta: 'Todo' }, { valor: 'notas', etiqueta: 'Notas internas' }, { valor: 'cliente', etiqueta: 'Lo que recibió el cliente' }]} />
      {contenido}
    </Tarjeta>
  );
}
