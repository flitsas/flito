// FLITO Logística — despachar un acta (HU #14353, R1; Épica #15021 B3U-b, UX §10.1, G11 y G12). Los mensajeros salen
// de `GET /actas/:id/mensajeros`: la lista es por acta, no global. Operaciones los ve en <optgroup> nativo; el proveedor,
// sin etiqueta de pertenencia.
//   · Acta con viaje (`trasladoId`): «Despachar el viaje» CON SESIÓN, por `POST /traslados/:id/despachar` sin firma ni
//     nombre (AC8, D6, P15): el servidor registra al usuario y la hora. El mensajero programado llega preseleccionado y
//     se puede cambiar (R13); «Entrega en» y «Programada» salen del tramo (G11).
//   · Acta vieja, sin viaje: la cola de antes, con firma dibujada (`POST /actas/:id/despachar` la exige). Un error deja
//     el modal abierto con la firma trazada: es lo que cuesta rehacer.
import { useEffect, useRef, useState } from 'react';
import type { ActaFilaLogistica, MensajeroDeActa } from '@operaciones/shared-types';
import { api } from '../../../lib/api';
import { useAuth } from '../../../lib/auth';
import { crearClaveIdempotente, despacharConSesion, errorFlit } from '../../../lib/logisticaTramosApi';
import { esRechazoDeAlcance, mensajeLecturaLogistica, MENSAJE_ESCRITURA_RECHAZADA } from '../../../lib/mensajesLogisticaHttp';
import { cuandoMarca, diaBogota, horaBogota, plural } from '../../../lib/recogidaHoy';
import { hoyBogota, textoDireccionEntrega } from '../../../lib/tramos';
import { codigoDe } from '../../../lib/viajesCliente';
import FlitModal from '../../flit/FlitModal';
import { toastError, toastOk } from '../../flit/ToastFlito';
import { FlitField, flitBtnPrimary, flitBtnPrimaryStyle, flitBtnSecondary, flitBtnSecondaryStyle, flitInp } from '../../flit/flitPageKit';
import FirmaCanvas from '../FirmaCanvas';
import { TINTA_1, TINTA_2 } from './hoy/piezasHoy';
import { AYUDA_CAMPO, ERROR_CAMPO } from './piezasTramos';

type Carga = 'cargando' | 'ok' | 'error';

function mensajeDespachar(e: unknown): string {
  if (esRechazoDeAlcance(e)) return MENSAJE_ESCRITURA_RECHAZADA;
  const codigo = codigoDe(e);
  if (codigo === 'MENSAJERO_NO_ASIGNABLE') return 'Este mensajero ya no está disponible. Elija otro.';
  if (codigo === 'LT_DE_OTRO_PROVEEDOR') return 'Alguna licencia de este viaje ya no es del proveedor actual de la compañía. Cierre esta ventana y revise el viaje.';
  return 'No se pudo despachar el viaje. La firma sigue aquí; inténtelo de nuevo.';
}

/** «hoy, 11:20 a. m.» · «11 dic., 4:05 p. m.». */
function cuandoProgramada(iso: string): string {
  const hoy = hoyBogota();
  return diaBogota(iso) === hoy ? `hoy, ${horaBogota(iso)}` : cuandoMarca(iso, hoy);
}

interface Props {
  acta: ActaFilaLogistica;
  onClose: () => void;
  onDespachado: () => void;
  /** Lo que se ve quedó viejo (403/404): la consola recarga sus listas. */
  onListaVieja: () => void;
}

