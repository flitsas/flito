// Épica #14911 (ADR-0061) — `/flito/informes/:informeId`: previa del PDF, hallazgos editables y «Confirmar informe»
// (UX `docs/ux/epica-14911-informes.md` §5; maqueta aprobada `DetalleInforme.tsx`). En la URL solo el uuid opaco.
//
// N6: el PDF se pide con `api.ts` (exige el token) como `Blob` → `objectURL` para `VisorPdf` (pdf.js, no ejecuta el
// JavaScript del documento), «Abrir en otra pestaña» y «Descargar PDF». El `objectURL` se revoca al cambiar o salir.
// N5: el 409 (al confirmar o al guardar los hallazgos) trae el estado vigente y quién y cuándo lo tocó: el aviso lo
// dice sin otra lectura y ofrece recargar. Al guardar, el texto del usuario se conserva hasta que cargue la versión actual.
// (c) Envío (UX §17): tarjeta de estado + panel «Enviar al cliente». Tras el 202, sondeo de `GET /informes/:id` cada
// 5 s durante 2 min como mucho mientras el envío siga `pendiente` (N-c7); se para al desmontar y no recarga el PDF si
// la versión no cambió. Sin toast al encolar (el estado persistente va en la tarjeta); toast al llegar a «Enviado».
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  FUNCION_INFORMES_ENVIAR, FUNCION_INFORMES_GENERAR, FUNCION_INFORMES_PROGRAMACIONES_GESTIONAR, type InformeDetalle,
} from '@operaciones/shared-types';
import PageHeaderCard from '../../components/flit/PageHeaderCard';
import InlineAlert from '../../components/flit/InlineAlert';
import GradientButton, { claseBoton } from '../../components/flit/GradientButton';
import { ErrorVista, Vacio } from '../../components/flit/Cargador';
import { FlitCard } from '../../components/flit/flitPageKit';
import { Icono } from '../../components/flit/kit/Icono';
import VisorPdf from '../../components/flit/VisorPdf';
import { toastError, toastOk } from '../../components/flit/ToastFlito';
import { Esqueleto, Tarjeta } from '../../components/torre-cliente/piezas';
import { useAuth } from '../../lib/auth';
import {
  type ConflictoInforme, confirmarInforme, conflictoInforme, editarHallazgosInforme, errorInformes, obtenerInforme, pdfInforme,
} from '../../lib/informes';
import HallazgosInforme, { type FalloHallazgos } from './HallazgosInforme';
import EnviarInforme from './EnviarInforme';
import TarjetaEstado, { envioEnCurso } from './EstadoInforme';
import { ENVOLTURA, RUTA_INFORMES, fechaHora, nDestinatarios, periodoInforme } from './piezasInformes';

const MIGA = [{ etiqueta: 'Informes', to: RUTA_INFORMES }];
const SONDEO_MS = 5000;
const SONDEO_MAX_MS = 120_000;
const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Estado = { tipo: 'cargando' } | { tipo: 'no_encontrado' } | { tipo: 'error' } | { tipo: 'ok'; inf: InformeDetalle };
type Pdf = { tipo: 'cargando' } | { tipo: 'error' } | { tipo: 'sin_pdf' } | { tipo: 'ok'; url: string; version: number };

/** Nombre de archivo sin caracteres de ruta ni de control (UX §5.3). */
const nombrePdf = (inf: InformeDetalle) =>
  `Informe ${inf.compania.nombre} ${periodoInforme(inf.periodo)}.pdf`.replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ').replace(/\s+/g, ' ').trim();

