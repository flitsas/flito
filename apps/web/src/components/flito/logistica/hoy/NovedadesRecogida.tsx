// Épica #15021 (bloque 2, delta G5) — «Novedades de la ruta» en «Hoy» (spec UX §5.1): lo que el mensajero encontró
// distinto a su lista. Va tercera en «Hoy», antes de las recogidas, porque cada novedad se resuelve ahí mismo. Entran
// todas las abiertas, también las de días anteriores, la más vieja primero [P10]; sin abiertas, la sección no se pinta.
//
// Acciones [P4] (solo con `logistica.recogida.operar` y sin enlace; en solo consulta no hay columna de acción):
// «Resolver…» en un duplicado (diálogo §5.2), «Entendido» (`sin_accion`) en «Estaba excluido» y «Cambió de OT», e «Ir a
// licencias pendientes» en «Sin trámite» (B5U, spec §7.1: la bandeja es la sub-vista de «Hoy»), que se cierra sola al
// asignarle trámite o devolverla. Tras resolver, el foco pasa a la
// acción de la fila siguiente o, si no hay, al título de la sección que sigue.
//
// Datos: `GET …/novedades` al montar y cada vez que «Hoy» se relee (`clave`). Una relectura que falla no borra lo que ya
// se ve. Regla 14: en la URL solo el uuid de la novedad.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { NovedadRecogidaDto, ResolucionManualNovedad } from '@operaciones/shared-types';
import { ApiError } from '../../../../lib/api';
import { recogidaApi } from '../../../../lib/recogidaApi';
import { cuandoMarca } from '../../../../lib/recogidaHoy';
import DataTable, { type ColumnaTabla } from '../../../flit/DataTable';
import Placa from '../../../flit/Placa';
import StatusChip from '../../../flit/StatusChip';
import { toastError, toastOk } from '../../../flit/ToastFlito';
import { flitBtnSecondarySm } from '../../../flit/flitPageKit';
import DialogoResolverNovedad from './DialogoResolverNovedad';
import { ETIQUETA_NOVEDAD, TONO_NOVEDAD, objetoNovedad, quePaso } from './novedades';
import { H2_HOY, TINTA_1, TINTA_2 } from './piezasHoy';
import { nombreDocumento } from '../../../../lib/documentosRecogida';

type Lectura = 'cargando' | 'ok' | 'error' | 'oculta';
type Resultado = 'ok' | 'error' | 'cerrar';

const NO_SE_GUARDO = 'No se pudo guardar. Inténtelo de nuevo.';
const masViejaPrimero = (a: NovedadRecogidaDto, b: NovedadRecogidaDto) => Date.parse(a.creadaEn) - Date.parse(b.creadaEn);

/** Lo primero enfocable después de la sección: el `h2` de la que sigue (o su botón, si el título es un acordeón). */
function tituloSiguiente(seccion: HTMLElement | null): HTMLElement | null {
  for (let el = seccion?.nextElementSibling ?? null; el; el = el.nextElementSibling) {
    const h = el.matches('h2') ? el : el.querySelector('h2');
    if (!(h instanceof HTMLElement)) continue;
    if (h.hasAttribute('tabindex')) return h;
    return h.querySelector<HTMLElement>('button') ?? h;
  }
  return null;
}

/** «Documento»: la placa, la compañía (o «Sin trámite aprobado») y el documento con su trámite. */
function CeldaDocumento({ n }: { n: NovedadRecogidaDto }) {
  const compania = n.tramite ? n.compania?.nombre : 'Sin trámite aprobado';
  return (
    <span className="block min-w-0">
      {n.placa ? <Placa placa={n.placa} /> : <span className={`text-sm ${TINTA_2}`}>Sin placa</span>}
      {compania && <span className={`mt-1 block text-sm ${TINTA_1}`}>{compania}</span>}
      {n.tipoDocumento && (
        <span className={`block text-xs ${TINTA_2}`}>
          {nombreDocumento(n)}{n.tramite ? ` · ${n.tramite.tipo} ${n.tramite.numero}` : ''}
        </span>
      )}
    </span>
  );
}

