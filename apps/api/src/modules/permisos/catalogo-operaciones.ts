// HU #12081 / #12083 — Cómo se llama en el negocio cada operación que una ruta exige con
// `exigirFuncion('<codigo>')`.
//
// Esta tabla es la mitad que ESCRIBE EL PRODUCTO (CF-23). La otra mitad —qué roles tenía cada
// operación el día de partida— está en la foto `inventario.generado.ts`, y aquí NO se repite ni un
// rol. Desde la #12083 el reparto vive en la base y se edita desde el panel; una función NUEVA entra
// aquí, en la foto y en una migración, las tres a la vez.
//
// La llave es `<fichero> <MÉTODO> <ruta>`, es decir la guarda REAL, y no el código de la función.
// Eso es lo que permite la comprobación de doble sentido del AC6: una guarda sin entrada aquí es un
// error («hay una operación que el catálogo no declara») y una entrada aquí sin guarda viva también
// («el catálogo declara algo que ya nadie usa»). Con la llave en el código de la función, renombrar
// una ruta habría pasado en silencio.
//
// Medido el 9/09/2026 con el lector de la #12081: 217 rutas guardadas en 21 ficheros; la #12083
// añadió 11 (dos de impuestos que el lector no veía, ocho de `users/` y una guarda en línea de
// trámites). Ningún número se escribe en un test: los tests comparan CONJUNTOS contra la foto y contra
// los montajes leídos del fuente, porque un número escrito a mano es justo lo que dejó nueve
// operaciones fuera del enunciado original de la #12081.

import { OPERACIONES_DECLARADAS_LEGADO } from './catalogo-operaciones.legado.js';
import { OPERACIONES_DECLARADAS_TICKETS } from './catalogo-operaciones.tickets.js';

export interface OperacionDeclarada {
  /** `<fichero> <MÉTODO> <ruta>` — la guarda real. */
  llave: string;
  /** `<modulo>.<objeto>.<accion>`. El `<modulo>` debe coincidir con el del fichero en alcance. */
  codigo: string;
  /** Cómo se lee en la pantalla de permisos. */
  nombre: string;
  /** Qué habilita, en una frase. Nunca vacía (AC2). */
  descripcion: string;
}

const op = (llave: string, codigo: string, nombre: string, descripcion: string): OperacionDeclarada =>
  ({ llave, codigo, nombre, descripcion });

const SOAT = 'flito-soat/flito-soat.routes.ts';
const SOAT_CLI = 'flito-soat/flito-soat-cliente.routes.ts';
const SOAT_MAS = 'flito-soat/flito-soat-masivo.routes.ts';
const SOAT_COMP = 'flito-soat/flito-soat-incompletas-completar.routes.ts'; // HU #14136
const SOAT_INC = 'flito-soat/flito-soat-incompletas.routes.ts';
const SOAT_DOC = 'flito-soat/flito-soat-documentos.routes.ts';
const IMP = 'flito-impuestos/flito-impuestos.routes.ts';
const IMP_DIR = 'flito-impuestos/flito-impuestos.direccion.routes.ts';
const IMP_REEMP = 'flito-impuestos/flito-impuestos.recibo-reemplazo.routes.ts';
const IMP_CERT = 'flito-impuestos/flito-impuestos.certificacion-directa.routes.ts';
const IMP_DOCFAC = 'flito-impuestos/flito-impuestos.documento-factura.routes.ts';
const IMP_CLBC = 'flito-impuestos/flito-impuestos.clases-bajo-cilindraje.routes.ts'; // Épica #14713 (ADR-0056)
const DER = 'flito-derechos/flito-derechos.routes.ts';
const REV = 'flito-revisiones/flito-revisiones.routes.ts';
const LOT = 'flito-lotes/flito-lotes.routes.ts'; // Épica #14782 (ADR-0057): reemplaza la compuerta retirada
const TRA = 'flito-tramites/flito-tramites.routes.ts';
const SCAMB = 'flito-soportes-cambio/flito-soportes-cambio.routes.ts'; // Épica #14783 (ADR-0052)
const TAB = 'flito-tablero/flito-tablero.routes.ts';
const BIT = 'flito-bitacora/flito-bitacora.routes.ts';
const LOG = 'flito-logistica/flito-logistica.routes.ts';
const LOGM = 'flito-logistica/flito-logistica-motivos.routes.ts'; // HU #14119
const LOGDC = 'flito-logistica/flito-logistica-documentos-catalogo.routes.ts'; // Épica #15055, B1a (ADR-0063)
const LOGR = 'flito-logistica/flito-logistica-recogida.routes.ts'; // Épica #15021 (ADR-0062)
// Épica #15021: los textos de las tres funciones de la recogida del día, idénticos a los de la 0360.
const REC_VER = ['Ver la recogida', 'Consultar la recogida del día: los documentos por recoger, las recogidas enviadas, los mensajeros de cada proveedor, los parámetros y los festivos.'] as const;
const REC_OPERAR = ['Enviar y operar la recogida', 'Mandar a recoger con su mensajero, marcar documentos en lote, devolverlos a pendientes, liberar una OT y ajustar parámetros, festivos, organismos en ruta y cierres históricos.'] as const;
const REC_ASIGNAR = ['Cambiar el mensajero de una OT', 'Cambiar el mensajero de una OT ya enviada mientras el mensajero no la haya empezado.'] as const;
const LOGD = 'flito-logistica/flito-logistica-direcciones.routes.ts'; // Épica #15021 (bloque 4)
const LOGH = 'flito-logistica/flito-logistica-historial.routes.ts'; // Épica #15021, bloque 5
const LOGF = 'flito-logistica/flito-logistica-flit.routes.ts'; // Épica #15021 (N2): la API de FLIT
// Épica #15021 (bloque 4): los textos de las dos funciones de la libreta de direcciones, idénticos a los de la 0366.
const DIR_VER = ['Ver las direcciones de entrega', 'Consultar la libreta de direcciones de entrega de una compañía para elegir a dónde se lleva una entrega.'] as const;
// Épica #15021 (N2): el texto de la función nueva, idéntico al de la 0368, y los de las tres que reusa el router de FLIT
// (los mismos de sus operaciones en `flito-logistica.routes.ts`).
const FLIT_RECIBIR = ['Recibir en FLIT', 'Confirmar con su usuario lo que llega a FLIT con un mensajero o por correo, y marcar lo que no llegó.'] as const;
const FLIT_CONSOLA_VER = ['Ver la consola de logística', 'Abrir la trazabilidad de documentos en tránsito.'] as const;
const FLIT_TRASLADO_REGISTRAR = ['Registrar un viaje de logística', 'Registrar el viaje a cliente de las LT de una compañía, con el precio congelado.'] as const;
const FLIT_ACTAS_ENTREGAR = ['Entregar un acta', 'Registrar la entrega del acta en destino.'] as const;
const DIR_GESTIONAR = ['Gestionar las direcciones de entrega', 'Agregar, editar y desactivar las direcciones de entrega de una compañía y marcar la predeterminada. Nunca se borran: desactivar conserva lo que ya salió en las actas.'] as const;
// Épica #15021 (bloque 2): la ruta del mensajero reutiliza la función de «Recoger licencias» (marcar y cerrar la OT) y la
// del escaneo (el extra). Mismos textos que sus rutas de siempre en `flito-logistica.routes.ts` (sin función nueva).
const REC_CONFIRMAR = ['Confirmar la recogida con la firma del organismo', 'Registrar la firma del funcionario del organismo y generar un acta de organismo por compañía y consultar mis recogidas.'] as const;
const DOC_ESCANEAR = ['Escanear un documento en campo', 'Registrar el paso de un documento leyendo su código de barras.'] as const;
const BOL = 'flito-bolsas/flito-bolsas.routes.ts';
const BCAT = 'flito-bolsas/flito-bolsas.catalogo.routes.ts'; // HU #13900
const BCTR = 'flito-bolsas/flito-bolsas.catalogo-transito.routes.ts'; // HU #13907
const CON = 'flito-conciliacion/flito-conciliacion.routes.ts';
const CMP = 'flito-comparendos/flito-comparendos.routes.ts';
const LIQ = 'flito-liquidacion/flito-liquidacion.routes.ts';
const PAR = 'flito-parametrizacion/flito-parametrizacion.routes.ts';
const PROV = 'flito-parametrizacion/flito-proveedores.routes.ts'; // HU #14332
const TPROV = 'flito-parametrizacion/flito-tarifas-proveedor.routes.ts'; // Épica #13763 (ADR-0041)
const SYN = 'flito-sync/flito-sync.routes.ts';
const FL2 = 'flito-sync/flit2.routes.ts';
const SYI = 'flito-sync/flito-sync-interruptores.routes.ts';
const SYP = 'flito-sync/flito-sync-procesos-automaticos.routes.ts'; // Épica #14596, bloque 6 (D7)
const TCLI = 'flito-torre-cliente/flito-torre-cliente.routes.ts'; // Épica #14682 (ADR-0058)
const DSC = 'flito-descarte/flito-descarte.routes.ts'; // Bug #14921
const ENV = 'flito-envio-soportes/flito-envio-soportes.routes.ts'; // Épica #14712 (ADR-0060)
const C360 = 'flito-clientes-360/flito-clientes-360.routes.ts'; // Épica #14911 (ADR-0061)
const INF = 'flito-informes/flito-informes.routes.ts'; // Épica #14911 (ADR-0061, PR b)
const OUT = 'flito-outlook-ingesta/flito-outlook-ingesta.routes.ts'; // Épica #15147 (ADR-0066)
const DRV = 'flito-drives-secretarias/flito-drives-secretarias.routes.ts'; // Épica #15149 (ADR-0067)
const TRD = 'tramites/tramites.routes.ts';
const OCR = 'tramites/ocr-docs.routes.ts';
const IDE = 'tramites/identidad.routes.ts';
const TRN = 'tramites/transito.routes.ts';
const TRC = 'tramites/transito-config.routes.ts';
const USR = 'users/users.routes.ts';
const PER = 'permisos/permisos.routes.ts';
const FSA = 'finanzas-servicios-adicionales/finanzas-servicios-adicionales.routes.ts';
const CPR = 'flito-comprobantes/flito-comprobantes.routes.ts';
const LOGV = 'flito-logistica/flito-logistica-viajes.routes.ts';
const BDOC = 'flito-bolsas-documentos/flito-bolsas-documentos.routes.ts'; // HU #13889 (ADR-0028)
const DRF = 'flito-dr-flit/dr-flit.funciones.ts'; // HU #13941
const TOR = 'flito-torre/flito-torre.routes.ts'; // Épica #14590
const TTB = 'flito-torre/flito-torre.tableros.routes.ts'; // Épica #14590
const TDT = 'flito-torre/flito-torre.detalle.routes.ts'; // ADR-0047 (Épica #14590, B1)
const IAC = 'ia-consumo/ia-consumo.routes.ts'; // Épica #14548 (ADR-0051): visor de solo lectura de consumo de IA
const VCOL = 'flito-vistas-columnas/flito-vistas-columnas.routes.ts'; // Épica #14560 (ADR-0045)

