// Maqueta — `/flito/informes/:id`: previa del PDF + hallazgos editables + confirmar (Épica #14911, PR b) y, desde (c),
// enviar al cliente, envío en curso, error de envío y último envío (UX §17).
import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import StatusChip from '@/components/flit/StatusChip';
import EnviarInforme from './EnviarInforme';
import { useNavigate, useParams } from 'react-router-dom';
import PageHeaderCard from '@/components/flit/PageHeaderCard';
import InlineAlert from '@/components/flit/InlineAlert';
import GradientButton, { claseBoton } from '@/components/flit/GradientButton';
import { ErrorVista, Vacio } from '@/components/flit/Cargador';
import { FlitCard } from '@/components/flit/flitPageKit';
import { Icono } from '@/components/flit/kit/Icono';
import { toastOk } from '@/components/flit/ToastFlito';
import { Esqueleto, Tarjeta } from '@/components/torre-cliente/piezas';
import PdfPrevia, { paginasDe } from './PdfPrevia';
import { ChipEstado, ENVOLTURA, hora } from './piezas';
import { COPY_ERROR_ENVIO, FRECUENCIAS, PROGRAMACIONES, cliente, espera, fecha, informePorId, periodo, PUEDE, VISTA, type Informe } from './mocks';

/** Envío en curso: la última fila del outbox está `pendiente` (sondeo de `GET /informes/:id` cada 5 s, máx. 2 min). */
interface EnvioEnCurso { destinatarios: number; intentos: number; proximoIntento?: string; tardando?: boolean }

const MAX = 4000;
const TEXTO_OTRO = 'Texto que guardó Analista Demo mientras usted editaba.';

export default function DetalleInforme() {
  const { id } = useParams();
  const navegar = useNavigate();
  const encontrado = informePorId(id);

  if (VISTA === 'informe-cargando') {
    return (
      <div className={ENVOLTURA}>
        <PageHeaderCard title="Informe" icono="reportes" miga={[{ etiqueta: 'Informes', to: '/flito/informes' }]} />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <Esqueleto alto={560} etiqueta="Cargando la previa del PDF" />
          <Esqueleto alto={320} etiqueta="Cargando los hallazgos" />
        </div>
      </div>
    );
  }
  if (VISTA === 'informe-error') {
    return (
      <div className={ENVOLTURA}>
        <PageHeaderCard title="Informe" icono="reportes" miga={[{ etiqueta: 'Informes', to: '/flito/informes' }]} />
        <FlitCard className="m-0!"><ErrorVista texto="No pudimos cargar este informe. Intente de nuevo." onReintentar={() => undefined} /></FlitCard>
      </div>
    );
  }
  if (!encontrado || VISTA === 'informe-no-encontrado') {
    return (
      <div className={ENVOLTURA}>
        <PageHeaderCard title="Informe" icono="reportes" miga={[{ etiqueta: 'Informes', to: '/flito/informes' }]} />
        <FlitCard className="m-0!">
          <Vacio icono="documento" texto="No encontramos este informe." detalle="Puede que el enlace esté incompleto. Búsquelo en la lista de informes."
            accion={<button type="button" className={claseBoton('secondary', 'sm')} onClick={() => navegar('/flito/informes')}>Ir a Informes</button>} />
        </FlitCard>
      </div>
    );
  }
  return <Detalle key={encontrado.id} inicial={encontrado} />;
}

