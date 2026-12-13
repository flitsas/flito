// Épica #15021, B3U-b — «Recibir por correo» (UX §4 F2 y §6; `POST …/flit/recepciones/correo`, G3). Transportadora
// obligatoria y guía opcional para todo el envío; un costo por compañía. Los documentos marcados llegan agrupados por
// compañía y se pueden desmarcar aquí. Con sesión: sin firma. Todo o nada: ante un 409/422 el modal dice qué pasó en
// palabras de negocio, desmarca lo afectado (las llaves vienen en `detalle`) y deja confirmar de nuevo. Las placas salen
// de lo que hay en pantalla: el error solo trae llaves. El 422 de proveedor no trae `detalle`: la compañía sale de la
// recepción cuando la lista recargada la trae sin proveedor (`companiasSinProveedor`), con su chip.
import { useEffect, useId, useRef, useState } from 'react';
import {
  LIMITES_TRAMOS_FLIT, type DocumentoPorCorreoDto, type RecepcionCorreoCuerpo, type RecepcionDto,
} from '@operaciones/shared-types';
import FlitModal from '../../../flit/FlitModal';
import InlineAlert from '../../../flit/InlineAlert';
import Placa, { formatoPlaca } from '../../../flit/Placa';
import StatusChip from '../../../flit/StatusChip';
import { flitBtnPrimary, flitBtnSecondary } from '../../../flit/flitPageKit';
import { crearClaveIdempotente, errorFlit, recibirPorCorreo } from '../../../../lib/logisticaTramosApi';
import { NOMBRE_DOCUMENTO, llaveDe, llaveDocumento, plural } from '../../../../lib/recogidaHoy';
import { parsearPesos, textoCampoInvalido, textoSinProveedorCorreo } from '../../../../lib/tramos';
import { Botonera, TINTA_1, TINTA_2 } from '../hoy/piezasHoy';
import { Campo, useErrorDeCampo, useFocoAlPrimerInvalido } from '../piezasTramos';
import { claveCorreo } from './CorreoEnCamino';

const L = LIMITES_TRAMOS_FLIT;
const CHIP: Record<string, string> = { DOCUMENTO_EN_OT: 'En una OT abierta', DOCUMENTO_NO_PENDIENTE: 'Ya no está pendiente' };
const COSTO = /^porCompania\.(\d+)\.costo$/;

