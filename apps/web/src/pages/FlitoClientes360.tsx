// Épica #14911 (ADR-0061) — «Cliente 360»: vista interna de Operaciones (rol admin) con el selector de clientes
// ordenado por sus alertas de hoy y la ficha del elegido (maqueta v4 con «ok» de David; UX
// `docs/ux/epica-14911-ficha-360.md`; diseño `docs/diseno/epica-14911-clientes-360-informes.md` §2.2–§2.7).
//
// Rutas: `/flito/clientes-360` (solo selector) y `/flito/clientes-360/:clienteId` (selector + ficha). En la URL solo
// viaja el id opaco del cliente (AGENTS §14); el periodo y el pedido de detalle van en el body. Los estados de la
// lista y de la ficha son independientes: si la lista falla, la ficha de la URL se sigue pintando (UX §6.2).
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { FUNCION_INFORMES_GENERAR, type RangoFechasTorreCliente, type RangoTorreClienteBody, type RespuestaFicha360 } from '@operaciones/shared-types';
import PageHeaderCard from '../components/flit/PageHeaderCard';
import { FlitCard } from '../components/flit/flitPageKit';
import { ErrorVista, Vacio } from '../components/flit/Cargador';
import InlineAlert from '../components/flit/InlineAlert';
import { claseBoton } from '../components/flit/GradientButton';
import { Icono } from '../components/flit/kit/Icono';
import PanelDetalle from '../components/torre-cliente/PanelDetalle';
import { AbrirDetalleContexto, Esqueleto, horaBogota, type AperturaDetalle } from '../components/torre-cliente/piezas';
import { useAuth } from '../lib/auth';
import { hasPage } from '../lib/permissions';
import { consultarFicha360, detalleFicha360, errorClientes360, listarClientes360, type TipoErrorClientes360 } from '../lib/clientes360';
import SelectorClientes360, { type EstadoLista } from './clientes-360/SelectorClientes360';
import Ficha360 from './clientes-360/Ficha360';

const RUTA = '/flito/clientes-360';
const ENVOLTURA = 'mx-auto flex w-full max-w-[1600px] flex-col gap-4 lg:gap-5';

type EstadoFicha =
  | { tipo: 'cargando' }
  | { tipo: 'error'; id: number; error: TipoErrorClientes360; mensaje: string }
  | { tipo: 'ok'; id: number; r: RespuestaFicha360 };

/** Id del path: solo enteros positivos; cualquier otra cosa es «No encontramos este cliente» sin ir al API. */
function idDePath(v: string | undefined): number | null | 'invalido' {
  if (v === undefined) return null;
  return /^\d{1,9}$/.test(v) && Number(v) > 0 ? Number(v) : 'invalido';
}

const mensajeErrorDetalle = (e: unknown): string | null =>
  e instanceof DOMException && e.name === 'AbortError' ? null : errorClientes360(e).mensaje;

