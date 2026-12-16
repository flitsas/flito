// Épica #15021 (bloque 1, D4) — festivos de la recogida: los días que Operaciones marca como no hábiles. El contador de
// días de lo pendiente (y su alerta) se los salta; marcar o borrar uno corrige todos los contadores (diseño §3.4), y
// la pantalla «Hoy» vuelve a leer al momento (`onCambio`, como Parámetros y Organismos en ruta): «Día N», la alerta y
// «Con alerta» no quedan viejos. Consulta con `logistica.recogida.ver`; agregar y eliminar con `…operar`.
import { useCallback, useEffect, useId, useState } from 'react';
import type { FestivoDto } from '@operaciones/shared-types';
import { ApiError } from '../../../../lib/api';
import { recogidaApi } from '../../../../lib/recogidaApi';
import InlineAlert from '../../../flit/InlineAlert';
import { Cargador, ErrorVista, Vacio } from '../../../flit/Cargador';
import { toastError, toastOk } from '../../../flit/ToastFlito';
import { flitBtnPrimary, flitBtnSecondarySm, flitInp } from '../../../flit/flitPageKit';
import { fechaLarga } from '../../../../lib/recogidaHoy';
import { ROTULO, TINTA_1, TINTA_2 } from './piezasHoy';

const MAX_NOMBRE = 120;

/** «martes 8 de diciembre». */
const nombreDia = (fecha: string) => fechaLarga(fecha);

