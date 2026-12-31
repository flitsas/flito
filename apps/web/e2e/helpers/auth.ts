import { Page } from '@playwright/test';
import { PAGES, isValidPage, paginasPorDefecto, type UserRole } from '@operaciones/shared-types';

/**
 * Las páginas que `/auth/me` devuelve DE VERDAD para un admin de producción.
 *
 * Aquí decía `['*']`. Nunca fue un comodín: `getEffectivePages` filtra con `isValidPage`
 * (`slug in PAGES`), así que `'*'` se cae siempre. Funcionaba de rebote porque `permissions.ts`
 * tenía dos atajos cableados para `admin` —la fila `admin: Object.keys(PAGES)` de
 * `ROLE_DEFAULT_PAGES` y un `if (user.role === 'admin') return Object.keys(PAGES)`— que devolvían
 * todo antes de mirar el `'*'`. La HU #12081 los retiró: `admin` ya no es un caso especial del
 * código, sus 43 páginas se las da el reparto sembrado en base y el sobre de `/login` y `/me` viaja
 * ya resuelto. Como `loginAs` MOCKEA `/api/auth/me` y nunca toca el API, el fixture es el servidor:
 * si miente, el admin se queda con cero páginas y la pantalla no monta.
 *
 * Va `Object.keys(PAGES)` menos `flito_ayuda` porque eso es lo que el servidor reparte:
 * `flito_ayuda` existe solo para el label de `NoAccess` y el ítem de nav, su visibilidad es
 * derivada (`hasPage` de ≥1 slug del catálogo de fichas) y por eso no se concede a mano ni entra en
 * el catálogo de funciones.
 *
 * Si vuelve a aparecer un `['*']` en un fixture de admin, no es un atajo cómodo: es alguien tapando
 * un fallo de permisos en vez de verlo.
 */
export const ADMIN_ALLOWED_PAGES = Object.keys(PAGES).filter((slug) => slug !== 'flito_ayuda');

/**
 * Reproduce lo que el servidor pone en `/me`: ∪(defaults del rol, allowedPages del fixture).
 * HU #12087: la SPA ya no une en el cliente; el mock de `/me` tiene que traer la lista resuelta.
 */
export function sobreDeMe<T extends { role: string; allowedPages?: string[] | null }>(user: T): T & { allowedPages: string[] } {
  const fromRole = paginasPorDefecto(user.role as UserRole);
  const fromUser = (user.allowedPages ?? []).filter(isValidPage);
  // HU #13941 (0254): el ítem «Dr. Flit» se reparte a TODOS los roles, con o sin enlace. `drFlit: false`
  // en el fixture = el administrador se lo quitó (control negativo de la HU #13942 AC1).
  const drFlit = (user as { drFlit?: unknown }).drFlit === false ? [] : ['flito_dr_flit'];
  const paginas = Array.from(new Set([...fromRole, ...drFlit, ...fromUser]));
  return { ...user, allowedPages: drFlit.length ? paginas : paginas.filter((p) => p !== 'flito_dr_flit') };
}

export const ADMIN_USER = {
  id: 1,
  username: 'e2e_admin',
  name: 'Admin E2E',
  role: 'admin' as const,
  allowedPages: ADMIN_ALLOWED_PAGES,
};

export const PROVEEDOR_USER = {
  id: 6,
  username: 'e2e_proveedor',
  name: 'Proveedor E2E',
  role: 'proveedor' as const,
  allowedPages: ['vehicles', 'soat'],
};

// FLITO — el operador del dominio ES admin (despliegue FLITO-only; el rol `operaciones` se
// fusionó en `admin`). Se conserva el nombre OPERACIONES_USER para no tocar los specs.
//
// Mismo reparto que `ADMIN_USER` porque es el mismo rol: ver `ADMIN_ALLOWED_PAGES` para por qué ya
// no hay `['*']` aquí.
export const OPERACIONES_USER = {
  id: 7,
  username: 'e2e_operaciones',
  name: 'Operaciones E2E',
  role: 'admin' as const,
  allowedPages: ADMIN_ALLOWED_PAGES,
};

// FLITO — Auditoría: mismas vistas FLITO pero solo lectura.
export const AUDITOR_USER = {
  id: 8,
  username: 'e2e_auditor',
  name: 'Auditoría E2E',
  role: 'auditor' as const,
  allowedPages: [] as string[],
};

// FLITO Logística — Mensajero (PWA de campo, Fase 2). Solo su ruta; no la consola de Operaciones.
export const MENSAJERO_USER = {
  id: 9,
  username: 'e2e_mensajero',
  name: 'Mensajero E2E',
  role: 'mensajero' as const,
  allowedPages: ['flito_logistica_ruta'],
};

// Finanzas — dueña de las bolsas prepago (Feature #11120). Sus páginas salen de los defaults del
// rol, así que `allowedPages` va vacío a propósito: el test comprueba el permiso real, no uno
// concedido a mano.
export const FINANCIERA_USER = {
  id: 10,
  username: 'e2e_financiera',
  name: 'Financiera E2E',
  role: 'financiera' as const,
  allowedPages: [] as string[],
};

