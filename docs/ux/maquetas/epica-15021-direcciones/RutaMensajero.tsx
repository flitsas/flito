// «Mi ruta» del mensajero con la dirección completa (Épica #15021, B4). DESCARTABLE: no es producto.
// Calco de la maqueta de B3U (`../epica-15021-tramos-en-flit/RutaMensajero.tsx`): botones de 48 px o más, texto de
// 16 px o más, una primaria por pantalla, trato de usted y «licencia» (nunca «LT»).
// Delta de B4 en `components/flito/ruta/PasoEntrega.tsx` (y la línea de la tarjeta en `FlitoRuta.tsx`): la copia del
// acta trae municipio, indicaciones y teléfono (`miRuta`, §9.4). «Abrir en mapas» lleva SOLO dirección y municipio; el
// contacto (dato personal) nunca va en una URL, un log ni un aviso: el teléfono es un `tel:` que no sale del celular (D5).
import { useEffect, useRef, useState, type ReactNode } from 'react';
import PageHeaderCard from '@/components/flit/PageHeaderCard';
import { formatoPlaca } from '@/components/flit/Placa';
import FirmaCanvas from '@/components/flito/FirmaCanvas';
import { FlitField, flitBtnDanger, flitBtnPrimary, flitInp } from '@/components/flit/flitPageKit';
import { iconoComo } from '@/components/flit/kit/iconoComo';
import { ENTREGAS_RUTA, VISTA, compania, plural, type DireccionActa, type EntregaRuta } from './mocks';

const Derecha = iconoComo('derecha');
const Izquierda = iconoComo('izquierda');
const Ruta = iconoComo('ruta');
const Externo = iconoComo('externo');
const Celular = iconoComo('celular');
const CAMPO = { minHeight: 48, fontSize: '1rem' } as const;
const CONTORNO = 'border border-[color:var(--color-border)] bg-[var(--color-surface-elevated)] text-[color:var(--color-action)] transition-colors hover:border-[color:var(--kit-azul)] hover:bg-[var(--kit-hover)] disabled:cursor-not-allowed disabled:opacity-50';
const btnContorno = `flit-focus inline-flex items-center justify-center gap-2 rounded-full px-5 font-semibold no-underline ${CONTORNO}`;
const enlaceAtras = 'flit-focus -ml-2 inline-flex items-center gap-1 rounded-full px-3 font-semibold transition-colors hover:bg-[var(--kit-hover)]';
const textoSecundario = { color: 'var(--color-text-secondary)' } as const;
const textoPrimario = { color: 'var(--color-text-primary)' } as const;
const titulo = { color: 'var(--color-heading)' } as const;
const ERROR = { color: 'var(--kit-rojo-texto)' } as const;

/** Enlace universal de Google Maps: abre la app si está instalada (Android y iPhone) o el navegador. Solo dirección y municipio. */
export const urlMapas = (d: DireccionActa) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${d.direccion}, ${d.municipio}, Colombia`)}`;
/** `tel:` con dígitos y «+» (el teléfono es texto libre de hasta 30: se muestra tal como se escribió). */
const hrefTel = (t: string) => `tel:${t.replace(/[^\d+]/g, '')}`;

function Estado({ children }: { children: ReactNode }) {
  return <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-base font-semibold" style={{ color: 'var(--color-action)' }}>{children}</span>;
}

function Cabecera({ e }: { e: EntregaRuta }) {
  return (
    <>
      <div className="flex items-start justify-between gap-2">
        <span className="text-lg font-semibold leading-snug" style={textoPrimario}>{compania(e.compania).nombre}</span>
        <Estado>Desde FLIT</Estado>
      </div>
      <p className="mt-1 text-base tabular-nums" style={textoSecundario}>
        {plural(e.placas.length, 'licencia', 'licencias')}: {e.placas.map(formatoPlaca).join(', ')}
      </p>
    </>
  );
}

/** Línea de la tarjeta de «Entregas»: dirección y municipio en una línea (el detalle va en el paso de entrega). */
function LineaDireccion({ e }: { e: EntregaRuta }) {
  return e.direccion
    ? <p className="mt-1 text-base" style={textoSecundario}>{e.direccion.direccion}, {e.direccion.municipio}</p>
    : <p className="mt-1 text-base" style={textoPrimario}>Sin dirección: llame a la compañía y confirme dónde entregar.</p>;
}

