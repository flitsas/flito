/**
 * Épica #15149 (ADR-0067, bloque 2) — contexto del actor para procesar a mano: el mismo que armarían las rutas de Derechos
 * (`alcanceDe(req)`) y de Impuestos (`contextoImpuesto`: el alcance sale del ENLACE del usuario, leído de BD en cada petición,
 * nunca del nombre del rol; HU #13426). Copiado aquí (3 líneas) para no importar un archivo de rutas desde un servicio.
 */
import type { Request } from 'express';
import { alcanceDe, alcanceDeUsuario } from '../../shared/middleware/frontera-enlace.js';
import { resolverPermisos } from '../../shared/permisos-efectivos.js';
import type { ContextoProcesamiento } from './flito-drives-secretarias.procesar.js';

export async function contextoDeRequest(req: Request): Promise<ContextoProcesamiento> {
  const u = req.user!;
  const base = { userId: Number(u.sub), username: u.username, role: u.role };
  const p = await resolverPermisos(base.userId);
  const alcance = await alcanceDeUsuario(base.userId, p.ok ? p.tipoEnlace : null);
  return {
    derechos: { ...base, alcance: await alcanceDe(req) },
    impuestos: { ...base, organismos: alcance.enlace === 'organismos_transito' ? alcance.organismos : [], alcance },
  };
}
