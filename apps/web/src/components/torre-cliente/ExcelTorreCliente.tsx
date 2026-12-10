// «Descargar Excel» de la torre pública (Épica #14682, B3; UX §4.7, §5.4 y §9.2): el de la página (libro completo
// del rango vigente) y el del panel de detalle (el corte de la cifra). Las dos son la primaria de su superficie.
//
// Mientras se prepara: deshabilitado, `aria-busy` y «Preparando Excel…» (girador del kit). Éxito: toast breve
// cerrable. Error: toast cerrable con el copy de `mensajeErrorExcelTorreCliente`, nunca el cuerpo crudo del API.
// Un pedido a la vez; el toast lleva id fijo por superficie (un toast por acción).
import { useCallback, useRef, useState } from 'react';
import GradientButton from '../flit/GradientButton';
import { Icono } from '../flit/kit/Icono';
import { toastError, toastOk } from '../flit/ToastFlito';
import { mensajeErrorExcelTorreCliente } from '../../lib/torreClientePublica';

/** Lanza una descarga con su toast de éxito o de error. `preparando` cubre el pedido entero. */
export function useDescargaExcelTorre(idToast: string) {
  const [preparando, setPreparando] = useState(false);
  const enCurso = useRef(false);
  const descargar = useCallback(async function correr(pedir: () => Promise<unknown>, exito: string): Promise<void> {
    if (enCurso.current) return;
    enCurso.current = true;
    setPreparando(true);
    try {
      await pedir();
      toastOk(exito, { id: idToast });
    } catch (e) {
      const { mensaje, reintentable } = mensajeErrorExcelTorreCliente(e);
      toastError(mensaje, reintentable ? () => { void correr(pedir, exito); } : undefined, { id: idToast });
    } finally {
      enCurso.current = false;
      setPreparando(false);
    }
  }, [idToast]);
  return { preparando, descargar };
}

/** El botón: primario del kit a la altura de su barra (la de «Buscar» en el panel), con el ícono y el girador. */
export function BotonExcelTorre({ preparando, disabled, title, onClick, className = '', testId }: {
  preparando: boolean; disabled?: boolean; title?: string; onClick: () => void; className?: string; testId: string;
}) {
  return (
    <GradientButton type="button" ocupado={preparando} disabled={disabled} title={title} onClick={onClick}
      className={`h-10 ${className}`} data-testid={testId}>
      {!preparando && <Icono nombre="nube-bajar" size={18} />}
      {preparando ? 'Preparando Excel…' : 'Descargar Excel'}
    </GradientButton>
  );
}
