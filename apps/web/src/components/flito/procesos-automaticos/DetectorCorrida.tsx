// FLITO — Administración › Procesos automáticos · bloque «Corrida» del grupo «Detector RUNT» (Épica #14596, bloque 5;
// bloque 6 D7: se mudó tal cual desde Trámites › Sincronización).
// Spec UX: `docs/ux/flito-detector-runt-estado-corrida.md` (estados a–j). Maqueta aprobada:
// `docs/ux/mockups/detector-runt-estado-corrida.html`. Diseño: `docs/diseno/epica-14596-b5-estado-corrida-detector-slim.md`.
//
// Reglas:
//   · tres lecturas del estado que antes viajaban mezcladas: «en ejecución» (`ejecutando`), «esperando nuevo
//     intento» (`proximoIntentoEn`) y «cerrada» (`estado` + `falloInterno`);
//   · un solo aviso a la vez, precedencia rojo (fallo interno) > ámbar (el RUNT no respondió) > azul (apagado con
//     el día abierto); mientras corre no hay aviso: manda la pastilla con spinner;
//   · con el detector apagado jamás se anuncia un «nuevo intento» ni se ofrece «Reintentar ahora» (H5);
//   · la UI no replica la regla del reintento manual: el botón existe si `editable` y el servidor dice
//     `reintentoManualDisponible`;
//   · solo conteos (sin placas ni ningún identificador de vehículo);
//   · bloque 6 (D4): `proximoIntentoEn` llega `null` si la corrida no es de hoy o el detector está apagado; si llega
//     en el pasado está vencido (lo lanza el próximo latido del cron), y se dice «en los próximos minutos», nunca
//     la hora vencida.

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { EstadoDetectorAdquirido, UltimaCorridaDetectorAdquirido } from '@operaciones/shared-types';
import AvisoProcesando from '../../flit/AvisoProcesando';
import FlitModal from '../../flit/FlitModal';
import { Icono } from '../../flit/kit/Icono';
import { flitBtnPrimary, flitBtnSecondary, flitBtnSecondaryStyle } from '../../flit/flitPageKit';
import { Reintentar } from '../tramites/LecturaFlit1';

// ── Formato (es-CO, zona de Bogotá) ─────────────────────────────────────────────────────────────

