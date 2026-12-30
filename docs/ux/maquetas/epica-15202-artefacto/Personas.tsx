// SOLO MAQUETA (Épica #15202): directorio de asignables, con y sin cuenta de FLITO, y el tablero breve.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import FlitModal from '@/components/flit/FlitModal';
import GradientButton from '@/components/flit/GradientButton';
import StatusChip from '@/components/flit/StatusChip';
import MenuFila from '@/components/flit/MenuFila';
import KpiCard from '@/components/flit/KpiCard';
import FiltroSegmentado from '@/components/flit/FiltroSegmentado';
import { FlitTable, FlitTh, FlitTr, flitBtnSecondarySm, flitInp } from '@/components/flit/flitPageKit';
import { toastOk } from '@/components/flit/ToastFlito';
import { AREAS, PERSONAS, type Persona } from './datos';
import { Campo, Estados, Modulo, OpcionRadio, Pie, R, Selector, tenue, useVista } from './piezas';
import { useModal } from './estado';
import { TableroMas } from './Extras';
import ModalCrear from './Crear';

export function Personas() {
  const vista = useVista(); const [modal, abrir, cerrar] = useModal(); const [ver, setVer] = useState<'todas' | 'con' | 'sin'>('todas');
  const [vinc, setVinc] = useState<Persona | null>(null); const [cuenta, setCuenta] = useState('a'); const [baja, setBaja] = useState<Persona | null>(modal === 'desactivar' ? PERSONAS[3] : null);
  const v = vinc ?? (modal === 'vincular' ? PERSONAS[3] : null); const cierra = () => { setVinc(null); cerrar(); };
  return (
    <Modulo onCrear={() => abrir('crear')}>
      <section aria-labelledby="pers" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 id="pers" className="m-0 text-lg font-semibold">Personas</h2><p className="m-0 text-sm">A quién se le puede asignar un ticket. No necesitan cuenta en FLITO.</p></div>
          <GradientButton variant="secondary" size="sm" className="w-full sm:w-auto" onClick={() => abrir('persona')}>Agregar persona</GradientButton></div>
        <div><FiltroSegmentado ariaLabel="Filtrar personas" valor={ver} onCambio={setVer} opciones={[{ valor: 'todas', etiqueta: 'Todas' }, { valor: 'con', etiqueta: 'Con cuenta', cuenta: 5 }, { valor: 'sin', etiqueta: 'Sin cuenta', cuenta: 2 }]} /></div>
        <Estados vista={vista} cosa="las personas" vacio={<><p className="m-0">Todavía no hay personas. Agrega a quienes atienden los tickets, aunque no usen FLITO.</p><button type="button" className="btn secondary mt-3" onClick={() => abrir('persona')}>Agregar persona</button></>}>
          <FlitTable label="Personas asignables">
            <thead><FlitTr><FlitTh>Persona</FlitTh><FlitTh>Área</FlitTh><FlitTh>Cuenta de FLITO</FlitTh><FlitTh>Le avisamos por</FlitTh><FlitTh>Abiertos</FlitTh><FlitTh aria-label="Acciones" /></FlitTr></thead>
            <tbody>{PERSONAS.filter((p) => (ver === 'todas' ? true : ver === 'con' ? p.cuenta : !p.cuenta)).map((p) => (
              <FlitTr key={p.id}>
                <td className="px-3.5 py-2.5" data-celda-titulo=""><div><strong className="font-semibold">{p.nombre}</strong><span className={`block text-[0.8125rem] ${tenue}`}>{p.correo}</span></div></td><td className="px-3.5 py-2.5 text-sm">{p.area}</td>
                <td className="px-3.5 py-2.5">{!p.activa ? <StatusChip tone="draft">Desactivada</StatusChip> : p.cuenta ? <span className="text-sm"><StatusChip tone="active">Con cuenta</StatusChip>{p.sinAcceso && <span className={`mt-0.5 block text-xs ${tenue}`}>Sin acceso a Soporte</span>}</span> : <StatusChip tone="neutral">Sin cuenta</StatusChip>}</td>
                <td className="px-3.5 py-2.5 text-sm">{!p.activa ? '—' : p.cuenta && !p.sinAcceso ? 'Correo y campana' : 'Correo con enlace seguro'}</td><td className="px-3.5 py-2.5 tabular-nums">{p.abiertos}</td>
                <td className="px-3.5 py-2.5"><span className="flex items-center justify-end gap-1.5">{p.activa && !p.cuenta && <button type="button" className={flitBtnSecondarySm} onClick={() => setVinc(p)} aria-label={`Vincular cuenta de ${p.nombre}`}>Vincular cuenta</button>}
                  <MenuFila etiqueta={`Acciones de ${p.nombre}`} opciones={[{ id: 'e', texto: 'Editar', onElegir: () => abrir('persona') }, p.activa ? { id: 'd', texto: 'Desactivar', tono: 'peligro' as const, onElegir: () => setBaja(p) } : { id: 'a', texto: 'Activar', onElegir: () => undefined }]} /></span></td>
              </FlitTr>))}</tbody>
          </FlitTable>
        </Estados>
      </section>
      {v && (
        <FlitModal title="Vincular cuenta" antetitulo={v.nombre} icono="intercambio" onClose={cierra}>
          <div className="flex flex-col gap-4">
            <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0"><legend className="mb-1.5 text-[0.8125rem] font-semibold">¿Cuál es su usuario en FLITO?</legend>
              <OpcionRadio nombre="cu" marcada={cuenta === 'a'} onElegir={() => setCuenta('a')} titulo={v.nombre} detalle={`Mismo correo: ${v.correo}`} extra={<StatusChip tone="success">Coincide</StatusChip>} />
              <OpcionRadio nombre="cu" marcada={cuenta === 'b'} onElegir={() => setCuenta('b')} titulo="Buscar otro usuario" /></fieldset>
            {cuenta === 'b' && <Campo rotulo="Usuario">{(a) => <input {...a} type="search" className={flitInp} placeholder="Nombre o usuario" />}</Campo>}
            <p className="m-0 text-sm">Conserva sus {v.abiertos} tickets abiertos y todo su historial. Desde ahora también le avisamos en la campana, y entra con su cuenta en vez del enlace por correo.</p>
          </div>
          <Pie><GradientButton variant="secondary" onClick={cierra}>Volver</GradientButton><GradientButton onClick={() => { toastOk(`Vinculaste la cuenta de ${v.nombre}.`); cierra(); }}>Vincular cuenta</GradientButton></Pie>
        </FlitModal>
      )}
      {baja && <FlitModal title={`¿Desactivar a ${baja.nombre}?`} icono="persona" onClose={() => { setBaja(null); cerrar(); }}>
        <p className="m-0 text-sm">Ya no se le podrán asignar tickets y sus enlaces dejan de servir ahora mismo.{baja.abiertos > 0 && ` Sus ${baja.abiertos} tickets abiertos vuelven a «Nadie los ha tomado» para que alguien los reciba.`}</p>
        <Pie><GradientButton variant="secondary" onClick={() => { setBaja(null); cerrar(); }}>Dejar activa</GradientButton><GradientButton variant="alerta" onClick={() => { toastOk(`Desactivaste a ${baja.nombre}.`); setBaja(null); cerrar(); }}>Desactivar</GradientButton></Pie></FlitModal>}
      {modal === 'persona' && (
        <FlitModal title="Agregar persona" icono="usuarios" onClose={cerrar}>
          <div className="flex flex-col gap-4"><Campo rotulo="Correo" ayuda="Aquí le llegan los avisos.">{(a) => <input {...a} type="email" className={flitInp} />}</Campo><Campo rotulo="Nombre">{(a) => <input {...a} className={flitInp} />}</Campo><Selector rotulo="Área" opciones={['Elegir…', ...AREAS]} />
            <p className={`m-0 text-[0.8125rem] ${tenue}`}>Si ese correo ya tiene cuenta en FLITO, te proponemos vincularla.</p></div>
          <Pie><GradientButton variant="secondary" onClick={cerrar}>Volver</GradientButton><GradientButton onClick={() => { toastOk('Agregaste a la persona. Ya puedes asignarle tickets.'); cerrar(); }}>Agregar persona</GradientButton></Pie>
        </FlitModal>
      )}
      {modal === 'crear' && <ModalCrear onCerrar={cerrar} />}
    </Modulo>
  );
}

