// SOLO MAQUETA (Épica #15202): configuración del módulo. Una sección por pestaña; cada una guarda lo suyo.
import { useState, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import FlitModal from '@/components/flit/FlitModal';
import GradientButton from '@/components/flit/GradientButton';
import InlineAlert from '@/components/flit/InlineAlert';
import MenuFila from '@/components/flit/MenuFila';
import PageHeaderCard from '@/components/flit/PageHeaderCard';
import Pestanas from '@/components/flit/Pestanas';
import StatusChip from '@/components/flit/StatusChip';
import { FlitTable, FlitTh, FlitTr, flitBtnSecondarySm, flitInp } from '@/components/flit/flitPageKit';
import { toastOk } from '@/components/flit/ToastFlito';
import { AREAS, SISTEMAS, TIPOS } from './datos';
import { Campo, Estados, OpcionRadio, Pie, R, Selector, Tarjeta, tenue, useVista } from './piezas';
import { useModal } from './estado';
import { ConfigAvisos, ConfigIncidentes, Festivos } from './Extras';

const td = 'px-3.5 py-2.5 text-sm';
const Cab = ({ t, l, a }: { t: string; l: string; a?: ReactNode }) => <div className="flex flex-wrap items-center justify-between gap-3"><div className="max-w-[70ch]"><h2 className="m-0 text-lg font-semibold">{t}</h2><p className="m-0 text-sm">{l}</p></div>{a}</div>;
const guardar = () => toastOk('Guardaste los cambios.');

function Ans() {
  return (
    <div className="flex flex-col gap-4">
      <Cab t="ANS y horario" l="Cuánto tiempo hay para resolver un ticket. Solo cuentan las horas hábiles, y el reloj se pausa En espera." />
      <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
        <Tarjeta titulo="Horas por prioridad" icono="cronometro">
          <div className="grid gap-4 sm:grid-cols-3">{[['Alta', 4], ['Media', 8], ['Baja', 24]].map(([p, h]) => <Campo key={p} rotulo={`${p} (horas)`}>{(a) => <input {...a} type="number" min={1} className={flitInp} defaultValue={h} />}</Campo>)}</div>
          <p className={`m-0 mt-3 text-[0.8125rem] ${tenue}`}>Todo ticket entra en Media. Un cambio aquí aplica a los tickets nuevos.</p>
        </Tarjeta>
        <Tarjeta titulo="Horario de atención" icono="reloj">
          <fieldset className="m-0 border-0 p-0"><legend className="mb-1.5 text-[0.8125rem] font-semibold">Días</legend><div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">{['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map((d, i) => <label key={d} className="inline-flex items-center gap-2"><input type="checkbox" defaultChecked={i < 5} className="h-4 w-4 accent-[var(--kit-azul)]" />{d}</label>)}</div></fieldset>
          <div className="mt-4 grid grid-cols-2 gap-4"><Campo rotulo="Desde">{(a) => <input {...a} type="time" className={flitInp} defaultValue="08:00" />}</Campo><Campo rotulo="Hasta">{(a) => <input {...a} type="time" className={flitInp} defaultValue="18:00" />}</Campo></div>
          <p className={`m-0 mt-3 text-[0.8125rem] ${tenue}`}>Los festivos no cuentan. Es el mismo calendario de Logística: un cambio aquí también le aplica.</p>
        </Tarjeta>
      </div>
      <Festivos />
      <Tarjeta titulo="Excepciones por cliente" icono="empresas" accion={<button type="button" className={flitBtnSecondarySm} onClick={() => toastOk('Aquí eliges el cliente y sus horas por prioridad.')}>Agregar excepción</button>}>
        <p className="m-0 mb-3 text-sm">Se aplican cuando el ticket dice de qué cliente es.</p>
        <FlitTable label="Excepciones por cliente"><thead><FlitTr><FlitTh>Cliente</FlitTh><FlitTh>Alta</FlitTh><FlitTh>Media</FlitTh><FlitTh>Baja</FlitTh><FlitTh aria-label="Acciones" /></FlitTr></thead>
          <tbody><FlitTr><td className={`${td} font-semibold`}>Concesionario Demo S.A.S.</td><td className={td}>2 h</td><td className={td}>4 h</td><td className={td}>16 h</td><td className={`${td} text-right`}><button type="button" className={flitBtnSecondarySm} onClick={() => toastOk('Aquí cambias las horas de este cliente.')}>Editar</button></td></FlitTr></tbody></FlitTable>
      </Tarjeta>
      <div className="flex justify-end"><GradientButton onClick={guardar} className="w-full sm:w-auto">Guardar cambios</GradientButton></div>
    </div>
  );
}

function Lista({ titulo, items, usos }: { titulo: string; items: string[]; usos: number[] }) {
  return <Tarjeta titulo={titulo} icono="lista" accion={<button type="button" className={flitBtnSecondarySm} onClick={() => toastOk('Aquí escribes el nombre y queda en la lista.')}>Agregar</button>}>
    <ul className="lista-simple m-0 list-none p-0">{items.map((x, i) => <li key={x} className="flex items-center justify-between gap-3 border-t border-[color:var(--color-border)] py-2 text-sm first:border-t-0"><span><strong className="font-semibold">{x}</strong><span className={`block text-xs ${tenue}`}>{usos[i]} tickets</span></span>
      <MenuFila etiqueta={`Acciones de ${x}`} opciones={[{ id: 'r', texto: 'Cambiar nombre', onElegir: () => undefined }, { id: 'd', texto: 'Dejar de ofrecer', tono: 'peligro', motivo: 'Los tickets que ya lo tienen lo conservan.', onElegir: () => undefined }]} /></li>)}</ul></Tarjeta>;
}
const Catalogos = () => <div className="flex flex-col gap-4"><Cab t="Tipos y áreas" l="Las opciones que el equipo usa para clasificar. Son las mismas para todos los sistemas." /><div className="grid gap-4 lg:grid-cols-2 lg:items-start"><Lista titulo="Tipos" items={TIPOS} usos={[61, 20, 9, 4]} /><Lista titulo="Áreas" items={AREAS} usos={[48, 31, 9, 6]} /></div></div>;

const MODS = [['Pagos Demo', 'Recargas › Bolsa', 'Hoy, 7:40 a. m.', 1, null], ['SITTI', 'Derechos de tránsito › Ingreso', 'Ayer, 4:40 p. m.', 6, null], ['FLIT 2.0', 'Consulta RUNT', '2 dic', 22, 'Tecnología'], ['FLIT 2.0', 'Firma digital › Contratos', '2 dic', 9, 'Soporte'], ['FLITO', 'Comprobantes', '2 dic', 7, 'Tecnología']] as const;
const DEFECTO: Record<string, string> = { 'FLIT 2.0': 'Soporte', FLITO: 'Soporte', SITTI: '', 'Pagos Demo': 'Financiera' };
/** Quién atiende qué: el área del módulo manda; si no tiene, la de su sistema; si tampoco, el ticket entra sin área. */
function Modulos({ modal, abrir, cerrar }: { modal: string | null; abrir: (m: string) => void; cerrar: () => void }) {
  const vista = useVista();
  const tabla = (rev: boolean) => (
    <FlitTable label={rev ? 'Módulos por revisar' : 'Módulos revisados'}><thead><FlitTr><FlitTh>Módulo</FlitTh><FlitTh>Sistema</FlitTh><FlitTh>Llegó</FlitTh><FlitTh>Tickets</FlitTh><FlitTh>Lo atiende</FlitTh><FlitTh aria-label="Acciones" /></FlitTr></thead>
      <tbody>{MODS.filter((m) => (rev ? !m[4] : m[4])).map(([s, m, f, n, a]) => <FlitTr key={m}><td className={`${td} font-semibold`} data-celda-titulo=""><div>{m}</div></td><td className={td}>{s}</td><td className={td}>{f}</td><td className={`${td} tabular-nums`}>{n}</td>
        <td className={td}>{a ?? (DEFECTO[s] ? <span>{DEFECTO[s]}<span className={`block text-xs ${tenue}`}>El área del sistema</span></span> : <StatusChip tone="warning">Sin área</StatusChip>)}</td>
        <td className={`${td} text-right`}><button type="button" className={flitBtnSecondarySm} aria-label={`${rev ? 'Revisar' : 'Editar'} ${m}`} onClick={() => abrir('modulo')}>{rev ? 'Revisar' : 'Editar'}</button></td></FlitTr>)}</tbody></FlitTable>);
  return (
    <div className="flex flex-col gap-5">
      <Cab t="Módulos y áreas" l="Cada sistema envía sus módulos y FLITO los registra solo. Aquí dices qué área atiende cada uno." />
      <Estados vista={vista} cosa="los módulos" vacio={<p className="m-0">Todavía no llega ningún módulo. Aparecen solos con el primer ticket de cada sistema.</p>}>
        <section className="flex flex-col gap-2.5" aria-labelledby="rev"><h3 id="rev" className="m-0 text-base font-semibold">Por revisar (2)</h3><p className="m-0 text-sm">Sus tickets ya entran a la bandeja. Al revisarlos, llegan directo al área correcta.</p>{tabla(true)}</section>
        <Tarjeta titulo="Área de cada sistema" icono="ruta">
          <p className="m-0 mb-3 text-sm">Se usa cuando el módulo no tiene área propia.</p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{SISTEMAS.map((s) => <Campo key={s} rotulo={s}>{(a) => <select {...a} className={flitInp} defaultValue={DEFECTO[s]} onChange={() => toastOk(`Guardaste el área de ${s}.`)}><option value="">Sin área</option>{AREAS.map((x) => <option key={x}>{x}</option>)}</select>}</Campo>)}</div>
          <p className={`m-0 mt-3 text-[0.8125rem] ${tenue}`}>Aplica a los tickets que lleguen desde ahora. Los que ya están no se mueven.</p>
        </Tarjeta>
        <section className="flex flex-col gap-2.5" aria-labelledby="ok"><h3 id="ok" className="m-0 text-base font-semibold">Revisados (3)</h3>{tabla(false)}</section>
      </Estados>
      {modal === 'modulo' && <FlitModal title="Revisar módulo" antetitulo="Pagos Demo" icono="rejilla" onClose={cerrar}><div className="flex flex-col gap-4">
        <Campo rotulo="Nombre" ayuda="El sistema lo envía como «recargas_bolsa».">{(a) => <input {...a} className={flitInp} defaultValue="Recargas › Bolsa" />}</Campo>
        <Selector rotulo="Área que lo atiende" opciones={['La del sistema (Financiera)', ...AREAS]} />
        <Selector rotulo="¿Es otro nombre de un módulo que ya existe?" opciones={['No, es distinto', 'Sí, de Recargas']} ayuda="Si los unes, sus tickets pasan a ese módulo y los próximos también." />
      </div><Pie><GradientButton variant="secondary" onClick={cerrar}>Volver</GradientButton><GradientButton onClick={() => { cerrar(); toastOk('Revisaste el módulo.'); }}>Guardar</GradientButton></Pie></FlitModal>}
    </div>
  );
}

const ACCESOS = [['FLIT 2.0', 'Sus propias fallas', 'Activo', 'Hace 4 min', '412', '3 dic 2027', false], ['SITTI', 'Sus propias fallas', 'Activo', 'Hace 2 h', '38', '11 ene 2027', true], ['Mía', 'Canal · FLIT 2.0 y SITTI', 'Activo', 'Hace 40 min', '96', '3 dic 2027', false], ['Mateo', 'Canal · FLIT 2.0, FLITO y SITTI', 'Activo', 'Ayer, 6:12 p. m.', '51', '3 dic 2027', false], ['Pagos Demo', 'Sus propias fallas', 'Suspendido', '18 dic', '7', '3 dic 2027', false]] as const;
function Accesos({ modal, abrir, cerrar }: { modal: string | null; abrir: (m: string) => void; cerrar: () => void }) {
  const [canal, setCanal] = useState(modal === 'acceso');
  return (
    <div className="flex flex-col gap-4">
      <Cab t="Sistemas conectados" l="Los productos de FLIT que pueden crear tickets por la API. Cada uno tiene su propia clave." a={<GradientButton variant="secondary" size="sm" className="w-full sm:w-auto" onClick={() => abrir('acceso')}>Conectar un sistema</GradientButton>} />
      <FlitTable label="Sistemas conectados"><thead><FlitTr><FlitTh>Sistema</FlitTh><FlitTh>Acceso</FlitTh><FlitTh>Último uso</FlitTh><FlitTh>Tickets en 30 días</FlitTh><FlitTh>La clave vence</FlitTh><FlitTh aria-label="Acciones" /></FlitTr></thead>
        <tbody>{ACCESOS.map(([s, q, e, u, n, v, pronto]) => <FlitTr key={s}><td className={td} data-celda-titulo=""><div><strong className="font-semibold">{s}</strong><span className={`block text-[0.8125rem] ${tenue}`}>{q}</span></div></td><td className={td}><StatusChip tone={e === 'Activo' ? 'success' : 'draft'}>{e}</StatusChip></td><td className={td}>{u}</td><td className={`${td} tabular-nums`}>{n}</td><td className={td}>{pronto ? <StatusChip tone="warning">En 12 días</StatusChip> : v}</td>
          <td className={td}><span className="flex items-center justify-end gap-1.5"><button type="button" className={flitBtnSecondarySm} aria-label={`Ver las claves de ${s}`} onClick={() => abrir('claves')}>Claves</button><MenuFila etiqueta={`Acciones de ${s}`} opciones={[{ id: 'e', texto: 'Editar', onElegir: () => abrir('acceso') }, e === 'Activo' ? { id: 's', texto: 'Suspender', tono: 'peligro' as const, onElegir: () => abrir('suspender') } : { id: 'a', texto: 'Activar', onElegir: () => undefined }]} /></span></td></FlitTr>)}</tbody></FlitTable>
      {modal === 'acceso' && <FlitModal title="Conectar un sistema" icono="integraciones" onClose={cerrar}><div className="flex flex-col gap-4">
        <Campo rotulo="Nombre del sistema" ayuda="Así aparece en los tickets y en los filtros.">{(a) => <input {...a} className={flitInp} />}</Campo>
        <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0"><legend className="mb-1.5 text-[0.8125rem] font-semibold">¿Qué va a reportar?</legend>
          <OpcionRadio nombre="cn" marcada={!canal} onElegir={() => setCanal(false)} titulo="Sus propias fallas" />
          <OpcionRadio nombre="cn" marcada={canal} onElegir={() => setCanal(true)} titulo="Fallas de otros sistemas" detalle="Es un canal, como Mía o Mateo." /></fieldset>
        {canal && <fieldset className="m-0 border-0 p-0"><legend className="mb-1.5 text-[0.8125rem] font-semibold">¿De cuáles?</legend><div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">{SISTEMAS.map((x) => <label key={x} className="inline-flex items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-[var(--kit-azul)]" />{x}</label>)}</div></fieldset>}
      </div><Pie><GradientButton variant="secondary" onClick={cerrar}>Volver</GradientButton><GradientButton onClick={() => abrir('clave')}>Crear clave</GradientButton></Pie></FlitModal>}
      {modal === 'claves' && <FlitModal title="Claves de SITTI" icono="credencial" wide onClose={cerrar}><div className="flex flex-col gap-4">
        <p className="m-0 text-sm">Para cambiar la clave sin cortar el servicio: crea la nueva, ponla en el sistema y revoca la anterior cuando la nueva ya se use.</p>
        <ul className="m-0 list-none flex flex-col gap-2 p-0">{[['Termina en 7f2a', 'Vence en 12 días · Se usó hace 2 h'], ['Termina en c91e', 'Vence el 30 dic 2027 · Todavía no se usa']].map(([a, b]) => <li key={a} className="flex flex-wrap items-center gap-3 rounded-[9px] border border-[color:var(--color-border)] px-3.5 py-2.5"><span className="min-w-0 flex-1"><strong className="block text-sm font-semibold">{a}</strong><span className={`block text-[0.8125rem] ${tenue}`}>{b}</span></span><button type="button" className={flitBtnSecondarySm} aria-label={`Revocar la clave que ${a.toLowerCase()}`} onClick={() => toastOk('Revocaste la clave. Dejó de servir ahora mismo.')}>Revocar</button></li>)}</ul>
        <p className={`m-0 text-[0.8125rem] ${tenue}`}>Puede haber dos claves a la vez. Para crear otra, revoca una.</p>
      </div><Pie><GradientButton variant="secondary" onClick={cerrar}>Cerrar</GradientButton></Pie></FlitModal>}
      {modal === 'clave' && <FlitModal title="Copia la clave ahora" antetitulo="Pagos Demo" icono="credencial" onClose={cerrar}><div className="flex flex-col gap-4"><InlineAlert tono="warn" titulo="No la volvemos a mostrar."><p className="m-0">Entrégala por un medio seguro a quien conecta el sistema. No la envíes por correo ni por chat.</p></InlineAlert><Campo rotulo="Clave de acceso" ayuda="Vence en 12 meses.">{(a) => <input {...a} readOnly className={flitInp} value="ejemplo-de-la-maqueta-no-es-una-clave" />}</Campo></div><Pie><GradientButton variant="secondary" onClick={() => toastOk('Copiaste la clave.')}>Copiar</GradientButton><GradientButton onClick={cerrar}>Ya la guardé</GradientButton></Pie></FlitModal>}
      {modal === 'suspender' && <FlitModal title="¿Suspender FLIT 2.0?" icono="pausa" onClose={cerrar}><p className="m-0 text-sm">Sus usuarios no podrán crear tickets hasta que lo actives. Los que ya llegaron siguen en la bandeja.</p><Pie><GradientButton variant="secondary" onClick={cerrar}>Dejarlo activo</GradientButton><GradientButton variant="alerta" onClick={() => { cerrar(); toastOk('Suspendiste el acceso de FLIT 2.0.'); }}>Suspender</GradientButton></Pie></FlitModal>}
    </div>
  );
}

export default function Configuracion() {
  const { seccion } = useParams(); const [modal, abrir, cerrar] = useModal(); const p = { modal, abrir, cerrar }; const b = `${R}/configuracion`;
  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-4">
      <PageHeaderCard title="Configuración de Soporte" icono="configuracion" miga={[{ etiqueta: 'Soporte', to: R }]} subtitle="Tiempos, clasificación, quién atiende qué y sistemas conectados." />
      <Pestanas etiqueta="Secciones de configuración" pestanas={[{ id: 'a', etiqueta: 'ANS y horario', to: `${b}/ans` }, { id: 'c', etiqueta: 'Tipos y áreas', to: `${b}/catalogos` }, { id: 'm', etiqueta: 'Módulos y áreas', to: `${b}/modulos`, cuenta: 2, nombre: 'Módulos y áreas, 2 por revisar' }, { id: 'i', etiqueta: 'Incidentes', to: `${b}/incidentes` }, { id: 'v', etiqueta: 'Avisos', to: `${b}/avisos` }, { id: 's', etiqueta: 'Sistemas', to: `${b}/sistemas` }]} />
      {seccion === 'incidentes' ? <ConfigIncidentes /> : seccion === 'avisos' ? <ConfigAvisos /> : seccion === 'catalogos' ? <Catalogos /> : seccion === 'modulos' ? <Modulos {...p} /> : seccion === 'sistemas' ? <Accesos {...p} /> : <Ans />}
    </div>
  );
}
