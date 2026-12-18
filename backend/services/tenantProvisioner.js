const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const { PrismaClient: TenantPrismaClient } = require('../node_modules/@prisma/tenant-client');
const { validateSchemaName } = require('../utils/cryptoUtils');

const TENANT_MIGRATIONS_DIR = path.resolve(__dirname, '../prisma-tenant/migrations');

/**
 * Splits a multi-statement PostgreSQL script into individual executable statements,
 * respecting single quotes, double quotes, dollar-quoted blocks, and SQL comments.
 */
const splitSqlStatements = (rawSql) => {
  const sql = String(rawSql || '').replace(/^\uFEFF/, '');
  const statements = [];
  let current = '';
  let inSingleQuote = false;
  let inDoubleQuote = false;
  let inLineComment = false;
  let inBlockComment = false;
  let dollarTag = null;

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (inLineComment) {
      if (ch === '\n') {
        inLineComment = false;
        current += ch;
      }
      continue;
    }

    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }

    if (dollarTag) {
      if (sql.startsWith(dollarTag, i)) {
        current += dollarTag;
        i += dollarTag.length - 1;
        dollarTag = null;
      } else {
        current += ch;
      }
      continue;
    }

    if (inSingleQuote) {
      current += ch;
      if (ch === "'" && next === "'") {
        current += next;
        i++;
      } else if (ch === "'") {
        inSingleQuote = false;
      }
      continue;
    }

    if (inDoubleQuote) {
      current += ch;
      if (ch === '"' && next === '"') {
        current += next;
        i++;
      } else if (ch === '"') {
        inDoubleQuote = false;
      }
      continue;
    }

    if (ch === '-' && next === '-') {
      inLineComment = true;
      i++;
      continue;
    }

    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i++;
      continue;
    }

    if (ch === "'") {
      inSingleQuote = true;
      current += ch;
      continue;
    }

    if (ch === '"') {
      inDoubleQuote = true;
      current += ch;
      continue;
    }

    if (ch === '$') {
      const match = sql.slice(i).match(/^\$[A-Za-z0-9_]*\$/);
      if (match) {
        dollarTag = match[0];
        current += dollarTag;
        i += dollarTag.length - 1;
        continue;
      }
    }

    if (ch === ';') {
      const trimmed = current.trim();
      if (trimmed) {
        statements.push(trimmed);
      }
      current = '';
      continue;
    }

    current += ch;
  }

  const tail = current.trim();
  if (tail) {
    statements.push(tail);
  }

  return statements;
};

/**
 * Loads sorted migration files from backend/prisma-tenant/migrations/<name>/migration.sql
 */