export default function ModalRecepcionCorreo({ docs, companiasSinProveedor, onCerrar, onRecibido, onListaVieja }: {
  docs: DocumentoPorCorreoDto[];
  /**
   * Las compañías que la ÚLTIMA lectura de la lista trae sin proveedor de logística. Tras el 422
   * `PROVEEDOR_LOGISTICA_REQUERIDO` (sin `detalle`) la etapa recarga y la compañía llega por aquí: sale de la recepción
   * con su chip «Bloqueado · sin proveedor» y se puede confirmar el resto (UX F2), sin volver a mandarla.
   */
  companiasSinProveedor: ReadonlySet<number>;
  onCerrar: () => void;
  onRecibido: (r: RecepcionDto) => void;
  /** Lo que se ve quedó viejo: la etapa recarga su lista (el modal conserva lo suyo). */
  onListaVieja: () => void;
}) {
  const [transportadora, setTransportadora] = useState('');
  const [guia, setGuia] = useState('');
  const [costos, setCostos] = useState<Record<number, string>>({});
  const [fuera, setFuera] = useState<ReadonlySet<string>>(() => new Set());
  const [problemas, setProblemas] = useState<ReadonlyMap<string, string>>(() => new Map());
  const [intento, setIntento] = useState(false);
  const [foco, setFoco] = useState(0);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<{ titulo: string; texto: string; codigo: string | null } | null>(null);
  const errores = useErrorDeCampo();
  const clave = useRef(crearClaveIdempotente());
  const cuerpoRef = useRef<HTMLDivElement>(null);
  const vivo = useRef(true);
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);
  useFocoAlPrimerInvalido(cuerpoRef, foco);
  const idBase = useId();

  const companias = [...new Map(docs.map((d) => [d.compania.id, d.compania])).values()];
  const sinProveedor = (companiaId: number) => companiasSinProveedor.has(companiaId);
  const dentro = docs.filter((d) => !fuera.has(claveCorreo(d)) && !sinProveedor(d.compania.id));
  const companiasDentro = companias.filter((c) => dentro.some((d) => d.compania.id === c.id));
  const ciasSinProveedor = companias.filter((c) => sinProveedor(c.id));
  const textoAviso = aviso?.codigo === 'PROVEEDOR_LOGISTICA_REQUERIDO' && ciasSinProveedor.length > 0
    ? textoSinProveedorCorreo(ciasSinProveedor.map((c) => c.nombre), dentro.length > 0)
    : aviso?.texto;
  const trans = transportadora.trim();
  const errTransportadora = intento && (trans.length < L.transportadora.min)
    ? 'Escriba la transportadora que trajo el envío.'
    : errores.de('transportadora');
  const errGuia = errores.de('guia');
  const errCosto = (companiaId: number) => {
    const i = companiasDentro.findIndex((c) => c.id === companiaId);
    if (i < 0) return undefined;
    if (intento && parsearPesos(costos[companiaId] ?? '') === null) return textoCampoInvalido('porCompania.0.costo', 'correo');
    return errores.de(`porCompania.${i}.costo`);
  };
  /** Lo que este diálogo pinta bajo un campo; el error de otro (`documentoIds`, `porCompania.0.documentos`…) va como aviso. */
  const pintado = (campo: string) => {
    if (campo === 'transportadora' || campo === 'guia') return true;
    const m = COSTO.exec(campo);
    return !!m && Number(m[1]) < companiasDentro.length;
  };
  const valido = trans.length >= L.transportadora.min
    && companiasDentro.every((c) => parsearPesos(costos[c.id] ?? '') !== null);
  const excede = dentro.length > L.llavesPorCorreo
    ? `Puede recibir hasta ${L.llavesPorCorreo} documentos por envío: desmarque algunos y confirme el resto.`
    : companiasDentro.length > L.companiasPorCorreo
      ? `Puede recibir documentos de hasta ${L.companiasPorCorreo} compañías por envío: desmarque algunas y confirme el resto.`
      : null;

  const placaDeLlave = (l: { tramiteId: string; tipoDocumento: DocumentoPorCorreoDto['llave']['tipoDocumento'] }) => {
    const d = docs.find((x) => llaveDe(x.llave) === llaveDe(l));
    return d ? formatoPlaca(d.placa) : undefined;
  };

  const confirmar = async () => {
    setIntento(true);
    errores.limpiar();
    if (!valido || dentro.length === 0 || excede) { setFoco((f) => f + 1); return; }
    const cuerpo: RecepcionCorreoCuerpo = {
      transportadora: trans,
      ...(guia.trim() ? { guia: guia.trim() } : {}),
      porCompania: companiasDentro.map((c) => ({
        companiaId: c.id,
        costo: parsearPesos(costos[c.id] ?? '') ?? 0,
        documentos: dentro.filter((d) => d.compania.id === c.id).map((d) => llaveDocumento(d.llave)),
      })),
    };
    const k = clave.current.para(cuerpo);
    setOcupado(true);
    setAviso(null);
    try {
      const r = await recibirPorCorreo(cuerpo, k);
      clave.current.olvidar();
      onRecibido(r);
    } catch (e) {
      const err = errorFlit(e, 'correo', { placaDeLlave });
      if (!err.reintentable) clave.current.olvidar();
      if (!vivo.current) return;
      if (err.llaves.length > 0) {
        const quitadas = err.llaves.map(llaveDe);
        setFuera((f) => new Set([...f, ...quitadas]));
        const chip = (err.codigo && CHIP[err.codigo]) || 'Ya no se puede recibir';
        setProblemas((p) => new Map([...p, ...quitadas.map((q) => [q, chip] as const)]));
      }
      if (err.campo && pintado(err.campo)) { errores.poner({ campo: err.campo, texto: err.texto }); setFoco((f) => f + 1); }
      else setAviso({ titulo: err.titulo, texto: err.texto, codigo: err.codigo });
      if (err.recargar) onListaVieja();
    } finally {
      if (vivo.current) setOcupado(false);
    }
  };
  const alternar = (k: string) => {
    setFuera((f) => {
      const n = new Set(f);
      if (n.has(k)) n.delete(k); else n.add(k);
      return n;
    });
    // Marcar o desmarcar mueve el índice de cada compañía en `porCompania`: un error de costo ya no apuntaría a la suya.
    errores.quitar((c) => COSTO.test(c));
  };

  return (
    <FlitModal title="Recibir por correo" wide onClose={onCerrar} cierreBloqueado={ocupado}
      antetitulo={`${plural(dentro.length, 'documento', 'documentos')} · ${plural(companiasDentro.length, 'compañía', 'compañías')}`}>
      <div ref={cuerpoRef}>
        {(aviso || excede) && (
          <div className="mb-4">
            <InlineAlert tono="danger" titulo={aviso?.titulo ?? 'No se recibió nada.'}>
              <p className="m-0">{textoAviso ?? excede}</p>
            </InlineAlert>
          </div>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Campo label="Transportadora" obligatorio valor={transportadora} disabled={ocupado}
            onCambio={(v) => { setTransportadora(v); errores.quitar('transportadora'); }}
            maxLength={L.transportadora.max} placeholder="Ej.: Mensajería Exprés" error={errTransportadora} />
          <Campo label="Número de guía" opcional valor={guia} disabled={ocupado} maxLength={L.guia.max} error={errGuia}
            onCambio={(v) => { setGuia(v); errores.quitar('guia'); }} />
        </div>

        {companias.map((c) => {
          const suyos = docs.filter((d) => d.compania.id === c.id);
          const bloqueada = sinProveedor(c.id);
          const nDentro = bloqueada ? 0 : suyos.filter((d) => !fuera.has(claveCorreo(d))).length;
          const indice = companiasDentro.findIndex((x) => x.id === c.id);
          const tituloId = `${idBase}-${c.id}`;
          return (
            <section key={c.id} aria-labelledby={tituloId} className="mt-4 rounded-[9px] border border-[color:var(--color-border)]">
              <h3 id={tituloId} className={`m-0 border-b border-[color:var(--color-divider)] px-3 py-2 text-sm font-semibold ${TINTA_1}`}>
                {c.nombre} <span className={`font-normal ${TINTA_2}`}>· {plural(nDentro, 'documento', 'documentos')}</span>
              </h3>
              <ul className="m-0 list-none p-0">
                {suyos.map((d) => {
                  const k = claveCorreo(d);
                  const idCheck = `${idBase}-${k}`;
                  const problema = bloqueada ? 'Bloqueado · sin proveedor' : problemas.get(k);
                  return (
                    <li key={k} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[color:var(--color-divider)] px-3 py-2 text-sm">
                      <input id={idCheck} type="checkbox" checked={!bloqueada && !fuera.has(k)} disabled={ocupado || bloqueada}
                        onChange={() => alternar(k)} className="flit-focus h-4 w-4 shrink-0 accent-[var(--kit-azul)]" />
                      <label htmlFor={idCheck} className="flex min-w-[14rem] flex-1 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1">
                        <Placa placa={d.placa} />
                        <span className="min-w-[9rem] flex-1">
                          <span className={`block ${TINTA_1}`}>{NOMBRE_DOCUMENTO[d.llave.tipoDocumento]}</span>
                          <span className={`block text-xs ${TINTA_2}`}>{d.tipoTramite} · Trámite {d.idFlit}</span>
                        </span>
                      </label>
                      {problema && <StatusChip tone="danger">{problema}</StatusChip>}
                    </li>
                  );
                })}
              </ul>
              <div className="px-3 py-3">
                <Campo label={<>Costo del envío<span className="sr-only"> de {c.nombre}</span></>} obligatorio={nDentro > 0}
                  // La compañía bloqueada no vuelve a esta recepción: su costo no se cobra, así que no se queda a la vista.
                  prefijo="$" inputMode="decimal" valor={bloqueada ? '' : (costos[c.id] ?? '')} disabled={ocupado || nDentro === 0}
                  onCambio={(v) => { setCostos((x) => ({ ...x, [c.id]: v })); errores.quitar(`porCompania.${indice}.costo`); }}
                  error={errCosto(c.id)}
                  ayuda={bloqueada
                    ? 'Sin proveedor de logística: esta compañía no entra en la recepción hasta que se le asigne uno en Parametrización.'
                    : nDentro === 0
                      ? 'Sin documentos marcados: esta compañía no entra en la recepción.'
                      : 'Lo que cobró la transportadora por los documentos de esta compañía. Se le cobra a la compañía.'} />
              </div>
            </section>
          );
        })}

        <p className={`mb-0 mt-4 text-sm ${TINTA_2}`}>
          Quedan en FLIT, cada compañía con su costo. Queda registrado con su usuario y la hora; no hace falta firma.
        </p>
        <Botonera>
          <button type="button" className={`${flitBtnSecondary} w-full sm:w-auto`} disabled={ocupado} onClick={onCerrar}>Cancelar</button>
          <button type="button" className={`${flitBtnPrimary} w-full sm:w-auto`} disabled={ocupado || dentro.length === 0}
            aria-busy={ocupado || undefined} onClick={() => void confirmar()}>
            {ocupado ? 'Recibiendo…' : `Recibir ${plural(dentro.length, 'documento', 'documentos')}`}
          </button>
        </Botonera>
      </div>
    </FlitModal>
  );
}
