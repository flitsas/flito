// HU #12873 (Feature #13416) — Gestión y Tránsito: los 9 ítems con nivel 3 y sus acciones, con los
// nombres del catálogo aprobado (decisiones del PO del 2026-10-09, Discussion de #13416).
//
// Decisiones que se leen en esta lista:
//   · Gestión Trámites sin «Ver la factura» (P-6) y sin ítem «Compuerta». Épica #14782: «Entregar trámites» y la
//     compuerta se retiran; los reemplazan «Generar lotes para FLIT 2» y «Ver lotes para FLIT 2». Autogestión y empresa van a Clientes (#13428).
//   · «Solicitar SOAT e impuestos a la vez» no es acción: exige las dos de solicitar (el API lo resuelve).
//   · Impuestos NO repite las acciones de SOAT sin operación propia (P-5).
//   · Revisiones OCR: «Ver» + una sola «Revisar lecturas» (P-7). Mi ruta: ver, escanear, novedad (P-8).
//   · Tablero FLITO no está aquí: pasa al Tablero de General (P-11, `general.ts`, #13428).
// Épica #14678 (ADR-0048, menú por áreas): los 8 de Gestión, Clientes y Bitácora cuelgan de Operaciones; Organismos
// STT, de Administración (decisión del PO). Los nombres de archivo y de lista se conservan.
import type { NodoArbolDef } from './index.js';
import { itemsANodos, type AccionDef, type ItemDef } from './nodos.js';

const a = (clave: string, nombre: string, descripcion: string, hijas?: AccionDef[]): AccionDef =>
  ({ clave, nombre, descripcion, ...(hijas ? { hijas } : {}) });

