// «Mi ruta» del mensajero con las paradas por OT (Épica #15021, bloque 2). Maqueta DESCARTABLE: una pantalla por paso
// (lista → parada → agregar → cierre → cerrada), como el paso de entrega de hoy, que sustituye el contenido de la página.
// Interactiva: marcar, buscar placa, agregar, pasar un lote por FLIT, firmar y cerrar. Sin API: estado local.
import { useEffect, useRef, useState, type RefObject } from 'react';
import PageHeaderCard from '@/components/flit/PageHeaderCard';
import FlitAcordeon from '@/components/flit/FlitAcordeon';
import Placa, { formatoPlaca } from '@/components/flit/Placa';
import FirmaCanvas from '@/components/flito/FirmaCanvas';
import { FlitField, flitInp } from '@/components/flit/flitPageKit';
import {
  AvisoSenal, BotonAtras, CAMPO, Camara, Check, Derecha, EsqueletoParadas, FilaExtra, ItemParada, LoteDestino, Mas,
  ModalFaltan, ModalPasarPorFlit, NubeSin, PieFijo, SeccionConflictos, TEXTO_EXTRA, TarjetaEntregaRuta, TarjetaParada,
  btnContorno, btnFila, btnPrimario, marcados, textoPrimario, textoSecundario, titulo, type Desvio,
} from './piezasRuta';
import {
  COMPANIAS, VISTA, conflictosIniciales, destinoDe, entregasIniciales, nombreCompania, paradasIniciales, plural,
  type Conflicto, type Entrega, type Marca, type Parada,
} from './mocks';

type Pantalla =
  | { tipo: 'ruta' }
  | { tipo: 'parada'; id: string }
  | { tipo: 'extra'; id: string; placa?: string }
  | { tipo: 'cierre'; id: string }
  | { tipo: 'cerrada'; id: string; offline: boolean };

function pantallaInicial(): Pantalla {
  if (['parada', 'parada-lista', 'extra-resultados', 'faltan', 'nada-recogido'].includes(VISTA)) return { tipo: 'parada', id: 'p1' };
  if (VISTA === 'extra') return { tipo: 'extra', id: 'p1', placa: 'ZZC305' };
  if (VISTA.startsWith('cierre')) return { tipo: 'cierre', id: 'p1' };
  if (VISTA === 'cerrada' || VISTA === 'cerrada-offline') return { tipo: 'cerrada', id: 'p1', offline: VISTA === 'cerrada-offline' };
  return { tipo: 'ruta' };
}

/** Foco al título de cada paso: quien usa lector de pantalla sabe dónde quedó. */
function useFoco(ref: RefObject<HTMLHeadingElement | null>) {
  useEffect(() => { ref.current?.focus({ preventScroll: true }); window.scrollTo(0, 0); }, [ref]);
}

/** Lo que entra a la firma: lo marcado «La recogí» y los agregados que entran. */
function resumenCierre(p: Parada) {
  const recogidos = [
    ...p.items.filter((i) => i.marca === 'recogido').map((i) => ({ placa: i.placa, compania: i.compania })),
    ...p.extras.filter((x) => TEXTO_EXTRA[x.resultado].entra && x.compania).map((x) => ({ placa: x.placa, compania: x.compania as string })),
  ];
  const sinTramite = p.extras.filter((x) => x.resultado === 'pendiente_tramite').length;
  const noEstaban = p.items.filter((i) => i.marca !== 'recogido').length;
  const lotes = COMPANIAS
    .map((c) => ({ id: c.id, nombre: c.nombre, n: recogidos.filter((r) => r.compania === c.id).length }))
    .filter((l) => l.n > 0);
  return { recogidos: recogidos.length, sinTramite, noEstaban, lotes };
}

const ORDEN = (p: Parada) => {
  const h = marcados(p);
  if (p.cierreSinEnviar) return 3;
  return h === p.items.length ? 0 : h > 0 ? 1 : 2;
};

