// Épica #15147 — Historial de correos procesados en «Desde Outlook».
// Paginación fija (sin scroll infinito). Celdas truncadas + `table-fixed` para no forzar
// scroll horizontal: el asunto y el remitente caben en el ancho de la página. Ninguna celda
// desborda a la vecina (`overflow-hidden`); la fecha va en dos líneas (día / hora).
// El resultado lleva el tono del chip y, si hubo PDF rechazados, sus motivos debajo (envuelven,
// no se truncan: deben leerse sin pasar el mouse).
import { useEffect, useState } from 'react';
import {
  HISTORIAL_OUTLOOK_LIMITE_DEFECTO,
  type HistorialCorreoOutlookDto,
} from '@operaciones/shared-types';
import GradientButton from '../../flit/GradientButton';
import InlineAlert from '../../flit/InlineAlert';
import Paginacion from '../../flit/Paginacion';
import StatusChip, { type ChipTone } from '../../flit/StatusChip';
import { FlitCard, FlitEmpty, FlitTable, FlitTh, FlitTr } from '../../flit/flitPageKit';
import { outlookApi } from '../../../lib/outlookApi';

const LIMITE = HISTORIAL_OUTLOOK_LIMITE_DEFECTO;
const td = 'px-3 py-2 align-top text-sm overflow-hidden';
const truncar = `${td} max-w-0 truncate`;
/** Correos procesados antes del 21-dic-2026: FLITO aún no guardaba remitente ni asunto. */
const SIN_DATO_TITULO = 'Procesado antes de que FLITO guardara remitente y asunto.';

const FMT_DIA = new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: 'short', year: 'numeric' });
const FMT_HORA = new Intl.DateTimeFormat('es-CO', { hour: '2-digit', minute: '2-digit' });

/** Día y hora por separado: en una sola línea («21 dic 2026, 9:28 a. m.») no cabe en la columna. El día se arma
 *  con las partes porque `es-CO` lo escribe largo («21 de dic de 2026») → «21 dic 2026». */
function fechaPartes(iso: string): { dia: string; hora: string } | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const parte = (t: Intl.DateTimeFormatPartTypes) => FMT_DIA.formatToParts(d).find((p) => p.type === t)?.value ?? '';
  return { dia: `${parte('day')} ${parte('month').replace(/\.$/, '')} ${parte('year')}`, hora: FMT_HORA.format(d) };
}

function CeldaFecha({ iso }: { iso: string }) {
  const p = fechaPartes(iso);
  if (!p) return <span style={{ color: 'var(--color-text-secondary)' }}>—</span>;
  return (
    <time dateTime={iso} className="block">
      <span className="block truncate" style={{ color: 'var(--color-text-primary)' }}>{p.dia}</span>
      <span className="block truncate text-xs" style={{ color: 'var(--color-text-secondary)' }}>{p.hora}</span>
    </time>
  );
}

/** Remitente o asunto: el valor truncado (completo en `title`) o «Sin dato» atenuado si no se guardó. */
function CeldaTexto({ valor }: { valor: string | null | undefined }) {
  const v = valor?.trim();
  return v ? (
    <td className={truncar} style={{ color: 'var(--color-text-primary)' }} title={v}>{v}</td>
  ) : (
    <td className={truncar} title={SIN_DATO_TITULO}>
      {/* Terciario y no secundario: en el kit 2026 el secundario es la misma tinta que el primario (no atenúa).
          Medido: ≈ 5,5:1 sobre la fila clara y ≈ 8:1 sobre la oscura → cumple 4.5:1. Poppins se sirve sin cara
          itálica y el kit pone `font-synthesis: none`: aquí se permite la oblicua sintética solo para este rótulo. */}
      <span className="italic [font-synthesis:style]" style={{ color: 'var(--color-text-tertiary)' }}>Sin dato</span>
    </td>
  );
}

const ETIQUETA_RESULTADO: Record<HistorialCorreoOutlookDto['resultado'], string> = {
  cargado: 'Cargado',
  rechazado: 'Rechazado',
  parcial: 'Parcial',
};

/** Todos cargados → éxito; todos rechazados → peligro; mezcla → advertencia. */
const TONO_RESULTADO: Record<HistorialCorreoOutlookDto['resultado'], ChipTone> = {
  cargado: 'success',
  rechazado: 'danger',
  parcial: 'warning',
};

