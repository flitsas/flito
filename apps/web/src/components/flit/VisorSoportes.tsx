// Visor de documentos: pide una lista de soportes a la ruta que se le indique y los enseña todos.
//
// No hay selección de qué mostrar: se pide todo y se lista lo que exista. Un trámite con los tres
// comprobantes cargados tiene que enseñar los tres, no el primero que se encontró.
//
// Nació dentro del reporte de costos y se sacó aquí al necesitarlo también la tabla de derechos de
// tránsito: quien mira un derecho quiere comprobar si el SOAT y el impuesto del mismo trámite están
// cargados, y hasta ahora tenía que salir a otra pantalla para averiguarlo. Se comparte el
// componente en vez de duplicarlo porque lo caro no es la maqueta, es que las dos copias se separen
// —una gana un origen nuevo y la otra no— y nadie se entere hasta que falte un documento.
//
// La RUTA es un parámetro por lo mismo: la lista se sirve desde cuatro sitios (finanzas, Gestión de
// trámites, el detalle de un SOAT y el de un impuesto) porque cada pantalla entra con un rol y una
// frontera distintas. Lo que cambia es de dónde se piden los documentos, no cómo se enseñan.
//
// Épica #14783 (ADR-0052): con la prop `gestion` el visor gana el MODO GESTIÓN (franja, «Reemplazar» / «Eliminar» del
// documento activo con su panel en línea, marca «Llegó del trámite …» y la tarjeta de evidencia). Sin la prop se
// comporta exactamente como antes: Finanzas, Derechos y Comprobantes no la pasan. Spec:
// docs/ux/flito-tramites-reemplazar-eliminar-soporte-14783-slim.md.

import { useEffect, useRef, useState } from 'react';
import type { AvisoValorCambio as AvisoValor, CambioSoporteVista, DocumentoAnterior, EvidenciaSoporte, HeredadoDe, RespuestaCambioSoporte } from '@operaciones/shared-types';
import { api, errorMessage, soportesCambioApi } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import FlitModal from './FlitModal';
import VisorPdf from './VisorPdf';
import { FlitEmpty } from './flitPageKit';
import { claseBoton } from './GradientButton';
import { toastOk } from './ToastFlito';
import BarraAccionesSoporte from './soportes/BarraAccionesSoporte';
import FranjaCambioSoportes from './soportes/FranjaCambioSoportes';
import AvisoValorCambio, { textoAvisoValor, toastConValor } from './soportes/AvisoValorCambio';
import { PanelEliminar, PanelReemplazar, type CierrePanel } from './soportes/PanelCambioSoporte';
import TarjetaEvidenciaSoportes, { ACCION_EVIDENCIA, fechaEvidencia } from './soportes/TarjetaEvidenciaSoportes';
import { rotuloSoporte, textoVacioGestion, toastEliminado, toastReemplazado } from './soportes/copy-cambio-soporte';
import { useGestionSoportes, type GestionSoportes } from './soportes/useGestionSoportes';

export type { GestionSoportes } from './soportes/useGestionSoportes';

export interface Soporte {
  id: string; origen: string; tipo: string; nombreArchivo: string; url: string; subidoEn: string;
  /** Épica #14783: solo en las 3 entradas de Gestión y sin enlace. */
  cambio?: CambioSoporteVista;
  /** Épica #14783 D5: trámite de donde llegó el comprobante (misma compañía), o null. */
  heredadoDe?: HeredadoDe | null;
}

/** Cómo se nombra cada origen en el visor. Lo que no esté aquí se muestra tal cual. `comprobante`: HU #12635 (lo escribe la puerta universal). */
const ORIGEN_SOPORTE: Record<string, string> = {
  soat: 'SOAT', impuesto: 'Impuesto', derecho: 'Derecho de tránsito', logistica: 'Logística', comprobante: 'Comprobante',
};


/** Botón de texto (Actualizar / Reintentar): hover y foco del kit, 44 px de alto táctil bajo `lg`. */
const BOTON_TEXTO = 'flit-focus rounded px-1 transition-colors hover:bg-[var(--kit-hover)] max-lg:min-h-11';
const BOTON_TEXTO_GESTION = `${BOTON_TEXTO} disabled:cursor-not-allowed disabled:opacity-60`;

const fechaCorta = (iso: string | null) =>
  (iso === null ? null : new Date(iso).toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: '2-digit' }));

type PanelAbierto = { accion: 'reemplazar' | 'eliminar'; soporte: Soporte } | null;

