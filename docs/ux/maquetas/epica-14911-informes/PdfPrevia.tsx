// Maqueta — «Previa del PDF». En producto es `VisorPdf` (pdf.js, sin JavaScript del documento) sobre el blob de
// `GET /api/flito/informes/:id/pdf`. Aquí las hojas se simulan en HTML para que David vea la FORMA del molde
// (§3.6 del diseño): portada, indicadores, visión general, tiempos por tipo (nunca por persona), por OT, tipos de
// trámite, causales de rechazo, identidad FLIT 2.0, hallazgos y notas. Sin nombres de gestores. Datos ficticios.
// El lienzo es blanco como el papel (excepción del tema oscuro de _principios-flito.md).
import type { ReactNode } from 'react';
import { cliente, DATOS_PDF, fecha, fmt, INDICADORES, periodo, SECCIONES, type Informe } from './mocks';

const TINTA = '#1b2541';
const GRIS = '#5b6478';
const AZUL = '#2f55d4';
const LINEA = '#dfe3ec';

function Hoja({ n, total, children, pie }: { n: number; total: number; children: ReactNode; pie: string }) {
  return (
    <div className="relative mx-auto flex w-full max-w-[720px] flex-col shadow-[0_1px_4px_rgba(15,23,42,.18)]"
      style={{ background: '#fff', color: TINTA, aspectRatio: '1 / 1.414', padding: '6% 7%', fontSize: 'clamp(8px, 1.45vw, 11px)', lineHeight: 1.45 }}>
      <div className="flex min-h-0 flex-1 flex-col gap-[1.6em] overflow-hidden">{children}</div>
      <div className="mt-[1em] flex justify-between border-t pt-[0.6em]" style={{ borderColor: LINEA, color: GRIS, fontSize: '0.85em' }}>
        <span>{pie}</span><span>Página {n} de {total}</span>
      </div>
    </div>
  );
}

function H({ children }: { children: ReactNode }) {
  return <h3 style={{ margin: 0, fontSize: '1.35em', fontWeight: 600, color: TINTA }}>{children}</h3>;
}

function SinDato({ titulo, motivo }: { titulo: string; motivo: string }) {
  return (
    <section className="flex flex-col gap-[0.5em]">
      <H>{titulo}</H>
      <div className="rounded-[6px] px-[1em] py-[0.8em]" style={{ border: `1px dashed ${LINEA}`, color: GRIS }}>
        <strong style={{ color: TINTA }}>Sin dato en FLITO.</strong> {motivo}
      </div>
    </section>
  );
}

function Tabla({ cab, filas }: { cab: string[]; filas: (string | number)[][] }) {
  return (
    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
      <thead><tr>{cab.map((c, i) => <th key={c} style={{ textAlign: i ? 'right' : 'left', color: GRIS, fontWeight: 600, borderBottom: `1px solid ${LINEA}`, padding: '0.35em 0' }}>{c}</th>)}</tr></thead>
      <tbody>{filas.map((f) => <tr key={String(f[0])}>{f.map((v, i) => <td key={i} style={{ textAlign: i ? 'right' : 'left', borderBottom: `1px solid ${LINEA}`, padding: '0.35em 0' }}>{typeof v === 'number' ? fmt(v) : v}</td>)}</tr>)}</tbody>
    </table>
  );
}

function Barras({ filas }: { filas: [string, number][] }) {
  const max = Math.max(...filas.map((f) => f[1]));
  return (
    <div className="flex flex-col gap-[0.4em]">
      {filas.map(([t, v]) => (
        <div key={t} className="grid items-center gap-[0.8em]" style={{ gridTemplateColumns: '9em 1fr 3.5em' }}>
          <span style={{ color: GRIS }}>{t}</span>
          <span style={{ height: '0.9em', width: `${(v / max) * 100}%`, background: AZUL, borderRadius: 2 }} />
          <span style={{ textAlign: 'right', fontWeight: 600 }}>{fmt(v)}</span>
        </div>
      ))}
    </div>
  );
}

