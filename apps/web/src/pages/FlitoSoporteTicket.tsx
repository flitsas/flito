// FLITO — Ficha de un ticket de soporte (Épica #15202, PR 4; PageSlug `flito_tickets`). UX: docs/ux/epica-15202-soporte-tickets.md §4.2.
//
// La nota interna se escribe en la página; al cliente solo se le escribe en un modal aparte que dice a quién le llega. Toda acción, menos
// la nota, envía la `version` que se está viendo: si otra persona cambió el ticket antes (409), se traen los datos nuevos, se dice quién
// fue y lo escrito se queda donde estaba.
//
// Lo que la API no da y por eso no se dibuja: cuál de las personas asignables es quien está mirando (la maqueta decía «Tú»; aquí va el
// nombre), y cambiar el sistema al editar.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  FUNCION_TICKETS_CREAR, FUNCION_TICKETS_OPERAR, FUNCION_TICKETS_RESOLVER,
  type TicketDetalleDto, type TicketEventoDto, type TicketMutadoDto,
} from '@operaciones/shared-types';
import GradientButton, { claseBoton } from '../components/flit/GradientButton';
import InlineAlert from '../components/flit/InlineAlert';
import PageHeaderCard from '../components/flit/PageHeaderCard';
import { FlitEmpty, flitBtnSecondarySm } from '../components/flit/flitPageKit';
import { Icono } from '../components/flit/kit/Icono';
import { toastError, toastOk } from '../components/flit/ToastFlito';
import BitacoraTicket, { BotonAdjunto } from '../components/flito/tickets/BitacoraTicket';
import ModalAsignar from '../components/flito/tickets/ModalAsignar';
import ModalCliente, { type Proposito } from '../components/flito/tickets/ModalCliente';
import ModalEditarTicket from '../components/flito/tickets/ModalEditarTicket';
import { ModalEstado, ModalReabrir } from '../components/flito/tickets/ModalEstado';
import { ALaVista, AvisoCambio, ChipEstado, ErrorDeCarga, Esqueleto, Tarjeta, TextoPrioridad, tenue } from '../components/flito/tickets/piezas';
import {
  MOTIVO_ESPERA, RUTA_SOPORTE, corto, dia, diaYHora, espera, motivoCorreo, nombrePersona, nombrePrioridad, problemaCorreo, quienCambio, quienReporta,
  respondePorCorreo, textoDeError,
} from '../components/flito/tickets/ticketsUi';
import { useOpciones } from '../components/flito/tickets/useOpciones';
import { useAuth } from '../lib/auth';
import { codigoDeError, esCambioAjeno, soporteApi } from '../lib/soporteApi';

type Modal = 'asignar' | 'estado' | 'editar' | 'reabrir' | Proposito;
/** El mayor número que admite la API: uno más grande no es un ticket. */
const NUMERO_MAX = 2_147_483_647;
const MIGA = [{ etiqueta: 'Soporte', to: RUTA_SOPORTE }];

const Dato = ({ d, children }: { d: string; children: ReactNode }) => <><dt>{d}</dt><dd className="break-words">{children}</dd></>;
const Problema = ({ children }: { children: ReactNode }) => (
  <p className="m-0 mt-2 flex items-start gap-1.5 text-[0.8125rem] font-normal">
    <Icono nombre="alerta" size={14} className="mt-0.5 shrink-0 text-[color:var(--kit-naranja-texto)]" /><span className="min-w-0">{children}</span>
  </p>
);

const ENLACE = {
  sin_enviar: () => 'Todavía no se le ha enviado su enlace.',
  vigente: (v: string | null) => `Su enlace sirve hasta el ${v ? dia(v) : 'vencimiento'}.`,
  vencido: (v: string | null) => `Su enlace venció${v ? ` el ${dia(v)}` : ''}.`,
  revocado: () => 'Su enlace ya no sirve.',
};

