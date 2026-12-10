// Épica #14706 — paso 2 de 2: los 10 códigos de respaldo (spec UX §2 V2/P2, `CodigosRespaldo`).
//
// Se muestran UNA sola vez. No se puede seguir sin marcar «Los guardé» (D5): la primaria queda
// deshabilitada con el motivo visible. «Copiar códigos» y «Descargar .txt» son locales (portapapeles
// y un `Blob`), sin red. Los códigos viven solo en el estado de quien monta este componente.

import { useEffect, useId, useRef, useState } from 'react';
import GradientButton from '../flit/GradientButton';
import type { VozMfa } from './VinculacionMfa';

const COPY: Record<VozMfa, { titulo: string; aviso: string; casilla: string; motivo: string; falloCopia: string }> = {
  tu: {
    titulo: 'Guarda tus códigos de respaldo',
    aviso: 'Solo los verás esta vez. Sirven para entrar si pierdes el celular. Cada uno se usa una sola vez.',
    casilla: 'Guardé mis códigos de respaldo en un lugar seguro.',
    motivo: 'Marca la casilla cuando hayas guardado los códigos.',
    falloCopia: 'No se pudo copiar. Selecciona los códigos y cópialos a mano.',
  },
  usted: {
    titulo: 'Guarde sus códigos de respaldo',
    aviso: 'Solo los verá esta vez. Sirven para entrar si pierde el celular. Cada uno se usa una sola vez.',
    casilla: 'Guardé mis códigos de respaldo en un lugar seguro.',
    motivo: 'Marque la casilla cuando haya guardado los códigos.',
    falloCopia: 'No se pudo copiar. Seleccione los códigos y cópielos a mano.',
  },
};

/** Contenido del `.txt`: una línea de cabecera y un código por línea (sin usuario ni fecha). */
export function textoCodigosRespaldo(codigos: readonly string[]): string {
  return ['Códigos de respaldo de FLITO. Cada uno sirve una sola vez.', ...codigos].join('\n') + '\n';
}

export default function CodigosRespaldoMfa({ codigos, voz, variante, textoPrimaria, onTerminar, ocupado = false }: {
  codigos: readonly string[];
  voz: VozMfa;
  variante: 'ingreso' | 'kit';
  /** «Continuar» (ingreso) o «Terminar» (Perfil). */
  textoPrimaria: string;
  onTerminar: () => void;
  ocupado?: boolean;
}) {
  const c = COPY[voz];
  const [guardados, setGuardados] = useState(false);
  const [anuncio, setAnuncio] = useState('');
  const tituloRef = useRef<HTMLHeadingElement>(null);
  const motivoId = useId();
  const casillaId = useId();

  // Foco al título del paso (spec §4: en V2 el foco va al `<h2>`).
  useEffect(() => { tituloRef.current?.focus(); }, []);

  const copiar = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(codigos.join('\n'));
      setAnuncio('Códigos copiados');
    } catch {
      setAnuncio(c.falloCopia);
    }
  };

  const descargar = (): void => {
    const url = URL.createObjectURL(new Blob([textoCodigosRespaldo(codigos)], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'flito-codigos-respaldo.txt';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  const ingreso = variante === 'ingreso';
  return (
    <div className="grid gap-4 text-left">
      <div>
        <p className="m-0 mb-1 text-xs font-semibold text-[color:var(--color-text-tertiary)]">Paso 2 de 2</p>
        <h2 ref={tituloRef} tabIndex={-1} className={ingreso ? 'outline-none' : 'm-0 text-xl font-medium text-[color:var(--color-text-primary)] outline-none'}>
          {c.titulo}
        </h2>
      </div>
      <div className="kit-alerta" data-tono="warn" role="note">
        <img src="/kit/aviso-alerta.svg" alt="" aria-hidden="true" className="kit-alerta__icono" />
        <p className="m-0 text-sm text-[color:var(--color-text-primary)]">{c.aviso}</p>
      </div>
      <ol aria-label="Códigos de respaldo"
        className="m-0 grid list-decimal grid-cols-2 gap-x-7 gap-y-2 rounded-[9px] border border-[color:var(--color-border)] bg-[color:var(--color-surface)] py-3 pl-7 pr-2 text-[0.8125rem] marker:text-xs marker:text-[color:var(--color-text-tertiary)] sm:gap-x-8 sm:pl-9 sm:pr-4 sm:text-[0.9375rem]">
        {codigos.map((codigo) => (
          <li key={codigo}><code className="whitespace-nowrap font-mono text-[color:var(--color-text-primary)] sm:tracking-[0.06em]">{codigo}</code></li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2">
        <GradientButton type="button" variant="secondary" size="sm" onClick={() => void copiar()} className="w-full justify-center sm:w-auto">
          Copiar códigos
        </GradientButton>
        <GradientButton type="button" variant="secondary" size="sm" onClick={descargar} className="w-full justify-center sm:w-auto">
          Descargar .txt
        </GradientButton>
      </div>
      <p aria-live="polite" className="m-0 min-h-[1rem] text-xs text-[color:var(--color-text-tertiary)]">{anuncio}</p>
      <label htmlFor={casillaId}
        className="flex cursor-pointer items-start gap-2.5 rounded-md p-1 text-sm text-[color:var(--color-text-primary)] hover:bg-[var(--kit-hover)]">
        <input id={casillaId} type="checkbox" checked={guardados} onChange={(e) => setGuardados(e.target.checked)}
          className="mt-0.5 h-[18px] w-[18px] shrink-0" />
        <span>{c.casilla}</span>
      </label>
      <div className={ingreso ? 'grid gap-2' : 'flex flex-col gap-2 sm:items-end'}>
        <GradientButton type="button" onClick={onTerminar} disabled={!guardados} ocupado={ocupado}
          aria-describedby={guardados ? undefined : motivoId}
          className={ingreso ? 'ingreso__boton w-full justify-center' : 'w-full justify-center sm:w-auto'}>
          {textoPrimaria}
        </GradientButton>
        {!guardados && <p id={motivoId} className="m-0 text-xs text-[color:var(--color-text-tertiary)]">{c.motivo}</p>}
      </div>
    </div>
  );
}
