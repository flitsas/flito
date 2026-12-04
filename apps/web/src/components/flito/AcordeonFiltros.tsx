// FLITO — Acordeón de búsqueda y filtros de los listados (Épica #14821).
//
// El MISMO molde de Gestión de trámites (`tramites/FiltrosTramites`), sacado a una pieza para SOAT,
// Impuestos y Reporte de costos. Fila de cabecera, siempre visible: [› Filtros (n)] [buscador]
// [Vistas rápidas] [herramientas]. Desplegado: rejilla de `CampoFiltro` (rótulo encima, control de 40 px),
// las casillas y, si hay algo puesto, el pie «Aplicados» con sus chips y «Limpiar filtros».
// Solo presentación: el estado de cada filtro lo lleva la página y se filtra EN VIVO (sin «Aplicar»).
// Arranca plegado en cada visita (estado local).
import { useId, useState, type ReactNode } from 'react';
import CampoFiltro, { campoPuesto, textoCampo, useMenu, type CampoFiltroProps } from '../flit/CampoFiltro';
import { claseBoton } from '../flit/GradientButton';

/**
 * Celda cuyo control no cabe en `CampoFiltro` (p. ej. el «Periodo» de costos, que combina selector de
 * mes/trimestre y rango a mano): mismo rótulo y mismo control de 40 px, con `contenido` en el popover.
 */
export interface CampoLibre {
  tipo: 'libre'; rotulo: string;
  /** Lo que dice el control (y el chip del pie) con el valor actual. */
  texto: string; puesto: boolean; quitar: () => void;
  contenido: ReactNode;
}
export type CeldaFiltro = CampoFiltroProps | CampoLibre;

export interface CasillaFiltro { id: string; rotulo: string; marcada: boolean; onCambio: (v: boolean) => void; ayuda?: string }
export interface VistaRapida { nombre: string; descripcion?: string }

const celdaPuesta = (c: CeldaFiltro) => (c.tipo === 'libre' ? c.puesto : campoPuesto(c));

/** Texto del chip del pie: «Compañía: Acme», «Compañía: Acme, Beta», «Organismo: 3 seleccionados». */
function textoChip(c: CeldaFiltro): string {
  if (c.tipo === 'libre') return c.texto;
  if (c.tipo === 'multi' && c.seleccion.length === 2) {
    return c.seleccion.map((v) => c.opciones.find((o) => o.value === v)?.label ?? v).join(', ');
  }
  return textoCampo(c, true);
}

function quitar(c: CeldaFiltro) {
  if (c.tipo === 'libre') c.quitar();
  else if (c.tipo === 'multi') c.onCambio([]);
  else if (c.tipo === 'unica') c.onCambio('');
  else c.onCambio({ desde: '', hasta: '' });
}

const iconoCerrar = (
  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
);

function CeldaLibre(p: CampoLibre) {
  const id = useId();
  const m = useMenu();
  return (
    <div ref={m.celda} className="campo-filtro campo-filtro--ancla">
      <span className="campo-filtro__rotulo" id={`${id}-r`}>{p.rotulo}</span>
      <button ref={m.control} type="button" className="control control-filtro" data-puesto={p.puesto ? '' : undefined}
        aria-haspopup="dialog" aria-expanded={m.abierto} aria-controls={m.abierto ? `${id}-m` : undefined}
        aria-labelledby={`${id}-r ${id}-v`} onClick={() => m.setAbierto((v) => !v)}>
        <span id={`${id}-v`}>{p.texto}</span>
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {m.abierto && (
        <div id={`${id}-m`} role="dialog" aria-label={p.rotulo} className="menu-flotante menu-filtro menu-filtro--libre">{p.contenido}</div>
      )}
    </div>
  );
}