export default function RutaMensajero() {
  const [paradas, setParadas] = useState<Parada[]>(paradasIniciales);
  const [entregas, setEntregas] = useState<Entrega[]>(entregasIniciales);
  const [conflictos, setConflictos] = useState<Conflicto[]>(conflictosIniciales);
  const [pantalla, setPantalla] = useState<Pantalla>(pantallaInicial);
  const [faltan, setFaltan] = useState(VISTA === 'faltan' || VISTA === 'nada-recogido');
  const [desvios, setDesvios] = useState<Record<string, Desvio>>(VISTA === 'cierre-listo' ? { renting: { motivo: 'm-pidio', nota: '' } } : {});
  const [pasarDe, setPasarDe] = useState<string | null>(VISTA === 'cierre-flit' ? 'renting' : null);
  const [anuncio, setAnuncio] = useState('');
  const online = VISTA !== 'offline';
  const carga: 'cargando' | 'error' | 'ok' = VISTA === 'cargando' ? 'cargando' : VISTA === 'error' ? 'error' : 'ok';
  const parada = pantalla.tipo === 'ruta' ? undefined : paradas.find((p) => p.id === pantalla.id);

  const marcar = (paradaId: string, itemId: string, m: Marca) => {
    setParadas((ps) => ps.map((p) => (p.id !== paradaId ? p : { ...p, items: p.items.map((i) => (i.id === itemId ? { ...i, marca: m } : i)) })));
    const p = paradas.find((x) => x.id === paradaId);
    const it = p?.items.find((i) => i.id === itemId);
    if (p && it) {
      const quedan = p.items.filter((i) => i.id !== itemId && i.marca === 'pendiente').length;
      setAnuncio(`${formatoPlaca(it.placa)}: ${m === 'recogido' ? 'la recogió' : 'no estaba'}. ${quedan === 0 ? 'Todos marcados.' : `Faltan ${quedan} por marcar.`}`);
    }
  };
  const agregar = (paradaId: string, placa: string) => {
    setParadas((ps) => ps.map((p) => (p.id !== paradaId ? p : {
      ...p, extras: [...p.extras, { id: `x-${Date.now()}`, placa, tipo: 'licencia', compania: 'leasing', resultado: 'enlazado' }],
    })));
    setAnuncio(`${formatoPlaca(placa)} agregada a la parada como recogida.`);
  };
  const volverARuta = (cerradaId?: string) => {
    if (cerradaId) {
      const p = paradas.find((x) => x.id === cerradaId);
      if (p) {
        const r = resumenCierre(p);
        setEntregas((es) => [...es, ...r.lotes.map((l) => ({
          id: `e-${l.id}`, compania: l.nombre, aFlit: destinoDe(l.id) === 'flit' || !!desvios[l.id],
          placas: p.items.filter((i) => i.compania === l.id && i.marca === 'recogido').map((i) => i.placa),
        }))]);
      }
      setParadas((ps) => ps.filter((x) => x.id !== cerradaId));
    }
    setPantalla({ tipo: 'ruta' });
  };

  return (
    <div className="mx-auto max-w-md space-y-5 p-3 pb-24 [&_input]:text-base [&_select]:text-base [&_textarea]:text-base">
      <PageHeaderCard title="Mi ruta" icono="flito-ruta" miga={[]}
        subtitle={pantalla.tipo === 'ruta' ? 'Recoja los documentos de cada parada y entréguelos firmados.' : undefined}
        actions={pantalla.tipo === 'ruta' ? (
          <button type="button" className={btnContorno} style={CAMPO}>Mis recogidas <Derecha size={18} aria-hidden="true" /></button>
        ) : undefined} />
      <AvisoSenal online={online} pendientes={online ? 0 : 3} enviando={false} onEnviar={() => undefined} />
      <p className="sr-only" aria-live="polite">{anuncio}</p>

      {pantalla.tipo === 'ruta' && (
        <Lista carga={carga} paradas={paradas} entregas={entregas} conflictos={conflictos}
          onAbrir={(id) => setPantalla({ tipo: 'parada', id })}
          onListo={(id) => setConflictos((cs) => cs.filter((c) => c.id !== id))}
          onAgregar={(c) => { setConflictos((cs) => cs.filter((x) => x.id !== c.id)); agregar('p2', c.placa ?? ''); }} />
      )}
      {pantalla.tipo === 'parada' && parada && (
        <PantallaParada parada={parada} onVolver={() => setPantalla({ tipo: 'ruta' })}
          onMarcar={(itemId, m) => marcar(parada.id, itemId, m)}
          onAgregar={(placa) => setPantalla({ tipo: 'extra', id: parada.id, placa })}
          onContinuar={() => (marcados(parada) < parada.items.length ? setFaltan(true) : setPantalla({ tipo: 'cierre', id: parada.id }))} />
      )}
      {pantalla.tipo === 'extra' && parada && (
        <PantallaExtra parada={parada} placaInicial={pantalla.placa ?? ''}
          onVolver={() => setPantalla({ tipo: 'parada', id: parada.id })}
          onAgregar={(placa) => { agregar(parada.id, placa); setPantalla({ tipo: 'parada', id: parada.id }); }} />
      )}
      {pantalla.tipo === 'cierre' && parada && (
        <PantallaCierre parada={parada} desvios={desvios}
          onAtras={() => setPantalla({ tipo: 'parada', id: parada.id })}
          onPasar={setPasarDe}
          onDirecto={(cia) => setDesvios((d) => { const n = { ...d }; delete n[cia]; return n; })}
          onCerrado={() => setPantalla({ tipo: 'cerrada', id: parada.id, offline: false })} />
      )}
      {pantalla.tipo === 'cerrada' && parada && (
        <PantallaCerrada parada={parada} desvios={desvios} offline={pantalla.offline} onVolver={() => volverARuta(parada.id)} />
      )}

      {faltan && parada && (
        <ModalFaltan placas={parada.items.filter((i) => i.marca === 'pendiente').map((i) => i.placa)} total={parada.items.length}
          onVolver={() => setFaltan(false)}
          onSeguir={() => {
            setParadas((ps) => ps.map((p) => (p.id !== parada.id ? p : { ...p, items: p.items.map((i) => (i.marca === 'pendiente' ? { ...i, marca: 'no_estaba' } : i)) })));
            setFaltan(false);
            setPantalla({ tipo: 'cierre', id: parada.id });
          }} />
      )}
      {pasarDe && parada && (
        <ModalPasarPorFlit compania={nombreCompania(pasarDe)} n={resumenCierre(parada).lotes.find((l) => l.id === pasarDe)?.n ?? 0}
          onCancelar={() => setPasarDe(null)}
          onGuardar={(d) => { setDesvios((x) => ({ ...x, [pasarDe]: d })); setPasarDe(null); }} />
      )}
    </div>
  );
}

