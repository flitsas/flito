// Sub-vista de «Configuración» (Épica #15021, bloque 5; spec §6.3). «Volver a {etapa de origen}» (el origen viaja en el
// estado de navegación; si se entró directo, la primera etapa visible), el antetítulo «Configuración» y la pantalla de
// antes, sin cambios. Ninguna etapa queda marcada en la tira mientras se está aquí.
import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { LINEA_MOTIVOS } from '../motivosViaje';
import TabMotivosLlegada from '../TabMotivosLlegada';
import TabDocumentosRecogida, { LINEA_DOCUMENTOS_RECOGIDA } from '../TabDocumentosRecogida';
import ViajesMasivo from '../ViajesMasivo';
import SeccionDirecciones from '../direcciones/SeccionDirecciones';
import { COPY_DIRECCIONES } from '../direcciones/direccionesUi';
import { CabeceraSubvista } from '../etapas/piezasEtapas';
import type { CapacidadesLogistica } from '../etapas/etapasLogistica';
import ConfigParametros from './ConfigParametros';
import type { EntradaConfiguracion } from './entradasConfiguracion';

export default function SubvistaConfiguracion({ entrada, c, volver, onSinAcceso }: {
  entrada: EntradaConfiguracion;
  c: CapacidadesLogistica;
  volver: { texto: string; ruta: string } | null;
  /** Un 403 al leer la entrada (hoy, «Direcciones de entrega»): la consola la quita del menú y deja el aviso. */
  onSinAcceso: (id: string) => void;
}) {
  const location = useLocation();
  const tituloRef = useRef<HTMLHeadingElement>(null);
  const desdeMenu = !!(location.state as { origen?: string } | null)?.origen;
  // Elegida desde el menú, el foco pasa al título de la sub-vista: el lector anuncia adónde llegó.
  useEffect(() => { if (desdeMenu) tituloRef.current?.focus(); }, [entrada.id, desdeMenu]);

  const parametros = entrada.id === 'parametros';
  // «Direcciones de entrega» conserva la línea de su pestaña de antes (B4-UI, UX §8), más precisa que la del menú.
  const linea = parametros
    ? (c.puedeOperarRecogida
      ? 'Cuántos días hábiles esperan los documentos antes de la alerta, qué organismos visita el mensajero y qué días no cuentan.'
      : 'Puede consultar estos parámetros; cambiarlos requiere el permiso de Operaciones.')
    : entrada.id === 'direcciones'
      ? (c.esProveedor ? COPY_DIRECCIONES.consolaProveedor : COPY_DIRECCIONES.consola)
      : entrada.id === 'documentos-recogida' ? LINEA_DOCUMENTOS_RECOGIDA : entrada.id === 'motivos' ? LINEA_MOTIVOS : entrada.detalle;
  return (
    <div className="space-y-4" data-testid={`configuracion-${entrada.id}`}>
      <CabeceraSubvista volver={volver} antetitulo="Configuración" tituloRef={tituloRef}
        titulo={parametros ? 'Parámetros y festivos de la recogida' : entrada.nombre}
        linea={linea} />
      {parametros && <ConfigParametros puedeEditar={c.puedeOperarRecogida} />}
      {entrada.id === 'documentos-recogida' && <TabDocumentosRecogida />}
      {entrada.id === 'motivos' && <TabMotivosLlegada />}
      {entrada.id === 'viajes-adicionales' && <ViajesMasivo />}
      {entrada.id === 'direcciones' && (
        <SeccionDirecciones esProveedor={c.esProveedor} conCabecera={false} onSinAcceso={() => onSinAcceso(entrada.id)} />
      )}
    </div>
  );
}
