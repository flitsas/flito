// Épica #14712, bloque 4 — modales de la bandeja. Bug #15151: tipos presentes, Para/CC editables y empaquetado manual.
// Bug #15200: sugerir correos OT; OT sin correo no bloquea.
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type {
  ConfigCompaniaEnvioSoportesRespuesta, EmpaquetadoEnvioSoportes, FilaBandejaEnvioSoportes, TipoSoporteEnvio,
} from '@operaciones/shared-types';
import FlitModal from '../../components/flit/FlitModal';
import GradientButton, { claseBoton } from '../../components/flit/GradientButton';
import InlineAlert from '../../components/flit/InlineAlert';
import { toastError, toastOk } from '../../components/flit/ToastFlito';
import { api, ApiError, envioSoportesApi } from '../../lib/api';
import FormularioOpcionesEnvio, {
  correosPrecargaDesdeConfig, validarOpcionesManual, type CorreosOrganismoMap,
} from '../../components/flito/envios/FormularioOpcionesEnvio';
import {
  copyErrorEnvios, destinatariosBodyEnvio, motivoLargo, programacionesAbiertas, tiposPresentes, tiposPresentesEnFilas,
} from '../../components/flito/envios/enviosUi';
import { nombreFila } from './TablaBandeja';

const secundario = 'text-[color:var(--color-text-secondary)]';
const caja = 'rounded-[9px] border border-[color:var(--color-border)] px-3 py-2 text-sm';

type Configs = Map<number, ConfigCompaniaEnvioSoportesRespuesta | 'error'>;

type OpcionesCompania = {
  tipos: TipoSoporteEnvio[];
  paraTexto: string;
  ccTexto: string;
  notaComprador: boolean;
  notaOrganismo: boolean;
};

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

/** Catálogo OT para sugerir correos en el modal (falla abierto: mapa vacío). */
function useCorreosOrganismos(activo: boolean): CorreosOrganismoMap | null {
  const [mapa, setMapa] = useState<CorreosOrganismoMap | null>(null);
  useEffect(() => {
    if (!activo) return;
    let vivo = true;
    api.get<Array<{ codigo: string; correoEnvioSoportes?: string | null }>>('/transito/organismos-config')
      .then((lista) => {
        if (!vivo) return;
        const m: CorreosOrganismoMap = new Map();
        for (const o of Array.isArray(lista) ? lista : []) m.set(o.codigo, o.correoEnvioSoportes ?? null);
        setMapa(m);
      })
      .catch(() => { if (vivo) setMapa(new Map()); });
    return () => { vivo = false; };
  }, [activo]);
  return mapa;
}

function opcionesInicialesPorCompania(
  grupos: Map<number, FilaBandejaEnvioSoportes[]>,
  configs: Configs | null,
  correosOrg: CorreosOrganismoMap | null,
): Map<number, OpcionesCompania> {
  const m = new Map<number, OpcionesCompania>();
  for (const [id, filas] of grupos) {
    const tipos = tiposPresentesEnFilas(filas);
    const cfg = configs?.get(id);
    const tieneProg = cfg && cfg !== 'error' && programacionesAbiertas(cfg).length > 0;
    const precarga = tieneProg
      ? correosPrecargaDesdeConfig(cfg, correosOrg)
      : { para: '', cc: '', notaComprador: false, notaOrganismo: false };
    m.set(id, {
      tipos,
      paraTexto: precarga.para,
      ccTexto: precarga.cc,
      notaComprador: precarga.notaComprador,
      notaOrganismo: precarga.notaOrganismo,
    });
  }
  return m;
}

