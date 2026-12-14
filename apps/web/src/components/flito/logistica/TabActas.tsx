// FLITO Logística — pestaña Actas (HU #14353): cuatro estados, tabla desde `lg` y tarjetas por debajo, también para
// Operaciones. Un 500 ya no se ve como «Aún no hay actas». Sin aviso ni filtro por fecha de corte: la pantalla calla
// (ADR-0039 §6.5), y el vacío es el mismo con o sin actas anteriores.
// Épica #15021, B3U-b (UX §10.1, G11–G13): «Despachar» con sesión en las actas con viaje, «Recibir en «En camino»» en
// lugar de «Firmar llegada» (D4), el subtítulo de origen del tramo, «La transportadora entregó» (P7), «Anular
// programación» (P13) y, al proveedor, sin «Despachar» en lo que sale de FLIT (P14).
// Épica #15021 (B5U, delta §9.2): «Entregas» la reutiliza por segmento (por despachar, en ruta y cerradas). Con
// `segmento`, el h2 y la línea los pone la sección y la tabla lleva su nombre; «Cerradas» suma el PDF.
import type { ActaFilaLogistica } from '@operaciones/shared-types';
import { FlitCard, FlitEmpty, FlitTable, FlitTh, FlitTr, flitBtnPrimary, flitBtnPrimaryStyle, flitBtnSecondary, flitBtnSecondaryStyle } from '../../flit/flitPageKit';
import StatusChip from '../../flit/StatusChip';
import { AvisoNoActualizado, BarraEsqueleto, BotonFila, BotonTarjetaPeligro, EsqueletoTarjetas, TONO_ACTA, TarjetaError, fecha, useDesdeLg } from './consolaLogistica';
import { TINTA_2 } from './hoy/piezasHoy';
import { textoDireccionEntrega } from '../../../lib/tramos';

export interface PermisosActas {
  ver: boolean;
  despachar: boolean;
  devolver: boolean;
  /** `logistica.actas.operar_ajenas`: opera viajes de otros mensajeros. El API la exige para devolver la paquetería. */
  operarAjenas: boolean;
  /** «Recibir en «En camino»» (D4): lleva a esa pestaña. Sustituye a «Firmar llegada». */
  recibirEnCamino: boolean;
  /** «La transportadora entregó» (P7): solo Operaciones. */
  entregarTransportadora: boolean;
  /** «Anular programación» (P13). */
  anularProgramacion: boolean;
}

interface Props {
  actas: ActaFilaLogistica[] | null;
  fallo: boolean;
  desactualizado: boolean;
  onReintentar: () => void;
  esProveedor: boolean;
  vacio: string;
  permisos: PermisosActas;
  onVer: (a: ActaFilaLogistica) => void;
  onDespachar: (a: ActaFilaLogistica) => void;
  onDevolver: (a: ActaFilaLogistica) => void;
  onRecibirEnCamino: (a: ActaFilaLogistica) => void;
  onTransportadoraEntrego: (a: ActaFilaLogistica) => void;
  onAnularProgramacion: (a: ActaFilaLogistica) => void;
  segmento?: SegmentoActas;
  /** El PDF en la fila (`logistica.actas.descargar`); «Entregas › Cerradas». */
  onPdf?: (a: ActaFilaLogistica) => void;
}

export type SegmentoActas = 'por-despachar' | 'en-ruta' | 'cerradas';
const NOMBRE_TABLA: Record<SegmentoActas, string> = {
  'por-despachar': 'Entregas por despachar', 'en-ruta': 'Entregas en ruta', cerradas: 'Entregas cerradas',
};

const TITULO = <h2 className="mb-3 text-lg font-bold" style={{ color: 'var(--color-action)' }}>Actas</h2>;
const COLUMNAS = ['w-48', 'w-10', 'w-28', 'w-20', 'w-32'];

