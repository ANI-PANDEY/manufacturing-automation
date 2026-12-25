const crypto = require('crypto');
const mongoose = require('mongoose');
const User = require('./models/User');
const Tenant = require('./models/Tenant');
const Plan = require('./models/Plan');
const Subscription = require('./models/Subscription');
const AdminAuditLog = require('./models/AdminAuditLog');
const Party = require('./models/Party');
const Product = require('./models/Product');
const RawMaterial = require('./models/RawMaterial');
const Order = require('./models/Order');
const PaymentTransaction = require('./models/PaymentTransaction');
const Transaction = require('./models/Transaction');
const HistoricalBill = require('./models/HistoricalBill');

const hashPassword = (password, salt) =>
  crypto.pbkdf2Sync(password, salt, 1000, 64, 'sha512').toString('hex');

const generateSalt = () => crypto.randomBytes(16).toString('hex');

/**
 * Safe Migration & SaaS Seed Script (Step 2)
 * - Seeds default Subscription Plans (Starter, Growth, Enterprise)
 * - Seeds Super Admin user (superadmin@stackpulse.com / superadmin123)
 * - Ensures default Tenant exists for existing admin@stackpulse.com and assigns tenant_id
 *   to all existing manufacturing records so nothing breaks during upgrade.
 */
const migrateToMultiTenant = async () => {
  try {
    const isDbConnected = mongoose.connection && mongoose.connection.readyState === 1;
    if (!isDbConnected) {
      return;
    }

    // 1. Seed Subscription Plans if empty
    const planCount = await Plan.countDocuments();
    let defaultEnterprisePlan = null;
    if (planCount === 0) {
      const createdPlans = await Plan.insertMany([
        {
          name: 'Starter',
          price: 1999,
          billing_cycle: 'monthly',
          max_users: 5,
          features: [
            'Inventory & Raw Materials',
            'Dispatch Invoices',
            'Party Ledger (Bahi-Khata)',
            'Up to 5 Staff Users',
          ],
          is_active: true,
        },
        {
          name: 'Growth',
          price: 4999,
          billing_cycle: 'monthly',
          max_users: 20,
          features: [
            'Everything in Starter',
            'Historical Bill Migration',
            'PDF & Excel Exports',
            'WhatsApp Billing Alerts',
            'Up to 20 Staff Users',
          ],
          is_active: true,
        },
        {
          name: 'Enterprise',
          price: 9999,
          billing_cycle: 'monthly',
          max_users: 100,
          features: [
            'Unlimited Parties & Invoices',
            'Multi-Branch Support',
            'Priority Dedicated Support',
            'Custom ERP Integrations',
          ],
          is_active: true,
        },
      ]);
      defaultEnterprisePlan = createdPlans.find((p) => p.name === 'Enterprise') || createdPlans[0];
      console.log('[SaaS Migration]: Seeded 3 default subscription plans (Starter, Growth, Enterprise).');
    } else {
      defaultEnterprisePlan = (await Plan.findOne({ name: 'Enterprise' })) || (await Plan.findOne({}));
    }

    // 2. Ensure Super Admin account exists (migrate legacy @stackpulse.com if present)
    let superAdmin = await User.findOne({ email: 'superadmin@sahajo.com' });
    if (!superAdmin) {
      const legacySuperAdmin = await User.findOne({ email: 'superadmin@stackpulse.com' });
      if (legacySuperAdmin) {
        legacySuperAdmin.email = 'superadmin@sahajo.com';
        legacySuperAdmin.companyName = 'Sahajo SaaS HQ';
        await legacySuperAdmin.save();
        superAdmin = legacySuperAdmin;
        console.log('[SaaS Migration]: Migrated superadmin@stackpulse.com -> superadmin@sahajo.com');
      } else {
        const salt = generateSalt();
        superAdmin = await User.create({
          name: 'Founder & Super Admin',
          email: 'superadmin@sahajo.com',
          passwordHash: hashPassword('superadmin123', salt),
          salt,
          securityCodeHash: hashPassword('1234', salt),
          role: 'super_admin',
          tenant_id: null,
          companyName: 'Sahajo SaaS HQ',
        });
        console.log('[SaaS Migration]: Created Super Admin account -> superadmin@sahajo.com');
      }
    }

    // 3. Ensure Default Tenant exists for existing manufacturing data
    let defaultTenant = await Tenant.findOne({ email: 'admin@sahajo.com' });
    if (!defaultTenant) {
      defaultTenant = await Tenant.findOne({ email: 'admin@stackpulse.com' });
      if (defaultTenant) {
        defaultTenant.email = 'admin@sahajo.com';
        if (defaultTenant.company_name === 'StackPulse Enterprise' || defaultTenant.company_name === 'Sahajo Enterprise') defaultTenant.company_name = 'Harsh Enterprise';
        if (defaultTenant.owner_name === 'StackPulse Administrator') defaultTenant.owner_name = 'Sahajo Administrator';
        await defaultTenant.save();
        console.log('[SaaS Migration]: Migrated default Tenant email to admin@sahajo.com');
      }
    }
    if (!defaultTenant) {
      defaultTenant = await Tenant.create({
        company_name: 'Harsh Enterprise',
        owner_name: 'Sahajo Administrator',
        email: 'admin@sahajo.com',
        phone: '+91 98201 12345',
        gst_number: '27AAACS1234A1Z5',
        city_state: 'Mumbai, Maharashtra',
        status: 'active',
      });

      if (defaultEnterprisePlan) {
        const renewalDate = new Date();
        renewalDate.setDate(renewalDate.getDate() + 365);
        await Subscription.create({
          tenant_id: defaultTenant._id,
          plan_id: defaultEnterprisePlan._id,
          amount_paid: defaultEnterprisePlan.price,
          start_date: new Date(),
          renewal_date: renewalDate,
          grace_period_days: 3,
          payment_status: 'paid',
          payment_mode: 'Bank Transfer',
          transaction_ref: 'MIGRATION-INIT-2026',
          notes: 'Auto-created during Multi-Tenant SaaS upgrade',
        });
      }

      await AdminAuditLog.create({
        admin_id: superAdmin._id,
        admin_email: superAdmin.email,
        tenant_id: defaultTenant._id,
        action: 'TENANT_CREATED',
        details: { company_name: defaultTenant.company_name, source: 'migration' },
      });
      console.log('[SaaS Migration]: Created default Tenant -> StackPulse Enterprise');
    }

    // 4. Upgrade all existing users: each distinct company/user without tenant_id gets their OWN Tenant & Subscription
    const legacyUsers = await User.find({
      role: { $ne: 'super_admin' },
      $or: [{ tenant_id: null }, { tenant_id: { $exists: false } }, { role: 'ADMIN' }, { role: 'MANAGER' }, { role: 'OPERATOR' }],
    });

    for (const u of legacyUsers) {
      let updated = false;
      if (u.role === 'ADMIN') {
        u.role = 'tenant_admin';
        updated = true;
      } else if (u.role === 'MANAGER' || u.role === 'OPERATOR') {
        u.role = 'staff';
        updated = true;
      }

      if (!u.tenant_id) {
        if (u.email === 'admin@sahajo.com' || u.email === 'admin@stackpulse.com') {
          u.tenant_id = defaultTenant._id;
        } else {
          // Check if a Tenant already exists for this user's email or companyName
          let userTenant = await Tenant.findOne({ email: u.email });
          if (!userTenant) {
            userTenant = await Tenant.create({
              company_name: u.companyName || `${u.name} Enterprise`,
              owner_name: u.name,
              email: u.email,
              phone: 'N/A',
              status: 'active',
            });

            if (defaultEnterprisePlan) {
              const renewalDate = new Date();
              renewalDate.setDate(renewalDate.getDate() + 30);
              await Subscription.create({
                tenant_id: userTenant._id,
                plan_id: defaultEnterprisePlan._id,
                amount_paid: defaultEnterprisePlan.price,
                start_date: new Date(),
                renewal_date: renewalDate,
                grace_period_days: 3,
                payment_status: 'paid',
                payment_mode: 'Other',
                transaction_ref: 'LEGACY-MIGRATION',
                notes: `Auto-migrated existing client: ${userTenant.company_name}`,
              });
            }

            await AdminAuditLog.create({
              admin_id: superAdmin._id,
              admin_email: superAdmin.email,
              tenant_id: userTenant._id,
              action: 'TENANT_CREATED',
              details: { company_name: userTenant.company_name, email: u.email, source: 'legacy_user_migration' },
            });
            console.log(`[SaaS Migration]: Created dedicated Tenant for existing user -> ${userTenant.company_name} (${u.email})`);
          }
          u.tenant_id = userTenant._id;
        }
        updated = true;
      }

      if (updated) await u.save();

      // Migrate all existing manufacturing records owned by this user to their own tenant_id
      if (u.tenant_id) {
        const userRecordFilter = {
          user: u._id,
          $or: [{ tenant_id: null }, { tenant_id: { $exists: false } }],
        };
        await Promise.all([
          Party.updateMany(userRecordFilter, { tenant_id: u.tenant_id }),
          Product.updateMany(userRecordFilter, { tenant_id: u.tenant_id }),
          RawMaterial.updateMany(userRecordFilter, { tenant_id: u.tenant_id }),
          Order.updateMany(userRecordFilter, { tenant_id: u.tenant_id }),
          PaymentTransaction.updateMany(userRecordFilter, { tenant_id: u.tenant_id }),
          Transaction.updateMany(userRecordFilter, { tenant_id: u.tenant_id }),
          HistoricalBill.updateMany(userRecordFilter, { tenant_id: u.tenant_id }),
        ]);
      }
    }

    // 5. Assign default tenant_id only to any remaining truly orphaned records (no user & no tenant_id)
    const missingTenantFilter = { $or: [{ tenant_id: null }, { tenant_id: { $exists: false } }] };
    await Promise.all([
      Party.updateMany(missingTenantFilter, { tenant_id: defaultTenant._id }),
      Product.updateMany(missingTenantFilter, { tenant_id: defaultTenant._id }),
      RawMaterial.updateMany(missingTenantFilter, { tenant_id: defaultTenant._id }),
      Order.updateMany(missingTenantFilter, { tenant_id: defaultTenant._id }),
      PaymentTransaction.updateMany(missingTenantFilter, { tenant_id: defaultTenant._id }),
      Transaction.updateMany(missingTenantFilter, { tenant_id: defaultTenant._id }),
      HistoricalBill.updateMany(missingTenantFilter, { tenant_id: defaultTenant._id }),
    ]);
  } catch (err) {
    console.warn('[SaaS Migration Warning]:', err.message);
  }
};

module.exports = migrateToMultiTenant;
