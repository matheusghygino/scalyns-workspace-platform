import { fetchJson, getLocale } from "@scalyns/sdk";
import { FormEvent, ReactNode, useEffect, useMemo, useState } from "react";

type PeopleTab = "overview" | "employees" | "teams" | "org" | "feedback" | "reviews" | "attendance";
type EmployeeStatus = "active" | "inactive" | "vacation" | "leave" | "terminated";
type FeedbackType = "positive" | "constructive" | "warning" | "note";
type AttendanceStatus = "present" | "absent" | "late" | "vacation" | "sick_leave" | "day_off" | "holiday";

interface TeamRecord { id: string; name: string; description?: string | null }
interface FeedbackRecord { comment: string; createdAt?: string; feedbackDate?: string; id: string; type: FeedbackType; visibility: string }
type FeedbackListItem = FeedbackRecord & { employeeName: string; source: "employee" | "team"; scope: string };
interface ReviewRecord { comments?: string | null; createdAt?: string; id: string; overallScore: string; period: string; status: "draft" | "submitted" | "completed" | "approved" | "archived" }
interface AttendanceRecord { id: string; note?: string | null; recordDate: string; status: AttendanceStatus }
interface EmployeeRecord { attendance?: AttendanceRecord[]; department?: string | null; employeeStatus: EmployeeStatus; employeeType?: string; feedbacks?: FeedbackRecord[]; firstName: string; fullName: string; hireDate?: string | null; id: string; lastName: string; performanceScore: string; position?: string | null; primaryEmail?: string | null; primaryPhone?: string | null; primaryTeamId?: string | null; reviews?: ReviewRecord[]; supervisorEmployeeId?: string | null; team?: TeamRecord | null }
interface TeamCard extends TeamRecord { averageScore: number; feedbacks?: FeedbackRecord[]; manager?: string; members: EmployeeRecord[] }

const tabs: Array<{ key: PeopleTab; label: string }> = [{ key: "overview", label: "Overview" }, { key: "employees", label: "Employees" }, { key: "teams", label: "Teams" }, { key: "org", label: "Org Chart" }, { key: "feedback", label: "Feedback" }, { key: "reviews", label: "Reviews" }, { key: "attendance", label: "Attendance" }];
const statuses: EmployeeStatus[] = ["active", "inactive", "vacation", "leave", "terminated"];
const feedbackTypes: FeedbackType[] = ["positive", "constructive", "warning", "note"];
const attendanceStatuses: AttendanceStatus[] = ["present", "absent", "late", "vacation", "sick_leave", "day_off", "holiday"];

const ptBR: Record<string, string> = {
  "People Operations": "Operações de Pessoas",
  "People Management": "Gestão de Pessoas",
  "Manage full-time and temporary employees, dynamic teams, feedback, attendance and operational scores.": "Gerencie colaboradores fixos e temporários, times dinâmicos, feedbacks, presença e score operacional.",
  "Add Employee": "Adicionar colaborador",
  "New Team": "Novo time",
  "Total": "Total",
  "Teams": "Times",
  "Avg. score": "Score médio",
  "Issues": "Problemas",
  "All": "Todos",
  "people": "pessoas",
  "Overview": "Visão geral",
  "Employees": "Colaboradores",
  "Org Chart": "Organograma",
  "Feedback": "Feedback",
  "Reviews": "Avaliações",
  "Attendance": "Presença",
  "Team distribution and health": "Distribuição e saúde dos times",
  "Create teams to see distribution.": "Crie times para ver a distribuição.",
  "Management signals": "Sinais para gestão",
  "Reward candidates": "Candidatos a premiação",
  "Needs coaching": "Precisa de orientação",
  "Attendance issues": "Problemas de presença",
  "Search employees...": "Buscar colaboradores...",
  "Status": "Status",
  "Search": "Buscar",
  "Loading employees": "Carregando colaboradores",
  "People records are being loaded.": "Os registros de pessoas estão sendo carregados.",
  "No employees yet": "Nenhum colaborador ainda",
  "Add employees, assign teams, then track feedback and attendance.": "Adicione colaboradores, atribua times e acompanhe feedbacks e presença.",
  "Name": "Nome",
  "Role": "Cargo",
  "Period": "Período",
  "Score": "Score",
  "Signal": "Sinal",
  "No contact": "Sem contato",
  "No teams yet": "Nenhum time ainda",
  "Create dynamic work teams for crews, cleaning squads, shifts or departments.": "Crie times dinâmicos para equipes, limpeza, turnos ou departamentos.",
  "People team": "Time de pessoas",
  "Feedbacks": "Feedbacks",
  "Org chart is empty": "Organograma vazio",
  "Add employees and assign teams/supervisors.": "Adicione colaboradores e atribua times/supervisores.",
  "No feedback recorded": "Nenhum feedback registrado",
  "Open an employee or team to add feedback.": "Abra um colaborador ou time para adicionar feedback.",
  "All feedback": "Todos os feedbacks",
  "Review, edit or delete employee and team feedback from one place.": "Revise, edite ou exclua feedbacks de colaboradores e times em um só lugar.",
  "Employee": "Colaborador",
  "Team": "Time",
  "No reviews yet": "Nenhuma avaliação ainda",
  "Reviews will be generated from People signals as the module evolves.": "Avaliações serão geradas a partir dos sinais de People conforme o módulo evoluir.",
  "Current quarter": "Trimestre atual",
  "Current Quarter": "Trimestre atual",
  "Comments": "Comentários",
  "No attendance records": "Nenhum registro de presença",
  "Open an employee profile and record presence, absences or late arrivals.": "Abra o perfil de um colaborador e registre presença, faltas ou atrasos.",
  "Date": "Data",
  "Observation": "Observação",
  "Save employee": "Salvar colaborador",
  "No position": "Sem cargo",
  "No team": "Sem time",
  "Email": "E-mail",
  "Phone": "Telefone",
  "Supervisor": "Supervisor",
  "Department": "Departamento",
  "Update employee": "Atualizar colaborador",
  "Update details": "Atualizar dados",
  "Recent feedback": "Feedbacks recentes",
  "No feedback yet.": "Nenhum feedback ainda.",
  "Attendance history": "Histórico de presença",
  "No attendance records yet.": "Nenhum registro de presença ainda.",
  "Record employee feedback": "Registrar feedback do colaborador",
  "Dynamic People team": "Time dinâmico de pessoas",
  "Members": "Membros",
  "Average score": "Score médio",
  "No employees assigned to this team yet.": "Nenhum colaborador atribuído a este time ainda.",
  "Team feedback": "Feedback do time",
  "No team feedback yet.": "Nenhum feedback do time ainda.",
  "Record team feedback": "Registrar feedback do time",
  "Team name": "Nome do time",
  "Description": "Descrição",
  "Example: Cleaning crew, night shift, temporary event team...": "Exemplo: equipe de limpeza, turno noturno, time temporário de evento...",
  "Create team": "Criar time",
  "First name": "Nome",
  "Last name": "Sobrenome",
  "Position": "Cargo",
  "Not linked": "Não vinculado",
  "Type": "Tipo",
  "Hire date": "Data de contratação",
  "Manual baseline score": "Score base manual",
  "Visibility": "Visibilidade",
  "Comment": "Comentário",
  "Save feedback": "Salvar feedback",
  "Record attendance": "Registrar presença",
  "Save attendance": "Salvar presença",
  "Score model": "Modelo de score",
  "Manual baseline": "Base manual",
  "Positive feedback": "Feedback positivo",
  "Constructive / warning": "Construtivo / advertência",
  "Final score": "Score final",
  "Close": "Fechar",
  "Edit": "Editar",
  "Delete": "Excluir",
  "Cancel": "Cancelar",
  "Save": "Salvar",
  "Delete this feedback?": "Excluir este feedback?",
  "Delete this team feedback?": "Excluir este feedback do time?",
  "Employee created.": "Colaborador criado.",
  "Employee updated.": "Colaborador atualizado.",
  "Team created.": "Time criado.",
  "Feedback recorded.": "Feedback registrado.",
  "Feedback updated.": "Feedback atualizado.",
  "Feedback deleted.": "Feedback excluído.",
  "Attendance recorded.": "Presença registrada.",
  "Unable to load People data.": "Não foi possível carregar os dados de Pessoas.",
  "Active": "Ativo",
  "Inactive": "Inativo",
  "Vacation": "Férias",
  "Leave": "Afastamento",
  "Terminated": "Desligado",
  "Full Time": "Tempo integral",
  "Part Time": "Meio período",
  "Contractor": "Contratado",
  "Temporary": "Temporário",
  "Intern": "Estagiário",
  "Seasonal": "Sazonal",
  "Other": "Outro",
  "Positive": "Positivo",
  "Constructive": "Construtivo",
  "Warning": "Advertência",
  "Note": "Nota",
  "Private": "Privado",
  "Manager Only": "Apenas gerente",
  "Directors": "Diretores",
  "Employee Visible": "Visível ao colaborador",
  "Present": "Presente",
  "Absent": "Falta",
  "Late": "Atraso",
  "Sick Leave": "Atestado",
  "Day Off": "Folga",
  "Holiday": "Feriado",
  "Completed": "Concluída",
  "Draft": "Rascunho",
  "Premiar / reter": "Premiar / reter",
  "Bom desempenho": "Bom desempenho",
  "Coaching recomendado": "Coaching recomendado",
  "Risco operacional": "Risco operacional",
};

