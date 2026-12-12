// Épica #14911 (ADR-0061) — `/flito/informes/nuevo`: cliente → modelo → periodo → «Generar informe». Formulario de
// una página (D-b1, opción A de la UX §4); la previa del PDF vive en el detalle del informe recién creado. Sin correo
// ni programación: eso es el PR (c). Maqueta aprobada: `docs/ux/maquetas/epica-14911-informes/NuevoInforme.tsx`.
//
// - Desde la ficha Cliente 360 llega `state: { clienteId }` del router (N8): nada en query. Si se recarga, se pierde.
// - D-b5: un cliente sin documento o nombre se avisa al elegirlo; `POST /informes` responde 422 igual.
// - D-b6: con cliente + modelo + periodo completos se consulta `buscar`; si ya hay uno igual, aviso sin bloquear.
import { useCallback, useEffect, useId, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  FUNCION_INFORMES_GENERAR, FUNCION_INFORMES_MODELOS_GESTIONAR, type InformeResumen, type ModeloInforme,
} from '@operaciones/shared-types';
import PageHeaderCard from '../../components/flit/PageHeaderCard';
import FlitSelect from '../../components/flit/FlitSelect';
import RangoFechas, { type Rango } from '../../components/flit/RangoFechas';
import InlineAlert from '../../components/flit/InlineAlert';
import AvisoProcesando from '../../components/flit/AvisoProcesando';
import GradientButton, { claseBoton } from '../../components/flit/GradientButton';
import { useAuth } from '../../lib/auth';
import { hasPage } from '../../lib/permissions';
import { buscarInformes, errorInformes, generarInforme, listarClientesInforme, listarModelosInforme } from '../../lib/informes';
import {
  Campo, ComboCliente, ENVOLTURA, RUTA_INFORMES, SIN_FUENTE, etiquetaSeccion, fechaHora, hoyBogota, mesAnterior, mesesEntre,
  type ClientesInforme,
} from './piezasInformes';

type Modelos = { tipo: 'cargando' } | { tipo: 'error' } | { tipo: 'ok'; modelos: ModeloInforme[] };
type Fallo = null | { tono: 'warn' | 'danger'; texto: string; reintentar: boolean; verInformes: boolean };
type Errores = { cliente?: string; modelo?: string; periodo?: string };

const MIGA = [{ etiqueta: 'Informes', to: RUTA_INFORMES }];
const COPY_SIN_DATOS_FISCALES = 'Este cliente no tiene documento o nombre registrados, y el informe los lleva en la portada. Complételos en Clientes y vuelva a generar.';

function validarPeriodo(r: Rango, hoy: string): string | undefined {
  if (!r.desde || !r.hasta) return 'Elija el periodo del informe: la fecha inicial y la final.';
  if (r.hasta > hoy) return 'El periodo no puede terminar después de hoy.';
  if (mesesEntre(r.desde, r.hasta) >= 24) return 'El periodo no puede pasar de 24 meses.';
  return undefined;
}

