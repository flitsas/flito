// FLITO — Finanzas · Comprobantes desde Outlook (Épica #15147, ADR-0066, PR 3/3). Diseño aprobado:
// docs/ux/epica-15147-comprobantes-outlook.md. No es una bandeja: es la configuración de UN buzón con estado
// (desconectada / activa / pausada). La primaria cambia con el estado y nunca hay dos a la vez:
// Conectar Outlook · Editar configuración (Guardar al editar) · Reconectar Outlook (en el aviso) · Reintentar.
//
// El acceso a datos es solo `outlookApi`. Guardas por `hasFuncion`, nunca por rol. El buzón y los remitentes son
// cuasi-PII: solo se pintan en pantalla (ni toasts, ni consola, ni URL). Tras el callback de Entra el API redirige
// aquí con `?conectado=1` o `?error=<código>`: se lee una vez y se LIMPIA la query (replace).

import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ERRORES_CALLBACK_OUTLOOK, FUNCION_OUTLOOK_CONECTAR, FUNCION_OUTLOOK_CONFIGURAR, FUNCION_OUTLOOK_DESCONECTAR, FUNCION_OUTLOOK_EDITAR_AJENA,
  FUNCION_OUTLOOK_EDITAR_PROPIA, FUNCION_OUTLOOK_VER, HISTORICO_OUTLOOK_DIAS, INTERVALO_OUTLOOK_DEFECTO, INTERVALO_OUTLOOK_MAX,
  INTERVALO_OUTLOOK_MIN, type ConexionOutlookDto, type ConfigGlobalOutlookDto, type ErrorCallbackOutlook, type EstadoEntornoOutlook,
} from '@operaciones/shared-types';
import { ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { hasPage } from '../lib/permissions';
import { outlookApi } from '../lib/outlookApi';
import {
  COPY_ERROR_CALLBACK, COPY_ERROR_CALLBACK_GENERICO, ETIQUETA_ESTADO, TONO_ESTADO, errorDeIntervalo, esNoDisponible, hace, indicesInvalidos,
} from '../lib/outlook';
import PageHeaderCard from '../components/flit/PageHeaderCard';
import PageContentSkeleton from '../components/flit/PageContentSkeleton';
import StatusChip from '../components/flit/StatusChip';
import InlineAlert from '../components/flit/InlineAlert';
import GradientButton, { claseBoton } from '../components/flit/GradientButton';
import { Fichas } from '../components/flit/Bloques';
import { toastError, toastOk } from '../components/flit/ToastFlito';
import { FlitCard, FlitEmpty, flitInp } from '../components/flit/flitPageKit';
import AvisoOutlook from '../components/flito/outlook/AvisoOutlook';
import ConfigGlobalOutlook from '../components/flito/outlook/ConfigGlobalOutlook';
import HistorialOutlook from '../components/flito/outlook/HistorialOutlook';
import ModalDesconectarOutlook from '../components/flito/outlook/ModalDesconectarOutlook';
import OtrasConexiones from '../components/flito/outlook/OtrasConexiones';
import RemitentesEditor from '../components/flito/outlook/RemitentesEditor';

const COPY_ERROR_CARGA = 'No se pudo cargar el estado de Outlook.';
const COPY_SIN_FUNCION = 'Tu usuario no tiene la función “Ver el estado de la conexión”. Pídesela a un administrador.';
const COPY_NO_DISPONIBLE = 'Outlook no está disponible en este ambiente.';

type Carga =
  | { fase: 'cargando' }
  | { fase: 'error' }
  | { fase: 'lista'; conexion: ConexionOutlookDto | null; remitentes: string[] };

type AvisoRetorno = { tipo: 'error'; codigo: ErrorCallbackOutlook | null } | null;

/** Aviso de página (estado persistente, no toast) cuando «Conectar» no se puede usar. Sin nombrar variables de entorno. */
function copyEntorno(e: EstadoEntornoOutlook, puedeConfigurar: boolean): { titulo: string; detalle?: string } {
  if (!e.entornoCompleto) {
    return puedeConfigurar
      ? { titulo: 'Este ambiente no tiene completa la configuración del servidor; no se podrá conectar hasta que se complete.' }
      : { titulo: 'Este ambiente aún no tiene completa la configuración de Outlook. Comunícate con el administrador.' };
  }
  return { titulo: 'Falta configurar la aplicación de Outlook (ID de aplicación y tenant).',
    detalle: puedeConfigurar ? 'Captúralos en «Configuración global de la ingesta», más abajo en esta página.' : 'Comunícate con el administrador.' };
}

const esErrorCallback = (v: string | null): v is ErrorCallbackOutlook => !!v && (ERRORES_CALLBACK_OUTLOOK as readonly string[]).includes(v);
const mismaLista = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

export default function FlitoComprobantesOutlook() {
  const { user, hasFuncion, funciones } = useAuth();
  const puedeVer = hasFuncion(FUNCION_OUTLOOK_VER);
  const puedeConectar = hasFuncion(FUNCION_OUTLOOK_CONECTAR);
  const puedeDesconectar = hasFuncion(FUNCION_OUTLOOK_DESCONECTAR);
  const puedeEditar = hasFuncion(FUNCION_OUTLOOK_EDITAR_PROPIA);
  const puedeAjena = hasFuncion(FUNCION_OUTLOOK_EDITAR_AJENA);
  const puedeConfigurar = hasFuncion(FUNCION_OUTLOOK_CONFIGURAR);
  const puedeVerCola = hasPage(user, 'flito_comprobantes');

  const [searchParams, setSearchParams] = useSearchParams();
  const [aviso, setAviso] = useState<AvisoRetorno>(null);
  const retornoLeido = useRef(false);

  const [carga, setCarga] = useState<Carga>({ fase: 'cargando' });
  const [nonce, setNonce] = useState(0);
  const [noDisponible, setNoDisponible] = useState(false);
  const [entorno, setEntorno] = useState<EstadoEntornoOutlook | null>(null);
  const [redirigiendo, setRedirigiendo] = useState(false);
  const [modalDesconectar, setModalDesconectar] = useState(false);
  const botonDesconectar = useRef<HTMLButtonElement>(null);
  const tituloRef = useRef<HTMLHeadingElement>(null);

  // Edición (modo lectura → «Editar configuración» → Guardar).
  const [editando, setEditando] = useState(false);
  const [intervaloTxt, setIntervaloTxt] = useState(String(INTERVALO_OUTLOOK_DEFECTO));
  const [errIntervalo, setErrIntervalo] = useState<string | null>(null);
  const [patrones, setPatrones] = useState<string[]>([]);
  const [invalidos, setInvalidos] = useState<number[]>([]);
  const [guardando, setGuardando] = useState(false);
  const [anuncio, setAnuncio] = useState('');
  const intervaloRef = useRef<HTMLInputElement>(null);

  // Retorno del callback de Entra: una sola vez, y la query se limpia (no queda en el historial).
  useEffect(() => {
    if (retornoLeido.current) return;
    const conectado = searchParams.get('conectado');
    const error = searchParams.get('error');
    if (conectado === null && error === null) return;
    retornoLeido.current = true;
    if (conectado === '1') toastOk('Outlook conectado. Configura remitentes y frecuencia.', { id: 'outlook-conectado' });
    else if (error !== null) {
      const codigo = esErrorCallback(error) ? error : null;
      setAviso({ tipo: 'error', codigo });
      if (codigo === 'no_configurado') setNoDisponible(true);
    }
    setSearchParams(new URLSearchParams(), { replace: true });
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    if (funciones === null) return undefined; // `/mios` aún no llegó: fail-closed.
    if (!puedeVer) { setCarga({ fase: 'error' }); return undefined; }
    let vivo = true;
    setCarga({ fase: 'cargando' });
    (async () => {
      const { conexion, entorno: estadoEntorno } = await outlookApi.conexion();
      if (vivo) setEntorno(estadoEntorno ?? null);
      const activa = conexion && conexion.estado !== 'desconectada';
      const remitentes = activa ? (await outlookApi.remitentes()).remitentes.map((r) => r.patron) : [];
      if (vivo) setCarga({ fase: 'lista', conexion, remitentes });
    })().catch(() => { if (vivo) setCarga({ fase: 'error' }); });
    return () => { vivo = false; };
  }, [funciones, puedeVer, nonce]);

  const reintentar = useCallback(() => setNonce((n) => n + 1), []);

  const iniciarOauth = async () => {
    setRedirigiendo(true);
    try {
      const { url } = await outlookApi.iniciarOauth();
      // Solo se navega a una URL https (la de Entra); cualquier otra cosa no es la autorización esperada.
      if (new URL(url).protocol !== 'https:') throw new Error('url');
      window.location.assign(url);
    } catch (e) {
      setRedirigiendo(false);
      if (esNoDisponible(e)) { setNoDisponible(true); return; }
      toastError('No pudimos llevarte a Microsoft. Inténtalo de nuevo.', () => void iniciarOauth());
    }
  };

  const empezarEdicion = (c: ConexionOutlookDto, remitentes: string[]) => {
    setIntervaloTxt(String(c.intervaloMinutos)); setErrIntervalo(null); setPatrones(remitentes); setInvalidos([]); setEditando(true);
  };
  const cancelarEdicion = () => { setEditando(false); setErrIntervalo(null); setInvalidos([]); };

  const guardar = async (c: ConexionOutlookDto, remitentes: string[]) => {
    const errI = errorDeIntervalo(intervaloTxt);
    if (errI) { setErrIntervalo(errI); intervaloRef.current?.focus(); return; }
    const intervalo = Number(intervaloTxt);
    const cambioIntervalo = intervalo !== c.intervaloMinutos;
    const cambioRemitentes = !mismaLista(patrones, remitentes);
    if (!cambioIntervalo && !cambioRemitentes) { cancelarEdicion(); return; }
    setGuardando(true); setInvalidos([]);
    let conexion = c; let lista = remitentes;
    try {
      if (cambioIntervalo) conexion = await outlookApi.editarConexion({ intervaloMinutos: intervalo });
      if (cambioRemitentes) lista = (await outlookApi.guardarRemitentes(patrones)).remitentes.map((r) => r.patron);
      setCarga({ fase: 'lista', conexion, remitentes: lista });
      setEditando(false);
      toastOk('Configuración guardada.');
      setAnuncio('Configuración guardada.');
    } catch (e) {
      // Lo que sí quedó guardado antes del fallo se refleja para que «dirty» sea honesto.
      setCarga({ fase: 'lista', conexion, remitentes: lista });
      const malos = indicesInvalidos(e);
      if (malos) setInvalidos(malos);
      else if (e instanceof ApiError && e.status === 400 && cambioIntervalo && conexion === c) setErrIntervalo(`Indica entre ${INTERVALO_OUTLOOK_MIN} y ${INTERVALO_OUTLOOK_MAX} minutos.`);
      else toastError('No se pudo guardar. Revisa los remitentes e inténtalo de nuevo.', () => void guardar(conexion, lista));
    } finally { setGuardando(false); }
  };

  const desconectado = (carga.fase === 'lista') && (!carga.conexion || carga.conexion.estado === 'desconectada');
  const avisoError = aviso?.tipo === 'error' ? (aviso.codigo ? COPY_ERROR_CALLBACK[aviso.codigo] : COPY_ERROR_CALLBACK_GENERICO) : null;
  // Sin `entorno` (respuesta antigua) no se bloquea: el 503 del servidor sigue siendo la red de seguridad.
  const conectable = entorno ? entorno.conectable : true;
  const avisoEntorno = entorno && !entorno.conectable && !noDisponible ? copyEntorno(entorno, puedeConfigurar) : null;
  const alActualizarConfig = (cfg: ConfigGlobalOutlookDto) => {
    const configurado = !!cfg.clientId && !!cfg.tenantId;
    setEntorno({ configurado, entornoCompleto: cfg.entornoCompleto, ingestaActiva: cfg.ingestaActiva, conectable: configurado && cfg.entornoCompleto });
  };
  const botonConectar = (etiqueta: string, variant: 'primary' | 'secondary' = 'primary') => (puedeConectar && !noDisponible ? (
    <GradientButton variant={variant} ocupado={redirigiendo} disabled={!conectable} onClick={() => void iniciarOauth()}>
      {redirigiendo ? 'Redirigiendo a Microsoft…' : etiqueta}
    </GradientButton>
  ) : null);

  const conectar = botonConectar('Conectar Outlook');

  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-5 lg:gap-6">
      <PageHeaderCard
        title="Comprobantes desde Outlook"
        icono="flito-comprobantes"
        miga={[{ etiqueta: 'Finanzas' }, { etiqueta: 'Comprobantes', to: '/flito/comprobantes' }]}
        subtitle="Conecta tu buzón para que los PDF que te llegan entren solos a la cola; puedes limitarlos a ciertos remitentes. No movemos correos en Outlook."
        titleRef={tituloRef}
        actions={puedeVerCola && <Link to="/flito/comprobantes" className={claseBoton('ghost')}>Ver cola de comprobantes</Link>}
      />
      <p role="status" aria-live="polite" className="sr-only">{anuncio}</p>

      <div className="space-y-2 empty:hidden">
        {noDisponible && <AvisoOutlook tono="warn" titulo={COPY_NO_DISPONIBLE}><p className="m-0">Avisa a quien administra FLITO.</p></AvisoOutlook>}
        {carga.fase === 'lista' && avisoEntorno && (
          <AvisoOutlook tono="warn" titulo={avisoEntorno.titulo}>{avisoEntorno.detalle && <p className="m-0">{avisoEntorno.detalle}</p>}</AvisoOutlook>
        )}
        {avisoError && !(aviso?.tipo === 'error' && aviso.codigo === 'no_configurado') && (
          <AvisoOutlook tono="danger" titulo={avisoError.titulo}
            accion={avisoError.reintentar ? botonConectar('Conectar Outlook', 'secondary') : undefined}>
            <p className="m-0">{avisoError.cuerpo}</p>
          </AvisoOutlook>
        )}
        {carga.fase === 'lista' && carga.conexion?.estado === 'pausada_auth' && (
          <AvisoOutlook tono="warn" titulo="Outlook dejó de autorizar a FLITO."
            accion={botonConectar('Reconectar Outlook')}>
            <p className="m-0">Vuelve a conectar para retomar la lectura. Mientras tanto no entran PDF nuevos por correo.</p>
          </AvisoOutlook>
        )}
      </div>

      {carga.fase === 'cargando' && <div aria-busy="true"><PageContentSkeleton /></div>}

      {carga.fase === 'error' && (
        <InlineAlert tono="danger" titulo={puedeVer ? COPY_ERROR_CARGA : COPY_SIN_FUNCION}
          accion={puedeVer ? <GradientButton variant="secondary" size="sm" onClick={reintentar}>Reintentar</GradientButton> : undefined}>
          {puedeVer && <p className="m-0">Comprueba la conexión e inténtalo de nuevo.</p>}
        </InlineAlert>
      )}

      {carga.fase === 'lista' && desconectado && (
        <section aria-labelledby="titulo-conexion">
          <h2 id="titulo-conexion" className="sr-only">Conexión</h2>
          <FlitEmpty>
            <div className="mb-2 flex justify-center"><StatusChip tone={TONO_ESTADO.desconectada}>{ETIQUETA_ESTADO.desconectada}</StatusChip></div>
            <p className="font-semibold" style={{ color: 'var(--color-text-primary)' }}>Aún no hay un buzón conectado.</p>
            <p className="mt-1">Conecta tu Outlook para que FLITO lea los PDF de los remitentes que autorices. Solo lectura: no movemos ni borramos correos.</p>
            {conectar && <div className="mt-4 flex justify-center">{conectar}</div>}
          </FlitEmpty>
        </section>
      )}

      {carga.fase === 'lista' && !desconectado && carga.conexion && (
        <TarjetaConexion
          c={carga.conexion} remitentes={carga.remitentes}
          puedeEditar={puedeEditar} puedeDesconectar={puedeDesconectar}
          editando={editando} guardando={guardando}
          intervaloTxt={intervaloTxt} errIntervalo={errIntervalo} intervaloRef={intervaloRef}
          onIntervalo={(v) => { setIntervaloTxt(v); if (errIntervalo) setErrIntervalo(null); }}
          patrones={patrones} invalidos={invalidos}
          onPatrones={(p) => { setPatrones(p); setInvalidos([]); }}
          botonDesconectar={botonDesconectar}
          onEditar={() => empezarEdicion(carga.conexion!, carga.remitentes)}
          onCancelar={cancelarEdicion}
          onGuardar={() => void guardar(carga.conexion!, carga.remitentes)}
          onDesconectar={() => setModalDesconectar(true)}
          pausada={carga.conexion.estado === 'pausada_auth'}
        />
      )}

      {carga.fase === 'lista' && puedeVer && <HistorialOutlook />}

      {carga.fase === 'lista' && puedeAjena && <OtrasConexiones />}

      {puedeConfigurar && <ConfigGlobalOutlook onActualizada={alActualizarConfig} />}

      {modalDesconectar && carga.fase === 'lista' && carga.conexion && (
        <ModalDesconectarOutlook mailbox={carga.conexion.mailbox} restoreFocusRef={botonDesconectar}
          onClose={() => setModalDesconectar(false)}
          onDesconectado={() => { setModalDesconectar(false); setEditando(false); toastOk('Outlook desconectado. Ya no leemos tu bandeja.'); setAnuncio('Outlook desconectado.'); setNonce((n) => n + 1); tituloRef.current?.focus(); }} />
      )}
    </div>
  );
}

