// El panel de viajes de logística de un trámite del Reporte de costos (HU #12628, Feature #12618,
// épica #12244). Diseño: `docs/ux/finanzas-reporte-costos-viajes.md` y, desde la Épica #15021 (B3U-c),
// `docs/ux/logistica-tramos-en-flit-15021.md` §10.5: las líneas de traslado van agrupadas por viaje (tramo),
// con el medio, la transportadora, la guía y la fecha, y el precio o el concepto de cada documento.
// Responde «¿por qué Logística vale eso? ¿cuántos viajes hubo?».
//
// Tres cosas que este componente no hace, y son deliberadas:
//   · Escribe UNA sola cosa: «Aplicar tarifa» a una línea `sin_tarifa` (D7; P6, contrato G9). La ve quien tiene
//     `logistica.traslado.registrar` y no tiene enlace. Registrar y quitar viajes sigue siendo de la consola logística
//     de Operaciones (`logistica.viajes.*`): un panel con dos dueños es dos verdades.
//   · NO suma nada. `totalLogistica` y `totalViajes` los calcula el servidor; la pantalla los pinta. Cuando las
//     líneas de traslado reemplazan al viaje incluido, el conteo es de TRAMOS, no de líneas (P10).
//   · NO cachea entre aperturas: cada montaje repide el GET.

import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { AplicarTarifaDto, DesgloseViajesLogistica, ViajeLogisticaSellado } from '@operaciones/shared-types';
import { ApiError, api, errorMessage } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { conEnlace } from '../../lib/copyEnlace';
import { aplicarTarifa, crearClaveIdempotente, errorFlit } from '../../lib/logisticaTramosApi';
import { textoLoHizo, textoMotivo } from '../../lib/viajesLogistica';
import {
  etiquetaModoViaje, lineaOrigen, rutaViajesDeTramiteReporte, textoTarifaDelMomento, textoTotalViajesPanel,
  textoViajeIncluido, tituloPanelViajes,
} from '../../lib/viajesLogisticaReporte';
import {
  NOTA_SIN_TARIFA, agruparPorTramo, contarTramos, nombreDocumentoLinea, textoOmitidas, textoSinVigencia,
  textoTarifaAplicada, valorLinea, type LineaVisible, type TramoPanel,
} from '../../lib/viajesTramosReporte';
import { fechaHoraCorta } from '../../lib/tarifas';
import FlitModal from '../flit/FlitModal';
import InlineAlert from '../flit/InlineAlert';
import StatusChip from '../flit/StatusChip';
import { toastOk } from '../flit/ToastFlito';
import { FlitEmpty, flitBtnSecondary, flitBtnSecondarySm, flitBtnSecondaryStyle } from '../flit/flitPageKit';
import { pesos } from './tiposReporteCostos';

const SECUNDARIO = { color: 'var(--color-text-secondary)' } as const;
const PELIGRO = { color: 'var(--kit-naranja-texto)' } as const;
const BORDE_SUAVE = { borderColor: 'var(--color-border)' } as const;
// Tailwind 4 pinta `divide-y` en `currentColor`: el color del separador va en la clase, no en el `style` del `<ul>`.
const LISTA = 'divide-y divide-[color:var(--color-border)]';

/** La función de «Programar entrega» desde FLIT: la misma habilita «Aplicar tarifa», y solo sin enlace (G9). */
const FUNCION_APLICAR_TARIFA = 'logistica.traslado.registrar';

/** Lo que falla al PEDIR el desglose. El 403 y el 404 no se reintentan: reintentar no los arregla. */
interface ErrorCarga { mensaje: string; reintentable: boolean; tramiteIdo: boolean }

/** El resultado de «Aplicar tarifa» que no es el aviso de `sinVigencia`: un error o las `omitidas`. Se va al reaplicar. */
interface AvisoAccion { tono: 'danger' | 'info'; titulo: string; texto: string; reintentar: LineaVisible | null }

