import fs from 'node:fs';
import path from 'node:path';
import type { Knex } from 'knex';
import { staticMigrationSource } from './migrationSource.ts';

// Defer accessing staticMigrationSource until Knex runs migrations so
// circular imports (knexfile -> migrationSource -> migrations -> knex -> knexfile)
// never hit an ESM Temporal Dead Zone at module evaluation time.
const lazyStaticMigrationSource: Knex.MigrationSource<string> = {
  getMigrations: (loadExtensions) =>
    staticMigrationSource.getMigrations(loadExtensions),
  getMigrationName: (migration) =>
    staticMigrationSource.getMigrationName(migration),
  getMigration: (migration) =>
    staticMigrationSource.getMigration(migration),
};

function ensureDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

export function isProductionRuntime(): boolean {
  return process.env.NODE_ENV === 'production';
}

export function resolvePostgresConnectionUrl(explicitUrl?: string): string {
  return (
    explicitUrl?.trim() ||
    process.env.DATABASE_URL?.trim() ||
    ''
  );
}

/**
 * Vérifie que la configuration de base de données en production impose PostgreSQL.
 * Refuse tout démarrage silencieux sur SQLite ou /tmp/restomax.db en production.
 */
export function assertProductionDatabaseConfig(explicitUrl?: string): string {
  const allowSqliteOverride = process.env.ALLOW_SQLITE_IN_PROD === 'true';
  const clientEnv = (process.env.DATABASE_CLIENT || '').trim().toLowerCase();
  const pgUrl = resolvePostgresConnectionUrl(explicitUrl);

  if (clientEnv && !['pg', 'postgres', 'postgresql'].includes(clientEnv)) {
    if (!allowSqliteOverride) {
      throw new Error(
        `Configuration base de données invalide en production : DATABASE_CLIENT="${clientEnv}" interdit. PostgreSQL (DATABASE_CLIENT=pg) est obligatoire en production.`,
      );
    }
  }

  if (!pgUrl) {
    if (!allowSqliteOverride) {
      throw new Error(
        'Configuration PostgreSQL manquante en production : définissez DATABASE_URL (fallback SQLite /tmp/restomax.db désactivé).',
      );
    }
  }

  return pgUrl;
}

function resolveDefaultDbPath(): string {
  if (isProductionRuntime() && process.env.ALLOW_SQLITE_IN_PROD !== 'true') {
    throw new Error(
      'SQLite interdit en production : configurez DATABASE_CLIENT=pg et DATABASE_URL.',
    );
  }
  const configured = process.env.DATABASE_PATH?.trim();
  const dbPath =
    configured || path.resolve(process.cwd(), 'data/restomax.db');
  if (dbPath !== ':memory:') {
    ensureDir(path.dirname(dbPath));
  }
  return dbPath;
}

export function buildSqliteKnexConfig(
  filename?: string,
  poolMax = 5,
): Knex.Config {
  const target = filename || resolveDefaultDbPath();
  if (target !== ':memory:') {
    ensureDir(path.dirname(target));
  }
  return {
    client: 'better-sqlite3',
    connection: { filename: target },
    useNullAsDefault: true,
    pool: {
      min: 1,
      max: 1,
      afterCreate: (
        conn: { pragma?: (sql: string) => void },
        done: (err: Error | null, conn: unknown) => void,
      ) => {
        try {
          if (typeof conn.pragma === 'function') {
            conn.pragma('foreign_keys = ON');
            conn.pragma('busy_timeout = 10000');
            if (target !== ':memory:') {
              conn.pragma('journal_mode = WAL');
            }
          }
          done(null, conn);
        } catch (err) {
          done(err as Error, conn);
        }
      },
    },
    migrations: {
      migrationSource: lazyStaticMigrationSource,
    },
  };
}

function isLocalOrInternalPgHost(rawUrl: string): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.endsWith('.internal')
    );
  } catch {
    return false;
  }
}

/**
 * Retire les paramètres SSL de l'URL afin d'empêcher pg-connection-string
 * d'écraser l'objet `ssl` centralisé dans resolvePostgresSslConfig.
 */
export function normalizePostgresConnectionUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  for (const key of [
    'sslmode',
    'ssl',
    'sslrootcert',
    'sslcert',
    'sslkey',
    'sslpassword',
    'sslcrl',
  ]) {
    parsed.searchParams.delete(key);
  }
  return parsed.toString();
}

export function resolvePostgresSslConfig(
  useSsl: boolean,
  connectionUrl?: string,
): false | {
  rejectUnauthorized: boolean;
  ca?: string;
} {
  if (!useSsl) return false;
  const rawCa = (process.env.PG_SSL_CA || process.env.DATABASE_SSL_CA || '').trim();
  const ca = rawCa ? rawCa.replace(/\\n/g, '\n') : undefined;
  const rejectUnauthorized =
    process.env.DATABASE_SSL_REJECT_UNAUTHORIZED !== 'false';
  const targetUrl = (connectionUrl || process.env.DATABASE_URL || '').trim();
  if (
    isProductionRuntime() &&
    !rejectUnauthorized &&
    targetUrl &&
    !isLocalOrInternalPgHost(targetUrl)
  ) {
    throw new Error(
      'Configuration TLS refusée en production : DATABASE_SSL_REJECT_UNAUTHORIZED=false est interdit pour un hôte PostgreSQL distant.',
    );
  }
  return ca ? { rejectUnauthorized, ca } : { rejectUnauthorized };
}

