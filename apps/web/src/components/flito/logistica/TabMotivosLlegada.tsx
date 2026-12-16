// FLITO Logística — «Configuración › Motivos de viaje» (HU #14120; Épica #15055, B3, ADR-0065; spec
// `docs/ux/logistica-viajes-mes-proveedor-15055-slim.md` §5). Catálogo único: por qué un documento pasa por FLIT y por qué
// se cobra un viaje adicional. GET al montar ESTA pestaña, nunca al montar la consola. Sin DELETE. Tono: usted.
//
// Los motivos del sistema (`esSistema`, Épica #15021, G6) van al final y sin flechas, con el chip «Del sistema» y
// «Protegido» en lugar de las acciones. Si el API responde 409 `MOTIVO_LLEGADA_DEL_SISTEMA` (pantalla desactualizada),
// toast y la lista se relee.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CodigoErrorModuloRecogida, MotivoLlegadaDto } from '@operaciones/shared-types';
import { api, ApiError } from '../../../lib/api';
import { codigoDe } from '../../../lib/viajesCliente';
import { ErrorVista, Vacio } from '../../flit/Cargador';
import DataTable, { type ColumnaTabla } from '../../flit/DataTable';
import FlitModal from '../../flit/FlitModal';
import GradientButton from '../../flit/GradientButton';
import InlineAlert from '../../flit/InlineAlert';
import { Icono } from '../../flit/kit/Icono';
import { MenuFila } from '../../flit/MenuFila';
import StatusChip from '../../flit/StatusChip';
import { toastError, toastOk } from '../../flit/ToastFlito';
import { flitBtnIconoSm, flitBtnPrimary, flitBtnSecondarySm } from '../../flit/flitPageKit';
import { FiltroEstadoPills, ChipEstado, PieConteo, filtrarPorEstado, type FiltroEstado } from '../../clientes/EstadoRegistro';
import { Botonera, TINTA_1, TINTA_2 } from './hoy/piezasHoy';
import ModalMotivoViaje from './ModalMotivoViaje';
import { RUTA_MOTIVOS, textoActivar, textoDesactivar, textoUso } from './motivosViaje';

export type MotivoLlegada = MotivoLlegadaDto;

const COPY = {
  guardar: 'No pudimos guardar el motivo. Intente de nuevo.',
  estado: 'No pudimos cambiar el estado. Intente de nuevo.',
  noEsta: 'Ese motivo ya no está. Recargamos la lista.',
  sistema: 'Ese motivo es del sistema: no se puede cambiar.',
  carga: 'No pudimos cargar los motivos de viaje.',
  sinPermiso: 'No tiene permiso para gestionar los motivos de viaje.',
  exigeDetalle: 'En viajes adicionales pide escribir cuál fue.',
} as const;
const CODIGO_SISTEMA = 'MOTIVO_LLEGADA_DEL_SISTEMA' satisfies CodigoErrorModuloRecogida;
/**
 * La línea de un motivo del sistema. El DTO no trae su `clave`; el nombre de un motivo del sistema no se puede cambiar,
 * así que «Ruta por FLIT» (`ruta_por_flit`, el del cierre de la OT) se reconoce por él. Los demás llevan la línea general.
 */
const ayudaSistema = (m: MotivoLlegada) => (m.nombre === 'Ruta por FLIT'
  ? 'FLITO lo pone solo cuando una compañía va a FLIT al cerrar la OT. No se puede renombrar ni desactivar.'
  : 'FLITO lo pone solo: nadie lo elige a mano. No se puede renombrar ni desactivar.');

const PASO_ORDEN = 10;
const TOAST_ID = 'motivo-llegada';
const TOAST_ERR_ID = 'motivo-llegada-error';

type Carga = 'cargando' | 'ok' | 'error' | 'error403';
type ModalModo = { tipo: 'crear' } | { tipo: 'editar'; motivo: MotivoLlegada };
type DialogoEstado = { motivo: MotivoLlegada; activo: boolean };

const statusDe = (e: unknown) => (e instanceof ApiError ? e.status : null);

/** Los del sistema al final: nadie los elige a mano, así que su orden no se ve en ninguna lista (P7). */
function ordenadosDe(motivos: MotivoLlegada[]): MotivoLlegada[] {
  return [...motivos].sort((a, b) => Number(!!a.esSistema) - Number(!!b.esSistema)
    || a.orden - b.orden || a.nombre.localeCompare(b.nombre, 'es'));
}

