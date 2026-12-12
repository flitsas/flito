// Panel de detalle de una cifra (UX §5, patrón `flito-torre-detalle-universal.md`): `FlitModal` full con el total,
// la definición, búsqueda por placa (va en el BODY, nunca en la URL), tamaño de página 25/50/100 y paginación.
// Reenvía el `PedidoDetalleTorreCliente` de la cifra tal cual (el `total` sale del mismo fragmento que la cifra).
// «Descargar Excel» del corte (B3, UX §5.4): primaria del panel; mismo origen, corte, `hoy`, rango y placa que la lista.
//
// Épica #14911: el panel no sabe de dónde salen las filas. `cargar` y `exportar` los inyecta quien lo abre: el enlace
// público cierra el token dentro de la función (`/api/public/torre-cliente/detalle`) y la ficha «Cliente 360» llama a
// su ruta autenticada (`/api/flito/clientes-360/clientes/:id/detalle`). Sin `exportar` no hay botón de Excel.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  CATALOGO_ORIGENES_TORRE_CLIENTE,
  COLUMNAS_PUBLICAS_TORRE_CLIENTE,
  TAMANOS_PAGINA_TORRE_CLIENTE,
  type DetalleTorreClienteBody,
  type ExportarDetalleTorreClienteBody,
  type RangoTorreClienteBody,
  type ResultadoDetalleTorreCliente,
  type TamanoPaginaTorreCliente,
  type TipoColumnaDetalle,
  type ValorCeldaTorreCliente,
} from '@operaciones/shared-types';
import FlitModal from '../flit/FlitModal';
import Paginacion from '../flit/Paginacion';
import InlineAlert from '../flit/InlineAlert';
import { claseBoton } from '../flit/GradientButton';
import { fechaCorta, fmt, rangoCorto, type AperturaDetalle } from './piezas';
import { BotonExcelTorre, useDescargaExcelTorre } from './ExcelTorreCliente';

const PLACA_RE = /^[A-Z0-9]{3,7}$/;
/** «Trámites creados» → «trámites creados»; una sigla al inicio («SOAT por vencer») se deja como está. */
const enFrase = (t: string) => (/^\p{Lu}\p{Ll}/u.test(t) ? t[0].toLowerCase() + t.slice(1) : t);
const SUSTANTIVO = { tramite: 'trámites', soat: 'SOAT', impuesto: 'impuestos', derecho: 'derechos de tránsito' } as const;

function celda(v: ValorCeldaTorreCliente | undefined, tipo: TipoColumnaDetalle): string {
  if (v === null || v === undefined || v === '') return '—';
  if (tipo === 'booleano' || typeof v === 'boolean') return v === true || v === 'true' ? 'Sí' : 'No';
  if (tipo === 'fecha' && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) return fechaCorta(v);
  if (typeof v === 'number') return fmt(v);
  return String(v);
}

/** Pedido de una página del detalle, sin credencial: quien inyecta `cargar` añade la suya (token o sesión). */
export type PedidoPaginaDetalle = Omit<DetalleTorreClienteBody, 'token'>;
/** Pedido del Excel del corte, sin credencial. */
export type PedidoExcelDetalle = Omit<ExportarDetalleTorreClienteBody, 'token'>;

type Estado =
  | { tipo: 'cargando' }
  | { tipo: 'error'; mensaje: string }
  | { tipo: 'ok'; r: ResultadoDetalleTorreCliente };

