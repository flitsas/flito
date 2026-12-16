// «SelectorDireccion» (Épica #15021, B4). DESCARTABLE: no es producto.
// Destino: components/flito/logistica/direcciones/SelectorDireccion.tsx. Reemplaza el `BloqueDireccion` de B3U dentro de
// «Programar entrega» y de «Salida externa» (paquetería). Produce el `DireccionEntregaCuerpo` del contrato (§7.4):
//   «Una guardada»    → { direccionId }
//   «Otra dirección»  → { libre: { direccion, municipio, indicaciones?, contactoNombre?, contactoTelefono? }, guardar }
//   «Sin dirección»   → null   (nunca bloquea: AC6)
// Datos: `GET /api/flito/logistica/direcciones/companias/:companiaId` (`logistica.direcciones.ver`) al abrir el modal.
// Sin guardadas, sin permiso o si la lista no cargó, se propone la dirección de la ficha (`clients.address`/`city`), como hoy.
import { useId, type Ref } from 'react';
import InlineAlert from '@/components/flit/InlineAlert';
import { flitBtnSecondarySm, flitInp } from '@/components/flit/flitPageKit';
import { AYUDA, Campo, Casilla, ERROR, Opcion, ROTULO, TINTA_1, TINTA_2 } from './piezas';
import { MAX_DIRECCIONES, ordenar, type Compania, type DireccionCliente } from './mocks';

export type Carga = 'cargando' | 'error' | 'ok';
export type Modo = 'guardada' | 'libre' | 'vacia';
export interface CamposLibre { direccion: string; municipio: string; indicaciones: string; contactoNombre: string; contactoTelefono: string }
export interface Seleccion {
  modo: Modo; direccionId: string; campos: CamposLibre; guardar: boolean; alias: string;
  /** Los campos libres vienen de la ficha de la compañía (no tiene guardadas o la lista no cargó). */
  deLaFicha: boolean;
}

export const CAMPOS_VACIOS: CamposLibre = { direccion: '', municipio: '', indicaciones: '', contactoNombre: '', contactoTelefono: '' };

/**
 * Qué viene elegido al abrir (D4 de la spec):
 *   con predeterminada → esa · una sola guardada sin predeterminada → esa · varias sin predeterminada → ninguna (hay que
 *   elegir) · sin guardadas (o sin permiso, o error) y con dirección en la ficha → la de la ficha · sin nada → «Sin dirección».
 */
export function seleccionInicial(cia: Compania, libreta: DireccionCliente[], carga: Carga): Seleccion {
  const base: Seleccion = { modo: 'vacia', direccionId: '', campos: CAMPOS_VACIOS, guardar: false, alias: '', deLaFicha: false };
  if (carga === 'ok' && libreta.length > 0) {
    const elegida = libreta.find((d) => d.predeterminada) ?? (libreta.length === 1 ? libreta[0] : null);
    return { ...base, modo: 'guardada', direccionId: elegida?.id ?? '' };
  }
  if (cia.direccion) {
    return { ...base, modo: 'libre', deLaFicha: true, campos: { ...CAMPOS_VACIOS, direccion: cia.direccion, municipio: cia.municipio ?? '' } };
  }
  return base;
}

export interface ErroresSeleccion { guardada?: string; direccion?: string; municipio?: string; alias?: string }
export function erroresDe(s: Seleccion): ErroresSeleccion {
  const libre = s.modo === 'libre';
  return {
    guardada: s.modo === 'guardada' && !s.direccionId ? 'Elija una dirección guardada, o cambie a «Otra dirección» o «Sin dirección».' : undefined,
    direccion: libre && !s.campos.direccion.trim() ? 'Escriba la dirección, o elija «Sin dirección».' : undefined,
    municipio: libre && !s.campos.municipio.trim() ? 'Escriba el municipio.' : undefined,
    alias: libre && s.guardar && !s.alias.trim() ? 'Escriba un alias para guardarla, o desmarque «Guardar para la próxima».' : undefined,
  };
}
export const seleccionValida = (s: Seleccion) => !Object.values(erroresDe(s)).some(Boolean);