function Lista({ carga, paradas, entregas, conflictos, onAbrir, onListo, onAgregar }: {
  carga: 'cargando' | 'error' | 'ok'; paradas: Parada[]; entregas: Entrega[]; conflictos: Conflicto[];
  onAbrir: (id: string) => void; onListo: (id: string) => void; onAgregar: (c: Conflicto) => void;
}) {
  const [sinParada, setSinParada] = useState(false);
  if (carga === 'error') {
    return (
      <div role="alert" className="card space-y-3 p-4">
        <p className="text-base font-semibold" style={{ color: 'var(--kit-rojo-texto)' }}>No pudimos cargar su ruta.</p>
        <p className="text-base" style={textoPrimario}>Revise la señal e inténtelo de nuevo. Lo que ya marcó en el celular no se pierde.</p>
        <button type="button" className={`${btnContorno} w-full`} style={CAMPO}>Reintentar</button>
      </div>
    );
  }
  const orden = [...paradas].sort((a, b) => ORDEN(a) - ORDEN(b) || a.recogida - b.recogida || a.organismo.localeCompare(b.organismo));
  return (
    <>
      <SeccionConflictos conflictos={conflictos} onListo={onListo} onAgregar={onAgregar} />
      <section aria-labelledby="recoger-titulo" className="space-y-3">
        <h2 id="recoger-titulo" className="text-xl font-bold" style={titulo}>Para recoger{carga === 'ok' ? ` · ${paradas.length}` : ''}</h2>
        {carga === 'cargando' ? <EsqueletoParadas />
          : paradas.length === 0 ? (
            <p className="card p-4 text-base" style={textoSecundario}>No tiene paradas por recoger. Cuando Operaciones le mande una recogida, aparece aquí.</p>
          ) : (
            <ul className="space-y-3">{orden.map((p) => <li key={p.id}><TarjetaParada parada={p} onAbrir={() => onAbrir(p.id)} /></li>)}</ul>
          )}
      </section>
      <section aria-labelledby="entregas-titulo" className="space-y-3">
        <h2 id="entregas-titulo" className="text-xl font-bold" style={titulo}>Entregas{carga === 'ok' ? ` · ${entregas.length}` : ''}</h2>
        {carga === 'cargando' ? <EsqueletoParadas anunciar={false} />
          : entregas.length === 0 ? (
            <p className="card p-4 text-base" style={textoSecundario}>No tiene viajes para entregar. Cuando cierre una parada o le despachen un viaje, aparece aquí.</p>
          ) : (
            <ul className="space-y-3">{entregas.map((e) => <li key={e.id}><TarjetaEntregaRuta entrega={e} /></li>)}</ul>
          )}
      </section>
      {carga === 'ok' && (
        <FlitAcordeon nivel={2} titulo="Recoger sin parada" abierto={sinParada} onToggle={() => setSinParada((v) => !v)}
          descripcion="Solo si le entregan licencias en un organismo donde no tiene parada.">
          <p className="text-base" style={textoSecundario}>Aquí sigue «Recoger licencias» como hoy: escanear o ingresar a mano y firmar (pregunta P1).</p>
        </FlitAcordeon>
      )}
    </>
  );
}