/** Lo que las filas necesitan para ofrecer «Aplicar tarifa». null = no se ofrece (sin la función, con enlace, sellado). */
interface AccionTarifa {
  aplicando: string | null;
  onAplicar: (linea: LineaVisible) => void;
  registrar: (lineaId: string, el: HTMLLIElement | null) => void;
}

export default function PanelViajesLogistica({
  tramiteId, idFlit, placa, empresa, onClose, onActualizar, restoreFocusRef,
}: {
  tramiteId: string;
  idFlit: string;
  placa: string | null;
  /** La compañía del trámite, que nombra el aviso de tarifa sin vigencia (F8). null → «La compañía». */
  empresa: string | null;
  onClose: () => void;
  /**
   * El `refrescar()` de la página: el 404 («Actualizar el reporte») y, tras aplicar una tarifa, la celda «Logística»
   * de la fila, que cambia con ella (como `onCambio` del panel de servicios). Nunca `ejecutar()`.
   */
  onActualizar: () => void;
  restoreFocusRef?: RefObject<HTMLElement | null>;
}) {
  const { hasFuncion, tipoEnlace } = useAuth();
  const puedeAplicar = hasFuncion(FUNCION_APLICAR_TARIFA) && !conEnlace(tipoEnlace);

  const [datos, setDatos] = useState<DesgloseViajesLogistica | null>(null);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState<ErrorCarga | null>(null);
  const [recarga, setRecarga] = useState(0);
  const [aplicando, setAplicando] = useState<string | null>(null);
  /** Ids que el servidor dijo sin vigencia. El aviso es un ESTADO: sigue mientras la línea siga `sin_tarifa`. */
  const [sinVigencia, setSinVigencia] = useState<string[]>([]);
  const [aviso, setAviso] = useState<AvisoAccion | null>(null);
  const clave = useRef(crearClaveIdempotente());
  const vivo = useRef(true);
  const pedido = useRef(0);
  const lineas = useRef(new Map<string, HTMLLIElement>());
  const focoPendiente = useRef<string | null>(null);

  useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);

  /**
   * El GET del desglose. Solo cuenta la respuesta del último pedido (en dev `StrictMode` monta dos veces). La
   * `silenciosa` (tras «Aplicar tarifa») no enseña el esqueleto; si falla, cae a la carga completa, que muestra el
   * error con «Reintentar».
   */
  const leer = useCallback((silenciosa: boolean): Promise<DesgloseViajesLogistica | null> => {
    const id = ++pedido.current;
    if (!silenciosa) { setCargando(true); setErrorCarga(null); }
    return api.get<DesgloseViajesLogistica>(rutaViajesDeTramiteReporte(tramiteId))
      .then((r) => {
        if (!vivo.current || id !== pedido.current) return null;
        setDatos(r);
        setErrorCarga(null);
        setCargando(false);
        return r;
      })
      .catch((e: unknown) => {
        if (!vivo.current || id !== pedido.current) return null;
        if (silenciosa) { setRecarga((n) => n + 1); return null; }
        setDatos(null);
        setErrorCarga(errorDeCarga(e));
        setCargando(false);
        return null;
      });
  }, [tramiteId]);

  useEffect(() => { void leer(false); }, [leer, recarga]);

  // Tras aplicar, el botón puede desaparecer (la línea toma el precio): el foco va a la línea, o al botón si sigue.
  useEffect(() => {
    const id = focoPendiente.current;
    if (!id || aplicando) return;
    focoPendiente.current = null;
    const li = lineas.current.get(id);
    (li?.querySelector<HTMLButtonElement>('button:not([disabled])') ?? li)?.focus();
  });

  const aplicar = async (linea: LineaVisible) => {
    if (aplicando) return;
    const cuerpo = { lineaIds: [linea.id] };
    setAplicando(linea.id);
    setAviso(null);
    let r: AplicarTarifaDto;
    try {
      // La misma clave si se reintenta el MISMO cuerpo tras un fallo de red: la réplica devuelve la misma respuesta.
      r = await aplicarTarifa(cuerpo, clave.current.para(cuerpo));
    } catch (e) {
      if (!vivo.current) return;
      const err = errorFlit(e, 'tarifa');
      if (!err.reintentable) clave.current.olvidar();
      setAviso({ tono: 'danger', titulo: err.titulo, texto: err.texto, reintentar: err.reintentable ? linea : null });
      if (err.recargar) await leer(true);
      focoPendiente.current = linea.id;
      setAplicando(null);
      return;
    }
    clave.current.olvidar();
    if (!vivo.current) return;
    setSinVigencia((prev) => [...prev.filter((id) => !cuerpo.lineaIds.includes(id)), ...r.sinVigencia]);
    if (r.omitidas.length > 0) setAviso({ tono: 'info', titulo: '', texto: textoOmitidas(r.omitidas.length), reintentar: null });
    const nuevo = r.aplicadas > 0 || r.omitidas.length > 0 ? await leer(true) : null;
    if (!vivo.current) return;
    if (r.aplicadas > 0) {
      toastOk(textoTarifaAplicada(r.aplicadas, nuevo?.traslados?.find((l) => l.id === linea.id)), { id: `tarifa-${linea.id}` });
    }
    // Con `omitidas` la línea cambió por otro lado (ya tenía precio o se liquidó): la «Logística» de la fila también.
    if (r.aplicadas > 0 || r.omitidas.length > 0) onActualizar();
    focoPendiente.current = linea.id;
    setAplicando(null);
  };

  const accion: AccionTarifa | null = puedeAplicar && datos?.origen === 'vigente'
    ? {
      aplicando,
      onAplicar: (l) => { void aplicar(l); },
      registrar: (id, el) => { if (el) lineas.current.set(id, el); else lineas.current.delete(id); },
    }
    : null;

  const traslados: LineaVisible[] = datos?.traslados ?? [];
  const pendientes = traslados.filter((l) => l.conceptoPrecio === 'sin_tarifa' && sinVigencia.includes(l.id));
  const avisos = (
    <>
      {pendientes.length > 0 && (
        <div className="mb-3" data-aviso="sin-vigencia">
          <InlineAlert tono="warn" titulo="No se aplicó la tarifa.">
            <p className="m-0">{textoSinVigencia(empresa, pendientes)}</p>
          </InlineAlert>
        </div>
      )}
      {aviso && (
        <div className="mb-3" data-aviso={aviso.tono === 'danger' ? 'error' : 'omitidas'}>
          <InlineAlert
            tono={aviso.tono}
            titulo={aviso.titulo || undefined}
            accion={aviso.reintentar && (
              <button type="button" className={flitBtnSecondarySm} disabled={aplicando !== null}
                onClick={() => { if (aviso.reintentar) void aplicar(aviso.reintentar); }}>
                Reintentar
              </button>
            )}
          >
            <p className="m-0">{aviso.texto}</p>
          </InlineAlert>
        </div>
      )}
    </>
  );

  return (
    <FlitModal lateral title={tituloPanelViajes(idFlit, placa)} onClose={onClose} restoreFocusRef={restoreFocusRef}>
      <div className="flex h-full flex-col">
        {/* El esqueleto lleva `role="status"` como el de servicios. Lo que deja «Aplicar tarifa» se anuncia por su
            toast o por su aviso (`role` de `InlineAlert`), nunca por una región viva propia del panel. */}
        {cargando && <Esqueleto />}

        {!cargando && errorCarga && (
          <div>
            <p role="alert" className="text-sm" style={PELIGRO}>{errorCarga.mensaje}</p>
            {errorCarga.reintentable && (
              <button type="button" className={`${flitBtnSecondary} mt-3`} style={flitBtnSecondaryStyle}
                onClick={() => setRecarga((n) => n + 1)}>
                Reintentar
              </button>
            )}
            {errorCarga.tramiteIdo && (
              <button type="button" className={`${flitBtnSecondary} mt-3`} style={flitBtnSecondaryStyle}
                onClick={() => { onActualizar(); onClose(); }}>
                Actualizar el reporte
              </button>
            )}
          </div>
        )}

        {!cargando && !errorCarga && datos && <Cuerpo datos={datos} avisos={avisos} accion={accion} verQuienLoHizo={tipoEnlace !== 'compania'} />}
      </div>
    </FlitModal>
  );
}

