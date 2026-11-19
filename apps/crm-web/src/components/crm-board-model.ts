export interface BoardEntity { id: string }
export interface BoardPage<T> { items: T[]; total: number; nextOffset?: number }
export interface BoardBucket<T> { items: T[]; total: number; offset: number; loading: boolean; loaded: boolean; error: string }

export function emptyBucket<T>(): BoardBucket<T> { return { items: [], total: 0, offset: 0, loading: false, loaded: false, error: "" }; }

export function mergePage<T extends BoardEntity>(previous: T[], incoming: T[]) {
  const byId = new Map(previous.map((item) => [item.id, item]));
  for (const item of incoming) byId.set(item.id, item);
  return [...byId.values()];
}

/** Change only this entity. A rollback can never restore a snapshot of other cards. */
export function replaceBoardEntity<T extends BoardEntity>(buckets: Record<string, BoardBucket<T>>, before: T | undefined, after: T | undefined, group: (item: T) => string): Record<string, BoardBucket<T>> {
  const source = before ? group(before) : undefined;
  const target = after ? group(after) : undefined;
  const id = after?.id ?? before?.id;
  if (!id) return buckets;
  const next = { ...buckets };
  for (const key of new Set([source, target].filter((value): value is string => !!value))) {
    const bucket = buckets[key];
    if (!bucket) continue;
    const existing = bucket.items.some((item) => item.id === id);
    const items = bucket.items.filter((item) => item.id !== id);
    if (key === target && after) {
      if (source === target && existing) next[key] = { ...bucket, items: bucket.items.map((item) => item.id === id ? after : item) };
      else next[key] = { ...bucket, items: [after, ...items], total: bucket.total + (source === target ? 0 : 1), offset: bucket.offset + (source === target ? 0 : 1) };
    } else next[key] = { ...bucket, items, total: Math.max(0, bucket.total - 1), offset: Math.max(0, bucket.offset - (existing ? 1 : 0)) };
  }
  return next;
}

export class EntityQueue {
  private readonly tails = new Map<string, Promise<unknown>>();
  run<T>(id: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(id) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(operation);
    this.tails.set(id, next);
    void next.finally(() => { if (this.tails.get(id) === next) this.tails.delete(id); }).catch(() => undefined);
    return next;
  }
}
