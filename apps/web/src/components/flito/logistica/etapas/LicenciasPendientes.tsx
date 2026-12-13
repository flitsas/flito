// «Hoy › Licencias pendientes de trámite» (Épica #15021, bloque 5; spec §7.1). La bandeja de antes (pestaña «LT
// pendientes»), sin cambios, en la sub-ruta `/hoy/licencias-pendientes`: «Hoy» sigue marcada en la tira.
import BandejaLtPendientes from '../bandeja/BandejaLtPendientes';
import type { useLtPendientes } from '../bandeja/useLtPendientes';
import { CabeceraSubvista } from './piezasEtapas';
import { rutaEtapa } from './etapasLogistica';

export default function LicenciasPendientes({ ltPend, conVolver }: {
  ltPend: ReturnType<typeof useLtPendientes>;
  /** Sin «Hoy» (solo resuelve licencias), la sub-vista es todo lo que ve: no hay adónde volver. */
  conVolver: boolean;
}) {
  const n = ltPend.error ? null : ltPend.items?.length ?? null;
  return (
    <div className="space-y-4">
      <CabeceraSubvista volver={conVolver ? { texto: 'Volver a Hoy', ruta: rutaEtapa('hoy') } : null}
        titulo={n == null ? 'Licencias pendientes de trámite' : `Licencias pendientes de trámite · ${n}`}
        linea="Licencias que se recogieron sin un trámite que las espere. Busque su trámite y resuélvalas aquí." />
      <BandejaLtPendientes {...ltPend} />
    </div>
  );
}
