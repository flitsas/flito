// HU #12083 — El lado «motor» del test de paridad: lo que las migraciones SEMBRARON, leído del SQL.
//
// Parsea los bloques `INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo) VALUES …` de la
// 0179 y de la 0181 sin base de datos. Es una fuente INDEPENDIENTE de la foto (`inventario.generado.ts`)
// y del catálogo: si alguien borra una fila del seed, aquí desaparece y el motor de la paridad dice
// NO donde la foto dice SÍ (mutación nombrada del AC8). Las migraciones son texto congelado: una
// aplicada no se edita, así que este lector no tiene que seguir a nadie.
//
// Ya NO es solo aditivo (HU #12373): la 0182 RETIRA `parametrizacion.tarifas.borrar` y le quita al
// auditor `parametrizacion.tarifas.listar`. Los `DELETE … WHERE (rol_codigo, funcion_codigo) IN (…)` y
// `DELETE FROM permisos_funciones WHERE codigo IN (…)` se pliegan en orden de archivo sobre lo sembrado,
// igual que los haría Postgres. `leerRetirosSembrados()` devuelve lo retirado, para que el test de la
// 0179 pueda distinguir «esta fila ya no la genera nadie» de «esta fila la retiró una migración».
//
// Tercer verbo desde la HU #12716: la 0205 REAGRUPA (`UPDATE permisos_funciones AS f SET modulo =
// v.modulo FROM (VALUES …) AS v(codigo, modulo) …`). Se pliega como cambio de `modulo` sobre la fila
// ya sembrada —un UPDATE sobre un código no sembrado es error de orden, no se ignora— y
// `leerReagrupacionesSembradas()` devuelve el mapa `codigo → modulo` para que el test de la 0179 sepa
// qué migración cambió el módulo de una fila suya. Solo se reconoce ESA forma canónica: un UPDATE
// escrito de otra manera no se plegaría y la paridad contra lo generado saldría en rojo.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { USER_ROLES } from '@operaciones/shared-types';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRACIONES = path.resolve(__dirname, '../../src/db/migrations');

