// Épica #14712 (delta D1–D4) — contrato del esquema: Drizzle + texto de la migración 0345 (historial de config,
// corridas, outbox con firma, registro append-only con disparadores y RESTRICT, sin tocar flito_avisos_usuario).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { getTableConfig } from 'drizzle-orm/pg-core';
import {
  clients,
  flitoSoportes,
  flitoEnvioSoportesConfig,
  flitoEnvioSoportesCorridas,
  flitoEnvioSoportesOutbox,
  flitoEnvioSoportesRegistro,
} from '../../src/db/schema.js';

const SQL_0345 = readFileSync(fileURLToPath(new URL('../../src/db/migrations/0345_flito_envio_soportes.sql', import.meta.url)), 'utf8');
const plano = SQL_0345.replace(/\s+/g, ' ');

describe('config con historial (D2)', () => {
  const cfg = getTableConfig(flitoEnvioSoportesConfig);
  it('una sola abierta por compañía (índice único parcial vigente_hasta IS NULL)', () => {
    const uq = cfg.indexes.find((i) => i.config.name === 'uq_flito_envio_soportes_config_abierta');
    expect(uq?.config.unique).toBe(true);
    expect(plano).toContain('ON flito_envio_soportes_config (compania_id) WHERE vigente_hasta IS NULL');
  });
  it('estados activa | en_prueba | pausada, y en_prueba exige usuario de prueba', () => {
    expect(plano).toContain("CHECK (estado IN ('activa','en_prueba','pausada'))");
    expect(plano).toContain("CHECK (estado <> 'en_prueba' OR usuario_prueba_id IS NOT NULL)");
  });
  it('Para/CC por orígenes combinables (disjuntos, Para no vacío) y texto libre coherente', () => {
    expect(plano).toContain('cardinality(para_origenes) >= 1');
    expect(plano).toContain('NOT (para_origenes && cc_origenes)');
    expect(plano).toContain("(('libre' = ANY(para_origenes)) = (cardinality(para_libres) > 0))");
  });
  it('0349: «otros correos» (libre) puede ir en Para y en CC; comprador y compañía siguen disjuntos', () => {
    const sql0349 = readFileSync(fileURLToPath(new URL(
      '../../src/db/migrations/0349_flito_envio_soportes_libres_para_cc.sql', import.meta.url)), 'utf8')
      .replace(/--.*$/gm, '').replace(/\s+/g, ' '); // solo el SQL ejecutable, sin la cabecera de comentarios
    expect(sql0349).toContain('DROP CONSTRAINT IF EXISTS ck_flito_envio_soportes_config_origenes');
    expect(sql0349).toContain("NOT (array_remove(para_origenes, 'libre') && cc_origenes)");
    expect(sql0349).not.toMatch(/\bBEGIN\b|\bCOMMIT\b/);
    // El mismo correo en Para y en CC sigue prohibido: la 0349 no toca `ck_..._libres`.
    expect(sql0349).not.toContain('CONSTRAINT ck_flito_envio_soportes_config_libres');
    expect(plano).toContain('NOT (para_libres && cc_libres)');
  });
  it('sin columnas viejas (usar_*/rol_*/correos_libres jsonb/ultimo_slot_*)', () => {
    const cols = cfg.columns.map((c) => c.name);
    for (const viejo of ['usar_correo_comprador', 'rol_correos_compania', 'correos_libres', 'ultimo_slot_dia']) {
      expect(cols).not.toContain(viejo);
    }
  });
  it('D3: el cuerpo no es configurable (sin cuerpo_plantilla_html); solo el asunto es plantilla', () => {
    const cols = cfg.columns.map((c) => c.name);
    expect(cols).not.toContain('cuerpo_plantilla_html');
    expect(cols).toContain('asunto_plantilla');
    expect(SQL_0345).not.toMatch(/cuerpo_plantilla/);
  });
  it('A2: toda config nueva arranca en_prueba (default de la columna en Drizzle y en 0345)', () => {
    expect(cfg.columns.find((c) => c.name === 'estado')?.default).toBe('en_prueba');
    expect(plano).toContain("estado varchar(12) NOT NULL DEFAULT 'en_prueba'");
  });
  it('A: referencia del histórico elegible_desde NOT NULL, nunca posterior a la versión', () => {
    const col = cfg.columns.find((c) => c.name === 'elegible_desde');
    expect(col?.notNull).toBe(true);
    expect(plano).toContain('elegible_desde timestamptz NOT NULL DEFAULT now()');
    expect(plano).toContain('CONSTRAINT ck_flito_envio_soportes_config_elegible CHECK (elegible_desde <= vigente_desde)');
    expect(cfg.checks.map((c) => c.name)).toContain('ck_flito_envio_soportes_config_elegible');
  });
});

