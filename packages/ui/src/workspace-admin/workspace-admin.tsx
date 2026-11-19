import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ProductAppKey } from "@scalyns/api-contracts";
import { Alert, Badge, Button, Card, EmptyState, Field, Input, LoadingState, Select, Tabs } from "../primitives";

export type WorkspaceAdminSourceApp = "workspace" | ProductAppKey;
export type WorkspaceAdminRequest = <T>(workspaceId: string, path: string, options?: { method?: "GET" | "POST" | "PATCH" | "DELETE"; body?: unknown; signal?: AbortSignal }) => Promise<T>;

export interface WorkspaceAdminProps {
  actorMembershipId: string;
  availableApps: Array<{ key: ProductAppKey; label: string }>;
  canManage: boolean;
  isOwner: boolean;
  locale: "en" | "pt-BR";
  onAccessChanged?: () => void;
  request: WorkspaceAdminRequest;
  sourceApp: WorkspaceAdminSourceApp;
  workspaceId: string;
}

type Tab = "members" | "invitations" | "teams" | "roles";
type Status = "active" | "invited" | "disabled" | "archived";
type Visibility = "self" | "team" | "workspace";
interface RoleRow { id: string; key: string; name: string; description?: string | null; isSystem?: boolean; permissionIds?: string[] }
interface MembershipRow { appKeys: string[]; membership: { id: string; roleId: string; status: Status; visibilityScope: Visibility }; role: RoleRow; user: { id?: string | null; name?: string | null; email?: string | null } }
interface PermissionRow { id: string; key: string; description?: string | null }
interface TeamRow { id: string; name: string; description?: string | null; archivedAt?: string | null }
interface TeamMemberRow { id: string; membershipId: string; isManager: boolean }
interface PendingInvitation { id: string; email: string; appKeys: string[]; expiresAt: string; roleId: string; sourceApp: string; visibilityScope: Visibility }

/** Shared workspace administration. Product apps inject transport and may restrict invitations to themselves. */
export function WorkspaceAdminPanel(props: WorkspaceAdminProps) {
  const text = (en: string, pt: string) => props.locale === "pt-BR" ? pt : en;
  const [tab, setTab] = useState<Tab>("members");
  if (!props.canManage) return <EmptyState title={text("Administrator access required", "Acesso administrativo necessário")} description={text("Ask a workspace owner or administrator to manage members and access.", "Solicite a um proprietário ou administrador do workspace a gestão de membros e acessos.")} />;
  return <div className="space-y-4">
    <Alert tone="info">{text("Membership and invitations belong to the workspace. Roles define what each person can do in the applications granted to them.", "Membros e convites pertencem ao workspace. Os papéis definem o que cada pessoa pode fazer nos aplicativos concedidos a ela.")}</Alert>
    <Tabs value={tab} onChange={setTab} items={[
      { value: "members", label: text("Members & access", "Membros e acessos") },
      { value: "invitations", label: text("Invitations", "Convites") },
      { value: "teams", label: text("Teams", "Times") },
      { value: "roles", label: text("Roles & permissions", "Papéis e permissões") },
    ]} />
    {tab === "members" ? <Members {...props} text={text} /> : null}
    {tab === "invitations" ? <Invitations {...props} text={text} /> : null}
    {tab === "teams" ? <Teams {...props} text={text} /> : null}
    {tab === "roles" ? <Roles {...props} text={text} /> : null}
  </div>;
}