// FLITO Impuestos — gestor atado a un organismo de tránsito. `allowedPages` vacío a propósito: sus
// páginas salen de los defaults del rol, así que el test comprueba el permiso real y no uno
// concedido a mano. Su frontera de datos (el organismo) la aplica el servidor, no la UI.
export const GESTOR_IMPUESTOS_USER = {
  id: 11,
  username: 'e2e_gestor_impuestos',
  name: 'Gestor Impuestos E2E',
  role: 'gestor_impuestos' as const,
  allowedPages: [] as string[],
};

// Conductor — el rol más acotado del sistema. Sirve de control negativo: si un módulo se le
// escapa a este, se le escapa a cualquiera.
export const CONDUCTOR_USER = {
  id: 12,
  username: 'e2e_conductor',
  name: 'Conductor E2E',
  role: 'conductor' as const,
  allowedPages: [] as string[],
};

// FLITO — Cliente (Feature #11912): el primer rol EXTERNO a la operación. Una sola página
// (`flito_soat`) y sin `dashboard`, así que es también el primer usuario que ejercita `rutaInicio`.
//
// `companiaId` va en el fixture aunque hoy la interfaz no lo lea: la compañía es su frontera de
// datos —el servidor la aplica, no la UI— y un Cliente de prueba sin ella no existe en producción.
// `allowedPages` vacío a propósito: sus permisos salen de los defaults del rol, que es lo que hay
// que comprobar, y no de una concesión a mano.
export const CLIENTE_USER = {
  id: 13,
  username: 'e2e_cliente',
  name: 'Cliente E2E',
  role: 'cliente' as const,
  allowedPages: [] as string[],
  companiaId: 1,
};

// El mismo Cliente, pero con el canal ENCENDIDO (HU #11914). `puedeSolicitarSoat` lo calcula el
// servidor en `/auth/me` a partir de `clients.soat_sin_tramite`; es lo que decide si aparece el botón
// «Solicitar SOAT» y si el formulario se monta o lo sustituye la tarjeta del AC5.
//
// Son DOS sesiones y no un campo que se cambia sobre la marcha a propósito: el AC5 se comprueba con
// la de arriba —la que NO tiene el canal— y todo lo demás con esta. Con una sola, el aserto negativo
// del AC5 pasaría por vacío el día que alguien invirtiera el valor por defecto.
export const CLIENTE_CON_CANAL = { ...CLIENTE_USER, puedeSolicitarSoat: true };

/** El token que `loginAs` siembra en `localStorage`: lo que un test afirma en `Authorization: Bearer …`. */
export const TOKEN_E2E = 'fake.jwt.e2e';

// ─── HU #12170 — `GET /api/permisos/mios` ────────────────────────────────────────────────────────
//
// Desde la HU #12170 las pantallas FLITO (SOAT, Impuestos, Trámites, la cola SOAT legacy y Roles y
// permisos) no preguntan `role ===`: preguntan `hasFuncion('código')` sobre el conjunto que
// `AuthProvider` pide a `/permisos/mios` al cuajar la sesión. `null` = no llegó (fail-closed);
// `[]` = llegó y no puede nada, y FlitoSoat pinta «Su usuario no tiene ninguna función habilitada».
//
// Como `loginAs` MOCKEA la sesión y nunca toca el API, el catch-all de `fixtures.ts` respondía
// `200 []` a `/mios` y toda cola se quedaba en el vacío del CF-21 (51 rojos del smoke el 14-sep).
// Igual que `sobreDeMe` reproduce el reparto de páginas, este mapa reproduce el reparto de
// FUNCIONES sembrado en `0179_permisos_modelo.sql` — solo las que alguna pantalla pregunta. Si una
// pantalla nueva pregunta un código nuevo, entra aquí, no en el spec.

/** Lo que cualquiera que entra a la cola SOAT puede: verla, filtrarla y abrir una solicitud. */
const SOAT_LEER = [
  'soat.cola.ver', 'soat.cola.filtrar', 'soat.solicitud.ver', 'soat.solicitud.ver_historial',
  'soat.solicitud.ver_soportes',
  // HU #12997: las pastillas «Por validar»/«Descartadas» y su detalle (sembradas en la 0211).
  'soat.incompletas.buscar', 'soat.incompleta.ver',
] as const;

/**
 * Las cuatro del catálogo de servicios adicionales (0191, HU #12541): `admin` y `financiera` las
 * tienen; el auditor NO (AC6 de la HU #12542). La página decide cada botón con `hasFuncion`.
 */
const SERVICIOS_ADICIONALES = [
  'parametrizacion.servicios_adicionales.listar', 'parametrizacion.servicios_adicionales.crear',
  'parametrizacion.servicios_adicionales.editar', 'parametrizacion.servicios_adicionales.dar_de_baja',
] as const;

/**
 * Las TRES de la 0193 (HU #12545), que son de otro módulo que las cuatro de arriba: aquellas son el
 * CATÁLOGO de tipos (`parametrizacion.*`), estas son la ASIGNACIÓN a un trámite (`finanzas.*`).
 *
 * El reparto no es simétrico y por eso van separadas: `…ver` la tiene TAMBIÉN el auditor —el panel
 * de la HU #12548 es de solo lectura para él, y sin la función no podría ni abrirlo—, mientras que
 * `…asignar` y `…quitar` son de admin y financiera.
 */
