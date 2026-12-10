// Épica #14706 — los pasos del ingreso DESPUÉS de la contraseña (spec `docs/ux/14706-mfa-authenticator.md`
// §1-2): código de la app / de respaldo (L2/L3), bloqueo (L4), vincular (V1), códigos de respaldo (V2)
// y «Registra tu correo» (L5). Voz «tú», dentro de la tarjeta `ingreso__tarjeta` de `Login.tsx`.
//
// `Login.tsx` lo carga con `lazy()`: solo lo descarga quien tiene un desafío pendiente, así que nada
// de esto pesa en el chunk de /login (`check:bundle`). El desafío lo guarda `Login.tsx` en su estado
// y llega por props: nunca va a `localStorage`, `sessionStorage`, la URL ni la consola, y recargar la
// página vuelve a usuario y contraseña. Un 401 de `/auth/desafio/*` no cierra ninguna sesión
// (excepción de `lib/api.ts`): aquí se lee como «código inválido» o «desafío vencido».

import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { CodigosRespaldoMfa as Codigos, RespuestaDesafio, RespuestaLogin, RespuestaSesion, VinculacionMfa as DatosVinculacion } from '@operaciones/shared-types';
import { useAuth, type User } from '../../lib/auth';
import { ApiError, consumeRedirectPath } from '../../lib/api';
import { toastOk } from '../../components/flit/ToastFlito';
import type { ResultadoPaso } from '../../components/mfa/CampoCodigoMfa';
import VinculacionMfa from '../../components/mfa/VinculacionMfa';
import CodigosRespaldoMfa from '../../components/mfa/CodigosRespaldoMfa';
import PasoCodigoMfa from './PasoCodigoMfa';
import PasoCorreo from './PasoCorreo';

type Paso =
  | { tipo: 'codigo' }
  | { tipo: 'vincular' }
  | { tipo: 'respaldos'; codigos: string[]; siguiente: RespuestaLogin<User> }
  | { tipo: 'correo' }
  | { tipo: 'bloqueado'; mensaje: string };

const BLOQUEO_GENERICO = 'Demasiados intentos. Espera unos minutos e intenta de nuevo.';
const RED: Record<'verificar' | 'confirmar' | 'correo', string> = {
  verificar: 'No pudimos verificar el código. Revisa tu conexión e intenta de nuevo.',
  confirmar: 'No pudimos confirmar el código. Revisa tu conexión e intenta de nuevo.',
  correo: 'No pudimos guardar tu correo. Intenta de nuevo en un momento.',
};
const CORREO_DUPLICADO = 'Ese correo ya está registrado en otra cuenta. Usa otro o pide ayuda a tu administrador.';
const NO_DISPONIBLE = 'La verificación en dos pasos no está disponible en este momento. Pide ayuda a tu administrador.';
/** 401 del desafío vencido o ya usado («El inicio de sesión venció…»), distinto de «Código incorrecto o vencido.». */
const DESAFIO_VENCIDO = /inicio de sesi[oó]n venci[oó]|desaf[ií]o/i;

const vencido = (d: RespuestaDesafio): boolean => Date.parse(d.expiraEn) <= Date.now();

/** El paso que toca según el primer pendiente; `null` = ninguno reconocible (se vuelve a L1). */
function pasoDe(d: RespuestaDesafio): Paso | null {
  const siguiente = d.pendiente[0];
  if (siguiente === 'mfa') return { tipo: 'codigo' };
  if (siguiente === 'mfa_vincular') return { tipo: 'vincular' };
  if (siguiente === 'correo') return { tipo: 'correo' };
  return null;
}