const OPERACIONES_FLITO: OperacionDeclarada[] = [
  // ── SOAT (portal FLITO) ───────────────────────────────────────────────────────────────────────
  op(`${SOAT} GET /`, 'soat.cola.ver', 'Ver la cola de SOAT', 'Abrir la bandeja de solicitudes de SOAT y recorrer su listado.'),
  // HU #13837: consulta de gestión de Dr. Flit (valor en el body); misma lectura que la cola.
  op(`${SOAT} POST /buscar`, 'soat.cola.ver', 'Ver la cola de SOAT', 'Abrir la bandeja de solicitudes de SOAT y recorrer su listado.'),
  op(`${SOAT} GET /facetas`, 'soat.cola.filtrar', 'Filtrar la cola de SOAT', 'Leer los contadores y las facetas con las que se acota la bandeja.'),
  op(`${SOAT} POST /export`, 'soat.excel.exportar', 'Exportar la cola de SOAT a Excel', 'Descargar el listado filtrado como archivo de Excel.'),
  // Bug #12642: guarda EN LÍNEA dentro del mismo handler (`tieneFuncion` cuando el cuerpo trae
  // `incluirPago: true`), como `[_forzarContinuar]`. Textos byte a byte con la 0203; solo admin.
  op(`${SOAT} POST /export [incluirPago]`, 'soat.excel.exportar_pago', 'Exportar la cola de SOAT a Excel con datos de pago y trazabilidad', 'Descargar el listado filtrado con el valor pagado, las fechas de solicitud y pago y el gestor.'),
  op(`${SOAT} POST /soportes/zip`, 'soat.soportes.descargar', 'Descargar soportes de SOAT en ZIP', 'Bajar en un solo archivo los soportes de las solicitudes seleccionadas.'),
  op(`${SOAT} GET /:id`, 'soat.solicitud.ver', 'Ver una solicitud de SOAT', 'Abrir el detalle de una solicitud concreta.'),
  op(`${SOAT} GET /:id/historial`, 'soat.solicitud.ver_historial', 'Ver el historial de una solicitud de SOAT', 'Consultar la línea de tiempo de cambios de estado de la solicitud.'),
  op(`${SOAT} GET /:id/soportes`, 'soat.solicitud.ver_soportes', 'Ver los soportes de una solicitud de SOAT', 'Listar y abrir los documentos adjuntos de la solicitud.'),
  op(`${SOAT} POST /enviar`, 'soat.solicitud.enviar', 'Enviar solicitudes de SOAT al gestor', 'Pasar solicitudes al proveedor para que las expida.'),
  op(`${SOAT} POST /:id/rechazar`, 'soat.solicitud.rechazar', 'Rechazar una solicitud de SOAT', 'Devolver la solicitud al origen indicando por qué no procede.'),
  op(`${SOAT} POST /:id/reactivar`, 'soat.solicitud.reactivar', 'Reactivar una solicitud de SOAT', 'Volver a poner en curso una solicitud rechazada o detenida.'),
  op(`${SOAT} POST /:id/reversar`, 'soat.solicitud.reversar', 'Reversar una solicitud de SOAT', 'Deshacer el último avance de estado de la solicitud.'),
  op(`${SOAT} POST /:id/proveedor`, 'soat.proveedor.cambiar', 'Cambiar el proveedor de una solicitud de SOAT', 'Reasignar la solicitud a otro gestor SOAT.'),
  op(`${SOAT} POST /:id/asumir-operaciones`, 'soat.solicitud.asumir', 'Asumir una solicitud de SOAT en Operaciones', 'Sacar la solicitud del gestor y trabajarla desde Operaciones.'),
  op(`${SOAT} POST /:id/devolver-gestor`, 'soat.solicitud.devolver', 'Devolver una solicitud de SOAT al gestor', 'Regresar al proveedor una solicitud que Operaciones había asumido.'),
  op(`${SOAT} POST /:id/factura`, 'soat.comprobante.cargar', 'Cargar el comprobante de un SOAT', 'Adjuntar a la solicitud la póliza o la factura de venta emitida.'),
  op(`${SOAT} POST /facturas`, 'soat.masiva.cargar', 'Cargar comprobantes de SOAT en lote', 'Subir varios comprobantes de una vez y repartirlos por solicitud.'),
  op(`${SOAT_CLI} POST /cliente/preconsulta`, 'soat.runt.preconsultar', 'Preconsultar un vehículo en el RUNT', 'Verificar en el RUNT los datos del vehículo antes de radicar.'),
  op(`${SOAT_CLI} POST /cliente`, 'soat.solicitud.crear', 'Radicar una solicitud de SOAT', 'Crear una solicitud de SOAT desde el canal del cliente.'),
  // HU #12874: la lista de compañías del formulario reutiliza la función del alta (decisión del PO: sin
  // función nueva ni migración). Mismo código ⇒ mismo nombre, descripción y reparto que `POST /cliente`
  // (`catalogoDeOperaciones` lo exige: «un código, un reparto»).
  op(`${SOAT_CLI} GET /cliente/companias`, 'soat.solicitud.crear', 'Radicar una solicitud de SOAT', 'Crear una solicitud de SOAT desde el canal del cliente.'),
  // HU #14131 (Feature #14013): la carga masiva reutiliza `soat.solicitud.crear` (sin función nueva ni migración de permisos).
  op(`${SOAT_MAS} GET /cliente/masivo/plantilla`, 'soat.solicitud.crear', 'Radicar una solicitud de SOAT', 'Crear una solicitud de SOAT desde el canal del cliente.'),
  op(`${SOAT_MAS} POST /cliente/masivo`, 'soat.solicitud.crear', 'Radicar una solicitud de SOAT', 'Crear una solicitud de SOAT desde el canal del cliente.'),
  op(`${SOAT_MAS} GET /cliente/masivo/:loteId`, 'soat.solicitud.crear', 'Radicar una solicitud de SOAT', 'Crear una solicitud de SOAT desde el canal del cliente.'),
  op(`${SOAT_MAS} GET /cliente/masivo/:loteId/rechazadas`, 'soat.solicitud.crear', 'Radicar una solicitud de SOAT', 'Crear una solicitud de SOAT desde el canal del cliente.'),
  op(`${SOAT_COMP} POST /cliente/incompletas/:id/factura`, 'soat.solicitud.crear', 'Radicar una solicitud de SOAT', 'Crear una solicitud de SOAT desde el canal del cliente.'),
  op(`${SOAT_COMP} POST /cliente/incompletas/:id/confirmar`, 'soat.solicitud.crear', 'Radicar una solicitud de SOAT', 'Crear una solicitud de SOAT desde el canal del cliente.'),
  op(`${SOAT_CLI} POST /cliente/factura/lectura`, 'soat.factura.leer', 'Leer la factura de venta del vehículo', 'Extraer del PDF de la factura los datos del vehículo para prellenar la solicitud.'),
  // HU #12997 (Feature #12841, diseño §11.1): lectura de las solicitudes que esperan al RUNT. Códigos
  // propios —el catálogo es «una función por ruta»— sembrados por la 0211 a todo rol que ya tenga
  // `soat.cola.ver` / `soat.solicitud.ver`. Textos byte a byte con la 0211.
  op(`${SOAT_INC} POST /cliente/incompletas/buscar`, 'soat.incompletas.buscar', 'Ver las solicitudes de SOAT por validar y descartadas', 'Recorrer las solicitudes que quedaron guardadas porque el RUNT no respondió, y las que se descartaron.'),
  // HU #12998: la ACCIÓN de reintentar la consulta al RUNT de una incompleta. Sembrada solo a admin
  // por la 0212 (P-8); el administrador la reparte. Textos byte a byte con la 0212.
  op(`${SOAT_INC} POST /cliente/incompletas/:id/reintentar`, 'soat.solicitud.reintentar_runt', 'Reintentar la consulta al RUNT de una solicitud de SOAT por validar', 'Volver a consultar el RUNT para completar, descartar o dejar por validar una solicitud que se guardó porque el RUNT no respondió.'),
  op(`${SOAT_INC} GET /cliente/incompletas/:id`, 'soat.incompleta.ver', 'Ver una solicitud de SOAT por validar o descartada', 'Abrir el detalle de una solicitud guardada sin validar con el RUNT: propietario, factura y motivo del descarte.'),
  op(`${SOAT_DOC} GET /:id/documentos-adicionales`, 'soat.documentos_adicionales.ver', 'Ver los documentos adicionales de una solicitud de SOAT', 'Abrir y descargar los documentos adicionales que el cliente adjuntó a la solicitud de SOAT.'),
  op(`${SOAT_DOC} POST /:id/documentos-adicionales`, 'soat.documentos_adicionales.cargar', 'Cargar documentos adicionales en una solicitud de SOAT', 'Adjuntar documentos adicionales a una solicitud de SOAT existente, en cualquier estado.'),
  op(`${SOAT_DOC} DELETE /:id/documentos-adicionales/:soporteId`, 'soat.documentos_adicionales.eliminar', 'Eliminar documentos adicionales de una solicitud de SOAT', 'Borrar definitivamente un documento adicional de una solicitud de SOAT, en cualquier estado, aunque lo haya cargado otra persona.'),

  // ── Impuestos ─────────────────────────────────────────────────────────────────────────────────
  op(`${IMP} GET /`, 'impuestos.cola.ver', 'Ver la cola de impuestos', 'Abrir la bandeja de trámites de impuesto vehicular.'),
  // HU #13838: consulta de gestión de Dr. Flit (valor en el body); misma lectura que la cola.
  op(`${IMP} POST /buscar`, 'impuestos.cola.ver', 'Ver la cola de impuestos', 'Abrir la bandeja de trámites de impuesto vehicular.'),
  op(`${IMP} GET /facetas`, 'impuestos.cola.filtrar', 'Filtrar la cola de impuestos', 'Leer los contadores y las facetas con las que se acota la bandeja.'),
  op(`${IMP} POST /export`, 'impuestos.excel.exportar', 'Exportar la cola de impuestos a Excel', 'Descargar el listado filtrado como archivo de Excel.'),
  // Bug #12642: guarda EN LÍNEA (`tieneFuncion` con `incluirPago: true`); textos byte a byte con la 0203.
  op(`${IMP} POST /export [incluirPago]`, 'impuestos.excel.exportar_pago', 'Exportar la cola de impuestos a Excel con datos de pago y trazabilidad', 'Descargar el listado filtrado con el valor liquidado y pagado, las fechas de solicitud y pago y el gestor.'),
  op(`${IMP} POST /soportes/zip`, 'impuestos.soportes.descargar', 'Descargar soportes de impuestos en ZIP', 'Bajar en un solo archivo los soportes de los trámites seleccionados.'),
  op(`${IMP} GET /:id`, 'impuestos.tramite.ver', 'Ver un trámite de impuestos', 'Abrir el detalle de un trámite concreto.'),
  op(`${IMP} GET /:id/historial`, 'impuestos.tramite.ver_historial', 'Ver el historial de un trámite de impuestos', 'Consultar la línea de tiempo de cambios de estado del trámite.'),
  op(`${IMP} GET /:id/soportes`, 'impuestos.tramite.ver_soportes', 'Ver los soportes de un trámite de impuestos', 'Listar y abrir los documentos adjuntos del trámite.'),
  op(`${IMP} GET /:id/factura-venta`, 'impuestos.factura.ver', 'Ver la factura de venta del trámite de impuestos', 'Abrir la factura de venta asociada al trámite.'),
  op(`${IMP} POST /:id/certificar`, 'impuestos.tramite.certificar', 'Certificar un trámite de impuestos', 'Dar por pagado y certificado el impuesto de un vehículo.'),
  op(`${IMP} POST /certificar`, 'impuestos.tramite.certificar_lote', 'Certificar trámites de impuestos en lote', 'Certificar de una vez todos los trámites seleccionados.'),
  op(`${IMP} GET /:id/certificado`, 'impuestos.certificado.descargar', 'Descargar el certificado de impuestos', 'Bajar el documento que acredita el pago del impuesto.'),
  op(`${IMP} POST /enviar`, 'impuestos.tramite.enviar', 'Enviar trámites de impuestos al gestor', 'Pasar trámites al gestor de impuestos del organismo.'),
  op(`${IMP} POST /:id/rechazar`, 'impuestos.tramite.rechazar', 'Rechazar un trámite de impuestos', 'Devolver el trámite al origen indicando por qué no procede.'),
  op(`${IMP} POST /:id/reactivar`, 'impuestos.tramite.reactivar', 'Reactivar un trámite de impuestos', 'Volver a poner en curso un trámite rechazado o detenido.'),
  op(`${IMP} POST /:id/reversar`, 'impuestos.tramite.reversar', 'Reversar un trámite de impuestos', 'Deshacer el último avance de estado del trámite.'),
  op(`${IMP} POST /:id/asumir-operaciones`, 'impuestos.tramite.asumir', 'Asumir un trámite de impuestos en Operaciones', 'Sacar el trámite del gestor del organismo y trabajarlo desde Operaciones (traspaso por contingencia).'),
  op(`${IMP} POST /:id/devolver-gestor`, 'impuestos.tramite.devolver', 'Devolver un trámite de impuestos al gestor', 'Regresar al gestor del organismo un trámite que Operaciones había asumido.'),
  op(`${IMP} POST /recibos`, 'impuestos.recibos.cargar', 'Cargar recibos de impuestos', 'Subir los recibos de pago y repartirlos por trámite.'),
  op(`${IMP} POST /:id/recibo-caja`, 'impuestos.recibos.cargar_caja', 'Cargar recibo de caja', 'Cargar sobre un impuesto con liquidación el recibo de caja del pago en ventanilla y dejarlo pagado.'),
  // HU #12833: textos byte a byte con la 0208.
  op(`${IMP_DIR} PATCH /:id/direccion`, 'impuestos.tramite.corregir_direccion', 'Corregir dirección del comprador', 'Guardar la dirección, municipio y departamento correctos del comprador de un trámite de impuestos.'),
  // HU #13269: textos byte a byte con la 0220. Nace sin rol (AC7).
  op(`${IMP_REEMP} POST /:id/recibos/reemplazar-pago`, 'impuestos.recibos.reemplazar', 'Reemplazar el comprobante de pago de un impuesto', 'Sustituir el comprobante de pago ya cargado en un impuesto por otro corregido y, si el trámite viene de FLIT 2, reenviarlo allá.'),
  // HU #14664: mismo código que certificar (quien certifica corrige/reintenta estos 3 campos).
  op(`${IMP_DOCFAC} PATCH /:id/documento-factura`, 'impuestos.tramite.certificar', 'Certificar un trámite de impuestos', 'Dar por pagado y certificado el impuesto de un vehículo.'),
  op(`${IMP_DOCFAC} POST /:id/documento-factura/reintentar`, 'impuestos.tramite.certificar', 'Certificar un trámite de impuestos', 'Dar por pagado y certificado el impuesto de un vehículo.'),
  // Un solo código para la pantalla: la acción lo absorbe (predecesor) y lo concede (apoyo).
  op(`${IMP_CERT} GET /certificacion-directa/catalogo`, 'impuestos.certificacion_directa.gestionar', 'Certificar un impuesto sin trámite', 'Cargar la factura de venta, consultar el RUNT por VIN y descargar el certificado.'),
  op(`${IMP_CERT} POST /certificacion-directa/extraer`, 'impuestos.certificacion_directa.gestionar', 'Certificar un impuesto sin trámite', 'Cargar la factura de venta, consultar el RUNT por VIN y descargar el certificado.'),
  op(`${IMP_CERT} GET /certificacion-directa`, 'impuestos.certificacion_directa.gestionar', 'Certificar un impuesto sin trámite', 'Cargar la factura de venta, consultar el RUNT por VIN y descargar el certificado.'),
  op(`${IMP_CERT} POST /certificacion-directa`, 'impuestos.certificacion_directa.gestionar', 'Certificar un impuesto sin trámite', 'Cargar la factura de venta, consultar el RUNT por VIN y descargar el certificado.'),
  op(`${IMP_CERT} GET /certificacion-directa/:id/factura`, 'impuestos.certificacion_directa.gestionar', 'Certificar un impuesto sin trámite', 'Cargar la factura de venta, consultar el RUNT por VIN y descargar el certificado.'),
  op(`${IMP_CERT} GET /certificacion-directa/:id/certificado`, 'impuestos.certificacion_directa.gestionar', 'Certificar un impuesto sin trámite', 'Cargar la factura de venta, consultar el RUNT por VIN y descargar el certificado.'),
  op(`${IMP_CERT} POST /certificacion-directa/:id/consultar`, 'impuestos.certificacion_directa.gestionar', 'Certificar un impuesto sin trámite', 'Cargar la factura de venta, consultar el RUNT por VIN y descargar el certificado.'),
  op(`${IMP_CERT} GET /certificacion-directa/:id`, 'impuestos.certificacion_directa.gestionar', 'Certificar un impuesto sin trámite', 'Cargar la factura de venta, consultar el RUNT por VIN y descargar el certificado.'),
  op(`${IMP_CERT} PATCH /certificacion-directa/:id`, 'impuestos.certificacion_directa.gestionar', 'Certificar un impuesto sin trámite', 'Cargar la factura de venta, consultar el RUNT por VIN y descargar el certificado.'),
  // HU #14665: eliminar, eliminar en lote y el ZIP de certificados; mismo código (la acción ya lo absorbe).
  op(`${IMP_CERT} DELETE /certificacion-directa/:id`, 'impuestos.certificacion_directa.gestionar', 'Certificar un impuesto sin trámite', 'Cargar la factura de venta, consultar el RUNT por VIN y descargar el certificado.'),
  op(`${IMP_CERT} POST /certificacion-directa/eliminar-lote`, 'impuestos.certificacion_directa.gestionar', 'Certificar un impuesto sin trámite', 'Cargar la factura de venta, consultar el RUNT por VIN y descargar el certificado.'),
  // Épica #14713 (ADR-0056): lista blanca de clases de la regla de cilindraje. La lectura reutiliza la de la cola; la
  // escritura nace en el árbol, absorbida por `accion.impuestos.editar_clases_bajo_cilindraje` (solo `admin`, 0330).
  op(`${IMP_CLBC} GET /`, 'impuestos.cola.ver', 'Ver la cola de impuestos', 'Abrir la bandeja de trámites de impuesto vehicular.'),
  op(`${IMP_CLBC} POST /`, 'impuestos.clases_bajo_cilindraje.editar', 'Editar clases de bajo cilindraje', 'Agregar o quitar las clases de vehículo a las que aplica la regla de cilindraje (≤125 cc no aplica impuesto).'),
  op(`${IMP_CLBC} DELETE /:id`, 'impuestos.clases_bajo_cilindraje.editar', 'Editar clases de bajo cilindraje', 'Agregar o quitar las clases de vehículo a las que aplica la regla de cilindraje (≤125 cc no aplica impuesto).'),
  op(`${IMP_CERT} POST /certificacion-directa/certificados/zip`, 'impuestos.certificacion_directa.gestionar', 'Certificar un impuesto sin trámite', 'Cargar la factura de venta, consultar el RUNT por VIN y descargar el certificado.'),

  // ── Derechos de tránsito ──────────────────────────────────────────────────────────────────────
  op(`${DER} GET /`, 'derechos.cola.ver', 'Ver los derechos de tránsito', 'Abrir el listado de recibos de derechos cobrados por el organismo.'),
  // HU #13838: consulta de gestión de Dr. Flit (valor en el body); misma lectura que el listado.
  op(`${DER} POST /buscar`, 'derechos.cola.ver', 'Ver los derechos de tránsito', 'Abrir el listado de recibos de derechos cobrados por el organismo.'),
  op(`${DER} GET /facetas`, 'derechos.cola.filtrar', 'Filtrar los derechos de tránsito', 'Leer los contadores y las facetas del listado de derechos.'),
  op(`${DER} POST /cargar`, 'derechos.recibos.cargar', 'Cargar recibos de derechos de tránsito', 'Subir los archivos de recibos para que el sistema los lea y los cruce.'),
  op(`${DER} GET /drive/archivos`, 'derechos.drive.listar', 'Ver los archivos de derechos en Drive', 'Listar los recibos que esperan proceso en la carpeta de Drive.'),
  op(`${DER} GET /drive/registro`, 'derechos.drive.ver_registro', 'Ver el registro de proceso de Drive', 'Consultar qué archivos de Drive se procesaron y con qué resultado.'),
  op(`${DER} POST /drive/procesar`, 'derechos.drive.procesar', 'Procesar los recibos de Drive', 'Lanzar la lectura de los recibos pendientes en la carpeta de Drive.'),
  // Épica #15156 (ADR-0067): renovar sesión OneDrive SITTI; reutiliza `derechos.drive.procesar`
  // (admin-only; AC6 auditor observa, no ejecuta; sin función nueva ni siembra).
  op(`${DER} POST /drive/sesion/iniciar`, 'derechos.drive.procesar', 'Procesar los recibos de Drive', 'Lanzar la lectura de los recibos pendientes en la carpeta de Drive.'),
  op(`${DER} GET /drive/sesion/estado`, 'derechos.drive.procesar', 'Procesar los recibos de Drive', 'Lanzar la lectura de los recibos pendientes en la carpeta de Drive.'),
  op(`${DER} POST /drive/sesion/cancelar`, 'derechos.drive.procesar', 'Procesar los recibos de Drive', 'Lanzar la lectura de los recibos pendientes en la carpeta de Drive.'),
  // Épica #15156: corrida automática y «Procesar todo»; mismo permiso que procesar (sin función nueva).
  op(`${DER} GET /drive/automatico`, 'derechos.drive.listar', 'Ver los archivos de derechos en Drive', 'Listar los recibos que esperan proceso en la carpeta de Drive.'),
  op(`${DER} PUT /drive/automatico`, 'derechos.drive.procesar', 'Procesar los recibos de Drive', 'Lanzar la lectura de los recibos pendientes en la carpeta de Drive.'),
  op(`${DER} GET /drive/lote/previa`, 'derechos.drive.procesar', 'Procesar los recibos de Drive', 'Lanzar la lectura de los recibos pendientes en la carpeta de Drive.'),
  op(`${DER} GET /drive/lote`, 'derechos.drive.procesar', 'Procesar los recibos de Drive', 'Lanzar la lectura de los recibos pendientes en la carpeta de Drive.'),
  op(`${DER} POST /drive/lote`, 'derechos.drive.procesar', 'Procesar los recibos de Drive', 'Lanzar la lectura de los recibos pendientes en la carpeta de Drive.'),
  op(`${DER} POST /drive/lote/detener`, 'derechos.drive.procesar', 'Procesar los recibos de Drive', 'Lanzar la lectura de los recibos pendientes en la carpeta de Drive.'),
  op(`${DER} GET /candidatos/:placa`, 'derechos.candidatos.ver', 'Ver los trámites candidatos de una placa', 'Consultar a qué trámites podría corresponder un recibo por su placa.'),
  op(`${DER} GET /soporte/:id`, 'derechos.soporte.descargar', 'Descargar el soporte de un derecho', 'Abrir el archivo del recibo de derechos.'),

  // ── Revisión OCR ──────────────────────────────────────────────────────────────────────────────
  op(`${REV} GET /`, 'revisiones.cola.ver', 'Ver la cola de revisión OCR', 'Abrir la bandeja de campos que el OCR dejó dudosos.'),
  op(`${REV} GET /campos/:modulo`, 'revisiones.campos.ver', 'Ver los campos revisables de un módulo', 'Consultar qué campos entran a revisión en cada módulo.'),
  op(`${REV} GET /soporte/:soporteId/archivo`, 'revisiones.soporte.descargar', 'Abrir el documento en revisión', 'Ver el archivo original del que salió el dato dudoso.'),
  op(`${REV} POST /:id/resolver`, 'revisiones.revision.resolver', 'Resolver una revisión OCR', 'Confirmar o corregir el valor leído y darlo por bueno.'),
  // Bug #14569 (punto 8): el buscador de trámite solo sirve a resolver → misma función, nombre y descripción byte a byte.
  op(`${REV} POST /:id/candidatos/buscar`, 'revisiones.revision.resolver', 'Resolver una revisión OCR', 'Confirmar o corregir el valor leído y darlo por bueno.'),
  // Bug #14569 (punto 9): reintentar la lectura OCR solo sirve a resolver → misma función, nombre y descripción byte a byte.
  op(`${REV} POST /:id/reintentar-lectura`, 'revisiones.revision.resolver', 'Resolver una revisión OCR', 'Confirmar o corregir el valor leído y darlo por bueno.'),
  op(`${REV} POST /:id/descartar`, 'revisiones.revision.descartar', 'Descartar una revisión OCR', 'Cerrar la revisión sin cambiar el dato.'),

  // ── Lotes «entregado» para FLIT 2 (Épica #14782, ADR-0057) ─────────────────────────────────────
  // Reemplazan la compuerta y el «Entregar» retirados. Nacen en el árbol (no se siembran como `operacion`), absorbidas
  // por `accion.tramites.generar_lote_entrega` / `accion.tramites.ver_lotes_entrega` (0340). Montaje cerrado a enlaces.
  op(`${LOT} POST /previsualizar`, 'tramites.lotes.generar', 'Generar lotes para FLIT 2', 'Armar el lote de trámites listos que FLIT 2 pasa a Entregado, y anularlo.'),
  op(`${LOT} POST /`, 'tramites.lotes.generar', 'Generar lotes para FLIT 2', 'Armar el lote de trámites listos que FLIT 2 pasa a Entregado, y anularlo.'),
  op(`${LOT} POST /:loteId/anular`, 'tramites.lotes.generar', 'Generar lotes para FLIT 2', 'Armar el lote de trámites listos que FLIT 2 pasa a Entregado, y anularlo.'),
  op(`${LOT} GET /`, 'tramites.lotes.ver', 'Ver lotes para FLIT 2', 'Consultar los lotes enviados a FLIT 2, su texto y el avance de cada trámite.'),
  op(`${LOT} GET /:loteId`, 'tramites.lotes.ver', 'Ver lotes para FLIT 2', 'Consultar los lotes enviados a FLIT 2, su texto y el avance de cada trámite.'),
  op(`${LOT} POST /:loteId/items/buscar`, 'tramites.lotes.ver', 'Ver lotes para FLIT 2', 'Consultar los lotes enviados a FLIT 2, su texto y el avance de cada trámite.'),

  // ── Trámites FLITO ────────────────────────────────────────────────────────────────────────────
  op(`${TRA} GET /`, 'tramites.cola.ver', 'Ver la cola de trámites FLITO', 'Abrir la bandeja de trámites de SOAT e impuestos.'),
  op(`${TRA} GET /facetas`, 'tramites.cola.filtrar', 'Filtrar la cola de trámites FLITO', 'Leer los contadores y las facetas de la bandeja.'),
  op(`${TRA} GET /:id/historial`, 'tramites.tramite.ver_historial', 'Ver el historial de un trámite FLITO', 'Consultar la línea de tiempo del trámite.'),
  // Épica #14560 (ADR-0046): el detalle del trámite reutiliza `tramites.cola.ver` del listado (sin función nueva ni siembra).
  op(`${TRA} GET /:id/detalle`, 'tramites.cola.ver', 'Ver la cola de trámites FLITO', 'Abrir la bandeja de trámites de SOAT e impuestos.'),
  // Épica #14560 (ADR-0045): vistas compartidas y predeterminada general. Nace en el árbol, absorbida por
  // `accion.tramites.administrar_vistas_columnas` (solo `admin`, 0305). En la general va en la ruta; en las
  // compartidas, en línea (`tieneFuncion` en `actorDe`), porque el alcance viene en el cuerpo.
  op(`${VCOL} PUT /:tablaId/predeterminada/general`, 'tramites.vistas_columnas.administrar', 'Administrar vistas de columnas', 'Crear vistas de columnas para todos y fijar la predeterminada general.'),
  op(`${VCOL} POST * [compartidas]`, 'tramites.vistas_columnas.administrar', 'Administrar vistas de columnas', 'Crear vistas de columnas para todos y fijar la predeterminada general.'),
  // Épica #14783 (ADR-0052): Reemplazar/Eliminar un soporte (router factory montado en trámites, SOAT e impuestos). Nace
  // en el árbol, absorbida por `accion.tramites.cambiar_soportes` (solo `admin`, 0324 provisional). Las 3 lecturas del
  // mismo fichero reutilizan la «Ver soportes» de cada contexto (lista blanca de `permisos.reconduccion-cierre`).
  op(`${SCAMB} POST /:id/soportes/:soporteId/reemplazar`, 'tramites.soportes.cambiar', 'Reemplazar o eliminar soportes', 'Reemplazar o eliminar un soporte vigente de SOAT, derecho o impuesto de un trámite en curso. El anterior queda como evidencia.'),
  op(`${SCAMB} POST /:id/soportes/:soporteId/eliminar`, 'tramites.soportes.cambiar', 'Reemplazar o eliminar soportes', 'Reemplazar o eliminar un soporte vigente de SOAT, derecho o impuesto de un trámite en curso. El anterior queda como evidencia.'),
  // Bug #15126: carga manual de contingencia de SOAT e impuesto pagado desde el trámite (Asignado/Entregado/Aprobado). Nace
  // en el árbol, absorbida por `accion.tramites.registrar_soportes_manual` (solo `admin`, 0375).
  op(`${TRA} POST /:id/soat-manual`, 'tramites.soportes.registrar_manual', 'Registrar SOAT o impuesto manualmente', 'Cargar el comprobante de un SOAT o impuesto ya pagado de un trámite Asignado, Entregado o Aprobado, sin pasar por la solicitud. Queda pagado.'),
  op(`${TRA} POST /:id/impuesto-manual`, 'tramites.soportes.registrar_manual', 'Registrar SOAT o impuesto manualmente', 'Cargar el comprobante de un SOAT o impuesto ya pagado de un trámite Asignado, Entregado o Aprobado, sin pasar por la solicitud. Queda pagado.'),
  op(`${TRA} GET /:id/soportes`, 'tramites.tramite.ver_soportes', 'Ver los soportes de un trámite FLITO', 'Listar y abrir los documentos del trámite.'),
  // Épica #14713: la factura de venta de FLIT desde el trámite, con o sin impuesto; es uno más de sus documentos.
  op(`${TRA} GET /:id/factura-venta`, 'tramites.tramite.ver_soportes', 'Ver los soportes de un trámite FLITO', 'Listar y abrir los documentos del trámite.'),
  // Bug #15272: nace en el árbol, absorbida por `accion.tramites.exportar` (solo `admin`, 0396).
  op(`${TRA} POST /exportar`, 'tramites.excel.exportar', 'Exportar trámites a Excel', 'Descargar en Excel la información base de los trámites, con los datos personales de compradores y gestor.'),
  op(`${TRA} POST /soportes/zip`, 'tramites.soportes.descargar', 'Descargar soportes de trámites en ZIP', 'Bajar en un solo archivo los soportes de los trámites seleccionados.'),
  op(`${TRA} POST /crear-empresa`, 'tramites.empresa.crear', 'Crear una empresa cliente', 'Dar de alta la compañía a la que se le van a radicar trámites.'),
  op(`${TRA} POST /demo`, 'tramites.demo.sembrar', 'Sembrar datos de demostración', 'Crear trámites de ejemplo para mostrar el producto.'),
  op(`${TRA} POST /solicitar-soat`, 'tramites.solicitud.pedir_soat', 'Solicitar SOAT para un vehículo', 'Radicar un trámite de SOAT desde Operaciones.'),
  op(`${TRA} POST /solicitar-impuestos`, 'tramites.solicitud.pedir_impuestos', 'Solicitar impuestos para un vehículo', 'Radicar un trámite de impuesto vehicular desde Operaciones.'),
  op(`${TRA} POST /solicitar-ambos`, 'tramites.solicitud.pedir_ambos', 'Solicitar SOAT e impuestos a la vez', 'Radicar los dos trámites del vehículo en una sola operación.'),
  op(`${TRA} POST /novedades/buscar`, 'tramites.cola.ver', 'Ver la cola de trámites FLITO', 'Abrir la bandeja de trámites de SOAT e impuestos.'),
  // HU #13836: consulta de gestión de Dr. Flit (valor en el body); misma lectura que el listado.
  op(`${TRA} POST /buscar`, 'tramites.cola.ver', 'Ver la cola de trámites FLITO', 'Abrir la bandeja de trámites de SOAT e impuestos.'),
  op(`${TRA} POST /:id/desbloquear-autogestion`, 'tramites.autogestion.desbloquear', 'Desbloquear la autogestión del cliente', 'Permitir que el cliente vuelva a radicar por su cuenta.'),
  op(`${TRA} POST /:id/revocar-autogestion`, 'tramites.autogestion.revocar', 'Revocar la autogestión del cliente', 'Quitarle al cliente la posibilidad de radicar por su cuenta.'),

  // ── Tablero y bitácora ────────────────────────────────────────────────────────────────────────
  op(`${TAB} GET /`, 'tablero.tablero.ver', 'Ver el tablero FLITO', 'Consultar los indicadores consolidados de la operación.'),
  op(`${BIT} GET /`, 'bitacora.bitacora.ver', 'Ver la bitácora', 'Consultar el registro de quién cambió qué y cuándo.'),
  op(`${BIT} GET /:resource/:resourceId`, 'bitacora.bitacora.ver_recurso', 'Ver la bitácora de un registro', 'Consultar el historial de auditoría de un registro concreto.'),

  // ── Logística ─────────────────────────────────────────────────────────────────────────────────
  op(`${LOG} GET /`, 'logistica.consola.ver', 'Ver la consola de logística', 'Abrir la trazabilidad de documentos en tránsito.'),
  op(`${LOG} GET /facetas`, 'logistica.consola.filtrar', 'Filtrar la consola de logística', 'Leer los contadores y las facetas de la consola.'),
  // HU #14351 (H3): las facetas también pasan con `traslado.registrar` (en línea), aunque falte `consola.filtrar`.
  op(`${LOG} GET /facetas [registraTraslados]`, 'logistica.traslado.registrar', 'Registrar un viaje de logística', 'Registrar el viaje a cliente de las LT de una compañía, con el precio congelado.'),
  // HU #14351: búsqueda por body de la consola (PII fuera de la URL); reutiliza `consola.ver`.
  op(`${LOG} POST /buscar`, 'logistica.consola.ver', 'Ver la consola de logística', 'Abrir la trazabilidad de documentos en tránsito.'),
  op(`${LOG} GET /:id`, 'logistica.documento.ver', 'Ver un documento en logística', 'Consultar el detalle y el recorrido de un documento.'),
  // HU #14124: las dos lecturas de la línea de tiempo reutilizan la misma función (sin función nueva ni siembra).
  op(`${LOG} GET /documentos/:id/linea-tiempo`, 'logistica.documento.ver', 'Ver un documento en logística', 'Consultar el detalle y el recorrido de un documento.'),
  op(`${LOG} GET /tramites/:tramiteId/linea-tiempo`, 'logistica.documento.ver', 'Ver un documento en logística', 'Consultar el detalle y el recorrido de un documento.'),
  op(`${LOG} GET /mi-ruta`, 'logistica.ruta.ver', 'Ver mi ruta de mensajería', 'Consultar las recogidas y entregas asignadas al mensajero.'),
  op(`${LOG} GET /actas`, 'logistica.actas.listar', 'Ver las actas de logística', 'Listar las actas de despacho y entrega.'),
  op(`${LOG} GET /actas/:id`, 'logistica.actas.ver', 'Ver un acta de logística', 'Abrir el detalle de un acta y sus documentos.'),
  // HU #14353 (R1): mensajeros a los que se puede despachar el acta; reutiliza `actas.despachar`.
  op(`${LOG} GET /actas/:id/mensajeros`, 'logistica.actas.despachar', 'Despachar un acta', 'Poner en ruta el acta y sus documentos.'),
  op(`${LOG} GET /actas/:id/pdf`, 'logistica.actas.descargar', 'Descargar el PDF de un acta', 'Bajar el acta firmada en formato PDF.'),
  op(`${LOG} POST /validar-lt`, 'logistica.lt.validar', 'Validar un número de guía', 'Comprobar que la guía de transporte existe y corresponde.'),
  op(`${LOG} POST /consultar-vehiculo`, 'logistica.documento.escanear', 'Escanear un documento en campo', 'Registrar el paso de un documento leyendo su código de barras.'),
  op(`${LOG} POST /escanear`, 'logistica.documento.escanear', 'Escanear un documento en campo', 'Registrar el paso de un documento leyendo su código de barras.'),
  // HU #14348 (ADR-0039 §7.3): guarda en línea, según el cuerpo. Sin `dejarPendiente`, basta `escanear`.
  op(`${LOG} POST /escanear [dejarPendiente]`, 'logistica.documento.dejar_pendiente', 'Dejar una licencia pendiente de trámite', 'Registrar una licencia sin elegir su trámite, cuando el vehículo tiene varios, para que Operaciones lo resuelva después.'),
  // HU #14110 (ADR-0030 §17): función NUEVA para confirmar la recogida y consultar mis recogidas (ya no `escanear`).
  op(`${LOG} POST /recogidas/confirmar`, 'logistica.recogida.confirmar', 'Confirmar la recogida con la firma del organismo', 'Registrar la firma del funcionario del organismo y generar un acta de organismo por compañía y consultar mis recogidas.'),
  op(`${LOG} GET /recogidas/mias`, 'logistica.recogida.confirmar', 'Confirmar la recogida con la firma del organismo', 'Registrar la firma del funcionario del organismo y generar un acta de organismo por compañía y consultar mis recogidas.'),
  op(`${LOG} GET /recogidas/pendientes-firma`, 'logistica.recogida.confirmar', 'Confirmar la recogida con la firma del organismo', 'Registrar la firma del funcionario del organismo y generar un acta de organismo por compañía y consultar mis recogidas.'),
  op(`${LOG} GET /recogidas/:firmanteId`, 'logistica.recogida.confirmar', 'Confirmar la recogida con la firma del organismo', 'Registrar la firma del funcionario del organismo y generar un acta de organismo por compañía y consultar mis recogidas.'),
  // HU #14110: función NUEVA (PII). Ver la cédula completa del funcionario que firmó la recogida del organismo.
  // HU #14143 (ADR-0030 §17.3): función NUEVA para resolver el trámite de una LT pendiente.
  op(`${LOG} GET /pendientes-tramite`, 'logistica.documento.resolver_tramite', 'Resolver el trámite de una LT pendiente', 'Elegir a qué trámite corresponde una LT escaneada sin trámite y consultar la bandeja de pendientes.'),
  op(`${LOG} GET /documentos/:id/candidatos-tramite`, 'logistica.documento.resolver_tramite', 'Resolver el trámite de una LT pendiente', 'Elegir a qué trámite corresponde una LT escaneada sin trámite y consultar la bandeja de pendientes.'),
  op(`${LOG} POST /documentos/:id/resolver-tramite`, 'logistica.documento.resolver_tramite', 'Resolver el trámite de una LT pendiente', 'Elegir a qué trámite corresponde una LT escaneada sin trámite y consultar la bandeja de pendientes.'),
  op(`${LOG} POST /recogidas/:firmanteId/documento`, 'logistica.actas.ver_documento_firmante', 'Ver la cédula del firmante de un acta', 'Consultar la cédula completa del funcionario que firmó el acta de organismo, cada consulta queda registrada.'),
  op(`${LOG} POST /documentos/:id/novedad`, 'logistica.documento.reportar_novedad', 'Reportar una novedad de entrega', 'Dejar constancia de que la entrega no se pudo completar y por qué.'),
  op(`${LOG} POST /traslados`, 'logistica.traslado.registrar', 'Registrar un viaje de logística', 'Registrar el viaje a cliente de las LT de una compañía, con el precio congelado.'),
  // HU #14125: pestaña Entregas. Misma función que GET /; nombre y descripción byte a byte (sin función nueva ni siembra).
  op(`${LOG} POST /traslados/buscar`, 'logistica.consola.ver', 'Ver la consola de logística', 'Abrir la trazabilidad de documentos en tránsito.'),
  op(`${LOG} POST /traslados/:id/despachar`, 'logistica.actas.despachar', 'Despachar un acta', 'Poner en ruta el acta y sus documentos.'),
  // HU #14122: la guarda es en línea según el destino del viaje. Cliente sigue en `entregar`; FLIT pide `firmar_flit`.
  op(`${LOG} POST /traslados/:id/entregar [entregar]`, 'logistica.actas.entregar', 'Entregar un acta', 'Registrar la entrega del acta en destino.'),
  op(`${LOG} POST /traslados/:id/entregar [firmarFlit]`, 'logistica.actas.firmar_flit', 'Firmar la llegada a FLIT', 'Registrar la firma de quien recibe el viaje en las instalaciones de FLIT. No lleva cédula: el nombre y el usuario salen de la sesión.'),
  op(`${LOG} POST /traslados/:id/devolucion`, 'logistica.actas.devolver', 'Devolver un acta', 'Registrar que el acta vuelve sin haberse entregado.'),
  op(`${LOG} POST /traslados/:id/anular`, 'logistica.traslado.anular', 'Anular un viaje de logística', 'Anular un viaje a cliente que aún no se ha despachado. El precio congelado se conserva.'),
  op(`${LOG} POST /cerrar-lote`, 'logistica.lote.cerrar', 'Cerrar un lote de logística', 'Dar por armado el lote de documentos que va a despacharse.'),
  op(`${LOG} POST /actas/:id/despachar`, 'logistica.actas.despachar', 'Despachar un acta', 'Poner en ruta el acta y sus documentos.'),
  op(`${LOG} POST /actas/:id/entregar`, 'logistica.actas.entregar', 'Entregar un acta', 'Registrar la entrega del acta en destino.'),
  // HU #13425: en línea (`ctxConPropiedad`), para mi ruta, entregar y devolver. Sin ella, solo las propias (CA-11).
  op(`${LOG} POST /actas/:id/entregar [operarAjenas]`, 'logistica.actas.operar_ajenas', 'Operar actas asignadas a otro mensajero', 'Entregar, devolver y ver en la ruta las actas asignadas a otros usuarios, no solo las propias.'),
  op(`${LOG} POST /actas/:id/devolucion`, 'logistica.actas.devolver', 'Devolver un acta', 'Registrar que el acta vuelve sin haberse entregado.'),
  op(`${LOG} POST /documentos/:id/reversar`, 'logistica.documento.reversar', 'Reversar un paso de logística', 'Deshacer el último movimiento registrado sobre el documento.'),
  // HU #14119: catálogo de motivos de llegada a FLIT (las 4 rutas, misma función).
  op(`${LOGM} GET / [listar]`, 'logistica.motivos.gestionar', 'Gestionar catálogos de Logística', 'Crear, editar y activar o desactivar los catálogos de Logística: motivos de viaje y documentos que se recogen. No se borra: el histórico los conserva.'),
  op(`${LOGM} POST /`, 'logistica.motivos.gestionar', 'Gestionar catálogos de Logística', 'Crear, editar y activar o desactivar los catálogos de Logística: motivos de viaje y documentos que se recogen. No se borra: el histórico los conserva.'),
  op(`${LOGM} PATCH /:id`, 'logistica.motivos.gestionar', 'Gestionar catálogos de Logística', 'Crear, editar y activar o desactivar los catálogos de Logística: motivos de viaje y documentos que se recogen. No se borra: el histórico los conserva.'),
  op(`${LOGM} PATCH /:id/estado`, 'logistica.motivos.gestionar', 'Gestionar catálogos de Logística', 'Crear, editar y activar o desactivar los catálogos de Logística: motivos de viaje y documentos que se recogen. No se borra: el histórico los conserva.'),
  op(`${LOGDC} GET /`, 'logistica.motivos.gestionar', 'Gestionar catálogos de Logística', 'Crear, editar y activar o desactivar los catálogos de Logística: motivos de viaje y documentos que se recogen. No se borra: el histórico los conserva.'),
  op(`${LOGDC} POST /`, 'logistica.motivos.gestionar', 'Gestionar catálogos de Logística', 'Crear, editar y activar o desactivar los catálogos de Logística: motivos de viaje y documentos que se recogen. No se borra: el histórico los conserva.'),
  op(`${LOGDC} PATCH /:id`, 'logistica.motivos.gestionar', 'Gestionar catálogos de Logística', 'Crear, editar y activar o desactivar los catálogos de Logística: motivos de viaje y documentos que se recogen. No se borra: el histórico los conserva.'),
  op(`${LOGDC} PATCH /:id/estado`, 'logistica.motivos.gestionar', 'Gestionar catálogos de Logística', 'Crear, editar y activar o desactivar los catálogos de Logística: motivos de viaje y documentos que se recogen. No se borra: el histórico los conserva.'),
  // Épica #15021 (ADR-0062, §7.1): la recogida del día. Lectura → `ver`; Operaciones → `operar`; cambio de mensajero → `asignar`.
  op(`${LOGR} GET /hoy`, 'logistica.recogida.ver', ...REC_VER),
  op(`${LOGR} POST /hoy/buscar`, 'logistica.recogida.ver', ...REC_VER),
  op(`${LOGR} POST /documentos/acciones`, 'logistica.recogida.operar', ...REC_OPERAR),
  op(`${LOGR} GET /proveedores/:proveedorId/mensajeros`, 'logistica.recogida.ver', ...REC_VER),
  op(`${LOGR} POST /envios`, 'logistica.recogida.operar', ...REC_OPERAR),
  op(`${LOGR} PUT /ots/:otId/mensajero`, 'logistica.recogida.asignar', ...REC_ASIGNAR),
  op(`${LOGR} POST /devoluciones`, 'logistica.recogida.operar', ...REC_OPERAR),
  op(`${LOGR} POST /ots/:otId/liberar`, 'logistica.recogida.operar', ...REC_OPERAR),
  op(`${LOGR} GET /parametros`, 'logistica.recogida.ver', ...REC_VER),
  op(`${LOGR} PUT /parametros`, 'logistica.recogida.operar', ...REC_OPERAR),
  op(`${LOGR} GET /festivos`, 'logistica.recogida.ver', ...REC_VER),
  op(`${LOGR} POST /festivos`, 'logistica.recogida.operar', ...REC_OPERAR),
  op(`${LOGR} DELETE /festivos/:fecha`, 'logistica.recogida.operar', ...REC_OPERAR),
  op(`${LOGR} GET /organismos`, 'logistica.recogida.ver', ...REC_VER),
  op(`${LOGR} PUT /organismos/:codigo/en-ruta`, 'logistica.recogida.operar', ...REC_OPERAR),
  op(`${LOGR} POST /cierres-historicos/:tramiteId/reabrir`, 'logistica.recogida.operar', ...REC_OPERAR),
  // Épica #15021 (bloque 4, 0366): la libreta de direcciones de entrega por compañía.
  op(`${LOGD} GET /companias`, 'logistica.direcciones.ver', ...DIR_VER),
  op(`${LOGD} GET /companias/:companiaId`, 'logistica.direcciones.ver', ...DIR_VER),
  op(`${LOGD} POST /companias/:companiaId`, 'logistica.direcciones.gestionar', ...DIR_GESTIONAR),
  op(`${LOGD} PATCH /:id`, 'logistica.direcciones.gestionar', ...DIR_GESTIONAR),
  op(`${LOGD} POST /:id/predeterminada`, 'logistica.direcciones.gestionar', ...DIR_GESTIONAR),
  op(`${LOGD} POST /:id/desactivar`, 'logistica.direcciones.gestionar', ...DIR_GESTIONAR),
  // Épica #15021, bloque 2 (la ruta del mensajero): marcar y cerrar → `confirmar`; el extra → `escanear`; novedades y
  // avance de la OT → `ver`; resolver una novedad → `operar`. Sin función nueva ni siembra.
  op(`${LOGR} POST /items/:itemId/marcar`, 'logistica.recogida.confirmar', ...REC_CONFIRMAR),
  op(`${LOGR} POST /ots/:otId/extras`, 'logistica.documento.escanear', ...DOC_ESCANEAR),
  op(`${LOGR} POST /ots/:otId/cerrar`, 'logistica.recogida.confirmar', ...REC_CONFIRMAR),
  op(`${LOGR} GET /novedades`, 'logistica.recogida.ver', ...REC_VER),
  op(`${LOGR} POST /novedades/:id/resolver`, 'logistica.recogida.operar', ...REC_OPERAR),
  op(`${LOGR} GET /ots/:otId/items`, 'logistica.recogida.ver', ...REC_VER),
  // Épica #15055, B2 (ADR-0064): el muro de la cuenta. Funciones ya sembradas (0360).
  op(`${LOGR} POST /muro/buscar`, 'logistica.recogida.ver', ...REC_VER),
  op(`${LOGR} POST /muro/agregar`, 'logistica.recogida.operar', ...REC_OPERAR),
  op(`${LOGR} POST /muro/quitar`, 'logistica.recogida.operar', ...REC_OPERAR),
  // Épica #15021, bloque 5: el historial por placa. Misma función (y mismos textos) que las otras lecturas del documento.
  op(`${LOGH} POST /buscar`, 'logistica.consola.ver', 'Ver la consola de logística', 'Abrir la trazabilidad de documentos en tránsito.'),
  // Épica #15021 (N2, 0368): la API de FLIT. Solo `logistica.flit.recibir` es nueva; las demás reusan su función.
  op(`${LOGF} GET /en-camino`, 'logistica.consola.ver', ...FLIT_CONSOLA_VER),
  op(`${LOGF} GET /en-flit`, 'logistica.consola.ver', ...FLIT_CONSOLA_VER),
  op(`${LOGF} GET /companias/:companiaId/mensajeros`, 'logistica.traslado.registrar', ...FLIT_TRASLADO_REGISTRAR),
  op(`${LOGF} POST /recepciones`, 'logistica.flit.recibir', ...FLIT_RECIBIR),
  op(`${LOGF} POST /recepciones/correo`, 'logistica.flit.recibir', ...FLIT_RECIBIR),
  op(`${LOGF} POST /entregas-programadas`, 'logistica.traslado.registrar', ...FLIT_TRASLADO_REGISTRAR),
  op(`${LOGF} POST /salidas-externas`, 'logistica.traslado.registrar', ...FLIT_TRASLADO_REGISTRAR),
  op(`${LOGF} POST /lineas/aplicar-tarifa`, 'logistica.traslado.registrar', ...FLIT_TRASLADO_REGISTRAR),
  op(`${LOGF} POST /traslados/:id/entregado-transportadora`, 'logistica.actas.entregar', ...FLIT_ACTAS_ENTREGAR),
  // N2 (servicios), en línea: `guardar: true` en la dirección (programar y paquetería) agrega a la libreta de la compañía.
  op(`${LOGF} POST /entregas-programadas [guardarDireccion]`, 'logistica.direcciones.gestionar', ...DIR_GESTIONAR),
  op(`${LOGF} POST /salidas-externas [guardarDireccion]`, 'logistica.direcciones.gestionar', ...DIR_GESTIONAR),

  // ── Bolsas prepago ────────────────────────────────────────────────────────────────────────────
  op(`${BOL} GET /consolidado`, 'bolsas.consolidado.ver', 'Ver el consolidado de bolsas', 'Consultar el saldo agregado de todas las bolsas prepago.'),
  op(`${BOL} GET /riesgo`, 'bolsas.riesgo.ver', 'Ver el riesgo de saldo', 'Consultar qué bolsas están cerca de quedarse sin fondos.'),
  op(`${BOL} GET /alertas`, 'bolsas.alertas.ver', 'Ver las alertas de bolsas', 'Consultar los avisos de saldo bajo y de movimientos atípicos.'),
  op(`${BOL} GET /:companiaId`, 'bolsas.bolsa.ver', 'Ver la bolsa de una compañía', 'Consultar el saldo y el estado de la bolsa de un cliente.'),
  op(`${BOL} GET /:companiaId/movimientos`, 'bolsas.movimientos.ver', 'Ver los movimientos de una bolsa', 'Recorrer las entradas y salidas de dinero de la bolsa.'),
  op(`${BOL} POST /:companiaId/recargas`, 'bolsas.recarga.registrar', 'Registrar una recarga de bolsa', 'Abonar dinero a la bolsa del cliente con su soporte.'),
  op(`${BOL} GET /soportes/:soporteId`, 'bolsas.soporte.descargar', 'Descargar el soporte de un movimiento', 'Abrir el comprobante que respalda un movimiento de bolsa.'),
  op(`${BOL} GET /:companiaId/extracto`, 'bolsas.extracto.descargar', 'Descargar el extracto de una bolsa', 'Bajar el estado de cuenta de la bolsa del cliente.'),
  op(`${BOL} POST /:companiaId/movimientos-manuales`, 'bolsas.movimiento.registrar', 'Registrar un movimiento manual', 'Cargar a mano una entrada o salida que no vino de un trámite.'),
  op(`${BOL} POST /:companiaId/movimientos/:movimientoId/correccion`, 'bolsas.movimiento.corregir', 'Corregir un movimiento de bolsa', 'Rectificar un movimiento ya registrado dejando el rastro.'),
  op(`${BOL} GET /:companiaId/cierres`, 'bolsas.cierres.ver', 'Ver los cierres de una bolsa', 'Consultar los cortes de periodo ya cerrados.'),
  op(`${BOL} POST /:companiaId/cierres`, 'bolsas.cierre.crear', 'Cerrar un periodo de bolsa', 'Cuadrar y cerrar el periodo de la bolsa del cliente.'),
  // HU #13889 (ADR-0028) — expediente documental de la compañía. Las 4 guardas piden dos operaciones;
  // las conceden `accion.bolsas.ver_documentos` / `accion.bolsas.cargar_documentos` (arbol/acciones-finanzas.ts).
  op(`${BDOC} GET /companias/:companiaId`, 'bolsas.documentos.ver', 'Ver los documentos de la compañía', 'Consultar el expediente documental de la compañía, su historial y descargar sus archivos.'),
  op(`${BDOC} GET /companias/:companiaId/tipos/:tipo/historial`, 'bolsas.documentos.ver', 'Ver los documentos de la compañía', 'Consultar el expediente documental de la compañía, su historial y descargar sus archivos.'),
  op(`${BDOC} GET /documentos/:documentoId/archivo`, 'bolsas.documentos.ver', 'Ver los documentos de la compañía', 'Consultar el expediente documental de la compañía, su historial y descargar sus archivos.'),
  op(`${BDOC} POST /companias/:companiaId/tipos/:tipo`, 'bolsas.documentos.cargar', 'Cargar documentos de la compañía', 'Subir o reemplazar los documentos de vinculación de la compañía.'),
  op(`${BDOC} POST /estado-lote`, 'bolsas.documentos.ver', 'Ver los documentos de la compañía', 'Consultar el expediente documental de la compañía, su historial y descargar sus archivos.'), // HU #13893 (E6)
  op(`${BDOC} PUT /documentos/:documentoId/fecha-expedicion`, 'bolsas.documentos.cargar', 'Cargar documentos de la compañía', 'Subir o reemplazar los documentos de vinculación de la compañía.'), // HU #13890 (E4)
  op(`${BDOC} POST /documentos/:documentoId/retirar`, 'bolsas.documentos.cargar', 'Cargar documentos de la compañía', 'Subir o reemplazar los documentos de vinculación de la compañía.'), // HU #13964 (E7)
  // HU #13900 (Feature #13886, ADR-0029) — catálogo del modelo único de bolsa. Cuatro operaciones nuevas con la
  // partida de su par, dentro de acciones de bolsas ya repartidas (arbol/acciones-finanzas.ts);
  // las rutas por bolsa (`/bolsa/:bolsaId/*`) reutilizan los códigos de sus pares del canal Cliente.
  op(`${BCAT} POST /buscar`, 'bolsas.bolsa.listar', 'Listar las bolsas', 'Buscar las bolsas por alcance, estado, nombre o NIT.'),
  op(`${BCAT} POST /`, 'bolsas.bolsa.crear', 'Crear la bolsa de una compañía', 'Abrir la bolsa prepago de un cliente con los conceptos que descuenta.'),
  op(`${BCAT} GET /compania/:companiaId/estado`, 'bolsas.bolsa.ver', 'Ver la bolsa de una compañía', 'Consultar el saldo y el estado de la bolsa de un cliente.'),
  op(`${BCAT} GET /bolsa/:bolsaId`, 'bolsas.bolsa.ver', 'Ver la bolsa de una compañía', 'Consultar el saldo y el estado de la bolsa de un cliente.'),
  op(`${BCAT} PATCH /bolsa/:bolsaId`, 'bolsas.bolsa.editar', 'Editar la bolsa de una compañía', 'Cambiar los conceptos que descuenta la bolsa de un cliente.'),
  op(`${BCAT} POST /bolsa/:bolsaId/inactivar`, 'bolsas.bolsa.inactivar', 'Inactivar o reactivar la bolsa de una compañía', 'Suspender la bolsa de un cliente con un motivo, o volver a activarla.'),
  op(`${BCAT} POST /bolsa/:bolsaId/reactivar`, 'bolsas.bolsa.inactivar', 'Inactivar o reactivar la bolsa de una compañía', 'Suspender la bolsa de un cliente con un motivo, o volver a activarla.'),
  op(`${BCAT} GET /bolsa/:bolsaId/movimientos`, 'bolsas.movimientos.ver', 'Ver los movimientos de una bolsa', 'Recorrer las entradas y salidas de dinero de la bolsa.'),
  // Bug #15068: recuperar movimientos del mes en curso (reutiliza el código de editar la bolsa) y archivo del comprobante de un movimiento.
  op(`${BCAT} POST /bolsa/:bolsaId/recuperar/preview`, 'bolsas.bolsa.editar', 'Editar la bolsa de una compañía', 'Cambiar los conceptos que descuenta la bolsa de un cliente.'),
  op(`${BCAT} POST /bolsa/:bolsaId/recuperar/aplicar`, 'bolsas.bolsa.editar', 'Editar la bolsa de una compañía', 'Cambiar los conceptos que descuenta la bolsa de un cliente.'),
  op(`${BCAT} POST /bolsa/:bolsaId/recargas`, 'bolsas.recarga.registrar', 'Registrar una recarga de bolsa', 'Abonar dinero a la bolsa del cliente con su soporte.'),
  op(`${BCAT} GET /bolsa/:bolsaId/cierres`, 'bolsas.cierres.ver', 'Ver los cierres de una bolsa', 'Consultar los cortes de periodo ya cerrados.'),
  op(`${BCAT} POST /bolsa/:bolsaId/cierres`, 'bolsas.cierre.crear', 'Cerrar un periodo de bolsa', 'Cuadrar y cerrar el periodo de la bolsa del cliente.'),
  // HU #13907 (Feature #13887, ADR-0029, Q3) — rama tránsito del catálogo único. Tres operaciones nuevas con la
  // partida de su par, dentro de acciones de bolsas ya repartidas (arbol/acciones-finanzas.ts); el resto reutiliza
  // los códigos `bolsas.transito.*` de las rutas antiguas `/transito/*` (retiradas en la HU #13911: hoy solo las guardan estas).
  op(`${BCTR} POST /buscar`, 'bolsas.transito.listar', 'Ver las bolsas de organismos', 'Listar las bolsas de derechos abiertas ante los organismos de tránsito.'),
  op(`${BCTR} POST /`, 'bolsas.transito.crear', 'Crear una bolsa de organismo', 'Abrir una bolsa de derechos ante un organismo de tránsito.'),
  op(`${BCTR} GET /bolsa/:bolsaId`, 'bolsas.transito.ver', 'Ver una bolsa de organismo', 'Consultar el saldo y el detalle de una bolsa de derechos.'),
  op(`${BCTR} PATCH /bolsa/:bolsaId`, 'bolsas.transito.editar', 'Editar una bolsa de organismo', 'Cambiar los datos de la bolsa de derechos.'),
  op(`${BCTR} POST /bolsa/:bolsaId/inactivar`, 'bolsas.transito.inactivar', 'Inactivar o reactivar una bolsa de tránsito', 'Suspender una bolsa de tránsito con un motivo, liberando su cobertura, o volver a activarla.'),
  op(`${BCTR} POST /bolsa/:bolsaId/reactivar`, 'bolsas.transito.inactivar', 'Inactivar o reactivar una bolsa de tránsito', 'Suspender una bolsa de tránsito con un motivo, liberando su cobertura, o volver a activarla.'),
  op(`${BCTR} GET /bolsa/:bolsaId/movimientos`, 'bolsas.transito.ver_movimientos', 'Ver los movimientos de una bolsa de organismo', 'Recorrer las cargas y consumos de la bolsa de derechos.'),
  op(`${BCTR} POST /bolsa/:bolsaId/recuperar/preview`, 'bolsas.transito.editar', 'Editar una bolsa de organismo', 'Cambiar los datos de la bolsa de derechos.'), // Bug #15068
  op(`${BCTR} POST /bolsa/:bolsaId/recuperar/aplicar`, 'bolsas.transito.editar', 'Editar una bolsa de organismo', 'Cambiar los datos de la bolsa de derechos.'), // Bug #15068
  op(`${BCTR} POST /bolsa/:bolsaId/recargas`, 'bolsas.transito.cargar', 'Cargar saldo a una bolsa de organismo', 'Abonar dinero a la bolsa de derechos con su soporte.'),
  op(`${BCTR} GET /bolsa/:bolsaId/cierres`, 'bolsas.transito.cierres.ver', 'Ver los cierres de una bolsa de tránsito', 'Consultar los cortes de periodo ya cerrados de una bolsa de tránsito.'),
  op(`${BCTR} POST /bolsa/:bolsaId/cierres`, 'bolsas.transito.cierre.crear', 'Cerrar un periodo de una bolsa de tránsito', 'Cuadrar y cerrar el periodo de una bolsa de tránsito.'),

  // ── Conciliación de recaudo SOAT ──────────────────────────────────────────────────────────────
  op(`${CON} POST /boletas`, 'conciliacion.boleta.cargar', 'Cargar una boleta de recaudo', 'Subir el archivo del portal con lo recaudado en el periodo.'),
  op(`${CON} GET /boletas`, 'conciliacion.boletas.listar', 'Ver las boletas de recaudo', 'Listar las boletas cargadas y su estado de conciliación.'),
  op(`${CON} GET /boletas/:id`, 'conciliacion.boleta.ver', 'Ver una boleta de recaudo', 'Abrir el cruce de una boleta contra lo emitido.'),
  op(`${CON} POST /boletas/:id/recruzar`, 'conciliacion.boleta.recruzar', 'Volver a cruzar una boleta', 'Repetir el cruce de la boleta tras corregir los datos.'),
  op(`${CON} POST /boletas/:id/conciliar`, 'conciliacion.boleta.conciliar', 'Conciliar una boleta', 'Dar por cuadrada la boleta y cerrarla.'),
  op(`${CON} POST /boletas/:id/descartar`, 'conciliacion.boleta.descartar', 'Descartar una boleta', 'Anular una boleta cargada por error.'),
  op(`${CON} POST /boletas/:id/comprobante`, 'conciliacion.comprobante.cargar', 'Cargar el comprobante de una boleta', 'Adjuntar el soporte de la consignación del recaudo.'),
  op(`${CON} PUT /boletas/:id/comprobante`, 'conciliacion.comprobante.reemplazar', 'Reemplazar el comprobante de una boleta', 'Sustituir el soporte de consignación por otro.'),
  op(`${CON} GET /boletas/:id/comprobante`, 'conciliacion.comprobante.descargar', 'Descargar el comprobante de una boleta', 'Abrir el soporte de la consignación del recaudo.'),

  // ── Comparendos ───────────────────────────────────────────────────────────────────────────────
  op(`${CMP} GET /nits`, 'comparendos.nits.listar', 'Ver los NIT vigilados', 'Listar las compañías a las que se les monitorean comparendos.'),
  op(`${CMP} POST /nits`, 'comparendos.nits.crear', 'Añadir un NIT vigilado', 'Poner una compañía bajo monitoreo de comparendos.'),
  op(`${CMP} PATCH /nits/:id`, 'comparendos.nits.editar', 'Editar un NIT vigilado', 'Cambiar los datos o el estado de un NIT monitoreado.'),
  op(`${CMP} DELETE /nits/:id`, 'comparendos.nits.borrar', 'Quitar un NIT vigilado', 'Sacar una compañía del monitoreo de comparendos.'),
  op(`${CMP} GET /municipios`, 'comparendos.municipios.listar', 'Ver los municipios consultados', 'Listar las fuentes municipales de comparendos configuradas.'),
  op(`${CMP} POST /municipios`, 'comparendos.municipios.crear', 'Añadir un municipio', 'Configurar una fuente municipal nueva de comparendos.'),
  op(`${CMP} PATCH /municipios/:id`, 'comparendos.municipios.editar', 'Editar un municipio', 'Cambiar la configuración o el estado de una fuente municipal.'),
  op(`${CMP} GET /causales`, 'comparendos.causales.listar', 'Ver las causales de comparendo', 'Consultar el catálogo de infracciones y su descripción.'),
  op(`${CMP} POST /causales`, 'comparendos.causales.crear', 'Añadir una causal de comparendo', 'Registrar una infracción nueva en el catálogo.'),
  op(`${CMP} PATCH /causales/:id`, 'comparendos.causales.editar', 'Editar una causal de comparendo', 'Corregir la descripción o el estado de una infracción.'),
  op(`${CMP} GET /config/token-simit`, 'comparendos.simit.ver_token', 'Ver el estado del acceso al SIMIT', 'Comprobar si hay credencial vigente para consultar el SIMIT.'),
  op(`${CMP} PUT /config/token-simit`, 'comparendos.simit.guardar_token', 'Guardar el acceso al SIMIT', 'Registrar la credencial con la que se consulta el SIMIT.'),
  op(`${CMP} POST /sync`, 'comparendos.sync.lanzar', 'Lanzar la consulta de comparendos', 'Disparar a mano la sincronización contra SIMIT y municipios.'),
  op(`${CMP} GET /sync/runs`, 'comparendos.sync.ver_corridas', 'Ver las corridas de sincronización', 'Listar las consultas hechas y cómo terminaron.'),
  op(`${CMP} GET /sync/runs/:id`, 'comparendos.sync.ver_corrida', 'Ver una corrida de sincronización', 'Abrir el detalle paso a paso de una consulta.'),
  op(`${CMP} GET /registros`, 'comparendos.registros.listar', 'Ver los comparendos', 'Recorrer los comparendos detectados en los NIT vigilados.'),
  op(`${CMP} POST /registros/buscar`, 'comparendos.registros.buscar', 'Buscar comparendos', 'Filtrar los comparendos por placa, NIT o documento.'),
  op(`${CMP} POST /registros/export`, 'comparendos.registros.exportar', 'Exportar comparendos', 'Descargar el listado filtrado de comparendos.'),
  op(`${CMP} GET /registros/:id`, 'comparendos.registro.ver', 'Ver un comparendo', 'Abrir el detalle de un comparendo concreto.'),
  op(`${CMP} GET /registros/:id/eventos`, 'comparendos.registro.ver_eventos', 'Ver los eventos de un comparendo', 'Consultar cómo ha cambiado el comparendo entre consultas.'),
  op(`${CMP} PATCH /registros/:id/gestion`, 'comparendos.registro.gestionar', 'Gestionar un comparendo', 'Anotar el estado de gestión y las observaciones del comparendo.'),

  // ── Liquidación ───────────────────────────────────────────────────────────────────────────────
  op(`${LIQ} GET /:tramiteId`, 'liquidacion.liquidacion.ver', 'Ver la liquidación de un trámite', 'Consultar los valores liquidados al trámite.'),
  op(`${LIQ} GET /:tramiteId/eventos`, 'liquidacion.liquidacion.ver_eventos', 'Ver los eventos de una liquidación', 'Consultar el historial de liquidación del trámite.'),
  op(`${LIQ} POST /:tramiteId/liquidar`, 'liquidacion.liquidacion.liquidar', 'Liquidar un trámite', 'Calcular y fijar lo que se le cobra al cliente por el trámite.'),
  op(`${LIQ} POST /lote/liquidar`, 'liquidacion.liquidacion.liquidar_lote', 'Liquidar trámites en lote', 'Liquidar de una vez todos los trámites seleccionados.'),
  op(`${LIQ} POST /:tramiteId/reversar`, 'liquidacion.liquidacion.reversar', 'Reversar una liquidación', 'Deshacer la liquidación de un trámite.'),
  op(`${LIQ} POST /:tramiteId/facturar`, 'liquidacion.liquidacion.facturar', 'Facturar un trámite liquidado', 'Emitir la factura del trámite ya liquidado.'),

  // ── Parametrización FLITO ─────────────────────────────────────────────────────────────────────
  op(`${PAR} GET /companias`, 'parametrizacion.companias.listar', 'Ver las compañías cliente', 'Consultar las compañías dadas de alta y su configuración.'),
  // HU #13428 (§5-ter.1 punto 2): el PATCH se parte por grupo de campos, en línea.
  op(`${PAR} PATCH /companias/:id [general]`, 'parametrizacion.companias.editar', 'Editar una compañía cliente', 'Cambiar la configuración comercial y operativa de la compañía.'),
  op(`${PAR} PATCH /companias/:id [autogestion]`, 'parametrizacion.companias.autogestion', 'Habilitar o revocar la autogestión de una compañía', 'Encender o apagar la autogestión de SOAT, impuestos y logística de la compañía.'),
  op(`${PAR} PATCH /companias/:id [sinTramite]`, 'parametrizacion.companias.soat_sin_tramite', 'Elegir proveedor de SOAT sin trámite de una compañía', 'Elegir el proveedor al que van los SOAT sin trámite de la compañía (Sin proveedor cierra el canal).'),
  // HU #14354 (F5): `GET /proveedores-soat`, `GET /proveedores-soat/:id/impacto` y las lecturas de `proveedores-logistica`
  // se retiraron; sus funciones siguen guardando las rutas de `${PROV}`.
  // HU #14332–#14335: gestión unificada de proveedores (ADR-0039 §7.1); `historial` es la única función nueva (0294).
  op(`${PROV} GET /`, 'parametrizacion.proveedores.listar', 'Ver los proveedores SOAT', 'Consultar los gestores SOAT registrados.'),
  op(`${PROV} GET /selector`, 'parametrizacion.proveedores.listar', 'Ver los proveedores SOAT', 'Consultar los gestores SOAT registrados.'),
  op(`${PROV} GET /asignables-usuario`, 'parametrizacion.proveedores.listar', 'Ver los proveedores SOAT', 'Consultar los gestores SOAT registrados.'),
  op(`${PROV} GET /:id`, 'parametrizacion.proveedores.listar', 'Ver los proveedores SOAT', 'Consultar los gestores SOAT registrados.'),
  op(`${PROV} POST /`, 'parametrizacion.proveedores.crear', 'Añadir un proveedor SOAT', 'Registrar un gestor SOAT nuevo.'),
  op(`${PROV} PATCH /:id`, 'parametrizacion.proveedores.editar', 'Editar un proveedor SOAT', 'Cambiar los datos o el estado de un gestor SOAT.'),
  op(`${PROV} DELETE /:id/servicios/:servicio`, 'parametrizacion.proveedores.editar', 'Editar un proveedor SOAT', 'Cambiar los datos o el estado de un gestor SOAT.'),
  op(`${PROV} GET /:id/impacto`, 'parametrizacion.proveedores.estado', 'Activar o desactivar proveedores', 'Ver el impacto de desactivar un proveedor SOAT y cambiar su estado (activo o inactivo).'),
  op(`${PROV} PATCH /:id/estado`, 'parametrizacion.proveedores.estado', 'Activar o desactivar proveedores', 'Ver el impacto de desactivar un proveedor SOAT y cambiar su estado (activo o inactivo).'),
  op(`${PROV} DELETE /:id`, 'parametrizacion.proveedores.eliminar', 'Eliminar proveedores', 'Eliminar (baja lógica) un proveedor SOAT inactivo, sin SOAT en curso ni compañías asignadas.'),
  op(`${PROV} GET /:id/historial`, 'parametrizacion.proveedores.historial', 'Ver el historial de un proveedor', 'Consultar quién cambió un proveedor, cuándo y qué valor tenía, con los datos personales enmascarados.'),
  // Épica #14682 (ADR-0058): enlace sin login de la torre por cliente; nace absorbida por `accion.clientes.torre_cliente` (0342).
  op(`${TCLI} GET /companias/:clienteId/enlace`, 'clients.torre_cliente.gestionar', 'Enlace de la torre de control del cliente', 'Ver, activar, inactivar o regenerar el enlace sin login con el que un cliente consulta su torre de control.'),
  op(`${TCLI} PUT /companias/:clienteId/enlace`, 'clients.torre_cliente.gestionar', 'Enlace de la torre de control del cliente', 'Ver, activar, inactivar o regenerar el enlace sin login con el que un cliente consulta su torre de control.'),
  op(`${TCLI} POST /companias/:clienteId/enlace/regenerar`, 'clients.torre_cliente.gestionar', 'Enlace de la torre de control del cliente', 'Ver, activar, inactivar o regenerar el enlace sin login con el que un cliente consulta su torre de control.'),
  // B3 (decisión de David 2026-12-09): el Excel de la torre del cliente desde la ficha; misma función (sin siembra).
  op(`${TCLI} POST /companias/:clienteId/exportar`, 'clients.torre_cliente.gestionar', 'Enlace de la torre de control del cliente', 'Ver, activar, inactivar o regenerar el enlace sin login con el que un cliente consulta su torre de control.'),
  // Bug #14921: descarte masivo de SOAT e impuestos viejos; nace absorbida por `accion.procesos_automaticos.descarte_masivo` (0343).
  op(`${DSC} POST /previsualizar`, 'descarte.masivo.ejecutar', 'Descartar en masa SOAT e impuestos viejos', 'Previsualizar y descartar de una vez los SOAT e impuestos que siguen en solicitado y llevan mucho tiempo enviados.'),
  op(`${DSC} POST /ejecutar`, 'descarte.masivo.ejecutar', 'Descartar en masa SOAT e impuestos viejos', 'Previsualizar y descartar de una vez los SOAT e impuestos que siguen en solicitado y llevan mucho tiempo enviados.'),
  // Épica #14712 (ADR-0060): envío de soportes por correo; nacen absorbidas por las acciones de `pagina.flito_envios` /
  // `pagina.flito_envios_config` (0346).
  op(`${ENV} POST /probar`, 'envio_soportes.config.probar', 'Probar el envío de soportes', 'Enviar los soportes de un trámite al usuario de prueba de la configuración, con «[PRUEBA]» en el asunto.'),
  op(`${ENV} POST /enviar`, 'envio_soportes.envios.enviar', 'Enviar soportes por correo', 'Enviar a mano los soportes de los trámites listos de una compañía.'),
  op(`${ENV} GET /avisos`, 'envio_soportes.avisos.ver', 'Ver los avisos de envío de soportes', 'Consultar los envíos que fallaron o se omitieron, sin los correos de destino.'),
  op(`${ENV} POST /avisos/:id/reconocer`, 'envio_soportes.avisos.reconocer', 'Dar por visto un aviso de envío', 'Marcar como visto un envío de soportes que falló o se omitió.'),
  // Bloques 3–5 (Épica #14712): configuración, bandeja, registro y reenvío.
  op(`${ENV} GET /config/companias`, 'envio_soportes.config.ver', 'Ver la configuración de envíos', 'Consultar por compañía la configuración vigente del envío de soportes y los correos de la compañía.'),
  op(`${ENV} GET /config/usuarios-prueba`, 'envio_soportes.config.editar', 'Editar la configuración de envíos', 'Guardar una versión nueva de la configuración del envío de soportes de una compañía, o pausarla, ponerla en prueba, activarla o eliminarla.'),
  op(`${ENV} GET /config/:companiaId`, 'envio_soportes.config.ver', 'Ver la configuración de envíos', 'Consultar por compañía la configuración vigente del envío de soportes y los correos de la compañía.'),
  op(`${ENV} PUT /config/:companiaId`, 'envio_soportes.config.editar', 'Editar la configuración de envíos', 'Guardar una versión nueva de la configuración del envío de soportes de una compañía, o pausarla, ponerla en prueba, activarla o eliminarla.'),
  op(`${ENV} POST /config/:companiaId/estado`, 'envio_soportes.config.editar', 'Editar la configuración de envíos', 'Guardar una versión nueva de la configuración del envío de soportes de una compañía, o pausarla, ponerla en prueba, activarla o eliminarla.'),
  // Bug #15200: alta y edición de programación por línea (reutiliza `envio_soportes.config.editar`).
  op(`${ENV} POST /config/:companiaId/programaciones`, 'envio_soportes.config.editar', 'Editar la configuración de envíos', 'Guardar una versión nueva de la configuración del envío de soportes de una compañía, o pausarla, ponerla en prueba, activarla o eliminarla.'),
  op(`${ENV} PUT /config/:companiaId/programaciones/:configId`, 'envio_soportes.config.editar', 'Editar la configuración de envíos', 'Guardar una versión nueva de la configuración del envío de soportes de una compañía, o pausarla, ponerla en prueba, activarla o eliminarla.'),
  op(`${ENV} POST /config/:companiaId/programaciones/:configId/eliminar`, 'envio_soportes.config.editar', 'Editar la configuración de envíos', 'Guardar una versión nueva de la configuración del envío de soportes de una compañía, o pausarla, ponerla en prueba, activarla o eliminarla.'),
  op(`${ENV} GET /config/:companiaId/historial`, 'envio_soportes.config.historial', 'Ver el historial de la configuración de envíos', 'Consultar cada versión de la configuración del envío de soportes de una compañía, quién la guardó y qué cambió.'),
  op(`${ENV} GET /companias/:companiaId/correos`, 'envio_soportes.config.ver', 'Ver la configuración de envíos', 'Consultar por compañía la configuración vigente del envío de soportes y los correos de la compañía.'),
  op(`${ENV} PUT /companias/:companiaId/correos`, 'envio_soportes.compania.editar_correos', 'Editar los correos de la compañía para el envío de soportes', 'Cambiar los correos de la compañía que reciben los soportes; el cambio queda en el historial del cliente.'),
  op(`${ENV} POST /bandeja/buscar`, 'envio_soportes.bandeja.ver', 'Ver la bandeja de envíos de soportes', 'Consultar qué trámites tienen o les faltan soportes y cuáles ya se enviaron, sin los correos de destino.'),
  op(`${ENV} GET /tramites/:tramiteId/envios`, 'envio_soportes.registro.ver', 'Ver el registro de envíos de un trámite', 'Consultar los envíos de soportes de un trámite con sus destinatarios; el acceso queda registrado.'),
  op(`${ENV} GET /ajustes`, 'envio_soportes.ajustes.gestionar', 'Gestionar los ajustes del motor de envío', 'Encender o apagar el envío automático y fijar el remitente.'),
  op(`${ENV} PUT /ajustes`, 'envio_soportes.ajustes.gestionar', 'Gestionar los ajustes del motor de envío', 'Encender o apagar el envío automático y fijar el remitente.'),
  op(`${ENV} POST /reenviar`, 'envio_soportes.envios.reenviar', 'Reenviar soportes por correo', 'Volver a enviar los soportes de un trámite a los destinatarios actuales de la configuración.'),
  // Épica #14911 (ADR-0061): ficha «Cliente 360»; nacen absorbidas por las acciones de `pagina.flito_clientes_360` (0351).
  op(`${C360} GET /clientes`, 'clients.clientes_360.ver', 'Ver la ficha de los clientes', 'Consultar la lista de clientes con sus alertas y la ficha de cada uno: salud, alertas, operación y servicios.'),
  op(`${C360} POST /clientes/:clienteId/ficha`, 'clients.clientes_360.ver', 'Ver la ficha de los clientes', 'Consultar la lista de clientes con sus alertas y la ficha de cada uno: salud, alertas, operación y servicios.'),
  op(`${C360} POST /clientes/:clienteId/detalle`, 'clients.clientes_360.detalle', 'Ver el detalle de las cifras de un cliente', 'Abrir el detalle de una cifra de la ficha del cliente, con las placas de los trámites; el acceso queda registrado.'),
  // Épica #14911 (ADR-0061, PR b): «Su día en Operaciones» (0355). La lectura reutiliza `clients.clientes_360.ver`.
  op(`${C360} GET /clientes/:clienteId/rutina`, 'clients.clientes_360.ver', 'Ver la ficha de los clientes', 'Consultar la lista de clientes con sus alertas y la ficha de cada uno: salud, alertas, operación y servicios.'),
  op(`${C360} PUT /clientes/:clienteId/rutina`, 'clients.clientes_360.rutina_editar', 'Editar la rutina de un cliente', 'Crear, cambiar o borrar las tareas de «Su día en Operaciones» de un cliente.'),
  op(`${C360} DELETE /clientes/:clienteId/rutina/:filaId`, 'clients.clientes_360.rutina_editar', 'Editar la rutina de un cliente', 'Crear, cambiar o borrar las tareas de «Su día en Operaciones» de un cliente.'),
  // Épica #14911 (ADR-0061, PR b): informes a clientes; nacen absorbidas por las acciones de `pagina.flito_informes` y
  // `pagina.flito_informes_modelos` (0354).
  op(`${INF} GET /clientes`, 'informes.informe.ver', 'Ver los informes de los clientes', 'Consultar los informes generados para los clientes, su detalle y su PDF.'),
  op(`${INF} GET /modelos`, 'informes.modelos.ver', 'Ver los modelos de informe', 'Consultar los modelos de informe con sus secciones e indicadores.'),
  op(`${INF} POST /modelos`, 'informes.modelos.gestionar', 'Gestionar los modelos de informe', 'Crear, cambiar y eliminar modelos de informe.'),
  op(`${INF} PUT /modelos/:id`, 'informes.modelos.gestionar', 'Gestionar los modelos de informe', 'Crear, cambiar y eliminar modelos de informe.'),
  op(`${INF} DELETE /modelos/:id`, 'informes.modelos.gestionar', 'Gestionar los modelos de informe', 'Crear, cambiar y eliminar modelos de informe.'),
  op(`${INF} POST /informes/buscar`, 'informes.informe.ver', 'Ver los informes de los clientes', 'Consultar los informes generados para los clientes, su detalle y su PDF.'),
  op(`${INF} POST /informes`, 'informes.informe.generar', 'Generar informes de los clientes', 'Generar el informe de un cliente con un modelo, editar sus hallazgos y confirmarlo.'),
  op(`${INF} GET /informes/:id`, 'informes.informe.ver', 'Ver los informes de los clientes', 'Consultar los informes generados para los clientes, su detalle y su PDF.'),
  op(`${INF} GET /informes/:id/pdf`, 'informes.informe.ver', 'Ver los informes de los clientes', 'Consultar los informes generados para los clientes, su detalle y su PDF.'),
  op(`${INF} PUT /informes/:id/hallazgos`, 'informes.informe.generar', 'Generar informes de los clientes', 'Generar el informe de un cliente con un modelo, editar sus hallazgos y confirmarlo.'),
  op(`${INF} POST /informes/:id/confirmar`, 'informes.informe.generar', 'Generar informes de los clientes', 'Generar el informe de un cliente con un modelo, editar sus hallazgos y confirmarlo.'),
  // Épica #14911 (ADR-0061, PR c1): envío y programaciones; nacen absorbidas por `accion.informes.enviar` y
  // `accion.informes.programar` (0357).
  op(`${INF} GET /informes/:id/envio`, 'informes.informe.enviar', 'Enviar informes a los clientes', 'Enviar por correo el PDF de un informe a los destinatarios del cliente, reenviarlo y reintentar.'),
  op(`${INF} POST /informes/:id/enviar`, 'informes.informe.enviar', 'Enviar informes a los clientes', 'Enviar por correo el PDF de un informe a los destinatarios del cliente, reenviarlo y reintentar.'),
  op(`${INF} POST /programaciones/buscar`, 'informes.programaciones.gestionar', 'Programar informes de los clientes', 'Crear, cambiar, pausar y eliminar las programaciones de informes periódicos.'),
  op(`${INF} GET /programaciones/:id`, 'informes.programaciones.gestionar', 'Programar informes de los clientes', 'Crear, cambiar, pausar y eliminar las programaciones de informes periódicos.'),
  op(`${INF} POST /programaciones`, 'informes.programaciones.gestionar', 'Programar informes de los clientes', 'Crear, cambiar, pausar y eliminar las programaciones de informes periódicos.'),
  op(`${INF} PUT /programaciones/:id`, 'informes.programaciones.gestionar', 'Programar informes de los clientes', 'Crear, cambiar, pausar y eliminar las programaciones de informes periódicos.'),
  op(`${INF} DELETE /programaciones/:id`, 'informes.programaciones.gestionar', 'Programar informes de los clientes', 'Crear, cambiar, pausar y eliminar las programaciones de informes periódicos.'),
  // Épica #15147 (ADR-0066): conexión de Outlook y remitentes; nacen absorbidas por las acciones de
  // `pagina.flito_comprobantes_outlook` (0379). `GET /oauth/callback` no lleva JWT (autentica por `state`): no se declara.
  op(`${OUT} GET /conexion`, 'outlook_ingesta.conexion.ver', 'Ver el estado de la conexión de Outlook', 'Consultar el estado de la conexión del propio buzón de Outlook, su frecuencia y sus remitentes permitidos.'),
  op(`${OUT} GET /remitentes`, 'outlook_ingesta.conexion.ver', 'Ver el estado de la conexión de Outlook', 'Consultar el estado de la conexión del propio buzón de Outlook, su frecuencia y sus remitentes permitidos.'),
  op(`${OUT} GET /historial`, 'outlook_ingesta.conexion.ver', 'Ver el estado de la conexión de Outlook', 'Consultar el estado de la conexión del propio buzón de Outlook, su frecuencia y sus remitentes permitidos.'),
  op(`${OUT} POST /oauth/iniciar`, 'outlook_ingesta.conexion.conectar', 'Conectar Outlook', 'Conectar el propio buzón de Outlook para leer los comprobantes que llegan por correo.'),
  op(`${OUT} POST /desconectar`, 'outlook_ingesta.conexion.desconectar', 'Desconectar Outlook', 'Desconectar el propio buzón: se borra la autorización guardada y se deja de leer el correo.'),
  op(`${OUT} PATCH /conexion`, 'outlook_ingesta.conexion.editar_propia', 'Editar la frecuencia y los remitentes propios', 'Cambiar cada cuántos minutos se lee el buzón propio y de qué remitentes se toman comprobantes.'),
  op(`${OUT} PUT /remitentes`, 'outlook_ingesta.conexion.editar_propia', 'Editar la frecuencia y los remitentes propios', 'Cambiar cada cuántos minutos se lee el buzón propio y de qué remitentes se toman comprobantes.'),
  op(`${OUT} GET /admin/conexiones`, 'outlook_ingesta.conexion.editar_ajena', 'Editar los remitentes de otro usuario', 'Ver las conexiones de los demás usuarios (sin su autorización) y editar sus remitentes permitidos.'),
  op(`${OUT} PUT /admin/conexiones/:id/remitentes`, 'outlook_ingesta.conexion.editar_ajena', 'Editar los remitentes de otro usuario', 'Ver las conexiones de los demás usuarios (sin su autorización) y editar sus remitentes permitidos.'),
  // Épica #15149 (ADR-0067): catálogo de Drives de secretarías; nacen absorbidas por las acciones de
  // `pagina.flito_drives_secretarias` (0385).
  op(`${DRV} GET /conexiones`, 'drives_secretarias.conexion.ver', 'Ver el catálogo de Drives de las secretarías', 'Consultar las carpetas de Drive de las secretarías, su proveedor, su estado y su programación automática (sin credenciales).'),
  op(`${DRV} POST /conexiones`, 'drives_secretarias.conexion.gestionar', 'Administrar los Drives de las secretarías', 'Dar de alta, editar y pausar las carpetas de las secretarías, probar el acceso, resolver enlaces y programar el procesamiento automático.'),
  op(`${DRV} PATCH /conexiones/:id`, 'drives_secretarias.conexion.gestionar', 'Administrar los Drives de las secretarías', 'Dar de alta, editar y pausar las carpetas de las secretarías, probar el acceso, resolver enlaces y programar el procesamiento automático.'),
  op(`${DRV} POST /conexiones/resolver-enlace`, 'drives_secretarias.conexion.gestionar', 'Administrar los Drives de las secretarías', 'Dar de alta, editar y pausar las carpetas de las secretarías, probar el acceso, resolver enlaces y programar el procesamiento automático.'),
  op(`${DRV} POST /conexiones/:id/probar`, 'drives_secretarias.conexion.gestionar', 'Administrar los Drives de las secretarías', 'Dar de alta, editar y pausar las carpetas de las secretarías, probar el acceso, resolver enlaces y programar el procesamiento automático.'),
  op(`${DRV} POST /conexiones/:id/resolver-enlace`, 'drives_secretarias.conexion.gestionar', 'Administrar los Drives de las secretarías', 'Dar de alta, editar y pausar las carpetas de las secretarías, probar el acceso, resolver enlaces y programar el procesamiento automático.'),
  // Épica #15149 (ADR-0067 D14, subcarpetas): reutilizan funciones existentes, sin siembra. `GET /conexiones/:id/archivos` (el
  // listado de la raíz) se retiró en el PR-b; `listar_archivos` la conserva `POST …/archivos/buscar`.
  op(`${DRV} POST /conexiones/:id/archivos/buscar`, 'drives_secretarias.conexion.listar_archivos', 'Ver los PDF de un Drive de secretaría', 'Listar los PDF de la carpeta de una secretaría y ver cuáles ya se procesaron u omitieron.'),
  op(`${DRV} GET /conexiones/:id/carpetas/excluidas`, 'drives_secretarias.conexion.listar_archivos', 'Ver los PDF de un Drive de secretaría', 'Listar los PDF de la carpeta de una secretaría y ver cuáles ya se procesaron u omitieron.'),
  op(`${DRV} PUT /conexiones/:id/carpetas/:carpetaId/exclusion`, 'drives_secretarias.conexion.gestionar', 'Administrar los Drives de las secretarías', 'Dar de alta, editar y pausar las carpetas de las secretarías, probar el acceso, resolver enlaces y programar el procesamiento automático.'),
  op(`${DRV} GET /conexiones/:id/historial`, 'drives_secretarias.conexion.ver_historial', 'Ver el historial de un Drive de secretaría', 'Consultar qué archivos se procesaron, con qué resultado y los trámites asociados a cada uno.'),
  op(`${DRV} GET /conexiones/:id/historial/:archivoId`, 'drives_secretarias.conexion.ver_historial', 'Ver el historial de un Drive de secretaría', 'Consultar qué archivos se procesaron, con qué resultado y los trámites asociados a cada uno.'),
  op(`${DRV} POST /conexiones/:id/procesar`, 'drives_secretarias.conexion.procesar', 'Procesar un PDF de un Drive de secretaría', 'Lanzar a mano la lectura de un PDF de la carpeta de una secretaría.'),
  op(`${DRV} PATCH /conexiones/:id/automatico`, 'drives_secretarias.conexion.gestionar', 'Administrar los Drives de las secretarías', 'Dar de alta, editar y pausar las carpetas de las secretarías, probar el acceso, resolver enlaces y programar el procesamiento automático.'),
  op(`${DRV} POST /conexiones/:id/desactivar`, 'drives_secretarias.conexion.gestionar', 'Administrar los Drives de las secretarías', 'Dar de alta, editar y pausar las carpetas de las secretarías, probar el acceso, resolver enlaces y programar el procesamiento automático.'),
  op(`${DRV} POST /conexiones/:id/reactivar`, 'drives_secretarias.conexion.gestionar', 'Administrar los Drives de las secretarías', 'Dar de alta, editar y pausar las carpetas de las secretarías, probar el acceso, resolver enlaces y programar el procesamiento automático.'),
  // 0381: la configuración global (id de aplicación, tenant e interruptor de la ingesta).
  op(`${OUT} GET /config`, 'outlook_ingesta.config.configurar', 'Configurar Outlook para toda la instalación', 'Fijar la aplicación de Entra (id de aplicación y tenant) y encender o apagar la lectura automática del correo para todos los usuarios.'),
  op(`${OUT} PUT /config`, 'outlook_ingesta.config.configurar', 'Configurar Outlook para toda la instalación', 'Fijar la aplicación de Entra (id de aplicación y tenant) y encender o apagar la lectura automática del correo para todos los usuarios.'),
  op(`${PAR} GET /organismos`, 'parametrizacion.organismos.listar', 'Ver los organismos de tránsito', 'Consultar los organismos y su parametrización FLITO.'),
  op(`${PAR} GET /organismos/:codigo/vigencias`, 'parametrizacion.organismos.ver_vigencias', 'Ver las vigencias de un organismo', 'Consultar los periodos de tarifas y modalidades del organismo.'),
  op(`${PAR} POST /organismos/:codigo/modalidad`, 'parametrizacion.organismos.fijar_modalidad', 'Fijar la modalidad de un organismo', 'Definir cómo se paga a ese organismo a partir de una fecha.'),
  // Épica #14713: avance del arranque por lotes, una ruta por ámbito con su guarda declarada.
  // Mismo código, nombre y descripción que la lectura del ámbito («un código, un reparto», `catalogo.ts`).
  op(`${PAR} GET /organismos/:codigo/reconciliaciones`, 'parametrizacion.organismos.listar', 'Ver los organismos de tránsito', 'Consultar los organismos y su parametrización FLITO.'),
  op(`${PAR} GET /companias/:id/reconciliaciones`, 'parametrizacion.companias.listar', 'Ver las compañías cliente', 'Consultar las compañías dadas de alta y su configuración.'),
  op(`${PAR} PATCH /organismos/:codigo`, 'parametrizacion.organismos.editar', 'Editar un organismo de tránsito', 'Cambiar la parametrización FLITO del organismo.'),
  op(`${PAR} GET /tarifas`, 'parametrizacion.tarifas.listar', 'Ver las tarifas', 'Consultar lo que se le cobra a cada compañía por cada concepto.'),
  op(`${PAR} POST /tarifas`, 'parametrizacion.tarifas.crear', 'Crear una tarifa', 'Fijar el precio de un concepto para una compañía.'),
  op(`${PAR} PATCH /tarifas/:id`, 'parametrizacion.tarifas.editar', 'Editar una tarifa', 'Cambiar el precio o la vigencia de una tarifa.'),
  // HU #12373: `DELETE /tarifas/:id` (parametrizacion.tarifas.borrar) se retiró — una vigencia no se borra, se cierra.
  op(`${PAR} GET /tarifas/companias/:id`, 'parametrizacion.tarifas.ver_por_cliente', 'Ver las tarifas de una compañía', 'Consultar el valor vigente de cada concepto de una compañía y quién lo fijó.'),
  op(`${PAR} GET /tarifas/companias/:id/historial`, 'parametrizacion.tarifas.historial', 'Ver el historial de tarifas de una compañía', 'Consultar las vigencias pasadas y presentes de cada concepto, con quién las fijó y quién las cerró.'),
  // Épica #13763 (ADR-0041 D8): costos de proveedor; reutilizan las funciones de las tarifas, sin funciones nuevas.
  op(`${TPROV} GET /`, 'parametrizacion.tarifas.listar', 'Ver las tarifas', 'Consultar lo que se le cobra a cada compañía por cada concepto.'),
  op(`${TPROV} GET /:proveedorId`, 'parametrizacion.tarifas.listar', 'Ver las tarifas', 'Consultar lo que se le cobra a cada compañía por cada concepto.'),
  op(`${TPROV} GET /:proveedorId/historial`, 'parametrizacion.tarifas.historial', 'Ver el historial de tarifas de una compañía', 'Consultar las vigencias pasadas y presentes de cada concepto, con quién las fijó y quién las cerró.'),
  op(`${TPROV} POST /:proveedorId/vigencias`, 'parametrizacion.tarifas.crear', 'Crear una tarifa', 'Fijar el precio de un concepto para una compañía.'),
  op(`${TPROV} PATCH /vigencias/:vigenciaId`, 'parametrizacion.tarifas.editar', 'Editar una tarifa', 'Cambiar el precio o la vigencia de una tarifa.'),
  // HU #12541: catálogo de tipos de servicio adicional (baja lógica: sin DELETE ni reactivación).
  op(`${PAR} GET /servicios-adicionales`, 'parametrizacion.servicios_adicionales.listar', 'Ver los tipos de servicio adicional', 'Consultar el catálogo de tipos de servicio adicional y su valor.'),
  op(`${PAR} POST /servicios-adicionales`, 'parametrizacion.servicios_adicionales.crear', 'Crear un tipo de servicio adicional', 'Dar de alta un tipo de servicio adicional con su nombre, descripción y valor.'),
  op(`${PAR} PATCH /servicios-adicionales/:id`, 'parametrizacion.servicios_adicionales.editar', 'Editar un tipo de servicio adicional', 'Cambiar el nombre, la descripción o el valor de un tipo activo.'),
  op(`${PAR} POST /servicios-adicionales/:id/baja`, 'parametrizacion.servicios_adicionales.dar_de_baja', 'Dar de baja un tipo de servicio adicional', 'Retirar un tipo del catálogo sin borrarlo. No se reactiva y su nombre queda libre.'),

  // ── Finanzas — servicios adicionales por trámite (HU #12545; textos byte a byte con la 0193) ──
  op(`${FSA} GET /tramites/:id/servicios-adicionales`, 'finanzas.servicios_adicionales.ver', 'Ver los servicios adicionales de un trámite', 'Consultar los servicios adicionales asignados a un trámite y su total.'),
  op(`${FSA} POST /tramites/:id/servicios-adicionales`, 'finanzas.servicios_adicionales.asignar', 'Asignar un servicio adicional a un trámite', 'Añadir a un trámite no liquidado un servicio adicional del catálogo, copiando su nombre y valor en ese instante.'),
  op(`${FSA} DELETE /tramites/:id/servicios-adicionales/:asignacionId`, 'finanzas.servicios_adicionales.quitar', 'Quitar un servicio adicional de un trámite', 'Retirar de un trámite no liquidado un servicio adicional asignado.'),

  // ── Logística — viajes adicionales por trámite (HU #12619; textos byte a byte con la 0199; solo admin) ──
  op(`${LOGV} GET /tramites/:tramiteId/viajes`, 'logistica.viajes.ver', 'Ver los viajes adicionales de un trámite', 'Consultar los viajes adicionales de logística de un trámite y su total.'),
  op(`${LOGV} POST /tramites/:tramiteId/viajes`, 'logistica.viajes.registrar', 'Registrar un viaje adicional en un trámite', 'Añadir a un trámite no liquidado un viaje adicional de logística, copiando la tarifa vigente o fijando el precio a mano.'),
  op(`${LOGV} POST /viajes/masivo`, 'logistica.viajes.registrar', 'Registrar un viaje adicional en un trámite', 'Añadir a un trámite no liquidado un viaje adicional de logística, copiando la tarifa vigente o fijando el precio a mano.'), // mismo código y texto: el masivo comparte la función del individual (HU #14127)
  op(`${LOGV} GET /viajes/opciones`, 'logistica.viajes.registrar', 'Registrar un viaje adicional en un trámite', 'Añadir a un trámite no liquidado un viaje adicional de logística, copiando la tarifa vigente o fijando el precio a mano.'), // ADR-0065 (Épica #15055, B3): las causales y los proveedores del registro
  // ADR-0065 PR 2: el mes del proveedor reutiliza el reporte de costos (sin función nueva; textos byte a byte con el legado).
  op(`${LOGV} POST /viajes/mes/buscar`, 'finanzas.reporte_costos.ver', 'Ver el reporte de costos', 'Leer y exportar el reporte de costos, su consolidado, su facturación electrónica y los soportes y viajes de un trámite.'),
  op(`${LOGV} DELETE /tramites/:tramiteId/viajes/:viajeId`, 'logistica.viajes.quitar', 'Quitar un viaje adicional de un trámite', 'Retirar de un trámite no liquidado un viaje adicional de logística registrado.'),

  // ── Sincronización FLITO ──────────────────────────────────────────────────────────────────────
  op(`${SYN} GET /estado`, 'sync.sync.ver_estado', 'Ver el estado de la sincronización', 'Consultar cuándo corrió la última sincronización y cómo fue.'),
  // HU #13061 — acceso de FLITO a FLIT 2 (módulo tramites; migración 0214, solo admin).
  op(`${FL2} GET /acceso`, 'tramites.flit2.ver_acceso', 'Ver el acceso a FLIT 2', 'Consultar con qué usuario de servicio se conecta FLITO a FLIT 2, quién lo guardó y desde cuándo.'),
  op(`${FL2} PUT /acceso`, 'tramites.flit2.guardar_acceso', 'Guardar el acceso a FLIT 2', 'Registrar o reemplazar el usuario de servicio y la contraseña con los que FLITO se conecta a FLIT 2.'),
  // HU #13237 — interruptor por fuente (módulo tramites; migración 0217, solo admin). El GET /interruptores
  // reutiliza el mismo código.
  op(`${SYI} PUT /interruptores/:fuente`, 'tramites.sincronizacion.configurar', 'Configurar la sincronización con FLIT', 'Encender o apagar, en este ambiente, la entrada de trámites desde FLIT 1 y desde FLIT 2.'),
  // HU #13628 — parámetros de la lectura automática de FLIT 1 (0241, sin siembra: reutiliza la función de
  // la 0217 con sus textos byte a byte). Los GET /flit1/* van fuera de la lista, como GET /interruptores.
  op(`${SYI} PUT /flit1/parametros-lectura`, 'tramites.sincronizacion.configurar', 'Configurar la sincronización con FLIT', 'Encender o apagar, en este ambiente, la entrada de trámites desde FLIT 1 y desde FLIT 2.'),
  // Épica #14596 (bloque 3) — interruptor del detector nocturno de adquirido (0332, sin siembra: reutiliza la
  // función de la 0217 con sus textos byte a byte), y la hora de su corrida. El GET /detector-adquirido va
  // fuera de la lista.
  op(`${SYP} PUT /detector-adquirido/interruptor`, 'procesos_automaticos.corridas.configurar', 'Configurar los procesos automáticos', 'Encender o apagar, en este ambiente, el detector RUNT y la verificación de vigencia SOAT, cambiar su hora y relanzar el detector.'),
  op(`${SYP} PUT /detector-adquirido/hora`, 'procesos_automaticos.corridas.configurar', 'Configurar los procesos automáticos', 'Encender o apagar, en este ambiente, el detector RUNT y la verificación de vigencia SOAT, cambiar su hora y relanzar el detector.'),
  // Épica #14596 (bloque 5) — reintento manual de los pendientes del día del detector; misma función de la 0217.
  op(`${SYP} POST /detector-adquirido/reintento`, 'procesos_automaticos.corridas.configurar', 'Configurar los procesos automáticos', 'Encender o apagar, en este ambiente, el detector RUNT y la verificación de vigencia SOAT, cambiar su hora y relanzar el detector.'),
  // Épica #14596 (bloque 6) — interruptor y hora de la verificación diaria de vigencia SOAT (0335). El GET /vigencia-soat va
  // fuera de la lista.
  // Épica #14596 (bloque 6, D7): las cinco del detector y de la vigencia pasan a `procesos_automaticos.corridas.configurar`
  // (operación que nace en el árbol bajo `accion.procesos_automaticos.configurar`, sembrada en la 0336). Las dos GET
  // (`procesos_automaticos.corridas.ver`) siguen fuera de la lista: su guarda es un O de dos funciones que el lector no lee.
  op(`${SYP} PUT /vigencia-soat/interruptor`, 'procesos_automaticos.corridas.configurar', 'Configurar los procesos automáticos', 'Encender o apagar, en este ambiente, el detector RUNT y la verificación de vigencia SOAT, cambiar su hora y relanzar el detector.'),
  op(`${SYP} PUT /vigencia-soat/hora`, 'procesos_automaticos.corridas.configurar', 'Configurar los procesos automáticos', 'Encender o apagar, en este ambiente, el detector RUNT y la verificación de vigencia SOAT, cambiar su hora y relanzar el detector.'),

  // ── Trámite Digital ───────────────────────────────────────────────────────────────────────────
  op(`${TRD} GET /`, 'tramite.cola.ver', 'Ver la cola de Trámite Digital', 'Abrir la bandeja de trámites de tránsito.'),
  op(`${TRD} GET /:id`, 'tramite.tramite.ver', 'Ver un trámite', 'Abrir el detalle de un trámite de tránsito.'),
  op(`${TRD} POST /`, 'tramite.tramite.crear', 'Crear un trámite', 'Radicar un trámite de tránsito nuevo.'),
  op(`${TRD} PATCH /:id`, 'tramite.tramite.editar', 'Editar un trámite', 'Corregir los datos de un trámite en curso.'),
  op(`${TRD} PATCH /:id [_forzarContinuar]`, 'tramite.tramite.forzar_continuar', 'Forzar la continuación de un trámite', 'Al editar, saltarse las validaciones que detendrían el trámite y dejarlo continuar bajo responsabilidad propia.'),
  op(`${TRD} PATCH /:id/estado`, 'tramite.tramite.cambiar_estado', 'Cambiar el estado de un trámite', 'Avanzar o retroceder el trámite en su flujo.'),
  op(`${TRD} GET /:id/timeline`, 'tramite.tramite.ver_historial', 'Ver el historial de un trámite', 'Consultar la línea de tiempo del trámite.'),
  op(`${TRD} GET /tipologias`, 'tramite.tipologias.ver', 'Ver las tipologías de trámite', 'Consultar el catálogo de tipos de trámite.'),
  op(`${TRD} GET /motivos-rechazo-ot`, 'tramite.motivos_rechazo.ver', 'Ver los motivos de rechazo del organismo', 'Consultar el catálogo de causales de devolución.'),
  op(`${TRD} GET /notif-config`, 'tramite.notificaciones.ver_config', 'Ver la configuración de notificaciones', 'Consultar qué avisos se envían y a quién.'),
  op(`${TRD} GET /embudo`, 'tramite.embudo.ver', 'Ver el embudo de trámites', 'Consultar cuántos trámites hay en cada etapa.'),
  op(`${TRD} GET /metrics/summary`, 'tramite.metricas.ver_resumen', 'Ver el resumen de métricas', 'Consultar los indicadores agregados de trámites.'),
  op(`${TRD} GET /metrics/gestor`, 'tramite.metricas.ver_gestor', 'Ver las métricas por gestor', 'Consultar el rendimiento de cada gestor de trámites.'),
  op(`${TRD} GET /stats/metricas`, 'tramite.estadisticas.ver_metricas', 'Ver las estadísticas de trámites', 'Consultar tiempos y volúmenes de la operación.'),
  op(`${TRD} GET /stats/resumen`, 'tramite.estadisticas.ver_resumen', 'Ver el resumen de estadísticas', 'Consultar el consolidado de la operación de trámites.'),
  op(`${TRD} GET /lote/plantilla.csv`, 'tramite.lote.descargar_plantilla', 'Descargar la plantilla de carga masiva', 'Bajar el archivo modelo para radicar trámites en lote.'),
  op(`${TRD} POST /lote/preview`, 'tramite.lote.previsualizar', 'Previsualizar una carga masiva', 'Ver qué se va a crear antes de confirmar el lote.'),
  op(`${TRD} GET /lote`, 'tramite.lote.listar', 'Ver las cargas masivas', 'Listar los lotes de trámites radicados.'),
  op(`${TRD} POST /lote/async`, 'tramite.lote.procesar_async', 'Procesar una carga masiva en segundo plano', 'Lanzar el lote para que se procese sin esperar en pantalla.'),
  op(`${TRD} POST /lote/confirm`, 'tramite.lote.confirmar', 'Confirmar una carga masiva', 'Dar por buena la previsualización y crear los trámites.'),
  op(`${TRD} POST /lote`, 'tramite.lote.crear', 'Crear una carga masiva', 'Radicar de una vez los trámites del archivo.'),
  op(`${TRD} GET /lote/:id/estado`, 'tramite.lote.ver_estado', 'Ver el estado de una carga masiva', 'Consultar por dónde va el proceso del lote.'),
  op(`${TRD} GET /lote/:id`, 'tramite.lote.ver', 'Ver una carga masiva', 'Abrir el detalle de un lote y sus filas.'),
  op(`${TRD} POST /lote/:id/reprocesar-errores`, 'tramite.lote.reprocesar', 'Reprocesar los errores de una carga masiva', 'Volver a intentar las filas del lote que fallaron.'),
  op(`${TRD} GET /lote/:id/resultados.csv`, 'tramite.lote.descargar_resultados', 'Descargar los resultados de una carga masiva', 'Bajar el archivo con el resultado fila a fila.'),
  op(`${TRD} POST /preflight`, 'tramite.preflight.evaluar', 'Evaluar la viabilidad de un trámite', 'Comprobar antes de radicar si el trámite puede seguir.'),
  op(`${TRD} GET /:id/preflight`, 'tramite.preflight.ver', 'Ver la viabilidad de un trámite', 'Consultar los bloqueos detectados en el trámite.'),
  op(`${TRD} POST /:id/preflight/cta`, 'tramite.preflight.accionar', 'Accionar sobre un bloqueo de viabilidad', 'Ejecutar la acción que propone el diagnóstico del trámite.'),
  op(`${TRD} GET /:id/checklist`, 'tramite.checklist.ver', 'Ver el checklist de un trámite', 'Consultar qué documentos exige el organismo para ese trámite.'),
  op(`${TRD} POST /:id/checklist/sugerir`, 'tramite.checklist.sugerir', 'Sugerir el checklist de un trámite', 'Proponer la lista de documentos a partir de la tipología.'),
  op(`${TRD} POST /:id/rechazar-ot`, 'tramite.tramite.rechazar_ot', 'Registrar el rechazo del organismo', 'Anotar que el organismo devolvió el trámite y por qué.'),
  op(`${TRD} POST /:id/invitar`, 'tramite.participantes.invitar', 'Invitar a un participante', 'Enviar el enlace para que un tercero aporte sus datos.'),
  op(`${TRD} GET /:id/participantes-pendientes`, 'tramite.participantes.ver_pendientes', 'Ver los participantes pendientes', 'Consultar quién falta por completar su parte.'),
  op(`${TRD} POST /:id/verify-token`, 'tramite.participantes.verificar_enlace', 'Verificar el enlace de un participante', 'Comprobar que el enlace de invitación sigue siendo válido.'),
  op(`${TRD} GET /:id/expediente.pdf`, 'tramite.expediente.descargar', 'Descargar el expediente del trámite', 'Bajar en un PDF todo el trámite y sus documentos.'),
  op(`${TRD} POST /:id/documentos`, 'tramite.documentos.cargar', 'Cargar un documento del trámite', 'Adjuntar al trámite un documento del checklist.'),
  op(`${TRD} GET /:id/documentos`, 'tramite.documentos.listar', 'Ver los documentos de un trámite', 'Listar lo que se ha adjuntado al trámite.'),
  op(`${TRD} GET /:tramiteId/documentos/:docId/archivo`, 'tramite.documentos.descargar', 'Descargar un documento del trámite', 'Abrir el archivo de un documento adjunto.'),
  op(`${TRD} DELETE /:tramiteId/documentos/:docId`, 'tramite.documentos.borrar', 'Borrar un documento del trámite', 'Retirar del trámite un documento adjunto.'),
  op(`${TRD} POST /:id/generar-fur`, 'tramite.fur.generar', 'Generar el FUR', 'Producir el Formulario Único de Registro del trámite.'),
  op(`${TRD} POST /:id/generar-contrato`, 'tramite.contrato.generar', 'Generar el contrato', 'Producir el contrato de compraventa del trámite.'),
  op(`${TRD} POST /:id/generar-improntas`, 'tramite.improntas.generar', 'Generar la hoja de improntas', 'Producir el documento de improntas del vehículo.'),
  op(`${TRD} POST /impuesto-vehicular/consultar`, 'tramite.impuesto.consultar', 'Consultar el impuesto vehicular', 'Preguntar al organismo cuánto debe el vehículo.'),
  op(`${OCR} POST /ocr/:tipo`, 'tramite.ocr.leer', 'Leer un documento con OCR', 'Extraer los datos de un documento escaneado del trámite.'),
  op(`${OCR} GET /ocr-extracted/:filename`, 'tramite.ocr.descargar', 'Abrir un documento leído por OCR', 'Ver el archivo del que se extrajeron los datos.'),
  op(`${IDE} GET /sse`, 'tramite.identidad.seguir', 'Seguir la validación de identidad en vivo', 'Recibir en pantalla el avance de la validación mientras ocurre.'),
  op(`${IDE} POST /iniciar`, 'tramite.identidad.iniciar', 'Iniciar la validación de identidad', 'Enviar al titular el enlace para validar su identidad.'),
  op(`${IDE} POST /iniciar-partes`, 'tramite.identidad.iniciar_partes', 'Iniciar la validación de todas las partes', 'Enviar el enlace de validación a comprador y vendedor a la vez.'),
  op(`${IDE} GET /estado/:tramiteId`, 'tramite.identidad.ver_estado', 'Ver el estado de la validación de identidad', 'Consultar quién ha validado ya y quién no.'),
  op(`${IDE} GET /documentos/:tramiteId`, 'tramite.identidad.ver_documentos', 'Ver los documentos de identidad', 'Abrir las cédulas y selfies aportadas en la validación.'),
  op(`${IDE} POST /certificado/:tramiteId`, 'tramite.identidad.certificar', 'Emitir el certificado de validación', 'Producir el documento que acredita la validación de identidad.'),

  // ── Tránsito (bandeja del organismo y su configuración) ───────────────────────────────────────
  op(`${TRN} GET /organismos`, 'transito.organismos.listar', 'Ver los organismos de tránsito', 'Consultar los organismos con los que se opera.'),
  op(`${TRN} GET /pendientes`, 'transito.bandeja.ver_pendientes', 'Ver los trámites pendientes del organismo', 'Abrir la bandeja de lo que espera gestión en tránsito.'),
  op(`${TRN} GET /mis-tramites`, 'transito.bandeja.ver_propios', 'Ver mis trámites de tránsito', 'Consultar los trámites que ha tomado el gestor.'),
  op(`${TRN} GET /traspasos`, 'transito.traspasos.listar', 'Ver los traspasos', 'Listar los traspasos en curso ante el organismo.'),
  op(`${TRN} GET /traspasos/:id`, 'transito.traspasos.ver', 'Ver un traspaso', 'Abrir el detalle de un traspaso y sus partes.'),
  op(`${TRN} POST /tomar/:id`, 'transito.tramite.tomar', 'Tomar un trámite de tránsito', 'Asignarse un trámite pendiente de la bandeja.'),
  op(`${TRN} POST /asignar-placa/:id`, 'transito.placa.asignar', 'Asignar la placa de un trámite', 'Registrar la placa que el organismo otorgó.'),
  op(`${TRN} POST /confirmar-placa/:id`, 'transito.placa.confirmar', 'Confirmar la placa de un trámite', 'Dar por buena la placa asignada y cerrar el paso.'),
  op(`${TRC} GET /organismos-config`, 'transito.config.listar', 'Ver la configuración de los organismos', 'Consultar cómo está configurado cada organismo de tránsito.'),
  op(`${TRC} GET /organismos-config/:codigo`, 'transito.config.ver', 'Ver la configuración de un organismo', 'Abrir los parámetros de un organismo concreto.'),
  op(`${TRC} PUT /organismos-config/:codigo`, 'transito.config.editar', 'Editar la configuración de un organismo', 'Cambiar los parámetros de operación del organismo.'),
  op(`${TRC} GET /organismos-config/:codigo/checklist/:tipologia`, 'transito.checklist.ver', 'Ver el checklist de un organismo', 'Consultar qué documentos exige el organismo por tipología.'),
  op(`${TRC} PUT /organismos-config/:codigo/checklist/:tipologia`, 'transito.checklist.editar', 'Editar el checklist de un organismo', 'Cambiar la lista de documentos exigidos por tipología.'),
  op(`${TRC} GET /organismos-config/:codigo/logo`, 'transito.logo.ver', 'Ver el logo de un organismo', 'Abrir la imagen que se imprime en los documentos del organismo.'),
  op(`${TRC} POST /organismos-config/:codigo/logo`, 'transito.logo.cargar', 'Cargar el logo de un organismo', 'Subir la imagen que se imprime en los documentos del organismo.'),
  op(`${TRC} DELETE /organismos-config/:codigo/logo`, 'transito.logo.borrar', 'Quitar el logo de un organismo', 'Retirar la imagen del organismo de los documentos.'),
  // ── Usuarios (HU #12083: `users/` entra al catálogo) ───────────────────────────────────────────
  op(`${USR} GET /`, 'usuarios.usuario.listar', 'Ver los usuarios', 'Abrir la pantalla de usuarios y recorrer el listado con sus filtros.'),
  // HU #13429: el árbol de permisos de un usuario (lo heredado de su rol y sus excepciones), con la guarda de su lectura.
  op(`${USR} GET /:id/arbol`, 'usuarios.usuario.listar', 'Ver los usuarios', 'Abrir la pantalla de usuarios y recorrer el listado con sus filtros.'),
  op(`${USR} GET /resumen`, 'usuarios.usuario.ver_resumen', 'Ver el conteo de usuarios por rol', 'Leer cuántos usuarios activos e inactivos hay por cada rol.'),
  op(`${USR} GET /export`, 'usuarios.usuario.exportar', 'Exportar los usuarios a Excel', 'Descargar el listado filtrado de usuarios como archivo de Excel.'),
  op(`${USR} POST /`, 'usuarios.usuario.crear', 'Crear un usuario', 'Dar de alta un usuario con su rol, sus páginas y su ámbito.'),
  op(`${USR} PATCH /:id`, 'usuarios.usuario.editar', 'Editar un usuario', 'Cambiar el rol, las páginas, el ámbito o los datos de un usuario.'),
  op(`${USR} PATCH /:id/toggle`, 'usuarios.usuario.activar', 'Activar o desactivar un usuario', 'Bloquear o volver a habilitar la entrada de un usuario sin borrarlo.'),
  op(`${USR} DELETE /:id`, 'usuarios.usuario.baja', 'Dar de baja un usuario', 'Marcar un usuario como dado de baja sin borrarlo. Conserva username, permisos y ámbito.'),
  op(`${USR} POST /:id/reactivar`, 'usuarios.usuario.reactivar', 'Reactivar un usuario dado de baja', 'Quitar la marca de baja de un usuario para que vuelva a poder iniciar sesión.'),
  op(`${USR} POST /:id/invalidate-sessions`, 'usuarios.sesiones.invalidar', 'Cerrar las sesiones de un usuario', 'Invalidar todos los tokens vivos de un usuario para que vuelva a iniciar sesión.'),
  // Épica #14706 (ADR-0059 D7): el doble factor de otro usuario. Restablecer cierra sesiones (reutiliza la guarda de
  // cerrarlas); exigir y desactivar son edición del usuario. Sin función nueva ni siembra.
  op(`${USR} POST /:id/mfa/restablecer`, 'usuarios.sesiones.invalidar', 'Cerrar las sesiones de un usuario', 'Invalidar todos los tokens vivos de un usuario para que vuelva a iniciar sesión.'),
  op(`${USR} PUT /:id/mfa/exigencia`, 'usuarios.usuario.editar', 'Editar un usuario', 'Cambiar el rol, las páginas, el ámbito o los datos de un usuario.'),
  op(`${USR} POST /:id/mfa/desactivar`, 'usuarios.usuario.editar', 'Editar un usuario', 'Cambiar el rol, las páginas, el ámbito o los datos de un usuario.'),
  op(`${USR} PATCH /:id/password [ajena]`, 'usuarios.contrasena.cambiar_ajena', 'Cambiar la contraseña de otro usuario', 'Fijar una contraseña nueva a un usuario distinto de uno mismo.'),
  // HU #13428 (AC3): Perfil — la contraseña propia (en línea) y los datos propios (`GET /api/auth/perfil`).
  op(`${USR} PATCH /:id/password [propia]`, 'perfil.contrasena.cambiar', 'Cambiar la contraseña propia', 'Cambiar la contraseña con la que uno mismo entra.'),
  op('auth/auth.routes.ts GET /perfil', 'perfil.datos.ver', 'Ver los datos propios', 'Leer el nombre, el usuario, el correo y el rol propios.'),
  // Épica #14706 (addendum 2026-12-11 de ADR-0059, revoca D7): la autogestión del MFA propio, con función propia
  // (revocable). Una operación para las cuatro mutaciones; `GET /api/auth/mfa` sigue con `perfil.datos.ver`.
  op('auth/auth-mfa.routes.ts GET /', 'perfil.datos.ver', 'Ver los datos propios', 'Leer el nombre, el usuario, el correo y el rol propios.'),
  op('auth/auth-mfa.routes.ts POST /vincular', 'perfil.mfa.gestionar', 'Gestionar el MFA propio', 'Activar, rotar o desactivar el MFA con el que uno mismo entra.'),
  op('auth/auth-mfa.routes.ts POST /vincular/confirmar', 'perfil.mfa.gestionar', 'Gestionar el MFA propio', 'Activar, rotar o desactivar el MFA con el que uno mismo entra.'),
  op('auth/auth-mfa.routes.ts POST /rotar', 'perfil.mfa.gestionar', 'Gestionar el MFA propio', 'Activar, rotar o desactivar el MFA con el que uno mismo entra.'),
  op('auth/auth-mfa.routes.ts POST /desactivar', 'perfil.mfa.gestionar', 'Gestionar el MFA propio', 'Activar, rotar o desactivar el MFA con el que uno mismo entra.'),
  // HU #12171 — el historial de cambios (CF-19). Dos codigos y no uno: el catalogo es «una funcion por
  // ruta» y los codigos son unicos (precedente: `soat.cola.ver` / `soat.cola.filtrar`). Textos de
  // negocio fijados el 10/09/2026; los mismos que siembra la 0185 (el test de la 0179 compara literal).
  op(`${USR} GET /auditoria`, 'usuarios.auditoria.ver', 'Ver el historial de cambios de usuarios y permisos', 'Leer quién cambió qué en usuarios, roles y permisos, con el valor anterior y el posterior.'),
  op(`${USR} GET /auditoria/titulares`, 'usuarios.auditoria.filtrar', 'Listar los usuarios para filtrar el historial', 'Leer la lista de usuarios que tienen cambios registrados, para acotar el historial a uno.'),
  // ── Permisos (HU #12084: `permisos/` entra al catálogo) ─────────────────────────────────────────
  // Siete códigos y no cuatro: el catálogo es «una función por ruta» y los códigos son únicos. Ninguno
  // va al auditor: el cuadro de roles es administración, no observación. Textos = los de la 0186.
  op(`${PER} GET /funciones`, 'permisos.catalogo.ver', 'Ver el catálogo de funciones', 'Leer la lista de funciones que existen en el sistema, agrupadas por módulo, para repartirlas entre los roles.'),
  // HU #13429: el árbol de permisos (sucesor de `GET /funciones`) y el de un rol, con las guardas de su lectura.
  op(`${PER} GET /arbol`, 'permisos.catalogo.ver', 'Ver el catálogo de funciones', 'Leer la lista de funciones que existen en el sistema, agrupadas por módulo, para repartirlas entre los roles.'),
  op(`${PER} GET /roles`, 'permisos.rol.listar', 'Ver los roles', 'Abrir la lista de roles con cuántos usuarios tiene cada uno y si se puede borrar.'),
  op(`${PER} POST /roles`, 'permisos.rol.crear', 'Crear un rol', 'Dar de alta un rol nuevo con su tipo de enlace, su tipo principal y su cuadro de funciones.'),
  op(`${PER} PATCH /roles/:codigo`, 'permisos.rol.editar', 'Editar un rol', 'Cambiar el nombre, la descripción, el tipo de enlace, el tipo principal o el estado de un rol.'),
  op(`${PER} DELETE /roles/:codigo`, 'permisos.rol.borrar', 'Borrar un rol', 'Eliminar un rol que ningún usuario tiene asignado, junto con su cuadro de funciones.'),
  op(`${PER} GET /roles/:codigo/funciones`, 'permisos.cuadro.ver', 'Ver el cuadro de funciones de un rol', 'Leer qué funciones concede un rol a quienes lo tienen asignado.'),
  op(`${PER} GET /roles/:codigo/arbol`, 'permisos.cuadro.ver', 'Ver el cuadro de funciones de un rol', 'Leer qué funciones concede un rol a quienes lo tienen asignado.'),
  op(`${PER} PUT /roles/:codigo/funciones`, 'permisos.cuadro.guardar', 'Guardar el cuadro de funciones de un rol', 'Reescribir el conjunto completo de funciones que concede un rol.'),
  // ── Comprobantes (Épica #12245, HU #12611: `flito-comprobantes/` nace reconducido) ────────────
  // Las CINCO de F1 (#12605): cargar, ver la cola, ver uno, abrir el archivo y releer. Textos byte a
  // byte con la 0198 (el test de la 0198 los compara literal). Las TRES de F2 (#12606, HU #12629:
  // buscar trámites, aplicar, descartar) van con la 0201. Aceptar diferencia (F3, HU #12654) con la 0202.
  op(`${CPR} POST /`, 'comprobantes.lote.cargar', 'Cargar comprobantes', 'Subir documentos (PDF/imagen) para leerlos y asociarlos a un trámite y concepto.'),
  op(`${CPR} GET /`, 'comprobantes.cola.ver', 'Ver la cola de comprobantes', 'Listar los comprobantes pendientes, aplicados y descartados.'),
  op(`${CPR} GET /:id`, 'comprobantes.comprobante.ver', 'Ver un comprobante', 'Abrir el detalle de un comprobante con lo que el OCR leyó y sus candidatos.'),
  op(`${CPR} GET /:id/archivo`, 'comprobantes.archivo.descargar', 'Abrir el archivo de un comprobante', 'Ver el documento original del que salió la lectura.'),
  op(`${CPR} GET /movimientos-bolsa/:movimientoId/archivo`, 'comprobantes.archivo.descargar', 'Abrir el archivo de un comprobante', 'Ver el documento original del que salió la lectura.'), // Bug #15068: desde un movimiento de bolsa
  op(`${CPR} POST /:id/releer`, 'comprobantes.comprobante.releer', 'Releer un comprobante', 'Volver a pasar por el OCR un comprobante que quedó pendiente de lectura porque el servicio no estuvo disponible.'),
  op(`${CPR} POST /tramites/buscar`, 'comprobantes.tramites.buscar', 'Buscar trámites para un comprobante', 'Buscar por ID FLIT, placa o VIN el trámite al que asociar un comprobante.'),
  op(`${CPR} POST /aplicar-masivo`, 'comprobantes.comprobante.aplicar', 'Aplicar o adjuntar un comprobante', 'Asociar un comprobante a un trámite y concepto: como pago o como documentación.'),
  op(`${CPR} POST /:id/aplicar`, 'comprobantes.comprobante.aplicar', 'Aplicar o adjuntar un comprobante', 'Asociar un comprobante a un trámite y concepto: como pago o como documentación.'),
  op(`${CPR} POST /descartar-masivo`, 'comprobantes.comprobante.descartar', 'Descartar un comprobante', 'Sacar de la cola un comprobante que no corresponde, dejando el motivo.'),
  op(`${CPR} POST /:id/descartar`, 'comprobantes.comprobante.descartar', 'Descartar un comprobante', 'Sacar de la cola un comprobante que no corresponde, dejando el motivo.'),
  // HU #13903: dos operaciones nuevas con la partida de `aplicar` (arbol/acciones-finanzas.ts), dentro de «Asociar».
  op(`${CPR} POST /:id/desaplicar`, 'comprobantes.comprobante.desaplicar', 'Desaplicar un comprobante', 'Deshacer la aplicación de un comprobante (y el pago que registró) devolviéndolo a la cola o descartándolo, con motivo.'),
  // Bug #15068: reclasificar el concepto de comprobantes aplicados (preview y ejecución) con el reparto de `aplicar`.
  op(`${CPR} POST /reclasificar-preview`, 'comprobantes.comprobante.reclasificar', 'Reclasificar el concepto de comprobantes aplicados', 'Corregir el concepto con que se aplicó un pago (individual o masivo) para que descuente de su bolsa; la vista previa no escribe.'),
  op(`${CPR} POST /reclasificar`, 'comprobantes.comprobante.reclasificar', 'Reclasificar el concepto de comprobantes aplicados', 'Corregir el concepto con que se aplicó un pago (individual o masivo) para que descuente de su bolsa; la vista previa no escribe.'),
  op(`${CPR} POST /buscar`, 'comprobantes.cola.ver', 'Ver la cola de comprobantes', 'Listar los comprobantes pendientes, aplicados y descartados.'),
  op(`${CPR} POST /:id/reemplazar`, 'comprobantes.comprobante.reemplazar', 'Reemplazar un comprobante aplicado', 'Descartar un comprobante aplicado y aplicar otro pendiente al mismo trámite y concepto, con motivo.'),
  op(`${CPR} POST /:id/diferencia/aceptar`, 'comprobantes.diferencia.aceptar', 'Aceptar la diferencia de un comprobante', 'Aceptar con motivo la diferencia entre el valor del comprobante y la tarifa de referencia.'),
  // HU #13941: las funciones de Dr. Flit, en línea en su fichero de guardas. Nacen en el árbol (General · Dr. Flit,
  // `arbol/acciones-dr-flit.ts`); `drflit.manuales.ver` no tiene guarda (es sonda del servicio de la IA).
  op(`${DRF} POST * [usar_ia]`, 'drflit.ia.usar', 'Usar la IA de Dr. Flit', 'Preguntarle a la IA de Dr. Flit y aceptar su autorización de tratamiento de datos.'),
  op(`${DRF} POST * [radicar_soporte]`, 'drflit.soporte.radicar', 'Radicar casos de soporte en Dr. Flit', 'Enviar un caso a la mesa de soporte y aceptar su autorización de tratamiento de datos.'),
  op(`${DRF} POST * [consultar_gestion]`, 'drflit.gestion.consultar', 'Consultar la gestión desde Dr. Flit', 'Buscar desde Dr. Flit trámites, SOAT, impuestos y derechos (con la cola de cada módulo).'),
  // Épica #14590: la Torre de Control. Nacen en el árbol (`arbol/acciones-torre.ts`); la 0303 siembra ítems y acciones.
  op(`${TOR} POST /metricas/consultar`, 'torre.metricas.consultar', 'Consultar métricas de la Torre', 'Consultar una métrica agregada del catálogo de la Torre con sus filtros y agrupación.'),
  op(`${TOR} POST /metricas/exportar`, 'torre.metricas.exportar', 'Exportar métricas de la Torre', 'Descargar en Excel o PDF el resultado agregado de una consulta de la Torre.'),
  op(`${TOR} POST /placa/buscar`, 'torre.placa.buscar', 'Buscar una placa en la Torre', 'Abrir la ficha de un trámite por su placa, sin datos personales del comprador.'),
  op(`${TOR} GET /umbrales`, 'torre.umbrales.ver', 'Ver los umbrales de la Torre', 'Consultar los umbrales que usan las alertas de la Torre.'),
  op(`${TOR} PUT /umbrales/:clave`, 'torre.umbrales.editar', 'Editar un umbral de la Torre', 'Cambiar el valor de un umbral de la Torre.'),
  op(`${TTB} POST /ejecutivo`, 'torre.tablero_ejecutivo.ver', 'Ver la vista 360° de la Torre', 'Consultar el tablero ejecutivo de la Torre de Control.'),
  op(`${TTB} POST /comercial`, 'torre.tablero_comercial.ver', 'Ver el tablero comercial de la Torre', 'Consultar el volumen y la evolución por compañía.'),
  op(`${TTB} POST /operativa`, 'torre.tablero_operativo.ver', 'Ver el tablero operativo de la Torre', 'Consultar los tiempos, el trabajo en curso y los trámites en riesgo.'),
  op(`${TTB} POST /financiera`, 'torre.tablero_financiero.ver', 'Ver el tablero financiero de la Torre', 'Consultar costos, pagos, ingreso liquidado y lo pendiente de facturar.'),
  op(`${TOR} GET /opciones`, 'torre.metricas.consultar', 'Consultar métricas de la Torre', 'Consultar una métrica agregada del catálogo de la Torre con sus filtros y agrupación.'),
  // ADR-0044 (Explorador flexible): sugerencias de placa; reutiliza la función de la ficha (sin función ni migración nuevas).
  op(`${TOR} POST /placa/sugerencias`, 'torre.placa.buscar', 'Buscar una placa en la Torre', 'Abrir la ficha de un trámite por su placa, sin datos personales del comprador.'),
  op(`${TTB} POST /ejecutivo/exportar`, 'torre.tablero_ejecutivo.ver', 'Ver la vista 360° de la Torre', 'Consultar el tablero ejecutivo de la Torre de Control.'),
  op(`${TTB} POST /comercial/exportar`, 'torre.tablero_comercial.ver', 'Ver el tablero comercial de la Torre', 'Consultar el volumen y la evolución por compañía.'),
  op(`${TTB} POST /operativa/exportar`, 'torre.tablero_operativo.ver', 'Ver el tablero operativo de la Torre', 'Consultar los tiempos, el trabajo en curso y los trámites en riesgo.'),
  op(`${TTB} POST /financiera/exportar`, 'torre.tablero_financiero.ver', 'Ver el tablero financiero de la Torre', 'Consultar costos, pagos, ingreso liquidado y lo pendiente de facturar.'),
  // El permiso de dinero se decide EN LÍNEA (`tieneFuncion`): en las dos rutas del explorador y en los dos handlers comunes de los tableros.
  op(`${TOR} POST /metricas/consultar [dinero]`, 'torre.metricas.dinero', 'Ver las métricas de dinero de la Torre', 'Ver costos, impuestos, derechos, ingreso liquidado y lo pendiente de facturar en la Torre; sin ella, esas cifras salen vacías.'),
  op(`${TOR} POST /metricas/exportar [dinero]`, 'torre.metricas.dinero', 'Ver las métricas de dinero de la Torre', 'Ver costos, impuestos, derechos, ingreso liquidado y lo pendiente de facturar en la Torre; sin ella, esas cifras salen vacías.'),
  op(`${TTB} POST * [dinero_tablero]`, 'torre.metricas.dinero', 'Ver las métricas de dinero de la Torre', 'Ver costos, impuestos, derechos, ingreso liquidado y lo pendiente de facturar en la Torre; sin ella, esas cifras salen vacías.'),
  op(`${TTB} POST * [dinero_exportar]`, 'torre.metricas.dinero', 'Ver las métricas de dinero de la Torre', 'Ver costos, impuestos, derechos, ingreso liquidado y lo pendiente de facturar en la Torre; sin ella, esas cifras salen vacías.'),
  // Épica #14548 (ADR-0051): el visor de consumo de IA (solo lectura). Nacen en el árbol (`arbol/acciones-ia-consumo.ts`);
  // la 0321 siembra ítem y acciones. Bloque B: el contenido (su propia función) y la exportación, cuya primera guarda es
  // la de ver (después exige `ia_consumo.registros.exportar`), como los `/exportar` de los tableros de la Torre.
  op(`${IAC} GET /catalogos`, 'ia_consumo.registros.ver', 'Ver los registros de consumo de IA', 'Consultar la lista y el detalle de los registros de consumo de IA, sin su contenido.'),
  op(`${IAC} POST /registros/buscar`, 'ia_consumo.registros.ver', 'Ver los registros de consumo de IA', 'Consultar la lista y el detalle de los registros de consumo de IA, sin su contenido.'),
  op(`${IAC} GET /registros/:id`, 'ia_consumo.registros.ver', 'Ver los registros de consumo de IA', 'Consultar la lista y el detalle de los registros de consumo de IA, sin su contenido.'),
  op(`${IAC} POST /registros/exportar`, 'ia_consumo.registros.ver', 'Ver los registros de consumo de IA', 'Consultar la lista y el detalle de los registros de consumo de IA, sin su contenido.'),
  op(`${IAC} POST /registros/:id/contenido`, 'ia_consumo.contenido.ver', 'Ver el contenido de un registro de consumo de IA', 'Leer el prompt y la respuesta de un registro, con un motivo, dejando rastro en la auditoría.'),
  // ADR-0047 (B1): el detalle universal. Nacen en el árbol (`arbol/acciones-torre.ts`); su migración siembra ítem y acciones.
  // En línea: el dinero y la función de origen de la cifra (sin ninguna de las del conjunto, 403 SIN_ORIGEN).
  op(`${TDT} POST /consultar`, 'torre.detalle.ver', 'Ver los registros de una cifra de la Torre', 'Abrir la lista de registros (placa, compañía y estado) detrás de una cifra de la Torre.'),
  op(`${TDT} POST /exportar`, 'torre.detalle.exportar', 'Exportar los registros de una cifra de la Torre', 'Descargar en Excel los registros detrás de una cifra de la Torre.'),
  op(`${TDT} POST * [dinero_detalle]`, 'torre.metricas.dinero', 'Ver las métricas de dinero de la Torre', 'Ver costos, impuestos, derechos, ingreso liquidado y lo pendiente de facturar en la Torre; sin ella, esas cifras salen vacías.'),
  op(`${TDT} POST * [origen_ejecutivo]`, 'torre.tablero_ejecutivo.ver', 'Ver la vista 360° de la Torre', 'Consultar el tablero ejecutivo de la Torre de Control.'),
  op(`${TDT} POST * [origen_comercial]`, 'torre.tablero_comercial.ver', 'Ver el tablero comercial de la Torre', 'Consultar el volumen y la evolución por compañía.'),
  op(`${TDT} POST * [origen_operativo]`, 'torre.tablero_operativo.ver', 'Ver el tablero operativo de la Torre', 'Consultar los tiempos, el trabajo en curso y los trámites en riesgo.'),
  op(`${TDT} POST * [origen_financiero]`, 'torre.tablero_financiero.ver', 'Ver el tablero financiero de la Torre', 'Consultar costos, pagos, ingreso liquidado y lo pendiente de facturar.'),
  op(`${TDT} POST * [origen_explorador]`, 'torre.metricas.consultar', 'Consultar métricas de la Torre', 'Consultar una métrica agregada del catálogo de la Torre con sus filtros y agrupación.'),
  // Épica #14590 (B2): pestañas del Operativo, con la función de su tablero (sin función ni migración nuevas).
  op(`${TTB} POST /operativa/inventario`, 'torre.tablero_operativo.ver', 'Ver el tablero operativo de la Torre', 'Consultar los tiempos, el trabajo en curso y los trámites en riesgo.'),
  op(`${TTB} POST /operativa/soportes`, 'torre.tablero_operativo.ver', 'Ver el tablero operativo de la Torre', 'Consultar los tiempos, el trabajo en curso y los trámites en riesgo.'),
  // Épica #14590 (B3): el área Productos (SOAT · Impuestos · Derechos). Nace en el árbol; la 0308 siembra ítem y acción.
  op(`${TTB} POST /productos`, 'torre.tablero_productos.ver', 'Ver el tablero de productos de la Torre', 'Consultar el estado de los SOAT, los impuestos y los derechos de tránsito.'),
  op(`${TTB} POST /productos/exportar`, 'torre.tablero_productos.ver', 'Ver el tablero de productos de la Torre', 'Consultar el estado de los SOAT, los impuestos y los derechos de tránsito.'),
  op(`${TDT} POST * [origen_productos]`, 'torre.tablero_productos.ver', 'Ver el tablero de productos de la Torre', 'Consultar el estado de los SOAT, los impuestos y los derechos de tránsito.'),
  // Épica #14590 (B4): el área Logística (nace en el árbol; la 0309 siembra ítem y acción) y las subvistas Facturación y
  // Bolsas de Financiera, con la función de su tablero (sin función ni migración nuevas).
  op(`${TTB} POST /logistica`, 'torre.tablero_logistica.ver', 'Ver el tablero de logística de la Torre', 'Consultar los traslados de documentos, las actas de entrega y los viajes adicionales.'),
  op(`${TTB} POST /logistica/exportar`, 'torre.tablero_logistica.ver', 'Ver el tablero de logística de la Torre', 'Consultar los traslados de documentos, las actas de entrega y los viajes adicionales.'),
  op(`${TDT} POST * [origen_logistica]`, 'torre.tablero_logistica.ver', 'Ver el tablero de logística de la Torre', 'Consultar los traslados de documentos, las actas de entrega y los viajes adicionales.'),
  op(`${TTB} POST /financiera/facturacion`, 'torre.tablero_financiero.ver', 'Ver el tablero financiero de la Torre', 'Consultar costos, pagos, ingreso liquidado y lo pendiente de facturar.'),
  op(`${TTB} POST /financiera/bolsas`, 'torre.tablero_financiero.ver', 'Ver el tablero financiero de la Torre', 'Consultar costos, pagos, ingreso liquidado y lo pendiente de facturar.'),
  op(`${TTB} POST /financiera/facturacion/exportar`, 'torre.tablero_financiero.ver', 'Ver el tablero financiero de la Torre', 'Consultar costos, pagos, ingreso liquidado y lo pendiente de facturar.'),
  op(`${TTB} POST /financiera/bolsas/exportar`, 'torre.tablero_financiero.ver', 'Ver el tablero financiero de la Torre', 'Consultar costos, pagos, ingreso liquidado y lo pendiente de facturar.'),
  // Épica #14590 (B5): la pestaña Equipo de Operativa (nace en el árbol; la 0310 siembra la acción). Sin `/exportar`.
  op(`${TTB} POST /operativa/equipo`, 'torre.equipo.ver', 'Ver la operación del equipo en la Torre', 'Consultar las gestiones, la carga abierta y los pendientes fuera de ANS de cada funcionario.'),
  op(`${TDT} POST * [origen_equipo]`, 'torre.equipo.ver', 'Ver la operación del equipo en la Torre', 'Consultar las gestiones, la carga abierta y los pendientes fuera de ANS de cada funcionario.'),
];

