// Maqueta — `/flito/informes/nuevo`: cliente → modelo y periodo → «Generar informe» (Épica #14911, PR b).
// Opción A de la spec (formulario de una página; la previa es la página del informe). La alternativa B (asistente en
// pasos) está descrita en docs/ux/epica-14911-informes.md §4.2 y la decide David (P-B1).
import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import PageHeaderCard from '@/components/flit/PageHeaderCard';
import FlitSelect from '@/components/flit/FlitSelect';
import RangoFechas, { type Rango } from '@/components/flit/RangoFechas';
import InlineAlert from '@/components/flit/InlineAlert';
import AvisoProcesando from '@/components/flit/AvisoProcesando';
import GradientButton, { claseBoton } from '@/components/flit/GradientButton';
import { Campo, ComboCliente, ENVOLTURA } from './piezas';
import { cliente, CLIENTES, espera, etiquetaSeccion, HALLAZGOS_IA, HOY, INFORMES, MODELOS, PUEDE, SECCIONES, VISTA, type Informe } from './mocks';

type Fallo = null | 'generico' | 'tiempo';

export default function NuevoInforme() {
  const navegar = useNavigate();
  const estadoRuta = useLocation().state as { clienteId?: number } | null;
  const sinModelos = VISTA === 'nuevo-sin-modelos';
  const [clienteId, setClienteId] = useState<number | null>(
    VISTA === 'nuevo-sin-datos-fiscales' ? 408 : estadoRuta?.clienteId ?? (VISTA.startsWith('nuevo-') && VISTA !== 'nuevo-sin-modelos' ? 401 : null));
  const [modeloId, setModeloId] = useState(VISTA.startsWith('nuevo-') && !sinModelos ? 'm1' : '');
  const [rango, setRango] = useState<Rango>({ desde: '2026-11-01', hasta: '2026-11-30' });
  const [errores, setErrores] = useState<{ cliente?: string; modelo?: string; periodo?: string }>(
    VISTA === 'nuevo-sin-datos-fiscales'
      ? { cliente: 'Este cliente no tiene documento o nombre registrados, y el informe los lleva en la portada. Complételos en Clientes y vuelva a generar.' }
      : {});
  const [generando, setGenerando] = useState(VISTA === 'nuevo-generando');
  const [fallo, setFallo] = useState<Fallo>(VISTA === 'nuevo-error' ? 'generico' : VISTA === 'nuevo-tiempo' ? 'tiempo' : null);

  const c = clienteId ? cliente(clienteId) : null;
  const m = MODELOS.find((x) => x.id === modeloId);

  if (!PUEDE.generar) {
    return (
      <div className={ENVOLTURA}>
        <PageHeaderCard title="Nuevo informe" icono="reportes" miga={[{ etiqueta: 'Informes', to: '/flito/informes' }]} />
        <InlineAlert tono="info" titulo="No tiene permiso para generar informes.">
          Puede consultar los que ya existen en <Link to="/flito/informes">Informes</Link>. Si necesita generar uno, pídale el permiso a un administrador.
        </InlineAlert>
      </div>
    );
  }

  const validarPeriodo = (r: Rango): string | undefined => {
    if (!r.desde || !r.hasta) return 'Elija el periodo del informe: la fecha inicial y la final.';
    if (r.hasta > HOY) return 'El periodo no puede terminar después de hoy.';
    const meses = (Number(r.hasta.slice(0, 4)) - Number(r.desde.slice(0, 4))) * 12 + Number(r.hasta.slice(5, 7)) - Number(r.desde.slice(5, 7));
    if (meses >= 24) return 'El periodo no puede pasar de 24 meses.';
    return undefined;
  };

  const generar = async () => {
    const e = {
      cliente: !clienteId ? 'Elija el cliente del informe.' : undefined,
      modelo: !modeloId ? 'Elija un modelo de informe.' : undefined,
      periodo: validarPeriodo(rango),
    };
    setErrores(e);
    setFallo(null);
    if (e.cliente || e.modelo || e.periodo || !c || !m) return;
    if (c.sinDatosFiscales) {
      setErrores({ cliente: 'Este cliente no tiene documento o nombre registrados, y el informe los lleva en la portada. Complételos en Clientes y vuelva a generar.' });
      return;
    }
    setGenerando(true);
    await espera(2500);
    const nuevo: Informe = {
      id: `n${Date.now()}`, clienteId: c.id, modeloId: m.id, modeloNombre: m.nombre, desde: rango.desde, hasta: rango.hasta,
      estado: m.requiereRevision ? 'por_revisar' : 'generado', origen: 'manual', generadoEn: new Date().toISOString(),
      generadoPor: 'Operador Demo', version: 1, hallazgos: HALLAZGOS_IA, hallazgosOrigen: 'ia', secciones: m.secciones, indicadores: m.indicadores,
    };
    INFORMES.unshift(nuevo);
    navegar(`/flito/informes/${nuevo.id}`);
  };

  const sinFuente = m ? SECCIONES.filter((s) => s.sinFuente && m.secciones.includes(s.clave)) : [];

  return (
    <div className={ENVOLTURA}>
      <PageHeaderCard title="Nuevo informe" icono="reportes" miga={[{ etiqueta: 'Informes', to: '/flito/informes' }]}
        subtitle="Elija el cliente, el modelo y el periodo. Verá la previa del PDF antes de enviarlo." />

      <form className="card m-0! flex w-full max-w-3xl flex-col gap-5" noValidate aria-busy={generando || undefined}
        onSubmit={(ev) => { ev.preventDefault(); void generar(); }}>
        <fieldset disabled={generando} className="m-0 flex min-w-0 flex-col gap-5 border-0 p-0">
          <legend className="sr-only">Datos del informe</legend>

          <Campo id="n-cliente" label="Cliente" error={errores.cliente}
            ayuda={c?.hijas ? `El informe incluye a sus ${c.hijas.length} compañías hijas: ${c.hijas.join(' y ')}.`
              : c?.padre ? `Solo esta compañía. Para toda la concesión, elija ${c.padre}.` : 'Solo aparecen los clientes activos.'}>
            <ComboCliente id="n-cliente" valor={clienteId} invalido={!!errores.cliente}
              describedBy={errores.cliente ? 'n-cliente-error' : 'n-cliente-ayuda'}
              onElegir={(v) => { setClienteId(v); setErrores((x) => ({ ...x, cliente: undefined })); }} />
          </Campo>
          {errores.cliente && c?.sinDatosFiscales && (
            <p className="-mt-3 m-0 text-sm"><Link to="/clients" className="enlace-btn font-medium">Abrir Clientes</Link></p>
          )}

          <div className="flex flex-col gap-2">
            <FlitSelect label="Modelo de informe" value={modeloId} required
              onChange={(v) => { setModeloId(v); setErrores((x) => ({ ...x, modelo: undefined })); }}
              disabled={sinModelos}
              mensaje={sinModelos ? 'Todavía no hay modelos de informe.' : null}
              error={errores.modelo}
              opciones={[{ valor: '', etiqueta: 'Elija un modelo…' }, ...(sinModelos ? [] : MODELOS.map((x) => ({ valor: x.id, etiqueta: x.nombre })))]} />
            {sinModelos && (
              <InlineAlert tono="info" accion={PUEDE.gestionarModelos
                ? <button type="button" className={claseBoton('secondary', 'sm')} onClick={() => navegar('/flito/informes/modelos')}>Crear modelo</button>
                : undefined}>
                Para generar un informe necesita al menos un modelo: qué secciones lleva y si requiere revisión.
              </InlineAlert>
            )}
            {m && (
              <div className="rounded-[9px] border border-[color:var(--color-border)] bg-[var(--color-surface-sunken)] px-3.5 py-3 text-xs text-[color:var(--color-text-secondary)]">
                <p className="m-0"><strong className="text-[color:var(--color-text-primary)]">{m.secciones.length} secciones:</strong> {m.secciones.map(etiquetaSeccion).join(' · ')}</p>
                <p className="m-0 mt-1">
                  {m.requiereRevision
                    ? 'Requiere revisión: el informe quedará «Por revisar» hasta que alguien lo confirme.'
                    : 'No requiere revisión: el informe queda «Generado» al terminar.'}
                </p>
                {sinFuente.length > 0 && (
                  <p className="m-0 mt-1">{sinFuente.map((s) => s.etiqueta).join(' y ')} {sinFuente.length > 1 ? 'saldrán' : 'saldrá'} con «Sin dato en FLITO»: hoy no hay de dónde sacarlas.</p>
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
        </fieldset>

        {generando && (
          <div className="flex flex-col gap-2">
            <AvisoProcesando texto={`Generando el informe de ${c?.nombre ?? CLIENTES[0].nombre}… puede tardar hasta un minuto.`} />
            <p className="m-0 text-xs text-[color:var(--color-text-secondary)]">
              FLITO calcula las cifras del periodo, la IA escribe los hallazgos y se arma el PDF. No cierre esta página.
            </p>
          </div>
        )}
        {fallo === 'generico' && (
          <InlineAlert tono="danger" accion={<button type="submit" className={claseBoton('secondary', 'sm')}>Reintentar</button>}>
            No pudimos generar el informe. Intente de nuevo; si vuelve a fallar, avise a soporte.
          </InlineAlert>
        )}
        {fallo === 'tiempo' && (
          <InlineAlert tono="warn" accion={<button type="button" className={claseBoton('secondary', 'sm')} onClick={() => navegar('/flito/informes')}>Ver informes</button>}>
            La generación está tardando más de lo normal. Puede que el informe sí se haya creado: revise la lista de informes antes de volver a intentarlo.
          </InlineAlert>
        )}

        <div className="flex flex-wrap items-center gap-3 border-t border-[color:var(--color-border)] pt-4">
          <GradientButton type="submit" ocupado={generando} disabled={sinModelos}>
            {generando ? 'Generando…' : 'Generar informe'}
          </GradientButton>
          <button type="button" className={claseBoton('ghost')} disabled={generando} onClick={() => navegar('/flito/informes')}>Cancelar</button>
          {!generando && <span className="text-xs text-[color:var(--color-text-secondary)]">Tarda hasta un minuto.</span>}
        </div>
      </form>
    </div>
  );
}
