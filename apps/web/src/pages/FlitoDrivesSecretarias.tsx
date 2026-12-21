// FLITO — Operaciones · Drives y secretarías (Épica #15149, ADR-0067). Diseño aprobado: docs/ux/epica-15149-drives-secretarias.md.
// Una sola pantalla: catálogo de conexiones (carpetas compartidas de Google Drive / OneDrive por organismo) y, de la elegida,
// archivos PDF, historial y automático. Modelo A: sin OAuth por usuario; alta = formulario + «Probar acceso».
// La primaria cambia con el estado y nunca hay dos a la vez: Nueva conexión (cabecera, o el vacío) · Procesar (en el detalle)
// · Guardar (en la modal / el automático) · Reintentar (error de carga).
//
// El acceso a datos es solo `drivesSecretariasApi`. Guardas por `hasFuncion`, nunca por rol. Los secretos solo viven en el
// estado de la modal mientras se escriben; nada de PII en la URL (solo `?c=<id opaco>`) ni en consola.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  FUNCION_DRIVES_SECRETARIAS_GESTIONAR, FUNCION_DRIVES_SECRETARIAS_LISTAR_ARCHIVOS, FUNCION_DRIVES_SECRETARIAS_PROCESAR,
  FUNCION_DRIVES_SECRETARIAS_VER, FUNCION_DRIVES_SECRETARIAS_VER_HISTORIAL, type DriveConexionDto, type DriveProveedor,
} from '@operaciones/shared-types';
import { useAuth } from '../lib/auth';
import { drivesSecretariasApi } from '../lib/drivesSecretariasApi';
import { ETIQUETA_PROVEEDOR, esNoDisponible } from '../lib/drivesSecretarias';
import PageHeaderCard from '../components/flit/PageHeaderCard';
import PageContentSkeleton from '../components/flit/PageContentSkeleton';
import InlineAlert from '../components/flit/InlineAlert';
import GradientButton from '../components/flit/GradientButton';
import { FlitCard, FlitEmpty } from '../components/flit/flitPageKit';
import { toastError, toastOk } from '../components/flit/ToastFlito';
import CatalogoConexiones from '../components/flito/drives/CatalogoConexiones';
import DetalleConexion from '../components/flito/drives/DetalleConexion';
import ModalConexion from '../components/flito/drives/ModalConexion';

const COPY_ERROR_CARGA = 'No se pudo cargar el catálogo de Drives.';
const COPY_SIN_FUNCION = 'Tu usuario no tiene la función “Ver el catálogo de Drives”. Pídesela a un administrador.';

type Carga = { fase: 'cargando' } | { fase: 'error' } | { fase: 'lista'; conexiones: DriveConexionDto[] };

const textoProbado = (n: number) => (n === 1 ? 'Acceso correcto. Se listó 1 archivo.' : `Acceso correcto. Se listaron ${n} archivos.`);

