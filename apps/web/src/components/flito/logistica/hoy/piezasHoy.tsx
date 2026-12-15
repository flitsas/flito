// Épica #15021 (bloque 1) — piezas compartidas de la pestaña «Hoy» de Logística. Solo composición del kit
// `components/flit/`: ni colores ni componentes nuevos (spec UX `docs/ux/logistica-recogida-dia-15021-slim.md`).
import type { ReactNode } from 'react';
import type { DocumentoHoyDto, OtRecogidaDto } from '@operaciones/shared-types';
import { formatoPlaca } from '../../../flit/Placa';
import StatusChip from '../../../flit/StatusChip';
import { Girador } from '../../../flit/Cargador';
import { plural } from '../../../../lib/recogidaHoy';
import { enFrase, nombreDocumento } from '../../../../lib/documentosRecogida';

export const TINTA_1 = 'text-[color:var(--color-text-primary)]';
export const TINTA_2 = 'text-[color:var(--color-text-secondary)]';
export const ROTULO = `mb-1.5 block text-[0.8125rem] font-semibold ${TINTA_1}`;
/** Título de sección de «Hoy». Va como hijo de un `space-y-*`: sin `mb-0`, que en Tailwind 4 anula la separación del contenedor. */
export const H2_HOY = `mx-0 mt-0 text-base font-semibold ${TINTA_1} outline-none`;

/** Funciones del bloque 1 (diseño §8). Solo deciden qué se PINTA: el servidor niega igual con `exigirFuncion`. */
export const FUNCION_RECOGIDA_VER = 'logistica.recogida.ver';
export const FUNCION_RECOGIDA_OPERAR = 'logistica.recogida.operar';
export const FUNCION_RECOGIDA_ASIGNAR = 'logistica.recogida.asignar';

const placaDe = (d: DocumentoHoyDto) => (d.placa ? formatoPlaca(d.placa) : 'sin placa');

/** «la licencia de ZZA 101» (nombres accesibles y errores). */
// Sin artículo: el nombre viene del catálogo (B1a) y su género no se sabe («licencia de tránsito de ZZA 101»).
export const objetoDoc = (d: DocumentoHoyDto) => `${enFrase(nombreDocumento(d))} de ${placaDe(d)}`;
/** «Licencia de ZZA 101» (toasts). */
export const sujetoDoc = (d: DocumentoHoyDto) => {
  const o = objetoDoc(d);
  return o.charAt(0).toUpperCase() + o.slice(1);
};
/** Nombre accesible del ⋮ de una fila. */
export const accionesDe = (d: DocumentoHoyDto) => `Acciones de ${objetoDoc(d)}`;

/**
 * Espera: «Día 1» · «Día 2» · «Día 3 · alerta» · «Bloqueado · sin proveedor» / «Bloqueado · sin organismo». La palabra
 * va en el texto (el color no carga solo). La alerta la marca el API (`alerta`).
 */
export function ChipEspera({ doc }: { doc: DocumentoHoyDto }) {
  if (doc.situacion === 'bloqueado') {
    return <StatusChip tone="danger">{doc.bloqueo === 'sin_organismo' ? 'Bloqueado · sin organismo' : 'Bloqueado · sin proveedor'}</StatusChip>;
  }
  if (doc.alerta) return <StatusChip tone="danger">Día {doc.dias} · alerta</StatusChip>;
  if (doc.dias <= 1) return <StatusChip tone="neutral">Día 1</StatusChip>;
  return <StatusChip tone="warning">Día {doc.dias}</StatusChip>;
}

/**
 * Bloque 2 [P11]: documentos de una OT. Mientras no empieza son los que esperan (`docs`, o la cifra si la lectura vino
 * truncada); ya empezada, `cifras.esperados` cuenta solo los que faltan por marcar (lo marcado sale del pool), así que el
 * total suma lo marcado.
 */
export function totalOt(ot: OtRecogidaDto, docs: readonly unknown[] = []): number {
  return ot.estado === 'enviada' ? docs.length || ot.cifras.esperados : ot.cifras.esperados + ot.cifras.recogidos + ot.cifras.noEstaba;
}

