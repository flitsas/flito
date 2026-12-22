// FLITO — resolver un comprobante pendiente (Bug #15217): lo que la fila y el detalle comparten y no es JSX.
// CUÁNDO hace falta motivo lo decide `causasDeMotivo` de shared-types (la misma función que usa el API); aquí solo se
// arma la decisión con lo que hay en pantalla y se elige la pregunta. Si el API ve otra cosa, manda el API.

import {
  cambiaDatoSeguro, causasDeMotivo,
  type CampoComprobanteDto, type CausaMotivo, type ConceptoCosto, type LecturaSegura,
} from '@operaciones/shared-types';
import { formatoPlaca } from '../components/flit/Placa';

/** Por qué hay que escribir un motivo. Sin `seguro` (el API no lo mandó) no se inventa ninguna causa. */
export function causasDe(seguro: LecturaSegura | null | undefined, d: {
  tramite: { placa: string | null } | null; concepto: ConceptoCosto | '' | null; esPago: boolean | null;
  campos?: readonly CampoComprobanteDto[]; cambios?: Readonly<Record<string, string>>;
}): CausaMotivo[] {
  if (!seguro || !d.tramite || !d.concepto || d.esPago === null) return [];
  return causasDeMotivo(seguro, {
    placa: d.tramite.placa, concepto: d.concepto, esPago: d.esPago, cambiaDato: cambiaDatoSeguro(d.campos ?? [], d.cambios ?? {}),
  });
}

/** La pregunta de una causa. Se pregunta solo por la primera. */
export function preguntaMotivo(causa: CausaMotivo, seguro: LecturaSegura | null | undefined): string {
  switch (causa) {
    case 'placa_contradice':
      return seguro?.placa ? `Las lecturas coinciden en ${formatoPlaca(seguro.placa)}. ¿Por qué usas otra placa?` : 'Las lecturas coinciden en otra placa. ¿Por qué usas esta?';
    case 'sin_sello':
      return `${seguro?.selloNegado ? 'No tiene sello de pago' : 'No vimos el sello de pago'}. ¿Por qué lo aplicas como pago?`;
    case 'cambia_tipo': return 'El documento no parece un pago. ¿Por qué lo aplicas como pago?';
    case 'cambia_concepto': return '¿Por qué cambias el concepto leído?';
    case 'cambia_dato': return '¿Por qué cambias lo leído?';
  }
}
