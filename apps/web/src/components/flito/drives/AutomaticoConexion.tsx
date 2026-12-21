// Épica #15149 (UX §2.10, D9) — Procesar en automático, por conexión. El interruptor guarda al instante (toast); la hora
// fija o el intervalo piden «Guardar automático» si cambiaron. El primer encendido marca como visto lo que ya había en la
// carpeta: solo se procesa lo nuevo (lo dice el aviso persistente y el toast).
import { useEffect, useId, useState } from 'react';
import {
  DRIVE_AUTO_HORA_DEFECTO, DRIVE_AUTO_INTERVALO_MAX, DRIVE_AUTO_INTERVALO_MIN, type AutomaticoDriveBody, type DriveAutoModo, type DriveConexionDto,
  type RespuestaCarpetasExcluidasDrive,
} from '@operaciones/shared-types';
import FlitSwitch from '../../flit/FlitSwitch';
import GradientButton from '../../flit/GradientButton';
import { FlitField, flitInp } from '../../flit/flitPageKit';
import { toastError, toastOk } from '../../flit/ToastFlito';
import { drivesSecretariasApi } from '../../../lib/drivesSecretariasApi';
import { HORAS_DEL_DIA, errorDeIntervalo, esNoDisponible, resumenExcluidas, textoHora } from '../../../lib/drivesSecretarias';

const secundario = { color: 'var(--color-text-secondary)' } as const;
const INTERVALO_DEFECTO = 60;

type Excluidas = { fase: 'cargando' } | { fase: 'error' } | { fase: 'lista'; datos: RespuestaCarpetasExcluidasDrive };

