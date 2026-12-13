// «Recibir por correo» (Épica #15021, B3U). DESCARTABLE: no es producto.
// Destino: components/flito/logistica/en-camino/ModalRecepcionCorreo.tsx (`POST …/flit/recepciones/correo`,
// `RecepcionCorreoCuerpo { transportadora, guia?, porCompania: [{ companiaId, costo, documentos }] }`).
// Transportadora obligatoria y guía opcional para todo el envío; un costo por compañía (decisión 16). Los documentos
// marcados en «Llegan por correo» llegan agrupados por compañía y se pueden desmarcar aquí. Con sesión: sin firma.
// El servidor rechaza todo (409/422): la modal dice qué pasó en lenguaje de negocio, desmarca lo afectado y deja
// confirmar de nuevo. Los nombres salen de lo que hay en pantalla: el error solo trae ids.
import { useId, useState } from 'react';
import FlitModal from '@/components/flit/FlitModal';
import InlineAlert from '@/components/flit/InlineAlert';
import Placa, { formatoPlaca } from '@/components/flit/Placa';
import StatusChip from '@/components/flit/StatusChip';
import { flitBtnPrimary, flitBtnSecondary } from '@/components/flit/flitPageKit';
import { Botonera, Campo, TINTA_1, TINTA_2 } from './piezas';
import { compania, nombreDoc, plural, type DocCorreo } from './mocks';

/** 409 `DocumentoNoPendienteError` (`no_pendiente`) · 409 `DocumentoEnOtError` (`en_ot`) · 422 `ProveedorLogisticaRequeridoError`. */
export interface ErrorCorreo { tipo: 'no_pendiente' | 'en_ot' | 'sin_proveedor'; ids: string[] }
export interface InicialCorreo {
  transportadora?: string; guia?: string; costos?: Record<string, string>; intento?: boolean; error?: ErrorCorreo;
}

const CHIP: Record<ErrorCorreo['tipo'], string> = {
  no_pendiente: 'Ya no está pendiente',
  en_ot: 'En una OT abierta',
  sin_proveedor: 'Compañía sin proveedor',
};

function textoError(e: ErrorCorreo, docs: DocCorreo[]): string {
  const afectados = docs.filter((d) => e.ids.includes(d.id));
  const placas = afectados.map((d) => formatoPlaca(d.placa)).join(', ');
  const uno = afectados.length === 1;
  if (e.tipo === 'en_ot') {
    return `${placas} ${uno ? 'entró' : 'entraron'} en una recogida que sigue abierta: espere a que el mensajero cierre esa OT o libérela en «Hoy». ${uno ? 'Lo quitamos' : 'Los quitamos'} de esta recepción; revise y vuelva a confirmar.`;
  }
  if (e.tipo === 'no_pendiente') {
    return `${placas} ya no ${uno ? 'está pendiente' : 'están pendientes'}: ${uno ? 'lo recogió' : 'los recogió'} un mensajero o ya avanzó. ${uno ? 'Lo quitamos' : 'Los quitamos'} de esta recepción; revise y vuelva a confirmar.`;
  }
  const nombre = compania(afectados[0]?.compania ?? '').nombre;
  return `${nombre} no tiene proveedor de logística: asígnele uno en Parametrización para recibir sus documentos. La quitamos de esta recepción; puede confirmar el resto.`;
}

