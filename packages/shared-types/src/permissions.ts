// FUENTE ÚNICA de roles, catálogo de páginas y permisos por defecto.
// Consumido por API (apps/api/src/shared/permissions.ts) y web
// (apps/web/src/lib/permissions.ts). NO duplicar estas tablas en ningún otro lado:
// el test de paridad (permissions.authz.test.ts) falla si vuelven a divergir.
//
// Módulo PURO (sin zod ni side-effects) para que el web pueda importar el catálogo
// sin arrastrar zod al bundle. La validación de `role` en endpoints usa z.enum(ALL_ROLES).

// ============================================================================
// Roles del sistema
// ============================================================================
// ── LA FRONTERA (HU #12169) ──────────────────────────────────────────────────
// El código de SISTEMA se tipa con `UserRole`; los roles que crea el administrador
// son DATO y se leen de `permisos_roles`, nunca de un tipo.
//
// Desde la migración 0178 esta tupla YA NO es la fuente de verdad de qué roles
// existen: eso es la tabla `permisos_roles`, y `users.role` es un varchar con FK a
// ella. Lo que esta tupla sigue siendo —y por eso no se toca— es la lista de los
// doce códigos que el CÓDIGO conoce por su nombre, y la que da exhaustividad en
// compilación a los `Record<UserRole, …>` (ROLE_LABELS y ROLE_DEFAULT_PAGES; la tabla
// de roles por acción de Siigo se retiró con la HU #13423).
//
// Añadir aquí un rol nuevo NO lo crea: crearlo es insertar una fila (CF-03). Esta
// tupla solo crece cuando el código va a tratar ese rol por su nombre, y entonces
// hay que sembrar también su fila en `permisos_roles`.
//
// Para leer el rol de UN USUARIO usa `RoleCode`, no `UserRole`: puede ser un código
// que el administrador acaba de crear y que no tiene entrada en ninguna tabla de
// este archivo.
//
// Tupla canónica. UserRole y ALL_ROLES se derivan de aquí para que no puedan
// desincronizarse (antes vivían en 3 sitios con conteos distintos: 8/7/4).
export const USER_ROLES = [
  'admin',
  'proveedor',
  'transito',
  'compliance',
  'lider_pesv',
  'supervisor_flota',
  'conductor',
  'auditor',
  // FLITO (migración packages/ → Operaciones): gestor de impuestos (atado a un organismo).
  // El operador FLITO ES el admin (despliegue FLITO-only); gestor SOAT reutiliza `proveedor`;
  // auditoría reutiliza `auditor`. El antiguo rol `operaciones` se fusionó en `admin`.
  'gestor_impuestos',
  // FLITO Logística: mensajero de campo. Usa la PWA y solo ve su ruta asignada (CA-11).
  // Las tareas de Coordinador (armar/despachar actas, asignar rutas) las asume `admin`.
  'mensajero',
  // Finanzas: usuarios del área financiera (contabilidad, facturación, cobros). Hoy solo el reporte de costos.
  'financiera',
  // FLITO — Cliente (Feature #11912): usuario de una COMPAÑÍA cliente, no de la operación. Es el
  // primer rol del producto que no pertenece a FLIT: entra desde fuera, ve una sola pantalla
  // (`flito_soat`) y solo lo de su compañía. Esa atadura es obligatoria y va en la base
  // (`users.compania_id` + CHECK), no en este catálogo: un `cliente` sin compañía no debe existir,
  // y si existiera, `contextoSoat()` le devuelve cola vacía (ADR-0008 §3).
  // NO reabre el difunto rol `operaciones`: aquel era un superusuario del dominio y se fusionó en
  // `admin`; este es lo contrario, el rol más acotado del sistema.
  'cliente',
  // Torre de Control Gerencial (Épica #14590): lectura agregada para la gerencia. Ninguno de los dos muta
  // nada: ven las páginas de la Torre, consultan, exportan agregados y buscan una placa (sin PII del
  // comprador). Los umbrales solo los escribe `admin`. Sus filas en `permisos_roles` las siembra la 0303.
  'gerencia_comercial',
  'gerencia_general',
] as const;

export type UserRole = (typeof USER_ROLES)[number];

/**
 * El rol de un usuario TAL COMO VIAJA: el código de una fila de `permisos_roles` (HU #12169).
 *
 * Los doce de sistema (`UserRole`) siguen en el autocompletado; cualquier otro código es un rol que
 * creó el administrador y NO tiene entrada en ninguna tabla de este archivo. Un `Record<UserRole,…>`
 * NO se puede indexar con esto: usa `paginasPorDefecto()`.
 *
 * Honestidad sobre lo que este tipo NO da: `string & {}` mantiene el autocompletado sin cerrar el
 * tipo, pero no protege contra un literal mal escrito — `role === 'admn'` compila. Esa protección se
 * pierde con el catálogo editable y la recuperan la FK `users_role_fkey` (un código inventado no
 * entra en la base) y la validación contra el catálogo de `users.routes.ts` (ADR-0015 §Decisión 4).
 */
export type RoleCode = UserRole | (string & {});

// Roles asignables al crear/editar un usuario. Hoy = todos los roles del sistema
// (incluye `auditor`, que antes faltaba y volvía el rol inasignable por el producto).
export const ALL_ROLES = USER_ROLES;

