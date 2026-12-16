// FLITO — Administración › Procesos automáticos · grupo «Vigencia SOAT» (Épica #14596, bloque 6, D7).
// Spec UX: `docs/ux/flito-vigencia-soat-interruptor.md` (estados a–h, diálogo, toasts, frase de coincidencia); la
// página que lo aloja: `docs/ux/flito-procesos-automaticos.md` (sustituye su «Superficie tocada» y los wireframes
// dentro del acordeón). Maqueta aprobada: `docs/ux/mockups/procesos-automaticos.html`.
// Contrato: `GET /api/flito/sync/vigencia-soat` (`procesos_automaticos.corridas.ver` | `…configurar`),
// `PUT …/vigencia-soat/interruptor` y `PUT …/vigencia-soat/hora` (solo `…configurar`).
//
// Reglas (calca el grupo del detector, sin lo que este proceso no tiene):
//   · GET propio: si falla, solo esta tarjeta lo dice; un 403 es estado de tarjeta, sin Reintentar;
//   · no optimista: «Guardando…» mientras va el PUT; confirmar al ENCENDER, no al apagar;
//   · arranca apagada en cada ambiente: apagada siempre lleva el aviso azul con la consecuencia;
//   · sin pastilla, sin refresco en vivo, sin «Reintentar ahora» y sin aviso ámbar/rojo: el proceso no publica su
//     avance y se reintenta solo; «en curso» dice la verdad que se conoce;
//   · dos conteos (`Verificados`, `El RUNT no respondió`); el contrato no trae el universo del día, así que
//     `Verificados` va sin «de {total}» (variante «sin total» de la spec);
//   · jamás se pinta el `e.message`, el código ni el status del API.

import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import type { EstadoVigenciaSoatSync, UltimaCorridaVigenciaSoat } from '@operaciones/shared-types';
import { ApiError, api } from '../../../lib/api';
import FlitSwitch from '../../flit/FlitSwitch';
import { Icono } from '../../flit/kit/Icono';
import { toastError, toastOk } from '../../flit/ToastFlito';
import { aLas, hora12, hoyBogota, instanteHoraDeHoy, textoDia } from './DetectorCorrida';
import {
  CampoHoraCorrida, DialogoEncenderProceso, ErrorLecturaProceso, LINEA_MUTED, MUTED, SECUNDARIO, TEXTO, TarjetaProceso,
  fraseCoincidencia, quienCuandoProceso, type OtroProceso,
} from './InterruptorHoraCorrida';

const RUTA = '/flito/sync/vigencia-soat';
const ID_TOAST = 'vigencia-soat';
const ID_ESTADO = 'vigencia-estado-texto';
const ID_TITULO = 'vigencia-titulo';
const ID_HORA = 'vigencia-hora';
const ID_AYUDA_HORA = 'vigencia-hora-ayuda';
const ID_MOTIVO = 'vigencia-motivo';
const COINCIDENCIA =
  'A esta hora también corre el detector RUNT: nunca consultan el RUNT a la vez, así que una espera a que la otra termine.';

const fmtNum = new Intl.NumberFormat('es-CO');

// ── Hook ────────────────────────────────────────────────────────────────────────────────────────

export type FaseVigencia =
  | { fase: 'sin_permiso' }
  | { fase: 'cargando' }
  | { fase: 'error' }
  | { fase: 'listo'; dato: EstadoVigenciaSoatSync };

export interface UsoVigencia {
  estado: FaseVigencia;
  guardando: 'interruptor' | 'hora' | null;
  /** Un PUT respondió 403: el grupo pasa a solo lectura. */
  revocado: boolean;
  cambiar: (encendido: boolean) => void;
  guardarHora: (hora: string) => Promise<'ok' | 'rango' | 'fallo'>;
  reintentar: () => void;
}

function esEstado(r: unknown): r is EstadoVigenciaSoatSync {
  const o = r as Partial<EstadoVigenciaSoatSync> | null;
  return !!o && typeof o.encendido === 'boolean' && typeof o.hora === 'string';
}

