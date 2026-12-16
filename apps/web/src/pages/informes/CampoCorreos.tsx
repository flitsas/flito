// Épica #14911 (ADR-0061, PR c2) — Campo de correos en chips de «Enviar al cliente» y del panel de programaciones
// (UX `docs/ux/epica-14911-informes.md` §17.4; maqueta aprobada `piezas.tsx`). Pieza nueva de `pages/informes/`, no del
// kit: se revisa una lista prellenada y hay que ver CUÁL correo está mal, así que el inválido se queda como chip en
// tono de error (con icono y texto oculto, nunca solo color).
//
// Ley 1581 (AGENTS §14): los correos viven solo en el estado del formulario; nada se loguea ni va a la URL.
import { useRef, useState, type ReactNode } from 'react';
import { CORREO_INFORME_MAX, DESTINATARIOS_INFORME_MAX } from '@operaciones/shared-types';
import { Icono } from '../../components/flit/kit/Icono';

const RE_CORREO = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*\.[a-z]{2,}$/i;
export const correoValido = (c: string): boolean => c.length <= CORREO_INFORME_MAX && RE_CORREO.test(c);
/** Lo que separa correos al escribir o pegar: Enter, coma, punto y coma, espacio o salto de línea. */
const partir = (t: string) => t.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);

/** Para/CC listos para el API: válidos, sin pasarse del tope y sin un correo en los dos. */
export function correosListos(para: string[], cc: string[]): boolean {
  return [...para, ...cc].every(correoValido) && para.length <= DESTINATARIOS_INFORME_MAX && cc.length <= DESTINATARIOS_INFORME_MAX
    && !cc.some((x) => para.includes(x));
}

/** Para + CC sin repetidos. */
export const totalDestinatarios = (para: string[], cc: string[]): number => para.length + cc.filter((x) => !para.includes(x)).length;

/**
 * Para / CC como chips. Error en línea, contador «n / 10» y anuncio `aria-live` de cada cambio. `error` (del padre:
 * obligatorio vacío o 400 del API) gana sobre la validación propia.
 */
