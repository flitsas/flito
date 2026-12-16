// «Activar avisos» en «Mi ruta» (Épica #15021, bloque 5; spec §12). Dos piezas que montan `FlitoRuta` con el mismo
// `useActivarAvisos()`: la tarjeta (bajo los avisos de la página) y la línea del final. Reglas del mensajero
// (bloque 2): botones de 48 px o más, texto de 16 px o más, usted, y una sola primaria («Activar avisos»).
// El aviso del celular solo dice dónde recoger y cuántos documentos son: nunca placas ni datos de personas.
import type { ReactNode } from 'react';
import { Icono } from '../../flit/kit/Icono';
import { flitBtnPrimary } from '../../flit/flitPageKit';
import { esAndroid, esInstalada, esIos } from '../../../lib/push';
import type { ActivarAvisosApi } from './useActivarAvisos';

const CAMPO = { minHeight: 48, fontSize: '1rem' } as const;
const CONTORNO = 'border border-[color:var(--color-border)] bg-[var(--color-surface-elevated)] text-[color:var(--color-action)] transition-colors hover:border-[color:var(--kit-azul)] hover:bg-[var(--kit-hover)] disabled:cursor-not-allowed disabled:opacity-50';
const btnContorno = `flit-focus inline-flex w-full items-center justify-center gap-2 rounded-full px-5 font-semibold ${CONTORNO}`;
const btnPrimario = `${flitBtnPrimary} w-full`;
const enlaceLinea = 'flit-focus inline-flex min-h-12 items-center rounded-full px-3 font-semibold text-[color:var(--color-action)] underline-offset-4 transition-colors hover:bg-[var(--kit-hover)] hover:underline disabled:opacity-50';
const TINTA_1 = { color: 'var(--color-text-primary)' } as const;
const TINTA_2 = { color: 'var(--color-text-secondary)' } as const;
const TITULO = { color: 'var(--color-heading)' } as const;

const ESTADOS_TARJETA = new Set(['listo', 'activando', 'sin-senal', 'error', 'iphone', 'ios-viejo', 'no-soportado', 'denegado']);

function Pasos({ items }: { items: string[] }) {
  return (
    <ol className="mx-0 mt-0 list-none space-y-2 p-0">
      {items.map((t, i) => (
        <li key={t} className="flex gap-3 text-base" style={TINTA_1}>
          <span aria-hidden="true" className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-[color:var(--color-border)] text-sm font-bold">{i + 1}</span>
          <span className="min-w-0 pt-0.5">{t}</span>
        </li>
      ))}
    </ol>
  );
}

/** Los pasos del estado «denegado», solo los del celular en uso (§12.3). */
function pasosDenegado(): string[] {
  if (esIos()) return ['Abra Ajustes › Notificaciones › FLITO.', 'Active «Permitir notificaciones».', 'Vuelva aquí y toque «Ya los permití».'];
  if (esAndroid() && esInstalada()) {
    return ['Mantenga presionado el ícono de FLITO y toque «Información de la aplicación».', 'Entre a «Notificaciones» y actívelas.', 'Vuelva aquí y toque «Ya los permití».'];
  }
  return ['Toque el candado junto a la dirección.', 'Entre a «Permisos» › «Notificaciones» y elija «Permitir».', 'Vuelva aquí y toque «Ya los permití».'];
}

const textoBase = (
  <p className="mx-0 mt-0 text-base" style={TINTA_1}>
    Le avisamos cuando le asignen una parada o una entrega, aunque no tenga FLITO abierto. El aviso solo dice dónde
    recoger y cuántos documentos son: nunca placas ni datos de personas.
  </p>
);

