// Recuperar los movimientos del mes de una bolsa (Bug #15068, ítems 2-3).
//
// Vista previa (qué se descontaría y qué no, y por qué) → confirmación explícita del monto → aplicación por
// tandas hasta agotar los pendientes, con un resumen acumulado. Sirve a bolsas de tránsito y de compañía: el
// servidor decide por la bolsa. Nada se aplica sin el clic del usuario.

import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  RecuperacionAplicarDto, RecuperacionFilaDto, RecuperacionPreviewDto,
} from '@operaciones/shared-types';
import { bolsasApi } from '../../lib/api';
import { errorBolsa, etiquetaPeriodo, fechaDia, pesos } from '../../lib/bolsas';
import FlitModal from '../flit/FlitModal';
import StatusChip from '../flit/StatusChip';
import { FlitEmpty, FlitTable, FlitTh, FlitTr } from '../flit/flitPageKit';
import GradientButton from '../flit/GradientButton';

const POR_PAGINA = 20;
const POR_TANDA = 100;

/** Códigos de motivo de la API → copy claro. Un código que no conocemos cae al texto genérico. */
const MOTIVO: Record<string, string> = {
  antes_del_corte: 'Es anterior a la fecha de corte de las bolsas.',
  sin_compania: 'El trámite no tiene compañía.',
  sin_organismo: 'El trámite no tiene organismo de tránsito.',
  sin_bolsa: 'No hay una bolsa que cubra este caso.',
  inactiva: 'La bolsa está inactiva.',
  concepto_no_cubierto: 'La bolsa no cubre este concepto.',
  cubierto_por_liquidacion: 'Ya se descontó con la liquidación.',
  cubierto_por_conciliacion: 'Ya se descontó con la conciliación.',
  no_es_pago: 'No es un pago.',
  autogestionado: 'La compañía gestiona este concepto por su cuenta.',
  otra_bolsa: 'Le corresponde a otra bolsa.',
  sin_movimiento: 'No genera ningún movimiento.',
};
const motivoTexto = (m: string | null): string => (m ? (MOTIVO[m] ?? 'No se puede descontar de esta bolsa.') : '');

function copyError(e: unknown, aplicando: boolean): string {
  const { status, codigo } = errorBolsa(e);
  if (codigo === 'bolsa_inactiva') return 'Activa la bolsa para recuperar movimientos.';
  if (status === 403) return 'No tienes permiso para recuperar movimientos de esta bolsa.';
  return aplicando
    ? 'No pudimos aplicar los movimientos. Revisa la bolsa antes de reintentar: lo ya aplicado no se repite.'
    : 'No pudimos revisar los movimientos del mes. Intenta de nuevo.';
}

interface Acumulado { aplicados: number; omitidos: number; errores: number; valorAplicado: number; pendientes: number }
const CERO: Acumulado = { aplicados: 0, omitidos: 0, errores: 0, valorAplicado: 0, pendientes: 0 };

interface Props {
  bolsaId: string;
  periodo: string;
  onClose: () => void;
  /** Se llama tras aplicar algo, para refrescar saldo y movimientos de la bolsa. */
  onAplicado: () => void;
}

