// Épica #15021, B3U-b — un grupo de «En camino»: lo que trae UN mensajero (UX §5.1, §5.2 y §16). Su primaria
// «Recibí todo lo de <mensajero> (N)» es por grupo, porque cada mensajero llega por separado. «No llegó» marca la
// excepción en la fila (local hasta confirmar). Una marca de una recepción anterior (`noLlego` del API) llega ya
// marcada, con quién y cuándo: «Deshacer» la recibe en esta recepción (P4: «otra recepción que lo incluya»).
import type { DocumentoEnCaminoDto, GrupoEnCaminoDto } from '@operaciones/shared-types';
import DataTable, { type ColumnaTabla } from '../../../flit/DataTable';
import FlitAcordeon from '../../../flit/FlitAcordeon';
import GradientButton from '../../../flit/GradientButton';
import Placa, { formatoPlaca } from '../../../flit/Placa';
import StatusChip from '../../../flit/StatusChip';
import { flitBtnSecondarySm } from '../../../flit/flitPageKit';
import { cuandoMarca, plural } from '../../../../lib/recogidaHoy';
import { armarRecepcion, cuandoFue, hoyBogota } from '../../../../lib/tramos';
import { DosLineas, TINTA_2 } from '../hoy/piezasHoy';
import { nombreDocumento } from '../../../../lib/documentosRecogida';

export const etiquetaDocCamino = (d: Pick<DocumentoEnCaminoDto, 'tipoDocumento' | 'nombreDocumento' | 'placa'>) =>
  `${nombreDocumento(d)} ${formatoPlaca(d.placa)}`;

const tituloGrupo = (g: GrupoEnCaminoDto) => `${g.mensajero.nombre} · ${g.proveedor?.nombre ?? 'FLITO'}`;

export default function GrupoMensajero({
  grupo, noLlego, puedeRecibir, recibiendo, abierto, onToggle, onNoLlego, onDeshacer, onRecibir,
}: {
  grupo: GrupoEnCaminoDto;
  noLlego: ReadonlyMap<string, string>;
  puedeRecibir: boolean;
  /** Mensajero cuya recepción está en curso (`null`: ninguna). */
  recibiendo: number | null;
  abierto: boolean;
  onToggle: () => void;
  onNoLlego: (d: DocumentoEnCaminoDto) => void;
  onDeshacer: (documentoId: string) => void;
  onRecibir: () => void;
}) {
  const nombre = grupo.mensajero.nombre;
  const { recibibles, excepciones } = armarRecepcion(grupo.mensajero.id, grupo.documentos, noLlego);
  const ocupado = recibiendo === grupo.mensajero.id;
  const n = grupo.documentos.length;
  const columnas: ColumnaTabla<DocumentoEnCaminoDto>[] = [
    { key: 'placa', header: 'Placa', render: (d) => <Placa placa={d.placa} /> },
    { key: 'tramite', header: 'Trámite', render: (d) => <DosLineas arriba={d.tipoTramite} abajo={`Trámite ${d.idFlit}`} /> },
    { key: 'documento', header: 'Documento', render: (d) => nombreDocumento(d) },
    { key: 'compania', header: 'Compañía', render: (d) => d.compania.nombre },
    {
      key: 'viene', header: 'Viene de',
      render: (d) => <DosLineas arriba={d.organismo?.nombre ?? 'Sin organismo'} abajo={`salió ${cuandoFue(d.salioEn)}`} />,
    },
    ...(puedeRecibir ? [{
      key: 'recepcion', header: <span className="sr-only">Recepción</span>, etiqueta: 'Recepción', acciones: true,
      render: (d: DocumentoEnCaminoDto) => (
        <CeldaRecepcion d={d} motivo={noLlego.get(d.documentoId)} disabled={recibiendo !== null}
          onNoLlego={() => onNoLlego(d)} onDeshacer={() => onDeshacer(d.documentoId)} />
      ),
    }] : []),
  ];
  const linea = excepciones > 0
    ? `${excepciones === 1 ? '1 marcado' : `${excepciones} marcados`} «No llegó»: ${excepciones === 1 ? 'sigue' : 'siguen'} en camino con su motivo.`
    : n === 1 ? 'Revise que tiene el documento en la mano. Si no llegó, márquelo «No llegó».'
      : `Revise que tiene los ${n} documentos en la mano. Si falta alguno, márquelo «No llegó».`;
  const primaria = ocupado ? 'Registrando…'
    : excepciones > 0 ? `Recibí ${recibibles} de ${nombre}` : `Recibí todo lo de ${nombre} (${n})`;
  return (
    <FlitAcordeon nivel={3} titulo={tituloGrupo(grupo)} cantidad={n} abierto={abierto} onToggle={onToggle}
      resumen={`${plural(grupo.organismos, 'organismo', 'organismos')} · lo último salió ${cuandoFue(grupo.ultimoSalioEn)}`}>
      <DataTable columnas={columnas} filas={grupo.documentos} getKey={(d) => d.documentoId} ariaLabel={`Documentos que trae ${nombre}`} />
      {puedeRecibir && (
        <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className={`m-0 text-sm ${TINTA_2}`} aria-live="polite">{linea}</p>
          <GradientButton variant="primary" ocupado={ocupado} disabled={recibibles === 0 || recibiendo !== null} onClick={onRecibir}
            className="w-full sm:w-auto">
            {primaria}
          </GradientButton>
        </div>
      )}
    </FlitAcordeon>
  );
}

function CeldaRecepcion({ d, motivo, disabled, onNoLlego, onDeshacer }: {
  d: DocumentoEnCaminoDto; motivo?: string; disabled: boolean; onNoLlego: () => void; onDeshacer: () => void;
}) {
  if (motivo !== undefined) {
    // Marca de una recepción anterior, sin cambios: se dice quién y cuándo.
    const previa = d.noLlego && d.noLlego.motivo === motivo ? d.noLlego : null;
    return (
      <span className="flex flex-col items-start gap-1 lg:items-end lg:text-right">
        <StatusChip tone="warning">No llegó</StatusChip>
        <span className={`max-w-[16rem] text-xs ${TINTA_2}`}>
          {previa ? `${motivo} · ${previa.porNombre}, ${cuandoMarca(previa.en, hoyBogota())}` : motivo}
        </span>
        <button type="button" className={flitBtnSecondarySm} disabled={disabled}
          aria-label={`Deshacer «No llegó» de ${etiquetaDocCamino(d)}`} onClick={onDeshacer}>
          Deshacer
        </button>
      </span>
    );
  }
  return (
    <button type="button" className={flitBtnSecondarySm} disabled={disabled} aria-label={`No llegó: ${etiquetaDocCamino(d)}`} onClick={onNoLlego}>
      No llegó
    </button>
  );
}
