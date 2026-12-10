// Tema propio de la torre pública (RN-5, diseño §8): oscuro por defecto, clave `flito-torre-cliente-tema`.
// No escribe `flit-tema`: quien tenga sesión en el mismo navegador conserva su preferencia. Al desmontar devuelve
// `data-theme` al valor que tenía <html> antes de entrar.
import { useEffect, useState } from 'react';

export const CLAVE_TEMA_TORRE_CLIENTE = 'flito-torre-cliente-tema';
export type TemaTorreCliente = 'dark' | 'light';

function leerTema(): TemaTorreCliente {
  try {
    return window.localStorage.getItem(CLAVE_TEMA_TORRE_CLIENTE) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function useTemaTorreCliente(): [TemaTorreCliente, () => void] {
  const [tema, setTema] = useState<TemaTorreCliente>(leerTema);

  // Guarda el tema previo una sola vez y lo restaura al salir de la página.
  useEffect(() => {
    const raiz = document.documentElement;
    const previo = raiz.getAttribute('data-theme');
    return () => {
      if (previo === null) raiz.removeAttribute('data-theme');
      else raiz.setAttribute('data-theme', previo);
    };
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', tema);
  }, [tema]);

  const alternar = () => {
    setTema((t) => {
      const siguiente: TemaTorreCliente = t === 'dark' ? 'light' : 'dark';
      try { window.localStorage.setItem(CLAVE_TEMA_TORRE_CLIENTE, siguiente); } catch { /* modo privado: solo en memoria */ }
      return siguiente;
    });
  };
  return [tema, alternar];
}

/** Interruptor del kit (`tema-kit`): `aria-pressed` = oscuro activo; foco visible del kit. */
export function BotonTemaTorreCliente({ tema, alternar }: { tema: TemaTorreCliente; alternar: () => void }) {
  const oscuro = tema === 'dark';
  return (
    <button type="button" className="tema-kit cursor-pointer transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-action)]"
      aria-pressed={oscuro} aria-label="Tema oscuro" title={oscuro ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'} onClick={alternar} />
  );
}
