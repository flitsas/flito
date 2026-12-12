// Épica #14911 (ADR-0061, PR c2) — Panel lateral de alta / edición de una programación de informes y modal de
// eliminar (UX `docs/ux/epica-14911-informes.md` §18.5; maqueta aprobada `Programaciones.tsx`).
//
// D-c1: cada informe programado queda «Por revisar»; nada sale solo. D-c12: sin retroactividad (el primer corte es el
// siguiente disparo). La previa «Primer informe» se calcula en el navegador con el espejo de la regla del API; tras
// guardar manda lo que responde el API. Ley 1581 (AGENTS §14): los destinatarios llegan de `GET /programaciones/:id`
// (el API registra la lectura) y salen solo en el BODY de `POST`/`PUT`.
import { useCallback, useEffect, useId, useState, type RefObject } from 'react';
import { Link } from 'react-router-dom';
import {
  ASUNTO_INFORME_MAX, ASUNTO_INFORME_POR_DEFECTO, CUERPO_INFORME_MAX, CUERPO_INFORME_POR_DEFECTO, DIA_DEL_MES_INFORME_MAX,
  FRECUENCIAS_INFORME, FUNCION_INFORMES_MODELOS_GESTIONAR,
  type FrecuenciaInforme, type ModeloInformeLista, type ProgramacionInforme, type ProgramacionInformeResumen,
} from '@operaciones/shared-types';
import FlitModal from '../../components/flit/FlitModal';
import FlitSelect from '../../components/flit/FlitSelect';
import FlitSwitch from '../../components/flit/FlitSwitch';
import InlineAlert from '../../components/flit/InlineAlert';
import GradientButton, { claseBoton } from '../../components/flit/GradientButton';
import { flitInp } from '../../components/flit/flitPageKit';
import { Esqueleto } from '../../components/torre-cliente/piezas';
import { useAuth } from '../../lib/auth';
import { hasPage } from '../../lib/permissions';
import {
  borrarProgramacion, camposDelError, crearProgramacion, falloProgramacion, guardarProgramacion, obtenerProgramacion,
  proximoCorteInforme, renderPlantillaInforme, variablesInvalidas,
} from '../../lib/informes';
import { AyudaConContador, CampoCorreos, correosListos } from './CampoCorreos';
import {
  Campo, ComboCliente, FRECUENCIAS_UI, cuandoCorta, fechaCorta, horaLarga, periodoInforme, type ClientesInforme,
} from './piezasInformes';

export type Edicion = { modo: 'nueva' } | { modo: 'editar'; id: string } | null;
type CampoError = 'cliente' | 'modelo' | 'frecuencia' | 'para' | 'cc' | 'asunto' | 'cuerpo';
type Modelos = { tipo: 'cargando' } | { tipo: 'error' } | { tipo: 'ok'; modelos: ModeloInformeLista[] };

const COPY_SIN_FISCALES = 'Este cliente no tiene documento o nombre registrados, y el informe los lleva en la portada. Complételos en Clientes antes de programarlo.';
const VARIABLES_TXT = '{cliente}, {periodo}, {desde} y {hasta}';

/** «Primer informe: 5 ene 2027, 7:00 a. m.» con la fecha `YYYY-MM-DD` del disparo. */
const cuandoDisparo = (fecha: string, hora: number): string => `${fechaCorta(fecha)}, ${horaLarga(hora)}`;

