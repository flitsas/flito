// SOLO MAQUETA (Épica #15021, B5U): etapa «Historial» (propuesta para `historial/EtapaHistorial.tsx`) y la línea de
// tiempo enriquecida (propuesta para `LineaTiempoDetalle.tsx`). La placa viaja en el CUERPO de
// `POST /api/flito/logistica/historial/buscar` (regla 14): nunca en la URL, el almacenamiento local ni la consola.
import { useState, type FormEvent } from 'react';
import Placa, { formatoPlaca } from '@/components/flit/Placa';
import StatusChip from '@/components/flit/StatusChip';
import FlitAcordeon from '@/components/flit/FlitAcordeon';
import GradientButton from '@/components/flit/GradientButton';
import { ErrorVista, Vacio } from '@/components/flit/Cargador';
import {
  FlitCard, FlitField, FlitPillButton, FlitPillGroup, FlitTable, FlitTh, FlitTr, flitBtnSecondarySm, flitInp,
} from '@/components/flit/flitPageKit';
import { CabeceraEtapa } from './EtapasOperacion';
import { CIA_CENTRO, CIA_NORTE, CIA_SUR, ES_COMPANIA, ES_COORDINADOR, HISTORIAL, PLACA_BUSCADA, VISTA, type HitoHistorial, type TramiteHistorial } from './mocks';

const TINTA_1 = 'text-[color:var(--color-text-primary)]';
const TINTA_2 = 'text-[color:var(--color-text-secondary)]';
const TINTA_3 = 'text-[color:var(--color-text-tertiary)]';
const TD = 'px-3.5 py-2 align-top';

type Fase = 'inicial' | 'cargando' | 'error' | 'vacio' | 'resultado';

function faseInicial(): Fase {
  if (VISTA === 'historial-cargando') return 'cargando';
  if (VISTA === 'historial-error') return 'error';
  if (VISTA === 'historial-vacio') return 'vacio';
  if (VISTA === 'historial-resultado') return 'resultado';
  return 'inicial';
}