function PantallaParada({ parada, onVolver, onMarcar, onAgregar, onContinuar }: {
  parada: Parada; onVolver: () => void; onMarcar: (itemId: string, m: Marca) => void;
  onAgregar: (placa?: string) => void; onContinuar: () => void;
}) {
  const ref = useRef<HTMLHeadingElement>(null);
  useFoco(ref);
  const [busca, setBusca] = useState('');
  const limpia = busca.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const total = parada.items.length;
  const quedan = total - marcados(parada);
  const visibles = limpia ? parada.items.filter((i) => i.placa.includes(limpia)) : parada.items;
  return (
    <section aria-labelledby="parada-titulo" className="space-y-4">
      <BotonAtras texto="Mi ruta" onClick={onVolver} />
      <div>
        <h2 id="parada-titulo" ref={ref} tabIndex={-1} className="text-xl font-bold leading-snug" style={{ ...titulo, outline: 'none' }}>{parada.organismo}</h2>
        <p className="text-base" style={textoSecundario}>Recogida {parada.recogida} · {parada.hora} · {plural(total, 'documento', 'documentos')}</p>
      </div>
      <p className="text-base" style={textoPrimario}>Marque cada documento cuando se lo entreguen. No hace falta escanearlo.</p>
      {total > 8 && (
        <FlitField label="Buscar placa">
          <input className={flitInp} value={busca} autoComplete="off" autoCapitalize="characters" spellCheck={false}
            onChange={(e) => setBusca(e.target.value)} />
        </FlitField>
      )}
      {visibles.length === 0 ? (
        <div className="card space-y-3 p-4" role="status">
          <p className="text-base" style={textoPrimario}>{formatoPlaca(limpia)} no está en la lista de esta parada.</p>
          <button type="button" className={`${btnContorno} w-full`} style={CAMPO} onClick={() => onAgregar(limpia)}>
            <Mas size={20} aria-hidden="true" />Agregar {formatoPlaca(limpia)}
          </button>
        </div>
      ) : (
        <ul className="space-y-3" aria-label={`Documentos de ${parada.organismo}`}>
          {visibles.map((i) => <ItemParada key={i.id} item={i} onMarcar={(m) => onMarcar(i.id, m)} />)}
        </ul>
      )}
      {parada.extras.length > 0 && (
        <section aria-labelledby="agregados-titulo" className="space-y-3">
          <h3 id="agregados-titulo" className="text-lg font-bold" style={titulo}>Agregados en esta parada · {parada.extras.length}</h3>
          <ul className="space-y-3">{parada.extras.map((x) => <FilaExtra key={x.id} extra={x} />)}</ul>
        </section>
      )}
      <button type="button" className={btnFila} style={CAMPO} onClick={() => onAgregar()}>
        <Mas size={20} aria-hidden="true" />Agregar uno que no está en la lista
      </button>
      <PieFijo>
        <p className="text-base font-semibold" style={textoPrimario}>{quedan === 0 ? 'Todos marcados.' : `Faltan ${quedan} por marcar.`}</p>
        <button type="button" className={btnPrimario} style={CAMPO} onClick={onContinuar}>Continuar al cierre</button>
      </PieFijo>
    </section>
  );
}

