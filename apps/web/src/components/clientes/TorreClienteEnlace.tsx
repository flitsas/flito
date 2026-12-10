// Épica #14682 — pestaña «Torre de control» de la ficha del cliente (`ModalCliente`).
// Diseño: `docs/ux/flito-torre-cliente-publica.md` §7 (estados, acciones, confirmación) y §9 (feedback).
// Maqueta aprobada: `docs/ux/mockups/torre-cliente-publica.html?vista=admin*`.
//
// El interruptor se aplica al instante (`PUT {activa}`): la pestaña no tiene «Guardar». Si el PUT falla,
// vuelve a su valor. La URL lleva el token secreto del enlace: no se imprime en consola ni sale de este
// componente salvo al portapapeles, a pedido del admin.
//
// «Excel de la torre» (B3, §7.7): bloque propio al final del estado «listo» (`TorreClienteExcel`), visible con la
// torre activa, inactiva o nunca activada. No aparece en «cargando» ni en «error».

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { EnlaceTorreClienteDto } from '@operaciones/shared-types';
import { cambiarEstadoTorre, obtenerEnlaceTorre, regenerarEnlaceTorre } from '../../lib/torreCliente';
import FlitModal from '../flit/FlitModal';
import FlitSwitch from '../flit/FlitSwitch';
import InlineAlert from '../flit/InlineAlert';
import GradientButton, { claseBoton } from '../flit/GradientButton';
import { flitInp } from '../flit/flitPageKit';
import { toastError, toastOk } from '../flit/ToastFlito';
import TorreClienteExcel from './TorreClienteExcel';

// ─────────── Copy (§7.3, §7.5, §9.2) ───────────
const DESCRIPCION = 'Un enlace sin usuario ni contraseña para que el cliente vea sus trámites y cifras en FLITO.';
const CARGANDO = 'Cargando la torre de control del cliente';
const ERROR_CARGA = 'No pudimos cargar la torre de control de este cliente. Intente de nuevo.';
const AYUDA_NUEVA = 'Al activarla se crea el enlace. Lo podrá copiar aquí y enviarlo al cliente.';
const AVISO_INACTIVA = 'El enlace se conserva. Mientras la torre esté inactiva, quien lo abra verá que está inactiva y no verá cifras.';
const AVISO_CLIENTE_INACTIVO = 'Este cliente está inactivo: quien abra el enlace verá la torre como inactiva.';
const TOAST_INACTIVADA = 'Torre de control inactivada. El enlace se conserva y mostrará que está inactiva.';
const TOAST_ERROR_ESTADO = 'No pudimos cambiar el estado de la torre. Intente de nuevo.';
const TOAST_COPIADO = 'Enlace copiado.';
const TOAST_ERROR_COPIA = 'No pudimos copiar. El enlace quedó seleccionado: cópielo con Ctrl+C.';
const TOAST_REGENERADO = 'Enlace regenerado. Copie el nuevo y envíelo al cliente.';
const ERROR_REGENERAR = 'No pudimos regenerar el enlace. El enlace actual sigue funcionando. Intente de nuevo.';
// Sin punto doble cuando la razón social ya termina en punto («S.A.S.»).
const toastActivada = (nombre: string) =>
  `Torre de control activada para ${nombre}${nombre.endsWith('.') ? '' : '.'} Ya puede copiar el enlace.`;
const textoAlcance = (n: number) => `Es cabeza de concesión: el enlace incluye sus ${n} compañías.`;

const primario = { color: 'var(--color-text-primary)' } as const;
const secundario = { color: 'var(--color-text-secondary)' } as const;
const borde = { borderColor: 'var(--color-border)' } as const;

const fecha = (iso: string | null): string | null => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null
    : d.toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/Bogota' });
};

function textoFechas(dto: EnlaceTorreClienteDto): string | null {
  const creado = fecha(dto.creadoEn);
  if (!creado) return null;
  const regenerado = fecha(dto.regeneradoEn);
  return `Enlace creado el ${creado}${regenerado ? ` · regenerado el ${regenerado}` : ''}.`;
}

type Carga = { fase: 'cargando' } | { fase: 'error' } | { fase: 'listo'; dto: EnlaceTorreClienteDto };

// ─────────── Confirmación de «Regenerar enlace» (§7.5) ───────────

