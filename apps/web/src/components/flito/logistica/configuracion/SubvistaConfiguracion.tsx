// Sub-vista de «Configuración» (Épica #15021, bloque 5; spec §6.3). «Volver a {etapa de origen}» (el origen viaja en el
// estado de navegación; si se entró directo, la primera etapa visible), el antetítulo «Configuración» y la pantalla de
// antes, sin cambios. Ninguna etapa queda marcada en la tira mientras se está aquí.
import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import TabMotivosLlegada from '../TabMotivosLlegada';
import ViajesMasivo from '../ViajesMasivo';
import { CabeceraSubvista } from '../etapas/piezasEtapas';
import type { CapacidadesLogistica } from '../etapas/etapasLogistica';
import ConfigParametros from './ConfigParametros';
import type { EntradaConfiguracion } from './entradasConfiguracion';

export default function SubvistaConfiguracion({ entrada, c, volver }: {
  entrada: EntradaConfiguracion;
  c: CapacidadesLogistica;
  volver: { texto: string; ruta: string } | null;
}) {
  const location = useLocation();
  const tituloRef = useRef<HTMLHeadingElement>(null);
  const desdeMenu = !!(location.state as { origen?: string } | null)?.origen;
  // Elegida desde el menú, el foco pasa al título de la sub-vista: el lector anuncia adónde llegó.
  useEffect(() => { if (desdeMenu) tituloRef.current?.focus(); }, [entrada.id, desdeMenu]);

  const parametros = entrada.id === 'parametros';
  return (
    <div className="space-y-4" data-testid={`configuracion-${entrada.id}`}>
      <CabeceraSubvista volver={volver} antetitulo="Configuración" tituloRef={tituloRef}
        titulo={parametros ? 'Parámetros y festivos de la recogida' : entrada.nombre}
        linea={!parametros ? entrada.detalle : c.puedeOperarRecogida
          ? 'Cuántos días hábiles esperan los documentos antes de la alerta, qué trámites traen placa, qué organismos visita el mensajero y qué días no cuentan.'
          : 'Puede consultar estos parámetros; cambiarlos requiere el permiso de Operaciones.'} />
      {parametros && <ConfigParametros puedeEditar={c.puedeOperarRecogida} />}
      {entrada.id === 'motivos' && <TabMotivosLlegada />}
      {entrada.id === 'viajes-adicionales' && <ViajesMasivo />}
      {/* B4-UI: {entrada.id === 'direcciones' && <LibretaDirecciones variante="consola" />} */}
    </div>
  );
}