function Detalle({ inicial }: { inicial: Informe }) {
  const [inf, setInf] = useState<Informe>(inicial);
  const [texto, setTexto] = useState(VISTA === 'informe-conflicto' ? `${inicial.hallazgos}\n3. Programar una llamada mensual con el cliente.` : inicial.hallazgos);
  const [guardando, setGuardando] = useState(VISTA === 'informe-guardando');
  const [conflicto, setConflicto] = useState(VISTA === 'informe-conflicto');
  const [errorGuardar, setErrorGuardar] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const [panel, setPanel] = useState(VISTA.startsWith('enviar'));
  const [envio, setEnvio] = useState<EnvioEnCurso | null>(
    VISTA === 'informe-enviando' ? { destinatarios: 3, intentos: 0 }
      : VISTA === 'informe-reintentando' ? { destinatarios: 3, intentos: 2, proximoIntento: '10:50 a. m.' }
        : VISTA === 'informe-enviando-tarde' ? { destinatarios: 3, intentos: 1, tardando: true } : null);
  const disparadorEnvio = useRef<HTMLButtonElement>(null);
  const tarjetaEstado = useRef<HTMLElement>(null);
  const idTexto = useId();
  const idMotivo = useId();
  const c = cliente(inf.clienteId);
  const sucio = texto !== inf.hallazgos;
  const llevaHallazgos = inf.secciones.includes('hallazgos');
  const per = periodo(inf.desde, inf.hasta);

  const guardar = async () => {
    setGuardando(true); setErrorGuardar(false);
    await espera(1600);
    const v = inf.version + 1;
    // D-c4: editar un informe ya enviado (o con error de envío) lo devuelve a «Generado» con una versión nueva sin enviar.
    setInf({ ...inf, estado: inf.estado === 'por_revisar' ? 'por_revisar' : 'generado', errorEnvio: undefined, hallazgos: texto, version: v, hallazgosOrigen: 'editado', editadoPor: 'Operador Demo', editadoEn: new Date().toISOString() });
    setGuardando(false);
    toastOk(`Hallazgos guardados. El PDF ya está actualizado (versión ${v}).`);
  };
  const cargarActual = () => {
    setInf({ ...inf, hallazgos: TEXTO_OTRO, version: inf.version + 1, hallazgosOrigen: 'editado', editadoPor: 'Analista Demo' });
    setTexto(TEXTO_OTRO); setConflicto(false);
  };
  const confirmar = async () => {
    setConfirmando(true);
    await espera(700);
    setInf({ ...inf, estado: 'generado', confirmadoPor: 'Operador Demo', confirmadoEn: new Date().toISOString() });
    setConfirmando(false);
    toastOk('Informe confirmado. Ya está listo para el cliente.');
  };

  // Envío encolado (202): la tarjeta pasa a «Enviando…» y el sondeo trae el desenlace (la maqueta lo simula en 4 s).
  const alEnviar = (n: number) => {
    setPanel(false);
    setEnvio({ destinatarios: n, intentos: 0 });
    requestAnimationFrame(() => tarjetaEstado.current?.focus());
  };
  useEffect(() => {
    if (!envio || envio.intentos > 0 || VISTA === 'informe-enviando') return;
    const t = setTimeout(() => {
      setInf((x) => ({ ...x, estado: 'enviado', errorEnvio: undefined, ultimoEnvio: { version: x.version, destinatarios: envio.destinatarios, en: new Date().toISOString() } }));
      setEnvio(null);
      toastOk(envio.destinatarios === 1 ? 'Informe enviado a 1 destinatario.' : `Informe enviado a ${envio.destinatarios} destinatarios.`);
    }, 4000);
    return () => clearTimeout(t);
  }, [envio]);

  const prog = PROGRAMACIONES.find((p) => p.id === inf.programacionId);
  const frecuencia = prog ? FRECUENCIAS.find((f) => f.valor === prog.frecuencia)?.etiqueta.toLowerCase() : '';
  const ue = inf.ultimoEnvio;
  const desactualizado = !!ue && ue.version < inf.version && inf.estado === 'generado';
  const nDest = (n: number) => (n === 1 ? '1 destinatario' : `${n} destinatarios`);
  const errorPdf = inf.errorEnvio === 'PDF_NO_DISPONIBLE' || inf.errorEnvio === 'PDF_FORMATO_INVALIDO';

  let frase: React.ReactNode;
  if (envio?.tardando) frase = 'El envío está tardando más de lo normal. FLITO lo sigue intentando; actualice en unos minutos para ver cómo terminó.';
  else if (envio && envio.intentos > 0) frase = `El intento ${envio.intentos} no salió. FLITO lo intenta otra vez a las ${envio.proximoIntento} (intento ${envio.intentos + 1} de 5).`;
  else if (envio) frase = `Enviando a ${nDest(envio.destinatarios)}… Puede salir de esta página: el envío sigue.`;
  else if (inf.estado === 'por_revisar') {
    frase = inf.origen === 'programado'
      ? `Lo preparó la programación ${frecuencia} de este cliente. Revise la previa y los hallazgos y confírmelo; después, envíelo con «Enviar al cliente». Nada se envía solo.`
      : 'Revise la previa y los hallazgos. Al confirmarlo, queda listo para el cliente.';
  } else if (inf.estado === 'enviado' && ue) frase = `Enviado a ${nDest(ue.destinatarios)} el ${fecha(ue.en)}, ${hora(ue.en)}.`;
  else if (inf.estado === 'error_envio') {
    frase = `${COPY_ERROR_ENVIO[inf.errorEnvio ?? 'INTENTOS_AGOTADOS']} ${errorPdf ? 'Recargue la página e intente de nuevo; si sigue igual, avise a soporte.' : 'Revise los destinatarios e intente de nuevo.'}`;
  } else if (desactualizado) frase = `Cambió después del último envío: el cliente tiene la versión ${ue!.version}. Envíele la versión ${inf.version} si quiere que la vea.`;
  else frase = PUEDE.enviar ? 'Listo para el cliente. Revise la previa y envíelo.' : 'Listo para el cliente: descargue el PDF.';

  const accionEnvio = !envio && PUEDE.enviar && inf.estado !== 'por_revisar' ? (
    inf.estado === 'enviado'
      ? <button ref={disparadorEnvio} type="button" className={claseBoton('secondary')} onClick={() => setPanel(true)}><Icono nombre="correo" size={18} /> Reenviar</button>
      : <button ref={disparadorEnvio} type="button" className={claseBoton('primary')} onClick={() => setPanel(true)}>
          <Icono nombre={inf.estado === 'error_envio' ? 'reintento' : 'correo'} size={18} /> {inf.estado === 'error_envio' ? 'Reintentar envío' : 'Enviar al cliente'}
        </button>
  ) : null;

  const origen = inf.hallazgosOrigen === 'ia' ? 'Escritos por la IA. Revíselos antes de confirmar.'
    : inf.hallazgosOrigen === 'editado' ? `Editados por ${inf.editadoPor ?? 'Operador Demo'}${inf.editadoEn ? ` el ${fecha(inf.editadoEn)}, ${hora(inf.editadoEn)}` : ''}.`
      : 'La IA no los escribió.';

  return (
    <div className={ENVOLTURA}>
      <PageHeaderCard title={c.nombre} icono="reportes" miga={[{ etiqueta: 'Informes', to: '/flito/informes' }]}
        subtitle={`${inf.modeloNombre} · ${per}`}
        actions={
          <button type="button" className={claseBoton('secondary')} onClick={() => toastOk('Descargando el PDF…')}>
            <Icono nombre="nube-bajar" size={18} /> Descargar PDF
          </button>
        } />

      {/* Revisión: estado + la única primaria de la página (si aplica) */}
      <section ref={tarjetaEstado} tabIndex={-1} className="card m-0! flex flex-col gap-3 outline-none lg:flex-row lg:items-center lg:justify-between" aria-label="Estado del informe">
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            {envio ? <StatusChip tone="active" icono={<Icono nombre="girador" size={14} className="motion-safe:animate-spin" />}>Enviando</StatusChip> : <ChipEstado estado={inf.estado} />}
            <span className="min-w-0 text-sm font-medium" role={envio ? 'status' : undefined}>{frase}</span>
          </div>
          <p className="m-0 text-xs text-[color:var(--color-text-secondary)]">
            Generado el {fecha(inf.generadoEn)}, {hora(inf.generadoEn)}{' '}
            {inf.origen === 'programado'
              ? <>por la {PUEDE.programar ? <Link to="/flito/informes/programaciones" className="enlace-btn">programación {frecuencia}</Link> : `programación ${frecuencia}`}</>
              : `por ${inf.generadoPor}`}
            {' · '}versión {inf.version}
            {inf.confirmadoPor && inf.confirmadoEn && ` · confirmado por ${inf.confirmadoPor} el ${fecha(inf.confirmadoEn)}, ${hora(inf.confirmadoEn)}`}
            {ue && (desactualizado || inf.estado === 'error_envio') && ` · último envío: versión ${ue.version}, ${fecha(ue.en)}, ${hora(ue.en)}, a ${nDest(ue.destinatarios)}`}
          </p>
          {envio?.tardando && (
            <div><button type="button" className={claseBoton('secondary', 'sm')} onClick={() => setEnvio(null)}>Actualizar</button></div>
          )}
        </div>
        {accionEnvio && <div className="flex flex-col items-stretch gap-1 sm:items-start lg:items-end">{accionEnvio}</div>}
        {inf.estado === 'por_revisar' && PUEDE.generar && (
          <div className="flex flex-col items-start gap-1 lg:items-end">
            <GradientButton ocupado={confirmando} disabled={sucio || guardando} aria-describedby={sucio ? idMotivo : undefined} onClick={() => void confirmar()}>
              {confirmando ? 'Confirmando…' : 'Confirmar informe'}
            </GradientButton>
            {sucio && <span id={idMotivo} className="text-xs text-[color:var(--color-text-secondary)]">Guarde o descarte los cambios de los hallazgos antes de confirmar.</span>}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Tarjeta titulo="Previa del PDF" frase={`Versión ${inf.version} · ${paginasDe(inf, inf.hallazgos)} páginas · así lo recibirá el cliente`}
          extremo={<button type="button" className={claseBoton('ghost', 'sm')}><Icono nombre="externo" size={16} /> Abrir en otra pestaña</button>}>
          {VISTA === 'informe-pdf-error'
            ? <InlineAlert tono="danger" accion={<button type="button" className={claseBoton('secondary', 'sm')}>Reintentar</button>}>No pudimos cargar el PDF. Intente de nuevo.</InlineAlert>
            : <PdfPrevia inf={inf} hallazgos={inf.hallazgos} actualizando={guardando} />}
        </Tarjeta>

        <Tarjeta titulo="Hallazgos y recomendaciones" frase={llevaHallazgos ? origen : undefined} className="lg:sticky lg:top-4">
          {!llevaHallazgos ? (
            <p className="m-0 text-sm text-[color:var(--color-text-secondary)]">El modelo «{inf.modeloNombre}» no lleva esta sección.</p>
          ) : (
            <>
              {inf.hallazgosOrigen === 'sin_ia' && !inf.hallazgos && (
                <InlineAlert tono="warn">
                  La IA no pudo escribir los hallazgos esta vez. El informe se generó igual, sin esta sección.{PUEDE.generar ? ' Si quiere incluirla, escríbala usted y guarde.' : ''}
                </InlineAlert>
              )}
              {conflicto && (
                <InlineAlert tono="danger" accion={<button type="button" className={claseBoton('secondary', 'sm')} onClick={cargarActual}>Cargar la versión actual</button>}>
                  Otra persona guardó cambios en este informe mientras usted editaba. Su texto no se guardó y sigue abajo: cópielo si lo necesita antes de cargar la versión actual.
                </InlineAlert>
              )}
              {errorGuardar && <InlineAlert tono="danger">No pudimos guardar los hallazgos. Intente de nuevo.</InlineAlert>}
              {PUEDE.generar ? (
                <div className="flex flex-col gap-1.5">
                  <label htmlFor={idTexto} className="text-[0.8125rem] font-semibold">Texto del PDF</label>
                  <textarea id={idTexto} rows={14} maxLength={MAX} value={texto} disabled={guardando || !!envio}
                    aria-describedby={`${idTexto}-ayuda`}
                    placeholder="Escriba aquí lo más importante del periodo y qué le recomienda al cliente."
                    onChange={(e) => setTexto(e.target.value)}
                    className="w-full resize-y rounded-[9px] border border-[color:var(--color-border-control)] bg-[var(--color-surface-elevated)] px-3.5 py-2.5 text-sm leading-relaxed outline-none transition-[box-shadow,border-color] hover:border-[color:var(--kit-azul)] focus:border-[color:var(--kit-azul)] focus:shadow-[var(--kit-sombra)]" />
                  {envio && <p className="m-0 text-xs font-medium text-[color:var(--color-text-secondary)]">No se pueden cambiar los hallazgos mientras se envía el informe.</p>}
                  <p id={`${idTexto}-ayuda`} className="m-0 flex flex-wrap justify-between gap-2 text-xs text-[color:var(--color-text-secondary)]">
                    <span>Texto sin formato. Los saltos de línea se respetan. Si lo deja vacío, la sección no sale en el PDF.</span>
                    <span aria-live="polite">{texto.length.toLocaleString('es-CO')} / {MAX.toLocaleString('es-CO')}</span>
                  </p>
                  <div className="mt-1 flex flex-wrap gap-2">
                    <GradientButton variant="secondary" size="sm" ocupado={guardando} disabled={!sucio || conflicto} onClick={() => void guardar()}>
                      {guardando ? 'Guardando…' : 'Guardar y actualizar el PDF'}
                    </GradientButton>
                    {sucio && !guardando && <button type="button" className={claseBoton('ghost', 'sm')} onClick={() => { setTexto(inf.hallazgos); setConflicto(false); }}>Descartar cambios</button>}
                  </div>
                </div>
              ) : inf.hallazgos ? (
                <p className="m-0 whitespace-pre-line text-sm">{inf.hallazgos}</p>
              ) : (
                <p className="m-0 text-sm text-[color:var(--color-text-secondary)]">Este informe no tiene hallazgos.</p>
              )}
            </>
          )}
          {inf.estado !== 'por_revisar' && llevaHallazgos && PUEDE.generar && (
            <p className="m-0 text-xs text-[color:var(--color-text-secondary)]">
              {inf.estado === 'enviado'
                ? `Cambiar los hallazgos crea la versión ${inf.version + 1} del PDF y el informe vuelve a «Generado»: el cliente se queda con la versión ${inf.version} hasta que le envíe la nueva.`
                : inf.estado === 'error_envio'
                  ? `Cambiar los hallazgos crea la versión ${inf.version + 1} del PDF y el informe vuelve a «Generado».`
                  : 'Cambiar los hallazgos crea una versión nueva del PDF; el informe sigue «Generado».'}
            </p>
          )}
        </Tarjeta>
      </div>
      {panel && <EnviarInforme inf={inf} escenario={VISTA} restoreFocus={disparadorEnvio} onCerrar={() => setPanel(false)} onEnviado={alEnviar} />}
    </div>
  );
}
