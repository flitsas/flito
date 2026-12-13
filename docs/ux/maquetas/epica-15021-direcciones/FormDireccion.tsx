// Formulario de una dirección guardada (Épica #15021, B4). DESCARTABLE: no es producto.
// Destino: components/flito/logistica/direcciones/FormDireccion.tsx. Se abre DENTRO de la tarjeta de la libreta (la
// reemplaza), nunca como modal: en Clientes la libreta ya vive en un modal. Alta: `POST …/companias/:companiaId`;
// edición: `PATCH /:id`. Largos = columnas de `flito_cliente_direcciones` (§5.4): alias 80, dirección 300, municipio
// 120, indicaciones 300, contacto 150, teléfono 30. 409 = alias repetido en la compañía (sin distinguir mayúsculas).
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { flitBtnPrimary, flitBtnSecondary } from '@/components/flit/flitPageKit';
import { AYUDA, Botonera, Campo, Casilla, TINTA_1, TINTA_2 } from './piezas';
import type { Compania, DireccionCliente } from './mocks';

export interface ValoresDireccion {
  alias: string; direccion: string; municipio: string; indicaciones: string; contactoNombre: string; contactoTelefono: string;
  predeterminada: boolean;
}
export const valoresDe = (d: DireccionCliente): ValoresDireccion => ({
  alias: d.alias, direccion: d.direccion, municipio: d.municipio, indicaciones: d.indicaciones ?? '',
  contactoNombre: d.contactoNombre ?? '', contactoTelefono: d.contactoTelefono ?? '', predeterminada: d.predeterminada,
});

/** 409. Calco del de «Motivos de llegada». Sin el nombre de la compañía: ya está en el título del formulario. */
export const copyAliasRepetido = (alias: string) =>
  `Ya existe una dirección con el alias «${alias}». Cambie el alias o edite la que ya está en la lista.`;

export default function FormDireccion({ cia, editando, inicial, predeterminadaActual, otras, errorAliasInicial, onCancelar, onGuardada }: {
  cia: Compania;
  /** La dirección que se edita; sin ella es un alta. */
  editando: DireccionCliente | null;
  inicial: ValoresDireccion;
  /** Alias de la predeterminada actual (si hay y no es esta). */
  predeterminadaActual: string | null;
  /** Las demás activas de la compañía: la maqueta simula con ellas el 409 del servidor. */
  otras: DireccionCliente[];
  errorAliasInicial?: string;
  onCancelar: () => void;
  onGuardada: (v: ValoresDireccion) => void;
}) {
  const [v, setV] = useState(inicial);
  const [intento, setIntento] = useState(!!errorAliasInicial);
  const [errorAlias, setErrorAlias] = useState(errorAliasInicial);
  const [guardando, setGuardando] = useState(false);
  const titulo = useRef<HTMLHeadingElement>(null);
  const aliasRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!errorAliasInicial) titulo.current?.focus({ preventScroll: true }); }, [errorAliasInicial]);

  const set = (k: keyof ValoresDireccion, x: string | boolean) => {
    setV((s) => ({ ...s, [k]: x }));
    if (k === 'alias') setErrorAlias(undefined);
  };
  const err = {
    alias: (intento && !v.alias.trim() ? 'Escriba el alias.' : undefined) ?? errorAlias,
    direccion: intento && !v.direccion.trim() ? 'Escriba la dirección.' : undefined,
    municipio: intento && !v.municipio.trim() ? 'Escriba el municipio.' : undefined,
  };

  const guardar = (e: FormEvent) => {
    e.preventDefault();
    setIntento(true);
    if (!v.alias.trim() || !v.direccion.trim() || !v.municipio.trim()) {
      window.setTimeout(() => document.querySelector<HTMLElement>('form[data-form-direccion] [aria-invalid="true"]')?.focus(), 0);
      return;
    }
    setGuardando(true);
    window.setTimeout(() => {
      const choca = otras.find((d) => d.alias.toLowerCase() === v.alias.trim().toLowerCase());
      setGuardando(false);
      // El foco va al alias DESPUÉS del render que lo rehabilita: mientras sigue `disabled`, focus() no hace nada.
      if (choca) { setErrorAlias(copyAliasRepetido(choca.alias)); window.setTimeout(() => aliasRef.current?.focus(), 0); return; }
      onGuardada({ ...v, alias: v.alias.trim(), direccion: v.direccion.trim(), municipio: v.municipio.trim() });
    }, 800);
  };

  return (
    <form noValidate onSubmit={guardar} data-form-direccion aria-labelledby="form-direccion-titulo">
      <h3 id="form-direccion-titulo" ref={titulo} tabIndex={-1} className={`flit-focus m-0 rounded-md text-base font-semibold ${TINTA_1}`}>
        {editando ? `Editar «${editando.alias}»` : `Nueva dirección de ${cia.nombre}`}
      </h3>
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Campo label="Alias" obligatorio maxLength={80} valor={v.alias} onCambio={(x) => set('alias', x)} disabled={guardando}
          inputRef={aliasRef} error={err.alias} placeholder="Ej.: Sede principal, Bodega Norte"
          ayuda="Así la reconoce en la lista y al programar una entrega. No se repite en la compañía." />
        <div aria-hidden="true" className="hidden sm:block" />
        <Campo label="Dirección" obligatorio maxLength={300} valor={v.direccion} onCambio={(x) => set('direccion', x)} disabled={guardando}
          error={err.direccion} />
        <Campo label="Municipio" obligatorio maxLength={120} valor={v.municipio} onCambio={(x) => set('municipio', x)} disabled={guardando}
          error={err.municipio} />
        <Campo className="sm:col-span-2" label="Indicaciones" opcional maxLength={300} valor={v.indicaciones} disabled={guardando}
          placeholder="Ej.: recepción del piso 5, preguntar por Contabilidad" onCambio={(x) => set('indicaciones', x)} />
        <Campo label="Contacto" opcional maxLength={150} valor={v.contactoNombre} onCambio={(x) => set('contactoNombre', x)} disabled={guardando} />
        <Campo label="Teléfono del contacto" opcional inputMode="tel" maxLength={30} valor={v.contactoTelefono} disabled={guardando}
          onCambio={(x) => set('contactoTelefono', x)} />
        <p className={`${AYUDA} !mt-0 sm:col-span-2`}>
          El contacto solo lo ven Operaciones, el proveedor de la compañía y el mensajero que lleva la entrega.
        </p>
        {!editando?.predeterminada && (
          <div className="sm:col-span-2">
            <Casilla checked={v.predeterminada} onCambio={(x) => set('predeterminada', x)} disabled={guardando} titulo="Usar como predeterminada"
              ayuda={`Viene elegida al programar una entrega.${predeterminadaActual ? ` Reemplaza a «${predeterminadaActual}».` : ''}`} />
          </div>
        )}
      </div>
      {editando && (
        <p className={`mb-0 mt-3 text-sm ${TINTA_2}`}>
          Los cambios valen para las entregas que se programen desde ahora. Las ya programadas conservan la dirección con la que salieron.
        </p>
      )}
      <Botonera>
        <button type="button" className={`${flitBtnSecondary} w-full sm:w-auto`} disabled={guardando} onClick={onCancelar}>Cancelar</button>
        <button type="submit" className={`${flitBtnPrimary} w-full sm:w-auto`} disabled={guardando} aria-busy={guardando || undefined}>
          {guardando ? 'Guardando…' : editando ? 'Guardar cambios' : 'Guardar dirección'}
        </button>
      </Botonera>
    </form>
  );
}
