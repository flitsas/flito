// Piezas de la maqueta «Ruta del mensajero» (Épica #15021, bloque 2). DESCARTABLE: compone el kit real
// (`components/flit/`) con las reglas del mensajero: botones de 48 px o más, texto de 16 px o más, una primaria por
// pantalla, trato de usted y «licencia» (nunca «LT»). El estado se dice con texto de 16 px e ícono, no con chips de 13 px.
import { useState, type ReactNode } from 'react';
import FlitModal from '@/components/flit/FlitModal';
import FlitSelect from '@/components/flit/FlitSelect';
import Placa, { formatoPlaca } from '@/components/flit/Placa';
import { FlitField, flitBtnDanger, flitBtnPrimary, flitInp } from '@/components/flit/flitPageKit';
import { iconoComo } from '@/components/flit/kit/iconoComo';
import {
  MOTIVOS_MENSAJERO, lista, nombreCompania, plural,
  type Conflicto, type Entrega, type Extra, type Item, type Marca, type Parada, type ResultadoExtra,
} from './mocks';

export const Check = iconoComo('check');
export const NubeSin = iconoComo('nube-sin');
export const Alerta = iconoComo('alerta');
export const Derecha = iconoComo('derecha');
export const Izquierda = iconoComo('izquierda');
export const Mas = iconoComo('mas');
export const Camara = iconoComo('rejilla');
export const Devolucion = iconoComo('devolucion');

/** 48 px y 16 px: el alto y el texto de campo del mensajero, sobre las clases del kit. */
export const CAMPO = { minHeight: 48, fontSize: '1rem' } as const;
export const btnPrimario = `${flitBtnPrimary} w-full`;
// El contorno del kit (`flitBtnSecondarySm`/`Toggle`: borde línea, texto azul, hover y `aria-pressed` del kit) a 48 px.
const CONTORNO = 'border border-[color:var(--color-border)] bg-[var(--color-surface-elevated)] text-[color:var(--color-action)] transition-colors hover:border-[color:var(--kit-azul)] hover:bg-[var(--kit-hover)] aria-pressed:border-[color:var(--kit-azul)] aria-pressed:bg-[var(--kit-hover)] disabled:cursor-not-allowed disabled:opacity-50';
export const btnContorno = `flit-focus inline-flex items-center justify-center gap-2 rounded-full px-5 font-semibold ${CONTORNO}`;
/** Par de marcas de cada ítem: mismo contorno, menos relleno lateral para que «La recogí» no se parta en 375 px. */
export const btnMarca = `flit-focus inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 font-semibold ${CONTORNO}`;
/** Acción de ancho completo con texto largo (p. ej. «Agregar uno que no está en la lista»): esquinas de tarjeta, no de píldora. */
export const btnFila = `flit-focus flex w-full items-center gap-3 rounded-2xl px-4 py-2.5 text-left font-semibold ${CONTORNO}`;
export const enlaceAtras = 'flit-focus -ml-2 inline-flex items-center gap-1 rounded-full px-3 font-semibold transition-colors hover:bg-[var(--kit-hover)]';

type Tono = 'ok' | 'warn' | 'danger' | 'neutro' | 'info' | 'primario';
const COLOR: Record<Tono, string> = {
  ok: 'var(--kit-verde-texto)', warn: 'var(--kit-naranja-texto)', danger: 'var(--kit-rojo-texto)',
  neutro: 'var(--color-text-secondary)', info: 'var(--color-action)', primario: 'var(--color-text-primary)',
};

/** Estado en texto de 16 px con su ícono: el color nunca va solo. */
export function Estado({ tono, icono, children }: { tono: Tono; icono?: ReactNode; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-base font-semibold" style={{ color: COLOR[tono] }}>
      {icono}{children}
    </span>
  );
}

export const textoSecundario = { color: 'var(--color-text-secondary)' } as const;
export const textoPrimario = { color: 'var(--color-text-primary)' } as const;
export const titulo = { color: 'var(--color-heading)' } as const;

export const marcados = (p: Parada) => p.items.filter((i) => i.marca !== 'pendiente').length;

// ─────────── «Mi ruta»: lista de paradas ───────────