// Etiqueta legible en español por rol. Capa de presentación; única fuente para la UI.
export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Administrador',
  compliance: 'Cumplimiento (LAFT)',
  transito: 'Tránsito',
  proveedor: 'Proveedor',
  lider_pesv: 'Líder PESV',
  supervisor_flota: 'Supervisor de flota',
  conductor: 'Conductor',
  auditor: 'Auditor (revisor fiscal)',
  gestor_impuestos: 'Gestor de Impuestos',
  mensajero: 'Mensajero',
  financiera: 'Financiera',
  // Etiqueta exacta del copy de UX (docs/ux/identidad-rol-cliente-y-soat-sin-tramite.md §1.4).
  cliente: 'Cliente',
  gerencia_comercial: 'Gerencia Comercial',
  gerencia_general: 'Gerencia General',
};

// ============================================================================
// Catálogo de páginas (slug → label visible)
// ============================================================================
export const PAGES = {
  dashboard: 'Tablero de control',
  // HU #13255 (Feature #13254): ver los datos propios y cambiar la contraseña propia. Fuera de
  // `ROLE_DEFAULT_PAGES`: la 0218 solo la reparte a `admin`; el resto la recibe desde el panel.
  perfil: 'Perfil',
  vehicles: 'Vehículos',
  clients: 'Clientes y proveedores',
  soat: 'SOAT',
  tramite: 'Trámite Digital',
  tax_reader: 'Lectura de Impuestos',
  drive: 'Google Drive',
  users: 'Usuarios',
  laft: 'Cumplimiento LAFT',
  laft_unusual: 'Operaciones inusuales',
  laft_trainings: 'Capacitaciones',
  laft_manual: 'LAFT — Manual SARLAFT',
  laft_oficial: 'LAFT — Oficial cumplimiento',
  laft_audit_plan: 'LAFT — Plan de auditorías',
  laft_dashboard: 'LAFT — Tablero',
  transito: 'Tránsito',
  transito_organismos: 'Organismos de tránsito',
  privacy: 'Privacidad y datos',
  fleet: 'Flota',
  // HU #13422 (ADR-0023): `maintenance` dejó de abrir nada —ninguna ruta del API ni ítem del menú la
  // pide— y cada ítem del menú Mantenimiento tiene su página, con el label LITERAL de `navItems.ts`.
  // Se conserva en el catálogo (con su reparto) hasta que se decida su retiro.
  maintenance: 'Mantenimiento',
  maintenance_inicio: 'Mantenimiento — Mantenimiento',
  maintenance_ordenes: 'Mantenimiento — Órdenes de trabajo',
  maintenance_indicadores: 'Mantenimiento — Indicadores mant.',
  // HU #13421 (ADR-0023): `pesv` dejó de ser «todo PESV» y es el ítem raíz del menú («Tablero PESV»);
  // cada ítem del menú PESV tiene su propia página, con el label LITERAL de `navItems.ts`.
  pesv: 'PESV — Tablero PESV',
  pesv_conductores: 'PESV — Conductores',
  pesv_capacitaciones: 'PESV — Capacitaciones',
  pesv_incidentes: 'PESV — Incidentes',
  pesv_siniestralidad: 'PESV — Estadística siniestros',
  pesv_checklists: 'PESV — Checklists',
  pesv_alcoholimetria: 'PESV — Alcoholimetría',
  pesv_emergencias: 'PESV — Emergencias',
  pesv_indicadores_operacion: 'PESV — Indicadores op.',
  pesv_politica: 'PESV — Política PSV',
  pesv_comite: 'PESV — Comité Seguridad Vial',
  pesv_plan: 'PESV — Plan Anual PESV',
  pesv_diagnostico: 'PESV — Diagnóstico PESV',
  pesv_tablero_ejecutivo: 'PESV — Tablero ejecutivo PESV',
  pesv_reportar_incidente: 'PESV — Reportar incidente',
  pesv_auditorias: 'PESV — Auditorías PESV',
  pesv_comunicaciones: 'PESV — Comunicaciones',
  pesv_contratistas: 'PESV — Contratistas',
  pesv_jornadas: 'PESV — Control Jornada (admin)',
  pesv_mi_jornada: 'PESV — Mi Jornada',
  pesv_rutas: 'PESV — Rutas operativas',
  pesv_pernocta: 'PESV — Zonas de pernocta',
  rndc: 'RNDC y manifiestos',
  rndc_admin: 'Catálogos RNDC',
  pesv_raci: 'PESV — Matriz RACI',
  pesv_normativa: 'PESV — Tracker normativo',
  pesv_retencion: 'PESV — Retención documental',
  // FLITO (migración packages/ → Operaciones). El resto son nuevos.
  //
  // El portal SOAT de FLITO (`/flito/soat`) TENÍA el slug `soat` prestado del módulo legacy
  // (`/soat`), porque para los tres titulares de esa llave —`admin`, `proveedor`, `auditor`— las dos
  // pantallas tienen la misma respuesta. Desde el Feature #11912 ya no: `cliente` es el primer rol
  // para el que la respuesta es opuesta (SÍ al portal, NO al legado), y una llave no puede dar dos
  // respuestas. Ver `flito_soat`, unas líneas más abajo, y ADR-0008 §4.
  flito_tramites: 'FLITO — Trámites',
  // Portal SOAT de FLITO (`/flito/soat`). Clave PROPIA desde el Feature #11912, y no la `soat` de
  // arriba, que sigue siendo la del módulo legacy (`/soat`, `Soat.tsx`).
  //
  // El precedente es el de `flito_comparendos`, `flito_conciliacion` y `siigo_credenciales`: el
  // permiso de página y la autoridad del router son dos puertas distintas. Aquí además son dos
  // PANTALLAS distintas bajo la misma llave, que es lo que deja de sostenerse en cuanto un rol
  // necesita entrar a una y no a la otra.
  //
  // El cambio es ADITIVO: `proveedor` y `auditor` reciben este slug ADEMÁS de `soat`, así que su
  // comportamiento no cambia (y la migración 0167 se lo materializa a quien tuviera `soat`
  // concedido a mano). El único que lo tiene SIN `soat` es `cliente`, y de ahí sale el AC4 de la
  // HU #11913 **por construcción**: no hay que escribir en ningún router una regla que nombre al
  // rol `cliente` para que el legado le quede cerrado — sencillamente no tiene la llave. Una regla
  // así sería una lista negra, y se rompería en silencio con el siguiente rol que reciba `soat`.
  flito_soat: 'FLITO — SOAT',
  flito_impuestos: 'FLITO — Impuestos',
  // Derechos de tránsito: lo que el organismo cobra por radicar (HU #10950/#10951).
  flito_derechos: 'FLITO — Derechos de tránsito',
  flito_revisiones: 'FLITO — Revisión OCR',
  flito_tablero: 'FLITO — Tablero',
  flito_bitacora: 'FLITO — Bitácora',
  // Épica #14712 (ADR-0060, adiris UX): bandeja de envío de soportes por correo. Clave PROPIA.
  // **NO** entra en `ROLE_DEFAULT_PAGES`: `admin` la obtiene por `Object.keys(PAGES)`.
  flito_envios: 'FLITO — Envío de soportes',
  // Épica #14712: config de envíos por compañía (entrada desde Clientes, como Tarifas). Sin fila en defaults.
  flito_envios_config: 'FLITO — Configuración de envíos',
  // Épica #14911 (ADR-0061): ficha «Cliente 360» de solo lectura (salud, alertas, operación, servicios). Sin fila en
  // `ROLE_DEFAULT_PAGES`: `admin` la obtiene por `Object.keys(PAGES)`; el resto, desde el panel de permisos.
  flito_clientes_360: 'FLITO — Cliente 360',
  // Épica #14911 (ADR-0061, PR b): informes a clientes (lista + «Nuevo informe») y sus modelos configurables. Sin
  // fila en `ROLE_DEFAULT_PAGES`: `admin` las obtiene por `Object.keys(PAGES)`; el resto, desde el panel de permisos.
  flito_informes: 'FLITO — Informes',
  flito_informes_modelos: 'FLITO — Modelos de informe',
  // Épica #15149 (ADR-0067): catálogo de Drives de secretarías (Google Drive y OneDrive). Sin fila en `ROLE_DEFAULT_PAGES`:
  // `admin` la obtiene por `Object.keys(PAGES)`; el resto, desde el panel de permisos (y la 0385 reconduce a quien ya
  // procesaba Drive de derechos).
  flito_drives_secretarias: 'FLITO — Drives y secretarías',
  // Épica #15202 (ADR-0069): tickets de soporte y su configuración. Sin fila en `ROLE_DEFAULT_PAGES`: `admin` las obtiene por
  // `Object.keys(PAGES)`; el resto, desde el panel de permisos. Las pantallas llegan en los PR 4 y 5.
  flito_tickets: 'FLITO — Soporte',
  flito_tickets_config: 'FLITO — Configuración de soporte',
  // FLITO Logística: consola de Operaciones (trazabilidad por documento, actas, despacho).
  flito_logistica: 'FLITO — Logística',
  // FLITO Logística — ruta del mensajero (PWA de campo, Fase 2): recogidas y entregas asignadas.
  flito_logistica_ruta: 'FLITO — Mi ruta (mensajero)',
  // Monitoreo de comparendos (Feature #11495, 17b): el visor de lo que SIMIT y los municipios
  // reportan de los NIT vigilados. Clave PROPIA y no una sub-vista de `flito_tramites`: quien opera
  // comparendos no tiene por qué entrar al resto del sistema, y ese es justo el permiso que esta
  // pantalla concede. NO se añade a `ROLE_DEFAULT_PAGES` en ninguna fila —`admin` la obtiene por
  // tenerlas todas—; en particular NO se le da a `auditor`, que sí entra al resto de FLITO en
  // lectura: el router de `/flito/comparendos` exige `admin` entero, así que darle la página sería
  // regalarle una pantalla que responde 403 en cada petición.
  flito_comparendos: 'FLITO — Comparendos',
  // Bolsas prepago del cliente (Feature #11120): saldo, movimientos, cierres y estado de cuenta de
  // los organismos. Es dinero, así que solo la ven Administración y Financiera — ni siquiera
  // auditoría, a diferencia del resto de vistas FLITO.
  flito_bolsas: 'FLITO — Bolsas prepago',
  // Conciliación de recaudo SOAT (Feature #11623): la carga del .xlsx del portal, el cuadre contra
  // lo emitido y el cierre con su comprobante. Es dinero de terceros, así que sigue el reparto de
  // `flito_bolsas` y NO el del resto de FLITO: solo Administración y Financiera. `auditor` queda
  // fuera a propósito —el router de `/flito/conciliacion` exige `admin`/`financiera` entero, y su
  // lectura del comprobante ya va por la ruta suya de `/flito/soat` (HU #11678)—.
  flito_conciliacion: 'FLITO — Conciliación',
  // Finanzas — reporte de costos por trámite (contabilidad / facturación / cobros).
  finanzas_reporte_costos: 'Finanzas — Reporte de costos',
  // Finanzas — gastos diarios por categoría (HU #12623/#12624): serie por día del evento y GMF
  // estimado. Página propia, sin reparto por defecto: la concede el admin desde el panel de roles.
  finanzas_gastos_diarios: 'Finanzas — Gastos diarios',
  // Facturación electrónica (Feature #11240): parametrización de la integración con Siigo —
  // catálogos, mapeo de conceptos a productos y configuración global de emisión. UNA sola clave
  // para toda la parametrización: son pantallas del mismo trabajo y de la misma persona, y
  // partirla obligaría a conceder dos permisos para completar una tarea.
  siigo_parametrizacion: 'Facturación electrónica — Parametrización',
  // Facturación electrónica (Feature #11244): la pantalla de OPERACIÓN — bandeja de facturas,
  // línea de tiempo de cada una y las acciones de emitir, reintentar, reenviar o corregir.
  // Clave PROPIA y distinta de `siigo_parametrizacion` y de `finanzas_reporte_costos` a propósito:
  // parametrizar es decidir cómo se factura (se hace una vez y casi no se toca), operar es empujar
  // facturas todos los días, y el reporte de costos es otro trabajo con otra audiencia. Unirlas
  // obligaría a conceder la operación diaria a quien solo debe parametrizar, o al revés.
  siigo_operacion: 'Facturación electrónica — Operación',
  // Parametrización — configurador de tarifas (Feature #12365, HU #12375): el cuadro de valores por
  // compañía y el historial de vigencias de cada concepto. Clave PROPIA y en «Finanzas», no en el
  // grupo FLITO: las tarifas son de donde salen los valores del reporte de costos y quien las fija
  // es Financiera. Mismo reparto que las operaciones `parametrizacion.tarifas.*` que la pantalla
  // consume (0182): `admin` y `financiera`. `auditor` queda fuera a propósito —la 0182 le retiró
  // `parametrizacion.tarifas.listar` (AC16 de la HU #12373)— y concederle la página sería regalarle
  // una pantalla que responde 403 en cada petición.
  flito_tarifas: 'Finanzas — Tarifas',
  // Parametrización — catálogo de servicios adicionales (Feature #12540, HU #12542): los tipos de
  // servicio (nombre, descripción, valor) que la operación cobrará sobre un trámite. Clave PROPIA y
  // en «Finanzas», junto a `flito_tarifas`, por el mismo motivo: es la parte comercial y quien fija
  // el valor es Financiera. Mismo reparto que las operaciones `parametrizacion.servicios_adicionales.*`
  // que la pantalla consume (0191): `admin` y `financiera`. `auditor` queda fuera a propósito —la
  // 0191 no le concede ni `parametrizacion.servicios_adicionales.listar`— y concederle la página
  // sería regalarle una pantalla que responde 403 en cada petición.
  flito_servicios_adicionales: 'Finanzas — Servicios adicionales',
  // Épica #12245, HU #12611 — la puerta universal de comprobantes (cola, carga, detalle, releer).
  // En «Finanzas» porque quien carga y asocia comprobantes es el área financiera; admin la recibe
  // como todas. La página nace con su migración de siembra (0198), como las dos anteriores.
  flito_comprobantes: 'Finanzas — Comprobantes',
  // Épica #15147 (ADR-0066): conexión del buzón Outlook y remitentes de la ingesta de comprobantes. Sin fila en
  // `ROLE_DEFAULT_PAGES`: `admin` la obtiene por `Object.keys(PAGES)`; el resto, desde el panel de permisos.
  flito_comprobantes_outlook: 'Finanzas — Comprobantes desde Outlook',
  // Facturación electrónica (HU #11890): las CREDENCIALES de la integración — con qué usuario se
  // conecta FLITO a Siigo en cada ambiente, y la prueba de conexión.
  //
  // Clave PROPIA, y **NO se añade a ninguna fila de `ROLE_DEFAULT_PAGES`**: `admin` la obtiene por
  // `Object.keys(PAGES)` y nadie más debe tenerla. El precedente literal es `flito_comparendos`:
  // `credenciales.routes.ts` monta `authMiddleware, requireRole('admin')` sobre las CUATRO
  // operaciones —listar incluida—, así que conceder la página a `financiera` o a `auditor` sería
  // regalarles una pantalla que responde 403 en cada petición. El permiso de página y la autoridad
  // del router son dos puertas distintas, y aquí solo se puede abrir una.
  siigo_credenciales: 'Facturación electrónica — Credenciales',
  // Roles y permisos (Feature #12072, HU #12085): el panel de administración del motor de permisos —
  // el cuadro rol × función, la creación de roles y su mantenimiento. Clave PROPIA en «Administración»
  // y, como `siigo_credenciales`, **NO se añade a ninguna fila de `ROLE_DEFAULT_PAGES`**: `admin` la
  // obtiene por el catálogo (`rolesQueConcedenLaPagina` → `['admin']`) y nadie más la recibe por
  // defecto. Las siete operaciones `permisos.*` que la pantalla consume (0186) son solo de `admin`;
  // conceder la página a otro rol sería regalarle una pantalla que responde 403 en cada petición.
  // Lo siembra la 0187 (`pagina.roles_permisos`, reparto `admin`).
  roles_permisos: 'Roles y permisos',
  // HU #13588 (P-37, decisión de David del 2026-10-15): «Rendimiento» (`/admin/rendimiento`, el resumen RUM)
  // pasa a ser ítem de Administración y concede `rum.resumen.ver`, que deja de ser un permiso suelto. Lo
  // siembra la 0240 (a quien hoy tiene `rum.resumen.ver`, más `admin` como toda página); la pantalla la gatea
  // la HU FRONTEND #13589. Sin fila en `ROLE_DEFAULT_PAGES`.
  admin_rendimiento: 'Rendimiento',
  // HU #13941 (decisión de David, 2026-10-24): Dr. Flit, el panel de ayuda y soporte. Ítem de General con
  // cuatro acciones (ver manuales, IA, consulta de gestión, radicar soporte) que el API exige por ruta. Lo
  // siembra la 0254: todos los roles con el ítem + «ver manuales», `admin` con las cuatro. No es una ruta
  // de la web (el panel flota sobre todas): sin fila en `ROLE_DEFAULT_PAGES`.
  flito_dr_flit: 'Dr. Flit',
  // Torre de Control Gerencial (Épica #14590): cuatro tableros, el Explorador y los umbrales. Ítems del árbol
  // nacidos en la 0303 (General y, los umbrales, Administración); cada uno con su acción, que es la operación
  // que exige su ruta (`torre.*`).
  torre_360: 'Torre · Vista 360°',
  torre_comercial: 'Torre · Comercial',
  torre_operativa: 'Torre · Operativa',
  torre_financiera: 'Torre · Financiera',
  torre_explorador: 'Torre · Explorador',
  torre_umbrales: 'Torre · Umbrales',
  // Detalle universal (ADR-0047, B1): los registros detrás de cada cifra. No es pestaña; lo siembra su migración.
  torre_detalle: 'Torre · Detalle',
  // Productos (B3): SOAT, impuestos y derechos; lo siembra su migración (0308).
  torre_productos: 'Torre · Productos',
  // Logística (B4): traslados y entregas; lo siembra su migración (0309).
  torre_logistica: 'Torre · Logística',
  // Ayuda FLITO (HU #11893): contenedor del índice in-app. El slug existe SOLO para el label de
  // NoAccess y el ítem de nav. NO entra en `PAGE_GROUPS` (Users no debe ofrecer concederlo a mano)
  // ni en ninguna fila de `ROLE_DEFAULT_PAGES`: la visibilidad es derivada (`hasPage` de ≥1 slug
  // del catálogo de fichas). `admin` lo obtiene por `Object.keys(PAGES)`, pero el gate de ruta
  // NO usa `hasPage(..., 'flito_ayuda')` — eso dejaría la pantalla solo al admin.
  // La clave `siigo_credenciales` de su catálogo de ayuda se lista solo si `user.role === 'admin'`;
  // el PageSlug lo añadió la HU #11890, justo encima.
  flito_ayuda: 'Ayuda FLITO',
  // Épica #14548 (ADR-0051): visor de solo lectura de los registros de consumo de IA (Administración, orden 70).
  ia_consumo: 'Consumo de IA',
  // Épica #14596, bloque 6 (D7, decisión de David del 2026-12-03): «Procesos automáticos» (`/admin/procesos-automaticos`),
  // los interruptores del detector RUNT y de la verificación de vigencia SOAT, que salen de Trámites › Sincronización.
  // Ítem de Administración (orden 80) con dos acciones (ver y configurar) que el API exige por ruta. Lo siembra la 0336:
  // `admin` y quien hoy tiene `tramites.sincronizacion.configurar`. Sin fila en `ROLE_DEFAULT_PAGES`.
  procesos_automaticos: 'Procesos automáticos',
} as const satisfies Record<string, string>;

