// FLITO Logística — Mi ruta (mensajero). PWA de campo. Tres tareas:
//  1) PARADAS (Épica #15021, bloque 2): cada OT que Operaciones le manda es una parada. Marca cada documento («La recogí» /
//     «No estaba»), agrega lo que no está en la lista y cierra la parada con la firma de quien entrega. Las subpantallas
//     tienen ruta propia con el id opaco de la OT (`/flito/ruta/parada/:otId`, `…/agregar`, `…/cerrar`, `…/cerrada`): el
//     «atrás» del celular vuelve un paso. La placa nunca va en la URL (viaja en el `state` del router).
//  2) ENTREGAR (HU #14116): sin cambios de forma; solo el copy a usted (P9).
//  3) RECOGER SIN PARADA (HU #14111): «Recoger licencias», plegado al final (P1).
// Todo pasa por la cola sin señal (lib/offlineQueue): con señal va directo; sin señal, lento o con el servidor caído se
// encola con su `Idempotency-Key`. Lo que el servidor rechaza va a «Cambios que no se guardaron» (§4.9).

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation, useMatch, useNavigate, useParams } from 'react-router-dom';
import {
  MENSAJE_LT_NO_ENCONTRADA,
  type CerrarOtCuerpo, type CierreOtDto, type ExtraCuerpo, type ExtraParadaDto, type ExtraResultadoDto, type ItemParadaDto,
  type MarcarItemCuerpo, type RecogerEnFlitDto, type RutaEntrega,
} from '@operaciones/shared-types';
import { cerrarSesionVencida } from '../lib/api';
import { useAuth } from '../lib/auth';
import { obtenerUbicacion } from '../lib/geo';
import { HttpError, descartarConflicto, submitCampo, useConflictosCampo, usePendingQueue } from '../lib/offlineQueue';
import { horaBogota, plural } from '../lib/recogidaHoy';
import { flitBtnDanger, flitBtnPrimary } from '../components/flit/flitPageKit';
import FlitAcordeon from '../components/flit/FlitAcordeon';
import InlineAlert from '../components/flit/InlineAlert';
import PageHeaderCard from '../components/flit/PageHeaderCard';
import { formatoPlaca } from '../components/flit/Placa';
import PanelRecogida from '../components/flito/ruta/PanelRecogida';
import MisRecogidas from '../components/flito/ruta/MisRecogidas';
import PasoEntrega, { DevolverViajeModal } from '../components/flito/ruta/PasoEntrega';
import TarjetaRecogerEnFlit, { CabeceraEntrega } from '../components/flito/ruta/TarjetaRecogerEnFlit';
import { LineaDireccion } from '../components/flito/ruta/DondeEntregar';
import ListaParadas from '../components/flito/ruta/ListaParadas';
import ConflictosRuta from '../components/flito/ruta/ConflictosRuta';
import { LineaAvisos, TarjetaActivarAvisos } from '../components/flito/ruta/ActivarAvisos';
import { useActivarAvisos } from '../components/flito/ruta/useActivarAvisos';
import ParadaOt from '../components/flito/ruta/ParadaOt';
import ExtraParada from '../components/flito/ruta/ExtraParada';
import CierreOt, {
  ParadaCerrada, type DatosCierre, type ErrorCierre, type EstadoParadaCerrada, type LoteMostrado,
} from '../components/flito/ruta/CierreOt';
import { anuncioExtra } from '../components/flito/ruta/ItemParada';
import {
  ESPERA_CIERRE_MS, ESPERA_MARCA_MS, colaDeParadas, contextoDe, esCodigo, esConflictoDeCierre, esConflictoDeMarca, ordenarParadas, paradaVista,
  pathCerrar, pathExtra, pathMarcar, placaLimpia, resumenCierre, tarjetasDeConflictos,
  type DocumentoVista, type Marca, type ParadaVista, type TarjetaConflicto,
} from '../components/flito/ruta/paradas';
import { AvisoSenal, Derecha, EsqueletoParadas, T_PRIMARIO, T_SECUNDARIO, T_TITULO, btnContorno } from '../components/flito/ruta/piezasRuta';
import { useMiRuta, type CargaRuta } from '../components/flito/ruta/useMiRuta';

const BASE = '/flito/ruta';
const urlParada = (otId: string) => `${BASE}/parada/${encodeURIComponent(otId)}`;

