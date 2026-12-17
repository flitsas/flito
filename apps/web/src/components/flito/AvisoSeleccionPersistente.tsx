// Aviso de la barra de selección cuando la selección cruza páginas o filtros (Bug #15126).
//
// La selección sobrevive a paginar, buscar y filtrar (`useSeleccionFilas`), así que la barra puede
// actuar sobre filas que el usuario ya no ve. Esa distancia entre «lo que veo» y «sobre lo que va a
// actuar la acción» es justo lo que hay que decir SIEMPRE, no solo cuando algo falla: un envío que
// lleva 8 filas de otras páginas sin avisar es el mismo descarte silencioso que la HU 11910 ya cerró
// para los estados.
//
// Región `role="status"` montada siempre y vacía mientras no hay nada que decir (`empty:hidden`): una
// región que aparece ya con texto no la anuncian todos los lectores de pantalla.

/** «1 marcada en otras páginas…» / «8 marcadas en otras páginas…». */
export function fraseFueraDePagina(fuera: number): string {
  const cuantas = fuera === 1 ? '1 marcada' : `${fuera} marcadas`;
  return `${cuantas} en otras páginas o fuera del filtro actual. Las acciones de esta barra también las incluyen.`;
}

/** Cuando una selección no cupo en el tope de la acción masiva. */
export function fraseSeleccionExcedida(limite: number): string {
  return `Se pueden marcar como máximo ${limite} filas a la vez: las que faltaban no se agregaron. `
    + 'Ejecute la acción con estas y siga con el resto.';
}

export default function AvisoSeleccionPersistente({ fuera, excedido, limite, className = 'mt-2' }: {
  /** Marcadas que no están en la página visible (`useSeleccionFilas().fueraDePagina`). */
  fuera: number;
  excedido: boolean;
  limite: number;
  className?: string;
}) {
  return (
    <p role="status" className={`${className} text-sm text-[color:var(--color-text-secondary)] empty:hidden`}>
      {fuera > 0 && <span className="block">{fraseFueraDePagina(fuera)}</span>}
      {excedido && <span className="block">{fraseSeleccionExcedida(limite)}</span>}
    </p>
  );
}
