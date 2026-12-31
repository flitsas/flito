// ARCHIVO GENERADO — NO EDITAR A MANO (HU #13853, ADR-0027).
// Fuente: apps/web/src/content/ayuda/*.md + catalogo.ts. Regenerar con: npm run ayuda:drflit -w apps/api
// Si edita una ficha y no regenera, falla el test de deriva del API en CI.
// Autosuficiente: no importa nada del web (la imagen del API no copia apps/web).

export interface SeccionFichaAyuda {
  /** `id` del encabezado h1–h3 tal como lo emite `parseMarkdown` del web. */
  readonly ancla: string;
  readonly titulo: string;
  /** Texto plano de la sección (sin bloques de código). */
  readonly texto: string;
}

export interface FichaAyudaApi {
  readonly clave: string;
  /** PageSlug del catálogo: la ficha es visible con `pagina.<permiso>`. */
  readonly permiso: string;
  readonly etiqueta: string;
  readonly resumen: string;
  readonly version: string;
  readonly fecha: string;
  readonly palabrasClave: readonly string[];
  readonly consultas: readonly string[];
  readonly secciones: readonly SeccionFichaAyuda[];
}

export const FICHAS_AYUDA: readonly FichaAyudaApi[] = Object.freeze([
  {
    "clave": "flito_tablero",
    "permiso": "flito_tablero",
    "etiqueta": "Tablero",
    "resumen": "Retenciones, estancamientos y diferencias de operación.",
    "version": "1.9",
    "fecha": "2026-12-09",
    "palabrasClave": [
      "tablero",
      "retenciones",
      "estancamientos",
      "diferencias"
    ],
    "consultas": [
      "qué muestra el tablero",
      "dónde veo los trámites retenidos",
      "por qué un trámite está estancado"
    ],
    "secciones": [
      {
        "ancla": "que-es",
        "titulo": "Qué es",
        "texto": "Es el Tablero, la pantalla de inicio. Resume las retenciones, los estancamientos y las diferencias de la operación que el proceso por Excel y correo no dejaba ver. Las alertas operativas llevan a Gestión Trámites con el filtro ya aplicado, para que usted no rearme la búsqueda. Es de solo lectura: aquí no se ejecuta ninguna acción."
      },
      {
        "ancla": "para-quien",
        "titulo": "Para quién",
        "texto": "Quien tiene asignado el ítem Tablero en Roles y permisos: lo ve como pantalla de inicio. Los bloques de SOAT e Impuestos aparecen según las colas que usted puede ver. Si su rol tiene enlace Compañía, el tablero cuenta solo los trámites de su compañía. Con enlace Proveedor u Organismos el Tablero no está disponible."
      },
      {
        "ancla": "como-se-entra",
        "titulo": "Cómo se entra",
        "texto": "Es lo primero que ve al iniciar sesión. Para volver a él, en la barra de navegación al pie de la pantalla pulse Gerencial y, en el panel que se abre, el ítem Tablero, el primero. En tableta o teléfono no hay barra al pie: pulse el botón de menú de la barra superior y abra la opción en el menú lateral. También puede pulsar Ctrl + K (Command + K en Mac) y escribir «tablero». No lo confunda con Tablero ejecutivo PESV."
      },
      {
        "ancla": "pasos",
        "titulo": "Pasos",
        "texto": "Lea los tres indicadores: Revisiones pendientes y Fuera de ANS (cada uno dice debajo cuántos son de SOAT y cuántos de Impuestos) y Diferencias de valor (pagados cuyo recibo no cuadra con lo liquidado). Un indicador con valor en riesgo muestra el chip atención. El indicador Habilitados para entrega se retiró: los trámites listos se ven en Entregas a FLIT 2 (en Operaciones), y la entrega la hace FLIT 2 con un lote. En la segunda fila están las alertas operativas: Más de 5 días en borrador, Más de 2 días sin aprobar (ANS), SOAT solicitado sin gestión e Impuesto solicitado sin gestión. El chip Requiere atención marca las que tienen trámites. Pulse una tarjeta para abrir Gestión Trámites filtrado por esa alerta. Tablero con los indicadores arriba y las cuatro alertas operativas debajo, dos de ellas con el chip Requiere atención Más abajo, revise SOAT por estado e Impuestos por estado (Pendiente, Solicitado, Con novedad, Pagado), con el total de cada bloque. Cada bloque aparece solo si su rol puede ver esa cola; si no, el tablero lo omite y los indicadores que se parten por módulo cuentan solo el que usted ve. Bloques SOAT por estado e Impuestos por estado con el recuento de Pendiente, Solicitado, Con novedad y Pagado y el total de cada uno"
      },
      {
        "ancla": "estados",
        "titulo": "Estados",
        "texto": "Cargando: el encabezado Tablero se ve; los indicadores aún no. Error: mensaje en rojo sobre una tarjeta. Vacío: no hay un mensaje de «sin datos»; los recuentos aparecen en cero cuando no hay alertas. Lleno: tres indicadores, cuatro alertas operativas y los dos recuentos por estado."
      },
      {
        "ancla": "que-no-hace",
        "titulo": "Qué no hace",
        "texto": "No sincroniza trámites: FLITO los trae de FLIT y FLIT 2 solo, y el estado de esa lectura se ve en Gestión Trámites, tarjeta Sincronización. No es el listado para despachar: use Gestión Trámites. No es la cola SOAT ni Impuestos: sus bloques por estado solo cuentan. No Factura ni hace emisión electrónica. No es el Tablero ejecutivo PESV."
      }
    ]
  },
  {
    "clave": "dashboard",
    "permiso": "dashboard",
    "etiqueta": "Tablero de control",
    "resumen": "Panel operativo de inicio con los indicadores, las alertas y los atajos de los módulos que usted puede abrir.",
    "version": "1.3",
    "fecha": "2026-11-25",
    "palabrasClave": [
      "tablero de control",
      "panel operativo",
      "pantalla de inicio",
      "indicadores",
      "documentos por vencer",
      "atajos"
    ],
    "consultas": [
      "qué muestra el panel operativo",
      "qué veo al iniciar sesión",
      "por qué mi inicio no muestra indicadores",
      "dónde veo los documentos por vencer"
    ],
    "secciones": [
      {
        "ancla": "que-es",
        "titulo": "Qué es",
        "texto": "El Tablero de control es la pantalla de inicio de quien no tiene el Tablero FLITO. Arriba, un banner lo saluda con su nombre y la fecha, bajo el título Panel operativo, y a su lado van las cuatro cifras principales. Reúne los indicadores de vehículos, SOAT, documentos de flota por vencer y errores de RNDC, las alertas que piden atención y atajos a Mantenimiento, RNDC y PESV. Cada bloque aparece solo si usted puede abrir la pantalla a la que lleva. Es de solo lectura: cada tarjeta lo lleva a la pantalla donde se actúa."
      },
      {
        "ancla": "para-quien",
        "titulo": "Para quién",
        "texto": "Quien tenga el ítem Tablero de control en Roles y permisos. De partida lo tienen todos los roles del sistema salvo Cliente. Lo que se ve dentro depende de los demás permisos: sin Vehículos, SOAT, Flota, RNDC, Mantenimiento ni PESV, el panel queda sin indicadores."
      },
      {
        "ancla": "como-se-entra",
        "titulo": "Cómo se entra",
        "texto": "Es lo primero que ve al iniciar sesión. Para volver a él, abra la opción Gerencial del menú y pulse Tablero, el primer ítem. Si su usuario también tiene el Tablero FLITO, al entrar a FLITO verá ese tablero en lugar del Panel operativo. Para saber cómo se usa, consulte la ficha Tablero."
      },
      {
        "ancla": "pasos",
        "titulo": "Pasos",
        "texto": "Lea las cifras junto al saludo: Vehículos (en operación), SOAT vigentes (porcentaje verificado del total), Por vencer 60d (documentos de flota) y RNDC errores (manifiestos con error de envío). Debajo, el bloque Estado operativo reúne las tarjetas Flota y Salud SOAT, que resumen lo mismo y abren su pantalla al pulsarlas. Panel operativo demo con el saludo, sus cuatro indicadores y el bloque Estado operativo con las tarjetas Flota y Salud SOAT Pulse Por vencer 60d para abrir Flota en la pestaña de vencimientos. Los enlaces Ver vehículos, Tablero PESV, Rendimiento (RUM) y Métricas trámites abren esas pantallas. Revise Atención operativa: cada fila dice qué está pendiente (solicitudes SOAT pendientes de compra, documentos vencidos o por vencer en 60 días) y su botón Ir a SOAT o Ver vencimientos lo lleva a resolverlo. Debajo, los atajos Mantenimiento, RNDC, PESV y Tablero ejecutivo abren cada módulo. Atención operativa demo con una solicitud SOAT pendiente y documentos vencidos y por vencer, y la fila de atajos debajo Si un bloque dice «No pudimos cargar…», pulse Reintentar: repite solo esa consulta y los demás bloques siguen como están. Diagrama de qué ve al iniciar sesión: con el Tablero FLITO, ese tablero; con el Tablero de control, el Panel operativo; sin ninguno de los dos, la primera pantalla que su usuario puede abrir"
      },
      {
        "ancla": "estados",
        "titulo": "Estados",
        "texto": "Cargando: cada cifra muestra una barra gris mientras llega. Error: por bloque, «No pudimos cargar…» con Reintentar. Si le quitaron el permiso de un bloque mientras lo miraba, ese bloque desaparece en vez de mostrar el error. Vacío: «Tu tablero no tiene indicadores con tus permisos actuales», con la indicación de usar el buscador (Ctrl K) o el menú para ir a sus secciones. Lleno: el saludo con las cuatro cifras, el bloque Estado operativo con sus tarjetas, Atención operativa cuando hay pendientes y la fila de atajos."
      },
      {
        "ancla": "que-no-hace",
        "titulo": "Qué no hace",
        "texto": "No ejecuta ninguna acción: cada indicador y cada alerta lo lleva a su pantalla. No es el Tablero de FLITO (retenciones, estancamientos y diferencias de la operación). No muestra cifras de módulos que usted no puede abrir."
      }
    ]
  },
  {
    "clave": "torre_explorador",
    "permiso": "torre_explorador",
    "etiqueta": "Torre de Control",
    "resumen": "Las cifras de gerencia en un solo lugar, cada una con lo que significa, cómo se calcula y la lista de registros que la forman.",
    "version": "1.6",
    "fecha": "2026-11-25",
    "palabrasClave": [
      "torre de control",
      "resumen 360",
      "tablero gerencial",
      "indicadores",
      "cómo se calcula",
      "ver los registros",
      "borradores abandonados",
      "explorador de métricas",
      "umbrales y alertas",
      "inventario por estado",
      "soportes faltantes",
      "productos",
      "soat por vencer",
      "impuestos con novedad",
      "derechos sin soporte",
      "logística",
      "traslados abiertos",
      "actas devueltas",
      "facturación",
      "cobertura de bolsas",
      "conciliación de boletas",
      "equipo",
      "carga abierta por funcionario",
      "para hoy",
      "frentes por atender",
      "lo que cambió en el periodo"
    ],
    "consultas": [
      "qué significa una cifra de la torre de control",
      "cómo se calcula un indicador del tablero",
      "cómo veo los trámites que forman una cifra",
      "por qué no veo el enlace ver los registros",
      "cómo descargo en Excel la lista de una cifra",
      "por qué la cifra no cambia al elegir otro periodo",
      "dónde está represado el trabajo por estado",
      "qué trámites aprobados no tienen sus soportes",
      "qué soat vencen pronto",
      "en qué estado van los soat y los impuestos",
      "qué derechos de tránsito no tienen soporte",
      "qué traslados llevan demasiado tiempo abiertos",
      "por qué volvieron las actas sin entregarse",
      "qué facturas tienen error en siigo o la dian",
      "qué bolsas se están quedando sin saldo",
      "cómo está repartido el trabajo del equipo",
      "qué tengo que atender hoy",
      "qué cambió frente al periodo anterior"
    ],
    "secciones": [
      {
        "ancla": "que-es",
        "titulo": "Qué es",
        "texto": "La Torre de Control reúne las cifras con las que la gerencia sigue la operación: Resumen 360°, Comercial, Operativa, Productos, Logística, Financiera y el Explorador. Cada cifra le dice qué es en una frase, le explica ¿Cómo se calcula? y, con Ver los N, le abre la lista de los registros que la forman. La cifra y la lista salen de la misma regla, así que el número de la tarjeta y el total de la lista coinciden."
      },
      {
        "ancla": "para-quien",
        "titulo": "Para quién",
        "texto": "Gerencia general, gerencia comercial, gerencia financiera, el Administrador y el Auditor, cada uno con las páginas de la Torre que tenga asignadas: quien solo ve Comercial no ve las pestañas de las demás. Abrir las listas pide además el permiso de ver los registros de la Torre, y descargarlas en Excel, el de exportarlos. Sin esos permisos las cifras se siguen explicando, pero no aparecen los enlaces ni el botón."
      },
      {
        "ancla": "como-se-entra",
        "titulo": "Cómo se entra",
        "texto": "Opción Gerencial del menú, subgrupo Torre de Control, ítem Resumen 360° (o Comercial, Operativa, Productos, Logística, Financiera o Explorador). Dentro de la Torre, las pestañas de arriba llevan de una página a otra. Umbrales y alertas está en el mismo subgrupo, al final. La lista de registros de una cifra no es un ítem del menú: se abre desde la cifra."
      },
      {
        "ancla": "pasos",
        "titulo": "Pasos",
        "texto": "En el Resumen 360°, el primer bloque es Para hoy: los frentes que piden atención hoy, primero los Crítico y luego los de Atención, cada uno con su cifra, una frase y Ver los N para abrir la lista (o Revisar, que lleva al bloque de Comercial donde se ve la caída de clientes). Solo salen los frentes con algo pendiente y de los tableros que usted puede ver; si hay más de ocho, Ver los N frentes restantes muestra el resto. Si nada pasa su umbral, el bloque dice Para hoy: nada por atender. Es la foto de hoy, salvo el trabajo sin facturar, que mira el mes en curso. Debajo de las tarjetas de cada área, Lo que cambió en el periodo resume en pocas frases lo que subió o bajó frente al periodo anterior, con Ver en el área donde se ve esa cifra. Resumen 360°: el bloque Para hoy con los frentes por atender, su gravedad Crítico o Atención, la cifra, la frase y el enlace Ver los N o Revisar Elija arriba lo que quiere mirar: Compañía, el periodo con Desde y Hasta, un Mes o uno de los atajos (Hoy, Este mes, Mes anterior…), y Más filtros para organismo, departamento, tipo de trámite o estado. Lo que elija se mantiene al pasar de una página de la Torre a otra. Con Buscar placa abre la ficha de un vehículo sin salir de la página. Lea la tarjeta de la cifra: el número, la frase que lo explica y, si la cifra no depende del periodo, la marca Foto de hoy (cuenta lo que hay hoy, sin importar las fechas elegidas). Pulse ¿Cómo se calcula? para desplegar la regla dentro de la tarjeta; vuelva a pulsarlo, o pulse Esc, para cerrarla. Tablero Operativo con la cifra Borradores abandonados, su frase, la marca Foto de hoy, la regla de ¿Cómo se calcula? desplegada y el enlace Ver los 12 borradores Pulse Ver los N en la tarjeta (por ejemplo, Ver los 12 borradores) para abrir la lista. Las filas de los bloques también lo tienen: en Radar de estancamiento, en Clientes con caída de volumen, en Trabajo terminado sin facturar, en el comparativo de organismos y en los niveles 3 de 3 a 0 de 3 de la conciliación documental. Cuando la cifra es una lista que ya se ve más abajo, el enlace dice Ver cuáles ↓ y le lleva a ese bloque. En la lista, arriba verá el nombre de la cifra, su frase con el total y Cómo se calcula. Para acotarla use Placa (al menos 3 caracteres) y Estado; Quitar filtros los borra. Pulse el título de una columna para ordenar por ella (en el teléfono, use Ordenar por), cambie de página con las flechas y elija cuántos ver en Registros por página. Lista de Borradores abandonados con su frase y la regla, los filtros Placa y Estado, la tabla con placa, compañía, tipo de trámite, estado y días, y los botones Volver a Operativa y Descargar Excel Pulse Abrir trámite ↗ en una fila para ver la ficha de esa placa en el panel lateral, sin perder la lista. Pulse Descargar Excel para llevarse la lista con los mismos filtros y el mismo orden. El archivo trae una hoja con los registros y otra con la definición y los filtros aplicados. Pulse Volver a (por ejemplo, Volver a Operativa) para regresar a la página de la que vino. En Operativa, las pestañas Resumen, Inventario por estado, Soportes y Equipo cambian lo que ve debajo de los filtros. Inventario por estado es una foto de hoy: una fila por estado del trámite y una columna por los días que lleva en él (0–2 días, 3–7 días, 8–15 días, 16–30 días, Más de 30), con sus totales. Cada número abre la lista de esos trámites; una casilla con «—» no tiene trámites. El ▲ marca los que pasan el umbral de su estado, como explica la nota bajo la tabla. Con Organismo mira solo los de un organismo, sin cambiar los demás filtros; Todos vuelve a mostrarlos todos. Soportes cuenta los trámites aprobados del periodo, cuántos tienen soportes incompletos y, por cada soporte (SOAT, Impuesto, Derecho), cuántos no lo tienen, con Ver los N para abrir su lista. Desde esas listas, Volver a le regresa a la misma pestaña. Equipo solo la ven la gerencia general y el Administrador: muestra cómo está repartido el trabajo, con las Gestiones del periodo, la Carga abierta (lo que sigue abierto y movió por última vez cada funcionario) y los Pendientes fuera de ANS, y una tabla por funcionario en orden alfabético. No es un ranking: un número alto puede ser de quien tiene más carga asignada, y solo se muestra el nombre. Con Ordenar por cambia el orden. Cada número abre la lista de ese funcionario; «—» es cero. En Inventario por estado, Soportes y Equipo no hay Exportar a Excel: descargue la lista que abre cada número. Inventario por estado de Operativa: filas por estado, columnas por días en el estado, totales, el ▲ en las casillas que pasan el umbral y el selector Organismo En Productos, las pestañas SOAT, Impuestos y Derechos muestran en qué va cada producto y qué está detenido. SOAT trae los SOAT sin soporte fuera de ANS, los que vencen pronto, los que no tienen la vigencia verificada en el RUNT y los pagados en el periodo, y debajo la tabla de SOAT por estado y la de solicitudes incompletas por motivo. Impuestos trae los sin soporte fuera de ANS, los que tienen diferencia entre lo liquidado y lo pagado, los que tienen la dirección por revisar (la dirección no se muestra) y los pagados, con la tabla por estado y la de los que tienen novedad, por motivo. Derechos trae los pagados en el periodo, los que no tienen soporte y los recibos que siguen sin asociar a un trámite. Cada cifra y cada fila de las tablas tiene Ver los N para abrir su lista; la fila Otros y las filas en 0 no lo tienen. Desde esas listas, Volver a Productos le regresa a la misma pestaña. Exportar a Excel descarga las tres pestañas. Productos, pestaña SOAT: las cuatro cifras con su frase, la tabla de SOAT por estado con Ver los N en cada fila y las solicitudes incompletas por motivo En Logística, la pestaña Traslados muestra los traslados abiertos hoy (con cuántos van por cada ruta) y los que llevan abiertos más días de los permitidos, y debajo la tabla de traslados por estado. Entregas muestra las actas pendientes de entrega, el porcentaje de entregas al primer intento (con Ver las N con reintento para abrir las que necesitaron otro viaje), las actas devueltas y los viajes adicionales, y la tabla de devueltas por motivo. Aquí no se muestran el mensajero, quien recibe ni la dirección de entrega. Volver a Logística le regresa a la misma pestaña. En Financiera, las pestañas Resumen, Facturación y Bolsas cambian lo que ve debajo de los filtros, y Exportar a Excel descarga la pestaña que está mirando. Facturación abre con lo facturado en el periodo (Ver las N abre esas facturas) y muestra el trabajo sin facturar, las facturas con error de Siigo, las rechazadas por la DIAN y la cola de facturación detenida (separada en reintento vencido e intentos agotados, cada parte con su Ver), y la tabla de lo que falta por facturar por compañía. Bolsas muestra las bolsas en crítico (y cuántas en atención o agotadas), las agotadas y los movimientos del periodo; la tabla Cobertura por bolsa dice para cuántos días alcanza el saldo de cada bolsa con su semáforo (Crítico, Atención o Al día) y Ver los N movimientos abre los movimientos de esa bolsa. Debajo, Conciliación de boletas cuenta las boletas de pago al organismo sin conciliar y con diferencia. Financiera, pestaña Bolsas: la tabla Cobertura por bolsa con saldo, consumo diario, días de cobertura, el semáforo con texto y el enlace Ver los N movimientos de cada bolsa En el Explorador, cuando agrupa una métrica (por compañía, por mes…), cada fila del resultado trae Ver los N registros, y en la tabla cruzada cada celda con número abre los registros de ese cruce. La lista dice Volver al Explorador. Resultado del Explorador agrupado por compañía con el enlace Ver los N registros en cada fila En Umbrales y alertas se cambian los límites que usan las cifras (por ejemplo, los días para que un borrador cuente como abandonado). Al cambiarlos, las frases y la regla de ¿Cómo se calcula? muestran el valor nuevo. La placa que escribe en el filtro de la lista no se guarda en la dirección de la página ni en el navegador: al recargar la lista, el filtro de placa se borra. El Excel de una lista admite hasta 50.000 filas. Si la lista es más grande, la página lo avisa y el botón queda deshabilitado: acote el periodo o los filtros para descargarla. En pantalla se pueden recorrer las primeras 10.000 filas; el total siempre cuenta todas."
      },
      {
        "ancla": "estados",
        "titulo": "Estados",
        "texto": "Cargando: el tablero muestra el contorno de sus tarjetas; la lista muestra su título y unas filas grises. Al cambiar de página o de filtro, la tabla anterior se atenúa mientras llega la nueva. Error: un mensaje con Reintentar. Si la consulta tarda demasiado, le pide acotar el periodo o agregar un filtro. Vacío: el tablero dice que no hay trámites en el periodo y ofrece Limpiar filtros. Inventario por estado dice que no hay trámites en curso hoy o, con un organismo elegido, que ese organismo no tiene y ofrece Ver todos los organismos; Soportes dice que no hay trámites aprobados en el periodo. En Productos, SOAT e Impuestos dicen que no hay nada en gestión ni pagado en el periodo y ofrecen Limpiar filtros; Derechos muestra sus tres cifras en 0, cada una con su frase. En Logística y en las pestañas Facturación y Bolsas de Financiera, cada pestaña dice qué le falta y ofrece Limpiar filtros; en Bolsas, aunque no haya bolsas activas, la conciliación de boletas se sigue mostrando. Una lista sin registros dice por qué con su propia frase (por ejemplo, que hoy ningún borrador pasa del umbral). Si está vacía por sus filtros, ofrece Quitar filtros. Una cifra en 0 no tiene Ver. Lleno: las tarjetas con su frase y los bloques de cada página; la lista con su tabla y su paginación. Lista no disponible: si abre un enlace viejo o modificado, la página dice que la lista no existe y ofrece Ir al Resumen 360°."
      },
      {
        "ancla": "que-no-hace",
        "titulo": "Qué no hace",
        "texto": "No cambia trámites: desde la Torre se mira y se descarga; la gestión se hace en cada módulo. No muestra la cartera: FLITO no registra el pago de las facturas emitidas en Siigo. No muestra nombre ni cédula de compradores o propietarios en las listas. No guarda la placa que filtra: ni en la dirección de la página, ni al recargar. Las cifras en pesos solo aparecen con el permiso de ver dinero; sin él se ven con «—» y la lista no trae la columna de valor. La cifra del tablero puede tardar hasta un minuto en reflejar un cambio reciente; la lista siempre trae el total del momento."
      }
    ]
  },
  {
    "clave": "clients",
    "permiso": "clients",
    "etiqueta": "Clientes y proveedores",
    "resumen": "Empresas, servicios que gestiona FLITO y datos comerciales.",
    "version": "3.17",
    "fecha": "2026-12-15",
    "palabrasClave": [
      "clientes",
      "proveedores",
      "empresas",
      "servicios",
      "autogestión",
      "torre de control",
      "excel de la torre",
      "enlace",
      "correos de la compañía",
      "envío de soportes",
      "activos",
      "inactivos",
      "cliente 360"
    ],
    "consultas": [
      "cómo creo un cliente",
      "dónde cambio los datos comerciales de una empresa",
      "qué es la autogestión",
      "qué significa marcar SOAT, Impuestos o Logística",
      "cómo elijo el proveedor de SOAT sin trámite de una compañía",
      "por qué el permiso de SOAT sin trámite no toma efecto",
      "cómo creo un proveedor",
      "cómo hago que un proveedor preste SOAT y logística",
      "por qué me pide todos los datos del proveedor",
      "qué significa datos por completar en un proveedor",
      "por qué no puedo quitar un servicio a un proveedor",
      "cómo asigno un proveedor de logística a una compañía",
      "para qué sirve el proveedor de logística si la compañía tiene la logística apagada",
      "por qué no puedo inactivar un proveedor",
      "cómo veo solo los clientes inactivos",
      "cómo desactivo un cliente",
      "cómo vuelvo a activar un cliente",
      "por qué dice que ya existe un cliente con ese NIT",
      "cómo elimino un cliente",
      "por qué no puedo eliminar un cliente",
      "cómo desactivo un proveedor",
      "cómo vuelvo a activar un proveedor",
      "cómo veo solo los proveedores inactivos",
      "cómo elimino un proveedor",
      "por qué no puedo eliminar un proveedor",
      "por qué dice que ya existe un proveedor con ese nombre o ese NIT",
      "qué hago si otro usuario cambió el proveedor mientras yo editaba",
      "cómo veo a qué concesión pertenece una compañía",
      "dónde veo los hijos de una compañía de concesión",
      "cómo activo la torre de control de un cliente",
      "cómo le envío al cliente el enlace de su torre de control",
      "qué pasa si regenero el enlace de la torre",
      "qué ve el cliente si inactivo su torre de control",
      "cómo descargo el Excel de la torre de control de un cliente",
      "dónde agrego los correos de una compañía para el envío de soportes",
      "cómo veo las alertas y la operación de un cliente",
      "dónde guardo las direcciones de entrega de una compañía",
      "cómo marco la dirección predeterminada de una compañía"
    ],
    "secciones": [
      {
        "ancla": "que-es",
        "titulo": "Qué es",
        "texto": "Ficha de las compañías (clientes FLITO) con los servicios que FLITO les gestiona y sus datos comerciales, y de los proveedores, empresas que prestan el servicio de SOAT, el de logística o ambos. La columna Facturación indica si la compañía está lista para una emisión electrónica posterior; no es Facturar en sentido FLITO (congelar la liquidación). Usted parametriza; no despacha."
      },
      {
        "ancla": "para-quien",
        "titulo": "Para quién",
        "texto": "Administrador (crea compañías, marca los servicios que gestiona FLITO y edita proveedores). Financiera (en gestión solo ve esta pantalla, además de finanzas). Auditor (consulta). El Proveedor y el Gestor de Impuestos no entran aquí."
      },
      {
        "ancla": "como-se-entra",
        "titulo": "Cómo se entra",
        "texto": "En la barra de navegación al pie de la pantalla, pulse Operaciones y, en el panel que se abre, el ítem Clientes y proveedores. En tableta o teléfono no hay barra al pie: pulse el botón de menú de la barra superior y abra la opción en el menú lateral. También puede pulsar Ctrl + K (Command + K en Mac) y escribir «clientes»."
      },
      {
        "ancla": "pasos",
        "titulo": "Pasos",
        "texto": "Elija la pestaña Clientes o Proveedores. En Clientes, la columna Estado dice si cada compañía está Activo o Inactivo. Encima de la tabla, el filtro Estado tiene tres opciones: Todos (la de entrada), Activos e Inactivos; al pulsar una, la tabla muestra solo esas compañías y debajo se lee Mostrando X de Y (las que ve de las que hay). Si cambia de pestaña y vuelve, el filtro regresa a Todos. En Clientes, pulse Nuevo cliente, complete Nombre o razón social (obligatorio) y, si los tiene, NIT / Cédula, Sucursal (por defecto 0), Teléfono y Email, y pulse Guardar (o Cancelar). No puede haber dos clientes vigentes con el mismo NIT y la misma sucursal. La columna Servicios muestra un chip por servicio: SOAT · FLITO gestiona, Impuestos · Autogestiona, Logística · Proveedor: (nombre), Logística · Sin proveedor o Logística · Autogestiona. Para cambiarlos, pulse Editar en la fila: en la pestaña Datos y servicios, la sección Servicios tiene una fila por servicio con el interruptor FLITO gestiona; apagado, la compañía lo hace por su cuenta (autogestión). Pulse Guardar cambios. Si cambió SOAT o Impuestos, el aviso al guardar le dice qué pasó con los trámites de este año: al apagarlo, cuántos pendientes sin gestión se retiraron y cuántos se conservaron y por qué; al encenderlo, que el arranque corre por partes y puede cerrar la ventana. Al volver a abrir Editar, bajo Servicios verá el avance del arranque en curso o el resultado del último. Pestaña Clientes con tres compañías demo, el filtro Estado, la columna Servicios con un chip por servicio y el chip de Facturación En Logística, con FLITO gestiona encendido, elija el Proveedor de logística: es obligatorio y Guardar cambios no se activa hasta elegirlo. Debajo, Destino al cerrar la OT dice a dónde lleva el mensajero lo que recogió de esta compañía cuando cierra la parada en el organismo: FLIT (el de partida) o Directo a la compañía, que permite pasarlo por FLIT diciendo por qué. Aplica a las OT que se cierren desde que guarda. Con FLITO gestiona apagado, la compañía se encarga de sus viajes y FLITO solo lleva los trámites que se agreguen a la cuenta desde Logística. El Proveedor de logística sigue a la vista y es opcional: es quien recoge los documentos de esos trámites, y sin él nadie puede recogerlos. Si la compañía no tiene, se lee Sin proveedor; si ya tiene, puede cambiarlo por otro, pero no quitarlo, y mientras esté asignado no se puede inactivar. Apagar el interruptor no borra el proveedor. Si cambia el proveedor por otro, al guardar pasan al nuevo todos los documentos sin entregar, de cualquier tipo, menos los que van en una recogida en curso o en un acta abierta: esos los termina el proveedor anterior, y lo que no alcance a recoger o a entregar pasa después al nuevo. Con FLITO gestiona apagado es igual, pero solo con los trámites agregados a la cuenta. Las compañías con logística encendida y sin proveedor llevan el chip Logística · Sin proveedor; encima de la tabla, un aviso dice N compañías con logística no tienen proveedor asignado y el filtro Sin proveedor (N) deja solo esas compañías (Ver compañías lo activa; con permiso de edición, el chip abre Editar de esa compañía). Si su usuario tiene la acción Elegir proveedor de SOAT sin trámite (se reparte desde Roles y permisos), la fila SOAT suma el selector Proveedor de SOAT sin trámite —un proveedor activo o Sin proveedor— y el chip de SOAT agrega Proveedor SOAT sin trámite: (nombre); sin esa acción no verá ni el selector ni esa parte del chip. Cada selector ofrece solo los proveedores activos que prestan ese servicio: uno de logística no sale en SOAT sin trámite, ni al revés, y asignarlo en un servicio no lo asigna en el otro. Si la compañía ya tenía uno que luego se desactivó, se conserva con (Inactivo) y puede guardar sin cambiarlo. Con Sin proveedor, los usuarios de la compañía no pueden solicitar SOAT sin trámite. Si ve Tiene usuarios con permiso de SOAT sin trámite, pero no tiene proveedor elegido: el permiso no toma efecto hasta elegirlo., elija un proveedor. Es independiente del interruptor SOAT. Cuadro Editar de una compañía con la sección Servicios, el selector Proveedor de SOAT sin trámite y la logística apagada con su proveedor opcional En el cuadro Editar también están las pestañas Datos fiscales (los datos de emisión electrónica) y Tarifas (Abrir tarifas lleva al configurador de valores de esa compañía; solo la ven quienes entran a esa pantalla). El chip de la columna Facturación (Lista, Por clasificar o Faltan con el número de datos que faltan) resume si la compañía puede emitirse después. Si la compañía pertenece a una concesión, en Editar, pestaña Datos y servicios, entre los datos y Servicios, aparece el bloque Concesión. En una compañía hija se lee Pertenece a la concesión de (compañía), con el Nombre en la concesión (con la forma Padre / Hijo) y el Padre con su NIT. En la compañía de la concesión se lee cuántos hijos vinculados como cliente tiene y la lista de cada uno, con su NIT. Una compañía que no es de una concesión no muestra el bloque. La relación la informa FLIT 2 y aquí solo se consulta: no se edita. Para sacar de operación a una compañía, o volver a ponerla, pulse el botón ⋮ al final de su fila (solo lo ve el Administrador, que tiene la acción Activar o desactivar clientes o Eliminar clientes). Si la compañía está Activo, el menú ofrece Desactivar; si está Inactivo, Activar. También puede abrirlo con el teclado (Intro, Espacio o las flechas) y cerrarlo con Esc. Desactivar abre el cuadro Desactivar «(compañía)», que primero revisa lo que la compañía tiene abierto y lo dice, por ejemplo Este cliente tiene 3 SOAT, 2 trámites en curso. (o No tiene procesos en curso.). Mientras esté inactivo no recibirá SOAT, impuestos ni trámites nuevos, y si tiene usuarios se cerrará su sesión. Pulse Desactivar para confirmar o Cancelar para dejarla como estaba. Al terminar verá Cliente desactivado. y la fila pasa a Inactivo. En una compañía Inactivo, Activar (desde el mismo ⋮) abre el cuadro Activar «(compañía)»: vuelve a recibir SOAT, impuestos y trámites, y se liberan los trámites que quedaron retenidos mientras estuvo inactiva. Pulse Activar; verá Cliente activado. y la fila pasa a Activo. Para quitar una compañía de FLITO, pulse ⋮ en su fila y elija Eliminar (al final del menú, separada por una línea; solo con la acción Eliminar clientes). Al abrir el menú, FLITO comprueba si se puede eliminar y, mientras tanto, bajo Eliminar se lee Comprobando…. Si no se puede, la opción aparece apagada y debajo dice por qué: Primero debe desactivarlo. (si sigue Activo), los procesos que tiene abiertos, o Su bolsa tiene saldo de $150.000; debe quedar en cero. (con el saldo real). Con el teclado, llegue a ella con las flechas y el motivo se lee igual. Si se puede, Eliminar abre el cuadro Eliminar «(compañía)»: Dejará de aparecer en FLITO. Su historial se conserva. No se puede deshacer. Pulse Eliminar para confirmar o Cancelar. Verá Cliente eliminado. y la compañía desaparece de la tabla con cualquier filtro. En Proveedores hay una sola lista, con una fila por empresa: Nombre, Servicios (una etiqueta por servicio, SOAT o Logística), NIT, Compañías asignadas (con dos servicios se lee, por ejemplo, 2 SOAT · 3 Logística: no se suman, porque una compañía puede tener al mismo proveedor en los dos), Umbral OCR, ANS pactado y Estado. Los filtros son Estado y Servicio; un proveedor con los dos servicios aparece tanto en SOAT como en Logística. Quien no presta SOAT muestra — en Umbral OCR y ANS pactado, y con el filtro Logística esas dos columnas no se muestran. Datos por completar, bajo el nombre, indica un proveedor antiguo al que le faltan datos: puede seguir operando igual. Cada fila tiene Ver detalle y, con permiso, Editar. El teléfono, el correo, la dirección y la persona de contacto solo se ven en esos dos cuadros, no en la lista. Pestaña Proveedores con los filtros Estado y Servicio, una etiqueta por servicio, el NIT, las compañías asignadas, el umbral y el ANS, y los botones Ver detalle y Editar Nuevo proveedor (con la acción de crear proveedores) abre un solo formulario. En Servicios que presta, marque SOAT, Logística o ambos. Los proveedores de FLITO son empresas: registre el nombre y el NIT de la empresa, no los de una persona natural. Son obligatorios Nombre de la empresa, NIT (solo números, con dígito de verificación opcional, por ejemplo 900123456-7), Teléfono, Correo, Dirección, Ciudad y Persona de contacto. Con SOAT marcado aparecen Estrategia, Umbral OCR (0–1) y ANS pactado (horas), que son opcionales; si desmarca SOAT desaparecen y no se guardan, aunque lo escrito sigue ahí si vuelve a marcarlo antes de cerrar. Pulse Crear proveedor; verá Proveedor creado. Todo proveedor nace Activo. Editar (con la acción de editar proveedores) abre el mismo formulario; pulse Guardar cambios y verá Cambios guardados. Si a un proveedor antiguo le faltan datos, el cuadro dice Faltan datos de esta empresa. Puede guardar otros cambios sin completarlos; si edita alguno de estos datos o agrega un servicio, se piden todos.: puede cambiar los datos de SOAT o quitar un servicio sin completarlos. Si cambia uno de los siete datos o marca un servicio nuevo, aparecen los asteriscos y se piden todos, incluido el NIT. Si quita un servicio que todavía se usa, verá bajo las casillas No puede quitar (servicio): (motivo y cantidad), por ejemplo No puede quitar SOAT: 1 regla de enrutamiento; la casilla vuelve a quedar marcada y no se guarda nada de lo que cambió: resuelva ese motivo y vuelva a intentarlo. El estado de un proveedor existente no se cambia aquí, sino con el ⋮ de la fila. El ANS de gestión es único para toda la operación. Para sacar de operación a un proveedor, o volver a ponerlo, pulse ⋮ al final de su fila (solo con la acción Activar o desactivar proveedores). Si está Activo, el menú ofrece Desactivar. Si presta Logística y está asignado a compañías en ese servicio, un cuadro lo impide: No se puede inactivar: está asignado a N compañías (hasta tres nombres y «y N más»). Asigne otro proveedor primero. (pulse Entendido; cuenta también las compañías con logística apagada que lo conservan). Lo mismo aplica a quien presta los dos servicios. En los demás casos, el cuadro Desactivar «(proveedor)» dice lo que tiene en curso, por ejemplo 2 compañías asignadas, 3 SOAT en curso. (o No tiene procesos en curso.). Mientras esté inactivo, sus usuarios no podrán ingresar a FLITO y no aparecerá entre los proveedores a elegir; si tiene usuarios, se cerrará su sesión. Pulse Desactivar; verá Proveedor desactivado. y la fila pasa a Inactivo. Si está Inactivo, Activar abre Activar «(proveedor)»; pulse Activar y verá Proveedor activado. Para quitar un proveedor de FLITO, pulse ⋮ en su fila y elija Eliminar (al final del menú, separada por una línea; solo con la acción Eliminar proveedores). Al abrir el menú, FLITO comprueba si se puede eliminar y, mientras tanto, bajo Eliminar se lee Comprobando…. Si no se puede, la opción aparece apagada y debajo dice por qué: Primero debe desactivarlo. (si sigue Activo), Tiene 4 SOAT en curso. (con el número real), Es el proveedor de SOAT sin trámite de 2 compañías (Alfa, Beta). (elija otro proveedor para ellas en el cuadro Editar de Clientes) o No se puede eliminar. SOAT: 1 regla de enrutamiento. (el servicio, el motivo y la cantidad). Si se puede, Eliminar abre el cuadro Eliminar «(proveedor)»: Dejará de aparecer en FLITO. Su historial se conserva. No se puede deshacer. Pulse Eliminar para confirmar o Cancelar. Verá Proveedor eliminado. y el proveedor desaparece de la tabla con cualquier filtro. Su nombre y su NIT quedan libres para un proveedor nuevo. Si algo cambió justo antes de confirmar, el mismo cuadro dice el motivo y no elimina. Para que una compañía vea sus trámites y cifras sin usuario ni contraseña, abra Editar y elija la pestaña Torre de control (solo la ve el Administrador, que tiene la acción Enlace de la torre de control del cliente). Si nunca se activó, se lee Al activarla se crea el enlace. Lo podrá copiar aquí y enviarlo al cliente.: encienda Torre activa o pulse Activar torre; verá Torre de control activada para (compañía). Ya puede copiar el enlace. El cambio se aplica al instante, sin Guardar. Bajo Enlace está la dirección: pulse Copiar enlace y envíela al cliente; Abrir la torre la abre en otra pestaña. Si apaga Torre activa, el enlace se conserva y quien lo abra verá que la torre está inactiva, sin cifras; al encenderla otra vez, el mismo enlace vuelve a servir. Si el enlace se compartió con quien no debía, pulse Regenerar enlace y confirme en ¿Regenerar el enlace?: el anterior deja de funcionar de inmediato y debe enviar el nuevo. En una compañía de concesión se lee Es cabeza de concesión: el enlace incluye sus N compañías. Debajo se ve cuándo se creó y, si aplica, cuándo se regeneró el enlace. Al final de la pestaña está Excel de la torre: el mismo libro que descarga el cliente, con todas las hojas y el detalle de trámites con placa, y puede descargarlo aunque la torre no esté activa o nunca se haya activado. Elija el periodo en Desde y Hasta o con un atajo (Este mes, Mes anterior, Últimos 6 meses, Últimos 12 meses, Este año); por defecto es el mes en curso y puede tener hasta 24 meses. Pulse Descargar Excel: mientras se arma se lee Preparando Excel… y, al terminar, Listo: se descargó el Excel con el periodo. El archivo lleva el nombre de la compañía y las fechas. Para indicar a qué correos de la compañía pueden salir sus soportes, abra Editar y elija la pestaña Envío de soportes (solo la ve quien tiene la acción Ver la configuración de envíos, que se reparte desde Roles y permisos). Bajo Correos para envío de soportes se leen los correos guardados, uno por renglón. Se usan cuando la configuración de envíos de la compañía (el enlace lleva a esa pantalla) los elige en Para o en CC. Con la acción Configurar el envío de soportes verá Agregar correos (si todavía no tiene) o Editar correos: en el campo Correos de la compañía escriba uno por línea o sepárelos por coma, y para quitar uno, bórrelo del campo. Pulse Guardar correos (o Cancelar para dejarlos como estaban) y verá Correos para envío de soportes de (compañía) guardados. Puede guardar hasta 10 correos; si deja el campo vacío y guarda, la compañía queda sin correos. Sin esa acción, la pestaña solo muestra los correos. Para ver cómo va una compañía (sus alertas de hoy, su operación del periodo y quién radica sus trámites), pulse ⋮ al final de su fila y elija Ver Cliente 360, la primera opción del menú. Solo aparece si su usuario entra a la pantalla Cliente 360. Se abre la ficha de esa compañía en Cliente 360, que es de solo lectura. Para guardar las direcciones a las que se entregan los documentos de una compañía, abra Editar y elija la pestaña Direcciones de entrega, la última (solo la ve quien tiene la función de ver las direcciones de entrega; agregar, editar y desactivar piden la de gestionarlas). Cada dirección muestra su Alias, la dirección y el municipio, las indicaciones y el contacto; la Predeterminada va primero. Pulse Agregar dirección, escriba el Alias, la Dirección y el Municipio y, si quiere, las Indicaciones, el Contacto y el Teléfono del contacto, y pulse Guardar dirección: verá Dirección «(alias)» agregada. La primera viene marcada como predeterminada. Editar cambia una dirección; el menú ⋮ trae Marcar como predeterminada y Desactivar. Esta pestaña guarda sola, dirección por dirección: no pasa por Guardar cambios. La predeterminada viene elegida al programar una entrega en Logística; una compañía guarda hasta 50 direcciones, y una dirección no se borra: se desactiva, y las entregas que ya salieron conservan la suya. Diagrama: en el cuadro se elige el proveedor de SOAT sin trámite; con Sin proveedor nadie de la compañía puede solicitar; con un proveedor activo, las solicitudes nuevas salen a él; si el proveedor está inactivo, quedan Gestionado por Operaciones"
      },
      {
        "ancla": "estados",
        "titulo": "Estados",
        "texto": "Cargando: Cargando compañías… mientras llega el listado de clientes; Cargando proveedores… en el listado de proveedores. Error: si el listado de compañías no llega, No pudimos cargar los clientes. (o No pudimos cargar los proveedores.) con Reintentar sobre la tarjeta; además, aviso al fallar el guardado (el listado no se cae si falla el informe de facturación). NIT repetido: si al guardar un cliente nuevo, o los datos fiscales de uno existente, ya hay otro cliente vigente con ese NIT y esa sucursal, bajo el campo del NIT se lee Ya existe un cliente con el NIT (número) y sucursal (número)., el cursor queda en ese campo y el formulario conserva lo escrito. Corrija el NIT o cambie la sucursal y vuelva a guardar: el aviso se quita en cuanto cambia cualquiera de los dos. NIT o nombre de proveedor repetido: si otro proveedor vigente ya los tiene, bajo el campo se lee Ya existe un proveedor con ese NIT: (nombre) o Ya existe un proveedor con ese nombre: (nombre), el cursor queda en ese campo y el formulario conserva lo escrito. El aviso se quita en cuanto cambia el dato. Si el guardado falla por otra causa, el formulario sigue abierto y dice qué pasó (por ejemplo, No pudimos guardar el proveedor. Inténtelo de nuevo.). Sin servicio: con ninguna casilla marcada se lee Marque al menos un servicio y el proveedor no se guarda. Datos del proveedor que faltan: bajo cada campo vacío se lee Este dato es obligatorio. y, con un correo mal escrito, Escriba un correo válido, por ejemplo contacto@empresa.com. Otro usuario cambió el proveedor: si alguien guardó mientras usted editaba, el cuadro dice Otro usuario cambió este proveedor mientras usted editaba. Lo que escribió no se guardó. Al recargar verá los datos actuales y perderá lo que escribió. Lo escrito sigue visible para que pueda copiarlo y Guardar cambios queda apagado hasta pulsar Recargar datos. Al abrir Editar o Ver detalle de un proveedor se lee Cargando proveedor…; si no llega, No pudimos cargar el proveedor. con Reintentar. Si el guardado del cliente falla por otra causa, un aviso que puede cerrar dice No pudimos guardar el cliente. Intenta de nuevo. y el formulario sigue abierto. Concesión: al abrir Editar, el bloque no muestra nada mientras llega ni cuando la compañía no es de una concesión (no es un error). Si no llega, se lee No pudimos cargar la concesión de este cliente. Puede seguir editando. con Reintentar, y el resto del cuadro sigue funcionando. Si la compañía de la concesión aún no tiene hijos creados como cliente, se lee Todavía no tiene hijos creados como cliente.; si el padre de una compañía hija aún no es cliente, se lee Esta compañía es hija de (compañía) que aún no es cliente en FLITO. Créela con «Nuevo cliente» para ver el vínculo aquí. Arranque de SOAT o impuestos: en Editar, si no se puede consultar su avance, bajo Servicios se lee No se pudo consultar el avance del arranque. con Reintentar; si no hay ninguno en curso ni reciente, no aparece nada. Torre de control: mientras carga, la pestaña muestra filas en gris; si no llega, se lee No pudimos cargar la torre de control de este cliente. Intente de nuevo. con Reintentar. Si falla al encender o apagar Torre activa, el interruptor vuelve a como estaba y un aviso dice No pudimos cambiar el estado de la torre. Intente de nuevo. Si la compañía está Inactivo y la torre activa, se lee Este cliente está inactivo: quien abra el enlace verá la torre como inactiva. Si falla al regenerar, el cuadro sigue abierto con No pudimos regenerar el enlace. El enlace actual sigue funcionando. Intente de nuevo. En Excel de la torre, si el periodo no es válido (fechas incompletas, «Desde» después de «Hasta», una fecha futura o más de 24 meses) se explica debajo de las fechas y Descargar Excel queda deshabilitado. Si el Excel no se puede generar, un aviso lo dice sin perder el periodo elegido: por ejemplo, El Excel tardó demasiado. Acorte el periodo e intente de nuevo. o Ya descargó varios Excel seguidos. Espere unos minutos e intente de nuevo. Un periodo sin registros también se descarga: las hojas salen con sus encabezados y sin filas. Direcciones de entrega: mientras llegan se ve la silueta de la lista; si no llegan, No pudimos cargar las direcciones de entrega. Revise su conexión e inténtelo de nuevo. con Reintentar. Sin direcciones: (compañía) todavía no tiene direcciones de entrega. con Agregar dirección (sin la función de gestionarlas, solo se explica que al programar una entrega se propone la dirección de la ficha). Si el alias ya existe: Ya existe una dirección con el alias «…». Cambie el alias o edite la que ya está en la lista. Con 50 direcciones, Agregar dirección queda deshabilitado y un aviso dice que hay que desactivar una. Si otra persona ya la desactivó: Esa dirección ya no está. Recargamos la lista. Envío de soportes: mientras llegan, la pestaña dice Cargando los correos…; si no llegan, No se pudieron cargar los correos. con Reintentar. Sin correos se lee (compañía) todavía no tiene correos para el envío de soportes. Al guardar, si un correo está mal escrito, bajo el campo se lee «(correo)» no es un correo válido. y no se guarda nada; con más de 10, Máximo 10 correos de la compañía. Si el guardado falla por otra causa, el motivo aparece bajo el campo y lo escrito se conserva para volver a intentarlo. Vacío: No hay clientes. (si puede crearlos, añade Cree el primero con «Nuevo cliente».) / No hay proveedores. (si puede crearlos, añade Cree el primero con «Nuevo proveedor».) Vacío del filtro: si hay compañías (o proveedores) pero ninguno con el filtro elegido, No hay registros con este filtro. con Ver todos, que vuelve a Todos. No es un error. Lleno: tabla Empresa, Documento, Servicios (un chip por servicio), Facturación y Editar; una compañía inactiva lleva el chip Inactivo junto al nombre. Con el filtro Sin proveedor, si ya no queda ninguna: Todas las compañías con logística tienen proveedor. con Ver todas. En el cuadro Desactivar, mientras revisa los procesos se lee Revisando procesos en curso… y Desactivar no se puede pulsar; si la revisión falla, No pudimos revisar los procesos en curso de este cliente. (o de este proveedor.) con Reintentar. Al confirmar Desactivar o Activar: si otro administrador ya cambió el estado, verá Otro administrador ya cambió su estado. (en un proveedor, Otro usuario cambió este proveedor. Recargamos la lista.) y la fila se actualiza con el estado real; si se perdió la conexión, el cuadro dice No pudimos conectar con FLITO. Revise su conexión e inténtelo de nuevo. y el botón pasa a Reintentar (la fila no cambia); si su usuario no tiene permiso, No tiene permiso para esta acción. Al Eliminar: si la comprobación del menú falla, bajo Eliminar se lee No pudimos comprobar si se puede eliminar. Elíjala para reintentar.; al confirmar, si otro administrador ya cambió el estado, verá Otro administrador ya cambió su estado.; si se perdió la conexión, el cuadro lo dice y el botón pasa a Reintentar; sin permiso, No tiene permiso para esta acción. En ninguno de esos casos la fila cambia. La columna dice Sin proveedor cuando la compañía no tiene proveedor elegido: sus usuarios no ven Solicitar SOAT. No es un error; si la compañía lo necesita, elija un proveedor. En el cuadro Editar, cada selector de proveedor (SOAT sin trámite y logística) tiene sus propios estados: Cargando proveedores…, No se pudieron cargar los proveedores. con Volver a cargar, y No hay proveedores de SOAT activos. Cree uno en la pestaña Proveedores. Mientras la lista no esté lista, el selector queda deshabilitado; en logística, No pudimos cargar los proveedores de logística. con Volver a cargar. Si al guardar algo falla, el cuadro sigue abierto y le dice qué pasó. Si el proveedor elegido se desactivó mientras tanto (Ese proveedor ya no está activo. Elija otro o «Sin proveedor».), la asignación no cambia, el selector vuelve al que tenía y la lista se actualiza."
      },
      {
        "ancla": "que-no-hace",
        "titulo": "Qué no hace",
        "texto": "No crea ni cambia concesiones: la relación entre compañía y compañías hijas viene de FLIT 2 y solo se ve en el cuadro Editar. Tampoco cambia el SOAT, los impuestos ni la logística de ninguna compañía de la concesión: cada una se sigue gestionando por separado. La pestaña Envío de soportes no envía correos ni decide cuándo salen: solo guarda los correos de la compañía. Qué soportes se envían, a quién y a qué horas se define en Configuración de envíos. No despacha trámites, SOAT ni impuestos: solo parametriza la compañía y el proveedor. No fija ni cambia tarifas: eso vive en Finanzas, Tarifas, a donde lleva la pestaña Tarifas del cuadro Editar. No Factura la liquidación de un trámite. Lista habla de emisión electrónica, no de Facturar. El filtro Estado no activa ni desactiva compañías ni proveedores: solo muestra u oculta filas. Eso se hace con el ⋮ de la fila. Desactivar no elimina: saca a la compañía de operación y puede volver a activarse. Eliminar sí la quita de FLITO (conserva su historial) y no se puede deshacer; exige que esté Inactivo, sin procesos abiertos y con la bolsa en cero. Con un proveedor pasa igual: Eliminar exige que esté Inactivo y sin nada que lo use en ninguno de sus servicios, como compañías asignadas, SOAT en curso, reglas de enrutamiento o actas. No registra personas naturales como proveedores ni muestra el historial de cambios de un proveedor. No es el catálogo de NIT vigilados de Comparendos (puede coincidir el NIT, pero es otro listado). Un Gestor de Impuestos o un Proveedor no administran compañías desde aquí. SOAT sin trámite solo dice a qué proveedor salen las solicitudes: no crea la solicitud ni compra el SOAT. Eso lo hace el usuario Cliente desde la cola SOAT. Cambiar el proveedor no reasigna nada de lo ya radicado: solo afecta a las solicitudes nuevas. Las que ya están en la cola conservan el proveedor que tienen. La pestaña Torre de control no muestra las cifras de la compañía en pantalla: da el enlace y el Excel de la torre. Las cifras en pantalla las ve quien abre el enlace. No da por sí solo el permiso de solicitar: ese se reparte en Roles y permisos. Hacen falta los dos, el proveedor y el permiso."
      }
    ]
  },
  {
    "clave": "flito_tramites",
    "permiso": "flito_tramites",
    "etiqueta": "Gestión Trámites",
    "resumen": "Cómo despachar SOAT e impuestos y entregar los trámites listos a FLIT 2 desde Entregas a FLIT 2.",
    "version": "4.6",
    "fecha": "2026-12-29",
    "palabrasClave": [
      "trámites",
      "despachar",
      "SOAT",
      "impuestos",
      "entregas",
      "lote FLIT 2",
      "prenda",
      "Entregas a FLIT 2",
      "listos para entregar",
      "exportar a Excel"
    ],
    "consultas": [
      "cómo despacho un trámite",
      "dónde entrego los trámites",
      "cómo genero un lote para FLIT 2",
      "dónde veo los trámites listos para entregar",
      "cómo anulo un lote",
      "por qué no veo un trámite",
      "cómo veo si un trámite tiene prenda",
      "cómo reenvío los soportes de un trámite por correo",
      "cómo descargo los trámites en Excel"
    ],
    "secciones": [
      {
        "ancla": "que-es",
        "titulo": "Qué es",
        "texto": "Centro de despacho de los trámites de FLIT: usted consulta el estado de los trámites que FLITO trae solo de FLIT 1 y FLIT 2, y solicita SOAT e impuestos. SOAT e impuestos se solicitan solo con el trámite en Asignado (y con compañía y secretaría emparejadas). Si un trámite Asignado, Entregado o Aprobado se quedó sin el comprobante, Operaciones, con la función de registrar soportes manualmente, puede registrarlo a mano desde el detalle: queda Pagado y no se solicita al gestor. La entrega la hace FLIT 2: los trámites de FLIT 2 en Asignado que ya están listos se reúnen en Entregas a FLIT 2, donde usted arma un lote y lo pega en FLIT 2. Un trámite Anulado o Rechazado no admite estas gestiones."
      },
      {
        "ancla": "para-quien",
        "titulo": "Para quién",
        "texto": "Administrador (opera, configura la lectura y despacha). Auditor (solo lectura). El Proveedor y el Gestor de Impuestos no entran aquí: cada uno trabaja en su propia cola."
      },
      {
        "ancla": "como-se-entra",
        "titulo": "Cómo se entra",
        "texto": "En la barra de navegación al pie de la pantalla, pulse Operaciones y, en el panel que se abre, el ítem Gestión Trámites. En tableta o teléfono no hay barra al pie: pulse el botón de menú de la barra superior y abra la opción en el menú lateral. También puede pulsar Ctrl + K (Command + K en Mac) y escribir «trámites». También se entra desde el Tablero, al pulsar una alerta operativa (el listado llega con el filtro ya aplicado). Entregas a FLIT 2 tiene su propio ítem en Operaciones, justo debajo de Gestión Trámites; también se abre al pulsar el chip Listo para entregar de una fila."
      },
      {
        "ancla": "pasos",
        "titulo": "Pasos",
        "texto": "Bajo el título está la tarjeta Sincronización (los usuarios con enlace de compañía no la ven: sincronizar es una tarea interna). Aparece contraída cada vez que entra a la página y, en su cabecera, le resume cómo está cada fuente (por ejemplo, «FLIT 1: Encendida · FLIT 2: Apagada»). Si FLIT 2 necesita su atención —el acceso fue rechazado, la lectura está bloqueada, lleva más tiempo del esperado sin leer o FLIT 2 está enviando avisos con firma no válida—, junto a FLIT 2 verá Requiere atención con un ícono de advertencia. Pulse la cabecera (o use Enter o Espacio con el teclado) para desplegarla o volver a contraerla. Desplegada, tiene un grupo para FLIT 1 y otro para FLIT 2. En el grupo FLIT 1, FLITO lee FLIT 1 solo, sin que usted haga nada. Ya no hay un botón para sincronizar a mano. Junto a Última lectura verá la hora de la última lectura que salió bien. Cada noche, a las 02:00, FLITO relee un periodo más largo para recoger cambios de trámites más antiguos. Si FLIT 1 necesita su atención —falló la última lectura—, junto a FLIT 1 verá Requiere atención. En el grupo FLIT 2, los trámites llegan en tiempo real: FLIT 2 avisa a FLITO cada vez que un trámite se crea, cambia o se elimina (los borradores no entran), y FLITO lo trae en segundos. Además, FLITO hace una lectura de respaldo automática para recoger lo que haya quedado sin aviso. Junto a Conexión verá Conectado o Sin conexión (también Sin configurar o Apagada cuando aplique) y, junto a Última actualización, la hora más reciente en que llegó información de FLIT 2, por aviso o por lectura. Si dice Aún sin datos, todavía no ha llegado nada en este ambiente. El detector RUNT y la verificación de vigencia SOAT ya no están aquí: se configuran en Administración › Procesos automáticos. Tarjeta Sincronización desplegada con los grupos FLIT 1 y FLIT 2, sus interruptores Encendida, la última lectura y los botones Parámetros de lectura y Acceso a FLIT 2 Interruptores de sincronización (solo quien tiene el permiso para configurar la sincronización; hoy, el Administrador): cada grupo tiene un interruptor Encendida / Apagada y, debajo, quién lo cambió y cuándo. FLIT 1 apagada: FLITO deja de leer FLIT 1 en este ambiente y el grupo lo dice. Al encenderla, la siguiente lectura recupera lo que faltó desde la última lectura buena. FLIT 2 apagada: FLITO deja de leer trámites nuevos de FLIT 2. Si había una lectura en curso, termina la página actual y se detiene. Al encenderla, la lectura sigue donde quedó. Mientras una fuente está apagada no entra nada de ella; lo que ya entró no cambia. Apagar pide confirmación; encender, no. El cambio se guarda para todos los usuarios del ambiente y verá Guardando… hasta que el servidor lo confirme. Lectura automática apagada en el servidor: si quien administra el ambiente apagó la lectura de FLIT 2 en el servidor, el grupo lo avisa y el interruptor no tiene efecto hasta que la enciendan allí, aunque usted lo vea Encendida. Parámetros de lectura (mismo permiso): en el grupo FLIT 1, pulse el botón Parámetros de lectura; se abre una ventana a la derecha donde ajusta Frecuencia (minutos) (cada cuánto lee), Ventana (días) (cuántos días hacia atrás revisa cada lectura), Ventana nocturna (días) (cuántos días relee cada noche; no puede ser menor que la ventana) y Fecha de arranque (FLITO no lee trámites anteriores a esa fecha). Debajo de cada campo verá su rango. Pulse Guardar parámetros: la ventana se cierra, verá un mensaje de confirmación y FLITO los usa desde la próxima lectura, sin reiniciar nada. Si un valor está fuera de rango, el campo le dice el motivo y no se guarda. Si el guardado falla, la ventana sigue abierta con lo que escribió y le ofrece Reintentar. Para salir sin guardar, cierre la ventana con la X o con Esc; los cambios no guardados se descartan. El botón solo aparece si su perfil puede configurar la sincronización. Sin ese permiso, usted no ve los interruptores ni puede cambiar los parámetros, pero cada grupo le dice en texto si la fuente está encendida o apagada; pídale a un administrador si hay que cambiarla. Buscar y filtrar. Bajo Sincronización está la fila de Filtros: el botón Filtros (con un número que dice cuántos filtros tiene puestos), el buscador (por placa, VIN, id o propietario) las Vistas rápidas y, al final de esa misma fila, Columnas y Orden (Más recientes primero o Más antiguos primero); en una pantalla angosta, Columnas y Orden bajan a la línea siguiente. Recién llegados sin gestionar deja los Asignados con SOAT e impuesto aún pendientes, los más antiguos primero. Pulse la vista otra vez para quitarla. Los trámites listos para entregar ya no se reúnen aquí: están en Entregas a FLIT 2. Cambiar el Orden recarga la tabla, como un filtro, y la selección se conserva (ver abajo); Columnas solo muestra u oculta columnas. Pulse Filtros para desplegar los filtros, en este orden: Creado, Aprobado, Estado, SOAT, Impuestos, Fuente, Autogestión, Empresa gestora, Concesión (solo las compañías madre, con Sin concesión (independientes)), Tránsito, Ciudad, Asignado (la fecha en que el trámite entró a Asignado en FLIT 2), Antigüedad en Asignado (Hasta 2 días, De 3 a 7 días, De 8 a 15 días o Más de 15 días), Prenda (Todos, Sí, No) y Lote (Sin lote abierto, En lote abierto o un lote concreto, por ejemplo LT-0007) (con enlace de compañía no verá Empresa gestora; Concesión solo aparece si hay concesiones que ofrecer). En la columna Concesión, la compañía que es la cabeza de la concesión muestra —; solo sus compañías hijas muestran el nombre de la concesión. Filtrar por una concesión sigue trayendo la cabeza y sus hijas. Cada uno se abre con un clic: las fechas con un calendario, Fuente (Todas, FLIT 1, FLIT 2) y Autogestión (Todas, Autogestionadas, No autogestionadas) con una sola opción, y el resto con casillas. Se aplican en el momento, sin botón «Aplicar». Un filtro puesto se ve con borde azul y, abajo, en Aplicados, como un chip (por ejemplo SOAT: Pendiente) que se quita con su ✕; la alerta que llega del Tablero también aparece ahí. Limpiar filtros los quita todos. Las cabeceras de la tabla ya no tienen filtros. No necesita recargar la página: si mientras trabaja llegan trámites nuevos de FLIT 1 o FLIT 2 que cumplen sus filtros, o cambia alguno de los que está viendo, aparece un aviso como Hay 3 trámites nuevos o Hay trámites actualizados. La tabla no se mueve hasta que usted pulse Ver; al hacerlo se actualiza con los mismos filtros, orden y página, y conserva los trámites que tenía marcados. Sobre la tabla no queda nada fijo mientras no marque trámites. Debajo de la tabla, junto a la paginación, verá cuántos trámites hay: ‹ Anterior · 1.284 trámites · Página 1 de 26 · Siguiente › (con una sola página, solo el conteo). En cada fila: el id del trámite (un enlace que abre el detalle), su tipo y su estado; en Vehículo, la placa (blanca si es de servicio público; amarillo más naranja si es una moto) y, debajo, la marca y la línea con el tipo (por ejemplo Mazda 3 · Automóvil), el VIN y el servicio en texto (Particular o Servicio público); si el trámite aún no tiene placa, verá una placa vacía, gris y sin número, con el VIN debajo; en SOAT e Impuestos, el estado y, como mucho, una cosa más (Solicitar, el motivo de una novedad, cuántos días lleva sin gestión o el valor pagado); si el impuesto no se solicita, en Impuestos verá en lugar de Pendiente uno de estos chips, con el motivo debajo y sin Solicitar: No aplica (moto de 125 cc o menos —junto al chip, el cilindraje, por ejemplo 110 cc— o vehículo de servicio público), Verificar (moto sin un cilindraje válido en FLIT: corríjalo en FLIT y la siguiente sincronización lo habilita) o Sin factura (el trámite aún no tiene factura de venta en FLIT; se habilita cuando FLIT la tenga); si el organismo de tránsito del trámite autogestiona los impuestos y el trámite no tiene impuesto, en Impuestos verá Impuestos autogestionado en lugar de Sin registro (si ya tenía un impuesto, se sigue viendo su estado); y en Soportes, Ver soportes y, si FLIT tiene la factura de venta del trámite, Factura de venta, que abre al momento un visor a pantalla completa y trae la factura desde FLIT en ese instante (con permiso para descargar soportes, el visor tiene Descargar; si no la ve en el teléfono, use Abrir en otra pestaña); aparece aunque el trámite no tenga impuesto (por ejemplo, una moto de 125 cc o menos o un vehículo de servicio público). La columna Propietario muestra el nombre (el documento va al detalle); las columnas opcionales Gestor y Correo del gestor se activan desde Columnas. Fila de Filtros desplegada con el buscador, Vistas rápidas, Columnas y Orden en la misma fila, los diez filtros en dos filas, los aplicados con Limpiar filtros, y debajo la tabla de trámites Columnas: en la fila de Filtros, pulse Columnas para elegir qué columnas ve la tabla. En Columnas visibles marque o desmarque las que necesite; las marcadas como (fija) no se pueden ocultar. Si hay columnas ocultas, el botón lo dice, por ejemplo Columnas (3 ocultas). Lo que cambie sin guardar solo dura mientras siga en esta página: el panel se lo recuerda con Cambios sin guardar: solo duran mientras siga en esta página. Para conservarlo, pulse Guardar como nueva vista, escriba el Nombre de la vista y pulse Guardar; si ya está en una vista suya, Guardar cambios la actualiza. El selector del panel agrupa Mis vistas y Vistas para todos. Con Usar como predeterminada, la vista elegida es la que se abre cada vez que entra; Eliminar vista la borra después de confirmar con Sí, eliminar. Restablecer vuelve a la vista del sistema. El Administrador, además, puede marcar Vista para todos al guardar (la ven todos los usuarios) y elegir con Predeterminada para todos la vista que se abre a quien no ha elegido la suya. Cada usuario puede guardar hasta 20 vistas propias y una vista admite hasta 30 columnas. Cierre el panel con Esc o pulsando fuera de él. Panel Columnas con el selector Vista en la vista del sistema y la lista Columnas visibles, con Trámite fija y las demás marcadas Detalle del trámite: en la fila, pulse el id del trámite para abrirlo en una ventana; si pulsa su estado, la ventana se abre directamente en Historial, sin salir de la tabla. La ventana es más ancha que alta. Arriba verá el trámite, su fuente (FLIT 1 o FLIT 2), su estado y su posición en la tabla (por ejemplo, «3 de 120»); ‹ Anterior y Siguiente › pasan al trámite vecino de la tabla, también entre páginas, y la X (o Esc) vuelve a la tabla. A la izquierda, Estado de la gestión resume Lote FLIT 2 (en qué lote abierto está, Listo para entregar o por qué no entra), Semáforo, SOAT, Impuestos y Logística, y debajo el índice lleva a cada sección: Vehículo, Resumen, Propietario y gestora, Soportes, Envíos, Costos y facturación e Historial. Vehículo es la primera: muestra la placa (blanca si el vehículo es de servicio público; amarillo más naranja si es una moto), la marca, el tipo, el servicio y el VIN. Debajo, Ficha técnica trae los datos que manda FLIT: Clase, Carrocería, Cilindraje (con su decimal, por ejemplo 124,6 cc), Capacidad (pasajeros), Año modelo, Número de motor y Número de serie; el que FLIT no mandó dice Sin dato. Si FLIT 2 marca el trámite con prenda, verá Referencia y A favor de (el acreedor); si no hay prenda, esas líneas no aparecen. Si FLIT 2 marca el trámite con prenda, en esta ficha verá Referencia y A favor de (el acreedor); si no hay prenda, esas líneas no aparecen. En un teléfono la ventana ocupa toda la pantalla, se lee de arriba abajo y el índice queda fijo arriba. En Soportes, si FLIT tiene la factura de venta del trámite, arriba está la fila Factura de venta de FLIT con Ver factura, que la abre en el visor a pantalla completa (la trae de FLIT solo cuando usted la pide); el número de Soportes la cuenta. Debajo verá los documentos cargados, cada uno con su origen y su fecha; Ver los documentos los abre en el visor de soportes para revisarlos. Con permiso para descargar soportes, cada documento —y la fila de la factura— tiene su botón Descargar, que baja solo ese archivo con su nombre (mientras baja dice Descargando…); si falla, el motivo aparece debajo de ese documento con Reintentar o Actualizar soportes. Con permiso para descargar soportes, en Descargar en un ZIP marque los documentos que quiera (o Seleccionar todos; los que el trámite no tiene aparecen como (pendiente) y no se pueden marcar) y pulse Descargar seleccionados (.zip): obtiene un archivo llamado con el id del trámite, por ejemplo 12345-DOCS.zip. Mientras se prepara verá Preparando el archivo…. Las acciones del trámite (Solicitar SOAT, Solicitar Impuestos, Solicitar ambos) también están en el encabezado del bloque Vehículo, con las mismas reglas que en la tabla; Solicitar Impuestos y Solicitar ambos solo aparecen si el trámite tiene un impuesto Pendiente que se puede solicitar: si el impuesto está en No aplica, Verificar o Sin factura, ya se solicitó o se pagó, el trámite no tiene impuesto o el impuesto lo autogestiona la compañía o el organismo de tránsito, no aparecen (Solicitar SOAT sigue) e Impuestos, en Estado de la gestión, le dice por qué (Autogestionado cuando lo autogestiona la compañía o el organismo); si una falla, el motivo aparece al pie de ese bloque. Con la función de registrar soportes manualmente, el mismo encabezado trae Registrar SOAT manualmente y Registrar impuesto manualmente cuando el trámite está vigente, en Asignado, Entregado o Aprobado, con compañía y secretaría emparejadas, y el SOAT o el impuesto no existe todavía o está Pendiente y no lo autogestiona la compañía o el organismo. Se abre una ventana: elija el comprobante (PDF, JPEG o PNG; en el SOAT, si el PDF tiene contraseña, FLITO la pide) y pulse Registrar SOAT o Registrar impuesto. Es una carga de contingencia: queda pagado y no se solicita al gestor, y descuenta de la bolsa de la compañía como un pago normal. Al terminar, un aviso cerrable lo confirma y la tabla se actualiza. Si algo falla, la ventana lo explica en una frase, por ejemplo El comprobante parece ser de otro vehículo., Este comprobante ya se cargó antes., Este trámite ya tiene su SOAT en gestión o pagado… o, si FLITO no pudo leer el archivo, No pudimos leer el comprobante en este momento y no se guardó nada. Un trámite que FLIT anuló o revocó se sigue pudiendo consultar, pero muestra el chip Anulado o Revocado y, primero, un aviso que explica que ya no tiene acciones; si era revocado, en Costos y facturación sus cobros se ven como histórico, marcados Revocado. Ventana de detalle del trámite FLIT-DEMO-101 con su fuente y estado, los botones Anterior, Siguiente y Cerrar, el índice de secciones a la izquierda, el bloque Vehículo con su Ficha técnica y el Resumen del trámite Envíos del trámite (con la acción Ver el registro de envíos, que se reparte desde Roles y permisos): en el detalle, la sección Envíos, después de Soportes, dice a qué compañía pertenece el trámite, el estado de su envío de soportes (En prueba, Activa o Pausada), qué soportes se envían y a quién (Para y, si hay, CC). Bajo Destinatarios actuales verá a quién saldría hoy el correo. Mientras la configuración está En prueba, lleva el chip Solo usuario de prueba: el correo sale solo al usuario de prueba, con «[PRUEBA]» en el asunto, y no a la compañía. Debajo, la tabla lista cada envío con Fecha, Resultado (Enviado, A prueba, Falló u Omitido, con el motivo cuando no salió, y Soporte reemplazado si se envió porque cambió un soporte), Origen (Automático, Manual, Prueba o Reenvío), Destinatarios y Por (quién lo pidió, o FLITO si fue automático). Con la acción Reenviar soportes por correo, el encabezado de la sección trae Reenviar: abre el cuadro Reenviar soportes, que dice qué soportes vigentes se envían otra vez y a qué destinatarios actuales. Pulse Reenviar (o Cancelar) y verá Reenvío de (placa) en cola. El correo sale en los próximos minutos. Reenviar solo aparece si el trámite tiene todos sus soportes, la configuración no está pausada y no hay ya un envío en cola; si le faltan soportes se lee Para reenviar, el trámite necesita todos sus soportes. y, con un envío esperando, Ya hay un envío en cola para este trámite. Reemplazar o eliminar un soporte (Operaciones, con la función de cambiar soportes, que se reparte desde Roles y permisos). Abra el visor con Ver soportes en la fila o con Ver los documentos en la sección Soportes del detalle. A la izquierda, 1 · Documentos vigentes lista los documentos del trámite; un documento que vino de otro trámite dice debajo Llegó del trámite FL-… con su id. Elija el documento y pulse Reemplazar o Eliminar, debajo de él. Los que aquí solo se consultan no tienen esos botones y le dicen por qué (por ejemplo, La factura electrónica la emite Siigo; aquí solo se consulta.). Se abre, ahí mismo, un panel de confirmación que siempre le dice, antes del botón, qué va a pasar: que el documento deja de ser soporte y queda como evidencia y, según el caso, que queda vigente otro documento del mismo tipo (y nada más cambia), que el SOAT o el impuesto vuelve a «Solicitado», que el impuesto pierde la liquidación (deja de estar marcado como liquidado y pierde el valor liquidado) o, si el pago salió de una bolsa, Se devuelven $X a la bolsa. con el valor. Si el documento es un comprobante que ya se envió a FLIT, verá el aviso Este comprobante ya se envió a FLIT. Eliminarlo aquí no lo retira de FLIT y no tiene reversa. y Sí, confirmar el cambio queda deshabilitado hasta que marque la casilla Entiendo que eliminarlo aquí no lo retira de FLIT y que no tiene reversa. Reemplazar y Eliminar están disponibles en cualquier estado del trámite (Aprobado, Entregado, Anulado, Revocado, Rechazado…); el chip de arriba del visor dice el estado real. Los dos paneles traen el campo Motivo (opcional) (al eliminar, solo cuando eliminar cambia el estado del SOAT o del impuesto); la ayuda del campo le recuerda No escribas datos personales. Si el trámite está Aprobado o Entregado, el campo dice Motivo (obligatorio), con la ayuda Este trámite ya está aprobado o entregado: indica por qué cambias el soporte. No escribas datos personales., y Sí, confirmar el cambio queda deshabilitado mientras no escriba un motivo (hasta 500 caracteres). Si el trámite pasó a Aprobado o Entregado mientras usted tenía el panel abierto, el panel le dice en línea Indica el motivo del cambio: el trámite ya está aprobado o entregado., no se cambia nada y el cursor va al campo. Para reemplazar, elija el Archivo nuevo (PDF, JPG o PNG de máximo 15 MB) y pulse Sí, confirmar el cambio: FLITO lo valida igual que en la carga normal mientras verá Verificando el archivo…; si el comprobante va a FLIT, el panel le dice El nuevo comprobante se enviará a FLIT. Si la factura del SOAT es un PDF con contraseña, el panel muestra Este PDF está protegido con contraseña. y el campo Contraseña: escríbala y confirme de nuevo (si no es la correcta, La contraseña no abre este PDF.). Si el archivo no corresponde a la placa o ya estaba cargado, el panel se lo dice, quita el archivo elegido y le confirma que El documento vigente no cambió. Cancelar o Esc cierran el panel sin cambiar nada. Al terminar, un aviso breve le confirma el cambio, por ejemplo Reemplazaste «…»; el anterior quedó como evidencia. o Eliminaste «…»; quedó como evidencia. Debajo, 2 · Evidencia del documento anterior lista cada documento reemplazado o eliminado con la Acción, el Documento anterior, el que Quedó vigente, Quién y Cuándo. Pulse Ver anterior para abrirlo en el visor: arriba queda fija la línea Estás viendo un documento anterior (…). No es soporte vigente. y Volver a los vigentes lo regresa a la lista. Al reemplazar una liquidación, un pago o un recibo de caja de impuesto, el valor se actualiza al del documento nuevo y el aviso breve lo dice (…; el valor quedó en $X.). Un pago cuyo valor no coincide con el de la liquidación, o cuyo valor no se pudo leer, no se acepta: el panel le muestra el motivo con los dos valores y El documento vigente no cambió. Una liquidación de otro valor sí se acepta, pero aparece un aviso en el visor que le pide reemplazar también el pago por uno del valor liquidado; se quita al pulsar Actualizar. Marque los trámites que necesite: la casilla ya no se limita a los Asignados, así que también puede marcar los ya entregados para llevarse sus soportes. Un trámite que FLIT anuló o revocó muestra el chip Anulado o Revocado, su casilla está deshabilitada (al pasar el puntero le dice por qué), no tiene Solicitar, Crear empresa ni Desbloquear, y en SOAT e Impuestos dice Descartado (un revocado conserva su Pagado como histórico); se puede consultar igual. La casilla de la cabecera marca solo los trámites vigentes de la página. Si ve Empresa no existe, pulse Crear empresa: los trámites Asignados de esa empresa quedan con su SOAT y su impuesto pendientes —los que FLITO le gestiona— y puede solicitarlos enseguida, sin esperar a que FLIT los vuelva a enviar. Si ve Secretaría sin emparejar, empareje antes de despachar. Al marcar, aparece sobre la tabla la barra de selección, que dice cuántos lleva seleccionados (por ejemplo 4 seleccionados) y queda fija arriba mientras baja por la tabla; Limpiar selección la vacía y la barra desaparece. La selección se conserva al cambiar de página, buscar o filtrar: si hay marcados fuera de lo que ve, la barra lo dice (por ejemplo 2 seleccionados · 1 en otras páginas) y un aviso recuerda que las acciones también los incluyen. Se pueden marcar como máximo 300 a la vez (si no caben, el aviso lo dice); la casilla de la cabecera marca o desmarca solo la página visible. La selección se vacía al terminar una solicitud con éxito, con Limpiar selección o al salir de la página. Pulse Solicitar SOAT, Solicitar Impuestos o Solicitar ambos. Cada acción aplica solo a las filas que la admiten, siempre con empresa y secretaría emparejadas, y los botones se lo dicen: Solicitar … cuenta solo los Asignados: un Entregado o Aprobado se puede marcar (por ejemplo, para descargar sus soportes) pero no se solicita. Los lotes para FLIT 2 ya no se generan desde esta barra: se generan en Entregas a FLIT 2 (ver Entregar trámites, abajo). Solicitar Impuestos no cuenta las filas en No aplica, Verificar o Sin factura: se pueden marcar, pero no suman (por ejemplo, Solicitar Impuestos (1 de 3)); si todas las marcadas están así, el botón no aparece. Por ejemplo, con cuatro marcados de los que tres admiten soportes, verá Solicitar SOAT (3 de 4). Si FLIT anuló o revocó un trámite justo antes de su clic, verá un aviso que lo dice y la tabla se actualiza sola; el resultado de un lote le dice cuántos no se enviaron por ese motivo, y cuántos no se solicitaron porque su trámite ya no está en Asignado (con la pista de registrar el comprobante a mano desde el detalle). El resultado de Solicitar Impuestos (y de Solicitar ambos) también le dice cuántos no se solicitaron porque no aplican (moto de 125 cc o menos o servicio público), están por verificar o no tienen factura de venta. Barra de selección con cuatro trámites marcados y los botones Solicitar SOAT, Solicitar Impuestos y Solicitar ambos con la cuenta 3 de 4, y Descargar soportes con 4 Con trámites marcados, pulse Descargar soportes (N). Se abre Documentos del ZIP, donde elige Factura de venta, Liquidación (el documento del organismo sin sello de pago), Pagado (el recibo con el sello PAGADO), Comprobante del SOAT o los que necesite, y obtiene un solo archivo ZIP con todo lo elegido. Cada trámite llega como un solo PDF con sus documentos en este orden: factura de venta, liquidación, pagado y comprobante del SOAT; si eligió Pagado y un trámite solo tiene la liquidación, FLITO no la pone en su lugar; el archivo se llama con la placa (por ejemplo, ABC123.pdf). Si un documento viene protegido y no se puede unir, va aparte, tal cual, como ABC123-2.pdf. Si un documento está dañado y no se puede leer, queda fuera y el aviso final le dice cuántos. Mientras se prepara verá Preparando el archivo…; con muchos trámites puede tardar unos minutos. Antes este botón traía solo las facturas de venta. Si ninguno de los trámites marcados tiene el documento que eligió, no se descarga un ZIP vacío: verá un aviso. En una fila, Crear empresa, el historial o Soportes abren el detalle de esa compañía o de ese trámite. Ventana Documentos del ZIP con Factura de venta, Liquidación, Pagado y Comprobante del SOAT marcados y los botones Cancelar y Descargar Acceso a FLIT 2 (solo administradores): el botón del grupo FLIT 2 abre un panel con el usuario de servicio con el que FLITO entra a FLIT 2, quién lo guardó y desde cuándo. La contraseña no se muestra nunca. Si aún no hay acceso, el panel lo dice. Con permiso de guardar, escriba el usuario y la contraseña que entregó FLIT 2 y pulse Guardar acceso: los campos se vacían al guardar. Con un acceso ya guardado, Probar conexión comprueba si FLIT 2 lo acepta y deja el resultado en un aviso dentro del panel (conectado, sin permiso de datos personales, rechazado, bloqueado un rato, o FLIT 2 que no responde); el botón no aparece hasta que haya un acceso guardado. Sin ese permiso, solo verá el estado. Exportar los trámites a Excel. En la cabecera de la pantalla, pulse Exportar trámites a Excel. El archivo trae los trámites que coinciden con sus filtros, de todas las páginas; sin filtros, todos los que usted puede ver, incluidos anulados, abortados y revocados. Lleva los datos del trámite y del vehículo, compradores, gestor y prenda. No incluye SOAT, impuestos, soportes ni valores. El botón solo aparece si su rol tiene el permiso Exportar trámites a Excel (al inicio, solo Administrador). El archivo admite hasta 10.000 trámites: si hay más, acote los filtros. Contiene datos personales y cada descarga queda registrada."
      },
      {
        "ancla": "entregar-tramites",
        "titulo": "Entregar trámites",
        "texto": "FLITO ya no marca los trámites como entregados: lo hace FLIT 2. En Entregas a FLIT 2 usted ve los trámites listos, arma un lote y lo pega en FLIT 2, que es quien pasa cada trámite de Asignado a Entregado. FLITO lee FLIT 2 y le muestra cuánto se aplicó. Abra Entregas a FLIT 2 (en Operaciones, debajo de Gestión Trámites, o con el chip Listo para entregar de una fila). Listos para entregar (N) muestra solo los trámites que hoy entran a un lote, los más antiguos primero: vienen de FLIT 2, están en Asignado (en FLITO y en FLIT 2), no están en otro lote abierto y tienen al menos un concepto de FLITO (SOAT o impuestos) con todo lo que FLITO gestiona a la compañía ya solicitado o pagado: si FLITO gestiona el SOAT y los impuestos, deben estar ambos; si gestiona solo uno, basta ese. No hace falta esperar al pago. Resuelto en FLITO dice cómo está cada concepto (Solicitado, Pagado, Autogestión o No aplica). Un impuesto en No aplica y un concepto en Autogestión cuentan como cumplidos; uno Pendiente o Con novedad, Verificar y Sin factura lo frenan hasta que se solicite o se corrija. En Gestión Trámites, el detalle del trámite dice qué falta (SOAT sin solicitar o Impuesto sin solicitar). Acote la lista con Empresa gestora, Concesión, Tránsito y Antigüedad en Asignado; Limpiar los quita. Columnas añade Concesión, Tránsito o Asignado desde. Sin marcar nada, pulse Generar lote con los N listos: el lote lleva todos los que coinciden con los filtros, en todas las páginas. Para elegir, marque los trámites y pulse Generar lote con los k marcados (con uno, Generar lote con el marcado); mientras haya marcas, la barra queda fija arriba y Quitar selección la vacía. Cambiar de página o de filtro quita las marcas. Se abre la confirmación: dice cuántos entran (por ejemplo, 9 de los 12 trámites marcados entran al lote) y, debajo, cuántos quedan fuera por cada motivo (por ejemplo, Ya está en otro lote abierto, si otro lote se lo llevó mientras usted elegía). Pulse Generar lote para crearlo, o Cancelar. Se abre la página del lote, Lote LT-NNNN listo para FLIT 2, con Trámites, Compañías y Vence (por ejemplo, En 7 días). Pulse Copiar para FLIT 2: el aviso breve le dice cuántas líneas copió. El texto lleva solo el ID de FLIT 2 y el radicado, sin cédulas, nombres ni placas. Volver a Entregas a FLIT 2 lo regresa al módulo. En FLIT 2, abra Trámites › Cambio masivo a entregado y pegue el texto. Si el lote mezcla varias compañías, la página se lo avisa: debe pegarlo un SuperAdmin de FLIT 2. Un lote de una sola compañía lo puede pegar un usuario de esa compañía con el permiso de cambio masivo. Vuelva a la página del lote cuando quiera ver el avance. En Lotes enviados, debajo de los listos en Entregas a FLIT 2, Avance dice cuántos ya están en Entregado (por ejemplo, 33 de 37) y Estado dice Generado, Parcial · N pendientes, Aplicado, Expirado · N sin aplicar o Anulado. Pendientes de LT-NNNN lista los que FLIT 2 aún no reporta en Entregado; el motivo lo ve quien aplicó el lote en FLIT 2. Los listos, los lotes enviados y los pendientes tienen Columnas, como la bandeja. Los trámites que FLIT 2 no pueda pasar (por ejemplo, con firmas pendientes) se quedan pendientes. A los 7 días el lote vence y esos trámites quedan libres para otro lote. Para liberar antes los pendientes, en la página de un lote abierto pulse Anular lote y confirme con Sí, anular LT-NNNN. Solo lo ve quien puede generar lotes. Un lote cerrado (Anulado, Expirado o Aplicado) ya no muestra el texto ni Copiar para FLIT 2: en su lugar, un aviso le dice que no se pega en FLIT 2 (por ejemplo, Este lote está anulado: no se pega en FLIT 2. Sus trámites pendientes quedaron libres para otro lote. o FLIT 2 ya aplicó este lote: no hay nada que pegar.). Precaución: anular un lote en FLITO no lo detiene en FLIT 2: si ya lo pegó allá, FLIT 2 lo sigue aplicando. Nota: la antigua acción Entregar y la pantalla Compuerta de entrega se retiraron, junto con el indicador Habilitados para entrega del Tablero. Gestión Trámites ya no genera lotes: la vista rápida Listos para entregar, Generar lote con el filtro y Lotes enviados pasaron a Entregas a FLIT 2. Diagrama: el trámite llega de FLIT o FLIT 2; si no está Asignado, crear la empresa o emparejar la secretaría; asignado, solicitar SOAT e impuestos; solicitados o pagados, queda Listo para entregar, entra a un lote y FLIT 2 lo pasa a Entregado al pegar el lote"
      },
      {
        "ancla": "estados",
        "titulo": "Estados",
        "texto": "Cargando: la primera vez verá la fila de Filtros y unas barras grises en lugar de la tabla; al filtrar o cambiar de página, la tabla anterior se queda y, junto a la paginación, el conteo dice Actualizando…. Error: si falla el listado, sobre la tabla aparece No pudimos cargar los trámites. con Reintentar (si ya había datos, la tabla sigue debajo). Si falla una acción de la tabla, un aviso emergente le dice qué no se pudo hacer; se cierra con su ✕. La Factura de venta ya no avisa en un mensaje emergente: el visor se abre enseguida y dice Trayendo la factura desde FLIT… mientras llega; si FLIT no la tiene, Este trámite no tiene factura de venta en FLIT… o FLIT ya no tiene disponible esta factura…, sin Reintentar; si falló la descarga, No pudimos traer la factura desde FLIT. Puede ser algo pasajero: vuelve a intentarlo. con Reintentar. Si no se puede consultar el estado de la lectura de FLIT 1, el grupo FLIT 1 lo dice y ofrece Reintentar; si fallan los parámetros, lo dice la ventana Parámetros de lectura, también con Reintentar. Si no se pueden consultar los interruptores, la cabecera de Sincronización dice «estado no disponible» y, al desplegarla, la tarjeta lo explica con Reintentar; el resto de la zona sigue funcionando. Mientras se consulta, la cabecera dice «Cargando…». Aviso de FLIT 1: si falló la última lectura, aparece un aviso dentro del grupo FLIT 1 con la causa y qué hacer; se quita solo cuando vuelve una lectura buena. Si la lectura terminó pero algunos trámites no se pudieron aplicar, el aviso le pide revisarlos en la Bitácora: se reintentan en la siguiente lectura y en la nocturna. Aviso de FLIT 2: si FLIT 2 rechaza o bloquea el acceso, envía avisos con firma no válida, no responde o lleva más tiempo del esperado sin enviar información, Conexión dice Sin conexión y dentro del grupo FLIT 2 aparece el motivo (acceso rechazado, acceso bloqueado por un tiempo, sin información más tiempo del esperado, avisos con firma no válida o falló la última lectura) y qué hacer. FLITO vuelve a intentarlo solo; el aviso se quita cuando vuelve a llegar información. Si FLIT 2 envía varios avisos seguidos con firma no válida, FLITO no los tiene en cuenta y el aviso le pide avisar a quien administra el ambiente para revisar la clave compartida de los avisos; la lectura automática sigue funcionando aparte. Si algunos trámites llegaron sin los datos del comprador, el aviso lo dice: su SOAT e impuestos quedan en espera hasta que FLIT 2 habilite el permiso de datos personales. Si FLIT 2 aún no tiene acceso, verá FLIT 2 sin configurar. Si FLIT 2 rechazó el acceso, revíselo en Acceso a FLIT 2. Con FLIT 2 apagada (por el interruptor o en el servidor) no hay alerta de atraso: el grupo dice que la lectura automática está apagada y por qué. Columnas: mientras se consultan sus vistas, el panel Columnas dice Cargando vistas…. Si no se pueden cargar, sobre la tabla aparece el aviso No pudimos cargar sus vistas de columnas. La tabla se muestra con la vista del sistema. con Reintentar, y el panel lo repite. Si aún no tiene vistas propias, el panel le dice Aún no tiene vistas guardadas. Marque las columnas que quiere ver y use «Guardar como nueva vista». Detalle del trámite: mientras llega, la ventana muestra que está cargando el detalle; si falla, ofrece Reintentar. Soportes e Historial cargan por su cuenta: si uno falla, solo esa sección muestra el error (en Soportes, No se pudieron cargar los soportes de este trámite. Vuelve a intentarlo.) con Reintentar los soportes o Reintentar el historial, y el resto de la ventana sigue disponible; la fila de la factura de venta sigue a mano aunque falle la lista. Si el trámite no tiene documentos, Soportes dice Este trámite todavía no tiene documentos. Aparecerán aquí cuando se cargue el SOAT, el impuesto o la factura de FLIT.; si no se pudo cargar la ficha técnica, Vehículo dice No se pudo cargar la ficha técnica del vehículo. Vuelve a intentarlo. con Reintentar, y si FLIT no mandó ninguno de sus datos, FLIT no trajo la ficha técnica de este vehículo…; sin cambios, Historial dice Sin cambios registrados todavía. Si el trámite ya no está disponible para usted, la ventana se lo dice y le pide cerrarla y actualizar la tabla. Envíos del trámite: mientras llega, la sección dice Cargando los envíos…; si falla, muestra el error con Reintentar los envíos y el resto de la ventana sigue disponible. Sin la acción para verlos: Tu usuario no tiene acceso al registro de envíos. Si la compañía no tiene envío configurado: La compañía de este trámite no tiene envío de soportes configurado. (con el enlace Configurar envíos de (compañía) si usted puede ver esa configuración). Si está pausada: La configuración de (compañía) está pausada: no se puede reenviar. Sin envíos todavía, la sección dice por qué: Este trámite tiene un envío en cola: sale en los próximos minutos y aparecerá aquí., Este trámite todavía no tiene envíos. Sale en el próximo envío automático de su compañía. o, si le faltan soportes, que sale solo en el próximo envío automático cuando los tenga, con los que faltan. En un envío antiguo, Destinatarios puede decir Los correos ya se borraron por la política de retención. Con muchos envíos se lee Se muestran los 100 envíos más recientes. En el cuadro Reenviar soportes, mientras sale dice Reenviando… y no se puede cerrar; si falla, el motivo aparece dentro del cuadro y puede volver a pulsar Reenviar. Soportes en modo gestión: el estado del trámite ya no esconde Reemplazar ni Eliminar; solo faltan en los documentos que aquí se consultan (con su explicación) y cuando el SOAT o el impuesto se descartó o el SOAT no está en ningún trámite. Si el trámite no tiene soportes vigentes, verá Este trámite no tiene soportes vigentes. Si se eliminó alguno, lo encuentras abajo, en la evidencia. La tarjeta 2 · Evidencia del documento anterior tiene sus propios estados: mientras carga, unas barras grises; si falla, No pudimos cargar la evidencia. Los documentos vigentes no se ven afectados. con Reintentar; sin cambios, Todavía no hay un documento anterior y Cuando se reemplace o se elimine un soporte, el anterior queda aquí.; con cambios, la tabla con Ver anterior. Si no se puede abrir un anterior: No pudimos abrir el documento anterior. Reintenta en un momento. Si un cambio falla, el motivo aparece dentro del panel y no en un aviso emergente, por ejemplo Este trámite ya no admite cambios en sus soportes. No se cambió nada. o Este documento ya lo cambió otra persona. No se aplicó tu cambio. Concesiones: si no cargan, aparece el aviso «No pudimos cargar las concesiones. Los demás filtros siguen disponibles.» con Reintentar; el filtro Concesión no se muestra hasta que cargue. Con Concesión puesta y sin filas: «Ninguna fila coincide con «Concesión: …»» con Limpiar filtros. Entregas a FLIT 2: mientras cargan los listos, unas barras grises y Generar lote deshabilitado. Si fallan, No pudimos cargar los trámites listos. con Reintentar. Sin listos: No hay trámites listos para entregar., con lo que hace falta para que un trámite quede listo e Ir a Gestión Trámites; con filtros: Ningún trámite listo coincide con el filtro. Quita algún filtro o usa «Limpiar». Sin lotes: Todavía no hay lotes. Genera el primero con los trámites listos de arriba. Vacío: Todavía no hay trámites. FLITO los trae solo de FLIT 1 y FLIT 2; aparecen aquí en cuanto lleguen. Si esperabas trámites, revisa el estado en Sincronización. Un usuario con enlace de compañía ve No hay trámites de su compañía en esta vista. Si hay filtros: Ningún trámite coincide con el filtro. Quita algún filtro de arriba o usa «Limpiar filtros». Si el único filtro puesto es Prenda: Ningún trámite con este filtro. Lleno: tabla con las columnas de la vista activa (por defecto: trámite, fechas, vehículo, propietario, empresa gestora, concesión, tránsito, SOAT, impuestos, logística, derechos de tránsito y soportes. Un trámite listo muestra Listo para entregar (lleva a Entregas a FLIT 2), y uno que ya está en un lote abierto, En LT-NNNN (lleva a la página del lote). Si llegan trámites nuevos o cambian los visibles, verá el aviso con Ver encima de la tabla (o del mensaje de vacío). La tabla va a todo el ancho, sin tarjeta."
      },
      {
        "ancla": "que-no-hace",
        "titulo": "Qué no hace",
        "texto": "No es la cola del Proveedor (SOAT) ni la del Gestor de Impuestos (Impuestos). No carga recibos de derechos de tránsito ni resuelve OCR: eso vive en Derechos y Revisiones OCR. Facturar un trámite (congelar la liquidación) y la emisión electrónica no se hacen aquí. No entrega licencias de tránsito: eso es Logística / Mi ruta. No cambia el estado de un trámite en FLIT 2: lo hace FLIT 2 cuando usted pega el lote. FLITO solo lee el resultado. Los usuarios con enlace de compañía no ven ni generan lotes (Entregas a FLIT 2 les dice Esta sección es de Operaciones: no está disponible para tu cuenta.); el Auditor los ve, pero no los genera ni los anula. La ventana de detalle no edita el trámite: sus datos vienen de FLIT 1 o FLIT 2. Sin permiso para ver soportes o historial, esas secciones se lo indican; sin permiso para descargar soportes, no verá Descargar en un ZIP ni ningún Descargar (ni en los documentos, ni en la fila de la factura, ni en su visor), pero sí Ver factura y Ver los documentos. La sección Envíos no cambia la configuración del envío ni los correos de la compañía: eso se hace en Configuración de envíos y en la pestaña Envío de soportes de Clientes y proveedores. Reenviar usa siempre los destinatarios actuales, no los del envío original. Una vista de columnas solo decide qué columnas ve; nunca le muestra una columna que su perfil no puede ver. Las vistas personales son suyas; las Vistas para todos solo las crea o cambia el Administrador. Reemplazar o eliminar un soporte no borra el archivo del almacenamiento: el anterior deja de ser soporte y se conserva como evidencia, que se puede consultar con Ver anterior. Solo Operaciones, con la función de cambiar soportes, ve Reemplazar y Eliminar. Sin ella, el visor le muestra los documentos, la evidencia y la marca Llegó del trámite FL-…, sin botones. El estado del trámite no impide cambiar sus soportes; solo exige un motivo cuando está Aprobado o Entregado. La factura electrónica, los documentos de conciliación, los de logística y la factura de venta aquí solo se consultan. El Auditor no descarga soportes en lote, aunque sí puede marcar trámites y usar todos los filtros. Si su rol está ligado a una compañía, la pantalla le muestra solo los trámites de esa compañía. Por eso no verá el filtro de compañía, ni Solicitar SOAT, Solicitar ambos o el Solicitar de la columna SOAT (escoger el proveedor del SOAT lo hace FLITO), ni + Trámite demo. Solicitar Impuestos y Descargar soportes siguen disponibles si su rol tiene esas funciones."
      }
    ]
  },
  {
    "clave": "flito_informes",
    "permiso": "flito_informes",
    "etiqueta": "Informes",
    "resumen": "Los informes en PDF que se preparan para cada cliente, con su modelo y su periodo.",
    "version": "1.3",
    "fecha": "2026-12-15",
    "palabrasClave": [
      "informe",
      "informe a cliente",
      "PDF del cliente",
      "hallazgos",
      "informe mensual",
      "enviar informe por correo",
      "programación de informes",
      "informe automático"
    ],
    "consultas": [
      "cómo genero el informe del mes de un cliente",
      "cómo reviso y confirmo un informe por revisar",
      "por qué el informe salió sin hallazgos",
      "cómo descargo el PDF de un informe",
      "cómo envío el informe al cliente por correo",
      "por qué el informe quedó en error de envío",
      "cómo programo el informe mensual de un cliente",
      "por qué una programación no está generando informes"
    ],
    "secciones": [
      {
        "ancla": "que-es",
        "titulo": "Qué es",
        "texto": "La pantalla donde Operaciones prepara el informe en PDF de un cliente para un periodo, revisa lo que dice, lo deja listo y se lo envía por correo. En la pestaña Programaciones se configura que FLITO prepare solo el informe de un cliente en cada corte (diario, mensual, trimestral, semestral o anual). Cada informe usa un modelo (qué secciones lleva y si hay que revisarlo) y guarda una copia de ese modelo: si el modelo cambia después, los informes ya generados no cambian."
      },
      {
        "ancla": "para-quien",
        "titulo": "Para quién",
        "texto": "Administrador (Operaciones). Quien solo tiene permiso de consulta ve la lista y el detalle, pero no genera, no edita los hallazgos ni confirma. Enviar el informe al cliente y la pestaña Programaciones exigen sus propios permisos: sin ellos no aparecen el botón Enviar al cliente ni la pestaña."
      },
      {
        "ancla": "como-se-entra",
        "titulo": "Cómo se entra",
        "texto": "En la barra de navegación, pulse Operaciones y, en el panel que se abre, el ítem Informes. También puede pulsar Ctrl + K (Command + K en Mac) y escribir «Informes». Desde la ficha de un cliente en Cliente 360, el botón Nuevo informe abre el formulario con ese cliente ya elegido."
      },
      {
        "ancla": "pasos",
        "titulo": "Pasos",
        "texto": "En la lista, use los filtros Cliente, Estado, Modelo y Periodo del informe para encontrar un informe. El periodo busca los informes cuyo periodo se cruza con las fechas que elija. Limpiar filtros los quita todos. Si hay informes por revisar, un aviso lo dice arriba de la lista; Ver solo esos deja solo esos. Para preparar uno nuevo, pulse Nuevo informe. Elija el Cliente, el Modelo de informe y el Periodo del informe (por defecto, el mes anterior; máximo 24 meses) y pulse Generar informe. Espere: FLITO calcula las cifras del periodo, la IA escribe los hallazgos y se arma el PDF. Puede tardar hasta un minuto; no cierre la página. Al terminar se abre el informe. En el informe, revise la Previa del PDF (así lo recibirá el cliente) y la tarjeta Hallazgos y recomendaciones. Si cambia el texto, pulse Guardar y actualizar el PDF: se crea una versión nueva del PDF. Descartar cambios vuelve al texto guardado. Si el informe está Por revisar, pulse Confirmar informe: queda Generado, listo para el cliente. Descargar PDF guarda el archivo; Abrir en otra pestaña lo muestra aparte. Para enviarlo, pulse Enviar al cliente en la tarjeta del estado. El panel llega con los destinatarios, el asunto y el mensaje propuestos (de la programación del cliente, del último envío o, si es el primero, con Para vacío). Revise Para y CC (opcional): escriba un correo y pulse Enter o coma; cada correo queda como una etiqueta que se quita con su ✕ (máximo 10 en cada uno). Ajuste Asunto y Mensaje y pulse Enviar al cliente. El PDF va adjunto, en la misma versión de la previa. La tarjeta pasa a Enviando: puede salir de la página, el envío sigue. Cuando sale, la tarjeta dice Enviado con a cuántos destinatarios y cuándo. Reenviar lo manda otra vez; si quedó en Error de envío, corrija los destinatarios y pulse Reintentar envío. Para programar, abra la pestaña Programaciones y pulse Nueva programación. Elija el Cliente, el Modelo (solo los que permiten programación), la Frecuencia, el Día (del 1 al 28) y la Hora; el recuadro de abajo dice cuándo sale el primer informe y qué periodo cubre. Escriba los destinatarios, el asunto y el mensaje que se propondrán al enviarlo (puede usar {cliente}, {periodo}, {desde} y {hasta}) y pulse Crear programación. En la lista de programaciones, toque una fila para editarla. El menú ⋮ de cada fila tiene Editar, Pausar / Reanudar y Eliminar. Una programación no envía nada sola: cada informe que prepara queda Por revisar y alguien tiene que confirmarlo y enviarlo con Enviar al cliente. El correo sale desde la dirección de FLITO, que no recibe respuestas. Es la misma del envío de soportes: un administrador la guarda en Envío de soportes › Configuración de envíos, en el campo Remitente. Si espera que el cliente le responda, dígale en el mensaje a dónde escribir. Si el cliente no tiene documento o nombre registrados, el formulario lo avisa al elegirlo: el informe los lleva en la portada. Complételos en Clientes y vuelva a generar. Si ya existe un informe del mismo cliente, modelo y periodo, el formulario lo avisa con Abrir el informe. Puede abrirlo o generar otro. Si deja los hallazgos vacíos, la sección no sale en el PDF. Puede confirmar el informe igual."
      },
      {
        "ancla": "estados",
        "titulo": "Estados",
        "texto": "Cargando: la tabla muestra filas grises mientras llegan los informes; en el informe, la previa y los hallazgos aparecen en gris. Error: «No pudimos cargar los informes. Intente de nuevo.» con Reintentar. Si solo falla el PDF, la tarjeta de la previa lo dice y los hallazgos siguen usables. Vacío: «Todavía no hay informes.»; con filtros, «Ningún informe coincide con estos filtros.» con Limpiar filtros. Lleno: la lista con el cliente, el modelo, el periodo, el estado y quién lo generó (o «Programado»). Los estados son Por revisar, Generado, Enviado y Error de envío. Enviando: el correo está en cola. Si un intento falla, FLITO lo reintenta solo (hasta 5 veces) y la tarjeta dice a qué hora. Mientras se envía no se pueden cambiar los hallazgos. Si tarda más de dos minutos, pulse Actualizar para ver cómo terminó. Error de envío: la tarjeta dice por qué no salió (por ejemplo, después de 5 intentos o porque el PDF es muy pesado) y ofrece Reintentar envío. Cambió después del envío: si edita los hallazgos de un informe ya enviado, vuelve a Generado con una versión nueva; el cliente se queda con la anterior hasta que le envíe la nueva. Falta el correo remitente: el panel avisa «Falta configurar el correo remitente» y no envía nada. Pídale a un administrador que lo guarde en Envío de soportes › Configuración de envíos, en el campo Remitente; mientras tanto puede descargar el PDF. Servidor de correo sin configurar: el panel avisa «El servidor de correo no está configurado» y no envía nada. Eso lo resuelve Tecnología; mientras tanto puede descargar el PDF. Programaciones: la lista muestra a cuántos destinatarios va (sin las direcciones), cuándo se genera, el próximo informe y el último resultado con qué hacer. Si alguna activa no está generando informes (sin modelo válido, cliente sin datos fiscales o que ya no existe), un aviso arriba lo cuenta. Vacía: «Todavía no hay programaciones.»; con el filtro de cliente, «Este cliente no tiene programaciones.» con Limpiar filtro; si falla, Reintentar. Programación repetida: un cliente no puede tener dos programaciones con el mismo modelo y la misma frecuencia, aunque una esté en pausa: edite la que ya existe. La IA no respondió: el informe se genera igual, sin hallazgos, y la tarjeta lo avisa para que usted los escriba si quiere. Otra persona guardó antes: si alguien cambió los hallazgos mientras usted editaba, el aviso dice quién y cuándo, y su texto no se pierde: aparece Cargar la versión actual para traer el de la otra persona. Otra persona ya lo confirmó: si alguien confirmó el informe antes que usted, el aviso dice quién y cuándo; pulse Recargar el informe para ver la versión vigente."
      },
      {
        "ancla": "que-no-hace",
        "titulo": "Qué no hace",
        "texto": "No envía nada sin que alguien lo confirme y pulse Enviar al cliente, ni siquiera los informes de una programación. No genera los cortes que ya pasaron: una programación nueva (o reanudada) empieza en el próximo corte. Para periodos anteriores use Nuevo informe. No recibe las respuestas del cliente: el correo de FLITO no tiene buzón de respuesta. No muestra datos por persona: el PDF nunca lleva nombres de gestores, cédulas ni placas. Las secciones Causales de rechazo e Identidad FLIT 2.0 salen con «Sin dato en FLITO»: hoy FLITO no tiene de dónde sacarlas. No borra informes."
      }
    ]
  },
  {
    "clave": "flito_informes_modelos",
    "permiso": "flito_informes_modelos",
    "etiqueta": "Modelos de informe",
    "resumen": "Qué secciones lleva cada informe a cliente, si hay que revisarlo antes de entregarlo y si se puede programar.",
    "version": "1.1",
    "fecha": "2026-12-11",
    "palabrasClave": [
      "modelo de informe",
      "secciones del informe",
      "indicadores clave",
      "requiere revisión"
    ],
    "consultas": [
      "cómo creo un modelo de informe",
      "qué secciones puede llevar un informe",
      "por qué no puedo quitar la portada",
      "qué pasa con los informes si elimino un modelo"
    ],
    "secciones": [
      {
        "ancla": "que-es",
        "titulo": "Qué es",
        "texto": "La pantalla donde se definen los modelos de los informes a clientes: qué secciones lleva el PDF, qué indicadores clave muestra, si el informe tiene que revisarse antes de entregarlo y si se podrá programar."
      },
      {
        "ancla": "para-quien",
        "titulo": "Para quién",
        "texto": "Administrador (Operaciones). Quien solo tiene permiso de consulta ve los modelos en lectura, con el botón Ver."
      },
      {
        "ancla": "como-se-entra",
        "titulo": "Cómo se entra",
        "texto": "En la barra de navegación, pulse Operaciones y, en el panel que se abre, el ítem Modelos de informe. También puede pulsar Ctrl + K (Command + K en Mac) y escribir «Modelos de informe»."
      },
      {
        "ancla": "pasos",
        "titulo": "Pasos",
        "texto": "Pulse Nuevo modelo, o la fila de un modelo para editarlo. Se abre un panel a la derecha. Escriba el Nombre. No puede repetir el de otro modelo. En Secciones del PDF, marque las que quiere. La Portada siempre sale. Las secciones salen en el orden de la lista. Si marca Indicadores clave, elija al menos un indicador en el grupo Indicadores clave. Encienda Requiere revisión si el informe debe quedar Por revisar hasta que alguien lo confirme. Encienda Permite programación si se podrá usar para informes automáticos. Pulse Crear modelo o Guardar cambios. Para eliminar un modelo, abra el menú de su fila y elija Eliminar. El aviso dice cuántas programaciones lo usan (esas quedan sin modelo hasta que les asigne otro); confirme con Eliminar modelo. Los cambios de un modelo aplican a los informes que se generen desde ahora. Los informes ya generados guardan una copia del modelo y no cambian. No se puede apagar Permite programación si alguna programación usa el modelo: primero cámbiela de modelo."
      },
      {
        "ancla": "estados",
        "titulo": "Estados",
        "texto": "Cargando: la tabla muestra filas grises. Error: «No pudimos cargar los modelos. Intente de nuevo.» con Reintentar. Vacío: «Todavía no hay modelos de informe.» Lleno: cada modelo con sus secciones, si requiere revisión, si permite programación y cuándo se actualizó."
      },
      {
        "ancla": "que-no-hace",
        "titulo": "Qué no hace",
        "texto": "No permite cambiar el orden de las secciones ni quitar la portada. No muestra datos por persona: ninguna sección lleva nombres de gestores. Eliminar un modelo no borra los informes que ya se generaron con él."
      }
    ]
  },
  {
    "clave": "flito_derechos",
    "permiso": "flito_derechos",
    "etiqueta": "Derechos",
    "resumen": "Lo que el organismo cobra por radicar.",
    "version": "1.12",
    "fecha": "2026-12-29",
    "palabrasClave": [
      "derechos",
      "organismo de tránsito",
      "radicar",
      "pago de derechos"
    ],
    "consultas": [
      "cuánto cobra el organismo por radicar",
      "cómo registro el pago de derechos"
    ],
    "secciones": [
      {
        "ancla": "que-es",
        "titulo": "Qué es",
        "texto": "Registro de los recibos de derecho de tránsito que emite el organismo; acepta también la «factura de venta» o cuenta de cobro de un organismo. El sistema lee placa, fecha y valor, y los asocia al trámite. El resultado de una carga no es un simple «ok»: cada archivo que usted sube cae en una canasta (Registrados, En revisión, Sin trámite asociado, Duplicados, Páginas omitidas, Fallidos)."
      },
      {
        "ancla": "para-quien",
        "titulo": "Para quién",
        "texto": "Administrador (carga, procesa OneDrive SITTI de Medellín y consulta). Auditor (consulta). Financiera no gestiona esta pantalla: los recibos los carga el Administrador."
      },
      {
        "ancla": "como-se-entra",
        "titulo": "Cómo se entra",
        "texto": "En la barra de navegación al pie de la pantalla, pulse Operaciones y, en el panel que se abre, el ítem Derechos. En tableta o teléfono no hay barra al pie: pulse el botón de menú de la barra superior y abra la opción en el menú lateral. También puede pulsar Ctrl + K (Command + K en Mac) y escribir «Derechos»."
      },
      {
        "ancla": "pasos",
        "titulo": "Pasos",
        "texto": "En Cargar recibos, elija uno o varios archivos: PDF, imagen, ZIP o un PDF con varios recibos. El Organismo (opcional) es el código del organismo (por ejemplo, 05001) y solo afina la lectura; el trámite se determina por la placa del recibo. Pulse Cargar; el botón dice cuántos archivos eligió, por ejemplo Cargar (1), y mientras lee dice Procesando…. Al terminar, un aviso le dice cuántos derechos quedaron registrados y aparece Resultado de la carga: cada archivo en su canasta —Registrados, En revisión, Sin trámite asociado, Duplicados, Páginas omitidas o Fallidos—, con el archivo, la placa, el trámite, el valor y el detalle. Cerrar oculta el panel cuando termine. Resultado de la carga de un recibo demo: canastas Registrados, En revisión y Duplicados, cada una con archivo, placa, trámite, valor y detalle Lo En revisión se resuelve en Revisiones OCR, no aquí. Allí llega una placa con varios trámites y también un recibo que no cruza con ningún trámite (por ejemplo, la placa se leyó mal): ya no se descarta, va a la cola con el motivo visible y la nota de si la placa de moto se corrigió o quedó dudosa. Las placas de moto tienen 3 letras, 2 dígitos y 1 letra; el sistema corrige la última letra solo cuando hay evidencia de que es moto (la clase del documento o el trámite conocido). En la pestaña Drive · Medellín están los consolidados de Medellín en OneDrive SITTI (carpetas mensuales), con quién los modificó, el tamaño y si ya se procesaron (la fecha, Nunca o Dado por visto). Para un solo día pulse Procesar, o Reprocesar si ya se había procesado; el resultado aparece en el mismo panel Resultado de la carga. Ver el registro muestra cada pasada, aunque el archivo ya no esté en OneDrive. Si la sesión de OneDrive caducó, verá el aviso La sesión de OneDrive SITTI caducó. y el botón Renovar acceso: complete el inicio de sesión (incluido el segundo factor si se lo pide) con la cuenta de contabilidad y pulse Listo, ya inicié sesión; el listado se actualiza solo. Si aparece La cuenta no tiene permiso sobre la carpeta de OneDrive SITTI., la sesión no caducó: la cuenta con la que se entró no puede ver la carpeta; pulse Renovar acceso e ingrese con una autorizada, o avise a operaciones. Si aparece Ya hay una renovación de acceso en curso, puede pulsar Descartar y abrir una nueva: si otra persona la está usando, se le cerrará. Si prefiere no hacerlo, pulse Cancelar e inténtelo más tarde. Si no puede renovar ahora, cargue los recibos a mano desde Cargar recibos. Pestaña Drive · Medellín con el registro de procesamientos abierto y la lista de consolidados demo con Procesar, Reprocesar y Procesar todo    - Procesamiento automático. La tarjeta dice si está Encendido o Apagado. Con el interruptor se enciende o apaga y en Hora diaria (Colombia) se elige la hora en punto; cada cambio se guarda al hacerlo. Al encender, los consolidados que ya estaban en la carpeta no se procesan solos. Apagarlo detiene la corrida en curso antes del siguiente archivo. Quien no puede procesar ve el estado y la hora, sin controles.    - Procesar todo. Procesa los pendientes, del más antiguo al más reciente: Todos los pendientes o Desde una fecha (incluida esa fecha). Antes de empezar se muestra cuántos archivos son y se confirma con Procesar N archivos. El avance sigue en segundo plano (puede salir de la pantalla y volver) y muestra los que fallan con su motivo. Detener termina el archivo en curso y no empieza el siguiente. Si el proceso se corta porque la sesión caducó, pulse Renovar acceso y después Continuar con N. En la pestaña Registrados, busque por placa o trámite y, en Filtros, filtre por Secretaría, Origen o el rango Pagado (cada filtro puesto aparece debajo del buscador con su X para quitarlo); en Vista, Con advertencia deja solo los recibos cuyo concepto no coincide con el del trámite. Bajo el origen va el archivo y la página de donde salió cada recibo (o Archivo no registrado en los antiguos). Ver PDF abre el soporte y Ver todos abre los documentos del trámite (derecho, SOAT e impuesto). Una fila con duda muestra Con advertencia. Pestaña Registrados con el buscador, los filtros y tres derechos demo, uno de ellos Con advertencia Diagrama: los recibos entran por Cargar recibos o por Drive · Medellín, el sistema lee placa, fecha y valor, y cada uno cae en Registrados, En revisión, Sin trámite asociado, Duplicados, Páginas omitidas o Fallidos; lo En revisión se resuelve en Revisiones OCR"
      },
      {
        "ancla": "estados",
        "titulo": "Estados",
        "texto": "Cargando: Consultando OneDrive SITTI… al listar los consolidados; Cargando… en el registro de procesamientos; Procesando… en el botón mientras se lee una carga o un consolidado (no cierre la pestaña: se lee cada página); Consultando el estado del automático…; Procesando todo con la barra de avance. Error: aviso al fallar la carga o el procesamiento; en Drive · Medellín, el motivo queda además en una tarjeta. Si la sesión caducó, aparecen Renovar acceso y Reintentar; si el servicio no está disponible por configuración, solo el aviso genérico (sin renovar). Si no se puede consultar el automático o el avance, se avisa y se ofrece Reintentar. Vacío: Todavía no hay derechos de tránsito registrados. (el mismo texto sale cuando los filtros no encuentran nada). En Drive · Medellín: No hay PDF en las carpetas mensuales de OneDrive SITTI. o Todavía no se ha procesado ningún archivo. Lleno: listado con el trámite, el vehículo, las fechas, la empresa, el organismo, el concepto del recibo, el valor, la fecha de pago y el origen (Carga manual o Drive de la secretaría)."
      },
      {
        "ancla": "que-no-hace",
        "titulo": "Qué no hace",
        "texto": "No avisa del resultado de la corrida automática en el avance: se consulta en Ver el registro. No despacha SOAT ni impuestos, ni entrega el trámite. No resuelve ambigüedades de placa: eso es Revisiones OCR. No Factura ni hace emisión electrónica. No cubre secretarías distintas de Medellín en OneDrive SITTI: esas se cargan a mano desde Cargar recibos. No abre OneDrive fuera de Renovar acceso en Drive · Medellín: si la sesión caducó, renueve desde ese botón; si el servicio no está configurado, avise a operaciones."
      }
    ]
  },
  {
    "clave": "flito_drives_secretarias",
    "permiso": "flito_drives_secretarias",
    "etiqueta": "Drives y secretarías",
    "resumen": "Conecte las carpetas compartidas de las secretarías (Google Drive u OneDrive), vea sus PDF y procéselos a mano o en automático.",
    "version": "1.2",
    "fecha": "2026-12-21",
    "palabrasClave": [
      "drives y secretarías",
      "google drive",
      "onedrive",
      "carpeta compartida",
      "organismo",
      "procesar pdf",
      "automático",
      "subcarpetas",
      "excluir carpeta",
      "buscar pdf"
    ],
    "consultas": [
      "cómo conecto la carpeta de una secretaría",
      "por qué FLITO no puede leer la carpeta",
      "cómo proceso los PDF de una secretaría",
      "cómo enciendo el procesamiento automático",
      "cómo entro en una subcarpeta",
      "qué carpetas lee el automático",
      "cómo excluyo una carpeta del automático"
    ],
    "secciones": [
      {
        "ancla": "que-es",
        "titulo": "Qué es",
        "texto": "Pantalla para dar de alta las carpetas compartidas donde las secretarías de tránsito dejan sus PDF (en Google Drive o en OneDrive), ver qué hay en cada carpeta y procesarlo. FLITO lee el PDF, decide si es de derechos o de impuestos y lo asocia a los trámites que corresponden. Usted no elige el tipo de documento: lo clasifica FLITO."
      },
      {
        "ancla": "para-quien",
        "titulo": "Para quién",
        "texto": "Administrador y quien tenga acceso a Drives y secretarías. Quien no tenga el permiso no verá la entrada en el menú. Según su permiso, puede ver y procesar, o también crear, editar y encender el automático."
      },
      {
        "ancla": "como-se-entra",
        "titulo": "Cómo se entra",
        "texto": "En la barra de navegación, pulse Operaciones y el ítem Drives y secretarías. En tableta o teléfono use el menú lateral. Con Ctrl + K (Command + K en Mac) puede escribir «drive» o «secretaría»."
      },
      {
        "ancla": "pasos",
        "titulo": "Pasos",
        "texto": ""
      },
      {
        "ancla": "dar-de-alta-una-conexion",
        "titulo": "Dar de alta una conexión",
        "texto": "Pida antes a la secretaría que comparta la carpeta con la identidad de FLITO (o que le entregue las credenciales, según el caso). Pulse Nueva conexión. Si es la primera, el botón está en el aviso Aún no hay conexiones. Elija el Organismo y el Proveedor (Google Drive u OneDrive). En Cómo accede FLITO elija Identidad de FLITO o Credenciales que entrega la secretaría. Indique la carpeta.    - Google Drive: basta pegar el enlace de la carpeta o su ID (por ejemplo /drive/folders/… o open?id=…). No hace falta sacar IDs en Graph Explorer ni en otra herramienta.    - OneDrive con identidad de FLITO: pegue el enlace y pulse Resolver enlace (o indique los IDs a mano).    - OneDrive con credenciales de la secretaría: complete inquilino, aplicación y secreto; pegue el enlace y pulse Resolver enlace (FLITO usa esas credenciales para resolver). También puede indicar los IDs a mano. Si eligió credenciales de la secretaría y el proveedor es Google, pegue el JSON completo de la cuenta de servicio. Pulse Guardar conexión. FLITO prueba el acceso enseguida. Las credenciales se guardan cifradas y no se vuelven a mostrar. Al editar solo verá Credencial configurada y el botón Reemplazar credencial."
      },
      {
        "ancla": "probar-el-acceso",
        "titulo": "Probar el acceso",
        "texto": "Elija la conexión en la lista Conexiones. Pulse Probar acceso. Si todo va bien verá «Acceso correcto» con el número de archivos. Si ve FLITO no pudo leer esta carpeta, revise que la carpeta esté compartida y que los IDs sean correctos. Corrija con Editar y pruebe de nuevo."
      },
      {
        "ancla": "navegar-por-las-subcarpetas",
        "titulo": "Navegar por las subcarpetas",
        "texto": "Elija la conexión y abra Archivos. Arriba verá la ruta, que empieza en Carpeta raíz. En Subcarpetas, pulse una carpeta para entrar. Dentro verá sus subcarpetas y sus PDF. Puede bajar tantos niveles como tenga la carpeta. Si hay muchas, pulse Ver las N subcarpetas. Para volver, pulse cualquier tramo de la ruta (por ejemplo Carpeta raíz o 2026). En el teléfono, el … de la ruta muestra los tramos del medio. El botón Atrás del navegador no cambia de carpeta. Para encontrar un PDF, escriba parte del nombre en Buscar PDF por nombre o elija un Estado (Nuevos, Procesados, Con error, Vistos). La búsqueda y el filtro actúan solo sobre la carpeta en la que está. Quitar filtros vuelve a mostrar todo. La lista muestra 25 PDF por página; use las flechas de abajo para pasar de página."
      },
      {
        "ancla": "procesar-pdf-a-mano",
        "titulo": "Procesar PDF a mano",
        "texto": "Entre en la carpeta que quiere procesar. Use Actualizar listado si hace falta. Marque los PDF y pulse Procesar seleccionados. Sin marcas, Procesar nuevos procesa los PDF nuevos de la página que está viendo. Procesar no entra en las subcarpetas: entre en cada una. Al terminar verá cuántos PDF se procesaron y de qué carpeta. El resultado queda en Historial; bajo el nombre de cada archivo verá la carpeta donde estaba. En un archivo ya procesado, Ver detalle abre una ventana con su carpeta, su clasificación y los trámites asociados. Cada trámite con placa tiene Ver trámite, que abre Gestión Trámites en otra pestaña."
      },
      {
        "ancla": "procesar-en-automatico",
        "titulo": "Procesar en automático",
        "texto": "En la conexión, encienda Procesar en automático. Elija Hora fija (hora de Colombia) o Intervalo (entre 15 y 1440 minutos) y pulse Guardar automático. Para apagarlo, vuelva a pulsar el interruptor. El automático lee la carpeta raíz y hasta 2 niveles de subcarpetas (por ejemplo, *2026 › Diciembre*), salvo las que usted excluya. Las carpetas más profundas no las lee: sus PDF se procesan a mano. Bajo el interruptor, No lee: indica las subcarpetas excluidas. La primera vez que lo enciende, lo que ya estaba en la carpeta y en esas subcarpetas se marca como visto y no se procesa; solo se procesará lo que llegue después."
      },
      {
        "ancla": "excluir-una-subcarpeta-del-automatico",
        "titulo": "Excluir una subcarpeta del automático",
        "texto": "Entre en la subcarpeta. Apague Leer en automático. La carpeta queda marcada como Excluida en la lista de subcarpetas, y también dejan de leerse sus subcarpetas. Puede seguir entrando en ella y procesando sus PDF a mano. Para que el automático vuelva a leerla, encienda de nuevo Leer en automático. Lo que ya estaba en la carpeta se marca como visto; solo se procesará lo que llegue después. La carpeta raíz no se puede excluir: para dejar de procesar en automático, apague el automático de la conexión. Si una carpeta está dentro de otra excluida, el interruptor aparece bloqueado y le dice cuál es la carpeta excluida."
      },
      {
        "ancla": "editar-o-pausar",
        "titulo": "Editar o pausar",
        "texto": "Pulse Editar para cambiar organismo, etiqueta o carpeta, o para pausar la conexión. Una conexión pausada no procesa nada, ni a mano ni en automático. El proveedor y la forma de acceso no se cambian: cree otra conexión."
      },
      {
        "ancla": "desactivar",
        "titulo": "Desactivar",
        "texto": "Pulse Desactivar en el detalle si la conexión ya no debe usarse (pruebas, carpeta incorrecta, secretaría que deja de publicar). Sale del catálogo habitual, no se procesa y el historial se conserva. Marque Mostrar desactivadas para verlas y Reactivar. La misma carpeta puede darse de alta de nuevo tras desactivar."
      },
      {
        "ancla": "estados",
        "titulo": "Estados",
        "texto": "Estado · Qué ve · Qué puede hacer"
      },
      {
        "ancla": "que-no-hace",
        "titulo": "Qué no hace",
        "texto": "No pide ni usa la contraseña personal de nadie de la secretaría. No procesa imágenes (JPG/PNG): solo PDF. No muestra una vista previa del PDF. No cambia el tipo de documento: lo decide FLITO al leer el PDF. No mueve ni borra archivos en el Drive de la secretaría. El automático no lee carpetas a más de 2 niveles de la carpeta raíz. Procesar no recorre las subcarpetas: procesa la carpeta en la que está. La búsqueda no busca dentro de las subcarpetas: solo en la carpeta en la que está."
      }
    ]
  },
  {
    "clave": "flito_revisiones",
    "permiso": "flito_revisiones",
    "etiqueta": "Revisiones OCR",
    "resumen": "Cola de confirmación de campos leídos.",
    "version": "1.9",
    "fecha": "2026-12-28",
    "palabrasClave": [
      "revisiones",
      "OCR",
      "confirmar campos",
      "lectura de documentos"
    ],
    "consultas": [
      "cómo confirmo los campos que leyó el OCR",
      "por qué un documento quedó en revisión",
      "cómo busco el trámite de un documento en revisión",
      "cómo vuelvo a leer un documento en revisión"
    ],
    "secciones": [
      {
        "ancla": "que-es",
        "titulo": "Qué es",
        "texto": "Cola de confirmación humana: todo documento leído por OCR que no superó la coincidencia cae aquí. Nada se da por válido sin que usted lo confirme."
      },
      {
        "ancla": "para-quien",
        "titulo": "Para quién",
        "texto": "Administrador (confirma o descarta). Auditor (ve la cola, los soportes y el trámite asociado, pero no los resuelve ni vuelve a leer el documento: Solo lectura · Auditoría ve la cola y los soportes, pero no los resuelve.)."
      },
      {
        "ancla": "como-se-entra",
        "titulo": "Cómo se entra",
        "texto": "En la barra de navegación al pie de la pantalla, pulse Operaciones y, en el panel que se abre, el ítem Revisiones OCR. En tableta o teléfono no hay barra al pie: pulse el botón de menú de la barra superior y abra la opción en el menú lateral. También puede pulsar Ctrl + K (Command + K en Mac) y escribir «revisiones»."
      },
      {
        "ancla": "pasos",
        "titulo": "Pasos",
        "texto": "Elija el grupo: SOAT, Impuestos (incluye las facturas de venta) o Derechos de tránsito. Marque Incluir resueltas, arriba a la derecha, si necesita ver también las ya cerradas. En Cola, a la izquierda, pulse el archivo; la primera de la lista viene elegida. En el centro aparece el documento; si el visor no lo muestra, use Abrir el documento. A la derecha, el tipo de documento, el motivo por el que llegó (por ejemplo, Confianza del OCR bajo el umbral) y los campos leídos, cada uno con su confianza: confiable, no confiable o Sin lectura. Revisiones OCR con la cola de dos pólizas a la izquierda, el documento en el centro y los campos leídos con su porcentaje de confianza a la derecha, con el trámite aún por elegir En Trámite contra el que se concilia, el trámite aparece elegido cuando es el único que coincide con la placa o el VIN del documento; lo indica el aviso Elegido automáticamente, y puede pulsar Cambiar para elegir otro. Si la revisión ya tenía un trámite asociado, aparece elegido desde el principio; el Auditor lo ve igual, sin poder cambiarlo, o Sin trámite asociado si no lo hay. Si no viene elegido, pulse el campo y escriba la placa, el VIN o el número FLIT: la lista muestra el número FLIT y la placa de cada trámite, y marca Coincide placa, Coincide VIN o Coincide placa y VIN. Si aparece Hay más trámites que coinciden, escriba más caracteres para afinar. Al elegirlo, aparece una tabla que compara Placa y VIN del trámite con lo Leído del PDF, con ✓ si cruzan y ✗ si no. Corrija en cada campo el valor que no corresponda; si corrige la placa y ya no es la del trámite elegido, un aviso se lo dice y Buscar con la placa nueva le muestra los trámites que sí coinciden. Trámite elegido automáticamente en el buscador y tabla que compara placa y VIN del trámite con lo leído del PDF, ambos con marca de coincidencia Si la lectura salió mal (campos vacíos o con confianza baja), pulse Reintentar lectura, junto a Confirmar y resolver, para que el sistema vuelva a leer el documento guardado. No resuelve la revisión: usted sigue teniendo que revisar y confirmar. Mientras lee, el botón dice Leyendo de nuevo… y los campos no se editan. Si ya corrigió algún campo, antes le avisa Se reemplazarán los campos que corregiste con la nueva lectura.: pulse Reintentar de todos modos o Cancelar para conservar sus correcciones. Al terminar, aparece Lectura actualizada con el número de campos leídos, los campos traen los valores y la confianza nuevos, y el trámite se vuelve a buscar con la placa o el VIN leídos (sin cambiar el que usted ya eligió). Si la nueva lectura no obtiene ningún campo, la revisión queda como estaba. Hay un límite de intentos seguidos: si lo alcanza, espere unos minutos. Botón Reintentar lectura junto a Confirmar y resolver, con el aviso Lectura actualizada debajo Pulse Confirmar y resolver (solo se habilita con un trámite elegido). Escriba en Deja constancia de qué validaste y pulse Resolver, o Cancelar para volver. Si al resolver había un valor escrito, verá el mensaje con lo que se guardó, por ejemplo Se guardó 236.700. El número es 236700. Si el documento no corresponde a ningún trámite, pulse Descartar documento, escriba el Motivo del descarte (mín. 5 caracteres) y pulse Descartar. Recuadro Deja constancia de qué validaste con el botón Resolver y Cancelar debajo de los campos Al resolver o descartar, el documento sale de la cola. Una revisión ya cerrada (con Incluir resueltas) muestra Resuelta y sus campos no se editan. Diagrama: el documento en la cola, elegir el trámite y revisar los campos; si corresponde, Confirmar y resolver con constancia; si no, Descartar documento con motivo"
      },
      {
        "ancla": "estados",
        "titulo": "Estados",
        "texto": "Cargando: Cargando documento… en el visor mientras llega el archivo. Error: el recuadro de constancia o de descarte muestra el mensaje si falla la confirmación o el descarte. Si la búsqueda de trámites falla, el campo muestra No pudimos buscar los trámites. con Reintentar. Si Reintentar lectura falla, un aviso lo explica: El lector de documentos no está disponible en este momento. La revisión no cambió; intenta de nuevo en unos minutos., No se pudo abrir el documento guardado de esta revisión. Intenta de nuevo en unos minutos., Demasiados reintentos de lectura seguidos. Espera unos minutos e intenta de nuevo., La revisión ya está resuelta o, si no hay conexión, No pudimos reintentar la lectura. Intenta de nuevo. También puede ver El documento se volvió a leer, pero no se obtuvo ningún campo. La revisión no cambió. Vacío: No hay nada en revisión. Cuando una extracción no supere el umbral o su llave no cruce, el documento aparecerá aquí. El mismo mensaje se ve si la cola no se pudo consultar. Lleno: cola a la izquierda, documento al centro y campos a la derecha (en pantallas pequeñas, uno debajo del otro)."
      },
      {
        "ancla": "que-no-hace",
        "titulo": "Qué no hace",
        "texto": "No sustituye la carga masiva: los archivos entran desde SOAT, Impuestos o Derechos. No envía el SOAT al Proveedor ni el impuesto al gestor. No Factura ni hace emisión electrónica. El Auditor no confirma, no descarta ni vuelve a leer el documento. Reintentar lectura no resuelve la revisión por sí solo."
      }
    ]
  },
  {
    "clave": "flito_bitacora",
    "permiso": "flito_bitacora",
    "etiqueta": "Bitácora",
    "resumen": "Rastro de movimientos de un trámite.",
    "version": "1.7",
    "fecha": "2026-11-25",
    "palabrasClave": [
      "bitácora",
      "historial",
      "movimientos",
      "trazabilidad"
    ],
    "consultas": [
      "dónde veo el historial de un trámite",
      "quién cambió el estado de un trámite"
    ],
    "secciones": [
      {
        "ancla": "que-es",
        "titulo": "Qué es",
        "texto": "Consulta de solo lectura del rastro de movimientos de un trámite: toda transición deja huella, incluidas las automáticas del sistema (actor sistema). Usted consulta; no edita."
      },
      {
        "ancla": "para-quien",
        "titulo": "Para quién",
        "texto": "Administrador y Auditor. Nadie edita ni borra movimientos desde esta pantalla."
      },
      {
        "ancla": "como-se-entra",
        "titulo": "Cómo se entra",
        "texto": "En la barra de navegación al pie de la pantalla, pulse Operaciones y, en el panel que se abre, el ítem Bitácora. En tableta o teléfono no hay barra al pie: pulse el botón de menú de la barra superior y abra la opción en el menú lateral. También puede pulsar Ctrl + K (Command + K en Mac) y escribir «bitácora»."
      },
      {
        "ancla": "pasos",
        "titulo": "Pasos",
        "texto": "Elija el recurso con las pastillas: Todas, SOAT, Impuesto, Trámite o Revisión. La tabla se vuelve a consultar con ese filtro. Ajuste Límite (de 1 a 500 filas; de partida, 100) si necesita una ventana más amplia o más corta. Lea Fecha, Recurso, Acción, Actor y Detalle, del más reciente al más antiguo. Un movimiento automático muestra el chip sistema en la columna Actor. El recurso y la acción se muestran con el nombre corto que guarda el sistema (por ejemplo, *soat* y *update*). Bitácora con las pastillas de recurso, el campo Límite y la tabla de movimientos, varios con el actor sistema"
      },
      {
        "ancla": "estados",
        "titulo": "Estados",
        "texto": "Cargando: la tabla aún no aparece (el encabezado y las pastillas sí). Error: mensaje en rojo dentro de la tarjeta. Vacío: Sin movimientos registrados. Cuando se sincronice, se tome o se pague algo, aparecerá aquí. Lleno: tabla Bitácora de movimientos con una fila por transición."
      },
      {
        "ancla": "que-no-hace",
        "titulo": "Qué no hace",
        "texto": "No corrige un SOAT, un impuesto ni un trámite: es rastro, no bandeja. No sustituye el historial puntual que abre una fila en Gestión Trámites. No registra comparendos ni actas de logística (esa trazabilidad vive en esas pantallas). No busca por placa ni por trámite: filtra solo por recurso y límite. No Factura ni hace emisión electrónica."
      }
    ]
  },
  {
    "clave": "flito_comparendos",
    "permiso": "flito_comparendos",
    "etiqueta": "Comparendos",
    "resumen": "Lo que SIMIT y los municipios reportan de los NIT vigilados.",
    "version": "1.7",
    "fecha": "2026-11-25",
    "palabrasClave": [
      "comparendos",
      "SIMIT",
      "multas",
      "NIT vigilados"
    ],
    "consultas": [
      "cómo consulto los comparendos de una empresa",
      "qué reporta SIMIT de un NIT"
    ],
    "secciones": [
      {
        "ancla": "que-es",
        "titulo": "Qué es",
        "texto": "Monitoreo de lo que SIMIT y los municipios reportan de los NIT vigilados (Comparendos monitoreados). Los datos de fuente no se editan aquí: lo único que usted registra es la causal y la observación de gestión. No es el gate SIMIT de un traspaso ni un incidente PESV."
      },
      {
        "ancla": "para-quien",
        "titulo": "Para quién",
        "texto": "Administrador. El Auditor, el Proveedor, el Gestor de Impuestos y el Mensajero no tienen esta pantalla por defecto."
      },
      {
        "ancla": "como-se-entra",
        "titulo": "Cómo se entra",
        "texto": "En la barra de navegación al pie de la pantalla, pulse Operaciones y, en el panel que se abre, el ítem Comparendos. En tableta o teléfono no hay barra al pie: pulse el botón de menú de la barra superior y abra la opción en el menú lateral. También puede pulsar Ctrl + K (Command + K en Mac) y escribir «comparendos». La pantalla tiene tres pestañas: Registros (el visor, la que se abre), Sincronización y Configuración."
      },
      {
        "ancla": "pasos",
        "titulo": "Pasos",
        "texto": "En Registros, filtre con Todos, Activos o Inactivos, y con Municipio, Fuente y Causal de gestión («Sin causal asignada» es la cola de lo que falta por mirar). Para buscar uno concreto, escriba el N.º de comparendo (desde 3 caracteres), el NIT monitoreado (exacto, desde 5 dígitos) o la Placa (exacta) y pulse Buscar; Limpiar quita la búsqueda. El NIT y la placa no viajan solos al escribir. Pestaña Registros con los filtros, la búsqueda por número, NIT o placa y la tabla de comparendos Pulse el número de un comparendo para abrir su detalle. Arriba están los Datos de la fuente (no se editan aquí); más abajo, en Gestión del comparendo, elija la causal, escriba la observación y pulse Guardar gestión. Detalle del comparendo con su estado, origen y los datos de la fuente Si el visor está vacío porque aún no hay sincronización, pulse Ir a la sincronización. En Sincronización, en Sincronizar ahora, elija el Alcance (Todos los NIT activos o Solo estos NIT) y pulse Sincronizar. No hay corrida automática. La corrida puede tardar más de un minuto; no cierre la pestaña. Debajo, el Historial de sincronizaciones muestra cada corrida con su estado y su resumen; Ver detalle abre el resultado por fuente. Pestaña Sincronización con el alcance, el botón Sincronizar y el historial de corridas completadas En Configuración, use Agregar NIT (con su alias), Agregar municipio y Agregar causal; cada fila trae sus acciones (Editar alias, Desactivar, Eliminar…). Al final está el Token SIMIT (Guardar token). En Registros, Exportar a Excel (arriba) se lleva el conjunto filtrado completo; el botón pasa a Preparando el archivo…. Pestaña Configuración con los NIT monitoreados y los municipios fuente, cada uno con sus acciones Diagrama: Configuración, luego Sincronización, luego Registros y el detalle con causal y observación; el historial guarda cada corrida"
      },
      {
        "ancla": "estados",
        "titulo": "Estados",
        "texto": "Cargando: el visor muestra la espera del listado; la exportación, Preparando el archivo…. Error: avisos al fallar la búsqueda, la sincronización o la configuración. Vacío: el visor explica que no hay registros (y ofrece Ir a la sincronización cuando aplica) o que el filtro no arroja nada. Lleno: tabla de registros consolidados (activo o inactivo según las fuentes) y paneles de detalle. Si la tabla no cabe a lo ancho, el borde derecho se sombrea para avisar de que hay más columnas: desplácela en horizontal o use el tabulador para entrar en ella."
      },
      {
        "ancla": "que-no-hace",
        "titulo": "Qué no hace",
        "texto": "No paga comparendos ni sustituye la gestión del trámite de traspaso. No es el pre-vuelo de un trámite ni el incidente PESV llamado comparendo. No Factura ni hace emisión electrónica. Inactivo no significa «pagado»: significa que las fuentes dejaron de reportarlo con cobertura completa."
      }
    ]
  },
  {
    "clave": "flito_logistica",
    "permiso": "flito_logistica",
    "etiqueta": "Logística",
    "resumen": "La logística por etapas, de la recogida del día a la entrega firmada, con el historial por placa, la cuenta y los avisos.",
    "version": "3.21",
    "fecha": "2026-12-15",
    "palabrasClave": [
      "logística",
      "viajes",
      "viaje adicional",
      "motivos de viaje",
      "entregas",
      "actas",
      "despacho",
      "mensajería",
      "trazabilidad",
      "en flit",
      "llegada",
      "línea de tiempo",
      "recogida",
      "mandar a recoger",
      "hoy",
      "ot",
      "organismos en ruta",
      "fuera de ruta",
      "etapas",
      "en camino",
      "recibir en flit",
      "programar entrega",
      "salida externa",
      "paquetería",
      "novedades de la ruta",
      "duplicado",
      "historial",
      "placa",
      "configuración",
      "avisos",
      "campana",
      "direcciones de entrega",
      "dirección guardada",
      "dirección predeterminada",
      "cuenta",
      "muro de la cuenta",
      "mes del proveedor",
      "cobrado a clientes",
      "agregar una placa"
    ],
    "consultas": [
      "cuánto se cobró a clientes por viajes de un proveedor",
      "dónde veo el mes del proveedor",
      "cómo registro un viaje a cliente",
      "cómo registro un viaje adicional",
      "cómo digo quién hizo un viaje adicional",
      "por qué no puedo quitar un viaje adicional",
      "cómo elijo si el viaje va a FLIT o al cliente",
      "cómo veo en qué estado está un viaje",
      "dónde está un documento enviado",
      "qué significa el estado en flit",
      "cómo veo el recorrido de una licencia",
      "cómo mando a recoger los documentos del día",
      "por qué un documento está bloqueado",
      "cómo devuelvo a pendientes un documento de una recogida",
      "cómo saco un organismo de la ruta de recogida",
      "por qué un documento llega por correo a FLIT",
      "cómo recibo en FLIT lo que trae el mensajero",
      "qué hago si un documento no llegó a FLIT",
      "cómo programo la entrega de lo que está en FLIT",
      "cómo envío por paquetería lo que está en FLIT",
      "cómo resuelvo una novedad de la ruta",
      "en qué va la OT del mensajero",
      "dónde quedaron las pestañas de logística",
      "cómo busco el recorrido de una placa",
      "qué me avisa la campana",
      "dónde cambio los parámetros de la recogida",
      "cómo elijo la dirección de una entrega",
      "cómo guardo una dirección de entrega de una compañía",
      "por qué no viene elegida ninguna dirección",
      "cómo agrego una placa a la cuenta de logística",
      "por qué un trámite no entra a la cuenta",
      "cómo quito de la cuenta una placa que agregué"
    ],
    "secciones": [
      {
        "ancla": "que-es",
        "titulo": "Qué es",
        "texto": "Consola de las licencias de tránsito de trámites Aprobado y Entregado, de la recogida en el organismo a la entrega firmada, ordenada en etapas: Hoy, En camino, En FLIT, Entregas, Historial y Cuenta. Aquí usted manda a recoger lo aprobado de cada día (Hoy), recibe en FLIT lo que traen los mensajeros (En camino), programa la entrega de lo que está en FLIT (En FLIT), registra el viaje de cada compañía, a FLIT o al cliente, despacha al Mensajero, busca el recorrido de una placa (Historial) y revisa qué trámites entran a la cuenta de logística (Cuenta). Lo que se configura está en el botón Configuración, y la campana de la barra superior le avisa lo que pasa en la operación."
      },
      {
        "ancla": "para-quien",
        "titulo": "Para quién",
        "texto": "Administrador (cada etapa aparece solo si su rol tiene la función que la sirve; si ninguna, verá No tienes acceso a FLITO — Logística; registra viajes, anula viajes, despacha, recibe en FLIT lo que llega, programa entregas y salidas desde FLIT, registra novedades). Auditor (consulta). Coordinador de un proveedor de logística (el rol Proveedor trae este perfil): ve las etapas con lo de su empresa, sin precios, despacha con sus propios mensajeros y programa con ellos la entrega de lo que está en FLIT; si ve la recogida del día, en Configuración consulta sus parámetros sin poder cambiarlos; el menú solo muestra Logística si su proveedor presta ese servicio. Un usuario de una compañía ve Entregas e Historial, con la lista de los trámites de su compañía. El Mensajero no entra aquí: su trabajo es Mi ruta. La etapa Hoy aparece con la función de ver la recogida del día o con la de resolver licencias pendientes; mandar a recoger, marcar documentos para el cliente o el correo, devolverlos, liberar una OT y cambiar los parámetros, los organismos en ruta y los festivos requieren la función de operar la recogida, y cambiar el mensajero, la de asignarlo. Las etapas En camino y En FLIT aparecen con la función de ver la consola de logística (En camino, también con la de registrar viajes); recibir en FLIT pide la función Recibir en FLIT, y programar una entrega o una salida externa, la de registrar un viaje de logística. La etapa Cuenta aparece con la función de ver la recogida del día; agregar o quitar una placa requiere la de operarla. Un proveedor y una compañía no la ven. Logística muestra la operación de su empresa desde que empezó a operar en FLITO. Si necesita algo anterior, escríbale a Operaciones de FLITO."
      },
      {
        "ancla": "como-se-entra",
        "titulo": "Cómo se entra",
        "texto": "En la barra de navegación al pie de la pantalla, pulse Operaciones y, en el panel que se abre, el ítem Logística. Un usuario con rol Proveedor lo tiene de partida si su proveedor presta Logística. En tableta o teléfono no hay barra al pie: pulse el botón de menú de la barra superior y abra la opción en el menú lateral. También puede pulsar Ctrl + K (Command + K en Mac) y escribir «logística». Cada etapa tiene su propia dirección: el botón Atrás del navegador vuelve a la anterior. Si abre la dirección de una etapa que su rol no tiene, la consola abre la primera que sí tiene y se lo dice."
      },
      {
        "ancla": "pasos",
        "titulo": "Pasos",
        "texto": "Las pestañas de antes quedaron así: Trámites: en Historial, en Todos los trámites aprobados, plegado bajo la búsqueda por placa. Para una compañía es todo Historial. Viajes: en En camino, en Recogido, sin viaje, cuando hay licencias sin viaje. Actas: en Entregas, en Por despachar y En ruta; las entregadas o devueltas, en Cerradas · últimos 30 días. Entregas (la lista de viajes): en Entregas, en Todos los viajes, plegado al final. LT pendientes: la tarjeta Licencias pendientes de trámite de Hoy. En camino y En FLIT siguen igual, como etapas. Viajes adicionales, Documentos que se recogen, Motivos de viaje, Direcciones de entrega y Parámetros, organismos y festivos de la recogida: en Configuración. La etapa Hoy es la primera. Lo aprobado y lo entregado de las compañías con logística activa entra solo a Pendientes, junto con lo que usted agregue a la cuenta (paso 28), una fila por documento: los que se recogen Por defecto en Documentos que se recogen (de entrada, la licencia de tránsito). Cualquier otro documento del catálogo se suma al mandar a recoger (paso 3). Arriba están las recogidas: Recogidas de días anteriores sin cerrar (alguna OT que el mensajero no ha cerrado; Sin cerrar · alerta si ya pasó el plazo) y Recogidas enviadas hoy, cada una con su número, su hora, su mensajero y sus organismos. Una OT es un organismo con un proveedor de logística dentro de una recogida; cada una dice en qué va: Por empezar · N, En curso · N de M (los que el mensajero ya marcó), Cerrada · N recogidos (con cuántos no estaban, si alguno) o Liberada. Hoy con la recogida de ayer sin cerrar y la recogida enviada hoy En Pendientes, si hay documentos bloqueados, un aviso dice por qué: su compañía no tiene proveedor de logística (con Ir a Clientes y proveedores si usted puede asignárselo) o su trámite no tiene organismo. Debajo verá las cifras Pendientes y Con alerta (Ver cuáles deja solo lo que tiene alerta) y los filtros Compañía, OT, Creación del trámite, Documento, Alerta y Situación (Los gestiona el cliente muestra también lo que se marcó hace más de 30 días); Agrupar por ordena la lista por Compañía, OT o Ninguno. Cada fila dice su espera: Día 1, Día 2, Día 3 · alerta, Bloqueado · sin proveedor o Bloqueado · sin organismo. Bajo el trámite, Entregado señala el que ya se entregó y Agregada, el que alguien agregó a la cuenta con su placa. Marque las filas o la casilla de un grupo: la barra dice cuántos tiene seleccionados y a cuántos aplica cada acción, Mandar a recoger (N), Lo gestiona el cliente (N), Llega por correo a FLIT (N) o Volver a pendientes (N). Lo que no marque sigue pendiente para la siguiente recogida. Pendientes con el aviso de un documento bloqueado, las cifras, los filtros y la lista agrupada por compañía con dos documentos marcados en la barra Mandar a recoger Mandar a recoger (N) abre la ventana del mensajero. Arriba de todo elija el Mensajero para toda la recogida: viene elegido el último que usó. Un mensajero solo recoge documentos de compañías de su proveedor y cada OT va con un solo mensajero. Si marcó documentos de compañías que trabajan con otro proveedor, su sección pide Elegir mensajero de ese proveedor o desmarcarlos: lo desmarcado sigue en pendientes. Para que una OT del mismo proveedor vaya con otro mensajero, despliegue OT de ese proveedor y cámbielo ahí. Debajo, plegada, está Documentos de cada trámite: su resumen dice qué documento va en cuántos trámites. Al desplegarla, cada trámite (placa, tipo de trámite y compañía) muestra sus documentos como casillas, ya marcadas: desmarque lo que no va (sigue en pendientes) y marque los que llevan + para sumar un documento activo del catálogo que ese trámite todavía no tiene; lo que el trámite ya tiene en otro estado no se ofrece. Para todos los trámites marca o desmarca un documento en todos a la vez. Un trámite que se queda sin documentos no impide el envío: dice Sin documentos: no va en esta recogida y sigue en pendientes. El pie dice qué falta o quién sale y con cuántos documentos; si no queda ninguno marcado, el botón se deshabilita y el pie dice No queda nada marcado: marque al menos un documento. Pulse Mandar a recoger (N), que cuenta los documentos que van. Cada envío es una recogida nueva con su número, y puede mandar varias en el día. Ventana Mandar a recoger con el mensajero de toda la recogida arriba y la sección de otro proveedor por resolver Documentos de cada trámite desplegada: las casillas de cada trámite, la tarjeta de operación sumada a un trámite y el pie con los documentos que van En una recogida, Ver documentos muestra lo que lleva cada mensajero, OT por OT. Mientras el mensajero no haya empezado, Devolver a pendientes saca un documento y Liberar OT saca todos los de una OT, con Motivo (obligatorio): vuelven a pendientes con sus días contados. Si la recogida se queda sin documentos, queda Anulada y su número no se vuelve a usar. Cambiar mensajero cambia el de la recogida o el de una OT mientras no haya empezado; lo que desmarque en esa ventana vuelve a pendientes al pulsar Guardar cambios. Si el mensajero ya empezó o cerró la OT, cada documento dice cómo quedó (Recogido, No estaba o Por marcar) y ya no se devuelve ni se libera. Si el mensajero encontró algo distinto a su lista, arriba de las recogidas aparece Novedades de la ruta: cada fila dice la novedad, el documento, dónde y quién, y Qué pasó. Duplicado es un papel que ya se había recogido y no entró a la OT: pulse Resolver…, elija en Qué pasó con el papel si Era un papel repetido: se descartó, Era la misma licencia, registrada dos veces: no hay nada que hacer o El papel se devolvió al organismo o a la compañía, escriba si quiere una Nota (opcional) y pulse Marcar como resuelta. Sin trámite quedó en Licencias pendientes de trámite para asignarle uno: Ir a licencias pendientes. Cambió de OT y Estaba excluido solo avisan que el mensajero la recogió y pasó a su OT: pulse Entendido. Las acciones requieren la función de operar la recogida (Ir a licencias pendientes, además, la de resolver trámites); lo resuelto sale de la lista. Con el menú ⋮ de una fila (o con la barra) elija Lo gestiona el cliente… o Llega por correo a FLIT…, escriba el Motivo (obligatorio) y confirme con Marcar como gestión del cliente o Marcar como correo a FLIT. El documento pasa a Los gestiona el cliente (sale de FLITO: no va en ninguna recogida ni genera viaje ni cobro) o a Llegan por correo a FLIT (se recibe en FLIT); Volver a pendientes lo devuelve a la lista. Los dos bloques están debajo de Pendientes, plegados y con su cantidad. Llegan por correo a FLIT reúne lo que usted marcó y lo de los organismos fuera de ruta: la columna Por qué dice quién lo marcó y cuándo, u Organismo fuera de ruta. Lo de un organismo fuera de ruta solo se puede pasar a Lo gestiona el cliente…; vuelve a Pendientes cuando su organismo vuelve a la ruta. Para los parámetros de la recogida, pulse Configuración, arriba a la derecha, y elija Parámetros y festivos. En Parámetros fije los Días hábiles para la alerta de lo pendiente y los Días hábiles para la alerta en FLIT, y pulse Guardar parámetros. Organismos en ruta lista los organismos de tránsito activos, cada uno con su interruptor: encendido (En ruta), lo pendiente de ese organismo se manda a recoger con el mensajero; apagado (Fuera de ruta), no va con el mensajero y pasa a Llegan por correo a FLIT. El cambio se guarda al pulsar el interruptor y un aviso lo confirma; lo que ya salió en una recogida sigue en su OT. En Festivos marque los días que no cuentan como hábiles (Agregar festivo) o quítelos (Eliminar). Volver a Hoy lo regresa a la etapa, que ya cuenta los días con lo que cambió. Sin la función de operar la recogida, esta vista se ve en solo lectura: Puede consultar estos parámetros; cambiarlos requiere el permiso de Operaciones. En Configuración › Documentos que se recogen (aparece con la función Gestionar catálogos de Logística, la misma de los motivos de viaje) está el catálogo de lo que el mensajero puede recoger en cada trámite. Lo marcado Por defecto es lo que se recoge en cada trámite: entra a Pendientes y llega ya marcado al mandar a recoger, donde además se puede sumar cualquier otro documento activo del catálogo (paso 3). El interruptor Por defecto guarda al pulsarlo y vale para los trámites que aún no han salido; siempre queda al menos un documento por defecto, así que el del único no se puede apagar hasta marcar otro, y un documento inactivo no puede ir por defecto. Pulse Nuevo documento, escriba el Nombre y pulse Crear documento; Editar corrige el nombre. Licencia de tránsito y Placa son Del sistema: no se renombran, pero sí se desactivan o se quitan de por defecto. El menú ⋮ trae Desactivar o Activar, y se filtra con Todos, Activos o Inactivos. Un documento desactivado ya no se puede elegir al mandar a recoger (y deja de ir por defecto); lo que ya está en curso sigue su recogida hasta terminar y, si hay, un aviso dice cuántos documentos en curso quedan. Un documento no se elimina. La etapa En camino reúne lo que ya salió del organismo. Arriba, cuando hay licencias sin viaje, va Recogido, sin viaje (paso 18); debajo, Con mensajero: un grupo por mensajero, con los organismos de los que salió y la hora, y cada documento con su placa, su trámite, su compañía y de dónde viene. Cuando el mensajero le entregue los documentos, revise que los tiene en la mano y pulse Recibí todo lo de (el mensajero) (N): queda registrado con su usuario y la hora, sin firma, y los documentos pasan a En FLIT. Si falta uno, pulse No llegó en su fila, escriba el Motivo (obligatorio) y pulse Marcar «No llegó»: el botón del grupo pasa a Recibí N de (el mensajero) y lo que no llegó sigue en camino con su motivo. Deshacer quita la marca antes de recibir. Un proveedor ve lo que llevan sus mensajeros, sin recibir: FLIT confirma la recepción. En camino con el grupo de un mensajero, sus documentos y el botón Recibí todo, y debajo lo que llega por correo Debajo, Llegan por correo lista lo que llega a FLIT en el envío de una transportadora: lo marcado Llega por correo a FLIT en Hoy y lo de los organismos fuera de ruta, con la columna Por qué llega por correo. Marque lo que trajo el envío y pulse Recibir por correo (N). En la ventana escriba la Transportadora y, si la tiene, el Número de guía; cada compañía con documentos marcados pide el Costo del envío, que se le cobra a la compañía. Pulse Recibir N documentos: pasan a En FLIT. La etapa En FLIT muestra lo que está en las instalaciones de FLIT, por compañía, con los días que lleva cada documento: Día N y, desde los Días hábiles para la alerta en FLIT de Parámetros, Día N · alerta. Filtre por Compañía o por Alerta (Solo con alerta). Marque los documentos que salen y pulse Programar entrega (N). Elija el Mensajero (Operaciones ve los Mensajeros de FLITO y los del proveedor de la compañía; un proveedor, solo los suyos) y la Dirección de entrega. Con Una guardada elija en Dirección guardada una de las direcciones de la compañía: debajo se ve lo que se copia a la entrega (dirección, municipio, indicaciones y contacto). La predeterminada viene elegida; si hay una sola, viene esa; si hay varias y ninguna es predeterminada, no viene ninguna y la ventana le pide elegir. Con Otra dirección escriba la Dirección, el Municipio y, si quiere, las Indicaciones, el Contacto y el Teléfono del contacto; marque Guardar para la próxima y escriba un Alias para que quede en las direcciones de la compañía (si no la guarda, vale solo para esa entrega). Si la compañía no tiene direcciones guardadas, la opción se llama Escribir la dirección y trae la de su ficha (Tomada de la ficha de la compañía.); si tampoco hay dirección en la ficha, la ventana abre en Sin dirección y el mensajero confirma con la compañía dónde entregar. Operaciones ve la tarifa Entrega de FLIT a cliente que se cobra por trámite, o el aviso de que falta, que no impide programar. La casilla Despachar ahora viene desmarcada: sin marcarla, pulse Programar entrega (N) y el mensajero la ve en Mi ruta y la entrega queda en Entregas, en Por despachar, para despacharla cuando pase a recogerla; si la marca, la entrega queda despachada de una vez y aparece en Entregas › En ruta. En FLIT con dos compañías, los días de cada documento con su alerta y dos documentos marcados en la barra Programar entrega Ventana Programar entrega con el mensajero y la dirección de entrega: Una guardada, la Sede principal elegida y su resumen con la dirección, las indicaciones y el contacto Operaciones también puede sacar documentos de FLIT sin un mensajero: marque los documentos y pulse Salida externa (N). En ¿Cómo sale? elija Paquetería, escriba la Transportadora, el Número de guía y el Costo del envío (se le cobra a la compañía), elija la Dirección de entrega igual que al programar una entrega (Una guardada, Otra dirección con Guardar para la próxima, o Sin dirección) y pulse Registrar salida por paquetería: los documentos quedan en tránsito hasta que confirme la entrega en Entregas. O elija Lo recoge un tercero, escriba el Nombre de quien recoge, pídale que firme en Firma de quien recoge (obligatorio) y pulse Entregar a (su nombre): quedan entregados al confirmar, sin costo. Ventana Salida externa con Paquetería elegida, la transportadora, la guía, el costo y la dirección de entrega En Historial, despliegue Todos los trámites aprobados: use Buscar (placa, VIN o trámite FLIT) y filtre por Empresa y por estado (si su empresa tiene una sola compañía, no verá el filtro Empresa): Pendiente de recogida, Registrada, En FLIT, Despachada, Entregada o Con novedad. En FLIT es la licencia que ya está en las instalaciones de FLIT; no es un paso que recorra todo trámite. Todos los trámites aprobados, en Historial, con el buscador, el filtro de empresas, los seis estados y la tabla de licencias Para seguir una placa, en Historial escriba la Placa (de 5 a 7 letras y números; los espacios y el guion no importan) y pulse Buscar. Cada trámite FLIT de esa placa sale en una tarjeta: dónde está cada documento, su Línea de tiempo, sus actas (Ver acta y Descargar el PDF del acta) y sus viajes. Limpiar búsqueda vuelve al inicio. La placa no queda en la dirección de la página. Una compañía no busca por placa: su Historial es la lista de sus trámites. Pulse Detalle en una fila para ver el trámite, la sección Viajes adicionales y la Línea de tiempo de la licencia. Si usted es de un proveedor, el Detalle muestra el nombre del propietario, sin su documento y sin Viajes adicionales. El movimiento más reciente queda resaltado, con la fecha a la derecha; los anteriores muestran la fecha debajo. Si la licencia pasó por FLIT, el hito de llegada incluye el motivo. La recogida del día también queda ahí, con su motivo cuando lo hay: Mandado a recoger en una OT, Salió de la OT y volvió a pendientes, Lo gestiona el cliente, Llega por correo a FLIT y Volvió a pendientes; si la depuración del histórico cerró el trámite, Cerrado sin recogida (depuración) y, si se reabrió, Se reabrió el cierre de la depuración. Si alguien agregó el trámite a la cuenta con su placa o lo quitó (paso 28), dice Agregado a la cuenta de logística o Quitado de la cuenta de logística, con la fecha y quién lo hizo. Si la licencia está Registrada y viene dañada o con datos que no cuadran, pulse Novedad en la fila, escriba el Motivo (obligatorio) y pulse Confirmar. Detalle de una licencia con sus datos, Viajes adicionales y la línea de tiempo Viajes adicionales muestra los viajes que se le cobran al cliente aparte del viaje 1, que va en la logística del trámite: arriba, cuántos son y cuánto suman; en cada uno, su número y su motivo, el valor, quién lo hizo (Lo hizo: el proveedor, o la transportadora con (tercero)), cómo se fijó el valor y quién lo registró. Los de antes de este cambio dicen Lo hizo: Sin registrar. Un usuario de una compañía ve la lista sin quién hizo cada viaje. Para sumar uno, pulse Registrar viaje adicional. Elija el Motivo (obligatorio); si es Otro, escriba cuál fue, sin datos personales. En Quién hizo el viaje elija Un proveedor de logística —viene elegido el de la compañía y puede cambiarlo— o Un tercero, y escriba la Transportadora. En Valor que se le cobra al cliente deje La tarifa de la compañía o elija Otro valor y escríbalo en pesos, sin decimales. Si el trámite ya tiene un envío cobrado por paquetería o correo, un aviso dice cuál y por cuánto: registre el viaje solo si fue otro. Termine con Registrar viaje. Ventana Registrar viaje adicional con el motivo Segunda entrega, el proveedor de la compañía y su tarifa elegidos Para retirar un viaje, pulse Quitar en su fila y confirme con Quitar viaje: deja de cobrarse. Un viaje no se edita: se quita y se registra de nuevo. Si el trámite ya está liquidado, en la fila se lee Liquidado y no se registran ni se quitan viajes: para cambiarlos hay que reversar la liquidación en Reporte de costos. Si dice Facturado, ya no se puede reversar. Para registrar viajes a varias placas a la vez, abra Configuración › Viajes adicionales (solo aparece para quien tenga la función de registrar viajes). Pegue o escriba las placas en el cuadro Placas —una por línea; si copia desde Excel puede incluir el valor en la segunda columna— y pulse Agregar a la lista (hasta 200 por tanda; las que sobran se quedan en el cuadro). El Motivo y Quién hizo los viajes valen para toda la tanda: El proveedor de cada compañía (el de partida; si la compañía de una placa no tiene proveedor, esa placa no se registra), Un mismo proveedor para todas o Un tercero para todas. Escriba el valor de cada placa, o uno en Mismo valor para varias y pulse Aplicar a las seleccionadas. Pulse Registrar N viajes. El Resultado del registro dice cuántos viajes quedaron y por cuánto, las placas que no se registraron y por qué, y, en Registrados, quién hizo cada viaje. Si alguna placa ya tenía un envío cobrado por paquetería o correo, un aviso la nombra: el viaje quedó registrado; si era ese mismo envío, quítelo en el detalle del trámite. Corregir N placas devuelve a la lista las que se arreglan ahí (la placa, el valor o quién hizo el viaje) y Empezar otra tanda la deja vacía. En En camino, la sección Recogido, sin viaje (solo la ve quien tenga la función de registrar viajes, y solo aparece cuando hay licencias clasificadas sin viaje) muestra cada empresa con sus LT clasificadas y el precio por LT de Cliente y de FLIT antes de confirmar. Pulse Registrar viaje. En Destino del viaje elija Cliente o FLIT; cada LT se puede cambiar. Si unas van a FLIT y otras al cliente, Confirmar viaje registra dos viajes. A FLIT hay que elegir el Motivo de llegada; la Nota es opcional. El precio queda congelado. Si falta el precio de un destino, esa mitad se lee en rojo. Registrar viaje aparece si al menos un destino tiene precio. Si usted ve Tarifas, aparece Ir a Tarifas; si no, Pídale a Finanzas que fije el precio. Si usted es de un proveedor no ve precios: la ventana dice cuántas LT van a cada destino, y si la compañía aún no se puede registrar la tarjeta dice Este viaje aún no se puede registrar. Avísele a Operaciones de FLITO para que complete la configuración de la compañía. Lo que ya está en FLIT no aparece aquí: se programa o envía desde la etapa En FLIT (Programar entrega, Salida externa, paquetería, etc.) y ese tramo se cobra con la tarifa Entrega de FLIT a cliente. Recogido, sin viaje, en En camino, con dos empresas, el precio por LT de Cliente y de FLIT, y el botón Registrar viaje En Entregas, despliegue Todos los viajes, al final, para ver los viajes ya registrados: compañía, destino (Cliente o FLIT), estado, cantidad de LT y fecha. Filtre por Placa, Estado, Destino o Compañía. Aquí no se registra el viaje ni se confirma el destino: eso sigue en Recogido, sin viaje. Quien tenga la función de anular ve la columna Acciones: en un viaje Registrado pulse Anular viaje, escriba el Motivo de la anulación (obligatorio), hasta 300 caracteres, y confirme; las LT vuelven a estar disponibles en Recogido, sin viaje. Un viaje ya despachado no se puede anular. Todos los viajes, en Entregas, con los filtros de placa, estado, destino y compañía, y la tabla de viajes sin acciones Entregas muestra las actas En curso, en Por despachar (también lo programado en En FLIT) y En ruta; Cerradas · últimos 30 días muestra las entregadas o devueltas, con Descargar el PDF. Pulse Ver para revisar las licencias, las firmas y la bitácora del despacho; dentro está Descargar PDF. Bajo la compañía, cada acta dice de dónde sale o a dónde va: Desde FLIT · entrega programada, Desde FLIT · paquetería con la transportadora y la guía, Desde FLIT · lo recogió un tercero o A FLIT. En las actas que van a la compañía, debajo aparece la dirección de entrega con su municipio; si la entrega salió sin dirección, dice Sin dirección de entrega. Lo que va directo del organismo a la compañía sale con la dirección predeterminada de su libreta (Configuración › Direcciones de entrega); si la compañía no tiene una, sale sin dirección: nunca se toma la de su ficha. Entregas en curso con una entrega programada desde FLIT por despachar y las actas en ruta, con sus acciones Ver, Despachar, Anular programación y Devolver En un acta Generada, pulse Despachar. La ventana Despachar el viaje dice qué lleva, dónde se entrega y cuándo se programó, y trae elegido el mensajero de la programación: cámbielo si se lo lleva otro (Operaciones ve agrupados Mensajeros de FLITO y, si el acta tiene proveedor, los mensajeros de ese proveedor con su nombre; un proveedor ve solo los suyos). Pulse Despachar a (el mensajero): queda registrado con su usuario y la hora, sin firma. Un acta sin viaje registrado se despacha como antes, con Firmar y despachar: en la ventana Firmar entrega y despachar elija el Mensajero, escriba si quiere el Nombre de quien entrega, trace la Firma de quien entrega y pulse Firmar y despachar. Lo que sale de FLIT lo despacha Operaciones de FLITO: un proveedor no ve Despachar en esas actas. Ventana Despachar el viaje con lo que lleva, la dirección de entrega, la hora de la programación y el mensajero elegido Si el receptor no recibió un acta Despachada, pulse Devolver, escriba el Motivo (obligatorio) y pulse Confirmar. Mientras una entrega programada desde FLIT siga Generada, Anular programación la deshace: escriba el Motivo de la anulación (obligatorio) y pulse Anular programación; los documentos vuelven a En FLIT y el mensajero recibe el aviso. Cuando la transportadora entregue lo que salió por paquetería, pulse La transportadora entregó en esa acta y Confirmar entrega: los documentos quedan entregados a la compañía, con su usuario y la hora; si la transportadora los trae de vuelta, pulse Devolver en esa acta y vuelven a En FLIT. Ese Devolver de paquetería solo lo ve quien tenga la función Operar actas asignadas a otro mensajero. Por debajo de cierto ancho de pantalla, la tabla de trámites y las de Entregas se ven como tarjetas, con las mismas acciones. Cuando el viaje a FLIT ya está en ruta, quien tenga la función Recibir en FLIT ve Recibir en «En camino» en esa fila de Entregas (En ruta): lo lleva a la etapa En camino, donde se confirma la recepción del mensajero (paso 8), sin firma. En Mi ruta, la llegada a FLIT se sigue firmando con Firmar llegada. Un proveedor no recibe en FLIT: lo confirma Operaciones de FLITO. La entrega al cliente sigue pidiendo nombre, cédula y firma. Si tiene la función de resolver trámites, verá en Hoy la tarjeta Licencias pendientes de trámite con el número de licencias que esperan: Ver licencias pendientes abre la bandeja y Volver a Hoy lo regresa. Si usted no ve la recogida del día, Hoy abre directamente la bandeja. Son licencias que el mensajero recogió sin saber a qué trámite pertenecen; la más antigua aparece primero (pulse Antigüedad para invertir el orden). Busque por placa o filtre por Con firma / Sin firma y pulse Elegir trámite: elija el trámite al que pertenece la LT (no viene ninguno marcado), pulse Continuar, lea qué pasará con el acta y pulse Asignar trámite. Si la LT ya tiene la firma del organismo, entra al acta de la compañía con esa misma firma; si no, entrará al acta cuando el organismo firme. En Configuración › Motivos de viaje (antes, Motivos de llegada; solo aparece para quien tenga esa función asignada en Roles y permisos) está la lista de por qué un documento pasa por FLIT y por qué se cobra un viaje adicional. La columna Se usa dice dónde se ofrece cada motivo: Al pasar por FLIT, En viajes adicionales o En los dos. Pulse Nuevo motivo, escriba el Nombre, marque en Dónde se usa al menos un lugar y pulse Crear motivo: queda al final de la lista. Editar cambia el nombre y dónde se usa; Subir y Bajar dejan el orden en que se ofrecen; el menú ⋮ permite Desactivar o Activar. Filtre con Todos, Activos o Inactivos. Los que llevan Del sistema los pone FLITO solo y no se cambian. Un motivo no se elimina: lo ya registrado conserva el suyo. Motivos de viaje, en Configuración, con la lista en orden, dónde se usa cada motivo, su estado y las acciones Subir, Bajar, Editar y el menú de fila En Configuración › Direcciones de entrega (solo aparece para quien tenga la función de ver las direcciones de entrega) elija la Compañía: verá sus direcciones, con la predeterminada arriba, la dirección, el municipio, las indicaciones y el contacto. Un proveedor solo ve sus compañías y, si tiene una, viene elegida; si la compañía tiene la logística apagada, ve sus direcciones pero no puede cambiarlas. Con la función de gestionarlas, pulse Agregar dirección, escriba el Alias, la Dirección y el Municipio (y, si quiere, las Indicaciones, el Contacto y el Teléfono del contacto) y pulse Guardar dirección. Editar cambia una dirección; el menú ⋮ trae Marcar como predeterminada y Desactivar. Una compañía guarda hasta 50 direcciones; una dirección no se borra, se desactiva, y las entregas que ya salieron conservan la dirección con la que salieron. Lo mismo está en Clientes y proveedores, en la ficha de la compañía. Configuración › Direcciones de entrega con la compañía elegida y su tabla de direcciones, la predeterminada arriba La campana de la barra superior cuenta los avisos que usted no ha visto: cuando se cierra una OT, llega algo a FLIT, se firma una entrega o algo pasa de su plazo (a un proveedor, lo de su proveedor). Púlsela para ver Avisos sin ver: pulse un aviso para ir a la etapa donde está; Marcar como visto lo quita de la lista y Marcar los N como vistos, todos. Ver todos los avisos abre la bitácora de los Últimos 90 días, vistos o no, con Ver más. Un usuario de una compañía no tiene campana. La etapa Cuenta tiene dos vistas (como Entregas): Muro de la cuenta y Mes del proveedor. Quien solo ve el mes (por ejemplo, Financiera) entra directo al mes, sin la tira de etapas ni Configuración. En el Muro de la cuenta están los trámites entregados y aprobados, uno por fila, y si entran a la cuenta de logística. Filtre con Todos, Entregados, Aprobados, No entran o Ya entran (cada uno con su cantidad) y elija en Periodo los Últimos 30 días, 60 o 90. Bajo Compañía se lee si la logística está prendida o apagada. En la cuenta dice Ya entra, Ya entra · agregada (con quién la agregó y cuándo) o No entra, con el motivo: Logística apagada, Aprobado antes de habilitar la logística, Cerrado por depuración o Sin compañía. La columna Viajes adicionales (si usted puede verlos) resume cuántos hay, el total cobrado al cliente, el último motivo y quién lo hizo; si el trámite está liquidado o facturado, un candado lo dice ahí. Para que entre un trámite que no entra solo, escriba la Placa en Agregar una placa a la cuenta y pulse Agregar a la cuenta. Si la placa tiene varios trámites por fuera de la cuenta, una ventana le pide elegir uno. El trámite queda en la tabla como Recién agregada y sus documentos aparecen en Hoy; si su compañía no tiene proveedor de logística, un aviso dice que quedan bloqueados hasta que se le asigne uno. En el menú ⋮: Ver viajes adicionales abre el detalle (pasos 14 a 16); Registrar viaje adicional… abre la misma ventana del detalle (si el trámite no entra, está liquidado o facturado, la opción se ve y dice por qué); Quitar de la cuenta… solo en lo agregado a mano — no se puede si sus documentos ya salieron a recogida o si tiene viajes adicionales (quítelos primero). Si la compañía tiene la logística apagada, al liquidar el trámite se cobra su logística solo si está agregado. Si ya estaba liquidado, agregarlo o quitarlo no cambia lo liquidado, y un aviso se lo dice: para que el cobro cambie hay que reversar la liquidación en Reporte de costos (Reversar…) y volver a Liquidar; si ya está Facturado, no se puede reversar. Muro de la cuenta con el campo Placa, los filtros con su cantidad, el periodo y la tabla de trámites con los que entran, los que no y su motivo En Cuenta › Mes del proveedor elija el Mes (los últimos 12) y el Proveedor. Es solo de consulta: ve Cobrado a clientes (lo que se les cobra a las compañías por los viajes adicionales de ese proveedor en ese mes, no lo que se le paga al proveedor) y la tabla de placas, trámites, motivos y valores. Debajo, Hechos por terceros tiene su propio total y no se suma al del proveedor. Las líneas con No se cobra no suman al total. Las cifras son del momento en que se cargaron y cambian si se registra o se quita un viaje. Ciclo de una licencia de tránsito: Pendiente de recogida, Registrada cuando el mensajero la escanea, viaje a cliente registrado, Despachada al firmar y despachar, y Entregada con la firma de quien recibe; la novedad y la devolución la dejan Con novedad"
      },
      {
        "ancla": "estados",
        "titulo": "Estados",
        "texto": "Cargando: la tira de etapas se ve; en Todos los trámites aprobados se anuncia Cargando trámites…, en Entregas, Cargando las entregas…, y en la búsqueda de Historial, Buscando la placa…. Con una sola etapa disponible no se pinta la tira. En Viajes adicionales se ve la silueta de la lista mientras llega. En En camino se ve la silueta de las tarjetas mientras carga Recogido, sin viaje; en Todos los viajes se ve la silueta y se anuncia Cargando viajes…. En la Línea de tiempo del detalle se anuncia Cargando la línea de tiempo. Si pierde el acceso a una etapa con la pantalla abierta: Ya no tiene acceso a «Historial». (con el nombre de la etapa) y Se la quitamos de la barra. Vuelva a iniciar sesión si cree que es un error.; la etapa desaparece de la tira. Si abre la dirección de una etapa o de una entrada de Configuración que su rol no tiene, el mismo aviso dice Vuelva a iniciar sesión si cree que es un error. Error: en Todos los trámites aprobados, No se pudieron cargar los trámites. Inténtelo de nuevo. con Reintentar; en Entregas, No pudimos cargar las entregas. Revise la conexión e intente de nuevo. con Reintentar; en Historial, No pudimos buscar la placa. Revise la conexión e intente de nuevo. con Reintentar. Si falla un refresco con datos a la vista, lo que se ve se conserva con el aviso No se pudo actualizar. Si un detalle ya no está disponible: No encontramos este trámite. Revise la lista actualizada. o No encontramos esta acta. Revise la lista actualizada.; sin permiso, No tiene permiso para ver este detalle. Si una acción se rechaza: No se pudo hacer este cambio sobre este registro. Revise la lista actualizada. Si los viajes no cargan, el aviso trae Reintentar. En Recogido, sin viaje: No pudimos cargar lo recogido sin viaje. con Reintentar; sin permiso, la sección sale de En camino con el aviso Ya no tiene acceso a «Recogido, sin viaje». En Todos los viajes: No se pudieron cargar los viajes. Inténtelo de nuevo. con Reintentar; sin permiso, No tiene permiso para ver los viajes. sin Reintentar. Vacío en trámites: No hay trámites aprobados. Sincroniza desde FLIT: los trámites en estado «Aprobado» aparecen aquí a la espera de su licencia de tránsito. Con enlace de compañía: No hay trámites aprobados de su compañía en esta vista. seguido de la misma explicación; con enlace de proveedor, No hay trámites aprobados asignados a su proveedor en esta vista. Si un filtro no deja filas: Ningún trámite coincide con estos filtros. Pruebe otra placa o VIN, o quite un filtro. y Limpiar filtros. En En camino, Recogido, sin viaje solo aparece cuando hay licencias sin viaje. En Todos los viajes, si todavía no hay viajes: Aún no hay viajes. Regístrelos en Viajes: cuando queden registrados, aparecen aquí. Sin la función de registrar viajes: Aún no hay viajes registrados. Cuando los registren, aparecen aquí. Si un filtro no deja filas: Ningún viaje coincide con estos filtros. Pruebe otra placa o quite un filtro. y Limpiar filtros. En Entregas: No hay entregas en curso. con Ver cerradas; en Cerradas · últimos 30 días, No hay entregas cerradas en los últimos 30 días. En Historial, si la placa no tiene trámites: No encontramos trámites de la placa en la logística. En la Línea de tiempo, si no carga: No se pudo cargar el recorrido. Inténtelo de nuevo. con Reintentar. Si la licencia aún no se recogió: Aún no hay recorrido de esta licencia. Lo verá usted aquí cuando el mensajero la recoja en el organismo. Si no tiene movimientos: Esta licencia no tiene hitos registrados. Lo verá usted aquí cuando se registre un movimiento. Si el trámite se cerró en la depuración del histórico, la línea de tiempo lo muestra como Cerrado sin recogida (depuración). Quien no tiene permiso para ver el documento no ve esa sección. Hoy: mientras carga se ve la silueta de la etapa. Si no carga: No pudimos cargar las recogidas. con Reintentar; si falla un refresco con datos a la vista, se conserva lo que se ve con No se pudo actualizar. y Reintentar. Sin nada que recoger: No hay documentos por recoger. (lo que se apruebe aparece al momento); si ya salió todo, No queda nada pendiente.; si un filtro no deja filas, Ningún documento coincide con los filtros. y Limpiar filtros. Antes del primer envío del día: Todavía no ha enviado ninguna. Lo bloqueado trae un aviso: sin proveedor de logística, Ir a Clientes y proveedores (si usted administra clientes); sin organismo, hay que corregir el organismo del trámite. En la ventana del mensajero: Cargando los mensajeros…; si no cargan, No pudimos cargar los mensajeros. con Reintentar; si no sale ninguno, Ningún mensajero disponible para estos documentos.: en la lista salen los usuarios activos del proveedor de logística de cada compañía que pueden entregar actas, y tener entregas pendientes no los quita; pida a un administrador que revise esos usuarios. Si otra persona mandó antes algo de lo que usted tenía marcado, la ventana se cierra y un aviso dice quién lo envió y qué sigue pendiente; si un documento que usted sumó ya lo tiene el trámite en otro estado, el aviso dice No se pudo sumar un documento porque el trámite ya lo tiene en otro estado y cuál. En Configuración › Parámetros y festivos cada sección se anuncia mientras carga (por ejemplo, Cargando los organismos…) y, si no carga, trae su aviso con Reintentar: No pudimos cargar los parámetros., No pudimos cargar los organismos. o No pudimos cargar los festivos. Sin organismos activos verá No hay organismos de tránsito activos. Si el cambio de un organismo no se guarda, el interruptor vuelve a como estaba y un aviso dice que el organismo sigue como antes. Novedades de la ruta no se muestra si no hay ninguna; si no carga, No pudimos cargar las novedades. con Reintentar. Si otra persona ya resolvió una novedad, un aviso lo dice y la lista se actualiza. Lleno: listado con placa, propietario, empresa, secretaría, N.º LT y estado. Un proveedor no ve la columna de propietario, ni en Todos los trámites aprobados ni en las licencias del acta. El filtro En FLIT deja solo las licencias que están en las instalaciones de FLIT; el chip de la fila dice En FLIT. El filtro Pendiente de recogida trae solo lo que logística va a recoger. Sin filtro, una fila también puede decir Lo gestiona el cliente (el cliente recoge la licencia por su cuenta) o Sin recogida (logística no la va a recoger: el trámite se anuló, se aprobó antes de que su compañía tuviera la logística habilitada o se cerró en la depuración del histórico). Licencias pendientes de trámite: sin licencias verá No hay LT esperando trámite…; con un filtro sin resultados, Ninguna LT coincide con tu búsqueda y Limpiar filtros; si no carga, Reintentar. Si la LT no tiene trámites aprobados para elegir, el diálogo dice Aún no hay trámites aprobados de este vehículo para elegir. y solo se puede cerrar. Si otro usuario ya le asignó el trámite, un aviso lo dice y la lista se actualiza. Avisos: si la lista de la campana no carga, No pudimos cargar sus avisos. con Reintentar; sin nada por ver, Todo visto. En la bitácora, sin avisos: No tiene avisos de los últimos 90 días. Cuenta (muro): mientras carga se ve la silueta de la tabla. Si no carga: No pudimos cargar el muro de la cuenta. Revise la conexión e intente de nuevo. con Reintentar; si falla un refresco con datos a la vista, se conserva lo que se ve con No se pudo actualizar. Sin filas, el mensaje dice el periodo (por ejemplo, No hay trámites entregados en los últimos 30 días.): amplíe el Periodo o pulse Ver todos. Al agregar: Escriba la placa., No hay un trámite con esa placa., La placa ya está en la cuenta., No se puede agregar: el trámite no tiene compañía. o No se puede agregar: el trámite se cerró por depuración. Al quitar, si el mensajero ya lo tiene en una recogida: No se puede quitar: sus documentos ya salieron a recogida.; si tiene viajes adicionales: No se puede quitar: el trámite tiene viajes adicionales. Quítelos primero en el detalle del trámite. El aviso de que el trámite ya estaba liquidado y el de que su compañía no tiene proveedor de logística se quedan en la pantalla hasta que pulse Entendido. Cuenta (mes del proveedor): mientras carga se ve la silueta de los dos grupos; los filtros siguen a la vista. Si no carga: No pudimos cargar el mes. Revise la conexión e intente de nuevo. con Reintentar. Si falla solo un grupo, el error va en ese grupo. Sin viajes del proveedor: … no tiene viajes adicionales registrados en … con Elija otro mes u otro proveedor. Sin terceros: Ningún tercero hizo viajes adicionales en … Sin proveedores: No hay proveedores de logística. Despachar el viaje y Firmar entrega y despachar: mientras carga la lista verá Cargando mensajeros…; si no carga, No se pudieron cargar los mensajeros. con Reintentar. Sin mensajeros, el botón queda deshabilitado y Operaciones ve No hay mensajeros disponibles para esta acta. Cree un usuario con rol Mensajero.; un proveedor, Su empresa aún no tiene mensajeros activos. Pídale a Operaciones de FLITO que cree el usuario. Si el elegido dejó de estar disponible: Este mensajero ya no está disponible. Elija otro. Si el viaje ya se despachó o cambió mientras lo revisaba: Este viaje ya se despachó o cambió mientras lo revisaba. Revise la lista actualizada. En camino (lo que viene de los mensajeros y por correo): mientras carga se ve la silueta de la etapa. Si no carga: No pudimos cargar lo que viene en camino. Revise su conexión e inténtelo de nuevo. con Reintentar; si falla un refresco con datos a la vista, se conserva lo que se ve con No se pudo actualizar. Sin nada en camino: Nada en camino a FLIT., con la explicación de cómo llega algo aquí. Si la recepción no se guarda, un aviso lo dice y lo marcado sigue igual para volver a intentarlo. En FLIT: mientras carga se ve la silueta de la etapa. Si no carga: No pudimos cargar lo que está en FLIT. Revise su conexión e inténtelo de nuevo. con Reintentar. Sin documentos: No hay documentos en FLIT. Si un filtro no deja filas: Ningún documento en FLIT con estos filtros. y Quitar filtros. Una entrega lleva hasta 200 documentos: con más marcados, la barra pide desmarcar. En las ventanas, si no cargan los mensajeros: No se pudieron cargar los mensajeros. con Reintentar. Si otro usuario ya programó o sacó algo de lo marcado, la ventana lo dice, eso sale de la lista y nada se guarda. Dirección de entrega (en Programar entrega y en Salida externa): mientras cargan las direcciones de la compañía se ve su silueta y el botón principal espera. Si no cargan: No pudimos cargar las direcciones guardadas. con Reintentar; mientras tanto puede escribir la dirección (viene la de la ficha) o seguir sin dirección, pero no guardarla. Para un proveedor, si la compañía tiene la logística apagada, Guardar para la próxima no aparece. Si la compañía ya tiene 50 direcciones, Guardar para la próxima no se puede marcar y lo explica. Si el alias ya existe: Ya existe una dirección guardada con el alias «…». Cambie el alias o desmarque «Guardar para la próxima». Si la dirección elegida dejó de estar disponible, la lista se recarga y le pide elegir otra. Sin la función de ver las direcciones, la ventana propone la dirección de la ficha. Direcciones de entrega (en Configuración): mientras cargan las compañías o las direcciones se ve su silueta. Sin compañía elegida: Elija una compañía para ver sus direcciones de entrega. Si no cargan las compañías: No pudimos cargar las compañías. Revise su conexión e inténtelo de nuevo. con Reintentar; si no cargan las direcciones: No pudimos cargar las direcciones de entrega. Revise su conexión e inténtelo de nuevo. con Reintentar. Sin direcciones: … todavía no tiene direcciones de entrega., con Agregar dirección si usted puede gestionarlas. Con 50, Agregar dirección queda deshabilitado y un aviso explica que hay que desactivar una. Si un proveedor abre las de una compañía con la logística apagada, lee La logística de esta compañía está apagada: puede ver sus direcciones, pero no cambiarlas. Si pierde el acceso con la pantalla abierta, la entrada sale del menú Configuración y verá Ya no tiene acceso a «Direcciones de entrega». Viajes adicionales (en Configuración, registro por placa): sin placas verá Aún no hay placas en la lista. Pegue o escriba las placas arriba y pulse «Agregar a la lista». Bajo el botón se lee lo que falta para registrar (el motivo, quién hizo los viajes o un valor). Mientras se registra, Registrando N viajes. No cierre ni recargue esta página. Si falla la conexión, No pudimos confirmar el registro. Sus placas siguen en la lista; intente de nuevo: lo ya registrado no se repite. con Reintentar. Viajes adicionales (en el detalle): sin viajes verá Este trámite no tiene viajes adicionales. Si el trámite está liquidado o facturado, un aviso lo dice y la sección es de solo lectura. Si la compañía tiene la logística apagada y el trámite no está agregado a la cuenta (paso 28), verá FLITO no gestiona la logística de este trámite, así que no se le registran viajes. Si la lista no carga: No pudimos cargar los viajes del trámite. Revise la conexión e intente de nuevo. con Reintentar. En la ventana de registro, si la compañía no tiene tarifa de logística o la tiene en $ 0, solo puede elegir Otro valor; sin motivos activos, No hay motivos para viajes adicionales. Active uno en «Configuración › Motivos de viaje».; sin proveedores activos, No hay proveedores de logística activos., y puede elegir Un tercero. Si falla la conexión al registrar, pulse de nuevo Registrar viaje: no quedará repetido. Documentos que se recogen (en Configuración): mientras carga se ve la silueta de la tabla. Si no carga: No pudimos cargar los documentos que se recogen. con Reintentar. Si perdió el permiso: No tiene permiso para gestionar los catálogos de Logística. Sin ningún documento: No hay documentos en el catálogo. Cree el primero con «Nuevo documento». Si un filtro no deja filas, Ver todos. Si el nombre ya existe: Ya existe un documento con ese nombre. Cambie el nombre o edite el que ya está en la lista. Si quitar el último por defecto llega tarde (otra persona cambió la lista): Debe quedar al menos un documento que se recoja por defecto. Recargamos la lista. Motivos de viaje (en Configuración): mientras carga se ve la silueta de la tabla. Si no carga: No pudimos cargar los motivos de viaje. con Reintentar. Si perdió el permiso: No tiene permiso para gestionar los motivos de viaje. sin Reintentar. Sin ningún motivo: No hay motivos de viaje. Cree el primero con «Nuevo motivo». Si un filtro no deja filas, Ver todos. Si no marca dónde se usa: Marque al menos un lugar. Si el nombre ya existe, en la ventana: Ya existe un motivo de viaje con ese nombre. Cambie el nombre o edite el que ya está en la lista."
      },
      {
        "ancla": "que-no-hace",
        "titulo": "Qué no hace",
        "texto": "A un proveedor no le ofrece la tarjeta Licencias pendientes de trámite, Viajes adicionales, Motivos de viaje, Recibir en «En camino», Salida externa ni La transportadora entregó, aunque su rol tenga esas funciones, ni le deja despachar lo que sale de FLIT; en Configuración, los parámetros de la recogida los ve sin poder cambiarlos. No es Mi ruta: el Administrador no escanea LT en el organismo desde aquí. Todos los viajes, en Entregas, solo consulta viajes; la entrega en campo sigue en Mi ruta. No despacha SOAT ni impuestos, ni Factura, ni hace emisión electrónica. No crea el trámite: el origen es la sincronización en Gestión Trámites (o + Trámite demo en pruebas). En Hoy no se quita un documento de la lista: lo que no se marca sigue pendiente para la siguiente recogida. Lo bloqueado no se manda a recoger hasta que su compañía tenga proveedor de logística o su trámite tenga organismo, y una recogida que el mensajero ya empezó no se cambia ni se libera. Hoy no muestra al propietario. Una compañía en autogestión de logística no aparece como trabajo de recogida de FLITO, salvo los trámites que usted agregue en Cuenta con su placa. Cuenta no prende la logística de una compañía ni busca una placa dentro de la tabla, y solo quita lo que se agregó con su placa: lo que entra solo no se quita desde ahí. Para el recorrido de una placa use Historial. Los viajes adicionales no aparecen en el acta ni en su PDF: su costo se consulta en Finanzas (Reporte de costos). Ver, registrar o quitar viajes adicionales, y ver Recogido, sin viaje, requiere que el administrador le haya asignado esas funciones en Roles y permisos. Sin precio del destino elegido no se registra ese viaje: el precio lo fija Finanzas en Tarifas. Si falta solo el de FLIT, el viaje a cliente sí se puede registrar. Las salidas desde En FLIT al cliente necesitan el precio Entrega de FLIT a cliente; los envíos desde FLIT registrados antes de ese cobro quedan sin costo. Los motivos de viaje no se eliminan: se desactivan y lo ya registrado conserva el suyo. Ver Motivos de viaje en Configuración exige que el administrador asigne esa función en Roles y permisos. Los avisos no se borran: Marcar como visto los saca de la campana, y la bitácora guarda los de los últimos 90 días."
      }
    ]
  },
  {
    "clave": "flito_logistica_ruta",
    "permiso": "flito_logistica_ruta",
    "etiqueta": "Mi ruta",
    "resumen": "Paradas de recogida y entregas asignadas al mensajero.",
    "version": "2.15",
    "fecha": "2026-12-14",
    "palabrasClave": [
      "mi ruta",
      "paradas",
      "recogidas",
      "entregas",
      "viajes",
      "mensajero",
      "sin señal",
      "en flit",
      "avisos",
      "notificaciones",
      "campana"
    ],
    "consultas": [
      "qué entregas tengo asignadas",
      "cómo marco una recogida como hecha",
      "cómo cierro una parada",
      "qué pasa si no tengo señal",
      "qué significa el aviso en flit en una recogida",
      "cómo recibo mis paradas en el celular",
      "cómo activo los avisos de mi ruta",
      "dónde veo la dirección de una entrega",
      "cómo llamo al contacto de la entrega",
      "qué hago con un viaje a FLIT",
      "qué significa recoger en FLIT y entregar"
    ],
    "secciones": [
      {
        "ancla": "que-es",
        "titulo": "Qué es",
        "texto": "Pantalla de campo del Mensajero: recoger en cada organismo los documentos de las paradas que le manda Operaciones, cerrar la parada con la firma de quien entrega y llevar lo recogido firmado a la compañía o a FLIT. Con señal envía al momento; sin señal guarda los cambios en el celular y los envía solos al recuperarla."
      },
      {
        "ancla": "para-quien",
        "titulo": "Para quién",
        "texto": "Quien tenga el permiso de Mi ruta; de partida, el Mensajero (se reparte desde Roles y permisos). También el mensajero de un proveedor de logística, si su proveedor presta ese servicio. El Administrador despacha desde Logística; no usa esta vista como consola. Para marcar documentos y cerrar paradas hace falta además el permiso de confirmar recogidas; sin él, la pantalla muestra las paradas y lo avisa."
      },
      {
        "ancla": "como-se-entra",
        "titulo": "Cómo se entra",
        "texto": "En la barra de navegación al pie de la pantalla, pulse Operaciones y, en el panel que se abre, el ítem Mi ruta. (Visible para quien tenga el permiso de Mi ruta; de partida, el Mensajero.) En tableta o teléfono no hay barra al pie: pulse el botón de menú de la barra superior y abra la opción en el menú lateral. También puede pulsar Ctrl + K (Command + K en Mac) y escribir «mi ruta»."
      },
      {
        "ancla": "pasos",
        "titulo": "Pasos",
        "texto": "En Para recoger, cada tarjeta es una parada: el organismo, el número de la recogida con la hora en que se la mandaron y el avance (Por empezar · N documentos, En curso · N de M marcados o Falta cerrarla). Las que faltan por cerrar van primero. Toque la tarjeta para abrir la parada. Para recoger con dos paradas, una en curso y otra por empezar, y debajo las entregas En la parada, marque cada documento (licencia de tránsito o placa) cuando se lo entreguen: La recogí o No estaba. No hace falta escanearlo, y puede cambiar la marca mientras la parada siga abierta. Si le entregan una licencia que no está en la lista, pulse Agregar uno que no está en la lista, escriba la placa, revise el vehículo y pulse Agregar a la parada (con 9 documentos o más aparece Buscar placa; si la placa no está en la lista, el botón Agregar con esa placa lleva al mismo paso). La fila nueva dice qué pasó: Agregada, Sin trámite (va con la firma, sin acta; llévela a FLIT) o No entró (ya se había recogido antes: guárdela aparte y llévela a FLIT). Parada con una licencia recogida y otra con los botones La recogí y No estaba Pulse Continuar al cierre. Si quedan documentos sin marcar, la pantalla pregunta si no estaban: Sí, no estaban los devuelve a pendientes para otra recogida y Volver a marcar regresa a la parada. En Cerrar la parada, A dónde va cada compañía muestra un grupo por compañía: Va a FLIT, o Va directo a la compañía con Pasarlos por FLIT (elija el motivo y, si quiere, escriba una nota; Llevarlos directo lo deshace). Escriba el Nombre completo de quien entrega en el organismo, haga que firme en Firma y pulse Cerrar la parada: el equipo pide la ubicación. Una firma sirve para todas las actas, una por compañía, y no se pide cédula; si no recogió nada ni agregó una Sin trámite, la parada se cierra sin firma, y si al cerrar el sistema encuentra algo por firmar que la pantalla no mostraba, le pide la firma ahí mismo. Verá Parada cerrada y lo que va directo a la compañía queda en Entregas, con la dirección predeterminada de la compañía (si no tiene una guardada, sale sin dirección). Cerrar la parada con el resumen, el destino de cada compañía y la firma de quien entrega En Entregas, cada viaje para llevar a la compañía es una tarjeta con la empresa, sus licencias y la dirección (dirección y municipio; si no la tiene, Sin dirección de entrega. Llame a la compañía y confirme dónde entregar.). Lo que sale de FLIT lleva el rótulo Desde FLIT. Una entrega que FLIT le programó y que aún está en FLIT aparece como Recoger en FLIT y entregar: Pase por FLIT a recogerlas. Cuando se las entreguen allí, aquí aparece «Entregar». No tiene botones: cuando le entregan los documentos en FLIT, la tarjeta pasa a ser una entrega con Entregar. Un viaje con destino FLIT lleva el rótulo A FLIT y dice Esperando confirmación de FLIT: entregue las licencias en la recepción de FLIT, que confirma que llegaron; usted no firma nada. En esa tarjeta solo está Devolver el viaje. En un viaje a la compañía pulse Entregar: el paso sustituye el listado. Arriba, Dónde entregar muestra la dirección, el municipio y las indicaciones con las que salió la entrega; Abrir en mapas la abre en la aplicación de mapas del celular (solo con la dirección y el municipio), y si la entrega trae contacto verá su nombre y Llamar al (teléfono), que marca desde el celular. Debajo, el número de licencias dice si salen desde FLIT o directo del organismo. Paso de entrega con Dónde entregar: la dirección, el municipio y las indicaciones, Abrir en mapas, el contacto con Llamar al y las licencias desde FLIT En Licencias de este viaje deje sin marcar las que entrega; marque las que NO entrega. Capture Nombre de quien recibe, Cédula de quien recibe (solo números, 5 a 12 dígitos) y Firma de quien recibe; si quiere, Adjuntar foto (opcional). Pulse Confirmar entrega: el equipo pide la ubicación. Si marca todas las licencias, Confirmar entrega se apaga y aparece Devolver el viaje. Paso de entrega con las licencias, nombre y cédula de quien recibe, firma trazada y el botón Confirmar entrega Si quien recibe no toma el viaje, pulse Devolver el viaje en la tarjeta, escriba el Motivo (obligatorio) y pulse Devolver el viaje. Sin señal puede seguir marcando y cerrando: arriba verá Sin señal · N cambios por enviar. Se envían solos al recuperar la señal., cada documento marcado dice Sin enviar: se envía al recuperar la señal. y una parada cerrada sin señal queda como Cierre sin enviar. Con señal y cambios pendientes, pulse Enviar ahora para no esperar. Si una parada tiene cambios por enviar, lo nuevo que marque en ella también queda Sin enviar y sale detrás, en el orden en que lo hizo; al cerrarla, primero se envían esos cambios. Si intenta cerrar sesión con cambios sin enviar, la pantalla le avisa que se borran: pulse Cancelar y envíelos antes. Aviso Sin señal con un cambio por enviar y una licencia marcada Sin enviar Si Operaciones u otro mensajero cambió algo mientras usted marcaba (otro registró esa licencia, ya se había recogido, la licencia cambió de parada, la parada ya no está en su ruta), aparece Cambios que no se guardaron con una tarjeta que explica qué pasó y qué hacer: Entendido, Abrir la parada, Agregarla a la parada, No la tengo o Reintentar, según el caso. Con señal, si la licencia cambió de parada justo mientras la marcaba, la parada se actualiza y el aviso del pie se lo dice hasta que vuelva a marcar o salga de la parada. Para recibir sus paradas y entregas en el celular aunque no tenga FLITO abierto, en la tarjeta Reciba sus paradas en el celular, debajo de Cambios que no se guardaron, pulse Activar avisos y acepte el permiso que le pide el celular. El aviso solo dice dónde recoger y cuántos documentos son: nunca placas ni datos de personas. Ahora no oculta la tarjeta; al final de Mi ruta, la línea Avisos apagados en este celular · Activar avisos los activa cuando quiera, y Avisos activos en este celular · Desactivar los apaga. En iPhone, los avisos llegan solo si abre FLITO desde su ícono en la pantalla de inicio: la tarjeta le explica cómo agregarlo. La campana de la barra superior muestra los mismos avisos: púlsela para ver Avisos sin ver y vaya a Mi ruta desde el aviso. Recoger sin parada, al final de la pantalla, es solo para licencias que le entregan en un organismo donde no tiene parada. Pulse Escanear licencia (o Escanear otra licencia) y apunte al código de barras del reverso: acerque la licencia hasta que el código llene de lado a lado el recuadro blanco, manténgala quieta y derecha, y deje debajo del código, dentro del recuadro, el número que empieza por LT. Si el código no es de una licencia, verá Ese código no es de una licencia de tránsito. Apunte al código de barras del reverso de la licencia. Si no hay cámara o el código no se lee, pulse Ingresar a mano y escriba la Placa, el N.º de licencia de tránsito (frente) y el N.º de sustrato (reverso), que siempre empieza por LT; al escribir la placa aparece Confirme que es el vehículo, y si dice No se encontró un trámite para esta licencia, no se puede agregar. Pulse Agregar licencia. Cada tarjeta muestra el estado: Lista, Con novedad, Ya registrada, Sin trámite (debajo, Revise los datos o quite esta licencia.), Pendiente de trámite o Sin validar (sin señal); las ingresadas a mano llevan A mano. Si la placa tiene varios trámites, se abre ¿A cuál corresponde esta licencia?: toque el que corresponda, No sé cuál: dejar pendiente (solo con ese permiso) o Cancelar (quitar esta licencia). Pulse Continuar a la firma (N), escriba Nombre y Cédula del funcionario del organismo, haga que firme y pulse Confirmar recogida (necesita señal); se genera un acta por compañía. Si el funcionario no puede firmar, Confirmar sin firma deja las licencias con el acta pendiente de firma; luego pulse Firmar acta. Mis recogidas muestra arriba las licencias Pendientes de firma (con En FLIT si ya están en las instalaciones de FLIT): márquelas y pulse Firmar N licencias; las ya firmadas muestran Firmada. Recorrido del mensajero: abrir la parada, marcar cada documento con La recogí o No estaba, cerrar la parada con la firma de quien entrega y, en la compañía, entregar con la firma de quien recibe o devolver el viaje; sin señal los cambios quedan en el celular y se envían solos"
      },
      {
        "ancla": "estados",
        "titulo": "Estados",
        "texto": "Cargando: el encabezado Mi ruta se ve, con las tarjetas de Para recoger y de Entregas en gris mientras llega la ruta. Error: si la ruta no carga, No pudimos cargar su ruta. con Reintentar, en lugar de las paradas y las entregas; lo que ya marcó en el celular no se pierde. Si su usuario perdió el acceso: Su usuario ya no tiene acceso a Mi ruta. Pídale a Operaciones de FLITO que lo revise., sin reintento. Si al entregar o devolver el viaje ya no es suyo: Este viaje ya no está en su ruta. Revise la lista actualizada. y la lista se recarga. Si su sesión se cerró con cambios sin enviar, un aviso le pide iniciar sesión para enviarlos. Vacío: No tiene paradas por recoger. Cuando Operaciones le mande una recogida, aparece aquí. y No tiene viajes para entregar. Cuando le despachen un viaje o le programen una entrega desde FLIT, aparece aquí. Avisos: mientras se activan, Activando… Acepte el permiso que le pide el celular.; sin señal, Necesita señal para activar los avisos.; si no se activan, No pudimos activar los avisos con Reintentar. Si el celular los bloqueó, Los avisos están bloqueados en este celular con los pasos para permitirlos y Ya los permití; si siguen bloqueados, Siguen bloqueados. Revise los pasos e inténtelo de nuevo. Si el navegador no los admite, Este navegador no puede mostrar avisos; en un iPhone sin actualizar, Su iPhone necesita una actualización para recibir avisos. Al activarlos o desactivarlos, un aviso lo confirma: Avisos activados en este celular. o Avisos desactivados en este celular. Lleno: las paradas por recoger y los viajes por entregar. Sin señal, si abre Mi ruta en el mismo día, verá la ruta guardada en el celular con su hora; las entregas se ven con señal."
      },
      {
        "ancla": "que-no-hace",
        "titulo": "Qué no hace",
        "texto": "No crea paradas ni elige mensajero: las recogidas las manda Operaciones desde Logística. No lista todos los trámites de Operaciones: usted no elige el trámite de una parada; el cruce es por placa. No gestiona SOAT, impuestos ni comparendos. De partida, el Auditor y el Administrador no tienen el permiso de Mi ruta (el Administrador opera la consola Logística); el Administrador puede repartirlo desde Roles y permisos. Los avisos del celular se activan en cada celular por separado; al cerrar sesión, ese celular deja de recibirlos."
      }
    ]
  },
  {
    "clave": "soat",
    "permiso": "flito_soat",
    "etiqueta": "SOAT",
    "resumen": "Cola de pólizas del proveedor.",
    "version": "1.30",
    "fecha": "2026-12-23",
    "palabrasClave": [
      "SOAT",
      "pólizas",
      "factura",
      "VIN",
      "prenda"
    ],
    "consultas": [
      "cómo solicito un SOAT",
      "cuándo pasa un SOAT a pagado",
      "cómo cargo la factura del SOAT",
      "qué hago si el comprobante del SOAT tiene contraseña",
      "el nombre del archivo es la contraseña del PDF"
    ],
    "secciones": [
      {
        "ancla": "que-es",
        "titulo": "Qué es",
        "texto": "Cola FLITO de adquisición del SOAT. El SOAT se ancla al VIN y solo pasa a Pagado cuando usted carga una factura validada. Esta es la cola con rótulo SOAT en Operaciones. No es el módulo legado de pólizas."
      },
      {
        "ancla": "para-quien",
        "titulo": "Para quién",
        "texto": "Proveedor (ve Solicitado y Pagado de su cartera; nunca los Pendiente). Administrador (ve toda la cola, envía al gestor y puede asumir por contingencia). Auditor (de partida, solo lectura: Solo lectura · Auditoría observa, no ejecuta acciones.). Lo que cada uno puede hacer lo dan las funciones que el Administrador reparte en Roles y permisos; los perfiles de arriba son el reparto de partida. Cliente (usuario de una compañía: ve únicamente los SOAT de su compañía. Si su compañía tiene disponible el SOAT sin trámite, además puede solicitar el SOAT de un vehículo que todavía no tiene trámite en FLIT; no envía al gestor ni carga facturas). El proveedor al que salen las solicitudes de SOAT sin trámite de cada compañía (o Sin proveedor, que deja la opción cerrada) se elige en Clientes y proveedores, en la columna SOAT sin trámite."
      },
      {
        "ancla": "como-se-entra",
        "titulo": "Cómo se entra",
        "texto": "En la barra de navegación al pie de la pantalla, pulse Operaciones y, en el panel que se abre, el ítem SOAT. En tableta o teléfono no hay barra al pie: pulse el botón de menú de la barra superior y abra la opción en el menú lateral. También puede pulsar Ctrl + K (Command + K en Mac) y escribir «SOAT»."
      },
      {
        "ancla": "pasos",
        "titulo": "Pasos",
        "texto": "Filtre con las pastillas de estado (cada una lleva su ícono) Todos, Por validar, Pendiente, Solicitado, Con novedad, Pagado o Descartadas. El Proveedor no ve Todos ni Pendiente, y tampoco Por validar ni Descartadas. Por validar reúne las solicitudes que se guardaron porque el RUNT no respondió: todavía no llegan al gestor. Descartadas reúne las que el RUNT no dejó continuar; solo se ven en su pastilla. En Todos, la primera página muestra arriba las solicitudes por validar y debajo la cola de siempre. En esas dos pastillas no está Exportar a Excel ni aplican los filtros de Filtros: se busca por VIN o documento en el buscador. Si su usuario tiene la función de reintentar la consulta al RUNT (de partida, solo el Administrador; se reparte desde Roles y permisos), cada solicitud por validar trae el botón Reintentar consulta, en la fila y en su detalle. Mientras consulta, esa fila dice Consultando… y el resto de la cola sigue disponible; en el detalle, la ventana no se cierra hasta que termine. Hay tres desenlaces, cada uno con un aviso: si el RUNT responde y no hay impedimento, la solicitud pasa a Solicitado, sale de Por validar y aparece en la cola normal (si el SOAT actual vence pronto, el aviso le da la fecha y el detalle muestra la tarjeta Este vehículo todavía tiene SOAT activo); si el vehículo ya tiene SOAT vigente, el RUNT no tiene ese VIN o el VIN ya tenía otra solicitud, queda en Descartadas; y si el RUNT sigue sin responder, sigue por validar y puede intentar más tarde. Si otra persona ya la resolvió, el aviso dice Esta solicitud ya había cambiado de estado. La lista se actualizó. Bajo las pastillas de estado está la fila de Filtros, la misma de Gestión Trámites: el acordeón Filtros (con un número que dice cuántos filtros tiene puestos), el buscador (placa, VIN o comprador), las Vistas rápidas —Listos para enviar y Sin gestión, que aplican de un clic los filtros más usados; el Cliente no las ve— y, al final, Columnas, que elige qué columnas muestra la tabla (por ejemplo Concesión o Propietario) y guarda sus vistas. Lo que elija ahí solo cambia lo que se ve en pantalla: no cambia lo que trae Exportar a Excel. Pulse Filtros para desplegarlo: cada filtro lleva su rótulo encima y se abre con un clic —Compañía, Concesión (solo las compañías madre, con Sin concesión (independientes)), Organismo, Proveedor, Gestiona (Cualquiera, Operaciones o Un proveedor), Vigencia del SOAT (Vencido, Sin SOAT en el RUNT o Sin verificar) y los rangos de fechas Creado en FLITO, Solicitado y Pagado—, Prenda (Todos, Sí, No) y debajo está la casilla Solo sin gestión. Se aplican en el momento, sin botón «Aplicar». Lo que tenga puesto aparece abajo, en Aplicados, como un chip que se quita con su ✕; Limpiar filtros los quita todos. Concesión filtra las filas y no acota Compañía. En la columna Concesión, la compañía que es la cabeza de la concesión muestra —; solo sus compañías hijas muestran el nombre de la concesión. Filtrar por una concesión sigue trayendo la cabeza y sus hijas. Las fechas del trámite en FLIT ya no son una columna de la tabla: están en el detalle, como Trámite creado y Trámite aprobado. Cola SOAT con las pastillas de estado, el buscador, Filtros y las vistas rápidas; arriba de la tabla, una solicitud Por validar con Reintentar consulta Para llevarse la cola a Excel, pulse Exportar a Excel en el encabezado, junto a la acción principal de la cola (Cargar comprobantes de SOAT (masivo) o, para el Cliente, Solicitar SOAT). El archivo trae el conjunto filtrado completo, no solo la página que está viendo ni las filas que haya marcado. Mientras se genera, el botón dice Preparando el archivo…; al terminar, un aviso le confirma el nombre del archivo descargado, le recuerda que El Excel incluye la columna Prenda. (Sí o No, nunca un dibujo) y se quita con Cerrar el aviso. Si el filtro trae más filas de las que admite un archivo, no se descarga nada: verá un aviso pidiéndole acotar la búsqueda. Esta acción solo la ve quien tiene la función de exportar a Excel (de partida, el Administrador y el proveedor; se reparte desde Roles y permisos). Si su usuario tiene la función de exportar datos de pago (de partida, solo el Administrador; se reparte desde Roles y permisos), verá junto al botón la casilla Incluir datos de pago y trazabilidad: márquela y el archivo añadirá al final, después de las columnas del vehículo y el titular, el estado, la fecha de solicitud, la fecha y el valor del pago, el número de póliza, el gestor, el motivo de la novedad, la vigencia frente al RUNT, la fecha de creación y la de carga del comprobante. Las celdas de pago van vacías mientras el SOAT no esté pagado. Sin la casilla, o sin esa función, el archivo es el de siempre. Los usuarios con enlace (compañía, proveedor u organismos) no ven esta casilla: es de uso interno. Marque las filas que necesite. La columna de casillas aparece si su usuario puede descargar soportes o enviar al gestor; ya no se limita a las Pendiente. Como Administrador, elija Enviar a (Gestionado por Operaciones o un proveedor; solo se ofrecen los activos que prestan SOAT) y pulse Enviar al gestor o Enviar a Operaciones. Esas acciones siguen aplicando solo a las filas que ya las admitían, y el botón se lo dice: si marcó ocho filas y tres son enviables, verá Enviar al gestor (3 de 8) y se envían esas tres. Mientras hay filas marcadas, la barra de selección queda fija arriba al desplazarse, y Quitar selección las desmarca todas. Al enviar, un aviso le confirma cuántos SOAT se enviaron; si algo falla, el aviso le dice qué pasó y la selección se conserva para que pueda reintentar. Barra de selección fija con tres filas marcadas, el selector Enviar a y los botones Enviar al gestor y Descargar soportes con la cuenta 1 de 3 Para bajar varios comprobantes a la vez, marque dos o más filas y pulse Descargar soportes. Solo se descargan los SOAT Pagado, que son los que tienen comprobante: si marcó cuatro filas y tres están pagadas, verá Descargar soportes (3 de 4) y se bajan esas tres. Con una sola fila marcada, o sin ninguna pagada, el botón aparece deshabilitado y le dice por qué. Obtendrá un ZIP con un PDF por SOAT, nombrado con la placa (por ejemplo, ABC123.pdf). Mientras se prepara, el botón dice Preparando el archivo…. Si lo marcado pesa más de lo que admite una descarga, marque menos filas y repita. Esta descarga solo la ve quien tiene la función de descargar soportes (de partida, el Administrador y el proveedor; el Administrador puede concederla desde Roles y permisos). Para un solo SOAT no hace falta marcarlo: pulse el icono de descarga de su fila, junto a Ver, y se guarda el comprobante con el nombre de la placa (por ejemplo, ABC123.pdf). En una fila que aún no está Pagado el icono aparece en gris y le dice Disponible cuando el SOAT esté pagado. Si la descarga falla, un aviso que puede cerrar le dice qué pasó y, cuando tiene sentido volver a intentar, le ofrece Reintentar; si sale bien, no hay aviso: el navegador ya se lo muestra. En una fila, pulse Ver. El detalle se abre en una ventana más ancha que alta, con el título SOAT y el estado al lado. A la izquierda queda lo que se consulta: el motivo de la novedad o el aviso de solo lectura, la sección Comprobante con los enlaces Ver soporte y Descargar comprobante, y los Documentos adicionales. A la derecha, el bloque Datos lleva arriba sus acciones (Cargar comprobante de SOAT, Rechazar o Reactivar), luego el vehículo con su placa y los datos del trámite; debajo siguen Compradores, Corregir el caso e historial. La placa de una moto se ve en amarillo más naranja y la de un vehículo de servicio público en blanco; el tipo de servicio también se dice en texto junto al VIN. En un teléfono, la ventana ocupa toda la pantalla y se lee de arriba abajo. En adquisición, Cargar comprobante de SOAT (un archivo) o, desde el encabezado, Cargar comprobantes de SOAT (masivo), que solo aparece si su usuario tiene la función de carga masiva de facturas (se reparte desde Roles y permisos). Sueltos caben hasta 150 archivos; dentro de un ZIP, hasta 300, y cada archivo puede pesar hasta 15 MB. Al elegir un ZIP, FLITO lo abre en su computador y le dice cuántos comprobantes trae: el peso que ve (N archivos · X MB de 250 MB) es el de lo que va a subir, no el del ZIP comprimido. Lo que no sea PDF ni imagen se ignora y se lo dice. Si el ZIP está dañado, tiene contraseña o no trae comprobantes, no se envía nada. Y si un archivo del ZIP resulta pesar más de lo que el ZIP decía, FLITO para ahí y se lo dice: lo que ya subió se queda. FLITO sube los comprobantes de 5 en 5 y le muestra por cuál va. Si un comprobante en PDF viene protegido con contraseña, FLITO no lo guarda sin ella. Muchas aseguradoras usan como contraseña el nombre del archivo, y FLITO puede probarlo por usted. En la carga de un archivo, igual que en la masiva, la primera subida no prueba nombres: un PDF sin contraseña se carga directo. Si el PDF tiene contraseña, verá Este PDF está protegido con contraseña. con la casilla Usar el nombre del archivo como contraseña, marcada por defecto: pulse Cargar con contraseña y FLITO intenta abrirlo con su nombre y algunas variantes cercanas. Si el archivo no usa su nombre como contraseña, desmarque la casilla, escriba la contraseña en el campo que aparece y pulse Cargar con contraseña; o Cancelar para dejarlo. Si el nombre no lo abre, la casilla queda desmarcada con El nombre del archivo no abre este PDF. Escribe la contraseña. y el campo listo para escribirla. En la carga masiva, la primera subida no prueba nombres: los PDF con contraseña salen como Protegidos con contraseña y debajo aparece una fila por archivo con la casilla Usar el nombre, marcada por defecto, y arriba Usar el nombre como contraseña, que marca o desmarca todas a la vez. Deje marcados los que usan su nombre como contraseña; en los demás desmarque la casilla y escriba su contraseña en el campo Contraseña (cada archivo puede tener la suya). Pulse Reintentar con contraseña: solo se reenvían los archivos marcados o con contraseña escrita. Si el nombre no abre un archivo, su fila vuelve desmarcada con El nombre del archivo no abre este PDF. Escribe la contraseña.; si la contraseña no es la correcta verá La contraseña no abre este PDF. y puede volver a intentarlo. FLITO guarda el comprobante ya sin contraseña, así que después se ve y se descarga como cualquier otro, y la contraseña no se guarda en ningún lado. Si hace demasiados intentos seguidos, espere unos minutos antes de volver a probar: las contraseñas escritas admiten 10 envíos cada 15 minutos y la prueba con el nombre del archivo, 60 envíos cada 15 minutos; al pasarse verá Demasiados intentos de abrir PDFs protegidos con el nombre del archivo. Espera unos minutos e intenta de nuevo. Según el caso: Rechazar, Reactivar, Reversar, Cambiar proveedor, Asumir en Operaciones o Devolver al proveedor. Cada acción del detalle —Cargar comprobante de SOAT incluida— aparece solo si su usuario tiene la función de esa acción (se reparten desde Roles y permisos); las que no tiene no se muestran. Si el detalle no le ofrece ninguna acción, verá el aviso Solo lectura · Auditoría observa, no ejecuta acciones. El detalle se lee de arriba abajo: primero el estado y, si lo hay, el Motivo de la novedad; luego la acción que toca en ese estado (Cargar comprobante de SOAT, Rechazar o Reactivar); después el Comprobante, con Ver soporte y, si tiene la función de descargar soportes, Descargar comprobante (guarda la póliza con el nombre de la placa; si el SOAT no está pagado aparece deshabilitado con la explicación); luego, si su usuario tiene la función de ver documentos adicionales (de partida, el Administrador y el proveedor; se reparte desde Roles y permisos), la sección Documentos adicionales, con la etiqueta, el tipo, el tamaño, la fecha y hora y quién lo cargó de cada documento, Ver para abrirlo en una pestaña nueva y el icono de descarga (los HEIC dicen Sin vista previa y solo se descargan). Si además tiene la función de cargar documentos adicionales (de partida, el Administrador y el proveedor), la sección trae Cargar documentos: abre ahí mismo un panel para elegir archivos con las mismas reglas del formulario (PDF, JPG, PNG, WEBP o HEIC; hasta 15 MB cada uno, 20 archivos y 250 MB por carga) y una etiqueta opcional por archivo; pulse Cargar y la lista se actualiza sin salir del detalle, o Cancelar para cerrarlo. Si alguno no se cargó (por ejemplo, porque ya estaba en la solicitud o era igual a la factura), la sección le dice cuál y por qué. Con la función de eliminar documentos adicionales, cada documento tiene un icono de papelera: al pulsarlo la fila pide confirmar —¿Eliminar «…»? Se borra de forma definitiva y no se puede recuperar.— y solo al pulsar Eliminar se borra; Cancelar o la tecla Esc lo dejan como estaba. Cargar y eliminar están disponibles en cualquier estado de la solicitud; los datos del SOAT y del trámite; y al final, bajo Corregir el caso, las correcciones de Operaciones (Reversar, Cambiar proveedor, Asumir en Operaciones, Devolver al proveedor) y el historial. Cada acción le confirma con un aviso cuando sale bien, y si falla le dice por qué ahí mismo. Una solicitud llegada por el canal SOAT sin trámite se trabaja igual que cualquier otro SOAT en gestión: tiene las mismas acciones y no hay ninguna revisión previa que hacerle. En el detalle, Ver soporte abre el visor en modo gestión para Operaciones (el Cliente y el proveedor lo siguen viendo como siempre): arriba, una franja le dice en cuántos trámites se usa el SOAT, por ejemplo Usado en 3 trámites; 1 en curso. (si todos están cerrados, Todos sus trámites están cerrados: sus soportes solo se consultan.). Con la función de cambiar soportes, cada documento tiene Reemplazar y Eliminar, con el mismo panel de confirmación, el aviso de FLIT y la evidencia con Ver anterior que en Gestión Trámites; si el SOAT lo usan varios trámites, el panel le avisa Este SOAT lo usan 3 trámites: el cambio se ve en todos. En Reversar, elija el Estado destino; el Motivo (opcional) ya no es obligatorio y su ayuda le recuerda No escribas datos personales. Si al reversar la factura vigente deja de ser soporte, el detalle se lo dice antes de confirmar —por ejemplo Al reversar a «Solicitado», la factura vigente del SOAT deja de ser soporte y queda como evidencia en «Ver soporte».— y el aviso final lo repite: …se reversó a Solicitado; el comprobante quedó como evidencia. Detalle de un SOAT pagado con el estado, el comprobante con Ver soporte y Descargar comprobante, los documentos adicionales y los datos del SOAT y del trámite Como Cliente, si la opción está disponible para su compañía, pulse Solicitar SOAT en el encabezado. Si su rol no está ligado a una compañía pero tiene la función de solicitar el SOAT, también verá el botón, siempre que alguna compañía tenga disponible el SOAT sin trámite. Arriba del formulario está la sección Compañía: si su rol está ligado a una compañía, aparece ya escrita y no se cambia; si no, escójala en la lista, que solo trae las compañías que lo tienen disponible. Es lo primero que pide el formulario —junto con el tipo de SOAT—: sin ella no se consulta el RUNT, no se lee la factura ni se envía, y la frase Para enviar falta: empieza por escoger la compañía. Si la cambia después de consultar el RUNT, la consulta se retira y hay que volver a hacerla; lo que ya escribió se conserva. Si la lista no carga verá No pudimos cargar las compañías. con Reintentar, y si ninguna lo tiene, Ninguna compañía tiene habilitado el SOAT sin trámite. Debajo está el selector Tipo de SOAT: elija SOAT inicial (vehículo nuevo o que nunca ha tenido SOAT; se consulta por el VIN) o Renovación (el vehículo ya tuvo SOAT; se consulta por placa y documento del propietario). No hay tipo por defecto: hasta que elija uno no aparecen los bloques ni se puede consultar el RUNT, y el encabezado dice Elija el tipo de SOAT para empezar. Si lo cambia después de escribir o consultar algo, FLITO le pregunta ¿Cambiar el tipo de SOAT?: Cambiar el tipo borra lo escrito y lo consultado, y Mantener lo deja como está. Con el tipo elegido, el formulario sigue con cuatro bloques en este orden (lo que sigue describe el SOAT inicial; la renovación se explica más abajo): 1 · Vehículo, 2 · Factura de venta, 3 · Propietario y 4 · Documentos adicionales (opcional). Escriba el VIN (número de chasis): está en la tarjeta de propiedad y en la factura de venta, es obligatorio y es el único dato del vehículo que usted escribe. Pulse Consultar el RUNT. Mientras consulta, el botón dice Consultando el RUNT…; si el RUNT confirma el vehículo, el bloque queda marcado ✓ Consultado y aparece la ficha con la placa, el VIN, marca, línea, modelo, clase, carrocería, servicio, cilindraje, capacidad (pasajeros) y puertas, más el organismo de tránsito. Un dato en — es un dato que el RUNT no publica y no le impide enviar. Enviar solicitud no envía nada hasta ese momento: mientras falte algo, la pantalla se lo enumera —Para enviar falta: consultar el RUNT, VIN y 10 datos más.—, empezando por el RUNT y siguiendo por los campos pendientes con el nombre que tienen en el formulario. Si lo único que falta es la consulta, pulsar el botón le lleva al botón de consulta; si el RUNT ya está en verde, le lleva al primer campo que falte. Si después de consultar cambia el VIN, la ficha se retira y hay que Volver a consultar; lo que usted escribió no se borra, y corregir el documento del propietario ya no obliga a repetir la consulta. En una Renovación, el bloque 1 · Vehículo pide la placa y el documento del propietario (solo el número, sin tipo de documento), y la factura de venta es opcional: si la adjunta, FLITO lee el propietario y lo llena; si no, lo escribe usted, y el número que puso en el bloque 1 ya aparece en el bloque 3 · Propietario, donde puede corregirlo. Si el vehículo ya está en FLITO verá la tarjeta Ya está en FLITO con los días que le quedan: si le faltan 30 días o menos (o ya venció) pulse Renovar para seguir con el formulario; si faltan más de 30, solo puede Consultar otro vehículo. Si ya tiene una solicitud en proceso, el aviso le dice en qué estado está. Y si pidió un SOAT inicial para un vehículo que ya está en FLITO, el aviso le ofrece Renovar, que pasa a Renovación. Si el RUNT no registra un SOAT anterior para la placa, se lo dice y le sugiere elegir SOAT inicial. Formulario Solicitud de SOAT con la compañía fija, el campo VIN con Consultar el RUNT y, al pie, la frase Para enviar falta y el botón Enviar solicitud Con el vehículo confirmado, adjunte la factura de venta en PDF: un solo archivo, máximo 15 MB. Al adjuntarla, FLITO la lee sola —usted no pulsa nada— y llena con ella los datos del propietario. Mientras dura, el bloque dice Leyendo la factura… y el formulario sigue tecleable: puede seguir llenándolo sin esperar. Cuando termina, el bloque queda marcado ✓ Factura leída y le dice cuántos datos tomó —Tomamos 8 datos del propietario de esta factura y los escribimos abajo. Revíselos antes de enviar.—. La lectura es una ayuda, no una garantía: revise siempre lo que quedó escrito, porque lo que se envía es lo que usted deja en el formulario. Si se equivocó de archivo, Quitar el archivo lo retira sin borrar nada de lo que ya esté escrito; Volver a leer repite la lectura con el archivo adjunto. Revise y complete el propietario, que ahora es obligatorio entero. Los datos que la factura trajo aparecen ya escritos y se pueden corregir todos, tipo y número de documento incluidos: son campos normales, no hay nada bloqueado. El correo electrónico lo escribe usted: no está en la factura y la lectura no lo saca de ahí, así que tras una lectura buena es el único campo que queda vacío —no es un fallo—. Si el tipo de documento es NIT, escriba la razón social; en cualquier otro caso, nombre/s y apellido/s por separado. Correo, celular, dirección, municipio y departamento también son obligatorios: sin ellos no se envía, y el primer campo que falte queda marcado y enfocado. Los datos de los que el lector no quedó seguro salen marcados ⚠ Revise este dato: compruébelos y pulse Confirmar, o corríjalos —corregir ya cuenta como revisar—. Mientras queden marcas, el envío se lo enumera igual que los campos que faltan: Para enviar falta: revisar 2 datos leídos., y pulsar el botón le lleva al primero. El botón Enviar solicitud queda en una barra fija al pie del formulario, de lado a lado de la pantalla, mientras usted baja, con lo que falta por llenar; la solicitud no se guarda como borrador: al enviarla, entra en gestión. Pulse Enviar solicitud: la solicitud queda en Solicitado, sale al gestor por defecto de su compañía y usted vuelve a su cola. No pasa por ninguna revisión de FLITO. Usted no escribe placa, marca, línea, modelo ni organismo, y lo que muestra la ficha del RUNT es referencia: no se copia a ningún campo, ni siquiera el nombre del propietario que allí aparezca. Si la opción no está disponible para su compañía, no verá Solicitar SOAT; si entra por un enlace directo, verá la tarjeta Esta opción no está disponible por ahora para su compañía. Si la necesita, comuníquese con su asesor de FLITO. La cola sigue funcionando igual. Si la aseguradora pide más soportes, adjúntelos en 4 · Documentos adicionales (opcional), al final del formulario. Es opcional: sin él la solicitud se envía igual. Pulse Elegir archivos (después, Elegir más archivos) y escoja uno o varios: PDF, JPG, PNG, WEBP o HEIC, hasta 15 MB cada uno, hasta 20 archivos y 250 MB en total. Cada archivo aparece con su tipo y su tamaño y un campo Etiqueta (opcional) para decir qué es; si no la escribe, queda el nombre del archivo. Antes de enviar puede quitar cualquiera con su ✕. Lo que no cumple —otro formato, más de 15 MB, más de 20 archivos, más de 250 MB o un archivo que ya eligió— se aparta en No se van a adjuntar con el motivo, y no le impide enviar. Los documentos viajan con la solicitud al pulsar Enviar solicitud: si al guardarlos alguno no se pudo adjuntar, el aviso de confirmación le dice cuál y por qué. Si el envío falla, los archivos y sus etiquetas siguen en el formulario para reintentar. Si adjunta otra factura o pulsa Volver a leer después de haber escrito o corregido datos, FLITO no los pisa sin avisar: le muestra qué campos dicen otra cosa, con lo que usted escribió y lo que dice la factura, uno por línea y con su casilla marcada. Desmarque los que quiera conservar y pulse Reemplazar —el botón dice cuántos va a reemplazar— o Conservar lo que escribí para dejarlo todo como está. Lo que no acepte conserva su valor y sigue contando como escrito por usted. Un dato que la nueva lectura no traiga no borra el que ya había. Si el RUNT contesta otra cosa, el formulario se lo dice y no se radica nada. Son respuestas distintas y se leen distinto a propósito. Si el vehículo ya está cubierto, depende de cuánto le quede a esa vigencia. Si vence dentro de 30 días o menos, no se le corta el paso: en el bloque 1 · Vehículo aparece la tarjeta Este vehículo todavía tiene SOAT activo, con el chip Puede continuar y cuántos días le quedan, y usted sigue el formulario hasta Enviar solicitud; la solicitud queda como una renovación anticipada. Si le quedan más de 30 días, en el mismo lugar aparece la tarjeta Este vehículo ya tiene SOAT activo, con el chip No hace falta comprar otro y el botón Consultar otro vehículo, que limpia el VIN para probar con otro: no se envía la solicitud y no se compra nada. Las dos tarjetas muestran los datos de la póliza que el RUNT reporta: Aseguradora, Vence, Póliza, Inicio de vigencia, Fecha de expedición y Estado. El dato que el RUNT no envía aparece como —. Y si el RUNT dice que está vigente pero no dice hasta cuándo, tampoco se radica. Si el VIN no coincide con el del registro, verá Revise el VIN: no coincide con el que el RUNT tiene registrado y qué comprobar: la tarjeta de propiedad o la factura de venta. Si el RUNT no tiene ese VIN, se lo dice con esas palabras. Si el servicio no respondió, verá El RUNT no está respondiendo en este momento., que no es un problema de sus datos. Puede esperar un momento y pulsar Volver a consultar, o completar la factura y el propietario y pulsar Guardar pendiente de validar: lo que escribió no se pierde. Mientras falten datos, la pantalla le enumera lo que falta, igual que al enviar. Al guardar, el formulario se reemplaza por la tarjeta Su solicitud quedó guardada, pendiente de validar, con Ir a mis SOAT —que abre la cola con la pastilla Por validar ya puesta— y Solicitar otro SOAT. Los documentos adicionales que haya adjuntado sí se guardan con la solicitud pendiente de validar: la tarjeta le dice cuántos se guardaron y, si alguno no se adjuntó, cuál y por qué. Esa solicitud no llega al gestor hasta que el RUNT confirme el vehículo. Si usted puede reintentar la consulta, la tarjeta se lo dice: la consulta se repite desde Mis SOAT con Reintentar consulta. Lo mismo pasa si el RUNT respondió al consultar pero deja de responder justo cuando usted envía. Si cambia el VIN, la opción de guardar se cierra hasta volver a consultar. Y si ese VIN ya está en la cola de FLITO, el aviso se lo dice y le lleva a la solicitud que ya existe: el SOAT de un vehículo no se radica dos veces. Tampoco se puede radicar un VIN que ya tiene una solicitud pendiente de validar: el aviso se lo dice. Como Cliente, cuando su solicitud llega a Pagado, ábrala con Ver y pulse Ver soporte: ahí está la póliza en PDF, que puede abrir en una pestaña nueva o descargar. Si su usuario tiene la función de descargar soportes, también puede bajarla directo con Descargar comprobante en el detalle o con el icono de su fila, y marcar dos o más solicitudes pagadas para bajarlas juntas en un ZIP. Antes de Pagado la póliza todavía no existe. La factura de venta que usted cargó sí la ve en cualquier momento, que es lo que le permite comprobar cuál subió. Como Cliente, para renovar muchos vehículos a la vez, elija el tipo Renovación y, en Forma de cargar, la opción Masiva (Individual sigue siendo el formulario de siempre). Pulse Descargar plantilla, llene una fila por vehículo y suba el Excel .xlsx (hasta 200 filas) con Cargar renovaciones. Una tabla muestra cada placa con su estado (En cola, Consultando, Creada, Por validar o Rechazada) y los datos del vehículo conforme el RUNT responde, sin recargar. Puede salir de la página: el proceso sigue en FLITO, pero no hay pantalla para retomarlo. Al terminar, Resultado de la carga le dice cuántas quedaron creadas, en Por validar y rechazadas (con placa y motivo) y por qué están pendientes (esperan la factura de venta, faltan datos del propietario); pulse Descargar rechazadas para corregirlas, Ir a Por validar (cuando no hay rechazadas y quedan pendientes por completar) o Ver en Por validar para completarlas, o Cargar otro archivo. Solo puede haber una carga en curso por compañía. Por privacidad, las placas de las creadas y por validar se borran del servidor al terminar la carga, y el archivo de rechazadas deja de estar disponible unos minutos después de descargarlo. Para cargar muchos SOAT iniciales a la vez, elija el tipo SOAT inicial y, en Forma de cargar, la opción Masiva (Forma de cargar aparece con los dos tipos y la plantilla la define el Tipo de SOAT que eligió). Descargue la plantilla, escriba solo el VIN de cada vehículo y suba el Excel con Cargar vehículos (SOAT inicial en masa, hasta 200 filas). La factura de venta se carga después, en Por validar. Cada solicitud queda en Por validar con Falta factura de venta (o Faltan datos del propietario, en una renovación) y el botón Completar, que solo ve quien puede solicitar SOAT; los demás ven Ver. En Completar de un SOAT inicial elija la factura de venta en PDF (hasta 15 MB): se envía sola, FLITO muestra Leyendo la factura…, revisa que el VIN coincida y llena los datos del propietario. Revíselos, escriba lo que falte (el correo siempre) y pulse Crear solicitud: hasta ese clic la solicitud no sale al gestor. Avisos posibles: No pudimos confirmar el VIN de la factura; compárelo con el de la solicitud. (no la rechaza), No pudimos leer la factura, pero quedó guardada. Escriba los datos del propietario a mano. y El documento de la factura es distinto al que consultamos en el RUNT. Dejamos el del RUNT; revise que sea correcto. Si el VIN no coincide, verá El VIN de la factura no coincide con el de la solicitud. Cargue la factura correcta. y la solicitud sigue pendiente. En una renovación pendiente el formulario está desde el inicio y la factura es opcional. Al crear, un aviso dice Solicitud creada y enviada al gestor. y la fila sale de Por validar; si algo falla, Reintentar conserva lo escrito y el archivo. Diagrama: Pendiente pasa a Solicitado al enviar al gestor y a Pagado al cargar la factura; Rechazar lo deja en Con novedad y Reactivar lo devuelve; una solicitud del canal SOAT sin trámite entra en Solicitado si el RUNT responde, queda Por validar si no responde y va a Descartadas si el RUNT lo impide"
      },
      {
        "ancla": "estados",
        "titulo": "Estados",
        "texto": "Cargando: la tabla aún no aparece. En Solicitar SOAT, mientras se lee la factura el bloque 2 · Factura de venta muestra Leyendo la factura…; nada se bloquea y usted puede seguir llenando el formulario. Cargando, error y vacío de Documentos adicionales en el detalle: mientras carga se ven filas grises; si falla, No se pudieron cargar los documentos adicionales. con Reintentar; si la solicitud no tiene ninguno, Sin documentos adicionales. (y, si usted puede cargar, la invitación a usar Cargar documentos). Si una carga o una eliminación falla, el aviso lo explica y ofrece Reintentar cuando tiene sentido; la lista queda como estaba Error: si la cola no carga, una tarjeta le dice que no se pudo cargar la cola de SOAT y le ofrece Reintentar. Los errores de una acción (enviar, cargar, rechazar) ya no aparecen ahí: se los dice un aviso o el propio detalle. Si la lectura de la factura no sale, el bloque queda en No se pudo leer con Volver a leer la factura, y dice si fue el lector el que no respondió o si hizo varias lecturas seguidas y toca esperar. Si el archivo no es un PDF de verdad, la caja lo rechaza al adjuntarlo y no hay lectura que repetir. Concesiones: si no cargan, aparece el aviso «No pudimos cargar las concesiones. Los demás filtros siguen disponibles.» con Reintentar; el filtro Concesión no se muestra hasta que cargue. Con Concesión puesta y sin filas: «Ninguna fila coincide con «Concesión: …»» con Limpiar filtros. Vacío: en Por validar, No hay solicitudes por validar. Aquí quedan las que esperan al RUNT, la factura de venta o los datos del propietario.; en Descartadas, No hay solicitudes descartadas. Aquí quedan, sin borrarse, las que el RUNT no dejó continuar. En las demás: No hay SOAT en esta vista. Sincroniza desde el Tablero para traer trámites nuevos. Un usuario con enlace ve en su lugar No hay SOAT de su compañía en esta vista. (o asignados a su proveedor). Con filtros: Ningún SOAT coincide con los filtros., con la sugerencia de quitar alguno. Si el único filtro puesto es Prenda: Ningún trámite con este filtro. El Proveedor y el Auditor tienen su propio mensaje de vacío, que les dice qué esperar. En Solicitar SOAT, una factura que se lee pero no trae datos del propietario se lo dice —No pudimos sacar los datos del propietario de esta factura. Escríbalos a mano: la solicitud se puede enviar igual.— y el formulario se llena como siempre. Carga masiva (renovaciones y SOAT inicial): mientras se recibe el archivo, Recibiendo el archivo… y Cargando…; mientras llega el primer avance, Preparando el avance…; en curso, Procesando: n de total filas con filas grises mientras llega el primer avance; si falla, No pudimos cargar el archivo o No pudimos actualizar el avance con Reintentar; terminada, Resultado de la carga con la tabla de filas. Aviso de retiros: si FLIT anuló o revocó el trámite de un SOAT que usted solicitó y que ya iba al gestor, arriba de la cola verá Se retiraron 2 SOAT que usted solicitó (o que solicitaste, para Operaciones), con la placa, el id del trámite, el motivo (Trámite anulado en FLIT o Trámite revocado en FLIT) y la fecha. No tiene que hacer nada más: pulse Entendido y el aviso no vuelve. Con más de cinco, Ver los N muestra el resto. Si no se pudo revisar, una línea lo dice con Reintentar y la cola funciona igual. Si al enviar un SOAT su trámite acaba de anularse en FLIT, un aviso emergente se lo dice y la lista se actualiza sola. Marca Adquirido · falta comprobante: si el RUNT confirma que el SOAT ya fue comprado y su comprobante aún no está cargado, la columna Valor muestra esa marca bajo el monto, y el detalle dice Confirmado en el RUNT el <fecha>; falta cargar el comprobante. La marca no cambia el estado ni el valor pagado: solo avisa que falta el comprobante, y desaparece al cargarlo. No la ve el Cliente. Lleno: una solicitud Por validar muestra el VIN con Datos del RUNT pendientes en lugar de la placa, el chip Por validar con Último intento: y la fecha, — en solicitado y pagado, y solo Ver; su detalle dice Pendiente de validar con el RUNT, con el VIN, la compañía, quién y cuándo la solicitó, el propietario y la factura. Una Descartada muestra su chip y Ver; el detalle da el Motivo, Cuándo y Quién la descartó —FLITO si fue alguien de fuera de su compañía— y aclara que la solicitud no se borra: queda aquí como constancia. Tabla Pólizas SOAT con vehículo, estado (con un icono por estado), compañía, quién gestiona, solicitado, pagado y valor. El Cliente ve la columna de compañía solo si su cola tiene más de una. Las filas marcadas se ven resaltadas. Junto a la placa y el VIN, cada fila le muestra también los datos del vehículo que llegan de FLIT: cilindraje, carrocería y tipo de servicio. El dato que FLIT no envía aparece como — y no es un error. Una fila asumida muestra el chip Operaciones. Las solicitudes que llegan por el canal SOAT sin trámite aparecen ya en Solicitado y con su gestor asignado: no pasan por revisión de Operaciones. El gestor es el proveedor que la compañía tenga elegido en Clientes y proveedores, columna SOAT sin trámite; si ese proveedor está inactivo, la solicitud queda Gestionado por Operaciones. Puede quedar alguna solicitud antigua de ese canal en Pendiente de revisión o Rechazada: son anteriores a este cambio y ya no tienen pastilla propia con la que filtrarlas. Cuando la póliza queda cargada, el SOAT pasa a Pagado y el documento queda disponible en Ver soporte para la compañía dueña de la solicitud. En las filas con comprobante cargado, junto al estado aparece la vigencia frente al RUNT —Vigente hasta, Venció el, Sin SOAT en el RUNT o No se pudo consultar— con la fecha de la última respuesta del RUNT. FLITO la comprueba sola una vez al día, si la verificación de vigencia está encendida en Administración › Procesos automáticos (ahí un administrador la enciende y elige la hora); mientras no haya habido ninguna respuesta, la fila dice Sin verificar. Una fila sin comprobante cargado no se verifica y no muestra nada. El filtro Sin verificar trae las dos: las que se acaban de cargar y las que no se pudieron consultar. En Solicitar SOAT, si el vehículo ya tiene SOAT y le quedan 30 días o menos, el bloque 1 · Vehículo muestra la tarjeta Este vehículo todavía tiene SOAT activo con el chip Puede continuar y los datos de la póliza, sin bloquear el envío; no es un error y no hay nada que corregir."
      },
      {
        "ancla": "que-no-hace",
        "titulo": "Qué no hace",
        "texto": "No despacha el trámite ni solicita el SOAT desde aquí: eso se origina en Gestión Trámites. No liquida, no Factura en sentido FLITO (congelar liquidación) ni hace emisión electrónica. No gestiona impuestos, derechos de tránsito ni comparendos. El Proveedor no ve ni envía los Pendiente; esa frontera la resuelve el Administrador. Si su rol está ligado a una compañía, un proveedor o unas secretarías, no verá Enviar a ni Enviar al gestor, y en el detalle tampoco Cambiar proveedor ni Devolver al proveedor: escoger o cambiar el proveedor lo hace FLITO, aunque su rol tenga esas funciones. Los filtros de Filtros le muestran solo las compañías, secretarías y proveedores de su propia cola. Rechazar deja el SOAT en Con novedad y lo resuelve FLITO con el gestor: no devuelve la solicitud a quien la radicó ni le pide corregir nada. El Cliente lo ve así en el detalle y no tiene que hacer nada. Esta pantalla no revisa ni aprueba solicitudes: una solicitud del canal SOAT sin trámite entra directamente en gestión. No hay Validar, ni causales de rechazo de solicitud, ni Corregir y reenviar. Una solicitud radicada no se edita. Si el VIN o el propietario están mal, la solicitud correcta es otra: avise a FLITO y radique la que corresponda. No se radica una solicitud del canal SOAT sin trámite sin consultar antes el RUNT: si el vehículo no aparece o si los datos no corresponden, la solicitud no se crea. Si el servicio no responde, la solicitud se puede guardar pendiente de validar, pero no se envía al gestor ni se compra nada hasta que el RUNT confirme el vehículo. Que el vehículo tenga SOAT vigente ya no lo impide siempre: solo bloquea si a esa vigencia le quedan más de 30 días, o si el RUNT no dice hasta cuándo vence. Consultar el RUNT no radica nada ni compra nada: solo comprueba. El margen para renovar por anticipado no lo decide esta pantalla ni usted: lo fija FLITO y hoy es de 30 días, contados desde el día de la consulta. La pantalla solo le muestra lo que el RUNT responde y si puede continuar o no. La tarjeta SOAT activo muestra la póliza que el RUNT reporta, pero no el NIT de la aseguradora: el RUNT no lo entrega, así que la aseguradora aparece por su nombre. El formulario no le pide la placa ni el documento del propietario para consultar el RUNT: desde el VIN, el registro devuelve la placa y la ficha técnica. La ficha del RUNT es de solo lectura y no se corrige aquí: si un dato no coincide con su vehículo, corríjalo ante su organismo de tránsito antes de pedir el SOAT. La consulta al RUNT no le rellena el propietario. Si el RUNT trae un nombre, se lo muestra como referencia y usted escribe el que va en la solicitud. Quien puede llenar esos campos es la factura de venta, no el registro. La lectura de la factura acelera el trabajo, pero no lo bloquea: si la factura no se deja leer, si el lector no responde o si vuelve sin datos, escriba el propietario a mano y envíe la solicitud igual. Ningún fallo de la lectura impide crear la solicitud, y ninguno añade un requisito nuevo para enviarla. La lectura no saca el correo electrónico de la factura —no está ahí— ni toca el VIN: lo que lee son los datos del comprador, y el vehículo lo sigue confirmando el RUNT. FLITO no da por buenos los datos leídos por usted: lo que se envía es lo que quede escrito en el formulario cuando pulse Enviar solicitud. El Cliente no ve los documentos internos de la operación: solo la póliza de su SOAT y la factura de venta que él mismo cargó. Los documentos adicionales que adjunta al solicitar los ve quien tenga la función de verlos; sin ella, la sección no aparece en el detalle. Los documentos adicionales no salen en Descargar soportes, ni en el ZIP, ni en Exportar a Excel. Después de enviada la solicitud, solo los agrega o quita desde el detalle quien tenga esas funciones; el Cliente no las tiene de partida. Eliminar un documento adicional es definitivo. La marca Adquirido · falta comprobante no reemplaza el Valor pagado: el valor pagado sigue naciendo solo del comprobante. Reversar no borra la factura: la que deja de ser soporte queda como evidencia y se consulta en Ver soporte con Ver anterior. Esta pantalla no envía la póliza por correo ni la adjunta a ningún mensaje: se descarga desde aquí. Exportar a Excel no se lleva la página que está viendo ni las filas marcadas: se lleva el conjunto filtrado completo. Si ese conjunto es demasiado grande, no entrega un archivo recortado; le pide acotar el filtro. Sin la función de exportar a Excel no verá Exportar a Excel. De partida la tienen el Administrador y el proveedor; el Auditor y el Cliente no, salvo que se les conceda desde Roles y permisos. Sin la función de descargar soportes (por ejemplo, el Auditor) no verá el botón Descargar soportes, ni el icono de descarga de las filas, ni Descargar comprobante en el detalle; puede usar todos los filtros y Ver soporte si tiene esa función. Salvo Reintentar consulta en una solicitud Por validar, no consulta el RUNT cuando usted lo pida: la verificación de vigencia la hace FLITO una vez al día —se enciende y se le pone la hora en Administración › Procesos automáticos— y su resultado no se edita desde esta pantalla. La carga masiva no arregla un ZIP: si trae un archivo de más de 15 MB, hay que sacarlo del ZIP, comprimirlo de nuevo y volver a elegirlo. Desde el modal no se puede quitar."
      }
    ]
  },
  {
    "clave": "flito_impuestos",
    "permiso": "flito_impuestos",
    "etiqueta": "Impuestos",
    "resumen": "Cola de recibos del gestor de impuestos.",
    "version": "1.30",
    "fecha": "2026-12-23",
    "palabrasClave": [
      "impuestos",
      "recibos",
      "gestor de impuestos",
      "impuesto vehicular",
      "corregir factura",
      "reintentar lectura de la factura",
      "certificar sin trámite",
      "certificado RUNT",
      "prenda",
      "eliminar certificación sin trámite"
    ],
    "consultas": [
      "cómo cargo un recibo de impuestos",
      "qué recibos están pendientes",
      "cómo certifico un vehículo sin trámite",
      "cómo elimino una certificación sin trámite",
      "cómo corrijo el número, la fecha o el avalúo de la factura",
      "cómo reintento la lectura del número, la fecha o el avalúo de la factura"
    ],
    "secciones": [
      {
        "ancla": "que-es",
        "titulo": "Qué es",
        "texto": "Cola del impuesto vehicular por organismo. La factura de venta del trámite es precondición del envío. Los impuestos que no se solicitan no llegan a esta cola: motos de 125 cc o menos, vehículos de servicio público, motos sin un cilindraje válido en FLIT y trámites sin factura de venta. Esos se ven en Gestión Trámites, con No aplica, Verificar o Sin factura; el pago se reconoce cuando usted valida el recibo. Facturar en FLITO (congelar la liquidación) no es esta pantalla, y tampoco es emisión electrónica."
      },
      {
        "ancla": "para-quien",
        "titulo": "Para quién",
        "texto": "Gestor de Impuestos (ve Solicitado y Pagado de los organismos que el Administrador le haya asignado —pueden ser varios—; nunca los Pendiente). Administrador (ve toda la cola y puede enviar o asumir). Auditor (solo lectura)."
      },
      {
        "ancla": "como-se-entra",
        "titulo": "Cómo se entra",
        "texto": "En la barra de navegación al pie de la pantalla, pulse Operaciones y, en el panel que se abre, el ítem Impuestos. En tableta o teléfono no hay barra al pie: pulse el botón de menú de la barra superior y abra la opción en el menú lateral. También puede pulsar Ctrl + K (Command + K en Mac) y escribir «Impuestos»."
      },
      {
        "ancla": "pasos",
        "titulo": "Pasos",
        "texto": "Filtre con las fases de arriba de la cola: Todos, Pendiente, Solicitado, Con novedad o Pagado. El gestor no ve Todos ni Pendiente. Bajo las fases está la fila de Filtros, la misma de Gestión Trámites: el acordeón Filtros (con un número que dice cuántos filtros tiene puestos), el buscador (placa, VIN, trámite o comprador), las Vistas rápidas —Listos para enviar, Sin gestión y Con alertas, que aplican de un clic los filtros más usados; un segundo clic en la que está puesta la quita— y, al final, Columnas, que elige si la tabla muestra la columna Concesión. Pulse Filtros para desplegarlo: cada filtro lleva su rótulo encima y se abre con un clic —Compañía, Concesión (solo las compañías madre, con Sin concesión (independientes)), Organismo, Gestiona (Cualquiera, Operaciones o El organismo) y los rangos Creado en FLITO, Solicitado y Pagado—, Prenda (Todos, Sí, No) y debajo están las casillas Solo sin gestión y Liquidado, pendiente de pago. Cada filtro se aplica en cuanto lo elige, y el mismo botón Filtros pliega el acordeón. Lo que tenga puesto aparece abajo, en Aplicados, como un chip con su ✕ para quitarlo solo. El gestor no ve Organismo, Gestiona ni Listos para enviar. Limpiar filtros los quita todos. Concesión filtra las filas y no acota Compañía. En la columna Concesión, la compañía que es la cabeza de la concesión muestra —; solo sus compañías hijas muestran el nombre de la concesión. Filtrar por una concesión sigue trayendo la cabeza y sus hijas. Para acotar por la fecha en que el impuesto quedó registrado en FLITO, use el rango Creado en FLITO; es distinto de Trámite creado, en los datos del detalle del impuesto, que muestra la fecha del trámite en FLIT. Cola de Impuestos con las fases, el buscador, el botón Filtros y cuatro impuestos demo con su estado, el documento cargado y el semáforo de la validación contra el RUNT Para llevarse la cola a Excel, pulse Exportar a Excel en el encabezado, junto a Cargar recibos (masivo). El avalúo comercial leído de la factura sale en el archivo aunque no se haya podido confirmar contra ella; revíselo en el detalle del impuesto antes de usarlo. Si el importe leído es ambiguo, la celda queda vacía. El archivo trae el conjunto filtrado completo, no solo la página que está viendo ni las filas que haya marcado. Mientras se genera, el botón dice Preparando el archivo…; al terminar, un aviso le confirma el nombre del archivo descargado, le recuerda que El Excel incluye la columna Prenda. (Sí o No, nunca un dibujo) y se quita con Cerrar el aviso. Si el filtro trae más filas de las que admite un archivo, no se descarga nada: verá un aviso pidiéndole acotar la búsqueda. El Auditor no ve esta acción. Si su usuario tiene la función de exportar datos de pago (de partida, solo el Administrador; se reparte desde Roles y permisos), verá junto al botón la casilla Incluir datos de pago y trazabilidad: márquela y el archivo añadirá al final, después de las columnas del vehículo y el titular, el estado, la fecha de solicitud, la fecha y el valor de la liquidación, el valor y la fecha del pago, si quedó marcado por diferencia, la modalidad, el gestor, el motivo de la novedad y la fecha de creación. Las celdas de pago van vacías mientras el impuesto no esté pagado. Sin la casilla, o sin esa función, el archivo es el de siempre. Los usuarios con enlace (compañía u organismos) no ven esta casilla: es de uso interno. Con la casilla marcada, si el archivo incluye impuestos cuya dirección del comprador aún no se ha confirmado, el aviso de la descarga lo dice (por ejemplo, El archivo incluye 3 impuestos con dirección sin confirmar. Revísalos en su detalle antes de usar el archivo.). El archivo trae igual todas las filas; el aviso se quita con Cerrar el aviso. Si no hay ninguna, el aviso es el de siempre. Marque las filas que necesite: la casilla ya no se limita a las que admiten una acción. Enviar al gestor, Gestionar en Operaciones y Certificar siguen aplicando solo a las filas que ya las admitían, y el botón se lo dice: con ocho marcadas de las que tres son enviables, verá Enviar al gestor (3 de 8). Si justo antes de enviar FLIT cambió el dato de un vehículo y su impuesto dejó de poderse solicitar, ese no se envía: un aviso le dice, por ejemplo, 1 impuesto no se envió: sus datos cambiaron en FLIT. Míralo en Gestión de trámites. y la cola se actualiza. Cuatro impuestos demo marcados: la barra ofrece Enviar al gestor (1 de 4), Gestionar en Operaciones (1 de 4), Certificar (2 de 4), Descargar soportes y Descargar certificados Con filas marcadas, pulse Descargar soportes (N). Se abre Documentos del ZIP, donde elige Factura de venta, Liquidación (el documento del organismo sin sello de pago), Pagado (el recibo con el sello PAGADO) o varios a la vez, y obtiene un solo archivo ZIP con lo elegido. Dentro del ZIP hay una carpeta por cada documento elegido: facturas de venta, liquidaciones y liquidaciones pagadas; en cada una, un PDF por placa (por ejemplo, liquidaciones pagadas/ABC123.pdf). Solo aparecen las carpetas que tienen algún documento; si eligió Pagado y un registro solo tiene la liquidación, FLITO no la pone en su lugar. Si un documento viene protegido, va aparte, tal cual, en su carpeta como ABC123-2.pdf. Si un documento está dañado y no se puede leer, queda fuera y el aviso final le dice cuántos. Mientras se prepara verá Preparando el archivo…; con muchas filas puede tardar unos minutos. Si ninguna de las filas marcadas tiene el documento que eligió, no se descarga un ZIP vacío: verá un aviso. Si lo marcado pesa más de lo que admite una descarga, marque menos filas y repita. Para descargar los documentos de un solo impuesto, pulse el icono de descarga de su fila, en la última columna, junto a Ver. Lo ven el Administrador y el Gestor de Impuestos; el Auditor no. Se abre la misma ventana de documentos, con Factura de venta, Liquidación y Pagado marcados; desmarque lo que no necesite y pulse Descargar. Recibe un PDF por cada documento marcado, nombrado con la placa: ABC123-factura-venta.pdf, ABC123-liquidacion.pdf y ABC123-pagado.pdf. Si el impuesto no tiene alguno de los documentos que marcó, se descargan los que sí tiene y un aviso le dice cuál faltó (por ejemplo, el impuesto de ABC123 no tiene soporte de pagado). Si falla la conexión, el aviso trae Reintentar. Con filas marcadas, pulse Descargar certificados (N), al lado de Descargar soportes, para llevarse en un solo ZIP el certificado RUNT en PDF de cada registro marcado, hasta 300 a la vez. Cada certificado se llama con la placa (por ejemplo, ABC123.pdf; una placa repetida sale como ABC123-2.pdf). Mientras se prepara, el botón dice Preparando certificados…. Al terminar, un aviso en la página le dice cuántas de las filas marcadas tenían certificado; las que no lo tenían quedan fuera y el ZIP trae el archivo omitidos.csv con cuáles y por qué. Si ninguna de las filas marcadas tiene certificado, no se descarga nada: el aviso le lista las que no tienen certificación vigente (certifíquelas y vuelva a descargar) y las que ya no están en su cola (actualice la página y vuelva a marcarlas). Si marca más de 300, el aviso le pide marcar menos; si descarga varias veces seguidas, le pide esperar un minuto y le ofrece Reintentar la descarga. Solo lo ve quien tiene la función de descargar certificados. El recibo del organismo se carga en dos fases. La liquidación es el documento de la hacienda sin sello: deja el impuesto Solicitado con su valor y su fecha de liquidación, sin pagarlo. El pago es el mismo documento con el sello de pagado: es la única vía a Pagado. En el encabezado, Cargar recibos (masivo) admite PDF, imágenes o un ZIP: hasta 150 archivos sueltos o 300 dentro de un ZIP, de máximo 15 MB cada uno. Elija la Fase del recibo (Pago viene marcado), elija los archivos y pulse Subir y procesar. Dentro de un ZIP manda la carpeta de cada recibo: liquidaciones_originales o sin marca es Liquidación; liquidaciones_pagadas, pagadas o con marca es Pago. Si una carpeta no dice ninguna de las dos, FLITO se lo avisa antes de enviar y esos recibos toman la fase que usted eligió. FLITO no adivina la fase por el documento. Al terminar, el resumen dice cuántos quedaron Liquidados, Conciliados, En revisión, Complementos, Duplicados, Sin asociar y Fase no coincide, y la lista indica el resultado de cada archivo. Fase no coincide significa que el sello del documento contradice la fase elegida (un pago sin sello, una liquidación con sello, o dos documentos de la misma placa que no se distinguen): esos recibos no se guardaron; vuelva a subirlos con la fase que el detalle le indica. Ventana Carga masiva de recibos de impuesto con los límites de archivos, la Fase del recibo en Pago y el botón Subir y procesar En la columna Estado, cada fila dice qué documento tiene el impuesto: Liquidación (falta el pago), Pago o Ambos; sin documento no muestra nada. La columna Valor muestra el valor pagado; mientras no haya pago, muestra el liquidado con la marca liquidado. Al posar el cursor sobre Liquidación ve la fecha en que se cargó. Para ver solo los Solicitados con liquidación cargada y sin pagar, marque Liquidado, pendiente de pago; se combina con los demás filtros y Limpiar filtros lo desmarca. Si combina esa casilla con Pagado no verá filas: el aviso se lo explica. Para pagar un impuesto puntual en ventanilla, abra su detalle con Ver y pulse Cargar recibo de caja, en las acciones del bloque Datos. Solo lo ve el Administrador (o quien tenga la función de recibos de caja), y solo en un impuesto Solicitado; si el impuesto no tiene liquidación cargada, el botón aparece deshabilitado y le dice por qué. Elija un solo archivo PDF, JPG o PNG de hasta 15 MB y pulse Cargar. Si FLITO lee el valor, el impuesto pasa a Pagado y verá el valor y la fecha leídos; si el valor pagado difiere del liquidado, la fila queda con Diferencia de valor. Si el valor no se pudo leer, el recibo queda guardado y pasa a Revisiones OCR; el impuesto sigue Solicitado hasta que se resuelva la revisión. Un archivo repetido, un impuesto que ya no está en gestión o un lector que no responde se le avisan en el mismo cuadro, con la opción de reintentar o de elegir otro archivo. Para cargar la liquidación o el pago de un impuesto puntual sin armar una carga masiva, abra su detalle con Ver y pulse Cargar comprobante, en las acciones del bloque Datos. Lo ve el Administrador y el Gestor de Impuestos (o quien tenga la función de cargar recibos), en un impuesto Solicitado o Pagado que aún no tenga los dos documentos; el Auditor no lo ve. En Fase del comprobante elija Liquidación o Pago: no viene ninguna marcada y la fase que ya está cargada aparece como Ya cargada. Elija un solo archivo PDF, JPG o PNG de hasta 15 MB y pulse Cargar; hasta tener la fase y el archivo, el botón le indica Elige la fase y el archivo para cargar. Mientras FLITO lee el documento, el botón dice Leyendo el comprobante…. El resultado aparece en el mismo cuadro: Liquidación cargada (con el valor liquidado; el impuesto sigue Solicitado), Pagado (con el valor pagado), En revisión (el pago quedó guardado pero el sello no se leyó con claridad, o el valor no se leyó y el impuesto aún no tiene liquidación; pasa a Revisiones OCR) o Comprobante agregado (en un impuesto ya Pagado). Pulse Listo y el detalle se actualiza sin cerrarse. Si el cuadro dice No se guardó, el comprobante ya estaba registrado o es de otro vehículo (pulse Elegir otro archivo), o el documento no corresponde a la fase elegida (pulse Cambiar fase). Si el impuesto ya tiene liquidación, el pago debe coincidir con ella: cuando su valor es otro, o no se pudo leer, el cuadro dice No se guardó el pago y le muestra los dos valores; cargue un pago por el valor liquidado o reemplace primero la liquidación. Sin liquidación cargada, el botón Cargar recibo de caja le indica Este impuesto no tiene liquidación cargada. Cárgala primero con «Cargar comprobante». En una fila, pulse Ver. El detalle se abre en una ventana más ancha que alta, igual que el del SOAT: título Impuesto con el estado y sus marcas al lado. A la izquierda, lo que se consulta: el motivo de la novedad o el modo solo lectura y la sección Comprobante (el enlace Ver soporte y el envío a FLIT 1 o FLIT 2). A la derecha, el aviso de la dirección sin confirmar si lo hay y el bloque Datos, con sus acciones arriba (Rechazar o Reactivar, Cargar comprobante, Cargar recibo de caja, Reemplazar comprobante), el vehículo con su placa (blanca si es de servicio público; amarillo más naranja si es una moto) y los datos; después, la validación, la factura y la dirección del comprador; Corregir el caso (Asumir en Operaciones, Devolver al gestor, Reversar), y el historial. En un teléfono ocupa toda la pantalla y se lee de arriba abajo. En Datos, revise Factura de venta (En FLIT · Ver / descargar o Sin factura en FLIT), Trámite creado y Trámite aprobado (las fechas del trámite en FLIT) y Liquidado el (la fecha de la liquidación, o — si no se ha cargado). Ver soporte abre el visor en modo gestión para Operaciones: arriba, una franja le dice en cuántos trámites se usa el impuesto, por ejemplo Usado en 2 trámites; 1 en curso.; con la función de cambiar soportes, cada comprobante (Impuesto · Liquidación, Impuesto · Pago, Impuesto · Recibo de caja) tiene Reemplazar y Eliminar, con el mismo panel de confirmación, el aviso de FLIT y la evidencia con Ver anterior que en Gestión Trámites. Al reemplazar una liquidación, un pago o un recibo de caja de impuesto, el valor se actualiza al del documento nuevo y el aviso breve lo dice (…; el valor quedó en $X.). Un pago cuyo valor no coincide con el de la liquidación, o cuyo valor no se pudo leer, no se acepta: el panel le muestra el motivo con los dos valores y El documento vigente no cambió. Una liquidación de otro valor sí se acepta, pero aparece un aviso en el visor que le pide reemplazar también el pago por uno del valor liquidado; se quita al pulsar Actualizar. En Reversar, elija el Estado destino; el Motivo (opcional) ya no es obligatorio y su ayuda le recuerda No escribas datos personales. Si al reversar el comprobante de pago vigente deja de ser soporte, el detalle se lo dice antes de confirmar —por ejemplo Al reversar a «Solicitado», el comprobante de pago vigente deja de ser soporte y queda como evidencia en «Ver soporte».— y el aviso final dice …se reversó a Solicitado; el comprobante quedó como evidencia. Si ese comprobante ya se envió a FLIT, verá además El comprobante de pago ya se envió a FLIT. Reversar aquí no lo retira de FLIT y no se puede deshacer., y Confirmar queda deshabilitado hasta que marque la casilla Entiendo que este cambio no lo retira de FLIT y no se puede deshacer. Después de enviar un impuesto, FLITO compara su factura de venta con el RUNT. Mientras lo hace, la celda del trámite muestra Analizando con un indicador de carga; la fila se puede seguir usando. Al terminar aparece un icono de semáforo, sin recargar la página (la fila se actualiza sola en unos segundos; si tiene abierto el detalle, también se actualiza): ✓ verde (la factura cuadra con el RUNT), △ naranja (Con diferencias frente al RUNT) o ✕ rojo (Sin validar). Pase el cursor sobre el icono para leer el detalle; en rojo le dice el motivo: El RUNT no respondió o no tiene registro del vehículo o No se pudo leer la factura. Si el análisis no terminó, el icono rojo dice Sin validar: la validación no terminó. Al enviar varios a la vez, un aviso en la página le dice cuántos quedaron en análisis contra el RUNT. Pulse Actualizar la cola para ver los semáforos cuando terminen, o cierre el aviso con Cerrar aviso. Para ver solo los que tienen alertas, pulse la vista rápida Con alertas: muestra los de semáforo naranja o rojo y se combina con los demás filtros. Limpiar filtros lo quita. Haga clic en el icono del semáforo para abrir la Validación factura ↔ RUNT sin salir de la cola. En verde o naranja verá un resumen (por ejemplo, 2 datos no coinciden: Color, Cilindraje.) y una tabla con lo que dice la factura (En factura) y lo que dice el RUNT (En RUNT) para VIN, Marca, Modelo (línea), Año, Color y Cilindraje, con un icono por fila: ✓ si coincide, △ si no. La fila Dirección del comprador muestra la dirección de la factura; en la columna del RUNT dice No aplica, porque ese dato no se compara. En rojo, la ventana le explica el motivo en lugar de la tabla. Desde ahí, Ver detalle abre el impuesto completo. Ventana Validación factura ↔ RUNT de un impuesto demo con diferencias: 2 datos no coinciden, Color y Cilindraje, con lo que dice la factura y lo que dice el RUNT El detalle del impuesto (Ver) incluye la sección Validación factura ↔ RUNT con el mismo resumen y la misma tabla. Si el impuesto aún no se ha enviado, la sección le indica que se valida al enviarlo al gestor. Detalle de un impuesto demo Solicitado con su liquidación: datos del trámite, factura de venta en FLIT, Ver soporte, Cargar comprobante, Cargar recibo de caja y la sección de validación contra el RUNT Si el semáforo quedó en rojo o la validación no terminó, y el impuesto no está certificado, pulse Reintentar validación: está en la ventana del semáforo (como botón principal) y en la sección Validación factura ↔ RUNT del detalle; no está en la fila, que conserva Certificar. Mientras se envía, el botón dice Reintentando…. Al quedar en cola, la ventana del semáforo se cierra (en el detalle, la sección pasa a La validación está en curso. El resultado aparece aquí en cuanto termine.), la fila pasa a Analizando y un aviso breve le dice Validación en cola. El semáforo se actualiza solo en cuanto termine.; ciérrelo con Cerrar aviso. Si no se pudo, el motivo aparece en la misma ventana o sección (por ejemplo, Esta validación ya está en curso. El semáforo se actualiza solo en cuanto termine. o Este impuesto no tiene una validación que reintentar., que es el caso de los impuestos enviados antes de que existiera la validación) y puede volver a pulsar el botón. Solo lo ve quien tiene la función de certificar impuestos; sin ella, el texto del rojo le indica Pide a quien certifica en tu equipo que reintente la validación. En el detalle del impuesto, bajo Validación factura ↔ RUNT, la sección Número, fecha y avalúo de la factura muestra lo leído de la factura con un aviso de alcance: Estos datos no afectan el semáforo ni la certificación. Cada dato lleva su propio porcentaje de confianza (confiable o no confiable). El Avalúo comercial que se leyó pero no se pudo confirmar contra la factura se muestra igual, sale en el Excel (si el importe es ambiguo, la celda queda vacía) y trae el aviso No se pudo confirmar contra la factura.: revíselo y, si no es correcto, use Corregir (quien no puede corregir solo ve la indicación de revisarlo antes de usarlo). Si falta la lectura, verá Esta factura no se ha leído para el número, la fecha y el avalúo. y solo Reintentar lectura; con datos, también Corregir. Reintentar lectura vuelve a leer los tres datos de la misma factura y pide un motivo; a diferencia de Reintentar validación, funciona aunque el impuesto ya esté Certificado. Corregir abre un formulario con los tres campos (deje en blanco el que no quiera cambiar) y un motivo obligatorio de mínimo 5 caracteres; al guardar, verá Corrección guardada. y, bajo los datos, Último cambio: con quién, cuándo y el motivo. Si la factura no se pudo releer, el aviso del formulario se lo dice (por ejemplo, No se pudo descargar la factura para releerla.). Solo lo ve quien tiene la función de certificar impuestos. Cuando la validación sale bien, FLITO puede certificar el impuesto por su cuenta. La fila muestra entonces el chip Certificado en lugar de Certificar; al pasar el cursor dice Certificado automáticamente el y la fecha, y al pulsarlo descarga el certificado en PDF, igual que una certificación hecha por una persona. El certificado incluye el bloque Registro del vehículo (RUNT) (clasificación, color, cilindraje, servicio, organismo, estado, fecha de matrícula, motor, chasis y serie; lo que el RUNT no reporte sale como No reportado por el RUNT) y la fecha y hora de Consulta RUNT y certificación. Sin la función de descargar certificados, el chip se ve pero no descarga. Si la dirección del comprador leída de la factura está pendiente de revisión, el detalle del impuesto muestra arriba el aviso Dirección sin confirmar — revísala y guárdala. Pulse Revisar dirección para ir al campo. En la sección Dirección del comprador, revise Dirección, Municipio y Departamento (vienen con lo leído de la factura; los tres son obligatorios) y pulse Guardar dirección. Al guardar, un aviso breve le confirma Dirección guardada., el aviso de arriba desaparece y la sección indica que la confirmó usted (Confirmada por) y la tabla de la validación muestra la dirección nueva. Si no se pudo guardar, el motivo aparece bajo el botón y puede volver a pulsarlo. Mientras tenga abierta otra acción del detalle (Rechazar, Reversar…), la dirección no se puede editar: termine o cancele esa acción primero. Solo lo hace quien tiene la función de corregir la dirección del comprador (de partida, solo el Administrador); sin ella verá la dirección y el aviso Dirección sin confirmar. Debe revisarla alguien con permiso para corregir direcciones. Si el trámite viene de FLIT 2, el detalle del impuesto (Ver) muestra, en la sección Comprobante de la columna izquierda, la celda Comprobante en FLIT 2: le dice si FLITO ya le entregó el comprobante de pago al trámite en FLIT 2. El envío es automático cuando el impuesto queda Pagado; usted no tiene que pulsar nada. Los estados son Pendiente (en cola para enviarse), En espera de FLIT 2 (el trámite aún no admite el comprobante; FLITO lo enviará solo cuando lo admita), Enviado a FLIT 2 (con la fecha del envío), Ya lo cargó el gestor (el gestor de FLIT 2 subió el suyo antes y ese es el que vale), Error de envío (FLITO no pudo enviarlo; si el archivo estaba mal, reemplácelo) y Sin comprobante (se enviará cuando se cargue el comprobante de pago). Bajo el estado verá la fecha del último intento cuando la hay. Si el trámite viene de FLIT 1, la celda se llama Comprobante en FLIT 1 y funciona igual: FLITO deja el comprobante como documentación del trámite en FLIT 1 cuando el impuesto queda Pagado. Sus estados son Pendiente, Enviado a FLIT 1 (con la fecha del envío), Error de envío (FLITO no pudo enviarlo tras 3 intentos; si el archivo estaba mal, reemplácelo) y Sin comprobante. Si el trámite no viene de FLIT 1 ni de FLIT 2, la celda no aparece. Si no se pudo consultar, la celda dice No se pudo consultar el envío a FLIT 2. (o a FLIT 1.; al abrir el detalle por primera vez, No se pudo consultar el envío del comprobante.) y ofrece reintentar. Para corregir un comprobante de pago equivocado o ilegible, abra el detalle con Ver y pulse Reemplazar comprobante, en las acciones del bloque Datos. Solo aparece en un impuesto Pagado que ya tiene comprobante de pago (no basta con el recibo de caja) y solo si su usuario tiene la función de reemplazar comprobantes, que nace sin asignar a ningún rol, ni siquiera al Administrador: se concede desde Roles y permisos. En el cuadro, el aviso le recuerda que El comprobante de pago actual se descarta y queda el nuevo. El valor pagado y la fecha de pago no cambian. Elija un solo archivo PDF, JPG o PNG de hasta 15 MB y pulse Reemplazar comprobante. FLITO lo valida igual que Cargar comprobante. Si todo va bien, un aviso breve le confirma el reemplazo (por ejemplo, Comprobante reemplazado. FLITO enviará el nuevo a FLIT 2.), el detalle se actualiza y la celda Comprobante en FLIT 2 vuelve a Pendiente. El valor del impuesto se actualiza al del comprobante nuevo y el aviso lo dice (…; el valor quedó en $X.). Si el valor del comprobante nuevo no coincide con el de la liquidación, o no se pudo leer, no se reemplaza: el cuadro dice No se reemplazó el pago, le muestra los dos valores y el comprobante anterior sigue vigente. En un trámite de FLIT 1 el aviso dice Comprobante reemplazado. FLITO enviará el nuevo a FLIT 1. y el nuevo pasa a ser el comprobante del trámite allá. Si el gestor ya había cargado el suyo en FLIT 2, el aviso le dice que el nuevo no se envía. Si el trámite no viene de FLIT 1 ni de FLIT 2, el aviso le dice que el comprobante queda solo en FLITO. Si el archivo es de otro vehículo, ya estaba cargado o no es un comprobante de pago, el cuadro se lo dice y El comprobante anterior sigue vigente. Reemplazar comprobante funciona en cualquier estado del trámite. El cuadro trae el campo Motivo (opcional); si el trámite está Aprobado o Entregado, el motivo es obligatorio: el cuadro le dice Indica el motivo del cambio: el trámite ya está aprobado o entregado., el campo pasa a Motivo (obligatorio), el cursor va a él y el archivo elegido se conserva (no se cierra el cuadro). Solo se bloquea si el registro se descartó: el cuadro dice Este comprobante ya no se puede cambiar porque el registro se descartó. Para certificar un vehículo que no viene de un trámite de FLIT, pulse la pestaña Certificar sin trámite, que está sobre la cola, al lado de Impuestos. La pestaña solo aparece si su usuario tiene la función de certificar sin trámite (de partida, solo el Administrador; se reparte desde Roles y permisos). Es una lista aparte: los certificados que genere aquí no entran a la cola de Impuestos, no registran liquidación ni pago y no se envían a ningún trámite. La cabecera del módulo cambia su texto a Certifica ante el RUNT los vehículos que no tienen trámite en FLITO. y lleva el botón Nueva certificación a la derecha, en el mismo sitio que la carga masiva de la cola; dentro de un registro, ese botón pasa a ser Volver al listado. La lista muestra las certificaciones de la más reciente a la más antigua, con las columnas Vehículo (la placa, o Sin placa si no se diligenció; el VIN y la marca, la línea y el año), Estado (con N datos no coinciden bajo No coincide), Propietario y Registrado (la fecha del registro y, si ya está certificado, Certificado con su fecha). Sobre la lista, el embudo Todos · Guardado · Sin respuesta · Sin vehículo · No coincide · Certificado deja ver solo un estado, y el buscador Buscar placa, VIN o propietario encuentra por parte de la placa, del VIN o del nombre, sin importar mayúsculas, tildes, espacios ni guiones; los dos se combinan y se aplican en cuanto escribe o elige. Limpiar filtros los quita. La lista trae como máximo las 100 certificaciones más recientes: cuando llega a ese tope, la tarjeta de filtros se lo dice (Se muestran las 100 certificaciones más recientes.) y la búsqueda solo cubre esas 100. Pulse Nueva certificación; lo primero que verá es la caja Factura de venta (PDF). Elija el PDF y FLITO lo lee solo, sin ningún botón: mientras lo hace verá Leyendo la factura…. Al terminar, el aviso le dice Leímos la factura. Revisa los datos antes de guardar. y cada dato leído lleva la marca Leído. A la izquierda de la pantalla (en computador) queda la factura con su vista previa; pulse la lupa de la esquina inferior derecha de la vista previa para ampliarla (Ampliar factura) o volver a su tamaño (Reducir factura) sin perder lo que lleva escrito. En pantallas pequeñas no se muestra la vista previa. A la derecha complete los datos del Vehículo: VIN, marca, línea, año, color y cilindraje son obligatorios; la placa es opcional, porque FLITO consulta siempre el RUNT por VIN, con o sin ella. En Propietario, el documento y el nombre también son opcionales y quedan como datos de FLITO que se guardan con el registro y aparecen en el certificado cuando los diligencia; no cambian cómo se consulta el RUNT. Si escribe el documento, elija también su Tipo de documento: con documento y sin tipo no se puede guardar, y si borra el documento el tipo se limpia. FLITO también intenta leer de la factura el documento y el nombre del propietario, junto con los datos del vehículo. La pantalla le dice cuántos datos obligatorios faltan (Faltan N datos para guardar.) y Guardar se habilita cuando están todos. Si FLITO no pudo leer algunos datos, el aviso los nombra (por ejemplo, No pudimos leer: año, color, cilindraje.) y puede pulsar Reintentar lectura. Si cambia la factura y un dato que usted escribió difiere de lo que dice el documento, bajo ese campo verá La factura dice: con el valor leído y el botón Usar este dato; FLITO nunca cambia por sí solo lo que usted escribió. Después de Guardar (el registro queda Guardado), pulse Consultar RUNT. FLITO consulta siempre por VIN y compara seis datos con la factura (VIN, marca, modelo, año, color y cilindraje); la placa y los datos del propietario no entran en esa consulta, son solo datos de FLITO. Si todo coincide, el registro queda Certificado y aparece Descargar certificado, que baja el PDF con los datos de FLITO, el resultado de la comparación y el registro del vehículo en el RUNT. Si hay diferencias, queda No coincide y la tabla le muestra qué dato difiere: corrija el dato o reemplace la factura con Reemplazar factura (PDF, opcional), guarde y consulte de nuevo. Si el RUNT no tiene registro de ese VIN, el registro queda Sin vehículo; si el RUNT no respondió, queda Sin respuesta; en los dos casos puede volver a consultar. El aviso con lo que puede hacer reaparece cada vez que abre un registro Sin vehículo, Sin respuesta o No coincide; al abrir uno Guardado o Certificado no aparece aviso. Un registro que tiene documento del propietario pero no su tipo, guardado antes de que se pidiera, cuenta el tipo entre los datos que faltan y Consultar RUNT queda deshabilitado hasta que lo elija. Un intento que no certifica no deja un certificado guardado. Un VIN que ya tiene certificado no se puede registrar otra vez, y tampoco una placa repetida cuando sí la diligencia. Si cambia la factura o los datos de un registro que aún no está certificado, vuelve a Guardado y debe consultarse de nuevo. La consulta al RUNT se limita a 10 por minuto por usuario. Para eliminar un registro que todavía no esté certificado, pulse Eliminar en su fila o, con el registro abierto, en el detalle; FLITO le pide confirmar y el registro desaparece de la lista junto con su factura. Un registro Certificado no ofrece Eliminar. Para actuar sobre varios a la vez, marque sus casillas (la del encabezado marca las filas que se ven): aparece una barra con Eliminar seleccionados (N), que borra los no certificados y le avisa cuántos quedaron fuera por estar ya certificados, y Descargar certificados, que arma un ZIP con el certificado de cada seleccionado que sí esté certificado (si ninguno lo está, se lo avisa y no descarga nada). Si cambia el embudo o la búsqueda, las marcas de las filas que dejan de verse se quitan: las acciones en lote nunca tocan filas ocultas. Diagrama: un impuesto Pendiente pasa a Solicitado al enviarlo; la liquidación lo deja Solicitado con su valor y el pago con sello lo lleva a Pagado; Rechazar lo deja Con novedad; al enviarlo, la factura se compara con el RUNT y el semáforo queda verde, naranja o rojo"
      },
      {
        "ancla": "clases-de-bajo-cilindraje",
        "titulo": "Clases de bajo cilindraje",
        "texto": "Solo el Administrador ve en el encabezado el botón Clases de bajo cilindraje. Abre la lista de clases de vehículo a las que aplica la regla de 125 cc: si la clase del vehículo está en la lista y su cilindraje es de 125 cc o menos, el impuesto no se solicita; si el cilindraje falta o es 0, queda por verificar. De inicio la lista trae MOTOCICLETA. Para añadir una clase, escríbala en Clase como llega de FLIT y pulse Agregar. Se guarda en mayúsculas y sin tildes; si ya estaba, la ventana se lo dice. Para sacar una, pulse Quitar junto a ella. El cambio aplica en la siguiente lectura de las pantallas, sin esperar la sincronización. Con la lista vacía, ninguna moto se excluye por cilindraje; los vehículos de servicio público siguen sin solicitar impuesto."
      },
      {
        "ancla": "estados",
        "titulo": "Estados",
        "texto": "Cargando: la tabla aún no aparece. En Certificar sin trámite: cargando la lista, Leyendo la factura… al elegir un PDF y Cargando la factura… en la vista previa; error con Reintentar; vacío con Todavía no hay certificaciones. Carga una factura de venta para empezar.; con filtros que no dejan ninguna fila, Ninguna certificación coincide con los filtros. Quita algún filtro o usa «Limpiar filtros». (y, en el tope de 100, La búsqueda solo cubre las 100 certificaciones más recientes.); y lleno con la lista de Vehículo (placa o Sin placa, VIN y marca, línea y año), Estado (Guardado, Certificado, No coincide, Sin vehículo o Sin respuesta), Propietario y Registrado, con casillas de selección y, al marcar alguna, la barra de Eliminar seleccionados y Descargar certificados. Error: mensaje en rojo sobre la tarjeta. Concesiones: si no cargan, aparece el aviso «No pudimos cargar las concesiones. Los demás filtros siguen disponibles.» con Reintentar; el filtro Concesión no se muestra hasta que cargue. Con Concesión puesta y sin filas: «Ninguna fila coincide con «Concesión: …»» con Limpiar filtros. Vacío: No hay impuestos en esta vista. Sincroniza desde el Tablero para traer trámites nuevos. Un usuario con enlace ve en su lugar No hay impuestos de su compañía en esta vista. (o de sus secretarías). Con filtros: Ningún impuesto coincide con los filtros. Si el único filtro puesto es Prenda: Ningún trámite con este filtro. Con Liquidado, pendiente de pago marcado: No hay impuestos liquidados pendientes de pago con estos filtros. Con Con alertas: Ningún impuesto tiene alertas con estos filtros. Quita el preset para ver toda la cola. Aviso de retiros: si FLIT anuló o revocó el trámite de un impuesto que usted solicitó y que ya iba al gestor, arriba de la cola verá Se retiraron 2 impuestos que solicitaste, con la placa, el id del trámite, el motivo (Trámite anulado en FLIT o Trámite revocado en FLIT) y la fecha. No tiene que hacer nada más: pulse Entendido y el aviso no vuelve. Con más de cinco, Ver los N muestra el resto. Si no se pudo revisar, una línea lo dice con Reintentar y la cola funciona igual. Si al enviar o certificar su trámite acaba de anularse en FLIT, un aviso emergente se lo dice y la lista se actualiza sola. Lleno: tabla con compañía, organismo, quién gestiona (Gestor del organismo u Operaciones), estado, fecha de solicitud con los días que lleva, fecha de pago, liquidado y pagado. Una diferencia de recibo muestra Diferencia de valor. Una fila asumida muestra Operaciones. El documento cargado se ve como Liquidación, Pago o Ambos bajo el estado. En la celda del trámite, Analizando o el semáforo de la validación contra el RUNT, y Certificar o el chip Certificado (también el automático)."
      },
      {
        "ancla": "que-no-hace",
        "titulo": "Qué no hace",
        "texto": "No es Gestión Trámites: aquí no se origina el envío masivo de trámites ni se entrega el trámite. No Factura la liquidación ni dispara emisión electrónica. No carga derechos de tránsito (eso es Derechos) ni resuelve OCR (eso es Revisiones OCR). El gestor no ve ni envía los Pendiente; esa frontera la resuelve el Administrador. No muestra ni envía los impuestos que no se solicitan (moto de 125 cc o menos, servicio público, moto sin cilindraje válido, trámite sin factura de venta): esos se ven en Gestión Trámites. Exportar a Excel no se lleva la página que está viendo ni las filas marcadas: se lleva el conjunto filtrado completo. Si ese conjunto es demasiado grande, no entrega un archivo recortado; le pide acotar el filtro. El Auditor no exporta: la exportación es del Administrador y del Gestor de Impuestos. El Auditor tampoco descarga soportes en lote, aunque sí puede marcar filas y usar todos los filtros. Descargar certificados no certifica: solo baja los certificados que ya existen. No consulta el RUNT de nuevo ni guarda el ZIP. La carga masiva no arregla un ZIP: si trae un archivo de más de 15 MB, hay que sacarlo del ZIP, comprimirlo de nuevo y volver a elegirlo. Desde el modal no se puede quitar. No deduce la fase leyendo el documento: la decide usted con el selector o la carpeta del ZIP. El recibo de caja es de uno en uno y desde Ver; no se carga en lote ni paga un impuesto que no tenga liquidación. Cargar comprobante tampoco adivina la fase: la elige usted. No reemplaza un documento ya cargado (para eso está Reemplazar comprobante, solo con el comprobante de pago) ni se ofrece en un impuesto Pendiente o Con novedad. Reversar no borra el comprobante: el que deja de ser soporte queda como evidencia y se consulta en Ver soporte con Ver anterior. Tampoco lo retira de FLIT si ya se había enviado. Comprobante en FLIT 2 y Comprobante en FLIT 1 son solo lectura: no tienen botón para reintentar el envío ni dejan ver el motivo de un error. Reemplazar comprobante no cambia el valor ni la fecha del pago, no reemplaza el recibo de caja ni la liquidación, y no se envía a FLIT 2 si el gestor ya cargó el suyo, ni a FLIT 1 o FLIT 2 si el impuesto se pagó antes de que existiera el envío automático. Al reemplazar, FLITO no borra en FLIT 1 el comprobante anterior. El semáforo compara la factura con el RUNT, pero no corrige ninguno de los dos. Un dato que falta en uno de los dos lados aparece como Sin dato y no cuenta como coincidencia. Con alertas no incluye los impuestos que aún no se han analizado. El aviso de dirección sin confirmar no aparece en un impuesto que aún no se ha analizado o cuyo análisis está en curso, y esos impuestos tampoco se cuentan en el aviso de la descarga. Reintentar validación no aparece en un impuesto ya certificado ni en uno cuya validación está en curso, y no se ofrece en lote: es de uno en uno. Corregir o reintentar el número, la fecha o el avalúo de la factura no es Reintentar validación: no cambia el semáforo, la certificación ni la comparación con el RUNT, y por eso sí funciona con el impuesto ya certificado. Tampoco crea un caso en Revisiones OCR, y no se ofrece en lote: es de uno en uno, desde el detalle. Certificar sin trámite no crea un impuesto en la cola, no registra liquidación ni pago, no se liga a una compañía y no envía el certificado a ningún trámite de FLIT. Lee una factura a la vez: no tiene carga masiva de facturas. No deja un certificado si la comparación no cuadra, y un registro ya certificado no se puede eliminar ni modificar. Descargar certificados no certifica nada nuevo: solo baja en lote los certificados que ya existen."
      }
    ]
  },
  {
    "clave": "flito_tickets",
    "permiso": "flito_tickets",
    "etiqueta": "Soporte",
    "resumen": "Atienda en un solo lugar los tickets de soporte de todos los sistemas, desde que llegan hasta que se resuelven.",
    "version": "1.1",
    "fecha": "2026-12-30",
    "palabrasClave": [
      "soporte",
      "ticket",
      "caso",
      "tomar ticket",
      "asignar responsable",
      "nota interna",
      "escribir al cliente",
      "reabrir"
    ],
    "consultas": [
      "cómo tomo un ticket",
      "cómo asigno un ticket a otra persona",
      "cómo creo un ticket",
      "cómo le escribo al cliente",
      "quién puede leer una nota interna",
      "cómo resuelvo o reabro un ticket",
      "por qué no le llegó el correo al cliente"
    ],
    "secciones": [
      {
        "ancla": "que-es",
        "titulo": "Qué es",
        "texto": "La bandeja de Soporte reúne los tickets que llegan desde los sistemas conectados y los que crea el equipo. Cada ticket tiene su propia página, con lo que reportó la persona, sus datos y todo lo que ha pasado con él."
      },
      {
        "ancla": "para-quien",
        "titulo": "Para quién",
        "texto": "Administrador y quien tenga acceso a Soporte. Quien no tenga el permiso no verá la entrada en el menú. Según su permiso, usted puede solo ver, o también crear, atender y resolver tickets. Los botones que no le corresponden no aparecen."
      },
      {
        "ancla": "como-se-entra",
        "titulo": "Cómo se entra",
        "texto": "En la barra de navegación, pulse Operaciones y el ítem Soporte. En tableta o teléfono use el menú lateral. Con Ctrl + K (Command + K en Mac) puede escribir «soporte» o «ticket». Los avisos de la campana sobre un ticket también lo llevan a su página."
      },
      {
        "ancla": "pasos",
        "titulo": "Pasos",
        "texto": ""
      },
      {
        "ancla": "encontrar-un-ticket",
        "titulo": "Encontrar un ticket",
        "texto": "Mire primero el bloque Nadie los ha tomado: dice cuánto lleva esperando el más antiguo. Toque Nuevo, En gestión, En espera o Resuelto para ver solo ese estado. Tóquelo otra vez para quitar el filtro. Elija Todos, Sin asignar o Míos. Busque por número, título, persona o placa, o abra Filtros para elegir sistema, área o prioridad. Los tickets resueltos no salen en la lista general. Toque Resuelto para ver los de los últimos 30 días."
      },
      {
        "ancla": "tomar-o-asignar",
        "titulo": "Tomar o asignar",
        "texto": "Pulse Tomar en la fila, o Tomar ticket en su página. El ticket queda a su nombre y pasa a En gestión. Para dárselo a otra persona pulse Asignar (o Reasignar si ya tiene responsable). Busque a la persona por nombre o área y elíjala. Si no tiene cuenta en FLITO, recibe un correo con un enlace propio. Si quiere, escriba un mensaje para esa persona. Queda como nota interna. Pulse el botón Asignar a con el nombre de la persona."
      },
      {
        "ancla": "crear-un-ticket",
        "titulo": "Crear un ticket",
        "texto": "Pulse Crear ticket. Elija el Sistema y escriba el Título y el Detalle. Escriba el nombre y el correo de quien reporta, o marque Lo reporto yo. En Agregar más datos puede indicar módulo, tipo, prioridad, área, responsable, trámite y archivos (PDF, JPG o PNG, hasta 5 de 10 MB). Pulse Crear ticket. FLITO le muestra el número."
      },
      {
        "ancla": "dejar-una-nota-interna",
        "titulo": "Dejar una nota interna",
        "texto": "En la página del ticket, baje a Bitácora. Escriba la nota y pulse Guardar nota interna. La nota interna solo la lee el equipo. Lo que usted escribe en Escribir al cliente sí le llega a la persona que reportó. Son dos lugares distintos y una nota nunca se copia al mensaje."
      },
      {
        "ancla": "agregar-un-archivo",
        "titulo": "Agregar un archivo",
        "texto": "En Bitácora, pulse Adjuntar. Elija un PDF, JPG o PNG de hasta 10 MB. Cada ticket admite 5 archivos. El archivo solo lo ve el equipo: no le llega al cliente."
      },
      {
        "ancla": "escribir-al-cliente",
        "titulo": "Escribir al cliente",
        "texto": "En Quién lo reportó, pulse Escribir al cliente. Elija Contarle un avance o Darle la solución. Escriba el mensaje. Trate a la persona de usted y no incluya datos internos. Pulse Ver el correo para leerlo como le va a llegar. Envíe el mensaje. Darle la solución también deja el ticket en Resuelto. Un mensaje enviado al cliente no se puede deshacer ni borrar. Léalo antes de enviarlo."
      },
      {
        "ancla": "poner-en-espera-corregir-datos-y-reabrir",
        "titulo": "Poner en espera, corregir datos y reabrir",
        "texto": "Pulse Cambiar estado, elija En espera e indique qué están esperando. Para seguir, pulse Retomar. En Datos, pulse Editar para corregir área, tipo, prioridad, módulo, cliente o trámite. Lo que escribió la persona no se edita. Si un ticket resuelto necesita más trabajo, pulse Reabrir y escriba el motivo. Al cliente no le llega ningún correo por eso."
      },
      {
        "ancla": "estados",
        "titulo": "Estados",
        "texto": "Cargando: verá filas grises mientras llegan los tickets. Error: «No pudimos cargar los tickets.» Pulse Reintentar. Vacío: «Todavía no hay tickets.» Llegan solos desde los sistemas conectados. Sin resultados: «Ningún ticket coincide con lo que buscas.» Pulse Quitar filtros. Lleno: los tickets en bloques, primero los que nadie ha tomado. El ticket cambió: si otra persona lo cambió mientras usted lo tenía abierto, FLITO le muestra los datos nuevos y conserva lo que escribió. El correo no salió: la página del ticket lo dice junto a los datos de la persona, con el motivo. En la Bitácora, cada mensaje al cliente dice qué pasó con su correo: Lo recibió el cliente: el correo salió. Está por salir: el correo está en espera de envío. No le ha llegado al cliente: hubo un problema con el envío. No salió por correo: el mensaje quedó escrito en el ticket, pero no se envió."
      },
      {
        "ancla": "que-no-hace",
        "titulo": "Qué no hace",
        "texto": "No recibe respuestas del cliente a esos correos. No borra tickets ni notas. Una nota equivocada se corrige con otra. No analiza los archivos que llegan de afuera. Ábralos solo si los esperaba. No cambia el sistema de un ticket ya creado."
      }
    ]
  },
  {
    "clave": "transito_organismos",
    "permiso": "transito_organismos",
    "etiqueta": "Organismos de tránsito",
    "resumen": "Configuración de cada secretaría de tránsito, con su alias, logo, correo de envío de soportes, modalidad FLITO y plantilla de documentos.",
    "version": "1.4",
    "fecha": "2026-12-18",
    "palabrasClave": [
      "organismos de tránsito",
      "secretaría de movilidad",
      "modalidad de gestión",
      "autogestionado",
      "logo del organismo",
      "correo envío de soportes",
      "plantilla de documentos"
    ],
    "consultas": [
      "cómo cambio la modalidad de un organismo",
      "cómo subo el logo de una secretaría",
      "dónde pongo el correo del organismo para envío de soportes",
      "qué documentos pide un organismo de tránsito",
      "qué organismos gestiona FLITO"
    ],
    "secciones": [
      {
        "ancla": "que-es",
        "titulo": "Qué es",
        "texto": "La pantalla Organismos de tránsito: una fila por secretaría de tránsito con su municipio, código, alias, Modalidad FLITO, los usuarios de tránsito que tiene asignados y su estado. La modalidad dice si FLITO gestiona ante ese organismo (Requiere gestión FLITO) o si el organismo lo hace por su cuenta (Autogestionado por el organismo). Desde Editar se configura su nombre corto, su logo, el Correo (envío de soportes) usado cuando una programación de envíos apunta a ese organismo, la modalidad, los parámetros de OCR y ANS, y los documentos que exige por tipo de trámite."
      },
      {
        "ancla": "para-quien",
        "titulo": "Para quién",
        "texto": "Quien tenga el ítem Organismos de tránsito. De partida, el Administrador. Cambiar la modalidad y guardar los parámetros de OCR y ANS pide además la acción de editar la configuración de tránsito. Sin ella, la pestaña Autogestión se ve en solo lectura."
      },
      {
        "ancla": "como-se-entra",
        "titulo": "Cómo se entra",
        "texto": "Menú Administración, ítem Organismos STT, el último de la opción."
      },
      {
        "ancla": "pasos",
        "titulo": "Pasos",
        "texto": "Entre a Organismos de tránsito. El encabezado cuenta cuántas secretarías tienen alias o logo propio. Escriba en el buscador parte de la ciudad, del nombre o del código para filtrar la tabla. Tabla demo de organismos de tránsito con municipio, código, alias, modalidad FLITO, usuarios y estado Pulse Editar en la fila del organismo. En la pestaña General escriba el Alias (el nombre corto que se ve en la bandeja), suba el logo con Subir logo (PNG, JPEG, WEBP o SVG de hasta 512 KB), complete si aplica el Correo (envío de soportes) (opcional; si está vacío, en el envío manual se puede escribir el correo a mano), marque o desmarque Organismo activo en FLIT y pulse Guardar. El logo subido tiene prioridad sobre la URL de un logo externo. Ventana Editar en la pestaña General con el alias, el logo, el correo de envío de soportes, la URL externa y la casilla de organismo activo En la pestaña Autogestión elija la Modalidad, escriba el Motivo del cambio (mínimo 5 caracteres) y pulse Cambiar modalidad. Bajo el botón, un aviso le dice qué pasó con los impuestos de los trámites de este año: al pasar a Autogestionado por el organismo, cuántos impuestos pendientes sin gestión se retiraron y cuántos se conservaron y por qué (con documentos o datos cargados, con excepción o gestión de Operaciones, o compartidos con otra compañía o proceso); al pasar a Requiere gestión FLITO, el arranque de los impuestos corre por partes y el aviso muestra su avance (por ejemplo, «Arrancando impuestos en los trámites de este año: 200 revisados, 12 creados hasta ahora»), que se actualiza solo cada pocos segundos. Puede cerrar la ventana: el proceso sigue, y al volver a abrir Autogestión verá el arranque en curso o, si ya terminó, el resultado del último (cuántos impuestos se crearon, cuántos no porque el vehículo ya tenía el impuesto del año solicitado o pagado y cuántos no cumplían las condiciones de arranque). Si vuelve a autogestionado mientras corre, el arranque se detiene y lo que alcanzó a crearse se retira. El Historial de vigencias muestra desde y hasta cuándo rigió cada modalidad, quién la cambió y por qué. Pestaña Autogestión con la modalidad, el motivo, los parámetros de OCR y ANS y el historial de vigencias demo En la misma pestaña ajuste Umbral OCR (0–1), ANS pactado con el organismo (horas) y Marcar diferencia de valor de impuestos (D-5), y pulse Guardar parámetros. En la pestaña Plantilla documentos elija la Tipología. Sobre la lista nacional marque Ocultar en lo que ese organismo no pide, u Obligatorio en un documento opcional que sí exige; con Agregar anexo STT sume un documento propio. Pulse Guardar plantilla: el cambio aplica al asistente del trámite y al envío a tránsito. Pestaña Plantilla documentos con la tipología, la lista de documentos con Ocultar y Obligatorio y un anexo propio del organismo Diagrama del cambio de modalidad: se elige la modalidad, se escribe el motivo y se cambia; la vigencia anterior se cierra, la nueva queda en el historial y decide si FLITO gestiona ante el organismo Un organismo sin modalidad registrada se muestra como Autogestionado por el organismo. Cada cambio queda en el historial con su motivo."
      },
      {
        "ancla": "estados",
        "titulo": "Estados",
        "texto": "Cargando: la tabla dice «Cargando…». Error: si la lista no carga, aparece un aviso con el motivo y la tabla queda sin filas; recargue la página para intentarlo de nuevo. En Autogestión, si no se puede consultar el avance del arranque, se lee No se pudo consultar el avance del arranque. con Reintentar. Vacío: «Sin resultados» cuando la búsqueda no coincide con ningún organismo. En Autogestión, «Sin vigencias registradas.» si la modalidad nunca se ha cambiado. Si no hay arranque de impuestos en curso ni reciente, no aparece ningún aviso bajo Cambiar modalidad. Lleno: la tabla con Municipio, Código, Alias, Modalidad FLITO, Usuarios, Estado y Acciones."
      },
      {
        "ancla": "que-no-hace",
        "titulo": "Qué no hace",
        "texto": "No asigna usuarios a un organismo: eso se hace en Usuarios, con el rol Tránsito. No es la bandeja de trámites de tránsito: esa es el ítem Tránsito. No define bolsas por organismo: eso es Bolsas, en Finanzas."
      }
    ]
  },
  {
    "clave": "finanzas_reporte_costos",
    "permiso": "finanzas_reporte_costos",
    "etiqueta": "Reporte de costos",
    "resumen": "Lo que se cobra al cliente y lo que se paga al proveedor, trámite por trámite.",
    "version": "3.4",
    "fecha": "2026-12-15",
    "palabrasClave": [
      "reporte de costos",
      "costos por trámite",
      "costo de proveedor",
      "contabilidad",
      "cobros",
      "mes del proveedor",
      "cobrado a clientes"
    ],
    "consultas": [
      "cuánto costó un trámite",
      "cuánto le pagamos al proveedor por un trámite",
      "cómo elijo las columnas del reporte",
      "cómo exporto el reporte de costos",
      "dónde veo lo cobrado a clientes por viajes de un proveedor"
    ],
    "secciones": [
      {
        "ancla": "que-es",
        "titulo": "Qué es",
        "texto": "El cobro al cliente y el costo de proveedor de cada trámite, para contabilidad y cobros. Las filas Liquidadas muestran valores sellados; el resto, valores calculados con las tarifas vigentes, que pueden cambiar hasta que se liquiden. Desde aquí usted Liquida (sella), Factura en sentido FLITO (congela la liquidación ya sellada) y puede Enviar a facturación (emisión electrónica hacia Siigo/DIAN). Son tres verbos distintos: no los mezcle. La vista Consolidado pliega el mismo reporte por cliente y periodo para cerrar el mes. Para ver, mes a mes, lo cobrado a clientes por los viajes adicionales de un proveedor de logística (no lo que se le paga al proveedor), abra Logística › Cuenta › Mes del proveedor. Es solo de consulta; si usted solo tiene acceso a ese mes, Logística abre ahí directo."
      },
      {
        "ancla": "para-quien",
        "titulo": "Para quién",
        "texto": "Financiera y Administrador (liquidan, facturan y envían a emisión). Auditor (solo lectura: ve la tabla, el panel Columnas, los filtros, el Consolidado, los contadores y el detalle de Factura DIAN, y puede Exportar a Excel; no hay casillas ni Liquidar / Facturar / Enviar a facturación). En el panel Viajes, Aplicar tarifa solo lo ve quien tiene el permiso de programar entregas desde FLIT y no tiene enlace a una compañía, a un proveedor o a un organismo; los demás ven el chip Sin tarifa sin el botón."
      },
      {
        "ancla": "como-se-entra",
        "titulo": "Cómo se entra",
        "texto": "En la barra de navegación al pie de la pantalla, pulse Financiera y, en el panel que se abre, el ítem Reporte de costos. También desde Facturación electrónica · Operación, con el enlace ¿Buscas una factura concreta? Ve al reporte de costos. En tableta o teléfono no hay barra al pie: pulse el botón de menú de la barra superior y abra la opción en el menú lateral. También puede pulsar Ctrl + K (Command + K en Mac) y escribir «reporte de costos»."
      },
      {
        "ancla": "pasos",
        "titulo": "Pasos",
        "texto": "Al entrar, el reporte no tiene estado ni periodo elegidos. Encima de la fila de Filtros, elija la etapa: Todos, Listos para liquidar, Incompletos, Por facturar o Facturados (cada una con su cuenta; en el celular la barra se desplaza a lo ancho). El Periodo (Mes o Trimestre, con su año y su índice, o un rango a mano) está en Filtros, junto a Empresa, Concesión y Estado. Escriba en la búsqueda, junto a Filtros, una placa, un VIN o un trámite. Lo que tenga puesto aparece al desplegar Filtros, abajo, en Aplicados, como un chip: la ✕ de cada chip quita ese filtro, y Limpiar filtros deja el reporte sin filtros. Cabecera con Detalle, Consolidado y Exportar a Excel; la barra con las etapas y su cuenta, Periodo, la búsqueda, Más filtros y el chip Estado: Aprobado; debajo, los contadores de Facturación electrónica Filtros es el mismo acordeón de Gestión Trámites: púlselo para desplegarlo y otra vez para plegarlo. Cada filtro lleva su rótulo encima y se abre con un clic: Empresa (puede elegir varias), Concesión (solo las compañías madre, con Sin concesión (independientes); filtra las filas y no acota Empresa), Periodo, Estado, OT (organismo de tránsito, por su nombre), Tipo de trámite, el rango de Creación y, debajo, tres casillas: Solo con soportes completos, Con diferencias (solo trámites con al menos una diferencia documental sin aceptar) y Costo de proveedor sin configurar (solo trámites con algún costo de proveedor sin tarifa). Cada cambio filtra al momento. El botón Filtros lleva un número que dice cuántos tiene puestos. En la columna Concesión, la compañía que es la cabeza de la concesión muestra —; solo sus compañías hijas muestran el nombre de la concesión. Filtrar por una concesión sigue trayendo la cabeza y sus hijas. Panel Más filtros abierto: empresa, tipo, Estado, OT, Creación y las casillas Solo con soportes completos, Con diferencias y Costo de proveedor sin configurar Lea la tabla. Trámite y Placa siempre se ven y, en pantallas anchas, se quedan fijas al desplazar la tabla a lo ancho; la columna de acciones queda fija a la derecha. Por defecto se ven tres grupos: Esencial (empresa, Concesión, tipo, aprobación, Liquidación y Falta), Cobro al cliente (SOAT, impuesto, derecho, logística, trámite digital, adicionales, GMF y Total) y Costo de proveedor. Liquidación queda en blanco mientras el trámite no esté liquidado; luego dice Liquidado o Facturado. Falta nombra lo que le impide liquidarse. Un concepto vacío se nombra: Sin configurar, Sin recibo, Sin pagar, Autogestiona o No aplica; nunca se pinta $0. Bajo el valor de Trámite digital y de Logística, un chip dice de dónde salió: Documento (lo dijo el comprobante de pago aplicado) o Tarifa (la tarifa negociada). Si el comprobante no cuadra con la tarifa, un segundo chip lo avisa con el importe y su signo, por ejemplo Difiere de tarifa +$5.000; si no había tarifa, Sin tarifa configurada. En Adicionales, si el comprobante no cuadra con el catálogo, el chip dice Difiere del catálogo. Cuando alguien ya la aceptó, el chip pasa a Diferencia aceptada y, al enfocarlo o pasar el puntero, muestra quién, cuándo y por qué. El pie Totales suma el filtro entero, no solo la página, y viene calculado del servidor. La tabla aparece sin esperar a los totales: mientras se suman, el pie dice Calculando…. Cambiar de página no los recalcula; cambiar los filtros, sí. Tabla con Trámite y Placa fijas, el grupo Esencial con Liquidado y Facturado en Liquidación, Falta: Impuesto en un trámite y el pie de Totales Elija qué columnas ver con Columnas (el número dice cuántas tiene a la vista de las que hay). El panel las agrupa en Esencial, Cobro al cliente, Costo de proveedor, Más del trámite (creación, estado, OT, mes, trimestre, Factura DIAN, marca, línea, VIN, viajes) y Titular. Total reintegro y Servicio también están ahí, apagadas por defecto. Restablecer columnas vuelve a la vista de siempre. Su elección se recuerda en este navegador. Para tenerlo todo a la vez, Exportar a Excel trae siempre todas las columnas. Panel Columnas abierto con los grupos Esencial y Cobro al cliente; Total reintegro y Servicio sin marcar Lea el grupo Costo de proveedor: Costo SOAT, Proveedor SOAT, Costo logística, Proveedor logística y Total costos. Es lo que FLITO le paga al proveedor por ese trámite: es informativo, no se suma al cobro ni al Total. Cuando un concepto no tiene importe, la celda dice por qué: Sin configurar (no hay tarifa de proveedor vigente para ese concepto), Sin proveedor (el trámite no tiene proveedor asignado), Gestionado por Operaciones (ese concepto no lo paga Finanzas) o Ya contado en el trámite N (el mismo viaje o la misma póliza ya se contó en otro trámite, y no se cuenta dos veces). Mientras el trámite no esté liquidado, el costo es un estimado con la tarifa vigente; al liquidar, se congela. Antes de la entrega de la licencia, la logística se estima con el proveedor de logística configurado en la compañía y su tarifa vigente hoy; con la entrega, manda el proveedor que la hizo y la tarifa de ese día. Si se liquida sin entrega, la logística queda abierta (no se congela la estimación). La celda solo muestra el valor: si es estimado o parcial, lo dice al pasar el puntero o con el lector de pantalla. El pie de este grupo suma el costo del filtro entero; si algún trámite tiene un costo sin configurar, la suma es parcial y así lo dice al pasar el puntero. Grupo Costo de proveedor: Costo SOAT, Proveedor SOAT, Costo logística y Proveedor logística, con un SOAT Sin configurar, una logística Ya contado en el trámite FLIT-DEMO-1 y el pie con las sumas del filtro Use las acciones de la fila. A la vista va una sola acción, la que toca según la etapa: Liquidar (apagado, con Falta: al pasar el puntero, si no se puede), Facturar (con estado Liquidado; congela, no emite ante la DIAN) o Enviar a facturación (con estado Facturado; si no aplica, ¿Por qué no?). Para sellar varias a la vez, marque las casillas: el lote dice cuántos se pueden liquidar; para emitir varios facturados, use la tarjeta Envío a facturación electrónica, cuyo botón dice cuántos se pueden enviar, por ejemplo Enviar 1 a facturación electrónica. El resto vive en el menú ⋮. Soporte abre los documentos del trámite. Servicios abre el panel de servicios adicionales —los que FLITO cobra aparte—, con su total; el número dice cuántos lleva. Desde ahí Añadir servicio toma uno del catálogo activo y Quitar lo retira, mientras el trámite no esté liquidado; si ya lo está, el panel solo se lee: reverse la liquidación para cambiarlos. Viajes abre el desglose de la logística, viaje por viaje: Viaje a FLIT, Llegó a FLIT por correo, Entrega desde FLIT, Lo recogió un tercero en FLIT o Viaje al cliente y, debajo, el medio, la transportadora, la guía y la fecha, cuando los hay. Cada documento del viaje dice lo que cobra: su precio; Incluido (se cobra una vez por trámite: otro documento ya lo cobra); el precio con costo del envío (correo o paquetería); Sin cobro (lo recogió un tercero); o el chip Sin tarifa (la compañía no tenía la tarifa cuando se hizo el viaje). Los trámites con viajes adicionales muestran además cada uno con su precio, cómo se fijó, el motivo, quién lo registró y cuándo, y quién lo hizo (Lo hizo: el proveedor, o la transportadora con (tercero); Sin registrar en los viajes de antes de este cambio; un usuario de una compañía no ve ese dato), y los liquidados antes de estos cambios, cada viaje con su precio, sin el medio ni la fecha. Al pie van cuántos viajes hubo (dos documentos en el mismo viaje son un viaje) y el Total logística; el número del menú dice cuántos viajes lleva cuando hay más de uno. Una línea Sin tarifa no suma al total ni se liquida hasta que se aplique, y el pie lo avisa en naranja. Quien puede, ve junto al chip Aplicar tarifa: toma la tarifa vigente hoy de la compañía, dice Aplicando… mientras trabaja y, al terminar, un aviso confirma el precio aplicado y el total se actualiza. Si la compañía todavía no tiene esa tarifa, el panel lo dice en un aviso que se queda mientras la línea siga sin tarifa: cuando Financiera la fije en Tarifas, vuelva a aplicarla. Aceptar diferencia aparece cuando algún concepto difiere de la tarifa o del catálogo y nadie lo ha aceptado: abre un diálogo con el valor del comprobante, la tarifa (o el catálogo) y la diferencia; escriba por qué se acepta (entre 5 y 500 caracteres, sin datos personales) y confirme. Con dos o tres diferencias en la misma fila, marque cuáles acepta con un solo motivo. Aceptar no cambia el valor ni la liquidación: deja constancia de quién, cuándo y por qué, y Liquidar no se bloquea por tener diferencias. Reversar… (solo el Administrador, sobre un liquidado, no sobre un facturado) pide el motivo y devuelve el trámite a sin liquidar. Menú ⋮ abierto en una fila liquidada con Soporte, Servicios · 1, Viajes y Reversar…; al lado, la acción Facturar Lea los contadores de Facturación electrónica: una pastilla por estado con su cuenta. Pulse una para ver solo esos trámites; púlsela otra vez para quitar el filtro. Conmute entre Detalle y Consolidado en la cabecera. El Consolidado agrupa por cliente y periodo (el tipo del selector) con los mismos filtros, marca en Incompletos cuántos trámites de cada grupo tienen conceptos sin resolver y lleva, aparte y al final, el grupo Costo de proveedor con sus sumas; no resta el costo del cobro. Vista Consolidado: una fila por cliente y periodo con trámites y totales del cobro, el pie Totales del filtro y el botón Exportar consolidado Exporte a Excel. En Detalle, Exportar a Excel descarga un archivo .xlsx con todos los trámites del filtro y del periodo —no solo la página que ve— y con todas las columnas, aunque en pantalla tenga columnas ocultas: primero las del Excel de Financiero, con sus mismos nombres y orden, y al final las del costo de proveedor (Proveedor SOAT, Costo proveedor SOAT, Estado costo SOAT, Proveedor logística, Costo proveedor logística, Estado costo logística y Total costo proveedor). En Consolidado, Exportar consolidado descarga el agrupado por cliente y periodo, con el costo de proveedor al final y cuántos trámites tienen un costo sin configurar. Mientras se genera, el botón dice Generando… y no admite otro clic; al terminar, un aviso bajo la cabecera dice Archivo descargado: con el nombre (reporte-costos_AAAAMMDD-HHmm.xlsx o consolidado-costos_AAAAMMDD-HHmm.xlsx, hora de Colombia). Si el filtro supera el número de filas que admite un archivo, no se descarga nada y el aviso le pide acotar el periodo o el filtro. Si descarga varios archivos seguidos, espere un minuto y use Reintentar la descarga. Si la sesión venció, FLITO lo lleva a ingresar de nuevo; vuelva a la pantalla y exporte otra vez. Los tres verbos del reporte, de un vistazo: Diagrama: un trámite Estimado se liquida y queda Liquidado con valores sellados; se factura y queda Facturado con la liquidación congelada; enviar a facturación lo lleva a la emisión electrónica hacia Siigo y la DIAN; un liquidado se puede reversar y vuelve a Estimado"
      },
      {
        "ancla": "estados",
        "titulo": "Estados",
        "texto": "Cargando: la barra de la tabla dice Cargando trámites… y la tabla muestra filas de espera con las mismas columnas; el pie Totales dice Calculando… mientras se suman, aunque la tabla ya esté a la vista; los contadores dicen Consultando el estado de la facturación electrónica…; la tarjeta de envío, Comprobando cuáles se pueden facturar…. En Consolidado, Calculando el consolidado…. Error: un aviso sobre la tarjeta, sin alarma de color: No se pudo cargar el reporte. Revisa tu conexión y vuelve a intentarlo. con Reintentar. Los contadores: No se pudo consultar el estado de la facturación con Reintentar. En Consolidado: No se pudo calcular el consolidado. Vuelve a intentarlo. con Reintentar. Si solo fallan los totales, la tabla sigue a la vista y el pie dice No se pudieron calcular los totales. con Reintentar totales. Al exportar, el aviso bajo la cabecera dice qué falló y ofrece Reintentar la descarga cuando repetir tiene sentido; Cerrar el aviso lo quita. Concesiones: si no cargan, aparece el aviso «No pudimos cargar las concesiones. Los demás filtros siguen disponibles.» con Reintentar; el filtro Concesión no se muestra hasta que cargue. Con Concesión puesta y sin filas: «Ninguna fila coincide con «Concesión: …»» con Limpiar filtros. Vacío: No hay trámites que coincidan con los filtros (con el periodo, si lo hay), Prueba otro periodo o quita un filtro. y Limpiar filtros. Con Con diferencias marcada: No hay trámites con diferencias sin aceptar en este filtro. Desmarca «Con diferencias» o amplía el periodo. Con Costo de proveedor sin configurar marcada: Todos los trámites de este filtro tienen su costo de proveedor configurado. Contadores: ningún trámite del filtro se ha enviado todavía a facturación electrónica. El filtro OT sin organismos dice Sin organismos que ofrecer. Lleno: la tabla con los grupos que usted eligió en Columnas, una acción y el menú ⋮ por fila, y el pie Totales con el cobro y, aparte, el costo de proveedor del filtro. En Adicionales, un trámite sin servicios adicionales se pinta con un guion, y uno liquidado antes de que existieran dice Sin dato. Un total incompleto ofrece Ver cuáles. En Consolidado, una fila por cliente y periodo con su pie de totales; un periodo sin fecha de aprobación se rotula Sin aprobar. Viajes: un trámite cuya compañía autogestiona la logística se pinta con un guion, y uno liquidado antes de que FLITO cobrara viajes adicionales dice Sin dato; el panel de ese trámite solo muestra el total sellado. Si el trámite ya no existe, el panel ofrece Actualizar el reporte; si perdió el permiso, le pide volver a entrar. Mientras Aplicar tarifa trabaja, el botón dice Aplicando… y no admite otro clic. Si no se pudo aplicar, el panel dice por qué y, si fue la conexión, ofrece Reintentar. Sin tarifa vigente, el aviso No se aplicó la tarifa. se queda en el panel. Si la línea ya tenía precio (otra persona la aplicó o el trámite se liquidó), el panel lo dice y muestra lo que hay ahora."
      },
      {
        "ancla": "que-no-hace",
        "titulo": "Qué no hace",
        "texto": "Facturar no es emitir ante la DIAN: solo congela la liquidación. La emisión electrónica es Enviar a facturación. El costo de proveedor no entra en la facturación, ni en Siigo, ni en el Total: es solo para que Finanzas vea lo que se le paga al proveedor. El consolidado no calcula margen. El proveedor no ve este reporte. No configura tarifas de proveedor: un costo Sin configurar se resuelve en Tarifas, modo Proveedores. El Total reintegro de FLITO incluye la logística y por eso no coincide con el Total Reintegro del Excel manual, que la dejaba fuera. Los trámites viejos pueden salir sin OT o sin titular: FLIT no los traía. Un trámite sin OT queda fuera cuando se filtra por organismo. En los trámites de FLIT 2 el titular llega con su nombre en una sola pieza, sin separar nombres y apellidos, y no se parte por espacios. En el archivo de Excel, en una persona el nombre va solo en Nombre completo y Nombres y Apellidos quedan vacíos; en la tabla aparece entero en Nombres. En una empresa, la razón social va en Nombre completo. Con varios propietarios, el reporte trae solo al principal: su tipo y número de documento, su nombre, su correo, su teléfono y su dirección. Los copropietarios no salen en el archivo. No calcula nada en el navegador: reintegro, servicio, costo de proveedor, mes, trimestre, totales y el consolidado vienen del servidor. No carga boletas del portal: el chip de SOAT conciliado enlaza la boleta; el Excel se carga en Conciliación. No parametriza productos ni terceros de Siigo: eso es Facturación electrónica · Parametrización. Tampoco es la bandeja de casos detenidos: eso es Facturación electrónica · Operación. El panel de Servicios no crea ni tarifa tipos de servicio adicional: eso es Finanzas — Servicios adicionales. Tampoco cambia el valor de uno ya asignado: quítelo y vuelva a añadirlo. Un servicio con el chip Desde comprobante lo asignó un comprobante de pago aplicado: no se quita desde el panel. El panel de Viajes no registra ni quita viajes: eso es la consola logística de Operaciones. Su única acción, Aplicar tarifa, no fija precios a mano ni crea tarifas: toma la vigente hoy, que se configura en Tarifas. Aceptar diferencia no corrige el valor ni el comprobante: si el documento está mal leído, corríjalo en Comprobantes. El Auditor ve las diferencias y usa el filtro, pero no acepta. El Auditor observa; no liquida, no factura ni envía; el panel de Servicios lo ve siempre en solo lectura."
      }
    ]
  },
  {
    "clave": "finanzas_gastos_diarios",
    "permiso": "finanzas_gastos_diarios",
    "etiqueta": "Gastos diarios",
    "resumen": "Cuánto se pagó cada día por SOAT, impuestos, derechos, logística y servicios adicionales.",
    "version": "1.7",
    "fecha": "2026-11-25",
    "palabrasClave": [
      "gastos diarios",
      "pagos del día",
      "SOAT",
      "derechos",
      "logística"
    ],
    "consultas": [
      "cuánto se pagó hoy",
      "dónde veo los gastos de un día"
    ],
    "secciones": [
      {
        "ancla": "que-es",
        "titulo": "Qué es",
        "texto": "Cuánto se pagó cada día por SOAT, impuestos, derechos, logística y servicios adicionales, y cuánto suma el periodo con el GMF estimado. Es una pantalla de lectura: no liquida, no exporta y no abre trámites. Sirve para que usted cuadre caja o responda «¿cuánto salió esta semana?» sin reconstruirlo desde el Reporte de costos."
      },
      {
        "ancla": "para-quien",
        "titulo": "Para quién",
        "texto": "Administrador y, cuando se le concede la página desde Roles y permisos, Financiera y Auditor. Todos ven lo mismo: no hay acciones."
      },
      {
        "ancla": "como-se-entra",
        "titulo": "Cómo se entra",
        "texto": "En la barra de navegación al pie de la pantalla, pulse Financiera y, en el panel que se abre, el ítem Gastos diarios. Está justo después de Reporte de costos. En tableta o teléfono no hay barra al pie: pulse el botón de menú de la barra superior y abra la opción en el menú lateral. También puede pulsar Ctrl + K (Command + K en Mac) y escribir «gastos diarios»."
      },
      {
        "ancla": "pasos",
        "titulo": "Pasos",
        "texto": "Al entrar, la pantalla muestra los últimos 30 días (hoy incluido) para Todas las empresas. La línea sobre las tarjetas dice el rango cubierto y la empresa. Si duda de qué cuenta cada tarjeta, el enlace ¿Qué cuenta cada categoría? de la cabecera lo explica. Lea las cinco tarjetas, siempre en este orden y con la cantidad y el valor en la misma línea (por ejemplo 12 · $ 3.450.000). Qué cuenta cada una y qué día se toma: SOAT pagados, pólizas pagadas, el día del pago del SOAT; Impuestos pagados, recibos pagados, el día del pago del impuesto; Derechos pagados, derechos de trámite con fecha de pago, ese día; Trámites con logística, trámites que llevan logística, el día de aprobación del trámite, con la tarifa vigente ese día; y Servicios asignados, cada servicio adicional asignado a un trámite, el día en que se asignó, con su valor de entonces. Lea el bloque Total del periodo: Suma de categorías, GMF (4×1000) estimado y Total con GMF. El GMF es un estimado calculado sobre la suma del periodo; el banco lo causa por movimiento, no por trámite, y el valor real está en el extracto. La liquidación lo calcula por trámite, así que puede diferir. Filtros Empresa, Periodo y Tipo de gasto; las cinco tarjetas con cantidad y valor, y el bloque Total del periodo con la suma, el GMF estimado y el total con GMF Filtre con Empresa (la misma lista del Reporte de costos) y Periodo (un solo calendario, con atajos de 7 y 30 días). Cambiar cualquiera de los dos vuelve a consultar. El periodo no puede superar 366 días ni terminar antes de empezar: si pasa, el aviso sale bajo el campo y no se consulta. Use Tipo de gasto para ocultar tarjetas: desmarcar Impuestos esconde su tarjeta sin consultar de nuevo. El Total del periodo sigue sumando las cinco categorías y lo dice: Incluye todas las categorías. Con las cinco desmarcadas, Ver los cinco las devuelve. Lea la gráfica Evolución diaria: una barra por día del periodo (los días sin gasto quedan vacíos en su sitio), apilada en el orden de las tarjetas. Pase el puntero por una barra —o entre con Tab y muévase con las flechas— para ver el día, la cantidad y el valor de cada categoría y la suma del día. Los botones de la leyenda hacen lo mismo que Tipo de gasto: ocultar una categoría la quita de las barras y reajusta el eje, sin consultar de nuevo. Ver como tabla abre la misma información en una tabla (día por fila); Ocultar tabla la cierra. Gráfica Evolución diaria con una barra apilada por día, la leyenda de las cinco categorías y el botón Ver como tabla Limpiar filtros vuelve a Todas las empresas, los últimos 30 días y las cinco categorías. Los filtros van en la dirección de la página: usted puede compartir el enlace y quien lo abra verá la misma vista. De dónde sale el dato: de cada pago o evento, no de la liquidación. Por eso puede no coincidir con el Reporte de costos, que agrupa por fecha de aprobación del trámite y usa los valores sellados: si una liquidación corrigió un valor, aquí sigue el del pago."
      },
      {
        "ancla": "estados",
        "titulo": "Estados",
        "texto": "Cargando: los filtros ya se pueden usar; en el lugar de las tarjetas y del total se ven cinco cuadros y una banda en gris. Error: No se pudo cargar el gasto diario. con el motivo debajo y Reintentar, que repite la misma consulta. Vacío: Sin gastos entre … para … con el rango y la empresa nombrados, y Últimos 30 días para volver al arranque. Si ya está en el arranque: Sin gastos en los últimos 30 días. Cambia el rango o la empresa arriba. Lleno: cinco tarjetas, la línea del rango, el bloque Total del periodo y, debajo, la gráfica Evolución diaria: una barra por día, apilada por categoría (cada categoría con su color y su trama, también en la leyenda). Si el rango no tiene gastos, la gráfica dice Sin gastos en el rango. Sin la página concedida: No tienes acceso a Finanzas — Gastos diarios."
      },
      {
        "ancla": "que-no-hace",
        "titulo": "Qué no hace",
        "texto": "No lista trámites, placas ni comprobantes: solo días, cantidades y sumas. No exporta a Excel ni liquida: para eso está el Reporte de costos. No lee la liquidación: si un sellado corrigió un valor, aquí sigue el del pago. El GMF no es el del extracto bancario: es un estimado sobre la suma del periodo."
      }
    ]
  },
  {
    "clave": "flito_bolsas",
    "permiso": "flito_bolsas",
    "etiqueta": "Bolsas",
    "resumen": "Saldos, alta de bolsas, recargas y cierres.",
    "version": "2.3",
    "fecha": "2026-12-28",
    "palabrasClave": [
      "bolsas",
      "saldos",
      "recargas",
      "cierres",
      "crear bolsa",
      "inactivar bolsa",
      "autogestión",
      "documentos",
      "expediente",
      "cámara de comercio",
      "rut",
      "certificado bancario"
    ],
    "consultas": [
      "cómo recargo una bolsa",
      "cuál es el saldo de una bolsa",
      "cómo cierro una bolsa",
      "cómo creo la bolsa de una compañía",
      "puede una compañía tener varias bolsas",
      "por qué un concepto aparece como ya cubierto",
      "cómo cambio el nombre de una bolsa",
      "cuándo se descuenta un pago de la bolsa",
      "cómo inactivo o reactivo una bolsa",
      "por qué no puedo recargar una bolsa",
      "cómo cargo los documentos de la compañía",
      "por qué un documento dice vigencia vencida",
      "qué hago si no se pudo validar un documento",
      "cómo quito un documento que cargué por error",
      "cómo creo una bolsa de tránsito",
      "cómo cierro el mes de una bolsa de tránsito",
      "por qué no puedo reactivar una bolsa de tránsito"
    ],
    "secciones": [
      {
        "ancla": "que-es",
        "titulo": "Qué es",
        "texto": "El saldo que cada cliente tiene precargado con FLIT y el que FLIT mantiene ante las secretarías. Los KPI de Saldo total, Bolsas en riesgo y Conciliación pendiente encabezan la pantalla; debajo, dos acordeones (Compañías y Tránsitos). Usted crea la bolsa de una compañía o de tránsito, elige qué descuenta, la inactiva o la reactiva, y recarga, mueve, corrige y cierra periodos. No Factura la liquidación ni hace emisión electrónica."
      },
      {
        "ancla": "para-quien",
        "titulo": "Para quién",
        "texto": "Financiera y Administrador (operan el dinero). El Auditor no entra: a diferencia del resto de FLITO, las bolsas son solo de Administración y Financiera. Crear, editar e inactivar una bolsa son permisos propios: si no los tiene, esos botones no aparecen."
      },
      {
        "ancla": "como-se-entra",
        "titulo": "Cómo se entra",
        "texto": "En la barra de navegación al pie de la pantalla, pulse Financiera y, en el panel que se abre, el ítem Bolsas. En tableta o teléfono no hay barra al pie: pulse el botón de menú de la barra superior y abra la opción en el menú lateral. También puede pulsar Ctrl + K (Command + K en Mac) y escribir «bolsas»."
      },
      {
        "ancla": "pasos",
        "titulo": "Pasos",
        "texto": "Arriba están Crear bolsa y los KPI Saldo total, Bolsas en riesgo y Conciliación pendiente. Use Buscar (compañía, bolsa o NIT), el filtro Alcance (Todas, Compañías, Tránsito) y el filtro Estado (Todas, Activas, Inactivas) para encontrar una bolsa. Con un alcance elegido solo se ve su acordeón. Cabecera de Bolsas con el botón Crear bolsa, los tres KPI y la barra con Buscar y los filtros Alcance y Estado En Compañías hay una fila por bolsa: una compañía con varias bolsas aparece en varias filas, y debajo del nombre de la compañía se lee el nombre de cada bolsa cuando es distinto. Cada fila dice el Estado (Activa o Inactiva), el Saldo, el Nivel y el Expediente: Docs completos si la compañía tiene válidos la Cámara de Comercio, el RUT, la cédula del representante legal y el certificado bancario, o Docs pendientes si falta alguno, está vencido o no se pudo validar. La columna Expediente solo aparece si usted puede ver documentos. Pulse Ver detalle en una fila o en una alerta de Alertas de saldo: la alerta abre la bolsa que tiene el saldo bajo. En Tránsitos, cada fila dice la Bolsa, el Estado, el Saldo (con − si está en préstamo) y el Nivel (incluye En préstamo); pulse Ver detalle. Acordeón Compañías con una alerta de saldo crítico y la tabla de compañías con estado, saldo, nivel y Ver detalle; debajo, Tránsitos Para dar de alta una bolsa, pulse Crear bolsa y responda ¿De quién es la bolsa?. Con Compañía: elija la compañía (las inactivas aparecen con (Inactivo) y no se pueden elegir), marque en ¿Qué conceptos descuenta? al menos uno (ninguno viene marcado y el GMF no se elige) y escriba el Nombre de la bolsa (obligatorio, mínimo 3 caracteres, sin repetir el de otra bolsa de la misma compañía); luego Crear bolsa. Si la compañía ya tiene bolsas activas, los conceptos que ellas cubren aparecen deshabilitados con Ya lo cubre y el nombre de esa bolsa, y el enlace Ver esa bolsa: un concepto solo puede estar en una bolsa activa de la compañía. Si todos están cubiertos, Crear bolsa no se habilita hasta que quite conceptos de otra bolsa o la inactive. Se abre el detalle de la bolsa nueva. Con Tránsito: escriba el Nombre, marque en ¿Qué cobros descuenta? al menos uno y elija las Secretarías a las que aplica; luego Crear bolsa. Se abre el detalle de la bolsa nueva. Si una secretaría ya la cubre otra bolsa activa para el mismo cobro, el formulario lo dice junto a la secretaría y con el nombre de esa bolsa: quítela o desmarque ese cobro para guardar. Formulario Crear bolsa con la opción Compañía, una compañía elegida, los seis conceptos, SOAT marcado como Autogestionado y el aviso de autogestión En el detalle de la bolsa: el estado, el saldo y los conceptos que descuenta. Si la compañía tiene más de una bolsa, arriba aparece Bolsa con una pastilla por cada una (las inactivas dicen (inactiva)): pulse otra para ver su saldo, sus movimientos y sus cierres. Elija el Periodo contable y, si necesita el histórico, marque Ver el libro completo (todos los periodos). Las acciones son Registrar una recarga (valor con punto de miles, p. ej. 236.700, y comprobante; Registrar recarga), Movimiento manual (Registrar movimiento), Corregir un movimiento (Asentar corrección) o Cerrar el periodo (el botón dice Cerrar y el nombre del mes; Confirmar el cierre; irreversible). Debajo, el consumo por organismo y por concepto, y los movimientos, que puede Exportar CSV. La columna Trámite de los movimientos trae un enlace que abre el detalle del trámite en Trámites (también en bolsas de compañía); si no tiene permiso para ver trámites, se muestra solo el texto. La columna Soportes ofrece Ver y Descargar por cada soporte del comprobante que originó el movimiento. Sin organismo aparece solo cuando de verdad no hay organismo. Un movimiento que revierte a otro lleva el enlace Revierte el movimiento del… y lo lleva hasta el original. Detalle de la bolsa de una compañía: Activa y Normal, Editar bolsa e Inactivar, el saldo, los conceptos que descuenta con SOAT autogestionado, el periodo contable y el extracto Para cambiar el nombre o los conceptos, pulse Editar bolsa y luego Guardar cambios. Los conceptos que cubre otra bolsa activa de la compañía aparecen deshabilitados; si alguien los tomó mientras usted editaba, el formulario lo dice junto a cada concepto: desmárquelo para guardar. Si el nombre ya lo usa otra bolsa de la compañía, el formulario lo dice junto al nombre. Para dejar de usar una bolsa, pulse Inactivar, escriba el Motivo (mínimo 5 caracteres) y Inactivar bolsa. Para volver a usarla, Reactivar bolsa con su motivo. El saldo y los movimientos se conservan. Si mientras estuvo inactiva otra bolsa de la compañía tomó alguno de sus conceptos, no se puede reactivar: el aviso dice qué concepto y en qué bolsa está, con Ver esa bolsa. Quite el concepto de esa bolsa (o inactívela) y vuelva a intentarlo. Al final del detalle de una bolsa de compañía está la sección Documentos: Cámara de Comercio, RUT, Cédula del representante legal, Certificado bancario y Documento adicional (opcional). Pulse Cargar (o Reemplazar si ya hay uno) y elija un PDF, JPG o PNG de hasta 15 MB. La versión anterior queda en Historial, y con el icono de descarga baja la vigente. La Cámara de Comercio, el RUT y el certificado bancario quedan en Validando… mientras el sistema lee la fecha de expedición; si no la puede leer quedan en No se pudo validar: pulse Digitar fecha, escriba la fecha y Guardar fecha. Si la fecha leída está mal, use Corregir. Si el archivo vigente está mal (de otra compañía, otro documento o ilegible), pulse Quitar al final de la fila, escriba si quiere un motivo (opcional, sin datos personales) y confirme con Quitar versión: la fila vuelve a Pendiente con Cargar, y la versión queda en Historial como retirada, con quién la retiró, cuándo, el motivo y su descarga. Si era uno de los cuatro principales, el expediente pasa a Docs pendientes. Arriba de la sección, Docs completos indica que los cuatro principales están válidos y Docs pendientes que falta alguno. Sección Documentos del detalle de la bolsa: Docs pendientes, 2 de 4 principales válidos; Cámara de Comercio Válido, RUT Vigencia vencida, cédula Válido, certificado bancario No se pudo validar y documento adicional Pendiente, con Reemplazar, descargar, Historial, Quitar, Corregir, Digitar fecha y Cargar En el detalle de una bolsa de tránsito: el estado, el nivel, el saldo (y lo que se debe si está En préstamo), lo cargado y lo consumido, y la Cobertura (pulse Ver para la lista de secretarías y cobros). Las acciones son Cargar saldo (valor, fecha y soporte opcional; Registrar carga), Editar cobertura (Guardar cambios), Recuperar movimientos del mes e Inactivar. Debajo están los Movimientos y los Cierres del mes: con Cerrar un mes elija el Mes y pulse Cerrar con el nombre del mes; el cierre queda en la lista con el saldo inicial, las entradas, las salidas y el saldo final. Recuperar movimientos del mes (en el detalle de cada bolsa, de tránsito y de compañía): abre un diálogo con una vista previa (candidatos, aplicables, valor y omitidos con su motivo). Pulse Aplicar N movimientos, confirme el monto y verá el resultado. Cubre solo el mes calendario en curso, no toca meses cerrados y puede repetirse sin duplicar. Con la bolsa inactiva dice Activa la bolsa para recuperar movimientos. Tras guardar la cobertura o reactivar la bolsa, un aviso le ofrece Revisar movimientos o Ahora no. Una compañía puede tener varias bolsas: por ejemplo, una para SOAT y otra para derechos de tránsito e impuestos, o una sola con todo. Cada concepto solo puede estar en una bolsa activa de la compañía, y cada bolsa lleva un nombre que no se repite dentro de la compañía. El pago se descuenta de la bolsa en el momento en que el trámite queda pagado, venga de donde venga el comprobante: el SOAT y el derecho de tránsito al cargar su comprobante, y el impuesto al cargar el comprobante de pago (el de liquidación no descuenta), ya sea desde su propio módulo o desde los comprobantes. Si luego se reversa ese pago o se reemplaza el comprobante de pago del impuesto, el valor vuelve a la bolsa; con el periodo de la bolsa ya cerrado, esa operación no se permite. Un documento con fecha de expedición vale 30 días: el día 31 pasa solo a Vigencia vencida y hay que cargar uno más reciente. La cédula y el documento adicional no vencen. Los documentos son de la compañía, no de la bolsa, y solo los ve el personal de FLIT. Un organismo autogestionado sí descuenta de la bolsa de tránsito cuando se aplica un comprobante de pago: su autogestión solo decide si se solicita el impuesto, no si se descuenta. La de la compañía no cambia. Si un concepto lleva la marca Autogestionado, la compañía lo gestiona por su cuenta: no llegarán movimientos a la bolsa por ese concepto salvo excepciones. Puede marcarlo igual. La autogestión se cambia en Clientes y proveedores (enlace Cambiarlo en Clientes y proveedores). En una bolsa de tránsito, una secretaría autogestionada para impuestos lleva el aviso este organismo es autogestionado para impuestos: no se solicitan desde FLITO. Al aplicar un comprobante o recuperar movimientos, sí pueden llegar a la bolsa cuando hay cobertura, en el detalle y al editar la cobertura. Puede guardar igual. Una bolsa de tránsito inactiva no recibe descuentos ni cargas: Cargar saldo se ve deshabilitado y el detalle avisa Reactiva la bolsa primero. Al inactivarla, sus secretarías quedan libres para otra bolsa; si al reactivarla otra bolsa activa ya cubre alguna, el detalle lo dice con la secretaría, el cobro y el enlace Ver a esa bolsa, y la bolsa sigue inactiva. Con la bolsa inactiva no se registran recargas, movimientos manuales ni correcciones, y los trámites no descuentan de ella. El detalle lo avisa con Reactiva la bolsa primero. El cierre del periodo sigue disponible. Los documentos se pueden ver y descargar, pero no cargar ni corregir hasta reactivarla. El ciclo de la bolsa de una compañía en un periodo, de un vistazo: Diagrama: se crea la bolsa y se eligen sus conceptos; durante el periodo hay recargas, consumos y movimientos manuales o correcciones; al cerrar el periodo y confirmar el cierre queda cerrado de forma irreversible y se descarga el reporte"
      },
      {
        "ancla": "estados",
        "titulo": "Estados",
        "texto": "Cargando: el encabezado Bolsas se ve; el tablero aún no (esqueleto). Error: No pudimos cargar las bolsas. Revisa tu conexión e intenta de nuevo. y Reintentar. Vacío: Todavía no hay bolsas. Crea la primera y elige si es de una compañía o de tránsito. con Crear bolsa. Si la búsqueda no encuentra nada: Ninguna bolsa coincide con… y Limpiar filtros. Lleno: KPI, alertas de saldo y la tabla de compañías con estado, saldo, nivel y expediente. Expediente en la tabla: mientras se consulta se ve una barra gris; si la consulta falla, la celda muestra — y arriba de la tabla aparece No pudimos cargar el estado de los documentos. con Reintentar. La tabla funciona igual. Documentos: mientras carga, Cargando el expediente; si falla, No pudimos cargar los documentos de la compañía. Intenta de nuevo. con Reintentar; sin documentos, Todavía no hay documentos. Carga los cuatro principales para dejar el expediente completo. Si solo puede ver documentos (o la bolsa está inactiva), no aparecen Cargar, Digitar fecha ni Quitar. En Historial, cada versión dice si es la vigente, si fue reemplazada por una carga nueva o si fue retirada con Quitar; las retiradas muestran Retirada por y el motivo, y se pueden descargar. Tránsito: si no hay ninguna, Todavía no hay bolsas de tránsito. Pulsa «Crear bolsa» y elige Tránsito. En el detalle, Movimientos y Cierres del mes cargan cada uno por su lado: si uno falla dice No pudimos cargar… con su propio Reintentar, y sin datos dice Esta bolsa todavía no tiene movimientos o Todavía no se ha cerrado ningún mes. Compañía sin bolsa: el detalle dice Crea la bolsa de la compañía primero con Crear bolsa (la compañía ya viene elegida). Si al recargar aparece ese mismo aviso, la bolsa no existe todavía. Compañía con varias bolsas: si llega al detalle por la compañía y no por una bolsa, el detalle dice cuántas bolsas tiene y le pide elegir cuál quiere ver. Si las otras bolsas no cargan, el selector Bolsa dice No pudimos cargar las otras bolsas de la compañía. con Reintentar, y el detalle de la bolsa actual sigue funcionando."
      },
      {
        "ancla": "que-no-hace",
        "titulo": "Qué no hace",
        "texto": "No cuadra el Excel del portal SOAT: eso es Conciliación. Cargar o conciliar una boleta no se hace aquí. No Factura (congelar la liquidación) ni envía a emisión electrónica: eso vive en Reporte de costos y en Facturación electrónica · Operación. No es el listado de compañías ni cambia su autogestión: las tarifas, la ficha comercial y la autogestión están en Clientes y proveedores. No borra una bolsa: se inactiva y se puede reactivar. Recuperar movimientos no toca meses cerrados: solo el mes en curso. Quitar un documento no lo borra: la versión queda en Historial como retirada. Para restaurarla, vuelva a cargar el archivo. El Auditor, el Proveedor y el Gestor de Impuestos no operan bolsas."
      }
    ]
  },
  {
    "clave": "flito_tarifas",
    "permiso": "flito_tarifas",
    "etiqueta": "Tarifas",
    "resumen": "Cuánto se le cobra a cada cliente y cuánto cobra cada proveedor por su servicio.",
    "version": "2.7",
    "fecha": "2026-12-15",
    "palabrasClave": [
      "tarifas",
      "precios",
      "cobro por trámite",
      "logística",
      "costo de proveedor",
      "tarifa de proveedor"
    ],
    "consultas": [
      "cuánto se le cobra a un cliente",
      "cómo cambio la tarifa de un cliente",
      "cuánto nos cobra un proveedor",
      "cómo fijo lo que cobra un proveedor de SOAT o de logística"
    ],
    "secciones": [
      {
        "ancla": "que-es",
        "titulo": "Qué es",
        "texto": "La pantalla donde se fija cuánto cobra FLITO a cada cliente por el trámite digital —Matrícula, Traspaso y Otros— y por la logística, que tiene tres precios: Entrega a cliente, Entrega a FLIT y Entrega de FLIT a cliente. Cada valor tiene una vigencia: rige desde el momento en que usted lo guarda y hasta que lo cambie o deje de cobrarlo. Tiene dos modos, que se eligen en Ver tarifas de: Clientes —lo que FLITO cobra a cada compañía— y Proveedores —lo que cada proveedor le cobra a FLITO por su servicio, en pesos y sin IVA—. Son valores distintos y no se mezclan."
      },
      {
        "ancla": "para-quien",
        "titulo": "Para quién",
        "texto": "Administrador y Financiera. El Auditor, el Proveedor y el Gestor de Impuestos no entran aquí."
      },
      {
        "ancla": "como-se-entra",
        "titulo": "Cómo se entra",
        "texto": "En la barra de navegación al pie de la pantalla, pulse Financiera y, en el panel que se abre, el ítem Tarifas. También desde Clientes y proveedores, con el botón Tarifas de la fila de una compañía, que abre esta pantalla con esa compañía ya elegida. En tableta o teléfono no hay barra al pie: pulse el botón de menú de la barra superior y abra la opción en el menú lateral. También puede pulsar Ctrl + K (Command + K en Mac) y escribir «tarifas»."
      },
      {
        "ancla": "pasos",
        "titulo": "Pasos",
        "texto": "Con Ver tarifas de en Clientes, elija la compañía en la lista Clientes de la izquierda (o búsquela en Buscar cliente…). Las que tienen valores sin configurar muestran Falta 1 o Faltan N; con la pestaña Con faltantes ve solo esas. Un cliente inactivo aparece en gris con Inactivo y no se puede elegir. A la derecha, las tres filas del trámite digital —Matrícula, Traspaso y Otros— y, debajo, el grupo Logística con tres paneles, Entrega a cliente, Entrega a FLIT y Entrega de FLIT a cliente; cada uno con el valor vigente, desde cuándo y quién lo fijó. Entrega a FLIT también hay que configurarla —cuenta en Falta / Faltan N—, pero solo se cobra cuando la logística pasa por FLIT; sin precio no se puede registrar un viaje a FLIT y no se bloquea nada más. Entrega de FLIT a cliente se cobra cuando un mensajero lleva al cliente lo que esperaba en FLIT; también cuenta en Falta / Faltan N. Mientras no tenga valor, el panel avisa Mientras falte, Programar entrega y otras salidas desde En FLIT no cobran este tramo para esta compañía. Ese precio se cobra cuando, desde la etapa En FLIT, se programa una entrega o se saca el documento hacia el cliente. Lista de clientes con Faltan 2 y Faltan 6, y las tarifas de un cliente con Faltan 2 valores: el trámite digital con valor y, debajo, el comienzo del grupo Logística con sus tres paneles Pulse Fijar valor en una fila o panel que diga Sin configurar, o Cambiar en uno que ya tenga valor. Escriba el número y pulse Guardar (o Cancelar). El tipo de trámite ya está en la fila: no se escribe. Panel Entrega a FLIT en edición con el valor escrito y los botones Guardar y Cancelar; al lado, Entrega de FLIT a cliente Sin configurar con el chip Falta y su aviso Si escribe 0, FLITO le pide confirmar: cero significa que el trámite se cobra a $0, no que está sin configurar. Para no cobrar un concepto, pulse Dejar de cobrar y confirme (en un panel sin valor este botón está apagado). La fila o el panel vuelve a Sin configurar y la vigencia queda cerrada en el historial, con su nombre y la hora. Pulse Historial en una fila o panel, o Historial del cliente arriba, para abrir Historial de vigencias: valor, desde, hasta (o Vigente), quién la fijó y quién la cerró. Las pastillas filtran por trámite y Fijadas entre acota por fecha. Historial de vigencias con las pastillas de cada trámite, entre ellas Entrega de FLIT a cliente, y una tarifa Vigente con la anterior cerrada, con quién la fijó y quién la cerró Para ver lo que cobra un proveedor, en Ver tarifas de pulse Proveedores. A la izquierda aparecen los proveedores activos (o búsquelos en Buscar proveedor…); en un celular, elíjalo en Proveedor. Al elegir uno, verá solo los servicios que presta: Logística tiene un valor; SOAT tiene dos, SOAT con trámite y SOAT sin trámite. Si presta los dos servicios, verá las tres filas, cada una con su propio valor. Fijar valor, Cambiar, Dejar de cobrar e Historial funcionan igual que en Clientes, también la confirmación al guardar 0. Historial del proveedor reúne todas sus vigencias. Si otra persona cambió el mismo valor mientras usted lo editaba, FLITO no guarda el suyo y avisa Otro usuario cambió este valor. Recarga para ver el vigente con el botón Recargar. Un proveedor inactivo se ve en modo de solo lectura con el aviso Este proveedor está inactivo.: su historial se conserva, pero no se le pueden fijar ni cambiar valores. Si a un proveedor se le quita un servicio, su fila deja de mostrarse; en el historial, ese valor aparece con Sin servicio asignado, y vuelve si se le asigna el servicio otra vez. Cómo cambia un valor y qué queda guardado, de un vistazo (igual en los dos modos): Diagrama: una fila sin configurar pasa a vigente al fijar valor y guardar; cambiarla cierra la vigencia anterior y abre otra; dejar de cobrar la devuelve a sin configurar; todo queda en el historial con quién la fijó y quién la cerró"
      },
      {
        "ancla": "estados",
        "titulo": "Estados",
        "texto": "Cargando: un esqueleto en el lugar de la lista o de la matriz, con los botones apagados. Error: No se pudieron cargar los valores de… con Reintentar. FLITO no muestra $0 ni Sin configurar por un error: si ve una fila, es lo que hay guardado. Vacío: Todavía no hay clientes. cuando no existe ninguna compañía; Sin configurar en la fila a la que no se le ha fijado valor. En los paneles de logística, Sin configurar va con el chip Falta y un aviso de lo que no se puede hacer sin ese precio; el de Entrega de FLIT a cliente dice Mientras falte, Programar entrega y otras salidas desde En FLIT no cobran este tramo para esta compañía. Lleno: las tres filas de trámite y los tres paneles de logística del cliente con su valor, desde cuándo rige y quién lo fijó. En Proveedores: No hay proveedores activos. cuando no hay ninguno, y un aviso cuando el proveedor elegido no tiene servicios asignados."
      },
      {
        "ancla": "que-no-hace",
        "titulo": "Qué no hace",
        "texto": "No cambia lo ya liquidado. Un trámite que ya se facturó conserva el valor con el que se liquidó, aunque usted cambie la tarifa después. Cada trámite vale lo que regía en su fecha de aprobación. Si hoy cambia un valor, aplica a los trámites que se aprueben desde hoy; los aprobados antes siguen con el valor de entonces. No borra ni «desactiva» tarifas: una vigencia se cierra y queda en el historial. No decide si el cliente autogestiona la logística: Gestiona FLITO o Autogestiona el cliente se lee aquí, pero se cambia en Clientes y proveedores. No muestra el reporte de costos ni lo que se cobró en cada trámite. Lo que cobra un proveedor solo queda registrado: todavía no se usa para liquidar ni para el reporte de costos, y un valor Sin configurar no bloquea ningún SOAT ni ninguna entrega. El proveedor no ve esta pantalla ni sus valores."
      }
    ]
  },
  {
    "clave": "flito_servicios_adicionales",
    "permiso": "flito_servicios_adicionales",
    "etiqueta": "Servicios adicionales",
    "resumen": "Catálogo de servicios cobrados aparte del trámite y su valor.",
    "version": "1.6",
    "fecha": "2026-11-25",
    "palabrasClave": [
      "servicios adicionales",
      "catálogo de servicios",
      "valor del servicio"
    ],
    "consultas": [
      "cómo creo un servicio adicional",
      "cuánto vale un servicio adicional"
    ],
    "secciones": [
      {
        "ancla": "que-es",
        "titulo": "Qué es",
        "texto": "El catálogo de lo que FLITO cobra aparte del trámite: paz y salvo de impuestos, diagnóstico, derecho de petición y los tipos que Financiera añada, cada uno con su valor en pesos. Es el mismo catálogo para todas las compañías: el valor no se fija por cliente."
      },
      {
        "ancla": "para-quien",
        "titulo": "Para quién",
        "texto": "Administrador y Financiera. Auditor, Proveedor, Gestor de Impuestos, Mensajero y Cliente no entran aquí."
      },
      {
        "ancla": "como-se-entra",
        "titulo": "Cómo se entra",
        "texto": "En la barra de navegación al pie de la pantalla, pulse Financiera y, en el panel que se abre, el ítem Servicios adicionales. Está junto a Tarifas. En tableta o teléfono no hay barra al pie: pulse el botón de menú de la barra superior y abra la opción en el menú lateral. También puede pulsar Ctrl + K (Command + K en Mac) y escribir «servicios adicionales»."
      },
      {
        "ancla": "pasos",
        "titulo": "Pasos",
        "texto": "Pulse Editar en la fila de un tipo para cambiar su nombre, su descripción o su valor, y luego Guardar cambios. Solo se envía lo que usted cambió; si no cambió nada, el botón queda apagado y la pantalla lo dice (No has cambiado nada.). Ventana Editar tipo con Nombre, Descripción (opcional) y Valor, y el botón Guardar cambios apagado porque no hay cambios Pulse Nuevo tipo para crear uno: escriba el nombre, una descripción si hace falta y el valor en pesos, y pulse Crear tipo. No puede haber dos tipos activos con el mismo nombre, aunque cambien tildes o mayúsculas: si ya existe, la pantalla se lo indica bajo el campo Nombre y conserva lo escrito. Ventana Nuevo tipo con los campos vacíos y el botón Crear tipo Pulse Dar de baja en la fila y confirme con Dar de baja para retirar un tipo. Desde ese momento deja de ofrecerse y no se puede reactivar; el nombre queda libre para un tipo nuevo. Marque Mostrar dados de baja para ver los tipos retirados junto a los activos, con su fecha de baja y sin acciones. Desmárquelo para volver a la lista de activos. Catálogo con Mostrar dados de baja marcado: los cuatro tipos activos y uno Dado de baja con su fecha y sin botones Los tres tipos iniciales aparecen a $ 0 con la marca Por tarifar hasta que usted les ponga valor con Editar; sobre la tabla, la pantalla dice cuántos siguen a $ 0. Catálogo de tipos activos con su descripción, valor y estado; uno a $ 0 con la marca Por tarifar El ciclo de un tipo de servicio, de un vistazo: Diagrama: un tipo nuevo queda activo y se ofrece al asignar; se puede editar; al darlo de baja queda dado de baja de forma definitiva, sin reactivar, y su nombre queda libre para un tipo nuevo"
      },
      {
        "ancla": "estados",
        "titulo": "Estados",
        "texto": "Cargando: un esqueleto en el lugar de la tabla. Nuevo tipo sigue disponible. Error: No se pudo cargar el catálogo de servicios adicionales. con Reintentar. Vacío: Aún no hay tipos de servicio adicional. con el botón Nuevo tipo. Lleno: la tabla con nombre, descripción, valor y estado (Activo o Dado de baja) de cada tipo, ordenada por nombre."
      },
      {
        "ancla": "que-no-hace",
        "titulo": "Qué no hace",
        "texto": "No borra ni reactiva un tipo: dar de baja es definitivo y el tipo queda visible solo marcando Mostrar dados de baja. No guarda historial de valores: al cambiar un valor, el anterior no se consulta desde aquí. No dice a qué trámites se cobró cada servicio ni cuánto se ha cobrado: eso no está en esta pantalla. No fija valores por cliente: el catálogo es el mismo para todas las compañías."
      }
    ]
  },
  {
    "clave": "flito_comprobantes",
    "permiso": "flito_comprobantes",
    "etiqueta": "Comprobantes",
    "resumen": "Cargue cualquier comprobante y revise lo que FLITO leyó.",
    "version": "1.17",
    "fecha": "2026-12-28",
    "palabrasClave": [
      "comprobantes",
      "cargar comprobante",
      "lectura",
      "OCR"
    ],
    "consultas": [
      "cómo cargo un comprobante",
      "qué leyó FLITO del comprobante",
      "por qué me pide un motivo",
      "cómo reviso los pendientes uno tras otro"
    ],
    "secciones": [
      {
        "ancla": "que-es",
        "titulo": "Qué es",
        "texto": "La puerta única para los comprobantes de pago y los soportes de un trámite: facturas de SOAT, recibos de impuesto y de derechos de tránsito, facturas de servicios, transferencias y cualquier documento del trámite. FLITO lee cada documento y le muestra qué es, a qué llave corresponde (ID FLIT, placa o VIN) y qué valores trae, con la confianza de cada dato. Lo que cruza con un único trámite se aplica solo; el resto queda en Pendientes con lo que le falta, para que usted lo complete en su misma fila y lo aplique como pago, o lo adjunte como documentación desde el detalle."
      },
      {
        "ancla": "para-quien",
        "titulo": "Para quién",
        "texto": "Financiera y Administrador. El Auditor no entra a esta pantalla."
      },
      {
        "ancla": "como-se-entra",
        "titulo": "Cómo se entra",
        "texto": "En la barra de navegación al pie de la pantalla, pulse Financiera y, en el panel que se abre, el ítem Comprobantes. En tableta o teléfono no hay barra al pie: pulse el botón de menú de la barra superior y abra la opción en el menú lateral. También puede pulsar Ctrl + K (Command + K en Mac) y escribir «comprobantes». Para que los PDF lleguen solos desde su correo de Outlook, pulse Desde Outlook, junto a Cargar comprobantes (si su usuario tiene acceso). Allí conecta su buzón y elige de qué remitentes se toman los PDF; esos documentos entran a esta misma cola y se asocian igual que los cargados a mano. Si su Outlook se pausó, esta pantalla lo avisa con Reconectar."
      },
      {
        "ancla": "pasos",
        "titulo": "Pasos",
        "texto": "Pulse Cargar comprobantes. Elija PDF o imágenes (JPG, PNG, WEBP). En una carga caben hasta 150 archivos, cada uno de hasta 15 MB. El modal le muestra cuántos archivos eligió y cuánto pesan frente al tope (por ejemplo 2 archivos · 0.0 MB de 250 MB); si se pasa, FLITO se lo dice y no envía nada: quite archivos y vuelva a intentar. Un PDF que traiga varios documentos seguidos se lee documento por documento: cada uno aparece con sus páginas (por ejemplo p. 3-4). Ventana Cargar comprobantes con dos imágenes elegidas, el contador de archivos y peso, y los botones Subir y procesar y Cancelar Pulse Subir y procesar. Con muchos archivos verá enviando X de N archivos. No cierre la ventana: lo que ya se envió queda guardado aunque cierre. Al terminar, lea el resultado por documento: Aplicado (FLITO lo cruzó con un único trámite y ya quedó en su concepto; el detalle dice cuál y por cuánto; el chip Aplicados cuenta cuántos fueron), Pendiente (leído, con el motivo por el que espera: sin llave de cruce, tipo o concepto sin identificar, lectura poco confiable, sin lectura…), Duplicado (ese archivo ya se había cargado; Ver el original lo abre) o Fallido (no es PDF ni imagen, o el PDF pasa de 150 páginas). Pulse Listo: la cola queda filtrada por esa carga, en Pendientes si quedó alguno por resolver o en Aplicados si no quedó ninguno; si solo hubo duplicados o fallidos, sigue en la pestaña en la que estaba. La ✕ del chip quita ese filtro. En la cola, cada carga va agrupada con su fecha, hora y quién la subió. Cada fila dice Qué falta (en las otras pestañas, Estado), la Placa y trámite, el Concepto y el Valor. Las pastillas Pendientes, Aplicados, Descartados y Todos cambian lo que ve; Solo esta carga filtra por esa carga; el selector Estado de asociación separa los pendientes de asociar de los rechazados como pago, y los aplicados automáticos de los manuales y de los adjuntados como documentación; los selectores Concepto y Motivo afinan lo que ve. El selector Origen (Todos los orígenes, Correo, Manual) separa lo que llegó por correo de lo que se cargó a mano: los de correo dicen Por correo bajo el nombre del documento; el remitente se ve en el detalle. Si filtra por Correo y no hay filas, la cola lo dice («No hay comprobantes llegados por correo con estos filtros»). También puede filtrar por Trámite (ID FLIT) (de 2 a 30 caracteres), por Placa (mínimo 3 caracteres; no queda en la dirección de la página) y con Aplicados sin descuento en bolsa, que le recuerda que algunos comprobantes no descuentan a propósito (organismo o compañía autogestionada, o trámite sin bolsa): revise cada caso. Cuando el documento parece de otro concepto, la fila lo pregunta: en un pendiente, pulse ¿Es …? y el concepto queda cambiado; en un aplicado, Parece: {concepto} abre Cambiar concepto… con ese concepto. En una fila con trámite, Ver trámite abre Gestión Trámites filtrada por esa placa en otra pestaña. Cola de comprobantes pendientes agrupada por carga: cada fila dice qué falta y deja escribir la placa y elegir el concepto; una está lista para aplicar, otra sugiere una placa parecida y otra espera a su trámite Complete el pendiente en su fila, como explica Asociar y aplicar. Para ver el documento, pulse su nombre (o Ver en un aplicado o descartado). A la izquierda verá el documento: si vino dentro de un PDF con varios, solo se muestran sus páginas; a la derecha, lo que FLITO leyó. Los datos dudosos llevan su confianza: Media, Baja o Sin lectura; si dos lecturas vieron placas distintas, verá cada una. FLITO nunca inventa un dato: si no lo leyó, el campo va vacío. Abrir el archivo original muestra el archivo completo en otra pestaña. Si el documento llegó por correo, la cabecera trae un bloque Correo con el remitente y el asunto del mensaje. En la cabecera, Ver soportes muestra todos los documentos que ese trámite ya tiene (SOAT, impuesto, derecho, logística y comprobantes), si su usuario puede verlos. Detalle de un pendiente: a la izquierda el documento demo; a la derecha el trámite con su placa y el botón Releer, qué es el documento, el concepto y los botones Descartar, Saltar y Aplicar y seguir Si algo se leyó mal, o no se leyó, use Releer en cualquier pendiente (en la fila, en su menú ⋮ o en el detalle): FLITO vuelve a leer el documento. Si nada cambia o el lector no está disponible, se lo dice. Las filas que dicen Se reintenta solo … días más y no dejan escribir esperan a que el trámite se apruebe: no tiene que hacer nada. Si la placa leída no existe en FLITO, la fila también se reintenta sola, pero usted puede corregir la placa. El camino de un comprobante, de un vistazo: Diagrama: se cargan los comprobantes y FLITO lee cada documento; si cruza con un único trámite queda aplicado automático; si no, queda pendiente y se asocia para aplicarlo como pago o adjuntarlo como documentación, o se descarta con motivo"
      },
      {
        "ancla": "asociar-y-aplicar",
        "titulo": "Asociar y aplicar",
        "texto": "En la fila, para aplicar como pago: Escriba la placa o el ID FLIT si faltan o están mal. Si FLITO encuentra una placa parecida, la propone (¿Es …?): compárela con el documento y púlsela para confirmarla; nunca la aplica sola. Si la placa tiene varios trámites, elija el suyo en la lista. Revise el Concepto y pulse Aplicar. El botón aparece cuando el trámite admite ese concepto. Si falta el valor o el tipo de servicio, FLITO abre el detalle en ese dato. Si FLITO le pide un motivo, escríbalo ahí mismo (mínimo 5 caracteres) y pulse Aplicar otra vez. Si la fila dice FLITO no tiene el impuesto de este trámite, ese pago todavía no se puede aplicar: registre primero el impuesto en el detalle del trámite, con Registrar impuesto manualmente. Si el documento no es un pago, ábralo y adjúntelo como documentación. FLITO solo pide el motivo cuando usted contradice algo leído con seguridad: Usa una placa distinta de la que vieron dos lecturas iguales. Cambia un concepto o un dato que se leyó con seguridad. Aplica como pago un documento que no parece un pago. Aplica como pago un impuesto en el que no se vio el sello de pago. El motivo queda en la auditoría del comprobante. No escriba datos personales. Para resolver varios seguidos, pulse Revisar uno tras otro. El detalle le dice cuántos quedan y, al aplicar, adjuntar o descartar uno, abre el siguiente. Saltar lo deja pendiente y lo descuenta de ese número; si los salta todos, la próxima vez se empieza de nuevo. Con el teclado: Enter aplica, Alt + S salta y Alt + R relee. Lo que escribió en una fila se conserva mientras no salga de la pantalla. En el detalle puede cambiar todo lo leído: Elija el Trámite. FLITO sugiere los trámites que coinciden con lo leído (Sugerido · por placa, por VIN o por ID FLIT); con un solo sugerido ya viene puesto. Una placa parecida hay que elegirla. Si el suyo no está, escriba al menos 3 caracteres del ID FLIT, la placa o el VIN y elija uno de los resultados. La ✕ Quitar trámite vacía el campo. Diga qué es el documento: Comprobante de pago o Documentación del trámite. Si FLITO lo leyó con confianza, ya viene marcado; si no, márquelo usted. En Revisar uno tras otro, un impuesto sin sello de pago viene marcado como Comprobante de pago y FLITO le pide el motivo: si no es un pago, cámbielo a Documentación del trámite. Si FLITO no tiene el impuesto de ese trámite, queda como se leyó. Elija el Concepto. Junto a cada opción verá si ese trámite lo admite o por qué no (ya pagado, liquidado, no gestionado, sin registro, ya documentado, estado no permitido). Sin registro quiere decir que FLITO no tiene el impuesto de ese trámite: regístrelo en el detalle del trámite o adjunte el documento como documentación. En un pago de Servicios adicionales, elija además el Tipo de servicio del catálogo activo: al aplicar, ese servicio queda asignado al trámite con el valor del comprobante. Si el tipo ya estaba asignado a mano, la lista lo marca Ya asignado · se actualizará el valor y el comprobante corrige ese valor. Si ya lo pagó otro comprobante, lo marca Ya tiene un comprobante aplicado y no se puede elegir: un tipo lleva un solo comprobante por trámite. Sin tipo, Aplicar no se habilita. Revise los datos leídos y corrija lo que haga falta. En un pago, el valor (soporte, SOAT o impuesto) es obligatorio: el punto separa los miles (236.700); en documentación no se pide. Si aparece la pregunta del motivo, respóndala: es por las mismas razones de arriba. Si lo adjunta como documentación, también se le pregunta cuando usa una placa distinta o cambia un concepto o un dato leído con seguridad. Pulse Aplicar (pago) o Adjuntar (documentación). Si falta algo, FLITO se lo marca y no envía nada. Al terminar, la cola se actualiza y verá el mensaje Comprobante aplicado a … o Documentación adjuntada a …. Si es un pago de SOAT, impuesto o soporte, el mensaje empieza con el valor guardado, por ejemplo Se guardó 236.700. El número es 236700. Si el trámite no admite ese pago (por ejemplo, ya está pagado), FLITO se lo dice y le ofrece Adjuntar como documentación: el documento queda en el trámite sin contar como pago. Si ya había otro comprobante con ese valor, Reemplazar le pide un motivo, descarta el anterior y aplica este. Para sacar un documento de la cola, pulse Descartar (también está en el menú ⋮ de la fila), elija un motivo o escríbalo (mínimo 5 caracteres) y confirme. El archivo deja de contar como duplicado: se podrá volver a cargar."
      },
      {
        "ancla": "aplicar-descartar-o-cambiar-concepto-en-masa",
        "titulo": "Aplicar, descartar o cambiar concepto en masa",
        "texto": "Para varios comprobantes a la vez, use las casillas de la cola. Solo se trabaja una clase a la vez (pendientes, o aplicados) y hasta 100 por operación. Marque la casilla de cada fila, o la de la cabecera Seleccionar los pendientes/aplicados de esta página. Para tomar todo lo filtrado, pulse Seleccionar todos los pendientes del filtro (hasta 100). Aplicar y descartar solo admiten pendientes: los ya aplicados o descartados no se tocan en masa, para no perder sus costos. Aplicar N: abre una confirmación con un selector opcional Aplicar todos como… (por defecto, El concepto de cada comprobante). Confirme para aplicar. FLITO omite, con su razón, los impuestos sin sello de pago y los que tienen una placa que contradice a su trámite: resuélvalos uno a uno con su motivo. Los que se leyeron como «no es un pago» se adjuntan como documentación. Descartar N…: pide un motivo obligatorio de 5 a 500 caracteres. No escriba datos personales. Cambiar concepto… (sobre aplicados): solo cambia los del mes en curso. Pulse Ver qué cambiará; FLITO le muestra el resultado esperado y a qué bolsa descontará. Confirme con el monto a la vista. Los pagos de Servicios adicionales se cambian uno a uno desde el detalle, no en masa. Si el nuevo concepto es un derecho y el módulo de derechos lo rechaza, el comprobante queda pendiente y FLITO le avisa que lo vuelva a aplicar. Al terminar verá el resultado con un resumen (aplicados, descartados, omitidos y fallidos) y el motivo de cada fila. Los omitidos y fallidos quedan marcados en la cola para que los reintente."
      },
      {
        "ancla": "corregir-un-comprobante-aplicado",
        "titulo": "Corregir un comprobante aplicado",
        "texto": "Si un comprobante quedó aplicado al trámite o con el concepto equivocado, ábralo con Ver: Desaplicar: elija si vuelve a la cola (para asociarlo otra vez) o se descarta, escriba el    motivo (mínimo 5 caracteres) y confirme. Se deshace lo que el comprobante registró en el trámite. Reemplazar: elija el comprobante pendiente que va en su lugar y escriba el motivo. El    original queda descartado y el nuevo se aplica al mismo trámite y concepto. Si no hay    pendientes, cargue primero el comprobante correcto. No siempre se puede corregir aquí: si el descuento cae en un periodo cerrado de la bolsa, si el pago se corrige en su propio módulo, si el trámite ya está liquidado o si es un pago de servicios adicionales que se corrige en Servicios adicionales, FLITO se lo explica y no cambia nada."
      },
      {
        "ancla": "estados",
        "titulo": "Estados",
        "texto": "Cargando: la tabla muestra su esqueleto; en el modal, Procesando… y enviando X de N archivos. Error: No se pudo cargar la cola de comprobantes con Reintentar. En la carga, si el servidor   no admite el peso o no termina a tiempo, FLITO se lo dice con el siguiente paso y conserva lo que sí   se procesó. Vacío: No hay comprobantes por asociar. Con filtros, **Ningún comprobante coincide con los   filtros y Limpiar filtros**. Lleno: una fila por documento, agrupadas por carga. En Pendientes, qué falta y los campos para   completarlo; si su usuario no puede aplicar, las filas son de solo lectura. En las otras pestañas, el estado   (Pendiente de asociar, Rechazado como pago, Aplicado automático, Aplicado manual,   Adjuntado o Descartado) y Ver. El menú ⋮ de cada pendiente tiene Ver detalle,   Releer y Descartar. En los diálogos de masa: cargando mientras calcula o envía, error con Reintentar, vacío si no hay filas elegibles y lleno con el resumen y el motivo por fila. En el panel: Buscando… mientras busca trámites; Ningún trámite coincide con «…» si no hay   resultados; No se pudo buscar. Vuelve a intentarlo. si falla la búsqueda; Aplicando… o   Adjuntando… mientras envía."
      },
      {
        "ancla": "que-no-hace",
        "titulo": "Qué no hace",
        "texto": "No mueve de concepto los comprobantes de meses anteriores, ni reclasifica servicios adicionales en masa. No reparte un pago entre varios trámites: cada comprobante va a un solo trámite. No acepta diferencias de valor frente a la tarifa: eso se hace desde el reporte de costos. No abre archivos ZIP: suba los PDF o las imágenes sueltos. No carga SOAT del canal Cliente: esas solicitudes no tienen trámite y siguen su propio camino. No reemplaza la carga masiva de SOAT ni la de Impuestos: siguen en sus pantallas. Un   archivo que ya entró por ahí sale aquí como Duplicado. No muestra ni guarda datos de personas del documento: FLITO no los lee."
      }
    ]
  },
  {
    "clave": "flito_comprobantes_outlook",
    "permiso": "flito_comprobantes_outlook",
    "etiqueta": "Desde Outlook",
    "resumen": "Conecte su Outlook para que los PDF de sus correos entren solos a la cola de comprobantes; puede limitarlos a ciertos remitentes.",
    "version": "1.4",
    "fecha": "2026-12-21",
    "palabrasClave": [
      "outlook",
      "correo",
      "comprobantes desde outlook",
      "conectar buzón",
      "remitentes",
      "configuración global",
      "ID de aplicación",
      "historial",
      "correos procesados",
      "rechazado",
      "PDF cifrado"
    ],
    "consultas": [
      "cómo conecto mi Outlook a comprobantes",
      "por qué no entran PDF por correo",
      "cómo autorizo remitentes",
      "qué pasa si no pongo remitentes",
      "por qué un correo dice sin dato",
      "por qué no puedo pulsar Conectar Outlook",
      "dónde configuro la aplicación de Outlook",
      "dónde veo los correos que ya se procesaron",
      "por qué un correo dice rechazado",
      "qué hago con un PDF cifrado o dañado"
    ],
    "secciones": [
      {
        "ancla": "que-es",
        "titulo": "Qué es",
        "texto": "Pantalla para conectar su buzón de Outlook a FLITO. FLITO lee solo la bandeja de entrada, toma los PDF de los correos (de todos los remitentes, o solo de los que usted autorice si arma la lista) y los entrega a la misma cola de Comprobantes. No mueve ni borra correos en Outlook. El día a día no pasa por aquí: una vez conectado y configurado, los documentos llegan solos."
      },
      {
        "ancla": "para-quien",
        "titulo": "Para quién",
        "texto": "Financiera y Administrador, si su usuario tiene acceso a Desde Outlook. Quien no tenga el permiso no verá la entrada en el menú."
      },
      {
        "ancla": "como-se-entra",
        "titulo": "Cómo se entra",
        "texto": "En la barra de navegación, pulse Financiera y el ítem Desde Outlook. También desde la cola de Comprobantes, con el botón Desde Outlook (junto a Cargar comprobantes). En tableta o teléfono use el menú lateral. Con Ctrl + K (Command + K en Mac) puede escribir «outlook» o «correo»."
      },
      {
        "ancla": "pasos",
        "titulo": "Pasos",
        "texto": ""
      },
      {
        "ancla": "conectar-el-buzon-primera-vez",
        "titulo": "Conectar el buzón (primera vez)",
        "texto": "Abra Desde Outlook. Si aún no hay buzón, verá el mensaje de que no hay conexión y el botón Conectar Outlook. Pulse Conectar Outlook. FLITO lo lleva a Microsoft para iniciar sesión y aceptar que FLITO lea su correo (solo lectura). Al volver, el estado debe quedar Activa y verá su dirección de correo. Configure remitentes y frecuencia (pasos siguientes). Debe usar la cuenta de Microsoft del buzón desde el que le llegan los comprobantes. FLITO no usa un buzón compartido de la empresa en esta versión."
      },
      {
        "ancla": "remitentes-y-frecuencia",
        "titulo": "Remitentes y frecuencia",
        "texto": "Pulse Editar configuración (si está en modo lectura). En Cada cuántos minutos consultar, indique un número mayor o igual a 5. Por defecto suele ser 15. En Remitentes permitidos, agregue un correo completo (por ejemplo ops@aseguradora.ejemplo) o un dominio con @ al inicio (por ejemplo @aseguradora.ejemplo). Pulse Agregar. Quite un remitente con la × del chip. Pulse Guardar. Si cambia de idea, Cancelar cambios. Si deja la lista vacía, FLITO toma los PDF de cualquier remitente: en modo lectura verá Todos (sin filtro) y un aviso naranja. Con al menos un correo o dominio en la lista, solo entran los PDF de esos remitentes. Sin lista de remitentes, cualquier persona que le escriba (incluso alguien que se haga pasar por otro remitente) puede hacer entrar un PDF a la cola de comprobantes. Le recomendamos limitar la lista a los correos o dominios de los que de verdad recibe comprobantes. Solo se procesan adjuntos PDF. Un correo sin PDF, o solo con imagen, no crea fila en la cola. Al conectar, FLITO puede mirar hasta los últimos 7 días; después solo lo nuevo."
      },
      {
        "ancla": "configuracion-global-de-la-ingesta-solo-administracion",
        "titulo": "Configuración global de la ingesta (solo administración)",
        "texto": "Solo la ve quien tenga la función Configurar Outlook para toda la instalación. Vale para todas las personas de FLITO. En el bloque Configuración global de la ingesta, escriba el ID de aplicación (Client ID) y el ID de directorio (Tenant ID). Los encuentra en Microsoft Entra, en *Registros de aplicaciones*, en la página «Información general» de la aplicación de FLITO. Use el interruptor Ingesta automática para encender o apagar la lectura de correo de todos. Está bloqueado hasta que haya un ID de aplicación y un tenant válidos. Pulse Guardar. El cambio aplica en el siguiente ciclo (cerca de 1 minuto), sin reiniciar nada. Si cambia el ID de aplicación o el tenant y ya hay conexiones autorizadas, FLITO le pide confirmar: esas conexiones quedan en pausa y cada persona debe volver a conectar su buzón. Mientras falte esta configuración, o el ambiente no tenga completa la del servidor, Conectar Outlook queda deshabilitado y la pantalla lo explica en un aviso."
      },
      {
        "ancla": "ver-lo-que-entro-por-correo",
        "titulo": "Ver lo que entró por correo",
        "texto": "En Desde Outlook, el bloque Correos procesados lista fecha (día y hora), remitente, asunto, cantidad de PDF y resultado. Va por páginas (no es un listado interminable).    Si el remitente o el asunto dicen Sin dato, ese correo se procesó antes de que FLITO empezara a guardar esos datos (antes del 21 de diciembre de 2026). El PDF sí entró a la cola.    El Resultado dice Cargado si todos los PDF del correo entraron a la cola, Rechazado si ninguno entró y Parcial si entraron unos y otros no. En Rechazado y Parcial, debajo del chip se lee el motivo (por ejemplo «El archivo está dañado o cifrado» o «Pesa más de 15 MB»). Para trabajar los documentos, vaya a Comprobantes (Financiera) o use Ver cola de comprobantes. Filtre por origen Correo si quiere ver solo lo llegado por Outlook. Esos documentos llevan el chip Correo. Asocie o aplique igual que un comprobante cargado a mano."
      },
      {
        "ancla": "si-un-correo-sale-rechazado-o-parcial",
        "titulo": "Si un correo sale Rechazado o Parcial",
        "texto": "Lea el motivo debajo del chip. Los PDF rechazados no entran a la cola de comprobantes. Abra el correo en Outlook y revise el PDF: que abra, que no pida contraseña y que no supere el tamaño o las páginas que dice el motivo. Si es un SOAT u otro comprobante cifrado o con restricciones, pida al remitente una copia sin contraseña ni restricciones, o consiga el documento por otra vía y súbalo con Cargar comprobantes. Si el PDF es muy pesado o muy largo, pártalo o redúzcalo y cárguelo a mano."
      },
      {
        "ancla": "si-la-conexion-se-pausa",
        "titulo": "Si la conexión se pausa",
        "texto": "Si Microsoft deja de autorizar a FLITO, verá el aviso Outlook dejó de autorizar a FLITO y el estado Pausada. Pulse Reconectar Outlook y complete de nuevo el consentimiento en Microsoft. Mientras esté pausada no entran PDF nuevos por correo. Puede seguir editando remitentes y frecuencia."
      },
      {
        "ancla": "desconectar",
        "titulo": "Desconectar",
        "texto": "Pulse Desconectar. Confirme en el diálogo Desconectar Outlook. FLITO deja de leer su bandeja y borra la autorización. Los comprobantes que ya están en la cola no se eliminan. Los correos en Outlook no se tocan."
      },
      {
        "ancla": "estados",
        "titulo": "Estados",
        "texto": "Estado · Qué ve · Qué puede hacer En la cola de Comprobantes, si su Outlook está pausado, puede ver un aviso compacto con Reconectar."
      },
      {
        "ancla": "que-no-hace",
        "titulo": "Qué no hace",
        "texto": "No mueve, archiva ni borra correos en Outlook. No lee el cuerpo del mensaje ni enlaces: solo adjuntos PDF (de los remitentes de la lista, o de cualquiera si la lista está vacía). No acepta JPG/PNG por esta vía (la carga manual en Comprobantes sí admite imágenes). No conecta un buzón compartido de la organización: cada usuario conecta el suyo. No sustituye la carga manual: sigue pudiendo usar Cargar comprobantes. No envía correos (el envío de soportes es otra pantalla). No abre PDF cifrados ni con contraseña: un PDF rechazado no entra a la cola; cárguelo usted por otra vía."
      }
    ]
  },
  {
    "clave": "flito_conciliacion",
    "permiso": "flito_conciliacion",
    "etiqueta": "Conciliación",
    "resumen": "Cruce del recaudo SOAT contra lo emitido.",
    "version": "1.7",
    "fecha": "2026-11-25",
    "palabrasClave": [
      "conciliación",
      "recaudo",
      "SOAT emitido",
      "cruce"
    ],
    "consultas": [
      "cómo concilio el recaudo SOAT",
      "por qué no cuadra la conciliación"
    ],
    "secciones": [
      {
        "ancla": "que-es",
        "titulo": "Qué es",
        "texto": "Bandeja de las boletas que Financiera pagó en el portal SOAT, cruzadas contra los SOAT pagados en FLITO. Cargar una boleta no mueve dinero: el descuento de las bolsas ocurre al conciliar, y solo si todo cuadra. Usted carga el Excel, revisa el cuadre y confirma. No es Facturar ni emisión electrónica."
      },
      {
        "ancla": "para-quien",
        "titulo": "Para quién",
        "texto": "Financiera y Administrador. Quien entra puede cargar y conciliar: no hay modo de solo lectura. El Auditor no entra a esta bandeja (su lectura del comprobante va por la cola SOAT)."
      },
      {
        "ancla": "como-se-entra",
        "titulo": "Cómo se entra",
        "texto": "En la barra de navegación al pie de la pantalla, pulse Financiera y, en el panel que se abre, el ítem Conciliación. El detalle de una boleta abre en su propia página (con Abrir), no en una ventana encima, para que el reporte de costos pueda enlazarla. En tableta o teléfono no hay barra al pie: pulse el botón de menú de la barra superior y abra la opción en el menú lateral. También puede pulsar Ctrl + K (Command + K en Mac) y escribir «conciliación»."
      },
      {
        "ancla": "pasos",
        "titulo": "Pasos",
        "texto": "Pulse + Cargar boleta. En Cargar boleta del portal elija Cliente, Fecha del pago en el portal (la del pago, no la de hoy) y el Excel de la boleta (.xlsx), tal como lo descarga del portal. Pulse Cargar y cruzar. Cargar no pide confirmación: todavía no sale dinero. Un cliente inactivo aparece con (Inactivo) y no se puede elegir para una boleta nueva; el filtro Cliente de la bandeja sí lo ofrece, para consultar sus boletas. Ventana Cargar boleta del portal con Cliente, Fecha del pago en el portal, el Excel de la boleta y los botones Cancelar y Cargar y cruzar Filtre por Cliente, estado de la boleta (Todas, Por conciliar, Conciliadas, Descartadas) y Pagadas entre. Limpiar filtros restaura la bandeja. Los KPI dicen cuántas hay Por conciliar, cuántas Conciliadas y cuántas Líneas sin resolver; este último ofrece Revisar. Bandeja de Conciliación con los filtros, los tres KPI y tres boletas: una con una línea que no cuadra, otra con todas cuadradas y una conciliada En una fila, Abrir. El detalle dice cuántas líneas cuadran y, en la columna Resultado, qué pasó con cada una y qué hacer. Si hay líneas sin cuadrar, corrija y pulse Volver a cruzar (no mueve un peso). Descartar pide Sí, descartar: se pierde el cruce y el archivo se puede volver a cargar. Detalle de una boleta por conciliar: Conciliar boleta apagado porque 1 de 2 líneas no cuadra, y la línea con Valor distinto explicando la diferencia Cuando todas las líneas cuadran, pulse Conciliar boleta y, en el diálogo, Sí, conciliar. No se puede deshacer: el valor sale de la bolsa del cliente y de la de tránsito. Diálogo Conciliar con el número de SOAT, el cliente y el valor, el aviso No se puede deshacer y los botones Cancelar y Sí, conciliar Tras conciliar, adjunte el Comprobante del pago PSE (PDF, JPG o PNG, máximo 15 MB). Reemplazar sustituye el archivo. ‹ Volver a Conciliación regresa a la bandeja. Boleta conciliada: las líneas cuadradas y el bloque Comprobante del pago PSE para adjuntar el archivo El ciclo de una boleta, de un vistazo: Diagrama: se carga la boleta sin mover dinero y FLITO cruza cada línea; si alguna no cuadra se corrige y se vuelve a cruzar, o se descarta; si todas cuadran se concilia, se descuenta de las bolsas sin poder deshacerlo y se adjunta el comprobante del pago PSE"
      },
      {
        "ancla": "estados",
        "titulo": "Estados",
        "texto": "Cargando: esqueleto de la bandeja (o del detalle). Error: No se pudo cargar la lista de boletas. / No se pudo cargar la boleta. con Reintentar. Un 404: Esa boleta no existe o se descartó. Vacío: Todavía no hay boletas cargadas. Con filtros: Ninguna boleta con los filtros puestos. Lleno: KPI Por conciliar, Conciliadas y Líneas sin resolver, tabla Boletas de conciliación. En el detalle: cuadre, bloque de conciliar y comprobante."
      },
      {
        "ancla": "que-no-hace",
        "titulo": "Qué no hace",
        "texto": "No recarga ni cierra bolsas: eso es Bolsas. Conciliar sí descuenta de ellas. No Factura la liquidación ni hace emisión electrónica. No hay conciliación parcial: basta una línea que no cuadre para bloquear Conciliar boleta. El Auditor no opera esta bandeja. No busque aquí la cola SOAT."
      }
    ]
  },
  {
    "clave": "siigo_parametrizacion",
    "permiso": "siigo_parametrizacion",
    "etiqueta": "Facturación electrónica · Parametrización",
    "resumen": "Catálogos, mapeo de conceptos y emisión.",
    "version": "1.6",
    "fecha": "2026-11-25",
    "palabrasClave": [
      "facturación electrónica",
      "Siigo",
      "parametrización",
      "mapeo de conceptos"
    ],
    "consultas": [
      "cómo mapeo un concepto en Siigo",
      "cómo configuro la emisión de facturas"
    ],
    "secciones": [
      {
        "ancla": "que-es",
        "titulo": "Qué es",
        "texto": "Parametrización de la emisión electrónica con Siigo: a qué producto corresponde cada concepto de la liquidación, y revisión de terceros. Encabeza la pregunta de si se puede emitir en producción. Usted no Factura trámites aquí (eso congela la liquidación en Reporte de costos)."
      },
      {
        "ancla": "para-quien",
        "titulo": "Para quién",
        "texto": "Financiera (consulta el mapeo; sincroniza terceros). Administrador (edita el mapeo, confirma ciudades, recalcula duplicados). Auditor (solo lectura: ve mapeo, terceros y compuerta; no edita ni sincroniza)."
      },
      {
        "ancla": "como-se-entra",
        "titulo": "Cómo se entra",
        "texto": "En la barra de navegación al pie de la pantalla, pulse Financiera y, en el panel que se abre, el ítem Facturación electrónica · Parametrización. Las pestañas Mapeo de conceptos y Terceros son secciones de la misma pantalla. En tableta o teléfono no hay barra al pie: pulse el botón de menú de la barra superior y abra la opción en el menú lateral. También puede pulsar Ctrl + K (Command + K en Mac) y escribir «parametrización»."
      },
      {
        "ancla": "pasos",
        "titulo": "Pasos",
        "texto": "Elija Ambiente (Pruebas o Producción). Lea la compuerta: La emisión en producción está bloqueada (con motivos) o La parametrización está completa: la emisión en producción está habilitada. Si ve Modo simulado, nada llega a Siigo ni a la DIAN. Cabecera con el selector Ambiente en Pruebas y el aviso La emisión en producción está bloqueada con su motivo En Mapeo de conceptos, tabla Conceptos facturables: cada concepto con su producto en Siigo, unidad, si es ingreso para terceros y su estado (Sin mapear, Mapeado, Mapeado y confirmado). Arriba a la derecha, cuántos están confirmados. El Administrador pulsa Editar en cualquier fila o Crear producto en una Sin mapear. Financiera ve la tabla; no tiene esos botones. Tabla Conceptos facturables con conceptos mapeados y confirmados, y GMF sin mapear con los botones Crear producto y Editar En Editar, elija el Producto en Siigo de la lista (o Escribir el código a mano), la Unidad de medida y si Es un ingreso recibido para terceros, y pulse Guardar. Si el cambio toca un campo que contabilidad ya firmó, la pantalla avisa antes de guardar que la confirmación se perderá. Ventana Editar Logística con el producto elegido, la unidad de medida y los botones Cancelar y Guardar Pase a Terceros. ¿A cuántos se les puede facturar? dice cuántos clientes pueden recibir factura electrónica. Use Ver los N que no pueden todavía o Ver los N que se pueden sincronizar; Por dónde empezar agrupa los pendientes por lo que les falta. Pestaña Terceros: tres clientes activos, dos pueden recibir factura y los botones para ver los pendientes y los sincronizables Corrija primero: en Clientes que todavía no, Completar ficha; en Equivalencias de ciudad, Confirmar cada municipio (solo Administrador). Después, en Sincronizar terceros con Siigo, marque los clientes de Clientes listos para facturar y pulse Sincronizar N en el ambiente que indica (Administrador y Financiera). Sincronizar antes de corregir produce fallidos evitables. Bloque Sincronizar terceros con Siigo con un cliente marcado y el botón Sincronizar 1 en pruebas El Auditor lee Sincronizar escribe en Siigo: lo hacen administración y financiera y no ve la acción. El camino hasta poder emitir en producción, de un vistazo: Diagrama: mapear conceptos, corregir fichas, confirmar ciudades y sincronizar terceros; si la compuerta tiene motivos, la emisión en producción sigue bloqueada y se corrige el motivo; si no, queda habilitada"
      },
      {
        "ancla": "estados",
        "titulo": "Estados",
        "texto": "Cargando: Cargando la parametrización… Error: aviso y Reintentar. Un fallo de la compuerta (No se pudo consultar el estado de la emisión) no tumba el mapeo. Vacío: Todavía no hay conceptos en este ambiente. Lleno: tabla de conceptos o bloques de terceros (resumen, no facturables, ciudades, sincronización). El modo simulado se señaliza de forma permanente."
      },
      {
        "ancla": "que-no-hace",
        "titulo": "Qué no hace",
        "texto": "No Factura ni Liquida trámites, ni reintenta facturas detenidas: eso es Reporte de costos y Facturación electrónica · Operación. No guarda las credenciales de la integración con Siigo: eso se hace en la sección Administración, y solo lo ve el Administrador. No edita el tratamiento tributario: lo aplica Siigo desde el producto. Comprobante, vendedor, forma de pago y centro de costo se eligen en cada envío, no aquí."
      }
    ]
  },
  {
    "clave": "siigo_operacion",
    "permiso": "siigo_operacion",
    "etiqueta": "Facturación electrónica · Operación",
    "resumen": "Bandeja de facturas y acciones del día a día.",
    "version": "1.7",
    "fecha": "2026-11-25",
    "palabrasClave": [
      "facturación electrónica",
      "Siigo",
      "bandeja de facturas",
      "facturas"
    ],
    "consultas": [
      "cómo emito una factura",
      "por qué falló una factura en Siigo"
    ],
    "secciones": [
      {
        "ancla": "que-es",
        "titulo": "Qué es",
        "texto": "Bandeja de lo que quedó detenido en el camino a la DIAN, con qué hacer en cada caso. Aquí usted reintenta, da por perdido o registra una corrección. No hay columnas de costos ni el listado completo de trámites: para buscar una factura concreta vaya al Reporte de costos. No es Facturar en sentido FLITO (congelar la liquidación): la emisión electrónica se dispara desde el reporte; esta pantalla arregla lo que no salió."
      },
      {
        "ancla": "para-quien",
        "titulo": "Para quién",
        "texto": "Financiera y Administrador (reintentan, reenvían correo, dan por perdido, corrigen). Auditor (consulta: Tu rol es de consulta: ves todo y no hay acciones disponibles. Sin casillas ni botones de acción)."
      },
      {
        "ancla": "como-se-entra",
        "titulo": "Cómo se entra",
        "texto": "En la barra de navegación al pie de la pantalla, pulse Financiera y, en el panel que se abre, el ítem Facturación electrónica · Operación. En la cabecera: ¿Buscas una factura concreta? Ve al reporte de costos. En tableta o teléfono no hay barra al pie: pulse el botón de menú de la barra superior y abra la opción en el menú lateral. También puede pulsar Ctrl + K (Command + K en Mac) y escribir «facturación»."
      },
      {
        "ancla": "pasos",
        "titulo": "Pasos",
        "texto": "Si aparece La integración con Siigo está frenada, no se puede reintentar ni reenviar correo. El Administrador pulsa Reactivar la integración con Siigo (afecta a toda la facturación). No lo confunda con Volver a intentarlo de un caso dado por perdido. Lea el resumen (Detenido en total y uno por fuente) y, debajo, quién lo resuelve. Filtre por fuente (Todas, No se pudo emitir, Rechazada por la DIAN, No le llegó al cliente), antigüedad (Toda, Más de 2 días, Más de 5 días) y Qué se muestra (Solo lo pendiente / Con los dados por perdidos). En Motivo elija un motivo concreto o Todos los motivos; cada opción trae entre paréntesis cuántos casos le corresponden, y se agrupa por el código del error, no por la frase. En Cliente, Todos los clientes o uno de los que tienen casos en esta página. Limpiar los filtros. Resumen de casos detenidos por fuente, filtros de fuente, antigüedad, qué se muestra, motivo y cliente, y el inicio de la tabla Casos detenidos En Casos detenidos, pulse Ver. Verá qué pasó y qué hacer, el responsable y la línea de tiempo del trámite. Según la fuente: Reintentar la emisión o Reenviar el correo; Dar por perdido; Registrar una corrección (un rechazo de la DIAN no se reintenta: emitiría un segundo documento); Copiar enlace. Detalle de un caso que no se pudo emitir: qué pasó y qué hacer, los botones Reintentar la emisión, Dar por perdido, Registrar una corrección y Copiar enlace, y la línea de tiempo Para varios casos: marque sus casillas y pulse Reintentar N casos. Quitar la selección limpia las casillas. Un rechazo de la DIAN no tiene casilla: dice No se arregla reintentando. Dos casos marcados, el contador 2 seleccionados y los botones Quitar la selección y Reintentar 2 casos; el caso rechazado por la DIAN no se puede marcar Un caso dado por perdido se devuelve a la cola con Volver a intentarlo, no con «reactivar». El camino de un caso detenido, de un vistazo: Diagrama: un caso detenido se reintenta, se corrige o se da por perdido; un caso dado por perdido vuelve a la cola con Volver a intentarlo"
      },
      {
        "ancla": "estados",
        "titulo": "Estados",
        "texto": "Cargando: Buscando lo que quedó detenido… Error: No se pudo cargar la bandeja y Reintentar la búsqueda. El error va antes que el vacío. Error solo del filtro: No se pudo cargar el catálogo de motivos. El selector Motivo queda inhabilitado y ofrece Volver a cargar los motivos; la tabla y los demás filtros siguen funcionando. Vacío: No hay nada detenido. Buen día. (sin filtros). Con filtro: Ningún caso coincide con este filtro. y Quitar los filtros. Lleno: resumen, filtros y tabla Casos detenidos (caso, cliente, fuente y estado, qué pasó y qué hacer, tiempo detenido, Ver)."
      },
      {
        "ancla": "que-no-hace",
        "titulo": "Qué no hace",
        "texto": "No Liquida ni Factura (congelar liquidación): eso es Reporte de costos. No parametriza productos ni terceros: Facturación electrónica · Parametrización. No lista todos los trámites ni totales de costos. Un vacío con filtros no celebra: puede haber casos fuera del filtro. El Auditor observa; no opera. Levantar el freno lo hace un Administrador."
      }
    ]
  },
  {
    "clave": "privacy_log_pii",
    "permiso": "privacy",
    "etiqueta": "Log accesos PII",
    "resumen": "Quién consultó datos personales, cuándo, qué campos y desde qué equipo. Solo se consulta.",
    "version": "1.2",
    "fecha": "2026-11-17",
    "palabrasClave": [
      "log de accesos PII",
      "accesos a datos personales",
      "auditoría de datos personales",
      "quién consultó",
      "Ley 1581",
      "habeas data"
    ],
    "consultas": [
      "quién consultó los datos personales de un conductor",
      "cómo reviso los accesos a datos personales",
      "dónde está el log de accesos PII"
    ],
    "secciones": [
      {
        "ancla": "que-es",
        "titulo": "Qué es",
        "texto": "El registro de cada consulta a datos personales dentro de FLITO: quién la hizo, cuándo, sobre qué registro, qué campos vio y desde qué dirección de red. Es la prueba que pide la Ley 1581 (artículo 17) cuando un titular o la autoridad preguntan quién miró sus datos. Nadie lo puede editar ni borrar: solo se consulta."
      },
      {
        "ancla": "para-quien",
        "titulo": "Para quién",
        "texto": "Quien tenga el ítem Privacidad y datos: este capítulo y el de Privacidad y datos van juntos. Leer el registro pide además la acción de ver el log de accesos a datos personales. De partida, el Administrador y Cumplimiento; se reparte desde Roles y permisos."
      },
      {
        "ancla": "como-se-entra",
        "titulo": "Cómo se entra",
        "texto": "Menú Administración, ítem Log accesos PII. La pantalla se titula Auditoría accesos a datos personales."
      },
      {
        "ancla": "pasos",
        "titulo": "Pasos",
        "texto": "Entre a Log accesos PII. Arriba verá dos resúmenes de los últimos 30 días: Top usuarios (últimos 30 días), con cuántos accesos hizo cada usuario (por su número y su rol), y Top recursos accedidos, con qué tipo de registro se consultó y de qué forma. Resumen del log con los usuarios y los recursos con más accesos, sobre datos demo Para acotar, use la fila de filtros: el número de usuario, el tipo de registro (por ejemplo, conductor o propietario), la acción (read es leer, decrypt es ver un dato cifrado, export es exportar y search es buscar) y el rango de fechas. Cada cambio de filtro vuelve a la primera página. Log filtrado por la acción de leer: dos accesos demo con fecha, usuario, registro, campos y dirección de ejemplo Lea la tabla: Fecha UTC (hora universal, cinco horas por delante de la de Colombia), User, Recurso, Acción, Campos e IP. Debajo, Total dice cuántos accesos cumplen los filtros; la tabla muestra 100 por página y se recorre con ← Anterior y Siguiente →. Si el registro no se puede leer, la pantalla lo dice y no muestra ningún total. Eso no significa que nadie haya accedido: pulse Reintentar antes de sacar una conclusión."
      },
      {
        "ancla": "estados",
        "titulo": "Estados",
        "texto": "Cargando: la tabla dice «Cargando...». Error: «No se pudo cargar el log de accesos: …» con Reintentar. No se pinta el total ni la paginación, para no afirmar un cero que no se pudo comprobar. Vacío: «Sin accesos para los filtros». Si en los últimos 30 días no hubo accesos, los resúmenes dicen «Sin accesos». Lleno: los dos resúmenes, la tabla y el pie «Total: N · página X de Y»."
      },
      {
        "ancla": "que-no-hace",
        "titulo": "Qué no hace",
        "texto": "No muestra el nombre de quien consultó: lo identifica por su número de usuario y su rol. No muestra el valor de los datos consultados, solo qué campos se vieron. No exporta el registro ni permite borrar o corregir una fila. Los resúmenes de arriba cubren siempre los últimos 30 días; no cambian con los filtros. No atiende solicitudes de los titulares: para eso está Privacidad y datos."
      }
    ]
  },
  {
    "clave": "users",
    "permiso": "users",
    "etiqueta": "Usuarios",
    "resumen": "Alta, edición, bloqueo y baja de las personas que entran a FLITO, con el historial de cambios.",
    "version": "1.13",
    "fecha": "2026-12-29",
    "palabrasClave": [
      "usuarios",
      "gestión de usuarios",
      "nuevo usuario",
      "contraseña",
      "dar de baja",
      "historial de cambios",
      "correo obligatorio",
      "MFA",
      "doble factor",
      "verificación en dos pasos",
      "authenticator",
      "resetear MFA",
      "acciones de la fila",
      "reactivar"
    ],
    "consultas": [
      "cómo creo un usuario",
      "puede un usuario ingresar con su correo",
      "cómo le cambio la contraseña a un usuario",
      "cómo desactivo o doy de baja a un usuario",
      "quién le cambió el rol a un usuario",
      "por qué no puedo darle a un usuario la función de eliminar clientes",
      "por qué no me deja guardar un usuario sin correo",
      "cómo le exijo el MFA a un usuario",
      "cómo reseteo el MFA de alguien que perdió el celular",
      "qué diferencia hay entre desactivar y resetear el MFA",
      "dónde quedaron los botones Contraseña y MFA de cada usuario",
      "qué diferencia hay entre desactivar y dar de baja"
    ],
    "secciones": [
      {
        "ancla": "que-es",
        "titulo": "Qué es",
        "texto": "La pantalla Gestión de usuarios: las personas que pueden entrar a FLITO, su rol, su ámbito (compañía, proveedor u organismos, según el enlace del rol) y su estado. Desde aquí se crean, se editan, se les cambia la contraseña, se gestiona su MFA, se desactivan, se dan de baja y se reactivan. La pestaña Historial registra cada cambio en usuarios, roles y permisos."
      },
      {
        "ancla": "para-quien",
        "titulo": "Para quién",
        "texto": "Quien tenga el ítem Usuarios. De partida, el Administrador gestiona todo; el Auditor entra a la misma pantalla y solo ve el Historial. Descargar Excel pide además la acción de exportar usuarios. Todo se reparte desde Roles y permisos."
      },
      {
        "ancla": "como-se-entra",
        "titulo": "Cómo se entra",
        "texto": "Menú Administración, ítem Usuarios. Arriba de la pantalla, las pestañas Usuarios y Roles y permisos llevan de una a otra; Roles y permisos solo aparece si usted puede abrir esa pantalla."
      },
      {
        "ancla": "pasos",
        "titulo": "Pasos",
        "texto": "Entre a Usuarios. En la pestaña Usuarios filtre por Rol y por Vista (En alta, Dados de baja o Todos); debajo, Usuarios por rol cuenta cuántos hay de cada rol y cuántos están activos e inactivos. Descargar Excel baja todas las coincidencias del filtro, como dice la nota sobre el botón. Lista de usuarios demo con filtros, conteo por rol y acciones por fila Para crear a alguien pulse Nuevo usuario y complete Username (login), Nombre completo, Email (obligatorio: no puede repetir el de otra persona; la persona puede ingresar a FLITO con su usuario o con este correo), Contraseña (mínimo 8 caracteres con minúscula, mayúscula, número y un carácter especial) y Rol base; según el enlace del rol se pide la compañía, el proveedor o los organismos. Una compañía inactiva aparece con (Inactivo) y no se puede elegir; si el usuario ya estaba atado a una que se desactivó, el campo la conserva con esa marca y el resto del formulario se guarda igual. El campo Proveedor ofrece los proveedores activos, sea cual sea su servicio; uno desactivado no sale en la lista. Si el usuario ya estaba atado a él, el campo lo conserva con (No disponible). Si su usuario no tiene la función Ver los proveedores SOAT, el campo lo dice y no deja elegir: pídala a un administrador. Debajo, Permisos de este usuario muestra lo que trae el rol y permite añadir o quitar excepciones. El rol Proveedor trae también Logística: la consola, las actas (incluido Generar actas), Mi ruta y registrar el viaje a cliente; solo la ve si su proveedor presta ese servicio. Para un mensajero de proveedor, quítele a ese usuario Operar actas asignadas a otro mensajero. Pulse Crear usuario. Formulario Nuevo usuario vacío con los campos y los permisos que trae el rol En la fila de una persona hay dos controles: Editar y el menú ⋮ (Acciones de y el nombre de la persona), que reúne Cambiar contraseña, Gestionar MFA, Desactivar (o Activar) y, separada, Dar de baja. Editar cambia sus datos, su rol, su ámbito y sus excepciones de permisos; Cambiar contraseña le asigna una nueva. Cuatro funciones son exclusivas del Administrador y no admiten excepción: Activar o desactivar clientes, Eliminar clientes, Activar o desactivar proveedores y Eliminar proveedores. En una persona con otro rol aparecen apagadas con la nota Exclusiva del Administrador: solo la tiene quien tiene ese rol.; en un Administrador, marcadas por el rol con Exclusiva del Administrador: la da su rol y no se puede quitar. Para que alguien las tenga, cámbiele el Rol base a Administrador. Si la persona no tiene correo, Editar lo avisa con «Este usuario no tiene correo. Es obligatorio para guardar.» y no guarda ningún cambio hasta que usted lo escriba. Gestionar MFA, en el menú ⋮, abre el cuadro MFA de y el nombre de la persona, con su MFA (verificación en dos pasos): el código de seis dígitos que pide su app de autenticación (por ejemplo, Google Authenticator o Microsoft Authenticator) después de la contraseña. Según el estado, el cuadro ofrece estas acciones. Activar (estado Inactiva): en su próximo ingreso la persona tendrá que vincular su app; usted no ve su código QR. Cancelar activación (estado Por vincular): retira la exigencia antes de que la persona vincule su app. Desactivar… (estado Activa): la persona vuelve a entrar solo con usuario y contraseña, y su vinculación y sus códigos de respaldo dejan de servir; no cierra sus sesiones abiertas. Resetear… (estado Activa), para quien perdió el celular o cambió de app: borra su vinculación y sus códigos de respaldo, cierra todas sus sesiones abiertas y en su próximo ingreso tendrá que vincular su app de nuevo. Desactivar… y Resetear… piden confirmación antes de aplicar. En su propia fila los botones del cuadro están apagados con la nota «Gestione su propio MFA desde Mi perfil.». Cuadro MFA de un usuario demo con el MFA activo y los botones Desactivar y Resetear Desactivar, en el menú ⋮, le impide entrar sin sacarla de la lista; conserva su rol, su ámbito y su MFA. Activar, en el mismo menú, la devuelve. Antes de aplicar, un cuadro explica qué pasa y cómo se deshace; pulse Desactivar o Activar para confirmar, o Cancelar. En su propia fila (dice «(tú)») Desactivar y Dar de baja aparecen apagadas con el motivo: «No puede desactivar su propia cuenta.» y «No puede dar de baja su propia cuenta.». Dar de baja, al final del menú ⋮, la saca de la lista En alta y le impide entrar; queda en Dados de baja con su historial. Ahí su fila solo muestra Reactivar, que la devuelve a En alta. Las dos acciones piden confirmación en un cuadro, como en el paso 5. En la pestaña Historial filtre por Usuario, Recurso (Todos, Usuarios, Roles, Cuadro rol × función o Funciones por usuario) y fechas. Cada fila dice Cuándo, Quién, Qué y el Cambio (antes → después). Historial con dos cambios demo: una desactivación y un cambio de rol Diagrama del ciclo de un usuario: nuevo usuario activo, desactivar y activar, dar de baja y reactivar, con cada cambio en el historial Los permisos de cada rol se deciden en Roles y permisos. Aquí solo se añaden o quitan excepciones para una persona. Resetear… cierra todas las sesiones abiertas de la persona y la obliga a vincular su app de nuevo. Si solo quiere que deje de pedir el código, use Desactivar…."
      },
      {
        "ancla": "estados",
        "titulo": "Estados",
        "texto": "Cargando: la tabla dice «Cargando...»; el historial, «Cargando el historial…». Error: «No se pudo cargar la lista de usuarios» con Reintentar; en la pestaña Historial, «No se pudo cargar el historial.». Vacío: «Sin usuarios» o, en Dados de baja, «Nadie dado de baja». El historial sin cambios dice que aparecerán a partir del primero. No se guardó: si al guardar FLITO rechaza una función exclusiva del Administrador (por ejemplo, porque otra persona cambió el rol mientras tanto), el cuadro lo dice con el nombre de la función, le pide cerrar y volver a abrir el usuario, y conserva lo que usted cambió. No se guardó el correo: el formulario lo dice junto al campo Email: vacío, con formato inválido o ya usado por otra persona. No se aplicó la acción: si Desactivar, Activar, Dar de baja o Reactivar fallan, el cuadro de confirmación sigue abierto con un aviso (por ejemplo, «No se pudo desactivar a» y el nombre, seguido de «Inténtelo de nuevo.»), y el botón vuelve a quedar disponible para reintentar. Mientras se aplica, el botón dice «Desactivando…», «Activando…», «Dando de baja…» o «Reactivando…». Lleno: la tabla con Usuario, Nombre, Email, Rol, Ámbito, Estado, MFA y Acciones (Editar y el menú ⋮; en una persona dada de baja, solo Reactivar); el historial, paginado. MFA dice Activa (la persona ya vinculó su app), Por vincular (se le exigió y la vinculará en su próximo ingreso) o Inactiva (entra solo con usuario y contraseña)."
      },
      {
        "ancla": "que-no-hace",
        "titulo": "Qué no hace",
        "texto": "No define qué puede hacer cada rol: eso es Roles y permisos. No borra a nadie de forma definitiva: dar de baja conserva a la persona y su historial. No muestra los accesos a datos personales de cada persona: eso es Log accesos PII. No muestra el código QR ni los códigos de respaldo de nadie: cada persona vincula su app al iniciar sesión o desde Mi perfil."
      }
    ]
  },
  {
    "clave": "roles_permisos",
    "permiso": "roles_permisos",
    "etiqueta": "Roles y permisos",
    "resumen": "Qué puede hacer cada rol dentro de FLITO.",
    "version": "1.7",
    "fecha": "2026-12-11",
    "palabrasClave": [
      "roles",
      "permisos",
      "acceso",
      "usuarios"
    ],
    "consultas": [
      "qué puede hacer cada rol",
      "cómo doy acceso a una pantalla",
      "por qué no puedo marcar una función en un rol"
    ],
    "secciones": [
      {
        "ancla": "que-es",
        "titulo": "Qué es",
        "texto": "La pantalla donde se decide qué puede ver y hacer cada rol dentro de FLITO. Muestra la lista de roles con cuántos permisos tiene cada uno y, al lado, los Permisos del rol seleccionado, ordenados igual que el menú: cada elemento del menú (Operaciones, Financiera, Administración…) contiene sus ítems (las pantallas), y cada ítem sus acciones (ver, crear, exportar…). Todo lo que se reparte está dentro del menú: no hay permisos sueltos aparte. Desde aquí también se crean, editan y borran roles."
      },
      {
        "ancla": "para-quien",
        "titulo": "Para quién",
        "texto": "Quien tenga el permiso de ver Roles y permisos. Para cambiar las marcas hace falta además la acción Asignar permisos; para crear, editar o borrar roles, la acción correspondiente. Sin ellas la pantalla se ve en solo lectura."
      },
      {
        "ancla": "como-se-entra",
        "titulo": "Cómo se entra",
        "texto": "Menú Administración, ítem Roles y permisos, junto a Usuarios. Arriba de la pantalla, las pestañas Usuarios y Roles y permisos llevan de una a otra; Usuarios solo aparece si usted puede abrir esa pantalla."
      },
      {
        "ancla": "pasos",
        "titulo": "Pasos",
        "texto": "Elija el rol en la lista de la izquierda (o en el selector Rol en pantallas pequeñas). A la derecha verá su enlace, cuántos usuarios lo tienen y sus Permisos del rol. Roles y permisos con el rol Gestor demo elegido en la lista y su cabecera Despliegue el elemento del menú y el ítem que quiera y marque o desmarque. Un permiso vale solo si están marcados el elemento, el ítem y la acción. Una casilla con unas marcas sí y otras no se ve como parcial. Árbol del rol desplegado en Gestión y SOAT, con elementos completos y parciales Si desmarca un elemento o un ítem, lo de adentro no se pierde: queda visible, apagado y con sus marcas, con la nota «… está desmarcado: lo de adentro no aplica, pero sus marcas se conservan para cuando lo vuelvas a marcar». Al volver a marcarlo, las marcas reaparecen activas. Pulse Guardar cambios. El cambio queda aplicado en la siguiente acción de cada usuario con ese rol; nadie tiene que volver a entrar. La barra Sin guardar cuenta lo pendiente y Descartar lo devuelve a lo guardado. Barra Sin guardar con una marca pendiente, Descartar y Guardar cambios Para repartirlo todo de una vez use Marcar todo, que marca todos los ítems y acciones del árbol, pero no los opcionales ni las funciones exclusivas del Administrador; Desmarcar todo quita todo (en el rol Administrador, menos sus funciones exclusivas). Ninguno de los dos guarda por sí solo. Nuevo rol abre el formulario: Nombre del rol, Descripción y Enlace, que decide qué datos ven las personas con ese rol (las cuatro opciones se explican debajo de esta lista). El rol nuevo nace con Perfil marcado (ver sus datos, cambiar su contraseña y Gestionar mi MFA) para que nadie se quede sin poder cambiarla ni proteger su cuenta; si no lo quiere, desmárquelo y guarde. Si le quita Gestionar mi MFA, esas personas verán el estado de su MFA en Perfil pero no podrán activarlo, cambiarlo ni desactivarlo. Formulario Nuevo rol vacío con las cuatro opciones de Enlace Editar rol permite corregir nombre, descripción, enlace y si Se puede asignar a usuarios nuevos. El enlace solo se puede cambiar mientras ningún usuario tenga el rol; si lo tiene alguien, el formulario lo avisa y hay que cambiarles el rol primero en Usuarios. Borrar rol solo está disponible cuando ningún usuario lo tiene y no es un rol del sistema; la cabecera dice por qué cuando no se puede. Diagrama del reparto de permisos: elegir el rol, desplegar, marcar elemento, ítem y acción, revisar lo pendiente y guardar o descartar; el guardado se rechaza si dejaría a FLITO sin administrador Las cuatro opciones de Enlace (cada una explica debajo lo que verá el rol): Ninguno (viene marcado): ve todos los datos de los módulos que el rol tenga marcados. Compañía: ve solo lo de su compañía en el Tablero, Gestión Trámites, SOAT, Impuestos, Bolsas, Comprobantes y Logística. No ve catálogos ni configuración; el resto le queda cerrado. Proveedor: ve solo lo asignado a su proveedor. Hoy aplica a SOAT. Organismos: ve solo lo de sus secretarías de tránsito en Impuestos, Derechos y la Bandeja de trámites. El resto le queda cerrado. La compañía, el proveedor o las secretarías concretas de cada persona se eligen en Usuarios, no aquí. El código del rol se genera del nombre y no se puede cambiar después. Algunos casos del árbol llevan su propia nota: Los ítems de módulos anteriores a FLITO no se dividen en acciones: marcarlos da acceso a todo lo de la pantalla. En PESV, crear y editar los registros pide además la acción Administrar. Las operaciones Opcional (por ejemplo, ver el documento del propietario sin enmascarar) no vienen con su ítem: se marcan aparte. Un ítem marcado sin ninguna acción avisa «Marcado sin ninguna acción: …»; marque al menos una o desmarque el ítem. Ayuda no se marca: cada usuario la ve sola, con los capítulos de lo que puede usar. Comercial, Diseño, Tecnología, Infraestructura y Producto aún no tienen pantallas: no se despliegan y en lugar de «k de n» dicen «Sin pantallas aún». Al marcar una, el área aparece en el menú de quien tenga el rol con el aviso «Próximamente», sin dar acceso a ninguna pantalla. Ningún rol las trae marcadas; Marcar todo sí las marca. Algunas funciones son exclusivas del Administrador (por ejemplo, Eliminar clientes): solo el rol Administrador las tiene. En cualquier otro rol salen desmarcadas y bloqueadas con la nota «Exclusiva del Administrador: no se puede dar a otro rol.», y no cuentan en el «k de n» del ítem. En el rol Administrador salen marcadas y bloqueadas con la nota «Exclusiva del Administrador: este rol siempre la tiene.». Si un rol las traía marcadas de antes, salen desmarcadas y el siguiente guardado las quita. En un rol con enlace, los ítems de las pantallas que ese enlace cierra salen deshabilitados con la nota «Cerrado por el enlace «Compañía»: este rol no lo verá aunque lo marque». Tampoco aparecen en el menú de quien tenga el rol, y Marcar todo no los marca. Algunas operaciones se usan desde varias pantallas y vienen con el módulo donde se usan, sin casilla propia: consultar vehículos viene con Vehículos, SOAT antiguo, Flota y Trámite Digital; consultar una persona en el RUNT, leer la cédula y buscar en Fasecolda vienen con Trámite Digital, que incluye Traspaso. Basta con marcar el ítem. El resumen de rendimiento de FLITO es el ítem Rendimiento de Administración: quien lo tenga lo verá en el menú, dentro de Administración."
      },
      {
        "ancla": "estados",
        "titulo": "Estados",
        "texto": "Cargando: barras grises en las dos columnas mientras llegan los roles y el árbol. Error: «No se pudo cargar el catálogo de roles y permisos. Revisa tu conexión y vuelve a intentarlo.» con Reintentar. Si falla solo el árbol del rol elegido, el aviso lo dice y ofrece Reintentar ahí mismo. Vacío: sin roles se ofrece Nuevo rol; si el catálogo llega vacío se ofrece Reintentar; un rol sin nada marcado avisa de que quien lo tenga no verá ningún elemento del menú al entrar. Lleno: lista de roles y árbol del rol seleccionado. La cabecera dice el enlace del rol y cuántos usuarios lo tienen. Con cambios pendientes aparece la barra Sin guardar con Descartar y Guardar cambios. Solo lectura: sin la acción Asignar permisos, un aviso lo explica y no hay casillas que cambiar. No se guardó por seguridad: si el cambio dejaría a FLITO sin ningún usuario activo que pueda administrar Usuarios y Roles y permisos, un aviso en la página lo explica, nombra lo que hay que volver a marcar con Mostrar dónde está, y sus cambios siguen ahí sin guardar. No se guardó por una función exclusiva: si el guardado intenta darle a otro rol una función exclusiva del Administrador (o quitársela al Administrador), un aviso en la página nombra la función, dice qué hacer y ofrece Mostrar dónde está; sus cambios siguen ahí sin guardar. Error al guardar: «No se pudieron guardar los permisos. Tus cambios siguen aquí; vuelve a intentarlo con «Guardar cambios».» Error al guardar el rol: el formulario muestra «No se pudo guardar el rol. Inténtalo de nuevo; si se repite, recarga la página.» sin cerrarse."
      },
      {
        "ancla": "que-no-hace",
        "titulo": "Qué no hace",
        "texto": "El menú lateral y la búsqueda rápida no avisan de cambios sin guardar. Si sale de la pantalla por ahí con cambios pendientes, se pierden. Sí avisa al cambiar de rol, al pulsar Volver y al cerrar o recargar la pestaña. Si dos administradores guardan el mismo rol a la vez, se aplica el último guardado sin aviso. No muestra ni edita usuarios: para cambiarle el rol a alguien vaya a Usuarios. No asigna permisos a una persona en particular ni muestra el historial de cambios; eso vive en Usuarios, con el mismo árbol. Allí una excepción que añade una acción a la que al rol de la persona le falta el elemento o el ítem se marca «Añadido · sin efecto»: no vale hasta que se añada también lo que falta. La dirección de la pantalla no lleva el rol seleccionado: al recargar se vuelve al primero de la lista."
      }
    ]
  },
  {
    "clave": "drive",
    "permiso": "drive",
    "etiqueta": "Google Drive",
    "resumen": "Carpetas y archivos de Google Drive compartidos con FLITO, y lectura de los PDF de cuentas de cobro.",
    "version": "1.2",
    "fecha": "2026-11-17",
    "palabrasClave": [
      "Google Drive",
      "carpetas",
      "archivos",
      "cuentas de cobro",
      "procesar PDF"
    ],
    "consultas": [
      "cómo proceso un PDF de cuentas de cobro",
      "dónde veo los archivos de Google Drive",
      "por qué no veo una carpeta de Drive"
    ],
    "secciones": [
      {
        "ancla": "que-es",
        "titulo": "Qué es",
        "texto": "Un visor de las carpetas de Google Drive compartidas con FLITO. Permite recorrerlas, buscar archivos, verlos sin salir de FLITO, descargarlos y procesar un PDF de cuentas de cobro: FLITO lee cada página y devuelve un resumen con placa, propietario, documento, vehículo, tipo de trámite y valor de cada cuenta, más un Excel."
      },
      {
        "ancla": "para-quien",
        "titulo": "Para quién",
        "texto": "Quien tenga el ítem Google Drive. De partida, solo el Administrador; se reparte desde Roles y permisos. Sus acciones (abrir, descargar y procesar) piden además la acción de administrar los archivos de Drive."
      },
      {
        "ancla": "como-se-entra",
        "titulo": "Cómo se entra",
        "texto": "Menú Administración, ítem Google Drive."
      },
      {
        "ancla": "pasos",
        "titulo": "Pasos",
        "texto": "Entre a Google Drive. Verá la Carpeta raíz con sus Carpetas (N) y Archivos (N); cada archivo muestra su tamaño y su fecha de cambio. Carpeta raíz de Drive con dos carpetas demo y un archivo demo Pulse una carpeta para abrirla. Arriba aparece la ruta y Atrás para volver a la carpeta anterior. Carpeta demo abierta con dos PDF de cuentas de cobro y una imagen, cada uno con Descargar y los PDF con Procesar Para buscar, escriba al menos dos letras en Buscar archivos... y pulse Buscar (o Enter). Limpiar vuelve a la carpeta. Pulse un archivo para verlo: los PDF se muestran página por página y las imágenes tal cual. Descargar lo guarda en su equipo. En un PDF de cuentas de cobro pulse Procesar. Mientras lee dice Procesando cuentas de cobro… (puede tardar unos minutos). Al terminar, Resultado del procesamiento muestra Páginas, Cuentas, Placas y Valor total, la tabla de cuentas con Descargar por cuenta y Descargar Excel resumen. Cerrar oculta el resultado. Resultado del procesamiento de un PDF demo: tres cuentas con placa, propietario, documento, vehículo, trámite y valor Diagrama del procesamiento: abrir la carpeta, elegir el PDF, procesar, revisar el resultado y descargar el Excel o cada cuenta Solo se procesa un PDF a la vez: mientras uno se lee, los demás botones dicen Espere…."
      },
      {
        "ancla": "estados",
        "titulo": "Estados",
        "texto": "Cargando: «Cargando Drive…» con un indicador de progreso. Error: un aviso arriba («Error cargando Drive», «Error de conexión», «Error procesando» o el motivo de la descarga). Vacío: «Carpeta vacía o sin acceso», con la sugerencia de recargar y, si persiste, compartir la carpeta con la cuenta de servicio de FLITO. Lleno: carpetas en tarjetas y archivos en lista, con sus acciones."
      },
      {
        "ancla": "que-no-hace",
        "titulo": "Qué no hace",
        "texto": "No sube, mueve, renombra ni borra archivos: eso se hace en Google Drive. No muestra carpetas que no estén compartidas con la cuenta de servicio de FLITO. No guarda el resultado del procesamiento: si lo cierra, hay que volver a procesar el PDF. No muestra vista previa de archivos que no sean PDF o imagen."
      }
    ]
  },
  {
    "clave": "privacy",
    "permiso": "privacy",
    "etiqueta": "Privacidad y datos",
    "resumen": "Derecho al olvido de la Ley 1581. Previsualice qué datos guarda FLITO de un documento y, si procede, anonimícelos.",
    "version": "1.2",
    "fecha": "2026-11-17",
    "palabrasClave": [
      "privacidad y datos",
      "derecho al olvido",
      "anonimizar",
      "anonimización",
      "titular de datos",
      "Ley 1581"
    ],
    "consultas": [
      "cómo atiendo una solicitud de derecho al olvido",
      "cómo anonimizo los datos de una persona",
      "qué datos guarda FLITO de un documento"
    ],
    "secciones": [
      {
        "ancla": "que-es",
        "titulo": "Qué es",
        "texto": "La pantalla para atender una solicitud de derecho al olvido (Ley 1581 de 2012): primero muestra cuántos registros guarda FLITO con un número de documento y, si la solicitud procede, los anonimiza. Anonimizar no borra: nombres, correos, teléfonos y direcciones se reemplazan por marcadores y el documento por un código que no se puede revertir. Los registros se conservan para la auditoría LAFT y de seguridad."
      },
      {
        "ancla": "para-quien",
        "titulo": "Para quién",
        "texto": "Quien tenga el ítem Privacidad y datos. Previsualizar pide la acción de previsualizar los datos de un titular (de partida, el Administrador y Cumplimiento). Anonimizar pide además la acción de administrar el olvido, que de partida solo tiene el Administrador. Ambas se reparten desde Roles y permisos."
      },
      {
        "ancla": "como-se-entra",
        "titulo": "Cómo se entra",
        "texto": "Menú Administración, ítem Privacidad y datos. La pantalla se titula Privacidad y datos personales."
      },
      {
        "ancla": "pasos",
        "titulo": "Pasos",
        "texto": "Lea el aviso Política de anonimización y escriba en Número de documento el documento de la persona que hizo la solicitud. Pantalla Privacidad y datos personales con la política y un documento demo escrito Pulse Previsualizar (dice Buscando... mientras tanto). La tarjeta dice «Documento … — N registros afectados» y cuántos hay de cada tipo: Clientes, Vehículos, Solicitudes SOAT, Trámites digitales, Contrapartes LAFT y Beneficiarios finales LAFT. Previsualizar no cambia nada. Previsualización de un documento demo con siete registros afectados repartidos por tipo, antes de anonimizar Si hay registros y usted puede ejecutar la anonimización, pulse Anonimizar este documento. Sin ese permiso la tarjeta dice «Solo administradores pueden ejecutar la anonimización.» En la ventana Confirmar anonimización escriba el Motivo (mínimo 10 caracteres; queda en la auditoría) y vuelva a escribir el documento exacto. Confirmar anonimización solo se habilita cuando el documento coincide. Al confirmar, el botón dice Anonimizando... y luego un aviso confirma «Anonimización completada: N registros». La pantalla queda lista para otra solicitud. Diagrama del derecho al olvido: escribir el documento, previsualizar, decidir si hay registros y si usted puede anonimizar, confirmar con motivo y documento, y anonimización registrada La anonimización no se puede deshacer. Antes de confirmar, compruebe que el documento es el de la persona que lo pidió y que la solicitud procede."
      },
      {
        "ancla": "estados",
        "titulo": "Estados",
        "texto": "Cargando: el botón dice Buscando... mientras se previsualiza y Anonimizando... mientras se aplica. Error: un aviso arriba explica qué falló y la pantalla conserva lo escrito; si el documento tiene menos de 3 caracteres avisa «Documento muy corto». Vacío: «No hay registros con este documento. Nada que anonimizar.» Lleno: la tarjeta con el total y el conteo por tipo; los tipos con registros se resaltan."
      },
      {
        "ancla": "que-no-hace",
        "titulo": "Qué no hace",
        "texto": "No elimina registros: los anonimiza y los conserva para auditoría. No muestra los datos de la persona, solo cuántos registros hay de cada tipo. No lista las solicitudes atendidas: cada anonimización queda en la auditoría con su motivo. No muestra quién consultó los datos de una persona: eso está en Log accesos PII."
      }
    ]
  },
  {
    "clave": "siigo_credenciales",
    "permiso": "siigo_credenciales",
    "etiqueta": "Integración con Siigo",
    "resumen": "Credenciales de la integración. Solo administración.",
    "version": "1.6",
    "fecha": "2026-11-25",
    "palabrasClave": [
      "Siigo",
      "credenciales",
      "integración"
    ],
    "consultas": [
      "cómo configuro las credenciales de Siigo",
      "por qué falla la conexión con Siigo"
    ],
    "secciones": [
      {
        "ancla": "que-es",
        "titulo": "Qué es",
        "texto": "Pantalla Integración con Siigo: con qué usuario se conecta FLITO a Siigo en cada ambiente (pruebas y producción) para la emisión electrónica. Es la pantalla del entorno, no la del día a día: se abre al conectar pruebas, al conectar producción y cuando Siigo rota una llave. La access key se cifra al guardar y no se puede volver a consultar desde aquí."
      },
      {
        "ancla": "para-quien",
        "titulo": "Para quién",
        "texto": "Quien tenga el ítem Integración con Siigo. De partida, solo el Administrador; se reparte desde Roles y permisos. Consultar, registrar, probar y desactivar requieren además el permiso de administración de Siigo (de partida, el Administrador; se reparte desde Roles y permisos): si a un usuario se le da la página sin ese permiso, entra, pero la pantalla le dice que su usuario no tiene permiso para ver las credenciales."
      },
      {
        "ancla": "como-se-entra",
        "titulo": "Cómo se entra",
        "texto": "En la barra de navegación al pie de la pantalla, pulse Financiera y, en el panel que se abre, el ítem Integración con Siigo. También desde este capítulo de la ayuda, con Ir a la pantalla. Distíngala de Credenciales RNDC, que vive en Kyverum › RNDC y es otra integración, y de Facturación electrónica · Parametrización y Operación, que están en la misma opción Financiera. En tableta o teléfono no hay barra al pie: pulse el botón de menú de la barra superior y abra la opción en el menú lateral. También puede pulsar Ctrl + K (Command + K en Mac) y escribir «siigo»."
      },
      {
        "ancla": "pasos",
        "titulo": "Pasos",
        "texto": "Entre a Integración con Siigo. Usted verá una tarjeta por ambiente con su estado: Activa o Sin configurar. La tarjeta con credencial activa muestra Usuario, Access key (oculta), Versión de llave, Registrada y Notas. Tarjetas de pruebas con credencial demo Activa y de producción Sin configurar Para conectar un ambiente, pulse Registrar nueva credencial (o Registrar otra credencial si ya hay una activa). Escriba el usuario y la access key (Mostrar / Ocultar la deja ver mientras escribe) y, si quiere, una nota para recordar de qué cuenta es; no escriba ahí la clave. Pulse Guardar y cifrar (el botón pasa a Guardando…). En producción, el formulario le recuerda que desde que guarde es la credencial con la que FLITO emitirá facturas ante la DIAN. Formulario para registrar la credencial de producción, vacío y con el recordatorio de la DIAN Para comprobar que la credencial activa funciona, pulse Probar conexión (mientras tanto dice Probando…); la tarjeta le muestra el Resultado de la prueba. Si hizo demasiadas pruebas seguidas, espere un minuto antes de repetir. Resultado de la prueba con conexión correcta para el usuario demo de pruebas Para retirar una credencial, pulse Desactivar y confírmelo en el diálogo (Desactivando… mientras se aplica). El registro no se borra: queda en el historial de ese ambiente con la fecha del día. Mientras no registre otra, FLITO no podrá conectarse a Siigo en ese ambiente. Al terminar una acción, un aviso en la parte superior le confirma lo que pasó. Las credenciales anteriores están en Historial de este ambiente (N), que se abre y se cierra, con Usuario, Estado, Llave, Registrada y Desactivada. Historial del ambiente de pruebas abierto con una credencial demo anterior inactiva Si lo que usted necesita son las credenciales del RNDC, vaya a la opción Kyverum, subgrupo RNDC, ítem Credenciales RNDC. No es esta pantalla. Diagrama del ciclo de una credencial por ambiente: sin configurar, registrar y cifrar, activa, probar la conexión, registrar otra al rotar la llave o desactivarla dejándola en el historial"
      },
      {
        "ancla": "estados",
        "titulo": "Estados",
        "texto": "Cargando: dos tarjetas grises y el texto Consultando las credenciales configuradas…. Error: una banda roja con el mensaje y Reintentar. Si su usuario no tiene permiso, la banda lo dice y no ofrece reintentar, porque fallaría igual. Con error no se dibuja ninguna tarjeta, para no invitarle a registrar encima de una credencial que quizá sí existe. Vacío: la tarjeta del ambiente dice Sin configurar y En este ambiente no hay credenciales., con lo que eso implica (en producción, que ninguna factura puede emitirse ante la DIAN hasta que registre una). Lleno: las dos tarjetas con su credencial activa y su historial. Si falta la llave maestra de cifrado del servidor, encima aparece No se pueden registrar credenciales: es un problema del entorno, no de sus datos, y lo resuelve quien administra el servidor."
      },
      {
        "ancla": "que-no-hace",
        "titulo": "Qué no hace",
        "texto": "No muestra la access key guardada: una vez cifrada, no se puede volver a consultar. No borra credenciales: desactivar las deja en el historial. No es Credenciales RNDC. No sustituye a Facturación electrónica · Parametrización ni a Operación, ni es un alias de ellas. No Factura liquidaciones ni hace emisión electrónica: solo guarda con qué usuario se conecta FLITO."
      }
    ]
  },
  {
    "clave": "procesos_automaticos",
    "permiso": "procesos_automaticos",
    "etiqueta": "Procesos automáticos",
    "resumen": "Lo que FLITO hace solo cada día contra el RUNT: el detector de adquiridos y la verificación de vigencia SOAT.",
    "version": "1.1",
    "fecha": "2026-12-03",
    "palabrasClave": [
      "procesos automáticos",
      "detector RUNT",
      "vigencia SOAT",
      "adquirido",
      "corrida nocturna",
      "hora de la corrida",
      "reintentar ahora"
    ],
    "consultas": [
      "cómo enciendo el detector RUNT",
      "cómo enciendo la verificación de vigencia SOAT",
      "a qué hora corre el detector",
      "por qué el RUNT no respondió",
      "dónde quedó el detector que estaba en Trámites"
    ],
    "secciones": [
      {
        "ancla": "que-es",
        "titulo": "Qué es",
        "texto": "La página Procesos automáticos reúne los dos procesos que FLITO corre solo, una vez al día, contra el RUNT en este ambiente: el Detector RUNT y la Vigencia SOAT. Para cada uno le dice si está encendido, a qué hora corre y cómo terminó la última corrida. Antes el detector estaba en Gestión Trámites › Sincronización; ahora vive aquí, y en Trámites ya no aparece. Los dos se parecen pero hacen cosas distintas: El Detector RUNT revisa en el RUNT los SOAT solicitados y los derechos aprobados que aún no tienen comprobante cargado, y marca los que el RUNT ya muestra como adquiridos (la marca Adquirido · falta comprobante). La Vigencia SOAT confirma en el RUNT que los SOAT con comprobante cargado siguen vigentes. Con eso se actualiza la vigencia que muestran la bandeja SOAT, su filtro, el Excel y la Torre."
      },
      {
        "ancla": "para-quien",
        "titulo": "Para quién",
        "texto": "El Administrador: ve los dos procesos y puede encenderlos, apagarlos, cambiarles la hora y, en el detector, pedir Reintentar ahora. Un administrador puede conceder la página a otro rol desde Roles y permisos, con la acción de ver (solo lectura) o también la de configurar."
      },
      {
        "ancla": "como-se-entra",
        "titulo": "Cómo se entra",
        "texto": "En la barra de navegación al pie de la pantalla, pulse Administración y, en el panel que se abre, el ítem Procesos automáticos. En tableta o teléfono, pulse el botón de menú de la barra superior y abra la opción en el menú lateral. También puede pulsar Ctrl + K (Command + K en Mac) y escribir «procesos» o «detector»."
      },
      {
        "ancla": "pasos",
        "titulo": "Pasos",
        "texto": "Arriba está la tarjeta Detector RUNT y debajo la tarjeta Vigencia SOAT. Cada una muestra su estado junto al título (Encendido o Apagado en el detector; Encendida o Apagada en la vigencia), quién lo cambió y cuándo, y el bloque de la última corrida. Página Procesos automáticos con la tarjeta Detector RUNT encendido, su última corrida completa con los cuatro conteos, la línea de SOAT solicitados y derechos aprobados del último intento y la hora de la corrida, y debajo la tarjeta Vigencia SOAT apagada con su aviso azul Encender o apagar. Si usted es Administrador, use el interruptor de cada tarjeta. Encender pide confirmar, porque hace consultas reales al RUNT desde este ambiente: ¿Encender el detector RUNT? o ¿Encender la verificación de vigencia SOAT?, con Cancelar y Encender. Apagar no pide confirmación. Un aviso emergente le confirma el cambio, por ejemplo Vigencia SOAT encendida. Corre cada día a las 12:10 a. m. Ventana ¿Encender la verificación de vigencia SOAT? con la hora de la corrida y los botones Cancelar y Encender Hora de la corrida. Elija a qué hora arranca cada proceso, entre las 12:00 a. m. y las 7:00 p. m. (hora de Colombia), y pulse Guardar hora, que solo aparece cuando hay un cambio sin guardar. Si la hora está fuera de ese rango, el campo se lo dice y no se guarda. La hora nueva aplica desde la próxima corrida. Los dos procesos nunca consultan el RUNT a la vez: si los dos están encendidos y sus horas quedan a menos de una hora, bajo el campo verá que uno espera a que el otro termine. Para evitar la espera, separe las horas. Cómo va el detector. El bloque de la corrida dice cómo va o cómo le fue a la del día, o Aún no ha corrido. si nunca ha corrido en este ambiente. Mientras corre verá un indicador que gira y el avance (por ejemplo, «420 de 1.325»), que se actualiza solo cada pocos segundos mientras tenga la página abierta. Debajo, los conteos: Procesados, Marcados como adquiridos (marcas nuevas de hoy), Sin registro en el RUNT (el RUNT respondió y no hubo marca nueva) y El RUNT no respondió. Bajo los conteos, una línea le dice cuántos de los vehículos del último intento del día son SOAT solicitados y cuántos derechos aprobados (por ejemplo, «Último intento: 94 SOAT solicitados y 1.231 derechos aprobados.»); se ve también mientras ese intento corre. En corridas antiguas, anteriores a este dato, la línea no aparece. Cuando el RUNT no respondió. Un aviso en ámbar le dice por cuántos vehículos y cuándo es el próximo intento automático (o que será en los próximos minutos). Si usted es Administrador, también verá Reintentar ahora, que vuelve a consultar solo los pendientes del día después de pedirle confirmar; puede usarlo unas pocas veces por hora. Si en ese momento está corriendo la verificación de vigencia SOAT, un aviso le pide intentarlo en unos minutos. Cuando la corrida no terminó por un error de FLITO (no del RUNT), el aviso del detector sale en rojo y sin botón: avise al equipo técnico. Cómo va la vigencia. El titular dice Corrida de hoy · en curso, Última corrida: … · completa o … · parcial, con dos conteos: Verificados y El RUNT no respondió. Los SOAT sin respuesta se reintentan solos cada hora durante el día; los que queden se revisan de nuevo en la próxima corrida. Este proceso no tiene Reintentar ahora. La Vigencia SOAT viene Apagada en cada ambiente. Mientras esté apagada, la vigencia que muestran la bandeja SOAT, el Excel y la Torre no se actualiza; la tarjeta lo recuerda con un aviso azul. Si no es Administrador pero tiene la página, verá el estado y la hora en texto, sin interruptor ni campo: solo un administrador puede cambiarlos."
      },
      {
        "ancla": "estados",
        "titulo": "Estados",
        "texto": "Cargando: la cabecera de la página aparece de inmediato y cada tarjeta muestra un esqueleto gris mientras llega su información. Error: si no se puede consultar un proceso, solo su tarjeta lo dice (No se pudo consultar el detector. o No se pudo consultar la vigencia SOAT.) con Reintentar; la otra tarjeta sigue funcionando. Si su rol no tiene permiso para consultarlo, la tarjeta dice Su rol no puede consultar este proceso. Pídale a un administrador el permiso en Roles y permisos. Vacío: un proceso que nunca ha corrido en este ambiente dice Aún no ha corrido.; encendido, le dice a qué hora es la primera. Lleno: las dos tarjetas con su estado, la última corrida, los conteos y la hora."
      },
      {
        "ancla": "que-no-hace",
        "titulo": "Qué no hace",
        "texto": "No muestra placas, pólizas ni la lista de vehículos revisados: solo conteos. La vigencia de cada SOAT se ve en la bandeja SOAT y la marca de adquirido, en Trámites y Derechos. No guarda un historial de corridas: muestra solo la última. No corre un proceso a mano fuera de su hora, salvo Reintentar ahora del detector para los vehículos que el RUNT no respondió hoy. No configura FLIT 1 ni FLIT 2: eso sigue en Gestión Trámites › Sincronización."
      }
    ]
  }
] as FichaAyudaApi[]);