/** Las migraciones que siembran, retiran o reagrupan funciones y reparto, en orden de aplicación. */
// Una migración por línea: dos ramas que añaden la suya no deben conflictar.
export const MIGRACIONES_CON_REPARTO = [
  '0179_permisos_modelo.sql',
  '0181_permisos_reconduccion.sql',
  '0182_tarifas_vigencias.sql',
  '0184_pagina_flito_tarifas.sql',
  '0185_permisos_auditoria.sql',
  '0186_permisos_roles_mantenimiento.sql',
  '0187_pagina_roles_permisos.sql',
  '0190_users_baja_logica.sql',
  '0191_servicios_adicionales_tipos.sql',
  '0192_pagina_flito_servicios_adicionales.sql',
  '0193_tramite_servicios_adicionales.sql',
  '0197_permiso_recibo_caja.sql',
  '0198_flito_comprobantes.sql',
  '0199_tramite_viajes_logistica.sql',
  '0200_pagina_finanzas_gastos_diarios.sql',
  '0201_comprobantes_aplicar.sql',
  '0202_comprobantes_diferencia.sql',
  '0203_permiso_excel_exportar_pago.sql',
  '0205_permisos_reagrupar_modulos.sql',
  '0208_flito_impuestos_direccion_factura.sql',
  '0211_permisos_soat_incompletas.sql',
  '0212_permiso_soat_reintentar_runt.sql',
  '0214_flit2_acceso.sql',
  '0217_sync_interruptor_fuente.sql',
  '0218_pagina_perfil.sql',
  '0220_permiso_impuestos_recibos_reemplazar.sql',
  '0222_flito_soportes_documentos_adicionales_soat.sql',
  '0223_flito_soportes_documentos_adicionales_carga_eliminar.sql',
  '0227_permisos_pesv_por_item.sql', // HU #13421 (ADR-0023); la 0226 de la HU #13424 no siembra en forma parseable
  '0228_permiso_logistica_operar_ajenas.sql', // HU #13425
  '0229_permisos_operacion_por_item.sql', // HU #13422 (ADR-0023)
  '0230_permisos_sensibles_por_permiso.sql', // HU #13423 (ADR-0023)
  '0232_permisos_arbol_gestion_siembra.sql', // HU #12873 (ADR-0025): acciones de Gestión y Tránsito
  '0233_permisos_arbol_gestion_reparto.sql', // HU #12873: regla «todos» + retiro de lo absorbido
  '0234_permisos_arbol_finanzas_siembra.sql', // HU #13427: acciones de Finanzas e Integración con Siigo
  '0235_permisos_arbol_finanzas_reparto.sql', // HU #13427: regla «todos»/«alguna» + retiro (incluido el transitorio de Siigo)
  '0236_permisos_arbol_administracion_siembra.sql', // HU #13428: acciones de Administración, Clientes, Bitácora, Tablero y Perfil
  '0237_permisos_arbol_administracion_reparto.sql', // HU #13428: regla «todos»/«alguna», reparto universal de Perfil (P-22) + retiro
  '0238_permisos_arbol_legado_siembra.sql', // HU #13429: elementos `menu.*`, cadena de las páginas y «Administrar» de PESV
  '0239_permisos_arbol_legado_reparto.sql', // HU #13429: «Administrar» PESV (A1), cadena de roles y retiro del legado
  '0240_permisos_sueltos_a_su_item.sql', // HU #13588: ítem «Rendimiento» (copia de `rum.resumen.ver`) y retiro de los 5 sueltos
  '0243_permisos_retirar_sync_lanzar.sql', // HU #13631: retiro de `sync.sync.lanzar` (sincronización manual de FLIT 1)
  '0248_flito_bolsas_documentos.sql', // HU #13889 (ADR-0028): acciones del expediente documental, solo a `admin`
  '0254_flito_dr_flit_permiso_funciones.sql', // HU #13941: ítem Dr. Flit + 4 acciones; universal «ver manuales», `admin` las 4
  '0255_permisos_clientes_activar_desactivar.sql', // HU #13945: «Activar o desactivar clientes», exclusiva de `admin`
  '0258_permisos_clientes_eliminar.sql', // HU #13954: «Eliminar clientes», exclusiva de `admin`
  '0261_permisos_proveedores_soat_estado.sql', // HU #13958: «Activar o desactivar proveedores», exclusiva de `admin`
  '0263_permisos_proveedores_eliminar.sql', // HU #13960: «Eliminar proveedores», exclusiva de `admin`
  '0262_flito_soat_canal_por_proveedor.sql', // HU #13967: renombre de `accion.clientes.soat_sin_tramite`
  '0281_flito_logistica_permiso_ver_documento_firmante.sql', // HU #14110: operación nueva de logística (PII), solo a `admin`
  '0282_flito_logistica_permiso_resolver_tramite.sql', // HU #14143: resolver el trámite de una LT pendiente, solo a `admin`
  '0283_flito_logistica_permiso_traslado_registrar.sql', // HU #14114: registrar viaje a cliente; solo admin
  '0284_flito_logistica_permiso_traslado_anular.sql', // HU #14115: anular viaje registrado; solo admin
  '0285_flito_logistica_motivos_permiso.sql', // HU #14119: catálogo de motivos de llegada a FLIT; solo admin
  '0286_flito_logistica_permiso_firmar_flit.sql', // HU #14122: firmar la llegada a FLIT; solo admin
  '0294_flito_proveedores_permiso_historial.sql', // HU #14335: historial de un proveedor; admin y auditor
  '0297_flito_logistica_permiso_dejar_pendiente.sql', // HU #14348: dejar una LT pendiente al escanear; solo admin
  '0299_permisos_rol_proveedor_logistica.sql', // ADR-0040 (HU #14351, #14353): el rol proveedor trae el perfil Coordinador de logística
  '0274_flito_impuesto_certificacion_directa.sql', // Certificar impuesto sin trámite: acción solo a admin
  '0303_flito_torre_fundacion.sql', // Épica #14590: Torre de Control — 6 ítems + 9 acciones; roles gerencia_* (con lo universal)
  '0305_flito_vistas_columnas.sql', // Épica #14560 (ADR-0045): administrar vistas de columnas; acción solo a admin
  '0307_flito_torre_detalle_permisos.sql', // ADR-0047 (Épica #14590, B1): ítem «Torre · Detalle» + ver/exportar (el auditor no exporta)
  '0308_flito_torre_productos.sql', // Épica #14590 (B3): ítem «Torre · Productos» + ver (los roles que ven Operativa) y su umbral
  '0309_flito_torre_logistica.sql', // Épica #14590 (B4): ítem «Torre · Logística» + ver (el reparto de Productos) y su umbral
  '0310_flito_torre_equipo.sql', // Épica #14590 (B5): acción «Ver la operación del equipo» (solo gerencia_general y admin)
  '0315_flito_menu_por_areas.sql', // Épica #14678 (ADR-0048): menú por áreas — 4 elementos nuevos, re-padre y su elemento al rol
  '0316_flito_menu_areas_proximamente.sql', // Épica #14678 PR 4: las 5 áreas sin pantallas, sin marca para ningún rol
  '0321_flito_ia_consumo_permisos.sql', // Épica #14548 (ADR-0051): visor de consumo de IA (ítem y tres acciones; solo admin)
  '0324_permiso_tramites_soportes_cambiar.sql', // Épica #14783 (ADR-0052): reemplazar/eliminar soportes; acción solo a admin (número provisional)
  '0330_permiso_impuestos_clases_bajo_cilindraje.sql', // Épica #14713 (ADR-0056): lista blanca de clases de bajo cilindraje; acción solo a admin
  '0336_procesos_automaticos_pagina.sql', // Épica #14596 (bloque 6/D7): ítem «Procesos automáticos» + ver/configurar a admin (el calco desde `tramites.sincronizacion.configurar` lo hace la BD)
  '0340_permisos_lotes_entrega.sql', // Épica #14782 (ADR-0057): «Generar/Ver lotes para FLIT 2» (admin; auditor «Ver»; calco desde «Entregar»)
  '0341_permisos_retiro_entregar_compuerta.sql', // Épica #14782: retiro de «Entregar trámites» y de la compuerta (forma de la 0243)
  '0342_flito_torre_cliente_enlaces.sql', // Épica #14682 (ADR-0058): «Enlace de la torre de control del cliente», exclusiva de `admin` (molde de la 0261)
  '0343_permisos_descarte_masivo.sql', // Bug #14921: «Descarte masivo» de SOAT e impuestos viejos, exclusiva de `admin` (bajo la página Procesos automáticos; molde de la 0342)
  '0346_permisos_envio_soportes.sql', // Épica #14712 (ADR-0060): «Envío de soportes» y «Configuración de envíos» bajo Operaciones; reparto solo a `admin` (molde de la 0321)
  '0348_permisos_envio_soportes_registro.sql', // Épica #14712 (bloques 3–5): «Ver el registro de envíos», «Reenviar soportes» y «Ver la configuración de envíos», solo a `admin` (tramo `registro`, forma de la 0310)
  '0350_permisos_perfil_mfa_gestionar.sql', // Épica #14706 (addendum ADR-0059, revoca D7): «Gestionar mi MFA» bajo Perfil, copia viva desde `pagina.perfil` (molde de la 0340)
  '0351_permisos_clientes_360.sql', // Épica #14911 (ADR-0061): «Cliente 360» bajo Operaciones (ver + ver detalle); reparto solo a `admin` (molde de la 0346)
  '0354_permisos_informes.sql', // Épica #14911 (ADR-0061, PR b): «Informes» y «Modelos de informe» bajo Operaciones; reparto solo a `admin` (molde de la 0351)
  '0355_permisos_clientes_360_rutina.sql', // Épica #14911 (ADR-0061, PR b): «Editar la rutina del cliente» en «Cliente 360»; repite el bloque de la 0351 + la acción nueva, solo a `admin`
  '0357_permisos_informes_envio.sql', // Épica #14911 (ADR-0061, PR c1): «Enviar informes al cliente» y «Programar informes» en «FLITO — Informes»; repite el área `informes` de la 0354 + las dos acciones nuevas, solo a `admin`
  '0360_permisos_logistica_recogida.sql', // Épica #15021 (ADR-0062): «Ver la recogida», «Enviar y operar la recogida» y «Cambiar el mensajero de una OT», opcionales de `accion.logistica.ver_consola`; admin las tres, proveedor `ver` y `asignar` (molde de la 0285 + la 0299)
  '0366_permisos_logistica_direcciones.sql', // Épica #15021 (B4): «Ver las direcciones de entrega» y «Gestionar las direcciones de entrega», opcionales de `accion.logistica.ver_consola`; admin y proveedor las dos (molde de la 0360)
  '0368_flito_logistica_flit.sql', // Épica #15021 (N2): «Recibir en FLIT», opcional de `accion.logistica.despachar_entregar_devolver`, solo a `admin` con su cadena (forma de la 0357); partes 2 y 3 sin permisos
  '0370_flito_logistica_documentos_catalogo.sql', // Épica #15055 (B1a, ADR-0063): `logistica.motivos.gestionar` pasa a «Gestionar catálogos de Logística» (forma de la UPDATE de nombre); el resto de la migración no siembra permisos
  '0372_permisos_envio_soportes_ajustes.sql', // Épica #14712: «Gestionar los ajustes del motor de envío», exclusiva de `admin` (molde de la 0343)
  '0373_flito_logistica_motivos_viaje.sql', // Épica #15055 (B3, ADR-0065): nueva descripción de `logistica.motivos.gestionar` (misma forma de la UPDATE de nombre); el resto de la migración no siembra permisos
  '0374_permiso_financiera_pagina_logistica.sql', // Épica #15055 (B3 PR 2, ADR-0065): `financiera` → `pagina.flito_logistica` (condicional; molde JOIN a permisos_roles)
  '0375_permiso_registrar_soportes_manual.sql', // Bug #15126: «Registrar SOAT o impuesto manualmente» (carga manual de contingencia), solo `admin` (molde de la 0324)
  '0379_permisos_comprobantes_outlook.sql', // Épica #15147 (ADR-0066): «Comprobantes desde Outlook» bajo Finanzas (ver, conectar, desconectar, editar propia y ajena); reparto solo a `admin` (molde de la 0351)
  '0381_flito_outlook_config.sql', // Épica #15147 (ADR-0066): configuración global de Outlook en BD + la acción `accion.comprobantes_outlook.configurar`, solo a `admin`.
  '0385_permisos_drives_secretarias.sql', // Épica #15149 (ADR-0067): «Drives y secretarías» bajo Operaciones; solo `admin` + reconducción de quien procesaba Drive de derechos (parte a mano, fuera de las marcas)
  '0396_permiso_tramites_exportar.sql', // Bug #15272: «Exportar trámites a Excel», solo `admin` (molde de la 0375)
  '0398_permisos_flito_tickets.sql', // Épica #15202 (ADR-0069): «Soporte» y su configuración bajo Operaciones; solo `admin`
  '0399_permisos_flito_tickets_accesos.sql', // Épica #15202 (ADR-0069): «Administrar accesos de sistemas», exclusiva de `admin` (molde de la 0372)
] as const;

