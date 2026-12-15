// FLITO Logística — «Documentos que se recogen» (Épica #15055, B1a; ADR-0063). Catálogo de Configuración, con la misma
// función que Motivos de llegada (`logistica.motivos.gestionar`, «Gestionar catálogos de Logística»). Réplica del patrón de
// `TabMotivosLlegada.tsx`. GET al montar ESTA pestaña. Sin DELETE. Tono: usted.
//
// Reglas que la pantalla refleja (ADR-0063 §Reglas 1 y 4):
//   · Siempre queda al menos un documento activo y por defecto: el switch del único va deshabilitado con su motivo, y
//     desactivarlo abre «No se puede desactivar». Si la pantalla estaba desactualizada, el API responde 409
//     `ULTIMO_POR_DEFECTO`: toast y la lista se relee.
//   · Una entrada inactiva no va por defecto (switch deshabilitado); desactivar le quita también «por defecto».
//   · LT y placa son del sistema: no se renombran (sin «Editar»), pero sí se desactivan o se quitan de por defecto.
//   · Desactivar no toca lo que está en curso: si quedan documentos abiertos de esa clave, aviso de página (sin toast).
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  MAX_NOMBRE_DOCUMENTO_RECOGIDA,
  type CambiarEstadoDocumentoRecogidaRespuesta, type CodigoErrorDocumentoRecogida, type DocumentoRecogidaCatalogoDto,
} from '@operaciones/shared-types';
import { iconoComo } from '../../flit/kit/iconoComo';
import { api, ApiError } from '../../../lib/api';
import { codigoDe } from '../../../lib/viajesCliente';
import { RUTA_DOCUMENTOS_RECOGIDA } from '../../../lib/documentosRecogida';
import { toastError, toastOk } from '../../flit/ToastFlito';
import FlitModal from '../../flit/FlitModal';
import FlitSwitch from '../../flit/FlitSwitch';
import InlineAlert from '../../flit/InlineAlert';
import { MenuFila } from '../../flit/MenuFila';
import StatusChip from '../../flit/StatusChip';
import {
  FlitCard, FlitTable, FlitTh, FlitTr, FlitEmpty, FlitField, flitInp,
  flitBtnDanger, flitBtnPrimary, flitBtnPrimaryStyle, flitBtnSecondary, flitBtnSecondaryStyle,
  flitBtnSecondarySm, flitBtnIconoSm,
} from '../../flit/flitPageKit';
import {
  FiltroEstadoPills, ChipEstado, PieConteo, filtrarPorEstado, type FiltroEstado,
} from '../../clientes/EstadoRegistro';

const Candado = iconoComo('candado');
const Cerrar = iconoComo('cerrar');

type Documento = DocumentoRecogidaCatalogoDto;

/** La línea de la cabecera de la sub-vista (la usa `SubvistaConfiguracion`). */
export const LINEA_DOCUMENTOS_RECOGIDA =
  'Lo que el mensajero puede recoger en cada trámite. Lo marcado «Por defecto» llega ya elegido al mandar a recoger; allí puede sumar o quitar documentos.';

const COPY = {
  ayudaSistema: 'FLITO la usa en la recogida. No se puede renombrar; sí desactivar o quitar de por defecto.',
  creado: 'Documento creado.',
  guardado: 'Cambios guardados.',
  activado: 'Documento activado. Ya se puede elegir al mandar a recoger.',
  desactivado: 'Documento desactivado. No se podrá elegir al mandar a recoger.',
  errorDefecto: 'No pudimos cambiar el documento por defecto. Intente de nuevo.',
  ultimoDefecto: 'Debe quedar al menos un documento que se recoja por defecto. Recargamos la lista.',
  sistema: 'Ese documento es del sistema: no se puede renombrar.',
  duplicado: 'Ya existe un documento con ese nombre. Cambie el nombre o edite el que ya está en la lista.',
  vacio: 'Escriba el nombre del documento.',
  largo: `El nombre admite máximo ${MAX_NOMBRE_DOCUMENTO_RECOGIDA} caracteres.`,
  guardar: 'No pudimos guardar el documento. Intente de nuevo.',
  estado: 'No pudimos cambiar el estado. Intente de nuevo.',
  noEsta: 'Ese documento ya no está. Recargamos la lista.',
  carga: 'No pudimos cargar los documentos que se recogen.',
  sinPermiso: 'No tiene permiso para gestionar los catálogos de Logística.',
  listaVacia: 'No hay documentos en el catálogo. Cree el primero con «Nuevo documento».',
  inactivoNoDefecto: 'Actívelo para que pueda ir por defecto.',
  unicoDefecto: 'Es el único que va por defecto. Marque otro antes de quitarlo.',
  unicoDesactivar: 'Es el único documento que va por defecto. Marque otro por defecto antes de desactivarlo.',
} as const;