describe('corridas (D2/D7)', () => {
  it('UNIQUE (compañía, día, hora)', () => {
    const uq = getTableConfig(flitoEnvioSoportesCorridas).indexes.find((i) => i.config.name === 'uq_flito_envio_soportes_corridas_slot');
    expect(uq?.config.unique).toBe(true);
    expect(plano).toContain('ON flito_envio_soportes_corridas (compania_id, dia, hora)');
  });
});

describe('outbox (D1/D3)', () => {
  const cfg = getTableConfig(flitoEnvioSoportesOutbox);
  it('solo referencias: firma, sin correos ni soporte_ids ni config_id', () => {
    const cols = cfg.columns.map((c) => c.name);
    expect(cols).toEqual(expect.arrayContaining(['tramite_id', 'compania_id', 'firma_soportes', 'reconocido_en', 'reconocido_por_id']));
    for (const fuera of ['destinatarios', 'soporte_ids', 'config_id']) expect(cols).not.toContain(fuera);
  });
  it('una pendiente viva por (trámite, compañía)', () => {
    expect(plano).toContain("ON flito_envio_soportes_outbox (tramite_id, compania_id) WHERE estado = 'pendiente'");
  });
});

describe('registro append-only (D4)', () => {
  const cfg = getTableConfig(flitoEnvioSoportesRegistro);
  it('tramite_id con ON DELETE RESTRICT (un CASCADE chocaría con el disparador)', () => {
    const fk = cfg.foreignKeys.find((f) => f.reference().columns.some((c) => c.name === 'tramite_id'));
    expect(fk?.onDelete).toBe('restrict');
    expect(plano).toContain('tramite_id uuid NOT NULL REFERENCES flito_tramites(id) ON DELETE RESTRICT');
  });
  it('modo, firma, tamaño y soportes jsonb', () => {
    const cols = cfg.columns.map((c) => c.name);
    expect(cols).toEqual(expect.arrayContaining(['modo', 'firma_soportes', 'tamano_total_bytes', 'soportes', 'destinatarios_purgados_en']));
    expect(cols).not.toContain('soporte_ids');
  });
  it('disparadores no_update / no_delete / no_truncate con puerta de purga (molde 0141)', () => {
    for (const t of ['no_update', 'no_delete', 'no_truncate']) {
      expect(plano).toContain(`CREATE TRIGGER trg_flito_envio_soportes_reg_${t}`);
    }
    expect(plano).toContain("AND NEW.destinatarios = '[]'::jsonb AND OLD.destinatarios_purgados_en IS NULL");
    expect(plano).toContain('FOR EACH STATEMENT EXECUTE FUNCTION fn_flito_envio_soportes_reg_worm()');
  });
});

describe('D3 — la 0345 no toca flito_avisos_usuario', () => {
  it('ni una referencia a la tabla de avisos por usuario', () => {
    expect(SQL_0345).not.toMatch(/ALTER TABLE flito_avisos_usuario/);
  });
});

describe('clients.correos_envio_soportes', () => {
  it('columna con tope de 10 (CHECK en SQL y en Drizzle)', () => {
    expect(clients.correosEnvioSoportes.name).toBe('correos_envio_soportes');
    expect(getTableConfig(clients).checks.map((c) => c.name)).toContain('ck_clients_correos_envio_soportes');
    expect(plano).toContain('CHECK (cardinality(correos_envio_soportes) <= 10)');
  });
});

describe('flito_soportes.vinculo_cambiado_en (Q2: disparo al asociar)', () => {
  it('columna nullable + índice parcial, en Drizzle y en SQL', () => {
    expect(flitoSoportes.vinculoCambiadoEn.name).toBe('vinculo_cambiado_en');
    expect(flitoSoportes.vinculoCambiadoEn.notNull).toBe(false);
    expect(getTableConfig(flitoSoportes).indexes.map((i) => i.config.name)).toContain('idx_flito_soportes_vinculo_cambiado');
    expect(plano).toContain('ALTER TABLE flito_soportes ADD COLUMN IF NOT EXISTS vinculo_cambiado_en timestamptz;');
    expect(plano).toContain('ON flito_soportes (vinculo_cambiado_en) WHERE vinculo_cambiado_en IS NOT NULL');
  });
  it('lo mantiene un disparador (alta, padre, descarte, retiro), no los sitios que escriben soportes', () => {
    expect(plano).toContain('BEFORE INSERT OR UPDATE OF soat_id, impuesto_id, derecho_id, descartado, retirado_en ON flito_soportes');
    expect(plano).toContain('DROP TRIGGER IF EXISTS trg_flito_soportes_vinculo_cambiado ON flito_soportes;');
    for (const c of ['soat_id', 'impuesto_id', 'derecho_id', 'descartado', 'retirado_en']) {
      expect(plano).toContain(`NEW.${c} IS DISTINCT FROM OLD.${c}`);
    }
  });
});
