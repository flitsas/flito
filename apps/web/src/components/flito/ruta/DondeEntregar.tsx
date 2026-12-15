// FLITO Logística — Mi ruta · «Dónde entregar» (Épica #15021, B4-UI; UX de B4 §7 y §11, «Sin dirección» de la UX de B3U §10.2).
// Va arriba del formulario de la entrega a cliente: dirección, municipio, indicaciones, «Abrir en mapas» y el contacto con
// «Llamar al …». Son la COPIA DEL ACTA que manda `GET /mi-ruta` (nunca la libreta viva) y son datos personales: solo se
// pintan. Nunca van a consola, toast, URL del SPA ni almacenamiento; el único enlace que sale es el de mapas, con dirección
// y municipio (D6), y el `tel:` (D5) no sale del celular.
// Los fixtures viejos de `/mi-ruta` no traen estos campos: `undefined` vale lo mismo que `null` (comprobaciones de valor).

import { useId } from 'react';
import { flitContorno } from '../../flit/flitPageKit';
import { iconoComo } from '../../flit/kit/iconoComo';
import { T_PRIMARIO, T_SECUNDARIO } from './piezasRuta';

const Ruta = iconoComo('ruta');
const Externo = iconoComo('externo');
const Celular = iconoComo('celular');

/** Texto de la Épica #15055 (antes, UX de B3U §10.2) para la tarjeta de «Entregas» y para el paso de entrega. */
export const SIN_DIRECCION = 'Sin dirección de entrega. Llame a la compañía y confirme dónde entregar.';

/** Enlace de contorno a la altura de los controles de «Mi ruta» (48 px; la V9 del kit lo deja en 44 px por debajo de `lg`). */
const btnEnlace = `flit-focus inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full px-5 text-base font-semibold no-underline ${flitContorno}`;

const limpio = (v: string | null | undefined) => v?.trim() || null;

/**
 * Enlace universal de Google Maps (D6): abre la app si está instalada o el navegador. Solo dirección y municipio, NUNCA las
 * indicaciones ni el contacto (pueden traer nombres).
 */
export function urlMapas(direccion: string, municipio: string | null | undefined): string {
  const consulta = [direccion, limpio(municipio), 'Colombia'].filter(Boolean).join(', ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(consulta)}`;
}

/** `tel:` con solo dígitos y «+» (D5). El teléfono es texto libre: en pantalla se muestra tal como se escribió. */
export const hrefTel = (telefono: string) => `tel:${telefono.replace(/[^\d+]/g, '')}`;

const mismoNombre = (a: string, b: string | null) => !!b && a.toLocaleLowerCase('es-CO') === b.trim().toLocaleLowerCase('es-CO');

/** La línea de la tarjeta de «Entregas»: «dirección, municipio», o el aviso de B3U si el acta salió sin dirección. */
export function LineaDireccion({ direccion, municipio }: { direccion: string | null | undefined; municipio: string | null | undefined }) {
  const d = limpio(direccion);
  const m = limpio(municipio);
  return d
    ? <p className={`mx-0 mb-0 mt-1 text-base ${T_SECUNDARIO}`}>{m ? `${d}, ${m}` : d}</p>
    : <p className={`mx-0 mb-0 mt-1 text-base ${T_PRIMARIO}`}>{SIN_DIRECCION}</p>;
}

interface Props {
  companiaNombre: string | null;
  direccion: string | null | undefined;
  municipio: string | null | undefined;
  indicaciones: string | null | undefined;
  contactoNombre: string | null | undefined;
  contactoTelefono: string | null | undefined;
}

export default function DondeEntregar({ companiaNombre, ...datos }: Props) {
  const tituloId = useId();
  const direccion = limpio(datos.direccion);
  const municipio = limpio(datos.municipio);
  const indicaciones = limpio(datos.indicaciones);
  const nombre = limpio(datos.contactoNombre);
  const telefono = limpio(datos.contactoTelefono);
  // Sin contacto en la dirección, N1 copia el nombre de la compañía: sin teléfono no se repite el de la cabecera (decisión
  // del equipo del 2026-12-13). Con teléfono, el bloque se pinta con ese nombre.
  const conContacto = !!telefono || (!!nombre && !mismoNombre(nombre, companiaNombre));

  return (
    <section aria-labelledby={tituloId} className="card space-y-3 p-4">
      <h3 id={tituloId} className={`m-0 text-base font-semibold ${T_SECUNDARIO}`}>Dónde entregar</h3>
      {direccion ? (
        <>
          <div>
            <p className={`m-0 text-lg font-semibold leading-snug ${T_PRIMARIO}`}>{direccion}</p>
            {municipio && <p className={`m-0 text-base ${T_PRIMARIO}`}>{municipio}</p>}
            {indicaciones && <p className={`mx-0 mb-0 mt-1 text-base ${T_SECUNDARIO}`}>{indicaciones}</p>}
          </div>
          <a href={urlMapas(direccion, municipio)} target="_blank" rel="noopener noreferrer" className={btnEnlace}
            aria-label="Abrir en mapas (abre otra aplicación)">
            <Ruta size={20} aria-hidden="true" />Abrir en mapas<Externo size={16} aria-hidden="true" />
          </a>
        </>
      ) : (
        <p className={`m-0 text-base ${T_PRIMARIO}`}>{SIN_DIRECCION}</p>
      )}
      {conContacto && (
        <div className="space-y-2 border-t border-[color:var(--color-border)] pt-3">
          <p className={`m-0 text-base ${T_SECUNDARIO}`}>Contacto</p>
          {nombre && <p className={`m-0 text-lg font-semibold leading-snug ${T_PRIMARIO}`}>{nombre}</p>}
          {telefono && (
            <a href={hrefTel(telefono)} className={`${btnEnlace} tabular-nums`}>
              <Celular size={20} aria-hidden="true" />Llamar al {telefono}
            </a>
          )}
        </div>
      )}
    </section>
  );
}
