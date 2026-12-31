import type { PageSlug } from '../../lib/permissions';
import type { UsuarioAyuda } from '../../lib/ayudaFlito';
import { puedeVerAyudaFlito } from '../../lib/ayudaFlito';

// Las ENTRADAS del menú (qué existe, dónde vive y quién lo ve) sin sus nombres. Separadas de
// `navItems.ts` (HU #13431) porque `lib/permissions.ts` —que va en el chunk de entrada de /login—
// las necesita para `rutaInicio`, y los nombres salen de `ARBOL_PERMISOS` (shared-types), que pesa
// ~4,6 KB gzip: el presupuesto de `check:bundle` no los admite en ese chunk. Los nombres se
// resuelven en `navItems.ts`, que solo importa el shell (post-login).

export interface NavItem {
  page: PageSlug;
  to: string;
  /** Nombre del catálogo (o la `etiqueta` del enlace secundario). Se resuelve, no se declara. */
  label: string;
  /**
   * HU #12872: si se define, además del permiso de página el usuario necesita AL MENOS UNA de estas
   * funciones (OR). Nunca el nombre del rol: lo decide el cuadro de permisos.
   */
  funcion?: string | readonly string[];
  section: AreaMenu;
  keywords?: string;  // términos de búsqueda alternativos para Command Palette
}

/**
 * Opciones del menú (Épica #14678, ADR-0048): las ocho ÁREAS de la empresa, más Kyverum (los módulos legacy) y
 * Administración (la configuración), que son opciones pedidas por el PO y no áreas, más Ayuda (derivada).
 * Comercial, Diseño, Tecnología, Infraestructura y Producto aún no tienen entradas: se ocultan solas porque
 * `useNavSections` descarta las opciones vacías, y aparecerán en su sitio del orden el día que tengan una.
 */
export type AreaMenu =
  | 'operaciones' | 'financiera' | 'comercial' | 'diseno' | 'tecnologia' | 'infraestructura' | 'producto' | 'gerencial'
  | 'kyverum' | 'administracion' | 'ayuda';

// Orden estable de las opciones en la navegación (no depende del orden de NAV_ITEMS). Ayuda, siempre la última.
export const SECTION_ORDER: NavItem['section'][] = [
  'operaciones', 'financiera', 'comercial', 'diseno', 'tecnologia', 'infraestructura', 'producto', 'gerencial',
  'kyverum', 'administracion', 'ayuda',
];

/** Sección del ítem de nav que mejor coincide con la ruta actual (prefijo más largo). */
export function activeSectionForPath(pathname: string, items: NavItem[]): NavItem['section'] | null {
  const matches = items.filter((it) =>
    it.to === '/' ? pathname === '/' : pathname === it.to || pathname.startsWith(`${it.to}/`),
  );
  if (matches.length === 0) return null;
  matches.sort((a, b) => b.to.length - a.to.length);
  return matches[0].section;
}


/** ¿El conjunto de funciones trae al menos una de las pedidas? `null` (aún no llegó) = no (fail-closed). */
function algunaFuncion(funciones: readonly string[] | null, pedidas: string | readonly string[]): boolean {
  if (!funciones) return false;
  const lista = typeof pedidas === 'string' ? [pedidas] : pedidas;
  return lista.some((c) => funciones.includes(c));
}

/**
 * Visibilidad de un ítem: permiso de página + `funcion` opcional (HU #12872). `flito_ayuda` usa el
 * helper derivado. Ningún nombre de rol interviene.
 */
export function navItemPermitido(
  it: Pick<NavItem, 'page' | 'funcion'>,
  user: UsuarioAyuda | null,
  allowed: Set<PageSlug>,
  funciones: readonly string[] | null,
): boolean {
  if (it.page === 'flito_ayuda') return puedeVerAyudaFlito(user);
  return allowed.has(it.page) && (!it.funcion || algunaFuncion(funciones, it.funcion));
}

