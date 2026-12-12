// Épica #14911 (ADR-0061) — la ficha «Cliente 360» de un cliente y el detalle de una de sus cifras.
// Diseño: docs/diseno/epica-14911-clientes-360-informes.md §2.1–§2.4 y §2.6.
//
//   RN-C360-F1  Las cifras salen de `consultarTableroCliente` (el MISMO motor y caché que el enlace público, RN-TC-B1): la
//               ficha no tiene SQL propio de cifras. Cada bloque llega en su sobre `ok | error` (RN-11 del tablero).
//   RN-C360-F2  Alcance por concesión con `companiasDeConcesion`: la cabeza ve sus hijas `vinculado`, la hija se ve sola.
//   RN-C360-F3  404 si el cliente no existe o está borrado. Un cliente INACTIVO se sirve con `activo: false` (la página
//               pinta el aviso «Cliente inactivo»): a él se llega por su id, no desde el selector.
//   RN-C360-F4  `salud` = `saludDe(alertas)` del motor (la misma regla que la lista); `desconocida` si el bloque `alertas`
//               viene en error; `sin_datos` si la concesión no tiene ningún dato (RN-10).
//   RN-C360-F5  «Quién radica» es el bloque `porGestor` del motor: nombre del gestor y la fila «Sin gestor». Sin
//               `logPiiAccess` (no es dato del titular, §2.6). Sin Flota ni «Su día en Operaciones» (PR b).
//   RN-C360-F6  `detalle` reutiliza `consultarDetalleCliente` (lista blanca de columnas, sin dinero ni cédula) y devuelve
//               el registro PII con el motivo «Operaciones · Cliente 360»: la ruta lo escribe ANTES de responder.
import type { ClienteFicha360, DetalleFicha360Body, RespuestaFicha360 } from '@operaciones/shared-types';
import type { PiiAuditOpts } from '../../shared/pii-audit.js';
import { companiasDeConcesion, type ConcesionDeCliente } from '../flito-jerarquia/flito-jerarquia.concesion-sql.js';
import { saludDe, type AlcancePublico } from '../flito-torre-cliente/flito-torre-cliente.bloques.js';
import { consultarDetalleCliente, type DetalleClienteResuelto } from '../flito-torre-cliente/flito-torre-cliente.detalle.service.js';
import { consultarTableroCliente, resolverRangoCliente } from '../flito-torre-cliente/flito-torre-cliente.tablero.service.js';
import { ClienteNoEncontradoError, TorreClienteNoDisponibleError } from './flito-clientes-360.errors.js';
import { repoClientes360 } from './flito-clientes-360.resumen.service.js';

/** Motivo del registro en `pii_access_log` del detalle de la ficha (§2.6). */
export const MOTIVO_PII_CLIENTE_360 = 'Operaciones · Cliente 360';
const MOTIVO_PII_ENLACE = 'Enlace público torre cliente';

async function concesionDe(clienteId: number): Promise<{ concesion: ConcesionDeCliente; alc: AlcancePublico }> {
  const concesion = await companiasDeConcesion(clienteId);
  if (!concesion.companias.length) throw new ClienteNoEncontradoError();
  return { concesion, alc: { clienteId, esCabeza: concesion.esCabeza, companias: concesion.companias } };
}

/** `POST /clientes/:clienteId/ficha`. El rango se valida ANTES de leer la base (400 sin consultas). */
export async function consultarFicha360(clienteId: number, body: { desde?: string; hasta?: string }, hoy: string): Promise<RespuestaFicha360> {
  const rango = resolverRangoCliente(body, hoy);
  const [fila] = await repoClientes360.filas(clienteId);
  if (!fila) throw new ClienteNoEncontradoError();
  const { concesion, alc } = await concesionDe(clienteId);
  const cliente: ClienteFicha360 = {
    id: fila.id, nombre: fila.nombre, activo: fila.activo, esCabeza: concesion.esCabeza,
    padre: fila.cabezaId != null && fila.cabezaNombre != null ? { id: fila.cabezaId, nombre: fila.cabezaNombre } : null,
    companias: concesion.companias.map((c) => ({ id: c.id, nombre: c.nombre })),
  };

  const r = await consultarTableroCliente({ nombre: fila.nombre, alc, rango, hoy });
  if (r.estado === 'sin_datos') return { estado: 'sin_datos', cliente, rango: r.rango, hoy: r.hoy };
  // `consultarTableroCliente` solo devuelve `activa | sin_datos` (la `inactiva` es del enlace público).
  if (r.estado !== 'activa') throw new TorreClienteNoDisponibleError();
  const salud = r.bloques.alertas.estado === 'ok' ? saludDe(r.bloques.alertas.datos) : 'desconocida';
  return {
    estado: 'activa', cliente, rango: r.rango, periodoAnterior: r.periodoAnterior, hoy: r.hoy, generadoEn: r.generadoEn, salud,
    bloques: r.bloques,
  };
}

/** `POST /clientes/:clienteId/detalle`. Devuelve las filas y el registro PII que la ruta escribe antes de responder. */
export async function detalleFicha360(clienteId: number, body: DetalleFicha360Body, hoy: string): Promise<DetalleClienteResuelto> {
  const rango = resolverRangoCliente(body, hoy);
  const { alc } = await concesionDe(clienteId);
  const { resultado, registroPii } = await consultarDetalleCliente(alc, {
    origen: body.origen, corte: body.corte, hoy: body.hoy, pagina: body.pagina, tamano: body.tamano, placa: body.placa,
    rango, hoyDia: hoy,
  });
  const registro: PiiAuditOpts = {
    ...registroPii, motivo: registroPii.motivo?.replace(MOTIVO_PII_ENLACE, MOTIVO_PII_CLIENTE_360) ?? MOTIVO_PII_CLIENTE_360,
  };
  return { resultado, registroPii: registro };
}