const POR_SISTEMA = [['FLIT 2.0', 17, 1, 2], ['FLITO', 8, 0, 6], ['SITTI', 6, 2, 0], ['Pagos Demo', 1, 1, 0]] as const;
export function Tablero() {
  const vista = useVista(); const [modal, abrir, cerrar] = useModal();
  const total = POR_SISTEMA.reduce((a, s) => a + s[1], 0);
  return (
    <Modulo onCrear={() => abrir('crear')}>
      <Estados vista={vista} cosa="el tablero" vacio={<p className="m-0">Todavía no hay tickets para contar. Cuando entre el primero, lo ves aquí.</p>}>
        <div className="grid gap-4 sm:grid-cols-3">
          <KpiCard label="Sin asignar" value={8} hint="El más antiguo, hace 1 día y 1 h" icono="log-qx" pendiente to={R} ariaLabel="8 sin asignar. Ver en la bandeja" />
          <KpiCard label="Vencidos" value={4} hint="Pasaron su ANS" icono="vencidos" pendiente to={R} ariaLabel="4 vencidos. Ver en la bandeja" />
          <KpiCard label="Abiertos" value={total} hint="24 están en 3 incidentes" icono="en-curso" to={R} ariaLabel={`${total} abiertos. Ver en la bandeja`} />
        </div>
        <section aria-labelledby="ps" className="flex flex-col gap-3">
          <h2 id="ps" className="m-0 text-lg font-semibold">Por sistema</h2>
          <FlitTable label="Tickets abiertos por sistema">
            <thead><FlitTr><FlitTh>Sistema</FlitTh><FlitTh>Abiertos</FlitTh><FlitTh>Vencidos</FlitTh><FlitTh>Sin asignar</FlitTh></FlitTr></thead>
            <tbody>{POR_SISTEMA.map(([s, a, ve, si]) => <FlitTr key={s}><td className="px-3.5 py-2.5"><Link to={R} className="font-semibold text-[color:var(--color-action)] hover:underline">{s}</Link></td><td className="px-3.5 py-2.5 tabular-nums">{a}</td><td className={`px-3.5 py-2.5 tabular-nums ${ve ? 'font-semibold text-[color:var(--kit-rojo-texto)]' : ''}`}>{ve}</td><td className={`px-3.5 py-2.5 tabular-nums ${si ? 'font-semibold text-[color:var(--kit-naranja-texto)]' : ''}`}>{si}</td></FlitTr>)}</tbody>
          </FlitTable>
        </section>
        <TableroMas />
      </Estados>
      {modal === 'crear' && <ModalCrear onCerrar={cerrar} />}
    </Modulo>
  );
}
