// Épica #14712, bloque 4 — tabla de la bandeja de envíos (UX §2.3). Calca la maqueta aprobada
// (`docs/ux/mockups/epica-14712-envios-maqueta.tsx.txt`, `BandejaMaqueta`): casilla (solo con permiso de enviar),
// ID que abre el registro de envíos, placa, compañía con el estado de su configuración si no está activa, un chip por
// soporte que pide la configuración, «Sin correo del comprador» (booleano: la bandeja no muestra correos) y el último
// envío con su resultado, origen, quién y «Soporte reemplazado».
import type { FilaBandejaEnvioSoportes } from '@operaciones/shared-types';
import StatusChip from '../../components/flit/StatusChip';
import Placa from '../../components/flit/Placa';
import { MenuFila, type OpcionMenuFila } from '../../components/flit/MenuFila';
import { FlitTable, FlitTh, FlitTr } from '../../components/flit/flitPageKit';
import {
  ESTADO_CONFIG, ORIGEN_ENVIO, chipResultado, chipSoporte, fechaCorta, motivoCorto, soloHora, textoFaltan,
} from '../../components/flito/envios/enviosUi';

const secundario = 'text-[color:var(--color-text-secondary)]';

/** Motivo por el que la casilla queda deshabilitada (falta soporte, pausada, ya en cola). `null` = se puede marcar. */
export function bloqueoFila(f: FilaBandejaEnvioSoportes): string | null {
  if (f.segmento === 'en_cola') return 'Ya está en cola';
  if (f.estadoConfig === 'pausada') return `La configuración de ${f.companiaNombre} está pausada`;
  return textoFaltan(f.soportes);
}

export const nombreFila = (f: FilaBandejaEnvioSoportes) => f.idFlit ?? 'Trámite sin ID FLIT';

export interface AccionesFila {
  puedeMarcar: boolean;
  verEnvios?: (f: FilaBandejaEnvioSoportes) => void;
  probar?: (f: FilaBandejaEnvioSoportes) => void;
  reenviar?: (f: FilaBandejaEnvioSoportes) => void;
}

export default function TablaBandeja({ filas, marcados, onAlternar, onMarcarPagina, acciones }: {
  filas: FilaBandejaEnvioSoportes[];
  marcados: ReadonlyMap<string, FilaBandejaEnvioSoportes>;
  onAlternar: (f: FilaBandejaEnvioSoportes) => void;
  onMarcarPagina: (marcar: boolean) => void;
  acciones: AccionesFila;
}) {
  const habilitadas = filas.filter((f) => !bloqueoFila(f));
  const todasPagina = habilitadas.length > 0 && habilitadas.every((f) => marcados.has(f.tramiteId));
  const conMenu = !!(acciones.verEnvios || acciones.probar || acciones.reenviar);

  return (
    <FlitTable label="Trámites para envío de soportes">
      <thead>
        <FlitTr>
          {acciones.puedeMarcar && (
            <FlitTh estrecha>
              <input type="checkbox" aria-label="Marcar todos los de esta página" checked={todasPagina}
                disabled={habilitadas.length === 0} onChange={(e) => onMarcarPagina(e.target.checked)} />
            </FlitTh>
          )}
          <FlitTh>Trámite</FlitTh>
          <FlitTh>Vehículo</FlitTh>
          <FlitTh>Compañía</FlitTh>
          <FlitTh>Soportes</FlitTh>
          <FlitTh>Último envío</FlitTh>
          {conMenu && <FlitTh estrecha><span className="sr-only">Acciones</span></FlitTh>}
        </FlitTr>
      </thead>
      <tbody>
        {filas.map((f) => {
          const bloqueo = bloqueoFila(f);
          const idMotivo = `motivo-envio-${f.tramiteId}`;
          const nombre = nombreFila(f);
          return (
            <FlitTr key={f.tramiteId} marcada={marcados.has(f.tramiteId)}>
              {acciones.puedeMarcar && (
                <td className="px-3 py-2 align-top">
                  <input type="checkbox" aria-label={`Marcar el trámite ${nombre}`} checked={marcados.has(f.tramiteId)}
                    disabled={!!bloqueo} title={bloqueo ?? undefined} aria-describedby={bloqueo ? idMotivo : undefined}
                    onChange={() => onAlternar(f)} />
                  {bloqueo && <span id={idMotivo} className="sr-only">{bloqueo}</span>}
                </td>
              )}
              <td className="px-3 py-2 align-top">
                {acciones.verEnvios ? (
                  <button type="button" aria-label={`Ver los envíos del trámite ${nombre}`} onClick={() => acciones.verEnvios!(f)}
                    className="flit-focus rounded text-sm font-semibold tabular-nums text-[color:var(--color-action)] transition-colors hover:underline hover:underline-offset-2">
                    {nombre}
                  </button>
                ) : <span className="text-sm font-semibold tabular-nums">{nombre}</span>}
                {f.tipoTramite && <div className={`text-xs ${secundario}`}>{f.tipoTramite}</div>}
              </td>
              <td className="px-3 py-2 align-top">
                {f.placa ? <Placa placa={f.placa} formatear={false} size="md" /> : <span className={`text-sm ${secundario}`}>Sin placa</span>}
              </td>
              <td className="px-3 py-2 align-top text-sm">
                <div>{f.companiaNombre}</div>
                {f.estadoConfig !== 'activa' && (
                  <span className="mt-1 block">
                    <StatusChip tone={ESTADO_CONFIG[f.estadoConfig].tone}>{ESTADO_CONFIG[f.estadoConfig].texto}</StatusChip>
                  </span>
                )}
              </td>
              <td className="px-3 py-2 align-top">
                <span className="flex flex-wrap gap-1.5">
                  {f.soportes.map((s) => {
                    const c = chipSoporte(s.tipo, s.estado);
                    return <StatusChip key={s.tipo} tone={c.tone}>{c.texto}</StatusChip>;
                  })}
                  {f.sinCorreoComprador && <StatusChip tone="warning">Sin correo del comprador</StatusChip>}
                </span>
              </td>
              <td className="px-3 py-2 align-top"><UltimoEnvio f={f} /></td>
              {conMenu && (
                <td className="px-3 py-2 align-top">
                  <MenuFila etiqueta={`Acciones del trámite ${nombre}`} opciones={opcionesMenu(f, bloqueo, acciones)} />
                </td>
              )}
            </FlitTr>
          );
        })}
      </tbody>
    </FlitTable>
  );
}

