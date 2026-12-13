// FLITO Logística — Mi ruta · un documento de la parada y un agregado (Épica #15021, bloque 2, §4.2 y §4.4).
// «La recogí» y «No estaba» son un par exclusivo (`aria-pressed`, D-UX-1): tocar el otro cambia la marca y tocar el que ya
// está no hace nada (el contrato no tiene «desmarcar»). El estado se lee arriba de la tarjeta, no solo en el botón.

import { forwardRef } from 'react';
import type { PrevioExtra } from '@operaciones/shared-types';
import Placa, { formatoPlaca } from '../../flit/Placa';
import { NOMBRE_DOCUMENTO, NOMBRE_DOCUMENTO_MINUSCULA, type DocumentoVista, type ExtraVista, type Marca, type ResultadoExtraVista } from './paradas';
import { Alerta, Check, Devolucion, Estado, NubeSin, T_PRIMARIO, T_SECUNDARIO, btnMarca, type TonoEstado } from './piezasRuta';

export function ItemParada({ item, puedeMarcar, onMarcar }: { item: DocumentoVista; puedeMarcar: boolean; onMarcar: (m: Marca) => void }) {
  const nombre = `${formatoPlaca(item.placa)}, ${NOMBRE_DOCUMENTO_MINUSCULA[item.tipoDocumento]}`;
  const boton = (m: Marca, texto: string) => (
    <button type="button" aria-pressed={item.estado === m} className={btnMarca} onClick={() => { if (item.estado !== m) onMarcar(m); }}>
      {item.estado === m && <Check size={20} aria-hidden="true" />}{texto}
    </button>
  );
  return (
    <li className="card p-4" data-item={item.itemId}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Placa placa={item.placa} size="lg" />
        {item.estado === 'recogido' && <Estado tono="ok" icono={<Check size={20} aria-hidden="true" />}>Recogida</Estado>}
        {item.estado === 'no_estaba' && <Estado tono="neutro" icono={<Devolucion size={20} aria-hidden="true" />}>No estaba</Estado>}
      </div>
      <p className={`mx-0 mt-2 text-base ${T_SECUNDARIO}`}>{NOMBRE_DOCUMENTO[item.tipoDocumento]} · {item.compania.nombre}</p>
      {puedeMarcar && (
        <div role="group" aria-label={nombre} className="mt-3 grid grid-cols-2 gap-2">
          {boton('recogido', 'La recogí')}
          {boton('no_estaba', 'No estaba')}
        </div>
      )}
      {item.sinEnviar && (
        <p className={`mx-0 mt-2 inline-flex items-center gap-1.5 text-base ${T_SECUNDARIO}`}>
          <NubeSin size={20} aria-hidden="true" className="shrink-0" />Sin enviar: se envía al recuperar la señal.
        </p>
      )}
    </li>
  );
}

const EXCLUSION: Partial<Record<PrevioExtra, string>> = { in_house: 'Lo gestiona el cliente', por_correo: 'Llega por correo a FLIT' };

/** Estado y texto de un agregado (§4.4). Sin `previo` (G2), «estaba…» cae al texto de «enlazado». */
export function textoExtra(resultado: ResultadoExtraVista, previo: PrevioExtra | null): { tono: TonoEstado; estado: string; texto: string } {
  switch (resultado) {
    case 'duplicado':
      return { tono: 'danger', estado: 'No entró', texto: 'Esta licencia ya se había recogido antes. No entra a esta parada y Operaciones queda avisada. Guárdela aparte y llévela a FLIT.' };
    case 'pendiente_tramite':
      return { tono: 'warn', estado: 'Sin trámite', texto: 'No encontramos un trámite aprobado para esta placa. Va con la firma, sin acta: Operaciones elige el trámite. Llévela a FLIT.' };
    case 'por_revisar':
      return { tono: 'neutro', estado: 'Por revisar', texto: 'Sin señal: la revisamos al recuperar la señal.' };
    default: {
      const exclusion = previo ? EXCLUSION[previo] : undefined;
      if (exclusion) return { tono: 'ok', estado: 'Agregada', texto: `Estaba marcada como «${exclusion}». Como usted la recogió, entra a esta parada y Operaciones queda avisada.` };
      if (resultado === 'reubicado' || previo === 'otra_parada') {
        return { tono: 'ok', estado: 'Agregada', texto: 'Estaba en la lista de otra parada. Como usted la tiene, pasa a esta y Operaciones queda avisada.' };
      }
      return { tono: 'ok', estado: 'Agregada', texto: 'Queda como recogida en esta parada.' };
    }
  }
}

/** Lo que se anuncia al volver de «Agregar» (§4.4): «ZZC 305 agregada: queda como recogida.». */
export function anuncioExtra(placa: string, resultado: ResultadoExtraVista, previo: PrevioExtra | null): string {
  const t = textoExtra(resultado, previo);
  if (resultado === 'enlazado' && !previo) return `${formatoPlaca(placa)} agregada: queda como recogida.`;
  return `${formatoPlaca(placa)}: ${t.estado.toLowerCase()}. ${t.texto}`;
}

export const FilaExtra = forwardRef<HTMLLIElement, { extra: ExtraVista }>(function FilaExtra({ extra }, ref) {
  const t = textoExtra(extra.resultado, extra.previo);
  const icono = extra.resultado === 'por_revisar' ? <NubeSin size={20} aria-hidden="true" />
    : t.tono === 'ok' ? <Check size={20} aria-hidden="true" /> : <Alerta size={20} aria-hidden="true" />;
  return (
    <li ref={ref} tabIndex={-1} className="card p-4 outline-none focus-visible:shadow-[var(--kit-sombra)]" data-extra={extra.resultado}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Placa placa={extra.placa} size="lg" />
        <Estado tono={t.tono} icono={icono}>{t.estado}</Estado>
      </div>
      <p className={`mx-0 mt-2 text-base ${T_PRIMARIO}`}>{NOMBRE_DOCUMENTO[extra.tipoDocumento]}{extra.compania ? ` · ${extra.compania}` : ''}</p>
      <p className={`mx-0 mt-1 text-base ${T_SECUNDARIO}`}>{t.texto}</p>
    </li>
  );
});
