// SOLO MAQUETA (Épica #15021, B5U): «Activar avisos» del mensajero en «Mi ruta». La lista de paradas está
// resumida (el detalle es de la maqueta del bloque 2); aquí importa la tarjeta, sus estados y la línea del final.
// Reglas del mensajero (bloque 2): botones de 48 px o más, texto de 16 px o más, trato de usted, una primaria.
// El permiso del celular se pide SOLO dentro del clic de «Activar avisos» (gesto del usuario), nunca al cargar.
import { useRef, useState, type ReactNode } from 'react';
import PageHeaderCard from '@/components/flit/PageHeaderCard';
import { Icono } from '@/components/flit/kit/Icono';
import { toastOk } from '@/components/flit/ToastFlito';
import { flitBtnPrimary } from '@/components/flit/flitPageKit';
import QueEstaViendo from './QueEstaViendo';
import { CIA_NORTE, ORG_LOMA, ORG_SANTA, VISTA } from './mocks';

type EstadoPush =
  | 'listo' | 'activando' | 'iphone' | 'ios-viejo' | 'no-soportado' | 'denegado' | 'error' | 'sin-senal'
  | 'activo' | 'pospuesto' | 'oculto';

const DE_VISTA: Record<string, EstadoPush> = {
  'ruta-activar': 'listo', 'ruta-activando': 'activando', 'ruta-iphone': 'iphone', 'ruta-ios-viejo': 'ios-viejo',
  'ruta-no-soportado': 'no-soportado', 'ruta-denegado': 'denegado', 'ruta-error': 'error', 'ruta-sin-senal': 'sin-senal',
  'ruta-activo': 'activo', 'ruta-pospuesto': 'pospuesto',
};

const CAMPO = { minHeight: 48, fontSize: '1rem' } as const;
const CONTORNO = 'border border-[color:var(--color-border)] bg-[var(--color-surface-elevated)] text-[color:var(--color-action)] transition-colors hover:border-[color:var(--kit-azul)] hover:bg-[var(--kit-hover)] disabled:cursor-not-allowed disabled:opacity-50';
const btnContorno = `flit-focus inline-flex w-full items-center justify-center gap-2 rounded-full px-5 font-semibold ${CONTORNO}`;
const btnPrimario = `${flitBtnPrimary} w-full`;
const enlaceLinea = 'flit-focus inline-flex min-h-12 items-center rounded-full px-3 font-semibold text-[color:var(--color-action)] underline-offset-4 transition-colors hover:bg-[var(--kit-hover)] hover:underline';
const tinta1 = { color: 'var(--color-text-primary)' } as const;
const tinta2 = { color: 'var(--color-text-secondary)' } as const;
const tituloH = { color: 'var(--color-heading)' } as const;

function Pasos({ items }: { items: string[] }) {
  return (
    <ol className="m-0 list-none space-y-2 p-0">
      {items.map((t, i) => (
        <li key={t} className="flex gap-3 text-base" style={tinta1}>
          <span aria-hidden="true" className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-[color:var(--color-border)] text-sm font-bold">{i + 1}</span>
          <span className="min-w-0 pt-0.5">{t}</span>
        </li>
      ))}
    </ol>
  );
}

