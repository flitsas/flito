// Épica #15021 (bloque 1) — servidor simulado de `/api/flito/logistica/recogida` para los E2E de la pestaña «Hoy».
// Guarda el estado en memoria y lo cambia como el servicio real (diseño §3.5–§3.7):
//   · el envío crea la recogida numerada del día y una OT por asignación (organismo × proveedor);
//   · las acciones del lote mueven documentos entre pendientes, correo y cliente (con su motivo);
//   · la devolución saca documentos de su OT: la OT que se queda vacía se libera y la recogida sin OT se anula;
//     «Liberar OT» es esa misma devolución con todos los documentos de la OT;
//   · el cambio de mensajero exige la OT sin iniciar y su versión (409 `VERSION_OT` si otra persona la cambió);
//   · sacar un organismo de la ruta pasa lo suyo de «por enviar» a correo (sin exclusión), y volverlo a la ruta, al revés;
//   · los festivos se agregan (409 `FESTIVO_DUPLICADO` si el día ya lo es) y se eliminan (404 si ya no estaba).
// Cada petición de escritura queda registrada para que el spec compruebe el cuerpo que mandó la UI, y se cuentan las
// lecturas de «Hoy» (`GET /hoy`) para comprobar cuándo la pantalla vuelve a leer.
// Bloque 2: «Novedades de la ruta» (`GET /novedades`, `POST /novedades/:id/resolver`, 409 si ya no está abierta) y el
// estado de cada documento de una OT (`GET /ots/:otId/items`). Sin datos, las dos lecturas responden vacías.
import type { Page, Route } from '@playwright/test';
import type {
  AccionDocumentosCuerpo, CambiarMensajeroCuerpo, DevolucionCuerpo, DevolucionDto, DocumentoHoyDto, EnvioCuerpo, FestivoCuerpo,
  FestivoDto, FiltrosHoyCuerpo, HoyRecogidaDto, ItemOtDto, LlaveDocumento, MensajerosProveedorDto, NovedadRecogidaDto,
  OrganismoEnRutaCuerpo, OrganismoRutaDto, OtRecogidaDto, ParametrosRecogidaCuerpo, ParametrosRecogidaDto, RecogidaResumenDto,
  ResolverNovedadCuerpo, DocumentoRecogidaCatalogoDto,
} from '@operaciones/shared-types';

export interface EstadoRecogidaHoy {
  hoy: string;
  documentos: DocumentoHoyDto[];
  recogidas: RecogidaResumenDto[];
  ots: OtRecogidaDto[];
  /** Por id de proveedor. */
  mensajeros: Record<string, MensajerosProveedorDto>;
  parametros: ParametrosRecogidaDto;
  festivos: FestivoDto[];
  /** `GET /organismos` (por defecto, ninguno). */
  organismos?: OrganismoRutaDto[];
  /** Quien opera en la sesión (`enviadaPorNombre`, `creadaPorNombre`). */
  operador: string;
  /** Hora del próximo envío (ISO). */
  proximoEnvio: string;
  /** Bloque 2: las novedades abiertas (`GET /novedades`); por defecto, ninguna. */
  novedades?: NovedadRecogidaDto[];
  /** Bloque 2: los documentos de cada OT empezada, por id de OT (`GET /ots/:otId/items`). */
  itemsOt?: Record<string, ItemOtDto[]>;
  /** B1b (ADR-0063): las entradas activas del catálogo; por defecto, `CATALOGO_RECOGIDA_E2E`. */
  catalogo?: DocumentoRecogidaCatalogoDto[];
}

const EN_CATALOGO = '2026-12-01T15:00:00.000Z';
/** Catálogo activo por defecto (espejo de la siembra 0370 más una entrada de la empresa). */
export const CATALOGO_RECOGIDA_E2E: DocumentoRecogidaCatalogoDto[] = [
  { id: 'cat-e2e-lt', clave: 'licencia_transito', nombre: 'Licencia de tránsito', activo: true, porDefecto: true, esSistema: true, orden: 10, actualizadoEn: EN_CATALOGO },
  { id: 'cat-e2e-placa', clave: 'placa', nombre: 'Placa', activo: true, porDefecto: false, esSistema: true, orden: 20, actualizadoEn: EN_CATALOGO },
  { id: 'cat-e2e-top', clave: 'tarjeta_operacion', nombre: 'Tarjeta de operación', activo: true, porDefecto: false, esSistema: false, orden: 30, actualizadoEn: EN_CATALOGO },
];

