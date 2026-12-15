// Épica #15055, B2 + B3 PR 2 (ADR-0064 / ADR-0065) — muro de la cuenta: trámites en la cuenta, agregar/quitar y
// registrar viaje adicional reusando `ModalRegistrarViaje` (sin reescribirlo).
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  VENTANAS_MURO_DIAS, type AgregarACuentaDto, type FilaMuroCuentaDto, type ViajeLogistica,
  type ViajesLogisticaDeTramite, type VentanaMuroDias,
} from '@operaciones/shared-types';
import { ApiError, api } from '../../../../lib/api';
import { useAuth } from '../../../../lib/auth';
import { pesos } from '../../../../lib/pesos';
import { recogidaApi } from '../../../../lib/recogidaApi';
import { plural } from '../../../../lib/recogidaHoy';
import { codigoDe } from '../../../../lib/viajesCliente';
import { rutaViajesDeTramite, type FalloEscritura } from '../../../../lib/viajesLogistica';
import CampoFiltro, { type OpcionFiltro } from '../../../flit/CampoFiltro';
import { ErrorVista, Vacio } from '../../../flit/Cargador';
import FiltroSegmentado from '../../../flit/FiltroSegmentado';
import FlitModal from '../../../flit/FlitModal';
import { flitBtnSecondarySm } from '../../../flit/flitPageKit';
import InlineAlert from '../../../flit/InlineAlert';
import Paginacion from '../../../flit/Paginacion';
import { toastError, toastOk } from '../../../flit/ToastFlito';
import ModalRegistrarViaje, { type DatosRegistro } from '../ModalRegistrarViaje';
import { AvisoNoActualizado } from '../consolaLogistica';
import { CabeceraEtapa } from '../piezasTramos';
import AgregarPlaca from './AgregarPlaca';
import { ModalQuitarDeCuenta } from './DialogosMuro';
import TablaMuro from './TablaMuro';
import {
  ERROR_CARGA, ERROR_DATOS_VIAJE, PASTILLAS, SIN_PERMISO, TITULO_MURO, antetituloViaje, noSeQuita, placaDe,
  textoAgregada, textoErrorQuitar, textoLiquidado, textoQuitada, textoSinProveedor, textoVacio, textoYaNoEstaba,
  tituloLiquidado, type AccionCuenta,
} from './textosMuro';
import { paginasDe, useMuroCuenta } from './useMuroCuenta';

const ID_TOAST = 'muro-cuenta';
// El valor vacío es el de siempre (30 días): así el filtro solo se marca como puesto cuando se amplía.
const OPCIONES_VENTANA: OpcionFiltro[] = VENTANAS_MURO_DIAS.map((d, i) => ({ value: i === 0 ? '' : String(d), label: `Últimos ${d} días` }));
const ventanaDe = (v: string): VentanaMuroDias => VENTANAS_MURO_DIAS.find((d) => String(d) === v) ?? VENTANAS_MURO_DIAS[0];

function EsqueletoMuro() {
  return (
    <div role="status" aria-busy="true" aria-label="Cargando el muro de la cuenta…" data-kit="esqueleto" className="space-y-2">
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <div key={i} className="kit-esqueleto h-12 w-full opacity-60" />)}
    </div>
  );
}

/** Aviso que se queda en la página hasta cerrarlo. El botón va debajo: el kit no envuelve `accion` en pantallas estrechas. */
function AvisoMuro({ titulo, children, onCerrar }: { titulo: string; children: ReactNode; onCerrar: () => void }) {
  return (
    <InlineAlert tono="warn" titulo={titulo}>
      <p className="m-0">{children}</p>
      <div className="mt-3"><button type="button" className={flitBtnSecondarySm} onClick={onCerrar}>Entendido</button></div>
    </InlineAlert>
  );
}

type RegistroEstado =
  | { fila: FilaMuroCuentaDto; fase: 'cargando' }
  | { fila: FilaMuroCuentaDto; fase: 'error'; mensaje: string; reintentable: boolean }
  | { fila: FilaMuroCuentaDto; fase: 'listo'; datos: DatosRegistro };

