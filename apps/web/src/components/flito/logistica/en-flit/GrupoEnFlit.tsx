// Épica #15021, B3U-b — un grupo de «En FLIT»: lo de UNA compañía (UX §7.2). La selección es por compañía porque los
// dos cuerpos (programar y salida externa) llevan un solo `companiaId` (D1): cada grupo tiene su barra, con la primaria
// «Programar entrega (N)» y, solo para Operaciones, «Salida externa (N)».
import type { DocumentoEnFlitDto, GrupoEnFlitDto } from '@operaciones/shared-types';
import { LIMITES_TRAMOS_FLIT } from '@operaciones/shared-types';
import DataTable, { type ColumnaTabla } from '../../../flit/DataTable';
import FlitAcordeon from '../../../flit/FlitAcordeon';
import GradientButton from '../../../flit/GradientButton';
import Placa, { formatoPlaca } from '../../../flit/Placa';
import { plural } from '../../../../lib/recogidaHoy';
import { diaCorto, resumenGrupoEnFlit } from '../../../../lib/tramos';
import { DosLineas } from '../hoy/piezasHoy';
import { ChipDias } from '../piezasTramos';
import { nombreDocumento } from '../../../../lib/documentosRecogida';

const TOPE = LIMITES_TRAMOS_FLIT.documentosPorTramo;

export const etiquetaDocEnFlit = (d: Pick<DocumentoEnFlitDto, 'tipoDocumento' | 'nombreDocumento' | 'placa'>) =>
  `${nombreDocumento(d)} ${formatoPlaca(d.placa)}`;

/** «9 dic. · con Ana Prueba» / «Hoy · por correo», y debajo el organismo de origen o la transportadora. */
function llegada(d: DocumentoEnFlitDto): { arriba: string; abajo: string | null } {
  const dia = diaCorto(d.llegoEn);
  const l = d.llegada;
  if (!l) return { arriba: dia, abajo: null };
  if (l.medio === 'mensajero') {
    return { arriba: `${dia} · con ${l.mensajeroNombre}`, abajo: l.organismo ? `desde ${l.organismo.nombre}` : null };
  }
  return { arriba: `${dia} · por correo`, abajo: l.transportadora };
}

export default function GrupoEnFlit({
  grupo, docs, verProveedor, puedeProgramar, puedeSalida, sel, onSel, abierto, onToggle, onProgramar, onSalida,
}: {
  grupo: GrupoEnFlitDto;
  /** Los documentos visibles del grupo (ya filtrados). */
  docs: DocumentoEnFlitDto[];
  verProveedor: boolean;
  puedeProgramar: boolean;
  puedeSalida: boolean;
  sel: ReadonlySet<string>;
  onSel: (s: Set<string>) => void;
  abierto: boolean;
  onToggle: () => void;
  onProgramar: () => void;
  onSalida: () => void;
}) {
  const cia = grupo.compania.nombre;
  const n = docs.filter((d) => sel.has(d.documentoId)).length;
  const sobreTope = n > TOPE;
  const columnas: ColumnaTabla<DocumentoEnFlitDto>[] = [
    { key: 'placa', header: 'Placa', render: (d) => <Placa placa={d.placa} /> },
    { key: 'tramite', header: 'Trámite', render: (d) => <DosLineas arriba={d.tipoTramite} abajo={`Trámite ${d.idFlit}`} /> },
    { key: 'documento', header: 'Documento', render: (d) => nombreDocumento(d) },
    {
      key: 'llego', header: 'Llegó a FLIT', render: (d) => {
        const l = llegada(d);
        return l.abajo ? <DosLineas arriba={l.arriba} abajo={l.abajo} /> : l.arriba;
      },
    },
    { key: 'dias', header: 'En FLIT', render: (d) => <ChipDias dias={d.dias} alerta={d.alerta} /> },
  ];

  return (
    <FlitAcordeon nivel={3} titulo={cia} cantidad={docs.length} abierto={abierto} onToggle={onToggle}
      resumen={resumenGrupoEnFlit(grupo, verProveedor)} testId={`en-flit-${grupo.compania.id}`}>
      {puedeProgramar && n > 0 && (
        <div className="barra-tabla mb-3" data-modo="seleccion">
          <div className="barra-tabla__fila">
            <span className="barra-tabla__cuenta" aria-live="polite">{plural(n, 'seleccionado', 'seleccionados')}</span>
            <div className="barra-tabla__acciones max-sm:grid-cols-1">
              <GradientButton variant="primary" size="sm" disabled={sobreTope} onClick={onProgramar}>Programar entrega ({n})</GradientButton>
              {puedeSalida && (
                <GradientButton variant="secondary" size="sm" disabled={sobreTope} onClick={onSalida}>Salida externa ({n})</GradientButton>
              )}
            </div>
            <div className="barra-tabla__der">
              {/* En tinta: el azul del ghost sobre el tinte de la barra queda en 2,84:1 (AGENTS §12, ADR-0050). */}
              <GradientButton type="button" variant="ghost" size="sm" className="!text-[color:var(--color-text-primary)]"
                onClick={() => onSel(new Set())}>Limpiar selección</GradientButton>
            </div>
          </div>
          {sobreTope && (
            <p className="barra-tabla__desajuste">
              Una entrega lleva hasta {TOPE} documentos. Desmarque {n - TOPE} para continuar.
            </p>
          )}
        </div>
      )}
      <DataTable columnas={columnas} filas={docs} getKey={(d) => d.documentoId} ariaLabel={`Documentos de ${cia} en FLIT`}
        seleccion={puedeProgramar ? {
          seleccionados: sel, onCambio: onSel,
          etiquetaFila: (k) => {
            const d = docs.find((x) => x.documentoId === k);
            return d ? `Seleccionar ${etiquetaDocEnFlit(d)}` : 'Seleccionar documento';
          },
        } : undefined} />
    </FlitAcordeon>
  );
}
