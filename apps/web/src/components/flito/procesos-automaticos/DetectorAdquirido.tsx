// FLITO — Administración › Procesos automáticos · grupo «Detector RUNT» (Épica #14596, bloques 3, 5 y 6).
// Spec UX: `docs/ux/interruptor-detector-runt-slim.md` (b3) y `docs/ux/flito-detector-runt-estado-corrida.md` (b5);
// página: `docs/ux/flito-procesos-automaticos.md` (b6, D7). Diseño: `docs/diseno/epica-14596-b6-detector-solo-solicitados-slim.md`.
// Contrato: `GET /api/flito/sync/detector-adquirido` (`procesos_automaticos.corridas.ver` | `…configurar`),
// `PUT …/detector-adquirido/interruptor`, `PUT …/detector-adquirido/hora` y `POST …/detector-adquirido/reintento`
// (solo `…configurar`). Bloque 6 (D7): se mudó **tal cual** desde Trámites › Sincronización; solo cambian la
// descripción, el contenedor (`section.card` con `h2`), el GET 403 (estado de tarjeta, sin Reintentar) y la frase
// de coincidencia de horas con la vigencia SOAT bajo el campo de hora.
// Bloque 5: el estado de la corrida vive en `DetectorCorrida.tsx`; aquí, el refresco en vivo (cada 10 s solo
// mientras `ejecutando`, pausa con la pestaña oculta, para al desmontar, al terminar o tras 3 fallos seguidos), el
// refresco puntual y el POST del reintento manual.
//
// Reglas:
//   · el GET es propio: si falla, solo esta tarjeta lo dice (la de la vigencia sigue pintando);
//   · no optimista: el valor cambia con la respuesta del PUT; mientras tanto «Guardando…» y el control queda
//     aria-disabled sin perder el foco (calca `CabeceraFuente`);
//   · confirmar al ENCENDER (desata consultas reales al RUNT), no al apagar — al revés que FLIT 1/2, a propósito;
//   · la hora se guarda con el secundario «Guardar hora», que solo existe con un cambio pendiente; fuera de rango
//     se avisa bajo el campo (aria-invalid) sin PUT, y el 400 del servidor se pinta igual;
//   · jamás se pinta el `e.message`, el código ni el status del API: cada caso tiene su frase.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { EstadoDetectorAdquirido, RespuestaReintentoDetectorNoDisponible } from '@operaciones/shared-types';
import { ApiError, api } from '../../../lib/api';
import FlitSwitch from '../../flit/FlitSwitch';
import { toastError, toastOk } from '../../flit/ToastFlito';
import DetectorCorrida, { aLas, hora12, instanteHoraDeHoy } from './DetectorCorrida';
import {
  CampoHoraCorrida, DialogoEncenderProceso, ErrorLecturaProceso, LINEA_MUTED, MUTED, SECUNDARIO, TEXTO, TarjetaProceso,
  fraseCoincidencia, quienCuandoProceso, type OtroProceso,
} from './InterruptorHoraCorrida';

const RUTA = '/flito/sync/detector-adquirido';
const ID_TOAST = 'detector-runt';
const ID_ESTADO = 'detector-estado-texto';
/** Refresco en vivo mientras hay una corrida en ejecución. */
const INTERVALO_REFRESCO_MS = 10_000;
const FALLOS_PARA_PARAR = 3;
/** Refresco puntual: un minuto después del intento programado (o de la hora de hoy). */
const MARGEN_PUNTUAL_MS = 60_000;
const DIA_MS = 24 * 60 * 60_000;
const ID_HORA = 'detector-hora';
const ID_AYUDA_HORA = 'detector-hora-ayuda';
const ID_TITULO = 'detector-titulo';
const COINCIDENCIA =
  'A esta hora también corre la verificación de vigencia SOAT: nunca consultan el RUNT a la vez, así que una espera a que la otra termine.';

// ── Hook ────────────────────────────────────────────────────────────────────────────────────────

export type FaseDetector =
  /** Sin la función de ver, o el GET respondió 403: estado de tarjeta, sin Reintentar. */
  | { fase: 'sin_permiso' }
  | { fase: 'cargando' }
  | { fase: 'error' }
  | { fase: 'listo'; dato: EstadoDetectorAdquirido };

export interface UsoDetector {
  estado: FaseDetector;
  /** Qué PUT está en vuelo. */
  guardando: 'interruptor' | 'hora' | null;
  /** Un PUT respondió 403: el grupo pasa a solo lectura. */
  revocado: boolean;
  cambiar: (encendido: boolean) => void;
  /** `'rango'` = el servidor rechazó la hora (400); el campo lo pinta. */
  guardarHora: (hora: string) => Promise<'ok' | 'rango' | 'fallo'>;
  reintentar: () => void;
  /** 3 fallos seguidos del refresco en vivo: el grupo conserva los datos y ofrece reanudar. */
  refrescoFallido: boolean;
  reanudarRefresco: () => void;
  /** POST del reintento manual en vuelo. */
  pidiendoReintento: boolean;
  /** `true` si el servidor aceptó el reintento (200). Cada fallo tiene su toast. */
  reintentarCorrida: () => Promise<boolean>;
}

