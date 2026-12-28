import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { CollectionWriter, type Identified } from '../state/collectionWriter';

// Hydration and realtime updates have their own setter: receiving a row must
// never echo it back to the server or upload the bundled demonstration data.
export function useDatabaseCollection<T extends Identified>(
  initial: T[] | (() => T[]),
  save: (row: T, patch: Partial<T>, exists: boolean) => Promise<T>,
  onError: (error: unknown) => void,
  onSaved?: () => void,
) {
  const [rows, setRows] = useState(initial);
  const current = useRef(rows);
  const [writer] = useState(() => new CollectionWriter<T>(save, onError, onSaved));
  useEffect(() => { writer.configure(save, onError, onSaved); }, [writer, save, onError, onSaved]);
  const update = useCallback<Dispatch<SetStateAction<T[]>>>(action => {
    const before = current.current;
    const after = typeof action === 'function' ? action(before) : action;
    current.current = after;
    setRows(after);
    writer.track(before, after);
  }, [writer]);
  const hydrate = useCallback<Dispatch<SetStateAction<T[]>>>(action => {
    const incoming = typeof action === 'function' ? action(current.current) : action;
    current.current = writer.hydrate(incoming);
    setRows(current.current);
    void writer.flush();
  }, [writer]);
  const reset = useCallback(() => {
    writer.reset();
    current.current = [];
    setRows([]);
  }, [writer]);

  useEffect(() => {
    const retry = () => { void writer.flush(); };
    const warnBeforeLeaving = (event: BeforeUnloadEvent) => {
      if (writer.pendingCount) { event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('online', retry);
    window.addEventListener('focus', retry);
    window.addEventListener('beforeunload', warnBeforeLeaving);
    return () => {
      window.removeEventListener('online', retry);
      window.removeEventListener('focus', retry);
      window.removeEventListener('beforeunload', warnBeforeLeaving);
    };
  }, [writer]);
  return [rows, update, hydrate, reset] as const;
}
