// Pestaña Drive · Medellín (HU #11010 / Épica #15156).
//
// Origen: OneDrive/SharePoint de SITTI (consolidados diarios). Se puede procesar un día, «Procesar
// todo» lo pendiente en segundo plano, o dejar la corrida diaria encendida. Si la sesión caducó
// (`code === 'SessionExpiredError'`) o la cuenta no tiene permiso (`SittiNoAccessError`, se puede
// entrar con otra), CTA «Renovar acceso» + modal noVNC; en `SittiConfigError` no se ofrece renovar
// (config incompleta ≠ cookies). Nada se sube desde la máquina de quien opera.

import { useEffect, useRef, useState, type RefObject } from 'react';
import toast from 'react-hot-toast';
import { api, codigoDeError, errorMessage } from '../../../lib/api';
import { useAuth } from '../../../lib/auth';
import { FlitCard } from '../../flit/flitPageKit';
import GradientButton from '../../flit/GradientButton';
import DataTable, { type ColumnaTabla } from '../../flit/DataTable';
import InlineAlert from '../../flit/InlineAlert';
import { EstadoVista } from '../../flit/Cargador';
import StatusChip from '../../flit/StatusChip';
import { Icono } from '../../flit/kit/Icono';
import ModalRenovarSesionSitti from './ModalRenovarSesionSitti';
import DriveAutomatico from './DriveAutomatico';
import DriveAvance from './DriveAvance';
import ModalProcesarTodo from './ModalProcesarTodo';
import RegistroDrive, { type RegistroRow } from './RegistroDrive';
import { useLoteDrive } from './useLoteDrive';
import { URL_DRIVE, fechaHora, tamano, type ArchivoDrive, type EstadoLote, type ResultadoCarga } from './tipos';

interface ResultadoProcesoDrive extends ResultadoCarga {
  archivo: string; totalPaginas: number; cuentasDetectadas: number; placasUnicas: number;
}

/** `terminadoEn` del último aviso descartado: el descarte es solo de esta pestaña del navegador. */
const CLAVE_DESCARTADO = 'derechos-drive-lote-descartado';

