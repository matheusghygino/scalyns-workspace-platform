import { t } from "@scalyns/sdk";
import { Alert, Button, EmptyState, Field, Input, LoadingState, Overlay } from "@scalyns/ui";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { RecordArchiveDialog } from "../components/record-ui";
import { erpErrorKind, erpErrorText, erpRequest, type ErpErrorKind } from "../erp-api";
import { erpText as text } from "../erp-text";
import { normalizeCategory } from "./item-form-model";

interface ItemCategory { id: string; name: string; color: string | null; }

function useItemCategories(workspaceId: string, search: string, version: number) {
  const [categories, setCategories] = useState<ItemCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ErpErrorKind | null>(null);
  const revision = useRef(0);
  const reload = useCallback(async (signal?: AbortSignal) => {
    const request = ++revision.current;
    const current = () => !signal?.aborted && request === revision.current;
    setLoading(true); setError(null);
    try {
      const query = new URLSearchParams();
      if (search.trim()) query.set("search", search.trim());
      const result = await erpRequest<{ categories: ItemCategory[] }>(`/erp/item-categories?${query}`, { signal, workspaceId });
      if (current()) setCategories(result.categories);
    } catch (failure) { if (current()) setError(erpErrorKind(failure)); }
    finally { if (current()) setLoading(false); }
  }, [search, workspaceId]);
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => void reload(controller.signal), search.trim() ? 200 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); revision.current += 1; };
  }, [reload, search, version]);
  return { categories, loading, error, reload };
}

export function CategoryPicker({ onChange, onManage, value, version, workspaceId }: { onChange: (value: string) => void; onManage: () => void; value: string; version: number; workspaceId: string }) {
  const choices = useItemCategories(workspaceId, value, version);
  const inputId = useId();
  const listId = useId();
  return <div className="space-y-2">
    <div className="flex flex-wrap items-center justify-between gap-2"><label className="text-sm font-medium" htmlFor={inputId}>{t("erp.items.category")}</label><Button onClick={onManage} size="sm" variant="ghost">{t("erp.item_categories.manage")}</Button></div>
    <Input autoComplete="off" id={inputId} list={listId} onBlur={() => onChange(normalizeCategory(value))} onChange={(event) => onChange(event.target.value)} placeholder={text("Choose or enter a category", "Escolher ou informar categoria")} value={value} />
    <datalist id={listId}>{choices.categories.map((category) => <option key={category.id} value={category.name} />)}</datalist>
    {choices.loading ? <p className="text-xs text-text-muted" role="status">{t("common.loading")}</p> : null}
    {choices.error ? <div className="space-y-2"><p className="text-xs text-warning-foreground">{text("Category suggestions could not be loaded. You can still enter a name.", "Não foi possível carregar as sugestões. Você ainda pode informar um nome.")}</p><Button onClick={() => void choices.reload()} size="sm">{text("Try again", "Tentar novamente")}</Button></div> : null}
  </div>;
}

