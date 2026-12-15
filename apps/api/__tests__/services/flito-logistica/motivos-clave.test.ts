// Épica #15021 (N1, 0363) — los motivos de llegada del sistema (`clave`: `ruta_por_flit`, `correo_externo`) no se
// desactivan, ni se renombran, ni cambian de uso (ADR-0065, R25): 409 `MOTIVO_LLEGADA_DEL_SISTEMA`. El orden sí cambia. Los demás motivos, como siempre.
// La semilla de la 0363 se comprueba contra el SQL (estático); contra la base, en `db/flito-logistica.tramos.pg.test.ts`.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { chain } from '../../helpers/db.js';
import { testToken } from '../../helpers/auth.js';
import { leerMigracion } from '../../helpers/base-en-tx.js';
import { scanForTxControl } from '../../../src/scripts/db-apply.js';

const { selectMock, updateMock, auditMock } = vi.hoisted(() => ({ selectMock: vi.fn(), updateMock: vi.fn(), auditMock: vi.fn() }));
vi.mock('../../../src/db/client.js', () => ({
  db: { select: selectMock, insert: vi.fn(), update: updateMock, delete: vi.fn(), transaction: vi.fn(), execute: vi.fn() },
  getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }),
}));
vi.mock('../../../src/shared/middleware/audit.js', () => ({ audit: auditMock }));
vi.mock('../../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));

const { cambiarEstadoMotivoLlegada, actualizarMotivoLlegada, idMotivoLlegadaDelSistema } = await import('../../../src/modules/flito-logistica/flito-logistica-motivos.service.js');
const { default: router } = await import('../../../src/modules/flito-logistica/flito-logistica-motivos.routes.js');

const URL = '/api/flito/logistica/motivos-llegada';
const ID = 'b0000000-0000-4000-8000-000000015021';
const SISTEMA = { id: ID, nombre: 'Ruta por FLIT', clave: 'ruta_por_flit', activo: true, orden: 40 };
const token = () => testToken({ sub: 1, role: 'admin', funciones: ['logistica.motivos.gestionar'] });
const app = () => { const a = express(); a.use(express.json()); a.use(URL, router); return a; };

beforeEach(() => {
  selectMock.mockReset().mockReturnValue(chain([]));
  updateMock.mockReset();
  auditMock.mockReset().mockResolvedValue(undefined);
});

describe('motivo del sistema', () => {
  it('desactivarlo → 409 MOTIVO_LLEGADA_DEL_SISTEMA, sin auditoría de un cambio que no ocurrió', async () => {
    updateMock.mockReturnValueOnce(chain([])); // el UPDATE condicionado (`clave IS NULL`) no toca la fila
    selectMock.mockReturnValueOnce(chain([{ clave: 'ruta_por_flit' }]));
    const r = await request(app()).patch(`${URL}/${ID}/estado`).set('Authorization', `Bearer ${await token()}`).send({ activo: false });
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ codigo: 'MOTIVO_LLEGADA_DEL_SISTEMA' });
    expect(auditMock).not.toHaveBeenCalled();
  });

  it('renombrarlo → 409; el mismo nombre exacto o solo el orden, sí (no es renombrar)', async () => {
    selectMock.mockReturnValueOnce(chain([])); // nombre libre
    updateMock.mockReturnValueOnce(chain([]));
    selectMock.mockReturnValueOnce(chain([{ clave: 'ruta_por_flit' }]));
    const r = await request(app()).patch(`${URL}/${ID}`).set('Authorization', `Bearer ${await token()}`).send({ nombre: 'Ruta FLIT' });
    expect(r.status).toBe(409);
    expect(r.body.codigo).toBe('MOTIVO_LLEGADA_DEL_SISTEMA');

    updateMock.mockReturnValueOnce(chain([{ ...SISTEMA, orden: 5 }]));
    const orden = await request(app()).patch(`${URL}/${ID}`).set('Authorization', `Bearer ${await token()}`).send({ orden: 5 });
    expect(orden.status).toBe(200);
    expect(orden.body).toMatchObject({ id: ID, orden: 5 });
  });

  it('R25: cambiarle el uso → 409 con su mensaje y sin auditoría; enviar los mismos valores, no', async () => {
    updateMock.mockReturnValueOnce(chain([]));
    selectMock.mockReturnValueOnce(chain([{ clave: 'ruta_por_flit' }]));
    const r = await request(app()).patch(`${URL}/${ID}`).set('Authorization', `Bearer ${await token()}`).send({ usaEnViajeAdicional: true });
    expect(r.status).toBe(409);
    expect(r.body).toEqual({
      error: 'Este motivo lo usa el sistema: no se puede desactivar ni cambiarle el nombre o el uso.', codigo: 'MOTIVO_LLEGADA_DEL_SISTEMA',
    });
    expect(auditMock).not.toHaveBeenCalled();

    updateMock.mockReturnValueOnce(chain([{ ...SISTEMA, usaEnLlegada: true, usaEnViajeAdicional: false }]));
    const igual = await request(app()).patch(`${URL}/${ID}`).set('Authorization', `Bearer ${await token()}`).send({ usaEnLlegada: true, usaEnViajeAdicional: false });
    expect(igual.status).toBe(200);
  });

  it('activarlo sí se puede', async () => {
    updateMock.mockReturnValueOnce(chain([SISTEMA]));
    await expect(cambiarEstadoMotivoLlegada(ID, true)).resolves.toMatchObject({ activo: true });
  });
});