function LoQueReporto({ t }: { t: TicketDetalleDto }) {
  const delEquipo = t.adjuntos.filter((a) => a.origen === 'consola' || a.origen === 'asignado');
  const deQuienReporta = t.adjuntos.filter((a) => !delEquipo.includes(a));
  const lista = (l: TicketDetalleDto['adjuntos'], nombre: string) => (
    <ul className="m-0 flex list-none flex-wrap gap-2 p-0" aria-label={nombre}>
      {l.map((a) => <li key={a.id} className="max-w-full"><BotonAdjunto ticketId={t.id} adjunto={a} /></li>)}
    </ul>
  );
  return (
    <Tarjeta titulo="Lo que reportó" icono="documento">
      <p className="m-0 max-w-[75ch] whitespace-pre-line break-words text-sm leading-relaxed">{t.detalle ?? 'El detalle se borró por protección de datos.'}</p>
      {deQuienReporta.length > 0 && (
        <div className="mt-3">
          {lista(deQuienReporta, 'Archivos que envió')}
          <p className={`m-0 mt-2 text-[0.8125rem] ${tenue}`}>Archivo externo, sin analizar. Ábrelo solo si lo esperabas.</p>
        </div>
      )}
      {delEquipo.length > 0 && (
        <div className="mt-3">
          <p className={`m-0 mb-1.5 text-[0.8125rem] ${tenue}`}>Archivos que agregó el equipo</p>
          {lista(delEquipo, 'Archivos que agregó el equipo')}
        </div>
      )}
    </Tarjeta>
  );
}