const SERVICIOS_DE_TRAMITE_VER = 'finanzas.servicios_adicionales.ver';
const SERVICIOS_DE_TRAMITE_ESCRIBIR = [
  'finanzas.servicios_adicionales.asignar', 'finanzas.servicios_adicionales.quitar',
] as const;

/**
 * Las CINCO de la 0198 (HU #12611), las TRES de la 0201 (HU #12629: buscar trámites, aplicar,
 * descartar) y la UNA de la 0202 (HU #12654: aceptar diferencia): la puerta universal de comprobantes.
 * Reparto de partida admin + financiera, simétrico; cualquier otro rol se ajusta desde Roles y
 * permisos, no desde aquí.
 */
const COMPROBANTES = [
  'comprobantes.lote.cargar', 'comprobantes.cola.ver', 'comprobantes.comprobante.ver',
  'comprobantes.archivo.descargar', 'comprobantes.comprobante.releer',
  'comprobantes.tramites.buscar', 'comprobantes.comprobante.aplicar', 'comprobantes.comprobante.descartar',
  'comprobantes.diferencia.aceptar',
] as const;

/**
 * Reparto por rol, como lo devuelve el servidor para cada fixture de arriba (0179 + 0181), acotado
 * a los códigos que alguna pantalla pregunta (`grep -rn "hasFuncion('" apps/web/src`). Admin =
 * operaciones: todos menos los tres del canal cliente (`soat.solicitud.crear`, `runt.preconsultar`,
 * `factura.leer` son SOLO del cliente; admin nunca radica por ese canal). El proveedor (gestor
 * SOAT) carga comprobantes; el auditor solo lee; financiera liquida y factura; los de campo no
 * tienen ninguna. Un rol que no esté aquí recibe `[]`, lo mismo que daba el catch-all.
 */
/** HU #13421: los 25 códigos de `catalogo-operaciones.legado.ts` (0226 los siembra a `admin`). */
const PESV_TRANSITORIAS = [
  'pesv.tablero_ejecutivo.administrar', 'pesv.diagnostico.administrar', 'pesv.diagnostico_consulta.administrar',
  'pesv.comite.administrar', 'pesv.plan.administrar', 'pesv.politica.administrar',
  'pesv.politica_edicion.administrar', 'pesv.auditorias.administrar', 'pesv.comunicaciones.administrar',
  'pesv.contratistas.administrar', 'pesv.incidentes_causa_raiz.administrar', 'pesv.raci.administrar',
  'pesv.normativa.administrar', 'pesv.normativa_edicion.administrar', 'pesv.retencion.administrar',
  'pesv.retencion_edicion.administrar', 'drivers.conductores.administrar', 'drivers.capacitaciones.administrar',
  'drivers.incidentes.administrar', 'drivers.incidentes_registro.administrar', 'drivers.checklists.administrar',
  'drivers.alcoholimetria.administrar', 'drivers.emergencias.administrar', 'jornadas.control.administrar',
] as const;
/**
 * HU #13588/#13589 (P-35..P-37): `rum.resumen.ver` ya no es suelto: viene con el ítem «Rendimiento»
 * (`pagina.admin_rendimiento`). Solo `admin` lo tiene (ADMIN_ALLOWED_PAGES incluye `admin_rendimiento`);
 * un rol sin el ítem no lo recibe.
 */
const RENDIMIENTO_13589 = ['rum.resumen.ver'] as const;

