// FLITO — Gestión Trámites: descarga individual de soportes desde el detalle (Épica #14713, bloque 6; UX
// `docs/ux/epica-14713-bloque6-detalle-tramite.md` tabla C y copy de errores).
//
// Cada soporte de `GET /flito/tramites/:id/soportes` trae `url` = `/api/files?key&exp&sig`: una ruta del API firmada
// por HMAC con TTL de 5 min. Se baja como blob POR `src/lib/api.ts` (`api.download`, que la entrega con un
// `<a download>` y el `nombreArchivo`); nunca con un `fetch` suelto. Si la URL expiró (401/403), se recarga la lista
// UNA vez y se reintenta con la URL nueva del mismo soporte. La factura de venta va por su ruta
// (`GET /flito/tramites/:id/factura-venta`), con el nombre que declara el servidor (AC5).
//
// Cada descarga es independiente (guardia anti doble clic por documento). El éxito no lleva toast: solo un anuncio
// `aria-live` («Descargado: …»). El error va en línea, bajo su tarjeta, con copy fijo (nunca `e.message`).

import { useRef, useState } from 'react';
import { ApiError, api } from '../../../../lib/api';
import type { Soporte } from '../../../flit/VisorSoportes';
import { COPY_FACTURA, clasificarFalloFactura, esNombrePlacaOrganismo, nombreFacturaVenta } from '../../../flit/ModalFacturaVenta';

/** Clave de la descarga de la factura de venta (los soportes usan su `id`). */
export const CLAVE_FACTURA = '__factura_venta__';

export const SIN_PERMISO_DESCARGA = 'Tu usuario no tiene permiso para descargar soportes. Puedes consultarlos con «Ver los documentos».';

export interface ErrorDescarga {
  texto: string;
  /** Siguiente paso: reintentar la descarga, recargar la lista o nada (fallo definitivo). */
  accion: 'reintentar' | 'actualizar' | null;
}

/** `/api/files?…` → `/files?…`: `api` antepone su propia base. */
export const rutaApi = (url: string) => url.replace(/^\/api(?=\/)/, '');

function sinClave<T>(x: Readonly<Record<string, T>>, clave: string): Record<string, T> {
  const copia = { ...x };
  delete copia[clave];
  return copia;
}

const URL_EXPIRADA =(e: unknown) => e instanceof ApiError && (e.status === 401 || e.status === 403);

function errorDeSoporte(e: unknown, nombreArchivo: string): ErrorDescarga {
  if (e instanceof ApiError && e.status === 404) {
    return { texto: 'Este documento ya no está disponible. Actualiza la lista para ver los soportes vigentes.', accion: 'actualizar' };
  }
  return { texto: `No se pudo descargar «${nombreArchivo}». Vuelve a intentarlo.`, accion: 'reintentar' };
}

function errorDeFactura(e: unknown): ErrorDescarga {
  const f = clasificarFalloFactura(e);
  if (f === 'sinAcceso') return { texto: SIN_PERMISO_DESCARGA, accion: null };
  if (f === 'noTiene') return { texto: COPY_FACTURA.noTiene, accion: null };
  if (f === 'yaNoDisponible') return { texto: COPY_FACTURA.yaNoDisponible, accion: null };
  return { texto: COPY_FACTURA.transitorio, accion: 'reintentar' };
}

export function useDescargaSoportes({ tramiteId, idFlit, recargarLista }: {
  tramiteId: string;
  idFlit: string;
  /** Vuelve a pedir la lista (y la deja en pantalla); devuelve la lista nueva. */
  recargarLista: () => Promise<Soporte[]>;
}) {
  const [enCurso, setEnCurso] = useState<ReadonlySet<string>>(new Set());
  const [errores, setErrores] = useState<Readonly<Record<string, ErrorDescarga>>>({});
  const [anuncio, setAnuncio] = useState('');
  const vuelo = useRef(new Set<string>());

  const empezar = (clave: string) => {
    if (vuelo.current.has(clave)) return false;
    vuelo.current.add(clave);
    setEnCurso(new Set(vuelo.current));
    setErrores((x) => sinClave(x, clave));
    setAnuncio('');
    return true;
  };
  const terminar = (clave: string, error: ErrorDescarga | null, nombre?: string) => {
    vuelo.current.delete(clave);
    setEnCurso(new Set(vuelo.current));
    if (error) setErrores((x) => ({ ...x, [clave]: error }));
    else if (nombre) setAnuncio(`Descargado: ${nombre}`);
  };

  const descargarSoporte = async (s: Soporte) => {
    if (!empezar(s.id)) return;
    let actual = s;
    try {
      try {
        await api.download(rutaApi(actual.url), actual.nombreArchivo);
      } catch (e) {
        if (!URL_EXPIRADA(e)) throw e;
        // La URL firmada venció (TTL 5 min): una recarga de la lista y un reintento, no más.
        let lista: Soporte[];
        try { lista = await recargarLista(); } catch (e2) {
          terminar(s.id, e2 instanceof ApiError && e2.status === 403
            ? { texto: SIN_PERMISO_DESCARGA, accion: null } : errorDeSoporte(e2, s.nombreArchivo));
          return;
        }
        const nuevo = lista.find((x) => x.id === s.id);
        if (!nuevo) { terminar(s.id, errorDeSoporte(new ApiError(404, ''), s.nombreArchivo)); return; }
        actual = nuevo;
        await api.download(rutaApi(actual.url), actual.nombreArchivo);
      }
      terminar(s.id, null, actual.nombreArchivo);
    } catch (e) {
      terminar(s.id, errorDeSoporte(e, actual.nombreArchivo));
    }
  };

  const descargarFactura = async () => {
    if (!empezar(CLAVE_FACTURA)) return;
    try {
      const nombre = await api.downloadNamed(`/flito/tramites/${tramiteId}/factura-venta`, nombreFacturaVenta(idFlit), esNombrePlacaOrganismo);
      terminar(CLAVE_FACTURA, null, nombre);
    } catch (e) {
      terminar(CLAVE_FACTURA, errorDeFactura(e));
    }
  };

  const limpiarError = (clave: string) => setErrores((x) => sinClave(x, clave));

  return { enCurso, errores, anuncio, descargarSoporte, descargarFactura, limpiarError };
}