export default function TabDrive({ onProcesado, onAvance }: {
  onProcesado: (r: ResultadoCarga) => void;
  /** El «Procesar todo» avanzó: la página refresca sus registrados. */
  onAvance: () => void;
}) {
  const { hasFuncion } = useAuth();
  // Misma guarda que las rutas que procesan y renuevan sesión (`derechos.drive.procesar`).
  const puedeProcesar = hasFuncion('derechos.drive.procesar');
  const [archivos, setArchivos] = useState<ArchivoDrive[] | null>(null);
  const [registro, setRegistro] = useState<RegistroRow[] | null>(null);
  const [verRegistro, setVerRegistro] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [procesando, setProcesando] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  /** Botón que abrió «Renovar acceso» (recibe el foco al cerrar); null = modal cerrado. */
  const [modalRenovar, setModalRenovar] = useState<RefObject<HTMLButtonElement> | null>(null);
  const renovarBtnRef = useRef<HTMLButtonElement>(null);
  const renovarLoteRef = useRef<HTMLButtonElement>(null);
  const procesarTodoRef = useRef<HTMLButtonElement>(null);
  const continuarRef = useRef<HTMLButtonElement>(null);
  const [confirmar, setConfirmar] = useState<{ desde: string; foco: RefObject<HTMLButtonElement> } | null>(null);
  /** Alcance del último lote iniciado aquí: «Continuar» lo propone de nuevo. */
  const ultimoDesde = useRef('');
  const [deteniendo, setDeteniendo] = useState(false);
  const [descartado, setDescartado] = useState(() => sessionStorage.getItem(CLAVE_DESCARTADO));
  const { lote, errorLote, reconsultar, fijarLote } = useLoteDrive(puedeProcesar);
  const loteEnCurso = lote?.estado === 'en_curso';

  const avisoSesion = errorCode === 'SessionExpiredError'
    ? { titulo: 'La sesión de OneDrive SITTI caducó.', detalle: 'Renueva el acceso e inténtalo de nuevo.', cuenta: 'Inicia sesión con la cuenta de contabilidad.' }
    : errorCode === 'SittiNoAccessError'
      ? { titulo: 'La cuenta no tiene permiso sobre la carpeta de OneDrive SITTI.', detalle: 'Renueva el acceso con una cuenta autorizada o avisa a operaciones.', cuenta: 'Inicia sesión con una cuenta que pueda abrir la carpeta de recibos.' }
      : null;
  const mostrarCtaRenovar = avisoSesion !== null && puedeProcesar;

  useEffect(() => {
    api.get<RegistroRow[]>(`${URL_DRIVE}/registro`)
      .then(setRegistro)
      .catch(() => setRegistro([]));
  }, [nonce]);

  // `nonce` refresca sin vaciar la tabla; el esqueleto de carga solo vuelve al reintentar.
  useEffect(() => {
    let vivo = true;
    api.get<ArchivoDrive[]>(`${URL_DRIVE}/archivos`)
      .then((lista) => { if (vivo) { setArchivos(lista); setError(null); setErrorCode(null); } })
      .catch((e) => {
        if (!vivo) return;
        setError(errorMessage(e));
        setErrorCode(codigoDeError(e));
        setArchivos((antes) => antes ?? []);
      });
    return () => { vivo = false; };
  }, [nonce]);

  const refrescar = () => setNonce((n) => n + 1);
  const reintentarListado = () => {
    setArchivos(null); setError(null); setErrorCode(null);
    refrescar();
  };

  // Al avanzar el lote se refrescan tabla y conteos (la primera lectura no cuenta como avance).
  const huella = lote && `${lote.estado}:${lote.iniciadoEn}:${lote.procesados + lote.fallidos.length}`;
  const huellaPrevia = useRef<string | null>(null);
  useEffect(() => {
    if (!huella) return;
    if (huellaPrevia.current !== null && huellaPrevia.current !== huella) { refrescar(); onAvance(); }
    huellaPrevia.current = huella;
  }, [huella, onAvance]);

  useEffect(() => { if (!loteEnCurso) setDeteniendo(false); }, [loteEnCurso]);

  async function procesar(a: ArchivoDrive) {
    setProcesando(a.fileId); setError(null); setErrorCode(null);
    try {
      const r = await api.post<ResultadoProcesoDrive>(`${URL_DRIVE}/procesar`, { fileId: a.fileId });
      toast.success(
        r.registrados.length > 0
          ? `${r.registrados.length} derecho(s) registrado(s) de ${a.nombre}`
          : `${a.nombre} procesado — revisa el detalle`,
      );
      onProcesado(r);
      refrescar();
    } catch (e) {
      toast.error(errorMessage(e));
      setError(errorMessage(e));
      setErrorCode(codigoDeError(e));
    } finally {
      setProcesando(null);
    }
  }

  async function detener() {
    setDeteniendo(true);
    try {
      fijarLote(await api.post<EstadoLote>(`${URL_DRIVE}/lote/detener`, {}));
    } catch (e) {
      setDeteniendo(false);
      // 409 = ya no hay lote en curso: basta con volver a leer el avance.
      if ((e as { status?: number }).status !== 409) toast.error('No se pudo detener el proceso. Inténtalo de nuevo.');
      reconsultar();
    }
  }

  function descartarAviso() {
    const marca = lote?.terminadoEn ?? '';
    sessionStorage.setItem(CLAVE_DESCARTADO, marca);
    setDescartado(marca);
    procesarTodoRef.current?.focus();
  }

  const colsArchivos: ColumnaTabla<ArchivoDrive>[] = [
    { key: 'archivo', header: 'Archivo', className: 'font-medium', render: (a) => a.nombre },
    {
      // La fecha sola no era accionable: en una carpeta compartida lo que hace falta es saber a quién preguntar.
      key: 'modificado', header: 'Modificado', className: 'text-xs', render: (a) => (
        <>
          <div>{a.modificadoEn ? fechaHora(a.modificadoEn) : '—'}</div>
          {a.modificadoPor && (
            <div className="text-[color:var(--color-text-tertiary)]">por {a.modificadoPor}</div>
          )}
        </>
      ),
    },
    { key: 'tamano', header: 'Tamaño', className: 'text-xs tabular-nums', render: (a) => tamano(a.tamanoBytes) },
    {
      // Informativo, no una prohibición: si el organismo reemplazó el archivo del día hay que poder
      // releerlo. Lo que impide duplicar es el hash de cada recibo.
      key: 'procesado', header: 'Procesado', className: 'text-xs', render: (a) => (
        a.procesadoEn
          ? <StatusChip tone="success">{fechaHora(a.procesadoEn)}</StatusChip>
          : a.omitidoEn
            // Ya estaba en la carpeta cuando se encendió el barrido: se dio por visto
            // sin gastar OCR en histórico que nadie pidió. Se puede procesar a mano.
            ? (
              <span title="Ya estaba en la carpeta al encender el barrido automático. Se puede procesar a mano.">
                <StatusChip tone="neutral">Dado por visto</StatusChip>
              </span>
            )
            : <span className="text-[color:var(--color-text-tertiary)]">Nunca</span>
      ),
    },
    ...(puedeProcesar ? [{
      key: 'accion', header: 'Acción', align: 'center' as const, acciones: true, render: (a: ArchivoDrive) => (
        <GradientButton
          variant="secondary" size="sm"
          disabled={procesando !== null || loteEnCurso}
          onClick={() => procesar(a)}
        >
          {procesando === a.fileId ? 'Procesando…' : a.procesadoEn ? 'Reprocesar' : 'Procesar'}
        </GradientButton>
      ),
    }] : []),
  ];


  // Los 4 estados del listado del Drive. Un fallo al PROCESAR deja la lista a la vista y se avisa encima.
  const estadoArchivos = !archivos && !error ? 'loading'
    : error && (archivos ?? []).length === 0 ? 'error'
      : (archivos ?? []).length === 0 ? 'empty' : 'ready';

  const t = archivos?.length ?? 0;
  const p = (archivos ?? []).filter((a) => !a.procesadoEn).length;
  const consolidados = `${t} ${t === 1 ? 'consolidado' : 'consolidados'}`;
  const resumen = estadoArchivos === 'loading' ? 'Consultando OneDrive SITTI…'
    : estadoArchivos !== 'ready' ? ''
      : p === 0 ? `No hay pendientes. ${consolidados} ${t === 1 ? 'procesado' : 'procesados'}.`
        : `${p} ${p === 1 ? 'pendiente' : 'pendientes'} de ${consolidados}`;
  const mostrarAvance = lote !== null && lote.estado !== 'sin_lote'
    && !(lote.estado !== 'en_curso' && lote.terminadoEn === descartado);

  return (
    <>
      <p className="m-0 text-sm text-[color:var(--color-text-secondary)]">
        Consolidados de Medellín en OneDrive SITTI. Cada cuenta se asocia a su trámite por placa.
      </p>

      <DriveAutomatico puedeCambiar={puedeProcesar} />

      {puedeProcesar && errorLote && (
        <InlineAlert tono="warn" titulo="No pudimos consultar el avance. El proceso puede seguir en curso.">
          <div className="mt-2 flex flex-wrap gap-2">
            <GradientButton variant="secondary" size="sm" onClick={reconsultar}>Reintentar</GradientButton>
          </div>
        </InlineAlert>
      )}
      {puedeProcesar && !errorLote && mostrarAvance && (
        <DriveAvance
          lote={lote} deteniendo={deteniendo} onDetener={detener} onDescartar={descartarAviso}
          onContinuar={() => setConfirmar({ desde: ultimoDesde.current, foco: continuarRef })}
          onRenovar={() => setModalRenovar(renovarLoteRef)}
          renovarRef={renovarLoteRef} continuarRef={continuarRef}
        />
      )}

      {verRegistro && <RegistroDrive registro={registro} />}

      {error && (archivos ?? []).length > 0 && (
        <InlineAlert
          tono="danger"
          titulo={avisoSesion?.titulo}
          accion={mostrarCtaRenovar ? (
            <GradientButton
              ref={renovarBtnRef}
              type="button"
              size="sm"
              onClick={() => setModalRenovar(renovarBtnRef)}
            >
              Renovar acceso
            </GradientButton>
          ) : undefined}
        >
          {avisoSesion ? (
            <>
              <p className="m-0 mt-1">{avisoSesion.detalle}</p>
              <p className="m-0 mt-1 text-[color:var(--color-text-secondary)]">
                {avisoSesion.cuenta} Si no puedes renovar ahora, carga los
                recibos a mano desde «Cargar recibos» arriba.
              </p>
            </>
          ) : error}
        </InlineAlert>
      )}

      <FlitCard>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <p className="m-0 text-sm font-semibold">{resumen}</p>
          <div className="flex flex-wrap items-center gap-3">
            <GradientButton variant="ghost" size="sm" aria-expanded={verRegistro} onClick={() => setVerRegistro((v) => !v)}>
              {verRegistro ? 'Ocultar el registro' : 'Ver el registro'}
            </GradientButton>
            {puedeProcesar && (
              <GradientButton
                ref={procesarTodoRef} size="sm"
                disabled={estadoArchivos !== 'ready' || p === 0 || !lote || errorLote || loteEnCurso || procesando !== null}
                onClick={() => setConfirmar({ desde: '', foco: procesarTodoRef })}
              >
                Procesar todo
              </GradientButton>
            )}
          </div>
        </div>
        {estadoArchivos === 'error' && avisoSesion ? (
          <div className="kit-vacio" role="alert" data-kit="error" data-testid="ui-error">
            <span className="kit-disco h-[72px] w-[72px] !text-[color:var(--kit-naranja)]">
              <Icono nombre="nube-alerta" size={36} />
            </span>
            <p className="!text-[color:var(--color-text-primary)] font-semibold">
              {avisoSesion.titulo}
            </p>
            <p className="m-0 text-sm text-[color:var(--color-text-secondary)]">
              {avisoSesion.detalle}
            </p>
            <p className="m-0 max-w-md text-sm text-[color:var(--color-text-tertiary)]">
              {avisoSesion.cuenta} Si no puedes renovar ahora, carga los
              recibos a mano desde «Cargar recibos» arriba.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {mostrarCtaRenovar ? (
                <GradientButton
                  ref={renovarBtnRef}
                  type="button"
                  size="sm"
                  onClick={() => setModalRenovar(renovarBtnRef)}
                >
                  Renovar acceso
                </GradientButton>
              ) : null}
              <GradientButton type="button" variant="secondary" size="sm" onClick={reintentarListado}>
                <Icono nombre="reintento" size={16} />
                Reintentar
              </GradientButton>
            </div>
          </div>
        ) : (
          <EstadoVista
            status={estadoArchivos}
            cargando="Consultando OneDrive SITTI…"
            errorMessage={error ?? undefined}
            onRetry={reintentarListado}
            emptyMessage="No hay PDF en las carpetas mensuales de OneDrive SITTI."
          >
            <DataTable ariaLabel="Consolidados OneDrive SITTI" columnas={colsArchivos} filas={archivos ?? []} getKey={(a) => a.fileId} />
          </EstadoVista>
        )}
        {procesando && (
          <p className="mt-2 text-sm text-[color:var(--color-text-tertiary)]">
            Se lee cada página con OCR, así que un consolidado grande tarda. No cierres la pestaña.
          </p>
        )}
      </FlitCard>

      {confirmar && puedeProcesar && (
        <ModalProcesarTodo
          desdeInicial={confirmar.desde}
          restoreFocusRef={confirmar.foco}
          onClose={() => setConfirmar(null)}
          onIniciado={(nuevo, desde) => { ultimoDesde.current = desde; setConfirmar(null); fijarLote(nuevo); }}
          onYaEnCurso={() => { setConfirmar(null); reconsultar(); }}
        />
      )}
      {modalRenovar && puedeProcesar && (
        <ModalRenovarSesionSitti
          restoreFocusRef={modalRenovar}
          onClose={() => setModalRenovar(null)}
          onRenovado={() => { reintentarListado(); reconsultar(); }}
        />
      )}
    </>
  );
}
