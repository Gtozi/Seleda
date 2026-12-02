import UnifiedDocumentTemplate from '../Shared/UnifiedDocumentTemplate';

export default function GroupCheckInPrintModal({ data, onClose }: { data: any; onClose: () => void }) {
  if (!data) return null;

  const lines = [
    'GROUP REGISTRATION CARD',
    '',
    `Group Name: ${data?.groupName || '—'}`,
    `Group ID: ${data?.groupId || '—'}`,
    `Primary Contact: ${data?.contactName || '—'}`,
    `Email: ${data?.contactEmail || '—'}`,
    `Phone: ${data?.contactPhone || '—'}`,
    `Rooms: ${data?.roomCount || '—'}`,
    `Check-In Date: ${data?.checkInDate || '—'}`,
    ...(data?.checkOutDate ? [`Check-Out Date: ${data.checkOutDate}`] : []),
    '',
    'By signing below, the group representative confirms the group arrival details and agrees to the hotel registration policies.',
  ];

  return (
    <UnifiedDocumentTemplate
      title="Group Registration Card"
      docType="check_in"
      department="Front Office"
      referenceNumber={data?.groupId}
      recipientName={data?.contactName || data?.groupName}
      body={lines.join('\n')}
      signatoryName="Front Desk Officer"
      signatoryTitle="Front Office"
      counterSignatoryLabel="Primary Contact Signature"
      onClose={onClose}
    />
  );
}
