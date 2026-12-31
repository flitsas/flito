import { BrowserRouter, Routes, Route, Navigate, useSearchParams } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { AuthProvider, useAuth } from './lib/auth';
import { ThemeProvider } from './lib/theme';
import { hasPage, rutaInicio, PageSlug } from './lib/permissions';
import PageContentSkeleton from './components/flit/PageContentSkeleton';
import Login from './pages/Login';
import { lazy, Suspense } from 'react';

// FIONA F1 (perf/login-lazy-routes): páginas post-login en code-split. Antes eran
// imports estáticos → viajaban en el chunk `index` cargado en /login (entrada no
// autenticada). Solo `Login` queda eager; el resto se carga tras autenticar.
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Vehicles = lazy(() => import('./pages/Vehicles'));
const Soat = lazy(() => import('./pages/Soat'));
const FlitoTramites = lazy(() => import('./pages/FlitoTramites'));
const FlitoTablero = lazy(() => import('./pages/FlitoTablero'));
const FlitoBitacora = lazy(() => import('./pages/FlitoBitacora'));
const FlitoLotesEntrega = lazy(() => import('./pages/FlitoLotesEntrega'));
const FlitoLogistica = lazy(() => import('./pages/FlitoLogistica'));
const FlitoRuta = lazy(() => import('./pages/FlitoRuta'));
const FlitoBolsas = lazy(() => import('./pages/FlitoBolsas'));
const FlitoTarifas = lazy(() => import('./pages/FlitoTarifas'));
const FlitoEnvios = lazy(() => import('./pages/FlitoEnvios'));
const FlitoSoporte = lazy(() => import('./pages/FlitoSoporte'));
const FlitoSoporteTicket = lazy(() => import('./pages/FlitoSoporteTicket'));
const FlitoEnviosConfig = lazy(() => import('./pages/FlitoEnviosConfig'));
// Épica #14911 (ADR-0061): ficha «Cliente 360» de Operaciones (selector + ficha; en la URL solo el id del cliente).
const FlitoClientes360 = lazy(() => import('./pages/FlitoClientes360'));
// Épica #14911 (PR b): informes a clientes (lista, nuevo, detalle con la previa del PDF) y modelos de informe.
const FlitoInformes = lazy(() => import('./pages/FlitoInformes'));
const NuevoInforme = lazy(() => import('./pages/informes/NuevoInforme'));
const DetalleInforme = lazy(() => import('./pages/informes/DetalleInforme'));
const FlitoInformesModelos = lazy(() => import('./pages/FlitoInformesModelos'));
const FlitoServiciosAdicionales = lazy(() => import('./pages/FlitoServiciosAdicionales'));
const FlitoConciliacion = lazy(() => import('./pages/FlitoConciliacion'));
const FlitoConciliacionBoleta = lazy(() => import('./pages/FlitoConciliacionBoleta'));
const FlitoComparendos = lazy(() => import('./pages/FlitoComparendos'));
const SiigoParametrizacion = lazy(() => import('./pages/SiigoParametrizacion'));
const SiigoOperacion = lazy(() => import('./pages/SiigoOperacion'));
const SiigoCredenciales = lazy(() => import('./pages/SiigoCredenciales'));
const FinanzasReporteCostos = lazy(() => import('./pages/FinanzasReporteCostos'));
const FinanzasGastosDiarios = lazy(() => import('./pages/FinanzasGastosDiarios'));
// Torre de Control (Épica #14590): cinco páginas + Umbrales (Administración). La ficha de placa es un Drawer, sin ruta.
const Torre360 = lazy(() => import('./pages/torre/Torre360'));
const TorreComercial = lazy(() => import('./pages/torre/TorreComercial'));
const TorreOperativa = lazy(() => import('./pages/torre/TorreOperativa'));
const TorreProductos = lazy(() => import('./pages/torre/TorreProductos'));
const TorreLogistica = lazy(() => import('./pages/torre/TorreLogistica'));
const TorreFinanciera = lazy(() => import('./pages/torre/TorreFinanciera'));
const TorreExplorador = lazy(() => import('./pages/torre/TorreExplorador'));
const TorreUmbrales = lazy(() => import('./pages/torre/TorreUmbrales'));
const TorreDetalle = lazy(() => import('./pages/torre/TorreDetalle'));
const FlitoRevisiones = lazy(() => import('./pages/FlitoRevisiones'));
const FlitoSoat = lazy(() => import('./pages/FlitoSoat'));
const FlitoSoatSolicitud = lazy(() => import('./pages/FlitoSoatSolicitud'));
const FlitoImpuestosShell = lazy(() => import('./pages/FlitoImpuestosShell'));
const FlitoComprobantes = lazy(() => import('./pages/FlitoComprobantes'));
const FlitoComprobantesOutlook = lazy(() => import('./pages/FlitoComprobantesOutlook'));
const FlitoDrivesSecretarias = lazy(() => import('./pages/FlitoDrivesSecretarias'));
const FlitoDerechos = lazy(() => import('./pages/FlitoDerechos'));
const Users = lazy(() => import('./pages/Users'));
const Perfil = lazy(() => import('./pages/Perfil'));
const RolesPermisos = lazy(() => import('./pages/RolesPermisos'));
const Clients = lazy(() => import('./pages/Clients'));
const TaxReader = lazy(() => import('./pages/TaxReader'));
const TramiteDigital = lazy(() => import('./pages/TramiteDigital'));
const TramiteTraspaso = lazy(() => import('./pages/TramiteTraspaso'));