export default function RecuperarMovimientosModal({ bolsaId, periodo, onClose, onAplicado }: Props) {
  const [pagina, setPagina] = useState(1);
  const [prev, setPrev] = useState<RecuperacionPreviewDto | null>(null);
  const [errorPrev, setErrorPrev] = useState<string | null>(null);
  const [reintento, setReintento] = useState(0);
  const [confirmando, setConfirmando] = useState(false);
  const [aplicando, setAplicando] = useState(false);
  const [errorAplicar, setErrorAplicar] = useState<string | null>(null);
  const [acum, setAcum] = useState<Acumulado | null>(null);
  const enCurso = useRef(false);

  useEffect(() => {
    if (acum && acum.pendientes === 0) return;
    let vigente = true;
    setErrorPrev(null);
    bolsasApi.recuperarPreview(bolsaId, { pagina, limite: POR_PAGINA })
      .then((r) => { if (vigente) setPrev(r); })
      .catch((e) => { if (vigente) setErrorPrev(copyError(e, false)); });
    return () => { vigente = false; };
    // `acum` solo decide si se vuelve a pedir la vista previa tras terminar; no es una dependencia de carga.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bolsaId, pagina, reintento]);

  const aplicar = useCallback(async () => {
    if (enCurso.current) return;
    enCurso.current = true;
    setAplicando(true);
    setErrorAplicar(null);
    let total: Acumulado = acum ?? CERO;
    try {
      // Una tanda a la vez hasta agotar los pendientes; se muestra el avance acumulado en cada vuelta.
      for (;;) {
        const r: RecuperacionAplicarDto = await bolsasApi.recuperarAplicar(bolsaId, { limite: POR_TANDA });
        total = {
          aplicados: total.aplicados + r.aplicados,
          omitidos: total.omitidos + r.omitidos,
          errores: total.errores + r.errores,
          valorAplicado: total.valorAplicado + r.valorAplicado,
          pendientes: r.pendientes,
        };
        setAcum(total);
        // Sin avance (todo omitido o con error) no se insiste: evita un ciclo infinito.
        if (r.pendientes === 0 || r.aplicados === 0) break;
      }
      setConfirmando(false);
      onAplicado();
    } catch (e) {
      if (total.aplicados > 0) onAplicado();
      setErrorAplicar(copyError(e, true));
    } finally {
      enCurso.current = false;
      setAplicando(false);
    }
  }, [acum, bolsaId, onAplicado]);

  const titulo = `Recuperar movimientos de ${etiquetaPeriodo(periodo)}`;
  const terminado = acum !== null && (acum.pendientes === 0 || acum.aplicados === 0) && !aplicando;

  return (
    <FlitModal title={titulo} onClose={onClose} wide cierreBloqueado={aplicando}>
      <div className="space-y-4">
        {terminado && acum && (
          <div role="status" aria-live="polite" className="rounded-lg border px-3 py-2 text-sm"
            style={{ borderColor: 'var(--color-border)', background: 'var(--color-surface)' }}>
            <p className="font-semibold">
              {acum.aplicados === 0 ? 'No se aplicó ningún movimiento.' : `Se aplicaron ${acum.aplicados} movimientos por ${pesos(acum.valorAplicado)}.`}
            </p>
            <p style={{ color: 'var(--color-text-secondary)' }}>
              Aplicados: {acum.aplicados} · Omitidos: {acum.omitidos} · Con error: {acum.errores}
            </p>
            {acum.pendientes > 0 && (
              <p style={{ color: 'var(--color-text-secondary)' }}>
                Quedan {acum.pendientes} comprobantes sin procesar. Vuelve a abrir esta ventana para revisarlos.
              </p>
            )}
          </div>
        )}

        {aplicando && (
          <p role="status" aria-live="polite" className="text-sm" style={{ color: 'var(--color-text-secondary)' }}>
            Aplicando… {acum ? `${acum.aplicados} aplicados hasta ahora${acum.pendientes > 0 ? `, faltan ${acum.pendientes}` : ''}.` : ''}
          </p>
        )}
        {errorAplicar && <p role="alert" className="text-sm" style={{ color: 'var(--kit-rojo-texto)' }}>{errorAplicar}</p>}

        {!terminado && (errorPrev ? (
          <div>
            <p role="alert" className="text-sm" style={{ color: 'var(--kit-rojo-texto)' }}>{errorPrev}</p>
            <GradientButton variant="secondary" type="button" className="mt-3" onClick={() => setReintento((n) => n + 1)}>
              Reintentar
            </GradientButton>
          </div>
        ) : prev === null ? (
          <p role="status" className="text-sm" style={{ color: 'var(--color-text-tertiary)' }}>Revisando los comprobantes del mes…</p>
        ) : prev.candidatos === 0 ? (
          <FlitEmpty>No hay comprobantes del mes pendientes de descontar en esta bolsa.</FlitEmpty>
        ) : (
          <Previa prev={prev} pagina={pagina} onPagina={setPagina} />
        ))}

        {!terminado && prev && !prev.bolsaActiva && (
          <p role="alert" className="text-sm" style={{ color: 'var(--kit-rojo-texto)' }}>Activa la bolsa para recuperar movimientos.</p>
        )}

        {confirmando && prev && (
          <p role="alert" className="rounded-lg border px-3 py-2 text-sm font-semibold"
            style={{ borderColor: 'var(--color-border)', background: 'var(--color-surface)' }}>
            Se descontarán {pesos(prev.valorAplicable)} de la bolsa en {prev.aplicables} movimientos. Esta acción no se puede deshacer
            desde aquí; una corrección es un movimiento nuevo.
          </p>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2">
          <GradientButton variant="secondary" type="button" onClick={onClose} disabled={aplicando}>
            {terminado ? 'Cerrar' : 'Cancelar'}
          </GradientButton>
          {!terminado && prev && prev.aplicables > 0 && prev.bolsaActiva && (
            confirmando ? (
              <GradientButton type="button" disabled={aplicando} onClick={() => { void aplicar(); }}>
                {aplicando ? 'Aplicando…' : `Confirmar: descontar ${pesos(prev.valorAplicable)}`}
              </GradientButton>
            ) : (
              <GradientButton type="button" onClick={() => setConfirmando(true)}>
                Aplicar {prev.aplicables} movimientos
              </GradientButton>
            )
          )}
        </div>
      </div>
    </FlitModal>
  );
}

function Previa({ prev, pagina, onPagina }: { prev: RecuperacionPreviewDto; pagina: number; onPagina: (p: number) => void }) {
  const paginas = Math.max(1, Math.ceil(prev.candidatos / prev.limite));
  return (
    <>
      <p className="text-sm" style={{ color: 'var(--color-text-secondary)' }} aria-live="polite">
        {prev.candidatos} comprobantes revisados · {prev.aplicables} se pueden aplicar por {pesos(prev.valorAplicable)} ·{' '}
        {prev.omitidos} se omiten.
      </p>
      {prev.truncado && (
        <p role="status" className="text-[12px]" style={{ color: 'var(--color-text-tertiary)' }}>
          Hay más comprobantes de los que se revisan de una vez: los conteos son parciales. Tras aplicar, vuelve a revisar.
        </p>
      )}
      <FlitTable label="Comprobantes del mes pendientes de descontar">
        <thead>
          <tr>
            <FlitTh>Trámite</FlitTh>
            <FlitTh>Concepto</FlitTh>
            <FlitTh className="!text-right">Valor</FlitTh>
            <FlitTh>Aplicado el</FlitTh>
            <FlitTh>Resultado</FlitTh>
          </tr>
        </thead>
        <tbody>
          {prev.filas.map((f: RecuperacionFilaDto) => (
            <FlitTr key={f.comprobanteId}>
              <td className="px-4 py-2 text-sm tabular-nums">{f.placa ?? f.idFlit ?? '—'}</td>
              <td className="px-4 py-2 text-sm">{f.concepto}</td>
              <td className="whitespace-nowrap px-4 py-2 text-right text-sm tabular-nums">{pesos(f.valor)}</td>
              <td className="whitespace-nowrap px-4 py-2 text-sm">{fechaDia(f.aplicadoEn)}</td>
              <td className="px-4 py-2 text-sm">
                {f.resultado === 'aplicable'
                  ? <StatusChip tone="success">Se aplicará</StatusChip>
                  : <><StatusChip tone="neutral">Se omite</StatusChip>
                      <div className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>{motivoTexto(f.motivo)}</div></>}
              </td>
            </FlitTr>
          ))}
        </tbody>
      </FlitTable>
      {paginas > 1 && (
        <div className="flex items-center justify-between gap-2 text-sm">
          <GradientButton variant="secondary" type="button" disabled={pagina <= 1} onClick={() => onPagina(pagina - 1)}>Anterior</GradientButton>
          <span>Página {pagina} de {paginas}</span>
          <GradientButton variant="secondary" type="button" disabled={pagina >= paginas} onClick={() => onPagina(pagina + 1)}>Siguiente</GradientButton>
        </div>
      )}
    </>
  );
}