export function TarjetaParada({ parada, onAbrir }: { parada: Parada; onAbrir: () => void }) {
  const total = parada.items.length;
  const hechos = marcados(parada);
  const estado = parada.cierreSinEnviar
    ? <Estado tono="neutro" icono={<NubeSin size={20} aria-hidden="true" />}>Cierre sin enviar</Estado>
    : hechos === 0 ? <Estado tono="neutro">Por empezar · {plural(total, 'documento', 'documentos')}</Estado>
      : hechos < total ? <Estado tono="info">En curso · {hechos} de {total} marcados</Estado>
        : <Estado tono="warn" icono={<Alerta size={20} aria-hidden="true" />}>Falta cerrarla · {total} de {total} marcados</Estado>;
  const cuerpo = (
    <>
      <span className="flex items-start justify-between gap-3">
        <span className="text-lg font-semibold leading-snug" style={textoPrimario}>{parada.organismo}</span>
        {!parada.cierreSinEnviar && <Derecha size={22} aria-hidden="true" />}
      </span>
      <span className="mt-0.5 block text-base" style={textoSecundario}>Recogida {parada.recogida} · {parada.hora}</span>
      <span className="mt-2 block">{estado}</span>
    </>
  );
  if (parada.cierreSinEnviar) {
    return (
      <article className="card p-4" aria-label={`${parada.organismo}, recogida ${parada.recogida}: cierre sin enviar`}>
        {cuerpo}
        <p className="mt-1 text-base" style={textoSecundario}>La cerró sin señal. Se envía sola al recuperarla.</p>
      </article>
    );
  }
  return (
    <button type="button" onClick={onAbrir}
      className="card flit-focus block w-full p-4 text-left transition-colors hover:bg-[var(--kit-hover)]">
      {cuerpo}
    </button>
  );
}

export function AvisoSenal({ online, pendientes, enviando, onEnviar }: {
  online: boolean; pendientes: number; enviando: boolean; onEnviar: () => void;
}) {
  if (online && pendientes === 0) return null;
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-base"
      style={{ background: 'var(--color-surface-elevated)', borderColor: 'var(--color-border)', color: online ? 'var(--kit-naranja-texto)' : 'var(--color-text-secondary)' }}>
      <span className="inline-flex items-start gap-2">
        <NubeSin size={22} aria-hidden="true" />
        <span>
          {online ? `${plural(pendientes, 'cambio', 'cambios')} por enviar.`
            : <><strong>Sin señal</strong> · {plural(pendientes, 'cambio por enviar', 'cambios por enviar')}. Se envían solos al recuperar la señal.</>}
        </span>
      </span>
      {online && pendientes > 0 && (
        <button type="button" className={btnContorno} style={CAMPO} disabled={enviando} onClick={onEnviar}>
          {enviando ? 'Enviando…' : 'Enviar ahora'}
        </button>
      )}
    </div>
  );
}

/** Una sola región anuncia la carga; el esqueleto de «Entregas» es solo visual (anunciar=false). */
export function EsqueletoParadas({ anunciar = true }: { anunciar?: boolean }) {
  return (
    <div {...(anunciar ? { role: 'status', 'aria-label': 'Cargando su ruta…' } : { 'aria-hidden': true })} className="space-y-3">
      {[0, 1].map((k) => (
        <div key={k} data-kit="esqueleto" className="card p-4">
          <div className="kit-esqueleto h-5 w-2/3" />
          <div className="kit-esqueleto mt-3 h-4 w-1/2" />
          <div className="kit-esqueleto mt-3 h-4 w-1/3" />
        </div>
      ))}
    </div>
  );
}

// ─────────── Conflictos al sincronizar (409) ───────────

