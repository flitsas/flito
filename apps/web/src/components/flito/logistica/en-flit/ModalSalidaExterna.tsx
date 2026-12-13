// Épica #15021, B3U-b — «Salida externa» (UX §4 F4 y §9; `POST …/flit/salidas-externas`, G7). Solo Operaciones.
//   · Paquetería: transportadora, guía y costo obligatorios; dirección de entrega con `SelectorDireccion` (B4-UI).
//     Los documentos quedan «En tránsito» hasta que Operaciones confirma la entrega en «Actas» (Q4).
//   · Lo recoge un tercero: nombre y firma DIBUJADA aquí (el tercero no tiene sesión; D8: sin cédula ni dirección).
//     Sin cobro. Quedan entregados al confirmar.
// Cambiar de medio no borra lo escrito: las dos secciones quedan montadas y se ocultan con `hidden`. La del tercero se
// monta la primera vez que se elige, porque el lienzo de la firma toma su tamaño al montarse y oculto mediría cero.
import { useEffect, useId, useRef, useState } from 'react';
import type {
  DocumentoEnFlitDto, GrupoEnFlitDto, SalidaExternaCuerpo, TrasladoCreadoDto,
} from '@operaciones/shared-types';
import { LIMITES_TRAMOS_FLIT } from '@operaciones/shared-types';
import FlitModal from '../../../flit/FlitModal';
import InlineAlert from '../../../flit/InlineAlert';
import { formatoPlaca } from '../../../flit/Placa';
import { flitBtnPrimary, flitBtnSecondary } from '../../../flit/flitPageKit';
import FirmaCanvas from '../../FirmaCanvas';
import { crearClaveIdempotente, errorFlit, registrarSalidaExterna } from '../../../../lib/logisticaTramosApi';
import { plural } from '../../../../lib/recogidaHoy';
import { parsearPesos, textoCampoInvalido } from '../../../../lib/tramos';
import { Botonera, ROTULO, TINTA_2 } from '../hoy/piezasHoy';
import { Campo, ChipDias, ERROR_CAMPO, ListaDocs, Opcion, useErrorDeCampo, useFocoAlPrimerInvalido } from '../piezasTramos';
import SelectorDireccion, { useSelectorDireccion } from '../direcciones/SelectorDireccion';

/** `aliasGuardado`: la dirección escrita quedó guardada en la libreta con ese alias (cola del toast). */
export type SalidaRegistrada = { medio: 'paqueteria'; guia: string; aliasGuardado: string | null } | { medio: 'tercero'; receptor: string };
type Medio = SalidaRegistrada['medio'];

const L = LIMITES_TRAMOS_FLIT;

