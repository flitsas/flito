// «Alertas de hoy» (UX, decisión aprobada 1): las 7 alertas del catálogo en tarjetas, también las que están en 0
// («Al día»). Cada tarjeta muestra la cifra, su frase, la severidad y el «¿Cómo se calcula?» con su definición.
import type { ReactNode } from 'react';
import { ALERTAS_TORRE_CLIENTE, type AlertaTorreCliente, type BloqueTorreCliente, type ClaveAlertaTorreCliente } from '@operaciones/shared-types';
import { ComoSeCalcula, ContenidoBloque, TituloSeccion, VerCuales, fmt } from './piezas';

const TONO = { critico: 'var(--kit-rojo)', atencion: 'var(--kit-naranja)', ok: 'var(--kit-verde)' } as const;
const SEVERIDAD = { critico: { texto: 'Crítico', tono: 'danger' }, atencion: { texto: 'Atención', tono: 'warn' } } as const;

const svg = (hijos: ReactNode) => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{hijos}</svg>
);
const ICONO: Record<ClaveAlertaTorreCliente, ReactNode> = {
  borrador_abandonado: svg(<><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></>),
  sin_respuesta_organismo: svg(<><path d="M4 21V10l8-6 8 6v11" /><path d="M9 21v-6h6v6" /></>),
  soat_por_vencer: svg(<><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4" /></>),
  soat_sin_gestion: svg(<><path d="M12 3 4 6v6c0 4.5 3.4 8 8 9 4.6-1 8-4.5 8-9V6z" /><path d="M12 9v4M12 16v.01" /></>),
  impuesto_sin_gestion: svg(<><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M9 8h6M9 12h6M9 16h3" /></>),
  aprobado_sin_soporte: svg(<><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5M12 12v3M12 18v.01" /></>),
  retenido: svg(<><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></>),
};
const ICONO_OK = svg(<path d="M5 12l4 4 10-10" />);

function TarjetaAlerta({ a }: { a: AlertaTorreCliente }) {
  const tono = TONO[a.severidad];
  const sev = a.severidad === 'ok' ? null : SEVERIDAD[a.severidad];
  return (
    <div className="card m-0! flex flex-col gap-1.5 p-4!" style={{ borderTop: `3px solid ${tono}` }} data-alerta={a.clave}>
      <div className="flex items-center gap-2.5">
        <span className="kit-disco grid h-9 w-9 place-items-center" style={{ color: tono }}>{a.valor === 0 ? ICONO_OK : ICONO[a.clave]}</span>
        <span className={`text-[2rem] font-bold leading-none tabular-nums ${a.valor === 0 ? 'text-[color:var(--color-text-tertiary)]' : 'text-[color:var(--color-text-primary)]'}`}>{fmt(a.valor)}</span>
      </div>
      <span className="text-xs font-semibold text-[color:var(--color-text-primary)]">{a.etiqueta}</span>
      <span className="flex-1 text-xs text-[color:var(--color-text-secondary)]">{a.frase}</span>
      {sev && <span className="kit-etiqueta self-start" data-tono={sev.tono}><span className="kit-etiqueta__punto" aria-hidden="true" />{sev.texto}</span>}
      <VerCuales cifra={a} contexto={a.etiqueta} />
      <ComoSeCalcula definicion={a.definicion} />
    </div>
  );
}

export default function BloqueAlertas({ bloque, cargando, alReintentar }: {
  bloque: BloqueTorreCliente<AlertaTorreCliente[]> | undefined; cargando: boolean; alReintentar: () => void;
}) {
  const rejilla = 'grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 md:grid-cols-4 xl:grid-cols-7';
  return (
    <section aria-label="Alertas de hoy" className="flex flex-col gap-3">
      <TituloSeccion titulo="Alertas de hoy" detalle="Lo que pide atención hoy · no depende del periodo" />
      {cargando ? (
        <div className={rejilla} role="status" aria-busy="true" aria-label="Cargando las alertas">
          {ALERTAS_TORRE_CLIENTE.map((k) => <div key={k} className="kit-esqueleto h-[150px]" />)}
        </div>
      ) : (
        <ContenidoBloque bloque={bloque} cargando={false} alReintentar={alReintentar} esVacio={(d) => d.length === 0}>
          {(alertas) => {
            const orden = ALERTAS_TORRE_CLIENTE.map((k) => alertas.find((x) => x.clave === k)).filter((x): x is AlertaTorreCliente => !!x);
            if (orden.every((x) => x.valor === 0)) {
              return (
                <div className="card m-0!">
                  <p className="m-0 text-sm text-[color:var(--color-text-secondary)]">Hoy ninguna alerta pasa su límite. Si algo se atasca, aparecerá aquí.</p>
                </div>
              );
            }
            return <div className={rejilla}>{orden.map((a) => <TarjetaAlerta key={a.clave} a={a} />)}</div>;
          }}
        </ContenidoBloque>
      )}
    </section>
  );
}
