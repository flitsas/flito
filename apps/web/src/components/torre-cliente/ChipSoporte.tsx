// Chip de un soporte en «Mis trámites» (Épica #14682, PR3; UX §2): botón con contorno y tinta azul del kit +
// `nube-bajar` 14 px. Mientras descarga: girador, `disabled` y `aria-busy`, sin cambio de ancho. El pedido, el toast y
// el 404 los resuelve quien lo monta (`alDescargar`), porque un 404 obliga a re-pedir la lista.
import { useState } from 'react';
import type { TramiteTorreCliente } from '@operaciones/shared-types';
import { Icono } from '../flit/kit/Icono';
import { placaDe, type ChipDeFila } from './soportesTorreCliente';

export default function ChipSoporte({ fila, chip, alDescargar }: {
  fila: TramiteTorreCliente; chip: ChipDeFila; alDescargar: (fila: TramiteTorreCliente, chip: ChipDeFila) => Promise<void>;
}) {
  const [descargando, setDescargando] = useState(false);
  const etiqueta = `Descargar ${chip.def.larga} de ${placaDe(fila)}${chip.s.heredadoDeIdFlit ? `, compartido con el radicado ${chip.s.heredadoDeIdFlit}` : ''}`;
  const descargar = () => {
    if (descargando) return;
    setDescargando(true);
    void alDescargar(fila, chip).finally(() => setDescargando(false));
  };
  return (
    <button type="button" data-testid="chip-soporte" data-tono="info" aria-label={etiqueta} title={etiqueta}
      disabled={descargando} aria-busy={descargando || undefined} onClick={descargar}
      className="kit-etiqueta kit-etiqueta--icono h-11 cursor-pointer whitespace-nowrap text-[color:var(--flit-blue-text)] transition-colors hover:bg-[var(--flit-bg-hover)] hover:underline hover:underline-offset-[3px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-action)] disabled:cursor-wait md:h-8">
      <Icono nombre={descargando ? 'girador' : 'nube-bajar'} size={14} className={descargando ? 'animate-spin' : undefined} />
      {chip.rotulo}
    </button>
  );
}
