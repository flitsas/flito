// El mundo de los tickets de soporte (Épica #15202) contra PostgreSQL de verdad: aplica sus migraciones y siembra dos personas del equipo,
// todo en una transacción que termina en ROLLBACK (`base-en-tx.ts`). `db.transaction` del servicio corre en un SAVEPOINT de ella.
import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import type postgres from 'postgres';
import type { CrearTicketConsolaBody } from '@operaciones/shared-types';
import * as schema from '../../src/db/schema.js';
import { abrirBase, enTx, leerMigracion } from './base-en-tx.js';

export type Tx = postgres.TransactionSql;
export type Base = { db: ReturnType<typeof drizzle<typeof schema>> | null };
export interface MundoTickets {
  tx: Tx; ana: number; beto: number; flito: string; flit2: string;
  alta: (cambios?: Partial<CrearTicketConsolaBody>) => CrearTicketConsolaBody;
}

const MIGRACIONES = [
  '0397_flito_tickets_nucleo.sql', '0398_permisos_flito_tickets.sql', '0400_flito_tickets_correos_enlaces.sql', '0401_flito_avisos_tickets.sql',
];

export async function usuario(tx: Tx, nombre: string, correo: string | null = null, rol = 'admin'): Promise<number> {
  const [u] = await tx`INSERT INTO users (username, name, email, password_hash, role, active)
    VALUES (${`t15202-${randomUUID().slice(0, 12)}`}, ${nombre}, ${correo}, 'x', ${rol}, true) RETURNING id`;
  return u!.id as number;
}

/** `actual.db` es lo que el test entrega como `db` del cliente mientras corre `fn`. */
export async function conMundoTickets(actual: Base, fn: (m: MundoTickets) => Promise<void>): Promise<void> {
  const sql = abrirBase();
  try {
    await enTx(sql, async (tx) => {
      for (const m of MIGRACIONES) await tx.unsafe(leerMigracion(m));
      const preparar = (t: Tx): Tx => Object.assign(t, {
        options: sql.options, begin: (cb: (x: Tx) => unknown) => t.savepoint((sp) => cb(preparar(sp as Tx))),
      }) as Tx;
      actual.db = drizzle(preparar(tx) as unknown as postgres.Sql, { schema });
      const ana = await usuario(tx, 'Ana Prueba');
      const beto = await usuario(tx, 'Beto Prueba');
      const sistema = async (codigo: string) => (await tx`SELECT id FROM flito_ticket_sistemas WHERE codigo = ${codigo}`)[0]!.id as string;
      const flito = await sistema('flito');
      await fn({
        tx, ana, beto, flito, flit2: await sistema('flit-2'),
        alta: (cambios) => ({
          claveIdempotencia: randomUUID(), sistemaId: flito, titulo: 'No abre el SOAT', detalle: 'Sale un error al abrir la pantalla.',
          reportante: { nombre: 'Persona Cliente', correo: 'persona@cliente.co' }, ...cambios,
        }),
      });
    });
  } finally {
    actual.db = null;
    await sql.end();
  }
}