export default function ModalRecepcionCorreo({ docs, inicial, onCerrar, onRecibido }: {
  docs: DocCorreo[]; inicial: InicialCorreo; onCerrar: () => void; onRecibido: (ids: string[]) => void;
}) {
  const [transportadora, setTransportadora] = useState(inicial.transportadora ?? '');
  const [guia, setGuia] = useState(inicial.guia ?? '');
  const [costos, setCostos] = useState<Record<string, string>>(inicial.costos ?? {});
  const [fuera, setFuera] = useState<Set<string>>(() => new Set(inicial.error?.ids ?? []));
  const [intento, setIntento] = useState(inicial.intento ?? false);
  const [error] = useState<ErrorCorreo | null>(inicial.error ?? null);
  const [ocupado, setOcupado] = useState(false);
  const idBase = useId();

  const companias = [...new Set(docs.map((d) => d.compania))];
  const dentro = docs.filter((d) => !fuera.has(d.id));
  const companiasDentro = companias.filter((c) => dentro.some((d) => d.compania === c));
  const errTransportadora = intento && !transportadora.trim() ? 'Escriba la transportadora que trajo el envío.' : undefined;
  const errCosto = (c: string) => (intento && companiasDentro.includes(c) && !(costos[c] ?? '').trim()
    ? 'Escriba el costo del envío de esta compañía. Si no tuvo costo, escriba 0.' : undefined);
  const valido = !!transportadora.trim() && companiasDentro.every((c) => (costos[c] ?? '').trim());

  const confirmar = () => {
    setIntento(true);
    if (!valido || dentro.length === 0) return;
    setOcupado(true);
    window.setTimeout(() => onRecibido(dentro.map((d) => d.id)), 900);
  };
  const alternar = (id: string) => setFuera((f) => { const n = new Set(f); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <FlitModal title="Recibir por correo" antetitulo={`${plural(dentro.length, 'documento', 'documentos')} · ${plural(companiasDentro.length, 'compañía', 'compañías')}`}
      onClose={onCerrar} cierreBloqueado={ocupado} wide>
      {error && (
        <div className="mb-4">
          <InlineAlert tono="danger" titulo="No se recibió nada.">
            <p className="m-0">{textoError(error, docs)}</p>
          </InlineAlert>
        </div>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Campo label="Transportadora" obligatorio valor={transportadora} onCambio={setTransportadora} disabled={ocupado}
          placeholder="Ej.: Mensajería Exprés Demo" error={errTransportadora} />
        <Campo label="Número de guía" opcional valor={guia} onCambio={setGuia} disabled={ocupado} />
      </div>

      {companias.map((c) => {
        const suyos = docs.filter((d) => d.compania === c);
        const nDentro = suyos.filter((d) => !fuera.has(d.id)).length;
        const tituloId = `${idBase}-${c}`;
        return (
          <section key={c} aria-labelledby={tituloId} className="mt-4 rounded-[9px] border border-[color:var(--color-border)]">
            <h3 id={tituloId} className={`m-0 border-b border-[color:var(--color-divider)] px-3 py-2 text-sm font-semibold ${TINTA_1}`}>
              {compania(c).nombre} <span className={`font-normal ${TINTA_2}`}>· {plural(nDentro, 'documento', 'documentos')}</span>
            </h3>
            <ul className="m-0 list-none p-0">
              {suyos.map((d) => {
                const idCheck = `${idBase}-${d.id}`;
                const problema = error?.ids.includes(d.id);
                return (
                  <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[color:var(--color-divider)] px-3 py-2 text-sm">
                    <input id={idCheck} type="checkbox" checked={!fuera.has(d.id)} disabled={ocupado} onChange={() => alternar(d.id)}
                      className="flit-focus h-4 w-4 shrink-0 accent-[var(--kit-azul)]" />
                    <label htmlFor={idCheck} className="flex min-w-0 flex-1 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1">
                      <Placa placa={d.placa} />
                      <span className="min-w-0 flex-1">
                        <span className={`block ${TINTA_1}`}>{nombreDoc(d.tipo)}</span>
                        <span className={`block text-xs ${TINTA_2}`}>{d.tipoTramite} · Trámite {d.tramite}</span>
                      </span>
                    </label>
                    {problema && error && <StatusChip tone="danger">{CHIP[error.tipo]}</StatusChip>}
                  </li>
                );
              })}
            </ul>
            <div className="px-3 py-3">
              <Campo label={<>Costo del envío<span className="sr-only"> de {compania(c).nombre}</span></>} obligatorio={nDentro > 0}
                prefijo="$" inputMode="numeric" valor={costos[c] ?? ''} disabled={ocupado || nDentro === 0}
                onCambio={(v) => setCostos((x) => ({ ...x, [c]: v }))} error={errCosto(c)}
                ayuda={nDentro === 0 ? 'Sin documentos marcados: esta compañía no entra en la recepción.' : 'Lo que cobró la transportadora por los documentos de esta compañía. Se le cobra a la compañía.'} />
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
          aria-busy={ocupado || undefined} onClick={confirmar}>
          {ocupado ? 'Recibiendo…' : `Recibir ${plural(dentro.length, 'documento', 'documentos')}`}
        </button>
      </Botonera>
    </FlitModal>
  );
}
