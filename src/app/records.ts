import { call } from './core';
import { askReason } from './forms';

type RecordKind = 'Lead' | 'Expense' | 'Research call' | 'Market note' | 'Complaint' | 'Plan' | 'Leave' | 'Employee';
/** An admin deletes records, and HR deletes expenses. Each one is kept, and an admin can put it back from the Activity log. */
export const deleteRecord = (kind: RecordKind, id: string, name: string, note = 'It is kept under Deleted in the Activity log, where you can restore it.') => askReason(`Delete ${name}`, 'Delete', reason => call('remove_record', { p_kind: kind, p_id: id, p_reason: reason }), 'Deleted.', `It disappears from every screen. ${note}`);
