// FLITO — Configuración de envíos (Épica #14712, bloque 3; PageSlug `flito_envios_config`). Calco de Tarifas: lista de
// compañías a la izquierda (se pliega a un select < lg), panel de la elegida a la derecha con lectura, edición en sitio
// e historial en acordeón. UX `docs/ux/epica-14712-envio-soportes-correo.md` §3 y maqueta aprobada.
// URL: `/flito/envios/config/:companiaId` (id numérico de empresa; ningún correo en la URL). No se preselecciona.
// Una sola primaria a la vista: «Editar configuración» / «Configurar envíos» en lectura, «Guardar configuración» en
// edición. Acciones por función de permiso; sin ella, el botón no existe.
import { useEffect, useRef, useState } from 'react';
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
import { envioSoportesApi } from '../lib/api';
import {
  ESTADO_CONFIG, FN_ENVIOS, copyErrorEnvios, cuandoRelativo, esConflicto, esNoEncontrado,
} from '../components/flito/envios/enviosUi';
import AjustesMotorEnvios from './envios/AjustesMotorEnvios';
import EditorConfigEnvios from './envios/EditorConfigEnvios';
import { HistorialConfigEnvios, LecturaConfigEnvios } from './envios/LecturaConfigEnvios';

const secundario = 'text-[color:var(--color-text-secondary)]';
const rojo = 'text-[color:var(--kit-rojo-texto)]';
const barra = (ancho: string, i: number) => <div key={i} className={`kit-esqueleto h-5 ${ancho}`} />;
type Filtro = 'todas' | 'configuradas' | 'sin';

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
  const [editando, setEditando] = useState(false);
  const [enfocarEstado, setEnfocarEstado] = useState(false);
  const [historial, setHistorial] = useState(false);
  const [pausar, setPausar] = useState(false);
  const [pausando, setPausando] = useState(false);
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
    setEditando(false); setHistorial(false); setDatos(null); setErrorPanel(null);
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

  const actualizarEstadoLista = (r: ConfigCompaniaEnvioSoportesRespuesta) => setLista((l) => (l ? {
    ...l, companias: l.companias.map((c) => (c.id === r.compania.id ? { ...c, estado: r.vigente?.estado ?? null } : c)),
  } : l));

  const alGuardar = (r: ConfigCompaniaEnvioSoportesRespuesta) => {
    const antes = datos?.vigente?.estado ?? null;
    setDatos(r); setEditando(false); actualizarEstadoLista(r);
    const nombre = r.compania.nombre;
    const ahora = r.vigente?.estado;
    if (ahora === 'pausada' && antes !== 'pausada') toastOk(`Envíos de ${nombre} pausados.`);
    else if (ahora === 'activa' && antes !== 'activa' && r.proximoEnvio) {
      toastOk(`Configuración de envíos de ${nombre} guardada. El próximo envío automático es ${cuandoRelativo(r.proximoEnvio)}.`);
    } else toastOk(`Configuración de envíos de ${nombre} guardada.`);
    if (!lista?.companias.some((c) => c.id === r.compania.id && c.estado)) setNonceLista((x) => x + 1);
    requestAnimationFrame(() => tituloRef.current?.focus());
  };

  const confirmarPausa = async () => {
    if (!datos?.vigente) return;
    setPausando(true);
    try {
      const r = await envioSoportesApi.cambiarEstado(datos.compania.id, { versionBaseId: datos.vigente.id, estado: 'pausada' });
      setDatos(r); actualizarEstadoLista(r);
      toastOk(`Envíos de ${r.compania.nombre} pausados.`);
    } catch (e) {
      toastError(esConflicto(e)
        ? 'Alguien cambió esta configuración mientras tanto. Ya ves la vigente: revísala antes de pausar.'
        : copyErrorEnvios(e, 'No se pudieron pausar los envíos.'));
      setNoncePanel((x) => x + 1);
    } finally {
      setPausando(false); setPausar(false);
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
  } else if (editando) {
    panel = (
      <EditorConfigEnvios key={datos.vigente?.id ?? 'nueva'} datos={datos} usuarioSesionId={user?.id ?? null} enfocarEstado={enfocarEstado}
        onCancelar={() => { setEditando(false); requestAnimationFrame(() => tituloRef.current?.focus()); }}
        onGuardado={alGuardar} onSucio={(s) => { sucio.current = s; }}
        onVerVigente={() => { setNoncePanel((x) => x + 1); }} />
    );
  } else if (!datos.vigente) {
    panel = (
      <FlitCard>
        <h2 ref={tituloRef} tabIndex={-1} className="text-base font-bold text-[color:var(--color-text-primary)] outline-none">{datos.compania.nombre}</h2>
        <div className="mt-3">
          <FlitEmpty>
            <p className="m-0">{datos.compania.nombre} todavía no tiene envío de soportes. Al configurarlo eliges a quién le llegan, qué soportes y a qué horas.</p>
            {puedeEditar && <GradientButton className="mt-3" onClick={() => { setEnfocarEstado(false); setEditando(true); }}>Configurar envíos</GradientButton>}
          </FlitEmpty>
        </div>
      </FlitCard>
    );
  } else {
    panel = (
      <LecturaConfigEnvios datos={datos} tituloRef={tituloRef} puedeEditar={puedeEditar} puedeHistorial={puedeHistorial}
        onEditar={() => { setEnfocarEstado(false); setEditando(true); }}
        onReanudar={() => { setEnfocarEstado(true); setEditando(true); }}
        onPausar={() => setPausar(true)}
        onHistorial={() => { setHistorial(true); requestAnimationFrame(() => document.getElementById('historial-config-envios')?.scrollIntoView({ block: 'start' })); }} />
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
          {datos?.vigente && puedeHistorial && (
            <div id="historial-config-envios" className="scroll-mt-20">
            <HistorialConfigEnvios key={`${datos.compania.id}-${datos.vigente.id}`} companiaId={datos.compania.id} nombre={datos.compania.nombre}
              abierto={historial} onToggle={() => setHistorial((x) => !x)} />
            </div>
          )}
        </section>
      </div>

      {pausar && datos?.vigente && (
        <FlitModal title="Pausar envíos" onClose={() => setPausar(false)} cierreBloqueado={pausando}>
          <div className="space-y-4">
            <p className="m-0 text-base">
              Mientras esté pausada, no sale ningún correo de {datos.compania.nombre}, ni automático ni a mano. Lo que está en cola se queda esperando.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <GradientButton variant="secondary" onClick={() => setPausar(false)} disabled={pausando}>Cancelar</GradientButton>
              <GradientButton variant="alerta" onClick={confirmarPausa} disabled={pausando}>{pausando ? 'Pausando…' : 'Pausar envíos'}</GradientButton>
            </div>
          </div>
        </FlitModal>
      )}
    </div>
  );
}