export function TarjetaActivarAvisos({ avisos }: { avisos: ActivarAvisosApi }) {
  const { estado, desdeLinea, sigueBloqueado, activarAhora, ahoraNo, yaLosPermitio } = avisos;
  if (!ESTADOS_TARJETA.has(estado) || (estado === 'activando' && desdeLinea)) return null;

  const ahoraNoBtn = <button type="button" className={btnContorno} style={CAMPO} onClick={ahoraNo}>Ahora no</button>;
  const entendido = <button type="button" className={btnContorno} style={CAMPO} onClick={ahoraNo}>Entendido</button>;
  let titulo = 'Reciba sus paradas en el celular';
  let cuerpo: ReactNode = textoBase;
  let acciones: ReactNode = (
    <>
      <button type="button" className={btnPrimario} style={CAMPO} disabled={estado === 'activando' || estado === 'sin-senal'}
        aria-busy={estado === 'activando' || undefined} onClick={() => activarAhora(false)}>
        {estado === 'activando' ? 'Activando…' : 'Activar avisos'}
      </button>
      {estado !== 'activando' && ahoraNoBtn}
    </>
  );
  let nota: string | null = null;
  if (estado === 'activando') nota = 'Acepte el permiso que le pide el celular.';
  if (estado === 'sin-senal') nota = 'Necesita señal para activar los avisos.';
  if (estado === 'error') {
    titulo = 'No pudimos activar los avisos';
    cuerpo = <p className="mx-0 mt-0 text-base" style={TINTA_1}>Revise la señal e inténtelo de nuevo. Su ruta sigue funcionando igual.</p>;
    acciones = <><button type="button" className={btnPrimario} style={CAMPO} onClick={() => activarAhora(false)}>Reintentar</button>{ahoraNoBtn}</>;
  }
  if (estado === 'iphone') {
    titulo = 'Reciba sus paradas en el iPhone';
    cuerpo = (
      <>
        <p className="mx-0 mt-0 text-base" style={TINTA_1}>En iPhone, los avisos llegan solo si abre FLITO desde su ícono en la pantalla de inicio:</p>
        <Pasos items={[
          'Toque Compartir (el cuadro con la flecha hacia arriba), en la barra de Safari.',
          'Elija «Agregar a pantalla de inicio» y toque «Agregar».',
          'Abra FLITO desde ese ícono y toque «Activar avisos».',
        ]} />
      </>
    );
    acciones = ahoraNoBtn;
  }
  if (estado === 'ios-viejo') {
    titulo = 'Su iPhone necesita una actualización para recibir avisos';
    cuerpo = (
      <p className="mx-0 mt-0 text-base" style={TINTA_1}>
        Los avisos funcionan desde iOS 16.4. Actualícelo en Ajustes › General › Actualización de software. Mientras tanto,
        revise «Mi ruta» al empezar el día.
      </p>
    );
    acciones = entendido;
  }
  if (estado === 'no-soportado') {
    titulo = 'Este navegador no puede mostrar avisos';
    cuerpo = (
      <p className="mx-0 mt-0 text-base" style={TINTA_1}>
        Para recibir sus paradas en el celular, abra FLITO en Chrome o instálelo en su celular. Mientras tanto, revise «Mi
        ruta» al empezar el día.
      </p>
    );
    acciones = entendido;
  }
  if (estado === 'denegado') {
    titulo = 'Los avisos están bloqueados en este celular';
    cuerpo = (
      <>
        <p className="mx-0 mt-0 text-base" style={TINTA_1}>El celular ya no vuelve a preguntar. Para recibirlos, permítalos usted:</p>
        <Pasos items={pasosDenegado()} />
      </>
    );
    acciones = <><button type="button" className={btnContorno} style={CAMPO} onClick={yaLosPermitio}>Ya los permití</button>{ahoraNoBtn}</>;
    if (sigueBloqueado) nota = 'Siguen bloqueados. Revise los pasos e inténtelo de nuevo.';
  }
  return (
    <section aria-labelledby="activar-avisos-titulo" className="card space-y-3 p-4" data-testid="activar-avisos">
      <div className="flex items-start gap-3">
        <Icono nombre={estado === 'error' || estado === 'denegado' ? 'alerta' : 'celular'} disco size={44} />
        <h2 id="activar-avisos-titulo" className="mx-0 mt-0 pt-1 text-lg font-bold leading-snug" style={TITULO}>{titulo}</h2>
      </div>
      {cuerpo}
      <div className="space-y-2">{acciones}</div>
      <p role="status" className="m-0 text-base empty:hidden" style={estado === 'denegado' ? { color: 'var(--kit-rojo-texto)' } : TINTA_2}>{nota}</p>
    </section>
  );
}

/** La línea del final de «Mi ruta»: «activos · Desactivar», «apagados · Activar avisos» o «Activando…». */
export function LineaAvisos({ avisos }: { avisos: ActivarAvisosApi }) {
  const { estado, desdeLinea, ocupado, activarAhora, desactivarAhora } = avisos;
  const activandoEnLinea = desdeLinea && estado === 'activando';
  if (estado !== 'activo' && estado !== 'pospuesto' && !activandoEnLinea) return null;
  return (
    <p className="linea-avisos m-0 flex flex-wrap items-center gap-x-1 border-t border-[color:var(--color-border)] pt-3 text-base" style={TINTA_2} data-testid="linea-avisos">
      <Icono nombre="campana" size={18} />
      {activandoEnLinea ? (
        <span role="status" className="min-h-12 py-3">Activando… Acepte el permiso que le pide el celular.</span>
      ) : estado === 'activo' ? (
        <>
          <span>Avisos activos en este celular ·</span>
          <button type="button" className={enlaceLinea} disabled={ocupado} aria-busy={ocupado || undefined} onClick={desactivarAhora}>Desactivar</button>
        </>
      ) : (
        <>
          <span>Avisos apagados en este celular ·</span>
          <button type="button" className={enlaceLinea} onClick={() => activarAhora(true)}>Activar avisos</button>
        </>
      )}
    </p>
  );
}
