// Épica #15021, B3U-b — «Programar entrega» (UX §4 F3 y §8; `POST …/flit/entregas-programadas`, G5 y G6).
// Mensajero obligatorio (los de FLITO y los del proveedor de la compañía, R13; al coordinador, solo los suyos) y la
// dirección de entrega con `SelectorDireccion` (B4-UI: una guardada, otra dirección o sin dirección). Sin tarifa no bloquea (P12, Q5): aviso informativo. Errores en
// palabras de negocio: 422 mensajero no asignable (bajo el select y la lista se recarga en silencio) · 409 documentos
// que ya no están en FLIT o ya tienen una entrega (se quitan y se confirma de nuevo). Al proveedor, sin precio (D4).
import { useEffect, useRef, useState } from 'react';
import type {
  DocumentoEnFlitDto, GrupoEnFlitDto, MensajeroEntregaDto, ProgramarEntregaCuerpo, TrasladoCreadoDto,
} from '@operaciones/shared-types';
import FlitModal from '../../../flit/FlitModal';
import InlineAlert from '../../../flit/InlineAlert';
import { formatoPlaca } from '../../../flit/Placa';
import { toastError } from '../../../flit/ToastFlito';
import { flitBtnPrimary, flitBtnSecondary, flitBtnSecondarySm } from '../../../flit/flitPageKit';
import { crearClaveIdempotente, errorFlit, mensajerosDeEntrega, programarEntrega } from '../../../../lib/logisticaTramosApi';
import { pesos } from '../../../../lib/pesos';
import { plural } from '../../../../lib/recogidaHoy';
import { Botonera, TINTA_1, TINTA_2 } from '../hoy/piezasHoy';
import { Casilla, ChipDias, ListaDocs, SelectMensajero, useErrorDeCampo, useFocoAlPrimerInvalido } from '../piezasTramos';
import SelectorDireccion, { useSelectorDireccion } from '../direcciones/SelectorDireccion';

type Carga = 'cargando' | 'error' | 'ok';