/** HU #13422: los 13 códigos de la 0229 (todos a `admin`; las dos lecturas también a auditor y financiera). */
const LECTURAS_13422 = ['clients.clientes.ver', 'finanzas.reporte_costos.ver'] as const;
const OPERACION_13422 = [
  'maintenance.inicio.administrar', 'maintenance.ordenes.administrar', 'liquidacion.pago_manual.administrar',
  'vehicles.vehiculos.administrar', 'vehicles.propietario.ver_documento', 'fleet.flota.administrar',
  'rndc.credenciales.administrar', 'rndc.manifiestos.administrar', 'rutas.rutas.administrar',
  'rutas.pernocta.administrar', ...LECTURAS_13422,
  // HU #13428 (0237): el transitorio `clients.clientes.administrar` se parte en crear, editar y datos fiscales.
  'clients.clientes.crear', 'clients.clientes.editar', 'clients.clientes.datos_fiscales',
] as const;
// HU #13423 (0230, ADR-0023): LAFT, Privacidad, Firma, Drive, SOAT antiguo, Siigo y las cuatro de solo
// sesión. Lo que la 0230 siembra a cada rol (reparto de partida); admin, todo.
const SIIGO_FACTURA_OPERAR = [
  'siigo.factura.emitir', 'siigo.factura.reintentar', 'siigo.factura.reenviar_correo', 'siigo.factura.marcar_fallido',
  'siigo.factura.reactivar', 'siigo.factura.corregir', 'siigo.factura.anular',
] as const;
const SIIGO_LEER_13423 = ['siigo.factura.consultar', 'siigo.parametrizacion.ver'] as const;
const LAFT_COMPLIANCE_13423 = [
  'laft.listas.operar', 'laft.contrapartes.operar', 'laft.bitacora.ver', 'laft.capacitaciones.operar',
  'laft.inusuales.operar', 'laft.plan_auditoria.administrar', 'laft.ros.operar', 'laft.ros.exportar',
  'laft.efectivo.operar', 'laft.empleados.operar', 'laft.manual.firmar', 'laft.tablero.ver', 'laft.sincronizacion.ver',
  'privacy.titulares.operar', 'privacy.accesos_pii.ver',
] as const;
const SENSIBLES_13423 = [
  ...LAFT_COMPLIANCE_13423, ...SIIGO_FACTURA_OPERAR, ...SIIGO_LEER_13423,
  'laft.listas.administrar', 'laft.manual.administrar', 'laft.retencion.administrar', 'laft.sincronizacion.administrar',
  'laft.oficial.administrar', 'privacy.olvido.administrar', 'firma.solicitud.administrar', 'firma.estado.ver',
  'drive.archivos.administrar', 'soat.antiguo.administrar', 'soat.antiguo.operar',
  // HU #13427 (0235): el transitorio de Siigo se parte en las operaciones de sus acciones (admin las tiene todas).
  'siigo.conceptos.administrar', 'siigo.catalogos.sincronizar', 'siigo.terceros.configurar', 'siigo.freno.reactivar',
  'siigo.credenciales.ver', 'siigo.credenciales.registrar_pruebas', 'siigo.credenciales.registrar_produccion', 'siigo.credenciales.probar',
  'siigo.conceptos.confirmar', 'siigo.emision.ver',
  // HU #13588/#13589: ya no sueltas; vienen con su ítem (consultar vehículos con Vehículos/SOAT antiguo/Flota/
  // Trámite Digital; RUNT persona, cédula y Fasecolda con Trámite Digital). admin tiene todos esos ítems.
  'vehicles.vehiculos.consultar', 'runt.persona.consultar', 'runt.cedula.leer', 'integraciones.fasecolda.buscar',
] as const;

/**
 * HU #12872: códigos que la web empezó a consultar con `hasFuncion` al quitar el nombre del rol. Se
 * reparten a quien hoy pasaba la regla por nombre, para que los specs vecinos sigan verdes.
 */
const SOAT_DETALLE_OPERACIONES_12872 = [
  'soat.solicitud.rechazar', 'soat.solicitud.reactivar', 'soat.solicitud.reversar',
  'soat.proveedor.cambiar', 'soat.solicitud.asumir', 'soat.solicitud.devolver',
] as const;
const BOLSAS_CONCILIACION_12872 = ['bolsas.bolsa.ver', 'conciliacion.boletas.listar', 'conciliacion.boleta.ver'] as const;
const ADMIN_12872 = [
  ...SOAT_DETALLE_OPERACIONES_12872, ...BOLSAS_CONCILIACION_12872,
  'tramite.metricas.ver_resumen', 'usuarios.usuario.crear', 'usuarios.usuario.exportar',
  'revisiones.revision.resolver',
] as const;

