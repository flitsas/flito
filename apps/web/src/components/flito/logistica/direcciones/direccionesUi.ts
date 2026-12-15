// Épica #15021 (B4-UI) — libreta de direcciones de entrega: funciones, orden y copy (UX
// `docs/ux/logistica-direcciones-15021.md` §5 y §8). Lo comparten la ficha de Clientes (fase 1a), la consola de
// Logística y el selector de los modales (fase 2).
//
// Regla 16 / UX §3: `contactoNombre` y `contactoTelefono` son datos personales. Ningún texto de aquí los lleva: los
// toasts nombran solo el alias, y ninguna oración termina en el nombre de la compañía (evita el «S.A..» del §8).
import { PATRON_TELEFONO_DIRECCION, TOPE_DIRECCIONES_ACTIVAS, type DireccionClienteDto } from '@operaciones/shared-types';

/** Funciones del catálogo (decisión 19: `admin` y el rol de proveedor de logística). */
export const FN_DIRECCIONES = {
  ver: 'logistica.direcciones.ver',
  gestionar: 'logistica.direcciones.gestionar',
} as const;

/** Primero la predeterminada; después, el alias por orden alfabético (UX §5). */
export function ordenarDirecciones(xs: readonly DireccionClienteDto[]): DireccionClienteDto[] {
  return [...xs].sort((a, b) =>
    a.predeterminada === b.predeterminada ? a.alias.localeCompare(b.alias, 'es') : a.predeterminada ? -1 : 1);
}

/** Teléfono del contacto válido: vacío, o solo `0-9 + ( ) - .` y espacios con al menos un dígito (mismo filtro que el API). */
export const telefonoValido = (v: string): boolean => {
  const t = v.trim();
  return t === '' || (PATRON_TELEFONO_DIRECCION.test(t) && /\d/.test(t));
};

/** La línea de contacto de la lista (y del resumen del selector). Dato personal: solo se pinta, nunca se anuncia. */
export function textoContacto(d: Pick<DireccionClienteDto, 'contactoNombre' | 'contactoTelefono'>): string {
  const partes = [d.contactoNombre, d.contactoTelefono].filter((x): x is string => !!x);
  return partes.length ? `Contacto: ${partes.join(' · ')}` : 'Sin contacto';
}

