-- CreateEnum
CREATE TYPE "BillingCycle" AS ENUM ('monthly', 'quarterly', 'yearly');

-- CreateEnum
CREATE TYPE "SubscriptionPaymentStatus" AS ENUM ('paid', 'pending', 'overdue');

-- CreateEnum
CREATE TYPE "SubscriptionPaymentMode" AS ENUM ('UPI', 'Bank Transfer', 'Cash', 'Card', 'Other');

-- CreateEnum
CREATE TYPE "SubscriptionInvoicePaymentStatus" AS ENUM ('paid', 'pending', 'failed');

-- CreateEnum
CREATE TYPE "AuditAction" AS ENUM ('TENANT_CREATED', 'PLAN_CHANGED', 'RENEWAL_EXTENDED', 'STATUS_CHANGED', 'IMPERSONATED');

-- CreateEnum
CREATE TYPE "TenantStatus" AS ENUM ('trial', 'active', 'expiring_soon', 'expired', 'suspended');

-- CreateEnum
CREATE TYPE "ClusterMode" AS ENUM ('SHARED', 'SCHEMA_PER_TENANT', 'SCHEMA', 'DEDICATED_DB');

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('super_admin', 'tenant_admin', 'staff', 'ADMIN', 'MANAGER', 'OPERATOR');

-- CreateTable
CREATE TABLE "plans" (
    "id" UUID NOT NULL,
    "legacy_mongo_id" TEXT,
    "name" TEXT NOT NULL,
    "price" DECIMAL(14,2) NOT NULL,
    "billing_cycle" "BillingCycle" NOT NULL DEFAULT 'monthly',
    "max_users" INTEGER NOT NULL DEFAULT 5,
    "features" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriptions" (
    "id" UUID NOT NULL,
    "legacy_mongo_id" TEXT,
    "tenant_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "amount_paid" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "start_date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "renewal_date" TIMESTAMP(3) NOT NULL,
    "grace_period_days" INTEGER NOT NULL DEFAULT 3,
    "addon_extra_seats" INTEGER NOT NULL DEFAULT 0,
    "billing_cycle" "BillingCycle" NOT NULL DEFAULT 'monthly',
    "payment_status" "SubscriptionPaymentStatus" NOT NULL DEFAULT 'paid',
    "payment_mode" "SubscriptionPaymentMode" NOT NULL DEFAULT 'UPI',
    "transaction_ref" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_invoices" (
    "id" UUID NOT NULL,
    "legacy_mongo_id" TEXT,
    "invoice_number" TEXT NOT NULL,
    "tenant_id" UUID NOT NULL,
    "subscription_id" UUID,
    "plan_name" TEXT NOT NULL,
    "billing_cycle" "BillingCycle" NOT NULL DEFAULT 'monthly',
    "subtotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "cgst_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "sgst_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "igst_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "gstin_customer" TEXT NOT NULL DEFAULT '',
    "state_code" TEXT NOT NULL DEFAULT '27',
    "sac_code" TEXT NOT NULL DEFAULT '998314',
    "payment_status" "SubscriptionInvoicePaymentStatus" NOT NULL DEFAULT 'paid',
    "payment_mode" TEXT NOT NULL DEFAULT 'UPI',
    "payment_ref" TEXT NOT NULL DEFAULT '',
    "issued_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscription_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_audit_logs" (
    "id" UUID NOT NULL,
    "legacy_mongo_id" TEXT,
    "admin_id" UUID,
    "admin_email" TEXT NOT NULL DEFAULT '',
    "tenant_id" UUID,
    "action" "AuditAction" NOT NULL,
    "details" JSONB NOT NULL DEFAULT '{}',
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenants" (
    "id" UUID NOT NULL,
    "legacy_mongo_id" TEXT,
    "company_name" TEXT NOT NULL,
    "owner_name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "gst_number" TEXT NOT NULL DEFAULT '',
    "legal_name" TEXT NOT NULL DEFAULT '',
    "pan" TEXT NOT NULL DEFAULT '',
    "address" TEXT NOT NULL DEFAULT '',
    "state_code" TEXT NOT NULL DEFAULT '27',
    "city_state" TEXT NOT NULL DEFAULT '',
    "status" "TenantStatus" NOT NULL DEFAULT 'trial',
    "schema_name" TEXT NOT NULL,
    "cluster_mode" "ClusterMode" NOT NULL DEFAULT 'SCHEMA_PER_TENANT',
    "dedicated_db_url" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tenants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "legacy_mongo_id" TEXT,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "salt" TEXT NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'tenant_admin',
    "tenant_id" UUID,
    "company_name" TEXT NOT NULL DEFAULT 'Manufacturing ERP Enterprise',
    "security_code_hash" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "plans_legacy_mongo_id_key" ON "plans"("legacy_mongo_id");

-- CreateIndex
CREATE UNIQUE INDEX "plans_name_key" ON "plans"("name");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_legacy_mongo_id_key" ON "subscriptions"("legacy_mongo_id");

-- CreateIndex
CREATE INDEX "subscriptions_tenant_id_renewal_date_idx" ON "subscriptions"("tenant_id", "renewal_date" DESC);

-- CreateIndex
CREATE INDEX "subscriptions_renewal_date_idx" ON "subscriptions"("renewal_date");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_invoices_legacy_mongo_id_key" ON "subscription_invoices"("legacy_mongo_id");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_invoices_invoice_number_key" ON "subscription_invoices"("invoice_number");

-- CreateIndex
CREATE INDEX "subscription_invoices_tenant_id_issued_at_idx" ON "subscription_invoices"("tenant_id", "issued_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "admin_audit_logs_legacy_mongo_id_key" ON "admin_audit_logs"("legacy_mongo_id");

-- CreateIndex
CREATE INDEX "admin_audit_logs_tenant_id_timestamp_idx" ON "admin_audit_logs"("tenant_id", "timestamp" DESC);

-- CreateIndex
CREATE INDEX "admin_audit_logs_timestamp_idx" ON "admin_audit_logs"("timestamp");

-- CreateIndex
CREATE UNIQUE INDEX "tenants_legacy_mongo_id_key" ON "tenants"("legacy_mongo_id");

-- CreateIndex
CREATE UNIQUE INDEX "tenants_schema_name_key" ON "tenants"("schema_name");

-- CreateIndex
CREATE INDEX "tenants_status_idx" ON "tenants"("status");

-- CreateIndex
CREATE INDEX "tenants_email_idx" ON "tenants"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_legacy_mongo_id_key" ON "users"("legacy_mongo_id");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_tenant_id_idx" ON "users"("tenant_id");

-- CreateIndex
CREATE INDEX "users_tenant_id_role_idx" ON "users"("tenant_id", "role");

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_invoices" ADD CONSTRAINT "subscription_invoices_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_invoices" ADD CONSTRAINT "subscription_invoices_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_audit_logs" ADD CONSTRAINT "admin_audit_logs_admin_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_audit_logs" ADD CONSTRAINT "admin_audit_logs_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE SET NULL ON UPDATE CASCADE;
