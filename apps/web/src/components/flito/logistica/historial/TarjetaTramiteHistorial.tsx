// Tarjeta de un trámite en el resultado de «Historial» (Épica #15021, bloque 5; spec §7.5). El tipo y el número, la
// línea compañía · proveedor · aprobación, el chip del estado en la logística, la tabla de documentos y tres acordeones:
// «Línea de tiempo» (se carga al abrirlo; abierto solo en la primera tarjeta), «Actas» y «Viajes» (solo si hay; sin
// costo). Nada del titular: el DTO no lo trae.
import { useState } from 'react';
import {
  ESTADO_LOGISTICA_SIMPLE_LABEL, ESTADO_TRASLADO_LOGISTICA_LABEL, MEDIO_TRAMO_LABEL,
  type ActaHistorialDto, type DestinoDocumentoHistorial, type DocumentoHistorialDto, type EstadoTrasladoLogistica,
  type HistorialPlacaDto, type ViajeHistorialDto,
} from '@operaciones/shared-types';
import FlitAcordeon from '../../../flit/FlitAcordeon';
import StatusChip, { type ChipTone } from '../../../flit/StatusChip';
import ChipVigenciaTramite from '../../../flit/ChipVigenciaTramite';
import { ErrorVista } from '../../../flit/Cargador';
import { FlitTable, FlitTh, FlitTr, flitBtnSecondarySm } from '../../../flit/flitPageKit';
import LineaTiempo, { EsqueletoLinea, useLineaTiempo } from '../LineaTiempo';
import { diaCorto, fechaHito, textoHito } from '../lineaTiempoTextos';
import { TONO_ACTA, TONO_SIMPLE } from '../consolaLogistica';

const TINTA_1 = 'text-[color:var(--color-text-primary)]';
const TINTA_2 = 'text-[color:var(--color-text-secondary)]';
const TD = 'px-3.5 py-2 align-top text-sm';

const DOCUMENTO: Record<DocumentoHistorialDto['tipoDocumento'], string> = { licencia_transito: 'Licencia de tránsito', placa: 'Placa' };
const DESTINO: Record<DestinoDocumentoHistorial, string> = {
  pasa_por_flit: 'Pasa por FLIT y va al cliente',
  directo_al_cliente: 'Va directo al cliente',
  lo_gestiona_el_cliente: 'Lo gestiona el cliente',
  llega_por_correo: 'Llega por correo a FLIT',
};
const TONO_TRASLADO: Record<EstadoTrasladoLogistica, ChipTone> = {
  registrado: 'neutral', en_ruta: 'warning', entregado: 'success', devuelto: 'danger', anulado: 'neutral',
};
const PUNTO_ACTA: Record<ActaHistorialDto['punto'], string> = { organismo: 'Organismo', flit: 'Llegada a FLIT', cliente: 'Cliente' };

/** «Dónde está», con el «desde» cuando lo hay. */
function dondeEsta(d: DocumentoHistorialDto): string {
  const desde = d.desde ? ` desde el ${diaCorto(d.desde)}` : '';
  switch (d.ubicacion) {
    case 'organismo': return `En el organismo${desde}`;
    case 'en_ot': return `En una OT de recogida${desde}`;
    case 'en_camino_a_flit': return `En camino a FLIT${desde}`;
    case 'en_flit': return `En FLIT${desde}`;
    case 'en_camino_al_cliente': return `En camino al cliente${desde}`;
    case 'entregado': return d.desde ? `Entregada el ${diaCorto(d.desde)}` : 'Entregada';
    case 'devuelto': return d.desde ? `Devuelta el ${diaCorto(d.desde)}` : 'Devuelta';
    case 'fuera_de_flito': return 'No la recoge FLITO';
    case 'sin_recogida': return 'Salió de los pendientes en la depuración inicial';
    default: return '—';
  }
}

