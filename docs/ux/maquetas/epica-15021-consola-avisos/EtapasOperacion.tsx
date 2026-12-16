// SOLO MAQUETA (Épica #15021, B5U): «Hoy», «En camino» y «En FLIT» RESUMIDAS. Su contenido es de los bloques 1 (Hoy) y
// 3 (B3U); aquí solo se fija lo que mueve la consola por etapas:
//   · «Hoy» pierde el acordeón de parámetros y festivos (pasa a «Configuración») y la pestaña «LT pendientes» (su
//     tarjeta abre la bandeja dentro de «Hoy»);
//   · «En camino» abre con «Recogido, sin viaje» (la pestaña «Viajes» de hoy), solo cuando hay algo.
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import Placa from '@/components/flit/Placa';
import StatusChip from '@/components/flit/StatusChip';
import KpiCard from '@/components/flit/KpiCard';
import FlitAcordeon from '@/components/flit/FlitAcordeon';
import GradientButton, { claseBoton } from '@/components/flit/GradientButton';
import { Icono } from '@/components/flit/kit/Icono';
import { FlitCard, FlitTable, FlitTh, FlitTr, flitBtnSecondarySm } from '@/components/flit/flitPageKit';
import {
  CIA_CENTRO, CIA_NORTE, CIA_SUR, ES_COORDINADOR, HOY_LARGO, MENSAJERO_1, MENSAJERO_2, ORG_LOMA, ORG_PUERTO, ORG_SANTA,
  PROV_NORTE, PROV_SUR,
} from './mocks';

const TINTA_1 = 'text-[color:var(--color-text-primary)]';
const TINTA_2 = 'text-[color:var(--color-text-secondary)]';
const TD = 'px-3.5 py-2 align-middle';

export function CabeceraEtapa({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <FlitCard>
      <h2 className={`m-0 text-lg font-semibold ${TINTA_1}`}>{titulo}</h2>
      <p className={`mb-0 mt-1.5 max-w-[80ch] text-sm ${TINTA_2}`}>{children}</p>
    </FlitCard>
  );
}

function Dos({ arriba, abajo }: { arriba: ReactNode; abajo: ReactNode }) {
  return <span className="block min-w-0"><span className="block">{arriba}</span><span className={`block text-xs ${TINTA_2}`}>{abajo}</span></span>;
}

function TarjetaRecogida({ n, hora, docs, filas }: { n: number; hora: string; docs: number; filas: Array<[string, string, string]> }) {
  return (
    <div className="card mt-0!">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className={`m-0 text-base font-semibold ${TINTA_1}`}>Recogida {n} · {hora}</h3>
        <StatusChip tone="success">Enviada</StatusChip>
      </div>
      <p className={`m-0 mt-1 text-sm ${TINTA_2}`}>{docs} documentos · Envió Laura Demo</p>
      <ul className="m-0 mt-3 list-none space-y-2 border-t border-[color:var(--color-border)] p-0 pt-3 text-sm">
        {filas.map(([m, p, d]) => <li key={m}><strong>{m}</strong> · {p}<span className={`block text-xs ${TINTA_2}`}>{d}</span></li>)}
      </ul>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={flitBtnSecondarySm}>Ver documentos</button>
        <button type="button" className={flitBtnSecondarySm}>Cambiar mensajero</button>
      </div>
    </div>
  );
}

