-- ============================================
-- 20: Lock down orders & order_items
-- ============================================
-- Replaces the "allow everything" policies from 13_final_guest_checkout_fix.sql,
-- which let anyone holding the public anon key read, edit and delete all orders.
--
-- Checkout (POST /api/orders) now writes with the service-role key on the server,
-- which bypasses RLS, so guests no longer need any direct table access.
-- Admin pages use the logged-in admin's session and keep full access below.
--
-- Deploy the matching app code FIRST, then run this in the Supabase SQL Editor.

BEGIN;

-- 1. Drop every existing policy on both tables (including allow_all_*)
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN (SELECT policyname, tablename FROM pg_policies
            WHERE schemaname = 'public' AND tablename IN ('orders', 'order_items')) LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', r.policyname, r.tablename);
  END LOOP;
END $$;

-- 2. Anonymous visitors get no direct table access at all
REVOKE ALL ON public.orders FROM anon;
REVOKE ALL ON public.order_items FROM anon;

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;

-- 3. Only admin/staff (logged in) can read or change orders
CREATE POLICY "Admin/staff full access on orders"
  ON public.orders FOR ALL TO authenticated
  USING (is_admin_or_staff())
  WITH CHECK (is_admin_or_staff());

CREATE POLICY "Admin/staff full access on order items"
  ON public.order_items FOR ALL TO authenticated
  USING (is_admin_or_staff())
  WITH CHECK (is_admin_or_staff());

COMMIT;

-- Verify: should list exactly the two policies above
SELECT tablename, policyname, roles, cmd FROM pg_policies
WHERE tablename IN ('orders', 'order_items');
