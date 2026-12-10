// FLITO jerarquía de compañías de concesión — expresiones SQL compartidas para los listados (Épica #14821, ADR-0054 enmienda).
// Diseño: docs/ux/flito-concesion-listados-14821-slim.md, «Diseño técnico» §1.
//
// Un único sitio decide qué es «Concesión» en un listado (SOAT, Impuestos, Gestión de trámites, Reporte de costos).
// Cada listado llama a `conJoinsConcesion` DESPUÉS de unir la compañía (la columna `compania` es `clients.id`) y usa
// `expresionesConcesion` para la columna y `condicionConcesion` para el filtro.
//
// Reglas (F = espejo `flito_compania_flit2` de la compañía; P = su padre):
//   RN-JER-8   Solo la concesión ajena: una hija vinculada muestra a su cabeza; una cabeza con hijas vinculadas NO se muestra
//              a sí misma (columna «—»). Sigue entrando al filtro de su concesión, junto a sus hijas.
//   RN-JER-11  Solo nombre. Nunca NIT ni `tenant_id` en el SELECT (el espejo se une por `cliente_id` / `tenant_id`, solo como clave).
//   RN-JER-14  El tipo se compara crudo (`upper(trim(tipo))`): solo `CONCESION` cuenta como cabeza de red; `MARCA_BLANCA` y
//              cualquier otro tipo quedan como independiente (sin concesión).
//   Padre sin cliente (`padre_sin_cliente`): la concesión NO tiene id de cliente; su nombre sale del espejo del padre.
//   Cliente eliminado (`deleted_at`): ni cabeza ni padre cuentan (RN-CLI-9), igual que en el resto de la jerarquía.
//
// Todo va con el query builder de Drizzle o `sql` con parámetros: nada de concatenar cadenas.
// Las uniones son 1:1 por clave única (`cliente_id` parcial único, `tenant_id` PK, `clients.id` PK): no duplican filas.
// Logs: no hay ninguno aquí.