/**
 * HU #13631 — Retiros POSTERIORES al árbol de operaciones que desaparecen del todo (su ruta ya no existe):
 * (Épica #14782: la 0341, retiro de «Entregar trámites» y de la compuerta, con sus rutas.)
 * salen también del catálogo plano (`catalogoPlano()`, la foto `inventario.generado.ts`), así que el
 * pliegue del mundo plano tiene que verlos para seguir cuadrando con el generador de hoy.
 */
// HU #14110: la 0281 también entra aquí, pero por ALTA: `logistica.actas.ver_documento_firmante` es una operación con guarda en la
// foto (`inventario.generado.ts`), así que el catálogo plano la trae y el pliegue plano tiene que sembrarla para cuadrar.
// Épica #15055 (B1a, ADR-0063): la 0370 entra por RENOMBRE: `logistica.motivos.gestionar` (sembrada por la 0285, ya en este
// pliegue) pasa a «Gestionar catálogos de Logística», y el generador de hoy da el nombre nuevo.
// Épica #15055 (B3, ADR-0065): la 0373, por lo mismo: cambia la descripción de esa función («motivos de viaje»).
const RETIROS_DEL_MUNDO_PLANO: ReadonlySet<string> = new Set(['0297_flito_logistica_permiso_dejar_pendiente.sql', '0294_flito_proveedores_permiso_historial.sql', '0243_permisos_retirar_sync_lanzar.sql', '0341_permisos_retiro_entregar_compuerta.sql', '0281_flito_logistica_permiso_ver_documento_firmante.sql', '0282_flito_logistica_permiso_resolver_tramite.sql', '0283_flito_logistica_permiso_traslado_registrar.sql', '0284_flito_logistica_permiso_traslado_anular.sql', '0285_flito_logistica_motivos_permiso.sql', '0286_flito_logistica_permiso_firmar_flit.sql', '0360_permisos_logistica_recogida.sql', '0366_permisos_logistica_direcciones.sql', '0368_flito_logistica_flit.sql', '0370_flito_logistica_documentos_catalogo.sql', '0373_flito_logistica_motivos_viaje.sql']);