export interface PeticionesRecogida {
  envios: Array<{ cuerpo: EnvioCuerpo; idempotencia: string | undefined }>;
  acciones: AccionDocumentosCuerpo[];
  devoluciones: DevolucionCuerpo[];
  busquedas: FiltrosHoyCuerpo[];
  organismos: Array<{ codigo: string; cuerpo: OrganismoEnRutaCuerpo }>;
  /** `PUT /parametros`. */
  parametros: ParametrosRecogidaCuerpo[];
  /** `POST /festivos`. */
  altasFestivo: FestivoCuerpo[];
  /** `DELETE /festivos/:fecha` (la fecha). */
  bajasFestivo: string[];
  /** `…/ots/:otId/mensajero` (con el método: el API solo tiene PUT). */
  cambiosMensajero: Array<{ metodo: string; otId: string; cuerpo: CambiarMensajeroCuerpo }>;
  /** `POST /ots/:otId/liberar`. */
  liberaciones: Array<{ otId: string; cuerpo: { motivo: string } }>;
  /** Cuántas veces se leyó «Hoy» (`GET /hoy`): al montar y en cada recarga. */
  lecturasHoy: number;
  /** Bloque 2: `POST /novedades/:id/resolver`. */
  resoluciones: Array<{ id: string; cuerpo: ResolverNovedadCuerpo }>;
  /** Bloque 2: `GET /ots/:otId/items` (el id de la OT). */
  lecturasItems: string[];
}

const llave = (k: LlaveDocumento) => `${k.tramiteId}:${k.tipoDocumento}`;
/** Responde `body` como JSON (para los `page.route` propios de un test). */
export const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
/** El segmento de la ruta que va `desde` el final (`/ots/:otId/mensajero` → 1 da el id). */
const segmento = (route: Route, desde: number) =>
  decodeURIComponent(new URL(route.request().url()).pathname.split('/').slice(-1 - desde)[0]);

/** `GET /hoy` (o `POST /hoy/buscar` con `documentos` ya filtrados) a partir del estado. */
export function lecturaHoy(s: EstadoRecogidaHoy, documentos: DocumentoHoyDto[] = s.documentos): HoyRecogidaDto {
  const cuantos = (situacion: DocumentoHoyDto['situacion']) => s.documentos.filter((d) => d.situacion === situacion).length;
  return {
    hoy: s.hoy,
    esDiaHabil: true,
    generadoEn: `${s.hoy}T15:00:00.000Z`,
    truncado: false,
    total: documentos.length,
    cifras: {
      porEnviar: cuantos('por_enviar'),
      enOt: cuantos('en_ot'),
      porCorreo: cuantos('por_correo'),
      inHouse: cuantos('in_house'),
      bloqueados: cuantos('bloqueado'),
      conAlerta: s.documentos.filter((d) => d.alerta).length,
      otsAbiertas: s.ots.filter((o) => o.estado === 'enviada' || o.estado === 'iniciada').length,
      recogidasHoy: s.recogidas.filter((r) => r.estado === 'enviada' && r.enviadaEn.startsWith(s.hoy)).length,
    },
    documentos,
    recogidas: s.recogidas,
    ots: s.ots,
    facetas: { companias: [], pares: [], ots: [], organismos: [], tiposDocumento: [] },
    parametros: s.parametros,
    catalogoDocumentos: s.catalogo ?? CATALOGO_RECOGIDA_E2E,
  };
}