const FUNCIONES_POR_ROL_BASE: Readonly<Record<string, readonly string[]>> = {
  admin: [
    ...SOAT_LEER, 'soat.comprobante.cargar', 'soat.solicitud.enviar',
    // HU #12872 (AC3): Excel y carga masiva por su función (0179: admin y proveedor).
    'soat.excel.exportar', 'soat.masiva.cargar',
    // HU #12998: «Reintentar consulta» de una incompleta (0211: sembrada solo a `admin`).
    'soat.solicitud.reintentar_runt',
    // HU #13064: «Acceso a FLIT 2» en Gestión Trámites (0214: sembradas solo a `admin`).
    'tramites.flit2.ver_acceso', 'tramites.flit2.guardar_acceso',
    // Épica #14560 (ADR-0045): vistas de columnas para todos y predeterminada general (0305: solo `admin`).
    'tramites.vistas_columnas.administrar',
    // Bug #15272: Excel de la información base de los trámites (0396: sembrada solo a `admin`).
    'tramites.excel.exportar',
    // HU #12815: el ZIP de comprobantes de la cola SOAT cuelga de su propia función (0179: admin y
    // proveedor). Sin ella no hay botón «Descargar soportes».
    'soat.soportes.descargar',
    // HU #13363: sección «Documentos adicionales» del detalle (0222: admin y proveedor, no cliente).
    'soat.documentos_adicionales.ver',
    // HU #13365: cargar y eliminar adicionales desde el detalle (0223: admin y proveedor, no cliente).
    'soat.documentos_adicionales.cargar', 'soat.documentos_adicionales.eliminar',
    'impuestos.cola.ver', 'impuestos.recibos.cargar', 'impuestos.tramite.enviar',
    // HU #12832: «Reintentar validación» cuelga de certificar (0179: admin y gestor_impuestos).
    'impuestos.tramite.certificar',
    // HU #13206: el chip «Certificado» de la fila y el ZIP de certificados cuelgan de su función
    // (0179: admin y gestor_impuestos).
    'impuestos.certificado.descargar',
    // HU #12592: recibo de caja puntual desde el detalle (migración 0197: hoy solo `admin`).
    'impuestos.recibos.cargar_caja',
    // HU #12834: la 0208 siembra la corrección de la dirección del comprador solo a admin.
    'impuestos.tramite.corregir_direccion',
    // Épica #14713 (0330): el editor de clases de bajo cilindraje, sembrado solo a admin.
    'impuestos.clases_bajo_cilindraje.editar',
    // Bug #12642: Excel ampliado con pago y trazabilidad (sembrada solo a `admin`; el proveedor y el
    // gestor de impuestos NO la tienen, y ese hueco es lo que prueba el spec del export).
    'soat.excel.exportar_pago', 'impuestos.excel.exportar_pago',
    'tramites.solicitud.pedir_soat', 'tramites.autogestion.desbloquear',
    // HU #13968: el proveedor de «SOAT sin trámite» de la compañía tiene su propia acción (sembrada a
    // admin); `tramites.autogestion.desbloquear` ya no lo gobierna.
    'parametrizacion.companias.soat_sin_tramite',
    // HU #12635: «Ver soportes» desde el detalle de un comprobante. La 0179 la siembra para admin y
    // auditor; financiera NO la tiene (la reparte el admin desde el panel): el spec la añade por usuario.
    'tramites.tramite.ver_soportes',
    'tramite.tramite.forzar_continuar', 'logistica.lote.cerrar',
    // Épica #14782 (0341, ADR-0057): «Entregar» se retiró; admin genera, anula y ve los lotes para FLIT 2.
    'tramites.lotes.generar', 'tramites.lotes.ver',
    // HU #14116: pestaña Viajes (migración 0283: admin y mensajero).
    'logistica.traslado.registrar',
    // HU #14125: pestaña Entregas. La función ya está sembrada para admin y auditor.
    'logistica.consola.ver',
    // Épica #13758: las pestañas Actas y Trámites/Viajes exigen estas lecturas (0179: admin y auditor).
    'logistica.actas.listar', 'logistica.consola.filtrar',
    // HU #14126: línea de tiempo del detalle. Mismo código que GET /:id (catálogo: admin y auditor).
    'logistica.documento.ver',
    // HU #14123: Firmar llegada a FLIT. Sin ella el botón no existe (ni en Actas ni en Mi ruta).
    'logistica.actas.firmar_flit',
    // HU #14353: la consola dejó el gate `lote.cerrar`; cada acción pide su función (0179: admin).
    'logistica.actas.ver', 'logistica.actas.descargar', 'logistica.actas.despachar', 'logistica.actas.devolver', 'logistica.documento.reportar_novedad',
    // HU #14120: pestaña Motivos de viaje (migración 0285: solo admin).
    'logistica.motivos.gestionar',
    'tablero.tablero.ver',
    // HU #13631: `sync.sync.lanzar` (sincronización manual de FLIT 1) retirada en la 0243.
    // HU #13098: estado de la conexión con FLIT 2 en Gestión Trámites (0179: sembrada a `admin`).
    'sync.sync.ver_estado',
    // HU #13238: interruptores de sincronización por fuente en Gestión Trámites (0217: solo `admin`).
    'tramites.sincronizacion.configurar',
    // Épica #14596, bloque 6 (D7): el detector RUNT y la vigencia SOAT (0336: `admin` recibe las dos).
    'procesos_automaticos.corridas.ver', 'procesos_automaticos.corridas.configurar',
    'transito.tramite.tomar', 'transito.bandeja.ver_pendientes', 'transito.config.listar',
    'transito.config.editar',
    'liquidacion.liquidacion.liquidar', 'liquidacion.liquidacion.reversar',
    'liquidacion.liquidacion.facturar',
    'usuarios.usuario.listar',
    // HU #13430 (AC6): los botones de Roles y permisos van por su operación (admin las tiene por `accion.roles_permisos.*`).
    'permisos.rol.listar', 'permisos.cuadro.ver', 'permisos.cuadro.guardar', 'permisos.rol.crear', 'permisos.rol.editar', 'permisos.rol.borrar',
    ...SERVICIOS_ADICIONALES,
    SERVICIOS_DE_TRAMITE_VER, ...SERVICIOS_DE_TRAMITE_ESCRIBIR,
    ...COMPROBANTES,
    // HU #12620: viajes adicionales de logística (migración de la HU #12619: hoy solo `admin`).
    'logistica.viajes.ver',
    'logistica.viajes.registrar',
    'logistica.viajes.quitar',
    // HU #13421 (0226, ADR-0023): operaciones de los módulos legacy PESV/drivers/jornadas/RUM,
    // sembradas a `admin` (las «administrar» son transitorias).
    ...PESV_TRANSITORIAS,
    // HU #13589: el resumen RUM, con el ítem «Rendimiento».
    ...RENDIMIENTO_13589,
    // HU #13422 (0229, ADR-0023): los ocho directorios de operación, sembrados a `admin`.
    ...OPERACION_13422,
    // HU #13423 (0230): los seis sensibles y las cuatro de solo sesión, sembrados a `admin`.
    ...SENSIBLES_13423,
    // HU #12872: lo que la web pregunta ahora por función donde antes miraba `role === 'admin'`.
    ...ADMIN_12872,
    // Épica #15202: la consola de Soporte (sembradas a `admin`). Aquí, las de las pantallas que existen.
    'tickets.consola.ver', 'tickets.consola.crear', 'tickets.gestion.operar', 'tickets.gestion.resolver',
  ],
  // HU #13421 (0226): lo que la migración siembra a los roles PESV; el conductor no recibe ninguna.
  lider_pesv: [
    'pesv.comite.administrar', 'pesv.plan.administrar', 'pesv.politica_edicion.administrar',
    'pesv.auditorias.administrar', 'pesv.comunicaciones.administrar', 'pesv.contratistas.administrar',
    'pesv.incidentes_causa_raiz.administrar', 'pesv.raci.administrar', 'pesv.normativa_edicion.administrar',
    'pesv.retencion_edicion.administrar', 'pesv.diagnostico.administrar', 'pesv.diagnostico_consulta.administrar',
    'drivers.incidentes_registro.administrar',
    'vehicles.vehiculos.consultar', // HU #13423: copia viva de pagina.fleet
  ],
  compliance: ['pesv.diagnostico_consulta.administrar', ...LAFT_COMPLIANCE_13423],
  supervisor_flota: ['pesv.incidentes_causa_raiz.administrar', 'drivers.incidentes_registro.administrar', 'vehicles.vehiculos.consultar'],
  proveedor: [
    ...SOAT_LEER, 'soat.comprobante.cargar', 'soat.soportes.descargar', 'soat.documentos_adicionales.ver',
    'soat.excel.exportar', 'soat.masiva.cargar', // HU #12872 (AC3), 0179
    // HU #13365 (0223): cargar y eliminar adicionales desde el detalle.
    'soat.documentos_adicionales.cargar', 'soat.documentos_adicionales.eliminar',
    // HU #13423 (0230): SOAT antiguo y la consulta de vehículos (copia viva de pagina.soat).
    'soat.antiguo.operar', 'vehicles.vehiculos.consultar',
    // HU #12872: «Rechazar» del detalle por su función (el gestor lo tenía por modo).
    'soat.solicitud.rechazar',
  ],
  cliente: [...SOAT_LEER, 'soat.solicitud.crear', 'soat.runt.preconsultar', 'soat.factura.leer'],
  gestor_impuestos: [
    'impuestos.cola.ver', 'impuestos.recibos.cargar', 'impuestos.tramite.certificar',
    'impuestos.certificado.descargar',
  ],
  auditor: [
    ...SOAT_LEER, 'impuestos.cola.ver', 'tablero.tablero.ver', SERVICIOS_DE_TRAMITE_VER, 'tramites.tramite.ver_soportes', ...LECTURAS_13422,
    // HU #14125: la consola de logística, incluida Entregas (sembrada a admin y auditor).
    'logistica.consola.ver',
    // Épica #13758: las pestañas Actas y Trámites/Viajes exigen estas lecturas (0179: admin y auditor).
    'logistica.actas.listar', 'logistica.consola.filtrar',
    // HU #14126: lectura de la línea de tiempo (el catálogo se la da a auditor junto con la consola).
    'logistica.documento.ver',
    // HU #14353: «Ver» y «Descargar PDF» del acta piden su función (0179: admin y auditor).
    'logistica.actas.ver', 'logistica.actas.descargar',
    // HU #13423 (0230): lecturas de Siigo, el tablero LAFT y la consulta de vehículos (copia de pagina.soat).
    ...SIIGO_LEER_13423, 'laft.tablero.ver', 'vehicles.vehiculos.consultar',
    // Épica #14782 (R7): el auditor ve los lotes para FLIT 2, pero no los genera ni los anula.
    'tramites.lotes.ver',
  ],

  financiera: [
    'liquidacion.liquidacion.liquidar', 'liquidacion.liquidacion.facturar', ...SERVICIOS_ADICIONALES,
    SERVICIOS_DE_TRAMITE_VER, ...SERVICIOS_DE_TRAMITE_ESCRIBIR,
    ...COMPROBANTES,
    ...LECTURAS_13422,
    // HU #13423 (0230): Siigo (la vieja tabla de roles por acción le daba todas las acciones).
    ...SIIGO_FACTURA_OPERAR, ...SIIGO_LEER_13423, 'siigo.conceptos.confirmar', 'siigo.emision.ver',
    // HU #12872: Bolsas y Conciliación por función (antes `ROLES_BOLSAS`/`ROLES_CONCILIACION`).
    ...BOLSAS_CONCILIACION_12872,
  ],
  transito: ['transito.tramite.tomar', 'transito.bandeja.ver_pendientes', 'firma.estado.ver'],
  // HU #12872 (AC5): «Mi ruta» por función, la misma que exige `GET /flito/logistica/mi-ruta`.
  mensajero: ['logistica.ruta.ver'],
  conductor: [],
};