export const COPY_DIRECCIONES = {
  cargando: (cia: string) => `Cargando las direcciones de ${cia}`,
  errorCarga: 'No pudimos cargar las direcciones de entrega. Revise su conexión e inténtelo de nuevo.',
  arriba: 'La predeterminada viene elegida al programar una entrega; las demás se eligen en la lista.',
  vacio: (cia: string) => `${cia} todavía no tiene direcciones de entrega.`,
  vacioDetalle: 'Agregue la primera: vendrá elegida al programar una entrega. Mientras no haya ninguna, se propone la dirección de su ficha.',
  vacioDetalleSoloVer: 'Mientras no haya ninguna, al programar una entrega se propone la dirección de su ficha.',
  /** ADR-0065, R41: la lee el proveedor de una compañía con la logística apagada. */
  soloLectura: 'La logística de esta compañía está apagada: puede ver sus direcciones, pero no cambiarlas.',
  topeTitulo: (cia: string) => `${cia} tiene ${TOPE_DIRECCIONES_ACTIVAS} direcciones guardadas, el máximo.`,
  topeDetalle: 'Para agregar otra, desactive una que ya no use. Las entregas que ya salieron no cambian.',
  pie: (n: number) => `${n} de ${TOPE_DIRECCIONES_ACTIVAS} direcciones`,
  lista: (cia: string) => `Direcciones de entrega de ${cia}`,
  // Formulario
  tituloNueva: (cia: string) => `Nueva dirección de ${cia}`,
  tituloEditar: (alias: string) => `Editar «${alias}»`,
  ayudaAlias: 'Así la reconoce en la lista y al programar una entrega. No se repite en la compañía.',
  notaPersonal: 'El contacto solo lo ven Operaciones, el proveedor de la compañía y el mensajero que lleva la entrega.',
  ayudaPredeterminada: (actual: string | null) =>
    `Viene elegida al programar una entrega.${actual ? ` Reemplaza a «${actual}».` : ''}`,
  notaEditar: 'Los cambios valen para las entregas que se programen desde ahora. Las ya programadas conservan la dirección con la que salieron.',
  faltaAlias: 'Escriba el alias.',
  faltaDireccion: 'Escriba la dirección.',
  faltaMunicipio: 'Escriba el municipio.',
  /** No está en el §8: es el mensaje del API (`flito-logistica-direcciones.validacion.ts`), para que cliente y servidor digan lo mismo. */
  telefonoInvalido: 'El teléfono solo admite números, espacios y los signos + ( ) - .',
  aliasRepetido: (alias: string) =>
    `Ya existe una dirección con el alias «${alias}». Cambie el alias o edite la que ya está en la lista.`,
  topeAlGuardar: (cia: string) =>
    `${cia} ya tiene ${TOPE_DIRECCIONES_ACTIVAS} direcciones guardadas, el máximo. Desactive una que ya no use para agregar otra.`,
  // Desactivar
  tituloDesactivar: (alias: string) => `Desactivar «${alias}»`,
  textoDesactivar: 'Si la desactiva, deja de aparecer al programar entregas; las que ya salieron con ella conservan su copia. No se puede deshacer: si la vuelve a necesitar, agréguela de nuevo.',
  avisoPredeterminada: 'Es la predeterminada.',
  avisoPredeterminadaDetalle: (cia: string) => `${cia} queda sin predeterminada hasta que marque otra.`,
  // Toasts: solo el alias (UX §3).
  okAgregada: (alias: string) => `Dirección «${alias}» agregada.`,
  okEditada: (alias: string) => `Cambios guardados en «${alias}».`,
  okPredeterminada: (alias: string) => `Ahora «${alias}» es la predeterminada.`,
  okDesactivada: (alias: string) => `Dirección «${alias}» desactivada.`,
  errorGuardar: 'No pudimos guardar la dirección. Revise su conexión e inténtelo de nuevo.',
  errorPredeterminada: (alias: string) => `No pudimos marcar «${alias}» como predeterminada. Inténtelo de nuevo.`,
  errorDesactivar: (alias: string) => `No pudimos desactivar «${alias}». Inténtelo de nuevo.`,
  noEncontrada: 'Esa dirección ya no está. Recargamos la lista.',
  // Selector de los modales (UX §6 y §8)
  selectorCargando: (cia: string) => `Cargando las direcciones guardadas de ${cia}`,
  selectorErrorCarga: 'No pudimos cargar las direcciones guardadas.',
  selectorErrorDetalle: 'Mientras tanto puede escribir la dirección o seguir sin dirección.',
  selectorElegir: 'Elija una dirección guardada, o cambie a «Otra dirección» o «Sin dirección».',
  selectorDeLaFicha: 'Tomada de la ficha de la compañía.',
  selectorSinGuardar: 'Si no la guarda, vale solo para esta entrega.',
  selectorPrimera: (cia: string) => `${cia} aún no tiene direcciones guardadas: si la guarda, la próxima vez viene elegida.`,
  selectorLlena: (cia: string) =>
    `${cia} ya tiene ${TOPE_DIRECCIONES_ACTIVAS} direcciones guardadas, el máximo. Esta vale solo para esta entrega.`,
  selectorAyudaAlias: 'Así la encuentra la próxima vez. No se repite en la compañía.',
  selectorFaltaAlias: 'Escriba un alias para guardarla, o desmarque «Guardar para la próxima».',
  selectorAliasRepetido: (alias: string) =>
    `Ya existe una dirección guardada con el alias «${alias}». Cambie el alias o desmarque «Guardar para la próxima».`,
  selectorTope: `Ya hay ${TOPE_DIRECCIONES_ACTIVAS} direcciones guardadas. Desmarque «Guardar para la próxima» para programar con esta dirección.`,
  selectorSinDireccion: 'La entrega sale sin dirección: el mensajero confirma con la compañía dónde entregar. No hace falta para seguir.',
  /** Cola del toast de éxito del modal: solo el alias, nunca la dirección, el contacto ni el teléfono (regla 14). */
  toastGuardada: (alias: string) => `«${alias}» quedó guardada en las direcciones de la compañía.`,
  // Pestaña de la consola (UX §8)
  consola: 'Las direcciones de cada compañía. Se eligen al programar una entrega o una salida por paquetería: la predeterminada viene elegida.',
  consolaProveedor: 'Las direcciones de sus compañías. Se eligen al programar una entrega: la predeterminada viene elegida.',
} as const;

/** Ids de toast: uno de éxito y uno de error, para que se reemplacen en vez de apilarse. */
export const TOAST_DIRECCIONES = { ok: 'direcciones-entrega', error: 'direcciones-entrega-error' } as const;