function TarjetaConexion({
  c, remitentes, puedeEditar, puedeDesconectar, editando, guardando, intervaloTxt, errIntervalo, intervaloRef, onIntervalo,
  patrones, invalidos, onPatrones, botonDesconectar, onEditar, onCancelar, onGuardar, onDesconectar, pausada,
}: {
  c: ConexionOutlookDto; remitentes: string[]; puedeEditar: boolean; puedeDesconectar: boolean; editando: boolean; guardando: boolean;
  intervaloTxt: string; errIntervalo: string | null; intervaloRef: React.RefObject<HTMLInputElement>; onIntervalo: (v: string) => void;
  patrones: string[]; invalidos: number[]; onPatrones: (p: string[]) => void; botonDesconectar: React.RefObject<HTMLButtonElement>;
  onEditar: () => void; onCancelar: () => void; onGuardar: () => void; onDesconectar: () => void; pausada: boolean;
}) {
  const secundario = { color: 'var(--color-text-secondary)' } as const;
  const ultima = hace(c.ultimaLecturaEn);
  return (
    <section aria-labelledby="titulo-conexion">
      <h2 id="titulo-conexion" className="sr-only">Conexión</h2>
      <FlitCard className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <StatusChip tone={TONO_ESTADO[c.estado]}>{ETIQUETA_ESTADO[c.estado]}</StatusChip>
              {c.mailbox && <span className="min-w-0 break-all text-sm font-semibold" style={{ color: 'var(--color-text-primary)' }}>{c.mailbox}</span>}
            </div>
            <p className="m-0 text-sm" style={secundario}>
              {ultima ? `Última consulta: ${ultima}. ` : 'Aún no hay consultas. '}
              Histórico al conectar: últimos {HISTORICO_OUTLOOK_DIAS} días; luego solo nuevos.
            </p>
          </div>
          {puedeDesconectar && (
            <GradientButton ref={botonDesconectar} variant="alerta" size="sm" className="max-sm:w-full" onClick={onDesconectar}>Desconectar</GradientButton>
          )}
        </div>

        <hr className="m-0 border-0 border-t" style={{ borderColor: 'var(--color-border)' }} />

        {editando ? (
          <div className="space-y-5">
            <div className="max-w-xs">
              <label htmlFor="intervalo" className="mb-1 block text-xs font-semibold" style={secundario}>Cada cuántos minutos consultar</label>
              <input ref={intervaloRef} id="intervalo" type="number" inputMode="numeric" min={INTERVALO_OUTLOOK_MIN} max={INTERVALO_OUTLOOK_MAX} step={1}
                className={flitInp} value={intervaloTxt} disabled={guardando} onChange={(e) => onIntervalo(e.target.value)}
                aria-invalid={errIntervalo ? true : undefined} aria-describedby={errIntervalo ? 'intervalo-error' : 'intervalo-ayuda'} />
              {errIntervalo
                ? <p id="intervalo-error" role="alert" className="m-0 mt-1 text-xs" style={{ color: 'var(--kit-rojo-texto)' }}>{errIntervalo}</p>
                : <p id="intervalo-ayuda" className="m-0 mt-1 text-xs" style={secundario}>Mínimo {INTERVALO_OUTLOOK_MIN} minutos. Por defecto {INTERVALO_OUTLOOK_DEFECTO}.</p>}
            </div>
            <div className="space-y-2">
              <p className="m-0 text-xs font-semibold" style={secundario}>Remitentes permitidos</p>
              {patrones.length === 0 && <InlineAlert tono="warn">Sin remitentes, FLITO toma los PDF de cualquier remitente. Agrega correos o dominios para limitarlo.</InlineAlert>}
              {invalidos.length > 0 && <InlineAlert tono="danger">Hay remitentes que no son válidos. Quita los marcados e inténtalo de nuevo.</InlineAlert>}
              <RemitentesEditor patrones={patrones} invalidos={invalidos} deshabilitado={guardando} onChange={onPatrones} />
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <GradientButton variant="secondary" disabled={guardando} onClick={onCancelar}>Cancelar cambios</GradientButton>
              <GradientButton ocupado={guardando} onClick={onGuardar}>Guardar</GradientButton>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <Fichas items={[
              { etiqueta: 'Cada cuántos minutos consultar', valor: `${c.intervaloMinutos} min` },
              { etiqueta: 'Remitentes permitidos', valor: remitentes.length === 0 ? 'Todos (sin filtro)' : (
                <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
                  {remitentes.map((p) => (
                    <li key={p} className="max-w-full break-all rounded-full border px-3 py-0.5 text-sm" style={{ borderColor: 'var(--color-border)', background: 'var(--color-surface-elevated)' }}>{p}</li>
                  ))}
                </ul>
              ) },
            ]} />
            {remitentes.length === 0 && <InlineAlert tono="warn">Sin remitentes, FLITO toma los PDF de cualquier remitente. Agrega correos o dominios para limitarlo.</InlineAlert>}
            {puedeEditar && (
              <div className="flex flex-wrap justify-end gap-2">
                <GradientButton variant={pausada ? 'secondary' : 'primary'} onClick={onEditar}>Editar configuración</GradientButton>
              </div>
            )}
          </div>
        )}
      </FlitCard>
    </section>
  );
}