/**
 * HU #12873 — Las migraciones del mundo PLANO (antes del árbol, ≤ 0231, más `RETIROS_DEL_MUNDO_PLANO`). Los tests de cada migración
 * histórica comparan su archivo con `catalogoPlano()` sobre este pliegue: la 0233 absorbe después
 * muchas de sus operaciones, y eso no cambia lo que cada una sembró. La paridad del mundo de HOY
 * (todas las migraciones contra `catalogoCompleto()`) la vigila `migracion-0233.test.ts`.
 */
export const MIGRACIONES_ANTES_DEL_ARBOL = MIGRACIONES_CON_REPARTO.filter((m) => m < '0232' || RETIROS_DEL_MUNDO_PLANO.has(m));

function sinComentariosSql(sql: string): string {
  return sql.replace(/--[^\n]*/g, '');
}

/** Cada bloque `INSERT INTO <tabla> (…) VALUES … ;` del archivo, ya sin comentarios. */
function bloquesInsert(sql: string, tabla: string): string[] {
  const re = new RegExp(`INSERT INTO ${tabla}\\s*\\([^)]*\\)\\s*VALUES([\\s\\S]*?);`, 'g');
  return [...sinComentariosSql(sql).matchAll(re)].map((m) => m[1]!);
}

/**
 * Cada bloque de reparto CONDICIONADO a una función de origen (HU #12997, 0211):
 * `INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo) SELECT v.rol, v.fn FROM (VALUES
 * ('<rol>', '<codigo>', '<origen>'), …) AS v(rol, fn, origen) WHERE EXISTS (SELECT 1 FROM
 * permisos_rol_funcion o WHERE o.rol_codigo = v.rol AND o.funcion_codigo = v.origen) ON CONFLICT … ;`.
 * Devuelve el interior del VALUES; `repartoDeSql` aplica la condición contra lo ya sembrado.
 */
function bloquesInsertCondicionado(sql: string): string[] {
  const re = /INSERT INTO permisos_rol_funcion \(rol_codigo, funcion_codigo\)\s+SELECT v\.rol, v\.fn FROM \(VALUES([\s\S]*?)\) AS v\(rol, fn, origen\)\s+WHERE EXISTS \(SELECT 1 FROM permisos_rol_funcion o WHERE o\.rol_codigo = v\.rol AND o\.funcion_codigo = v\.origen\)\s+ON CONFLICT \(rol_codigo, funcion_codigo\) DO NOTHING\s*;/g;
  return [...sinComentariosSql(sql).matchAll(re)].map((m) => m[1]!);
}

/**
 * ADR-0040 (0299) — Reparto a UN rol que existe, sin literal de rol en VALUES: `INSERT INTO permisos_rol_funcion
 * (rol_codigo, funcion_codigo) SELECT r.codigo, f.codigo FROM permisos_roles r JOIN permisos_funciones f ON
 * f.codigo IN ('<codigo>', …) WHERE r.codigo = '<rol>' ON CONFLICT DO NOTHING;`. Sin base se pliega como el
 * literal (el JOIN con `permisos_funciones` deja fuera un código no sembrado: aquí es error de orden).
 */
export function bloquesRepartoUnRol(sql: string): [string, string[]][] {
  const re = /INSERT INTO permisos_rol_funcion \(rol_codigo, funcion_codigo\)\s+SELECT r\.codigo, f\.codigo\s+FROM permisos_roles r\s+JOIN permisos_funciones f ON f\.codigo IN \(([\s\S]*?)\)\s+WHERE r\.codigo = '([a-z0-9_]+)'\s+ON CONFLICT DO NOTHING\s*;/g;
  return [...sinComentariosSql(sql).matchAll(re)].map((m) => [m[2]!, [...m[1]!.matchAll(/'([a-z0-9_.]+)'/g)].map((c) => c[1]!)]);
}

/**
 * Cada bloque de reparto literal SOLO A ROLES QUE EXISTEN (HU #13421, corrección del 2026-10-08 de la
 * 0227 tras el fallo del CD en DEV por FK): `INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)
 * SELECT v.rol, v.fn FROM (VALUES ('<rol>', '<codigo>'), …) AS v(rol, fn) JOIN permisos_roles r ON
 * r.codigo = v.rol ON CONFLICT … ;`. Sin base no hay catálogo de roles: se pliega como el literal (el
 * ambiente que no tenga el rol tampoco tiene a quién concedérselo).
 */
export function bloquesInsertSiRolExiste(sql: string): string[] {
  const re = /INSERT INTO permisos_rol_funcion \(rol_codigo, funcion_codigo\)\s+SELECT v\.rol, v\.fn FROM \(VALUES([\s\S]*?)\) AS v\(rol, fn\)\s+JOIN permisos_roles r ON r\.codigo = v\.rol\s+ON CONFLICT \(rol_codigo, funcion_codigo\) DO NOTHING\s*;/g;
  return [...sinComentariosSql(sql).matchAll(re)].map((m) => m[1]!);
}

/**
 * HU #13428 (P-22) — el reparto UNIVERSAL de la forma que emite `sql-arbol.ts` (paso 1b): `INSERT INTO
 * permisos_rol_funcion … SELECT r.codigo, v.fn FROM permisos_roles r CROSS JOIN (VALUES ('<accion>',
 * '<fn>'), …) AS v(accion, fn) WHERE EXISTS (…) AND NOT EXISTS (… v.accion) ON CONFLICT …;`. Devuelve los
 * pares `[accion, fn]`; `repartoDeSql` da cada `fn` a cada rol si NINGÚN rol tenía `accion` al empezar el archivo.
 */