export default function MuroCuenta({
  puedeOperar, puedeVerViajes = false, puedeRegistrarViajes = false, onVerViajes, onSinAcceso, sinCabecera = false,
}: {
  /** Agregar y quitar (`logistica.recogida.operar`). Sin ella, el muro se ve igual y sin acciones. */
  puedeOperar: boolean;
  /** Columna «Viajes adicionales». */
  puedeVerViajes?: boolean;
  /** «Registrar viaje adicional…» en el ⋮. */
  puedeRegistrarViajes?: boolean;
  /** «Ver viajes adicionales»: abre el detalle del trámite. `undefined` si el rol no los ve. */
  onVerViajes?: (tramiteId: string) => void;
  /** 403 al leer: la consola quita la etapa. */
  onSinAcceso: () => void;
  /** La etapa ya puso la cabecera «Cuenta» encima del segmentado. */
  sinCabecera?: boolean;
}) {
  const { refrescarSesion } = useAuth();
  const m = useMuroCuenta(onSinAcceso);
  const seccion = useRef<HTMLElement>(null);
  /** Lo último que se agregó: queda señalado, aunque la vista no lo traiga, hasta que el usuario cambie de vista. */
  const [reciente, setReciente] = useState<FilaMuroCuentaDto | null>(null);
  const [sinProveedor, setSinProveedor] = useState<FilaMuroCuentaDto | null>(null);
  /** Lo último que se agregó o se quitó estando ya liquidado. Puede convivir con el de sin proveedor. */
  const [liquidado, setLiquidado] = useState<{ fila: FilaMuroCuentaDto; accion: AccionCuenta } | null>(null);
  const [quitar, setQuitar] = useState<{ fila: FilaMuroCuentaDto; enviando: boolean; error: string | null; definitivo: boolean } | null>(null);
  const [registro, setRegistro] = useState<RegistroEstado | null>(null);
  const enCurso = useRef(false);

  const sinPermiso = useCallback(() => {
    toastError(SIN_PERMISO, undefined, { id: ID_TOAST });
    void refrescarSesion();
  }, [refrescarSesion]);

  const cambiar = (cambio: Parameters<typeof m.cambiar>[0]) => { setReciente(null); m.cambiar(cambio); };

  // Al pasar de página el paginador se vuelve a pintar: el foco va al muro, que empieza arriba.
  const [enfocar, setEnfocar] = useState(false);
  useEffect(() => {
    if (!enfocar || m.fase === 'cargando') return;
    setEnfocar(false);
    seccion.current?.focus();
  }, [enfocar, m.fase]);
  const irAPagina = (pagina: number) => { setEnfocar(true); cambiar({ pagina }); };

  // Sin aviso, se retira el que hubiera de ese mismo trámite: lo que decía ya no es cierto.
  const anotarLiquidado = (fila: FilaMuroCuentaDto, accion: AccionCuenta, avisar?: boolean) => setLiquidado((x) => (
    avisar ? { fila, accion } : x?.fila.tramiteId === fila.tramiteId ? null : x));

  const alAgregar = (r: Extract<AgregarACuentaDto, { resultado: 'agregada' }>) => {
    setReciente(r.fila);
    // Lo que hay que saber después queda en la página; si no hay nada, basta un toast.
    if (r.avisoSinProveedor) setSinProveedor(r.fila);
    anotarLiquidado(r.fila, 'agregada', r.avisoLiquidado);
    if (!r.avisoSinProveedor && !r.avisoLiquidado) toastOk(textoAgregada(r.fila), { id: ID_TOAST });
    m.aplicar(r.fila);
  };

  const confirmarQuitar = async () => {
    if (!quitar || enCurso.current) return;
    const { fila } = quitar;
    enCurso.current = true;
    setQuitar({ fila, enviando: true, error: null, definitivo: false });
    const salio = (como?: FilaMuroCuentaDto) => {
      setQuitar(null);
      setReciente((x) => (x?.tramiteId === fila.tramiteId ? null : x));
      setSinProveedor((x) => (x?.tramiteId === fila.tramiteId ? null : x));
      m.aplicar(como);
    };
    try {
      const r = await recogidaApi.quitarDeCuenta({ tramiteId: fila.tramiteId });
      if (!r.avisoLiquidado) toastOk(textoQuitada(r.fila), { id: ID_TOAST });
      anotarLiquidado(r.fila, 'quitada', r.avisoLiquidado);
      salio(r.fila);
    } catch (e) {
      const codigo = codigoDe(e);
      if (e instanceof ApiError && e.status === 403) { setQuitar(null); sinPermiso(); }
      else if (codigo === 'NO_AGREGADA') { toastError(textoYaNoEstaba(fila), undefined, { id: ID_TOAST }); anotarLiquidado(fila, 'quitada'); salio(); }
      else {
        const rechazo = noSeQuita(e);
        setQuitar({ fila, enviando: false, error: rechazo ?? textoErrorQuitar(e), definitivo: !!rechazo });
      }
    } finally {
      enCurso.current = false;
    }
  };

  const abrirRegistrar = async (fila: FilaMuroCuentaDto) => {
    setRegistro({ fila, fase: 'cargando' });
    try {
      const d = await api.get<ViajesLogisticaDeTramite>(rutaViajesDeTramite(fila.tramiteId));
      setRegistro({
        fila,
        fase: 'listo',
        datos: {
          tarifaVigente: d.tarifaVigente,
          proveedorSugerido: d.proveedorSugerido,
          envioExterno: d.envioExterno,
        },
      });
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) {
        setRegistro(null);
        toastError('No tiene permiso para registrar viajes.', undefined, { id: ID_TOAST });
        void refrescarSesion();
        return;
      }
      setRegistro({
        fila,
        fase: 'error',
        mensaje: ERROR_DATOS_VIAJE,
        reintentable: !(e instanceof ApiError && e.status === 403),
      });
    }
  };

  const alRegistrado = (viaje: ViajeLogistica) => {
    const fila = registro?.fila;
    setRegistro(null);
    if (fila) toastOk(`Viaje adicional registrado: ${placaDe(fila)}, ${pesos(viaje.valor)}.`, { id: ID_TOAST });
    m.aplicar();
    seccion.current?.focus();
  };

  const alFalloRegistro = (fallo: FalloEscritura) => {
    if (fallo.recargarLista) m.aplicar();
    if (fallo.bloquea) m.aplicar();
  };

  const { vista, fase, datos, cifras } = m;
  const enVista = !!reciente && !!datos?.filas.some((f) => f.tramiteId === reciente.tramiteId);
  const filas = datos ? (reciente && !enVista ? [reciente, ...datos.filas] : datos.filas) : [];
  const vacio = textoVacio(vista.filtro, vista.ventanaDias);

  return (
    <div className="space-y-4">
      {!sinCabecera && (
        <CabeceraEtapa titulo={TITULO_MURO} linea="Los trámites entregados y aprobados, y si entran a la cuenta de logística." />
      )}

      {puedeOperar && <AgregarPlaca onAgregada={alAgregar} onYaEntra={(f) => m.aplicar(f)} onSinPermiso={sinPermiso} />}

      {sinProveedor && (
        <AvisoMuro titulo={textoAgregada(sinProveedor)} onCerrar={() => { setSinProveedor(null); seccion.current?.focus(); }}>
          {textoSinProveedor(sinProveedor)}
        </AvisoMuro>
      )}
      {liquidado && (
        <AvisoMuro titulo={tituloLiquidado(liquidado.fila, liquidado.accion)} onCerrar={() => { setLiquidado(null); seccion.current?.focus(); }}>
          {textoLiquidado(liquidado.fila, liquidado.accion)}
        </AvisoMuro>
      )}

      {m.desactualizado && <AvisoNoActualizado onReintentar={m.reintentar} />}

      <section ref={seccion} tabIndex={-1} aria-label={TITULO_MURO} className="card flit-focus mt-0! space-y-4">
        {/* Siempre a la vista, también en error y en vacío: la ventana es una salida del vacío. */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <FiltroSegmentado ariaLabel="Filtrar el muro" valor={vista.filtro} onCambio={(filtro) => cambiar({ filtro })}
            opciones={PASTILLAS.map((p) => ({ valor: p.valor, etiqueta: cifras ? `${p.texto} (${cifras[p.cifra].toLocaleString('es-CO')})` : p.texto }))} />
          <div className="w-full sm:w-[200px]">
            <CampoFiltro tipo="unica" rotulo="Periodo" opciones={OPCIONES_VENTANA}
              valor={vista.ventanaDias === VENTANAS_MURO_DIAS[0] ? '' : String(vista.ventanaDias)}
              onCambio={(v) => cambiar({ ventanaDias: ventanaDe(v) })} />
          </div>
        </div>

        <p className="sr-only" role="status">{fase === 'ok' && datos ? `${plural(datos.total, 'trámite', 'trámites')} en el muro.` : ''}</p>

        {fase === 'cargando' && <EsqueletoMuro />}
        {fase === 'error' && <ErrorVista texto={ERROR_CARGA} onReintentar={m.reintentar} />}
        {fase === 'ok' && datos && (
          <>
            {filas.length > 0 && (
              <TablaMuro filas={filas} reciente={reciente?.tramiteId ?? null} fueraDeVista={!enVista}
                puedeOperar={puedeOperar} puedeVerViajes={puedeVerViajes} puedeRegistrarViajes={puedeRegistrarViajes}
                onVerViajes={onVerViajes} onRegistrar={(fila) => { void abrirRegistrar(fila); }}
                onQuitar={(fila) => setQuitar({ fila, enviando: false, error: null, definitivo: false })} />
            )}
            {datos.filas.length === 0 ? (
              <Vacio texto={vacio.texto} detalle={vacio.detalle}
                accion={vista.filtro !== 'todos' ? (
                  <button type="button" className={flitBtnSecondarySm} onClick={() => cambiar({ filtro: 'todos' })}>Ver todos</button>
                ) : undefined} />
            ) : (
              <Paginacion total={datos.total} page={datos.pagina} totalPaginas={paginasDe(datos)} sustantivo="trámites" singular="trámite"
                onPrev={() => irAPagina(datos.pagina - 1)} onNext={() => irAPagina(datos.pagina + 1)} />
            )}
          </>
        )}
      </section>

      {quitar && (
        <ModalQuitarDeCuenta fila={quitar.fila} enviando={quitar.enviando} error={quitar.error} definitivo={quitar.definitivo}
          foco={seccion} onCerrar={() => setQuitar(null)} onConfirmar={() => { void confirmarQuitar(); }} />
      )}

      {registro?.fase === 'cargando' && (
        <FlitModal title="Registrar viaje adicional" antetitulo={antetituloViaje(registro.fila)} wide
          onClose={() => setRegistro(null)} restoreFocusRef={seccion}>
          <div role="status" aria-busy="true" aria-label="Cargando los datos del viaje…" data-kit="esqueleto" className="space-y-5">
            <div className="space-y-2"><div className="kit-esqueleto h-3 w-24" /><div className="kit-esqueleto h-10 w-full opacity-60" /></div>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              {[0, 1].map((i) => <div key={i} className="space-y-2"><div className="kit-esqueleto h-3 w-32" /><div className="kit-esqueleto h-28 w-full opacity-60" /></div>)}
            </div>
          </div>
        </FlitModal>
      )}
      {registro?.fase === 'error' && (
        <FlitModal title="Registrar viaje adicional" antetitulo={antetituloViaje(registro.fila)} wide
          onClose={() => setRegistro(null)} restoreFocusRef={seccion}>
          <ErrorVista texto={registro.mensaje}
            onReintentar={registro.reintentable ? () => { void abrirRegistrar(registro.fila); } : undefined} />
        </FlitModal>
      )}
      {registro?.fase === 'listo' && (
        <ModalRegistrarViaje
          tramiteId={registro.fila.tramiteId}
          antetitulo={antetituloViaje(registro.fila)}
          datos={registro.datos}
          restoreFocusRef={seccion}
          onClose={() => setRegistro(null)}
          onRegistrado={alRegistrado}
          onFallo={alFalloRegistro}
        />
      )}
    </div>
  );
}
