import { fetchJson } from "@scalyns/sdk";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";

interface JobberConnectorSummary { id: string; label: string; lastSyncAt?: string | null; status: string }
interface JobberClient { jobberId: string; jobberWebUri?: string | null; name?: string | null; primaryEmail?: string | null; primaryPhone?: string | null; syncedAt?: string }
interface JobberJob { clientName?: string | null; completedAt?: string | null; jobNumber?: string | null; jobStatus?: string | null; jobberId: string; jobberWebUri?: string | null; startAt?: string | null; syncedAt?: string; title?: string | null; total?: string | null }
interface JobberVisit { clientName?: string | null; completedAt?: string | null; endAt?: string | null; isComplete?: string | null; jobNumber?: string | null; jobberId: string; jobberWebUri?: string | null; startAt?: string | null; title?: string | null; visitStatus?: string | null }
interface CrmContact { email?: string | null; fullName?: string | null; id: string; phone?: string | null; primaryEmail?: string | null; primaryPhone?: string | null }
interface CrmLead { id: string; source?: string | null; stageId?: string; status: string; title: string; valueAmount?: string | null; valueCurrency?: string | null }
interface TargetStage { id: string; name: string; type?: string }
interface ReconciliationPayload {
  connected: boolean;
  connector?: JobberConnectorSummary;
  queues: {
    clientsMissingCrmContact: Array<{ confidence?: number; jobberClient: JobberClient; reason: string }>;
    completedJobsWithOpenCrmLead: Array<{ confidence?: number; crmLead: CrmLead; jobberJob: JobberJob; strategy?: string }>;
    existingCrmCardsWithJobberActivity: Array<{ confidence?: number; crmLead: CrmLead; jobberJob: JobberJob; strategy?: string }>;
    jobsMissingCrmLead: Array<{ confidence?: number; jobberJob: JobberJob; reason: string }>;
    recurringClientSignals: Array<{ avgDays: number; crmLead: CrmLead; jobCount: number; lastJobAt: string; recurringTag: string; targetStage?: TargetStage }>;
    serviceProgressLeads: Array<{ confidence?: number; crmLead: CrmLead; jobberVisit: JobberVisit; serviceStatus: string; strategy?: string; targetStage: TargetStage }>;
  };
  summary?: { clientsImported: number; contactsChecked: number; jobsImported: number; leadsChecked: number; visitsImported?: number };
}

