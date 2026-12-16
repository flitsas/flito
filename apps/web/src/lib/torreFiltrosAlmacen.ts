// Torre de Control (Épica #14590) — claves de `sessionStorage` de la Torre y su barrido al cerrar sesión.
//
// Separado de `torreFiltros.ts` por el presupuesto de `check:bundle`: `auth.tsx` importa este archivo y todo lo que
// importa viaja en el chunk de /login. Aquí va solo lo que necesita el cierre de sesión; la lectura, validación y
// escritura de los filtros siguen en `torreFiltros.ts` (que reexporta esto) y viajan en el chunk de la Torre.
// Sin dependencias en tiempo de ejecución.

export const CLAVE_FILTROS_TORRE = 'flito-torre-filtros';
/** Fila de vista del Explorador (Top N, Absoluto/%, Comparar): sin PII, también solo en sessionStorage. */
export const CLAVE_VISTA_TORRE = 'flito-torre-vista';

/** Cierre de sesión: los filtros de un usuario no los hereda el siguiente en la misma pestaña. */
export function limpiarFiltrosTorre(): void {
  try {
    sessionStorage.removeItem(CLAVE_FILTROS_TORRE);
    sessionStorage.removeItem(CLAVE_VISTA_TORRE);
  } catch { /* nada que barrer */ }
}