/** Lo que viaja en el `state` del router: de dónde se llegó (para que «atrás» no duplique entradas) y la placa del extra. */
interface EstadoNav {
  desde?: 'lista' | 'parada';
  paradaDesdeLista?: boolean;
  placa?: string;
  /** El mensajero confirmó «¿No estaban…?»: el cierre manda `pendientesComoNoEstaba`. */
  confirmo?: boolean;
  cerrada?: EstadoParadaCerrada;
}

const btn = `${flitBtnPrimary} min-h-12 w-full text-base`;

export default function FlitoRuta() {
  const { user, hasFuncion, tipoEnlace } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const nav = (location.state ?? {}) as EstadoNav;
  const enSubpantalla = useMatch(`${BASE}/parada/*`) !== null;
  const avisos = useActivarAvisos(); // Épica #15021, bloque 5 (spec §12): «Activar avisos».
  const puedeConfirmar = hasFuncion('logistica.recogida.confirmar');
  const permisoAjenas = hasFuncion('logistica.actas.operar_ajenas');
  const esProveedor = tipoEnlace === 'proveedor';
  // Doble cerradura (HU #14353, AC4): el proveedor no firma la llegada aunque le asignen la función.
  const puedeFirmarFlit = hasFuncion('logistica.actas.firmar_flit') && !esProveedor;
  const userId = user?.id ?? null;

  const { ruta, carga, guardadaDe, cargar, ponerItem, ponerExtra, quitarParada } = useMiRuta(userId, permisoAjenas);
  const { ops, count, online, flushing, flush, requiereSesion, sincronizadas } = usePendingQueue();
  const conflictos = useConflictosCampo();

  const [paso, setPaso] = useState<RutaEntrega | null>(null);
  const [devolver, setDevolver] = useState<RutaEntrega | null>(null);
  const [vista, setVista] = useState<'ruta' | 'recogidas'>('ruta');
  const [sinParadaAbierto, setSinParadaAbierto] = useState(false);
  const [foco, setFoco] = useState<{ extra: string | null; agregar: boolean } | null>(null);
  /** 409 `VERSION_OT` con señal al marcar: la parada lo dice en una frase hasta la siguiente marca o hasta salir de ella. */
  const [avisoParada, setAvisoParada] = useState<{ otId: string; texto: string } | null>(null);
  const [anuncio, setAnuncio] = useState('');
  const tituloParadas = useRef<HTMLHeadingElement>(null);
  const tarjetasRef = useRef(new Map<string, HTMLButtonElement>());
  const volverAFoco = useRef<string | null>(null);

  // Una sola región `aria-live`: se vacía antes de cada anuncio para que dos iguales seguidos también se lean.
  const anunciar = useCallback((texto: string) => {
    setAnuncio('');
    window.setTimeout(() => setAnuncio(texto), 50);
  }, []);

  // Sin `firmar_flit` el viaje a FLIT no se lista, salvo al mensajero de proveedor: lo lleva él y lo ve sin firma (H1).
  // Desde B4-UI nadie lo firma en Mi ruta: espera la confirmación de FLIT (UX de B3U §10.2).
  const entregasVisibles = (ruta?.entregas ?? []).filter((e) => e.destino !== 'flit' || puedeFirmarFlit || esProveedor);
  const recogerEnFlit = ruta?.recogerEnFlit ?? [];
  const cola = useMemo(() => colaDeParadas(ops), [ops]);
  const paradas = useMemo(() => (ruta ? ordenarParadas(ruta.paradas.map((p) => paradaVista(p, cola))) : null), [ruta, cola]);
  const tarjetas = useMemo(() => tarjetasDeConflictos(conflictos), [conflictos]);
  const abiertas = useMemo(() => new Set((paradas ?? []).filter((p) => !p.cierreSinEnviar).map((p) => p.dto.otId)), [paradas]);
  // S9: quien opera ajenas ve el mensajero de cada parada.
  const conMensajero = permisoAjenas || (ruta?.paradas.some((p) => p.mensajero.id !== userId) ?? false);

  // ── Carga (S14): al entrar, al recuperar la señal, al volver a la app y tras cada envío de la cola ──────────────
  useEffect(() => { void cargar(); }, [cargar]);
  const estabaEnLinea = useRef(online);
  useEffect(() => {
    if (online && !estabaEnLinea.current) void cargar();
    estabaEnLinea.current = online;
  }, [online, cargar]);
  useEffect(() => {
    const alVolver = () => { if (document.visibilityState === 'visible') void cargar(); };
    document.addEventListener('visibilitychange', alVolver);
    return () => document.removeEventListener('visibilitychange', alVolver);
  }, [cargar]);
  const sincronizadasAntes = useRef(sincronizadas);
  useEffect(() => {
    if (sincronizadas === sincronizadasAntes.current) return;
    sincronizadasAntes.current = sincronizadas;
    void cargar();
  }, [sincronizadas, cargar]);
  // Al abrir con cambios en cola y con señal, se envían sin esperar a otro evento.
  useEffect(() => { if (navigator.onLine) flush().catch(() => { /* se reintenta luego */ }); }, [flush]);

  // Una parada que llega con la recarga se anuncia (S14). La primera carga no anuncia nada.
  const conocidas = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!ruta) return;
    const previas = conocidas.current;
    conocidas.current = new Set(ruta.paradas.map((p) => p.otId));
    if (!previas) return;
    const nuevas = ruta.paradas.filter((p) => !previas.has(p.otId));
    if (nuevas.length === 1) anunciar(`Tiene una parada nueva: ${nuevas[0].organismo.nombre}.`);
    else if (nuevas.length > 1) anunciar(`Tiene ${nuevas.length} paradas nuevas.`);
  }, [ruta, anunciar]);

  // §10: al volver a Mi ruta desde una parada, el foco va a su tarjeta; si ya no está, a «Para recoger».
  useEffect(() => {
    if (enSubpantalla || volverAFoco.current === null) return;
    const otId = volverAFoco.current;
    volverAFoco.current = null;
    (tarjetasRef.current.get(otId) ?? tituloParadas.current)?.focus();
  }, [enSubpantalla]);
  const refTarjeta = useCallback((otId: string) => (el: HTMLButtonElement | null) => {
    if (el) tarjetasRef.current.set(otId, el); else tarjetasRef.current.delete(otId);
  }, []);

  // ── Navegación: «atrás» de la app y del celular hacen lo mismo, sin duplicar entradas en el historial ────────────
  const irAParada = (otId: string) => {
    volverAFoco.current = otId;
    setFoco(null);
    setAvisoParada(null);
    navigate(urlParada(otId), { state: { desde: 'lista' } satisfies EstadoNav });
  };
  const irALista = () => {
    setFoco(null);
    setAvisoParada(null);
    if (nav.desde === 'lista') navigate(-1); else navigate(BASE, { replace: true });
  };
  /** Desde «Agregar», «Cerrar» o «Parada cerrada» directo a Mi ruta. */
  const irAListaDesdeHijo = () => {
    setFoco(null);
    if (nav.desde === 'parada' && nav.paradaDesdeLista) navigate(-2); else navigate(BASE, { replace: true });
  };
  const volverAParada = (otId: string) => {
    if (nav.desde === 'parada') navigate(-1);
    else navigate(urlParada(otId), { replace: true, state: (nav.paradaDesdeLista ? { desde: 'lista' } : {}) satisfies EstadoNav });
  };
  const hijo = (p: ParadaVista, destino: 'agregar' | 'cerrar', extra: EstadoNav) => {
    setFoco(null);
    setAvisoParada(null);
    navigate(`${urlParada(p.dto.otId)}/${destino}`, { state: { desde: 'parada', paradaDesdeLista: nav.desde === 'lista', ...extra } satisfies EstadoNav });
  };

  // ── Marcar (G1): optimista; más de 10 s o sin señal → cola con «Sin enviar» ───────────────────────────────────
  const marcar = async (p: ParadaVista, item: DocumentoVista, m: Marca) => {
    const original: ItemParadaDto = p.dto.documentos.find((d) => d.itemId === item.itemId) ?? item;
    const placa = formatoPlaca(item.placa);
    setAvisoParada(null);
    ponerItem(p.dto.otId, { ...original, estado: m });
    anunciar(m === 'recogido' ? `${placa}: recogida.` : `${placa}: no estaba. Vuelve a pendientes.`);
    try {
      // Si la parada tiene algo en cola, la marca va detrás (B1): queda «Sin enviar» hasta que salga en orden.
      const r = await submitCampo(pathMarcar(item.itemId), { resultado: m } satisfies MarcarItemCuerpo, 'Marca',
        contextoDe(p.dto, { accion: 'marcar', itemId: item.itemId, placa: item.placa, resultado: m }),
        { timeoutMs: ESPERA_MARCA_MS, encolarSiFallaServidor: true, conflictoSi: esConflictoDeMarca(m) });
      if (!r.queued && r.result) ponerItem(p.dto.otId, r.result as ItemParadaDto);
    } catch (e) {
      // Rechazada: vuelve a como estaba y se recarga. Si quedó en «Cambios que no se guardaron», la tarjeta lo explica.
      ponerItem(p.dto.otId, original);
      // 409 `VERSION_OT`: la licencia cambió de parada dos veces mientras se marcaba. No es tarjeta: aviso de una frase.
      if (e instanceof HttpError && esCodigo(e.codigo, 'VERSION_OT')) {
        setAvisoParada({ otId: p.dto.otId, texto: `${placa} cambió de parada mientras la marcaba: revise cómo quedó.` });
      }
      void cargar();
    }
  };

  // ── Agregar un extra (G2) ───────────────────────────────────────────────────────────────────────────────────────
  const enviarExtra = (p: ParadaVista, cuerpo: ExtraCuerpo, placa: string) =>
    submitCampo(pathExtra(p.dto.otId), cuerpo, 'Extra', contextoDe(p.dto, { accion: 'extra', placa }),
      { timeoutMs: ESPERA_MARCA_MS, encolarSiFallaServidor: true, conflictoSi: esConflictoDeCierre });

  /** Con señal pinta la fila en el acto; sin señal queda «Por revisar» desde la cola. Devuelve la clave de la fila. */
  const alAgregar = (p: ParadaVista, placa: string, r: { queued: boolean; result?: unknown; key: string }): string => {
    if (r.queued) {
      anunciar(anuncioExtra(formatoPlaca(placa), 'por_revisar', null));
      return r.key;
    }
    const dto = r.result as ExtraResultadoDto;
    const extra: ExtraParadaDto = {
      resultado: dto.resultado, previo: dto.previo, placa, itemId: dto.item?.itemId ?? null, novedadId: dto.novedadId, creadoEn: new Date().toISOString(),
    };
    ponerExtra(p.dto.otId, extra, dto.item);
    anunciar(anuncioExtra(formatoPlaca(placa), dto.resultado, dto.previo));
    void cargar();
    return extra.itemId ?? extra.novedadId ?? `${placa}-${extra.creadoEn}`;
  };

  const agregarExtra = async (p: ParadaVista, cuerpo: ExtraCuerpo, placa: string): Promise<string | null> => {
    try {
      const clave = alAgregar(p, placa, await enviarExtra(p, cuerpo, placa));
      setFoco({ extra: clave, agregar: false });
      volverAParada(p.dto.otId);
      return null;
    } catch (e) {
      if (!(e instanceof HttpError)) return 'No pudimos agregarla. Revise la placa e inténtelo de nuevo.';
      // La parada ya no es suya o se cerró: la recarga la saca y su tarjeta lo explica en Mi ruta.
      if (esConflictoDeCierre(e.status, e.codigo)) { void cargar(); return null; }
      // 409 `VERSION_OT`: la licencia cambió de parada dos veces mientras se agregaba. Se recarga y se dice en una frase.
      if (esCodigo(e.codigo, 'VERSION_OT')) {
        void cargar();
        return 'Esa licencia cambió de parada mientras la agregaba: revise la parada e inténtelo de nuevo.';
      }
      // 422 `LICENCIA_NO_ENCONTRADA`, también con el vehículo de otro proveedor: el mensaje único no dice si existe (AC6).
      if (esCodigo(e.codigo, 'LICENCIA_NO_ENCONTRADA')) return `${MENSAJE_LT_NO_ENCONTRADA}. Revise la placa y, si la tiene en la mano, avise a Operaciones.`;
      if (e.status === 403) return 'No tiene permiso para agregar documentos. Pídaselo a Operaciones.';
      return 'No pudimos agregarla. Revise la placa e inténtelo de nuevo.';
    }
  };

  /** «Agregarla a la parada» de un documento devuelto (§4.9): un extra nuevo con su placa, que descarta el conflicto. */
  const agregarDesdeConflicto = async (t: TarjetaConflicto) => {
    const p = paradas?.find((x) => x.dto.otId === t.otId && !x.cierreSinEnviar);
    if (!p || !t.placa) throw new Error('La parada ya no está abierta.');
    const placa = placaLimpia(t.placa);
    const r = await enviarExtra(p, { placa }, placa);
    await Promise.all(t.claves.map((k) => descartarConflicto(k)));
    alAgregar(p, placa, r);
  };

  // ── Cerrar (G4) ─────────────────────────────────────────────────────────────────────────────────────────────────
  const cerrar = async (p: ParadaVista, datos: DatosCierre, lotes: LoteMostrado[]): Promise<ErrorCierre | null> => {
    const resumen = resumenCierre(p);
    const geo = await obtenerUbicacion();
    const lat = Number(geo.lat);
    const lng = Number(geo.lng);
    const cuerpo: CerrarOtCuerpo = {
      ...(datos.firmante ? { firmante: datos.firmante } : {}),
      cambiosAFlit: datos.cambiosAFlit,
      pendientesComoNoEstaba: resumen.faltan.length > 0,
      ...(geo.lat && geo.lng && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : {}),
    };
    try {
      // B1: antes sale lo que la parada tiene en cola; si algo sigue sin poder enviarse, el cierre se encola detrás.
      const r = await submitCampo(pathCerrar(p.dto.otId), cuerpo, 'Cierre', contextoDe(p.dto, { accion: 'cerrar' }), {
        timeoutMs: ESPERA_CIERRE_MS, encolarSiFallaServidor: true, avisarLimite: true, conflictoSi: esConflictoDeCierre, enviarColaDeOtAntes: true,
      });
      const cerrada: EstadoParadaCerrada = {
        otId: p.dto.otId, organismo: p.dto.organismo.nombre, recogida: p.dto.recogida.numero,
        recogidos: resumen.recogidos, noEstaban: resumen.noEstaban, lotes,
        servidor: r.queued ? null : (r.result as CierreOtDto),
      };
      // La confirmación reemplaza al cierre en el historial: «atrás» y «Volver a Mi ruta» llevan a Mi ruta.
      navigate(`${urlParada(p.dto.otId)}/cerrada`, { replace: true, state: { ...nav, cerrada } satisfies EstadoNav });
      if (!r.queued) { quitarParada(p.dto.otId); void cargar(); }
      return null;
    } catch (e) {
      if (!(e instanceof HttpError)) return 'otro';
      // 400: la API tiene algo que firmar que la pantalla no veía. El cierre muestra la firma y la ruta se recarga.
      if (esCodigo(e.codigo, 'FIRMA_REQUERIDA')) { void cargar(); return 'firma'; }
      if (esCodigo(e.codigo, 'ITEMS_SIN_MARCAR')) { void cargar(); return 'sin_marcar'; }
      if (esCodigo(e.codigo, 'MOTIVO_LLEGADA_INVALIDO')) { void cargar(); return 'motivo'; }
      if (esConflictoDeCierre(e.status, e.codigo)) { void cargar(); irAListaDesdeHijo(); return null; }
      if (e.status === 403) return 'permiso';
      if (e.status === 429) return 'limite';
      void cargar();
      return 'otro';
    }
  };

  const alListo = () => { setPaso(null); setDevolver(null); void cargar(); };
  const enLista = !enSubpantalla && vista === 'ruta' && !paso;
  const hayParadas = (ruta?.paradas.length ?? 0) > 0;

  return (
    <div className="mx-auto max-w-md space-y-5 p-3 pb-24 [&_input]:text-base [&_select]:text-base [&_textarea]:text-base">
      <PageHeaderCard
        title="Mi ruta"
        icono="flito-ruta"
        miga={[]}
        subtitle={enLista ? 'Recoja los documentos de cada parada y entréguelos firmados.' : undefined}
        actions={puedeConfirmar && enLista ? (
          <button type="button" onClick={() => setVista('recogidas')} className={`${btnContorno} w-full`}>
            Mis recogidas <Derecha size={18} aria-hidden="true" />
          </button>
        ) : undefined}
      />

      {requiereSesion && count > 0 ? (
        <InlineAlert tono="warn" accion={<button type="button" className={btnContorno} onClick={cerrarSesionVencida}>Iniciar sesión</button>}>
          <p className="mx-0 mt-0 text-base">
            Su sesión se cerró. Tiene {plural(count, 'cambio sin enviar', 'cambios sin enviar')}: inicie sesión para {count === 1 ? 'enviarlo' : 'enviarlos'}.
          </p>
        </InlineAlert>
      ) : (
        <AvisoSenal online={online} pendientes={count} enviando={flushing} onEnviar={() => { flush().catch(() => { /* se reintenta luego */ }); }} />
      )}
      {guardadaDe && (
        <InlineAlert tono="info" vivo={false}>
          <p className="mx-0 mt-0 text-base">Es su ruta de las {horaBogota(guardadaDe)}, guardada en el celular. Se actualiza sola al recuperar la señal.</p>
        </InlineAlert>
      )}
      <p className="sr-only" aria-live="polite">{anuncio}</p>

      <Routes>
        <Route index element={null} />
        <Route path="parada/:otId" element={
          <ConParada paradas={paradas} carga={carga}>
            {(p) => (
              <ParadaOt p={p} puedeMarcar={puedeConfirmar} tarjetas={tarjetas.filter((t) => t.otId === p.dto.otId)} abiertas={abiertas}
                focoExtra={foco?.extra ?? null} focoAgregar={foco?.agregar ?? false}
                aviso={avisoParada?.otId === p.dto.otId ? avisoParada.texto : null}
                onVolver={irALista}
                onMarcar={(item, m) => { void marcar(p, item, m); }}
                onAgregar={(placa) => hijo(p, 'agregar', { placa })}
                onCerrar={(confirmo) => hijo(p, 'cerrar', { confirmo })}
                onAbrirParada={(otId) => { if (otId !== p.dto.otId) irAParada(otId); }}
                onAgregarDesdeConflicto={agregarDesdeConflicto} />
            )}
          </ConParada>
        } />
        <Route path="parada/:otId/agregar" element={
          <ConParada paradas={paradas} carga={carga}>
            {(p) => (puedeConfirmar ? (
              <ExtraParada p={p} placaInicial={nav.placa ?? ''} online={online}
                onVolver={() => { setFoco({ extra: null, agregar: true }); volverAParada(p.dto.otId); }}
                onAgregar={(cuerpo, placa) => agregarExtra(p, cuerpo, placa)} />
            ) : <Navigate to={urlParada(p.dto.otId)} replace />)}
          </ConParada>
        } />
        <Route path="parada/:otId/cerrar" element={
          <ConParada paradas={paradas} carga={carga}>
            {(p) => (puedeConfirmar && (nav.confirmo || resumenCierre(p).faltan.length === 0) ? (
              <CierreOt p={p} motivos={ruta?.motivosLlegada ?? []} onVolver={() => volverAParada(p.dto.otId)}
                onCerrar={(datos, lotes) => cerrar(p, datos, lotes)} />
            ) : <Navigate to={urlParada(p.dto.otId)} replace />)}
          </ConParada>
        } />
        <Route path="parada/:otId/cerrada" element={
          nav.cerrada ? <ParadaCerrada estado={nav.cerrada} onVolver={irAListaDesdeHijo} /> : <Navigate to={BASE} replace />
        } />
        <Route path="*" element={<Navigate to={BASE} replace />} />
      </Routes>

      {!enSubpantalla && vista === 'recogidas' && !paso && (
        <MisRecogidas puedeConfirmar={puedeConfirmar} onVolver={() => setVista('ruta')}
          onEscanear={() => { setVista('ruta'); setSinParadaAbierto(true); }} />
      )}
      {!enSubpantalla && paso && <PasoEntrega acta={paso} onAtras={() => setPaso(null)} onListo={alListo} />}

      {/* Mi ruta queda montada (oculta) en las subpantallas: «Recoger sin parada» no pierde lo que lleva escaneado. */}
      <div hidden={!enLista} className="space-y-5">
        {!puedeConfirmar && hayParadas && (
          <InlineAlert tono="warn">
            <p className="mx-0 mt-0 text-base">Puede ver sus paradas, pero no marcarlas ni cerrarlas: le falta el permiso para confirmar recogidas. Pídaselo a Operaciones.</p>
          </InlineAlert>
        )}
        <ConflictosRuta tarjetas={tarjetas} nivel={2} abiertas={abiertas} onAbrir={irAParada} onAgregar={agregarDesdeConflicto}
          onVacio={() => tituloParadas.current?.focus()} />
        {/* Épica #15021, bloque 5 (UX §12 y §20, D-B5-11): la tarjeta justo debajo de los conflictos; la línea discreta, al final. */}
        <TarjetaActivarAvisos avisos={avisos} />

        {carga === 'error' || carga === 'sin_acceso' ? (
          <ErrorRuta carga={carga} onReintentar={() => { void cargar(); }} />
        ) : (
          <>
            <ListaParadas paradas={paradas} cargando={carga === 'cargando'} conMensajero={conMensajero} onAbrir={irAParada}
              refTarjeta={refTarjeta} refTitulo={tituloParadas} />
            <section className="space-y-3" aria-labelledby="entregas-titulo">
              <h2 id="entregas-titulo" className={`mx-0 mt-0 text-xl font-bold ${T_TITULO}`}>
                Entregas{carga === 'ok' && !guardadaDe ? ` · ${entregasVisibles.length + recogerEnFlit.length}` : ''}
              </h2>
              {guardadaDe ? (
                <p className={`card mx-0 mt-0 p-4 text-base ${T_SECUNDARIO}`}>Las entregas se ven con señal.</p>
              ) : (
                <BloqueEntregas
                  cargando={carga === 'cargando'}
                  entregas={entregasVisibles}
                  onEntregar={setPaso}
                  onDevolver={setDevolver}
                  recoger={recogerEnFlit}
                />
              )}
            </section>
          </>
        )}

        <FlitAcordeon titulo="Recoger sin parada" nivel={2} abierto={sinParadaAbierto} onToggle={() => setSinParadaAbierto((a) => !a)}
          descripcion="Solo si le entregan licencias en un organismo donde no tiene parada." mantenerMontado testId="recoger-sin-parada">
          <PanelRecogida puedeConfirmar={puedeConfirmar} onVerRecogidas={() => setVista('recogidas')} />
        </FlitAcordeon>

        <LineaAvisos avisos={avisos} />
      </div>

      {devolver && (
        <DevolverViajeModal
          nombre={devolver.companiaNombre}
          actaId={devolver.actaId}
          trasladoId={esProveedor && devolver.destino === 'flit' ? devolver.trasladoId : undefined}
          onClose={() => setDevolver(null)}
          onListo={alListo}
        />
      )}
    </div>
  );
}

