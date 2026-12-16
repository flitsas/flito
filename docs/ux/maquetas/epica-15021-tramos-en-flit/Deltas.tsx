// Deltas de B3U sobre pantallas que YA existen (Épica #15021). DESCARTABLE: no es producto. Cada pieza pinta solo el
// área que cambia, calcada del componente real que nombra su comentario; lo demás de esas pantallas no cambia.
import { useState, type ReactNode } from 'react';
import FlitModal from '@/components/flit/FlitModal';
import InlineAlert from '@/components/flit/InlineAlert';
import PageHeaderCard from '@/components/flit/PageHeaderCard';
import StatusChip from '@/components/flit/StatusChip';
import { MenuFila } from '@/components/flit/MenuFila';
import { toastOk } from '@/components/flit/ToastFlito';
import { iconoComo } from '@/components/flit/kit/iconoComo';
import { ChipEstado, FiltroEstadoPills, PieConteo } from '@/components/clientes/EstadoRegistro';
import {
  FlitCard, FlitTable, FlitTh, FlitTr, flitBtnIconoSm, flitBtnPrimary, flitBtnSecondary, flitBtnSecondarySm,
} from '@/components/flit/flitPageKit';
import { Botonera, SelectMensajero, TINTA_1, TINTA_2 } from './piezas';
import {
  MENSAJEROS, MOTIVOS, OPERADOR, TRAMITES_FINANZAS, VISTA, compania, nombreDoc, pesos, placaTexto, plural,
  type LineaTramo, type Medio, type TramiteFinanzas,
} from './mocks';

const Arriba = iconoComo('arriba');
const Abajo = iconoComo('abajo');
const Candado = iconoComo('candado');
const sec = { color: 'var(--color-text-secondary)' } as const;
const pri = { color: 'var(--color-text-primary)' } as const;
const BORDE = { borderColor: 'var(--color-border)' } as const;

// ─────────── «Despachar el viaje» (delta de `logistica/ModalDespacharActa.tsx`) ───────────

/** La entrega programada de la maqueta (la misma de «Mi ruta»): lo que la fila de «Actas» trae al abrir el despacho. */
export const ENTREGA_PROGRAMADA = {
  compania: 'leasing', mensajero: 'ana', placas: ['ZZA107', 'ZZA112', 'ZZC318'],
  direccion: 'Calle 10 # 43-20, oficina 501, Loma Verde', programadaA: 'hoy, 11:20 a. m.',
};

/**
 * Sin lienzo ni «Nombre de quien entrega» (AC8): quien despacha es el usuario con sesión (`acta_firmas.modo = 'sesion'`,
 * rol `entrega`). El mensajero llega preseleccionado con el de la entrega programada y se puede cambiar (R13).
 */
export function ModalDespacharSesion({ onCerrar, onDespachado }: { onCerrar: () => void; onDespachado: (texto: string) => void }) {
  const cia = compania(ENTREGA_PROGRAMADA.compania);
  const [sel, setSel] = useState(ENTREGA_PROGRAMADA.mensajero);
  const [ocupado, setOcupado] = useState(false);
  const [intento, setIntento] = useState(false);
  const opciones = MENSAJEROS.filter((m) => m.proveedor === cia.proveedor || !m.proveedor);
  const elegido = MENSAJEROS.find((m) => m.id === sel);
  const n = ENTREGA_PROGRAMADA.placas.length;

  const despachar = () => {
    setIntento(true);
    if (!elegido) return;
    setOcupado(true);
    window.setTimeout(() => onDespachado(`Viaje despachado a ${elegido.nombre}.`), 900);
  };

  return (
    <FlitModal title="Despachar el viaje" antetitulo={`Entrega programada · ${cia.nombre}`} onClose={onCerrar} cierreBloqueado={ocupado}>
      <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        <dt className={TINTA_2}>Lleva</dt>
        <dd className={`m-0 ${TINTA_1}`}>{plural(n, 'documento', 'documentos')}: {ENTREGA_PROGRAMADA.placas.map(placaTexto).join(', ')}</dd>
        <dt className={TINTA_2}>Entrega en</dt>
        <dd className={`m-0 ${TINTA_1}`}>{ENTREGA_PROGRAMADA.direccion}</dd>
        <dt className={TINTA_2}>Programada</dt>
        <dd className={`m-0 ${TINTA_1}`}>{ENTREGA_PROGRAMADA.programadaA}</dd>
      </dl>
      <div className="mt-4">
        <SelectMensajero valor={sel} onCambio={setSel} mensajeros={opciones} agrupar disabled={ocupado}
          error={intento && !elegido ? 'Elija el mensajero que se lleva el viaje.' : undefined}
          ayuda="El que se eligió al programar la entrega. Si se la lleva otro, cámbielo aquí." />
      </div>
      <p className={`mb-0 mt-4 text-sm ${TINTA_2}`}>
        Los documentos salen de FLIT con {elegido?.nombre ?? 'el mensajero'}. Queda registrado con su usuario ({OPERADOR}) y la hora: no hace falta firma.
      </p>
      <Botonera>
        <button type="button" className={`${flitBtnSecondary} w-full sm:w-auto`} disabled={ocupado} onClick={onCerrar}>Cancelar</button>
        <button type="button" className={`${flitBtnPrimary} w-full sm:w-auto`} disabled={ocupado} aria-busy={ocupado || undefined} onClick={despachar}>
          {ocupado ? 'Despachando…' : elegido ? `Despachar a ${elegido.nombre}` : 'Despachar'}
        </button>
      </Botonera>
    </FlitModal>
  );
}

