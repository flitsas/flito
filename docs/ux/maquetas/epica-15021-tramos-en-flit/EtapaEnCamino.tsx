// «En camino» (Épica #15021, B3U). DESCARTABLE: no es producto.
// Destino: components/flito/logistica/en-camino/EtapaEnCamino.tsx (`GET /api/flito/logistica/flit/en-camino`).
// Lo que viene hacia FLIT: los tramos `en_ruta` a FLIT agrupados por mensajero, con su primaria por grupo
// «Recibí todo lo de <mensajero> (N)» y la excepción «No llegó» por documento; y lo que se espera por correo, que se
// recibe con `ModalRecepcionCorreo`. La recepción es con sesión: sin lienzo de firma (AC8).
import { useEffect, useId, useState } from 'react';
import DataTable, { type ColumnaTabla } from '@/components/flit/DataTable';
import FlitAcordeon from '@/components/flit/FlitAcordeon';
import FlitModal from '@/components/flit/FlitModal';
import GradientButton from '@/components/flit/GradientButton';
import Placa, { formatoPlaca } from '@/components/flit/Placa';
import StatusChip from '@/components/flit/StatusChip';
import { ErrorVista, Vacio } from '@/components/flit/Cargador';
import { FlitCard, flitBtnPrimary, flitBtnSecondary, flitBtnSecondarySm, flitInp } from '@/components/flit/flitPageKit';
import { toastOk } from '@/components/flit/ToastFlito';
import ModalRecepcionCorreo, { type InicialCorreo } from './ModalRecepcionCorreo';
import { Botonera, CabeceraEtapa, DosLineas, EsqueletoEtapa, ROTULO, TINTA_1, TINTA_2 } from './piezas';
import {
  CORREO, ES_PROVEEDOR, GRUPOS_EN_CAMINO, ORGANISMOS, PROVEEDOR_SESION, VISTA, compania, etiquetaDoc, mensajero,
  nombreDoc, nombreProveedor, plural, recibible, type DocCorreo, type DocEnCamino, type GrupoEnCamino,
} from './mocks';

const CARGA: 'cargando' | 'error' | 'ok' = VISTA === 'en-camino-cargando' ? 'cargando' : VISTA === 'en-camino-error' ? 'error' : 'ok';
const MOTIVO_DEMO = 'El mensajero dice que se quedó en el organismo.';
const DE_CORREO = ['correo', 'correo-validacion', 'correo-error-ot'];
const TRES_DE_CORREO = ['ZZA101-licencia', 'ZZA104-licencia', 'ZZC320-licencia'];

function gruposIniciales(): GrupoEnCamino[] {
  if (VISTA === 'en-camino-vacio') return [];
  let gs = GRUPOS_EN_CAMINO;
  if (ES_PROVEEDOR) gs = gs.filter((g) => mensajero(g.mensajero).proveedor === PROVEEDOR_SESION);
  if (VISTA === 'en-camino-recibido') gs = gs.filter((g) => g.mensajero !== 'ana');
  return gs;
}
function correoInicial(): DocCorreo[] {
  if (VISTA === 'en-camino-vacio') return [];
  return ES_PROVEEDOR ? CORREO.filter((d) => compania(d.compania).proveedor === PROVEEDOR_SESION) : CORREO;
}
function seleccionCorreoInicial(): Set<string> {
  if (VISTA === 'correo-seleccion') return new Set(CORREO.map((d) => d.id));
  return new Set(DE_CORREO.includes(VISTA) ? TRES_DE_CORREO : []);
}
function modalCorreoInicial(): InicialCorreo | null {
  const lleno = { transportadora: 'Correo Ejemplo S.A.S.', guia: '5520-131', costos: { renting: '9.500', flota: '7.000' } };
  if (VISTA === 'correo') return lleno;
  if (VISTA === 'correo-validacion') return { transportadora: '', guia: '', costos: { renting: '9.500' }, intento: true };
  if (VISTA === 'correo-error-ot') return { ...lleno, error: { tipo: 'en_ot', ids: ['ZZC320-licencia'] } };
  return null;
}

