// FLITO jerarquía de compañías de concesión (HTTP, SOLO LECTURA) — Épica #14821 (ADR-0054). Montado en
// `/api/flito/jerarquia`. Diseño: docs/diseno/epica-14821-jerarquia-concesiones.md.
//
// Coexistencia: habla con `flito-sync` (que ESCRIBE el espejo `flito_compania_flit2`, bajo el candado de lectura de
// FLIT 2) y lee la tabla legacy `clients` (se enlaza por NIT; este módulo no la toca). No hay ruta de escritura.
//
// Reglas de negocio (RN-JER-n, §3.1 del diseño):
//   RN-JER-1  La jerarquía vive en FLIT 2. Solo `flito-sync` escribe estas tablas, bajo el candado (RN-09). Sin escritura HTTP.
//   RN-JER-2  Un tenant tiene a lo sumo un `parent_tenant_id`. Profundidad ≤ 2: un hijo no puede ser padre
//             (violación → `profundidad_invalida`, no se vincula, no frena el feed).
//   RN-JER-3  Clave `parentTenantId` ausente = el feed no informa (no se toca nada); presente con null = sin padre
//             (se desvincula). Un campo nuevo nunca invalida un ítem; un valor no-uuid se normaliza a null.
//   RN-JER-4  Padre = el vigente. Gana el último estado leído, sin guarda de `syncVersion` para la jerarquía.
//             Aplicar el mismo estado dos veces no cambia ni registra nada (idempotente).
//   RN-JER-5  El vínculo se resuelve por NIT exacto contra clientes vigentes (RN-CLI-9). FLITO nunca crea clientes por
//             el feed: tenant sin cliente → `hijo_sin_cliente`; padre sin cliente → `padre_sin_cliente`.
//   RN-JER-6  Un cliente eliminado sale del vínculo en la corrida siguiente; los trámites conservan su `compania_id`.
//   RN-JER-7  La ficha muestra la etiqueta «<padre> / <hijo>» para un hijo vinculado, calculada en el backend; si otro
//             cliente vinculado comparte la misma etiqueta se añade « (NIT <nit>)». No se propaga a otras pantallas.
//   RN-JER-8  La ficha muestra solo la concesión propia del cliente (su padre, si es hijo; sus hijos, si es cabeza).
//   RN-JER-9  Falla abierta: un error aplicando jerarquía corre en savepoint, se loguea y marca la relectura pendiente;
//             no frena la página ni toca SOAT/impuestos/logística.
//   RN-JER-10 Backfill con sondeo automático mientras `jerarquia_observada_en IS NULL`; relectura propia con cursor
//             `cursor_relectura_jerarquia`, que aplica solo jerarquía y acepta el mismo `syncVersion`.
//   RN-JER-11 Tipo y NIT de compañía no son PII: el DTO proyecta solo id, nombre, nit, tipo (nunca contacto ni dirección).
//             Si `clients.person_type` es persona natural, `nit` va null (podría ser una cédula).
//   RN-JER-12 Cada cambio de padre o de tipo deja una fila en `flito_compania_flit2_cambios` (sin PII).
//   RN-JER-13 Pendientes visibles: lo informado por FLIT 2 que aún no existe como cliente vigente y las anomalías se
//             listan en `GET /pendientes`; lo ve todo el que entra a Clientes (`clients.clientes.ver`). Un fallo al
//             cargarlos nunca bloquea la pantalla.
//   RN-JER-14 El tipo se muestra como llega (código crudo de FLIT 2): sin tabla de traducción ni lista cerrada.
//
// Ley 1581: en el path solo va el id opaco `clients.id`; ningún NIT ni nombre en URL, query ni logs. El DTO no proyecta
// columnas personales del titular, así que no aplica `logPiiAccess` (AGENTS.md §16).
//
// B0 (contract-first): ESTAS RUTAS SON STUBS. Devuelven la forma final del contrato con «independiente» / sin pendientes
// para que el web se desarrolle contra ellas; B1 las reemplaza por el servicio real (404 si el cliente no existe).
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import type { FichaConcesionDto, PendientesJerarquiaRespuesta } from '@operaciones/shared-types';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion } from '../../shared/middleware/exigir-funcion.js';

const router = Router();
router.use(authMiddleware);

const idSchema = z.object({ id: z.coerce.number().int().positive() });

router.get('/companias/:id', exigirFuncion('clients.clientes.ver'), (req: Request, res: Response) => {
  const parsed = idSchema.safeParse(req.params);
  if (!parsed.success) {
    res.status(400).json({ error: 'Identificador de cliente inválido.' });
    return;
  }
  // STUB B0: sin lectura de `clients` ni del espejo (nombre vacío; B1 lo completa y añade el 404).
  const ficha: FichaConcesionDto = {
    rol: 'independiente',
    compania: { clienteId: parsed.data.id, nombre: '', nit: null, tipoFlit2: null, etiqueta: '' },
    etiqueta: '',
    padre: null,
    padrePendiente: null,
    hijos: [],
    hijosPendientes: 0,
  };
  res.set('Cache-Control', 'no-store');
  res.json(ficha);
});

router.get('/pendientes', exigirFuncion('clients.clientes.ver'), (_req: Request, res: Response) => {
  const cuerpo: PendientesJerarquiaRespuesta = { items: [] }; // STUB B0
  res.set('Cache-Control', 'no-store');
  res.json(cuerpo);
});

export default router;
