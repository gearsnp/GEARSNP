-- ============================================
-- 22: Keep products.stock in sync with size stock
-- ============================================
-- For products with sizes, the real stock lives in product_variants (per size),
-- but the storefront (cards, "Out of stock", "Only X left"), the dashboard's
-- low-stock list and the admin product list all read products.stock, which
-- was never updated, so it drifted.
--
-- After this runs, for every product with has_sizes = true:
--   products.stock = SUM(stock of its active sizes)
-- kept up to date automatically on every size change (admin edits, checkout,
-- stock release) and whenever the product row itself is saved.
-- Products without sizes are untouched and keep using products.stock directly.
--
-- Safe to run before or after deploying the matching app code.

BEGIN;

-- Total stock of a product's active sizes
CREATE OR REPLACE FUNCTION public.sized_stock_total(p_product_id UUID)
RETURNS INTEGER
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(SUM(stock), 0)::INTEGER
  FROM public.product_variants
  WHERE product_id = p_product_id AND is_active;
$$;

-- On the product row: a sized product's stock is always the size total
-- (so the admin edit form can't overwrite it with a stale number)
CREATE OR REPLACE FUNCTION public.products_sync_sized_stock()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.has_sizes THEN
    NEW.stock := public.sized_stock_total(NEW.id);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS products_sync_sized_stock ON public.products;
CREATE TRIGGER products_sync_sized_stock
  BEFORE INSERT OR UPDATE OF stock, has_sizes ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.products_sync_sized_stock();

-- On size rows: any change re-totals the parent product
CREATE OR REPLACE FUNCTION public.variants_sync_product_stock()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    UPDATE public.products SET stock = public.sized_stock_total(OLD.product_id)
    WHERE id = OLD.product_id AND has_sizes;
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') AND (TG_OP = 'INSERT' OR NEW.product_id IS DISTINCT FROM OLD.product_id) THEN
    UPDATE public.products SET stock = public.sized_stock_total(NEW.product_id)
    WHERE id = NEW.product_id AND has_sizes;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS variants_sync_product_stock ON public.product_variants;
CREATE TRIGGER variants_sync_product_stock
  AFTER INSERT OR UPDATE OR DELETE ON public.product_variants
  FOR EACH ROW EXECUTE FUNCTION public.variants_sync_product_stock();

-- Fix every existing sized product now
UPDATE public.products SET stock = public.sized_stock_total(id) WHERE has_sizes;

COMMIT;

-- Verify: should return 0 rows (no sized product out of sync)
SELECT p.name, p.stock AS product_stock, public.sized_stock_total(p.id) AS size_total
FROM public.products p
WHERE p.has_sizes AND p.stock <> public.sized_stock_total(p.id);
