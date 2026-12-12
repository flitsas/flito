// Épica #14911 — Selector de «Cliente 360» (maqueta v4, UX §6.2): una tira con las cabezas de concesión y los clientes
// sueltos ordenados por sus alertas de hoy (criticas ↓ · total ↓ · nombre), y un combobox con el resto en el mismo
// orden. Las hijas `vinculado` no van en la tira (sus alertas ya cuentan en el padre): solo en el combobox, con
// «Hija de {padre}» (UX-P2). Si el resumen de alertas falla, la lista sale en orden alfabético con un aviso.
// La lista llega entera y el combobox filtra en el navegador: ningún nombre viaja como filtro al API.
import { useMemo, useState } from 'react';
import type { ClienteLista360, ListaClientes360, ResumenAlertasCliente360 } from '@operaciones/shared-types';
import { FlitCard, FlitField } from '../../components/flit/flitPageKit';
import FlitComboboxBuscable, { type OpcionBuscable } from '../../components/flit/FlitComboboxBuscable';
import { Vacio } from '../../components/flit/Cargador';
import InlineAlert from '../../components/flit/InlineAlert';
import { claseBoton } from '../../components/flit/GradientButton';
import { ErrorBloque, fmt } from '../../components/torre-cliente/piezas';
import { FOCO, Punto, TEXTO_SALUD, TONO_SALUD, resumenAlertas, textoEnCurso, useAncho } from './piezas360';

export type EstadoLista = { tipo: 'cargando' } | { tipo: 'error' } | { tipo: 'ok'; datos: ListaClientes360 };

/** Ancho mínimo de una tarjeta: 172 px; bajo 640 px, 150 (caben dos en un móvil de 375). */
const anchoTarjeta = (w: number) => (w < 640 ? 150 : 172);
const HUECO = 10;
/** Tira llena: las columnas reparten el ancho. Con menos clientes que huecos, cada tarjeta crece hasta 280 px en vez de
 *  quedarse en la fracción de una tira llena (truncaba nombres con espacio de sobra). */
const columnasTira = (caben: number, n: number) =>
  (n >= caben ? `repeat(${caben}, minmax(0, 1fr))` : `repeat(${n}, minmax(0, 280px))`);
const porNombre = (a: ClienteLista360, b: ClienteLista360) => a.nombre.localeCompare(b.nombre, 'es');

function ordenar(clientes: ClienteLista360[], resumen: Record<number, ResumenAlertasCliente360> | null): ClienteLista360[] {
  if (!resumen) return [...clientes].sort(porNombre);
  return [...clientes].sort((a, b) => {
    const ra = resumen[a.id];
    const rb = resumen[b.id];
    return (rb?.criticas ?? -1) - (ra?.criticas ?? -1) || (rb?.total ?? -1) - (ra?.total ?? -1) || porNombre(a, b);
  });
}

function TarjetaCliente({ c, r, activo, onElegir }: {
  c: ClienteLista360; r: ResumenAlertasCliente360 | undefined; activo: boolean; onElegir: () => void;
}) {
  return (
    <button type="button" aria-pressed={activo} onClick={onElegir} data-testid="c360-tarjeta"
      className={[
        'relative flex min-h-11 min-w-0 cursor-pointer flex-col items-start gap-1 rounded-[9px] px-3.5 py-3 text-left transition-colors',
        'bg-[var(--color-surface-elevated)] text-[color:var(--color-text-primary)] hover:bg-[var(--kit-hover)]', FOCO,
        activo
          ? 'border-2 border-[color:var(--kit-azul)] shadow-[0_0_0_3px_color-mix(in_srgb,var(--kit-azul)_22%,transparent)]'
          : 'border border-[color:var(--color-border)]',
      ].join(' ')}>
      <span className="flex w-full min-w-0 items-center gap-1.5 text-sm font-semibold">
        {r && <Punto salud={r.salud} />}
        <span className="truncate" title={c.nombre}>{c.nombre}</span>
        {r && <span className="sr-only">, {TEXTO_SALUD[r.salud].toLowerCase()}:</span>}
      </span>
      {r && (
        <>
          <span className="text-sm font-semibold tabular-nums">{resumenAlertas(r)}</span>
          <span className="text-xs text-[color:var(--color-text-secondary)]">{textoEnCurso(r.enCursoHoy)}</span>
        </>
      )}
    </button>
  );
}