export default function FlitoClientes360() {
  const { clienteId: param } = useParams();
  const navegar = useNavigate();
  const clienteId = idDePath(param);
  const idValido = typeof clienteId === 'number' ? clienteId : null;
  const { user, hasFuncion } = useAuth();
  // «Nuevo informe» (PR b, UX informes §2): primaria de la cabecera con un cliente abierto; el cliente viaja en el
  // estado del router (N8), nunca en la URL.
  const puedeInforme = hasPage(user, 'flito_informes') && hasFuncion(FUNCION_INFORMES_GENERAR);

  // ── Lista ──
  const [lista, setLista] = useState<EstadoLista>({ tipo: 'cargando' });
  const cargarLista = useCallback(() => {
    setLista({ tipo: 'cargando' });
    listarClientes360()
      .then((datos) => setLista({ tipo: 'ok', datos }))
      .catch(() => setLista({ tipo: 'error' }));
  }, []);
  useEffect(() => { cargarLista(); }, [cargarLista]);

  // ── Ficha ──
  const [fichaGuardada, setFicha] = useState<EstadoFicha>({ tipo: 'cargando' });
  const [recargando, setRecargando] = useState(false);
  const [errorRecarga, setErrorRecarga] = useState<string | null>(null);
  const [errorRango, setErrorRango] = useState<string | null>(null);
  const [rango, setRango] = useState<RangoTorreClienteBody>({});
  const [apertura, setApertura] = useState<AperturaDetalle | null>(null);
  const secuencia = useRef(0);
  const fichaDe = useRef<number | null>(null);

  const consultar = useCallback((id: number, body: RangoTorreClienteBody) => {
    const n = ++secuencia.current;
    // Otro cliente → esqueleto de toda la ficha; el mismo (periodo o «Reintentar») → solo los bloques del periodo.
    const mismo = fichaDe.current === id;
    if (mismo) setRecargando(true); else setFicha({ tipo: 'cargando' });
    setErrorRecarga(null);
    consultarFicha360(id, body)
      .then((r) => {
        if (n !== secuencia.current) return;
        fichaDe.current = id;
        setFicha({ tipo: 'ok', id, r });
      })
      .catch((e: unknown) => {
        if (n !== secuencia.current) return;
        const { tipo, mensaje } = errorClientes360(e);
        if (mismo && tipo !== 'no_encontrado') setErrorRecarga(mensaje);
        else { fichaDe.current = null; setFicha({ tipo: 'error', id, error: tipo, mensaje }); }
      })
      .finally(() => { if (n === secuencia.current) setRecargando(false); });
  }, []);

  useEffect(() => {
    if (idValido === null) { secuencia.current++; fichaDe.current = null; return; }
    consultar(idValido, rango);
  }, [idValido, rango, consultar]);

  const elegir = (id: number) => { setApertura(null); navegar(`${RUTA}/${id}`); };
  const reintentar = () => { if (idValido !== null) consultar(idValido, rango); };
  const alCambiarRango = (r: RangoFechasTorreCliente) => setRango(r);

  // Lo guardado es de OTRO cliente mientras llega el nuevo (el efecto corre tras el render): se trata como cargando.
  const ficha: EstadoFicha = fichaGuardada.tipo !== 'cargando' && fichaGuardada.id === idValido ? fichaGuardada : { tipo: 'cargando' };
  const r = ficha.tipo === 'ok' ? ficha.r : null;
  const generadoEn = r?.estado === 'activa' ? r.generadoEn : lista.tipo === 'ok' ? lista.datos.generadoEn : null;
  const subtitulo = `Cómo va cada cliente: sus alertas, su operación del periodo y su día en Operaciones${generadoEn ? ` · actualizado hoy a las ${horaBogota(generadoEn)}` : ''}`;

  let cuerpo;
  if (clienteId === null) {
    cuerpo = lista.tipo === 'ok' && lista.datos.clientes.length === 0 ? null : (
      <FlitCard className="m-0!">
        <Vacio icono="empresas" texto="Todavía no ha elegido un cliente."
          detalle="Toque un cliente de la lista de arriba para ver sus alertas y su operación." />
      </FlitCard>
    );
  } else if (clienteId === 'invalido' || (ficha.tipo === 'error' && ficha.error === 'no_encontrado')) {
    cuerpo = (
      <FlitCard className="m-0!">
        <Vacio icono="empresas" texto="No encontramos este cliente."
          detalle="Puede que se haya eliminado o que el enlace esté incompleto. Elija otro en la lista de arriba." />
      </FlitCard>
    );
  } else if (ficha.tipo === 'error') {
    cuerpo = <FlitCard className="m-0!"><ErrorVista texto={ficha.mensaje} onReintentar={reintentar} /></FlitCard>;
  } else if (!r) {
    cuerpo = (
      <>
        <div className="card m-0! flex flex-col gap-3" role="status" aria-busy="true" aria-label="Cargando la ficha del cliente">
          <div className="kit-esqueleto h-[1.8em] w-56 max-w-full" />
          <div className="kit-esqueleto h-[1.2em] w-96 max-w-full" />
        </div>
        <Esqueleto alto={150} etiqueta="Cargando las alertas" />
        <Esqueleto alto={190} etiqueta="Cargando la operación del periodo" />
      </>
    );
  } else {
    cuerpo = (
      <>
        {errorRecarga && (
          <InlineAlert tono="danger" accion={<button type="button" className={claseBoton('secondary', 'sm')} onClick={reintentar}>Reintentar</button>}>
            {errorRecarga}
          </InlineAlert>
        )}
        <Ficha360 r={r} recargando={recargando} errorRango={errorRango} setErrorRango={setErrorRango}
          alCambiarRango={alCambiarRango} alReintentar={reintentar} onElegir={elegir} />
      </>
    );
  }

  return (
    <AbrirDetalleContexto.Provider value={setApertura}>
      <div className={ENVOLTURA}>
        <PageHeaderCard title="Cliente 360" icono="flito-clientes" subtitle={subtitulo}
          actions={puedeInforme && r ? (
            <button type="button" className={claseBoton('primary')}
              onClick={() => navegar('/flito/informes/nuevo', { state: { clienteId: r.cliente.id } })}>
              <Icono nombre="mas" size={18} /> Nuevo informe
            </button>
          ) : undefined} />
        <SelectorClientes360 estado={lista} elegidoId={idValido} onElegir={elegir} alReintentar={cargarLista} />
        <p className="sr-only" aria-live="polite">{r && !recargando ? `Ficha de ${r.cliente.nombre}` : ''}</p>
        {cuerpo}
      </div>
      {apertura && r && idValido !== null && (
        <PanelDetalle rango={r.rango} apertura={apertura} onClose={() => setApertura(null)}
          cargar={(pedido) => detalleFicha360(idValido, pedido)} mensajeError={mensajeErrorDetalle} />
      )}
    </AbrirDetalleContexto.Provider>
  );
}