export function EtapaHoy() {
  const navigate = useNavigate();
  const [abierto, setAbierto] = useState(true);
  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <CabeceraEtapa titulo={`Recogidas del ${HOY_LARGO}`}>
          {ES_COORDINADOR
            ? 'Puede consultar las recogidas y cambiar su mensajero; mandar a recoger requiere el permiso de Operaciones.'
            : 'Lo aprobado entra solo a «Pendientes». Marque lo que se recoge y pulse «Mandar a recoger»: cada envío es una recogida, con su mensajero. Puede mandar varias en el día.'}
        </CabeceraEtapa>
      </div>
      <section aria-labelledby="t-enviadas" className="space-y-3">
        <h2 id="t-enviadas" className={`m-0 text-base font-semibold ${TINTA_1}`}>Recogidas enviadas hoy · 2</h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          <TarjetaRecogida n={1} hora="9:10 a. m." docs={12} filas={[[MENSAJERO_1, PROV_NORTE, `7 documentos: ${ORG_LOMA} y ${ORG_SANTA}`], [MENSAJERO_2, PROV_SUR, `5 documentos: ${ORG_LOMA}`]]} />
          <TarjetaRecogida n={2} hora="11:40 a. m." docs={4} filas={[[MENSAJERO_1, PROV_NORTE, `4 documentos: ${ORG_SANTA}`]]} />
        </div>
      </section>
      <section aria-labelledby="t-pend" className="space-y-4">
        <h2 id="t-pend" className={`m-0 text-base font-semibold ${TINTA_1}`}>Pendientes</h2>
        <div className={`grid grid-cols-1 gap-4 ${ES_COORDINADOR ? 'sm:grid-cols-2' : 'sm:grid-cols-3'}`}>
          <KpiCard label="Pendientes" value={14} hint="en 3 OT · 2 vienen de días anteriores" />
          <KpiCard label="Con alerta" value={3} pendiente hint="llevan 3 días hábiles o más">
            <button type="button" className={flitBtnSecondarySm}>Ver cuáles</button>
          </KpiCard>
          {!ES_COORDINADOR && (
            <KpiCard label="Licencias pendientes de trámite" value={2}>
              <button type="button" className={flitBtnSecondarySm} onClick={() => navigate('/flito/logistica/hoy/licencias-pendientes')}>Ver licencias pendientes</button>
            </KpiCard>
          )}
        </div>
        <p className={`m-0 text-sm ${TINTA_2}`}>14 documentos pendientes, en 3 OT. Marque los que se recogen.</p>
        <FlitAcordeon nivel={3} titulo={CIA_SUR} cantidad={3} abierto={abierto} onToggle={() => setAbierto((x) => !x)}
          resumen={`${PROV_SUR} · el más antiguo va en el día 4 · 1 con alerta`}>
          <FlitTable label={`Pendientes de ${CIA_SUR}`}>
            <thead><tr><FlitTh>Placa</FlitTh><FlitTh>Trámite</FlitTh><FlitTh>Documento</FlitTh><FlitTh>OT</FlitTh><FlitTh>Espera</FlitTh></tr></thead>
            <tbody>
              {[['ZZB202', 'Traspaso', '48263', ORG_LOMA, 4], ['ZZB215', 'Matrícula inicial', '48270', ORG_LOMA, 2], ['ZZB219', 'Traspaso', '48277', ORG_PUERTO, 1]].map(([p, t, n, o, d]) => (
                <FlitTr key={String(p)}>
                  <td className={TD}><Placa placa={String(p)} /></td>
                  <td className={TD}><Dos arriba={t} abajo={`${n} · creado el 9 dic.`} /></td>
                  <td className={TD}>Licencia de tránsito</td>
                  <td className={TD}><Dos arriba={o} abajo={PROV_SUR} /></td>
                  <td className={TD}>{Number(d) >= 3 ? <StatusChip tone="danger">Día {d} · alerta</StatusChip> : <StatusChip tone={Number(d) === 1 ? 'neutral' : 'warning'}>Día {d}</StatusChip>}</td>
                </FlitTr>
              ))}
            </tbody>
          </FlitTable>
        </FlitAcordeon>
      </section>
    </div>
  );
}

