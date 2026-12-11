// Épica #14706 (ADR-0059 D7) — administración del doble factor de otro usuario.
//
// Las rutas se montan en `users.routes.ts` (el lector de montajes de permisos lee ese fichero, con el literal
// `exigirFuncion('…')`); la lógica HTTP vive aquí, patrón `users-baja.ts`. Sin rol ni función nueva:
//   - restablecer: `usuarios.sesiones.invalidar` — borra secreto, pendiente, `ultimo_paso` y códigos, deja `exigido=true`
//     SIEMPRE (el siguiente login pide revincular; addendum 2026-12-11 (b) de ADR-0059) y cierra sesiones
//     (`session_invalidated_at`);
//   - exigencia: `usuarios.usuario.editar` — «activar por admin» = exigir la vinculación en el próximo login. Retirar
//     la exigencia NO cierra sesiones (decisión humana, 2026-12-10);
//   - desactivar: `usuarios.usuario.editar` — quita un factor ACTIVO (secreto, pendiente, `ultimo_paso`, códigos) y la
//     exigencia; NO cierra sesiones. Sobre uno mismo → 400: el propio factor se desactiva desde Perfil, con contraseña
//     y código (D6); la ruta de admin no pide reautenticación.

import type { Request, Response } from 'express';
import { z } from 'zod';
import { and, eq, isNull } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { users } from '../../db/schema.js';
import { invalidateSessionCacheFor } from '../../shared/middleware/auth.js';
import { audit } from '../../shared/middleware/audit.js';
import { desactivarPorAdmin, fijarExigencia, restablecer } from '../auth/mfa/mfa.service.js';

const exigenciaSchema = z.object({ exigido: z.boolean() });

function idDe(req: Request, res: Response): number | null {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'ID inválido' });
    return null;
  }
  return id;
}

/** POST /api/users/:id/mfa/restablecer — el usuario perdió el teléfono y los códigos. */
export async function handleRestablecerMfa(req: Request, res: Response): Promise<void> {
  const id = idDe(req, res);
  if (id === null) return;
  if (!(await restablecer(id))) {
    res.status(404).json({ error: 'Usuario no encontrado' });
    return;
  }
  invalidateSessionCacheFor(id);
  await audit(req, {
    action: 'update', resource: 'user_mfa', resourceId: String(id),
    detail: 'Doble factor restablecido por el administrador [sesiones invalidadas]',
  });
  res.json({ ok: true });
}

/** PUT /api/users/:id/mfa/exigencia — { exigido } */
export async function handleExigenciaMfa(req: Request, res: Response): Promise<void> {
  const id = idDe(req, res);
  if (id === null) return;
  const parsed = exigenciaSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Indica si el doble factor es obligatorio (exigido: true o false)' });
    return;
  }
  const [u] = await db.select({ id: users.id }).from(users)
    .where(and(eq(users.id, id), isNull(users.deletedAt))).limit(1);
  if (!u) {
    res.status(404).json({ error: 'Usuario no encontrado' });
    return;
  }
  const { exigido } = parsed.data;
  await fijarExigencia(id, exigido);
  await audit(req, {
    action: 'update', resource: 'user_mfa', resourceId: String(id),
    detail: exigido ? 'Doble factor exigido por el administrador' : 'Exigencia de doble factor retirada por el administrador',
  });
  res.json({ ok: true, exigido });
}

/** POST /api/users/:id/mfa/desactivar — responde el resumen MFA resultante (`{ ok, estado, exigido }`). */
export async function handleDesactivarMfa(req: Request, res: Response): Promise<void> {
  const id = idDe(req, res);
  if (id === null) return;
  if (id === req.user!.sub) {
    res.status(400).json({ error: 'Tu propio doble factor se desactiva desde Perfil, con tu contraseña y un código.' });
    return;
  }
  if (!(await desactivarPorAdmin(id))) {
    res.status(404).json({ error: 'Usuario no encontrado' });
    return;
  }
  await audit(req, {
    action: 'update', resource: 'user_mfa', resourceId: String(id),
    detail: 'Doble factor desactivado por el administrador',
  });
  res.json({ ok: true, estado: 'inactivo', exigido: false });
}
