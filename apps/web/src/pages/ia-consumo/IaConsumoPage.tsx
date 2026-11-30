// Épica #14548 (ADR-0051), bloque C1 — Visor de solo lectura del consumo de IA (`/admin/consumo-ia`).
// Spec: docs/ux/ia-consumo-visor.md (Pantallas 1 y 2) y maqueta docs/ux/mockups/ia-consumo-visor.html.
// Reglas de la pantalla:
//   - Ningún dato de filtro en la URL ni en `localStorage`: el rango y los filtros viven en memoria y viajan en el cuerpo.
//   - Rango obligatorio (por defecto los últimos 7 días en Colombia) validado aquí: con error no se llama a la API y la
//     tabla conserva el último resultado válido.
//   - Una búsqueda nueva descarta el cursor y las filas; la última consulta gana. Bajo error no se afirma nada: la tabla
//     queda sin filas (lección del Bug #11772). Un fallo de «Cargar más» conserva las filas, que siguen siendo ciertas.
//   - El usuario busca con Enter (limitador de 60/min); el resto de filtros, con «Aplicar filtros» del panel.
// Bloque C2: «Exportar CSV» en la cabecera (solo con `capacidades.exportar`) exporta la última búsqueda aplicada; el
// contenido con motivo vive en el panel de detalle.
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { IaBusquedaCuerpo, IaCatalogos, IaFiltros, IaRegistroLista, IaVentana } from '@operaciones/shared-types';
import { IA_RANGO_MAX_DIAS } from '@operaciones/shared-types';
import PageHeaderCard from '../../components/flit/PageHeaderCard';
import PageContentSkeleton from '../../components/flit/PageContentSkeleton';
import PanelFiltros from '../../components/flit/PanelFiltros';
import RangoFechas, { type Rango } from '../../components/flit/RangoFechas';
import { ErrorVista } from '../../components/flit/Cargador';
import FiltrosIaConsumo, {
  USUARIO_MAX, chipsDe, normalizarBorrador, validarBorrador, type BorradorFiltros,
} from '../../components/ia-consumo/FiltrosIaConsumo';
import TablaRegistros, { type EstadoMas } from '../../components/ia-consumo/TablaRegistros';
import DetalleRegistro from '../../components/ia-consumo/DetalleRegistro';
import { BotonExportarConsumo, useExportConsumo } from '../../components/ia-consumo/ExportarConsumo';
import { AvisoVisible } from '../../components/flito/ExportarCola';
import {
  codigoDeError, diasIncluidos, errorDeBusqueda, errorDeCatalogos, fechaLarga, hoyColombia, iaConsumoApi, sumarDiasIso,
  type ErrorTraducido,
} from '../../lib/ia-consumo';

const MIGA = [{ etiqueta: 'Administración' }];

type EstadoCatalogos = { tipo: 'cargando' } | { tipo: 'error'; error: ErrorTraducido } | { tipo: 'listo'; c: IaCatalogos };

interface Resultado {
  status: 'loading' | 'error' | 'ready';
  items: IaRegistroLista[];
  cursor: string | null;
  error: ErrorTraducido | null;
}

/** Validación local del rango (spec UX, «Validación local del rango»). Null = válido o incompleto. */
function errorDeRango(r: Rango, ventana: IaVentana, hoy: string): string | null {
  if (!r.desde || !r.hasta) return null;
  if (r.desde > r.hasta) return 'La fecha de inicio debe ser anterior o igual a la de fin.';
  if (r.hasta > hoy) return 'La fecha de fin no puede ser futura.';
  if (r.desde < ventana.desde) return `Solo se puede consultar desde el ${fechaLarga(ventana.desde)}, los últimos ${ventana.meses} meses.`;
  if (diasIncluidos(r.desde, r.hasta) > IA_RANGO_MAX_DIAS) return 'Una consulta admite hasta 31 días. Acota el rango.';
  return null;
}

/** Últimos 7 días (hoy incluido) en Colombia, sin salirse de la ventana del servidor. */
function rangoPorDefecto(ventana: IaVentana, hoy: string): Rango {
  const hasta = ventana.hasta < hoy ? ventana.hasta : hoy;
  const desde = sumarDiasIso(hasta, -6);
  return { desde: desde < ventana.desde ? ventana.desde : desde, hasta };
}

const sinVacios = (f: IaFiltros): IaFiltros =>
  Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined && v !== '')) as IaFiltros;

