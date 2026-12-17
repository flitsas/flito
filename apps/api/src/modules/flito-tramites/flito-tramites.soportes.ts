// Épica #14596 (Bloque 3) · Bug #15126: ¿el trámite admite soportes de SOAT e impuestos?
//
// Regla (Bug #15126, decisión del humano): el ARRANQUE automático y la SOLICITUD de SOAT e impuestos ocurren
// SOLO en «Asignado». Entregado y Aprobado ya no cuentan: un registro nuevo nunca nace allí, y lo que quedó
// pendiente sin gestión se retira por migración. El DERECHO no cambia: sigue solo en Aprobado
// (`FLIT_ESTADOS_CON_DERECHO` en flito-derechos.service.ts). La compuerta de Entrega exige Asignado y NO usa este
// predicado.
//
// Contingencia: la CARGA MANUAL del comprobante (SOAT o impuesto ya pagado, sin pasar por pendiente ni solicitud)
// sí se admite en Asignado, Entregado y Aprobado (`admiteCargaSoportes`). Es una vía de excepción, no la solicitud.
//
// Lista blanca, no de exclusión: `flitEstado` es texto libre con catálogo abierto, así que un estado
// nuevo o no previsto queda fuera hasta decidirlo. Anulado y rechazado quedan fuera por omisión; los
// tests lo fijan explícitamente.
//
// Predicado único: lo usan el sync de FLIT 1 (`flito-sync.service.ts`), el de FLIT 2
// (`flit2-lectura.service.ts`), el arranque tras guardar (`arrancar-tramite-guardado.ts`), el retiro de
// pendientes (`retirar-pendientes-autogestion.ts`), el gate de solicitud/envío y el campo `habilitaSoportes` de
// la API de trámites. El campo `asignado` NO cambia: sigue siendo solo «Asignado» y es la compuerta de Entrega
// en la web (`esAccionable`).

/** Estados FLIT en los que SOAT e impuestos se arrancan y se solicitan (Bug #15126: solo Asignado). */
export const ESTADOS_FLIT_CON_SOPORTES = ['asignado'] as const;

/** Estados FLIT que admiten la CARGA MANUAL de contingencia del comprobante (Bug #15126): Asignado, Entregado, Aprobado. */
export const ESTADOS_FLIT_ADMITEN_CARGA = ['asignado', 'entregado', 'aprobado'] as const;

function normalizar(estadoFlit: string | null | undefined): string {
  return (estadoFlit ?? '').trim().toLowerCase();
}

/** ¿El estado FLIT habilita arrancar/solicitar SOAT e impuestos? Null o vacío = no. Normaliza con trim y minúsculas. */
export function habilitaSoportes(estadoFlit: string | null | undefined): boolean {
  return (ESTADOS_FLIT_CON_SOPORTES as readonly string[]).includes(normalizar(estadoFlit));
}

/** ¿El estado FLIT admite la carga manual de contingencia? Null o vacío = no. Normaliza con trim y minúsculas. */
export function admiteCargaSoportes(estadoFlit: string | null | undefined): boolean {
  return (ESTADOS_FLIT_ADMITEN_CARGA as readonly string[]).includes(normalizar(estadoFlit));
}