/** Línea de tiempo enriquecida: un riel, el hito más reciente arriba y resaltado, y el documento de cada hito. */
export function LineaTiempo({ hitos }: { hitos: HitoHistorial[] }) {
  return (
    <ol className="m-0 list-none p-0" aria-label="Línea de tiempo, del más reciente al más antiguo">
      {hitos.map((h, i) => {
        const reciente = i === 0;
        const ultimo = i === hitos.length - 1;
        return (
          <li key={`${h.fecha}-${h.titulo}`} className="flex items-stretch gap-3">
            <div className="flex w-3 shrink-0 flex-col items-center" aria-hidden="true">
              <span className="w-px shrink-0" style={{ height: '0.6rem', background: i > 0 ? 'var(--color-border)' : 'transparent' }} />
              <span className={reciente ? 'h-2.5 w-2.5 shrink-0 rounded-full' : 'box-border h-2 w-2 shrink-0 rounded-full border bg-transparent'}
                style={reciente ? { background: 'var(--kit-azul)' } : { borderColor: 'var(--color-text-tertiary)' }} />
              {!ultimo && <span className="mt-1 w-px min-h-3 flex-1" style={{ background: 'var(--color-border)' }} />}
            </div>
            <div className={`min-w-0 flex-1 ${ultimo ? '' : 'pb-3'}`}>
              <div className={reciente ? 'rounded-[9px] px-3 py-2' : undefined}
                style={reciente ? { background: 'var(--kit-hover)', boxShadow: 'inset 3px 0 0 var(--kit-azul)' } : undefined}>
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <span className={`text-sm ${reciente ? 'font-bold' : ''} ${TINTA_1}`}>{h.titulo}</span>
                  <span className={`rounded-full border border-[color:var(--color-border)] px-2 text-[0.6875rem] leading-5 ${TINTA_2}`}>{h.docs}</span>
                </div>
                <time className={`block text-xs tabular-nums ${TINTA_3}`}>{h.fecha}</time>
                {h.detalle && <p className={`m-0 mt-0.5 text-xs ${TINTA_2}`}>{h.detalle}</p>}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function TarjetaTramite({ t, primero }: { t: TramiteHistorial; primero: boolean }) {
  const [linea, setLinea] = useState(primero);
  const [actas, setActas] = useState(false);
  const [viajes, setViajes] = useState(false);
  return (
    <article aria-labelledby={`tr-${t.id}`} className="card mt-0! space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 id={`tr-${t.id}`} className={`m-0 text-base font-semibold ${TINTA_1}`}>{t.tipo} · Trámite {t.numero}</h3>
          <p className={`m-0 mt-0.5 text-sm ${TINTA_2}`}>{t.compania}{ES_COORDINADOR ? '' : ` · ${t.proveedor}`} · aprobado el {t.aprobado}</p>
        </div>
        <StatusChip tone={t.tono}>{t.estado}</StatusChip>
      </header>

      <FlitTable label={`Documentos del trámite ${t.numero}`}>
        <thead><tr><FlitTh>Documento</FlitTh><FlitTh>Destino</FlitTh><FlitTh>Dónde está</FlitTh><FlitTh>Estado</FlitTh></tr></thead>
        <tbody>
          {t.docs.map((d) => (
            <FlitTr key={d.tipo}>
              <td className={`${TD} font-semibold`}>{d.tipo}</td>
              <td className={TD}>{d.destino}</td>
              <td className={TD}>{d.donde}</td>
              <td className={TD}><StatusChip tone={d.tono}>{d.estado}</StatusChip></td>
            </FlitTr>
          ))}
        </tbody>
      </FlitTable>

      <div className="space-y-3 border-t border-[color:var(--color-border)] pt-3">
        <FlitAcordeon titulo="Línea de tiempo" cantidad={t.hitos.length} abierto={linea} onToggle={() => setLinea((x) => !x)}
          resumen={`${t.hitos[0].titulo} · ${t.hitos[0].fecha}`}>
          <LineaTiempo hitos={t.hitos} />
        </FlitAcordeon>
        {t.actas.length > 0 && (
          <FlitAcordeon titulo="Actas" cantidad={t.actas.length} abierto={actas} onToggle={() => setActas((x) => !x)}
            resumen={t.actas.map((a) => `${a.numero} (${a.estado.toLowerCase()})`).join(' · ')}>
            <FlitTable label={`Actas del trámite ${t.numero}`}>
              <thead><tr><FlitTh>Acta</FlitTh><FlitTh>Dónde</FlitTh><FlitTh>Estado</FlitTh><FlitTh>Fecha</FlitTh><FlitTh><span className="sr-only">Acciones</span></FlitTh></tr></thead>
              <tbody>
                {t.actas.map((a) => (
                  <FlitTr key={a.numero}>
                    <td className={`${TD} font-semibold`}>{a.numero}</td><td className={TD}>{a.punto}</td>
                    <td className={TD}><StatusChip tone={a.tono}>{a.estado}</StatusChip></td><td className={TD}>{a.fecha}</td>
                    <td className={`${TD} whitespace-nowrap text-right`}>
                      <span className="inline-flex gap-2"><button type="button" className={flitBtnSecondarySm}>Ver acta</button><button type="button" className={flitBtnSecondarySm}>PDF</button></span>
                    </td>
                  </FlitTr>
                ))}
              </tbody>
            </FlitTable>
          </FlitAcordeon>
        )}
        {t.viajes.length > 0 && (
          <FlitAcordeon titulo="Viajes" cantidad={t.viajes.length} abierto={viajes} onToggle={() => setViajes((x) => !x)}
            resumen={t.viajes.map((v) => v.tramo).join(' · ')}>
            <FlitTable label={`Viajes del trámite ${t.numero}`}>
              <thead><tr><FlitTh>Tramo</FlitTh><FlitTh>Medio</FlitTh><FlitTh>Guía</FlitTh><FlitTh>Fecha</FlitTh><FlitTh>Estado</FlitTh></tr></thead>
              <tbody>
                {t.viajes.map((v) => (
                  <FlitTr key={v.tramo}>
                    <td className={TD}>{v.tramo}</td><td className={TD}>{v.medio}</td><td className={`${TD} tabular-nums`}>{v.guia ?? '—'}</td>
                    <td className={TD}>{v.fecha}</td><td className={TD}><StatusChip tone={v.tono}>{v.estado}</StatusChip></td>
                  </FlitTr>
                ))}
              </tbody>
            </FlitTable>
          </FlitAcordeon>
        )}
      </div>
    </article>
  );
}

const TRAMITES_TABLA: Array<[string, string, string, string, 'success' | 'active' | 'warning' | 'neutral']> = [
  ['ZZA101', 'Traspaso · 50112', CIA_NORTE, 'En FLIT', 'active'],
  ['ZZB202', 'Traspaso · 48263', CIA_SUR, 'Pendiente', 'warning'],
  ['ZZC318', 'Matrícula inicial · 50131', CIA_CENTRO, 'Registrada', 'neutral'],
  ['ZZA107', 'Traspaso · 48231', CIA_NORTE, 'Entregada', 'success'],
];

function TablaTramites({ onHistorial }: { onHistorial?: (placa: string) => void }) {
  const filas = ES_COMPANIA ? TRAMITES_TABLA.filter((f) => f[2] === CIA_NORTE) : TRAMITES_TABLA;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <FlitField label="Buscar en la tabla"><input className={flitInp} placeholder="Placa, VIN o trámite FLIT…" readOnly /></FlitField>
        {!ES_COMPANIA && <FlitField label="Empresa"><input className={flitInp} placeholder="Todas" readOnly /></FlitField>}
      </div>
      <FlitPillGroup label="Estado">
        {['Pendiente', 'Registrada', 'En FLIT', 'Despachada', 'Entregada', 'Con novedad'].map((e) => (
          <FlitPillButton key={e} active={false} pressed={false} onClick={() => undefined}>{e}</FlitPillButton>
        ))}
      </FlitPillGroup>
      <FlitTable label="Trámites aprobados">
        <thead><tr><FlitTh>Placa</FlitTh><FlitTh>Trámite</FlitTh><FlitTh>Compañía</FlitTh><FlitTh>Estado</FlitTh><FlitTh><span className="sr-only">Acciones</span></FlitTh></tr></thead>
        <tbody>
          {filas.map(([p, t, c, e, tono]) => (
            <FlitTr key={p}>
              <td className={TD}><Placa placa={p} /></td><td className={TD}>{t}</td><td className={TD}>{c}</td>
              <td className={TD}><StatusChip tone={tono}>{e}</StatusChip></td>
              <td className={`${TD} whitespace-nowrap text-right`}>
                <span className="inline-flex gap-2">
                  <button type="button" className={flitBtnSecondarySm}>Detalle</button>
                  {onHistorial && <button type="button" className={flitBtnSecondarySm} aria-label={`Historial de ${formatoPlaca(p)}`} onClick={() => onHistorial(p)}>Historial</button>}
                </span>
              </td>
            </FlitTr>
          ))}
        </tbody>
      </FlitTable>
    </div>
  );
}

export default function EtapaHistorial() {
  const [fase, setFase] = useState<Fase>(faseInicial());
  const [placa, setPlaca] = useState(fase === 'inicial' ? '' : fase === 'vacio' ? 'ZZX999' : PLACA_BUSCADA);
  const [buscada, setBuscada] = useState(fase === 'vacio' ? 'ZZX999' : PLACA_BUSCADA);
  const [errorCampo, setErrorCampo] = useState(VISTA === 'historial-invalida' ? 'Escriba la placa del vehículo.' : '');
  const [tabla, setTabla] = useState(VISTA === 'historial-tramites');

  if (ES_COMPANIA) {
    return (
      <div className="space-y-4">
        <CabeceraEtapa titulo="Historial">Todos los trámites aprobados de su compañía, con su estado en la logística.</CabeceraEtapa>
        <FlitCard><TablaTramites /></FlitCard>
      </div>
    );
  }

  const buscar = (valor: string) => {
    const limpia = valor.toUpperCase().replace(/[\s-]/g, '');
    if (!limpia) { setErrorCampo('Escriba la placa del vehículo.'); return; }
    setErrorCampo('');
    setPlaca(limpia);
    setBuscada(limpia);
    setFase('cargando');
    window.setTimeout(() => setFase(limpia === PLACA_BUSCADA ? 'resultado' : 'vacio'), 700);
  };
  const enviar = (e: FormEvent) => { e.preventDefault(); buscar(placa); };
  const limpiar = () => { setPlaca(''); setFase('inicial'); };

  return (
    <div className="space-y-4">
      <CabeceraEtapa titulo="Historial">
        Busque una placa para ver sus trámites: dónde está cada documento, por dónde pasó y sus actas.
      </CabeceraEtapa>

      <FlitCard>
        <form role="search" aria-label="Historial por placa" onSubmit={enviar} noValidate
          className="flex flex-wrap items-end gap-3">
          <div className="w-full sm:w-64">
            <label htmlFor="historial-placa" className="mb-1.5 block text-[0.8125rem] font-semibold text-[color:var(--color-text-primary)]">Placa</label>
            <input id="historial-placa" className={`${flitInp} uppercase tracking-wider`} value={placa} autoComplete="off" spellCheck={false}
              maxLength={8} inputMode="text" aria-invalid={errorCampo ? true : undefined}
              aria-describedby={errorCampo ? 'historial-placa-error' : 'historial-placa-ayuda'}
              onChange={(e) => { setPlaca(e.target.value); if (errorCampo) setErrorCampo(''); }} />
          </div>
          <GradientButton type="submit" ocupado={fase === 'cargando'} className="max-sm:w-full">
            {fase === 'cargando' ? 'Buscando…' : 'Buscar'}
          </GradientButton>
          <p id="historial-placa-ayuda" className={`m-0 w-full text-xs ${TINTA_2}`}>
            {ES_COORDINADOR ? 'Aparecen los trámites de las compañías de su operación.' : 'Escriba la placa completa; los espacios y el guion no importan.'}
          </p>
          {errorCampo && <p id="historial-placa-error" role="alert" className="m-0 w-full text-sm font-semibold text-[color:var(--flit-danger-ink)]">{errorCampo}</p>}
        </form>
      </FlitCard>

      {fase === 'cargando' && (
        <div role="status" aria-busy="true" aria-label="Buscando la placa…" className="space-y-4">
          {[0, 1].map((i) => (
            <div key={i} className="card mt-0!" aria-hidden="true">
              <div className="kit-esqueleto h-5 w-64 max-w-full" />
              <div className="kit-esqueleto mt-2 h-3 w-80 max-w-full opacity-60" />
              {[0, 1].map((j) => <div key={j} className="kit-esqueleto mt-4 h-3 w-full opacity-60" />)}
            </div>
          ))}
        </div>
      )}
      {fase === 'error' && (
        <FlitCard><ErrorVista texto="No pudimos buscar la placa. Revise la conexión e intente de nuevo." onReintentar={() => buscar(buscada)} /></FlitCard>
      )}
      {fase === 'vacio' && (
        <FlitCard>
          <Vacio icono="historial-placa" texto={`No encontramos trámites de ${formatoPlaca(buscada)} en la logística.`}
            detalle={ES_COORDINADOR
              ? 'Revise la placa. Aquí aparecen los trámites aprobados de las compañías de su operación.'
              : 'Revise la placa. Aquí aparecen los trámites aprobados de compañías con logística.'}
            accion={<button type="button" className={flitBtnSecondarySm} onClick={limpiar}>Limpiar búsqueda</button>} />
        </FlitCard>
      )}
      {fase === 'resultado' && (
        <section aria-labelledby="historial-resultado" className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <Placa placa={buscada} />
            <h2 id="historial-resultado" tabIndex={-1} className={`m-0 mr-auto text-base font-semibold ${TINTA_1} outline-none`}>
              {HISTORIAL.length} trámites en la logística, del más reciente al más antiguo
            </h2>
            <button type="button" className={flitBtnSecondarySm} onClick={limpiar}>Limpiar búsqueda</button>
          </div>
          {HISTORIAL.map((t, i) => <TarjetaTramite key={t.id} t={t} primero={i === 0} />)}
        </section>
      )}

      {fase !== 'resultado' && fase !== 'cargando' && (
        <FlitAcordeon nivel={2} titulo="Todos los trámites aprobados" cantidad={tabla ? (ES_COORDINADOR ? 318 : 1204) : undefined} abierto={tabla} onToggle={() => setTabla((x) => !x)}
          resumen="La tabla general, con su estado en la logística. Filtre por placa, VIN o trámite FLIT, por estado o por empresa.">
          <TablaTramites onHistorial={(p) => { setTabla(false); buscar(p); }} />
        </FlitAcordeon>
      )}
    </div>
  );
}
