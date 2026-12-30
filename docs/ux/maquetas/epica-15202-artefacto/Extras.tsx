// Pantallas que completan el módulo: pedir soporte, editar datos, soluciones guardadas, festivos, agrupación y avisos.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import FlitModal from '@/components/flit/FlitModal';
import FlitSwitch from '@/components/flit/FlitSwitch';
import GradientButton from '@/components/flit/GradientButton';
import InlineAlert from '@/components/flit/InlineAlert';
import { FlitTable, FlitTh, FlitTr, flitBtnSecondarySm, flitInp } from '@/components/flit/flitPageKit';
import { toastOk } from '@/components/flit/ToastFlito';
import { AREAS, MODULOS, SISTEMAS, TIPOS, type Prioridad, type Ticket } from './datos';
import { Campo, Pie, R, Selector, Tarjeta, tenue } from './piezas';
import { useTickets } from './estado';

const td = 'px-3.5 py-2.5 text-sm';

export function ModalEditar({ t, onCerrar }: { t: Ticket; onCerrar: () => void }) {
  const { cambiar } = useTickets();
  const [v, setV] = useState({ tipo: t.tipo, area: t.area, prioridad: t.prioridad as string, sistema: t.sistema, modulo: t.modulo });
  const pon = (k: keyof typeof v) => (x: string) => setV((p) => ({ ...p, [k]: x, ...(k === 'sistema' ? { modulo: MODULOS[x]?.[0] ?? '' } : {}) }));
  return (
    <FlitModal title="Editar datos" antetitulo={`Ticket ${t.n}`} icono="lista" wide onClose={onCerrar}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Selector rotulo="Tipo" opciones={TIPOS} valor={v.tipo} onCambio={pon('tipo')} /><Selector rotulo="Área" opciones={AREAS} valor={v.area} onCambio={pon('area')} />
        <Selector rotulo="Prioridad" opciones={['Alta', 'Media', 'Baja']} valor={v.prioridad} onCambio={pon('prioridad')} ayuda="Cambia el tiempo del ANS. Lo que ya corrió se conserva." />
        <Selector rotulo="Cliente" opcional opciones={['Elegir…', 'Concesionario Demo S.A.S.', 'Empresa Ejemplo S.A.S.']} ayuda="Si tiene una excepción de ANS, se aplica." />
        <Selector rotulo="Sistema" opciones={SISTEMAS} valor={v.sistema} onCambio={pon('sistema')} /><Selector rotulo="Módulo" opciones={MODULOS[v.sistema] ?? []} valor={v.modulo} onCambio={pon('modulo')} />
      </div>
      <p className={`m-0 mt-4 text-[0.8125rem] ${tenue}`}>El título y el detalle no se cambian: son lo que escribió {t.reporta}. Cada cambio queda en la bitácora.</p>
      <Pie><GradientButton variant="secondary" onClick={onCerrar}>Volver</GradientButton><GradientButton onClick={() => { cambiar(t.n, { ...v, prioridad: v.prioridad as Prioridad }); toastOk('Guardaste los cambios. Quedaron en la bitácora.'); onCerrar(); }}>Guardar</GradientButton></Pie>
    </FlitModal>
  );
}

const SOLUCIONES = [
  [7, 'El PDF del contrato sale sin la segunda firma', 'FLIT 2.0 · Firma digital', 'El PDF se generaba antes de guardar la segunda firma.', 'Volver a generar el PDF desde el trámite.', 3],
  [5, 'El código para ingresar llega tarde', 'SITTI · Derechos de tránsito', 'El proveedor de mensajes tenía una cola represada.', 'Pasar el envío al segundo proveedor.', 2],
  [3, 'El reporte de logística descarga vacío', 'FLITO · Logística', 'El filtro de fecha excluía el día en curso.', 'Corregir el rango y volver a descargar.', 1],
] as const;
export const Soluciones = () => (
  <section aria-labelledby="solu" className="flex flex-col gap-3">
    <div><h2 id="solu" className="m-0 text-lg font-semibold">Soluciones guardadas</h2><p className="m-0 text-sm">Los incidentes resueltos. Cuando llega un ticket del mismo sistema y módulo, FLITO propone la que corresponde.</p></div>
    <FlitTable label="Soluciones guardadas"><thead><FlitTr><FlitTh>Incidente</FlitTh><FlitTh>Causa</FlitTh><FlitTh>Qué se hizo</FlitTh><FlitTh>Veces usada</FlitTh></FlitTr></thead>
      <tbody>{SOLUCIONES.map(([n, t, d, c, s, u]) => <FlitTr key={n}><td className={td}><Link to={`${R}/incidentes/7`} className="font-semibold text-[color:var(--color-action)] hover:underline">Incidente {n} · {t}</Link><span className={`block text-[0.8125rem] ${tenue}`}>{d}</span></td><td className={td}>{c}</td><td className={td}>{s}</td><td className={`${td} tabular-nums`}>{u}</td></FlitTr>)}</tbody></FlitTable>
  </section>
);

