// FLITO Logística — Mi ruta · cerrar la parada y su confirmación (Épica #15021, bloque 2, §4.5 y §4.7). Una sola pantalla
// para lotes y firma (D-UX-2): quien firma ve encima qué está firmando. Sin cédula (contrato). Los errores del servidor se
// dicen aquí con su texto del §7; los de red o del servidor caído no son error: el cierre se guarda en el celular.
// El 422 de destino del §7 salió del contrato (G4: el servidor arma los lotes con el defecto vigente); el único 422
// del cierre es `MOTIVO_LLEGADA_INVALIDO`, y el destino que cambió mientras tanto se avisa en la confirmación (R7).

import { useEffect, useRef, useState } from 'react';
import {
  MAX_NOMBRE_FIRMANTE_CIERRE, type CambioAFlitCuerpo, type CierreOtDto, type DestinoLogistica, type MotivoLlegadaRefDto,
} from '@operaciones/shared-types';
import InlineAlert from '../../flit/InlineAlert';
import { plural } from '../../../lib/recogidaHoy';
import LotesPorDestino, { type CambioLote } from './LotesPorDestino';
import { BloqueFirma, ERROR_FIRMA_PESADA, firmaPesada } from './PasoFirma';
import { nombreFirmanteValido, resumenCierre, type ParadaVista } from './paradas';
import {
  BotonAtras, Check, NubeSin, PieFijo, T_PRIMARIO, T_SECUNDARIO, TituloPaso, btnContorno, btnPrimarioAncho,
} from './piezasRuta';

/** Lo que el servidor rechazó y se dice en esta pantalla (§7). Los 409 de OT llevan a Mi ruta con su tarjeta. */
export type ErrorCierre = 'firma' | 'sin_marcar' | 'motivo' | 'permiso' | 'limite' | 'otro';

export interface DatosCierre {
  firmante: { nombre: string; firma: string } | null;
  cambiosAFlit: CambioAFlitCuerpo[];
}

/** Un lote tal como se mostró al cerrar: con él se arma la confirmación sin señal y se compara con la del servidor (R7). */
export interface LoteMostrado { companiaId: number; companiaNombre: string; documentos: number; destino: DestinoLogistica; pasaPorFlit: boolean }

/** Lo que viaja en el `state` del router a «Parada cerrada» (sin firma ni datos del titular). */
export interface EstadoParadaCerrada {
  otId: string;
  organismo: string;
  recogida: number;
  recogidos: number;
  noEstaban: number;
  lotes: LoteMostrado[];
  /** El 200 del cierre; sin él, el cierre quedó guardado en el celular. */
  servidor: CierreOtDto | null;
}

const TEXTO_ERROR: Record<Exclude<ErrorCierre, 'firma'>, { tono: 'danger' | 'warn'; texto: string }> = {
  sin_marcar: { tono: 'danger', texto: 'Faltan documentos por marcar. Vuelva a la parada.' },
  motivo: { tono: 'warn', texto: 'El motivo que eligió para pasar por FLIT ya no se puede usar. Elija otro y cierre de nuevo.' },
  permiso: { tono: 'danger', texto: 'No tiene permiso para cerrar paradas. Pídaselo a Operaciones.' },
  limite: { tono: 'warn', texto: 'Hizo muchos intentos seguidos. Espere un minuto e inténtelo de nuevo.' },
  otro: { tono: 'danger', texto: 'No pudimos cerrar la parada. Vuelva a la parada, revise y ciérrela de nuevo.' },
};

const ERROR_NOMBRE = 'Escriba el nombre completo de quien entrega.';
const ERROR_SIN_FIRMA = 'Falta la firma de quien entrega.';

interface Props {
  p: ParadaVista;
  motivos: MotivoLlegadaRefDto[];
  onVolver: () => void;
  /** Envía el cierre. Si sale bien, quien llama navega a la confirmación; si no, devuelve qué decir aquí. */
  onCerrar: (datos: DatosCierre, lotes: LoteMostrado[]) => Promise<ErrorCierre | null>;
}