// HU #13421 (ADR-0023): los módulos legacy reconducidos se declaran aparte (regla de 800 líneas).
export const OPERACIONES_DECLARADAS: OperacionDeclarada[] = [...OPERACIONES_FLITO, ...OPERACIONES_DECLARADAS_TICKETS, ...OPERACIONES_DECLARADAS_LEGADO];

/**
 * Las CUATRO operaciones del canal Cliente que el Feature #12074 retiró (AC3).
 *
 * No es una lista de exclusión que el generador consulte —esas rutas ya no existen, así que el lector
 * no las puede encontrar—: es el clavo que impide que vuelvan. El test del AC3 comprueba que ninguno
 * de estos códigos aparece en el catálogo sembrado, de modo que reponer la ruta y su nombre aquí
 * ponga la prueba en rojo y obligue a reabrir la decisión en vez de deslizarla.
 */
export const OPERACIONES_RETIRADAS_CANAL_CLIENTE = [
  'soat.revision.validar',
  'soat.revision.rechazar',
  'soat.causales.ver',
  'soat.solicitud.subsanar',
] as const;

/**
 * HU #13944 (Feature #13939) — Funciones EXCLUSIVAS del Administrador: solo el rol `admin` las tiene, nadie
 * puede asignarlas a otro rol ni a un usuario (excepción `conceder`), ni quitárselas a `admin` (cuadro del rol o
 * excepción `revocar`). Fuente de verdad = esta lista; `permisos_funciones.exclusiva_admin` (0253) es su copia,
 * que `verificarCatalogoAlArrancar` compara al arrancar (patrón de `modulo`, HU #12716 AC7). Cada código tiene que
 * existir en el catálogo con reparto de partida `['admin']` (`catalogoCompleto` lo valida).
 *
 * Vacía a propósito: esta HU entrega el MECANISMO. Las primeras exclusivas (estado y eliminación de clientes)
 * nacen con sus rutas en las HUs #13945/#13954, junto con la migración que les pone `exclusiva_admin = true`.
 */