function TarjetaAvisos({ estado, onActivar, onAhoraNo, onYaPermitio, sigueBloqueado }: {
  estado: EstadoPush; onActivar: () => void; onAhoraNo: () => void; onYaPermitio: () => void; sigueBloqueado: boolean;
}) {
  const ahoraNo = <button type="button" className={btnContorno} style={CAMPO} onClick={onAhoraNo}>Ahora no</button>;
  const entendido = <button type="button" className={btnContorno} style={CAMPO} onClick={onAhoraNo}>Entendido</button>;
  let titulo = 'Reciba sus paradas en el celular';
  let cuerpo: ReactNode = (
    <p className="m-0 text-base" style={tinta1}>
      Le avisamos cuando le asignen una parada o una entrega, aunque no tenga FLITO abierto. El aviso solo dice dónde
      recoger y cuántos documentos son: nunca placas ni datos de personas.
    </p>
  );
  let acciones: ReactNode = (
    <>
      <button type="button" className={btnPrimario} style={CAMPO} disabled={estado === 'activando' || estado === 'sin-senal'}
        aria-busy={estado === 'activando' || undefined} onClick={onActivar}>
        {estado === 'activando' ? 'Activando…' : 'Activar avisos'}
      </button>
      {estado !== 'activando' && ahoraNo}
    </>
  );
  let nota: ReactNode = null;
  if (estado === 'activando') nota = 'Acepte el permiso que le pide el celular.';
  if (estado === 'sin-senal') nota = 'Necesita señal para activar los avisos.';
  if (estado === 'error') {
    titulo = 'No pudimos activar los avisos';
    cuerpo = <p className="m-0 text-base" style={tinta1}>Revise la señal e inténtelo de nuevo. Su ruta sigue funcionando igual.</p>;
    acciones = <><button type="button" className={btnPrimario} style={CAMPO} onClick={onActivar}>Reintentar</button>{ahoraNo}</>;
  }
  if (estado === 'iphone') {
    titulo = 'Reciba sus paradas en el iPhone';
    cuerpo = (
      <>
        <p className="m-0 text-base" style={tinta1}>En iPhone, los avisos llegan solo si abre FLITO desde su ícono en la pantalla de inicio:</p>
        <Pasos items={[
          'Toque Compartir (el cuadro con la flecha hacia arriba), en la barra de Safari.',
          'Elija «Agregar a pantalla de inicio» y toque «Agregar».',
          'Abra FLITO desde ese ícono y toque «Activar avisos».',
        ]} />
      </>
    );
    acciones = ahoraNo;
  }
  if (estado === 'ios-viejo') {
    titulo = 'Su iPhone necesita una actualización para recibir avisos';
    cuerpo = (
      <p className="m-0 text-base" style={tinta1}>
        Los avisos funcionan desde iOS 16.4. Actualícelo en Ajustes › General › Actualización de software.
        Mientras tanto, revise «Mi ruta» al empezar el día.
      </p>
    );
    acciones = entendido;
  }
  if (estado === 'no-soportado') {
    titulo = 'Este navegador no puede mostrar avisos';
    cuerpo = (
      <p className="m-0 text-base" style={tinta1}>
        Para recibir sus paradas en el celular, abra FLITO en Chrome o instálelo en su celular. Mientras tanto, revise
        «Mi ruta» al empezar el día.
      </p>
    );
    acciones = entendido;
  }
  if (estado === 'denegado') {
    titulo = 'Los avisos están bloqueados en este celular';
    cuerpo = (
      <>
        <p className="m-0 text-base" style={tinta1}>El celular ya no vuelve a preguntar. Para recibirlos, permítalos usted:</p>
        <Pasos items={[
          'Mantenga presionado el ícono de FLITO y toque «Información de la aplicación».',
          'Entre a «Notificaciones» y actívelas.',
          'Vuelva aquí y toque «Ya los permití».',
        ]} />
      </>
    );
    acciones = <><button type="button" className={btnContorno} style={CAMPO} onClick={onYaPermitio}>Ya los permití</button>{ahoraNo}</>;
    if (sigueBloqueado) nota = 'Siguen bloqueados. Revise los pasos e inténtelo de nuevo.';
  }

  return (
    <section aria-labelledby="avisos-titulo" className="card space-y-3 p-4">
      <div className="flex items-start gap-3">
        <Icono nombre={estado === 'error' || estado === 'denegado' ? 'alerta' : 'celular'} disco size={44} />
        <h2 id="avisos-titulo" className="m-0 pt-1 text-lg font-bold leading-snug" style={tituloH}>{titulo}</h2>
      </div>
      {cuerpo}
      <div className="space-y-2">{acciones}</div>
      <p role="status" className="m-0 text-base empty:hidden" style={estado === 'denegado' ? { color: 'var(--kit-rojo-texto)' } : tinta2}>{nota}</p>
    </section>
  );
}

function Parada({ organismo, detalle, estado }: { organismo: string; detalle: string; estado: string }) {
  return (
    <button type="button" className="card flit-focus block w-full p-4 text-left transition-colors hover:bg-[var(--kit-hover)]">
      <span className="flex items-start justify-between gap-3">
        <span className="text-lg font-semibold leading-snug" style={tinta1}>{organismo}</span>
        <Icono nombre="derecha" size={22} />
      </span>
      <span className="mt-0.5 block text-base" style={tinta2}>{detalle}</span>
      <span className="mt-2 block text-base font-semibold" style={tinta2}>{estado}</span>
    </button>
  );
}