export default function NuevoInforme() {
  const navegar = useNavigate();
  const { user, hasFuncion } = useAuth();
  const puedeGenerar = hasFuncion(FUNCION_INFORMES_GENERAR);
  const puedeCrearModelo = hasFuncion(FUNCION_INFORMES_MODELOS_GESTIONAR) && hasPage(user, 'flito_informes_modelos');
  const estadoRuta = useLocation().state as { clienteId?: unknown } | null;
  const hoy = hoyBogota();
  const idSufijo = useId();

  const [clienteId, setClienteId] = useState<number | null>(
    typeof estadoRuta?.clienteId === 'number' && Number.isInteger(estadoRuta.clienteId) ? estadoRuta.clienteId : null);
  const [modeloId, setModeloId] = useState('');
  const [rango, setRango] = useState<Rango>(() => mesAnterior(hoy));
  const [errores, setErrores] = useState<Errores>({});
  const [generando, setGenerando] = useState(false);
  const [fallo, setFallo] = useState<Fallo>(null);
  const [duplicado, setDuplicado] = useState<InformeResumen | null>(null);

  const [clientes, setClientes] = useState<ClientesInforme>({ tipo: 'cargando' });
  const cargarClientes = useCallback(() => {
    setClientes({ tipo: 'cargando' });
    listarClientesInforme().then((r) => setClientes({ tipo: 'ok', clientes: r.clientes })).catch(() => setClientes({ tipo: 'error' }));
  }, []);
  const [modelos, setModelos] = useState<Modelos>({ tipo: 'cargando' });
  const cargarModelos = useCallback(() => {
    setModelos({ tipo: 'cargando' });
    listarModelosInforme().then((r) => setModelos({ tipo: 'ok', modelos: r.modelos })).catch(() => setModelos({ tipo: 'error' }));
  }, []);
  useEffect(() => {
    if (!puedeGenerar) return;
    cargarClientes();
    cargarModelos();
  }, [puedeGenerar, cargarClientes, cargarModelos]);

  const c = clientes.tipo === 'ok' ? clientes.clientes.find((x) => x.id === clienteId) ?? null : null;
  const m = modelos.tipo === 'ok' ? modelos.modelos.find((x) => x.id === modeloId) ?? null : null;
  const sinModelos = modelos.tipo === 'ok' && modelos.modelos.length === 0;
  const periodoValido = !validarPeriodo(rango, hoy);

  // D-b6: aviso sin bloquear si ya hay un informe del mismo cliente, modelo y periodo exacto.
  useEffect(() => {
    setDuplicado(null);
    if (!puedeGenerar || clienteId === null || !modeloId || !periodoValido) return;
    let vigente = true;
    buscarInformes({ companiaId: clienteId, modeloId, desde: rango.desde, hasta: rango.hasta, pagina: 1, tamano: 10 })
      .then((r) => {
        if (!vigente) return;
        setDuplicado(r.items.find((i) => i.periodo.desde === rango.desde && i.periodo.hasta === rango.hasta && i.modelo.id === modeloId) ?? null);
      })
      .catch(() => undefined); // El aviso es una ayuda: si la consulta falla, se genera igual.
    return () => { vigente = false; };
  }, [puedeGenerar, clienteId, modeloId, rango.desde, rango.hasta, periodoValido]);

  if (!puedeGenerar) {
    return (
      <div className={ENVOLTURA}>
        <PageHeaderCard title="Nuevo informe" icono="reportes" miga={MIGA} />
        <InlineAlert tono="info" titulo="No tiene permiso para generar informes.">
          Puede consultar los que ya existen en <Link to={RUTA_INFORMES} className="enlace-btn">Informes</Link>. Si necesita generar uno, pídale el permiso a un administrador.
        </InlineAlert>
      </div>
    );
  }

  const generar = async () => {
    const e: Errores = {
      cliente: clienteId === null ? 'Elija el cliente del informe.' : c && !c.datosFiscalesCompletos ? COPY_SIN_DATOS_FISCALES : undefined,
      modelo: !modeloId ? 'Elija un modelo de informe.' : undefined,
      periodo: validarPeriodo(rango, hoy),
    };
    setErrores(e);
    setFallo(null);
    if (e.cliente || e.modelo || e.periodo || clienteId === null) return;
    setGenerando(true);
    try {
      const informe = await generarInforme({ companiaId: clienteId, modeloId, desde: rango.desde, hasta: rango.hasta });
      // `replace`: «Atrás» desde el detalle vuelve a la lista, no al formulario ya usado (UX §2).
      navegar(`${RUTA_INFORMES}/${informe.id}`, { replace: true });
    } catch (err) {
      const { tipo, mensaje, tiempoAgotado } = errorInformes(err);
      if (tipo === 'sin_datos_fiscales') setErrores({ cliente: COPY_SIN_DATOS_FISCALES });
      else if (tipo === 'sin_datos') setErrores({ periodo: mensaje });
      else if (tiempoAgotado) {
        setFallo({ tono: 'warn', reintentar: false, verInformes: true,
          texto: 'La generación está tardando más de lo normal. Puede que el informe sí se haya creado: revise la lista de informes antes de volver a intentarlo.' });
      } else if (tipo === 'limite') setFallo({ tono: 'warn', texto: mensaje, reintentar: false, verInformes: false });
      else if (tipo === 'render') setFallo({ tono: 'danger', texto: mensaje, reintentar: true, verInformes: false });
      else setFallo({ tono: 'danger', reintentar: true, verInformes: false, texto: 'No pudimos generar el informe. Intente de nuevo; si vuelve a fallar, avise a soporte.' });
      setGenerando(false);
    }
  };

  const idCliente = `n-cliente-${idSufijo}`;
  const sinFuente = m ? m.secciones.filter((s) => SIN_FUENTE[s]) : [];
  const avisoFiscal = c && !c.datosFiscalesCompletos && !errores.cliente;

  return (
    <div className={ENVOLTURA}>
      <PageHeaderCard title="Nuevo informe" icono="reportes" miga={MIGA}
        subtitle="Elija el cliente, el modelo y el periodo. Verá la previa del PDF antes de enviarlo." />

      <form className="card m-0! flex w-full max-w-3xl flex-col gap-5" noValidate aria-busy={generando || undefined}
        onSubmit={(ev) => { ev.preventDefault(); void generar(); }}>
        <fieldset disabled={generando} className="m-0 flex min-w-0 flex-col gap-5 border-0 p-0">
          <legend className="sr-only">Datos del informe</legend>

          <div className="flex flex-col gap-2">
            <Campo id={idCliente} label="Cliente" error={errores.cliente} ayuda="Solo aparecen los clientes activos.">
              <ComboCliente id={idCliente} clientes={clientes} valor={clienteId} invalido={!!errores.cliente}
                onReintentar={cargarClientes}
                describedBy={errores.cliente ? `${idCliente}-error` : `${idCliente}-ayuda`}
                onElegir={(v) => { setClienteId(v); setErrores((x) => ({ ...x, cliente: undefined })); setFallo(null); }} />
            </Campo>
            {avisoFiscal && (
              <InlineAlert tono="warn">{COPY_SIN_DATOS_FISCALES}</InlineAlert>
            )}
            {(avisoFiscal || errores.cliente === COPY_SIN_DATOS_FISCALES) && hasPage(user, 'clients') && (
              <p className="m-0 text-sm"><Link to="/clients" className="enlace-btn font-medium">Abrir Clientes</Link></p>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <FlitSelect label="Modelo de informe" value={modeloId} required
              onChange={(v) => { setModeloId(v); setErrores((x) => ({ ...x, modelo: undefined })); }}
              disabled={sinModelos || modelos.tipo !== 'ok'}
              mensaje={modelos.tipo === 'error' ? 'No pudimos cargar los modelos.'
                : modelos.tipo === 'cargando' ? 'Cargando los modelos…'
                  : sinModelos ? 'Todavía no hay modelos de informe.' : null}
              fallo={modelos.tipo === 'error'} onReintentar={cargarModelos} textoReintento="Reintentar cargar los modelos"
              error={errores.modelo}
              opciones={[{ valor: '', etiqueta: 'Elija un modelo…' }, ...(modelos.tipo === 'ok' ? modelos.modelos.map((x) => ({ valor: x.id, etiqueta: x.nombre })) : [])]} />
            {sinModelos && (
              <InlineAlert tono="info" accion={puedeCrearModelo
                ? <button type="button" className={claseBoton('secondary', 'sm')} onClick={() => navegar(`${RUTA_INFORMES}/modelos`)}>Crear modelo</button>
                : undefined}>
                Para generar un informe necesita al menos un modelo: qué secciones lleva y si requiere revisión.
              </InlineAlert>
            )}
            {m && (
              <div className="rounded-[9px] border border-[color:var(--color-border)] bg-[var(--color-surface-sunken)] px-3.5 py-3 text-xs text-[color:var(--color-text-secondary)]" data-testid="resumen-modelo">
                <p className="m-0"><strong className="text-[color:var(--color-text-primary)]">{m.secciones.length} {m.secciones.length === 1 ? 'sección' : 'secciones'}:</strong> {m.secciones.map(etiquetaSeccion).join(' · ')}</p>
                <p className="m-0 mt-1">
                  {m.requiereRevision
                    ? 'Requiere revisión: el informe quedará «Por revisar» hasta que alguien lo confirme.'
                    : 'No requiere revisión: el informe queda «Generado» al terminar.'}
                </p>
                {sinFuente.length > 0 && (
                  <p className="m-0 mt-1">{sinFuente.map(etiquetaSeccion).join(' y ')} {sinFuente.length > 1 ? 'saldrán' : 'saldrá'} con «Sin dato en FLITO»: hoy no hay de dónde sacarlas.</p>
                )}
              </div>
            )}
          </div>

          {/* RangoFechas trae su propio rótulo («Periodo del informe»): sin <label> externo que apunte a nada. */}
          <div className="flex min-w-0 flex-col gap-1.5">
            <RangoFechas etiqueta="Periodo del informe" valor={rango} describedBy={errores.periodo ? 'n-periodo-error' : 'n-periodo-ayuda'}
              onCambio={(r) => { setRango(r); setErrores((x) => ({ ...x, periodo: undefined })); }} />
            {errores.periodo
              ? <p id="n-periodo-error" role="alert" className="m-0 text-xs font-medium text-[color:var(--flit-danger-ink)]">{errores.periodo}</p>
              : <p id="n-periodo-ayuda" className="m-0 text-xs text-[color:var(--color-text-secondary)]">Por defecto, el mes anterior. Máximo 24 meses.</p>}
          </div>

          {duplicado && (
            // La acción va debajo del texto y no en `accion`: el aviso del kit no envuelve y en 375 px
            // el botón a la derecha dejaba el texto a una palabra por línea.
            <InlineAlert tono="info">
              <p className="m-0">
                Ya hay un informe de este cliente con este modelo y periodo, generado el {fechaHora(duplicado.generadoEn)}. Puede abrirlo o generar otro.
              </p>
              <Link to={`${RUTA_INFORMES}/${duplicado.id}`} className={`${claseBoton('secondary', 'sm')} mt-2`}>Abrir el informe</Link>
            </InlineAlert>
          )}
        </fieldset>

        {generando && (
          <div className="flex flex-col gap-2">
            <AvisoProcesando texto={`Generando el informe de ${c?.nombre ?? 'este cliente'}… puede tardar hasta un minuto.`} />
            <p className="m-0 text-xs text-[color:var(--color-text-secondary)]">
              FLITO calcula las cifras del periodo, la IA escribe los hallazgos y se arma el PDF. No cierre esta página.
            </p>
          </div>
        )}
        {fallo && (
          <InlineAlert tono={fallo.tono} accion={fallo.reintentar
            ? <button type="submit" className={claseBoton('secondary', 'sm')}>Reintentar</button>
            : fallo.verInformes
              ? <button type="button" className={claseBoton('secondary', 'sm')} onClick={() => navegar(RUTA_INFORMES)}>Ver informes</button>
              : undefined}>
            {fallo.texto}
          </InlineAlert>
        )}

        <div className="flex flex-wrap items-center gap-3 border-t border-[color:var(--color-border)] pt-4">
          <GradientButton type="submit" ocupado={generando} disabled={sinModelos}>
            {generando ? 'Generando…' : 'Generar informe'}
          </GradientButton>
          <button type="button" className={claseBoton('ghost')} disabled={generando} onClick={() => navegar(RUTA_INFORMES)}>Cancelar</button>
          {!generando && <span className="text-xs text-[color:var(--color-text-secondary)]">Tarda hasta un minuto.</span>}
        </div>
      </form>
    </div>
  );
}