/**
 * HU #13431: Perfil (ver mis datos y cambiar la contraseña) se reparte a TODOS los roles (P-22, PO
 * 2026-10-13) y el shell lo decide por función (`hasFuncion('perfil.datos.ver')`), no por página.
 * El control negativo de un spec pasa `funciones` sin estos códigos. Épica #14706 (addendum
 * 2026-12-11): «Gestionar mi MFA» se calca a todo rol con Perfil (migración 0350), revocable.
 */
export const FUNCIONES_PERFIL = ['perfil.datos.ver', 'perfil.contrasena.cambiar', 'perfil.mfa.gestionar'] as const;

/** HU #13941: las cuatro funciones de Dr. Flit (`FUNCIONES_DRFLIT`). */
export const FUNCIONES_DRFLIT_TODAS = [
  'drflit.manuales.ver', 'drflit.ia.usar', 'drflit.gestion.consultar', 'drflit.soporte.radicar',
] as const;

/** HU #13941 (0254): todos los roles reciben «Ver los manuales»; `admin`, las cuatro. */
const funcionesDrFlitDe = (rol: string): readonly string[] =>
  rol === 'admin' ? FUNCIONES_DRFLIT_TODAS : ['drflit.manuales.ver'];

export const FUNCIONES_POR_ROL: Readonly<Record<string, readonly string[]>> = Object.fromEntries(
  Object.entries(FUNCIONES_POR_ROL_BASE).map(([rol, funciones]) => [
    rol, [...funciones, ...FUNCIONES_PERFIL, ...funcionesDrFlitDe(rol)],
  ]),
);

