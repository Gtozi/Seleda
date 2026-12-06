-- ============================================================================
-- Migration: 711_booking_com_channel_mapping.sql
-- ----------------------------------------------------------------------------
-- Phase 1 Booking.com Connectivity integration:
--   - Adds channel_rate_plan_code and pricing_model to channel_room_mapping
--     (Booking.com OTA_HotelAvailNotifRQ / OTA_HotelRateAmountNotifRQ require
--      both InvTypeCode and RatePlanCode).
--   - Adds RUID tracking to inventory_sync_log and rate_sync_log for
--     Booking.com self-certification and support diagnostics.
--   - Adds reservation ACK tracking (ack_status, acked_at, ruid) to
--     channel_bookings for Booking.com pull-queue acknowledgement.
-- ============================================================================

ALTER TABLE channel_room_mapping
  ADD COLUMN IF NOT EXISTS channel_rate_plan_code VARCHAR(100),
  ADD COLUMN IF NOT EXISTS pricing_model VARCHAR(20) DEFAULT 'Standard';

ALTER TABLE inventory_sync_log
  ADD COLUMN IF NOT EXISTS ruids JSONB DEFAULT '[]'::jsonb;

ALTER TABLE rate_sync_log
  ADD COLUMN IF NOT EXISTS ruid VARCHAR(128);

ALTER TABLE channel_bookings
  ADD COLUMN IF NOT EXISTS ack_status VARCHAR(20) DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS acked_at TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS ruid VARCHAR(128);
