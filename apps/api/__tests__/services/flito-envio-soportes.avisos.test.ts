// Épica #14712 (delta D3) — avisos DERIVADOS del envío de soportes con BD y SMTP dobles: la consulta sale solo del
// outbox en `error`/`omitido` sin reconocer (filtro de compañía y límite), los avisos globales aparecen según el estado
// del SMTP/remitente/correos de la compañía, el DTO no lleva PII, reconocer es idempotente (COALESCE) y un id que no es
// aviso responde 404.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';

const executeMock = vi.fn();
vi.mock('../../src/db/client.js', () => ({
  db: { execute: (...a: unknown[]) => executeMock(...a) },
  getPoolStats: vi.fn(),
}));
const fromMock = vi.fn();
const smtpMock = vi.fn();
vi.mock('../../src/services/email.js', async (orig) => ({
  ...(await orig<typeof import('../../src/services/email.js')>()),
  fromEnvioSoportes: () => fromMock(),
  isSmtpConfigured: () => smtpMock(),
}));
vi.mock('../../src/modules/flito-envio-soportes/flito-envio-soportes.ajustes.js', () => ({
  remitenteEnvioSoportes: async () => fromMock(),
}));

const avisos = await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.avisos.js');
const { FlitoEnvioSoportesError } = await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.errors.js');

const dialect = new PgDialect();
const sqlDe = (llamada: number) => dialect.sqlToQuery(executeMock.mock.calls[llamada][0] as SQL);
const normal = (s: string) => s.replace(/\s+/g, ' ').trim();

const ID = '22222222-2222-4222-8222-222222222222';
const filaOutbox = (over: Record<string, unknown> = {}) => ({
  id: ID, tramite_id: '11111111-1111-4111-8111-111111111111', compania_id: 7, estado: 'error',
  ultimo_resultado: 'smtp_5xx', intentos: 5, updated_at: '2026-12-10T13:30:00.000Z',
  // Columnas que la consulta NO proyecta: si una fila las trajera, el DTO no debe filtrarlas.
  correo: 'comprador@x.co', destinatarios: ['comprador@x.co'], ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  executeMock.mockResolvedValue([]);
  smtpMock.mockReturnValue(true);
  fromMock.mockReturnValue('soportes@flit.co');
});

describe('listarAvisosEnvioSoportes — consulta derivada del outbox', () => {
  it('solo error/omitido sin reconocer, del outbox; sin filtro de compañía no lo añade; límite por defecto 50', async () => {
    await avisos.listarAvisosEnvioSoportes();
    const q = sqlDe(0);
    const texto = normal(q.sql);
    expect(texto).toContain('FROM flito_envio_soportes_outbox o');
    expect(texto).toContain("o.estado IN ('error','omitido') AND o.reconocido_en IS NULL");
    expect(texto).not.toContain('o.compania_id =');
    expect(texto).toMatch(/LIMIT \$\d+$/);
    expect(q.params).toEqual([50]);
  });

  it('respeta el filtro de companiaId (parametrizado) y el límite pedido', async () => {
    await avisos.listarAvisosEnvioSoportes({ companiaId: 7, limite: 10 });
    const q = sqlDe(0);
    expect(normal(q.sql)).toMatch(/AND o\.compania_id = \$1 ORDER BY .* LIMIT \$2$/);
    expect(q.params).toEqual([7, 10]);
    // El filtro también se aplica a la consulta de compañías sin correos (última consulta).
    const ultima = sqlDe(executeMock.mock.calls.length - 1);
    expect(normal(ultima.sql)).toContain('AND c.compania_id = $1');
    expect(ultima.params[0]).toBe(7);
  });

  it('el límite se acota a [1, MAX_AVISOS_ENVIO_SOPORTES]', async () => {
    await avisos.listarAvisosEnvioSoportes({ limite: 100_000 });
    expect(sqlDe(0).params).toEqual([avisos.MAX_AVISOS_ENVIO_SOPORTES]);
    executeMock.mockClear();
    await avisos.listarAvisosEnvioSoportes({ limite: 0 });
    expect(sqlDe(0).params).toEqual([1]);
  });

  it('DTO sin PII: solo ids, compañía, estado, código, intentos y fecha ISO', async () => {
    executeMock.mockResolvedValueOnce([filaOutbox(), filaOutbox({ estado: 'omitido', ultimo_resultado: null, intentos: null })]);
    const r = await avisos.listarAvisosEnvioSoportes();
    expect(r.avisos).toEqual([
      { id: ID, tramiteId: '11111111-1111-4111-8111-111111111111', companiaId: 7, estado: 'error', codigo: 'smtp_5xx',
        intentos: 5, fecha: '2026-12-10T13:30:00.000Z' },
      { id: ID, tramiteId: '11111111-1111-4111-8111-111111111111', companiaId: 7, estado: 'omitido', codigo: null,
        intentos: 0, fecha: '2026-12-10T13:30:00.000Z' },
    ]);
    expect(JSON.stringify(r)).not.toContain('@');
    // La consulta no proyecta correos ni destinatarios.
    expect(normal(sqlDe(0).sql)).not.toMatch(/correo|destinatario|email/i);
  });
});

