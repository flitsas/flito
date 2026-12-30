import { z } from 'zod';

// Roles de SISTEMA, catálogo de páginas y permisos por defecto (fuente única).
// Desde la HU #12169 la lista de roles que EXISTEN vive en la tabla `permisos_roles`;
// lo de aquí son los doce que el código conoce por su nombre (ver la frontera escrita
// sobre `USER_ROLES`). Para el rol de un usuario, el tipo es `RoleCode`.
// Exporta UserRole, RoleCode, USER_ROLES, ALL_ROLES, ROLE_LABELS, PAGES, PAGE_GROUPS,
// PageSlug, ROLE_DEFAULT_PAGES, paginasPorDefecto, getEffectivePages, isValidPage, ...
// (no exporta ningún `userRoleSchema`: este módulo es puro y no tiene zod; el comentario
// que lo anunciaba llevaba años sin definición detrás.)
export * from './permissions.js';
// Épica #14548 (ADR-0051): contrato del visor de solo lectura de consumo de IA (`/api/ia-consumo`).
export * from './ia-consumo.js';

// EPIC TRAM-INNOV · A5 — catálogo de tipologías de trámite + checklist dinámico.
export * from './tramite-tipologias.js';

// TRAM-TIPO-01 (Fase 3) — matriz paso × tipología + journeys (partes por tipología).
export * from './tramite-tipologia-matriz.js';

// TRAM-PRODUCTO · TRAM-OPS-02 — motivos de rechazo OT.
export * from './tramite-motivos-rechazo.js';

// TRAM-INNOV-PRE-02 — CTAs canónicos del pre-vuelo (server-driven) + telemetría.
export * from './preflight-actions.js';

// TRAM-MT-01 — catálogo nacional STT + helpers de scope multitenant.
export * from './organismos-transito.js';

// TRAM-INNOV-B3 — firma electrónica (tipos + check pre-vuelo).
export * from './firma.js';

// TRAM-TRASPASO-F1 — modalidad de entrada + workflow STT.
export * from './tramite-workflow.js';

// TRAM-TRASPASO-P1 — impuesto vehicular (reglas plataforma, todos los traspasos).
export * from './impuesto-vehicular.js';

// TRAM-TRASPASO — comparendos desde RUNT persona (gate SIMIT sin proxy obligatorio).
export * from './runt-multas.js';

// TRAM-TRASPASO — vendedor/comprador deben ser personas distintas.
export * from './traspaso-partes.js';

// TRAM-TRASPASO-P0 — gates unificados paso × validación (sidebar + Continuar + BE).
export * from './traspaso-gates.js';

// TRAM-TRASPASO-P0 — permisos dual-actor gestor ↔ STT (paridad CEA).
export * from './traspaso-permisos.js';

export const SoatStatus = z.enum(['pendiente', 'enviado', 'comprado', 'verificado', 'rechazado']);
export type SoatStatus = z.infer<typeof SoatStatus>;