const nombreDe = (a: ActaFilaLogistica) => a.companiaNombre ?? 'sin compañía';
const accionesDe = (a: ActaFilaLogistica, p: PermisosActas, esProveedor: boolean) => {
  const t = a.tramo ?? null;
  return {
    // P14: lo que sale de FLIT lo despacha el personal de FLITO, nunca el proveedor.
    despachar: p.despachar && a.estado === 'generada' && !(esProveedor && t?.origen === 'flit'),
    recibir: p.recibirEnCamino && a.punto === 'flit' && a.estado === 'despachada' && !!a.trasladoId,
    transportadora: p.entregarTransportadora && !!a.trasladoId && t?.medio === 'paqueteria' && t.estado === 'en_ruta',
    anular: p.anularProgramacion && a.estado === 'generada' && !!a.trasladoId
      && t?.eventoOrigen === 'entrega_programada' && t.estado === 'registrado',
    // La paquetería no tiene mensajero: el API (`exigirPropia`) solo deja devolverla a quien opera viajes ajenos.
    devolver: p.devolver && a.estado === 'despachada' && (t?.medio !== 'paqueteria' || p.operarAjenas),
  };
};
/** Con viaje se despacha con sesión (sin firma); el acta vieja, sin viaje, sigue firmándose. */
const textoDespachar = (a: ActaFilaLogistica) => (a.trasladoId ? 'Despachar' : 'Firmar y despachar');

/** De dónde sale o a dónde va el viaje, bajo el nombre de la empresa (UX §10.1). */
export function subtituloOrigen(a: ActaFilaLogistica, esProveedor: boolean): string | null {
  const t = a.tramo ?? null;
  if (t?.origen === 'flit') {
    if (t.medio === 'paqueteria') {
      return ['Desde FLIT · paquetería', t.transportadora, t.guia ? `guía ${t.guia}` : null].filter(Boolean).join(' · ');
    }
    if (t.medio === 'tercero') return 'Desde FLIT · lo recogió un tercero';
    if (t.eventoOrigen === 'entrega_programada') {
      return esProveedor && a.estado === 'generada'
        ? 'Desde FLIT. Operaciones de FLITO la despacha cuando su mensajero pase por ella.'
        : 'Desde FLIT · entrega programada';
    }
    return 'Desde FLIT';
  }
  if (a.punto === 'flit') return esProveedor ? 'A FLIT. Operaciones de FLITO confirma la recepción.' : 'A FLIT';
  return null;
}

/**
 * Épica #15055: la calle del acta que va al cliente, bajo el nombre de la empresa: «dirección · municipio». Es la copia
 * del acta (nunca la libreta) y solo se pinta. Actas a FLIT o sin tramo (legado): sin línea (`null`).
 */
export function direccionDeActa(a: ActaFilaLogistica): string | null {
  const t = a.tramo ?? null;
  return a.punto === 'flit' || !t ? null : textoDireccionEntrega(t);
}

/** La línea de dirección de la fila y de la tarjeta (texto plano, envuelve en móvil). */
function LineaDireccion({ a }: { a: ActaFilaLogistica }) {
  const texto = direccionDeActa(a);
  return texto ? <div className={`mt-0.5 break-words text-xs ${TINTA_2}`}>{texto}</div> : null;
}

