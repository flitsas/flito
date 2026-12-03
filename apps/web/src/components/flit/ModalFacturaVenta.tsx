// Visor de la factura de venta que viene de FLIT: la muestra y permite descargarla.
//
// ── Por qué existe y no se abre y ya ────────────────────────────────────────
//
// La factura vive en el S3 de FLIT y la API la sirve: GET /flito/tramites/:id/factura-venta desde Gestión de
// trámites (Épica #14713, con o sin impuesto) y GET /flito/impuestos/:id/factura-venta desde el detalle del impuesto.
// Impuestos la abría con `window.open(URL.createObjectURL(blob))`: una URL `blob:` no tiene nombre,
// así que al guardar el archivo el navegador lo llamaba como el identificador interno y SIN
// extensión. Un fichero sin `.pdf` no abre con doble clic y hay que renombrarlo a mano cada vez.
//
// Aquí la descarga pasa por un `<a download="…​.pdf">`, que sí impone el nombre. La otra mitad del
// arreglo está en la API, que ahora entrega `application/pdf` en vez del `octet-stream` que
// devuelve S3 — sin eso el visor tampoco podría pintarla.
//
// Se comparte entre Gestión de trámites e Impuestos porque es exactamente el mismo documento visto
// desde dos pantallas: duplicarlo era garantizar que una de las dos volviera a perder el nombre.
//
// Épica #14713, bloque 6 (UX `docs/ux/epica-14713-bloque6-detalle-tramite.md` §3 y tabla D): el visor es
// `FlitModal full`, se abre AL INSTANTE y pide el archivo él mismo, una vez abierto (bajo demanda, sin caché:
// cada apertura lo pide de nuevo). Tiene sus 4 estados dentro del modal —cargando, error transitorio con
// Reintentar, «no disponible en FLIT» (404, definitivo) y lleno— y nunca muestra el error crudo del API. Si se
// cierra mientras carga, la respuesta se descarta; al cerrar (o reintentar) se revoca la URL `blob:`.
// «Descargar» solo con `puedeDescargar` (Gestión de trámites: `tramites.soportes.descargar`; Impuestos: true).

import { useEffect, useState, type RefObject } from 'react';
import { ApiError, api } from '../../lib/api';
import FlitModal from './FlitModal';
import { claseBoton } from './GradientButton';
import { FlitEmpty } from './flitPageKit';

/**
 * El nombre de RESPALDO, para cuando el servidor no declara ninguno o declara uno que no encaja.
 *
 * Dejó de ser el nombre bueno en la HU #11910: el AC5 pide `PLACA-ORGANISMO` **también en la
 * descarga individual**, y ese nombre lo escribe el servidor —es el único que conoce el alias del
 * organismo y la extensión real de los bytes—. Quien baja un ZIP y luego una factura suelta acabaría
 * con dos convenciones en la misma carpeta y sin forma de emparejarlas.
 *
 * Se queda porque un respaldo hace falta: si un día el API deja de mandar la cabecera, el archivo se
 * sigue descargando con un nombre peor en vez de con el id de S3 y sin extensión, que es de donde se
 * venía.
 */
export function nombreFacturaVenta(referencia: string): string {
  return `factura-venta-${referencia}.pdf`;
}

/**
 * ¿El nombre que declaró el servidor tiene la forma del AC5, `PLACA-ORGANISMO.<ext>`?
 *
 * El servidor lo normaliza a `[A-Z0-9]` por segmento (`nombrePlacaOrganismo`), así que **se exigen
 * al menos dos segmentos**: eso es lo que distingue un nombre de conciliación de un identificador
 * suelto —un uuid de S3, un número de documento— que también cabría en `[A-Z0-9]+`.
 *
 * La placa dentro del nombre es deliberada y es el AC5; lo que este guardia impide es propagar
 * cualquier otra cosa que el origen quiera poner en una cabecera HTTP. Si no encaja se cae al
 * respaldo: nunca se propaga un nombre que no se reconoce.
 */
export function esNombrePlacaOrganismo(nombre: string): boolean {
  return /^[A-Z0-9]+(?:-[A-Z0-9]+)+\.[a-z0-9]{1,8}$/.test(nombre);
}

/** Copy fijo de los fallos de la factura (tuteo; nunca `e.message`, un código HTTP ni la URL). */
export const COPY_FACTURA = {
  transitorio: 'No pudimos traer la factura desde FLIT. Puede ser algo pasajero: vuelve a intentarlo.',
  yaNoDisponible: 'FLIT ya no tiene disponible esta factura. Pídele a FLIT que la vuelva a cargar y ábrela de nuevo.',
  noTiene: 'Este trámite no tiene factura de venta en FLIT. Cuando FLIT la cargue, la verás aquí después de la próxima sincronización.',
  sinAccesoVer: 'Tu usuario no tiene acceso a la factura de venta. Si la necesitas, pídele acceso a un administrador.',
} as const;

export type FalloFactura = 'transitorio' | 'yaNoDisponible' | 'noTiene' | 'sinAcceso';