function ConfirmarRegenerar({ regenerando, error, onCancelar, onConfirmar }: {
  regenerando: boolean; error: boolean; onCancelar: () => void; onConfirmar: () => void;
}) {
  const cancelarRef = useRef<HTMLButtonElement>(null);
  // Acción destructiva: el foco inicial va a la salida segura. Tras el foco que pone el propio modal.
  useEffect(() => {
    const t = window.setTimeout(() => cancelarRef.current?.focus(), 0);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <FlitModal title="¿Regenerar el enlace?" onClose={onCancelar} cierreBloqueado={regenerando}>
      <div className="space-y-3" data-testid="torre-confirmar-regenerar">
        <p className="text-sm" style={primario}>
          El enlace actual dejará de funcionar de inmediato. Quien lo tenga verá «Este enlace no es válido» y necesitará el enlace nuevo.
        </p>
        <p className="text-sm" style={secundario}>La torre conserva su estado (activa o inactiva).</p>
        {error && (
          <p role="alert" className="text-sm font-semibold" style={{ color: 'var(--flit-danger-ink)' }}>{ERROR_REGENERAR}</p>
        )}
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button ref={cancelarRef} type="button" className={claseBoton('secondary')} data-variante="secundario"
            onClick={onCancelar} disabled={regenerando}>
            Cancelar
          </button>
          <GradientButton type="button" variant="alerta" onClick={onConfirmar} disabled={regenerando}>
            {regenerando ? 'Regenerando…' : 'Regenerar enlace'}
          </GradientButton>
        </div>
      </div>
    </FlitModal>
  );
}

// ─────────── Pestaña ───────────

export default function TorreClienteEnlace({ clienteId, clienteNombre, clienteActivo }: {
  clienteId: number; clienteNombre: string; clienteActivo: boolean;
}) {
  const idTitulo = useId();
  const idUrl = useId();
  const [carga, setCarga] = useState<Carga>({ fase: 'cargando' });
  const [intento, setIntento] = useState(0);
  /** Valor que el interruptor muestra mientras el PUT está en curso; `null` = ninguno. */
  const [pendiente, setPendiente] = useState<boolean | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const [regenerando, setRegenerando] = useState(false);
  const [errorRegenerar, setErrorRegenerar] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const urlRef = useRef<HTMLInputElement>(null);
  const copiarRef = useRef<HTMLButtonElement>(null);
  const copiadoTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    let vivo = true;
    setCarga({ fase: 'cargando' });
    obtenerEnlaceTorre(clienteId)
      .then((dto) => { if (vivo) setCarga({ fase: 'listo', dto }); })
      .catch(() => { if (vivo) setCarga({ fase: 'error' }); });
    return () => { vivo = false; };
  }, [clienteId, intento]);

  useEffect(() => () => window.clearTimeout(copiadoTimer.current), []);

  const reintentar = useCallback(() => setIntento((n) => n + 1), []);

  const cambiarEstado = async (activa: boolean) => {
    if (pendiente !== null) return;
    setPendiente(activa);
    try {
      const dto = await cambiarEstadoTorre(clienteId, activa);
      setCarga({ fase: 'listo', dto });
      toastOk(activa ? toastActivada(clienteNombre) : TOAST_INACTIVADA, { id: `torre-cliente-${clienteId}` });
    } catch {
      // El interruptor vuelve a su valor: el `dto` no cambió.
      toastError(TOAST_ERROR_ESTADO, undefined, { id: `torre-cliente-${clienteId}` });
    } finally {
      setPendiente(null);
    }
  };

  const copiar = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiado(true);
      window.clearTimeout(copiadoTimer.current);
      copiadoTimer.current = window.setTimeout(() => setCopiado(false), 2_000);
      toastOk(TOAST_COPIADO, { id: `torre-cliente-copia-${clienteId}` });
    } catch {
      setCopiado(false);
      urlRef.current?.focus();
      urlRef.current?.select();
      toastError(TOAST_ERROR_COPIA, undefined, { id: `torre-cliente-copia-${clienteId}` });
    }
  };

  const regenerar = async () => {
    setErrorRegenerar(false);
    setRegenerando(true);
    try {
      const dto = await regenerarEnlaceTorre(clienteId);
      setCarga({ fase: 'listo', dto });
      setConfirmando(false);
      setCopiado(false);
      toastOk(TOAST_REGENERADO, { id: `torre-cliente-${clienteId}` });
      window.setTimeout(() => copiarRef.current?.focus(), 0);
    } catch {
      setErrorRegenerar(true);
    } finally {
      setRegenerando(false);
    }
  };

  const cabecera = (
    <div>
      <h3 id={idTitulo} className="text-sm font-semibold" style={primario}>Torre de control</h3>
      <p className="mt-1 text-sm" style={secundario}>{DESCRIPCION}</p>
    </div>
  );

  if (carga.fase === 'cargando') {
    return (
      <section aria-labelledby={idTitulo} aria-busy="true" className="space-y-3" data-testid="torre-cargando">
        {cabecera}
        <span className="sr-only" role="status">{CARGANDO}</span>
        <div aria-hidden="true" className="kit-esqueleto h-10 w-full" />
        <div aria-hidden="true" className="kit-esqueleto h-10 w-full" />
      </section>
    );
  }

  if (carga.fase === 'error') {
    return (
      <section aria-labelledby={idTitulo} className="space-y-3" data-testid="torre-error">
        {cabecera}
        <InlineAlert tono="danger" accion={
          <button type="button" className={claseBoton('secondary', 'sm')} data-variante="secundario" onClick={reintentar}>
            Reintentar
          </button>
        }>
          <p className="m-0">{ERROR_CARGA}</p>
        </InlineAlert>
      </section>
    );
  }

  const { dto } = carga;
  const activa = pendiente ?? dto.activa;
  const ocupado = pendiente !== null;
  const url = dto.existe ? dto.url : null;
  const fechas = textoFechas(dto);

  return (
    <section aria-labelledby={idTitulo} className="space-y-3" data-testid="torre-lleno"
      data-estado={!dto.existe ? 'nueva' : dto.activa ? 'activa' : 'inactiva'}>
      {cabecera}

      <div className="flex flex-wrap items-center justify-between gap-2 border-y py-3" style={borde}>
        <span className="text-sm font-semibold" style={primario} aria-hidden="true">Torre activa</span>
        <span className="flex items-center gap-2">
          {ocupado && (
            <span className="text-sm" style={secundario} aria-live="polite">
              {pendiente ? 'Activando…' : 'Inactivando…'}
            </span>
          )}
          <FlitSwitch checked={activa} ocupado={ocupado} onToggle={(v) => { void cambiarEstado(v); }}
            etiqueta={`Torre de control de ${clienteNombre} activa`} testId="torre-interruptor" />
        </span>
      </div>

      {!url ? (
        <div className="space-y-3" data-testid="torre-vacio">
          <p className="text-sm" style={secundario}>{AYUDA_NUEVA}</p>
          <GradientButton type="button" onClick={() => { void cambiarEstado(true); }} disabled={ocupado}>
            {ocupado ? 'Activando…' : 'Activar torre'}
          </GradientButton>
        </div>
      ) : (
        <div className="space-y-3">
          {!dto.activa && <InlineAlert tono="info"><p className="m-0">{AVISO_INACTIVA}</p></InlineAlert>}
          {dto.activa && !clienteActivo && <InlineAlert tono="warn"><p className="m-0">{AVISO_CLIENTE_INACTIVO}</p></InlineAlert>}

          <div className="space-y-1.5">
            <label htmlFor={idUrl} className="block text-sm font-semibold" style={primario}>Enlace</label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input ref={urlRef} id={idUrl} type="text" readOnly value={url} data-testid="torre-url"
                className={`${flitInp} min-w-0 flex-1 font-mono`} onFocus={(e) => e.currentTarget.select()} />
              <button ref={copiarRef} type="button" className={claseBoton('primary', 'md', 'w-full shrink-0 sm:w-auto')}
                data-variante="primario" onClick={() => { void copiar(url); }}>
                {copiado ? 'Enlace copiado ✓' : 'Copiar enlace'}
              </button>
            </div>
            <span className="sr-only" aria-live="polite">{copiado ? TOAST_COPIADO : ''}</span>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {dto.activa && (
              <a href={url} target="_blank" rel="noopener noreferrer"
                aria-label="Abrir la torre de control del cliente (se abre en otra pestaña)"
                className="flit-focus rounded text-sm font-semibold underline-offset-2 transition-colors hover:bg-[var(--kit-hover)] hover:underline"
                style={{ color: 'var(--color-action)' }}>
                Abrir la torre ↗
              </a>
            )}
            <button type="button" className={claseBoton('ghost', 'sm')} data-variante="ghost"
              style={{ color: 'var(--flit-danger-ink)' }}
              onClick={() => { setErrorRegenerar(false); setConfirmando(true); }}>
              Regenerar enlace
            </button>
          </div>

          {dto.alcance.esCabeza && (
            <InlineAlert tono="info"><p className="m-0" data-testid="torre-alcance">{textoAlcance(dto.alcance.companias)}</p></InlineAlert>
          )}

          {fechas && <p className="text-xs" style={secundario} data-testid="torre-fechas">{fechas}</p>}
        </div>
      )}

      <TorreClienteExcel clienteId={clienteId} sinTorreActiva={!dto.existe || !dto.activa}
        companiasCabeza={!url && dto.alcance.esCabeza ? dto.alcance.companias : null} />

      {confirmando && (
        <ConfirmarRegenerar regenerando={regenerando} error={errorRegenerar}
          onCancelar={() => { if (!regenerando) setConfirmando(false); }} onConfirmar={() => { void regenerar(); }} />
      )}
    </section>
  );
}
