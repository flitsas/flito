// «Entregas» (Épica #15021, bloque 5; spec §7.4, delta §9.2 y X3). Lo que sale hacia el cliente, en dos segmentos que
// viven en la URL: «En curso» (`/entregas`: «Por despachar» y «En ruta») y «Cerradas · últimos 30 días»
// (`/entregas/cerradas`, adonde lleva el aviso `entregado`). Las actas son las de la pestaña Actas de antes
// (`TabActas`, por segmento) y cada acción conserva su función. Debajo, «Todos los viajes» (`TabEntregas` tal cual),
// plegado: solo pide sus datos al abrirlo.
//
// Las acciones de cada fila son las de `TabActas` de B3U-b: «Despachar» con sesión, «Recibir en «En camino»» (lleva a esa
// etapa, D4), «La transportadora entregó» (P7) y «Anular programación» (P13).
import { useEffect, useState, type ReactNode } from 'react';
import { useMatch, useNavigate } from 'react-router-dom';
import { RUTA_ENTREGAS_CERRADAS, type ActaFilaLogistica } from '@operaciones/shared-types';
import FlitAcordeon from '../../../flit/FlitAcordeon';
import FiltroSegmentado from '../../../flit/FiltroSegmentado';
import { ErrorVista, Vacio } from '../../../flit/Cargador';
import { FlitCard, flitBtnSecondarySm } from '../../../flit/flitPageKit';
import TabActas, { type SegmentoActas } from '../TabActas';
import TabEntregas from '../TabEntregas';
import { AvisoNoActualizado } from '../consolaLogistica';
import { CabeceraEtapa } from '../piezasTramos';
import { rutaEtapa } from './etapasLogistica';
import type { ConsolaLogistica } from './useConsolaLogistica';

type Vista = 'curso' | 'cerradas';
const DIAS_CERRADAS = 30;
const MS_DIA = 86_400_000;
const TINTA_1 = 'text-[color:var(--color-text-primary)]';
const TINTA_2 = 'text-[color:var(--color-text-secondary)]';

/** El segmento de cada acta: generada = por despachar; despachada = en ruta; entregada o devuelta en 30 días = cerrada. */
export function segmentoDeActa(a: ActaFilaLogistica, ahora: number): SegmentoActas | null {
  if (a.estado === 'generada') return 'por-despachar';
  if (a.estado === 'despachada') return 'en-ruta';
  if (a.estado === 'entregada' || a.estado === 'devuelta') {
    const cierre = Date.parse(a.entregadoEn ?? a.creadoEn);
    return Number.isFinite(cierre) && ahora - cierre <= DIAS_CERRADAS * MS_DIA ? 'cerradas' : null;
  }
  return null;
}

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

function Seccion({ id, titulo, linea, children }: { id: string; titulo: string; linea: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-2">
      <h2 id={id} className={`m-0 text-base font-semibold ${TINTA_1}`}>{titulo}</h2>
      <p className={`mx-0 mb-0 mt-0 text-sm ${TINTA_2}`}>{linea}</p>
      {children}
    </section>
  );
}