/** Arma las hojas según las secciones del modelo (instantánea guardada en el informe). */
export function hojasDe(inf: Informe, hallazgos: string): ReactNode[] {
  const c = cliente(inf.clienteId);
  const tiene = (s: string) => inf.secciones.includes(s);
  const per = periodo(inf.desde, inf.hasta);
  const bloques: ReactNode[] = [];

  if (tiene('indicadores')) {
    bloques.push(
      <section key="kpi" className="flex flex-col gap-[0.6em]">
        <H>Indicadores clave</H>
        <div className="grid grid-cols-4 gap-[0.6em]">
          {INDICADORES.filter((i) => inf.indicadores.includes(i.clave)).map((i) => (
            <div key={i.clave} className="rounded-[6px] px-[0.8em] py-[0.6em]" style={{ border: `1px solid ${LINEA}` }}>
              <div style={{ fontSize: '1.6em', fontWeight: 600, color: AZUL }}>{typeof DATOS_PDF.kpis[i.clave] === 'number' ? fmt(DATOS_PDF.kpis[i.clave] as number) : DATOS_PDF.kpis[i.clave]}</div>
              <div style={{ color: GRIS }}>{i.etiqueta}</div>
            </div>
          ))}
        </div>
        <p style={{ margin: 0, color: GRIS }}>Periodo anterior: {fmt(DATOS_PDF.anterior.creados)} creados · {fmt(DATOS_PDF.anterior.aprobados)} aprobados · mediana {DATOS_PDF.anterior.mediana}.</p>
      </section>,
    );
  }
  if (tiene('vision_general')) {
    bloques.push(<section key="vg" className="flex flex-col gap-[0.6em]"><H>Visión general</H><p style={{ margin: 0, color: GRIS }}>De los {fmt(DATOS_PDF.kpis.creados as number)} trámites creados en el periodo, dónde están hoy.</p><Barras filas={DATOS_PDF.etapas} /></section>);
  }
  if (tiene('ans_por_tipo')) {
    bloques.push(<section key="ans" className="flex flex-col gap-[0.6em]"><H>Tiempos de servicio por tipo de trámite</H><Tabla cab={['Tipo de trámite', 'Aprobados', 'Mediana (días)', '9 de cada 10 (días)']} filas={DATOS_PDF.porTipo.map((f) => [f[0], f[2], f[3], f[4]])} /></section>);
  }
  if (tiene('por_ot')) {
    bloques.push(<section key="ot" className="flex flex-col gap-[0.6em]"><H>Trámites creados (por OT)</H><Barras filas={DATOS_PDF.semanas} /></section>);
  }
  if (tiene('tipos_tramite')) {
    bloques.push(<section key="tt" className="flex flex-col gap-[0.6em]"><H>Tipos de trámite</H><Tabla cab={['Tipo de trámite', 'Creados', 'Aprobados']} filas={DATOS_PDF.porTipo.map((f) => [f[0], f[1], f[2]])} /></section>);
  }
  for (const s of SECCIONES.filter((x) => x.sinFuente && tiene(x.clave))) {
    bloques.push(<SinDato key={s.clave} titulo={s.etiqueta} motivo={s.sinFuente!} />);
  }
  // Recomendación P-B4: con los hallazgos vacíos, la sección NO sale en el PDF (nunca un título sin cuerpo).
  if (tiene('hallazgos') && hallazgos.trim()) {
    bloques.push(
      <section key="h" className="flex flex-col gap-[0.5em]"><H>Hallazgos y recomendaciones</H>
        <div style={{ whiteSpace: 'pre-line' }}>{hallazgos}</div>
      </section>,
    );
  }
  if (tiene('notas')) {
    bloques.push(
      <section key="n" className="flex flex-col gap-[0.4em]"><H>Notas metodológicas</H>
        <ul style={{ margin: 0, paddingLeft: '1.2em', color: GRIS }}>
          <li>Se cuentan los trámites creados entre el {fecha(inf.desde)} y el {fecha(inf.hasta)}{c.hijas ? `, de ${c.nombre} y sus compañías hijas` : ''}.</li>
          <li>Los días a aprobación van de la creación a la aprobación; «9 de cada 10» es el percentil 90.</li>
          <li>Los anulados y abortados no se cuentan.</li>
        </ul>
      </section>,
    );
  }

  // Reparto simple: 2 bloques por hoja tras la portada (el molde real pagina con CSS de impresión).
  const grupos: ReactNode[][] = [];
  for (let i = 0; i < bloques.length; i += 2) grupos.push(bloques.slice(i, i + 2));
  const total = grupos.length + 1;
  const pie = `${c.nombre} · ${per} · versión ${inf.version}`;
  return [
    <Hoja key="p" n={1} total={total} pie={pie}>
      <div className="flex flex-1 flex-col justify-between">
        <div style={{ color: GRIS, fontWeight: 600, letterSpacing: '.08em', textTransform: 'uppercase' }}>[ logo ]</div>
        <div className="flex flex-col gap-[0.6em]">
          <div style={{ color: AZUL, fontWeight: 600, fontSize: '1.2em' }}>Informe de operación</div>
          <div style={{ fontSize: '2.6em', fontWeight: 600, lineHeight: 1.15 }}>{c.nombre}</div>
          <div style={{ fontSize: '1.4em', color: GRIS }}>{per}</div>
          {c.hijas && <div style={{ color: GRIS }}>Incluye: {c.hijas.join(' · ')}</div>}
        </div>
        <div style={{ color: GRIS }}>Generado el {fecha(inf.generadoEn)}</div>
      </div>
    </Hoja>,
    ...grupos.map((g, i) => <Hoja key={i} n={i + 2} total={total} pie={pie}>{g}</Hoja>),
  ];
}

export default function PdfPrevia({ inf, hallazgos, actualizando }: { inf: Informe; hallazgos: string; actualizando?: boolean }) {
  const hojas = hojasDe(inf, hallazgos);
  return (
    <div className="relative">
      <div className="flex max-h-[78vh] min-h-[420px] flex-col gap-4 overflow-y-auto rounded-[9px] bg-[var(--color-surface-sunken)] p-3 sm:p-5"
        tabIndex={0} role="region" aria-label={`Previa del PDF, ${hojas.length} páginas`}
        aria-busy={actualizando || undefined}>
        {hojas}
      </div>
      {actualizando && (
        <div className="absolute inset-0 grid place-items-center rounded-[9px] bg-[color-mix(in_srgb,var(--color-surface-elevated)_70%,transparent)]">
          <span className="rounded-full border border-[color:var(--color-border)] bg-[var(--color-surface-elevated)] px-4 py-2 text-sm font-medium" role="status">Actualizando el PDF…</span>
        </div>
      )}
    </div>
  );
}

export const paginasDe = (inf: Informe, hallazgos: string) => hojasDe(inf, hallazgos).length;
