// Estado de «Activar avisos» en «Mi ruta» (Épica #15021, bloque 5; spec §12.2). Lo comparten la tarjeta (bajo los
// avisos de la página) y la línea del final, así que vive en un hook que monta `FlitoRuta` una sola vez.
//
// Al montar: `GET /push/clave-publica` (con `clave: null` el push está apagado en el ambiente y no se pinta nada) y,
// con clave, decide por el soporte del navegador, el permiso y `flito-push:<idUsuario>`. El permiso se pide SOLO
// dentro del clic de «Activar avisos».
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../../lib/auth';
import { avisosApi } from '../../../lib/avisosApi';
import {
  activar, desactivar, esInstalada, esIos, guardarPreferencia, iosConPush, leerPreferencia, resincronizar, soportaPush,
  suscripcionActual,
} from '../../../lib/push';
import { toastError, toastOk } from '../../flit/ToastFlito';

export type EstadoAvisos =
  | 'cargando' | 'apagado' | 'oculto'
  | 'listo' | 'activando' | 'sin-senal' | 'error' | 'iphone' | 'ios-viejo' | 'no-soportado' | 'denegado'
  | 'activo' | 'pospuesto';

export interface ActivarAvisosApi {
  estado: EstadoAvisos;
  /** «Activando…» desde la línea del final: la tarjeta no aparece. */
  desdeLinea: boolean;
  sigueBloqueado: boolean;
  ocupado: boolean;
  activarAhora: (desdeLinea?: boolean) => void;
  ahoraNo: () => void;
  yaLosPermitio: () => void;
  desactivarAhora: () => void;
}

/** Sin soporte de push (§12.2, paso 2): iPhone o iPad en Safari sin instalar, o cualquier otro navegador. */
function sinSoporte(): EstadoAvisos {
  if (esIos() && !esInstalada()) return iosConPush() ? 'iphone' : 'ios-viejo';
  return 'no-soportado';
}

/** El foco va al título «Para recoger» al cerrar la tarjeta (§12.3); sin él, al de «Entregas». */
function focoTrasTarjeta() {
  window.setTimeout(() => {
    const t = document.getElementById('recoger-titulo') ?? document.getElementById('entregas-titulo');
    if (!t) return;
    if (!t.hasAttribute('tabindex')) t.setAttribute('tabindex', '-1');
    t.focus();
  }, 0);
}

export function useActivarAvisos(): ActivarAvisosApi {
  const { user } = useAuth();
  const id = user?.id ?? null;
  const [estado, setEstado] = useState<EstadoAvisos>('cargando');
  const [clave, setClave] = useState<string | null>(null);
  const [desdeLinea, setDesdeLinea] = useState(false);
  const [sigueBloqueado, setSigueBloqueado] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [conSenal, setConSenal] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);

  useEffect(() => {
    const on = () => setConSenal(true);
    const off = () => setConSenal(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);

  // §12.2: cómo decide el estado al montar.
  useEffect(() => {
    if (id == null) return undefined;
    let vivo = true;
    const decidir = async (clavePush: string): Promise<EstadoAvisos> => {
      const pref = leerPreferencia(id);
      const apagado = pref === 'pospuesto' || pref === 'desactivado';
      if (!soportaPush()) return pref === 'pospuesto' ? 'oculto' : sinSoporte();
      if (Notification.permission === 'denied') return apagado ? 'pospuesto' : 'denegado';
      if (Notification.permission === 'granted') {
        if (apagado) return 'pospuesto';
        if (await suscripcionActual().catch(() => null)) {
          // Con suscripción: «activo», y se resincroniza en silencio (salvo que este usuario la haya desactivado).
          guardarPreferencia(id, 'activo');
          void resincronizar(id, clavePush);
          return 'activo';
        }
        return pref === 'activo' && await resincronizar(id, clavePush) ? 'activo' : 'listo';
      }
      return apagado ? 'pospuesto' : 'listo';
    };
    avisosApi.clavePublica()
      .then(async (r) => {
        const c = typeof r?.clave === 'string' && r.clave ? r.clave : null;
        if (!vivo) return;
        if (!c) { setEstado('apagado'); return; }
        setClave(c);
        const e = await decidir(c);
        if (vivo) setEstado(e);
      })
      // Sin la clave no se puede suscribir: la tarjeta no se pinta (la ruta sigue igual).
      .catch(() => { if (vivo) setEstado('apagado'); });
    return () => { vivo = false; };
  }, [id]);

  const activarAhora = useCallback((linea = false) => {
    if (id == null || !clave) return;
    if (!soportaPush()) { setEstado(sinSoporte()); return; }
    setDesdeLinea(linea);
    setSigueBloqueado(false);
    setEstado('activando');
    void activar(id, clave).then((r) => {
      if (r === 'activo') {
        setEstado('activo');
        toastOk('Avisos activados en este celular.');
        if (!linea) focoTrasTarjeta();
      } else if (r === 'denegado') setEstado('denegado');
      else if (r === 'cerrado') setEstado(linea ? 'pospuesto' : 'listo');
      else setEstado('error');
    });
  }, [id, clave]);

  const ahoraNo = useCallback(() => {
    if (id != null) guardarPreferencia(id, 'pospuesto');
    setEstado((e) => (e === 'ios-viejo' || e === 'no-soportado' ? 'oculto' : 'pospuesto'));
    focoTrasTarjeta();
  }, [id]);

  /** Vuelve a leer el permiso: «Ya los permití» y al volver a la página (`visibilitychange`). */
  const releerPermiso = useCallback((porBoton: boolean) => {
    if (!soportaPush()) return;
    if (Notification.permission === 'denied') { if (porBoton) setSigueBloqueado(true); return; }
    setSigueBloqueado(false);
    if (Notification.permission === 'granted') activarAhora(false);
    else setEstado('listo');
  }, [activarAhora]);

  useEffect(() => {
    if (estado !== 'denegado') return undefined;
    const alVolver = () => { if (document.visibilityState === 'visible') releerPermiso(false); };
    document.addEventListener('visibilitychange', alVolver);
    return () => document.removeEventListener('visibilitychange', alVolver);
  }, [estado, releerPermiso]);

  const desactivarAhora = useCallback(() => {
    if (id == null) return;
    setOcupado(true);
    desactivar(id)
      .then(() => { setEstado('pospuesto'); toastOk('Avisos desactivados en este celular.'); })
      .catch(() => toastError('No pudimos desactivar los avisos. Intente de nuevo.'))
      .finally(() => setOcupado(false));
  }, [id]);

  return {
    estado: estado === 'listo' && !conSenal ? 'sin-senal' : estado,
    desdeLinea,
    sigueBloqueado,
    ocupado,
    activarAhora,
    ahoraNo,
    yaLosPermitio: () => releerPermiso(true),
    desactivarAhora,
  };
}