/** Clasifica el fallo de `GET …/factura-venta`: el 404 es definitivo (sin Reintentar); el resto, transitorio. */
export function clasificarFalloFactura(e: unknown): FalloFactura {
  if (e instanceof ApiError) {
    if (e.status === 404) return /ya no est[aá] disponible/i.test(e.message) ? 'yaNoDisponible' : 'noTiene';
    if (e.status === 403) return 'sinAcceso';
  }
  return 'transitorio';
}

type Estado =
  | { fase: 'cargando' }
  | { fase: 'error'; fallo: FalloFactura }
  | { fase: 'lleno'; url: string; nombre: string };

export default function ModalFacturaVenta({
  ruta, referencia, placa = null, puedeDescargar = true, onCerrar, restoreFocusRef,
}: {
  /** Ruta del API que sirve la factura (`/flito/tramites/:id/factura-venta` o la de Impuestos). */
  ruta: string;
  /** ID visible del trámite (`FLIT-…`): título del visor y nombre de respaldo. */
  referencia: string;
  placa?: string | null;
  /** Gestión de trámites: `tramites.soportes.descargar`. Impuestos no cambia: true. */
  puedeDescargar?: boolean;
  onCerrar: () => void;
  restoreFocusRef?: RefObject<HTMLElement | null>;
}) {
  const [estado, setEstado] = useState<Estado>({ fase: 'cargando' });
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let vivo = true;
    let url: string | null = null;
    setEstado({ fase: 'cargando' });
    api.getBlobNamed(ruta, nombreFacturaVenta(referencia), esNombrePlacaOrganismo)
      .then(({ blob, nombre }) => {
        if (!vivo) return; // se cerró (o se reintentó) mientras cargaba: la respuesta se descarta
        url = URL.createObjectURL(blob);
        setEstado({ fase: 'lleno', url, nombre });
      })
      .catch((e) => { if (vivo) setEstado({ fase: 'error', fallo: clasificarFalloFactura(e) }); });
    return () => { vivo = false; if (url) URL.revokeObjectURL(url); };
  }, [ruta, referencia, nonce]);

  const titulo = `Factura de venta · ${referencia}`;
  const etiqueta = `Factura de venta del trámite ${referencia}`;
  const linea = [placa, estado.fase === 'lleno' ? `Se descarga como ${estado.nombre}` : null].filter(Boolean).join(' · ');

  return (
    <FlitModal title={titulo} onClose={onCerrar} full restoreFocusRef={restoreFocusRef}>
      <div className="flex h-full min-h-[24rem] flex-col gap-3">
        {linea && <p className="m-0 break-words text-sm text-[color:var(--color-text-secondary)]">{linea}</p>}

        {estado.fase === 'cargando' && (
          <div className="flex min-h-0 flex-1 flex-col gap-2" aria-busy="true">
            <p role="status" className="m-0 text-sm text-[color:var(--color-text-secondary)]">Trayendo la factura desde FLIT…</p>
            <div aria-hidden="true" className="min-h-[16rem] flex-1 animate-pulse rounded-[9px] bg-[color:var(--flit-bg-hover)]" />
          </div>
        )}

        {estado.fase === 'error' && (estado.fallo === 'transitorio' || estado.fallo === 'sinAcceso') && (
          <div role="alert" className="flex flex-wrap items-center gap-3">
            <p className="m-0 min-w-0 flex-1 text-sm" style={{ color: 'var(--flit-danger-ink)' }}>
              {estado.fallo === 'transitorio' ? COPY_FACTURA.transitorio : COPY_FACTURA.sinAccesoVer}
            </p>
            {estado.fallo === 'transitorio' && (
              <button type="button" className={claseBoton('secondary', 'sm')} onClick={() => setNonce((n) => n + 1)}>Reintentar</button>
            )}
          </div>
        )}

        {estado.fase === 'error' && (estado.fallo === 'noTiene' || estado.fallo === 'yaNoDisponible') && (
          <FlitEmpty>{estado.fallo === 'noTiene' ? COPY_FACTURA.noTiene : COPY_FACTURA.yaNoDisponible}</FlitEmpty>
        )}

        {estado.fase === 'lleno' && (
          <>
            <iframe src={estado.url} title={etiqueta}
              className="min-h-[16rem] w-full flex-1 rounded-[9px] border" style={{ borderColor: 'var(--flit-border)' }} />
            {/* Chrome de Android no pinta un PDF dentro de un iframe: salida a otra pestaña, solo bajo `lg`. */}
            <p className="m-0 text-sm text-[color:var(--color-text-secondary)] lg:hidden">
              ¿No ves la factura?{' '}
              <a href={estado.url} target="_blank" rel="noopener" className={claseBoton('ghost', 'sm')}>Abrir en otra pestaña</a>
            </p>
          </>
        )}

        <div className="mt-auto flex flex-wrap items-center gap-2">
          {estado.fase === 'lleno' && puedeDescargar && (
            <a className={claseBoton('primary', 'sm')} href={estado.url} download={estado.nombre}
              aria-label={`Descargar la factura de venta del trámite ${referencia}`}>Descargar</a>
          )}
          <button type="button" className={claseBoton('secondary', 'sm')} onClick={onCerrar}>Cerrar</button>
        </div>
      </div>
    </FlitModal>
  );
}
