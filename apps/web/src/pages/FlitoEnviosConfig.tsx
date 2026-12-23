// FLITO — Configuración de envíos (Épica #14712, bloque 3; PageSlug `flito_envios_config`). Calco de Tarifas: lista de
// compañías a la izquierda (se pliega a un select < lg), panel de la elegida a la derecha con lectura, edición en sitio
// e historial en acordeón. UX `docs/ux/epica-14712-envio-soportes-correo.md` §3 y maqueta aprobada.
// URL: `/flito/envios/config/:companiaId` (id numérico de empresa; ningún correo en la URL). No se preselecciona.
// Una sola primaria a la vista: «Editar configuración» / «Configurar envíos» en lectura, «Guardar configuración» en
// edición. Acciones por función de permiso; sin ella, el botón no existe.
// Bug #15200: «Eliminar programación» por tarjeta → confirmación (`ModalEliminarProgramacion`) → POST …/eliminar.
import { useEffect, useRef, useState, type RefObject } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type {
  CompaniaConfigEnvioSoportes, CompaniasConfigEnvioSoportesRespuesta, ConfigCompaniaEnvioSoportesRespuesta,
} from '@operaciones/shared-types';
import PageHeaderCard from '../components/flit/PageHeaderCard';
import GradientButton, { claseBoton } from '../components/flit/GradientButton';
import StatusChip from '../components/flit/StatusChip';
import FlitModal from '../components/flit/FlitModal';
import FlitSelect from '../components/flit/FlitSelect';
import { opcionesConEstado } from '../components/flit/opcionesConEstado';
import { FlitCard, FlitEmpty, FlitPillButton, FlitPillGroup, flitBtnSecondary, flitInp } from '../components/flit/flitPageKit';
import { toastError, toastOk } from '../components/flit/ToastFlito';
import { useAuth } from '../lib/auth';
import { ApiError, envioSoportesApi } from '../lib/api';
import {
  ESTADO_CONFIG, FN_ENVIOS, copyErrorEnvios, cuandoRelativo, esConflicto, esNoEncontrado, programacionesAbiertas,
} from '../components/flito/envios/enviosUi';
import AjustesMotorEnvios from './envios/AjustesMotorEnvios';
import EditorConfigEnvios from './envios/EditorConfigEnvios';
import ModalEliminarProgramacion from './envios/ModalEliminarProgramacion';
import { HistorialConfigEnvios, LecturaConfigEnvios } from './envios/LecturaConfigEnvios';

const secundario = 'text-[color:var(--color-text-secondary)]';
const rojo = 'text-[color:var(--kit-rojo-texto)]';
const barra = (ancho: string, i: number) => <div key={i} className={`kit-esqueleto h-5 ${ancho}`} />;
type Filtro = 'todas' | 'configuradas' | 'sin';
/** `null` = lectura; `'nueva'` = alta; string = configId a editar. */
type ModoEdicion = null | 'nueva' | string;
type Eliminacion = { id: string; nombre: string; boton: RefObject<HTMLButtonElement> };

/** Toast de éxito de «Eliminar programación» (UX slim §2: variantes k > 1, k = 1, k = 0 y sin dato). */
function toastEliminada(nombre: string, compania: string, k: number | undefined) {
  const cola = typeof k !== 'number' ? 'Sus correos en cola se cancelaron.'
    : k === 0 ? 'No tenía correos en cola.'
      : k === 1 ? 'Se canceló 1 correo en cola.' : `Se cancelaron ${k} correos en cola.`;
  toastOk(`Programación «${nombre}» de ${compania} eliminada. ${cola}`);
}

