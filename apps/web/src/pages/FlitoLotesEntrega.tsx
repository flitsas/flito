// FLITO — Módulo «Entregas a FLIT 2» (Épica #14782, ADR-0057; PR3 UX `docs/ux/epica-14782-modulo-entregas-flit2.md`).
//
// FLITO arma el lote y muestra un texto copiable; el operador lo pega en FLIT 2 › Trámites › Cambio masivo a entregado
// y FLIT 2 aplica `asignado → entregado`. La lectura incremental de FLIT 2 trae el estado de vuelta y FLITO concilia.
// FLITO no escribe estado en FLIT 2.
//
// Rutas (App.tsx, `flito_tramites` + `tramites.lotes.ver`, con entrada propia en el menú): `/flito/tramites/lotes` (el
// módulo: «Listos para entregar» con la única primaria «Generar lote» y, debajo, «Lotes enviados») y
// `/flito/tramites/lotes/:loteId` (el lote: cabecera, KPIs, texto copiable solo con el lote abierto —cerrado, un aviso—, «Anular lote» y sus pendientes). `loteId`
// es un uuid opaco: sin PII en la URL. La raíz es de Operaciones: con enlace (`tipoEnlace !== 'ninguno'`, o aún sin
// saberse) falla cerrado con un aviso, sin listos ni lotes (R8). Generar navega al lote, sin toast: su cabecera ya lo dice. Cada bloque tiene sus cuatro estados. «Anular lote» (R2) confirma DENTRO de la
// pantalla (nunca `confirm()`) y solo existe con el lote abierto y `tramites.lotes.generar`.
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { VIGENCIA_LOTE_DIAS, type LoteDetalle, type SeleccionLote } from '@operaciones/shared-types';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import PageHeaderCard from '../components/flit/PageHeaderCard';
import GradientButton, { claseBoton } from '../components/flit/GradientButton';
import InlineAlert from '../components/flit/InlineAlert';
import KpiCard from '../components/flit/KpiCard';
import StatusChip from '../components/flit/StatusChip';
import { FlitCard } from '../components/flit/flitPageKit';
import { toastOk } from '../components/flit/ToastFlito';
import TextoLote from '../components/flito/lotes/TextoLote';
import TablaLotesEnviados from '../components/flito/lotes/TablaLotesEnviados';
import TablaPendientesLote from '../components/flito/lotes/TablaPendientesLote';
import TablaListosLote from '../components/flito/lotes/TablaListosLote';
import ModalGenerarLote from '../components/flito/lotes/ModalGenerarLote';
import { chipEstadoLote, fechaHoraCorta, textoVence } from '../components/flito/lotes/formatoLote';

const MIGA = [{ etiqueta: 'Entregas a FLIT 2', to: '/flito/tramites/lotes' }];
const FRASE_FLIT2 = 'Cópialo y pégalo en FLIT 2 › Trámites › Cambio masivo a entregado. FLITO no cambia el estado: lo hace FLIT 2.';

/** Copy del fallo de «Anular lote»: nunca el error crudo. 409 = el lote ya se cerró (aplicado, vencido o anulado). */
function copyFalloAnular(e: unknown): string {
  if (e instanceof ApiError && e.status === 409) return 'Este lote ya se cerró: no se puede anular. Actualizamos su estado.';
  if (e instanceof ApiError && e.status === 404) return 'Este lote ya no existe.';
  return 'No se pudo anular el lote. Intenta de nuevo.';
}

/** Lote cerrado (aplicado, vencido o anulado): no hay nada que pegar en FLIT 2 y el API ya manda `texto: ''`. */
function avisoLoteCerrado(estado: LoteDetalle['estado']): string {
  switch (estado) {
    case 'anulado': return 'Este lote está anulado: no se pega en FLIT 2. Sus trámites pendientes quedaron libres para otro lote.';
    case 'expirado': return 'Este lote venció: no se pega en FLIT 2. Sus trámites pendientes quedaron libres para otro lote.';
    case 'aplicado': return 'FLIT 2 ya aplicó este lote: no hay nada que pegar.';
    default: return 'Este lote ya se cerró: no se pega en FLIT 2.';
  }
}

export default function FlitoLotesEntrega() {
  const { loteId } = useParams<{ loteId?: string }>();
  const { hasFuncion, tipoEnlace } = useAuth();
  const puedeGenerar = hasFuncion('tramites.lotes.generar');
  const [recarga, setRecarga] = useState(0);
  const lote = useLote(loteId, recarga);

  if (!loteId) return <RaizEntregas puedeGenerar={puedeGenerar} sinEnlace={tipoEnlace === 'ninguno'} />;
  return (
    <div className="space-y-6">
      <DetalleLote lote={lote} puedeAnular={puedeGenerar} onCambio={() => setRecarga((n) => n + 1)} />
      <TablaLotesEnviados loteActivoId={loteId} recarga={recarga} />
      {/* Los pendientes necesitan el código y si el lote está abierto: salen del mismo detalle (cargando/error ya los pinta arriba). */}
      {lote.data && (
        <TablaPendientesLote loteId={loteId} codigo={lote.data.codigo} abierto={lote.data.abierto} recarga={recarga} />
      )}
    </div>
  );
}