export function ModalEnviar({ marcadas, puedeVerConfig, onClose, onHecho }: {
  marcadas: FilaBandejaEnvioSoportes[];
  puedeVerConfig: boolean;
  onClose: () => void;
  onHecho: () => void;
}) {
  const grupos = useMemo(() => {
    const g = new Map<number, FilaBandejaEnvioSoportes[]>();
    marcadas.forEach((f) => g.set(f.companiaId, [...(g.get(f.companiaId) ?? []), f]));
    return g;
  }, [marcadas]);
  const configs = useConfigs([...grupos.keys()], puedeVerConfig);
  const correosOrg = useCorreosOrganismos(puedeVerConfig);
  const [porCompania, setPorCompania] = useState<Map<number, OpcionesCompania>>(() => opcionesInicialesPorCompania(grupos, null, null));
  const [empaquetado, setEmpaquetado] = useState<EmpaquetadoEnvioSoportes>('un_correo_por_tramite');
  const [enviando, setEnviando] = useState(false);
  const [errorVal, setErrorVal] = useState<string | null>(null);
  const yaEnviados = marcadas.filter((f) => f.ultimoEnvio?.resultado === 'enviado' && f.ultimoEnvio.modo === 'real').length;
  const k = marcadas.length;
  const algunaPrueba = marcadas.some((f) => f.estadoConfig === 'en_prueba');
  const multiCompania = grupos.size > 1;
  const muestraEmpaquetado = k > 1 && !multiCompania;

  useEffect(() => {
    if (!configs) return;
    setPorCompania(opcionesInicialesPorCompania(grupos, configs, correosOrg));
    const primero = [...grupos.keys()][0];
    const cfg0 = primero !== undefined ? configs.get(primero) : null;
    const prog0 = cfg0 && cfg0 !== 'error' ? programacionesAbiertas(cfg0)[0] : null;
    if (prog0) setEmpaquetado(prog0.empaquetadoManualDefecto);
  }, [configs, grupos, correosOrg]);

  // Con varias compañías o un solo trámite no hay agrupado, diga lo que diga la preselección.
  const empaquetadoEfectivo: EmpaquetadoEnvioSoportes = muestraEmpaquetado ? empaquetado : 'un_correo_por_tramite';
  // Agrupado: cuántos correos salen depende de los destinatarios de cada trámite, que el cliente no conoce.
  const resumen = algunaPrueba && !multiCompania
    ? 'Todo sale solo al usuario de prueba, con los soportes que elijas.'
    : empaquetadoEfectivo === 'un_correo_varios_tramites'
      ? 'Se agrupan por destinatario: cada comprador recibe solo sus trámites; la compañía y los demás correos, el consolidado.'
      : `${k === 1 ? 'Sale 1 correo' : `Salen ${k} correos`}, uno por trámite, con los soportes que elijas.`;

  const patchCompania = (id: number, parcial: Partial<OpcionesCompania>) => {
    setPorCompania((prev) => {
      const next = new Map(prev);
      const cur = next.get(id);
      if (cur) next.set(id, { ...cur, ...parcial });
      return next;
    });
  };

  const enviar = async () => {
    setErrorVal(null);
    for (const [id, filas] of grupos) {
      const op = porCompania.get(id);
      if (!op) continue;
      const prueba = filas[0].estadoConfig === 'en_prueba';
      const cfg = configs?.get(id);
      const tieneProg = !!(cfg && cfg !== 'error' && programacionesAbiertas(cfg).length > 0);
      const err = validarOpcionesManual({
        tiposSeleccionados: op.tipos,
        paraTexto: op.paraTexto,
        ccTexto: op.ccTexto,
        // Sin programación abierta hay que escribir Para; OT sin correo no bloquea (el usuario escribe).
        exigeDestinatarios: !prueba && puedeVerConfig && !tieneProg,
      });
      if (err) { setErrorVal(`${filas[0].companiaNombre}: ${err}`); return; }
    }
    setEnviando(true);
    let encolados = 0;
    let omitidos = 0;
    const fallos: string[] = [];
    for (const [companiaId, filas] of grupos) {
      const op = porCompania.get(companiaId)!;
      const ids = filas.map((f) => f.tramiteId);
      const prueba = filas[0].estadoConfig === 'en_prueba';
      const dest = prueba ? {} : destinatariosBodyEnvio(op.paraTexto, op.ccTexto);
      const base = {
        companiaId,
        tiposSoporte: op.tipos,
        ...dest,
        empaquetado: empaquetadoEfectivo,
      };
      for (let i = 0; i < ids.length; i += 100) {
        try {
          const r = await envioSoportesApi.enviar({ ...base, tramiteIds: ids.slice(i, i + 100) });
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
        <p className="m-0 text-base" aria-live="polite">{resumen}</p>
        <ul className="m-0 list-none space-y-3 p-0" aria-label="Opciones por compañía">
          {[...grupos.entries()].map(([id, filas]) => {
            const cfg = configs?.get(id);
            const prueba = filas[0].estadoConfig === 'en_prueba';
            const op = porCompania.get(id);
            const usuario = cfg && cfg !== 'error' ? programacionesAbiertas(cfg)[0]?.usuarioPrueba ?? null : null;
            const tiposDisp = tiposPresentesEnFilas(filas);
            if (!op) return null;
            return (
              <li key={id} className={caja}>
                <p className="m-0 font-semibold">
                  {filas[0].companiaNombre} · {filas.length === 1 ? '1 trámite' : `${filas.length} trámites`}{prueba && ' · En prueba'}
                </p>
                {prueba && (
                  <p className={`m-0 mt-1 ${secundario}`}>
                    Solo a {usuario ? <>{usuario.nombre} (<span className="break-all">{usuario.correo}</span>)</> : 'su usuario de prueba'}, con «[PRUEBA]» en el asunto.
                  </p>
                )}
                {!puedeVerConfig && !prueba && (
                  <p className={`m-0 mt-1 ${secundario}`}>Para y CC salen de la configuración vigente de la compañía.</p>
                )}
                {puedeVerConfig && cfg === 'error' && !prueba && (
                  <p className={`m-0 mt-1 ${secundario}`}>No se pudo cargar la configuración: revisa Para y CC antes de enviar.</p>
                )}
                {puedeVerConfig && !cfg && !prueba && (
                  <p className={`m-0 mt-1 ${secundario}`} role="status">Cargando destinatarios…</p>
                )}
                {tiposDisp.length > 0 && (
                  <div className="mt-3">
                    <FormularioOpcionesEnvio
                      tiposDisponibles={tiposDisp}
                      tiposSeleccionados={op.tipos}
                      onTipos={(tipos) => patchCompania(id, { tipos })}
                      paraTexto={op.paraTexto}
                      onPara={(paraTexto) => patchCompania(id, { paraTexto })}
                      ccTexto={op.ccTexto}
                      onCc={(ccTexto) => patchCompania(id, { ccTexto })}
                      muestraEmpaquetado={false}
                      empaquetado={empaquetado}
                      onEmpaquetado={setEmpaquetado}
                      notaComprador={op.notaComprador}
                      notaOrganismo={op.notaOrganismo}
                      ocultarDestinatarios={prueba || !puedeVerConfig}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {muestraEmpaquetado && (
          <fieldset className="m-0 space-y-2 border-0 p-0">
            <legend className={`text-sm font-semibold ${secundario}`}>Empaquetado del correo</legend>
            <div className="space-y-2" role="radiogroup" aria-label="Empaquetado del correo">
              <label className="flex cursor-pointer items-start gap-2 text-sm">
                <input type="radio" name="empaquetado-envio" checked={empaquetado === 'un_correo_por_tramite'} onChange={() => setEmpaquetado('un_correo_por_tramite')} className="mt-1" />
                <span>Un correo por trámite (cada uno con sus soportes)</span>
              </label>
              <label className="flex cursor-pointer items-start gap-2 text-sm">
                <input type="radio" name="empaquetado-envio" checked={empaquetado === 'un_correo_varios_tramites'} onChange={() => setEmpaquetado('un_correo_varios_tramites')} className="mt-1" />
                <span>Varios trámites agrupados por destinatario</span>
              </label>
            </div>
          </fieldset>
        )}
        {yaEnviados > 0 && (
          <p className={`m-0 text-sm ${secundario}`}>
            {yaEnviados === 1 ? '1 de ellos ya se había enviado: se envía otra vez.' : `${yaEnviados} de ellos ya se habían enviado: se envían otra vez.`}
          </p>
        )}
        {algunaPrueba && (
          <p className={`m-0 text-sm ${secundario}`}>Las compañías en prueba ignoran Para y CC del formulario.</p>
        )}
        {errorVal && <InlineAlert tono="danger"><p className="m-0">{errorVal}</p></InlineAlert>}
        <div className="flex flex-wrap justify-end gap-2">
          <GradientButton variant="secondary" onClick={onClose} disabled={enviando}>Cancelar</GradientButton>
          <GradientButton onClick={enviar} disabled={enviando || (puedeVerConfig && !configs && !algunaPrueba)}>
            {enviando ? 'Enviando…' : `Enviar (${k})`}
          </GradientButton>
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
  const [errorVal, setErrorVal] = useState<string | null>(null);
  const tiposDisp = tiposPresentes(fila.soportes);
  const [tiposSel, setTiposSel] = useState<TipoSoporteEnvio[]>(tiposDisp);
  useEffect(() => { setTiposSel(tiposPresentes(fila.soportes)); }, [fila]);
  const usuario = cfg && cfg !== 'error' ? programacionesAbiertas(cfg)[0]?.usuarioPrueba ?? null : null;
  const sinUsuario = !!cfg && cfg !== 'error' && !usuario;
  const nombre = nombreFila(fila);

  const probar = async () => {
    const err = validarOpcionesManual({ tiposSeleccionados: tiposSel, paraTexto: '', ccTexto: '', exigeDestinatarios: false });
    if (err) { setErrorVal(err); return; }
    setEnviando(true);
    setError(null);
    setErrorVal(null);
    try {
      await envioSoportesApi.probar({ companiaId: fila.companiaId, tramiteId: fila.tramiteId, tiposSoporte: tiposSel });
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
              Se arma el correo de <strong className="tabular-nums">{nombre}</strong>{fila.placa ? ` (${fila.placa})` : ''}{' '}
              con los soportes que elijas, pero sale solo a {usuario ? <>{usuario.nombre} (<span className="break-all">{usuario.correo}</span>)</> : 'el usuario de prueba'}
              {' '}de {fila.companiaNombre}, con «[PRUEBA]» en el asunto.
            </p>
            <FormularioOpcionesEnvio
              tiposDisponibles={tiposDisp}
              tiposSeleccionados={tiposSel}
              onTipos={setTiposSel}
              paraTexto=""
              onPara={() => {}}
              ccTexto=""
              onCc={() => {}}
              muestraEmpaquetado={false}
              empaquetado="un_correo_por_tramite"
              onEmpaquetado={() => {}}
              ocultarDestinatarios
            />
            <p className={`m-0 text-sm ${secundario}`}>No le llega a nadie más y no cuenta como enviado.</p>
          </>
        )}
        {(error || errorVal) && <InlineAlert tono="danger"><p className="m-0">{error ?? errorVal}</p></InlineAlert>}
        <div className="flex flex-wrap justify-end gap-2">
          <GradientButton variant="secondary" onClick={onClose} disabled={enviando}>Cancelar</GradientButton>
          {sinUsuario ? (
            <Link to={`/flito/envios/config/${fila.companiaId}`} className={claseBoton('secondary')}>Ir a la configuración</Link>
          ) : (
            <GradientButton onClick={probar} disabled={enviando || tiposDisp.length === 0 || (puedeVerConfig && !cfg)}>
              {enviando ? 'Enviando…' : 'Enviar prueba'}
            </GradientButton>
          )}
        </div>
      </div>
    </FlitModal>
  );
}