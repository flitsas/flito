import type { PageSlug } from '../../lib/permissions';

// Catálogo de las fichas de Ayuda FLITO (HU #11893; Roles y permisos de la HU #12085; Gastos diarios de
// la HU #12624). Fuente de verdad de QUÉ puede aparecer en el índice. Ausencia de archivo = «Ficha
// pendiente», no error.
//
// HU #13431 (P-33): la etiqueta de cada capítulo es el nombre de su ítem del menú y el orden de cada
// grupo es el de `NAV_ENTRADAS` (components/shell/navEntradas.ts) — lo vigila
// `e2e/tests/flito-ayuda-indice.spec.ts`. Solo se listan pantallas que son un ítem del menú:
//   · `flito_tablero` (clave y archivo se conservan para no romper enlaces) es desde P-11 (HU #13428)
//     el **Tablero** de General (`/`). Cuelga de `flito_tablero` porque «Ver el tablero» lo expande
//     junto con la función que pinta ese contenido; `dashboard` lo tiene también quien ve el inicio
//     genérico.
//   · La antigua «Compuerta de entrega» se retiró (Épica #14782, ADR-0057; su `PageSlug` también): «Entregar
//     trámites» es ahora el lote para FLIT 2, que se arma en Gestión Trámites y se explica en su ficha (la página
//     de lotes es una sub-ruta de esa pantalla, sin ficha propia). `/flito/ayuda/flito_compuerta` cae en «Esta
//     ficha no existe», como cualquier clave fuera del catálogo.
//
// `siigo_credenciales` cuelga de su propio PageSlug (HU #12872; antes, del nombre del rol).
// Prohibido aliasarla a `siigo_parametrizacion`: Financiera tiene parametrización y no debe ver el
// capítulo de credenciales.

export type AyudaGrupo = 'general' | 'torre' | 'gestion' | 'transito' | 'finanzas' | 'administracion';

export type ClaveAyuda =
  | 'flito_tramites'
  | 'flito_informes'
  | 'flito_informes_modelos'
  | 'soat'
  | 'flito_impuestos'
  | 'flito_derechos'
  | 'flito_drives_secretarias'
  | 'flito_revisiones'
  | 'flito_tablero'
  | 'flito_bitacora'
  | 'flito_logistica'
  | 'flito_logistica_ruta'
  | 'flito_tickets'
  | 'flito_comparendos'
  | 'clients'
  | 'flito_bolsas'
  | 'flito_tarifas'
  | 'flito_servicios_adicionales'
  | 'flito_conciliacion'
  | 'finanzas_reporte_costos'
  | 'finanzas_gastos_diarios'
  | 'flito_comprobantes'
  | 'flito_comprobantes_outlook'
  | 'siigo_parametrizacion'
  | 'siigo_operacion'
  | 'siigo_credenciales'
  | 'roles_permisos'
  | 'users'
  | 'privacy'
  | 'privacy_log_pii'
  | 'drive'
  | 'dashboard'
  | 'torre_explorador'
  | 'transito_organismos'
  | 'procesos_automaticos';

export interface EntradaAyuda {
  clave: ClaveAyuda;
  grupo: AyudaGrupo;
  etiqueta: string;
  /**
   * Solo para entradas **sin** `.md` (ficha pendiente). Con `.md`, el resumen vive en el
   * encabezado de la ficha (Feature #13691 · HU #13703, fuente única); la prueba de artefactos
   * prohíbe tenerlo en los dos sitios.
   */
  resumenPendiente?: string;
  /** Ruta de producto. Ausente = no se pinta «Ir a la pantalla». */
  to?: string;
  /**
   * PageSlug para `hasPage`. Ausente = la ficha no se lista (fail-closed).
   * Nunca alias a otro slug.
   */
  permiso?: PageSlug;
}

/**
 * Orden de los grupos en el índice, igual al del menú (HU #13431). Lo comparten el índice y
 * Anterior/Siguiente de la ficha (Feature #13691 · HU #13705, diseño slim §7).
 */
export const GRUPOS_ORDEN: readonly AyudaGrupo[] = ['general', 'torre', 'gestion', 'transito', 'finanzas', 'administracion'];