/**
 * Los cuatro cuerpos posibles, decididos por lo que el SERVIDOR dice y no por `items.length`:
 *   · `gestionaLogistica: false` → la compañía autogestiona: ni cabecera, ni pie con cifra («$ 0»
 *     sería un relleno).
 *   · `origen: 'sin_desglose'`   → sellada antes del concepto: solo se sabe el total. Sin «Viaje 1»,
 *     porque no se sabe si lo hubo.
 *   · `items: []`                → solo el incluido: cabecera + «Sin viajes adicionales.» + «1 viaje».
 *   · lleno                      → cabecera + lista + pie.
 */
function Cuerpo({ datos, avisos, accion, verQuienLoHizo }: {
  datos: DesgloseViajesLogistica; avisos: ReactNode; accion: AccionTarifa | null; verQuienLoHizo: boolean;
}) {
  const items = datos.items ?? [];
  const traslados: LineaVisible[] = datos.traslados ?? [];
  const tramos = agruparPorTramo(traslados);
  // Con líneas de traslado la tarifa llega null: el cobro está en las filas, no hay «Viaje 1 incluido».
  const ocultarIncluido = datos.tarifa === null && traslados.length > 0;
  const sinDesglose = datos.origen === 'sin_desglose';
  const haySinTarifa = traslados.some((l) => l.conceptoPrecio === 'sin_tarifa');

  if (!datos.gestionaLogistica) {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto">
        {/* Sin línea de origen: no hay estimación ni sello que explicar cuando no se cobra. */}
        <FlitEmpty>La logística de esta compañía la gestiona el cliente: no hay viajes que cobrar.</FlitEmpty>
      </div>
    );
  }

  return (
    <>
      <p className="mb-3 text-sm" style={SECUNDARIO}>{lineaOrigen(datos)}</p>
      {avisos}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {sinDesglose && (
          <FlitEmpty>Sin dato: se liquidó antes de que FLITO cobrara viajes adicionales.</FlitEmpty>
        )}

        {!sinDesglose && (
          <>
            {/* La cabecera fija: el viaje 1 va dentro de la tarifa y no es una fila de la lista. */}
            {!ocultarIncluido && (
              <p className="border-b pb-3 text-sm font-medium tabular-nums" style={BORDE_SUAVE} data-viaje="1">
                {textoViajeIncluido(datos.tarifa)}
              </p>
            )}

            {tramos.length > 0 && (
              <ul className={LISTA} aria-label="Viajes del trámite">
                {tramos.map((tramo) => (tramo.titulo === null
                  // Sello anterior a N2: sin `origen` ni `medio`, cada línea como antes y sin cabecera inventada.
                  ? tramo.lineas.map((l) => (
                    <FilaLinea key={l.id} linea={l} rotulo={rotuloTraslado(l)} accion={accion} sinCabecera />
                  ))
                  : <TramoViaje key={tramo.trasladoId} tramo={tramo} accion={accion} />))}
              </ul>
            )}

            {items.length === 0 && traslados.length === 0 && <FlitEmpty>Sin viajes adicionales.</FlitEmpty>}

            {items.length > 0 && (
              <ul className={LISTA}>
                {items.map((item) => <FilaViaje key={item.id} item={item} verQuienLoHizo={verQuienLoHizo} />)}
              </ul>
            )}

          </>
        )}
      </div>

      <div className="mt-3 border-t pt-3" style={BORDE_SUAVE}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <span className="text-xs" style={SECUNDARIO} data-pie="viajes">
            {ocultarIncluido
              ? textoTotalViajesPanel(contarTramos(traslados) + items.length)
              : datos.totalViajes === null ? '' : textoTotalViajesPanel(datos.totalViajes)}
          </span>
          <span className="text-sm">
            <span style={SECUNDARIO}>Total logística</span>{' '}
            {/* Del SERVIDOR (`logistica.valor`): ya deja fuera `sin_tarifa` e `incluido`. Aquí no se suma nada. */}
            <strong className="tabular-nums">{datos.totalLogistica === null ? '—' : pesos(datos.totalLogistica)}</strong>
          </span>
        </div>
        {haySinTarifa && <p className="mt-2 text-xs" style={PELIGRO} data-nota="sin-tarifa">{NOTA_SIN_TARIFA}</p>}
      </div>
    </>
  );
}

