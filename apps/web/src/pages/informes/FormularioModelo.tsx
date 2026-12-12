// Épica #14911 (ADR-0061) — Panel lateral crear/editar/ver un modelo de informe y modal de eliminar (UX §7.2–§7.3;
// maqueta aprobada `Modelos.tsx`).
//
// D-b8: la portada sale siempre (casilla marcada y deshabilitada); las secciones van en el orden fijo del catálogo
// (`SECCIONES_INFORME`), y los indicadores solo se eligen con «Indicadores clave» marcada, al menos uno.
// D-b13: apagar «Permite programación» en un modelo con programaciones activas → 409 `MODELO_CON_PROGRAMACIONES`.
import { useId, useState, type RefObject } from 'react';
import {
  DEF_INDICADORES_INFORME, INDICADORES_INFORME, NOMBRE_MODELO_INFORME_MAX, SECCIONES_INFORME,
  type CuerpoModeloInforme, type IndicadorInforme, type ModeloInforme, type ModeloInformeLista, type SeccionInforme,
} from '@operaciones/shared-types';
import FlitModal from '../../components/flit/FlitModal';
import FlitSwitch from '../../components/flit/FlitSwitch';
import InlineAlert from '../../components/flit/InlineAlert';
import GradientButton, { claseBoton } from '../../components/flit/GradientButton';
import { flitInp } from '../../components/flit/flitPageKit';
import { borrarModeloInforme, crearModeloInforme, errorInformes, guardarModeloInforme, programacionesDelError } from '../../lib/informes';
import { DESCRIPCION_SECCION, SIN_FUENTE, etiquetaSeccion } from './piezasInformes';

export type EdicionModelo = { modo: 'nuevo' } | { modo: 'editar' | 'ver'; modelo: ModeloInforme };

/** Modelo nuevo por defecto (S-B3: requiere revisión encendido). */
const SECCIONES_NUEVO: SeccionInforme[] = ['portada', 'kpis', 'vision_general', 'hallazgos', 'notas_metodologicas'];
const INDICADORES_NUEVO: IndicadorInforme[] = ['creados', 'aprobados', 'tasa_aprobacion', 'tiempo_aprobacion'];
const CASILLA = 'mt-0.5 h-4 w-4 shrink-0 accent-[var(--kit-azul)]';
const ERROR = 'm-0 text-xs font-medium text-[color:var(--flit-danger-ink)]';

type Errores = { nombre?: string; secciones?: string; indicadores?: string };