export default function PanelDetalle({ cargar, exportar, mensajeError, rango, apertura, onClose }: {
  /** Trae una página del detalle. Debe rechazar con `AbortError` (o ignorar la señal: el panel descarta lo viejo). */
  cargar: (pedido: PedidoPaginaDetalle, signal: AbortSignal) => Promise<ResultadoDetalleTorreCliente>;
  /** Descarga el Excel del corte; sin ella el panel no ofrece Excel. */
  exportar?: (pedido: PedidoExcelDetalle) => Promise<unknown>;
  /** Copy pulido del error de `cargar`; `null` = no hay nada que mostrar (p. ej. un abort propio). */
  mensajeError: (e: unknown) => string | null;
  rango: RangoTorreClienteBody; apertura: AperturaDetalle; onClose: () => void;
}) {
  // Las funciones inyectadas pueden cambiar de identidad en cada render de quien abre el panel: se leen por ref para
  // que no relancen la consulta (solo la relanzan el pedido, la página, el tamaño, la placa o «Reintentar»).
  const inyectadas = useRef({ cargar, mensajeError });
  inyectadas.current = { cargar, mensajeError };
  const def = CATALOGO_ORIGENES_TORRE_CLIENTE[apertura.pedido.origen];
  const [pagina, setPagina] = useState(1);
  const [tamano, setTamano] = useState<TamanoPaginaTorreCliente>(25);
  const [placaEscrita, setPlacaEscrita] = useState('');
  const [placa, setPlaca] = useState('');
  const [avisoPlaca, setAvisoPlaca] = useState<string | null>(null);
  const [intento, setIntento] = useState(0);
  const [estado, setEstado] = useState<Estado>({ tipo: 'cargando' });
  const excel = useDescargaExcelTorre('torre-cliente-excel-detalle');

  useEffect(() => {
    const ctrl = new AbortController();
    setEstado({ tipo: 'cargando' });
    inyectadas.current.cargar({ ...rango, ...apertura.pedido, pagina, tamano, ...(placa ? { placa } : {}) }, ctrl.signal)
      .then((r) => { if (!ctrl.signal.aborted) setEstado({ tipo: 'ok', r }); })
      .catch((e: unknown) => {
        if (ctrl.signal.aborted) return;
        const m = inyectadas.current.mensajeError(e);
        if (m) setEstado({ tipo: 'error', mensaje: m });
      });
    return () => ctrl.abort();
  }, [rango, apertura.pedido, pagina, tamano, placa, intento]);

  const aplicarPlaca = (valor: string) => {
    if (valor === '' || PLACA_RE.test(valor)) {
      setAvisoPlaca(null);
      setPagina(1);
      setPlaca(valor);
    } else {
      setAvisoPlaca('Escriba al menos 3 caracteres de la placa (letras y números).');
    }
  };
  const alBuscar = (e: FormEvent) => { e.preventDefault(); aplicarPlaca(placaEscrita); };
  const borrarBusqueda = () => { setPlacaEscrita(''); aplicarPlaca(''); };

  const r = estado.tipo === 'ok' ? estado.r : null;
  const permitidas = COLUMNAS_PUBLICAS_TORRE_CLIENTE[def.entidad];
  const columnas = r ? r.columnas.filter((c) => permitidas.includes(c.id)) : [];
  const total = r?.total ?? apertura.valor;
  const periodo = r ? (r.rango ? rangoCorto(r.rango) : 'Situación de hoy') : null;
  const totalPaginas = Math.max(1, Math.ceil(total / tamano));
  const sinFilas = r !== null && r.filas.length === 0;
  const descargarExcel = () => {
    if (!exportar) return;
    const etiqueta = enFrase(r?.etiqueta ?? def.etiqueta);
    const exito = placa
      ? `Listo: se descargó el Excel de ${etiqueta} con las placas que empiezan por «${placa}».`
      : `Listo: se descargó el Excel con ${total === 1 ? '1 registro de' : `los ${fmt(total)}`} ${etiqueta}.`;
    void excel.descargar(() => exportar({ ...rango, ...apertura.pedido, ...(placa ? { placa } : {}) }), exito);
  };

  return (
    <FlitModal title={r?.etiqueta ?? def.etiqueta} antetitulo="Detalle" full onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p className="nota m-0 text-[color:var(--color-text-secondary)]" data-testid="detalle-encabezado">
          {estado.tipo === 'cargando'
            ? <span className="kit-esqueleto inline-block h-[1em] w-24 align-middle" aria-hidden="true" />
            : <strong className="text-[color:var(--color-text-primary)]" data-testid="detalle-total">{fmt(total)} {SUSTANTIVO[def.entidad]}</strong>}
          {apertura.contexto ? ` · ${apertura.contexto}` : ''}
          {periodo ? ` · ${periodo}` : ''}
        </p>
        <p className="m-0 text-sm text-[color:var(--color-text-secondary)]">Cómo se calcula: {r?.definicion ?? def.definicion.replace(/\{umbral\}/g, 'el límite de')}</p>

        <form className="flex flex-wrap items-end gap-3" role="search" onSubmit={alBuscar}>
          <div className="flex min-w-[min(220px,100%)] flex-col gap-1.5">
            <label htmlFor="detalle-placa" className="text-xs font-semibold text-[color:var(--color-text-secondary)]">Placa</label>
            <input id="detalle-placa" className="control h-10" type="search" inputMode="text" autoComplete="off" placeholder="Buscar placa"
              value={placaEscrita} maxLength={7} aria-describedby={avisoPlaca ? 'detalle-placa-aviso' : undefined} aria-invalid={avisoPlaca ? true : undefined}
              onChange={(e) => {
                const v = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 7);
                setPlacaEscrita(v);
                if (v === '' && placa !== '') aplicarPlaca('');
              }} />
          </div>
          <button type="submit" className={`${claseBoton('secondary')} h-10`}>Buscar</button>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="detalle-tamano" className="text-xs font-semibold text-[color:var(--color-text-secondary)]">Filas por página</label>
            <select id="detalle-tamano" className="control h-10" value={tamano}
              onChange={(e) => { setTamano(Number(e.target.value) as TamanoPaginaTorreCliente); setPagina(1); }}>
              {TAMANOS_PAGINA_TORRE_CLIENTE.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
          {exportar && (
            <BotonExcelTorre testId="detalle-excel" preparando={excel.preparando} className="w-full sm:ml-auto sm:w-auto"
              disabled={r === null || sinFilas} onClick={descargarExcel}
              title={sinFilas ? (placa ? 'No hay placas que descargar con esta búsqueda.' : 'No hay registros que descargar en esta lista.') : undefined} />
          )}
        </form>
        {avisoPlaca && <p id="detalle-placa-aviso" className="m-0 text-xs text-[color:var(--flit-danger-ink)]">{avisoPlaca}</p>}

        {estado.tipo === 'cargando' && (
          <div className="flex flex-col gap-2" role="status" aria-busy="true" aria-label="Cargando la lista">
            {Array.from({ length: 8 }, (_, i) => <div key={i} className="kit-esqueleto h-9" />)}
          </div>
        )}

        {estado.tipo === 'error' && (
          <InlineAlert tono="danger" accion={<button type="button" className={claseBoton('secondary', 'sm')} onClick={() => setIntento((n) => n + 1)}>Reintentar</button>}>
            {estado.mensaje}
          </InlineAlert>
        )}

        {r && r.filas.length === 0 && (
          <div className="kit-vacio" data-kit="vacio">
            {placa ? (
              <>
                <p>Ninguna placa de esta lista empieza por «{placa}».</p>
                <small>Revise la placa o borre la búsqueda para ver los {fmt(total)}.</small>
                <button type="button" className={claseBoton('secondary', 'sm')} onClick={borrarBusqueda}>Borrar búsqueda</button>
              </>
            ) : (
              <>
                <p>No hay registros en esta lista.</p>
                <small>Puede que hayan cambiado desde que se calculó la cifra. Cierre el detalle y vuelva a consultar.</small>
              </>
            )}
          </div>
        )}

        {r && r.filas.length > 0 && (
          <>
            <div className="tabla-wrap overflow-x-auto" data-kit="tabla">
              <table className="w-full text-sm" aria-label={`${r.etiqueta}${periodo ? `, ${periodo}` : ''}`}>
                <thead>
                  <tr>{columnas.map((c) => <th key={c.id} scope="col" className="whitespace-nowrap text-left">{c.etiqueta}</th>)}</tr>
                </thead>
                <tbody>
                  {r.filas.map((f, i) => (
                    <tr key={`${f.placa ?? 'fila'}-${i}`}>
                      {columnas.map((c) => (
                        <td key={c.id} data-etiqueta={c.etiqueta} className={`whitespace-nowrap ${c.tipo === 'dias' || c.tipo === 'numero' ? 'text-right tabular-nums' : ''}`}>
                          {c.id === 'placa' ? <strong>{celda(f[c.id], c.tipo)}</strong> : celda(f[c.id], c.tipo)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {placa ? (
              <Paginacion page={pagina} sustantivo={SUSTANTIVO[def.entidad]} hayAnterior={pagina > 1} haySiguiente={r.filas.length === tamano}
                onPrev={() => setPagina((p) => Math.max(1, p - 1))} onNext={() => setPagina((p) => p + 1)} />
            ) : (
              <Paginacion total={total} page={pagina} totalPaginas={totalPaginas} sustantivo={SUSTANTIVO[def.entidad]}
                onPrev={() => setPagina((p) => Math.max(1, p - 1))} onNext={() => setPagina((p) => Math.min(totalPaginas, p + 1))} />
            )}
            {r.truncado && <p className="m-0 text-xs text-[color:var(--color-text-tertiary)]">La lista es muy larga: se muestran los primeros registros. Elija un periodo más corto para ver el resto.</p>}
            <p className="nota m-0 text-[color:var(--color-text-tertiary)]">Sin cédulas, propietarios, correos ni valores. La placa nunca viaja en la dirección de la página.</p>
          </>
        )}
      </div>
    </FlitModal>
  );
}