/** Los ítems del área, en el orden del menú. `clave` es el segmento `<item>` de `accion.<item>.<accion>`. */
export const ITEMS_GESTION: readonly ItemDef[] = [
  { slug: 'flito_tramites', clave: 'tramites', nombre: 'Gestión Trámites', elemento: 'operaciones', orden: 10, acciones: [
    a('ver_listado', 'Ver el listado de trámites', 'Consultar la cola de trámites, filtrarla y ver el historial de cada uno.'),
    a('solicitar_soat', 'Solicitar SOAT', 'Pedir el SOAT de los trámites seleccionados.'),
    a('solicitar_impuestos', 'Solicitar impuestos', 'Pedir el pago de impuestos de los trámites seleccionados.'),
    a('descargar_soportes', 'Descargar soportes', 'Ver y descargar los soportes de los trámites.'),
    a('sincronizar', 'Sincronizar trámites', 'Traer los trámites nuevos de las fuentes y ver el estado de la sincronización.'),
    a('configurar_sincronizacion', 'Configurar la sincronización', 'Encender o apagar fuentes y gestionar el acceso a FLIT 2.'),
    a('crear_demo', 'Crear trámites de demostración', 'Sembrar trámites de prueba en el ambiente.'),
    // Épica #14782 (ADR-0057, 0340): reemplaza «Entregar trámites» en su lugar (orden 80); «Ver lotes» va al final (110)
    // para no mover el orden de las acciones ya sembradas.
    a('generar_lote_entrega', 'Generar lotes para FLIT 2', 'Armar el lote de trámites listos que FLIT 2 pasa a Entregado, y anularlo.'),
    a('administrar_vistas_columnas', 'Administrar vistas de columnas', 'Crear vistas de columnas para todos y fijar la predeterminada general.'),
    // Épica #14783 (ADR-0052, 0324 provisional): solo `admin`.
    a('cambiar_soportes', 'Reemplazar o eliminar soportes', 'Reemplazar o eliminar un soporte vigente de SOAT, derecho o impuesto de un trámite en curso. El anterior queda como evidencia.'),
    a('ver_lotes_entrega', 'Ver lotes para FLIT 2', 'Consultar los lotes enviados a FLIT 2, su texto y el avance de cada trámite.'),
    // Bug #15126 (0375): contingencia; al final para no mover el orden de las ya sembradas. Solo `admin`.
    a('registrar_soportes_manual', 'Registrar SOAT o impuesto manualmente', 'Cargar el comprobante de un SOAT o impuesto ya pagado de un trámite Asignado, Entregado o Aprobado, sin pasar por la solicitud. Queda pagado.'),
    // Bug #15272 (0396): al final para no mover el orden de las ya sembradas. Solo `admin` de partida.
    a('exportar', 'Exportar trámites a Excel', 'Descargar en Excel la información base de los trámites, con los datos personales de compradores y gestor.'),
  ] },
  { slug: 'flito_soat', clave: 'soat', nombre: 'SOAT', elemento: 'operaciones', orden: 20, acciones: [
    a('ver_listado', 'Ver el listado', 'Consultar la cola de SOAT, filtrarla y ver el detalle y el historial de cada solicitud.'),
    a('ver_soportes', 'Ver soportes', 'Abrir los soportes de una solicitud.'),
    a('cargar_comprobantes', 'Cargar comprobantes', 'Cargar la factura de una solicitud o varias a la vez.'),
    a('exportar', 'Exportar a Excel', 'Descargar la cola en Excel.', [
      a('exportar_pago', 'Exportar con datos de pago y trazabilidad', 'Incluir en el Excel las columnas de pago y de trazabilidad.'),
    ]),
    a('cambiar_proveedor', 'Cambiar proveedor', 'Cambiar el proveedor de SOAT de una solicitud.'),
    a('solicitar_sin_tramite', 'Solicitar SOAT sin trámite', 'Radicar un SOAT sin trámite previo, con la preconsulta RUNT y la lectura de la factura.'),
    a('gestionar_solicitudes', 'Gestionar solicitudes', 'Enviar, asumir, devolver, reactivar, reversar y rechazar solicitudes.'),
    a('ver_por_validar', 'Ver solicitudes por validar', 'Buscar las solicitudes incompletas, verlas y reintentar el RUNT.'),
    a('descargar_zip', 'Descargar soportes en ZIP', 'Descargar en un ZIP los soportes de varias solicitudes.'),
    a('ver_documentos_adicionales', 'Ver documentos adicionales', 'Ver los documentos adicionales de una solicitud.'),
    a('cargar_documentos_adicionales', 'Cargar documentos adicionales', 'Cargar documentos adicionales a una solicitud.'),
    a('eliminar_documentos_adicionales', 'Eliminar documentos adicionales', 'Eliminar documentos adicionales de una solicitud.'),
  ] },
  { slug: 'flito_impuestos', clave: 'impuestos', nombre: 'Impuestos', elemento: 'operaciones', orden: 30, acciones: [
    a('ver_listado', 'Ver el listado', 'Consultar la cola de impuestos, filtrarla y ver el detalle, el historial y la factura de venta.'),
    a('ver_soportes', 'Ver soportes', 'Abrir los soportes de un trámite.'),
    a('cargar_comprobantes', 'Cargar comprobantes', 'Cargar los recibos de pago.'),
    a('exportar', 'Exportar a Excel', 'Descargar la cola en Excel.', [
      a('exportar_pago', 'Exportar con datos de pago y trazabilidad', 'Incluir en el Excel las columnas de pago y de trazabilidad.'),
    ]),
    a('descargar_zip', 'Descargar soportes en ZIP', 'Descargar en un ZIP los soportes de varios trámites.'),
    a('gestionar_solicitudes', 'Gestionar solicitudes', 'Enviar, asumir, devolver, reactivar, reversar y rechazar trámites.'),
    a('certificar_runt', 'Certificar en el RUNT', 'Certificar un trámite o un lote en el RUNT.'),
    a('cargar_recibo_caja', 'Cargar recibo de caja', 'Cargar el recibo de caja de un trámite.'),
    a('reemplazar_comprobante', 'Reemplazar comprobante', 'Reemplazar el recibo de pago de un trámite.'),
    a('corregir_direccion', 'Corregir dirección', 'Corregir la dirección del trámite.'),
    a('descargar_certificado', 'Descargar certificado', 'Descargar el certificado del trámite.'),
    a('certificar_sin_tramite', 'Certificar sin trámite', 'Cargar la factura de venta, consultar el RUNT por VIN y descargar el certificado.'),
    // Épica #14713 (ADR-0056, 0330): lista blanca de clases de la regla de cilindraje; solo `admin`.
    a('editar_clases_bajo_cilindraje', 'Editar clases de bajo cilindraje', 'Agregar o quitar las clases de vehículo a las que aplica la regla de cilindraje (≤125 cc no aplica impuesto).'),
  ] },
  { slug: 'flito_derechos', clave: 'derechos', nombre: 'Derechos', elemento: 'operaciones', orden: 40, acciones: [
    a('ver_listado', 'Ver el listado', 'Consultar la cola de derechos y filtrarla.'),
    a('cargar', 'Cargar recibos', 'Cargar recibos de derechos y ver los candidatos de una placa.'),
    a('procesar_drive', 'Procesar desde Drive', 'Listar y procesar los archivos de Drive y ver su registro.'),
    a('ver_soportes', 'Ver soportes', 'Descargar el soporte de un derecho.'),
  ] },
  { slug: 'flito_revisiones', clave: 'revisiones', nombre: 'Revisiones OCR', elemento: 'operaciones', orden: 50, acciones: [
    a('ver', 'Ver revisiones', 'Consultar la cola de revisiones, sus campos y sus soportes.'),
    a('revisar_lecturas', 'Revisar lecturas OCR', 'Resolver o descartar las lecturas pendientes.'),
  ] },
  { slug: 'flito_logistica', clave: 'logistica', nombre: 'Logística', elemento: 'operaciones', orden: 60, acciones: [
    a('ver_consola', 'Ver la consola', 'Consultar la consola de logística, filtrarla y ver cada documento.'),
    a('registrar_viajes', 'Registrar viajes adicionales', 'Ver, registrar y quitar viajes adicionales de un trámite.'),
    a('generar_actas', 'Generar actas', 'Validar la LT y generar las actas.'),
    a('ver_actas', 'Ver actas', 'Listar, ver y descargar actas.'),
    a('despachar_entregar_devolver', 'Despachar, entregar y devolver', 'Despachar, entregar (también actas de otros mensajeros) y devolver actas.'),
    a('cerrar_lote', 'Cerrar lote', 'Cerrar el lote de documentos.'),
    a('reversar_paso', 'Reversar paso', 'Reversar el último paso de un documento.'),
  ] },
  { slug: 'flito_logistica_ruta', clave: 'mi_ruta', nombre: 'Mi ruta', elemento: 'operaciones', orden: 70, acciones: [
    a('ver', 'Ver mi ruta', 'Ver la ruta del día y sus documentos.'),
    a('escanear', 'Escanear documentos', 'Escanear los documentos de la ruta.'),
    a('reportar_novedad', 'Reportar novedad', 'Reportar una novedad sobre un documento.'),
  ] },
  { slug: 'flito_comparendos', clave: 'comparendos', nombre: 'Comparendos', elemento: 'operaciones', orden: 80, acciones: [
    a('ver_listado', 'Ver el listado', 'Listar, buscar y exportar comparendos, y ver cada registro y sus eventos.'),
    a('gestionar', 'Gestionar comparendos', 'Registrar la gestión de un comparendo.'),
    a('sincronizar', 'Sincronizar', 'Lanzar la sincronización y ver sus corridas.'),
    a('configurar', 'Configurar', 'Administrar NIT, municipios, causales y el token de SIMIT.'),
  ] },
  { slug: 'transito_organismos', clave: 'organismos_stt', nombre: 'Organismos STT', elemento: 'administracion', orden: 80, acciones: [
    a('ver', 'Ver organismos', 'Consultar los organismos de tránsito, su configuración, logo, checklist y vigencias.'),
    a('editar', 'Editar organismos', 'Editar organismos, su modalidad, configuración, logo y checklist.'),
  ] },
];

