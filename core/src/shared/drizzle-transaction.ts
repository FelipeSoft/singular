import type { NodePgQueryResultHKT } from 'drizzle-orm/node-postgres';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import type { TransactionContext } from './transaction-context';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type DrizzleDatabase = PgDatabase<NodePgQueryResultHKT, any>;

class DrizzleTransactionContext {
  constructor(readonly executor: DrizzleDatabase) {}
}

/** Embrulha uma transação (ou conexão) do Drizzle no handle opaco repassado entre Bounded Contexts (B6). */
export function toTransactionContext(executor: DrizzleDatabase): TransactionContext {
  return new DrizzleTransactionContext(executor) as unknown as TransactionContext;
}

/** Recupera o executor do Drizzle; só adapters de persistência devem chamar. */
export function unwrapTransactionContext(context: TransactionContext): DrizzleDatabase {
  if (!((context as unknown) instanceof DrizzleTransactionContext)) {
    throw new Error('Unsupported TransactionContext');
  }
  return (context as unknown as DrizzleTransactionContext).executor;
}

/** Executa `work` em uma transação nova e entrega o contexto opaco correspondente. */
export async function runInTransaction<T>(
  db: DrizzleDatabase,
  work: (transaction: TransactionContext) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => work(toTransactionContext(tx as unknown as DrizzleDatabase)));
}