export function bloquesRepartoUniversal(sql: string): [string, string][] {
  const re = /INSERT INTO permisos_rol_funcion \(rol_codigo, funcion_codigo\)\s+SELECT r\.codigo, v\.fn\s+FROM permisos_roles r\s+CROSS JOIN \(VALUES([\s\S]*?)\s*\) AS v\(accion, fn\)\s+WHERE EXISTS[^;]*?ON CONFLICT \(rol_codigo, funcion_codigo\) DO NOTHING\s*;/g;
  return [...sinComentariosSql(sql).matchAll(re)].flatMap((m) => tuplas(m[1]!).map(([a, f]) => [a!, f!] as [string, string]));
}

/**
 * Cada bloque de reparto COPIADO de una función de origen (HU #13421, ADR-0023 §D5): `INSERT INTO
 * permisos_rol_funcion (rol_codigo, funcion_codigo) SELECT o.rol_codigo, v.fn FROM permisos_rol_funcion o
 * CROSS JOIN (VALUES ('<destino>'), …) AS v(fn) WHERE o.funcion_codigo = '<origen>' ON CONFLICT … ;`.
 * Cada rol que tenga el origen recibe cada destino. Solo se reconoce ESTA forma canónica.
 */
function bloquesCopiaRol(sql: string): { origen: string; destinos: string[] }[] {
  const re = /INSERT INTO permisos_rol_funcion \(rol_codigo, funcion_codigo\)\s+SELECT o\.rol_codigo, v\.fn FROM permisos_rol_funcion o CROSS JOIN \(VALUES([\s\S]*?)\) AS v\(fn\)\s+WHERE o\.funcion_codigo = '([a-z0-9_.]+)'\s+ON CONFLICT \(rol_codigo, funcion_codigo\) DO NOTHING\s*;/g;
  return [...sinComentariosSql(sql).matchAll(re)].map((m) => ({ origen: m[2]!, destinos: literales(m[1]!) }));
}

/** Los pares `origen → destinos` que copian reparto (para que el test de la migración los nombre). */
export function copiasDeReparto(sql: string): { origen: string; destinos: string[] }[] {
  return bloquesCopiaRol(sql);
}

/**
 * Cada `UPDATE permisos_funciones SET nombre_negocio = '<n>', descripcion = '<d>' WHERE codigo = '<c>'
 * AND (nombre_negocio, descripcion) IS DISTINCT FROM ('<n>', '<d>');` (HU #13421: `pagina.pesv` pasa a
 * «Tablero PESV»). Devuelve `[codigo, nombre, descripcion]`.
 */
function bloquesUpdateNombre(sql: string): [string, string, string][] {
  const re = /UPDATE permisos_funciones SET nombre_negocio = ('(?:[^']|'')*'), descripcion = ('(?:[^']|'')*')\s+WHERE codigo = '([a-z0-9_.]+)' AND \(nombre_negocio, descripcion\) IS DISTINCT FROM \(\1, \2\)\s*;/g;
  return [...sinComentariosSql(sql).matchAll(re)].map((m) => [m[3]!, literales(m[1]!)[0]!, literales(m[2]!)[0]!]);
}

/**
 * Cada bloque `DELETE FROM <tabla> WHERE <columnas> IN ( … );` del archivo, ya sin comentarios. La forma
 * canónica es la de la 0182: tuplas entre paréntesis (o valores sueltos) dentro del `IN (…)`.
 */
function bloquesDelete(sql: string, tabla: string): string[] {
  const re = new RegExp(`DELETE FROM ${tabla}\\s+WHERE\\s+[^;]*?IN\\s*\\(([\\s\\S]*?)\\)\\s*;`, 'g');
  return [...sinComentariosSql(sql).matchAll(re)].map((m) => m[1]!);
}

/**
 * Cada bloque `UPDATE permisos_funciones AS f SET modulo = v.modulo FROM (VALUES … ) AS v(codigo, modulo)
 * WHERE f.codigo = v.codigo AND f.modulo IS DISTINCT FROM v.modulo;` del archivo (HU #12716). La forma
 * canónica es la que emite `generar-seed-permisos.ts --reagrupar`; devuelve el interior del VALUES.
 */
function bloquesUpdateModulo(sql: string): string[] {
  const re = /UPDATE permisos_funciones AS f\s+SET modulo = v\.modulo\s+FROM \(VALUES([\s\S]*?)\) AS v\(codigo, modulo\)\s+WHERE f\.codigo = v\.codigo\s+AND f\.modulo IS DISTINCT FROM v\.modulo\s*;/g;
  return [...sinComentariosSql(sql).matchAll(re)].map((m) => m[1]!);
}

/**
 * Épica #14678 (0315) — El mapa `tmp_menu_areas_<n> (pagina, viejo, nuevo, orden)`: la página, el elemento del que
 * colgaba y el nuevo. `null` si el archivo no lo trae.
 */
export function menuPorAreasDeSql(sql: string): [string, string, string, string][] | null {
  const m = /INSERT INTO tmp_menu_areas_\d+ \(pagina, viejo, nuevo, orden\) VALUES([\s\S]*?);/.exec(sinComentariosSql(sql));
  return m ? tuplas(m[1]!).map(([p, v, n, o]) => [p!, v!, n!, o!]) : null;
}

const literales = (texto: string): string[] =>
  [...texto.matchAll(/'((?:[^']|'')*)'/g)].map((c) => c[1]!.replace(/''/g, "'"));