function PantallaExtra({ parada, placaInicial, onVolver, onAgregar }: {
  parada: Parada; placaInicial: string; onVolver: () => void; onAgregar: (placa: string) => void;
}) {
  const ref = useRef<HTMLHeadingElement>(null);
  useFoco(ref);
  const [placa, setPlaca] = useState(placaInicial);
  const valida = /^[A-Z0-9]{5,7}$/.test(placa);
  return (
    <section aria-labelledby="extra-titulo" className="space-y-4">
      <BotonAtras texto="Volver a la parada" onClick={onVolver} />
      <div>
        <h2 id="extra-titulo" ref={ref} tabIndex={-1} className="text-xl font-bold leading-snug" style={{ ...titulo, outline: 'none' }}>Agregar a esta parada</h2>
        <p className="text-base" style={textoSecundario}>{parada.organismo} · Recogida {parada.recogida}</p>
      </div>
      <p className="text-base" style={textoPrimario}>Si le entregan un documento que no está en su lista, agréguelo aquí: queda como recogido.</p>
      <FlitField label="Placa">
        <input className={flitInp} value={placa} autoComplete="off" autoCapitalize="characters" spellCheck={false}
          onChange={(e) => setPlaca(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 7))} />
      </FlitField>
      {valida && (
        <div role="status" className="card space-y-1 p-4">
          <Placa placa={placa} size="lg" />
          <p className="text-base" style={textoPrimario}>Chevrolet Spark · 2021</p>
          <p className="text-base" style={textoSecundario}>Leasing Prueba S.A. · Traspaso</p>
        </div>
      )}
      <p className="text-base" style={textoSecundario}>Si la licencia tiene el código, también puede escanearla:</p>
      <button type="button" className={`${btnContorno} w-full`} style={CAMPO}>
        <Camara size={20} aria-hidden="true" />Escanear la licencia
      </button>
      <PieFijo>
        <button type="button" className={btnPrimario} style={CAMPO} disabled={!valida} onClick={() => onAgregar(placa)}>Agregar a la parada</button>
      </PieFijo>
    </section>
  );
}

const NOMBRE_OK = /^[^\d]{3,}$/;

function PantallaCierre({ parada, desvios, onAtras, onPasar, onDirecto, onCerrado }: {
  parada: Parada; desvios: Record<string, Desvio>; onAtras: () => void; onPasar: (cia: string) => void;
  onDirecto: (cia: string) => void; onCerrado: () => void;
}) {
  const ref = useRef<HTMLHeadingElement>(null);
  useFoco(ref);
  const r = resumenCierre(parada);
  const nada = r.recogidos === 0 && r.sinTramite === 0;
  const [nombre, setNombre] = useState(VISTA === 'cierre-listo' ? 'Funcionaria Demo' : '');
  const [firma, setFirma] = useState<string | null>(null);
  const [intento, setIntento] = useState(VISTA === 'cierre-error');
  const [cerrando, setCerrando] = useState(false);
  const errNombre = intento && !NOMBRE_OK.test(nombre.trim()) ? 'Escriba el nombre completo de quien entrega.' : null;
  const errFirma = intento && !firma ? 'Falta la firma de quien entrega.' : null;
  const cerrar = () => {
    setIntento(true);
    if (!nada && (!NOMBRE_OK.test(nombre.trim()) || !firma)) return;
    setCerrando(true);
    window.setTimeout(onCerrado, 700);
  };
  return (
    <section aria-labelledby="cierre-titulo" className="space-y-4">
      <BotonAtras texto="Volver a la parada" onClick={onAtras} />
      <div>
        <h2 id="cierre-titulo" ref={ref} tabIndex={-1} className="text-xl font-bold leading-snug" style={{ ...titulo, outline: 'none' }}>Cerrar la parada</h2>
        <p className="text-base" style={textoSecundario}>{parada.organismo} · Recogida {parada.recogida}</p>
      </div>
      <p className="text-base font-semibold" style={textoPrimario}>
        {plural(r.recogidos, 'recogido', 'recogidos')}{r.noEstaban ? ` · ${r.noEstaban} no estaban` : ''}{r.sinTramite ? ` · ${r.sinTramite} sin trámite` : ''}
      </p>
      {nada ? (
        <p className="card p-4 text-base" style={textoPrimario}>No recogió nada en esta parada. Los {parada.items.length} vuelven a pendientes y la parada se cierra sin firma.</p>
      ) : (
        <>
          <section aria-labelledby="destinos-titulo" className="space-y-3">
            <h3 id="destinos-titulo" className="text-lg font-bold" style={titulo}>A dónde va cada compañía</h3>
            <ul className="space-y-3">
              {r.lotes.map((l) => (
                <LoteDestino key={l.id} compania={l.nombre} n={l.n} defecto={destinoDe(l.id)} desvio={desvios[l.id] ?? null}
                  onPasar={() => onPasar(l.id)} onDirecto={() => onDirecto(l.id)} />
              ))}
            </ul>
          </section>
          {r.noEstaban > 0 && <p className="text-base" style={textoSecundario}>Los {r.noEstaban} que no estaban vuelven a pendientes.</p>}
          <fieldset className="space-y-3 border-t pt-4" style={{ borderColor: 'var(--color-border)' }} disabled={cerrando}>
            <legend className="text-lg font-bold" style={titulo}>Firma de quien entrega en el organismo</legend>
            <FlitField label="Nombre completo">
              <input className={flitInp} value={nombre} autoComplete="off" aria-invalid={!!errNombre}
                aria-describedby={errNombre ? 'err-nombre' : undefined} onChange={(e) => setNombre(e.target.value)} />
            </FlitField>
            {errNombre && <p id="err-nombre" className="text-base" style={{ color: 'var(--kit-rojo-texto)' }}>{errNombre}</p>}
            <div>
              <span className="mb-1 block text-base font-semibold" style={textoPrimario}>Firma</span>
              <FirmaCanvas onChange={setFirma} label={firma ? 'Firma de quien entrega, capturada' : 'Firma de quien entrega, vacía'} />
              {errFirma && <p role="alert" className="mt-1 text-base" style={{ color: 'var(--kit-rojo-texto)' }}>{errFirma}</p>}
            </div>
            <p className="text-base" style={textoSecundario}>
              {r.lotes.length > 1 ? `Una firma sirve para las ${r.lotes.length} actas: una por compañía.` : 'Con esta firma queda el acta de la compañía.'}
              {' '}No se pide cédula.
            </p>
          </fieldset>
        </>
      )}
      <PieFijo>
        <button type="button" className={btnPrimario} style={CAMPO} disabled={cerrando} onClick={cerrar}>{cerrando ? 'Cerrando…' : 'Cerrar la parada'}</button>
      </PieFijo>
    </section>
  );
}