export default function TabMotivosLlegada() {
  const [carga, setCarga] = useState<Carga>('cargando');
  const [motivos, setMotivos] = useState<MotivoLlegada[]>([]);
  const [filtro, setFiltro] = useState<FiltroEstado>('todos');
  const [modal, setModal] = useState<ModalModo | null>(null);
  const [dialogo, setDialogo] = useState<DialogoEstado | null>(null);
  const [errorDialogo, setErrorDialogo] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [reordenando, setReordenando] = useState<string | null>(null);

  const btnNuevoRef = useRef<HTMLButtonElement>(null);
  const btnEditarRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const restoreEditarRef = useRef<HTMLButtonElement | null>(null);

  const cargar = useCallback(() => {
    setCarga('cargando');
    api.get<MotivoLlegada[]>(RUTA_MOTIVOS)
      .then((lista) => { setMotivos(lista); setCarga('ok'); })
      .catch((e: unknown) => { setMotivos([]); setCarga(statusDe(e) === 403 ? 'error403' : 'error'); });
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  const ordenados = ordenadosDe(motivos);
  /** Los que se mueven con las flechas: sin los del sistema. */
  const ordenables = ordenados.filter((m) => !m.esSistema);
  const visibles = filtrarPorEstado(ordenados, filtro, (m) => m.activo);

  const abrirEditar = (motivo: MotivoLlegada) => {
    restoreEditarRef.current = btnEditarRefs.current.get(motivo.id) ?? null;
    setModal({ tipo: 'editar', motivo });
  };

  /** 404 o motivo del sistema: la pantalla estaba desactualizada. Aviso y lista al día. `true` = atendido. */
  const fueraDeLista = (e: unknown): boolean => {
    const delSistema = codigoDe(e) === CODIGO_SISTEMA;
    if (!delSistema && statusDe(e) !== 404) return false;
    toastError(delSistema ? COPY.sistema : COPY.noEsta, undefined, { id: TOAST_ERR_ID });
    setModal(null);
    setDialogo(null);
    cargar();
    return true;
  };

  const mover = async (motivo: MotivoLlegada, dir: -1 | 1) => {
    const vecino = ordenables[ordenables.findIndex((m) => m.id === motivo.id) + dir];
    if (!vecino) return;
    setReordenando(motivo.id);
    try {
      await api.patch(`${RUTA_MOTIVOS}/${motivo.id}`, { orden: vecino.orden });
      await api.patch(`${RUTA_MOTIVOS}/${vecino.id}`, { orden: motivo.orden });
      toastOk('Orden actualizado.', { id: TOAST_ID });
      cargar();
    } catch (e) {
      if (!fueraDeLista(e)) toastError(COPY.guardar, undefined, { id: TOAST_ERR_ID });
    } finally {
      setReordenando(null);
    }
  };

  const abrirEstado = (motivo: MotivoLlegada, activo: boolean) => { setErrorDialogo(null); setDialogo({ motivo, activo }); };

  const confirmarEstado = async () => {
    if (!dialogo) return;
    setGuardando(true);
    setErrorDialogo(null);
    try {
      await api.patch(`${RUTA_MOTIVOS}/${dialogo.motivo.id}/estado`, { activo: dialogo.activo });
      toastOk(dialogo.activo ? 'Motivo activado.' : 'Motivo desactivado.', { id: TOAST_ID });
      setDialogo(null);
      cargar();
    } catch (e) {
      if (!fueraDeLista(e)) setErrorDialogo(COPY.estado);
    } finally {
      setGuardando(false);
    }
  };

  const columnas: ColumnaTabla<MotivoLlegada>[] = [
    {
      key: 'motivo', header: 'Motivo',
      render: (m) => (
        <span className="block min-w-0 text-right min-[901px]:max-w-[34rem] min-[901px]:text-left">
          <span className={`inline-flex flex-wrap items-center justify-end gap-2 min-[901px]:justify-start ${TINTA_1}`}>
            {m.nombre}
            {m.esSistema && <StatusChip tone="neutral" icono={<Icono nombre="candado" size={14} />}>Del sistema</StatusChip>}
          </span>
          {m.esSistema && <span id={`motivo-sistema-ayuda-${m.id}`} className={`mt-1 block text-xs font-normal ${TINTA_2}`}>{ayudaSistema(m)}</span>}
          {m.exigeDetalle && <span className={`mt-1 block text-xs font-normal ${TINTA_2}`}>{COPY.exigeDetalle}</span>}
        </span>
      ),
    },
    { key: 'uso', header: 'Se usa', render: textoUso },
    { key: 'estado', header: 'Estado', render: (m) => <ChipEstado activo={m.activo} /> },
    {
      key: 'acciones', header: <span className="sr-only">Acciones</span>, etiqueta: 'Acciones', acciones: true,
      render: (m) => {
        if (m.esSistema) {
          // Texto, no botón: no hay nada que hacer con él (spec #15021 §5.5).
          return (
            <span className={`inline-flex items-center gap-1.5 px-2 py-1.5 text-[0.8125rem] ${TINTA_2}`} aria-describedby={`motivo-sistema-ayuda-${m.id}`}>
              <Icono nombre="candado" size={14} />Protegido
            </span>
          );
        }
        const idx = ordenables.findIndex((x) => x.id === m.id);
        const ocupado = reordenando === m.id;
        return (
          <span className="inline-flex flex-wrap items-center justify-end gap-1 min-[901px]:flex-nowrap">
            <button type="button" className={flitBtnIconoSm} aria-label={`Subir ${m.nombre}`} title={`Subir ${m.nombre}`}
              disabled={idx === 0 || ocupado} onClick={() => { void mover(m, -1); }}><Icono nombre="arriba" size={14} /></button>
            <button type="button" className={flitBtnIconoSm} aria-label={`Bajar ${m.nombre}`} title={`Bajar ${m.nombre}`}
              disabled={idx === ordenables.length - 1 || ocupado} onClick={() => { void mover(m, 1); }}><Icono nombre="abajo" size={14} /></button>
            <button type="button" className={flitBtnSecondarySm} aria-label={`Editar ${m.nombre}`}
              ref={(el) => { if (el) btnEditarRefs.current.set(m.id, el); else btnEditarRefs.current.delete(m.id); }}
              onClick={() => abrirEditar(m)}>Editar</button>
            <MenuFila etiqueta={`Acciones de ${m.nombre}`} opciones={[
              m.activo
                ? { id: 'desactivar', texto: 'Desactivar', tono: 'peligro', onElegir: () => abrirEstado(m, false) }
                : { id: 'activar', texto: 'Activar', onElegir: () => abrirEstado(m, true) },
            ]} />
          </span>
        );
      },
    },
  ];

  return (
    <div className="card space-y-4">
      {/* La primaria solo con la lista a la vista: cargando, con error o sin permiso no hay nada que crear. */}
      {carga === 'ok' && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          {motivos.length > 0 ? <FiltroEstadoPills valor={filtro} onCambio={setFiltro} /> : <span />}
          <button ref={btnNuevoRef} type="button" className={`${flitBtnPrimary} max-sm:w-full`} onClick={() => setModal({ tipo: 'crear' })}>Nuevo motivo</button>
        </div>
      )}

      {carga === 'cargando' && (
        <div role="status" aria-busy="true" aria-label="Cargando motivos de viaje…" data-kit="esqueleto" className="space-y-2">
          {[0, 1, 2, 3].map((i) => <div key={i} className="kit-esqueleto h-12 w-full opacity-60" />)}
        </div>
      )}
      {carga === 'error' && <ErrorVista texto={COPY.carga} onReintentar={cargar} />}
      {carga === 'error403' && <ErrorVista texto={COPY.sinPermiso} />}

      {carga === 'ok' && (motivos.length === 0 ? (
        <Vacio texto="No hay motivos de viaje." detalle="Cree el primero con «Nuevo motivo»." />
      ) : visibles.length === 0 ? (
        <Vacio texto={filtro === 'activos' ? 'Ningún motivo activo.' : 'Ningún motivo inactivo.'} icono="filtro"
          accion={<button type="button" className={flitBtnSecondarySm} onClick={() => setFiltro('todos')}>Ver todos</button>} />
      ) : (
        <>
          <DataTable ariaLabel="Motivos de viaje" columnas={columnas} filas={visibles} getKey={(m) => m.id} />
          <PieConteo visibles={visibles.length} total={motivos.length} />
        </>
      ))}

      {modal && (
        <ModalMotivoViaje motivo={modal.tipo === 'editar' ? modal.motivo : null}
          orden={motivos.reduce((max, m) => Math.max(max, m.orden), 0) + PASO_ORDEN}
          restoreFocusRef={modal.tipo === 'crear' ? btnNuevoRef : restoreEditarRef}
          onCerrar={() => setModal(null)} onFueraDeLista={fueraDeLista}
          onGuardado={() => {
            toastOk(modal.tipo === 'crear' ? 'Motivo creado.' : 'Cambios guardados.', { id: TOAST_ID });
            setModal(null);
            cargar();
          }} />
      )}

      {dialogo && (
        <FlitModal title={dialogo.activo ? 'Activar motivo' : 'Desactivar motivo'} onClose={() => setDialogo(null)} cierreBloqueado={guardando}>
          <p className={`m-0 text-sm ${TINTA_2}`}>{dialogo.activo ? textoActivar(dialogo.motivo) : textoDesactivar(dialogo.motivo)}</p>
          {errorDialogo && <div className="mt-3"><InlineAlert tono="danger"><p className="m-0">{errorDialogo}</p></InlineAlert></div>}
          <Botonera>
            <GradientButton type="button" variant="secondary" className="w-full sm:w-auto" disabled={guardando} onClick={() => setDialogo(null)}>Cancelar</GradientButton>
            <GradientButton type="button" variant={dialogo.activo ? 'primary' : 'alerta'} className="w-full sm:w-auto" ocupado={guardando}
              onClick={() => { void confirmarEstado(); }}>
              {guardando ? 'Guardando…' : dialogo.activo ? 'Activar' : 'Desactivar'}
            </GradientButton>
          </Botonera>
        </FlitModal>
      )}
    </div>
  );
}