describe('listarAvisosEnvioSoportes — avisos globales', () => {
  it('todo configurado y sin compañías sin correos → sin globales (no consulta pendientes)', async () => {
    const r = await avisos.listarAvisosEnvioSoportes();
    expect(r.globales).toEqual([]);
    expect(executeMock).toHaveBeenCalledTimes(2);
    expect(normal(sqlDe(1).sql)).toContain('cardinality(cl.correos_envio_soportes) = 0');
  });

  it('SMTP sin configurar y cola pendiente → smtp_sin_configurar', async () => {
    smtpMock.mockReturnValue(false);
    executeMock.mockResolvedValueOnce([]).mockResolvedValueOnce([{ hay: true }]).mockResolvedValueOnce([]);
    const r = await avisos.listarAvisosEnvioSoportes();
    expect(r.globales).toEqual([{ codigo: 'smtp_sin_configurar' }]);
    expect(normal(sqlDe(1).sql)).toContain("WHERE estado = 'pendiente'");
  });

  it('SMTP configurado sin remitente propio y cola pendiente (driver devuelve «t») → sin_remitente', async () => {
    fromMock.mockReturnValue(null);
    executeMock.mockResolvedValueOnce([]).mockResolvedValueOnce({ rows: [{ hay: 't' }] }).mockResolvedValueOnce([]);
    const r = await avisos.listarAvisosEnvioSoportes();
    expect(r.globales).toEqual([{ codigo: 'sin_remitente' }]);
  });

  it('sin remitente pero sin cola pendiente → no hay aviso global de remitente', async () => {
    fromMock.mockReturnValue(null);
    executeMock.mockResolvedValueOnce([]).mockResolvedValueOnce([{ hay: false }]).mockResolvedValueOnce([]);
    const r = await avisos.listarAvisosEnvioSoportes();
    expect(r.globales).toEqual([]);
  });

  it('compañías que envían a sus correos y no tienen ninguno → compania_sin_correos por compañía', async () => {
    executeMock.mockResolvedValueOnce([]).mockResolvedValueOnce([{ compania_id: 7 }, { compania_id: '8' }]);
    const r = await avisos.listarAvisosEnvioSoportes();
    expect(r.globales).toEqual([
      { codigo: 'compania_sin_correos', companiaId: 7 },
      { codigo: 'compania_sin_correos', companiaId: 8 },
    ]);
    const texto = normal(sqlDe(1).sql);
    expect(texto).toContain("c.vigente_hasta IS NULL AND c.estado IN ('activa','en_prueba')");
    expect(texto).toContain("('compania' = ANY(c.para_origenes) OR 'compania' = ANY(c.cc_origenes))");
  });
});

describe('reconocerAvisoEnvioSoportes', () => {
  const AHORA = new Date('2026-12-10T15:00:00Z');

  it('COALESCE: reconocer dos veces no pisa reconocido_en ni reconocido_por_id', async () => {
    executeMock.mockResolvedValue([{ id: ID }]);
    await avisos.reconocerAvisoEnvioSoportes(ID, 9, AHORA);
    await avisos.reconocerAvisoEnvioSoportes(ID, 10, new Date('2026-12-11T15:00:00Z'));
    for (const i of [0, 1]) {
      const texto = normal(sqlDe(i).sql);
      expect(texto).toMatch(/SET reconocido_en = COALESCE\(reconocido_en, \$1::timestamptz\)/);
      expect(texto).toMatch(/reconocido_por_id = COALESCE\(reconocido_por_id, \$2\)/);
      expect(texto).toContain("estado IN ('error','omitido')");
    }
    expect(sqlDe(0).params).toEqual([AHORA.toISOString(), 9, ID]);
  });

  it('id que no es aviso (otro estado o inexistente) → 404 FlitoEnvioSoportesError', async () => {
    executeMock.mockResolvedValue([]);
    const p = avisos.reconocerAvisoEnvioSoportes(ID, 9, AHORA);
    await expect(p).rejects.toBeInstanceOf(FlitoEnvioSoportesError);
    await expect(p).rejects.toMatchObject({ status: 404, code: 'no_encontrado' });
  });
});