const TransitoBandeja = lazy(() => import('./pages/TransitoBandeja'));
const TransitoOrganismos = lazy(() => import('./pages/TransitoOrganismos'));
const TransitoTraspasoExpediente = lazy(() => import('./pages/TransitoTraspasoExpediente'));
const DriveViewer = lazy(() => import('./pages/DriveViewer'));
const Laft = lazy(() => import('./pages/Laft'));
const LaftUnusual = lazy(() => import('./pages/LaftUnusual'));
const LaftTrainings = lazy(() => import('./pages/LaftTrainings'));
const LaftManual = lazy(() => import('./pages/LaftManual'));
const LaftOfficer = lazy(() => import('./pages/LaftOfficer'));
const LaftAuditPlan = lazy(() => import('./pages/LaftAuditPlan'));
const LaftDashboard = lazy(() => import('./pages/LaftDashboard'));
const Privacy = lazy(() => import('./pages/Privacy'));
const Fleet = lazy(() => import('./pages/Fleet'));
const FleetVehicleDetail = lazy(() => import('./pages/FleetVehicleDetail'));
const Maintenance = lazy(() => import('./pages/Maintenance'));
const Parts = lazy(() => import('./pages/Parts'));
const Routines = lazy(() => import('./pages/Routines'));
const Schedule = lazy(() => import('./pages/Schedule'));
const WorkOrders = lazy(() => import('./pages/WorkOrders'));
const WorkOrderDetail = lazy(() => import('./pages/WorkOrderDetail'));
const MaintenanceIndicators = lazy(() => import('./pages/MaintenanceIndicators'));
const Drivers = lazy(() => import('./pages/Drivers'));
const DriverDetail = lazy(() => import('./pages/DriverDetail'));
const SafetyTrainings = lazy(() => import('./pages/SafetyTrainings'));
const RoadIncidents = lazy(() => import('./pages/RoadIncidents'));
const PesvDashboard = lazy(() => import('./pages/PesvDashboard'));
const Checklists = lazy(() => import('./pages/Checklists'));
const ChecklistRun = lazy(() => import('./pages/ChecklistRun'));
const AlcoholTests = lazy(() => import('./pages/AlcoholTests'));
const Emergency = lazy(() => import('./pages/Emergency'));
const OperationalIndicators = lazy(() => import('./pages/OperationalIndicators'));
const PesvPolicy = lazy(() => import('./pages/PesvPolicy'));
const PesvComite = lazy(() => import('./pages/PesvComite'));
const PesvPlan = lazy(() => import('./pages/PesvPlan'));
const PesvDiagnostico = lazy(() => import('./pages/PesvDiagnostico'));
const PesvDiagnosticoAuditoria = lazy(() => import('./pages/PesvDiagnosticoAuditoria'));
const PesvTablero = lazy(() => import('./pages/PesvTablero'));
const ReportarIncidente = lazy(() => import('./pages/ReportarIncidente'));
const PesvAuditorias = lazy(() => import('./pages/PesvAuditorias'));
const PesvComunicaciones = lazy(() => import('./pages/PesvComunicaciones'));
const PesvContratistas = lazy(() => import('./pages/PesvContratistas'));
const PesvLogPii = lazy(() => import('./pages/PesvLogPii'));
const IaConsumoPage = lazy(() => import('./pages/ia-consumo/IaConsumoPage'));
// Épica #14596, bloque 6 (D7): el detector RUNT y la vigencia SOAT, en Administración.
const ProcesosAutomaticosPage = lazy(() => import('./pages/procesos-automaticos/ProcesosAutomaticosPage'));
const PesvRaci = lazy(() => import('./pages/PesvRaci'));
const PesvNormativa = lazy(() => import('./pages/PesvNormativa'));
const PesvRetencion = lazy(() => import('./pages/PesvRetencion'));
const RoadIncidentsStats = lazy(() => import('./pages/RoadIncidentsStats'));
const JornadasConductor = lazy(() => import('./pages/JornadasConductor'));
const MiJornada = lazy(() => import('./pages/MiJornada'));
const PesvRoutes = lazy(() => import('./pages/PesvRoutes'));
const PesvPernocta = lazy(() => import('./pages/PesvPernocta'));
const RndcDashboard = lazy(() => import('./pages/RndcDashboard'));
const RndcRemesas = lazy(() => import('./pages/RndcRemesas'));
const RndcRemesaForm = lazy(() => import('./pages/RndcRemesaForm'));
const RndcManifiestos = lazy(() => import('./pages/RndcManifiestos'));
const RndcManifiestoWizard = lazy(() => import('./pages/RndcManifiestoWizard'));
const RndcManifiestoDetail = lazy(() => import('./pages/RndcManifiestoDetail'));
const RndcMaestros = lazy(() => import('./pages/RndcMaestros'));
const RndcAdminCredenciales = lazy(() => import('./pages/RndcAdminCredenciales'));
const RumSummary = lazy(() => import('./pages/admin/RumSummary'));
const TramitesMetricas = lazy(() => import('./pages/admin/TramitesMetricas'));
const PublicManifiesto = lazy(() => import('./pages/PublicManifiesto'));
const PublicTramiteVerify = lazy(() => import('./pages/PublicTramiteVerify'));
const PublicTramitePortal = lazy(() => import('./pages/PublicTramitePortal'));
const PublicTorreCliente = lazy(() => import('./pages/PublicTorreCliente'));
const FlitoAyuda = lazy(() => import('./pages/FlitoAyuda'));

// Presupuesto del entry de /login (`check:bundle`): `NoAccess` y el aviso de permisos solo se pintan
// con sesión, y arrastran `flitPageKit`. Van en su chunk; la guarda de ruta los envuelve en Suspense.
const NoAccessPantalla = lazy(() => import('./components/NoAccess'));
// HU #13431: el shell (barra, drawer, ⌘K, topbar) es post-login y desde esta HU rotula el menú con
// `ARBOL_PERMISOS` (~4,6 KB gzip). Estático, ese peso caía en el chunk de /login y rompía
// `check:bundle`; lazy, /login no lo descarga y el resto de la app lo pide al cuajar la sesión.
const Layout = lazy(() => import('./components/Layout'));
const AvisoPermisosNoComprobadosLazy = lazy(() => import('./components/AvisoPermisosNoComprobados'));

