// Épica #15021 (bloque 1b) — organismos en ruta de la recogida (diseño §7.1; spec UX, tabla de situaciones): los
// organismos de tránsito activos con su bandera «en ruta». Lo pendiente de un organismo fuera de ruta no va con el
// mensajero: «Hoy» lo muestra en «Llegan por correo a FLIT» como «Organismo fuera de ruta». Lo que ya salió en una
// recogida sigue en su OT. Consulta con `logistica.recogida.ver`; cambiar con `…operar` (sin ella, solo lectura).
//
// Un PUT por cambio, sin formulario ni «Guardar». El interruptor cambia al pulsarlo y, si el PUT falla, vuelve a como
// estaba y queda el aviso de la sección (nunca el error crudo del API). Sin PII: códigos y nombres de organismos.
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { OrganismoRutaDto } from '@operaciones/shared-types';
import { ApiError } from '../../../../lib/api';
import { recogidaApi } from '../../../../lib/recogidaApi';
import { plural } from '../../../../lib/recogidaHoy';
import FlitSwitch from '../../../flit/FlitSwitch';
import InlineAlert from '../../../flit/InlineAlert';
import StatusChip from '../../../flit/StatusChip';
import { Cargador, ErrorVista, Vacio } from '../../../flit/Cargador';
import { toastOk } from '../../../flit/ToastFlito';
import { TINTA_1, TINTA_2 } from './piezasHoy';

/** El DTO trae `nombre` nulo si el organismo no tiene alias: se muestra el código. */
const nombreDe = (o: OrganismoRutaDto) => o.nombre ?? `Organismo ${o.codigo}`;
const textoRuta = (enRuta: boolean) => (enRuta ? 'En ruta' : 'Fuera de ruta');

interface Aviso { tono: 'warn' | 'danger'; texto: string }

