// FLITO Logística — Mi ruta · «Cambios que no se guardaron» (Épica #15021, bloque 2, §4.9, D-UX-3). Sección persistente:
// no es toast ni diálogo, y espera a que el mensajero atienda cada tarjeta. Con cero tarjetas no se pinta. Al atender una,
// el foco pasa a la siguiente; con la última, al título que indique quien la monta.
//
// Las tarjetas salen de la cola del celular (`campo-conflictos`): lo que el servidor rechazó al sincronizar, o con señal
// al marcar. «Reintentar» reusa la misma Idempotency-Key (G8); «Entendido» / «No la tengo» descartan.

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { formatoPlaca } from '../../flit/Placa';
import { descartarConflicto, reintentarConflictos } from '../../../lib/offlineQueue';
import { lista, plural } from '../../../lib/recogidaHoy';
import type { TarjetaConflicto } from './paradas';
import { Alerta, Estado, T_PRIMARIO, T_SECUNDARIO, T_TITULO, btnContorno } from './piezasRuta';

interface Props {
  tarjetas: TarjetaConflicto[];
  /** 2 en Mi ruta; 3 dentro de una parada (bajo su `h2`). */
  nivel: 2 | 3;
  /** Paradas abiertas en la ruta: solo a ellas se puede agregar o abrir. */
  abiertas: ReadonlySet<string>;
  onAbrir: (otId: string) => void;
  /** «Agregarla a la parada» (documento devuelto): la manda como extra con su placa. */
  onAgregar: (t: TarjetaConflicto) => Promise<void>;
  /** Se atendió la última tarjeta: el foco va a donde diga quien monta la sección. */
  onVacio: () => void;
}

const placas = (ps: string[]) => lista(ps.map(formatoPlaca));
const recogidaDe = (t: TarjetaConflicto) => (t.recogida ? `la recogida ${t.recogida}` : 'la recogida');

/** «3 recogidas (ZZD 402, ZZD 407 y ZZD 411), 1 que no estaba (ZZD 415) y el cierre de la parada». */
function noSeGuardaron(t: TarjetaConflicto): string {
  const partes = [
    t.recogidas.length ? `${plural(t.recogidas.length, 'recogida', 'recogidas')} (${placas(t.recogidas)})` : '',
    t.noEstaban.length ? `${plural(t.noEstaban.length, 'que no estaba', 'que no estaban')} (${placas(t.noEstaban)})` : '',
    t.conCierre ? 'el cierre de la parada' : '',
  ].filter(Boolean);
  return partes.length ? ` No se guardaron: ${lista(partes)}.` : '';
}

function Texto({ children, fuerte = false }: { children: ReactNode; fuerte?: boolean }) {
  return <p className={`mx-0 mt-0 text-base ${fuerte ? 'font-semibold' : ''} ${T_PRIMARIO}`}>{children}</p>;
}

