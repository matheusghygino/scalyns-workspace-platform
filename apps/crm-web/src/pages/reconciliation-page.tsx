import { fetchJson } from "@scalyns/sdk";
import { Alert, Badge, Button, Card, EmptyState } from "@scalyns/ui";
import { useCallback, useEffect, useState } from "react";
import { crmText as text } from "../use-crm-locale";

interface ReconciliationData {
  activities: { open: number; overdue: number; unassigned: number };
  duplicates: Array<{ contacts: Array<{ email: string | null; id: string; name: string | null; phone: string | null }>; key: string; kind: "email" | "phone" }>;
  generatedAt: string;
  leadDuplicates: Array<{ contactId: string; contactName: string | null; kind: "customer" | "sales"; survivorLeadId: string; leads: Array<{ createdAt: string; id: string; pipelineId: string; pipelineName: string; stageId: string; stageName: string; status: string; title: string }> }>;
  misstaged: Array<{ contactId: string | null; firstServiceAt: string | null; leadId: string; pipelineId: string; serviceCount: number; stageId: string; stageName: string; title: string }>;
  phoneOnly: Array<{ id: string; name: string | null; phone: string | null }>;
  pipelines: Array<{ id: string; name: string; purpose: string; stages: Array<{ count: number; id: string; key: string; name: string; order: number; type: string }> }>;
  workRequests: { open: number; overdue: number; unassigned: number };
}

