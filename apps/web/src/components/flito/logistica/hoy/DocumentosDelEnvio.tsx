// Épica #15055, B1b (ADR-0063, Opción A) — la sección plegada «Documentos de cada trámite» de «Mandar a recoger».
// Maqueta aprobada: `docs/ux/flito-logistica-b1-seleccion-documentos.html` (con el mensajero arriba, decisión de David).
//
// Por trámite, un chip con casilla (patrón del kit `.filtro-si`) por cada documento: los que trae el modal van marcados
// (desmarcar = no va y sigue en pendientes) y las entradas activas del catálogo que el trámite todavía no tiene se ofrecen
// con «+» para sumarlas. No se ofrece ninguna clave de `clavesTramite` (el trámite ya la tiene en otro estado). Un trámite
// que se queda sin documentos no bloquea: no va en esta recogida.
//
// Desviación de la maqueta: el id del trámite vacío no se atenúa (`opacity .6` bajaba el contraste de 4.5:1); lo dice la
// nota «Sin documentos…».
import type { DocumentoHoyDto, DocumentoRecogidaCatalogoDto } from '@operaciones/shared-types';
import FlitAcordeon from '../../../flit/FlitAcordeon';
import Placa from '../../../flit/Placa';
import { llaveDe, plural, type OtEnvio } from '../../../../lib/recogidaHoy';
import { nombreDocumento } from '../../../../lib/documentosRecogida';
import { ROTULO, TINTA_1, TINTA_2 } from './piezasHoy';

/** Fila del modal para un documento que el operador suma: la del trámite, con la clave del catálogo y sin materializar. */
export function filaSumada(base: DocumentoHoyDto, entrada: DocumentoRecogidaCatalogoDto): DocumentoHoyDto {
  return { ...base, tipoDocumento: entrada.clave, nombreDocumento: entrada.nombre, ordenDocumento: entrada.orden, documentoId: null };
}

type EstadoOpcion = 'marcado' | 'desmarcado' | 'sumado' | 'disponible';
interface Opcion { clave: string; nombre: string; orden: number; llave: string; estado: EstadoOpcion }
interface TramiteSel { tramiteId: string; base: DocumentoHoyDto; opciones: Opcion[]; van: number }
interface GrupoSel { par: string; titulo: string; tramites: TramiteSel[] }

const va = (o: Opcion) => o.estado === 'marcado' || o.estado === 'sumado';
const cmpOpcion = (a: Opcion, b: Opcion) => a.orden - b.orden || a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' });

function gruposDe(
  ots: readonly OtEnvio[], catalogo: readonly DocumentoRecogidaCatalogoDto[], desmarcados: ReadonlySet<string>, sumados: ReadonlySet<string>,
): GrupoSel[] {
  return ots.map((ot) => {
    const porTramite = new Map<string, DocumentoHoyDto[]>();
    for (const d of ot.docs) porTramite.set(d.tramiteId, [...(porTramite.get(d.tramiteId) ?? []), d]);
    const tramites = [...porTramite.entries()].map(([tramiteId, docsT]): TramiteSel => {
      const base = docsT.find((d) => !sumados.has(llaveDe(d))) ?? docsT[0];
      const presentes = new Set(docsT.map((d) => d.tipoDocumento));
      const opciones: Opcion[] = docsT.map((d) => {
        const llave = llaveDe(d);
        const estado: EstadoOpcion = sumados.has(llave) ? 'sumado' : desmarcados.has(llave) ? 'desmarcado' : 'marcado';
        return { clave: d.tipoDocumento, nombre: nombreDocumento(d), orden: d.ordenDocumento, llave, estado };
      });
      for (const c of catalogo) {
        if (presentes.has(c.clave) || base.clavesTramite.includes(c.clave)) continue;
        opciones.push({ clave: c.clave, nombre: c.nombre, orden: c.orden, llave: llaveDe({ tramiteId, tipoDocumento: c.clave }), estado: 'disponible' });
      }
      opciones.sort(cmpOpcion);
      return { tramiteId, base, opciones, van: opciones.filter(va).length };
    });
    return { par: ot.par, titulo: `${ot.organismoNombre} · ${ot.proveedorNombre}`, tramites };
  });
}

const IconoCasilla = ({ estado }: { estado: 'si' | 'no' | 'mixto' }) => (
  <svg className="size-3.5 flex-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.6} aria-hidden="true">
    {estado === 'si' ? <path d="m5 12 5 5 9-10" /> : estado === 'mixto' ? <path d="M6 12h12" /> : <path d="M12 5v14M5 12h14" />}
  </svg>
);

function Chip({ texto, marcado, mixto = false, disabled, etiqueta, extra, onCambio }: {
  texto: string; marcado: boolean; mixto?: boolean; disabled: boolean; etiqueta?: string; extra?: string;
  onCambio: (si: boolean) => void;
}) {
  return (
    <label className={`filtro-si has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60 ${
      mixto ? 'border-dashed !border-[color:var(--color-action)] text-[color:var(--color-action)]' : ''}`}>
      <input type="checkbox" className="scroll-mb-32" checked={marcado} disabled={disabled} aria-label={etiqueta}
        ref={(el) => { if (el) el.indeterminate = mixto; }} onChange={(e) => onCambio(e.target.checked)} />
      <IconoCasilla estado={mixto ? 'mixto' : marcado ? 'si' : 'no'} />
      <span>{texto}</span>
      {extra && <small className={`font-normal tabular-nums ${TINTA_2}`}>{extra}</small>}
    </label>
  );
}

