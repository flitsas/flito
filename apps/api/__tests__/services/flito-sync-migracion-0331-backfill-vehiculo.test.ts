// Épica #14713 bloque 5 — guardián estático de la 0331: backfill de clase, cilindraje y tipo de servicio
// de `vehicles` desde `flito_tramites.flit_raw` (solo vacíos).
//
// Mutaciones que dejan la migración VÁLIDA y la promesa ROTA, y que aquí se cazan:
//   · SET sin coalesce, o con el crudo primero: pisa lo que puso el RUNT, el OCR o un sync posterior.
//   · Sin `v.<col> IS NULL` en el WHERE: toca (y audita) vehículos que no tenían nada que llenar.
//   · Sin excluir anulados: un trámite anulado aporta datos (contra `soloAlta`).
//   · Sin el filtro de impuesto `pendiente` en FLIT 1: backfill de todo FLIT 1 (contra la decisión 11).
//   · Anchos distintos de `MAX_DATOS_VEHICULO`: escribe lo que el adaptador descartaría (o al revés).
//   · Rutas de FLIT 2 / clave de FLIT 1 distintas de las de los adaptadores.
//   · Auditoría sin `HAVING count(*) > 0`: la 2a pasada inserta una fila «0 vehículos».
// Análisis estático puro: NO toca la base. Si se pone rojo con la 0331 ya aplicada, se corrige con
// una migración NUEVA.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { EstadoImpuesto } from '@operaciones/shared-types';
import { MAX_DATOS_VEHICULO } from '../../src/modules/flito-sync/flit-http.adapter.js';

const crudo = readFileSync(fileURLToPath(new URL(
  '../../src/db/migrations/0331_flito_backfill_vehiculo_desde_flit_raw.sql', import.meta.url)), 'utf8');
/** SQL sin comentarios de línea y con espacios normalizados. */
const sqlDe = crudo.split('\n').map((l) => l.replace(/--.*$/, '')).join(' ').replace(/\s+/g, ' ');
/** Sin el cuerpo PL/pgSQL del NOTICE de residuo (su `BEGIN … END` es de bloque, no de transacción). */
const sinDo = sqlDe.replace(/DO \$residuo_0331\$.*?\$residuo_0331\$;/, '');
const entre = (desde: string, hasta: string) => sqlDe.slice(sqlDe.indexOf(desde), sqlDe.indexOf(hasta, sqlDe.indexOf(desde)));
const ramaFlit2 = entre('WITH crudo AS', 'UNION ALL');
const ramaFlit1 = entre('UNION ALL', '), acotado AS');
const acotado = entre('acotado AS (', '), por_vehiculo AS');
const update = entre('UPDATE vehicles v', 'RETURNING');
const COLUMNAS = [
  { col: 'vehicle_class', p: 'clase' },
  { col: 'cilindraje', p: 'cilindraje' },
  { col: 'tipo_servicio', p: 'tipo_servicio' },
] as const;

describe('0331 backfill del vehículo desde flit_raw (Épica #14713 bloque 5)', () => {
  it('sin control de transacción propio (lo pone el runner)', () => {
    expect(sinDo).not.toMatch(/\b(BEGIN|COMMIT|ROLLBACK|START TRANSACTION)\b/i);
    expect(sqlDe).toMatch(/SET LOCAL lock_timeout = '30s';/);
  });

  it('solo llena vacíos: cada SET es coalesce(v.<col>, p.<col>) y el WHERE exige v.<col> IS NULL', () => {
    for (const { col, p } of COLUMNAS) {
      expect(update).toContain(`${col} = coalesce(v.${col}, p.${p})`);
      expect(update).toContain(`(v.${col} IS NULL AND p.${p} IS NOT NULL)`);
    }
    // Ninguna otra columna de datos del vehículo se escribe (solo las tres + updated_at).
    const set = update.slice(update.indexOf(' SET '), update.indexOf(' FROM '));
    const asignadas = [...set.matchAll(/(\w+) = /g)].map((m) => m[1]);
    expect(asignadas).toEqual(['vehicle_class', 'cilindraje', 'tipo_servicio', 'updated_at']);
  });

  it('excluye los trámites anulados en las dos ramas', () => {
    expect(ramaFlit2).toContain(`t.estado IS DISTINCT FROM 'anulado'`);
    expect(ramaFlit1).toContain(`t.estado IS DISTINCT FROM 'anulado'`);
  });

  it('FLIT 2 sin corte de fecha; FLIT 1 limitado a impuesto pendiente (valor real de EstadoImpuesto.PENDIENTE)', () => {
    expect(ramaFlit2).toContain(`t.fuente = 'flit2'`);
    expect(ramaFlit2).not.toMatch(/flito_impuestos|sincronizado_en [<>]|created_at/);
    expect(ramaFlit1).toContain(`t.fuente = 'flit'`);
    expect(ramaFlit1).toContain(`i.tramite_id = t.id AND i.estado = '${EstadoImpuesto.PENDIENTE}'`);
  });

  it('los anchos coinciden con MAX_DATOS_VEHICULO del adaptador', () => {
    expect(acotado).toContain(`length(clase) <= ${MAX_DATOS_VEHICULO.clase} THEN clase`);
    expect(acotado).toContain(`length(cilindraje) <= ${MAX_DATOS_VEHICULO.cilindraje} THEN cilindraje`);
    expect(acotado).toContain(`length(tipo_servicio) <= ${MAX_DATOS_VEHICULO.tipoServicio} THEN tipo_servicio`);
  });

  it('FLIT 2 lee las rutas anidadas de vehiculo (cilindraje numérico antes que cilindrajeTexto)', () => {
    expect(ramaFlit2).toContain(`jsonb_typeof(t.flit_raw->'vehiculo'->'clase') = 'string'`);
    expect(ramaFlit2).toContain(`jsonb_typeof(t.flit_raw->'vehiculo'->'tipoServicio'->'nombre') = 'string'`);
    const num = ramaFlit2.indexOf(`jsonb_typeof(t.flit_raw->'vehiculo'->'cilindraje') = 'number'`);
    const texto = ramaFlit2.indexOf(`jsonb_typeof(t.flit_raw->'vehiculo'->'cilindrajeTexto') = 'string'`);
    expect(num).toBeGreaterThan(-1);
    expect(texto).toBeGreaterThan(num);
  });

  it('FLIT 1 lee solo la clave plana clase (sin cilindraje ni tipo de servicio)', () => {
    expect(ramaFlit1).toContain(`jsonb_typeof(t.flit_raw->'clase') = 'string'`);
    expect(ramaFlit1).not.toContain(`'vehiculo'`);
    expect(ramaFlit1).toMatch(/END, NULL, NULL FROM flito_tramites t/);
  });

  it('por columna gana el trámite sincronizado más reciente con valor', () => {
    for (const { p } of COLUMNAS) {
      expect(sqlDe).toContain(`(array_agg(${p} ORDER BY sincronizado_en DESC, id DESC) FILTER (WHERE ${p} IS NOT NULL))[1] AS ${p}`);
    }
  });

  it('una sola fila de auditoría, solo si hubo filas (HAVING count(*) > 0 → 2a pasada no inserta)', () => {
    expect(sqlDe).toMatch(/INSERT INTO audit_logs \(user_id, user_email, action, resource, resource_id, detail\)/);
    expect(sqlDe).toMatch(/FROM rellenados r HAVING count\(\*\) > 0;/);
  });
});