export default function EtapaEnCamino() {
  const [grupos, setGrupos] = useState(gruposIniciales);
  const [correo, setCorreo] = useState(correoInicial);
  const [excepciones, setExcepciones] = useState<Record<string, string>>(
    (): Record<string, string> => (VISTA === 'en-camino-excepcion' ? { 'ZZB221-licencia': MOTIVO_DEMO } : {}),
  );
  const [confirmadas, setConfirmadas] = useState<Set<string>>(() => new Set());
  const [noLlego, setNoLlego] = useState<DocEnCamino | null>(() => (VISTA === 'en-camino-no-llego' ? GRUPOS_EN_CAMINO[0].docs[4] : null));
  const [recibiendo, setRecibiendo] = useState<string | null>(null);
  const [abiertos, setAbiertos] = useState<Record<string, boolean>>({});
  const [selCorreo, setSelCorreo] = useState(seleccionCorreoInicial);
  const [modalCorreo, setModalCorreo] = useState(modalCorreoInicial);

  useEffect(() => {
    if (VISTA === 'en-camino-recibido') toastOk('Recibidos en FLIT: 7 documentos de Ana Prueba. Ya están en «En FLIT».', { id: 'recibido' });
  }, []);

  const recibir = (g: GrupoEnCamino) => {
    setRecibiendo(g.mensajero);
    window.setTimeout(() => {
      const quedan = g.docs.filter((d) => excepciones[d.id]);
      const n = g.docs.length - quedan.length;
      setGrupos((gs) => gs.flatMap((x) => (x.mensajero !== g.mensajero ? [x] : quedan.length ? [{ ...x, docs: quedan }] : [])));
      setConfirmadas((c) => new Set([...c, ...quedan.map((d) => d.id)]));
      setRecibiendo(null);
      const nombre = mensajero(g.mensajero).nombre;
      toastOk(quedan.length
        ? `Recibidos en FLIT: ${plural(n, 'documento', 'documentos')} de ${nombre}. ${quedan.length === 1 ? 'El que no llegó sigue' : `Los ${quedan.length} que no llegaron siguen`} en camino con su motivo.`
        : `Recibidos en FLIT: ${plural(n, 'documento', 'documentos')} de ${nombre}. Ya están en «En FLIT».`);
    }, 900);
  };

  if (CARGA === 'cargando') return <EsqueletoEtapa etiqueta="Cargando lo que viene en camino" />;
  if (CARGA === 'error') {
    return (
      <FlitCard>
        <ErrorVista texto="No pudimos cargar lo que viene en camino. Revise su conexión e inténtelo de nuevo." onReintentar={() => undefined} />
      </FlitCard>
    );
  }

  const docsCorreoMarcados = correo.filter((d) => selCorreo.has(d.id) && recibible(d));

  return (
    <div className="space-y-4">
      <CabeceraEtapa titulo="En camino a FLIT" linea={ES_PROVEEDOR
        ? 'Lo que sus mensajeros llevan a FLIT y lo que se espera por correo. FLIT confirma la recepción cuando se lo entregan.'
        : 'Lo que los mensajeros traen de los organismos y lo que llega por correo. Cuando le entreguen los documentos, confírmelo aquí: queda registrado con su usuario y la hora, sin firma.'} />

      {grupos.length === 0 && correo.length === 0 ? (
        <FlitCard>
          <Vacio texto="Nada en camino a FLIT."
            detalle={ES_PROVEEDOR
              ? 'Cuando uno de sus mensajeros cierre una OT con destino FLIT, aparece aquí con lo que lleva.'
              : 'Cuando un mensajero cierre una OT con destino FLIT, sus documentos aparecen aquí, por mensajero. Lo que se marque «Llega por correo a FLIT» en «Hoy» también se espera aquí.'} />
        </FlitCard>
      ) : (
        <>
          <section aria-labelledby="titulo-con-mensajero" className="space-y-3">
            <h2 id="titulo-con-mensajero" className={`m-0 text-base font-semibold ${TINTA_1}`}>
              Con mensajero <span className="font-normal">· {plural(grupos.length, 'mensajero', 'mensajeros')}</span>
            </h2>
            {grupos.length === 0 ? (
              <FlitCard>
                <p className={`m-0 text-sm ${TINTA_2}`}>Ningún mensajero viene hacia FLIT. Cuando uno cierre una OT con destino FLIT, aparece aquí con lo que trae.</p>
              </FlitCard>
            ) : grupos.map((g) => (
              <GrupoMensajero key={g.mensajero} grupo={g} excepciones={excepciones} confirmadas={confirmadas}
                recibiendo={recibiendo} abierto={abiertos[g.mensajero] ?? true}
                onToggle={() => setAbiertos((a) => ({ ...a, [g.mensajero]: !(a[g.mensajero] ?? true) }))}
                onNoLlego={setNoLlego}
                onDeshacer={(id) => setExcepciones((e) => { const n = { ...e }; delete n[id]; return n; })}
                onRecibir={() => recibir(g)} />
            ))}
          </section>

          <SeccionCorreo docs={correo} sel={selCorreo} onSel={setSelCorreo} abierto={abiertos.correo ?? true}
            onToggle={() => setAbiertos((a) => ({ ...a, correo: !(a.correo ?? true) }))}
            onRecibir={() => setModalCorreo({})} />
        </>
      )}

      {noLlego && (
        <ModalNoLlego doc={noLlego} inicial={VISTA === 'en-camino-no-llego' ? MOTIVO_DEMO : ''}
          mensajeroNombre={mensajero(grupos.find((g) => g.docs.some((d) => d.id === noLlego.id))?.mensajero ?? 'ana').nombre}
          onCerrar={() => setNoLlego(null)}
          onConfirmar={(motivo) => { setExcepciones((e) => ({ ...e, [noLlego.id]: motivo })); setNoLlego(null); }} />
      )}
      {modalCorreo && docsCorreoMarcados.length > 0 && (
        <ModalRecepcionCorreo docs={docsCorreoMarcados} inicial={modalCorreo} onCerrar={() => setModalCorreo(null)}
          onRecibido={(ids) => {
            setCorreo((cs) => cs.filter((d) => !ids.includes(d.id)));
            setSelCorreo(new Set());
            setModalCorreo(null);
            toastOk(`Recibidos en FLIT por correo: ${plural(ids.length, 'documento', 'documentos')}. Ya están en «En FLIT».`);
          }} />
      )}
    </div>
  );
}