/** Chip del resultado y, debajo, los motivos de los PDF rechazados (uno por línea, texto visible). */
function CeldaResultado({ resultado, motivos }: Pick<HistorialCorreoOutlookDto, 'resultado' | 'motivos'>) {
  const lista = motivos.filter((m) => m.trim());
  return (
    <td className={td}>
      <StatusChip tone={TONO_RESULTADO[resultado]}>{ETIQUETA_RESULTADO[resultado]}</StatusChip>
      {lista.length > 0 && (
        // Terciario: ≈ 5,5:1 en claro y ≈ 8:1 en oscuro (ver «Sin dato»). `break-words`: envuelve, no desborda.
        <ul aria-label="Motivo del rechazo" className="m-0 mt-1 list-none space-y-0.5 p-0 text-xs leading-snug break-words" style={{ color: 'var(--color-text-tertiary)' }}>
          {lista.map((m) => <li key={m}>{m}</li>)}
        </ul>
      )}
    </td>
  );
}

export default function HistorialOutlook() {
  const [desde, setDesde] = useState(0);
  const [nonce, setNonce] = useState(0);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(false);
  const [filas, setFilas] = useState<HistorialCorreoOutlookDto[]>([]);
  const [total, setTotal] = useState(0);

  useEffect(() => {
    let vivo = true;
    setCargando(true);
    setError(false);
    outlookApi.historial(LIMITE, desde)
      .then((r) => {
        if (!vivo) return;
        setFilas(r.items);
        setTotal(r.total);
      })
      .catch(() => { if (vivo) setError(true); })
      .finally(() => { if (vivo) setCargando(false); });
    return () => { vivo = false; };
  }, [desde, nonce]);

  const totalPaginas = Math.max(1, Math.ceil(total / LIMITE));
  const page = Math.floor(desde / LIMITE) + 1;

  return (
    <section aria-labelledby="titulo-historial-outlook" className="space-y-3">
      <h2 id="titulo-historial-outlook" className="m-0 text-base font-bold" style={{ color: 'var(--color-text-primary)' }}>
        Correos procesados
      </h2>
      <p className="m-0 text-sm" style={{ color: 'var(--color-text-secondary)' }}>
        Los correos con PDF que FLITO leyó: los que entraron a la cola y los que rechazó, con el motivo. Una página a la vez.
      </p>

      {error ? (
        <InlineAlert
          tono="danger"
          titulo="No se pudo cargar el historial."
          accion={<GradientButton variant="secondary" size="sm" onClick={() => setNonce((n) => n + 1)}>Reintentar</GradientButton>}
        />
      ) : cargando ? (
        <FlitCard>
          <div role="status" aria-busy="true" aria-label="Cargando historial de correos" data-kit="esqueleto" className="space-y-3">
            {[0, 1, 2, 3].map((i) => <div key={i} className="kit-esqueleto h-10 w-full" />)}
          </div>
        </FlitCard>
      ) : filas.length === 0 ? (
        <FlitEmpty>
          <p className="font-semibold" style={{ color: 'var(--color-text-primary)' }}>Aún no hay correos procesados.</p>
          <p className="mt-1">Cuando FLITO tome PDF de tu bandeja de entrada, aparecerán aquí.</p>
        </FlitEmpty>
      ) : (
        <>
          {/* table-fixed + truncate: el ancho lo marca el contenedor; paginación (no scroll infinito). */}
          <div className="min-w-0 [&_table]:table-fixed">
            <FlitTable label="Historial de correos procesados desde Outlook">
              <thead>
                <tr>
                  <FlitTh className="w-[8rem]">Fecha</FlitTh>
                  <FlitTh className="w-[30%]">Remitente</FlitTh>
                  <FlitTh>Asunto</FlitTh>
                  <FlitTh className="w-[4.5rem]">PDFs</FlitTh>
                  <FlitTh className="w-[11rem]">Resultado</FlitTh>
                </tr>
              </thead>
              <tbody>
                {filas.map((f) => (
                  <FlitTr key={f.mensajeId}>
                    <td className={td}>
                      <CeldaFecha iso={f.fecha} />
                    </td>
                    <CeldaTexto valor={f.remitente} />
                    <CeldaTexto valor={f.asunto} />
                    <td className={`${td} tabular-nums`} style={{ color: 'var(--color-text-secondary)' }}>
                      {f.pdfs}
                    </td>
                    <CeldaResultado resultado={f.resultado} motivos={f.motivos} />
                  </FlitTr>
                ))}
              </tbody>
            </FlitTable>
          </div>
          {total > LIMITE && (
            <Paginacion
              total={total}
              page={page}
              totalPaginas={totalPaginas}
              sustantivo="correos"
              onPrev={() => setDesde((d) => Math.max(0, d - LIMITE))}
              onNext={() => setDesde((d) => d + LIMITE)}
            />
          )}
        </>
      )}
    </section>
  );
}
