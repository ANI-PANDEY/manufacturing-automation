#!/usr/bin/env node
require('dotenv').config();

const crypto = require('crypto');
const { PrismaClient: PublicPrismaClient } = require('../node_modules/@prisma/client');
const { controlPrisma, getTenantPrisma, disconnectAllClusters } = require('../config/clusterManager');
const { provisionTenantSchema } = require('../services/tenantProvisioner');
const { validateSchemaName } = require('../utils/cryptoUtils');
const { generatePartyLedger } = require('../utils/ledgerEngine');
const { runWithTenant } = require('../utils/tenantContext');
const { toNumber } = require('../utils/prismaHelpers');
const { round2 } = require('../utils/mathUtils');

const getPublicDbUrl = () => {
  const raw = process.env.DATABASE_URL || process.env.TENANT_DATABASE_URL;
  if (!raw) throw new Error('DATABASE_URL must be configured to run public->cluster ETL.');
  const u = new URL(raw);
  u.searchParams.set('schema', 'public');
  return u.toString();
};

const buildUniqueTenantSchema = (tenant, takenSchemas) => {
  const emailLocal = String(tenant.email || '').split('@')[0];
  const rawBase =
    emailLocal === 'admin'
      ? 'sahajo_enterprise'
      : `${tenant.company_name || 'org'}_${emailLocal || 'tenant'}`;

  const cleanSlug = rawBase
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 20);

  let candidate = `t_${cleanSlug || 'org'}`.padEnd(6, '0').slice(0, 32);
  if (!takenSchemas.has(candidate)) {
    takenSchemas.add(candidate);
    return validateSchemaName(candidate);
  }

  for (let i = 0; i < 10; i++) {
    const suffixed = `t_${(cleanSlug || 'org').slice(0, 22)}_${crypto.randomBytes(3).toString('hex')}`;
    if (!takenSchemas.has(suffixed)) {
      takenSchemas.add(suffixed);
      return validateSchemaName(suffixed);
    }
  }
  throw new Error(`Could not allocate unique schema name for ${tenant.email}`);
};

