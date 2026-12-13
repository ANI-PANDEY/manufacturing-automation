-- ============================================================================
-- Sahajo Enterprise SaaS Upgrade (Stage 2): Organizations, RBAC, Billing/GST,
-- Immutable Audit Logs, Real-Time Notifications, and Maker-Checker Approvals.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. ORGANIZATIONS
CREATE TABLE IF NOT EXISTS public.organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  legal_name text,
  gstin text,
  pan text,
  address text,
  state_code text DEFAULT '27',
  phone text,
  email text,
  owner_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2. ORG MEMBERS (Staff & RBAC + 4-digit Quick PIN)
CREATE TABLE IF NOT EXISTS public.org_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  full_name text NOT NULL,
  email text,
  phone text,
  role text NOT NULL DEFAULT 'staff' CHECK (role IN ('owner', 'admin', 'manager', 'staff')),
  custom_permissions jsonb NOT NULL DEFAULT '{
    "can_create_bill": true,
    "can_edit_bill": false,
    "can_delete_bill": false,
    "can_edit_stock": true,
    "can_view_reports": false,
    "can_manage_staff": false,
    "can_manage_billing": false
  }'::jsonb,
  quick_pin text,
  is_active boolean NOT NULL DEFAULT true,
  last_login_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_org_members_org ON public.org_members(org_id);
CREATE INDEX IF NOT EXISTS idx_org_members_user ON public.org_members(user_id);

-- 3. PLANS (Ensure enterprise columns exist)
ALTER TABLE public.plans
  ADD COLUMN IF NOT EXISTS price_monthly numeric DEFAULT 0,
  ADD COLUMN IF NOT EXISTS price_yearly numeric DEFAULT 0,
  ADD COLUMN IF NOT EXISTS max_staff_seats int DEFAULT 5,
  ADD COLUMN IF NOT EXISTS max_invoices_per_month int DEFAULT 500;

-- 4. SUBSCRIPTIONS (Ensure enterprise columns exist)
ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS org_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS billing_cycle text DEFAULT 'monthly' CHECK (billing_cycle IN ('monthly', 'yearly')),
  ADD COLUMN IF NOT EXISTS starts_at timestamptz DEFAULT now(),
  ADD COLUMN IF NOT EXISTS ends_at timestamptz,
  ADD COLUMN IF NOT EXISTS grace_ends_at timestamptz,
  ADD COLUMN IF NOT EXISTS status text DEFAULT 'trial' CHECK (status IN ('trial', 'active', 'grace_period', 'expired', 'cancelled')),
  ADD COLUMN IF NOT EXISTS auto_renew boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS addon_extra_seats int DEFAULT 0;

-- 5. SUBSCRIPTION INVOICES (GST Compliant)
CREATE TABLE IF NOT EXISTS public.subscription_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number text NOT NULL UNIQUE,
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  subscription_id uuid REFERENCES public.subscriptions(id) ON DELETE SET NULL,
  plan_name text NOT NULL,
  subtotal numeric NOT NULL DEFAULT 0,
  cgst_amount numeric NOT NULL DEFAULT 0,
  sgst_amount numeric NOT NULL DEFAULT 0,
  igst_amount numeric NOT NULL DEFAULT 0,
  total_amount numeric NOT NULL DEFAULT 0,
  gstin_customer text,
  sac_code text NOT NULL DEFAULT '998314',
  payment_status text NOT NULL DEFAULT 'paid' CHECK (payment_status IN ('paid', 'pending', 'failed')),
  payment_ref text,
  issued_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sub_invoices_org ON public.subscription_invoices(org_id, issued_at DESC);

-- 6. IMMUTABLE AUDIT LOGS
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  actor_member_id uuid REFERENCES public.org_members(id) ON DELETE SET NULL,
  actor_name text NOT NULL,
  actor_role text NOT NULL,
  action_type text NOT NULL CHECK (action_type IN ('CREATE', 'UPDATE', 'DELETE', 'LOGIN', 'REVOKE', 'PLAN_CHANGE', 'APPROVAL')),
  entity_type text NOT NULL CHECK (entity_type IN ('invoice', 'inventory', 'staff', 'subscription', 'settings')),
  entity_id text,
  summary text NOT NULL,
  old_data jsonb,
  new_data jsonb,
  ip_address text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_org_time ON public.audit_logs(org_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is immutable: UPDATE and DELETE operations are prohibited';
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable_update ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_immutable_update
  BEFORE UPDATE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_mutation();

DROP TRIGGER IF EXISTS trg_audit_logs_immutable_delete ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_immutable_delete
  BEFORE DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_mutation();

-- 7. NOTIFICATIONS
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  recipient_member_id uuid REFERENCES public.org_members(id) ON DELETE CASCADE,
  category text NOT NULL DEFAULT 'system' CHECK (category IN ('billing', 'team', 'inventory', 'approval', 'system')),
  priority text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high')),
  title text NOT NULL,
  message text NOT NULL,
  action_url text,
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notifications_org ON public.notifications(org_id, is_read, created_at DESC);

-- 8. APPROVAL REQUESTS (Maker-Checker)
CREATE TABLE IF NOT EXISTS public.approval_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  requested_by uuid REFERENCES public.org_members(id) ON DELETE SET NULL,
  action_type text NOT NULL,
  entity_type text NOT NULL,
  entity_id text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by uuid REFERENCES public.org_members(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_approvals_org_status ON public.approval_requests(org_id, status, created_at DESC);

-- ============================================================================
-- RLS HELPER & STRICT MULTI-TENANT POLICIES (org_id isolation)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.current_org_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT org_id FROM public.org_members WHERE user_id = auth.uid() AND is_active = true LIMIT 1;
$$;

ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.org_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.approval_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "orgs_isolation" ON public.organizations;
CREATE POLICY "orgs_isolation" ON public.organizations
  FOR ALL USING (public.is_super_admin() OR id = public.current_org_id() OR owner_id = auth.uid());

DROP POLICY IF EXISTS "org_members_isolation" ON public.org_members;
CREATE POLICY "org_members_isolation" ON public.org_members
  FOR ALL USING (public.is_super_admin() OR org_id = public.current_org_id());

DROP POLICY IF EXISTS "sub_invoices_isolation" ON public.subscription_invoices;
CREATE POLICY "sub_invoices_isolation" ON public.subscription_invoices
  FOR SELECT USING (public.is_super_admin() OR org_id = public.current_org_id());

DROP POLICY IF EXISTS "audit_logs_select_insert" ON public.audit_logs;
CREATE POLICY "audit_logs_select_insert" ON public.audit_logs
  FOR SELECT USING (public.is_super_admin() OR org_id = public.current_org_id());

DROP POLICY IF EXISTS "audit_logs_insert_only" ON public.audit_logs;
CREATE POLICY "audit_logs_insert_only" ON public.audit_logs
  FOR INSERT WITH CHECK (public.is_super_admin() OR org_id = public.current_org_id());

DROP POLICY IF EXISTS "notifications_isolation" ON public.notifications;
CREATE POLICY "notifications_isolation" ON public.notifications
  FOR ALL USING (public.is_super_admin() OR org_id = public.current_org_id());

DROP POLICY IF EXISTS "approvals_isolation" ON public.approval_requests;
CREATE POLICY "approvals_isolation" ON public.approval_requests
  FOR ALL USING (public.is_super_admin() OR org_id = public.current_org_id());

-- Enable Realtime on notifications & approval_requests
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
    ALTER PUBLICATION supabase_realtime ADD TABLE public.approval_requests;
  END IF;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