/**
 * HU #13942: el usuario con las funciones de Dr. Flit indicadas (por defecto las cuatro) sobre las que ya
 * tenía (las de su fixture o las de su rol), sin las demás de Dr. Flit. Para los specs que prueban IA,
 * gestión o soporte con un rol que en el reparto inicial solo tiene «Ver los manuales».
 */
export function conDrFlit<T extends UsuarioFixture>(
  user: T, drflit: readonly string[] = FUNCIONES_DRFLIT_TODAS,
): T & { funciones: string[] } {
  const base = funcionesDe(user).filter((f) => !f.startsWith('drflit.'));
  return { ...user, funciones: [...base, ...drflit] };
}

/** Forma de un fixture de usuario: lo que `sobreDeMe` necesita más `funciones` opcional. */
export interface UsuarioFixture {
  id: number;
  username: string;
  name: string;
  role: string;
  allowedPages?: string[] | null;
  /** Sustituye el reparto de `FUNCIONES_POR_ROL` para ESTE usuario (excepciones por usuario). */
  funciones?: readonly string[];
  [extra: string]: unknown;
}

/** Lo que `/mios` devuelve para `user`: sus `funciones` si las trae, si no las de su rol. */
export function funcionesDe(user: UsuarioFixture): string[] {
  return [...(user.funciones ?? FUNCIONES_POR_ROL[user.role] ?? [])];
}

/**
 * Épica #14782: Operaciones con Gestión Trámites (`flito_tramites`) pero SIN `tramites.lotes.ver` — control
 * negativo de la guarda `FuncionGate` de `/flito/tramites/lotes(/:loteId)` y del link «Lotes enviados».
 * Conserva `tramites.lotes.generar` a propósito: así la prueba ata la guarda a `ver` y no a cualquier lote.
 */
export const OPERACIONES_SIN_LOTES_USER = {
  ...OPERACIONES_USER,
  id: 73,
  username: 'e2e_operaciones_sin_lotes',
  name: 'Operaciones sin lotes E2E',
  funciones: funcionesDe(OPERACIONES_USER).filter((f) => f !== 'tramites.lotes.ver'),
};

/** Cuerpo de `GET /api/permisos/mios` como lo arma el servidor (HU #12170). */
export function sobreDeMios(user: UsuarioFixture, funciones = funcionesDe(user)) {
  // HU #12875: `/mios` devuelve el ENLACE del rol (el tipo interno/externo se retiró). Como la base:
  // `cliente` → compania, `proveedor` → proveedor; el resto, ninguno. La Ayuda decide por este campo.
  // HU #13452: un fixture puede declarar su `tipoEnlace` (rol cualquiera con enlace, p. ej. «Prueba compañía»).
  const tipoEnlace = typeof user.tipoEnlace === 'string'
    ? user.tipoEnlace
    : user.role === 'cliente' ? 'compania' : user.role === 'proveedor' ? 'proveedor' : 'ninguno';
  return {
    funciones, rol: user.role, tipoEnlace,
    version: 1, resueltoEn: '2026-09-14T12:00:00.000Z',
  };
}

export interface OpcionesLogin {
  /**
   * Qué responde `/mios` en esta sesión. Por defecto, `funcionesDe(user)`. `null` = NO registrar el
   * mock: el spec trae el suyo (p. ej. `roles-permisos` cuenta las peticiones y `permisos-botones-
   * funcion` certifica los dos extremos). Hace falta porque Playwright evalúa `page.route` en orden
   * INVERSO de registro: el que registre `loginAs` taparía a uno registrado antes por el spec.
   */
  funciones?: readonly string[] | null;
}

/**
 * Deja la pestaña autenticada como `user` y aterrizada en `/login`.
 *
 * **Contrato que cambió con el Bug #12141:** desde que siembra el token con `addInitScript`, tras
 * llamar a `loginAs` ya **no se puede devolver la pestaña a un estado sin sesión** borrando el
 * token y navegando: el init script lo replanta en el documento siguiente. Un helper que quiera la
 * pantalla de login de verdad —como `irALoginConTema` en `kit-flit-tema-oscuro.spec.ts`— tiene que
 * usarse ANTES del primer `loginAs` de ese test. Hoy los tres que lo hacen ya lo cumplen; invertir
 * ese orden da un rojo desconcertante, con la app en `/` y sin formulario de login.
 */