/** Registra las rutas del módulo sobre `page` con una copia de `inicial`. Devuelve el estado vivo y las peticiones. */
export async function servidorRecogida(page: Page, inicial: EstadoRecogidaHoy) {
  const s: EstadoRecogidaHoy = structuredClone(inicial);
  const peticiones: PeticionesRecogida = {
    envios: [], acciones: [], devoluciones: [], busquedas: [], organismos: [], parametros: [], altasFestivo: [], bajasFestivo: [],
    cambiosMensajero: [], liberaciones: [], lecturasHoy: 0, resoluciones: [], lecturasItems: [],
  };
  const buscar = (k: LlaveDocumento) => s.documentos.find((d) => llave(d) === llave(k));
  const base = /\/api\/flito\/logistica\/recogida/;

  /** Saca `docs` de su OT y los vuelve pendientes; la OT vacía se libera y la recogida sin OT vigente se anula. */
  const devolver = (docs: readonly DocumentoHoyDto[]): DevolucionDto => {
    const tocadas = new Set<string>();
    let devueltos = 0;
    for (const d of docs) {
      if (!d.ot) continue;
      const ot = s.ots.find((o) => o.id === d.ot?.id);
      const r = s.recogidas.find((x) => x.id === d.ot?.recogidaId);
      if (ot) { ot.cifras.devueltos += 1; ot.version += 1; tocadas.add(ot.id); }
      if (r) { r.documentos -= 1; r.devueltos += 1; }
      d.situacion = 'por_enviar';
      delete d.ot;
      devueltos += 1;
    }
    const otsLiberadas: string[] = [];
    const recogidasAnuladas: string[] = [];
    for (const id of tocadas) {
      if (s.documentos.some((d) => d.ot?.id === id)) continue;
      const ot = s.ots.find((o) => o.id === id);
      if (!ot) continue;
      ot.estado = 'liberada';
      otsLiberadas.push(id);
      const r = s.recogidas.find((x) => x.id === ot.recogidaId);
      if (r && !s.ots.some((o) => o.recogidaId === r.id && o.estado !== 'liberada')) {
        r.estado = 'anulada';
        recogidasAnuladas.push(r.id);
      }
    }
    return { devueltos, otsLiberadas, recogidasAnuladas };
  };

  /** La OT ya no admite cambios (409 `OT_INICIADA` / `OT_LIBERADA` / `OT_CERRADA`), o `null` si sigue enviada. */
  const otNoEditable = (route: Route, ot: OtRecogidaDto) => (ot.estado === 'enviada'
    ? null
    : json(route, { error: 'La OT ya no admite cambios', codigo: `OT_${ot.estado.toUpperCase()}` }, 409));

  await page.route(new RegExp(`${base.source}/hoy$`), (route) => {
    peticiones.lecturasHoy += 1;
    return json(route, lecturaHoy(s));
  });

  await page.route(new RegExp(`${base.source}/hoy/buscar$`), (route) => {
    const filtros = route.request().postDataJSON() as FiltrosHoyCuerpo;
    peticiones.busquedas.push(filtros);
    const docs = filtros.situaciones?.length ? s.documentos.filter((d) => filtros.situaciones?.includes(d.situacion)) : s.documentos;
    return json(route, lecturaHoy(s, docs));
  });

  await page.route(new RegExp(`${base.source}/proveedores/([^/]+)/mensajeros$`), (route) => {
    const lista = s.mensajeros[segmento(route, 1)];
    return lista ? json(route, lista) : json(route, { error: 'Proveedor no encontrado', codigo: 'NO_ENCONTRADO' }, 404);
  });

  await page.route(new RegExp(`${base.source}/envios$`), (route) => {
    const cuerpo = route.request().postDataJSON() as EnvioCuerpo;
    peticiones.envios.push({ cuerpo, idempotencia: route.request().headers()['idempotency-key'] });
    const delDia = s.recogidas.filter((r) => r.enviadaEn.startsWith(s.hoy));
    const numero = delDia.reduce((max, r) => Math.max(max, r.numero), 0) + 1;
    const recogidaId = `rec-e2e-${s.recogidas.length + 1}`;
    const enviadaEn = s.proximoEnvio;
    const ots: OtRecogidaDto[] = cuerpo.asignaciones.map((a, i) => {
      const lista = s.mensajeros[a.proveedorLogisticaId];
      const mensajero = lista.mensajeros.find((m) => m.id === a.mensajeroId) ?? lista.mensajeros[0];
      const docs = cuerpo.documentos.map(buscar).filter((d): d is DocumentoHoyDto =>
        !!d && d.organismoCodigo === a.organismoCodigo && d.proveedorLogisticaId === a.proveedorLogisticaId);
      const id = `${recogidaId}-ot-${i + 1}`;
      for (const d of docs) {
        d.situacion = 'en_ot';
        d.ot = { id, recogidaId, recogidaNumero: numero, enviadaEn, estado: 'enviada', mensajeroNombre: mensajero.nombre };
      }
      lista.ultimo = { id: mensajero.id, usadoEn: enviadaEn };
      return {
        id, recogidaId, recogidaNumero: numero, enviadaEn,
        organismoCodigo: a.organismoCodigo, organismoNombre: docs[0]?.organismoNombre ?? a.organismoCodigo,
        proveedor: lista.proveedor, mensajero, asignadoPorNombre: s.operador, asignadoEn: enviadaEn,
        estado: 'enviada', iniciadaEn: null, cerradaEn: null, diasAbierta: 0, alerta: false, version: 1,
        cifras: { esperados: docs.length, recogidos: 0, noEstaba: 0, devueltos: 0 },
      };
    });
    s.recogidas.push({
      id: recogidaId, numero, estado: 'enviada', enviadaEn, enviadaPorNombre: s.operador,
      documentos: cuerpo.documentos.length, devueltos: 0, ots: ots.length,
    });
    s.ots.push(...ots);
    return json(route, { recogidaId, numero, enviadaEn, enviados: cuerpo.documentos.length, ots }, 201);
  });

  await page.route(new RegExp(`${base.source}/documentos/acciones$`), (route) => {
    const cuerpo = route.request().postDataJSON() as AccionDocumentosCuerpo;
    peticiones.acciones.push(cuerpo);
    let aplicados = 0;
    const omitidos: Array<LlaveDocumento & { motivo: string }> = [];
    for (const k of cuerpo.documentos) {
      const d = buscar(k);
      if (cuerpo.accion === 'volver_a_pendientes') {
        if (d?.exclusion) { d.situacion = 'por_enviar'; delete d.exclusion; aplicados += 1; } else omitidos.push({ ...k, motivo: 'sin_exclusion' });
      } else if (d && (d.situacion === 'por_enviar' || (d.situacion === 'bloqueado' && d.bloqueo === 'sin_proveedor'))) {
        d.situacion = cuerpo.accion;
        d.exclusion = { tipo: cuerpo.accion, motivo: cuerpo.motivo ?? '', creadaEn: s.proximoEnvio, creadaPorNombre: s.operador };
        aplicados += 1;
      } else {
        omitidos.push({ ...k, motivo: 'no_pendiente' });
      }
    }
    return json(route, { aplicados, omitidos });
  });

  await page.route(new RegExp(`${base.source}/devoluciones$`), (route) => {
    const cuerpo = route.request().postDataJSON() as DevolucionCuerpo;
    peticiones.devoluciones.push(cuerpo);
    return json(route, devolver(cuerpo.documentos.map(buscar).filter((d): d is DocumentoHoyDto => !!d)));
  });

  await page.route(new RegExp(`${base.source}/ots/([^/]+)/liberar$`), (route) => {
    const otId = segmento(route, 1);
    const cuerpo = route.request().postDataJSON() as { motivo: string };
    peticiones.liberaciones.push({ otId, cuerpo });
    const ot = s.ots.find((o) => o.id === otId);
    if (!ot) return json(route, { error: 'La OT no existe', codigo: 'OT_NO_ENCONTRADA' }, 404);
    return otNoEditable(route, ot) ?? json(route, devolver(s.documentos.filter((d) => d.ot?.id === otId)));
  });

  await page.route(new RegExp(`${base.source}/ots/([^/]+)/mensajero$`), (route) => {
    const otId = segmento(route, 1);
    const cuerpo = route.request().postDataJSON() as CambiarMensajeroCuerpo;
    peticiones.cambiosMensajero.push({ metodo: route.request().method(), otId, cuerpo });
    const ot = s.ots.find((o) => o.id === otId);
    if (!ot) return json(route, { error: 'La OT no existe', codigo: 'OT_NO_ENCONTRADA' }, 404);
    const noEditable = otNoEditable(route, ot);
    if (noEditable) return noEditable;
    if (ot.version !== cuerpo.version) return json(route, { error: 'Otra persona cambió la OT', codigo: 'VERSION_OT' }, 409);
    const mensajero = s.mensajeros[ot.proveedor.id]?.mensajeros.find((m) => m.id === cuerpo.mensajeroId);
    if (!mensajero) return json(route, { error: 'El mensajero no es del proveedor de la OT', codigo: 'MENSAJERO_DE_OTRO_PROVEEDOR' }, 422);
    ot.mensajero = mensajero;
    ot.version += 1;
    for (const d of s.documentos) if (d.ot?.id === otId) d.ot = { ...d.ot, mensajeroNombre: mensajero.nombre };
    return json(route, ot);
  });

  await page.route(new RegExp(`${base.source}/parametros$`), (route) => {
    if (route.request().method() === 'PUT') {
      const cuerpo = route.request().postDataJSON() as ParametrosRecogidaCuerpo;
      peticiones.parametros.push(cuerpo);
      s.parametros = { ...s.parametros, ...cuerpo, actualizadoEn: s.proximoEnvio, actualizadoPorNombre: s.operador };
    }
    return json(route, s.parametros);
  });

  await page.route(new RegExp(`${base.source}/festivos(\\?.*)?$`), (route) => {
    if (route.request().method() !== 'POST') return json(route, s.festivos);
    const cuerpo = route.request().postDataJSON() as FestivoCuerpo;
    peticiones.altasFestivo.push(cuerpo);
    if (s.festivos.some((f) => f.fecha === cuerpo.fecha)) {
      return json(route, { error: 'Ese día ya está marcado como festivo', codigo: 'FESTIVO_DUPLICADO' }, 409);
    }
    const festivo: FestivoDto = { ...cuerpo, creadoEn: s.proximoEnvio, creadoPorNombre: s.operador };
    s.festivos.push(festivo);
    return json(route, festivo, 201);
  });

  await page.route(new RegExp(`${base.source}/festivos/([^/?]+)$`), (route) => {
    const fecha = segmento(route, 0);
    peticiones.bajasFestivo.push(fecha);
    if (!s.festivos.some((f) => f.fecha === fecha)) return json(route, { error: 'El festivo no existe', codigo: 'FESTIVO_NO_ENCONTRADO' }, 404);
    s.festivos = s.festivos.filter((f) => f.fecha !== fecha);
    return route.fulfill({ status: 204 });
  });

  await page.route(new RegExp(`${base.source}/organismos$`), (route) => json(route, s.organismos ?? []));

  await page.route(new RegExp(`${base.source}/organismos/([^/]+)/en-ruta$`), (route) => {
    const codigo = segmento(route, 1);
    const cuerpo = route.request().postDataJSON() as OrganismoEnRutaCuerpo;
    peticiones.organismos.push({ codigo, cuerpo });
    const o = s.organismos?.find((x) => x.codigo === codigo);
    if (!o) return json(route, { error: 'El organismo no existe', codigo: 'ORGANISMO_NO_ENCONTRADO' }, 404);
    o.enRuta = cuerpo.enRuta;
    for (const d of s.documentos) {
      if (d.organismoCodigo !== codigo || d.exclusion || d.ot || d.bloqueo) continue;
      if (!o.enRuta && d.situacion === 'por_enviar') d.situacion = 'por_correo';
      else if (o.enRuta && d.situacion === 'por_correo') d.situacion = 'por_enviar';
    }
    return json(route, { codigo, enRuta: o.enRuta });
  });

  await page.route(new RegExp(`${base.source}/novedades$`), (route) => json(route, s.novedades ?? []));

  await page.route(new RegExp(`${base.source}/novedades/([^/]+)/resolver$`), (route) => {
    const id = segmento(route, 1);
    const cuerpo = route.request().postDataJSON() as ResolverNovedadCuerpo;
    peticiones.resoluciones.push({ id, cuerpo });
    const n = s.novedades?.find((x) => x.id === id);
    if (!n) return json(route, { error: 'La novedad ya está resuelta', codigo: 'NOVEDAD_RESUELTA' }, 409);
    s.novedades = (s.novedades ?? []).filter((x) => x.id !== id);
    return json(route, n);
  });

  await page.route(new RegExp(`${base.source}/ots/([^/]+)/items$`), (route) => {
    const otId = segmento(route, 1);
    peticiones.lecturasItems.push(otId);
    return json(route, s.itemsOt?.[otId] ?? []);
  });

  return { estado: s, peticiones };
}

/** Lo que la consola pide al montar, con respuestas válidas y vacías: «Hoy» es lo que se prueba. */
export async function consolaSinDatos(page: Page) {
  await page.route(/\/api\/flito\/logistica\/buscar$/, (route) => json(route, { items: [], total: 0, page: 1, pageSize: 50 }));
  await page.route(/\/api\/flito\/logistica\/actas$/, (route) => json(route, []));
  await page.route(/\/api\/flito\/logistica\/facetas$/, (route) =>
    json(route, { estados: [], empresas: [], organismos: [], companiasCerrables: [], mensajeros: [] }));
  await page.route(/\/api\/flito\/logistica\/pendientes-tramite$/, (route) => json(route, { pendientes: [] }));
}
