import type {
  BuscarComprobantesBodyDto, ConceptoCosto, ListaComprobantesDto, ReclasificarPreviewDto,
  ResultadoMasivoComprobantesDto, ResultadoReclasificarDto,
} from '@operaciones/shared-types';
import { api } from './api';

// Módulo aparte (no en `api.ts`): solo lo cargan las vistas lazy de comprobantes y así no engorda el
// chunk de entrada (presupuesto de /login).
// ── Comprobantes: búsqueda por body y reclasificación (Bug #15068) ───────────────────────────────
// La placa es PII: `buscar` viaja por POST (nunca en la query ni en la URL de la página).
export const comprobantesApi = {
  buscar: (body: BuscarComprobantesBodyDto) =>
    api.post<ListaComprobantesDto>('/flito/comprobantes/buscar', body),
  aplicarMasivo: (ids: string[], concepto?: ConceptoCosto) =>
    api.post<ResultadoMasivoComprobantesDto>(
      '/flito/comprobantes/aplicar-masivo', concepto ? { ids, concepto } : { ids }),
  reclasificarPreview: (ids: string[], concepto: ConceptoCosto) =>
    api.post<ReclasificarPreviewDto>('/flito/comprobantes/reclasificar-preview', { ids, concepto }),
  reclasificar: (ids: string[], concepto: ConceptoCosto) =>
    api.post<ResultadoReclasificarDto>('/flito/comprobantes/reclasificar', { ids, concepto }),
};