export type PageSlug = keyof typeof PAGES;

/**
 * HU #13421 (ADR-0023): las páginas de los ítems del menú PESV que antes compartían `pesv`, en el
 * orden del menú. Quien tenía `pesv` por defecto las tiene todas (paridad); la base real la da la
 * copia viva de la migración, no esta lista.
 */
export const PAGINAS_PESV_POR_ITEM = [
  'pesv_conductores', 'pesv_capacitaciones', 'pesv_incidentes', 'pesv_siniestralidad', 'pesv_checklists',
  'pesv_alcoholimetria', 'pesv_emergencias', 'pesv_indicadores_operacion', 'pesv_politica', 'pesv_comite',
  'pesv_plan', 'pesv_diagnostico', 'pesv_tablero_ejecutivo', 'pesv_reportar_incidente', 'pesv_auditorias',
  'pesv_comunicaciones', 'pesv_contratistas', 'pesv_jornadas', 'pesv_mi_jornada', 'pesv_rutas', 'pesv_pernocta',
] as const satisfies readonly PageSlug[];

/**
 * HU #13422 (ADR-0023): las páginas de los ítems del menú Mantenimiento que antes compartían
 * `maintenance`, en el orden del menú. Misma regla que `PAGINAS_PESV_POR_ITEM`.
 */
