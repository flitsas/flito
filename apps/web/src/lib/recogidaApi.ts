// Épica #15021 (ADR-0062, diseño §7.1) — Cliente de Logística › «Hoy»: la recogida del día
// (`/api/flito/logistica/recogida`). Contrato en `packages/shared-types/src/flito-logistica-recogida.ts`.
//
// Vive fuera de `api.ts` (como `informes.ts`) para viajar en el chunk lazy de Logística y no en el de entrada (`/login`),
// que está en el límite de `check:bundle`. Todo pasa por `api.ts` (Bearer, timeout de 90 s y cierre de sesión): nada de
// `fetch` suelto. Regla 14: filtros, llaves de documentos y motivos viajan en el BODY; en la URL solo uuids (OT,
// proveedor), el año, la fecha del festivo y el código del organismo (no es PII). El envío lleva `Idempotency-Key`
// (una por intento, reutilizada al reintentar el mismo cuerpo).
import type {
  AccionDocumentosCuerpo, AccionDocumentosRespuesta, AgregarACuentaCuerpo, AgregarACuentaDto, BuscarMuroCuentaCuerpo,
  CambiarMensajeroCuerpo, DevolucionCuerpo, DevolucionDto, EnvioCuerpo, EnvioRecogidaDto, FestivoCuerpo, FestivoDto,
  FiltrosHoyCuerpo, HoyRecogidaDto, ItemOtDto, MensajerosProveedorDto, MuroCuentaDto, NovedadRecogidaDto,
  OrganismoEnRutaCuerpo, OrganismoEnRutaDto, OrganismoRutaDto, OtRecogidaDto, ParametrosRecogidaCuerpo,
  ParametrosRecogidaDto, QuitarDeCuentaCuerpo, QuitarDeCuentaDto, ResolverNovedadCuerpo,
} from '@operaciones/shared-types';
import { api } from './api';

const RECOGIDA = '/flito/logistica/recogida';

export const recogidaApi = {
  hoy: () => api.get<HoyRecogidaDto>(`${RECOGIDA}/hoy`),
  buscarHoy: (filtros: FiltrosHoyCuerpo) => api.post<HoyRecogidaDto>(`${RECOGIDA}/hoy/buscar`, filtros),
  mensajeros: (proveedorId: string) =>
    api.get<MensajerosProveedorDto>(`${RECOGIDA}/proveedores/${encodeURIComponent(proveedorId)}/mensajeros`),
  enviar: (cuerpo: EnvioCuerpo, idempotencia: string) =>
    api.post<EnvioRecogidaDto>(`${RECOGIDA}/envios`, cuerpo, { 'Idempotency-Key': idempotencia }),
  cambiarMensajero: (otId: string, cuerpo: CambiarMensajeroCuerpo) =>
    api.put<OtRecogidaDto>(`${RECOGIDA}/ots/${encodeURIComponent(otId)}/mensajero`, cuerpo),
  devolver: (cuerpo: DevolucionCuerpo) => api.post<DevolucionDto>(`${RECOGIDA}/devoluciones`, cuerpo),
  liberarOt: (otId: string, motivo: string) =>
    api.post<DevolucionDto>(`${RECOGIDA}/ots/${encodeURIComponent(otId)}/liberar`, { motivo }),
  acciones: (cuerpo: AccionDocumentosCuerpo) => api.post<AccionDocumentosRespuesta>(`${RECOGIDA}/documentos/acciones`, cuerpo),
  parametros: () => api.get<ParametrosRecogidaDto>(`${RECOGIDA}/parametros`),
  guardarParametros: (cuerpo: ParametrosRecogidaCuerpo) => api.put<ParametrosRecogidaDto>(`${RECOGIDA}/parametros`, cuerpo),
  festivos: (anio: number) => api.get<FestivoDto[]>(`${RECOGIDA}/festivos?anio=${anio}`),
  crearFestivo: (cuerpo: FestivoCuerpo) => api.post<FestivoDto>(`${RECOGIDA}/festivos`, cuerpo),
  borrarFestivo: (fecha: string) => api.delete<void>(`${RECOGIDA}/festivos/${encodeURIComponent(fecha)}`),
  organismos: () => api.get<OrganismoRutaDto[]>(`${RECOGIDA}/organismos`),
  cambiarOrganismoEnRuta: (codigo: string, cuerpo: OrganismoEnRutaCuerpo) =>
    api.put<OrganismoEnRutaDto>(`${RECOGIDA}/organismos/${encodeURIComponent(codigo)}/en-ruta`, cuerpo),
  // Bloque 2 (delta G5 y G9): «Novedades de la ruta» y el estado de cada documento de una OT («Ver documentos»).
  novedades: () => api.get<NovedadRecogidaDto[]>(`${RECOGIDA}/novedades`),
  resolverNovedad: (id: string, cuerpo: ResolverNovedadCuerpo) =>
    api.post<NovedadRecogidaDto>(`${RECOGIDA}/novedades/${encodeURIComponent(id)}/resolver`, cuerpo),
  itemsDeOt: (otId: string) => api.get<ItemOtDto[]>(`${RECOGIDA}/ots/${encodeURIComponent(otId)}/items`),
  // Épica #15055, B2 (ADR-0064): el muro de la cuenta. Los tres son POST: la placa y los filtros van en el cuerpo.
  buscarMuroCuenta: (cuerpo: BuscarMuroCuentaCuerpo) => api.post<MuroCuentaDto>(`${RECOGIDA}/muro/buscar`, cuerpo),
  agregarACuenta: (cuerpo: AgregarACuentaCuerpo) => api.post<AgregarACuentaDto>(`${RECOGIDA}/muro/agregar`, cuerpo),
  quitarDeCuenta: (cuerpo: QuitarDeCuentaCuerpo) => api.post<QuitarDeCuentaDto>(`${RECOGIDA}/muro/quitar`, cuerpo),
};
