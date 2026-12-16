// FLITO Logística — Mi ruta · «Recoger en FLIT y entregar» (Épica #15021, B4-UI; UX de B3U §10.2, maqueta
// `docs/ux/maquetas/epica-15021-tramos-en-flit/RutaMensajero.tsx`). Una tarjeta por `MiRutaDto.recogerEnFlit[]`: la entrega
// que FLIT le programó y que aún está en FLIT (tramo `registrado`, P9). No tiene acciones: cuando se las entregan en FLIT,
// la entrega llega a «Entregas» con «Entregar».
// `CabeceraEntrega` es la cabecera de las tres tarjetas de «Entregas» (viaje a FLIT, recoger en FLIT y entregar).

import type { RecogerEnFlitDto, RutaDocumento } from '@operaciones/shared-types';
import { formatoPlaca } from '../../flit/Placa';
import { plural } from '../../../lib/recogidaHoy';
import { LineaDireccion } from './DondeEntregar';
import { Estado, T_PRIMARIO, T_SECUNDARIO } from './piezasRuta';

/** Compañía con su etiqueta («A FLIT», «Desde FLIT») y «N licencias: placas». */
export function CabeceraEntrega({ compania, etiqueta, documentos }: {
  compania: string | null;
  etiqueta?: string | null;
  documentos: RutaDocumento[];
}) {
  const placas = documentos.flatMap((d) => (d.placa ? [formatoPlaca(d.placa)] : [])).join(', ');
  return (
    <>
      <div className="flex items-start justify-between gap-2">
        <span className={`min-w-0 break-words text-lg font-semibold leading-snug ${T_PRIMARIO}`}>{compania ?? 'Empresa'}</span>
        {etiqueta && <span className="shrink-0 whitespace-nowrap"><Estado tono="info">{etiqueta}</Estado></span>}
      </div>
      <p className={`mx-0 mb-0 mt-1 text-base tabular-nums ${T_SECUNDARIO}`}>
        {plural(documentos.length, 'licencia', 'licencias')}{placas ? `: ${placas}` : ''}
      </p>
    </>
  );
}

export default function TarjetaRecogerEnFlit({ recoger }: { recoger: RecogerEnFlitDto }) {
  return (
    <article className="card p-4" aria-label={`${recoger.companiaNombre ?? 'Empresa'}, recoger en FLIT y entregar`}>
      <CabeceraEntrega compania={recoger.companiaNombre} etiqueta="Desde FLIT" documentos={recoger.documentos} />
      <LineaDireccion direccion={recoger.direccionEntrega} municipio={recoger.direccionMunicipio} />
      <p className={`mx-0 mb-0 mt-3 text-base font-semibold ${T_PRIMARIO}`}>Recoger en FLIT y entregar</p>
      <p className={`m-0 text-base ${T_SECUNDARIO}`}>Pase por FLIT a recogerlas. Cuando se las entreguen allí, aquí aparece «Entregar».</p>
    </article>
  );
}
