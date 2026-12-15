// Épica #15021 (bloque 1) — el modal del mensajero (spec UX §5, D-UX-4). Un solo componente para «Mandar a recoger» y
// para «Cambiar mensajero» (§6). El mensajero va por OT (organismo × proveedor, ADR-0039; una OT, un mensajero,
// ADR-0062 §13): arriba el de toda la recogida, las OT de su proveedor van con él salvo excepción y las de otro
// proveedor quedan en conflicto hasta elegir uno de su proveedor o desmarcar sus registros.
//
// Contrato vs. maqueta: el API solo lista mensajeros POR PROVEEDOR, así que el select de arriba ofrece los de los
// proveedores de lo que va en el modal (no «todos los activos»), y la preselección es el último usado con alguno de esos
// proveedores (el más reciente). El modal carga esas listas con sus propios estados (cargando, error, vacío).
//
// Al mandar, desmarcar aquí es desmarcar en la página (la selección es una sola, v2.1 h): `marcados` + `onCambioMarca`.
// Al cambiar, la selección es del modal y lo desmarcado vuelve a pendientes al guardar.
//
// Nota N7: el pie es la única región viva; los avisos de grupo van sin rol (`InlineAlert vivo={false}`).
//
// Épica #15055, B1b (ADR-0063): al mandar, debajo de todo el bloque del mensajero va la sección plegada «Documentos de cada
// trámite» (`DocumentosDelEnvio`). Lo que el operador suma del catálogo es una fila más del modal (`filaSumada`) que viaja
// como una llave más del envío; quitarla la saca del modal, y desmarcar un documento de la página lo deja en pendientes.
import { useEffect, useId, useMemo, useRef, useState, type RefObject } from 'react';
import type { DocumentoHoyDto, DocumentoRecogidaCatalogoDto, MensajerosProveedorDto } from '@operaciones/shared-types';
import DataTable, { type ColumnaTabla } from '../../../flit/DataTable';
import FlitAcordeon from '../../../flit/FlitAcordeon';
import FlitModal from '../../../flit/FlitModal';
import InlineAlert from '../../../flit/InlineAlert';
import Placa from '../../../flit/Placa';
import { Cargador, ErrorVista } from '../../../flit/Cargador';
import { flitBtnPrimary, flitBtnSecondary, flitInp } from '../../../flit/flitPageKit';
import { recogidaApi } from '../../../../lib/recogidaApi';
import {
  lista, llaveDe, mensajeroEnFrase, otsDelEnvio, plural, resumenEnvio, textoConflicto, textoResuelto,
  type MensajeroOpcion, type OtEnvio, type SeleccionEnvio,
} from '../../../../lib/recogidaHoy';
import { DosLineas, ROTULO, TINTA_1, TINTA_2, objetoDoc } from './piezasHoy';
import { nombreDocumento } from '../../../../lib/documentosRecogida';
import DocumentosDelEnvio, { filaSumada } from './DocumentosDelEnvio';

export interface ResultadoModalEnvio {
  ots: OtEnvio[];
  mensajeros: MensajeroOpcion[];
  sel: SeleccionEnvio;
}

type CargaMensajeros =
  | { estado: 'cargando' }
  | { estado: 'error' }
  | { estado: 'listo'; mensajeros: MensajeroOpcion[]; ultimo: number | null };

const cmpEs = (a: string, b: string) => a.localeCompare(b, 'es', { sensitivity: 'base' });

/** Las listas por proveedor → opciones (por proveedor y nombre) y el último usado más reciente que siga activo. */
function deRespuestas(rs: readonly MensajerosProveedorDto[]): { mensajeros: MensajeroOpcion[]; ultimo: number | null } {
  const mensajeros = rs
    .flatMap((r) => r.mensajeros.map((m) => ({ id: m.id, nombre: m.nombre, proveedorId: r.proveedor.id, proveedorNombre: r.proveedor.nombre })))
    .sort((a, b) => cmpEs(a.proveedorNombre, b.proveedorNombre) || cmpEs(a.nombre, b.nombre));
  let ultimo: { id: number; usadoEn: number } | null = null;
  for (const r of rs) {
    if (!r.ultimo || !r.mensajeros.some((m) => m.id === r.ultimo?.id)) continue;
    const t = Date.parse(r.ultimo.usadoEn);
    if (!ultimo || t > ultimo.usadoEn) ultimo = { id: r.ultimo.id, usadoEn: t };
  }
  return { mensajeros, ultimo: ultimo?.id ?? null };
}

