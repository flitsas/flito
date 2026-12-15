// FLITO Logística — Mi ruta · «A dónde va cada compañía» (Épica #15021, bloque 2, §4.5 y §4.6). Un lote por compañía con
// recogidos, con el destino por defecto VIGENTE de la compañía (Q2: FLIT si no dice otra cosa). Solo se cambia hacia FLIT,
// una vez por lote y con motivo (decisión 22). «Llevarlos directo» deshace el cambio y no pide nada.

import { useEffect, useRef, useState } from 'react';
import { MAX_CAMBIOS_A_FLIT, MAX_MOTIVO_RECOGIDA, type MotivoLlegadaRefDto } from '@operaciones/shared-types';
import FlitModal from '../../flit/FlitModal';
import FlitSelect from '../../flit/FlitSelect';
import { FlitField, flitInp } from '../../flit/flitPageKit';
import { plural } from '../../../lib/recogidaHoy';
import type { LoteVista } from './paradas';
import { Estado, T_PRIMARIO, T_SECUNDARIO, T_TITULO, btnContorno, btnPrimarioAncho } from './piezasRuta';

/** El cambio de un lote hacia FLIT. La nota es opcional (hasta 300). */
export interface CambioLote { motivoId: string; motivoNombre: string; nota: string }

interface Props {
  lotes: LoteVista[];
  cambios: ReadonlyMap<number, CambioLote>;
  motivos: MotivoLlegadaRefDto[];
  deshabilitado: boolean;
  onCambiar: (companiaId: number, cambio: CambioLote | null) => void;
}

export default function LotesPorDestino({ lotes, cambios, motivos, deshabilitado, onCambiar }: Props) {
  const [pasar, setPasar] = useState<LoteVista | null>(null);
  const botones = useRef(new Map<number, HTMLButtonElement>());
  const focoA = useRef<number | null>(null);
  const boton = (companiaId: number) => (el: HTMLButtonElement | null) => { if (el) botones.current.set(companiaId, el); else botones.current.delete(companiaId); };
  // Tras guardar o deshacer, el foco va al botón que quedó en ese lote («Llevarlos directo» o «Pasarlos por FLIT»).
  useEffect(() => {
    if (focoA.current === null) return;
    botones.current.get(focoA.current)?.focus();
    focoA.current = null;
  }, [cambios]);

  const topeAlcanzado = cambios.size >= MAX_CAMBIOS_A_FLIT;
  return (
    <section aria-labelledby="destinos-titulo" className="space-y-3">
      <h3 id="destinos-titulo" className={`mx-0 mt-0 text-lg font-bold ${T_TITULO}`}>A dónde va cada compañía</h3>
      <ul className="flex flex-col gap-3">
        {lotes.map((l) => {
          const cambio = cambios.get(l.compania.id);
          return (
            <li key={l.compania.id} className="card space-y-2 p-4" data-lote={l.compania.id}>
              <h4 className={`mx-0 mt-0 text-lg font-semibold leading-snug ${T_PRIMARIO}`}>{l.compania.nombre}</h4>
              <p className={`mx-0 mt-0 text-base ${T_SECUNDARIO}`}>{plural(l.documentos, 'documento', 'documentos')}</p>
              {l.compania.logisticaDestino === 'flit' ? (
                <Estado tono="primario">Va a FLIT</Estado>
              ) : cambio ? (
                <>
                  <Estado tono="warn">Pasa por FLIT</Estado>
                  <p className={`mx-0 mt-0 text-base ${T_SECUNDARIO}`}>Motivo: {cambio.motivoNombre}{cambio.nota ? `. ${cambio.nota}` : ''}</p>
                  <button ref={boton(l.compania.id)} type="button" className={`${btnContorno} w-full`} disabled={deshabilitado}
                    onClick={() => { focoA.current = l.compania.id; onCambiar(l.compania.id, null); }}>
                    Llevarlos directo
                  </button>
                </>
              ) : (
                <>
                  <Estado tono="primario">Va directo a la compañía</Estado>
                  {!topeAlcanzado && (
                    <button ref={boton(l.compania.id)} type="button" className={`${btnContorno} w-full`} disabled={deshabilitado} onClick={() => setPasar(l)}>
                      Pasarlos por FLIT
                    </button>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ul>
      {pasar && (
        <ModalPasarPorFlit lote={pasar} motivos={motivos}
          onCancelar={() => { const id = pasar.compania.id; setPasar(null); botones.current.get(id)?.focus(); }}
          onGuardar={(c) => { focoA.current = pasar.compania.id; setPasar(null); onCambiar(pasar.compania.id, c); }} />
      )}
    </section>
  );
}

/** §4.6: sin `autoFocus` (corrección del bloque 1 sobre la trampa de foco). Sin motivo, el error va bajo el select. */
function ModalPasarPorFlit({ lote, motivos, onCancelar, onGuardar }: {
  lote: LoteVista; motivos: MotivoLlegadaRefDto[]; onCancelar: () => void; onGuardar: (c: CambioLote) => void;
}) {
  const [motivo, setMotivo] = useState('');
  const [nota, setNota] = useState('');
  const [intento, setIntento] = useState(false);
  const contenedor = useRef<HTMLDivElement>(null);
  const guardar = () => {
    setIntento(true);
    const m = motivos.find((x) => x.id === motivo);
    if (!m) { contenedor.current?.querySelector('select')?.focus(); return; }
    onGuardar({ motivoId: m.id, motivoNombre: m.nombre, nota: nota.trim() });
  };
  return (
    <FlitModal antetitulo={`${lote.compania.nombre} · ${plural(lote.documentos, 'documento', 'documentos')}`} title="Pasar por FLIT" onClose={onCancelar}>
      <div ref={contenedor} className="space-y-4 [&_select]:text-base [&_textarea]:text-base">
        <p className={`mx-0 mt-0 text-base ${T_PRIMARIO}`}>Esta compañía recibe sus documentos directo. Si los lleva a FLIT, diga por qué.</p>
        <FlitSelect label="Motivo" required value={motivo} onChange={setMotivo}
          opciones={[{ valor: '', etiqueta: 'Elija un motivo' }, ...motivos.map((m) => ({ valor: m.id, etiqueta: m.nombre }))]}
          error={intento && !motivo ? 'Elija un motivo.' : null} />
        <FlitField label="Nota (opcional)">
          <textarea className={flitInp} rows={2} maxLength={MAX_MOTIVO_RECOGIDA} value={nota} onChange={(e) => setNota(e.target.value)} />
        </FlitField>
        <div className="space-y-2">
          <button type="button" className={btnPrimarioAncho} onClick={guardar}>Pasar por FLIT</button>
          <button type="button" className={`${btnContorno} w-full`} onClick={onCancelar}>Cancelar</button>
        </div>
      </div>
    </FlitModal>
  );
}