function UltimoEnvio({ f }: { f: FilaBandejaEnvioSoportes }) {
  if (f.segmento === 'en_cola') {
    return (
      <>
        <StatusChip tone="active">En cola</StatusChip>
        {f.proximoIntentoEn && <div className={`mt-0.5 text-xs ${secundario}`}>Sale a las {soloHora(f.proximoIntentoEn)}</div>}
      </>
    );
  }
  const u = f.ultimoEnvio;
  if (!u) return <span className={`text-sm ${secundario}`}>Sin enviar</span>;
  // En la bandeja el envío a prueba se pinta «Enviado» + línea «A prueba» (maqueta); en el detalle, chip «A prueba».
  const chip = chipResultado(u.resultado, 'real');
  const lineas: string[] = [fechaCorta(u.fecha)];
  if (u.resultado !== 'enviado') lineas.push(motivoCorto(u.codigo));
  if (u.origen !== 'automatico') lineas.push(`${ORIGEN_ENVIO[u.origen]}${u.solicitadoPor ? ` · ${u.solicitadoPor.nombre}` : ''}`);
  if (u.reemplazoSoportes) lineas.push('Soporte reemplazado');
  if (u.modo === 'prueba') lineas.push('A prueba');
  return (
    <>
      <StatusChip tone={chip.tone}>{chip.texto}</StatusChip>
      {lineas.map((l) => <div key={l} className={`mt-0.5 text-xs ${secundario}`}>{l}</div>)}
    </>
  );
}

function opcionesMenu(f: FilaBandejaEnvioSoportes, bloqueo: string | null, a: AccionesFila): OpcionMenuFila[] {
  const faltan = textoFaltan(f.soportes);
  const xs: OpcionMenuFila[] = [];
  if (a.verEnvios) xs.push({ id: 'ver', texto: 'Ver envíos', onElegir: () => a.verEnvios!(f) });
  if (a.probar) {
    xs.push({
      id: 'probar', texto: 'Probar envío', onElegir: () => a.probar!(f),
      deshabilitada: !!faltan, motivo: faltan ? 'Faltan soportes para armar el correo' : undefined,
    });
  }
  if (a.reenviar && f.ultimoEnvio) {
    xs.push({
      id: 'reenviar', texto: 'Reenviar', onElegir: () => a.reenviar!(f),
      deshabilitada: !!bloqueo, motivo: bloqueo ?? undefined,
    });
  }
  return xs;
}