const enUS = Object.fromEntries(Object.entries(ptBR).map(([en, pt]) => [pt, en]));
function text(value: string) { return getLocale() === "pt-BR" ? ptBR[value] ?? value : enUS[value] ?? value; }

export function PeoplePage(props: { workspaceId: string }) {
  const [activeTab, setActiveTab] = useState<PeopleTab>("overview");
  const [people, setPeople] = useState<EmployeeRecord[]>([]);
  const [teams, setTeams] = useState<TeamRecord[]>([]);
  const [teamFeedbacks, setTeamFeedbacks] = useState<Record<string, FeedbackRecord[]>>({});
  const [selectedEmployee, setSelectedEmployee] = useState<EmployeeRecord | null>(null);
  const [selectedTeam, setSelectedTeam] = useState<TeamCard | null>(null);
  const [modal, setModal] = useState<"employee-create" | "employee-view" | "team-create" | "team-view" | null>(null);
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState({ status: "", teamId: "" });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [modalError, setModalError] = useState("");

  useEffect(() => { void loadAll(); }, [props.workspaceId, filters]);

  async function loadAll(searchValue = search) {
    if (!props.workspaceId) return;
    setLoading(true);
    setError("");
    try {
      const query = new URLSearchParams();
      if (searchValue.trim()) query.set("search", searchValue.trim());
      if (filters.status) query.set("status", filters.status);
      if (filters.teamId) query.set("teamId", filters.teamId);
      const [peopleResponse, teamsResponse] = await Promise.all([fetchJson(`/people?${query.toString()}`, { workspaceId: props.workspaceId }), fetchJson("/teams", { workspaceId: props.workspaceId })]);
      const peoplePayload = await peopleResponse.json();
      const teamsPayload = await teamsResponse.json();
      if (!peopleResponse.ok) throw new Error(getApiErrorMessage(peoplePayload));
      setPeople(peoplePayload.people ?? []);
      const nextTeams = teamsResponse.ok ? teamsPayload.teams ?? [] : [];
      setTeams(nextTeams);
      await loadTeamFeedbacks(nextTeams);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text("Unable to load People data."));
    } finally {
      setLoading(false);
    }
  }

  async function loadTeamFeedbacks(nextTeams = teams) {
    const entries = await Promise.all(nextTeams.map(async (team) => {
      const response = await fetchJson(`/teams/${team.id}/feedbacks`, { workspaceId: props.workspaceId });
      if (!response.ok) return [team.id, []] as const;
      return [team.id, ((await response.json()).feedbacks ?? []) as FeedbackRecord[]] as const;
    }));
    setTeamFeedbacks(Object.fromEntries(entries));
  }

  async function openEmployee(employeeId: string) {
    setModalError("");
    const response = await fetchJson(`/people/${employeeId}`, { workspaceId: props.workspaceId });
    const payload = await response.json();
    if (!response.ok) { setError(getApiErrorMessage(payload)); return; }
    setSelectedEmployee(payload.employee);
    setModal("employee-view");
  }

  function openTeam(team: TeamCard) {
    setSelectedTeam(team);
    setModalError("");
    setModal("team-view");
  }

  async function submitEmployee(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setModalError("");
    const payload = employeePayload(new FormData(event.currentTarget));
    const response = await fetchJson("/people", { body: payload, csrf: true, method: "POST", workspaceId: props.workspaceId });
    const result = await response.json();
    if (!response.ok) { setModalError(getApiErrorMessage(result)); return; }
    setSuccess(text("Employee created."));
    setModal(null);
    await loadAll();
  }

  async function updateEmployee(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedEmployee) return;
    setModalError("");
    const response = await fetchJson(`/people/${selectedEmployee.id}`, { body: employeePayload(new FormData(event.currentTarget)), csrf: true, method: "PATCH", workspaceId: props.workspaceId });
    const result = await response.json();
    if (!response.ok) { setModalError(getApiErrorMessage(result)); return; }
    setSuccess(text("Employee updated."));
    await loadAll();
    await openEmployee(selectedEmployee.id);
  }

  async function submitTeam(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setModalError("");
    const form = new FormData(event.currentTarget);
    const response = await fetchJson("/teams", { body: { description: stringValue(form, "description"), name: stringValue(form, "name") }, csrf: true, method: "POST", workspaceId: props.workspaceId });
    const result = await response.json();
    if (!response.ok) { setModalError(getApiErrorMessage(result)); return; }
    setSuccess(text("Team created."));
    setModal(null);
    await loadAll();
  }

  async function submitEmployeeFeedback(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedEmployee) return;
    await submitFeedback(`/people/${selectedEmployee.id}/feedbacks`, new FormData(event.currentTarget), async () => openEmployee(selectedEmployee.id));
  }

  async function submitTeamFeedback(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedTeam) return;
    await submitFeedback(`/teams/${selectedTeam.id}/feedbacks`, new FormData(event.currentTarget), async () => { await loadAll(); setSelectedTeam(teamCards(people, teams, teamFeedbacks).find((team) => team.id === selectedTeam.id) ?? selectedTeam); });
  }

  async function submitFeedback(path: string, form: FormData, after: () => Promise<void>) {
    setModalError("");
    const payload = { comment: stringValue(form, "comment"), feedbackDate: stringValue(form, "feedbackDate"), type: stringValue(form, "type"), visibility: stringValue(form, "visibility") };
    const response = await fetchJson(path, { body: payload, csrf: true, method: "POST", workspaceId: props.workspaceId });
    const result = await response.json();
    if (!response.ok) { setModalError(getApiErrorMessage(result)); return; }
    setSuccess(text("Feedback recorded."));
    await after();
  }

  async function updateEmployeeFeedback(feedback: FeedbackRecord, form: FormData) {
    if (!selectedEmployee) return;
    await updateFeedback(`/people-feedbacks/${feedback.id}`, form, async () => openEmployee(selectedEmployee.id));
  }

  async function deleteEmployeeFeedback(feedback: FeedbackRecord) {
    if (!selectedEmployee || !confirm(text("Delete this feedback?"))) return;
    await deleteFeedback(`/people-feedbacks/${feedback.id}`, async () => openEmployee(selectedEmployee.id));
  }

  async function updateTeamFeedback(feedback: FeedbackRecord, form: FormData) {
    if (!selectedTeam) return;
    await updateFeedback(`/team-feedbacks/${feedback.id}`, form, refreshSelectedTeam);
  }

  async function deleteTeamFeedback(feedback: FeedbackRecord) {
    if (!selectedTeam || !confirm(text("Delete this team feedback?"))) return;
    await deleteFeedback(`/team-feedbacks/${feedback.id}`, refreshSelectedTeam);
  }

  async function refreshSelectedTeam() {
    if (!selectedTeam) return;
    const response = await fetchJson(`/teams/${selectedTeam.id}/feedbacks`, { workspaceId: props.workspaceId });
    const feedbacks = response.ok ? ((await response.json()).feedbacks ?? []) as FeedbackRecord[] : selectedTeam.feedbacks ?? [];
    setTeamFeedbacks((current) => ({ ...current, [selectedTeam.id]: feedbacks }));
    setSelectedTeam({ ...selectedTeam, feedbacks });
    await loadAll();
  }

  async function updateFeedback(path: string, form: FormData, after: () => Promise<void>) {
    setModalError("");
    const payload = { comment: stringValue(form, "comment"), feedbackDate: stringValue(form, "feedbackDate"), type: stringValue(form, "type"), visibility: stringValue(form, "visibility") };
    const response = await fetchJson(path, { body: payload, csrf: true, method: "PATCH", workspaceId: props.workspaceId });
    const result = await response.json();
    if (!response.ok) { setModalError(getApiErrorMessage(result)); return; }
    setSuccess(text("Feedback updated."));
    await after();
  }

  async function deleteFeedback(path: string, after: () => Promise<void>) {
    setModalError("");
    const response = await fetchJson(path, { csrf: true, method: "DELETE", workspaceId: props.workspaceId });
    if (!response.ok) { setModalError(getApiErrorMessage(await response.json())); return; }
    setSuccess(text("Feedback deleted."));
    await after();
  }

  async function updateAnyFeedback(feedback: FeedbackListItem, form: FormData) {
    const path = feedback.source === "team" ? `/team-feedbacks/${feedback.id}` : `/people-feedbacks/${feedback.id}`;
    await updateFeedback(path, form, async () => loadAll());
  }

  async function deleteAnyFeedback(feedback: FeedbackListItem) {
    if (!confirm(text("Delete this feedback?"))) return;
    const path = feedback.source === "team" ? `/team-feedbacks/${feedback.id}` : `/people-feedbacks/${feedback.id}`;
    await deleteFeedback(path, async () => loadAll());
  }

  async function submitAttendance(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedEmployee) return;
    setModalError("");
    const form = new FormData(event.currentTarget);
    const payload = { note: stringValue(form, "note"), recordDate: stringValue(form, "recordDate"), status: stringValue(form, "status") };
    const response = await fetchJson(`/people/${selectedEmployee.id}/attendance`, { body: payload, csrf: true, method: "POST", workspaceId: props.workspaceId });
    const result = await response.json();
    if (!response.ok) { setModalError(getApiErrorMessage(result)); return; }
    setSuccess(text("Attendance recorded."));
    await loadAll();
    await openEmployee(selectedEmployee.id);
  }

  const cards = useMemo(() => teamCards(people, teams, teamFeedbacks), [people, teams, teamFeedbacks]);
  const metrics = useMemo(() => peopleMetrics(people, cards), [people, cards]);
  const allFeedback: FeedbackListItem[] = [...people.flatMap((employee) => (employee.feedbacks ?? []).map((feedback) => ({ ...feedback, employeeName: employee.fullName, scope: "Employee", source: "employee" as const }))), ...cards.flatMap((team) => (team.feedbacks ?? []).map((feedback) => ({ ...feedback, employeeName: team.name, scope: "Team", source: "team" as const })))].sort((a, b) => new Date(b.createdAt ?? b.feedbackDate ?? 0).getTime() - new Date(a.createdAt ?? a.feedbackDate ?? 0).getTime()).slice(0, 20);

  return <div className="space-y-5">
    <section className="overflow-hidden rounded-[28px] border border-surface-border bg-white shadow-sm"><div className="border-b border-slate-100 bg-gradient-to-br from-slate-950 via-slate-900 to-cyan-950 p-6 text-white"><div className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-300">{text("People Operations")}</p><h2 className="mt-2 text-3xl font-semibold tracking-tight">{text("People Management")}</h2><p className="mt-2 max-w-3xl text-sm text-slate-300">{text("Manage full-time and temporary employees, dynamic teams, feedback, attendance and operational scores.")}</p></div><div className="flex flex-wrap gap-2"><button className="rounded-2xl bg-white px-4 py-2 text-sm font-semibold text-slate-950 shadow-sm" type="button" onClick={() => setModal("employee-create")}>{text("Add Employee")}</button><button className="rounded-2xl border border-white/30 px-4 py-2 text-sm font-semibold text-white" type="button" onClick={() => setModal("team-create")}>{text("New Team")}</button></div></div><div className="mt-6 grid gap-3 md:grid-cols-3 xl:grid-cols-6"><MetricCard label="Total" value={metrics.total} /><MetricCard label="Active" value={metrics.active} tone="success" /><MetricCard label="Teams" value={metrics.teams} /><MetricCard label="Avg. score" value={metrics.averageScore} tone="success" /><MetricCard label="Positive" value={metrics.positiveFeedbacks} /><MetricCard label="Issues" value={metrics.issues} tone="danger" /></div></div><div className="flex flex-wrap gap-2 p-3">{tabs.map((tab) => <button className={`rounded-2xl px-4 py-2 text-sm ${activeTab === tab.key ? "bg-slate-950 text-white" : "bg-slate-50 text-slate-600 hover:bg-slate-100"}`} key={tab.key} type="button" onClick={() => setActiveTab(tab.key)}>{text(tab.label)}</button>)}</div></section>
    {error ? <Banner tone="danger">{error}</Banner> : null}{success ? <Banner>{success}</Banner> : null}
    {activeTab === "overview" ? <Overview people={people} teams={cards} metrics={metrics} /> : null}
    {activeTab === "employees" ? <EmployeesSection filters={filters} loading={loading} people={people} search={search} teams={teams} onAdd={() => setModal("employee-create")} onFilter={setFilters} onOpen={openEmployee} onSearch={async (event) => { event.preventDefault(); await loadAll(search); }} onSearchChange={setSearch} /> : null}
    {activeTab === "teams" ? <TeamsSection teams={cards} onAdd={() => setModal("team-create")} onOpen={openTeam} /> : null}
    {activeTab === "org" ? <OrgChartSection people={people} teams={cards} onOpen={openEmployee} /> : null}
    {activeTab === "feedback" ? <FeedbackSection feedbacks={allFeedback} onDelete={deleteAnyFeedback} onUpdate={updateAnyFeedback} /> : null}
    {activeTab === "reviews" ? <ReviewsSection people={people} /> : null}
    {activeTab === "attendance" ? <AttendanceSection people={people} /> : null}
    {modal === "employee-create" ? <EmployeeCreateModal employees={people} error={modalError} teams={teams} onClose={() => setModal(null)} onSubmit={submitEmployee} /> : null}
    {modal === "employee-view" && selectedEmployee ? <EmployeeDetailModal employee={selectedEmployee} error={modalError} teams={teams} onAttendance={submitAttendance} onClose={() => { setSelectedEmployee(null); setModal(null); }} onDeleteFeedback={deleteEmployeeFeedback} onFeedback={submitEmployeeFeedback} onUpdate={updateEmployee} onUpdateFeedback={updateEmployeeFeedback} supervisor={people.find((employee) => employee.id === selectedEmployee.supervisorEmployeeId)} /> : null}
    {modal === "team-create" ? <TeamCreateModal error={modalError} onClose={() => setModal(null)} onSubmit={submitTeam} /> : null}
    {modal === "team-view" && selectedTeam ? <TeamDetailModal error={modalError} team={selectedTeam} onClose={() => { setSelectedTeam(null); setModal(null); }} onDeleteFeedback={deleteTeamFeedback} onFeedback={submitTeamFeedback} onOpenEmployee={openEmployee} onUpdateFeedback={updateTeamFeedback} /> : null}
  </div>;
}

