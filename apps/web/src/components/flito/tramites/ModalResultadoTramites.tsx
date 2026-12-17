// FLITO — Trámites: resultado de las acciones en lote (solicitar SOAT/impuestos/ambos). Épica #14782: «Entregar» se
// retiró (FLITO arma el lote para FLIT 2, que es quien entrega), y con él la rama `entrega`.
// Movido desde `pages/FlitoTramites.tsx` al partirla (rediseño UI Kit 2026, Épica #14560).

import type { ReactNode } from 'react';
import FlitModal from '../../flit/FlitModal';
import GradientButton from '../../flit/GradientButton';
import type { ChipTone } from '../../flit/StatusChip';
import type { ResImpuestos, ResSoat, Resultado } from './tiposTramites';

// Punto del manual por tono (relleno, no texto).
const TONO_COLOR: Record<ChipTone, string> = {
  success: 'var(--kit-verde)', active: 'var(--kit-azul)', warning: 'var(--kit-naranja)',
  danger: 'var(--kit-rojo)', draft: 'var(--color-text-tertiary)', neutral: 'var(--color-text-tertiary)',
};

function Linea({ tono, children }: { tono: ChipTone; children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 text-sm">
      <span aria-hidden="true" className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ background: TONO_COLOR[tono] }} />
      <span>{children}</span>
    </p>
  );
}

/** Bug #15126: frase propia (no la de «no vigente»): el trámite está vivo, pero solo se solicita con el trámite Asignado. */
function FueraDeAsignado({ n }: { n?: number }) {
  if (!n) return null;
  return (
    <Linea tono="warning">
      {n} no se solicitaron porque su trámite ya no está en Asignado: solo se solicita con el trámite Asignado.
      Si falta el comprobante, regístralo manualmente desde el detalle del trámite.
    </Linea>
  );
}

/** Épica #14707 §6 (lote parcial): la segunda frase, la misma en SOAT, impuestos y entrega. */
function NoVigentes({ n, verbo = 'no se enviaron' }: { n?: number; verbo?: string }) {
  if (!n) return null;
  return <Linea tono="warning">{n} {verbo} porque su trámite se anuló o se revocó en FLIT.</Linea>;
}

function DetalleSoat({ r }: { r: ResSoat }) {
  const vacio = !r.enviados && !r.yaEnviados && !r.autogestionados && !r.sinRegistro && !r.fueraDeAsignado;
  return (
    <div className="space-y-1.5">
      {r.enviados > 0 && <Linea tono="success">{r.enviados} SOAT enviado(s): pasan a «En adquisición».</Linea>}
      {r.yaEnviados > 0 && <Linea tono="neutral">{r.yaEnviados} ya solicitados o pagados: no se reenvían.</Linea>}
      {r.autogestionados > 0 && <Linea tono="neutral">{r.autogestionados} no llevan SOAT: su compañía lo autogestiona.</Linea>}
      {r.sinRegistro > 0 && <Linea tono="neutral">{r.sinRegistro} sin registro de SOAT todavía.</Linea>}
      <NoVigentes n={r.noVigentes} />
      <FueraDeAsignado n={r.fueraDeAsignado} />
      {vacio && <Linea tono="neutral">Ningún trámite tenía SOAT por enviar.</Linea>}
    </div>
  );
}

function DetalleImpuestos({ r }: { r: ResImpuestos }) {
  // Épica #14713: `noEnviables` ya no cuenta las tres condiciones; cada una tiene su línea. `?? 0` por si un API
  // anterior al contrato responde sin ellas (el vacío no debe mentir).
  const noAplica = r.noAplica ?? 0;
  const verificar = r.verificar ?? 0;
  const sinFactura = r.sinFactura ?? 0;
  const vacio = !r.enviados && !r.yaEnviados && !r.noEnviables && !noAplica && !verificar && !sinFactura && !r.fueraDeAsignado;
  return (
    <div className="space-y-1.5">
      {r.enviados > 0 && <Linea tono="success">{r.enviados} impuesto(s) enviado(s): pasan a «Solicitado».</Linea>}
      {r.yaEnviados > 0 && <Linea tono="neutral">{r.yaEnviados} ya solicitados o pagados: no se reenvían.</Linea>}
      {r.noEnviables > 0 && <Linea tono="neutral">{r.noEnviables} no enviables: autogestionados o no están en Pendiente.</Linea>}
      {noAplica > 0 && <Linea tono="neutral">{noAplica} no aplican (moto ≤125 cc o servicio público): no se solicitan.</Linea>}
      {verificar > 0 && <Linea tono="warning">{verificar} por verificar: falta un cilindraje válido de la moto en FLIT.</Linea>}
      {sinFactura > 0 && <Linea tono="warning">{sinFactura} sin factura de venta: se envían cuando FLIT la tenga.</Linea>}
      <NoVigentes n={r.noVigentes} />
      <FueraDeAsignado n={r.fueraDeAsignado} />
      {vacio && <Linea tono="neutral">Ningún trámite tenía impuesto por enviar.</Linea>}
    </div>
  );
}

const TITULO: Record<Resultado['tipo'], string> = {
  soat: 'Resultado de solicitar SOAT', impuestos: 'Resultado de solicitar Impuestos',
  ambos: 'Resultado de solicitar SOAT e Impuestos',
};

const antetitulo = 'mb-1 text-xs font-semibold uppercase tracking-[.03em] text-[color:var(--color-text-tertiary)]';

export default function ModalResultado({ resultado, onCerrar }: { resultado: Resultado; onCerrar: () => void }) {
  return (
    <FlitModal title={TITULO[resultado.tipo]} onClose={onCerrar} wide>
      <div className="space-y-3">
        {resultado.tipo === 'soat' && <DetalleSoat r={resultado.soat} />}
        {resultado.tipo === 'impuestos' && <DetalleImpuestos r={resultado.impuestos} />}
        {resultado.tipo === 'ambos' && (
          <>
            <div><p className={antetitulo}>SOAT</p><DetalleSoat r={resultado.soat} /></div>
            <div><p className={antetitulo}>Impuestos</p><DetalleImpuestos r={resultado.impuestos} /></div>
          </>
        )}
        <GradientButton onClick={onCerrar}>Entendido</GradientButton>
      </div>
    </FlitModal>
  );
}