export function shouldEnablePostgresSsl(connectionUrl?: string): boolean {
  const rawSetting = process.env.DATABASE_SSL?.trim().toLowerCase();
  const rawUrl = (connectionUrl || process.env.DATABASE_URL || '').trim();
  const isRemoteProd =
    isProductionRuntime() && Boolean(rawUrl) && !isLocalOrInternalPgHost(rawUrl);

  if (rawSetting === 'true') return true;
  if (rawSetting === 'false') {
    if (isRemoteProd) {
      throw new Error(
        'Configuration TLS refusée en production : DATABASE_SSL=false est interdit pour un hôte PostgreSQL distant.',
      );
    }
    return false;
  }

  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    const explicitSslMode = parsed.searchParams.get('sslmode')?.toLowerCase();
    const explicitSsl = parsed.searchParams.get('ssl')?.toLowerCase();
    if (explicitSslMode === 'disable' || explicitSsl === 'false') {
      if (isRemoteProd) {
        throw new Error(
          'Configuration TLS refusée en production : sslmode=disable / ssl=false est interdit pour un hôte PostgreSQL distant.',
        );
      }
      return false;
    }
    if (explicitSslMode && explicitSslMode !== 'disable') return true;
    if (explicitSsl === 'true') return true;
    return !isLocalOrInternalPgHost(rawUrl);
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('Configuration TLS refusée')) {
      throw err;
    }
    throw new Error('DATABASE_URL invalide : impossible de déterminer la configuration TLS.');
  }
}

const PG_ROLE_IDENTIFIER_RE = /^[a-z_][a-z0-9_]{0,62}$/;

function assertValidPostgresRole(role: string): string {
  const normalized = role.trim();
  if (!PG_ROLE_IDENTIFIER_RE.test(normalized)) {
    throw new Error(`Rôle PostgreSQL invalide : « ${role} ».`);
  }
  return normalized;
}

export function buildPostgresKnexConfig(
  connectionUrl?: string,
  options?: { postgresRole?: string },
): Knex.Config {
  const rawUrl = resolvePostgresConnectionUrl(connectionUrl);
  const useSsl = shouldEnablePostgresSsl(rawUrl);
  const roleStatement = options?.postgresRole
    ? ` SET ROLE "${assertValidPostgresRole(options.postgresRole)}";`
    : '';

  const defaultMin = 2;
  const defaultMax = 15;
  const parsedMin = Number(process.env.DB_POOL_MIN ?? defaultMin);
  const parsedMax = Number(process.env.DB_POOL_MAX ?? defaultMax);
  const poolMin = Number.isFinite(parsedMin) && parsedMin >= 0 ? parsedMin : defaultMin;
  const poolMax = Number.isFinite(parsedMax) && parsedMax >= 1 ? parsedMax : defaultMax;

  return {
    client: 'pg',
    connection: rawUrl
      ? {
          connectionString: normalizePostgresConnectionUrl(rawUrl),
          ssl: resolvePostgresSslConfig(useSsl, rawUrl),
          connectionTimeoutMillis: 15_000,
          statement_timeout: 15_000,
          query_timeout: 15_000,
        }
      : undefined,
    pool: {
      min: poolMin,
      max: Math.max(poolMax, poolMin),
      acquireTimeoutMillis: 30_000,
      createTimeoutMillis: 15_000,
      idleTimeoutMillis: 30_000,
      reapIntervalMillis: 1_000,
      propagateCreateError: false,
      afterCreate: (
        conn: {
          query: (
            sql: string,
            cb: (err: Error | null) => void,
          ) => void;
        },
        done: (err: Error | null, conn: unknown) => void,
      ) => {
        conn.query(
          `SET statement_timeout = 15000; SET lock_timeout = 5000; SET idle_in_transaction_session_timeout = 30000; SET TIME ZONE 'UTC';${roleStatement}`,
          (err) => done(err, conn),
        );
      },
    },
    migrations: {
      migrationSource: lazyStaticMigrationSource,
    },
  };
}

export function resolveActiveKnexConfig(options?: {
  filename?: string;
  forceSqlite?: boolean;
}): Knex.Config {
  if (options?.forceSqlite || options?.filename) {
    return buildSqliteKnexConfig(
      options?.filename,
      options?.filename === ':memory:' ? 1 : 5,
    );
  }

  const clientEnv = (process.env.DATABASE_CLIENT || '').trim().toLowerCase();
  const pgUrl = resolvePostgresConnectionUrl();
  const isProd = isProductionRuntime();

  if (isProd && process.env.ALLOW_SQLITE_IN_PROD !== 'true') {
    const validatedUrl = assertProductionDatabaseConfig();
    return buildPostgresKnexConfig(validatedUrl);
  }

  if (['pg', 'postgres', 'postgresql'].includes(clientEnv) || (!clientEnv && pgUrl)) {
    if (!pgUrl) {
      throw new Error(
        'DATABASE_CLIENT=pg configuré sans DATABASE_URL.',
      );
    }
    return buildPostgresKnexConfig(pgUrl);
  }

  return buildSqliteKnexConfig(undefined, 5);
}

const knexConfig: Record<string, Knex.Config> = {
  development: {
    client: 'better-sqlite3',
    connection: {
      filename:
        process.env.DATABASE_PATH?.trim() ||
        path.resolve(process.cwd(), 'data/restomax.db'),
    },
    useNullAsDefault: true,
    pool: { min: 1, max: 5 },
    migrations: {
      migrationSource: lazyStaticMigrationSource,
    },
  },
  test: {
    client: 'better-sqlite3',
    connection: { filename: ':memory:' },
    useNullAsDefault: true,
    pool: { min: 1, max: 1 },
    migrations: {
      migrationSource: lazyStaticMigrationSource,
    },
  },
  production: buildPostgresKnexConfig(),
};

export default knexConfig;
