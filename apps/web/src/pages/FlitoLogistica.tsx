// FLITO Logística — consola de Operaciones, del proveedor de logística y de la compañía (HU #14353). Desde la Épica
// #15021 (bloque 5; spec `docs/ux/logistica-consola-etapas-avisos-15021.md`, delta §9.2) es el CASCARÓN de la consola
// por etapas: la cabecera con el menú «Configuración», la tira de etapas (Hoy · En camino · En FLIT · Entregas ·
// Historial · Cuenta) y las rutas de etapas y sub-vistas. Las etapas viven en la URL (`/flito/logistica/<etapa>`), así el botón
// «atrás», los avisos y la recarga llevan a la etapa correcta. Ninguna ruta lleva datos (regla 14).
//
// El estado y los manejadores de antes (trámites, actas, facetas, detalle y modales) se MUDARON a
// `components/flito/logistica/etapas/useConsolaLogistica.ts`; la visibilidad de cada etapa, a `etapasLogistica.ts`, con
// las mismas condiciones por función. Cada etapa carga lo suyo al entrar. Una etapa que responde 403 sale de la tira y
// deja el aviso de página (regla 2); una ruta desconocida o no visible va a la primera etapa visible, con el mismo aviso.
// La búsqueda del «Historial» vive aquí (`useHistorialPlaca`): sigue al cambiar de etapa y se pierde al recargar.
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import type { EtapaLogistica } from '@operaciones/shared-types';
import { useAuth } from '../lib/auth';
import NoAccess from '../components/NoAccess';
import PageHeaderCard from '../components/flit/PageHeaderCard';
import Pestanas from '../components/flit/Pestanas';
import InlineAlert from '../components/flit/InlineAlert';
import ModalDespacharActa from '../components/flito/logistica/ModalDespacharActa';
import ModalAnularViaje from '../components/flito/logistica/ModalAnularViaje';
import ModalTransportadoraEntrego from '../components/flito/logistica/ModalTransportadoraEntrego';
import { ActaDetalleModal, DetalleModal, MotivoModal } from '../components/flito/logistica/ModalesConsola';
// Épica #15021: «Hoy» va en el chunk de Logística (esta página ya es `lazy()` en App.tsx), no en el de /login.
import EtapaHoy from '../components/flito/logistica/hoy/EtapaHoy';
import {
  ETAPAS, etapaDeRuta, etapasVisibles, rutaEtapa, type CapacidadesLogistica,
} from '../components/flito/logistica/etapas/etapasLogistica';
import { useConsolaLogistica, type AvisoAcceso } from '../components/flito/logistica/etapas/useConsolaLogistica';
import EtapaEnCamino from '../components/flito/logistica/etapas/EtapaEnCamino';
// Épica #15021, B3U-b: «En FLIT», autónoma (carga lo suyo y trae su cabecera y sus cuatro estados), en el mismo chunk.
import SeccionEnFlit from '../components/flito/logistica/en-flit/SeccionEnFlit';
import EtapaEntregas from '../components/flito/logistica/etapas/EtapaEntregas';
import LicenciasPendientes from '../components/flito/logistica/etapas/LicenciasPendientes';
import EtapaHistorial from '../components/flito/logistica/historial/EtapaHistorial';
// Épica #15055, B2 + B3 PR 2: «Cuenta» (muro + mes del proveedor), autónoma como «En FLIT».
import EtapaCuenta from '../components/flito/logistica/cuenta/EtapaCuenta';
import { useHistorialPlaca } from '../components/flito/logistica/historial/useHistorialPlaca';
import MenuConfiguracion from '../components/flito/logistica/configuracion/MenuConfiguracion';
import SubvistaConfiguracion from '../components/flito/logistica/configuracion/SubvistaConfiguracion';
import {
  ENTRADAS_CONFIGURACION, entradasVisibles, rutaConfiguracion, type EntradaConfiguracion,
} from '../components/flito/logistica/configuracion/entradasConfiguracion';

/** Lleva a `a` y deja el aviso de la regla 2 (una etapa o una entrada que este rol no ve). */
function SinAcceso({ aviso, a, onAviso }: { aviso: AvisoAcceso; a: string; onAviso: (x: AvisoAcceso) => void }) {
  const { nombre, enBarra } = aviso;
  useEffect(() => { onAviso({ nombre, enBarra }); }, [nombre, enBarra, onAviso]);
  return <Navigate to={a} replace />;
}