/**
 * HU #13428 — Clientes y proveedores y Bitácora cuelgan de Gestión (decisión del PO del 9-oct; el AC1 de la
 * HU los ponía en Administración) y van al final del elemento. Lista aparte de `ITEMS_GESTION` porque su
 * mapeo y su paso son de la #13428 (`acciones-administracion.ts`, 0236/0237), no de la #12873.
 * «Ver clientes y proveedores» es P-21 (2026-10-13).
 */
export const ITEMS_CLIENTES_Y_BITACORA: readonly ItemDef[] = [
  { slug: 'clients', clave: 'clientes', nombre: 'Clientes y proveedores', elemento: 'operaciones', orden: 90, acciones: [
    a('ver', 'Ver clientes y proveedores', 'Consultar los clientes, las compañías y los proveedores de SOAT.'),
    a('crear_editar_clientes', 'Crear y editar clientes', 'Crear clientes y empresas, y editar sus datos generales.'),
    a('crear_editar_proveedores', 'Crear y editar proveedores', 'Crear y editar los proveedores de SOAT.'),
    a('autogestion', 'Habilitar o revocar la autogestión del cliente', 'Habilitar o revocar la autogestión de SOAT, impuestos y logística de un cliente.'),
    a('soat_sin_tramite', 'Elegir proveedor de SOAT sin trámite', 'Elegir el proveedor al que van los SOAT sin trámite de un cliente.'),
    a('datos_fiscales', 'Datos fiscales', 'Registrar y editar los datos fiscales de un cliente.'),
    // HU #13945: exclusiva del Administrador (FUNCIONES_EXCLUSIVAS_ADMIN, HU #13944). Nace tras la siembra (0255).
    a('activar_desactivar', 'Activar o desactivar clientes', 'Desactivar un cliente (sus usuarios pierden el acceso) o volver a activarlo, viendo antes el impacto.'),
    // HU #13954: exclusiva del Administrador. Nace tras la siembra (0258).
    a('eliminar', 'Eliminar clientes', 'Eliminar un cliente inactivo, sin procesos abiertos ni saldo en su bolsa. Sus usuarios quedan dados de baja.'),
    // HU #13958: exclusiva del Administrador. Nace tras la siembra (0261).
    a('activar_desactivar_proveedores', 'Activar o desactivar proveedores', 'Desactivar un proveedor SOAT (sus usuarios pierden el acceso) o volver a activarlo, viendo antes el impacto.'),
    // HU #13960: exclusiva del Administrador. Nace tras la siembra (0263).
    a('eliminar_proveedores', 'Eliminar proveedores', 'Eliminar un proveedor SOAT inactivo, sin SOAT en curso ni compañías asignadas. Sus usuarios quedan inactivos.'),
    // Épica #14682 (ADR-0058): exclusiva del Administrador. Nace tras la siembra (0342).
    a('torre_cliente', 'Enlace de la torre de control del cliente', 'Activar, inactivar o regenerar el enlace sin login con el que un cliente consulta su torre de control.'),
  ] },
  { slug: 'flito_bitacora', clave: 'bitacora', nombre: 'Bitácora', elemento: 'operaciones', orden: 100, acciones: [
    a('ver', 'Ver la bitácora', 'Consultar la bitácora de cambios y la de cada registro.'),
  ] },
];

