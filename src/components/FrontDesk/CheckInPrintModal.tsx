import { useERP } from '../../context/ERPContext';
import UnifiedDocumentTemplate from '../Shared/UnifiedDocumentTemplate';

export default function CheckInPrintModal({ data, onClose }: { data: any; onClose: () => void }) {
  const { formatAmount } = useERP();
  if (!data) return null;

  const lines = [
    'GUEST REGISTRATION CARD',
    '',
    `Guest Name: ${data?.guestName || '—'}`,
    `Email: ${data?.guestEmail || '—'}`,
    `Phone: ${data?.guestPhone || '—'}`,
    `Reservation ID: ${data?.reservationId || '—'}`,
    `Room: ${data?.roomNumber || 'To be assigned'}${data?.roomType ? ` (${data.roomType})` : ''}`,
    `Check-In Date: ${data?.checkInDate || '—'}`,
    ...(data?.checkOutDate ? [`Check-Out Date: ${data.checkOutDate}`] : []),
    ...(data?.totalAmount !== undefined ? [`Total Amount: ${formatAmount(Number(data.totalAmount) || 0)}`] : []),
    '',
    'By signing below, I confirm the registration details above are accurate and agree to the hotel check-out, non-smoking, and incidental charge policies.',
  ];

  return (
    <UnifiedDocumentTemplate
      title="Guest Registration Card"
      docType="check_in"
      department="Front Office"
      referenceNumber={data?.reservationId}
      recipientName={data?.guestName}
      body={lines.join('\n')}
      signatoryName="Front Desk Officer"
      signatoryTitle="Front Office"
      counterSignatoryLabel="Guest Signature"
      onClose={onClose}
    />
  );
}