function Members(props: WorkspaceAdminProps & { text: (en: string, pt: string) => string }) {
  const query = useQuery<{ memberships: MembershipRow[] }>(props, "/memberships");
  const roles = useQuery<{ roles: RoleRow[] }>(props, "/roles");
  return <Card title={props.text("Members & access", "Membros e acessos")} description={props.text("Select the applications each member may open. The role is evaluated only inside those applications.", "Selecione os aplicativos que cada membro pode abrir. O papel é avaliado somente dentro desses aplicativos.")}>
    <Feedback query={query} /><Feedback query={roles} />
    {query.data && roles.data ? <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm">
      <thead className="border-b border-surface-border text-xs text-text-muted"><tr><th className="py-3 pr-3">{props.text("Member", "Membro")}</th><th className="px-2 py-3">{props.text("Role", "Papel")}</th><th className="px-2 py-3">{props.text("Status", "Status")}</th><th className="px-2 py-3">{props.text("Visibility", "Visibilidade")}</th><th className="px-2 py-3">{props.text("Applications", "Aplicativos")}</th></tr></thead>
      <tbody className="divide-y divide-surface-border">{query.data.memberships.map((row) => <MemberRow key={row.membership.id} {...props} roles={roles.data!.roles} row={row} onChanged={(next) => query.setData((current) => current ? { memberships: current.memberships.map((item) => item.membership.id === next.membership.id ? next : item) } : current)} />)}</tbody>
    </table></div> : null}
    {query.data?.memberships.length === 0 ? <EmptyState title={props.text("No members", "Nenhum membro")} /> : null}
  </Card>;
}