export default function FestivosLogistica({ anioActual, puedeEditar, onSinPermiso, onCambio }: {
  /** Año de «hoy» en Bogotá. */
  anioActual: number;
  puedeEditar: boolean;
  onSinPermiso: () => void;
  /** Los festivos cambiaron (alta, baja, o la baja ya estaba hecha): «Hoy» vuelve a leer. No se llama si falla. */
  onCambio: () => void;
}) {
  const id = useId();
  const [anio, setAnio] = useState(anioActual);
  const [festivos, setFestivos] = useState<FestivoDto[] | null>(null);
  const [fallo, setFallo] = useState(false);
  const [intento, setIntento] = useState(0);
  const [fecha, setFecha] = useState('');
  const [nombre, setNombre] = useState('');
  const [agregando, setAgregando] = useState(false);
  const [errorForm, setErrorForm] = useState<string | null>(null);
  const [borrando, setBorrando] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    setFestivos(null);
    setFallo(false);
    recogidaApi.festivos(anio)
      .then((fs) => { if (vivo) setFestivos([...fs].sort((a, b) => a.fecha.localeCompare(b.fecha))); })
      .catch(() => { if (vivo) setFallo(true); });
    return () => { vivo = false; };
  }, [anio, intento]);

  const recargar = useCallback(() => setIntento((n) => n + 1), []);

  const agregar = async () => {
    const n = nombre.trim();
    if (!fecha || !n) return;
    setAgregando(true);
    setErrorForm(null);
    try {
      const f = await recogidaApi.crearFestivo({ fecha, nombre: n });
      toastOk(`Festivo del ${nombreDia(f.fecha)} agregado: ese día no cuenta como hábil.`);
      setFecha('');
      setNombre('');
      if (f.fecha.slice(0, 4) === String(anio)) setFestivos((prev) => [...(prev ?? []), f].sort((a, b) => a.fecha.localeCompare(b.fecha)));
      onCambio();
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) { onSinPermiso(); return; }
      setErrorForm(e instanceof ApiError && e.status === 409
        ? 'Ese día ya está marcado como festivo.'
        : 'No pudimos agregar el festivo. Revise la fecha y el nombre e inténtelo de nuevo.');
    } finally {
      setAgregando(false);
    }
  };

  const borrar = async (f: FestivoDto) => {
    setBorrando(f.fecha);
    try {
      await recogidaApi.borrarFestivo(f.fecha);
      setFestivos((prev) => (prev ?? []).filter((x) => x.fecha !== f.fecha));
      toastOk(`Festivo del ${nombreDia(f.fecha)} eliminado: ese día vuelve a contar como hábil.`);
      onCambio();
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) { onSinPermiso(); return; }
      if (e instanceof ApiError && e.status === 404) {
        // Ya se había borrado (otra pestaña u otra persona): la lista y «Hoy» se releen.
        recargar();
        onCambio();
        toastOk(`El festivo del ${nombreDia(f.fecha)} ya se había eliminado.`);
        return;
      }
      toastError(`No pudimos eliminar el festivo del ${nombreDia(f.fecha)}. Inténtelo de nuevo.`, () => { void borrar(f); });
    } finally {
      setBorrando(null);
    }
  };

  const lista = () => {
    if (fallo) return <ErrorVista texto="No pudimos cargar los festivos." onReintentar={recargar} />;
    if (!festivos) return <Cargador texto="Cargando los festivos…" />;
    if (!festivos.length) {
      return <Vacio icono="calendario" texto={`No hay festivos marcados en ${anio}.`} detalle="Sin festivos, todos los días de lunes a viernes cuentan como hábiles." />;
    }
    return (
      // Sin margen inferior propio: la separación con el formulario la pone el `space-y-3` de la sección.
      <ul className="mx-0 mt-0 list-none rounded-[9px] border border-[color:var(--color-border)] p-0" aria-label={`Festivos de ${anio}`}>
        {festivos.map((f) => (
          <li key={f.fecha} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[color:var(--color-divider)] px-3 py-2.5 last:border-b-0">
            <span className="min-w-0 flex-[1_1_14rem] text-sm">
              <span className={`block font-semibold ${TINTA_1}`}>{nombreDia(f.fecha)}</span>
              <span className={`block text-xs ${TINTA_2}`}>{f.nombre} · lo marcó {f.creadoPorNombre}</span>
            </span>
            {puedeEditar && (
              <button type="button" className={flitBtnSecondarySm} disabled={borrando !== null} aria-busy={borrando === f.fecha || undefined}
                aria-label={`Eliminar el festivo del ${nombreDia(f.fecha)}`} onClick={() => { void borrar(f); }}>
                {borrando === f.fecha ? 'Eliminando…' : 'Eliminar'}
              </button>
            )}
          </li>
        ))}
      </ul>
    );
  };

  return (
    <section aria-labelledby={`${id}-titulo`} className="space-y-3">
      <div>
        <h3 id={`${id}-titulo`} className={`m-0 text-sm font-semibold ${TINTA_1}`}>Festivos</h3>
        <p className={`mb-0 mt-1 max-w-[80ch] text-sm ${TINTA_2}`}>
          Un festivo no cuenta como día hábil: los días de espera de lo pendiente se lo saltan.
        </p>
      </div>
      <div className="max-w-[12rem]">
        <label htmlFor={`${id}-anio`} className={ROTULO}>Año</label>
        <select id={`${id}-anio`} className={flitInp} value={anio} onChange={(e) => setAnio(Number(e.target.value))}>
          {[anioActual - 1, anioActual, anioActual + 1].map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
      </div>
      {lista()}
      {puedeEditar && (
        <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); void agregar(); }}>
          <div className="w-full sm:w-auto sm:min-w-[12rem]">
            <label htmlFor={`${id}-fecha`} className={ROTULO}>Fecha</label>
            <input id={`${id}-fecha`} type="date" className={flitInp} value={fecha} disabled={agregando}
              onChange={(e) => setFecha(e.target.value)} />
          </div>
          <div className="w-full sm:w-auto sm:min-w-[18rem] sm:flex-1">
            <label htmlFor={`${id}-nombre`} className={ROTULO}>Nombre</label>
            <input id={`${id}-nombre`} type="text" className={flitInp} value={nombre} maxLength={MAX_NOMBRE} disabled={agregando}
              placeholder="Ej.: Día de la Inmaculada Concepción" onChange={(e) => setNombre(e.target.value)} />
          </div>
          <button type="submit" className={`${flitBtnPrimary} w-full sm:w-auto`} disabled={agregando || !fecha || !nombre.trim()}
            aria-busy={agregando || undefined}>
            {agregando ? 'Agregando…' : 'Agregar festivo'}
          </button>
        </form>
      )}
      {errorForm && <InlineAlert tono="danger"><p className="m-0">{errorForm}</p></InlineAlert>}
    </section>
  );
}