/** 409 del alias al programar con «Guardar para la próxima» (pregunta de contrato P1). Calco del 409 de «Motivos de
 *  llegada»; ofrece las dos salidas: otro alias o no guardarla. Sin el nombre de la compañía: ya está en el modal. */
export const copyAliasRepetido = (alias: string) =>
  `Ya existe una dirección guardada con el alias «${alias}». Cambie el alias o desmarque «Guardar para la próxima».`;

function contactoDe(d: { contactoNombre: string | null; contactoTelefono: string | null }): string | null {
  if (d.contactoNombre && d.contactoTelefono) return `${d.contactoNombre} · ${d.contactoTelefono}`;
  return d.contactoNombre ?? d.contactoTelefono;
}

/** Lo que se copia al acta y verá el mensajero, de la guardada elegida (solo lectura). */
function Resumen({ d, id }: { d: DireccionCliente; id: string }) {
  const contacto = contactoDe(d);
  return (
    <div id={id} className="rounded-[9px] border border-[color:var(--color-border)] px-3 py-2.5 text-sm">
      <p className={`m-0 ${TINTA_1}`}>{d.direccion} · {d.municipio}</p>
      {d.indicaciones && <p className={`m-0 mt-0.5 ${TINTA_2}`}>{d.indicaciones}</p>}
      <p className={`m-0 mt-0.5 ${TINTA_2}`}>{contacto ? `Contacto: ${contacto}` : 'Sin contacto'}</p>
    </div>
  );
}

