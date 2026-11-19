import { fetchJson, getLocale, t, workspaceAdminRequest } from "@scalyns/sdk";
import { Alert, Badge, Button, Card, EmptyState, Field, Input, LoadingState, PageHeader, Select, Tabs, Textarea, WorkspaceAdminPanel } from "@scalyns/ui";
import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { navigateCrmPage } from "../navigation-events";
import { crmText as text, useCrmLocale } from "../use-crm-locale";

type SettingsTab = "general" | "access" | "pipelines" | "fields" | "integrations";
type FieldEntity = "contact" | "organization" | "lead";
interface WorkspaceSummary { id: string; name: string; slug: string }
interface PipelineRecord { id: string; name: string; description?: string | null; color?: string | null; isDefault?: boolean }
interface FieldRecord { id: string; key: string; label: string; dataType: string; description?: string | null; isRequired?: boolean; isSystem?: boolean; options?: unknown }
interface SettingsProps { isAdmin: boolean; membershipId: string; roleKey?: string; onWorkspaceUpdated?: () => void; workspace: WorkspaceSummary; workspaceId: string }
const fieldTypes = ["text", "textarea", "number", "currency", "boolean", "date", "datetime", "select", "multi_select", "email", "phone", "url"];

/** The inner component (and all its effects) exists only after the canonical guard. */
export function SettingsPage(props: SettingsProps) {
  useCrmLocale();
  if (props.isAdmin !== true) return <EmptyState title={text("Administrator access required", "Acesso administrativo necessário")} />;
  return <AdminSettingsPage {...props} />;
}

function AdminSettingsPage(props: SettingsProps) {
  const [tab, setTab] = useState<SettingsTab>("general");
  const tabs: Array<{ value: SettingsTab; label: string }> = [
    { value: "general", label: text("General", "Geral") },
    { value: "access", label: text("Members & access", "Membros e acessos") },
    { value: "pipelines", label: text("Pipelines", "Pipelines") },
    { value: "fields", label: text("Fields", "Campos") },
    { value: "integrations", label: t("nav.connectors") },
  ];
  return <div className="space-y-5">
    <PageHeader eyebrow={t("nav.section.administration")} title={text("Workspace settings", "Configurações do workspace")} description={text("Manage workspace access, teams and shared configuration. Only owners and administrators have access.", "Gerencie acessos, times e configurações compartilhadas. Acesso exclusivo de proprietários e administradores.")} />
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-surface-border bg-surface-panel px-4 py-3 text-sm">
      <div><span className="font-semibold">{t("nav.preferences")}</span><p className="text-xs text-text-muted">{text("Your language and calendar belong to your own account.", "Seu idioma e sua agenda pertencem à sua própria conta.")}</p></div>
      <Button size="sm" onClick={() => navigateCrmPage("preferences", { workspaceId: props.workspaceId })}>{text("Open my preferences", "Abrir minhas preferências")}</Button>
    </div>
    <Tabs value={tab} items={tabs} onChange={setTab} />
    {tab === "general" ? <GeneralSettings {...props} /> : null}
    {tab === "access" ? <WorkspaceAdminPanel actorMembershipId={props.membershipId} availableApps={[{ key: "crm", label: "CRM" }]} canManage={props.isAdmin} isOwner={props.roleKey === "owner"} locale={getLocale()} onAccessChanged={() => window.location.reload()} request={workspaceAdminRequest} sourceApp="crm" workspaceId={props.workspaceId} /> : null}
    {tab === "pipelines" ? <PipelinesSettings workspaceId={props.workspaceId} /> : null}
    {tab === "fields" ? <FieldsSettings workspaceId={props.workspaceId} /> : null}
    {tab === "integrations" ? <Card title={t("nav.connectors")} description={text("Manage each account and its rules on the integrations page.", "Gerencie cada conta e suas regras na página de integrações.")}><div className="flex flex-wrap gap-3"><Button variant="primary" onClick={() => navigateCrmPage("connectors", { workspaceId: props.workspaceId })}>{t("nav.connectors")}</Button><Button onClick={() => navigateCrmPage("automations", { workspaceId: props.workspaceId })}>{t("nav.workflows")}</Button></div></Card> : null}
  </div>;
}

function GeneralSettings(props: SettingsProps) {
  const action = useAdminAction(props.workspaceId);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (await action.run(`/workspaces/${props.workspaceId}`, "PATCH", { name: value(form, "name"), slug: value(form, "slug") })) props.onWorkspaceUpdated?.();
  }
  return <Card title={text("Workspace profile", "Perfil do workspace")} description={text("Shared name and public identifier.", "Nome compartilhado e identificador público.")}>
    <ActionFeedback action={action} />
    <form onSubmit={(event) => void save(event)}><fieldset className="grid gap-4 md:grid-cols-2" disabled={action.busy}>
      <Field label={t("common.name")}><Input defaultValue={props.workspace.name} name="name" required /></Field>
      <Field label="Slug"><Input defaultValue={props.workspace.slug} name="slug" pattern="[a-z0-9]+(?:-[a-z0-9]+)*" required /></Field>
      <div className="md:col-span-2"><SaveButton busy={action.busy} /></div>
    </fieldset></form>
  </Card>;
}