// ─────────── «Motivos de llegada» (delta de `logistica/TabMotivosLlegada.tsx`, calco de la maqueta del bloque 2) ───────────

export function MotivosLlegada() {
  const [filtro, setFiltro] = useState<'todos' | 'activos' | 'inactivos'>('todos');
  const visibles = MOTIVOS.filter((m) => filtro === 'todos' || (filtro === 'activos' ? m.activo : !m.activo));
  // Los del sistema van al final y sin flechas: nadie los elige a mano, así que su orden no se ve en ninguna lista.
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
            {filas.map((m, i) => {
              const ayuda = `motivo-sistema-${m.id}`;
              return (
                <FlitTr key={m.id}>
                  <td className="px-4 py-2.5 text-sm" style={pri}>
                    <span className="inline-flex flex-wrap items-center gap-2">
                      {m.nombre}
                      {m.sistema && <StatusChip tone="neutral" icono={<Candado size={14} aria-hidden="true" />}><span className="normal-case">Del sistema</span></StatusChip>}
                    </span>
                    {m.sistema && <p id={ayuda} className="mt-1 max-w-[34rem] text-xs" style={sec}>{m.sistema}</p>}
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
                        <span className="inline-flex h-8 items-center gap-1.5 px-2 text-[0.8125rem]" style={sec} aria-describedby={ayuda}>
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
              );
            })}
          </tbody>
        </FlitTable>
        <PieConteo visibles={visibles.length} total={MOTIVOS.length} />
      </FlitCard>
    </div>
  );
}

// ─────────── Tarifas: tercera tarifa de logística (delta de `pages/tarifas/PanelLogistica.tsx`) ───────────

interface Tarifa { titulo: string; nota?: string; valor: number | null; desde?: string; aviso: string }