export default function ConflictosRuta({ tarjetas, nivel, abiertas, onAbrir, onAgregar, onVacio }: Props) {
  const [ocupada, setOcupada] = useState<string | null>(null);
  // N3: la sección se pinta en Mi ruta y en la parada (que queda montada debajo): un id fijo se repetiría.
  const tituloId = useId();
  const titulos = useRef(new Map<string, HTMLHeadingElement>());
  const focoPendiente = useRef<number | null>(null);
  const ids = tarjetas.map((t) => t.id).join('|');
  const vigente = useRef({ tarjetas, onVacio });
  vigente.current = { tarjetas, onVacio };

  // Solo cuando cambia el conjunto de tarjetas: es la señal de que la atendida ya salió.
  useEffect(() => {
    const i = focoPendiente.current;
    if (i === null) return;
    focoPendiente.current = null;
    const { tarjetas: ts, onVacio: alVaciar } = vigente.current;
    if (ts.length === 0) { alVaciar(); return; }
    titulos.current.get(ts[Math.min(i, ts.length - 1)].id)?.focus();
  }, [ids]);

  if (tarjetas.length === 0) return null;

  const atender = async (t: TarjetaConflicto, i: number, accion: () => Promise<unknown>) => {
    setOcupada(t.id);
    try {
      focoPendiente.current = i;
      await accion();
    } catch {
      focoPendiente.current = null; // sigue ahí: el mensajero puede volver a intentarlo
    } finally {
      setOcupada(null);
    }
  };
  const descartar = (t: TarjetaConflicto) => Promise.all(t.claves.map((k) => descartarConflicto(k)));

  const H = nivel === 2 ? 'h2' : 'h3';
  const Ht = nivel === 2 ? 'h3' : 'h4';
  return (
    <section aria-labelledby={tituloId} className="space-y-3">
      <H id={tituloId} className={`mx-0 mt-0 ${nivel === 2 ? 'text-xl' : 'text-lg'} font-bold ${T_TITULO}`}>
        Cambios que no se guardaron · {tarjetas.length}
      </H>
      <p className={`mx-0 mt-0 text-base ${T_SECUNDARIO}`}>Operaciones cambió algo de su ruta antes de que llegaran. Revise cada uno.</p>
      <ul className="flex flex-col gap-3">
        {tarjetas.map((t, i) => {
          const abierta = !!t.otId && abiertas.has(t.otId);
          const placa = formatoPlaca(t.placa ?? '');
          const ocupado = ocupada !== null;
          const boton = (texto: string, accion: () => Promise<unknown>) => (
            <button type="button" className={btnContorno} disabled={ocupado} onClick={() => void atender(t, i, accion)}>{texto}</button>
          );
          const abrir = () => { focoPendiente.current = null; onAbrir(t.otId!); return Promise.resolve(); };
          let titulo: string;
          let cuerpo: ReactNode;
          let botones: ReactNode;
          let nota: string | null = null;
          switch (t.tipo) {
            case 'reasignada':
            case 'liberada':
              titulo = `${t.organismo} ya no está en su ruta`;
              cuerpo = (
                <>
                  <Texto>
                    {t.tipo === 'reasignada'
                      ? `Operaciones le pasó ${recogidaDe(t)} de ese organismo a otro mensajero antes de que llegaran sus marcas.`
                      : `Operaciones liberó ${recogidaDe(t)} de ese organismo antes de que llegaran sus marcas.`}
                    {noSeGuardaron(t)}
                  </Texto>
                  <Texto fuerte>Si tiene esas licencias en la mano, llame a Operaciones antes de entregarlas.</Texto>
                </>
              );
              botones = t.tipo === 'reasignada' && t.otId
                ? <>{boton('Reintentar', () => reintentarConflictos(t.otId!))}{boton('Entendido', () => descartar(t))}</>
                : boton('Entendido', () => descartar(t));
              if (t.tipo === 'reasignada' && t.otId) nota = '«Reintentar» sirve si Operaciones se la devuelve.';
              break;
            case 'devuelto':
              titulo = `${placa} salió de su lista`;
              cuerpo = (
                <>
                  <Texto>Operaciones la devolvió a pendientes antes de que llegara su «La recogí» en {t.organismo}.</Texto>
                  <Texto fuerte>{abierta ? 'Si la tiene en la mano, agréguela a la parada: queda como recogida.' : 'Si la tiene en la mano, avise a Operaciones.'}</Texto>
                </>
              );
              botones = <>{abierta && boton('Agregarla a la parada', () => onAgregar(t))}{boton('No la tengo', () => descartar(t))}</>;
              break;
            case 'reubicado':
              titulo = `${placa} la registró otro mensajero`;
              cuerpo = (
                <>
                  <Texto>Otro mensajero registró esta licencia en otra parada.</Texto>
                  <Texto fuerte>Si usted la tiene, guárdela aparte y avise a Operaciones.</Texto>
                </>
              );
              botones = boton('Entendido', () => descartar(t));
              break;
            case 'ya_recogido':
              titulo = `${placa} ya se había recogido`;
              cuerpo = (
                <>
                  <Texto>Esta licencia ya salió en otra recogida.</Texto>
                  <Texto fuerte>Si la tiene en la mano, llévela a FLIT: Operaciones verá la novedad.</Texto>
                </>
              );
              botones = boton('Entendido', () => descartar(t));
              break;
            case 'version':
              // 409 `VERSION_OT` al sincronizar: la licencia cambió de parada dos veces mientras llegaba la marca o el extra.
              titulo = `${placa} cambió de parada mientras se guardaba`;
              cuerpo = (
                <>
                  <Texto>Su cambio en {t.organismo} no se guardó porque la licencia se movió mientras llegaba.</Texto>
                  <Texto fuerte>{abierta ? 'Revise la parada: si la licencia sigue en su lista, márquela de nuevo.' : 'Si la tiene en la mano, avise a Operaciones.'}</Texto>
                </>
              );
              botones = <>{abierta && boton('Abrir la parada', () => descartar(t).then(abrir))}{boton('Entendido', () => descartar(t))}</>;
              break;
            case 'cerrada':
              titulo = `La parada de ${t.organismo} ya estaba cerrada`;
              cuerpo = <Texto>{t.conCierre && !t.recogidas.length && !t.noEstaban.length
                ? 'Su cierre llegó cuando la parada ya estaba cerrada y no se guardó de nuevo.'
                : 'Esta marca llegó después del cierre y no se guardó.'}</Texto>;
              botones = boton('Entendido', () => descartar(t));
              break;
            case 'cierre_motivo':
              titulo = `No se pudo cerrar ${t.organismo}`;
              cuerpo = <Texto>El motivo que eligió para pasar por FLIT ya no se puede usar. Abra la parada y ciérrela de nuevo.</Texto>;
              botones = abierta
                ? boton('Abrir la parada', () => descartar(t).then(abrir))
                : boton('Entendido', () => descartar(t));
              break;
            default:
              titulo = `No se guardó un cambio en ${t.organismo}`;
              cuerpo = <Texto>{abierta ? 'Ábrala y revise.' : 'Revise con Operaciones qué pasó.'}</Texto>;
              botones = <>{abierta && boton('Abrir la parada', () => descartar(t).then(abrir))}{boton('Entendido', () => descartar(t))}</>;
          }
          return (
            <li key={t.id} className="card space-y-2 border-[color:var(--kit-rojo-texto)] p-4" data-conflicto={t.tipo}>
              <Estado tono="danger" icono={<Alerta size={20} aria-hidden="true" />}>No se guardó</Estado>
              <Ht tabIndex={-1} ref={(el: HTMLHeadingElement | null) => { if (el) titulos.current.set(t.id, el); else titulos.current.delete(t.id); }}
                className={`mx-0 mt-0 text-lg font-semibold leading-snug outline-none ${T_PRIMARIO}`}>{titulo}</Ht>
              {cuerpo}
              <div className="flex flex-wrap gap-2 pt-1">{botones}</div>
              {nota && <p className={`mx-0 mt-0 text-base ${T_SECUNDARIO}`}>{nota}</p>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