function PipelinesSettings({ workspaceId }: { workspaceId: string }) {
  const query = useAdminQuery<{ pipelines: PipelineRecord[] }>(workspaceId, "/pipelines");
  return <Card title={text("Pipelines", "Pipelines")} description={text("Board configuration is available in Pipeline, including controls for the managers of each board.", "A configuração dos quadros fica na tela Pipeline, incluindo os controles de gestores de cada quadro.")} actions={<Button onClick={() => navigateCrmPage("pipeline", { workspaceId })}>{text("Open pipelines", "Abrir pipelines")}</Button>}>
    <QueryFeedback query={query} /><div className="grid gap-3 md:grid-cols-2">{query.data?.pipelines.map((pipeline) => <div className="rounded-xl border border-surface-border p-4" key={pipeline.id}><div className="flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ backgroundColor: pipeline.color || "#0f172a" }} /><h3 className="font-semibold">{pipeline.name}</h3>{pipeline.isDefault ? <Badge tone="success">{t("common.default")}</Badge> : null}</div>{pipeline.description ? <p className="mt-2 text-sm text-text-muted">{pipeline.description}</p> : null}</div>)}</div>
    {query.data?.pipelines.length === 0 ? <EmptyState title={text("No pipelines yet", "Nenhum pipeline criado")} /> : null}
  </Card>;
}

function FieldsSettings({ workspaceId }: { workspaceId: string }) {
  const [entity, setEntity] = useState<FieldEntity>("contact");
  const [dataType, setDataType] = useState("text");
  const [editing, setEditing] = useState<FieldRecord | null>(null);
  const query = useAdminQuery<{ fields: FieldRecord[] }>(workspaceId, `/fields?entity=${entity}`);
  const action = useAdminAction(workspaceId);
  const needsOptions = dataType === "select" || dataType === "multi_select";
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    const options = value(form, "options").split(/[,\n]/).map((option) => option.trim()).filter(Boolean);
    const payload = { label: value(form, "label"), dataType, isRequired: form.get("isRequired") === "on", description: value(form, "description"), options: needsOptions ? options : [] };
    const result = editing
      ? await action.run(`/fields/${editing.id}`, "PATCH", payload)
      : await action.run("/fields", "POST", { ...payload, entityType: entity, key: value(form, "key") });
    if (result) { setEditing(null); element.reset(); query.reload(); }
  }
  async function remove(field: FieldRecord) {
    if (!confirm(text("Remove this custom field? Existing stored values will remain in records but the field will no longer render.", "Remover este campo personalizado? Os valores armazenados permanecerão nos registros, mas o campo não será mais exibido."))) return;
    if (await action.run(`/fields/${field.id}`, "DELETE")) {
      if (editing?.id === field.id) setEditing(null);
      query.reload();
    }
  }
  function edit(field: FieldRecord) {
    setDataType(field.dataType);
    setEditing(field);
  }
  return <div className="space-y-4"><Field className="max-w-xs" label={text("Entity", "Entidade")}><Select disabled={action.busy} value={entity} onChange={(event) => { setEntity(event.target.value as FieldEntity); setEditing(null); setDataType("text"); }}><option value="contact">{t("common.contact")}</option><option value="organization">{t("common.organization")}</option><option value="lead">{t("common.lead")}</option></Select></Field>
    <div className="grid gap-5 xl:grid-cols-2"><Card title={editing ? text("Edit custom field", "Editar campo personalizado") : text("Create custom field", "Criar campo personalizado")} description={text("System fields are protected by the API. Board-specific fields are configured on the board.", "Campos de sistema são protegidos pela API. Campos específicos de um quadro são configurados no próprio quadro.")}><ActionFeedback action={action} /><form key={editing?.id ?? "new"} onSubmit={(event) => void save(event)}><fieldset className="space-y-3" disabled={action.busy}><Field label={text("Label", "Rótulo")}><Input defaultValue={editing?.label} name="label" required /></Field><Field label={text("Key", "Chave")}><Input defaultValue={editing?.key} disabled={Boolean(editing)} name="key" pattern="[a-zA-Z][a-zA-Z0-9_]*" required /></Field><Field label={t("common.type")}><Select value={dataType} onChange={(event) => setDataType(event.target.value)}>{fieldTypes.map((type) => <option key={type} value={type}>{type}</option>)}</Select></Field>{needsOptions ? <Field label={text("Options (one per line)", "Opções (uma por linha)")}><Textarea defaultValue={Array.isArray(editing?.options) ? editing.options.map(String).join("\n") : ""} name="options" required /></Field> : null}<Field label={t("common.description")}><Input defaultValue={editing?.description ?? ""} name="description" /></Field><label className="flex items-center gap-2 text-sm"><input defaultChecked={editing?.isRequired} name="isRequired" type="checkbox" />{t("common.required")}</label><div className="flex gap-2"><Button variant="primary" disabled={action.busy} type="submit">{action.busy ? t("common.saving") : editing ? t("common.save") : t("common.create")}</Button>{editing ? <Button disabled={action.busy} type="button" onClick={() => { setEditing(null); setDataType("text"); }}>{t("common.cancel")}</Button> : null}</div></fieldset></form></Card>
      <Card title={text("Configured fields", "Campos configurados")}><QueryFeedback query={query} /><div className="space-y-2">{query.data?.fields.map((field) => <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-surface-border p-3" key={field.id}><div><div className="font-medium">{field.label}</div><div className="break-all text-xs text-text-muted">{field.key} · {field.dataType}</div></div><div className="flex items-center gap-2"><Badge tone={field.isSystem ? "warning" : "neutral"}>{field.isSystem ? text("System", "Sistema") : text("Custom", "Personalizado")}</Badge>{!field.isSystem ? <><Button size="sm" onClick={() => edit(field)}>{t("common.edit")}</Button><Button size="sm" variant="dangerSecondary" onClick={() => void remove(field)}>{t("common.remove")}</Button></> : null}</div></div>)}</div>{query.data?.fields.length === 0 ? <EmptyState title={text("No fields for this entity", "Nenhum campo nesta entidade")} /> : null}</Card>
    </div>
  </div>;
}

function useAdminQuery<T>(workspaceId: string, path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(""); setData(null);
    void (async () => {
      try {
        const response = await fetchJson(path, { signal: controller.signal, workspaceId });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(apiError(payload, response.status));
        if (!controller.signal.aborted) setData(payload as T);
      } catch (caught) { if (!controller.signal.aborted) setError(errorMessage(caught)); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [path, revision, workspaceId]);
  return { data, setData, error, loading, reload: () => setRevision((current) => current + 1) };
}

function useAdminAction(workspaceId: string) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [succeeded, setSucceeded] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => { pending.current?.abort(); }, []);
  async function run(path: string, method: string, body?: unknown): Promise<Record<string, unknown> | null> {
    if (pending.current) return null;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true); setError(""); setSucceeded(false);
    try {
      const response = await fetchJson(path, { body, csrf: true, method, signal: controller.signal, workspaceId });
      const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
      if (!response.ok) throw new Error(apiError(payload, response.status));
      if (controller.signal.aborted) return null;
      setSucceeded(true);
      return payload;
    } catch (caught) { if (!controller.signal.aborted) setError(errorMessage(caught)); return null; }
    finally { pending.current = null; if (!controller.signal.aborted) setBusy(false); }
  }
  return { busy, error, succeeded, run };
}

function QueryFeedback({ query }: { query: { loading: boolean; error: string; reload: () => void } }) {
  if (query.error) return <Alert className="mb-4" tone="danger">{query.error}<Button className="ml-3" onClick={query.reload} size="sm">{t("common.refresh")}</Button></Alert>;
  return query.loading ? <LoadingState className="mb-4" label={t("common.loading")} /> : null;
}
function ActionFeedback({ action, success }: { action: { error: string; succeeded: boolean }; success?: ReactNode }) {
  return action.error ? <Alert className="mb-4" tone="danger">{action.error}</Alert> : action.succeeded ? <Alert className="mb-4" tone="success">{success || text("Changes saved.", "Alterações salvas.")}</Alert> : null;
}
function SaveButton({ busy }: { busy: boolean }) { return <Button disabled={busy} type="submit" variant="primary">{busy ? t("common.saving") : t("common.save")}</Button>; }
function value(form: FormData, key: string) { return String(form.get(key) ?? "").trim(); }
function apiError(payload: unknown, status: number) {
  if (status === 403) return text("Access denied. The change was not applied.", "Acesso negado. A alteração não foi aplicada.");
  if (payload && typeof payload === "object") {
    const error = payload as { message?: unknown; error?: unknown };
    if (typeof error.message === "string") return error.message;
    if (typeof error.error === "string") return error.error;
  }
  return t("error.request_failed");
}
function errorMessage(error: unknown) { return error instanceof Error && error.message !== "csrf_token_unavailable" ? error.message : text("Could not complete the request. Check your connection and session.", "Não foi possível concluir a solicitação. Verifique sua conexão e sessão."); }
