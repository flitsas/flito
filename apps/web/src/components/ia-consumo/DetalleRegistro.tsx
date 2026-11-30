// Épica #14548, bloques C1 y C2 — Panel de detalle de una llamada a IA (`Drawer`, spec UX Pantalla 2). Muestra todas
// las columnas del registro (A-11) y NINGÚN texto de prompt ni respuesta: solo sus tamaños. C2: «Ver contenido» abre el
// modal del motivo y, con un 200, el visor. El texto vive solo en el estado `lectura` de este panel: se borra al cerrar
// el visor, al cambiar de llamada o al cerrar el panel (C2-02). El 503 de auditoría deja un aviso persistente aquí.
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import {
  PROCESOS_CONTENIDO_RESTRINGIDO, type IaCapacidades, type IaContenidoRespuesta, type IaRegistroDetalle, type IaRegistroLista,
} from '@operaciones/shared-types';
import Drawer from '../flit/Drawer';
import InlineAlert from '../flit/InlineAlert';
import FlitAcordeon from '../flit/FlitAcordeon';
import { ErrorVista, Vacio } from '../flit/Cargador';
import { Fichas, ListaFila } from '../flit/Bloques';
import { flitBtnSecondarySm } from '../flit/flitPageKit';
import { ApiError } from '../../lib/api';
import {
  ETIQUETA_ORIGEN, ETIQUETA_PROVEEDOR, ETIQUETA_TIPO_TAREA, costo, duracion, fechaHora, hora, iaConsumoApi, legible, miles,
  tamano, usuarioVisible,
} from '../../lib/ia-consumo';
import { ChipResultado } from './TablaRegistros';
import ModalMotivoContenido from './ModalMotivoContenido';
import VisorContenido from './VisorContenido';

/** La lectura del contenido en curso: pidiendo el motivo o mostrando el texto (que solo existe aquí). */
type Lectura = { fase: 'motivo' } | { fase: 'visor'; contenido: IaContenidoRespuesta } | null;

type Vista = { tipo: 'cargando' } | { tipo: 'error' } | { tipo: 'noencontrado' } | { tipo: 'lleno'; detalle: IaRegistroDetalle };

const RESTRINGIDOS: readonly string[] = PROCESOS_CONTENIDO_RESTRINGIDO;
const MONO = 'font-mono text-[0.8125rem] break-all';
const SECUNDARIA = { color: 'var(--color-text-secondary)' };
const nada = <span aria-hidden="true">—</span>;
const oNada = (v: string | number | null | undefined) => (v === null || v === undefined || v === '' ? nada : v);
const mono = (v: string | null | undefined) => (v ? <span className={MONO}>{v}</span> : nada);

function mimeCorto(mime: string): string {
  if (mime === 'application/pdf') return 'PDF';
  const sub = mime.split('/')[1] ?? mime;
  return sub.toUpperCase();
}