/**
 * El rótulo de una línea de un sello anterior a N2 (sin `origen`): por destino y concepto, como antes. El tramo
 * FLIT → cliente de un envío por FLIT llega con precio 0: se nombra, no se esconde. Desde B3U-a, la línea con tarifa
 * de FLIT a cliente (`logistica_flit_cliente`) es «Entrega desde FLIT».
 */
function rotuloTraslado(linea: LineaVisible): string {
  if (linea.conceptoPrecio === 'logistica_flit_cliente') return 'Entrega desde FLIT';
  if (linea.destino === 'flit') return 'Viaje a FLIT';
  return linea.precio === 0 ? 'Tramo FLIT → cliente · sin costo' : 'Viaje al cliente';
}

/** Un viaje (tramo): su cabecera, el medio, la transportadora, la guía y la fecha, y debajo sus documentos (§10.5). */
function TramoViaje({ tramo, accion }: { tramo: TramoPanel; accion: AccionTarifa | null }) {
  return (
    <li className="py-3" data-tramo={tramo.trasladoId}>
      <h3 className="m-0 text-sm font-medium">{tramo.titulo}</h3>
      {tramo.detalle && <p className="mt-0.5 text-xs" style={SECUNDARIO} data-detalle-tramo="">{tramo.detalle}</p>}
      <ul className="mt-2 space-y-2">
        {tramo.lineas.map((l) => (
          <FilaLinea key={l.id} linea={l} rotulo={nombreDocumentoLinea(l)} tramo={tramo.titulo ?? ''} accion={accion} />
        ))}
      </ul>
    </li>
  );
}

