// Épica #14911 (ADR-0061, PR c2) — Tarjeta «Estado del informe» del detalle (UX `docs/ux/epica-14911-informes.md`
// §17.1 y §17.3; maqueta aprobada `DetalleInforme.tsx`). Solo presentación: el detalle le pasa el informe, si el sondeo
// del envío se agotó y las acciones. Una sola primaria por estado (Confirmar · Enviar al cliente · Reintentar envío);
// en `enviado`, «Reenviar» es secundario (§23). Sin direcciones: solo el número de destinatarios.
import { forwardRef, type ReactNode, type Ref } from 'react';
import { Link } from 'react-router-dom';
import type { CodigoErrorEnvioInforme, InformeDetalle } from '@operaciones/shared-types';
import StatusChip from '../../components/flit/StatusChip';
import { claseBoton } from '../../components/flit/GradientButton';
import { Icono } from '../../components/flit/kit/Icono';
import {
  ChipEstado, FRECUENCIAS_UI, RUTA_PROGRAMACIONES, fechaHora, frecuenciaDelPeriodo, horaAmPm, nDestinatarios,
} from './piezasInformes';

/** UX §17.3: nunca el texto del servidor SMTP (no viaja: el contrato solo da el código). */
const COPY_ERROR_ENVIO: Record<CodigoErrorEnvioInforme, string> = {
  INTENTOS_AGOTADOS: 'No pudimos entregar el correo después de 5 intentos.',
  SMTP_RECHAZO_TAMANO: 'El servidor de correo rechazó el mensaje porque el PDF es muy pesado.',
  PDF_NO_DISPONIBLE: 'No encontramos el PDF para adjuntarlo.',
  PDF_FORMATO_INVALIDO: 'El archivo guardado no es un PDF válido, así que no lo adjuntamos.',
  VERSION_CAMBIADA: 'El informe cambió antes de que saliera el correo.',
  ERROR_SMTP: 'No pudimos entregar el correo después de 5 intentos.',
  ERROR_S3: 'No pudimos entregar el correo después de 5 intentos.',
};
const INTENTOS_MAX = 5;

/** Hay un envío en cola (fila `pendiente` del outbox). */
export const envioEnCurso = (inf: InformeDetalle): boolean => inf.envio?.estado === 'pendiente';

interface Props {
  inf: InformeDetalle;
  /** El sondeo de 2 min terminó y el envío sigue `pendiente`. */
  tardando: boolean;
  puedeEnviar: boolean;
  puedeProgramar: boolean;
  /** Bloque de «Confirmar informe» (ya resuelto por el detalle) y avisos del 409 de confirmar. */
  confirmar: ReactNode;
  avisos: ReactNode;
  disparadorEnvio: Ref<HTMLButtonElement>;
  onEnviar: () => void;
  onActualizar: () => void;
  actualizando: boolean;
}