export default function VisorSoportes({ ruta, titulo, vacio, onClose, gestion }: {
  /** Endpoint que devuelve `Soporte[]`. P. ej. `/flito/tramites/<id>/soportes`. */
  ruta: string;
  /** Cómo se llama lo que se mira, en el encabezado. Normalmente su id de FLIT o su placa. */
  titulo: string;
  /** Qué decir cuando no hay ningún documento. El default habla de un trámite. */
  vacio?: string;
  onClose: () => void;
  /** Modo gestión (Épica #14783). Sin ella, el visor es de consulta, idéntico al de siempre. */
  gestion?: GestionSoportes;
}) {
  const [soportes, setSoportes] = useState<Soporte[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activo, setActivo] = useState<Soporte | null>(null);
  const [nonce, setNonce] = useState(0);
  // Modo gestión (sin `gestion` estos estados no se usan).
  const { hasFuncion } = useAuth();
  const g = useGestionSoportes(gestion, nonce);
  const [panel, setPanel] = useState<PanelAbierto>(null);
  // Aviso persistente del valor tras reemplazar un documento de impuesto; se limpia al «Actualizar» o con otro cambio.
  const [avisoValor, setAvisoValor] = useState<AvisoValor | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [anterior, setAnterior] = useState<{ ev: EvidenciaSoporte; doc: DocumentoAnterior } | null>(null);
  const [errorAnterior, setErrorAnterior] = useState(false);
  const [foco, setFoco] = useState<'reemplazar' | 'eliminar' | 'lista' | null>(null);
  const preferido = useRef<string | null>(null);
  const reemplazarRef = useRef<HTMLButtonElement>(null);
  const eliminarRef = useRef<HTMLButtonElement>(null);
  const tarjeta1Ref = useRef<HTMLElement>(null);
  const titulo1Ref = useRef<HTMLHeadingElement>(null);
  const lineaAnteriorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api.get<Soporte[]>(ruta)
      // El activo se conserva entre recargas: al pedir la lista de nuevo no se pierde de vista el
      // documento que se estaba mirando. Tras un cambio queda activo el nuevo (o el que quedó vigente).
      .then((s) => {
        const lista = Array.isArray(s) ? s : [];
        setSoportes(lista);
        setActivo((a) => lista.find((x) => x.id === (preferido.current ?? a?.id)) ?? lista[0] ?? null);
        preferido.current = null;
      })
      .catch((e) => setError(errorMessage(e)));
  }, [ruta, nonce]);

  // Foco tras cerrar el panel o tras un cambio confirmado (a11y de la spec).
  useEffect(() => {
    if (!foco) return;
    if (foco === 'reemplazar') reemplazarRef.current?.focus();
    else if (foco === 'eliminar') eliminarRef.current?.focus();
    else if (activo) document.querySelector<HTMLElement>(`[data-soporte-id="${activo.id}"]`)?.focus();
    else titulo1Ref.current?.focus();
    setFoco(null);
  }, [foco, activo, soportes]);

  useEffect(() => {
    if (!anterior) return;
    tarjeta1Ref.current?.scrollIntoView?.({ block: 'start' });
    lineaAnteriorRef.current?.focus();
  }, [anterior]);

  const recargar = () => { setNonce((n) => n + 1); };

  if (!gestion) {
    return (
      // `full`: un PDF a 448 px de ancho no se lee sin hacer zoom. El visor ocupa casi toda la
      // pantalla. Desde `lg` la lista de documentos es una columna lateral, que es la forma de no
      // gastar altura del documento en pastillas; bajo `lg` esa columna fija de 256 px dejaba la vista
      // previa en ~40 px en un teléfono (BUG #14569) y el aviso de PDF protegido salía recortado, así
      // que ahí la lista va arriba a todo el ancho, con altura acotada y su propio scroll, y el
      // documento debajo con el resto de la altura.
      <FlitModal title={`Documentos de ${titulo}`} onClose={onClose} full>
        {error && (
          <div role="status" className="flex flex-wrap items-center gap-3 text-sm">
            <p style={{ color: 'var(--kit-rojo-texto)' }}>{error}</p>
            <button type="button" className={`${BOTON_TEXTO} underline`} style={{ color: 'var(--color-action)' }}
              onClick={() => { setError(null); setNonce((n) => n + 1); }}>Reintentar</button>
          </div>
        )}
        {!soportes && !error && <p className="text-sm" style={{ color: 'var(--color-text-tertiary)' }}>Cargando…</p>}
        {soportes && soportes.length === 0 && (
          <FlitEmpty>{vacio ?? 'Este trámite no tiene ningún documento cargado todavía.'}</FlitEmpty>
        )}
        {soportes && soportes.length > 0 && (
          <div className="flex h-full min-h-0 flex-col gap-3 lg:flex-row lg:gap-4">
            <aside className="flex max-h-44 shrink-0 flex-col gap-2 overflow-y-auto lg:max-h-none lg:w-64">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span style={{ color: 'var(--color-text-secondary)' }}>{soportes.length} documento(s)</span>
                {/* Un comprobante cargado en otra pestaña aparece sin cerrar y volver a abrir. */}
                <button type="button" className={`${BOTON_TEXTO} underline`} style={{ color: 'var(--color-action)' }}
                  onClick={() => { setAvisoValor(null); setNonce((n) => n + 1); }}>Actualizar</button>
              </div>
              {soportes.map((s) => {
                const activa = activo?.id === s.id;
                return (
                  <button key={s.id} type="button" onClick={() => setActivo(s)} aria-pressed={activa}
                    className={'flit-focus shrink-0 rounded-[9px] border px-3 py-2 text-left text-xs transition-colors max-lg:min-h-11 '
                      + (activa ? '' : 'hover:bg-[var(--kit-hover)]')}
                    style={activa
                      ? { borderColor: 'var(--color-action)', background: 'color-mix(in srgb, var(--color-action) 10%, transparent)' }
                      : { borderColor: 'var(--color-border-control)' }}>
                    <div className="font-semibold" style={{ color: 'var(--color-action)' }}>
                      {ORIGEN_SOPORTE[s.origen] ?? s.origen}
                    </div>
                    <div className="break-all" style={{ color: 'var(--color-text-secondary)' }}>{s.nombreArchivo}</div>
                    <div style={{ color: 'var(--color-text-tertiary)' }}>{fechaCorta(s.subidoEn) ?? ''}</div>
                  </button>
                );
              })}
            </aside>
            <div className="min-h-0 min-w-0 flex-1">
              {activo && <VisorPdf key={activo.id} url={activo.url} nombre={activo.nombreArchivo} />}
            </div>
          </div>
        )}
      </FlitModal>
    );
  }

  // ── Modo gestión ────────────────────────────────────────────────────────────
  const { contexto, id: registroId } = gestion;
  const estado = g.estado;
  // Falla cerrado: sin estado cargado, sin la función o sin nada en curso, ningún documento muestra botones ni motivos.
  const acciones = !!estado && estado.vivo && hasFuncion('tramites.soportes.cambiar');
  const bloqueada = panel !== null;

  const exito = (r: RespuestaCambioSoporte, p: NonNullable<PanelAbierto>) => {
    setPanel(null);
    preferido.current = r.soporteVigente?.id ?? (p.accion === 'eliminar' ? p.soporte.cambio?.quedaVigente?.id ?? null : null);
    setFoco('lista');
    recargar();
    gestion.onCambio?.();
    const av = p.accion === 'reemplazar' ? r.avisoValor : undefined;
    setAvisoValor(av && textoAvisoValor(av) ? av : null);
    toastOk(p.accion === 'reemplazar' ? toastConValor(toastReemplazado(p.soporte.nombreArchivo), av) : toastEliminado(p.soporte, r.efectoAplicado));
  };
  const cerrarPanel = (c: CierrePanel) => {
    const abierto = panel;
    setPanel(null);
    if (c.recargar) recargar();
    if (c.focoReemplazar) setFoco('reemplazar');
    else if (!c.recargar && abierto) setFoco(abierto.accion);
  };
  const cancelar = () => { const abierto = panel; setPanel(null); if (abierto) setFoco(abierto.accion); };
  const verAnterior = async (ev: EvidenciaSoporte) => {
    setErrorAnterior(false);
    try {
      const doc = await soportesCambioApi.verAnterior(contexto, registroId, ev.id);
      setAnterior({ ev, doc });
    } catch { setErrorAnterior(true); }
  };
  const volverAVigentes = () => { setAnterior(null); setFoco('lista'); };

  const propsPanel = panel && {
    soporte: panel.soporte, contexto, registroId, estado,
    onCancelar: cancelar, onCerrar: cerrarPanel, onOcupado: setOcupado,
    onExito: (r: RespuestaCambioSoporte) => exito(r, panel),
  };

  return (
    <FlitModal title={`Documentos de ${titulo}`} onClose={onClose} full cierreBloqueado={ocupado}>
      <div className="flex flex-col gap-4" data-visor-gestion={contexto}>
        {estado && <FranjaCambioSoportes estado={estado} contexto={contexto} placa={gestion.placa} idFlit={titulo} />}
        {avisoValor && <AvisoValorCambio aviso={avisoValor} />}

        <section ref={tarjeta1Ref} aria-labelledby="tarjeta-vigentes-soportes" className="rounded-[9px] border p-3"
          style={{ borderColor: 'var(--color-border)' }}>
          <h3 id="tarjeta-vigentes-soportes" ref={titulo1Ref} tabIndex={-1} className="flit-focus m-0 mb-3 text-xs font-semibold"
            style={{ color: 'var(--color-text-secondary)' }}>
            1 · Documentos vigentes
          </h3>
          {error && (
            <div role="status" className="flex flex-wrap items-center gap-3 text-sm">
              <p className="m-0" style={{ color: 'var(--kit-rojo-texto)' }}>No pudimos cargar los documentos. Reintenta en un momento.</p>
              <button type="button" className={`${BOTON_TEXTO} underline`} style={{ color: 'var(--color-action)' }}
                onClick={() => { setError(null); recargar(); }}>Reintentar</button>
            </div>
          )}
          {!soportes && !error && <p className="m-0 text-sm" style={{ color: 'var(--color-text-tertiary)' }}>Cargando…</p>}
          {soportes && soportes.length === 0 && !anterior && <FlitEmpty>{textoVacioGestion(contexto)}</FlitEmpty>}
          {soportes && (soportes.length > 0 || anterior) && (
            <div className="flex flex-col gap-3 lg:flex-row lg:gap-4">
              <aside aria-label="Documentos vigentes" className="flex max-h-44 shrink-0 flex-col gap-2 overflow-y-auto lg:max-h-[75vh] lg:w-64">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span style={{ color: 'var(--color-text-secondary)' }}>{soportes.length} documento(s)</span>
                  <button type="button" className={`${BOTON_TEXTO_GESTION} underline`} style={{ color: 'var(--color-action)' }}
                    disabled={bloqueada} onClick={() => { setAvisoValor(null); recargar(); }}>Actualizar</button>
                </div>
                {soportes.map((s) => {
                  const activa = !anterior && activo?.id === s.id;
                  return (
                    <button key={s.id} type="button" data-soporte-id={s.id} disabled={bloqueada}
                      onClick={() => { setAnterior(null); setActivo(s); }} aria-pressed={activa}
                      className={'flit-focus shrink-0 rounded-[9px] border px-3 py-2 text-left text-xs transition-colors max-lg:min-h-11 '
                        + 'disabled:cursor-not-allowed disabled:opacity-60 '
                        + (activa ? '' : 'hover:bg-[var(--kit-hover)]')}
                      style={activa
                        ? { borderColor: 'var(--color-action)', background: 'color-mix(in srgb, var(--color-action) 10%, transparent)' }
                        : { borderColor: 'var(--color-border-control)' }}>
                      <div className="font-semibold" style={{ color: 'var(--color-action)' }}>{rotuloSoporte(s)}</div>
                      <div className="break-all" style={{ color: 'var(--color-text-secondary)' }}>{s.nombreArchivo}</div>
                      <div style={{ color: 'var(--color-text-tertiary)' }}>{fechaCorta(s.subidoEn) ?? ''}</div>
                      {s.heredadoDe && <div style={{ color: 'var(--color-text-secondary)' }}>Llegó del trámite {s.heredadoDe.idFlit}</div>}
                    </button>
                  );
                })}
              </aside>
              <div className="flex min-w-0 flex-1 flex-col gap-3">
                {anterior ? (
                  <div ref={lineaAnteriorRef} tabIndex={-1} className="flit-focus flex flex-wrap items-center justify-between gap-2 rounded">
                    <p className="m-0 text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                      Estás viendo un documento anterior ({ACCION_EVIDENCIA[anterior.ev.accion]} el {fechaEvidencia(anterior.ev.creadoEn)}). No es soporte vigente.
                    </p>
                    <button type="button" className={claseBoton('secondary', 'sm', 'max-lg:min-h-11')} onClick={volverAVigentes}>
                      Volver a los vigentes
                    </button>
                  </div>
                ) : activo && (
                  <BarraAccionesSoporte soporte={activo} acciones={acciones} conBarra={!panel}
                    reemplazarRef={reemplazarRef} eliminarRef={eliminarRef}
                    onReemplazar={() => setPanel({ accion: 'reemplazar', soporte: activo })}
                    onEliminar={() => setPanel({ accion: 'eliminar', soporte: activo })} />
                )}
                {!anterior && panel && propsPanel && (panel.accion === 'eliminar'
                  ? <PanelEliminar key={`e-${panel.soporte.id}`} {...propsPanel} />
                  : <PanelReemplazar key={`r-${panel.soporte.id}`} {...propsPanel} />)}
                {/* El documento con el resto de la altura (mín. ~60vh en móvil). */}
                <div className="h-[60vh] min-w-0 lg:h-[70vh]">
                  {anterior
                    ? <VisorPdf key={`ant-${anterior.ev.id}`} url={anterior.doc.url} nombre={anterior.doc.nombreArchivo} />
                    : activo && <VisorPdf key={activo.id} url={activo.url} nombre={activo.nombreArchivo} />}
                </div>
              </div>
            </div>
          )}
        </section>

        <TarjetaEvidenciaSoportes lista={g.evidencia} error={g.errorEvidencia} bloqueada={bloqueada} errorAnterior={errorAnterior}
          onReintentar={g.reintentarEvidencia} onVerAnterior={(ev) => { void verAnterior(ev); }} />
      </div>
    </FlitModal>
  );
}