interface Props {
  modo: 'enviar' | 'cambiar';
  antetitulo: string;
  /** Enviar: lo enviable marcado al abrir. Cambiar: lo que lleva la recogida, con el organismo y el proveedor de su OT. */
  docs: DocumentoHoyDto[];
  /** Enviar: la selección de la página. */
  marcados?: ReadonlySet<string>;
  onCambioMarca?: (llaves: string[], marcado: boolean) => void;
  /** Enviar: entradas activas del catálogo, para sumar documentos a cada trámite (ADR-0063). */
  catalogo?: readonly DocumentoRecogidaCatalogoDto[];
  /** Cambiar: el mensajero de arriba (el que lleva más documentos) y el de cada OT que no lo sigue. */
  inicial?: { principal: number | null; porOt: Record<string, number> };
  /** Sin casillas cuando desmarcar no se puede (cambiar sin `logistica.recogida.operar`). */
  puedeDesmarcar: boolean;
  ocupado: boolean;
  error: string | null;
  /** Cambia cuando hay que volver a pedir los mensajeros (422 `MENSAJERO_NO_ASIGNABLE`). */
  recarga: number;
  restoreFocusRef?: RefObject<HTMLElement | null>;
  onCerrar: () => void;
  onConfirmar: (r: ResultadoModalEnvio) => void;
}

