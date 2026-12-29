// Épica #15149 — Pestaña Archivos de una conexión, como explorador de carpetas sobrio (UX slim
// docs/ux/epica-15149-subcarpetas-ux-slim.md, maqueta aprobada docs/ux/epica-15149-subcarpetas.html). Migas + subcarpetas
// para moverse; búsqueda, Estado y páginas de 25 para la lista de PDF; «Procesar» actúa sobre la carpeta actual (página
// visible) y nunca recorre subcarpetas. Todo sale de `POST …/archivos/buscar`: la búsqueda (puede llevar placa o cédula)
// va en el CUERPO, y la ruta vive en el estado del componente, nunca en la URL de la página (AGENTS §14).
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import {
  DRIVE_ARCHIVOS_LIMITE_DEFECTO, type BuscarArchivosDriveBody, type DriveCarpetaDto, type DriveConexionDto, type DriveMigaDto,
  type RespuestaBuscarArchivosDrive, type RespuestaExclusionCarpetaDrive,
} from '@operaciones/shared-types';
import GradientButton from '../../flit/GradientButton';
import InlineAlert from '../../flit/InlineAlert';
import { toastError, toastOk } from '../../flit/ToastFlito';
import { drivesSecretariasApi } from '../../../lib/drivesSecretariasApi';
import {
  ETIQUETA_PROVEEDOR, NOMBRE_RAIZ, anuncioCarpeta, esLimiteDeUso, esNoDisponible, estadoVistaArchivo, motivoDe, textoSinResultados,
  type FiltroEstadoPdf,
} from '../../../lib/drivesSecretarias';
import { ApiError } from '../../../lib/api';
import { PanelError } from './PanelEstado';
import BarraCarpeta from './BarraCarpeta';
import BloqueSubcarpetas from './BloqueSubcarpetas';
import FranjaCarpeta from './FranjaCarpeta';
import TablaPdfCarpeta from './TablaPdfCarpeta';
import { CargandoCarpeta, LimiteCarpeta, SinAccesoCarpeta, SinResultadosCarpeta, VacioCarpeta } from './EstadosCarpeta';
import type { ArchivoParaDetalle } from './ModalDetalleArchivo';

/** `clave` = la petición que produjo el resultado: si ya no es la vigente, no se pinta (ni un render con datos viejos). */
type Carga =
  | { fase: 'cargando' }
  | { fase: 'error'; clave: string; tipo: 'general' | 'sin_acceso' | 'limite' }
  | { fase: 'lista'; clave: string; datos: RespuestaBuscarArchivosDrive };
/** Adónde va el foco cuando llega la carpeta: entrar → tramo actual de las migas; subir → tesela de la que se viene. */
type Foco = { tipo: 'actual' } | { tipo: 'tesela'; id: string };

const LIMITE = DRIVE_ARCHIVOS_LIMITE_DEFECTO;
const ESPERA_BUSQUEDA_MS = 350;
const RAIZ: DriveMigaDto[] = [{ id: '', nombre: NOMBRE_RAIZ }];
const secundario = { color: 'var(--color-text-secondary)' } as const;

/** Subcarpeta que ya no existe en el registro o que el proveedor no deja abrir (≠ caída del proveedor). */
const esSinAcceso = (e: unknown): boolean => e instanceof ApiError && (
  (e.status === 404 && motivoDe(e) === 'CARPETA_NO_ENCONTRADA')
  || (e.status === 502 && /acceso|encontrad|permis/i.test(motivoDe(e) ?? ''))
);

