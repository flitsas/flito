// Épica #15021 (B4-UI, fase 2) — «Dirección de entrega» de «Programar entrega» y de «Salida externa» por paquetería
// (UX `docs/ux/logistica-direcciones-15021.md` §6, §8, §11 y D3/D4; maqueta `docs/ux/maquetas/epica-15021-direcciones/`).
// Reemplaza el `BloqueDireccion` de B3U. Produce el `DireccionEntregaCuerpo` del contrato tal cual:
//   «Una guardada»   → { direccionId }
//   «Otra dirección» → { libre, guardar: false } · con «Guardar para la próxima» → { libre: { …, alias }, guardar: true }
//   «Sin dirección»  → null (nunca bloquea: AC6)
// Datos: `GET /api/flito/logistica/direcciones/companias/:id` al abrir el modal (con `logistica.direcciones.ver`, tope de
// 10 s). Sin guardadas, sin `.ver` o si la lista no cargó, se propone la dirección de la ficha de la compañía.
//
// El estado vive en `useSelectorDireccion` (lo usa el modal para validar, armar el cuerpo y repartir los errores del
// servidor) y el componente solo pinta. Regla 14/16: el contacto y el teléfono se pintan en el resumen y viajan en el
// body; ningún texto que salga de aquí hacia un toast o un aviso los lleva (la cola del toast nombra solo el alias).
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  CODIGO_ERROR_DIRECCIONES, LARGO_DIRECCION_CLIENTE, TOPE_DIRECCIONES_ACTIVAS,
  type DireccionClienteDto, type DireccionEntregaCuerpo, type DireccionFichaDto, type FichaDireccionCompania,
} from '@operaciones/shared-types';
import InlineAlert from '../../../flit/InlineAlert';
import { flitBtnSecondarySm, flitInp } from '../../../flit/flitPageKit';
import { useAuth } from '../../../../lib/auth';
import {
  DIRECCION_VACIA, cuerpoDeEscrita, validarDireccion, type CampoDireccion, type DireccionEscrita,
} from '../../../../lib/tramos';
import { ROTULO, TINTA_1, TINTA_2 } from '../hoy/piezasHoy';
import { AYUDA_CAMPO, Campo, Casilla, ERROR_CAMPO, Opcion } from '../piezasTramos';
import { direccionesApi, esSoloLectura } from './direccionesApi';
import { COPY_DIRECCIONES as C, FN_DIRECCIONES, ordenarDirecciones, textoContacto } from './direccionesUi';

export type CargaSelector = 'cargando' | 'error' | 'ok' | 'sin-permiso';
export type ModoDireccion = 'guardada' | 'libre' | 'vacia';

export interface SeleccionDireccion {
  modo: ModoDireccion;
  direccionId: string;
  campos: DireccionEscrita;
  guardar: boolean;
  alias: string;
  /** Los campos libres vienen de la ficha de la compañía (no hay guardadas, sin `.ver` o la lista no cargó). */
  deLaFicha: boolean;
}

type Ficha = DireccionFichaDto | FichaDireccionCompania | null | undefined;

const BASE: SeleccionDireccion = { modo: 'vacia', direccionId: '', campos: DIRECCION_VACIA, guardar: false, alias: '', deLaFicha: false };

/**
 * Qué viene elegido al abrir (D4): con predeterminada → esa · una sola guardada → esa · varias sin predeterminada →
 * «Una guardada» sin elegir · sin guardadas (o sin `.ver`, o la lista no cargó) y con dirección en la ficha → la de la
 * ficha en «Escribir la dirección» · nada de lo anterior → «Sin dirección».
 */
export function seleccionInicial(libreta: readonly DireccionClienteDto[], carga: CargaSelector, ficha: Ficha): SeleccionDireccion {
  if (carga === 'ok' && libreta.length > 0) {
    const elegida = libreta.find((d) => d.predeterminada) ?? (libreta.length === 1 ? libreta[0] : null);
    return { ...BASE, modo: 'guardada', direccionId: elegida?.id ?? '' };
  }
  const direccion = ficha?.direccion?.trim() ?? '';
  if (direccion) {
    return { ...BASE, modo: 'libre', deLaFicha: true, campos: { ...DIRECCION_VACIA, direccion, municipio: ficha?.municipio?.trim() ?? '' } };
  }
  return BASE;
}

type ErroresSeleccion = Partial<Record<CampoDireccion | 'guardada' | 'alias', string>>;

function erroresDe(s: SeleccionDireccion, guarda: boolean): ErroresSeleccion {
  if (s.modo === 'vacia') return {};
  if (s.modo === 'guardada') return s.direccionId ? {} : { guardada: C.selectorElegir };
  const errores: ErroresSeleccion = validarDireccion(cuerpoDeEscrita(s.campos));
  if (guarda && !s.alias.trim()) errores.alias = C.selectorFaltaAlias;
  return errores;
}

