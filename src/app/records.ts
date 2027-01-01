import { call } from './core';
import { askReason } from './forms';

export type RecordKind = 'Lead' | 'Expense' | 'Research call' | 'Market note' | 'Complaint' | 'Plan' | 'Leave' | 'Employee';
/** Only an admin deletes records. Each one is kept and can be put back from the Activity log. */
export const deleteRecord = (kind: RecordKind, id: string, name: string) => askReason(`Delete ${name}`, 'Delete', reason => call('remove_record', { p_kind: kind, p_id: id, p_reason: reason }), 'Deleted. You can restore it from the Activity log.', 'It disappears from every screen. It is kept under Deleted in the Activity log, where you can restore it.');
