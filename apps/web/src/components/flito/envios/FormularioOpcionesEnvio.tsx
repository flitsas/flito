// Bug #15151 — tipos presentes, destinatarios editables y empaquetado en modales de envío manual.
import { useId } from 'react';
import type { ConfigCompaniaEnvioSoportesRespuesta, EmpaquetadoEnvioSoportes, TipoSoporteEnvio } from '@operaciones/shared-types';
import { flitInp } from '../../flit/flitPageKit';
import { correoValido, etiquetaTipo, partirCorreos } from './enviosUi';

const secundario = 'text-[color:var(--color-text-secondary)]';

export function correosPrecargaDesdeConfig(cfg: ConfigCompaniaEnvioSoportesRespuesta): { para: string; cc: string; notaComprador: boolean } {
  const v = cfg.vigente!;
  const rol = (tipo: 'para' | 'cc') => {
    const origenes = tipo === 'para' ? v.paraOrigenes : v.ccOrigenes;
    const xs: string[] = [];
    if (origenes.includes('compania')) xs.push(...cfg.correosCompania);
    if (origenes.includes('libre')) xs.push(...(tipo === 'para' ? v.paraLibres : v.ccLibres));
    return [...new Set(xs.map((x) => x.toLowerCase()))].join(', ');
  };
  const notaComprador = v.paraOrigenes.includes('comprador') || v.ccOrigenes.includes('comprador');
  return { para: rol('para'), cc: rol('cc'), notaComprador };
}

export function validarOpcionesManual(input: {
  tiposSeleccionados: TipoSoporteEnvio[];
  paraTexto: string;
  ccTexto: string;
  exigeDestinatarios: boolean;
}): string | null {
  if (input.tiposSeleccionados.length === 0) return 'Elige al menos un tipo de soporte para adjuntar.';
  const para = partirCorreos(input.paraTexto);
  const cc = partirCorreos(input.ccTexto);
  const malo = [...para, ...cc].find((c) => !correoValido(c));
  if (malo) return `«${malo}» no es un correo válido.`;
  if (input.exigeDestinatarios && para.length === 0) return 'Escribe al menos un correo en Para.';
  return null;
}

export default function FormularioOpcionesEnvio({
  tiposDisponibles, tiposSeleccionados, onTipos,
  paraTexto, onPara, ccTexto, onCc,
  muestraEmpaquetado, empaquetado, onEmpaquetado,
  notaComprador, ocultarDestinatarios,
}: {
  tiposDisponibles: TipoSoporteEnvio[];
  tiposSeleccionados: TipoSoporteEnvio[];
  onTipos: (xs: TipoSoporteEnvio[]) => void;
  paraTexto: string;
  onPara: (t: string) => void;
  ccTexto: string;
  onCc: (t: string) => void;
  muestraEmpaquetado: boolean;
  empaquetado: EmpaquetadoEnvioSoportes;
  onEmpaquetado: (m: EmpaquetadoEnvioSoportes) => void;
  notaComprador?: boolean;
  ocultarDestinatarios?: boolean;
}) {
  const idTipos = useId();
  const idPara = useId();
  const idCc = useId();
  const idEmp = useId();
  const alternar = (t: TipoSoporteEnvio) => {
    onTipos(tiposSeleccionados.includes(t) ? tiposSeleccionados.filter((x) => x !== t) : [...tiposSeleccionados, t]);
  };

  return (
    <div className="space-y-3">
      <fieldset className="m-0 space-y-2 border-0 p-0">
        <legend className={`text-sm font-semibold ${secundario}`} id={idTipos}>Soportes a adjuntar</legend>
        <div className="flex flex-wrap gap-3" role="group" aria-labelledby={idTipos}>
          {tiposDisponibles.map((t) => (
            <label key={t} className="inline-flex min-h-9 cursor-pointer items-center gap-2 text-sm">
              <input type="checkbox" checked={tiposSeleccionados.includes(t)} onChange={() => alternar(t)} />
              {etiquetaTipo(t)}
            </label>
          ))}
        </div>
      </fieldset>
      {!ocultarDestinatarios && (
        <>
          <div>
            <label htmlFor={idPara} className="mb-1 block text-sm font-semibold">Para</label>
            <input id={idPara} className={flitInp} value={paraTexto} onChange={(e) => onPara(e.target.value)} autoComplete="off"
              placeholder="correo@ejemplo.com, otro@ejemplo.com" />
          </div>
          <div>
            <label htmlFor={idCc} className="mb-1 block text-sm font-semibold">CC <span className="font-normal">(opcional)</span></label>
            <input id={idCc} className={flitInp} value={ccTexto} onChange={(e) => onCc(e.target.value)} autoComplete="off"
              placeholder="copia@ejemplo.com" />
          </div>
          {notaComprador && (
            <p className={`m-0 text-xs ${secundario}`}>Si la configuración incluye el correo del trámite, el servidor lo suma al enviar.</p>
          )}
        </>
      )}
      {muestraEmpaquetado && (
        <fieldset className="m-0 space-y-2 border-0 p-0">
          <legend className={`text-sm font-semibold ${secundario}`} id={idEmp}>Empaquetado del correo</legend>
          <div className="space-y-2" role="radiogroup" aria-labelledby={idEmp}>
            <label className="flex cursor-pointer items-start gap-2 text-sm">
              <input type="radio" name={`${idEmp}-modo`} checked={empaquetado === 'un_correo_por_tramite'} onChange={() => onEmpaquetado('un_correo_por_tramite')} className="mt-1" />
              <span>Un correo por trámite (cada uno con sus soportes)</span>
            </label>
            <label className="flex cursor-pointer items-start gap-2 text-sm">
              <input type="radio" name={`${idEmp}-modo`} checked={empaquetado === 'un_correo_varios_tramites'} onChange={() => onEmpaquetado('un_correo_varios_tramites')} className="mt-1" />
              <span>Un correo con varios trámites (misma compañía)</span>
            </label>
          </div>
        </fieldset>
      )}
    </div>
  );
}