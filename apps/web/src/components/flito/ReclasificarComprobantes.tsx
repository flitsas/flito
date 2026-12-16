// FLITO — Comprobantes · RECLASIFICAR el concepto de comprobantes ya aplicados (Bug #15068).
//
// Flujo: diálogo con el concepto nuevo → «Ver qué cambiará» (preview, no escribe) → confirmación con el
// monto → ejecución → resultado por fila. La regla de negocio es del servidor (mes vigente, bolsas,
// reaplicación); aquí solo se pide, se confirma y se pinta. Los omitidos y fallidos quedan seleccionados.

import { useEffect, useRef, useState } from 'react';
import {
  CONCEPTO_COSTO_LABEL, CONCEPTOS_COSTO, type ConceptoCosto, type MotivoOmisionDescuento,
  type ReclasificarPreviewDto, type ResultadoReclasificarDto,
} from '@operaciones/shared-types';
import { ApiError } from '../../lib/api';
import { comprobantesApi } from '../../lib/comprobantesApi';
import { pesosComprobante } from '../../lib/comprobantes';
import FlitModal from '../flit/FlitModal';
import GradientButton from '../flit/GradientButton';
import { FlitCard, FlitTable, FlitTh, FlitTr, flitInp } from '../flit/flitPageKit';
import { Icono } from '../flit/kit/Icono';

const MOTIVO_PENDIENTE = 'El comprobante quedó pendiente: vuelve a aplicarlo.';
const AVISO_SERVICIOS = 'Los pagos de servicios adicionales se cambian uno a uno desde el detalle.';
const ROTULO_FILA: Record<string, string> = { reclasificado: 'Reclasificado', omitido: 'Omitido', fallido: 'No se pudo' };
const ALCANCE_LABEL: Record<string, string> = { compania: 'Compañía', transito: 'Tránsito' };
const OMISION_LABEL: Record<MotivoOmisionDescuento, string> = {
  antes_del_corte: 'es anterior al corte de la bolsa',
  sin_compania: 'el trámite no tiene compañía',
  sin_organismo: 'el trámite no tiene organismo',
  sin_bolsa: 'no hay una bolsa que lo cubra',
  inactiva: 'la bolsa está inactiva',
  concepto_no_cubierto: 'la bolsa no cubre este concepto',
  cubierto_por_liquidacion: 'ya está cubierto por una liquidación',
  cubierto_por_conciliacion: 'ya está cubierto por una conciliación',
  no_es_pago: 'el documento no es un pago',
  autogestionado: 'es autogestionado y no descuenta de la bolsa',
};

type Fase = 'preview' | 'ejecutar';

function copyError(e: unknown, fase: Fase): string {
  if (e instanceof ApiError) {
    if (e.status === 403) return 'Tu usuario no tiene permiso para cambiar el concepto de comprobantes.';
    if (e.status === 429) return 'Hay demasiadas solicitudes seguidas. Espera un momento y vuelve a intentarlo.';
    if (e.status === 400) return 'La selección o el concepto no son válidos. Revísalos e inténtalo de nuevo.';
  }
  return fase === 'preview'
    ? 'No se pudo calcular qué cambiaría. Revisa tu conexión e inténtalo de nuevo.'
    : 'No se pudo cambiar el concepto. Revisa tu conexión e inténtalo de nuevo; la selección se conserva.';
}

const Motivo = ({ texto }: { texto: string | null }) => (texto === MOTIVO_PENDIENTE
  ? <strong className="font-semibold" style={{ color: 'var(--kit-rojo-texto)' }}>{texto}</strong>
  : <>{texto ?? '—'}</>);

interface Props {
  /** `null` = diálogo cerrado. `conceptoInicial` viene de la sugerencia de una fila. */
  peticion: { conceptoInicial: ConceptoCosto | '' } | null;
  ids: string[];
  nombreDe: (id: string) => string;
  onCerrar: () => void;
  /** Ids que no se reclasificaron (omitidos/fallidos): la página los deja seleccionados y refresca la lista. */
  onResultado: (idsPendientes: string[]) => void;
}

