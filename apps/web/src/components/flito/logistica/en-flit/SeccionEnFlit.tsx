// Épica #15021, B3U-b — «En FLIT» (`GET /api/flito/logistica/flit/en-flit`, G4; UX §7, §8 y §9).
// Autónoma (acordado con S1): carga por `lib/logisticaTramosApi.ts` y trae sus cuatro estados; por props, solo el 403
// que quita la pestaña y el aviso de que otra vista cambió. Lo que está en FLIT, por compañía, con sus días y la
// alerta. Se marca lo que sale y se elige cómo: «Programar entrega» con un mensajero (`logistica.traslado.registrar`) o
// «Salida externa» (además, solo sin enlace). Al coordinador del proveedor: sus compañías, sin precios ni salida externa.
import { useEffect, useRef, useState } from 'react';
import type { DocumentoEnFlitDto, EnFlitDto, GrupoEnFlitDto } from '@operaciones/shared-types';
import { ApiError } from '../../../../lib/api';
import { useAuth } from '../../../../lib/auth';
import { obtenerEnFlit } from '../../../../lib/logisticaTramosApi';
import { plural } from '../../../../lib/recogidaHoy';
import { conPunto } from '../../../../lib/tramos';
import { ErrorVista, Vacio } from '../../../flit/Cargador';
import FlitSelect from '../../../flit/FlitSelect';
import GradientButton from '../../../flit/GradientButton';
import { FlitCard } from '../../../flit/flitPageKit';
import { toastOk } from '../../../flit/ToastFlito';
import { AvisoNoActualizado } from '../consolaLogistica';
import { COPY_DIRECCIONES as C_DIR } from '../direcciones/direccionesUi';
import { TINTA_2 } from '../hoy/piezasHoy';
import { CabeceraEtapa, EsqueletoEtapa } from '../piezasTramos';
import GrupoEnFlit from './GrupoEnFlit';
import ModalProgramarEntrega from './ModalProgramarEntrega';
import ModalSalidaExterna from './ModalSalidaExterna';

/** Función de programar la entrega desde FLIT (y, sin enlace, la salida externa). */
export const FUNCION_TRASLADO_REGISTRAR = 'logistica.traslado.registrar';

type Carga = 'cargando' | 'error' | 'ok';
/** El modal trabaja sobre lo marcado AL ABRIRLO: si la lista recarga (409), lo quitado sigue a la vista. */
type Modal = { tipo: 'programar' | 'salida'; grupo: GrupoEnFlitDto; docs: DocumentoEnFlitDto[] };

