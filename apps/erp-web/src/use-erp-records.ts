import { useCallback, useEffect, useRef, useState } from "react";
import { erpErrorKind, erpRequest, type ErpErrorKind } from "./erp-api";

/** Shared list lifecycle; the pages retain their own fields, actions and permissions. */
export function useErpRecords<T, C>({ collection, initialCounts, search, status, type = "all", typeKey, workspaceId }: {
  collection: "customers" | "vendors" | "items" | "quotes" | "expenses";
  initialCounts: C;
  search: string;
  status: string;
  type?: string;
  typeKey?: "customerType" | "vendorType" | "itemType" | "type";
  workspaceId: string;
}) {
  const [records, setRecords] = useState<T[]>([]);
  const [counts, setCounts] = useState(initialCounts);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ErpErrorKind | null>(null);
  const revision = useRef(0);
  const limit = 25;

  const reload = useCallback(async (signal?: AbortSignal) => {
    const request = ++revision.current;
    const current = () => !signal?.aborted && revision.current === request;
    setLoading(true); setError(null);
    try {
      const query = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (search.trim()) query.set("search", search.trim());
      if (status !== "all") query.set("status", status);
      if (type !== "all" && typeKey) query.set(typeKey, type);
      const payload = await erpRequest<{ total: number; counts: C } & Record<typeof collection, T[]>>(`/erp/${collection}?${query}`, { signal, workspaceId });
      if (!current()) return;
      const lastPage = Math.max(1, Math.ceil(payload.total / limit));
      if (page > lastPage) { setPage(lastPage); return; }
      setRecords(payload[collection]); setCounts(payload.counts); setTotal(payload.total);
    } catch (failure) { if (current()) setError(erpErrorKind(failure)); }
    finally { if (current()) setLoading(false); }
  }, [collection, page, search, status, type, typeKey, workspaceId]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => void reload(controller.signal), search.trim() ? 200 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); revision.current += 1; };
  }, [reload, search]);

  return { records, counts, total, page, setPage, limit, loading, error, reload };
}
