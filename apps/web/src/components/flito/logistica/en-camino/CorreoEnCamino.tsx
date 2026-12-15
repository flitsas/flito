// Épica #15021, B3U-b — «Llegan por correo» (UX §5.1, §5.2 y §11): lo que está `por_correo` en el pool de «Hoy».
// Selección + barra del kit (`.barra-tabla`, como «Hoy»): la acción dice a cuántos aplica; lo de una compañía sin
// proveedor se puede marcar pero no se recibe (422), y la línea de desajuste lo dice. Sin la función, solo lectura.
import { useId } from 'react';
import type { DocumentoPorCorreoDto } from '@operaciones/shared-types';
import DataTable, { type ColumnaTabla } from '../../../flit/DataTable';
import FlitAcordeon from '../../../flit/FlitAcordeon';
import GradientButton from '../../../flit/GradientButton';
import Placa, { formatoPlaca } from '../../../flit/Placa';
import StatusChip from '../../../flit/StatusChip';
import { cuandoMarca, fechaCorta, llaveDe, plural } from '../../../../lib/recogidaHoy';
import { hoyBogota } from '../../../../lib/tramos';
import { DosLineas, TINTA_2 } from '../hoy/piezasHoy';
import { nombreDocumento } from '../../../../lib/documentosRecogida';

export const recibiblePorCorreo = (d: DocumentoPorCorreoDto) => d.compania.proveedorLogisticaId !== null;
export const claveCorreo = (d: DocumentoPorCorreoDto) => llaveDe(d.llave);
/** El nombre del catálogo; la clave vive en la llave. Un DTO viejo sin nombre enseña la clave tal cual. */
export const nombreDocCorreo = (d: DocumentoPorCorreoDto) =>
  nombreDocumento({ nombreDocumento: d.nombreDocumento, tipoDocumento: d.llave.tipoDocumento });
const nombreDe = nombreDocCorreo;
const etiqueta = (d: DocumentoPorCorreoDto) => `${nombreDe(d)} ${formatoPlaca(d.placa)}`;

function Porque({ d }: { d: DocumentoPorCorreoDto }) {
  const p = d.porque;
  if (p.tipo === 'organismo_fuera_de_ruta') {
    return <DosLineas arriba="Organismo fuera de ruta" abajo={`Se espera desde el ${fechaCorta(p.desde)}`} />;
  }
  return <DosLineas arriba={p.motivo ? `«${p.motivo}»` : 'Marcado para correo'} abajo={`${p.porNombre}, ${cuandoMarca(p.en, hoyBogota())}`} />;
}

export default function CorreoEnCamino({ docs, puedeRecibir, sel, onSel, abierto, onToggle, onRecibir }: {
  docs: DocumentoPorCorreoDto[];
  puedeRecibir: boolean;
  sel: ReadonlySet<string>;
  onSel: (s: Set<string>) => void;
  abierto: boolean;
  onToggle: () => void;
  onRecibir: () => void;
}) {
  const idDesajuste = useId();
  const marcados = docs.filter((d) => sel.has(claveCorreo(d)));
  const nRec = marcados.filter(recibiblePorCorreo).length;
  const nBloq = marcados.length - nRec;
  const cuenta = nRec < marcados.length ? `${nRec} de ${marcados.length}` : `${nRec}`;
  const columnas: ColumnaTabla<DocumentoPorCorreoDto>[] = [
    { key: 'placa', header: 'Placa', render: (d) => <Placa placa={d.placa} /> },
    { key: 'tramite', header: 'Trámite', render: (d) => <DosLineas arriba={d.tipoTramite} abajo={`Trámite ${d.idFlit}`} /> },
    { key: 'documento', header: 'Documento', render: (d) => nombreDe(d) },
    {
      key: 'compania', header: 'Compañía',
      render: (d) => (recibiblePorCorreo(d) ? d.compania.nombre : (
        <span className="flex flex-col items-start gap-1">{d.compania.nombre}<StatusChip tone="danger">Bloqueado · sin proveedor</StatusChip></span>
      )),
    },
    { key: 'organismo', header: 'Organismo', render: (d) => d.organismo?.nombre ?? 'Sin organismo' },
    { key: 'porque', header: 'Por qué llega por correo', render: (d) => <Porque d={d} /> },
  ];
  return (
    <FlitAcordeon nivel={2} titulo="Llegan por correo" cantidad={docs.length} abierto={abierto} onToggle={onToggle}
      descripcion={puedeRecibir
        ? 'No vienen con un mensajero: llegan en el envío de una transportadora. Marque lo que trajo el envío y pulse «Recibir por correo».'
        : 'No van con un mensajero: llegan a FLIT en el envío de una transportadora y FLIT los recibe.'}>
      {docs.length === 0 ? (
        <p className={`m-0 text-sm ${TINTA_2}`}>No se espera nada por correo. Lo que se marque «Llega por correo a FLIT» en «Hoy» aparece aquí.</p>
      ) : (
        <>
          {puedeRecibir && marcados.length > 0 && (
            <div className="barra-tabla mb-3" data-modo="seleccion">
              <div className="barra-tabla__fila">
                <span className="barra-tabla__cuenta" aria-live="polite">{plural(marcados.length, 'seleccionado', 'seleccionados')}</span>
                <div className="barra-tabla__acciones max-sm:grid-cols-1">
                  {/* Con 0 recibibles la primaria sigue a la vista, deshabilitada, y la línea de abajo dice por qué (UX §13). */}
                  <GradientButton variant="primary" size="sm" disabled={nRec === 0} onClick={onRecibir}
                    aria-describedby={nBloq > 0 ? idDesajuste : undefined}>Recibir por correo ({cuenta})</GradientButton>
                </div>
                <div className="barra-tabla__der">
                  {/* En tinta: el azul del ghost sobre el tinte de la barra queda en 2,84:1 (AGENTS §12, ADR-0050). */}
                  <GradientButton type="button" variant="ghost" size="sm" className="!text-[color:var(--color-text-primary)]"
                    onClick={() => onSel(new Set())}>Limpiar selección</GradientButton>
                </div>
              </div>
              {nBloq > 0 && (
                <p id={idDesajuste} className="barra-tabla__desajuste">
                  {nBloq === 1 ? '1 marcado es' : `${nBloq} marcados son`} de una compañía sin proveedor de logística: no se puede recibir hasta que se le asigne uno en Parametrización.
                </p>
              )}
            </div>
          )}
          <DataTable columnas={columnas} filas={docs} getKey={claveCorreo} ariaLabel="Documentos que llegan por correo"
            seleccion={puedeRecibir ? {
              seleccionados: sel, onCambio: onSel,
              etiquetaFila: (k) => {
                const d = docs.find((x) => claveCorreo(x) === k);
                return d ? `Seleccionar ${etiqueta(d)}` : 'Seleccionar documento';
              },
            } : undefined} />
          {puedeRecibir && (
            <p className={`mb-0 mt-3 text-xs ${TINTA_2}`}>
              ¿En el envío llegó un documento que no está en esta lista? Márquelo primero en «Hoy» como «Llega por correo a FLIT» y vuelva aquí.
            </p>
          )}
        </>
      )}
    </FlitAcordeon>
  );
}