export default function FlitoEnviosConfig() {
  const { user, hasFuncion } = useAuth();
  const puedeEditar = hasFuncion(FN_ENVIOS.configEditar);
  const puedeHistorial = hasFuncion(FN_ENVIOS.configHistorial);
  const puedeAjustes = hasFuncion(FN_ENVIOS.ajustesGestionar);
  const navigate = useNavigate();
  const { companiaId: param } = useParams();
  const companiaId = param && /^\d+$/.test(param) ? Number(param) : null;

  const [lista, setLista] = useState<CompaniasConfigEnvioSoportesRespuesta | null>(null);
  const [errorLista, setErrorLista] = useState(false);
  const [nonceLista, setNonceLista] = useState(0);
  const [busqueda, setBusqueda] = useState('');
  const [filtro, setFiltro] = useState<Filtro>('todas');
  const [datos, setDatos] = useState<ConfigCompaniaEnvioSoportesRespuesta | null>(null);
  const [errorPanel, setErrorPanel] = useState<null | 'error' | 'no_existe'>(null);
  const [noncePanel, setNoncePanel] = useState(0);
  const [editando, setEditando] = useState<ModoEdicion>(null);
  const [enfocarEstado, setEnfocarEstado] = useState(false);
  const [historial, setHistorial] = useState(false);
  const [pausarId, setPausarId] = useState<string | null>(null);
  const [pausando, setPausando] = useState(false);
  const [eliminar, setEliminar] = useState<Eliminacion | null>(null);
  const [eliminando, setEliminando] = useState(false);
  const [errorEliminar, setErrorEliminar] = useState<string | null>(null);
  const [anuncio, setAnuncio] = useState('');
  const sucio = useRef(false);
  const tituloRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let vivo = true;
    setErrorLista(false);
    envioSoportesApi.companias().then((r) => { if (vivo) setLista(r); }).catch(() => { if (vivo) setErrorLista(true); });
    return () => { vivo = false; };
  }, [nonceLista]);

  useEffect(() => {
    setEditando(null); setHistorial(false); setDatos(null); setErrorPanel(null); setPausarId(null); setEliminar(null);
    if (companiaId === null) return;
    let vivo = true;
    envioSoportesApi.config(companiaId)
      .then((r) => { if (vivo) { setDatos(r); setAnuncio(`Configuración de ${r.compania.nombre}`); } })
      .catch((e) => { if (vivo) setErrorPanel(esNoEncontrado(e) ? 'no_existe' : 'error'); });
    return () => { vivo = false; };
  }, [companiaId, noncePanel]);

  const elegir = (id: number) => {
    if (id === companiaId) return;
    if (sucio.current && !window.confirm('Tienes cambios sin guardar en la configuración. ¿Salir y perderlos?')) return;
    sucio.current = false;
    navigate(`/flito/envios/config/${id}`, { replace: true });
  };

  const actualizarEstadoLista = (r: ConfigCompaniaEnvioSoportesRespuesta) => {
    const progs = programacionesAbiertas(r);
    const estadoLista = progs[0]?.estado ?? r.vigente?.estado ?? null;
    setLista((l) => (l ? {
      ...l, companias: l.companias.map((c) => (c.id === r.compania.id ? { ...c, estado: estadoLista } : c)),
    } : l));
  };

  const alGuardar = (r: ConfigCompaniaEnvioSoportesRespuesta) => {
    setDatos(r); setEditando(null); actualizarEstadoLista(r);
    const nombre = r.compania.nombre;
    if (r.proximoEnvio) {
      toastOk(`Programación de ${nombre} guardada. El próximo envío automático es ${cuandoRelativo(r.proximoEnvio)}.`);
    } else toastOk(`Programación de ${nombre} guardada.`);
    if (!lista?.companias.some((c) => c.id === r.compania.id && c.estado)) setNonceLista((x) => x + 1);
    requestAnimationFrame(() => tituloRef.current?.focus());
  };

  const confirmarPausa = async () => {
    if (!datos || !pausarId) return;
    setPausando(true);
    try {
      const r = await envioSoportesApi.cambiarEstado(datos.compania.id, { versionBaseId: pausarId, estado: 'pausada' });
      setDatos(r); actualizarEstadoLista(r);
      toastOk(`Programación de ${r.compania.nombre} pausada.`);
    } catch (e) {
      toastError(esConflicto(e)
        ? 'Alguien cambió esta configuración mientras tanto. Ya ves la vigente: revísala antes de pausar.'
        : copyErrorEnvios(e, 'No se pudieron pausar los envíos.'));
      setNoncePanel((x) => x + 1);
    } finally {
      setPausando(false); setPausarId(null);
    }
  };

  const abrirEliminar = (id: string, nombre: string, boton: RefObject<HTMLButtonElement>) => {
    setErrorEliminar(null);
    setEliminar({ id, nombre, boton });
  };

  const confirmarEliminar = async () => {
    if (!datos || !eliminar) return;
    const { id, nombre } = eliminar;
    const compania = datos.compania.nombre;
    setEliminando(true);
    setErrorEliminar(null);
    try {
      const r = await envioSoportesApi.eliminarProgramacion(datos.compania.id, id, { versionBaseId: id });
      setEliminar(null);
      setDatos(r); actualizarEstadoLista(r);
      if (programacionesAbiertas(r).length === 0) setNonceLista((x) => x + 1);
      toastEliminada(nombre, compania, r.correosCancelados);
      requestAnimationFrame(() => tituloRef.current?.focus());
    } catch (e) {
      if (esConflicto(e) || esNoEncontrado(e)) {
        setEliminar(null);
        setNoncePanel((x) => x + 1);
        if (esConflicto(e)) toastError('Alguien cambió esta programación mientras tanto. Ya ves la vigente: revísala antes de eliminarla.');
        else toastOk('Esa programación ya no estaba abierta: alguien la eliminó antes.');
        return;
      }
      const red = !(e instanceof ApiError) || e.status === 0 || e.status >= 500;
      setErrorEliminar(red ? 'No cambió nada. Revisa tu conexión y vuelve a intentarlo.' : copyErrorEnvios(e, 'No cambió nada.'));
    } finally {
      setEliminando(false);
    }
  };

  const cabecera = (
    <PageHeaderCard title="Configuración de envíos" icono="flito-envios"
      miga={[{ etiqueta: 'Envío de soportes', to: '/flito/envios' }]}
      subtitle="A quién le llegan los soportes de cada compañía, cuáles y a qué horas." />
  );
  const marco = 'mx-auto flex max-w-[1600px] flex-col gap-5 lg:gap-6';

  if (errorLista) {
    return (
      <div className={marco}>
        {cabecera}
        <FlitCard className="mx-auto w-full max-w-xl text-center">
          <p role="alert" className={`text-sm font-semibold ${rojo}`}>No se pudo cargar la lista de compañías.</p>
          <p className={`mt-1 text-sm ${secundario}`}>Revisa tu conexión y vuelve a intentarlo.</p>
          <button type="button" className={`${flitBtnSecondary} mt-4`} onClick={() => setNonceLista((x) => x + 1)}>Reintentar</button>
        </FlitCard>
      </div>
    );
  }
  if (!lista) {
    return (
      <div className={marco}>
        {cabecera}
        <div role="status" aria-busy="true" aria-label="Cargando la configuración de envíos" className="grid gap-5 lg:grid-cols-[300px_1fr] lg:gap-6">
          <FlitCard className="space-y-3">{['w-3/4', 'w-1/2', 'w-2/3', 'w-3/5', 'w-1/2', 'w-2/3'].map(barra)}</FlitCard>
          <FlitCard className="space-y-3">{['w-1/3', 'w-full', 'w-full', 'w-full'].map(barra)}</FlitCard>
        </div>
      </div>
    );
  }
  if (lista.companias.length === 0) {
    return (
      <div className={marco}>
        {cabecera}
        <FlitEmpty>
          <p className="m-0">Todavía no hay compañías. Créalas en Clientes y proveedores; cuando existan, aquí se configura su envío de soportes.</p>
          <Link to="/clients" className={claseBoton('secondary', 'md', 'mt-3')}>Ir a Clientes y proveedores</Link>
        </FlitEmpty>
      </div>
    );
  }

  const { companias, conteos } = lista;
  const pausadas = companias.filter((c) => c.estado === 'pausada').length;
  const q = busqueda.trim().toLowerCase();
  const visibles = companias.filter((c) => (filtro === 'todas' || (filtro === 'configuradas') === !!c.estado) && c.nombre.toLowerCase().includes(q));
  const elegida: CompaniaConfigEnvioSoportes | null = companias.find((c) => c.id === companiaId) ?? null;
  const nombreElegida = datos?.compania.nombre ?? elegida?.nombre ?? 'la compañía';

  let panel;
  if (companiaId === null) {
    panel = (
      <FlitCard>
        <p className="text-sm font-semibold text-[color:var(--color-text-primary)]">Elige una compañía de la lista para ver o configurar su envío de soportes.</p>
        <p className={`mt-3 text-sm ${secundario}`}>
          {conteos.configuradas === 1 ? '1 compañía tiene' : `${conteos.configuradas} compañías tienen`} envío configurado
          {pausadas > 0 && `; ${pausadas === 1 ? '1 está pausada' : `${pausadas} están pausadas`}`}.
        </p>
      </FlitCard>
    );
  } else if (errorPanel) {
    panel = (
      <FlitCard className="text-center">
        <p role="alert" className={`text-sm font-semibold ${rojo}`}>
          {errorPanel === 'no_existe' ? 'Esa compañía ya no existe.' : `No se pudo cargar la configuración de ${nombreElegida}.`}
        </p>
        {errorPanel === 'no_existe'
          ? <Link to="/flito/envios/config" replace className={`${flitBtnSecondary} mt-4`}>Ver la lista</Link>
          : <button type="button" className={`${flitBtnSecondary} mt-4`} onClick={() => setNoncePanel((x) => x + 1)}>Reintentar</button>}
      </FlitCard>
    );
  } else if (!datos) {
    panel = (
      <FlitCard className="space-y-3">
        <div role="status" aria-label={`Cargando la configuración de ${nombreElegida}`} className="space-y-3">{['w-1/3', 'w-full', 'w-full', 'w-2/3'].map(barra)}</div>
      </FlitCard>
    );
  } else if (editando !== null) {
    const prog = editando === 'nueva' ? null : programacionesAbiertas(datos).find((p) => p.id === editando) ?? null;
    panel = (
      <EditorConfigEnvios
        key={editando === 'nueva' ? 'nueva' : editando}
        datos={datos}
        programacion={prog}
        usuarioSesionId={user?.id ?? null}
        enfocarEstado={enfocarEstado}
        onCancelar={() => { setEditando(null); requestAnimationFrame(() => tituloRef.current?.focus()); }}
        onGuardado={alGuardar}
        onSucio={(s) => { sucio.current = s; }}
        onVerVigente={() => { setNoncePanel((x) => x + 1); }}
      />
    );
  } else if (programacionesAbiertas(datos).length === 0) {
    panel = (
      <FlitCard>
        <h2 ref={tituloRef} tabIndex={-1} className="text-base font-bold text-[color:var(--color-text-primary)] outline-none">{datos.compania.nombre}</h2>
        <div className="mt-3">
          <FlitEmpty>
            <p className="m-0">{datos.compania.nombre} todavía no tiene envío de soportes. Al configurarlo eliges a quién le llegan, qué soportes y a qué horas.</p>
            {puedeEditar && (
              <GradientButton className="mt-3" onClick={() => { setEnfocarEstado(false); setEditando('nueva'); }}>
                Configurar envíos
              </GradientButton>
            )}
          </FlitEmpty>
        </div>
      </FlitCard>
    );
  } else {
    panel = (
      <LecturaConfigEnvios
        datos={datos}
        tituloRef={tituloRef}
        puedeEditar={puedeEditar}
        puedeHistorial={puedeHistorial}
        onEditar={(configId) => { setEnfocarEstado(false); setEditando(configId); }}
        onNueva={() => { setEnfocarEstado(false); setEditando('nueva'); }}
        onReanudar={(configId) => { setEnfocarEstado(true); setEditando(configId); }}
        onPausar={(configId) => setPausarId(configId)}
        onEliminar={abrirEliminar}
        onHistorial={() => {
          setHistorial(true);
          requestAnimationFrame(() => document.getElementById('historial-config-envios')?.scrollIntoView({ block: 'start' }));
        }}
      />
    );
  }

  return (
    <div className={marco}>
      {cabecera}
      <p className="sr-only" role="status">{anuncio}</p>
      {puedeAjustes && <AjustesMotorEnvios />}
      <div className="grid gap-5 lg:grid-cols-[300px_1fr] lg:gap-6">
        <aside className="min-w-0 lg:sticky lg:top-[calc(var(--kit-alto-barra))] lg:self-start">
          <FlitCard className="space-y-3">
            <h2 className="text-sm font-bold text-[color:var(--color-action)]">Compañías ({conteos.todas})</h2>
            <input type="search" className={flitInp} value={busqueda} placeholder="Buscar compañía…" aria-label="Buscar compañía"
              onChange={(e) => setBusqueda(e.target.value)} />
            <FlitPillGroup label="Filtro de compañías">
              <FlitPillButton active={filtro === 'todas'} pressed={filtro === 'todas'} onClick={() => setFiltro('todas')}>Todas · {conteos.todas}</FlitPillButton>
              <FlitPillButton active={filtro === 'configuradas'} pressed={filtro === 'configuradas'} onClick={() => setFiltro('configuradas')}>Configuradas · {conteos.configuradas}</FlitPillButton>
              <FlitPillButton active={filtro === 'sin'} pressed={filtro === 'sin'} onClick={() => setFiltro('sin')}>Sin configurar · {conteos.sinConfigurar}</FlitPillButton>
            </FlitPillGroup>
            <div className="lg:hidden">
              <FlitSelect label="Compañía" value={companiaId === null ? '' : String(companiaId)}
                onChange={(val) => { if (val) elegir(Number(val)); }}
                opciones={opcionesConEstado(
                  visibles.map((c) => ({
                    id: c.id, activo: true,
                    nombre: c.estado && c.estado !== 'activa' ? `${c.nombre} · ${ESTADO_CONFIG[c.estado].texto.toLowerCase()}` : c.nombre,
                  })),
                  companiaId === null ? '' : String(companiaId),
                  { placeholder: 'Elige una compañía…', etiquetaAusente: elegida?.nombre ?? 'Compañía elegida' },
                )} />
            </div>
            <div className="hidden lg:block">
              {visibles.length === 0 ? (
                <FlitEmpty>
                  <p className="m-0">Ninguna compañía se llama así.</p>
                  <p className="mt-1">Prueba con otra parte del nombre.</p>
                  <button type="button" className={`${flitBtnSecondary} mt-3`} onClick={() => { setBusqueda(''); setFiltro('todas'); }}>Limpiar búsqueda</button>
                </FlitEmpty>
              ) : (
                <ul className="max-h-[60vh] space-y-0.5 overflow-y-auto" aria-label="Compañías">
                  {visibles.map((c) => {
                    const actual = c.id === companiaId;
                    return (
                      <li key={c.id}>
                        <button type="button" aria-current={actual ? 'true' : undefined} onClick={() => elegir(c.id)}
                          className={`flit-focus flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm text-[color:var(--color-text-primary)] transition-colors hover:bg-[var(--kit-hover)] ${
                            actual ? 'bg-[color-mix(in_srgb,var(--kit-azul)_10%,transparent)] font-semibold' : ''}`}>
                          <span className="min-w-0 truncate">{c.nombre}</span>
                          {c.estado && <span className="shrink-0"><StatusChip tone={ESTADO_CONFIG[c.estado].tone}>{ESTADO_CONFIG[c.estado].texto}</StatusChip></span>}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </FlitCard>
        </aside>

        <section className="min-w-0 space-y-5" aria-label="Configuración de la compañía">
          {panel}
          {datos && programacionesAbiertas(datos).length > 0 && puedeHistorial && (
            <div id="historial-config-envios" className="scroll-mt-20">
              <HistorialConfigEnvios
                key={`${datos.compania.id}-${programacionesAbiertas(datos)[0]?.id ?? 'h'}`}
                companiaId={datos.compania.id}
                nombre={datos.compania.nombre}
                abierto={historial}
                onToggle={() => setHistorial((x) => !x)}
              />
            </div>
          )}
        </section>
      </div>

      {eliminar && datos && (
        <ModalEliminarProgramacion
          nombre={eliminar.nombre}
          compania={datos.compania.nombre}
          unica={programacionesAbiertas(datos).length === 1}
          eliminando={eliminando}
          error={errorEliminar}
          restoreFocusRef={eliminar.boton}
          onCancelar={() => setEliminar(null)}
          onConfirmar={confirmarEliminar}
        />
      )}

      {pausarId && datos && (
        <FlitModal title="Pausar programación" onClose={() => setPausarId(null)} cierreBloqueado={pausando}>
          <div className="space-y-4">
            <p className="m-0 text-base">
              Mientras esté pausada, no sale ningún correo de esta programación de {datos.compania.nombre}, ni automático ni a mano. Las otras programaciones no se tocan. Lo que está en cola se queda esperando.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <GradientButton variant="secondary" onClick={() => setPausarId(null)} disabled={pausando}>Cancelar</GradientButton>
              <GradientButton variant="alerta" onClick={confirmarPausa} disabled={pausando}>{pausando ? 'Pausando…' : 'Pausar programación'}</GradientButton>
            </div>
          </div>
        </FlitModal>
      )}
    </div>
  );
}
