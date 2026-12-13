// Épica #15021, B3U-b — «En camino» (`GET /api/flito/logistica/flit/en-camino`, G1; UX §5, §6 y §11).
// Autónoma (acordado con S1): carga por `lib/logisticaTramosApi.ts` y trae sus cuatro estados, así la consola por etapas
// de B5U la monta tal cual. Recibe por props solo lo que no puede saber: el 403 que quita la pestaña y el aviso de que
// otra vista cambió. Lo que viene hacia FLIT va por mensajero, con su primaria «Recibí todo lo de …» y la excepción
// «No llegó» por documento; lo que llega por correo se recibe con `ModalRecepcionCorreo`. Con sesión: sin lienzo de
// firma (AC8). Sin `logistica.flit.recibir` o con enlace (el coordinador del proveedor), solo lectura.
import { useEffect, useRef, useState } from 'react';
import type {
  DocumentoEnCaminoDto, DocumentoPorCorreoDto, EnCaminoDto, RecepcionDto,
} from '@operaciones/shared-types';
import { ApiError } from '../../../../lib/api';
import { useAuth } from '../../../../lib/auth';
import {
  crearClaveIdempotente, errorFlit, obtenerEnCamino, recibirDeMensajero, type ClaveIdempotente,
} from '../../../../lib/logisticaTramosApi';
import { plural } from '../../../../lib/recogidaHoy';
import { armarRecepcion, conPunto } from '../../../../lib/tramos';
import { ErrorVista, Vacio } from '../../../flit/Cargador';
import { FlitCard } from '../../../flit/flitPageKit';
import { toastError, toastOk } from '../../../flit/ToastFlito';
import { AvisoNoActualizado } from '../consolaLogistica';
import { H2_HOY, TINTA_2 } from '../hoy/piezasHoy';
import { CabeceraEtapa, EsqueletoEtapa } from '../piezasTramos';
import CorreoEnCamino, { claveCorreo, recibiblePorCorreo } from './CorreoEnCamino';
import GrupoMensajero from './GrupoMensajero';
import ModalNoLlego from './ModalNoLlego';
import ModalRecepcionCorreo from './ModalRecepcionCorreo';

/** Función de «Recibir en FLIT» (0366 de N2): recibir de un mensajero y por correo. */
export const FUNCION_FLIT_RECIBIR = 'logistica.flit.recibir';

type Carga = 'cargando' | 'error' | 'ok';

function textoRecibido(r: RecepcionDto, mensajero: string): string {
  const uno = r.recibidos === 1;
  const base = `${uno ? 'Recibido' : 'Recibidos'} en FLIT: ${plural(r.recibidos, 'documento', 'documentos')} de ${conPunto(mensajero)}`;
  if (r.excepciones === 0) return `${base} Ya ${uno ? 'está' : 'están'} en «En FLIT».`;
  return `${base} ${r.excepciones === 1 ? 'El que no llegó sigue' : `Los ${r.excepciones} que no llegaron siguen`} en camino con su motivo.`;
}