/** Raíz del módulo: cabecera sin botones ni KPIs, «Listos para entregar» y «Lotes enviados». */
function RaizEntregas({ puedeGenerar, sinEnlace }: { puedeGenerar: boolean; sinEnlace: boolean }) {
  const navigate = useNavigate();
  const [generar, setGenerar] = useState<SeleccionLote | null>(null);
  return (
    <div className="space-y-6">
      <PageHeaderCard title="Entregas a FLIT 2" icono="flito-tramites" miga={[]}
        subtitle="Arma el lote con los trámites listos, pégalo en FLIT 2 y sigue cuánto ha aplicado." />
      {sinEnlace ? (
        <>
          <TablaListosLote puedeGenerar={puedeGenerar} onGenerar={setGenerar} />
          <TablaLotesEnviados loteActivoId={null} recarga={0} />
        </>
      ) : (
        <InlineAlert tono="info" titulo="Esta sección es de Operaciones: no está disponible para tu cuenta." />
      )}
      {generar && puedeGenerar && sinEnlace && (
        <ModalGenerarLote seleccion={generar} onCerrar={() => setGenerar(null)}
          onGenerado={(l) => { setGenerar(null); navigate(`/flito/tramites/lotes/${l.id}`); }} />
      )}
    </div>
  );
}

type EstadoLote = ReturnType<typeof useLote>;

/** Detalle del lote (con el texto). Sin `loteId` no pide nada. Al cambiar de lote, vuelve a «cargando». */
function useLote(loteId: string | undefined, recarga: number) {
  const [data, setData] = useState<LoteDetalle | null>(null);
  const [error, setError] = useState<'no_existe' | 'red' | null>(null);
  const [intento, setIntento] = useState(0);
  useEffect(() => { setData(null); }, [loteId]);
  useEffect(() => {
    if (!loteId) return undefined;
    let vivo = true;
    setError(null);
    api.get<LoteDetalle>(`/flito/lotes/${loteId}`)
      .then((l) => { if (vivo) setData(l); })
      .catch((e) => { if (vivo) setError(e instanceof ApiError && e.status === 404 ? 'no_existe' : 'red'); });
    return () => { vivo = false; };
  }, [loteId, recarga, intento]);
  return { data, error, reintentar: () => setIntento((n) => n + 1) };
}