export function JobberReconciliationPage(props: { onOpenConnectors: () => void; workspaceId: string }) {
  const [data, setData] = useState<ReconciliationPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [actionLoading, setActionLoading] = useState("");

  useEffect(() => { void load(); }, [props.workspaceId]);

  async function load() {
    setLoading(true);
    setError("");
    try {
      const response = await fetchJson("/connectors/jobber/reconciliation", { workspaceId: props.workspaceId });
      const payload = await response.json();
      if (!response.ok) { setError(payload.error ?? "Could not load Jobber reconciliation."); return; }
      setData(payload as ReconciliationPayload);
    } catch {
      setError("Could not load Jobber reconciliation.");
    } finally {
      setLoading(false);
    }
  }

  async function runAction(action: ReviewActionKind, input: { crmId?: string; jobberId: string; stageId?: string }) {
    setActionLoading(`${action}:${input.jobberId}:${input.crmId ?? ""}`);
    setError("");
    setNotice("");
    const path = `/connectors/jobber/actions/${action}`;
    const serviceProgressItem = action === "move-stage" ? data?.queues.serviceProgressLeads.find((item) => item.jobberVisit.jobberId === input.jobberId && item.crmLead.id === input.crmId) : undefined;
    const recurringItem = action === "apply-recurring" ? data?.queues.recurringClientSignals.find((item) => item.crmLead.id === input.crmId) : undefined;
    const body = action === "create-contact" ? { jobberClientId: input.jobberId } : action === "link-contact" ? { contactId: input.crmId, jobberClientId: input.jobberId } : action === "create-lead" ? { jobberJobId: input.jobberId } : action === "link-lead" ? { jobberJobId: input.jobberId, leadId: input.crmId } : action === "move-stage" ? { jobberVisitId: input.jobberId, leadId: input.crmId, stageId: input.stageId ?? serviceProgressItem?.targetStage.id } : action === "apply-recurring" ? { leadId: input.crmId, stageId: input.stageId ?? recurringItem?.targetStage?.id, tag: recurringItem?.recurringTag } : { jobberJobId: input.jobberId, leadId: input.crmId };
    try {
      const response = await fetchJson(path, { body, csrf: true, method: "POST", workspaceId: props.workspaceId });
      const payload = await response.json();
      if (!response.ok) { setError(payload.error ?? "Could not complete Jobber action."); return; }
      setNotice(payload.duplicate ? "CRM record already exists. The queue was refreshed." : action.startsWith("link-") ? "Existing CRM record linked to Jobber. The queue was refreshed." : action === "review-stage" || action === "move-stage" || action === "apply-recurring" ? "CRM lead updated after Jobber review. The queue was refreshed." : "CRM record created from Jobber. The queue was refreshed.");
      await load();
    } catch {
      setError("Could not complete Jobber action.");
    } finally {
      setActionLoading("");
    }
  }

  const queues = data?.queues ?? { clientsMissingCrmContact: [], completedJobsWithOpenCrmLead: [], existingCrmCardsWithJobberActivity: [], jobsMissingCrmLead: [], recurringClientSignals: [], serviceProgressLeads: [] };
  const totalIssues = queues.clientsMissingCrmContact.length + queues.jobsMissingCrmLead.length + queues.completedJobsWithOpenCrmLead.length + queues.serviceProgressLeads.length + queues.recurringClientSignals.length;

  if (loading) return <div className="flex items-center justify-center py-20 text-sm text-slate-500">Loading Jobber reconciliation...</div>;

  if (!data?.connected) {
    return (
      <div className="mx-auto max-w-5xl space-y-6">
        <HeroCard tone="setup" title="Connect Jobber to unlock operational reconciliation" eyebrow="Jobber + CRM" description="This page appears after Jobber is connected. Once connected and synced, Scalyns compares Jobber clients and jobs against CRM contacts and leads without changing records automatically." />
        <div className="rounded-3xl border border-dashed border-emerald-200 bg-emerald-50 p-6">
          <h3 className="text-lg font-semibold text-emerald-950">Setup checklist</h3>
          <div className="mt-4 grid gap-3 md:grid-cols-3">
            <SetupStep number="1" title="Connect OAuth" text="Save Client ID/Secret and authorize Jobber." />
            <SetupStep number="2" title="Run Sync" text="Import clients, requests, jobs, visits and invoices." />
            <SetupStep number="3" title="Review queues" text="Resolve missing contacts, missing leads and completed jobs." />
          </div>
          <button className="mt-5 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800" type="button" onClick={props.onOpenConnectors}>Open connectors</button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <HeroCard
        tone="active"
        eyebrow="JSM operations"
        title="Jobber reconciliation"
        description="A daily command center for checking whether operational work in Jobber is reflected in Scalyns CRM. Nothing is changed automatically; each card is a review queue for the team."
        aside={<div className="rounded-2xl bg-white/15 p-4 text-sm"><div className="text-white/70">Connected app</div><div className="mt-1 font-semibold">{data.connector?.label ?? "Jobber"}</div><div className="mt-2 text-white/70">Last sync</div><div className="font-medium">{data.connector?.lastSyncAt ? new Date(data.connector.lastSyncAt).toLocaleString() : "Run Sync in Connectors"}</div></div>}
      />

      {error ? <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div> : null}
      {notice ? <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div> : null}

      <div className="grid gap-4 lg:grid-cols-4">
        <MetricCard label="Open review items" value={totalIssues} tone={totalIssues ? "amber" : "green"} />
        <MetricCard label="Jobber clients imported" value={data.summary?.clientsImported ?? 0} />
        <MetricCard label="Jobber jobs imported" value={data.summary?.jobsImported ?? 0} />
        <MetricCard label="CRM records checked" value={(data.summary?.contactsChecked ?? 0) + (data.summary?.leadsChecked ?? 0)} />
      </div>

      <div className="grid gap-5 xl:grid-cols-2 2xl:grid-cols-4">
        <ReviewQueue
          accent="emerald"
          title="Recurring client signals"
          description="Jobber history suggests recurring work. Apply the recurring tag and optionally move the CRM card to the configured recurring stage."
          empty="No recurring client signal detected from imported Jobber jobs."
          items={queues.recurringClientSignals.map((item) => ({
            key: item.crmLead.id,
            title: item.crmLead.title,
            meta: `${item.jobCount} jobs · avg ${item.avgDays} days · tag ${item.recurringTag}`,
            note: `Last Jobber job ${new Date(item.lastJobAt).toLocaleDateString()}${item.targetStage ? ` · target stage ${item.targetStage.name}` : ""}`,
            action: item.targetStage ? `Tag + move to ${item.targetStage.name}` : `Add ${item.recurringTag} tag`,
            actionKey: `apply-recurring:${item.crmLead.id}`,
            actionKind: "apply-recurring",
            crmId: item.crmLead.id,
            jobberId: item.crmLead.id,
            stageId: item.targetStage?.id,
          }))}
          actionLoading={actionLoading}
          onAction={runAction}
          workspaceId={props.workspaceId}
        />
        <ReviewQueue
          accent="blue"
          title="Existing CRM cards with Jobber activity"
          description="These Jobber jobs already match CRM cards in some pipeline. Use this as a review list before deciding operational movement."
          empty="No matched CRM card has imported Jobber activity yet."
          items={queues.existingCrmCardsWithJobberActivity.map((item) => ({
            key: item.jobberJob.jobberId,
            title: jobTitle(item.jobberJob),
            meta: `${item.crmLead.title} · ${item.jobberJob.jobStatus ?? "Jobber activity"}`,
            note: item.strategy ? `Matched by ${item.strategy}` : "Matched to an existing CRM card.",
            href: item.jobberJob.jobberWebUri,
            action: "Review only",
            confidence: item.confidence,
            jobberId: item.jobberJob.jobberId,
          }))}
          actionLoading={actionLoading}
          onAction={runAction}
          workspaceId={props.workspaceId}
        />
        <ReviewQueue
          accent="amber"
          title="Service scheduled or completed"
          description="Jobber visits show service progress while the matching CRM lead is still in another sales stage. Move only after review."
          empty="No Jobber service progress is waiting for a CRM stage update."
          items={queues.serviceProgressLeads.map((item) => ({
            key: item.jobberVisit.jobberId,
            title: visitTitle(item.jobberVisit),
            meta: `${item.crmLead.title} -> ${item.targetStage.name}`,
            note: [item.serviceStatus === "completed" ? "Service completed" : "Service scheduled", item.jobberVisit.visitStatus, item.jobberVisit.startAt ? new Date(item.jobberVisit.startAt).toLocaleString() : ""].filter(Boolean).join(" · "),
            href: item.jobberVisit.jobberWebUri,
            action: `Move to ${item.targetStage.name}`,
            actionKey: `move-stage:${item.jobberVisit.jobberId}:${item.crmLead.id}`,
            actionKind: "move-stage",
            confidence: item.confidence,
            crmId: item.crmLead.id,
            jobberId: item.jobberVisit.jobberId,
            stageId: item.targetStage.id,
          }))}
          actionLoading={actionLoading}
          onAction={runAction}
          workspaceId={props.workspaceId}
        />
        <ReviewQueue
          accent="emerald"
          title="Clients missing CRM contact"
          description="Create or link these contacts before sales and office follow-up happens in two places."
          empty="All imported Jobber clients appear to have a CRM contact match."
          items={queues.clientsMissingCrmContact.map((item) => ({
            key: item.jobberClient.jobberId,
            title: item.jobberClient.name || "Unnamed Jobber client",
            meta: [item.jobberClient.primaryEmail, item.jobberClient.primaryPhone].filter(Boolean).join(" · ") || "No email/phone imported",
            note: item.reason,
            href: item.jobberClient.jobberWebUri,
            action: "Create contact",
            actionKey: `create-contact:${item.jobberClient.jobberId}`,
            actionKind: "create-contact",
            confidence: item.confidence,
            jobberId: item.jobberClient.jobberId,
            linkKind: "link-contact",
            searchPlaceholder: "Search CRM contacts",
          }))}
          actionLoading={actionLoading}
          onAction={runAction}
          workspaceId={props.workspaceId}
        />
        <ReviewQueue
          accent="blue"
          title="Jobs missing CRM lead"
          description="These jobs exist in Jobber, but Scalyns could not confidently find a matching CRM lead."
          empty="All imported Jobber jobs have a likely CRM lead match."
          items={queues.jobsMissingCrmLead.map((item) => ({
            key: item.jobberJob.jobberId,
            title: jobTitle(item.jobberJob),
            meta: [item.jobberJob.clientName, item.jobberJob.jobStatus, item.jobberJob.total ? moneyish(item.jobberJob.total) : ""].filter(Boolean).join(" · "),
            note: item.reason,
            href: item.jobberJob.jobberWebUri,
            action: "Create lead",
            actionKey: `create-lead:${item.jobberJob.jobberId}`,
            actionKind: "create-lead",
            confidence: item.confidence,
            jobberId: item.jobberJob.jobberId,
            linkKind: "link-lead",
            searchPlaceholder: "Search CRM leads",
          }))}
          actionLoading={actionLoading}
          onAction={runAction}
          workspaceId={props.workspaceId}
        />
        <ReviewQueue
          accent="violet"
          title="Completed jobs with open CRM lead"
          description="Jobber suggests work is complete, but the matching CRM lead is still open. Review before marking won/closed."
          empty="No completed Jobber jobs are matched to open CRM leads."
          items={queues.completedJobsWithOpenCrmLead.map((item) => ({
            key: item.jobberJob.jobberId,
            title: jobTitle(item.jobberJob),
            meta: `${item.crmLead.title} · CRM ${item.crmLead.status}`,
            note: item.jobberJob.completedAt ? `Completed ${new Date(item.jobberJob.completedAt).toLocaleDateString()}` : "Jobber status indicates completed.",
            href: item.jobberJob.jobberWebUri,
            action: "Move CRM lead to Won",
            actionKey: `review-stage:${item.jobberJob.jobberId}:${item.crmLead.id}`,
            actionKind: "review-stage",
            confidence: item.confidence,
            crmId: item.crmLead.id,
            jobberId: item.jobberJob.jobberId,
          }))}
          actionLoading={actionLoading}
          onAction={runAction}
          workspaceId={props.workspaceId}
        />
      </div>

      <section className="rounded-3xl border border-surface-border bg-white p-6 shadow-sm">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h3 className="text-lg font-semibold text-slate-950">Recommended JSM workflow</h3>
            <p className="mt-1 max-w-3xl text-sm text-slate-500">Use this page after each Jobber sync. The office team reviews exceptions, links or creates CRM records, then sales/management can trust dashboards without Jobber becoming the CRM source of truth.</p>
          </div>
          <div className="flex gap-2">
            <button className="rounded-xl border border-surface-border px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50" type="button" onClick={() => void load()}>Refresh</button>
            <button className="rounded-xl bg-slate-950 px-4 py-2 text-sm font-semibold text-white" type="button" onClick={props.onOpenConnectors}>Run sync</button>
          </div>
        </div>
      </section>
    </div>
  );
}

function HeroCard(props: { aside?: ReactNode; description: string; eyebrow: string; title: string; tone: "active" | "setup" }) {
  const gradient = props.tone === "active" ? "from-slate-950 via-emerald-950 to-slate-900" : "from-emerald-900 via-slate-900 to-slate-950";
  return <section className={`overflow-hidden rounded-[32px] bg-gradient-to-br ${gradient} p-7 text-white shadow-xl`}><div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between"><div><p className="text-xs font-semibold uppercase tracking-[0.28em] text-emerald-200">{props.eyebrow}</p><h1 className="mt-3 max-w-3xl text-3xl font-semibold tracking-tight md:text-4xl">{props.title}</h1><p className="mt-3 max-w-3xl text-sm leading-6 text-slate-200">{props.description}</p></div>{props.aside}</div></section>;
}

function MetricCard(props: { label: string; tone?: "amber" | "green"; value: number }) {
  const tone = props.tone === "amber" ? "border-amber-200 bg-amber-50 text-amber-900" : props.tone === "green" ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-surface-border bg-white text-slate-950";
  return <div className={`rounded-2xl border p-5 shadow-sm ${tone}`}><div className="text-xs font-semibold uppercase tracking-[0.18em] opacity-70">{props.label}</div><div className="mt-3 text-3xl font-semibold">{props.value}</div></div>;
}

type ReviewActionKind = "apply-recurring" | "create-contact" | "create-lead" | "link-contact" | "link-lead" | "move-stage" | "review-stage";
type ReviewItem = { action: string; actionKey?: string; actionKind?: ReviewActionKind; confidence?: number; crmId?: string; href?: string | null; jobberId?: string; key: string; linkKind?: "link-contact" | "link-lead"; meta: string; note: string; searchPlaceholder?: string; stageId?: string; title: string };

function ReviewQueue(props: { accent: "amber" | "blue" | "emerald" | "violet"; actionLoading: string; description: string; empty: string; items: ReviewItem[]; onAction: (action: ReviewActionKind, input: { crmId?: string; jobberId: string; stageId?: string }) => Promise<void>; title: string; workspaceId: string }) {
  const accent = props.accent === "emerald" ? "bg-emerald-500" : props.accent === "blue" ? "bg-blue-500" : props.accent === "amber" ? "bg-amber-500" : "bg-violet-500";
  return <section className="flex min-h-[420px] flex-col rounded-3xl border border-surface-border bg-white p-5 shadow-sm"><div className="flex items-start gap-3"><span className={`mt-1 h-3 w-3 rounded-full ${accent}`} /><div><h3 className="font-semibold text-slate-950">{props.title}</h3><p className="mt-1 text-sm leading-5 text-slate-500">{props.description}</p></div></div><div className="mt-4 flex-1 space-y-3">{props.items.length === 0 ? <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-5 text-sm text-slate-500">{props.empty}</div> : props.items.map((item) => <ReviewCard actionLoading={props.actionLoading} item={item} key={item.key} onAction={props.onAction} workspaceId={props.workspaceId} />)}</div></section>;
}

function ReviewCard(props: { actionLoading: string; item: ReviewItem; onAction: (action: ReviewActionKind, input: { crmId?: string; jobberId: string; stageId?: string }) => Promise<void>; workspaceId: string }) {
  const [linking, setLinking] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Array<CrmContact | CrmLead>>([]);
  const canRun = Boolean(props.item.actionKind && props.item.jobberId);
  const loading = props.item.actionKey ? props.actionLoading === props.item.actionKey : false;
  useEffect(() => {
    if (!linking || !props.item.linkKind || !query.trim()) { setResults([]); return; }
    const timer = setTimeout(async () => {
      const path = props.item.linkKind === "link-contact" ? `/contacts/search?q=${encodeURIComponent(query)}&limit=8` : `/leads/search?q=${encodeURIComponent(query)}`;
      const response = await fetchJson(path, { workspaceId: props.workspaceId });
      if (!response.ok) return;
      const payload = await response.json();
      setResults(props.item.linkKind === "link-contact" ? (payload.contacts ?? []).map((item: { contact: CrmContact }) => item.contact) : payload.leads ?? []);
    }, 250);
    return () => clearTimeout(timer);
  }, [linking, props.item.linkKind, props.workspaceId, query]);
  return <article className="rounded-2xl border border-slate-200 bg-slate-50 p-4"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><div className="flex items-center gap-2"><h4 className="truncate text-sm font-semibold text-slate-950">{props.item.title}</h4>{typeof props.item.confidence === "number" ? <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-500">{props.item.confidence}% match</span> : null}</div><p className="mt-1 text-xs text-slate-500">{props.item.meta}</p></div>{props.item.href ? <a className="shrink-0 rounded-lg border border-surface-border bg-white px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100" href={props.item.href} rel="noreferrer" target="_blank">Jobber</a> : null}</div><p className="mt-3 rounded-xl bg-white px-3 py-2 text-xs leading-5 text-slate-600">{props.item.note}</p><div className="mt-3 grid gap-2 sm:grid-cols-2"><button className={`rounded-xl px-3 py-2 text-xs font-semibold text-white ${canRun ? "bg-slate-950 hover:bg-slate-800 disabled:opacity-60" : "bg-slate-400 opacity-60"}`} disabled={!canRun || loading} type="button" onClick={() => { if (props.item.actionKind && props.item.jobberId) void props.onAction(props.item.actionKind, { crmId: props.item.crmId, jobberId: props.item.jobberId }); }}>{loading ? "Working..." : props.item.action}</button>{props.item.linkKind ? <button className="rounded-xl border border-surface-border bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100" type="button" onClick={() => setLinking(!linking)}>Link existing</button> : null}</div>{linking && props.item.linkKind ? <div className="mt-3 rounded-xl border border-slate-200 bg-white p-3"><input className="w-full rounded-lg border border-surface-border px-3 py-2 text-xs" placeholder={props.item.searchPlaceholder ?? "Search CRM"} value={query} onChange={(event) => setQuery(event.target.value)} />{query.trim() ? <div className="mt-2 max-h-44 overflow-auto rounded-lg border border-slate-100">{results.length ? results.map((result) => <button className="block w-full px-3 py-2 text-left text-xs hover:bg-slate-50" key={result.id} type="button" onClick={() => { if (props.item.linkKind && props.item.jobberId) void props.onAction(props.item.linkKind, { crmId: result.id, jobberId: props.item.jobberId }); }}>{recordLabel(result)}</button>) : <div className="px-3 py-3 text-xs text-slate-400">No CRM records found.</div>}</div> : null}</div> : null}</article>;
}

function SetupStep(props: { number: string; text: string; title: string }) {
  return <div className="rounded-2xl bg-white p-4"><div className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-700 text-sm font-semibold text-white">{props.number}</div><h4 className="mt-3 font-semibold text-emerald-950">{props.title}</h4><p className="mt-1 text-sm text-emerald-800">{props.text}</p></div>;
}

function jobTitle(job: JobberJob) {
  return [job.jobNumber ? `#${job.jobNumber}` : "", job.title || "Jobber job"].filter(Boolean).join(" · ");
}

function visitTitle(visit: JobberVisit) {
  return [visit.jobNumber ? `#${visit.jobNumber}` : "", visit.title || visit.clientName || "Jobber visit"].filter(Boolean).join(" · ");
}

function moneyish(value: string) {
  const amount = Number(value);
  return Number.isFinite(amount) ? amount.toLocaleString("en-US", { currency: "USD", style: "currency" }) : value;
}

function recordLabel(record: CrmContact | CrmLead) {
  if ("title" in record) return `${record.title}${record.source ? ` · ${record.source}` : ""}`;
  const name = record.fullName || "Unnamed contact";
  return `${name}${record.primaryEmail || record.email ? ` · ${record.primaryEmail ?? record.email}` : ""}${record.primaryPhone || record.phone ? ` · ${record.primaryPhone ?? record.phone}` : ""}`;
}