const ZONA = 'America/Bogota';
const fmtDia = new Intl.DateTimeFormat('es-CO', { timeZone: ZONA, day: 'numeric', month: 'short' });
export const fmtClaveDia = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' });
const fmtHhmm = new Intl.DateTimeFormat('en-GB', { timeZone: ZONA, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const fmtNum = new Intl.NumberFormat('es-CO');

/** `'00:10'` → `'12:10 a. m.'`; `'19:00'` → `'7:00 p. m.'`. */
export function hora12(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isInteger(h) || !Number.isInteger(m)) return hhmm;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'a. m.' : 'p. m.'}`;
}

/** «a las 12:10 a. m.» / «a la 1:00 p. m.». La hora ya termina en «m.»: quien la usa no añade otro punto. */
export const aLas = (hhmm: string) => `${/^(01|13):/.test(hhmm) ? 'a la' : 'a las'} ${hora12(hhmm)}`;

export const hhmmDeIso = (iso: string): string | null => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : fmtHhmm.format(d);
};

export const hoyBogota = () => fmtClaveDia.format(new Date());

/** `'hoy'` si el día es hoy en Bogotá; si no, `'1 dic.'`. */
export function textoDia(dia: string): string {
  if (dia === hoyBogota()) return 'hoy';
  const d = new Date(`${dia}T12:00:00-05:00`);
  return Number.isNaN(d.getTime()) ? dia : fmtDia.format(d);
}

/** Instante (ms) de la hora `HH:MM` de hoy en Bogotá; `NaN` si no se puede leer. */
export const instanteHoraDeHoy = (hhmm: string) => Date.parse(`${hoyBogota()}T${hhmm}:00-05:00`);

const vehiculos = (n: number) => (n === 1 ? '1 vehículo' : `${fmtNum.format(n)} vehículos`);

// ── Lectura del estado (puro) ───────────────────────────────────────────────────────────────────

type Tono = 'warn' | 'danger' | 'azul';
interface Aviso { tono: Tono; principal: string; lineas: string[]; boton: boolean }

/** Vehículos que el RUNT no respondió: el consolidado del día o, en corridas viejas sin desglose, `sinVerificar`. */
const sinRespuestaDe = (c: UltimaCorridaDetectorAdquirido) => c.conteos?.sinRespuesta ?? c.sinVerificar;

const PASTILLA: Record<string, string> = {
  corrida: 'Corrida de hoy en ejecución…',
  reintento_automatico: 'Reintento automático en ejecución…',
  reintento_manual: 'Reintento manual en ejecución…',
};

function titular(d: EstadoDetectorAdquirido, c: UltimaCorridaDetectorAdquirido): string {
  const dia = textoDia(c.dia);
  if (c.falloInterno) return `Última corrida: ${dia} · no terminó`;
  if (c.estado === 'en_curso' && dia === 'hoy') {
    return d.encendido ? 'Corrida de hoy · esperando nuevo intento' : 'Corrida de hoy · sin terminar';
  }
  return `Última corrida: ${dia} · ${c.estado === 'completa' ? 'completa' : 'parcial'}`;
}

function lineaEjecucion(d: EstadoDetectorAdquirido, c: UltimaCorridaDetectorAdquirido): string | null {
  if (!d.encendido) return 'El detector está apagado: al terminar esta corrida no habrá más intentos hoy.';
  const h = c.intentoEnEjecucion ? hhmmDeIso(c.intentoEnEjecucion.inicio) : null;
  if (!h) return null;
  return c.intentoEnEjecucion?.tipo === 'corrida'
    ? `Empezó ${aLas(h)} · el avance se actualiza solo.`
    : `Empezó ${aLas(h)} · consulta solo los vehículos sin respuesta del RUNT.`;
}

/** Encendido, última corrida de otro día y la hora de hoy aún no llega → «La de hoy es a las …». */
function lineaProxima(d: EstadoDetectorAdquirido, c: UltimaCorridaDetectorAdquirido): string | null {
  if (!d.encendido || c.dia === hoyBogota()) return null;
  return instanteHoraDeHoy(d.hora) > Date.now() ? `La de hoy es ${aLas(d.hora)}` : null;
}

/** Próximo intento automático: su hora, `'pronto'` si ya venció (D4) o `null` si no hay (o está apagado, H5). */
type Proximo = { hhmm: string } | 'pronto' | null;

function proximoDe(d: EstadoDetectorAdquirido, c: UltimaCorridaDetectorAdquirido): Proximo {
  if (!d.encendido || !c.proximoIntentoEn) return null;
  const t = Date.parse(c.proximoIntentoEn);
  if (Number.isNaN(t)) return null;
  if (t <= Date.now()) return 'pronto';
  const hhmm = hhmmDeIso(c.proximoIntentoEn);
  return hhmm ? { hhmm } : null;
}

const nuevoIntento = (p: Exclude<Proximo, null>) =>
  (p === 'pronto' ? 'Nuevo intento automático en los próximos minutos.' : `Nuevo intento automático ${aLas(p.hhmm)}`);

function avisoDe(d: EstadoDetectorAdquirido, c: UltimaCorridaDetectorAdquirido, editable: boolean): Aviso | null {
  const proximo = proximoDe(d, c);
  const n = sinRespuestaDe(c);
  if (c.falloInterno) {
    return {
      tono: 'danger', principal: 'La corrida no terminó por un error interno.', boton: false,
      lineas: ['No es una falla del RUNT. Siguiente paso: avisar a soporte de FLITO.',
        ...(proximo ? [nuevoIntento(proximo)] : [])],
    };
  }
  const hoy = c.dia === hoyBogota();
  if (d.encendido && n > 0 && c.estado !== 'completa') {
    const siguiente = proximo ? nuevoIntento(proximo)
      : hoy ? 'Ya se hicieron los reintentos automáticos de hoy; se revisan de nuevo en la próxima corrida.'
        : 'Se revisan de nuevo en la próxima corrida.';
    const lectura = !editable && c.reintentoManualDisponible
      ? ` Un administrador puede ${n === 1 ? 'reintentarlo' : 'reintentarlos'} ahora.` : '';
    return {
      tono: 'warn', principal: `El RUNT no respondió por ${vehiculos(n)}.`,
      lineas: [`${siguiente}${lectura}`], boton: editable && c.reintentoManualDisponible,
    };
  }
  if (!d.encendido && hoy && c.estado === 'en_curso') {
    return {
      tono: 'azul', principal: 'El detector está apagado: hoy no habrá más intentos.', boton: false,
      lineas: n <= 0 ? []
        : [n === 1 ? 'El vehículo sin respuesta del RUNT se revisa en la próxima corrida después de encenderlo.'
          : `Los ${fmtNum.format(n)} vehículos sin respuesta del RUNT se revisan en la próxima corrida después de encenderlo.`],
    };
  }
  return null;
}

// ── Piezas ──────────────────────────────────────────────────────────────────────────────────────

const ID_AVISO_PRINCIPAL = 'detector-aviso-principal';
const LINEA_MUTED = 'break-words text-[11px] leading-tight';
const muted = { color: 'var(--color-text-tertiary)' };
const primario = { color: 'var(--color-text-primary)' };
const secundario = { color: 'var(--color-text-secondary)' };

function Conteos({ c }: { c: UltimaCorridaDetectorAdquirido }) {
  const k = c.conteos;
  const valor = (v: number | undefined) => (v == null
    ? <>—<span className="sr-only"> sin dato</span></>
    : fmtNum.format(v));
  const filas: [string, string, React.ReactNode][] = [
    ['Procesados', 'conteo-procesados', k
      ? <>{fmtNum.format(k.procesados)}{c.universo != null && (
        <span className="font-normal" style={secundario}> de {fmtNum.format(c.universo)}</span>)}</>
      : valor(undefined)],
    ['Marcados como adquiridos', 'conteo-adquiridos', valor(k?.adquiridos)],
    ['Sin registro en el RUNT', 'conteo-sin-registro', valor(k?.sinRegistro)],
    ['El RUNT no respondió', 'conteo-sin-respuesta', valor(k?.sinRespuesta)],
  ];
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4" data-testid="detector-conteos">
      {filas.map(([rotulo, testId, v]) => (
        <div key={testId} className="min-w-0">
          <dt className="break-words text-xs" style={muted}>{rotulo}</dt>
          <dd className="mt-0.5 break-words text-sm font-semibold tabular-nums" style={primario} data-testid={testId}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

const ESTILO_TONO: Record<Tono, CSSProperties | undefined> = {
  warn: undefined, danger: undefined, azul: { '--c': 'var(--kit-azul)' } as CSSProperties,
};

function AvisoCorrida({ aviso, pidiendo, onReintentar, botonRef }: {
  aviso: Aviso; pidiendo: boolean; onReintentar: () => void;
  botonRef: React.RefObject<HTMLButtonElement>;
}) {
  return (
    <div role="status" className="kit-alerta break-words text-sm" data-tono={aviso.tono === 'azul' ? undefined : aviso.tono}
      style={ESTILO_TONO[aviso.tono]} data-testid={`detector-aviso-${aviso.tono}`}>
      <Icono nombre="alerta" size={20} className="mt-0.5 shrink-0" style={{ color: 'var(--c)' }} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p id={ID_AVISO_PRINCIPAL} className="font-semibold" style={primario}>{aviso.principal}</p>
        {aviso.lineas.map((l) => <p key={l} style={secundario}>{l}</p>)}
        {aviso.boton && (
          <div className="mt-2 flex flex-wrap justify-end">
            <button ref={botonRef} type="button" className={`${flitBtnSecondary} h-10 w-full justify-center sm:w-auto`}
              style={flitBtnSecondaryStyle} data-variante="secundario" aria-describedby={ID_AVISO_PRINCIPAL}
              disabled={pidiendo} aria-busy={pidiendo || undefined} data-testid="detector-reintentar-ahora"
              onClick={onReintentar}>
              Reintentar ahora
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function DialogoReintento({ n, proximo, onCancelar, onConfirmar, restoreFocusRef }: {
  n: number; proximo: Proximo; onCancelar: () => void; onConfirmar: () => void;
  restoreFocusRef: React.RefObject<HTMLElement | null>;
}) {
  const cancelarRef = useRef<HTMLButtonElement>(null);
  // La trampa de foco del modal enfoca el primer control al montar; Cancelar gana un tic después.
  useEffect(() => { const t = setTimeout(() => cancelarRef.current?.focus(), 0); return () => clearTimeout(t); }, []);
  const quienes = n === 1 ? 'el vehículo que no tuvo' : `los ${fmtNum.format(n)} vehículos que no tuvieron`;
  return (
    <FlitModal title="¿Reintentar los vehículos sin respuesta?" onClose={onCancelar} restoreFocusRef={restoreFocusRef}>
      <div className="space-y-2 text-sm" style={secundario}>
        <p>
          Se consultará otra vez el RUNT solo por {quienes} respuesta hoy. Son consultas reales desde este ambiente y queda
          registrado quién lo pidió.
        </p>
        {proximo && (
          <p>{proximo === 'pronto' ? 'El intento automático de los próximos minutos sigue programado.'
            : `El intento automático ${aLas(proximo.hhmm)} sigue programado.`}</p>
        )}
      </div>
      <div className="mt-5 flex flex-wrap justify-end gap-3">
        <button ref={cancelarRef} type="button" className={`${flitBtnSecondary} w-full sm:w-auto`} style={flitBtnSecondaryStyle}
          data-variante="secundario" onClick={onCancelar}>Cancelar</button>
        <button type="button" className={`${flitBtnPrimary} w-full sm:w-auto`} onClick={onConfirmar}>Reintentar ahora</button>
      </div>
    </FlitModal>
  );
}

/** Bloque 6b: desglose del último intento del día (lo fija el arranque, así que vale también en ejecución). */
export function lineaDesglose(d: { soat: number; derechos: number }): string {
  const soat = `${fmtNum.format(d.soat)} ${d.soat === 1 ? 'SOAT solicitado' : 'SOAT solicitados'}`;
  const derechos = `${fmtNum.format(d.derechos)} ${d.derechos === 1 ? 'derecho aprobado' : 'derechos aprobados'}`;
  return `Último intento: ${soat} y ${derechos}.`;
}

// ── Bloque ──────────────────────────────────────────────────────────────────────────────────────

export interface PropsCorrida {
  dato: EstadoDetectorAdquirido;
  editable: boolean;
  /** 3 fallos seguidos del refresco en vivo: se conservan los datos y se ofrece reanudar. */
  refrescoFallido: boolean;
  reanudarRefresco: () => void;
  pidiendoReintento: boolean;
  /** POST del reintento manual; `true` si el servidor lo aceptó (200). */
  reintentarCorrida: () => Promise<boolean>;
}

export default function DetectorCorrida({
  dato, editable, refrescoFallido, reanudarRefresco, pidiendoReintento, reintentarCorrida,
}: PropsCorrida) {
  const c = dato.ultimaCorrida;
  const ejecutando = !!c?.ejecutando;
  const [confirmar, setConfirmar] = useState(false);
  const botonRef = useRef<HTMLButtonElement>(null);
  const pastillaRef = useRef<HTMLDivElement>(null);
  const enfocarPastilla = useRef(false);

  // Anuncio único al terminar (patrón «valor previo en estado», sin efecto).
  const [previo, setPrevio] = useState(ejecutando);
  const [anuncioFin, setAnuncioFin] = useState('');
  if (previo !== ejecutando) {
    setPrevio(ejecutando);
    setAnuncioFin(previo && !ejecutando ? 'Terminó la corrida del detector RUNT.' : '');
  }

  // Tras «Reintentar ahora» el aviso (y su botón) desaparece: el foco pasa a la pastilla, no a `body`.
  useEffect(() => {
    if (enfocarPastilla.current && pastillaRef.current) {
      pastillaRef.current.focus();
      enfocarPastilla.current = false;
    }
  });

  const confirmarReintento = () => {
    setConfirmar(false);
    void reintentarCorrida().then((ok) => { if (ok) enfocarPastilla.current = true; });
  };

  const fin = <p className="sr-only" aria-live="polite" data-testid="detector-anuncio-fin">{anuncioFin}</p>;

  if (!c) {
    return (
      <div className="space-y-2" data-testid="detector-corrida-bloque">
        <p className="break-words text-sm font-medium" style={primario} data-testid="detector-corrida">
          {dato.encendido ? `Aún no ha corrido. La primera es ${aLas(dato.hora)}` : 'Aún no ha corrido.'}
        </p>
        {fin}
      </div>
    );
  }

  const aviso = ejecutando ? null : avisoDe(dato, c, editable);
  const n = sinRespuestaDe(c);
  const proximo = proximoDe(dato, c);
  const textoPastilla = PASTILLA[c.intentoEnEjecucion?.tipo ?? 'corrida'] ?? PASTILLA.corrida;
  const linea = ejecutando ? lineaEjecucion(dato, c) : lineaProxima(dato, c);

  return (
    <div className="space-y-3" data-testid="detector-corrida-bloque">
      {ejecutando ? (
        <div ref={pastillaRef} tabIndex={-1} className="outline-none" data-testid="detector-pastilla">
          <AvisoProcesando
            texto={refrescoFallido ? `${textoPastilla.replace(/…$/, '')} (avance sin actualizar)` : textoPastilla}
            tono={refrescoFallido ? 'neutro' : 'activo'}
            className={refrescoFallido ? '[&_svg]:animate-none' : ''}
            anuncio="Corrida del detector RUNT en ejecución." />
        </div>
      ) : (
        <p className="break-words text-sm font-medium" style={primario} data-testid="detector-corrida">{titular(dato, c)}</p>
      )}
      <Conteos c={c} />
      {c.desglose && (
        <p className={LINEA_MUTED} style={muted} data-testid="detector-corrida-desglose">{lineaDesglose(c.desglose)}</p>
      )}
      {linea && <p className={LINEA_MUTED} style={muted} data-testid="detector-corrida-linea">{linea}</p>}
      {ejecutando && refrescoFallido && (
        <p role="alert" className="break-words text-xs" style={{ color: 'var(--kit-rojo-texto)' }} data-testid="detector-error-refresco">
          No se pudo actualizar el avance.{' '}
          <Reintentar onClick={reanudarRefresco} etiqueta="Reintentar la actualización del detector RUNT" />
        </p>
      )}
      {aviso && (
        <AvisoCorrida aviso={aviso} pidiendo={pidiendoReintento} botonRef={botonRef}
          onReintentar={() => setConfirmar(true)} />
      )}
      {fin}
      {confirmar && (
        <DialogoReintento n={n} proximo={proximo} restoreFocusRef={botonRef}
          onCancelar={() => setConfirmar(false)} onConfirmar={confirmarReintento} />
      )}
    </div>
  );
}
