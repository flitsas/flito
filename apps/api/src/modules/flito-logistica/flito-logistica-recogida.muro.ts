// Épica #15055, B2 (ADR-0064) — El muro de la cuenta de logística: qué trámites Entregado y Aprobado entran a la cuenta, y
// «Agregar a la cuenta» / «Quitar de la cuenta» por trámite. Contrato: `@operaciones/shared-types`
// (`flito-logistica-recogida.ts`). La ruta (`flito-logistica-recogida.routes.ts`) valida, traduce los errores y audita.
//
// STUB de B2-0 (contract-first): las firmas son las definitivas; B2-A reemplaza los cuerpos.
import type { AgregarACuentaDto, FiltroMuroCuenta, MuroCuentaDto, QuitarDeCuentaDto, VentanaMuroDias } from '@operaciones/shared-types';
import { LogisticaError, type LogisticaCtx } from './flito-logistica.base.js';

/** `BuscarMuroCuentaCuerpo` ya validado, con sus defectos puestos. Con `placa` (normalizada) la ventana se ignora. */
export interface CriteriosMuro {
  filtro: FiltroMuroCuenta;
  ventanaDias: VentanaMuroDias;
  placa?: string;
  pagina: number;
}

const sinImplementar = () => new LogisticaError('El muro de la cuenta todavía no está disponible.', 501, undefined, 'NO_IMPLEMENTADO');

/** Una página del muro, con las cifras de las pastillas. Sin alcance por enlace: la ruta solo deja pasar a usuarios sin enlace. */
export async function muroCuenta(_criterios: CriteriosMuro): Promise<MuroCuentaDto> {
  throw sinImplementar();
}

/**
 * Agrega a la cuenta el trámite de esa placa (normalizada), sin ventana de días. Lanza `SinTramiteError`,
 * `VariosTramitesError` (varios agregables y sin `tramiteId`) y `NoAgregableError`.
 */
export async function agregarACuenta(_placa: string, _tramiteId: string | undefined, _ctx: LogisticaCtx): Promise<AgregarACuentaDto> {
  throw sinImplementar();
}

/** Revoca el agregado vivo del trámite. Lanza `NoAgregadaError` y `EnRecogidaError`. */
export async function quitarDeCuenta(_tramiteId: string, _ctx: LogisticaCtx): Promise<QuitarDeCuentaDto> {
  throw sinImplementar();
}