/** Estado del selector y lo que el modal necesita de él: validar, el cuerpo, la cola del toast y los errores del API. */
export function useSelectorDireccion(companiaId: number, ficha: Ficha) {
  const { hasFuncion } = useAuth();
  const ver = hasFuncion(FN_DIRECCIONES.ver);
  const gestionar = hasFuncion(FN_DIRECCIONES.gestionar);
  const [carga, setCarga] = useState<CargaSelector>(ver ? 'cargando' : 'sin-permiso');
  const [libreta, setLibreta] = useState<DireccionClienteDto[]>([]);
  const [seleccion, setSeleccion] = useState<SeleccionDireccion>(() => (ver ? BASE : seleccionInicial([], 'sin-permiso', ficha)));
  const [errAlias, setErrAlias] = useState<string>();
  const [errTope, setErrTope] = useState<string>();
  const [errGuardada, setErrGuardada] = useState<string>();
  /** ADR-0065, R41: la libreta del proveedor con la logística apagada no se cambia: «Guardar para la próxima» no sale. */
  const [soloLectura, setSoloLectura] = useState(false);
  /** Lo supimos al confirmar (403): se dice donde estaba la casilla. */
  const [avisoSoloLectura, setAvisoSoloLectura] = useState(false);
  const pedido = useRef(0);
  const fichaRef = useRef(ficha);
  fichaRef.current = ficha;

  /** `noDisponible`: el API dijo que la guardada ya no está; tras recargar, hay que elegir otra (con su texto). */
  const cargar = useCallback((noDisponible?: string) => {
    const n = ++pedido.current;
    setCarga('cargando');
    direccionesApi.deCompaniaConTope(companiaId)
      .then((r) => {
        if (n !== pedido.current) return;
        const activas = r.direcciones.filter((d) => d.activa);
        setLibreta(activas);
        setSoloLectura(r.soloLectura);
        setCarga('ok');
        const respaldo = r.ficha ?? fichaRef.current;
        if (noDisponible && activas.length > 0) {
          setSeleccion({ ...BASE, modo: 'guardada' });
          setErrGuardada(noDisponible);
        } else {
          setSeleccion(seleccionInicial(activas, 'ok', respaldo));
          setErrGuardada(undefined);
        }
      })
      .catch(() => {
        if (n !== pedido.current) return;
        setLibreta([]);
        setCarga('error');
        setSeleccion(seleccionInicial([], 'error', fichaRef.current));
      });
  }, [companiaId]);

  useEffect(() => {
    if (ver) cargar();
    return () => { pedido.current += 1; };
  }, [ver, cargar]);

  const llena = libreta.length >= TOPE_DIRECCIONES_ACTIVAS;
  const puedeGuardar = gestionar && carga === 'ok' && !soloLectura;
  const guarda = puedeGuardar && !llena && seleccion.modo === 'libre' && seleccion.guardar;

  return {
    carga, libreta, seleccion, llena, puedeGuardar, errAlias, errTope, errGuardada, avisoSoloLectura,
    /** Mientras carga, la primaria del modal va deshabilitada. */
    listo: carga !== 'cargando',
    cambiar: (s: SeleccionDireccion) => {
      if (s.alias !== seleccion.alias || !s.guardar) setErrAlias(undefined);
      if (!s.guardar || s.modo !== 'libre') setErrTope(undefined);
      if (s.direccionId !== seleccion.direccionId || s.modo !== 'guardada') setErrGuardada(undefined);
      setSeleccion(s);
    },
    reintentar: () => cargar(),
    errores: () => erroresDe(seleccion, guarda),
    valida: () => Object.keys(erroresDe(seleccion, guarda)).length === 0,
    cuerpo: (): DireccionEntregaCuerpo => {
      if (seleccion.modo === 'vacia') return null;
      if (seleccion.modo === 'guardada') return { direccionId: seleccion.direccionId };
      const libre = cuerpoDeEscrita(seleccion.campos);
      if (!libre || !('libre' in libre)) return null;
      return guarda ? { libre: { ...libre.libre, alias: seleccion.alias.trim() }, guardar: true } : libre;
    },
    /** El alias que se guarda con esta entrega (cola del toast de éxito), o `null`. */
    aliasGuardado: (): string | null => (guarda ? seleccion.alias.trim() : null),
    /**
     * Reparte un error del API que es del selector. Devuelve `true` si lo tomó: 409 de alias (bajo Alias), 409 de tope
     * (en la casilla) o 422 de dirección no disponible (recarga la lista y pide elegir otra).
     */
    tomarError: (codigo: string | null | undefined, texto: string): boolean => {
      if (codigo === CODIGO_ERROR_DIRECCIONES.ALIAS_REPETIDO && guarda) {
        setErrAlias(C.selectorAliasRepetido(seleccion.alias.trim()));
        return true;
      }
      if (codigo === CODIGO_ERROR_DIRECCIONES.TOPE && guarda) {
        setErrTope(C.selectorTope);
        return true;
      }
      if (codigo === CODIGO_ERROR_DIRECCIONES.NO_DISPONIBLE) {
        cargar(texto);
        return true;
      }
      return false;
    },
    /**
     * 403 `LIBRETA_SOLO_LECTURA` al confirmar con «Guardar para la próxima»: nada se programó. La dirección escrita se
     * conserva y la casilla se va, así que al confirmar de nuevo sale solo para esta entrega.
     */
    tomarSoloLectura: (e: unknown): boolean => {
      if (!guarda || !esSoloLectura(e)) return false;
      setSoloLectura(true);
      setAvisoSoloLectura(true);
      setSeleccion((s) => ({ ...s, guardar: false }));
      return true;
    },
  };
}