export const PAGINAS_MANTENIMIENTO_POR_ITEM = [
  'maintenance_inicio', 'maintenance_ordenes', 'maintenance_indicadores',
] as const satisfies readonly PageSlug[];

export const PAGE_GROUPS: { label: string; pages: PageSlug[] }[] = [
  { label: 'General', pages: ['dashboard', 'perfil', 'flito_dr_flit'] },
  { label: 'Operaciones', pages: ['vehicles', 'soat', 'tramite', 'tax_reader', 'transito', 'drive'] },
  { label: 'Flota', pages: ['fleet'] },
  { label: 'Mantenimiento', pages: ['maintenance', ...PAGINAS_MANTENIMIENTO_POR_ITEM] },
  { label: 'PESV', pages: ['pesv', ...PAGINAS_PESV_POR_ITEM, 'pesv_raci', 'pesv_normativa', 'pesv_retencion'] },
  { label: 'RNDC', pages: ['rndc', 'rndc_admin'] },
  { label: 'Cumplimiento LAFT', pages: ['laft', 'laft_unusual', 'laft_trainings', 'laft_manual', 'laft_oficial', 'laft_audit_plan', 'laft_dashboard'] },
  { label: 'Tránsito', pages: ['transito', 'transito_organismos'] },
  // El portal FLITO lista `flito_soat` y NO `soat`: aquella clave es la del módulo legacy, que ya
  // aparece arriba en «Operaciones». Hasta el Feature #11912 la misma clave salía en los dos
  // grupos —una rareza que nadie sabía explicar— porque el portal la tenía prestada.
  { label: 'FLITO (SOAT e Impuestos)', pages: ['flito_tramites', 'flito_soat', 'flito_impuestos', 'flito_derechos', 'flito_revisiones', 'clients', 'flito_tablero', 'flito_bitacora', 'flito_envios', 'flito_envios_config', 'flito_clientes_360', 'flito_informes', 'flito_informes_modelos', 'flito_drives_secretarias', 'flito_tickets', 'flito_tickets_config', 'flito_logistica', 'flito_logistica_ruta', 'flito_bolsas', 'flito_comparendos', 'flito_conciliacion'] },
  { label: 'Finanzas', pages: ['finanzas_reporte_costos', 'finanzas_gastos_diarios', 'siigo_parametrizacion', 'siigo_operacion', 'flito_tarifas', 'flito_servicios_adicionales', 'flito_comprobantes', 'flito_comprobantes_outlook'] },
  { label: 'Torre de Control', pages: ['torre_360', 'torre_comercial', 'torre_operativa', 'torre_financiera', 'torre_explorador', 'torre_detalle', 'torre_productos', 'torre_logistica'] },
  { label: 'Administración', pages: ['users', 'privacy', 'siigo_credenciales', 'roles_permisos', 'admin_rendimiento', 'torre_umbrales', 'ia_consumo', 'procesos_automaticos'] },
];

