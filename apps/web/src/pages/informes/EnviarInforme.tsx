// Épica #14911 (ADR-0061, PR c2) — Panel lateral «Enviar al cliente» del detalle del informe (UX
// `docs/ux/epica-14911-informes.md` §17.2; maqueta aprobada `EnviarInforme.tsx`). Una primaria: «Enviar al cliente».
//
// Ley 1581 (AGENTS §14 y §16): la propuesta llega de `GET /informes/:id/envio` (el API registra la lectura de PII) y las
// direcciones viajan SOLO en el BODY de `POST /informes/:id/enviar`. El borrador vive en el estado del panel: nada en
// la URL, en `localStorage` ni en la consola. Ante cualquier error del envío, el borrador se conserva.
import { useCallback, useEffect, useId, useState, type RefObject } from 'react';
import {
  ASUNTO_INFORME_MAX, CUERPO_INFORME_MAX,
  type EnvioInformeDetalle, type EnvioInformeResumen, type FuentePropuestaEnvioInforme, type InformeDetalle,
} from '@operaciones/shared-types';
import FlitModal from '../../components/flit/FlitModal';
import InlineAlert from '../../components/flit/InlineAlert';
import GradientButton, { claseBoton } from '../../components/flit/GradientButton';
import { flitInp } from '../../components/flit/flitPageKit';
import { Icono } from '../../components/flit/kit/Icono';
import { Esqueleto } from '../../components/torre-cliente/piezas';
import {
  camposDelError, enviarInformeCliente, falloEnvioInforme, leerEnvioInforme, type FalloEnvioInforme,
} from '../../lib/informes';
import { AyudaConContador, CampoCorreos, correosListos, totalDestinatarios } from './CampoCorreos';
import { FRECUENCIAS_UI, fechaHora, frecuenciaDelPeriodo, nDestinatarios, periodoInforme } from './piezasInformes';

type Carga = { tipo: 'cargando' } | { tipo: 'error' } | { tipo: 'ok'; envio: EnvioInformeDetalle };
type Fallo = Exclude<FalloEnvioInforme, 'campos'>;

const COPY_FALLO: Record<Fallo, { tono: 'warn' | 'danger'; texto: string }> = {
  en_curso: { tono: 'warn', texto: 'Este informe ya se está enviando. Espere a que termine para enviarlo de nuevo.' },
  version: { tono: 'warn', texto: 'El informe cambió mientras preparaba el correo y ahora va en otra versión. Revise la previa antes de enviarlo: su correo sigue aquí.' },
  estado: { tono: 'warn', texto: 'Este informe cambió de estado y ya no se puede enviar así. Recargue la página.' },
  sin_remitente: { tono: 'danger', texto: 'Falta configurar el correo remitente y el informe no se envió. Pídale a un administrador que lo guarde en Envío de soportes › Configuración de envíos; mientras tanto puede descargar el PDF.' },
  correo: { tono: 'danger', texto: 'El servidor de correo no está configurado y el informe no se envió. Avise a Tecnología; mientras tanto puede descargar el PDF.' },
  no_disponible: { tono: 'danger', texto: 'El correo de FLITO no está disponible ahora y el informe no se envió. Avise a soporte; mientras tanto puede descargar el PDF.' },
  pdf: { tono: 'danger', texto: 'No encontramos el PDF de este informe y no se envió. Recargue la página; si sigue igual, avise a soporte.' },
  limite: { tono: 'warn', texto: 'Ha enviado varios informes seguidos. Espere un minuto e intente de nuevo.' },
  red: { tono: 'danger', texto: 'No pudimos enviar el informe. Intente de nuevo: su correo sigue aquí.' },
};

/** De dónde sale la propuesta (D-c3, UX §17.2). */
function fraseFuente(f: FuentePropuestaEnvioInforme, inf: InformeDetalle): string {
  const c = inf.compania.nombre;
  const frec = frecuenciaDelPeriodo(inf.periodo);
  switch (f) {
    case 'programacion':
      return `Destinatarios, asunto y mensaje de la programación ${frec ? `${FRECUENCIAS_UI[frec].etiqueta.toLowerCase()} ` : ''}de ${c}. Los cambios valen solo para este envío.`;
    case 'ultimo_envio_informe': return 'Los mismos destinatarios y el mismo mensaje del último envío de este informe. Revíselos antes de enviarlo de nuevo.';
    case 'ultimo_envio_cliente': return `Destinatarios y mensaje del último informe que se envió a ${c}. Revíselos antes de enviar.`;
    default: return `Es el primer informe que se envía a ${c}: escriba a quién va.`;
  }
}