const TarjetaEstado = forwardRef<HTMLElement, Props>(function TarjetaEstado({
  inf, tardando, puedeEnviar, puedeProgramar, confirmar, avisos, disparadorEnvio, onEnviar, onActualizar, actualizando,
}, ref) {
  const envio = inf.envio;
  const enCurso = envioEnCurso(inf);
  const frec = frecuenciaDelPeriodo(inf.periodo);
  const frecTxt = frec ? `${FRECUENCIAS_UI[frec].etiqueta.toLowerCase()} ` : '';
  // D-c4: la última fila del outbox es un envío bueno de una versión anterior a la vigente.
  const desactualizado = !!envio && envio.estado === 'enviado' && envio.version < inf.version && inf.estado === 'generado';
  const errorPdf = envio?.errorCodigo === 'PDF_NO_DISPONIBLE' || envio?.errorCodigo === 'PDF_FORMATO_INVALIDO';

  let frase: string;
  if (enCurso && tardando) frase = 'El envío está tardando más de lo normal. FLITO lo sigue intentando; actualice en unos minutos para ver cómo terminó.';
  else if (enCurso && envio && envio.intentos > 0) {
    frase = `El intento ${envio.intentos} no salió. FLITO lo intenta otra vez${envio.proximoIntentoEn ? ` a las ${horaAmPm(envio.proximoIntentoEn)}` : ''} (intento ${Math.min(envio.intentos + 1, INTENTOS_MAX)} de ${INTENTOS_MAX}).`;
  } else if (enCurso && envio) frase = `Enviando a ${nDestinatarios(envio.destinatarios)}… Puede salir de esta página: el envío sigue.`;
  else if (inf.estado === 'por_revisar') {
    frase = inf.origen === 'programado'
      ? `Lo preparó la programación ${frecTxt}de este cliente. Revise la previa y los hallazgos y confírmelo; después, envíelo con «Enviar al cliente». Nada se envía solo.`
      : 'Revise la previa y los hallazgos. Al confirmarlo, queda listo para el cliente.';
  } else if (inf.estado === 'enviado') {
    frase = envio?.estado === 'enviado'
      ? `Enviado a ${nDestinatarios(envio.destinatarios)} el ${fechaHora(envio.actualizadoEn)}.`
      : `Enviado el ${fechaHora(inf.enviadoEn ?? inf.generadoEn)}.`;
  } else if (inf.estado === 'error_envio') {
    const codigo = envio?.errorCodigo ?? 'INTENTOS_AGOTADOS';
    frase = `${COPY_ERROR_ENVIO[codigo]} ${errorPdf ? 'Recargue la página e intente de nuevo; si sigue igual, avise a soporte.' : 'Revise los destinatarios e intente de nuevo.'}`;
  } else if (desactualizado && envio) {
    frase = `Cambió después del último envío: el cliente tiene la versión ${envio.version}. Envíele la versión ${inf.version} si quiere que la vea.`;
  } else frase = puedeEnviar ? 'Listo para el cliente. Revise la previa y envíelo.' : 'Listo para el cliente: descargue el PDF.';

  // «· último envío…» solo cuando aporta (§17.1): tras editar (D-c4) o en `error_envio` con un envío bueno anterior (D-c5).
  const ultimoEnvio = desactualizado && envio
    ? ` · último envío: versión ${envio.version}, ${fechaHora(envio.actualizadoEn)}, a ${nDestinatarios(envio.destinatarios)}`
    : inf.estado === 'error_envio' && inf.enviadoEn ? ` · último envío: ${fechaHora(inf.enviadoEn)}` : '';

  const puedeAccionEnvio = !enCurso && puedeEnviar && inf.estado !== 'por_revisar';
  let accion: ReactNode = null;
  if (puedeAccionEnvio && inf.estado === 'enviado') {
    accion = (
      <button ref={disparadorEnvio} type="button" className={claseBoton('secondary')} onClick={onEnviar}>
        <Icono nombre="correo" size={18} /> Reenviar
      </button>
    );
  } else if (puedeAccionEnvio) {
    accion = (
      <button ref={disparadorEnvio} type="button" className={claseBoton('primary')} onClick={onEnviar}>
        <Icono nombre={inf.estado === 'error_envio' ? 'reintento' : 'correo'} size={18} /> {inf.estado === 'error_envio' ? 'Reintentar envío' : 'Enviar al cliente'}
      </button>
    );
  }

  return (
    <section ref={ref} tabIndex={-1} className="card m-0! flex flex-col gap-3 outline-none lg:flex-row lg:items-center lg:justify-between" aria-label="Estado del informe">
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          {enCurso
            ? <StatusChip tone="active" icono={<Icono nombre="girador" size={14} className="motion-safe:animate-spin" />}>Enviando</StatusChip>
            : <ChipEstado estado={inf.estado} />}
          <span className="min-w-0 text-sm font-medium" role={enCurso ? 'status' : undefined} data-testid="frase-estado-informe">{frase}</span>
        </div>
        <p className="m-0 text-xs text-[color:var(--color-text-secondary)]">
          Generado el {fechaHora(inf.generadoEn)}{' '}
          {inf.generadoPor
            ? `por ${inf.generadoPor.nombre}`
            : <>por la {puedeProgramar ? <Link to={RUTA_PROGRAMACIONES} className="enlace-btn">programación {frecTxt.trim() || 'de informes'}</Link> : `programación ${frecTxt.trim() || 'de informes'}`}</>}
          {' · '}versión {inf.version}
          {inf.confirmadoPor && inf.confirmadoEn && ` · confirmado por ${inf.confirmadoPor.nombre} el ${fechaHora(inf.confirmadoEn)}`}
          {ultimoEnvio}
        </p>
        {enCurso && tardando && (
          <div>
            <button type="button" className={claseBoton('secondary', 'sm')} disabled={actualizando} onClick={onActualizar}>
              {actualizando ? 'Actualizando…' : 'Actualizar'}
            </button>
          </div>
        )}
        {avisos}
      </div>
      {accion && <div className="flex flex-col items-stretch gap-1 sm:items-start lg:items-end">{accion}</div>}
      {confirmar}
    </section>
  );
});

export default TarjetaEstado;