/** Bloque 2 [P11] (spec §5.3): en qué va la OT. La palabra va en el texto; el tono solo acompaña. */
export function ChipAvance({ ot }: { ot: OtRecogidaDto }) {
  const c = ot.cifras;
  if (ot.estado === 'enviada') return <StatusChip tone="neutral">Por empezar · {c.esperados}</StatusChip>;
  if (ot.estado === 'iniciada') return <StatusChip tone="active">En curso · {c.recogidos + c.noEstaba} de {totalOt(ot)}</StatusChip>;
  if (ot.estado === 'cerrada') {
    const noEstaban = c.noEstaba > 0 ? `, ${plural(c.noEstaba, 'no estaba', 'no estaban')}` : '';
    return <StatusChip tone="success">Cerrada · {plural(c.recogidos, 'recogido', 'recogidos')}{noEstaban}</StatusChip>;
  }
  return <StatusChip tone="draft">Liberada</StatusChip>;
}

/** Dos líneas: la principal y una secundaria en tinta 2. */
export function DosLineas({ arriba, abajo }: { arriba: ReactNode; abajo: ReactNode }) {
  return (
    <span className="block min-w-0">
      <span className="block">{arriba}</span>
      <span className={`block text-xs ${TINTA_2}`}>{abajo}</span>
    </span>
  );
}

/**
 * Épica #15055, B2 (ADR-0064): lo que se sale de lo normal en «Hoy», bajo el trámite. «Entregado» (lo habitual es
 * Aprobado, que no se dice) y «Agregada» (entró a la cuenta a mano desde el muro). Sin ninguna, la fila no cambia.
 */
export function MarcasCuenta({ doc }: { doc: DocumentoHoyDto }) {
  const entregado = doc.estadoFlit === 'entregado';
  if (!entregado && !doc.agregadaACuenta) return null;
  return (
    <span className="mt-1 flex flex-wrap gap-1">
      {entregado && <StatusChip tone="neutral">Entregado</StatusChip>}
      {doc.agregadaACuenta && <StatusChip tone="active">Agregada</StatusChip>}
    </span>
  );
}

/** Celda de acciones mientras el API responde: el ⋮ se sustituye por un girador (la fila no se puede tocar). */
export function CeldaOcupada() {
  return (
    <span className="inline-grid h-8 w-8 place-items-center text-[color:var(--color-action)]" aria-hidden="true">
      <Girador />
    </span>
  );
}

/** Botonera de diálogo: en celular se apila con la primaria arriba (patrón de `MotivoModal`). */
export function Botonera({ children }: { children: ReactNode }) {
  return <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">{children}</div>;
}

/** Esqueleto de ESTA estructura: cabecera, tarjetas de recogidas, tres cifras, barra de filtros y encabezados de grupo. */
export function EsqueletoHoy() {
  return (
    <div role="status" aria-busy="true" aria-label="Cargando las recogidas" data-kit="esqueleto" className="space-y-4">
      <div className="card">
        <div className="kit-esqueleto h-6 w-80 max-w-full" />
        <div className="kit-esqueleto mt-3 h-3 w-[34rem] max-w-full opacity-60" />
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {[0, 1].map((i) => (
          <div key={i} className="card">
            <div className="kit-esqueleto h-5 w-48 max-w-full" />
            <div className="kit-esqueleto mt-3 h-3 w-56 max-w-full opacity-60" />
            <div className="kit-esqueleto mt-4 h-3 w-64 max-w-full opacity-60" />
            <div className="kit-esqueleto mt-4 h-8 w-40" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="card">
            <div className="kit-esqueleto h-3 w-32 max-w-full" />
            <div className="kit-esqueleto mt-3 h-7 w-14" />
            <div className="kit-esqueleto mt-3 h-3 w-44 max-w-full opacity-60" />
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-3">
        {[0, 1, 2, 3, 4].map((i) => <div key={i} className="kit-esqueleto h-10 w-full sm:w-[200px]" />)}
      </div>
      {[0, 1, 2].map((i) => (
        <div key={i} className="card flex items-center gap-4">
          <div className="kit-esqueleto h-5 w-5 flex-none rounded-full" />
          <div className="flex flex-1 flex-col gap-2">
            <div className="kit-esqueleto h-4 w-60 max-w-full" />
            <div className="kit-esqueleto h-3 w-40 max-w-full opacity-60" />
          </div>
        </div>
      ))}
    </div>
  );
}