/** `/configuracion/:entrada`: la sub-vista, o la primera etapa con el aviso si el rol no ve esa entrada. */
function RutaConfiguracion({ entradas, c, volver, inicio, onAviso, onSinAcceso }: {
  entradas: readonly EntradaConfiguracion[];
  c: CapacidadesLogistica;
  volver: { texto: string; ruta: string } | null;
  inicio: string;
  onAviso: (x: AvisoAcceso) => void;
  onSinAcceso: (id: string) => void;
}) {
  const { entrada } = useParams();
  const e = entradas.find((x) => x.id === entrada);
  if (!e) {
    const nombre = ENTRADAS_CONFIGURACION.find((x) => x.id === entrada)?.nombre ?? null;
    return <SinAcceso aviso={{ nombre, enBarra: false }} a={inicio} onAviso={onAviso} />;
  }
  return <SubvistaConfiguracion entrada={e} c={c} volver={volver} onSinAcceso={onSinAcceso} />;
}

/** El origen de la sub-vista de «Configuración»: viaja en el estado de navegación, nunca en la URL. */
const origenDe = (state: unknown): EtapaLogistica | null => (state as { origen?: EtapaLogistica } | null)?.origen ?? null;

export default function FlitoLogistica() {
  const { funciones } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const consola = useConsolaLogistica();
  const { c, perdidas, perder, avisoAcceso, setAvisoAcceso, ltPend, modales: m } = consola;
  const historial = useHistorialPlaca(useCallback(() => perder('historial'), [perder]));

  // Entradas de «Configuración» cuyo endpoint respondió 403 con la página abierta: salen del menú (como las etapas de
  // la tira) y la ruta lleva a la primera etapa con «Ya no tiene acceso a «X».».
  const [configPerdidas, setConfigPerdidas] = useState<ReadonlySet<string>>(() => new Set());
  const perderEntrada = useCallback((id: string) => setConfigPerdidas((p) => (p.has(id) ? p : new Set(p).add(id))), []);

  const visibles = etapasVisibles(c, perdidas);
  const entradas = entradasVisibles(c).filter((e) => !configPerdidas.has(e.id));
  // Quien solo ve el mes (Financiera): sin «Configuración» (UX §7).
  const soloMes = c.puedeVerMes && !c.puedeVerCuenta && visibles.length === 1 && visibles[0] === 'cuenta';
  const entradasVisiblesMenu = soloMes ? [] : entradas;
  // Con alguna etapa, la primera; si el rol solo tiene «Configuración» (p. ej. solo los motivos), su primera entrada.
  const inicio = visibles[0] ? rutaEtapa(visibles[0]) : entradas[0] ? rutaConfiguracion(entradas[0].id) : null;

  if (funciones === null) {
    return <div role="status" aria-busy="true" aria-label="Cargando Logística…" data-kit="esqueleto" className="kit-esqueleto h-24 rounded-[9px]" />;
  }
  if (!inicio) return <NoAccess page="flito_logistica" />;

  const etapaActual = etapaDeRuta(location.pathname);
  const sinAcceso = (aviso: AvisoAcceso) => <SinAcceso aviso={aviso} a={inicio} onAviso={setAvisoAcceso} />;
  // «Se la quitamos de la barra» solo si estuvo en ella (403 con la página abierta); un enlace a una etapa que este rol
  // nunca vio lleva a la primera visible con el aviso corto (spec §5, regla 2).
  const conEtapa = (e: EtapaLogistica, vista: ReactElement) => (visibles.includes(e) ? vista : sinAcceso({ nombre: ETAPAS[e].etiqueta, enBarra: perdidas.has(e) }));

  // «Volver a {etapa de origen}»; si se entró directo, la primera etapa visible.
  const origen = origenDe(location.state);
  const vuelta = origen && visibles.includes(origen) ? origen : visibles[0] ?? null;
  const volver = vuelta ? { texto: `Volver a ${ETAPAS[vuelta].etiqueta}`, ruta: rutaEtapa(vuelta) } : null;
  const licencias = `${rutaEtapa('hoy')}/licencias-pendientes`;
  const actaAbierta = m.actaDetalle;
  const subtitulo = soloMes
    ? 'Lo cobrado a clientes por viajes adicionales de logística.'
    : c.conEnlace
      ? 'Trámites, licencias y actas de su operación: de la recogida en el organismo a la entrega firmada.'
      : 'Trámites entregados y aprobados a la espera de su licencia de tránsito: de la recogida en el organismo a la entrega firmada.';

  return (
    <div className="space-y-4">
      <PageHeaderCard
        title="Logística"
        icono="flito-logistica"
        miga={[]}
        subtitle={subtitulo}
        actions={entradasVisiblesMenu.length > 0 ? (
          <MenuConfiguracion entradas={entradasVisiblesMenu}
            onElegir={(id) => navigate(rutaConfiguracion(id), { state: { origen: etapaActual ?? origen ?? undefined } })} />
        ) : undefined}
      />

      {/* La tira: con una sola etapa visible no se pinta (regla 1). Sin contadores (D-B5-9). */}
      {visibles.length > 1 && (
        <Pestanas etiqueta="Etapas de Logística"
          pestanas={visibles.map((e) => ({ id: e, etiqueta: ETAPAS[e].etiqueta, to: rutaEtapa(e), end: ETAPAS[e].end }))} />
      )}

      {avisoAcceso && (
        <InlineAlert tono="danger" titulo={avisoAcceso.nombre ? `Ya no tiene acceso a «${avisoAcceso.nombre}».` : 'Ya no tiene acceso a esta sección.'}>
          <p className="m-0">
            {avisoAcceso.enBarra ? 'Se la quitamos de la barra. Vuelva a iniciar sesión si cree que es un error.' : 'Vuelva a iniciar sesión si cree que es un error.'}
          </p>
        </InlineAlert>
      )}

      <Routes>
        <Route index element={<Navigate to={inicio} replace />} />
        <Route path="hoy" element={conEtapa('hoy', c.puedeVerRecogida ? (
          <EtapaHoy ltPendientes={c.puedeResolverLt && !ltPend.error ? (ltPend.items?.length ?? 0) : null}
            onVerLtPendientes={() => navigate(licencias)} onSinAcceso={() => perder('hoy')} />
        ) : <Navigate to={licencias} replace />)} />
        <Route path="hoy/licencias-pendientes" element={conEtapa('hoy', c.puedeResolverLt
          ? <LicenciasPendientes ltPend={ltPend} conVolver={c.puedeVerRecogida} />
          : sinAcceso({ nombre: 'Licencias pendientes de trámite', enBarra: false }))} />
        <Route path="en-camino" element={conEtapa('en-camino', <EtapaEnCamino consola={consola} />)} />
        <Route path="en-flit" element={conEtapa('en-flit', <SeccionEnFlit onSinAcceso={() => perder('en-flit')} onCambio={consola.cargar} />)} />
        <Route path="entregas" element={conEtapa('entregas', <EtapaEntregas consola={consola} />)} />
        <Route path="entregas/cerradas" element={conEtapa('entregas', <EtapaEntregas consola={consola} />)} />
        <Route path="historial" element={conEtapa('historial', <EtapaHistorial consola={consola} historial={historial} />)} />
        <Route path="cuenta" element={conEtapa('cuenta', <EtapaCuenta c={c}
          onVerViajes={c.puedeVerViajes ? consola.verDetalle : undefined}
          onSinAccesoCuenta={() => perder('cuenta')} />)} />
        <Route path="cuenta/mes" element={conEtapa('cuenta', <EtapaCuenta c={c}
          onVerViajes={c.puedeVerViajes ? consola.verDetalle : undefined}
          onSinAccesoCuenta={() => perder('cuenta')} />)} />
        <Route path="configuracion/:entrada"
          element={<RutaConfiguracion entradas={entradas} c={c} volver={volver} inicio={inicio} onAviso={setAvisoAcceso}
            onSinAcceso={perderEntrada} />} />
        <Route path="*" element={sinAcceso({ nombre: null, enBarra: false })} />
      </Routes>

      {m.detalle && <DetalleModal doc={m.detalle} onClose={() => m.setDetalle(null)} />}
      {actaAbierta && (
        <ActaDetalleModal detalle={actaAbierta} onClose={() => m.setActaDetalle(null)}
          onPdf={c.puedePdf ? () => consola.descargarPdf(actaAbierta.acta.id) : undefined} />
      )}
      {m.motivoModal && (
        <MotivoModal tipo={m.motivoModal.tipo} busy={m.busy} error={m.errorMotivo} onClose={() => m.setMotivoModal(null)}
          onConfirmar={(motivo) => void m.confirmarMotivo(motivo)} />
      )}
      {m.transportadoraActa && (
        <ModalTransportadoraEntrego
          acta={m.transportadoraActa}
          onCerrar={() => m.setTransportadoraActa(null)}
          onConfirmada={() => { m.setTransportadoraActa(null); consola.cargar(); }}
          onListaVieja={consola.cargar}
        />
      )}
      {m.anularActa?.trasladoId && (
        <ModalAnularViaje
          programacion={{
            trasladoId: m.anularActa.trasladoId, companiaNombre: m.anularActa.companiaNombre ?? 'Sin compañía',
            mensajeroNombre: m.anularActa.mensajeroNombre, documentos: m.anularActa.documentos,
          }}
          onClose={() => m.setAnularActa(null)}
          onTermino={(r) => { m.setAnularActa(null); if (r.anulado || r.recargar || r.sinPermiso) consola.cargar(); }}
        />
      )}
      {m.despacharActa && (
        <ModalDespacharActa
          acta={m.despacharActa}
          onClose={() => m.setDespacharActa(null)}
          onDespachado={() => { m.setDespacharActa(null); consola.refrescarTodo(); }}
          onListaVieja={consola.cargar}
        />
      )}
    </div>
  );
}