export function LtPendientes() {
  const navigate = useNavigate();
  return (
    <div className="space-y-4">
      <FlitCard>
        <button type="button" className="enlace-btn mb-2 inline-flex items-center gap-1 text-sm" onClick={() => navigate('/flito/logistica/hoy')}>
          <Icono nombre="izquierda" size={14} /> Volver a Hoy
        </button>
        <h2 className={`m-0 text-lg font-semibold ${TINTA_1}`}>Licencias pendientes de trámite · 2</h2>
        <p className={`mb-0 mt-1.5 max-w-[80ch] text-sm ${TINTA_2}`}>
          Licencias que se recogieron sin un trámite que las espere. Busque su trámite y resuélvalas aquí.
        </p>
      </FlitCard>
      <FlitTable label="Licencias pendientes de trámite">
        <thead><tr><FlitTh>Placa</FlitTh><FlitTh>Recogida</FlitTh><FlitTh>Desde</FlitTh><FlitTh><span className="sr-only">Acciones</span></FlitTh></tr></thead>
        <tbody>
          {[['ZZD404', `${MENSAJERO_1} en ${ORG_LOMA}`, '11 dic.'], ['ZZD417', `${MENSAJERO_2} en ${ORG_SANTA}`, '12 dic.']].map(([p, r, d]) => (
            <FlitTr key={p}>
              <td className={TD}><Placa placa={p} /></td><td className={TD}>{r}</td><td className={TD}>{d}</td>
              <td className={`${TD} text-right`}><button type="button" className={flitBtnSecondarySm}>Resolver</button></td>
            </FlitTr>
          ))}
        </tbody>
      </FlitTable>
    </div>
  );
}

export function EtapaEnCamino() {
  const [sinViaje, setSinViaje] = useState(true);
  const [ana, setAna] = useState(true);
  const [correo, setCorreo] = useState(false);
  return (
    <div className="space-y-4">
      <CabeceraEtapa titulo="En camino">
        {ES_COORDINADOR
          ? 'Lo que sus mensajeros ya recogieron: lo que aún no tiene viaje y lo que llevan a FLIT. FLIT confirma la recepción cuando se lo entregan.'
          : 'Lo que ya salió del organismo: lo recogido que aún no tiene viaje, lo que los mensajeros traen a FLIT y lo que llega por correo. Cuando le entreguen los documentos, confírmelo aquí: queda registrado con su usuario y la hora, sin firma.'}
      </CabeceraEtapa>

      {/* «Viajes» de hoy: primera sección de la etapa, solo cuando hay algo (D-B5-2 A). */}
      <FlitAcordeon nivel={2} titulo="Recogido, sin viaje" cantidad={3} abierto={sinViaje} onToggle={() => setSinViaje((x) => !x)}
        resumen="Licencias que ya se recogieron y aún no tienen viaje. Elija si van al cliente o a FLIT.">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {[[CIA_CENTRO, PROV_NORTE, 2, 'Recoger sin parada · 12 dic.'], [CIA_NORTE, PROV_NORTE, 1, 'Recoger sin parada · hoy']].map(([c, p, n, o]) => (
            <div key={String(c)} className="card mt-0!">
              <h3 className={`m-0 text-base font-semibold ${TINTA_1}`}>{c}</h3>
              <p className={`m-0 mt-1 text-sm ${TINTA_2}`}>{n} {Number(n) === 1 ? 'licencia clasificada' : 'licencias clasificadas'} · {p}</p>
              <p className={`m-0 mt-1 text-xs ${TINTA_2}`}>{o}</p>
              {!ES_COORDINADOR && <button type="button" className={claseBoton('secondary', 'sm', 'mt-3')}>Registrar viaje</button>}
            </div>
          ))}
        </div>
      </FlitAcordeon>

      <h2 className={`m-0 pt-2 text-base font-semibold ${TINTA_1}`}>Con mensajero · 1 mensajero</h2>
      <FlitAcordeon nivel={3} titulo={`${MENSAJERO_1} · ${PROV_NORTE}`} cantidad={3} abierto={ana} onToggle={() => setAna((x) => !x)}
        resumen={`1 organismo · cerró su OT a las 10:05 a. m.`}>
        <FlitTable label={`Documentos que trae ${MENSAJERO_1}`}>
          <thead><tr><FlitTh>Placa</FlitTh><FlitTh>Trámite</FlitTh><FlitTh>Documento</FlitTh><FlitTh>Compañía</FlitTh><FlitTh>Viene de</FlitTh><FlitTh><span className="sr-only">Acciones</span></FlitTh></tr></thead>
          <tbody>
            {[['ZZC303', 'Traspaso · 50120', CIA_NORTE], ['ZZC322', 'Traspaso · 50124', CIA_NORTE], ['ZZC318', 'Matrícula inicial · 50131', CIA_CENTRO]].map(([p, t, c]) => (
              <FlitTr key={p}>
                <td className={TD}><Placa placa={p} /></td><td className={TD}>{t}</td><td className={TD}>Licencia de tránsito</td><td className={TD}>{c}</td>
                <td className={TD}><Dos arriba={ORG_LOMA} abajo="cerró la OT a las 10:05 a. m." /></td>
                <td className={`${TD} text-right`}>{!ES_COORDINADOR && <button type="button" className={flitBtnSecondarySm}>No llegó</button>}</td>
              </FlitTr>
            ))}
          </tbody>
        </FlitTable>
        {!ES_COORDINADOR && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <p className={`m-0 text-sm ${TINTA_2}`}>Revise que tiene los 3 documentos en la mano. Si falta alguno, márquelo «No llegó».</p>
            <GradientButton type="button" size="sm" className="max-sm:w-full">Recibí todo lo de {MENSAJERO_1} (3)</GradientButton>
          </div>
        )}
      </FlitAcordeon>
      <FlitAcordeon nivel={2} titulo="Llegan por correo" cantidad={2} abierto={correo} onToggle={() => setCorreo((x) => !x)}
        resumen="No vienen con un mensajero: llegan en el envío de una transportadora.">
        <p className={`m-0 text-sm ${TINTA_2}`}>(Contenido de B3U, sin cambios.)</p>
      </FlitAcordeon>
    </div>
  );
}