export function Festivos() {
  const [l, setL] = useState(['1 ene · Año Nuevo', '11 ene · Reyes Magos', '22 mar · San José', '25 mar · Jueves Santo', '26 mar · Viernes Santo']);
  return (
    <Tarjeta titulo="Festivos de 2027" icono="calendario" accion={<button type="button" className={flitBtnSecondarySm} onClick={() => toastOk('Aquí se abre la fecha y el nombre del festivo.')}>Agregar festivo</button>}>
      <InlineAlert tono="warn" titulo="Faltan festivos por cargar para 2027."><p className="m-0">Mientras falten, esos días cuentan como hábiles y el ANS vence antes, nunca después.</p></InlineAlert>
      <ul className="m-0 mt-3 flex list-none flex-wrap gap-2 p-0">{l.map((x) => <li key={x} className="inline-flex items-center gap-2 rounded-full border border-[color:var(--color-border)] py-1 pl-3 pr-1 text-sm">{x}<button type="button" aria-label={`Quitar ${x}`} className="grid h-7 w-7 place-items-center rounded-full hover:bg-[var(--kit-hover)]" onClick={() => setL((p) => p.filter((y) => y !== x))}>×</button></li>)}</ul>
      <p className={`m-0 mt-3 text-[0.8125rem] ${tenue}`}>Es el mismo calendario que usa Logística: un cambio aquí también mueve sus contadores.</p>
    </Tarjeta>
  );
}

export function ConfigIncidentes() {
  const [on, setOn] = useState(true);
  return (
    <div className="flex flex-col gap-4">
      <div className="max-w-[70ch]"><h2 className="m-0 text-lg font-semibold">Agrupación de incidentes</h2><p className="m-0 text-sm">Cuándo FLITO junta solo los tickets que parecen el mismo problema. Siempre puedes agrupar o separar a mano.</p></div>
      <Tarjeta titulo="Agrupar automáticamente" icono="todos" accion={<FlitSwitch checked={on} onToggle={setOn} etiqueta="Agrupar automáticamente" />}>
        <p className="m-0 mb-4 text-sm">Se juntan los tickets del mismo sistema, módulo y tipo. Agrupar no le avisa a ningún cliente ni resuelve nada.</p>
        <div className="grid gap-4 sm:grid-cols-3"><Campo rotulo="Personas distintas" ayuda="Quien reporta varias veces cuenta una.">{(a) => <input {...a} type="number" min={2} className={flitInp} defaultValue={5} disabled={!on} />}</Campo><Campo rotulo="En cuántos minutos">{(a) => <input {...a} type="number" min={5} className={flitInp} defaultValue={60} disabled={!on} />}</Campo><Campo rotulo="Dejar de sumar tras (horas)" ayuda="Sin tickets nuevos en ese tiempo.">{(a) => <input {...a} type="number" min={1} className={flitInp} defaultValue={4} disabled={!on} />}</Campo></div>
      </Tarjeta>
      <Tarjeta titulo="Excepciones por módulo" icono="lista" accion={<button type="button" className={flitBtnSecondarySm} onClick={() => toastOk('Aquí eliges el módulo y su propia cantidad.')}>Agregar excepción</button>}>
        <FlitTable label="Excepciones por módulo"><thead><FlitTr><FlitTh>Módulo</FlitTh><FlitTh>Personas</FlitTh><FlitTh>Minutos</FlitTh></FlitTr></thead><tbody><FlitTr><td className={`${td} font-semibold`}>FLIT 2.0 · Consulta RUNT</td><td className={td}>3</td><td className={td}>30</td></FlitTr><FlitTr><td className={`${td} font-semibold`}>FLIT 2.0 · Usuarios</td><td className={td} colSpan={2}>No agrupar solo</td></FlitTr></tbody></FlitTable>
      </Tarjeta>
      <div className="flex justify-end"><GradientButton onClick={() => toastOk('Guardaste los cambios.')} className="w-full sm:w-auto">Guardar</GradientButton></div>
    </div>
  );
}