export default function DetalleRegistro({ id, onCerrar, restoreFocusRef, capacidades, ventanaMeses }: {
  id: string;
  onCerrar: () => void;
  restoreFocusRef: RefObject<HTMLElement | null>;
  capacidades: IaCapacidades;
  ventanaMeses: number;
}) {
  const [actual, setActual] = useState(id);
  const [vista, setVista] = useState<Vista>({ tipo: 'cargando' });
  const [intento, setIntento] = useState(0);
  const cabeza = useRef<HTMLDivElement>(null);
  const saltar = useRef(false);
  const botonVer = useRef<HTMLButtonElement>(null);
  const [lectura, setLectura] = useState<Lectura>(null);
  const [avisoAuditoria, setAvisoAuditoria] = useState(false);

  useEffect(() => { setActual(id); }, [id]);
  // Otra llamada: ni texto ni aviso de la anterior.
  useEffect(() => { setLectura(null); setAvisoAuditoria(false); }, [actual]);

  useEffect(() => {
    let vivo = true;
    setVista({ tipo: 'cargando' });
    iaConsumoApi.detalle(actual)
      .then((d) => { if (vivo) setVista({ tipo: 'lleno', detalle: d }); })
      .catch((e) => {
        if (!vivo) return;
        setVista(e instanceof ApiError && e.status === 404 ? { tipo: 'noencontrado' } : { tipo: 'error' });
      });
    return () => { vivo = false; };
  }, [actual, intento]);

  // Al cargar una llamada de «Misma operación» el foco vuelve a la cabecera del panel.
  useEffect(() => {
    if (vista.tipo === 'lleno' && saltar.current) { saltar.current = false; cabeza.current?.focus(); }
  }, [vista]);

  const abrirRelacionado = (r: IaRegistroLista) => { saltar.current = true; setActual(r.id); };

  return (
    <Drawer title="Detalle de la llamada" antetitulo="Consumo de IA" onClose={onCerrar} restoreFocusRef={restoreFocusRef}>
      <div className="flex flex-col gap-5" data-ia="detalle" data-vista={vista.tipo}>
        {avisoAuditoria && (
          <InlineAlert tono="danger" titulo="No se mostró el contenido"
            accion={(
              <button type="button" className={`${flitBtnSecondarySm} flit-focus`} onClick={() => setAvisoAuditoria(false)}>
                Cerrar el aviso
              </button>
            )}>
            No pudimos registrar el acceso a datos personales, así que no mostramos la información. Intenta de nuevo en un momento.
          </InlineAlert>
        )}
        {vista.tipo === 'cargando' && (
          <div role="status" aria-busy="true" className="flex flex-col gap-3">
            <span className="sr-only">Cargando el detalle…</span>
            <div className="kit-esqueleto h-6 w-36" aria-hidden="true" />
            <div className="kit-esqueleto h-4 w-48" aria-hidden="true" />
            <div className="kit-esqueleto h-4 w-56" aria-hidden="true" />
            <div className="kit-esqueleto h-40" aria-hidden="true" />
            <div className="kit-esqueleto h-32" aria-hidden="true" />
            <div className="kit-esqueleto h-28" aria-hidden="true" />
          </div>
        )}
        {vista.tipo === 'error' && (
          <ErrorVista texto="No pudimos cargar el detalle de esta llamada. Vuelve a intentarlo." onReintentar={() => setIntento((n) => n + 1)} />
        )}
        {vista.tipo === 'noencontrado' && (
          <Vacio icono="buscar" texto="No encontramos ese registro."
            detalle={`Puede haber salido de la ventana de consulta de los últimos ${ventanaMeses} meses.`}
            accion={<button type="button" className={`${flitBtnSecondarySm} flit-focus`} onClick={onCerrar}>Cerrar</button>} />
        )}
        {vista.tipo === 'lleno' && (
          <Cuerpo d={vista.detalle} capacidades={capacidades} cabeza={cabeza} onAbrir={abrirRelacionado}
            botonVer={botonVer} onVerContenido={() => setLectura({ fase: 'motivo' })} />
        )}
      </div>
      {vista.tipo === 'lleno' && lectura?.fase === 'motivo' && (
        <ModalMotivoContenido registroId={vista.detalle.id} restoreFocusRef={botonVer}
          onCerrar={() => setLectura(null)}
          onContenido={(contenido) => { setAvisoAuditoria(false); setLectura({ fase: 'visor', contenido }); }}
          onAuditoria={() => { setLectura(null); setAvisoAuditoria(true); }} />
      )}
      {vista.tipo === 'lleno' && lectura?.fase === 'visor' && (
        <VisorContenido detalle={vista.detalle} contenido={lectura.contenido} restoreFocusRef={botonVer}
          onCerrar={() => setLectura(null)} />
      )}
    </Drawer>
  );
}

function Seccion({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="m-0 text-[0.75rem] font-semibold uppercase tracking-wide" style={{ color: 'var(--color-text-primary)' }}>{titulo}</h3>
      {children}
    </section>
  );
}

function BloqueError({ codigo, mensaje }: { codigo: string | null; mensaje: string | null }) {
  const [completo, setCompleto] = useState(false);
  const largo = (mensaje?.length ?? 0) > 320 || (mensaje?.split('\n').length ?? 0) > 6;
  return (
    <InlineAlert tono="danger" titulo={codigo ?? 'Error'}>
      {mensaje && (
        <>
          <p className={`m-0 whitespace-pre-wrap break-words${largo && !completo ? ' line-clamp-6' : ''}`}>{mensaje}</p>
          {largo && (
            <button type="button" className={`${flitBtnSecondarySm} flit-focus mt-2`} aria-expanded={completo}
              onClick={() => setCompleto((v) => !v)}>
              {completo ? 'Ver menos' : 'Ver completo'}
            </button>
          )}
        </>
      )}
    </InlineAlert>
  );
}

