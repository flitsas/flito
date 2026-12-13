// FLITO Logística — Mi ruta · la parada (Épica #15021, bloque 2, §4.2 y §4.3). Subpantalla `/flito/ruta/parada/:otId`.
// Lo de la lista se marca sin escanear (AC2), en orden fijo de placa (S3); lo que no está se agrega como extra. «Continuar
// al cierre» siempre está habilitado: si falta marcar algo, pregunta antes (diálogo de faltantes).

import { useEffect, useRef, useState, type RefObject } from 'react';
import FlitModal from '../../flit/FlitModal';
import InlineAlert from '../../flit/InlineAlert';
import { formatoPlaca } from '../../flit/Placa';
import { FlitField, flitInp } from '../../flit/flitPageKit';
import { lista, plural } from '../../../lib/recogidaHoy';
import ConflictosRuta from './ConflictosRuta';
import { FilaExtra, ItemParada } from './ItemParada';
import { recogidaYHora } from './ListaParadas';
import { DOCUMENTOS_PARA_BUSCAR, placaLimpia, type DocumentoVista, type Marca, type ParadaVista, type TarjetaConflicto } from './paradas';
import { BotonAtras, Mas, PieFijo, T_PRIMARIO, T_SECUNDARIO, T_TITULO, TituloPaso, btnContorno, btnFila, btnPrimarioAncho } from './piezasRuta';

interface Props {
  p: ParadaVista;
  /** S11: sin `logistica.recogida.confirmar` la parada es de solo lectura. */
  puedeMarcar: boolean;
  tarjetas: TarjetaConflicto[];
  abiertas: ReadonlySet<string>;
  /** Clave del extra recién agregado: recibe el foco al volver de «Agregar» (§10). */
  focoExtra: string | null;
  /** Al volver de «Agregar» sin agregar, el foco va a «Agregar uno que no está en la lista». */
  focoAgregar: boolean;
  /**
   * Una frase tras un 409 `VERSION_OT` al marcar (la ruta ya se recargó). Va en el pie, junto a la acción, sin botón: se
   * va con la siguiente marca o al salir de la parada.
   */
  aviso: string | null;
  onVolver: () => void;
  onMarcar: (item: DocumentoVista, m: Marca) => void;
  onAgregar: (placa?: string) => void;
  onCerrar: (confirmoFaltantes: boolean) => void;
  onAbrirParada: (otId: string) => void;
  onAgregarDesdeConflicto: (t: TarjetaConflicto) => Promise<void>;
}