export default function SelectorDireccion({
  cia, carga, libreta, seleccion: s, onCambio, intento, puedeGuardar, errorAlias, onReintentar, disabled, aliasRef,
}: {
  cia: Compania; carga: Carga; libreta: DireccionCliente[]; seleccion: Seleccion; onCambio: (s: Seleccion) => void;
  /** Se intentó confirmar: se muestran los errores. */
  intento: boolean;
  /** `logistica.direcciones.gestionar`: sin ella no aparece «Guardar para la próxima». */
  puedeGuardar: boolean;
  /** Error del servidor en el alias (409). */
  errorAlias?: string;
  onReintentar: () => void; disabled?: boolean; aliasRef?: Ref<HTMLInputElement>;
}) {
  const id = useId();
  const hay = carga === 'ok' && libreta.length > 0;
  const llena = libreta.length >= MAX_DIRECCIONES;
  const set = (p: Partial<Seleccion>) => onCambio({ ...s, ...p });
  const setCampo = (k: keyof CamposLibre, v: string) => onCambio({ ...s, campos: { ...s.campos, [k]: v } });
  const err = intento ? erroresDe(s) : {};
  const ordenadas = ordenar(libreta);
  const elegida = libreta.find((d) => d.id === s.direccionId) ?? null;

  if (carga === 'cargando') {
    return (
      <fieldset className="m-0 mt-4 min-w-0 border-0 p-0">
        <legend className={`${ROTULO} p-0`}>Dirección de entrega</legend>
        <div role="status" aria-label={`Cargando las direcciones guardadas de ${cia.nombre}`} data-kit="esqueleto" className="space-y-2">
          <div className="kit-esqueleto h-8 w-[26rem] max-w-full" />
          <div className="kit-esqueleto h-11 w-full opacity-60" />
          <div className="kit-esqueleto h-[4.5rem] w-full opacity-60" />
        </div>
      </fieldset>
    );
  }

  return (
    <fieldset className="m-0 mt-4 min-w-0 border-0 p-0">
      <legend className={`${ROTULO} p-0`}>Dirección de entrega</legend>
      {carga === 'error' && (
        <div className="mb-2">
          <InlineAlert tono="warn" titulo="No pudimos cargar las direcciones guardadas."
            accion={<button type="button" className={flitBtnSecondarySm} onClick={onReintentar}>Reintentar</button>}>
            <p className="m-0">Mientras tanto puede escribir la dirección o seguir sin dirección.</p>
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
          {/* `<select>` nativo con `flitInp`, igual que el de «Mensajero» del mismo modal: una sola altura y un solo estilo de control. */}
          <div>
            <label htmlFor={`${id}-guardada`} className={ROTULO}>Dirección guardada</label>
            <select id={`${id}-guardada`} className={flitInp} value={s.direccionId} disabled={disabled}
              aria-invalid={err.guardada ? true : undefined}
              aria-describedby={[err.guardada ? `${id}-guardada-error` : '', elegida ? `${id}-resumen` : ''].filter(Boolean).join(' ') || undefined}
              onChange={(e) => set({ direccionId: e.target.value })}>
              <option value="">Elija una dirección…</option>
              {ordenadas.map((d) => (
                <option key={d.id} value={d.id}>{d.alias}{d.predeterminada ? ' (predeterminada)' : ''} · {d.municipio}</option>
              ))}
            </select>
            {err.guardada && <p id={`${id}-guardada-error`} className={ERROR}>{err.guardada}</p>}
          </div>
          {elegida && <Resumen d={elegida} id={`${id}-resumen`} />}
        </div>
      )}

      {s.modo === 'libre' && (
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Campo label="Dirección" obligatorio maxLength={300} valor={s.campos.direccion} disabled={disabled} error={err.direccion}
            onCambio={(v) => setCampo('direccion', v)} />
          <Campo label="Municipio" obligatorio maxLength={120} valor={s.campos.municipio} disabled={disabled} error={err.municipio}
            onCambio={(v) => setCampo('municipio', v)} />
          <Campo className="sm:col-span-2" label="Indicaciones" opcional maxLength={300} valor={s.campos.indicaciones} disabled={disabled}
            placeholder="Ej.: recepción del piso 5, preguntar por Contabilidad" onCambio={(v) => setCampo('indicaciones', v)} />
          <Campo label="Contacto" opcional maxLength={150} valor={s.campos.contactoNombre} disabled={disabled}
            onCambio={(v) => setCampo('contactoNombre', v)} />
          <Campo label="Teléfono del contacto" opcional inputMode="tel" maxLength={30} valor={s.campos.contactoTelefono} disabled={disabled}
            onCambio={(v) => setCampo('contactoTelefono', v)} />
          {s.deLaFicha && <p className={`${AYUDA} !mt-0 sm:col-span-2`}>Tomada de la ficha de la compañía.</p>}
          {puedeGuardar && carga === 'ok' && (
            <div className="space-y-2 sm:col-span-2">
              <Casilla checked={s.guardar && !llena} disabled={disabled || llena} onCambio={(v) => set({ guardar: v })} titulo="Guardar para la próxima"
                ayuda={llena
                  ? `${cia.nombre} ya tiene ${MAX_DIRECCIONES} direcciones guardadas, el máximo. Esta vale solo para esta entrega.`
                  : libreta.length === 0
                    ? `${cia.nombre} aún no tiene direcciones guardadas: si la guarda, la próxima vez viene elegida.`
                    : 'Si no la guarda, vale solo para esta entrega.'} />
              {s.guardar && !llena && (
                <Campo className="sm:pl-8" label="Alias" obligatorio maxLength={80} valor={s.alias} disabled={disabled}
                  inputRef={aliasRef} placeholder="Ej.: Bodega Sur" error={err.alias ?? errorAlias}
                  ayuda="Así la encuentra la próxima vez. No se repite en la compañía."
                  onCambio={(v) => set({ alias: v })} />
              )}
            </div>
          )}
        </div>
      )}

      {s.modo === 'vacia' && (
        <p className={`mb-0 mt-2 text-sm ${TINTA_2}`}>
          La entrega sale sin dirección: el mensajero confirma con la compañía dónde entregar. No hace falta para seguir.
        </p>
      )}
    </fieldset>
  );
}
