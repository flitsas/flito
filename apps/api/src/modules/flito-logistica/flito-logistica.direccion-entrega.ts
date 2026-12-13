// Épica #15021 (bloque 4; diseño §7.4; UX `docs/ux/logistica-direcciones-15021.md` §13, cerradas) — la dirección de una
// entrega y lo que `crearTramo` copia al acta (`CrearTramoInput.direccionEntrega`). Todo va en la transacción del llamador.
//
// `resolverDireccionEntrega` traduce el `DireccionEntregaCuerpo` de programar entrega y de salida externa (N2; Zod:
// `direccionEntregaCuerpoSchema`):
//   · `{ direccionId }` → una dirección ACTIVA de la libreta de ESA compañía. Si no lo es (de otra compañía, inactiva o
//     inexistente) → 422 `DIRECCION_ENTREGA_NO_DISPONIBLE`, con el mismo mensaje en los tres casos: nunca devuelve la de
//     otra compañía (IDOR) ni dice si existe;
//   · `{ libre, guardar: false }` → la escrita, sin tocar la libreta (`direccionId: null`);
//   · `{ libre, guardar: true }` → además la agrega a la libreta (`insertarEnLibreta`). Un 409 de alias o de tope hace
//     fallar TODO: la transacción del llamador se revierte y no se programa nada. Sin predeterminada activa, la guardada
//     queda como predeterminada (P1, D7);
//   · `null` → `null`: el acta queda sin dirección y no bloquea (AC6).
//
// `direccionPredeterminadaDe` — CONTRATO para B2a (cierre de OT «directo al cliente», opción A de UX §13): la
// predeterminada activa de la libreta o, si no hay, la de la ficha (`clients.address` + `clients.city`), o `null` si la
// ficha tampoco tiene dirección. Se pasa tal cual a `crearTramo({ direccionEntrega })`.
//
// El alcance (¿puede este usuario programar para esa compañía?) lo valida el llamador ANTES; aquí solo se garantiza que
// la dirección sea de la compañía del tramo. Lo leído no sale en ninguna respuesta de este archivo: se copia al acta. PII
// (contacto y teléfono): nunca a logs.

import { and, eq } from 'drizzle-orm';
import {
  CODIGO_ERROR_DIRECCIONES,
  type DireccionEntregaCuerpo, type DireccionEntregaLibre, type DireccionResuelta,
} from '@operaciones/shared-types';
import { clients, flitoClienteDirecciones } from '../../db/schema.js';
import { LogisticaError, type DbOrTx } from './flito-logistica.base.js';
import { insertarEnLibreta, type FilaDireccion } from './flito-logistica-direcciones.service.js';

const D = flitoClienteDirecciones;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 422: el `direccionId` no es una dirección ACTIVA de la compañía del tramo. Mismo mensaje en todos los casos. */
export class DireccionEntregaNoDisponibleError extends LogisticaError {
  constructor() {
    super('La dirección elegida ya no está disponible para esta compañía. Elija otra.', 422, undefined, CODIGO_ERROR_DIRECCIONES.NO_DISPONIBLE);
    this.name = 'DireccionEntregaNoDisponibleError';
  }
}

/** 422: la dirección escrita llega sin lo obligatorio. La ruta ya lo rechaza con Zod; esto cubre a un llamador interno. */
export class DireccionEntregaIncompletaError extends LogisticaError {
  constructor(mensaje: string) { super(mensaje, 422, undefined, 'DIRECCION_ENTREGA_INCOMPLETA'); this.name = 'DireccionEntregaIncompletaError'; }
}

const COLUMNAS = {
  id: D.id, direccion: D.direccion, municipio: D.municipio, indicaciones: D.indicaciones,
  contactoNombre: D.contactoNombre, contactoTelefono: D.contactoTelefono,
};

type Copiable = Pick<FilaDireccion, keyof typeof COLUMNAS>;

const resuelta = (f: Copiable): DireccionResuelta => ({
  direccionId: f.id, direccion: f.direccion, municipio: f.municipio, indicaciones: f.indicaciones,
  contactoNombre: f.contactoNombre, contactoTelefono: f.contactoTelefono,
});

const limpio = (v: string | null | undefined): string | null => {
  const t = v?.trim();
  return t ? t : null;
};

function datosLibres(l: DireccionEntregaLibre) {
  const direccion = limpio(l.direccion);
  const municipio = limpio(l.municipio);
  if (!direccion || !municipio) throw new DireccionEntregaIncompletaError('La dirección y el municipio son obligatorios');
  return {
    direccion, municipio, indicaciones: limpio(l.indicaciones),
    contactoNombre: limpio(l.contactoNombre), contactoTelefono: limpio(l.contactoTelefono),
  };
}

/** Ver la cabecera. `usuarioId` firma el alta en la libreta cuando `guardar: true`. */
export async function resolverDireccionEntrega(
  tx: DbOrTx, d: { companiaId: number; cuerpo: DireccionEntregaCuerpo; usuarioId: number },
): Promise<DireccionResuelta | null> {
  const { cuerpo } = d;
  if (cuerpo === null) return null;
  if ('direccionId' in cuerpo) {
    if (!UUID.test(cuerpo.direccionId)) throw new DireccionEntregaNoDisponibleError();
    // La compañía y `activa` van EN EL WHERE: el id de otra compañía no se lee nunca.
    const [f] = await tx.select(COLUMNAS).from(D)
      .where(and(eq(D.id, cuerpo.direccionId), eq(D.companiaId, d.companiaId), eq(D.activa, true))).limit(1);
    if (!f) throw new DireccionEntregaNoDisponibleError();
    return resuelta(f);
  }
  const datos = datosLibres(cuerpo.libre);
  if (!cuerpo.guardar) return { direccionId: null, ...datos };
  const alias = limpio(cuerpo.libre.alias);
  if (!alias) throw new DireccionEntregaIncompletaError('El alias es obligatorio para guardar la dirección');
  const fila = await insertarEnLibreta(tx, { companiaId: d.companiaId, datos: { alias, ...datos }, usuarioId: d.usuarioId });
  return resuelta(fila);
}

/** Contrato para B2a: ver la cabecera. Va en la transacción del llamador (lee, no bloquea). */
export async function direccionPredeterminadaDe(tx: DbOrTx, companiaId: number): Promise<DireccionResuelta | null> {
  const [f] = await tx.select(COLUMNAS).from(D)
    .where(and(eq(D.companiaId, companiaId), eq(D.predeterminada, true), eq(D.activa, true))).limit(1);
  if (f) return resuelta(f);
  const [c] = await tx.select({ address: clients.address, city: clients.city }).from(clients).where(eq(clients.id, companiaId)).limit(1);
  const direccion = limpio(c?.address);
  if (!direccion) return null;
  return { direccionId: null, direccion, municipio: limpio(c?.city), indicaciones: null, contactoNombre: null, contactoTelefono: null };
}
