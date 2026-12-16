// Maqueta (c) — `/flito/informes/programaciones`: pestaña «Programaciones» dentro de Informes (D-c8: mismo PageSlug,
// sin entrada de menú nueva; solo con `informes.programar`). Lista + panel lateral de alta/edición + eliminar (UX §18).
// Descartable. El resumen de la lista NO lleva correos (solo `destinatarios: n`); el panel de edición sí (GET con
// `logPiiAccess`). Filtros en el body de `POST /programaciones/buscar`.
import { useEffect, useId, useMemo, useRef, useState, type RefObject } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import PageHeaderCard from '@/components/flit/PageHeaderCard';
import Pestanas from '@/components/flit/Pestanas';
import DataTable, { type ColumnaTabla } from '@/components/flit/DataTable';
import FlitSelect from '@/components/flit/FlitSelect';
import FlitModal from '@/components/flit/FlitModal';
import FlitSwitch from '@/components/flit/FlitSwitch';
import InlineAlert from '@/components/flit/InlineAlert';
import StatusChip from '@/components/flit/StatusChip';
import { MenuFila } from '@/components/flit/MenuFila';
import GradientButton, { claseBoton } from '@/components/flit/GradientButton';
import { flitInp } from '@/components/flit/flitPageKit';
import { Icono } from '@/components/flit/kit/Icono';
import { toastOk } from '@/components/flit/ToastFlito';
import type { EstadoUi } from '@/components/flit/Cargador';
import { AyudaConContador, Campo, CampoCorreos, ComboCliente, correoValido, ENVOLTURA, PESTANAS_INFORMES } from './piezas';
import {
  ASUNTO_POR_DEFECTO, CUERPO_POR_DEFECTO, FRECUENCIAS, MODELOS, PROGRAMACIONES, PUEDE, RESULTADOS, VARIABLES, VISTA, cliente, cuandoCorta, espera,
  fecha, horaLarga, periodo, proximoCorte, renderPlantilla, variablesInvalidas, type Frecuencia, type Programacion,
} from './mocks';

const MAX_ASUNTO = 200;
const MAX_CUERPO = 5000;
const ATENCION = ['sin_modelo', 'cliente_sin_datos_fiscales', 'cliente_no_disponible', 'cortes_omitidos'];
const etiquetaFrec = (f: Frecuencia) => FRECUENCIAS.find((x) => x.valor === f)!.etiqueta;

type Edicion = { modo: 'nueva' } | { modo: 'editar'; p: Programacion } | null;

function edicionInicial(): Edicion {
  if (VISTA === 'programacion-nueva' || VISTA === 'programacion-duplicada' || VISTA === 'programacion-sin-datos-fiscales') return { modo: 'nueva' };
  if (VISTA === 'programacion-editar') return { modo: 'editar', p: PROGRAMACIONES[0] };
  if (VISTA === 'programacion-sin-modelo') return { modo: 'editar', p: PROGRAMACIONES[4] };
  return null;
}