export default function SelectorClientes360({ estado, elegidoId, onElegir, alReintentar }: {
  estado: EstadoLista; elegidoId: number | null; onElegir: (id: number) => void; alReintentar: () => void;
}) {
  const [ref, W] = useAncho<HTMLDivElement>();
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState('');

  const datos = estado.tipo === 'ok' ? estado.datos : null;
  const resumen = datos?.resumen.estado === 'ok' ? datos.resumen.datos : null;
  const todos = useMemo(() => (datos ? ordenar(datos.clientes, resumen) : []), [datos, resumen]);
  const principales = useMemo(() => todos.filter((c) => !c.padre), [todos]);
  const caben = W > 0 ? Math.max(1, Math.floor((W + HUECO) / (anchoTarjeta(W) + HUECO))) : 0;
  const visibles = principales.slice(0, caben);
  const resto = todos.filter((c) => !visibles.includes(c));
  const enCombo = resto.find((c) => c.id === elegidoId) ?? null;
  const t = texto.trim().toLocaleLowerCase('es');
  const opciones: OpcionBuscable[] = resto
    .filter((c) => !t || c.nombre.toLocaleLowerCase('es').includes(t))
    .map((c) => {
      const r = resumen?.[c.id];
      return {
        id: String(c.id), principal: c.nombre, secundario: r ? resumenAlertas(r) : undefined,
        detalle: c.padre ? `Hija de ${c.padre.nombre}` : r ? textoEnCurso(r.enCursoHoy) : undefined,
        chip: r ? { texto: TEXTO_SALUD[r.salud], tone: TONO_SALUD[r.salud] } : undefined,
      };
    });
  const etiquetaCombo = enCombo ? `${enCombo.nombre}${resumen?.[enCombo.id] ? ` · ${resumenAlertas(resumen[enCombo.id])}` : ''}` : null;

  return (
    <section aria-labelledby="c360-clientes" className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="c360-clientes" className="m-0 text-xs font-semibold uppercase tracking-[.04em] text-[color:var(--color-text-secondary)]">Clientes</h2>
        {datos && todos.length > 0 && (
          <span className="text-xs text-[color:var(--color-text-tertiary)]">
            {resumen ? 'Ordenados por sus alertas de hoy' : 'En orden alfabético'} · {fmt(todos.length)} {todos.length === 1 ? 'cliente' : 'clientes'}
          </span>
        )}
      </div>
      {datos && !resumen && todos.length > 0 && (
        <InlineAlert tono="warn" accion={<button type="button" className={claseBoton('secondary', 'sm')} onClick={alReintentar}>Reintentar</button>}>
          No pudimos calcular las alertas de hoy: los clientes van en orden alfabético.
        </InlineAlert>
      )}
      <div ref={ref} className="min-w-0">
        {estado.tipo === 'cargando' ? (
          <div className="grid gap-2.5" style={{ gridTemplateColumns: `repeat(${Math.max(caben, 1)}, minmax(0, 1fr))` }}
            role="status" aria-busy="true" aria-label="Cargando los clientes">
            {Array.from({ length: Math.max(caben, 1) }, (_, i) => <div key={i} className="kit-esqueleto h-[92px]" />)}
          </div>
        ) : estado.tipo === 'error' ? (
          <ErrorBloque motivo="no_disponible" alReintentar={alReintentar} />
        ) : todos.length === 0 ? (
          <FlitCard className="m-0!">
            <Vacio icono="empresas" texto="Todavía no hay clientes activos."
              detalle="Los clientes aparecen aquí cuando se crean en Clientes y tienen trámites en FLITO." />
          </FlitCard>
        ) : caben > 0 && (
          <div role="group" aria-label={resumen ? 'Clientes con más alertas' : 'Clientes'} className="grid gap-2.5"
            style={{ gridTemplateColumns: columnasTira(caben, visibles.length) }}>
            {visibles.map((c) => (
              <TarjetaCliente key={c.id} c={c} r={resumen?.[c.id]} activo={c.id === elegidoId} onElegir={() => onElegir(c.id)} />
            ))}
          </div>
        )}
      </div>
      {datos && resto.length > 0 && (
        <div className="w-full sm:max-w-md">
          <FlitField label={`Más clientes (${resto.length})`} inputId="c360-mas-clientes">
            <FlitComboboxBuscable
              id="c360-mas-clientes"
              etiquetaSeleccion={etiquetaCombo}
              placeholder="Elija otro cliente…"
              seleccionadoId={enCombo ? String(enCombo.id) : null}
              onElegir={(id) => { onElegir(Number(id)); setAbierto(false); setTexto(''); }}
              abierto={abierto}
              onAbiertoChange={setAbierto}
              texto={texto}
              onTextoChange={setTexto}
              estado="lista"
              opciones={opciones}
              truncado={false}
              onReintentar={alReintentar}
              placeholderBusqueda="Nombre del cliente"
              ariaLabelBusqueda="Buscar cliente por nombre"
              ariaLabelLista={resumen ? 'Clientes ordenados por alertas' : 'Clientes en orden alfabético'}
              copy={{
                pista: 'Escriba el nombre del cliente.',
                cargando: 'Buscando clientes…',
                error: 'No pudimos cargar la lista de clientes.',
                truncado: 'Hay más clientes que coinciden. Escriba más del nombre.',
                anuncio: (n) => (n === 1 ? '1 cliente' : `${n} clientes`),
                sinResultados: <p>Ningún cliente coincide con «{texto}». Revise el nombre.</p>,
              }}
            />
          </FlitField>
        </div>
      )}
    </section>
  );
}