export default function AcordeonFiltros<V extends VistaRapida>({
  texto, setTexto, placeholder, ariaBuscar, celdas, casillas = [], vistas = [], vista = null, onVista,
  hayFiltros, limpiarFiltros, herramientas,
}: {
  texto: string; setTexto: (t: string) => void;
  placeholder: string;
  /** `aria-label` del buscador; por defecto, el placeholder. */
  ariaBuscar?: string;
  /** Las celdas de la rejilla, ya filtradas por rol/alcance (la que no aplica, no se pasa). */
  celdas: CeldaFiltro[];
  casillas?: CasillaFiltro[];
  /** Vistas rápidas (chips de la cabecera). Volver a pulsar la puesta limpia los filtros. */
  vistas?: V[]; vista?: string | null; onVista?: (v: V) => void;
  /** Hay algo que limpiar (incluye lo que no es del acordeón: estado, búsqueda, vista…). */
  hayFiltros: boolean; limpiarFiltros: () => void;
  /** «Columnas» y similares: al final de la fila de cabecera, con la misma altura (40 px). */
  herramientas?: ReactNode;
}) {
  const [abierto, setAbierto] = useState(false);
  const idCuerpo = useId();
  const aplicadas = celdas.filter(celdaPuesta);
  const marcadas = casillas.filter((c) => c.marcada);
  const cuenta = aplicadas.length + marcadas.length;

  return (
    <section className="acordeon-filtros" aria-label="Búsqueda y filtros">
      <div className="acordeon-fila">
        <button type="button" className="acordeon-cabeza--compacta" aria-expanded={abierto} aria-controls={abierto ? idCuerpo : undefined}
          onClick={() => setAbierto((v) => !v)}>
          <svg className="chev" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="m9 6 6 6-6 6" />
          </svg>
          <strong>Filtros</strong>
          {cuenta > 0 && <span className="acordeon__cuenta" aria-label={`${cuenta} filtros activos`}>{cuenta}</span>}
        </button>
        <div className="control-icono filtros__buscar">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
          </svg>
          <input className="control" type="search" placeholder={placeholder} aria-label={ariaBuscar ?? placeholder}
            value={texto} onChange={(e) => setTexto(e.target.value)} />
        </div>
        {vistas.length > 0 && (
          <div className="vistas-cabecera" role="group" aria-label="Vistas rápidas">
            <span className="filtros-rotulo" aria-hidden="true">Vistas rápidas</span>
            {vistas.map((v) => {
              const puesta = vista === v.nombre;
              return (
                <button key={v.nombre} type="button" className="chip chip--sm" aria-pressed={puesta} title={v.descripcion}
                  onClick={() => (puesta ? limpiarFiltros() : onVista?.(v))}>{v.nombre}</button>
              );
            })}
          </div>
        )}
        {herramientas && <div className="filtros__herramientas" data-testid="herramientas-tabla">{herramientas}</div>}
      </div>

      {abierto && (
        <div className="acordeon__cuerpo" id={idCuerpo}>
          <div className="filtros-rejilla">
            {celdas.map((c) => (c.tipo === 'libre' ? <CeldaLibre key={c.rotulo} {...c} /> : <CampoFiltro key={c.rotulo} {...c} />))}
          </div>
          {casillas.length > 0 && (
            <div className="filtros-casillas">
              {casillas.map((c) => (
                <label key={c.id} title={c.ayuda}>
                  <input type="checkbox" className="size-4 accent-[var(--kit-azul)]" checked={c.marcada}
                    onChange={(e) => c.onCambio(e.target.checked)} />
                  {c.rotulo}
                </label>
              ))}
            </div>
          )}
          {(cuenta > 0 || hayFiltros) && (
            <div className="filtros-pie">
              {cuenta > 0 && <span className="filtros-rotulo">Aplicados</span>}
              <div className="filtros__activos" role="group" aria-label="Filtros aplicados">
                {aplicadas.map((c) => {
                  const t = `${c.rotulo}: ${textoChip(c)}`;
                  return (
                    <button key={c.rotulo} type="button" className="filtro-activo flit-focus" aria-label={`Quitar filtro ${t}`} onClick={() => quitar(c)}>
                      <span>{t}</span>{iconoCerrar}
                    </button>
                  );
                })}
                {marcadas.map((c) => (
                  <button key={c.id} type="button" className="filtro-activo flit-focus" aria-label={`Quitar filtro ${c.rotulo}`} onClick={() => c.onCambio(false)}>
                    <span>{c.rotulo}</span>{iconoCerrar}
                  </button>
                ))}
              </div>
              <button type="button" className={claseBoton('ghost', 'sm', 'filtros-pie__limpiar')} onClick={limpiarFiltros}>Limpiar filtros</button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
