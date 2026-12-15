// FLITO — Tarifas · los precios de logística del cliente: «Entrega a cliente» y «Entrega a FLIT» (HU #14107) y
// «Entrega de FLIT a cliente» (Épica #15021 · B3U-a; diseño `docs/ux/logistica-tramos-en-flit-15021.md` §10.4).
// Un panel por precio en rejilla (una columna en móvil, dos en tableta, tres a partir de `xl`) con valor,
// desde/quién y las mismas acciones que una fila de trámite. La edición en sitio y el guardado viven en
// `MatrizTarifas`; aquí solo se pinta.

import { useId, type KeyboardEvent, type RefObject } from 'react';
import type { ConceptoTarifa } from '@operaciones/shared-types';
import { etiquetaLlave, nombreUsuario, pesosTarifa, frasePrecioDesde, validarValorTarifa, type FilaVistaTarifa } from '../../lib/tarifas';
import StatusChip from '../../components/flit/StatusChip';
import {
  flitInp, flitBtnPrimary, flitBtnSecondary, flitBtnSecondarySm,
} from '../../components/flit/flitPageKit';

export const SIN_CONFIGURAR = 'Sin configurar';
const AVISO_FALTA = 'Sin este precio no se puede registrar un viaje con este destino.';
const AVISO_FALTA_FLIT = 'Sin este precio no se puede registrar un viaje a FLIT.';
const NOTA_FLIT = 'Se cobra solo cuando la LT pasa por FLIT.';
const NOTA_FLIT_CLIENTE = 'Se cobra cuando un mensajero lleva al cliente lo que esperaba en FLIT.';
// B3U-a / Épica #15021: la salida FLIT→cliente es desde En FLIT (Programar entrega, etc.). Sin esta tarifa el tramo
// no queda cobrado; el aviso apunta a esa etapa, no al antiguo «Enviar a cliente» de Recogido sin viaje.
const AVISO_FALTA_FLIT_CLIENTE = 'Mientras falte, Programar entrega y otras salidas desde En FLIT no cobran este tramo para esta compañía.';

/** La nota bajo el título y el aviso de falta de cada precio. «Entrega a cliente» no lleva nota. */
function textosDe(concepto: ConceptoTarifa): { nota: string | null; avisoFalta: string } {
  if (concepto === 'logistica_flit') return { nota: NOTA_FLIT, avisoFalta: AVISO_FALTA_FLIT };
  if (concepto === 'logistica_flit_cliente') return { nota: NOTA_FLIT_CLIENTE, avisoFalta: AVISO_FALTA_FLIT_CLIENTE };
  return { nota: null, avisoFalta: AVISO_FALTA };
}

export interface Edicion {
  clave: string;
  texto: string;
  /** Mensaje de validación o del 400 del servidor; se pinta bajo el campo. */
  error: string | null;
  fallo: string | null;
  /** Solo se enseña el error de validación tras intentar guardar o perder el foco. */
  tocado: boolean;
  guardando: boolean;
}

export interface PanelProps {
  fila: FilaVistaTarifa;
  sujeto: string;
  editar: boolean;
  verHistorial: boolean;
  enEdicion: Edicion | null;
  validacion: string | null;
  bloqueado: boolean;
  inputRef: RefObject<HTMLInputElement>;
  registrarBoton: (el: HTMLButtonElement | null) => void;
  registrarCabecera: (el: HTMLElement | null) => void;
  onTexto: (t: string) => void;
  onTocado: () => void;
  onGuardar: () => void;
  onCancelar: () => void;
  onAbrir: () => void;
  onHistorial: () => void;
  onDejarDeCobrar: () => void;
}

export function GrupoLogistica({ gestionaFlito, paneles }: { gestionaFlito: boolean; paneles: PanelProps[] }) {
  return (
    <div className="mt-5">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h3 className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--color-text-tertiary)' }}>Logística</h3>
        <StatusChip tone={gestionaFlito ? 'active' : 'neutral'}>
          {gestionaFlito ? 'Gestiona FLITO' : 'Autogestiona el cliente'}
        </StatusChip>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {paneles.map((p) => <PanelPrecio key={p.fila.concepto} {...p} />)}
      </div>
    </div>
  );
}

