// Tarjeta «Procesamiento automático» del Drive (Épica #15156): interruptor y hora de la corrida diaria.
// El estado sale siempre del servidor: mientras no llega o falla no se pinta un «Apagado» supuesto.

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { api } from '../../../lib/api';
import { FlitCard } from '../../flit/flitPageKit';
import FlitSwitch from '../../flit/FlitSwitch';
import GradientButton from '../../flit/GradientButton';
import InlineAlert from '../../flit/InlineAlert';
import { URL_DRIVE, diaProximaCorrida, etiquetaHora, fechaHora, type EstadoAutomatico } from './tipos';

const URL = `${URL_DRIVE}/automatico`;
const HORAS = Array.from({ length: 24 }, (_, h) => h);

export default function DriveAutomatico({ puedeCambiar }: { puedeCambiar: boolean }) {
  const [estado, setEstado] = useState<EstadoAutomatico | null>(null);
  const [error, setError] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [recienEncendido, setRecienEncendido] = useState(false);

  const consultar = useCallback(() => {
    setError(false); setEstado(null);
    api.get<EstadoAutomatico>(URL).then(setEstado).catch(() => setError(true));
  }, []);
  useEffect(consultar, [consultar]);

  // Sin actualización optimista: el control cambia cuando el servidor confirma.
  async function guardar(activo: boolean, hora: number) {
    if (!estado) return;
    setGuardando(true);
    try {
      const nuevo = await api.put<EstadoAutomatico>(URL, { activo, hora });
      const cambioInterruptor = nuevo.activo !== estado.activo;
      setEstado(nuevo);
      setRecienEncendido((antes) => (cambioInterruptor ? nuevo.activo : antes));
      toast.success(cambioInterruptor
        ? `Automático ${nuevo.activo ? 'encendido' : 'apagado'}.`
        : `Hora actualizada: ${etiquetaHora(nuevo.hora)}.`);
    } catch {
      toast.error('No se pudo guardar el cambio. Inténtalo de nuevo.');
    } finally {
      setGuardando(false);
    }
  }

  const titulo = <h2 className="m-0 text-base font-bold text-[color:var(--color-action)]">Procesamiento automático</h2>;

  if (error) {
    return (
      <InlineAlert tono="danger" titulo="No pudimos consultar el automático.">
        <p className="m-0 mt-1">No sabemos si está encendido o apagado. Puedes seguir procesando a mano.</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <GradientButton variant="secondary" size="sm" onClick={consultar}>Reintentar</GradientButton>
        </div>
      </InlineAlert>
    );
  }
  if (!estado) {
    return (
      <FlitCard>
        {titulo}
        <p role="status" className="m-0 mt-2 text-sm text-[color:var(--color-text-tertiary)]">Consultando el estado del automático…</p>
      </FlitCard>
    );
  }
  const { activo, hora } = estado;
  return (
    <FlitCard>
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
        <div className="min-w-0 flex-1 basis-64">
          {titulo}
          <p id="estado-drive-automatico" className="m-0 mt-1 text-sm text-[color:var(--color-text-secondary)]">
            {activo
              ? <><strong>Encendido.</strong> Próxima corrida: {diaProximaCorrida(hora, estado.corridaHoy)} a las {etiquetaHora(hora)}</>
              : <><strong>Apagado.</strong> Nada se procesa solo.</>}
          </p>
          {estado.actualizadoEn && (
            <p className="m-0 mt-1 text-xs text-[color:var(--color-text-tertiary)]">
              Último cambio: {estado.actualizadoPor ?? 'usuario no disponible'}, {fechaHora(estado.actualizadoEn)}
            </p>
          )}
        </div>
        {puedeCambiar ? (
          <div className="flex flex-wrap items-end gap-6">
            <div className="campo">
              <label htmlFor="hora-drive-automatico">Hora diaria (Colombia)</label>
              <select id="hora-drive-automatico" className="control !w-44" value={hora} disabled={guardando}
                onChange={(e) => guardar(activo, Number(e.target.value))}>
                {HORAS.map((h) => <option key={h} value={h}>{etiquetaHora(h)}</option>)}
              </select>
            </div>
            <div className="flex items-center gap-3 pb-1">
              <FlitSwitch checked={activo} onToggle={(v) => guardar(v, hora)} ocupado={guardando}
                etiqueta="Procesamiento automático diario" describedBy="estado-drive-automatico" />
              <span className="w-20 text-sm font-semibold" aria-hidden="true">{activo ? 'Encendido' : 'Apagado'}</span>
            </div>
          </div>
        ) : activo ? (
          <p className="m-0 text-sm text-[color:var(--color-text-secondary)]">
            Todos los días a las {etiquetaHora(hora)} (hora Colombia)
          </p>
        ) : null}
      </div>
      {!estado.disponible && (
        <div className="mt-3">
          <InlineAlert tono="warn" titulo="La conexión con OneDrive SITTI no está configurada: no correrá nada." />
        </div>
      )}
      {recienEncendido && activo && (
        <div className="mt-3">
          <InlineAlert tono="info" titulo="Automático encendido.">
            <p className="m-0 mt-1">Los consolidados que ya estaban en la carpeta no se procesan solos. Si los necesitas, usa «Procesar todo».</p>
          </InlineAlert>
        </div>
      )}
    </FlitCard>
  );
}
