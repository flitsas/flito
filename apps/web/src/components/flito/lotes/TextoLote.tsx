// FLITO — Lote «entregado» para FLIT 2 (Épica #14782, ADR-0057): el texto copiable del lote.
//
// Un `<textarea>` de solo lectura (con su `<label>`) y «Copiar para FLIT 2», la única primaria de la pantalla. Al
// copiar, un toast cerrable «N líneas copiadas»; si el portapapeles falla (permiso o contexto no seguro), se selecciona
// el texto para copiarlo a mano y se avisa en el toast. El texto no lleva PII: solo el ID de FLIT 2 y el radicado.
import { useId, useRef } from 'react';
import GradientButton from '../../flit/GradientButton';
import { toastError, toastOk } from '../../flit/ToastFlito';

export default function TextoLote({ codigo, texto, lineas }: { codigo: string; texto: string; lineas: number }) {
  const id = useId();
  const area = useRef<HTMLTextAreaElement>(null);
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(texto);
      toastOk(`${lineas} ${lineas === 1 ? 'línea copiada' : 'líneas copiadas'}`, { id: 'lote-copiado' });
    } catch {
      area.current?.focus(); area.current?.select();
      toastError('No se pudo copiar solo. El texto quedó seleccionado: cópialo con Ctrl+C.', undefined, { id: 'lote-copiado' });
    }
  };
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-sm font-semibold text-[color:var(--color-text-primary)]">Texto para pegar en FLIT 2</label>
      <textarea ref={area} id={id} readOnly value={texto} rows={Math.min(10, Math.max(4, lineas + 1))} spellCheck={false}
        aria-describedby={`${id}-nota`}
        // `textarea.control` del kit fija la fuente y el tamaño: el monoespaciado va en línea para que gane.
        style={{ fontFamily: 'var(--font-mono)', fontSize: '0.8125rem', lineHeight: 1.5 }}
        className="control block w-full resize-y" data-testid="texto-lote" />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p id={`${id}-nota`} className="m-0 text-xs text-[color:var(--color-text-secondary)]">
          Solo el ID de FLIT 2 y el radicado. Sin cédulas, nombres ni placas.
        </p>
        <GradientButton onClick={() => void copiar()} aria-label={`Copiar para FLIT 2 el lote ${codigo}`}>Copiar para FLIT 2</GradientButton>
      </div>
    </div>
  );
}