export function EtapaEnFlit() {
  const [abierto, setAbierto] = useState(true);
  return (
    <div className="space-y-4">
      <CabeceraEtapa titulo="En FLIT">
        Lo que está en las instalaciones de FLIT, por compañía, con sus días. Marque lo que sale y elija cómo: con un mensajero o por una salida externa.
      </CabeceraEtapa>
      <p className={`m-0 text-sm ${TINTA_2}`}>6 documentos de 2 compañías · 2 con alerta (3 días hábiles o más en FLIT). Marque los que salen.</p>
      <FlitAcordeon nivel={3} titulo={CIA_NORTE} cantidad={3} abierto={abierto} onToggle={() => setAbierto((x) => !x)}
        resumen={`${PROV_NORTE} · el más antiguo va en el día 4 · 2 con alerta`}>
        <FlitTable label={`En FLIT de ${CIA_NORTE}`}>
          <thead><tr><FlitTh>Placa</FlitTh><FlitTh>Trámite</FlitTh><FlitTh>Documento</FlitTh><FlitTh>Llegó a FLIT</FlitTh><FlitTh>En FLIT</FlitTh></tr></thead>
          <tbody>
            {[['ZZC311', 'Traspaso · 48238', '8 dic. · con Andrés Demo', 4], ['ZZA107', 'Traspaso · 48231', '9 dic. · con Andrés Demo', 3], ['ZZA101', 'Traspaso · 50112', '10 dic. · con Andrés Demo', 2]].map(([p, t, l, d]) => (
              <FlitTr key={String(p)}>
                <td className={TD}><Placa placa={String(p)} /></td><td className={TD}>{t}</td><td className={TD}>Licencia de tránsito</td>
                <td className={TD}><Dos arriba={l} abajo={`desde ${ORG_LOMA}`} /></td>
                <td className={TD}>{Number(d) >= 3 ? <StatusChip tone="danger">Día {d} · alerta</StatusChip> : <StatusChip tone={Number(d) === 1 ? 'neutral' : 'warning'}>Día {d}</StatusChip>}</td>
              </FlitTr>
            ))}
          </tbody>
        </FlitTable>
      </FlitAcordeon>
    </div>
  );
}
