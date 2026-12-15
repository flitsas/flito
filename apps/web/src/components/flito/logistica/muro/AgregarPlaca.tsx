// Épica #15055, B2 (ADR-0064) — «Agregar una placa a la cuenta». La placa viaja en el cuerpo y vive solo en memoria
// (regla 14). El servidor decide: la agrega, dice que ya entra, pide elegir entre varios trámites o explica por qué no.
// Agregar es idempotente: repetir tras un corte no duplica nada.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { RE_PLACA_EXTRA, normalizarPlacaLogistica, type AgregarACuentaDto, type FilaMuroCuentaDto } from '@operaciones/shared-types';
import { ApiError } from '../../../../lib/api';
import { recogidaApi } from '../../../../lib/recogidaApi';
import GradientButton from '../../../flit/GradientButton';
import { FlitCard, flitInp } from '../../../flit/flitPageKit';
import { ROTULO, TINTA_1, TINTA_2 } from '../hoy/piezasHoy';
import { ERROR_PLACA_FORMATO } from '../historial/useHistorialPlaca';
import { ModalElegirTramite } from './DialogosMuro';
import { ERROR_AGREGAR, ERROR_AGREGAR_TRAMITE, PLACA_VACIA, YA_ENTRA, candidatosDe, textoNoAgregada } from './textosMuro';

type Agregada = Extract<AgregarACuentaDto, { resultado: 'agregada' }>;
type Mensaje = { tipo: 'error' | 'info'; texto: string };

export default function AgregarPlaca({ onAgregada, onYaEntra, onSinPermiso }: {
  onAgregada: (r: Agregada) => void;
  /** Ya estaba en la cuenta: el muro pudo quedar viejo. */
  onYaEntra: (f: FilaMuroCuentaDto) => void;
  onSinPermiso: () => void;
}) {
  const [placa, setPlaca] = useState('');
  const [mensaje, setMensaje] = useState<Mensaje | null>(null);
  const [enviando, setEnviando] = useState(false);
  /** 409 `VARIOS_TRAMITES`: la placa enviada y sus trámites agregables. */
  const [eleccion, setEleccion] = useState<{ placa: string; candidatos: FilaMuroCuentaDto[] } | null>(null);
  const [errorEleccion, setErrorEleccion] = useState<string | null>(null);
  const campo = useRef<HTMLInputElement>(null);
  const formulario = useRef<HTMLFormElement>(null);
  // Guarda de doble envío: el estado llega un render tarde para un doble clic.
  const enCurso = useRef(false);
  const vivo = useRef(true);
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);

  // Al responder, el foco vuelve al campo (el botón estuvo inhabilitado y lo perdió), salvo que el usuario ya esté en
  // otro control. Un contenedor (`tabIndex` -1) no cuenta: ahí cae el segundo clic de un doble clic sobre el botón.
  // Se cuenta cada respuesta: dos iguales seguidas también lo devuelven.
  const [respuestas, setRespuestas] = useState(0);
  useEffect(() => {
    if (respuestas === 0) return;
    const activo = document.activeElement;
    if (!(activo instanceof HTMLElement) || activo.tabIndex < 0 || formulario.current?.contains(activo)) campo.current?.focus();
  }, [respuestas]);

  const enviar = async (limpia: string, tramiteId?: string) => {
    if (enCurso.current) return;
    enCurso.current = true;
    setEnviando(true); setMensaje(null); setErrorEleccion(null);
    try {
      const r = await recogidaApi.agregarACuenta(tramiteId ? { placa: limpia, tramiteId } : { placa: limpia });
      if (r.resultado === 'agregada') onAgregada(r);
      if (!vivo.current) return;
      setEleccion(null);
      if (r.resultado === 'agregada') setPlaca('');
      else { setMensaje({ tipo: 'info', texto: YA_ENTRA }); onYaEntra(r.fila); }
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) { if (vivo.current) setEleccion(null); onSinPermiso(); return; }
      if (!vivo.current) return;
      const candidatos = candidatosDe(e);
      if (candidatos) { setEleccion({ placa: limpia, candidatos }); return; }
      const texto = textoNoAgregada(e);
      // Con el selector abierto, lo reintentable se queda en él; lo que ya no tiene arreglo lo cierra y lo dice el campo.
      if (tramiteId && !texto) { setErrorEleccion(ERROR_AGREGAR_TRAMITE); return; }
      setEleccion(null);
      setMensaje({ tipo: 'error', texto: texto ?? ERROR_AGREGAR });
    } finally {
      enCurso.current = false;
      if (vivo.current) { setEnviando(false); setRespuestas((n) => n + 1); }
    }
  };

  const alEnviar = (ev: FormEvent) => {
    ev.preventDefault();
    if (enCurso.current) return;
    const limpia = normalizarPlacaLogistica(placa);
    const falta = !limpia ? PLACA_VACIA : RE_PLACA_EXTRA.test(limpia) ? null : ERROR_PLACA_FORMATO;
    if (falta) { setMensaje({ tipo: 'error', texto: falta }); campo.current?.focus(); return; }
    setPlaca(limpia);
    void enviar(limpia);
  };

  const error = mensaje?.tipo === 'error' ? mensaje.texto : null;
  const info = mensaje?.tipo === 'info' ? mensaje.texto : null;
  return (
    <FlitCard>
      <h3 id="muro-agregar" className={`mx-0 mb-3 mt-0 text-base font-semibold ${TINTA_1}`}>Agregar una placa a la cuenta</h3>
      <form ref={formulario} aria-labelledby="muro-agregar" onSubmit={alEnviar} noValidate className="flex flex-wrap items-end gap-3">
        <div className="w-full sm:w-64">
          <label htmlFor="muro-placa" className={ROTULO}>Placa</label>
          <input id="muro-placa" ref={campo} className={`${flitInp} uppercase tracking-wider`} value={placa} readOnly={enviando}
            autoComplete="off" spellCheck={false} maxLength={10} inputMode="text" aria-invalid={error ? true : undefined}
            aria-describedby={[error && 'muro-placa-error', info && 'muro-placa-info', 'muro-placa-ayuda'].filter(Boolean).join(' ')}
            onChange={(e) => { setPlaca(e.target.value); setMensaje(null); }} />
        </div>
        <GradientButton type="submit" ocupado={enviando} className="max-sm:w-full">
          {enviando ? 'Agregando…' : 'Agregar a la cuenta'}
        </GradientButton>
        <div className="w-full space-y-1.5">
          {error && <p id="muro-placa-error" role="alert" className="m-0 text-sm font-semibold text-[color:var(--kit-rojo-texto)]">{error}</p>}
          {/* La región se monta siempre: lo que el lector anuncia es el cambio de su contenido. */}
          <p id="muro-placa-info" role="status" className={`m-0 text-sm font-semibold ${TINTA_1} empty:hidden`}>{info}</p>
          <p id="muro-placa-ayuda" className={`m-0 text-xs ${TINTA_2}`}>
            Para un trámite entregado o aprobado que no entra a la cuenta, por ejemplo de una compañía con la logística apagada. Los espacios y el guion no importan.
          </p>
        </div>
      </form>
      {eleccion && (
        <ModalElegirTramite candidatos={eleccion.candidatos} enviando={enviando} error={errorEleccion} foco={campo}
          onCerrar={() => { setEleccion(null); setErrorEleccion(null); }}
          onElegir={(tramiteId) => { void enviar(eleccion.placa, tramiteId); }} />
      )}
    </FlitCard>
  );
}