/**
 * Las tuplas `('a', 'b', …)` de un bloque VALUES o de un `IN (…)`, con las comillas dobladas ya
 * deshechas. Un `IN ('a', 'b')` de una sola columna (sin paréntesis interiores) son tuplas de uno.
 */
function tuplas(bloque: string): string[][] {
  if (!bloque.includes('(')) return literales(bloque).map((l) => [l]);
  const salida: string[][] = [];
  // HU #13945: la 0255 cierra la tupla con un booleano sin comillas (`exclusiva_admin = true`, mecanismo de la 0253).
  // Se admite SOLO como último elemento y no entra en la tupla (las columnas que se pliegan van antes).
  for (const m of bloque.matchAll(/\(((?:'(?:[^']|'')*'\s*,?\s*)+)(?:,?\s*(?:true|false)\s*)?\)/g)) salida.push(literales(m[1]!));
  return salida;
}

/**
 * HU #12873 (ADR-0025) — El reparto «todos los del grupo» de la 0233, en su forma canónica (la que
 * emite `arbol/sql-arbol.ts`): los pares `(accion, fn)` de `INSERT INTO tmp_arbol_<hu> (accion, fn)
 * VALUES …;` y las conjunciones de `INSERT INTO tmp_absorbidas_<hu> (fn) VALUES …`. Se pliega como en
 * la base: el rol que tiene TODO el grupo recibe la acción; después lo absorbido (cada `fn` y cada
 * conjunción) sale del reparto y del catálogo. `null` si el archivo no tiene esa forma.
 */
export function reglaTodosDeSql(sql: string): {
  grupos: Map<string, string[]>; absorbidos: Set<string>; lectura: Set<string>; requisitos: Map<string, string[]>;
} | null {
  const limpio = sinComentariosSql(sql);
  const pares = /INSERT INTO tmp_arbol_\d+ \(accion, fn\) VALUES([\s\S]*?);/.exec(limpio);
  if (!pares) return null;
  const grupos = new Map<string, string[]>();
  for (const [accion, fn] of tuplas(pares[1]!)) grupos.set(accion!, [...(grupos.get(accion!) ?? []), fn!]);
  const absorbidos = new Set([...grupos.values()].flat());
  // HU #13427 (P-19): `… SELECT DISTINCT fn FROM tmp_arbol_<hu>\n WHERE fn NOT IN ('pagina.…')` — el predecesor de
  // página que la acción no concede no se absorbe.
  const noAbs = /INSERT INTO tmp_absorbidas_\d+ \(fn\) SELECT DISTINCT fn FROM tmp_arbol_\d+\n WHERE fn NOT IN \(([^)]*)\);/.exec(limpio);
  for (const fn of noAbs ? literales(noAbs[1]!) : []) absorbidos.delete(fn);
  // Conjunciones (forma de la nota de db-review, 2026-10-13): `SELECT c.fn FROM (VALUES ('<op>', '<accion>'), …)
  // AS c(fn, accion) … HAVING bool_and(…)`. En el pliegue todos los grupos existen: se absorben todas.
  const conj = /INSERT INTO tmp_absorbidas_\d+ \(fn\)\nSELECT c\.fn FROM \(VALUES([\s\S]*?)\) AS c\(fn, accion\)/.exec(limpio);
  for (const [fn] of conj ? tuplas(conj[1]!) : []) absorbidos.add(fn!);
  // Decisión del PO del 2026-10-13: las de `tmp_lectura_<hu>` se reciben con ALGUNA del grupo.
  const lect = /INSERT INTO tmp_lectura_\d+ \(accion\) VALUES([\s\S]*?);/.exec(limpio);
  const lectura = new Set((lect ? tuplas(lect[1]!) : []).map(([a]) => a!));
  // HU #13429 (P-24, A1): `tmp_requisito_<hu>` — además del grupo, hay que tener esa función (la página del ítem).
  const req = /INSERT INTO tmp_requisito_\d+ \(accion, fn\) VALUES([\s\S]*?);/.exec(limpio);
  const requisitos = new Map<string, string[]>();
  for (const [a, fn] of req ? tuplas(req[1]!) : []) requisitos.set(a!, [...(requisitos.get(a!) ?? []), fn!]);
  return { grupos, absorbidos, lectura, requisitos };
}

/**
 * HU #13429 — La parte «legado» de la 0239 (forma de `arbol/sql-legado.ts`): los pares `(fn, item)` de
 * `tmp_legado_13429` y las ternas `(codigo, item, elemento)` de `tmp_cadena_13429`. `null` si no está.
 */
export function legadoDeSql(sql: string): { legado: [string, string][]; cadena: [string, string, string][] } | null {
  const limpio = sinComentariosSql(sql);
  const l = /INSERT INTO tmp_legado_\d+ \(fn, item\) VALUES([\s\S]*?);/.exec(limpio);
  const c = /INSERT INTO tmp_cadena_\d+ \(codigo, item, elemento\) VALUES([\s\S]*?);/.exec(limpio);
  if (!l || !c) return null;
  return {
    legado: tuplas(l[1]!).map(([fn, item]) => [fn!, item!]),
    cadena: tuplas(c[1]!).map(([codigo, item, elemento]) => [codigo!, item!, elemento!]),
  };
}

const leer = (archivo: string): string => readFileSync(path.join(MIGRACIONES, archivo), 'utf8');

/** `rol → conjunto de códigos` que dejan esos textos SQL aplicados en orden: INSERT suma, DELETE resta. */
export function repartoDeSql(sqls: readonly string[], nombre = 'sql'): Map<string, Set<string>> {
  const reparto = new Map<string, Set<string>>();
  for (const sql of sqls) {
    // HU #13428: el reparto universal mira el estado de ANTES del archivo (en la base corre antes del paso 2b).
    const universal = bloquesRepartoUniversal(sql);
    const yaRepartidas = new Set(universal.map(([a]) => a).filter((a) => [...reparto.values()].some((c) => c.has(a))));
    for (const bloque of [...bloquesInsert(sql, 'permisos_rol_funcion'), ...bloquesInsertSiRolExiste(sql)]) {
      for (const [rol, codigo] of tuplas(bloque)) {
        if (!rol || !codigo) throw new Error(`${nombre}: fila de permisos_rol_funcion incompleta`);
        if (!reparto.has(rol)) reparto.set(rol, new Set());
        reparto.get(rol)!.add(codigo);
      }
    }
    for (const [rol, codigos] of bloquesRepartoUnRol(sql)) {
      if (!reparto.has(rol)) reparto.set(rol, new Set());
      for (const codigo of codigos) reparto.get(rol)!.add(codigo);
    }
    // El reparto condicionado se evalúa contra lo sembrado HASTA AQUÍ: la fila entra solo si el rol ya
    // tiene la función de origen, igual que el `WHERE EXISTS` en la base.
    for (const bloque of bloquesInsertCondicionado(sql)) {
      for (const [rol, codigo, origen] of tuplas(bloque)) {
        if (!rol || !codigo || !origen) throw new Error(`${nombre}: fila condicionada de permisos_rol_funcion incompleta`);
        if (!reparto.get(rol)?.has(origen)) continue;
        reparto.get(rol)!.add(codigo);
      }
    }
    // La copia viva (0227): cada rol que YA tiene el origen recibe los destinos, como el SELECT en la base.
    for (const { origen, destinos } of bloquesCopiaRol(sql)) {
      for (const codigos of reparto.values()) {
        if (codigos.has(origen)) for (const d of destinos) codigos.add(d);
      }
    }
    for (const bloque of bloquesDelete(sql, 'permisos_rol_funcion')) {
      for (const [rol, codigo] of tuplas(bloque)) {
        // HU #13588: `WHERE funcion_codigo IN ('a', …)` (una columna) retira el código de todos los roles.
        if (codigo === undefined) for (const codigos of reparto.values()) codigos.delete(rol!);
        else reparto.get(rol!)?.delete(codigo);
      }
    }
    const todos = reglaTodosDeSql(sql);
    // Sin base no hay catálogo de roles: «cada rol» = los que ya tienen alguna fila (en el pliegue, los doce).
    for (const [accion, fn] of universal) {
      if (!yaRepartidas.has(accion)) for (const codigos of reparto.values()) codigos.add(fn);
    }
    if (todos) {
      for (const codigos of reparto.values()) {
        for (const [accion, grupo] of todos.grupos) {
          const cumple = todos.lectura.has(accion) ? grupo.some((g) => codigos.has(g)) : grupo.every((g) => codigos.has(g));
          if (cumple && (todos.requisitos.get(accion) ?? []).every((r) => codigos.has(r))) codigos.add(accion);
        }
      }
      for (const codigos of reparto.values()) for (const a of todos.absorbidos) codigos.delete(a);
    }
    // HU #13429: pasos A (ítem de la operación antigua), C1-C2 (ítem de la acción, elemento del ítem) y D (retiro).
    const leg = legadoDeSql(sql);
    if (leg) {
      for (const codigos of reparto.values()) {
        for (const fn of new Set(leg.legado.map(([f]) => f))) {
          const items = leg.legado.filter(([f]) => f === fn).map(([, i]) => i).sort();
          if (codigos.has(fn) && !items.some((i) => codigos.has(i))) codigos.add(items[0]!);
        }
        for (const [codigo, item] of leg.cadena) if (codigos.has(codigo)) codigos.add(item);
        for (const [codigo, , elemento] of leg.cadena) if (codigos.has(codigo)) codigos.add(elemento);
        for (const [fn] of leg.legado) codigos.delete(fn);
      }
    }
    // Épica #14678 (0315): el elemento nuevo a quien tenía la página efectiva (página y elemento viejo), y fuera la
    // marca dormida que el elemento nuevo despertaría (pasos 4a y 6; en el mundo plano no hay dormidas).
    const areas = menuPorAreasDeSql(sql);
    if (areas) {
      for (const codigos of reparto.values()) {
        const antes = new Set(codigos);
        for (const [p, v, n] of areas) if (antes.has(p) && antes.has(v)) codigos.add(n);
        // N1: también si lo marcado ahora es el elemento de antes (`menu.administracion`, viejo y nuevo a la vez).
        for (const [p, v, n] of areas) if (codigos.has(p) && (codigos.has(n) || codigos.has(v)) && !(antes.has(p) && antes.has(v))) codigos.delete(p);
      }
    }
  }
  return reparto;
}

/** `rol → conjunto de códigos` tal como lo dejan las migraciones con reparto, en orden de aplicación. */
export function leerRepartoSembrado(archivos: readonly string[] = MIGRACIONES_CON_REPARTO): Map<string, Set<string>> {
  return repartoDeSql(archivos.map(leer), archivos.join('+'));
}

export interface FuncionSembrada { codigo: string; modulo: string; nombre: string; descripcion: string; tipo: string }

/** Las filas de `permisos_funciones` que dejan esos textos SQL aplicados en orden, por código. */
export function funcionesDeSql(sqls: readonly string[]): Map<string, FuncionSembrada> {
  const funciones = new Map<string, FuncionSembrada>();
  for (const sql of sqls) {
    for (const bloque of bloquesInsert(sql, 'permisos_funciones')) {
      for (const [codigo, modulo, nombre, descripcion, tipo] of tuplas(bloque)) {
        funciones.set(codigo!, { codigo: codigo!, modulo: modulo!, nombre: nombre!, descripcion: descripcion!, tipo: tipo! });
      }
    }
    for (const bloque of bloquesDelete(sql, 'permisos_funciones')) {
      for (const [codigo] of tuplas(bloque)) funciones.delete(codigo!);
    }
    for (const bloque of bloquesUpdateModulo(sql)) {
      for (const [codigo, modulo] of tuplas(bloque)) {
        const fila = funciones.get(codigo!);
        if (!fila || !modulo) throw new Error(`UPDATE de modulo sobre una función no sembrada antes: ${codigo}`);
        fila.modulo = modulo;
      }
    }
    for (const a of reglaTodosDeSql(sql)?.absorbidos ?? []) funciones.delete(a);
    for (const [fn] of legadoDeSql(sql)?.legado ?? []) funciones.delete(fn); // HU #13429, paso D
    for (const [codigo, nombre, descripcion] of bloquesUpdateNombre(sql)) {
      const fila = funciones.get(codigo);
      if (!fila) throw new Error(`UPDATE de nombre sobre una función no sembrada antes: ${codigo}`);
      fila.nombre = nombre;
      fila.descripcion = descripcion;
    }
  }
  return funciones;
}

/** Las filas de `permisos_funciones` que siembran esas migraciones (menos las retiradas después), por código. */
export function leerFuncionesSembradas(archivos: readonly string[] = MIGRACIONES_CON_REPARTO): Map<string, FuncionSembrada> {
  return funcionesDeSql(archivos.map(leer));
}

export interface RetirosSembrados {
  /** Códigos de `permisos_funciones` que alguna migración retiró. */
  funciones: Set<string>;
  /** Pares `'<rol> <codigo>'` de `permisos_rol_funcion` que alguna migración retiró. */
  reparto: Set<string>;
}

/** Lo que las migraciones RETIRARON (los DELETE), sin restarlo de nada: la contraparte de las dos anteriores. */
export function leerRetirosSembrados(archivos: readonly string[] = MIGRACIONES_CON_REPARTO): RetirosSembrados {
  const retiros: RetirosSembrados = { funciones: new Set(), reparto: new Set() };
  for (const archivo of archivos) {
    const sql = leer(archivo);
    for (const bloque of bloquesDelete(sql, 'permisos_funciones')) {
      for (const [codigo] of tuplas(bloque)) retiros.funciones.add(codigo!);
    }
    for (const bloque of bloquesDelete(sql, 'permisos_rol_funcion')) {
      // HU #13631: `WHERE funcion_codigo IN ('a', …)` (una columna) retira el código de TODOS los roles;
      // sin base no se sabe cuáles, así que no hay par que anotar: queda en `funciones` si también sale
      // de `permisos_funciones` (la forma canónica de la 0240 y la 0243 retira de las tres tablas).
      for (const [rol, codigo] of tuplas(bloque)) if (codigo !== undefined) retiros.reparto.add(`${rol} ${codigo}`);
    }
  }
  return retiros;
}

/** Lo que las migraciones REAGRUPARON (los UPDATE de `modulo`): `codigo → modulo`, el último gana. */
export function leerReagrupacionesSembradas(archivos: readonly string[] = MIGRACIONES_CON_REPARTO): Map<string, string> {
  const reagrupadas = new Map<string, string>();
  for (const archivo of archivos) {
    for (const bloque of bloquesUpdateModulo(leer(archivo))) {
      for (const [codigo, modulo] of tuplas(bloque)) reagrupadas.set(codigo!, modulo!);
    }
  }
  return reagrupadas;
}

/** Lo que las migraciones RENOMBRARON (HU #13421): `codigo → { nombre, descripcion }`, el último gana. */
export function leerRenombresSembrados(archivos: readonly string[] = MIGRACIONES_CON_REPARTO): Map<string, { nombre: string; descripcion: string }> {
  const renombres = new Map<string, { nombre: string; descripcion: string }>();
  for (const archivo of archivos) {
    for (const [codigo, nombre, descripcion] of bloquesUpdateNombre(leer(archivo))) renombres.set(codigo, { nombre, descripcion });
  }
  return renombres;
}

/** HU #12873 — Lo pegado entre las marcas «ÁRBOL GENERADO» de una migración del árbol (0232/0233). */
export function bloqueGenerado(sql: string): string {
  const m = /-- ÁRBOL GENERADO \(inicio\)\n([\s\S]*?)\n-- ÁRBOL GENERADO \(fin\)/.exec(sql);
  return m?.[1] ?? '';
}

/**
 * HU #12873 — Los códigos de rol del producto (`USER_ROLES`) que aparecen entre comillas fuera de
 * comentarios. Una migración del árbol no puede tener ninguno: un literal de rol es una FK rota en el
 * ambiente que no tenga ese rol (memoria: la 0227 tumbó el CD de DEV el 2026-10-08).
 */
export function literalesDeRol(sql: string): string[] {
  // Solo las sentencias que tocan un ROL (reparto, catálogo de roles, `users.role`): `'transito'` es
  // también un MÓDULO de agrupación, y como valor de `modulo` no es un literal de rol.
  // La forma `… AS v(rol, fn) JOIN permisos_roles r ON r.codigo = v.rol` (0227 corregida) NO cuenta: un
  // ambiente sin el rol recibe 0 filas, no una FK rota. Es la del paso 2b de la 0233 (AC8, `admin`).
  const guardadas = new Set(bloquesInsertSiRolExiste(sql));
  const sentencias = sinComentariosSql(sql).split(';')
    .filter((x) => ![...guardadas].some((g) => x.includes(g)))
    .filter((x) => /permisos_rol_funcion|permisos_roles|\brole\b|rol_codigo/.test(x));
  return USER_ROLES.filter((r) => sentencias.some((x) => x.includes(`'${r}'`)));
}