export async function loginAs(page: Page, user: UsuarioFixture = ADMIN_USER, opciones: OpcionesLogin = {}) {
  const me = sobreDeMe(user);
  // HU #13431: el servidor ya no manda `email` en `/auth/me` (ni en el login); el correo solo llega
  // por `/auth/perfil`. El mock lo quita aunque el fixture lo traiga, para parecerse al servidor.
  const meServidor: Record<string, unknown> = { ...me };
  delete meServidor.email;
  // /me responde 200 con el user — necesario para que useAuth() considere la sesión válida.
  // HU #12087: lista resuelta como el servidor (`sobreDeMe`).
  await page.route('**/api/auth/me', async (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(meServidor) })
  );
  // HU #13431: `/perfil` lee sus datos de `GET /auth/perfil` (guarda «Ver mis datos», HU #13428), con
  // la forma del servidor: sin id ni código de rol.
  await page.route('**/api/auth/perfil', async (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ name: me.name ?? null, username: me.username ?? null, email: me.email ?? null, rolNombre: me.rolNombre ?? null }),
  }));
  // Épica #14706: la tarjeta «MFA» de `/perfil` lee `GET /auth/mfa`. Por defecto,
  // inactiva (el estado de casi todos); el spec que la prueba registra su propio mock DESPUÉS y gana.
  await page.route(/\/api\/auth\/mfa$/, async (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ estado: 'inactivo', exigido: false, activadoEn: null, codigosRespaldoRestantes: 0 }),
  }));
  // HU #12170: `AuthProvider` pide `/permisos/mios` al cuajar la sesión y las pantallas FLITO
  // preguntan `hasFuncion` sobre esa respuesta. Sin esto, el catch-all responde `[]` y la cola se
  // queda en «no tiene ninguna función habilitada». `funciones: null` deja que el spec lo mockee.
  if (opciones.funciones !== null) {
    const mios = sobreDeMios(user, opciones.funciones ? [...opciones.funciones] : undefined);
    await page.route(/\/api\/permisos\/mios$/, async (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mios) })
    );
  }
  // Pasamos por /login para tener un origin válido y poder escribir en localStorage.
  await page.goto('/login');
  await page.evaluate((token) => localStorage.setItem('token', token), TOKEN_E2E);

  // Y volvemos a sembrarlo ANTES de cada documento futuro (Bug #12141).
  //
  // Sin esto, la sesión se caía a mitad de test —5 de cada 6 corridas bajo carga— por esta cadena,
  // medida con `page.on('requestfailed')` y el token leído a cada paso:
  //
  //   1. Este `goto('/login')` resuelve en `load`. Si YA había token (todo re-login lo tiene, puesto
  //      por el `loginAs` anterior), `AuthProvider` dispara `GET /auth/me` al montar…
  //   2. …y `goto` no espera a esa petición: devuelve el control con ella EN VUELO.
  //   3. El siguiente `page.goto(...)` del test la aborta → `net::ERR_ABORTED`.
  //   4. Ese fallo entra por el `.catch(() => { clearToken(); … })` de `AuthProvider`
  //      (`src/lib/auth.tsx`), que hace `localStorage.removeItem('token')`. El `localStorage` es del
  //      ORIGEN, así que el borrado del documento que muere alcanza al que viene.
  //   5. El documento nuevo arranca sin token → `user` null → `ProtectedRoute` → pantalla de login.
  //
  // `addInitScript` corre antes que cualquier script de la página, en CADA documento: aunque el
  // documento anterior borre el token al morir, el siguiente lo encuentra puesto cuando
  // `AuthProvider` lo lee. Esperar aquí a que la sesión cuaje solo taparía el caso de este `goto`;
  // la carrera reaparece en cualquier navegación que pille un `/auth/me` en vuelo.
  //
  // Se registra DESPUÉS del `goto` a propósito: hacerlo antes daría token al propio documento de
  // /login, y `App.tsx` manda a `/` a quien ya tiene sesión — `loginAs` dejaría de aterrizar en
  // /login. Y eso importa porque **/login es una pantalla INERTE**: los specs registran sus mocks
  // DESPUÉS de llamar a `loginAs`, así que aterrizar en `/` hace que la pantalla de inicio pida
  // datos antes de que esos mocks existan. Medido: mover este `addInitScript` antes del `goto`
  // tumba `laft-smoke-vistas.spec.ts:86` (smoke 217/219). El mismo motivo está escrito en
  // `flito-conciliacion.spec.ts:1015`.
  //
  // (Aquí decía que /login era «donde varios specs siembran sessionStorage». Es falso y está
  // medido: `sessionStorage` es del ORIGEN, no de la ruta, así que se siembra igual desde `/` —
  // `flito-conciliacion` pasa 33/33 con el orden invertido. La razón buena es la de arriba.)
  await page.addInitScript((token) => {
    // El origen opaco (about:blank, iframes de otro origen) no da localStorage: ahí no hay sesión
    // que sembrar y el throw ensuciaría la página con un error no capturado.
    try { localStorage.setItem('token', token); } catch { /* sin storage: nada que hacer */ }
  }, TOKEN_E2E);
}
