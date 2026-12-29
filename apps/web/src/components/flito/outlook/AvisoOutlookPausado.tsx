// Épica #15147 (UX §3.3) — En la cola de Comprobantes: si la conexión PROPIA de Outlook está `pausada_auth`, un solo
// aviso compacto con «Reconectar» que lleva a la página de Outlook. Si no hay permiso, no hay conexión o la consulta
// falla, no pinta nada (la cola no depende de esto).
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FUNCION_OUTLOOK_VER } from '@operaciones/shared-types';
import { useAuth } from '../../../lib/auth';
import { hasPage } from '../../../lib/permissions';
import { outlookApi } from '../../../lib/outlookApi';
import { RUTA_OUTLOOK } from '../../../lib/outlook';
import { claseBoton } from '../../flit/GradientButton';
import AvisoOutlook from './AvisoOutlook';

export default function AvisoOutlookPausado() {
  const { user, hasFuncion, funciones } = useAuth();
  const habilitado = funciones !== null && hasPage(user, 'flito_comprobantes_outlook') && hasFuncion(FUNCION_OUTLOOK_VER);
  const [pausada, setPausada] = useState(false);
  useEffect(() => {
    if (!habilitado) return undefined;
    let vivo = true;
    outlookApi.conexion().then((r) => { if (vivo) setPausada(r.conexion?.estado === 'pausada_auth'); }).catch(() => { /* silencio: no es de esta vista */ });
    return () => { vivo = false; };
  }, [habilitado]);
  if (!habilitado || !pausada) return null;
  return (
    <AvisoOutlook tono="warn" titulo="Tu Outlook está pausado."
      accion={<Link to={RUTA_OUTLOOK} className={claseBoton('secondary', 'sm')}>Reconectar</Link>}>
      <p className="m-0">Mientras tanto no entran PDF nuevos por correo.</p>
    </AvisoOutlook>
  );
}