function GrupoMensajero({ grupo, excepciones, confirmadas, recibiendo, abierto, onToggle, onNoLlego, onDeshacer, onRecibir }: {
  grupo: GrupoEnCamino; excepciones: Record<string, string>; confirmadas: ReadonlySet<string>; recibiendo: string | null;
  abierto: boolean; onToggle: () => void; onNoLlego: (d: DocEnCamino) => void; onDeshacer: (id: string) => void; onRecibir: () => void;
}) {
  const m = mensajero(grupo.mensajero);
  const organismos = [...new Set(grupo.docs.map((d) => d.organismo))];
  const ultima = grupo.docs[grupo.docs.length - 1].cerroA;
  const marcados = grupo.docs.filter((d) => excepciones[d.id] && !confirmadas.has(d.id));
  const pendientesDeAntes = grupo.docs.filter((d) => confirmadas.has(d.id));
  const n = grupo.docs.length - pendientesDeAntes.length;
  const k = n - marcados.length;
  const ocupado = recibiendo === grupo.mensajero;
  const columnas: ColumnaTabla<DocEnCamino>[] = [
    { key: 'placa', header: 'Placa', render: (d) => <Placa placa={d.placa} /> },
    { key: 'tramite', header: 'Trámite', render: (d) => <DosLineas arriba={d.tipoTramite} abajo={`Trámite ${d.tramite}`} /> },
    { key: 'documento', header: 'Documento', render: (d) => nombreDoc(d.tipo) },
    { key: 'compania', header: 'Compañía', render: (d) => compania(d.compania).nombre },
    { key: 'viene', header: 'Viene de', render: (d) => <DosLineas arriba={ORGANISMOS[d.organismo]} abajo={`cerró la OT a las ${d.cerroA}`} /> },
    ...(ES_PROVEEDOR ? [] : [{
      key: 'recepcion', header: <span className="sr-only">Recepción</span>, etiqueta: 'Recepción', acciones: true,
      render: (d: DocEnCamino) => (
        <CeldaRecepcion d={d} motivo={excepciones[d.id]} confirmada={confirmadas.has(d.id)} disabled={recibiendo !== null}
          onNoLlego={() => onNoLlego(d)} onDeshacer={() => onDeshacer(d.id)} />
      ),
    }]),
  ];
  const linea = marcados.length
    ? `${marcados.length === 1 ? '1 marcado' : `${marcados.length} marcados`} «No llegó»: ${marcados.length === 1 ? 'sigue' : 'siguen'} en camino con su motivo.`
    : n === 1 ? 'Revise que tiene el documento en la mano. Si no llegó, márquelo «No llegó».'
      : `Revise que tiene los ${n} documentos en la mano. Si falta alguno, márquelo «No llegó».`;
  return (
    <FlitAcordeon nivel={3} titulo={`${m.nombre} · ${nombreProveedor(m.proveedor)}`} cantidad={grupo.docs.length}
      abierto={abierto} onToggle={onToggle}
      resumen={`${plural(organismos.length, 'organismo', 'organismos')} · ${organismos.length > 1 ? 'cerró su última OT' : 'cerró la OT'} a las ${ultima}`}>
      <DataTable columnas={columnas} filas={grupo.docs} getKey={(d) => d.id} ariaLabel={`Documentos que trae ${m.nombre}`} />
      {!ES_PROVEEDOR && n > 0 && (
        <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className={`m-0 text-sm ${TINTA_2}`} aria-live="polite">{linea}</p>
          <GradientButton variant="primary" ocupado={ocupado} disabled={k === 0 || recibiendo !== null} onClick={onRecibir}
            className="w-full sm:w-auto">
            {ocupado ? 'Registrando…' : marcados.length ? `Recibí ${k} de ${m.nombre}` : `Recibí todo lo de ${m.nombre} (${n})`}
          </GradientButton>
        </div>
      )}
    </FlitAcordeon>
  );
}

