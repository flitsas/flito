// Un `tbody` por carga: cabecera de grupo (`th scope="rowgroup"`) + una fila por documento.
import { textoCarga, type GrupoCarga } from '../../../lib/comprobantes';
import FilaComprobante, { type OperacionesFila } from './FilaComprobante';

export default function GrupoDeCarga({ grupo, op, columnas, conCasilla, seleccionable, seleccion, onMarcar, onSoloEstaCarga }: {
  grupo: GrupoCarga; op: OperacionesFila; columnas: number; conCasilla: boolean; seleccionable: (estado: string) => boolean; seleccion: Set<string>;
  onMarcar: (id: string) => void; onSoloEstaCarga: () => void;
}) {
  const n = grupo.filas.length;
  return (
    <tbody>
      <tr style={{ background: 'var(--color-surface)' }}>
        <th scope="rowgroup" colSpan={columnas} className="px-3 py-2 text-left text-xs font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
          <span className="flex flex-wrap items-center justify-between gap-2">
            <span>{textoCarga(grupo.cabecera)} · {n} {n === 1 ? 'documento' : 'documentos'} en {grupo.archivos} {grupo.archivos === 1 ? 'archivo' : 'archivos'}</span>
            <button type="button" className="flit-focus rounded font-medium underline" style={{ color: 'var(--color-action)' }} onClick={onSoloEstaCarga}>
              Solo esta carga
            </button>
          </span>
        </th>
      </tr>
      {grupo.filas.map((c) => (
        <FilaComprobante key={c.id} c={c} op={op} conCasilla={conCasilla} seleccionable={seleccionable(c.estado)} marcada={seleccion.has(c.id)} onMarcar={onMarcar} />
      ))}
    </tbody>
  );
}