/** `puede` = tiene `procesos_automaticos.corridas.ver` o `…configurar`. Sin refresco en vivo: lee al montar y tras cada PUT. */
export function useVigenciaSoat(puede: boolean): UsoVigencia {
  const [estado, setEstado] = useState<FaseVigencia>({ fase: 'cargando' });
  const [guardando, setGuardando] = useState<UsoVigencia['guardando']>(null);
  const [revocado, setRevocado] = useState(false);
  const secuencia = useRef(0);

  const cargar = useCallback(async () => {
    const mia = ++secuencia.current;
    try {
      const r = await api.get<EstadoVigenciaSoatSync>(RUTA);
      if (mia !== secuencia.current) return;
      setEstado(esEstado(r) ? { fase: 'listo', dato: r } : { fase: 'error' });
    } catch (e) {
      if (mia !== secuencia.current) return;
      setEstado(e instanceof ApiError && e.status === 403 ? { fase: 'sin_permiso' } : { fase: 'error' });
    }
  }, []);

  useEffect(() => {
    if (!puede) return undefined;
    void cargar();
    return () => { secuencia.current += 1; };
  }, [puede, cargar]);

  const reintentar = useCallback(() => { setEstado({ fase: 'cargando' }); void cargar(); }, [cargar]);

  const aplicar = useCallback((r: EstadoVigenciaSoatSync) => {
    secuencia.current += 1; // una lectura en vuelo no pisa la respuesta del PUT
    if (esEstado(r)) setEstado({ fase: 'listo', dato: r });
  }, []);

  const fallo = useCallback((e: unknown, reintento: () => void) => {
    const status = e instanceof ApiError ? e.status : 0;
    if (status === 403) {
      setRevocado(true);
      toastError('Solo un administrador puede cambiar la vigencia SOAT.', undefined, { id: ID_TOAST });
    } else if (status === 400 || status === 409) {
      toastError('La página quedó desactualizada; al recargar se ve el estado actual.', undefined, { id: ID_TOAST });
    } else {
      toastError('No se pudo guardar el cambio.', reintento, { id: ID_TOAST });
    }
  }, []);

  const cambiar = useCallback((encendido: boolean) => {
    const ir = async () => {
      setGuardando('interruptor');
      try {
        const r = await api.put<EstadoVigenciaSoatSync>(`${RUTA}/interruptor`, { encendido });
        aplicar(r);
        toastOk(r.encendido ? `Vigencia SOAT encendida. Corre cada día ${aLas(r.hora)}` : 'Vigencia SOAT apagada.', { id: ID_TOAST });
      } catch (e) {
        fallo(e, () => { void ir(); });
      } finally {
        setGuardando(null);
      }
    };
    void ir();
  }, [aplicar, fallo]);

  const guardarHora = useCallback(async (hora: string): Promise<'ok' | 'rango' | 'fallo'> => {
    const ir = async (): Promise<'ok' | 'rango' | 'fallo'> => {
      setGuardando('hora');
      try {
        const r = await api.put<EstadoVigenciaSoatSync>(`${RUTA}/hora`, { hora });
        aplicar(r);
        toastOk(`Hora de la vigencia SOAT: ${hora12(r.hora)} Aplica desde la próxima corrida.`, { id: ID_TOAST });
        return 'ok';
      } catch (e) {
        // 400 en la hora = fuera de rango: lo dice el campo, no un toast.
        if (e instanceof ApiError && e.status === 400) return 'rango';
        fallo(e, () => { void ir(); });
        return 'fallo';
      } finally {
        setGuardando(null);
      }
    };
    return ir();
  }, [aplicar, fallo]);

  return { estado: puede ? estado : { fase: 'sin_permiso' }, guardando, revocado, cambiar, guardarHora, reintentar };
}

// ── Lectura del estado (puro) ───────────────────────────────────────────────────────────────────

/** Una corrida `en_curso` de un día anterior se lee como parcial: ese día ya no habrá más intentos. */
const enCursoHoy = (c: UltimaCorridaVigenciaSoat) => c.estado === 'en_curso' && c.dia === hoyBogota();

function titular(d: EstadoVigenciaSoatSync, c: UltimaCorridaVigenciaSoat | null): string {
  if (!c) return d.encendido ? `Aún no ha corrido. La primera es ${aLas(d.hora)}` : 'Aún no ha corrido.';
  if (enCursoHoy(c)) return d.encendido ? 'Corrida de hoy · en curso' : 'Corrida de hoy · sin terminar';
  return `Última corrida: ${textoDia(c.dia)} · ${c.estado === 'completa' ? 'completa' : 'parcial'}`;
}