export default function NovedadesRecogida({ hoy, clave, puedeOperar, onVerLtPendientes, onSinPermiso }: {
  /** `AAAA-MM-DD` de Bogotá: una novedad de otro día lleva la fecha en «Dónde». */
  hoy: string;
  /** Cambia cada vez que «Hoy» se relee: las novedades se releen con ella. */
  clave: unknown;
  puedeOperar: boolean;
  /** Sin la función de «LT pendientes» no hay a dónde ir: el botón no se pinta. */
  onVerLtPendientes?: () => void;
  onSinPermiso: () => void;
}) {
  const [filas, setFilas] = useState<NovedadRecogidaDto[]>([]);
  const [lectura, setLectura] = useState<Lectura>('cargando');
  const [enCurso, setEnCurso] = useState<readonly string[]>([]);
  const [dialogo, setDialogo] = useState<NovedadRecogidaDto | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [errorDialogo, setErrorDialogo] = useState(false);
  const seccion = useRef<HTMLElement>(null);
  const foco = useRef<HTMLElement | null>(null);
  const hayFilas = useRef(false);
  const pedido = useRef(0);

  const cargar = useCallback(async () => {
    const n = ++pedido.current;
    try {
      const d = await recogidaApi.novedades();
      if (n !== pedido.current) return;
      hayFilas.current = true;
      setFilas(Array.isArray(d) ? [...d].sort(masViejaPrimero) : []);
      setLectura('ok');
    } catch (e) {
      if (n !== pedido.current) return;
      if (e instanceof ApiError && e.status === 403) { setLectura('oculta'); return; }
      if (!hayFilas.current) setLectura('error');
    }
  }, []);

  useEffect(() => { void cargar(); }, [cargar, clave]);

  // El destino del foco se calcula ANTES de quitar la fila y se aplica cuando ya no está.
  useEffect(() => {
    const destino = foco.current;
    if (!destino) return;
    foco.current = null;
    if (destino.isConnected) destino.focus();
  });

  const destinoTras = (id: string): HTMLElement | null => {
    const i = filas.findIndex((f) => f.id === id);
    for (const f of filas.slice(i + 1)) {
      const b = seccion.current?.querySelector<HTMLElement>(`[data-novedad="${f.id}"]`);
      if (b) return b;
    }
    return tituloSiguiente(seccion.current);
  };

  const quitar = (id: string, aviso: string) => {
    foco.current = destinoTras(id);
    setFilas((fs) => fs.filter((f) => f.id !== id));
    toastOk(aviso);
    void cargar();
  };

  const resolver = async (n: NovedadRecogidaDto, resolucion: ResolucionManualNovedad, nota = ''): Promise<Resultado> => {
    try {
      await recogidaApi.resolverNovedad(n.id, nota ? { resolucion, nota } : { resolucion });
      quitar(n.id, 'Novedad resuelta.');
      return 'ok';
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) { quitar(n.id, 'Otra persona ya resolvió esta novedad.'); return 'ok'; }
      if (e instanceof ApiError && e.status === 403) { onSinPermiso(); return 'cerrar'; }
      return 'error';
    }
  };

  const entendido = async (n: NovedadRecogidaDto) => {
    setEnCurso((ids) => [...ids, n.id]);
    const r = await resolver(n, 'sin_accion');
    setEnCurso((ids) => ids.filter((id) => id !== n.id));
    if (r === 'error') toastError(NO_SE_GUARDO, () => { void entendido(n); });
  };

  const confirmarDialogo = async (resolucion: ResolucionManualNovedad, nota: string) => {
    const n = dialogo;
    if (!n) return;
    setGuardando(true);
    setErrorDialogo(false);
    const r = await resolver(n, resolucion, nota);
    setGuardando(false);
    if (r === 'error') setErrorDialogo(true); else setDialogo(null);
  };

  const accion = (n: NovedadRecogidaDto) => {
    const ocupada = enCurso.includes(n.id);
    if (n.tipo === 'duplicado') {
      return (
        <button type="button" data-novedad={n.id} className={flitBtnSecondarySm} aria-label={`Resolver: ${objetoNovedad(n)}`}
          onClick={() => { setErrorDialogo(false); setDialogo(n); }}>
          Resolver…
        </button>
      );
    }
    if (n.tipo === 'extra_sin_tramite') {
      return onVerLtPendientes ? (
        <button type="button" data-novedad={n.id} className={flitBtnSecondarySm} aria-label={`Ir a licencias pendientes: ${objetoNovedad(n)}`}
          onClick={onVerLtPendientes}>
          Ir a licencias pendientes
        </button>
      ) : null;
    }
    return (
      <button type="button" data-novedad={n.id} className={flitBtnSecondarySm} disabled={ocupada} aria-busy={ocupada || undefined}
        aria-label={`Entendido: ${objetoNovedad(n)}`} onClick={() => { void entendido(n); }}>
        {ocupada ? 'Guardando…' : 'Entendido'}
      </button>
    );
  };

  const columnas: ColumnaTabla<NovedadRecogidaDto>[] = [
    { key: 'tipo', header: 'Novedad', render: (n) => <StatusChip tone={TONO_NOVEDAD[n.tipo]}>{ETIQUETA_NOVEDAD[n.tipo]}</StatusChip> },
    { key: 'documento', header: 'Documento', render: (n) => <CeldaDocumento n={n} /> },
    {
      key: 'donde', header: 'Dónde', render: (n) => (
        <span className="block min-w-[11rem]">
          <span className={`block ${TINTA_1}`}>{n.organismo.nombre}</span>
          <span className={`block text-xs ${TINTA_2}`}>{n.mensajero.nombre} · {cuandoMarca(n.creadaEn, hoy)}</span>
        </span>
      ),
    },
    { key: 'que', header: 'Qué pasó', render: (n) => <span className={`block max-w-[26rem] text-sm ${TINTA_1}`}>{quePaso(n)}</span> },
    ...(puedeOperar ? [{ key: 'accion', header: <span className="sr-only">Acción</span>, acciones: true, render: accion }] : []),
  ];

  if (lectura === 'oculta' || (lectura === 'ok' && filas.length === 0)) return null;
  return (
    <section ref={seccion} aria-labelledby="hoy-titulo-novedades" className="space-y-3" data-testid="novedades-ruta">
      <h2 id="hoy-titulo-novedades" tabIndex={-1} className={H2_HOY}>
        Novedades de la ruta{lectura === 'ok' && <span className={`font-normal ${TINTA_2}`}> · {filas.length}</span>}
      </h2>
      {/* Sin margen inferior propio: la separación con la tabla la pone el `space-y-3` de la sección. */}
      <p className={`mx-0 mt-0 max-w-[80ch] text-sm ${TINTA_2}`}>
        Lo que el mensajero encontró distinto a su lista. Cada una dice qué pasó y, si le toca algo, qué.
      </p>
      <DataTable columnas={columnas} filas={filas} getKey={(n) => n.id} ariaLabel="Novedades de la ruta"
        status={lectura === 'cargando' ? 'loading' : lectura === 'error' ? 'error' : 'ready'}
        errorMessage="No pudimos cargar las novedades." onRetry={() => { setLectura('cargando'); void cargar(); }} />
      {dialogo && (
        <DialogoResolverNovedad key={dialogo.id} novedad={dialogo} guardando={guardando} error={errorDialogo}
          onCerrar={() => setDialogo(null)} onConfirmar={(r, nota) => { void confirmarDialogo(r, nota); }} />
      )}
    </section>
  );
}
