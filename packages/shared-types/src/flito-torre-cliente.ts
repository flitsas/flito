// Torre de control por cliente con enlace sin login (Épica #14682, ADR-0058). Bloque B1: contrato de administración
// del enlace (`/api/flito/torre-cliente/companias/:clienteId/enlace`). El contrato público llega en B2.

/** Estado del enlace público de la torre de un cliente, tal como lo ve el Administrador. */
export interface EnlaceTorreClienteDto {
  clienteId: number;
  existe: boolean;
  activa: boolean;
  /** `${PUBLIC_URL}/torre-cliente#<token>`; null si no existe. */
  url: string | null;
  creadoEn: string | null;
  actualizadoEn: string | null;
  regeneradoEn: string | null;
  /** Informativo para el admin: la cabeza incluye a sus hijas (ADR-0054). */
  alcance: { esCabeza: boolean; companias: number };
}