const loadTenantMigrationFiles = (migrationsDir = TENANT_MIGRATIONS_DIR) => {
  if (!fs.existsSync(migrationsDir)) {
    throw new Error(`Tenant migrations directory not found: ${migrationsDir}`);
  }

  const entries = fs
    .readdirSync(migrationsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort((a, b) => a.localeCompare(b));

  const migrations = [];
  for (const dirName of entries) {
    const filePath = path.join(migrationsDir, dirName, 'migration.sql');
    if (!fs.existsSync(filePath)) continue;
    const rawContent = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    const checksum = crypto.createHash('sha256').update(rawContent, 'utf8').digest('hex');
    migrations.push({
      name: dirName,
      checksum,
      sql: rawContent,
    });
  }

  if (migrations.length === 0) {
    throw new Error(`No migration.sql files found inside ${migrationsDir}`);
  }

  return migrations;
};

/**
 * Builds a single-connection direct PostgreSQL URL for DDL provisioning.
 */
const buildDirectProvisioningUrl = (baseDatabaseUrl) => {
  const rawUrl = baseDatabaseUrl || process.env.DIRECT_URL || process.env.TENANT_DATABASE_URL || process.env.DATABASE_URL;
  if (!rawUrl) {
    throw new Error('TENANT_DATABASE_URL or DATABASE_URL must be configured for schema provisioning.');
  }
  const parsed = new URL(rawUrl);
  parsed.searchParams.set('schema', 'public');
  parsed.searchParams.set('connection_limit', '1');
  parsed.searchParams.set('pool_timeout', '30');
  return parsed.toString();
};

/**
 * Provisions a new tenant PostgreSQL schema or applies pending migrations in-process
 * without spawning a Prisma CLI child process.
 */
const provisionTenantSchema = async (schemaName, options = {}) => {
  const startedAt = Date.now();
  const safeSchema = validateSchemaName(schemaName);
  const migrations = loadTenantMigrationFiles(options.migrationsDir);

  const directUrl = buildDirectProvisioningUrl(options.databaseUrl);
  const client = new TenantPrismaClient({
    datasources: { db: { url: directUrl } },
    log: ['error'],
  });

  let existedBefore = false;
  let schemaCreatedInThisCall = false;

  try {
    const existsRows = await client.$queryRawUnsafe(
      'SELECT EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = $1) AS "exists"',
      safeSchema
    );
    existedBefore = Boolean(existsRows?.[0]?.exists);

    await client.$executeRawUnsafe(`CREATE SCHEMA IF NOT EXISTS "${safeSchema}"`);
    if (!existedBefore) {
      schemaCreatedInThisCall = true;
    }

    await client.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "${safeSchema}"."_tenant_migrations" (
        "id" SERIAL PRIMARY KEY,
        "migration_name" TEXT NOT NULL UNIQUE,
        "checksum" TEXT NOT NULL,
        "applied_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const appliedRows = await client.$queryRawUnsafe(
      `SELECT "migration_name", "checksum" FROM "${safeSchema}"."_tenant_migrations"`
    );
    const appliedMap = new Map(appliedRows.map((row) => [row.migration_name, row.checksum]));

    const appliedMigrations = [];
    const skippedMigrations = [];

    for (const migration of migrations) {
      const existingChecksum = appliedMap.get(migration.name);
      if (existingChecksum) {
        if (existingChecksum !== migration.checksum) {
          throw new Error(
            `Checksum mismatch on schema "${safeSchema}" for migration "${migration.name}". Expected ${existingChecksum}, found ${migration.checksum}.`
          );
        }
        skippedMigrations.push(migration.name);
        continue;
      }

      const statements = splitSqlStatements(migration.sql).filter((stmt) => {
        // Avoid touching "public" when provisioning an isolated tenant schema
        if (safeSchema !== 'public' && /^CREATE\s+SCHEMA\s+IF\s+NOT\s+EXISTS\s+"public"$/i.test(stmt)) {
          return false;
        }
        return true;
      });

      await client.$transaction(
        async (tx) => {
          await tx.$executeRawUnsafe(`SET LOCAL search_path TO "${safeSchema}"`);

          for (const stmt of statements) {
            await tx.$executeRawUnsafe(stmt);
          }

          await tx.$executeRawUnsafe(
            `INSERT INTO "${safeSchema}"."_tenant_migrations" ("migration_name", "checksum") VALUES ($1, $2)`,
            migration.name,
            migration.checksum
          );
        },
        { timeout: 60000 }
      );

      appliedMigrations.push(migration.name);
    }

    return {
      schemaName: safeSchema,
      createdSchema: schemaCreatedInThisCall,
      appliedMigrations,
      skippedMigrations,
      durationMs: Date.now() - startedAt,
    };
  } catch (err) {
    // Roll back a brand-new schema on failure so failed signups leave zero broken schemas behind
    if (!existedBefore && schemaCreatedInThisCall) {
      await client.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${safeSchema}" CASCADE`).catch(() => {});
    }
    throw err;
  } finally {
    await client.$disconnect().catch(() => {});
  }
};

/**
 * Drops a validated tenant schema cleanly (intended for cleanup or failed-signup rollback).
 */
const dropTenantSchema = async (schemaName, options = {}) => {
  const safeSchema = validateSchemaName(schemaName);
  const directUrl = buildDirectProvisioningUrl(options.databaseUrl);
  const client = new TenantPrismaClient({
    datasources: { db: { url: directUrl } },
    log: ['error'],
  });

  try {
    await client.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${safeSchema}" CASCADE`);
  } finally {
    await client.$disconnect().catch(() => {});
  }
};

module.exports = {
  TENANT_MIGRATIONS_DIR,
  splitSqlStatements,
  loadTenantMigrationFiles,
  provisionTenantSchema,
  applyPendingTenantMigrations: provisionTenantSchema,
  dropTenantSchema,
};