export default function ModalSalidaExterna({ grupo, docs, onCerrar, onRegistrada, onListaVieja }: {
  grupo: GrupoEnFlitDto;
  docs: DocumentoEnFlitDto[];
  onCerrar: () => void;
  onRegistrada: (r: TrasladoCreadoDto, salida: SalidaRegistrada) => void;
  /** Lo que se ve quedó viejo (409, 403, 404): la etapa recarga su lista. */
  onListaVieja: () => void;
}) {
  const cia = grupo.compania;
  const [medio, setMedio] = useState<Medio>('paqueteria');
  const [terceroMontado, setTerceroMontado] = useState(false);
  const [transportadora, setTransportadora] = useState('');
  const [guia, setGuia] = useState('');
  const [costo, setCosto] = useState('');
  const selector = useSelectorDireccion(cia.id, grupo.direccionFicha);
  const [nombre, setNombre] = useState('');
  const [firma, setFirma] = useState<string | null>(null);
  const [fuera, setFuera] = useState<ReadonlySet<string>>(() => new Set());
  const [intento, setIntento] = useState(false);
  const [foco, setFoco] = useState(0);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<{ titulo: string; texto: string } | null>(null);
  const errores = useErrorDeCampo();
  const clave = useRef(crearClaveIdempotente());
  const cuerpoRef = useRef<HTMLDivElement>(null);
  const vivo = useRef(true);
  const idFirma = useId();
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);
  useFocoAlPrimerInvalido(cuerpoRef, foco);

  const paq = medio === 'paqueteria';
  const dentro = docs.filter((d) => !fuera.has(d.documentoId));
  const t = transportadora.trim();
  const g = guia.trim();
  const nom = nombre.trim();
  const valorCosto = parsearPesos(costo);
  const delServidor = (campo: string) => errores.de(campo);
  const esDireccion = (c: string) => c.startsWith('direccion');
  /**
   * Lo que este diálogo pinta bajo un campo, según el medio que se mandó; el error de otro (`documentoIds`, `medio`…)
   * va como aviso con el copy genérico.
   */
  const pintado = (c: string) => (paq
    ? ['transportadora', 'guia', 'costo'].includes(c) || esDireccion(c)
    : c === 'receptor.nombre' || c === 'receptor.firma');
  const err = {
    transportadora: (intento && paq && (t.length < L.transportadora.min || t.length > L.transportadora.max)
      ? textoCampoInvalido('transportadora', 'salida') : undefined) ?? delServidor('transportadora'),
    guia: (intento && paq && (g.length < L.guia.min || g.length > L.guia.max)
      ? textoCampoInvalido('guia', 'salida') : undefined) ?? delServidor('guia'),
    costo: (intento && paq && valorCosto === null ? textoCampoInvalido('costo', 'salida') : undefined) ?? delServidor('costo'),
    nombre: (intento && !paq && (nom.length < L.receptorNombre.min || nom.length > L.receptorNombre.max)
      ? textoCampoInvalido('receptor.nombre', 'salida') : undefined) ?? delServidor('receptor.nombre'),
    firma: (intento && !paq && !firma ? textoCampoInvalido('receptor.firma', 'salida') : undefined) ?? delServidor('receptor.firma'),
  };
  const errDireccion = errores.de(esDireccion) ?? null;

  const elegir = (m: Medio) => {
    setMedio(m);
    if (m === 'tercero') setTerceroMontado(true);
    errores.limpiar();
  };

  const confirmar = async () => {
    setIntento(true);
    errores.limpiar();
    const entre = (n: number, l: { min: number; max: number }) => n >= l.min && n <= l.max;
    const valido = paq
      ? entre(t.length, L.transportadora) && entre(g.length, L.guia) && valorCosto !== null
        && selector.valida()
      : entre(nom.length, L.receptorNombre) && !!firma;
    if (!valido || dentro.length === 0) { setFoco((f) => f + 1); return; }
    const base = { companiaId: cia.id, documentoIds: dentro.map((d) => d.documentoId) };
    const alias = paq ? selector.aliasGuardado() : null;
    const cuerpo: SalidaExternaCuerpo = paq
      ? { ...base, medio: 'paqueteria', transportadora: t, guia: g, costo: valorCosto ?? 0, direccion: selector.cuerpo() }
      : { ...base, medio: 'tercero', receptor: { nombre: nom, firma: firma ?? '' } };
    const k = clave.current.para(cuerpo);
    setOcupado(true);
    setAviso(null);
    try {
      const r = await registrarSalidaExterna(cuerpo, k);
      clave.current.olvidar();
      onRegistrada(r, paq ? { medio: 'paqueteria', guia: g, aliasGuardado: alias } : { medio: 'tercero', receptor: nom });
    } catch (e) {
      const er = errorFlit(e, 'salida', {
        placaDeDocumento: (id) => { const d = docs.find((x) => x.documentoId === id); return d ? formatoPlaca(d.placa) : undefined; },
      });
      if (!er.reintentable) clave.current.olvidar();
      if (!vivo.current) return;
      if (er.documentoIds.length > 0) setFuera((f) => new Set([...f, ...er.documentoIds]));
      if (paq && selector.tomarError(er.codigo, er.texto)) setFoco((f) => f + 1);
      else if (er.campo && pintado(er.campo)) { errores.poner({ campo: er.campo, texto: er.texto }); setFoco((f) => f + 1); }
      else setAviso({ titulo: er.titulo, texto: er.texto });
      if (er.recargar) onListaVieja();
    } finally {
      if (vivo.current) setOcupado(false);
    }
  };

  const primaria = ocupado ? 'Registrando…' : paq ? 'Registrar salida por paquetería' : nom ? `Entregar a ${nom}` : 'Entregar al tercero';
  return (
    <FlitModal title="Salida externa" wide onClose={onCerrar} cierreBloqueado={ocupado}
      antetitulo={`${cia.nombre} · ${plural(dentro.length, 'documento', 'documentos')}`}>
      <div ref={cuerpoRef}>
        {aviso && (
          <div className="mb-4">
            <InlineAlert tono="danger" titulo={aviso.titulo || undefined}><p className="m-0">{aviso.texto}</p></InlineAlert>
          </div>
        )}
        <ListaDocs etiqueta="Documentos que salen" docs={dentro.map((d) => ({ ...d, key: d.documentoId }))}
          fin={(d) => <ChipDias dias={d.dias} alerta={d.alerta} />} />

        <fieldset className="m-0 mt-4 min-w-0 border-0 p-0">
          <legend className={`${ROTULO} p-0`}>¿Cómo sale?</legend>
          <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
            <Opcion name="medio-salida" checked={paq} disabled={ocupado} onElegir={() => elegir('paqueteria')}
              titulo="Paquetería" detalle="Una transportadora lo lleva a la compañía. Se cobra el costo del envío." />
            <Opcion name="medio-salida" checked={!paq} disabled={ocupado} onElegir={() => elegir('tercero')}
              titulo="Lo recoge un tercero" detalle="Alguien lo recoge en FLIT y firma aquí. Sin cobro." />
          </div>
        </fieldset>

        <div hidden={!paq}>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Campo label="Transportadora" obligatorio valor={transportadora} disabled={ocupado}
              onCambio={(v) => { setTransportadora(v); errores.quitar('transportadora'); }}
              maxLength={L.transportadora.max} placeholder="Ej.: Servientrega" error={err.transportadora} />
            <Campo label="Número de guía" obligatorio valor={guia} disabled={ocupado}
              onCambio={(v) => { setGuia(v); errores.quitar('guia'); }} maxLength={L.guia.max} error={err.guia} />
            <Campo label="Costo del envío" obligatorio prefijo="$" inputMode="decimal" valor={costo}
              onCambio={(v) => { setCosto(v); errores.quitar('costo'); }}
              disabled={ocupado} error={err.costo} ayuda="Se le cobra a la compañía." />
          </div>
          <div onChangeCapture={() => errores.quitar(esDireccion)}>
            <SelectorDireccion ctl={selector} companiaNombre={cia.nombre} intento={intento && paq}
              disabled={ocupado} errorServidor={errDireccion} />
          </div>
          <p className={`mb-0 mt-4 text-sm ${TINTA_2}`}>
            Quedan «En tránsito» hasta que usted confirme que la transportadora los entregó. Queda registrado con su usuario y la hora.
          </p>
        </div>

        {terceroMontado && (
          <div hidden={paq}>
            <Campo className="mt-4" label="Nombre de quien recoge" obligatorio valor={nombre} disabled={ocupado}
              onCambio={(v) => { setNombre(v); errores.quitar('receptor.nombre'); }}
              maxLength={L.receptorNombre.max} autoComplete="off" error={err.nombre} />
            <div className="mt-4">
              <span id={`${idFirma}-rotulo`} className={ROTULO}>Firma de quien recoge (obligatorio)</span>
              <div role="group" tabIndex={-1} data-invalido={err.firma ? 'true' : undefined} aria-labelledby={`${idFirma}-rotulo`}
                aria-describedby={err.firma ? `${idFirma}-error` : undefined}
                className={`flit-focus rounded-[9px] ${ocupado ? 'pointer-events-none opacity-60' : ''}`}>
                <FirmaCanvas onChange={(f) => { setFirma(f); errores.quitar('receptor.firma'); }}
                  label={firma ? 'Firma de quien recoge, capturada' : 'Firma de quien recoge, vacía'} />
              </div>
              {err.firma && <p id={`${idFirma}-error`} className={ERROR_CAMPO}>{err.firma}</p>}
            </div>
            <p className={`mb-0 mt-4 text-sm ${TINTA_2}`}>Quedan entregados al confirmar, con la firma de quien los recoge. No se cobra.</p>
          </div>
        )}

        <Botonera>
          <button type="button" className={`${flitBtnSecondary} w-full sm:w-auto`} disabled={ocupado} onClick={onCerrar}>Cancelar</button>
          <button type="button" className={`${flitBtnPrimary} w-full sm:w-auto`} disabled={ocupado || dentro.length === 0 || (paq && !selector.listo)}
            aria-busy={ocupado || undefined} onClick={() => void confirmar()}>
            {primaria}
          </button>
        </Botonera>
      </div>
    </FlitModal>
  );
}