/** Declaración: el nombre lo pone el catálogo; `etiqueta` solo en enlaces que no son un ítem suyo. */
export type NavItemDecl = Omit<NavItem, 'label'> & { etiqueta?: string };

export const NAV_ENTRADAS: NavItemDecl[] = [
  { page: 'dashboard',   to: '/',                                section: 'gerencial',       keywords: 'dashboard inicio home resumen' },
  { page: 'flito_ayuda', to: '/flito/ayuda',                     section: 'ayuda',                     keywords: 'ayuda manual guia ficha como se usa flito' },
  { page: 'vehicles',    to: '/vehicles',                        section: 'operaciones',       keywords: 'placa vin runt cargar' },
    { page: 'clients',      to: '/clients',      section: 'operaciones', keywords: 'empresa nit razon social tarifas proveedores soat parametrizacion autogestion' },
  { page: 'tramite',     to: '/tramite',                         section: 'kyverum',       keywords: 'traspaso fur mintransporte' },
  // FLITO — vista unificada de despacho (SOAT + Impuestos + lote para FLIT 2 en una sola pantalla) y sus
  // herramientas, en Operaciones (antes «Gestión», §correcciones-UX P2.3). Reemplaza el SOAT y
  // la Lectura de Impuestos legacy.
  //
  // Las colas de SOAT e Impuestos las ve quien tenga la página Y la función de ver la cola
  // (HU #12872): el gestor, Operaciones en contingencia (Feature #11150) o cualquier rol al que el
  // cuadro se la dé. Antes era una lista fija de roles.
  { page: 'flito_tramites', to: '/flito/tramites',               section: 'operaciones',       keywords: 'flito tramites gestion unificado solicitar soat impuestos flit 2 despacho cola factura venta' },
  // Épica #14782 (PR3): módulo «Entregas a FLIT 2» (lotes para pegar en FLIT 2). Mismo slug que Gestión Trámites +
  // `tramites.lotes.ver`; `sectionMeta` pone `end` en `/flito/tramites` y solo esta entrada se ilumina en sus rutas.
  { page: 'flito_tramites', to: '/flito/tramites/lotes', section: 'operaciones', funcion: 'tramites.lotes.ver',
    etiqueta: 'Entregas a FLIT 2',
    keywords: 'entregas entregar entregado lote lotes listos flit 2 cambio masivo asignado pegar texto conciliacion avance' },
  { page: 'flito_envios', to: '/flito/envios',                   section: 'operaciones',       keywords: 'flito envio soportes correo email soat impuesto derecho transito compania bandeja reenviar' },
  { page: 'flito_envios_config', to: '/flito/envios/config',     section: 'operaciones',       keywords: 'flito configuracion envio soportes correo destinatarios horas asunto prueba pausar compania' },
  // Épica #14911 (ADR-0061): ficha «Cliente 360» (alertas, operación del periodo y quién radica de cada cliente).
  { page: 'flito_clientes_360', to: '/flito/clientes-360',       section: 'operaciones',       keywords: 'cliente 360 ficha alertas salud concesion gestor organismo' },
  // Épica #14911 (PR b): informes a clientes en PDF y sus modelos.
  { page: 'flito_informes', to: '/flito/informes',               section: 'operaciones',       keywords: 'informe informes cliente pdf periodo hallazgos revisar confirmar mensual' },
  { page: 'flito_informes_modelos', to: '/flito/informes/modelos', section: 'operaciones',     keywords: 'modelo modelos informe secciones indicadores revision programacion plantilla' },
  { page: 'flito_derechos', to: '/flito/derechos',               section: 'operaciones',       keywords: 'flito derecho tramite cuenta cobro organismo recibo valor radicado carga masiva zip consolidado pendientes' },
  // Drives y secretarías (Épica #15149, ADR-0067): carpetas compartidas de las secretarías (Google / OneDrive) y su procesamiento.
  // Va junto a Derechos (su principal consumidor); su slug `flito_drives_secretarias` lo reparte el árbol de permisos.
  { page: 'flito_drives_secretarias', to: '/flito/drives-secretarias', section: 'operaciones', keywords: 'drive google onedrive secretaria organismo carpeta derechos impuestos pdf compartida conexion automatico' },
  { page: 'flito_revisiones', to: '/flito/revisiones',           section: 'operaciones',       keywords: 'flito revision ocr cola confirmar campos umbral' },
  { page: 'flito_bitacora', to: '/flito/bitacora',               section: 'operaciones',       keywords: 'flito auditoria rastro movimientos audit log' },
  // Comparendos monitoreados (Feature #11495): SIN `funcion`, a diferencia de SOAT e Impuestos: el
  // slug basta, y repetir la regla en dos sitios solo crea dos sitios que pueden divergir.
  { page: 'flito_comparendos', to: '/flito/comparendos',         section: 'operaciones',       keywords: 'comparendo simit multa infraccion placa nit transito monitoreo' },
  { page: 'flito_logistica', to: '/flito/logistica',             section: 'operaciones',       keywords: 'flito logistica documentos licencia lt placa acta despacho entrega mensajero recogida trazabilidad' },
  { page: 'flito_logistica_ruta', to: '/flito/ruta',             section: 'operaciones',       funcion: 'logistica.ruta.ver',  keywords: 'flito logistica mensajero ruta recogida entrega firma pwa campo' },
  // Portal SOAT de FLITO. Slug `flito_soat` —el propio, no la `soat` del módulo legacy (ADR-0008
  // §4)—. HU #12872: además de la página pide ver la cola (`soat.cola.ver`) o radicar
  // (`soat.solicitud.crear`, canal Cliente). Quien tenga la página y una de las dos lo ve, sea cual
  // sea el nombre de su rol: lo decide el cuadro de permisos (Épica #13411).
  { page: 'flito_soat',     to: '/flito/soat',                   section: 'operaciones',       funcion: ['soat.cola.ver', 'soat.solicitud.crear'], keywords: 'flito soat cola adquisicion factura poliza gestor proveedor pagado operaciones contingencia cliente solicitud' },
  { page: 'flito_impuestos', to: '/flito/impuestos',            section: 'operaciones',       funcion: 'impuestos.cola.ver', keywords: 'flito impuesto organismo recibo factura venta gestion pagado conciliacion operaciones contingencia' },
  // Soporte (Épica #15202, ADR-0069): los tickets de todos los sistemas. La página sola no basta: pide ver la consola.
  { page: 'flito_tickets', to: '/flito/soporte',                 section: 'operaciones',       funcion: 'tickets.consola.ver', keywords: 'soporte ticket tickets ayuda caso reporte incidencia falla error cliente responsable asignar' },
  { page: 'finanzas_reporte_costos', to: '/finanzas/reporte-costos', section: 'financiera',  keywords: 'finanzas contabilidad facturacion cobros costos reporte soat impuesto gmf derecho tramite logistica digital total' },
  // Gastos diarios (HU #12624): cuánto salió de caja por día y por categoría, contado el día del
  // pago. Va justo tras el reporte porque es su lectura de caja, no su consolidado.
  { page: 'finanzas_gastos_diarios', to: '/finanzas/gastos-diarios', section: 'financiera',  keywords: 'gastos diarios soat impuestos derechos logistica servicios adicionales gmf dashboard' },
  // Bolsas: va en Finanzas y no en Gestión porque su dueño es el área financiera —es quien
  // recarga, ajusta y cierra el periodo—, aunque el dominio sea FLITO. «prepago» se conserva en las
  // keywords: dejó de ser el nombre visible, pero es como muchos siguen buscándolo.
  { page: 'flito_bolsas', to: '/flito/bolsas',                   section: 'financiera',      keywords: 'bolsa saldo prepago recarga movimiento manual cierre periodo extracto organismo secretaria transito conciliacion riesgo alerta financiera' },
  // Tarifas (HU #12375): lo que FLITO le cobra a cada cliente por trámite digital y logística, como
  // vigencias con historial. Va en Finanzas —su dueño es quien pone precio— y sin `roles`: el slug
  // `flito_tarifas` ya es de `admin` + `financiera` y repetirlo aquí sería una segunda verdad.
  { page: 'flito_tarifas', to: '/flito/tarifas',                 section: 'financiera',      keywords: 'tarifas valor servicio precio tramite digital matricula traspaso otros logistica vigencia historial cliente compania financiera' },
  // Servicios adicionales (HU #12542): el catálogo global de lo que FLITO cobra aparte del trámite,
  // con su valor. Va justo después de Tarifas —mismo dueño, misma zona— y sin `roles`: el slug
  // `flito_servicios_adicionales` ya es de `admin` + `financiera`.
  { page: 'flito_servicios_adicionales', to: '/flito/servicios-adicionales', section: 'financiera', keywords: 'servicios adicionales catalogo tipo valor precio paz y salvo diagnostico derecho de peticion financiera tarifa' },
  // Comprobantes (HU #12612): la puerta única por la que entra cualquier comprobante o soporte de un
  // trámite y la cola de lo que FLITO leyó. Va en Finanzas —su dueño es quien revisa pagos y
  // soportes— y sin `roles`: el slug `flito_comprobantes` ya es de `admin` + `financiera` (0198).
  { page: 'flito_comprobantes', to: '/flito/comprobantes',     section: 'financiera',      keywords: 'comprobantes comprobante soporte pago factura recibo transferencia ocr lectura carga lote cola pendientes consolidado documento financiera' },
  // Comprobantes desde Outlook (Épica #15147, ADR-0066): conectar el buzón, remitentes y frecuencia. Va en Finanzas, junto
  // a Comprobantes; su slug `flito_comprobantes_outlook` lo reparte el árbol de permisos (no hay `roles` aquí).
  { page: 'flito_comprobantes_outlook', to: '/flito/comprobantes/outlook', section: 'financiera', keywords: 'outlook correo comprobantes ingesta buzon microsoft remitentes pdf desde outlook' },
  // Conciliación de boletas SOAT (Feature #11623): va en Finanzas —lo pide el AC1 y además espeja a
  // Bolsas, que también es dominio FLITO con dueño financiero—. Sin `roles`: el slug ya es exclusivo
  // de `admin` + `financiera`, y repetir la regla aquí la pondría en dos sitios que pueden divergir.
  { page: 'flito_conciliacion', to: '/flito/conciliacion',       section: 'financiera',      keywords: 'conciliacion boleta soat portal excel cruce poliza bolsa pse comprobante financiera cuadre recaudo' },
  // Facturación electrónica: va en Finanzas porque su dueño es contabilidad —es quien firma la
  // confirmación de cada concepto—, aunque el dominio técnico sea la integración con Siigo.
  // Dos entradas, y la existente se RENOMBRA: dos opciones llamadas «Facturación electrónica» en el
  // mismo grupo es una trampa —nadie sabría cuál abrir—. Ninguna lleva `roles`: el slug ya restringe,
  // y repetir la regla la pondría en dos sitios que pueden divergir.
  { page: 'siigo_parametrizacion', to: '/siigo/parametrizacion',   section: 'financiera',      keywords: 'siigo facturacion electronica dian parametrizacion mapeo concepto producto catalogo emision contabilidad confirmacion tributaria iva' },
  { page: 'siigo_operacion', to: '/siigo/operacion',               section: 'financiera',      keywords: 'siigo facturacion electronica dian bandeja fallidos reintento correo rechazo linea de tiempo operacion pendiente detenido' },
  { page: 'transito',    to: '/transito',                        section: 'kyverum',      keywords: 'transito tránsito bandeja stt placa asignar pendientes' },
  { page: 'transito_organismos', to: '/transito/organismos',      section: 'administracion',      keywords: 'transito organismo secretaria logo alias configuracion modalidad autogestion admin operaciones' },
  { page: 'fleet',       to: '/fleet',                           section: 'kyverum',         keywords: 'vehiculos flota carga documentos' },
  // HU #13422 (ADR-0023): una página por ítem del menú Mantenimiento (`PAGINAS_MANTENIMIENTO_POR_ITEM`).
  { page: 'maintenance_inicio', to: '/maintenance',              section: 'kyverum', keywords: 'taller orden trabajo' },
  { page: 'maintenance_ordenes', to: '/maintenance/work-orders', section: 'kyverum', keywords: 'wo work order taller' },
  { page: 'maintenance_indicadores', to: '/maintenance/indicators', section: 'kyverum', keywords: 'kpi metricas mantenimiento' },
  { page: 'pesv',        to: '/pesv',                            section: 'kyverum',          keywords: 'seguridad vial conductor' },
  { page: 'pesv_conductores', to: '/pesv/conductores',                section: 'kyverum',          keywords: 'driver licencia documentos' },
  { page: 'pesv_capacitaciones', to: '/pesv/capacitaciones',             section: 'kyverum',          keywords: 'training curso inducción' },
  { page: 'pesv_incidentes', to: '/pesv/incidentes',                 section: 'kyverum',          keywords: 'accidente reporte vial' },
  { page: 'pesv_siniestralidad', to: '/pesv/incidentes/stats',           section: 'kyverum',          keywords: 'estadistica siniestros indicadores frecuencia severidad gravedad paso 21 res 40595' },
  { page: 'pesv_checklists', to: '/pesv/checklists',                 section: 'kyverum',          keywords: 'inspección preoperacional' },
  { page: 'pesv_alcoholimetria', to: '/pesv/alcoholimetria',             section: 'kyverum',          keywords: 'alcohol test sustancias' },
  { page: 'pesv_emergencias', to: '/pesv/emergencias',                section: 'kyverum',          keywords: 'plan emergencia contingencia' },
  { page: 'pesv_indicadores_operacion', to: '/pesv/operacion-indicadores',      section: 'kyverum',          keywords: 'kpi pesv operacional' },
  { page: 'pesv_politica', to: '/pesv/politica',                   section: 'kyverum',          keywords: 'politica seguridad vial firmada vigente res 40595' },
  { page: 'pesv_comite', to: '/pesv/comite',                     section: 'kyverum',          keywords: 'comite csv actas reunion' },
  { page: 'pesv_plan',   to: '/pesv/plan',                       section: 'kyverum',          keywords: 'plan anual objetivos acciones presupuesto' },
  { page: 'pesv_diagnostico', to: '/pesv/diagnostico',                section: 'kyverum',          keywords: 'autoevaluacion linea base 24 estandares phva res 45295' },
  { page: 'pesv_tablero_ejecutivo', to: '/pesv/tablero',                    section: 'kyverum',          keywords: 'tablero ejecutivo score sisi pesv supert export' },
  { page: 'pesv_reportar_incidente', to: '/pesv/reportar',                   section: 'kyverum',          keywords: 'reportar incidente accidente comparendo movil gps foto conductor' },
  { page: 'pesv_auditorias', to: '/pesv/auditorias',                 section: 'kyverum',          keywords: 'auditoria interna externa supert onac hallazgos paso 22' },
  { page: 'pesv_comunicaciones', to: '/pesv/comunicaciones',             section: 'kyverum',          keywords: 'comunicaciones difusion politica lecciones acuse paso 1.8 24' },
  { page: 'pesv_contratistas', to: '/pesv/contratistas',               section: 'kyverum',          keywords: 'contratistas terceros transportadores aliados paso 18' },
  { page: 'privacy',     to: '/privacy/log-pii',                 section: 'administracion',        etiqueta: 'Log accesos PII',         keywords: 'pii ley 1581 habeas data accesos auditoria sic' },
  { page: 'pesv_jornadas', to: '/pesv/jornadas',                   section: 'kyverum',          keywords: 'jornada conductor decreto 1079 horas conduccion alarmas' },
  { page: 'pesv_mi_jornada', to: '/pesv/mi-jornada',                 section: 'kyverum',          keywords: 'jornada conductor abrir cerrar pausa descanso' },
  { page: 'pesv_rutas',  to: '/pesv/rutas',                      section: 'kyverum',          keywords: 'ruta caracterizacion waypoint riesgo trimestral pernocta paso 4' },
  { page: 'pesv_pernocta', to: '/pesv/pernocta',                   section: 'kyverum',          keywords: 'pernocta parqueo seguro zona certificada' },
  { page: 'pesv_raci',     to: '/pesv/raci',                       section: 'kyverum',          keywords: 'responsabilidades raci responsible accountable consulted informed paso 1.5' },
  { page: 'pesv_normativa',to: '/pesv/normativa',                  section: 'kyverum',          keywords: 'normativa leyes decretos resoluciones tracker revision paso 1.7' },
  { page: 'pesv_retencion',to: '/pesv/retencion',                  section: 'kyverum',          keywords: 'retencion archivo ley 594 paso 19 purga anonimizar' },
  { page: 'rndc',        to: '/rndc',                            section: 'kyverum',          keywords: 'mintransporte registro nacional carga' },
  { page: 'rndc',        to: '/rndc/remesas',                    section: 'kyverum',         etiqueta: 'Remesas',                 keywords: 'remesa carga manifiesto' },
  { page: 'rndc',        to: '/rndc/manifiestos',                section: 'kyverum',         etiqueta: 'Manifiestos',             keywords: 'manifiesto electrónico carga MN' },
  { page: 'rndc',        to: '/rndc/maestros',                   section: 'kyverum',         etiqueta: 'Maestros RNDC',           keywords: 'catálogos maestros tipos' },
  { page: 'rndc_admin',  to: '/rndc/admin/credenciales',         section: 'kyverum',          keywords: 'usuario clave qr ws' },
  { page: 'laft',        to: '/laft',                            section: 'kyverum',          keywords: 'lavado activos terrorismo sarlaft' },
  { page: 'laft_unusual',to: '/laft/unusual',                    section: 'kyverum',          keywords: 'sospechoso ros sirel uiaf' },
  { page: 'laft_trainings', to: '/laft/trainings',               section: 'kyverum',          keywords: 'curso lavado activos' },
  { page: 'laft_manual',    to: '/laft/manual',                   section: 'kyverum',          keywords: 'manual sarlaft version publicado pdf' },
  { page: 'laft_oficial',   to: '/laft/oficial',                  section: 'kyverum',          keywords: 'oficial cumplimiento principal suplente iso 17024' },
  { page: 'laft_audit_plan',to: '/laft/plan-auditorias',          section: 'kyverum',          keywords: 'plan auditoria interna externa sarlaft' },
  { page: 'laft_dashboard', to: '/laft/tablero',                  section: 'kyverum',          keywords: 'tablero dashboard indicadores kpi cumplimiento' },
  { page: 'users',       to: '/users',                           section: 'administracion',         keywords: 'admin usuarios roles permisos' },
  { page: 'roles_permisos', to: '/roles-permisos',               section: 'administracion',         keywords: 'roles permisos funciones cuadro' },
  { page: 'drive',       to: '/drive',                           section: 'administracion',         keywords: 'archivos drive folder' },
  { page: 'privacy',     to: '/privacy',                         section: 'administracion',         keywords: 'ley 1581 forget anonimizar' },
  // Credenciales de Siigo (HU #11890). Vivía en Administración; con el menú por áreas (Épica #14678,
  // decisión del PO) todo Siigo va a Financiera, junto a las otras dos pantallas del módulo. El slug
  // sigue restringiendo (sin `roles`). Nota: `siigo.diagnostico.service.ts` y `siigo.catalogos.service.ts`
  // aún dicen «Administración › Integración con Siigo»; ese copy del API no es de este cambio (spec UX §12).
  { page: 'siigo_credenciales', to: '/siigo/credenciales',        section: 'financiera',         keywords: 'siigo credenciales access key llave token integracion facturacion electronica dian ambiente pruebas produccion conexion probar cifrado' },
  // HU #13589 (P-35..P-37): «Rendimiento» es un ítem de Administración (antes el resumen RUM era un permiso suelto).
  { page: 'admin_rendimiento', to: '/admin/rendimiento',          section: 'administracion',         keywords: 'rendimiento rum web vitals lcp inp cls velocidad' },
  { page: 'ia_consumo',  to: '/admin/consumo-ia',               section: 'administracion',         keywords: 'consumo ia inteligencia artificial modelo llm tokens costo prompt anthropic openai ocr auditoria llamadas' },
  // Épica #14596, bloque 6 (D7): el detector RUNT y la vigencia SOAT salen de Trámites › Sincronización.
  { page: 'procesos_automaticos', to: '/admin/procesos-automaticos', section: 'administracion', keywords: 'procesos automaticos detector runt vigencia soat corrida nocturna interruptor hora adquirido comprobante' },
  // Torre de Control (Épica #14590). Van AL FINAL a propósito: `rutaInicio` aterriza en la PRIMERA entrada
  // permitida, y así un rol que ya tenía otras páginas (financiera, admin) conserva su inicio; las gerencias,
  // que solo ven la Torre, entran por su primera página (360° la general, Comercial la comercial). En el menú
  // van en Gerencial, tras Tablero, bajo el subencabezado «Torre de Control» (`sectionMeta.ts`). `etiqueta`
  // propia: el catálogo las nombra «Torre · …» para el cuadro de permisos; bajo el subencabezado el prefijo sobra.
  { page: 'torre_360',        to: '/flito/torre/resumen',          section: 'gerencial',         etiqueta: 'Resumen 360°', keywords: 'torre control gerencia resumen 360 ejecutivo proyeccion riesgos' },
  { page: 'torre_comercial',  to: '/flito/torre/comercial',        section: 'gerencial',         etiqueta: 'Comercial',    keywords: 'torre control gerencia comercial clientes caida fuga concentracion venta cruzada' },
  { page: 'torre_operativa',  to: '/flito/torre/operativa',        section: 'gerencial',         etiqueta: 'Operativa',    keywords: 'torre control gerencia operativa estancamiento ans organismos carga logistica' },
  { page: 'torre_productos',  to: '/flito/torre/productos',        section: 'gerencial',         etiqueta: 'Productos',    keywords: 'torre control gerencia productos soat impuestos derechos transito vencer vigencia soporte' },
  { page: 'torre_logistica',  to: '/flito/torre/logistica',        section: 'gerencial',         etiqueta: 'Logística',    keywords: 'torre control gerencia logistica traslados entregas actas devueltas viajes mensajeria' },
  { page: 'torre_financiera', to: '/flito/torre/financiera',       section: 'gerencial',         etiqueta: 'Financiera',   keywords: 'torre control gerencia financiera bolsas cobertura sin facturar margen conciliacion' },
  { page: 'torre_explorador', to: '/flito/torre/explorador',       section: 'gerencial',         etiqueta: 'Explorador',   keywords: 'torre control explorador metricas consulta preguntas placa tiempos costos' },
  { page: 'torre_umbrales',   to: '/flito/torre/umbrales',         section: 'gerencial',         etiqueta: 'Umbrales y alertas', keywords: 'torre control umbrales alertas limites ans meta cobertura' },
];
