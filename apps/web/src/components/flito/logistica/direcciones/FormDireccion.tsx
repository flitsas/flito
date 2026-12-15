// Épica #15021 (B4-UI) — formulario de una dirección de la libreta (UX `docs/ux/logistica-direcciones-15021.md` §5).
// Se abre DENTRO de la tarjeta de la libreta, reemplazándola: en Clientes la libreta ya vive en un modal y nunca se
// abre un modal sobre otro. Alta: `POST …/companias/:companiaId`; edición: `PATCH /:id` con solo lo que cambió.
//
// Estados: default · inválido · guardando (campos deshabilitados, «Guardando…») · 409 alias (error en Alias y foco en
// él DESPUÉS del render que lo rehabilita: `focus()` sobre un input `disabled` no hace nada) · 409 tope (aviso en la
// tarjeta, lo escrito se conserva) · 404 (lo resuelve la libreta: toast y recarga) · otro fallo (toast, lo escrito se
// conserva). Contacto y teléfono son datos personales: viajan en el body y no salen en ningún toast ni aviso.
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  LARGO_DIRECCION_CLIENTE as L,
  type DireccionClienteCambios,
  type DireccionClienteCuerpo,
  type DireccionClienteDto,
} from '@operaciones/shared-types';
import InlineAlert from '../../../flit/InlineAlert';
import { toastError } from '../../../flit/ToastFlito';
import { flitBtnPrimary, flitBtnSecondary } from '../../../flit/flitPageKit';
import { direccionesApi, esAliasRepetido, esDireccionNoEncontrada, esSoloLectura, esTopeDirecciones } from './direccionesApi';
import { COPY_DIRECCIONES as C, TOAST_DIRECCIONES, telefonoValido } from './direccionesUi';
import { Botonera, TINTA_1, TINTA_2 } from '../hoy/piezasHoy';
import { AYUDA_CAMPO as AYUDA, Campo, Casilla } from '../piezasTramos';

interface Valores {
  alias: string; direccion: string; municipio: string; indicaciones: string; contactoNombre: string; contactoTelefono: string;
  predeterminada: boolean;
}

const valoresDe = (d: DireccionClienteDto): Valores => ({
  alias: d.alias, direccion: d.direccion, municipio: d.municipio, indicaciones: d.indicaciones ?? '',
  contactoNombre: d.contactoNombre ?? '', contactoTelefono: d.contactoTelefono ?? '', predeterminada: d.predeterminada,
});

/** Opcional recortado: `''` → `null` (el API vacía el campo con `null`). */
const opcional = (s: string): string | null => s.trim() || null;

/** Cuerpo del alta: los opcionales vacíos no viajan. */
function cuerpoAlta(v: Valores): DireccionClienteCuerpo {
  const cuerpo: DireccionClienteCuerpo = {
    alias: v.alias.trim(), direccion: v.direccion.trim(), municipio: v.municipio.trim(), predeterminada: v.predeterminada,
  };
  const indicaciones = opcional(v.indicaciones);
  const contactoNombre = opcional(v.contactoNombre);
  const contactoTelefono = opcional(v.contactoTelefono);
  if (indicaciones) cuerpo.indicaciones = indicaciones;
  if (contactoNombre) cuerpo.contactoNombre = contactoNombre;
  if (contactoTelefono) cuerpo.contactoTelefono = contactoTelefono;
  return cuerpo;
}

/** `PATCH`: solo lo que cambió. La predeterminada solo se marca (se desmarca marcando otra, UX §4). */
function cambiosDe(d: DireccionClienteDto, v: Valores): DireccionClienteCambios {
  const c: DireccionClienteCambios = {};
  if (v.alias.trim() !== d.alias) c.alias = v.alias.trim();
  if (v.direccion.trim() !== d.direccion) c.direccion = v.direccion.trim();
  if (v.municipio.trim() !== d.municipio) c.municipio = v.municipio.trim();
  if (opcional(v.indicaciones) !== d.indicaciones) c.indicaciones = opcional(v.indicaciones);
  if (opcional(v.contactoNombre) !== d.contactoNombre) c.contactoNombre = opcional(v.contactoNombre);
  if (opcional(v.contactoTelefono) !== d.contactoTelefono) c.contactoTelefono = opcional(v.contactoTelefono);
  if (v.predeterminada && !d.predeterminada) c.predeterminada = true;
  return c;
}