function Overview(props: { metrics: ReturnType<typeof peopleMetrics>; people: EmployeeRecord[]; teams: TeamCard[] }) { return <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]"><section className="rounded-panel border border-surface-border bg-white p-5 shadow-sm"><h3 className="text-lg font-semibold">Team distribution and health</h3><div className="mt-4 space-y-3">{props.teams.length ? props.teams.map((team) => <div key={team.id}><div className="flex justify-between text-sm"><span className="font-medium text-slate-700">{team.name}</span><span className="text-slate-500">{team.members.length} people · {team.averageScore}% avg</span></div><div className="mt-2 h-2 rounded-full bg-slate-100"><div className={team.averageScore >= 75 ? "h-2 rounded-full bg-emerald-500" : team.averageScore >= 55 ? "h-2 rounded-full bg-amber-500" : "h-2 rounded-full bg-red-500"} style={{ width: `${Math.max(8, team.members.length && props.people.length ? (team.members.length / props.people.length) * 100 : 0)}%` }} /></div></div>) : <EmptyMini text="Create teams to see distribution." />}</div></section><section className="rounded-panel border border-surface-border bg-white p-5 shadow-sm"><h3 className="text-lg font-semibold">Management signals</h3><div className="mt-4 grid gap-3"><QuickMetric label="Reward candidates" value={props.people.filter((employee) => calculatedScore(employee) >= 85).length} /><QuickMetric label="Needs coaching" value={props.people.filter((employee) => calculatedScore(employee) < 60).length} /><QuickMetric label="Attendance issues" value={props.metrics.attendanceIssues} /></div></section></div>; }
function EmployeesSection(props: { filters: { status: string; teamId: string }; loading: boolean; onAdd: () => void; onFilter: (filters: { status: string; teamId: string }) => void; onOpen: (id: string) => void; onSearch: (event: FormEvent<HTMLFormElement>) => void; onSearchChange: (value: string) => void; people: EmployeeRecord[]; search: string; teams: TeamRecord[] }) { return <div className="space-y-4"><form className="grid gap-3 rounded-panel border border-surface-border bg-white p-4 shadow-sm lg:grid-cols-[minmax(220px,2fr)_180px_180px_auto]" onSubmit={props.onSearch}><input className="rounded-2xl border border-surface-border bg-slate-50 px-4 py-3 text-sm outline-none focus:border-slate-400 focus:bg-white" placeholder={text("Search employees...")} value={props.search} onChange={(event) => props.onSearchChange(event.target.value)} /><FilterSelect label="Team" value={props.filters.teamId} onChange={(teamId) => props.onFilter({ ...props.filters, teamId })} options={props.teams.map((team) => ({ label: team.name, value: team.id }))} /><FilterSelect label="Status" value={props.filters.status} onChange={(status) => props.onFilter({ ...props.filters, status })} options={statuses.map((status) => ({ label: labelize(status), value: status }))} /><div className="flex items-end gap-2"><button className="rounded-2xl bg-slate-950 px-4 py-3 text-sm text-white" type="submit">{text("Search")}</button><button className="rounded-2xl border border-surface-border px-4 py-3 text-sm" type="button" onClick={props.onAdd}>{text("Add Employee")}</button></div></form><EmployeeTable loading={props.loading} people={props.people} onOpen={props.onOpen} /></div>; }
function EmployeeTable(props: { loading: boolean; onOpen: (id: string) => void; people: EmployeeRecord[] }) { if (props.loading) return <ListState title="Loading employees" description="People records are being loaded." />; if (!props.people.length) return <ListState title="No employees yet" description="Add employees, assign teams, then track feedback and attendance." />; return <div className="overflow-hidden rounded-panel border border-surface-border bg-white shadow-sm"><table className="min-w-full divide-y divide-slate-100 text-sm"><thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500"><tr>{["Name", "Role", "Team", "Status", "Score", "Signal"].map((header) => <th className="px-4 py-3" key={header}>{text(header)}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{props.people.map((employee) => <tr key={employee.id}><td className="px-4 py-3"><button className="font-semibold text-slate-950 hover:underline" type="button" onClick={() => props.onOpen(employee.id)}>{employee.fullName}</button><div className="text-xs text-slate-500">{employee.primaryEmail || employee.primaryPhone || text("No contact")}</div></td><td className="px-4 py-3">{employee.position || "-"}</td><td className="px-4 py-3">{employee.team?.name || "-"}</td><td className="px-4 py-3"><StatusBadge status={employee.employeeStatus} /></td><td className="px-4 py-3"><ScorePill score={calculatedScore(employee)} /></td><td className="px-4 py-3">{scoreSignal(calculatedScore(employee))}</td></tr>)}</tbody></table></div>; }
function TeamsSection(props: { onAdd: () => void; onOpen: (team: TeamCard) => void; teams: TeamCard[] }) { return <div className="space-y-4"><div className="flex justify-end"><button className="rounded-2xl bg-slate-950 px-4 py-2 text-sm text-white" type="button" onClick={props.onAdd}>{text("New Team")}</button></div>{props.teams.length ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{props.teams.map((team) => <button className="rounded-panel border border-surface-border bg-white p-5 text-left shadow-sm hover:border-slate-300" key={team.id} type="button" onClick={() => props.onOpen(team)}><div className="flex justify-between gap-3"><div><h3 className="text-lg font-semibold">{team.name}</h3><p className="text-sm text-slate-500">{team.description || text("People team")}</p></div><span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">{team.members.length} {text("people")}</span></div><div className="mt-4 grid grid-cols-2 gap-3"><QuickMetric label="Avg. score" value={`${team.averageScore}%`} /><QuickMetric label="Feedbacks" value={team.feedbacks?.length ?? 0} /></div><div className="mt-4 flex flex-wrap gap-2">{team.members.slice(0, 5).map((member) => <span className="rounded-full bg-slate-50 px-3 py-1 text-xs text-slate-600" key={member.id}>{member.fullName}</span>)}</div></button>)}</div> : <ListState title="No teams yet" description="Create dynamic work teams for crews, cleaning squads, shifts or departments." />}</div>; }
function OrgChartSection(props: { onOpen: (id: string) => void; people: EmployeeRecord[]; teams: TeamCard[] }) { if (!props.people.length) return <ListState title="Org chart is empty" description="Add employees and assign teams/supervisors." />; return <div className="space-y-5">{props.teams.map((team) => <section className="rounded-panel border border-surface-border bg-white p-5 shadow-sm" key={team.id}><h3 className="font-semibold">{team.name}</h3><div className="mt-4 grid gap-3 md:grid-cols-3 xl:grid-cols-4">{team.members.map((employee) => <OrgCard employee={employee} key={employee.id} onOpen={props.onOpen} />)}</div></section>)}</div>; }
function FeedbackSection(props: { feedbacks: FeedbackListItem[]; onDelete: (feedback: FeedbackListItem) => void; onUpdate: (feedback: FeedbackListItem, form: FormData) => void }) {
  if (!props.feedbacks.length) return <ListState title="No feedback recorded" description="Open an employee or team to add feedback." />;
  return <div className="rounded-panel border border-surface-border bg-white shadow-sm"><div className="border-b border-slate-100 p-4"><h3 className="text-lg font-semibold">{text("All feedback")}</h3><p className="mt-1 text-sm text-slate-500">{text("Review, edit or delete employee and team feedback from one place.")}</p></div><div className="divide-y divide-slate-100 p-4">{props.feedbacks.map((feedback) => <div className="py-3" key={`${feedback.source}-${feedback.id}`}><div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-slate-500"><span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-700">{text(feedback.scope)}</span><span>{feedback.employeeName}</span></div><FeedbackItem feedback={feedback} onDelete={() => props.onDelete(feedback)} onUpdate={(_, form) => props.onUpdate(feedback, form)} /></div>)}</div></div>;
}
function ReviewsSection(props: { people: EmployeeRecord[] }) { const reviews = props.people.map((employee) => ({ employee, period: "Current quarter", score: calculatedScore(employee), status: calculatedScore(employee) >= 75 ? "completed" : "draft", comments: scoreSignal(calculatedScore(employee)) })); if (!props.people.length) return <ListState title="No reviews yet" description="Reviews will be generated from People signals as the module evolves." />; return <SimpleTable headers={["Employee", "Period", "Score", "Status", "Comments"]} rows={reviews.map((review) => [review.employee.fullName, review.period, `${review.score}%`, labelize(review.status), review.comments])} />; }
function AttendanceSection(props: { people: EmployeeRecord[] }) { const rows = props.people.flatMap((employee) => employee.attendance?.length ? employee.attendance.map((record) => ({ ...record, employee })) : []); if (!rows.length) return <ListState title="No attendance records" description="Open an employee profile and record presence, absences or late arrivals." />; return <SimpleTable headers={["Employee", "Date", "Status", "Observation"]} rows={rows.map((row) => [row.employee.fullName, formatDate(row.recordDate), labelize(row.status), row.note || "-"])} />; }

function EmployeeCreateModal(props: { employees: EmployeeRecord[]; error: string; onClose: () => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void; teams: TeamRecord[] }) { return <Modal title="Add Employee" onClose={props.onClose}>{props.error ? <Banner tone="danger">{props.error}</Banner> : null}<EmployeeForm employees={props.employees} teams={props.teams} onSubmit={props.onSubmit} submitLabel="Save employee" /></Modal>; }
function EmployeeDetailModal(props: { employee: EmployeeRecord; error: string; onAttendance: (event: FormEvent<HTMLFormElement>) => void; onClose: () => void; onDeleteFeedback: (feedback: FeedbackRecord) => void; onFeedback: (event: FormEvent<HTMLFormElement>) => void; onUpdate: (event: FormEvent<HTMLFormElement>) => void; onUpdateFeedback: (feedback: FeedbackRecord, form: FormData) => void; supervisor?: EmployeeRecord; teams: TeamRecord[] }) { const employee = props.employee; const score = calculatedScore(employee); return <Modal title={employee.fullName} onClose={props.onClose}>{props.error ? <Banner tone="danger">{props.error}</Banner> : null}<div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]"><section className="space-y-4"><div className="rounded-2xl border border-surface-border p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-xl font-semibold">{employee.fullName}</h3><p className="text-sm text-slate-500">{employee.position || "No position"} · {employee.team?.name || "No team"}</p></div><ScorePill score={score} /></div><div className="mt-4 grid gap-3 md:grid-cols-3"><Info label="Email" value={employee.primaryEmail || "-"} /><Info label="Phone" value={employee.primaryPhone || "-"} /><Info label="Supervisor" value={props.supervisor?.fullName || "-"} /><Info label="Status" value={labelize(employee.employeeStatus)} /><Info label="Department" value={employee.department || "-"} /><Info label="Signal" value={scoreSignal(score)} /></div></div><DetailBlock title="Update employee"><EmployeeForm employee={employee} employees={[]} teams={props.teams} onSubmit={props.onUpdate} submitLabel="Update details" /></DetailBlock><DetailBlock title="Recent feedback">{employee.feedbacks?.length ? employee.feedbacks.map((feedback) => <FeedbackItem feedback={feedback} key={feedback.id} onDelete={props.onDeleteFeedback} onUpdate={props.onUpdateFeedback} />) : <EmptyMini text="No feedback yet." />}</DetailBlock><DetailBlock title="Attendance history">{employee.attendance?.length ? employee.attendance.map((record) => <div className="rounded-xl bg-slate-50 p-3 text-sm" key={record.id}><span className="font-semibold">{labelize(record.status)}</span><span className="text-slate-500"> · {formatDate(record.recordDate)}</span><div className="text-slate-600">{record.note || "No observation"}</div></div>) : <EmptyMini text="No attendance records yet." />}</DetailBlock></section><aside className="space-y-4"><ScoreBreakdown employee={employee} /><FeedbackForm onSubmit={props.onFeedback} title="Record employee feedback" /><AttendanceForm onSubmit={props.onAttendance} /></aside></div></Modal>; }
function TeamCreateModal(props: { error: string; onClose: () => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) { return <Modal title="New Team" onClose={props.onClose}>{props.error ? <Banner tone="danger">{props.error}</Banner> : null}<form className="grid gap-4" onSubmit={props.onSubmit}><Input label="Team name" name="name" required /><label className="block text-sm"><span className="font-medium text-slate-700">{text("Description")}</span><textarea className="mt-1 min-h-24 w-full rounded-lg border border-surface-border px-3 py-2" name="description" placeholder={text("Example: Cleaning crew, night shift, temporary event team...")} /></label><div className="flex justify-end"><button className="rounded-lg bg-slate-950 px-4 py-2 text-sm text-white" type="submit">{text("Create team")}</button></div></form></Modal>; }
function TeamDetailModal(props: { error: string; onClose: () => void; onDeleteFeedback: (feedback: FeedbackRecord) => void; onFeedback: (event: FormEvent<HTMLFormElement>) => void; onOpenEmployee: (id: string) => void; onUpdateFeedback: (feedback: FeedbackRecord, form: FormData) => void; team: TeamCard }) { return <Modal title={props.team.name} onClose={props.onClose}>{props.error ? <Banner tone="danger">{props.error}</Banner> : null}<div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]"><section className="space-y-4"><div className="rounded-2xl border border-surface-border p-4"><p className="text-sm text-slate-500">{props.team.description || "Dynamic People team"}</p><div className="mt-4 grid gap-3 md:grid-cols-3"><QuickMetric label="Members" value={props.team.members.length} /><QuickMetric label="Average score" value={`${props.team.averageScore}%`} /><QuickMetric label="Feedbacks" value={props.team.feedbacks?.length ?? 0} /></div></div><DetailBlock title="Members">{props.team.members.length ? props.team.members.map((member) => <button className="flex w-full items-center justify-between rounded-xl bg-slate-50 p-3 text-left text-sm" key={member.id} type="button" onClick={() => props.onOpenEmployee(member.id)}><span className="font-semibold">{member.fullName}</span><ScorePill score={calculatedScore(member)} /></button>) : <EmptyMini text="No employees assigned to this team yet." />}</DetailBlock><DetailBlock title="Team feedback">{props.team.feedbacks?.length ? props.team.feedbacks.map((feedback) => <FeedbackItem feedback={feedback} key={feedback.id} onDelete={props.onDeleteFeedback} onUpdate={props.onUpdateFeedback} />) : <EmptyMini text="No team feedback yet." />}</DetailBlock></section><aside><FeedbackForm onSubmit={props.onFeedback} title="Record team feedback" /></aside></div></Modal>; }

function EmployeeForm(props: { employee?: EmployeeRecord; employees: EmployeeRecord[]; onSubmit: (event: FormEvent<HTMLFormElement>) => void; submitLabel: string; teams: TeamRecord[] }) { const employee = props.employee; return <form className="grid gap-4 lg:grid-cols-2" onSubmit={props.onSubmit}><Input defaultValue={employee?.firstName} label="First name" name="firstName" required /><Input defaultValue={employee?.lastName} label="Last name" name="lastName" required /><Input defaultValue={employee?.primaryEmail ?? ""} label="Email" name="primaryEmail" type="email" /><Input defaultValue={employee?.primaryPhone ?? ""} label="Phone" name="primaryPhone" /><Input defaultValue={employee?.position ?? ""} label="Position" name="position" /><Input defaultValue={employee?.department ?? ""} label="Department" name="department" /><Select defaultValue={employee?.primaryTeamId ?? ""} label="Team" name="primaryTeamId" optional options={props.teams.map((team) => ({ label: team.name, value: team.id }))} /><Select defaultValue={employee?.supervisorEmployeeId ?? ""} label="Supervisor" name="supervisorEmployeeId" optional options={props.employees.map((item) => ({ label: item.fullName, value: item.id }))} /><Select defaultValue={employee?.employeeStatus ?? "active"} label="Status" name="employeeStatus" options={statuses.map((status) => ({ label: labelize(status), value: status }))} /><Select defaultValue={employee?.employeeType ?? "full_time"} label="Type" name="employeeType" options={["full_time", "part_time", "contractor", "temporary", "intern", "seasonal", "other"].map((type) => ({ label: labelize(type), value: type }))} /><Input defaultValue={toInputDate(employee?.hireDate)} label="Hire date" name="hireDate" type="date" /><Input defaultValue={employee?.performanceScore ?? "70"} label="Manual baseline score" name="performanceScore" type="number" /><div className="flex justify-end lg:col-span-2"><button className="rounded-lg bg-slate-950 px-4 py-2 text-sm text-white" type="submit">{text(props.submitLabel)}</button></div></form>; }
function FeedbackForm(props: { onSubmit: (event: FormEvent<HTMLFormElement>) => void; title: string }) { return <div className="rounded-2xl border border-surface-border p-4"><h3 className="font-semibold">{text(props.title)}</h3><form className="mt-3 space-y-3" onSubmit={props.onSubmit}><Select defaultValue="positive" label="Type" name="type" options={feedbackTypes.map((type) => ({ label: labelize(type), value: type }))} /><Select defaultValue="manager_only" label="Visibility" name="visibility" options={["private", "manager_only", "directors", "employee_visible"].map((visibility) => ({ label: labelize(visibility), value: visibility }))} /><Input label="Date" name="feedbackDate" type="date" /><label className="block text-sm"><span className="font-medium text-slate-700">{text("Comment")}</span><textarea className="mt-1 min-h-24 w-full rounded-lg border border-surface-border px-3 py-2" name="comment" required /></label><button className="w-full rounded-lg bg-slate-950 px-4 py-2 text-sm text-white" type="submit">{text("Save feedback")}</button></form></div>; }
function AttendanceForm(props: { onSubmit: (event: FormEvent<HTMLFormElement>) => void }) { return <div className="rounded-2xl border border-surface-border p-4"><h3 className="font-semibold">{text("Record attendance")}</h3><form className="mt-3 space-y-3" onSubmit={props.onSubmit}><Input defaultValue={new Date().toISOString().slice(0, 10)} label="Date" name="recordDate" required type="date" /><Select defaultValue="present" label="Status" name="status" options={attendanceStatuses.map((status) => ({ label: labelize(status), value: status }))} /><Input label="Observation" name="note" /><button className="w-full rounded-lg bg-slate-950 px-4 py-2 text-sm text-white" type="submit">{text("Save attendance")}</button></form></div>; }
function ScoreBreakdown(props: { employee: EmployeeRecord }) { const parts = scoreParts(props.employee); return <div className="rounded-2xl border border-surface-border p-4"><h3 className="font-semibold">{text("Score model")}</h3><div className="mt-3 space-y-2 text-sm"><ScoreLine label="Manual baseline" value={parts.base} /><ScoreLine label="Positive feedback" value={parts.positive} /><ScoreLine label="Constructive / warning" value={parts.negative} /><ScoreLine label="Attendance" value={parts.attendance} /><div className="border-t pt-2"><ScoreLine label="Final score" value={calculatedScore(props.employee)} strong /></div></div></div>; }

function Modal(props: { children: ReactNode; onClose: () => void; title: string }) { return <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/50 p-4"><section className="max-h-[90vh] w-[94vw] max-w-6xl overflow-auto rounded-panel bg-white p-6 shadow-2xl"><div className="mb-5 flex items-center justify-between gap-3"><h2 className="text-xl font-semibold">{text(props.title)}</h2><button className="rounded-lg border px-3 py-1 text-sm" type="button" onClick={props.onClose}>{text("Close")}</button></div>{props.children}</section></div>; }
function MetricCard(props: { label: string; tone?: "danger" | "success" | "warning"; value: number }) { const tone = props.tone === "danger" ? "text-red-300" : props.tone === "success" ? "text-emerald-300" : props.tone === "warning" ? "text-amber-300" : "text-white"; return <div className="rounded-2xl border border-white/10 bg-white/10 p-4"><div className={`text-3xl font-semibold ${tone}`}>{props.value}</div><div className="mt-1 text-xs font-medium uppercase tracking-wide text-slate-300">{text(props.label)}</div></div>; }
function FilterSelect(props: { label: string; onChange: (value: string) => void; options: Array<{ label: string; value: string }>; value: string }) { return <label className="block text-sm"><span className="font-medium text-slate-700">{text(props.label)}</span><select className="mt-1 w-full rounded-lg border border-surface-border bg-white px-3 py-2" value={props.value} onChange={(event) => props.onChange(event.target.value)}><option value="">{text("All")}</option>{props.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>; }
function Input(props: { defaultValue?: string; label: string; name: string; required?: boolean; type?: string }) { return <label className="block text-sm"><span className="font-medium text-slate-700">{text(props.label)}</span><input className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2" defaultValue={props.defaultValue ?? ""} name={props.name} required={props.required} type={props.type ?? "text"} /></label>; }
function Select(props: { defaultValue?: string; label: string; name: string; optional?: boolean; options: Array<{ label: string; value: string }> }) { return <label className="block text-sm"><span className="font-medium text-slate-700">{text(props.label)}</span><select className="mt-1 w-full rounded-lg border border-surface-border bg-white px-3 py-2" defaultValue={props.defaultValue ?? ""} name={props.name}>{props.optional ? <option value="">{text("Not linked")}</option> : null}{props.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>; }
function Banner(props: { children: string; tone?: "danger" }) { return <div className={`rounded-lg border p-4 text-sm ${props.tone === "danger" ? "border-red-200 bg-red-50 text-red-700" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}>{props.children}</div>; }
function ListState(props: { description: string; title: string }) { return <section className="rounded-panel border border-surface-border bg-white p-8 text-center shadow-sm"><h3 className="text-lg font-semibold">{text(props.title)}</h3><p className="mt-2 text-sm text-slate-500">{text(props.description)}</p></section>; }
function QuickMetric(props: { label: string; value: number | string }) { return <div className="rounded-xl bg-slate-50 p-3"><div className="text-xs font-medium uppercase text-slate-500">{text(props.label)}</div><div className="mt-1 font-semibold text-slate-950">{props.value}</div></div>; }
function Info(props: { label: string; value: string }) { return <div><div className="text-xs font-medium uppercase text-slate-500">{text(props.label)}</div><div className="mt-1 text-sm font-medium text-slate-900">{text(props.value)}</div></div>; }
function DetailBlock(props: { children: ReactNode; title: string }) { return <section className="rounded-2xl border border-surface-border p-4"><h3 className="font-semibold">{text(props.title)}</h3><div className="mt-3 space-y-2">{props.children}</div></section>; }
function EmptyMini(props: { text: string }) { return <div className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-sm text-slate-500">{text(props.text)}</div>; }
function OrgCard(props: { employee: EmployeeRecord; onOpen: (id: string) => void }) { return <button className="rounded-2xl border border-slate-100 bg-slate-50 p-4 text-left hover:border-slate-300" type="button" onClick={() => props.onOpen(props.employee.id)}><div className="font-semibold text-slate-950">{props.employee.fullName}</div><div className="mt-1 text-xs text-slate-500">{props.employee.position || "Employee"}</div><div className="mt-3"><ScorePill score={calculatedScore(props.employee)} /></div></button>; }
function FeedbackItem(props: { feedback: FeedbackRecord; onDelete?: (feedback: FeedbackRecord) => void; onUpdate?: (feedback: FeedbackRecord, form: FormData) => void }) { const [editing, setEditing] = useState(false); if (editing) return <form className="rounded-xl border border-slate-200 bg-white p-3 text-sm" onSubmit={(event) => { event.preventDefault(); props.onUpdate?.(props.feedback, new FormData(event.currentTarget)); setEditing(false); }}><div className="grid gap-3 md:grid-cols-3"><Select defaultValue={props.feedback.type} label="Type" name="type" options={feedbackTypes.map((type) => ({ label: labelize(type), value: type }))} /><Select defaultValue={props.feedback.visibility} label="Visibility" name="visibility" options={["private", "manager_only", "directors", "employee_visible"].map((visibility) => ({ label: labelize(visibility), value: visibility }))} /><Input defaultValue={toInputDate(props.feedback.feedbackDate ?? props.feedback.createdAt)} label="Date" name="feedbackDate" type="date" /></div><label className="mt-3 block text-sm"><span className="font-medium text-slate-700">{text("Comment")}</span><textarea className="mt-1 min-h-20 w-full rounded-lg border border-surface-border px-3 py-2" defaultValue={props.feedback.comment} name="comment" required /></label><div className="mt-3 flex justify-end gap-2"><button className="rounded-lg border px-3 py-1 text-xs" type="button" onClick={() => setEditing(false)}>{text("Cancel")}</button><button className="rounded-lg bg-slate-950 px-3 py-1 text-xs text-white" type="submit">{text("Save")}</button></div></form>; return <div className="rounded-xl bg-slate-50 p-3 text-sm"><div className="flex items-start justify-between gap-3"><div><FeedbackBadge type={props.feedback.type} /> <span className="text-slate-700">{props.feedback.comment}</span><div className="mt-1 text-xs text-slate-500">{formatDate(props.feedback.feedbackDate ?? props.feedback.createdAt)} · {labelize(props.feedback.visibility)}</div></div>{props.onUpdate || props.onDelete ? <div className="flex shrink-0 gap-2"><button className="text-xs text-slate-600 hover:underline" type="button" onClick={() => setEditing(true)}>{text("Edit")}</button><button className="text-xs text-red-600 hover:underline" type="button" onClick={() => props.onDelete?.(props.feedback)}>{text("Delete")}</button></div> : null}</div></div>; }
function FeedbackBadge(props: { type: FeedbackType }) { const colors: Record<FeedbackType, string> = { constructive: "bg-amber-50 text-amber-700", note: "bg-slate-100 text-slate-600", positive: "bg-emerald-50 text-emerald-700", warning: "bg-red-50 text-red-700" }; return <span className={`mr-2 rounded-full px-2 py-0.5 text-xs font-medium ${colors[props.type]}`}>{labelize(props.type)}</span>; }
function StatusBadge(props: { status: EmployeeStatus }) { const colors: Record<EmployeeStatus, string> = { active: "bg-emerald-50 text-emerald-700", inactive: "bg-slate-100 text-slate-600", leave: "bg-amber-50 text-amber-700", terminated: "bg-red-50 text-red-700", vacation: "bg-blue-50 text-blue-700" }; return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${colors[props.status]}`}>{labelize(props.status)}</span>; }
function ScorePill(props: { score: number }) { const color = props.score >= 80 ? "bg-emerald-50 text-emerald-700" : props.score >= 60 ? "bg-amber-50 text-amber-700" : "bg-red-50 text-red-700"; return <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${color}`}>{props.score}%</span>; }
function ScoreLine(props: { label: string; strong?: boolean; value: number }) { return <div className={`flex justify-between ${props.strong ? "font-semibold" : ""}`}><span>{text(props.label)}</span><span>{props.value > 0 ? "+" : ""}{props.value}</span></div>; }
function SimpleTable(props: { headers: string[]; rows: string[][] }) { return <div className="overflow-hidden rounded-panel border border-surface-border bg-white shadow-sm"><table className="min-w-full divide-y divide-slate-100 text-sm"><thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500"><tr>{props.headers.map((header) => <th className="px-4 py-3" key={header}>{text(header)}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{props.rows.map((row, index) => <tr key={index}>{row.map((cell, cellIndex) => <td className="px-4 py-3" key={`${index}-${cellIndex}`}>{text(cell)}</td>)}</tr>)}</tbody></table></div>; }

function employeePayload(form: FormData) { return removeEmpty({ department: stringValue(form, "department"), employeeStatus: stringValue(form, "employeeStatus") || "active", employeeType: stringValue(form, "employeeType") || "full_time", firstName: stringValue(form, "firstName"), hireDate: stringValue(form, "hireDate"), lastName: stringValue(form, "lastName"), performanceScore: Number(stringValue(form, "performanceScore") || 70), position: stringValue(form, "position"), primaryEmail: stringValue(form, "primaryEmail"), primaryPhone: stringValue(form, "primaryPhone"), primaryTeamId: stringValue(form, "primaryTeamId"), supervisorEmployeeId: stringValue(form, "supervisorEmployeeId") }); }
function peopleMetrics(people: EmployeeRecord[], teams: TeamCard[]) { const active = people.filter((employee) => employee.employeeStatus === "active").length; const attendanceIssues = people.filter((employee) => (employee.attendance ?? []).some((item) => item.status === "late" || item.status === "absent")).length; const positiveFeedbacks = people.reduce((sum, employee) => sum + (employee.feedbacks ?? []).filter((item) => item.type === "positive").length, 0); const issues = people.reduce((sum, employee) => sum + (employee.feedbacks ?? []).filter((item) => item.type === "constructive" || item.type === "warning").length, 0) + attendanceIssues; const averageScore = people.length ? Math.round(people.reduce((sum, employee) => sum + calculatedScore(employee), 0) / people.length) : 0; return { active, attendanceIssues, averageScore, issues, positiveFeedbacks, teams: teams.length, total: people.length }; }
function teamCards(people: EmployeeRecord[], teams: TeamRecord[], feedbacks: Record<string, FeedbackRecord[]>): TeamCard[] { return teams.map((team) => { const members = people.filter((employee) => employee.primaryTeamId === team.id); const averageScore = members.length ? Math.round(members.reduce((sum, member) => sum + calculatedScore(member), 0) / members.length) : 0; return { ...team, averageScore, feedbacks: feedbacks[team.id] ?? [], manager: members.find((member) => member.position?.toLowerCase().includes("manager") || member.position?.toLowerCase().includes("supervisor"))?.fullName, members }; }); }
function calculatedScore(employee: EmployeeRecord) { const parts = scoreParts(employee); return Math.max(0, Math.min(100, parts.base + parts.positive + parts.negative + parts.attendance)); }
function scoreParts(employee: EmployeeRecord) { const feedbacks = employee.feedbacks ?? []; const attendance = employee.attendance ?? []; const base = Number.parseInt(employee.performanceScore || "70", 10) || 70; const positive = Math.min(20, feedbacks.filter((item) => item.type === "positive").length * 4); const negative = feedbacks.reduce((sum, item) => sum + (item.type === "warning" ? -12 : item.type === "constructive" ? -5 : 0), 0); const attendanceScore = attendance.reduce((sum, item) => sum + (item.status === "absent" ? -10 : item.status === "late" ? -4 : item.status === "present" ? 1 : 0), 0); return { attendance: Math.max(-30, Math.min(10, attendanceScore)), base, negative: Math.max(-35, negative), positive }; }
function scoreSignal(score: number) { return text(score >= 85 ? "Premiar / reter" : score >= 70 ? "Bom desempenho" : score >= 55 ? "Coaching recomendado" : "Risco operacional"); }
function formatDate(value?: string | null) { return value ? new Date(value).toLocaleDateString() : "-"; }
function toInputDate(value?: string | null) { return value ? new Date(value).toISOString().slice(0, 10) : ""; }
function labelize(value: string) { return text(value.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase())); }
function stringValue(form: FormData, key: string) { return String(form.get(key) ?? "").trim(); }
function removeEmpty<T extends Record<string, unknown>>(input: T) { return Object.fromEntries(Object.entries(input).filter(([, value]) => value !== "" && value !== undefined)) as Partial<T>; }
function getApiErrorMessage(payload: unknown) { return typeof payload === "object" && payload && "message" in payload ? String((payload as { message?: unknown }).message) : "Request failed"; }