// ── FLITO (migración packages/ → Operaciones) ──────────────────────────────
// Dominio de estados SOAT/Impuestos, modalidad de organismo, soportes y reglas.
export * from './flito-estados.js';
export * from './flito-tramite-vigencia.js';
// Épica #14783 (ADR-0052): reemplazar o eliminar un soporte y conservar el anterior como evidencia.
export * from './flito-soportes-cambio.js';
export * from './flito-registro-manual.js';
// Épica #14596 (ADR-0055): «adquirido» (el RUNT confirma la compra) separado de «valor pagado».
export * from './flito-adquirido.js';
export * from './flito-avisos.js';
// Tarifas como vigencias (HU #12373): catálogo cerrado de tipos y reglas del valor.
export * from './flito-tarifas.js';
// Catálogo de tipos de servicio adicional con baja lógica (HU #12541).
export * from './flito-servicios-adicionales.js';
// Dominio del módulo de Logística: estados por documento, actas, tipos y proveedores.
export * from './flito-logistica.js';
export * from './flito-logistica-barcode.js';
// Épica #15021 (ADR-0062): la recogida del día (contrato de `/api/flito/logistica/recogida`).
export * from './flito-logistica-recogida.js';
export * from './flito-logistica-documentos-catalogo.js';
// Épica #15021, bloque 5: historial por placa (contrato de `POST /api/flito/logistica/historial/buscar`).
export * from './flito-logistica-historial.js';
// Campos OCR (SOAT / impuesto / factura de venta) con confianza por campo y motivos de revisión.
export * from './flito-ocr.js';
// Canal Cliente del SOAT: de dónde salió cada dato del propietario (factura / RUNT / manual).
export * from './flito-soat-procedencia.js';
export * from './flito-soat-activo.js';
// Mapeo de roles FLITO → roles Operaciones y ataduras de visibilidad del gestor.
export * from './flito-roles.js';
// Conceptos de costo de un trámite (Épica #12245): base de `ConceptoBolsa` y de los comprobantes.
export * from './flito-conceptos.js';
// Bolsas prepago del cliente: tipos de movimiento, conceptos que consumen saldo y periodo contable.
export * from './flito-bolsas.js';
// Comprobantes universales (Feature #12605): tipos de documento, campos de la lectura universal y
// sub-documentos de un consolidado.
export * from './flito-comprobantes.js';
// Bug #15217: cuándo aplicar un comprobante exige motivo (la misma regla en la pantalla y en el API).
export * from './flito-comprobantes-motivo.js';
// Bolsa prepago que FLIT mantiene en cada Organismo de Tránsito. Es la inversa de la del cliente:
// FLIT carga el saldo y el organismo lo consume con cada derecho de trámite.
export * from './flito-bolsas-transito.js';
export * from './flito-bolsas-recuperacion.js';
// Certificación de impuestos contra el RUNT: campos comparados, desenlaces y motivos.
export * from './flito-certificacion.js';
// Siigo — catálogos de parametrización contable cacheados en FLITO (Feature #11239).
export * from './siigo-catalogos.js';
// Facturación electrónica: conceptos facturables, clasificación tributaria y mapeo a Siigo.
export * from './siigo-facturacion.js';
// Productos de Siigo y validación en vivo del mapeo antes de guardarlo.
export * from './siigo-productos.js';
// Configuración global de emisión: comprobante, vendedor, forma de pago y centro de costo.
// Compuerta: qué impide emitir contra el ambiente real sin confirmación de contabilidad.
export * from './siigo-compuerta.js';
// Datos fiscales del cliente para existir como tercero en Siigo (Feature #11241).
export * from './siigo-terceros.js';
// Por qué un trámite no se puede enviar todavía a facturación electrónica (HU #11324).
export * from './siigo-elegibilidad.js';
// Por qué un cliente no se puede facturar todavía: motivos nombrados uno por uno.
export * from './siigo-validador-cliente.js';
// Estados de la factura electrónica y estrategias de agrupación (Feature #11242).
export * from './siigo-factura.js';
// Freno por proporción de errores: dejar de insistir antes de que Siigo bloquee el usuario API.
export * from './siigo-freno.js';
// Estado ante la DIAN y de dónde salió el dato. Eje APARTE del estado de emisión (Feature #11243).
export * from './siigo-estado-dian.js';
// Quién puede cada acción de facturación electrónica. Lo leen el servidor Y la pantalla (#11342).
export * from './siigo-permisos.js';
// Corrección de una factura ya emitida: qué admite cada estado y qué se registró (Feature #11244).
export * from './siigo-correccion.js';
// Entrega de la factura por correo y reenvío: el correo lo manda Siigo, FLITO lo registra (#11243).
export * from './siigo-envio.js';
// Archivo del PDF y el XML de la factura como soporte del trámite (Feature #11243).
export * from './siigo-archivo.js';
// Cola de emisión: qué queda por facturar y cuándo le toca. Eje APARTE del estado del documento.
export * from './siigo-cola.js';
// Bandeja de fallidos: las tres patas (emisión, DIAN, correo) con su estado NATIVO, la guía de cada
// error y el catálogo cerrado de motivos para darlo por perdido (Feature #11244).
export * from './siigo-bandeja.js';
// Monitoreo de comparendos: catálogos, token, sync y lectura del consolidado (Feature #11492).
export * from './flito-comparendos.js';
// Acceso de FLITO a FLIT 2 (Feature #13057, HU #13061).
export * from './flito-flit2.js';
export * from './flito-sync-flit1.js';
export * from './flito-envio-flit2.js';
export * from './flito-envio-comprobante.js';
// Conciliación de boletas de pago externo contra los SOAT: estados, desenlaces del cruce y la
// normalización del número de póliza, que tiene que ser la misma en la base, el API y la pantalla.
export * from './flito-conciliacion.js';
// ADR-0045: vistas de columnas persistidas (Gestión Trámites).
export * from './flito-vistas-columnas.js';
// Export a Excel de las colas de SOAT e Impuestos: el tope de filas que la pantalla anuncia y el
// servidor aplica (Feature #11908, HU #11909).
export * from './flito-cola-export.js';
// Carga masiva SOAT/impuestos: topes de archivos, bytes, cuerpo HTTP y tandas (HU #12050 / #12051).
export * from './carga-masiva.js';
// La carpeta del ZIP declara la fase del recibo de impuesto (HU #12614 / #12615): la MISMA regla en el API y en el navegador.
export * from './flito-recibos-carpetas.js';
// Historial consultable de cambios de usuarios, roles y permisos (HU #12171, ADR-0014): lista
// blanca de campos, forma del par antes/después y el DTO que sirve `GET /api/users/auditoria`.
export * from './permisos-auditoria.js';
// Mantenimiento de roles y cuadro rol × función (HU #12084): tipos de enlace y principal, la fila
// del listado de roles (con `borrable`/`motivoNoBorrable`) y las respuestas del cuadro.
export * from './permisos-roles.js';
// Árbol de permisos en tres niveles (HU #12873, ADR-0025): estructura y nombres que lee la web.
export * from './permisos-arbol/index.js';
// Viajes adicionales de logística por trámite (HU #12619): modos de precio, motivos, la fila y el
// cuerpo del GET, y los códigos de error de sus rutas.
export * from './flito-viajes-logistica.js';
// Tramos de logística con medio y cobro una vez por trámite (Épica #15021, ADR-0062): medios, conceptos de
// línea, eventos de origen y el medio admitido por ruta (mismo predicado que el CHECK de la 0363).
export * from './flito-logistica-tramos.js';
// Libreta de direcciones de entrega por compañía (Épica #15021, bloque 4): DTO, cuerpos, la dirección de una entrega
// (`DireccionEntregaCuerpo`, tres formas) y lo que se copia al acta.
export * from './flito-logistica-direcciones.js';
// Gastos diarios de Finanzas (HU #12623): serie por día del evento y totales por categoría con GMF
// estimado; contrato del `GET /api/finanzas/gastos-diarios` y los topes del rango.
export * from './flito-gastos-diarios.js';
// Fuente del trámite (HU #13070, Épica #12736): FLIT o FLIT 2, su etiqueta y la guarda de tipo.
export * from './flito-tramite-fuente.js';
// Dr. Flit — autorización de tratamiento de datos y soporte (HU #13803, Feature #13695).
export * from './flito-dr-flit.js';
// Dr. Flit — consultas de gestión sin IA (HU #13836, Feature #13834): body `{ valor }`, `{ total, items }`
// y las tarjetas por módulo.
export * from './flito-dr-flit-gestion.js';
// Dr. Flit — enmascaramiento de PII antes de la IA (HU #13855, Feature #13696 IA-3). Fuente única de
// los patrones de valor de gestión de F6.
export * from './flito-dr-flit-mascara.js';
// Expediente documental de la compañía en bolsas (HU #13889, Feature #13888, ADR-0028).
export * from './flito-bolsas-documentos.js';
// RUM: la ruta que se guarda en la telemetría, sin tokens (HU #14281, ADR-0036).
export * from './rum.js';
// Proveedores con varios servicios: lista única de servicios y contrato (Feature #14323, ADR-0039).
export * from './flito-proveedores.js';
// Tarifas de proveedor: costo que cada proveedor le cobra a FLIT (Épica #13763, ADR-0041).
export * from './flito-tarifas-proveedor.js';
// Buscador de trámite de la cola de revisión OCR (Bug #14569, punto 8).
export * from './flito-revisiones.js';
// Torre de Control Gerencial (Épica #14590): catálogo de métricas, filtro, ficha de placa y umbrales.
export * from './flito-torre.js';
export * from './flito-torre-detalle.js';
export * from './flito-torre-productos.js';
export * from './flito-torre-logistica.js';
export * from './flito-torre-equipo.js';
// Detalle de trámite en modal de Gestión Trámites (ADR-0046).
export * from './flito-tramites-detalle.js';
// Placa del vehículo por tipo: moto y servicio público (Épica #14707, bloque 4).
export * from './vehiculo-placa.js';
// Épica #14713 (ADR-0056): condición del impuesto (motos ≤125 cc y servicio público), calculada en cada lectura.
export * from './impuesto-condicion.js';
// Jerarquía de compañías de concesión (Épica #14821, ADR-0054).
export * from './flito-jerarquia.js';
// Épica #14713: resumen de la reconciliación de SOAT e impuesto al cambiar modalidad o autogestión.
export * from './flito-reconciliacion-modalidad.js';
// Épica #14782 (ADR-0057): lote «entregado» que FLITO arma y FLIT 2 aplica.
export * from './flito-lotes.js';
// Épica #14682 (ADR-0058): torre de control por cliente con enlace sin login.
export * from './flito-torre-cliente.js';
export * from './flito-torre-cliente-tramites.js';
// Épica #14706 (ADR-0059): doble factor TOTP, desafío de login y correo obligatorio.
export * from './auth-mfa.js';
// Épica #14712 (ADR-0060): envío automático de soportes por correo (funciones, estados, límites, DTOs).
export * from './flito-envio-soportes.js';
// Épica #14911 (ADR-0061): ficha «Cliente 360» (funciones, salud, DTOs de lista, ficha y detalle).
export * from './flito-clientes-360.js';
// Épica #14911 (ADR-0061, PR b): informes a clientes con modelos configurables (funciones, catálogo, DTOs).
export * from './flito-informes.js';
// Bug #15068 (Ítem 6): aplicar / descartar comprobantes en masivo (DTOs y tope).
export * from './comprobantes-masivo.js';
export * from './comprobantes-reclasificar.js';
// Épica #15147 (ADR-0066): ingesta de comprobantes desde Outlook (funciones, conexión OAuth, remitentes, origen de carga).
export * from './flito-outlook-ingesta.js';
// Épica #15149 (ADR-0067): catálogo de Drives de secretarías (Google Drive y OneDrive).
export * from './flito-drives-secretarias.js';
// Épica #15202 (ADR-0069): tickets de soporte (funciones, estados, límites y DTOs de la API interna).
export * from './flito-tickets.js';
export * from './flito-tickets-api.js';
