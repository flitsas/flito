// «En FLIT» (Épica #15021, bloque 5; spec §7.3): sin cambios respecto a B3U. Su contenido es `SeccionEnFlit` de B3U-b,
// que trae su propia cabecera y sus cuatro estados. Al rebasar sobre B3U-b, la etapa monta
// `<SeccionEnFlit onSinAcceso={() => consola.perder('en-flit')} onCambio={consola.refrescarTodo} />` y esta cabecera
// se va (no se pintan dos).
import { CabeceraEtapa } from './piezasEtapas';

export default function EtapaEnFlit() {
  return (
    <div className="space-y-4">
      <CabeceraEtapa titulo="En FLIT"
        linea="Lo que está en las instalaciones de FLIT, por compañía, con sus días. Marque lo que sale y elija cómo: con un mensajero o por una salida externa." />
    </div>
  );
}