/** 400 de Zod → error junto al campo, por posición del correo (nunca el valor ni el texto crudo del API). */
function erroresDeCampos(campos: string[]): { para?: string; cc?: string; asunto?: string; cuerpo?: string } {
  const de = (raiz: 'para' | 'cc', nombre: string) => {
    const c = campos.find((x) => x === raiz || x.startsWith(`${raiz}.`));
    if (!c) return undefined;
    const n = Number(c.split('.')[1]);
    return Number.isInteger(n) ? `El correo ${n + 1} de ${nombre} no es válido. Corríjalo o quítelo.` : `Revise los correos de ${nombre}.`;
  };
  return {
    para: de('para', 'Para'),
    cc: de('cc', 'CC'),
    asunto: campos.includes('asunto') ? 'Revise el asunto: una sola línea de hasta 200 caracteres.' : undefined,
    cuerpo: campos.includes('cuerpo') ? 'Revise el mensaje: hasta 5.000 caracteres.' : undefined,
  };
}

export default function EnviarInforme({ inf, restoreFocus, onCerrar, onEncolado }: {
  inf: InformeDetalle; restoreFocus: RefObject<HTMLElement | null>;
  /** `refrescar`: el envío o el informe cambió por fuera (409): el detalle relee su estado. */
  onCerrar: (refrescar: boolean) => void;
  onEncolado: (envio: EnvioInformeResumen) => void;
}) {
  const id = useId();
  const [carga, setCarga] = useState<Carga>({ tipo: 'cargando' });
  const [para, setPara] = useState<string[]>([]);
  const [cc, setCc] = useState<string[]>([]);
  const [asunto, setAsunto] = useState('');
  const [cuerpo, setCuerpo] = useState('');
  const [intento, setIntento] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [fallo, setFallo] = useState<Fallo | null>(null);
  const [errApi, setErrApi] = useState<ReturnType<typeof erroresDeCampos>>({});

  const cargar = useCallback(() => {
    setCarga({ tipo: 'cargando' });
    leerEnvioInforme(inf.id)
      .then((envio) => {
        setPara(envio.propuesta.para);
        setCc(envio.propuesta.cc);
        setAsunto(envio.propuesta.asunto);
        setCuerpo(envio.propuesta.cuerpo);
        if (envio.enCurso) setFallo('en_curso');
        setCarga({ tipo: 'ok', envio });
      })
      .catch(() => setCarga({ tipo: 'error' }));
  }, [inf.id]);
  useEffect(() => { cargar(); }, [cargar]);

  const errPara = errApi.para ?? (intento && para.length === 0 ? 'Escriba al menos un correo en Para.' : null);
  const errAsunto = errApi.asunto ?? (intento && !asunto.trim() ? 'Escriba el asunto.' : null);
  const errCuerpo = errApi.cuerpo ?? (intento && !cuerpo.trim() ? 'Escriba el mensaje.' : null);
  const total = totalDestinatarios(para, cc);

  const enviar = async () => {
    setIntento(true);
    setErrApi({});
    if (!para.length || !asunto.trim() || !cuerpo.trim() || !correosListos(para, cc)) {
      // Foco al primer campo con error (regla 12).
      requestAnimationFrame(() => document.querySelector<HTMLElement>('.kit-modal [aria-invalid="true"]')?.focus());
      return;
    }
    setOcupado(true); setFallo(null);
    try {
      const r = await enviarInformeCliente(inf.id, { version: inf.version, para, cc, asunto: asunto.trim(), cuerpo });
      onEncolado(r.envio);
    } catch (e) {
      const f = falloEnvioInforme(e);
      if (f === 'campos') {
        setErrApi(erroresDeCampos(camposDelError(e)));
        requestAnimationFrame(() => document.querySelector<HTMLElement>('.kit-modal [aria-invalid="true"]')?.focus());
      } else {
        setFallo(f);
      }
      setOcupado(false);
    }
  };

  const ok = carga.tipo === 'ok' ? carga.envio : null;
  const cerrar = () => onCerrar(fallo === 'en_curso' || fallo === 'version' || fallo === 'estado');
  const bloqueado = fallo === 'en_curso' || fallo === 'estado';

  return (
    <FlitModal title="Enviar al cliente" antetitulo={`${inf.compania.nombre} · ${periodoInforme(inf.periodo)}`} lateral
      onClose={cerrar} restoreFocusRef={restoreFocus} cierreBloqueado={ocupado}>
      <form className="flex min-h-0 flex-1 flex-col" noValidate onSubmit={(e) => { e.preventDefault(); void enviar(); }}>
        <div className="flex min-w-0 flex-col gap-5 overflow-y-auto p-4 sm:p-5">
          {carga.tipo === 'cargando' && (
            <>
              <p role="status" className="m-0 text-sm text-[color:var(--color-text-secondary)]">Preparando el correo…</p>
              <Esqueleto alto={360} etiqueta="Cargando los destinatarios" />
            </>
          )}
          {carga.tipo === 'error' && (
            <InlineAlert tono="danger">
              <p className="m-0">No pudimos cargar los destinatarios. Intente de nuevo.</p>
              <button type="button" className={`${claseBoton('secondary', 'sm')} mt-2`} onClick={cargar}>Reintentar</button>
            </InlineAlert>
          )}
          {ok && (
            <fieldset disabled={ocupado} className="m-0 flex min-w-0 flex-col gap-5 border-0 p-0">
              <legend className="sr-only">Correo al cliente</legend>
              <p className="m-0 flex items-start gap-2 rounded-[9px] bg-[var(--color-surface-sunken)] px-3 py-2.5 text-xs text-[color:var(--color-text-secondary)]">
                <Icono nombre="correo" size={16} className="mt-px shrink-0" />
                <span>{fraseFuente(ok.propuesta.fuente, inf)}</span>
              </p>
              {inf.estado === 'enviado' && inf.envio?.estado === 'enviado' && (
                <InlineAlert tono="info">El cliente ya recibió la versión {inf.envio.version} el {fechaHora(inf.envio.actualizadoEn)}. Se le enviará otra vez.</InlineAlert>
              )}
              {fallo && <InlineAlert tono={COPY_FALLO[fallo].tono}>{COPY_FALLO[fallo].texto}</InlineAlert>}

              <CampoCorreos id={`${id}-para`} label="Para" valor={para} error={errPara}
                onCambio={(v) => { setPara(v); setErrApi((x) => ({ ...x, para: undefined })); }}
                ayuda="Escriba un correo y pulse Enter o coma. Entre 1 y 10." />
              <CampoCorreos id={`${id}-cc`} label="CC (opcional)" valor={cc} otros={para} otrosNombre="Para" error={errApi.cc}
                onCambio={(v) => { setCc(v); setErrApi((x) => ({ ...x, cc: undefined })); }}
                ayuda="Hasta 10. Reciben una copia." />

              <div className="flex min-w-0 flex-col gap-1.5">
                <label htmlFor={`${id}-asunto`} className="text-[0.8125rem] font-semibold">Asunto</label>
                <input id={`${id}-asunto`} className={flitInp} value={asunto} maxLength={ASUNTO_INFORME_MAX} aria-invalid={!!errAsunto || undefined}
                  aria-describedby={`${id}-asunto-a${errAsunto ? ` ${id}-asunto-e` : ''}`}
                  onChange={(e) => { setAsunto(e.target.value.replace(/[\r\n]+/g, ' ')); setErrApi((x) => ({ ...x, asunto: undefined })); }} />
                <AyudaConContador id={`${id}-asunto-a`} texto="Una sola línea." n={asunto.length} max={ASUNTO_INFORME_MAX} />
                {errAsunto && <p id={`${id}-asunto-e`} role="alert" className="m-0 text-xs font-medium text-[color:var(--flit-danger-ink)]">{errAsunto}</p>}
              </div>

              <div className="flex min-w-0 flex-col gap-1.5">
                <label htmlFor={`${id}-cuerpo`} className="text-[0.8125rem] font-semibold">Mensaje</label>
                <textarea id={`${id}-cuerpo`} rows={9} maxLength={CUERPO_INFORME_MAX} value={cuerpo} aria-invalid={!!errCuerpo || undefined}
                  aria-describedby={`${id}-cuerpo-a${errCuerpo ? ` ${id}-cuerpo-e` : ''}`}
                  onChange={(e) => { setCuerpo(e.target.value); setErrApi((x) => ({ ...x, cuerpo: undefined })); }}
                  className={`${flitInp} resize-y leading-relaxed`} />
                <AyudaConContador id={`${id}-cuerpo-a`} texto="Texto sin formato. Los saltos de línea se respetan." n={cuerpo.length} max={CUERPO_INFORME_MAX} />
                {errCuerpo && <p id={`${id}-cuerpo-e`} role="alert" className="m-0 text-xs font-medium text-[color:var(--flit-danger-ink)]">{errCuerpo}</p>}
              </div>

              <div className="flex min-w-0 flex-col gap-1.5">
                <p className="m-0 text-[0.8125rem] font-semibold" id={`${id}-adj`}>Adjunto</p>
                <div className="flex items-center gap-3 rounded-[9px] border border-[color:var(--color-border)] px-3 py-2.5" aria-labelledby={`${id}-adj`} role="group">
                  <Icono nombre="documento" size={22} className="shrink-0 text-[color:var(--kit-azul)]" />
                  <span className="min-w-0 text-sm">
                    <span className="block break-all font-medium">Informe-{inf.periodo.desde}_{inf.periodo.hasta}.pdf</span>
                    <span className="block text-xs text-[color:var(--color-text-secondary)]">Versión {inf.version} · la misma de la previa</span>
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
          {ok && !bloqueado && (
            <GradientButton type="submit" ocupado={ocupado}>
              <Icono nombre="correo" size={18} /> {ocupado ? 'Enviando…' : 'Enviar al cliente'}
            </GradientButton>
          )}
          <button type="button" className={claseBoton('ghost')} disabled={ocupado} onClick={cerrar}>Cancelar</button>
          {ok && !bloqueado && total > 0 && (
            <span className="basis-full text-xs text-[color:var(--color-text-secondary)] sm:ml-auto sm:basis-auto" aria-live="polite">
              {nDestinatarios(total)}
            </span>
          )}
        </div>
      </form>
    </FlitModal>
  );
}