function DetalleLote({ lote: estado, puedeAnular, onCambio }: {
  lote: EstadoLote; puedeAnular: boolean; onCambio: () => void;
}) {
  const { data: lote, error, reintentar } = estado;
  const volver = <Link to="/flito/tramites/lotes" className={claseBoton('secondary')}>Volver a Entregas a FLIT 2</Link>;

  if (error === 'no_existe') {
    return (
      <>
        <PageHeaderCard title="Lote no encontrado" icono="flito-tramites" miga={MIGA} actions={volver} />
        <InlineAlert tono="info" titulo="Este lote no existe.">
          <p className="m-0">Revisa el enlace o elige un lote de la tabla «Lotes enviados».</p>
        </InlineAlert>
      </>
    );
  }
  if (error && !lote) {
    return (
      <>
        <PageHeaderCard title="Lote para FLIT 2" icono="flito-tramites" miga={MIGA} actions={volver} />
        <InlineAlert tono="danger" titulo="No pudimos cargar el lote."
          accion={<button type="button" className={claseBoton('secondary', 'sm')} onClick={reintentar}>Reintentar</button>}>
          <p className="m-0">Revisa tu conexión y vuelve a intentarlo.</p>
        </InlineAlert>
      </>
    );
  }
  if (!lote) {
    return (
      <div role="status" aria-label="Cargando el lote" data-kit="esqueleto" className="space-y-3">
        <div className="kit-esqueleto h-28 w-full" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="kit-esqueleto h-24" />)}</div>
        <div className="kit-esqueleto h-48 w-full" />
      </div>
    );
  }

  const chip = chipEstadoLote(lote);
  const titulo = lote.abierto ? `Lote ${lote.codigo} listo para FLIT 2` : `Lote ${lote.codigo}`;
  return (
    <>
      <PageHeaderCard title={titulo} icono="flito-tramites" miga={MIGA} subtitle={lote.abierto ? FRASE_FLIT2 : undefined}
        detalle={(
          <span className="flex flex-wrap items-center gap-2 text-sm text-[color:var(--color-text-secondary)]">
            <StatusChip tono={chip.tono}>{chip.texto}</StatusChip>
            <span>Creado {fechaHoraCorta(lote.creadoEn).toLowerCase()} por {lote.creadoPor}</span>
            {lote.estado === 'anulado' && lote.anuladoPor && <span>· Anulado por {lote.anuladoPor}</span>}
          </span>
        )}
        actions={volver} />

      <section aria-label="Resumen del lote" className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <KpiCard label="Trámites" value={lote.nItems} hint={lote.nAplicados > 0 ? `${lote.nAplicados} ya en Entregado` : 'Ninguno aplicado aún'} icono="flito-tramites" />
        <KpiCard label="Compañías" value={lote.nCompanias} hint={lote.nCompanias > 1 ? 'Lo pega un SuperAdmin de FLIT 2' : 'Una sola compañía'} />
        <KpiCard label="Vence" value={textoVence(lote)} hint={`Vigencia de ${VIGENCIA_LOTE_DIAS} días desde que se generó`} />
      </section>

      {lote.abierto && lote.nCompanias > 1 && (
        <InlineAlert tono="info" titulo={`Mezcla ${lote.nCompanias} compañías: debe pegarlo un SuperAdmin de FLIT 2.`}>
          <p className="m-0">Un lote de una sola compañía lo puede pegar un usuario de esa compañía con el permiso de cambio masivo.</p>
        </InlineAlert>
      )}

      {/* El texto copiable y su instrucción de pegado solo existen con el lote abierto: un lote cerrado no se pega en
          FLIT 2 (ocultar solo «Copiar» no basta, el texto se copiaría a mano). Cerrado → aviso persistente, sin toast. */}
      {lote.abierto ? (
        <FlitCard className="space-y-4">
          <TextoLote codigo={lote.codigo} texto={lote.texto} lineas={lote.nItems} />
          <p className="m-0 text-sm text-[color:var(--color-text-secondary)]">
            FLIT 2 aplica el lote: los trámites que no pueda pasar a Entregado (por ejemplo, con firmas pendientes) quedan
            pendientes aquí. Si a los {VIGENCIA_LOTE_DIAS} días siguen pendientes, el lote vence y quedan libres para otro.
          </p>
          {puedeAnular && <AnularLote lote={lote} onAnulado={onCambio} />}
        </FlitCard>
      ) : (
        <InlineAlert tono="info" titulo={avisoLoteCerrado(lote.estado)} />
      )}
    </>
  );
}

/** R2: «Anular lote», secundaria; la confirmación se abre en la propia tarjeta (región con foco), nunca `confirm()`. */
function AnularLote({ lote, onAnulado }: { lote: LoteDetalle; onAnulado: () => void }) {
  const [confirmando, setConfirmando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const caja = useRef<HTMLDivElement>(null);
  const disparador = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (confirmando) caja.current?.focus(); }, [confirmando]);

  const cancelar = () => { setConfirmando(false); setError(null); requestAnimationFrame(() => disparador.current?.focus()); };
  const anular = async () => {
    setOcupado(true); setError(null);
    try {
      await api.post(`/flito/lotes/${lote.id}/anular`, {});
      toastOk(`${lote.codigo} anulado. Sus trámites pendientes quedaron libres.`, { id: 'lote-anulado' });
      setConfirmando(false);
      onAnulado();
    } catch (e) {
      setError(copyFalloAnular(e));
      if (e instanceof ApiError && e.status === 409) onAnulado();
    } finally { setOcupado(false); }
  };

  if (!confirmando) {
    return (
      <div className="flex flex-wrap justify-end">
        <button ref={disparador} type="button" className={claseBoton('secondary')} data-variante="secundario" onClick={() => setConfirmando(true)}>Anular lote</button>
      </div>
    );
  }
  return (
    <div ref={caja} tabIndex={-1} role="group" aria-labelledby="anular-lote-titulo" data-testid="confirmar-anular-lote"
      className="space-y-3 rounded-[9px] border border-[color:var(--color-border)] p-4 outline-none focus-visible:outline-2 focus-visible:outline-[color:var(--kit-azul)]">
      <p id="anular-lote-titulo" className="m-0 font-semibold text-[color:var(--color-text-primary)]">¿Anular {lote.codigo}?</p>
      <p className="m-0 text-sm text-[color:var(--color-text-secondary)]">
        {lote.nPendientes === 1
          ? 'El trámite pendiente queda libre para otro lote.'
          : `Los ${lote.nPendientes} trámites pendientes quedan libres para otro lote.`} Si ya pegaste el lote en FLIT 2, anularlo aquí no lo detiene allá.
      </p>
      {error && <p role="alert" className="m-0 text-sm text-[color:var(--flit-danger-ink)]">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <GradientButton variant="secondary" disabled={ocupado} onClick={cancelar}>Cancelar</GradientButton>
        <GradientButton variant="alerta" ocupado={ocupado} onClick={() => void anular()}>Sí, anular {lote.codigo}</GradientButton>
      </div>
    </div>
  );
}