export default function SeccionEnFlit({ onSinAcceso, onCambio }: {
  /** 403 al leer: la consola quita la pestaña. */
  onSinAcceso: () => void;
  /** Programar o sacar documentos crea actas: la consola las refresca. */
  onCambio?: () => void;
}) {
  const { hasFuncion, tipoEnlace } = useAuth();
  const esProveedor = tipoEnlace === 'proveedor';
  const sinEnlace = !tipoEnlace || tipoEnlace === 'ninguno';
  const puedeProgramar = hasFuncion(FUNCION_TRASLADO_REGISTRAR);
  const puedeSalida = puedeProgramar && sinEnlace;

  const [carga, setCarga] = useState<Carga>('cargando');
  const [datos, setDatos] = useState<EnFlitDto | null>(null);
  const [desactualizado, setDesactualizado] = useState(false);
  const [filtroCia, setFiltroCia] = useState('');
  const [soloAlerta, setSoloAlerta] = useState(false);
  const [sel, setSel] = useState<Record<number, Set<string>>>({});
  const [abiertos, setAbiertos] = useState<Record<number, boolean>>({});
  const [modal, setModal] = useState<Modal | null>(null);
  const hayDatos = useRef(false);
  const pedido = useRef(0);
  const vivo = useRef(true);
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);

  const cargar = (silencioso = false) => {
    const id = ++pedido.current;
    if (!silencioso) setCarga('cargando');
    obtenerEnFlit()
      .then((d) => {
        if (!vivo.current || id !== pedido.current) return;
        // La selección sobrevive a la recarga solo en lo que sigue en FLIT.
        const siguen = new Set(d.grupos.flatMap((g) => g.documentos.map((x) => x.documentoId)));
        setSel((s) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, new Set([...v].filter((x) => siguen.has(x)))])));
        if (filtroCia && !d.grupos.some((g) => String(g.compania.id) === filtroCia)) setFiltroCia('');
        setDatos(d);
        hayDatos.current = true;
        setCarga('ok');
        setDesactualizado(false);
      })
      .catch((e: unknown) => {
        if (!vivo.current || id !== pedido.current) return;
        if (e instanceof ApiError && e.status === 403) { onSinAcceso(); return; }
        if (silencioso && hayDatos.current) setDesactualizado(true);
        else setCarga('error');
      });
  };
  const cargarVigente = useRef(cargar);
  cargarVigente.current = cargar;
  useEffect(() => { cargarVigente.current(); }, []);

  if (carga === 'cargando') return <EsqueletoEtapa etiqueta="Cargando lo que está en FLIT" />;
  if (carga === 'error' || !datos) {
    return (
      <FlitCard>
        <ErrorVista texto="No pudimos cargar lo que está en FLIT. Revise su conexión e inténtelo de nuevo." onReintentar={() => cargar()} />
      </FlitCard>
    );
  }

  const umbral = datos.umbralAlerta;
  const total = datos.grupos.reduce((n, g) => n + g.documentos.length, 0);
  // En el orden del servidor (G4: el día más antiguo primero, UX §7.2.4): la vista no reordena.
  const deCia = datos.grupos.filter((g) => !filtroCia || String(g.compania.id) === filtroCia);
  // Las alertas del resumen son las de lo que se ve: con «Compañía» puesto, solo las de esa compañía.
  const nAlerta = deCia.reduce((n, g) => n + g.documentos.filter((d) => d.alerta).length, 0);
  const visibles = deCia
    .map((g) => ({ grupo: g, docs: soloAlerta ? g.documentos.filter((d) => d.alerta) : g.documentos }))
    .filter((v) => v.docs.length > 0);
  const nVisibles = visibles.reduce((n, v) => n + v.docs.length, 0);
  const verFiltroCia = !esProveedor || datos.grupos.length > 1;

  const terminar = (companiaId: number, texto: string) => {
    setModal(null);
    setSel((s) => ({ ...s, [companiaId]: new Set() }));
    toastOk(texto, { id: `en-flit-${companiaId}` });
    cargar(true);
    onCambio?.();
  };
  /**
   * El modal lleva exactamente lo que cuenta la barra del grupo: lo marcado entre lo que SE VE. La marca de una fila que
   * un filtro oculta se conserva (la tabla del kit la guarda), pero no sale hasta que vuelva a verse.
   */
  const abrir = (tipo: Modal['tipo'], g: GrupoEnFlitDto, docsVisibles: DocumentoEnFlitDto[]) => {
    const marcados = sel[g.compania.id] ?? new Set<string>();
    setModal({ tipo, grupo: g, docs: docsVisibles.filter((d) => marcados.has(d.documentoId)) });
  };

  return (
    <div className="space-y-4">
      <CabeceraEtapa titulo="En FLIT" linea={esProveedor
        ? 'Lo de sus compañías que está en FLIT, con sus días. Marque lo que sale y programe la entrega con uno de sus mensajeros.'
        : 'Lo que está en las instalaciones de FLIT, por compañía, con sus días. Marque lo que sale y elija cómo: con un mensajero o por una salida externa.'} />
      {desactualizado && <AvisoNoActualizado onReintentar={() => cargar(true)} />}

      {total === 0 ? (
        <FlitCard>
          <Vacio texto="No hay documentos en FLIT."
            detalle="Lo que se recibe en «En camino» aparece aquí, por compañía, para programar su entrega." />
        </FlitCard>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            {verFiltroCia && (
              <div className="w-full sm:w-[240px]">
                <FlitSelect label="Compañía" value={filtroCia} onChange={setFiltroCia}
                  opciones={[
                    { valor: '', etiqueta: 'Todas' },
                    ...[...datos.grupos].sort((a, b) => a.compania.nombre.localeCompare(b.compania.nombre, 'es'))
                      .map((g) => ({ valor: String(g.compania.id), etiqueta: g.compania.nombre })),
                  ]} />
              </div>
            )}
            <div className="w-full sm:w-[200px]">
              <FlitSelect label="Alerta" value={soloAlerta ? 'alerta' : 'todos'} onChange={(v) => setSoloAlerta(v === 'alerta')}
                opciones={[{ valor: 'todos', etiqueta: 'Todos' }, { valor: 'alerta', etiqueta: 'Solo con alerta' }]} />
            </div>
          </div>
          <p className={`m-0 text-sm ${TINTA_2}`} aria-live="polite">
            {plural(nVisibles, 'documento', 'documentos')} de {plural(visibles.length, 'compañía', 'compañías')}
            {nAlerta > 0 && !soloAlerta ? ` · ${nAlerta} con alerta (${umbral} días hábiles o más en FLIT)` : ''}.
            {puedeProgramar ? ' Marque los que salen.' : ''}
          </p>
          {visibles.length === 0 ? (
            <FlitCard>
              <Vacio texto="Ningún documento en FLIT con estos filtros."
                accion={<GradientButton variant="secondary" size="sm" onClick={() => { setFiltroCia(''); setSoloAlerta(false); }}>Quitar filtros</GradientButton>} />
            </FlitCard>
          ) : visibles.map(({ grupo: g, docs }) => {
            const c = g.compania.id;
            return (
              <GrupoEnFlit key={c} grupo={g} docs={docs} verProveedor={!esProveedor}
                puedeProgramar={puedeProgramar} puedeSalida={puedeSalida}
                sel={sel[c] ?? new Set()} onSel={(s) => setSel((x) => ({ ...x, [c]: s }))}
                abierto={abiertos[c] ?? true} onToggle={() => setAbiertos((a) => ({ ...a, [c]: !(a[c] ?? true) }))}
                onProgramar={() => abrir('programar', g, docs)} onSalida={() => abrir('salida', g, docs)} />
            );
          })}
        </>
      )}

      {modal?.tipo === 'programar' && modal.docs.length > 0 && (
        <ModalProgramarEntrega grupo={modal.grupo} docs={modal.docs} esProveedor={esProveedor}
          onCerrar={() => setModal(null)} onListaVieja={() => cargar(true)}
          onProgramada={(r, mensajero, _n, alias, despachadaYa) => {
            const n = plural(r.documentos, 'documento', 'documentos');
            const cia = conPunto(modal.grupo.compania.nombre);
            const cola = alias ? ` ${C_DIR.toastGuardada(alias)}` : '';
            terminar(modal.grupo.compania.id, despachadaYa
              ? `Entrega despachada con ${mensajero}: ${n} de ${cia} Queda en «Entregas › En ruta».${cola}`
              : `Entrega programada con ${mensajero}: ${n} de ${cia} ${esProveedor
                ? 'FLIT se los entrega cuando pase a recogerlos.'
                : 'Despáchela en «Actas» cuando pase a recogerla.'}${cola}`);
          }} />
      )}
      {modal?.tipo === 'salida' && modal.docs.length > 0 && (
        <ModalSalidaExterna grupo={modal.grupo} docs={modal.docs}
          onCerrar={() => setModal(null)} onListaVieja={() => cargar(true)}
          onRegistrada={(r, salida) => {
            const n = plural(r.documentos, 'documento', 'documentos');
            const cia = modal.grupo.compania.nombre;
            terminar(modal.grupo.compania.id, salida.medio === 'paqueteria'
              ? `Salida por paquetería registrada: ${n} de ${cia}, guía ${salida.guia}. Quedan en tránsito hasta que confirme la entrega.${salida.aliasGuardado ? ` ${C_DIR.toastGuardada(salida.aliasGuardado)}` : ''}`
              : `Entregados a ${salida.receptor}: ${n} de ${conPunto(cia)}`);
          }} />
      )}
    </div>
  );
}
