// Composición propuesta de la pestaña «Drive · Medellín». Datos 100 % ficticios.
import { useState } from 'react';
import PageHeaderCard from '@/components/flit/PageHeaderCard';
import Pestanas from '@/components/flit/Pestanas';
import { FlitCard } from '@/components/flit/flitPageKit';
import GradientButton from '@/components/flit/GradientButton';
import FlitSwitch from '@/components/flit/FlitSwitch';
import FlitModal from '@/components/flit/FlitModal';
import InlineAlert from '@/components/flit/InlineAlert';
import StatusChip from '@/components/flit/StatusChip';
import DataTable, { type ColumnaTabla } from '@/components/flit/DataTable';

export type Vista = 'lleno' | 'encendido' | 'lectura' | 'cargando' | 'error' | 'confirmar' | 'confirmar-fecha' | 'avance' | 'sesion' | 'terminado';

interface Fila { id: string; nombre: string; mod: string; tam: string; estado: 'nunca' | 'visto' | 'ok' }
const FILAS: Fila[] = [
  { id: '1', nombre: 'Consolidado ficticio 28-12-2026.pdf', mod: '28/12/26, 5:40 p. m.', tam: '2.4 MB', estado: 'nunca' },
  { id: '2', nombre: 'Consolidado ficticio 24-12-2026.pdf', mod: '24/12/26, 4:12 p. m.', tam: '1.9 MB', estado: 'nunca' },
  { id: '3', nombre: 'Consolidado ficticio 23-12-2026.pdf', mod: '23/12/26, 5:05 p. m.', tam: '3.1 MB', estado: 'ok' },
  { id: '4', nombre: 'Consolidado ficticio 22-12-2026.pdf', mod: '22/12/26, 5:31 p. m.', tam: '2.2 MB', estado: 'visto' },
];

function Automatico({ vista }: { vista: Vista }) {
  const puede = vista !== 'lectura';
  const [on, setOn] = useState(vista !== 'lleno');
  const titulo = <h2 className="m-0 text-base font-bold text-[color:var(--color-action)]">Procesamiento automático</h2>;
  if (vista === 'cargando') {
    return <FlitCard>{titulo}<p role="status" className="m-0 mt-2 text-sm text-[color:var(--color-text-tertiary)]">Consultando el estado del automático…</p></FlitCard>;
  }
  if (vista === 'error') {
    return (
      <InlineAlert tono="danger" titulo="No pudimos consultar el automático."
        accion={<GradientButton variant="secondary" size="sm">Reintentar</GradientButton>}>
        <p className="m-0 mt-1">No sabemos si está encendido o apagado. Puedes seguir procesando a mano.</p>
      </InlineAlert>
    );
  }
  return (
    <FlitCard>
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
        <div className="min-w-0 flex-1 basis-64">
          {titulo}
          <p id="estado-auto" className="m-0 mt-1 text-sm text-[color:var(--color-text-secondary)]">
            {on ? <><strong>Encendido.</strong> Próxima corrida: mañana a las 9:00 a. m.</> : <><strong>Apagado.</strong> Nada se procesa solo.</>}
          </p>
          <p className="m-0 mt-1 text-xs text-[color:var(--color-text-tertiary)]">
            Último cambio: Operador Demo, 20/12/26, 8:15 a. m.
          </p>
        </div>
        {puede ? (
          <div className="flex flex-wrap items-end gap-6">
            <div className="campo">
              <label htmlFor="hora-auto">Hora diaria (Colombia)</label>
              <select id="hora-auto" className="control !w-44" defaultValue="9">
                <option value="8">8:00 a. m.</option><option value="9">9:00 a. m.</option><option value="18">6:00 p. m.</option>
              </select>
            </div>
            <div className="flex items-center gap-3 pb-1">
              <FlitSwitch checked={on} onToggle={setOn} etiqueta="Procesamiento automático diario" describedBy="estado-auto" />
              <span className="w-20 text-sm font-semibold" aria-hidden="true">{on ? 'Encendido' : 'Apagado'}</span>
            </div>
          </div>
        ) : (
          <p className="m-0 text-sm text-[color:var(--color-text-secondary)]">Todos los días a las 9:00 a. m. (hora Colombia)</p>
        )}
      </div>
      {vista === 'encendido' && (
        <div className="mt-3">
          <InlineAlert tono="info" titulo="Automático encendido.">
            <p className="m-0 mt-1">Los consolidados que ya estaban en la carpeta no se procesan solos. Si los necesitas, usa «Procesar todo».</p>
          </InlineAlert>
        </div>
      )}
    </FlitCard>
  );
}

