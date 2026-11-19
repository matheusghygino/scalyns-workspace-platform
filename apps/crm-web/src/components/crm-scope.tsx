import { apiBaseUrl, fetchJson } from "@scalyns/sdk";
import { useEffect, useState } from "react";

export type CrmVisibility = "workspace" | "team" | "personal";
export interface CrmScope { visibility: CrmVisibility; teamId: string; ownerMembershipId: string; legacyAccess?: boolean }
export interface CrmContext { membershipId: string; roleKey: string; isAdmin: boolean; teams: Array<{ id: string; name: string; isManager: boolean }>; permissions: string[] }
export interface CrmMember { id: string; userId: string; userName: string | null; userEmail: string | null; status: "active"; teamIds?: string[]; isAdmin?: boolean }
export interface CrmContainer { id: string; name: string; visibility?: CrmVisibility; teamId?: string | null; ownerMembershipId?: string | null; canManage?: boolean; legacyAccess?: boolean }

export function crmError(payload: unknown): string {
  if (payload && typeof payload === "object") {
    const value = payload as { error?: unknown; message?: unknown };
    if (typeof value.message === "string") return value.message;
    if (typeof value.error === "string") return value.error;
  }
  return "Não foi possível concluir a solicitação.";
}

// The SDK does not expose AbortSignal. Keep cancellable reads local to these CRM screens.
export async function crmGet<T>(path: string, workspaceId: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${apiBaseUrl}${path}`, { credentials: "include", headers: { "x-workspace-id": workspaceId }, signal });
  const payload = await response.json();
  if (!response.ok) throw new Error(crmError(payload));
  return payload as T;
}

export async function crmWrite<T>(path: string, workspaceId: string, method: string, body?: unknown): Promise<T> {
  const response = await fetchJson(path, { body, csrf: true, method, workspaceId });
  const payload = response.status === 204 ? {} : await response.json();
  if (!response.ok) throw new Error(crmError(payload));
  return payload as T;
}

const referenceCache = new Map<string, { expires: number; promise: Promise<unknown> }>();
export function cachedCrmGet<T>(path: string, workspaceId: string): Promise<T> {
  const key = `${workspaceId}:${path}`;
  const cached = referenceCache.get(key);
  if (cached && cached.expires > Date.now()) return cached.promise as Promise<T>;
  const promise = crmGet<T>(path, workspaceId).catch((error: unknown) => { referenceCache.delete(key); throw error; });
  referenceCache.set(key, { expires: Date.now() + 60_000, promise });
  return promise;
}

export function useCrmContext(workspaceId: string) {
  const [context, setContext] = useState<CrmContext | null>(null);
  const [directory, setDirectory] = useState<CrmMember[]>([]);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setContext(null); setDirectory([]); setError("");
    void Promise.all([
      cachedCrmGet<CrmContext>("/crm/context", workspaceId),
      cachedCrmGet<{ memberships: CrmMember[] }>("/crm/directory", workspaceId),
    ]).then(([next, members]) => { if (active) { setContext(next); setDirectory(members.memberships.filter((member) => member.status === "active")); } }).catch((caught: unknown) => { if (active) setError(errorMessage(caught)); });
    return () => { active = false; };
  }, [workspaceId, retry]);
  return { context, directory, error, retry: () => setRetry((value) => value + 1) };
}

export function errorMessage(error: unknown) { return error instanceof Error ? error.message : "Não foi possível concluir a solicitação."; }

/** Readable text color for solid colored chips (tags/categories), theme independent. */
export function chipTextColor(hex: string): string {
  const clean = (hex || "").replace("#", "");
  const full = clean.length === 3 ? clean.split("").map((char) => char + char).join("") : clean;
  const value = Number.parseInt(full.slice(0, 6), 16);
  if (!Number.isFinite(value)) return "#ffffff";
  const r = (value >> 16) & 255;
  const g = (value >> 8) & 255;
  const b = value & 255;
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62 ? "#0b1020" : "#ffffff";
}
export function isAbort(error: unknown) { return error instanceof DOMException && error.name === "AbortError"; }

export function useDebouncedValue<T>(value: T, delay = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => { const timer = window.setTimeout(() => setDebounced(value), delay); return () => window.clearTimeout(timer); }, [value, delay]);
  return debounced;
}

export function scopeQuery(scope: CrmScope, context: CrmContext) {
  const query = new URLSearchParams({ visibility: scope.visibility });
  if (scope.visibility === "team" && scope.teamId) query.set("teamId", scope.teamId);
  if (scope.visibility === "personal") {
    const owner = context.isAdmin ? scope.ownerMembershipId : context.membershipId;
    if (owner) query.set("ownerMembershipId", owner);
  }
  return query.toString();
}

export function canCreateInScope(scope: CrmScope, context: CrmContext) {
  if (context.roleKey === "viewer") return false;
  if (scope.visibility === "workspace") return context.isAdmin;
  if (scope.visibility === "team") return !!scope.teamId && (context.isAdmin || context.teams.some((team) => team.id === scope.teamId && team.isManager));
  return context.isAdmin || !scope.ownerMembershipId || scope.ownerMembershipId === context.membershipId;
}

export function defaultCreateScope(scope: CrmScope, context: CrmContext): CrmScope {
  if (canCreateInScope(scope, context)) return { ...scope, ownerMembershipId: scope.ownerMembershipId || context.membershipId };
  return { visibility: "personal", teamId: "", ownerMembershipId: context.membershipId };
}

export function containerScope(container: CrmContainer, context: CrmContext): CrmScope {
  return { visibility: container.visibility ?? "personal", teamId: container.teamId ?? "", ownerMembershipId: container.ownerMembershipId ?? context.membershipId };
}

export function scopePayload(scope: CrmScope, context: CrmContext) {
  return { visibility: scope.visibility, teamId: scope.visibility === "team" ? scope.teamId : null, ownerMembershipId: scope.visibility === "personal" ? scope.ownerMembershipId || context.membershipId : null };
}

export function hasCrmPermission(context: CrmContext | null, entity: string, action: string, record?: { ownerMembershipId?: string | null; createdByMembershipId?: string | null }, container?: CrmContainer) {
  if (!context) return false;
  if (context.isAdmin) return true;
  const prefix = `${entity}.${action}.`;
  if (context.permissions.includes(`${prefix}workspace`)) return true;
  if (container?.visibility === "team" && context.teams.some((team) => team.id === container.teamId) && context.permissions.includes(`${prefix}team`)) return true;
  return !!record && (record.ownerMembershipId === context.membershipId || record.createdByMembershipId === context.membershipId || (container?.visibility === "personal" && container.ownerMembershipId === context.membershipId)) && context.permissions.includes(`${prefix}self`);
}

// Directory scope metadata is optional during rollout. Never suggest an unverified
// team/personal assignee; the server remains authoritative for assignment access.
export function eligibleAssignees(members: CrmMember[], container: CrmContainer | CrmScope, context: CrmContext) {
  if (container.legacyAccess) return members;
  if (container.visibility === "workspace") return members;
  return members.filter((member) => {
    if (member.isAdmin || (member.id === context.membershipId && context.isAdmin)) return true;
    if (container.visibility === "personal") return member.id === (container.ownerMembershipId || context.membershipId);
    return !!container.teamId && (member.teamIds?.includes(container.teamId) || (member.id === context.membershipId && context.teams.some((team) => team.id === container.teamId)));
  });
}

export function memberLabel(member: CrmMember) { return member.userName || member.userEmail || member.id; }

export function ScopeSelector(props: { context: CrmContext; directory: CrmMember[]; value: CrmScope; onChange: (value: CrmScope) => void; assignedToMe?: boolean; onAssignedToMeChange?: (value: boolean) => void }) {
  const { context, value } = props;
  return <section aria-label="Público do CRM" className="flex flex-wrap items-end gap-3 rounded-panel border border-surface-border bg-surface-panel p-3">
    <div className="flex rounded-lg bg-surface-panel-muted p-1" aria-label="Visibilidade">
      {([["workspace", "Geral"], ["team", "Times"], ["personal", "Pessoal"]] as const).map(([visibility, label]) => <button key={visibility} type="button" aria-pressed={value.visibility === visibility} className={`rounded-md px-3 py-2 text-sm ${value.visibility === visibility ? "bg-surface-panel font-semibold shadow-sm" : "text-text-muted"}`} onClick={() => props.onChange({ visibility, teamId: value.teamId || context.teams[0]?.id || "", ownerMembershipId: value.ownerMembershipId || context.membershipId })}>{label}</button>)}
    </div>
    {value.visibility === "team" ? <label className="min-w-40 text-xs font-medium">Time<select aria-label="Time" className="mt-1 block w-full rounded-lg border bg-surface-panel px-3 py-2 text-sm" value={value.teamId} onChange={(event) => props.onChange({ ...value, teamId: event.target.value })}><option value="">Selecione um time</option>{context.teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}</select></label> : null}
    {value.visibility === "personal" && context.isAdmin ? <label className="min-w-52 text-xs font-medium text-amber-800">Visão administrativa — pessoais de<select className="mt-1 block w-full rounded-lg border bg-surface-panel px-3 py-2 text-sm text-text-primary" value={value.ownerMembershipId} onChange={(event) => props.onChange({ ...value, ownerMembershipId: event.target.value })}><option value="">Todos os membros (administração)</option>{context.membershipId && !props.directory.some((member) => member.id === context.membershipId) ? <option value={context.membershipId}>Você</option> : null}{props.directory.map((member) => <option key={member.id} value={member.id}>{memberLabel(member)}{member.id === context.membershipId ? " (você)" : ""}</option>)}</select></label> : null}
    {props.onAssignedToMeChange ? <label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" checked={props.assignedToMe ?? false} onChange={(event) => props.onAssignedToMeChange?.(event.target.checked)} />Atribuído a mim</label> : null}
    {value.visibility === "personal" ? <p className="w-full text-xs text-text-muted">Visível para você e administradores{context.isAdmin && value.ownerMembershipId !== context.membershipId ? " — você está na visão administrativa." : "."}</p> : null}
  </section>;
}

export function ContainerScopeFields(props: { context: CrmContext; directory: CrmMember[]; value: CrmScope; onChange: (scope: CrmScope) => void }) {
  const { value, context } = props;
  return <fieldset className="space-y-3 rounded-xl border border-surface-border p-4"><legend className="px-1 text-sm font-semibold">Público e acesso herdado pelos cards</legend>
    <label className="block text-sm">Público<select className="mt-1 block w-full rounded-lg border bg-surface-panel p-2" value={value.visibility} onChange={(event) => props.onChange({ ...value, visibility: event.target.value as CrmVisibility, teamId: value.teamId || context.teams.find((team) => context.isAdmin || team.isManager)?.id || "" })}>{context.isAdmin ? <option value="workspace">Geral — workspace</option> : null}{context.teams.some((team) => context.isAdmin || team.isManager) ? <option value="team">Time</option> : null}<option value="personal">Pessoal</option></select></label>
    {value.visibility === "team" ? <label className="block text-sm">Time<select className="mt-1 block w-full rounded-lg border bg-surface-panel p-2" required value={value.teamId} onChange={(event) => props.onChange({ ...value, teamId: event.target.value })}><option value="">Selecione</option>{context.teams.filter((team) => context.isAdmin || team.isManager).map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}</select></label> : null}
    {value.visibility === "personal" && context.isAdmin ? <label className="block text-sm">Titular<select className="mt-1 block w-full rounded-lg border bg-surface-panel p-2" required value={value.ownerMembershipId} onChange={(event) => props.onChange({ ...value, ownerMembershipId: event.target.value })}><option value={context.membershipId}>Você</option>{props.directory.filter((member) => member.id !== context.membershipId).map((member) => <option key={member.id} value={member.id}>{memberLabel(member)}</option>)}</select></label> : null}
    <p className="text-xs text-text-muted">{value.visibility === "personal" ? "Visível para você e administradores" : "Leads/solicitações, notas e anexos herdam o acesso deste público. O responsável precisa ter acesso."}</p>
  </fieldset>;
}

export function ContainerAccessInfo(props: { container: CrmContainer; isAdmin: boolean; onClassify?: () => void }) {
  if (props.container.legacyAccess) return <div role="status" className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><span>Acesso legado: permissões individuais antigas continuam em vigor. Este quadro ainda não adotou a herança do público indicado.</span>{props.isAdmin && props.onClassify ? <button type="button" className="rounded-lg border border-amber-400 px-3 py-2 font-semibold" onClick={props.onClassify}>Classificar público e adotar herança</button> : null}</div>;
  return props.container.visibility === "personal" ? <p className="text-sm text-text-muted">Visível para você e administradores</p> : null;
}