export const FUNCIONES_EXCLUSIVAS_ADMIN: readonly string[] = [
  // HU #13945: «Activar o desactivar clientes». La marca va en la ACCIÓN del árbol (lo que se reparte y aparece en el
  // cuadro); la operación `clients.clientes.estado` que exige la guarda nace absorbida por ella (no se siembra).
  'accion.clientes.activar_desactivar',
  // HU #13954: «Eliminar clientes» (baja lógica); la operación `clients.clientes.eliminar` nace absorbida (0258).
  'accion.clientes.eliminar',
  // HU #13958: «Activar o desactivar proveedores»; la operación `parametrizacion.proveedores.estado` nace absorbida (0261).
  'accion.clientes.activar_desactivar_proveedores',
  // HU #13960: «Eliminar proveedores» (baja lógica); la operación `parametrizacion.proveedores.eliminar` nace absorbida (0263).
  'accion.clientes.eliminar_proveedores',
  // Épica #14682 (ADR-0058): enlace de la torre de control del cliente; la operación `clients.torre_cliente.gestionar`
  // nace absorbida (0342).
  'accion.clientes.torre_cliente',
  // Bug #14921: descarte masivo de SOAT e impuestos viejos; la operación `descarte.masivo.ejecutar` nace absorbida (0343).
  'accion.procesos_automaticos.descarte_masivo',
  // Épica #14712: ajustes globales del motor de envío de soportes; la operación `envio_soportes.ajustes.gestionar` nace absorbida (0372).
  'accion.envios_config.ajustes',
  // Épica #15202 (ADR-0069): sistemas y claves de la API de tickets; la operación `tickets.credenciales.administrar` nace absorbida (0399).
  'accion.tickets_config.accesos',
];
