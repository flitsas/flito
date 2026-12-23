// Épica #14712, bloque 5 — sección «Envíos» del detalle del trámite (UX §4, SLIM). Calca `SeccionHistorial`: su propio
// endpoint (`GET /flito/envio-soportes/tramites/:id/envios`, lectura de PII registrada), sus cuatro estados y su fallo
// no tumba el resto de la modal. «Reenviar» va a los destinatarios ACTUALES de la configuración (en prueba: solo al
// usuario de prueba, marcado). Los correos solo se pintan aquí y en la confirmación; nunca en la consola ni en la URL.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { EnviosTramiteEnvioSoportesRespuesta, OrigenDestinatarioEnvio, TipoSoporteEnvio } from '@operaciones/shared-types';
import StatusChip from '../../../flit/StatusChip';
import InlineAlert from '../../../flit/InlineAlert';
import { claseBoton } from '../../../flit/GradientButton';
import { FlitEmpty, FlitTable, FlitTh, FlitTr } from '../../../flit/flitPageKit';
import { envioSoportesApi } from '../../../../lib/api';
import {
  ESTADO_CONFIG, ORIGEN_ENVIO, chipResultado, copyErrorEnvios, etiquetaTipo, fechaCorta, listaY, motivoLargo, tiposPresentes,
} from '../../envios/enviosUi';
import ModalReenviar from '../../envios/ModalReenviar';
import { Cargando, ErrorSeccion, Seccion } from './SeccionesDetalle';

const tenue = 'text-[color:var(--color-text-tertiary)]';
const secundario = 'text-[color:var(--color-text-secondary)]';

const ORIGEN_TEXTO: Record<OrigenDestinatarioEnvio, string> = {
  comprador: 'correo del trámite',
  compania: 'correos de la compañía',
  organismo: 'organismos de tránsito',
  libre: 'otros correos',
};
const origenes = (xs: OrigenDestinatarioEnvio[]) => xs.map((o) => ORIGEN_TEXTO[o]).join(', ');

