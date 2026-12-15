// Épica #15021 (B4-UI) — «Direcciones de entrega» de UNA compañía (UX `docs/ux/logistica-direcciones-15021.md` §5;
// maqueta `docs/ux/maquetas/epica-15021-direcciones/LibretaDirecciones.tsx`). Vive en dos entradas:
//   · Clientes → `ModalCliente` → pestaña «Direcciones de entrega» (variante `lista`; fase 1a);
//   · consola de Logística → pestaña «Direcciones de entrega» (variante `tabla`: tabla desde `lg` y lista por debajo,
//     con `useDesdeLg()` como `TabActas`; fase 2).
// API (`direccionesApi`): GET de las activas al montar; alta y edición en `FormDireccion`; «Marcar como predeterminada»
// y «Desactivar» aquí. Nunca DELETE. Calco de «Motivos de viaje» (tabla del kit, «Editar» + `MenuFila`, confirmación
// al desactivar, 404 = toast y recarga) y de «Envío de soportes» (el formulario reemplaza la lista: nunca un modal sobre
// otro). Cuatro estados: cargando (esqueleto de esta vista), error con «Reintentar», vacío con la primaria dentro, lleno.
//
// Regla 16: contacto y teléfono se pintan en la lista y nada más; los toasts nombran solo el alias.
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { TOPE_DIRECCIONES_ACTIVAS, type DireccionClienteDto } from '@operaciones/shared-types';
import InlineAlert from '../../../flit/InlineAlert';
import { MenuFila } from '../../../flit/MenuFila';
import StatusChip from '../../../flit/StatusChip';
import { ErrorVista, Vacio } from '../../../flit/Cargador';
import { toastError, toastOk } from '../../../flit/ToastFlito';
import {
  FlitTable, FlitTh, FlitTr, flitBtnDanger, flitBtnPrimary, flitBtnSecondary, flitBtnSecondarySm,
} from '../../../flit/flitPageKit';
import { useDesdeLg } from '../../../shell/useDesdeLg';
import FormDireccion from './FormDireccion';
import { ApiError } from '../../../../lib/api';
import { direccionesApi, esDireccionNoEncontrada, esSoloLectura } from './direccionesApi';
import { COPY_DIRECCIONES as C, TOAST_DIRECCIONES, ordenarDirecciones, textoContacto } from './direccionesUi';
import { Botonera, DosLineas, TINTA_1, TINTA_2 } from '../hoy/piezasHoy';

/** `lista` en la ficha de Clientes (modal de 672 px: cinco columnas no caben); `tabla` en la consola: tabla desde `lg`
 *  y lista por debajo. Mismos datos, acciones, textos y estados. */
export type VarianteLibreta = 'lista' | 'tabla';

type Modo = { tipo: 'lista' } | { tipo: 'nueva' } | { tipo: 'editar'; id: string } | { tipo: 'desactivar'; id: string };
const CELDA = `px-4 py-2.5 text-sm ${TINTA_1}`;

/** Esqueleto de ESTA vista: la barra de arriba y tres filas (más altas en la lista). */
function Esqueleto({ etiqueta, comoTabla }: { etiqueta: string; comoTabla: boolean }) {
  return (
    <div role="status" aria-label={etiqueta} data-kit="esqueleto" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="kit-esqueleto h-4 w-[30rem] max-w-full opacity-60" />
        <div className="kit-esqueleto h-10 w-44 !rounded-full" />
      </div>
      <div className="kit-esqueleto h-9 w-full" />
      {[0, 1, 2].map((i) => <div key={i} className={`kit-esqueleto w-full opacity-60 ${comoTabla ? 'h-12' : 'h-20'}`} />)}
    </div>
  );
}

/** Contacto en la celda de la tabla: nombre arriba y teléfono abajo, o «Sin contacto». */
function Contacto({ d }: { d: DireccionClienteDto }) {
  if (d.contactoNombre && d.contactoTelefono) return <DosLineas arriba={d.contactoNombre} abajo={d.contactoTelefono} />;
  if (d.contactoNombre || d.contactoTelefono) return <span>{d.contactoNombre ?? d.contactoTelefono}</span>;
  return <span className={TINTA_2}>Sin contacto</span>;
}

