-- ============================================================================
-- Multi-Tenant SaaS Architecture for Manufacturing ERP (Supabase PostgreSQL)
-- Tables: tenants, plans, subscriptions, profiles, admin_audit_logs
-- Features: Auto-signup trigger (on_auth_user_created), RLS policies,
--           Supabase Realtime publication, and Renewal Status Automation.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. TENANTS (Manufacturers / Organizations)
CREATE TABLE IF NOT EXISTS public.tenants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_name text NOT NULL,
  owner_name text NOT NULL,
  email text NOT NULL,
  phone text DEFAULT 'N/A',
  gst_number text,
  status text NOT NULL DEFAULT 'trial'
    CHECK (status IN ('trial', 'active', 'expiring_soon', 'expired', 'suspended')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tenants_status ON public.tenants(status);
CREATE INDEX IF NOT EXISTS idx_tenants_email ON public.tenants(email);

-- 2. PLANS (Subscription Plans)
CREATE TABLE IF NOT EXISTS public.plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  price numeric NOT NULL DEFAULT 0 CHECK (price >= 0),
  billing_cycle text NOT NULL DEFAULT 'monthly'
    CHECK (billing_cycle IN ('monthly', 'quarterly', 'yearly')),
  max_users int NOT NULL DEFAULT 5,
  features jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Seed Default Plans
INSERT INTO public.plans (name, price, billing_cycle, max_users, features, is_active)
VALUES
  ('Trial', 0, 'monthly', 3, '["14-Day Free Trial", "Core Inventory & Orders", "Bahi-Khata Ledger"]'::jsonb, true),
  ('Starter', 1999, 'monthly', 5, '["Inventory & Raw Materials", "Dispatch Invoices", "Party Ledger (Bahi-Khata)", "Up to 5 Staff Users"]'::jsonb, true),
  ('Growth', 4999, 'monthly', 20, '["Everything in Starter", "Historical Bill Migration", "PDF & Excel Exports", "WhatsApp Billing Alerts", "Up to 20 Staff Users"]'::jsonb, true),
  ('Enterprise', 9999, 'monthly', 100, '["Unlimited Parties & Invoices", "Multi-Branch Support", "Priority Dedicated Support", "Custom ERP Integrations"]'::jsonb, true)
ON CONFLICT (name) DO NOTHING;

-- 3. SUBSCRIPTIONS (Client Plan & Renewal Tracking)
CREATE TABLE IF NOT EXISTS public.subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  plan_id uuid NOT NULL REFERENCES public.plans(id),
  amount_paid numeric NOT NULL DEFAULT 0,
  start_date timestamptz NOT NULL DEFAULT now(),
  renewal_date timestamptz NOT NULL,
  grace_period_days int NOT NULL DEFAULT 3,
  payment_status text NOT NULL DEFAULT 'trial'
    CHECK (payment_status IN ('paid', 'pending', 'trial', 'overdue')),
  payment_mode text,
  notes text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_subscriptions_tenant ON public.subscriptions(tenant_id, renewal_date DESC);

-- 4. PROFILES (Linked to auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  tenant_id uuid REFERENCES public.tenants(id) ON DELETE SET NULL,
  role text NOT NULL DEFAULT 'tenant_admin'
    CHECK (role IN ('super_admin', 'tenant_admin', 'staff')),
  full_name text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  phone text,
  auth_provider text NOT NULL DEFAULT 'email',
  login_identifier text NOT NULL DEFAULT '',
  initial_credentials_ref text,
  email_confirmed_at timestamptz,
  last_sign_in_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_profiles_tenant ON public.profiles(tenant_id);
CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);

-- 5. ADMIN AUDIT LOGS
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  tenant_id uuid REFERENCES public.tenants(id) ON DELETE SET NULL,
  action text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.admin_audit_logs(created_at DESC);

-- ============================================================================
-- HELPER FUNCTIONS FOR RLS (Security Definer avoids infinite recursion)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'super_admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.current_tenant_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT tenant_id FROM public.profiles WHERE id = auth.uid() LIMIT 1;
$$;

-- ============================================================================
-- ROW-LEVEL SECURITY (RLS) POLICIES
-- ============================================================================
ALTER TABLE public.tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

-- Plans: readable by all authenticated users (and anon for signup), writable only by super_admin
DROP POLICY IF EXISTS "plans_select_all" ON public.plans;
CREATE POLICY "plans_select_all" ON public.plans
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "plans_super_admin_all" ON public.plans;
CREATE POLICY "plans_super_admin_all" ON public.plans
  FOR ALL USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- Tenants: super_admin has full access; tenant users can read/update only their own tenant
DROP POLICY IF EXISTS "tenants_super_admin_all" ON public.tenants;
CREATE POLICY "tenants_super_admin_all" ON public.tenants
  FOR ALL USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "tenants_own_select" ON public.tenants;
CREATE POLICY "tenants_own_select" ON public.tenants
  FOR SELECT USING (id = public.current_tenant_id());

DROP POLICY IF EXISTS "tenants_own_update" ON public.tenants;
CREATE POLICY "tenants_own_update" ON public.tenants
  FOR UPDATE USING (id = public.current_tenant_id()) WITH CHECK (id = public.current_tenant_id());

-- Subscriptions: super_admin has full access; tenant users can read their own tenant's subscriptions
DROP POLICY IF EXISTS "subscriptions_super_admin_all" ON public.subscriptions;
CREATE POLICY "subscriptions_super_admin_all" ON public.subscriptions
  FOR ALL USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "subscriptions_own_select" ON public.subscriptions;
CREATE POLICY "subscriptions_own_select" ON public.subscriptions
  FOR SELECT USING (tenant_id = public.current_tenant_id());

-- Profiles: super_admin has full access; users can read/update their own profile or colleagues in same tenant
DROP POLICY IF EXISTS "profiles_super_admin_all" ON public.profiles;
CREATE POLICY "profiles_super_admin_all" ON public.profiles
  FOR ALL USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "profiles_own_select" ON public.profiles;
CREATE POLICY "profiles_own_select" ON public.profiles
  FOR SELECT USING (id = auth.uid() OR tenant_id = public.current_tenant_id());

DROP POLICY IF EXISTS "profiles_own_update" ON public.profiles;
CREATE POLICY "profiles_own_update" ON public.profiles
  FOR UPDATE USING (id = auth.uid()) WITH CHECK (id = auth.uid());

-- Admin Audit Logs: strictly super_admin only
DROP POLICY IF EXISTS "audit_logs_super_admin_all" ON public.admin_audit_logs;
CREATE POLICY "audit_logs_super_admin_all" ON public.admin_audit_logs
  FOR ALL USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- ============================================================================
-- AUTOMATIC SIGNUP & AUTH SYNC TRIGGER (on_auth_user_created)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text;
  v_tenant_id uuid;
  v_plan_id uuid;
  v_company text;
  v_full_name text;
  v_phone text;
  v_provider text;
  v_login_id text;
BEGIN
  v_role := COALESCE(NULLIF(NEW.raw_user_meta_data->>'role', ''), 'tenant_admin');
  IF v_role NOT IN ('super_admin', 'tenant_admin', 'staff') THEN
    v_role := 'tenant_admin';
  END IF;

  v_full_name := COALESCE(NULLIF(NEW.raw_user_meta_data->>'full_name', ''), split_part(COALESCE(NEW.email, 'User'), '@', 1));
  v_company := COALESCE(NULLIF(NEW.raw_user_meta_data->>'company_name', ''), v_full_name || ' Enterprise');
  v_phone := NULLIF(NEW.raw_user_meta_data->>'phone', '');
  v_provider := COALESCE(NEW.raw_app_meta_data->>'provider', 'email');
  v_login_id := COALESCE(NEW.email, NEW.phone, '');

  -- If tenant_id was explicitly passed in metadata, use it; otherwise create a new Tenant for non-super_admin
  IF (NEW.raw_user_meta_data->>'tenant_id') IS NOT NULL AND (NEW.raw_user_meta_data->>'tenant_id') <> '' THEN
    v_tenant_id := (NEW.raw_user_meta_data->>'tenant_id')::uuid;
  ELSIF v_role <> 'super_admin' THEN
    INSERT INTO public.tenants (company_name, owner_name, email, phone, status)
    VALUES (v_company, v_full_name, COALESCE(NEW.email, ''), COALESCE(v_phone, 'N/A'), 'trial')
    RETURNING id INTO v_tenant_id;

    -- Resolve selected plan_id or default to Trial / Starter
    IF (NEW.raw_user_meta_data->>'plan_id') IS NOT NULL AND (NEW.raw_user_meta_data->>'plan_id') <> '' THEN
      v_plan_id := (NEW.raw_user_meta_data->>'plan_id')::uuid;
    ELSE
      SELECT id INTO v_plan_id FROM public.plans WHERE name IN ('Trial', 'Starter') ORDER BY price ASC LIMIT 1;
    END IF;

    IF v_plan_id IS NOT NULL THEN
      INSERT INTO public.subscriptions (tenant_id, plan_id, amount_paid, start_date, renewal_date, grace_period_days, payment_status, notes)
      VALUES (v_tenant_id, v_plan_id, 0, now(), now() + interval '14 days', 3, 'trial', 'Auto-created on signup');
    END IF;
  ELSE
    v_tenant_id := NULL;
  END IF;

  INSERT INTO public.profiles (
    id, tenant_id, role, full_name, email, phone, auth_provider, login_identifier,
    initial_credentials_ref, email_confirmed_at, last_sign_in_at
  )
  VALUES (
    NEW.id,
    v_tenant_id,
    v_role,
    v_full_name,
    COALESCE(NEW.email, ''),
    v_phone,
    v_provider,
    v_login_id,
    NEW.raw_user_meta_data->>'initial_credentials_ref',
    NEW.email_confirmed_at,
    NEW.last_sign_in_at
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    email_confirmed_at = EXCLUDED.email_confirmed_at,
    last_sign_in_at = EXCLUDED.last_sign_in_at;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Sync last_sign_in_at and email_confirmed_at updates from auth.users -> profiles
CREATE OR REPLACE FUNCTION public.handle_auth_user_updated()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.profiles
  SET
    email = COALESCE(NEW.email, email),
    email_confirmed_at = NEW.email_confirmed_at,
    last_sign_in_at = NEW.last_sign_in_at
  WHERE id = NEW.id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_updated ON auth.users;
CREATE TRIGGER on_auth_user_updated
  AFTER UPDATE OF last_sign_in_at, email_confirmed_at, email ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_auth_user_updated();

-- ============================================================================
-- RENEWAL STATUS AUTOMATION FUNCTION (Step 4)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.evaluate_subscription_renewals()
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_updated int := 0;
  v_row RECORD;
  v_days_remaining int;
BEGIN
  FOR v_row IN
    SELECT DISTINCT ON (t.id)
      t.id AS tenant_id,
      t.status AS tenant_status,
      s.id AS sub_id,
      s.renewal_date,
      s.amount_paid,
      s.payment_status
    FROM public.tenants t
    JOIN public.subscriptions s ON s.tenant_id = t.id
    WHERE t.status <> 'suspended'
    ORDER BY t.id, s.renewal_date DESC
  LOOP
    v_days_remaining := CEIL(EXTRACT(EPOCH FROM (v_row.renewal_date - now())) / 86400.0);

    IF v_days_remaining < 0 THEN
      IF v_row.tenant_status <> 'expired' THEN
        UPDATE public.tenants SET status = 'expired' WHERE id = v_row.tenant_id;
        v_updated := v_updated + 1;
      END IF;
      IF v_row.payment_status <> 'overdue' THEN
        UPDATE public.subscriptions SET payment_status = 'overdue', updated_at = now() WHERE id = v_row.sub_id;
      END IF;
    ELSIF v_days_remaining >= 0 AND v_days_remaining <= 7 THEN
      IF v_row.tenant_status <> 'expiring_soon' THEN
        UPDATE public.tenants SET status = 'expiring_soon' WHERE id = v_row.tenant_id;
        v_updated := v_updated + 1;
      END IF;
    END IF;
  END LOOP;

  RETURN v_updated;
END;
$$;

-- ============================================================================
-- ENABLE SUPABASE REALTIME FOR LIVE SUPER ADMIN SYNC
-- ============================================================================
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles;
    ALTER PUBLICATION supabase_realtime ADD TABLE public.tenants;
    ALTER PUBLICATION supabase_realtime ADD TABLE public.subscriptions;
  END IF;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
