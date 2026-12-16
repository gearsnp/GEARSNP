-- ============================================
-- 21: Promo code privacy, variant permissions, atomic stock, order numbers
-- ============================================
-- Run BEFORE deploying the matching app code: checkout calls the new functions,
-- and nothing here breaks the old code. Run in the Supabase SQL Editor.

BEGIN;

-- --------------------------------------------
-- 1. Promo codes: no public listing
-- --------------------------------------------
-- The old SELECT policy let anyone list every active code (including the
-- single-use TKT- ticket perks). Validation happens server-side with the
-- service-role key, so the public needs no access at all.
DROP POLICY IF EXISTS "Anyone can validate promo codes" ON public.promo_codes;
REVOKE ALL ON public.promo_codes FROM anon;

-- The SECURITY DEFINER helpers from 07_promo_codes.sql are callable by anyone
-- through the API (e.g. to burn another code's usage limit). The app does not
-- use them, so only the service role keeps access.
DO $$
DECLARE
  fn TEXT;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'public.validate_promo_code(text, numeric)',
    'public.increment_promo_code_usage(uuid)',
    'public.increment_promo_code_usage_by_code(text)'
  ] LOOP
    IF to_regprocedure(fn) IS NOT NULL THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn);
    END IF;
  END LOOP;
END $$;

-- --------------------------------------------
-- 2. Product variants: only admin/staff may write
-- --------------------------------------------
-- Previously any signed-up user could change sizes and stock.
DROP POLICY IF EXISTS "Allow authenticated users to manage product variants" ON public.product_variants;
DROP POLICY IF EXISTS "Admin/staff can manage product variants" ON public.product_variants;
CREATE POLICY "Admin/staff can manage product variants"
  ON public.product_variants FOR ALL TO authenticated
  USING (is_admin_or_staff())
  WITH CHECK (is_admin_or_staff());

-- --------------------------------------------
-- 3. Atomic stock reservation
-- --------------------------------------------
-- p_items: [{"product_id": "...", "size": "M" | null, "quantity": 2}, ...]
-- Decrements every item in one transaction; if any item lacks stock, nothing
-- changes and an error 'OUT_OF_STOCK:<product_id>:<size>' is raised.
CREATE OR REPLACE FUNCTION public.reserve_stock(p_items JSONB)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
  item JSONB;
  v_product UUID;
  v_size TEXT;
  v_qty INTEGER;
BEGIN
  FOR item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_product := (item->>'product_id')::UUID;
    v_size := NULLIF(item->>'size', '');
    v_qty := (item->>'quantity')::INTEGER;

    IF v_size IS NOT NULL THEN
      UPDATE public.product_variants
        SET stock = stock - v_qty
        WHERE product_id = v_product AND size = v_size AND is_active AND stock >= v_qty;
    ELSE
      UPDATE public.products
        SET stock = stock - v_qty
        WHERE id = v_product AND stock >= v_qty;
    END IF;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'OUT_OF_STOCK:%:%', v_product, COALESCE(v_size, '');
    END IF;
  END LOOP;
END;
$$;

-- Puts reserved stock back (used when order creation fails after reserving).
CREATE OR REPLACE FUNCTION public.release_stock(p_items JSONB)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
  item JSONB;
  v_size TEXT;
BEGIN
  FOR item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_size := NULLIF(item->>'size', '');
    IF v_size IS NOT NULL THEN
      UPDATE public.product_variants
        SET stock = stock + (item->>'quantity')::INTEGER
        WHERE product_id = (item->>'product_id')::UUID AND size = v_size;
    ELSE
      UPDATE public.products
        SET stock = stock + (item->>'quantity')::INTEGER
        WHERE id = (item->>'product_id')::UUID;
    END IF;
  END LOOP;
END;
$$;

-- --------------------------------------------
-- 4. Race-free sequential order numbers (1001, 1002, ...)
-- --------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.order_number_seq;
SELECT setval(
  'public.order_number_seq',
  GREATEST(
    1000,
    (SELECT COALESCE(MAX(order_number::BIGINT), 1000) FROM public.orders WHERE order_number ~ '^[0-9]+$')
  )
);

CREATE OR REPLACE FUNCTION public.next_order_number()
RETURNS TEXT
LANGUAGE sql
AS $$ SELECT nextval('public.order_number_seq')::TEXT $$;

-- Only the server (service role) may call the new functions
REVOKE EXECUTE ON FUNCTION public.reserve_stock(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.release_stock(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.next_order_number() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.order_number_seq FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_stock(JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_stock(JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.next_order_number() TO service_role;
GRANT USAGE ON SEQUENCE public.order_number_seq TO service_role;

COMMIT;

-- Verify
SELECT tablename, policyname, roles, cmd FROM pg_policies
WHERE tablename IN ('promo_codes', 'product_variants');
SELECT last_value AS current_order_number FROM public.order_number_seq;
