-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "OrderPaymentStatus" AS ENUM ('UNPAID', 'PARTIAL', 'PAID');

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
CREATE TYPE "PartyType" AS ENUM ('CUSTOMER', 'VENDOR', 'BOTH');

-- CreateEnum
CREATE TYPE "OpeningBalanceType" AS ENUM ('TO_RECEIVE', 'TO_PAY', 'RECEIVABLE', 'PAYABLE');

-- CreateEnum
CREATE TYPE "PartyStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "PaymentMode" AS ENUM ('BANK_TRANSFER', 'CHEQUE', 'CASH', 'UPI');

-- CreateEnum
CREATE TYPE "AllocationType" AS ENUM ('SPECIFIC_ORDER', 'FIFO');

-- CreateEnum
CREATE TYPE "TransactionType" AS ENUM ('OPENING_BALANCE', 'INVOICE', 'PAYMENT_RECEIVED', 'PAYMENT_MADE');

-- CreateTable
CREATE TABLE "products" (
    "id" UUID NOT NULL,
    "legacy_mongo_id" TEXT,
    "user_id" UUID,
    "tenant_id" UUID,
    "product_name" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'Finished Goods',
    "unit" TEXT NOT NULL DEFAULT 'Pieces',
    "stock_quantity" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "unit_price" DECIMAL(14,2) NOT NULL,
    "min_stock_level" DECIMAL(14,4) NOT NULL DEFAULT 10,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "raw_materials" (
    "id" UUID NOT NULL,
    "legacy_mongo_id" TEXT,
    "user_id" UUID,
    "tenant_id" UUID,
    "material_name" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'Steel & Metals',
    "vendor_id" UUID NOT NULL,
    "batch_number" TEXT NOT NULL,
    "unit" TEXT NOT NULL DEFAULT 'Kg',
    "quantity_in_stock" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "unit_price" DECIMAL(14,2) NOT NULL,
    "received_date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiry_date" TIMESTAMP(3),
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "raw_materials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders" (
    "id" UUID NOT NULL,
    "legacy_mongo_id" TEXT,
    "user_id" UUID,
    "tenant_id" UUID,
    "order_number" TEXT NOT NULL,
    "party_id" UUID NOT NULL,
    "order_date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "subtotal_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "tax_rate" DECIMAL(5,2) NOT NULL DEFAULT 18,
    "tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "paid_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "balance_due" DECIMAL(14,2) NOT NULL,
    "payment_status" "OrderPaymentStatus" NOT NULL DEFAULT 'UNPAID',
    "dispatch_notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_items" (
    "id" UUID NOT NULL,
    "legacy_mongo_id" TEXT,
    "order_id" UUID NOT NULL,
    "product_id" UUID,
    "product_name" TEXT NOT NULL,
    "bags" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "qty_per_bag" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "quantity" DECIMAL(14,4) NOT NULL,
    "unit_price" DECIMAL(14,2) NOT NULL,
    "unit" TEXT NOT NULL DEFAULT 'Pieces',
    "subtotal" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "order_items_pkey" PRIMARY KEY ("id")
);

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
CREATE TABLE "parties" (
    "id" UUID NOT NULL,
    "legacy_mongo_id" TEXT,
    "user_id" UUID,
    "tenant_id" UUID,
    "name" TEXT NOT NULL,
    "type" "PartyType" NOT NULL DEFAULT 'CUSTOMER',
    "phone" TEXT,
    "email" TEXT,
    "address" TEXT,
    "gstin" TEXT,
    "credit_limit" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "current_balance" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "opening_balance" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "opening_balance_type" "OpeningBalanceType" NOT NULL DEFAULT 'TO_RECEIVE',
    "opening_balance_date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "PartyStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "parties_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_transactions" (
    "id" UUID NOT NULL,
    "legacy_mongo_id" TEXT,
    "user_id" UUID,
    "tenant_id" UUID,
    "receipt_number" TEXT NOT NULL,
    "party_id" UUID NOT NULL,
    "payment_date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "entry_date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "amount_paid" DECIMAL(14,2) NOT NULL,
    "payment_mode" "PaymentMode" NOT NULL DEFAULT 'BANK_TRANSFER',
    "reference_no" TEXT NOT NULL DEFAULT '',
    "allocation_type" "AllocationType" NOT NULL DEFAULT 'FIFO',
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payment_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_allocations" (
    "id" UUID NOT NULL,
    "legacy_mongo_id" TEXT,
    "payment_transaction_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "order_number" TEXT NOT NULL,
    "amount_allocated" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "payment_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transactions" (
    "id" UUID NOT NULL,
    "legacy_mongo_id" TEXT,
    "user_id" UUID,
    "tenant_id" UUID,
    "party_id" UUID NOT NULL,
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "type" "TransactionType" NOT NULL,
    "debit" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "credit" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "payment_mode" "PaymentMode" NOT NULL DEFAULT 'CASH',
    "reference_id" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "historical_bills" (
    "id" UUID NOT NULL,
    "legacy_mongo_id" TEXT,
    "user_id" UUID,
    "tenant_id" UUID,
    "bill_number" TEXT NOT NULL,
    "party_id" UUID NOT NULL,
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sub_total" DECIMAL(14,2) NOT NULL,
    "payment_received" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "balance_due" DECIMAL(14,2) NOT NULL,
    "payment_status" "OrderPaymentStatus" NOT NULL DEFAULT 'UNPAID',
    "notes" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "historical_bills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "historical_bill_items" (
    "id" UUID NOT NULL,
    "legacy_mongo_id" TEXT,
    "historical_bill_id" UUID NOT NULL,
    "description" TEXT NOT NULL,
    "bags" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "qty_per_bag" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "total_weight" DECIMAL(14,4) NOT NULL,
    "rate" DECIMAL(14,2) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "historical_bill_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "products_legacy_mongo_id_key" ON "products"("legacy_mongo_id");

-- CreateIndex
CREATE INDEX "products_tenant_id_product_name_idx" ON "products"("tenant_id", "product_name");

-- CreateIndex
CREATE INDEX "products_tenant_id_sku_idx" ON "products"("tenant_id", "sku");

-- CreateIndex
CREATE INDEX "products_tenant_id_user_id_idx" ON "products"("tenant_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "raw_materials_legacy_mongo_id_key" ON "raw_materials"("legacy_mongo_id");

-- CreateIndex
CREATE INDEX "raw_materials_tenant_id_material_name_idx" ON "raw_materials"("tenant_id", "material_name");

-- CreateIndex
CREATE INDEX "raw_materials_tenant_id_batch_number_idx" ON "raw_materials"("tenant_id", "batch_number");

-- CreateIndex
CREATE INDEX "raw_materials_tenant_id_vendor_id_idx" ON "raw_materials"("tenant_id", "vendor_id");

-- CreateIndex
CREATE INDEX "raw_materials_tenant_id_user_id_idx" ON "raw_materials"("tenant_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "orders_legacy_mongo_id_key" ON "orders"("legacy_mongo_id");

-- CreateIndex
CREATE INDEX "orders_tenant_id_order_number_idx" ON "orders"("tenant_id", "order_number");

-- CreateIndex
CREATE INDEX "orders_tenant_id_party_id_idx" ON "orders"("tenant_id", "party_id");

-- CreateIndex
CREATE INDEX "orders_tenant_id_payment_status_idx" ON "orders"("tenant_id", "payment_status");

-- CreateIndex
CREATE INDEX "orders_tenant_id_order_date_idx" ON "orders"("tenant_id", "order_date" DESC);

-- CreateIndex
CREATE INDEX "orders_tenant_id_user_id_idx" ON "orders"("tenant_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "order_items_legacy_mongo_id_key" ON "order_items"("legacy_mongo_id");

-- CreateIndex
CREATE INDEX "order_items_order_id_idx" ON "order_items"("order_id");

-- CreateIndex
CREATE INDEX "order_items_product_id_idx" ON "order_items"("product_id");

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
CREATE UNIQUE INDEX "parties_legacy_mongo_id_key" ON "parties"("legacy_mongo_id");

-- CreateIndex
CREATE INDEX "parties_tenant_id_name_idx" ON "parties"("tenant_id", "name");

-- CreateIndex
CREATE INDEX "parties_tenant_id_gstin_idx" ON "parties"("tenant_id", "gstin");

-- CreateIndex
CREATE INDEX "parties_tenant_id_type_idx" ON "parties"("tenant_id", "type");

-- CreateIndex
CREATE INDEX "parties_tenant_id_user_id_idx" ON "parties"("tenant_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_transactions_legacy_mongo_id_key" ON "payment_transactions"("legacy_mongo_id");

-- CreateIndex
CREATE INDEX "payment_transactions_tenant_id_receipt_number_idx" ON "payment_transactions"("tenant_id", "receipt_number");

-- CreateIndex
CREATE INDEX "payment_transactions_tenant_id_party_id_idx" ON "payment_transactions"("tenant_id", "party_id");

-- CreateIndex
CREATE INDEX "payment_transactions_tenant_id_payment_date_idx" ON "payment_transactions"("tenant_id", "payment_date" DESC);

-- CreateIndex
CREATE INDEX "payment_transactions_tenant_id_user_id_idx" ON "payment_transactions"("tenant_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_allocations_legacy_mongo_id_key" ON "payment_allocations"("legacy_mongo_id");

-- CreateIndex
CREATE INDEX "payment_allocations_payment_transaction_id_idx" ON "payment_allocations"("payment_transaction_id");

-- CreateIndex
CREATE INDEX "payment_allocations_order_id_idx" ON "payment_allocations"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "transactions_legacy_mongo_id_key" ON "transactions"("legacy_mongo_id");

-- CreateIndex
CREATE INDEX "transactions_tenant_id_party_id_date_idx" ON "transactions"("tenant_id", "party_id", "date" DESC);

-- CreateIndex
CREATE INDEX "transactions_tenant_id_user_id_party_id_date_idx" ON "transactions"("tenant_id", "user_id", "party_id", "date" DESC);

-- CreateIndex
CREATE INDEX "transactions_party_id_date_idx" ON "transactions"("party_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "historical_bills_legacy_mongo_id_key" ON "historical_bills"("legacy_mongo_id");

-- CreateIndex
CREATE INDEX "historical_bills_tenant_id_party_id_date_idx" ON "historical_bills"("tenant_id", "party_id", "date" DESC);

-- CreateIndex
CREATE INDEX "historical_bills_tenant_id_bill_number_idx" ON "historical_bills"("tenant_id", "bill_number");

-- CreateIndex
CREATE INDEX "historical_bills_tenant_id_user_id_idx" ON "historical_bills"("tenant_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "historical_bill_items_legacy_mongo_id_key" ON "historical_bill_items"("legacy_mongo_id");

-- CreateIndex
CREATE INDEX "historical_bill_items_historical_bill_id_idx" ON "historical_bill_items"("historical_bill_id");

-- AddForeignKey
ALTER TABLE "raw_materials" ADD CONSTRAINT "raw_materials_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "parties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "org_members"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_reviewed_by_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "org_members"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_member_id_fkey" FOREIGN KEY ("actor_member_id") REFERENCES "org_members"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_recipient_member_id_fkey" FOREIGN KEY ("recipient_member_id") REFERENCES "org_members"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_transactions" ADD CONSTRAINT "payment_transactions_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_payment_transaction_id_fkey" FOREIGN KEY ("payment_transaction_id") REFERENCES "payment_transactions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "historical_bills" ADD CONSTRAINT "historical_bills_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "historical_bill_items" ADD CONSTRAINT "historical_bill_items_historical_bill_id_fkey" FOREIGN KEY ("historical_bill_id") REFERENCES "historical_bills"("id") ON DELETE CASCADE ON UPDATE CASCADE;