export default function OrganismosEnRuta({ puedeEditar, onSinPermiso, onCambio }: {
  puedeEditar: boolean;
  onSinPermiso: () => void;
  /** Tras un cambio: «Hoy» vuelve a leer (lo pendiente del organismo pasa entre «Pendientes» y el correo). */
  onCambio: () => void;
}) {
  const id = useId();
  const [organismos, setOrganismos] = useState<OrganismoRutaDto[] | null>(null);
  const [fallo, setFallo] = useState(false);
  const [intento, setIntento] = useState(0);
  const [enVuelo, setEnVuelo] = useState<ReadonlySet<string>>(new Set());
  const [aviso, setAviso] = useState<Aviso | null>(null);
  /** Guarda síncrona: un solo PUT por organismo a la vez, aunque lleguen dos clics antes de pintar. */
  const vuelo = useRef(new Set<string>());

  useEffect(() => {
    let vivo = true;
    setFallo(false);
    recogidaApi.organismos()
      .then((os) => { if (vivo) setOrganismos(os); })
      .catch(() => { if (vivo) setFallo(true); });
    return () => { vivo = false; };
  }, [intento]);

  const recargar = useCallback(() => { setOrganismos(null); setIntento((n) => n + 1); }, []);
  const fijar = (codigo: string, enRuta: boolean) =>
    setOrganismos((prev) => prev && prev.map((o) => (o.codigo === codigo ? { ...o, enRuta } : o)));
  const marcarVuelo = (codigo: string, activo: boolean) => {
    if (activo) vuelo.current.add(codigo); else vuelo.current.delete(codigo);
    setEnVuelo(new Set(vuelo.current));
  };

  const cambiar = async (o: OrganismoRutaDto, enRuta: boolean) => {
    if (vuelo.current.has(o.codigo)) return;
    const nombre = nombreDe(o);
    setAviso(null);
    marcarVuelo(o.codigo, true);
    fijar(o.codigo, enRuta);
    try {
      const r = await recogidaApi.cambiarOrganismoEnRuta(o.codigo, { enRuta });
      fijar(r.codigo, r.enRuta);
      toastOk(r.enRuta
        ? `${nombre} quedó en ruta: lo pendiente de ese organismo se manda a recoger con el mensajero.`
        : `${nombre} quedó fuera de ruta: lo pendiente de ese organismo llega por correo a FLIT.`,
      { id: `organismo-ruta-${o.codigo}` });
      onCambio();
    } catch (e) {
      fijar(o.codigo, o.enRuta);
      if (e instanceof ApiError && e.status === 403) { onSinPermiso(); return; }
      if (e instanceof ApiError && e.status === 404) {
        setAviso({ tono: 'warn', texto: `${nombre} ya no está activo. Actualizamos la lista de organismos.` });
        recargar();
        return;
      }
      setAviso({
        tono: 'danger',
        texto: `No pudimos cambiar ${nombre}: sigue ${o.enRuta ? 'en ruta' : 'fuera de ruta'}. Inténtelo de nuevo.`,
      });
    } finally {
      marcarVuelo(o.codigo, false);
    }
  };

  const lista = () => {
    if (fallo) return <ErrorVista texto="No pudimos cargar los organismos." onReintentar={recargar} />;
    if (!organismos) return <Cargador texto="Cargando los organismos…" />;
    if (!organismos.length) {
      return <Vacio icono="ruta" texto="No hay organismos de tránsito activos." detalle="Cuando se active uno, aparece aquí con su ruta de recogida." />;
    }
    const fuera = organismos.filter((o) => !o.enRuta).length;
    return (
      <>
        {/* Sin margen inferior propio: la separación con la lista la pone el `space-y-3` de la sección. */}
        <p className={`mx-0 mt-0 text-xs ${TINTA_2}`}>
          {plural(organismos.length - fuera, 'organismo en ruta', 'organismos en ruta')} · {fuera} fuera de ruta
        </p>
        <ul className="m-0 grid list-none gap-2 p-0 md:grid-cols-2" aria-label="Organismos de tránsito">
          {organismos.map((o) => {
            const nombre = nombreDe(o);
            return (
              <li key={o.codigo} data-testid={`organismo-${o.codigo}`}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-[9px] border border-[color:var(--color-border)] px-3 py-2">
                <span className="min-w-0 flex-[1_1_12rem] text-sm">
                  <span className={`block font-semibold ${TINTA_1}`}>{nombre}</span>
                  <span className={`block text-xs ${TINTA_2}`}>Código {o.codigo}</span>
                </span>
                {puedeEditar ? (
                  <span className="flex items-center gap-2">
                    {/* El estado ya lo anuncia el interruptor (`aria-checked`): el texto es para no fiarlo solo al color. */}
                    <span aria-hidden="true" className={`text-sm ${TINTA_2}`}>{textoRuta(o.enRuta)}</span>
                    <FlitSwitch checked={o.enRuta} ocupado={enVuelo.has(o.codigo)} etiqueta={`${nombre} en ruta`}
                      onToggle={(v) => { void cambiar(o, v); }} />
                  </span>
                ) : <StatusChip tone={o.enRuta ? 'success' : 'neutral'}>{textoRuta(o.enRuta)}</StatusChip>}
              </li>
            );
          })}
        </ul>
      </>
    );
  };

  return (
    <section aria-labelledby={`${id}-titulo`} className="space-y-3">
      <div>
        <h3 id={`${id}-titulo`} className={`m-0 text-sm font-semibold ${TINTA_1}`}>Organismos en ruta</h3>
        <p className={`mb-0 mt-1 max-w-[80ch] text-sm ${TINTA_2}`}>
          Lo pendiente de un organismo en ruta se manda a recoger con el mensajero. Lo de un organismo fuera de ruta no va
          con el mensajero: aparece en «Llegan por correo a FLIT».
        </p>
      </div>
      {aviso && <InlineAlert tono={aviso.tono}><p className="m-0">{aviso.texto}</p></InlineAlert>}
      {lista()}
    </section>
  );
}
