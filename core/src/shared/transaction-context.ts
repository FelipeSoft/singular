declare const transactionBrand: unique symbol;

/**
 * Handle OPACO de uma transação em andamento, repassado de um Bounded Context ao outro
 * (ex.: People Management → IamFacade) para que ambos participem da mesma unidade de trabalho (B6).
 * Quem o cria (infraestrutura) e quem o consome (adapters de persistência) sabem o que há dentro;
 * Facades e services apenas o repassam. Será materializado no Step 4.
 */
export interface TransactionContext {
  readonly [transactionBrand]: 'TransactionContext';
}

/** Abre uma transação nova e entrega o handle opaco (implementado por `runInTransaction` no Drizzle). */
export type TransactionRunner = <T>(work: (transaction: TransactionContext) => Promise<T>) => Promise<T>;
