// Épica #15147 — Historial de correos procesados en «Desde Outlook».
// Paginación fija (sin scroll infinito). Celdas truncadas + `table-fixed` para no forzar
// scroll horizontal: el asunto y el remitente caben en el ancho de la página.
import { useEffect, useState } from 'react';
import {
  HISTORIAL_OUTLOOK_LIMITE_DEFECTO,
  type HistorialCorreoOutlookDto,
} from '@operaciones/shared-types';
import GradientButton from '../../flit/GradientButton';
import InlineAlert from '../../flit/InlineAlert';
import Paginacion from '../../flit/Paginacion';
import StatusChip from '../../flit/StatusChip';
import { FlitCard, FlitEmpty, FlitTable, FlitTh, FlitTr } from '../../flit/flitPageKit';
import { outlookApi } from '../../../lib/outlookApi';

const LIMITE = HISTORIAL_OUTLOOK_LIMITE_DEFECTO;
const td = 'px-3 py-2 align-top text-sm';
const truncar = `${td} max-w-0 truncate`;

function fechaCorta(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('es-CO', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

const ETIQUETA_RESULTADO: Record<HistorialCorreoOutlookDto['resultado'], string> = {
  cargado: 'Cargado',
};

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
        Los correos de remitentes permitidos cuyos PDF entraron a la cola. Una página a la vez.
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
          <p className="mt-1">Cuando FLITO lea PDF de tus remitentes permitidos, aparecerán aquí.</p>
        </FlitEmpty>
      ) : (
        <>
          {/* table-fixed + truncate: el ancho lo marca el contenedor; paginación (no scroll infinito). */}
          <div className="min-w-0 [&_table]:table-fixed">
            <FlitTable label="Historial de correos procesados desde Outlook">
              <thead>
                <tr>
                  <FlitTh className="w-[9.5rem]">Fecha</FlitTh>
                  <FlitTh className="w-[18%]">Remitente</FlitTh>
                  <FlitTh>Asunto</FlitTh>
                  <FlitTh className="w-[4.5rem]">PDFs</FlitTh>
                  <FlitTh className="w-[7rem]">Resultado</FlitTh>
                </tr>
              </thead>
              <tbody>
                {filas.map((f) => (
                  <FlitTr key={f.mensajeId}>
                    <td className={`${td} whitespace-nowrap`} style={{ color: 'var(--color-text-secondary)' }}>
                      <time dateTime={f.fecha}>{fechaCorta(f.fecha)}</time>
                    </td>
                    <td className={truncar} style={{ color: 'var(--color-text-primary)' }} title={f.remitente || undefined}>
                      {f.remitente || '—'}
                    </td>
                    <td className={truncar} style={{ color: 'var(--color-text-primary)' }} title={f.asunto || undefined}>
                      {f.asunto || '—'}
                    </td>
                    <td className={`${td} tabular-nums`} style={{ color: 'var(--color-text-secondary)' }}>
                      {f.pdfs}
                    </td>
                    <td className={td}>
                      <StatusChip tone="success">{ETIQUETA_RESULTADO[f.resultado]}</StatusChip>
                    </td>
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