export default function DetalleInforme() {
  const { informeId } = useParams();
  const navegar = useNavigate();
  const idValido = informeId && RE_UUID.test(informeId) ? informeId : null;
  const [estado, setEstado] = useState<Estado>(idValido ? { tipo: 'cargando' } : { tipo: 'no_encontrado' });

  const cargar = useCallback(() => {
    if (!idValido) { setEstado({ tipo: 'no_encontrado' }); return; }
    setEstado({ tipo: 'cargando' });
    obtenerInforme(idValido)
      .then((inf) => setEstado({ tipo: 'ok', inf }))
      .catch((e: unknown) => setEstado(errorInformes(e).tipo === 'no_encontrado' ? { tipo: 'no_encontrado' } : { tipo: 'error' }));
  }, [idValido]);
  useEffect(() => { cargar(); }, [cargar]);

  if (estado.tipo === 'cargando') {
    return (
      <div className={ENVOLTURA}>
        <PageHeaderCard title="Informe" icono="reportes" miga={MIGA} />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <Esqueleto alto={560} etiqueta="Cargando la previa del PDF" />
          <Esqueleto alto={320} etiqueta="Cargando los hallazgos" />
        </div>
      </div>
    );
  }
  if (estado.tipo === 'error') {
    return (
      <div className={ENVOLTURA}>
        <PageHeaderCard title="Informe" icono="reportes" miga={MIGA} />
        <FlitCard className="m-0!"><ErrorVista texto="No pudimos cargar este informe. Intente de nuevo." onReintentar={cargar} /></FlitCard>
      </div>
    );
  }
  if (estado.tipo === 'no_encontrado') {
    return (
      <div className={ENVOLTURA}>
        <PageHeaderCard title="Informe" icono="reportes" miga={MIGA} />
        <FlitCard className="m-0!">
          <Vacio icono="documento" texto="No encontramos este informe." detalle="Puede que el enlace esté incompleto. Búsquelo en la lista de informes."
            accion={<button type="button" className={claseBoton('secondary', 'sm')} onClick={() => navegar(RUTA_INFORMES)}>Ir a Informes</button>} />
        </FlitCard>
      </div>
    );
  }
  return <Detalle key={estado.inf.id} inicial={estado.inf} />;
}

/** Aviso del 409 al confirmar (N5): quién y cuándo, con el estado vigente. */
function copyConflictoEstado(c: ConflictoInforme): string {
  const cuando = fechaHora(c.actualizadoEn);
  if (c.estado === 'generado') {
    return c.actualizadoPor ? `${c.actualizadoPor.nombre} ya confirmó este informe el ${cuando}.` : `Este informe ya se confirmó el ${cuando}.`;
  }
  return c.actualizadoPor ? `${c.actualizadoPor.nombre} cambió este informe el ${cuando}.` : `Este informe cambió el ${cuando}.`;
}