/**
 * Una línea: qué (el documento, o el rótulo del sello anterior) y, a la derecha, el precio o el concepto. `sin_tarifa`
 * lleva el chip y, a quien puede, «Aplicar tarifa».
 */
function FilaLinea({ linea, rotulo, tramo = '', accion, sinCabecera = false }: {
  linea: LineaVisible; rotulo: string; tramo?: string; accion: AccionTarifa | null; sinCabecera?: boolean;
}) {
  const valor = valorLinea(linea);
  const enCurso = accion?.aplicando === linea.id;
  return (
    <li
      ref={accion ? (el) => accion.registrar(linea.id, el) : undefined}
      tabIndex={accion ? -1 : undefined}
      className={`${sinCabecera ? 'py-3' : 'pl-3'} rounded-sm`}
      data-traslado={sinCabecera ? linea.id : undefined}
      data-linea={linea.id}
      data-concepto={linea.conceptoPrecio}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-sm">
        <span className={sinCabecera ? 'font-medium' : undefined}>{rotulo}</span>
        {valor.clase === 'sin_tarifa' ? (
          // `ml-auto`: en móvil, si chip y botón bajan de renglón, se quedan a la derecha, en la columna de los precios.
          <span className="ml-auto flex flex-wrap items-center justify-end gap-2">
            <StatusChip tone="warning">Sin tarifa</StatusChip>
            {accion && (
              <button type="button" className={flitBtnSecondarySm} disabled={accion.aplicando !== null}
                onClick={() => accion.onAplicar(linea)}>
                {enCurso ? 'Aplicando…' : 'Aplicar tarifa'}
                {/* El nombre accesible empieza por lo visible y dice a qué línea: puede haber más de una. */}
                <span className="sr-only">{` · ${rotulo}${tramo ? ` · ${tramo}` : ''}`}</span>
              </button>
            )}
          </span>
        ) : (
          <span className="tabular-nums">{valor.texto}</span>
        )}
      </div>
      {(valor.clase === 'incluido' || (valor.clase === 'precio' && valor.nota)) && (
        <p className="m-0 text-right text-xs" style={SECUNDARIO}>{valor.nota}</p>
      )}
    </li>
  );
}

