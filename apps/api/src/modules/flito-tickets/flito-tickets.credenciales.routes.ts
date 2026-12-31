// Sistemas que pueden crear tickets y sus claves (Épica #15202, §6.1). La monta `flito-tickets.routes.ts` antes de `/:id`, con su
// `Cache-Control: no-store`. Todo exige `tickets.credenciales.administrar`, exclusiva del Administrador, y toda mutación deja
// `audit()` sin el secreto.
//
// Errores: 400 · 403 · 404 `no_encontrado` · 409 `duplicado`, `en_uso`, `limite_credenciales`, `sistema_inactivo`,
// `ambiente_sin_configurar`.
import { Router, type Request } from 'express';
import type { TicketCredencialDto } from '@operaciones/shared-types';
import { audit } from '../../shared/middleware/audit.js';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion } from '../../shared/middleware/exigir-funcion.js';
import {
  crearSistema, editarSistema, emitirCredencial, listarSistemas, revocarCredencial, rotarCredencial,
} from './flito-tickets.credenciales.js';
import { crearSistemaSchema, editarSistemaSchema, emitirCredencialSchema, paramsId, rotarCredencialSchema } from './flito-tickets.esquemas.js';
import { ruta, usuarioDe, validar } from './flito-tickets.http.js';

const router = Router();
router.use(authMiddleware);

const auditarCredencial = (req: Request, accion: string, k: TicketCredencialDto) => audit(req, {
  action: accion === 'revocar' ? 'update' : 'create', resource: 'flito_ticket_credencial', resourceId: k.id,
  detail: `${accion} · sistema ${k.sistemaId} · ${k.alcances.join(', ')} · vence ${k.venceEn}`,
});

/** `TicketSistemaAccesoDto[]`: con sus credenciales, sin secretos ni hashes. */
router.get('/sistemas', exigirFuncion('tickets.credenciales.administrar'), ruta(async (_req, res) => {
  res.json(await listarSistemas());
}));

router.post('/sistemas', exigirFuncion('tickets.credenciales.administrar'), ruta(async (req, res) => {
  const sistema = await crearSistema(validar(crearSistemaSchema, req.body));
  await audit(req, { action: 'create', resource: 'flito_ticket_sistema', resourceId: sistema.id, detail: `código: ${sistema.codigo}` });
  res.status(201).json(sistema);
}));

/** Con `activo: false` sus credenciales dejan de servir en la petición siguiente. */
router.patch('/sistemas/:id', exigirFuncion('tickets.credenciales.administrar'), ruta(async (req, res) => {
  const cambios = validar(editarSistemaSchema, req.body);
  const sistema = await editarSistema(validar(paramsId, req.params).id, cambios);
  await audit(req, {
    action: 'update', resource: 'flito_ticket_sistema', resourceId: sistema.id, detail: `campos: ${Object.keys(cambios).join(', ')}`,
  });
  res.json(sistema);
}));

/** 201 `TicketCredencialEmitidaDto`: el secreto solo va en esta respuesta. */
router.post('/sistemas/:id/credenciales', exigirFuncion('tickets.credenciales.administrar'), ruta(async (req, res) => {
  const emitida = await emitirCredencial(validar(paramsId, req.params).id, validar(emitirCredencialSchema, req.body), usuarioDe(req));
  await auditarCredencial(req, 'emitir', emitida.credencial);
  res.status(201).json(emitida);
}));

/** La nueva hereda etiqueta y alcances; la anterior sigue vigente hasta revocarla. */
router.post('/credenciales/:id/rotar', exigirFuncion('tickets.credenciales.administrar'), ruta(async (req, res) => {
  const emitida = await rotarCredencial(validar(paramsId, req.params).id, validar(rotarCredencialSchema, req.body ?? {}), usuarioDe(req));
  await auditarCredencial(req, 'rotar', emitida.credencial);
  res.status(201).json(emitida);
}));

router.post('/credenciales/:id/revocar', exigirFuncion('tickets.credenciales.administrar'), ruta(async (req, res) => {
  const credencial = await revocarCredencial(validar(paramsId, req.params).id, usuarioDe(req));
  await auditarCredencial(req, 'revocar', credencial);
  res.json(credencial);
}));

export default router;