function Avance({ vista }: { vista: Vista }) {
  if (vista === 'terminado') {
    return (
      <InlineAlert tono="warn" titulo="Proceso terminado: 110 procesados, 2 con error."
        accion={<GradientButton variant="ghost" size="sm">Descartar aviso</GradientButton>}>
        <ul className="m-0 mt-1 list-disc pl-5">
          <li className="break-words">Consolidado ficticio 03-11-2026.pdf: el PDF está dañado.</li>
          <li className="break-words">Consolidado ficticio 14-11-2026.pdf: el archivo ya no está en la carpeta.</li>
        </ul>
      </InlineAlert>
    );
  }
  if (vista === 'sesion') {
    return (
      <InlineAlert tono="danger" titulo="Proceso detenido: la sesión de OneDrive SITTI caducó.">
        <p className="m-0 mt-1">Van 12 de 112 (2 con error). Faltan 100. Renueva el acceso y luego continúa.</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <GradientButton size="sm" variant="secondary">Renovar acceso</GradientButton>
          <GradientButton size="sm" variant="secondary">Continuar con 100</GradientButton>
        </div>
      </InlineAlert>
    );
  }
  return (
    <FlitCard>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="m-0 text-base font-bold text-[color:var(--color-action)]">Procesando todo</h2>
        <span className="text-sm font-semibold tabular-nums">12 de 112 · 2 con error</span>
      </div>
      <div role="progressbar" aria-label="Avance del proceso" aria-valuemin={0} aria-valuemax={112} aria-valuenow={12} aria-valuetext="12 de 112 archivos, 2 con error"
        className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[color:var(--color-surface-sunken)]">
        <div className="h-full bg-[color:var(--kit-azul-relleno)]" style={{ width: `${(12 / 112) * 100}%` }} />
      </div>
      <p className="m-0 mt-1 break-words text-sm text-[color:var(--color-text-secondary)]">Ahora: Consolidado ficticio 14-07-2026.pdf</p>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
        <p className="m-0 text-xs text-[color:var(--color-text-tertiary)]">Sigue en segundo plano: puedes salir de esta pantalla y volver.</p>
        <GradientButton variant="ghost" size="sm">Ver los 2 con error</GradientButton>
      </div>
    </FlitCard>
  );
}

function Confirmar({ porFecha }: { porFecha: boolean }) {
  const [fecha, setFecha] = useState(porFecha);
  const n = fecha ? 34 : 112;
  return (
    <FlitModal title="Procesar todo" onClose={() => undefined}>
      <fieldset className="campo">
        <legend className="mb-2 text-sm font-semibold">Qué consolidados pendientes</legend>
        <label className="flex min-h-9 cursor-pointer items-center gap-2 !font-normal">
          <input type="radio" name="alcance" checked={!fecha} onChange={() => setFecha(false)} /> Todos los pendientes
        </label>
        <label className="flex min-h-9 cursor-pointer items-center gap-2 !font-normal">
          <input type="radio" name="alcance" checked={fecha} onChange={() => setFecha(true)} /> Desde una fecha
        </label>
      </fieldset>
      {fecha && (
        <div className="campo mt-3">
          <label htmlFor="desde">Consolidados desde</label>
          <input id="desde" type="date" className="control" defaultValue="2026-11-01" />
        </div>
      )}
      <div className="mt-4">
        <InlineAlert tono="warn" titulo={`Se van a procesar ${n} archivos.`} vivo={false}>
        </InlineAlert>
      </div>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <GradientButton variant="secondary">Cancelar</GradientButton>
        <GradientButton>Procesar {n} archivos</GradientButton>
      </div>
    </FlitModal>
  );
}

export default function Maqueta({ vista }: { vista: Vista }) {
  const puede = vista !== 'lectura';
  const corriendo = vista === 'avance';
  const cargando = vista === 'cargando';
  const cols: ColumnaTabla<Fila>[] = [
    { key: 'a', header: 'Archivo', className: 'font-medium', render: (f) => f.nombre },
    { key: 'm', header: 'Modificado', className: 'text-xs', render: (f) => f.mod },
    { key: 't', header: 'Tamaño', className: 'text-xs tabular-nums', render: (f) => f.tam },
    { key: 'p', header: 'Procesado', className: 'text-xs', render: (f) => (
      f.estado === 'ok' ? <StatusChip tone="success">23/12/26, 9:00 a. m.</StatusChip>
        : f.estado === 'visto' ? <StatusChip tone="neutral">Dado por visto</StatusChip>
          : <span className="text-[color:var(--color-text-tertiary)]">Nunca</span>) },
    ...(puede ? [{ key: 'x', header: 'Acción', align: 'center' as const, acciones: true, render: (f: Fila) => (
      <GradientButton variant="secondary" size="sm" disabled={corriendo}>{f.estado === 'ok' ? 'Reprocesar' : 'Procesar'}</GradientButton>) }] : []),
  ];
  return (
    <div className="flex flex-col gap-4">
      <PageHeaderCard icono="flito-derechos" title="Derechos de tránsito" subtitle="Recibos de derechos asociados a sus trámites." />
      <Pestanas etiqueta="Derechos de tránsito" activa="drive" onElegir={() => undefined}
        pestanas={[{ id: 'registrados', etiqueta: 'Registrados (248)' }, { id: 'drive', etiqueta: 'Drive · Medellín' }]} />
      <p className="m-0 text-sm text-[color:var(--color-text-secondary)]">
        Consolidados de Medellín en OneDrive SITTI. Cada cuenta se asocia a su trámite por placa.
      </p>
      <Automatico vista={vista} />
      {puede && ['avance', 'sesion', 'terminado'].includes(vista) && <Avance vista={vista} />}
      <FlitCard>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <p className="m-0 text-sm font-semibold">{cargando ? 'Consultando OneDrive SITTI…' : '112 pendientes de 130 consolidados'}</p>
          <div className="flex flex-wrap items-center gap-3">
            <GradientButton variant="ghost" size="sm">Ver el registro</GradientButton>
            {puede && <GradientButton size="sm" disabled={corriendo || cargando}>Procesar todo</GradientButton>}
          </div>
        </div>
        <DataTable ariaLabel="Consolidados OneDrive SITTI" columnas={cols} filas={FILAS} getKey={(f) => f.id} status={cargando ? 'loading' : 'ready'} />
      </FlitCard>
      {vista.startsWith('confirmar') && <Confirmar porFecha={vista === 'confirmar-fecha'} />}
    </div>
  );
}
