// Épica #14712, bloque 4 — modales de la bandeja (UX §2.4): «Enviar soportes» (POST /enviar, uno por compañía porque
// el contrato pide `companiaId`) y «Probar envío» (POST /probar, siempre al usuario de prueba GUARDADO en la config).
// Para/CC salen de la configuración vigente (`GET /config/:id`, lectura de PII registrada) y solo si el usuario puede
// ver la configuración; sin ese permiso el modal dice de dónde salen sin pintar correos.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type {
  ConfigCompaniaEnvioSoportesRespuesta, FilaBandejaEnvioSoportes, OrigenDestinatarioEnvio,
} from '@operaciones/shared-types';
import FlitModal from '../../components/flit/FlitModal';
import GradientButton, { claseBoton } from '../../components/flit/GradientButton';
import InlineAlert from '../../components/flit/InlineAlert';
import { toastError, toastOk } from '../../components/flit/ToastFlito';
import { ApiError, envioSoportesApi } from '../../lib/api';
import { copyErrorEnvios, motivoLargo } from '../../components/flito/envios/enviosUi';
import { nombreFila } from './TablaBandeja';

const secundario = 'text-[color:var(--color-text-secondary)]';
const caja = 'rounded-[9px] border border-[color:var(--color-border)] px-3 py-2 text-sm';

type Configs = Map<number, ConfigCompaniaEnvioSoportesRespuesta | 'error'>;