export default function EtapaEntregas({ consola }: { consola: ConsolaLogistica }) {
  const { c, actas: ac } = consola;
  const navigate = useNavigate();
  const enCerradas = useMatch(RUTA_ENTREGAS_CERRADAS);
  const vista: Vista = enCerradas ? 'cerradas' : 'curso';
  const conActas = c.puedeListarActas;
  // Sin actas que mostrar, «Todos los viajes» es todo el contenido: abre desplegado.
  const [viajes, setViajes] = useState(!conActas);
  const { asegurarActas } = ac;
  useEffect(() => { if (conActas) asegurarActas(); }, [conActas, asegurarActas]);

  const ahora = Date.now();
  const por: Record<SegmentoActas, ActaFilaLogistica[]> = { 'por-despachar': [], 'en-ruta': [], cerradas: [] };
  for (const a of ac.actas ?? []) {
    const s = segmentoDeActa(a, ahora);
    if (s) por[s].push(a);
  }
  const enCurso = por['por-despachar'].length + por['en-ruta'].length;
  // «Recibir en «En camino»» solo si esa etapa sigue en la tira (no respondió 403).
  const permisos = { ...c.permisosActas, recibirEnCamino: c.permisosActas.recibirEnCamino && !consola.perdidas.has('en-camino') };
  const irA = (v: Vista) => navigate(v === 'cerradas' ? RUTA_ENTREGAS_CERRADAS : rutaEtapa('entregas'));

  const tabla = (segmento: SegmentoActas) => (
    <TabActas
      actas={por[segmento]} fallo={false} desactualizado={false} onReintentar={ac.cargarActas}
      esProveedor={c.esProveedor} vacio="" permisos={permisos} segmento={segmento}
      onVer={(a) => consola.verActa(a.id)} onDespachar={consola.modales.setDespacharActa}
      onDevolver={consola.pedirDevolucion} onRecibirEnCamino={() => navigate(rutaEtapa('en-camino'))}
      onTransportadoraEntrego={consola.modales.setTransportadoraActa} onAnularProgramacion={consola.modales.setAnularActa}
      onPdf={segmento === 'cerradas' && c.puedePdf ? (a) => consola.descargarPdf(a.id) : undefined}
    />
  );

  return (
    <div className="space-y-4">
      <CabeceraEtapa titulo="Entregas" linea={c.esCompania
        ? 'Lo que FLIT le envía: entregas programadas, en ruta y las ya firmadas.'
        : 'Lo que sale hacia el cliente: lo programado por despachar y lo que va en ruta, con un mensajero o por paquetería. Cuando el receptor firma, la entrega pasa a «Cerradas».'} />

      {conActas && (
        <>
          <FiltroSegmentado<Vista> ariaLabel="Qué entregas ver" valor={vista} onCambio={irA}
            opciones={[
              { valor: 'curso', etiqueta: ac.actas ? `En curso (${enCurso})` : 'En curso' },
              { valor: 'cerradas', etiqueta: 'Cerradas · últimos 30 días' },
            ]} />
          {ac.actasDesactualizadas && <AvisoNoActualizado onReintentar={ac.cargarActas} />}
          {!ac.actas && !ac.falloActas && <Esqueleto />}
          {!ac.actas && ac.falloActas && (
            <FlitCard><ErrorVista texto="No pudimos cargar las entregas. Revise la conexión e intente de nuevo." onReintentar={ac.cargarActas} /></FlitCard>
          )}
          {ac.actas && vista === 'curso' && (enCurso === 0 ? (
            <FlitCard>
              <Vacio icono="check" texto="No hay entregas en curso."
                detalle="Cuando programe una entrega en «En FLIT», o un mensajero cierre una OT con destino al cliente, aparece aquí."
                accion={<button type="button" className={flitBtnSecondarySm} onClick={() => irA('cerradas')}>Ver cerradas</button>} />
            </FlitCard>
          ) : (
            <>
              {por['por-despachar'].length > 0 && (
                <Seccion id="entregas-despachar" titulo={`Por despachar · ${por['por-despachar'].length}`}
                  linea={c.permisosActas.despachar
                    ? 'Programadas y esperando al mensajero en FLIT. Despache cuando se las lleve: queda registrado con su usuario y la hora.'
                    : 'Programadas y esperando al mensajero en FLIT.'}>
                  {tabla('por-despachar')}
                </Seccion>
              )}
              {por['en-ruta'].length > 0 && (
                <Seccion id="entregas-ruta" titulo={`En ruta · ${por['en-ruta'].length}`}
                  linea="Salieron hacia el cliente. Se cierran con la firma del receptor; la paquetería, cuando confirme que la transportadora entregó.">
                  {tabla('en-ruta')}
                </Seccion>
              )}
            </>
          ))}
          {ac.actas && vista === 'cerradas' && (por.cerradas.length === 0 ? (
            <FlitCard>
              <Vacio icono="check" texto="No hay entregas cerradas en los últimos 30 días."
                detalle="Para algo más antiguo, busque la placa en «Historial»." />
            </FlitCard>
          ) : (
            <Seccion id="entregas-cerradas" titulo={`Cerradas en los últimos 30 días · ${por.cerradas.length}`}
              linea="Para algo más antiguo, busque la placa en «Historial».">
              {tabla('cerradas')}
            </Seccion>
          ))}
        </>
      )}

      {c.puedeVerEntregas && (
        <FlitAcordeon nivel={2} titulo="Todos los viajes" abierto={viajes} onToggle={() => setViajes((x) => !x)} testId="todos-los-viajes"
          resumen={c.puedeAnularViaje
            ? 'Cada viaje registrado, con filtros por placa, estado, destino y compañía. Aquí se anula un viaje registrado por error.'
            : 'Cada viaje registrado, con filtros por placa, estado, destino y compañía.'}>
          <TabEntregas onViajeAnulado={consola.refrescarTodo} />
        </FlitAcordeon>
      )}
    </div>
  );
}