export default function IaConsumoPage() {
  const [cat, setCat] = useState<EstadoCatalogos>({ tipo: 'cargando' });
  const [intentoCat, setIntentoCat] = useState(0);
  const hoy = useMemo(() => hoyColombia(), []);
  const [rango, setRango] = useState<Rango | null>(null);
  const [usuarioTexto, setUsuarioTexto] = useState('');
  const [errorUsuario, setErrorUsuario] = useState<string | null>(null);
  const [aplicados, setAplicados] = useState<IaFiltros>({});
  const [borrador, setBorrador] = useState<BorradorFiltros>({});
  const [consulta, setConsulta] = useState<{ cuerpo: IaBusquedaCuerpo; n: number } | null>(null);
  const [res, setRes] = useState<Resultado>({ status: 'loading', items: [], cursor: null, error: null });
  const [mas, setMas] = useState<EstadoMas>({ tipo: 'quieto' });
  const [anuncio, setAnuncio] = useState('');
  const [abierto, setAbierto] = useState<string | null>(null);
  const volverA = useRef<HTMLElement | null>(null);
  const generacion = useRef(0);
  const idAyudaRango = useId();
  const idErrorRango = useId();
  const idErrorUsuario = useId();

  const c = cat.tipo === 'listo' ? cat.c : null;

  useEffect(() => {
    let vivo = true;
    setCat({ tipo: 'cargando' });
    iaConsumoApi.catalogos()
      .then((r) => {
        if (!vivo) return;
        setCat({ tipo: 'listo', c: r });
        setRango((prev) => prev ?? rangoPorDefecto(r.ventana, hoy));
      })
      .catch((e) => { if (vivo) setCat({ tipo: 'error', error: errorDeCatalogos(e) }); });
    return () => { vivo = false; };
  }, [intentoCat, hoy]);

  // El borrador del panel refleja lo aplicado (quitar un chip o limpiar también lo vacía).
  useEffect(() => {
    const resto: IaFiltros = { ...aplicados };
    delete resto.usuario;
    setBorrador(resto);
  }, [aplicados]);

  const errorRango = c && rango ? errorDeRango(rango, c.ventana, hoy) : null;
  const rangoCompleto = Boolean(rango?.desde && rango?.hasta);

  // Cada cambio válido de rango o de filtros es una consulta nueva (sin cursor).
  useEffect(() => {
    if (!c || !rango || !rangoCompleto || errorRango) return;
    const filtros = sinVacios(aplicados);
    setConsulta((prev) => ({
      cuerpo: { desde: rango.desde, hasta: rango.hasta, ...(Object.keys(filtros).length > 0 ? { filtros } : {}) },
      n: (prev?.n ?? 0) + 1,
    }));
  }, [c, rango, rangoCompleto, errorRango, aplicados]);

  const ventana = c?.ventana;
  useEffect(() => {
    if (!consulta) return;
    const n = ++generacion.current;
    setRes({ status: 'loading', items: [], cursor: null, error: null });
    setMas({ tipo: 'quieto' });
    iaConsumoApi.buscar(consulta.cuerpo)
      .then((r) => {
        if (n !== generacion.current) return;
        setRes({ status: 'ready', items: r.items, cursor: r.siguienteCursor, error: null });
        setAnuncio(`Se cargaron ${r.items.length} llamadas.`);
      })
      .catch((e) => {
        if (n !== generacion.current) return;
        setRes({ status: 'error', items: [], cursor: null, error: errorDeBusqueda(e, ventana) });
        setAnuncio('');
      });
  }, [consulta, ventana]);

  const repetir = useCallback(() => setConsulta((p) => (p ? { ...p, n: p.n + 1 } : p)), []);

  const cargarMas = () => {
    if (!consulta || !res.cursor || mas.tipo === 'cargando') return;
    const n = generacion.current;
    setMas({ tipo: 'cargando' });
    iaConsumoApi.buscar({ ...consulta.cuerpo, cursor: res.cursor })
      .then((r) => {
        if (n !== generacion.current) return;
        setRes((p) => ({ ...p, items: [...p.items, ...r.items], cursor: r.siguienteCursor }));
        setMas({ tipo: 'quieto' });
        setAnuncio(`Se cargaron ${r.items.length} llamadas.`);
      })
      .catch((e) => {
        if (n !== generacion.current) return;
        setMas({ tipo: 'error', cursorInvalido: codigoDeError(e) === 'cursor_invalido' });
      });
  };

  const usuarioValido = (texto: string): string | undefined | null => {
    const t = texto.trim();
    if (t.length > USUARIO_MAX) { setErrorUsuario('El usuario admite hasta 80 caracteres.'); return null; }
    setErrorUsuario(null);
    return t || undefined;
  };

  const enviarUsuario = (texto: string) => {
    const u = usuarioValido(texto);
    if (u === null) return;
    setAplicados((p) => sinVacios({ ...p, usuario: u }));
  };

  const errores = validarBorrador(borrador);
  const hayErrorBorrador = Boolean(errores.entidad || errores.modelo);

  const aplicar = () => {
    if (hayErrorBorrador) return;
    const u = usuarioValido(usuarioTexto);
    setAplicados((p) => sinVacios({ usuario: u === null ? p.usuario : u, ...normalizarBorrador(borrador) }));
  };

  const quitar = (id: string) => {
    if (id === 'usuario') { setUsuarioTexto(''); setErrorUsuario(null); }
    setAplicados((p) => {
      const sig = { ...p };
      delete sig[id as keyof IaFiltros];
      return sig;
    });
  };

  const limpiar = () => { setUsuarioTexto(''); setErrorUsuario(null); setAplicados({}); };

  const abrir = (r: IaRegistroLista) => {
    volverA.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setAbierto(r.id);
  };

  const chips = chipsDe(aplicados);
  const conAnio = Boolean(rango && rango.desde.slice(0, 4) !== rango.hasta.slice(0, 4));
  const meses = c?.ventana.meses ?? 3;
  // Se exporta lo aplicado (la última consulta válida), sin cursor; con el rango en error o a medias, nada.
  const cuerpoExport = consulta && rangoCompleto && !errorRango
    ? { desde: consulta.cuerpo.desde, hasta: consulta.cuerpo.hasta, ...(consulta.cuerpo.filtros ? { filtros: consulta.cuerpo.filtros } : {}) }
    : null;
  const exp = useExportConsumo(cuerpoExport, c?.ventana);

  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-5 lg:gap-6" data-ia="visor">
      <PageHeaderCard
        title="Consumo de IA"
        icono="auditoria"
        miga={MIGA}
        subtitle={`Llamadas a modelos de IA de los últimos ${meses} meses: quién las hizo, para qué, cuánto costaron y cómo terminaron.`}
        actions={c?.capacidades.exportar
          ? <BotonExportarConsumo ocupado={exp.ocupado} deshabilitado={!cuerpoExport} onExportar={exp.exportar} maxFilas={c.exportacion.maxFilas} />
          : undefined}
      />
      {c?.capacidades.exportar && !exp.ocupado && exp.aviso && (
        <AvisoVisible aviso={exp.aviso} onReintentar={exp.exportar} onDescartar={exp.descartar} />
      )}
      {cat.tipo === 'cargando' && (
        <div role="status" aria-busy="true">
          <span className="sr-only">Cargando el consumo de IA…</span>
          <PageContentSkeleton />
        </div>
      )}

      {cat.tipo === 'error' && (
        <section className="card">
          <ErrorVista texto={cat.error.texto} onReintentar={cat.error.reintentar ? () => setIntentoCat((n) => n + 1) : undefined} />
        </section>
      )}

      {c && rango && (
        <>
          <section className="card flex flex-col gap-4" aria-label="Filtros de búsqueda">
            <div className="flex w-full max-w-md flex-col gap-1.5">
              <RangoFechas etiqueta="Rango de fechas" valor={rango} onCambio={setRango}
                describedBy={errorRango ? `${idAyudaRango} ${idErrorRango}` : idAyudaRango} />
              <p id={idAyudaRango} className="nota m-0">
                Hasta {IA_RANGO_MAX_DIAS} días por consulta. Puedes consultar desde el {fechaLarga(c.ventana.desde)}.
              </p>
              {errorRango && (
                <p id={idErrorRango} role="alert" className="m-0 text-sm font-semibold" style={{ color: 'var(--flit-danger-ink)' }}>
                  {errorRango}
                </p>
              )}
            </div>
            <PanelFiltros
              busqueda={usuarioTexto}
              onBusqueda={(v) => { setUsuarioTexto(v); if (errorUsuario) setErrorUsuario(null); }}
              placeholder="Escribe y pulsa Enter"
              etiquetaBusqueda="Usuario (login o id exacto)"
              onEnviarBusqueda={enviarUsuario}
              describedBy={errorUsuario ? idErrorUsuario : undefined}
              campos={<FiltrosIaConsumo catalogos={c} borrador={borrador} onCambio={setBorrador} errores={errores} />}
              aplicados={chips}
              onQuitar={quitar}
              onLimpiar={limpiar}
              onAplicar={aplicar}
              aplicarDeshabilitado={hayErrorBorrador}
            />
            {errorUsuario && (
              <p id={idErrorUsuario} role="alert" className="m-0 text-sm font-semibold" style={{ color: 'var(--flit-danger-ink)' }}>
                {errorUsuario}
              </p>
            )}
          </section>

          <section className="card !mt-0" aria-label="Llamadas a IA">
            <p role="status" aria-live="polite" className="sr-only">{anuncio}</p>
            <TablaRegistros
              status={res.status}
              filas={res.items}
              error={res.error}
              onReintentar={repetir}
              conAnio={conAnio}
              hayFiltros={chips.length > 0}
              onLimpiarFiltros={limpiar}
              onAbrir={abrir}
              abierto={abierto}
              siguienteCursor={res.cursor}
              estadoMas={mas}
              onCargarMas={cargarMas}
              onBuscarDeNuevo={repetir}
            />
          </section>

          {abierto && (
            <DetalleRegistro key={abierto} id={abierto} onCerrar={() => setAbierto(null)} restoreFocusRef={volverA}
              capacidades={c.capacidades} ventanaMeses={meses} />
          )}
        </>
      )}
    </div>
  );
}