export default function MiRuta() {
  const [estado, setEstado] = useState<EstadoPush>(DE_VISTA[VISTA] ?? 'activo');
  const [sigueBloqueado, setSigueBloqueado] = useState(false);
  const [desdeLinea, setDesdeLinea] = useState(false);
  const recogerRef = useRef<HTMLHeadingElement>(null);
  const activandoEnLinea = desdeLinea && estado === 'activando';
  const conTarjeta = !['activo', 'pospuesto', 'oculto'].includes(estado) && !activandoEnLinea;

  const activar = (enLinea = false) => {
    // Producto: aquí, dentro del clic, va `Notification.requestPermission()` y luego la suscripción y el POST.
    setDesdeLinea(enLinea);
    setEstado('activando');
    window.setTimeout(() => {
      setEstado('activo');
      toastOk('Avisos activados en este celular.');
      recogerRef.current?.focus();
    }, 1200);
  };
  const cerrarTarjeta = (siguiente: EstadoPush) => { setEstado(siguiente); recogerRef.current?.focus(); };

  return (
    <div className="mx-auto max-w-md space-y-5 p-3 pb-24 [&_input]:text-base">
      <QueEstaViendo />
      <PageHeaderCard title="Mi ruta" icono="flito-ruta" miga={[]}
        subtitle="Recoja los documentos de cada parada y entréguelos firmados."
        actions={<button type="button" className={`${btnContorno} w-auto!`} style={CAMPO}>Mis recogidas <Icono nombre="derecha" size={18} /></button>} />
      {/* Aquí va «Cambios que no se guardaron» (bloque 2, Q3) cuando hay: la tarjeta de avisos va debajo. */}
      {conTarjeta && (
        <TarjetaAvisos estado={estado} sigueBloqueado={sigueBloqueado}
          onActivar={() => activar(false)}
          onAhoraNo={() => cerrarTarjeta(estado === 'ios-viejo' || estado === 'no-soportado' ? 'oculto' : 'pospuesto')}
          onYaPermitio={() => setSigueBloqueado(true)} />
      )}
      <section aria-labelledby="recoger-titulo" className="space-y-3">
        <h2 id="recoger-titulo" ref={recogerRef} tabIndex={-1} className="m-0 text-xl font-bold outline-none" style={tituloH}>Para recoger · 2</h2>
        <ul className="m-0 list-none space-y-3 p-0">
          <li><Parada organismo={ORG_LOMA} detalle="Recogida 1 · 9:10 a. m." estado="Por empezar · 6 documentos" /></li>
          <li><Parada organismo={ORG_SANTA} detalle="Recogida 1 · 9:10 a. m." estado="Por empezar · 2 documentos" /></li>
        </ul>
      </section>
      <section aria-labelledby="entregas-titulo" className="space-y-3">
        <h2 id="entregas-titulo" className="m-0 text-xl font-bold" style={tituloH}>Entregas · 1</h2>
        <Parada organismo={CIA_NORTE} detalle="Recoger en FLIT · 3 documentos" estado="Por recoger en FLIT" />
      </section>
      {(estado === 'activo' || estado === 'pospuesto' || activandoEnLinea) && (
        <p className="m-0 flex flex-wrap items-center gap-x-1 border-t border-[color:var(--color-border)] pt-3 text-base" style={tinta2}>
          <Icono nombre="campana" size={18} />
          {activandoEnLinea ? (
            <span role="status" className="min-h-12 py-3">Activando… Acepte el permiso que le pide el celular.</span>
          ) : estado === 'activo' ? (
            <>
              <span>Avisos activos en este celular ·</span>
              <button type="button" className={enlaceLinea}
                onClick={() => { setEstado('pospuesto'); toastOk('Avisos desactivados en este celular.'); }}>Desactivar</button>
            </>
          ) : (
            <>
              <span>Avisos apagados en este celular ·</span>
              <button type="button" className={enlaceLinea} onClick={() => activar(true)}>Activar avisos</button>
            </>
          )}
        </p>
      )}
    </div>
  );
}
