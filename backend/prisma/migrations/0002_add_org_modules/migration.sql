-- CreateEnum
CREATE TYPE "OrgMemberRole" AS ENUM ('owner', 'admin', 'manager', 'staff');

-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('pending', 'approved', 'rejected');

-- CreateEnum
CREATE TYPE "AuditLogActionType" AS ENUM ('CREATE', 'UPDATE', 'DELETE', 'LOGIN', 'REVOKE', 'PLAN_CHANGE', 'APPROVAL');

-- CreateEnum
CREATE TYPE "AuditLogEntityType" AS ENUM ('invoice', 'inventory', 'staff', 'subscription', 'settings');

-- CreateEnum
CREATE TYPE "NotificationCategory" AS ENUM ('billing', 'team', 'inventory', 'approval', 'system');

-- CreateEnum
CREATE TYPE "NotificationPriority" AS ENUM ('low', 'medium', 'high');

-- CreateEnum
CREATE TYPE "SubscriptionInvoicePaymentStatus" AS ENUM ('paid', 'pending', 'failed');

-- AlterTable
ALTER TABLE "subscriptions" ADD COLUMN     "addon_extra_seats" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "billing_cycle" "BillingCycle" NOT NULL DEFAULT 'monthly';

-- AlterTable
ALTER TABLE "tenants" ADD COLUMN     "address" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "legal_name" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "pan" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "state_code" TEXT NOT NULL DEFAULT '27';

-- CreateTable
CREATE TABLE "org_members" (
    "id" UUID NOT NULL,
    "legacy_mongo_id" TEXT,
    "tenant_id" UUID NOT NULL,
    "user_id" UUID,
    "full_name" TEXT NOT NULL,
    "email" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL DEFAULT '',
    "role" "OrgMemberRole" NOT NULL DEFAULT 'staff',
    "custom_permissions" JSONB NOT NULL DEFAULT '{"can_create_bill":true,"can_edit_bill":false,"can_delete_bill":false,"can_edit_stock":true,"can_view_reports":false,"can_manage_staff":false,"can_manage_billing":false}',
    "quick_pin_hash" TEXT NOT NULL DEFAULT '',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "last_login_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "org_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_requests" (
    "id" UUID NOT NULL,
    "legacy_mongo_id" TEXT,
    "tenant_id" UUID NOT NULL,
    "requested_by" UUID,
    "requested_by_name" TEXT NOT NULL DEFAULT 'Staff',
    "action_type" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL DEFAULT '',
    "payload" JSONB NOT NULL DEFAULT '{}',
    "status" "ApprovalStatus" NOT NULL DEFAULT 'pending',
    "reviewed_by" UUID,
    "reviewed_by_name" TEXT NOT NULL DEFAULT '',
    "reviewed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "approval_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "legacy_mongo_id" TEXT,
    "tenant_id" UUID NOT NULL,
    "actor_member_id" UUID,
    "actor_name" TEXT NOT NULL,
    "actor_role" TEXT NOT NULL,
    "action_type" "AuditLogActionType" NOT NULL,
    "entity_type" "AuditLogEntityType" NOT NULL,
    "entity_id" TEXT NOT NULL DEFAULT '',
    "summary" TEXT NOT NULL,
    "old_data" JSONB,
    "new_data" JSONB,
    "ip_address" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "legacy_mongo_id" TEXT,
    "tenant_id" UUID NOT NULL,
    "recipient_member_id" UUID,
    "category" "NotificationCategory" NOT NULL DEFAULT 'system',
    "priority" "NotificationPriority" NOT NULL DEFAULT 'medium',
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "action_url" TEXT NOT NULL DEFAULT '/dashboard',
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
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

-- CreateIndex
CREATE UNIQUE INDEX "org_members_legacy_mongo_id_key" ON "org_members"("legacy_mongo_id");

-- CreateIndex
CREATE INDEX "org_members_tenant_id_is_active_idx" ON "org_members"("tenant_id", "is_active");

-- CreateIndex
CREATE INDEX "org_members_tenant_id_user_id_idx" ON "org_members"("tenant_id", "user_id");

-- CreateIndex
CREATE INDEX "org_members_tenant_id_email_idx" ON "org_members"("tenant_id", "email");

-- CreateIndex
CREATE UNIQUE INDEX "approval_requests_legacy_mongo_id_key" ON "approval_requests"("legacy_mongo_id");

-- CreateIndex
CREATE INDEX "approval_requests_tenant_id_status_idx" ON "approval_requests"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "approval_requests_status_idx" ON "approval_requests"("status");

-- CreateIndex
CREATE UNIQUE INDEX "audit_logs_legacy_mongo_id_key" ON "audit_logs"("legacy_mongo_id");

-- CreateIndex
CREATE INDEX "audit_logs_tenant_id_created_at_idx" ON "audit_logs"("tenant_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "audit_logs_created_at_idx" ON "audit_logs"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_legacy_mongo_id_key" ON "notifications"("legacy_mongo_id");

-- CreateIndex
CREATE INDEX "notifications_tenant_id_is_read_created_at_idx" ON "notifications"("tenant_id", "is_read", "created_at" DESC);

-- CreateIndex
CREATE INDEX "notifications_is_read_idx" ON "notifications"("is_read");

-- CreateIndex
CREATE INDEX "notifications_created_at_idx" ON "notifications"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_invoices_legacy_mongo_id_key" ON "subscription_invoices"("legacy_mongo_id");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_invoices_invoice_number_key" ON "subscription_invoices"("invoice_number");

-- CreateIndex
CREATE INDEX "subscription_invoices_tenant_id_issued_at_idx" ON "subscription_invoices"("tenant_id", "issued_at" DESC);

-- AddForeignKey
ALTER TABLE "org_members" ADD CONSTRAINT "org_members_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "org_members" ADD CONSTRAINT "org_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "org_members"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_reviewed_by_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "org_members"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_member_id_fkey" FOREIGN KEY ("actor_member_id") REFERENCES "org_members"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_recipient_member_id_fkey" FOREIGN KEY ("recipient_member_id") REFERENCES "org_members"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_invoices" ADD CONSTRAINT "subscription_invoices_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_invoices" ADD CONSTRAINT "subscription_invoices_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

