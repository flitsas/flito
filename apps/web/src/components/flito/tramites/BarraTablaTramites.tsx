// FLITO — Gestión Trámites: barra de LOTE de la tabla (Épica #14707, bloque 4; UX §5.2 y §5.5; ajustes 14707).
//
// Solo existe con selección (decisión de David, ajustes 14707): sin selección no se pinta nada sobre la tabla
// —el conteo va junto a la paginación y «Columnas»/«Orden» en la cabecera de Filtros—. Con selección es sticky y
// opaca: «n seleccionados», las acciones de lote con su conteo accionable (HU #11910) y «Limpiar selección».
// Épica #14782 (ADR-0057): «Entregar» se retiró y, desde el PR3, el lote para FLIT 2 se genera en el módulo «Entregas a
// FLIT 2», no aquí: la barra queda con Solicitar SOAT / Impuestos / ambos, la descarga y «Limpiar selección». Sin
// `aria-label` en las acciones: el nombre accesible es el texto visible (UX §5.2, WCAG 2.5.3).
import type { ReactNode } from 'react';
import GradientButton from '../../flit/GradientButton';

interface Seleccion {
  n: number;
  /** Bug #15126: marcadas que no están en la página visible (otra página o fuera del filtro actual). */
  fuera?: number;
  /** Marcadas que admiten «Solicitar …» (SOAT/impuestos: estado que habilita soportes). */
  nSoportes: number;
  /** De esas, las que no excluye la condición del impuesto (`impuestoExcluidoPorCondicion`, Épica #14713). */
  nImpuestos: number;
  puedePedirSoat: boolean;
  enProceso: boolean;
  onSolicitarSoat: () => void;
  onSolicitarImpuestos: () => void;
  onSolicitarAmbos: () => void;
  /** «Descargar soportes (n)»: el componente del ZIP, que sí aplica a todas las marcadas. */
  descargar: ReactNode;
  onLimpiar: () => void;
}

export default function BarraTablaTramites({ seleccion }: {
  /** Sin selección (`null` o `n = 0`) la barra no existe. */
  seleccion: Seleccion | null;
}) {
  if (!seleccion || seleccion.n <= 0) return null;
  const { n, nSoportes, nImpuestos, fuera = 0 } = seleccion;
  const admiten = (k: number) => (k === 1 ? 'admite' : 'admiten');
  // `(2)` sin desajuste y `(2 de 3)` con él: el número va DENTRO del nombre accesible.
  const cuentaDe = (k: number) => (k < n ? `${k} de ${n}` : `${k}`);
  const cuentaSoportes = cuentaDe(nSoportes);
  const cuentaImpuestos = cuentaDe(nImpuestos);
  const desajusteSoportes = nSoportes < n || nImpuestos < nSoportes;
  return (
    <div className="barra-tabla" data-modo="seleccion" data-testid="barra-tabla">
      <div className="barra-tabla__fila">
        <span className="barra-tabla__cuenta">{n} {n === 1 ? 'seleccionado' : 'seleccionados'}{fuera > 0 && ` · ${fuera} en otras páginas`}</span>
        {/* En teléfono (<sm) una columna: con «(k de n)» la rejilla de 2 del kit partía el rótulo en 2–3 líneas y la
            barra quedaba con tres alturas. A una columna cada acción cabe en una línea, todas a la misma altura. */}
        <div className="barra-tabla__acciones max-sm:grid-cols-1">
          {/* Si en lo marcado no hay ninguna que admita una acción, no se pinta: un botón que no puede actuar es peor que su ausencia. */}
          {nSoportes > 0 && (
            <>
              {seleccion.puedePedirSoat && <GradientButton variant="secondary" size="sm" disabled={seleccion.enProceso} onClick={seleccion.onSolicitarSoat}>Solicitar SOAT ({cuentaSoportes})</GradientButton>}
              {nImpuestos > 0 && <GradientButton variant="secondary" size="sm" disabled={seleccion.enProceso} onClick={seleccion.onSolicitarImpuestos}>Solicitar Impuestos ({cuentaImpuestos})</GradientButton>}
              {seleccion.puedePedirSoat && <GradientButton variant="secondary" size="sm" disabled={seleccion.enProceso} onClick={seleccion.onSolicitarAmbos}>Solicitar ambos ({cuentaSoportes})</GradientButton>}
            </>
          )}
          {seleccion.descargar}
        </div>
        <div className="barra-tabla__der">
          <GradientButton type="button" variant="ghost" size="sm" onClick={seleccion.onLimpiar}>Limpiar selección</GradientButton>
        </div>
      </div>
      {desajusteSoportes && (
        <p className="barra-tabla__desajuste">
          {nImpuestos === nSoportes
            ? <>De las {n} filas marcadas, {nSoportes} {admiten(nSoportes)} solicitar SOAT o impuestos.</>
            : <>De las {n} filas marcadas, {nSoportes} {admiten(nSoportes)} SOAT y {nImpuestos} {admiten(nImpuestos)} impuestos.</>}
          {' '}Descargar soportes usa las {n}.
        </p>
      )}
    </div>
  );
}