export default function FormDireccion({
  companiaId, companiaNombre, editando, predeterminadaActual, otras, onCancelar, onGuardada, onNoEncontrada, onTope, onSoloLectura,
}: {
  companiaId: number;
  companiaNombre: string;
  /** La dirección que se edita; sin ella es un alta. */
  editando: DireccionClienteDto | null;
  /** Alias de la predeterminada actual, si hay y no es esta. */
  predeterminadaActual: string | null;
  /** Las demás activas: dan la grafía del alias que choca en el 409. */
  otras: readonly DireccionClienteDto[];
  onCancelar: () => void;
  onGuardada: (d: DireccionClienteDto, nueva: boolean) => void;
  /** 404: ya no está activa (la desactivó otra persona). */
  onNoEncontrada: () => void;
  /** 409 de tope: la libreta se relee para mostrar el máximo al volver. */
  onTope: () => void;
  /** 403: apagaron la logística de la compañía con el formulario abierto (ADR-0065, R41). */
  onSoloLectura: () => void;
}) {
  // D7: en el alta, la casilla viene marcada solo si la compañía no tiene predeterminada.
  const [v, setV] = useState<Valores>(() => (editando ? valoresDe(editando) : {
    alias: '', direccion: '', municipio: '', indicaciones: '', contactoNombre: '', contactoTelefono: '',
    predeterminada: !predeterminadaActual,
  }));
  const [intento, setIntento] = useState(false);
  const [errorAlias, setErrorAlias] = useState<string | undefined>();
  const [errorTope, setErrorTope] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [enfocar, setEnfocar] = useState<'invalido' | 'alias' | null>(null);
  const tituloRef = useRef<HTMLHeadingElement>(null);
  const aliasRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const idTitulo = useId();

  // Al abrir, el foco va al título (patrón de `DrFlitSoporte`).
  useEffect(() => { tituloRef.current?.focus({ preventScroll: true }); }, []);
  // El foco pendiente se aplica cuando los campos ya están habilitados (después del render que los rehabilita).
  useEffect(() => {
    if (!enfocar || guardando) return;
    if (enfocar === 'alias') aliasRef.current?.focus();
    else formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    setEnfocar(null);
  }, [enfocar, guardando]);

  const set = <K extends keyof Valores>(k: K, x: Valores[K]) => {
    setV((s) => ({ ...s, [k]: x }));
    if (k === 'alias') setErrorAlias(undefined);
  };
  const err = {
    alias: (intento && !v.alias.trim() ? C.faltaAlias : undefined) ?? errorAlias,
    direccion: intento && !v.direccion.trim() ? C.faltaDireccion : undefined,
    municipio: intento && !v.municipio.trim() ? C.faltaMunicipio : undefined,
    telefono: intento && !telefonoValido(v.contactoTelefono) ? C.telefonoInvalido : undefined,
  };

  const guardar = async (e: FormEvent) => {
    e.preventDefault();
    if (guardando) return;
    setIntento(true);
    if (!v.alias.trim() || !v.direccion.trim() || !v.municipio.trim() || !telefonoValido(v.contactoTelefono)) {
      setEnfocar('invalido');
      return;
    }
    let cambios: DireccionClienteCambios | null = null;
    if (editando) {
      cambios = cambiosDe(editando, v);
      // Nada que guardar: el API exige al menos un campo. Se vuelve a la lista sin pedir nada.
      if (Object.keys(cambios).length === 0) { onCancelar(); return; }
    }
    setGuardando(true);
    setErrorTope(false);
    try {
      const d = editando && cambios
        ? await direccionesApi.editar(editando.id, cambios)
        : await direccionesApi.crear(companiaId, cuerpoAlta(v));
      onGuardada(d, !editando);
    } catch (fallo) {
      setGuardando(false);
      if (esAliasRepetido(fallo)) {
        const escrito = v.alias.trim();
        const choca = otras.find((d) => d.alias.toLocaleLowerCase('es') === escrito.toLocaleLowerCase('es'));
        setErrorAlias(C.aliasRepetido(choca?.alias ?? escrito));
        setEnfocar('alias');
      } else if (esTopeDirecciones(fallo)) {
        setErrorTope(true);
        onTope();
      } else if (esDireccionNoEncontrada(fallo)) {
        onNoEncontrada();
      } else if (esSoloLectura(fallo)) {
        onSoloLectura();
      } else {
        toastError(C.errorGuardar, undefined, { id: TOAST_DIRECCIONES.error });
      }
    }
  };

  return (
    <form ref={formRef} noValidate onSubmit={(e) => { void guardar(e); }} aria-labelledby={idTitulo}>
      <h3 id={idTitulo} ref={tituloRef} tabIndex={-1} className={`flit-focus m-0 rounded-md text-base font-semibold ${TINTA_1}`}>
        {editando ? C.tituloEditar(editando.alias) : C.tituloNueva(companiaNombre)}
      </h3>
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Campo label="Alias" obligatorio maxLength={L.alias} valor={v.alias} onCambio={(x) => set('alias', x)} disabled={guardando}
          inputRef={aliasRef} error={err.alias} placeholder="Ej.: Sede principal, Bodega Norte" ayuda={C.ayudaAlias} />
        <div aria-hidden="true" className="hidden sm:block" />
        <Campo label="Dirección" obligatorio maxLength={L.direccion} valor={v.direccion} onCambio={(x) => set('direccion', x)}
          disabled={guardando} error={err.direccion} />
        <Campo label="Municipio" obligatorio maxLength={L.municipio} valor={v.municipio} onCambio={(x) => set('municipio', x)}
          disabled={guardando} error={err.municipio} />
        <Campo className="sm:col-span-2" label="Indicaciones" opcional maxLength={L.indicaciones} valor={v.indicaciones}
          disabled={guardando} placeholder="Ej.: recepción del piso 5, preguntar por Contabilidad" onCambio={(x) => set('indicaciones', x)} />
        <Campo label="Contacto" opcional maxLength={L.contactoNombre} valor={v.contactoNombre}
          onCambio={(x) => set('contactoNombre', x)} disabled={guardando} />
        <Campo label="Teléfono del contacto" opcional inputMode="tel" maxLength={L.contactoTelefono} valor={v.contactoTelefono}
          disabled={guardando} error={err.telefono} onCambio={(x) => set('contactoTelefono', x)} />
        <p className={`${AYUDA} !mt-0 sm:col-span-2`}>{C.notaPersonal}</p>
        {!editando?.predeterminada && (
          <div className="sm:col-span-2">
            <Casilla checked={v.predeterminada} onCambio={(x) => set('predeterminada', x)} disabled={guardando}
              titulo="Usar como predeterminada" ayuda={C.ayudaPredeterminada(predeterminadaActual)} />
          </div>
        )}
      </div>
      {editando && <p className={`mb-0 mt-3 text-sm ${TINTA_2}`}>{C.notaEditar}</p>}
      {errorTope && (
        <div className="mt-3">
          <InlineAlert tono="warn"><p className="m-0">{C.topeAlGuardar(companiaNombre)}</p></InlineAlert>
        </div>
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