export function SeccionConflictos({ conflictos, onListo, onAgregar }: {
  conflictos: Conflicto[]; onListo: (id: string) => void; onAgregar: (c: Conflicto) => void;
}) {
  if (conflictos.length === 0) return null;
  return (
    <section aria-labelledby="conflictos-titulo" className="space-y-3">
      <h2 id="conflictos-titulo" className="text-xl font-bold" style={titulo}>Cambios que no se guardaron · {conflictos.length}</h2>
      <p className="text-base" style={textoSecundario}>Operaciones cambió algo de su ruta antes de que llegaran. Revise cada uno.</p>
      <ul className="space-y-3">
        {conflictos.map((c) => (
          <li key={c.id} className="card space-y-2 p-4" style={{ borderColor: 'var(--kit-naranja-texto)' }}>
            <Estado tono="danger" icono={<Alerta size={20} aria-hidden="true" />}>No se guardó</Estado>
            {c.tipo === 'reasignada' ? (
              <>
                <h3 className="text-lg font-semibold leading-snug" style={textoPrimario}>{c.organismo} ya no está en su ruta</h3>
                <p className="text-base" style={textoPrimario}>
                  Operaciones le pasó la recogida {c.recogida} de ese organismo a otro mensajero antes de que llegaran sus marcas.
                  No se guardaron: {plural(c.recogidos?.length ?? 0, 'recogida', 'recogidas')} ({lista((c.recogidos ?? []).map(formatoPlaca))})
                  {c.noEstaban?.length ? <> y {plural(c.noEstaban.length, 'que no estaba', 'que no estaban')} ({lista(c.noEstaban.map(formatoPlaca))})</> : null}.
                </p>
                <p className="text-base font-semibold" style={textoPrimario}>Si tiene esas licencias en la mano, llame a Operaciones antes de entregarlas.</p>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button type="button" className={btnContorno} style={CAMPO} onClick={() => onListo(c.id)}>Reintentar</button>
                  <button type="button" className={btnContorno} style={CAMPO} onClick={() => onListo(c.id)}>Entendido</button>
                </div>
                <p className="text-base" style={textoSecundario}>«Reintentar» sirve si Operaciones se la devuelve.</p>
              </>
            ) : (
              <>
                <h3 className="text-lg font-semibold leading-snug" style={textoPrimario}>{formatoPlaca(c.placa ?? '')} salió de su lista</h3>
                <p className="text-base" style={textoPrimario}>
                  Operaciones la devolvió a pendientes antes de que llegara su «La recogí» en {c.organismo}.
                </p>
                <p className="text-base font-semibold" style={textoPrimario}>Si la tiene en la mano, agréguela a la parada: queda como recogida.</p>
                <div className="grid grid-cols-1 gap-2 pt-1 min-[360px]:grid-cols-2">
                  <button type="button" className={btnContorno} style={CAMPO} onClick={() => onAgregar(c)}>Agregarla a la parada</button>
                  <button type="button" className={btnContorno} style={CAMPO} onClick={() => onListo(c.id)}>No la tengo</button>
                </div>
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

// ─────────── Entregas (existentes; solo cambia el copy: usted y «licencia») ───────────

export function TarjetaEntregaRuta({ entrega }: { entrega: Entrega }) {
  const placas = entrega.placas.map(formatoPlaca).join(', ');
  return (
    <article className="card p-4">
      <div className="flex items-start justify-between gap-2">
        <span className="text-lg font-semibold leading-snug" style={textoPrimario}>{entrega.compania}</span>
        {entrega.aFlit && <Estado tono="info">A FLIT</Estado>}
      </div>
      {entrega.direccion && <p className="text-base" style={textoSecundario}>{entrega.direccion}</p>}
      <p className="mt-1 text-base tabular-nums" style={textoSecundario}>{placas}</p>
      {entrega.aFlit ? (
        <>
          <p className="mt-2 text-base" style={textoSecundario}>Lleve estas licencias a FLIT. Allí firman la llegada.</p>
          <div className="mt-3 flex justify-end"><button type="button" className={flitBtnDanger} style={CAMPO}>Devolver el viaje</button></div>
        </>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={`${flitBtnPrimary} flex-1`} style={CAMPO}>Entregar</button>
          <button type="button" className={flitBtnDanger} style={CAMPO}>Devolver el viaje</button>
        </div>
      )}
    </article>
  );
}

// ─────────── Parada: ítems y agregados ───────────

const nombreTipo = (t: Item['tipo']) => (t === 'licencia' ? 'Licencia de tránsito' : 'Placa');

export function ItemParada({ item, onMarcar }: { item: Item; onMarcar: (m: Marca) => void }) {
  const nombre = `${formatoPlaca(item.placa)}, ${item.tipo === 'licencia' ? 'licencia de tránsito' : 'placa'}`;
  return (
    <li className="card p-4" data-item={item.placa}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Placa placa={item.placa} size="lg" />
        {item.marca === 'recogido' && <Estado tono="ok" icono={<Check size={20} aria-hidden="true" />}>Recogida</Estado>}
        {item.marca === 'no_estaba' && <Estado tono="neutro" icono={<Devolucion size={20} aria-hidden="true" />}>No estaba</Estado>}
      </div>
      <p className="mt-2 text-base" style={textoSecundario}>{nombreTipo(item.tipo)} · {nombreCompania(item.compania)}</p>
      <div role="group" aria-label={nombre} className="mt-3 grid grid-cols-2 gap-2">
        <button type="button" aria-pressed={item.marca === 'recogido'} className={btnMarca} style={CAMPO} onClick={() => onMarcar('recogido')}>
          {item.marca === 'recogido' && <Check size={20} aria-hidden="true" />}La recogí
        </button>
        <button type="button" aria-pressed={item.marca === 'no_estaba'} className={btnMarca} style={CAMPO} onClick={() => onMarcar('no_estaba')}>
          {item.marca === 'no_estaba' && <Check size={20} aria-hidden="true" />}No estaba
        </button>
      </div>
      {item.sinEnviar && (
        <p className="mt-2 inline-flex items-center gap-1.5 text-base" style={textoSecundario}>
          <NubeSin size={20} aria-hidden="true" />Sin enviar: se envía al recuperar la señal.
        </p>
      )}
    </li>
  );
}

export const TEXTO_EXTRA: Record<ResultadoExtra, { tono: Tono; estado: string; texto: string; entra: boolean }> = {
  enlazado: { tono: 'ok', estado: 'Agregada', texto: 'Queda como recogida en esta parada.', entra: true },
  excluido: {
    tono: 'ok', estado: 'Agregada',
    texto: 'Estaba marcada como «Lo gestiona el cliente». Como usted la recogió, entra a esta parada y Operaciones queda avisada.', entra: true,
  },
  reubicado: {
    tono: 'ok', estado: 'Agregada',
    texto: 'Estaba en la lista de otra parada. Como usted la tiene, pasa a esta y Operaciones queda avisada.', entra: true,
  },
  duplicado: {
    tono: 'danger', estado: 'No entró',
    texto: 'Esta licencia ya se había recogido antes. No entra a esta parada y Operaciones queda avisada. Guárdela aparte y llévela a FLIT.', entra: false,
  },
  pendiente_tramite: {
    tono: 'warn', estado: 'Sin trámite',
    texto: 'No encontramos un trámite aprobado para esta placa. Va con la firma, sin acta: Operaciones elige el trámite. Llévela a FLIT.', entra: true,
  },
  por_revisar: { tono: 'neutro', estado: 'Por revisar', texto: 'Sin señal: la revisamos al recuperar la señal.', entra: true },
};

export function FilaExtra({ extra }: { extra: Extra }) {
  const t = TEXTO_EXTRA[extra.resultado];
  return (
    <li className="card p-4" data-extra={extra.resultado}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Placa placa={extra.placa} size="lg" />
        <Estado tono={t.tono} icono={t.entra && t.tono === 'ok' ? <Check size={20} aria-hidden="true" /> : <Alerta size={20} aria-hidden="true" />}>{t.estado}</Estado>
      </div>
      <p className="mt-2 text-base" style={textoPrimario}>{nombreTipo(extra.tipo)}{extra.compania ? ` · ${nombreCompania(extra.compania)}` : ''}</p>
      <p className="mt-1 text-base" style={textoSecundario}>{t.texto}</p>
    </li>
  );
}

/** Pie fijo de cada paso: una sola primaria, siempre a mano con el pulgar. */
export function PieFijo({ children }: { children: ReactNode }) {
  return (
    <div data-pie-fijo className="sticky bottom-3 z-10 space-y-2 rounded-xl border p-3 lg:bottom-6"
      style={{ background: 'var(--color-surface)', borderColor: 'var(--color-border)' }}>
      {children}
    </div>
  );
}

export function BotonAtras({ texto, onClick }: { texto: string; onClick: () => void }) {
  return (
    <button type="button" className={enlaceAtras} style={{ ...CAMPO, color: 'var(--color-text-secondary)' }} onClick={onClick}>
      <Izquierda size={20} aria-hidden="true" />{texto}
    </button>
  );
}

// ─────────── Diálogos del cierre ───────────

export function ModalFaltan({ placas, total, onVolver, onSeguir }: {
  placas: string[]; total: number; onVolver: () => void; onSeguir: () => void;
}) {
  const ninguno = placas.length === total;
  const visibles = placas.slice(0, 4).map(formatoPlaca);
  const resto = placas.length - visibles.length;
  return (
    <FlitModal title={ninguno ? '¿No estaba ninguno?' : `¿No estaban los ${placas.length} que faltan?`} onClose={onVolver}>
      <div className="space-y-4">
        <p className="text-base" style={textoPrimario}>
          {ninguno
            ? `Si sigue, los ${total} quedan como «No estaba» y vuelven a pendientes. La parada se cierra sin firma.`
            : <>Si sigue, quedan como «No estaba» y vuelven a pendientes para otra recogida: {resto > 0 ? `${visibles.join(', ')} y ${plural(resto, 'más', 'más')}` : lista(visibles)}.</>}
        </p>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" className={btnContorno} style={CAMPO} onClick={onVolver}>Volver a marcar</button>
          <button type="button" className={flitBtnPrimary} style={CAMPO} onClick={onSeguir}>{ninguno ? 'Sí, no estaba ninguno' : 'Sí, no estaban'}</button>
        </div>
      </div>
    </FlitModal>
  );
}

export interface Desvio { motivo: string; nota: string }

export function ModalPasarPorFlit({ compania, n, onCancelar, onGuardar }: {
  compania: string; n: number; onCancelar: () => void; onGuardar: (d: Desvio) => void;
}) {
  const [motivo, setMotivo] = useState('');
  const [nota, setNota] = useState('');
  const [intento, setIntento] = useState(false);
  return (
    <FlitModal antetitulo={`${compania} · ${plural(n, 'documento', 'documentos')}`} title="Pasar por FLIT" onClose={onCancelar}>
      <div className="space-y-4 [&_select]:text-base [&_textarea]:text-base">
        <p className="text-base" style={textoPrimario}>Esta compañía recibe sus documentos directo. Si los lleva a FLIT, diga por qué.</p>
        <FlitSelect label="Motivo" required value={motivo} onChange={setMotivo}
          opciones={[{ valor: '', etiqueta: 'Elija un motivo' }, ...MOTIVOS_MENSAJERO.map((m) => ({ valor: m.id, etiqueta: m.nombre }))]}
          error={intento && !motivo ? 'Elija un motivo.' : null} />
        <FlitField label="Nota (opcional)">
          <textarea className={flitInp} rows={2} maxLength={300} value={nota} onChange={(e) => setNota(e.target.value)} />
        </FlitField>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" className={btnContorno} style={CAMPO} onClick={onCancelar}>Cancelar</button>
          <button type="button" className={flitBtnPrimary} style={CAMPO}
            onClick={() => { setIntento(true); if (motivo) onGuardar({ motivo, nota }); }}>Pasar por FLIT</button>
        </div>
      </div>
    </FlitModal>
  );
}

export function LoteDestino({ compania, n, defecto, desvio, onPasar, onDirecto }: {
  compania: string; n: number; defecto: 'flit' | 'cliente'; desvio: Desvio | null; onPasar: () => void; onDirecto: () => void;
}) {
  const motivo = MOTIVOS_MENSAJERO.find((m) => m.id === desvio?.motivo)?.nombre;
  return (
    <li className="card space-y-2 p-4">
      <h4 className="text-lg font-semibold leading-snug" style={textoPrimario}>{compania}</h4>
      <p className="text-base" style={textoSecundario}>{plural(n, 'documento', 'documentos')}</p>
      {defecto === 'flit' ? (
        <Estado tono="primario">Va a FLIT</Estado>
      ) : desvio ? (
        <>
          <Estado tono="warn">Pasa por FLIT</Estado>
          <p className="text-base" style={textoSecundario}>Motivo: {motivo}{desvio.nota ? `. ${desvio.nota}` : ''}</p>
          <button type="button" className={`${btnContorno} w-full`} style={CAMPO} onClick={onDirecto}>Llevarlos directo</button>
        </>
      ) : (
        <>
          <Estado tono="primario">Va directo a la compañía</Estado>
          <button type="button" className={`${btnContorno} w-full`} style={CAMPO} onClick={onPasar}>Pasarlos por FLIT</button>
        </>
      )}
    </li>
  );
}