// ============================================================================
// Permisos por defecto por rol — base que se UNE con allowedPages del usuario.
//
// Aquí decía «Admin tiene acceso a TODO independiente del campo allowed_pages», y desde la HU #12081
// es FALSO: esa frase describía el comodín que el AC4 retiró. `admin` ya no tiene fila en esta tabla
// —el objeto de abajo es total sobre los otros once y volver a escribir `admin:` no compila— y sus 43
// páginas se las da el reparto sembrado en `permisos_rol_funcion`, una a una. El acceso total pasó de
// ser una rama del programa a ser configuración (CF-13, RN-A1, ADR-0015 §Decisión 4).
//
// Quien las resuelve en el servidor es `paginasEfectivasDeUsuario` (apps/api/src/shared/
// permisos-efectivos.ts); esta tabla es lo que el navegador conoce, y el navegador ya no sabe nada
// especial de `admin`.
// ============================================================================
const DEFAULTS_POR_ROL: Record<Exclude<UserRole, 'admin'>, readonly PageSlug[]> = {
  compliance: ['dashboard', 'laft', 'laft_unusual', 'laft_trainings', 'laft_manual', 'laft_oficial', 'laft_audit_plan', 'laft_dashboard', 'privacy', 'pesv', ...PAGINAS_PESV_POR_ITEM, 'pesv_raci', 'pesv_normativa', 'pesv_retencion'],
  // Líder PESV: gestión completa del PESV pero NO acceso a SOAT/RNDC/LAFT.
  lider_pesv: ['dashboard', 'pesv', ...PAGINAS_PESV_POR_ITEM, 'fleet', 'maintenance', ...PAGINAS_MANTENIMIENTO_POR_ITEM, 'pesv_raci', 'pesv_normativa', 'pesv_retencion'],
  // Supervisor de flota: ve flota+PESV+mantenimiento, opera incidentes/checklists.
  supervisor_flota: ['dashboard', 'pesv', ...PAGINAS_PESV_POR_ITEM, 'fleet', 'maintenance', ...PAGINAS_MANTENIMIENTO_POR_ITEM, 'vehicles'],
  // Conductor: ve solo su jornada propia + reporta incidentes desde móvil.
  conductor: ['dashboard', 'pesv', ...PAGINAS_PESV_POR_ITEM],
  transito: ['dashboard', 'transito'],
  // Proveedor = Gestor SOAT de FLITO: ve su cola SOAT (filtrada por proveedor en el servidor).
  // `flito_soat` se SUMA a `soat` (Feature #11912): conserva las dos pantallas que ya abría, así
  // que para él este cambio es cero. Quitarle `soat` sería otra HU y otra discusión.
  proveedor: ['dashboard', 'soat', 'flito_soat'],
  // Auditor: read-only LAFT + vistas FLITO de solo lectura (migración D-2). No se le
  // incluye en ningún requireRole de mutación FLITO — solo lectura.
  auditor: ['dashboard', 'laft_manual', 'laft_oficial', 'laft_audit_plan', 'laft_dashboard',
    // `flito_soat` se SUMA a `soat` (Feature #11912) por lo mismo que en `proveedor`: aditivo, para
    // que el auditor siga leyendo exactamente las dos pantallas que leía.
    'flito_tramites', 'soat', 'flito_soat', 'flito_impuestos', 'flito_derechos', 'flito_revisiones', 'clients', 'flito_tablero', 'flito_bitacora', 'flito_logistica',
    // El reporte de costos consolida datos que el auditor ya ve uno a uno (SOAT, impuestos,
    // derechos). Negarle la vista agregada no protegía nada: solo le obligaba a reconstruirla.
    'finanzas_reporte_costos',
    // Parametrización de facturación electrónica: el backend concede lectura a `auditor` en las
    // tres rutas (mapeo, configuración y compuerta) porque ver la parametrización que respalda una
    // factura emitida es parte de auditar. La pantalla no le deja escribir nada.
    'siigo_parametrizacion',
    // Operación de facturación electrónica: VER la bandeja, la línea de tiempo y el estado de cada
    // factura es exactamente lo que audita un revisor fiscal. Las acciones que mueven una factura
    // (emitir, reintentar, corregir…) le están negadas en el servidor por la tabla de
    // `siigo.permisos.ts`, que solo le concede `consultar`. Ver y operar no son el mismo permiso.
    'siigo_operacion',
    // HU #12171 — el historial de cambios de usuarios, roles y permisos vive en la pantalla de
    // usuarios y el auditor tiene que poder abrirlo (AC3). La PÁGINA sí; las operaciones de listar
    // usuarios y ver el resumen NO (son PII de todo el censo, AC4): la 0185 le siembra solo
    // `usuarios.auditoria.ver` y `usuarios.auditoria.filtrar`, y la pantalla le monta solo el historial.
    'users',
    // Torre de Control (Épica #14590, 0303): los cuatro tableros, el Explorador (sin exportar) y ver los umbrales.
    'torre_360', 'torre_comercial', 'torre_operativa', 'torre_financiera', 'torre_explorador', 'torre_umbrales', 'torre_detalle',
    'torre_productos', 'torre_logistica'],
  // FLITO — el operador del dominio ES el admin (despliegue FLITO-only): admin ya obtiene TODAS
  // las páginas arriba, así que no hay una fila `operaciones` aparte.
  // FLITO — Gestor de Impuestos: solo su portal (filtrado por organismo en el servidor).
  gestor_impuestos: ['dashboard', 'flito_impuestos'],
  // FLITO Logística — Mensajero: su ruta de campo (PWA). No accede a la consola de Operaciones.
  mensajero: ['dashboard', 'flito_logistica_ruta'],
  // Finanzas — usuarios financieros: el reporte de costos y la administración comercial del
  // cliente (sus tarifas), que es de donde salen los valores de ese reporte. Los derechos de
  // tránsito NO son suyos: los gestiona Operaciones, que es quien carga los recibos.
  // Las bolsas prepago SÍ son suyas: es el dinero del cliente que Financiera recarga, mueve y
  // cierra. El backend (`/flito/bolsas`) solo admite admin y financiera, así que la página va aquí
  // y NO en `auditor`, que en el resto de FLITO lee todo pero de los movimientos crudos queda fuera.
  // La parametrización de facturación electrónica es suya: `financiera` es quien FIRMA la
  // confirmación de contabilidad de cada concepto (AC8 de la HU #11282). Ve la pantalla completa,
  // pero el backend solo le admite el endpoint de confirmar; el resto de la edición es de `admin`.
  // La operación de facturación electrónica también es suya: `financiera` es quien emite, reintenta
  // y corrige el día a día (valor conservador de hoy en `siigo.permisos.ts`: escritura para `admin`
  // y `financiera`). Si mañana se decide que solo emite `admin`, se edita esa tabla y esta línea.
  // La conciliación del recaudo SOAT es suya por el mismo motivo que las bolsas: es plata del
  // cliente que Financiera cuadra y cierra. El router de `/flito/conciliacion` solo admite
  // `admin` y `financiera` (CF-08), así que la página va aquí y NO en `auditor`.
  // El configurador de tarifas (HU #12375) es suyo por lo mismo que `clients`: fijar el valor de cada
  // concepto es la administración comercial del cliente, y el router de `parametrizacion.tarifas.*`
  // ya le admite (0182). Si esta línea no está, el catálogo del código diría «solo admin» y la
  // migración 0184 que la siembra a `financiera` chocaría con la paridad de migracion-0179.test.ts.
  // El catálogo de servicios adicionales (HU #12542) va aquí por lo mismo que las tarifas: la 0191
  // reparte `parametrizacion.servicios_adicionales.*` a `admin` y `financiera`, y la 0192 siembra la
  // página a los mismos dos roles; sin esta línea la paridad con el catálogo del código se rompe.
  financiera: ['dashboard', 'finanzas_reporte_costos', 'clients', 'flito_bolsas', 'flito_conciliacion', 'siigo_parametrizacion', 'siigo_operacion', 'flito_tarifas', 'flito_servicios_adicionales', 'flito_comprobantes',
    // Torre de Control (Épica #14590, 0303): su tablero y el Explorador.
    'torre_financiera', 'torre_explorador', 'torre_detalle'],
  // FLITO — Cliente (Feature #11912): UNA sola página, y a propósito SIN `dashboard`.
  //
  // El tablero es de la operación: consolida trámites, SOAT e impuestos de TODAS las compañías, así
  // que dárselo sería enseñarle lo ajeno o mantener una segunda versión filtrada del tablero. La
  // consecuencia es que el `cliente` no tiene página de inicio, y eso NO se tapa aquí: lo resuelve
  // `rutaInicio(user)` en el web, que manda a la primera página permitida (ADR-0008 §4-C).
  //
  // Tampoco lleva `soat`: esa es la del módulo legacy y es justo la llave que el AC4 de la HU
  // #11913 le niega. Esto se aparta de una línea del refinamiento —que decía `['soat']`— y la
  // desviación está razonada y aceptada en el ADR-0008 §4.
  cliente: ['flito_soat'],
  // Torre de Control (Épica #14590): SOLO páginas de la Torre, y a propósito sin `dashboard` (el tablero de la
  // operación lista trámites de todas las compañías; su inicio es la primera página permitida, como `cliente`).
  // Sin datos del titular, sin usuarios, sin mutaciones. La 0303 siembra lo mismo y además sus acciones.
  gerencia_comercial: ['torre_comercial', 'torre_explorador', 'torre_detalle'],
  gerencia_general: ['torre_360', 'torre_comercial', 'torre_operativa', 'torre_financiera', 'torre_explorador', 'torre_umbrales', 'torre_detalle',
    'torre_productos', 'torre_logistica'],
};

