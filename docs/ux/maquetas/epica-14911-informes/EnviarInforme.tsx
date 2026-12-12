// Maqueta (c) — panel lateral «Enviar al cliente» (Épica #14911, PR c2; UX §17.2). Descartable.
// Prellenado desde `GET /informes/:id/envio` (lectura de PII con `logPiiAccess`); las direcciones viajan solo en el
// BODY de `POST /informes/:id/enviar`. Una primaria: «Enviar al cliente».
import { useId, useState, type RefObject } from 'react';
import FlitModal from '@/components/flit/FlitModal';
import InlineAlert from '@/components/flit/InlineAlert';
import GradientButton, { claseBoton } from '@/components/flit/GradientButton';
import { flitInp } from '@/components/flit/flitPageKit';
import { Icono } from '@/components/flit/kit/Icono';
import { Esqueleto } from '@/components/torre-cliente/piezas';
import { AyudaConContador, CampoCorreos, correoValido } from './piezas';
import { paginasDe } from './PdfPrevia';
import {
  ASUNTO_POR_DEFECTO, CORREOS, CUERPO_POR_DEFECTO, FRECUENCIAS, PROGRAMACIONES, cliente, espera, fecha, nombreAdjunto, periodo,
  renderPlantilla, type FuentePropuesta, type Informe, type PropuestaEnvio,
} from './mocks';

const MAX_ASUNTO = 200;
const MAX_CUERPO = 5000;

/** Lo que devolvería `GET …/envio` → `propuesta` (prioridad: programación → último envío del informe → último envío al cliente → plantilla). */
export function propuestaDe(inf: Informe, escenario: string): PropuestaEnvio {
  const c = cliente(inf.clienteId).nombre;
  const r = (t: string) => renderPlantilla(t, c, inf.desde, inf.hasta);
  const p = PROGRAMACIONES.find((x) => x.id === inf.programacionId);
  if (escenario === 'enviar-primero') return { para: [], cc: [], asunto: r(ASUNTO_POR_DEFECTO), cuerpo: r(CUERPO_POR_DEFECTO), fuente: 'plantilla' };
  if (inf.estado === 'error_envio' || inf.ultimoEnvio) {
    return { para: p?.para ?? CORREOS.sur, cc: p?.cc ?? [], asunto: r(p?.asunto ?? ASUNTO_POR_DEFECTO), cuerpo: r(p?.cuerpo ?? CUERPO_POR_DEFECTO), fuente: 'ultimo_envio_informe' };
  }
  if (p) return { para: p.para, cc: p.cc, asunto: r(p.asunto), cuerpo: r(p.cuerpo), fuente: 'programacion' };
  const para = escenario === 'enviar-errores' ? [...CORREOS.centro, 'gerencia@vehiculos-centro'] : CORREOS.centro;
  return { para, cc: CORREOS.centroCc, asunto: escenario === 'enviar-errores' ? '' : r(ASUNTO_POR_DEFECTO), cuerpo: r(CUERPO_POR_DEFECTO), fuente: 'ultimo_envio_cliente' };
}

function fraseFuente(f: FuentePropuesta, inf: Informe): string {
  const c = cliente(inf.clienteId).nombre;
  const p = PROGRAMACIONES.find((x) => x.id === inf.programacionId);
  const frec = p ? FRECUENCIAS.find((x) => x.valor === p.frecuencia)?.etiqueta.toLowerCase() : '';
  switch (f) {
    case 'programacion': return `Destinatarios, asunto y mensaje de la programación ${frec} de ${c}. Los cambios valen solo para este envío.`;
    case 'ultimo_envio_informe': return 'Los mismos destinatarios y el mismo mensaje del último envío de este informe. Revíselos antes de enviarlo de nuevo.';
    case 'ultimo_envio_cliente': return `Destinatarios y mensaje del último informe que se envió a ${c}. Revíselos antes de enviar.`;
    default: return `Es el primer informe que se envía a ${c}: escriba a quién va.`;
  }
}