/** Subpantalla de una parada: espera la carga; si la parada ya no está o se cerró sin señal, lleva a Mi ruta (§2, §6). */
function ConParada({ paradas, carga, children }: { paradas: ParadaVista[] | null; carga: CargaRuta; children: (p: ParadaVista) => ReactNode }) {
  const { otId } = useParams();
  if (carga === 'cargando' || (carga === 'ok' && !paradas)) return <EsqueletoParadas />;
  const p = paradas?.find((x) => x.dto.otId === otId);
  if (!p || p.cierreSinEnviar) return <Navigate to={BASE} replace />;
  return <>{children(p)}</>;
}

/** §6: el error de carga es de toda la página (paradas y entregas salen del mismo `GET /mi-ruta`). */
function ErrorRuta({ carga, onReintentar }: { carga: Extract<CargaRuta, 'error' | 'sin_acceso'>; onReintentar: () => void }) {
  return (
    <div role="alert" className="card space-y-3 p-4">
      {carga === 'sin_acceso' ? (
        <p className={`mx-0 mt-0 text-base ${T_PRIMARIO}`}>Su usuario ya no tiene acceso a Mi ruta. Pídale a Operaciones de FLITO que lo revise.</p>
      ) : (
        <>
          <p className="mx-0 mt-0 text-base font-semibold text-[color:var(--kit-rojo-texto)]">No pudimos cargar su ruta.</p>
          <p className={`mx-0 mt-0 text-base ${T_PRIMARIO}`}>Revise la señal e inténtelo de nuevo. Lo que ya marcó en el celular no se pierde.</p>
          <button type="button" className={btnContorno} onClick={onReintentar}>Reintentar</button>
        </>
      )}
    </div>
  );
}

