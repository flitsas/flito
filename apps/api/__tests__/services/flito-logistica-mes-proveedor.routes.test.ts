// Épica #15055 B3 PR 2 (ADR-0065 R36) — POST /viajes/mes/buscar: soloSinEnlace + finanzas.reporte_costos.ver.
// App mínima con authMiddleware y exigirFuncion reales; el servicio se dobla.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { SignJWT } from 'jose';
import type { MesProveedorDto } from '@operaciones/shared-types';
import type { PermisosResueltos } from '../../src/shared/permisos-efectivos.js';

const resolverMock = vi.fn<(userId: number) => Promise<PermisosResueltos>>();
vi.mock('../../src/db/client.js', () => ({
  db: { select: vi.fn(), insert: vi.fn(), update: vi.fn(), execute: vi.fn() },
  getPoolStats: vi.fn(),
}));
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false),
}));
vi.mock('../../src/shared/permisos-efectivos.js', async (orig) => ({
  ...(await orig<typeof import('../../src/shared/permisos-efectivos.js')>()),
  resolverPermisos: (id: number) => resolverMock(id),
}));
vi.mock('../../src/shared/historial/permisos-intentos-denegados.js', () => ({
  registrarIntentoDenegado: vi.fn().mockResolvedValue(undefined),
  ventanaActual: () => new Date(),
  VENTANA_DEDUP_MS: 3_600_000,
}));

const buscarMock = vi.fn();
vi.mock('../../src/modules/flito-logistica/flito-logistica-mes-proveedor.service.js', () => ({
  buscarMesProveedor: (...args: unknown[]) => buscarMock(...args),
}));

const { default: viajesRoutes } = await import('../../src/modules/flito-logistica/flito-logistica-viajes.routes.js');

const FUNCION = 'finanzas.reporte_costos.ver';
const PROVEEDOR = 'b0b0b0b0-1111-4222-8333-444455556666';
const RUTA = '/api/flito/logistica/viajes/mes/buscar';

type Enlace = 'ninguno' | 'compania' | 'proveedor';
const ok = (userId: number, tipoEnlace: Enlace, funciones: string[]): PermisosResueltos => ({
  ok: true, userId, rol: `rol_${tipoEnlace}`, tipoEnlace, funciones: new Set(funciones),
  version: `v${userId}`, resueltoEn: new Date(),
  proveedor: tipoEnlace === 'proveedor' ? { id: 'p1', activo: true, servicios: ['soat', 'logistica'] } : null,
});

const token = async (sub: number, role = 'financiera') =>
  `Bearer ${await new SignJWT({ username: `u${sub}`, role })
    .setProtectedHeader({ alg: 'HS256' }).setSubject(String(sub)).setIssuedAt().setExpirationTime('1h')
    .sign(new TextEncoder().encode(process.env.JWT_SECRET))}`;

function app() {
  const a = express();
  a.use(express.json());
  a.use('/api/flito/logistica', viajesRoutes);
  return a;
}

const VACIO: MesProveedorDto = {
  generadoEn: '2099-07-15T17:00:00.000Z', mes: '2099-07', gestor: 'tercero', proveedor: null,
  totalCobrado: 0, cantidad: 0, lineas: [], pagina: 1, porPagina: 50, proveedores: [],
};

beforeEach(() => {
  resolverMock.mockReset();
  buscarMock.mockReset().mockResolvedValue(VACIO);
});

describe('Épica #15055 B3 PR2 — POST /viajes/mes/buscar (R36)', () => {
  it('enlace proveedor con la función ⇒ 403 Sin permisos, sin llamar al servicio', async () => {
    resolverMock.mockResolvedValue(ok(1, 'proveedor', [FUNCION]));
    const r = await request(app()).post(RUTA).set('Authorization', await token(1)).send({ gestor: 'tercero' });
    expect(r.status).toBe(403);
    expect(r.body).toEqual({ error: 'Sin permisos' });
    expect(buscarMock).not.toHaveBeenCalled();
  });

  it('enlace compañía con la función ⇒ 403 Sin permisos, sin llamar al servicio', async () => {
    resolverMock.mockResolvedValue(ok(2, 'compania', [FUNCION]));
    const r = await request(app()).post(RUTA).set('Authorization', await token(2)).send({ gestor: 'tercero' });
    expect(r.status).toBe(403);
    expect(buscarMock).not.toHaveBeenCalled();
  });

  it('sin enlace y sin la función ⇒ 403 de exigirFuncion, sin llamar al servicio', async () => {
    resolverMock.mockResolvedValue(ok(3, 'ninguno', ['pagina.flito_logistica']));
    const r = await request(app()).post(RUTA).set('Authorization', await token(3, 'auditor')).send({ gestor: 'tercero' });
    expect(r.status).toBe(403);
    expect(buscarMock).not.toHaveBeenCalled();
  });

  it('sin enlace con la función ⇒ 200, Cache-Control no-store y cuerpo del servicio', async () => {
    resolverMock.mockResolvedValue(ok(4, 'ninguno', [FUNCION]));
    buscarMock.mockResolvedValue({ ...VACIO, gestor: 'proveedor', proveedor: { id: PROVEEDOR, nombre: 'Demo' }, cantidad: 1 });
    const r = await request(app()).post(RUTA).set('Authorization', await token(4))
      .send({ gestor: 'proveedor', proveedorId: PROVEEDOR, mes: '2099-07' });
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.body).toMatchObject({ gestor: 'proveedor', proveedor: { id: PROVEEDOR }, cantidad: 1 });
    expect(buscarMock).toHaveBeenCalledWith({ gestor: 'proveedor', proveedorId: PROVEEDOR, mes: '2099-07' });
  });

  it('cuerpo inválido ⇒ 400 DATOS_INVALIDOS', async () => {
    resolverMock.mockResolvedValue(ok(5, 'ninguno', [FUNCION]));
    const r = await request(app()).post(RUTA).set('Authorization', await token(5)).send({ gestor: 'proveedor' });
    expect(r.status).toBe(400);
    expect(r.body.codigo).toBe('DATOS_INVALIDOS');
    expect(buscarMock).not.toHaveBeenCalled();
  });
});