/** El chip «Estado» del documento: los días (con su alerta) o el cierre. */
function estadoDocumento(d: DocumentoHistorialDto): { texto: string; tono: ChipTone } | null {
  if (d.dias != null) return d.alerta ? { texto: `Día ${d.dias} · alerta`, tono: 'danger' } : { texto: `Día ${d.dias}`, tono: d.dias <= 1 ? 'neutral' : 'warning' };
  switch (d.ubicacion) {
    case 'entregado': return { texto: 'Entregada', tono: 'success' };
    case 'devuelto': return { texto: 'Devuelta', tono: 'danger' };
    case 'fuera_de_flito': return { texto: 'Lo gestiona el cliente', tono: 'neutral' };
    case 'sin_recogida': return { texto: 'Cierre histórico', tono: 'draft' };
    case 'en_camino_a_flit':
    case 'en_camino_al_cliente': return { texto: 'En camino', tono: 'active' };
    default: return null;
  }
}

const tramo = (v: ViajeHistorialDto) => `${v.origen === 'flit' ? 'FLIT' : (v.organismoNombre ?? 'Organismo')} → ${v.destino === 'flit' ? 'FLIT' : (v.companiaNombre ?? 'Cliente')}`;
const medio = (v: ViajeHistorialDto) => `${MEDIO_TRAMO_LABEL[v.medio] ?? v.medio}${v.transportadora ? ` · ${v.transportadora}` : ''}`;

function SeccionLinea({ t, primero }: { t: HistorialPlacaDto; primero: boolean }) {
  const [abierta, setAbierta] = useState(primero);
  const { datos, fase, pedida, reintentar } = useLineaTiempo(t.tramiteId, abierta);
  if (fase === 'prohibido') return null;
  const hitos = datos?.hitos ?? [];
  const ultimo = hitos[0];
  // Delta §9.2: cerrada y sin cargar, «Último movimiento: {fecha}»; cargada, el último hito, su fecha y el conteo.
  const resumen = pedida && fase === 'lista'
    ? (ultimo ? `${textoHito(ultimo).titulo} · ${fechaHito(ultimo.fecha)}` : undefined)
    : (t.ultimoMovimientoEn ? `Último movimiento: ${fechaHito(t.ultimoMovimientoEn)}` : undefined);
  return (
    <FlitAcordeon titulo="Línea de tiempo" cantidad={fase === 'lista' ? hitos.length : undefined} abierto={abierta}
      onToggle={() => setAbierta((x) => !x)} resumen={resumen}>
      {fase === 'cargando' && <EsqueletoLinea etiqueta="Cargando la línea de tiempo…" />}
      {fase === 'error' && <ErrorVista texto="No pudimos cargar la línea de tiempo." onReintentar={reintentar} />}
      {fase === 'lista' && hitos.length === 0 && <p className={`m-0 text-sm ${TINTA_2}`}>Todavía no tiene movimientos en la logística.</p>}
      {fase === 'lista' && hitos.length > 0 && <LineaTiempo hitos={hitos} />}
    </FlitAcordeon>
  );
}

