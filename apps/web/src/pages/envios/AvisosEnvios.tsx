// Épica #14712 — franja de avisos del módulo (UX §2.5): avisos en página, no toast. Derivados del outbox (`GET /avisos`):
// sin remitente / servidor sin configurar, fallidos y omitidos sin reconocer, y compañías que usan sus correos sin
// tenerlos. Máximo 3, en ese orden. «Entendido» reconoce (optimista) todos los del grupo.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { AvisosEnvioSoportesRespuesta, SegmentoBandejaEnvioSoportes } from '@operaciones/shared-types';
import GradientButton, { claseBoton } from '../../components/flit/GradientButton';
import InlineAlert from '../../components/flit/InlineAlert';
import { toastError } from '../../components/flit/ToastFlito';
import { envioSoportesApi } from '../../lib/api';

/** Bug #15243: la programación pide el recibo de impuesto y la compañía autogestiona impuestos. Informa; no bloquea guardar. */
export function AvisoImpuestoAutogestionado({ vivo }: { vivo?: boolean }) {
  return (
    <InlineAlert tono="warn" vivo={vivo} titulo="Esta compañía autogestiona impuestos.">
      <p className="m-0">Los trámites sin recibo de impuesto en FLITO no se enviarán solos.</p>
    </InlineAlert>
  );
}

export default function AvisosEnvios({ avisos, nombreCompania, puedeReconocer, puedeVerConfig, onVer, onCambio }: {
  avisos: AvisosEnvioSoportesRespuesta | null;
  nombreCompania: (id: number) => string | null;
  puedeReconocer: boolean;
  puedeVerConfig: boolean;
  onVer: (s: SegmentoBandejaEnvioSoportes) => void;
  /** Tras reconocer (o fallar al reconocer): la página vuelve a pedir los avisos. */
  onCambio: () => void;
}) {
  const [ocultos, setOcultos] = useState<Set<string>>(new Set());
  if (!avisos) return null;

  const vivos = avisos.avisos.filter((a) => !ocultos.has(a.id));
  const fallidos = vivos.filter((a) => a.estado === 'error');
  const omitidos = vivos.filter((a) => a.estado === 'omitido');
  const sinServidor = avisos.globales.some((g) => g.codigo === 'smtp_sin_configurar');
  const sinRemitente = avisos.globales.some((g) => g.codigo === 'sin_remitente');
  const sinCorreos = avisos.globales.filter((g) => g.codigo === 'compania_sin_correos' && g.companiaId);

  const reconocer = async (ids: string[]) => {
    setOcultos((s) => new Set([...s, ...ids]));
    const r = await Promise.allSettled(ids.map((id) => envioSoportesApi.reconocerAviso(id)));
    if (r.some((x) => x.status === 'rejected')) {
      toastError('No se pudo marcar el aviso como visto. Intenta de nuevo.');
      setOcultos((s) => { const x = new Set(s); ids.forEach((id) => x.delete(id)); return x; });
    }
    onCambio();
  };

  const items: JSX.Element[] = [];
  if (sinServidor || sinRemitente) {
    items.push(
      <InlineAlert key="servidor" tono="danger" titulo="No está saliendo ningún correo.">
        <p className="m-0">
          {sinServidor
            ? 'Falta configurar el servidor de correo. Los envíos esperan en cola sin gastar intentos. Avísale a Tecnología.'
            : 'Falta el correo remitente. Los envíos esperan en cola sin gastar intentos. Pídele a un administrador que lo guarde en Configuración de envíos.'}
        </p>
      </InlineAlert>,
    );
  }
  const grupo = (clave: 'fallidos' | 'omitidos', ids: string[]) => {
    const n = ids.length;
    const fallo = clave === 'fallidos';
    const titulo = fallo
      ? (n === 1 ? '1 envío falló tras 5 intentos.' : `${n} envíos fallaron tras 5 intentos.`)
      : (n === 1 ? '1 envío se omitió.' : `${n} envíos se omitieron.`);
    return (
      <InlineAlert key={clave} tono={fallo ? 'danger' : 'warn'} titulo={titulo}>
        <p className="m-0">
          {fallo
            ? 'El servidor de correo no los aceptó. Revísalos y vuelve a enviarlos.'
            : 'No tenían a quién enviarse o sus soportes no cabían en un correo. Revisa la configuración o los soportes.'}
        </p>
        {/* `.kit-alerta` no envuelve la ranura `accion`: los botones van en el cuerpo con flex-wrap (maqueta). */}
        <div className="mt-2 flex flex-wrap gap-2">
          <GradientButton variant="secondary" size="sm" onClick={() => onVer('con_problema')}>
            {fallo ? 'Ver los fallidos' : 'Ver los omitidos'}
          </GradientButton>
          {puedeReconocer && <GradientButton variant="ghost" size="sm" onClick={() => void reconocer(ids)}>Entendido</GradientButton>}
        </div>
      </InlineAlert>
    );
  };
  if (fallidos.length) items.push(grupo('fallidos', fallidos.map((a) => a.id)));
  if (omitidos.length) items.push(grupo('omitidos', omitidos.map((a) => a.id)));
  for (const g of sinCorreos) {
    const nombre = nombreCompania(g.companiaId!) ?? 'Una compañía';
    items.push(
      <InlineAlert key={`sin-correos-${g.companiaId}`} tono="warn" titulo={`${nombre} no tiene correos de compañía, y su configuración los usa.`}>
        {puedeVerConfig && (
          <div className="mt-2 flex flex-wrap gap-2">
            <Link to={`/flito/envios/config/${g.companiaId}`} className={claseBoton('secondary', 'sm')}>Revisar la configuración</Link>
          </div>
        )}
      </InlineAlert>,
    );
  }
  return <>{items.slice(0, 3)}</>;
}