/** La línea muted bajo los conteos (una sola a la vez). */
function lineaDe(d: EstadoVigenciaSoatSync, c: UltimaCorridaVigenciaSoat): string | null {
  const n = c.sinRespuesta;
  if (enCursoHoy(c)) {
    // Apagada nunca se anuncia un reintento (H5 del detector).
    if (!d.encendido || n <= 0) return null;
    return n === 1 ? 'El SOAT sin respuesta del RUNT se reintenta solo, cada hora.'
      : 'Los SOAT sin respuesta del RUNT se reintentan solos, cada hora.';
  }
  if (c.estado !== 'completa' && n > 0) {
    return n === 1 ? 'El SOAT sin respuesta del RUNT se revisa de nuevo en la próxima corrida.'
      : 'Los SOAT sin respuesta del RUNT se revisan de nuevo en la próxima corrida.';
  }
  // Encendida, última corrida de otro día y la hora de hoy aún no llega (calca `lineaProxima` del detector).
  if (d.encendido && c.dia !== hoyBogota() && instanteHoraDeHoy(d.hora) > Date.now()) return `La de hoy es ${aLas(d.hora)}`;
  return null;
}

// ── Piezas ──────────────────────────────────────────────────────────────────────────────────────

const primario = { color: 'var(--color-text-primary)' };
const ESTILO_AVISO = { '--c': 'var(--kit-azul)' } as CSSProperties;