export type SelectorDireccionCtl = ReturnType<typeof useSelectorDireccion>;

/** Lo que se copia al acta y verá el mensajero, de la guardada elegida (solo lectura). */
function Resumen({ d, id }: { d: DireccionClienteDto; id: string }) {
  return (
    <div id={id} className="rounded-[9px] border border-[color:var(--color-border)] px-3 py-2.5 text-sm">
      <p className={`m-0 ${TINTA_1}`}>{d.direccion} · {d.municipio}</p>
      {d.indicaciones && <p className={`m-0 mt-0.5 ${TINTA_2}`}>{d.indicaciones}</p>}
      <p className={`m-0 mt-0.5 ${TINTA_2}`}>{textoContacto(d)}</p>
    </div>
  );
}

export default function SelectorDireccion({ ctl, companiaNombre, intento, disabled, errorServidor }: {
  ctl: SelectorDireccionCtl;
  companiaNombre: string;
  /** Ya se intentó confirmar: se pintan los errores. */
  intento: boolean;
  disabled?: boolean;
  /** 400/422 de la dirección que no es de un campo del selector (copy de `lib/tramos.ts`). */
  errorServidor?: string | null;
}) {
  const id = useId();
  const selectRef = useRef<HTMLSelectElement>(null);
  const { carga, libreta, seleccion: s, llena, puedeGuardar } = ctl;
  const hay = carga === 'ok' && libreta.length > 0;
  const err = intento ? ctl.errores() : {};
  const errGuardada = ctl.errGuardada ?? err.guardada;
  const set = (p: Partial<typeof s>) => ctl.cambiar({ ...s, ...p });
  const setCampo = (k: CampoDireccion, v: string) => ctl.cambiar({ ...s, campos: { ...s.campos, [k]: v } });
  const elegida = libreta.find((d) => d.id === s.direccionId) ?? null;

  // Tras el 422 «ya no está disponible» la lista se recarga: el foco va al select en cuanto vuelve a estar.
  useEffect(() => {
    if (ctl.errGuardada && carga === 'ok') selectRef.current?.focus();
  }, [ctl.errGuardada, carga]);

  const leyenda = <legend className={`${ROTULO} p-0`}>Dirección de entrega</legend>;
  if (carga === 'cargando') {
    return (
      <fieldset className="m-0 mt-4 min-w-0 border-0 p-0">
        {leyenda}
        <div role="status" aria-label={C.selectorCargando(companiaNombre)} data-kit="esqueleto" className="space-y-2">
          <div className="kit-esqueleto h-8 w-[26rem] max-w-full" />
          <div className="kit-esqueleto h-11 w-full opacity-60" />
          <div className="kit-esqueleto h-[4.5rem] w-full opacity-60" />
        </div>
      </fieldset>
    );
  }

  const ayudaCasilla = llena ? C.selectorLlena(companiaNombre)
    : libreta.length === 0 ? C.selectorPrimera(companiaNombre) : C.selectorSinGuardar;
  const L = LARGO_DIRECCION_CLIENTE;
  return (
    <fieldset className="m-0 mt-4 min-w-0 border-0 p-0" aria-describedby={errorServidor ? `${id}-error` : undefined}>
      {leyenda}
      {carga === 'error' && (
        <div className="mb-2">
          <InlineAlert tono="warn" titulo={C.selectorErrorCarga}
            accion={<button type="button" className={flitBtnSecondarySm} disabled={disabled} onClick={ctl.reintentar}>Reintentar</button>}>
            <p className="m-0">{C.selectorErrorDetalle}</p>
          </InlineAlert>
        </div>
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {hay && <Opcion name={`${id}-modo`} checked={s.modo === 'guardada'} disabled={disabled} onElegir={() => set({ modo: 'guardada' })} titulo="Una guardada" />}
        <Opcion name={`${id}-modo`} checked={s.modo === 'libre'} disabled={disabled} onElegir={() => set({ modo: 'libre' })}
          titulo={hay ? 'Otra dirección' : 'Escribir la dirección'} />
        <Opcion name={`${id}-modo`} checked={s.modo === 'vacia'} disabled={disabled} onElegir={() => set({ modo: 'vacia' })} titulo="Sin dirección" />
      </div>

      {s.modo === 'guardada' && hay && (
        <div className="mt-3 space-y-2">
          {/* `<select>` nativo con `flitInp`, igual que «Mensajero» del mismo modal: una sola altura y un solo estilo. */}
          <div>
            <label htmlFor={`${id}-guardada`} className={ROTULO}>Dirección guardada</label>
            <select ref={selectRef} id={`${id}-guardada`} className={flitInp} value={s.direccionId} disabled={disabled}
              aria-invalid={errGuardada ? true : undefined}
              aria-describedby={[errGuardada ? `${id}-guardada-error` : '', elegida ? `${id}-resumen` : ''].filter(Boolean).join(' ') || undefined}
              onChange={(e) => set({ direccionId: e.target.value })}>
              <option value="">Elija una dirección…</option>
              {ordenarDirecciones(libreta).map((d) => (
                <option key={d.id} value={d.id}>{d.alias}{d.predeterminada ? ' (predeterminada)' : ''} · {d.municipio}</option>
              ))}
            </select>
            {errGuardada && <p id={`${id}-guardada-error`} className={ERROR_CAMPO}>{errGuardada}</p>}
          </div>
          {elegida && <Resumen d={elegida} id={`${id}-resumen`} />}
        </div>
      )}

      {s.modo === 'libre' && (
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Campo label="Dirección" obligatorio maxLength={L.direccion} valor={s.campos.direccion} disabled={disabled}
            error={err.direccion} onCambio={(v) => setCampo('direccion', v)} />
          <Campo label="Municipio" obligatorio maxLength={L.municipio} valor={s.campos.municipio} disabled={disabled}
            error={err.municipio} onCambio={(v) => setCampo('municipio', v)} />
          <Campo className="sm:col-span-2" label="Indicaciones" opcional maxLength={L.indicaciones} valor={s.campos.indicaciones}
            disabled={disabled} placeholder="Ej.: recepción del piso 5, preguntar por Contabilidad"
            onCambio={(v) => setCampo('indicaciones', v)} />
          <Campo label="Contacto" opcional maxLength={L.contactoNombre} valor={s.campos.contactoNombre} disabled={disabled}
            onCambio={(v) => setCampo('contactoNombre', v)} />
          <Campo label="Teléfono del contacto" opcional inputMode="tel" maxLength={L.contactoTelefono} valor={s.campos.contactoTelefono}
            disabled={disabled} error={err.contactoTelefono} onCambio={(v) => setCampo('contactoTelefono', v)} />
          {s.deLaFicha && <p className={`${AYUDA_CAMPO} !mt-0 sm:col-span-2`}>{C.selectorDeLaFicha}</p>}
          {ctl.avisoSoloLectura && <p role="alert" className={`${ERROR_CAMPO} !mt-0 sm:col-span-2`}>{C.soloLectura}</p>}
          {puedeGuardar && (
            <div className="space-y-2 sm:col-span-2">
              <Casilla checked={s.guardar && !llena} disabled={disabled || llena} titulo="Guardar para la próxima"
                ayuda={ayudaCasilla} error={ctl.errTope} onCambio={(v) => set({ guardar: v })} />
              {s.guardar && !llena && (
                <Campo className="sm:pl-8" label="Alias" obligatorio maxLength={L.alias} valor={s.alias} disabled={disabled}
                  placeholder="Ej.: Bodega Sur" error={err.alias ?? ctl.errAlias} ayuda={C.selectorAyudaAlias}
                  onCambio={(v) => set({ alias: v })} />
              )}
            </div>
          )}
        </div>
      )}

      {s.modo === 'vacia' && <p className={`mb-0 mt-2 text-sm ${TINTA_2}`}>{C.selectorSinDireccion}</p>}
      {errorServidor && <p id={`${id}-error`} className={ERROR_CAMPO}>{errorServidor}</p>}
    </fieldset>
  );
}