type FalloEnvio = 'en_curso' | 'version' | 'correo' | 'pdf' | 'limite' | 'red' | null;
const COPY_FALLO: Record<Exclude<FalloEnvio, null>, { tono: 'warn' | 'danger'; texto: string }> = {
  en_curso: { tono: 'warn', texto: 'Este informe ya se está enviando. Espere a que termine para enviarlo de nuevo.' },
  version: { tono: 'warn', texto: 'El informe cambió mientras preparaba el correo y ahora va en otra versión. Revise la previa antes de enviarlo: su correo sigue aquí.' },
  correo: { tono: 'danger', texto: 'El correo de FLITO no está disponible ahora y el informe no se envió. Avise a soporte; mientras tanto puede descargar el PDF.' },
  pdf: { tono: 'danger', texto: 'No encontramos el PDF de este informe y no se envió. Recargue la página; si sigue igual, avise a soporte.' },
  limite: { tono: 'warn', texto: 'Ha enviado varios informes seguidos. Espere un minuto e intente de nuevo.' },
  red: { tono: 'danger', texto: 'No pudimos enviar el informe. Intente de nuevo: su correo sigue aquí.' },
};

export default function EnviarInforme({ inf, escenario, restoreFocus, onCerrar, onEnviado }: {
  inf: Informe; escenario: string; restoreFocus: RefObject<HTMLElement | null>;
  onCerrar: () => void; onEnviado: (destinatarios: number) => void;
}) {
  const id = useId();
  const inicial = propuestaDe(inf, escenario);
  const [para, setPara] = useState(inicial.para);
  const [cc, setCc] = useState(inicial.cc);
  const [asunto, setAsunto] = useState(inicial.asunto);
  const [cuerpo, setCuerpo] = useState(inicial.cuerpo);
  const [intento, setIntento] = useState(escenario === 'enviar-errores');
  const [ocupado, setOcupado] = useState(false);
  const [fallo, setFallo] = useState<FalloEnvio>(escenario === 'enviar-503' ? 'correo' : escenario === 'enviar-version' ? 'version' : null);
  const [carga, setCarga] = useState<'cargando' | 'error' | 'ok'>(escenario === 'enviar-cargando' ? 'cargando' : escenario === 'enviar-error' ? 'error' : 'ok');
  const c = cliente(inf.clienteId);
  const per = periodo(inf.desde, inf.hasta);

  const errPara = intento && para.length === 0 ? 'Escriba al menos un correo en Para.' : null;
  const errAsunto = intento && !asunto.trim() ? 'Escriba el asunto.' : null;
  const errCuerpo = intento && !cuerpo.trim() ? 'Escriba el mensaje.' : null;
  const correosMal = [...para, ...cc].some((x) => !correoValido(x)) || para.length > 10 || cc.length > 10 || cc.some((x) => para.includes(x));
  const total = para.length + cc.filter((x) => !para.includes(x)).length;

  const enviar = async () => {
    setIntento(true);
    if (!para.length || !asunto.trim() || !cuerpo.trim() || correosMal) {
      // Foco al primer campo con error (regla 12).
      requestAnimationFrame(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    setOcupado(true); setFallo(null);
    await espera(900);
    setOcupado(false);
    onEnviado(total);
  };

  return (
    <FlitModal title="Enviar al cliente" antetitulo={`${c.nombre} · ${per}`} lateral onClose={onCerrar} restoreFocusRef={restoreFocus} cierreBloqueado={ocupado}>
      <form className="flex min-h-0 flex-1 flex-col" noValidate onSubmit={(e) => { e.preventDefault(); void enviar(); }}>
        <div className="flex min-w-0 flex-col gap-5 overflow-y-auto p-4 sm:p-5">
          {carga === 'cargando' && (
            <>
              <p role="status" className="m-0 text-sm text-[color:var(--color-text-secondary)]">Preparando el correo…</p>
              <Esqueleto alto={360} etiqueta="Cargando los destinatarios" />
            </>
          )}
          {carga === 'error' && (
            <InlineAlert tono="danger">
              <p className="m-0">No pudimos cargar los destinatarios. Intente de nuevo.</p>
              <button type="button" className={`${claseBoton('secondary', 'sm')} mt-2`} onClick={() => setCarga('ok')}>Reintentar</button>
            </InlineAlert>
          )}
          {carga === 'ok' && (
            <fieldset disabled={ocupado} className="m-0 flex min-w-0 flex-col gap-5 border-0 p-0">
              <legend className="sr-only">Correo al cliente</legend>
              <p className="m-0 flex items-start gap-2 rounded-[9px] bg-[var(--color-surface-sunken)] px-3 py-2.5 text-xs text-[color:var(--color-text-secondary)]">
                <Icono nombre="correo" size={16} className="mt-px shrink-0" />
                <span>{fraseFuente(inicial.fuente, inf)}</span>
              </p>
              {inf.estado === 'enviado' && inf.ultimoEnvio && (
                <InlineAlert tono="info">El cliente ya recibió la versión {inf.ultimoEnvio.version} el {fecha(inf.ultimoEnvio.en)}. Se le enviará otra vez.</InlineAlert>
              )}
              {fallo && <InlineAlert tono={COPY_FALLO[fallo].tono}>{COPY_FALLO[fallo].texto}</InlineAlert>}

              <CampoCorreos id={`${id}-para`} label="Para" valor={para} onCambio={setPara} error={errPara}
                ayuda="Escriba un correo y pulse Enter o coma. Entre 1 y 10." />
              <CampoCorreos id={`${id}-cc`} label="CC (opcional)" valor={cc} onCambio={setCc} otros={para} otrosNombre="Para"
                ayuda="Hasta 10. Reciben una copia." />

              <div className="flex flex-col gap-1.5">
                <label htmlFor={`${id}-asunto`} className="text-[0.8125rem] font-semibold">Asunto</label>
                <input id={`${id}-asunto`} className={flitInp} value={asunto} maxLength={MAX_ASUNTO} aria-invalid={!!errAsunto || undefined}
                  aria-describedby={`${id}-asunto-a${errAsunto ? ` ${id}-asunto-e` : ''}`} onChange={(e) => setAsunto(e.target.value.replace(/[\r\n]/g, ' '))} />
                <AyudaConContador id={`${id}-asunto-a`} texto="Una sola línea." n={asunto.length} max={MAX_ASUNTO} />
                {errAsunto && <p id={`${id}-asunto-e`} role="alert" className="m-0 text-xs font-medium text-[color:var(--flit-danger-ink)]">{errAsunto}</p>}
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor={`${id}-cuerpo`} className="text-[0.8125rem] font-semibold">Mensaje</label>
                <textarea id={`${id}-cuerpo`} rows={9} maxLength={MAX_CUERPO} value={cuerpo} aria-invalid={!!errCuerpo || undefined}
                  aria-describedby={`${id}-cuerpo-a${errCuerpo ? ` ${id}-cuerpo-e` : ''}`} onChange={(e) => setCuerpo(e.target.value)}
                  className={`${flitInp} resize-y leading-relaxed`} />
                <AyudaConContador id={`${id}-cuerpo-a`} texto="Texto sin formato. Los saltos de línea se respetan." n={cuerpo.length} max={MAX_CUERPO} />
                {errCuerpo && <p id={`${id}-cuerpo-e`} role="alert" className="m-0 text-xs font-medium text-[color:var(--flit-danger-ink)]">{errCuerpo}</p>}
              </div>

              <div className="flex flex-col gap-1.5">
                <p className="m-0 text-[0.8125rem] font-semibold" id={`${id}-adj`}>Adjunto</p>
                <div className="flex items-center gap-3 rounded-[9px] border border-[color:var(--color-border)] px-3 py-2.5" aria-labelledby={`${id}-adj`} role="group">
                  <Icono nombre="documento" size={22} className="shrink-0 text-[color:var(--kit-azul)]" />
                  <span className="min-w-0 text-sm">
                    <span className="block break-all font-medium">{nombreAdjunto(inf)}</span>
                    <span className="block text-xs text-[color:var(--color-text-secondary)]">Versión {inf.version} · {paginasDe(inf, inf.hallazgos)} páginas · la misma de la previa</span>
                  </span>
                </div>
              </div>

              <p className="m-0 text-xs text-[color:var(--color-text-secondary)]">
                Sale desde la dirección de FLITO, que no recibe respuestas. Si espera que el cliente le responda, dígale en el mensaje a dónde escribir.
              </p>
            </fieldset>
          )}
        </div>

        <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-[color:var(--color-border)] p-4 sm:p-5">
          {carga === 'ok' && (
            <GradientButton type="submit" ocupado={ocupado}>
              <Icono nombre="correo" size={18} /> {ocupado ? 'Enviando…' : 'Enviar al cliente'}
            </GradientButton>
          )}
          <button type="button" className={claseBoton('ghost')} disabled={ocupado} onClick={onCerrar}>Cancelar</button>
          {carga === 'ok' && total > 0 && (
            <span className="basis-full text-xs text-[color:var(--color-text-secondary)] sm:ml-auto sm:basis-auto" aria-live="polite">
              {total === 1 ? '1 destinatario' : `${total} destinatarios`}
            </span>
          )}
        </div>
      </form>
    </FlitModal>
  );
}