/**
 * Qué y cuánto arriba; debajo, cómo se fijó, por qué, quién lo hizo y quién lo registró. El sello de antes de la Épica
 * #15055 (B3) trae el motivo de siempre y no sabe quién hizo el viaje: «Sin registrar». A la compañía el API no le manda
 * quién lo hizo, así que esa línea no se pinta.
 */
function FilaViaje({ item, verQuienLoHizo }: { item: ViajeLogisticaSellado; verQuienLoHizo: boolean }) {
  const motivo = textoMotivo(item);
  return (
    <li className="py-3" data-id={item.id}>
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="font-medium">Viaje {item.numero}</span>
        <span className="tabular-nums">{pesos(item.valor)}</span>
      </div>
      <div className="mt-1 text-xs" style={SECUNDARIO}>
        {etiquetaModoViaje(item.modo)} · {textoTarifaDelMomento(item.tarifaVigente)}
      </div>
      {/* El detalle de «Otro» es texto libre del operador: una línea, y el completo en `title`. */}
      <div className="mt-0.5 truncate text-xs" style={SECUNDARIO} title={motivo}>
        {motivo} · {item.registradoPorNombre ?? 'Sin autor'} · {fechaHoraCorta(item.registradoEn)}
      </div>
      {verQuienLoHizo && <div className="mt-0.5 text-xs" style={SECUNDARIO}>Lo hizo: {textoLoHizo(item)}</div>}
    </li>
  );
}

/** El 403 y el 404 del GET no ofrecen «Reintentar»: no se arreglan repitiendo la petición. */
function errorDeCarga(e: unknown): ErrorCarga {
  const status = e instanceof ApiError ? e.status : 0;
  if (status === 403) {
    return {
      mensaje: 'Tu usuario ya no puede ver los viajes de este trámite. Vuelve a entrar para actualizar tus permisos.',
      reintentable: false, tramiteIdo: false,
    };
  }
  if (status === 404) return { mensaje: 'El trámite ya no existe.', reintentable: false, tramiteIdo: true };
  return {
    mensaje: `No se pudieron cargar los viajes de este trámite. ${errorMessage(e)}`,
    reintentable: true, tramiteIdo: false,
  };
}

/**
 * Cargando: la FORMA de lo que viene —cabecera, dos viajes de dos renglones y el pie sin cifras—.
 * Sin spinner: un esqueleto con la forma de lo que viene no miente sobre cuánto falta.
 */
function Esqueleto() {
  const barra = (ancho: string) => (
    <span className={`block h-3 ${ancho} rounded`} style={{ background: 'var(--color-border)' }} />
  );
  return (
    <div role="status" aria-busy="true" aria-label="Consultando los viajes…">
      <div className="pb-3">{barra('w-48')}</div>
      {[0, 1].map((i) => (
        <div key={i} className="border-t py-3" style={BORDE_SUAVE}>
          <div className="flex items-center justify-between gap-3">{barra('w-24')}{barra('w-20')}</div>
          <div className="mt-2">{barra('w-56')}</div>
        </div>
      ))}
      <div className="mt-3 flex justify-between border-t pt-3" style={BORDE_SUAVE}>{barra('w-16')}{barra('w-32')}</div>
    </div>
  );
}
