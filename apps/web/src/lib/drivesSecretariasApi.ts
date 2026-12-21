import type {
  AutomaticoDriveBody, BuscarArchivosDriveBody, CrearConexionDriveBody, DriveArchivoDetalleDto, DriveConexionDto,
  DriveCredencialesOnedriveBody, DriveProbarResultadoDto, DriveProcesarResultadoDto, DriveResolverEnlaceResultadoDto,
  EditarConexionDriveBody, ExclusionCarpetaDriveBody, ProcesarArchivoDriveBody, RespuestaBuscarArchivosDrive,
  RespuestaCarpetasExcluidasDrive, RespuestaConexionesDrive, RespuestaExclusionCarpetaDrive, RespuestaHistorialDrive,
  ResolverEnlaceDriveBody,
} from '@operaciones/shared-types';
import { api } from './api';

// Épica #15149 (ADR-0067) — Drives y secretarías. Módulo aparte (no en `api.ts`, que ya es muy grande): solo lo carga la
// página lazy. Ningún DTO de salida trae credenciales; los secretos de un alta/edición viajan en el CUERPO (nunca en
// la URL) y la SPA los suelta apenas responde el servidor.
const BASE = '/flito/drives-secretarias';
const id = (conexionId: string) => `${BASE}/conexiones/${encodeURIComponent(conexionId)}`;

export const drivesSecretariasApi = {
  conexiones: (incluirDesactivadas = false) =>
    api.get<RespuestaConexionesDrive>(`${BASE}/conexiones${incluirDesactivadas ? '?incluirDesactivadas=1' : ''}`),
  crear: (body: CrearConexionDriveBody) => api.post<DriveConexionDto>(`${BASE}/conexiones`, body),
  editar: (conexionId: string, body: EditarConexionDriveBody) => api.patch<DriveConexionDto>(id(conexionId), body),
  desactivar: (conexionId: string) => api.post<DriveConexionDto>(`${id(conexionId)}/desactivar`, {}),
  reactivar: (conexionId: string) => api.post<DriveConexionDto>(`${id(conexionId)}/reactivar`, {}),
  /**
   * OneDrive, antes de guardar: URL → site/drive/item.
   * Con `credenciales` (alta propias) el backend resuelve con esa app; sin ellas, identidad FLITO.
   * Las claves van en el CUERPO, nunca en query/URL.
   */
  resolverEnlace: (url: string, credenciales?: DriveCredencialesOnedriveBody) => {
    const body: ResolverEnlaceDriveBody = credenciales ? { url, credenciales } : { url };
    return api.post<DriveResolverEnlaceResultadoDto>(`${BASE}/conexiones/resolver-enlace`, body);
  },
  /** OneDrive sobre una conexión existente (usa SU identidad, también si son credenciales propias). */
  resolverEnlaceDe: (conexionId: string, url: string) =>
    api.post<DriveResolverEnlaceResultadoDto>(`${id(conexionId)}/resolver-enlace`, { url } satisfies ResolverEnlaceDriveBody),
  probar: (conexionId: string) => api.post<DriveProbarResultadoDto>(`${id(conexionId)}/probar`, {}),
  /**
   * Una carpeta (sin `carpetaId` = raíz): migas, subcarpetas y una página de sus PDF. El término de búsqueda puede llevar
   * placa o cédula: viaja en el CUERPO, nunca en la URL (AGENTS §14).
   */
  buscarArchivos: (conexionId: string, body: BuscarArchivosDriveBody) =>
    api.post<RespuestaBuscarArchivosDrive>(`${id(conexionId)}/archivos/buscar`, body),
  /** Subcarpetas que el automático no lee (para el resumen «No lee: …» del bloque Automático). */
  carpetasExcluidas: (conexionId: string) =>
    api.get<RespuestaCarpetasExcluidasDrive>(`${id(conexionId)}/carpetas/excluidas`),
  /** Excluye o vuelve a incluir una subcarpeta en el automático (la raíz no: 400 `CARPETA_RAIZ`). */
  exclusionCarpeta: (conexionId: string, carpetaId: string, excluida: boolean) =>
    api.put<RespuestaExclusionCarpetaDrive>(
      `${id(conexionId)}/carpetas/${encodeURIComponent(carpetaId)}/exclusion`, { excluida } satisfies ExclusionCarpetaDriveBody,
    ),
  historial: (conexionId: string, limite: number, desde: number) =>
    api.get<RespuestaHistorialDrive>(`${id(conexionId)}/historial?limite=${limite}&desde=${desde}`),
  detalleArchivo: (conexionId: string, archivoId: string) =>
    api.get<DriveArchivoDetalleDto>(`${id(conexionId)}/historial/${encodeURIComponent(archivoId)}`),
  procesar: (conexionId: string, body: ProcesarArchivoDriveBody) =>
    api.post<DriveProcesarResultadoDto>(`${id(conexionId)}/procesar`, body),
  automatico: (conexionId: string, body: AutomaticoDriveBody) => api.patch<DriveConexionDto>(`${id(conexionId)}/automatico`, body),
};
