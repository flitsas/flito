// Épica #14596 (Bloque 3): ¿el trámite admite soportes de SOAT e impuestos?
//
// Regla: SOAT e impuestos admiten solicitar y cargar soportes desde «Asignado» en adelante —asignado,
// entregado, aprobado—. Anulado y rechazado NO admiten soportes. El DERECHO no cambia: sigue solo en
// Aprobado (`FLIT_ESTADOS_CON_DERECHO` en flito-derechos.service.ts). La compuerta de Entrega exige
// Asignado y NO usa este predicado.
//
// Lista blanca, no de exclusión: `flitEstado` es texto libre con catálogo abierto, así que un estado
// nuevo o no previsto queda fuera hasta decidirlo. Anulado y rechazado quedan fuera por omisión; los
// tests lo fijan explícitamente.
//
// Predicado único: lo usan el sync de FLIT 1 (`flito-sync.service.ts`), el de FLIT 2
// (`flit2-lectura.service.ts`), el arranque tras guardar (`arrancar-tramite-guardado.ts`) y el campo
// `habilitaSoportes` de la API de trámites. El campo `asignado` NO cambia: sigue siendo solo «Asignado»
// y es la compuerta de Entrega en la web (`esAccionable`).

export const ESTADOS_FLIT_CON_SOPORTES = ['asignado', 'entregado', 'aprobado'] as const;

/** ¿El estado FLIT habilita soportes de SOAT/impuestos? Null o vacío = no. Normaliza con trim y minúsculas. */
export function habilitaSoportes(estadoFlit: string | null | undefined): boolean {
  const normalizado = (estadoFlit ?? '').trim().toLowerCase();
  return (ESTADOS_FLIT_CON_SOPORTES as readonly string[]).includes(normalizado);
}
