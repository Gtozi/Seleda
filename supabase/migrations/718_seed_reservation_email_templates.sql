-- Seed default reservation email notification templates
INSERT INTO public.admin_notification_templates (code, name, channel, trigger_event, subject, body, recipient_roles, active)
VALUES
  (
    'reservation_confirmed',
    'Reservation Confirmed Email',
    'email',
    'reservation.confirmed',
    'Booking Confirmation — {{hotelName}} ({{reservationId}})',
    'Dear {{guestName}},

Thank you for your reservation at {{hotelName}}. Your booking is confirmed!

Confirmation Ref: {{reservationIds}}
Status: {{status}}
Payment: {{paymentStatus}}
Check-in: {{checkIn}}
Check-out: {{checkOut}}
Room(s): {{roomSummary}}
Total Amount: {{totalAmount}}

Guest Portal Login ({{guestPortalUrl}}):
Full Name: {{guestName}}
Temporary Password: {{guestId}}
(You will be prompted to set a new password on your first sign-in.)',
    ARRAY['guest'],
    true
  ),
  (
    'reservation_waitlisted',
    'Reservation Waitlisted Email',
    'email',
    'reservation.waitlisted',
    'Waitlist Confirmation — {{hotelName}} ({{reservationId}})',
    'Dear {{guestName}},

Your reservation request at {{hotelName}} has been added to our waitlist. We will notify you promptly if a room becomes available.

Waitlist Ref: {{reservationIds}}
Status: {{status}}
Check-in: {{checkIn}}
Check-out: {{checkOut}}
Room(s): {{roomSummary}}
Total Amount: {{totalAmount}}',
    ARRAY['guest'],
    true
  ),
  (
    'reservation_waitlist_promoted',
    'Waitlist Promoted Confirmation Email',
    'email',
    'reservation.waitlist_promoted',
    'Waitlist Promoted — Booking Confirmed — {{hotelName}} ({{reservationId}})',
    'Dear {{guestName}},

Great news! Your waitlisted reservation at {{hotelName}} has been promoted and is now confirmed.

Confirmation Ref: {{reservationIds}}
Status: {{status}}
Check-in: {{checkIn}}
Check-out: {{checkOut}}
Room(s): {{roomSummary}}
Total Amount: {{totalAmount}}

Guest Portal Login ({{guestPortalUrl}}):
Full Name: {{guestName}}
Temporary Password: {{guestId}}
(You will be prompted to set a new password on your first sign-in.)',
    ARRAY['guest'],
    true
  )
ON CONFLICT (code) DO NOTHING;