export default function SeccionEnCamino({ onSinAcceso, onCambio, conCabecera = true }: {
  /** 403 al leer: la consola quita la pestaña. */
  onSinAcceso: () => void;
  /** Una recepción cambió otras vistas (actas que se cierran): la consola las refresca. */
  onCambio?: () => void;
  /**
   * B5U (spec §7.2): la etapa «En camino» pone su propia cabecera y, debajo, «Recogido, sin viaje»; esta sección va
   * después, sin la suya. Por defecto la trae, como en B3U-b.
   */
  conCabecera?: boolean;
}) {
  const { hasFuncion, tipoEnlace } = useAuth();
  const esProveedor = tipoEnlace === 'proveedor';
  const sinEnlace = !tipoEnlace || tipoEnlace === 'ninguno';
  const puedeRecibir = hasFuncion(FUNCION_FLIT_RECIBIR) && sinEnlace;

  const [carga, setCarga] = useState<Carga>('cargando');
  const [datos, setDatos] = useState<EnCaminoDto | null>(null);
  const [desactualizado, setDesactualizado] = useState(false);
  const [noLlego, setNoLlego] = useState<ReadonlyMap<string, string>>(() => new Map());
  const [modalNoLlego, setModalNoLlego] = useState<{ doc: DocumentoEnCaminoDto; mensajero: string } | null>(null);
  const [recibiendo, setRecibiendo] = useState<number | null>(null);
  const [abiertos, setAbiertos] = useState<Record<string, boolean>>({});
  const [selCorreo, setSelCorreo] = useState<Set<string>>(() => new Set());
  // El modal de correo trabaja sobre lo marcado AL ABRIRLO: si la lista recarga (409), lo quitado sigue a la vista con su chip.
  const [modalCorreo, setModalCorreo] = useState<DocumentoPorCorreoDto[] | null>(null);
  const claves = useRef(new Map<number, ClaveIdempotente>());
  const recibiendoRef = useRef(false);
  const vistos = useRef(new Set<string>());
  const hayDatos = useRef(false);
  const pedido = useRef(0);
  const vivo = useRef(true);
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);

  // Las marcas «No llegó» de una recepción anterior llegan ya puestas la primera vez que se ve el documento; después
  // manda lo que haga el usuario («Deshacer» la recibe en esta recepción). Lo «visto» se anota FUERA del updater: con
  // `StrictMode` React lo llama dos veces y la segunda ya no traería la marca del API. El updater queda puro.
  const aplicarDatos = (d: EnCaminoDto) => {
    const delApi = new Map<string, string>();
    for (const g of d.grupos) {
      for (const doc of g.documentos) {
        if (vistos.current.has(doc.documentoId)) continue;
        vistos.current.add(doc.documentoId);
        if (doc.noLlego) delApi.set(doc.documentoId, doc.noLlego.motivo);
      }
    }
    setNoLlego((prev) => {
      const siguiente = new Map<string, string>();
      for (const g of d.grupos) {
        for (const doc of g.documentos) {
          const marca = prev.get(doc.documentoId) ?? delApi.get(doc.documentoId);
          if (marca !== undefined) siguiente.set(doc.documentoId, marca);
        }
      }
      return siguiente;
    });
    const enLista = new Set(d.porCorreo.map(claveCorreo));
    setSelCorreo((s) => new Set([...s].filter((k) => enLista.has(k))));
    setDatos(d);
  };

  const cargar = (silencioso = false) => {
    const id = ++pedido.current;
    if (!silencioso) setCarga('cargando');
    obtenerEnCamino()
      .then((d) => {
        if (!vivo.current || id !== pedido.current) return;
        aplicarDatos(d);
        hayDatos.current = true;
        setCarga('ok');
        setDesactualizado(false);
      })
      .catch((e: unknown) => {
        if (!vivo.current || id !== pedido.current) return;
        if (e instanceof ApiError && e.status === 403) { onSinAcceso(); return; }
        if (silencioso && hayDatos.current) setDesactualizado(true);
        else setCarga('error');
      });
  };
  const cargarVigente = useRef(cargar);
  cargarVigente.current = cargar;
  useEffect(() => { cargarVigente.current(); }, []);

  const claveDe = (mensajeroId: number) => {
    let c = claves.current.get(mensajeroId);
    if (!c) { c = crearClaveIdempotente(); claves.current.set(mensajeroId, c); }
    return c;
  };

  /**
   * Arma el cuerpo con el grupo y las marcas «No llegó» que hay en pantalla AL PULSAR, también desde el «Reintentar» del
   * toast (que llama a la versión vigente de esta función, no a la del primer intento): si entre el fallo y el reintento
   * el operador marcó o deshizo un «No llegó», sale lo que la fila muestra. Con otro cuerpo, `clave.para` abre otra
   * `Idempotency-Key`; con el mismo, la reusa.
   */
  const recibir = async (mensajeroId: number) => {
    const g = datos?.grupos.find((x) => x.mensajero.id === mensajeroId);
    if (!g) return;
    const { cuerpo, recibibles } = armarRecepcion(g.mensajero.id, g.documentos, noLlego);
    if (recibibles === 0 || recibiendoRef.current) return;
    const clave = claveDe(g.mensajero.id);
    const k = clave.para(cuerpo);
    recibiendoRef.current = true;
    setRecibiendo(g.mensajero.id);
    try {
      const r = await recibirDeMensajero(cuerpo, k);
      clave.olvidar();
      toastOk(textoRecibido(r, g.mensajero.nombre), { id: `recepcion-${g.mensajero.id}` });
      cargar(true);
      onCambio?.();
    } catch (e) {
      const err = errorFlit(e, 'recibir', { mensajero: g.mensajero.nombre });
      if (!err.reintentable) clave.olvidar();
      toastError(err.texto, err.reintentable ? () => void recibirVigente.current(mensajeroId) : undefined, { id: `recepcion-${g.mensajero.id}` });
      if (err.recargar) cargar(true);
    } finally {
      recibiendoRef.current = false;
      if (vivo.current) setRecibiendo(null);
    }
  };
  const recibirVigente = useRef(recibir);
  recibirVigente.current = recibir;

  if (carga === 'cargando') return <EsqueletoEtapa etiqueta="Cargando lo que viene en camino" conCabecera={conCabecera} />;
  if (carga === 'error' || !datos) {
    return (
      <FlitCard>
        <ErrorVista texto="No pudimos cargar lo que viene en camino. Revise su conexión e inténtelo de nuevo." onReintentar={() => cargar()} />
      </FlitCard>
    );
  }

  const { grupos, porCorreo } = datos;
  const correoMarcado = porCorreo.filter((d) => selCorreo.has(claveCorreo(d)) && recibiblePorCorreo(d));
  // Lo que el modal de correo necesita saber tras su 422 de proveedor: qué compañías trae sin él la última lectura.
  const companiasSinProveedor = new Set(porCorreo.filter((d) => !recibiblePorCorreo(d)).map((d) => d.compania.id));
  const alternar = (k: string) => setAbiertos((a) => ({ ...a, [k]: !(a[k] ?? true) }));

  return (
    <div className="space-y-4">
      {conCabecera && <CabeceraEtapa titulo="En camino a FLIT" linea={esProveedor
        ? 'Lo que sus mensajeros llevan a FLIT y lo que se espera por correo. FLIT confirma la recepción cuando se lo entregan.'
        : 'Lo que los mensajeros traen de los organismos y lo que llega por correo. Cuando le entreguen los documentos, confírmelo aquí: queda registrado con su usuario y la hora, sin firma.'} />}
      {desactualizado && <AvisoNoActualizado onReintentar={() => cargar(true)} />}

      {grupos.length === 0 && porCorreo.length === 0 ? (
        <FlitCard>
          <Vacio texto="Nada en camino a FLIT."
            detalle={esProveedor
              ? 'Cuando uno de sus mensajeros cierre una OT con destino FLIT, aparece aquí con lo que lleva.'
              : 'Cuando un mensajero cierre una OT con destino FLIT, sus documentos aparecen aquí, por mensajero. Lo que se marque «Llega por correo a FLIT» en «Hoy» también se espera aquí.'} />
        </FlitCard>
      ) : (
        <>
          <section aria-labelledby="en-camino-con-mensajero" className="space-y-3">
            <h2 id="en-camino-con-mensajero" className={H2_HOY}>
              Con mensajero <span className="font-normal">· {plural(grupos.length, 'mensajero', 'mensajeros')}</span>
            </h2>
            {grupos.length === 0 ? (
              <FlitCard>
                <p className={`m-0 text-sm ${TINTA_2}`}>Ningún mensajero viene hacia FLIT. Cuando uno cierre una OT con destino FLIT, aparece aquí con lo que trae.</p>
              </FlitCard>
            ) : grupos.map((g) => {
              const k = `m-${g.mensajero.id}`;
              return (
                <GrupoMensajero key={k} grupo={g} noLlego={noLlego} puedeRecibir={puedeRecibir} recibiendo={recibiendo}
                  abierto={abiertos[k] ?? true} onToggle={() => alternar(k)}
                  onNoLlego={(doc) => setModalNoLlego({ doc, mensajero: g.mensajero.nombre })}
                  onDeshacer={(id) => setNoLlego((m) => { const n = new Map(m); n.delete(id); return n; })}
                  onRecibir={() => void recibir(g.mensajero.id)} />
              );
            })}
          </section>

          <CorreoEnCamino docs={porCorreo} puedeRecibir={puedeRecibir} sel={selCorreo} onSel={setSelCorreo}
            abierto={abiertos.correo ?? true} onToggle={() => alternar('correo')} onRecibir={() => setModalCorreo(correoMarcado)} />
        </>
      )}

      {modalNoLlego && (
        <ModalNoLlego doc={modalNoLlego.doc} mensajeroNombre={modalNoLlego.mensajero} onCerrar={() => setModalNoLlego(null)}
          onConfirmar={(motivo) => {
            const id = modalNoLlego.doc.documentoId;
            setNoLlego((m) => new Map(m).set(id, motivo));
            setModalNoLlego(null);
          }} />
      )}
      {modalCorreo && modalCorreo.length > 0 && (
        <ModalRecepcionCorreo docs={modalCorreo} companiasSinProveedor={companiasSinProveedor}
          onCerrar={() => setModalCorreo(null)} onListaVieja={() => cargar(true)}
          onRecibido={(r) => {
            setModalCorreo(null);
            setSelCorreo(new Set());
            const uno = r.recibidos === 1;
            toastOk(`${uno ? 'Recibido' : 'Recibidos'} en FLIT por correo: ${plural(r.recibidos, 'documento', 'documentos')}. Ya ${uno ? 'está' : 'están'} en «En FLIT».`, { id: 'recepcion-correo' });
            cargar(true);
            onCambio?.();
          }} />
      )}
    </div>
  );
}