export default function CierreOt({ p, motivos, onVolver, onCerrar }: Props) {
  const r = resumenCierre(p);
  const [cambios, setCambios] = useState<ReadonlyMap<number, CambioLote>>(new Map());
  const [nombre, setNombre] = useState('');
  const [firma, setFirma] = useState<string | null>(null);
  const [intento, setIntento] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<ErrorCierre | null>(null);
  // B1: la API pidió la firma (400 `FIRMA_REQUERIDA`) aunque la pantalla no la viera necesaria, p. ej. un «No estaba» en
  // cola tapaba un recogido ya guardado. El bloque aparece y se queda hasta cerrar.
  const [firmaPedida, setFirmaPedida] = useState(false);
  const pideFirma = r.firmaRequerida || firmaPedida;
  const refNombre = useRef<HTMLInputElement>(null);
  const refFirma = useRef<HTMLDivElement>(null);
  const vivo = useRef(true);
  // Se vuelve a poner en `true` al montar: en desarrollo (StrictMode) el efecto se desmonta y se monta otra vez.
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);
  // El bloque que acaba de aparecer por el 400 recibe el foco: es lo siguiente que hay que hacer. Se centra para que el
  // pie fijo no tape el error del nombre.
  useEffect(() => {
    if (!firmaPedida) return;
    refNombre.current?.focus({ preventScroll: true });
    refNombre.current?.scrollIntoView({ block: 'center' });
  }, [firmaPedida]);

  const errNombre = intento && pideFirma && !nombreFirmanteValido(nombre) ? ERROR_NOMBRE : null;
  const errFirma = !pideFirma ? null
    : (intento && !firma) || error === 'firma' ? ERROR_SIN_FIRMA
      : intento && firma && firmaPesada(firma) ? ERROR_FIRMA_PESADA : null;

  // Un cambio a FLIT solo cuenta si la compañía sigue recibiendo directo (la ruta se recarga tras cada rechazo).
  const cambiosVigentes = r.lotes.filter((l) => l.compania.logisticaDestino !== 'flit' && cambios.has(l.compania.id));
  const lotesMostrados: LoteMostrado[] = r.lotes.map((l) => {
    const pasa = l.compania.logisticaDestino !== 'flit' && cambios.has(l.compania.id);
    return { companiaId: l.compania.id, companiaNombre: l.compania.nombre, documentos: l.documentos, destino: pasa ? 'flit' : l.compania.logisticaDestino, pasaPorFlit: pasa };
  });

  const cambiar = (companiaId: number, c: CambioLote | null) => setCambios((prev) => {
    const sig = new Map(prev);
    if (c) sig.set(companiaId, c); else sig.delete(companiaId);
    return sig;
  });

  const cerrar = async () => {
    setIntento(true);
    if (error === 'firma') setError(null);
    if (pideFirma && !nombreFirmanteValido(nombre)) { refNombre.current?.focus(); return; }
    if (pideFirma && (!firma || firmaPesada(firma))) { refFirma.current?.scrollIntoView({ block: 'center' }); return; }
    setEnviando(true);
    setError(null);
    const resultado = await onCerrar({
      firmante: pideFirma && firma ? { nombre: nombre.trim(), firma } : null,
      cambiosAFlit: cambiosVigentes.map((l) => {
        const c = cambios.get(l.compania.id) as CambioLote;
        return { companiaId: l.compania.id, motivoLlegadaId: c.motivoId, ...(c.nota ? { motivoNota: c.nota } : {}) };
      }),
    }, lotesMostrados);
    if (!vivo.current) return;
    setEnviando(false);
    setError(resultado);
    if (resultado === 'firma') setFirmaPedida(true);
    // El motivo ya no sirve: los lotes vuelven a su defecto y se elige de nuevo.
    if (resultado === 'motivo') setCambios(new Map());
  };

  const sinRecogidos = r.recogidos === 0;
  const alerta = error && error !== 'firma' && error !== 'motivo' ? TEXTO_ERROR[error] : null;
  return (
    <section aria-labelledby="cierre-titulo" className="space-y-4">
      <BotonAtras texto="Volver a la parada" onClick={onVolver} disabled={enviando} />
      <div className="space-y-1">
        <TituloPaso id="cierre-titulo">Cerrar la parada</TituloPaso>
        <p className={`mx-0 mt-0 text-base ${T_SECUNDARIO}`}>{p.dto.organismo.nombre} · Recogida {p.dto.recogida.numero}</p>
        <p className={`mx-0 mt-0 text-base font-semibold ${T_PRIMARIO}`}>
          {[
            plural(r.recogidos, 'recogido', 'recogidos'),
            ...(r.noEstaban > 0 ? [`${r.noEstaban} no ${r.noEstaban === 1 ? 'estaba' : 'estaban'}`] : []),
            ...(r.sinTramite > 0 ? [`${r.sinTramite} sin trámite`] : []),
            ...(r.porRevisar > 0 ? [`${r.porRevisar} por revisar`] : []),
          ].join(' · ')}
        </p>
      </div>

      {error === 'motivo' && (
        <InlineAlert tono="warn"><p className="mx-0 mt-0 text-base">{TEXTO_ERROR.motivo.texto}</p></InlineAlert>
      )}

      {sinRecogidos ? (
        <p className={`card mx-0 mt-0 p-4 text-base ${T_PRIMARIO}`}>
          No recogió nada en esta parada. {r.noEstaban === 1 ? 'El que no estaba vuelve' : `Los ${r.noEstaban} vuelven`} a pendientes y la parada se cierra {pideFirma ? 'con la firma de quien entrega.' : 'sin firma.'}
        </p>
      ) : (
        <>
          <LotesPorDestino lotes={r.lotes} cambios={cambios} motivos={motivos} deshabilitado={enviando} onCambiar={cambiar} />
          {r.noEstaban > 0 && (
            <p className={`mx-0 mt-0 text-base ${T_SECUNDARIO}`}>
              {r.noEstaban === 1 ? 'El que no estaba vuelve' : `Los ${r.noEstaban} que no estaban vuelven`} a pendientes.
            </p>
          )}
        </>
      )}

      {pideFirma && (
        <div ref={refFirma}>
          <BloqueFirma grande leyenda="Firma de quien entrega en el organismo" etiquetaNombre="Nombre completo" quien="Firma de quien entrega"
            nombre={nombre} onNombre={(v) => setNombre(v.slice(0, MAX_NOMBRE_FIRMANTE_CIERRE))}
            firma={firma} onFirma={(v) => { setFirma(v); if (error === 'firma') setError(null); }}
            errores={{ nombre: errNombre, firma: errFirma }} deshabilitado={enviando} refNombre={refNombre}
            pie={r.lotes.length > 1 ? <p className={`mx-0 mt-0 text-base ${T_SECUNDARIO}`}>Una firma sirve para las {r.lotes.length} actas: una por compañía. No se pide cédula.</p>
              : r.lotes.length === 1 ? <p className={`mx-0 mt-0 text-base ${T_SECUNDARIO}`}>Con esta firma queda el acta de la compañía.</p> : null} />
        </div>
      )}

      <PieFijo>
        {alerta && (
          <InlineAlert tono={alerta.tono}
            accion={error === 'sin_marcar' ? <button type="button" className={btnContorno} onClick={onVolver}>Volver a la parada</button> : undefined}>
            <p className="mx-0 mt-0 text-base">{alerta.texto}</p>
          </InlineAlert>
        )}
        <button type="button" className={btnPrimarioAncho} disabled={enviando} aria-busy={enviando || undefined} onClick={() => { void cerrar(); }}>
          {enviando ? 'Cerrando…' : 'Cerrar la parada'}
        </button>
      </PieFijo>
    </section>
  );
}

