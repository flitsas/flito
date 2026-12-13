// Lado de Operaciones de la maqueta «Ruta del mensajero» (Épica #15021, bloque 2). DESCARTABLE.
//   ops-novedades · ops-resolver — «Hoy» con «Novedades de la ruta» y el avance de cada OT en las tarjetas.
//   ops-destino — «Destino al cerrar la OT» en los servicios de la compañía (ServiciosCliente).
//   ops-motivos — «Motivos de llegada» con el motivo del sistema protegido.
// Solo se pinta lo que cambia; lo demás de cada pantalla es el bloque 1 o el producto de hoy, resumido.
import { useState, type ReactNode } from 'react';
import DataTable, { type ColumnaTabla } from '@/components/flit/DataTable';
import FlitModal from '@/components/flit/FlitModal';
import FlitSelect from '@/components/flit/FlitSelect';
import FlitSwitch from '@/components/flit/FlitSwitch';
import PageHeaderCard from '@/components/flit/PageHeaderCard';
import Pestanas from '@/components/flit/Pestanas';
import Placa from '@/components/flit/Placa';
import StatusChip, { type ChipTone } from '@/components/flit/StatusChip';
import { toastOk } from '@/components/flit/ToastFlito';
import { MenuFila } from '@/components/flit/MenuFila';
import {
  FlitCard, FlitField, FlitPillButton, FlitPillGroup, FlitTable, FlitTh, FlitTr,
  flitBtnIconoSm, flitBtnPrimary, flitBtnSecondary, flitBtnSecondarySm, flitInp,
} from '@/components/flit/flitPageKit';
import { ChipEstado, FiltroEstadoPills, PieConteo } from '@/components/clientes/EstadoRegistro';
import { iconoComo } from '@/components/flit/kit/iconoComo';
import { FECHA, MOTIVOS, NOVEDADES, OPERADOR, RECOGIDAS_HOY, VISTA, plural, type Novedad, type OtAvance, type TipoNovedad } from './mocks';

const Arriba = iconoComo('arriba');
const Abajo = iconoComo('abajo');
const Candado = iconoComo('candado');

const sec = { color: 'var(--color-text-secondary)' } as const;
const pri = { color: 'var(--color-text-primary)' } as const;

const PESTANAS = ['Hoy', 'Trámites', 'Viajes', 'Entregas', 'Actas', 'Viajes adicionales', 'LT pendientes', 'Motivos de llegada'];

export default function Operaciones() {
  if (VISTA === 'ops-destino') return <ClientesConModal />;
  const activa = VISTA === 'ops-motivos' ? 'Motivos de llegada' : 'Hoy';
  return (
    <div className="space-y-4 p-4 lg:p-6">
      <PageHeaderCard title="Logística" icono="flito-logistica" miga={[]}
        subtitle="Trámites aprobados a la espera de su licencia de tránsito: de la recogida en el organismo a la entrega firmada." />
      <Pestanas etiqueta="Secciones de Logística" activa={activa}
        pestanas={PESTANAS.map((p) => ({ id: p, etiqueta: p }))} onElegir={() => undefined} />
      {VISTA === 'ops-motivos' ? <MotivosLlegada /> : <Hoy />}
    </div>
  );
}

// ─────────── «Hoy» ───────────