export default function TarjetaTramiteHistorial({ t, primero, puedeVerActa, puedePdf, onVerActa, onPdf }: {
  t: HistorialPlacaDto;
  primero: boolean;
  puedeVerActa: boolean;
  puedePdf: boolean;
  onVerActa: (actaId: string) => void;
  onPdf: (actaId: string) => void;
}) {
  const [actasAbiertas, setActasAbiertas] = useState(false);
  const [viajesAbiertos, setViajesAbiertos] = useState(false);
  const idTitulo = `historial-tramite-${t.tramiteId}`;
  const linea = [t.compania?.nombre, t.proveedor?.nombre, t.aprobadoEn ? `aprobado el ${diaCorto(t.aprobadoEn)}` : null].filter(Boolean).join(' · ');
  const actas = t.actas ?? [];
  const viajes = t.viajes ?? [];

  return (
    <article aria-labelledby={idTitulo} className="card mt-0! space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 id={idTitulo} className={`m-0 text-base font-semibold ${TINTA_1}`}>{t.tipoTramite} · Trámite {t.idFlit}</h3>
          {linea && <p className={`mx-0 mb-0 mt-0.5 text-sm ${TINTA_2}`}>{linea}</p>}
        </div>
        <span className="flex flex-wrap justify-end gap-1">
          <StatusChip tone={TONO_SIMPLE[t.estadoSimple]}>{ESTADO_LOGISTICA_SIMPLE_LABEL[t.estadoSimple]}</StatusChip>
          {t.vigencia !== 'vigente' && <ChipVigenciaTramite vigencia={t.vigencia} />}
        </span>
      </header>

      <FlitTable label={`Documentos del trámite ${t.idFlit}`}>
        <thead><tr><FlitTh>Documento</FlitTh><FlitTh>Destino</FlitTh><FlitTh>Dónde está</FlitTh><FlitTh>Estado</FlitTh></tr></thead>
        <tbody>
          {t.documentos.map((d) => {
            const estado = estadoDocumento(d);
            return (
              <FlitTr key={d.tipoDocumento}>
                <td className={`${TD} font-semibold`}>{DOCUMENTO[d.tipoDocumento] ?? d.tipoDocumento}</td>
                <td className={TD}>{DESTINO[d.destino] ?? '—'}</td>
                <td className={TD}>{dondeEsta(d)}</td>
                <td className={TD}>{estado ? <StatusChip tone={estado.tono}>{estado.texto}</StatusChip> : '—'}</td>
              </FlitTr>
            );
          })}
        </tbody>
      </FlitTable>

      <div className="space-y-3 border-t border-[color:var(--color-border)] pt-3">
        <SeccionLinea t={t} primero={primero} />
        {actas.length > 0 && (
          <FlitAcordeon titulo="Actas" cantidad={actas.length} abierto={actasAbiertas} onToggle={() => setActasAbiertas((x) => !x)}
            resumen={actas.map((a) => `${PUNTO_ACTA[a.punto]} (${a.estadoLabel.toLowerCase()})`).join(' · ')}>
            <FlitTable label={`Actas del trámite ${t.idFlit}`}>
              <thead><tr><FlitTh>Dónde</FlitTh><FlitTh>Estado</FlitTh><FlitTh>Fecha</FlitTh><FlitTh><span className="sr-only">Acciones</span></FlitTh></tr></thead>
              <tbody>
                {actas.map((a) => (
                  <FlitTr key={a.id}>
                    <td className={`${TD} font-semibold`}>{PUNTO_ACTA[a.punto]}</td>
                    <td className={TD}><StatusChip tone={TONO_ACTA[a.estado] ?? 'neutral'}>{a.estadoLabel}</StatusChip></td>
                    <td className={TD}>{fechaHito(a.entregadoEn ?? a.creadoEn)}</td>
                    <td className={`${TD} whitespace-nowrap text-right`}>
                      <span className="inline-flex flex-wrap justify-end gap-2">
                        {puedeVerActa && (
                          <button type="button" className={flitBtnSecondarySm} aria-label={`Ver acta (${PUNTO_ACTA[a.punto]})`} onClick={() => onVerActa(a.id)}>Ver acta</button>
                        )}
                        {puedePdf && (
                          <button type="button" className={flitBtnSecondarySm} aria-label={`Descargar el PDF del acta (${PUNTO_ACTA[a.punto]})`} onClick={() => onPdf(a.id)}>PDF</button>
                        )}
                      </span>
                    </td>
                  </FlitTr>
                ))}
              </tbody>
            </FlitTable>
          </FlitAcordeon>
        )}
        {viajes.length > 0 && (
          <FlitAcordeon titulo="Viajes" cantidad={viajes.length} abierto={viajesAbiertos} onToggle={() => setViajesAbiertos((x) => !x)}
            resumen={viajes.map(tramo).join(' · ')}>
            <FlitTable label={`Viajes del trámite ${t.idFlit}`}>
              <thead><tr><FlitTh>Tramo</FlitTh><FlitTh>Medio</FlitTh><FlitTh>Guía</FlitTh><FlitTh>Fecha</FlitTh><FlitTh>Estado</FlitTh></tr></thead>
              <tbody>
                {viajes.map((v) => (
                  <FlitTr key={v.trasladoId}>
                    <td className={TD}>{tramo(v)}</td>
                    <td className={TD}>{medio(v)}</td>
                    <td className={`${TD} tabular-nums`}>{v.guia ?? '—'}</td>
                    <td className={TD}>{diaCorto(v.fecha)}</td>
                    <td className={TD}><StatusChip tone={TONO_TRASLADO[v.estado] ?? 'neutral'}>{ESTADO_TRASLADO_LOGISTICA_LABEL[v.estado] ?? v.estado}</StatusChip></td>
                  </FlitTr>
                ))}
              </tbody>
            </FlitTable>
          </FlitAcordeon>
        )}
      </div>
    </article>
  );
}