// ── §4.7 Parada cerrada ─────────────────────────────────────────────────────────────────────────────────────────────

const DESTINO_TEXTO = {
  flit: ['va a FLIT.', 'van a FLIT.'],
  pasa: ['pasa por FLIT.', 'pasan por FLIT.'],
  cliente: ['va directo a la compañía.', 'van directo a la compañía.'],
} as const;

function lineaLote(l: { companiaNombre: string; documentos: number }, clave: keyof typeof DESTINO_TEXTO) {
  return `${l.documentos} de ${l.companiaNombre} ${DESTINO_TEXTO[clave][l.documentos === 1 ? 0 : 1]}`;
}

/** Es el aviso persistente del cierre: sin toast (S6). «Volver a Mi ruta» es la única acción. */
export function ParadaCerrada({ estado, onVolver }: { estado: EstadoParadaCerrada; onVolver: () => void }) {
  const { servidor } = estado;
  const lineas = servidor
    ? servidor.lotes.map((l) => ({
      id: l.companiaId,
      texto: lineaLote(l, l.destino === 'flit' ? (l.destinoDefecto === 'flit' ? 'flit' : 'pasa') : 'cliente'),
    }))
    : estado.lotes.map((l) => ({ id: l.companiaId, texto: lineaLote(l, l.pasaPorFlit ? 'pasa' : l.destino === 'flit' ? 'flit' : 'cliente') }));
  // R7: si el destino con el que cerró el servidor no es el que se mostró (la ruta venía del celular), se dice.
  const cambiados = servidor
    ? servidor.lotes.filter((l) => {
      const mostrado = estado.lotes.find((m) => m.companiaId === l.companiaId);
      return mostrado !== undefined && mostrado.destino !== l.destino;
    })
    : [];
  const recogidos = servidor ? servidor.recogidos : estado.recogidos;
  const noEstaban = servidor ? servidor.noEstaba : estado.noEstaban;
  return (
    <section aria-labelledby="cerrada-titulo" className="card space-y-3 p-4">
      <TituloPaso id="cerrada-titulo">
        {servidor
          ? <span className="inline-flex items-center gap-2 text-[color:var(--kit-verde-texto)]"><Check size={26} aria-hidden="true" />Parada cerrada</span>
          : <span className="inline-flex items-center gap-2"><NubeSin size={26} aria-hidden="true" className="shrink-0" />Cierre guardado en el celular</span>}
      </TituloPaso>
      <p className={`mx-0 mt-0 text-base ${T_SECUNDARIO}`}>{estado.organismo} · Recogida {estado.recogida}</p>
      {recogidos > 0 && (
        <div>
          <p className={`mx-0 mt-0 text-base font-semibold ${T_PRIMARIO}`}>{plural(recogidos, 'recogido', 'recogidos')}:</p>
          <ul className={`mx-0 mt-1 list-disc space-y-1 pl-6 text-base ${T_PRIMARIO}`}>
            {lineas.map((l) => <li key={l.id}>{l.texto}</li>)}
          </ul>
        </div>
      )}
      {noEstaban > 0 && (
        <p className={`mx-0 mt-0 text-base ${T_PRIMARIO}`}>{noEstaban} no {noEstaban === 1 ? 'estaba: vuelve' : 'estaban: vuelven'} a pendientes.</p>
      )}
      {cambiados.map((l) => (
        <p key={l.companiaId} className="mx-0 mt-0 text-base font-semibold text-[color:var(--kit-naranja-texto)]">
          Mientras no había señal cambió el destino de {l.companiaNombre}: ahora va {l.destino === 'flit' ? 'a FLIT' : 'directo a la compañía'}.
        </p>
      ))}
      {servidor
        ? recogidos > 0 && <p className={`mx-0 mt-0 text-base ${T_SECUNDARIO}`}>Ya están en «Entregas» para que los lleve.</p>
        : (
          <p className={`mx-0 mt-0 text-base ${T_SECUNDARIO}`}>
            Se envía solo al recuperar la señal. Mientras tanto la parada sigue en su ruta como «Cierre sin enviar» y sus entregas aparecen cuando se envíe. Puede seguir con la siguiente.
          </p>
        )}
      <button type="button" className={btnPrimarioAncho} onClick={onVolver}>Volver a Mi ruta</button>
    </section>
  );
}
