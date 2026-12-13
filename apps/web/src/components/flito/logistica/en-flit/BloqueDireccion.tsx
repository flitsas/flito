// Épica #15021, B3U-b — «Dirección de entrega» de programar y de la paquetería (UX §8, §9 y §16; AC6).
// «Escribir la dirección» (prellenada con la dirección y el municipio de la ficha de la compañía) o «Sin dirección por
// ahora». Envía el contrato de B4 tal cual, sin redefinirlo: `{ libre: DireccionEntregaLibre, guardar: false }` o `null`;
// el contacto y su teléfono van en sus campos de `libre`, nunca dentro del texto de la dirección.
//
// Interfaz reemplazable (B4-UI lo cambia por `SelectorDireccion`, con «Una guardada» y «Guardar para la próxima»): el
// modal solo le pasa `value: DireccionEntregaCuerpo`, `onChange` y `ficha`, más `intento`, `disabled` y el error del
// servidor; su validez la decide `validarDireccion` (`lib/tramos.ts`), que ya entiende las tres formas del contrato.
import { useId, useState } from 'react';
import { LARGO_DIRECCION_CLIENTE, type DireccionEntregaCuerpo, type DireccionFichaDto } from '@operaciones/shared-types';
import {
  DIRECCION_VACIA, cuerpoDeEscrita, escritaDe, validarDireccion, type CampoDireccion, type DireccionEscrita,
} from '../../../../lib/tramos';
import { ROTULO, TINTA_2 } from '../hoy/piezasHoy';
import { AYUDA_CAMPO, Campo, ERROR_CAMPO, Opcion } from '../piezasTramos';

export default function BloqueDireccion({ value, onChange, ficha, intento, disabled, errorServidor }: {
  value: DireccionEntregaCuerpo;
  onChange: (valor: DireccionEntregaCuerpo) => void;
  /** La dirección de la ficha de la compañía (`GrupoEnFlitDto.direccionFicha`). */
  ficha: DireccionFichaDto;
  /** Ya se intentó confirmar: se pintan los errores. */
  intento: boolean;
  disabled?: boolean;
  /** 422 de dirección o 400 con `campo` de la dirección (copy de `lib/tramos.ts`). */
  errorServidor?: string | null;
}) {
  const id = useId();
  // Lo escrito se conserva al pasar por «Sin dirección por ahora» y volver.
  const [escrita, setEscrita] = useState<DireccionEscrita>(() => (value && 'libre' in value
    ? escritaDe(value)
    : { ...DIRECCION_VACIA, municipio: ficha.municipio?.trim() ?? '' }));
  const escribir = value !== null;
  const errores = intento ? validarDireccion(value) : {};
  const deLaFicha = !!ficha.direccion?.trim();
  const cambiar = (k: CampoDireccion, v: string) => {
    const e = { ...escrita, [k]: v };
    setEscrita(e);
    onChange(cuerpoDeEscrita(e));
  };
  const campo = (k: CampoDireccion) => ({
    valor: escrita[k], disabled, onCambio: (v: string) => cambiar(k, v), error: errores[k],
  });
  return (
    <fieldset className="m-0 mt-4 min-w-0 border-0 p-0" aria-describedby={errorServidor ? `${id}-error` : undefined}>
      <legend className={`${ROTULO} p-0`}>Dirección de entrega</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <Opcion name={`${id}-modo`} checked={escribir} disabled={disabled} titulo="Escribir la dirección"
          onElegir={() => onChange(cuerpoDeEscrita(escrita))} />
        <Opcion name={`${id}-modo`} checked={!escribir} disabled={disabled} titulo="Sin dirección por ahora"
          onElegir={() => onChange(null)} />
      </div>
      {escribir ? (
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Campo label="Dirección" obligatorio maxLength={LARGO_DIRECCION_CLIENTE.direccion} autoComplete="street-address" {...campo('direccion')} />
          <Campo label="Municipio" obligatorio maxLength={LARGO_DIRECCION_CLIENTE.municipio} {...campo('municipio')} />
          <Campo className="sm:col-span-2" label="Indicaciones" opcional maxLength={LARGO_DIRECCION_CLIENTE.indicaciones}
            placeholder="Ej.: recepción del piso 5, preguntar por Contabilidad" {...campo('indicaciones')} />
          <Campo label="Contacto" opcional maxLength={LARGO_DIRECCION_CLIENTE.contactoNombre} {...campo('contactoNombre')} />
          <Campo label="Teléfono del contacto" opcional inputMode="tel" maxLength={LARGO_DIRECCION_CLIENTE.contactoTelefono}
            {...campo('contactoTelefono')} />
          {deLaFicha && (
            <p className={`${AYUDA_CAMPO} !mt-0 sm:col-span-2`}>Tomada de la ficha de la compañía. Si la cambia aquí, vale solo para esta entrega.</p>
          )}
        </div>
      ) : (
        <p className={`mb-0 mt-2 text-sm ${TINTA_2}`}>
          La entrega sale sin dirección: el mensajero confirma con la compañía dónde entregar. No hace falta para seguir.
        </p>
      )}
      {errorServidor && <p id={`${id}-error`} className={ERROR_CAMPO}>{errorServidor}</p>}
    </fieldset>
  );
}