function Hoy() {
  return (
    <div className="space-y-5">
      <FlitCard>
        <h2 className="text-lg font-bold" style={{ color: 'var(--color-heading)' }}>Recogidas del {FECHA}</h2>
        <p className="mt-1 text-sm" style={sec}>
          Lo aprobado entra solo a «Pendientes». Marque lo que se recoge y pulse «Mandar a recoger»: cada envío es una recogida, con su mensajero. Puede mandar varias en el día.
        </p>
      </FlitCard>
      <NovedadesRecogida />
      <section aria-labelledby="enviadas-titulo" className="space-y-3">
        <h2 id="enviadas-titulo" className="text-lg font-bold" style={{ color: 'var(--color-heading)' }}>Recogidas enviadas hoy · {RECOGIDAS_HOY.length}</h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {RECOGIDAS_HOY.map((r) => (
            <FlitCard key={r.numero}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="text-base font-bold" style={pri}>Recogida {r.numero} · {r.hora}</h3>
                <StatusChip tone="active">Enviada</StatusChip>
              </div>
              <p className="text-sm" style={sec}>{plural(r.documentos, 'documento', 'documentos')} · Envió {OPERADOR}</p>
              <div className="mt-3 space-y-3 border-t pt-3" style={{ borderColor: 'var(--color-border)' }}>
                {r.mensajeros.map((m) => (
                  <div key={m.nombre}>
                    <p className="text-sm font-semibold" style={pri}>{m.nombre} · Logística Andina</p>
                    <ul className="mt-1 space-y-1">
                      {m.ots.map((o) => (
                        <li key={o.organismo} className="flex flex-wrap items-center justify-between gap-2 text-sm" style={sec}>
                          <span>{o.organismo}</span><span className="ml-auto"><ChipAvance ot={o} /></span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className={flitBtnSecondarySm}>Ver documentos</button>
                {r.mensajeros.some((m) => m.ots.some((o) => o.estado === 'enviada')) && <button type="button" className={flitBtnSecondarySm}>Cambiar mensajero</button>}
              </div>
            </FlitCard>
          ))}
        </div>
      </section>
      <section aria-labelledby="pendientes-titulo" className="space-y-3">
        <h2 id="pendientes-titulo" className="text-lg font-bold" style={{ color: 'var(--color-heading)' }}>Pendientes</h2>
        <FlitCard><p className="text-sm" style={sec}>Cifras, filtros, selección y lista: sin cambios en el bloque 2 (maqueta del bloque 1).</p></FlitCard>
      </section>
    </div>
  );
}

export function ChipAvance({ ot }: { ot: OtAvance }) {
  const marcados = ot.recogidos + ot.noEstaba;
  if (ot.estado === 'enviada') return <StatusChip tone="neutral"><span className="normal-case">Por empezar · {ot.esperados}</span></StatusChip>;
  if (ot.estado === 'iniciada') return <StatusChip tone="active"><span className="normal-case">En curso · {marcados} de {ot.esperados}</span></StatusChip>;
  if (ot.estado === 'cerrada') {
    return <StatusChip tone="success"><span className="normal-case">Cerrada · {ot.recogidos} recogidos{ot.noEstaba ? `, ${ot.noEstaba} no estaban` : ''}</span></StatusChip>;
  }
  return <StatusChip tone="draft"><span className="normal-case">Liberada</span></StatusChip>;
}

const ETIQUETA: Record<TipoNovedad, string> = {
  duplicado: 'Duplicado', recogido_excluido: 'Estaba excluido', extra_sin_tramite: 'Sin trámite', extra_reubicado: 'Cambió de OT',
};
const TONO: Record<TipoNovedad, ChipTone> = {
  duplicado: 'danger', recogido_excluido: 'warning', extra_sin_tramite: 'warning', extra_reubicado: 'neutral',
};

function NovedadesRecogida() {
  const [filas, setFilas] = useState<Novedad[]>(NOVEDADES);
  const [resolver, setResolver] = useState<Novedad | null>(VISTA === 'ops-resolver' ? NOVEDADES[0] : null);
  const resuelta = (n: Novedad) => { setFilas((fs) => fs.filter((f) => f.id !== n.id)); toastOk('Novedad resuelta.'); };
  const accion = (n: Novedad): ReactNode => {
    if (n.tipo === 'duplicado') return <button type="button" className={flitBtnSecondarySm} onClick={() => setResolver(n)}>Resolver…</button>;
    if (n.tipo === 'extra_sin_tramite') return <button type="button" className={flitBtnSecondarySm}>Ir a LT pendientes</button>;
    return <button type="button" className={flitBtnSecondarySm} onClick={() => resuelta(n)} aria-label={`Entendido: ${ETIQUETA[n.tipo]} de ${n.placa}`}>Entendido</button>;
  };
  const columnas: ColumnaTabla<Novedad>[] = [
    { key: 'tipo', header: 'Novedad', render: (n) => <StatusChip tone={TONO[n.tipo]}><span className="normal-case">{ETIQUETA[n.tipo]}</span></StatusChip> },
    {
      key: 'doc', header: 'Documento', render: (n) => (
        <div>
          <Placa placa={n.placa} />
          <div className="mt-1 text-sm" style={pri}>{n.compania ?? 'Sin trámite aprobado'}</div>
          <div className="text-xs" style={sec}>Licencia de tránsito{n.tramite ? ` · ${n.tramite}` : ''}</div>
        </div>
      ),
    },
    {
      key: 'donde', header: 'Dónde', render: (n) => (
        <div className="min-w-[11rem]"><div style={pri}>{n.organismo}</div><div className="whitespace-nowrap text-xs" style={sec}>{n.mensajero} · {n.cuando}</div></div>
      ),
    },
    { key: 'que', header: 'Qué pasó', render: (n) => <span className="block max-w-[26rem] text-sm" style={pri}>{n.quePaso}</span> },
    { key: 'acc', header: <span className="sr-only">Acción</span>, acciones: true, render: accion },
  ];
  if (filas.length === 0) return null;
  return (
    <section aria-labelledby="novedades-titulo" className="space-y-3">
      <div>
        <h2 id="novedades-titulo" className="text-lg font-bold" style={{ color: 'var(--color-heading)' }}>Novedades de la ruta · {filas.length}</h2>
        <p className="text-sm" style={sec}>Lo que el mensajero encontró distinto a su lista. Cada una dice qué pasó y, si le toca algo, qué.</p>
      </div>
      <DataTable columnas={columnas} filas={filas} getKey={(n) => n.id} ariaLabel="Novedades de la ruta" status="ready" />
      {resolver && <ModalResolver novedad={resolver} onCerrar={() => setResolver(null)} onResuelta={() => { resuelta(resolver); setResolver(null); }} />}
    </section>
  );
}

function ModalResolver({ novedad, onCerrar, onResuelta }: { novedad: Novedad; onCerrar: () => void; onResuelta: () => void }) {
  const [valor, setValor] = useState('');
  const [nota, setNota] = useState('');
  const [intento, setIntento] = useState(false);
  const opciones = [
    { v: 'sin_accion', t: 'Era la misma licencia, registrada dos veces: no hay nada que hacer' },
    { v: 'descartado', t: 'Era un papel repetido: se descartó' },
    { v: 'devuelto', t: 'El papel se devolvió al organismo o a la compañía' },
  ];
  return (
    <FlitModal antetitulo={`Duplicado · ${novedad.placa.slice(0, 3)} ${novedad.placa.slice(3)}`} title="Resolver la novedad" onClose={onCerrar}>
      <div className="space-y-4">
        <p className="text-sm" style={pri}>
          {novedad.mensajero} registró en {novedad.organismo} una licencia que ya se había recogido el 11 dic. ¿Qué pasó con ese papel?
        </p>
        <fieldset className="space-y-1" aria-invalid={intento && !valor}>
          <legend className="sr-only">Qué pasó con el papel</legend>
          {opciones.map((o) => (
            <label key={o.v} className="flit-focus flex min-h-11 cursor-pointer items-start gap-3 rounded-[9px] px-3 py-2 text-sm transition-colors hover:bg-[var(--kit-hover)]" style={pri}>
              <input type="radio" name="resolucion" value={o.v} checked={valor === o.v} onChange={() => setValor(o.v)} className="mt-0.5" />
              <span>{o.t}</span>
            </label>
          ))}
        </fieldset>
        {intento && !valor && <p role="alert" className="text-sm" style={{ color: 'var(--kit-rojo-texto)' }}>Elija qué pasó con el papel.</p>}
        <FlitField label="Nota (opcional)">
          <textarea className={flitInp} rows={2} maxLength={300} value={nota} onChange={(e) => setNota(e.target.value)} />
        </FlitField>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={flitBtnSecondary} onClick={onCerrar}>Cancelar</button>
          <button type="button" className={flitBtnPrimary} onClick={() => { setIntento(true); if (valor) onResuelta(); }}>Marcar como resuelta</button>
        </div>
      </div>
    </FlitModal>
  );
}

// ─────────── «Motivos de llegada» ───────────

function MotivosLlegada() {
  const [filtro, setFiltro] = useState<'todos' | 'activos' | 'inactivos'>('todos');
  const visibles = MOTIVOS.filter((m) => filtro === 'todos' || (filtro === 'activos' ? m.activo : !m.activo));
  // Los del sistema van al final y sin flechas: nadie los elige a mano, así que su orden no se ve en ninguna lista (P7).
  const ordenables = visibles.filter((m) => !m.sistema);
  const filas = [...ordenables, ...visibles.filter((m) => m.sistema)];
  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h2 className="text-lg font-bold" style={{ color: 'var(--color-action)' }}>Motivos de llegada</h2>
          <p className="mt-1 text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
            Motivos por los que un organismo llega a las instalaciones de FLIT. El orden de esta lista es el que verá al registrar un viaje a FLIT y el que ve el mensajero cuando pasa por FLIT lo que iba directo a la compañía.
          </p>
        </div>
        <button type="button" className={`${flitBtnPrimary} shrink-0 self-start`}>Nuevo motivo</button>
      </div>
      <FlitCard>
        <div className="mb-3"><FiltroEstadoPills valor={filtro} onCambio={setFiltro} /></div>
        <FlitTable label="Motivos de llegada">
          <thead><FlitTr><FlitTh>Motivo</FlitTh><FlitTh>Estado</FlitTh><FlitTh>Acciones</FlitTh></FlitTr></thead>
          <tbody>
            {filas.map((m, i) => (
              <FlitTr key={m.id}>
                <td className="px-4 py-2.5 text-sm" style={pri}>
                  <span className="inline-flex flex-wrap items-center gap-2">
                    {m.nombre}
                    {m.sistema && <StatusChip tone="neutral" icono={<Candado size={14} aria-hidden="true" />}><span className="normal-case">Del sistema</span></StatusChip>}
                  </span>
                  {m.sistema && (
                    <p id="motivo-sistema-ayuda" className="mt-1 max-w-[34rem] text-xs" style={sec}>
                      FLITO lo pone solo cuando una compañía va a FLIT al cerrar la OT. No se puede renombrar ni desactivar.
                    </p>
                  )}
                </td>
                <td className="px-4 py-2.5"><ChipEstado activo={m.activo} /></td>
                <td className="px-4 py-2.5">
                  <div className="flex flex-wrap items-center gap-1">
                    {!m.sistema && (
                      <>
                        <button type="button" className={flitBtnIconoSm} aria-label={`Subir ${m.nombre}`} title={`Subir ${m.nombre}`} disabled={i === 0}><Arriba size={14} aria-hidden="true" /></button>
                        <button type="button" className={flitBtnIconoSm} aria-label={`Bajar ${m.nombre}`} title={`Bajar ${m.nombre}`} disabled={i === ordenables.length - 1}><Abajo size={14} aria-hidden="true" /></button>
                      </>
                    )}
                    {m.sistema ? (
                      <span className="inline-flex h-8 items-center gap-1.5 px-2 text-[0.8125rem]" style={sec} aria-describedby="motivo-sistema-ayuda">
                        <Candado size={14} aria-hidden="true" />Protegido
                      </span>
                    ) : (
                      <>
                        <button type="button" className={flitBtnSecondarySm} aria-label={`Editar ${m.nombre}`}>Editar</button>
                        <MenuFila etiqueta={`Acciones de ${m.nombre}`} opciones={[m.activo
                          ? { id: 'desactivar', texto: 'Desactivar', tono: 'peligro', onElegir: () => undefined }
                          : { id: 'activar', texto: 'Activar', onElegir: () => undefined }]} />
                      </>
                    )}
                  </div>
                </td>
              </FlitTr>
            ))}
          </tbody>
        </FlitTable>
        <PieConteo visibles={visibles.length} total={MOTIVOS.length} />
      </FlitCard>
    </div>
  );
}

// ─────────── «Destino al cerrar la OT» en la compañía ───────────

const AYUDA_DESTINO: Record<string, string> = {
  flit: 'Al cerrar la OT en el organismo, el mensajero lleva a FLIT lo que recogió de esta compañía. Aplica a las OT que se cierren desde ahora.',
  cliente: 'Al cerrar la OT en el organismo, el mensajero lleva lo que recogió directo a la compañía. Si hace falta, puede pasarlo por FLIT diciendo por qué. Aplica a las OT que se cierren desde ahora.',
};

function FilaServicio({ titulo, checked, children }: { titulo: string; checked: boolean; children?: ReactNode }) {
  const [v, setV] = useState(checked);
  return (
    <div className="border-b py-3 last:border-b-0" style={{ borderColor: 'var(--color-border)' }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-semibold" style={pri}>{titulo}</span>
        <span className="flex items-center gap-2">
          <span className="text-sm" style={sec}>FLITO gestiona</span>
          <FlitSwitch checked={v} onToggle={setV} etiqueta={`FLITO gestiona ${titulo} de Renting Ejemplo S.A.S.`} />
        </span>
      </div>
      {children && v && <div className="mt-2 space-y-3">{children}</div>}
    </div>
  );
}

function ClientesConModal() {
  const [proveedor, setProveedor] = useState('andina');
  const [destino, setDestino] = useState('cliente');
  return (
    <div className="space-y-4 p-4 lg:p-6">
      <PageHeaderCard title="Clientes y proveedores" icono="empresas" miga={[]} subtitle="Compañías, sus servicios y sus proveedores." />
      <FlitCard><p className="text-sm" style={sec}>(Lista de compañías: sin cambios.)</p></FlitCard>
      <FlitModal title="Editar · Renting Ejemplo S.A.S." icono="empresas" onClose={() => undefined} wide>
        <div className="space-y-4">
          <FlitPillGroup>
            <FlitPillButton active pressed onClick={() => undefined}><span style={{ textTransform: 'none' }}>Datos y servicios</span></FlitPillButton>
            <FlitPillButton active={false} pressed={false} onClick={() => undefined}><span style={{ textTransform: 'none' }}>Datos fiscales</span></FlitPillButton>
            <FlitPillButton active={false} pressed={false} onClick={() => undefined}><span style={{ textTransform: 'none' }}>Tarifas</span></FlitPillButton>
          </FlitPillGroup>
          <dl className="mt-2 grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
            {[['Razón social', 'Renting Ejemplo S.A.S.'], ['Ciudad', 'Ciudad Demo']].map(([k, v]) => (
              <div key={k}><dt className="text-[11px] font-semibold" style={sec}>{k}</dt><dd className="text-sm" style={pri}>{v}</dd></div>
            ))}
          </dl>
          <section aria-labelledby="servicios-t">
            <h3 id="servicios-t" className="text-sm font-semibold" style={pri}>Servicios</h3>
            <FilaServicio titulo="SOAT" checked />
            <FilaServicio titulo="Impuestos" checked={false} />
            <FilaServicio titulo="Logística" checked>
              <FlitSelect label="Proveedor de logística" required value={proveedor} onChange={setProveedor}
                opciones={[{ valor: 'andina', etiqueta: 'Logística Andina' }, { valor: 'valle', etiqueta: 'Mensajería del Valle' }]} />
              <FlitSelect label="Destino al cerrar la OT" required value={destino} onChange={setDestino}
                opciones={[{ valor: 'flit', etiqueta: 'FLIT' }, { valor: 'cliente', etiqueta: 'Directo a la compañía' }]}
                ayuda={AYUDA_DESTINO[destino]} />
            </FilaServicio>
          </section>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className={flitBtnSecondary}>Cancelar</button>
            <button type="button" className={flitBtnPrimary}>Guardar</button>
          </div>
        </div>
      </FlitModal>
    </div>
  );
}