function TarjetaEntrega({ e, onEntregar }: { e: EntregaRuta; onEntregar: () => void }) {
  if (e.estado === 'recoger_en_flit') {
    return (
      <article className="card p-4" aria-label={`${compania(e.compania).nombre}, recoger en FLIT y entregar`}>
        <Cabecera e={e} />
        <LineaDireccion e={e} />
        <p className="mt-3 text-base font-semibold" style={textoPrimario}>Recoger en FLIT y entregar</p>
        <p className="text-base" style={textoSecundario}>Pase por FLIT a recogerlas. Cuando se las entreguen allí, aquí aparece «Entregar».</p>
      </article>
    );
  }
  return (
    <article className="card p-4" aria-label={`${compania(e.compania).nombre}, para entregar`}>
      <Cabecera e={e} />
      <LineaDireccion e={e} />
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={`${flitBtnPrimary} flex-1`} style={CAMPO} onClick={onEntregar}>Entregar</button>
        <button type="button" className={flitBtnDanger} style={CAMPO}>Devolver el viaje</button>
      </div>
    </article>
  );
}

/** NUEVO en B4: dónde entregar, con mapas y contacto. Sin dirección, el texto de B3U. */
function DondeEntregar({ e }: { e: EntregaRuta }) {
  const d = e.direccion;
  if (!d) return <p className="card p-4 text-base" style={textoPrimario}>Sin dirección: llame a la compañía y confirme dónde entregar.</p>;
  return (
    <section aria-labelledby="donde-titulo" className="card space-y-3 p-4">
      <h3 id="donde-titulo" className="text-base font-semibold" style={textoSecundario}>Dónde entregar</h3>
      <div>
        <p className="text-lg font-semibold leading-snug" style={textoPrimario}>{d.direccion}</p>
        <p className="text-base" style={textoPrimario}>{d.municipio}</p>
        {d.indicaciones && <p className="mt-1 text-base" style={textoSecundario}>{d.indicaciones}</p>}
      </div>
      <a href={urlMapas(d)} target="_blank" rel="noopener noreferrer" className={`${btnContorno} w-full`} style={CAMPO}
        aria-label="Abrir en mapas (abre otra aplicación)">
        <Ruta size={20} aria-hidden="true" />Abrir en mapas<Externo size={16} aria-hidden="true" />
      </a>
      {(d.contactoNombre || d.contactoTelefono) && (
        <div className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--color-border)' }}>
          <p className="text-base" style={textoSecundario}>Contacto</p>
          {d.contactoNombre && <p className="text-lg font-semibold leading-snug" style={textoPrimario}>{d.contactoNombre}</p>}
          {d.contactoTelefono && (
            <a href={hrefTel(d.contactoTelefono)} className={`${btnContorno} w-full tabular-nums`} style={CAMPO}>
              <Celular size={20} aria-hidden="true" />Llamar al {d.contactoTelefono}
            </a>
          )}
        </div>
      )}
    </section>
  );
}