export function PanelProgramacion({ edicion, clientes, onReintentarClientes, modelos, onReintentarModelos, restoreFocus, onCerrar, onGuardado }: {
  edicion: Exclude<Edicion, null>; clientes: ClientesInforme; onReintentarClientes: () => void;
  modelos: Modelos; onReintentarModelos: () => void; restoreFocus: RefObject<HTMLElement | null>;
  onCerrar: () => void; onGuardado: (p: ProgramacionInforme, nueva: boolean) => void;
}) {
  const [carga, setCarga] = useState<{ tipo: 'cargando' } | { tipo: 'error' } | { tipo: 'ok'; base: ProgramacionInforme | null }>(
    edicion.modo === 'nueva' ? { tipo: 'ok', base: null } : { tipo: 'cargando' });
  const cargar = useCallback(() => {
    if (edicion.modo !== 'editar') return;
    setCarga({ tipo: 'cargando' });
    obtenerProgramacion(edicion.id).then((base) => setCarga({ tipo: 'ok', base })).catch(() => setCarga({ tipo: 'error' }));
  }, [edicion]);
  useEffect(() => { cargar(); }, [cargar]);

  const titulo = edicion.modo === 'editar' ? 'Editar programación' : 'Nueva programación';
  if (carga.tipo !== 'ok') {
    return (
      <FlitModal title={titulo} antetitulo="Programación de informes" lateral onClose={onCerrar} restoreFocusRef={restoreFocus}>
        <div className="flex min-w-0 flex-col gap-4 p-4 sm:p-5">
          {carga.tipo === 'cargando' ? (
            <>
              <p role="status" className="m-0 text-sm text-[color:var(--color-text-secondary)]">Cargando la programación…</p>
              <Esqueleto alto={360} etiqueta="Cargando la programación" />
            </>
          ) : (
            <InlineAlert tono="danger">
              <p className="m-0">No pudimos cargar la programación. Intente de nuevo.</p>
              <button type="button" className={`${claseBoton('secondary', 'sm')} mt-2`} onClick={cargar}>Reintentar</button>
            </InlineAlert>
          )}
        </div>
        <div className="mt-auto flex flex-wrap gap-2 border-t border-[color:var(--color-border)] p-4 sm:p-5">
          <button type="button" className={claseBoton('ghost')} onClick={onCerrar}>Cancelar</button>
        </div>
      </FlitModal>
    );
  }
  return (
    <Formulario titulo={titulo} base={carga.base} clientes={clientes} onReintentarClientes={onReintentarClientes} modelos={modelos}
      onReintentarModelos={onReintentarModelos} restoreFocus={restoreFocus} onCerrar={onCerrar} onGuardado={onGuardado} />
  );
}