function useConfigs(ids: number[], puede: boolean): Configs | null {
  const clave = ids.join(',');
  const [configs, setConfigs] = useState<Configs | null>(null);
  useEffect(() => {
    if (!puede) return;
    let vivo = true;
    Promise.all(ids.map((id) => envioSoportesApi.config(id).then((r) => [id, r] as const, () => [id, 'error' as const] as const)))
      .then((xs) => { if (vivo) setConfigs(new Map<number, ConfigCompaniaEnvioSoportesRespuesta | 'error'>(xs)); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave, puede]);
  return configs;
}

function destinos(cfg: ConfigCompaniaEnvioSoportesRespuesta, tipo: 'para' | 'cc'): string {
  const v = cfg.vigente!;
  const origenes: OrigenDestinatarioEnvio[] = tipo === 'para' ? v.paraOrigenes : v.ccOrigenes;
  const partes: string[] = [];
  if (origenes.includes('comprador')) partes.push('correo del trámite');
  if (origenes.includes('compania')) partes.push(...cfg.correosCompania);
  if (origenes.includes('libre')) partes.push(...(tipo === 'para' ? v.paraLibres : v.ccLibres));
  return partes.join(', ');
}

export function ModalEnviar({ marcadas, puedeVerConfig, onClose, onHecho }: {
  marcadas: FilaBandejaEnvioSoportes[];
  puedeVerConfig: boolean;
  onClose: () => void;
  /** Tras encolar (total o parcial): la página limpia la selección y refresca. */
  onHecho: () => void;
}) {
  const grupos = new Map<number, FilaBandejaEnvioSoportes[]>();
  marcadas.forEach((f) => grupos.set(f.companiaId, [...(grupos.get(f.companiaId) ?? []), f]));
  const configs = useConfigs([...grupos.keys()], puedeVerConfig);
  const [enviando, setEnviando] = useState(false);
  const yaEnviados = marcadas.filter((f) => f.ultimoEnvio?.resultado === 'enviado' && f.ultimoEnvio.modo === 'real').length;
  const k = marcadas.length;

  const enviar = async () => {
    setEnviando(true);
    let encolados = 0;
    let omitidos = 0;
    const fallos: string[] = [];
    for (const [companiaId, filas] of grupos) {
      const ids = filas.map((f) => f.tramiteId);
      for (let i = 0; i < ids.length; i += 100) {
        try {
          const r = await envioSoportesApi.enviar(companiaId, ids.slice(i, i + 100));
          encolados += r.encolados;
          omitidos += r.omitidos.length;
        } catch (e) {
          omitidos += Math.min(100, ids.length - i);
          fallos.push(`${filas[0].companiaNombre}: ${copyErrorEnvios(e, 'no se pudo enviar.')}`);
        }
      }
    }
    const enCola = encolados === 1 ? '1 envío en cola' : `${encolados} envíos en cola`;
    if (omitidos === 0) toastOk(`${enCola}. Salen en los próximos minutos.`);
    else {
      const no = omitidos === 1 ? '1 no se envió' : `${omitidos} no se enviaron`;
      toastError(`${enCola}. ${no}${fallos.length ? ` — ${fallos.join(' ')}` : ': ya estaban en cola o les faltaba un soporte.'}`);
    }
    onHecho();
  };

  return (
    <FlitModal title="Enviar soportes" icono="correo" onClose={onClose} cierreBloqueado={enviando}>
      <div className="space-y-4">
        <p className="m-0 text-base">
          Salen <strong className="tabular-nums">{k === 1 ? '1 correo' : `${k} correos`}</strong>, uno por trámite, con sus soportes adjuntos.
        </p>
        <ul className="m-0 list-none space-y-2 p-0" aria-label="Destinatarios por compañía">
          {[...grupos.entries()].map(([id, filas]) => {
            const cfg = configs?.get(id);
            const prueba = filas[0].estadoConfig === 'en_prueba';
            const usuario = cfg && cfg !== 'error' ? cfg.vigente?.usuarioPrueba ?? null : null;
            return (
              <li key={id} className={caja}>
                <p className="m-0 font-semibold">
                  {filas[0].companiaNombre} · {filas.length === 1 ? '1 trámite' : `${filas.length} trámites`}{prueba && ' · En prueba'}
                </p>
                {prueba ? (
                  <p className={`m-0 mt-1 ${secundario}`}>
                    Solo a {usuario ? <>{usuario.nombre} (<span className="break-all">{usuario.correo}</span>)</> : 'su usuario de prueba'}, con «[PRUEBA]» en el asunto.
                  </p>
                ) : !puedeVerConfig || cfg === 'error' || (cfg && !cfg.vigente) ? (
                  <p className={`m-0 mt-1 ${secundario}`}>Para y CC salen de la configuración vigente de la compañía.</p>
                ) : !cfg ? (
                  <p className={`m-0 mt-1 ${secundario}`} role="status">Cargando destinatarios…</p>
                ) : (
                  <>
                    <p className={`m-0 mt-1 break-all ${secundario}`}>Para: {destinos(cfg, 'para') || 'nadie'}</p>
                    {destinos(cfg, 'cc') && <p className={`m-0 break-all ${secundario}`}>CC: {destinos(cfg, 'cc')}</p>}
                  </>
                )}
              </li>
            );
          })}
        </ul>
        {yaEnviados > 0 && (
          <p className={`m-0 text-sm ${secundario}`}>
            {yaEnviados === 1 ? '1 de ellos ya se había enviado: se envía otra vez.' : `${yaEnviados} de ellos ya se habían enviado: se envían otra vez.`}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <GradientButton variant="secondary" onClick={onClose} disabled={enviando}>Cancelar</GradientButton>
          <GradientButton onClick={enviar} disabled={enviando}>{enviando ? 'Enviando…' : `Enviar (${k})`}</GradientButton>
        </div>
      </div>
    </FlitModal>
  );
}

export function ModalProbar({ fila, puedeVerConfig, onClose }: {
  fila: FilaBandejaEnvioSoportes; puedeVerConfig: boolean; onClose: () => void;
}) {
  const configs = useConfigs([fila.companiaId], puedeVerConfig);
  const cfg = configs?.get(fila.companiaId);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const usuario = cfg && cfg !== 'error' ? cfg.vigente?.usuarioPrueba ?? null : null;
  const sinUsuario = !!cfg && cfg !== 'error' && !usuario;
  const nombre = nombreFila(fila);

  const probar = async () => {
    setEnviando(true);
    setError(null);
    try {
      await envioSoportesApi.probar(fila.companiaId, fila.tramiteId);
      toastOk(`Correo de prueba enviado${usuario ? ` a ${usuario.nombre}` : ' al usuario de prueba'}.`);
      onClose();
    } catch (e) {
      const codigo = e instanceof ApiError && e.status === 502 ? (e.rawDetails as { codigo?: string } | null)?.codigo ?? null : null;
      setError(codigo ? `${motivoLargo(codigo)} Intenta de nuevo en unos minutos.` : copyErrorEnvios(e, 'No se pudo enviar la prueba.'));
      setEnviando(false);
    }
  };

  return (
    <FlitModal title="Probar envío" icono="correo" onClose={onClose} cierreBloqueado={enviando}>
      <div className="space-y-4">
        {sinUsuario ? (
          <p className="m-0 text-base">{fila.companiaNombre} no tiene usuario de prueba. Elígelo en la configuración de envíos.</p>
        ) : (
          <>
            <p className="m-0 text-base">
              Se arma el correo real de <strong className="tabular-nums">{nombre}</strong>{fila.placa ? ` (${fila.placa})` : ''} con sus soportes,
              pero sale solo a {usuario ? <>{usuario.nombre} (<span className="break-all">{usuario.correo}</span>)</> : 'el usuario de prueba'}
              {' '}de {fila.companiaNombre}, con «[PRUEBA]» en el asunto.
            </p>
            <p className={`m-0 text-sm ${secundario}`}>No le llega a nadie más y no cuenta como enviado.</p>
          </>
        )}
        {error && <InlineAlert tono="danger"><p className="m-0">{error}</p></InlineAlert>}
        <div className="flex flex-wrap justify-end gap-2">
          <GradientButton variant="secondary" onClick={onClose} disabled={enviando}>Cancelar</GradientButton>
          {sinUsuario ? (
            <Link to={`/flito/envios/config/${fila.companiaId}`} className={claseBoton('secondary')}>Ir a la configuración</Link>
          ) : (
            <GradientButton onClick={probar} disabled={enviando || (puedeVerConfig && !cfg)}>
              {enviando ? 'Enviando…' : 'Enviar prueba'}
            </GradientButton>
          )}
        </div>
      </div>
    </FlitModal>
  );
}