const runEtl = async ({ dryRun = false } = {}) => {
  const publicPrisma = new PublicPrismaClient({
    datasources: { db: { url: getPublicDbUrl() } },
    log: ['error'],
  });

  const stats = {
    plans: { source: 0, migrated: 0, reused: 0 },
    tenants: { source: 0, created: 0, reused: 0 },
    users: { source: 0, created: 0, reused: 0 },
    subscriptions: { source: 0, created: 0, skipped: 0 },
    subscriptionInvoices: { source: 0, created: 0, skipped: 0 },
    adminAuditLogs: { source: 0, created: 0, skipped: 0 },
    perTenant: [],
    reconciliationMismatches: [],
  };

  try {
    console.log(`[ETL]: Starting idempotent public -> control_plane + tenant schemas ETL (dryRun=${dryRun})...`);

    const [pubPlans, pubTenants, pubUsers, pubSubs, pubInvoices, pubAdminLogs] = await Promise.all([
      publicPrisma.plan.findMany({ orderBy: { createdAt: 'asc' } }),
      publicPrisma.tenant.findMany({ orderBy: { created_at: 'asc' } }),
      publicPrisma.user.findMany({ orderBy: { createdAt: 'asc' } }),
      publicPrisma.subscription.findMany({ orderBy: { createdAt: 'asc' } }),
      publicPrisma.subscriptionInvoice.findMany({ orderBy: { issued_at: 'asc' } }),
      publicPrisma.adminAuditLog.findMany({ orderBy: { timestamp: 'asc' } }),
    ]);

    stats.plans.source = pubPlans.length;
    stats.tenants.source = pubTenants.length;
    stats.users.source = pubUsers.length;
    stats.subscriptions.source = pubSubs.length;
    stats.subscriptionInvoices.source = pubInvoices.length;
    stats.adminAuditLogs.source = pubAdminLogs.length;

    if (dryRun) {
      console.log('[ETL Dry Run]: Source counts ->', {
        plans: pubPlans.length,
        tenants: pubTenants.length,
        users: pubUsers.length,
        subscriptions: pubSubs.length,
        subscriptionInvoices: pubInvoices.length,
        adminAuditLogs: pubAdminLogs.length,
      });
      return stats;
    }

    // 1. Sync Plans (public.plans -> control_plane.plans)
    const planIdMap = new Map();
    for (const p of pubPlans) {
      const existing =
        (await controlPrisma.plan.findUnique({ where: { id: p.id } })) ||
        (await controlPrisma.plan.findUnique({ where: { name: p.name } }));

      if (existing) {
        planIdMap.set(p.id, existing.id);
        stats.plans.reused++;
      } else {
        const created = await controlPrisma.plan.create({
          data: {
            id: p.id,
            legacy_mongo_id: p.legacy_mongo_id,
            name: p.name,
            price: p.price,
            billing_cycle: p.billing_cycle,
            max_users: p.max_users,
            features: p.features || [],
            is_active: p.is_active,
            createdAt: p.createdAt,
          },
        });
        planIdMap.set(p.id, created.id);
        stats.plans.migrated++;
      }
    }

    // 2. Sync Tenants & Provision Schemas (public.tenants -> control_plane.tenants)
    const existingCpTenants = await controlPrisma.tenant.findMany({
      select: { id: true, email: true, schema_name: true },
    });
    const takenSchemas = new Set(existingCpTenants.map((t) => t.schema_name));
    const tenantIdMap = new Map();

    for (const t of pubTenants) {
      const cleanEmail = String(t.email || '').toLowerCase().trim();
      const existing =
        (await controlPrisma.tenant.findUnique({ where: { id: t.id } })) ||
        (cleanEmail
          ? await controlPrisma.tenant.findFirst({ where: { email: { equals: cleanEmail, mode: 'insensitive' } } })
          : null);

      let cpTenant = existing;
      if (cpTenant) {
        tenantIdMap.set(t.id, cpTenant.id);
        stats.tenants.reused++;
      } else {
        const schemaName = buildUniqueTenantSchema(t, takenSchemas);
        cpTenant = await controlPrisma.tenant.create({
          data: {
            id: t.id,
            legacy_mongo_id: t.legacy_mongo_id,
            company_name: t.company_name,
            owner_name: t.owner_name,
            email: cleanEmail || t.email,
            phone: t.phone || 'N/A',
            gst_number: t.gst_number || '',
            legal_name: t.legal_name || '',
            pan: t.pan || '',
            address: t.address || '',
            state_code: t.state_code || '27',
            city_state: t.city_state || '',
            status: t.status,
            schema_name: schemaName,
            cluster_mode: 'SCHEMA_PER_TENANT',
            created_at: t.created_at,
          },
        });
        tenantIdMap.set(t.id, cpTenant.id);
        stats.tenants.created++;
      }

      if (cpTenant.schema_name && cpTenant.schema_name !== 'public') {
        await provisionTenantSchema(cpTenant.schema_name);
      }
    }

    // 3. Sync Users (public.users -> control_plane.users)
    const userIdMap = new Map();
    for (const u of pubUsers) {
      const cleanEmail = String(u.email || '').toLowerCase().trim();
      const mappedTenantId = u.tenant_id ? tenantIdMap.get(u.tenant_id) || null : null;

      const existing =
        (await controlPrisma.user.findUnique({ where: { id: u.id } })) ||
        (await controlPrisma.user.findUnique({ where: { email: cleanEmail } }));

      if (existing) {
        userIdMap.set(u.id, existing.id);
        stats.users.reused++;
      } else {
        const created = await controlPrisma.user.create({
          data: {
            id: u.id,
            legacy_mongo_id: u.legacy_mongo_id,
            name: u.name,
            email: cleanEmail,
            passwordHash: u.passwordHash,
            salt: u.salt,
            role: u.role,
            tenant_id: mappedTenantId,
            companyName: u.companyName,
            securityCodeHash: u.securityCodeHash,
            createdAt: u.createdAt,
          },
        });
        userIdMap.set(u.id, created.id);
        stats.users.created++;
      }
    }

    // 4. Sync Subscriptions, Invoices & AdminAuditLogs into control_plane
    const subIdMap = new Map();
    for (const s of pubSubs) {
      const targetTenantId = tenantIdMap.get(s.tenant_id);
      const targetPlanId = planIdMap.get(s.plan_id);
      if (!targetTenantId || !targetPlanId) {
        stats.subscriptions.skipped++;
        continue;
      }

      const existingById = await controlPrisma.subscription.findUnique({ where: { id: s.id } });
      const existingByBootstrapRef =
        s.transaction_ref === 'INIT-SAHAJO-2026'
          ? await controlPrisma.subscription.findFirst({
              where: { tenant_id: targetTenantId, transaction_ref: 'INIT-SAHAJO-2026' },
            })
          : null;

      const existing = existingById || existingByBootstrapRef;
      if (existing) {
        subIdMap.set(s.id, existing.id);
        stats.subscriptions.skipped++;
      } else {
        const created = await controlPrisma.subscription.create({
          data: {
            id: s.id,
            legacy_mongo_id: s.legacy_mongo_id,
            tenant_id: targetTenantId,
            plan_id: targetPlanId,
            amount_paid: s.amount_paid,
            start_date: s.start_date,
            renewal_date: s.renewal_date,
            grace_period_days: s.grace_period_days,
            addon_extra_seats: s.addon_extra_seats,
            billing_cycle: s.billing_cycle,
            payment_status: s.payment_status,
            payment_mode: s.payment_mode,
            transaction_ref: s.transaction_ref || '',
            notes: s.notes || '',
            createdAt: s.createdAt,
          },
        });
        subIdMap.set(s.id, created.id);
        stats.subscriptions.created++;
      }
    }

    for (const inv of pubInvoices) {
      const targetTenantId = tenantIdMap.get(inv.tenant_id);
      if (!targetTenantId) {
        stats.subscriptionInvoices.skipped++;
        continue;
      }
      const existing =
        (await controlPrisma.subscriptionInvoice.findUnique({ where: { id: inv.id } })) ||
        (await controlPrisma.subscriptionInvoice.findUnique({ where: { invoice_number: inv.invoice_number } }));

      if (existing) {
        stats.subscriptionInvoices.skipped++;
      } else {
        await controlPrisma.subscriptionInvoice.create({
          data: {
            id: inv.id,
            legacy_mongo_id: inv.legacy_mongo_id,
            invoice_number: inv.invoice_number,
            tenant_id: targetTenantId,
            subscription_id: inv.subscription_id ? subIdMap.get(inv.subscription_id) || null : null,
            plan_name: inv.plan_name,
            billing_cycle: inv.billing_cycle,
            subtotal: inv.subtotal,
            cgst_amount: inv.cgst_amount,
            sgst_amount: inv.sgst_amount,
            igst_amount: inv.igst_amount,
            total_amount: inv.total_amount,
            gstin_customer: inv.gstin_customer || '',
            state_code: inv.state_code || '27',
            sac_code: inv.sac_code || '998314',
            payment_status: inv.payment_status,
            payment_mode: inv.payment_mode || 'UPI',
            payment_ref: inv.payment_ref || '',
            issued_at: inv.issued_at,
            createdAt: inv.createdAt,
          },
        });
        stats.subscriptionInvoices.created++;
      }
    }

    for (const log of pubAdminLogs) {
      const existing = await controlPrisma.adminAuditLog.findUnique({ where: { id: log.id } });
      if (existing) {
        stats.adminAuditLogs.skipped++;
      } else {
        await controlPrisma.adminAuditLog.create({
          data: {
            id: log.id,
            legacy_mongo_id: log.legacy_mongo_id,
            admin_id: log.admin_id ? userIdMap.get(log.admin_id) || null : null,
            admin_email: log.admin_email || '',
            tenant_id: log.tenant_id ? tenantIdMap.get(log.tenant_id) || null : null,
            action: log.action,
            details: log.details ?? {},
            timestamp: log.timestamp,
          },
        });
        stats.adminAuditLogs.created++;
      }
    }

    // 5. Migrate Tenant Data-Plane per Tenant
    for (const pubTenant of pubTenants) {
      const targetTenantId = tenantIdMap.get(pubTenant.id);
      const cpTenant = await controlPrisma.tenant.findUnique({ where: { id: targetTenantId } });
      const targetPrisma = await getTenantPrisma(targetTenantId);

      const tenantPublicUserIds = pubUsers
        .filter((u) => u.tenant_id === pubTenant.id)
        .map((u) => u.id);

      const scopeFilter =
        tenantPublicUserIds.length > 0
          ? {
              OR: [
                { tenant_id: pubTenant.id },
                { tenant_id: null, userId: { in: tenantPublicUserIds } },
              ],
            }
          : { tenant_id: pubTenant.id };

      const [
        srcParties,
        srcProducts,
        srcRawMaterials,
        srcOrgMembers,
        srcApprovals,
        srcAuditLogs,
        srcNotifications,
        srcOrders,
        srcPayments,
        srcTransactions,
        srcBills,
      ] = await Promise.all([
        publicPrisma.party.findMany({ where: scopeFilter, orderBy: { createdAt: 'asc' } }),
        publicPrisma.product.findMany({ where: scopeFilter, orderBy: { createdAt: 'asc' } }),
        publicPrisma.rawMaterial.findMany({ where: scopeFilter, orderBy: { createdAt: 'asc' } }),
        publicPrisma.orgMember.findMany({ where: { tenant_id: pubTenant.id }, orderBy: { created_at: 'asc' } }),
        publicPrisma.approvalRequest.findMany({ where: { tenant_id: pubTenant.id }, orderBy: { created_at: 'asc' } }),
        publicPrisma.auditLog.findMany({ where: { tenant_id: pubTenant.id }, orderBy: { created_at: 'asc' } }),
        publicPrisma.notification.findMany({ where: { tenant_id: pubTenant.id }, orderBy: { created_at: 'asc' } }),
        publicPrisma.order.findMany({ where: scopeFilter, include: { items: true }, orderBy: { createdAt: 'asc' } }),
        publicPrisma.paymentTransaction.findMany({
          where: scopeFilter,
          include: { allocations: true },
          orderBy: { createdAt: 'asc' },
        }),
        publicPrisma.transaction.findMany({ where: scopeFilter, orderBy: { createdAt: 'asc' } }),
        publicPrisma.historicalBill.findMany({
          where: scopeFilter,
          include: { items: true },
          orderBy: { createdAt: 'asc' },
        }),
      ]);

      const remapUser = (oldUserId) => (oldUserId ? userIdMap.get(oldUserId) || oldUserId : null);

      const partyIdMap = new Map();
      let partiesMigrated = 0;
      for (const p of srcParties) {
        const existing =
          (await targetPrisma.party.findUnique({ where: { id: p.id } })) ||
          (await targetPrisma.party.findFirst({
            where: { name: { equals: p.name, mode: 'insensitive' }, type: p.type },
          }));

        if (existing) {
          partyIdMap.set(p.id, existing.id);
        } else {
          const created = await targetPrisma.party.create({
            data: {
              id: p.id,
              legacy_mongo_id: p.legacy_mongo_id,
              userId: remapUser(p.userId),
              tenant_id: targetTenantId,
              name: p.name,
              type: p.type,
              phone: p.phone,
              email: p.email,
              address: p.address,
              gstin: p.gstin,
              creditLimit: p.creditLimit,
              currentBalance: p.currentBalance,
              openingBalance: p.openingBalance,
              openingBalanceType: p.openingBalanceType,
              openingBalanceDate: p.openingBalanceDate,
              status: p.status,
              createdAt: p.createdAt,
            },
          });
          partyIdMap.set(p.id, created.id);
          partiesMigrated++;
        }
      }

      const productIdMap = new Map();
      let productsMigrated = 0;
      for (const pr of srcProducts) {
        const existing =
          (await targetPrisma.product.findUnique({ where: { id: pr.id } })) ||
          (await targetPrisma.product.findFirst({
            where: { sku: { equals: pr.sku, mode: 'insensitive' } },
          }));

        if (existing) {
          productIdMap.set(pr.id, existing.id);
        } else {
          const created = await targetPrisma.product.create({
            data: {
              id: pr.id,
              legacy_mongo_id: pr.legacy_mongo_id,
              userId: remapUser(pr.userId),
              tenant_id: targetTenantId,
              productName: pr.productName,
              sku: pr.sku,
              category: pr.category,
              unit: pr.unit,
              stockQuantity: pr.stockQuantity,
              unitPrice: pr.unitPrice,
              minStockLevel: pr.minStockLevel,
              createdAt: pr.createdAt,
            },
          });
          productIdMap.set(pr.id, created.id);
          productsMigrated++;
        }
      }

      let rawMaterialsMigrated = 0;
      for (const rm of srcRawMaterials) {
        const mappedVendorId = partyIdMap.get(rm.vendorId);
        if (!mappedVendorId) continue;

        const existing =
          (await targetPrisma.rawMaterial.findUnique({ where: { id: rm.id } })) ||
          (await targetPrisma.rawMaterial.findFirst({
            where: {
              vendorId: mappedVendorId,
              materialName: { equals: rm.materialName, mode: 'insensitive' },
              batchNumber: { equals: rm.batchNumber, mode: 'insensitive' },
            },
          }));

        if (!existing) {
          await targetPrisma.rawMaterial.create({
            data: {
              id: rm.id,
              legacy_mongo_id: rm.legacy_mongo_id,
              userId: remapUser(rm.userId),
              tenant_id: targetTenantId,
              materialName: rm.materialName,
              category: rm.category,
              vendorId: mappedVendorId,
              batchNumber: rm.batchNumber,
              unit: rm.unit,
              quantityInStock: rm.quantityInStock,
              unitPrice: rm.unitPrice,
              receivedDate: rm.receivedDate,
              expiryDate: rm.expiryDate,
              notes: rm.notes,
              createdAt: rm.createdAt,
            },
          });
          rawMaterialsMigrated++;
        }
      }

      const memberIdMap = new Map();
      let orgMembersMigrated = 0;
      for (const m of srcOrgMembers) {
        const existing =
          (await targetPrisma.orgMember.findUnique({ where: { id: m.id } })) ||
          (m.email
            ? await targetPrisma.orgMember.findFirst({
                where: { email: { equals: m.email, mode: 'insensitive' } },
              })
            : null);

        if (existing) {
          memberIdMap.set(m.id, existing.id);
        } else {
          const created = await targetPrisma.orgMember.create({
            data: {
              id: m.id,
              legacy_mongo_id: m.legacy_mongo_id,
              tenant_id: targetTenantId,
              user_id: remapUser(m.user_id),
              full_name: m.full_name,
              email: m.email || '',
              phone: m.phone || '',
              role: m.role,
              custom_permissions: m.custom_permissions ?? {},
              quick_pin_hash: m.quick_pin_hash || '',
              is_active: m.is_active,
              last_login_at: m.last_login_at,
              created_at: m.created_at,
            },
          });
          memberIdMap.set(m.id, created.id);
          orgMembersMigrated++;
        }
      }

      for (const a of srcApprovals) {
        const existing = await targetPrisma.approvalRequest.findUnique({ where: { id: a.id } });
        if (!existing) {
          await targetPrisma.approvalRequest.create({
            data: {
              id: a.id,
              legacy_mongo_id: a.legacy_mongo_id,
              tenant_id: targetTenantId,
              requested_by: a.requested_by ? memberIdMap.get(a.requested_by) || null : null,
              requested_by_name: a.requested_by_name,
              action_type: a.action_type,
              entity_type: a.entity_type,
              entity_id: a.entity_id || '',
              payload: a.payload ?? {},
              status: a.status,
              reviewed_by: a.reviewed_by ? memberIdMap.get(a.reviewed_by) || null : null,
              reviewed_by_name: a.reviewed_by_name || '',
              reviewed_at: a.reviewed_at,
              created_at: a.created_at,
            },
          });
        }
      }

      for (const al of srcAuditLogs) {
        const existing = await targetPrisma.auditLog.findUnique({ where: { id: al.id } });
        if (!existing) {
          await targetPrisma.auditLog.create({
            data: {
              id: al.id,
              legacy_mongo_id: al.legacy_mongo_id,
              tenant_id: targetTenantId,
              actor_member_id: al.actor_member_id ? memberIdMap.get(al.actor_member_id) || null : null,
              actor_name: al.actor_name,
              actor_role: al.actor_role,
              action_type: al.action_type,
              entity_type: al.entity_type,
              entity_id: al.entity_id || '',
              summary: al.summary,
              old_data: al.old_data ?? undefined,
              new_data: al.new_data ?? undefined,
              ip_address: al.ip_address || '',
              created_at: al.created_at,
            },
          });
        }
      }

      for (const n of srcNotifications) {
        const existing = await targetPrisma.notification.findUnique({ where: { id: n.id } });
        if (!existing) {
          await targetPrisma.notification.create({
            data: {
              id: n.id,
              legacy_mongo_id: n.legacy_mongo_id,
              tenant_id: targetTenantId,
              recipient_member_id: n.recipient_member_id ? memberIdMap.get(n.recipient_member_id) || null : null,
              category: n.category,
              priority: n.priority,
              title: n.title,
              message: n.message,
              action_url: n.action_url || '/dashboard',
              is_read: n.is_read,
              created_at: n.created_at,
            },
          });
        }
      }

      const orderIdMap = new Map();
      let ordersMigrated = 0;
      for (const o of srcOrders) {
        const mappedPartyId = partyIdMap.get(o.partyId);
        if (!mappedPartyId) continue;

        const existing =
          (await targetPrisma.order.findUnique({ where: { id: o.id } })) ||
          (await targetPrisma.order.findFirst({ where: { orderNumber: o.orderNumber } }));

        if (existing) {
          orderIdMap.set(o.id, existing.id);
        } else {
          const created = await targetPrisma.order.create({
            data: {
              id: o.id,
              legacy_mongo_id: o.legacy_mongo_id,
              userId: remapUser(o.userId),
              tenant_id: targetTenantId,
              orderNumber: o.orderNumber,
              partyId: mappedPartyId,
              orderDate: o.orderDate,
              subtotalAmount: o.subtotalAmount,
              taxRate: o.taxRate,
              taxAmount: o.taxAmount,
              totalAmount: o.totalAmount,
              paidAmount: o.paidAmount,
              balanceDue: o.balanceDue,
              paymentStatus: o.paymentStatus,
              dispatchNotes: o.dispatchNotes,
              createdAt: o.createdAt,
              items: {
                create: (o.items || []).map((it) => ({
                  id: it.id,
                  legacy_mongo_id: it.legacy_mongo_id,
                  productId: it.productId ? productIdMap.get(it.productId) || null : null,
                  productName: it.productName,
                  bags: it.bags,
                  qtyPerBag: it.qtyPerBag,
                  quantity: it.quantity,
                  unitPrice: it.unitPrice,
                  unit: it.unit,
                  subtotal: it.subtotal,
                })),
              },
            },
          });
          orderIdMap.set(o.id, created.id);
          ordersMigrated++;
        }
      }

      let paymentsMigrated = 0;
      for (const pay of srcPayments) {
        const mappedPartyId = partyIdMap.get(pay.partyId);
        if (!mappedPartyId) continue;

        const existing =
          (await targetPrisma.paymentTransaction.findUnique({ where: { id: pay.id } })) ||
          (await targetPrisma.paymentTransaction.findFirst({ where: { receiptNumber: pay.receiptNumber } }));

        if (!existing) {
          const validAllocs = (pay.allocations || []).filter((a) => orderIdMap.has(a.orderId));
          await targetPrisma.paymentTransaction.create({
            data: {
              id: pay.id,
              legacy_mongo_id: pay.legacy_mongo_id,
              userId: remapUser(pay.userId),
              tenant_id: targetTenantId,
              receiptNumber: pay.receiptNumber,
              partyId: mappedPartyId,
              paymentDate: pay.paymentDate,
              entryDate: pay.entryDate,
              amountPaid: pay.amountPaid,
              paymentMode: pay.paymentMode,
              referenceNo: pay.referenceNo || '',
              allocationType: pay.allocationType,
              notes: pay.notes,
              createdAt: pay.createdAt,
              allocations: {
                create: validAllocs.map((a) => ({
                  id: a.id,
                  legacy_mongo_id: a.legacy_mongo_id,
                  orderId: orderIdMap.get(a.orderId),
                  orderNumber: a.orderNumber,
                  amountAllocated: a.amountAllocated,
                })),
              },
            },
          });
          paymentsMigrated++;
        }
      }

      let transactionsMigrated = 0;
      for (const txRow of srcTransactions) {
        const mappedPartyId = partyIdMap.get(txRow.partyId);
        if (!mappedPartyId) continue;

        const existing =
          (await targetPrisma.transaction.findUnique({ where: { id: txRow.id } })) ||
          (txRow.referenceId
            ? await targetPrisma.transaction.findFirst({
                where: {
                  partyId: mappedPartyId,
                  type: txRow.type,
                  referenceId: txRow.referenceId,
                },
              })
            : null);

        if (!existing) {
          await targetPrisma.transaction.create({
            data: {
              id: txRow.id,
              legacy_mongo_id: txRow.legacy_mongo_id,
              userId: remapUser(txRow.userId),
              tenant_id: targetTenantId,
              partyId: mappedPartyId,
              date: txRow.date,
              type: txRow.type,
              debit: txRow.debit,
              credit: txRow.credit,
              paymentMode: txRow.paymentMode,
              referenceId: txRow.referenceId || '',
              notes: txRow.notes || '',
              createdAt: txRow.createdAt,
            },
          });
          transactionsMigrated++;
        }
      }

      let billsMigrated = 0;
      for (const hb of srcBills) {
        const mappedPartyId = partyIdMap.get(hb.partyId);
        if (!mappedPartyId) continue;

        const existing =
          (await targetPrisma.historicalBill.findUnique({ where: { id: hb.id } })) ||
          (await targetPrisma.historicalBill.findFirst({ where: { billNumber: hb.billNumber } }));

        if (!existing) {
          await targetPrisma.historicalBill.create({
            data: {
              id: hb.id,
              legacy_mongo_id: hb.legacy_mongo_id,
              userId: remapUser(hb.userId),
              tenant_id: targetTenantId,
              billNumber: hb.billNumber,
              partyId: mappedPartyId,
              date: hb.date,
              subTotal: hb.subTotal,
              paymentReceived: hb.paymentReceived,
              balanceDue: hb.balanceDue,
              paymentStatus: hb.paymentStatus,
              notes: hb.notes || '',
              createdAt: hb.createdAt,
              items: {
                create: (hb.items || []).map((it) => ({
                  id: it.id,
                  legacy_mongo_id: it.legacy_mongo_id,
                  description: it.description,
                  bags: it.bags,
                  qtyPerBag: it.qtyPerBag,
                  totalWeight: it.totalWeight,
                  rate: it.rate,
                  amount: it.amount,
                })),
              },
            },
          });
          billsMigrated++;
        }
      }

      // Verify ledger closingBalance vs Party.currentBalance inside the target schema
      await runWithTenant(targetTenantId, targetPrisma, async () => {
        const targetParties = await targetPrisma.party.findMany({ where: { tenant_id: targetTenantId } });
        for (const tp of targetParties) {
          const ledger = await generatePartyLedger(tp.id, null, null, { tenant_id: targetTenantId });
          const stored = round2(toNumber(tp.currentBalance, 0));
          const closing = round2(toNumber(ledger.closingBalance, 0));
          if (Math.abs(stored - closing) > 0.01) {
            stats.reconciliationMismatches.push({
              schemaName: cpTenant.schema_name,
              partyId: tp.id,
              partyName: tp.name,
              storedBalance: stored,
              ledgerClosing: closing,
            });
          }
        }
      });

      stats.perTenant.push({
        companyName: cpTenant.company_name,
        email: cpTenant.email,
        schemaName: cpTenant.schema_name,
        migrated: {
          parties: partiesMigrated,
          products: productsMigrated,
          rawMaterials: rawMaterialsMigrated,
          orgMembers: orgMembersMigrated,
          orders: ordersMigrated,
          payments: paymentsMigrated,
          transactions: transactionsMigrated,
          historicalBills: billsMigrated,
        },
        totalsInSchema: {
          parties: await targetPrisma.party.count(),
          products: await targetPrisma.product.count(),
          rawMaterials: await targetPrisma.rawMaterial.count(),
          orders: await targetPrisma.order.count(),
          payments: await targetPrisma.paymentTransaction.count(),
          historicalBills: await targetPrisma.historicalBill.count(),
        },
      });
    }

    return stats;
  } finally {
    await publicPrisma.$disconnect().catch(() => {});
    await disconnectAllClusters().catch(() => {});
  }
};

if (require.main === module) {
  const dryRun = process.argv.includes('--dry-run');
  runEtl({ dryRun })
    .then((res) => {
      console.log('[ETL Completed]:', JSON.stringify(res, null, 2));
      if (res.reconciliationMismatches.length > 0) {
        console.warn('[ETL Warning]: Reconciliation mismatches detected:', res.reconciliationMismatches);
      }
    })
    .catch((err) => {
      console.error('[ETL Failed]:', err);
      process.exit(1);
    });
}

module.exports = { runEtl };