function Detalle({ inicial }: { inicial: InformeDetalle }) {
  const { hasFuncion } = useAuth();
  const puedeGenerar = hasFuncion(FUNCION_INFORMES_GENERAR);
  const puedeEnviar = hasFuncion(FUNCION_INFORMES_ENVIAR);
  const puedeProgramar = hasFuncion(FUNCION_INFORMES_PROGRAMACIONES_GESTIONAR);
  const [inf, setInf] = useState<InformeDetalle>(inicial);
  const [texto, setTexto] = useState(inicial.hallazgos);
  const [guardando, setGuardando] = useState(false);
  const [falloHallazgos, setFalloHallazgos] = useState<FalloHallazgos>(null);
  const [confirmando, setConfirmando] = useState(false);
  const [yaConfirmado, setYaConfirmado] = useState<string | null>(null);
  const [conflicto, setConflicto] = useState<ConflictoInforme | null>(null);
  const [recargando, setRecargando] = useState(false);
  const idMotivo = useId();
  const sucio = texto !== inf.hallazgos;
  const per = periodoInforme(inf.periodo);

  // ── PDF como blob ──
  const [pdf, setPdf] = useState<Pdf>({ tipo: 'cargando' });
  const urlVigente = useRef<string | null>(null);
  const cargarPdf = useCallback((version: number, disponible: boolean) => {
    if (!disponible) { setPdf({ tipo: 'sin_pdf' }); return; }
    // Al actualizar tras guardar, la previa anterior se queda debajo del velo hasta que llega la nueva (UX §5.3).
    setPdf((p) => (p.tipo === 'ok' ? p : { tipo: 'cargando' }));
    pdfInforme(inicial.id)
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        if (urlVigente.current) URL.revokeObjectURL(urlVigente.current);
        urlVigente.current = url;
        setPdf({ tipo: 'ok', url, version });
      })
      .catch(() => setPdf({ tipo: 'error' }));
  }, [inicial.id]);
  useEffect(() => {
    cargarPdf(inicial.version, inicial.pdfDisponible);
    return () => { if (urlVigente.current) URL.revokeObjectURL(urlVigente.current); urlVigente.current = null; };
  }, [cargarPdf, inicial.version, inicial.pdfDisponible]);
  const actualizandoPdf = guardando || (pdf.tipo === 'ok' && pdf.version !== inf.version && inf.pdfDisponible);

  // Aviso nativo al salir con cambios sin guardar.
  useEffect(() => {
    if (!sucio) return;
    const avisar = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', avisar);
    return () => window.removeEventListener('beforeunload', avisar);
  }, [sucio]);

  const aplicar = (nuevo: InformeDetalle, conTexto: boolean) => {
    setInf(nuevo);
    if (conTexto) setTexto(nuevo.hallazgos);
    if (nuevo.version !== inf.version || (nuevo.pdfDisponible && pdf.tipo !== 'ok')) cargarPdf(nuevo.version, nuevo.pdfDisponible);
  };

  const guardar = async () => {
    setGuardando(true); setFalloHallazgos(null);
    try {
      const nuevo = await editarHallazgosInforme(inf.id, { version: inf.version, hallazgos: texto });
      aplicar(nuevo, true);
      toastOk(`Hallazgos guardados. El PDF ya está actualizado (versión ${nuevo.version}).`);
    } catch (e) {
      const esConflicto = errorInformes(e).tipo === 'version';
      setConflicto(esConflicto ? conflictoInforme(e) : null);
      setFalloHallazgos(esConflicto ? 'conflicto' : 'error');
    } finally {
      setGuardando(false);
    }
  };

  const cargarActual = async () => {
    try {
      const actual = await obtenerInforme(inf.id);
      aplicar(actual, true);
      setFalloHallazgos(null);
      setConflicto(null);
    } catch {
      toastError('No pudimos cargar la versión actual. Intente de nuevo.', () => void cargarActual());
    }
  };

  const confirmar = async () => {
    setConfirmando(true); setYaConfirmado(null);
    try {
      const nuevo = await confirmarInforme(inf.id);
      aplicar(nuevo, false);
      toastOk('Informe confirmado. Ya está listo para el cliente.');
    } catch (e) {
      const { tipo } = errorInformes(e);
      const c = conflictoInforme(e);
      if (c) {
        // N5: el 409 ya dice el estado vigente, quién y cuándo. Sin toast de error ni otra lectura: el chip pasa al
        // estado real (se va «Confirmar») y el aviso ofrece recargar para ver el resto (versión, PDF, confirmación).
        setInf((x) => ({ ...x, estado: c.estado }));
        setYaConfirmado(copyConflictoEstado(c));
      } else if (tipo === 'estado' || tipo === 'version') {
        // Sin el cuerpo N5: se refresca la tarjeta y se dice quién y cuándo, sin toast de error.
        try {
          const actual = await obtenerInforme(inf.id);
          aplicar(actual, false);
          setYaConfirmado(actual.confirmadoPor && actual.confirmadoEn
            ? `${actual.confirmadoPor.nombre} ya confirmó este informe el ${fechaHora(actual.confirmadoEn)}.`
            : 'Otra persona ya confirmó este informe.');
        } catch {
          setYaConfirmado('Otra persona ya cambió el estado de este informe. Recargue la página para verlo.');
        }
      } else {
        toastError('No pudimos confirmar el informe. Intente de nuevo.', () => void confirmar());
      }
    } finally {
      setConfirmando(false);
    }
  };

  const recargar = async () => {
    setRecargando(true);
    try {
      const actual = await obtenerInforme(inf.id);
      aplicar(actual, true);
      setYaConfirmado(null);
    } catch {
      toastError('No pudimos recargar el informe. Intente de nuevo.', () => void recargar());
    } finally {
      setRecargando(false);
    }
  };

  // ── (c) Envío: panel, sondeo y desenlace ──
  const [panelEnvio, setPanelEnvio] = useState(false);
  const [tardando, setTardando] = useState(false);
  const [actualizando, setActualizando] = useState(false);
  const tarjetaEstado = useRef<HTMLElement>(null);
  const disparadorEnvio = useRef<HTMLButtonElement>(null);
  const enCurso = envioEnCurso(inf);
  const [inicioSondeo, setInicioSondeo] = useState<number | null>(() => (envioEnCurso(inicial) ? Date.now() : null));
  const infRef = useRef(inf);
  infRef.current = inf;
  const sucioRef = useRef(sucio);
  sucioRef.current = sucio;

  /** Aplica una lectura nueva y avisa si el envío terminó bien (toast) — el error lo cuenta la tarjeta. */
  const alLeer = useCallback((nuevo: InformeDetalle) => {
    const antes = infRef.current;
    if (envioEnCurso(antes) && nuevo.envio?.estado === 'enviado') {
      toastOk(`Informe enviado a ${nDestinatarios(nuevo.envio.destinatarios)}.`);
    }
    if (!envioEnCurso(nuevo)) { setInicioSondeo(null); setTardando(false); }
    aplicarRef.current(nuevo, !sucioRef.current);
  }, []);
  const aplicarRef = useRef(aplicar);
  aplicarRef.current = aplicar;

  useEffect(() => {
    if (inicioSondeo === null || !enCurso) return;
    let vivo = true;
    const t = setInterval(() => {
      if (Date.now() - inicioSondeo > SONDEO_MAX_MS) { clearInterval(t); setTardando(true); return; }
      obtenerInforme(inf.id).then((n) => { if (vivo) alLeer(n); }).catch(() => undefined);
    }, SONDEO_MS);
    return () => { vivo = false; clearInterval(t); };
  }, [inicioSondeo, enCurso, inf.id, alLeer]);

  const alEncolar = (envio: NonNullable<InformeDetalle['envio']>) => {
    setPanelEnvio(false);
    setInf((x) => ({ ...x, envio }));
    setTardando(false);
    setInicioSondeo(Date.now());
    requestAnimationFrame(() => tarjetaEstado.current?.focus());
  };

  const actualizarEnvio = async () => {
    setActualizando(true);
    try {
      alLeer(await obtenerInforme(inf.id));
    } catch {
      toastError('No pudimos actualizar el informe. Intente de nuevo.', () => void actualizarEnvio());
    } finally {
      setActualizando(false);
    }
  };

  const descargar = async () => {
    try {
      let url = pdf.tipo === 'ok' ? pdf.url : null;
      if (!url) {
        const blob = await pdfInforme(inf.id);
        url = URL.createObjectURL(blob);
        if (urlVigente.current) URL.revokeObjectURL(urlVigente.current);
        urlVigente.current = url;
        setPdf({ tipo: 'ok', url, version: inf.version });
      }
      const a = document.createElement('a');
      a.href = url;
      a.download = nombrePdf(inf);
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch {
      toastError('No pudimos descargar el PDF. Intente de nuevo.', () => void descargar());
    }
  };

  return (
    <div className={ENVOLTURA}>
      <PageHeaderCard title={inf.compania.nombre} icono="reportes" miga={MIGA}
        subtitle={`${inf.modelo.nombre} · ${per}`}
        actions={inf.pdfDisponible ? (
          <button type="button" className={claseBoton('secondary')} onClick={() => void descargar()}>
            <Icono nombre="nube-bajar" size={18} /> Descargar PDF
          </button>
        ) : undefined} />

      {/* Revisión y envío: estado + la única primaria de la página (si aplica). */}
      <TarjetaEstado ref={tarjetaEstado} inf={inf} tardando={tardando} puedeEnviar={puedeEnviar} puedeProgramar={puedeProgramar}
        disparadorEnvio={disparadorEnvio} onEnviar={() => setPanelEnvio(true)} onActualizar={() => void actualizarEnvio()} actualizando={actualizando}
        avisos={yaConfirmado && (
          // Acción debajo del texto: con `accion` el aviso del kit no envuelve y en 375 px apretaba el texto.
          <InlineAlert tono="info">
            <p className="m-0">{yaConfirmado}</p>
            <GradientButton variant="secondary" size="sm" className="mt-2" ocupado={recargando} onClick={() => void recargar()}>
              {recargando ? 'Recargando…' : 'Recargar el informe'}
            </GradientButton>
          </InlineAlert>
        )}
        confirmar={inf.estado === 'por_revisar' && puedeGenerar && (
          <div className="flex flex-col items-stretch gap-1 sm:items-start lg:items-end">
            <GradientButton ocupado={confirmando} disabled={sucio || guardando} aria-describedby={sucio ? idMotivo : undefined}
              onClick={() => void confirmar()}>
              {confirmando ? 'Confirmando…' : 'Confirmar informe'}
            </GradientButton>
            {sucio && <span id={idMotivo} className="text-xs text-[color:var(--color-text-secondary)]">Guarde o descarte los cambios de los hallazgos antes de confirmar.</span>}
          </div>
        )} />

      {/* < lg: hallazgos antes que la previa (en móvil se lee antes lo que se edita, UX §10). */}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Tarjeta titulo="Previa del PDF" frase={`Versión ${inf.version} · así lo recibirá el cliente`} className="order-2 lg:order-1"
          extremo={pdf.tipo === 'ok' ? (
            <a href={pdf.url} target="_blank" rel="noopener noreferrer" className={claseBoton('ghost', 'sm')}>
              <Icono nombre="externo" size={16} /> Abrir en otra pestaña
            </a>
          ) : undefined}>
          {pdf.tipo === 'cargando' && <Esqueleto alto={560} etiqueta="Cargando la previa del PDF" />}
          {pdf.tipo === 'error' && (
            <InlineAlert tono="danger" accion={
              <button type="button" className={claseBoton('secondary', 'sm')} onClick={() => cargarPdf(inf.version, inf.pdfDisponible)}>Reintentar</button>
            }>
              No pudimos cargar el PDF. Intente de nuevo.
            </InlineAlert>
          )}
          {pdf.tipo === 'sin_pdf' && (
            <InlineAlert tono="warn">Este informe todavía no tiene un PDF disponible. Recargue la página en unos minutos.</InlineAlert>
          )}
          {pdf.tipo === 'ok' && (
            <div className="relative">
              <div className="max-h-[78vh] min-h-[420px] overflow-y-auto rounded-[9px] bg-[var(--color-surface-sunken)] p-3 sm:p-5"
                tabIndex={0} role="region" aria-label="Previa del PDF" aria-busy={actualizandoPdf || undefined}>
                <VisorPdf url={pdf.url} nombre={nombrePdf(inf)} />
              </div>
              {actualizandoPdf && (
                <div className="absolute inset-0 grid place-items-center rounded-[9px] bg-[color-mix(in_srgb,var(--color-surface-elevated)_70%,transparent)]">
                  <span className="rounded-full border border-[color:var(--color-border)] bg-[var(--color-surface-elevated)] px-4 py-2 text-sm font-medium" role="status">Actualizando el PDF…</span>
                </div>
              )}
            </div>
          )}
        </Tarjeta>

        <HallazgosInforme inf={inf} texto={texto} setTexto={setTexto} puedeEditar={puedeGenerar} guardando={guardando} enviando={enCurso}
          fallo={falloHallazgos} conflicto={conflicto} onGuardar={() => void guardar()} onCargarActual={() => void cargarActual()}
          onDescartar={() => { setTexto(inf.hallazgos); setFalloHallazgos(null); setConflicto(null); }}
          className="order-1 lg:sticky lg:top-4 lg:order-2" />
      </div>

      {panelEnvio && (
        <EnviarInforme inf={inf} restoreFocus={disparadorEnvio} onEncolado={alEncolar}
          onCerrar={(refrescar) => { setPanelEnvio(false); if (refrescar) void actualizarEnvio(); }} />
      )}
    </div>
  );
}
