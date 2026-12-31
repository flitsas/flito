// La tabla de la bandeja de Soporte (Épica #15202, §4.1): un bloque por situación, primero los que nadie ha tomado.
import { Link, useNavigate } from 'react-router-dom';
import { TICKET_BLOQUE, type TicketBloque, type TicketFilaDto, type TicketPrioridadDto, type TicketsPaginaDto } from '@operaciones/shared-types';
import MenuFila from '../../components/flit/MenuFila';
import StatusChip from '../../components/flit/StatusChip';
import { FlitTable, FlitTh, FlitTr, flitBtnSecondarySm } from '../../components/flit/flitPageKit';
import { Icono } from '../../components/flit/kit/Icono';
import { ChipEstado, TextoPrioridad, tenue } from '../../components/flito/tickets/piezas';
import { espera, nombrePersona, rutaTicket } from '../../components/flito/tickets/ticketsUi';

const TITULO: Record<TicketBloque, string> = {
  sin_tomar: 'Nadie los ha tomado', en_curso: 'En curso', en_espera: 'En espera', resuelto: 'Resueltos en los últimos 30 días',
};
export const idTicket = (numero: number) => `ticket-${numero}`;
export const idBloque = (b: TicketBloque) => `bloque-${b}`;
const celda = 'px-3.5 py-2.5';

function Responsable({ t }: { t: TicketFilaDto }) {
  if (!t.responsable) return (
    <span><StatusChip tone="warning">Sin asignar</StatusChip><span className={`mt-0.5 block text-xs ${tenue}`}>Hace {espera(t.creadoEn)}</span></span>
  );
  return (
    <span>
      <span className="block break-words">{nombrePersona(t.responsable.nombre)}</span>
      {!t.responsable.activo && <span className="whitespace-nowrap"><StatusChip tone="warning">Responsable inactivo</StatusChip></span>}
    </span>
  );
}

export default function TablaTickets({ datos, prioridades, puedeOperar, tomando, onTomar, onAsignar }: {
  datos: TicketsPaginaDto; prioridades: readonly TicketPrioridadDto[]; puedeOperar: boolean;
  /** El ticket que se está tomando. */
  tomando: string | null;
  onTomar: (t: TicketFilaDto) => void; onAsignar: (t: TicketFilaDto) => void;
}) {
  const navigate = useNavigate();
  const grupos = TICKET_BLOQUE.map((b) => ({ b, filas: datos.filas.filter((f) => f.bloque === b) })).filter((g) => g.filas.length);
  return (
    <FlitTable label="Tickets de soporte">
      <thead>
        <FlitTr>
          <FlitTh>Ticket</FlitTh><FlitTh>Prioridad</FlitTh><FlitTh>Estado</FlitTh><FlitTh>Responsable</FlitTh><FlitTh aria-label="Acciones" />
        </FlitTr>
      </thead>
      {grupos.map(({ b, filas }) => (
        <tbody key={b}>
          <tr>
            <th scope="rowgroup" colSpan={5} className="border-t border-[color:var(--color-border)] bg-[var(--kit-hover)] px-3.5 py-2 text-left">
              <span id={idBloque(b)} tabIndex={-1} className="flex flex-wrap items-center gap-x-2 text-sm font-semibold outline-none">
                {b === 'sin_tomar' && <Icono nombre="alerta" size={16} className="text-[color:var(--kit-naranja-texto)]" />}
                {TITULO[b]} · {datos.bloques[b].toLocaleString('es-CO')}
                {b === 'sin_tomar' && datos.sinTomarDesde && <span className={`font-normal ${tenue}`}>El más antiguo espera hace {espera(datos.sinTomarDesde)}</span>}
              </span>
            </th>
          </tr>
          {filas.map((t) => (
            <FlitTr key={t.id}>
              <td className={celda} data-celda-titulo="">
                <div>
                  <Link id={idTicket(t.numero)} to={rutaTicket(t.numero)} className="break-words font-semibold text-[color:var(--color-action)] underline-offset-2 hover:underline">
                    {t.numero}{t.titulo && ` · ${t.titulo}`}
                  </Link>
                  <span className={`block text-[0.8125rem] ${tenue}`}>{t.sistema.nombre}{t.modulo && ` · ${t.modulo.nombre}`}</span>
                </div>
              </td>
              <td className={celda}><TextoPrioridad codigo={t.prioridad} prioridades={prioridades} /></td>
              <td className={celda}><ChipEstado estado={t.estado} /></td>
              <td className={`${celda} text-sm`}><Responsable t={t} /></td>
              <td className={celda}>
                <span className="flex items-center justify-end gap-1.5">
                  {puedeOperar && b === 'sin_tomar' && (
                    <button type="button" className={flitBtnSecondarySm} disabled={tomando !== null} aria-busy={tomando === t.id} onClick={() => onTomar(t)} aria-label={`Tomar el ticket ${t.numero}`}>Tomar</button>
                  )}
                  <MenuFila etiqueta={`Acciones del ticket ${t.numero}`} opciones={[
                    { id: 'ver', texto: 'Ver ticket', onElegir: () => navigate(rutaTicket(t.numero)) },
                    ...(puedeOperar && t.estado !== 'resuelto' ? [{ id: 'asignar', texto: t.responsable ? 'Reasignar' : 'Asignar', onElegir: () => onAsignar(t) }] : []),
                  ]} />
                </span>
              </td>
            </FlitTr>
          ))}
        </tbody>
      ))}
    </FlitTable>
  );
}
