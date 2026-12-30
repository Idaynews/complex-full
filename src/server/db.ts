import crypto from 'node:crypto';
import type { Knex } from 'knex';
import {
  closeDatabase,
  createKnexInstance,
  getDbClientType,
  getKnex,
  runKnexMigrationsWithLock,
  setKnexInstance,
  verifyDatabaseReady,
  withTransaction,
} from './knex.ts';
import { seedDatabaseIfEmpty } from './db/seed.ts';
import { ensurePlatformDefaults } from './db/platformDefaults.ts';
import { isProductionLikeRuntime } from './runtime.ts';

let initPromise: Promise<Knex> | null = null;

export function generateId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
}

/**
 * Initialise de façon centralisée le pool de base de données (PostgreSQL en production,
 * SQLite local uniquement en développement/test), vérifie la connectivité réelle,
 * exécute les migrations Knex (avec verrouillage PG en production) et seed si vide.
 * Lève une erreur fatale si la base est inaccessible ou mal configurée.
 */
export async function initDatabase(options?: {
  seed?: boolean;
  skipMigrations?: boolean;
}): Promise<Knex> {
  if (initPromise) {
    return initPromise;
  }

  initPromise = (async () => {
    const kx = getKnex();
    // Migrations use the isolated migration identity first. The runtime role
    // may still own legacy objects until the ownership migration has run, so
    // verify its least-privilege boundary only after migrations complete.
    if (!options?.skipMigrations) {
      await runKnexMigrationsWithLock(kx);
    }
    await verifyDatabaseReady(kx);
    if (options?.seed !== false && !isProductionLikeRuntime()) {
      await seedDatabaseIfEmpty(kx);
    }
    await ensurePlatformDefaults(kx);
    return kx;
  })();

  try {
    return await initPromise;
  } catch (err) {
    initPromise = null;
    throw err;
  }
}

/**
 * Initialise une instance isolée en mémoire ou sur fichier pour les tests automatisés.
 */
export async function initTestDatabase(filename = ':memory:'): Promise<Knex> {
  await closeDatabase();
  initPromise = null;
  const kx = createKnexInstance({ filename, forceSqlite: true });
  setKnexInstance(kx);
  await runKnexMigrationsWithLock(kx);
  await seedDatabaseIfEmpty(kx);
  return kx;
}

export async function resetDatabaseForTests(): Promise<void> {
  initPromise = null;
  await closeDatabase();
}

export {
  closeDatabase,
  getDbClientType,
  getKnex,
  setKnexInstance,
  verifyDatabaseReady,
  withTransaction,
};