/**
 * Épica #14712 (ADR-0060): envío automático de soportes por correo, bajo «Operaciones». Nacen tras la siembra (0346);
 * solo `admin` las recibe por defecto. Lista aparte (no en `ITEMS_CLIENTES_Y_BITACORA`, que es el catálogo aprobado de
 * la HU #13428). Operaciones y cadena en `apps/api/src/modules/permisos/arbol/acciones-envio-soportes.ts`.
 */
export const ITEMS_ENVIO_SOPORTES: readonly ItemDef[] = [
  { slug: 'flito_envios', clave: 'envios', nombre: 'Envío de soportes', elemento: 'operaciones', orden: 110, acciones: [
    a('ver_bandeja', 'Ver la bandeja de envíos', 'Consultar los envíos de soportes por correo y sus avisos de fallo, sin los correos de destino.'),
    a('enviar', 'Enviar soportes por correo', 'Enviar a mano los soportes de los trámites listos y dar por vistos los avisos de fallo.'),
    // Bloques 3–5 (0348): acciones añadidas tras la 0346 (ya aplicada), al final para no mover su orden.
    a('ver_registro', 'Ver el registro de envíos', 'Consultar los envíos de soportes de un trámite con sus destinatarios (correos: queda registrado el acceso).'),
    a('reenviar', 'Reenviar soportes por correo', 'Volver a enviar los soportes de un trámite a los destinatarios actuales de la configuración.'),
  ] },
  { slug: 'flito_envios_config', clave: 'envios_config', nombre: 'Configuración de envíos', elemento: 'operaciones', orden: 120, acciones: [
    a('configurar', 'Configurar el envío de soportes', 'Definir por compañía qué soportes se envían, a quién y a qué horas, y probar el envío con el usuario de prueba.'),
    // Bloques 3–5 (0348): después de `configurar` para no mover el orden que sembró la 0346 (ya aplicada).
    a('ver', 'Ver la configuración de envíos', 'Consultar por compañía la configuración vigente, su historial y los correos de la compañía.'),
    // Épica #14712 (0372): EXCLUSIVA del Administrador; al final para no mover el orden sembrado por la 0346/0348.
    a('ajustes', 'Gestionar los ajustes del motor de envío', 'Encender o apagar el envío automático y fijar el remitente.'),
  ] },
];

/**
 * Épica #14911 (ADR-0061): ficha «Cliente 360», de solo lectura, bajo «Operaciones». Nace tras la siembra (0351);
 * solo `admin` la recibe por defecto. `ver` (lectura: lista de clientes y ficha) y `ver_detalle` (el detalle de una
 * cifra, que proyecta placas y deja registro PII). Operaciones en `apps/api/src/modules/permisos/arbol/acciones-clientes-360.ts`.
 */
