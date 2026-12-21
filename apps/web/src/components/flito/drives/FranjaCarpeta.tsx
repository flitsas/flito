// Épica #15149 (UX slim §3.3, decisiones 1, 2 y 7) — Franja de la carpeta actual: dice qué hace el automático AQUÍ.
// Interruptor en positivo «Leer en automático» (encendido = la lee); la API sigue con `excluida`. Excluir hereda a todo
// el subárbol: una hija de una excluida muestra el interruptor bloqueado con el motivo. Al volver a incluir, lo que ya
// estaba se marca como visto (sin OCR). En la raíz no se pinta (no se puede excluir); a más de 2 niveles, solo informa.
import { useId, useState } from 'react';
import type { DriveCarpetaDto, RespuestaExclusionCarpetaDrive } from '@operaciones/shared-types';
import FlitSwitch from '../../flit/FlitSwitch';
import InlineAlert from '../../flit/InlineAlert';
import { toastError, toastOk } from '../../flit/ToastFlito';
import { drivesSecretariasApi } from '../../../lib/drivesSecretariasApi';
import { NIVELES_AUTOMATICO, esNoDisponible } from '../../../lib/drivesSecretarias';

const secundario = { color: 'var(--color-text-secondary)' } as const;

export default function FranjaCarpeta({
  conexionId, pausada, automaticoEncendido, carpeta, nombre, nombreAncestro, puedeGestionar, onCambiada, onNoDisponible,
}: {
  conexionId: string; pausada: boolean; automaticoEncendido: boolean;
  carpeta: DriveCarpetaDto;
  /** Nombre visible de la carpeta actual. */
  nombre: string;
  /** Si la excluye un ancestro: el nombre de la carpeta excluida de arriba (nivel 1). */
  nombreAncestro: string | null;
  puedeGestionar: boolean;
  /** Estado resultante y el texto que ya se mostró en el toast (para el anuncio polite del panel). */
  onCambiada: (r: RespuestaExclusionCarpetaDrive, mensaje: string) => void;
  onNoDisponible: () => void;
}) {
  const idTexto = useId();
  const [ocupado, setOcupado] = useState(false);

  if (carpeta.profundidad === 0) return null;
  if (carpeta.profundidad > NIVELES_AUTOMATICO) {
    return (
      <div data-testid="franja-carpeta">
        <InlineAlert tono="info" vivo={false} titulo="El automático no llega a esta carpeta">
          <p className="m-0">Está a más de 2 niveles de la carpeta raíz. Procesa sus PDF a mano.</p>
        </InlineAlert>
      </div>
    );
  }

  const heredada = carpeta.excluidaPorAncestro;
  const lee = !carpeta.excluida && !heredada;
  // Sin permiso de gestionar: se dice solo la excepción, sin interruptor.
  if (!puedeGestionar && lee) return null;

  const textoHeredada = nombreAncestro
    ? `No se lee en automático porque «${nombreAncestro}» está excluida.`
    : 'No se lee en automático porque una carpeta de arriba está excluida.';
  let texto: string;
  if (heredada) texto = textoHeredada;
  else if (!puedeGestionar) texto = 'Esta carpeta no se lee en automático.';
  else if (pausada) texto = 'La conexión está pausada: reactívala en «Editar» para cambiar el automático.';
  else texto = lee ? 'El automático lee esta carpeta.' : 'El automático no lee esta carpeta ni sus subcarpetas. Puedes procesar sus PDF a mano.';
  if (puedeGestionar && !pausada && !heredada && !automaticoEncendido) texto += ' Aplica cuando enciendas el automático.';

  const cambiar = async (leer: boolean) => {
    const excluir = !leer;
    setOcupado(true);
    try {
      const r = await drivesSecretariasApi.exclusionCarpeta(conexionId, carpeta.id, excluir);
      const mensaje = excluir
        ? `«${nombre}» ya no se lee en automático. Puedes seguir procesándola a mano.`
        : `«${nombre}» vuelve a leerse en automático. Lo que ya estaba se marca como visto.`;
      toastOk(mensaje);
      onCambiada(r, mensaje);
    } catch (e) {
      if (esNoDisponible(e)) onNoDisponible();
      toastError(`No se pudo cambiar el automático de «${nombre}». Inténtalo de nuevo.`, () => void cambiar(leer));
    } finally { setOcupado(false); }
  };

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-[9px] border p-3" style={{ borderColor: 'var(--color-border)' }} data-testid="franja-carpeta">
      {puedeGestionar && (
        <FlitSwitch checked={lee} etiqueta={`Leer ${nombre} en automático`} ocupado={ocupado} deshabilitado={heredada || pausada}
          describedBy={idTexto} testId="switch-leer-carpeta" onToggle={(v) => void cambiar(v)} />
      )}
      <div className="min-w-0 flex-[1_1_16rem]">
        {puedeGestionar && <p className="m-0 text-sm font-semibold" style={{ color: 'var(--color-text-primary)' }} aria-hidden="true">Leer en automático</p>}
        <p id={idTexto} className="m-0 text-xs" style={secundario}>{texto}</p>
      </div>
    </div>
  );
}
