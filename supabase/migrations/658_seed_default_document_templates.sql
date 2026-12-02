-- ============================================================
-- Migration 658: Seed default document templates
-- ============================================================
-- Populates starter templates in admin_document_templates for
-- Check-In / Check-Out forms, Front Office letters, HR letters,
-- and internal department memos. Idempotent via ON CONFLICT (code).

INSERT INTO public.admin_document_templates (code, name, doc_type, body, version, active)
VALUES
  (
    'check_in_registration',
    'Guest Registration Card',
    'check_in',
    E'GUEST REGISTRATION & ACKNOWLEDGEMENT\n\nGuest Name: {{guestName}}\nReservation ID: {{reservationId}}\nRoom: {{roomNumber}} ({{roomType}})\nCheck-In: {{checkInDate}} | Check-Out: {{checkOutDate}}\n\nBy signing below, I confirm that the registration details above are accurate and agree to abide by the policies of {{hotelName}}, including the standard 11:00 AM check-out time, non-smoking policy in all guest rooms, and responsibility for incidental charges.',
    1,
    true
  ),
  (
    'check_out_clearance',
    'Check-Out & Key Return Clearance',
    'check_out',
    E'GUEST CHECK-OUT CLEARANCE\n\nGuest Name: {{guestName}}\nReservation ID: {{reservationId}}\nRoom: {{roomNumber}} ({{roomType}})\nDeparture Date: {{checkOutDate}}\nFinal Balance Settled: {{amount}}\n\nAll room keys/keycards have been returned and all folio charges have been reviewed and settled. Thank you for staying with {{hotelName}}.',
    1,
    true
  ),
  (
    'fo_welcome_letter',
    'Guest Welcome Letter',
    'letter',
    E'Dear {{guestName}},\n\nWelcome to {{hotelName}}! We are delighted to host you in Room {{roomNumber}} ({{roomType}}) from {{checkInDate}} to {{checkOutDate}}.\n\nOur Front Desk and Concierge teams are available 24/7 should you need anything during your stay—from dining reservations and spa appointments to airport transfers.\n\nWe wish you a memorable and comfortable stay.\n\nWarm regards,\n{{signatoryName}}\n{{hotelName}}',
    1,
    true
  ),
  (
    'fo_confirmation_letter',
    'Reservation Confirmation Letter',
    'letter',
    E'Dear {{guestName}},\n\nThank you for choosing {{hotelName}}. This letter confirms your upcoming reservation:\n\n• Confirmation Reference: {{reservationId}}\n• Room Category: {{roomType}}\n• Check-In Date: {{checkInDate}} (from 14:00)\n• Check-Out Date: {{checkOutDate}} (until 11:00)\n• Total Estimated Stay Amount: {{amount}}\n\nPlease present a valid government-issued ID or passport upon arrival. If you need to modify your stay, contact us at {{hotelEmail}} or {{hotelPhone}}.\n\nSincerely,\nReservations & Front Office\n{{hotelName}}',
    1,
    true
  ),
  (
    'hr_offer_letter',
    'Employment Offer Letter',
    'letter',
    E'Dear {{employeeName}},\n\nWe are pleased to offer you the position of {{position}} in the {{department}} department at {{hotelName}}, effective {{startDate}}.\n\nYour starting compensation will be {{salary}}, subject to standard statutory deductions and company policies. This offer is contingent upon completion of onboarding documentation and verification.\n\nPlease sign and return a copy of this letter to confirm your acceptance.\n\nSincerely,\nHuman Resources\n{{hotelName}}',
    1,
    true
  ),
  (
    'hr_warning_letter',
    'Official Disciplinary Warning Letter',
    'letter',
    E'Dear {{employeeName}},\n\nThis letter serves as an official {{warningLevel}} written warning regarding {{subject}} in the {{department}} department, recorded on {{date}}.\n\nDetails:\n{{details}}\n\nYou are expected to adhere strictly to {{hotelName}} policies and performance standards going forward. Failure to improve may result in further disciplinary action up to and including termination.\n\nIssued by:\n{{signatoryName}}\nHuman Resources · {{hotelName}}',
    1,
    true
  ),
  (
    'hr_experience_letter',
    'Certificate of Employment / Experience',
    'letter',
    E'TO WHOM IT MAY CONCERN\n\nThis is to certify that {{employeeName}} was employed with {{hotelName}} in the capacity of {{position}} ({{department}} department) from {{startDate}} to {{endDate}}.\n\nDuring this period, {{employeeName}} demonstrated professionalism, dedication, and integrity in carrying out assigned duties.\n\nWe wish {{employeeName}} every success in future endeavors.\n\nSincerely,\nHuman Resources\n{{hotelName}}',
    1,
    true
  ),
  (
    'dept_official_memo',
    'Departmental Official Memo',
    'memo',
    E'INTERNAL MEMORANDUM\n\nDepartment: {{department}}\nDate: {{date}}\nReference: {{referenceNumber}}\n\n{{details}}\n\nPlease ensure all team members acknowledge and action this notice accordingly.\n\nIssued by:\n{{signatoryName}}',
    1,
    true
  )
ON CONFLICT (code) DO NOTHING;