export const ITEMS_CLIENTES_360: readonly ItemDef[] = [
  { slug: 'flito_clientes_360', clave: 'clientes_360', nombre: 'Cliente 360', elemento: 'operaciones', orden: 130, acciones: [
    a('ver', 'Ver la ficha de los clientes', 'Consultar la lista de clientes con sus alertas y la ficha de cada uno: salud, alertas, operación y servicios.'),
    a('ver_detalle', 'Ver el detalle de las cifras', 'Abrir el detalle de una cifra de la ficha, con las placas de los trámites (queda registrado el acceso).'),
    // PR (b), 0355: «Su día en Operaciones» (§2.8). Trae `clientes_360.ver` de apoyo.
    a('editar_rutina', 'Editar la rutina del cliente', 'Crear, cambiar y borrar las tareas de «Su día en Operaciones» de un cliente.'),
  ] },
];

/**
 * Épica #14911 (ADR-0061, PR b): informes a clientes y sus modelos, bajo «Operaciones». Nacen tras la siembra (0354);
 * solo `admin` los recibe por defecto. Operaciones en `apps/api/src/modules/permisos/arbol/acciones-informes.ts`.
 * PR (c), 0357: `enviar` y `programar` en `flito_informes` (la 0354 no se edita).
 */
export const ITEMS_INFORMES: readonly ItemDef[] = [
  { slug: 'flito_informes', clave: 'informes', nombre: 'Informes', elemento: 'operaciones', orden: 140, acciones: [
    a('ver', 'Ver los informes', 'Consultar la lista de informes generados para los clientes, su detalle y su PDF.'),
    a('generar', 'Generar informes', 'Generar el informe de un cliente con un modelo, editar sus hallazgos y confirmarlo cuando requiere revisión.'),
    a('enviar', 'Enviar informes al cliente', 'Enviar por correo el PDF de un informe a los destinatarios del cliente, reenviarlo y reintentar un envío fallido.'),
    a('programar', 'Programar informes', 'Crear, cambiar, pausar y eliminar las programaciones que generan los informes periódicos de un cliente.'),
  ] },
  { slug: 'flito_informes_modelos', clave: 'informes_modelos', nombre: 'Modelos de informe', elemento: 'operaciones', orden: 150, acciones: [
    a('ver', 'Ver los modelos de informe', 'Consultar los modelos de informe: sus secciones, indicadores y si requieren revisión.'),
    a('gestionar', 'Gestionar los modelos de informe', 'Crear, cambiar y eliminar modelos de informe.'),
  ] },
];

/**
 * Épica #15149 (ADR-0067): «Drives y secretarías» (catálogo de carpetas Google Drive / OneDrive), bajo «Operaciones».
 * Nace tras la siembra (0385): solo `admin` la recibe por defecto, más quien ya tenía `accion.derechos.procesar_drive`
 * (reconducción de la 0385, que SOLO añade el acceso nuevo y no quita el viejo). Operaciones en
 * `apps/api/src/modules/permisos/arbol/acciones-drives-secretarias.ts`.
 */
export const ITEMS_DRIVES_SECRETARIAS: readonly ItemDef[] = [
  { slug: 'flito_drives_secretarias', clave: 'drives_secretarias', nombre: 'Drives y secretarías', elemento: 'operaciones', orden: 160, acciones: [
    a('operar', 'Operar los Drives de las secretarías', 'Ver el catálogo de Drives, listar sus PDF, ver el historial y detalle de cada archivo y procesar un PDF a mano.'),
    a('administrar', 'Administrar los Drives de las secretarías', 'Dar de alta, editar y pausar las carpetas de las secretarías, probar el acceso, resolver enlaces y programar el procesamiento automático.'),
  ] },
];

/** Ítems y acciones del área, padres antes que hijos. */
export const ARBOL_GESTION: readonly NodoArbolDef[] = itemsANodos(ITEMS_GESTION);
export const ARBOL_CLIENTES_Y_BITACORA: readonly NodoArbolDef[] = itemsANodos(ITEMS_CLIENTES_Y_BITACORA);
export const ARBOL_ENVIO_SOPORTES: readonly NodoArbolDef[] = itemsANodos(ITEMS_ENVIO_SOPORTES);
export const ARBOL_CLIENTES_360: readonly NodoArbolDef[] = itemsANodos(ITEMS_CLIENTES_360);
export const ARBOL_INFORMES: readonly NodoArbolDef[] = itemsANodos(ITEMS_INFORMES);
export const ARBOL_DRIVES_SECRETARIAS: readonly NodoArbolDef[] = itemsANodos(ITEMS_DRIVES_SECRETARIAS);
