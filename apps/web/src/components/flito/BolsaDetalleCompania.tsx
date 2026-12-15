// Detalle de la bolsa de una compañía (HU #13901, Feature #13886; spec `docs/ux/flito-bolsas.md`
// Pantalla 3). Sustituye a `ModalDetalleCliente`.
//
// Se entra por `bolsaId` (fila del listado o de una alerta, éxito del alta, «Ver esa bolsa») o por
// `companiaId` (red de seguridad). Por compañía sin bolsa no hay error: hay un aviso de página «Crea la
// bolsa de la compañía primero» (AC6).
//
// Bug #14815 (spec `docs/ux/flito-bolsas-multibolsa-compania-14815-slim.md`, W5–W7): una compañía puede
// tener varias bolsas. Con más de una, un selector «Bolsa» (`FiltroSegmentado`) cambia el detalle entero a
// la elegida; entrar por compañía (o un 409 `bolsa_ambigua`) pide elegir (W6); reactivar con un concepto que
// ya cubre otra bolsa activa no se ofrece y lleva a esa bolsa (W7). Todo el libro viaja con `bolsaId`.
//
// AC9: `FlitModal full` deja el diálogo en `overflow-hidden` y delega el scroll en el hijo. El hijo
// es `RegionDesplazable`: la cabecera del modal (título y ✕) queda fuera de la región y siempre se ve.
// NO se toca `FlitModal` (lo usan ~90 archivos). El detalle de tránsito usa el mismo envoltorio.
//
// El extracto, el libro y los cierres siguen por `/:companiaId/…?bolsaId=` (el diseño conserva esas
// rutas), así las cifras salen del mismo libro que el resto del módulo.

import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import {
  CONCEPTO_BOLSA_LABEL, NIVEL_RIESGO_BOLSA_LABEL, CodigoErrorBolsa,
  type BolsaConRiesgo, type BolsaDetalleDto, type BolsaResumenDto, type CierreDto, type ConceptoBolsa,
  type ConceptoCosto, type ExtractoCliente, type MovimientoBolsaDto, type SolapeBolsaDto,
} from '@operaciones/shared-types';
import { bolsasApi, bolsasCompaniaApi } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import RecuperarMovimientosModal from './RecuperarMovimientosModal';
import AvisoRecuperar from './AvisoRecuperar';

import { hasPage } from '../../lib/permissions';
import {
  avisoAutogestion, bolsasElegiblesDe, errorBolsa, etiquetaPeriodo, fechaDia, fechaHora, MOTIVO_MINIMO,
  nombreCompletoBolsa, periodoActual, pesos, solapesDe, TONO_NIVEL, ultimosPeriodos,
} from '../../lib/bolsas';
import BolsaAcciones from './BolsaAcciones';
import BolsaExtracto from './BolsaExtracto';
import BolsaForm, { AvisoAutogestion } from './BolsaForm';
import BolsaMovimientos from './BolsaMovimientos';
import ExpedienteDocumental from '../flito-bolsas-documentos/ExpedienteDocumental';
import FiltroSegmentado from '../flit/FiltroSegmentado';
import FlitModal from '../flit/FlitModal';
import { toastOk } from '../flit/ToastFlito';
import StatusChip from '../flit/StatusChip';
import { FlitCard, flitInp } from '../flit/flitPageKit';
import GradientButton from '../flit/GradientButton';
import { Icono } from '../flit/kit/Icono';

/** Cuántos meses ofrece el selector de periodo. Un año cubre cualquier cierre que siga en disputa. */
const PERIODOS_OFRECIDOS = 12;

const ENLACE = 'flit-focus rounded-sm font-semibold underline transition-colors hover:text-[color:var(--color-action)]';

/**
 * Región desplazable del detalle (AC9). Rueda y gesto no necesitan el `tabIndex`; las teclas
 * (↑↓, Re/Av Pág, Inicio/Fin) sí. `overscroll-contain` evita que el gesto arrastre la página de
 * debajo del velo y `overflow-x-hidden` que el modal tenga scroll horizontal: las tablas usan el suyo.
 */
export function RegionDesplazable({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <div role="region" aria-label={etiqueta} tabIndex={0} data-testid="region-detalle"
      className="flit-focus -mx-6 h-full min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain px-6">
      <div className="min-w-0 space-y-4 pb-2">{children}</div>
    </div>
  );
}

export type EntradaDetalle = { bolsaId: string } | { companiaId: number };

interface Props {
  entrada: EntradaDetalle;
  /** Nombre que ya se conoce (fila o alerta), para la cabecera mientras carga. */
  nombre: string;
  onClose: () => void;
  /** Algo cambió (recarga, estado, conceptos): el listado se relee. */
  onCambio: () => void;
  /** AC6: abre el formulario de alta con esta compañía ya elegida. `null` sin `bolsas.bolsa.crear`. */
  onCrearBolsa: ((companiaId: number) => void) | null;
}