import { and, asc, eq, exists, inArray, isNull, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import { alias, type PgSelect } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import type { FacetaConcesion, FiltroConcesion } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { clients, flitoCompaniaFlit2 } from '../../db/schema.js';
import { clienteVigente } from '../clients/cliente-operable.js';

// Alias fijos: los listados no deben reutilizar estos nombres para otra cosa.
const jerFc = alias(flitoCompaniaFlit2, 'jer_fc');       // espejo de la compañía
const jerPcli = alias(flitoCompaniaFlit2, 'jer_pcli');   // espejo del padre, por cliente_id
const jerPten = alias(flitoCompaniaFlit2, 'jer_pten');   // espejo del padre, por tenant_id (padre sin cliente)
const jerCliF = alias(clients, 'jer_cli_f');             // clients de la compañía (nombre de cabeza)
const jerCliPadre = alias(clients, 'jer_cli_padre');     // clients del padre (nombre de hija)

/** 400: el filtro «Concesión» no es válido (ids no enteros positivos, más de 50, o `sinConcesion` no booleano). */
export class FiltroConcesionInvalidoError extends Error {
  readonly status = 400;
  constructor() {
    super('Filtro de concesión no válido.');
    this.name = 'FiltroConcesionInvalidoError';
  }
}

// Condiciones (sin parámetros de usuario: solo columnas y constantes fijas).
const esHijaVinculada = (): SQL => sql`(
  ${jerFc.estadoVinculo} = ${'vinculado'}
  and ${jerFc.padreClienteId} is not null
  and upper(trim(${jerPcli.tipo})) = ${'CONCESION'}
  and ${jerCliPadre.id} is not null
)`;

const esCabezaConHijas = (): SQL => sql`(
  ${jerFc.padreClienteId} is null
  and ${jerFc.parentTenantId} is null
  and upper(trim(${jerFc.tipo})) = ${'CONCESION'}
  and ${jerCliF.id} is not null
  and exists (
    select 1 from ${flitoCompaniaFlit2} jer_hija
    where jer_hija.padre_cliente_id = ${jerFc.clienteId}
      and jer_hija.estado_vinculo = ${'vinculado'}
  )
)`;

const esPadreSinCliente = (): SQL => sql`(
  ${jerFc.estadoVinculo} = ${'padre_sin_cliente'}
  and ${jerFc.padreClienteId} is null
  and ${jerFc.parentTenantId} is not null
  and upper(trim(${jerPten.tipo})) = ${'CONCESION'}
  and ${jerPten.nombre} is not null
)`;

/**
 * Columnas «Concesión» de un listado. Requiere que antes se haya llamado a `conJoinsConcesion`.
 * `concesionId` es el id de `clients` de la cabeza (o NULL); `concesionNombre` es su nombre (o NULL → «—» en la UI).
 */
export function expresionesConcesion(): { concesionId: SQL<number | null>; concesionNombre: SQL<string | null> } {
  // Una cabeza NO es su propia concesión: su columna queda vacía («—»). Solo las hijas y las que cuelgan de un padre
  // sin cliente tienen concesión.
  return {
    concesionId: sql<number | null>`case
      when ${esHijaVinculada()} then ${jerFc.padreClienteId}
      else null end`,
    concesionNombre: sql<string | null>`case
      when ${esHijaVinculada()} then ${jerCliPadre.name}
      when ${esPadreSinCliente()} then ${jerPten.nombre}
      else null end`,
  };
}

/**
 * LEFT JOIN del listado con el espejo de la jerarquía. `compania` es la columna `clients.id` de la compañía del
 * registro (p. ej. `flitoTramites.companiaId`). Debe llamarse DESPUÉS de unir esa compañía. Todas las uniones son
 * LEFT y 1:1: no multiplican filas.
 */
export function conJoinsConcesion<Q extends PgSelect>(q: Q, compania: SQLWrapper) {
  return q
    .leftJoin(jerFc, eq(jerFc.clienteId, compania))
    .leftJoin(jerPcli, eq(jerPcli.clienteId, jerFc.padreClienteId))
    .leftJoin(jerPten, eq(jerPten.tenantId, jerFc.parentTenantId))
    .leftJoin(jerCliF, and(eq(jerCliF.id, compania), isNull(jerCliF.deletedAt)))
    .leftJoin(jerCliPadre, and(eq(jerCliPadre.id, jerFc.padreClienteId), isNull(jerCliPadre.deletedAt)));
}

/**
 * Condición de filtro «Concesión». Con `concesiones` (ids de cabeza): la concesión es uno de esos ids. Con
 * `sinConcesion`: la compañía existe y no tiene concesión (independientes, Marca Blanca, hijas de padre sin cliente
 * incluidas). Ambos a la vez se combinan con OR. Devuelve null si no hay filtro.
 */
export function condicionConcesion(f: FiltroConcesion, compania: SQLWrapper): SQL | null {
  const expr = expresionesConcesion();
  const condiciones: SQL[] = [];
  if (f.concesiones && f.concesiones.length > 0) {
    // La concesión elegida trae sus hijas (concesionId) y a la propia cabeza (que no muestra columna, pero es la concesión).
    condiciones.push(sql`(${inArray(expr.concesionId, f.concesiones)} or (${esCabezaConHijas()} and ${inArray(jerFc.clienteId, f.concesiones)}))`);
  }
  if (f.sinConcesion) {
    // Sin concesión = independientes, Marca Blanca, sin vínculo… Una cabeza sí tiene concesión (es ella), no entra aquí.
    condiciones.push(sql`(${compania} is not null and ${expr.concesionNombre} is null and not coalesce(${esCabezaConHijas()}, false))`);
  }
  if (condiciones.length === 0) return null;
  return sql`(${sql.join(condiciones, sql` or `)})`;
}

/**
 * Faceta «Concesión»: cabezas de red (tipo CONCESION, sin padre, cliente vigente) con al menos una hija vinculada.
 * Solo nombres e ids de `clients`.
 */
export async function facetaConcesiones(ejecutor: typeof db = db): Promise<FacetaConcesion[]> {
  const hija = alias(flitoCompaniaFlit2, 'jer_hija');
  return ejecutor
    .select({ id: clients.id, nombre: clients.name })
    .from(clients)
    .innerJoin(jerFc, eq(jerFc.clienteId, clients.id))
    .where(and(
      clienteVigente(),
      isNull(jerFc.padreClienteId),
      isNull(jerFc.parentTenantId),
      sql`upper(trim(${jerFc.tipo})) = ${'CONCESION'}`,
      exists(
        ejecutor.select({ uno: sql<number>`1` }).from(hija)
          .where(and(eq(hija.padreClienteId, clients.id), eq(hija.estadoVinculo, 'vinculado'))),
      ),
    ))
    .orderBy(asc(clients.name));
}

const filtroConcesionSchema = z.object({
  concesiones: z.array(z.number().int().positive()).max(50).optional(),
  sinConcesion: z.boolean().optional(),
});

/** Valida el filtro «Concesión» de una query o de un body. Entrada ausente = sin filtro. */
export function parseFiltroConcesion(entrada: unknown): FiltroConcesion {
  const r = filtroConcesionSchema.safeParse(entrada ?? {});
  if (!r.success) throw new FiltroConcesionInvalidoError();
  return r.data;
}

/** Las compañías que alcanza la torre pública de un cliente (Épica #14682, ADR-0058). Solo ids y nombres de `clients`. */
export interface ConcesionDeCliente {
  /** ¿Es cabeza de concesión con al menos una hija vinculada vigente? */
  esCabeza: boolean;
  /** El propio cliente primero y, si es cabeza, sus hijas por nombre. `[]` si el cliente no existe o está borrado. */
  companias: { id: number; nombre: string }[];
}

/**
 * Épica #14682 (ADR-0058 C1, diseño §7 «Concesión»): la cabeza de una concesión (tipo `CONCESION` crudo y sin padre,
 * RN-JER-14) ve a sus hijas `vinculado` con `clients.deleted_at IS NULL`; una hija o una compañía independiente se ve
 * solo a sí misma. Se resuelve en CADA petición (sin caché): un cambio de jerarquía aplica de inmediato.
 */
export async function companiasDeConcesion(clienteId: number, ejecutor: typeof db = db): Promise<ConcesionDeCliente> {
  const [propia] = await ejecutor
    .select({ id: clients.id, nombre: clients.name, cabeza: sql<boolean>`coalesce(${jerFc.padreClienteId} is null
      and ${jerFc.parentTenantId} is null and upper(trim(${jerFc.tipo})) = ${'CONCESION'}, false)` })
    .from(clients)
    .leftJoin(jerFc, eq(jerFc.clienteId, clients.id))
    .where(and(eq(clients.id, clienteId), isNull(clients.deletedAt)))
    .limit(1);
  if (!propia) return { esCabeza: false, companias: [] };
  const yo = { id: propia.id, nombre: propia.nombre };
  if (!propia.cabeza) return { esCabeza: false, companias: [yo] };
  const hija = alias(flitoCompaniaFlit2, 'jer_hija');
  const hijas = await ejecutor
    .select({ id: clients.id, nombre: clients.name })
    .from(hija)
    .innerJoin(clients, eq(clients.id, hija.clienteId))
    .where(and(eq(hija.padreClienteId, clienteId), eq(hija.estadoVinculo, 'vinculado'), isNull(clients.deletedAt)))
    .orderBy(asc(clients.name), asc(clients.id));
  const otras = hijas.filter((h) => h.id !== clienteId);
  return { esCabeza: otras.length > 0, companias: [yo, ...otras] };
}