const TOAST_409: Record<RespuestaReintentoDetectorNoDisponible['codigo'], string> = {
  ya_en_ejecucion: 'Ya hay una corrida en ejecución; el panel muestra su avance.',
  apagado: 'El estado del detector cambió; el panel ya muestra el actual.',
  sin_corrida_hoy: 'El estado del detector cambió; el panel ya muestra el actual.',
  fallo_interno: 'El estado del detector cambió; el panel ya muestra el actual.',
  sin_pendientes: 'El estado del detector cambió; el panel ya muestra el actual.',
  // Bloque 6 (D3): el candado del RUNT lo tiene la verificación de vigencia SOAT.
  runt_ocupado: 'Ahora mismo está corriendo la verificación de vigencia SOAT, que también consulta el RUNT. Puede intentarlo en unos minutos.',
};

function esEstado(r: unknown): r is EstadoDetectorAdquirido {
  const o = r as Partial<EstadoDetectorAdquirido> | null;
  return !!o && typeof o.encendido === 'boolean' && typeof o.hora === 'string';
}

/** `puede` = tiene `procesos_automaticos.corridas.ver` o `…configurar` (bloque 6, D7). */
export function useDetectorAdquirido(puede: boolean): UsoDetector {
  const [estado, setEstado] = useState<FaseDetector>({ fase: 'cargando' });
  const [guardando, setGuardando] = useState<UsoDetector['guardando']>(null);
  const [revocado, setRevocado] = useState(false);
  const secuencia = useRef(0);

  const cargar = useCallback(async () => {
    const mia = ++secuencia.current;
    try {
      const r = await api.get<EstadoDetectorAdquirido>(RUTA);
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

  // ── Refresco silencioso (sin «cargando», sin mover el foco; los datos previos se conservan si falla) ──
  const [refrescoFallido, setRefrescoFallido] = useState(false);
  const fallosSeguidos = useRef(0);
  const enVuelo = useRef(false);

  const leerSilencioso = useCallback(async () => {
    if (enVuelo.current) return;
    enVuelo.current = true;
    const mia = ++secuencia.current;
    let r: EstadoDetectorAdquirido | null;
    try {
      const x = await api.get<EstadoDetectorAdquirido>(RUTA);
      r = esEstado(x) ? x : null;
    } catch {
      r = null;
    } finally {
      enVuelo.current = false;
    }
    if (mia !== secuencia.current) return;
    if (r) {
      fallosSeguidos.current = 0;
      setRefrescoFallido(false);
      setEstado({ fase: 'listo', dato: r });
    } else {
      fallosSeguidos.current += 1;
      if (fallosSeguidos.current >= FALLOS_PARA_PARAR) setRefrescoFallido(true);
    }
  }, []);

  const reanudarRefresco = useCallback(() => {
    fallosSeguidos.current = 0;
    setRefrescoFallido(false);
    void leerSilencioso();
  }, [leerSilencioso]);

  const dato = estado.fase === 'listo' ? estado.dato : null;
  const ejecutando = !!dato?.ultimaCorrida?.ejecutando;

  // Cada 10 s solo mientras corre; pausa con la pestaña oculta y, al volver, una lectura inmediata.
  useEffect(() => {
    if (!puede || !ejecutando || refrescoFallido) return undefined;
    let t: ReturnType<typeof setInterval> | undefined;
    const arrancar = () => { clearInterval(t); t = setInterval(() => { void leerSilencioso(); }, INTERVALO_REFRESCO_MS); };
    const alCambiarVisibilidad = () => {
      if (document.visibilityState === 'hidden') { clearInterval(t); return; }
      void leerSilencioso();
      arrancar();
    };
    if (document.visibilityState !== 'hidden') arrancar();
    document.addEventListener('visibilitychange', alCambiarVisibilidad);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', alCambiarVisibilidad); };
  }, [puede, ejecutando, refrescoFallido, leerSilencioso]);

  // Refresco puntual (uno, no intervalo): un minuto después del próximo intento o de la hora de hoy, para no
  // quedarse anunciando «Nuevo intento a las 10:31 a. m.» a las 10:45 sin saber que ya arrancó.
  const encendido = !!dato?.encendido;
  const hora = dato?.hora ?? null;
  const proximo = dato?.ultimaCorrida?.proximoIntentoEn ?? null;
  useEffect(() => {
    if (!puede || !encendido || ejecutando || !hora) return undefined;
    const ahora = Date.now();
    const objetivos = [proximo ? Date.parse(proximo) : NaN, instanteHoraDeHoy(hora)]
      .map((x) => x + MARGEN_PUNTUAL_MS)
      .filter((x) => Number.isFinite(x) && x > ahora && x - ahora < DIA_MS);
    if (objetivos.length === 0) return undefined;
    const t = setTimeout(() => { void leerSilencioso(); }, Math.min(...objetivos) - ahora);
    return () => clearTimeout(t);
  }, [puede, encendido, ejecutando, hora, proximo, leerSilencioso]);

  const aplicar = useCallback((r: EstadoDetectorAdquirido) => {
    secuencia.current += 1; // una lectura en vuelo no pisa la respuesta del PUT
    if (esEstado(r)) setEstado({ fase: 'listo', dato: r });
  }, []);

  /** Toast de fallo común; devuelve el status para quien necesite distinguir. */
  const fallo = useCallback((e: unknown, reintento: () => void): number => {
    const status = e instanceof ApiError ? e.status : 0;
    if (status === 403) {
      setRevocado(true);
      toastError('Solo un administrador puede cambiar el detector RUNT.', undefined, { id: ID_TOAST });
    } else if (status === 400 || status === 409) {
      toastError('La página quedó desactualizada; al recargar se ve el estado actual.', undefined, { id: ID_TOAST });
    } else {
      toastError('No se pudo guardar el cambio.', reintento, { id: ID_TOAST });
    }
    return status;
  }, []);

  const cambiar = useCallback((encendido: boolean) => {
    const ir = async () => {
      setGuardando('interruptor');
      try {
        const r = await api.put<EstadoDetectorAdquirido>(`${RUTA}/interruptor`, { encendido });
        aplicar(r);
        toastOk(r.encendido ? `Detector RUNT encendido. Corre cada día ${aLas(r.hora)}` : 'Detector RUNT apagado.', { id: ID_TOAST });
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
        const r = await api.put<EstadoDetectorAdquirido>(`${RUTA}/hora`, { hora });
        aplicar(r);
        toastOk(`Hora del detector: ${hora12(r.hora)} Aplica desde la próxima corrida.`, { id: ID_TOAST });
        return 'ok';
      } catch (e) {
        // 400 `datos_invalidos` en la hora = fuera de rango: lo dice el campo, no un toast.
        if (e instanceof ApiError && e.status === 400) return 'rango';
        fallo(e, () => { void ir(); });
        return 'fallo';
      } finally {
        setGuardando(null);
      }
    };
    return ir();
  }, [aplicar, fallo]);

  const [pidiendoReintento, setPidiendoReintento] = useState(false);
  const reintentarCorrida = useCallback(async (): Promise<boolean> => {
    const previos = dato?.ultimaCorrida?.conteos?.sinRespuesta ?? dato?.ultimaCorrida?.sinVerificar ?? 0;
    const ir = async (): Promise<boolean> => {
      setPidiendoReintento(true);
      try {
        const r = await api.post<EstadoDetectorAdquirido>(`${RUTA}/reintento`, {});
        aplicar(r);
        const n = r.ultimaCorrida?.conteos?.sinRespuesta ?? previos;
        toastOk(`Reintento en marcha para ${n === 1 ? '1 vehículo' : `${n.toLocaleString('es-CO')} vehículos`}.`, { id: ID_TOAST });
        return true;
      } catch (e) {
        const status = e instanceof ApiError ? e.status : 0;
        if (status === 409) {
          const cuerpo = (e as ApiError).rawDetails as Partial<RespuestaReintentoDetectorNoDisponible> | undefined;
          if (cuerpo?.estado && esEstado(cuerpo.estado)) aplicar(cuerpo.estado); else void leerSilencioso();
          const texto = cuerpo?.codigo ? TOAST_409[cuerpo.codigo] : undefined;
          toastError(texto ?? 'El estado del detector cambió; el panel ya muestra el actual.', undefined, { id: ID_TOAST });
        } else if (status === 429) {
          toastError('Hay que esperar un momento antes de pedir otro reintento.', undefined, { id: ID_TOAST });
        } else if (status === 403) {
          setRevocado(true);
          toastError('Solo un administrador puede cambiar el detector RUNT.', undefined, { id: ID_TOAST });
        } else {
          toastError('No se pudo iniciar el reintento.', () => { void ir(); }, { id: ID_TOAST });
        }
        return false;
      } finally {
        setPidiendoReintento(false);
      }
    };
    return ir();
  }, [dato, aplicar, leerSilencioso]);

  return {
    estado: puede ? estado : { fase: 'sin_permiso' }, guardando, revocado, cambiar, guardarHora, reintentar,
    refrescoFallido, reanudarRefresco, pidiendoReintento, reintentarCorrida,
  };
}

// ── Grupo ───────────────────────────────────────────────────────────────────────────────────────

export default function DetectorAdquirido({ uso, editable, otro }: {
  uso: UsoDetector; editable: boolean;
  /** La vigencia SOAT (encendida + hora guardada), para la frase de coincidencia; `null` si su GET no respondió. */
  otro: OtroProceso;
}) {
  const [confirmar, setConfirmar] = useState(false);
  const switchRef = useRef<HTMLButtonElement>(null);
  const e = uso.estado;
  const dato = e.fase === 'listo' ? e.dato : null;
  const cargando = e.fase === 'cargando';
  const ocupado = uso.guardando === 'interruptor';

  let control: React.ReactNode = null;
  let textoEstado: string | null = null;
  if (editable && cargando) {
    control = <span aria-hidden="true" data-kit="esqueleto" className="kit-esqueleto inline-block h-9 w-[68px]" data-testid="esqueleto-switch-detector" />;
  } else if (dato) {
    textoEstado = editable && ocupado ? 'Guardando…' : dato.encendido ? 'Encendido' : 'Apagado';
    if (editable) {
      control = (
        <FlitSwitch ref={switchRef} checked={dato.encendido} ocupado={ocupado} etiqueta="Detector RUNT de adquirido"
          describedBy={ID_ESTADO} testId="switch-detector"
          onToggle={(siguiente) => { if (siguiente) setConfirmar(true); else uso.cambiar(false); }} />
      );
    }
  }
  const coincidencia = dato ? fraseCoincidencia(dato.hora, otro, COINCIDENCIA) : null;

  return (
    <TarjetaProceso idTitulo={ID_TITULO} titulo="Detector RUNT" testId="grupo-detector-runt" cargando={cargando}
      control={control} textoEstado={textoEstado} idEstado={ID_ESTADO} testIdEstado="estado-detector" editable={editable}
      quienCuando={editable && dato ? quienCuandoProceso(dato, false) : null} testIdQuienCuando="quien-cuando-detector">
      <p className={TEXTO} style={SECUNDARIO} data-testid="descripcion-detector">
        Una vez al día revisa en el RUNT los SOAT solicitados y los derechos aprobados que aún no tienen comprobante
        cargado, y marca los que el RUNT ya muestra como adquiridos.
      </p>

      {(e.fase === 'error' || e.fase === 'sin_permiso') && (
        <ErrorLecturaProceso sinPermiso={e.fase === 'sin_permiso'} texto="No se pudo consultar el detector."
          etiqueta="Reintentar la consulta del detector RUNT" onReintentar={uso.reintentar} testId="error-detector" />
      )}

      {cargando && (
        <div className="space-y-3" data-testid="esqueleto-corrida-detector">
          <span aria-hidden="true" className="kit-esqueleto block h-3 w-64 max-w-full" />
          <div aria-hidden="true" className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
            {[0, 1, 2, 3].map((k) => <span key={k} className="kit-esqueleto block h-8" />)}
          </div>
          {editable && <span aria-hidden="true" className="kit-esqueleto block h-10 w-44 max-w-full" />}
        </div>
      )}

      {dato && (
        <>
          {/* Estado arriba, configuración abajo: la corrida es lo que se viene a mirar cada día. */}
          <DetectorCorrida dato={dato} editable={editable} refrescoFallido={uso.refrescoFallido}
            reanudarRefresco={uso.reanudarRefresco} pidiendoReintento={uso.pidiendoReintento}
            reintentarCorrida={uso.reintentarCorrida} />
          {editable
            ? <CampoHoraCorrida guardada={dato.hora} ocupado={uso.guardando === 'hora'} guardarHora={uso.guardarHora}
                idInput={ID_HORA} idAyuda={ID_AYUDA_HORA} testId="detector-hora" coincidencia={coincidencia} />
            : (
              <div className="space-y-1">
                <p className={TEXTO} style={SECUNDARIO} data-testid="detector-hora-texto">Hora de la corrida: {hora12(dato.hora)}</p>
                {coincidencia && <p className={LINEA_MUTED} style={MUTED} data-testid="detector-hora-coincidencia">{coincidencia}</p>}
              </div>
            )}
          {!editable && <p className={LINEA_MUTED} style={MUTED}>Solo un administrador puede cambiarlo.</p>}
        </>
      )}

      {confirmar && dato && (
        <DialogoEncenderProceso titulo="¿Encender el detector RUNT?" restoreFocusRef={switchRef}
          onCancelar={() => setConfirmar(false)}
          onConfirmar={() => { setConfirmar(false); uso.cambiar(true); }}>
          Cada día {aLas(dato.hora)} consultará el RUNT por los SOAT y derechos sin comprobante. Son consultas reales desde este ambiente.
        </DialogoEncenderProceso>
      )}
    </TarjetaProceso>
  );
}