export default function LibretaDirecciones({ companiaId, companiaNombre, puedeGestionar: conFuncion, variante = 'lista', onSinAcceso }: {
  /** `clients.id` (entero interno, opaco). */
  companiaId: number;
  companiaNombre: string;
  /** `logistica.direcciones.gestionar`. Sin ella la libreta es de solo lectura: ni acciones ni primaria. */
  puedeGestionar: boolean;
  variante?: VarianteLibreta;
  /** El GET respondió 403: quien la monta quita la entrada (patrón `perder(...)` de la consola). */
  onSinAcceso?: () => void;
}) {
  const desdeLg = useDesdeLg();
  const comoTabla = variante === 'tabla' && desdeLg;
  const idTope = useId();
  const idDesactivar = useId();
  const [carga, setCarga] = useState<'cargando' | 'error' | 'ok'>('cargando');
  const [lista, setLista] = useState<DireccionClienteDto[]>([]);
  const [soloLectura, setSoloLectura] = useState(false);
  const [modo, setModo] = useState<Modo>({ tipo: 'lista' });
  const [desactivando, setDesactivando] = useState(false);
  const [marcando, setMarcando] = useState<string | null>(null);
  const [enfocarAgregar, setEnfocarAgregar] = useState(false);
  const pedido = useRef(0);
  const sinAccesoRef = useRef(onSinAcceso);
  sinAccesoRef.current = onSinAcceso;
  const agregarRef = useRef<HTMLButtonElement>(null);
  const topeRef = useRef<HTMLDivElement>(null);
  const confirmarRef = useRef<HTMLHeadingElement>(null);
  /** ADR-0065, R41: al proveedor de una compañía con la logística apagada se le muestra la libreta y no la cambia. */
  const puedeGestionar = conFuncion && !soloLectura;
  const llena = lista.length >= TOPE_DIRECCIONES_ACTIVAS;
  const predeterminada = lista.find((d) => d.predeterminada) ?? null;

  /** GET de la libreta. `silenciosa`: sin esqueleto (recarga tras un 404 o un tope), la lista sigue a la vista. */
  const cargar = useCallback((silenciosa = false) => {
    const n = ++pedido.current;
    if (!silenciosa) setCarga('cargando');
    direccionesApi.deCompania(companiaId)
      .then((r) => {
        if (n !== pedido.current) return;
        setLista(ordenarDirecciones(r.direcciones));
        setSoloLectura(r.soloLectura);
        setCarga('ok');
      })
      .catch((e: unknown) => {
        if (n !== pedido.current) return;
        if (e instanceof ApiError && e.status === 403 && sinAccesoRef.current) { sinAccesoRef.current(); return; }
        setCarga('error');
      });
  }, [companiaId]);

  useEffect(() => {
    cargar();
    return () => { pedido.current += 1; };
  }, [cargar]);

  // Al cerrar el formulario o la confirmación (o al quedar vacía), el foco vuelve a «Agregar dirección». Con el tope,
  // el botón está deshabilitado y no recibe foco: va al aviso que explica por qué.
  useEffect(() => {
    if (!enfocarAgregar || modo.tipo !== 'lista' || carga !== 'ok') return;
    setEnfocarAgregar(false);
    const boton = agregarRef.current;
    if (boton && !boton.disabled) boton.focus();
    else topeRef.current?.focus();
  }, [enfocarAgregar, modo.tipo, carga]);

  useEffect(() => {
    if (modo.tipo === 'desactivar') confirmarRef.current?.focus({ preventScroll: true });
  }, [modo.tipo]);

  const volver = () => { setModo({ tipo: 'lista' }); setEnfocarAgregar(true); };

  /** 404: ya la desactivó otra persona. Toast, lista al día y de vuelta a la lista (calco de «Motivos de viaje»). */
  const recargarPor404 = () => {
    toastError(C.noEncontrada, undefined, { id: TOAST_DIRECCIONES.error });
    volver();
    cargar(true);
  };

  /** 403: apagaron la logística con la pantalla abierta. La libreta queda a la vista, sin acciones y con su porqué. */
  const pasarASoloLectura = () => { setSoloLectura(true); volver(); };

  const alGuardar = (d: DireccionClienteDto, nueva: boolean) => {
    setLista((xs) => ordenarDirecciones([
      ...xs.filter((x) => x.id !== d.id).map((x) => (d.predeterminada ? { ...x, predeterminada: false } : x)), d,
    ]));
    toastOk(nueva ? C.okAgregada(d.alias) : C.okEditada(d.alias), { id: TOAST_DIRECCIONES.ok });
    volver();
  };

  const marcar = async (d: DireccionClienteDto) => {
    if (marcando) return;
    setMarcando(d.id);
    try {
      const r = await direccionesApi.marcarPredeterminada(d.id);
      setLista((xs) => ordenarDirecciones(xs.map((x) => (x.id === r.id ? r : { ...x, predeterminada: false }))));
      toastOk(C.okPredeterminada(r.alias), { id: TOAST_DIRECCIONES.ok });
    } catch (e) {
      if (esDireccionNoEncontrada(e)) recargarPor404();
      else if (esSoloLectura(e)) pasarASoloLectura();
      else toastError(C.errorPredeterminada(d.alias), undefined, { id: TOAST_DIRECCIONES.error });
    } finally {
      setMarcando(null);
    }
  };

  const desactivar = async (d: DireccionClienteDto) => {
    setDesactivando(true);
    try {
      await direccionesApi.desactivar(d.id);
      setLista((xs) => xs.filter((x) => x.id !== d.id));
      toastOk(C.okDesactivada(d.alias), { id: TOAST_DIRECCIONES.ok });
      volver();
    } catch (e) {
      if (esDireccionNoEncontrada(e)) recargarPor404();
      else if (esSoloLectura(e)) pasarASoloLectura();
      else toastError(C.errorDesactivar(d.alias), undefined, { id: TOAST_DIRECCIONES.error });
    } finally {
      setDesactivando(false);
    }
  };

  if (carga === 'cargando') return <Esqueleto etiqueta={C.cargando(companiaNombre)} comoTabla={comoTabla} />;
  if (carga === 'error') return <ErrorVista texto={C.errorCarga} onReintentar={() => cargar()} />;

  if (puedeGestionar && (modo.tipo === 'nueva' || modo.tipo === 'editar')) {
    const editando = modo.tipo === 'editar' ? lista.find((d) => d.id === modo.id) ?? null : null;
    return (
      <FormDireccion key={editando?.id ?? 'nueva'} companiaId={companiaId} companiaNombre={companiaNombre} editando={editando}
        predeterminadaActual={predeterminada && predeterminada.id !== editando?.id ? predeterminada.alias : null}
        otras={lista.filter((d) => d.id !== editando?.id)} onCancelar={volver} onGuardada={alGuardar}
        onNoEncontrada={recargarPor404} onTope={() => cargar(true)} onSoloLectura={pasarASoloLectura} />
    );
  }

  const aDesactivar = modo.tipo === 'desactivar' ? lista.find((x) => x.id === modo.id) : undefined;
  if (puedeGestionar && aDesactivar) {
    const d = aDesactivar;
    return (
      <section aria-labelledby={idDesactivar}>
        <h3 id={idDesactivar} ref={confirmarRef} tabIndex={-1} className={`flit-focus m-0 rounded-md text-base font-semibold ${TINTA_1}`}>
          {C.tituloDesactivar(d.alias)}
        </h3>
        <p className={`mb-0 mt-2 max-w-[70ch] text-sm ${TINTA_2}`}>{C.textoDesactivar}</p>
        <div className="mt-3 break-words rounded-[9px] border border-[color:var(--color-border)] px-3 py-2.5 text-sm">
          <p className={`m-0 ${TINTA_1}`}>{d.direccion} · {d.municipio}</p>
          {d.indicaciones && <p className={`m-0 mt-0.5 ${TINTA_2}`}>{d.indicaciones}</p>}
        </div>
        {d.predeterminada && (
          <div className="mt-3">
            <InlineAlert tono="warn" titulo={C.avisoPredeterminada}>
              <p className="m-0">{C.avisoPredeterminadaDetalle(companiaNombre)}</p>
            </InlineAlert>
          </div>
        )}
        <Botonera>
          <button type="button" className={`${flitBtnSecondary} w-full sm:w-auto`} disabled={desactivando} onClick={volver}>Cancelar</button>
          <button type="button" className={`${flitBtnDanger} w-full sm:w-auto`} disabled={desactivando} aria-busy={desactivando || undefined}
            onClick={() => { void desactivar(d); }}>
            {desactivando ? 'Desactivando…' : 'Desactivar'}
          </button>
        </Botonera>
      </section>
    );
  }

  const avisoSoloLectura = soloLectura && (
    <div ref={topeRef} tabIndex={-1} className="flit-focus rounded-md">
      <InlineAlert tono="info"><p className="m-0">{C.soloLectura}</p></InlineAlert>
    </div>
  );

  // Vacío: un solo mensaje y la primaria dentro. El kit no tiene pin de mapa: `ruta`, el ícono de Logística.
  if (lista.length === 0) {
    return (<>
      {avisoSoloLectura}
      <Vacio icono="ruta" texto={C.vacio(companiaNombre)} detalle={puedeGestionar ? C.vacioDetalle : C.vacioDetalleSoloVer}
        accion={puedeGestionar
          ? <button ref={agregarRef} type="button" className={flitBtnPrimary} onClick={() => setModo({ tipo: 'nueva' })}>Agregar dirección</button>
          : undefined} />
    </>);
  }

  /** «Editar» a la vista y el ⋮ con lo demás (calco de «Motivos de viaje»). */
  const acciones = (d: DireccionClienteDto) => (
    <div className="flex shrink-0 flex-wrap items-center gap-1">
      <button type="button" className={flitBtnSecondarySm} aria-label={`Editar ${d.alias}`}
        onClick={() => setModo({ tipo: 'editar', id: d.id })}>Editar</button>
      <MenuFila etiqueta={`Acciones de ${d.alias}`} opciones={[
        ...(d.predeterminada ? [] : [{ id: 'predeterminada', texto: 'Marcar como predeterminada', onElegir: () => { void marcar(d); } }]),
        { id: 'desactivar', texto: 'Desactivar', tono: 'peligro' as const, onElegir: () => setModo({ tipo: 'desactivar', id: d.id }) },
      ]} />
    </div>
  );
  const alias = (d: DireccionClienteDto) => (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span className="font-semibold">{d.alias}</span>
      {d.predeterminada && <StatusChip tone="active">Predeterminada</StatusChip>}
    </span>
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <p className={`m-0 max-w-[70ch] text-sm ${TINTA_2}`}>{C.arriba}</p>
        {puedeGestionar && (
          <button ref={agregarRef} type="button" className={`${flitBtnPrimary} w-full shrink-0 self-start sm:w-auto`} disabled={llena}
            aria-describedby={llena ? idTope : undefined} onClick={() => setModo({ tipo: 'nueva' })}>
            Agregar dirección
          </button>
        )}
      </div>

      {avisoSoloLectura}
      {llena && puedeGestionar && (
        <div id={idTope} ref={topeRef} tabIndex={-1} className="flit-focus rounded-md">
          <InlineAlert tono="info" titulo={C.topeTitulo(companiaNombre)}><p className="m-0">{C.topeDetalle}</p></InlineAlert>
        </div>
      )}

      {comoTabla ? (
        <FlitTable label={C.lista(companiaNombre)}>
          <thead>
            <FlitTr>
              <FlitTh>Alias</FlitTh><FlitTh>Dirección</FlitTh><FlitTh>Municipio</FlitTh><FlitTh>Contacto</FlitTh>
              {puedeGestionar && <FlitTh>Acciones</FlitTh>}
            </FlitTr>
          </thead>
          <tbody>
            {lista.map((d) => (
              <FlitTr key={d.id}>
                <td className={CELDA}>{alias(d)}</td>
                <td className={CELDA}>{d.indicaciones ? <DosLineas arriba={d.direccion} abajo={d.indicaciones} /> : d.direccion}</td>
                <td className={CELDA}>{d.municipio}</td>
                <td className={CELDA}><Contacto d={d} /></td>
                {puedeGestionar && <td className="px-4 py-2.5">{acciones(d)}</td>}
              </FlitTr>
            ))}
          </tbody>
        </FlitTable>
      ) : (
        <ul aria-label={C.lista(companiaNombre)}
          className="m-0 list-none divide-y divide-[color:var(--color-border)] rounded-[9px] border border-[color:var(--color-border)] p-0">
          {lista.map((d) => (
            <li key={d.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
              <div className={`min-w-0 break-words text-sm ${TINTA_1}`}>
                <p className="m-0">{alias(d)}</p>
                <p className="m-0 mt-1">{d.direccion} · {d.municipio}</p>
                {d.indicaciones && <p className={`m-0 ${TINTA_2}`}>{d.indicaciones}</p>}
                <p className={`m-0 ${TINTA_2}`}>{textoContacto(d)}</p>
              </div>
              {puedeGestionar && acciones(d)}
            </li>
          ))}
        </ul>
      )}
      <p className={`m-0 text-xs ${TINTA_2}`}>{C.pie(lista.length)}</p>
    </div>
  );
}
