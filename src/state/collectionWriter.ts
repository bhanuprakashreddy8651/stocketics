export type Identified = { id: string };

export function changedFields<T extends Identified>(before: T | undefined, after: T): Partial<T> {
  if (!before) return after;
  const patch: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (key === 'id' || key === 'created' || key === 'updated') continue;
    if (JSON.stringify(before[key as keyof T]) !== JSON.stringify(after[key as keyof T])) {
      patch[key] = after[key as keyof T] ?? null;
    }
  }
  return patch as Partial<T>;
}

// Serialize changes per collection. A newer edit is never acknowledged by an
// older request, and an unrelated edit cannot overwrite a remote field.
export class CollectionWriter<T extends Identified> {
  private baseline = new Map<string, T>();
  private pending = new Map<string, T>();
  private flushing: Promise<void> | null = null;
  private ready = false;

  constructor(private save: (row: T, patch: Partial<T>, exists: boolean) => Promise<T>,
    private failed: (error: unknown) => void,
    private saved: () => void = () => {}) {}

  configure(save: (row: T, patch: Partial<T>, exists: boolean) => Promise<T>, failed: (error: unknown) => void, saved?: () => void): void {
    this.save = save;
    this.failed = failed;
    this.saved = saved || (() => {});
  }

  hydrate(rows: T[]): T[] {
    this.ready = true;
    const incoming = new Map(rows.map(row => [row.id, row]));
    for (const [id, pending] of this.pending) {
      const previous = this.baseline.get(id);
      const remote = incoming.get(id);
      if (previous && remote) {
        this.pending.set(id, { ...remote, ...changedFields(previous, pending) });
      } else if (previous) {
        // A remote deletion must not turn an existing-row update into an insert.
        incoming.set(id, previous);
      }
    }
    this.baseline = incoming;
    return [...rows.map(row => this.pending.get(row.id) || row),
      ...[...this.pending.values()].filter(row => !this.baseline.has(row.id))];
  }

  reset(): void {
    this.ready = false;
    this.baseline.clear();
    this.pending.clear();
  }

  track(before: T[], after: T[]): void {
    const previous = new Map(before.map(row => [row.id, row]));
    for (const row of after) {
      if (!row.id) { this.failed(new Error('Cannot save a record without an ID.')); continue; }
      if (Object.keys(changedFields(previous.get(row.id), row)).length) this.pending.set(row.id, row);
    }
    if (this.ready) void this.flush();
  }

  async flush(): Promise<void> {
    if (!this.ready) return;
    if (this.flushing) return this.flushing;
    const run = async () => {
      const attempted = new Set<string>();
      let completed = 0;
      while (true) {
        const entry = [...this.pending.entries()].find(([id]) => !attempted.has(id));
        if (!entry) break;
        const [id, row] = entry;
        const base = this.baseline.get(id);
        const patch = changedFields(base, row);
        if (base && !Object.keys(patch).length) { this.pending.delete(id); continue; }
        try {
          const saved = await this.save(row, patch, Boolean(base));
          this.baseline.set(id, saved);
          completed++;
          if (this.pending.get(id) === row) this.pending.delete(id);
          // A newer edit to this ID stays pending and is saved next.
        } catch (error) {
          attempted.add(id);
          this.failed(error);
        }
      }
      if (completed && !this.pending.size) this.saved();
    };
    this.flushing = run();
    try { await this.flushing; } finally { this.flushing = null; }
  }

  get pendingCount(): number { return this.pending.size; }
}
