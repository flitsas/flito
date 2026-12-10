// Épica #14682, B3 — «Excel de la torre» en la pestaña «Torre de control» de la ficha del cliente.
// Diseño: `docs/ux/flito-torre-cliente-publica.md` §7.7 (decisiones D-E1…D-E5 de David, 2026-12-09).
// Maqueta: `docs/ux/mockups/torre-cliente-admin-excel.html`.
//
// El mismo libro que descarga el cliente, con el periodo que elija el admin (Desde/Hasta y 5 atajos, tope de 24
// meses). Se ve SIEMPRE que la pestaña cargó: con la torre activa, inactiva o nunca activada (el Excel es del
// cliente, no del enlace). Botón SECUNDARIO: la primaria de la pestaña sigue siendo «Copiar enlace»/«Activar torre».
// El rango va en el BODY (nunca en la URL ni en storage); el nombre del archivo lo pone el servidor.
// Rango inválido = error en línea y botón deshabilitado, sin toast. Errores del servidor = toast cerrable con copy
// propio, nunca el mensaje crudo del API. Si se cierra el cuadro a mitad, la descarga sigue y el toast sale igual.

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ApiError } from '../../lib/api';
import { TOPE_EXCEL_MS, exportarExcelTorre } from '../../lib/torreCliente';
import { claseBoton } from '../flit/GradientButton';
import { Icono } from '../flit/kit/Icono';
import { toastError, toastOk } from '../flit/ToastFlito';
import { rangoLargo } from '../torre-cliente/piezas';
import {
  CLASE_ATAJO,
  CLASE_CAMPO_PERIODO,
  CLASE_ROTULO_PERIODO,
  atajosTorre,
  hoyBogota,
  superaTopeTorre,
} from '../torre-cliente/PeriodoTorreCliente';

// ─────────── Copy (§7.7.1, §7.7.3, §7.7.4) ───────────
const FRASE = 'El mismo libro que descarga el cliente: todas las hojas y el detalle de trámites con placa.';
const FRASE_INACTIVA = 'Puede descargarlo aunque la torre no esté activa.';
const ERROR_INCOMPLETA = 'Escriba la fecha completa en «Desde» y en «Hasta».';
const ERROR_ORDEN = 'La fecha «Desde» es posterior a «Hasta». Corrija una de las dos.';
const ERROR_FUTURA = 'Las fechas llegan hasta hoy. Corrija «Hasta».';
const ERROR_TOPE = 'El periodo puede tener hasta 24 meses. Acorte «Desde» o «Hasta».';
const TOAST_GENERICO = 'No pudimos generar el Excel. Intente de nuevo en un momento.';
const TOAST_TIEMPO = 'El Excel tardó demasiado. Acorte el periodo e intente de nuevo.';
const TOAST_FILAS = 'El detalle de trámites de ese periodo pasa de 10.000 filas y no cabe en un Excel. Acorte el periodo e intente de nuevo.';
const TOAST_LIMITE = 'Ya descargó varios Excel seguidos. Espere unos minutos e intente de nuevo.';
const TOAST_PERMISO = 'Su usuario ya no tiene permiso para gestionar la torre de este cliente.';

/** «Del 1 al 9 de diciembre de 2026» → «del 1 al 9 de diciembre de 2026» (va a mitad de frase). */
const enFrase = (desde: string, hasta: string) => rangoLargo({ desde, hasta }).replace(/^./, (c) => c.toLowerCase());

function validar(desde: string, hasta: string, hoy: string): string | null {
  if (!desde || !hasta) return ERROR_INCOMPLETA;
  if (desde > hasta) return ERROR_ORDEN;
  if (hasta > hoy) return ERROR_FUTURA;
  return superaTopeTorre(desde, hasta) ? ERROR_TOPE : null;
}

/**
 * Copy del error de la descarga. `campo` = va como error en línea (400 de rango), no como toast. `ms` = lo que tardó:
 * un status 0 que llegó al tope es tiempo agotado; antes, falta de red.
 */
function errorDeDescarga(e: unknown, ms: number): { campo: string } | { toast: string; reintentable: boolean } {
  if (e instanceof ApiError && e.status === 0 && ms >= TOPE_EXCEL_MS - 1_000) return { toast: TOAST_TIEMPO, reintentable: false };
  if (e instanceof ApiError) {
    const motivo = (e.rawDetails as { motivo?: unknown } | undefined)?.motivo;
    if (e.status === 400 && motivo === 'RANGO_EXCEDIDO') return { campo: ERROR_TOPE };
    if (e.status === 422) return { toast: TOAST_FILAS, reintentable: false };
    if (e.status === 429) return { toast: TOAST_LIMITE, reintentable: false };
    if (e.status === 403) return { toast: TOAST_PERMISO, reintentable: false };
  }
  return { toast: TOAST_GENERICO, reintentable: true };
}