export function EditorModelo({ edicion, onCerrar, onGuardado, restoreFocus }: {
  edicion: EdicionModelo; onCerrar: () => void; onGuardado: (m: ModeloInforme, nuevo: boolean) => void;
  restoreFocus: RefObject<HTMLElement | null>;
}) {
  const base = edicion.modo === 'nuevo' ? null : edicion.modelo;
  const lectura = edicion.modo === 'ver';
  const [nombre, setNombre] = useState(base?.nombre ?? '');
  const [secciones, setSecciones] = useState<SeccionInforme[]>(base?.secciones ?? SECCIONES_NUEVO);
  const [indicadores, setIndicadores] = useState<IndicadorInforme[]>(base?.indicadores ?? INDICADORES_NUEVO);
  const [revision, setRevision] = useState(base?.requiereRevision ?? true);
  const [programacion, setProgramacion] = useState(base?.permiteProgramacion ?? false);
  const [errores, setErrores] = useState<Errores>({});
  const [falloGuardar, setFalloGuardar] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const id = useId();
  const conKpis = secciones.includes('kpis');

  const alternarSeccion = (s: SeccionInforme) => {
    setSecciones((xs) => (xs.includes(s) ? xs.filter((x) => x !== s) : [...xs, s]));
    setErrores((x) => ({ ...x, secciones: undefined, indicadores: undefined }));
  };
  const alternarIndicador = (i: IndicadorInforme) => {
    setIndicadores((xs) => (xs.includes(i) ? xs.filter((x) => x !== i) : [...xs, i]));
    setErrores((x) => ({ ...x, indicadores: undefined }));
  };

  const guardar = async () => {
    const e: Errores = {
      nombre: !nombre.trim() ? 'Escriba el nombre del modelo.' : undefined,
      secciones: secciones.filter((s) => s !== 'portada').length === 0 ? 'Elija al menos una sección además de la portada.' : undefined,
      indicadores: conKpis && indicadores.length === 0 ? 'Elija al menos un indicador o quite la sección «Indicadores clave».' : undefined,
    };
    setErrores(e);
    setFalloGuardar(null);
    if (e.nombre || e.secciones || e.indicadores) return;
    // Orden fijo del catálogo; la portada siempre; indicadores solo con la sección KPIs.
    const cuerpo: CuerpoModeloInforme = {
      nombre: nombre.trim(),
      secciones: SECCIONES_INFORME.filter((s) => s === 'portada' || secciones.includes(s)),
      indicadores: conKpis ? INDICADORES_INFORME.filter((i) => indicadores.includes(i)) : [],
      requiereRevision: revision,
      permiteProgramacion: programacion,
    };
    setGuardando(true);
    try {
      const m = base ? await guardarModeloInforme(base.id, cuerpo) : await crearModeloInforme(cuerpo);
      onGuardado(m, !base);
    } catch (err) {
      const { tipo, mensaje } = errorInformes(err);
      if (tipo === 'nombre_duplicado') setErrores({ nombre: mensaje });
      else if (tipo === 'con_programaciones') setFalloGuardar(copyConProgramaciones(programacionesDelError(err), mensaje));
      else setFalloGuardar('No pudimos guardar el modelo. Intente de nuevo.');
      setGuardando(false);
    }
  };

  const titulo = edicion.modo === 'nuevo' ? 'Nuevo modelo' : lectura ? (base?.nombre ?? 'Modelo') : 'Editar modelo';

  return (
    <FlitModal title={titulo} lateral onClose={onCerrar} restoreFocusRef={restoreFocus} cierreBloqueado={guardando} antetitulo="Modelo de informe">
      <form className="flex min-h-0 flex-1 flex-col" noValidate onSubmit={(ev) => { ev.preventDefault(); void guardar(); }}>
        <fieldset disabled={lectura || guardando} className="m-0 flex min-w-0 flex-col gap-5 overflow-y-auto border-0 p-4 sm:p-5">
          <legend className="sr-only">Datos del modelo</legend>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-nombre`} className="text-[0.8125rem] font-semibold">Nombre</label>
            <input id={`${id}-nombre`} className={flitInp} value={nombre} maxLength={NOMBRE_MODELO_INFORME_MAX}
              aria-invalid={!!errores.nombre || undefined} aria-describedby={errores.nombre ? `${id}-nombre-e` : undefined}
              onChange={(e) => { setNombre(e.target.value); setErrores((x) => ({ ...x, nombre: undefined })); }} />
            {errores.nombre && <p id={`${id}-nombre-e`} role="alert" className={ERROR}>{errores.nombre}</p>}
          </div>

          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0" aria-describedby={`${id}-sec-a${errores.secciones ? ` ${id}-sec-e` : ''}`}>
            <legend className="mb-1 text-[0.8125rem] font-semibold">Secciones del PDF</legend>
            <p id={`${id}-sec-a`} className="m-0 text-xs text-[color:var(--color-text-secondary)]">Salen en este orden. Nunca muestran datos por persona.</p>
            {SECCIONES_INFORME.map((s) => {
              const fija = s === 'portada';
              const sinFuente = SIN_FUENTE[s];
              return (
                <label key={s} className="flex cursor-pointer items-start gap-2.5 rounded-[9px] px-2 py-1.5 transition-colors hover:bg-[var(--kit-hover)] has-[:disabled]:cursor-default">
                  <input type="checkbox" className={CASILLA} checked={fija || secciones.includes(s)} disabled={fija}
                    onChange={() => alternarSeccion(s)} />
                  <span className="min-w-0 text-sm">
                    <span className="font-medium">{etiquetaSeccion(s)}</span>
                    <span className="block text-xs text-[color:var(--color-text-secondary)]">
                      {sinFuente ? `Hoy sale «Sin dato en FLITO». ${sinFuente}` : DESCRIPCION_SECCION[s]}
                    </span>
                  </span>
                </label>
              );
            })}
            {errores.secciones && <p id={`${id}-sec-e`} role="alert" className={ERROR}>{errores.secciones}</p>}
          </fieldset>

          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0" disabled={!conKpis || lectura || guardando}>
            <legend className="mb-1 text-[0.8125rem] font-semibold">Indicadores clave</legend>
            {!conKpis && <p className="m-0 text-xs text-[color:var(--color-text-secondary)]">Marque la sección «Indicadores clave» para elegirlos.</p>}
            <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
              {INDICADORES_INFORME.map((i) => (
                <label key={i} className="flex cursor-pointer items-start gap-2.5 rounded-[9px] px-2 py-1.5 text-sm transition-colors hover:bg-[var(--kit-hover)] has-[:disabled]:cursor-default has-[:disabled]:opacity-60">
                  <input type="checkbox" className={CASILLA} checked={conKpis && indicadores.includes(i)} onChange={() => alternarIndicador(i)} />
                  {DEF_INDICADORES_INFORME[i].etiqueta}
                </label>
              ))}
            </div>
            {errores.indicadores && <p role="alert" className={ERROR}>{errores.indicadores}</p>}
          </fieldset>

          <div className="flex flex-col gap-4 border-t border-[color:var(--color-border)] pt-4">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="m-0 text-sm font-medium" aria-hidden="true">Requiere revisión</p>
                <p id={`${id}-rev`} className="m-0 text-xs text-[color:var(--color-text-secondary)]">El informe queda «Por revisar» hasta que alguien lo confirme. Los programados siempre quedan por revisar.</p>
              </div>
              <FlitSwitch checked={revision} onToggle={setRevision} etiqueta="Requiere revisión" describedBy={`${id}-rev`} ocupado={lectura || guardando} />
            </div>
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="m-0 text-sm font-medium" aria-hidden="true">Permite programación</p>
                <p id={`${id}-prog`} className="m-0 text-xs text-[color:var(--color-text-secondary)]">Se podrá usar para generar informes automáticos cada día, mes, trimestre, semestre o año.</p>
              </div>
              <FlitSwitch checked={programacion} onToggle={setProgramacion} etiqueta="Permite programación" describedBy={`${id}-prog`} ocupado={lectura || guardando} />
            </div>
          </div>

          {base && !lectura && (
            <InlineAlert tono="info">Los cambios aplican a los informes que se generen desde ahora. Los ya generados no cambian.</InlineAlert>
          )}
          {falloGuardar && <InlineAlert tono="danger">{falloGuardar}</InlineAlert>}
        </fieldset>

        <div className="mt-auto flex flex-wrap gap-2 border-t border-[color:var(--color-border)] p-4 sm:p-5">
          {lectura ? (
            <button type="button" className={claseBoton('secondary')} onClick={onCerrar}>Cerrar</button>
          ) : (
            <>
              <GradientButton type="submit" ocupado={guardando}>{guardando ? 'Guardando…' : edicion.modo === 'nuevo' ? 'Crear modelo' : 'Guardar cambios'}</GradientButton>
              <button type="button" className={claseBoton('ghost')} disabled={guardando} onClick={onCerrar}>Cancelar</button>
            </>
          )}
        </div>
      </form>
    </FlitModal>
  );
}

/** D-b13 (409): la cifra que trae el cuerpo; sin ella, el copy general. */
function copyConProgramaciones(n: number | null, general: string): string {
  if (n === null || n === 0) return general;
  return n === 1
    ? '1 programación usa este modelo. Cámbiela de modelo antes de apagar «Permite programación».'
    : `${n} programaciones usan este modelo. Cámbielas de modelo antes de apagar «Permite programación».`;
}

/**
 * Eliminar (lógico). N3: la fila de `GET /modelos` trae cuántas programaciones activas lo usan, y el aviso lo dice
 * ANTES de borrar (UX §7.3). La cifra del `DELETE` (por si cambió entre medias) la nombra el toast.
 */
export function ModalEliminarModelo({ modelo, onCerrar, onEliminado }: {
  modelo: ModeloInformeLista; onCerrar: () => void; onEliminado: (programacionesSinModelo: number) => void;
}) {
  const n = modelo.programaciones;
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState(false);
  const eliminar = async () => {
    setOcupado(true); setError(false);
    try {
      const r = await borrarModeloInforme(modelo.id);
      onEliminado(r.programacionesSinModelo);
    } catch {
      setError(true);
      setOcupado(false);
    }
  };
  return (
    <FlitModal title="¿Eliminar este modelo?" onClose={onCerrar} cierreBloqueado={ocupado} icono="papelera">
      <div className="flex flex-col gap-3 p-4 text-sm sm:p-5">
        <p className="m-0">Va a eliminar <strong>«{modelo.nombre}»</strong>. Ya no se podrá elegir para informes nuevos.</p>
        <p className="m-0 text-[color:var(--color-text-secondary)]">Los informes que ya se generaron con él no cambian: guardan una copia del modelo.</p>
        {n === 0 ? (
          <p className="m-0 text-[color:var(--color-text-secondary)]">Ninguna programación lo usa.</p>
        ) : (
          <InlineAlert tono="warn">
            {n === 1
              ? '1 programación usa este modelo: quedará sin modelo y no generará informes hasta que le asigne otro.'
              : `${n} programaciones usan este modelo: quedarán sin modelo y no generarán informes hasta que les asigne otro.`}
          </InlineAlert>
        )}
        {error && <InlineAlert tono="danger">No pudimos eliminar el modelo. Intente de nuevo.</InlineAlert>}
        <div className="mt-2 flex flex-wrap gap-2">
          <GradientButton variant="alerta" ocupado={ocupado} onClick={() => void eliminar()}>
            {ocupado ? 'Eliminando…' : 'Eliminar modelo'}
          </GradientButton>
          <button type="button" className={claseBoton('ghost')} disabled={ocupado} onClick={onCerrar}>Cancelar</button>
        </div>
      </div>
    </FlitModal>
  );
}