describe('idMotivoLlegadaDelSistema (B2a, N2)', () => {
  // Que no filtre por `activo` se prueba contra la base, con el motivo inactivo, en `db/flito-logistica.tramos.pg.test.ts`.
  it('devuelve el id de la clave con la transacción del llamador, no con `db`', async () => {
    const txSelect = vi.fn().mockReturnValue(chain([{ id: ID }]));
    await expect(idMotivoLlegadaDelSistema({ select: txSelect } as never, 'correo_externo')).resolves.toBe(ID);
    expect(txSelect).toHaveBeenCalledOnce();
    expect(selectMock).not.toHaveBeenCalled();
  });

  it('clave que no existe → error de invariante (la 0363 crea las dos), no un error de negocio', async () => {
    const e = await idMotivoLlegadaDelSistema({ select: vi.fn().mockReturnValue(chain([])) } as never, 'ruta_por_flit')
      .catch((x: unknown) => x as Error & { status?: number; codigo?: string });
    expect(e).toBeInstanceOf(Error);
    expect(e.message).toMatch(/^Invariante rota: .*'ruta_por_flit'/);
    expect(e).not.toHaveProperty('status');
    expect(e).not.toHaveProperty('codigo');
  });
});

describe('motivo sin clave y motivo inexistente: como antes', () => {
  it('desactivar o renombrar un motivo del catálogo → 200', async () => {
    updateMock.mockReturnValueOnce(chain([{ ...SISTEMA, clave: null, activo: false }]));
    await expect(cambiarEstadoMotivoLlegada(ID, false)).resolves.toMatchObject({ activo: false });
    updateMock.mockReturnValueOnce(chain([{ ...SISTEMA, clave: null, nombre: 'Otro' }]));
    await expect(actualizarMotivoLlegada(ID, { nombre: 'Otro' })).resolves.toMatchObject({ nombre: 'Otro' });
  });

  it('no existe → 404 (no 409)', async () => {
    updateMock.mockReturnValueOnce(chain([]));
    const r = await request(app()).patch(`${URL}/${ID}/estado`).set('Authorization', `Bearer ${await token()}`).send({ activo: false });
    expect(r.status).toBe(404);
  });
});

describe('semilla de la 0363 (estático)', () => {
  const sql = leerMigracion('0363_flito_logistica_tramos_medio.sql');
  const limpio = sql.replace(/--[^\n]*/g, '');

  it('siembra las dos claves con ON CONFLICT DO NOTHING, adopta por nombre y falla si faltan', () => {
    expect(limpio).toMatch(/\('Ruta por FLIT', 'ruta_por_flit', 40\)/);
    expect(limpio).toMatch(/\('Llega por correo \/ externo', 'correo_externo', 50\)/);
    expect(limpio).toMatch(/ON CONFLICT DO NOTHING/);
    expect(limpio).toMatch(/RAISE EXCEPTION/);
    expect(limpio).toMatch(/CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_log_motivos_llegada_clave/);
  });

  it('los dos motivos del sistema quedan activos, también el adoptado que estaba inactivo (idempotente)', () => {
    expect(limpio).toMatch(/SET activo = true, updated_at = now\(\)\s+WHERE clave IN \('ruta_por_flit', 'correo_externo'\) AND activo = false;/);
  });

  it('el puntero de cobro solo en una línea `incluido` y nunca a sí misma: CHECK con nombre, NOT VALID y luego VALIDATE', () => {
    expect(limpio).toMatch(/DROP CONSTRAINT IF EXISTS ck_flito_log_traslado_lts_cobra_en;/);
    expect(limpio).toMatch(/ADD CONSTRAINT ck_flito_log_traslado_lts_cobra_en\s+CHECK \(cobra_en_linea_id IS NULL OR \(coalesce\(concepto_precio, ''\) = 'incluido' AND cobra_en_linea_id <> id\)\) NOT VALID;/);
    expect(limpio).toMatch(/VALIDATE CONSTRAINT ck_flito_log_traslado_lts_cobra_en;/);
  });

  it('sin control de transacción (lo pone el runner) y con su número sin colisión', async () => {
    expect(scanForTxControl('0363_flito_logistica_tramos_medio.sql', sql)).toEqual([]);
    const { readdirSync } = await import('node:fs');
    const path = await import('node:path');
    const { fileURLToPath } = await import('node:url');
    const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../src/db/migrations');
    const archivos = readdirSync(dir);
    expect(archivos.filter((f) => f.startsWith('0363_'))).toEqual(['0363_flito_logistica_tramos_medio.sql']);
    expect(archivos.filter((f) => f.startsWith('0364_'))).toEqual(['0364_flito_tarifas_logistica_flit_cliente.sql']);
    expect(scanForTxControl('0364_flito_tarifas_logistica_flit_cliente.sql', leerMigracion('0364_flito_tarifas_logistica_flit_cliente.sql'))).toEqual([]);
  });
});