function NoAccess(props: { page?: PageSlug; label?: string }) {
  return <Suspense fallback={<PageContentSkeleton />}><NoAccessPantalla {...props} /></Suspense>;
}

function AvisoPermisosNoComprobados() {
  return <Suspense fallback={null}><AvisoPermisosNoComprobadosLazy /></Suspense>;
}

function ProtectedRoute({ children, page }: { children: React.ReactNode; page?: PageSlug }) {
  const { user, loading, permisosError } = useAuth();

  if (loading) return page ? <PageContentSkeleton /> : <div className="flex items-center justify-center h-screen text-text-tertiary">Cargando...</div>;
  if (!user) return <Navigate to="/login" />;
  // HU #12872 (AC7): `user.allowedPages` se refresca en sesión (`useRefrescoPermisos`); al perder la
  // página, esta guarda re-evalúa y pinta «sin acceso» en el sitio, sin redirigir ni toast.
  if (page && !hasPage(user, page)) return <NoAccess page={page} />;

  return (
    <>
      {page && permisosError && <AvisoPermisosNoComprobados />}
      {children}
    </>
  );
}

// Ayuda FLITO: el gate es la intersección con el catálogo, NO hasPage('flito_ayuda').
// ProtectedRoute page="flito_ayuda" dejaría la pantalla solo a admin.
function AyudaFlitoGate({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  // HU #13704 (P9-3a): autenticado sin fichas visibles NO es `NoAccess`: la página pinta
  // «Su usuario aún no tiene módulos con ayuda». El ítem del menú sigue derivado de
  // `puedeVerAyudaFlito` y queda oculto; `/flito/ayuda/:slug` sin permiso sigue en el NoAccess
  // de esa pantalla (lo decide la ficha).
  if (!user) return <NoAccess page="flito_ayuda" />;
  return <>{children}</>;
}

// HU #13431 (AC2): ruta que exige una función del catálogo (no solo la página). Perfil se abre con
// «Ver mis datos», que ya implica su cadena (elemento Perfil → ítem Perfil). Mientras las funciones
// no llegan (`null`) se espera con el esqueleto; si no la tiene, «sin acceso» en el sitio.
function FuncionGate({ children, funcion, page }: { children: React.ReactNode; funcion: string; page: PageSlug }) {
  const { funciones, hasFuncion, permisosError } = useAuth();
  if (funciones === null && !permisosError) return <PageContentSkeleton />;
  if (!hasFuncion(funcion)) return <NoAccess page={page} />;
  return <>{children}</>;
}

// Inicio — el rol SIN `dashboard` no puede aterrizar en el tablero (HU #11913).
//
// `/` es la puerta de entrada de todo: el login navega ahí por defecto y el comodín `*` manda ahí
// cualquier URL desconocida. Para quien no tiene `dashboard` eso era `NoAccess`, y el único botón
// de `NoAccess` volvía a `/`: un bucle sin salida del que solo se sale cerrando sesión.
//
// Quien SÍ tiene `dashboard` —los 11 roles anteriores a `cliente`— no pasa por la rama nueva y ve
// exactamente lo de siempre. Y si `rutaInicio` no encuentra destino devuelve `/`, así que el
// `Navigate` no puede apuntarse a sí mismo: se cae al `NoAccess` de siempre.
function InicioGate() {
  const { user, funciones } = useAuth();
  if (user && !hasPage(user, 'dashboard')) {
    const { to } = rutaInicio(user, funciones);
    if (to !== '/') return <Navigate to={to} replace />;
  }
  return <ProtectedRoute page="dashboard"><Lazy><Dashboard /></Lazy></ProtectedRoute>;
}

// TRAM-TRASPASO-F5 — gate del wizard de traspaso: el operador STT no usa el wizard del gestor CEA;
// se le redirige a su expediente STT (/transito/traspaso?id=N) o a la bandeja si entra sin id.
// HU #12872: «operador STT» = la misma regla por función que `useTramiteTraspaso.ts` (`isTransito`),
// no el nombre del rol.
function TramiteTraspasoGate() {
  const { user, hasFuncion } = useAuth();
  const [searchParams] = useSearchParams();
  const id = searchParams.get('id');
  if (hasFuncion('transito.tramite.tomar') && !hasFuncion('tramite.tramite.forzar_continuar')) {
    return id ? <Navigate to={`/transito/traspaso?id=${id}`} replace /> : <Navigate to="/transito" replace />;
  }
  if (!user || !hasPage(user, 'tramite')) return <NoAccess page="tramite" />;
  return <TramiteTraspaso />;
}

// Fallback de pantalla completa — para rutas SIN Layout (públicas) o el boot.
const fullScreenLoading = (
  <div className="flex items-center justify-center h-screen text-text-tertiary">Cargando...</div>
);

// SPRINT-PERF-UX-NAV-2026: dentro de Layout, el fallback es un skeleton del área
// de contenido (el sidebar permanece). Las rutas públicas pasan `fallback` propio.
function Lazy({ children, fallback }: { children: React.ReactNode; fallback?: React.ReactNode }) {
  return <Suspense fallback={fallback ?? <PageContentSkeleton />}>{children}</Suspense>;
}

function AppRoutes() {
  const { user, loading } = useAuth();

  if (loading) return <div className="flex items-center justify-center h-screen text-text-tertiary">Cargando...</div>;

  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" /> : <Login />} />
      {/* Páginas públicas (sin Layout) → fallback de pantalla completa, no skeleton de contenido. */}
      <Route path="/m/:token" element={<Lazy fallback={fullScreenLoading}><PublicManifiesto /></Lazy>} />
      <Route path="/tramite/verificar" element={<Lazy fallback={fullScreenLoading}><PublicTramiteVerify /></Lazy>} />
      <Route path="/tramite/portal/:token" element={<Lazy fallback={fullScreenLoading}><PublicTramitePortal /></Lazy>} />
      {/* Torre de control del cliente por enlace sin login (Épica #14682): pública a propósito; el token va en el fragmento. */}
      <Route path="/torre-cliente" element={<Lazy fallback={fullScreenLoading}><PublicTorreCliente /></Lazy>} />
      <Route element={<ProtectedRoute><Lazy fallback={fullScreenLoading}><Layout /></Lazy></ProtectedRoute>}>
        <Route path="/" element={<InicioGate />} />
        <Route path="/vehicles" element={<ProtectedRoute page="vehicles"><Lazy><Vehicles /></Lazy></ProtectedRoute>} />
        <Route path="/clients" element={<ProtectedRoute page="clients"><Lazy><Clients /></Lazy></ProtectedRoute>} />
        <Route path="/soat" element={<ProtectedRoute page="soat"><Lazy><Soat /></Lazy></ProtectedRoute>} />
        <Route path="/tramite" element={<ProtectedRoute page="tramite"><Lazy><TramiteDigital /></Lazy></ProtectedRoute>} />
        <Route path="/tramite/traspaso" element={<ProtectedRoute><Lazy><TramiteTraspasoGate /></Lazy></ProtectedRoute>} />
        <Route path="/tax-reader" element={<ProtectedRoute page="tax_reader"><Lazy><TaxReader /></Lazy></ProtectedRoute>} />
        <Route path="/flito/tramites" element={<ProtectedRoute page="flito_tramites"><Lazy><FlitoTramites /></Lazy></ProtectedRoute>} />
        {/* Épica #14782 (ADR-0057): módulo «Entregas a FLIT 2» (lotes «entregado» para FLIT 2). Mismo slug que Gestión
            Trámites y, desde el PR3, entrada propia en el menú; exige además `tramites.lotes.ver`. `:loteId` es un uuid opaco
            (sin PII). La Compuerta se retiró. */}
        <Route path="/flito/tramites/lotes" element={<ProtectedRoute page="flito_tramites"><FuncionGate funcion="tramites.lotes.ver" page="flito_tramites"><Lazy><FlitoLotesEntrega /></Lazy></FuncionGate></ProtectedRoute>} />
        <Route path="/flito/tramites/lotes/:loteId" element={<ProtectedRoute page="flito_tramites"><FuncionGate funcion="tramites.lotes.ver" page="flito_tramites"><Lazy><FlitoLotesEntrega /></Lazy></FuncionGate></ProtectedRoute>} />
        <Route path="/flito/tablero" element={<ProtectedRoute page="flito_tablero"><Lazy><FlitoTablero /></Lazy></ProtectedRoute>} />
        {/* Slug PROPIO `flito_soat` desde el Feature #11912, y ya no la `soat` prestada del módulo
            legacy de la línea de arriba. Dos pantallas distintas dejaron de tener la misma respuesta
            en cuanto llegó un rol —`cliente`— que entra a una y no a la otra, y una llave no puede
            dar dos respuestas. De ahí sale el AC4 por construcción: el Cliente no tiene `soat`, así
            que `/soat` lo frena el gate de siempre y NO hay que escribir en este router ninguna
            regla que nombre al rol (una lista negra que habría que recordar con cada rol nuevo).
            `admin`, `proveedor` y `auditor` conservan las dos llaves: para ellos no cambia nada. */}
        <Route path="/flito/soat" element={<ProtectedRoute page="flito_soat"><Lazy><FlitoSoat /></Lazy></ProtectedRoute>} />
        {/* Canal Cliente (HU #11914) — el alta es una SUB-ruta del MISMO slug `flito_soat`, sin
            `PageSlug` nuevo y sin entrada de menú: quien puede ver la cola de su compañía es quien
            puede pedir un SOAT para ella, y el alta no estrena permiso.
            **`/flito/soat/solicitud/:id` se retiró en la HU #12079** junto con la subsanación: sin
            componente que la atienda, esa ruta pintaba un alta EN BLANCO a quien llegara con una
            dirección guardada. Borrada, el comodín `*` la manda a `/` y el `InicioGate` deja al
            Cliente en su cola: destino correcto y sin error.
            Y hay una segunda razón, medida: `FlitSidebar.tsx:145` pone `end={it.to === '/'}`, así
            que para `/flito/soat` el `NavLink` NO es exacto y una sub-ruta mantiene «SOAT» con
            `aria-current="page"`. Una ruta hermana (`/flito/solicitud`) apagaría el único ítem del
            menú del Cliente y lo dejaría «en ninguna parte» de su propia navegación.
            La capacidad de radicar —el flag «SOAT sin trámite» de la compañía— NO se resuelve aquí:
            la pantalla la lee de `/auth/me` y el servidor la revalida en cada escritura. Un gate de
            router no distinguiría «no tienes el permiso» de «tu compañía no tiene el canal», que es
            justo lo que el AC5 pide separar. */}
        <Route path="/flito/soat/solicitud" element={<ProtectedRoute page="flito_soat"><Lazy><FlitoSoatSolicitud /></Lazy></ProtectedRoute>} />
        <Route path="/flito/impuestos" element={<ProtectedRoute page="flito_impuestos"><Lazy><FlitoImpuestosShell vista="cola" /></Lazy></ProtectedRoute>} />
        <Route path="/flito/impuestos/certificar" element={<ProtectedRoute page="flito_impuestos"><FuncionGate funcion="impuestos.certificacion_directa.gestionar" page="flito_impuestos"><Lazy><FlitoImpuestosShell vista="certificar" /></Lazy></FuncionGate></ProtectedRoute>} />
        <Route path="/flito/comprobantes" element={<ProtectedRoute page="flito_comprobantes"><Lazy><FlitoComprobantes /></Lazy></ProtectedRoute>} />
        {/* Épica #15147 (ADR-0066): conexión de Outlook para la ingesta de comprobantes. El callback de Entra aterriza aquí
            con `?conectado=1` / `?error=<código>`; la página lo lee y limpia la query. */}
        <Route path="/flito/comprobantes/outlook" element={<ProtectedRoute page="flito_comprobantes_outlook"><Lazy><FlitoComprobantesOutlook /></Lazy></ProtectedRoute>} />
        {/* Épica #15149 (ADR-0067): catálogo de Drives de secretarías (Google / OneDrive). Sin OAuth: carpeta + Probar acceso. */}
        <Route path="/flito/drives-secretarias" element={<ProtectedRoute page="flito_drives_secretarias"><Lazy><FlitoDrivesSecretarias /></Lazy></ProtectedRoute>} />
        {/* Épica #15202 (ADR-0069): Soporte. La dirección del ticket lleva su número (lo que citan los correos y la campana), nunca datos de la persona. */}
        <Route path="/flito/soporte" element={<ProtectedRoute page="flito_tickets"><FuncionGate funcion="tickets.consola.ver" page="flito_tickets"><Lazy><FlitoSoporte /></Lazy></FuncionGate></ProtectedRoute>} />
        <Route path="/flito/soporte/tickets/:numero" element={<ProtectedRoute page="flito_tickets"><FuncionGate funcion="tickets.consola.ver" page="flito_tickets"><Lazy><FlitoSoporteTicket /></Lazy></FuncionGate></ProtectedRoute>} />
        <Route path="/flito/derechos" element={<ProtectedRoute page="flito_derechos"><Lazy><FlitoDerechos /></Lazy></ProtectedRoute>} />
        <Route path="/flito/revisiones" element={<ProtectedRoute page="flito_revisiones"><Lazy><FlitoRevisiones /></Lazy></ProtectedRoute>} />
        <Route path="/flito/bitacora" element={<ProtectedRoute page="flito_bitacora"><Lazy><FlitoBitacora /></Lazy></ProtectedRoute>} />
        <Route path="/flito/logistica/*" element={<ProtectedRoute page="flito_logistica"><Lazy><FlitoLogistica /></Lazy></ProtectedRoute>} />
        <Route path="/flito/ruta/*" element={<ProtectedRoute page="flito_logistica_ruta"><Lazy><FlitoRuta /></Lazy></ProtectedRoute>} />
        <Route path="/flito/ayuda" element={<AyudaFlitoGate><Lazy><FlitoAyuda /></Lazy></AyudaFlitoGate>} />
        <Route path="/flito/ayuda/:slug" element={<AyudaFlitoGate><Lazy><FlitoAyuda /></Lazy></AyudaFlitoGate>} />
        <Route path="/flito/bolsas" element={<ProtectedRoute page="flito_bolsas"><Lazy><FlitoBolsas /></Lazy></ProtectedRoute>} />
        <Route path="/flito/comparendos" element={<ProtectedRoute page="flito_comparendos"><Lazy><FlitoComparendos /></Lazy></ProtectedRoute>} />
        <Route path="/flito/torre/resumen" element={<ProtectedRoute page="torre_360"><Lazy><Torre360 /></Lazy></ProtectedRoute>} />
        <Route path="/flito/torre/comercial" element={<ProtectedRoute page="torre_comercial"><Lazy><TorreComercial /></Lazy></ProtectedRoute>} />
        <Route path="/flito/torre/operativa" element={<ProtectedRoute page="torre_operativa"><Lazy><TorreOperativa /></Lazy></ProtectedRoute>} />
        <Route path="/flito/torre/productos" element={<ProtectedRoute page="torre_productos"><Lazy><TorreProductos /></Lazy></ProtectedRoute>} />
        <Route path="/flito/torre/logistica" element={<ProtectedRoute page="torre_logistica"><Lazy><TorreLogistica /></Lazy></ProtectedRoute>} />
        <Route path="/flito/torre/financiera" element={<ProtectedRoute page="torre_financiera"><Lazy><TorreFinanciera /></Lazy></ProtectedRoute>} />
        <Route path="/flito/torre/explorador" element={<ProtectedRoute page="torre_explorador"><Lazy><TorreExplorador /></Lazy></ProtectedRoute>} />
        <Route path="/flito/torre/umbrales" element={<ProtectedRoute page="torre_umbrales"><Lazy><TorreUmbrales /></Lazy></ProtectedRoute>} />
        <Route path="/flito/torre/detalle" element={<ProtectedRoute page="torre_detalle"><Lazy><TorreDetalle /></Lazy></ProtectedRoute>} />
        {/* Conciliación: las DOS rutas comparten `PageSlug`. Son el mismo trabajo y la misma
            persona; partirlo obligaría a conceder dos permisos para una sola tarea. El detalle va en
            ruta propia —con el uuid opaco en el path— porque el reporte de costos tiene que poder
            enlazar a una boleta, y un modal no es enlazable. */}
        {/* Épica #14712 — envío de soportes por correo: bandeja y configuración (id numérico de empresa, sin PII). */}
        <Route path="/flito/envios" element={<ProtectedRoute page="flito_envios"><Lazy><FlitoEnvios /></Lazy></ProtectedRoute>} />
        <Route path="/flito/envios/config" element={<ProtectedRoute page="flito_envios_config"><Lazy><FlitoEnviosConfig /></Lazy></ProtectedRoute>} />
        <Route path="/flito/envios/config/:companiaId" element={<ProtectedRoute page="flito_envios_config"><Lazy><FlitoEnviosConfig /></Lazy></ProtectedRoute>} />
        <Route path="/flito/clientes-360" element={<ProtectedRoute page="flito_clientes_360"><Lazy><FlitoClientes360 /></Lazy></ProtectedRoute>} />
        <Route path="/flito/clientes-360/:clienteId" element={<ProtectedRoute page="flito_clientes_360"><Lazy><FlitoClientes360 /></Lazy></ProtectedRoute>} />
        {/* Épica #14911 (PR b): `/nuevo` y `/modelos` son estáticas y ganan a `/:informeId` (uuid opaco). */}
        {/* (PR c2) Segmento opcional: `/flito/informes/programaciones` entra por el mismo chunk (presupuesto del entry). */}
        <Route path="/flito/informes/programaciones?" element={<ProtectedRoute page="flito_informes"><Lazy><FlitoInformes /></Lazy></ProtectedRoute>} />
        <Route path="/flito/informes/nuevo" element={<ProtectedRoute page="flito_informes"><Lazy><NuevoInforme /></Lazy></ProtectedRoute>} />
        <Route path="/flito/informes/modelos" element={<ProtectedRoute page="flito_informes_modelos"><Lazy><FlitoInformesModelos /></Lazy></ProtectedRoute>} />
        <Route path="/flito/informes/:informeId" element={<ProtectedRoute page="flito_informes"><Lazy><DetalleInforme /></Lazy></ProtectedRoute>} />
        <Route path="/flito/tarifas" element={<ProtectedRoute page="flito_tarifas"><Lazy><FlitoTarifas /></Lazy></ProtectedRoute>} />
        <Route path="/flito/tarifas/:companiaId" element={<ProtectedRoute page="flito_tarifas"><Lazy><FlitoTarifas /></Lazy></ProtectedRoute>} />
        <Route path="/flito/tarifas/proveedores" element={<ProtectedRoute page="flito_tarifas"><Lazy><FlitoTarifas /></Lazy></ProtectedRoute>} />
        <Route path="/flito/tarifas/proveedores/:proveedorId" element={<ProtectedRoute page="flito_tarifas"><Lazy><FlitoTarifas /></Lazy></ProtectedRoute>} />
        <Route path="/flito/servicios-adicionales" element={<ProtectedRoute page="flito_servicios_adicionales"><Lazy><FlitoServiciosAdicionales /></Lazy></ProtectedRoute>} />
        <Route path="/flito/conciliacion" element={<ProtectedRoute page="flito_conciliacion"><Lazy><FlitoConciliacion /></Lazy></ProtectedRoute>} />
        <Route path="/flito/conciliacion/:boletaId" element={<ProtectedRoute page="flito_conciliacion"><Lazy><FlitoConciliacionBoleta /></Lazy></ProtectedRoute>} />
        <Route path="/siigo/parametrizacion" element={<ProtectedRoute page="siigo_parametrizacion"><Lazy><SiigoParametrizacion /></Lazy></ProtectedRoute>} />
        {/* Slug PROPIO (`siigo_operacion`, ya en `permissions.ts`): parametrizar es decidir cómo se
            factura y se toca una vez; operar es empujar facturas todos los días. Unirlas obligaría a
            conceder la operación diaria a quien solo debe parametrizar. */}
        <Route path="/siigo/operacion" element={<ProtectedRoute page="siigo_operacion"><Lazy><SiigoOperacion /></Lazy></ProtectedRoute>} />
        {/* Credenciales de la integración (HU #11890). Slug PROPIO `siigo_credenciales`, que solo
            tiene `admin` —el router del API exige `admin` en las cuatro operaciones—: quien
            parametriza u opera facturas no administra las llaves del servidor. */}
        <Route path="/siigo/credenciales" element={<ProtectedRoute page="siigo_credenciales"><Lazy><SiigoCredenciales /></Lazy></ProtectedRoute>} />
        <Route path="/finanzas/reporte-costos" element={<ProtectedRoute page="finanzas_reporte_costos"><Lazy><FinanzasReporteCostos /></Lazy></ProtectedRoute>} />
        {/* Gastos diarios (HU #12624). Slug PROPIO `finanzas_gastos_diarios`, sembrado por la 0200 (HU #12623)
            solo a `admin`: es lectura de caja, no del reporte, y el admin la concede desde Roles y permisos. */}
        <Route path="/finanzas/gastos-diarios" element={<ProtectedRoute page="finanzas_gastos_diarios"><Lazy><FinanzasGastosDiarios /></Lazy></ProtectedRoute>} />
        <Route path="/users" element={<ProtectedRoute page="users"><Lazy><Users /></Lazy></ProtectedRoute>} />
        {/* Mi perfil (HU #13256). Slug `perfil` (0218 de la HU #13255). Sin datos de persona en la URL:
            el id sale de `/auth/me`. Solo se llega por el menú de sesión del Topbar o por URL. */}
        <Route path="/perfil" element={<ProtectedRoute><FuncionGate funcion="perfil.datos.ver" page="perfil"><Lazy><Perfil /></Lazy></FuncionGate></ProtectedRoute>} />
        {/* Roles y permisos (HU #12085). Slug PROPIO `roles_permisos`, que solo reparte la 0187 a `admin`:
            es la pantalla que reparte todas las demás. Sin identificador de rol en la URL (ficha, decisión 13). */}
        <Route path="/roles-permisos" element={<ProtectedRoute page="roles_permisos"><Lazy><RolesPermisos /></Lazy></ProtectedRoute>} />
        <Route path="/transito" element={<ProtectedRoute page="transito"><Lazy><TransitoBandeja /></Lazy></ProtectedRoute>} />
        <Route path="/transito/traspaso" element={<ProtectedRoute page="transito"><Lazy><TransitoTraspasoExpediente /></Lazy></ProtectedRoute>} />
        <Route path="/transito/organismos" element={<ProtectedRoute page="transito_organismos"><Lazy><TransitoOrganismos /></Lazy></ProtectedRoute>} />
        <Route path="/drive" element={<ProtectedRoute page="drive"><Lazy><DriveViewer /></Lazy></ProtectedRoute>} />
        <Route path="/laft" element={<ProtectedRoute page="laft"><Lazy><Laft /></Lazy></ProtectedRoute>} />
        <Route path="/laft/unusual" element={<ProtectedRoute page="laft_unusual"><Lazy><LaftUnusual /></Lazy></ProtectedRoute>} />
        <Route path="/laft/trainings" element={<ProtectedRoute page="laft_trainings"><Lazy><LaftTrainings /></Lazy></ProtectedRoute>} />
        <Route path="/laft/manual" element={<ProtectedRoute page="laft_manual"><Lazy><LaftManual /></Lazy></ProtectedRoute>} />
        <Route path="/laft/oficial" element={<ProtectedRoute page="laft_oficial"><Lazy><LaftOfficer /></Lazy></ProtectedRoute>} />
        <Route path="/laft/plan-auditorias" element={<ProtectedRoute page="laft_audit_plan"><Lazy><LaftAuditPlan /></Lazy></ProtectedRoute>} />
        <Route path="/laft/tablero" element={<ProtectedRoute page="laft_dashboard"><Lazy><LaftDashboard /></Lazy></ProtectedRoute>} />
        <Route path="/privacy" element={<ProtectedRoute page="privacy"><Lazy><Privacy /></Lazy></ProtectedRoute>} />
        <Route path="/fleet" element={<ProtectedRoute page="fleet"><Lazy><Fleet /></Lazy></ProtectedRoute>} />
        <Route path="/fleet/:id" element={<ProtectedRoute page="fleet"><Lazy><FleetVehicleDetail /></Lazy></ProtectedRoute>} />
        {/* HU #13422 (ADR-0023): cada ítem del menú Mantenimiento con su página; rutinas, programación
            y repuestos se abren desde el ítem «Mantenimiento». */}
        <Route path="/maintenance" element={<ProtectedRoute page="maintenance_inicio"><Lazy><Maintenance /></Lazy></ProtectedRoute>} />
        <Route path="/maintenance/routines" element={<ProtectedRoute page="maintenance_inicio"><Lazy><Routines /></Lazy></ProtectedRoute>} />
        <Route path="/maintenance/schedule" element={<ProtectedRoute page="maintenance_inicio"><Lazy><Schedule /></Lazy></ProtectedRoute>} />
        <Route path="/parts" element={<ProtectedRoute page="maintenance_inicio"><Lazy><Parts /></Lazy></ProtectedRoute>} />
        <Route path="/maintenance/work-orders" element={<ProtectedRoute page="maintenance_ordenes"><Lazy><WorkOrders /></Lazy></ProtectedRoute>} />
        <Route path="/maintenance/work-orders/:id" element={<ProtectedRoute page="maintenance_ordenes"><Lazy><WorkOrderDetail /></Lazy></ProtectedRoute>} />
        <Route path="/maintenance/indicators" element={<ProtectedRoute page="maintenance_indicadores"><Lazy><MaintenanceIndicators /></Lazy></ProtectedRoute>} />
        <Route path="/pesv" element={<ProtectedRoute page="pesv"><Lazy><PesvDashboard /></Lazy></ProtectedRoute>} />
        <Route path="/pesv/conductores" element={<ProtectedRoute page="pesv_conductores"><Lazy><Drivers /></Lazy></ProtectedRoute>} />
        <Route path="/pesv/conductores/:id" element={<ProtectedRoute page="pesv_conductores"><Lazy><DriverDetail /></Lazy></ProtectedRoute>} />
        <Route path="/pesv/capacitaciones" element={<ProtectedRoute page="pesv_capacitaciones"><Lazy><SafetyTrainings /></Lazy></ProtectedRoute>} />
        <Route path="/pesv/incidentes" element={<ProtectedRoute page="pesv_incidentes"><Lazy><RoadIncidents /></Lazy></ProtectedRoute>} />
        <Route path="/pesv/incidentes/stats" element={<ProtectedRoute page="pesv_siniestralidad"><Lazy><RoadIncidentsStats /></Lazy></ProtectedRoute>} />
        <Route path="/pesv/checklists" element={<ProtectedRoute page="pesv_checklists"><Lazy><Checklists /></Lazy></ProtectedRoute>} />
        <Route path="/pesv/checklists/nuevo" element={<ProtectedRoute page="pesv_checklists"><Lazy><ChecklistRun /></Lazy></ProtectedRoute>} />
        <Route path="/pesv/alcoholimetria" element={<ProtectedRoute page="pesv_alcoholimetria"><Lazy><AlcoholTests /></Lazy></ProtectedRoute>} />
        <Route path="/pesv/emergencias" element={<ProtectedRoute page="pesv_emergencias"><Lazy><Emergency /></Lazy></ProtectedRoute>} />
        <Route path="/pesv/operacion-indicadores" element={<ProtectedRoute page="pesv_indicadores_operacion"><Lazy><OperationalIndicators /></Lazy></ProtectedRoute>} />
        <Route path="/pesv/politica" element={<ProtectedRoute page="pesv_politica"><Lazy><PesvPolicy /></Lazy></ProtectedRoute>} />
        <Route path="/pesv/comite" element={<ProtectedRoute page="pesv_comite"><Lazy><PesvComite /></Lazy></ProtectedRoute>} />
        <Route path="/pesv/plan" element={<ProtectedRoute page="pesv_plan"><Lazy><PesvPlan /></Lazy></ProtectedRoute>} />
        <Route path="/pesv/diagnostico" element={<ProtectedRoute page="pesv_diagnostico"><Lazy><PesvDiagnostico /></Lazy></ProtectedRoute>} />
        <Route path="/pesv/diagnostico/:id" element={<ProtectedRoute page="pesv_diagnostico"><Lazy><PesvDiagnostico /></Lazy></ProtectedRoute>} />
        <Route path="/pesv/diagnostico/:id/auditoria" element={<ProtectedRoute page="pesv_diagnostico"><Lazy><PesvDiagnosticoAuditoria /></Lazy></ProtectedRoute>} />
        <Route path="/pesv/tablero" element={<ProtectedRoute page="pesv_tablero_ejecutivo"><Lazy><PesvTablero /></Lazy></ProtectedRoute>} />
        <Route path="/pesv/reportar" element={<ProtectedRoute page="pesv_reportar_incidente"><Lazy><ReportarIncidente /></Lazy></ProtectedRoute>} />
        <Route path="/pesv/auditorias" element={<ProtectedRoute page="pesv_auditorias"><Lazy><PesvAuditorias /></Lazy></ProtectedRoute>} />
        <Route path="/pesv/comunicaciones" element={<ProtectedRoute page="pesv_comunicaciones"><Lazy><PesvComunicaciones /></Lazy></ProtectedRoute>} />
        <Route path="/pesv/contratistas" element={<ProtectedRoute page="pesv_contratistas"><Lazy><PesvContratistas /></Lazy></ProtectedRoute>} />
        <Route path="/privacy/log-pii" element={<ProtectedRoute page="privacy"><Lazy><PesvLogPii /></Lazy></ProtectedRoute>} />
        <Route path="/pesv/jornadas" element={<ProtectedRoute page="pesv_jornadas"><Lazy><JornadasConductor /></Lazy></ProtectedRoute>} />
        <Route path="/pesv/mi-jornada" element={<ProtectedRoute page="pesv_mi_jornada"><Lazy><MiJornada /></Lazy></ProtectedRoute>} />
        <Route path="/pesv/rutas" element={<ProtectedRoute page="pesv_rutas"><Lazy><PesvRoutes /></Lazy></ProtectedRoute>} />
        <Route path="/pesv/pernocta" element={<ProtectedRoute page="pesv_pernocta"><Lazy><PesvPernocta /></Lazy></ProtectedRoute>} />
        <Route path="/pesv/raci" element={<ProtectedRoute page="pesv_raci"><Lazy><PesvRaci /></Lazy></ProtectedRoute>} />
        <Route path="/pesv/normativa" element={<ProtectedRoute page="pesv_normativa"><Lazy><PesvNormativa /></Lazy></ProtectedRoute>} />
        <Route path="/pesv/retencion" element={<ProtectedRoute page="pesv_retencion"><Lazy><PesvRetencion /></Lazy></ProtectedRoute>} />
        <Route path="/rndc" element={<ProtectedRoute page="rndc"><Lazy><RndcDashboard /></Lazy></ProtectedRoute>} />
        <Route path="/rndc/maestros" element={<ProtectedRoute page="rndc"><Lazy><RndcMaestros /></Lazy></ProtectedRoute>} />
        <Route path="/rndc/remesas" element={<ProtectedRoute page="rndc"><Lazy><RndcRemesas /></Lazy></ProtectedRoute>} />
        <Route path="/rndc/remesas/nueva" element={<ProtectedRoute page="rndc"><Lazy><RndcRemesaForm /></Lazy></ProtectedRoute>} />
        <Route path="/rndc/remesas/:id" element={<ProtectedRoute page="rndc"><Lazy><RndcRemesaForm /></Lazy></ProtectedRoute>} />
        <Route path="/rndc/manifiestos" element={<ProtectedRoute page="rndc"><Lazy><RndcManifiestos /></Lazy></ProtectedRoute>} />
        <Route path="/rndc/manifiestos/nuevo" element={<ProtectedRoute page="rndc"><Lazy><RndcManifiestoWizard /></Lazy></ProtectedRoute>} />
        <Route path="/rndc/manifiestos/:id" element={<ProtectedRoute page="rndc"><Lazy><RndcManifiestoDetail /></Lazy></ProtectedRoute>} />
        <Route path="/rndc/admin/credenciales" element={<ProtectedRoute page="rndc_admin"><Lazy><RndcAdminCredenciales /></Lazy></ProtectedRoute>} />
        <Route path="/admin/rendimiento" element={<ProtectedRoute page="admin_rendimiento"><Lazy><RumSummary /></Lazy></ProtectedRoute>} />
        <Route path="/admin/consumo-ia" element={<ProtectedRoute page="ia_consumo"><Lazy><IaConsumoPage /></Lazy></ProtectedRoute>} />
        <Route path="/admin/procesos-automaticos" element={<ProtectedRoute page="procesos_automaticos"><Lazy><ProcesosAutomaticosPage /></Lazy></ProtectedRoute>} />
        <Route path="/admin/tramites-metricas" element={<Lazy><TramitesMetricas /></Lazy>} />
      </Route>
      <Route path="*" element={<Navigate to="/" />} />
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ThemeProvider>
        <AuthProvider>
          <AppRoutes />
          <Toaster
            position="top-right"
            // Avisos del UI Kit 2026: arriba a la derecha bajo la barra (top 84; 72 en teléfono), sombra del kit.
            containerStyle={{ top: 84, right: 16 }}
            toastOptions={{
              style: {
                background: 'color-mix(in srgb, var(--kit-azul) 10%, var(--color-surface-elevated))',
                color: 'var(--color-text-primary)',
                border: '1px solid var(--kit-azul)',
                borderRadius: '9px',
                boxShadow: 'var(--kit-sombra)',
                maxWidth: 380,
              },
            }}
          />
        </AuthProvider>
      </ThemeProvider>
    </BrowserRouter>
  );
}
