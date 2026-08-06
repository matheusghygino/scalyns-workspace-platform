import { fetchJson, t } from "@scalyns/sdk";
import { FormEvent, useEffect, useState } from "react";

type SettingsTab =
  | "general"
  | "users"
  | "teams"
  | "roles"
  | "visibility"
  | "pipelines"
  | "fields"
  | "integrations";
type VisibilityScope = "self" | "team" | "workspace";
type MembershipStatus = "active" | "invited" | "disabled" | "archived";
type FieldEntity = "contact" | "organization" | "lead";

interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
}
interface UserSummary {
  email?: string | null;
  id?: string | null;
  name?: string | null;
  status?: string | null;
}
interface MembershipRecord {
  id: string;
  roleId: string;
  status: MembershipStatus;
  visibilityScope: VisibilityScope;
}
interface MembershipRow {
  membership: MembershipRecord;
  role: RoleRecord;
  user: UserSummary;
}
interface RoleRecord {
  description?: string | null;
  id: string;
  isSystem?: boolean;
  key: string;
  name: string;
  permissionIds?: string[];
}
interface PermissionRecord {
  description?: string | null;
  id: string;
  key: string;
}
interface TeamRecord {
  archivedAt?: string | null;
  description?: string | null;
  id: string;
  name: string;
}
interface PipelineRecord {
  color?: string | null;
  description?: string | null;
  id: string;
  isDefault?: boolean;
  name: string;
}
interface FieldRecord {
  dataType: string;
  description?: string | null;
  entityType?: FieldEntity;
  id: string;
  isRequired?: boolean;
  isSystem?: boolean;
  key: string;
  label: string;
  order?: number;
}

const tabs: Array<{ id: SettingsTab; label: string }> = [
  { id: "general", label: "Geral" },
  { id: "users", label: "Usuarios" },
  { id: "teams", label: "Times" },
  { id: "roles", label: "Roles" },
  { id: "visibility", label: "Visibilidade" },
  { id: "pipelines", label: "Pipelines" },
  { id: "fields", label: "Campos" },
  { id: "integrations", label: "Integracoes" },
];
const visibilityScopes: VisibilityScope[] = ["self", "team", "workspace"];
const membershipStatuses: MembershipStatus[] = ["active", "invited", "disabled", "archived"];
const fieldEntities: FieldEntity[] = ["contact", "organization", "lead"];
const fieldTypes = [
  "text",
  "textarea",
  "number",
  "currency",
  "boolean",
  "date",
  "datetime",
  "select",
  "multi_select",
  "email",
  "phone",
  "url",
];
const inputClass =
  "w-full rounded-2xl border border-surface-border bg-slate-50 px-4 py-3 text-sm outline-none focus:border-slate-400 focus:bg-white";
const primaryButtonClass =
  "rounded-2xl bg-slate-950 px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-slate-800";
const secondaryButtonClass =
  "rounded-2xl border border-surface-border px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50";