function Ficha({ numero }: { numero: string }) {
  const { hasFuncion } = useAuth();
  const puedeOperar = hasFuncion(FUNCION_TICKETS_OPERAR);
  const puedeResolver = hasFuncion(FUNCION_TICKETS_RESOLVER);
  const { opciones, fallo: falloOpciones, reintentar: reintentarOpciones } = useOpciones();
  const [ticket, setTicket] = useState<TicketDetalleDto | null>(null);
  const [fase, setFase] = useState<'cargando' | 'error' | 'no_existe' | 'lista'>('cargando');
  const [eventos, setEventos] = useState<TicketEventoDto[] | null>(null);
  const [falloEventos, setFalloEventos] = useState(false);
  const [intento, setIntento] = useState(0);
  const [cambio, setCambio] = useState<string | null>(null);
  /** Se guardó algo pero no se pudo traer cómo quedó: la ficha sigue ahí, con los datos de antes. */
  const [desactualizada, setDesactualizada] = useState(false);
  const [modal, setModal] = useState<Modal | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const ultimoOrden = useRef(0);
  const tituloRef = useRef<HTMLHeadingElement>(null);

  const sumarEventos = useCallback((nuevos: TicketEventoDto[]) => {
    ultimoOrden.current = nuevos.at(-1)?.orden ?? ultimoOrden.current;
    setEventos((l) => {
      const vistos = new Set((l ?? []).map((e) => e.id));
      return [...(l ?? []), ...nuevos.filter((e) => !vistos.has(e.id))];
    });
  }, []);

  useEffect(() => {
    if (!/^[1-9]\d{0,9}$/.test(numero) || Number(numero) > NUMERO_MAX) { setFase('no_existe'); return undefined; }
    let vivo = true;
    setFase('cargando');
    soporteApi.porNumero(numero)
      .then((t) => { if (vivo) { setTicket(t); setFase('lista'); } })
      .catch((e) => { if (vivo) setFase(codigoDeError(e) === 'no_encontrado' ? 'no_existe' : 'error'); });
    return () => { vivo = false; };
  }, [numero, intento]);

  const id = ticket?.id;
  const [intentoEventos, setIntentoEventos] = useState(0);
  useEffect(() => {
    if (!id) return undefined;
    let vivo = true;
    setFalloEventos(false);
    soporteApi.eventosDesde(id, ultimoOrden.current)
      .then((l) => { if (vivo) sumarEventos(l); })
      .catch(() => { if (vivo) setFalloEventos(true); });
    return () => { vivo = false; };
  }, [id, intentoEventos, sumarEventos]);

  if (fase !== 'lista' || !ticket) return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-4">
      <PageHeaderCard title={fase === 'no_existe' ? 'Ticket no encontrado' : `Ticket ${numero}`} icono="flito-soporte" miga={MIGA} />
      {fase === 'error' ? <ErrorDeCarga titulo="No pudimos cargar el ticket." onReintentar={() => setIntento((n) => n + 1)} />
        : fase === 'no_existe' ? (
          <FlitEmpty>
            <p className="m-0">No encontramos este ticket. Revisa el número o búscalo en la bandeja.</p>
            <Link to={RUTA_SOPORTE} className={claseBoton('secondary', 'md', 'mt-3')}>Ir a la bandeja</Link>
          </FlitEmpty>
        ) : <Esqueleto etiqueta="Cargando el ticket" filas={4} alto="h-28" />}
    </div>
  );

  const t = ticket;
  const abierto = t.estado !== 'resuelto';
  const libre = t.bloque === 'sin_tomar';
  const reporta = quienReporta(t.reportante.nombre);

  /** Los datos y lo que se agregó a la bitácora desde la última vez. */
  const recargar = async () => {
    const [detalle, nuevos] = await Promise.all([soporteApi.detalle(t.id), soporteApi.eventosDesde(t.id, ultimoOrden.current)]);
    setTicket(detalle);
    sumarEventos(nuevos);
    setFalloEventos(false);
    setDesactualizada(false);
    return { detalle, nuevos };
  };
  /** Tras guardar. Si no se puede ni al segundo intento, lo dice y no desmonta nada: puede haber una nota a medio escribir. */
  const ponerAlDia = (): Promise<TicketDetalleDto | null> => recargar().catch(recargar).then((r) => r.detalle)
    .catch(() => { setDesactualizada(true); return null; });
  /** Tras un 409: trae los datos nuevos y dice quién fue. `true` si el cambio era el propio. */
  const verCambioAjeno = async (siFalla: string, yaQuedo?: (nuevos: TicketEventoDto[]) => boolean): Promise<boolean> => {
    setCambio(null);
    try {
      const { detalle, nuevos } = await recargar();
      if (yaQuedo?.(nuevos)) return true;
      setCambio(quienCambio(nuevos, detalle.reportante.nombre));
    } catch { toastError(siFalla); }
    return false;
  };

  /**
   * Guarda y deja la ficha al día. `true` si quedó guardado. `yaQuedo` reconoce lo propio cuando la respuesta se perdió por el camino:
   * el segundo intento da 409, pero no hay que pedirle a nadie que lo envíe otra vez.
   */
  const guardar = async (
    accion: () => Promise<TicketMutadoDto>, exito: (d: TicketDetalleDto | null) => string, yaQuedo?: (nuevos: TicketEventoDto[]) => boolean,
  ): Promise<boolean> => {
    setCambio(null);
    try {
      const { version } = await accion();
      // Aunque la recarga falle, la siguiente acción no debe chocar con este mismo cambio.
      setTicket((p) => p && { ...p, version });
    } catch (e) {
      if (!esCambioAjeno(e)) { toastError(textoDeError(e)); return false; }
      if (!await verCambioAjeno(textoDeError(null), yaQuedo)) return false;
    }
    const fresco = await ponerAlDia();
    setCambio(null); setModal(null);
    toastOk(exito(fresco), { duracionMs: 6_000 });
    return true;
  };
  /** Acciones de un botón de la página, sin modal: el foco no se pierde si el botón cambia. */
  const directo = async (accion: () => Promise<TicketMutadoDto>, exito: () => string) => {
    setOcupado(true);
    try { await guardar(accion, exito); } finally { setOcupado(false); tituloRef.current?.focus(); }
  };

  const escribir = (proposito: Proposito, mensaje: string) => guardar(
    () => (proposito === 'avance'
      ? soporteApi.responder(t.id, { version: t.version, mensajePublico: mensaje, avisarCliente: true })
      : soporteApi.resolver(t.id, { version: t.version, mensajePublico: mensaje })),
    (d) => {
      const hecho = proposito === 'avance' ? 'Guardaste el avance.' : `Resolviste el ticket ${t.numero}.`;
      if (!d) return hecho;
      const motivo = motivoCorreo(d.correos.cliente);
      return motivo ? `${hecho} El correo no sale por ahora: ${motivo}.` : `${hecho} ${proposito === 'avance' ? 'Le' : 'La solución le'} llega a ${corto(reporta)} por correo.`;
    },
    (nuevos) => nuevos.some((e) => e.tipo === (proposito === 'avance' ? 'respuesta_publica' : 'resuelto') && e.texto === mensaje),
  );
  const abrir = (m: Modal) => { setCambio(null); setModal(m); };
  const cerrar = () => setModal(null);
  const aviso = cambio && <AvisoCambio quien={cambio} resuelto={!abierto && modal !== 'reabrir'} />;

  const reenviar = async () => {
    setOcupado(true);
    try {
      await soporteApi.reenviarEnlace(t.id);
      const d = await ponerAlDia();
      const motivo = d && motivoCorreo(d.correos.responsable);
      if (motivo) toastError(`El enlace no sale por ahora: ${motivo}.`);
      else toastOk('Su enlace va en camino por correo.');
    } catch (e) { toastError(textoDeError(e, 'No pudimos reenviar el enlace. Inténtalo de nuevo.')); }
    finally { setOcupado(false); }
  };

  const actualizar = async () => {
    setOcupado(true);
    try { await recargar(); } catch { toastError('No pudimos actualizar el ticket. Inténtalo de nuevo.'); } finally { setOcupado(false); }
  };

  const problemaCliente = problemaCorreo(t.correos.cliente);
  const problemaResponsable = abierto ? problemaCorreo(t.correos.responsable) : null;
  const tramites = t.referencias.map((r) => r.valor);

  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-4">
      <PageHeaderCard title={t.titulo ? `${t.numero} · ${t.titulo}` : `Ticket ${t.numero}`} titleRef={tituloRef} icono="flito-soporte" miga={MIGA}
        detalle={(
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <ChipEstado estado={t.estado} />
            <TextoPrioridad codigo={t.prioridad} prioridades={opciones?.prioridades ?? []} />
            {t.motivoEspera && <span className={`text-sm ${tenue}`}>Esperamos {MOTIVO_ESPERA[t.motivoEspera]}</span>}
          </div>
        )}
        actions={(
          <>
            {puedeOperar && abierto && <GradientButton variant="secondary" disabled={ocupado} onClick={() => abrir('asignar')}>{t.responsable ? 'Reasignar' : 'Asignar'}</GradientButton>}
            {puedeOperar && abierto && !libre && <GradientButton variant="secondary" disabled={ocupado} onClick={() => abrir('estado')}>Cambiar estado</GradientButton>}
            {puedeOperar && abierto && libre && (
              <GradientButton ocupado={ocupado} onClick={() => { void directo(() => soporteApi.asignar(t.id, { version: t.version, aMi: true }), () => `Tomaste el ticket ${t.numero}. Quedó En gestión.`); }}>Tomar ticket</GradientButton>
            )}
            {puedeOperar && !libre && t.estado === 'en_espera' && (
              <GradientButton ocupado={ocupado} onClick={() => { void directo(() => soporteApi.cambiarEstado(t.id, { version: t.version, estado: 'en_gestion' }), () => `Retomaste el ticket ${t.numero}. Quedó En gestión.`); }}>Retomar</GradientButton>
            )}
            {puedeResolver && !libre && t.estado === 'en_gestion' && <GradientButton disabled={ocupado} onClick={() => abrir('resuelto')}>Resolver</GradientButton>}
            {puedeResolver && !abierto && <GradientButton variant="secondary" onClick={() => abrir('reabrir')}>Reabrir</GradientButton>}
          </>
        )} />

      {desactualizada && (
        <ALaVista>
          <InlineAlert tono="warn" titulo="Se guardó, pero no pudimos actualizar el ticket."
            accion={<GradientButton variant="secondary" size="sm" ocupado={ocupado} onClick={() => { void actualizar(); }}>Actualizar</GradientButton>}>
            <p className="m-0">Lo que ves puede no estar al día.</p>
          </InlineAlert>
        </ALaVista>
      )}
      {cambio && !modal ? <AvisoCambio quien={cambio} enPagina />
        : !t.responsable && abierto ? <InlineAlert tono="warn" titulo={`Nadie ha tomado este ticket. Espera hace ${espera(t.creadoEn)}.`} />
          : libre && <InlineAlert tono="warn" titulo={`${nombrePersona(t.responsable?.nombre ?? null)} ya no atiende tickets.`}><p className="m-0">Este ticket necesita otro responsable.</p></InlineAlert>}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:grid-rows-[auto_1fr] lg:items-start">
        <div className="min-w-0 lg:col-start-1"><LoQueReporto t={t} /></div>
        <aside className="flex min-w-0 flex-col gap-4 lg:col-start-2 lg:row-span-2 lg:row-start-1" aria-label="Datos del ticket">
          <Tarjeta titulo="Quién lo reportó" icono="persona">
            <p className="m-0 break-words text-sm font-semibold">{t.reportante.nombre ?? 'Sus datos se borraron por protección de datos.'}</p>
            {t.reportante.correo && <p className={`m-0 break-words text-sm ${tenue}`}>{t.reportante.correo}</p>}
            {t.reportante.telefono && <p className={`m-0 text-sm ${tenue}`}>{t.reportante.telefono}</p>}
            {problemaCliente && <Problema>{problemaCliente}</Problema>}
            {abierto && (puedeOperar || puedeResolver) && (
              <GradientButton variant="secondary" size="sm" className="mt-3 w-full" onClick={() => abrir(puedeOperar ? 'avance' : 'resuelto')}>
                <Icono nombre="correo" size={16} />Escribir al cliente
              </GradientButton>
            )}
          </Tarjeta>
          <Tarjeta titulo="Datos" icono="lista" accion={abierto && puedeOperar ? <button type="button" className={flitBtnSecondarySm} onClick={() => abrir('editar')}>Editar</button> : undefined}>
            <dl className="dl-lateral">
              <Dato d="Responsable">
                {t.responsable ? nombrePersona(t.responsable.nombre) : 'Sin asignar'}
                {t.responsable && respondePorCorreo(t.responsable.acceso) && <small className={`block font-normal ${tenue}`}>Responde por correo</small>}
                {t.enlace && <small className={`block font-normal ${tenue}`}>{ENLACE[t.enlace.estado](t.enlace.venceEn)}</small>}
                {t.enlace && puedeOperar && <button type="button" className="btn ghost sm !h-auto !min-h-0 !px-0" disabled={ocupado} onClick={() => { void reenviar(); }}>Reenviar enlace</button>}
                {problemaResponsable && <Problema>{problemaResponsable}</Problema>}
              </Dato>
              <Dato d="Área">{t.area?.nombre ?? 'Sin área'}</Dato>
              <Dato d="Tipo">{t.tipo?.nombre ?? 'Sin tipo'}</Dato>
              <Dato d="Prioridad">{nombrePrioridad(t.prioridad, opciones?.prioridades ?? [])}</Dato>
              <Dato d="Sistema">{t.sistema.nombre}</Dato>
              <Dato d="Módulo">{t.modulo ? `${t.modulo.nombre}${t.submodulo ? ` › ${t.submodulo.nombre}` : ''}` : t.moduloRecibido ? `${t.moduloRecibido} (como llegó)` : 'Sin módulo'}</Dato>
              {t.compania && <Dato d="Cliente">{t.compania.nombre}</Dato>}
              <Dato d="Entró por">{t.canal === 'api' ? t.origen.nombre : t.canal === 'flito' ? 'FLITO' : 'Soporte'}</Dato>
              {tramites.length > 0 && <Dato d="Trámite">{tramites.join(' · ')}</Dato>}
              <Dato d="Creado">{diaYHora(t.creadoEn)}</Dato>
            </dl>
          </Tarjeta>
        </aside>
        <div className="min-w-0 lg:col-start-1">
          <BitacoraTicket ticket={t} eventos={eventos} fallo={falloEventos && !eventos} puedeNota={puedeOperar} puedeAdjuntar={abierto && hasFuncion(FUNCION_TICKETS_CREAR)}
            onReintentar={() => setIntentoEventos((n) => n + 1)} onAdjuntado={async () => { await ponerAlDia(); }}
            onNota={async (nota) => {
              try { await soporteApi.anotar(t.id, nota); } catch (e) { toastError(textoDeError(e)); return false; }
              toastOk('Guardaste la nota interna.');
              await ponerAlDia();
              return true;
            }} />
        </div>
      </div>

      {modal === 'asignar' && (
        <ModalAsignar numero={t.numero} responsable={t.responsable} bloqueado={!abierto} aviso={aviso} onCerrar={cerrar}
          onAsignar={(p, mensaje) => guardar(() => soporteApi.asignar(t.id, { version: t.version, asignableId: p.id, mensaje }), () => `Asignaste el ticket ${t.numero} a ${nombrePersona(p.nombre)}.`)} />
      )}
      {modal === 'estado' && (
        <ModalEstado ticket={t} puedeResolver={puedeResolver} aviso={aviso} onCerrar={cerrar} onResolver={() => abrir('resuelto')}
          onCambiar={(b) => guardar(() => soporteApi.cambiarEstado(t.id, { version: t.version, ...b }), () => 'Cambiaste el estado. Solo lo ve el equipo.')} />
      )}
      {(modal === 'avance' || modal === 'resuelto') && (
        <ModalCliente ticket={t} inicial={modal} puedeAvance={puedeOperar} puedeResolver={puedeResolver} aviso={aviso} onEnviar={escribir} onCerrar={cerrar}
          onCambioAjeno={() => verCambioAjeno('No pudimos armar el correo. Inténtalo de nuevo.')} />
      )}
      {modal === 'editar' && (
        <ModalEditarTicket ticket={t} opciones={opciones} falloOpciones={falloOpciones} onReintentarOpciones={reintentarOpciones} aviso={aviso} onCerrar={cerrar}
          onGuardar={(b) => guardar(() => soporteApi.clasificar(t.id, { version: t.version, ...b }), () => 'Guardaste los cambios. Quedaron en la bitácora.')} />
      )}
      {modal === 'reabrir' && (
        <ModalReabrir ticket={t} aviso={aviso} onCerrar={cerrar}
          onReabrir={(motivo) => guardar(() => soporteApi.reabrir(t.id, { version: t.version, motivo }), () => 'Reabriste el ticket. Quedó En gestión.')} />
      )}
    </div>
  );
}

/** Ir de un ticket a otro (la campana) empieza una ficha nueva: nada escrito en uno puede quedar en el siguiente. */
export default function FlitoSoporteTicket() {
  const { numero = '' } = useParams();
  return <Ficha key={numero} numero={numero} />;
}