export default function TorreClienteExcel({ clienteId, sinTorreActiva, companiasCabeza }: {
  clienteId: number;
  /** Torre inactiva o nunca activada: la frase avisa que igual se puede descargar (§7.7.1). */
  sinTorreActiva: boolean;
  /** Cabeza de concesión en «nunca activada» (sin el aviso de alcance del enlace): número de compañías. */
  companiasCabeza: number | null;
}) {
  const id = useId();
  const hoy = useMemo(hoyBogota, []);
  const atajos = useMemo(() => atajosTorre(hoy, true), [hoy]);
  const [desde, setDesde] = useState(atajos[0].r.desde);
  const [hasta, setHasta] = useState(atajos[0].r.hasta);
  const [errorServidor, setErrorServidor] = useState<string | null>(null);
  const [preparando, setPreparando] = useState(false);
  const enCurso = useRef(false);
  const montado = useRef(true);
  const botonRef = useRef<HTMLButtonElement>(null);
  // En StrictMode el efecto se monta, se desmonta y se vuelve a montar: se reafirma `true` en cada montaje.
  useEffect(() => { montado.current = true; return () => { montado.current = false; }; }, []);

  const errorRango = validar(desde, hasta, hoy) ?? errorServidor;
  const idError = `${id}-error`;
  const toastId = `torre-cliente-excel-${clienteId}`;

  const cambiar = (d: string, h: string) => {
    setDesde(d);
    setHasta(h);
    setErrorServidor(null);
  };

  const descargar = async (d: string, h: string) => {
    if (enCurso.current) return;
    enCurso.current = true;
    setPreparando(true);
    const inicio = Date.now();
    try {
      await exportarExcelTorre(clienteId, { desde: d, hasta: h });
      toastOk(`Listo: se descargó el Excel ${enFrase(d, h)}.`, { id: toastId });
    } catch (e) {
      const error = errorDeDescarga(e, Date.now() - inicio);
      if ('campo' in error) {
        if (montado.current) setErrorServidor(error.campo);
      } else {
        toastError(error.toast, error.reintentable ? () => { void descargar(d, h); } : undefined, { id: toastId });
      }
    } finally {
      enCurso.current = false;
      if (montado.current) {
        setPreparando(false);
        // Al deshabilitarse, el botón perdió el foco: vuelve a él (§7.7.4).
        window.setTimeout(() => botonRef.current?.focus(), 0);
      }
    }
  };

  const frase = [FRASE, sinTorreActiva ? FRASE_INACTIVA : '', companiasCabeza ? `Incluye sus ${companiasCabeza} compañías.` : '']
    .filter(Boolean).join(' ');

  return (
    <section aria-labelledby={`${id}-titulo`} className="space-y-3 border-t pt-3" style={{ borderColor: 'var(--color-border)' }}
      data-testid="torre-excel">
      <div>
        <h4 id={`${id}-titulo`} className="text-sm font-semibold" style={{ color: 'var(--color-text-primary)' }}>Excel de la torre</h4>
        <p className="mt-1 text-sm" style={{ color: 'var(--color-text-secondary)' }} data-testid="torre-excel-frase">{frase}</p>
      </div>

      <fieldset disabled={preparando} className="m-0 flex min-w-0 flex-wrap items-end gap-x-4 gap-y-3 border-0 p-0">
        <legend className="sr-only">Periodo del Excel</legend>
        <div className="grid w-full grid-cols-2 gap-3 sm:w-auto">
          {([['desde', 'Desde', desde, (v: string) => cambiar(v, hasta)], ['hasta', 'Hasta', hasta, (v: string) => cambiar(desde, v)]] as const)
            .map(([clave, rotulo, valor, alCambiar]) => (
              <div key={clave} className={CLASE_CAMPO_PERIODO}>
                <label htmlFor={`${id}-${clave}`} className={CLASE_ROTULO_PERIODO}>{rotulo}</label>
                <input id={`${id}-${clave}`} type="date" value={valor} max={hoy} data-testid={`torre-excel-${clave}`}
                  className="control h-10 min-w-0 aria-[invalid=true]:border-[color:var(--flit-danger-ink)]"
                  aria-invalid={errorRango ? true : undefined} aria-describedby={errorRango ? idError : undefined}
                  onChange={(e) => alCambiar(e.target.value)} />
              </div>
            ))}
        </div>
        <div className={CLASE_CAMPO_PERIODO}>
          <span className={CLASE_ROTULO_PERIODO} id={`${id}-atajos`}>Atajos</span>
          <div className="flex flex-wrap gap-2" role="group" aria-labelledby={`${id}-atajos`}>
            {atajos.map((o) => (
              <button key={o.t} type="button" className={CLASE_ATAJO} aria-pressed={o.r.desde === desde && o.r.hasta === hasta}
                onClick={() => cambiar(o.r.desde, o.r.hasta)}>
                {o.t}
              </button>
            ))}
          </div>
        </div>
      </fieldset>

      {errorRango && (
        <p id={idError} className="m-0 text-xs font-medium" style={{ color: 'var(--flit-danger-ink)' }} aria-live="polite"
          data-testid="torre-excel-error">
          <span aria-hidden="true">⚠ </span>{errorRango}
        </p>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="nota m-0 text-xs" style={{ color: 'var(--color-text-tertiary)' }} aria-live="polite" data-testid="torre-excel-resumen">
          {errorRango ? 'Hasta 24 meses por archivo.' : `${rangoLargo({ desde, hasta })} · hasta 24 meses.`}
        </p>
        <button ref={botonRef} type="button" data-variante="secundario" data-testid="torre-excel-descargar"
          className={claseBoton('secondary', 'md', 'h-10 min-h-0 w-full shrink-0 sm:w-auto')}
          disabled={preparando || errorRango !== null} aria-busy={preparando || undefined}
          onClick={() => { void descargar(desde, hasta); }}>
          {!preparando && <Icono nombre="nube-bajar" size={18} />}
          {preparando ? 'Preparando Excel…' : 'Descargar Excel'}
        </button>
      </div>
      <span className="sr-only" role="status">{preparando ? `Preparando el Excel ${enFrase(desde, hasta)}.` : ''}</span>
    </section>
  );
}
