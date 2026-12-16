// Selección de filas que SOBREVIVE a paginar, buscar y filtrar (Bug #15126).
//
// Antes cada cola (SOAT, impuestos) guardaba un `Set<string>` de ids y lo vaciaba en el mismo efecto
// que pide la página: marcar 3 filas, pasar a la página 2 y volver dejaba cero marcadas, y era
// imposible armar un lote que cruzara páginas.
//
// **Guarda las FILAS, no solo los ids.** Lo que la barra decide —qué se puede enviar, qué trae
// comprobante, cuántas placas hay— se deriva del contenido de la fila (estado, tipo…), y las filas de
// otras páginas ya no están en la lista visible. Con solo ids, una marca hecha en la página 1 sería
// invisible para la barra desde la página 2.
//
// Es genérico a propósito: SOAT, impuestos y Trámites lo comparten. Quien lo use pasa un `idDe`
// ESTABLE (una función de módulo, no una flecha en línea) para que los callbacks no cambien de
// identidad en cada render.
//
// Límite: no existe «seleccionar todas las páginas». Cada acción masiva tiene un tope en el servidor
// (el ZIP, 300 registros) y una selección sin techo acabaría en un error que el usuario no puede
// anticipar; por eso `marcarPagina` y `alternar` paran en `limite` y lo dicen (`excedido`).

import { useCallback, useMemo, useState } from 'react';

/** Tope por defecto de filas marcadas a la vez. Cada pantalla pasa el suyo (el del ZIP del servidor). */
export const LIMITE_SELECCION_PREDETERMINADO = 200;

interface Estado<T> {
  mapa: ReadonlyMap<string, T>;
  /** `true` si el último intento de marcar dejó filas fuera por llegar al límite. */
  excedido: boolean;
}

export interface SeleccionFilas<T> {
  /** Las filas marcadas, en el orden en que se marcaron (incluye las de otras páginas). */
  filas: T[];
  ids: string[];
  size: number;
  limite: number;
  /** Un intento de marcar no cupo en `limite`: hay filas que el usuario quiso marcar y no quedaron. */
  excedido: boolean;
  tiene: (id: string) => boolean;
  alternar: (fila: T) => void;
  /** Marca las filas de la página visible; respeta `limite` y marca `excedido` si alguna no cupo. */
  marcarPagina: (filasPagina: readonly T[]) => void;
  /** Desmarca solo las filas de la página visible; las de otras páginas se conservan. */
  quitarPagina: (filasPagina: readonly T[]) => void;
  /** Todas las filas de la página visible están marcadas (y hay al menos una). */
  todasEnPagina: (filasPagina: readonly T[]) => boolean;
  /** Cuántas marcadas NO están en la página visible (otra página o fuera del filtro actual). */
  fueraDePagina: (filasPagina: readonly T[]) => number;
  limpiar: () => void;
  /**
   * Refresca las filas guardadas que reaparecen en la página visible tras recargar la cola: el
   * estado de una fila marcada pudo cambiar (de Pendiente a Solicitado) y la barra decide por él.
   * No hace nada —y no provoca un render— si no hay nada que refrescar.
   */
  reconciliar: (filasPagina: readonly T[]) => void;
}

const VACIO = { mapa: new Map<string, never>(), excedido: false } as const;

export function useSeleccionFilas<T>(
  { idDe, limite = LIMITE_SELECCION_PREDETERMINADO }: { idDe: (fila: T) => string; limite?: number },
): SeleccionFilas<T> {
  const [estado, setEstado] = useState<Estado<T>>(VACIO);
  const { mapa, excedido } = estado;

  const tiene = useCallback((id: string) => mapa.has(id), [mapa]);

  const alternar = useCallback((fila: T) => {
    const id = idDe(fila);
    setEstado((prev) => {
      if (prev.mapa.has(id)) {
        const n = new Map(prev.mapa); n.delete(id);
        return { mapa: n, excedido: false };
      }
      if (prev.mapa.size >= limite) return prev.excedido ? prev : { mapa: prev.mapa, excedido: true };
      const n = new Map(prev.mapa); n.set(id, fila);
      return { mapa: n, excedido: false };
    });
  }, [idDe, limite]);

  const marcarPagina = useCallback((filasPagina: readonly T[]) => {
    setEstado((prev) => {
      const n = new Map(prev.mapa);
      let truncado = false;
      for (const f of filasPagina) {
        const id = idDe(f);
        if (n.has(id)) continue;
        if (n.size >= limite) { truncado = true; break; }
        n.set(id, f);
      }
      if (n.size === prev.mapa.size && truncado === prev.excedido) return prev;
      return { mapa: n, excedido: truncado };
    });
  }, [idDe, limite]);

  const quitarPagina = useCallback((filasPagina: readonly T[]) => {
    setEstado((prev) => {
      const n = new Map(prev.mapa);
      for (const f of filasPagina) n.delete(idDe(f));
      if (n.size === prev.mapa.size && !prev.excedido) return prev;
      return { mapa: n, excedido: false };
    });
  }, [idDe]);

  const todasEnPagina = useCallback(
    (filasPagina: readonly T[]) => filasPagina.length > 0 && filasPagina.every((f) => mapa.has(idDe(f))),
    [mapa, idDe],
  );

  const fueraDePagina = useCallback((filasPagina: readonly T[]) => {
    let enPagina = 0;
    for (const f of filasPagina) if (mapa.has(idDe(f))) enPagina += 1;
    return mapa.size - enPagina;
  }, [mapa, idDe]);

  const limpiar = useCallback(() => {
    setEstado((prev) => (prev.mapa.size === 0 && !prev.excedido ? prev : VACIO));
  }, []);

  const reconciliar = useCallback((filasPagina: readonly T[]) => {
    setEstado((prev) => {
      let n: Map<string, T> | null = null;
      for (const f of filasPagina) {
        const id = idDe(f);
        if (prev.mapa.has(id) && prev.mapa.get(id) !== f) {
          n ??= new Map(prev.mapa);
          n.set(id, f);
        }
      }
      return n ? { mapa: n, excedido: prev.excedido } : prev;
    });
  }, [idDe]);

  const filas = useMemo(() => [...mapa.values()], [mapa]);
  const ids = useMemo(() => [...mapa.keys()], [mapa]);

  return {
    filas, ids, size: mapa.size, limite, excedido,
    tiene, alternar, marcarPagina, quitarPagina, todasEnPagina, fueraDePagina, limpiar, reconciliar,
  };
}