export default function Programaciones() {
  const navegar = useNavigate();
  const [items, setItems] = useState<Programacion[]>(VISTA === 'programaciones-vacio' ? [] : PROGRAMACIONES);
  const [clienteId, setClienteId] = useState<number | null>(null);
  const [status, setStatus] = useState<EstadoUi>('loading');
  const [edicion, setEdicion] = useState<Edicion>(edicionInicial());
  const [borrando, setBorrando] = useState<Programacion | null>(VISTA === 'programacion-eliminar' ? PROGRAMACIONES[1] : null);
  const disparador = useRef<HTMLElement | null>(null);

  const filas = useMemo(() => items.filter((p) => clienteId === null || p.clienteId === clienteId), [items, clienteId]);
  useEffect(() => {
    let vivo = true;
    setStatus('loading');
    if (VISTA === 'programaciones-cargando') return;
    espera(300).then(() => { if (vivo) setStatus(VISTA === 'programaciones-error' ? 'error' : filas.length ? 'ready' : 'empty'); });
    return () => { vivo = false; };
  }, [filas.length, clienteId]);

  const abrir = (e: Edicion) => { disparador.current = document.activeElement as HTMLElement; setEdicion(e); };
  const alternar = (p: Programacion) => {
    setItems((xs) => xs.map((x) => (x.id === p.id ? { ...x, activa: !x.activa } : x)));
    if (p.activa) toastOk('Programación en pausa. No generará informes hasta que la reanude.');
    else {
      const pc = proximoCorte(p.frecuencia, p.dia, p.hora);
      toastOk(`Programación reanudada. Próximo informe: ${fecha(pc.disparo)}, ${horaLarga(p.hora)}.`);
    }
  };
  const atencion = items.filter((p) => p.activa && p.ultimoResultado && ATENCION.includes(p.ultimoResultado)).length;

  const columnas: ColumnaTabla<Programacion>[] = [
    { key: 'cliente', header: 'Cliente', render: (p) => {
      const c = cliente(p.clienteId);
      return (
        <div className="min-w-0">
          <span className="font-semibold text-[color:var(--color-heading)]">{c.nombre}</span>
          <span className="block text-xs text-[color:var(--color-text-secondary)]">{p.para.length + p.cc.length === 1 ? '1 destinatario' : `${p.para.length + p.cc.length} destinatarios`}</span>
        </div>
      );
    } },
    { key: 'modelo', header: 'Modelo', render: (p) => (p.modeloValido ? p.modeloNombre : (
      <span className="flex flex-col items-start gap-1">
        <StatusChip tone="warning">Sin modelo válido</StatusChip>
        <span className="text-xs text-[color:var(--color-text-secondary)]">Era «{p.modeloNombre}»</span>
      </span>
    )) },
    { key: 'cuando', header: 'Cuándo', render: (p) => (
      <span>
        <span className="font-medium">{etiquetaFrec(p.frecuencia)}</span>
        <span className="block text-xs text-[color:var(--color-text-secondary)]">{cuandoCorta(p.frecuencia, p.dia, p.hora)}</span>
      </span>
    ) },
    { key: 'proximo', header: 'Próximo informe', render: (p) => {
      if (!p.activa) return <span className="flex flex-col items-start gap-1"><StatusChip tone="neutral">En pausa</StatusChip><span className="text-xs text-[color:var(--color-text-secondary)]">No genera informes.</span></span>;
      if (!p.modeloValido) return <span className="text-xs text-[color:var(--color-text-secondary)]">No genera hasta que tenga un modelo.</span>;
      const pc = proximoCorte(p.frecuencia, p.dia, p.hora);
      return (
        <span>
          <span className="whitespace-nowrap">{fecha(pc.disparo)}, {horaLarga(p.hora)}</span>
          <span className="block text-xs text-[color:var(--color-text-secondary)]">Periodo: {periodo(pc.desde, pc.hasta)}</span>
        </span>
      );
    } },
    { key: 'resultado', header: 'Último resultado', render: (p) => {
      if (!p.ultimoResultado) return <span className="text-xs text-[color:var(--color-text-secondary)]">Todavía no ha generado ningún informe.</span>;
      const r = RESULTADOS[p.ultimoResultado];
      return (
        <span className="flex max-w-[22rem] flex-col items-start gap-1">
          <span className="flex flex-wrap items-center gap-2">
            <StatusChip tone={r.tone}>{r.chip}</StatusChip>
            {p.ultimoCorteEn && <span className="text-xs text-[color:var(--color-text-secondary)]">{fecha(p.ultimoCorteEn)}</span>}
          </span>
          <span className="text-xs text-[color:var(--color-text-secondary)]">{r.frase}</span>
          {p.ultimoInformeId && (
            <button type="button" className="enlace-btn text-xs" onClick={(e) => { e.stopPropagation(); navegar(`/flito/informes/${p.ultimoInformeId}`); }}>
              Ver el informe
            </button>
          )}
        </span>
      );
    } },
    { key: 'acciones', header: <span className="sr-only">Acciones</span>, acciones: true, render: (p) => (
      <span onClick={(e) => e.stopPropagation()}>
        <MenuFila etiqueta={`Acciones de la programación de ${cliente(p.clienteId).nombre}`} opciones={[
          { id: 'editar', texto: 'Editar', onElegir: () => abrir({ modo: 'editar', p }) },
          p.activa
            ? { id: 'pausar', texto: 'Pausar', onElegir: () => alternar(p) }
            : { id: 'reanudar', texto: 'Reanudar', onElegir: () => alternar(p), motivo: 'Empieza en el próximo corte; no genera los que pasaron en pausa.' },
          { id: 'eliminar', texto: 'Eliminar', tono: 'peligro', onElegir: () => setBorrando(p) },
        ]} />
      </span>
    ) },
  ];

  if (!PUEDE.programar) {
    return (
      <div className={ENVOLTURA}>
        <PageHeaderCard title="Informes" icono="reportes" />
        <InlineAlert tono="info" titulo="No tiene permiso para programar informes.">
          Puede consultar los informes en Informes. Si necesita programar uno, pídale el permiso a un administrador.
        </InlineAlert>
      </div>
    );
  }

  return (
    <div className={ENVOLTURA}>
      <PageHeaderCard title="Informes" icono="reportes"
        subtitle="FLITO prepara solo el informe de cada cliente en cada corte. Quedan por revisar: nada se envía sin que alguien lo confirme."
        actions={
          <button type="button" className={claseBoton('primary')} onClick={() => abrir({ modo: 'nueva' })}>
            <Icono nombre="mas" size={18} /> Nueva programación
          </button>
        } />
      <Pestanas etiqueta="Secciones de Informes" pestanas={PESTANAS_INFORMES} />

      {atencion > 0 && status === 'ready' && (
        <InlineAlert tono="warn">
          {atencion === 1 ? '1 programación activa no está generando informes.' : `${atencion} programaciones activas no están generando informes.`} Revise su último resultado: cada uno dice qué corregir.
        </InlineAlert>
      )}

      <section className="card m-0! flex min-w-0 flex-col gap-4" aria-label="Lista de programaciones">
        <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[minmax(0,22rem)_auto]">
          <div className="flex min-w-0 flex-col gap-1.5">
            <label htmlFor="prog-f-cliente" className="text-[0.8125rem] font-semibold">Cliente</label>
            <ComboCliente id="prog-f-cliente" valor={clienteId} onElegir={setClienteId} conTodos />
          </div>
          <div>{clienteId !== null && <button type="button" className={claseBoton('ghost', 'sm')} onClick={() => setClienteId(null)}>Limpiar filtro</button>}</div>
        </div>
        <DataTable<Programacion>
          ariaLabel="Programaciones de informes"
          columnas={columnas}
          filas={filas}
          getKey={(p) => p.id}
          status={status}
          onRetry={() => setStatus('ready')}
          onFilaClick={(p) => abrir({ modo: 'editar', p })}
          errorMessage="No pudimos cargar las programaciones. Intente de nuevo."
          emptyMessage={clienteId !== null ? 'Este cliente no tiene programaciones.' : 'Todavía no hay programaciones.'}
          emptyDetalle={clienteId !== null
            ? 'Cree una con «Nueva programación» o quite el filtro.'
            : 'Cree una para que FLITO prepare el informe de un cliente en cada corte. Usted lo revisa y lo envía.'}
          emptyCta={clienteId !== null
            ? <button type="button" className={claseBoton('secondary', 'sm')} onClick={() => setClienteId(null)}>Limpiar filtro</button>
            : <button type="button" className={claseBoton('secondary', 'sm')} onClick={() => abrir({ modo: 'nueva' })}><Icono nombre="mas" size={16} /> Nueva programación</button>}
          paginacion={filas.length ? { total: filas.length, page: 1, totalPaginas: 1, onPrev: () => undefined, onNext: () => undefined, sustantivo: 'programaciones', singular: 'programación' } : undefined}
        />
      </section>

      {edicion && (
        <PanelProgramacion edicion={edicion} restoreFocus={disparador} onCerrar={() => setEdicion(null)}
          onGuardado={(p, nueva) => {
            setItems((xs) => (nueva ? [p, ...xs] : xs.map((x) => (x.id === p.id ? p : x))));
            setEdicion(null);
            if (nueva) {
              const pc = proximoCorte(p.frecuencia, p.dia, p.hora);
              toastOk(`Programación creada. Primer informe: ${fecha(pc.disparo)}, ${horaLarga(p.hora)}.`);
            } else toastOk('Programación guardada.');
          }} />
      )}
      {borrando && (
        <ModalEliminar p={borrando} onCerrar={() => setBorrando(null)}
          onEliminada={() => { setItems((xs) => xs.filter((x) => x.id !== borrando.id)); setBorrando(null); toastOk('Programación eliminada.'); }} />
      )}
    </div>
  );
}

