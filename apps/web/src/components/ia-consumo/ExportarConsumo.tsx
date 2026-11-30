// Épica #14548, bloque C2 (C2-04) — Exportación CSV del visor de consumo de IA (spec UX «Exportar CSV (C2)»).
// Exporta lo APLICADO (el rango y los filtros de la última búsqueda válida), no lo que se está escribiendo en el panel.
// Descarga con `api.downloadPostNamed` y el guardia del nombre `esNombreDeExport('consumo-ia', …, 'csv')`: un nombre
// con otra forma no se propaga (puede llevar un dato personal) y cae al respaldo. Éxito → toast cerrable; cualquier
// fallo → aviso de página (`AvisoVisible`), que sigue siendo cierto hasta que cambie el filtro.
import { useCallback, useRef, useState } from 'react';
import type { IaExportacionCuerpo, IaVentana } from '@operaciones/shared-types';
import { api, ApiError } from '../../lib/api';
import { avisoDeError, esNombreDeExport, type AvisoExport } from '../flito/ExportarCola';
import { toastOk } from '../flit/ToastFlito';
import { flitBtnSecondary, flitBtnSecondaryStyle } from '../flit/flitPageKit';
import { codigoDeError, errorDeBusqueda, miles } from '../../lib/ia-consumo';

const PREFIJO = 'consumo-ia';
const RUTA = '/ia-consumo/registros/exportar';
const CODIGOS_DE_FILTRO = ['rango_invalido', 'rango_demasiado_amplio', 'fuera_de_ventana', 'datos_invalidos'];

/** Aviso de un fallo de la exportación, con el copy de la spec por caso. */
export function avisoDeExportacion(e: unknown, ventana?: IaVentana): AvisoExport {
  const codigo = codigoDeError(e);
  if (e instanceof ApiError && e.status === 422 && codigo === 'export_demasiado_grande') {
    const tope = (e.rawDetails as { tope?: unknown } | null | undefined)?.tope;
    const cifra = typeof tope === 'number' ? miles(tope) : null;
    return avisoDeError(e, {
      tope: cifra
        ? `El filtro supera las ${cifra} filas que admite una exportación. Acota el rango o los filtros y vuelve a intentarlo.`
        : 'El filtro supera las filas que admite una exportación. Acota el rango o los filtros y vuelve a intentarlo.',
    });
  }
  if (e instanceof ApiError && e.status === 429) {
    return { tono: 'error', reintentable: true, texto: 'Se descargaron demasiados archivos seguidos. Espera un minuto y vuelve a intentarlo.' };
  }
  if (codigo === 'auditoria_no_disponible') {
    return {
      tono: 'error', reintentable: true,
      texto: 'No pudimos registrar el acceso a datos personales, así que no generamos el archivo. Intenta de nuevo en un momento.',
    };
  }
  if (codigo && CODIGOS_DE_FILTRO.includes(codigo)) {
    return { tono: 'error', reintentable: false, texto: errorDeBusqueda(e, ventana).texto };
  }
  return avisoDeError(e, {
    sinPermiso: 'Tu usuario ya no puede exportar el consumo de IA. Pídeselo a un administrador.',
    tiempo: 'No se pudo generar el archivo. Vuelve a intentarlo; si sigue fallando, avisa a soporte.',
    otro: 'No se pudo generar el archivo. Vuelve a intentarlo; si sigue fallando, avisa a soporte.',
  });
}

export interface EstadoExportConsumo {
  ocupado: boolean;
  aviso: AvisoExport | null;
  exportar: () => void;
  descartar: () => void;
}

/**
 * Estado de la descarga con el candado de doble clic en una `ref` (patrón `useExportCola`): el `disabled` llega un
 * commit tarde, la `ref` no. El cuerpo se lee de otra `ref` para exportar lo que hay en pantalla al hacer clic.
 */
export function useExportConsumo(cuerpo: IaExportacionCuerpo | null, ventana?: IaVentana): EstadoExportConsumo {
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<AvisoExport | null>(null);
  const enVuelo = useRef(false);
  const ultimo = useRef(cuerpo);
  ultimo.current = cuerpo;
  const ventanaRef = useRef(ventana);
  ventanaRef.current = ventana;

  const exportar = useCallback(() => {
    const c = ultimo.current;
    if (enVuelo.current || !c) return;
    enVuelo.current = true;
    setOcupado(true);
    setAviso(null);
    api.downloadPostNamed(RUTA, `${PREFIJO}.csv`, c, (nombre) => esNombreDeExport(PREFIJO, nombre, 'csv'))
      .then((nombre) => { toastOk(`Archivo descargado: ${nombre}`); })
      .catch((e) => setAviso(avisoDeExportacion(e, ventanaRef.current)))
      .finally(() => { enVuelo.current = false; setOcupado(false); });
  }, []);

  const descartar = useCallback(() => setAviso(null), []);
  return { ocupado, aviso, exportar, descartar };
}

/** Botón secundario y su nota, para el hueco de acciones de `PageHeaderCard`. A todo el ancho bajo `sm`. */
export function BotonExportarConsumo({ ocupado, deshabilitado, onExportar, maxFilas }: {
  ocupado: boolean;
  /** Sin búsqueda válida aplicada (p. ej. el rango tiene un error visible). */
  deshabilitado: boolean;
  onExportar: () => void;
  maxFilas: number;
}) {
  return (
    <div className="flex w-full flex-col items-stretch gap-2 sm:w-auto sm:max-w-[16rem] sm:items-end">
      <button type="button" className={`${flitBtnSecondary} flit-focus justify-center disabled:cursor-not-allowed disabled:opacity-60`}
        style={flitBtnSecondaryStyle} onClick={onExportar} disabled={ocupado || deshabilitado} aria-busy={ocupado || undefined}>
        {ocupado ? 'Preparando el archivo…' : 'Exportar CSV'}
      </button>
      <p className="nota m-0 sm:text-right">Todo el rango y los filtros, hasta {miles(maxFilas)} filas, sin prompts.</p>
      <p className="sr-only" role="status">{ocupado ? 'Preparando el archivo de consumo de IA.' : ''}</p>
    </div>
  );
}