export default function TabActas(p: Props) {
  const desdeLg = useDesdeLg();
  const titulo = p.segmento ? null : TITULO;
  if (!p.actas && p.fallo) return <TarjetaError texto="No se pudieron cargar las actas. Inténtelo de nuevo." onReintentar={p.onReintentar} />;
  if (!p.actas) {
    return (
      <div role="status" aria-busy="true" aria-label="Cargando actas…">
        {desdeLg ? (
          <FlitCard>
            {titulo}
            <FlitTable>
              <thead><FlitTr><FlitTh>Empresa</FlitTh><FlitTh>Licencias</FlitTh><FlitTh>Mensajero</FlitTh><FlitTh>Estado</FlitTh><FlitTh>Acciones</FlitTh></FlitTr></thead>
              <tbody>{[0, 1, 2].map((i) => <FlitTr key={i}>{COLUMNAS.map((w) => <td key={w} className="px-4 py-3"><BarraEsqueleto w={w} /></td>)}</FlitTr>)}</tbody>
            </FlitTable>
          </FlitCard>
        ) : <EsqueletoTarjetas />}
      </div>
    );
  }
  return (
    <>
      {p.desactualizado && <AvisoNoActualizado onReintentar={p.onReintentar} />}
      {p.actas.length === 0 ? (
        <FlitCard>{titulo}<FlitEmpty>{p.vacio}</FlitEmpty></FlitCard>
      ) : desdeLg ? <Tabla {...p} actas={p.actas} /> : <Tarjetas {...p} actas={p.actas} />}
    </>
  );
}

function Tabla({
  actas, esProveedor, permisos, onVer, onDespachar, onDevolver, onRecibirEnCamino, onTransportadoraEntrego, onAnularProgramacion, segmento, onPdf,
}: Props & { actas: ActaFilaLogistica[] }) {
  return (
    <FlitCard>
      {segmento ? null : TITULO}
      <FlitTable label={segmento ? NOMBRE_TABLA[segmento] : 'Actas'}>
        <thead>
          <FlitTr>
            <FlitTh>Empresa</FlitTh><FlitTh>Licencias</FlitTh><FlitTh>Mensajero</FlitTh><FlitTh>Estado</FlitTh>
            {!esProveedor && <FlitTh>Receptor</FlitTh>}<FlitTh>Acciones</FlitTh>
          </FlitTr>
        </thead>
        <tbody>
          {actas.map((a) => {
            const puede = accionesDe(a, permisos, esProveedor);
            const nombre = nombreDe(a);
            const sub = subtituloOrigen(a, esProveedor);
            return (
              <FlitTr key={a.id}>
                <td className="px-4 py-2 text-sm">
                  {a.companiaNombre ?? '—'}
                  <LineaDireccion a={a} />
                  {sub && <div className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>{sub}</div>}
                </td>
                <td className="px-4 py-2 text-sm tabular-nums">{a.documentos}</td>
                <td className="px-4 py-2 text-sm">{a.mensajeroNombre ?? '—'}</td>
                <td className="px-4 py-2"><StatusChip tone={TONO_ACTA[a.estado] ?? 'neutral'}>{a.estadoLabel}</StatusChip></td>
                {!esProveedor && <td className="px-4 py-2 text-sm">{a.receptorNombre ? `${a.receptorNombre} · ${fecha(a.entregadoEn)}` : '—'}</td>}
                <td className="px-4 py-2">
                  <div className="flex flex-wrap gap-1">
                    {permisos.ver && <BotonFila aria={`Ver acta de ${nombre}`} onClick={() => onVer(a)}>Ver</BotonFila>}
                    {onPdf && <BotonFila aria={`Descargar el PDF del acta de ${nombre}`} onClick={() => onPdf(a)}>PDF</BotonFila>}
                    {puede.despachar && <BotonFila aria={`${textoDespachar(a)} acta de ${nombre}`} onClick={() => onDespachar(a)}>{textoDespachar(a)}</BotonFila>}
                    {puede.recibir && <BotonFila aria={`Recibir en «En camino» el acta de ${nombre}`} onClick={() => onRecibirEnCamino(a)}>Recibir en «En camino»</BotonFila>}
                    {puede.transportadora && <BotonFila aria={`La transportadora entregó el acta de ${nombre}`} onClick={() => onTransportadoraEntrego(a)}>La transportadora entregó</BotonFila>}
                    {puede.anular && <BotonFila peligro aria={`Anular programación de ${nombre}`} onClick={() => onAnularProgramacion(a)}>Anular programación</BotonFila>}
                    {puede.devolver && <BotonFila peligro aria={`Devolver acta de ${nombre}`} onClick={() => onDevolver(a)}>Devolver</BotonFila>}
                  </div>
                </td>
              </FlitTr>
            );
          })}
        </tbody>
      </FlitTable>
    </FlitCard>
  );
}