export default function ModalEnvio({
  modo, antetitulo, docs, marcados, onCambioMarca, catalogo = [], inicial, puedeDesmarcar, ocupado, error, recarga, restoreFocusRef, onCerrar, onConfirmar,
}: Props) {
  const id = useId();
  const enviar = modo === 'enviar';

  // ── Mensajeros de los proveedores en juego ──
  const claveProv = useMemo(
    () => [...new Set(docs.map((d) => d.proveedorLogisticaId).filter((p): p is string => !!p))].sort().join('|'),
    [docs],
  );
  const [intento, setIntento] = useState(0);
  const [carga, setCarga] = useState<CargaMensajeros>({ estado: 'cargando' });
  useEffect(() => {
    let vivo = true;
    setCarga({ estado: 'cargando' });
    const proveedores = claveProv ? claveProv.split('|') : [];
    Promise.all(proveedores.map((p) => recogidaApi.mensajeros(p)))
      .then((rs) => { if (vivo) setCarga({ estado: 'listo', ...deRespuestas(rs) }); })
      .catch(() => { if (vivo) setCarga({ estado: 'error' }); });
    return () => { vivo = false; };
  }, [claveProv, recarga, intento]);
  const mensajeros = useMemo(() => (carga.estado === 'listo' ? carga.mensajeros : []), [carga]);
  const ultimo = carga.estado === 'listo' ? carga.ultimo : null;
  const porId = useMemo(() => new Map(mensajeros.map((m) => [m.id, m])), [mensajeros]);
  const propios = (proveedorId: string) => mensajeros.filter((m) => m.proveedorId === proveedorId);

  // ── Elección ── `undefined` = todavía no tocó el de arriba: vale el último usado (enviar) o el de la recogida (cambiar).
  const [elegido, setElegido] = useState<number | null | undefined>(undefined);
  const [porOt, setPorOt] = useState<Record<string, number>>(() => ({ ...(inicial?.porOt ?? {}) }));
  const [desmarcadosModal, setDesmarcadosModal] = useState<Set<string>>(() => new Set());
  const [verExcepciones, setVerExcepciones] = useState(false);
  const [verDocumentos, setVerDocumentos] = useState(false);
  // Llaves sumadas del catálogo (solo al mandar). Su fila sale del trámite que ya está en el modal.
  const [sumados, setSumados] = useState<ReadonlySet<string>>(() => new Set());
  const filasSumadas = useMemo(() => {
    const porTramite = new Map(docs.map((d) => [d.tramiteId, d]));
    const porClave = new Map(catalogo.map((c) => [c.clave, c]));
    return [...sumados].flatMap((k) => {
      const i = k.indexOf(':');
      const base = porTramite.get(k.slice(0, i));
      const entrada = porClave.get(k.slice(i + 1));
      return base && entrada ? [filaSumada(base, entrada)] : [];
    });
  }, [docs, catalogo, sumados]);
  const docsModal = useMemo(() => (filasSumadas.length ? [...docs, ...filasSumadas] : docs), [docs, filasSumadas]);

  const candidato = elegido === undefined ? (enviar ? ultimo : inicial?.principal ?? null) : elegido;
  const principalId = candidato != null && porId.has(candidato) ? candidato : null;
  const principal = principalId != null ? porId.get(principalId) : undefined;

  const desmarcados = useMemo<ReadonlySet<string>>(
    () => (enviar && marcados ? new Set(docs.map(llaveDe).filter((k) => !marcados.has(k))) : desmarcadosModal),
    [enviar, marcados, docs, desmarcadosModal],
  );
  const sel: SeleccionEnvio = { principal: principalId, porOt, desmarcados };
  const ots = otsDelEnvio(docsModal, sel, mensajeros);
  const resumen = resumenEnvio(ots, sel, mensajeros, modo);
  const proveedorDe = new Map(ots.map((o) => [o.par, o.proveedorId]));

  const marcar = (todas: string[], si: boolean) => {
    // Desmarcar una sumada la saca del modal (no estaba en pendientes); marcarla no cambia nada.
    const quitar = todas.filter((k) => sumados.has(k));
    if (quitar.length && !si) setSumados((prev) => new Set([...prev].filter((k) => !quitar.includes(k))));
    const llaves = todas.filter((k) => !sumados.has(k));
    if (!llaves.length) return;
    if (enviar) { onCambioMarca?.(llaves, si); return; }
    setDesmarcadosModal((prev) => {
      const s = new Set(prev);
      for (const k of llaves) { if (si) s.delete(k); else s.add(k); }
      return s;
    });
  };
  /** Mensajero para unas OT. El de arriba en una OT de su proveedor la devuelve a seguirlo (deja de ser excepción). */
  const elegirOt = (pares: string[], m: number | null) => setPorOt((prev) => {
    const r = { ...prev };
    for (const par of pares) {
      if (m == null || (principal && m === principal.id && proveedorDe.get(par) === principal.proveedorId)) delete r[par];
      else r[par] = m;
    }
    return r;
  });

  // ── Excepción por OT (caso a): las OT del proveedor de arriba con algo marcado ──
  const otsPropias = principal ? ots.filter((o) => !o.enConflicto && o.marcados.length > 0) : [];
  const excepciones = otsPropias.filter((o) => o.excepcion);
  const verListaExcepciones = !!principal && (otsPropias.length >= 2 || excepciones.length > 0);
  const nombreDe = (mid: number | null) => (mid != null ? porId.get(mid)?.nombre ?? '' : '');
  const restoPropias = otsPropias.length - excepciones.length;
  const resumenExcepciones = !principal ? '' : !excepciones.length
    ? `Las ${otsPropias.length} van con ${principal.nombre}. Puede cambiar el mensajero de una OT como excepción.`
    : `Con otro mensajero: ${lista(excepciones.map((o) => `${o.organismoNombre} (${nombreDe(o.mensajeroId)})`))}.${
      restoPropias === 0 ? '' : restoPropias === 1 ? ` La otra va con ${principal.nombre}.` : ` Las demás van con ${principal.nombre}.`}`;

  // Si la lista de excepción desaparece con el foco dentro, el foco va al select de arriba: nunca <body>.
  const refPrincipal = useRef<HTMLSelectElement>(null);
  const listaAntes = useRef(verListaExcepciones);
  useEffect(() => {
    if (listaAntes.current && !verListaExcepciones && (!document.activeElement || document.activeElement === document.body)) {
      refPrincipal.current?.focus();
    }
    listaAntes.current = verListaExcepciones;
  }, [verListaExcepciones]);

  // ── Conflictos: una sección por proveedor distinto del de arriba ──
  const porProveedor = new Map<string, OtEnvio[]>();
  for (const o of ots) if (o.enConflicto) porProveedor.set(o.proveedorId, [...(porProveedor.get(o.proveedorId) ?? []), o]);
  const grupos = [...porProveedor.entries()].map(([proveedorId, os]) => ({ proveedorId, proveedorNombre: os[0].proveedorNombre, ots: os }));

  const marcadosTotal = resumen.marcados;
  const todoDelPrincipal = !!principal && grupos.length === 0 && marcadosTotal > 0;
  const ayudaPrincipal = !enviar || !principal || ultimo == null ? null
    : principal.id === ultimo ? 'Es el último que usó.' : `El último que usó fue ${nombreDe(ultimo)}.`;
  const sinMensajeros = carga.estado === 'listo' && mensajeros.length === 0;
  const nOts = resumen.ots;

  const columnas = (proveedorId: string, idAyuda: string | undefined): ColumnaTabla<DocumentoHoyDto>[] => [
    {
      key: 'documento', header: 'Documento',
      render: (d) => (
        <div className="flex flex-col items-start gap-1">
          {d.placa ? <Placa placa={d.placa} /> : <span className={`text-sm ${TINTA_1}`}>Sin placa</span>}
          <span className={`text-xs ${TINTA_2}`}>{nombreDocumento(d)} · {d.tipoTramite ?? 'Trámite'} {d.idFlit}</span>
        </div>
      ),
    },
    { key: 'ot', header: 'OT y compañía', render: (d) => <DosLineas arriba={d.organismoNombre ?? 'Sin organismo'} abajo={d.companiaNombre} /> },
    {
      // El ancho mínimo va en el select: `min-width` en una celda no cuenta en una tabla de diseño automático (N16).
      key: 'mensajero', header: 'Mensajero de la OT',
      render: (d) => {
        const k = llaveDe(d);
        if (desmarcados.has(k)) return <span className={`text-sm ${TINTA_2}`}>Desmarcado: sigue en pendientes</span>;
        if (!propios(proveedorId).length) return <span className={`text-sm ${TINTA_2}`}>Sin mensajeros activos</span>;
        const ot = ots.find((o) => o.docs.some((x) => llaveDe(x) === k));
        if (!ot) return null;
        return (
          <select className={`${flitInp} min-w-[12rem]`} aria-label={`Mensajero de la OT ${ot.organismoNombre} (${objetoDoc(d)})`}
            aria-describedby={idAyuda} value={ot.valida && ot.mensajeroId != null ? String(ot.mensajeroId) : ''} disabled={ocupado}
            aria-invalid={!ot.valida || undefined} onChange={(e) => elegirOt([ot.par], e.target.value ? Number(e.target.value) : null)}>
            <option value="">Elija un mensajero</option>
            {propios(proveedorId).map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
          </select>
        );
      },
    },
  ];

  const cuerpo = () => {
    if (carga.estado === 'cargando') return <Cargador texto="Cargando los mensajeros…" />;
    if (carga.estado === 'error') {
      return <ErrorVista texto="No pudimos cargar los mensajeros." onReintentar={() => setIntento((n) => n + 1)} />;
    }
    return (
      <>
        {sinMensajeros && (
          <div className="mt-3">
            <InlineAlert tono="warn" titulo="Ningún mensajero disponible para estos documentos.">
              <p className="m-0">
                Aquí salen los usuarios activos del proveedor de logística de cada compañía que pueden entregar actas. Tener
                entregas pendientes no los quita de la lista. Pida a un administrador que revise esos usuarios.
              </p>
            </InlineAlert>
          </div>
        )}
        <div className="mt-4 max-w-[26rem]">
          <label htmlFor={`${id}-principal`} className={ROTULO}>Mensajero para toda la recogida</label>
          <select id={`${id}-principal`} ref={refPrincipal} className={flitInp} value={principalId ?? ''} disabled={ocupado || sinMensajeros}
            aria-describedby={ayudaPrincipal ? `${id}-principal-ayuda` : undefined}
            onChange={(e) => setElegido(e.target.value ? Number(e.target.value) : null)}>
            <option value="">Elija un mensajero</option>
            {mensajeros.map((m) => <option key={m.id} value={m.id}>{`${m.nombre} · ${m.proveedorNombre}`}</option>)}
          </select>
          {ayudaPrincipal && <p id={`${id}-principal-ayuda`} className={`mb-0 mt-1 text-xs ${TINTA_2}`}>{ayudaPrincipal}</p>}
        </div>

        {todoDelPrincipal && principal && (
          <div className="mt-3">
            <InlineAlert tono="ok" vivo={false}>
              <p className="m-0">
                {excepciones.length
                  ? `${marcadosTotal === 1 ? 'El documento es de una compañía que trabaja' : `Los ${marcadosTotal} documentos son de compañías que trabajan`} con ${principal.proveedorNombre}: no hay nada por resolver.`
                  : marcadosTotal === 1
                    ? `${mensajeroEnFrase(principal)} puede recoger el documento: es de una compañía que trabaja con ${principal.proveedorNombre}.`
                    : `${mensajeroEnFrase(principal)} puede recoger los ${marcadosTotal} documentos: todos son de compañías que trabajan con ${principal.proveedorNombre}.`}
              </p>
            </InlineAlert>
          </div>
        )}

        {verListaExcepciones && principal && (
          <div className="mt-4">
            <FlitAcordeon nivel={3} testId="excepciones-ot" titulo={`OT de ${principal.proveedorNombre}`} cantidad={otsPropias.length}
              abierto={verExcepciones} onToggle={() => setVerExcepciones((v) => !v)} resumen={resumenExcepciones}>
              <ul className="m-0 list-none rounded-[9px] border border-[color:var(--color-border)] p-0"
                aria-label={`Mensajero de cada OT de ${principal.proveedorNombre}`}>
                {otsPropias.map((o) => (
                  <li key={o.par} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[color:var(--color-divider)] px-3 py-2.5 last:border-b-0">
                    <span className="min-w-0 flex-[1_1_12rem] text-sm">
                      <span className={`block font-semibold ${TINTA_1}`}>{o.organismoNombre}</span>
                      <span className={`block text-xs ${TINTA_2}`}>{plural(o.marcados.length, 'documento', 'documentos')}</span>
                    </span>
                    <select className={`${flitInp} sm:w-[20rem]`} value={o.mensajeroId ?? ''} disabled={ocupado}
                      aria-label={`Mensajero de la OT ${o.organismoNombre} · ${o.proveedorNombre}`}
                      onChange={(e) => elegirOt([o.par], e.target.value ? Number(e.target.value) : null)}>
                      {propios(principal.proveedorId).map((m) => (
                        <option key={m.id} value={m.id}>{m.id === principal.id ? `${m.nombre} (el de toda la recogida)` : m.nombre}</option>
                      ))}
                    </select>
                  </li>
                ))}
              </ul>
            </FlitAcordeon>
          </div>
        )}

        {grupos.map((g) => {
          const docsG = g.ots.flatMap((o) => o.docs);
          const marcadosG = g.ots.flatMap((o) => o.marcados);
          const sinPropios = propios(g.proveedorId).length === 0;
          const pendientesG = g.ots.filter((o) => o.marcados.length > 0 && !o.valida).reduce((n, o) => n + o.marcados.length, 0);
          const comunes = [...new Set(g.ots.filter((o) => o.marcados.length > 0).map((o) => (o.valida ? o.mensajeroId : null)))];
          const valorGrupo = comunes.length === 1 && comunes[0] != null ? String(comunes[0]) : '';
          const idGrupo = `${id}-grupo-${g.proveedorId}`;
          const hayCompartidas = g.ots.some((o) => o.docs.length > 1);
          const conSelectores = !sinPropios && marcadosG.length > 0;
          const idAyuda = conSelectores && hayCompartidas ? `${idGrupo}-ayuda` : undefined;
          const llavesG = docsG.map(llaveDe);
          return (
            <section key={g.proveedorId} className="mt-5" aria-labelledby={`${idGrupo}-titulo`} data-testid={`conflicto-${g.proveedorId}`}>
              {/* Casilla del grupo: desde lg la hace la cabecera de la tabla; por debajo (tarjetas) va delante del título. */}
              <div className="flex items-center gap-2">
                {puedeDesmarcar && (
                  <span className="inline-flex h-8 w-8 flex-none items-center justify-center lg:hidden">
                    <input type="checkbox" className="size-4 accent-[var(--kit-azul)]" checked={marcadosG.length === docsG.length}
                      aria-label={`Seleccionar los ${docsG.length} documentos de ${g.proveedorNombre}`}
                      onChange={() => marcar(llavesG, marcadosG.length !== docsG.length)} />
                  </span>
                )}
                <h3 id={`${idGrupo}-titulo`} className={`m-0 min-w-0 text-sm font-semibold ${TINTA_1}`}>
                  {g.proveedorNombre} · {plural(docsG.length, 'documento', 'documentos')}
                </h3>
              </div>
              <div className="mt-2">
                <InlineAlert tono={pendientesG ? 'warn' : 'ok'} vivo={false}>
                  <p className="m-0">
                    {pendientesG ? textoConflicto(pendientesG, g.proveedorNombre, principal, sinPropios) : textoResuelto(g.ots, mensajeros)}
                  </p>
                </InlineAlert>
              </div>
              {conSelectores && (
                <div className="mt-3">
                  <label htmlFor={`${idGrupo}-select`} className={ROTULO}>
                    Elegir mensajero de {g.proveedorNombre} para {marcadosG.length === 1 ? 'el marcado' : `los ${marcadosG.length} marcados`}
                  </label>
                  <select id={`${idGrupo}-select`} className={`${flitInp} max-w-[26rem]`} value={valorGrupo} disabled={ocupado}
                    onChange={(e) => { if (e.target.value) elegirOt(g.ots.map((o) => o.par), Number(e.target.value)); }}>
                    <option value="">{comunes.length > 1 ? 'Varios mensajeros' : 'Elija un mensajero'}</option>
                    {propios(g.proveedorId).map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
                  </select>
                </div>
              )}
              {idAyuda && (
                <p id={idAyuda} className={`mb-0 mt-3 text-xs ${TINTA_2}`}>
                  Cada OT va con un solo mensajero: al elegirlo en una fila, cambia en todas las filas de esa OT.
                </p>
              )}
              <div className="mt-3">
                <DataTable ariaLabel={`Documentos de ${g.proveedorNombre}`} filas={docsG} columnas={columnas(g.proveedorId, idAyuda)}
                  getKey={llaveDe} filaMarcada={(d) => !desmarcados.has(llaveDe(d))}
                  seleccion={puedeDesmarcar ? {
                    seleccionados: new Set(llavesG.filter((k) => !desmarcados.has(k))),
                    onCambio: (sig) => {
                      marcar(llavesG.filter((k) => sig.has(k) && desmarcados.has(k)), true);
                      marcar(llavesG.filter((k) => !sig.has(k) && !desmarcados.has(k)), false);
                    },
                    etiquetaFila: (k) => {
                      const d = docsG.find((x) => llaveDe(x) === k);
                      return d ? `Seleccionar ${objetoDoc(d)}` : 'Seleccionar fila';
                    },
                  } : undefined} />
              </div>
            </section>
          );
        })}

        {enviar && (
          <DocumentosDelEnvio ots={ots} catalogo={catalogo} desmarcados={desmarcados} sumados={sumados} ocupado={ocupado}
            abierto={verDocumentos} onToggle={() => setVerDocumentos((v) => !v)} onMarcar={marcar}
            onSumar={(llaves) => { if (llaves.length) setSumados((prev) => new Set([...prev, ...llaves])); }} />
        )}
      </>
    );
  };

  const intro = enviar
    ? `Van ${plural(marcadosTotal, 'documento', 'documentos')} de ${plural(nOts, 'OT', 'OT')}. Lo que no está marcado sigue pendiente para la siguiente recogida.`
    : `Lleva ${plural(marcadosTotal, 'documento', 'documentos')} de ${plural(nOts, 'OT', 'OT')}. Puede cambiar el mensajero mientras no haya empezado la recogida${
      puedeDesmarcar ? '; lo que desmarque vuelve a pendientes.' : '.'}`;
  const listo = carga.estado === 'listo' && resumen.listo;
  const pie = carga.estado !== 'listo' ? '' : resumen.motivo || resumen.salida;

  return (
    <FlitModal wide title={enviar ? 'Mandar a recoger' : 'Cambiar mensajero'} icono="empresas" antetitulo={antetitulo}
      onClose={onCerrar} cierreBloqueado={ocupado} restoreFocusRef={restoreFocusRef}>
      <p className={`m-0 text-sm ${TINTA_2}`}>{intro}</p>
      {error && <div className="mt-3"><InlineAlert tono="danger"><p className="m-0">{error}</p></InlineAlert></div>}
      {cuerpo()}

      {/* Pie fijo (D-UX-4, N8): el conteo y el motivo del botón deshabilitado se ven siempre. */}
      <div className="sticky bottom-0 z-[2] -mx-6 -mb-6 mt-4 border-t border-[color:var(--color-border)] bg-[color:var(--color-surface-elevated)] px-6 pb-4 pt-3 max-sm:-mx-4 max-sm:-mb-4 max-sm:px-4 max-sm:pb-3">
        <p id={`${id}-resumen`} className={`m-0 min-h-5 text-sm ${resumen.motivo ? `font-semibold ${TINTA_1}` : TINTA_2}`} aria-live="polite"
          data-testid="pie-envio">
          {pie}
        </p>
        <div className="mt-3 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" className={`${flitBtnSecondary} w-full sm:w-auto`} disabled={ocupado} onClick={onCerrar}>Cancelar</button>
          <button type="button" className={`${flitBtnPrimary} w-full sm:w-auto`} disabled={ocupado || !listo}
            aria-busy={ocupado || undefined} aria-describedby={`${id}-resumen`}
            onClick={() => onConfirmar({ ots, mensajeros, sel })}>
            {ocupado ? (enviar ? 'Mandando…' : 'Guardando…') : enviar ? `Mandar a recoger (${marcadosTotal})` : 'Guardar cambios'}
          </button>
        </div>
      </div>
    </FlitModal>
  );
}