const C = (c: CodigoErrorDocumentoRecogida) => c;
const PASO_ORDEN = 10;
const TOAST_ID = 'documento-recogida';
const TOAST_ERR_ID = 'documento-recogida-error';

type Carga = 'cargando' | 'ok' | 'error' | 'error403';
type ModalModo = { tipo: 'crear' } | { tipo: 'editar'; documento: Documento };
/** `unico`: es el único activo y por defecto; el diálogo explica por qué no se puede. */
type Dialogo = { documento: Documento; unico: boolean };

const statusDe = (e: unknown) => (e instanceof ApiError ? e.status : null);
const mensajeDe = (e: unknown) => (e instanceof ApiError ? e.message : '');

function validarNombre(raw: string): string | null {
  const nombre = raw.trim();
  if (!nombre) return COPY.vacio;
  if (nombre.length > MAX_NOMBRE_DOCUMENTO_RECOGIDA) return COPY.largo;
  return null;
}

/** ««LT» quedó inactivo. 3 documentos en curso siguen su recogida.» (N=1 en singular). */
export const textoAvisoAbiertos = (nombre: string, n: number) =>
  `«${nombre}» quedó inactivo. ${n === 1 ? '1 documento en curso sigue su recogida.' : `${n} documentos en curso siguen su recogida.`}`;

