-- ============================================
-- 23: Clear per-size price adjustments
-- ============================================
-- All sizes of a product share the product's price. The "Price +/-" field in
-- Manage Sizes has been removed; 72 sizes still held values (mostly the full
-- product price typed into that field). Checkout never used them, so clearing
-- them changes no prices. Run in the Supabase SQL Editor.

UPDATE public.product_variants SET price_modifier = 0 WHERE price_modifier <> 0;

-- Verify: should return 0
SELECT COUNT(*) AS sizes_with_price_adjustment FROM public.product_variants WHERE price_modifier <> 0;