function Formulario({ titulo, base, clientes, onReintentarClientes, modelos, onReintentarModelos, restoreFocus, onCerrar, onGuardado }: {
  titulo: string; base: ProgramacionInforme | null; clientes: ClientesInforme; onReintentarClientes: () => void;
  modelos: Modelos; onReintentarModelos: () => void; restoreFocus: RefObject<HTMLElement | null>;
  onCerrar: () => void; onGuardado: (p: ProgramacionInforme, nueva: boolean) => void;
}) {
  const id = useId();
  const { user, hasFuncion } = useAuth();
  const [clienteId, setClienteId] = useState<number | null>(base?.compania.id ?? null);
  const [modeloId, setModeloId] = useState(base?.modelo.valido ? base.modelo.id : '');
  const [frecuencia, setFrecuencia] = useState<FrecuenciaInforme>(base?.frecuencia ?? 'mensual');
  const [dia, setDia] = useState(String(base?.diaDelMes ?? 5));
  const [hora, setHora] = useState(String(base?.hora ?? 7));
  const [para, setPara] = useState<string[]>(base?.para ?? []);
  const [cc, setCc] = useState<string[]>(base?.cc ?? []);
  const [asunto, setAsunto] = useState(base?.asunto ?? ASUNTO_INFORME_POR_DEFECTO);
  const [cuerpo, setCuerpo] = useState(base?.cuerpo ?? CUERPO_INFORME_POR_DEFECTO);
  const [activa, setActiva] = useState(base?.activa ?? true);
  const [errores, setErrores] = useState<Partial<Record<CampoError, string>>>(
    base && !base.modelo.valido ? { modelo: 'El modelo de esta programación se eliminó. Elija otro para que vuelva a generar informes.' } : {});
  const [sinFiscales, setSinFiscales] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [falloRed, setFalloRed] = useState(false);
  const limpiar = (...c: CampoError[]) => setErrores((x) => { const n = { ...x }; for (const k of c) delete n[k]; return n; });

  const lista = clientes.tipo === 'ok' ? clientes.clientes : [];
  const cliente = base ? base.compania : lista.find((c) => c.id === clienteId) ?? null;
  const programables = modelos.tipo === 'ok' ? modelos.modelos.filter((m) => m.permiteProgramacion) : [];
  const diaN = frecuencia === 'diaria' ? null : Number(dia);
  const horaN = Number(hora);
  const cambioHorario = !!base && (base.frecuencia !== frecuencia || base.diaDelMes !== diaN || base.hora !== horaN || (!base.activa && activa));
  // Sin cambios de horario en edición: manda el `proximoCorte` del API; si no, el espejo de la regla (primer corte).
  const corte = base && !cambioHorario && base.proximoCorte
    ? { fecha: base.proximoCorte.disparo.slice(0, 10), desde: base.proximoCorte.desde, hasta: base.proximoCorte.hasta }
    : proximoCorteInforme(frecuencia, diaN, horaN);
  const asuntoPrevio = cliente ? renderPlantillaInforme(asunto, { cliente: cliente.nombre, desde: corte.desde, hasta: corte.hasta }) : null;

  const errPlantilla = (t: string, vacio: string): string | undefined => {
    if (!t.trim()) return vacio;
    const malas = variablesInvalidas(t);
    return malas.length ? `${malas[0]} no es una variable válida. Use {cliente}, {periodo}, {desde} o {hasta}.` : undefined;
  };
  const enfocarError = () => requestAnimationFrame(() => document.querySelector<HTMLElement>('.kit-modal [aria-invalid="true"]')?.focus());

  const guardar = async () => {
    const elegido = lista.find((c) => c.id === clienteId);
    const e: Partial<Record<CampoError, string>> = {
      cliente: !base && clienteId === null ? 'Elija el cliente.' : !base && elegido && !elegido.datosFiscalesCompletos ? COPY_SIN_FISCALES : undefined,
      modelo: !modeloId ? 'Elija el modelo del informe.' : undefined,
      para: para.length === 0 ? 'Escriba al menos un correo en Para.' : undefined,
      asunto: errPlantilla(asunto, 'Escriba el asunto.'),
      cuerpo: errPlantilla(cuerpo, 'Escriba el mensaje.'),
    };
    setSinFiscales(e.cliente === COPY_SIN_FISCALES);
    setErrores(Object.fromEntries(Object.entries(e).filter(([, v]) => v)) as Partial<Record<CampoError, string>>);
    if (Object.values(e).some(Boolean) || !correosListos(para, cc)) { enfocarError(); return; }
    setOcupado(true); setFalloRed(false);
    const cuerpoApi = { modeloId, frecuencia, diaDelMes: diaN, hora: horaN, activa, para, cc, asunto: asunto.trim(), cuerpo };
    try {
      const p = base ? await guardarProgramacion(base.id, cuerpoApi) : await crearProgramacion({ companiaId: clienteId as number, ...cuerpoApi });
      onGuardado(p, !base);
    } catch (err) {
      const f = falloProgramacion(err);
      const modelo = programables.find((m) => m.id === modeloId)?.nombre ?? '';
      if (f === 'duplicada') {
        setErrores({ frecuencia: `${cliente?.nombre ?? 'Este cliente'} ya tiene una programación ${FRECUENCIAS_UI[frecuencia].etiqueta.toLowerCase()} con el modelo «${modelo}», aunque esté en pausa. Edítela en lugar de crear otra.` });
      } else if (f === 'sin_datos_fiscales') {
        setSinFiscales(true);
        setErrores({ cliente: COPY_SIN_FISCALES });
      } else if (f === 'modelo_no_programable') {
        setErrores({ modelo: 'Este modelo ya no permite programación. Elija otro o actívela en Modelos de informe.' });
      } else if (f === 'campos') {
        const campos = camposDelError(err);
        const tiene = (r: string) => campos.some((c) => c === r || c.startsWith(`${r}.`));
        setErrores({
          ...(tiene('para') ? { para: 'Revise los correos de Para.' } : {}),
          ...(tiene('cc') ? { cc: 'Revise los correos de CC.' } : {}),
          ...(tiene('asunto') ? { asunto: 'Revise el asunto: una sola línea de hasta 200 caracteres, con variables válidas.' } : {}),
          ...(tiene('cuerpo') ? { cuerpo: 'Revise el mensaje: hasta 5.000 caracteres, con variables válidas.' } : {}),
        });
      } else {
        setFalloRed(true);
      }
      setOcupado(false);
      enfocarError();
    }
  };

  return (
    <FlitModal title={titulo} antetitulo="Programación de informes" lateral onClose={onCerrar} restoreFocusRef={restoreFocus} cierreBloqueado={ocupado}>
      <form className="flex min-h-0 flex-1 flex-col" noValidate onSubmit={(ev) => { ev.preventDefault(); void guardar(); }}>
        <fieldset disabled={ocupado} className="m-0 flex min-w-0 flex-col gap-5 overflow-y-auto border-0 p-4 sm:p-5">
          <legend className="sr-only">Datos de la programación</legend>
          {falloRed && <InlineAlert tono="danger">No pudimos guardar la programación. Intente de nuevo.</InlineAlert>}

          {base ? (
            <div className="flex flex-col gap-1.5">
              <p className="m-0 text-[0.8125rem] font-semibold" id={`${id}-cli`}>Cliente</p>
              <p className="m-0 text-sm font-medium" aria-labelledby={`${id}-cli`}>{base.compania.nombre}</p>
              <p className="m-0 text-xs text-[color:var(--color-text-secondary)]">El cliente no se cambia. Para otro cliente, cree otra programación.</p>
            </div>
          ) : (
            <Campo id={`${id}-cliente`} label="Cliente" error={errores.cliente} ayuda="Solo aparecen los clientes activos.">
              <ComboCliente id={`${id}-cliente`} clientes={clientes} valor={clienteId} onReintentar={onReintentarClientes}
                onElegir={(v) => { setClienteId(v); setSinFiscales(false); limpiar('cliente', 'frecuencia'); }}
                invalido={!!errores.cliente} describedBy={errores.cliente ? `${id}-cliente-error` : `${id}-cliente-ayuda`} />
            </Campo>
          )}
          {sinFiscales && errores.cliente && hasPage(user, 'clients') && (
            <Link to="/clients" className={`${claseBoton('secondary', 'sm')} -mt-3 self-start`}>Abrir Clientes</Link>
          )}

          {modelos.tipo === 'ok' && programables.length === 0 ? (
            <div className="flex flex-col gap-1.5">
              <InlineAlert tono="info" titulo="Ningún modelo permite programación.">
                Para programar un informe, active «Permite programación» en un modelo.
                {hasFuncion(FUNCION_INFORMES_MODELOS_GESTIONAR) && <> <Link to="/flito/informes/modelos" className="enlace-btn">Ir a Modelos de informe</Link></>}
              </InlineAlert>
              {errores.modelo && <p role="alert" className="m-0 text-xs font-medium text-[color:var(--flit-danger-ink)]">{errores.modelo}</p>}
            </div>
          ) : (
            <FlitSelect label="Modelo" value={modeloId} error={errores.modelo}
              ayuda="Solo aparecen los modelos que permiten programación."
              mensaje={modelos.tipo === 'error' ? 'No pudimos cargar los modelos.' : null}
              fallo={modelos.tipo === 'error'} onReintentar={onReintentarModelos} textoReintento="Reintentar cargar los modelos"
              onChange={(v) => { setModeloId(v); limpiar('modelo', 'frecuencia'); }}
              opciones={[{ valor: '', etiqueta: modelos.tipo === 'cargando' ? 'Cargando los modelos…' : 'Elija un modelo…' },
                ...programables.map((m) => ({ valor: m.id, etiqueta: m.nombre }))]} />
          )}

          <fieldset className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0">
            <legend className="mb-1 text-[0.8125rem] font-semibold">Cuándo se genera</legend>
            <div className="grid grid-cols-2 gap-3 [&>*:first-child]:col-span-2">
              <FlitSelect label="Frecuencia" value={frecuencia} error={errores.frecuencia}
                onChange={(v) => { setFrecuencia(v as FrecuenciaInforme); limpiar('frecuencia'); }}
                opciones={FRECUENCIAS_INFORME.map((f) => ({ valor: f, etiqueta: FRECUENCIAS_UI[f].etiqueta }))} />
              {frecuencia !== 'diaria' && (
                <FlitSelect label="Día" value={dia} onChange={(v) => { setDia(v); limpiar('frecuencia'); }} ayuda={`Del 1 al ${DIA_DEL_MES_INFORME_MAX}.`}
                  opciones={Array.from({ length: DIA_DEL_MES_INFORME_MAX }, (_, i) => ({ valor: String(i + 1), etiqueta: String(i + 1) }))} />
              )}
              <FlitSelect label="Hora" value={hora} onChange={setHora} ayuda="Hora de Colombia."
                opciones={Array.from({ length: 24 }, (_, h) => ({ valor: String(h), etiqueta: horaLarga(h) }))} />
            </div>
            <div className="flex flex-col gap-1 rounded-[9px] bg-[var(--color-surface-sunken)] px-3 py-2.5 text-xs text-[color:var(--color-text-secondary)]" role="status" aria-live="polite">
              <p className="m-0 text-sm font-medium text-[color:var(--color-text-primary)]">{cuandoCorta(frecuencia, diaN, horaN)}</p>
              <p className="m-0">{FRECUENCIAS_UI[frecuencia].cubre}</p>
              {activa ? (
                <p className="m-0">
                  {base && !cambioHorario ? 'Próximo informe' : 'Primer informe'}: {cuandoDisparo(corte.fecha, horaN)}, con el periodo {periodoInforme(corte).toLowerCase()}.
                </p>
              ) : (
                <p className="m-0">En pausa: no genera informes hasta que la vuelva a encender.</p>
              )}
              {(!base || cambioHorario) && <p className="m-0">No genera informes de periodos que ya pasaron: para esos, use «Nuevo informe».</p>}
              <p className="m-0">Cada informe queda «Por revisar»: nada se envía al cliente sin que alguien lo confirme y lo envíe.</p>
            </div>
            {cambioHorario && (
              <InlineAlert tono="info">Al cambiar la frecuencia, el día o la hora, la programación empieza de nuevo desde el próximo corte.</InlineAlert>
            )}
          </fieldset>

          <fieldset className="m-0 flex min-w-0 flex-col gap-4 border-0 border-t border-[color:var(--color-border)] p-0 pt-4">
            <legend className="sr-only">Correo propuesto</legend>
            <p className="m-0 text-xs text-[color:var(--color-text-secondary)]">
              Al enviar cada informe, «Enviar al cliente» se abre con estos datos. Se pueden cambiar en ese momento.
            </p>
            <CampoCorreos id={`${id}-para`} label="Para" valor={para} onCambio={(v) => { setPara(v); limpiar('para'); }} error={errores.para}
              ayuda="Escriba un correo y pulse Enter o coma. Entre 1 y 10." />
            <CampoCorreos id={`${id}-cc`} label="CC (opcional)" valor={cc} onCambio={(v) => { setCc(v); limpiar('cc'); }} error={errores.cc}
              otros={para} otrosNombre="Para" ayuda="Hasta 10." />
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor={`${id}-asunto`} className="text-[0.8125rem] font-semibold">Asunto</label>
              <input id={`${id}-asunto`} className={flitInp} value={asunto} maxLength={ASUNTO_INFORME_MAX} aria-invalid={!!errores.asunto || undefined}
                aria-describedby={`${id}-asunto-a ${id}-vars${errores.asunto ? ` ${id}-asunto-e` : ''}`}
                onChange={(e) => { setAsunto(e.target.value.replace(/[\r\n]+/g, ' ')); limpiar('asunto'); }} />
              <AyudaConContador id={`${id}-asunto-a`} n={asunto.length} max={ASUNTO_INFORME_MAX}
                texto={asuntoPrevio ? <>Así se verá: <span className="break-words text-[color:var(--color-text-primary)]">{asuntoPrevio}</span></> : 'Una sola línea.'} />
              {errores.asunto && <p id={`${id}-asunto-e`} role="alert" className="m-0 text-xs font-medium text-[color:var(--flit-danger-ink)]">{errores.asunto}</p>}
            </div>
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor={`${id}-cuerpo`} className="text-[0.8125rem] font-semibold">Mensaje</label>
              <textarea id={`${id}-cuerpo`} rows={8} maxLength={CUERPO_INFORME_MAX} value={cuerpo} aria-invalid={!!errores.cuerpo || undefined}
                aria-describedby={`${id}-cuerpo-a ${id}-vars${errores.cuerpo ? ` ${id}-cuerpo-e` : ''}`}
                onChange={(e) => { setCuerpo(e.target.value); limpiar('cuerpo'); }} className={`${flitInp} resize-y leading-relaxed`} />
              <AyudaConContador id={`${id}-cuerpo-a`} texto="Texto sin formato. Los saltos de línea se respetan." n={cuerpo.length} max={CUERPO_INFORME_MAX} />
              {errores.cuerpo && <p id={`${id}-cuerpo-e`} role="alert" className="m-0 text-xs font-medium text-[color:var(--flit-danger-ink)]">{errores.cuerpo}</p>}
            </div>
            <p id={`${id}-vars`} className="m-0 text-xs text-[color:var(--color-text-secondary)]">
              En el asunto y el mensaje puede usar {VARIABLES_TXT}: FLITO las cambia por el nombre del cliente y las fechas de cada informe.
            </p>
          </fieldset>

          <div className="flex items-start justify-between gap-4 border-t border-[color:var(--color-border)] pt-4">
            <div className="min-w-0">
              <p className="m-0 text-sm font-medium" aria-hidden="true">Activa</p>
              <p id={`${id}-activa`} className="m-0 text-xs text-[color:var(--color-text-secondary)]">Apagada, no genera informes hasta que la vuelva a encender.</p>
            </div>
            <FlitSwitch checked={activa} onToggle={setActiva} etiqueta="Activa" describedBy={`${id}-activa`} ocupado={ocupado} />
          </div>
        </fieldset>

        <div className="mt-auto flex flex-wrap gap-2 border-t border-[color:var(--color-border)] p-4 sm:p-5">
          <GradientButton type="submit" ocupado={ocupado}>{ocupado ? 'Guardando…' : base ? 'Guardar cambios' : 'Crear programación'}</GradientButton>
          <button type="button" className={claseBoton('ghost')} disabled={ocupado} onClick={onCerrar}>Cancelar</button>
        </div>
      </form>
    </FlitModal>
  );
}