export default function SeccionEnvios({ id, tramiteId, idFlit, puedeVer, puedeReenviar, puedeVerConfig, onDialogo }: {
  id: string;
  tramiteId: string;
  idFlit: string | null;
  puedeVer: boolean;
  puedeReenviar: boolean;
  puedeVerConfig: boolean;
  /** Se abre/cierra la confirmación: la modal horizontal le cede la trampa de foco. */
  onDialogo?: (abierto: boolean) => void;
}) {
  const [datos, setDatos] = useState<EnviosTramiteEnvioSoportesRespuesta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [reenviar, setReenviar] = useState(false);

  useEffect(() => {
    if (!puedeVer) return;
    let vivo = true;
    setError(null);
    envioSoportesApi.enviosTramite(tramiteId)
      .then((r) => { if (vivo) setDatos(r); })
      .catch((e) => { if (vivo) { setDatos(null); setError(copyErrorEnvios(e, 'No se pudo cargar el registro de envíos.')); } });
    return () => { vivo = false; };
  }, [tramiteId, puedeVer, nonce]);

  const abrir = (x: boolean) => { setReenviar(x); onDialogo?.(x); };
  const cfg = datos?.config ?? null;
  const pausada = cfg?.estado === 'pausada';
  const tienePresentes = tiposPresentes(datos?.soportes ?? []).length > 0;
  const conBoton = puedeReenviar && !!cfg && !pausada && tienePresentes && !datos?.enCola;
  const faltan = (datos?.soportes ?? []).filter((s) => s.estado !== 'tiene').map((s) => etiquetaTipo(s.tipo));

  let contenido;
  if (!puedeVer) contenido = <FlitEmpty>Tu usuario no tiene acceso al registro de envíos.</FlitEmpty>;
  else if (error) contenido = <ErrorSeccion texto={error} rotulo="Reintentar los envíos" onReintentar={() => setNonce((n) => n + 1)} />;
  else if (!datos) contenido = <Cargando que="los envíos" />;
  else if (!cfg) {
    contenido = (
      <FlitEmpty>
        <p className="m-0">La compañía de este trámite no tiene envío de soportes configurado.</p>
        {puedeVerConfig && datos.compania && (
          <Link to={`/flito/envios/config/${datos.compania.id}`}
            className="flit-focus mt-2 inline-block rounded font-semibold text-[color:var(--color-action)] transition-colors hover:underline hover:underline-offset-2">
            Configurar envíos de {datos.compania.nombre}
          </Link>
        )}
      </FlitEmpty>
    );
  } else {
    const dest = datos.destinatariosActuales;
    contenido = (
      <div className="space-y-3">
        <p className="m-0 text-sm leading-7">
          {datos.compania?.nombre} · <StatusChip tone={ESTADO_CONFIG[cfg.estado].tone}>{ESTADO_CONFIG[cfg.estado].texto}</StatusChip>
          {' · '}{listaY(cfg.tiposSoporte.map(etiquetaTipo))} · Para: {origenes(cfg.paraOrigenes) || 'nadie'}
          {cfg.ccOrigenes.length > 0 && ` · CC: ${origenes(cfg.ccOrigenes)}`}
        </p>
        {dest && !pausada && (
          <div className="rounded-[9px] border border-[color:var(--color-border)] px-3 py-2 text-sm">
            <p className="m-0 font-semibold">
              Destinatarios actuales {dest.soloPrueba && <StatusChip tone="active">Solo usuario de prueba</StatusChip>}
            </p>
            {dest.soloPrueba ? (
              <p className={`m-0 mt-1 ${secundario}`}>
                En prueba, un reenvío sale solo a <span className="break-all">{dest.para.join(', ')}</span>, con «[PRUEBA]» en el asunto.
              </p>
            ) : (
              <>
                <p className={`m-0 mt-1 ${secundario}`}>Para: <span className="break-all">{dest.para.join(', ') || 'nadie'}</span></p>
                {dest.cc.length > 0 && <p className={`m-0 ${secundario}`}>CC: <span className="break-all">{dest.cc.join(', ')}</span></p>}
              </>
            )}
          </div>
        )}
        {pausada && (
          <InlineAlert tono="warn">
            <p className="m-0">La configuración de {datos.compania?.nombre ?? 'la compañía'} está pausada: no se puede reenviar.</p>
          </InlineAlert>
        )}
        {datos.envios.length === 0 ? (
          <FlitEmpty>
            {datos.enCola
              ? 'Este trámite tiene un envío en cola: sale en los próximos minutos y aparecerá aquí.'
              : datos.listo
              ? 'Este trámite todavía no tiene envíos. Sale en el próximo envío automático de su compañía.'
              : `Este trámite todavía no tiene envíos. Sale solo en el próximo envío automático cuando tenga todos sus soportes (hoy falta${faltan.length > 1 ? 'n' : ''}: ${listaY(faltan)}).`}
          </FlitEmpty>
        ) : (
          <FlitTable label={`Envíos del trámite ${idFlit ?? ''}`.trim()}>
            <thead>
              <FlitTr><FlitTh>Fecha</FlitTh><FlitTh>Resultado</FlitTh><FlitTh>Soportes</FlitTh><FlitTh>Origen</FlitTh><FlitTh>Destinatarios</FlitTh><FlitTh>Por</FlitTh></FlitTr>
            </thead>
            <tbody>
              {datos.envios.map((e) => {
                const chip = chipResultado(e.resultado, e.modo);
                // `rol` aquí es el tipo de destinatario (Para/CC), no el rol del usuario: se renombra al desestructurar.
                const para = e.destinatarios.filter(({ rol: tipo }) => tipo === 'para').map((d) => d.correo);
                const cc = e.destinatarios.filter(({ rol: tipo }) => tipo === 'cc').map((d) => d.correo);
                return (
                  <FlitTr key={e.id}>
                    <td className={`whitespace-nowrap px-3 py-2 text-xs ${tenue}`}>{fechaCorta(e.fecha)}</td>
                    <td className="px-3 py-2">
                      <StatusChip tone={chip.tone}>{chip.texto}</StatusChip>
                      {e.resultado !== 'enviado' && <div className={`mt-0.5 text-xs ${secundario}`}>{e.motivo ?? motivoLargo(e.codigo)}</div>}
                      {e.reemplazoSoportes && <div className={`mt-0.5 text-xs ${secundario}`}>Soporte reemplazado</div>}
                    </td>
                    <td className="px-3 py-2 text-xs">
                      {e.tiposSoporte.length ? listaY(e.tiposSoporte.map((t) => etiquetaTipo(t as TipoSoporteEnvio))) : '—'}
                    </td>
                    <td className="px-3 py-2 text-sm">{ORIGEN_ENVIO[e.origen]}</td>
                    <td className="px-3 py-2 text-xs">
                      {e.destinatariosPurgados ? (
                        <span className={secundario}>Los correos ya se borraron por la política de retención.</span>
                      ) : (
                        <>
                          <div className="break-all">Para: {para.join(', ') || '—'}</div>
                          {cc.length > 0 && <div className={`break-all ${secundario}`}>CC: {cc.join(', ')}</div>}
                        </>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-xs">{e.solicitadoPor?.nombre ?? 'FLITO'}</td>
                  </FlitTr>
                );
              })}
            </tbody>
          </FlitTable>
        )}
        {datos.hayMas && <p className={`m-0 text-xs ${secundario}`}>Se muestran los 100 envíos más recientes.</p>}
        {puedeReenviar && !pausada && !tienePresentes && <p className={`m-0 text-xs ${secundario}`}>Para reenviar, el trámite necesita al menos un soporte presente.</p>}
        {puedeReenviar && !pausada && datos.enCola && datos.envios.length > 0 && <p className={`m-0 text-xs ${secundario}`}>Ya hay un envío en cola para este trámite.</p>}
      </div>
    );
  }

  return (
    <Seccion id={id} titulo="Envíos"
      acciones={conBoton ? <button type="button" className={claseBoton('secondary', 'sm')} onClick={() => abrir(true)}>Reenviar</button> : undefined}>
      {contenido}
      {reenviar && datos && (
        <ModalReenviar tramiteId={tramiteId} idFlit={idFlit} placa={datos.placa} datos={datos} puedeVerDestinatarios
          onClose={() => abrir(false)} onHecho={() => { abrir(false); setNonce((n) => n + 1); }} />
      )}
    </Seccion>
  );
}