const EQUIPO: [string, string, boolean, boolean][] = [
  ['Entró un ticket sin responsable', 'Al equipo, agrupado cada 10 minutos', false, true], ['Te asignaron un ticket', 'Al responsable', true, true], ['Alguien cambió su estado o prioridad', 'Al responsable', true, true],
  ['Respondió el cliente o quien atiende sin cuenta', 'Al responsable', true, true], ['Hay una nota interna nueva', 'Al responsable', false, true], ['Venció el ANS', 'Al responsable y al equipo', true, true], ['Se detectó un incidente', 'Al equipo', false, true],
];
export function ConfigAvisos() {
  const [e, setE] = useState(EQUIPO);
  const alternar = (i: number, k: 2 | 3) => setE((l) => l.map((f, j) => (j === i ? (f.map((x, m) => (m === k ? !x : x)) as typeof f) : f)));
  return (
    <div className="flex flex-col gap-4">
      <div className="max-w-[70ch]"><h2 className="m-0 text-lg font-semibold">Avisos</h2><p className="m-0 text-sm">A quién le avisamos, cuándo y por dónde. Nadie recibe aviso de lo que hizo él mismo.</p></div>
      <Tarjeta titulo="Al equipo" icono="campana">
        <FlitTable label="Avisos al equipo"><thead><FlitTr><FlitTh>Qué pasó</FlitTh><FlitTh>A quién</FlitTh><FlitTh>Correo</FlitTh><FlitTh>Campana</FlitTh></FlitTr></thead>
          <tbody>{e.map(([q, a, c, b], i) => <FlitTr key={q}><td className={`${td} font-semibold`}>{q}</td><td className={td}>{a}</td>{([2, 3] as const).map((k) => <td key={k} className={td}><input type="checkbox" className="h-4 w-4 accent-[var(--kit-azul)]" checked={k === 2 ? c : b} onChange={() => alternar(i, k)} aria-label={`${q}, por ${k === 2 ? 'correo' : 'campana'}`} /></td>)}</FlitTr>)}</tbody></FlitTable>
        <div className="mt-4 max-w-md"><Campo rotulo="Correo del equipo" ayuda="Aquí llegan los avisos dirigidos a todo el equipo.">{(a) => <input {...a} type="email" className={flitInp} defaultValue="soporte.equipo@ejemplo.com" />}</Campo></div>
      </Tarjeta>
      <Tarjeta titulo="Al cliente" icono="correo" accion={<Link to="/maqueta/correos" className={flitBtnSecondarySm}>Ver los correos</Link>}>
        <ul className="m-0 list-none flex flex-col gap-2 p-0 text-sm"><li><strong className="font-semibold">Recibimos su ticket.</strong> Siempre, con el número.</li><li><strong className="font-semibold">Necesitamos un dato.</strong> Cuando el equipo se lo pregunta, con un enlace de un solo uso.</li><li><strong className="font-semibold">Resolvimos su ticket.</strong> Siempre, con la solución escrita por el equipo.</li></ul>
        <p className={`m-0 mt-3 text-[0.8125rem] ${tenue}`}>Son fijos. Nunca llevan el responsable, el área, las notas internas ni el incidente.</p>
      </Tarjeta>
      <div className="flex justify-end"><GradientButton onClick={() => toastOk('Guardaste los cambios.')} className="w-full sm:w-auto">Guardar avisos</GradientButton></div>
    </div>
  );
}

const Barra = ({ v, max, texto }: { v: number; max: number; texto: string }) => <span className="flex items-center gap-3"><span aria-hidden="true" className="h-2.5 min-w-0 flex-1 overflow-hidden rounded-full bg-[var(--kit-hover)]"><span className="block h-full rounded-full bg-[var(--kit-azul-relleno)]" style={{ width: `${(100 * v) / max}%` }} /></span><span className="w-32 shrink-0 text-right text-sm tabular-nums">{texto}</span></span>;
const Filas = ({ l }: { l: [string, number, number, string][] }) => <ul className="m-0 list-none flex flex-col gap-3 p-0">{l.map(([n, v, m, t]) => <li key={n}><span className="mb-1 block text-sm font-semibold">{n}</span><Barra v={v} max={m} texto={t} /></li>)}</ul>;
export const TableroMas = () => (
  <div className="grid gap-4 lg:grid-cols-3 lg:items-start">
    <Tarjeta titulo="Resueltos a tiempo en diciembre" icono="cronometro"><p className="m-0 mb-3 text-sm"><strong className="text-2xl font-bold">55 de 64</strong> cumplieron su ANS.</p><Filas l={[['FLIT 2.0', 34, 38, '34 de 38'], ['FLITO', 13, 14, '13 de 14'], ['SITTI', 6, 9, '6 de 9'], ['Pagos Demo', 2, 3, '2 de 3']]} /></Tarjeta>
    <Tarjeta titulo="Abiertos por persona" icono="usuarios"><Filas l={[['Paula Muestra', 14, 14, '14, en 1 incidente'], ['Sin asignar', 8, 14, '8'], ['Óscar Ficticio', 6, 14, '6'], ['Marta Demo', 2, 14, '2'], ['Nidia Simulada', 2, 14, '2']]} /></Tarjeta>
    <Tarjeta titulo="Lo que más llega en diciembre" icono="lista"><Filas l={[['FLIT 2.0 · Consulta RUNT', 22, 22, '22 tickets'], ['FLIT 2.0 · Firma digital', 9, 22, '9 tickets'], ['FLITO · Comprobantes', 7, 22, '7 tickets'], ['SITTI · Derechos de tránsito', 6, 22, '6 tickets']]} /></Tarjeta>
  </div>
);