/** «¿Eliminar esta programación?» (UX §18.5). Los informes que ya generó no cambian. */
export function ModalEliminarProgramacion({ p, onCerrar, onEliminada }: {
  p: ProgramacionInformeResumen; onCerrar: () => void; onEliminada: () => void;
}) {
  const [ocupado, setOcupado] = useState(false);
  const [fallo, setFallo] = useState(false);
  const eliminar = async () => {
    setOcupado(true); setFallo(false);
    try {
      await borrarProgramacion(p.id);
      onEliminada();
    } catch {
      setFallo(true);
      setOcupado(false);
    }
  };
  return (
    <FlitModal title="¿Eliminar esta programación?" onClose={onCerrar} cierreBloqueado={ocupado} icono="papelera">
      <div className="flex flex-col gap-3 p-4 text-sm sm:p-5">
        {fallo && <InlineAlert tono="danger">No pudimos eliminar la programación. Intente de nuevo.</InlineAlert>}
        <p className="m-0">
          <strong>{p.compania.nombre}</strong> deja de tener el informe {FRECUENCIAS_UI[p.frecuencia].etiqueta.toLowerCase()} «{p.modelo.nombre}» ({cuandoCorta(p.frecuencia, p.diaDelMes, p.hora, true)}).
        </p>
        <p className="m-0 text-[color:var(--color-text-secondary)]">Los informes que ya generó no cambian y siguen en la lista.</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <GradientButton variant="alerta" ocupado={ocupado} onClick={() => void eliminar()}>
            {ocupado ? 'Eliminando…' : 'Eliminar programación'}
          </GradientButton>
          <button type="button" className={claseBoton('ghost')} disabled={ocupado} onClick={onCerrar}>Cancelar</button>
        </div>
      </div>
    </FlitModal>
  );
}