/** El error de carga ya no es de este bloque: es el de la página (§6). */
function BloqueEntregas({ cargando, entregas, onEntregar, onDevolver, recoger }: {
  cargando: boolean;
  entregas: RutaEntrega[];
  onEntregar: (a: RutaEntrega) => void;
  onDevolver: (a: RutaEntrega) => void;
  /** «Recoger en FLIT y entregar» (N2): van después de lo que el mensajero ya lleva. */
  recoger: RecogerEnFlitDto[];
}) {
  if (cargando) {
    // Solo visual: la carga la anuncia la región de «Para recoger» (una sola, §6).
    return (
      <div aria-hidden="true" data-kit="esqueleto" className="card p-4">
        <div className="kit-esqueleto h-4 w-1/2" />
        <div className="kit-esqueleto mt-3 h-3 w-3/4" />
        <div className="kit-esqueleto mt-2 h-3 w-1/3" />
        <div className="mt-4 flex gap-2">
          <div className="kit-esqueleto h-12 flex-1 !rounded-full" />
          <div className="kit-esqueleto h-12 w-28 !rounded-full" />
        </div>
      </div>
    );
  }
  if (entregas.length === 0 && recoger.length === 0) {
    return (
      <p className="text-base" style={{ color: 'var(--color-text-secondary)' }}>
        No tiene viajes para entregar. Cuando le despachen un viaje o le programen una entrega desde FLIT, aparece aquí.
      </p>
    );
  }
  return (
    <ul className="space-y-3">
      {entregas.map((acta) => (
        <li key={acta.actaId}>
          {acta.destino === 'flit'
            ? <TarjetaViajeAFlit acta={acta} onDevolver={() => onDevolver(acta)} />
            : <TarjetaEntrega acta={acta} onEntregar={() => onEntregar(acta)} onDevolver={() => onDevolver(acta)} />}
        </li>
      ))}
      {recoger.map((r) => (
        <li key={`recoger-${r.trasladoId}`}><TarjetaRecogerEnFlit recoger={r} /></li>
      ))}
    </ul>
  );
}