export default function FlitoDrivesSecretarias() {
  const { hasFuncion, funciones } = useAuth();
  const puedeVer = hasFuncion(FUNCION_DRIVES_SECRETARIAS_VER);
  const permisos = {
    gestionar: hasFuncion(FUNCION_DRIVES_SECRETARIAS_GESTIONAR),
    listarArchivos: hasFuncion(FUNCION_DRIVES_SECRETARIAS_LISTAR_ARCHIVOS),
    verHistorial: hasFuncion(FUNCION_DRIVES_SECRETARIAS_VER_HISTORIAL),
    procesar: hasFuncion(FUNCION_DRIVES_SECRETARIAS_PROCESAR),
  };

  const [searchParams, setSearchParams] = useSearchParams();
  const [carga, setCarga] = useState<Carga>({ fase: 'cargando' });
  const [nonce, setNonce] = useState(0);
  const [mostrarDesactivadas, setMostrarDesactivadas] = useState(false);
  const [modal, setModal] = useState<{ conexion: DriveConexionDto | null } | null>(null);
  const [sinAcceso, setSinAcceso] = useState<Record<string, boolean>>({});
  const [noDisponible, setNoDisponible] = useState<Partial<Record<DriveProveedor, boolean>>>({});
  const [probando, setProbando] = useState<string | null>(null);
  const [refresco, setRefresco] = useState(0);
  const botonNueva = useRef<HTMLButtonElement>(null);
  const botonEditar = useRef<HTMLButtonElement>(null);
  const detalleRef = useRef<HTMLDivElement>(null);
  const restaurar = useRef<HTMLElement | null>(null);

  const conexiones = carga.fase === 'lista' ? carga.conexiones : [];
  const seleccionadaId = searchParams.get('c');
  const seleccionada = conexiones.find((c) => c.id === seleccionadaId) ?? null;

  useEffect(() => {
    if (funciones === null) return undefined; // `/mios` aún no llegó: fail-closed.
    if (!puedeVer) { setCarga({ fase: 'error' }); return undefined; }
    let vivo = true;
    setCarga({ fase: 'cargando' });
    drivesSecretariasApi.conexiones(mostrarDesactivadas)
      .then((r) => { if (vivo) setCarga({ fase: 'lista', conexiones: r.conexiones }); })
      .catch(() => { if (vivo) setCarga({ fase: 'error' }); });
    return () => { vivo = false; };
  }, [funciones, puedeVer, nonce, mostrarDesactivadas]);

  const reintentar = useCallback(() => setNonce((n) => n + 1), []);

  const elegir = useCallback((id: string) => {
    setSearchParams(new URLSearchParams({ c: id }), { replace: true });
    // En móvil el detalle queda debajo de la lista: se lleva a la vista.
    if (window.matchMedia('(max-width: 1023px)').matches) requestAnimationFrame(() => detalleRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  }, [setSearchParams]);

  const reemplazar = useCallback((nueva: DriveConexionDto) => {
    setCarga((c) => (c.fase === 'lista' ? { fase: 'lista', conexiones: c.conexiones.map((x) => (x.id === nueva.id ? nueva : x)) } : c));
  }, []);

  const marcarSinAcceso = useCallback((id: string, valor: boolean) => setSinAcceso((s) => (s[id] === valor ? s : { ...s, [id]: valor })), []);
  const marcarNoDisponible = useCallback((p: DriveProveedor) => setNoDisponible((s) => (s[p] ? s : { ...s, [p]: true })), []);

  const probar = useCallback(async (c: DriveConexionDto) => {
    setProbando(c.id);
    try {
      const r = await drivesSecretariasApi.probar(c.id);
      marcarSinAcceso(c.id, !r.ok);
      reemplazar({ ...c, estado: r.ok ? (c.estado === 'error_acceso' ? 'activa' : c.estado) : (c.estado === 'pausada' ? c.estado : 'error_acceso') });
      if (r.ok) { toastOk(textoProbado(r.archivosPdf)); setRefresco((n) => n + 1); }
    } catch (e) {
      if (esNoDisponible(e)) marcarNoDisponible(c.proveedor);
      toastError('No se pudo probar el acceso. Inténtalo de nuevo.', () => void probar(c));
    } finally { setProbando(null); }
  }, [marcarNoDisponible, marcarSinAcceso, reemplazar]);

  const abrirModal = (conexion: DriveConexionDto | null, boton: HTMLElement | null) => { restaurar.current = boton; setModal({ conexion }); };

  const alGuardar = (c: DriveConexionDto, alta: boolean) => {
    setModal(null);
    if (alta) {
      setCarga((x) => (x.fase === 'lista' ? { fase: 'lista', conexiones: [c, ...x.conexiones] } : x));
      elegir(c.id);
      toastOk('Conexión guardada.');
      void probar(c); // UX §8: se prueba una vez tras el alta.
    } else {
      reemplazar(c);
      toastOk('Conexión guardada.');
    }
  };

  const alDesactivar = (c: DriveConexionDto) => {
    if (mostrarDesactivadas) {
      reemplazar(c);
      return;
    }
    setCarga((x) => (x.fase === 'lista' ? { fase: 'lista', conexiones: x.conexiones.filter((y) => y.id !== c.id) } : x));
    if (seleccionadaId === c.id) setSearchParams(new URLSearchParams(), { replace: true });
  };

  const nueva = permisos.gestionar && (
    <GradientButton ref={botonNueva} onClick={() => abrirModal(null, botonNueva.current)}>Nueva conexión</GradientButton>
  );
  const hayCatalogo = carga.fase === 'lista' && conexiones.length > 0;
  const avisosNoDisponible = (Object.keys(noDisponible) as DriveProveedor[]).filter((p) => noDisponible[p] && !(seleccionada?.proveedor === p));

  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-5 lg:gap-6">
      <PageHeaderCard
        title="Drives y secretarías"
        icono="flito-drives-secretarias"
        miga={[{ etiqueta: 'Operaciones' }]}
        subtitle="Conecta carpetas compartidas de secretarías (Google o OneDrive) para listar y procesar PDF de derechos e impuestos."
        actions={hayCatalogo ? nueva : undefined}
      />

      <div className="space-y-2 empty:hidden">
        {avisosNoDisponible.map((p) => (
          <InlineAlert key={p} tono="warn" titulo={`${ETIQUETA_PROVEEDOR[p]} no está disponible en este ambiente.`}>
            <p className="m-0">Avisa a quien administra FLITO.</p>
          </InlineAlert>
        ))}
      </div>

      {carga.fase === 'cargando' && <div aria-busy="true"><PageContentSkeleton /></div>}

      {carga.fase === 'error' && (
        <InlineAlert tono="danger" titulo={puedeVer ? COPY_ERROR_CARGA : COPY_SIN_FUNCION}
          accion={puedeVer ? <GradientButton variant="secondary" size="sm" onClick={reintentar}>Reintentar</GradientButton> : undefined}>
          {puedeVer && <p className="m-0">Comprueba la conexión e inténtalo de nuevo.</p>}
        </InlineAlert>
      )}

      {carga.fase === 'lista' && conexiones.length === 0 && (
        <section aria-labelledby="titulo-catalogo" className="space-y-3">
          <div className="flex flex-wrap justify-end">
            <label className="flex cursor-pointer items-center gap-2 text-sm" style={{ color: 'var(--color-text-secondary)' }}>
              <input type="checkbox" className="size-4 flit-focus accent-[var(--kit-azul)]" checked={mostrarDesactivadas}
                data-testid="toggle-mostrar-desactivadas"
                onChange={(e) => setMostrarDesactivadas(e.target.checked)} />
              Mostrar desactivadas
            </label>
          </div>
          <h2 id="titulo-catalogo" className="sr-only">Conexiones</h2>
          <FlitEmpty>
            <p className="font-semibold" style={{ color: 'var(--color-text-primary)' }}>
              {mostrarDesactivadas ? 'No hay conexiones, ni siquiera desactivadas.' : 'Aún no hay conexiones.'}
            </p>
            <p className="mt-1">
              {mostrarDesactivadas
                ? 'Da de alta la carpeta compartida de una secretaría (Google o OneDrive).'
                : 'Da de alta la carpeta compartida de una secretaría (Google o OneDrive). La secretaría debe compartirla antes con la identidad de FLITO. Si desactivaste alguna, marca «Mostrar desactivadas».'}
            </p>
            {nueva && <div className="mt-4 flex justify-center">{nueva}</div>}
          </FlitEmpty>
        </section>
      )}

      {hayCatalogo && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(280px,360px)_minmax(0,1fr)] lg:gap-6">
          <section aria-labelledby="titulo-catalogo" className="min-w-0 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="titulo-catalogo" className="m-0 text-base font-bold" style={{ color: 'var(--color-text-primary)' }}>Conexiones</h2>
              <label className="flex cursor-pointer items-center gap-2 text-sm" style={{ color: 'var(--color-text-secondary)' }}>
                <input type="checkbox" className="size-4 flit-focus accent-[var(--kit-azul)]" checked={mostrarDesactivadas}
                  data-testid="toggle-mostrar-desactivadas"
                  onChange={(e) => setMostrarDesactivadas(e.target.checked)} />
                Mostrar desactivadas
              </label>
            </div>
            <CatalogoConexiones conexiones={conexiones} seleccionadaId={seleccionada?.id ?? null} onElegir={elegir} />
          </section>
          <section aria-labelledby={seleccionada ? 'titulo-detalle' : 'titulo-sin-eleccion'} ref={detalleRef} className="min-w-0 scroll-mt-4">
            {seleccionada ? (
              <DetalleConexion key={seleccionada.id} conexion={seleccionada} permisos={permisos}
                sinAcceso={seleccionada.estado === 'error_acceso' || sinAcceso[seleccionada.id] === true}
                noDisponible={noDisponible[seleccionada.proveedor] === true} probando={probando === seleccionada.id} refresco={refresco}
                onProbar={() => void probar(seleccionada)} botonEditar={botonEditar}
                onEditar={() => abrirModal(seleccionada, botonEditar.current)}
                onActualizada={reemplazar} onDesactivada={alDesactivar}
                onAccesoFallido={() => marcarSinAcceso(seleccionada.id, true)}
                onNoDisponible={() => marcarNoDisponible(seleccionada.proveedor)} onProcesado={() => undefined} />
            ) : (
              <FlitCard>
                <h2 id="titulo-sin-eleccion" className="m-0 text-base font-bold" style={{ color: 'var(--color-text-primary)' }}>Elige una conexión</h2>
                <p className="m-0 mt-1 text-sm" style={{ color: 'var(--color-text-secondary)' }}>Elígela en la lista para ver sus archivos y su historial.</p>
              </FlitCard>
            )}
          </section>
        </div>
      )}

      {modal && (
        <ModalConexion conexion={modal.conexion} restoreFocusRef={restaurar} onClose={() => setModal(null)}
          onGuardada={alGuardar} onNoDisponible={marcarNoDisponible} />
      )}
    </div>
  );
}