/**
 * Páginas por defecto de cada rol de sistema. **PARCIAL, y `admin` NO tiene fila** (HU #12081, AC4).
 *
 * Hasta la 0179 la primera entrada era `admin: Object.keys(PAGES)`, y era uno de los DOS atajos que
 * le daban todo. Los dos se retiran juntos —este y el `role === 'admin'` de `getEffectivePages`—
 * porque retirar solo uno no cambia nada: el otro se lo vuelve a dar. Quien repone sus páginas es el
 * reparto sembrado en `permisos_rol_funcion`, donde `admin` tiene las 43 marcadas UNA A UNA: el
 * acceso total pasa a ser configuración y no una rama cableada (CF-13, RN-A1, ADR-0015 §Decisión 4).
 *
 * El tipo es `Partial<Record<UserRole, …>>` de cara afuera, pero el objeto de dentro es total sobre
 * `Exclude<UserRole, 'admin'>`: los otros once siguen dando error de compilación si a un rol nuevo
 * se le olvida su fila, y volver a escribir `admin:` aquí tampoco compila. Esa es la única parte de
 * esta decisión que el tipo puede sostener.
 *
 * OJO — quien lee esto en el SERVIDOR no debe usarlo para resolver las páginas de un usuario: eso es
 * `paginasEfectivasDeUsuario()` (apps/api/src/shared/permisos-efectivos.ts), que las lee de la base.
 * Esta tabla es lo que el navegador conoce, y el navegador no sabe nada de `admin` desde esta HU.
 */
