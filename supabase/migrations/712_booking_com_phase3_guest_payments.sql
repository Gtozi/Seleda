-- ============================================================================
-- Migration: 712_booking_com_phase3_guest_payments.sql
-- ----------------------------------------------------------------------------
-- Phase 3 Booking.com Connectivity integration:
--   - guest_communications: external_source, external_conversation_id,
--     external_message_id for 2-way Booking.com Messaging API sync.
--   - guest_feedback: external_source, external_review_id, property_reply,
--     replied_at for Booking.com Guest Review API sync.
--   - channel_bookings: vcc_details, payout_type for Payments API v1.2.
-- ============================================================================

ALTER TABLE guest_communications
  ADD COLUMN IF NOT EXISTS external_source VARCHAR(50),
  ADD COLUMN IF NOT EXISTS external_conversation_id VARCHAR(128),
  ADD COLUMN IF NOT EXISTS external_message_id VARCHAR(128);

CREATE INDEX IF NOT EXISTS idx_guest_comms_ext_msg
  ON guest_communications(external_source, external_message_id)
  WHERE external_message_id IS NOT NULL;

ALTER TABLE guest_feedback
  ADD COLUMN IF NOT EXISTS external_source VARCHAR(50),
  ADD COLUMN IF NOT EXISTS external_review_id VARCHAR(128),
  ADD COLUMN IF NOT EXISTS property_reply TEXT,
  ADD COLUMN IF NOT EXISTS replied_at TIMESTAMP WITH TIME ZONE;

CREATE INDEX IF NOT EXISTS idx_guest_feedback_ext_rev
  ON guest_feedback(external_source, external_review_id)
  WHERE external_review_id IS NOT NULL;

ALTER TABLE channel_bookings
  ADD COLUMN IF NOT EXISTS vcc_details JSONB,
  ADD COLUMN IF NOT EXISTS payout_type VARCHAR(30);
