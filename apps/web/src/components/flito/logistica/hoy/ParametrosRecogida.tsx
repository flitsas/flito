// Épica #15021 (bloque 1) — parámetros de la recogida (D4, §14 del diseño): días hábiles para la alerta de lo pendiente y
// de lo que está en FLIT. Consulta con `logistica.recogida.ver`; guardar con `…operar`.
//
// Épica #15055, B1b (ADR-0063): «Tipos de trámite que también llevan placa» salió de aquí. Qué documentos se esperan lo
// decide el catálogo «Documentos que se recogen» (lo marcado «Por defecto»); el PUT ignora el campo y la web no lo envía.
//
// Los organismos en ruta van aparte (`OrganismosEnRuta.tsx`): cada uno se guarda al cambiarlo, no con este formulario.
import { useEffect, useId, useState } from 'react';
import type { ParametrosRecogidaDto } from '@operaciones/shared-types';
import { ApiError } from '../../../../lib/api';
import { recogidaApi } from '../../../../lib/recogidaApi';
import InlineAlert from '../../../flit/InlineAlert';
import { Cargador, ErrorVista } from '../../../flit/Cargador';
import { toastOk } from '../../../flit/ToastFlito';
import { flitBtnPrimary, flitInp } from '../../../flit/flitPageKit';
import { diaBogota, fechaCorta, horaBogota } from '../../../../lib/recogidaHoy';
import { ROTULO, TINTA_1, TINTA_2 } from './piezasHoy';

const MIN_DIAS = 1;
const MAX_DIAS = 30;

interface Borrador {
  sinRecoger: string;
  enFlit: string;
}

const deParametros = (p: ParametrosRecogidaDto): Borrador => ({
  sinRecoger: String(p.diasAlertaSinRecoger), enFlit: String(p.diasAlertaEnFlit),
});

const diasValidos = (v: string) => /^\d+$/.test(v) && Number(v) >= MIN_DIAS && Number(v) <= MAX_DIAS;

export default function ParametrosRecogida({ puedeEditar, onSinPermiso, onGuardado }: {
  puedeEditar: boolean;
  onSinPermiso: () => void;
  /** Tras guardar: la vista vuelve a leer (el umbral cambia las alertas). */
  onGuardado: () => void;
}) {
  const id = useId();
  const [actual, setActual] = useState<ParametrosRecogidaDto | null>(null);
  const [fallo, setFallo] = useState(false);
  const [intento, setIntento] = useState(0);
  const [borrador, setBorrador] = useState<Borrador | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    setFallo(false);
    recogidaApi.parametros()
      .then((p) => { if (vivo) { setActual(p); setBorrador(deParametros(p)); } })
      .catch(() => { if (vivo) setFallo(true); });
    return () => { vivo = false; };
  }, [intento]);

  if (fallo) return <ErrorVista texto="No pudimos cargar los parámetros." onReintentar={() => setIntento((n) => n + 1)} />;
  if (!actual || !borrador) return <Cargador texto="Cargando los parámetros…" />;

  const cambiar = (c: Partial<Borrador>) => { setBorrador({ ...borrador, ...c }); setError(null); };
  const validos = diasValidos(borrador.sinRecoger) && diasValidos(borrador.enFlit);
  const sinCambios = borrador.sinRecoger === String(actual.diasAlertaSinRecoger) && borrador.enFlit === String(actual.diasAlertaEnFlit);

  const guardar = async () => {
    setGuardando(true);
    setError(null);
    try {
      const p = await recogidaApi.guardarParametros({
        diasAlertaSinRecoger: Number(borrador.sinRecoger), diasAlertaEnFlit: Number(borrador.enFlit),
      });
      setActual(p);
      setBorrador(deParametros(p));
      toastOk('Parámetros de la recogida guardados.');
      onGuardado();
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) { onSinPermiso(); return; }
      setError('No pudimos guardar los parámetros. Revise los valores e inténtelo de nuevo.');
    } finally {
      setGuardando(false);
    }
  };

  const campoDias = (clave: 'sinRecoger' | 'enFlit', rotulo: string, ayuda: string) => (
    <div className="w-full sm:w-auto sm:min-w-[16rem]">
      <label htmlFor={`${id}-${clave}`} className={ROTULO}>{rotulo}</label>
      <input id={`${id}-${clave}`} type="number" inputMode="numeric" min={MIN_DIAS} max={MAX_DIAS} className={flitInp}
        value={borrador[clave]} disabled={!puedeEditar || guardando} aria-describedby={`${id}-${clave}-ayuda`}
        aria-invalid={!diasValidos(borrador[clave]) || undefined} onChange={(e) => cambiar({ [clave]: e.target.value })} />
      <p id={`${id}-${clave}-ayuda`} className={`mb-0 mt-1 max-w-[40ch] text-xs ${TINTA_2}`}>{ayuda}</p>
    </div>
  );

  return (
    <section aria-labelledby={`${id}-titulo`} className="space-y-3">
      <div>
        <h3 id={`${id}-titulo`} className={`m-0 text-sm font-semibold ${TINTA_1}`}>Parámetros</h3>
        <p className={`mb-0 mt-1 text-xs ${TINTA_2}`}>
          {actual.actualizadoPorNombre
            ? `Los cambió ${actual.actualizadoPorNombre} el ${fechaCorta(diaBogota(actual.actualizadoEn))}, ${horaBogota(actual.actualizadoEn)}`
            : 'Todavía nadie los ha cambiado.'}
        </p>
      </div>
      <div className="flex flex-wrap items-start gap-3">
        {campoDias('sinRecoger', 'Días hábiles para la alerta de lo pendiente',
          `Lo pendiente queda «con alerta» cuando lleva este número de días hábiles esperando. Entre ${MIN_DIAS} y ${MAX_DIAS}.`)}
        {campoDias('enFlit', 'Días hábiles para la alerta en FLIT',
          `Lo que ya llegó a FLIT queda con alerta cuando lleva este número de días hábiles sin entregarse. Entre ${MIN_DIAS} y ${MAX_DIAS}.`)}
      </div>

      {error && <InlineAlert tono="danger"><p className="m-0">{error}</p></InlineAlert>}
      {puedeEditar && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={`${flitBtnPrimary} w-full sm:w-auto`} disabled={guardando || !validos || sinCambios}
            aria-busy={guardando || undefined} onClick={() => { void guardar(); }}>
            {guardando ? 'Guardando…' : 'Guardar parámetros'}
          </button>
        </div>
      )}
    </section>
  );
}