function MemberRow(props: WorkspaceAdminProps & { text: (en: string, pt: string) => string; row: MembershipRow; roles: RoleRow[]; onChanged: (row: MembershipRow) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { row } = props;
  const self = row.membership.id === props.actorMembershipId;
  const protectedRow = ["owner", "admin"].includes(row.role.key) && !props.isOwner;
  const scopedApps = props.sourceApp === "workspace" ? props.availableApps : props.availableApps.filter((app) => app.key === props.sourceApp);
  const assignableRoles = props.roles.filter((role) => role.key !== "owner" || props.isOwner || role.id === row.membership.roleId);
  async function update(patch: Partial<Pick<MembershipRow["membership"], "roleId" | "status" | "visibilityScope">>) {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const result = await props.request<{ membership: MembershipRow["membership"] }>(props.workspaceId, `/memberships/${row.membership.id}`, { method: "PATCH", body: patch });
      const membership = result.membership;
      props.onChanged({ ...row, membership, role: props.roles.find((role) => role.id === membership.roleId) ?? row.role });
      if (self) props.onAccessChanged?.();
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }
  async function toggleApp(appKey: ProductAppKey, enabled: boolean) {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const result = await props.request<{ appKeys: string[] }>(props.workspaceId, `/memberships/${row.membership.id}/apps`, { method: "PATCH", body: { grants: { [appKey]: enabled } } });
      props.onChanged({ ...row, appKeys: result.appKeys });
      if (self) props.onAccessChanged?.();
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }
  return <tr className="align-top">
    <td className="py-3 pr-3"><div className="font-medium">{row.user.name || row.user.email || row.membership.id}{self ? <span className="ml-2 text-xs text-text-muted">({props.text("you", "você")})</span> : null}</div><div className="text-xs text-text-muted">{row.user.email}</div>{error ? <div className="mt-2 max-w-xs text-xs text-red-700" role="alert">{error}</div> : null}{busy ? <span className="text-xs text-text-muted" role="status">{props.text("Saving…", "Salvando…")}</span> : null}</td>
    <td className="px-2 py-3"><Select aria-label={props.text("Member role", "Papel do membro")} disabled={busy || protectedRow || self} value={row.membership.roleId} onChange={(event) => void update({ roleId: event.target.value })}>{assignableRoles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}</Select></td>
    <td className="px-2 py-3"><Select aria-label={props.text("Member status", "Status do membro")} disabled={busy || protectedRow || self} value={row.membership.status} onChange={(event) => void update({ status: event.target.value as Status })}>{(["active", "invited", "disabled", "archived"] as Status[]).map((status) => <option key={status} value={status}>{status}</option>)}</Select></td>
    <td className="px-2 py-3"><Select aria-label={props.text("Member visibility", "Visibilidade do membro")} disabled={busy || protectedRow || self} value={row.membership.visibilityScope} onChange={(event) => void update({ visibilityScope: event.target.value as Visibility })}>{(["self", "team", "workspace"] as Visibility[]).map((scope) => <option key={scope} value={scope}>{scope}</option>)}</Select></td>
    <td className="px-2 py-3"><div className="flex flex-wrap gap-2">{scopedApps.map((app) => <label className="flex items-center gap-1.5 rounded-lg border border-surface-border px-2 py-1 text-xs" key={app.key}><input checked={row.appKeys.includes(app.key)} disabled={busy || protectedRow} onChange={(event) => void toggleApp(app.key, event.target.checked)} type="checkbox" />{app.label}</label>)}{scopedApps.length === 0 ? <span className="text-xs text-text-muted">{props.text("No applications enabled", "Nenhum aplicativo habilitado")}</span> : null}</div></td>
  </tr>;
}

function Invitations(props: WorkspaceAdminProps & { text: (en: string, pt: string) => string }) {
  const roles = useQuery<{ roles: RoleRow[] }>(props, "/roles");
  const teams = useQuery<{ teams: TeamRow[] }>(props, "/teams");
  const pending = useQuery<{ invitations: PendingInvitation[] }>(props, `/workspaces/${props.workspaceId}/invitations`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const scopedApps = props.sourceApp === "workspace" ? props.availableApps : props.availableApps.filter((app) => app.key === props.sourceApp);
  const [selectedApps, setSelectedApps] = useState<ProductAppKey[]>(() => scopedApps.map((app) => app.key));
  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget; const data = new FormData(form);
    const path = props.sourceApp === "workspace" ? `/workspaces/${props.workspaceId}/invitations` : `/${props.sourceApp}/workspaces/${props.workspaceId}/invitations`;
    setBusy(true); setError(""); setNotice("");
    try {
      await props.request(props.workspaceId, path, { method: "POST", body: { email: value(data, "email"), roleId: value(data, "roleId"), teamId: value(data, "teamId") || undefined, visibilityScope: value(data, "visibilityScope"), appKeys: props.sourceApp === "workspace" ? selectedApps : undefined } });
      form.reset(); setSelectedApps(scopedApps.map((app) => app.key)); setNotice(props.text("Invitation sent by email.", "Convite enviado por email.")); pending.reload();
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }
  async function revoke(id: string) {
    if (busy) return; setBusy(true); setError("");
    try { await props.request(props.workspaceId, `/workspaces/${props.workspaceId}/invitations/${id}`, { method: "DELETE" }); pending.reload(); }
    catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }
  async function resend(id: string) {
    if (busy) return; setBusy(true); setError("");
    try { await props.request(props.workspaceId, `/workspaces/${props.workspaceId}/invitations/${id}/resend`, { method: "POST" }); setNotice(props.text("Invitation resent.", "Convite reenviado.")); pending.reload(); }
    catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }
  return <div className="grid gap-5 xl:grid-cols-2">
    <Card title={props.text("Invite a member", "Convidar membro")} description={props.sourceApp === "workspace" ? props.text("Choose the applications this person may open in this workspace.", "Escolha os aplicativos que esta pessoa poderá abrir neste workspace.") : props.text(`This invitation grants access only to ${props.sourceApp.toUpperCase()}.`, `Este convite concede acesso somente ao ${props.sourceApp.toUpperCase()}.`)}>
      <Feedback query={roles} /><Feedback query={teams} />
      {error ? <Alert className="mb-3" tone="danger">{error}</Alert> : null}
      {notice ? <Alert className="mb-3" tone="success">{notice}</Alert> : null}
      {roles.data && teams.data ? <form onSubmit={(event) => void invite(event)}><fieldset className="space-y-4" disabled={busy}>
        <Field label={props.text("Email", "E-mail")}><Input autoComplete="email" name="email" required type="email" /></Field>
        <Field label={props.text("Initial role", "Papel inicial")}><Select defaultValue="" name="roleId" required><option disabled value="">{props.text("Select", "Selecione")}</option>{roles.data.roles.filter((role) => role.key !== "owner" || props.isOwner).map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}</Select></Field>
        <Field label={props.text("Initial team (optional)", "Time inicial (opcional)")}><Select name="teamId"><option value="">{props.text("No team", "Sem time")}</option>{teams.data.teams.filter((team) => !team.archivedAt).map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}</Select></Field>
        <Field label={props.text("Initial visibility", "Visibilidade inicial")}><Select defaultValue="self" name="visibilityScope"><option value="self">Self</option><option value="team">Team</option><option value="workspace">Workspace</option></Select></Field>
        {props.sourceApp === "workspace" ? <fieldset className="space-y-2"><legend className="text-sm font-medium">{props.text("Applications", "Aplicativos")}</legend>{props.availableApps.map((app) => <label className="flex items-center gap-2 text-sm" key={app.key}><input checked={selectedApps.includes(app.key)} onChange={(event) => setSelectedApps((current) => event.target.checked ? [...current, app.key] : current.filter((key) => key !== app.key))} type="checkbox" />{app.label}</label>)}{props.availableApps.length === 0 ? <p className="text-xs text-text-muted">{props.text("No application is enabled in this workspace.", "Nenhum aplicativo está habilitado neste workspace.")}</p> : null}</fieldset> : <p className="text-sm text-text-muted">{props.text(`Access granted: ${scopedApps.map((app) => app.label).join(", ") || props.sourceApp.toUpperCase()}`, `Acesso concedido: ${scopedApps.map((app) => app.label).join(", ") || props.sourceApp.toUpperCase()}`)}</p>}
        <Button disabled={busy || (props.sourceApp === "workspace" && selectedApps.length === 0)} type="submit" variant="primary">{busy ? props.text("Sending…", "Enviando…") : props.text("Send invitation", "Enviar convite")}</Button>
      </fieldset></form> : null}
    </Card>
    <Card title={props.text("Pending invitations", "Convites pendentes")}>
      <Feedback query={pending} />
      {pending.data?.invitations.length ? <ul className="space-y-2">{pending.data.invitations.map((invitation) => <li className="rounded-lg border border-surface-border p-3" key={invitation.id}>
        <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><div className="truncate font-medium">{invitation.email}</div><div className="text-xs text-text-muted">{new Date(invitation.expiresAt).toLocaleString()} · {invitation.appKeys.join(", ").toUpperCase()}</div></div><div className="flex gap-2"><Button disabled={busy} onClick={() => void resend(invitation.id)} size="sm">{props.text("Resend", "Reenviar")}</Button><Button disabled={busy} onClick={() => void revoke(invitation.id)} size="sm" variant="dangerSecondary">{props.text("Revoke", "Revogar")}</Button></div></div>
      </li>)}</ul> : pending.data ? <p className="text-sm text-text-muted">{props.text("No pending invitations.", "Nenhum convite pendente.")}</p> : null}
    </Card>
  </div>;
}

function Teams(props: WorkspaceAdminProps & { text: (en: string, pt: string) => string }) {
  const teams = useQuery<{ teams: TeamRow[] }>(props, "/teams");
  const members = useQuery<{ memberships: MembershipRow[] }>(props, "/memberships");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return;
    const form = event.currentTarget; const data = new FormData(form);
    setBusy(true); setError("");
    try { await props.request(props.workspaceId, "/teams", { method: "POST", body: { name: value(data, "name"), description: value(data, "description") || undefined } }); form.reset(); teams.reload(); }
    catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }
  return <div className="space-y-5">
    <Card title={props.text("Create team", "Criar time")}><form onSubmit={(event) => void create(event)}><fieldset className="grid gap-3 md:grid-cols-[1fr_2fr_auto]" disabled={busy}><Field label={props.text("Name", "Nome")}><Input name="name" required /></Field><Field label={props.text("Description", "Descrição")}><Input name="description" /></Field><div className="flex items-end"><Button type="submit" variant="primary">{props.text("Create", "Criar")}</Button></div></fieldset></form>{error ? <Alert className="mt-3" tone="danger">{error}</Alert> : null}</Card>
    <Feedback query={teams} /><Feedback query={members} />
    {teams.data?.teams.filter((team) => !team.archivedAt).map((team) => <TeamCard key={team.id} {...props} activeMembers={members.data?.memberships.filter((row) => row.membership.status === "active") ?? []} onArchived={teams.reload} team={team} />)}
    {teams.data && teams.data.teams.filter((team) => !team.archivedAt).length === 0 ? <EmptyState title={props.text("No teams yet", "Nenhum time criado")} /> : null}
  </div>;
}

function TeamCard(props: WorkspaceAdminProps & { text: (en: string, pt: string) => string; activeMembers: MembershipRow[]; onArchived: () => void; team: TeamRow }) {
  const roster = useQuery<{ teamMembers: TeamMemberRow[] }>(props, `/teams/${props.team.id}/members`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const names = new Map(props.activeMembers.map((row) => [row.membership.id, row.user.name || row.user.email || row.membership.id]));
  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return;
    const form = event.currentTarget; const data = new FormData(form);
    setBusy(true); setError("");
    try { await props.request(props.workspaceId, `/teams/${props.team.id}/members`, { method: "POST", body: { membershipId: value(data, "membershipId"), isManager: value(data, "isManager") === "true" } }); form.reset(); roster.reload(); }
    catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }
  async function remove(membershipId: string) {
    if (busy) return; setBusy(true); setError("");
    try { await props.request(props.workspaceId, `/teams/${props.team.id}/members/${membershipId}`, { method: "DELETE" }); roster.reload(); }
    catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }
  async function archive() {
    if (busy) return; setBusy(true); setError("");
    try { await props.request(props.workspaceId, `/teams/${props.team.id}`, { method: "DELETE" }); props.onArchived(); }
    catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }
  return <Card title={props.team.name} description={props.team.description || undefined} actions={<Button disabled={busy} onClick={() => void archive()} size="sm" variant="dangerSecondary">{props.text("Archive", "Arquivar")}</Button>}>
    <Feedback query={roster} />
    {roster.data?.teamMembers.length ? <ul className="mb-4 space-y-2">{roster.data.teamMembers.map((member) => <li className="flex items-center justify-between gap-2 rounded-lg border border-surface-border px-3 py-2 text-sm" key={member.id}><span>{names.get(member.membershipId) ?? member.membershipId} {member.isManager ? <Badge tone="info">{props.text("Manager", "Gestor")}</Badge> : null}</span><Button disabled={busy} onClick={() => void remove(member.membershipId)} size="sm">{props.text("Remove", "Remover")}</Button></li>)}</ul> : <p className="mb-4 text-sm text-text-muted">{props.text("No members in this team.", "Nenhum participante neste time.")}</p>}
    {error ? <Alert className="mb-3" tone="danger">{error}</Alert> : null}
    <form onSubmit={(event) => void add(event)}><fieldset className="grid gap-3 md:grid-cols-[1fr_180px_auto]" disabled={busy}><Field label={props.text("Add or update member", "Adicionar ou atualizar membro")}><Select defaultValue="" name="membershipId" required><option disabled value="">{props.text("Select", "Selecione")}</option>{props.activeMembers.map((row) => <option key={row.membership.id} value={row.membership.id}>{row.user.name || row.user.email || row.membership.id}</option>)}</Select></Field><Field label={props.text("Team role", "Papel no time")}><Select name="isManager"><option value="false">{props.text("Member", "Membro")}</option><option value="true">{props.text("Manager", "Gestor")}</option></Select></Field><div className="flex items-end"><Button type="submit" variant="primary">{props.text("Save", "Salvar")}</Button></div></fieldset></form>
  </Card>;
}

function Roles(props: WorkspaceAdminProps & { text: (en: string, pt: string) => string }) {
  const roles = useQuery<{ roles: RoleRow[] }>(props, "/roles");
  const catalog = useQuery<{ permissions: PermissionRow[] }>(props, "/permissions");
  const [selectedId, setSelectedId] = useState("");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const selected = roles.data?.roles.find((role) => role.id === selectedId) ?? roles.data?.roles[0];
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return;
    const form = event.currentTarget; const data = new FormData(form);
    setBusy(true); setError("");
    try { const result = await props.request<{ role: RoleRow }>(props.workspaceId, "/roles", { method: "POST", body: { name: value(data, "name"), key: value(data, "key"), description: value(data, "description") || undefined, permissionIds: [] } }); form.reset(); roles.reload(); setSelectedId(result.role.id); }
    catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }
  async function toggle(role: RoleRow, permissionId: string) {
    if (busy) return;
    const next = new Set(role.permissionIds ?? []); if (next.has(permissionId)) next.delete(permissionId); else next.add(permissionId);
    const permissionIds = [...next];
    setBusy(true); setError("");
    try { await props.request(props.workspaceId, `/roles/${role.id}`, { method: "PATCH", body: { permissionIds } }); roles.setData((current) => current ? { roles: current.roles.map((item) => item.id === role.id ? { ...item, permissionIds } : item) } : current); }
    catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }
  const visiblePermissions = catalog.data?.permissions.filter((permission) => !permission.key.startsWith("app.access.") && `${permission.key} ${permission.description ?? ""}`.toLowerCase().includes(search.toLowerCase())) ?? [];
  return <div className="space-y-5">
    <Alert tone="info">{props.text("Roles define capabilities inside the applications granted to each member. Application access is managed in Members & access.", "Os papéis definem capacidades dentro dos aplicativos concedidos a cada membro. O acesso aos aplicativos é gerenciado em Membros e acessos.")}</Alert>
    <Card title={props.text("Create custom role", "Criar papel personalizado")}><form onSubmit={(event) => void create(event)}><fieldset className="grid gap-3 md:grid-cols-[1fr_1fr_2fr_auto]" disabled={busy}><Field label={props.text("Name", "Nome")}><Input name="name" required /></Field><Field label={props.text("Key", "Chave")}><Input name="key" pattern="[a-z][a-z0-9_]*" required /></Field><Field label={props.text("Description", "Descrição")}><Input name="description" /></Field><div className="flex items-end"><Button type="submit" variant="primary">{props.text("Create", "Criar")}</Button></div></fieldset></form></Card>
    {error ? <Alert tone="danger">{error}</Alert> : null}
    <Feedback query={roles} /><Feedback query={catalog} />
    {roles.data && catalog.data && selected ? <Card title={props.text("Role permissions", "Permissões do papel")} description={props.text("The owner role is protected. Changes apply only after API confirmation.", "O papel de proprietário é protegido. As alterações só são aplicadas após confirmação da API.")}>
      <div className="mb-4 grid gap-3 md:grid-cols-2"><Field label={props.text("Role", "Papel")}><Select disabled={busy} value={selected.id} onChange={(event) => setSelectedId(event.target.value)}>{roles.data.roles.map((role) => <option key={role.id} value={role.id}>{role.name} ({role.key})</option>)}</Select></Field><Field label={props.text("Search", "Buscar")}><Input value={search} onChange={(event) => setSearch(event.target.value)} /></Field></div>
      <div className="max-h-[60dvh] space-y-2 overflow-y-auto rounded-lg border border-surface-border p-3">{visiblePermissions.map((permission) => <label className="flex items-start gap-3 rounded-lg p-2 hover:bg-surface-canvas" key={permission.id}><input checked={(selected.permissionIds ?? []).includes(permission.id)} className="mt-1 h-4 w-4 shrink-0" disabled={selected.key === "owner" || busy} onChange={() => void toggle(selected, permission.id)} type="checkbox" /><span className="min-w-0"><span className="block break-all text-sm font-medium">{permission.key}</span>{permission.description ? <span className="block text-xs text-text-muted">{permission.description}</span> : null}</span></label>)}</div>
    </Card> : null}
  </div>;
}

function Feedback({ query }: { query: { error: string; loading: boolean; reload: () => void } }) {
  if (query.error) return <Alert className="mb-4" tone="danger">{query.error}<Button className="ml-3" onClick={query.reload} size="sm">Retry</Button></Alert>;
  return query.loading ? <LoadingState className="mb-4" /> : null;
}

function useQuery<T>(props: WorkspaceAdminProps, path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const request = useRef(props.request);
  request.current = props.request;
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(""); setData(null);
    void (async () => {
      try {
        const payload = await request.current<T>(props.workspaceId, path, { signal: controller.signal });
        if (!controller.signal.aborted) setData(payload);
      } catch (failure) { if (!controller.signal.aborted) setError(errorText(failure)); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [path, props.workspaceId, revision]);
  return { data, setData, error, loading, reload: () => setRevision((current) => current + 1) };
}

function errorText(error: unknown) {
  return error instanceof Error && error.message ? error.message : "request_failed";
}

function value(form: FormData, key: string) {
  return String(form.get(key) ?? "").trim();
}

export function workspaceAdminError(error: unknown): string {
  return errorText(error);
}