function Conteos({ c }: { c: UltimaCorridaVigenciaSoat }) {
  const valor = (v: number | null | undefined) => (v == null
    ? <>—<span className="sr-only"> sin dato</span></>
    : fmtNum.format(v));
  const filas: [string, string, React.ReactNode][] = [
    ['Verificados', 'conteo-vigencia-verificados', valor(c.verificados)],
    ['El RUNT no respondió', 'conteo-vigencia-sin-respuesta', valor(c.sinRespuesta)],
  ];
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4" data-testid="vigencia-conteos">
      {filas.map(([rotulo, testId, v]) => (
        <div key={testId} className="min-w-0">
          <dt className="break-words text-xs" style={MUTED}>{rotulo}</dt>
          <dd className="mt-0.5 break-words text-sm font-semibold tabular-nums" style={primario} data-testid={testId}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

// ── Grupo ───────────────────────────────────────────────────────────────────────────────────────

export default function VigenciaSoatSync({ uso, editable, otro }: {
  uso: UsoVigencia; editable: boolean;
  /** El detector (encendido + hora guardada), para la frase de coincidencia; `null` si su GET no respondió. */
  otro: OtroProceso;
}) {
  const [confirmar, setConfirmar] = useState(false);
  const switchRef = useRef<HTMLButtonElement>(null);
  const e = uso.estado;
  const dato = e.fase === 'listo' ? e.dato : null;
  const cargando = e.fase === 'cargando';
  const ocupado = uso.guardando === 'interruptor';
  const apagada = !!dato && !dato.encendido;

  let control: React.ReactNode = null;
  let textoEstado: string | null = null;
  if (editable && cargando) {
    control = <span aria-hidden="true" data-kit="esqueleto" className="kit-esqueleto inline-block h-9 w-[68px]" data-testid="esqueleto-switch-vigencia" />;
  } else if (dato) {
    textoEstado = editable && ocupado ? 'Guardando…' : dato.encendido ? 'Encendida' : 'Apagada';
    if (editable) {
      control = (
        <FlitSwitch ref={switchRef} checked={dato.encendido} ocupado={ocupado} etiqueta="Verificación de vigencia SOAT"
          describedBy={apagada ? `${ID_ESTADO} ${ID_MOTIVO}` : ID_ESTADO} testId="switch-vigencia"
          onToggle={(siguiente) => { if (siguiente) setConfirmar(true); else uso.cambiar(false); }} />
      );
    }
  }
  const c = dato?.ultimaCorrida ?? null;
  const linea = dato && c ? lineaDe(dato, c) : null;
  const coincidencia = dato ? fraseCoincidencia(dato.hora, otro, COINCIDENCIA) : null;

  return (
    <TarjetaProceso idTitulo={ID_TITULO} titulo="Vigencia SOAT" testId="grupo-vigencia-soat" cargando={cargando}
      control={control} textoEstado={textoEstado} idEstado={ID_ESTADO} testIdEstado="estado-vigencia" editable={editable}
      quienCuando={editable && dato ? quienCuandoProceso(dato, true) : null} testIdQuienCuando="quien-cuando-vigencia">
      <p className={TEXTO} style={SECUNDARIO} data-testid="descripcion-vigencia">
        Una vez al día confirma en el RUNT que los SOAT con comprobante cargado siguen vigentes. Con eso se actualiza la
        vigencia que muestran la bandeja SOAT, su filtro, el Excel y la Torre.
      </p>

      {(e.fase === 'error' || e.fase === 'sin_permiso') && (
        <ErrorLecturaProceso sinPermiso={e.fase === 'sin_permiso'} texto="No se pudo consultar la vigencia SOAT."
          etiqueta="Reintentar la consulta de la vigencia SOAT" onReintentar={uso.reintentar} testId="error-vigencia" />
      )}

      {cargando && (
        <div className="space-y-3" data-testid="esqueleto-corrida-vigencia">
          <span aria-hidden="true" className="kit-esqueleto block h-3 w-64 max-w-full" />
          <div aria-hidden="true" className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
            {[0, 1].map((k) => <span key={k} className="kit-esqueleto block h-8" />)}
          </div>
          {editable && <span aria-hidden="true" className="kit-esqueleto block h-10 w-44 max-w-full" />}
        </div>
      )}

      {dato && (
        <>
          <div className="space-y-3" data-testid="vigencia-corrida-bloque">
            <p className="break-words text-sm font-medium" style={primario} data-testid="vigencia-corrida">{titular(dato, c)}</p>
            {c && <Conteos c={c} />}
            {linea && <p className={LINEA_MUTED} style={MUTED} data-testid="vigencia-corrida-linea">{linea}</p>}
          </div>
          {apagada && (
            <div id={ID_MOTIVO} role="status" className="kit-alerta break-words text-sm" style={ESTILO_AVISO} data-testid="vigencia-motivo">
              <Icono nombre="alerta" size={20} className="mt-0.5 shrink-0" style={{ color: 'var(--c)' }} />
              <p className="min-w-0 flex-1" style={primario}>
                {editable
                  ? 'La verificación está apagada: la vigencia que muestran la bandeja SOAT, el Excel y la Torre no se actualiza. Enciéndala con el interruptor para que se verifique cada día.'
                  : 'La verificación está apagada en este ambiente: la vigencia que muestran la bandeja SOAT, el Excel y la Torre no se actualiza. Pídale a un administrador que la encienda.'}
              </p>
            </div>
          )}
          {editable
            ? <CampoHoraCorrida guardada={dato.hora} ocupado={uso.guardando === 'hora'} guardarHora={uso.guardarHora}
                idInput={ID_HORA} idAyuda={ID_AYUDA_HORA} testId="vigencia-hora" coincidencia={coincidencia} />
            : (
              <div className="space-y-1">
                <p className={TEXTO} style={SECUNDARIO} data-testid="vigencia-hora-texto">Hora de la corrida: {hora12(dato.hora)}</p>
                {coincidencia && <p className={LINEA_MUTED} style={MUTED} data-testid="vigencia-hora-coincidencia">{coincidencia}</p>}
              </div>
            )}
          {!editable && <p className={LINEA_MUTED} style={MUTED}>Solo un administrador puede cambiarla.</p>}
        </>
      )}

      {confirmar && dato && (
        <DialogoEncenderProceso titulo="¿Encender la verificación de vigencia SOAT?" restoreFocusRef={switchRef}
          onCancelar={() => setConfirmar(false)}
          onConfirmar={() => { setConfirmar(false); uso.cambiar(true); }}>
          Cada día {aLas(dato.hora)} consultará el RUNT por los SOAT con comprobante cargado para confirmar su vigencia.
          Son consultas reales desde este ambiente.
        </DialogoEncenderProceso>
      )}
    </TarjetaProceso>
  );
}