export default function TabDocumentosRecogida() {
  const [carga, setCarga] = useState<Carga>('cargando');
  const [documentos, setDocumentos] = useState<Documento[]>([]);
  const [filtro, setFiltro] = useState<FiltroEstado>('todos');
  const [modal, setModal] = useState<ModalModo | null>(null);
  const [dialogo, setDialogo] = useState<Dialogo | null>(null);
  const [nombre, setNombre] = useState('');
  const [errorNombre, setErrorNombre] = useState<string | null>(null);
  const [errorModal, setErrorModal] = useState<string | null>(null);
  const [errorDialogo, setErrorDialogo] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [cambiandoDefecto, setCambiandoDefecto] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const btnNuevoRef = useRef<HTMLButtonElement>(null);
  const btnEditarRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const restoreEditarRef = useRef<HTMLButtonElement | null>(null);
  const inputNombreRef = useRef<HTMLInputElement>(null);

  /** `silencioso`: relee sin esqueleto (tras una escritura), para que la tabla no parpadee. */
  const cargar = useCallback((silencioso = false) => {
    if (!silencioso) setCarga('cargando');
    api.get<Documento[]>(RUTA_DOCUMENTOS_RECOGIDA)
      .then((lista) => { setDocumentos(lista); setCarga('ok'); })
      .catch((e) => {
        if (silencioso) return;
        setDocumentos([]);
        setCarga(statusDe(e) === 403 ? 'error403' : 'error');
      });
  }, []);

  useEffect(() => { cargar(); }, [cargar]);
  useEffect(() => { if (errorNombre) inputNombreRef.current?.focus(); }, [errorNombre]);

  const visibles = filtrarPorEstado(documentos, filtro, (d) => d.activo);
  const porDefectoActivos = documentos.filter((d) => d.activo && d.porDefecto);
  const esUnicoDefecto = (d: Documento) => d.activo && d.porDefecto && porDefectoActivos.length === 1;
  const reemplazar = (d: Documento) => setDocumentos((xs) => xs.map((x) => (x.id === d.id ? d : x)));

  const cerrarModal = () => { setModal(null); setNombre(''); setErrorNombre(null); setErrorModal(null); };
  const abrirCrear = () => { cerrarModal(); setModal({ tipo: 'crear' }); };
  const abrirEditar = (documento: Documento) => {
    restoreEditarRef.current = btnEditarRefs.current.get(documento.id) ?? null;
    setNombre(documento.nombre);
    setErrorNombre(null);
    setErrorModal(null);
    setModal({ tipo: 'editar', documento });
  };

  /** 404 y los 409 que dicen «la pantalla estaba desactualizada»: aviso y lista al día. Devuelve si lo atendió. */
  const recargarSiDesactualizada = (e: unknown): boolean => {
    const codigo = codigoDe(e);
    const copy = statusDe(e) === 404 ? COPY.noEsta
      : codigo === C('ULTIMO_POR_DEFECTO') ? COPY.ultimoDefecto
        : codigo === C('DOCUMENTO_RECOGIDA_DEL_SISTEMA') ? COPY.sistema
          : null;
    if (!copy) return false;
    toastError(copy, undefined, { id: TOAST_ERR_ID });
    cerrarModal();
    setDialogo(null);
    cargar(true);
    return true;
  };

  const guardarModal = async () => {
    const fallo = validarNombre(nombre);
    if (fallo) { setErrorNombre(fallo); setErrorModal(null); return; }
    const recortado = nombre.trim();
    setGuardando(true);
    setErrorNombre(null);
    setErrorModal(null);
    try {
      if (modal?.tipo === 'crear') {
        const orden = documentos.reduce((m, x) => Math.max(m, x.orden), 0) + PASO_ORDEN;
        await api.post(RUTA_DOCUMENTOS_RECOGIDA, { nombre: recortado, orden });
        toastOk(COPY.creado, { id: TOAST_ID });
      } else if (modal?.tipo === 'editar') {
        await api.patch(`${RUTA_DOCUMENTOS_RECOGIDA}/${modal.documento.id}`, { nombre: recortado });
        toastOk(COPY.guardado, { id: TOAST_ID });
      }
      cerrarModal();
      cargar(true);
    } catch (e) {
      if (recargarSiDesactualizada(e)) return;
      const status = statusDe(e);
      if (status === 409) setErrorNombre(COPY.duplicado);
      else if (status === 422) setErrorNombre(/máximo|maximo|120/i.test(mensajeDe(e)) ? COPY.largo : COPY.vacio);
      else setErrorModal(COPY.guardar);
    } finally {
      setGuardando(false);
    }
  };

  /** Guarda al momento y NO es optimista: el switch queda `ocupado` hasta que responde el API. */
  const cambiarDefecto = async (d: Documento, porDefecto: boolean) => {
    setCambiandoDefecto(d.id);
    try {
      const actualizado = await api.patch<Documento>(`${RUTA_DOCUMENTOS_RECOGIDA}/${d.id}`, { porDefecto });
      reemplazar(actualizado);
      toastOk(porDefecto
        ? `«${d.nombre}» irá por defecto en los trámites que aún no han salido.`
        : `«${d.nombre}» ya no irá por defecto.`, { id: TOAST_ID });
    } catch (e) {
      if (!recargarSiDesactualizada(e)) toastError(COPY.errorDefecto, undefined, { id: TOAST_ERR_ID });
    } finally {
      setCambiandoDefecto(null);
    }
  };

  const activar = async (d: Documento) => {
    setCambiandoDefecto(d.id);
    try {
      const r = await api.patch<CambiarEstadoDocumentoRecogidaRespuesta>(`${RUTA_DOCUMENTOS_RECOGIDA}/${d.id}/estado`, { activo: true });
      reemplazar(r.documento);
      toastOk(COPY.activado, { id: TOAST_ID });
    } catch (e) {
      if (!recargarSiDesactualizada(e)) toastError(COPY.estado, undefined, { id: TOAST_ERR_ID });
    } finally {
      setCambiandoDefecto(null);
    }
  };

  const confirmarDesactivar = async () => {
    if (!dialogo) return;
    setGuardando(true);
    setErrorDialogo(null);
    try {
      const r = await api.patch<CambiarEstadoDocumentoRecogidaRespuesta>(
        `${RUTA_DOCUMENTOS_RECOGIDA}/${dialogo.documento.id}/estado`, { activo: false });
      reemplazar(r.documento);
      setDialogo(null);
      if (r.documentosAbiertos > 0) setAviso(textoAvisoAbiertos(r.documento.nombre, r.documentosAbiertos));
      else toastOk(COPY.desactivado, { id: TOAST_ID });
    } catch (e) {
      if (!recargarSiDesactualizada(e)) setErrorDialogo(COPY.estado);
    } finally {
      setGuardando(false);
    }
  };

  const encabezado = (
    <thead>
      <FlitTr>
        <FlitTh>Documento</FlitTh>
        <FlitTh>Por defecto</FlitTh>
        <FlitTh>Estado</FlitTh>
        <FlitTh>Acciones</FlitTh>
      </FlitTr>
    </thead>
  );

  return (
    <div className="space-y-3">
      {aviso && (
        <InlineAlert tono="info" accion={(
          <button type="button" className={flitBtnIconoSm} aria-label="Cerrar aviso" onClick={() => setAviso(null)}>
            <Cerrar size={14} aria-hidden="true" />
          </button>
        )}>
          <p className="m-0">{aviso}</p>
        </InlineAlert>
      )}

      {/* La primaria solo con la lista a la vista: cargando, con error o sin permiso no hay nada que crear. */}
      {carga === 'ok' && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          {documentos.length > 0 ? <FiltroEstadoPills valor={filtro} onCambio={setFiltro} /> : <span />}
          <button ref={btnNuevoRef} type="button" className={`${flitBtnPrimary} shrink-0`} style={flitBtnPrimaryStyle}
            onClick={abrirCrear}>
            Nuevo documento
          </button>
        </div>
      )}

      {carga === 'cargando' && (
        <div role="status" aria-label="Cargando documentos que se recogen…">
          <span className="sr-only">Cargando documentos que se recogen…</span>
          <FlitTable>
            {encabezado}
            <tbody>
              {[0, 1, 2].map((i) => (
                <FlitTr key={i}>
                  <td className="px-4 py-3"><div className="h-4 w-40 rounded" style={{ background: 'var(--color-border)' }} /></td>
                  <td className="px-4 py-3"><div className="h-6 w-12 rounded-full" style={{ background: 'var(--color-border)' }} /></td>
                  <td className="px-4 py-3"><div className="h-5 w-16 rounded-full" style={{ background: 'var(--color-border)' }} /></td>
                  <td className="px-4 py-3"><div className="h-7 w-24 rounded" style={{ background: 'var(--color-border)' }} /></td>
                </FlitTr>
              ))}
            </tbody>
          </FlitTable>
        </div>
      )}

      {carga === 'error' && (
        <FlitCard>
          <div role="alert" className="flex flex-wrap items-center gap-3 text-sm" style={{ color: 'var(--kit-rojo-texto)' }}>
            <p className="flex-1">{COPY.carga}</p>
            <button type="button" className={flitBtnSecondary} style={flitBtnSecondaryStyle} onClick={() => cargar()}>Reintentar</button>
          </div>
        </FlitCard>
      )}

      {carga === 'error403' && (
        <FlitCard>
          <p role="alert" className="text-sm" style={{ color: 'var(--kit-rojo-texto)' }}>{COPY.sinPermiso}</p>
        </FlitCard>
      )}

      {carga === 'ok' && (documentos.length === 0 ? (
        <FlitCard><FlitEmpty>{COPY.listaVacia}</FlitEmpty></FlitCard>
      ) : visibles.length === 0 ? (
        <FlitEmpty>
          <p>{filtro === 'activos' ? 'Ningún documento activo.' : 'Ningún documento inactivo.'}</p>
          <button type="button" className={`${flitBtnSecondarySm} mt-3`} style={flitBtnSecondaryStyle} onClick={() => setFiltro('todos')}>
            Ver todos
          </button>
        </FlitEmpty>
      ) : (
        <>
          <FlitTable label="Documentos que se recogen">
            {encabezado}
            <tbody>
              {visibles.map((d) => {
                const idAyuda = `documento-sistema-ayuda-${d.id}`;
                const idMotivo = `documento-defecto-motivo-${d.id}`;
                const unico = esUnicoDefecto(d);
                const motivoBloqueo = !d.activo ? COPY.inactivoNoDefecto : unico ? COPY.unicoDefecto : null;
                return (
                  <FlitTr key={d.id}>
                    <td className="px-4 py-2.5 text-sm" style={{ color: 'var(--color-text-primary)' }}>
                      <span className="inline-flex flex-wrap items-center gap-2">
                        {d.nombre}
                        {d.esSistema && (
                          <StatusChip tone="neutral" icono={<Candado size={14} aria-hidden="true" />}>Del sistema</StatusChip>
                        )}
                      </span>
                      {d.esSistema && (
                        <p id={idAyuda} className="mb-0 mt-1 max-w-[34rem] text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                          {COPY.ayudaSistema}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex min-w-[9rem] max-w-[16rem] flex-col items-start gap-1">
                        <FlitSwitch
                          checked={d.porDefecto}
                          etiqueta={`${d.nombre} va por defecto`}
                          ocupado={cambiandoDefecto === d.id}
                          deshabilitado={!!motivoBloqueo}
                          describedBy={motivoBloqueo ? idMotivo : undefined}
                          testId={`documento-defecto-${d.clave}`}
                          onToggle={(si) => void cambiarDefecto(d, si)}
                        />
                        {motivoBloqueo && (
                          <p id={idMotivo} className="m-0 text-xs" style={{ color: 'var(--color-text-secondary)' }}>{motivoBloqueo}</p>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-2.5"><ChipEstado activo={d.activo} /></td>
                    <td className="px-4 py-2.5">
                      <div className="flex flex-wrap items-center gap-1">
                        {!d.esSistema && (
                          <button
                            type="button"
                            className={flitBtnSecondarySm}
                            ref={(el) => { if (el) btnEditarRefs.current.set(d.id, el); else btnEditarRefs.current.delete(d.id); }}
                            aria-label={`Editar ${d.nombre}`}
                            onClick={() => abrirEditar(d)}
                          >
                            Editar
                          </button>
                        )}
                        <MenuFila
                          etiqueta={`Acciones de ${d.nombre}`}
                          opciones={[
                            d.activo
                              ? { id: 'desactivar', texto: 'Desactivar', tono: 'peligro', onElegir: () => { setErrorDialogo(null); setDialogo({ documento: d, unico }); } }
                              : { id: 'activar', texto: 'Activar', onElegir: () => void activar(d) },
                          ]}
                        />
                      </div>
                    </td>
                  </FlitTr>
                );
              })}
            </tbody>
          </FlitTable>
          <PieConteo visibles={visibles.length} total={documentos.length} />
        </>
      ))}

      {modal && (
        <FlitModal
          title={modal.tipo === 'crear' ? 'Nuevo documento' : 'Editar documento'}
          onClose={cerrarModal}
          restoreFocusRef={modal.tipo === 'crear' ? btnNuevoRef : restoreEditarRef}
          cierreBloqueado={guardando}
        >
          <form noValidate onSubmit={(e) => { e.preventDefault(); void guardarModal(); }} className="space-y-4">
            <FlitField label="Nombre *">
              <input
                ref={inputNombreRef}
                id="documento-recogida-nombre"
                className={flitInp}
                value={nombre}
                onChange={(e) => { setNombre(e.target.value); setErrorNombre(null); }}
                maxLength={MAX_NOMBRE_DOCUMENTO_RECOGIDA}
                aria-required={true}
                aria-invalid={errorNombre ? true : undefined}
                aria-describedby={errorNombre ? 'documento-recogida-nombre-error' : undefined}
                autoComplete="off"
              />
              {errorNombre && (
                <p id="documento-recogida-nombre-error" className="mt-1 text-xs" style={{ color: 'var(--kit-rojo-texto)' }}>{errorNombre}</p>
              )}
            </FlitField>
            {errorModal && <p role="alert" className="text-sm" style={{ color: 'var(--kit-rojo-texto)' }}>{errorModal}</p>}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" className={flitBtnSecondary} style={flitBtnSecondaryStyle} onClick={cerrarModal} disabled={guardando}>
                Cancelar
              </button>
              <button type="submit" className={flitBtnPrimary} style={flitBtnPrimaryStyle} disabled={guardando}>
                {guardando ? 'Guardando…' : modal.tipo === 'crear' ? 'Crear documento' : 'Guardar cambios'}
              </button>
            </div>
          </form>
        </FlitModal>
      )}

      {dialogo && (
        <FlitModal
          title={dialogo.unico ? 'No se puede desactivar' : 'Desactivar documento'}
          onClose={() => { if (!guardando) setDialogo(null); }}
          cierreBloqueado={guardando}
        >
          <p className="text-sm" style={{ color: 'var(--color-text-secondary)' }}>
            {dialogo.unico
              ? COPY.unicoDesactivar
              : `Si desactiva «${dialogo.documento.nombre}», no se podrá elegir al mandar a recoger. Lo que ya está en curso sigue su recogida hasta terminar.${dialogo.documento.porDefecto ? ' También deja de ir por defecto.' : ''}`}
          </p>
          {errorDialogo && <p role="alert" className="mt-3 text-sm" style={{ color: 'var(--kit-rojo-texto)' }}>{errorDialogo}</p>}
          <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            {dialogo.unico ? (
              <button type="button" className={flitBtnPrimary} style={flitBtnPrimaryStyle} onClick={() => setDialogo(null)}>Entendido</button>
            ) : (<>
              <button type="button" className={flitBtnSecondary} style={flitBtnSecondaryStyle} onClick={() => setDialogo(null)} disabled={guardando}>
                Cancelar
              </button>
              <button type="button" className={flitBtnDanger} disabled={guardando} onClick={() => void confirmarDesactivar()}>
                {guardando ? 'Guardando…' : 'Desactivar'}
              </button>
            </>)}
          </div>
        </FlitModal>
      )}
    </div>
  );
}
