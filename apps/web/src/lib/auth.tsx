import { createContext, useCallback, useContext, useMemo, useRef, useState, useEffect, ReactNode } from 'react';
import {
  api, permisosApi, setToken, clearToken, getToken, completarPurgaCampo, ESPERA_PURGA_AL_ENTRAR_MS, limpiarDatosDeCampo, SESSION_ENDED_EVENT,
} from './api';
import { limpiarAvisos } from './conciliacionAviso';
import { limpiarFiltrosTorre } from './torreFiltrosAlmacen';
import { limpiarConversacionDrFlit } from './drFlitAlmacen';
import { hasFuncion as hasFuncionDe, type UserRole } from './permissions';
import type { RespuestaLogin, RespuestaSesion, TipoEnlace } from '@operaciones/shared-types';

export interface User {
  id: number;
  username: string;
  name: string;
  role: UserRole;
  allowedPages: string[];
  /**
   * HU #13425: códigos de las funciones EFECTIVAS del usuario (mismo resolutor que decide en el
   * servidor), ordenados. Opcional: un `/me` anterior no la trae. La web aún no la consume aquí.
   */
  funciones?: string[];
  transitoCodigo?: string | null;
  /** Nombre de negocio del rol en `permisos_roles` (HU #13255): sirve también a roles del panel. */
  rolNombre?: string | null;
  /**
   * Capacidad de interfaz del canal Cliente (Feature #11912, HU #11914): ¿la compañía de este
   * usuario tiene encendido «SOAT sin trámite»?
   *
   * La calcula el servidor en `GET /auth/me` desde los permisos (HU #13425: función
   * `soat.solicitud.crear` + principal externo + compañía con SOAT sin trámite), nunca por el nombre
   * del rol; sin la función vale `false` sin JOIN. Viaja aquí y no en el sobre de la cola por dos motivos: `/me`
   * resuelve ANTES de que la cola termine —así el botón «Solicitar SOAT» no parpadea de «puedo» a
   * «no puedo»— y es una capacidad del usuario, no una propiedad de una página de resultados. El
   * precedente exacto es `transitoCodigo`, aquí arriba.
   *
   * **No es la frontera de seguridad y no debe tratarse como tal.** Los dos endpoints del canal
   * vuelven a comprobar el flag y responden `403`; esta bandera solo decide qué se pinta. El caso
   * del `/me` viejo —el flag se apaga mientras se llena el formulario— lo resuelve la pantalla
   * leyendo ese 403, no este booleano.
   *
   * `?` y no `| null`: un `/me` anterior a esta HU no la trae, y ausente significa «no».
   */
  puedeSolicitarSoat?: boolean;
  /**
   * HU #12875: el enlace del rol de `/permisos/mios` (la frontera), fusionado por el provider en el
   * `user` del contexto (no viene de `/auth/me`). La consume la Ayuda; no es el nombre del rol.
   */
  tipoEnlace?: TipoEnlace | null;
}

/** ¿Este usuario puede radicar una solicitud del canal Cliente? Por capacidad, nunca por rol. */
export function puedeSolicitarSoat(user: { puedeSolicitarSoat?: boolean } | null | undefined): boolean {
  return user?.puedeSolicitarSoat === true;
}

interface AuthContextType {
  user: User | null;
  loading: boolean;
  /**
   * Funciones efectivas de `GET /api/permisos/mios` (HU #12170).
   * `null` = aún no llegaron → `hasFuncion` es fail-closed (AC1).
   */
  funciones: string[] | null;
  /** Atajo reactivo al helper de `permissions.ts`. */
  hasFuncion: (codigo: string) => boolean;
  /**
   * Enlace del rol (`/permisos/mios`, HU #12875). No es el nombre del rol: la usa la Ayuda para no
   * ofrecer fichas internas a un usuario con enlace. `null` = aún no llegó.
   */
  tipoEnlace: TipoEnlace | null;
  /**
   * `true` si la PRIMERA carga de `/permisos/mios` falló (red/5xx). «No saber no es no tener»: la
   * guarda de ruta muestra un aviso con reintento en vez de «sin acceso» (HU #12872, UX §1).
   */
  permisosError: boolean;
  /**
   * HU #12872 (AC7): vuelve a pedir `/auth/me` y `/permisos/mios` y actualiza la foto de sesión SOLO
   * si cambió algo. Un fallo transitorio CONSERVA la foto anterior (nunca vacía el menú). Una sola
   * petición en vuelo: las llamadas concurrentes reutilizan la misma promesa.
   */
  refrescarSesion: () => Promise<void>;
  /** Alias histórico de `refrescarSesion` (lo usa Roles y permisos tras editar el propio cuadro). */
  refrescarFunciones: () => Promise<void>;
  /**
   * Épica #14706: `POST /auth/login` responde ramificado. Con `estado: 'sesion'` abre la sesión aquí
   * mismo (como antes); con `estado: 'desafio'` devuelve el desafío SIN guardarlo: vive en el estado
   * de `Login.tsx` y se pierde al recargar (nunca en `localStorage`/`sessionStorage`/URL).
   */
  login: (username: string, password: string) => Promise<RespuestaLogin<User>>;
  /**
   * Un paso del desafío (`POST /auth/desafio/<paso>`). NO abre la sesión: quien llama decide cuándo
   * (`aplicarSesion`), porque tras vincular hay que mostrar los códigos de respaldo antes de entrar.
   */
  completarDesafio: <T extends object = RespuestaLogin<User>>(paso: PasoDesafio, cuerpo: Record<string, string>) => Promise<T>;
  /** Abre la sesión con una respuesta `estado: 'sesion'` (token a `localStorage`, usuario y `/mios`). */
  aplicarSesion: (res: RespuestaSesion<User>) => Promise<void>;
  logout: () => void;
}

