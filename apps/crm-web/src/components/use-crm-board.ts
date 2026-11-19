import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BoardBucket, BoardEntity, BoardPage, emptyBucket, EntityQueue, mergePage, replaceBoardEntity } from "./crm-board-model";
import { errorMessage, isAbort } from "./crm-scope";

export function useCrmBoard<T extends BoardEntity>(options: { queryKey: string; columnIds: string[]; group: (item: T) => string; loadPage: (columnId: string, offset: number, signal: AbortSignal) => Promise<BoardPage<T>> }) {
  const [state, setState] = useState<{ key: string; buckets: Record<string, BoardBucket<T>> }>({ key: "", buckets: {} });
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [entityErrors, setEntityErrors] = useState<Record<string, string>>({});
  const refs = useRef(options); refs.current = options;
  const current = useRef(state); current.current = state;
  const generation = useRef(0);
  const controllers = useRef(new Map<string, AbortController>());
  const revisions = useRef(new Map<string, number>());
  const overrides = useRef(new Map<string, { before?: T; after?: T }>());
  const queue = useRef(new EntityQueue());
  const activeKey = useRef(options.queryKey); activeKey.current = options.queryKey;
  const columnsKey = options.columnIds.join(",");

  const update = useCallback((fn: (buckets: Record<string, BoardBucket<T>>) => Record<string, BoardBucket<T>>) => {
    const next = { key: current.current.key, buckets: fn(current.current.buckets) };
    current.current = next; setState(next);
  }, []);

  const load = useCallback(async (columnId: string, reset = false) => {
    if (!activeKey.current || current.current.key !== activeKey.current || controllers.current.has(columnId)) return;
    const bucket = current.current.buckets[columnId];
    if (!bucket || (!reset && bucket.loaded && bucket.offset >= bucket.total)) return;
    const controller = new AbortController(); controllers.current.set(columnId, controller);
    const epoch = generation.current;
    const version = revisions.current.get(columnId) ?? 0;
    const requestKey = activeKey.current;
    const offset = reset ? 0 : bucket.offset;
    update((buckets) => ({ ...buckets, [columnId]: { ...buckets[columnId]!, error: "", loading: true } }));
    try {
      const page = await refs.current.loadPage(columnId, offset, controller.signal);
      if (epoch !== generation.current || requestKey !== activeKey.current) return;
      // A move changed offset/total while this read was in flight. Retry this column
      // against the new offset instead of accepting a stale global snapshot.
      if (version !== (revisions.current.get(columnId) ?? 0)) {
        controllers.current.delete(columnId);
        update((buckets) => ({ ...buckets, [columnId]: { ...buckets[columnId]!, loading: false } }));
        void load(columnId, reset); return;
      }
      let items = page.items;
      for (const [id, patch] of overrides.current) {
        items = items.filter((item) => item.id !== id);
        if (patch.after && refs.current.group(patch.after) === columnId && page.items.some((item) => item.id === id)) items.push(patch.after);
      }
      update((buckets) => ({ ...buckets, [columnId]: { items: mergePage(reset ? [] : buckets[columnId]!.items, items), total: page.total, offset: page.nextOffset ?? offset + page.items.length, loaded: true, loading: false, error: "" } }));
    } catch (caught) {
      if (epoch === generation.current && requestKey === activeKey.current && !isAbort(caught)) update((buckets) => ({ ...buckets, [columnId]: { ...buckets[columnId]!, loading: false, error: errorMessage(caught) } }));
    } finally { if (controllers.current.get(columnId) === controller) controllers.current.delete(columnId); }
  }, [update]);

  useEffect(() => {
    generation.current += 1;
    for (const controller of controllers.current.values()) controller.abort();
    controllers.current.clear(); overrides.current.clear(); revisions.current.clear();
    setBusy(new Set()); setEntityErrors({});
    const next = { key: options.queryKey, buckets: Object.fromEntries(refs.current.columnIds.map((id) => [id, emptyBucket<T>()])) };
    current.current = next; setState(next);
    if (options.queryKey) for (const id of refs.current.columnIds) void load(id);
    return () => { generation.current += 1; for (const controller of controllers.current.values()) controller.abort(); controllers.current.clear(); };
  }, [options.queryKey, columnsKey, load]);

  const replace = useCallback((before: T | undefined, after: T | undefined) => {
    for (const item of [before, after]) if (item) { const key = refs.current.group(item); revisions.current.set(key, (revisions.current.get(key) ?? 0) + 1); }
    const id = after?.id ?? before?.id;
    if (id) overrides.current.set(id, { before, after });
    update((buckets) => replaceBoardEntity(buckets, before, after, refs.current.group));
  }, [update]);

  const find = useCallback((id: string) => Object.values(current.current.buckets).flatMap((bucket) => bucket.items).find((item) => item.id === id), []);
  const mutate = useCallback((id: string, optimistic: (before: T) => T, save: (before: T) => Promise<T>, fallback?: T) => {
    const requestKey = activeKey.current;
    const epoch = generation.current;
    return queue.current.run(id, async () => {
      if (requestKey !== activeKey.current || epoch !== generation.current) return undefined;
      const before = find(id) ?? fallback;
      if (!before) return undefined;
      setBusy((value) => new Set(value).add(id));
      setEntityErrors((value) => ({ ...value, [id]: "" }));
      const after = optimistic(before); replace(before, after);
      try {
        const saved = await save(before);
        if (requestKey === activeKey.current && epoch === generation.current) replace(after, { ...before, ...saved });
        return saved;
      } catch (caught) {
        if (requestKey === activeKey.current && epoch === generation.current) { replace(after, before); setEntityErrors((value) => ({ ...value, [id]: errorMessage(caught) })); }
        throw caught;
      } finally { if (requestKey === activeKey.current && epoch === generation.current) setBusy((value) => { const next = new Set(value); next.delete(id); return next; }); }
    });
  }, [find, replace]);

  const refresh = useCallback(() => {
    if (busy.size) return;
    overrides.current.clear();
    for (const id of refs.current.columnIds) void load(id, true);
  }, [busy.size, load]);
  const buckets = state.key === options.queryKey ? state.buckets : {};
  const items = useMemo(() => Object.values(buckets).flatMap((bucket) => bucket.items), [buckets]);
  return { buckets, items, total: Object.values(buckets).reduce((sum, bucket) => sum + bucket.total, 0), initialLoading: !!options.queryKey && (!Object.keys(buckets).length || Object.values(buckets).some((bucket) => !bucket.loaded && bucket.loading)), refreshing: Object.values(buckets).some((bucket) => bucket.loaded && bucket.loading), busy, entityErrors, loadMore: load, refresh, mutate, replace, find };
}