export const ROLE_DEFAULT_PAGES: Partial<Record<UserRole, readonly PageSlug[]>> = DEFAULTS_POR_ROL;

// Helpers de permisos PESV: en endpoints de gestión PESV, lider_pesv tiene los mismos
// derechos que admin. Para el resto del sistema, sigue siendo rol limitado.
export const PESV_ADMIN_ROLES: readonly UserRole[] = ['admin', 'lider_pesv'];
// Para inspecciones/checklists/incidentes el supervisor_flota también puede mutar.
export const FLEET_OPS_ROLES: readonly UserRole[] = ['admin', 'lider_pesv', 'supervisor_flota'];

export function isValidPage(slug: string): slug is PageSlug {
  return slug in PAGES;
}

/**
 * Páginas por defecto del rol (HU #12169). Un rol que creó el administrador no tiene fila en
 * `ROLE_DEFAULT_PAGES`, y entonces son `[]`: sus páginas serán exactamente sus `allowedPages`, ni una
 * más. El fallo por defecto es «no ve nada» —la misma dirección que el `return null` de
 * `contextoSoat()` (ADR-0008 §3)—: un rol nuevo nace sin pantallas y el admin le concede, nunca al revés.
 *
 * Encapsula la indexación porque `ROLE_DEFAULT_PAGES` es total sobre `UserRole` y un `RoleCode` no es
 * indexable con seguridad: el `?? []` de aquí era código muerto hasta esta HU y ahora hace su trabajo.
 */