function CeldaRecepcion({ d, motivo, confirmada, disabled, onNoLlego, onDeshacer }: {
  d: DocEnCamino; motivo?: string; confirmada: boolean; disabled: boolean; onNoLlego: () => void; onDeshacer: () => void;
}) {
  if (motivo) {
    return (
      <span className="flex flex-col items-start gap-1 sm:items-end sm:text-right">
        <StatusChip tone="warning">No llegó</StatusChip>
        <span className={`max-w-[16rem] text-xs ${TINTA_2}`}>{confirmada ? `${motivo} · Operador Demo, 11:40 a. m.` : motivo}</span>
        {!confirmada && (
          <button type="button" className={flitBtnSecondarySm} disabled={disabled} aria-label={`Deshacer «No llegó» de ${etiquetaDoc(d)}`} onClick={onDeshacer}>
            Deshacer
          </button>
        )}
      </span>
    );
  }
  return (
    <button type="button" className={flitBtnSecondarySm} disabled={disabled} aria-label={`No llegó: ${etiquetaDoc(d)}`} onClick={onNoLlego}>
      No llegó
    </button>
  );
}

/** «No llegó»: motivo obligatorio. Es local hasta que se confirma la recepción del grupo (viaja en `excepciones`). */
function ModalNoLlego({ doc, mensajeroNombre, inicial, onCerrar, onConfirmar }: {
  doc: DocEnCamino; mensajeroNombre: string; inicial: string; onCerrar: () => void; onConfirmar: (motivo: string) => void;
}) {
  const [motivo, setMotivo] = useState(inicial);
  const id = useId();
  return (
    <FlitModal title="No llegó" antetitulo={`${nombreDoc(doc.tipo)} · ${formatoPlaca(doc.placa)}`} onClose={onCerrar}>
      <p className={`m-0 text-sm ${TINTA_2}`}>
        {compania(doc.compania).nombre} · Trámite {doc.tramite} · viene de {ORGANISMOS[doc.organismo]} con {mensajeroNombre}.
      </p>
      <div className="mt-4">
        <label htmlFor={id} className={ROTULO}>Motivo (obligatorio)</label>
        <textarea id={id} rows={3} className={flitInp} value={motivo} aria-describedby={`${id}-efecto`}
          placeholder="Ej.: el mensajero dice que se quedó en el organismo" onChange={(e) => setMotivo(e.target.value)} />
      </div>
      <p id={`${id}-efecto`} className={`mb-0 mt-3 text-sm ${TINTA_2}`}>
        Se guarda cuando confirme la recepción de lo de {mensajeroNombre}. Este documento no entra a FLIT: sigue en camino, con su motivo, para revisarlo con el mensajero.
      </p>
      <Botonera>
        <button type="button" className={`${flitBtnSecondary} w-full sm:w-auto`} onClick={onCerrar}>Cancelar</button>
        <button type="button" className={`${flitBtnPrimary} w-full sm:w-auto`} disabled={!motivo.trim()} onClick={() => onConfirmar(motivo.trim())}>
          Marcar «No llegó»
        </button>
      </Botonera>
    </FlitModal>
  );
}