interface Props {
  ots: readonly OtEnvio[];
  /** Entradas activas del catálogo (`HoyRecogidaDto.catalogoDocumentos`). */
  catalogo: readonly DocumentoRecogidaCatalogoDto[];
  desmarcados: ReadonlySet<string>;
  /** Llaves que el operador sumó en el modal. */
  sumados: ReadonlySet<string>;
  ocupado: boolean;
  abierto: boolean;
  onToggle: () => void;
  /** Marcar o desmarcar llaves del modal; desmarcar una sumada la quita. */
  onMarcar: (llaves: string[], si: boolean) => void;
  onSumar: (llaves: string[]) => void;
}

export default function DocumentosDelEnvio({ ots, catalogo, desmarcados, sumados, ocupado, abierto, onToggle, onMarcar, onSumar }: Props) {
  const grupos = gruposDe(ots, catalogo, desmarcados, sumados);
  const tramites = grupos.flatMap((g) => g.tramites);
  if (!tramites.length) return null;

  const cambiar = (opciones: Opcion[], si: boolean) => {
    if (si) {
      onMarcar(opciones.filter((o) => o.estado === 'desmarcado').map((o) => o.llave), true);
      onSumar(opciones.filter((o) => o.estado === 'disponible').map((o) => o.llave));
    } else {
      onMarcar(opciones.filter(va).map((o) => o.llave), false);
    }
  };

  // «Para todos los trámites»: una casilla de tres estados por documento, sobre los trámites que lo pueden llevar.
  const porClave = new Map<string, { nombre: string; orden: number; opciones: Opcion[] }>();
  for (const t of tramites) {
    for (const o of t.opciones) {
      const e = porClave.get(o.clave) ?? { nombre: o.nombre, orden: o.orden, opciones: [] };
      e.opciones.push(o);
      porClave.set(o.clave, e);
    }
  }
  const claves = [...porClave.values()].sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre, 'es'));

  const total = tramites.length;
  const vacios = tramites.filter((t) => t.van === 0).length;
  const partes = claves
    .map((c) => [c.nombre, c.opciones.filter(va).length] as const)
    .filter(([, k]) => k > 0)
    .map(([n, k]) => (k === total && total > 1 ? `${n} en los ${total}` : `${n} en ${k}`));
  if (vacios) partes.push(plural(vacios, 'trámite sin documentos', 'trámites sin documentos'));
  const resumen = `${partes.length ? `${partes.join(' · ')}. ` : ''}Puede sumar o quitar documentos en cada trámite.`;

  return (
    <div className="mt-4" data-testid="documentos-del-envio">
      <FlitAcordeon nivel={3} testId="documentos-tramite" titulo="Documentos de cada trámite" cantidad={total}
        abierto={abierto} onToggle={onToggle} resumen={resumen}>
        {total > 1 && (
          <fieldset className="m-0 min-w-0 border-0 border-b border-solid border-[color:var(--color-divider)] p-0 pb-3.5">
            <legend className={ROTULO}>Para todos los trámites</legend>
            <div className="flex flex-wrap gap-2">
              {claves.map((c) => {
                const k = c.opciones.filter(va).length;
                const n = c.opciones.length;
                return (
                  <Chip key={c.nombre} texto={c.nombre} extra={`${k} de ${n}`} marcado={k === n} mixto={k > 0 && k < n} disabled={ocupado}
                    etiqueta={`${c.nombre} en todos los trámites (${k} de ${n})`} onCambio={() => cambiar(c.opciones, k !== n)} />
                );
              })}
            </div>
          </fieldset>
        )}
        {grupos.filter((g) => g.tramites.length).map((g) => (
          <section key={g.par} className="mt-3.5" aria-label={`Trámites de ${g.titulo}`}>
            <h4 className={`m-0 text-sm font-semibold ${TINTA_1}`}>
              {g.titulo} <span className={`font-normal ${TINTA_2}`}>· {plural(g.tramites.length, 'trámite', 'trámites')}</span>
            </h4>
            <ul className="m-0 mt-1.5 list-none p-0">
              {g.tramites.map((t) => {
                const d = t.base;
                const quien = `${d.placa ?? 'sin placa'}, ${d.tipoTramite ?? 'trámite'} ${d.idFlit}`;
                return (
                  <li key={t.tramiteId} className="flex flex-col gap-2 border-b border-[color:var(--color-divider)] py-2.5 last:border-b-0"
                    data-testid={`tramite-${d.idFlit}`}>
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                      {d.placa ? <Placa placa={d.placa} /> : <span className={`text-sm ${TINTA_1}`}>Sin placa</span>}
                      <span className={`text-[0.8125rem] ${TINTA_2}`}>{d.tipoTramite ?? 'Trámite'} · {d.idFlit} · {d.companiaNombre}</span>
                    </div>
                    <fieldset className="m-0 flex min-w-0 flex-wrap gap-2 border-0 p-0">
                      <legend className="sr-only">Documentos de {quien}</legend>
                      {t.opciones.map((o) => (
                        <Chip key={o.clave} texto={o.nombre} marcado={va(o)} disabled={ocupado}
                          etiqueta={o.estado === 'disponible' ? `Sumar ${o.nombre}` : undefined}
                          onCambio={(si) => (o.estado === 'disponible' ? onSumar([o.llave]) : onMarcar([o.llave], si))} />
                      ))}
                    </fieldset>
                    {t.van === 0 && (
                      <p className={`m-0 text-xs ${TINTA_2}`}>Sin documentos: no va en esta recogida y sigue en pendientes.</p>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </FlitAcordeon>
    </div>
  );
}