/** Rutas de los pasos del desafío (`/api/auth/desafio/<paso>`), contrato de la Épica #14706. */
export type PasoDesafio = 'verificar' | 'vincular' | 'vincular/confirmar' | 'correo';

const AuthContext = createContext<AuthContextType | null>(null);

/** Huella estable de lo que decide qué se pinta: si no cambia, el refresco no re-renderiza el árbol. */
function huellaUsuario(u: User): string {
  return JSON.stringify({ ...u, allowedPages: [...(u.allowedPages ?? [])].sort(), funciones: [...(u.funciones ?? [])].sort() });
}

function mismasFunciones(a: readonly string[] | null, b: readonly string[]): boolean {
  if (!a || a.length !== b.length) return false;
  const sa = [...a].sort();
  const sb = [...b].sort();
  return sa.every((c, i) => c === sb[i]);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  // `null` hasta que `/mios` responda: los botones no se pintan permitidos (AC1).
  const [funciones, setFunciones] = useState<string[] | null>(null);
  const [tipoEnlace, setTipoEnlace] = useState<TipoEnlace | null>(null);
  const [permisosError, setPermisosError] = useState(false);
  const enVuelo = useRef<Promise<void> | null>(null);

  const cargarMios = useCallback(async () => {
    try {
      const mios = await permisosApi.mios();
      setFunciones(mios.funciones);
      setTipoEnlace(mios.tipoEnlace ?? null);
      setPermisosError(false);
    } catch {
      // Sin `/mios` no inventamos un conjunto: vacío = «llegó y no puede nada» (fail-closed). Y se
      // marca el error para que la guarda diga «no pudimos comprobar», no «no tienes acceso».
      setFunciones([]);
      setPermisosError(true);
    }
  }, []);

  const refrescarSesion = useCallback((): Promise<void> => {
    if (enVuelo.current) return enVuelo.current;
    if (!localStorage.getItem('token')) return Promise.resolve();
    const p = (async () => {
      const [me, mios] = await Promise.allSettled([api.get<User>('/auth/me'), permisosApi.mios()]);
      // `prev == null` = la sesión se cerró mientras volaba la petición: no se resucita.
      if (me.status === 'fulfilled') {
        setUser((prev) => (prev == null || huellaUsuario(prev) === huellaUsuario(me.value) ? prev : me.value));
      }
      if (mios.status === 'fulfilled') {
        const nuevas = mios.value.funciones;
        setFunciones((prev) => (mismasFunciones(prev, nuevas) ? prev : nuevas));
        setTipoEnlace(mios.value.tipoEnlace ?? null);
        setPermisosError(false);
      }
      // Fallo de red/5xx: se CONSERVA la foto anterior. El 401 lo resuelve `SESSION_ENDED_EVENT`.
    })().finally(() => { enVuelo.current = null; });
    enVuelo.current = p;
    return p;
  }, []);

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) {
      // Cuarto camino, y el que no hace ninguna petición: la pestaña arranca ya sin token. Barre
      // igual, porque `localStorage` se comparte entre pestañas y `sessionStorage` no: cerrar sesión
      // en OTRA pestaña se lleva el token de esta —es el mismo— pero no sus avisos, y nadie escucha
      // el evento `storage`. Sin token no hay sesión cuyo aviso convenga preservar.
      limpiarAvisos(); limpiarFiltrosTorre();
      limpiarConversacionDrFlit();
      // N3 y N7 (Épica #15021): el borrado de los datos de campo que un cierre de sesión dejó a medias (falló el import o la
      // BD) se termina aquí, sin esperarlo. Borra solo lo creado hasta ese cierre: la cola que un 401 posterior conservó
      // queda. Con una sesión abierta no se hace (el arranque con token no llega aquí, y la purga no borra si ya hay
      // token); también se termina al arrancar con un token que ya no sirve y al iniciar sesión (`aplicarSesion`).
      void completarPurgaCampo();
      setFunciones(null);
      setTipoEnlace(null);
      setLoading(false);
      return;
    }
    api.get<User>('/auth/me')
      .then(async (u) => {
        setUser(u);
        await cargarMios();
      })
      // El mismo barrido que hacen `logout` y `SESSION_ENDED`, y por el mismo motivo: aquí se
      // arranca con un token que ya no sirve, y la sesión anterior no llegó a cerrarse por ninguno de
      // esos dos caminos —el 401 emite el evento, pero un 502 del proxy o la API caída no—. Sin esto,
      // los avisos de conciliación (importes y saldos de bolsa) se quedan en la pestaña.
      .catch(() => {
        clearToken(); limpiarAvisos(); limpiarFiltrosTorre(); limpiarConversacionDrFlit(); setFunciones(null);
        // N7: arrancar con un token que ya no sirve es arrancar sin sesión: se termina la purga pendiente, como sin token.
        void completarPurgaCampo();
      })
      .finally(() => setLoading(false));
  }, [cargarMios]);

  // F-2: fin de sesión emitido por api.ts (401) → logout SPA. Al poner user=null,
  // ProtectedRoute redirige a /login sin recargar la página. El motivo y la ruta
  // previa quedan en sessionStorage para que Login los muestre/restaure.
  //
  // Y por eso mismo hay que BARRER lo que dejó la sesión anterior: como no se recarga, el
  // `sessionStorage` de la pestaña sobrevive intacto al cambio de usuario. `limpiarAvisos()` quita
  // los avisos de conciliación —importes y saldos de bolsa— tanto aquí como en `logout`: una sesión
  // que expira sola deja exactamente el mismo rastro que una que se cierra a mano.
  useEffect(() => {
    const onSessionEnded = () => {
      clearToken();
      limpiarAvisos(); limpiarFiltrosTorre();
      limpiarConversacionDrFlit();
      setUser(null);
      setFunciones(null);
      setTipoEnlace(null);
      setPermisosError(false);
    };
    window.addEventListener(SESSION_ENDED_EVENT, onSessionEnded);
    return () => window.removeEventListener(SESSION_ENDED_EVENT, onSessionEnded);
  }, []);

  const aplicarSesion = useCallback(async (res: RespuestaSesion<User>) => {
    // N7: lo que un cierre de sesión dejó sin borrar se borra ANTES de poner el token, así no alcanza nada de esta sesión.
    // La espera tiene tope y nunca falla: si vence o falla, se entra igual, la marca queda y la purga tardía ya no borra.
    await completarPurgaCampo(ESPERA_PURGA_AL_ENTRAR_MS);
    setToken(res.token);
    setUser(res.user);
    // Fail-closed hasta que llegue `/mios`: no reutilizar funciones de otra sesión.
    setFunciones(null);
    await cargarMios();
  }, [cargarMios]);

  const login = async (username: string, password: string): Promise<RespuestaLogin<User>> => {
    const res = await api.post<RespuestaLogin<User>>('/auth/login', { username, password });
    if (res.estado !== 'desafio') await aplicarSesion(res);
    return res;
  };

  const completarDesafio = useCallback(
    <T extends object = RespuestaLogin<User>>(paso: PasoDesafio, cuerpo: Record<string, string>) =>
      api.post<T>(`/auth/desafio/${paso}`, cuerpo),
    [],
  );

  const logout = () => {
    // Épica #15021 (F8, X5): baja del push de este celular con el token tomado ANTES de borrarlo. Perezosa y
    // best-effort: nunca bloquea la salida. Solo aquí, en el cierre explícito; un 401 no da de baja.
    const token = getToken();
    void import('./push').then((m) => m.darDeBajaAlSalir(token)).catch(() => {});
    clearToken();
    // Cierre explícito: la ruta guardada, la cola y los conflictos del mensajero (con sus firmas) se borran (PT6).
    limpiarDatosDeCampo(true);
    limpiarAvisos(); limpiarFiltrosTorre();
    limpiarConversacionDrFlit();
    setUser(null);
    setFunciones(null);
    setTipoEnlace(null);
    setPermisosError(false);
  };

  const hasFuncion = useCallback(
    (codigo: string) => hasFuncionDe(funciones, codigo),
    [funciones],
  );

  // El `user` del contexto lleva `tipoEnlace` (de `/mios`) para que Ayuda y menú no miren el rol.
  const userCtx = useMemo(() => (user ? { ...user, tipoEnlace } : null), [user, tipoEnlace]);

  return (
    <AuthContext.Provider value={{
      user: userCtx, loading, funciones, tipoEnlace, permisosError, hasFuncion,
      refrescarSesion, refrescarFunciones: refrescarSesion, login, completarDesafio, aplicarSesion, logout,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
