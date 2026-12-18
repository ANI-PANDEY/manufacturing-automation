#!/usr/bin/env node
require('dotenv').config();

const { controlPrisma, disconnectAllClusters } = require('../config/clusterManager');
const { provisionTenantSchema } = require('../services/tenantProvisioner');
const { decryptSecret } = require('../utils/cryptoUtils');

const parseArgs = (argv) => {
  const opts = {
    schema: null,
    includeDedicated: false,
    concurrency: 4,
  };

  for (const arg of argv) {
    if (arg.startsWith('--schema=')) {
      opts.schema = arg.slice('--schema='.length).trim();
    } else if (arg === '--include-dedicated') {
      opts.includeDedicated = true;
    } else if (arg.startsWith('--concurrency=')) {
      const val = parseInt(arg.slice('--concurrency='.length), 10);
      if (Number.isInteger(val) && val > 0) opts.concurrency = Math.min(val, 10);
    }
  }
  return opts;
};

const runInBatches = async (items, concurrency, worker) => {
  const results = [];
  for (let i = 0; i < items.length; i += concurrency) {
    const chunk = items.slice(i, i + concurrency);
    const chunkResults = await Promise.allSettled(chunk.map(worker));
    results.push(...chunkResults);
  }
  return results;
};

const main = async () => {
  const opts = parseArgs(process.argv.slice(2));
  const startedAt = Date.now();

  try {
    const where = opts.schema ? { schema_name: opts.schema } : {};
    const tenants = await controlPrisma.tenant.findMany({
      where,
      select: {
        id: true,
        company_name: true,
        schema_name: true,
        cluster_mode: true,
        dedicated_db_url: true,
        status: true,
      },
      orderBy: { created_at: 'asc' },
    });

    const targets = tenants.filter((t) => {
      const mode = String(t.cluster_mode || 'SCHEMA_PER_TENANT').toUpperCase();
      if (mode === 'SHARED' || t.schema_name === 'public') return false;
      if (mode === 'DEDICATED_DB') return opts.includeDedicated && Boolean(t.dedicated_db_url);
      return true;
    });

    if (targets.length === 0) {
      console.log('[Migrate Tenants]: No isolated tenant schemas matched.');
      return;
    }

    console.log(
      `[Migrate Tenants]: Upgrading ${targets.length} tenant cluster(s) (concurrency=${opts.concurrency})...`
    );

    let appliedTotal = 0;
    let upToDateCount = 0;
    const failures = [];

    const settled = await runInBatches(targets, opts.concurrency, async (tenant) => {
      const mode = String(tenant.cluster_mode || 'SCHEMA_PER_TENANT').toUpperCase();
      const databaseUrl =
        mode === 'DEDICATED_DB' && tenant.dedicated_db_url
          ? decryptSecret(tenant.dedicated_db_url)
          : undefined;

      const res = await provisionTenantSchema(tenant.schema_name, { databaseUrl });
      return { tenant, res };
    });

    for (let i = 0; i < settled.length; i++) {
      const outcome = settled[i];
      const tenant = targets[i];
      if (outcome.status === 'fulfilled') {
        const { res } = outcome.value;
        if (res.appliedMigrations.length > 0) {
          appliedTotal += res.appliedMigrations.length;
          console.log(
            `  [APPLIED] ${tenant.company_name} (${res.schemaName}) -> +${res.appliedMigrations.join(', ')} (${res.durationMs}ms)`
          );
        } else {
          upToDateCount++;
          console.log(
            `  [UP-TO-DATE] ${tenant.company_name} (${res.schemaName}) (${res.durationMs}ms)`
          );
        }
      } else {
        failures.push({
          tenantId: tenant.id,
          companyName: tenant.company_name,
          schemaName: tenant.schema_name,
          error: outcome.reason?.message || String(outcome.reason),
        });
        console.error(
          `  [FAILED] ${tenant.company_name} (${tenant.schema_name}): ${outcome.reason?.message || outcome.reason}`
        );
      }
    }

    console.log(
      `[Migrate Tenants Summary]: total=${targets.length}, upToDate=${upToDateCount}, migrationsApplied=${appliedTotal}, failed=${failures.length}, elapsed=${Date.now() - startedAt}ms`
    );

    if (failures.length > 0) {
      process.exitCode = 1;
    }
  } finally {
    await disconnectAllClusters();
  }
};

main().catch((err) => {
  console.error('[Migrate Tenants Fatal]:', err);
  process.exit(1);
});