export default function PanelArchivos({
  conexion, puedeProcesar, puedeGestionar, puedeVerDetalle, refresco, onVerDetalle, onAccesoFallido, onNoDisponible, onProcesado, onExclusionCambiada,
}: {
  conexion: DriveConexionDto; puedeProcesar: boolean; puedeGestionar: boolean; puedeVerDetalle: boolean; refresco: number;
  onVerDetalle: (a: ArchivoParaDetalle, boton: RefObject<HTMLElement | null>) => void;
  onAccesoFallido: () => void; onNoDisponible: () => void; onProcesado: () => void; onExclusionCambiada: () => void;
}) {
  // La última miga es la carpeta pedida; con una sola, la raíz (sin `carpetaId`). Se pinta ya con el destino mientras carga.
  const [migas, setMigas] = useState<DriveMigaDto[]>(RAIZ);
  const [q, setQ] = useState('');
  const [qAplicado, setQAplicado] = useState('');
  const [estado, setEstado] = useState<FiltroEstadoPdf>('todos');
  const [desde, setDesde] = useState(0);
  const [nonce, setNonce] = useState(0);
  const [cargaGuardada, setCarga] = useState<Carga>({ fase: 'cargando' });
  const [seleccion, setSeleccion] = useState<Set<string>>(new Set());
  const [procesando, setProcesando] = useState(false);
  const [anuncio, setAnuncio] = useState('');
  const [enfocarId, setEnfocarId] = useState<string | null>(null);
  /** Se llegó a esta carpeta desde las migas (subiendo): si ya no existe, se vuelve a la raíz. */
  const [porMigas, setPorMigas] = useState(false);
  const actualRef = useRef<HTMLSpanElement>(null);
  const busquedaRef = useRef<HTMLInputElement>(null);
  const foco = useRef<Foco | null>(null);
  const motivoAnuncio = useRef<'carpeta' | 'filtro' | null>(null);
  const silencioso = useRef(false);
  const qAplicadoRef = useRef('');
  // Los avisos del padre pueden ser lambdas nuevas en cada render: se leen por ref para que no relancen la carga.
  const avisos = useRef({ onAccesoFallido, onNoDisponible });
  avisos.current = { onAccesoFallido, onNoDisponible };

  const pausada = conexion.estado === 'pausada';
  const carpetaId = migas.length > 1 ? migas[migas.length - 1].id : undefined;
  const nombreActual = migas.length > 1 ? migas[migas.length - 1].nombre : NOMBRE_RAIZ;
  const padre = migas.length > 1 ? migas.length - 2 : null;
  const clave = JSON.stringify([carpetaId ?? '', estado, qAplicado, desde]);
  const carga: Carga = cargaGuardada.fase === 'cargando' || cargaGuardada.clave === clave ? cargaGuardada : { fase: 'cargando' };

  // Búsqueda con espera al teclear; vaciarla aplica al instante.
  useEffect(() => {
    const v = q.trim();
    const t = window.setTimeout(() => {
      if (v === qAplicadoRef.current) return;
      qAplicadoRef.current = v;
      motivoAnuncio.current = 'filtro';
      setQAplicado(v); setDesde(0); setSeleccion(new Set());
    }, v === '' ? 0 : ESPERA_BUSQUEDA_MS);
    return () => window.clearTimeout(t);
  }, [q]);

  useEffect(() => {
    let vivo = true;
    if (!silencioso.current) setCarga({ fase: 'cargando' });
    silencioso.current = false;
    const body: BuscarArchivosDriveBody = { limite: LIMITE, desde };
    if (carpetaId) body.carpetaId = carpetaId;
    if (estado !== 'todos') body.estado = estado;
    if (qAplicado !== '') body.q = qAplicado;
    const claveEfecto = JSON.stringify([carpetaId ?? '', estado, qAplicado, desde]);
    drivesSecretariasApi.buscarArchivos(conexion.id, body)
      .then((r) => {
        if (!vivo) return;
        setCarga({ fase: 'lista', clave: claveEfecto, datos: r });
        setMigas(r.migas.length > 0 ? r.migas : RAIZ);
        const nombre = r.migas.length > 1 ? r.carpeta.nombre : NOMBRE_RAIZ;
        if (motivoAnuncio.current === 'carpeta') setAnuncio(anuncioCarpeta(nombre, r.subcarpetas.length, r.total));
        else if (motivoAnuncio.current === 'filtro') setAnuncio(r.total === 0 ? 'Ningún PDF coincide.' : r.total === 1 ? '1 PDF coincide.' : `${r.total} PDF coinciden.`);
        motivoAnuncio.current = null;
      })
      .catch((e: unknown) => {
        if (!vivo) return;
        motivoAnuncio.current = null;
        if (esLimiteDeUso(e)) { setCarga({ fase: 'error', clave: claveEfecto, tipo: 'limite' }); return; }
        if (esNoDisponible(e)) avisos.current.onNoDisponible();
        if (carpetaId && esSinAcceso(e)) { setCarga({ fase: 'error', clave: claveEfecto, tipo: 'sin_acceso' }); return; }
        // Solo la raíz marca la conexión «Sin acceso»: una subcarpeta caída no impide leer las demás.
        if (!carpetaId && e instanceof ApiError && e.status === 502) avisos.current.onAccesoFallido();
        setCarga({ fase: 'error', clave: claveEfecto, tipo: 'general' });
      });
    return () => { vivo = false; };
  }, [conexion.id, carpetaId, estado, qAplicado, desde, nonce, refresco]);

  const enfocarActual = useCallback(() => {
    const el = actualRef.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: 'nearest' });
  }, []);

  // Llegó la carpeta tras navegar: al subir, el foco vuelve a la tesela de la que se viene.
  const listaVigente = cargaGuardada.fase === 'lista' && cargaGuardada.clave === clave;
  useEffect(() => {
    if (!listaVigente || !foco.current) return;
    const f = foco.current;
    foco.current = null;
    if (f.tipo === 'tesela') setEnfocarId(f.id); else enfocarActual();
  }, [listaVigente, cargaGuardada, enfocarActual]);
  const alResolverFoco = useCallback((ok: boolean) => { setEnfocarId(null); if (!ok) enfocarActual(); }, [enfocarActual]);

  // Si la página quedó fuera del total (p. ej. tras procesar con un filtro puesto), se vuelve a la última que existe.
  const datos = carga.fase === 'lista' ? carga.datos : null;
  useEffect(() => {
    if (datos && datos.archivos.length === 0 && datos.total > 0 && desde > 0) setDesde(Math.max(0, (Math.ceil(datos.total / LIMITE) - 1) * LIMITE));
  }, [datos, desde]);

  const irA = (nuevas: DriveMigaDto[], f: Foco, desdeMigas: boolean) => {
    // El filtro de Estado se conserva (quien caza errores recorre los meses con «Con error» puesto); lo demás se reinicia.
    setMigas(nuevas); setQ(''); setQAplicado(''); qAplicadoRef.current = ''; setDesde(0); setSeleccion(new Set()); setEnfocarId(null);
    foco.current = f; motivoAnuncio.current = 'carpeta'; setPorMigas(desdeMigas);
    if (nuevas.length === migas.length && nuevas[nuevas.length - 1]?.id === migas[migas.length - 1]?.id) setNonce((n) => n + 1);
    requestAnimationFrame(enfocarActual);
  };
  const abrir = (c: DriveCarpetaDto) => irA([...migas, { id: c.id, nombre: c.nombre }], { tipo: 'actual' }, false);
  const subirA = (i: number) => {
    const hija = migas[i + 1];
    irA(migas.slice(0, i + 1), hija ? { tipo: 'tesela', id: hija.id } : { tipo: 'actual' }, true);
  };
  const volver = () => { if (porMigas || padre === null) subirA(0); else subirA(padre); };
  const etiquetaVolver = porMigas || padre === null || padre === 0 ? 'Volver a la carpeta raíz' : `Volver a «${migas[padre].nombre}»`;
  const reintentar = () => setNonce((n) => n + 1);

  const cambiarEstado = (e: FiltroEstadoPdf) => {
    if (e === estado) return;
    motivoAnuncio.current = 'filtro';
    setEstado(e); setDesde(0); setSeleccion(new Set());
  };
  const quitarFiltros = () => {
    motivoAnuncio.current = 'filtro';
    setQ(''); setQAplicado(''); qAplicadoRef.current = ''; setEstado('todos'); setDesde(0); setSeleccion(new Set());
    requestAnimationFrame(() => busquedaRef.current?.focus());
  };
  const cambiarPagina = (d: number) => { setDesde(d); setSeleccion(new Set()); };

  const alCambiarExclusion = (r: RespuestaExclusionCarpetaDrive, mensaje: string) => {
    setCarga((c) => (c.fase === 'lista' && c.datos.carpeta.id === r.carpetaId
      ? { ...c, datos: { ...c.datos, carpeta: { ...c.datos.carpeta, excluida: r.excluida, excluidaPorAncestro: r.excluidaPorAncestro } } }
      : c));
    setAnuncio(mensaje);
    onExclusionCambiada();
    // Al volver a incluirla, lo que ya estaba pasa a «Visto»: se relee la lista sin esqueleto.
    if (!r.excluida) { silencioso.current = true; setNonce((n) => n + 1); }
  };

  const archivos = datos?.archivos ?? [];
  const nuevos = archivos.filter((a) => estadoVistaArchivo(a) === 'nuevo');
  const hayChecks = seleccion.size > 0;
  const enSubcarpeta = datos ? datos.carpeta.profundidad > 0 : migas.length > 1;

  const procesar = async (ids: string[]) => {
    if (ids.length === 0 || procesando || !datos) return;
    const destino = datos.carpeta.profundidad > 0 ? `«${datos.carpeta.nombre}»` : 'la carpeta raíz';
    const carpeta = datos.carpeta.profundidad > 0 ? { carpetaId: datos.carpeta.id } : {};
    setProcesando(true);
    let bien = 0; let intentados = 0; let cortado = false;
    for (const fileId of ids) {
      intentados += 1;
      try {
        const r = await drivesSecretariasApi.procesar(conexion.id, { fileId, ...carpeta });
        if (r.estado === 'completado') bien += 1;
      } catch (e) {
        if (esLimiteDeUso(e)) { cortado = true; break; }
        if (esNoDisponible(e)) { onNoDisponible(); cortado = true; break; }
        if (e instanceof ApiError && e.status === 502 && datos.carpeta.profundidad === 0) onAccesoFallido();
      }
    }
    setProcesando(false); setSeleccion(new Set()); silencioso.current = true; setNonce((n) => n + 1); onProcesado();
    if (cortado && bien === 0) toastError('Vas muy rápido o el servicio no está disponible. Espera un momento e inténtalo de nuevo.');
    else if (bien === 0) toastError('No se pudo procesar. Revisa el historial e inténtalo de nuevo.');
    else toastOk(`Se procesaron ${bien} de ${cortado ? ids.length : intentados} PDF de ${destino}.`);
  };

  let ayuda: string | null = null;
  if (pausada) ayuda = 'La conexión está pausada: no se procesa nada hasta que la reactives.';
  else if (datos && hayChecks) ayuda = 'Procesa los PDF que marcaste.';
  else if (datos && nuevos.length === 0) ayuda = 'No hay PDF nuevos por procesar.';
  else if (datos) ayuda = 'Procesa los nuevos de esta página. No entra en las subcarpetas.';

  const filtrosActivos = qAplicado !== '' || estado !== 'todos';
  // Sin ningún PDF en la carpeta no hay nada que filtrar (salvo que un filtro puesto sea la causa).
  const sinAcceso = carga.fase === 'error' && carga.tipo === 'sin_acceso';
  const filtrosVisibles = !sinAcceso && !(datos && !filtrosActivos && q === '' && datos.total === 0);
  const volverBoton = enSubcarpeta ? <GradientButton variant="ghost" onClick={volver}>{etiquetaVolver}</GradientButton> : undefined;

  return (
    <div className="space-y-4" data-testid="panel-archivos" aria-busy={carga.fase === 'cargando' || undefined}>
      <p role="status" aria-live="polite" className="sr-only">{anuncio}</p>
      <BarraCarpeta ref={actualRef} tramos={migas.map((m, i) => ({ id: m.id, nombre: i === 0 ? NOMBRE_RAIZ : m.nombre }))}
        onPaso={subirA} navegacionBloqueada={procesando}
        acciones={{
          puedeProcesar, procesando, ayuda, onActualizar: reintentar,
          etiquetaPrimaria: hayChecks ? `Procesar seleccionados (${seleccion.size})` : nuevos.length > 0 ? `Procesar nuevos (${nuevos.length})` : 'Procesar nuevos',
          primariaDeshabilitada: pausada || !datos || (!hayChecks && nuevos.length === 0),
          actualizarDeshabilitado: procesando || carga.fase === 'cargando',
          onProcesar: () => void procesar(hayChecks ? [...seleccion] : nuevos.map((a) => a.fileId)),
        }}
        filtros={{ visibles: filtrosVisibles, q, onQ: setQ, estado, onEstado: cambiarEstado, conteos: datos?.conteos ?? null, busquedaRef }} />

      {carga.fase === 'cargando' && <CargandoCarpeta nombre={nombreActual} />}
      {carga.fase === 'error' && carga.tipo === 'limite' && <LimiteCarpeta onReintentar={reintentar} />}
      {carga.fase === 'error' && carga.tipo === 'sin_acceso' && (
        <SinAccesoCarpeta nombre={nombreActual} proveedor={ETIQUETA_PROVEEDOR[conexion.proveedor]} volverA={etiquetaVolver} onVolver={volver} onReintentar={reintentar} />
      )}
      {carga.fase === 'error' && carga.tipo === 'general' && (
        <PanelError titulo={migas.length > 1 ? `No se pudo leer «${nombreActual}».` : 'No se pudo leer la carpeta.'} onReintentar={reintentar} />
      )}

      {datos && (
        <>
          {datos.truncado && (
            <InlineAlert tono="info" vivo={false} titulo="Esta carpeta tiene demasiados elementos y solo se muestra una parte.">
              <p className="m-0">Pide a la secretaría que reparta los PDF en subcarpetas (por ejemplo, una por mes).</p>
            </InlineAlert>
          )}
          <FranjaCarpeta conexionId={conexion.id} pausada={pausada} automaticoEncendido={conexion.automatico} carpeta={datos.carpeta}
            nombre={nombreActual} nombreAncestro={datos.carpeta.excluidaPorAncestro && datos.migas.length > 1 ? datos.migas[1].nombre : null}
            puedeGestionar={puedeGestionar} onCambiada={alCambiarExclusion} onNoDisponible={onNoDisponible} />
          <BloqueSubcarpetas subcarpetas={datos.subcarpetas} profundidadActual={datos.carpeta.profundidad} deshabilitado={procesando}
            enfocarId={enfocarId} onAbrir={abrir} onFocoResuelto={alResolverFoco} />
          {archivos.length > 0 ? (
            <TablaPdfCarpeta nombreCarpeta={nombreActual} archivos={archivos} total={datos.total} limite={LIMITE} desde={desde} seleccion={seleccion}
              puedeProcesar={puedeProcesar} puedeVerDetalle={puedeVerDetalle} bloqueada={procesando}
              onAlternar={(id) => setSeleccion((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; })}
              onSeleccionarTodos={(todos) => setSeleccion(todos ? new Set(archivos.map((a) => a.fileId)) : new Set())}
              onPagina={cambiarPagina} onVerDetalle={onVerDetalle} />
          ) : datos.total > 0 ? null : filtrosActivos ? (
            <SinResultadosCarpeta texto={textoSinResultados(qAplicado, estado)} onQuitar={quitarFiltros} />
          ) : datos.subcarpetas.length > 0 ? (
            <p className="m-0 text-sm" style={secundario}>No hay PDF sueltos aquí. Entra en una subcarpeta para ver sus PDF.</p>
          ) : (
            <VacioCarpeta accion={volverBoton} />
          )}
        </>
      )}
    </div>
  );
}