export default function ModalDespacharActa({ acta, onClose, onDespachado, onListaVieja }: Props) {
  const { tipoEnlace, user } = useAuth();
  const esProveedor = tipoEnlace === 'proveedor';
  const conSesion = !!acta.trasladoId;
  const tramo = acta.tramo ?? null;
  const programada = tramo?.eventoOrigen === 'entrega_programada';
  const idSelect = `despachar-${acta.id}-mensajero`;
  const [carga, setCarga] = useState<Carga>('cargando');
  const [mensajeros, setMensajeros] = useState<MensajeroDeActa[]>([]);
  const [sel, setSel] = useState(() => (conSesion && acta.mensajeroId != null ? String(acta.mensajeroId) : ''));
  const [nombre, setNombre] = useState('');
  const [firma, setFirma] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [intento, setIntento] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorMensajero, setErrorMensajero] = useState<string | null>(null);
  const clave = useRef(crearClaveIdempotente());
  const selectRef = useRef<HTMLSelectElement>(null);
  const vivo = useRef(true);
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);

  /** Silencioso: si este GET falla, la lista ya visible se conserva y el modal no pierde la firma ni el aviso. */
  const cargar = (silencioso = false) => {
    if (!silencioso) setCarga('cargando');
    api.get<MensajeroDeActa[]>(`/flito/logistica/actas/${acta.id}/mensajeros`)
      .then((r) => { if (vivo.current) { setMensajeros(r); setCarga('ok'); } })
      .catch((e: unknown) => {
        if (!vivo.current || silencioso) return;
        if (esRechazoDeAlcance(e)) {
          toastError(mensajeLecturaLogistica(e, 'acta').texto, undefined, { id: 'logistica-acta' });
          onListaVieja();
          onClose();
          return;
        }
        setCarga('error');
      });
  };
  const cargarVigente = useRef(cargar);
  cargarVigente.current = cargar;
  useEffect(() => { cargarVigente.current(); }, [acta.id]);

  // Derivado de la lista: el mensajero que salió de ella (422) deja de contar como elegido.
  const elegido = mensajeros.some((m) => String(m.id) === sel) ? sel : '';
  const elegidoNombre = mensajeros.find((m) => String(m.id) === elegido)?.nombre ?? null;
  const agrupar = !esProveedor && mensajeros.some((m) => m.grupo);
  const deFlito = mensajeros.filter((m) => m.grupo !== 'proveedor');
  const delProveedor = mensajeros.filter((m) => m.grupo === 'proveedor');
  const opcion = (m: MensajeroDeActa) => <option key={m.id} value={m.id}>{m.nombre}</option>;

  const despacharFirmando = async () => {
    if (busy || !elegido || !firma) return;
    setBusy(true); setError(null);
    try {
      await api.post(`/flito/logistica/actas/${acta.id}/despachar`, { mensajeroId: Number(elegido), firmaEntrega: firma, entregaNombre: nombre.trim() || undefined });
      toastOk(`Viaje despachado a ${elegidoNombre ?? 'el mensajero'}.`);
      onDespachado();
    } catch (e) {
      setError(mensajeDespachar(e));
      if (esRechazoDeAlcance(e)) onListaVieja();
      else if (codigoDe(e) === 'MENSAJERO_NO_ASIGNABLE') cargar(true);
    } finally {
      if (vivo.current) setBusy(false);
    }
  };

  const despacharConSuSesion = async () => {
    setIntento(true);
    if (busy) return;
    if (!elegido || !acta.trasladoId) { selectRef.current?.focus(); return; }
    const mensajeroId = Number(elegido);
    const k = clave.current.para({ trasladoId: acta.trasladoId, mensajeroId });
    setBusy(true); setError(null); setErrorMensajero(null);
    try {
      await despacharConSesion(acta.trasladoId, mensajeroId, k);
      clave.current.olvidar();
      toastOk(`Viaje despachado a ${elegidoNombre ?? 'el mensajero'}.`);
      onDespachado();
    } catch (e) {
      const er = errorFlit(e, 'despachar', { mensajero: elegidoNombre ?? undefined });
      if (!er.reintentable) clave.current.olvidar();
      if (!vivo.current) return;
      if (er.codigo === 'MENSAJERO_NO_ASIGNABLE') {
        setSel('');
        setErrorMensajero(er.texto);
        cargar(true);
        selectRef.current?.focus();
      } else {
        setError(codigoDe(e) === 'LT_DE_OTRO_PROVEEDOR' ? mensajeDespachar(e) : er.texto);
      }
      if (er.recargar) onListaVieja();
    } finally {
      if (vivo.current) setBusy(false);
    }
  };

  const pie = (deshabilitado: boolean) => (
    <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
      <button type="button" className={`${flitBtnSecondary} w-full justify-center sm:w-auto`} style={flitBtnSecondaryStyle} disabled={busy} onClick={onClose}>Cancelar</button>
      {conSesion ? (
        <button type="button" className={`${flitBtnPrimary} w-full justify-center sm:w-auto`} style={flitBtnPrimaryStyle} disabled={deshabilitado}
          aria-busy={busy || undefined} onClick={() => void despacharConSuSesion()}>
          {busy ? 'Despachando…' : elegidoNombre ? `Despachar a ${elegidoNombre}` : 'Despachar'}
        </button>
      ) : (
        <button type="button" className={`${flitBtnPrimary} w-full justify-center sm:w-auto`} style={flitBtnPrimaryStyle} disabled={deshabilitado}
          onClick={() => void despacharFirmando()}>Firmar y despachar</button>
      )}
    </div>
  );

  const errSelect = errorMensajero ?? (conSesion && intento && !elegido ? 'Elija el mensajero que se lleva el viaje.' : null);
  const describe = [errSelect ? `${idSelect}-error` : '', conSesion ? `${idSelect}-ayuda` : ''].filter(Boolean).join(' ') || undefined;
  const selector = carga === 'error' ? (
    <div role="alert" className="flex flex-wrap items-center gap-3 text-sm" style={{ color: 'var(--kit-rojo-texto)' }}>
      <p className="flex-1">No se pudieron cargar los mensajeros.</p>
      <button type="button" className={flitBtnSecondary} style={flitBtnSecondaryStyle} onClick={() => cargar()}>Reintentar</button>
    </div>
  ) : (
    <FlitField label={conSesion ? 'Mensajero (obligatorio)' : 'Mensajero'} inputId={idSelect}>
      {carga === 'cargando' ? (
        <select id={idSelect} className={flitInp} disabled><option>Cargando mensajeros…</option></select>
      ) : (
        <select id={idSelect} ref={selectRef} className={flitInp} value={elegido} disabled={busy}
          aria-invalid={errSelect ? true : undefined} aria-describedby={describe}
          onChange={(e) => { setSel(e.target.value); setErrorMensajero(null); }}>
          <option value="">Elija…</option>
          {agrupar ? (
            <>
              {deFlito.length > 0 && <optgroup label="Mensajeros de FLITO">{deFlito.map(opcion)}</optgroup>}
              {delProveedor.length > 0 && <optgroup label={`Mensajeros de ${delProveedor[0].proveedorNombre ?? 'el proveedor'}`}>{delProveedor.map(opcion)}</optgroup>}
            </>
          ) : mensajeros.map(opcion)}
        </select>
      )}
      {errSelect && <p id={`${idSelect}-error`} className={ERROR_CAMPO}>{errSelect}</p>}
      {conSesion && (
        <p id={`${idSelect}-ayuda`} className={AYUDA_CAMPO}>
          {programada && acta.mensajeroId != null
            ? 'El que se eligió al programar la entrega. Si se la lleva otro, cámbielo aquí.'
            : 'El mensajero que se lleva el viaje.'}
        </p>
      )}
    </FlitField>
  );

  const sinMensajeros = carga === 'ok' && mensajeros.length === 0;
  const avisoSinMensajeros = (
    <div role="status" className="rounded-[9px] border px-3 py-3 text-sm" style={{ borderColor: 'var(--color-border)', background: 'var(--color-surface-elevated)', color: 'var(--color-text-primary)' }}>
      {esProveedor ? (
        <><p>Su empresa aún no tiene mensajeros activos.</p><p className="mt-1">Pídale a Operaciones de FLITO que cree el usuario.</p></>
      ) : (
        <><p>No hay mensajeros disponibles para esta acta.</p><p className="mt-1">Cree un usuario con rol Mensajero.</p></>
      )}
    </div>
  );

  if (conSesion) {
    const entregaEn = acta.punto === 'flit' ? 'FLIT' : acta.punto === 'cliente' ? textoDireccionEntrega(tramo) : null;
    // El nombre que pinta el shell (`FlitTopbar`: «Operador Demo»), no el login (UX §10.1).
    const usuario = user?.name?.trim() ? ` (${user.name.trim()})` : '';
    return (
      <FlitModal title="Despachar el viaje" onClose={onClose} cierreBloqueado={busy}
        antetitulo={programada ? `Entrega programada · ${acta.companiaNombre ?? 'Sin compañía'}` : (acta.companiaNombre ?? undefined)}>
        <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          <dt className={TINTA_2}>Lleva</dt>
          <dd className={`m-0 ${TINTA_1}`}>{plural(acta.documentos, 'documento', 'documentos')}</dd>
          {entregaEn && <><dt className={TINTA_2}>Entrega en</dt><dd className={`m-0 break-words ${TINTA_1}`}>{entregaEn}</dd></>}
          {tramo?.programadaEn && <><dt className={TINTA_2}>Programada</dt><dd className={`m-0 ${TINTA_1}`}>{cuandoProgramada(tramo.programadaEn)}</dd></>}
        </dl>
        <div className="mt-4">{sinMensajeros ? avisoSinMensajeros : selector}</div>
        {!sinMensajeros && (
          <p className={`mb-0 mt-4 text-sm ${TINTA_2}`}>
            {tramo?.origen === 'flit' ? 'Los documentos salen de FLIT' : 'El viaje sale'} con {elegidoNombre ?? 'el mensajero'}. Queda registrado con su usuario{usuario} y la hora: no hace falta firma.
          </p>
        )}
        {error && <p role="alert" className="mt-3 text-sm" style={{ color: 'var(--kit-rojo-texto)' }}>{error}</p>}
        {pie(busy || carga !== 'ok' || sinMensajeros)}
      </FlitModal>
    );
  }

  return (
    <FlitModal title="Firmar entrega y despachar" onClose={onClose} cierreBloqueado={busy}>
      {sinMensajeros ? (
        <>
          {avisoSinMensajeros}
          {pie(true)}
        </>
      ) : (
        <>
          {selector}
          <div className="mt-3">
            <FlitField label="Nombre de quien entrega">
              <input className={flitInp} value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Opcional: por defecto, su usuario" />
            </FlitField>
          </div>
          <div className="mt-3">
            <span className="mb-1 block text-xs font-semibold" style={{ color: 'var(--color-text-primary)' }}>Firma de quien entrega</span>
            <FirmaCanvas label="Firma de quien entrega" onChange={setFirma} />
          </div>
          {error && <p role="alert" className="mt-3 text-sm" style={{ color: 'var(--kit-rojo-texto)' }}>{error}</p>}
          {pie(busy || carga !== 'ok' || !elegido || !firma)}
        </>
      )}
    </FlitModal>
  );
}