function BotonDevolver({ onClick }: { onClick: () => void }) {
  return (
    <button type="button"
      className={`${flitBtnDanger} min-h-12`}
      onClick={onClick}>
      Devolver el viaje
    </button>
  );
}

/**
 * El viaje a FLIT va sin firma (UX de B3U §10.2): la recepción de FLIT confirma la llegada en «En camino». Sin primaria.
 * H1 de HU #14353 sigue igual: el mensajero de proveedor tampoco firma.
 */
function TarjetaViajeAFlit({ acta, onDevolver }: { acta: RutaEntrega; onDevolver: () => void }) {
  return (
    <article className="card p-4" aria-label={`${acta.companiaNombre ?? 'Empresa'}, a FLIT, esperando confirmación`}>
      <CabeceraEntrega compania={acta.companiaNombre} etiqueta="A FLIT" documentos={acta.documentos} />
      <p className={`mx-0 mb-0 mt-3 text-base font-semibold ${T_PRIMARIO}`}>Esperando confirmación de FLIT</p>
      <p className={`m-0 text-base ${T_SECUNDARIO}`}>Entréguelas en la recepción de FLIT. Allí confirman que llegaron: usted no tiene que firmar nada.</p>
      <div className="mt-3 flex justify-end"><BotonDevolver onClick={onDevolver} /></div>
    </article>
  );
}

/** Entrega a cliente: «Desde FLIT» si el tramo sale de FLIT (N2), y la línea de dirección o «Sin dirección…». */
function TarjetaEntrega({ acta, onEntregar, onDevolver }: {
  acta: RutaEntrega;
  onEntregar: () => void;
  onDevolver: () => void;
}) {
  return (
    <article className="card p-4" aria-label={`${acta.companiaNombre ?? 'Empresa'}, para entregar`}>
      <CabeceraEntrega compania={acta.companiaNombre} etiqueta={acta.origen === 'flit' ? 'Desde FLIT' : null} documentos={acta.documentos} />
      <LineaDireccion direccion={acta.direccionEntrega} municipio={acta.direccionMunicipio} />
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={`${btn} flex-1`} onClick={onEntregar}>Entregar</button>
        <BotonDevolver onClick={onDevolver} />
      </div>
    </article>
  );
}