export default function AutomaticoConexion({ conexion, puedeGestionar, puedeVerCarpetas, refrescoExcluidas, onActualizada, onNoDisponible }: {
  conexion: DriveConexionDto; puedeGestionar: boolean;
  /** Ver las subcarpetas excluidas exige poder listar archivos; sin ese permiso no se pide ni se pinta «No lee: …». */
  puedeVerCarpetas: boolean;
  /** Sube cuando una subcarpeta entra o sale del automático (o se pide actualizar). */
  refrescoExcluidas: number;
  onActualizada: (c: DriveConexionDto) => void; onNoDisponible: () => void;
}) {
  const base = useId();
  const pausada = conexion.estado === 'pausada';
  const [modo, setModo] = useState<DriveAutoModo>(conexion.autoModo ?? 'hora_fija');
  const [hora, setHora] = useState(conexion.autoHora ?? DRIVE_AUTO_HORA_DEFECTO);
  const [intervaloTxt, setIntervaloTxt] = useState(String(conexion.autoIntervaloMinutos ?? INTERVALO_DEFECTO));
  const [errIntervalo, setErrIntervalo] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [anuncio, setAnuncio] = useState('');
  const [excluidas, setExcluidas] = useState<Excluidas>({ fase: 'cargando' });
  const [nonceExcluidas, setNonceExcluidas] = useState(0);

  // Épica #15149 (decisión 8): una exclusión a nivel 2 no queda invisible desde la raíz.
  useEffect(() => {
    if (!puedeVerCarpetas) return undefined;
    let vivo = true;
    drivesSecretariasApi.carpetasExcluidas(conexion.id)
      .then((r) => { if (vivo) setExcluidas({ fase: 'lista', datos: r }); })
      .catch(() => { if (vivo) setExcluidas({ fase: 'error' }); });
    return () => { vivo = false; };
  }, [conexion.id, puedeVerCarpetas, refrescoExcluidas, nonceExcluidas]);
  const resumen = excluidas.fase === 'lista' ? resumenExcluidas(excluidas.datos.carpetas, excluidas.datos.total) : null;

  // Cambió la conexión elegida (o el servidor devolvió otra versión): el borrador vuelve a lo guardado.
  useEffect(() => {
    setModo(conexion.autoModo ?? 'hora_fija'); setHora(conexion.autoHora ?? DRIVE_AUTO_HORA_DEFECTO);
    setIntervaloTxt(String(conexion.autoIntervaloMinutos ?? INTERVALO_DEFECTO)); setErrIntervalo(null);
  }, [conexion.id, conexion.autoModo, conexion.autoHora, conexion.autoIntervaloMinutos, conexion.automatico]);

  const sucio = conexion.automatico && (
    modo !== conexion.autoModo
    || (modo === 'hora_fija' && hora !== conexion.autoHora)
    || (modo === 'intervalo' && Number(intervaloTxt) !== conexion.autoIntervaloMinutos)
  );

  const cuerpo = (automatico: boolean): AutomaticoDriveBody => {
    if (!automatico) return { automatico: false };
    return modo === 'hora_fija' ? { automatico: true, modo, hora } : { automatico: true, modo, intervaloMinutos: Number(intervaloTxt) };
  };

  const enviar = async (automatico: boolean, mensaje: string) => {
    if (automatico && modo === 'intervalo') {
      const err = errorDeIntervalo(intervaloTxt);
      if (err) { setErrIntervalo(err); return; }
    }
    setOcupado(true);
    try {
      const nueva = await drivesSecretariasApi.automatico(conexion.id, cuerpo(automatico));
      onActualizada(nueva);
      toastOk(mensaje); setAnuncio(mensaje);
    } catch (e) {
      if (esNoDisponible(e)) onNoDisponible();
      toastError('No se pudo guardar el automático. Inténtalo de nuevo.', () => void enviar(automatico, mensaje));
    } finally { setOcupado(false); }
  };

  const alternar = (encender: boolean) => {
    if (encender) {
      void enviar(true, conexion.autoArrancado
        ? 'Automático encendido.'
        : 'Automático encendido. Lo que ya estaba en la carpeta se marca como visto; solo se procesará lo nuevo.');
    } else void enviar(false, 'Automático apagado en esta conexión.');
  };

  const cancelar = () => {
    setModo(conexion.autoModo ?? 'hora_fija'); setHora(conexion.autoHora ?? DRIVE_AUTO_HORA_DEFECTO);
    setIntervaloTxt(String(conexion.autoIntervaloMinutos ?? INTERVALO_DEFECTO)); setErrIntervalo(null);
  };

  const idAyuda = `${base}-ayuda`;
  return (
    <section aria-label="Procesar en automático" className="flex flex-col gap-3 rounded-[9px] border p-3" style={{ borderColor: 'var(--color-border)' }} data-testid="bloque-automatico">
      <p role="status" aria-live="polite" className="sr-only">{anuncio}</p>
      <div className="flex flex-wrap items-center gap-3">
        <FlitSwitch checked={conexion.automatico} etiqueta="Procesar en automático" ocupado={ocupado}
          deshabilitado={!puedeGestionar || pausada} describedBy={idAyuda} testId="switch-automatico" onToggle={alternar} />
        <span className="text-sm font-semibold" style={{ color: 'var(--color-text-primary)' }} aria-hidden="true">Procesar en automático</span>
        <span className="text-sm" style={secundario}>{conexion.automatico ? 'Encendido' : 'Apagado'}</span>
      </div>
      <p id={idAyuda} className="m-0 text-xs" style={secundario}>
        {pausada
          ? 'La conexión está pausada: reactívala en «Editar» para usar el automático.'
          : !puedeGestionar
            ? 'Tu usuario puede ver el automático pero no cambiarlo.'
            : conexion.autoArrancado
              ? 'Lee la carpeta raíz y hasta 2 niveles de subcarpetas, salvo las que excluyas. Solo procesa los PDF nuevos.'
              : 'Lee la carpeta raíz y hasta 2 niveles de subcarpetas. Al encenderlo por primera vez, lo que ya está ahí se marca como visto y solo se procesará lo nuevo.'}
      </p>
      {puedeVerCarpetas && resumen && (
        <p className="m-0 text-xs" style={secundario} data-testid="automatico-no-lee">
          {resumen.tipo === 'rutas' ? <><b className="font-semibold">No lee:</b> {resumen.texto}</> : resumen.texto}
        </p>
      )}
      {puedeVerCarpetas && excluidas.fase === 'error' && (
        <p className="m-0 flex flex-wrap items-center gap-x-2 text-xs" style={secundario}>
          No se pudo saber qué subcarpetas no lee.
          <GradientButton variant="ghost" size="sm" onClick={() => { setExcluidas({ fase: 'cargando' }); setNonceExcluidas((n) => n + 1); }}>Reintentar</GradientButton>
        </p>
      )}

      {conexion.automatico && puedeGestionar && !pausada && (
        <div className="flex flex-col gap-3">
          <fieldset className="m-0 min-w-0 border-0 p-0" disabled={ocupado}>
            <legend className="mb-1.5 p-0 text-[0.8125rem] font-semibold" style={{ color: 'var(--color-text-primary)' }}>Frecuencia</legend>
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              {([['hora_fija', 'Hora fija'], ['intervalo', 'Intervalo']] as const).map(([id, etiqueta]) => (
                <label key={id} className="flex min-h-9 cursor-pointer items-center gap-2 text-sm" style={{ color: 'var(--color-text-primary)' }}>
                  <input type="radio" name={`${base}-modo`} checked={modo === id} onChange={() => setModo(id)} className="h-4 w-4 accent-[var(--kit-azul)]" />
                  {etiqueta}
                </label>
              ))}
            </div>
          </fieldset>
          {modo === 'hora_fija' ? (
            <div className="max-w-xs">
              <FlitField label="Hora de ejecución" inputId={`${base}-hora`}>
                <select id={`${base}-hora`} className={flitInp} value={hora} disabled={ocupado} aria-describedby={`${base}-hora-ayuda`} onChange={(e) => setHora(Number(e.target.value))}>
                  {HORAS_DEL_DIA.map((h) => <option key={h} value={h}>{textoHora(h)}</option>)}
                </select>
              </FlitField>
              <p id={`${base}-hora-ayuda`} className="m-0 mt-1 text-xs" style={secundario}>Hora Colombia (America/Bogota), todos los días.</p>
            </div>
          ) : (
            <div className="max-w-xs">
              <FlitField label="Cada cuántos minutos" inputId={`${base}-intervalo`}>
                <input id={`${base}-intervalo`} type="number" inputMode="numeric" min={DRIVE_AUTO_INTERVALO_MIN} max={DRIVE_AUTO_INTERVALO_MAX} step={1}
                  className={flitInp} value={intervaloTxt} disabled={ocupado} aria-invalid={errIntervalo ? true : undefined}
                  aria-describedby={errIntervalo ? `${base}-intervalo-error` : `${base}-intervalo-ayuda`}
                  onChange={(e) => { setIntervaloTxt(e.target.value); if (errIntervalo) setErrIntervalo(null); }} />
              </FlitField>
              {errIntervalo
                ? <p id={`${base}-intervalo-error`} role="alert" className="m-0 mt-1 text-xs" style={{ color: 'var(--kit-rojo-texto)' }}>{errIntervalo}</p>
                : <p id={`${base}-intervalo-ayuda`} className="m-0 mt-1 text-xs" style={secundario}>Entre {DRIVE_AUTO_INTERVALO_MIN} y {DRIVE_AUTO_INTERVALO_MAX} minutos. No más seguido para no gastar OCR de más.</p>}
            </div>
          )}
          {sucio && (
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
              <GradientButton variant="ghost" disabled={ocupado} onClick={cancelar}>Cancelar cambios</GradientButton>
              <GradientButton ocupado={ocupado} onClick={() => void enviar(true, 'Frecuencia guardada.')}>Guardar automático</GradientButton>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