export default function DesafioIngreso({ desafio, onDesafio, onVolver }: {
  /** El desafío vigente (estado de `Login.tsx`). */
  desafio: RespuestaDesafio;
  /** Un paso devolvió un desafío nuevo con lo que falta: `Login.tsx` lo reemplaza en su estado. */
  onDesafio: (d: RespuestaDesafio) => void;
  /** Descarta el desafío y vuelve a usuario y contraseña; `true` = con el aviso de tiempo vencido. */
  onVolver: (porVencimiento?: boolean) => void;
}) {
  const { completarDesafio, aplicarSesion } = useAuth();
  const navigate = useNavigate();
  const [paso, setPaso] = useState<Paso | null>(() => pasoDe(desafio));
  const [entrando, setEntrando] = useState(false);
  const bloqueoRef = useRef<HTMLDivElement>(null);

  useEffect(() => { if (paso === null) onVolver(true); }, [paso, onVolver]);
  useEffect(() => { if (paso?.tipo === 'bloqueado') bloqueoRef.current?.focus(); }, [paso?.tipo]);

  const entrar = async (res: RespuestaSesion<User>): Promise<void> => {
    await aplicarSesion(res);
    const restantes = res.avisoMfa?.codigosRespaldoRestantes;
    if (typeof restantes === 'number') toastOk(`Entraste con un código de respaldo. Te quedan ${restantes}.`, { duracionMs: 8_000 });
    navigate(consumeRedirectPath());
  };

  /** Lleva la respuesta del servidor al paso que toca: la sesión o el primer pendiente. */
  const avanzar = async (res: RespuestaLogin<User>): Promise<void> => {
    if (res.estado !== 'desafio') return entrar(res);
    onDesafio(res);
    setPaso(pasoDe(res));
  };

  /**
   * Traduce el fallo de un paso. 429 = bloqueo (L4); 401 con el desafío vencido o rechazado = vuelta
   * a L1 con aviso; 401/400 con el desafío vigente = código o dato inválido; 409 = el paso ya no está
   * pendiente (se empieza de nuevo); lo demás, red/5xx con el copy del paso (conserva el valor).
   * `null` = ya se cambió de paso.
   */
  const fallaDePaso = (err: unknown, red: string): ResultadoPaso => {
    const status = err instanceof ApiError ? err.status : 0;
    const mensaje = err instanceof ApiError ? err.message : '';
    if (status === 429) {
      setPaso({ tipo: 'bloqueado', mensaje: mensaje || BLOQUEO_GENERICO });
      return null;
    }
    if ((status === 401 && (vencido(desafio) || DESAFIO_VENCIDO.test(mensaje))) || status === 409) {
      onVolver(true);
      return null;
    }
    if (status === 401 || status === 400) return { tipo: 'invalido' };
    // 503 = `MFA_ENC_KEY` sin configurar en el ambiente: copy propio, nunca el texto del API.
    if (status === 503) return { tipo: 'mensaje', mensaje: NO_DISPONIBLE, conservar: true };
    return { tipo: 'mensaje', mensaje: red, conservar: true };
  };

  const verificarCodigo = async (codigo: string): Promise<ResultadoPaso> => {
    try {
      await avanzar(await completarDesafio('verificar', { desafio: desafio.desafio, codigo }));
      return null;
    } catch (err) { return fallaDePaso(err, RED.verificar); }
  };

  const cargarVinculacion = async (): Promise<DatosVinculacion> => {
    try {
      return await completarDesafio<DatosVinculacion>('vincular', { desafio: desafio.desafio });
    } catch (err) {
      // 429 / desafío vencido cambian de paso; lo demás deja «Reintentar» en el componente.
      fallaDePaso(err, '');
      throw err;
    }
  };

  const confirmarVinculacion = async (codigo: string): Promise<ResultadoPaso> => {
    try {
      const { codigosRespaldo, ...siguiente } = await completarDesafio<RespuestaLogin<User> & Codigos>(
        'vincular/confirmar', { desafio: desafio.desafio, codigo },
      );
      // La verificación ya quedó activa: primero los respaldos (V2) y solo después la sesión.
      setPaso({ tipo: 'respaldos', codigos: codigosRespaldo, siguiente: siguiente as RespuestaLogin<User> });
      return null;
    } catch (err) { return fallaDePaso(err, RED.confirmar); }
  };

  const terminarRespaldos = async (siguiente: RespuestaLogin<User>): Promise<void> => {
    setEntrando(true);
    try { await avanzar(siguiente); } finally { setEntrando(false); }
  };

  const enviarCorreo = async (email: string): Promise<ResultadoPaso> => {
    try {
      await avanzar(await completarDesafio('correo', { desafio: desafio.desafio, email }));
      return null;
    } catch (err) {
      // En este paso el 409 es el correo de otra cuenta (ADR-0059 D8), con su copy.
      if (err instanceof ApiError && err.status === 409) return { tipo: 'mensaje', mensaje: CORREO_DUPLICADO, conservar: true };
      return fallaDePaso(err, RED.correo);
    }
  };

  if (!paso) return null;
  switch (paso.tipo) {
    case 'codigo':
      return <PasoCodigoMfa enviar={verificarCodigo} onVolver={() => onVolver()} />;
    case 'correo':
      return <PasoCorreo enviar={enviarCorreo} onCerrarSesion={() => onVolver()} />;
    case 'vincular':
      return (
        <VinculacionMfa
          voz="tu"
          variante="ingreso"
          cargar={cargarVinculacion}
          confirmar={confirmarVinculacion}
          salida={<button type="button" className="btn ghost" onClick={() => onVolver()}>Cerrar sesión</button>}
        />
      );
    case 'respaldos':
      return (
        <CodigosRespaldoMfa
          codigos={paso.codigos}
          voz="tu"
          variante="ingreso"
          textoPrimaria="Continuar"
          ocupado={entrando}
          onTerminar={() => void terminarRespaldos(paso.siguiente)}
        />
      );
    case 'bloqueado':
      return (
        <>
          <h2>Verificación en dos pasos</h2>
          <div ref={bloqueoRef} tabIndex={-1} role="alert" className="kit-alerta outline-none" data-tono="danger">
            <img src="/kit/aviso-error.svg" alt="" aria-hidden="true" className="kit-alerta__icono" />
            <p className="m-0 text-sm">{paso.mensaje}</p>
          </div>
          <button type="button" className="btn secondary ingreso__boton" data-variante="secundario" onClick={() => onVolver()}>
            <span>Volver al inicio de sesión</span>
          </button>
        </>
      );
  }
}
