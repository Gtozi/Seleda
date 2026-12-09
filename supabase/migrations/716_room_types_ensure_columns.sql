-- Ensure room_types has all expected columns even if created from minimal schema (443_sales_portal_gap_fixes.sql)
ALTER TABLE public.room_types
  ADD COLUMN IF NOT EXISTS base_price numeric NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS max_occupancy integer NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS bed_configuration text,
  ADD COLUMN IF NOT EXISTS room_size_sqm integer,
  ADD COLUMN IF NOT EXISTS amenities text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS image_url_1 text,
  ADD COLUMN IF NOT EXISTS image_url_2 text,
  ADD COLUMN IF NOT EXISTS image_url_3 text,
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS display_order integer NOT NULL DEFAULT 0;