export const GRUPO_AYUDA_LABEL: Record<AyudaGrupo, string> = {
  general: 'General',
  torre: 'Torre de Control',
  gestion: 'Gestión',
  transito: 'Tránsito',
  finanzas: 'Finanzas',
  administracion: 'Administración',
};

export const CATALOGO_AYUDA: readonly EntradaAyuda[] = [
  { clave: 'flito_tablero', grupo: 'general', etiqueta: 'Tablero', to: '/', permiso: 'flito_tablero' },
  // HU #13775 — el Panel operativo de `/` (permiso `dashboard`). Etiqueta «Tablero de control»: es el
  // nombre de `PAGES.dashboard` en el menú. Va después de «Tablero» (`flito_tablero` conserva su sitio).
  { clave: 'dashboard', grupo: 'general', etiqueta: 'Tablero de control', to: '/', permiso: 'dashboard' },
  // Épica #14590 — UNA ficha para toda la Torre de Control (sus 5 páginas, la lista de registros de una cifra y
  // Umbrales). El catálogo da visibilidad por un solo PageSlug: cuelga de `torre_explorador`, la página de la Torre que
  // tienen todos los roles con alguna (gerencia general, comercial, financiera, admin y auditor). Decisión del humano.
  { clave: 'torre_explorador', grupo: 'torre', etiqueta: 'Torre de Control', to: '/flito/torre/explorador', permiso: 'torre_explorador' },
  { clave: 'clients', grupo: 'gestion', etiqueta: 'Clientes y proveedores', to: '/clients', permiso: 'clients' },
  { clave: 'flito_tramites', grupo: 'gestion', etiqueta: 'Gestión Trámites', to: '/flito/tramites', permiso: 'flito_tramites' },
  // Épica #14911 (PR b): informes a clientes en PDF y sus modelos (orden del menú: tras Cliente 360).
  { clave: 'flito_informes', grupo: 'gestion', etiqueta: 'Informes', to: '/flito/informes', permiso: 'flito_informes' },
  { clave: 'flito_informes_modelos', grupo: 'gestion', etiqueta: 'Modelos de informe', to: '/flito/informes/modelos', permiso: 'flito_informes_modelos' },
  { clave: 'flito_derechos', grupo: 'gestion', etiqueta: 'Derechos', to: '/flito/derechos', permiso: 'flito_derechos' },
  // Épica #15149 (ADR-0067): carpetas compartidas de las secretarías; orden del menú (tras Derechos).
  { clave: 'flito_drives_secretarias', grupo: 'gestion', etiqueta: 'Drives y secretarías', to: '/flito/drives-secretarias', permiso: 'flito_drives_secretarias' },
  { clave: 'flito_revisiones', grupo: 'gestion', etiqueta: 'Revisiones OCR', to: '/flito/revisiones', permiso: 'flito_revisiones' },
  { clave: 'flito_bitacora', grupo: 'gestion', etiqueta: 'Bitácora', to: '/flito/bitacora', permiso: 'flito_bitacora' },
  { clave: 'flito_comparendos', grupo: 'gestion', etiqueta: 'Comparendos', to: '/flito/comparendos', permiso: 'flito_comparendos' },
  { clave: 'flito_logistica', grupo: 'gestion', etiqueta: 'Logística', to: '/flito/logistica', permiso: 'flito_logistica' },
  { clave: 'flito_logistica_ruta', grupo: 'gestion', etiqueta: 'Mi ruta', to: '/flito/ruta', permiso: 'flito_logistica_ruta' },
  // La ficha describe `/flito/soat`, y desde el Feature #11912 esa pantalla tiene llave propia:
  // `flito_soat`, no la `soat` del módulo legacy (`/soat`, `Soat.tsx`). Dejar `permiso: 'soat'`
  // ataría la ayuda de una pantalla al permiso de OTRA (ADR-0008 §4).
  { clave: 'soat', grupo: 'gestion', etiqueta: 'SOAT', to: '/flito/soat', permiso: 'flito_soat' },
  { clave: 'flito_impuestos', grupo: 'gestion', etiqueta: 'Impuestos', to: '/flito/impuestos', permiso: 'flito_impuestos' },
  // Épica #15202 (ADR-0069): la bandeja y la ficha del ticket son una sola ficha de ayuda.
  { clave: 'flito_tickets', grupo: 'gestion', etiqueta: 'Soporte', to: '/flito/soporte', permiso: 'flito_tickets' },
  // HU #13775 — grupo Tránsito, entre Gestión y Finanzas (docs/ux/flito-ayuda-transito.md).
  { clave: 'transito_organismos', grupo: 'transito', etiqueta: 'Organismos de tránsito', to: '/transito/organismos', permiso: 'transito_organismos' },
  { clave: 'finanzas_reporte_costos', grupo: 'finanzas', etiqueta: 'Reporte de costos', to: '/finanzas/reporte-costos', permiso: 'finanzas_reporte_costos' },
  { clave: 'finanzas_gastos_diarios', grupo: 'finanzas', etiqueta: 'Gastos diarios', to: '/finanzas/gastos-diarios', permiso: 'finanzas_gastos_diarios' },
  { clave: 'flito_bolsas', grupo: 'finanzas', etiqueta: 'Bolsas', to: '/flito/bolsas', permiso: 'flito_bolsas' },
  { clave: 'flito_tarifas', grupo: 'finanzas', etiqueta: 'Tarifas', to: '/flito/tarifas', permiso: 'flito_tarifas' },
  { clave: 'flito_servicios_adicionales', grupo: 'finanzas', etiqueta: 'Servicios adicionales', to: '/flito/servicios-adicionales', permiso: 'flito_servicios_adicionales' },
  { clave: 'flito_comprobantes', grupo: 'finanzas', etiqueta: 'Comprobantes', to: '/flito/comprobantes', permiso: 'flito_comprobantes' },
  { clave: 'flito_comprobantes_outlook', grupo: 'finanzas', etiqueta: 'Desde Outlook', to: '/flito/comprobantes/outlook', permiso: 'flito_comprobantes_outlook' },
  { clave: 'flito_conciliacion', grupo: 'finanzas', etiqueta: 'Conciliación', to: '/flito/conciliacion', permiso: 'flito_conciliacion' },
  { clave: 'siigo_parametrizacion', grupo: 'finanzas', etiqueta: 'Facturación electrónica · Parametrización', to: '/siigo/parametrizacion', permiso: 'siigo_parametrizacion' },
  { clave: 'siigo_operacion', grupo: 'finanzas', etiqueta: 'Facturación electrónica · Operación', to: '/siigo/operacion', permiso: 'siigo_operacion' },
  // HU #13774 — área Super Admin, en el orden del menú (`NAV_ENTRADAS`, sección `admin`).
  // «Log accesos PII» no tiene PageSlug propio: en el menú y en `App.tsx` (`/privacy/log-pii`) cuelga de
  // `privacy`, así que su ficha también. Quien tiene `privacy` ve las dos fichas; quien no, ninguna (AC2).
  { clave: 'privacy_log_pii', grupo: 'administracion', etiqueta: 'Log accesos PII', to: '/privacy/log-pii', permiso: 'privacy' },
  { clave: 'users', grupo: 'administracion', etiqueta: 'Usuarios', to: '/users', permiso: 'users' },
  { clave: 'roles_permisos', grupo: 'administracion', etiqueta: 'Roles y permisos', to: '/roles-permisos', permiso: 'roles_permisos' },
  { clave: 'drive', grupo: 'administracion', etiqueta: 'Google Drive', to: '/drive', permiso: 'drive' },
  { clave: 'privacy', grupo: 'administracion', etiqueta: 'Privacidad y datos', to: '/privacy', permiso: 'privacy' },
  { clave: 'siigo_credenciales', grupo: 'administracion', etiqueta: 'Integración con Siigo', to: '/siigo/credenciales', permiso: 'siigo_credenciales' },
  // Épica #14596, bloque 6 (D7): el detector RUNT y la vigencia SOAT, mudados desde Trámites › Sincronización.
  { clave: 'procesos_automaticos', grupo: 'administracion', etiqueta: 'Procesos automáticos', to: '/admin/procesos-automaticos', permiso: 'procesos_automaticos' },
];