export function CategoryManager({ onChanged, onClose, version, workspaceId }: { onChanged: () => void; onClose: () => void; version: number; workspaceId: string }) {
  const [search, setSearch] = useState("");
  const list = useItemCategories(workspaceId, search, version);
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<ItemCategory | null>(null);
  const [editName, setEditName] = useState("");
  const [archive, setArchive] = useState<ItemCategory | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ErpErrorKind | null>(null);
  const [saved, setSaved] = useState(false);
  const lock = useRef(false);
  const nameRef = useRef<HTMLInputElement>(null);

  async function mutate(operation: () => Promise<unknown>) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(null); setSaved(false);
    try {
      await operation();
      onChanged();
      setSaved(true);
    } catch (failure) { setError(erpErrorKind(failure)); throw failure; }
    finally { lock.current = false; setBusy(false); }
  }
  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalized = normalizeCategory(name);
    if (!normalized || lock.current) return;
    void mutate(async () => { await erpRequest("/erp/item-categories", { method: "POST", body: { name: normalized }, csrf: true, workspaceId }); setName(""); }).catch(() => {});
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalized = normalizeCategory(editName);
    if (!editing || !normalized || lock.current) return;
    const id = editing.id;
    void mutate(async () => { await erpRequest(`/erp/item-categories/${encodeURIComponent(id)}`, { method: "PATCH", body: { name: normalized }, csrf: true, workspaceId }); setEditing(null); }).catch(() => {});
  }

  return <>
    <Overlay closeLabel={t("common.close")} description={text("Manage category suggestions. Changing this list does not reclassify existing items.", "Gerencie as sugestões de categoria. Alterar esta lista não reclassifica itens já cadastrados.")} initialFocusRef={nameRef} onClose={() => { if (!busy) onClose(); }} open size="md" title={t("erp.item_categories.manage")}>
      <div className="space-y-4">
        {error ? <Alert tone="danger">{erpErrorText(error)}</Alert> : null}
        {saved ? <Alert tone="success">{text("Category changes saved.", "Alterações de categoria salvas.")}</Alert> : null}
        <form className="flex flex-wrap items-end gap-2" onSubmit={create}><Field className="min-w-0 flex-1" label={t("erp.item_categories.new_placeholder")}><Input disabled={busy} onChange={(event) => setName(event.target.value)} ref={nameRef} required value={name} /></Field><Button disabled={busy || !name.trim()} type="submit" variant="primary">{t("erp.item_categories.add")}</Button></form>
        <Input aria-label={text("Search categories", "Buscar categorias")} disabled={busy} onChange={(event) => setSearch(event.target.value)} placeholder={text("Search categories", "Buscar categorias")} type="search" value={search} />
        {list.loading ? <div role="status"><LoadingState label={t("common.loading")} /></div> : list.error ? <Alert tone="danger"><p>{erpErrorText(list.error)}</p><Button className="mt-3" onClick={() => void list.reload()} size="sm">{text("Try again", "Tentar novamente")}</Button></Alert>
          : !list.categories.length ? <EmptyState title={search.trim() ? text("No categories match this search", "Nenhuma categoria corresponde à busca") : text("No categories yet", "Nenhuma categoria cadastrada")} />
            : <div className="space-y-2">{list.categories.map((category) => <div className="rounded-lg border border-surface-border p-3" key={category.id}>
              {editing?.id === category.id ? <form className="flex flex-wrap items-end gap-2" onSubmit={save}><Field className="min-w-0 flex-1" label={text("Category name", "Nome da categoria")}><Input autoFocus disabled={busy} onChange={(event) => setEditName(event.target.value)} required value={editName} /></Field><Button disabled={busy || !editName.trim()} size="sm" type="submit" variant="primary">{t("common.save")}</Button><Button disabled={busy} onClick={() => setEditing(null)} size="sm">{t("common.cancel")}</Button></form>
                : <div className="flex flex-wrap items-center justify-between gap-3"><span className="min-w-0 break-words text-sm font-medium">{category.name}</span><div className="flex gap-1"><Button disabled={busy} onClick={() => { setEditing(category); setEditName(category.name); setSaved(false); setError(null); }} size="sm" variant="ghost">{t("common.edit")}</Button><Button disabled={busy} onClick={() => { setArchive(category); setError(null); }} size="sm" variant="dangerSecondary">{t("common.archive")}</Button></div></div>}
            </div>)}</div>}
      </div>
    </Overlay>
    {archive ? <RecordArchiveDialog description={text("This category will leave the suggestions list. Existing items keep their classification.", "Esta categoria sairá da lista de sugestões. Os itens existentes mantêm sua classificação.")} name={archive.name} onClose={() => setArchive(null)} onConfirm={async () => { await mutate(async () => { await erpRequest(`/erp/item-categories/${encodeURIComponent(archive.id)}`, { method: "DELETE", csrf: true, workspaceId }); setArchive(null); }); }} title={text("Archive category", "Arquivar categoria")} /> : null}
  </>;
}