export function paginasPorDefecto(role: RoleCode): readonly PageSlug[] {
  return (ROLE_DEFAULT_PAGES as Record<string, readonly PageSlug[] | undefined>)[role] ?? [];
}

/**
 * Combina los defaults del rol con las páginas personalizadas del usuario.
 * Admin siempre obtiene TODO. Otros roles: union(rol_defaults, user.allowedPages válidas).
 *
 * `role` es `RoleCode` desde la HU #12169: puede ser un rol creado por el administrador, que aporta
 * `[]` de defaults.
 *
 * **YA NO HAY COMODÍN DE `admin`** (HU #12081, AC4). Aquí vivía `if (user.role === 'admin') return
 * Object.keys(PAGES)`, el segundo de los dos atajos cableados; el otro era su fila en
 * `ROLE_DEFAULT_PAGES`. Los dos se retiraron a la vez que la migración 0179 sembró sus 43 páginas
 * una a una en `permisos_rol_funcion`.
 *
 * La consecuencia práctica, y hay que saberla: para `admin` esta función devuelve exactamente sus
 * `allowedPages`. En el navegador eso basta porque el sobre de `/login` y `/me` trae ya la lista
 * RESUELTA CONTRA LA BASE (`paginasEfectivasDeUsuario`), no la columna cruda. Llamar a esta función
 * en el servidor con la fila pelada de `users` para decidir si un admin entra a algo devolvería `[]`.
 *
 * **La SPA ya no la llama** (HU #12087): `effectivePages` del web devuelve exactamente lo que trae
 * `/me` (resuelto contra la base), sin unir los defaults compilados. Unirlos volvía a pintar en el
 * menú una página que el administrador quitó del cuadro del rol o revocó al usuario. Esta función
 * queda como el oráculo de catálogo en tiempo de compilación que usan el seed (`catalogo.ts`) y los
 * tests de paridad; su cuerpo no cambia.
 */
export function getEffectivePages(user: { role: RoleCode; allowedPages?: string[] | null }): PageSlug[] {
  const fromRole = paginasPorDefecto(user.role);
  const fromUser = (user.allowedPages ?? []).filter(isValidPage);
  return Array.from(new Set([...fromRole, ...fromUser]));
}