function Tarjetas({
  actas, esProveedor, permisos, onVer, onDespachar, onDevolver, onRecibirEnCamino, onTransportadoraEntrego, onAnularProgramacion, onPdf,
}: Props & { actas: ActaFilaLogistica[] }) {
  const sec = { color: 'var(--color-text-secondary)' } as const;
  return (
    <ul className="space-y-3">
      {actas.map((a) => {
        const puede = accionesDe(a, permisos, esProveedor);
        const nombre = nombreDe(a);
        const sub = subtituloOrigen(a, esProveedor);
        return (
          <li key={a.id}>
            <article className="rounded-xl border bg-flit-card p-3" style={{ borderColor: 'var(--color-border)' }}>
              <div className="break-words font-semibold" style={{ color: 'var(--color-text-primary)' }}>{a.companiaNombre ?? '—'}</div>
              <LineaDireccion a={a} />
              <div className="mt-1 flex flex-wrap items-center gap-2 text-sm" style={sec}>
                <StatusChip tone={TONO_ACTA[a.estado] ?? 'neutral'}>{a.estadoLabel}</StatusChip>
                <span className="tabular-nums">{a.documentos} {a.documentos === 1 ? 'licencia' : 'licencias'}</span>
              </div>
              <div className="mt-1 text-sm" style={sec}>{a.mensajeroNombre ? `Mensajero: ${a.mensajeroNombre}` : a.estado === 'generada' ? 'Sin mensajero' : 'Mensajero: —'}</div>
              {!esProveedor && a.receptorNombre && <div className="mt-1 text-sm" style={sec}>Receptor: {a.receptorNombre} · {fecha(a.entregadoEn)}</div>}
              {sub && <p className="mt-1 text-xs" style={{ color: 'var(--color-text-tertiary)' }}>{sub}</p>}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                {puede.despachar && <button type="button" className={`${flitBtnPrimary} w-full justify-center`} style={flitBtnPrimaryStyle} aria-label={`${textoDespachar(a)} acta de ${nombre}`} onClick={() => onDespachar(a)}>{textoDespachar(a)}</button>}
                {puede.recibir && <button type="button" className={`${flitBtnPrimary} w-full justify-center`} style={flitBtnPrimaryStyle} aria-label={`Recibir en «En camino» el acta de ${nombre}`} onClick={() => onRecibirEnCamino(a)}>Recibir en «En camino»</button>}
                {puede.transportadora && <button type="button" className={`${flitBtnPrimary} w-full justify-center`} style={flitBtnPrimaryStyle} aria-label={`La transportadora entregó el acta de ${nombre}`} onClick={() => onTransportadoraEntrego(a)}>La transportadora entregó</button>}
                {permisos.ver && <button type="button" className={flitBtnSecondary} style={flitBtnSecondaryStyle} aria-label={`Ver acta de ${nombre}`} onClick={() => onVer(a)}>Ver</button>}
                {onPdf && <button type="button" className={flitBtnSecondary} style={flitBtnSecondaryStyle} aria-label={`Descargar el PDF del acta de ${nombre}`} onClick={() => onPdf(a)}>PDF</button>}
                {puede.anular && <BotonTarjetaPeligro aria={`Anular programación de ${nombre}`} onClick={() => onAnularProgramacion(a)}>Anular programación</BotonTarjetaPeligro>}
                {puede.devolver && <BotonTarjetaPeligro aria={`Devolver acta de ${nombre}`} onClick={() => onDevolver(a)}>Devolver</BotonTarjetaPeligro>}
              </div>
            </article>
          </li>
        );
      })}
    </ul>
  );
}