export function CampoCorreos({ id, label, valor, onCambio, max = DESTINATARIOS_INFORME_MAX, error, ayuda, otros = [], otrosNombre, disabled }: {
  id: string; label: string; valor: string[]; onCambio: (v: string[]) => void; max?: number; error?: string | null;
  ayuda?: string; otros?: string[]; otrosNombre?: string; disabled?: boolean;
}) {
  const [texto, setTexto] = useState('');
  const [anuncio, setAnuncio] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const caja = useRef<HTMLDivElement>(null);
  const nombre = label.replace(/\s*\(opcional\)$/, '');

  const agregar = (crudo: string) => {
    const nuevos = partir(crudo);
    setTexto('');
    if (!nuevos.length) return;
    const lista = [...valor];
    const repetidos: string[] = [];
    for (const c of nuevos) {
      if (lista.includes(c)) repetidos.push(c);
      else lista.push(c);
    }
    const agregados = nuevos.filter((c) => !repetidos.includes(c));
    if (agregados.length) onCambio(lista);
    setAnuncio(repetidos.length && !agregados.length
      ? `${repetidos[0]} ya estaba en ${nombre}.`
      : `${agregados.length === 1 ? `${agregados[0]} agregado` : `${agregados.length} correos agregados`} a ${nombre}. ${lista.length} de ${max}.`);
  };
  const quitar = (c: string) => {
    onCambio(valor.filter((x) => x !== c));
    setAnuncio(`${c} quitado de ${nombre}. ${valor.length - 1} de ${max}.`);
    input.current?.focus();
  };

  const invalido = valor.find((c) => !correoValido(c));
  const cruzado = otrosNombre ? valor.find((c) => otros.includes(c)) : undefined;
  const propio = invalido ? `«${invalido}» no es un correo válido. Corríjalo o quítelo.`
    : valor.length > max ? `Máximo ${max} correos en ${nombre}. Quite ${valor.length - max}.`
      : cruzado ? `«${cruzado}» ya está en ${otrosNombre}. Un correo va solo en Para o en CC.` : null;
  const mensaje = error ?? propio;

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-[0.8125rem] font-semibold text-[color:var(--color-text-primary)]">{label}</label>
      {/* El clic en el hueco de la caja lleva al input (el teclado ya llega por el label y por Tab). */}
      <div ref={caja} onClick={(e) => { if (e.target === caja.current) input.current?.focus(); }}
        className={`flex min-h-[44px] flex-wrap items-center gap-1.5 rounded-[9px] border bg-[var(--color-surface-elevated)] px-2 py-1.5 transition-[box-shadow,border-color] focus-within:border-[color:var(--kit-azul)] focus-within:shadow-[var(--kit-sombra)] hover:border-[color:var(--kit-azul)] ${mensaje ? 'border-[color:var(--flit-danger-ink)]' : 'border-[color:var(--color-border-control)]'} ${disabled ? 'pointer-events-none opacity-60' : 'cursor-text'}`}>
        {valor.length > 0 && (
          <ul className="contents" aria-label={`Correos en ${nombre}`}>
            {valor.map((c) => {
              const malo = !correoValido(c);
              return (
                <li key={c} data-chip-correo className={`inline-flex min-w-0 max-w-full items-center gap-1 rounded-full border py-0.5 pl-2.5 pr-0.5 text-[0.8125rem] ${malo
                  ? 'border-[color:var(--flit-danger-ink)] text-[color:var(--flit-danger-ink)]'
                  : 'border-[color:var(--color-border)] bg-[var(--color-surface-sunken)] text-[color:var(--color-text-primary)]'}`}>
                  {malo && <Icono nombre="exclamacion" size={14} />}
                  <span className="min-w-0 break-all">{c}</span>
                  {malo && <span className="sr-only">(no es un correo válido)</span>}
                  <button type="button" disabled={disabled} aria-label={`Quitar ${c} de ${nombre}`}
                    onKeyDown={(e) => { if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); quitar(c); } }}
                    onClick={() => quitar(c)}
                    className="flit-focus grid h-6 w-6 shrink-0 place-items-center rounded-full text-[color:var(--color-text-secondary)] transition-colors hover:bg-[var(--kit-hover)] hover:text-[color:var(--color-text-primary)]">
                    <Icono nombre="cerrar" size={12} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <input ref={input} id={id} type="email" inputMode="email" autoComplete="off" disabled={disabled} value={texto}
          placeholder={valor.length ? '' : 'nombre@empresa.com'}
          aria-invalid={!!mensaje || undefined} aria-describedby={`${id}-ayuda${mensaje ? ` ${id}-error` : ''}`}
          onChange={(e) => (/[\s,;]/.test(e.target.value) ? agregar(e.target.value) : setTexto(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); agregar(texto); }
            if (e.key === 'Backspace' && !texto && valor.length) {
              e.preventDefault();
              caja.current?.querySelectorAll<HTMLButtonElement>('[data-chip-correo] button')[valor.length - 1]?.focus();
            }
          }}
          onBlur={() => agregar(texto)}
          className="h-8 min-w-[10rem] flex-1 !border-0 !bg-transparent px-1 text-sm !shadow-none !outline-none text-[color:var(--color-text-primary)] placeholder:text-[color:var(--color-text-secondary)]" />
      </div>
      <p id={`${id}-ayuda`} className="m-0 flex flex-wrap justify-between gap-2 text-xs text-[color:var(--color-text-secondary)]">
        <span>{ayuda ?? 'Escriba un correo y pulse Enter o coma.'}</span>
        <span className="tabular-nums">{valor.length} / {max}</span>
      </p>
      {mensaje && <p id={`${id}-error`} role="alert" className="m-0 text-xs font-medium text-[color:var(--flit-danger-ink)]">{mensaje}</p>}
      <span className="sr-only" aria-live="polite">{anuncio}</span>
    </div>
  );
}

/** Contador «n / máx.» + ayuda, debajo de un campo de texto. */
export function AyudaConContador({ id, texto, n, max }: { id: string; texto: ReactNode; n: number; max: number }) {
  return (
    <p id={id} className="m-0 flex flex-wrap justify-between gap-2 text-xs text-[color:var(--color-text-secondary)]">
      <span className="min-w-0">{texto}</span>
      <span className="tabular-nums" aria-live="polite">{n.toLocaleString('es-CO')} / {max.toLocaleString('es-CO')}</span>
    </p>
  );
}
