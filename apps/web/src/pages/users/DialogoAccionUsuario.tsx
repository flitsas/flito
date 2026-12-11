// FLITO — confirmación de las cuatro acciones de estado de una fila de Usuarios: Desactivar, Activar,
// Dar de baja y Reactivar. Sustituye a los `confirm()` nativos (Épica #14706, UX
// `docs/ux/usuarios-acciones-fila.md` §3.3 y §3.5): el diálogo del navegador no sigue el tema oscuro y
// no decía la diferencia entre suspender y dar de baja.
//
// Patrón: el diálogo de estado de Clientes (`components/clientes/DialogoEstadoRegistro.tsx`) — una
// primaria, Cancelar a su izquierda, foco inicial en Cancelar si la acción saca a la persona del
// sistema, error EN LÍNEA (no en toast) con la primaria habilitada para reintentar, y el diálogo
// bloqueado mientras la petición está en curso para que no se pierda el resultado.
//
// **Esto NO es kit.** Textos y un handler, con un único consumidor: `UsersGestion`.

import { useEffect, useRef, useState, type RefObject } from 'react';
import { api } from '../../lib/api';
import FlitModal from '../../components/flit/FlitModal';
import { claseBoton } from '../../components/flit/GradientButton';
import { formatErrors } from './UserFormShared';
import type { User } from './types';

export type AccionUsuario = 'desactivar' | 'activar' | 'baja' | 'reactivar';

interface Textos {
  titulo: (n: string) => string;
  cuerpo: (n: string) => string;
  boton: string;
  enCurso: string;
  /** Infinitivo para «No se pudo {verbo} a {nombre}.» */
  verbo: string;
  exito: (n: string) => string;
  /** Destructiva: botón `alerta` y foco inicial en Cancelar (un Enter despistado no destruye nada). */
  destructiva: boolean;
}

/** Literales de la tabla §3.3 de la spec UX. */
const TEXTOS: Record<AccionUsuario, Textos> = {
  desactivar: {
    titulo: (n) => `Desactivar a ${n}`,
    cuerpo: (n) => `${n} no podrá iniciar sesión mientras esté inactivo. Conserva su rol, su ámbito y su MFA. Puede activarlo de nuevo desde este mismo menú.`,
    boton: 'Desactivar',
    enCurso: 'Desactivando…',
    verbo: 'desactivar',
    exito: (n) => `${n} quedó inactivo`,
    destructiva: true,
  },
  activar: {
    titulo: (n) => `Activar a ${n}`,
    cuerpo: (n) => `${n} podrá volver a iniciar sesión con su usuario y su contraseña actuales.`,
    boton: 'Activar',
    enCurso: 'Activando…',
    verbo: 'activar',
    exito: (n) => `${n} quedó activo`,
    destructiva: false,
  },
  baja: {
    titulo: (n) => `Dar de baja a ${n}`,
    cuerpo: (n) => `${n} dejará de poder iniciar sesión y saldrá de la vista «En alta». Su historial se conserva. Puede reactivarlo desde la vista «Dados de baja».`,
    boton: 'Dar de baja',
    enCurso: 'Dando de baja…',
    verbo: 'dar de baja',
    exito: (n) => `${n} quedó dado de baja`,
    destructiva: true,
  },
  reactivar: {
    titulo: (n) => `Reactivar a ${n}`,
    cuerpo: (n) => `${n} volverá a la vista «En alta» y podrá iniciar sesión.`,
    boton: 'Reactivar',
    enCurso: 'Reactivando…',
    verbo: 'reactivar',
    exito: (n) => `${n} quedó reactivado`,
    destructiva: false,
  },
};

/** Los mismos endpoints que usaban los `confirm()` de `UsersGestion` (no cambia el contrato). */
function ejecutarAccion(accion: AccionUsuario, id: number): Promise<unknown> {
  switch (accion) {
    case 'desactivar':
    case 'activar':
      return api.patch(`/users/${id}/toggle`);
    case 'baja':
      return api.delete(`/users/${id}`);
    case 'reactivar':
      return api.post(`/users/${id}/reactivar`);
  }
}

/** `{nombre}` de la spec: el nombre, o el usuario si no tiene. */
export const nombreDe = (u: User): string => u.name || u.username;

export default function DialogoAccionUsuario({ accion, user, onHecho, onCerrar, restoreFocusRef }: {
  accion: AccionUsuario;
  user: User;
  /** Éxito: recibe el texto del toast. Quien abre el diálogo lo cierra, recarga y mueve el foco. */
  onHecho: (mensaje: string) => void;
  onCerrar: () => void;
  /** Respaldo del foco si el ⋮ que abrió el diálogo ya no existe al cerrarlo (`useFocusTrap`). */
  restoreFocusRef?: RefObject<HTMLElement | null>;
}) {
  const t = TEXTOS[accion];
  const nombre = nombreDe(user);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const refCancelar = useRef<HTMLButtonElement>(null);
  const refConfirmar = useRef<HTMLButtonElement>(null);
  const vivo = useRef(true);
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);

  // Foco inicial (§3.3): Cancelar en las destructivas, la primaria en Activar / Reactivar. La trampa de
  // `FlitModal` enfoca el contenedor en SU efecto, que corre antes que este (los efectos del hijo van
  // primero), así que este foco es el que queda.
  useEffect(() => {
    (t.destructiva ? refCancelar : refConfirmar).current?.focus();
  }, [t.destructiva]);

  // Mientras la petición corre, la primaria está `disabled` y el foco se cae a `<body>`. Si falla, se
  // devuelve a la primaria, que es el «Reintentar» (sin esto, el teclado empezaría desde el principio).
  useEffect(() => {
    if (error && !enviando) refConfirmar.current?.focus();
  }, [error, enviando]);

  const confirmar = async () => {
    if (enviando) return;
    setEnviando(true);
    setError(null);
    try {
      await ejecutarAccion(accion, user.id);
      if (vivo.current) onHecho(t.exito(nombre));
    } catch (e) {
      // El diálogo sigue abierto: el mensaje formateado (nunca el error crudo) y la primaria otra vez
      // habilitada para reintentar.
      if (vivo.current) setError(formatErrors(e));
    } finally {
      if (vivo.current) setEnviando(false);
    }
  };

  return (
    <FlitModal
      title={t.titulo(nombre)}
      onClose={onCerrar}
      restoreFocusRef={restoreFocusRef}
      cierreBloqueado={enviando}
    >
      <div className="flex flex-col gap-3 text-sm text-[color:var(--color-text-primary)]">
        <p>{t.cuerpo(nombre)}</p>

        {error && (
          <div role="alert" className="flex flex-col gap-1">
            <p className="font-semibold text-[color:var(--kit-rojo-texto)]">
              <span aria-hidden="true">⚠ </span>No se pudo {t.verbo} a {nombre}. Inténtelo de nuevo.
            </p>
            <p className="text-xs text-[color:var(--color-text-secondary)]">{error}</p>
          </div>
        )}

        <div className="mt-1 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            ref={refCancelar}
            onClick={onCerrar}
            disabled={enviando}
            className={claseBoton('secondary')}
            data-variante="secundario"
          >
            Cancelar
          </button>
          <button
            type="button"
            ref={refConfirmar}
            onClick={() => { void confirmar(); }}
            disabled={enviando}
            aria-busy={enviando || undefined}
            className={claseBoton(t.destructiva ? 'alerta' : 'success')}
            data-variante={t.destructiva ? 'alerta' : 'confirmar'}
          >
            {enviando ? t.enCurso : t.boton}
          </button>
        </div>
      </div>
    </FlitModal>
  );
}
