// Visor noVNC de «Renovar acceso» (Épica #15156, ADR-0067). Montado en /api/flito/derechos ANTES del router
// del módulo y SIN `authMiddleware` a propósito: lo abre una iframe, que no manda Bearer. Autoriza el
// ticket HMAC (cookie HttpOnly; fallback query `ticket`) del job activo, que solo emite
// `POST /drive/sesion/iniciar` tras sesión + `derechos.drive.procesar`. El WebSocket, en el servicio.

import { Router, type Request, type Response } from 'express';
import { proxyNovncHttp, SittiSesionError } from './flito-derechos-sitti-sesion.service.js';

const router = Router();

function visor(req: Request, res: Response): void {
  try {
    proxyNovncHttp(req, res);
  } catch (e) {
    if (e instanceof SittiSesionError) {
      res.status(e.status).json({ error: e.message, code: e.code });
      return;
    }
    throw e;
  }
}

router.get('/drive/sesion/vnc', visor);
// Express 4: el splat queda en `req.params[0]` (assets noVNC bajo el mismo path).
router.get('/drive/sesion/vnc/*', visor);

export default router;