export default function ReclasificarComprobantes({ peticion, ids, nombreDe, onCerrar, onResultado }: Props) {
  const [concepto, setConcepto] = useState<ConceptoCosto | ''>('');
  const [preview, setPreview] = useState<ReclasificarPreviewDto | null>(null);
  const [calculando, setCalculando] = useState(false);
  const [ejecutando, setEjecutando] = useState(false);
  const [errorPreview, setErrorPreview] = useState('');
  const [fallo, setFallo] = useState<{ concepto: ConceptoCosto; ids: string[]; texto: string } | null>(null);
  const [resultado, setResultado] = useState<{ r: ResultadoReclasificarDto; preview: ReclasificarPreviewDto | null } | null>(null);
  const enCurso = useRef(false);

  const abierto = peticion !== null;
  useEffect(() => {
    if (peticion) { setConcepto(peticion.conceptoInicial); setPreview(null); setErrorPreview(''); }
  }, [peticion]);

  const n = ids.length;
  const esServicios = concepto === 'servicios_adicionales';
  const reclasificables = preview?.resumen.reclasificables ?? 0;

  const cambiarConcepto = (c: ConceptoCosto | '') => { setConcepto(c); setPreview(null); setErrorPreview(''); };

  const verPreview = async () => {
    if (enCurso.current || !concepto || esServicios || n === 0) return;
    enCurso.current = true; setCalculando(true); setErrorPreview('');
    try { setPreview(await comprobantesApi.reclasificarPreview(ids, concepto)); }
    catch (e) { setPreview(null); setErrorPreview(copyError(e, 'preview')); }
    finally { enCurso.current = false; setCalculando(false); }
  };

  const ejecutar = async (c: ConceptoCosto, lote: string[], pv: ReclasificarPreviewDto | null) => {
    if (enCurso.current || lote.length === 0) return;
    enCurso.current = true; setEjecutando(true); setFallo(null);
    try {
      const r = await comprobantesApi.reclasificar(lote, c);
      setResultado({ r, preview: pv });
      onCerrar();
      onResultado(r.filas.filter((f) => f.resultado !== 'reclasificado').map((f) => f.id));
    } catch (e) {
      onCerrar();
      setFallo({ concepto: c, ids: lote, texto: copyError(e, 'ejecutar') });
    } finally { enCurso.current = false; setEjecutando(false); }
  };

  const etiquetaFila = (id: string): string => {
    const p = (resultado?.preview ?? preview)?.filas.find((f) => f.id === id);
    const ref = p?.placa ?? p?.idFlit;
    return ref ? `${ref} · ${nombreDe(id)}` : nombreDe(id);
  };

  const r = resultado?.r ?? null;
  const problemas = r ? r.filas.filter((f) => f.resultado !== 'reclasificado').length : 0;

  return (
    <>
      {fallo && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3 text-sm"
          style={{ borderColor: 'var(--color-border)', background: 'var(--color-surface-elevated)' }}>
          <span className="min-w-0 flex-1 text-[color:var(--kit-rojo-texto)]">{fallo.texto}</span>
          <GradientButton variant="secondary" ocupado={ejecutando} onClick={() => void ejecutar(fallo.concepto, fallo.ids, null)}>
            {ejecutando ? 'Cambiando…' : 'Reintentar'}
          </GradientButton>
          <button type="button" aria-label="Cerrar el aviso" onClick={() => setFallo(null)} className="kit-aviso__cerrar">
            <Icono nombre="cerrar" size={16} />
          </button>
        </div>
      )}

      {r && (
        <FlitCard className="flex flex-col gap-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div role="status" aria-live="polite" className="text-sm" style={{ color: 'var(--color-text-primary)' }}>
              <p className="m-0 font-semibold">Resultado del cambio de concepto</p>
              <p className="m-0 mt-1">
                {r.resumen.solicitados} solicitados · {r.resumen.reclasificados} reclasificados · {r.resumen.omitidos} omitidos · {r.resumen.fallidos} fallidos
              </p>
              {problemas > 0 && (
                <p className="m-0 mt-1" style={{ color: 'var(--color-text-secondary)' }}>
                  Los {problemas} que no se reclasificaron siguen seleccionados para que los revises.
                </p>
              )}
            </div>
            <button type="button" aria-label="Cerrar el resultado" onClick={() => setResultado(null)} className="kit-aviso__cerrar">
              <Icono nombre="cerrar" size={16} />
            </button>
          </div>
          {r.filas.length > 0 && (
            <FlitTable label="Resultado del cambio de concepto por comprobante">
              <thead>
                <tr><FlitTh estrecha>Comprobante</FlitTh><FlitTh estrecha>Resultado</FlitTh><FlitTh estrecha>Detalle</FlitTh></tr>
              </thead>
              <tbody>
                {r.filas.map((f) => (
                  <FlitTr key={f.id}>
                    <td className="px-3 py-2 align-top text-sm"><span className="block max-w-[16rem] truncate" title={etiquetaFila(f.id)}>{etiquetaFila(f.id)}</span></td>
                    <td className="px-3 py-2 align-top text-sm whitespace-nowrap">{ROTULO_FILA[f.resultado] ?? f.resultado}</td>
                    <td className="px-3 py-2 align-top text-sm" style={{ color: 'var(--color-text-secondary)' }}>
                      <Motivo texto={f.motivo} />
                      {f.descuentos.length > 0 && (
                        <ul className="m-0 list-none p-0">
                          {f.descuentos.map((d) => (
                            <li key={d.movimientoId}>Descontó {pesosComprobante(d.valor)} · bolsa de {ALCANCE_LABEL[d.alcance] ?? d.alcance}</li>
                          ))}
                        </ul>
                      )}
                      {f.descuentosOmitidos.length > 0 && (
                        <ul className="m-0 list-none p-0">
                          {f.descuentosOmitidos.map((o) => (
                            <li key={`${o.alcance}-${o.motivo}`}>Sin descuento en bolsa de {ALCANCE_LABEL[o.alcance] ?? o.alcance}: {OMISION_LABEL[o.motivo] ?? 'no aplica'}</li>
                          ))}
                        </ul>
                      )}
                    </td>
                  </FlitTr>
                ))}
              </tbody>
            </FlitTable>
          )}
        </FlitCard>
      )}

      {abierto && (
        <FlitModal title={`Cambiar el concepto de ${n} ${n === 1 ? 'comprobante' : 'comprobantes'}`} onClose={onCerrar} wide cierreBloqueado={ejecutando || calculando}>
          <div className="flex flex-col gap-4 text-sm" style={{ color: 'var(--color-text-primary)' }}>
            <p className="m-0">FLITO desaplica cada comprobante y lo vuelve a aplicar con el concepto nuevo; si corresponde, mueve el descuento de las bolsas.</p>
            <label className="flex max-w-sm flex-col gap-1">
              <span className="font-medium">Nuevo concepto</span>
              <select className={`${flitInp} w-auto py-1.5`} value={concepto} disabled={calculando || ejecutando}
                onChange={(e) => cambiarConcepto(e.target.value as ConceptoCosto | '')}>
                <option value="">Elige un concepto</option>
                {CONCEPTOS_COSTO.map((c) => <option key={c} value={c}>{CONCEPTO_COSTO_LABEL[c]}</option>)}
              </select>
            </label>
            {esServicios && <p role="note" className="m-0" style={{ color: 'var(--color-text-secondary)' }}>{AVISO_SERVICIOS}</p>}
            <div>
              <GradientButton variant="secondary" disabled={!concepto || esServicios || ejecutando} ocupado={calculando} onClick={() => void verPreview()}>
                {calculando ? 'Calculando…' : 'Ver qué cambiará'}
              </GradientButton>
            </div>
            {errorPreview && (
              <div role="alert" className="flex flex-wrap items-center gap-3 text-[color:var(--kit-rojo-texto)]">
                <span>{errorPreview}</span>
                <GradientButton variant="secondary" onClick={() => void verPreview()}>Reintentar</GradientButton>
              </div>
            )}
            {preview && (
              <div className="flex flex-col gap-3">
                <p role="status" aria-live="polite" className="m-0 font-medium">
                  {preview.resumen.reclasificables} reclasificables · {preview.resumen.omitidos} omitidos · se descontarán {pesosComprobante(preview.resumen.valorADescontar)} de las bolsas
                </p>
                <FlitTable label="Vista previa del cambio de concepto">
                  <thead>
                    <tr><FlitTh estrecha>Comprobante</FlitTh><FlitTh estrecha>Concepto</FlitTh><FlitTh estrecha>Valor</FlitTh><FlitTh estrecha>Resultado</FlitTh></tr>
                  </thead>
                  <tbody>
                    {preview.filas.map((f) => (
                      <FlitTr key={f.id}>
                        <td className="px-3 py-2 align-top text-sm">{f.placa ?? f.idFlit ?? nombreDe(f.id)}</td>
                        <td className="px-3 py-2 align-top text-sm">
                          {f.conceptoActual ? CONCEPTO_COSTO_LABEL[f.conceptoActual] : '—'} → {CONCEPTO_COSTO_LABEL[f.conceptoNuevo]}
                        </td>
                        <td className="px-3 py-2 align-top text-sm whitespace-nowrap">{pesosComprobante(f.valor)}</td>
                        <td className="px-3 py-2 align-top text-sm" style={{ color: 'var(--color-text-secondary)' }}>
                          {f.resultado === 'reclasificable' ? 'Se reclasificará' : <>Se omitirá: <Motivo texto={f.motivo} /></>}
                          {f.bolsaDestino.length > 0 && (
                            <ul className="m-0 list-none p-0">
                              {f.bolsaDestino.map((b) => (
                                <li key={b.bolsaId}>Descuenta {pesosComprobante(b.valor)} de {b.nombre} ({ALCANCE_LABEL[b.alcance] ?? b.alcance})</li>
                              ))}
                            </ul>
                          )}
                        </td>
                      </FlitTr>
                    ))}
                  </tbody>
                </FlitTable>
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <GradientButton variant="secondary" disabled={ejecutando || calculando} onClick={onCerrar}>Cancelar</GradientButton>
              <GradientButton disabled={!preview || reclasificables === 0 || esServicios || calculando} ocupado={ejecutando}
                onClick={() => { if (concepto) void ejecutar(concepto, ids, preview); }}>
                {ejecutando ? 'Cambiando…' : `Cambiar concepto de ${reclasificables} ${reclasificables === 1 ? 'comprobante' : 'comprobantes'}`}
              </GradientButton>
            </div>
          </div>
        </FlitModal>
      )}
    </>
  );
}
