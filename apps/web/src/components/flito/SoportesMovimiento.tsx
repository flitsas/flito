// Soportes de un movimiento de bolsa (Bug #15068, ítem 4-j): Ver y Descargar por soporte.
//
// La URL es prefirmada y de vida corta: se pide AL CLIC, nunca al renderizar. Un fallo se dice en la
// misma celda, con copy pulido (nunca el error crudo) y «Reintentar».

import { useState } from 'react';
import type { SoporteMovimientoDto } from '@operaciones/shared-types';
import { ApiError, bolsasApi } from '../../lib/api';
import { abrirSoporteBolsa } from '../../lib/bolsas';

const ETIQUETA: Record<SoporteMovimientoDto['tipo'], string> = {
  original: 'Comprobante original',
  aplicado: 'Comprobante aplicado',
};

function copyError(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 403) return 'No tiene permiso para ver este soporte.';
    if (e.status === 404) return 'No encontramos el archivo de este soporte.';
  }
  return 'No pudimos abrir el soporte. Intenta de nuevo.';
}

const BTN = 'flit-focus rounded-sm text-xs font-semibold underline transition-colors hover:text-[color:var(--color-action)]';

interface Props {
  movimientoId: string;
  soportes: SoporteMovimientoDto[];
  /** Soporte propio del movimiento (recargas): ruta anterior, solo si no hay soportes de comprobante. */
  soporteId: string | null;
  fecha: string;
}

export default function SoportesMovimiento({ movimientoId, soportes, soporteId, fecha }: Props) {
  const [ocupado, setOcupado] = useState(false);
  const [fallo, setFallo] = useState<{ texto: string; reintentar: () => void } | null>(null);

  if (soportes.length === 0) {
    if (soporteId) {
      return (
        <button type="button" className={BTN} style={{ color: 'var(--color-action)' }}
          aria-label={`Abrir el soporte del movimiento del ${fecha}`}
          onClick={() => abrirSoporteBolsa(soporteId)}>
          Ver soporte
        </button>
      );
    }
    // Decirlo, no ofrecer un enlace roto.
    return <span className="text-xs italic" style={{ color: 'var(--color-text-tertiary)' }}>Sin soporte</span>;
  }

  const accion = async (s: SoporteMovimientoDto, descargar: boolean) => {
    if (ocupado) return;
    setOcupado(true);
    setFallo(null);
    try {
      const { url } = await bolsasApi.archivoMovimiento(movimientoId, s.tipo === 'aplicado');
      if (descargar) {
        const a = document.createElement('a');
        a.href = url;
        a.download = s.nombreArchivo;
        a.rel = 'noopener';
        a.click();
      } else {
        window.open(url, '_blank', 'noopener');
      }
    } catch (e) {
      setFallo({ texto: copyError(e), reintentar: () => { void accion(s, descargar); } });
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div className="flex flex-col items-center gap-1">
      {soportes.map((s) => (
        <div key={s.tipo} className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5">
          {soportes.length > 1 && (
            <span className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>{ETIQUETA[s.tipo]}</span>
          )}
          <button type="button" className={BTN} style={{ color: 'var(--color-action)' }} disabled={ocupado}
            aria-label={`Ver el ${ETIQUETA[s.tipo].toLowerCase()} del movimiento del ${fecha}`}
            onClick={() => { void accion(s, false); }}>
            Ver
          </button>
          <button type="button" className={BTN} style={{ color: 'var(--color-action)' }} disabled={ocupado}
            aria-label={`Descargar el ${ETIQUETA[s.tipo].toLowerCase()} del movimiento del ${fecha}`}
            onClick={() => { void accion(s, true); }}>
            Descargar
          </button>
        </div>
      ))}
      {fallo && (
        <p role="alert" className="text-[11px]" style={{ color: 'var(--kit-rojo-texto)' }}>
          {fallo.texto}{' '}
          <button type="button" className={BTN} style={{ color: 'var(--color-action)' }} onClick={fallo.reintentar}>
            Reintentar
          </button>
        </p>
      )}
    </div>
  );
}
