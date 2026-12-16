// Épica #14911 (ADR-0061, PR b) — el HTML del molde como texto (sin navegador, §3.6): motor → `armarDatosInforme` →
// molde. Ningún nombre de gestor ni el documento del cliente; `<script>` de los hallazgos escapado; sin URLs
// `http(s)://`; orden fijo con la portada siempre (D-b8); «Hallazgos» omitida si está vacía (D-b3); logo de FLIT
// embebido (D-b10).
import { describe, expect, it } from 'vitest';
import { armarDatosInforme } from '../../src/modules/flito-informes/flito-informes.datos.js';
import { moldeInformeCliente, seccionesDelMolde } from '../../src/modules/flito-informes/moldes/informe-cliente.molde.js';
import { esc } from '../../src/modules/flito-informes/moldes/escapar.js';
import {
  CLIENTE_FIXTURE, DOCUMENTO_CLIENTE_FIXTURE, GESTORES_FIXTURE, MODELO_COMPLETO, PERIODO_FIXTURE, PORTADA_FIXTURE, bloquesFixture,
} from '../helpers/flito-informes-fixtures.js';
import type { CuerpoModeloInforme } from '@operaciones/shared-types';

function html(hallazgos = '- Hallazgo uno.', modelo: CuerpoModeloInforme = MODELO_COMPLETO, cliente = CLIENTE_FIXTURE): string {
  const datos = armarDatosInforme({
    bloques: bloquesFixture(), modelo, portada: { ...PORTADA_FIXTURE, cliente }, periodo: PERIODO_FIXTURE,
    armadoEn: '2026-12-01T12:00:00.000Z',
  });
  return moldeInformeCliente({ modelo, datos, hallazgos, generadoEn: '2026-12-01T12:00:00.000Z' });
}

const ordenDe = (h: string): string[] => [...h.matchAll(/data-seccion="([a-z_]+)"/g)].map((m) => m[1]!);

describe('sin gestores ni PII (RN-INF-3)', () => {
  it('ningún nombre de gestor del fixture ni el documento del cliente aparece en el HTML', () => {
    const h = html();
    for (const g of GESTORES_FIXTURE) expect(h).not.toContain(g);
    expect(h).not.toContain(DOCUMENTO_CLIENTE_FIXTURE);
  });
});

describe('escape y HTML inerte', () => {
  it('un `<script>` en los hallazgos sale escapado, y el HTML no tiene ningún `<script`', () => {
    const h = html('<script>alert("x")</script> & <img src=x onerror=alert(1)>');
    expect(h).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &lt;img src=x onerror=alert(1)&gt;');
    expect(h.toLowerCase()).not.toContain('<script');
    expect(h).not.toContain('<img src=x');
  });
  it('el nombre del cliente se escapa (texto de usuario)', () => {
    const h = html('', MODELO_COMPLETO, 'Cliente <b>"Uno"</b>');
    expect(h).toContain(esc('Cliente <b>"Uno"</b>'));
    expect(h).not.toContain('<b>"Uno"</b>');
  });
  it('sin URLs http(s) ni recursos remotos: el logo de FLIT va embebido en `data:`', () => {
    const h = html();
    expect(h).not.toMatch(/https?:\/\//i);
    expect(h).toMatch(/<img class="portada__logo" src="data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+" alt="FLIT">/);
  });
});

describe('secciones (D-b8, D-b3)', () => {
  it('orden fijo del catálogo y la portada siempre, aunque el modelo no la traiga', () => {
    const modelo: CuerpoModeloInforme = { ...MODELO_COMPLETO, secciones: ['notas_metodologicas', 'tipos_tramite', 'kpis'] };
    expect(seccionesDelMolde(modelo)).toEqual(['portada', 'kpis', 'tipos_tramite', 'notas_metodologicas']);
    expect(ordenDe(html('', modelo))).toEqual(['portada', 'kpis', 'tipos_tramite', 'notas_metodologicas']);
  });
  it('hallazgos vacíos (o solo espacios): la sección «Hallazgos» no sale', () => {
    expect(ordenDe(html('   '))).not.toContain('hallazgos');
    expect(ordenDe(html('- Algo.'))).toContain('hallazgos');
  });
  it('sin la sección en el modelo, los hallazgos no salen aunque haya texto', () => {
    const modelo: CuerpoModeloInforme = { ...MODELO_COMPLETO, secciones: ['portada', 'kpis'] };
    expect(ordenDe(html('- Algo.', modelo))).toEqual(['portada', 'kpis']);
  });
  it('las secciones sin fuente salen con «Sin dato en FLITO» y su motivo', () => {
    expect(html()).toMatch(/data-seccion="causales_rechazo"><h2>Causales de rechazo<\/h2><p class="sin-dato">Sin dato en FLITO\./);
  });
  it('ANS con mediana y p90 en días (D-b9)', () => {
    const h = html();
    expect(h).toContain('Tiempo de aprobación (mediana)');
    expect(h).toContain('Tiempo de aprobación (p90)');
    expect(h).toContain('14 días');
  });
});
