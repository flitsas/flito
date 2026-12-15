// SOLO MAQUETA (Épica #15021, B5U): etapa «Entregas» (propuesta para `TabEntregas.tsx` como etapa + las actas vivas de
// `TabActas.tsx`). Lo que sale hacia el cliente: por despachar y en ruta. Las cerradas, a un clic («Cerradas») y en
// el historial de cada placa. «Todos los viajes» (la pestaña Entregas de hoy, con sus filtros) queda plegado al final.
import { useState } from 'react';
import StatusChip from '@/components/flit/StatusChip';
import FlitAcordeon from '@/components/flit/FlitAcordeon';
import FiltroSegmentado from '@/components/flit/FiltroSegmentado';
import { MenuFila } from '@/components/flit/MenuFila';
import { ErrorVista, Vacio } from '@/components/flit/Cargador';
import { FlitCard, FlitField, FlitTable, FlitTh, FlitTr, flitBtnSecondarySm, flitInp } from '@/components/flit/flitPageKit';
import { CabeceraEtapa } from './EtapasOperacion';
import { CIA_CENTRO, CIA_NORTE, CIA_SUR, ES_COMPANIA, ES_COORDINADOR, MENSAJERO_1, MENSAJERO_2, PAQUETERIA, VISTA } from './mocks';

const TINTA_1 = 'text-[color:var(--color-text-primary)]';
const TINTA_2 = 'text-[color:var(--color-text-secondary)]';
const TD = 'px-3.5 py-2 align-middle';
type Vista = 'curso' | 'cerradas';

function Dos({ arriba, abajo }: { arriba: string; abajo: string }) {
  return <span className="block min-w-0"><span className="block">{arriba}</span><span className={`block text-xs ${TINTA_2}`}>{abajo}</span></span>;
}

const POR_DESPACHAR = [
  { acta: 'Acta 1043', cia: CIA_NORTE, docs: 3, placas: 'ZZA107, ZZC311 y 1 más', con: MENSAJERO_1, dir: 'Sede principal (libreta)', prog: 'Hoy, 9:30 a. m.' },
  { acta: 'Acta 1044', cia: CIA_SUR, docs: 2, placas: 'ZZB230 y ZZB233', con: MENSAJERO_2, dir: 'Sin dirección por ahora', prog: 'Hoy, 10:10 a. m.' },
].filter((f) => !ES_COMPANIA || f.cia === CIA_NORTE).filter((f) => !ES_COORDINADOR || f.con === MENSAJERO_1);

const EN_RUTA = [
  { acta: 'Acta 1038', cia: CIA_CENTRO, docs: 4, con: `Mensajero · ${MENSAJERO_1}`, salio: 'Hoy, 8:15 a. m.', estado: 'Con el mensajero', tono: 'active' as const, paqueteria: false },
  { acta: 'Acta 1036', cia: CIA_SUR, docs: 1, con: `Paquetería · ${PAQUETERIA} · guía 9990001302`, salio: '11 dic.', estado: 'En tránsito', tono: 'warning' as const, paqueteria: true },
  { acta: 'Acta 1031', cia: CIA_NORTE, docs: 2, con: `Mensajero · ${MENSAJERO_1} · directo del organismo`, salio: '11 dic.', estado: 'Con el mensajero', tono: 'active' as const, paqueteria: false },
].filter((f) => !ES_COMPANIA || f.cia === CIA_NORTE).filter((f) => !ES_COORDINADOR || !f.paqueteria);

const CERRADAS = [
  { acta: 'Acta 1027', cia: CIA_NORTE, docs: 2, cerrada: '12 dic., 3:40 p. m.', estado: 'Entregada', tono: 'success' as const },
  { acta: 'Acta 1019', cia: CIA_SUR, docs: 2, cerrada: 'ayer, 2:35 p. m.', estado: 'Entregada', tono: 'success' as const },
  { acta: 'Acta 1012', cia: CIA_CENTRO, docs: 1, cerrada: '9 dic., 11:05 a. m.', estado: 'Devuelta a FLIT', tono: 'danger' as const },
  { acta: 'Acta 0991', cia: CIA_NORTE, docs: 1, cerrada: '5 dic., 4:40 p. m.', estado: 'Entregada', tono: 'success' as const },
].filter((f) => !ES_COMPANIA || f.cia === CIA_NORTE);

function Esqueleto() {
  return (
    <div role="status" aria-busy="true" aria-label="Cargando las entregas…" className="space-y-4">
      {[0, 1].map((i) => (
        <div key={i} className="card mt-0!" aria-hidden="true">
          <div className="kit-esqueleto h-4 w-40" />
          {[0, 1, 2].map((j) => <div key={j} className="kit-esqueleto mt-4 h-3 w-full opacity-60" />)}
        </div>
      ))}
    </div>
  );
}