export function SettingsPage(props: {
  onWorkspaceUpdated?: () => void;
  workspace: WorkspaceSummary;
  workspaceId: string;
}) {
  const [tab, setTab] = useState<SettingsTab>("general");
  const [workspaceName, setWorkspaceName] = useState(props.workspace.name);
  const [workspaceSlug, setWorkspaceSlug] = useState(props.workspace.slug);
  const [memberships, setMemberships] = useState<MembershipRow[]>([]);
  const [roles, setRoles] = useState<RoleRecord[]>([]);
  const [permissions, setPermissions] = useState<PermissionRecord[]>([]);
  const [teams, setTeams] = useState<TeamRecord[]>([]);
  const [pipelines, setPipelines] = useState<PipelineRecord[]>([]);
  const [fields, setFields] = useState<FieldRecord[]>([]);
  const [fieldEntity, setFieldEntity] = useState<FieldEntity>("contact");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    setWorkspaceName(props.workspace.name);
    setWorkspaceSlug(props.workspace.slug);
  }, [props.workspace.id, props.workspace.name, props.workspace.slug]);
  useEffect(() => {
    void loadAll();
  }, [props.workspaceId]);
  useEffect(() => {
    void loadFields(fieldEntity);
  }, [fieldEntity, props.workspaceId]);

  async function loadAll() {
    if (!props.workspaceId) return;
    setLoading(true);
    setError("");
    try {
      const [
        membershipsResponse,
        rolesResponse,
        permissionsResponse,
        teamsResponse,
        pipelinesResponse,
      ] = await Promise.all([
        fetchJson("/memberships", { workspaceId: props.workspaceId }),
        fetchJson("/roles", { workspaceId: props.workspaceId }),
        fetchJson("/permissions", { workspaceId: props.workspaceId }),
        fetchJson("/teams", { workspaceId: props.workspaceId }),
        fetchJson("/pipelines", { workspaceId: props.workspaceId }),
      ]);
      await applyJson(membershipsResponse, (payload) => setMemberships(arrayValue<MembershipRow>(payload.memberships)));
      await applyJson(rolesResponse, (payload) => setRoles(arrayValue<RoleRecord>(payload.roles)));
      await applyJson(permissionsResponse, (payload) => setPermissions(arrayValue<PermissionRecord>(payload.permissions)));
      await applyJson(teamsResponse, (payload) =>
        setTeams(arrayValue<TeamRecord>(payload.teams).filter((team) => !team.archivedAt)),
      );
      await applyJson(pipelinesResponse, (payload) => setPipelines(arrayValue<PipelineRecord>(payload.pipelines)));
      await loadFields(fieldEntity);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setLoading(false);
    }
  }

  async function loadFields(entity: FieldEntity) {
    const response = await fetchJson(`/fields?entity=${entity}`, {
      workspaceId: props.workspaceId,
    });
    if (response.ok)
      setFields(
        ((await response.json()).fields ?? []).map((field: FieldRecord) => ({
          ...field,
          entityType: entity,
        })),
      );
  }

  async function applyJson(response: Response, apply: (payload: Record<string, unknown>) => void) {
    const payload = await response.json();
    if (!response.ok) throw new Error(getApiErrorMessage(payload));
    apply(payload);
  }

  async function saveWorkspace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await request(
      `/workspaces/${props.workspaceId}`,
      "PATCH",
      { name: workspaceName.trim(), slug: workspaceSlug.trim() },
      "Workspace atualizado",
    );
    props.onWorkspaceUpdated?.();
  }

  async function inviteUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const payload = {
      email: value(form, "email"),
      roleId: value(form, "roleId"),
      teamId: value(form, "teamId") || undefined,
      visibilityScope: value(form, "visibilityScope") || "self",
    };
    await request(
      `/workspaces/${props.workspaceId}/invitations`,
      "POST",
      payload,
      "Convite enviado por email",
    );
    formElement.reset();
  }

  async function updateMembership(row: MembershipRow, patch: Partial<MembershipRecord>) {
    await request(
      `/memberships/${row.membership.id}`,
      "PATCH",
      patch,
      "Membership atualizado",
      false,
    );
    setMemberships((current) =>
      current.map((item) =>
        item.membership.id === row.membership.id
          ? {
              ...item,
              membership: { ...item.membership, ...patch },
              role:
                roles.find((role) => role.id === (patch.roleId ?? item.membership.roleId)) ??
                item.role,
            }
          : item,
      ),
    );
  }

  async function createTeam(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    await request(
      "/teams",
      "POST",
      { description: value(form, "description") || undefined, name: value(form, "name") },
      "Time criado",
    );
    formElement.reset();
  }

  async function addTeamMember(event: FormEvent<HTMLFormElement>, teamId: string) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    await request(
      `/teams/${teamId}/members`,
      "POST",
      { isManager: value(form, "isManager") === "true", membershipId: value(form, "membershipId") },
      "Membro adicionado",
    );
    formElement.reset();
  }

  async function createRole(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    await request(
      "/roles",
      "POST",
      {
        description: value(form, "description") || undefined,
        key: value(form, "key"),
        name: value(form, "name"),
        permissionIds: [],
      },
      "Role criada",
    );
    formElement.reset();
  }

  async function togglePermission(role: RoleRecord, permissionId: string) {
    if (role.key === "owner") return;
    const current = new Set(role.permissionIds ?? []);
    if (current.has(permissionId)) current.delete(permissionId);
    else current.add(permissionId);
    const permissionIds = Array.from(current);
    await request(`/roles/${role.id}`, "PATCH", { permissionIds }, "Permissoes atualizadas", false);
    setRoles((items) =>
      items.map((item) => (item.id === role.id ? { ...item, permissionIds } : item)),
    );
  }

  async function createField(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    await request(
      "/fields",
      "POST",
      {
        dataType: value(form, "dataType"),
        description: value(form, "description") || undefined,
        entityType: fieldEntity,
        isRequired: value(form, "isRequired") === "true",
        key: value(form, "key"),
        label: value(form, "label"),
      },
      "Campo criado",
    );
    formElement.reset();
  }

  async function request(
    path: string,
    method: string,
    body: Record<string, unknown>,
    message: string,
    reload = true,
  ) {
    setError("");
    setSuccess("");
    const response = await fetchJson(path, {
      body,
      csrf: true,
      method,
      workspaceId: props.workspaceId,
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      setError(getApiErrorMessage(payload));
      return;
    }
    setSuccess(message);
    if (reload) await loadAll();
  }

  const activeMemberships = memberships.filter((row) => row.membership.status === "active");
  const protectedPermissions = permissions.filter((permission) =>
    ["settings", "roles", "memberships", "users", "teams"].some((prefix) =>
      permission.key.startsWith(`${prefix}.`),
    ),
  );
  const operationalPermissions = permissions.filter(
    (permission) => !protectedPermissions.some((item) => item.id === permission.id),
  );

  if (loading)
    return (
      <div className="flex items-center justify-center py-20">
        <p className="text-sm text-slate-500">{t("common.loading")}</p>
      </div>
    );

  return (
    <div className="space-y-6">
      <section className="overflow-hidden rounded-[28px] border border-surface-border bg-white shadow-sm">
        <div className="bg-gradient-to-br from-slate-950 via-slate-900 to-slate-800 p-6 text-white">
          <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-300">
            Administracao
          </p>
          <h2 className="mt-2 text-3xl font-semibold tracking-tight">Configuracoes do workspace</h2>
          <p className="mt-2 max-w-3xl text-sm text-slate-300">
            Gerencie acessos, roles, permissoes, times, pipelines e campos customizados sem sair do
            CRM.
          </p>
          <div className="mt-6 grid gap-3 md:grid-cols-4">
            <MetricCard label="Usuarios ativos" value={activeMemberships.length} />
            <MetricCard label="Roles" value={roles.length} />
            <MetricCard label="Times" value={teams.length} />
            <MetricCard label="Pipelines" value={pipelines.length} />
          </div>
        </div>
        <div className="flex gap-2 overflow-x-auto border-t border-slate-800 bg-slate-950/95 p-3">
          {tabs.map((item) => (
            <button
              className={`whitespace-nowrap rounded-2xl px-4 py-2 text-sm font-medium ${tab === item.id ? "bg-white text-slate-950" : "text-slate-300 hover:bg-white/10"}`}
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </section>

      {error ? <Banner tone="danger">{error}</Banner> : null}
      {success ? <Banner tone="success">{success}</Banner> : null}

      {tab === "general" ? (
        <Card title="Geral" description="Nome e identificador publico do workspace.">
          <form className="grid gap-4 md:grid-cols-2" onSubmit={saveWorkspace}>
            <Field label="Nome">
              <input
                className={inputClass}
                value={workspaceName}
                onChange={(event) => setWorkspaceName(event.target.value)}
              />
            </Field>
            <Field label="Slug">
              <input
                className={inputClass}
                value={workspaceSlug}
                onChange={(event) => setWorkspaceSlug(event.target.value)}
              />
            </Field>
            <div className="md:col-span-2">
              <button className={primaryButtonClass} type="submit">
                Salvar workspace
              </button>
            </div>
          </form>
        </Card>
      ) : null}

      {tab === "users" ? (
        <div className="grid gap-6 xl:grid-cols-[1.1fr_2fr]">
          <Card
            title="Convidar usuario"
            description="Crie convites com role, time e escopo inicial."
          >
            <form className="space-y-3" onSubmit={inviteUser}>
              <Input name="email" label="Email" type="email" />
              <Select
                name="roleId"
                label="Role"
                options={roles.map((role) => ({ label: role.name, value: role.id }))}
              />
              <Select
                name="teamId"
                label="Time"
                optional
                options={teams.map((team) => ({ label: team.name, value: team.id }))}
              />
              <Select
                name="visibilityScope"
                label="Visibilidade"
                options={visibilityScopes.map(scopeOption)}
              />
              <button className={`${primaryButtonClass} w-full`} type="submit">
                Enviar convite
              </button>
            </form>
          </Card>
          <Card
            title="Usuarios e acessos"
            description="Altere role, status e escopo por membership."
          >
            <MembershipTable memberships={memberships} roles={roles} onUpdate={updateMembership} />
          </Card>
        </div>
      ) : null}

      {tab === "teams" ? (
        <div className="grid gap-6 xl:grid-cols-[1fr_2fr]">
          <Card title="Novo time" description="Times controlam colaboracao e escopo team.">
            <form className="space-y-3" onSubmit={createTeam}>
              <Input name="name" label="Nome" />
              <Input name="description" label="Descricao" />
              <button className={`${primaryButtonClass} w-full`} type="submit">
                Criar time
              </button>
            </form>
          </Card>
          <Card title="Times" description="Adicione membros ativos aos times.">
            <div className="space-y-4">
              {teams.map((team) => (
                <div className="rounded-2xl border border-surface-border p-4" key={team.id}>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h4 className="font-semibold">{team.name}</h4>
                      <p className="text-sm text-slate-500">
                        {team.description || "Sem descricao"}
                      </p>
                    </div>
                    <span className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600">
                      {team.id.slice(0, 8)}
                    </span>
                  </div>
                  <form
                    className="mt-4 grid gap-3 md:grid-cols-[1fr_140px_auto]"
                    onSubmit={(event) => addTeamMember(event, team.id)}
                  >
                    <Select
                      name="membershipId"
                      label="Membro"
                      options={activeMemberships.map((row) => ({
                        label: memberName(row),
                        value: row.membership.id,
                      }))}
                    />
                    <Select
                      name="isManager"
                      label="Gestor"
                      options={[
                        { label: "Nao", value: "false" },
                        { label: "Sim", value: "true" },
                      ]}
                    />
                    <div className="flex items-end">
                      <button className={secondaryButtonClass} type="submit">
                        Adicionar
                      </button>
                    </div>
                  </form>
                </div>
              ))}
              {teams.length === 0 ? <EmptyState text="Nenhum time criado." /> : null}
            </div>
          </Card>
        </div>
      ) : null}

      {tab === "roles" ? (
        <div className="space-y-6">
          <Card
            title="Nova role"
            description="Crie roles customizadas e ajuste permissoes na matriz abaixo."
          >
            <form className="grid gap-3 md:grid-cols-[1fr_1fr_2fr_auto]" onSubmit={createRole}>
              <Input name="name" label="Nome" />
              <Input name="key" label="Chave" />
              <Input name="description" label="Descricao" />
              <div className="flex items-end">
                <button className={primaryButtonClass} type="submit">
                  Criar
                </button>
              </div>
            </form>
          </Card>
          <PermissionsMatrix
            permissions={protectedPermissions}
            roles={roles}
            title="Permissoes administrativas"
            onToggle={togglePermission}
          />
          <PermissionsMatrix
            permissions={operationalPermissions}
            roles={roles}
            title="Permissoes operacionais"
            onToggle={togglePermission}
          />
        </div>
      ) : null}

      {tab === "visibility" ? (
        <Card
          title="Visibilidade das telas"
          description="A V1 deriva visibilidade de roles e escopos salvos na membership."
        >
          <div className="grid gap-4 lg:grid-cols-3">
            <VisibilityCard
              title="Self"
              description="Ve apenas registros atribuidos ao proprio usuario."
              count={memberships.filter((row) => row.membership.visibilityScope === "self").length}
            />
            <VisibilityCard
              title="Team"
              description="Ve registros dos times em que participa ou gerencia."
              count={memberships.filter((row) => row.membership.visibilityScope === "team").length}
            />
            <VisibilityCard
              title="Workspace"
              description="Ve dados de todo o workspace."
              count={
                memberships.filter((row) => row.membership.visibilityScope === "workspace").length
              }
            />
          </div>
          <div className="mt-6">
            <MembershipTable memberships={memberships} roles={roles} onUpdate={updateMembership} />
          </div>
        </Card>
      ) : null}

      {tab === "pipelines" ? (
        <Card
          title="Pipelines"
          description="Resumo de pipelines configurados. Edicao avancada continua na tela Pipeline."
        >
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {pipelines.map((pipeline) => (
              <div className="rounded-2xl border border-surface-border p-4" key={pipeline.id}>
                <div className="flex items-center gap-2">
                  <span
                    className="h-3 w-3 rounded-full"
                    style={{ backgroundColor: pipeline.color ?? "#0f172a" }}
                  />
                  <h4 className="font-semibold">{pipeline.name}</h4>
                </div>
                <p className="mt-2 text-sm text-slate-500">
                  {pipeline.description || "Sem descricao"}
                </p>
                {pipeline.isDefault ? (
                  <span className="mt-3 inline-flex rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700">
                    Padrao
                  </span>
                ) : null}
              </div>
            ))}
            {pipelines.length === 0 ? <EmptyState text="Nenhum pipeline criado." /> : null}
          </div>
        </Card>
      ) : null}

      {tab === "fields" ? (
        <div className="grid gap-6 xl:grid-cols-[1fr_2fr]">
          <Card title="Novo campo" description="Campos core sao protegidos pelo backend.">
            <form className="space-y-3" onSubmit={createField}>
              <Select
                name="entity"
                label="Entidade"
                options={fieldEntities.map((entity) => ({ label: entity, value: entity }))}
                value={fieldEntity}
                onChange={(value) => setFieldEntity(value as FieldEntity)}
              />
              <Input name="label" label="Label" />
              <Input name="key" label="Chave" />
              <Select
                name="dataType"
                label="Tipo"
                options={fieldTypes.map((type) => ({ label: type, value: type }))}
              />
              <Select
                name="isRequired"
                label="Obrigatorio"
                options={[
                  { label: "Nao", value: "false" },
                  { label: "Sim", value: "true" },
                ]}
              />
              <Input name="description" label="Descricao" />
              <button className={`${primaryButtonClass} w-full`} type="submit">
                Criar campo
              </button>
            </form>
          </Card>
          <Card title={`Campos de ${fieldEntity}`} description="Lista da entidade selecionada.">
            <div className="space-y-2">
              {fields.map((field) => (
                <div
                  className="flex items-center justify-between gap-3 rounded-2xl border border-surface-border p-3"
                  key={field.id}
                >
                  <div>
                    <div className="font-medium">{field.label}</div>
                    <div className="text-xs text-slate-500">
                      {field.key} - {field.dataType}
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-3 py-1 text-xs ${field.isSystem ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-600"}`}
                  >
                    {field.isSystem ? "core" : "custom"}
                  </span>
                </div>
              ))}
              {fields.length === 0 ? <EmptyState text="Nenhum campo nessa entidade." /> : null}
            </div>
          </Card>
        </div>
      ) : null}

      {tab === "integrations" ? (
        <Card
          title="Integracoes e automacoes"
          description="Conectores e automacoes possuem telas dedicadas no CRM."
        >
          <div className="grid gap-3 md:grid-cols-2">
            <InfoPanel
              title="Conectores"
              description="Google Ads, OAuth e sincronizacoes ficam em Settings > Connectors no menu lateral."
            />
            <InfoPanel
              title="Automacoes"
              description="Fluxos, webhooks e execucoes ficam na tela Automacoes."
            />
          </div>
        </Card>
      ) : null}
    </div>
  );
}

function MembershipTable(props: {
  memberships: MembershipRow[];
  roles: RoleRecord[];
  onUpdate: (row: MembershipRow, patch: Partial<MembershipRecord>) => void;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full divide-y divide-slate-100 text-sm">
        <thead>
          <tr className="text-left text-xs uppercase tracking-wide text-slate-500">
            <th className="py-3 pr-4">Usuario</th>
            <th className="px-4 py-3">Role</th>
            <th className="px-4 py-3">Status</th>
            <th className="px-4 py-3">Visibilidade</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {props.memberships.map((row) => (
            <tr key={row.membership.id}>
              <td className="py-3 pr-4">
                <div className="font-medium text-slate-900">{memberName(row)}</div>
                <div className="text-xs text-slate-500">{row.user.email}</div>
              </td>
              <td className="px-4 py-3">
                <select
                  className={`${inputClass} min-w-40`}
                  value={row.membership.roleId}
                  onChange={(event) => props.onUpdate(row, { roleId: event.target.value })}
                >
                  {props.roles.map((role) => (
                    <option key={role.id} value={role.id}>
                      {role.name}
                    </option>
                  ))}
                </select>
              </td>
              <td className="px-4 py-3">
                <select
                  className={`${inputClass} min-w-36`}
                  value={row.membership.status}
                  onChange={(event) =>
                    props.onUpdate(row, { status: event.target.value as MembershipStatus })
                  }
                >
                  {membershipStatuses.map((status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  ))}
                </select>
              </td>
              <td className="px-4 py-3">
                <select
                  className={`${inputClass} min-w-36`}
                  value={row.membership.visibilityScope}
                  onChange={(event) =>
                    props.onUpdate(row, { visibilityScope: event.target.value as VisibilityScope })
                  }
                >
                  {visibilityScopes.map((scope) => (
                    <option key={scope} value={scope}>
                      {scope}
                    </option>
                  ))}
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {props.memberships.length === 0 ? <EmptyState text="Nenhum usuario encontrado." /> : null}
    </div>
  );
}

function PermissionsMatrix(props: {
  permissions: PermissionRecord[];
  roles: RoleRecord[];
  title: string;
  onToggle: (role: RoleRecord, permissionId: string) => void;
}) {
  return (
    <Card title={props.title} description="Owner e protegido pelo backend.">
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-100 text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-slate-500">
              <th className="sticky left-0 bg-white py-3 pr-4">Permissao</th>
              {props.roles.map((role) => (
                <th className="px-4 py-3 text-center" key={role.id}>
                  {role.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {props.permissions.map((permission) => (
              <tr key={permission.id}>
                <td className="sticky left-0 bg-white py-3 pr-4">
                  <div className="font-medium text-slate-900">{permission.key}</div>
                  {permission.description ? (
                    <div className="text-xs text-slate-500">{permission.description}</div>
                  ) : null}
                </td>
                {props.roles.map((role) => (
                  <td className="px-4 py-3 text-center" key={role.id}>
                    <input
                      checked={(role.permissionIds ?? []).includes(permission.id)}
                      disabled={role.key === "owner"}
                      type="checkbox"
                      onChange={() => props.onToggle(role, permission.id)}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {props.permissions.length === 0 ? (
          <EmptyState text="Nenhuma permissao nessa categoria." />
        ) : null}
      </div>
    </Card>
  );
}

function Card(props: { children: React.ReactNode; description?: string; title: string }) {
  return (
    <section className="rounded-[24px] border border-surface-border bg-white p-6 shadow-sm">
      <div className="mb-5">
        <h3 className="text-lg font-semibold tracking-tight">{props.title}</h3>
        {props.description ? (
          <p className="mt-1 text-sm text-slate-500">{props.description}</p>
        ) : null}
      </div>
      {props.children}
    </section>
  );
}
function Field(props: { children: React.ReactNode; label: string }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-slate-500">
        {props.label}
      </span>
      {props.children}
    </label>
  );
}
function Input(props: { label: string; name: string; type?: string }) {
  return (
    <Field label={props.label}>
      <input className={inputClass} name={props.name} required type={props.type ?? "text"} />
    </Field>
  );
}
function Select(props: {
  label: string;
  name: string;
  onChange?: (value: string) => void;
  optional?: boolean;
  options: Array<{ label: string; value: string }>;
  value?: string;
}) {
  return (
    <Field label={props.label}>
      <select
        className={inputClass}
        name={props.name}
        required={!props.optional}
        value={props.value}
        onChange={(event) => props.onChange?.(event.target.value)}
      >
        {props.optional ? <option value="">Nenhum</option> : null}
        {props.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </Field>
  );
}
function MetricCard(props: { label: string; value: number }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/10 p-4">
      <div className="text-2xl font-semibold">{props.value}</div>
      <div className="mt-1 text-xs uppercase tracking-wide text-slate-300">{props.label}</div>
    </div>
  );
}
function Banner(props: { children: React.ReactNode; tone: "danger" | "success" }) {
  return (
    <div
      className={`rounded-2xl border px-4 py-3 text-sm ${props.tone === "danger" ? "border-red-200 bg-red-50 text-red-700" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}
    >
      {props.children}
    </div>
  );
}
function EmptyState(props: { text: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-surface-border p-6 text-center text-sm text-slate-500">
      {props.text}
    </div>
  );
}
function VisibilityCard(props: { count: number; description: string; title: string }) {
  return (
    <div className="rounded-2xl border border-surface-border p-5">
      <div className="flex items-center justify-between gap-3">
        <h4 className="font-semibold">{props.title}</h4>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600">
          {props.count} users
        </span>
      </div>
      <p className="mt-2 text-sm text-slate-500">{props.description}</p>
    </div>
  );
}
function InfoPanel(props: { description: string; title: string }) {
  return (
    <div className="rounded-2xl border border-surface-border bg-slate-50 p-5">
      <h4 className="font-semibold">{props.title}</h4>
      <p className="mt-2 text-sm text-slate-500">{props.description}</p>
    </div>
  );
}
function value(form: FormData, key: string) {
  return String(form.get(key) ?? "").trim();
}
function arrayValue<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}
function memberName(row: MembershipRow) {
  return row.user.name || row.user.email || row.user.id || row.membership.id;
}
function scopeOption(scope: VisibilityScope) {
  return { label: scope, value: scope };
}
function getApiErrorMessage(payload: unknown) {
  if (payload && typeof payload === "object" && "message" in payload)
    return String((payload as { message?: unknown }).message);
  if (payload && typeof payload === "object" && "error" in payload)
    return String((payload as { error?: unknown }).error);
  return t("error.request_failed");
}