/** El paso de entrega de B3U; lo nuevo es `DondeEntregar` arriba del formulario. */
function PasoEntrega({ e, onAtras }: { e: EntregaRuta; onAtras: () => void }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); window.scrollTo(0, 0); }, []);
  const [devueltas, setDevueltas] = useState<Set<string>>(new Set());
  const [nombre, setNombre] = useState('');
  const [cedula, setCedula] = useState('');
  const [firma, setFirma] = useState<string | null>(null);
  const [intento, setIntento] = useState(false);
  const total = e.placas.length;
  const nDev = devueltas.size;
  const errNombre = intento && nombre.trim().length < 5 ? 'Escriba el nombre completo de quien recibe.' : null;
  const errCedula = intento && !/^\d{5,12}$/.test(cedula) ? 'Escriba la cédula solo con números (de 5 a 12).' : null;
  const errFirma = intento && !firma ? 'Falta la firma de quien recibe.' : null;
  const alternar = (p: string) => setDevueltas((s) => { const n = new Set(s); if (n.has(p)) n.delete(p); else n.add(p); return n; });

  return (
    <section className="space-y-4" aria-labelledby="entrega-titulo">
      <button type="button" className={enlaceAtras} style={{ ...CAMPO, ...textoSecundario }} onClick={onAtras}>
        <Izquierda size={20} aria-hidden="true" />Entregas
      </button>
      <div>
        <h2 id="entrega-titulo" ref={ref} tabIndex={-1} className="text-xl font-bold focus:outline-none" style={titulo}>{compania(e.compania).nombre}</h2>
        <p className="mt-1 text-base" style={textoSecundario}>{plural(total, 'licencia', 'licencias')} · desde FLIT</p>
      </div>

      <DondeEntregar e={e} />

      <fieldset className="m-0 min-w-0 space-y-1 border-0 p-0">
        <legend className="text-base font-semibold" style={textoPrimario}>Licencias de este viaje</legend>
        <p className="text-base" style={textoSecundario}>Marque las que no entrega. Las demás quedan entregadas.</p>
        <ul className="mt-2 list-none space-y-1 p-0">
          {e.placas.map((p) => (
            <li key={p}>
              <label className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-[var(--kit-hover)]" style={{ minHeight: 48 }}>
                <input type="checkbox" checked={devueltas.has(p)} onChange={() => alternar(p)} className="flit-focus h-6 w-6 shrink-0 accent-[var(--color-action)]" />
                <span className="text-base tabular-nums" style={textoPrimario}>{formatoPlaca(p)}<span className="sr-only">. No se entregó</span></span>
              </label>
            </li>
          ))}
        </ul>
        <p role="status" aria-live="polite" className="pt-1 text-base" style={textoSecundario}>
          {nDev === total
            ? `Para devolver las ${total} licencias use «Devolver el viaje», no esta entrega.`
            : `Se entregarán ${total - nDev} de ${total}.${nDev > 0 ? ` ${plural(nDev, 'queda devuelta', 'quedan devueltas')}.` : ''}`}
        </p>
      </fieldset>

      <fieldset className="m-0 min-w-0 space-y-3 border-0 border-t p-0 pt-4" style={{ borderColor: 'var(--color-border)' }}>
        <FlitField label="Nombre de quien recibe" inputId="recibe-nombre">
          <input id="recibe-nombre" className={flitInp} style={CAMPO} value={nombre} autoComplete="off" aria-invalid={!!errNombre}
            aria-describedby={errNombre ? 'err-nombre' : undefined} onChange={(ev) => setNombre(ev.target.value)} />
        </FlitField>
        {errNombre && <p id="err-nombre" className="text-base" style={ERROR}>{errNombre}</p>}
        <FlitField label="Cédula de quien recibe" inputId="recibe-cedula">
          <input id="recibe-cedula" className={`${flitInp} tabular-nums`} style={CAMPO} value={cedula} inputMode="numeric" autoComplete="off"
            aria-invalid={!!errCedula} aria-describedby={errCedula ? 'err-cedula' : undefined}
            onChange={(ev) => setCedula(ev.target.value.replace(/\D/g, '').slice(0, 12))} />
        </FlitField>
        {errCedula && <p id="err-cedula" className="text-base" style={ERROR}>{errCedula}</p>}
        <div>
          <span className="mb-1 block text-base font-semibold" style={textoPrimario}>Firma de quien recibe</span>
          <FirmaCanvas onChange={setFirma} label={firma ? 'Firma de quien recibe, capturada' : 'Firma de quien recibe, vacía'} />
          {errFirma && <p className="mt-1 text-base" style={ERROR}>{errFirma}</p>}
        </div>
        <label className="flit-focus inline-flex items-center text-base font-semibold" style={{ ...CAMPO, color: 'var(--color-action)' }}>
          Adjuntar foto (opcional)
          <input type="file" accept="image/*" capture="environment" className="sr-only" />
        </label>
      </fieldset>

      <div data-pie-fijo className="sticky bottom-3 z-10 flex flex-col-reverse gap-2 rounded-xl border p-3"
        style={{ background: 'var(--color-surface)', borderColor: 'var(--color-border)' }}>
        <button type="button" className={`${btnContorno} w-full`} style={CAMPO} onClick={onAtras}>Cancelar</button>
        <button type="button" className={`${flitBtnPrimary} w-full`} style={CAMPO} disabled={nDev === total} onClick={() => setIntento(true)}>
          Confirmar entrega
        </button>
      </div>
    </section>
  );
}

export default function RutaMensajero() {
  const [entregando, setEntregando] = useState<string | null>(VISTA === 'ruta-paso-entrega' ? 'e1' : null);
  const entrega = ENTREGAS_RUTA.find((x) => x.id === entregando);

  return (
    <div className="mx-auto max-w-md space-y-5 p-3 pb-24 [&_input]:text-base [&_select]:text-base [&_textarea]:text-base">
      <PageHeaderCard title="Mi ruta" icono="flito-ruta" miga={[]}
        subtitle={entrega ? undefined : 'Recoja los documentos de cada parada y entréguelos firmados.'}
        actions={entrega ? undefined : (
          <button type="button" className={btnContorno} style={CAMPO}>Mis recogidas <Derecha size={18} aria-hidden="true" /></button>
        )} />
      {entrega ? <PasoEntrega e={entrega} onAtras={() => setEntregando(null)} /> : (
        <section aria-labelledby="entregas-titulo" className="space-y-3">
          <h2 id="entregas-titulo" className="text-xl font-bold" style={titulo}>Entregas · {ENTREGAS_RUTA.length}</h2>
          <ul className="m-0 list-none space-y-3 p-0">
            {ENTREGAS_RUTA.map((e) => <li key={e.id}><TarjetaEntrega e={e} onEntregar={() => setEntregando(e.id)} /></li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