export default function EtapaEntregas() {
  const [vista, setVista] = useState<Vista>(VISTA === 'entregas-cerradas' ? 'cerradas' : 'curso');
  const [viajes, setViajes] = useState(false);
  const fase = VISTA === 'entregas-cargando' ? 'cargando' : VISTA === 'entregas-error' ? 'error' : VISTA === 'entregas-vacio' ? 'vacio' : 'lleno';
  const puedeDespachar = !ES_COMPANIA && !ES_COORDINADOR;
  const enCurso = POR_DESPACHAR.length + EN_RUTA.length;

  return (
    <div className="space-y-4">
      <CabeceraEtapa titulo="Entregas">
        {ES_COMPANIA
          ? 'Lo que FLIT le envía: entregas programadas, en ruta y las ya firmadas.'
          : 'Lo que sale hacia el cliente: lo programado por despachar y lo que va en ruta, con un mensajero o por paquetería. Cuando el receptor firma, la entrega pasa a «Cerradas».'}
      </CabeceraEtapa>

      <FiltroSegmentado<Vista> ariaLabel="Qué entregas ver" valor={vista} onCambio={setVista}
        opciones={[{ valor: 'curso', etiqueta: fase === 'lleno' ? `En curso (${enCurso})` : 'En curso' }, { valor: 'cerradas', etiqueta: 'Cerradas · últimos 30 días' }]} />

      {fase === 'cargando' && <Esqueleto />}
      {fase === 'error' && (
        <FlitCard><ErrorVista texto="No pudimos cargar las entregas. Revise la conexión e intente de nuevo." onReintentar={() => undefined} /></FlitCard>
      )}
      {fase === 'vacio' && vista === 'curso' && (
        <FlitCard>
          <Vacio icono="check" texto="No hay entregas en curso."
            detalle="Cuando programe una entrega en «En FLIT», o un mensajero cierre una OT con destino al cliente, aparece aquí."
            accion={<button type="button" className={flitBtnSecondarySm} onClick={() => setVista('cerradas')}>Ver cerradas</button>} />
        </FlitCard>
      )}

      {fase === 'lleno' && vista === 'curso' && (
        <>
          <section aria-labelledby="t-despachar" className="space-y-2">
            <h2 id="t-despachar" className={`m-0 text-base font-semibold ${TINTA_1}`}>Por despachar · {POR_DESPACHAR.length}</h2>
            <p className={`m-0 text-sm ${TINTA_2}`}>
              {puedeDespachar ? 'Programadas y esperando al mensajero en FLIT. Despache cuando se las lleve: queda registrado con su usuario y la hora.' : 'Programadas y esperando al mensajero en FLIT.'}
            </p>
            <FlitTable label="Entregas por despachar">
              <thead><tr><FlitTh>Acta</FlitTh><FlitTh>Compañía</FlitTh><FlitTh>Documentos</FlitTh><FlitTh>Mensajero</FlitTh><FlitTh>Dirección</FlitTh><FlitTh>Programada</FlitTh><FlitTh><span className="sr-only">Acciones</span></FlitTh></tr></thead>
              <tbody>
                {POR_DESPACHAR.map((f) => (
                  <FlitTr key={f.acta}>
                    <td className={`${TD} whitespace-nowrap font-semibold`}>{f.acta}</td>
                    <td className={TD}>{f.cia}</td>
                    <td className={TD}><Dos arriba={`${f.docs} documentos`} abajo={f.placas} /></td>
                    <td className={TD}>{f.con}</td>
                    <td className={TD}>{f.dir}</td>
                    <td className={TD}>{f.prog}</td>
                    <td className={`${TD} whitespace-nowrap text-right`}>
                      <span className="inline-flex items-center gap-2">
                        {puedeDespachar && <button type="button" className={flitBtnSecondarySm}>Despachar</button>}
                        <MenuFila etiqueta={`Más acciones de ${f.acta}`} opciones={[
                          { id: 'ver', texto: 'Ver acta', onElegir: () => undefined },
                          { id: 'pdf', texto: 'Descargar PDF', onElegir: () => undefined },
                          ...(puedeDespachar ? [{ id: 'anular', texto: 'Anular el viaje', onElegir: () => undefined, tono: 'peligro' as const }] : []),
                        ]} />
                      </span>
                    </td>
                  </FlitTr>
                ))}
              </tbody>
            </FlitTable>
          </section>

          <section aria-labelledby="t-ruta" className="space-y-2 pt-2">
            <h2 id="t-ruta" className={`m-0 text-base font-semibold ${TINTA_1}`}>En ruta · {EN_RUTA.length}</h2>
            <p className={`m-0 text-sm ${TINTA_2}`}>Salieron hacia el cliente. Se cierran con la firma del receptor; la paquetería, cuando confirme que la transportadora entregó.</p>
            <FlitTable label="Entregas en ruta">
              <thead><tr><FlitTh>Acta</FlitTh><FlitTh>Compañía</FlitTh><FlitTh>Documentos</FlitTh><FlitTh>Va con</FlitTh><FlitTh>Salió</FlitTh><FlitTh>Estado</FlitTh><FlitTh><span className="sr-only">Acciones</span></FlitTh></tr></thead>
              <tbody>
                {EN_RUTA.map((f) => (
                  <FlitTr key={f.acta}>
                    <td className={`${TD} whitespace-nowrap font-semibold`}>{f.acta}</td>
                    <td className={TD}>{f.cia}</td>
                    <td className={`${TD} whitespace-nowrap`}>{f.docs} {f.docs === 1 ? 'documento' : 'documentos'}</td>
                    <td className={TD}>{f.con}</td>
                    <td className={`${TD} whitespace-nowrap`}>{f.salio}</td>
                    <td className={TD}><StatusChip tone={f.tono}>{f.estado}</StatusChip></td>
                    <td className={`${TD} whitespace-nowrap text-right`}>
                      {f.paqueteria && puedeDespachar
                        ? <button type="button" className={flitBtnSecondarySm}>La transportadora entregó</button>
                        : <button type="button" className={flitBtnSecondarySm}>Ver acta</button>}
                    </td>
                  </FlitTr>
                ))}
              </tbody>
            </FlitTable>
          </section>
        </>
      )}

      {fase !== 'cargando' && fase !== 'error' && vista === 'cerradas' && (
        <section aria-labelledby="t-cerradas" className="space-y-2">
          <h2 id="t-cerradas" className={`m-0 text-base font-semibold ${TINTA_1}`}>Cerradas en los últimos 30 días · {CERRADAS.length}</h2>
          <p className={`m-0 text-sm ${TINTA_2}`}>Para algo más antiguo, busque la placa en «Historial».</p>
          <FlitTable label="Entregas cerradas">
            <thead><tr><FlitTh>Acta</FlitTh><FlitTh>Compañía</FlitTh><FlitTh>Documentos</FlitTh><FlitTh>Se cerró</FlitTh><FlitTh>Estado</FlitTh><FlitTh><span className="sr-only">Acciones</span></FlitTh></tr></thead>
            <tbody>
              {CERRADAS.map((f) => (
                <FlitTr key={f.acta}>
                  <td className={`${TD} whitespace-nowrap font-semibold`}>{f.acta}</td>
                  <td className={TD}>{f.cia}</td>
                  <td className={`${TD} whitespace-nowrap`}>{f.docs} {f.docs === 1 ? 'documento' : 'documentos'}</td>
                  <td className={TD}>{f.cerrada}</td>
                  <td className={TD}><StatusChip tone={f.tono}>{f.estado}</StatusChip></td>
                  <td className={`${TD} whitespace-nowrap text-right`}>
                    <span className="inline-flex gap-2">
                      <button type="button" className={flitBtnSecondarySm}>Ver acta</button>
                      <button type="button" className={flitBtnSecondarySm}>PDF</button>
                    </span>
                  </td>
                </FlitTr>
              ))}
            </tbody>
          </FlitTable>
        </section>
      )}

      {fase === 'lleno' && (
        <FlitAcordeon nivel={2} titulo="Todos los viajes" abierto={viajes} onToggle={() => setViajes((x) => !x)}
          resumen={puedeDespachar
            ? 'Cada viaje registrado, con filtros por placa, estado, destino y compañía. Aquí se anula un viaje registrado por error.'
            : 'Cada viaje registrado, con filtros por placa, estado, destino y compañía.'}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {['Placa', 'Estado', 'Destino', 'Compañía'].map((l) => (
              <FlitField key={l} label={l}>
                <input className={flitInp} placeholder={l === 'Placa' ? 'Placa' : 'Todos'} readOnly />
              </FlitField>
            ))}
          </div>
          <p className={`m-0 mt-3 text-sm ${TINTA_2}`}>(La tabla de viajes de hoy, sin cambios.)</p>
        </FlitAcordeon>
      )}
    </div>
  );
}
