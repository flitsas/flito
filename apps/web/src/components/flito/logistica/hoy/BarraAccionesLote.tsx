// Épica #15021 (bloque 1) — barra de LOTE de «Hoy»: patrón `.barra-tabla` de `BarraTablaTramites` (sticky y opaca; solo
// existe con selección). «Mandar a recoger (N)» es la primaria y abre DIRECTAMENTE la modal del mensajero (un clic).
// Cada acción dice a cuántos aplica: «(3)» o «(3 de 4)» si lo marcado mezcla bloques o incluye bloqueados; la que no
// aplica no se pinta (diseño §3.7, `accionesAplicables`). No hay acción de quitar: deseleccionar es dejarlo para otro
// envío (decisión de David).
import GradientButton from '../../../flit/GradientButton';
import { lista, plural } from '../../../../lib/recogidaHoy';

export interface ConteoLote {
  /** Total marcado en la página. */
  n: number;
  /** Pendientes que se pueden mandar a recoger. */
  enviables: number;
  /** Pendientes bloqueados (sin proveedor o sin organismo). */
  bloqueados: number;
  /** De los bloqueados, los que no tienen organismo: ninguna acción les aplica. */
  sinOrganismo: number;
  correo: number;
  cliente: number;
  /** A cuántos aplica cada acción. */
  alCliente: number;
  alCorreo: number;
  volver: number;
}

/** Selector de la primaria: destino del foco al cerrar la modal del mensajero. */
export const SELECTOR_MANDAR = '[data-accion-lote="enviar"]';

function lineaDesajuste(c: ConteoLote): string {
  const partes = [
    c.enviables ? plural(c.enviables, 'pendiente', 'pendientes') : '',
    c.bloqueados ? plural(c.bloqueados, 'bloqueado', 'bloqueados') : '',
    c.correo ? `${c.correo} por correo` : '',
    c.cliente ? `${c.cliente} del cliente` : '',
  ].filter(Boolean);
  const hasta = c.sinOrganismo === 0 ? 'su compañía tenga proveedor de logística'
    : c.sinOrganismo === c.bloqueados ? 'su trámite tenga organismo' : 'se resuelva su bloqueo';
  if (partes.length > 1) {
    const losBloqueados = c.bloqueados === 1 ? 'el bloqueado no se puede' : 'los bloqueados no se pueden';
    return `De los ${c.n} marcados: ${lista(partes)}. Cada acción dice a cuántos aplica${c.bloqueados ? `; ${losBloqueados} mandar a recoger` : ''}.`;
  }
  if (!c.bloqueados) return '';
  return c.n === 1
    ? `El marcado está bloqueado: no se puede mandar a recoger hasta que ${hasta}.`
    : `Los ${c.n} marcados están bloqueados: no se pueden mandar a recoger hasta que ${hasta}.`;
}

export default function BarraAccionesLote({ conteo, visibles, ocupado, onEnviar, onCliente, onCorreo, onVolver, onSeleccionarVisibles, onLimpiar }: {
  conteo: ConteoLote;
  /** Documentos de la lista que se ven y, de ellos, cuántos faltan por marcar (para «Seleccionar los N»). */
  visibles: { total: number; faltan: number };
  ocupado: boolean;
  onEnviar: () => void;
  onCliente: () => void;
  onCorreo: () => void;
  onVolver: () => void;
  onSeleccionarVisibles: () => void;
  onLimpiar: () => void;
}) {
  const c = conteo;
  const cuenta = (k: number) => (k < c.n ? `${k} de ${c.n}` : `${k}`);
  const desajuste = lineaDesajuste(c);
  return (
    <div className="barra-tabla" data-modo="seleccion" data-testid="barra-lote">
      <div className="barra-tabla__fila">
        <span className="barra-tabla__cuenta outline-none" data-foco="lista" tabIndex={-1} aria-live="polite">
          {plural(c.n, 'seleccionado', 'seleccionados')}
        </span>
        <div className="barra-tabla__acciones max-sm:grid-cols-1">
          {c.enviables > 0 && (
            <GradientButton variant="primary" size="sm" className="barra-tabla__primaria" data-accion-lote="enviar" disabled={ocupado} onClick={onEnviar}>
              Mandar a recoger ({cuenta(c.enviables)})
            </GradientButton>
          )}
          {c.alCliente > 0 && (
            <GradientButton variant="secondary" size="sm" disabled={ocupado} onClick={onCliente}>
              Lo gestiona el cliente ({cuenta(c.alCliente)})
            </GradientButton>
          )}
          {c.alCorreo > 0 && (
            <GradientButton variant="secondary" size="sm" disabled={ocupado} onClick={onCorreo}>
              Llega por correo a FLIT ({cuenta(c.alCorreo)})
            </GradientButton>
          )}
          {c.volver > 0 && (
            <GradientButton variant="secondary" size="sm" disabled={ocupado} onClick={onVolver}>
              Volver a pendientes ({cuenta(c.volver)})
            </GradientButton>
          )}
        </div>
        <div className="barra-tabla__der">
          {visibles.faltan > 0 && (
            <GradientButton type="button" variant="ghost" size="sm" disabled={ocupado} onClick={onSeleccionarVisibles}>
              Seleccionar los {visibles.total}
            </GradientButton>
          )}
          <GradientButton type="button" variant="ghost" size="sm" disabled={ocupado} onClick={onLimpiar}>Limpiar selección</GradientButton>
        </div>
      </div>
      {desajuste && <p className="barra-tabla__desajuste">{desajuste}</p>}
    </div>
  );
}