function Cuerpo({ d, capacidades, cabeza, onAbrir, botonVer, onVerContenido }: {
  d: IaRegistroDetalle; capacidades: IaCapacidades; cabeza: RefObject<HTMLDivElement>; onAbrir: (r: IaRegistroLista) => void;
  botonVer: RefObject<HTMLButtonElement>; onVerContenido: () => void;
}) {
  const [traza, setTraza] = useState(false);
  const [meta, setMeta] = useState(false);
  const usuario = usuarioVisible(d.usuarioLogin, d.origen);
  const costoTxt = costo(d.costoUsdEstimado, 6);
  const archivo = d.archivoMime
    ? [mimeCorto(d.archivoMime), d.archivoBytes !== null ? tamano(d.archivoBytes) : null, d.archivoPaginas !== null ? `${d.archivoPaginas} p.` : null]
      .filter(Boolean).join(' · ')
    : null;
  const restringido = RESTRINGIDOS.includes(d.proceso);
  const conError = d.resultado !== 'exito' && Boolean(d.errorCodigo || d.errorMensaje);

  return (
    <>
      <div ref={cabeza} tabIndex={-1} className="flit-focus flex flex-col gap-1 rounded-[6px]">
        <div><ChipResultado resultado={d.resultado} /></div>
        <p className="m-0">{fechaHora(d.fechaInicio, true)}</p>
        <p className={`m-0 ${MONO}`}>{d.proceso} · {d.modulo}</p>
      </div>

      {conError && <BloqueError codigo={d.errorCodigo} mensaje={d.errorMensaje} />}

      <Seccion titulo="Llamada">
        <Fichas items={[
          { etiqueta: 'Proveedor', valor: legible(ETIQUETA_PROVEEDOR, d.proveedor) },
          { etiqueta: 'Modelo solicitado', valor: mono(d.modeloSolicitado) },
          { etiqueta: 'Modelo que respondió', valor: mono(d.modeloRespondido) },
          { etiqueta: 'Tipo de tarea', valor: legible(ETIQUETA_TIPO_TAREA, d.tipoTarea) },
          { etiqueta: 'Origen', valor: legible(ETIQUETA_ORIGEN, d.origen) },
          { etiqueta: 'Usuario', valor: usuario.esLogin ? <span className="break-all">{usuario.texto}</span> : usuario.texto },
          { etiqueta: 'Inicio · Fin', valor: `${hora(d.fechaInicio)} · ${hora(d.fechaFin)}` },
          { etiqueta: 'Duración', valor: duracion(d.latenciaMs) },
          { etiqueta: 'Código HTTP', valor: d.httpStatus },
          { etiqueta: 'Motivo de fin', valor: mono(d.stopReason) },
        ]} />
      </Seccion>

      <Seccion titulo="Consumo">
        <Fichas items={[
          { etiqueta: 'Tokens de entrada', valor: miles(d.tokensEntrada) },
          { etiqueta: 'Tokens de salida', valor: miles(d.tokensSalida) },
          { etiqueta: 'Caché (lectura)', valor: miles(d.tokensCacheLectura) },
          { etiqueta: 'Caché (escritura)', valor: miles(d.tokensCacheEscritura) },
          { etiqueta: 'Máx. de tokens', valor: oNada(d.maxTokens === null ? null : miles(d.maxTokens)) },
          {
            etiqueta: 'Costo estimado',
            valor: costoTxt === null ? <>{nada} <span style={SECUNDARIA}>sin costo calculado</span></> : `${costoTxt} USD`,
          },
        ]} />
      </Seccion>

      <Seccion titulo="Contexto">
        <Fichas items={[
          { etiqueta: 'Placa', valor: mono(d.placa) },
          { etiqueta: 'Entidad', valor: d.entidadTipo || d.entidadId ? mono([d.entidadTipo, d.entidadId].filter(Boolean).join(' · ')) : nada },
          { etiqueta: 'Archivo', valor: oNada(archivo) },
          { etiqueta: 'Prompt', valor: d.promptCodigo || d.promptVersion ? mono([d.promptCodigo, d.promptVersion].filter(Boolean).join(' · ')) : nada },
        ]} />
      </Seccion>

      {capacidades.verContenido && (
        <Seccion titulo="Contenido">
          <div className="flex flex-col gap-2 text-sm" data-ia="contenido">
            {restringido && (
              <p className="m-0">El contenido de este tipo de consulta no se muestra desde aquí, por política de datos personales.</p>
            )}
            {!restringido && !d.tieneContenido && <p className="m-0">Esta llamada no tiene contenido guardado.</p>}
            {!restringido && d.tieneContenido && (
              <>
                <p className="m-0">Prompt {tamano(d.bytesPrompt)} · Respuesta {tamano(d.bytesRespuesta)}</p>
                {d.posiblementeRecortado && (
                  <p className="m-0" style={SECUNDARIA}>Puede estar recortado: el registro guarda hasta 64 KB por texto.</p>
                )}
                <p className="m-0" style={SECUNDARIA}>Para verlo te pediremos un motivo; el acceso queda registrado.</p>
                <div>
                  <button ref={botonVer} type="button" className={`${flitBtnSecondarySm} flit-focus w-full justify-center sm:w-auto`}
                    onClick={onVerContenido}>
                    Ver contenido
                  </button>
                </div>
              </>
            )}
          </div>
        </Seccion>
      )}

      <div className="flex flex-col gap-3">
        <FlitAcordeon titulo="Trazabilidad" nivel={3} abierto={traza} onToggle={() => setTraza((v) => !v)}>
          <Fichas items={[
            { etiqueta: 'Id', valor: mono(d.id) },
            { etiqueta: 'Correlación', valor: mono(d.correlacionId) },
            { etiqueta: 'Intento', valor: d.intento },
            { etiqueta: 'Pasada', valor: d.pasada },
            { etiqueta: 'Aplicativo', valor: mono(d.aplicativo) },
            { etiqueta: 'Servicio', valor: mono(d.servicio) },
            { etiqueta: 'Ambiente', valor: mono(d.ambiente) },
            { etiqueta: 'Tenant', valor: mono(d.tenantId) },
            { etiqueta: 'Id de respuesta del proveedor', valor: mono(d.idRespuestaProveedor) },
            { etiqueta: 'Hash del prompt', valor: mono(d.promptHash) },
            { etiqueta: 'SHA-256 del archivo', valor: mono(d.archivoSha256) },
          ]} />
        </FlitAcordeon>
        <FlitAcordeon titulo="Metadatos" nivel={3} abierto={meta} onToggle={() => setMeta((v) => !v)}>
          <Metadatos d={d} conExportar={capacidades.exportar} />
        </FlitAcordeon>
      </div>

      {d.relacionados.length > 0 && (
        <Seccion titulo={`Misma operación (${d.relacionados.length})`}>
          <ListaFila filas={d.relacionados.map((r) => ({
            id: r.id,
            titulo: <span className={MONO}>{r.proceso}</span>,
            detalle: hora(r.fechaInicio),
            extra: <ChipResultado resultado={r.resultado} />,
            accion: (
              <button type="button" className={`${flitBtnSecondarySm} flit-focus`}
                aria-label={`Ver la llamada de las ${hora(r.fechaInicio)}, ${r.proceso}`} onClick={() => onAbrir(r)}>
                Ver
              </button>
            ),
          }))} />
          {d.relacionados.length >= 20 && <p className="nota m-0">Se muestran hasta 20.</p>}
        </Seccion>
      )}
    </>
  );
}

function Metadatos({ d, conExportar }: { d: IaRegistroDetalle; conExportar: boolean }) {
  if (d.metadatos) {
    return (
      <pre className={`m-0 max-h-80 overflow-auto whitespace-pre-wrap rounded-[9px] p-3 ${MONO}`} style={{ background: 'var(--kit-hover)' }}>
        {JSON.stringify(d.metadatos, null, 2)}
      </pre>
    );
  }
  if (d.metadatosBytes && d.metadatosBytes > 0) {
    return (
      <p className="m-0 text-sm">
        Los metadatos ocupan {tamano(d.metadatosBytes)} y no se muestran aquí.
        {conExportar && ' Están completos en la exportación CSV (hasta 4 KB por celda).'}
      </p>
    );
  }
  return <p className="m-0 text-sm">Sin metadatos.</p>;
}