export function ReconciliationPage({ workspaceId }: { workspaceId: string }) {
  const [data, setData] = useState<ReconciliationData | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async (signal?: AbortSignal) => {
    const response = await fetchJson("/reconciliation", { workspaceId, signal, cache: "no-store" });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || payload.message || "reconciliation_failed");
    setData(payload as ReconciliationData);
  }, [workspaceId]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal).catch((failure: unknown) => { if (!controller.signal.aborted) setError(message(failure)); });
    return () => controller.abort();
  }, [load]);

  async function run(operation: "lifecycle" | "merge") {
    if (busy) return;
    setBusy(operation); setError(""); setNotice("");
    try {
      const path = operation === "lifecycle" ? "/lifecycle/reconcile" : "/reconciliation/reconcile-duplicates";
      const response = await fetchJson(path, { workspaceId, method: "POST", csrf: true, body: {} });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || payload.message || "reconciliation_action_failed");
      const result = payload as { contactsChecked?: number; customersMoved?: number; customersCreated?: number; contactsMerged?: number; leadsMerged?: number };
      setNotice(operation === "lifecycle"
        ? text(`${result.contactsChecked ?? 0} contacts checked · ${result.customersCreated ?? 0} customer cards created · ${result.customersMoved ?? 0} moved/completed.`, `${result.contactsChecked ?? 0} contatos verificados · ${result.customersCreated ?? 0} cards de cliente criados · ${result.customersMoved ?? 0} movidos/concluídos.`)
        : text(`${result.contactsMerged ?? 0} duplicate contacts and ${result.leadsMerged ?? 0} duplicate cards reconciled.`, `${result.contactsMerged ?? 0} contatos duplicados e ${result.leadsMerged ?? 0} cards duplicados reconciliados.`));
      await load();
    } catch (failure) { setError(message(failure)); }
    finally { setBusy(""); }
  }

  const contactDuplicates = (data?.duplicates.length ?? 0) + (data?.phoneOnly.length ?? 0);
  const cardDuplicates = data?.leadDuplicates.length ?? 0;
  const pending = (data?.misstaged.length ?? 0) + contactDuplicates + cardDuplicates;

  return <div className="min-w-0 space-y-4">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-text-primary">{text("CRM reconciliation", "Conciliação do CRM")}</h1>
        <p className="mt-1 max-w-3xl text-sm text-text-muted">{text("Audit pipelines, duplicate contacts, activities and work requests before trusting the CRM numbers. Fixing is explicit and audited.", "Audite pipelines, contatos duplicados, atividades e demandas antes de confiar nos números do CRM. A correção é explícita e auditada.")}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={Boolean(busy)} onClick={() => void run("lifecycle")}>{busy === "lifecycle" ? text("Fixing…", "Corrigindo…") : text("Fix classifications", "Corrigir classificações")}</Button>
        <Button size="sm" variant="primary" disabled={Boolean(busy) || !(contactDuplicates || cardDuplicates)} onClick={() => void run("merge")}>{busy === "merge" ? text("Merging…", "Mesclando…") : text("Merge confirmed identities", "Mesclar identidades confirmadas")}</Button>
      </div>
    </header>
    {error ? <Alert tone="danger">{error}</Alert> : null}
    {notice ? <Alert tone="success">{notice}</Alert> : null}
    {!data ? <p className="text-sm text-text-muted" role="status">{text("Loading reconciliation…", "Carregando conciliação…")}</p> : <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[[text("Pending fixes", "Correções pendentes"), pending], [text("Misclassified clients", "Clientes mal classificados"), data.misstaged.length], [text("Duplicate cards", "Cards duplicados"), cardDuplicates], [text("Open activities", "Atividades abertas"), data.activities.open]].map(([label, value]) => <div className="rounded-xl border border-surface-border bg-surface-panel p-4" key={String(label)}><p className="text-xs text-text-muted">{label}</p><p className="mt-2 text-2xl font-semibold tabular-nums">{value}</p></div>)}
      </div>

      <Card title={text("Pipelines by stage", "Pipelines por etapa")} description={text("Lead counts per stage. Compare with the expected stage for scheduled, completed and recurring customers.", "Contagem de leads por etapa. Compare com a etapa esperada para clientes agendados, concluídos e recorrentes.")}>
        <div className="grid gap-4 lg:grid-cols-2">{data.pipelines.map((pipeline) => <div className="rounded-lg border border-surface-border p-3" key={pipeline.id}>
          <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold">{pipeline.name}</p><Badge>{pipeline.purpose}</Badge></div>
          <table className="mt-3 w-full text-left text-xs"><thead className="text-text-muted"><tr><th className="py-1">{text("Stage", "Etapa")}</th><th>{text("Type", "Tipo")}</th><th className="text-right">{text("Leads", "Leads")}</th></tr></thead><tbody>{pipeline.stages.map((stage) => <tr className="border-t border-surface-border" key={stage.id}><td className="py-1.5 pr-2">{stage.name}</td><td className="text-text-muted">{stage.type}</td><td className="text-right tabular-nums">{stage.count}</td></tr>)}</tbody></table>
        </div>)}</div>
      </Card>

      <Card title={text("Clients still in the first stage", "Clientes ainda na primeira etapa")} description={text("Open opportunities with completed services that should already be classified as clients/review.", "Oportunidades abertas com serviços concluídos que já deveriam estar classificadas como clientes/revisão.")}>
        {data.misstaged.length ? <div className="overflow-x-auto"><table className="w-full min-w-[620px] text-left text-xs"><thead className="text-text-muted"><tr><th className="py-2">{text("Lead", "Lead")}</th><th>{text("Stage", "Etapa")}</th><th>{text("Completed services", "Serviços concluídos")}</th><th>{text("First service", "Primeiro serviço")}</th></tr></thead><tbody>{data.misstaged.slice(0, 100).map((row) => <tr className="border-t border-surface-border" key={row.leadId}><td className="py-2 pr-3"><a className="text-brand underline" href={`?page=pipeline&leadId=${row.leadId}&workspaceId=${workspaceId}`}>{row.title}</a></td><td>{row.stageName}</td><td>{row.serviceCount}</td><td>{row.firstServiceAt ? new Date(row.firstServiceAt).toLocaleDateString(document.documentElement.lang) : "—"}</td></tr>)}</tbody></table></div> : <EmptyState title={text("No client is stuck in the first stage.", "Nenhum cliente preso na primeira etapa.")} />}
      </Card>

      <Card title={text("Duplicate contacts", "Contatos duplicados")} description={text("Only exact normalized phone or e-mail groups are merged. Names, companies and addresses do not prove identity. Merging keeps the named/oldest record and moves leads, conversations and service history.", "Somente grupos com telefone ou e-mail normalizado idêntico são mesclados. Nome, empresa e endereço não comprovam identidade. A mesclagem mantém o registro nomeado/mais antigo e move leads, conversas e histórico de serviço.")}>
        {data.duplicates.length || data.phoneOnly.length ? <div className="space-y-3">
          {data.duplicates.map((group) => <div className="rounded-lg border border-surface-border p-3" key={`${group.kind}:${group.key}`}><p className="text-xs font-semibold">{group.kind === "phone" ? text("Phone", "Telefone") : text("E-mail", "E-mail")}: {group.key}</p><ul className="mt-2 space-y-1 text-xs text-text-muted">{group.contacts.map((contact) => <li key={contact.id}>{contact.name || text("Unnamed", "Sem nome")} · {contact.phone || "—"} · {contact.email || "—"}</li>)}</ul></div>)}
          {data.phoneOnly.map((contact) => <div className="rounded-lg border border-warning-border bg-warning-soft p-3 text-xs" key={contact.id}>{text("Phone-only contact", "Contato só com telefone")}: {contact.phone || contact.name}</div>)}
        </div> : <EmptyState title={text("No duplicate contacts found.", "Nenhum contato duplicado encontrado.")} />}
      </Card>

      <Card title={text("Duplicate operational cards", "Cards operacionais duplicados")} description={text("Sales keeps one active opportunity per person and Customers keeps one operational card. Won/lost sales from different cycles are preserved.", "Sales mantém uma oportunidade ativa por pessoa e Clientes mantém um card operacional. Vendas won/lost de ciclos diferentes são preservadas.")}>
        {data.leadDuplicates.length ? <div className="space-y-3">{data.leadDuplicates.map((group) => <div className="rounded-lg border border-surface-border p-3" key={`${group.kind}:${group.contactId}`}>
          <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold">{group.contactName || text("Unnamed contact", "Contato sem nome")}</p><Badge>{group.kind === "sales" ? "Sales" : text("Customers", "Clientes")}</Badge></div>
          <ul className="mt-2 space-y-1 text-xs text-text-muted">{group.leads.map((lead) => <li key={lead.id}><a className="text-brand underline" href={`?page=pipeline&leadId=${lead.id}&workspaceId=${workspaceId}`}>{lead.title}</a> · {lead.pipelineName} / {lead.stageName}{lead.id === group.survivorLeadId ? ` · ${text("kept", "mantido")}` : ""}</li>)}</ul>
        </div>)}</div> : <EmptyState title={text("No duplicate operational cards found.", "Nenhum card operacional duplicado encontrado.")} />}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={text("Activities", "Atividades")}><div className="grid grid-cols-3 gap-2 text-center text-xs">{[["open", data.activities.open], ["overdue", data.activities.overdue], ["unassigned", data.activities.unassigned]].map(([label, value]) => <div className="rounded-lg border border-surface-border p-3" key={String(label)}><p className="text-text-muted">{text(String(label), String(label))}</p><p className="mt-1 text-xl font-semibold tabular-nums">{value}</p></div>)}</div></Card>
        <Card title={text("Work requests", "Demandas")}><div className="grid grid-cols-3 gap-2 text-center text-xs">{[["open", data.workRequests.open], ["overdue", data.workRequests.overdue], ["unassigned", data.workRequests.unassigned]].map(([label, value]) => <div className="rounded-lg border border-surface-border p-3" key={String(label)}><p className="text-text-muted">{text(String(label), String(label))}</p><p className="mt-1 text-xl font-semibold tabular-nums">{value}</p></div>)}</div></Card>
      </div>
      <p className="text-xs text-text-muted">{text("Calculated", "Calculado")}: {new Date(data.generatedAt).toLocaleString(document.documentElement.lang)}</p>
    </>}
  </div>;
}

function message(error: unknown) { return error instanceof Error && error.message ? error.message : text("Could not complete this request.", "Não foi possível concluir esta solicitação."); }