function PantallaCerrada({ parada, desvios, offline, onVolver }: {
  parada: Parada; desvios: Record<string, Desvio>; offline: boolean; onVolver: () => void;
}) {
  const ref = useRef<HTMLHeadingElement>(null);
  useFoco(ref);
  const r = resumenCierre(parada);
  return (
    <section aria-labelledby="cerrada-titulo" className="card space-y-3 p-4">
      <h2 id="cerrada-titulo" ref={ref} tabIndex={-1} className="inline-flex items-center gap-2 text-xl font-bold outline-none"
        style={{ color: offline ? 'var(--color-heading)' : 'var(--kit-verde-texto)', outline: 'none' }}>
        {offline ? <NubeSin size={26} aria-hidden="true" /> : <Check size={26} aria-hidden="true" />}
        {offline ? 'Cierre guardado en el celular' : 'Parada cerrada'}
      </h2>
      <p className="text-base" style={textoSecundario}>{parada.organismo} · Recogida {parada.recogida}</p>
      {offline && (
        <p className="text-base" style={textoPrimario}>
          Se envía solo al recuperar la señal. Mientras tanto la parada sigue en su ruta como «Cierre sin enviar» y sus entregas aparecen cuando se envíe. Puede seguir con la siguiente.
        </p>
      )}
      <p className="text-base font-semibold" style={textoPrimario}>{plural(r.recogidos, 'recogido', 'recogidos')}:</p>
      <ul className="list-disc space-y-1 pl-6 text-base" style={textoPrimario}>
        {r.lotes.map((l) => (
          <li key={l.id}>
            {l.n} de {l.nombre} {destinoDe(l.id) === 'flit' ? 'van a FLIT' : desvios[l.id] ? 'pasan por FLIT' : 'van directo a la compañía'}.
          </li>
        ))}
      </ul>
      {r.noEstaban > 0 && <p className="text-base" style={textoPrimario}>{r.noEstaban} no estaban: vuelven a pendientes.</p>}
      {!offline && <p className="text-base" style={textoSecundario}>Ya están en «Entregas» para que los lleve.</p>}
      <button type="button" className={btnPrimario} style={CAMPO} onClick={onVolver}>Volver a Mi ruta</button>
    </section>
  );
}