function PanelPrecio(p: PanelProps) {
  const { fila, sujeto, enEdicion, validacion } = p;
  const idBase = useId();
  const idMensaje = `${idBase}-msg`;
  const idTitulo = `${idBase}-titulo`;
  const etiqueta = etiquetaLlave(fila);
  const { nota, avisoFalta } = textosDe(fila.concepto);
  const tieneValor = fila.valor !== null;
  const guardable = !!enEdicion && !enEdicion.guardando && validarValorTarifa(enEdicion.texto, fila.valor).ok;
  const mensaje = enEdicion?.fallo ?? validacion;

  const teclas = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); if (guardable) p.onGuardar(); else p.onTocado(); }
    if (e.key === 'Escape') { e.preventDefault(); p.onCancelar(); }
  };

  return (
    <section
      aria-labelledby={idTitulo}
      ref={p.registrarCabecera}
      tabIndex={-1}
      data-vigencia={fila.vigenciaId ?? undefined}
      className="flit-focus flex min-w-0 flex-col gap-3 rounded-[9px] border p-4"
      style={{ borderColor: 'var(--color-border)', background: 'var(--color-surface-elevated)' }}
    >
      <h4 id={idTitulo} className="text-sm font-medium" style={{ color: 'var(--color-text-primary)' }}>{etiqueta}</h4>
      {nota && (
        <p className="-mt-2 text-xs" style={{ color: 'var(--color-text-secondary)' }}>{nota}</p>
      )}

      {enEdicion ? (
        <div className="flex flex-col gap-1">
          <label htmlFor={`${idBase}-valor`} className="sr-only">Valor de {sujeto}</label>
          <div className="flex items-center gap-1">
            <span aria-hidden="true">$</span>
            <input
              id={`${idBase}-valor`}
              ref={p.inputRef}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              className={`${flitInp} w-full sm:w-40`}
              value={enEdicion.texto}
              aria-invalid={mensaje ? true : undefined}
              aria-describedby={mensaje ? idMensaje : undefined}
              disabled={enEdicion.guardando}
              onChange={(e) => p.onTexto(e.target.value)}
              onBlur={p.onTocado}
              onKeyDown={teclas}
            />
          </div>
          {tieneValor && (
            <span className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>Antes: {pesosTarifa(fila.valor as number)}</span>
          )}
          {mensaje && (
            <p id={idMensaje} role="alert" className="text-xs font-semibold" style={{ color: 'var(--kit-rojo-texto)' }}>{mensaje}</p>
          )}
        </div>
      ) : tieneValor ? (
        <div>
          <p className="text-xl font-semibold tabular-nums" style={{ color: 'var(--color-text-primary)' }}>{pesosTarifa(fila.valor as number)}</p>
          <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
            {frasePrecioDesde(fila.vigenteDesde)} · {nombreUsuario(fila.fijadoPor)}
          </p>
        </div>
      ) : (
        <div className="space-y-1">
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold" style={{ color: 'var(--kit-naranja-texto)' }}>
            {SIN_CONFIGURAR}
            <StatusChip tone="warning">Falta</StatusChip>
          </p>
          <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>{avisoFalta}</p>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {enEdicion ? (
          <>
            <button type="button" className={flitBtnPrimary} disabled={!guardable}
              aria-label={`Guardar · ${sujeto}`} onClick={p.onGuardar}>
              {enEdicion.guardando ? 'Guardando…' : 'Guardar'}
            </button>
            <button type="button" className={flitBtnSecondary} disabled={enEdicion.guardando}
              aria-label={`Cancelar · ${sujeto}`} onClick={p.onCancelar}>
              Cancelar
            </button>
          </>
        ) : (
          <>
            {p.editar && (
              <button type="button" ref={p.registrarBoton} className={flitBtnSecondarySm}
                disabled={p.bloqueado} aria-label={`${tieneValor ? 'Cambiar' : 'Fijar valor'} · ${sujeto}`} onClick={p.onAbrir}>
                {tieneValor ? 'Cambiar' : 'Fijar valor'}
              </button>
            )}
            {p.verHistorial && (
              <button type="button" className={flitBtnSecondarySm}
                disabled={p.bloqueado} aria-label={`Historial · ${sujeto}`} onClick={p.onHistorial}>
                Historial
              </button>
            )}
            {p.editar && (
              <button type="button" className={flitBtnSecondarySm}
                style={{ color: tieneValor ? 'var(--kit-naranja-texto)' : undefined }}
                disabled={p.bloqueado || !tieneValor}
                aria-label={tieneValor ? `Dejar de cobrar · ${sujeto}` : `Dejar de cobrar · ${sujeto} (disponible cuando haya un valor)`}
                onClick={p.onDejarDeCobrar}>
                Dejar de cobrar
              </button>
            )}
          </>
        )}
      </div>
    </section>
  );
}