// ── Panel de alta / edición ──────────────────────────────────────────────────────────────────────────────

type Campo = 'cliente' | 'modelo' | 'frecuencia' | 'dia' | 'para' | 'asunto' | 'cuerpo';

function PanelProgramacion({ edicion, restoreFocus, onCerrar, onGuardado }: {
  edicion: Exclude<Edicion, null>; restoreFocus: RefObject<HTMLElement | null>;
  onCerrar: () => void; onGuardado: (p: Programacion, nueva: boolean) => void;
}) {
  const id = useId();
  const base = edicion.modo === 'editar' ? edicion.p : null;
  const dup = VISTA === 'programacion-duplicada';
  const sinFiscales = VISTA === 'programacion-sin-datos-fiscales';
  const [clienteId, setClienteId] = useState<number | null>(base?.clienteId ?? (dup ? 401 : sinFiscales ? 408 : null));
  const [modeloId, setModeloId] = useState(base?.modeloValido ? base.modeloId ?? '' : dup ? 'm1' : sinFiscales ? 'm2' : '');
  const [frecuencia, setFrecuencia] = useState<Frecuencia>(base?.frecuencia ?? 'mensual');
  const [dia, setDia] = useState(String(base?.dia ?? 5));
  const [hora, setHora] = useState(String(base?.hora ?? 7));
  const [para, setPara] = useState<string[]>(base?.para ?? (dup ? ['gerencia@demo-norte.example'] : sinFiscales ? ['compras@importadora-caribe.example'] : []));
  const [cc, setCc] = useState<string[]>(base?.cc ?? []);
  const [asunto, setAsunto] = useState(base?.asunto ?? ASUNTO_POR_DEFECTO);
  const [cuerpo, setCuerpo] = useState(base?.cuerpo ?? CUERPO_POR_DEFECTO);
  const [activa, setActiva] = useState(base?.activa ?? true);
  const [errores, setErrores] = useState<Partial<Record<Campo, string>>>(
    dup ? { frecuencia: 'Concesionario Demo Norte ya tiene una programación mensual con el modelo «Informe mensual completo». Edítela en lugar de crear otra.' }
      : sinFiscales ? { cliente: 'Este cliente no tiene documento o nombre registrados, y el informe los lleva en la portada. Complételos en Clientes antes de programarlo.' }
        : base && !base.modeloValido ? { modelo: 'El modelo de esta programación se eliminó. Elija otro para que vuelva a generar informes.' } : {});
  const [ocupado, setOcupado] = useState(false);
  const [falloRed, setFalloRed] = useState(false);
  const limpiar = (c: Campo) => setErrores((x) => ({ ...x, [c]: undefined }));

  const programables = MODELOS.filter((m) => m.permiteProgramacion);
  const diaN = frecuencia === 'diaria' ? null : Number(dia);
  const pc = proximoCorte(frecuencia, diaN, Number(hora));
  const cambioHorario = !!base && (base.frecuencia !== frecuencia || base.dia !== diaN || base.hora !== Number(hora));
  const c = clienteId !== null ? cliente(clienteId) : null;

  const errPlantilla = (t: string, vacio: string): string | undefined => {
    if (!t.trim()) return vacio;
    const malas = variablesInvalidas(t);
    return malas.length ? `${malas[0]} no es una variable válida. Use {cliente}, {periodo}, {desde} o {hasta}.` : undefined;
  };

  const guardar = async () => {
    const e: Partial<Record<Campo, string>> = {
      cliente: clienteId === null ? 'Elija el cliente.' : undefined,
      modelo: !modeloId ? 'Elija el modelo del informe.' : undefined,
      para: para.length === 0 ? 'Escriba al menos un correo en Para.' : undefined,
      asunto: errPlantilla(asunto, 'Escriba el asunto.'),
      cuerpo: errPlantilla(cuerpo, 'Escriba el mensaje.'),
    };
    setErrores(e);
    const correosMal = [...para, ...cc].some((x) => !correoValido(x)) || para.length > 10 || cc.length > 10 || cc.some((x) => para.includes(x));
    if (Object.values(e).some(Boolean) || correosMal) {
      requestAnimationFrame(() => document.querySelector<HTMLElement>('.kit-modal [aria-invalid="true"]')?.focus());
      return;
    }
    setOcupado(true); setFalloRed(false);
    await espera(700);
    const m = MODELOS.find((x) => x.id === modeloId)!;
    onGuardado({
      ...(base ?? { id: `p${Date.now()}`, ultimoCorteEn: null, ultimoResultado: null, ultimoInformeId: null }),
      clienteId: clienteId!, modeloId, modeloNombre: m.nombre, modeloValido: true, frecuencia, dia: diaN, hora: Number(hora), activa,
      para, cc, asunto, cuerpo,
    } as Programacion, !base);
  };

  const asuntoPrevio = c ? renderPlantilla(asunto, c.nombre, pc.desde, pc.hasta) : null;

  return (
    <FlitModal title={base ? 'Editar programación' : 'Nueva programación'} antetitulo="Programación de informes" lateral
      onClose={onCerrar} restoreFocusRef={restoreFocus} cierreBloqueado={ocupado}>
      <form className="flex min-h-0 flex-1 flex-col" noValidate onSubmit={(ev) => { ev.preventDefault(); void guardar(); }}>
        <fieldset disabled={ocupado} className="m-0 flex min-w-0 flex-col gap-5 overflow-y-auto border-0 p-4 sm:p-5">
          <legend className="sr-only">Datos de la programación</legend>
          {falloRed && <InlineAlert tono="danger">No pudimos guardar la programación. Intente de nuevo.</InlineAlert>}

          {base ? (
            <div className="flex flex-col gap-1.5">
              <p className="m-0 text-[0.8125rem] font-semibold" id={`${id}-cli`}>Cliente</p>
              <p className="m-0 text-sm font-medium" aria-labelledby={`${id}-cli`}>{cliente(base.clienteId).nombre}</p>
              <p className="m-0 text-xs text-[color:var(--color-text-secondary)]">El cliente no se cambia. Para otro cliente, cree otra programación.</p>
            </div>
          ) : (
            <Campo id={`${id}-cliente`} label="Cliente" error={errores.cliente} ayuda="Solo aparecen los clientes activos.">
              <ComboCliente id={`${id}-cliente`} valor={clienteId} onElegir={(v) => { setClienteId(v); limpiar('cliente'); limpiar('frecuencia'); }}
                invalido={!!errores.cliente} describedBy={errores.cliente ? `${id}-cliente-error` : `${id}-cliente-ayuda`} />
            </Campo>
          )}
          {errores.cliente && sinFiscales && (
            <Link to="/clients" className={`${claseBoton('secondary', 'sm')} -mt-3 self-start`}>Abrir Clientes</Link>
          )}

          {programables.length === 0 ? (
            <InlineAlert tono="info" titulo="Ningún modelo permite programación.">
              Para programar un informe, active «Permite programación» en un modelo.
              {PUEDE.gestionarModelos && <> <Link to="/flito/informes/modelos" className="enlace-btn">Ir a Modelos de informe</Link></>}
            </InlineAlert>
          ) : (
            <FlitSelect label="Modelo" value={modeloId} error={errores.modelo}
              ayuda="Solo aparecen los modelos que permiten programación."
              onChange={(v) => { setModeloId(v); limpiar('modelo'); limpiar('frecuencia'); }}
              opciones={[{ valor: '', etiqueta: 'Elija un modelo…' }, ...programables.map((m) => ({ valor: m.id, etiqueta: m.nombre }))]} />
          )}

          <fieldset className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0">
            <legend className="mb-1 text-[0.8125rem] font-semibold">Cuándo se genera</legend>
            <div className="grid grid-cols-2 gap-3 [&>*:first-child]:col-span-2">
              <FlitSelect label="Frecuencia" value={frecuencia} error={errores.frecuencia}
                onChange={(v) => { setFrecuencia(v as Frecuencia); limpiar('frecuencia'); }}
                opciones={FRECUENCIAS.map((f) => ({ valor: f.valor, etiqueta: f.etiqueta }))} />
              {frecuencia !== 'diaria' && (
                <FlitSelect label="Día" value={dia} onChange={setDia} ayuda="Del 1 al 28."
                  opciones={Array.from({ length: 28 }, (_, i) => ({ valor: String(i + 1), etiqueta: String(i + 1) }))} />
              )}
              <FlitSelect label="Hora" value={hora} onChange={setHora} ayuda="Hora de Colombia."
                opciones={Array.from({ length: 24 }, (_, h) => ({ valor: String(h), etiqueta: horaLarga(h) }))} />
            </div>
            <div className="flex flex-col gap-1 rounded-[9px] bg-[var(--color-surface-sunken)] px-3 py-2.5 text-xs text-[color:var(--color-text-secondary)]" role="status" aria-live="polite">
              <p className="m-0 text-sm font-medium text-[color:var(--color-text-primary)]">{cuandoCorta(frecuencia, diaN, Number(hora))}</p>
              <p className="m-0">{FRECUENCIAS.find((f) => f.valor === frecuencia)!.cubre}</p>
              <p className="m-0">
                {base && !cambioHorario ? 'Próximo informe' : 'Primer informe'}: {fecha(pc.disparo)}, {horaLarga(Number(hora))}, con el periodo {periodo(pc.desde, pc.hasta).toLowerCase()}.
              </p>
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
            <CampoCorreos id={`${id}-cc`} label="CC (opcional)" valor={cc} onCambio={setCc} otros={para} otrosNombre="Para" ayuda="Hasta 10." />
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-asunto`} className="text-[0.8125rem] font-semibold">Asunto</label>
              <input id={`${id}-asunto`} className={flitInp} value={asunto} maxLength={MAX_ASUNTO} aria-invalid={!!errores.asunto || undefined}
                aria-describedby={`${id}-asunto-a ${id}-vars${errores.asunto ? ` ${id}-asunto-e` : ''}`}
                onChange={(e) => { setAsunto(e.target.value.replace(/[\r\n]/g, ' ')); limpiar('asunto'); }} />
              <AyudaConContador id={`${id}-asunto-a`} texto={asuntoPrevio ? <>Así se verá: <span className="text-[color:var(--color-text-primary)]">{asuntoPrevio}</span></> : 'Una sola línea.'} n={asunto.length} max={MAX_ASUNTO} />
              {errores.asunto && <p id={`${id}-asunto-e`} role="alert" className="m-0 text-xs font-medium text-[color:var(--flit-danger-ink)]">{errores.asunto}</p>}
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-cuerpo`} className="text-[0.8125rem] font-semibold">Mensaje</label>
              <textarea id={`${id}-cuerpo`} rows={8} maxLength={MAX_CUERPO} value={cuerpo} aria-invalid={!!errores.cuerpo || undefined}
                aria-describedby={`${id}-cuerpo-a ${id}-vars${errores.cuerpo ? ` ${id}-cuerpo-e` : ''}`}
                onChange={(e) => { setCuerpo(e.target.value); limpiar('cuerpo'); }} className={`${flitInp} resize-y leading-relaxed`} />
              <AyudaConContador id={`${id}-cuerpo-a`} texto="Texto sin formato. Los saltos de línea se respetan." n={cuerpo.length} max={MAX_CUERPO} />
              {errores.cuerpo && <p id={`${id}-cuerpo-e`} role="alert" className="m-0 text-xs font-medium text-[color:var(--flit-danger-ink)]">{errores.cuerpo}</p>}
            </div>
            <p id={`${id}-vars`} className="m-0 text-xs text-[color:var(--color-text-secondary)]">
              En el asunto y el mensaje puede usar {VARIABLES.join(', ').replace(/, ([^,]*)$/, ' y $1')}: FLITO las cambia por el nombre del cliente y las fechas de cada informe.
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

function ModalEliminar({ p, onCerrar, onEliminada }: { p: Programacion; onCerrar: () => void; onEliminada: () => void }) {
  const [ocupado, setOcupado] = useState(false);
  return (
    <FlitModal title="¿Eliminar esta programación?" onClose={onCerrar} cierreBloqueado={ocupado} icono="papelera">
      <div className="flex flex-col gap-3 p-4 text-sm sm:p-5">
        <p className="m-0">
          <strong>{cliente(p.clienteId).nombre}</strong> deja de tener el informe {etiquetaFrec(p.frecuencia).toLowerCase()} «{p.modeloNombre}» ({cuandoCorta(p.frecuencia, p.dia, p.hora, true)}).
        </p>
        <p className="m-0 text-[color:var(--color-text-secondary)]">Los informes que ya generó no cambian y siguen en la lista.</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <GradientButton variant="alerta" ocupado={ocupado} onClick={async () => { setOcupado(true); await espera(600); onEliminada(); }}>
            {ocupado ? 'Eliminando…' : 'Eliminar programación'}
          </GradientButton>
          <button type="button" className={claseBoton('ghost')} disabled={ocupado} onClick={onCerrar}>Cancelar</button>
        </div>
      </div>
    </FlitModal>
  );
}