/** Una bolsa entre las que elegir (W6): de `/buscar` o del 409 `bolsa_ambigua`. */
interface BolsaElegible { bolsaId: string; nombre: string; activa: boolean }

type Carga =
  | { tipo: 'cargando' }
  | { tipo: 'error' }
  | { tipo: 'no-existe' }
  | { tipo: 'sin-bolsa'; companiaId: number }
  | { tipo: 'elegir'; bolsas: BolsaElegible[] }
  | { tipo: 'lista'; bolsa: BolsaDetalleDto };

/** Las otras bolsas de la compañía (selector W5 y pre-chequeo de reactivar W7). */
export type Hermanas =
  | { tipo: 'cargando' }
  | { tipo: 'error' }
  | { tipo: 'lista'; bolsas: BolsaResumenDto[] };

const etiquetaElegible = (b: { nombre: string; activa: boolean }): string => (b.activa ? b.nombre : `${b.nombre} (inactiva)`);

export default function BolsaDetalleCompania({ entrada, nombre, onClose, onCambio, onCrearBolsa }: Props) {
  const [carga, setCarga] = useState<Carga>({ tipo: 'cargando' });
  const [nonce, setNonce] = useState(0);
  const claveEntrada = 'bolsaId' in entrada ? `b:${entrada.bolsaId}` : `c:${entrada.companiaId}`;
  /** Bolsa elegida DENTRO del modal (selector, W6, «Ver esa bolsa»). Vale solo para la entrada que la eligió. */
  const [elegida, setElegida] = useState<{ clave: string; bolsaId: string } | null>(null);
  const elegidaId = elegida?.clave === claveEntrada ? elegida.bolsaId : null;

  const [hermanas, setHermanas] = useState<Hermanas>({ tipo: 'cargando' });
  const [nonceHermanas, setNonceHermanas] = useState(0);
  // Al cambiar de pastilla la carga vuelve a «cargando»: la compañía se toma de las hermanas para que el
  // selector siga en pantalla (y el foco en la pastilla pulsada, W5).
  const companiaId = carga.tipo === 'lista' ? carga.bolsa.companiaId
    : 'companiaId' in entrada ? entrada.companiaId
      : hermanas.tipo === 'lista' ? hermanas.bolsas[0]?.companiaId ?? null : null;

  const refrescar = useCallback(() => {
    setNonce((n) => n + 1);
    setNonceHermanas((n) => n + 1);
    onCambio();
  }, [onCambio]);

  const verBolsa = useCallback((bolsaId: string) => {
    setElegida({ clave: claveEntrada, bolsaId });
    setCarga((c) => (c.tipo === 'lista' && c.bolsa.id === bolsaId ? c : { tipo: 'cargando' }));
  }, [claveEntrada]);

  useEffect(() => {
    let vigente = true;
    (async () => {
      try {
        let bolsaId: string | null = elegidaId ?? ('bolsaId' in entrada ? entrada.bolsaId : null);
        if (bolsaId === null && 'companiaId' in entrada) {
          // Por compañía: `/buscar` da sus bolsas; ninguna → `/estado` confirma que no hay; varias → elegir (W6).
          const filas = (await bolsasApi.buscar({ alcance: 'compania' })).filter((f) => f.companiaId === entrada.companiaId);
          if (!vigente) return;
          if (filas.length > 1) {
            setCarga({ tipo: 'elegir', bolsas: filas.map((f) => ({ bolsaId: f.id, nombre: f.nombre, activa: f.activa })) });
            return;
          }
          bolsaId = filas[0]?.id ?? null;
          if (bolsaId === null) {
            const estado = await bolsasApi.estadoCompania(entrada.companiaId);
            if (!vigente) return;
            setCarga(estado.existe ? { tipo: 'error' } : { tipo: 'sin-bolsa', companiaId: entrada.companiaId });
            return;
          }
        }
        const bolsa = await bolsasApi.detalle(bolsaId!);
        if (vigente) setCarga({ tipo: 'lista', bolsa });
      } catch (e) {
        if (!vigente) return;
        setCarga(errorBolsa(e).status === 404 ? { tipo: 'no-existe' } : { tipo: 'error' });
      }
    })();
    return () => { vigente = false; };
    // `claveEntrada` resume `entrada`: el objeto cambia de identidad en cada render del padre.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claveEntrada, elegidaId, nonce]);

  // Hermanas: se releen al cambiar de compañía (no al cambiar de pastilla) o tras un cambio de estado.
  useEffect(() => {
    if (companiaId === null) return;
    let vigente = true;
    setHermanas((h) => (h.tipo === 'lista' && h.bolsas.every((x) => x.companiaId === companiaId) ? h : { tipo: 'cargando' }));
    bolsasApi.buscar({ alcance: 'compania' })
      .then((filas) => {
        if (vigente) setHermanas({ tipo: 'lista', bolsas: (Array.isArray(filas) ? filas : []).filter((f) => f.companiaId === companiaId) });
      })
      .catch(() => { if (vigente) setHermanas({ tipo: 'error' }); });
    return () => { vigente = false; };
  }, [companiaId, nonceHermanas]);

  const titulo = carga.tipo === 'lista' ? nombreCompletoBolsa(carga.bolsa.nombre, carga.bolsa.companiaNombre) : nombre;
  const varias = hermanas.tipo === 'lista' && hermanas.bolsas.length > 1;
  const idActual = elegidaId ?? (carga.tipo === 'lista' ? carga.bolsa.id : '');
  const conSelector = (carga.tipo === 'lista' || carga.tipo === 'cargando') && companiaId !== null;

  return (
    <FlitModal title={titulo} onClose={onClose} full>
      <RegionDesplazable etiqueta={`Detalle de la bolsa de ${titulo}`}>
        {conSelector && varias && hermanas.tipo === 'lista' && (
          <div data-testid="selector-bolsa">
            <FiltroSegmentado rotulo="Bolsa" ariaLabel={`Bolsas de ${hermanas.bolsas[0].companiaNombre ?? nombre}`}
              valor={idActual} onCambio={verBolsa}
              opciones={hermanas.bolsas.map((b) => ({ valor: b.id, etiqueta: etiquetaElegible(b) }))} />
          </div>
        )}
        {conSelector && carga.tipo === 'lista' && hermanas.tipo === 'error' && (
          <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
            No pudimos cargar las otras bolsas de la compañía.{' '}
            <button type="button" className={ENLACE} style={{ color: 'var(--color-action)' }}
              onClick={() => setNonceHermanas((n) => n + 1)}>
              Reintentar
            </button>
          </p>
        )}

        {carga.tipo === 'cargando' && <EsqueletoBolsa />}

        {carga.tipo === 'error' && (
          <FlitCard>
            <p role="alert" className="text-sm" style={{ color: 'var(--kit-rojo-texto)' }}>
              No pudimos cargar la bolsa. Intenta de nuevo.
            </p>
            <GradientButton variant="secondary" type="button" className="mt-3"
              onClick={() => { setCarga({ tipo: 'cargando' }); setNonce((n) => n + 1); }}>
              Reintentar
            </GradientButton>
          </FlitCard>
        )}

        {carga.tipo === 'no-existe' && (
          <FlitCard>
            <p role="alert" className="text-sm" style={{ color: 'var(--kit-rojo-texto)' }}>
              Esta bolsa ya no existe o no tienes acceso a ella.
            </p>
            <GradientButton variant="secondary" type="button" className="mt-3" onClick={onClose}>
              Volver al listado
            </GradientButton>
          </FlitCard>
        )}

        {carga.tipo === 'sin-bolsa' && (
          <AvisoSinBolsa nombre={nombre}
            onCrear={onCrearBolsa ? () => onCrearBolsa(carga.companiaId) : null} />
        )}

        {carga.tipo === 'elegir' && (
          <ElegirBolsa compania={nombre} bolsas={carga.bolsas} onElegir={verBolsa} />
        )}

        {carga.tipo === 'lista' && (
          <ContenidoBolsa bolsa={carga.bolsa} hermanas={hermanas} onRefrescar={refrescar}
            onReintentarHermanas={() => setNonceHermanas((n) => n + 1)}
            onVerBolsa={verBolsa}
            onAmbigua={(bolsas) => setCarga({ tipo: 'elegir', bolsas })}
            onCrearBolsa={onCrearBolsa && carga.bolsa.companiaId !== null
              ? () => onCrearBolsa(carga.bolsa.companiaId!) : null} />
        )}
      </RegionDesplazable>
    </FlitModal>
  );
}

/** W6: la compañía tiene varias bolsas y no se sabe cuál abrir. Cada bolsa es un botón secundario. */
function ElegirBolsa({ compania, bolsas, onElegir }: {
  compania: string; bolsas: BolsaElegible[]; onElegir: (bolsaId: string) => void;
}) {
  return (
    <div role="status" data-testid="elegir-bolsa" className="rounded-lg border p-4 text-sm"
      style={{ borderColor: 'var(--color-border)', background: 'var(--color-surface)', color: 'var(--color-text-secondary)' }}>
      <p className="font-semibold" style={{ color: 'var(--color-text-primary)' }}>
        {compania} tiene {bolsas.length} bolsas. Elige cuál quieres ver.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {bolsas.map((b) => (
          <GradientButton key={b.bolsaId} variant="secondary" type="button" className="max-w-full"
            onClick={() => onElegir(b.bolsaId)}>
            <span className="truncate">{etiquetaElegible(b)}</span>
          </GradientButton>
        ))}
      </div>
    </div>
  );
}

function EsqueletoBolsa() {
  const barra = (w: string, h = 'h-3') => (
    <div className={`${h} rounded`} style={{ width: w, background: 'var(--color-surface)' }} />
  );
  return (
    <div role="status" aria-label="Cargando la bolsa" className="space-y-4">
      <FlitCard>
        <div className="space-y-3">
          {barra('30%')}
          {barra('45%', 'h-7')}
          {barra('60%')}
        </div>
      </FlitCard>
      <FlitCard>
        <div className="space-y-3">{barra('80%')}{barra('70%')}{barra('75%')}</div>
      </FlitCard>
    </div>
  );
}

function AvisoSinBolsa({ nombre, onCrear }: { nombre: string; onCrear: (() => void) | null }) {
  return (
    <div role="status" data-testid="aviso-sin-bolsa"
      className="rounded-lg border p-4 text-sm"
      style={{ borderColor: 'var(--color-border)', background: 'var(--color-surface)', color: 'var(--color-text-secondary)' }}>
      <p className="font-semibold" style={{ color: 'var(--color-text-primary)' }}>{nombre} no tiene bolsa.</p>
      <p className="mt-1">
        {onCrear
          ? 'Crea la bolsa de la compañía primero: después podrás registrar recargas y sus trámites descontarán de ella.'
          : 'Crea la bolsa de la compañía primero. Pídele a Financiera que la cree.'}
      </p>
      {onCrear && (
        <div className="mt-3 flex justify-end">
          <GradientButton type="button" onClick={onCrear}>Crear bolsa</GradientButton>
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────── Contenido ───────────────────────────────────

/** `BolsaExtracto` habla el tipo del tablero antiguo; se adapta en vez de tocarlo (sin cambio, spec). */
function comoBolsaConRiesgo(b: BolsaDetalleDto): BolsaConRiesgo {
  return {
    id: b.id,
    companiaId: b.companiaId ?? 0,
    companiaNombre: nombreCompletoBolsa(b.nombre, b.companiaNombre),
    saldo: b.saldo,
    ultimaRecargaValor: b.ultimaEntradaValor,
    ultimaRecargaEn: b.ultimaEntradaEn,
    nivel: b.nivel,
    porcentaje: b.porcentaje,
    entradasPeriodo: null,
    salidasPeriodo: null,
  };
}

function ContenidoBolsa({ bolsa, hermanas, onRefrescar, onReintentarHermanas, onVerBolsa, onAmbigua, onCrearBolsa }: {
  bolsa: BolsaDetalleDto;
  hermanas: Hermanas;
  onRefrescar: () => void;
  onReintentarHermanas: () => void;
  /** Cambia el detalle a otra bolsa de la compañía («Ver esa bolsa»). */
  onVerBolsa: (bolsaId: string) => void;
  /** 409 `bolsa_ambigua` de alguna ruta del libro: se pide elegir (W6). */
  onAmbigua: (bolsas: BolsaElegible[]) => void;
  onCrearBolsa: (() => void) | null;
}) {
  const { user, hasFuncion } = useAuth();
  const companiaId = bolsa.companiaId!;
  const nombreCompleto = nombreCompletoBolsa(bolsa.nombre, bolsa.companiaNombre);
  const [periodo, setPeriodo] = useState(periodoActual);
  /** Traer el libro entero en vez de solo el periodo. Solo afecta a la tabla de movimientos. */
  const [verTodo, setVerTodo] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [extracto, setExtracto] = useState<ExtractoCliente | null>(null);
  const [movimientos, setMovimientos] = useState<MovimientoBolsaDto[] | null>(null);
  const [cierres, setCierres] = useState<CierreDto[]>([]);
  const [errorLibro, setErrorLibro] = useState(false);
  const [editando, setEditando] = useState(false);
  const [cambioEstado, setCambioEstado] = useState(false);
  const [recuperando, setRecuperando] = useState(false);
  /** Bug #15068: oferta persistente de recuperar movimientos tras activar cobertura o reactivar. */
  const [ofrecer, setOfrecer] = useState<string | null>(null);
  const tituloRef = useRef<HTMLHeadingElement>(null);
  const idPeriodo = useId();

  useEffect(() => {
    let vigente = true;
    setErrorLibro(false);
    setMovimientos(null);
    // Bug #14815: el libro es de ESTA bolsa; con varias en la compañía, sin `bolsaId` la API responde 409.
    Promise.all([
      bolsasCompaniaApi.extracto(companiaId, bolsa.id, periodo),
      bolsasCompaniaApi.movimientos(companiaId, bolsa.id, verTodo ? null : periodo),
      bolsasCompaniaApi.cierres(companiaId, bolsa.id),
    ])
      .then(([e, m, c]) => {
        if (!vigente) return;
        setExtracto(e);
        setMovimientos(Array.isArray(m) ? m : []);
        setCierres(Array.isArray(c) ? c : []);
      })
      .catch((e) => {
        if (!vigente) return;
        const { codigo, datos } = errorBolsa(e);
        const elegibles = codigo === CodigoErrorBolsa.BOLSA_AMBIGUA ? bolsasElegiblesDe(datos) : [];
        if (elegibles.length > 0) {
          onAmbigua(elegibles.map((b) => ({ bolsaId: b.bolsaId, nombre: b.bolsaNombre, activa: b.activa })));
        } else {
          setErrorLibro(true);
        }
      });
    return () => { vigente = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `onAmbigua` es un callback del padre; no relee.
  }, [companiaId, periodo, verTodo, nonce, bolsa]);

  /** Refresca la bolsa (estado, saldo) y el listado; el libro se relee al llegar la bolsa nueva. */
  const refrescarTodo = onRefrescar;

  const puedeEditar = hasFuncion('bolsas.bolsa.editar');
  const puedeEstado = hasFuncion('bolsas.bolsa.inactivar');

  // El cierre y la corrección se razonan SOBRE EL PERIODO, aunque la tabla enseñe el libro entero.
  const delPeriodo = (movimientos ?? []).filter((m) => m.periodo === periodo);
  const periodoCerrado = cierres.some((c) => c.periodo === periodo);

  const autogestionados = bolsa.conceptosAutogestionados ?? [];
  const marcadosAuto = bolsa.conceptos.filter((c) => autogestionados.includes(c as ConceptoBolsa)) as ConceptoBolsa[];
  const aviso = avisoAutogestion(marcadosAuto);

  return (
    <>
      <FlitCard>
        <h3 ref={tituloRef} tabIndex={-1} className="flit-focus sr-only">Bolsa</h3>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <StatusChip tone={bolsa.activa ? 'success' : 'draft'}>{bolsa.activa ? 'Activa' : 'Inactiva'}</StatusChip>
            <StatusChip tone={TONO_NIVEL[bolsa.nivel]}>{NIVEL_RIESGO_BOLSA_LABEL[bolsa.nivel]}</StatusChip>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {puedeEditar && (
              <GradientButton variant="secondary" type="button" onClick={() => setRecuperando(true)}>
                Recuperar movimientos del mes
              </GradientButton>
            )}
            {bolsa.activa && puedeEditar && (
              <GradientButton variant="secondary" type="button" onClick={() => setEditando(true)}>
                Editar bolsa
              </GradientButton>
            )}
            {bolsa.activa && puedeEstado && (
              <GradientButton variant="alerta" type="button" onClick={() => setCambioEstado(true)}>
                Inactivar
              </GradientButton>
            )}
            {!bolsa.activa && puedeEstado && (
              <GradientButton variant="success" type="button" onClick={() => setCambioEstado(true)}>
                Reactivar bolsa
              </GradientButton>
            )}
          </div>
        </div>

        <p className="mt-3 text-2xl font-bold tabular-nums leading-none"
          style={{ color: bolsa.saldo < 0 ? 'var(--kit-rojo-texto)' : 'var(--color-text-primary)' }}>
          {bolsa.saldo < 0 ? `− ${pesos(Math.abs(bolsa.saldo))}` : pesos(bolsa.saldo)}
        </p>
        <p className="mt-1 text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
          {bolsa.porcentaje === null || bolsa.ultimaEntradaValor === null
            ? 'Sin entradas previas: no hay base para calcular el nivel.'
            : `${bolsa.porcentaje} % de la última entrada (${pesos(bolsa.ultimaEntradaValor)} el ${fechaDia(bolsa.ultimaEntradaEn)}).`}
        </p>

        {!bolsa.activa && (
          <div role="status" data-testid="aviso-inactiva"
            className="mt-3 rounded-lg border px-3 py-2 text-sm"
            style={{ borderColor: 'var(--color-border)', background: 'var(--color-surface)', color: 'var(--color-text-secondary)' }}>
            <p>
              Inactiva desde el {fechaHora(bolsa.inactivadaEn)}
              {bolsa.inactivadaPorNombre ? ` por ${bolsa.inactivadaPorNombre}` : ''}.
            </p>
            {bolsa.motivoInactivacion && <p>Motivo: «{bolsa.motivoInactivacion}».</p>}
            <p>No recibe descuentos, recargas ni movimientos manuales.</p>
            <p className="font-semibold" style={{ color: 'var(--color-text-primary)' }}>
              {puedeEstado
                ? 'Reactiva la bolsa primero.'
                : 'Para recargarla, alguien con permiso tiene que reactivarla primero.'}
            </p>
          </div>
        )}

        <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm" style={{ color: 'var(--color-text-secondary)' }}>
          <span className="font-semibold" style={{ color: 'var(--color-text-primary)' }}>Descuenta:</span>
          {bolsa.conceptos.length === 0 ? '—' : bolsa.conceptos.map((c, i) => (
            <span key={c} className="inline-flex items-center gap-1">
              {CONCEPTO_BOLSA_LABEL[c as ConceptoBolsa] ?? c}
              {autogestionados.includes(c as ConceptoBolsa) && <StatusChip tone="neutral">Autogestionado</StatusChip>}
              {i < bolsa.conceptos.length - 1 && <span aria-hidden="true" style={{ color: 'var(--color-text-tertiary)' }}>·</span>}
            </span>
          ))}
        </p>

        {aviso && <div className="mt-3"><AvisoAutogestion texto={aviso} verClientes={hasPage(user, 'clients')} /></div>}
        {ofrecer && puedeEditar && (
          <AvisoRecuperar texto={ofrecer} onRevisar={() => setRecuperando(true)} onDescartar={() => setOfrecer(null)} />
        )}
      </FlitCard>

      <div className="flex flex-wrap items-end gap-4">
        <div className="w-full sm:w-56">
          <label htmlFor={idPeriodo} className="mb-1 block text-[11px] font-semibold" style={{ color: 'var(--color-text-primary)' }}>
            Periodo contable
          </label>
          <select id={idPeriodo} className={flitInp} value={periodo} aria-describedby={`${idPeriodo}-ayuda`}
            onChange={(e) => setPeriodo(e.target.value)}>
            {ultimosPeriodos(PERIODOS_OFRECIDOS).map((p) => <option key={p} value={p}>{etiquetaPeriodo(p)}</option>)}
          </select>
        </div>
        <label className="flex min-h-10 items-center gap-2 text-sm">
          <input type="checkbox" className="flit-focus" checked={verTodo} onChange={(e) => setVerTodo(e.target.checked)} />
          <span>Ver el libro completo (todos los periodos)</span>
        </label>
        <p id={`${idPeriodo}-ayuda`} className="w-full text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
          El desglose y el cierre son del periodo elegido. El saldo es siempre el acumulado.
        </p>
      </div>

      {errorLibro ? (
        <FlitCard>
          <p role="alert" className="text-sm" style={{ color: 'var(--kit-rojo-texto)' }}>
            No pudimos cargar los movimientos de la bolsa. Intenta de nuevo.
          </p>
          <GradientButton variant="secondary" type="button" className="mt-3"
            onClick={() => setNonce((n) => n + 1)}>
            Reintentar
          </GradientButton>
        </FlitCard>
      ) : (
        <>
          <BolsaExtracto bolsa={comoBolsaConRiesgo(bolsa)} extracto={extracto} movimientos={delPeriodo} periodo={periodo} />

          <BolsaAcciones
            companiaId={companiaId}
            bolsaId={bolsa.id}
            companiaNombre={nombreCompleto}
            periodo={periodo}
            periodoCerrado={periodoCerrado}
            cierres={cierres}
            movimientos={delPeriodo}
            saldoActual={bolsa.saldo}
            activa={bolsa.activa}
            onCrearBolsa={onCrearBolsa ?? undefined}
            onHecho={refrescarTodo}
          />

          <BolsaMovimientos
            companiaNombre={nombreCompleto}
            periodo={periodo}
            todosLosPeriodos={verTodo}
            movimientos={movimientos}
            error={null}
            onReintentar={() => setNonce((n) => n + 1)}
            onPedirLibroCompleto={() => setVerTodo(true)}
          />
        </>
      )}

      <ExpedienteDocumental companiaId={companiaId} activa={bolsa.activa} onBolsaCambio={onRefrescar} />

      {editando && (
        <BolsaForm bolsa={bolsa} onClose={() => setEditando(false)}
          onGuardada={() => { setEditando(false); setOfrecer('Se guardó la cobertura de la bolsa.'); onRefrescar(); }}
          onVerBolsa={(id) => { setEditando(false); onVerBolsa(id); }} />
      )}

      {cambioEstado && (
        <ModalEstadoBolsa bolsa={bolsa} hermanas={hermanas} restoreFocusRef={tituloRef}
          onReintentarHermanas={onReintentarHermanas}
          onVerBolsa={(id) => { setCambioEstado(false); onVerBolsa(id); }}
          onClose={() => setCambioEstado(false)}
          onHecho={() => { setCambioEstado(false); if (!bolsa.activa) setOfrecer('Se reactivó la bolsa.'); onRefrescar(); }} />
      )}

      {recuperando && (
        <RecuperarMovimientosModal bolsaId={bolsa.id} periodo={periodoActual()}
          onClose={() => setRecuperando(false)}
          onAplicado={() => { setOfrecer(null); setNonce((n) => n + 1); onRefrescar(); }} />
      )}
    </>
  );
}

// ─────────────────────────── Inactivar / Reactivar ───────────────────────────

/** Título de los modales de la bolsa: por su nombre propio si difiere de la compañía; si no, como antes. */
function tituloAccion(accion: string, bolsa: BolsaDetalleDto): string {
  const compania = bolsa.companiaNombre ?? bolsa.nombre;
  return bolsa.nombre === compania ? `${accion} la bolsa de ${compania}` : `${accion} la bolsa «${bolsa.nombre}» de ${compania}`;
}

/** Conceptos de `bolsa` que ya cubre otra bolsa ACTIVA de la compañía (pre-chequeo de reactivar, W7). */
function choquesDe(bolsa: BolsaDetalleDto, hermanas: BolsaResumenDto[]): SolapeBolsaDto[] {
  const out: SolapeBolsaDto[] = [];
  for (const c of bolsa.conceptos) {
    const otra = hermanas.find((h) => h.id !== bolsa.id && h.activa && h.conceptos.includes(c));
    if (otra) out.push({ concepto: c as ConceptoCosto, bolsaId: otra.id, bolsaNombre: otra.nombre });
  }
  return out;
}

function ModalEstadoBolsa({ bolsa, hermanas, restoreFocusRef, onReintentarHermanas, onVerBolsa, onClose, onHecho }: {
  bolsa: BolsaDetalleDto;
  hermanas: Hermanas;
  restoreFocusRef: React.RefObject<HTMLHeadingElement | null>;
  onReintentarHermanas: () => void;
  onVerBolsa: (bolsaId: string) => void;
  onClose: () => void;
  onHecho: () => void;
}) {
  const inactivar = bolsa.activa;
  const idMotivo = useId();
  const idAyuda = useId();
  const [motivo, setMotivo] = useState('');
  const [salio, setSalio] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 409 `concepto_en_otra_bolsa` al confirmar (carrera): pinta el mismo aviso de W7. */
  const [solapes409, setSolapes409] = useState<SolapeBolsaDto[] | null>(null);

  const largo = motivo.trim().length;
  const corto = largo < MOTIVO_MINIMO;
  const verbo = inactivar ? 'inactivar' : 'reactivar';
  // Solo reactivar choca. Mientras se revisan las hermanas, «Reactivar bolsa» espera; si la revisión falla, no bloquea.
  const revisando = !inactivar && hermanas.tipo === 'cargando';
  const choques = inactivar ? [] : solapes409 ?? (hermanas.tipo === 'lista' ? choquesDe(bolsa, hermanas.bolsas) : []);

  async function confirmar() {
    if (corto || enviando || revisando || choques.length > 0) return;
    setEnviando(true);
    setError(null);
    try {
      if (inactivar) await bolsasApi.inactivar(bolsa.id, motivo.trim());
      else await bolsasApi.reactivar(bolsa.id, motivo.trim());
      toastOk(inactivar ? 'Bolsa inactivada.' : 'Bolsa reactivada.');
      onHecho();
    } catch (e) {
      const { codigo, datos } = errorBolsa(e);
      if (codigo === CodigoErrorBolsa.YA_INACTIVA || codigo === CodigoErrorBolsa.YA_ACTIVA) {
        toast(`La bolsa ya estaba ${codigo === CodigoErrorBolsa.YA_INACTIVA ? 'inactiva' : 'activa'}; actualizamos la vista.`);
        onHecho();
        return;
      }
      if (codigo === CodigoErrorBolsa.CONCEPTO_EN_OTRA_BOLSA && solapesDe(datos).length > 0) {
        setSolapes409(solapesDe(datos));
        return;
      }
      setError(`No pudimos ${verbo} la bolsa. Intenta de nuevo.`);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <FlitModal title={tituloAccion(inactivar ? 'Inactivar' : 'Reactivar', bolsa)} onClose={onClose}
      restoreFocusRef={restoreFocusRef} cierreBloqueado={enviando}>
      {choques.length > 0 ? (
        <div className="flex flex-col gap-4">
          <AvisoChoqueReactivar choques={choques} onVerBolsa={onVerBolsa} />
          <div className="flex flex-wrap justify-end gap-2">
            <GradientButton variant="alerta" type="button" onClick={onClose}>Cancelar</GradientButton>
          </div>
        </div>
      ) : (
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void confirmar(); }}>
        <p className="text-sm" style={{ color: 'var(--color-text-secondary)' }}>
          {inactivar
            ? 'Mientras esté inactiva no recibe descuentos, recargas ni movimientos manuales. Lo ya asentado no cambia y puedes reactivarla cuando quieras.'
            : 'Vuelve a recibir descuentos, recargas y movimientos manuales desde ahora. Lo que se aplicó mientras estuvo inactiva no se descuenta.'}
        </p>
        {revisando && (
          <p role="status" className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
            Revisando los conceptos de las otras bolsas de la compañía…
          </p>
        )}
        {!inactivar && hermanas.tipo === 'error' && (
          <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
            No pudimos revisar las otras bolsas de la compañía. Puedes intentarlo igual: si algún concepto choca, te lo diremos.{' '}
            <button type="button" className={ENLACE} style={{ color: 'var(--color-action)' }} onClick={onReintentarHermanas}>
              Reintentar
            </button>
          </p>
        )}
        <div>
          <label htmlFor={idMotivo} className="mb-1 block text-[11px] font-semibold" style={{ color: 'var(--color-text-primary)' }}>
            Motivo *
          </label>
          <textarea id={idMotivo} rows={3} maxLength={1000} className={`${flitInp} h-auto py-2`} value={motivo}
            aria-describedby={idAyuda} onChange={(e) => setMotivo(e.target.value)} onBlur={() => setSalio(true)} />
          <div id={idAyuda} className="mt-1 flex flex-wrap justify-between gap-2 text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
            <span>Mínimo {MOTIVO_MINIMO} caracteres.</span>
            <span aria-live="polite">({Math.min(largo, MOTIVO_MINIMO)}/{MOTIVO_MINIMO})</span>
          </div>
          {salio && corto && largo > 0 && (
            <p className="mt-1 text-xs" style={{ color: 'var(--kit-rojo-texto)' }}>
              Escribe un motivo de al menos {MOTIVO_MINIMO} caracteres.
            </p>
          )}
        </div>
        {error && <p role="alert" className="text-sm" style={{ color: 'var(--kit-rojo-texto)' }}>{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <GradientButton variant="alerta" type="button" onClick={onClose} disabled={enviando}>
            Cancelar
          </GradientButton>
          <GradientButton type="submit" disabled={corto || enviando || revisando}
            aria-describedby={idAyuda}>
            {enviando
              ? (inactivar ? 'Inactivando…' : 'Reactivando…')
              : (inactivar ? 'Inactivar bolsa' : 'Reactivar bolsa')}
          </GradientButton>
        </div>
      </form>
      )}
    </FlitModal>
  );
}

/** W7: reactivar no se ofrece mientras otra bolsa activa de la compañía cubra alguno de sus conceptos. */
function AvisoChoqueReactivar({ choques, onVerBolsa }: { choques: SolapeBolsaDto[]; onVerBolsa: (bolsaId: string) => void }) {
  const verEsa = (bolsaId: string) => (
    <button type="button" className={ENLACE} style={{ color: 'var(--color-action)' }} onClick={() => onVerBolsa(bolsaId)}>
      Ver esa bolsa
    </button>
  );
  return (
    <div role="alert" data-testid="aviso-choque-reactivar" className="flex items-start gap-2 rounded-lg border px-3 py-2 text-sm"
      style={{ borderColor: 'var(--color-border)', background: 'var(--color-surface)', color: 'var(--kit-rojo-texto)' }}>
      <Icono nombre="exclamacion" size={16} className="mt-0.5 shrink-0" />
      {choques.length === 1 ? (
        <p className="min-w-0">
          No puedes reactivarla mientras {CONCEPTO_BOLSA_LABEL[choques[0].concepto]} esté en otra bolsa activa de la compañía:
          {' '}«{choques[0].bolsaNombre}». Quítalo de esa bolsa o inactívala, y vuelve aquí.{' '}{verEsa(choques[0].bolsaId)}
        </p>
      ) : (
        <div className="min-w-0">
          <p>No puedes reactivarla: estos conceptos ya los cubren otras bolsas activas de la compañía.</p>
          <ul className="mt-1 list-disc pl-5">
            {choques.map((c) => (
              <li key={c.concepto}>{CONCEPTO_BOLSA_LABEL[c.concepto]} — en «{c.bolsaNombre}» · {verEsa(c.bolsaId)}</li>
            ))}
          </ul>
          <p className="mt-1">Quítalos de esas bolsas o inactívalas, y vuelve aquí.</p>
        </div>
      )}
    </div>
  );
}
