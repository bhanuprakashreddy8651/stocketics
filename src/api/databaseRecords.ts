// Keep portal field names and database migrations in agreement. Unknown fields
// are rejected instead of silently dropping customer information during a save.
export const PORTAL_COLUMNS = {
  employees: 'id name email phone role department title avatar joinDate status salary managerId dob leaveBalance',
  leaves: 'id employeeId employeeName department avatar type startDate endDate daysCount reason status appliedAt approvedBy managerNote',
  attendance: 'id employeeId employeeName avatar department date punchIn punchOut totalHours status ipAddress location isOnBreak workStartedAt breakStartedAt breakSeconds',
  leads: 'id clientName phone email serviceType investmentBracket status assignedToId assignedToName lastContactDate expectedRevenue city source teamId teamLeaderId teamLeaderName isTeamPool assignedById assignedByName assignedAt response callbackDate callbackTime description modifiedToday disposedToday disposedAt isDND leadCode panNumber kycStatus originalDocsVerified dispositionHistory',
  confirmed_payments: 'id ownerName clientName mobile bank amount status reason description clientStatus date invoiceCreated invoiceData screenshotUrl advisoryCallId profitAmount scriptName entryPrice exitPrice lots utrNumber verifiedBy verifiedById verifiedDate servicePackage leadId clientId splitAttribution',
  kyc_records: 'id customerName panNumber aadhaarNumber dematClientId phone email bankName accountNumber ifscCode status riskProfile submittedAt approvedAt rejectionReason annualIncome tradingExperience assignedAdvisor depository verifiedBy documents originalDocsVerified employeeOriginalsCheckedAt kraStatus unifiedStatus',
  call_logs: 'id employeeId employeeName employeeAvatar clientName clientPhone clientCity callDirection durationSeconds timestamp disposition callNotes sentiment recordingDuration managerScore managerNote hasRecording keyTopics',
} as const;

export type PortalTable = keyof typeof PORTAL_COLUMNS;

const kycFields: Record<string, string> = {
  aadhaarMasked: 'aadhaarNumber', bankAccountMasked: 'accountNumber',
  annualIncomeBracket: 'annualIncome', submittedDate: 'submittedAt',
  verifiedDate: 'approvedAt', assignedAdvisorName: 'assignedAdvisor',
};

function seconds(value: unknown): number {
  if (typeof value === 'string' && value.includes(':')) {
    return value.split(':').reduce((total, part) => total * 60 + Number(part), 0) || 0;
  }
  return Number(value) || 0;
}

export function encodeRecord(table: PortalTable, input: Record<string, unknown>): Record<string, unknown> {
  const allowed = new Set(PORTAL_COLUMNS[table].split(' '));
  const output: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(input)) {
    if (field === 'created' || field === 'updated') continue;
    const column = table === 'kyc_records' ? kycFields[field] || field : field;
    if (!allowed.has(column)) throw new Error(`Unsupported ${table} field: ${field}. Nothing was silently discarded.`);
    output[column] = value === undefined ? null : value;
  }
  if (table === 'call_logs' && 'recordingDuration' in output) output.recordingDuration = seconds(output.recordingDuration);
  return output;
}

function masked(value: unknown, visible: number): string {
  const text = String(value || '');
  return text.length > visible ? '•'.repeat(text.length - visible) + text.slice(-visible) : text;
}

export function decodeRecord(table: PortalTable, input: Record<string, unknown>): Record<string, unknown> {
  const row = { ...input };
  const numeric = new Set('salary daysCount totalHours breakSeconds expectedRevenue amount profitAmount entryPrice exitPrice lots durationSeconds managerScore'.split(' '));
  const booleans = new Set('isTeamPool modifiedToday disposedToday isDND originalDocsVerified invoiceCreated hasRecording isOnBreak'.split(' '));
  const objects = new Set('leaveBalance documents invoiceData splitAttribution dispositionHistory keyTopics'.split(' '));
  for (const field of PORTAL_COLUMNS[table].split(' ')) {
    if (numeric.has(field)) { if (row[field] != null) row[field] = Number(row[field]); }
    else if (booleans.has(field)) row[field] ??= false;
    else if (!objects.has(field)) row[field] ??= '';
  }
  if (table === 'employees') row.leaveBalance ??= { paid: 0, sick: 0, comp: 0 };
  if (table === 'leads') row.dispositionHistory ??= [];
  if (table === 'kyc_records') {
    for (const [field, column] of Object.entries(kycFields)) {
      row[field] = row[column] ?? row[field] ?? '';
      delete row[column];
    }
    row.aadhaarMasked = masked(row.aadhaarMasked, 4);
    row.bankAccountMasked = masked(row.bankAccountMasked, 4);
    row.documents ??= {};
    row.depository ||= 'CDSL';
    if (row.status === 'Pending') row.status = 'Pending Approval';
  }
  if (table === 'call_logs') {
    const duration = Math.max(0, Math.floor(seconds(row.recordingDuration)));
    row.recordingDuration = `${Math.floor(duration / 60)}:${String(duration % 60).padStart(2, '0')}`;
    row.hasRecording ??= false;
    row.keyTopics ??= [];
  }
  return row;
}

export function databaseError(table: string, error: { code?: string; message?: string }): Error {
  if (error.code === '42703' || error.code === 'PGRST204') {
    return new Error(`${table}: database schema is out of date. Apply supabase/migrations/20261201_portal_compatibility.sql, then retry.`);
  }
  if (error.code === '42501') return new Error(`${table}: database permission denied. Check the signed-in user's access policies.`);
  if (error.code === 'PGRST116') return new Error(`${table}: this record no longer exists or you do not have access. Refresh before retrying.`);
  return new Error(`${table}: ${error.message || 'Database request failed. Check your connection and retry.'}`);
}