export default function ModalProgramarEntrega({ grupo, docs, esProveedor, onCerrar, onProgramada, onListaVieja }: {
  grupo: GrupoEnFlitDto;
  docs: DocumentoEnFlitDto[];
  esProveedor: boolean;
  onCerrar: () => void;
  /**
   * `aliasGuardado`: la dirección escrita quedó guardada en la libreta con ese alias (cola del toast).
   * `despachadaYa`: el operador marcó «Despachar ahora» y el tramo nació en ruta.
   */
  onProgramada: (r: TrasladoCreadoDto, mensajero: string, documentos: number, aliasGuardado: string | null, despachadaYa: boolean) => void;
  /** Lo que se ve quedó viejo (409, 403, 404): la etapa recarga su lista. */
  onListaVieja: () => void;
}) {
  const cia = grupo.compania;
  const [carga, setCarga] = useState<Carga>('cargando');
  const [mensajeros, setMensajeros] = useState<MensajeroEntregaDto[]>([]);
  const [sel, setSel] = useState('');
  const selector = useSelectorDireccion(cia.id, grupo.direccionFicha);
  /** Default OFF: la entrega queda Por despachar hasta Actas. */
  const [despacharAhora, setDespacharAhora] = useState(false);
  const [fuera, setFuera] = useState<ReadonlySet<string>>(() => new Set());
  const [intento, setIntento] = useState(false);
  const [foco, setFoco] = useState(0);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<{ titulo: string; texto: string } | null>(null);
  const errores = useErrorDeCampo();
  const clave = useRef(crearClaveIdempotente());
  const cuerpoRef = useRef<HTMLDivElement>(null);
  const vivo = useRef(true);
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);
  useFocoAlPrimerInvalido(cuerpoRef, foco);

  /** Silencioso: si falla, la lista ya visible se conserva (tras el 422 de mensajero). */
  const cargarMensajeros = (silencioso = false) => {
    if (!silencioso) setCarga('cargando');
    mensajerosDeEntrega(cia.id)
      .then((r) => { if (vivo.current) { setMensajeros(r.mensajeros); setCarga('ok'); } })
      .catch((e: unknown) => {
        if (!vivo.current || silencioso) return;
        const err = errorFlit(e, 'programar');
        if (err.recargar) {
          toastError(err.texto, undefined, { id: 'programar-mensajeros' });
          onListaVieja();
          onCerrar();
          return;
        }
        setCarga('error');
      });
  };
  const cargarVigente = useRef(cargarMensajeros);
  cargarVigente.current = cargarMensajeros;
  useEffect(() => { cargarVigente.current(); }, [cia.id]);

  const dentro = docs.filter((d) => !fuera.has(d.documentoId));
  const elegido = mensajeros.find((m) => String(m.id) === sel) ?? null;
  const esDireccion = (c: string) => c.startsWith('direccion');
  const errMensajero = errores.de('mensajeroId') ?? (intento && !elegido ? 'Elija el mensajero que lleva la entrega.' : undefined);
  const errDireccion = errores.de(esDireccion) ?? null;
  /** Lo que este diálogo pinta bajo un campo; el error de otro (`documentoIds`, `companiaId`…) va como aviso. */
  const pintado = (c: string) => c === 'mensajeroId' || esDireccion(c);
  const tieneTarifa = !esProveedor && 'tarifaFlitCliente' in grupo;

  const confirmar = async () => {
    setIntento(true);
    errores.limpiar();
    if (!elegido || !selector.valida() || dentro.length === 0) { setFoco((f) => f + 1); return; }
    const alias = selector.aliasGuardado();
    const cuerpo: ProgramarEntregaCuerpo = {
      companiaId: cia.id, documentoIds: dentro.map((d) => d.documentoId), mensajeroId: elegido.id, direccion: selector.cuerpo(),
      ...(despacharAhora ? { despacharAhora: true } : {}),
    };
    const k = clave.current.para(cuerpo);
    setOcupado(true);
    setAviso(null);
    try {
      const r = await programarEntrega(cuerpo, k);
      clave.current.olvidar();
      onProgramada(r, elegido.nombre, dentro.length, alias, despacharAhora);
    } catch (e) {
      if (selector.tomarSoloLectura(e)) { clave.current.olvidar(); return; }
      const err = errorFlit(e, 'programar', {
        mensajero: elegido.nombre,
        placaDeDocumento: (id) => { const d = docs.find((x) => x.documentoId === id); return d ? formatoPlaca(d.placa) : undefined; },
      });
      if (!err.reintentable) clave.current.olvidar();
      if (!vivo.current) return;
      if (err.documentoIds.length > 0) setFuera((f) => new Set([...f, ...err.documentoIds]));
      if (err.codigo === 'MENSAJERO_NO_ASIGNABLE') { setSel(''); cargarMensajeros(true); }
      if (selector.tomarError(err.codigo, err.texto)) setFoco((f) => f + 1);
      else if (err.campo && pintado(err.campo)) { errores.poner({ campo: err.campo, texto: err.texto }); setFoco((f) => f + 1); }
      else setAviso({ titulo: err.titulo, texto: err.texto });
      if (err.recargar) onListaVieja();
    } finally {
      if (vivo.current) setOcupado(false);
    }
  };

  const sinMensajeros = carga === 'ok' && mensajeros.length === 0;
  return (
    <FlitModal title="Programar entrega" wide onClose={onCerrar} cierreBloqueado={ocupado}
      antetitulo={`${cia.nombre} · ${plural(dentro.length, 'documento', 'documentos')}`}>
      <div ref={cuerpoRef}>
        {aviso && (
          <div className="mb-4">
            <InlineAlert tono="danger" titulo={aviso.titulo || undefined}><p className="m-0">{aviso.texto}</p></InlineAlert>
          </div>
        )}
        <ListaDocs etiqueta="Documentos de la entrega"
          docs={dentro.map((d) => ({ ...d, key: d.documentoId }))}
          fin={(d) => <ChipDias dias={d.dias} alerta={d.alerta} />} />

        <div className="mt-4">
          {carga === 'error' ? (
            <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-[color:var(--kit-rojo-texto)]">
              <p className="m-0 flex-1">No se pudieron cargar los mensajeros.</p>
              <button type="button" className={flitBtnSecondarySm} onClick={() => cargarMensajeros()}>Reintentar</button>
            </div>
          ) : sinMensajeros ? (
            <div role="status" className={`rounded-[9px] border border-[color:var(--color-border)] bg-[var(--color-surface-elevated)] px-3 py-3 text-sm ${TINTA_1}`}>
              {esProveedor
                ? <><p className="m-0">Su empresa aún no tiene mensajeros activos.</p><p className="mb-0 mt-1">Pídale a Operaciones de FLITO que cree el usuario.</p></>
                : <><p className="m-0">No hay mensajeros disponibles para esta compañía.</p><p className="mb-0 mt-1">Cree un usuario con rol Mensajero.</p></>}
            </div>
          ) : (
            <SelectMensajero valor={sel} onCambio={(v) => { setSel(v); errores.quitar('mensajeroId'); }} mensajeros={mensajeros}
              agrupar={!esProveedor}
              cargando={carga === 'cargando'} disabled={ocupado} error={errMensajero}
              ayuda={esProveedor
                ? 'Uno de sus mensajeros. La ve en su ruta para pasar a recogerla en FLIT.'
                : 'Del proveedor de la compañía o de FLITO. La ve en su ruta para pasar a recogerla en FLIT.'} />
          )}
        </div>

        <div onChangeCapture={() => errores.quitar(esDireccion)}>
          <SelectorDireccion ctl={selector} companiaNombre={cia.nombre} intento={intento}
            disabled={ocupado} errorServidor={errDireccion} />
        </div>

        {tieneTarifa && (typeof grupo.tarifaFlitCliente === 'number' ? (
          <p className={`mb-0 mt-4 text-sm ${TINTA_2}`}>
            Se cobra la tarifa «Entrega de FLIT a cliente» de la compañía:{' '}
            <strong className={`tabular-nums ${TINTA_1}`}>{pesos(grupo.tarifaFlitCliente)}</strong> por trámite.
          </p>
        ) : (
          <div className="mt-4">
            <InlineAlert tono="info" titulo="Sin tarifa «Entrega de FLIT a cliente»" vivo={false}>
              <p className="m-0">{cia.nombre} no tiene esa tarifa vigente. La entrega se programa igual y el viaje queda «sin tarifa» hasta que Financiera la fije y se aplique.</p>
            </InlineAlert>
          </div>
        ))}

        <div className="mt-4">
          <Casilla checked={despacharAhora} onCambio={setDespacharAhora} disabled={ocupado}
            titulo="Despachar ahora"
            ayuda={esProveedor
              ? 'La entrega queda en ruta de una vez (Entregas › En ruta). Sin marcarla, queda por despachar hasta que FLIT la despache en Actas.'
              : 'La entrega queda en ruta de una vez (Entregas › En ruta). Sin marcarla, queda por despachar hasta que la despache en Actas.'} />
        </div>

        <p className={`mb-0 mt-3 text-sm ${TINTA_2}`}>
          {elegido?.nombre ?? 'El mensajero'} la ve en «Mi ruta» como «Recoger en FLIT y entregar».
          {despacharAhora
            ? ' Con «Despachar ahora», los documentos salen de FLIT y la acta queda en «Entregas › En ruta».'
            : ` Los documentos siguen en FLIT hasta que ${esProveedor ? 'FLIT se los entregue' : 'usted se los despache en «Actas»'}.`}
        </p>

        <Botonera>
          <button type="button" className={`${flitBtnSecondary} w-full sm:w-auto`} disabled={ocupado} onClick={onCerrar}>Cancelar</button>
          <button type="button" className={`${flitBtnPrimary} w-full sm:w-auto`} disabled={ocupado || dentro.length === 0 || carga !== 'ok' || sinMensajeros || !selector.listo}
            aria-busy={ocupado || undefined} onClick={() => void confirmar()}>
            {ocupado ? 'Programando…' : `Programar entrega (${dentro.length})`}
          </button>
        </Botonera>
      </div>
    </FlitModal>
  );
}