export default function ParadaOt({
  p, puedeMarcar, tarjetas, abiertas, focoExtra, focoAgregar, aviso, onVolver, onMarcar, onAgregar, onCerrar, onAbrirParada,
  onAgregarDesdeConflicto,
}: Props) {
  const [busca, setBusca] = useState('');
  const [faltan, setFaltan] = useState<DocumentoVista[] | null>(null);
  const continuar = useRef<HTMLButtonElement>(null);
  const agregar = useRef<HTMLButtonElement>(null);
  const filas = useRef(new Map<string, HTMLLIElement>());
  const filaExtra = (clave: string) => (el: HTMLLIElement | null) => { if (el) filas.current.set(clave, el); else filas.current.delete(clave); };
  const enfocado = useRef(false);
  // Al volver de «Agregar»: el foco va a la fila nueva (puede llegar un instante después, desde la cola) o a «Agregar…».
  useEffect(() => {
    if (enfocado.current) return;
    const destino = focoExtra ? filas.current.get(focoExtra) : focoAgregar ? agregar.current : null;
    if (destino) { destino.focus(); enfocado.current = true; }
  }, [focoExtra, focoAgregar, p.extras.length]);
  const limpia = placaLimpia(busca);
  const visibles = limpia ? p.documentos.filter((d) => d.placa.includes(limpia)) : p.documentos;
  const quedan = p.total - p.marcados;
  const nombre = p.dto.organismo.nombre;

  const alContinuar = () => {
    const pendientes = p.documentos.filter((d) => d.estado === 'esperado');
    if (pendientes.length > 0) setFaltan(pendientes);
    else onCerrar(false);
  };

  return (
    <section aria-labelledby="parada-titulo" className="space-y-4">
      <BotonAtras texto="Mi ruta" onClick={onVolver} />
      <div>
        <TituloPaso id="parada-titulo" enfocar={!focoExtra && !focoAgregar}>{nombre}</TituloPaso>
        <p className={`mx-0 mt-0 text-base ${T_SECUNDARIO}`}>{recogidaYHora(p)} · {plural(p.total, 'documento', 'documentos')}</p>
      </div>
      <p className={`mx-0 mt-0 text-base ${T_PRIMARIO}`}>Marque cada documento cuando se lo entreguen. No hace falta escanearlo.</p>

      <ConflictosRuta tarjetas={tarjetas} nivel={3} abiertas={abiertas} onAbrir={onAbrirParada} onAgregar={onAgregarDesdeConflicto}
        onVacio={() => document.getElementById('parada-titulo')?.focus()} />

      {p.total >= DOCUMENTOS_PARA_BUSCAR && (
        <FlitField label="Buscar placa">
          <input className={`${flitInp} uppercase`} value={busca} autoComplete="off" autoCapitalize="characters" spellCheck={false}
            onChange={(e) => setBusca(e.target.value)} />
        </FlitField>
      )}
      {visibles.length === 0 && limpia ? (
        <div className="card space-y-3 p-4" role="status">
          <p className={`mx-0 mt-0 text-base ${T_PRIMARIO}`}>{formatoPlaca(limpia)} no está en la lista de esta parada.</p>
          {puedeMarcar && (
            <button type="button" className={`${btnContorno} w-full`} onClick={() => onAgregar(limpia)}>
              <Mas size={20} aria-hidden="true" />Agregar {formatoPlaca(limpia)}
            </button>
          )}
        </div>
      ) : (
        <ul className="flex flex-col gap-3" aria-label={`Documentos de ${nombre}`}>
          {visibles.map((d) => <ItemParada key={d.itemId} item={d} puedeMarcar={puedeMarcar} onMarcar={(m) => onMarcar(d, m)} />)}
        </ul>
      )}

      {p.extras.length > 0 && (
        <section aria-labelledby="agregados-titulo" className="space-y-3">
          <h3 id="agregados-titulo" className={`mx-0 mt-0 text-lg font-bold ${T_TITULO}`}>Agregados en esta parada · {p.extras.length}</h3>
          <ul className="flex flex-col gap-3">{p.extras.map((x) => <FilaExtra key={x.clave} extra={x} ref={filaExtra(x.clave)} />)}</ul>
        </section>
      )}

      {puedeMarcar && (
        <>
          <button ref={agregar} type="button" className={btnFila} onClick={() => onAgregar()}>
            <Mas size={20} aria-hidden="true" className="shrink-0" />Agregar uno que no está en la lista
          </button>
          <PieFijo>
            {aviso && (
              <InlineAlert tono="warn"><p className="mx-0 mt-0 text-base">{aviso}</p></InlineAlert>
            )}
            <p className={`mx-0 mt-0 text-base font-semibold ${T_PRIMARIO}`}>{quedan === 0 ? 'Todos marcados.' : quedan === 1 ? 'Falta 1 por marcar.' : `Faltan ${quedan} por marcar.`}</p>
            <button ref={continuar} type="button" className={btnPrimarioAncho} onClick={alContinuar}>Continuar al cierre</button>
          </PieFijo>
        </>
      )}

      {faltan && (
        <ModalFaltan faltan={faltan} total={p.total} restoreFocusRef={continuar}
          sinRecogidos={!p.todos.some((d) => d.estado === 'recogido') && p.extras.every((x) => x.resultado === 'duplicado')}
          onVolver={() => setFaltan(null)} onSeguir={() => { setFaltan(null); onCerrar(true); }} />
      )}
    </section>
  );
}

/** §4.3: ¿No estaban los N que faltan? Con «Sí…» se cierra con `pendientesComoNoEstaba = true`. */
function ModalFaltan({ faltan, total, sinRecogidos, restoreFocusRef, onVolver, onSeguir }: {
  faltan: DocumentoVista[]; total: number; sinRecogidos: boolean; restoreFocusRef: RefObject<HTMLButtonElement>; onVolver: () => void; onSeguir: () => void;
}) {
  const visibles = faltan.slice(0, 4).map((d) => formatoPlaca(d.placa));
  const resto = faltan.length - visibles.length;
  const uno = faltan.length === 1;
  // S5: sin nada recogido la parada se cierra sin firma (con un solo documento se dice con su placa).
  const ninguno = sinRecogidos && !uno;
  const titulo = ninguno ? '¿No estaba ninguno?' : uno ? `¿No estaba ${visibles[0]}?` : `¿No estaban los ${faltan.length} que faltan?`;
  const texto = ninguno
    ? `Si sigue, los ${total} vuelven a pendientes. La parada se cierra sin firma.`
    : uno ? `Si sigue, queda como «No estaba» y vuelve a pendientes para otra recogida.${sinRecogidos ? ' La parada se cierra sin firma.' : ''}`
      : `Si sigue, quedan como «No estaba» y vuelven a pendientes para otra recogida: ${resto > 0 ? `${visibles.join(', ')} y ${resto} más` : lista(visibles)}.`;
  return (
    <FlitModal title={titulo} onClose={onVolver} restoreFocusRef={restoreFocusRef}>
      <div className="space-y-4">
        <p className={`mx-0 mt-0 text-base ${T_PRIMARIO}`}>{texto}</p>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" className={btnContorno} onClick={onVolver}>Volver a marcar</button>
          <button type="button" className={`${btnPrimarioAncho} sm:w-auto`} onClick={onSeguir}>
            {ninguno ? 'Sí, no estaba ninguno' : uno ? 'Sí, no estaba' : 'Sí, no estaban'}
          </button>
        </div>
      </div>
    </FlitModal>
  );
}