/**
 * Lo que se espera por correo (situación `por_correo`). Selección + barra del kit (`.barra-tabla`, como «Hoy»): la
 * acción dice a cuántos aplica; lo de una compañía sin proveedor se puede marcar pero no se recibe (422), y la línea de
 * abajo lo dice. Al proveedor, solo lectura.
 */
function SeccionCorreo({ docs, sel, onSel, abierto, onToggle, onRecibir }: {
  docs: DocCorreo[]; sel: Set<string>; onSel: (s: Set<string>) => void; abierto: boolean; onToggle: () => void; onRecibir: () => void;
}) {
  const marcados = docs.filter((d) => sel.has(d.id));
  const nRec = marcados.filter(recibible).length;
  const nBloq = marcados.length - nRec;
  const cuenta = nRec < marcados.length ? `${nRec} de ${marcados.length}` : `${nRec}`;
  const columnas: ColumnaTabla<DocCorreo>[] = [
    { key: 'placa', header: 'Placa', render: (d) => <Placa placa={d.placa} /> },
    { key: 'tramite', header: 'Trámite', render: (d) => <DosLineas arriba={d.tipoTramite} abajo={`Trámite ${d.tramite}`} /> },
    { key: 'documento', header: 'Documento', render: (d) => nombreDoc(d.tipo) },
    {
      key: 'compania', header: 'Compañía',
      render: (d) => (recibible(d) ? compania(d.compania).nombre : (
        <span className="flex flex-col items-start gap-1">{compania(d.compania).nombre}<StatusChip tone="danger">Bloqueado · sin proveedor</StatusChip></span>
      )),
    },
    { key: 'organismo', header: 'Organismo', render: (d) => ORGANISMOS[d.organismo] },
    { key: 'porque', header: 'Por qué llega por correo', render: (d) => <DosLineas arriba={d.porque} abajo={d.detalle} /> },
  ];
  return (
    <FlitAcordeon nivel={2} titulo="Llegan por correo" cantidad={docs.length} abierto={abierto} onToggle={onToggle}
      descripcion={ES_PROVEEDOR
        ? 'No van con un mensajero: llegan a FLIT en el envío de una transportadora y FLIT los recibe.'
        : 'No vienen con un mensajero: llegan en el envío de una transportadora. Marque lo que trajo el envío y pulse «Recibir por correo».'}>
      {docs.length === 0 ? (
        <p className={`m-0 text-sm ${TINTA_2}`}>No se espera nada por correo. Lo que se marque «Llega por correo a FLIT» en «Hoy» aparece aquí.</p>
      ) : (
        <>
          {!ES_PROVEEDOR && marcados.length > 0 && (
            <div className="barra-tabla mb-3" data-modo="seleccion">
              <div className="barra-tabla__fila">
                <span className="barra-tabla__cuenta" aria-live="polite">{plural(marcados.length, 'seleccionado', 'seleccionados')}</span>
                <div className="barra-tabla__acciones max-sm:grid-cols-1">
                  {nRec > 0 && <GradientButton variant="primary" size="sm" onClick={onRecibir}>Recibir por correo ({cuenta})</GradientButton>}
                </div>
                <div className="barra-tabla__der">
                  <GradientButton type="button" variant="ghost" size="sm" onClick={() => onSel(new Set())}>Limpiar selección</GradientButton>
                </div>
              </div>
              {nBloq > 0 && (
                <p className="barra-tabla__desajuste">
                  {nBloq === 1 ? '1 marcado es' : `${nBloq} marcados son`} de una compañía sin proveedor de logística: no se puede recibir hasta que se le asigne uno en Parametrización.
                </p>
              )}
            </div>
          )}
          <DataTable columnas={columnas} filas={docs} getKey={(d) => d.id} ariaLabel="Documentos que llegan por correo"
            seleccion={ES_PROVEEDOR ? undefined : {
              seleccionados: sel, onCambio: onSel,
              etiquetaFila: (k) => `Seleccionar ${etiquetaDoc(docs.find((d) => d.id === k) ?? docs[0])}`,
            }} />
          {!ES_PROVEEDOR && (
            <p className={`mb-0 mt-3 text-xs ${TINTA_2}`}>
              ¿En el envío llegó un documento que no está en esta lista? Márquelo primero en «Hoy» como «Llega por correo a FLIT» y vuelva aquí.
            </p>
          )}
        </>
      )}
    </FlitAcordeon>
  );
}
