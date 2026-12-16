// Épica #15055 B3 PR 2 (ADR-0065) — cliente y copy del «Mes del proveedor». Solo lectura: cobrado a clientes.
// Diseño: `docs/ux/logistica-viajes-mes-proveedor-15055-slim.md` §7. Todo pasa por `api.post` (regla 8).
import type { BuscarMesProveedorCuerpo, LineaMesProveedorDto, MesProveedorDto } from '@operaciones/shared-types';
import { ApiError, api } from './api';
import { etiquetaPeriodo, periodoActual, ultimosPeriodos } from './bolsas';
import { diaBogota, horaBogota } from './recogidaHoy';

export const RUTA_MES_BUSCAR = '/flito/logistica/viajes/mes/buscar';

export const buscarMesProveedor = (cuerpo: BuscarMesProveedorCuerpo) =>
  api.post<MesProveedorDto>(RUTA_MES_BUSCAR, cuerpo);

export const MESES_SELECTOR = ultimosPeriodos(12);
export const mesActual = periodoActual;

/** «Diciembre de 2026» (selector). */
export const etiquetaMes = (yyyyMm: string): string => {
  const e = etiquetaPeriodo(yyyyMm);
  return e ? e.charAt(0).toUpperCase() + e.slice(1) : yyyyMm;
};

/** «diciembre de 2026» (títulos de grupo). */
export const mesEnTitulo = (yyyyMm: string): string => etiquetaPeriodo(yyyyMm) || yyyyMm;

const MESES_PIE = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'] as const;

/** «15 dic 2026, 10:32 a. m.» (pie de cifras). */
export function cifrasDel(iso: string): string {
  const dia = diaBogota(iso);
  if (!dia) return '';
  const [, m, d] = dia.split('-').map(Number);
  const mes = MESES_PIE[(m ?? 1) - 1] ?? '';
  return `${d} ${mes} ${dia.slice(0, 4)}, ${horaBogota(iso)}`;
}

export const TEXTO_NO_SE_COBRA: Record<NonNullable<LineaMesProveedorDto['noSeCobra']>, string> = {
  cliente_gestiona: 'El cliente gestiona la logística',
  tramite_anulado: 'El trámite se anuló',
  fuera_de_liquidacion: 'El trámite se liquidó sin este viaje',
};

export const ERROR_MES = 'No pudimos cargar el mes. Revise la conexión e intente de nuevo.';
export const SIN_PROVEEDORES = 'No hay proveedores de logística.';

export function errorDeMes(err: unknown): { mensaje: string; reintentable: boolean; sinAcceso: boolean } {
  if (err instanceof ApiError && err.status === 403) {
    return { mensaje: 'No tiene permiso para ver el mes del proveedor.', reintentable: false, sinAcceso: true };
  }
  return { mensaje: ERROR_MES, reintentable: true, sinAcceso: false };
}

export const etiquetaProveedor = (p: { nombre: string; activo: boolean }) =>
  (p.activo ? p.nombre : `${p.nombre} (inactivo)`);

export const paginasDeMes = (d: Pick<MesProveedorDto, 'cantidad' | 'porPagina'>) =>
  Math.max(1, Math.ceil(d.cantidad / d.porPagina));