/** Calco del `PanelPrecio` en reposo (sin edición en sitio, que no cambia). */
function PanelTarifa({ t, sujeto }: { t: Tarifa; sujeto: string }) {
  const tiene = t.valor !== null;
  return (
    <section aria-label={t.titulo} className="flex min-w-0 flex-col gap-3 rounded-[9px] border p-4"
      style={{ ...BORDE, background: 'var(--color-surface-elevated)' }}>
      <h4 className="text-sm font-medium" style={pri}>{t.titulo}</h4>
      {t.nota && <p className="-mt-2 text-xs" style={sec}>{t.nota}</p>}
      {tiene ? (
        <div>
          <p className="text-xl font-semibold tabular-nums" style={pri}>{pesos(t.valor as number)}</p>
          <p className="text-xs" style={sec}>{t.desde}</p>
        </div>
      ) : (
        <div className="space-y-1">
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold" style={{ color: 'var(--kit-naranja-texto)' }}>
            Sin configurar<StatusChip tone="warning">Falta</StatusChip>
          </p>
          <p className="text-xs" style={sec}>{t.aviso}</p>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={flitBtnSecondarySm} aria-label={`${tiene ? 'Cambiar' : 'Fijar valor'} · ${t.titulo} de ${sujeto}`}>{tiene ? 'Cambiar' : 'Fijar valor'}</button>
        <button type="button" className={flitBtnSecondarySm} aria-label={`Historial · ${t.titulo} de ${sujeto}`}>Historial</button>
        <button type="button" className={flitBtnSecondarySm} style={{ color: tiene ? 'var(--kit-naranja-texto)' : undefined }} disabled={!tiene}
          aria-label={tiene ? `Dejar de cobrar · ${t.titulo} de ${sujeto}` : `Dejar de cobrar · ${t.titulo} de ${sujeto} (disponible cuando haya un valor)`}>
          Dejar de cobrar
        </button>
      </div>
    </section>
  );
}

export function PaginaTarifas() {
  const lleno = VISTA === 'tarifas-lleno';
  const cia = compania(lleno ? 'leasing' : 'renting');
  const tarifas: Tarifa[] = [
    { titulo: 'Entrega a cliente', valor: 18000, desde: 'Desde 1 nov 2026 · Financiera Demo', aviso: '' },
    { titulo: 'Entrega a FLIT', nota: 'Se cobra solo cuando la LT pasa por FLIT.', valor: 16000, desde: 'Desde 1 nov 2026 · Financiera Demo', aviso: '' },
    {
      titulo: 'Entrega de FLIT a cliente',
      nota: 'Se cobra cuando un mensajero lleva al cliente lo que esperaba en FLIT.',
      valor: lleno ? 14000 : null, desde: 'Desde 12 dic 2026 · Financiera Demo',
      aviso: 'Mientras falte, esas entregas salen igual y quedan «sin tarifa» en el Reporte de costos hasta que se aplique.',
    },
  ];
  return (
    <div className="space-y-4">
      <PageHeaderCard title="Tarifas" icono="flito-tarifas" miga={[{ etiqueta: 'Finanzas' }]}
        subtitle="Lo que FLIT le cobra a cada compañía: por trámite y por logística." />
      <FlitCard>
        <h2 className="m-0 text-lg font-semibold" style={pri}>Valores de {cia.nombre}</h2>
        <p className="mb-0 mt-1 text-xs" style={sec}>Solo cambia el grupo «Logística»: suma la tercera tarifa. La tabla de trámites sigue igual.</p>
        <div className="mt-5">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <h3 className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--color-text-tertiary)' }}>Logística</h3>
            <StatusChip tone="active">Gestiona FLITO</StatusChip>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {tarifas.map((t) => <PanelTarifa key={t.titulo} t={t} sujeto={cia.nombre} />)}
          </div>
        </div>
        <p className="mt-3 text-xs" style={{ color: 'var(--color-text-tertiary)' }}>Un valor rige para los trámites que se aprueben desde su fecha. Lo ya liquidado no cambia.</p>
      </FlitCard>
    </div>
  );
}

// ─────────── Finanzas: panel «Viajes de logística» (delta de `finanzas/PanelViajesLogistica.tsx`) ───────────

const MEDIO: Record<Medio, string> = { mensajero: 'Mensajero', correo_externo: 'Correo', paqueteria: 'Paquetería', tercero: 'Lo recoge un tercero' };

function rotuloTramo(l: LineaTramo): string {
  if (l.destino === 'flit') return l.medio === 'correo_externo' ? 'Llegó a FLIT por correo' : 'Viaje a FLIT';
  if (l.origen === 'flit') return l.medio === 'tercero' ? 'Lo recogió un tercero en FLIT' : 'Entrega desde FLIT';
  return 'Viaje al cliente';
}
function medioTramo(l: LineaTramo): string {
  const partes = [MEDIO[l.medio]];
  if (l.medio === 'tercero') return `Sin cobro · ${l.fecha}`;
  if (l.transportadora) partes.push(l.transportadora);
  if (l.guia) partes.push(`guía ${l.guia}`);
  return [...partes, l.fecha].join(' · ');
}

function ValorLinea({ l, onAplicar, aplicando }: { l: LineaTramo; onAplicar: () => void; aplicando: boolean }) {
  switch (l.concepto) {
    case 'incluido':
      return <span className="text-right"><span className="block">Incluido</span><span className="block text-xs" style={sec}>se cobra una vez por trámite</span></span>;
    case 'sin_cobro':
      return <span>Sin cobro</span>;
    case 'costo_externo':
      return <span className="text-right"><span className="block tabular-nums">{pesos(l.precio ?? 0)}</span><span className="block text-xs" style={sec}>costo del envío</span></span>;
    case 'sin_tarifa':
      return (
        <span className="flex flex-wrap items-center justify-end gap-2">
          <StatusChip tone="warning">Sin tarifa</StatusChip>
          <button type="button" className={flitBtnSecondarySm} disabled={aplicando} aria-busy={aplicando || undefined}
            aria-label={`Aplicar tarifa a la ${nombreDoc(l.documento).toLowerCase()} de la entrega desde FLIT`} onClick={onAplicar}>
            {aplicando ? 'Aplicando…' : 'Aplicar tarifa'}
          </button>
        </span>
      );
    default:
      return <span className="tabular-nums">{pesos(l.precio ?? 0)}</span>;
  }
}

function CuerpoViajes({ t }: { t: TramiteFinanzas }) {
  const cia = compania(t.compania);
  const [lineas, setLineas] = useState(t.lineas);
  const [aplicando, setAplicando] = useState<string | null>(null);
  const [sinVigencia, setSinVigencia] = useState(VISTA === 'finanzas-sin-vigencia');
  const tramos = [...new Set(lineas.map((l) => l.tramo))].map((id) => lineas.filter((l) => l.tramo === id));
  const total = lineas.reduce((s, l) => s + (l.precio ?? 0), 0);
  const pendientes = lineas.filter((l) => l.concepto === 'sin_tarifa').length;

  // `POST …/flit/lineas/aplicar-tarifa { lineaIds }` → `{ aplicadas, sinVigencia }`.
  const aplicar = (id: string) => {
    setAplicando(id);
    window.setTimeout(() => {
      setAplicando(null);
      if (cia.tarifaFlitCliente === null) { setSinVigencia(true); return; }
      setSinVigencia(false);
      setLineas((ls) => ls.map((l): LineaTramo => (l.id === id ? { ...l, concepto: 'logistica_flit_cliente', precio: cia.tarifaFlitCliente } : l)));
      toastOk(`Tarifa aplicada: ${pesos(cia.tarifaFlitCliente)} a la entrega desde FLIT.`);
    }, 700);
  };

  return (
    <div className="flex h-full flex-col">
      <p className="mb-3 text-sm" style={sec}>Estimado con los viajes registrados</p>
      {sinVigencia && (
        <div className="mb-3">
          <InlineAlert tono="warn" titulo="No se aplicó la tarifa.">
            {cia.nombre} todavía no tiene tarifa «Entrega de FLIT a cliente». Cuando Financiera la fije en Tarifas, vuelva a aplicarla. La línea sigue sin tarifa.
          </InlineAlert>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <ul className="m-0 list-none divide-y divide-[color:var(--color-border)] p-0" aria-label="Viajes cobrados">
          {tramos.map((ls) => (
            <li key={ls[0].tramo} className="py-3">
              <p className="m-0 text-sm font-medium" style={pri}>{rotuloTramo(ls[0])}</p>
              <p className="m-0 mt-0.5 text-xs" style={sec}>{medioTramo(ls[0])}</p>
              <ul className="m-0 mt-2 list-none space-y-2 p-0" aria-label={`Documentos de «${rotuloTramo(ls[0])}»`}>
                {ls.map((l) => (
                  <li key={l.id} className="flex items-start justify-between gap-3 text-sm">
                    <span style={pri}>{nombreDoc(l.documento)}</span>
                    <ValorLinea l={l} aplicando={aplicando === l.id} onAplicar={() => aplicar(l.id)} />
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </div>
      <div className="mt-3 border-t pt-3" style={BORDE}>
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-xs" style={sec}>{plural(tramos.length, 'viaje', 'viajes')}</span>
          <span className="text-sm"><span style={sec}>Total logística</span> <strong className="tabular-nums">{pesos(total)}</strong></span>
        </div>
        {pendientes > 0 && (
          <p className="mb-0 mt-1.5 text-xs" style={{ color: 'var(--kit-naranja-texto)' }}>
            {pendientes === 1 ? 'Una línea sin tarifa no suma al total' : `${pendientes} líneas sin tarifa no suman al total`} ni se liquida hasta que se aplique.
          </p>
        )}
      </div>
    </div>
  );
}

export function PaginaFinanzas() {
  const t = TRAMITES_FINANZAS[VISTA] ?? TRAMITES_FINANZAS.finanzas;
  const [abierto, setAbierto] = useState(true);
  return (
    <div className="space-y-4">
      <PageHeaderCard title="Reporte de costos" icono="flito-reporte-costos" miga={[{ etiqueta: 'Finanzas' }]}
        subtitle="Lo que se cobra al cliente y lo que se paga al proveedor, trámite por trámite." />
      <FlitCard>
        <FlitTable label="Trámites del reporte">
          <thead><FlitTr><FlitTh>Trámite</FlitTh><FlitTh>Compañía</FlitTh><FlitTh>Logística</FlitTh><FlitTh /></FlitTr></thead>
          <tbody>
            <FlitTr>
              <td className="px-4 py-2.5 text-sm tabular-nums" style={pri}>{t.idFlit} · {placaTexto(t.placa)}</td>
              <td className="px-4 py-2.5 text-sm" style={pri}>{compania(t.compania).nombre}</td>
              <td className="px-4 py-2.5 text-sm tabular-nums" style={pri}>{pesos(t.total)}</td>
              <td className="px-4 py-2.5 text-right">
                <button type="button" className={flitBtnSecondarySm} aria-label={`Ver viajes de logística del trámite ${t.idFlit}`} onClick={() => setAbierto(true)}>Ver viajes</button>
              </td>
            </FlitTr>
          </tbody>
        </FlitTable>
      </FlitCard>
      {abierto && (
        <FlitModal lateral title={`Viajes de logística · ${t.idFlit} · ${t.placa}`} onClose={() => setAbierto(false)}>
          <CuerpoViajes t={t} />
        </FlitModal>
      )}
    </div>
  );
}

// ─────────── «Viajes adicionales» del detalle del trámite (delta de `logistica/FilaViajeLogistica.tsx`) ───────────

const MUTED = { color: 'var(--color-text-tertiary)' } as const;

function FilaViaje({ numero, valor, fijacion, medio, detalle }: { numero: number; valor: string; fijacion: string; medio: ReactNode; detalle: string }) {
  return (
    <li className="py-2">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm">
          <span className="font-semibold">Viaje {numero}</span><span> · </span>
          <span className="tabular-nums">{valor}</span><span style={MUTED}> · {fijacion}</span>
        </span>
        <button type="button" className={flitBtnSecondarySm} aria-label={`Quitar viaje ${numero}`}>Quitar</button>
      </div>
      <div className="mt-0.5 text-xs" style={MUTED}>{medio} · {detalle}</div>
    </li>
  );
}

export function PaginaFilaViaje() {
  return (
    <div className="space-y-4">
      <PageHeaderCard title="Logística" icono="flito-logistica" miga={[]}
        subtitle="Trámites aprobados a la espera de su licencia de tránsito: de la recogida en el organismo a la entrega firmada." />
      <FlitCard className="max-w-2xl">
        <p className="m-0 text-xs font-bold uppercase tracking-wide" style={sec}>Detalle del trámite 48238 · ZZC 318 (solo la sección que cambia)</p>
        <section aria-labelledby="viajes-titulo" className="mt-3 border-t pt-3" style={BORDE}>
          <h3 id="viajes-titulo" className="mb-2 text-xs font-bold uppercase tracking-wide" style={sec}>Viajes adicionales</h3>
          <p role="status" className="mb-2 flex flex-wrap items-baseline justify-between gap-3 text-sm">
            <span>3 viajes</span><strong className="tabular-nums">{pesos(38500)} adicionales</strong>
          </p>
          <ul className="m-0 list-none divide-y divide-[color:var(--color-border)] p-0">
            <FilaViaje numero={2} valor={pesos(16000)} fijacion="Tarifa" medio={<strong className="font-semibold" style={sec}>Mensajero</strong>}
              detalle="El cliente pidió pasar por FLIT · Operador Demo · 10 dic 3:40 p. m." />
            <FilaViaje numero={3} valor={pesos(22500)} fijacion="Costo del envío"
              medio={<><strong className="font-semibold" style={sec}>Paquetería</strong> · Mensajería Exprés Demo · guía 7781-2290</>}
              detalle="Operador Demo · 14 dic 10:20 a. m." />
          </ul>
          <div className="mt-3 flex justify-end">
            <button type="button" className={flitBtnPrimary}>Registrar viaje</button>
          </div>
        </section>
      </FlitCard>
    </div>
  );
}
